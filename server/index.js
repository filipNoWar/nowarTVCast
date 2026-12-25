/**
 * index.js — Servidor NowarttCast (puerto 3000)
 * API HTTP para la UI + cliente persistente al TV.
 */
import http from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { TVClient, dialLaunch, dialState, TV_IP, TOKEN_FILE } from "./tv.js";
import { WebSocketServer } from "ws";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3001;
const WEB_DIR = path.join(__dirname, "..", "web");
const APPS_FILE = path.join(__dirname, "apps.json");

const tv = new TVClient();
let appsConfig = null;
const calib = { active: false, appId: null, keys: [] };

async function saveAppsConfig() {
  await writeFile(APPS_FILE, JSON.stringify(appsConfig, null, 2) + "\n");
}

async function loadApps() {
  appsConfig = JSON.parse(await readFile(APPS_FILE, "utf8"));
}

function json(res, code, data) {
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

async function body(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString()); } catch { return {}; }
}

/** Lanza una app según su método configurado (DIAL, tecla dedicada o navegación calibrada). */
async function launchApp(id, extra = {}) {
  const app = appsConfig.apps.find((a) => a.id === id);
  if (!app) return { error: "app no encontrada", code: 404 };
  const L = app.launch;
  if (L.dial) {
    const status = await dialLaunch(L.dial, L.origin, extra.body || "");
    return { ok: status === 201, status, method: "dial", app: app.name };
  }
  if (L.nav?.length) {
    // ruta calibrada: HOME + secuencia grabada de flechas/ENTER
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      tv.sendKey("KEY_HOME");
      await sleep(1600); // margen amplio: el home del TV tarda en estar listo
      for (const k of L.nav) { tv.sendKey(k); await sleep(200); }
      return { ok: true, method: "nav", app: app.name };
    } catch (e) { return { ok: false, error: String(e), method: "nav" }; }
  }
  if (L.key) {
    try { tv.sendKey(L.key); return { ok: true, method: "key", app: app.name }; }
    catch (e) { return { ok: false, error: String(e), method: "key" }; }
  }
  return { ok: false, error: "sin método de lanzamiento" };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const p = url.pathname;
  console.log(`[http] ${req.method} ${p} desde ${req.socket.remoteAddress}`);
  try {
    // ---- API ----
    if (p === "/api/apps" && req.method === "GET") {
      const states = await Promise.all(
        appsConfig.apps.map(async (a) => ({ id: a.id, state: a.launch.dial ? await dialState(a.launch.dial) : null }))
      );
      return json(res, 200, { apps: appsConfig.apps, states, keys: appsConfig.remoteKeys });
    }
    if (p.startsWith("/api/launch/") && req.method === "POST") {
      const id = p.split("/")[3];
      const b = await body(req);
      return json(res, 200, await launchApp(id, b));
    }
    // ---- calibración de apps (rutas de navegación grabadas) ----
    if (p === "/api/calibrate/start" && req.method === "POST") {
      const b = await body(req);
      calib.active = true; calib.appId = b.appId; calib.keys = [];
      try { tv.sendKey("KEY_HOME"); } catch {}
      return json(res, 200, { ok: true, recording: true });
    }
    if (p === "/api/calibrate/finish" && req.method === "POST") {
      const b = await body(req);
      const appId = b.appId || calib.appId;
      const app = appsConfig.apps.find((a) => a.id === appId);
      if (!app) return json(res, 404, { error: "app no encontrada" });
      if (!calib.keys.length) return json(res, 400, { error: "no se grabaron teclas" });
      app.launch = { nav: [...calib.keys] };
      delete app.status;
      await saveAppsConfig();
      const seq = [...calib.keys];
      calib.active = false; calib.keys = [];
      return json(res, 200, { ok: true, appId, sequence: seq });
    }
    if (p === "/api/calibrate/cancel" && req.method === "POST") {
      calib.active = false; calib.keys = [];
      return json(res, 200, { ok: true });
    }
    if (p === "/api/calibrate" && req.method === "GET") {
      return json(res, 200, { active: calib.active, appId: calib.appId, count: calib.keys.length });
    }
    if (p.startsWith("/api/key/") && req.method === "POST") {
      const key = p.split("/")[3];
      tv.sendKey(key);
      if (calib.active) calib.keys.push(key);   // grabar también por la vía HTTP
      return json(res, 200, { ok: true, key });
    }
    if (p === "/api/text" && req.method === "POST") {
      const b = await body(req);
      if (!b.text) return json(res, 400, { error: "falta text" });
      tv.sendText(b.text);
      return json(res, 200, { ok: true });
    }
    if (p === "/api/status" && req.method === "GET") {
      return json(res, 200, { tvConnected: tv.connected, ...(await tv.getDeviceInfo()) });
    }
    if (p === "/api/pair" && req.method === "POST") {
      // Re-emparejamiento: intenta sin token y espera el popup (el usuario acepta)
      const name = Buffer.from("NowarttCast").toString("base64");
      const WebSocket = (await import("ws")).default;
      return new Promise((resolve) => {
        const ws = new WebSocket(`wss://${TV_IP}:8002/api/v2/channels/samsung.remote.control?name=${name}`, { rejectUnauthorized: false });
        const t = setTimeout(() => { ws.close(); resolve(json(res, 408, { error: "popup no aceptado a tiempo" })); }, 45000);
        ws.on("message", (raw) => {
          const msg = JSON.parse(raw.toString());
          if (msg.event === "ms.channel.connect" && msg.data?.token) {
            clearTimeout(t);
            const token = msg.data.token;
            tv.token = token;
            writeFile(TOKEN_FILE, token).then(() => tv.connect().catch(() => {}));
            ws.close();
            resolve(json(res, 200, { ok: true, token }));
          }
        });
        ws.on("error", () => { clearTimeout(t); resolve(json(res, 500, { error: "error de conexión" })); });
      });
    }

    // ---- estáticos (Fase 2) ----
    const safe = path.normalize(p).replace(/^(\.\.[/\\])+/, "");
    const file = path.join(WEB_DIR, safe === "/" ? "index.html" : safe);
    if (file.startsWith(WEB_DIR)) {
      try {
        const data = await readFile(file);
        const ext = path.extname(file);
        const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png" };
        res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream", "Cache-Control": "no-store, max-age=0" });
        return res.end(data);
      } catch { /* cae a 404 */ }
    }
    return json(res, 404, { error: "not found" });
  } catch (e) {
    return json(res, 500, { error: String(e) });
  }
});

// WebSocket del servidor → UI (eventos de estado en vivo + canal de teclas UI→servidor)
const wss = new WebSocketServer({ server });
wss.on("connection", (ws) => {
  ws.on("message", (raw) => {
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    try {
      if (m.type === "key" && typeof m.key === "string") {
        console.log(`[key] ${m.key}`);
        tv.sendKey(m.key);
        // si hay una calibración activa, registrar la tecla
        if (calib.active) calib.keys.push(m.key);
      } else if (m.type === "text" && typeof m.text === "string") {
        console.log(`[text] ${m.text.length} chars`);
        tv.sendText(m.text);
      } else if (m.type === "ping") {
        ws.send(JSON.stringify({ type: "pong" }));
      }
    } catch (e) {
      console.log("[error] envío falló:", e.message);
      try { ws.send(JSON.stringify({ type: "tvError", message: "TV no conectado" })); } catch {}
    }
  });
});
tv.on((ev) => {
  const data = JSON.stringify(ev);
  for (const c of wss.clients) if (c.readyState === 1) c.send(data);
});

server.listen(PORT, () => console.log(`[NowarttCast] API en http://0.0.0.0:${PORT}`));

// arranque: cargar config + conectar al TV con reconexión automática
await loadApps();
await tv.loadToken();
tv.connect().then(() => console.log("[NowarttCast] TV conectado (WS persistente)"))
  .catch((e) => { console.log("[NowarttCast] TV no conectado aún:", e.message, "— reintentando..."); tv.scheduleReconnect(); });
