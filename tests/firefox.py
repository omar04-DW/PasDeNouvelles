"""Checks the Firefox package in the Firefox installed on this computer.

Playwright cannot load extensions in Firefox, so this talks to Marionette, the
automation protocol built into Firefox. The profile is temporary: the user's own
profile is never opened. The package is the exact file that would be published,
and the popup is opened like a toolbar click, so the activeTab permission is
really exercised.
"""

import base64
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from support import ROOT, serve

ADDON = "pasdenouvelles@omar04-dw.github.io"


def find_firefox():
    places = [os.environ.get("FIREFOX"), shutil.which("firefox"), r"C:\Program Files\Mozilla Firefox\firefox.exe"]
    return next((place for place in places if place and Path(place).is_file()), None)


def free_port() -> int:
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        return probe.getsockname()[1]


class Marionette:
    def __init__(self, port: int):
        deadline = time.monotonic() + 30
        while True:
            try:
                self.socket = socket.create_connection(("127.0.0.1", port), timeout=30)
                break
            except OSError:
                if time.monotonic() > deadline:
                    raise
                time.sleep(0.2)
        self.stream = self.socket.makefile("rb")
        self.last = 0
        self.receive()

    def receive(self):
        size = b""
        while (char := self.stream.read(1)) != b":":
            if not char:
                raise ConnectionError("Firefox closed the connection")
            size += char
        return json.loads(self.stream.read(int(size)))

    def call(self, command, **params):
        self.last += 1
        data = json.dumps([0, self.last, command, params]).encode()
        self.socket.sendall(str(len(data)).encode() + b":" + data)
        _, _, error, result = self.receive()
        if error:
            raise RuntimeError(f"{command}: {error['error']}: {error['message']}")
        return result["value"] if isinstance(result, dict) and "value" in result else result

    def script(self, body, *args, chrome=False):
        self.call("Marionette:SetContext", value="chrome" if chrome else "content")
        try:
            return self.call("WebDriver:ExecuteScript", script=body, args=list(args), sandbox="system" if chrome else None)
        finally:
            self.call("Marionette:SetContext", value="content")

    def wait(self, body, *args, **options):
        deadline = time.monotonic() + 10
        while not (value := self.script(body, *args, **options)):
            if time.monotonic() > deadline:
                raise AssertionError(f"never true: {body.strip()}")
            time.sleep(0.1)
        return value


POPUP = "const popup = window.browser.extension.getViews({type: 'popup'})[0]; if (!popup) return null; const doc = popup.document;"


def check(firefox: Marionette, base: str, package: Path, shots: Path | None) -> None:
    firefox.call("WebDriver:NewSession", capabilities={"alwaysMatch": {"acceptInsecureCerts": False}})
    firefox.call("Addon:Install", path=str(package), temporary=True)
    host = firefox.wait(f"return WebExtensionPolicy.getByID('{ADDON}')?.mozExtensionHostname", chrome=True)
    print("ok    package accepted")

    firefox.call("WebDriver:Navigate", url=f"{base}/tests/fixtures/component.html")
    tab = firefox.call("WebDriver:NewWindow", type="tab", focus=False)
    firefox.call("WebDriver:SwitchToWindow", handle=tab["handle"], focus=False)
    firefox.call("WebDriver:Navigate", url=f"moz-extension://{host}/dashboard/dashboard.html#candidatures")
    firefox.wait("return document.querySelector('h1')?.textContent.startsWith('Aucune candidature')")
    print("ok    dashboard opens")

    firefox.script(f"""
      const {{extension}} = WebExtensionPolicy.getByID('{ADDON}');
      const {{ExtensionParent}} = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs');
      ExtensionParent.apiManager.global.browserActionFor(extension).triggerAction(window);
    """, chrome=True)
    title = firefox.wait(POPUP + "return doc.querySelector('[name=title]')?.value ?? doc.querySelector('.done h2, .error')?.textContent")
    assert title == "Technicien cybersécurité en apprentissage", title
    print("ok    popup reads the page after a click, inside a web component")

    firefox.script(POPUP + "doc.querySelector('.actions .primary').click()")
    firefox.wait("return document.querySelector('tbody a')?.textContent === arguments[0]", title)
    print("ok    application saved, dashboard updated by itself")

    firefox.script("location.hash = 'reglages'")
    firefox.wait("const b = [...document.querySelectorAll('button')].find((n) => n.textContent === 'Ajouter des exemples'); b?.click(); return !!b")
    firefox.wait("return [...document.querySelectorAll('button')].some((n) => n.textContent === 'Retirer les exemples')")
    for route, ready in (("statistiques", "path.curve"), ("candidatures", "tbody tr:nth-child(20)"), ("relances", ".due-row")):
        firefox.script("location.hash = arguments[0]", route)
        firefox.wait("return !!document.querySelector(arguments[0])", ready)
        if shots:
            (shots / f"firefox-{route}.png").write_bytes(base64.b64decode(firefox.call("WebDriver:TakeScreenshot", full=False)))
    due = firefox.script("return String(document.querySelectorAll('.due-row').length)")
    firefox.wait("""
      const done = arguments[0];
      const {extension} = WebExtensionPolicy.getByID(arguments[1]);
      const {ExtensionParent} = ChromeUtils.importESModule('resource://gre/modules/ExtensionParent.sys.mjs');
      return ExtensionParent.apiManager.global.browserActionFor(extension).action.getProperty(null, 'badgeText') === done;
    """, due, ADDON, chrome=True)
    print("ok    every page is drawn, badge up to date")


def main() -> int:
    program = find_firefox()
    if not program:
        print("Firefox not found, nothing was checked.")
        return 1
    package = next((ROOT / "dist").glob("pasdenouvelles-firefox-*.zip"), None)
    if not package:
        print("Run tools/build.py first.")
        return 1
    shots = Path(sys.argv[1]) if len(sys.argv) > 1 else None
    port = free_port()
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder, serve() as base:
        profile = Path(folder, "profile")
        profile.mkdir()
        (profile / "user.js").write_text("\n".join(f"user_pref({json.dumps(key)}, {json.dumps(value)});" for key, value in {
            "marionette.port": port,
            "app.update.enabled": False,
            "browser.shell.checkDefaultBrowser": False,
            "datareporting.policy.dataSubmissionEnabled": False,
            "toolkit.telemetry.reportingpolicy.firstRun": False,
            "intl.accept_languages": "fr-FR",
        }.items()), encoding="utf-8")
        addon = Path(folder, "pasdenouvelles.xpi")
        shutil.copy(package, addon)
        process = subprocess.Popen([program, "-marionette", "-remote-allow-system-access", "-headless", "-no-remote", "-profile", str(profile), "about:blank"],
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   # Recent versions read this variable instead of the option above.
                                   env={**os.environ, "MOZ_REMOTE_ALLOW_SYSTEM_ACCESS": "1"})
        firefox = None
        try:
            firefox = Marionette(port)
            check(firefox, base, addon, shots)
            print("firefox: all checks passed")
            return 0
        except Exception as error:
            print(f"FAIL  {type(error).__name__}: {error}")
            return 1
        finally:
            try:
                firefox.call("Marionette:Quit", flags=["eForceQuit"])
                process.wait(10)
            except Exception:
                process.kill()


if __name__ == "__main__":
    sys.exit(main())
