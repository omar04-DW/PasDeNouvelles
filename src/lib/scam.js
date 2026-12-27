// Explainable scam detection. No model, no server: each rule quotes the exact
// words that triggered it and says why they matter, so the user can judge.
// The result is a list of warning signs, never a proof that an offer is safe.

import { clean, fold } from "./text.js";

// Providers that are also employers count only with their customers' domain:
// orange.fr is a personal address, orange.com is a recruiter at Orange.
const FREE_MAIL = /[\w.+-]+@(?:(?:gmail|googlemail|outlook|hotmail|live|yahoo|ymail|gmx|aol|icloud|mail)\.(?:com|fr|net)|proton\.me|protonmail\.com|laposte\.net|(?:orange|wanadoo|free|sfr|bbox|neuf)\.fr)\b/;

const RULES = [
  {
    id: "voucher",
    weight: 0.85,
    label: "Paiement par coupon ou carte prépayée",
    why: "Aucun employeur ne paie ni ne se fait payer en coupons PCS, Transcash ou cartes cadeaux.",
    test: /\b(?:transcash|neosurf|paysafecard|toneo|coupons? pcs|recharges? pcs|cartes? pcs|(?:acheter|envoyer|buy|send)\b[^.\n]{0,40}(?:cartes? cadeaux?|gift cards?))\b/,
  },
  {
    id: "mule",
    weight: 0.8,
    label: "Argent ou colis qui transitent par toi",
    why: "Faire passer de l’argent ou des colis pour un inconnu peut être du blanchiment, et c’est toi qui en réponds.",
    test: /\b(?:recevoir|encaisser|transferer|receive|transfer)\b[^.\n]{0,50}\b(?:virements?|fonds|argent|cheques?|money|funds|payments?)\b[^.\n]{0,60}\b(?:votre|ton|vos|your)\b[^.\n]{0,20}\b(?:comptes?|account)\b|\b(?:recevoir|receptionner|reexpedier|receive|reship)\b[^.\n]{0,40}\b(?:colis|packages?|parcels?)\b[^.\n]{0,50}\b(?:domicile|chez (?:vous|toi)|home)\b/,
  },
  {
    id: "fee",
    weight: 0.75,
    label: "On te demande de payer",
    why: "Un employeur ne fait pas payer un candidat : ni dossier, ni matériel, ni formation obligatoire.",
    test: /\b(?:frais|caution|avance)\b[^.\n]{0,50}(?:a votre charge|a (?:regler|payer|verser|avancer)\b|\d+ ?(?:€|euros?))|\b(?:payer|regler|verser|avancer)\b[^.\n]{0,40}\b(?:frais (?:de|d')|caution|kit|votre formation|votre materiel)|\b(?:pay|send)\b[^.\n]{0,30}\b(?:registration|training|processing|application) fees?\b/,
  },
  {
    id: "bank",
    weight: 0.5,
    label: "Coordonnées bancaires demandées",
    why: "Un RIB sert à verser un salaire, donc après la signature du contrat, jamais pour postuler.",
    test: /\b(?:envoy|fourni|transmet|communiqu|joind|joign|donn|send|provide)\w*\b[^.\n]{0,70}\b(?:rib|iban|coordonnees bancaires|carte bancaire|numero de carte|bank details|card number)\b/,
  },
  {
    id: "pay",
    weight: 0.5,
    label: "Gains très élevés sans expérience",
    why: "Une somme élevée promise sans compétence demandée sert souvent d’appât.",
    test(text) {
      if (/\b(?:tjm|freelance|portage salarial)\b/.test(text)) return null;
      if (!/\b(?:sans experience|aucune experience|sans diplome|no experience|depuis (?:chez|votre) )/.test(text)) return null;
      for (const match of text.matchAll(/(\d[\d ]*\d|\d)(?:[.,]\d+)? ?(?:€|euros?)[^.\n]{0,12}?(?:par|\/|la) ?(jour|semaine)\b/g)) {
        const amount = Number(match[1].replace(/ /g, ""));
        if (amount >= (match[2] === "jour" ? 200 : 1000)) return match;
      }
      return null;
    },
  },
  {
    id: "crypto",
    weight: 0.5,
    label: "Paiement en cryptomonnaie",
    why: "Un salaire en France se verse en euros. Un paiement en crypto est presque impossible à récupérer.",
    test: /\b(?:pay\w*|remuner\w*|vers\w*|salaire|deposit|depot)\b[^.\n]{0,40}\b(?:crypto(?:monnaies?|s)?|bitcoins?|btc|usdt|ethereum)\b/,
  },
  {
    id: "messaging",
    weight: 0.4,
    label: "Recrutement par messagerie privée",
    why: "Passer tout de suite sur WhatsApp ou Telegram évite les contrôles du site d’emploi.",
    test: /\b(?:contact|ecri|envoy|postul|ajout|joign|repond|message|write|apply|text)\w*\b[^.\n]{0,60}\b(?:whatsapp|telegram|signal messenger)\b|\b(?:whatsapp|telegram)\b ?:? ?(?:\+|@|0\d)/,
  },
  {
    id: "identity",
    weight: 0.35,
    label: "Pièce d’identité demandée trop tôt",
    why: "Ces documents permettent d’usurper ton identité. Ils ne sont utiles qu’au moment de l’embauche.",
    test: /\b(?:envoy|fourni|transmet|communiqu|joind|joign|send|provide)\w*\b[^.\n]{0,70}\b(?:carte d'identite|piece d'identite|passeport|passport|carte vitale|numero de securite sociale)\b/,
  },
  {
    id: "mail",
    weight: 0.3,
    label: "Adresse e-mail personnelle",
    why: "Beaucoup d’entreprises écrivent depuis leur propre domaine. C’est fréquent chez les très petites structures, donc vérifie simplement qui écrit.",
    test: FREE_MAIL,
  },
  {
    id: "link",
    weight: 0.3,
    label: "Lien raccourci",
    why: "Un lien raccourci cache sa vraie destination.",
    test: /\b(?:bit\.ly|tinyurl\.com|cutt\.ly|is\.gd|rb\.gy|shorturl\.at|t\.ly)\/\w+/,
  },
  {
    id: "rush",
    weight: 0.2,
    label: "Embauche sans entretien ou pression",
    why: "L’urgence sert à t’empêcher de vérifier.",
    test: /\b(?:sans (?:aucun )?entretien|places? (?:tres )?limitees?|repondez vite|without (?:an )?interview)\b/,
  },
];

// "Nous ne demandons jamais de RIB" must not be flagged as asking for one.
const NEGATED = /\b(?:jamais|aucune?|never|do not|don't|won't|mefiez|attention aux|n'(?:avez|aurez) pas a|ne (?:\w+ ){1,3}(?:pas|jamais|aucune?))\b/;

function sentenceStart(text, index) {
  return Math.max(text.lastIndexOf(".", index - 1), text.lastIndexOf("\n", index - 1)) + 1;
}

function firstMatch(rule, text) {
  if (typeof rule.test === "function") return rule.test(text);
  for (const match of text.matchAll(new RegExp(rule.test, "g"))) {
    const context = text.slice(sentenceStart(text, match.index), match.index + match[0].length);
    if (rule.id === "mail" || rule.id === "link" || rule.id === "rush" || !NEGATED.test(context)) return match;
  }
  return null;
}

function excerptAt(original, index, length) {
  let start = Math.max(0, index - 30);
  let end = Math.min(original.length, index + length + 30);
  // Whole words only, without ever cutting the matched part.
  while (start > 0 && start < index && !/\s/.test(original[start - 1])) start += 1;
  while (end < original.length && end > index + length && !/\s/.test(original[end])) end -= 1;
  return `${start > 0 ? "…" : ""}${clean(original.slice(start, end), 180)}${end < original.length ? "…" : ""}`;
}

// Many "alternance" adverts are really schools looking for students. This is
// legal and not a scam, but the job may not exist yet, so it is worth knowing.
const SCHOOL = [
  /\b(?:nos|ses|leurs|une? de (?:nos|ses)) entreprises? partenaires?\b/,
  /\b(?:notre|nos) (?:ecoles?|campus|cfa|centres? de formation)\b/,
  /\b(?:integr|rejoi|inscri)\w*\b[^.\n]{0,50}\b(?:formation|ecole|campus|bachelor|mastere|bts)\b/,
  /\bformation (?:gratuite|100 ?% (?:financee|prise en charge)|financee)\b/,
  /\b(?:nous (?:vous )?accompagn\w+|accompagnement)\b[^.\n]{0,60}\b(?:recherche d'(?:entreprise|alternance)|placement)\b/,
];

function schoolSignal(original, text) {
  const hits = SCHOOL.map((pattern) => pattern.exec(text)).filter(Boolean);
  return hits.length >= 2 ? excerptAt(original, hits[0].index, hits[0][0].length) : "";
}

export function analyzeOffer(description) {
  const original = String(description ?? "").normalize("NFC");
  const text = fold(original);
  const signals = [];
  let clear = 1;
  for (const rule of RULES) {
    const match = firstMatch(rule, text);
    if (!match) continue;
    clear *= 1 - rule.weight; // noisy-OR: independent signs add up, never past 1
    signals.push({ id: rule.id, label: rule.label, why: rule.why, excerpt: excerptAt(original, match.index, match[0].length) });
  }
  const score = Math.round((1 - clear) * 100) / 100;
  return { score, level: score >= 0.7 ? "high" : score >= 0.3 ? "watch" : "clear", signals, school: schoolSignal(original, text) };
}
