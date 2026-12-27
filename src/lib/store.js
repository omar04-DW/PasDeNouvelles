// IndexedDB storage, shared by the popup, the dashboard and the background.
// Offer texts live in their own store, so listing applications stays fast.

import { createApp, sanitizeSettings } from "./model.js";
import { cleanBlock } from "./text.js";

const NAME = "pasdenouvelles";
const VERSION = 1;

let opening = null;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("apps", { keyPath: "id" });
      request.result.createObjectStore("texts");
      request.result.createObjectStore("kv");
    };
    request.onsuccess = () => {
      const db = request.result;
      const forget = () => {
        opening = null;
      };
      db.onversionchange = () => {
        db.close();
        forget();
      };
      db.onclose = forget;
      resolve(db);
    };
    request.onerror = () => {
      opening = null;
      reject(request.error);
    };
  });
  return opening;
}

const result = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** Runs `work` in one transaction and resolves once the data is really written. */
async function transact(stores, mode, work) {
  const db = await open();
  const tx = db.transaction(stores, mode);
  const done = new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error ?? new Error("Écriture annulée"));
  });
  try {
    const value = await work(...stores.map((name) => tx.objectStore(name)));
    await done;
    return value;
  } catch (error) {
    done.catch(() => {});
    try {
      tx.abort();
    } catch {
      // Already finished.
    }
    throw error;
  }
}

const channel = new BroadcastChannel(NAME);
const listeners = new Set();
channel.onmessage = () => listeners.forEach((listener) => listener());

/** Called when another view, or this one, changes the data. */
export function onChange(listener) {
  listeners.add(listener);
}

function changed() {
  channel.postMessage("changed");
  listeners.forEach((listener) => listener());
  // Wakes the background worker so the badge is right even with every tab closed.
  (globalThis.browser ?? globalThis.chrome)?.runtime?.sendMessage?.({ type: "changed" })?.catch?.(() => {});
}

export const listApps = () => transact(["apps"], "readonly", (apps) => result(apps.getAll()));
export const getApp = (id) => transact(["apps"], "readonly", (apps) => result(apps.get(id)));
export const getText = async (id) => (await transact(["texts"], "readonly", (texts) => result(texts.get(id)))) ?? "";
export const allTexts = () =>
  transact(["texts"], "readonly", async (texts) => {
    const [keys, values] = await Promise.all([result(texts.getAllKeys()), result(texts.getAll())]);
    return Object.fromEntries(keys.map((key, index) => [key, values[index]]));
  });

export async function addApp(raw, text = "") {
  const app = createApp(raw);
  await transact(["apps", "texts"], "readwrite", (apps, texts) => {
    apps.put(app);
    if (text) texts.put(cleanBlock(text), app.id);
  });
  changed();
  return app;
}

/** Read, modify and write in one transaction: two open tabs cannot overwrite each other. */
export async function updateApp(id, change) {
  const app = await transact(["apps"], "readwrite", async (apps) => {
    const current = await result(apps.get(id));
    if (!current) return null;
    const next = createApp({ ...current, ...change(current), id });
    apps.put(next);
    return next;
  });
  if (app) changed();
  return app;
}

export const addEvent = (id, event) => updateApp(id, (app) => ({ events: [...app.events, { at: Date.now(), ...event }] }));

/** @returns the deleted data, so the caller can offer to undo. */
export async function deleteApp(id) {
  const removed = await transact(["apps", "texts"], "readwrite", async (apps, texts) => {
    const app = await result(apps.get(id));
    const text = await result(texts.get(id));
    apps.delete(id);
    texts.delete(id);
    return { app, text };
  });
  changed();
  return removed;
}

/** Adds or replaces by id, in one transaction: either everything is imported or nothing. */
export async function importAll({ apps: items, texts: bodies = {}, settings }) {
  await transact(["apps", "texts", "kv"], "readwrite", (apps, texts, kv) => {
    for (const app of items) {
      apps.put(app);
      if (bodies[app.id]) texts.put(bodies[app.id], app.id);
    }
    if (settings) kv.put(sanitizeSettings(settings), "settings");
  });
  changed();
}

async function removeWhere(test) {
  await transact(["apps", "texts"], "readwrite", async (apps, texts) => {
    for (const app of await result(apps.getAll())) {
      if (!test(app)) continue;
      apps.delete(app.id);
      texts.delete(app.id);
    }
  });
  changed();
}

export const removeDemo = () => removeWhere((app) => app.demo);
export const removeAll = () => removeWhere(() => true);

export const getSettings = async () => sanitizeSettings(await transact(["kv"], "readonly", (kv) => result(kv.get("settings"))));

/** Same rule as updateApp: two fields changed in a row must both be kept. */
export async function updateSettings(change) {
  await transact(["kv"], "readwrite", async (kv) => {
    const current = await result(kv.get("settings"));
    kv.put(sanitizeSettings({ ...sanitizeSettings(current), ...change }), "settings");
  });
  changed();
}

export const getValue = (key) => transact(["kv"], "readonly", (kv) => result(kv.get(key)));
export const setValue = (key, value) =>
  transact(["kv"], "readwrite", (kv) => {
    kv.put(value, key);
  });
