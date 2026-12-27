"""Builds dist/chrome and dist/firefox, plus one zip each. Standard library only.

The code is the same for both browsers. Only the manifest differs. The zips are
reproducible: the same source always gives the same bytes, so anyone can check
that a published file really comes from this repository.
"""

import hashlib
import json
import re
import shutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src"
DIST = ROOT / "dist"


def firefox(manifest: dict) -> dict:
    manifest = dict(manifest)
    manifest.pop("minimum_chrome_version")
    manifest["background"] = {"scripts": ["background.js"], "type": "module"}
    manifest["browser_specific_settings"] = {
        "gecko": {
            "id": "pasdenouvelles@omar04-dw.github.io",
            "strict_min_version": "140.0",
            "data_collection_permissions": {"required": ["none"]},
        }
    }
    return manifest


def check_sources() -> None:
    """Fails on anything that would break the promises made in the README."""
    problems = []
    for path in SRC.rglob("*.js"):
        text = path.read_text(encoding="utf-8")
        name = path.relative_to(ROOT).as_posix()
        for pattern, reason in (
            (r"\binnerHTML\b|\bouterHTML\b|insertAdjacentHTML|document\.write", "raw HTML"),
            (r"\beval\(|new Function\(", "dynamic code"),
            (r"\bfetch\(|XMLHttpRequest|WebSocket|sendBeacon|EventSource", "network access"),
        ):
            if re.search(pattern, text):
                problems.append(f"{name}: {reason}")
        for target in re.findall(r'(?:from|import) "(\.[^"]+)"', text):
            if not (path.parent / target).is_file():
                problems.append(f"{name}: missing import {target}")
    if problems:
        sys.exit("\n".join(problems))


def pack(folder: Path, archive: Path) -> str:
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as bundle:
        for path in sorted(folder.rglob("*"), key=lambda item: item.relative_to(folder).as_posix()):
            if path.is_file():
                info = zipfile.ZipInfo(path.relative_to(folder).as_posix(), (1980, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                info.create_system = 3
                info.external_attr = 0o644 << 16
                bundle.writestr(info, path.read_bytes())
    return hashlib.sha256(archive.read_bytes()).hexdigest()


def main() -> None:
    check_sources()
    manifest = json.loads((SRC / "manifest.json").read_text(encoding="utf-8"))
    shutil.rmtree(DIST, ignore_errors=True)
    for browser, data in (("chrome", manifest), ("firefox", firefox(manifest))):
        folder = DIST / browser
        shutil.copytree(SRC, folder)
        (folder / "manifest.json").write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
        archive = DIST / f"pasdenouvelles-{browser}-{manifest['version']}.zip"
        print(f"{pack(folder, archive)}  {archive.name}")


if __name__ == "__main__":
    main()
