(function () {
  const GT = window.GT, S = GT.store, $ = (id) => document.getElementById(id), esc = GT.esc;
  const st = { campaigns: [], camp: null, spots: [], checkins: [], riders: [], tab: "map", map: null, spotLayer: null, ckLayer: null, adding: false, reportMap: null, editingNew: false };

  const riderName = (id) => st.riders.find((r) => r.id === id)?.name || "?";
  const riderCode = (id) => st.riders.find((r) => r.id === id)?.code || "?";
  const spotName = (id) => st.spots.find((s) => s.id === id)?.name || "—";
  const isFlagged = (k) => (k.flags || []).length > 0;
  const ckClass = (k) => (k.status === "verified" ? "verified" : k.status === "rejected" ? "rejected" : isFlagged(k) ? "flagged" : "pending");
  const flagChips = (k) => (k.flags || []).map((f) => `<span class="chip flag">${esc(GT.FLAGS[f]?.en || f)}</span>`).join(" ");
  const pinIcon = (cls, size = 22) => L.divIcon({ className: "", html: `<div class="pin ${cls}" style="width:${size}px;height:${size}px"></div>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
  const fail = (e) => { console.error(e); GT.toast(e.message || String(e), "bad"); };

  // ---------- auth ----------
  $("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try { await S.adminSignIn($("inEmail").value.trim(), $("inPw").value); boot(); } catch (err) { fail(err); }
  });
  $("logoutBtn").onclick = async () => { await S.adminSignOut(); location.reload(); };

  async function boot() {
    if (S.mode === "demo") { $("demoBadge").classList.remove("hidden"); $("demoReset").classList.remove("hidden"); }
    if (!(await S.adminSession())) { $("vLogin").classList.remove("hidden"); return; }
    $("vLogin").classList.add("hidden");
    if (S.mode !== "demo") $("logoutBtn").classList.remove("hidden");
    $("newCampBtn").classList.remove("hidden");
    try { st.riders = await S.riders(); await loadCampaigns(); } catch (e) { fail(e); }
  }

  async function loadCampaigns(selectId) {
    st.campaigns = await S.campaigns();
    if (!st.campaigns.length) { showEmpty(); return; }
    $("vEmpty").classList.add("hidden");
    let saved = selectId; if (!saved) { try { saved = localStorage.getItem("gt_admin_camp"); } catch {} }
    st.camp = st.campaigns.find((c) => c.id === saved) || st.campaigns[0];
    $("campSel").innerHTML = st.campaigns.map((c) => `<option value="${c.id}" ${c.id === st.camp.id ? "selected" : ""}>${esc(c.name)}${c.active ? "" : " (closed)"}</option>`).join("");
    $("campSel").classList.remove("hidden"); $("tabs").classList.remove("hidden");
    await loadCampaignData();
    setTab(st.tab);
  }
  function showEmpty() {
    $("tabs").classList.add("hidden"); $("campSel").classList.add("hidden");
    document.querySelectorAll(".pane").forEach((p) => p.classList.add("hidden"));
    $("vEmpty").classList.remove("hidden");
  }
  $("campSel").onchange = async () => { st.camp = st.campaigns.find((c) => c.id === $("campSel").value); try { localStorage.setItem("gt_admin_camp", st.camp.id); } catch {} await loadCampaignData(); setTab(st.tab); };

  async function loadCampaignData() {
    [st.spots, st.checkins] = await Promise.all([S.spots(st.camp.id), S.checkins(st.camp.id)]);
    const n = st.checkins.filter((k) => k.status === "pending").length;
    $("pendingCount").textContent = n || ""; $("pendingCount").style.display = n ? "" : "none";
    const opts = `<option value="">All riders</option>` + st.riders.map((r) => `<option value="${r.id}">${esc(r.code)} · ${esc(r.name)}</option>`).join("");
    const keep = (id) => { const v = $(id).value; $(id).innerHTML = opts; $(id).value = v; };
    keep("mapRider"); keep("fRider");
  }

  // ---------- tabs ----------
  document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => setTab(b.dataset.tab)));
  function setTab(tab) {
    st.tab = tab;
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    document.querySelectorAll(".pane").forEach((p) => p.classList.toggle("hidden", p.id !== "p-" + tab));
    ({ map: renderMap, checkins: renderCheckins, pay: renderPay, riders: renderRiders, report: renderReport, campaign: () => fillCampForm(st.camp) })[tab]();
  }
  async function refresh() { try { await loadCampaignData(); setTab(st.tab); } catch (e) { fail(e); } }
  $("refreshBtn").onclick = refresh;
  setInterval(() => { if (st.camp && (st.tab === "map" || st.tab === "checkins") && document.visibilityState === "visible" && !document.querySelector(".leaflet-popup") && !document.querySelector(".lightbox")) refresh(); }, 20000);

  // ---------- map ----------
  function ensureMap() {
    if (st.map) return;
    st.map = L.map("adminMap").setView(GT.BILBAO, 15);
    GT.tiles(st.map);
    st.spotLayer = L.layerGroup().addTo(st.map); st.ckLayer = L.layerGroup().addTo(st.map);
    st.map.on("click", (e) => { if (st.adding) newSpotPopup(e.latlng); });
    st.map.on("popupopen", (e) => wirePopup(e.popup.getElement()));
    st._fitted = null;
  }
  $("addSpotBtn").onclick = () => {
    st.adding = !st.adding;
    $("addSpotBtn").classList.toggle("btn-accent", st.adding); $("addHint").classList.toggle("hidden", !st.adding);
    $("adminMap").classList.toggle("adding", st.adding);
  };
  ["mapRider", "mapDay", "showSpots", "showCk"].forEach((id) => ($(id).onchange = () => { st._fitted = null; renderMap(); }));

  function dayOk(k) {
    const d = $("mapDay").value; if (!d) return true;
    const t = new Date(k.created_at);
    if (d === "today") return t.toDateString() === new Date().toDateString();
    return Date.now() - t < +d * 864e5;
  }

  function renderMap() {
    ensureMap(); setTimeout(() => st.map.invalidateSize(), 30);
    st.spotLayer.clearLayers(); st.ckLayer.clearLayers();
    const rf = $("mapRider").value;
    if ($("showSpots").checked) for (const s of st.spots) {
      if (rf && s.assigned_rider !== rf) continue;
      const n = st.checkins.filter((k) => k.spot_id === s.id && k.kind === "paste" && k.status !== "rejected").length;
      L.marker([s.lat, s.lng], { icon: pinIcon("spot " + (n ? "done" : s.assigned_rider ? "mine" : "other"), 24) }).addTo(st.spotLayer)
        .bindPopup(spotPopup(s, n));
    }
    const list = st.checkins.filter((k) => (!rf || k.rider_id === rf) && dayOk(k))
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    const withGps = list.filter((k) => k.lat != null);
    if ($("showCk").checked) {
      // one rider selected → show their route, numbered in the order they pasted
      if (rf && withGps.length > 1) L.polyline(withGps.map((k) => [k.lat, k.lng]), { color: "#c8ff2e", weight: 3, opacity: .7, dashArray: "6 6" }).addTo(st.ckLayer);
      withGps.forEach((k, i) => {
        const icon = rf ? pinIcon("num " + ckClass(k), 24).options.html.replace("></div>", `>${i + 1}</div>`) : null;
        const m = L.marker([k.lat, k.lng], {
          icon: rf ? L.divIcon({ className: "", html: icon, iconSize: [24, 24], iconAnchor: [12, 12] }) : pinIcon(ckClass(k), 14),
          zIndexOffset: 500,
        }).addTo(st.ckLayer).bindPopup(ckPopup(k, rf ? i + 1 : null), { minWidth: 240 });
        m._ckId = k.id;
        const s = st.spots.find((x) => x.id === k.spot_id);
        if (s && (k.flags || []).includes("far_from_spot")) L.polyline([[k.lat, k.lng], [s.lat, s.lng]], { color: "#ff3d8b", weight: 2, dashArray: "4 6" }).addTo(st.ckLayer);
      });
    }
    // summary
    const posters = list.filter((k) => k.kind === "paste"), riders = new Set(list.map((k) => k.rider_id));
    let route = 0; for (let i = 1; i < withGps.length; i++) route += GT.distanceM(withGps[i - 1].lat, withGps[i - 1].lng, withGps[i].lat, withGps[i].lng);
    const first = list[0], last = list[list.length - 1];
    $("mapSummary").innerHTML = `
      <div class="stat"><b>${posters.length}</b><span>posters</span></div>
      <div class="stat"><b>${list.filter((k) => k.status === "verified").length}</b><span>verified</span></div>
      ${rf ? "" : `<div class="stat"><b>${riders.size}</b><span>riders</span></div>`}
      ${first ? `<div class="stat"><b>${new Date(first.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}–${new Date(last.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</b><span>${first.created_at.slice(0, 10) === last.created_at.slice(0, 10) ? "" : "first → last"}</span></div>` : ""}
      ${rf && route ? `<div class="stat"><b>${GT.fmtDist(route)}</b><span>route</span></div>` : ""}`;
    if (st._fitted !== st.camp.id + rf + $("mapDay").value) {
      const pts = withGps.map((k) => [k.lat, k.lng]).concat(rf ? [] : st.spots.map((s) => [s.lat, s.lng]));
      if (pts.length) st.map.fitBounds(pts, { padding: [40, 40], maxZoom: 17 });
      st._fitted = st.camp.id + rf + $("mapDay").value;
    }
  }

  function spotPopup(s, n) {
    return `<div data-spot="${s.id}">
      <b>${esc(s.name)}</b><div class="small muted">${n} poster${n === 1 ? "" : "s"} pasted</div>
      <label>Assigned to</label>
      <select data-act="assign">${`<option value="">— nobody —</option>` + st.riders.filter((r) => r.active || r.id === s.assigned_rider).map((r) => `<option value="${r.id}" ${r.id === s.assigned_rider ? "selected" : ""}>${esc(r.code)} · ${esc(r.name)}</option>`).join("")}</select>
      <label>Name</label><input data-act="name" value="${esc(s.name)}">
      <div class="row" style="margin-top:8px"><button class="btn-sm btn-accent" data-act="saveSpot">Save</button><button class="btn-sm btn-bad" data-act="delSpot">Delete</button></div>
    </div>`;
  }
  function ckPopup(k, num) {
    return `<div data-ck="${k.id}">${num ? `<div style="font-family:var(--display);font-weight:700;margin-bottom:4px">#${num}</div>` : ""}
      <img data-photo="${esc(k.photo_path)}" alt="" style="min-height:120px;background:#000">
      <div><b>${esc(riderCode(k.rider_id))} · ${esc(riderName(k.rider_id))}</b></div>
      <div class="small muted">${k.kind === "recheck" ? "48h re-check" : "Pasted"} · ${GT.fmtTime(k.created_at)}</div>
      <div class="small">${esc(spotName(k.spot_id))} · ${GT.fmtDist(k.distance_m)} away · GPS ±${k.accuracy_m != null ? Math.round(k.accuracy_m) : "?"} m${k.poster_code ? " · " + esc(k.poster_code) : ""}</div>
      <div style="margin:6px 0">${flagChips(k)} <span class="chip ${k.status}">${k.status}</span></div>
      <div class="row"><button class="btn-sm btn-ok" data-act="verify">✓ Verify</button><button class="btn-sm btn-bad" data-act="reject">✕ Reject</button></div>
    </div>`;
  }
  function newSpotPopup(latlng) {
    L.popup().setLatLng(latlng).setContent(`<div data-newspot="${latlng.lat},${latlng.lng}">
      <b>New spot</b><label>Name</label><input data-act="name" placeholder="e.g. Bar Marzana window">
      <label>Assigned to</label><select data-act="assign"><option value="">— nobody —</option>${st.riders.filter((r) => r.active).map((r) => `<option value="${r.id}">${esc(r.code)} · ${esc(r.name)}</option>`).join("")}</select>
      <div style="margin-top:8px"><button class="btn-sm btn-accent" data-act="createSpot">Add spot</button></div></div>`).openOn(st.map);
  }

  function wirePopup(root) {
    if (!root) return;
    root.querySelectorAll("img[data-photo]").forEach(async (img) => { img.src = await S.photoUrl(img.dataset.photo); img.onclick = () => lightbox(img.src); img.style.cursor = "zoom-in"; });
    const name = root.querySelector('[data-act="name"]'); if (name && root.querySelector("[data-newspot]")) setTimeout(() => name.focus(), 50);
    root.querySelectorAll("button[data-act]").forEach((b) => (b.onclick = async () => {
      const act = b.dataset.act;
      try {
        if (act === "createSpot") {
          const box = root.querySelector("[data-newspot]"), [lat, lng] = box.dataset.newspot.split(",").map(Number);
          const nm = box.querySelector('[data-act="name"]').value.trim() || `Spot ${st.spots.length + 1}`;
          const spot = await S.addSpot({ campaign_id: st.camp.id, name: nm, lat, lng });
          const ar = box.querySelector('[data-act="assign"]').value;
          if (ar) await S.updateSpot(spot.id, { assigned_rider: ar });
          st.map.closePopup(); await refresh(); GT.toast("Spot added", "ok");
        } else if (act === "saveSpot" || act === "delSpot") {
          const box = root.querySelector("[data-spot]"), id = box.dataset.spot;
          if (act === "delSpot") { if (b.dataset.sure !== "1") { b.dataset.sure = "1"; b.textContent = "Tap again to delete"; return; } await S.deleteSpot(id); }
          else await S.updateSpot(id, { name: box.querySelector('[data-act="name"]').value.trim() || "Spot", assigned_rider: box.querySelector('[data-act="assign"]').value || null });
          st.map.closePopup(); await refresh();
        } else if (act === "verify" || act === "reject") {
          const id = root.querySelector("[data-ck]").dataset.ck;
          await S.setCheckinStatus(id, act === "verify" ? "verified" : "rejected");
          st.map.closePopup(); await refresh();
        }
      } catch (e) { fail(e); }
    }));
  }

  const lightbox = (src) => GT.lightbox(src);

  // ---------- check-ins grid ----------
  ["fStatus", "fRider", "fFlagged"].forEach((id) => ($(id).onchange = renderCheckins));
  function filteredCk() {
    const s = $("fStatus").value, r = $("fRider").value, f = $("fFlagged").checked;
    return st.checkins.filter((k) => (!s || k.status === s) && (!r || k.rider_id === r) && (!f || isFlagged(k)));
  }
  function renderCheckins() {
    const list = filteredCk();
    $("ckGrid").innerHTML = list.length ? list.map((k) => `
      <div class="ck-card ${isFlagged(k) && k.status === "pending" ? "flagged" : ""}" data-ck="${k.id}">
        <img data-photo="${esc(k.photo_path)}" alt="" loading="lazy">
        <div class="body">
          <div class="row"><b class="grow">${esc(riderCode(k.rider_id))} · ${esc(riderName(k.rider_id))}</b><span class="chip ${k.status}">${k.status}</span></div>
          <div class="small">${esc(spotName(k.spot_id))}${k.poster_code ? " · " + esc(k.poster_code) : ""}</div>
          <div class="small muted">${k.kind === "recheck" ? "48h re-check" : "Pasted"} · ${GT.fmtTime(k.created_at)} · ${GT.fmtDist(k.distance_m)} · ±${k.accuracy_m != null ? Math.round(k.accuracy_m) : "?"} m</div>
          <div>${flagChips(k)}</div>
        </div>
        <div class="actions"><button class="btn-sm btn-ok" data-act="verified">✓ Verify</button><button class="btn-sm btn-bad" data-act="rejected">✕ Reject</button><button class="btn-sm btn-ghost" data-act="map" title="Show on map">📍</button></div>
      </div>`).join("") : `<p class="muted">Nothing here.</p>`;
    $("ckGrid").querySelectorAll("img[data-photo]").forEach(async (img) => { img.src = await S.photoUrl(img.dataset.photo); img.onclick = () => lightbox(img.src); });
    $("ckGrid").querySelectorAll("button[data-act]").forEach((b) => (b.onclick = async () => {
      const id = b.closest("[data-ck]").dataset.ck, act = b.dataset.act;
      if (act === "map") {
        const k = st.checkins.find((x) => x.id === id); setTab("map");
        if (k.lat == null) return GT.toast("This check-in has no GPS", "bad");
        st.map.setView([k.lat, k.lng], 18);
        st.ckLayer.eachLayer((m) => { if (m._ckId === id) m.openPopup(); });
        return;
      }
      try { await S.setCheckinStatus(id, act); await refresh(); } catch (e) { fail(e); }
    }));
  }
  $("bulkVerify").onclick = async () => {
    const list = st.checkins.filter((k) => k.status === "pending" && !isFlagged(k));
    if (!list.length) return GT.toast("No clean pending check-ins");
    try { for (const k of list) await S.setCheckinStatus(k.id, "verified"); GT.toast(`Verified ${list.length}`, "ok"); await refresh(); } catch (e) { fail(e); }
  };

  // ---------- pay ----------
  function payRows() {
    const c = st.camp;
    return st.riders.map((r) => {
      const ks = st.checkins.filter((k) => k.rider_id === r.id);
      const vp = ks.filter((k) => k.kind === "paste" && k.status === "verified").length;
      const vr = ks.filter((k) => k.kind === "recheck" && k.status === "verified").length;
      return { r, sent: ks.length, vp, vr, pending: ks.filter((k) => k.status === "pending").length,
        rejected: ks.filter((k) => k.status === "rejected").length, pay: vp * c.pay_per_poster + vr * c.bonus_48h };
    }).filter((x) => x.sent > 0 || x.r.active);
  }
  function renderPay() {
    const c = st.camp, rows = payRows();
    $("payRule").textContent = `${GT.money(c.pay_per_poster)} per verified poster + ${GT.money(c.bonus_48h)} per verified 48h re-check. Pending check-ins aren't paid until you verify them.`;
    const tot = rows.reduce((a, x) => a + x.pay, 0);
    $("payTable").innerHTML = `<tr><th>Rider</th><th class="num">Sent</th><th class="num">Verified posters</th><th class="num">Verified re-checks</th><th class="num">Pending</th><th class="num">Rejected</th><th class="num">Pay</th></tr>` +
      rows.map((x) => `<tr><td><b>${esc(x.r.code)}</b> ${esc(x.r.name)}</td><td class="num">${x.sent}</td><td class="num">${x.vp}</td><td class="num">${x.vr}</td><td class="num">${x.pending}</td><td class="num">${x.rejected}</td><td class="num"><b>${GT.money(x.pay)}</b></td></tr>`).join("") +
      `<tr><td><b>Total</b></td><td colspan="5"></td><td class="num"><b>${GT.money(tot)}</b></td></tr>`;
  }
  function downloadCsv(name, rows) {
    const csv = rows.map((r) => r.map((v) => { const s = String(v ?? ""); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" })); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const slug = () => st.camp.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  $("csvPay").onclick = () => downloadCsv(`pay-${slug()}.csv`, [["Code", "Rider", "Sent", "Verified posters", "Verified re-checks", "Pending", "Rejected", "Pay"]]
    .concat(payRows().map((x) => [x.r.code, x.r.name, x.sent, x.vp, x.vr, x.pending, x.rejected, x.pay.toFixed(2)])));
  $("csvAll").onclick = async () => {
    const rows = [["Time", "Rider code", "Rider", "Kind", "Spot", "Poster code", "Status", "Flags", "Lat", "Lng", "GPS accuracy m", "Distance m", "Photo EXIF time", "Photo URL"]];
    for (const k of st.checkins) rows.push([k.created_at, riderCode(k.rider_id), riderName(k.rider_id), k.kind, spotName(k.spot_id), k.poster_code, k.status, (k.flags || []).join(" "),
      k.lat, k.lng, k.accuracy_m != null ? Math.round(k.accuracy_m) : "", k.distance_m != null ? Math.round(k.distance_m) : "", k.exif_time, S.mode === "live" ? await S.photoUrl(k.photo_path) : "(demo)"]);
    downloadCsv(`checkins-${slug()}.csv`, rows);
  };

  // ---------- riders ----------
  $("riderForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await S.saveRider({ name: $("rName").value.trim(), code: $("rCode").value.trim(), pin: $("rPin").value.trim() });
      $("riderForm").reset(); st.riders = await S.riders(); await loadCampaignData(); renderRiders(); GT.toast("Rider added", "ok");
    } catch (err) { fail(err); }
  });
  function renderRiders() {
    $("riderTable").innerHTML = `<tr><th>Code</th><th>Name</th><th>Status</th><th>New PIN</th></tr>` + st.riders.map((r) => `
      <tr data-r="${r.id}"><td><b>${esc(r.code)}</b></td><td>${esc(r.name)}</td>
      <td><button class="btn-sm ${r.active ? "btn-ok" : "btn-ghost"}" data-act="toggle">${r.active ? "Active" : "Off"}</button></td>
      <td><div class="row" style="flex-wrap:nowrap"><input data-act="pin" inputmode="numeric" placeholder="reset" style="width:90px;padding:6px"><button class="btn-sm" data-act="savepin">Set</button></div></td></tr>`).join("");
    $("riderTable").querySelectorAll("button[data-act]").forEach((b) => (b.onclick = async () => {
      const tr = b.closest("tr"), r = st.riders.find((x) => x.id === tr.dataset.r);
      try {
        if (b.dataset.act === "toggle") await S.setRiderActive(r.id, !r.active);
        else { const pin = tr.querySelector('[data-act="pin"]').value.trim(); if (pin.length < 4) return GT.toast("PIN needs 4+ digits", "bad"); await S.saveRider({ id: r.id, name: r.name, code: r.code, pin }); GT.toast("PIN updated", "ok"); }
        st.riders = await S.riders(); renderRiders();
      } catch (e) { fail(e); }
    }));
  }

  // ---------- client report ----------
  async function renderReport() {
    const c = st.camp, ok = st.checkins.filter((k) => k.status === "verified");
    const posters = ok.filter((k) => k.kind === "paste"), rechecks = ok.filter((k) => k.kind === "recheck");
    const spotsCovered = new Set(posters.map((k) => k.spot_id).filter(Boolean)).size;
    const riders = new Set(posters.map((k) => k.rider_id)).size;
    const dates = [c.starts_on, c.ends_on].filter(Boolean).join(" → ");
    $("reportBox").innerHTML = `
      <div class="brandline"><div class="logo">GUBI<b>LAB</b></div><div class="small" style="color:#555">Campaign report · ${new Date().toLocaleDateString()}</div></div>
      <h1>${esc(c.name)}</h1>
      <div style="color:#555">${esc(c.client || "")}${dates ? " · " + esc(dates) : ""}</div>
      <div class="kpis">
        <div class="kpi"><b>${posters.length}</b><span>Posters placed</span></div>
        ${st.spots.length ? `<div class="kpi"><b>${spotsCovered}/${st.spots.length}</b><span>Spots covered</span></div>` : `<div class="kpi"><b>${posters.filter((k) => k.lat != null).length}</b><span>With GPS proof</span></div>`}
        <div class="kpi"><b>${rechecks.length}</b><span>Still up after 48h</span></div>
        <div class="kpi"><b>${riders}</b><span>Riders on the street</span></div>
      </div>
      <div id="reportMap"></div>
      <h2 style="color:#111">Photo proof</h2>
      <div class="photos">${posters.map((k) => `<figure><img data-photo="${esc(k.photo_path)}" alt=""><figcaption><b>${esc(spotName(k.spot_id) === "—" ? GT.fmtTime(k.created_at) : spotName(k.spot_id))}</b><br>${GT.fmtTime(k.created_at)}${k.poster_code ? " · " + esc(k.poster_code) : ""}</figcaption></figure>`).join("") || '<p style="color:#666">No verified posters yet.</p>'}</div>
      <p class="small" style="color:#777;margin-top:18px">Every photo was taken in the Gubi Lab app with GPS location and time recorded at capture, then checked by our team.</p>`;
    $("reportBox").querySelectorAll("img[data-photo]").forEach(async (img) => (img.src = await S.photoUrl(img.dataset.photo)));
    if (st.reportMap) { st.reportMap.remove(); st.reportMap = null; }
    st.reportMap = L.map("reportMap", { zoomControl: false, attributionControl: true });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19,
      attribution: '&copy; OpenStreetMap' }).addTo(st.reportMap);
    const pts = posters.filter((k) => k.lat != null).map((k) => [k.lat, k.lng]);
    pts.forEach((p) => L.circleMarker(p, { radius: 7, color: "#111", weight: 2, fillColor: "#c8ff2e", fillOpacity: 1 }).addTo(st.reportMap));
    if (pts.length) st.reportMap.fitBounds(pts, { padding: [30, 30], maxZoom: 16 }); else st.reportMap.setView(GT.BILBAO, 14);
  }
  $("printBtn").onclick = () => window.print();

  // ---------- campaign form ----------
  function fillCampForm(c) {
    st.editingNew = !c;
    $("campFormTitle").textContent = c ? "Campaign settings" : "New campaign";
    $("cName").value = c?.name || ""; $("cClient").value = c?.client || ""; $("cStart").value = c?.starts_on || ""; $("cEnd").value = c?.ends_on || "";
    $("cPay").value = c?.pay_per_poster ?? 1; $("cBonus").value = c?.bonus_48h ?? 0.5; $("cDist").value = c?.max_distance_m ?? 75; $("cActive").checked = c ? !!c.active : true;
    $("delCampBtn").classList.toggle("hidden", !c); $("delConfirm").classList.add("hidden");
  }
  function openNewCampaign() {
    $("vEmpty").classList.add("hidden"); $("tabs").classList.remove("hidden");
    st.tab = "campaign";
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === "campaign"));
    document.querySelectorAll(".pane").forEach((p) => p.classList.toggle("hidden", p.id !== "p-campaign"));
    fillCampForm(null); $("cName").focus();
  }
  $("newCampBtn").onclick = openNewCampaign; $("firstCampBtn").onclick = openNewCampaign;
  $("campForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const saved = await S.saveCampaign({ id: st.editingNew ? null : st.camp.id, name: $("cName").value.trim(), client: $("cClient").value.trim(),
        starts_on: $("cStart").value, ends_on: $("cEnd").value, pay_per_poster: $("cPay").value, bonus_48h: $("cBonus").value,
        max_distance_m: $("cDist").value, active: $("cActive").checked });
      GT.toast("Campaign saved", "ok");
      if (st.editingNew) st.tab = "map";
      try { localStorage.setItem("gt_admin_camp", saved.id); } catch {}
      await loadCampaigns(saved.id);
    } catch (err) { fail(err); }
  });
  $("delCampBtn").onclick = () => $("delConfirm").classList.remove("hidden");
  $("delCampNo").onclick = () => $("delConfirm").classList.add("hidden");
  $("delCampYes").onclick = async () => { try { await S.deleteCampaign(st.camp.id); st.tab = "map"; st._fitted = null; await loadCampaigns(); } catch (e) { fail(e); } };
  $("resetDemoBtn").onclick = () => { S.resetDemo && S.resetDemo(); location.reload(); };

  boot();
})();
