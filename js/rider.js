(function () {
  const GT = window.GT, S = GT.store, $ = (id) => document.getElementById(id);

  // ---------- i18n ----------
  const T = {
    es: {
      hello: "Hola, rider 👋", loginHint: "Entra con tu código y PIN de Gubi Lab.", code: "Código", enter: "Entrar", logout: "Salir",
      pickCampaign: "Elige campaña", change: "Cambiar", lgMine: "Tus puntos", lgDone: "Hecho", lgOther: "Otros", whereAmI: "📍 ¿Dónde estoy?",
      sent: "Enviados", verified: "Verificados", earned: "Ganado", pasted: "📸 POSTER PEGADO", recheck: "🔁 Revisión 48 h (sigue puesto)",
      myCheckins: "Mis envíos", privacy: "Solo guardamos tu ubicación en el momento de hacer la foto. Nunca te seguimos.",
      badLogin: "Código o PIN incorrecto", noCampaigns: "No hay campañas activas ahora mismo.", locating: "Buscando tu ubicación…",
      review: "Revisa y envía", gpsOk: (a) => `✓ Ubicación guardada (±${Math.round(a)} m)`, gpsNo: "⚠ Sin ubicación. Activa el GPS y permite la ubicación para esta web.",
      spot: "Punto", posterCode: "Código del poster (opcional)", send: "Enviar", retake: "Repetir foto", cancel: "Cancelar",
      sending: "Enviando…", sentOk: "¡Enviado! Gracias 🙌", sendFail: "No se pudo enviar. Revisa tu conexión y prueba otra vez.",
      farWarn: (d) => `Estás a ${d} del punto. ¿Seguro que es aquí?`, weakWarn: "GPS poco preciso. Si puedes, sal a cielo abierto y repite.",
      empty: "Todavía nada. ¡A pegar! 💪", paste: "Pegado", recheckK: "Revisión", pending: "Pendiente", verifiedS: "Verificado", rejected: "Rechazado",
      nearest: "más cercano", hello2: (n) => `Hola, ${n}`, kindPaste: "Poster pegado", kindRecheck: "Revisión 48 h", noSpots: "Sin puntos en esta campaña",
      locFail: "No se pudo obtener tu ubicación",
    },
    en: {
      hello: "Hi, rider 👋", loginHint: "Log in with your Gubi Lab code and PIN.", code: "Code", enter: "Log in", logout: "Log out",
      pickCampaign: "Pick a campaign", change: "Change", lgMine: "Your spots", lgDone: "Done", lgOther: "Others", whereAmI: "📍 Where am I?",
      sent: "Sent", verified: "Verified", earned: "Earned", pasted: "📸 POSTER PASTED", recheck: "🔁 48h re-check (still up)",
      myCheckins: "My check-ins", privacy: "We only save your location at the moment you take the photo. We never track you.",
      badLogin: "Wrong code or PIN", noCampaigns: "No active campaigns right now.", locating: "Finding your location…",
      review: "Check and send", gpsOk: (a) => `✓ Location saved (±${Math.round(a)} m)`, gpsNo: "⚠ No location. Turn on GPS and allow location for this site.",
      spot: "Spot", posterCode: "Poster code (optional)", send: "Send", retake: "Retake", cancel: "Cancel",
      sending: "Sending…", sentOk: "Sent! Thanks 🙌", sendFail: "Couldn't send. Check your connection and try again.",
      farWarn: (d) => `You're ${d} from the spot. Sure it's here?`, weakWarn: "Weak GPS. If you can, step into open sky and retake.",
      empty: "Nothing yet. Go paste! 💪", paste: "Pasted", recheckK: "Re-check", pending: "Pending", verifiedS: "Verified", rejected: "Rejected",
      nearest: "nearest", hello2: (n) => `Hi, ${n}`, kindPaste: "Poster pasted", kindRecheck: "48h re-check", noSpots: "No spots in this campaign",
      locFail: "Couldn't get your location",
    },
  };
  let lang = (() => { try { return localStorage.getItem("gt_lang") || "es"; } catch { return "es"; } })();
  const t = (k, ...a) => { const v = T[lang][k]; return typeof v === "function" ? v(...a) : v ?? k; };
  function applyLang() {
    document.documentElement.lang = lang;
    document.querySelectorAll("[data-t]").forEach((el) => (el.textContent = t(el.dataset.t)));
    $("langBtn").textContent = lang === "es" ? "EN" : "ES";
    if (state.campaign) renderMine();
  }

  // ---------- state ----------
  const state = { rider: null, campaigns: [], campaign: null, spots: [], mine: [], map: null, layer: null, meMarker: null, kind: "paste" };
  const saveSession = () => { try { localStorage.setItem("gt_rider", JSON.stringify(state.rider)); } catch {} };
  const show = (v) => ["vLogin", "vCampaigns", "vMain"].forEach((id) => $(id).classList.toggle("hidden", id !== v));

  // ---------- login ----------
  $("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = $("inCode").value.trim().toUpperCase(), pin = $("inPin").value.trim();
    try {
      const r = await S.riderLogin(code, pin);
      if (!r) return GT.toast(t("badLogin"), "bad");
      state.rider = { ...r, code, pin }; saveSession(); start();
    } catch (err) { GT.toast(err.message, "bad"); }
  });
  $("logoutBtn").onclick = () => { try { localStorage.removeItem("gt_rider"); localStorage.removeItem("gt_campaign"); } catch {} location.reload(); };
  $("langBtn").onclick = () => { lang = lang === "es" ? "en" : "es"; try { localStorage.setItem("gt_lang", lang); } catch {} applyLang(); };

  async function start() {
    $("logoutBtn").classList.remove("hidden");
    state.campaigns = await S.activeCampaigns();
    if (!state.campaigns.length) { show("vCampaigns"); $("campaignList").innerHTML = `<p class="muted">${t("noCampaigns")}</p>`; return; }
    let saved = null; try { saved = localStorage.getItem("gt_campaign"); } catch {}
    const pick = state.campaigns.find((c) => c.id === saved) || (state.campaigns.length === 1 ? state.campaigns[0] : null);
    if (pick) return openCampaign(pick);
    show("vCampaigns");
    $("campaignList").innerHTML = state.campaigns.map((c) => `<button class="btn-big" style="margin-bottom:10px;text-align:left" data-id="${c.id}">${GT.esc(c.name)}<div class="small muted">${GT.esc(c.client || "")}</div></button>`).join("");
    $("campaignList").querySelectorAll("button").forEach((b) => (b.onclick = () => openCampaign(state.campaigns.find((c) => c.id === b.dataset.id))));
  }
  $("switchCamp").onclick = () => { try { localStorage.removeItem("gt_campaign"); } catch {} state.campaign = null; start(); };

  async function openCampaign(c) {
    state.campaign = c; try { localStorage.setItem("gt_campaign", c.id); } catch {}
    show("vMain");
    $("campName").textContent = c.name;
    $("whoami").textContent = t("hello2", state.rider.name) + " · " + state.rider.code;
    $("switchCamp").classList.toggle("hidden", state.campaigns.length < 2);
    if (!state.map) {
      state.map = L.map("riderMap", { zoomControl: false }).setView(GT.BILBAO, 15);
      GT.tiles(state.map); state.layer = L.layerGroup().addTo(state.map);
      state.map.on("popupopen", (e) => loadPhotos(e.popup.getElement()));
    }
    state.spots = await S.spots(c.id);
    await refreshMine();
    const minePts = state.mine.filter((k) => k.lat != null).map((k) => [k.lat, k.lng]);
    const pts = state.spots.filter((s) => s.assigned_rider === state.rider.id).map((s) => [s.lat, s.lng]);
    const fit = minePts.length ? minePts : pts.length ? pts : state.spots.map((s) => [s.lat, s.lng]);
    if (fit.length) state.map.fitBounds(fit, { padding: [30, 30], maxZoom: 17 });
    setTimeout(() => state.map.invalidateSize(), 50);
  }

  async function refreshMine() {
    try { state.mine = await S.riderCheckins(state.rider.code, state.rider.pin, state.campaign.id); }
    catch (e) { if (/bad_login/.test(e.message)) return $("logoutBtn").onclick(); state.mine = []; }
    renderMap(); renderMine();
  }

  const pinIcon = (cls, size = 22, label = "") => L.divIcon({ className: "", html: `<div class="pin ${cls}" style="width:${size}px;height:${size}px">${label}</div>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
  const stLabel = () => ({ pending: t("pending"), verified: t("verifiedS"), rejected: t("rejected") });
  const spotName = (id) => state.spots.find((s) => s.id === id)?.name || "";

  function renderMap() {
    state.layer.clearLayers();
    // planned spots (only if the campaign has any)
    const done = new Set(state.mine.filter((k) => k.kind === "paste" && k.status !== "rejected").map((k) => k.spot_id));
    for (const s of state.spots) {
      const cls = done.has(s.id) ? "spot done" : s.assigned_rider === state.rider.id ? "spot mine" : "spot other";
      L.marker([s.lat, s.lng], { icon: pinIcon(cls) }).addTo(state.layer).bindPopup(`<b>${GT.esc(s.name)}</b>`);
    }
    // my posters, numbered in the order I pasted them
    const mine = state.mine.filter((k) => k.lat != null).slice().reverse();
    if (mine.length > 1) L.polyline(mine.map((k) => [k.lat, k.lng]), { color: "#c8ff2e", weight: 2, opacity: .6, dashArray: "4 6" }).addTo(state.layer);
    mine.forEach((k, i) => {
      L.marker([k.lat, k.lng], { icon: pinIcon("num " + k.status, 24, i + 1), zIndexOffset: 500 }).addTo(state.layer)
        .bindPopup(`<div data-ck="${k.id}"><img data-photo="${GT.esc(k.photo_path)}" alt="" style="min-height:100px;background:#000;cursor:zoom-in">
          <b>#${i + 1}</b> · ${GT.fmtTime(k.created_at)} <span class="chip ${k.status}">${stLabel()[k.status]}</span></div>`, { minWidth: 200 });
    });
    $("legendItems").innerHTML =
      `<span><i style="background:var(--warn)"></i>${t("pending")}</span> <span><i style="background:var(--ok)"></i>${t("verifiedS")}</span>` +
      (state.spots.length ? ` <span><i style="border:2px solid var(--accent);border-radius:3px"></i>${t("lgMine")}</span>` : "");
  }

  async function loadPhotos(root) {
    root.querySelectorAll("img[data-photo]").forEach(async (img) => {
      if (!img.getAttribute("src")) img.src = await S.photoUrl(img.dataset.photo);
      img.onclick = (e) => { e.stopPropagation(); GT.lightbox(img.src, img.dataset.cap || ""); };
    });
  }

  function renderMine() {
    const c = state.campaign, mine = state.mine;
    const ok = mine.filter((k) => k.status === "verified");
    const pay = ok.filter((k) => k.kind === "paste").length * c.pay_per_poster + ok.filter((k) => k.kind === "recheck").length * c.bonus_48h;
    $("stSent").textContent = mine.length; $("stOk").textContent = ok.length; $("stPay").textContent = GT.money(pay);
    const n = mine.length;
    $("myList").innerHTML = n ? mine.map((k, i) => `
      <div class="list-item" data-ck="${k.id}">
        <img class="thumb" data-photo="${GT.esc(k.photo_path || "")}" data-cap="#${n - i} · ${GT.esc(GT.fmtTime(k.created_at))}" alt="">
        <div class="grow">
          <div><b>#${n - i}</b> ${spotName(k.spot_id) ? `· ${GT.esc(spotName(k.spot_id))}` : ""} ${k.poster_code ? `<span class="small muted">· ${GT.esc(k.poster_code)}</span>` : ""}</div>
          <div class="small muted">${GT.fmtTime(k.created_at)} · ${k.kind === "recheck" ? t("recheckK") : t("paste")}</div>
          ${(k.flags || []).map((f) => `<span class="chip flag">${GT.esc(GT.FLAGS[f]?.[lang] || f)}</span>`).join(" ")}
        </div>
        <span class="chip ${k.status}">${stLabel()[k.status]}</span>
      </div>`).join("") : `<p class="muted">${t("empty")}</p>`;
    loadPhotos($("myList"));
    // tapping the row (not the photo) shows it on the map
    $("myList").querySelectorAll(".list-item").forEach((row) => (row.onclick = () => {
      const k = state.mine.find((x) => x.id === row.dataset.ck); if (!k || k.lat == null) return;
      state.map.setView([k.lat, k.lng], 18); window.scrollTo({ top: $("riderMap").offsetTop - 80, behavior: "smooth" });
      state.layer.eachLayer((m) => { if (m.getPopup && m.getPopup() && String(m.getPopup().getContent()).includes(k.id)) m.openPopup(); });
    }));
  }

  // ---------- where am I ----------
  $("locateBtn").onclick = async () => {
    const p = await GT.getPosition();
    if (p.error) return GT.toast(t("locFail"), "bad");
    showMe(p); state.map.setView([p.lat, p.lng], 17);
  };
  function showMe(p) {
    if (state.meMarker) state.meMarker.remove();
    state.meMarker = L.marker([p.lat, p.lng], { icon: L.divIcon({ className: "", html: '<div class="pin me"></div>', iconSize: [16, 16], iconAnchor: [8, 8] }) }).addTo(state.map);
  }

  // ---------- capture ----------
  $("pasteBtn").onclick = () => { state.kind = "paste"; openCamera(); };
  $("recheckBtn").onclick = () => { state.kind = "recheck"; openCamera(); };
  function openCamera() { $("camInput").value = ""; $("camInput").click(); }

  $("camInput").addEventListener("change", async (e) => {
    const file = e.target.files && e.target.files[0]; if (!file) return;
    const capturedAt = new Date().toISOString();
    const sheet = openSheet(`<h2>${t("review")}</h2><div class="spinner"></div><p class="muted" style="text-align:center">${t("locating")}</p>`);
    const [pos, exif, img] = await Promise.all([GT.getPosition(), GT.readExif(file), GT.compress(file).catch(() => null)]);
    if (!img) { sheet.close(); return GT.toast("Photo error", "bad"); }
    if (!pos.error) showMe(pos);
    renderReview(sheet, { file, capturedAt, pos, exif, img });
  });

  function openSheet(html) {
    const bg = document.createElement("div"); bg.className = "sheet-bg";
    bg.innerHTML = `<div class="sheet">${html}</div>`; document.body.appendChild(bg);
    return { el: bg.firstChild, close: () => bg.remove() };
  }

  function renderReview(sheet, d) {
    const has = !d.pos.error;
    const sorted = state.spots.map((s) => ({ s, d: has ? GT.distanceM(d.pos.lat, d.pos.lng, s.lat, s.lng) : null }))
      .sort((a, b) => (a.d ?? 0) - (b.d ?? 0) || (b.s.assigned_rider === state.rider.id) - (a.s.assigned_rider === state.rider.id));
    const previewUrl = URL.createObjectURL(d.img.blob);
    sheet.el.innerHTML = `
      <h2>${state.kind === "recheck" ? t("kindRecheck") : t("kindPaste")}</h2>
      <img class="preview" src="${previewUrl}" alt="">
      <p class="small" style="color:${has ? "var(--ok)" : "var(--warn)"}">${has ? t("gpsOk", d.pos.accuracy) : t("gpsNo")}</p>
      <div class="${sorted.length ? "" : "hidden"}"><label>${t("spot")}</label>
      <select id="rvSpot">${sorted.length ? sorted.map((x, i) => `<option value="${x.s.id}">${GT.esc(x.s.name)}${x.d != null ? ` — ${GT.fmtDist(x.d)}` : ""}${i === 0 && has ? ` (${t("nearest")})` : ""}</option>`).join("") : `<option value="">—</option>`}</select></div>
      <div id="rvWarn"></div>
      <label>${t("posterCode")}</label>
      <input id="rvCode" placeholder="${GT.esc(state.rider.code)}-07" autocapitalize="characters">
      <div style="height:14px"></div>
      <button id="rvSend" class="btn-accent btn-big">${t("send")}</button>
      <div class="row" style="margin-top:8px"><button id="rvRetake" class="grow">${t("retake")}</button><button id="rvCancel" class="grow btn-ghost">${t("cancel")}</button></div>`;
    const warn = () => {
      const s = state.spots.find((x) => x.id === sheet.el.querySelector("#rvSpot").value); const w = [];
      if (has && s) { const dist = GT.distanceM(d.pos.lat, d.pos.lng, s.lat, s.lng); if (dist > state.campaign.max_distance_m) w.push(t("farWarn", GT.fmtDist(dist))); }
      if (has && d.pos.accuracy > 100) w.push(t("weakWarn"));
      sheet.el.querySelector("#rvWarn").innerHTML = w.map((x) => `<p class="small" style="color:var(--pink)">⚠ ${GT.esc(x)}</p>`).join("");
    };
    sheet.el.querySelector("#rvSpot").onchange = warn; warn();
    const close = () => { URL.revokeObjectURL(previewUrl); sheet.close(); };
    sheet.el.querySelector("#rvCancel").onclick = close;
    sheet.el.querySelector("#rvRetake").onclick = () => { close(); openCamera(); };
    sheet.el.querySelector("#rvSend").onclick = async (ev) => {
      const btn = ev.currentTarget; btn.disabled = true; btn.textContent = t("sending");
      try {
        const photoPath = await S.uploadPhoto(state.campaign.id, d.img.blob);
        await S.submitCheckin({
          code: state.rider.code, pin: state.rider.pin, campaignId: state.campaign.id, spotId: sheet.el.querySelector("#rvSpot").value || null,
          kind: state.kind, posterCode: sheet.el.querySelector("#rvCode").value, photoPath,
          lat: has ? d.pos.lat : null, lng: has ? d.pos.lng : null, accuracy: has ? d.pos.accuracy : null, capturedAt: d.capturedAt,
          exifTime: d.exif.time || null, exifLat: d.exif.lat ?? null, exifLng: d.exif.lng ?? null, hash: d.img.hash,
        });
        close(); GT.toast(t("sentOk"), "ok"); refreshMine();
      } catch (err) {
        console.error(err); btn.disabled = false; btn.textContent = t("send"); GT.toast(t("sendFail"), "bad");
      }
    };
  }

  // ---------- boot ----------
  (async function boot() {
    if (S.mode === "demo") { $("demoBadge").classList.remove("hidden"); $("demoHint").classList.remove("hidden"); }
    applyLang();
    try { state.rider = JSON.parse(localStorage.getItem("gt_rider")); } catch {}
    if (state.rider) {
      try { if (await S.riderLogin(state.rider.code, state.rider.pin)) return start(); } catch {}
      state.rider = null;
    }
    show("vLogin");
  })();
})();
