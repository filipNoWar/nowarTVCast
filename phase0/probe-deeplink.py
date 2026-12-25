#!/usr/bin/env python3
"""Diagnóstico profundo de lanzamiento: opcodes de frames, DEEP_LINK, REST con token."""
import socket, base64, os, json, ssl, time, urllib.request

TV = "192.168.1.28"
TOKEN = open(os.path.join(os.path.dirname(__file__), "tv-token.txt")).read().strip()
name = base64.b64encode("NowarttCast".encode()).decode()

ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

def connect(path):
    s = ctx.wrap_socket(socket.create_connection((TV, 8002), timeout=10), server_hostname=TV)
    s.settimeout(5)
    s.sendall(("GET %s?name=%s&token=%s HTTP/1.1\r\n"
               "Host: %s:8002\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
               "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n"
               % (path, name, TOKEN, TV, base64.b64encode(os.urandom(16)).decode())).encode())
    data = b""
    while b"\r\n\r\n" not in data:
        data += s.recv(4096)
    return s, data.split(b"\r\n\r\n", 1)[1]

def read_frame(s, verbose=False):
    buf = getattr(s, "_buf", b"")
    while len(buf) < 2:
        buf += s.recv(4096)
    op = buf[0] & 0x0F
    masked = buf[1] & 0x80
    ln = buf[1] & 0x7F; off = 2
    if ln == 126:
        while len(buf) < 4: buf += s.recv(4096)
        ln = int.from_bytes(buf[2:4], "big"); off = 4
    elif ln == 127:
        while len(buf) < 10: buf += s.recv(4096)
        ln = int.from_bytes(buf[2:10], "big"); off = 10
    while len(buf) < off + ln:
        buf += s.recv(4096)
    p, s._buf = buf[off:off + ln], buf[off + ln:]
    if verbose:
        names = {0x0:"cont",0x1:"text",0x2:"bin",0x8:"close",0x9:"ping",0xA:"pong"}
        print(f"    [frame op={names.get(op,hex(op))} mask={masked} len={ln}] {p[:180]!r}")
    return op, p

def send_text(s, msg):
    payload = msg.encode(); mask = os.urandom(4)
    h = bytearray([0x81]); n = len(payload)
    if n < 126: h.append(0x80 | n)
    elif n < 65536:
        h.append(0x80 | 126); h.extend(n.to_bytes(2, "big"))
    else:
        h.append(0x80 | 127); h.extend(n.to_bytes(8, "big"))
    h.extend(mask)
    s.sendall(bytes(h) + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))

def dial_state():
    try:
        st = urllib.request.urlopen(f"http://{TV}:8080/ws/apps/YouTube", timeout=3).read()
        return "running" if b"running" in st else "stopped"
    except Exception as e:
        return f"err {e}"

print("=== PARTE 1: DEEP_LINK por emit (frame-level) ===")
s, first = connect("/api/v2/channels/samsung.remote.control")
s._buf = first
read_frame(s, verbose=True)
for act in ("DEEP_LINK", "NATIVE_LAUNCH"):
    send_text(s, json.dumps({"method": "ms.channel.emit",
                             "params": {"event": "ed.apps.launch", "to": "host",
                                        "data": {"appId": "1112990001", "action_type": act, "appIdType": "AP"}}}))
    print(f">>> emit {act}")
    t0 = time.time()
    while time.time() - t0 < 4:
        try:
            read_frame(s, verbose=True)
        except socket.timeout:
            break
    print("    [dial]", dial_state())
    time.sleep(1)

print("\n=== PARTE 2: REST 8001 con token ===")
for path in ("/ws/apps/1112990001", "/ws/apps/YouTube"):
    url = f"http://{TV}:8001{path}?token={TOKEN}"
    req = urllib.request.Request(url, method="POST", data=b"")
    try:
        r = urllib.request.urlopen(req, timeout=4)
        print(f"POST {path} ->", r.status)
    except Exception as e:
        print(f"POST {path} ->", e)
    try:
        r = urllib.request.urlopen(f"http://{TV}:8001{path}?token={TOKEN}", timeout=4)
        print(f"GET  {path} ->", r.status, r.read()[:200])
    except Exception as e:
        print(f"GET  {path} ->", e)
print("    [dial]", dial_state())

print("\n=== PARTE 3: DIAL 8080 con token en query ===")
req = urllib.request.Request(f"http://{TV}:8080/ws/apps/YouTube?token={TOKEN}", method="POST", data=b"")
try:
    r = urllib.request.urlopen(req, timeout=4)
    print("POST ->", r.status, dict(r.headers).get("Location", ""))
except Exception as e:
    print("POST ->", e)
print("    [dial]", dial_state())
s.close()
