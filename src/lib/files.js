// Import and export: CSV, calendar (ICS) and backups, optionally encrypted.
// Everything read here is untrusted and goes through createApp().

import { addDays, parseDate, toISODate } from "./dates.js";
import { createApp, derive, sanitizeSettings, STATUS } from "./model.js";
import { cleanBlock, fold } from "./text.js";

// ---------------------------------------------------------------- CSV

const COLUMNS = [
  ["Entreprise", (app) => app.company],
  ["Poste", (app) => app.title],
  ["Lieu", (app) => app.location],
  ["Contrat", (app) => app.contract],
  ["Statut", (app, state) => STATUS[state.status]],
  ["Date de candidature", (app, state) => (state.appliedAt ? toISODate(state.appliedAt) : "")],
  ["Date de réponse", (app, state) => (state.respondedAt ? toISODate(state.respondedAt) : "")],
  ["Relances", (app, state) => state.followUps],
  ["Source", (app) => app.source],
  ["Lien", (app) => app.url],
  ["Contact", (app) => app.contactName],
  ["E-mail", (app) => app.contactEmail],
  ["Notes", (app) => app.notes],
];

function csvCell(value) {
  let text = String(value ?? "");
  // A cell starting with = + - @ is run as a formula by Excel. An offer title
  // comes from a web page, so it must never become one (CSV injection).
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Semicolons and a byte order mark, so French Excel opens it correctly. */
export function toCsv(apps, settings, now = Date.now()) {
  const rows = apps.map((app) => {
    const state = derive(app, settings, now);
    return COLUMNS.map(([, read]) => csvCell(read(app, state))).join(";");
  });
  return `\ufeff${[COLUMNS.map(([name]) => name).join(";"), ...rows].join("\r\n")}\r\n`;
}

/** RFC 4180 parser: quotes, doubled quotes, line breaks inside cells. */
export function parseCsv(input) {
  const text = String(input).replace(/^\ufeff/, "");
  const header = text.slice(0, text.search(/[\r\n]|$/));
  const separator = [";", ",", "\t"].map((char) => [char, header.split(char).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (char === '"' && cell === "") quoted = true;
    else if (char === separator) {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell !== "" || row.length) rows.push([...row, cell]);
  return rows.filter((cells) => cells.some((value) => value.trim()));
}

const HEADERS = {
  company: /^(entreprise|societe|company|employeur|organisation)/,
  title: /^(poste|titre|intitule|offre|title|job|role|position)/,
  location: /^(lieu|ville|localisation|location|city)/,
  contract: /^(contrat|type de contrat|contract)/,
  status: /^(statut|etat|status|stage)/,
  applied: /^(date de candidature|date d'envoi|date d'envoi|envoyee? le|candidature envoyee|date$|applied|date applied)/,
  answered: /^(date de reponse|reponse le)/,
  source: /^(source|site|plateforme|canal)/,
  url: /^(lien|url|link|annonce)/,
  contactName: /^(contact|recruteur|recruiter)/,
  contactEmail: /^(e-?mail|courriel|adresse mail|mail)/,
  notes: /^(notes?|commentaires?|remarques?|comments?)/,
};

function statusOf(value) {
  const text = fold(value);
  if (/refus|reject|negati/.test(text)) return "rejected";
  if (/sans (nouvelle|reponse)|ghost/.test(text)) return "ghosted";
  if (/entretien|interview/.test(text)) return "interview";
  if (/proposition|accept|offer/.test(text)) return "offer";
  if (/abandon|withdraw|annul/.test(text)) return "withdrawn";
  if (/a (envoyer|postuler|faire)|saved|brouillon/.test(text)) return "saved";
  return text ? "applied" : null;
}

/** @returns {{apps: object[], skipped: number}} Rows without company and title are skipped. */
export function appsFromCsv(input, now = Date.now()) {
  const [header = [], ...rows] = parseCsv(input);
  const index = {};
  header.forEach((name, column) => {
    const label = fold(name).trim();
    const key = Object.keys(HEADERS).find((candidate) => index[candidate] === undefined && HEADERS[candidate].test(label));
    if (key) index[key] = column;
  });
  if (index.company === undefined && index.title === undefined) {
    throw new Error("Aucune colonne «\u00a0Entreprise\u00a0» ou «\u00a0Poste\u00a0» dans ce fichier.");
  }
  const apps = [];
  for (const row of rows.slice(0, 5000)) {
    // Undo the quote added by csvCell, so export then import changes nothing.
    const read = (key) => (row[index[key]] ?? "").trim().replace(/^'(?=[=+\-@])/, "");
    if (!read("company") && !read("title")) continue;
    const applied = parseDate(read("applied"));
    const answered = parseDate(read("answered"));
    const status = statusOf(read("status")) ?? (applied ? "applied" : "saved");
    const start = applied ?? now;
    const events = [];
    if (status !== "saved") {
      events.push({ type: "applied", at: start });
      if (status !== "applied") events.push({ type: status, at: answered ?? start });
      else if (answered) events.push({ type: "reply", at: answered });
    }
    apps.push(
      createApp({
        title: read("title"), company: read("company"), location: read("location"), contract: read("contract"),
        source: read("source"), url: read("url"), contactName: read("contactName"), contactEmail: read("contactEmail"),
        notes: read("notes"), createdAt: Math.min(start, now), events,
      }, now),
    );
  }
  return { apps, skipped: rows.length - apps.length };
}

// ---------------------------------------------------------------- Calendar

const icsText = (text) => text.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");

/** RFC 5545: lines hold at most 75 bytes, and a character is never cut in two. */
function foldLine(line) {
  const encoder = new TextEncoder();
  let result = "";
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    if (size + bytes > 73) {
      result += "\r\n ";
      size = 1;
    }
    result += char;
    size += bytes;
  }
  return result;
}

export function toIcs(entries, now = Date.now()) {
  const day = (ts) => toISODate(ts).replaceAll("-", "");
  const stamp = new Date(now).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//PasDeNouvelles//FR", "CALSCALE:GREGORIAN"];
  for (const { app, state } of entries) {
    const at = Math.max(state.next.at, now);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${app.id}@pasdenouvelles`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day(at)}`,
      `DTEND;VALUE=DATE:${day(addDays(at, 1))}`,
      `SUMMARY:${icsText(`Relancer ${app.company || app.title}`)}`,
      `DESCRIPTION:${icsText(app.title)}`,
      "TRANSP:TRANSPARENT",
      "END:VEVENT",
    );
  }
  return `${[...lines, "END:VCALENDAR"].map(foldLine).join("\r\n")}\r\n`;
}

// ---------------------------------------------------------------- Backup

const PLAIN = "pasdenouvelles-backup";
const SEALED = "pasdenouvelles-encrypted";
const ITERATIONS = 600_000; // OWASP recommendation for PBKDF2-HMAC-SHA256

const toBase64 = (bytes) => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};
const fromBase64 = (text) => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

async function deriveKey(password, salt, iterations, usage) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, material, { name: "AES-GCM", length: 256 }, false, [usage]);
}

/** @param {{apps: object[], texts: Record<string, string>, settings: object}} data */
export async function createBackup(data, password = "", now = Date.now()) {
  const plain = JSON.stringify({ format: PLAIN, version: 1, exportedAt: new Date(now).toISOString(), ...data });
  if (!password) return plain;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITERATIONS, "encrypt");
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(plain));
  return JSON.stringify({ format: SEALED, version: 1, kdf: "PBKDF2-SHA256", iterations: ITERATIONS, cipher: "AES-256-GCM", salt: toBase64(salt), iv: toBase64(iv), data: toBase64(new Uint8Array(sealed)) });
}

export class PasswordNeeded extends Error {}

export async function readBackup(input, password = "", now = Date.now()) {
  let file;
  try {
    file = JSON.parse(input);
  } catch {
    throw new Error("Ce fichier n’est pas une sauvegarde PasDeNouvelles.");
  }
  if (file?.format === SEALED) {
    if (!password) throw new PasswordNeeded("Cette sauvegarde est protégée par un mot de passe.");
    // The bounds stop a crafted file from freezing the browser.
    if (!Number.isInteger(file.iterations) || file.iterations < 100_000 || file.iterations > 5_000_000) throw new Error("Sauvegarde invalide.");
    try {
      const key = await deriveKey(password, fromBase64(file.salt), file.iterations, "decrypt");
      const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(file.iv) }, key, fromBase64(file.data));
      file = JSON.parse(new TextDecoder().decode(plain));
    } catch {
      // AES-GCM cannot tell a wrong password from a modified file.
      throw new Error("Mot de passe incorrect ou fichier modifié.");
    }
  }
  if (file?.format !== PLAIN || !Array.isArray(file.apps)) throw new Error("Ce fichier n’est pas une sauvegarde PasDeNouvelles.");
  if (file.version !== 1) throw new Error("Cette sauvegarde vient d’une version plus récente.");
  const apps = file.apps.slice(0, 20_000).map((app) => createApp(app ?? {}, now));
  const texts = {};
  for (const { id } of apps) {
    if (file.texts && Object.hasOwn(file.texts, id) && typeof file.texts[id] === "string") texts[id] = cleanBlock(file.texts[id]);
  }
  return { apps, texts, settings: sanitizeSettings(file.settings) };
}
