"""Runs tests/unit/*.js in Chromium, the engine that will run the code."""

import sys

from playwright.sync_api import sync_playwright

from support import serve


def main() -> int:
    with serve() as base, sync_playwright() as playwright:
        browser = playwright.chromium.launch(channel="chromium", headless=True)
        # The follow-up dates depend on local time, so the zone is fixed.
        page = browser.new_page(timezone_id="Europe/Paris", locale="fr-FR")
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.goto(f"{base}/tests/unit/index.html")
        try:
            page.wait_for_function("window.results", timeout=50_000)
        except Exception:
            print("Tests did not finish.", *errors, sep="\n")
            return 1
        results = page.evaluate("window.results")
        browser.close()
    failed = [result for result in results if result["error"]]
    for result in results:
        print(("FAIL  " if result["error"] else "ok    ") + result["name"])
        if result["error"]:
            print("      " + result["error"].replace("\n", "\n      "))
    print(f"\n{len(results) - len(failed)} passed, {len(failed)} failed")
    return 1 if failed or errors or not results else 0


if __name__ == "__main__":
    sys.exit(main())
