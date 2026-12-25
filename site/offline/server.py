"""Padarthkhoj Tools {{version}}: serves the app folder to this computer only."""
import functools, http.server, os, sys, threading, webbrowser

class Handler(http.server.SimpleHTTPRequestHandler):
    # Set here because Windows may have other types registered for these files.
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
                      ".wasm": "application/wasm", ".json": "application/json", ".svg": "image/svg+xml", ".webp": "image/webp"}
    def log_message(self, *args):
        pass

class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = os.name != "nt"   # on Windows this would let two programs share one port

app = os.path.join(os.path.dirname(os.path.abspath(__file__)), "app")
for port in range({{port}}, {{port}} + 60, 10):
    try:
        server = Server(("127.0.0.1", port), functools.partial(Handler, directory=app))
        break
    except OSError:
        continue
else:
    sys.exit("No free port found. Close other copies of the app and try again.")
address = f"http://localhost:{port}/"
print(f"Padarthkhoj Tools {{version}} is running at {address}\nKeep this window open while you work. Press Ctrl+C to stop.", flush=True)
if "--no-browser" not in sys.argv:
    threading.Timer(0.5, webbrowser.open, [address]).start()
try:
    server.serve_forever()
except KeyboardInterrupt:
    pass
