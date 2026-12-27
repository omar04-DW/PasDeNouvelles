"""End-to-end test: the real extension in a real browser, used like a person would.

Without argument, the independent groups run at the same time, one browser each.
`python tests/e2e.py capture` runs a single group.
"""

import re
import subprocess
import sys
import tempfile
import traceback
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from support import launch, serve, test_copy

expect.set_options(timeout=6_000)


class Session:
    def __init__(self, context, worker, origin, base):
        self.context, self.worker, self.origin, self.base = context, worker, origin, base
        self.problems = []
        self.outside = []
        context.on("page", self.watch)

    def watch(self, page):
        page.on("pageerror", lambda error: self.problems.append(f"pageerror: {error}"))
        page.on("console", lambda message: message.type == "error" and page.url.startswith("chrome-extension") and self.problems.append(message.text))
        page.on("request", lambda request: page.url.startswith("chrome-extension") and not request.url.startswith(("chrome-extension", "blob:", "data:")) and self.outside.append(request.url))

    def popup(self, path=None):
        """Opens the popup as a tab, told that `path` is the page under it."""
        offer = self.context.new_page()
        offer.goto(f"{self.base}/tests/fixtures/{path}" if path else "about:blank")
        tab = self.worker.evaluate("async (url) => (await chrome.tabs.query({})).find((tab) => tab.url === url) ?? {id: 0, url: 'chrome://newtab/'}", offer.url)
        page = self.context.new_page()
        page.set_viewport_size({"width": 384, "height": 600})
        page.add_init_script(f"chrome.tabs.query = async () => [{{id: {tab['id']}, url: {tab['url']!r}}}]")
        page.goto(f"{self.origin}/popup/popup.html")
        return page

    def dashboard(self, route="relances"):
        page = self.context.new_page()
        page.set_viewport_size({"width": 1360, "height": 900})
        page.goto(f"{self.origin}/dashboard/dashboard.html#{route}")
        return page

    def badge(self, expected):
        self.worker.evaluate("""async (expected) => {
          for (let i = 0; i < 40; i++) {
            if (await chrome.action.getBadgeText({}) === expected) return;
            await new Promise((done) => setTimeout(done, 100));
          }
          throw new Error(`badge is "${await chrome.action.getBadgeText({})}", expected "${expected}"`);
        }""", expected)


def load_examples(s):
    page = s.dashboard("reglages")
    page.get_by_role("button", name="Ajouter des exemples").click()
    expect(page.get_by_role("button", name="Retirer les exemples")).to_be_visible()
    page.get_by_label("Prénom").fill("Alex")
    page.get_by_label("Nom", exact=True).fill("Martin")
    page.keyboard.press("Tab")
    expect(page.get_by_label("Téléphone")).to_be_focused()


def capture_and_save(s):
    page = s.popup("offer.html")
    expect(page.get_by_label("Poste")).to_have_value("Analyste SOC <b>en alternance</b>")
    expect(page.get_by_label("Lieu")).to_have_value("Paris")
    expect(page.get_by_label("Contrat")).to_have_value("Alternance")
    expect(page.get_by_text("Splunk", exact=True)).to_be_visible()
    page.get_by_role("button", name="J’ai postulé").click()
    expect(page.get_by_text("Candidature enregistrée")).to_be_visible()
    expect(page.get_by_text("relance prévue le")).to_be_visible()


def duplicate_is_found(s):
    page = s.popup("offer.html")
    expect(page.get_by_text("Offre déjà enregistrée")).to_be_visible()
    expect(page.get_by_label("Poste")).to_have_count(0)


def scam_is_explained(s):
    page = s.popup("scam.html")
    expect(page.get_by_text("Plusieurs signes d’arnaque")).to_be_visible()
    expect(page.get_by_text("Coordonnées bancaires demandées")).to_be_visible()
    page.get_by_role("button", name="Postuler plus tard").click()
    expect(page.get_by_text("Offre enregistrée")).to_be_visible()


def offer_inside_a_web_component(s):
    page = s.popup("component.html")
    expect(page.get_by_label("Poste")).to_have_value("Technicien cybersécurité en apprentissage")
    expect(page.get_by_label("Contrat")).to_have_value("Alternance")
    expect(page.get_by_text("SIEM", exact=True)).to_be_visible()


def protected_page(s):
    expect(s.popup().get_by_text("Aucune offre à lire ici")).to_be_visible()


def markup_stays_text(s):
    page = s.dashboard("candidatures")
    page.get_by_role("link", name="Analyste SOC <b>en alternance</b>").click()
    expect(page.locator("h1")).to_have_text("Analyste SOC <b>en alternance</b>")
    assert page.locator("main img, main b").count() == 0
    expect(page.get_by_text("- Analyser les alertes Splunk")).to_be_visible()


def follow_up_and_undo(s):
    page = s.dashboard("relances")
    rows = page.locator(".due-row")
    expect(rows.first).to_be_visible()
    before = rows.count()
    s.badge(str(before))
    page.get_by_role("link", name="Analyste SOC en alternance", exact=True).click()
    message = page.get_by_label("Message", exact=True)
    expect(message).to_have_value(re.compile(r"Bonjour Camille Roussel,[\s\S]*Alex Martin$"))
    page.get_by_role("button", name="J’ai envoyé la relance").click()
    expect(page.locator(".timeline li").first).to_contain_text("Relance envoyée")
    s.badge(str(before - 1))
    page.get_by_role("button", name="Annuler").click()
    expect(page.locator(".timeline li").first).to_contain_text("Candidature envoyée")
    s.badge(str(before))


def edits_are_saved_and_checked(s):
    page = s.dashboard("candidatures")
    page.get_by_role("link", name="Alternance ingénieur DevSecOps").click()
    page.get_by_label("Salaire").fill("1 300 € par mois")
    page.keyboard.press("Tab")
    expect(page.locator(".page-head p")).to_contain_text("1 300 € par mois")
    expect(page.get_by_label("Lien de l’offre")).to_be_focused()
    page.keyboard.type("javascript:alert(1)")
    page.keyboard.press("Tab")
    page.reload()
    expect(page.get_by_label("Lien de l’offre")).to_have_value("")


def search_filter_and_board(s):
    page = s.dashboard("candidatures")
    expect(page.locator("tbody tr").first).to_be_visible()
    page.keyboard.press("/")
    page.keyboard.type("energie boreale")
    expect(page.locator("tbody tr")).to_have_count(1)
    page.get_by_role("button", name="Tableau").click()
    page.locator(".ticket").drag_to(page.locator('[data-status="applied"]'))
    expect(page.locator('[data-status="applied"] .ticket')).to_have_count(1)


def statistics_are_drawn(s):
    page = s.dashboard("statistiques")
    expect(page.locator("path.curve")).to_be_visible()
    expect(page.locator("svg.chart")).to_have_attribute("aria-label", re.compile(r"Après 14 jours, \d+ %"))
    expect(page.get_by_text("Groupe Terramond")).to_be_visible()


def encrypted_backup_round_trip(s):
    page = s.dashboard("reglages")
    page.get_by_label("Mot de passe de la sauvegarde").fill("secret")
    with page.expect_download() as download:
        page.get_by_role("button", name="Créer une sauvegarde").click()
    path = Path(tempfile.mkdtemp()) / download.value.suggested_filename
    download.value.save_as(path)
    assert "Novalys" not in path.read_text(encoding="utf-8")
    page.get_by_role("button", name="Tout supprimer").click()
    page.get_by_role("button", name=re.compile("^Confirmer")).click()
    expect(page.get_by_role("button", name="Tout supprimer")).to_have_count(0)
    s.badge("")
    expect(page.get_by_label("Mot de passe de ce fichier")).to_be_hidden()
    page.get_by_label("Fichier", exact=True).set_input_files(path)
    page.get_by_role("button", name="Importer").click()
    expect(page.get_by_text("protégée par un mot de passe")).to_be_visible()
    page.get_by_label("Mot de passe de ce fichier").fill("secret")
    page.get_by_role("button", name="Importer").click()
    expect(page.get_by_text("candidatures importées")).to_be_visible()
    expect(page.get_by_label("Prénom")).to_have_value("Alex")


def manual_entry_with_past_date(s):
    page = s.dashboard("nouvelle")
    page.get_by_label("Poste").fill("Technicien réseau")
    page.get_by_label("Entreprise").fill("Mairie de Test")
    page.get_by_label("Envoyée le").fill("2026-01-05")
    page.get_by_role("button", name="Enregistrer").click()
    expect(page.locator(".status")).to_have_text("Envoyée")
    expect(page.locator(".timeline")).to_contain_text("5 janvier 2026")
    page.get_by_role("button", name="Supprimer").click()
    expect(page.locator("h1")).to_have_text("Candidatures")
    page.get_by_role("button", name="Annuler").click()
    expect(page.get_by_role("link", name="Technicien réseau", exact=True)).to_be_visible()


def two_settings_changed_together(s):
    page = s.dashboard("reglages")
    page.get_by_label("Prénom").wait_for()
    page.evaluate("""() => {
      for (const [id, value] of [['set-firstName', 'Alex'], ['set-lastName', 'Martin']]) {
        const field = document.getElementById(id);
        field.value = value;
        field.dispatchEvent(new Event('change'));
      }
    }""")
    page.wait_for_timeout(500)
    page.reload()
    expect(page.get_by_label("Nom", exact=True)).to_have_value("Martin")
    expect(page.get_by_label("Prénom")).to_have_value("Alex")


CHANGE_ELSEWHERE = "new BroadcastChannel('pasdenouvelles').postMessage('changed')"


def text_typed_during_a_refresh(s):
    page = s.dashboard("reglages")
    phone = page.get_by_label("Téléphone")
    phone.focus()
    page.keyboard.type("0600000000")
    phone.evaluate("(node) => { node.dataset.before = 'yes'; }")
    page.evaluate(CHANGE_ELSEWHERE)
    expect(phone).not_to_have_attribute("data-before", "yes")
    expect(phone).to_be_focused()
    page.keyboard.press("Tab")
    page.wait_for_timeout(500)
    page.reload()
    expect(phone).to_have_value("0600000000")


def new_form_survives_a_refresh(s):
    page = s.dashboard("nouvelle")
    page.get_by_label("Poste").fill("Technicien support")
    page.get_by_label("Entreprise").focus()
    page.evaluate(CHANGE_ELSEWHERE)
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    page.wait_for_timeout(500)
    expect(page.get_by_label("Poste")).to_have_value("Technicien support")


def reminder_once_a_day(s):
    page = s.dashboard("reglages")
    page.get_by_label("Prévenir à partir de").fill("0")
    page.keyboard.press("Tab")
    page.wait_for_timeout(300)
    count = "async () => Object.keys(await chrome.notifications.getAll()).length"
    ring = """async () => {
      await chrome.alarms.create('check', {when: Date.now()});
      await new Promise((done) => setTimeout(done, 1500));
    }"""
    s.worker.evaluate("() => chrome.notifications.clear('due')")
    s.worker.evaluate("""() => new Promise((done, fail) => {
      const open = indexedDB.open('pasdenouvelles');
      open.onerror = fail;
      open.onsuccess = () => { const tx = open.result.transaction('kv', 'readwrite'); tx.objectStore('kv').delete('notified'); tx.oncomplete = () => { open.result.close(); done(); }; };
    })""")
    s.worker.evaluate(ring)
    assert s.worker.evaluate(count) == 1, "no reminder"
    s.worker.evaluate("() => chrome.notifications.clear('due')")
    s.worker.evaluate(ring)
    assert s.worker.evaluate(count) == 0, "second reminder on the same day"


def every_control_has_a_name(s):
    check = """() => [...document.querySelectorAll('input, select, textarea, button, a')]
      .filter((node) => !(node.labels?.length || node.getAttribute('aria-label') || node.textContent.trim()))
      .map((node) => node.outerHTML.slice(0, 120))"""
    for route in ("relances", "candidatures", "statistiques", "reglages", "nouvelle"):
        page = s.dashboard(route)
        page.locator("h1").wait_for()
        assert page.evaluate(check) == [], route
        page.set_viewport_size({"width": 390, "height": 800})
        width = page.evaluate("document.documentElement.scrollWidth")
        assert width <= 390, f"{route} overflows on a phone: {width}px"


def nothing_leaves_the_browser(s):
    assert s.outside == [], s.outside
    page = s.dashboard()
    blocked = page.evaluate("fetch('https://example.com/').then(() => false, () => true)")
    assert blocked, "the content security policy should block every connection"
    s.problems[:] = [text for text in s.problems if "example.com" not in text and "Content Security Policy" not in text]
    assert s.problems == [], s.problems


GROUPS = {
    "capture": [capture_and_save, duplicate_is_found, scam_is_explained, offer_inside_a_web_component, protected_page, markup_stays_text],
    "tracking": [load_examples, follow_up_and_undo, edits_are_saved_and_checked, search_filter_and_board, statistics_are_drawn],
    "data": [load_examples, every_control_has_a_name, encrypted_backup_round_trip, manual_entry_with_past_date, reminder_once_a_day],
    "typing": [two_settings_changed_together, text_typed_during_a_refresh, new_form_survives_a_refresh],
}


def run_group(group: str) -> int:
    failed = 0
    steps = [*GROUPS[group], nothing_leaves_the_browser]
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as folder, serve() as base, sync_playwright() as playwright:
        context, worker, origin = launch(playwright, Path(folder, "profile"), test_copy(Path(folder, "extension")))
        context.set_default_timeout(6_000)
        session = Session(context, worker, origin, base)
        for step in steps:
            name = f"{group}: {step.__name__.replace('_', ' ')}"
            try:
                step(session)
                print(f"ok    {name}")
            except Exception as error:
                failed += 1
                line = next((frame.lineno for frame in reversed(traceback.extract_tb(error.__traceback__)) if frame.filename == __file__), "?")
                print(f"FAIL  {name} (line {line})\n{str(error)[:1500]}")
            for page in context.pages[1:]:
                page.close()
        context.close()
    print(f"{group}: {len(steps) - failed} passed, {failed} failed\n")
    return 1 if failed else 0


def main() -> int:
    if len(sys.argv) > 1:
        return run_group(sys.argv[1])
    runs = [subprocess.Popen([sys.executable, __file__, group], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, encoding="utf-8", errors="replace") for group in GROUPS]
    for run in runs:
        print(run.communicate()[0], end="")
    return max(run.returncode for run in runs)


if __name__ == "__main__":
    sys.exit(main())
