import { demoData } from "../../src/lib/demo.js";
import { buildMessage, mailto } from "../../src/lib/messages.js";
import { DEFAULT_SETTINGS, derive } from "../../src/lib/model.js";
import { analyzeOffer } from "../../src/lib/scam.js";
import { compareSkills, findSkills } from "../../src/lib/skills.js";
import { bySource, chanceOfAnswer, ghosts, kaplanMeier, medianDelay, observations, silenceAt, wilson } from "../../src/lib/stats.js";
import { companyKey, similarity } from "../../src/lib/text.js";
import { equal, near, ok, test } from "./harness.js";

const ids = (text) => analyzeOffer(text).signals.map((signal) => signal.id);

test("stats: Kaplan-Meier matches a textbook example", () => {
  // Freireich 1963, 6-MP group: 21 patients, reference values S(6)=0.857, S(10)=0.753, S(23)=0.448.
  const events = [6, 6, 6, 7, 10, 13, 16, 22, 23].map((days) => ({ days, answered: true }));
  const censored = [6, 9, 10, 11, 17, 19, 20, 25, 32, 32, 34, 35].map((days) => ({ days, answered: false }));
  const curve = kaplanMeier([...events, ...censored]);
  near(silenceAt(curve, 6), 0.857);
  near(silenceAt(curve, 10), 0.753);
  near(silenceAt(curve, 23), 0.448);
  equal(medianDelay(curve), 23);
  const last = curve.steps.at(-1);
  near(last.low, 0.188, 0.01);
  near(last.high, 0.68, 0.01);
});

test("stats: a pending application is not counted as a failure", () => {
  const curve = kaplanMeier([{ days: 5, answered: true }, { days: 1, answered: false }]);
  equal(silenceAt(curve, 5), 0);
});

test("stats: no forecast without enough history", () => {
  const few = kaplanMeier([{ days: 5, answered: true }, { days: 40, answered: false }]);
  equal(chanceOfAnswer(few, 3), null);
  const enough = kaplanMeier([3, 6, 9, 12].map((days) => ({ days, answered: true })).concat([20, 30, 40, 50].map((days) => ({ days, answered: false }))));
  near(chanceOfAnswer(enough, 5, 14), 1 - 0.5 / 0.875);
  equal(chanceOfAnswer(enough, 45, 14), null, "beyond the observed horizon");
});

test("stats: Wilson interval", () => {
  const { low, high } = wilson(1, 10);
  near(low, 0.0179);
  near(high, 0.4042);
  equal(wilson(0, 0), { rate: 0, low: 0, high: 1 });
});

test("stats: demo data gives sources and silent companies", () => {
  const data = observations(demoData().apps, DEFAULT_SETTINGS);
  ok(bySource(data).length >= 4);
  equal(ghosts(data).some((entry) => entry.label === "Groupe Terramond" && entry.sent === 2), true);
});

test("scam: each warning quotes the offer", () => {
  const { level, signals } = analyzeOffer("Poste à domicile.\nMerci d’envoyer votre RIB et votre pièce d’identité.\nContactez-nous sur WhatsApp : +00 0 00.\nUne caution de 90 € est demandée.");
  equal(signals.map((signal) => signal.id).sort(), ["bank", "fee", "identity", "messaging"]);
  equal(level, "high");
  ok(signals.find((signal) => signal.id === "bank").excerpt.includes("envoyer votre RIB"));
});

test("scam: money mules, vouchers and unrealistic pay", () => {
  equal(ids("Vous devrez recevoir des virements sur votre compte puis les renvoyer."), ["mule"]);
  equal(ids("Le paiement se fait en coupons PCS."), ["voucher"]);
  equal(ids("Sans expérience, gagnez 1 500 € par semaine."), ["pay"]);
  equal(ids("You will receive payments on your account."), ["mule"]);
});

test("scam: ordinary offers stay clean", () => {
  for (const text of [
    "Nous ne demandons jamais de RIB ni de frais de dossier à payer.",
    "Freelance, TJM 500 € par jour, sans expérience du secteur.",
    "Bonnes connaissances en cryptographie et en gestion des identités.",
    "Frais de formation à la charge de l’entreprise, remboursement transport 50 %.",
    "Salaire : 1 200 € par mois. Débutant accepté.",
    "Vous validez les paiements des fournisseurs et gérez les comptes clients.",
    "Vous contribuez à la sécurité des signaux et du compte administrateur.",
  ]) equal(ids(text), [], text);
});

test("scam: a personal address alone is only something to check", () => {
  equal(analyzeOffer("Envoyez votre CV à recrutement.exemple@gmail.com").level, "watch");
});

test("scam: a recruiter at Orange or SFR is not a personal address", () => {
  equal(ids("Écrivez à lea.martin@orange.com, rh@sfr.com ou recrutement@laposte.fr"), []);
  equal(ids("Écrivez à lea.martin@orange.fr"), ["mail"]);
});

test("scam: quotes never cut a word", () => {
  const text = "Bienvenue dans notre formidable entreprise internationale. Merci d’envoyer votre RIB rapidement au gestionnaire administratif principal.";
  const { excerpt } = analyzeOffer(text).signals[0];
  const words = text.split(" ");
  ok(excerpt.replaceAll("…", "").split(" ").every((word) => words.includes(word)), excerpt);
});

test("scam: schools are reported apart, not as a scam", () => {
  const school = analyzeOffer("Notre école recherche pour l’une de ses entreprises partenaires un alternant. Formation 100 % financée.");
  ok(school.school.length > 0);
  equal(school.level, "clear");
  equal(analyzeOffer("Vous préparez un Bachelor en école d’ingénieurs.").school, "");
});

test("skills: names with symbols and synonyms", () => {
  equal(findSkills("Maîtrise de C++, C#, k8s et des pare-feu Fortigate"), ["C++", "C#", "Firewall", "Fortinet", "Kubernetes"]);
  equal(findSkills("JavaScript uniquement"), ["JavaScript"]);
  equal(findSkills("Nous associons les équipes"), []);
  equal(compareSkills(["Linux", "Splunk"], "Debian, Python").missing, ["Splunk"]);
});

test("text: company names and titles are compared loosely", () => {
  equal(companyKey("ACME France SAS"), companyKey("Acmé"));
  equal(companyKey("France"), "france");
  equal(similarity("Analyste SOC (H/F)", "analyste soc"), 1);
});

test("messages: elision, dates and safe mailto", () => {
  const app = { ...demoData().apps[0], company: "Orange", contactName: "" };
  const { subject, body } = buildMessage("first", app, derive(app), { ...DEFAULT_SETTINGS, firstName: "Alex" });
  ok(body.includes("au sein d’Orange"), body);
  ok(body.endsWith("Cordialement,\nAlex"));
  const link = mailto("rh@acme.fr", "A&bcc=x", "a\nb");
  equal(link, "mailto:rh@acme.fr?subject=A%26bcc%3Dx&body=a%0D%0Ab");
  ok(subject.length > 0);
});
