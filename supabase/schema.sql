-- ============================================================
-- GUBI TRACK — Supabase schema
-- Paste this whole file into Supabase → SQL Editor → Run.
-- Safe to re-run: it drops and recreates the functions/policies.
-- ============================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- Tables ----------
create table if not exists public.campaigns (
  id              uuid primary key default gen_random_uuid(),
  name            text not null,
  client          text,
  starts_on       date,
  ends_on         date,
  pay_per_poster  numeric(8,2) not null default 0,
  bonus_48h       numeric(8,2) not null default 0,
  max_distance_m  integer not null default 75,
  active          boolean not null default true,
  created_at      timestamptz not null default now()
);

create table if not exists public.riders (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  code        text not null unique,
  pin_hash    text not null,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.spots (
  id              uuid primary key default gen_random_uuid(),
  campaign_id     uuid not null references public.campaigns(id) on delete cascade,
  name            text not null,
  lat             double precision not null,
  lng             double precision not null,
  assigned_rider  uuid references public.riders(id) on delete set null,
  created_at      timestamptz not null default now()
);

create table if not exists public.checkins (
  id           uuid primary key default gen_random_uuid(),
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  spot_id      uuid references public.spots(id) on delete set null,
  rider_id     uuid not null references public.riders(id) on delete cascade,
  kind         text not null default 'paste' check (kind in ('paste','recheck')),
  poster_code  text,
  photo_path   text not null,
  lat          double precision,
  lng          double precision,
  accuracy_m   double precision,
  captured_at  timestamptz,
  exif_time    timestamptz,
  exif_lat     double precision,
  exif_lng     double precision,
  distance_m   double precision,
  img_hash     text,
  flags        text[] not null default '{}',
  status       text not null default 'pending' check (status in ('pending','verified','rejected')),
  note         text,
  created_at   timestamptz not null default now()
);

create index if not exists checkins_campaign_idx on public.checkins(campaign_id);
create index if not exists spots_campaign_idx on public.spots(campaign_id);

-- ---------- Row level security ----------
-- Admin = any signed-in Supabase user. TURN OFF public sign-ups (see README).
alter table public.campaigns enable row level security;
alter table public.riders    enable row level security;
alter table public.spots     enable row level security;
alter table public.checkins  enable row level security;

drop policy if exists admin_all on public.campaigns;
drop policy if exists admin_all on public.riders;
drop policy if exists admin_all on public.spots;
drop policy if exists admin_all on public.checkins;
create policy admin_all on public.campaigns for all to authenticated using (true) with check (true);
create policy admin_all on public.riders    for all to authenticated using (true) with check (true);
create policy admin_all on public.spots     for all to authenticated using (true) with check (true);
create policy admin_all on public.checkins  for all to authenticated using (true) with check (true);

-- Riders (anonymous) can see active campaigns and their spots. Nothing else.
drop policy if exists anon_read_active on public.campaigns;
create policy anon_read_active on public.campaigns for select to anon using (active);

drop policy if exists anon_read_spots on public.spots;
create policy anon_read_spots on public.spots for select to anon
  using (exists (select 1 from public.campaigns c where c.id = campaign_id and c.active));

-- ---------- Helpers ----------
create or replace function public.gt_distance_m(lat1 float8, lng1 float8, lat2 float8, lng2 float8)
returns float8 language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ))
$$;

create or replace function public.gt_hash_diff(a text, b text)
returns int language sql immutable as $$
  select case when a is null or b is null or length(a) <> 16 or length(b) <> 16 then 64
    else bit_count(('x' || a)::bit(64) # ('x' || b)::bit(64))::int end
$$;

-- ---------- Rider RPCs (riders log in with code + PIN, no account) ----------
create or replace function public.rider_login(p_code text, p_pin text)
returns table (id uuid, name text)
language sql stable security definer set search_path = public, extensions as $$
  select r.id, r.name from public.riders r
  where r.code = upper(trim(p_code)) and r.active
    and r.pin_hash = extensions.crypt(p_pin, r.pin_hash)
$$;

create or replace function public.submit_checkin(
  p_code text, p_pin text, p_campaign uuid, p_spot uuid, p_kind text,
  p_poster_code text, p_photo_path text,
  p_lat float8, p_lng float8, p_accuracy float8, p_captured_at timestamptz,
  p_exif_time timestamptz, p_exif_lat float8, p_exif_lng float8, p_img_hash text)
returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_rider uuid; v_max int; v_spot uuid := p_spot; v_dist float8;
  v_flags text[] := '{}'; v_id uuid; v_spot_lat float8; v_spot_lng float8;
begin
  select r.id into v_rider from public.riders r
   where r.code = upper(trim(p_code)) and r.active
     and r.pin_hash = extensions.crypt(p_pin, r.pin_hash);
  if v_rider is null then raise exception 'bad_login'; end if;

  select c.max_distance_m into v_max from public.campaigns c where c.id = p_campaign and c.active;
  if v_max is null then raise exception 'campaign_closed'; end if;

  if p_photo_path is null or p_photo_path !~ '^[0-9a-f-]{36}/[0-9a-zA-Z_-]+\.jpg$' then
    raise exception 'bad_photo';
  end if;

  -- spot: given one must belong to campaign; otherwise nearest
  if v_spot is not null and not exists (select 1 from public.spots s where s.id = v_spot and s.campaign_id = p_campaign) then
    v_spot := null;
  end if;
  if v_spot is null and p_lat is not null then
    select s.id into v_spot from public.spots s where s.campaign_id = p_campaign
     order by public.gt_distance_m(p_lat, p_lng, s.lat, s.lng) limit 1;
  end if;

  if p_lat is null then
    v_flags := v_flags || 'no_gps'::text;
  else
    if v_spot is not null then
      select s.lat, s.lng into v_spot_lat, v_spot_lng from public.spots s where s.id = v_spot;
      v_dist := public.gt_distance_m(p_lat, p_lng, v_spot_lat, v_spot_lng);
      if v_dist > v_max then v_flags := v_flags || 'far_from_spot'::text; end if;
    end if;
    if p_accuracy is null or p_accuracy > 100 then v_flags := v_flags || 'weak_gps'::text; end if;
  end if;

  -- photo taken long before it was sent = probably an old gallery photo
  if p_exif_time is not null and p_captured_at is not null
     and abs(extract(epoch from (p_captured_at - p_exif_time))) > 900 then
    v_flags := v_flags || 'old_photo'::text;
  end if;
  if p_captured_at is not null and abs(extract(epoch from (now() - p_captured_at))) > 1800 then
    v_flags := v_flags || 'late_upload'::text;
  end if;

  if p_img_hash is not null and exists (
     select 1 from public.checkins k where k.campaign_id = p_campaign
       and public.gt_hash_diff(k.img_hash, p_img_hash) <= 4) then
    v_flags := v_flags || 'duplicate_photo'::text;
  end if;

  insert into public.checkins (campaign_id, spot_id, rider_id, kind, poster_code, photo_path,
    lat, lng, accuracy_m, captured_at, exif_time, exif_lat, exif_lng, distance_m, img_hash, flags)
  values (p_campaign, v_spot, v_rider, case when p_kind = 'recheck' then 'recheck' else 'paste' end,
    nullif(trim(p_poster_code), ''), p_photo_path,
    p_lat, p_lng, p_accuracy, coalesce(p_captured_at, now()), p_exif_time, p_exif_lat, p_exif_lng,
    v_dist, p_img_hash, v_flags)
  returning id into v_id;
  return v_id;
end $$;

drop function if exists public.rider_checkins(text, text, uuid);
create function public.rider_checkins(p_code text, p_pin text, p_campaign uuid)
returns table (id uuid, spot_id uuid, kind text, poster_code text, status text,
               flags text[], distance_m float8, created_at timestamptz,
               photo_path text, lat float8, lng float8)
language sql stable security definer set search_path = public, extensions as $$
  select k.id, k.spot_id, k.kind, k.poster_code, k.status, k.flags, k.distance_m, k.created_at,
         k.photo_path, k.lat, k.lng
  from public.checkins k join public.riders r on r.id = k.rider_id
  where r.code = upper(trim(p_code)) and r.active
    and r.pin_hash = extensions.crypt(p_pin, r.pin_hash)
    and k.campaign_id = p_campaign
  order by k.created_at desc
$$;

-- Admin: add or reset a rider (PIN is hashed, never stored in plain text)
create or replace function public.admin_save_rider(p_id uuid, p_name text, p_code text, p_pin text)
returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare v_id uuid;
begin
  if auth.role() <> 'authenticated' then raise exception 'not_admin'; end if;
  if p_id is null then
    insert into public.riders (name, code, pin_hash)
    values (trim(p_name), upper(trim(p_code)), extensions.crypt(p_pin, extensions.gen_salt('bf')))
    returning id into v_id;
  else
    update public.riders set name = trim(p_name), code = upper(trim(p_code)),
      pin_hash = case when coalesce(p_pin, '') = '' then pin_hash
                      else extensions.crypt(p_pin, extensions.gen_salt('bf')) end
    where id = p_id returning id into v_id;
  end if;
  return v_id;
end $$;

revoke all on function public.admin_save_rider(uuid, text, text, text) from public, anon;
grant execute on function public.admin_save_rider(uuid, text, text, text) to authenticated;
grant execute on function public.rider_login(text, text) to anon, authenticated;
grant execute on function public.submit_checkin(text, text, uuid, uuid, text, text, text, float8, float8, float8, timestamptz, timestamptz, float8, float8, text) to anon, authenticated;
grant execute on function public.rider_checkins(text, text, uuid) to anon, authenticated;

-- ---------- Photo storage ----------
insert into storage.buckets (id, name, public)
values ('photos', 'photos', true)
on conflict (id) do nothing;

drop policy if exists gt_photos_anon_upload on storage.objects;
create policy gt_photos_anon_upload on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'photos');

drop policy if exists gt_photos_admin_all on storage.objects;
create policy gt_photos_admin_all on storage.objects for all to authenticated
  using (bucket_id = 'photos') with check (bucket_id = 'photos');
