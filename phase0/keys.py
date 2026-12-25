#!/usr/bin/env python3
"""Envía teclas al TV usando el token guardado. Uso: keys.py KEY_VOLUP KEY_ENTER ..."""
import socket, base64, os, json, ssl, sys, time

TV = "192.168.1.28"
TOKEN_FILE = os.path.join(os.path.dirname(__file__), "tv-token.txt")
name = base64.b64encode("NowarttCast".encode()).decode()
token = open(TOKEN_FILE).read().strip()

ctx = ssl.create_default_context()
ctx.check_hostname = False
ctx.verify_mode = ssl.CERT_NONE
s = ctx.wrap_socket(socket.create_connection((TV, 8002), timeout=10), server_hostname=TV)
s.settimeout(10)
s.sendall(("GET /api/v2/channels/samsung.remote.control?name=%s&token=%s HTTP/1.1\r\n"
           "Host: %s:8002\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
           "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\n\r\n"
           % (name, token, TV, base64.b64encode(os.urandom(16)).decode())).encode())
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
    while len(buf) < off + ln:
        buf += s.recv(4096)
    p, buf = buf[off:off + ln], buf[off + ln:]
    return p.decode(errors="replace")

def send_text(msg):
    payload = msg.encode(); mask = os.urandom(4)
    h = bytearray([0x81]); n = len(payload)
    if n < 126: h.append(0x80 | n)
    else:
        h.append(0x80 | 126); h.extend(n.to_bytes(2, "big"))
    h.extend(mask)
    s.sendall(bytes(h) + bytes(b ^ mask[i % 4] for i, b in enumerate(payload)))

first = read_frame()
print("[tv]", first[:200])

for key in (sys.argv[1:] or ["KEY_VOLUP"]):
    send_text(json.dumps({"method": "ms.remote.control",
                          "params": {"Cmd": "Click", "DataOfCmd": key,
                                     "Option": "false", "TypeOfRemote": "SendRemoteKey"}}))
    print("[key]", key)
    time.sleep(0.4)
s.close()
