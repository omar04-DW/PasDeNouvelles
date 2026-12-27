// Background worker: badge and reminders. It sleeps most of the time and keeps
// no state in memory, because the browser may stop it at any moment.

import { toISODate } from "./lib/dates.js";
import { agenda } from "./lib/model.js";
import { getSettings, getValue, listApps, setValue } from "./lib/store.js";

const api = globalThis.browser ?? globalThis.chrome;
const ALARM = "check";
const NOTIFICATION = "due";

async function refresh({ remind = false } = {}) {
  const [apps, settings] = await Promise.all([listApps(), getSettings()]);
  const now = Date.now();
  const { due } = agenda(apps, settings, now);
  await api.action.setBadgeBackgroundColor({ color: "#f2b90c" });
  await api.action.setBadgeTextColor?.({ color: "#1c1a14" });
  await api.action.setBadgeText({ text: due.length ? String(due.length) : "" });

  if (!remind || !settings.notify || !due.length || new Date(now).getHours() < settings.hour) return;
  const today = toISODate(now);
  if ((await getValue("notified")) === today) return;
  await setValue("notified", today);
  const names = [...new Set(due.map(({ app }) => app.company || app.title))];
  await api.notifications.create(NOTIFICATION, {
    type: "basic",
    iconUrl: api.runtime.getURL("icons/128.png"),
    title: due.length === 1 ? "1 candidature à relancer" : `${due.length} candidatures à relancer`,
    message: names.slice(0, 3).join(", ") + (names.length > 3 ? ` et ${names.length - 3} de plus` : ""),
  });
}

// The alarm is created again on each start: browsers may drop alarms on update.
async function start() {
  await api.alarms.create(ALARM, { delayInMinutes: 1, periodInMinutes: 30 });
  await refresh({ remind: true });
}

api.runtime.onInstalled.addListener(start);
api.runtime.onStartup.addListener(start);
api.alarms.onAlarm.addListener(({ name }) => {
  if (name === ALARM) refresh({ remind: true });
});
api.runtime.onMessage.addListener((message) => {
  if (message?.type === "changed") refresh();
});
api.notifications.onClicked.addListener((id) => {
  if (id !== NOTIFICATION) return;
  api.notifications.clear(id);
  api.tabs.create({ url: `${api.runtime.getURL("dashboard/dashboard.html")}#relances` });
});
