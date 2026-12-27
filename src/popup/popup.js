import { formatLong } from "../lib/dates.js";
import { extractOffer, findDuplicate } from "../lib/extract.js";
import { agenda, derive, STATUS } from "../lib/model.js";
import { analyzeOffer } from "../lib/scam.js";
import { findSkills } from "../lib/skills.js";
import { companyHistory, observations } from "../lib/stats.js";
import { addApp, addEvent, getSettings, listApps } from "../lib/store.js";
import { h, logo, plural } from "../ui/dom.js";
import { scamBlock, skillsBlock } from "../ui/offer.js";

const api = globalThis.browser ?? globalThis.chrome;
const main = document.getElementById("main");

async function openDashboard(hash) {
  await api.tabs.create({ url: `${api.runtime.getURL("dashboard/dashboard.html")}#${hash}` });
  window.close();
}

/** Reads the current tab. Null on pages the browser protects (settings, stores). */
async function capture() {
  const [tab] = await api.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https?:/.test(tab.url ?? "")) return null;
  try {
    const [injection] = await api.scripting.executeScript({ target: { tabId: tab.id }, files: ["/content/collect.js"] });
    return injection?.result ? extractOffer(injection.result) : null;
  } catch {
    return null;
  }
}

function showDone(app, settings) {
  const { status, next } = derive(app, settings);
  main.replaceChildren(h("div", { class: "done" },
    h("h2", null, status === "saved" ? "Offre enregistrée" : "Candidature enregistrée"),
    h("p", { class: "muted" }, next ? `Sans réponse, relance prévue le ${formatLong(next.at)}` : "Pense à indiquer quand tu auras postulé"),
    h("button", { class: "button", onclick: () => openDashboard(`fiche/${app.id}`) }, "Voir la fiche")));
}

function showProtected() {
  main.replaceChildren(h("div", { class: "done" },
    h("h2", null, "Aucune offre à lire ici"),
    h("p", { class: "muted" }, "Ouvre la page d’une offre d’emploi, puis clique de nouveau sur l’icône."),
    h("button", { class: "button", onclick: () => openDashboard("nouvelle") }, "Ajouter à la main")));
}

function duplicateNotice({ app, exact }, settings) {
  const state = derive(app, settings);
  return h("section", { class: "notice" },
    h("h3", null, exact ? "Offre déjà enregistrée" : "Offre très proche déjà enregistrée"),
    h("p", null, `${app.title}, ${STATUS[state.status].toLowerCase()}, ajoutée le ${formatLong(app.createdAt)}`),
    h("div", { class: "row" },
      h("button", { class: "button", onclick: () => openDashboard(`fiche/${app.id}`) }, "Voir la fiche"),
      exact && state.status === "saved" &&
        h("button", { class: "button primary", onclick: async () => showDone(await addEvent(app.id, { type: "applied" }), settings) }, "J’ai postulé")));
}

function showForm({ offer, text, isOffer }, apps, settings) {
  const scam = analyzeOffer(text);
  const skills = findSkills(text);
  const duplicate = findDuplicate(offer, apps);
  const history = companyHistory(observations(apps, settings), offer.company);
  const field = (label, name, extra) => h("label", null, label, h("input", { name, value: offer[name], maxlength: 200, ...extra }));

  const save = async (type) => {
    if (!form.reportValidity()) return;
    form.querySelectorAll("button").forEach((button) => { button.disabled = true; });
    const now = Date.now();
    const events = [{ type: "saved", at: now }];
    if (type === "applied") events.push({ type, at: now });
    showDone(await addApp({ ...offer, ...Object.fromEntries(new FormData(form)), scam, skills, events }, text), settings);
  };

  const warning = scamBlock(scam, { compact: true });
  // A serious warning comes before the fields, not after them.
  const urgent = scam.level === "high";

  const form = h("form", { onsubmit: (event) => { event.preventDefault(); save("applied"); } },
    urgent && warning,
    field("Poste", "title", { required: true }),
    field("Entreprise", "company"),
    h("div", { class: "pair" }, field("Lieu", "location"), field("Contrat", "contract")),
    !urgent && warning,
    skillsBlock(skills, settings.skills),
    h("div", { class: "actions" },
      h("button", { type: "button", class: "button", onclick: () => save("saved") }, "Postuler plus tard"),
      h("button", { class: "button primary" }, "J’ai postulé")));

  main.replaceChildren(...[
    duplicate && duplicateNotice(duplicate, settings),
    !isOffer && h("p", { class: "muted" }, "Cette page ne ressemble pas à une offre. Vérifie les champs avant d’enregistrer."),
    history && !duplicate && h("p", { class: "muted" },
      `Déjà ${plural(history.sent, "candidature")} chez ${history.label}, ${history.answers ? plural(history.answers, "réponse") : "aucune réponse"}`),
    !duplicate?.exact && form,
  ].filter(Boolean));
}

async function start() {
  const [apps, settings, page] = await Promise.all([listApps(), getSettings(), capture()]);
  const { due } = agenda(apps, settings);
  document.getElementById("top").append(logo(), h("strong", null, "PasDeNouvelles"),
    h("button", { class: "button", onclick: () => openDashboard(due.length ? "relances" : "candidatures") },
      due.length ? `${due.length} à relancer` : "Mon suivi"));
  if (page) showForm(page, apps, settings);
  else showProtected();
}

start().catch((error) => {
  console.error(error);
  main.replaceChildren(h("p", { class: "error" }, `Lecture impossible : ${error.message}`));
});
