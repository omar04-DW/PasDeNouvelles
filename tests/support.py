"""Shared helpers for the test scripts: a local web server and the extension loader."""

import json
import shutil
import sys
import threading
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

# Windows consoles often use a legacy code page that cannot print every accent.
sys.stdout.reconfigure(encoding="utf-8", errors="replace")


class Handler(SimpleHTTPRequestHandler):
    # Windows can map .js to text/plain in its registry, and browsers refuse such modules.
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".html": "text/html; charset=utf-8"}

    def log_message(self, *args):
        pass


@contextmanager
def serve(directory=ROOT):
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(directory)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{server.server_port}"
    finally:
        server.shutdown()


def test_copy(target: Path) -> Path:
    """Copy of the extension that may read the local test pages.

    The real extension gets access to a tab from the user's click (activeTab).
    A script cannot make that click, so the copy, and only the copy, is given
    access to 127.0.0.1.
    """
    shutil.copytree(ROOT / "src", target)
    path = target / "manifest.json"
    manifest = json.loads(path.read_text(encoding="utf-8"))
    manifest["host_permissions"] = ["http://127.0.0.1/*"]
    path.write_text(json.dumps(manifest, ensure_ascii=False), encoding="utf-8")
    return target


def launch(playwright, profile: Path, extension: Path, **options):
    context = playwright.chromium.launch_persistent_context(
        str(profile), channel="chromium", headless=True, locale="fr-FR",
        args=[f"--disable-extensions-except={extension}", f"--load-extension={extension}"], **options)
    worker = context.service_workers[0] if context.service_workers else context.wait_for_event("serviceworker", timeout=15_000)
    return context, worker, worker.url.rsplit("/", 1)[0]
