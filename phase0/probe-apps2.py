#!/usr/bin/env python3
"""Sondea el canal /api/v2/applications del TV (formato emit) y variantes de lista de apps."""
import socket, base64, os, json, ssl, time

TV = "192.168.1.28"
TOKEN = open(os.path.join(os.path.dirname(__file__), "tv-token.txt")).read().strip()
name = base64.b64encode("NowarttCast".encode()).decode()

ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE

def connect(path):
    s = ctx.wrap_socket(socket.create_connection((TV, 8002), timeout=10), server_hostname=TV)
    s.settimeout(6)
    s.sendall(("GET %s?name=%s&token=%s HTTP/1.1\r\n"
               "Host: %s:8002\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
               "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n"
               % (path, name, TOKEN, TV, base64.b64encode(os.urandom(16)).decode())).encode())
    data = b""
    while b"\r\n\r\n" not in data:
        data += s.recv(4096)
    buf = data.split(b"\r\n\r\n", 1)[1]
    return s, buf

def read_frame(s):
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

buf = b""
s, buf = connect("/api/v2/applications")
first = read_frame(s)
print("[connect]", first[:300])

tests = [
    {"method": "ms.channel.emit", "params": {"event": "ed.installedApp.get", "to": "host", "data": ""}},
    {"method": "ms.channel.emit", "params": {"event": "ed.app.info.get", "to": "host", "data": ""}},
    {"method": "ms.channel.emit", "params": {"event": "ed.apps.get", "to": "host", "data": ""}},
    {"method": "ed.installedApp.get", "params": {}},
    {"method": "ms.channel.emit", "params": {"event": "ed.edenTV.get", "to": "host", "data": ""}},
]
for t in tests:
    print("\n>>> ", json.dumps(t)[:120])
    send_text(s, json.dumps(t))
    t0 = time.time()
    got = False
    while time.time() - t0 < 4:
        try:
            msg = read_frame(s)
        except socket.timeout:
            break
        if not msg.strip():
            continue
        got = True
        print("    ", msg[:600])
        if '"error"' in msg and "unrecognized" in msg:
            break
        if "event" in msg and "ms.error" not in msg:
            break
    if not got:
        print("     (sin respuesta)")
s.close()
