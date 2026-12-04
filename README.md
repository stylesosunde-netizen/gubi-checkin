# Gubi Lab — Rider Check-in

Proof-of-work app for poster campaigns. Riders take each photo **inside the app**, so GPS location and time are recorded at the moment of capture. Old gallery photos, WhatsApp-stripped metadata and reused shots get caught.

- `index.html`: **rider app** (ES/EN). Log in with code + PIN, tap **POSTER PEGADO**, take the photo, send. Riders see their own posters numbered on a map and can tap any photo to view it.
- `admin.html`: **your control room**. Pick a rider on the Map to follow their route (posters numbered in order, count, time span, distance). Also: review check-ins, riders, pay sheet, client report.

**Free roam is the default:** riders paste wherever they find a good spot, and the GPS location is saved automatically with each photo. Planned spots are optional (Map → Plan spots).

## Automatic flags (shown in pink)
| Flag | Meaning |
|---|---|
| Far from spot | Photo GPS is further than the campaign's max distance (default 75 m) from the spot |
| Weak GPS | Phone reported accuracy worse than ±100 m |
| No GPS | Rider blocked location |
| Old photo | Photo's own timestamp is >15 min before it was sent (likely from the gallery) |
| Sent late | Sent >30 min after it was taken |
| Duplicate photo | Looks the same as another photo in this campaign |

Flags don't reject anything automatically. You decide. **"Verify all clean pending"** approves every check-in with no flags in one tap, so you only need to look at the flagged ones.

Pay = verified posters × pay per poster + verified 48h re-checks × bonus (set per campaign).

---

## 1. Try it now (demo mode, no setup)
With `js/config.js` left empty, the app runs in **demo mode**: data stays in that one browser, with demo riders **R1 / 1234** and **R2 / 1234** and 6 spots around San Francisco / Bilbao La Vieja.

Deploy to Netlify the same way as Elemental (GitHub repo → Netlify), or drag the folder onto app.netlify.com/drop. Then open:
- `https://YOUR-SITE.netlify.app/`: rider app
- `https://YOUR-SITE.netlify.app/admin.html`: admin

(Demo mode is for trying the flow. Riders' phones and your admin won't share data until step 2.)

## 2. Go live with Supabase (free, ~10 min)
1. Create a free project at **supabase.com** (choose the EU region).
2. **SQL Editor** → New query → paste all of `supabase/schema.sql` → **Run**.
3. **Authentication → Users → Add user**: your email + password, tick "Auto confirm". That's your admin login.
4. **Authentication → Sign In / Providers**: turn **OFF** "Allow new users to sign up". *(Important: any logged-in account is an admin.)*
5. **Project Settings → API**: copy the **Project URL** and the **anon public** key into `js/config.js`.
6. Commit and redeploy. The DEMO badge disappears.

## 3. Running a campaign
1. Admin → **Riders**: add each rider (name, code like `R3`, PIN). Send them the site link and their PIN privately.
2. **+ Campaign**: name, client, pay per poster, 48h bonus, max distance.
3. **Map → Add spots**: tap the map to drop each approved spot (bar windows, community boards…) and assign a rider.
4. Riders open the link, tap **Share → Add to Home screen** so it works like an app, and log in.
5. While they work, check **Check-ins**: verify clean ones in bulk, open flagged ones and look at the photo + map line.
6. After 48 h, riders do a **🔁 Revisión 48 h** photo at each poster for the bonus.
7. **Pay** → download the pay CSV. **Client report** → Print → Save as PDF and send it to the client.

## Privacy (GDPR)
- Location is read **only when the rider takes a photo**. There's no background tracking. The rider app says this on screen.
- Tell riders what's collected (photo, location and time of each check-in) and why (proof of work, pay, client reports).
- PINs are stored hashed. Delete old campaigns when you no longer need them.

## Good to know
- Location needs HTTPS (Netlify provides it) and the rider must allow location for the site.
- Supabase free tier: 1 GB of photo storage ≈ 4,000+ photos (they're compressed to ~1600 px before upload).
- Anyone with the site link could upload a photo, but only a valid code + PIN can create a check-in.

## Files
```
index.html            rider app
admin.html            admin
css/style.css         styles (Gubi Lab dark + lime)
js/config.js          ← put Supabase URL + key here
js/common.js          GPS, photo compression, duplicate detection, flags
js/store.js           data layer (Supabase or demo)
js/rider.js / admin.js
supabase/schema.sql   database, security rules, photo bucket
netlify.toml          allows camera + location
```
