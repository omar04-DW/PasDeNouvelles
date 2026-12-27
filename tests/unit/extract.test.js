import { toISODate } from "../../src/lib/dates.js";
import { canonicalUrl, contractOf, extractOffer, findDuplicate, htmlToText } from "../../src/lib/extract.js";
import { equal, ok, test } from "./harness.js";

const page = (extra) => ({ url: "https://jobs.example/1", host: "jobs.example", pageTitle: "", jsonLd: [], site: null, heading: "", ogTitle: "", ogSite: "", selection: "", text: "", ...extra });
const posting = (extra) => JSON.stringify({
  "@context": "https://schema.org", "@type": "JobPosting", title: "Analyste SOC", hiringOrganization: { "@type": "Organization", name: "Acme" },
  description: `<p>Missions</p><ul><li>Surveiller</li></ul>${"<p>Texte de l&#39;offre.</p>".repeat(20)}`, ...extra,
});

test("extract: structured data gives every field", () => {
  const { offer, method, isOffer, text } = extractOffer(page({
    heading: "Analyste SOC",
    jsonLd: [posting({
      employmentType: ["FULL_TIME", "APPRENTICESHIP"], validThrough: "2027-02-15T23:59:00+01:00",
      jobLocation: { address: { addressLocality: "Paris", postalCode: "75011" } },
      baseSalary: { currency: "EUR", value: { minValue: 1200, maxValue: 1500, unitText: "MONTH" } },
    })],
  }));
  equal([offer.title, offer.company, offer.location, offer.contract, toISODate(offer.deadline)], ["Analyste SOC", "Acme", "Paris", "Alternance", "2027-02-15"]);
  equal(offer.salary.replace(/[\u00a0\u202f]/g, " "), "1 200 € à 1 500 € par mois");
  equal([method, isOffer], ["structured", true]);
  ok(text.startsWith("Missions\n") && text.includes("- Surveiller"));
});

test("extract: nested and broken structured data", () => {
  const graph = JSON.stringify({ "@graph": [{ "@type": "WebPage" }, JSON.parse(posting())] });
  equal(extractOffer(page({ jsonLd: ["{oops", graph] })).offer.company, "Acme");
  equal(extractOffer(page({ jsonLd: [posting().replace("Missions", "Mis\nsions")] })).offer.company, "Acme");
  equal(extractOffer(page({ jsonLd: ["null", "[]", '{"@type":"JobPosting"}'], heading: "Titre" })).offer.title, "Titre");
});

test("extract: stale data from the previous offer is ignored", () => {
  const result = extractOffer(page({ jsonLd: [posting()], heading: "Développeur Java", site: { title: "Développeur Java", company: "Autre", location: "", text: "Java" } }));
  equal([result.offer.title, result.offer.company, result.method], ["Développeur Java", "Autre", "site"]);
});

test("extract: among several offers, the visible one wins", () => {
  equal(extractOffer(page({ heading: "Pentester junior", jsonLd: [posting(), posting({ title: "Pentester junior", hiringOrganization: "Beta" })] })).offer.company, "Beta");
});

test("extract: falls back to the tab title on known sites", () => {
  const { offer } = extractOffer(page({ host: "www.linkedin.com", url: "https://www.linkedin.com/jobs/search/?currentJobId=42&trk=x", pageTitle: "(3) Analyste SOC | Acme | LinkedIn" }));
  equal([offer.title, offer.company, offer.url, offer.source], ["Analyste SOC", "Acme", "https://www.linkedin.com/jobs/view/42/", "LinkedIn"]);
});

test("extract: France Travail fields", () => {
  const { offer, method } = extractOffer(page({
    host: "candidat.francetravail.fr", url: "https://candidat.francetravail.fr/offres/recherche/detail/0050636",
    pageTitle: "Offre d'emploi Analyste (H/F) - 75 - Paris - 0050636 | France Travail",
    site: { title: "Analyste (H/F)", company: "Enseigne non disponible", location: "Paris (75)", contract: "CDD - 6 Mois - Cont. professionnalisation", salary: "Salaire\nMensuel de 815.86 Euros", text: "Texte" },
  }));
  equal([offer.title, offer.company, offer.location, offer.contract, offer.salary, method], ["Analyste (H/F)", "", "Paris (75)", "Alternance", "Mensuel de 815.86 Euros", "site"]);
});

test("extract: an ordinary page is not presented as an offer", () => {
  equal(extractOffer(page({ heading: "Recette de tarte", text: "Farine, beurre, stage de cuisine" })).isOffer, false);
});

test("extract: links are cleaned but keep what identifies the offer", () => {
  equal(canonicalUrl("https://x.fr/o?id=3&utm_source=a&gclid=b#top"), "https://x.fr/o?id=3");
  equal(canonicalUrl("https://fr.indeed.com/jobs?q=soc&vjk=ab12"), "https://fr.indeed.com/viewjob?jk=ab12");
  equal(canonicalUrl("javascript:alert(1)"), "");
});

test("extract: contract comes from the title first", () => {
  equal(contractOf("Alternance SOC", "FULL_TIME", "CDI possible"), "Alternance");
  equal(contractOf("Analyste", null, "Poste en CDI"), "CDI");
  equal(contractOf("Analyste", "INTERN", ""), "Stage");
});

test("extract: HTML never runs", () => {
  window.hacked = false;
  equal(htmlToText('<img src=x onerror="window.hacked=true"><script>window.hacked=true</script><p>Bonjour</p>'), "Bonjour");
  equal(htmlToText("&lt;p&gt;Bonjour&lt;/p&gt;"), "Bonjour");
  equal(window.hacked, false);
});

test("duplicates: same link, or same company and close title", () => {
  const apps = [{ url: "https://x.fr/o?id=3", company: "Acme SAS", title: "Analyste SOC en alternance" }];
  equal(findDuplicate({ url: "https://x.fr/o?id=3&utm_source=z", company: "", title: "" }, apps).exact, true);
  equal(findDuplicate({ url: "https://y.fr/9", company: "ACME", title: "Analyste SOC alternance H/F" }, apps).exact, false);
  equal(findDuplicate({ url: "https://y.fr/9", company: "ACME", title: "Comptable" }, apps), null);
});
