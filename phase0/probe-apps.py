#!/usr/bin/env python3
"""Sondea la API del TV: lista apps instaladas y métodos disponibles."""
import socket, base64, os, json, ssl, time, sys

TV = "192.168.1.28"
TOKEN = open(os.path.join(os.path.dirname(__file__), "tv-token.txt")).read().strip()
name = base64.b64encode("NowarttCast".encode()).decode()

ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE
s = ctx.wrap_socket(socket.create_connection((TV, 8002), timeout=10), server_hostname=TV)
s.settimeout(10)
s.sendall(("GET /api/v2/channels/samsung.remote.control?name=%s&token=%s HTTP/1.1\r\n"
           "Host: %s:8002\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
           "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n"
           % (name, TOKEN, TV, base64.b64encode(os.urandom(16)).decode())).encode())
data = b""
while b"\r\n\r\n" not in data:
    data += s.recv(4096)
buf = data.split(b"\r\n\r\n", 1)[1]

def read_frame():
    global buf
    while len(buf) < 2:
        buf += s.recv(4096)
    ln = buf[1] & 0x7F; off = 2
    if ln == 126:
        while len(buf) < 4: buf += s.recv(4096)
        ln = int.from_bytes(buf[2:4], "big"); off = 4
    elif ln == 127:
        while len(buf) < 10: buf += s.recv(4096)
        ln = int.from_bytes(buf[2:10], "big"); off = 10
    while len(buf) < off + ln:
        buf += s.recv(4096)
    p, buf = buf[off:off + ln], buf[off + ln:]
    return p.decode(errors="replace")

def send_text(msg):
    payload = msg.encode(); mask = os.urandom(4)
    h = bytearray([0x81]); n = len(payload)
    if n < 126: h.append(0x80 | n)
    elif n < 65536:
        h.append(0x80 | 126); h.extend(n.to_bytes(2, "big"))
    else:
        h.append(0x80 | 127); h.extend(n.to_bytes(8, "big"))
    h.extend(mask)
    s.sendall(bytes(h) + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))

# consumir el connect
first = read_frame()
print("[connect]", first[:120])

# pedir lista de apps instaladas
send_text(json.dumps({"method": "ed.installedApp.get", "params": {}}))
apps = None
t0 = time.time()
while time.time() - t0 < 8:
    try:
        msg = read_frame()
    except socket.timeout:
        break
    print("[tv]", msg[:500])
    try:
        ev = json.loads(msg)
    except Exception:
        continue
    if isinstance(ev.get("data"), list) and ev["data"]:
        apps = ev["data"]; break
    if isinstance(ev.get("data"), dict) and "apps" in ev["data"]:
        apps = ev["data"]["apps"]; break

if apps:
    out = os.path.join(os.path.dirname(__file__), "installed-apps.json")
    with open(out, "w") as f:
        json.dump(apps, f, indent=2)
    print(f"[ok] {len(apps)} apps guardadas en {out}")
    for a in apps:
        print(" -", a.get("appId"), "|", a.get("name"), "|", a.get("app_type", ""))
else:
    print("[warn] No se obtuvo lista de apps")
s.close()
