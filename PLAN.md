# NowarttCast — Plan de Proyecto
> Hub de control estilo Apple TV para el TV Samsung "Nowartt" (UN32H5000FKXZL · Tizen · 192.168.1.28)

**Estado actual: Fases 0, 1 y 2 ✅ COMPLETADAS.** El servidor corre en el puerto 3001 de la Mac.
Pendiente: Fase 3 (PWA instalable + apps personalizables), Fase 4 (pulido de fluididez),
y rutas de lanzamiento para Apple TV+/Crunchyroll (modo calibración).

**Prioridad máxima: fluidez y velocidad.** Cada decisión técnica de este plan se justifica
por el presupuesto de performance de la sección 4.

---

## 1. Qué es y qué no es

### Es
- Un **launcher + control remoto** estilo Apple TV (tvOS: oscuro, vidrio, grilla de apps con focus).
- Corre como **web app (PWA)** en tu celular/Mac, instalable desde el navegador, sin app store.
- **Lanza las apps nativas del TV** (Netflix, YouTube, Crunchyroll, Prime, Disney+, Apple TV+…)
  y te da el control completo dentro de ellas.
- **Deep-links directos** para YouTube / YouTube Music: pegas un link y abre reproduciendo.
- **Teclado**: escribes desde el teclado de tu celular/Mac y el texto entra en el TV
  (búsquedas de YouTube, logins de apps, cualquier campo de texto) — sin tipear en la
  pantalla del TV con el control.
- Apps **personalizables**: puedes agregar cualquier app Samsung con su appId.

### No es (y por qué)
- **No re-emite video de Netflix/Disney+/Prime/Apple TV+/Crunchyroll.** Esas plataformas
  cifran su contenido (Widevine/FairPlay) y no existe forma legal ni técnica de
  "castear" sus streams fuera de sus apps. Chromecast tampoco lo hace: los servicios
  entregar el video directamente al receptor. Nuestro modelo (lanzar app nativa + control)
  es exactamente como funciona Apple TV con esas apps.
- No requiere hardware extra ni instalar nada en el TV.

---

## 2. Arquitectura

```
┌──────────────┐   HTTP + WebSocket    ┌─────────────────┐  WebSocket persistente  ┌─────────────┐
│  Celular/Mac  │ ────────────────────▶ │   Servidor       │ ───────────────────────▶ │ TV Samsung  │
│  PWA tvOS UI  │   (red local, LAN)    │  Node.js + ws    │   :8001 (control/apps)   │  "Nowartt"  │
└──────────────┘                        │  puerto 3000     │   :8002 (SSL)            └─────────────┘
                                        │  apps.json       │
                                        │  token del TV    │
                                        └─────────────────┘
```

**Stack recomendado: Node.js** (justificación por performance, sección 4):
- Un solo proceso mantiene **conexión WebSocket persistente** con el TV → lanzar una app
  no paga costo de handshake cada vez.
- Mismo runtime sirve la API y la PWA estática.
- Lib `ws` es madura y ligera; sin framework pesado (plain `http` + `ws`).

Componentes:
| Componente | Responsabilidad |
|---|---|
| `server/index.js` | HTTP server (API + estáticos de la PWA) |
| `server/tv.js` | Cliente WebSocket al TV: emparejamiento, token, comandos, launch |
| `server/apps.json` | Catálogo de apps (nombre, appId Samsung, logo, deep-link template) |
| `web/` | PWA: UI tvOS (HTML/CSS/JS vanilla — sin build, carga instantánea) |
| `web/manifest.json` + SW | Instalable y offline-ready |

---

## 3. Fases y tiempos (trabajando conmigo)

| # | Fase | Entregable | Tiempo |
|---|---|---|---|
| **0** | **Proof-of-concept** | Conexión WS al TV, token guardado, envío de teclas D-pad verificado desde tu Mac. *Se hace hoy en una sesión.* | **~1 h** |
| **1** | **API del servidor** | `POST /api/launch/:app`, `POST /api/key/:key`, `POST /api/text`, `GET /api/status`, `POST /api/pair`. Todo probado con curl. | ~2 h |
| **2** | **UI tvOS (MVP visible)** | Grilla de apps con covers, focus con D-pad/touch, animaciones fluidas, mini-remoto. Las 7 apps del listado. | 3–4 h |
| **3** | **PWA + deep-links + teclado** | Manifest + service worker (instalable), deep-link YouTube/YouTube Music (pegas URL → abre reproduciendo), editor de apps custom. **Modo teclado**: tap en el ícono ⌨️ abre el teclado del celular y envía el texto al TV; botones especiales (Enter, Backspace, Espacio, Done) y envío por caracteres para campos que no aceptan `KEY_TEXT` completo. | 4–5 h |
| **4** | **Pulido de fluididez** | Presupuesto de performance (sección 4), HUD de volumen, estado del TV en tiempo real, transiciones, modo oscuro automático. | 2–3 h |

**Total v1: 12–15 h de trabajo → 2–4 días a ratos, o 1 fin de semana intenso.**

### Después de la v1 (opcional)
- Hosting en **Raspberry Pi** (o Mac vieja) para que corra 24/7 sin depender de tu Mac.
- Favoritos, historial, "seguir viendo" (lo que las apps nativas permitan).
- Detección automática del TV (SSDP, ya la tenemos funcionando — se hizo en el escaneo).

---

## 4. Presupuesto de performance (prioridad máxima)

| Métrica | Objetivo | Cómo lo logramos |
|---|---|---|
| Toque en cover → app lanzándose en TV | **< 500 ms** | WS persistente al TV (0 handshakes en caliente); launch en 1 mensaje |
| Primera carga de la PWA en WiFi local | **< 300 ms** | Vanilla JS, cero build, cero CDN; archivos servidos en LAN |
| Navegación en la UI (focus entre covers) | **60 fps sin jank** | Solo `transform`/`opacity` (compositor), `will-change` en tiles |
| Toques subsecuentes / input predictivo | **< 16 ms de respuesta local** | Optimistic UI: el foco/dpad se pinta ya, el comando va en flight |
| Texto de teclado → TV | **< 150 ms por pulsación, sin sentir retraso** | Envío en ráfaga con coalescing (agrupa caracteres escritos rápido); UI del campo espejo en el celular para feedback instantáneo |
| Reconexión si el TV se apagó y prendió | **< 1 s** | Detección por SSDP/keepalive + retry exponencial en background |
| Payload total de la app | **< 50 KB gzipped** | Sin frameworks, logos como SVG inline pequeños |

Reglas de oro:
1. **Nada de cloud**: todo vive en tu LAN (el servidor y la UI hablan en 192.168.x.x).
2. **UI optimista**: cada input responde visualmente al instante; el TV confirma después.
3. **Cero bloqueos**: comandos encolados, nunca `await` en el hilo de la UI.
4. **Preconexión**: la PWA abre su WS hacia el servidor apenas se abre, no al primer toque.

---

## 5. Catálogo inicial de apps (apps.json)

| App | En TV | Deep-link |
|---|---|---|
| Netflix | ✅ nativa (confirmada por usuario) | no (DRM) |
| YouTube | ✅ nativa | **sí** (video/playlist por URL) |
| YouTube Music | ✅ (alternativa si falta: lanza YouTube) | parcial |
| Crunchyroll | ✅ nativa (confirmada) | no |
| Prime Video | ✅ nativa (confirmada) | no |
| Disney+ | ✅ nativa (confirmada) | no |
| Apple TV+ | ✅ nativa (confirmada) | no |
| *(custom)* | cualquier appId Samsung | opcional |

> Las apps marcadas "verificar" dependen de la tienda de tu firmware — es justo lo que
> estás revisando en el menú Apps del TV. Lo que no exista se muestra **atenuado** en el
> launcher (con nota "no disponible en este TV"), nunca rompe la UI.

---

## 6. Riesgos y mitigaciones

| Riesgo | Impacto | Mitigación |
|---|---|---|
| Disney+/Apple TV+ no existen en la tienda del TV | ~~Alto~~ **Descartado** | ✅ Confirmado por usuario: todas las apps están instaladas |
| El TV revoca el token / cambio de red | Medio | Flujo de re-pairing con 1 botón ("Vincular TV") |
| Latencia percibida del D-pad del TV | Bajo | Envío de teclas en ráfaga + key repeat manual, UI optimista |
| La Mac se apaga y el hub deja de funcionar | Medio | Fase posterior: hosting en Raspberry Pi (24/7, ~$0 de consumo) |

---

## 7. Lo que se necesita de ti

1. ✅ Revisar en el TV (menú **Apps**) qué servicios están instalados — en curso.
2. 👆 Tocar **"Permitir"** en el TV cuando hagamos el pairing (una sola vez).
3. ✅ Decisión de stack: **Node.js recomendado** (lo justifica la sección 4; se instala en 2 min).

### Nota sobre el teclado
La API del TV soporta dos formas de escribir, y usaremos ambas según el contexto:
- **`KEY_TEXT`**: envía una cadena completa de una vez (rápido, ideal para búsquedas).
- **`KEY_*` por carácter** (letras, números, espacios): necesario en algunos campos
  (ej. campos de contraseña de ciertas apps) que ignoran el envío de cadena completa.
El cliente detectará cuál funciona y hará fallback automático — invisible para ti.

---

## 8. Siguiente paso inmediato

**Fase 0 — Proof of concept (~1 h):**
1. Instalar Node (si elegimos Node).
2. Script de emparejamiento: abrimos el WS, el TV muestra el popup, guardamos el token.
3. Enviar `KEY_VOLUP` y `KEY_RIGHT` desde la Mac → lo ves funcionando en tu TV.
4. Si eso fluye, seguimos con la Fase 1 el mismo día.
