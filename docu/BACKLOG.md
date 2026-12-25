# 🗒️ Backlog — NowarttCast

Ideas y mejoras pendientes, ordenadas por prioridad. Al completar un ítem, moverlo
a "Hecho" con la fecha. Para proponer algo nuevo: agregarlo en "Ideas sueltas".

---

## 🔜 Próxima iteración (v2 — pulido de uso real)

- [ ] **Modo calibración mejorado**: grabar rutas con *timing* real (delays por tecla),
      proteger contra reordenamiento de tiles del home (verificación de tile destino
      si el TV lo expone).
- [ ] **Agregar/eliminar apps desde la UI**: editor del catálogo (appId Samsung o
      nombre DIAL) sin tocar `apps.json` a mano.
- [ ] **Estado en vivo en el launcher**: qué app está abierta en el TV, badge en el tile.
- [ ] **PWA**: pantalla splash tvOS, modo "solo retrato" coherente, empujar updates
      del SW con versión visible en la UI (hoy: `v11` manual).
- [ ] **Teclado**: detectar tipo de campo y elegir `SendInputString` vs tecla por tecla
      automáticamente (campos de contraseña).
- [ ] **Volumen como slider** (API 1516 `directVolumeControl` si el firmware lo expone).

## 🐳 Hosting (v2.5 — independencia de la Mac)

- [ ] **Raspberry Pi 24/7**: migrar el servidor a la Pi, arranque con systemd,
      instalación guiada (script `install.sh`).
- [ ] **IP fija / mDNS**: que la app del teléfono encuentre al servidor solo
      (`nowarttcast.local`) sin fijar IP.

## 🦀 Reescritura en Rust (`nowarttcastd`) — v3

> Contexto: el servidor Node es un releo de microsegundos — la latencia percibida no
> cambiaría en la Mac. El beneficio real aparece al llevar el servicio a una Raspberry
> Pi 24/7 y en robustez de protocolo (los bugs de framing de WebSocket los atrapa el
> compilador, no el TV).

- [ ] **Daemon `nowarttcastd` en Rust**: cliente WS al TV (tokio-tungstenite), DIAL con
      header `Origin`, API HTTP (axum), calibración. Objetivo: binario único ~6 MB,
      RAM ~10 MB, arranque ~5 ms.
- [ ] **Descubrimiento SSDP/mDNS en Rust**: detectar el TV automáticamente al arrancar.
- [ ] **CLI `nwc`** (Rust + clap): `nwc pair`, `nwc key KEY_VOLUP`, `nwc launch netflix`,
      `nwc text "hola"` — reemplazo elegante de los scripts `phase0/*.py`.
- [ ] Criterio de aceptación: paridad funcional completa con la v1 Node antes de
      apagar el servidor Node.

## 💡 Ideas sueltas

- [ ] Multi-TV en casa (selección de TV en la UI; SSDP ya probado en el escaneo inicial)
- [ ] Deep-link de YouTube: reintento con `v=` + verificación de estado; fallback
      claro a cast nativo/AirPlay en la UI
- [ ] Perfiles (día/noche), temas de la grilla
- [ ] Historial de uso / apps favoritas con orden personalizado
- [ ] Widgets: mini-remoto en la pantalla de bloqueo del iPhone (requeriría app nativa —
      evaluar costo/beneficio)

---

## ✅ Hecho

- [x] v1 completa (2026-12-24): launcher, remoto fluido con gestos, teclado,
      calibración (Crunchyroll), PWA instalable, auto-arranque launchd,
      doc en README, repo en GitHub (`filipNoWar/nowarTVCast`).
