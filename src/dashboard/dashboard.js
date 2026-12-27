// Router and shell. Views are functions: (context, parameter) => Node.

import { startOfDay } from "../lib/dates.js";
import { agenda } from "../lib/model.js";
import { getSettings, listApps, onChange } from "../lib/store.js";
import { h, icon, logo } from "../ui/dom.js";
import { dueView } from "./due.js";
import { listView } from "./list.js";
import { newView, recordView } from "./record.js";
import { settingsView } from "./settings.js";
import { statsView } from "./stats.js";

const ROUTES = {
  relances: { label: "À relancer", icon: "clock", view: dueView },
  candidatures: { label: "Candidatures", icon: "list", view: listView },
  statistiques: { label: "Statistiques", icon: "chart", view: statsView },
  reglages: { label: "Réglages", icon: "settings", view: settingsView },
  fiche: { view: recordView, parent: "candidatures", label: "Fiche" },
  nouvelle: { view: newView, parent: "candidatures", label: "Nouvelle candidature" },
};

const side = document.getElementById("side");
const main = document.getElementById("main");
let lastRender = 0;
let lastHash = null;
let lastDay = 0;

/** Keeps the cursor, and text being typed, when the data changes under the user. */
function keepFocus(update) {
  const active = document.activeElement;
  const typed = active?.id && active.matches("input:not([type=checkbox], [type=file]), textarea") ? active.value : null;
  update();
  if (!active?.id) return;
  const next = document.getElementById(active.id);
  if (!next || next === active) return;
  if (typed !== null && next.value !== typed) {
    next.value = typed;
    // Do not rely on the browser to send "change" for text set by a script.
    let saved = false;
    next.addEventListener("change", () => { saved = true; }, { once: true });
    next.addEventListener("blur", () => !saved && next.dispatchEvent(new Event("change")), { once: true });
  }
  next.focus({ preventScroll: true });
}

async function render() {
  const turn = ++lastRender;
  const [name, parameter = ""] = location.hash.slice(1).split("/");
  const route = Object.hasOwn(ROUTES, name) ? name : "relances";
  const [apps, settings] = await Promise.all([listApps(), getSettings()]);
  const context = { apps, settings, now: Date.now() };
  const content = await ROUTES[route].view(context, parameter);
  if (turn !== lastRender) return; // A newer render started while this one was reading.

  const { due } = agenda(apps, settings, context.now);
  const current = ROUTES[route].parent ?? route;
  side.replaceChildren(
    h("a", { class: "brand", href: "#relances" }, logo(), "PasDeNouvelles"),
    h("nav", { "aria-label": "Navigation principale" }, Object.entries(ROUTES).filter(([, item]) => item.icon).map(([key, item]) =>
      h("a", { href: `#${key}`, "aria-current": key === current ? "page" : null }, icon(item.icon), h("span", null, item.label),
        key === "relances" && due.length > 0 && h("span", { class: "count" }, String(due.length))))),
    h("a", { class: "button", href: "#nouvelle" }, icon("plus"), "Ajouter"));

  const moved = lastHash !== location.hash;
  // A half-filled form is not stored anywhere: never replace it.
  if (moved || route !== "nouvelle") keepFocus(() => main.replaceChildren(content));
  lastDay = startOfDay(context.now);
  document.title = `${ROUTES[route].label} · PasDeNouvelles`;
  if (moved) {
    if (lastHash !== null) main.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    lastHash = location.hash;
  }
}

function refresh() {
  render().catch((error) => {
    console.error(error);
    main.replaceChildren(h("p", { class: "error" }, `Affichage impossible : ${error.message}`));
  });
}

addEventListener("hashchange", refresh);
// A tab left open overnight must show today's follow-ups.
document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && startOfDay(Date.now()) !== lastDay && refresh());
document.addEventListener("keydown", (event) => {
  if (event.key !== "/" || event.target.closest("input, textarea, select")) return;
  const search = document.getElementById("search");
  if (!search) return;
  event.preventDefault();
  search.focus();
});
onChange(refresh);
refresh();
