// Shared helpers for rider + admin pages
(function () {
  const GT = (window.GT = window.GT || {});

  GT.distanceM = function (lat1, lng1, lat2, lng2) {
    const R = 6371000, toR = (d) => (d * Math.PI) / 180;
    const dLat = toR(lat2 - lat1), dLng = toR(lng2 - lng1);
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(toR(lat1)) * Math.cos(toR(lat2)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  };

  GT.esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  GT.uid = () => (crypto.randomUUID ? crypto.randomUUID() : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0; return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  }));

  GT.loadImage = (blob) => new Promise((res, rej) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => res({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error("image_load")); };
    img.src = url;
  });

  // Resize to max side, JPEG. Browsers apply EXIF orientation when drawing.
  GT.compress = async function (file, maxSide = 1600, quality = 0.8) {
    const { img, url } = await GT.loadImage(file);
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    c.getContext("2d").drawImage(img, 0, 0, w, h);
    const hash = GT.dHash(img);
    URL.revokeObjectURL(url);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", quality));
    return { blob, hash, width: w, height: h };
  };

  // 64-bit difference hash → 16 hex chars. Near-identical photos give near-identical hashes.
  GT.dHash = function (img) {
    const c = document.createElement("canvas"); c.width = 9; c.height = 8;
    const ctx = c.getContext("2d"); ctx.drawImage(img, 0, 0, 9, 8);
    const d = ctx.getImageData(0, 0, 9, 8).data, g = [];
    for (let i = 0; i < d.length; i += 4) g.push(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114);
    let hex = "";
    for (let y = 0; y < 8; y++) {
      let byte = 0;
      for (let x = 0; x < 8; x++) byte = (byte << 1) | (g[y * 9 + x] > g[y * 9 + x + 1] ? 1 : 0);
      hex += byte.toString(16).padStart(2, "0");
    }
    return hex;
  };

  GT.hashDiff = function (a, b) {
    if (!a || !b || a.length !== 16 || b.length !== 16) return 64;
    let n = 0;
    for (let i = 0; i < 16; i++) { let x = parseInt(a[i], 16) ^ parseInt(b[i], 16); while (x) { n += x & 1; x >>= 1; } }
    return n;
  };

  GT.readExif = async function (file) {
    try {
      if (!window.exifr) return {};
      const e = await window.exifr.parse(file, { gps: true, pick: ["DateTimeOriginal", "CreateDate", "latitude", "longitude"] });
      if (!e) return {};
      const t = e.DateTimeOriginal || e.CreateDate;
      return { time: t instanceof Date && !isNaN(t) ? t.toISOString() : null, lat: e.latitude ?? null, lng: e.longitude ?? null };
    } catch { return {}; }
  };

  GT.getPosition = () => new Promise((res) => {
    if (!navigator.geolocation) return res({ error: "unsupported" });
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => res({ error: e.code === 1 ? "denied" : "unavailable" }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  });

  GT.fmtTime = (iso) => {
    if (!iso) return "—";
    const d = new Date(iso);
    return d.toLocaleString(undefined, { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  };
  GT.fmtDist = (m) => (m == null ? "—" : m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);
  GT.money = (n) => `${(GT_CONFIG.CURRENCY || "€")}${Number(n || 0).toFixed(2)}`;

  GT.FLAGS = {
    far_from_spot: { es: "Lejos del punto", en: "Far from spot" },
    weak_gps: { es: "GPS débil", en: "Weak GPS" },
    no_gps: { es: "Sin GPS", en: "No GPS" },
    old_photo: { es: "Foto antigua", en: "Old photo" },
    late_upload: { es: "Enviada tarde", en: "Sent late" },
    duplicate_photo: { es: "Foto repetida", en: "Duplicate photo" },
  };

  // Same rules as submit_checkin() in schema.sql — used in demo mode.
  GT.computeFlags = function ({ lat, lng, accuracy, capturedAt, exifTime, hash, spot, maxDist, otherHashes }) {
    const flags = []; let dist = null;
    if (lat == null) flags.push("no_gps");
    else {
      if (spot) { dist = GT.distanceM(lat, lng, spot.lat, spot.lng); if (dist > maxDist) flags.push("far_from_spot"); }
      if (accuracy == null || accuracy > 100) flags.push("weak_gps");
    }
    if (exifTime && capturedAt && Math.abs(new Date(capturedAt) - new Date(exifTime)) > 900e3) flags.push("old_photo");
    if (capturedAt && Math.abs(Date.now() - new Date(capturedAt)) > 1800e3) flags.push("late_upload");
    if (hash && otherHashes.some((h) => GT.hashDiff(h, hash) <= 4)) flags.push("duplicate_photo");
    return { flags, dist };
  };

  GT.nearestSpot = function (spots, lat, lng) {
    let best = null, bestD = Infinity;
    for (const s of spots) { const d = GT.distanceM(lat, lng, s.lat, s.lng); if (d < bestD) { best = s; bestD = d; } }
    return best ? { spot: best, dist: bestD } : null;
  };

  GT.toast = function (msg, kind = "") {
    let el = document.getElementById("toast");
    if (!el) { el = document.createElement("div"); el.id = "toast"; document.body.appendChild(el); }
    el.className = "show " + kind; el.textContent = msg;
    clearTimeout(GT._tt); GT._tt = setTimeout(() => (el.className = ""), 3200);
  };

  GT.tiles = function (map) {
    // OpenStreetMap tiles (no API key). Darkened with a CSS filter (.gt-dark-tiles).
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, className: "gt-dark-tiles",
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
  };

  GT.lightbox = function (src, caption = "") {
    if (!src) return;
    const lb = document.createElement("div"); lb.className = "lightbox";
    lb.innerHTML = `<figure style="margin:0;text-align:center"><img src="${src}" alt="">${caption ? `<figcaption class="small" style="color:#ccc;margin-top:8px">${GT.esc(caption)}</figcaption>` : ""}</figure>`;
    lb.onclick = () => lb.remove(); document.body.appendChild(lb);
  };

  GT.BILBAO = [43.2569, -2.9236];
})();
