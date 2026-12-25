/* NowarttCast — cliente de UI: API optimista, WS en vivo, cero frameworks */
const $ = (sel) => document.querySelector(sel);
const api = location.origin;

/* ---------- estado ---------- */
let APPS = [];
let WSOK = false;

const wsUrl = (location.protocol === "https:" ? "wss://" : "ws://") + location.host;
let sock;
function connectWS() {
  sock = new WebSocket(wsUrl);
  sock.onopen = () => { lastPong = Date.now(); setWS(true); };
  sock.onclose = () => { setWS(false); setTimeout(connectWS, 800); };
  sock.onmessage = (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }
    if (m.type === "pong") lastPong = Date.now();
    else if (m.type === "tvError") toast(`⚠️ ${m.message}`);
  };
}
function setWS(ok) {
  WSOK = ok;
  $("#statusDot").className = ok ? "brand-dot ok" : "brand-dot down";
  $("#tvStatus").textContent = ok ? "TV conectado" : "reconectando…";
}
sock = connectWS();

/* ---------- utils ---------- */
let toastTimer;
function toast(msg) {
  const t = $("#toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 1800);
}

function fire(url, body) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => null);
}

/* canal de teclas: WS vivo si está disponible (latencia mínima), HTTP como fallback */
let lastPong = Date.now();
function sendKey(key) {
  try {
    if (WSOK && sock.readyState === 1) { sock.send(JSON.stringify({ type: "key", key })); return; }
  } catch { /* cae al fallback */ }
  fire(`/api/key/${key}`);
}
function sendTextToTV(text) {
  try {
    if (WSOK && sock.readyState === 1) { sock.send(JSON.stringify({ type: "text", text })); return; }
  } catch { /* cae al fallback */ }
  fire("/api/text", { text });
}
/* watchdog anti-zombi: el WS de iOS muere en silencio al bloquear la pantalla */
setInterval(() => {
  if (sock.readyState === 1) {
    if (Date.now() - lastPong > 6000) {
      try { sock.close(); } catch {}
      return; // onclose → reconexión automática
    }
    sock.send(JSON.stringify({ type: "ping" }));
  }
}, 2500);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && sock.readyState === 1) {
    lastPong = Date.now() - 7000;  // fuerza chequeo inmediato del watchdog
    sock.send(JSON.stringify({ type: "ping" }));
  }
});

/* repite la tecla mientras se mantiene presionado (D-pad/vol fluido) */
function holdable(el, fn) {
  let t1, t2;
  const start = (e) => {
    e.preventDefault();
    fn();
    t1 = setTimeout(() => { t2 = setInterval(fn, 110); }, 350);
  };
  const stop = () => { clearTimeout(t1); clearInterval(t2); };
  el.addEventListener("pointerdown", start);
  ["pointerup", "pointerleave", "pointercancel"].forEach((ev) => el.addEventListener(ev, stop));
}

/* ---------- grilla de apps ---------- */
const LOGOS = {
  netflix: "NETFLIX", youtube: "▶", prime: "prime", disney: "Disney+",
  ytmusic: "YT♪", apple: " tv+", crunchyroll: "CR",
};
function renderApps() {
  const grid = $("#apps");
  grid.innerHTML = "";
  for (const app of APPS) {
    if (app.hidden) continue;
    const b = document.createElement("button");
    b.className = `tile ${app.id}`;
    const logo = app.logo
      ? `<img class="tile-logo-img" src="${app.logo}" alt="${app.name}" loading="eager">`
      : `<span class="tile-logo">${LOGOS[app.id] || app.name}</span>`;
    b.innerHTML = `${logo}<span class="tile-sub">${app.name}</span>`;
    b.addEventListener("click", async () => {
      if (recalibrating) return;                      // no lanzar mientras grabamos
      b.classList.add("launched");                    // UI optimista
      const r = await fire(`/api/launch/${app.id}`);
      const d = await r?.json();
      setTimeout(() => b.classList.remove("launched"), 900);
      if (d?.ok) toast(`${app.name} → TV`);
      else if (d?.status === 404) toast(`${app.name}: no disponible por API en este TV`);
      else toast(`Error lanzando ${app.name}`);
    });
    /* long-press → modo calibración */
    let lp;
    b.addEventListener("pointerdown", () => {
      lp = setTimeout(() => startCalibration(app.id, app.name), 650);
    });
    ["pointerup", "pointerleave", "pointercancel", "click"].forEach((ev) =>
      b.addEventListener(ev, () => clearTimeout(lp)));
    grid.appendChild(b);
  }
}

/* ---------- calibración de lanzamiento (navegación grabada) ---------- */
let recalibrating = false;
async function startCalibration(appId, name) {
  if (!confirm(`${name}: calibrar lanzamiento.\n\nEl TV irá al Home. Navega con el remoto hasta destacar la app de ${name} y luego pulsa "Listo" aquí.`)) return;
  await fire("/api/calibrate/start", { appId });
  recalibrating = true;
  const bar = $("#calibBar");
  bar.hidden = false;
  bar.dataset.appId = appId;
  bar.querySelector(".calib-name").textContent = name;
  toast("🔴 Grabando — navega hasta la app en el TV");
}
async function finishCalibration(save) {
  const bar = $("#calibBar");
  const appId = bar.dataset.appId;
  bar.hidden = true;
  recalibrating = false;
  if (!save) { await fire("/api/calibrate/cancel"); toast("Calibración cancelada"); return; }
  const r = await fire("/api/calibrate/finish", { appId });
  const d = await r?.json();
  if (d?.ok) {
    toast(`✅ ${appId}: ruta guardada (${d.sequence.length} teclas) — probando…`);
    setTimeout(() => fire(`/api/launch/${appId}`), 600);
  } else toast(`⚠️ ${d?.error || "no se grabaron teclas"}`);
}

async function loadApps() {
  try {
    const r = await fetch("/api/apps");
    const d = await r.json();
    APPS = d.apps;
    renderApps();
  } catch { toast("No pude cargar las apps"); }
}

/* ---------- remoto ---------- */
function openSheet(id) { document.querySelectorAll(".sheet").forEach((s) => s.classList.remove("open")); $(id).classList.add("open"); }
function closeSheets() { document.querySelectorAll(".sheet").forEach((s) => s.classList.remove("open")); }
$("#btnRemote").addEventListener("click", () => openSheet("#remoteSheet"));
$("#btnKeyboard").addEventListener("click", () => { openSheet("#keyboardSheet"); $("#kbInput").focus(); });
document.querySelectorAll("[data-close]").forEach((b) =>
  b.addEventListener("click", closeSheets));
document.querySelectorAll("[data-key]").forEach((el) => {
  holdable(el, () => sendKey(el.dataset.key));
});
$("#btnPower").addEventListener("click", async () => {
  const r = await fire("/api/key/KEY_POWER");
  toast(r?.ok ? "TV ⏻" : "Error");
});

/* ---------- teclado ---------- */
$("#kbSend").addEventListener("click", async () => {
  const text = $("#kbInput").value;
  if (!text) return;
  sendTextToTV(text);
  toast("Texto enviado al TV");
  $("#kbInput").value = "";
});
$("#kbInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("#kbSend").click();
});

/* ---------- gestos: swipe ← abre remoto · swipe → abre teclado ---------- */
let gStart = null;
document.addEventListener("touchstart", (e) => {
  const t = e.touches[0];
  gStart = { x: t.clientX, y: t.clientY, inSheet: !!e.target.closest(".sheet") };
}, { passive: true });
document.addEventListener("touchend", (e) => {
  if (!gStart || gStart.inSheet) return;   // dentro de un panel: sin gestos
  const t = e.changedTouches[0];
  const dx = t.clientX - gStart.x, dy = t.clientY - gStart.y;
  gStart = null;
  if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.6) return; // no es swipe horizontal
  if (dx < 0) { openSheet("#remoteSheet"); toast("🎮 Control remoto"); }
  else { openSheet("#keyboardSheet"); $("#kbInput").focus(); toast("⌨️ Teclado"); }
}, { passive: true });

/* ---------- service worker: app instalable, arranque instantáneo ---------- */
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}

/* ---------- arranque: precalentar en paralelo ---------- */
loadApps();
fetch("/api/status").then((r) => r.json()).then((d) => {
  $("#tvStatus").textContent = d.power ? `TV encendido · ${d.name}` : "TV apagado";
}).catch(() => {});
