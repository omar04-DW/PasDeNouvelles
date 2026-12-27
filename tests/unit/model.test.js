import { addBusinessDays, daysBetween, easter, frenchHolidays, isBusinessDay, parseDate, toISODate } from "../../src/lib/dates.js";
import { agenda, createApp, DEFAULT_SETTINGS, derive, sanitizeSettings } from "../../src/lib/model.js";
import { equal, ok, test } from "./harness.js";

const day = (text) => parseDate(text);
const app = (...events) => createApp({ title: "Analyste", company: "Acme", events: events.map(([type, date, extra]) => ({ type, at: day(date), ...extra })) });

test("dates: Easter matches known years", () => {
  equal([2024, 2025, 2026, 2027, 2038].map((year) => toISODate(easter(year))), ["2024-03-31", "2025-04-20", "2026-04-05", "2027-03-28", "2038-04-25"]);
});

test("dates: 11 French holidays, including the moving ones", () => {
  const holidays = [...frenchHolidays(2027)].map(toISODate);
  equal(holidays.length, 11);
  for (const date of ["2027-03-29", "2027-05-06", "2027-05-17", "2027-07-14"]) ok(holidays.includes(date), date);
});

test("dates: business days skip week-ends and holidays", () => {
  equal(toISODate(addBusinessDays(day("2026-12-24"), 1)), "2026-12-28");
  equal(toISODate(addBusinessDays(day("2026-12-31"), 1)), "2027-01-04");
  equal(isBusinessDay(day("2027-05-06")), false);
});

test("dates: daylight saving changes do not shift the count", () => {
  equal(daysBetween(day("2027-03-27"), day("2027-03-29")), 2);
  equal(daysBetween(day("2026-10-24"), day("2026-10-26")), 2);
});

test("dates: impossible dates are refused", () => {
  equal([parseDate("2026-02-31"), parseDate("31/02/2026"), parseDate("bientôt"), parseDate(null)], [null, null, null, null]);
  equal(toISODate(parseDate("05/01/2027")), "2027-01-05");
});

test("model: a saved offer has nothing to follow up", () => {
  const state = derive(app(["saved", "2026-12-01"]), DEFAULT_SETTINGS, day("2026-12-27"));
  equal([state.status, state.next, state.due], ["saved", null, false]);
});

test("model: first follow-up after 7 business days", () => {
  const sent = app(["saved", "2026-12-01"], ["applied", "2026-12-01"]);
  const state = derive(sent, DEFAULT_SETTINGS, day("2026-12-09"));
  equal([state.next.kind, toISODate(state.next.at), state.due], ["first", "2026-12-10", false]);
  equal(derive(sent, DEFAULT_SETTINGS, day("2026-12-10")).due, true);
});

test("model: follow-ups run out, then closing is suggested", () => {
  const events = [["saved", "2026-10-01"], ["applied", "2026-10-01"], ["followup", "2026-10-12"]];
  equal(derive(app(...events), DEFAULT_SETTINGS, day("2026-10-13")).next.kind, "second");
  equal(derive(app(...events, ["followup", "2026-10-21"]), DEFAULT_SETTINGS, day("2026-12-01")).next.kind, "close");
});

test("model: an answer restarts the wait", () => {
  const state = derive(app(["saved", "2026-12-01"], ["applied", "2026-12-01"], ["reply", "2026-12-08"]), DEFAULT_SETTINGS, day("2026-12-10"));
  equal([state.waitingDays, toISODate(state.respondedAt), toISODate(state.next.at)], [2, "2026-12-08", "2026-12-17"]);
});

test("model: snoozing moves the date until the next event", () => {
  const base = [["saved", "2026-12-01"], ["applied", "2026-12-01"], ["snoozed", "2026-12-10", { until: day("2026-12-15") }]];
  equal(toISODate(derive(app(...base), DEFAULT_SETTINGS, day("2026-12-11")).next.at), "2026-12-15");
  equal(toISODate(derive(app(...base, ["followup", "2026-12-11"]), DEFAULT_SETTINGS, day("2026-12-11")).next.at), "2026-12-22");
});

test("model: an application sent before the offer was saved is kept", () => {
  equal(derive(app(["saved", "2026-12-20"], ["applied", "2026-12-10"]), DEFAULT_SETTINGS, day("2026-12-21")).status, "applied");
});

test("model: moving back to saved restarts from zero", () => {
  const state = derive(app(["saved", "2026-12-01"], ["applied", "2026-12-02"], ["saved", "2026-12-03"]), DEFAULT_SETTINGS, day("2026-12-05"));
  equal([state.status, state.appliedAt], ["saved", null]);
});

test("model: rejected and closed applications leave the agenda", () => {
  const now = day("2027-03-01");
  const start = [["saved", "2026-12-01"], ["applied", "2026-12-01"]];
  const { due, upcoming } = agenda([app(...start), app(...start, ["rejected", "2026-12-05"]), app(...start, ["ghosted", "2027-01-05"])], DEFAULT_SETTINGS, now);
  equal([due.length, upcoming.length], [1, 0]);
});

test("model: same due day, the longest silence comes first", () => {
  const settings = { ...DEFAULT_SETTINGS, first: 7 };
  const until = { until: day("2026-12-20") };
  const recent = app(["saved", "2026-12-08"], ["applied", "2026-12-08"], ["snoozed", "2026-12-10", until]);
  const old = app(["saved", "2026-12-01"], ["applied", "2026-12-01"], ["snoozed", "2026-12-10", until]);
  for (const list of [[recent, old], [old, recent]]) equal(agenda(list, settings, day("2026-12-27")).due.map((entry) => entry.app.id), [old.id, recent.id]);
});

test("model: every new application gets its own id", () => {
  const [a, b] = [createApp({ title: "A" }), createApp({ title: "B" })];
  ok(/^[0-9a-f-]{36}$/.test(a.id) && a.id !== b.id, `${a.id} ${b.id}`);
  equal(createApp(a).id, a.id);
});

test("model: hostile input is cleaned", () => {
  const bad = createApp({ id: "../x", title: "", url: "javascript:alert(1)", contactEmail: "a@b.fr?bcc=x@y.z", events: [{ type: "constructor", at: 1 }, { type: "applied", at: "hier" }], scam: { level: "<b>", signals: [null] }, extra: 1 });
  equal([bad.title, bad.url, bad.contactEmail, bad.events.length, bad.events[0].type, bad.scam.level, "extra" in bad], ["Poste sans titre", "", "", 1, "saved", "clear", false]);
  ok(/^[0-9a-f-]{36}$/.test(bad.id));
});

test("settings: numbers are clamped, empty values keep the default", () => {
  const settings = sanitizeSettings({ first: "500", second: "", max: -4, notify: "non", hour: "8" });
  equal([settings.first, settings.second, settings.max, settings.notify, settings.hour], [60, 7, 0, true, 8]);
});
