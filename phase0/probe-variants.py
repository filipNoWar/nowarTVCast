#!/usr/bin/env python3
"""Prueba variantes de lanzamiento de apps y reporta las respuestas del TV."""
import socket, base64, os, json, ssl, time

TV = "192.168.1.28"
TOKEN = open(os.path.join(os.path.dirname(__file__), "tv-token.txt")).read().strip()
name = base64.b64encode("NowarttCast".encode()).decode()
YT = "1112990001"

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

def read_frame(s):
    global buf
    buf = getattr(s, "_buf", b"")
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
    p, s._buf = buf[off:off + ln], buf[off + ln:]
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

def try_variants(chpath, label):
    print(f"\n########## CANAL {label} ##########")
    s, first = connect(chpath)
    s._buf = first
    print("[connect]", read_frame(s)[:100])
    variants = [
        ("metodo directo ed.apps.launch",
         json.dumps({"method": "ed.apps.launch",
                     "params": {"appId": YT, "action_type": "NATIVE_LAUNCH", "appIdType": "AP"}})),
        ("emit ed.apps.launch data-string",
         json.dumps({"method": "ms.channel.emit",
                     "params": {"event": "ed.apps.launch", "to": "host",
                                "data": json.dumps({"appId": YT, "action_type": "NATIVE_LAUNCH", "appIdType": "AP"})}})),
        ("emit ed.apps.launch solo-id",
         json.dumps({"method": "ms.channel.emit",
                     "params": {"event": "ed.apps.launch", "to": "host", "data": YT}})),
        ("emit ed2.launch",
         json.dumps({"method": "ms.channel.emit",
                     "params": {"event": "ed2.apps.launch", "to": "host",
                                "data": {"appId": YT, "action_type": "NATIVE_LAUNCH", "appIdType": "AP"}}})),
    ]
    for label_v, msg in variants:
        print(f"\n>>> {label_v}")
        send_text(s, msg)
        t0 = time.time()
        any_resp = False
        while time.time() - t0 < 3:
            try:
                r = read_frame(s)
            except socket.timeout:
                break
            if r.strip():
                any_resp = True
                print("    <-", r[:250])
        if not any_resp:
            print("    <- (sin respuesta)")
        time.sleep(1.5)
        # oráculo DIAL
        try:
            import urllib.request
            st = urllib.request.urlopen(f"http://{TV}:8080/ws/apps/YouTube", timeout=3).read()
            print("    [dial]", "<state>running</state>" if b"running" in st else "<state>stopped</state>")
        except Exception as e:
            print("    [dial] error:", e)
    s.close()

try_variants("/api/v2/channels/samsung.remote.control", "CONTROL")
try_variants("/api/v2/applications", "APPLICATIONS")
print("\n(fin — dime qué variante abrió YouTube en el TV)")
