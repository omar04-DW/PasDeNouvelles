// The domain model. An application stores facts (events) and nothing derived:
// status, waiting time and next follow-up are recomputed from the event log.
// Undo is therefore just "remove the last event", and changing the follow-up
// policy in the settings instantly applies to every past application.

import { addBusinessDays, daysBetween, startOfDay } from "./dates.js";
import { clean, cleanBlock, isEmail, safeUrl } from "./text.js";

/**
 * @typedef {{type: string, at: number, until?: number}} AppEvent
 * @typedef {{
 *   id: string, title: string, company: string, location: string,
 *   contract: string, salary: string, url: string, source: string,
 *   contactName: string, contactEmail: string, notes: string,
 *   deadline: number|null, createdAt: number, demo: boolean,
 *   scam: {score: number, level: string, signals: object[], school: string},
 *   skills: string[], events: AppEvent[]
 * }} Application
 */

export const STATUS = {
  saved: "À envoyer",
  applied: "Envoyée",
  interview: "Entretien",
  offer: "Proposition",
  rejected: "Refusée",
  ghosted: "Sans nouvelles",
  withdrawn: "Abandonnée",
};

export const EVENT = {
  saved: "Offre enregistrée",
  applied: "Candidature envoyée",
  followup: "Relance envoyée",
  reply: "Réponse reçue",
  interview: "Entretien obtenu",
  offer: "Proposition reçue",
  rejected: "Refus reçu",
  ghosted: "Classée sans nouvelles",
  withdrawn: "Candidature abandonnée",
  snoozed: "Relance reportée",
};

export const DEFAULT_SETTINGS = {
  firstName: "",
  lastName: "",
  phone: "",
  skills: "",
  first: 7, // business days before the first follow-up
  second: 7, // business days between two follow-ups
  max: 2, // follow-ups before suggesting to close
  close: 10, // business days of silence after the last follow-up
  interview: 5, // business days after an interview
  notify: true,
  hour: 9,
};

const LIMITS = { first: [1, 60], second: [1, 60], max: [0, 5], close: [1, 90], interview: [1, 60], hour: [0, 23] };

export function sanitizeSettings(raw) {
  const settings = { ...DEFAULT_SETTINGS };
  const input = raw && typeof raw === "object" ? raw : {};
  for (const [key, [min, max]] of Object.entries(LIMITS)) {
    const value = input[key];
    if (value === "" || value === null || value === undefined) continue;
    const number = Math.round(Number(value));
    if (Number.isFinite(number)) settings[key] = Math.min(max, Math.max(min, number));
  }
  for (const key of ["firstName", "lastName", "phone"]) settings[key] = clean(input[key], 80);
  settings.skills = cleanBlock(input.skills, 20_000);
  if (typeof input.notify === "boolean") settings.notify = input.notify;
  return settings;
}

const isTime = (value) => typeof value === "number" && Number.isFinite(value) && value > 0 && value < 8.64e15;

/**
 * Builds a valid application from anything: a capture, a form, or an untrusted
 * backup file. Unknown keys are dropped, so nothing unexpected reaches the UI.
 * @returns {Application}
 */
export function createApp(raw = {}, now = Date.now()) {
  const events = (Array.isArray(raw.events) ? raw.events : [])
    .filter((event) => event && Object.hasOwn(EVENT, event.type) && isTime(event.at))
    .slice(0, 500)
    .map(({ type, at, until }) => (type === "snoozed" && isTime(until) ? { type, at, until } : { type, at }));
  const createdAt = isTime(raw.createdAt) ? raw.createdAt : now;
  if (!events.length) events.push({ type: "saved", at: createdAt });
  const scam = raw.scam && typeof raw.scam === "object" ? raw.scam : {};
  return {
    // The type check matters: test(undefined) would match the word "undefined".
    id: typeof raw.id === "string" && /^[\w-]{8,64}$/.test(raw.id) ? raw.id : crypto.randomUUID(),
    title: clean(raw.title, 200) || "Poste sans titre",
    company: clean(raw.company, 120),
    location: clean(raw.location, 120),
    contract: clean(raw.contract, 60),
    salary: clean(raw.salary, 120),
    url: safeUrl(raw.url),
    source: clean(raw.source, 60),
    contactName: clean(raw.contactName, 100),
    contactEmail: isEmail(raw.contactEmail) ? String(raw.contactEmail) : "",
    notes: cleanBlock(raw.notes, 10_000),
    deadline: isTime(raw.deadline) ? raw.deadline : null,
    createdAt,
    demo: raw.demo === true,
    scam: {
      score: Math.min(1, Math.max(0, Number(scam.score) || 0)),
      level: ["clear", "watch", "high"].includes(scam.level) ? scam.level : "clear",
      signals: (Array.isArray(scam.signals) ? scam.signals : []).slice(0, 20).map((signal) => ({
        id: clean(signal?.id, 40),
        label: clean(signal?.label, 120),
        why: clean(signal?.why, 300),
        excerpt: clean(signal?.excerpt, 200),
      })),
      school: clean(scam.school, 200),
    },
    skills: (Array.isArray(raw.skills) ? raw.skills : []).slice(0, 60).map((skill) => clean(skill, 40)).filter(Boolean),
    events,
  };
}

const INBOUND = new Set(["reply", "interview", "offer", "rejected"]);

/** Events in chronological order. The sort is stable, so same-day events keep their order. */
export function timeline(app) {
  return [...app.events].sort((a, b) => startOfDay(a.at) - startOfDay(b.at));
}

/**
 * Replays the event log.
 * `next.kind` is first, second, interview or close (suggest giving up).
 */
export function derive(app, settings = DEFAULT_SETTINGS, now = Date.now()) {
  const state = { status: "saved", appliedAt: null, respondedAt: null, followUps: 0, waitingSince: null, waitingDays: 0, next: null, due: false };
  let snooze = 0;
  for (const event of timeline(app)) {
    const { type, at } = event;
    if (type === "snoozed") {
      snooze = event.until ?? 0;
      continue;
    }
    // The first event only says when the offer entered the tracker. The user may
    // log an application sent before that day, so it must not reset anything.
    if (type === "saved" && event === app.events[0]) continue;
    snooze = 0;
    if (type === "saved") {
      Object.assign(state, { status: "saved", appliedAt: null, respondedAt: null, followUps: 0, waitingSince: null });
      continue;
    }
    if (type === "withdrawn" || type === "ghosted") {
      state.status = type;
      continue;
    }
    // Any contact proves that an application was sent, even if it was never logged.
    state.appliedAt ??= at;
    state.waitingSince = at;
    if (type === "followup") state.followUps++;
    if (INBOUND.has(type)) state.respondedAt ??= at;
    if (type === "interview" || type === "offer" || type === "rejected") state.status = type;
    else if (type === "applied" || state.status === "ghosted" || state.status === "saved") state.status = "applied";
  }

  if (state.status === "applied" || state.status === "interview") {
    state.waitingDays = Math.max(0, daysBetween(state.waitingSince, now));
    let kind = "interview";
    let delay = settings.interview;
    if (state.status === "applied") {
      kind = state.followUps >= settings.max ? "close" : state.followUps === 0 ? "first" : "second";
      delay = settings[kind];
    }
    const at = Math.max(addBusinessDays(state.waitingSince, delay), snooze);
    state.next = { kind, at };
    state.due = startOfDay(at) <= startOfDay(now);
  }
  return state;
}

/** Applications with their derived state, due ones first, longest wait first. */
export function agenda(apps, settings, now = Date.now()) {
  const waiting = apps
    .map((app) => ({ app, state: derive(app, settings, now) }))
    .filter(({ state }) => state.next)
    // Same day: the longest silence first, then by name, so the order never jumps.
    .sort((a, b) => a.state.next.at - b.state.next.at || b.state.waitingDays - a.state.waitingDays || a.app.title.localeCompare(b.app.title, "fr"));
  return { due: waiting.filter(({ state }) => state.due), upcoming: waiting.filter(({ state }) => !state.due) };
}
