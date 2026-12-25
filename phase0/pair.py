#!/usr/bin/env python3
"""Fase 0 — Pairing con el TV Samsung "Nowartt" (Tizen).
Abre el WebSocket de control, espera el token que el TV entrega al aceptar
el popup "Permitir", y lo guarda en tv-token.txt.
"""
import socket, base64, os, json, sys, time

TV = "192.168.1.28"
PORT = 8001
TOKEN_FILE = os.path.join(os.path.dirname(__file__), "tv-token.txt")

def ws_connect(path):
    key = base64.b64encode(os.urandom(16)).decode()
    req = (f"GET {path} HTTP/1.1\r\n"
           f"Host: {TV}:{PORT}\r\n"
           f"Upgrade: websocket\r\nConnection: Upgrade\r\n"
           f"Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n")
    s = socket.create_connection((TV, PORT), timeout=10)
    s.settimeout(60)
    s.sendall(req.encode())
    data = b""
    while b"\r\n\r\n" not in data:
        chunk = s.recv(4096)
        if not chunk:
            raise RuntimeError("TV cerró la conexión durante el handshake")
        data += chunk
    head = data.split(b"\r\n\r\n", 1)[0].decode(errors="replace")
    if "101" not in head.split("\r\n")[0]:
        raise RuntimeError(f"Handshake rechazado: {head.split(chr(13))[0]}")
    buf = data.split(b"\r\n\r\n", 1)[1]
    return s, buf

def read_frame(s, buf):
    """Lee un frame de texto del WS; devuelve (payload_str, buf_restante)."""
    while len(buf) < 2:
        buf += s.recv(4096)
    ln = buf[1] & 0x7F
    off = 2
    if ln == 126:
        while len(buf) < 4: buf += s.recv(4096)
        ln = int.from_bytes(buf[2:4], "big"); off = 4
    elif ln == 127:
        while len(buf) < 10: buf += s.recv(4096)
        ln = int.from_bytes(buf[2:10], "big"); off = 10
    while len(buf) < off + ln:
        buf += s.recv(4096)
    payload = buf[off:off + ln]
    return payload.decode(errors="replace"), buf[off + ln:]

def send_text(s, msg):
    payload = msg.encode()
    mask = os.urandom(4)
    header = bytearray([0x81])
    n = len(payload)
    if n < 126: header.append(0x80 | n)
    elif n < 65536:
        header.append(0x80 | 126)
        header.extend(n.to_bytes(2, "big"))
    header.extend(mask)
    masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
    s.sendall(bytes(header) + masked)

def main():
    client = sys.argv[1] if len(sys.argv) > 1 else "NowarttCast"
    name = base64.b64encode(client.encode()).decode()
    print(f"[pair] Nombre de cliente: {client}")
    import ssl as _ssl
    # Firmwares 2018+: el popup solo aparece por el canal TLS 8002.
    # 8001 queda como fallback para firmwares viejos.
    attempts = [(8002, True), (PORT, False)]
    for port, use_tls in attempts:
        tag = f"{TV}:{port}" + (" (TLS/wss)" if use_tls else "")
        print(f"[pair] Conectando al TV {tag} (ver el popup en el TV)...")
        try:
            s = socket.create_connection((TV, port), timeout=10)
            if use_tls:
                ctx = _ssl.create_default_context()
                ctx.check_hostname = False
                ctx.verify_mode = _ssl.CERT_NONE
                s.settimeout(10)
                s = ctx.wrap_socket(s, server_hostname=TV)
            s.settimeout(45)
            s.sendall(("GET /api/v2/channels/samsung.remote.control?name=%s HTTP/1.1\r\n"
                       "Host: %s:%d\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                       "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n"
                       % (name, TV, port, base64.b64encode(os.urandom(16)).decode())).encode())
            data = b""
            while b"\r\n\r\n" not in data:
                chunk = s.recv(4096)
                if not chunk:
                    raise RuntimeError("TV cerró la conexión durante el handshake")
                data += chunk
            head = data.split(b"\r\n\r\n", 1)[0].decode(errors="replace")
            if "101" not in head.split("\r\n")[0]:
                raise RuntimeError(f"Handshake rechazado: {head.split(chr(13))[0]}")
            buf = data.split(b"\r\n\r\n", 1)[1]
        except Exception as e:
            print(f"[pair] Falló {tag}: {e}")
            continue
        print("[pair] Handshake OK. Esperando confirmación en el TV (hasta 45s)...")
        deadline = time.time() + 45
        while time.time() < deadline:
            try:
                payload, buf = read_frame(s, buf)
            except socket.timeout:
                print("[pair] Timeout esperando respuesta del TV.")
                break
            except Exception as e:
                print(f"[pair] Error leyendo: {e}")
                break
            print("[tv] ", payload)
            try:
                ev = json.loads(payload)
            except json.JSONDecodeError:
                continue
            if ev.get("event") == "ms.channel.connect":
                token = (ev.get("data") or {}).get("token", "")
                if token:
                    with open(TOKEN_FILE, "w") as f:
                        f.write(token)
                    print(f"[pair] ¡EMPAREJADO! Token guardado en {TOKEN_FILE}")
                    print("[pair] Ahora envío KEY_VOLUP y KEY_VOLDOWN de prueba...")
                    for k in ("KEY_VOLUP", "KEY_VOLUP", "KEY_VOLDOWN"):
                        send_text(s, json.dumps({
                            "method": "ms.remote.control",
                            "params": {"Cmd": "Click", "DataOfCmd": k,
                                       "Option": "false", "TypeOfRemote": "SendRemoteKey"}}))
                        time.sleep(0.4)
                    print("[pair] Prueba enviada. ¿Movió el volumen en el TV?")
                    s.close()
                    return
                else:
                    print("[pair] Conectado pero sin token.")
            elif ev.get("event") == "ms.channel.unauthorized":
                print("[pair] Unauthorized — el popup no fue aceptado o expiró.")
                break
        s.close()
    print("[pair] No se logró emparejar en ningún canal.")

if __name__ == "__main__":
    main()
