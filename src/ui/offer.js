// Blocks shown both in the popup and in the dashboard.

import { compareSkills } from "../lib/skills.js";
import { h, icon } from "./dom.js";

const TITLES = {
  high: "Plusieurs signes d’arnaque",
  watch: "Points à vérifier",
};

/** In the popup, space is short: only the first sign is unfolded. */
function signalItem(signal, first, compact) {
  const detail = [h("p", null, signal.why), h("q", null, signal.excerpt)];
  return h("li", null, compact ? h("details", { open: first }, h("summary", null, signal.label), detail) : [h("strong", null, signal.label), detail]);
}

export function scamBlock(scam, { compact = false } = {}) {
  if (!scam.signals.length && !scam.school) return null;
  return h("div", { class: "stack-8" },
    scam.signals.length > 0 &&
      h("section", { class: `notice ${scam.level}` },
        h("h3", null, icon("alert"), TITLES[scam.level] ?? "À noter"),
        h("ul", { class: "signals" }, scam.signals.map((signal, index) => signalItem(signal, index === 0, compact)))),
    scam.school &&
      h("section", { class: "notice" },
        h("h3", null, icon("school"), "Offre peut-être publiée par une école"),
        h("p", null, "Demande le nom de l’entreprise qui recrute avant de donner ton CV."),
        h("q", null, scam.school)));
}

export function skillsBlock(skills, profile) {
  if (!skills.length) return null;
  const { matched, missing, profileEmpty } = compareSkills(skills, profile);
  if (profileEmpty) {
    return h("div", { class: "stack-8" }, h("p", { class: "tags" }, skills.map((skill) => h("span", { class: "tag" }, skill))),
      h("p", { class: "muted small" }, "Ajoute tes compétences dans les réglages pour voir ce qui correspond."));
  }
  return h("div", { class: "stack-8" },
    h("p", { class: "small" }, `${matched.length} sur ${skills.length} dans ton profil`),
    h("p", { class: "tags" },
      matched.map((skill) => h("span", { class: "tag have" }, icon("check"), skill)),
      missing.map((skill) => h("span", { class: "tag" }, skill))));
}
