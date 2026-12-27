"""Takes the README screenshots with the built-in sample data (fictional companies)."""

import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tests"))
from support import launch, serve, test_copy  # noqa: E402

OUT = ROOT / "docs" / "images"


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder, serve() as base, sync_playwright() as playwright:
        context, worker, origin = launch(playwright, Path(folder, "profile"), test_copy(Path(folder, "extension")), device_scale_factor=2)
        page = context.new_page()
        page.set_viewport_size({"width": 1280, "height": 800})
        page.goto(f"{origin}/dashboard/dashboard.html#reglages")
        page.get_by_label("Compétences, ou texte de ton CV").fill("Linux, Active Directory, Python, Wireshark, PowerShell, anglais")
        page.get_by_label("Prénom").fill("Alex")
        page.get_by_label("Nom", exact=True).fill("Martin")
        page.keyboard.press("Tab")
        for name in ("offer", "scam"):
            offer = context.new_page()
            offer.goto(f"{base}/tests/fixtures/{name}.html")
            tab = worker.evaluate("async (url) => (await chrome.tabs.query({})).find((tab) => tab.url === url).id", offer.url)
            popup = context.new_page()
            popup.set_viewport_size({"width": 384, "height": 600})
            popup.emulate_media(color_scheme="light")
            popup.add_init_script(f"chrome.tabs.query = async () => [{{id: {tab}, url: {offer.url!r}}}]")
            popup.goto(f"{origin}/popup/popup.html")
            popup.locator("form").wait_for()
            if name == "offer":
                popup.get_by_label("Poste").fill("Analyste SOC en alternance")
                popup.get_by_label("Entreprise").fill("Novalys Sécurité")
                popup.locator("header strong").click()
            # Chrome sizes the popup to its content, up to 600 px.
            height = popup.evaluate("Math.min(600, Math.ceil(document.body.getBoundingClientRect().height))")
            popup.set_viewport_size({"width": 384, "height": height})
            popup.screenshot(path=OUT / f"popup-{name}.png")
            popup.close()
            offer.close()
        page.get_by_role("button", name="Ajouter des exemples").click()
        page.get_by_role("button", name="Retirer les exemples").wait_for()

        def shot(name, scheme="light", **options):
            page.emulate_media(color_scheme=scheme)
            page.locator(".toast").evaluate_all("(nodes) => nodes.forEach((node) => node.remove())")
            page.screenshot(path=OUT / f"{name}.png", animations="disabled", **options)

        def go(route, ready):
            page.goto(f"{origin}/dashboard/dashboard.html#{route}")
            page.locator(ready).first.wait_for()

        go("relances", ".due-row")
        shot("relances")
        page.get_by_role("link", name="Analyste SOC en alternance", exact=True).click()
        page.locator(".record").wait_for()
        shot("fiche")
        go("statistiques", ".curve")
        shot("statistiques")
        go("candidatures", "tbody tr")
        shot("liste")
        page.get_by_role("button", name="Tableau").click()
        shot("tableau", "dark")
        go("reglages", "#set-skills")
        shot("reglages", full_page=True)
        context.close()


if __name__ == "__main__":
    main()
