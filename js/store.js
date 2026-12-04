// Data layer: Supabase when configured, otherwise a local demo store.
(function () {
  const GT = window.GT;
  const C = window.GT_CONFIG || {};
  const LIVE = !!(C.SUPABASE_URL && C.SUPABASE_ANON_KEY);

  // ---------------------------------------------------------------- LIVE
  function liveStore() {
    const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY);
    const ok = ({ data, error }) => { if (error) throw new Error(error.message); return data; };
    return {
      mode: "live",
      // rider
      async riderLogin(code, pin) {
        const rows = ok(await sb.rpc("rider_login", { p_code: code, p_pin: pin }));
        return rows && rows[0] ? rows[0] : null;
      },
      async activeCampaigns() { return ok(await sb.from("campaigns").select("*").eq("active", true).order("created_at", { ascending: false })); },
      async spots(campaignId) { return ok(await sb.from("spots").select("*").eq("campaign_id", campaignId).order("name")); },
      async uploadPhoto(campaignId, blob) {
        const path = `${campaignId}/${Date.now()}_${Math.random().toString(36).slice(2, 10)}.jpg`;
        ok(await sb.storage.from("photos").upload(path, blob, { contentType: "image/jpeg", upsert: false }));
        return path;
      },
      async submitCheckin(p) {
        return ok(await sb.rpc("submit_checkin", {
          p_code: p.code, p_pin: p.pin, p_campaign: p.campaignId, p_spot: p.spotId || null, p_kind: p.kind,
          p_poster_code: p.posterCode || "", p_photo_path: p.photoPath, p_lat: p.lat, p_lng: p.lng,
          p_accuracy: p.accuracy, p_captured_at: p.capturedAt, p_exif_time: p.exifTime,
          p_exif_lat: p.exifLat, p_exif_lng: p.exifLng, p_img_hash: p.hash,
        }));
      },
      async riderCheckins(code, pin, campaignId) { return ok(await sb.rpc("rider_checkins", { p_code: code, p_pin: pin, p_campaign: campaignId })); },
      async photoUrl(path) { return sb.storage.from("photos").getPublicUrl(path).data.publicUrl; },
      // admin
      async adminSession() { const { data } = await sb.auth.getSession(); return !!data.session; },
      async adminSignIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
      async adminSignOut() { await sb.auth.signOut(); },
      async campaigns() { return ok(await sb.from("campaigns").select("*").order("created_at", { ascending: false })); },
      async saveCampaign(c) {
        const row = { name: c.name, client: c.client || null, starts_on: c.starts_on || null, ends_on: c.ends_on || null,
          pay_per_poster: +c.pay_per_poster || 0, bonus_48h: +c.bonus_48h || 0, max_distance_m: +c.max_distance_m || 75, active: !!c.active };
        if (c.id) return ok(await sb.from("campaigns").update(row).eq("id", c.id).select().single());
        return ok(await sb.from("campaigns").insert(row).select().single());
      },
      async deleteCampaign(id) { ok(await sb.from("campaigns").delete().eq("id", id)); },
      async riders() { return ok(await sb.from("riders").select("id,name,code,active,created_at").order("code")); },
      async saveRider(r) { return ok(await sb.rpc("admin_save_rider", { p_id: r.id || null, p_name: r.name, p_code: r.code, p_pin: r.pin || "" })); },
      async setRiderActive(id, active) { ok(await sb.from("riders").update({ active }).eq("id", id)); },
      async addSpot(s) { return ok(await sb.from("spots").insert({ campaign_id: s.campaign_id, name: s.name, lat: s.lat, lng: s.lng }).select().single()); },
      async updateSpot(id, patch) { ok(await sb.from("spots").update(patch).eq("id", id)); },
      async deleteSpot(id) { ok(await sb.from("spots").delete().eq("id", id)); },
      async checkins(campaignId) { return ok(await sb.from("checkins").select("*").eq("campaign_id", campaignId).order("created_at", { ascending: false })); },
      async setCheckinStatus(id, status) { ok(await sb.from("checkins").update({ status }).eq("id", id)); },
    };
  }

  // ---------------------------------------------------------------- DEMO
  function demoStore() {
    const KEY = "gt_demo_v1";
    const urlCache = {};
    const idb = new Promise((res, rej) => {
      const r = indexedDB.open("gt_demo_photos", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("p");
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    const idbPut = async (k, v) => { const db = await idb; return new Promise((res, rej) => { const t = db.transaction("p", "readwrite"); t.objectStore("p").put(v, k); t.oncomplete = res; t.onerror = () => rej(t.error); }); };
    const idbGet = async (k) => { const db = await idb; return new Promise((res) => { const q = db.transaction("p").objectStore("p").get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); }); };

    function load() {
      try { const d = JSON.parse(localStorage.getItem(KEY)); if (d) return d; } catch {}
      const cid = GT.uid(), r1 = GT.uid(), r2 = GT.uid();
      const d = {
        campaigns: [{ id: cid, name: "Demo — Festival posters", client: "Demo client", starts_on: null, ends_on: null,
          pay_per_poster: 1.5, bonus_48h: 0.5, max_distance_m: 75, active: true, created_at: new Date().toISOString() }],
        riders: [
          { id: r1, name: "Demo Rider 1", code: "R1", pin: "1234", active: true },
          { id: r2, name: "Demo Rider 2", code: "R2", pin: "1234", active: true },
        ],
        spots: [
          ["Plaza Corazón de María", 43.2556, -2.9268, r1], ["Calle San Francisco", 43.2577, -2.9262, r1],
          ["Puente de la Ribera", 43.2577, -2.9233, r1], ["Plaza Nueva", 43.2596, -2.9235, r2],
          ["Abando — Plaza Circular", 43.2627, -2.9258, r2], ["Bilbao La Vieja — Calle Dos de Mayo", 43.2559, -2.9235, r2],
        ].map(([name, lat, lng, ar]) => ({ id: GT.uid(), campaign_id: cid, name, lat, lng, assigned_rider: ar, created_at: new Date().toISOString() })),
        checkins: [],
      };
      save(d); return d;
    }
    function save(d) { localStorage.setItem(KEY, JSON.stringify(d)); }
    const auth = (d, code, pin) => d.riders.find((r) => r.code === String(code).trim().toUpperCase() && r.pin === pin && r.active);

    return {
      mode: "demo",
      async riderLogin(code, pin) { const r = auth(load(), code, pin); return r ? { id: r.id, name: r.name } : null; },
      async activeCampaigns() { return load().campaigns.filter((c) => c.active); },
      async spots(cid) { return load().spots.filter((s) => s.campaign_id === cid).sort((a, b) => a.name.localeCompare(b.name)); },
      async uploadPhoto(cid, blob) { const path = `${cid}/${Date.now()}_${Math.random().toString(36).slice(2, 10)}.jpg`; await idbPut(path, blob); return path; },
      async submitCheckin(p) {
        const d = load(), r = auth(d, p.code, p.pin); if (!r) throw new Error("bad_login");
        const camp = d.campaigns.find((c) => c.id === p.campaignId && c.active); if (!camp) throw new Error("campaign_closed");
        const spots = d.spots.filter((s) => s.campaign_id === camp.id);
        let spot = spots.find((s) => s.id === p.spotId) || (p.lat != null ? GT.nearestSpot(spots, p.lat, p.lng)?.spot : null);
        const { flags, dist } = GT.computeFlags({ lat: p.lat, lng: p.lng, accuracy: p.accuracy, capturedAt: p.capturedAt, exifTime: p.exifTime,
          hash: p.hash, spot, maxDist: camp.max_distance_m, otherHashes: d.checkins.filter((k) => k.campaign_id === camp.id).map((k) => k.img_hash) });
        const row = { id: GT.uid(), campaign_id: camp.id, spot_id: spot?.id || null, rider_id: r.id, kind: p.kind === "recheck" ? "recheck" : "paste",
          poster_code: (p.posterCode || "").trim() || null, photo_path: p.photoPath, lat: p.lat, lng: p.lng, accuracy_m: p.accuracy,
          captured_at: p.capturedAt, exif_time: p.exifTime, exif_lat: p.exifLat, exif_lng: p.exifLng, distance_m: dist,
          img_hash: p.hash, flags, status: "pending", note: null, created_at: new Date().toISOString() };
        d.checkins.push(row); save(d); return row.id;
      },
      async riderCheckins(code, pin, cid) {
        const d = load(), r = auth(d, code, pin); if (!r) throw new Error("bad_login");
        return d.checkins.filter((k) => k.rider_id === r.id && k.campaign_id === cid).sort((a, b) => b.created_at.localeCompare(a.created_at));
      },
      async photoUrl(path) {
        if (urlCache[path]) return urlCache[path];
        const b = await idbGet(path); if (!b) return "";
        return (urlCache[path] = URL.createObjectURL(b));
      },
      async adminSession() { return true; },
      async adminSignIn() {}, async adminSignOut() {},
      async campaigns() { return load().campaigns.slice().sort((a, b) => b.created_at.localeCompare(a.created_at)); },
      async saveCampaign(c) {
        const d = load(); const row = { ...c, pay_per_poster: +c.pay_per_poster || 0, bonus_48h: +c.bonus_48h || 0, max_distance_m: +c.max_distance_m || 75, active: !!c.active };
        if (c.id) { const i = d.campaigns.findIndex((x) => x.id === c.id); d.campaigns[i] = { ...d.campaigns[i], ...row }; save(d); return d.campaigns[i]; }
        row.id = GT.uid(); row.created_at = new Date().toISOString(); d.campaigns.push(row); save(d); return row;
      },
      async deleteCampaign(id) { const d = load(); d.campaigns = d.campaigns.filter((c) => c.id !== id); d.spots = d.spots.filter((s) => s.campaign_id !== id); d.checkins = d.checkins.filter((k) => k.campaign_id !== id); save(d); },
      async riders() { return load().riders.map(({ pin, ...r }) => r).sort((a, b) => a.code.localeCompare(b.code)); },
      async saveRider(r) {
        const d = load(), code = r.code.trim().toUpperCase();
        if (d.riders.some((x) => x.code === code && x.id !== r.id)) throw new Error("That rider code already exists");
        if (r.id) { const x = d.riders.find((y) => y.id === r.id); x.name = r.name; x.code = code; if (r.pin) x.pin = r.pin; }
        else d.riders.push({ id: GT.uid(), name: r.name, code, pin: r.pin, active: true });
        save(d);
      },
      async setRiderActive(id, active) { const d = load(); d.riders.find((r) => r.id === id).active = active; save(d); },
      async addSpot(s) { const d = load(); const row = { id: GT.uid(), assigned_rider: null, created_at: new Date().toISOString(), ...s }; d.spots.push(row); save(d); return row; },
      async updateSpot(id, patch) { const d = load(); Object.assign(d.spots.find((s) => s.id === id), patch); save(d); },
      async deleteSpot(id) { const d = load(); d.spots = d.spots.filter((s) => s.id !== id); d.checkins.forEach((k) => { if (k.spot_id === id) k.spot_id = null; }); save(d); },
      async checkins(cid) { return load().checkins.filter((k) => k.campaign_id === cid).sort((a, b) => b.created_at.localeCompare(a.created_at)); },
      async setCheckinStatus(id, status) { const d = load(); d.checkins.find((k) => k.id === id).status = status; save(d); },
      resetDemo() { localStorage.removeItem(KEY); indexedDB.deleteDatabase("gt_demo_photos"); },
    };
  }

  GT.store = LIVE ? liveStore() : demoStore();
})();
