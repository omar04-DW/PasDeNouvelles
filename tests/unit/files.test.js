import { parseDate, toISODate } from "../../src/lib/dates.js";
import { appsFromCsv, createBackup, parseCsv, readBackup, toCsv, toIcs } from "../../src/lib/files.js";
import { agenda, createApp, DEFAULT_SETTINGS, derive } from "../../src/lib/model.js";
import { equal, ok, rejects, test } from "./harness.js";

const now = parseDate("2026-12-27");
const at = (text) => parseDate(text);
const sample = () => createApp({
  title: '=HYPERLINK("http://x";"clic")', company: "Énergie; Sud", notes: 'Ligne 1\nLigne "2"', url: "https://x.fr/1",
  events: [{ type: "saved", at: at("2026-12-01") }, { type: "applied", at: at("2026-12-01") }, { type: "rejected", at: at("2026-12-09") }],
}, now);

test("csv: formulas are neutralised", () => {
  const cell = parseCsv(toCsv([sample()], DEFAULT_SETTINGS, now))[1][1];
  ok(cell.startsWith("'="), cell);
});

test("csv: export then import keeps the data", () => {
  const { apps, skipped } = appsFromCsv(toCsv([sample()], DEFAULT_SETTINGS, now), now);
  const [app] = apps;
  const state = derive(app, DEFAULT_SETTINGS, now);
  equal([app.title, app.company, app.notes, app.url, skipped], [sample().title, "Énergie; Sud", 'Ligne 1\nLigne "2"', "https://x.fr/1", 0]);
  equal([state.status, toISODate(state.appliedAt), toISODate(state.respondedAt)], ["rejected", "2026-12-01", "2026-12-09"]);
});

test("csv: a personal table with other headers and dates", () => {
  const { apps, skipped } = appsFromCsv("Société,Intitulé du poste,Date d'envoi,Statut\nAcme,SOC,05/12/2026,En attente\nBeta,Admin,,À envoyer\n,,,x\n", now);
  equal(apps.map((app) => derive(app, DEFAULT_SETTINGS, now).status), ["applied", "saved"]);
  equal([toISODate(derive(apps[0], DEFAULT_SETTINGS, now).appliedAt), skipped], ["2026-12-05", 1]);
});

test("csv: an unrelated file is refused", async () => {
  await rejects((async () => appsFromCsv("a;b\n1;2"))(), /Aucune colonne/);
});

test("ics: valid lines, never over 75 bytes", () => {
  const app = createApp({ title: "é".repeat(120), company: "A, B; C", events: [{ type: "saved", at: at("2026-12-20") }, { type: "applied", at: at("2026-12-20") }] }, now);
  const { due, upcoming } = agenda([app], DEFAULT_SETTINGS, now);
  const ics = toIcs([...due, ...upcoming], now);
  ok(ics.split("\r\n").every((line) => new TextEncoder().encode(line).length <= 75));
  ok(ics.includes("SUMMARY:Relancer A\\, B\\; C"));
  ok(ics.replace(/\r\n /g, "").includes(`DESCRIPTION:${"é".repeat(120)}`));
});

test("backup: plain and encrypted round trips", async () => {
  const app = sample();
  const data = { apps: [app], texts: { [app.id]: "Texte de l’offre", other: "x" }, settings: { ...DEFAULT_SETTINGS, firstName: "Alex" } };
  for (const password of ["", "mot de passe é"]) {
    const file = await createBackup(data, password, now);
    const back = await readBackup(file, password, now);
    equal([back.apps[0], back.texts, back.settings.firstName], [app, { [app.id]: "Texte de l’offre" }, "Alex"]);
    if (password) ok(!file.includes("HYPERLINK") && !file.includes("Alex"));
  }
});

test("backup: wrong password, modified and foreign files are refused", async () => {
  const file = await createBackup({ apps: [sample()], texts: {}, settings: {} }, "bon", now);
  await rejects(readBackup(file), /mot de passe/);
  await rejects(readBackup(file, "mauvais"), /incorrect/);
  const changed = JSON.parse(file);
  changed.data = (changed.data[0] === "A" ? "B" : "A") + changed.data.slice(1);
  await rejects(readBackup(JSON.stringify(changed), "bon"), /incorrect/);
  await rejects(readBackup(JSON.stringify({ ...changed, iterations: 1e12 }), "bon"), /invalide/);
  await rejects(readBackup("{}"), /pas une sauvegarde/);
  await rejects(readBackup("null"), /pas une sauvegarde/);
});
