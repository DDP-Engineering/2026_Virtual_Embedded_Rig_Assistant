"""A pretend board on loopback: CoAP GETs to a local CoAP server on UDP 5683 every second and an HTTP POST of
JSON telemetry to a local HTTP server on 127.0.0.1:8080 every 2 s. Every 10th CoAP request asks a missing path
(4.04), and every 5th POST is answered 500, so there is something to find."""
import json, socket, struct, threading, time, random
from http.server import BaseHTTPRequestHandler, HTTPServer
import urllib.request

def coap_server():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.bind(("127.0.0.1", 5683))
    while True:
        data, addr = s.recvfrom(1500)
        tkl = data[0] & 0x0F; mid = data[2:4]; tok = data[4:4 + tkl]
        opts = data[4 + tkl:]; path = []; i = 0; num = 0
        while i < len(opts) and opts[i] != 0xFF:
            d, l = opts[i] >> 4, opts[i] & 0x0F; i += 1; num += d
            if num == 11: path.append(opts[i:i + l].decode())
            i += l
        p = "/".join(path)
        if p == "sensors/temp":
            code, payload = 0x45, b'{"t":%.1f}' % (21 + random.random())
        else:
            code, payload = 0x84, b""
        hdr = bytes([0x60 | tkl, code]) + mid + tok  # ACK
        s.sendto(hdr + ((b"\xff" + payload) if payload else b""), addr)

def coap_client():
    c = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); c.settimeout(1); mid = 0x1000; n = 0
    while True:
        n += 1; mid += 1; tok = struct.pack(">H", n & 0xFFFF)
        segs = ["sensors", "temp"] if n % 10 else ["sensors", "humidity"]
        opts = b""; prev = 0
        for sg in segs:
            b = sg.encode(); opts += bytes([((11 - prev) << 4) | len(b)]) + b; prev = 11
        c.sendto(bytes([0x40 | 2, 0x01]) + struct.pack(">H", mid) + tok + opts, ("127.0.0.1", 5683))
        try: c.recvfrom(1500)
        except socket.timeout: pass
        time.sleep(1)

class H(BaseHTTPRequestHandler):
    count = 0
    def do_POST(self):
        H.count += 1; body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        status = 500 if H.count % 5 == 0 else 201
        out = b'{"error":"queue full"}' if status == 500 else b'{"ok":true}'
        self.send_response(status); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out))); self.end_headers(); self.wfile.write(out)
    def do_GET(self):
        out = json.dumps({"fw": "1.4.2", "uptime": int(time.time() - START)}).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out))); self.end_headers(); self.wfile.write(out)
    def log_message(self, *a): pass

def http_client():
    seq = 0
    while True:
        seq += 1
        body = json.dumps({"dev": "board-01", "seq": seq, "vbat": 3.71, "rssi": -61}).encode()
        req = urllib.request.Request("http://127.0.0.1:8080/api/telemetry", data=body, headers={"Content-Type": "application/json"})
        try: urllib.request.urlopen(req, timeout=2).read()
        except Exception: pass
        time.sleep(2)

START = time.time()
srv = HTTPServer(("127.0.0.1", 8080), H)
for f in (coap_server, srv.serve_forever):
    threading.Thread(target=f, daemon=True).start()
time.sleep(0.3)
for f in (coap_client, http_client):
    threading.Thread(target=f, daemon=True).start()
time.sleep(float(__import__("sys").argv[1]) if len(__import__("sys").argv) > 1 else 3600)
