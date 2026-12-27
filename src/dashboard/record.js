import { formatLong, formatRelative, parseDate, startOfDay, toISODate } from "../lib/dates.js";
import { buildMessage, mailto, templateFor, TEMPLATES } from "../lib/messages.js";
import { derive, EVENT, STATUS, timeline } from "../lib/model.js";
import { isEmail, safeUrl } from "../lib/text.js";
import { addApp, deleteApp, getText, importAll, updateApp } from "../lib/store.js";
import { h, icon, postmark, toast } from "../ui/dom.js";
import { scamBlock, skillsBlock } from "../ui/offer.js";
import { log, undoLast } from "./due.js";

// Message drafts survive a refresh of the page content, per application.
const drafts = new Map();

const FIELDS = [
  ["Poste", "title"], ["Entreprise", "company"], ["Lieu", "location"], ["Contrat", "contract"], ["Salaire", "salary"],
  ["Lien de l’offre", "url", { type: "url" }], ["Contact", "contactName"], ["E-mail du contact", "contactEmail", { type: "email" }],
];

/** Today keeps the current time, a past day is stored at midnight. */
const eventTime = (value, now) => {
  const day = parseDate(value);
  return day === null || day === startOfDay(now) ? now : day;
};

function composer(app, state, context) {
  const kind = templateFor(state);
  const key = `${app.id}:${state.followUps}:${state.status}`;
  if (!drafts.has(key)) drafts.set(key, { kind, ...buildMessage(kind, app, state, context.settings, context.now) });
  const draft = drafts.get(key);
  const subject = h("input", { id: "subject", value: draft.subject, oninput: (event) => { draft.subject = event.target.value; } });
  const subjectField = h("label", { hidden: draft.kind === "short" }, "Objet", subject);
  const body = h("textarea", { id: "body", rows: 11, value: draft.body, oninput: (event) => { draft.body = event.target.value; } });
  const choose = (event) => {
    Object.assign(draft, { kind: event.target.value }, buildMessage(event.target.value, app, state, context.settings, context.now));
    subject.value = draft.subject;
    body.value = draft.body;
    subjectField.hidden = draft.kind === "short";
  };
  return h("section", { class: "card pad stack-16" },
    h("div", { class: "row spread" }, h("h2", null, "Message de relance"),
      h("select", { id: "template", class: "auto", "aria-label": "Modèle", onchange: choose },
        Object.entries(TEMPLATES).map(([value, label]) => h("option", { value, selected: value === draft.kind }, label)))),
    subjectField,
    h("label", null, "Message", body),
    h("div", { class: "row" },
      h("button", { class: "button primary", onclick: () => { drafts.delete(key); log(app, { type: "followup" }, "Relance notée dans l’historique"); } }, "J’ai envoyé la relance"),
      h("button", { class: "button", onclick: async () => { await navigator.clipboard.writeText(draft.body); toast("Message copié"); } }, icon("copy"), "Copier"),
      app.contactEmail && h("button", { class: "button", onclick: () => { location.href = mailto(app.contactEmail, draft.subject, draft.body); } }, icon("mail"), "Ouvrir ma messagerie")),
    h("p", { class: "small muted" }, "Rien n’est envoyé automatiquement. Relis le message, puis envoie-le toi-même."));
}

function nextStep(app, state, context) {
  if (state.status === "saved") {
    return h("section", { class: "card pad row spread" },
      h("div", null, h("h2", null, "Pas encore envoyée"), h("p", { class: "muted" }, app.deadline ? `L’offre expire le ${formatLong(app.deadline)}` : "Indique quand tu auras postulé pour lancer le suivi")),
      h("button", { class: "button primary", onclick: () => log(app, { type: "applied" }, "Candidature notée comme envoyée") }, "J’ai postulé"));
  }
  if (!state.next) return null;
  const text = state.next.kind === "close"
    ? "Toutes les relances prévues sont faites. Tu peux classer cette candidature."
    : state.due ? "C’est le bon moment pour relancer." : `Relance conseillée le ${formatLong(state.next.at)}, ${formatRelative(state.next.at, context.now)}.`;
  return h("section", { class: "card pad waiting" }, postmark(state.waitingDays, state.due),
    h("div", null, h("h2", null, state.waitingDays ? "Sans nouvelles depuis" : "Dernier contact aujourd’hui", state.waitingDays > 0 && ` le ${formatLong(state.waitingSince)}`), h("p", { class: "muted" }, text)),
    state.next.kind === "close" && h("button", { class: "button end", onclick: () => log(app, { type: "ghosted" }, "Classée sans nouvelles") }, "Classer sans nouvelles"));
}

function history(app, state, now) {
  const type = h("select", { id: "event-type", "aria-label": "Événement" },
    Object.entries(EVENT).filter(([key]) => key !== "saved" && key !== "snoozed").map(([key, label]) => h("option", { value: key, selected: key === (state.status === "saved" ? "applied" : "reply") }, label)));
  const date = h("input", { id: "event-date", type: "date", "aria-label": "Date", value: toISODate(now), max: toISODate(now) });
  return h("section", { class: "card pad stack-16" }, h("h2", null, "Historique"),
    h("ol", { class: "timeline" }, timeline(app).reverse().map((event) =>
      h("li", null, h("span", null, EVENT[event.type]), h("time", { class: "muted small", datetime: toISODate(event.at) }, formatLong(event.at))))),
    h("div", { class: "add-event" }, type, date,
      h("button", { class: "button", onclick: () => log(app, { type: type.value, at: eventTime(date.value, Date.now()) }, EVENT[type.value]) }, "Ajouter")),
    app.events.length > 1 && h("button", { class: "link small muted left", onclick: () => undoLast(app.id) }, "Retirer le dernier ajout"));
}

function editField(app, [label, name, extra]) {
  return h("label", null, label, h("input", {
    id: `field-${name}`, value: app[name], maxlength: 2000, ...extra,
    onchange: ({ target }) => {
      const value = target.value.trim();
      const wrong = (name === "url" && value && !safeUrl(value)) || (name === "contactEmail" && value && !isEmail(value)) || (name === "title" && !value);
      target.setCustomValidity(wrong ? "Valeur non valide" : "");
      if (target.reportValidity()) updateApp(app.id, () => ({ [name]: value }));
    },
  }));
}

export async function recordView(context, id) {
  const app = context.apps.find((candidate) => candidate.id === id);
  if (!app) return h("section", { class: "empty" }, h("h1", null, "Cette candidature n’existe plus"), h("a", { class: "button", href: "#candidatures" }, "Voir les candidatures"));
  const state = derive(app, context.settings, context.now);
  const text = await getText(id);
  const remove = async () => {
    const removed = await deleteApp(id);
    location.hash = "candidatures";
    toast("Candidature supprimée", { label: "Annuler", run: () => importAll({ apps: [removed.app], texts: { [id]: removed.text } }) });
  };
  const url = safeUrl(app.url);
  return h("div", { class: "stack-24" },
    h("a", { class: "back muted", href: "#candidatures" }, icon("back"), "Candidatures"),
    h("header", { class: "page-head" },
      h("div", null, h("h1", null, app.title), h("p", { class: "muted" }, [app.company, app.location, app.contract, app.salary].filter(Boolean).join(", "))),
      h("div", { class: "row" }, h("span", { class: `status ${state.status}` }, STATUS[state.status]),
        url && h("a", { class: "button", href: url, target: "_blank", rel: "noopener noreferrer" }, icon("open"), "Voir l’offre"))),
    h("div", { class: "record" },
      h("div", { class: "stack-16" },
        nextStep(app, state, context),
        scamBlock(app.scam),
        state.next && state.next.kind !== "close" && composer(app, state, context),
        h("section", { class: "card pad stack-16" }, h("h2", null, "Notes"),
          h("textarea", { id: "notes", rows: 4, "aria-label": "Notes", value: app.notes, onchange: ({ target }) => updateApp(id, () => ({ notes: target.value })) })),
        text && h("section", { class: "card pad stack-16" }, h("div", null, h("h2", null, "Texte de l’offre"), h("p", { class: "small muted" }, `Copie du ${formatLong(app.createdAt)}, gardée même si l’annonce disparaît`)), h("p", { class: "offer-text" }, text))),
      h("div", { class: "stack-16" },
        history(app, state, context.now),
        app.skills.length > 0 && h("section", { class: "card pad stack-16" }, h("h2", null, "Compétences demandées"), skillsBlock(app.skills, context.settings.skills)),
        h("section", { class: "card pad stack-16" }, h("h2", null, "Informations"), FIELDS.map((field) => editField(app, field)),
          h("button", { class: "button danger left", onclick: remove }, "Supprimer")))));
}

export function newView({ now }) {
  const submit = async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target));
    const created = Date.now();
    const events = [{ type: "saved", at: created }];
    if (data.applied) events.push({ type: "applied", at: eventTime(data.applied, created) });
    const app = await addApp({ ...data, events });
    location.hash = `fiche/${app.id}`;
  };
  const field = (label, name, extra) => h("label", null, label, h("input", { id: `new-${name}`, name, maxlength: 2000, ...extra }));
  return h("div", { class: "stack-24 narrow" }, h("h1", null, "Nouvelle candidature"),
    h("form", { class: "card pad stack-16", onsubmit: submit },
      field("Poste", "title", { required: true }),
      field("Entreprise", "company", { required: true }),
      field("Lieu", "location"),
      field("Contrat", "contract", { value: "Alternance" }),
      field("Lien de l’offre", "url", { type: "url" }),
      field("Envoyée le (laisse vide si ce n’est pas encore fait)", "applied", { type: "date", max: toISODate(now) }),
      h("button", { class: "button primary left" }, "Enregistrer")));
}
