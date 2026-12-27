// Small text helpers shared by the extractor, the scam rules and the search.

/**
 * Lower case without accents. The input is composed first (NFC), so for
 * ordinary French text the result has the same length as the NFC input and a
 * match index can be used to cut an excerpt out of the original.
 */
export function fold(text) {
  return String(text ?? "")
    .normalize("NFC")
    .replace(/[\u00c0-\u024f]/g, (char) => char.normalize("NFD")[0])
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u00a0\u202f]/g, " ")
    .toLowerCase();
}

export function clean(text, max = 300) {
  return String(text ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

/** Keeps paragraphs, drops runs of blank lines and trailing spaces. */
export function cleanBlock(text, max = 60_000) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

const STOP = new Set(["de", "du", "des", "la", "le", "les", "en", "et", "un", "une", "pour", "au", "aux", "a", "h", "f", "x", "hf", "fh", "the", "of", "and", "in"]);

export function tokens(text) {
  return new Set(fold(text).split(/[^a-z0-9+#]+/).filter((word) => word && !STOP.has(word)));
}

/** Jaccard index of two token sets, from 0 (nothing shared) to 1 (identical). */
export function similarity(a, b) {
  const left = tokens(a);
  const right = tokens(b);
  if (!left.size || !right.size) return 0;
  let shared = 0;
  for (const word of left) if (right.has(word)) shared++;
  return shared / (left.size + right.size - shared);
}

/** "ACME France SAS" and "Acme" are the same company. */
export function companyKey(name) {
  const words = fold(name).split(/[^a-z0-9]+/).filter(Boolean);
  const kept = words.filter((word) => !/^(sas|sasu|sa|sarl|eurl|sci|scop|gmbh|ltd|inc|llc|group|groupe|france)$/.test(word));
  return (kept.length ? kept : words).join(" ");
}

/** Only http and https links are ever stored or opened. */
export function safeUrl(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
  } catch {
    return "";
  }
}

export function isEmail(value) {
  return /^[^\s@<>"',;:?&]+@[^\s@<>"',;:?&]+\.[a-z]{2,}$/i.test(String(value ?? ""));
}
