# 📺 NowarttCast

**Hub de control estilo Apple TV para tu TV Samsung** — convierte cualquier teléfono de tu red WiFi en el cerebro de tu TV: lanza apps, controla la navegación, escribe con teclado real, todo con una interfaz de vidrio estilo tvOS y respuesta instantánea.

> Construido para el TV Samsung **"Nowartt"** (UN32H5000FKXZL, Tizen) pero funciona con
> cualquier Samsung Tizen 2018+ cambiando una línea de configuración.

---

## ✨ Qué hace

| Función | Detalle |
|---|---|
| 🚀 **Launcher** | Grilla estilo Apple TV con logos reales. Un toque abre la app en el TV |
| 🎮 **Control remoto** | D-pad circular con repeat fluido, volumen, play/pausa, home, power |
| ⌨️ **Teclado para el TV** | Escribes desde el celular y el texto entra en el TV (IME sincronizado) |
| 👆 **Gestos** | Swipe ← → remoto · Swipe → → teclado |
| 🧭 **Calibración de apps** | Long-press en un tile graba la ruta de navegación para apps sin API |
| 📱 **PWA instalable** | Ícono propio, pantalla completa, arranque instantáneo (service worker) |
| 🔄 **Resiliente** | Reconexión automática al TV y al servidor; watchdog anti-WebSocket-zombi |

**Apps cubiertas:** Netflix, YouTube, Prime Video, Disney+, Crunchyroll, YouTube Music
(métodos: DIAL API · tecla dedicada · ruta calibrada — ver sección técnica).

---

## 🏗️ Arquitectura

```
┌──────────────┐   HTTP + WebSocket    ┌─────────────────┐  WebSocket TLS   ┌─────────────┐
│ Celular/Mac   │ ────────────────────▶ │  Servidor Node   │ ────────────────▶ │ TV Samsung  │
│ PWA tvOS UI   │   (red local, LAN)    │  puerto 3001     │   :8002 control   │ (Tizen)     │
└──────────────┘                        │  ws + vanilla    │   :8080 DIAL      └─────────────┘
                                        └─────────────────┘
```

- **UI**: HTML/CSS/JS vanilla, cero frameworks, cero build. Payload total ≈ 16 KB.
- **Servidor**: Node.js con `ws`. Conexión **persistente** al TV (lanzar apps no paga handshake).
- **API**: HTTP para acciones + WebSocket para teclas en tiempo real y eventos de estado.
- **Todo local**: nada de cloud, todo vive en tu LAN.

---

## 🧪 Descubrimientos técnicos (lo que costó averiguar)

Documentados para la comunidad — estos son los secretos que hicimos funcionar a fuerza de prueba y error:

1. **El pairing de Tizen moderno SOLO funciona por el puerto 8002 (TLS).**
   El puerto 8001 responde `ms.channel.unauthorized` siempre en firmwares 2018+,
   incluso sin haber rechazado nada. El popup "¿Permitir?" solo aparece vía `wss://`.

2. **DIAL exige header `Origin`.** Los POST a `http://TV:8080/ws/apps/<Name>`
   responden 403 si no llevan `Origin` (ej. `https://www.youtube.com` para YouTube,
   `https://www.amazon.com` para Prime). Con el header correcto → `201 Created`.

3. **Los comandos modernos de lanzamiento están silenciados en este firmware.**
   `ed.apps.launch` (emit) no-op silencioso; `ms.application.start` "unrecognized".
   Quedan: DIAL REST, teclas dedicadas y navegación calibrada.

4. **Keycodes dedicados**: `KEY_DISNEY` existe y lanza Disney+. `KEY_NETFLIX`,
   `KEY_YOUTUBE`, `KEY_CRUNCHYROLL`, `KEY_APPLE_TV` no existen en este firmware.

5. **El deep-link de YouTube con video específico (`v=ID`) es inestable** en
   firmwares recientes: a veces intenta reproducir, a veces lo ignora. Para contenido
   puntual: cast nativo de YouTube o AirPlay (el TV lo trae en el puerto 7000).

6. **Text input**: `ms.remote.control` con `TypeOfRemote: SendInputString`
   (texto en base64) + `SendInputEnd`.

7. **Los WebSockets de iOS mueren en silencio** al bloquear la pantalla.
   Solución: heartbeat cada 2.5s con watchdog de 6s + reconexión + fallback HTTP.

---

## 🚀 Instalación y uso

### Requisitos
- Node.js 18+
- TV Samsung Tizen y la Mac en la misma WiFi

### 1. Emparejar con el TV (una sola vez)
```bash
python3 phase0/pair.py "MiControl"
# → aparece popup en el TV → "Permitir" → se guarda el token en phase0/tv-token.txt
```

### 2. Arrancar el servidor
```bash
npm install
npm start            # → http://<IP-de-tu-mac>:3001
```

### 3. (Opcional) Auto-arranque en macOS
```bash
cp LaunchAgents/com.nowarttcast.server.plist ~/Library/LaunchAgents/
launchctl load ~/Library/LaunchAgents/com.nowarttcast.server.plist
```
El servidor arranca con la sesión y se reinicia solo si se cae.

### 4. Instalar en el iPhone
Abrir `http://<IP-de-tu-mac>:3001` en Safari → Compartir → **Agregar a pantalla de inicio**.

---

## 🔌 API del servidor

| Endpoint | Método | Qué hace |
|---|---|---|
| `/api/apps` | GET | Catálogo de apps + estado DIAL en vivo |
| `/api/launch/:app` | POST | Lanza la app (DIAL, tecla o ruta calibrada) |
| `/api/key/:key` | POST | Envía una tecla (`KEY_VOLUP`, `KEY_ENTER`, …) |
| `/api/text` | POST | `{ "text": "hola" }` → escribe en el TV |
| `/api/status` | GET | Estado del TV (encendido, conectado, modelo) |
| `/api/calibrate/start` · `/finish` · `/cancel` | POST | Modo calibración de rutas |
| `ws://…/` (mismo puerto) | WS | `{type:"key"|"text"|"ping"}` canal de baja latencia |

---

## 📁 Estructura

```
├── server/
│   ├── index.js      # HTTP + WS + API + calibración
│   ├── tv.js         # Cliente del TV (WS TLS, DIAL, teclado, reconexión)
│   └── apps.json     # Catálogo de apps + rutas calibradas
├── web/              # PWA (vanilla): index.html, style.css, app.js, sw.js, logos/
├── phase0/           # Scripts de exploración y pairing (pair.py, keys.py, probes)
├── LaunchAgents/     # plist para auto-arranque en macOS
└── PLAN.md           # Plan de proyecto original
```

---

## 🗺️ Roadmap (v2)

> 📋 **Para próximas modificaciones ver [`docu/BACKLOG.md`](docu/BACKLOG.md)** — ahí vive el
> backlog vivo del proyecto: iteración v2, hosting en Raspberry Pi, la reescritura del
> daemon en Rust (`nowarttcastd`) y las ideas sueltas. Este README no se actualiza
> por cada cambio; el backlog sí.

Resumen de lo más cercano:</think><tool_call>edit<arg_key>newString</arg_key><arg_value>## 🗺️ Roadmap (v2)

> 📋 **Para próximas modificaciones ver [`docu/BACKLOG.md`](docu/BACKLOG.md)** — ahí vive el
> backlog vivo del proyecto: iteración v2, hosting en Raspberry Pi, la reescritura del
> daemon en Rust (`nowarttcastd`) y las ideas sueltas. Este README no se actualiza
> por cada cambio; el backlog sí.

Resumen de lo más cercano:

- [ ] "Agendar" apps custom desde la UI (appId Samsung)
- [ ] Estado en vivo: qué app está abierta en el TV
- [ ] Modo serpiente (aceleración progresiva del D-pad)
- [ ] Hosting en Raspberry Pi (24/7 sin Mac)
- [ ] Soporte multi-TV (descubrimiento SSDP — ya probado)

---

## Créditos

Construido con la ayuda de Claude/GPT-style agents en sesiones de exploración con
[OpenCode](https://opencode.ai). TV "Nowartt" — Colombia 🇨🇴

Licencia: MIT
