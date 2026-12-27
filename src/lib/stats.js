// Statistics that stay honest on small samples.
//
// "What share of my applications got an answer?" is a trap: an application sent
// yesterday has no answer yet, but it is not a failure. In statistics it is a
// right-censored observation, and the Kaplan-Meier estimator is made for it.

import { daysBetween } from "./dates.js";
import { derive } from "./model.js";
import { companyKey } from "./text.js";

/** Under these counts the curve would be noise, so the UI shows a message instead. */
export const MIN_APPLICATIONS = 8;
export const MIN_ANSWERS = 3;

/**
 * One observation per application sent.
 * answered: days until the first answer. Otherwise: days of silence so far.
 */
export function observations(apps, settings, now = Date.now()) {
  const result = [];
  for (const app of apps) {
    const state = derive(app, settings, now);
    if (state.appliedAt === null) continue;
    let end = state.respondedAt ?? now;
    // After giving up, a later silence teaches nothing.
    if (state.respondedAt === null && state.status === "withdrawn") {
      end = app.events.filter((event) => event.type === "withdrawn").at(-1)?.at ?? now;
    }
    result.push({ days: Math.max(0, daysBetween(state.appliedAt, end)), answered: state.respondedAt !== null, app, state });
  }
  return result;
}

/**
 * Kaplan-Meier estimate of S(t), the probability of still having no answer
 * after t days, with a 95 % interval (Greenwood variance, log-log transform,
 * which keeps the bounds between 0 and 1).
 */
export function kaplanMeier(data) {
  const horizon = data.reduce((max, item) => Math.max(max, item.days), 0);
  const steps = [{ t: 0, s: 1, low: 1, high: 1, atRisk: data.length }];
  const times = [...new Set(data.filter((item) => item.answered).map((item) => item.days))].sort((a, b) => a - b);
  let s = 1;
  let greenwood = 0;
  for (const t of times) {
    const atRisk = data.filter((item) => item.days >= t).length;
    const events = data.filter((item) => item.answered && item.days === t).length;
    s *= 1 - events / atRisk;
    let low = 0;
    let high = steps.at(-1).high;
    if (s > 0) {
      greenwood += events / (atRisk * (atRisk - events));
      const spread = (1.96 * Math.sqrt(greenwood)) / Math.abs(Math.log(s));
      low = s ** Math.exp(spread);
      high = s ** Math.exp(-spread);
    }
    steps.push({ t, s, low, high, atRisk });
  }
  return { steps, horizon, total: data.length, answers: data.filter((item) => item.answered).length };
}

export function silenceAt(curve, t) {
  let value = 1;
  for (const step of curve.steps) {
    if (step.t > t) break;
    value = step.s;
  }
  return value;
}

/** Days after which half of the applications have an answer, or null. */
export function medianDelay(curve) {
  return curve.steps.find((step) => step.s <= 0.5)?.t ?? null;
}

/**
 * P(answer in the next `within` days | silent for `waited` days).
 * Null when the history is too small or does not reach that far.
 */
export function chanceOfAnswer(curve, waited, within = 14) {
  if (curve.total < MIN_APPLICATIONS || curve.answers < MIN_ANSWERS) return null;
  if (waited + within > curve.horizon) return null;
  const now = silenceAt(curve, waited);
  return now > 0 ? 1 - silenceAt(curve, waited + within) / now : null;
}

/** Wilson score interval: usable even with 0 success or a handful of trials. */
export function wilson(successes, trials, z = 1.96) {
  if (!trials) return { rate: 0, low: 0, high: 1 };
  const rate = successes / trials;
  const denominator = 1 + (z * z) / trials;
  const centre = (rate + (z * z) / (2 * trials)) / denominator;
  const margin = (z * Math.sqrt((rate * (1 - rate)) / trials + (z * z) / (4 * trials * trials))) / denominator;
  return { rate, low: Math.max(0, centre - margin), high: Math.min(1, centre + margin) };
}

function group(data, keyOf, labelOf) {
  const groups = new Map();
  for (const item of data) {
    const key = keyOf(item.app);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, { label: labelOf(item.app), sent: 0, answers: 0, longest: 0 });
    const entry = groups.get(key);
    entry.sent++;
    if (item.answered) entry.answers++;
    else entry.longest = Math.max(entry.longest, item.days);
  }
  return [...groups.values()];
}

export function bySource(data) {
  return group(data, (app) => app.source || "Autre", (app) => app.source || "Autre")
    .map((entry) => ({ ...entry, ...wilson(entry.answers, entry.sent) }))
    // Ranking on the lower bound stops "1 answer out of 1" from coming first.
    .sort((a, b) => b.low - a.low || b.sent - a.sent);
}

/** Companies that never answered and have been silent for `after` days or more. */
export function ghosts(data, after = 21) {
  return group(data, (app) => companyKey(app.company), (app) => app.company)
    .filter((entry) => entry.answers === 0 && entry.longest >= after)
    .sort((a, b) => b.sent - a.sent || b.longest - a.longest);
}

/** History with one company, shown before applying there again. */
export function companyHistory(data, company) {
  const key = companyKey(company);
  if (!key) return null;
  return group(data.filter((item) => companyKey(item.app.company) === key), () => key, (app) => app.company)[0] ?? null;
}
