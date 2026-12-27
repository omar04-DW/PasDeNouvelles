// Turns the raw material from content/collect.js into an offer.
// Pure functions: same input, same output, no access to the page.

import { parseDate } from "./dates.js";
import { clean, cleanBlock, companyKey, fold, safeUrl, similarity } from "./text.js";

const SOURCES = [
  [/(^|\.)linkedin\.com$/, "LinkedIn"],
  [/(^|\.)indeed\.(com|fr)$/, "Indeed"],
  [/(^|\.)hellowork\.com$/, "HelloWork"],
  [/(^|\.)welcometothejungle\.com$/, "Welcome to the Jungle"],
  [/(^|\.)francetravail\.fr$/, "France Travail"],
  [/(^|\.)apec\.fr$/, "Apec"],
  [/(^|\.)labonnealternance\./, "La bonne alternance"],
  [/(^|\.)(lever\.co|greenhouse\.io|myworkdayjobs\.com|smartrecruiters\.com|teamtailor\.com|ashbyhq\.com|recruitee\.com)$/, "Site carrière"],
];

export function sourceOf(host) {
  return SOURCES.find(([pattern]) => pattern.test(host))?.[1] ?? clean(host, 60);
}

/** Removes tracking parameters and turns search pages into a link to the offer itself. */
export function canonicalUrl(value) {
  const href = safeUrl(value);
  if (!href) return "";
  const url = new URL(href);
  if (/(^|\.)linkedin\.com$/.test(url.hostname)) {
    const id = url.searchParams.get("currentJobId") ?? /\/jobs\/view\/(?:.*-)?(\d+)/.exec(url.pathname)?.[1];
    if (id && /^\d+$/.test(id)) return `https://www.linkedin.com/jobs/view/${id}/`;
  }
  if (/(^|\.)indeed\.(com|fr)$/.test(url.hostname)) {
    const id = url.searchParams.get("vjk") ?? url.searchParams.get("jk");
    if (id && /^\w+$/.test(id)) return `https://${url.hostname}/viewjob?jk=${id}`;
  }
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_.*|gclid|fbclid|msclkid|mc_[ce]id|trk|trackingId|refId)$/i.test(key)) url.searchParams.delete(key);
  }
  url.hash = "";
  return url.href;
}

/** HTML to text. DOMParser documents are inert: no script runs, nothing loads. */
export function htmlToText(html) {
  let source = String(html ?? "");
  // Some sites escape the HTML twice inside JSON-LD.
  if (!/<[a-z]/i.test(source) && /&lt;[a-z/]/i.test(source)) {
    source = new DOMParser().parseFromString(source, "text/html").documentElement.textContent;
  }
  const spaced = source.replace(/<(?:br|\/p|\/li|\/div|\/h[1-6]|\/ul|\/ol|\/tr)\b[^>]*>/gi, "$&\n").replace(/<li\b[^>]*>/gi, "$&- ");
  const doc = new DOMParser().parseFromString(spaced, "text/html");
  doc.querySelectorAll("script, style, template").forEach((node) => node.remove());
  return cleanBlock(doc.body.textContent);
}

function* walk(node, depth = 0) {
  if (!node || typeof node !== "object" || depth > 6) return;
  if (Array.isArray(node)) {
    for (const item of node) yield* walk(item, depth + 1);
    return;
  }
  if ([node["@type"]].flat().includes("JobPosting")) yield node;
  for (const key of ["@graph", "mainEntity", "itemListElement", "item"]) yield* walk(node[key], depth + 1);
}

function parseJsonLd(blocks) {
  const postings = [];
  for (const block of blocks ?? []) {
    let data = null;
    try {
      data = JSON.parse(block);
    } catch {
      try {
        // Raw line breaks inside strings are invalid JSON but common in the wild.
        data = JSON.parse(block.replace(/[\u0000-\u001f]+/g, " "));
      } catch {
        continue; // Unreadable block: the other sources still apply.
      }
    }
    postings.push(...walk(data));
  }
  return postings;
}

const nameOf = (value) => clean(typeof value === "string" ? value : value?.name, 120);

function locationOf(posting) {
  const places = [posting.jobLocation].flat().filter(Boolean).map((place) => {
    if (typeof place === "string") return clean(place, 80);
    const address = place.address ?? place;
    if (typeof address === "string") return clean(address, 80);
    return clean([address.addressLocality].flat()[0], 80) || nameOf(address.addressRegion);
  });
  const names = [...new Set(places.filter(Boolean))].slice(0, 3);
  if ([posting.jobLocationType].flat().includes("TELECOMMUTE")) names.push("télétravail");
  return names.join(", ");
}

const UNITS = { HOUR: "heure", DAY: "jour", WEEK: "semaine", MONTH: "mois", YEAR: "an" };

function salaryOf(posting) {
  const salary = [posting.baseSalary].flat()[0];
  if (!salary) return "";
  if (typeof salary !== "object") return clean(salary, 80);
  const value = salary.value && typeof salary.value === "object" ? salary.value : salary;
  const range = [value.minValue, value.maxValue].map(Number).filter((amount) => amount > 0);
  const amounts = range.length ? range : [Number(value.value)].filter((amount) => amount > 0);
  if (!amounts.length) return "";
  const currency = /^[A-Z]{3}$/.test(salary.currency) ? salary.currency : "EUR";
  const format = new Intl.NumberFormat("fr-FR", { style: "currency", currency, maximumFractionDigits: 2, minimumFractionDigits: 0 });
  const unit = UNITS[String(value.unitText ?? "").toUpperCase()];
  return [...new Set(amounts)].map((amount) => format.format(amount)).join(" à ") + (unit ? ` par ${unit}` : "");
}

const CONTRACTS = [
  ["Alternance", /\b(?:alternance|alternant\w*|apprentissage|apprentie?|cont(?:rat|\.) pro(?:fessionnalisation)?|apprenticeship)\b/],
  ["Stage", /\b(?:stage|stagiaire|internship|intern)\b/],
  ["Intérim", /\b(?:interim|interimaire|mission temporaire)\b/],
  ["Freelance", /\b(?:freelance|independant)\b/],
  ["CDD", /\bcdd\b/],
  ["CDI", /\bcdi\b/],
];

/** The title is the most reliable place, then the structured type, then the text. */
export function contractOf(title, employmentType, text) {
  const find = (value) => CONTRACTS.find(([, pattern]) => pattern.test(fold(value)))?.[0];
  const types = [employmentType].flat().filter(Boolean).join(" ").replace(/_/g, " ");
  return find(title) ?? find(types) ?? find(String(text).slice(0, 3000)) ?? "";
}

/** "Analyste SOC - Acme | LinkedIn" and similar tab titles. */
function fromPageTitle(raw) {
  const parts = clean(raw.pageTitle, 300).replace(/^\(\d+\+?\) /, "").split(/ [|–—-] /).map((part) => part.trim()).filter(Boolean);
  const site = fold(sourceOf(raw.host));
  // "Offre d'emploi <title> - 75 - Paris - 0050636": no company in there.
  if (/^offre d'emploi /.test(fold(parts[0] ?? ""))) return { title: parts[0].slice(15), company: "" };
  const kept = parts.filter((part) => fold(part) !== site && !/^(linkedin|indeed(\.com|\.fr)?|hellowork|apec)$/i.test(part));
  return { title: kept[0] ?? "", company: kept[1] ?? "" };
}

const JOB_WORDS = [
  /\b(?:postuler|candidater|apply now|deposer ma candidature)\b/,
  /\b(?:missions?|responsabilites|responsibilities)\b/,
  /\b(?:profil recherche|votre profil|competences|requirements|qualifications)\b/,
  /\b(?:cdi|cdd|alternance|stage|apprentissage|full[- ]time)\b/,
];

/**
 * @returns {{offer: object, text: string, isOffer: boolean, method: string}}
 * method tells how reliable the capture is: structured, site or guess.
 */
export function extractOffer(raw) {
  const site = raw.site ?? {};
  const heading = clean(site.title || raw.heading, 200);
  // Single page apps may keep the data of the previous offer, and lists hold
  // several. Take the posting that matches the visible heading.
  const postings = parseJsonLd(raw.jsonLd);
  const best = postings
    .map((posting) => ({ posting, score: heading ? similarity(clean(posting.title ?? posting.name, 200), heading) : 0 }))
    .sort((a, b) => b.score - a.score)[0];
  const trusted = best && (!heading || best.score >= 0.3 || (postings.length === 1 && !site.title));
  const posting = trusted ? best.posting : null;

  const structured = posting ? htmlToText(posting.description) : "";
  const selection = cleanBlock(raw.selection);
  const page = cleanBlock(site.text || raw.text);
  const text = selection.length > 200 ? selection : structured.length > 200 ? structured : page;

  const tab = fromPageTitle(raw);
  const known = SOURCES.some(([pattern]) => pattern.test(raw.host));
  const title = clean(posting?.title ?? posting?.name, 200) || heading || clean(raw.ogTitle, 200) || tab.title;
  const company = nameOf(posting?.hiringOrganization) || clean(site.company, 120).replace(/^enseigne non disponible$/i, "") || (known ? tab.company : clean(raw.ogSite, 120));

  const folded = fold(page.slice(0, 20_000));
  const hints = JOB_WORDS.filter((pattern) => pattern.test(folded)).length;
  const method = posting ? "structured" : site.title ? "site" : "guess";
  return {
    offer: {
      title,
      company,
      location: posting ? locationOf(posting) : clean(site.location, 120),
      contract: contractOf(title, posting?.employmentType ?? site.contract, text),
      salary: (posting && salaryOf(posting)) || clean(site.salary, 120).replace(/^salaire ?/i, ""),
      url: canonicalUrl(raw.url),
      source: sourceOf(raw.host),
      deadline: posting ? parseDate(posting.validThrough) : null,
    },
    text,
    isOffer: method !== "guess" || hints >= 3,
    method,
  };
}

/** An offer already saved: same link, or same company with a very close title. */
export function findDuplicate(offer, apps) {
  const url = canonicalUrl(offer.url);
  const exact = url && apps.find((app) => app.url && canonicalUrl(app.url) === url);
  if (exact) return { app: exact, exact: true };
  const key = companyKey(offer.company);
  const close = key && apps.find((app) => companyKey(app.company) === key && similarity(app.title, offer.title) >= 0.6);
  return close ? { app: close, exact: false } : null;
}
