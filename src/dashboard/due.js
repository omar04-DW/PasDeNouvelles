import { addBusinessDays, formatRelative, formatShort } from "../lib/dates.js";
import { demoData } from "../lib/demo.js";
import { agenda } from "../lib/model.js";
import { chanceOfAnswer, kaplanMeier, observations } from "../lib/stats.js";
import { addEvent, importAll, updateApp } from "../lib/store.js";
import { h, plural, postmark, toast } from "../ui/dom.js";

const REASON = {
  first: "Première relance",
  second: "Deuxième relance",
  interview: "Demander un retour après l’entretien",
  close: "Relances épuisées, à classer",
};

export const undoLast = (id) => updateApp(id, (app) => ({ events: app.events.slice(0, -1) }));

export async function log(app, event, message) {
  await addEvent(app.id, event);
  toast(message, { label: "Annuler", run: () => undoLast(app.id) });
}

export function emptyState() {
  return h("section", { class: "empty" },
    h("h1", null, "Aucune candidature pour l’instant"),
    h("p", { class: "muted" }, "Ouvre une offre d’emploi, clique sur l’icône PasDeNouvelles, puis sur «\u00a0J’ai postulé\u00a0». La date de relance se calcule seule."),
    h("div", { class: "row" },
      h("a", { class: "button primary", href: "#nouvelle" }, "Ajouter à la main"),
      h("button", { class: "button", onclick: () => importAll(demoData()) }, "Essayer avec des exemples")));
}

function dueRow({ app, state }, context, curve) {
  const chance = chanceOfAnswer(curve, state.waitingDays);
  const close = state.next.kind === "close";
  return h("li", { class: "due-row" },
    postmark(state.waitingDays, true),
    h("div", { class: "due-text" },
      h("a", { class: "title", href: `#fiche/${app.id}` }, app.title),
      h("p", { class: "muted" }, [app.company, app.location].filter(Boolean).join(", ")),
      h("p", { class: "small muted" }, REASON[state.next.kind],
        chance !== null && `, ${Math.round(chance * 100)} % de chances de réponse sous 14 jours d’après ton historique`)),
    h("div", { class: "row end" },
      h("button", { class: "button", onclick: () => log(app, { type: "snoozed", until: addBusinessDays(context.now, 3) }, "Relance reportée de 3 jours ouvrés") }, "Plus tard"),
      close
        ? h("button", { class: "button primary", onclick: () => log(app, { type: "ghosted" }, "Classée sans nouvelles") }, "Classer sans nouvelles")
        : h("a", { class: "button primary", href: `#fiche/${app.id}` }, "Préparer la relance")));
}

export function dueView(context) {
  const { apps, settings, now } = context;
  if (!apps.length) return emptyState();
  const { due, upcoming } = agenda(apps, settings, now);
  const curve = kaplanMeier(observations(apps, settings, now));
  return h("div", { class: "stack-32" },
    h("header", { class: "page-head" }, h("div", null, h("h1", null, "À relancer"),
      h("p", { class: "muted" }, due.length ? `${plural(due.length, "candidature")} sans nouvelles depuis assez longtemps` : "Rien à relancer aujourd’hui"))),
    due.length > 0 && h("ul", { class: "card list" }, due.map((entry) => dueRow(entry, context, curve))),
    upcoming.length > 0 && h("section", { class: "stack-16" }, h("h2", null, "Prochaines relances"),
      h("ul", { class: "card list" }, upcoming.map(({ app, state }) =>
        h("li", { class: "next-row" },
          h("span", { class: "date" }, formatShort(state.next.at)),
          h("a", { class: "title", href: `#fiche/${app.id}` }, app.title),
          h("span", { class: "muted" }, app.company),
          h("span", { class: "muted end" }, formatRelative(state.next.at, now)))))));
}
