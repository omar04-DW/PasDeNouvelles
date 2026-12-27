import { toISODate } from "../lib/dates.js";
import { demoData } from "../lib/demo.js";
import { appsFromCsv, createBackup, PasswordNeeded, readBackup, toCsv, toIcs } from "../lib/files.js";
import { agenda } from "../lib/model.js";
import { allTexts, getSettings, importAll, listApps, removeAll, removeDemo, saveSettings } from "../lib/store.js";
import { download, h, plural, toast } from "../ui/dom.js";

const RHYTHM = [
  ["Première relance après", "first", "jours ouvrés", 1, 60],
  ["Relance suivante après", "second", "jours ouvrés", 1, 60],
  ["Nombre maximum de relances", "max", "", 0, 5],
  ["Proposer de classer après", "close", "jours ouvrés", 1, 90],
  ["Après un entretien, relancer après", "interview", "jours ouvrés", 1, 60],
];

// Settings are read again before each write, in case another tab changed them.
const save = async (change) => saveSettings({ ...(await getSettings()), ...change });

function exportBlock({ apps, settings, now }) {
  const password = h("input", { id: "backup-password", type: "password", autocomplete: "new-password", placeholder: "Facultatif" });
  const stamp = toISODate(now);
  const backup = async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const content = await createBackup({ apps: await listApps(), texts: await allTexts(), settings: await getSettings() }, password.value);
      download(`pasdenouvelles-${stamp}${password.value ? "-chiffre" : ""}.json`, content, "application/json");
      password.value = "";
    } catch (error) {
      toast(`Sauvegarde impossible : ${error.message}`);
    } finally {
      button.disabled = false;
    }
  };
  const { due, upcoming } = agenda(apps, settings, now);
  return h("section", { class: "card pad stack-16" }, h("h2", null, "Sauvegarder et exporter"),
    h("p", { class: "muted" }, "Tes données sont uniquement dans ce navigateur. Si tu désinstalles l’extension, elles disparaissent : pense à faire une sauvegarde."),
    h("label", null, "Mot de passe de la sauvegarde", password),
    h("p", { class: "small muted" }, "Avec un mot de passe, le fichier est chiffré. Si tu l’oublies, personne ne pourra l’ouvrir."),
    h("div", { class: "row" },
      h("button", { class: "button primary", onclick: backup }, "Créer une sauvegarde"),
      h("button", { class: "button", onclick: () => download(`candidatures-${stamp}.csv`, toCsv(apps, settings, now), "text/csv") }, "Exporter vers Excel (CSV)"),
      h("button", { class: "button", onclick: () => download(`relances-${stamp}.ics`, toIcs([...due, ...upcoming], now), "text/calendar") }, "Relances vers mon agenda (ICS)")));
}

function importBlock() {
  const password = h("input", { id: "import-password", type: "password", autocomplete: "off" });
  const passwordField = h("label", { hidden: true }, "Mot de passe de ce fichier", password);
  const message = h("p", { class: "small", role: "status" });
  const file = h("input", { id: "import-file", type: "file", accept: ".json,.csv" });
  const run = async () => {
    message.className = "small";
    message.textContent = "";
    const [chosen] = file.files;
    if (!chosen) {
      message.textContent = "Choisis d’abord un fichier";
      return;
    }
    try {
      const content = await chosen.text();
      const csv = /\.csv$/i.test(chosen.name);
      const data = csv ? appsFromCsv(content) : await readBackup(content, password.value);
      await importAll(data);
      toast(`${plural(data.apps.length, "candidature importée", "candidatures importées")}${data.skipped ? `, ${plural(data.skipped, "ligne ignorée", "lignes ignorées")}` : ""}`);
    } catch (error) {
      if (error instanceof PasswordNeeded) passwordField.hidden = false;
      message.className = "small error";
      message.textContent = error.message;
    }
  };
  return h("section", { class: "card pad stack-16" }, h("h2", null, "Importer"),
    h("p", { class: "muted" }, "Une sauvegarde PasDeNouvelles, ou un tableau CSV avec au moins une colonne «\u00a0Entreprise\u00a0» ou «\u00a0Poste\u00a0». Une sauvegarde remplace les fiches identiques."),
    h("label", null, "Fichier", file), passwordField, message,
    h("button", { class: "button left", onclick: run }, "Importer"));
}

function dangerBlock(apps) {
  const demo = apps.some((app) => app.demo);
  const erase = h("button", { class: "button danger", onclick: () => {
    if (erase.dataset.armed) {
      removeAll();
      return;
    }
    erase.dataset.armed = "yes";
    erase.textContent = `Confirmer : supprimer ${plural(apps.length, "candidature")} définitivement`;
  } }, "Tout supprimer");
  return h("section", { class: "card pad stack-16" }, h("h2", null, "Données"),
    h("div", { class: "row" },
      demo ? h("button", { class: "button", onclick: removeDemo }, "Retirer les exemples") : h("button", { class: "button", onclick: () => importAll(demoData()) }, "Ajouter des exemples"),
      apps.length > 0 && erase));
}

export function settingsView(context) {
  const { settings, apps } = context;
  const text = (label, name, extra) => h("label", null, label, h("input", { id: `set-${name}`, value: settings[name], maxlength: 80, ...extra, onchange: ({ target }) => save({ [name]: target.value }) }));
  return h("div", { class: "stack-24 narrow" }, h("h1", null, "Réglages"),
    h("section", { class: "card pad stack-16" }, h("h2", null, "Ton profil"),
      h("p", { class: "muted" }, "Sert à signer les messages et à comparer les offres à tes compétences"),
      h("div", { class: "pair" }, text("Prénom", "firstName"), text("Nom", "lastName")),
      text("Téléphone", "phone", { type: "tel" }),
      h("label", null, "Compétences, ou texte de ton CV", h("textarea", { id: "set-skills", rows: 5, value: settings.skills, placeholder: "Linux, Active Directory, Python, Wireshark", onchange: ({ target }) => save({ skills: target.value }) }))),
    h("section", { class: "card pad stack-16" }, h("h2", null, "Rythme des relances"),
      h("p", { class: "muted" }, "Les week-ends et les jours fériés français ne comptent pas"),
      RHYTHM.map(([label, name, unit, min, max]) => h("label", { class: "number" }, h("span", null, label),
        h("input", { id: `set-${name}`, type: "number", min, max, value: settings[name], onchange: ({ target }) => target.reportValidity() && save({ [name]: target.value }) }), h("span", null, unit))),
      h("label", { class: "check" }, h("input", { id: "set-notify", type: "checkbox", checked: settings.notify, onchange: ({ target }) => save({ notify: target.checked }) }), "Me prévenir une fois par jour quand il y a quelqu’un à relancer"),
      h("label", { class: "number" }, h("span", null, "Prévenir à partir de"),
        h("input", { id: "set-hour", type: "number", min: 0, max: 23, value: settings.hour, onchange: ({ target }) => target.reportValidity() && save({ hour: target.value }) }), h("span", null, "heures"))),
    exportBlock(context), importBlock(), dangerBlock(apps));
}
