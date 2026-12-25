/**
 * tv.js — Cliente del TV Samsung "Nowartt" (Tizen, 192.168.1.28)
 *
 * Canales usados (verificados en este firmware):
 *  - wss://TV:8002/api/v2/channels/samsung.remote.control  → teclas + texto (token)
 *  - http://TV:8080/ws/apps/<Name>                          → DIAL launch (necesita header Origin)
 *  - http://TV:8001/api/v2/?token=...                       → estado del dispositivo
 *
 * Descubrimientos clave de este TV:
 *  - El pairing solo se hace por 8002 TLS (8001 responde unauthorized siempre)
 *  - DIAL POST exige un header Origin (ej. https://www.youtube.com) o devuelve 403
 *  - ed.apps.launch / ms.application.start están silenciados/no existentes: NO usar
 *  - KEY_DISNEY funciona; los otros keycodes de apps no existen
 *  - AirPlay nativo en puerto 7000 (AirTunes) — casting directo desde iPhone/Mac
 */
import WebSocket from "ws";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const TV_IP = process.env.TV_IP || "192.168.1.28";
export const TOKEN_FILE = process.env.TV_TOKEN_FILE || path.join(__dirname, "..", "phase0", "tv-token.txt");

const DIAL_PORT = 8080;
const CLIENT_NAME = Buffer.from("NowarttCast").toString("base64");

export class TVClient {
  constructor() {
    this.ws = null;
    this.connected = false;
    this.reconnectTimer = null;
    this.token = null;
    this.listeners = new Set();
  }

  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(ev) { for (const fn of this.listeners) fn(ev); }

  async loadToken() {
    try { this.token = (await readFile(TOKEN_FILE, "utf8")).trim(); }
    catch { this.token = null; }
    return this.token;
  }

  /** Conexión persistente con reconexión automática. */
  async connect() {
    if (!this.token) await this.loadToken();
    if (!this.token) throw new Error("Sin token: ejecutar el pairing primero");

    const url = `wss://${TV_IP}:8002/api/v2/channels/samsung.remote.control?name=${CLIENT_NAME}&token=${this.token}`;
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url, { rejectUnauthorized: false });
      let settled = false;
      ws.on("open", () => {});
      ws.on("message", (raw) => {
        let msg;
        try { msg = JSON.parse(raw.toString()); } catch { return; }
        if (msg.event === "ms.channel.connect") {
          this.ws = ws;
          this.connected = true;
          this.emit({ type: "connected" });
          if (!settled) { settled = true; resolve(); }
        } else if (msg.event === "ms.channel.unauthorized") {
          this.connected = false;
          if (!settled) { settled = true; reject(new Error("unauthorized")); }
          else this.scheduleReconnect();
        } else if (msg.event === "ms.channel.disconnect") {
          this.connected = false;
          this.emit({ type: "disconnected" });
          this.scheduleReconnect();
        }
      });
      ws.on("error", (err) => {
        if (!settled) { settled = true; reject(err); }
      });
      ws.on("close", () => {
        this.connected = false;
        this.ws = null;
        this.emit({ type: "disconnected" });
        this.scheduleReconnect();
      });
    });
  }

  scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      try { await this.connect(); } catch { this.scheduleReconnect(); }
    }, 1500);
  }

  /** Tecla remota: KEY_VOLUP, KEY_ENTER, KEY_RIGHT, KEY_DISNEY… */
  sendKey(key) {
    if (!this.connected) throw new Error("TV no conectado");
    this.ws.send(JSON.stringify({
      method: "ms.remote.control",
      params: { Cmd: "Click", DataOfCmd: key, Option: "false", TypeOfRemote: "SendRemoteKey" },
    }));
  }

  /** Texto al TV (IME sincronizado). Envía en base64 + señal de fin. */
  sendText(text) {
    if (!this.connected) throw new Error("TV no conectado");
    const b64 = Buffer.from(text, "utf8").toString("base64");
    this.ws.send(JSON.stringify({
      method: "ms.remote.control",
      params: { Cmd: b64, DataOfCmd: b64, Option: "false", TypeOfRemote: "SendInputString" },
    }));
    this.ws.send(JSON.stringify({
      method: "ms.remote.control",
      params: { TypeOfRemote: "SendInputEnd" },
    }));
  }

  /** Estado del dispositivo vía REST (power, modelo, etc.). */
  async getDeviceInfo() {
    try {
      const res = await fetch(`http://${TV_IP}:8001/api/v2/?token=${this.token}`);
      if (!res.ok) return null;
      const json = await res.json();
      return {
        power: json.device?.PowerState === "on",
        name: json.device?.name,
        model: json.device?.modelName,
        connected: this.connected,
      };
    } catch { return null; }
  }
}

/** Lanzamiento DIAL — NO requiere token, pero SÍ header Origin. */
export async function dialLaunch(dialName, origin, body = "") {
  const res = await fetch(`http://${TV_IP}:${DIAL_PORT}/ws/apps/${dialName}`, {
    method: "POST",
    headers: {
      "Origin": origin,
      "Content-Type": "application/x-www-form-urlencoded",
      "Content-Length": body ? String(body.length) : "0",
    },
    body,
  });
  return res.status; // 201 = lanzado, 403 = origin incorrecto, 404 = app no expuesta
}

export async function dialState(dialName) {
  try {
    const res = await fetch(`http://${TV_IP}:${DIAL_PORT}/ws/apps/${dialName}`);
    if (!res.ok) return null;
    const xml = await res.text();
    return /<state>([a-z]+)<\/state>/.exec(xml)?.[1] ?? null;
  } catch { return null; }
}
