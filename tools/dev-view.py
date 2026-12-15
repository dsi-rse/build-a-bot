#!/usr/bin/env python3
"""Serve the repo for editing the lectures and worksheets: run it as ./dev-view.sh [PORT].

Like `python -m http.server`, except that:
  * dayN/worksheet.html is made from dayN/worksheet.md on every request (tools/worksheet.py),
    as the GitHub Pages workflow makes it when deploying; nothing is written to disk;
  * the lectures (*/lecture.html), the worksheets, and index.html reload themselves whenever a file
    in the repo is saved (a small polling script is added to them as they are served). A lecture
    comes back on the same slide (Reveal's #/n), a worksheet at the same scroll position.
    The apps don't reload, so a reload never restarts a model download.
  * nothing is cached by the browser, so reloaded files are never stale.
"""

import functools
import http.server
import importlib.util
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SKIP = {".git", "FOR-REFERENCE", "lib", "node_modules", "__pycache__"}


def load_worksheet():
    """tools/worksheet.py, loaded afresh (so edits to it count at once)"""
    spec = importlib.util.spec_from_file_location("worksheet", os.path.join(ROOT, "tools", "worksheet.py"))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


worksheet = load_worksheet()

SNIPPET = b"""
<script>
// added by dev-view.sh (not in the file on disk): reload when anything in the repo is saved
(() => {
  const SCROLL = "dev-view-scroll:" + location.pathname;
  const y = sessionStorage.getItem(SCROLL);
  if (y !== null) { sessionStorage.removeItem(SCROLL); addEventListener("load", () => scrollTo(0, +y)); }
  let last = null;
  setInterval(async () => {
    try {
      const now = await (await fetch("/__mtime", { cache: "no-store" })).text();
      if (last !== null && now !== last) { sessionStorage.setItem(SCROLL, String(scrollY)); location.reload(); }
      last = now;
    } catch (e) {}  // server restarting; try again next time
  }, 500);
})();
</script>
"""


def latest_mtime():
    latest = 0
    for dirpath, dirnames, filenames in os.walk(ROOT):
        dirnames[:] = [d for d in dirnames if d not in SKIP]
        for f in filenames:
            try:
                latest = max(latest, os.stat(os.path.join(dirpath, f)).st_mtime_ns)
            except OSError:
                pass   # deleted while walking
    return str(latest)


def with_snippet(page):
    i = page.rfind(b"</body>")
    return page + SNIPPET if i < 0 else page[:i] + SNIPPET + page[i:]


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        path = self.path.split("?")[0].split("#")[0]
        local = os.path.normpath(os.path.join(ROOT, path.lstrip("/")))
        if not (local == ROOT or local.startswith(ROOT + os.sep)):
            return super().do_GET()
        if path == "/__mtime":
            return self.send_body(latest_mtime().encode(), "text/plain")
        if os.path.basename(local) == worksheet.TARGET:
            source = os.path.join(os.path.dirname(local), worksheet.SOURCE)
            if os.path.exists(source):
                with open(source, encoding="utf-8") as f:
                    page = load_worksheet().render(f.read(), local).encode()
                return self.send_body(with_snippet(page), "text/html; charset=utf-8")
        if os.path.isdir(local) and path.endswith("/"):
            local = os.path.join(local, "index.html")
        if os.path.basename(local) == "lecture.html" or local == os.path.join(ROOT, "index.html"):
            if os.path.exists(local):
                with open(local, "rb") as f:
                    return self.send_body(with_snippet(f.read()), "text/html; charset=utf-8")
        super().do_GET()

    def send_body(self, body, content_type):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, format, *args):
        if not self.path.startswith("/__mtime"):
            super().log_message(format, *args)


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    handler = functools.partial(Handler, directory=ROOT)
    http.server.ThreadingHTTPServer.allow_reuse_address = True
    with http.server.ThreadingHTTPServer(("127.0.0.1", port), handler) as server:
        base = f"http://localhost:{port}/"
        print(f"serving {ROOT} at {base} (lectures and worksheets reload when anything is saved)", flush=True)
        days = sorted(d for d in os.listdir(ROOT) if d.startswith("day") and os.path.isdir(os.path.join(ROOT, d)))
        for d in days:
            print(f"  {base}{d}/lecture.html    {base}{d}/worksheet.html", flush=True)
        server.serve_forever()
