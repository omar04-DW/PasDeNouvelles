import { formatShort } from "../lib/dates.js";
import { derive, STATUS } from "../lib/model.js";
import { fold } from "../lib/text.js";
import { h, icon, plural } from "../ui/dom.js";
import { emptyState, log } from "./due.js";

// Kept while the page is open, so coming back from a record changes nothing.
const view = { query: "", status: "", board: false };

const COLUMNS = ["saved", "applied", "interview", "offer", "rejected", "ghosted"];

function matches({ app, state }) {
  if (view.status && state.status !== view.status) return false;
  const haystack = fold([app.title, app.company, app.location, app.contract, app.source, app.notes, ...app.skills].join(" "));
  return fold(view.query).split(/\s+/).every((word) => haystack.includes(word));
}

const warning = (app) => app.scam.level === "high" && h("span", { class: "warn", title: "Plusieurs signes d’arnaque" }, icon("alert"), h("span", { class: "visually-hidden" }, "Signes d’arnaque"));

function table(entries) {
  return h("div", { class: "card scroll" }, h("table", null,
    h("thead", null, h("tr", null, ["Poste", "Entreprise", "Étape", "Envoyée", "Attente", "Source"].map((name) => h("th", { scope: "col", class: name === "Attente" ? "num" : null }, name)))),
    h("tbody", null, entries.map(({ app, state }) => h("tr", null,
      h("td", null, h("a", { class: "title", href: `#fiche/${app.id}` }, app.title), warning(app)),
      h("td", null, app.company),
      h("td", null, h("span", { class: `status ${state.status}` }, STATUS[state.status])),
      h("td", null, state.appliedAt ? formatShort(state.appliedAt) : ""),
      h("td", { class: "num" }, state.next ? `${state.waitingDays} j` : ""),
      h("td", { class: "muted" }, app.source))))));
}

function board(entries) {
  let dragged = null;
  return h("div", { class: "board" }, COLUMNS.map((status) => {
    const inside = entries.filter(({ state }) => state.status === status);
    const column = h("section", {
      class: "column", "data-status": status,
      ondragover: (event) => {
        if (!dragged) return;
        event.preventDefault();
        column.classList.add("over");
      },
      ondragleave: (event) => !column.contains(event.relatedTarget) && column.classList.remove("over"),
      ondrop: (event) => {
        event.preventDefault();
        column.classList.remove("over");
        if (dragged && dragged.state.status !== status) log(dragged.app, { type: status }, `${dragged.app.title} : ${STATUS[status].toLowerCase()}`);
      },
    },
      h("h2", null, STATUS[status], h("span", { class: "muted" }, String(inside.length))),
      h("ul", null, inside.map((entry) => h("li", null, h("a", {
        class: "ticket", href: `#fiche/${entry.app.id}`, draggable: "true",
        ondragstart: (event) => {
          dragged = entry;
          event.dataTransfer.effectAllowed = "move";
        },
        ondragend: () => { dragged = null; },
      }, h("span", { class: "title" }, entry.app.title), h("span", { class: "muted small" }, entry.app.company, warning(entry.app)),
        entry.state.next && h("span", { class: "muted small" }, `${plural(entry.state.waitingDays, "jour")} d’attente`))))));
    return column;
  }));
}

export function listView({ apps, settings, now }) {
  if (!apps.length) return emptyState();
  const entries = apps
    .map((app) => ({ app, state: derive(app, settings, now) }))
    .sort((a, b) => (b.state.appliedAt ?? b.app.createdAt) - (a.state.appliedAt ?? a.app.createdAt));
  const results = h("div");
  const count = h("p", { class: "muted", role: "status" });
  const update = () => {
    const found = entries.filter(matches);
    count.textContent = plural(found.length, "candidature");
    results.replaceChildren(found.length ? (view.board ? board : table)(found) : h("p", { class: "muted" }, "Aucune candidature ne correspond à cette recherche"));
  };
  const toggle = (label, name, value) => h("button", {
    "aria-pressed": String(view.board === value),
    onclick: ({ currentTarget }) => {
      view.board = value;
      for (const button of currentTarget.parentNode.children) button.setAttribute("aria-pressed", String(button === currentTarget));
      update();
    },
  }, icon(name), label);
  update();
  return h("div", { class: "stack-24" },
    h("header", { class: "page-head" }, h("div", null, h("h1", null, "Candidatures"), count),
      h("div", { class: "segments", role: "group", "aria-label": "Affichage" }, toggle("Liste", "list", false), toggle("Tableau", "board", true))),
    h("div", { class: "filters" },
      h("div", { class: "search" }, icon("search"),
        h("input", { id: "search", type: "search", placeholder: "Rechercher", "aria-label": "Rechercher", value: view.query, oninput: (event) => { view.query = event.target.value; update(); } })),
      h("select", { id: "status-filter", "aria-label": "Étape", onchange: (event) => { view.status = event.target.value; update(); } },
        h("option", { value: "" }, "Toutes les étapes"),
        Object.entries(STATUS).map(([key, label]) => h("option", { value: key, selected: view.status === key }, label)))),
    results);
}
