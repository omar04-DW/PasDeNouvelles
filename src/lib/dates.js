// Calendar arithmetic. Everything works on local calendar days, not on raw
// 24 h blocks, so a daylight saving change never shifts a follow-up by one day.

const DAY = 86_400_000;

export function startOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function addDays(ts, count) {
  const d = new Date(ts);
  d.setDate(d.getDate() + count);
  return d.getTime();
}

/** Whole calendar days from a to b. Rounding absorbs 23 h and 25 h days. */
export function daysBetween(a, b) {
  return Math.round((startOfDay(b) - startOfDay(a)) / DAY);
}

/** Easter Sunday, Meeus/Jones/Butcher algorithm (Gregorian calendar). */
export function easter(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day).getTime();
}

const holidayCache = new Map();

/** Timestamps of the 11 public holidays observed in metropolitan France. */
export function frenchHolidays(year) {
  if (!holidayCache.has(year)) {
    const fixed = [[0, 1], [4, 1], [4, 8], [6, 14], [7, 15], [10, 1], [10, 11], [11, 25]];
    const sunday = easter(year);
    holidayCache.set(
      year,
      new Set([
        ...fixed.map(([month, day]) => new Date(year, month, day).getTime()),
        addDays(sunday, 1), // Easter Monday
        addDays(sunday, 39), // Ascension
        addDays(sunday, 50), // Whit Monday
      ]),
    );
  }
  return holidayCache.get(year);
}

export function isBusinessDay(ts) {
  const day = startOfDay(ts);
  const date = new Date(day);
  const weekday = date.getDay();
  return weekday !== 0 && weekday !== 6 && !frenchHolidays(date.getFullYear()).has(day);
}

export function addBusinessDays(ts, count) {
  let day = startOfDay(ts);
  for (let left = count; left > 0; ) {
    day = addDays(day, 1);
    if (isBusinessDay(day)) left--;
  }
  return day;
}

const pad = (n) => String(n).padStart(2, "0");

/** YYYY-MM-DD in local time, the format of <input type="date">. */
export function toISODate(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Accepts YYYY-MM-DD (with or without a time) and DD/MM/YYYY. Null when invalid. */
export function parseDate(value) {
  const text = String(value ?? "").trim();
  let parts = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|[T\s])/.exec(text)?.slice(1);
  if (!parts) {
    const french = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
    if (french) parts = [french[3], french[2], french[1]];
  }
  if (!parts) return null;
  const [year, month, day] = parts.map(Number);
  const date = new Date(year, month - 1, day);
  // new Date(2026, 1, 31) silently becomes March 3rd, so check the round trip.
  const valid = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  return valid ? date.getTime() : null;
}

const long = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const short = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" });

export const formatLong = (ts) => long.format(ts);
export const formatShort = (ts) => short.format(ts);

/** "aujourd'hui", "demain", "dans 4 jours", "il y a 2 jours". */
export function formatRelative(ts, now = Date.now()) {
  const days = daysBetween(now, ts);
  if (days === 0) return "aujourd’hui";
  if (days === 1) return "demain";
  if (days === -1) return "hier";
  return days > 0 ? `dans ${days} jours` : `il y a ${-days} jours`;
}
