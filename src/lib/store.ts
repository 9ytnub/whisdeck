"use client";
import { useSyncExternalStore } from "react";
import { repoint } from "./bulk.ts";
import { applySetup, toDay, type Contact } from "./deck.ts";
import { backupParts, revive } from "./files.ts";
import { merge3, type Synced } from "./merge.ts";
import { inPhoneApp, saveOnPhone } from "./phone.ts";
import { SETUP_ID, reviveSetup, templateFor, type Setup } from "./setup.ts";

type Toast = { text: string; undo?: () => void };
type State = {
  status: "loading" | "ready" | "failed";
  contacts: Contact[];
  /** What the deck is for. Null until someone has said. */
  setup: Setup | null;
  /** Set when a change could not be written to the device. Stays up until that change is stored. */
  saveFailed: boolean;
  backedUpAt: number;
  toast: Toast | null;
};

const START: State = { status: "loading", contacts: [], setup: null, saveFailed: false, backedUpAt: 0, toast: null };
let state = START;
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };

export const onChange = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const deckNow = () => state;
export function useDeck(): State {
  return useSyncExternalStore(onChange, () => state, () => START);
}

/* ---------- IndexedDB ---------- */

let db: Promise<IDBDatabase> | null = null;
const otherTabs = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("network-deck");

function open(): Promise<IDBDatabase> {
  return (db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("network-deck", 3);
    req.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) req.result.createObjectStore("contacts", { keyPath: "id" });
      if (e.oldVersion < 2) req.result.createObjectStore("audio", { keyPath: "id" });
      if (e.oldVersion < 3) req.result.createObjectStore("synced", { keyPath: "id" });
    };
    req.onsuccess = () => {
      // Let a newer version of the app, open in another tab, upgrade the storage.
      req.result.onversionchange = () => { req.result.close(); db = null; };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  }));
}

const finished = <T,>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });
const reading = async (store: "contacts" | "audio") => (await open()).transaction(store).objectStore(store);

const readAll = async (): Promise<Contact[]> => (await finished((await reading("contacts")).getAll())).flatMap((c) => revive(c) ?? []);

type Clip = { id: string; blob: Blob };
/** People and recordings that could not be stored yet. They are still in memory, and are tried again after every write that works. */
const owed = new Set<string>(), owedClips = new Map<string, Blob>();
export const readClip = async (id: string): Promise<Blob | null> => owedClips.get(id) ?? ((await finished((await reading("audio")).get(id))) as Clip | undefined)?.blob ?? null;

/** Deleting an entry leaves its recording behind so that Undo works. The leftovers go the next time the app opens. */
async function dropUnusedClips(contacts: Contact[]) {
  const used = new Set(contacts.flatMap((c) => c.log.flatMap((e) => e.audio ?? [])));
  const store = (await open()).transaction("audio", "readwrite").objectStore("audio");
  for (const id of await finished(store.getAllKeys())) if (!used.has(String(id))) store.delete(id);
}

async function write(change: (people: IDBObjectStore, audio: IDBObjectStore, synced: IDBObjectStore) => void): Promise<boolean> {
  try {
    const tx = (await open()).transaction(["contacts", "audio", "synced"], "readwrite");
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
      change(tx.objectStore("contacts"), tx.objectStore("audio"), tx.objectStore("synced"));
    });
    otherTabs?.postMessage("changed");
    return true;
  } catch (e) {
    console.error("Could not save to this device", e);
    set({ saveFailed: true });
    return false;
  }
}

/** Tries once more to store what could not be stored. Returns whether everything is stored now. */
export async function saveAgain(): Promise<boolean> {
  const ids = [...owed], clips = [...owedClips], now = new Map(state.contacts.map((c) => [c.id, c]));
  owed.clear(); owedClips.clear();
  // Recordings go separately: when one is too large for the space left, the words still get stored.
  if (!(await write((people) => ids.forEach((id) => { const c = now.get(id); if (c) people.put(c); else people.delete(id); })))) ids.forEach((id) => owed.add(id));
  if (clips.length && !(await write((_people, audio) => clips.forEach(([id, blob]) => audio.put({ id, blob } satisfies Clip))))) clips.forEach(([id, blob]) => owedClips.set(id, blob));
  const all = owed.size + owedClips.size === 0;
  if (all) set({ saveFailed: false });
  return all;
}

/** What is stored, with this window's unstored changes on top. Read again if something changed here meanwhile. */
async function readDeck(): Promise<Contact[]> {
  for (;;) {
    const before = state.contacts, stored = await readAll();
    if (state.contacts === before) return owed.size ? [...stored.filter((c) => !owed.has(c.id)), ...before.filter((c) => owed.has(c.id))] : stored;
  }
}

/* ---------- the setup ---------- */

function storedSetup(hasPeople: boolean): Setup | null {
  const saved = readPref("setup");
  if (saved === null) {
    // People but no note about a setup: a deck from before setups existed, when every deck was a property deck.
    // An empty deck gets the note now, so that people brought into it before it is set up are not taken for that.
    const old = hasPeople ? { ...templateFor("property"), updatedAt: 1 } : null;
    writePref("setup", old ? JSON.stringify(old) : "");
    return old;
  }
  try { return reviveSetup(JSON.parse(saved)); } catch { return null; }
}

/** Keep and use a setup as it is, such as one that came from the server. */
export function takeSetup(s: Setup) {
  writePref("setup", JSON.stringify(s));
  applySetup(s);
  otherTabs?.postMessage("changed");
  // New objects, so that everything worked out from the cards is worked out again, and sync hears of it.
  set({ setup: s, contacts: state.contacts.map((c) => ({ ...c })) });
}

/** The user's change to the setup. The time only goes up, even on a device whose clock is behind, so that the change is sent. */
export const saveSetup = (s: Setup) => takeSetup({ ...s, updatedAt: Math.max(Date.now(), (state.setup?.updatedAt ?? 0) + 1) });

export async function load() {
  const first = state.status === "loading";
  try {
    const contacts = await readDeck(), mine = storedSetup(contacts.length > 0);
    applySetup(mine ?? templateFor("general"));
    set({ contacts, setup: mine, status: "ready", backedUpAt: Number(readPref("backed-up-at")) || 0 });
  } catch (e) {
    console.error("Could not open storage", e);
    set({ status: "failed" });
    return;
  }
  if (process.env.NODE_ENV === "development" && state.contacts.length === 0 && !readPref("sampled")) {
    const { samplePeople } = await import("../dev/sample.ts");
    // Checked again: in development the page starts twice.
    if (!readPref("sampled")) { writePref("sampled", "yes"); takeSetup({ ...templateFor("property"), updatedAt: 1 }); put(samplePeople(toDay(new Date()))); }
  }
  if (first) dropUnusedClips(state.contacts).catch((e) => console.error("Could not tidy old recordings", e));
}
if (otherTabs) otherTabs.onmessage = () => void load();

/* ---------- changes ---------- */

export const contactsNow = () => state.contacts;

/** Add, replace and remove people. Everything in one call is saved together or not at all. Returns whether the people are stored. */
export async function put(changed: Contact[], gone: string[] = [], clips: Map<string, Blob> = new Map(), marks: Synced[] = []): Promise<boolean> {
  if (changed.length + gone.length + marks.length + clips.size === 0) return true;
  const next = new Map(state.contacts.map((c) => [c.id, c]));
  for (const c of changed) next.set(c.id, c);
  for (const id of gone) next.delete(id);
  // Ask the browser not to clear this data when the disk gets full.
  if (state.contacts.length === 0) void navigator.storage?.persist?.();
  if (changed.length + gone.length) set({ contacts: [...next.values()] });
  const ids = [...changed.map((c) => c.id), ...gone], stored = await write((people, audio, synced) => {
    changed.forEach((c) => people.put(c));
    gone.forEach((id) => people.delete(id));
    clips.forEach((blob, id) => audio.put({ id, blob } satisfies Clip));
    marks.forEach((m) => synced.put(m));
  });
  for (const id of ids) { if (stored) owed.delete(id); else owed.add(id); }
  for (const [id, blob] of clips) { if (stored) owedClips.delete(id); else owedClips.set(id, blob); }
  if (stored ? state.saveFailed : clips.size) await saveAgain();
  return !ids.some((id) => owed.has(id));
}

/** The deck and what the server last held, read as one picture. Read again if the user changed something meanwhile. */
export async function snapshot(): Promise<{ contacts: Contact[]; synced: Map<string, Synced> }> {
  for (;;) {
    // A change that is only in memory would be missing from this picture, and sync would then undo it.
    if (owed.size) throw new Error("Some changes are not stored yet");
    const before = state.contacts, tx = (await open()).transaction(["contacts", "synced"]);
    const [people, marks] = await Promise.all([finished(tx.objectStore("contacts").getAll()), finished(tx.objectStore("synced").getAll())]);
    if (state.contacts === before) return { contacts: people.flatMap((c) => revive(c) ?? []), synced: new Map((marks as Synced[]).map((m) => [m.id, m])) };
  }
}
/** Replaces everything remembered about the server. */
/** With sameServer, the later edit of the setup still wins, as it always does after the first meeting. */
export const forgetServer = (sameServer = false) => write((_people, _audio, synced) => { synced.clear(); if (sameServer) synced.put({ id: SETUP_ID, rev: 0, body: null, at: -1 }); });
export const forgetMark = (id: string) => write((_people, _audio, synced) => { synced.delete(id); });
export const keepClip = (id: string, blob: Blob) => write((_people, audio) => { audio.put({ id, blob } satisfies Clip); });

export function update(id: string, change: (c: Contact) => Contact, clips?: Map<string, Blob>) {
  const c = state.contacts.find((x) => x.id === id);
  if (c) void put([{ ...change(c), updatedAt: Date.now() }], [], clips);
}

/** Takes one change back and keeps whatever else came to these cards since, from this device or another. */
export function takeBack(before: Contact[], after: Contact[]) {
  const now = new Map(state.contacts.map((c) => [c.id, c])), was = new Map(after.map((c) => [c.id, c]));
  void put(before.map((b) => { const c = now.get(b.id); return c ? { ...merge3(was.get(b.id) ?? b, b, c), updatedAt: Date.now() } : b; }));
}

/** Change one or several people together, with one Undo for all of them. */
export function changeMany(ids: string[], change: (c: Contact) => Contact, done: string, clips?: Map<string, Blob>) {
  const before = state.contacts.filter((c) => ids.includes(c.id)), after = before.map((c) => ({ ...change(c), updatedAt: Date.now() }));
  void put(after, [], clips);
  say(done, () => takeBack(before, after));
}

export function removeMany(ids: string[]) {
  const gone = state.contacts.filter((c) => ids.includes(c.id));
  if (!gone.length) return;
  const rest = state.contacts.filter((c) => !ids.includes(c.id)), unlinked = repoint(rest, (id) => (ids.includes(id) ? null : id)), touched = new Set(unlinked.map((c) => c.id));
  void put(unlinked, gone.map((c) => c.id));
  say(gone.length === 1 ? `${gone[0]!.name || "Contact"} deleted.` : `${gone.length} people deleted.`, () => takeBack([...gone, ...rest.filter((c) => touched.has(c.id))], unlinked));
}

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function say(text: string, undo?: () => void) {
  clearTimeout(toastTimer);
  set({ toast: { text, undo } });
  toastTimer = setTimeout(hush, undo ? 8000 : 4000);
}
export function hush() { clearTimeout(toastTimer); if (state.toast) set({ toast: null }); }

/** Which recordings this device has. */
export const clipIds = async () => new Set((await finished((await reading("audio")).getAllKeys())).map(String));

// shortcut: a browser cannot read a file back as one text beyond about 500 MB, so older recordings are left out of larger backups. Use several files if they must all be in it.
const MOST_SOUND = 350_000_000;

export async function saveBackup() {
  const clips = new Map<string, Blob>(), now = new Date(), said = new Map(state.contacts.flatMap((c) => c.log.flatMap((e) => (e.audio ? [[e.audio, e.date] as const] : []))));
  let whole = true, room = MOST_SOUND, left = 0;
  try {
    // Recordings of removed entries stay on the device until it starts again. They do not belong in a backup.
    const unstored = [...owedClips].map(([id, blob]) => ({ id, blob })), all = [...((await finished((await reading("audio")).getAll())) as Clip[]), ...unstored].filter((c) => said.has(c.id));
    for (const { id, blob } of all.sort((a, b) => (said.get(b.id) ?? "").localeCompare(said.get(a.id) ?? ""))) { if (blob.size <= room) { clips.set(id, blob); room -= blob.size; } else left++; }
  }
  catch (e) { console.error("Could not read the recordings", e); whole = false; }
  if (MOST_SOUND - room > 20_000_000) say("Making the backup. With this many recordings it takes a while.");
  const done = await download(`whisdeck-backup-${toDay(now)}.json`, backupParts(state.contacts, clips, now, state.setup), "application/json").catch((e) => { console.error("Could not make the backup", e); return false; });
  if (!done) return say("The backup was not saved.");
  if (!whole) return say("Backup downloaded without your voice recordings. They could not be read.");
  writePref("backed-up-at", String(now.getTime()));
  set({ backedUpAt: now.getTime() });
  say(left ? `Backup downloaded without the ${left} oldest recordings. One file cannot hold more.` : "Backup downloaded.");
}

/** Days of unsaved risk: null when there is nothing worth nagging about. */
export function backupAge({ contacts, backedUpAt }: State): number | "never" | null {
  if (!contacts.some((c) => c.updatedAt > backedUpAt)) return null;
  if (!backedUpAt) return contacts.length >= 5 ? "never" : null;
  const days = Math.floor((Date.now() - backedUpAt) / 86_400_000);
  return days >= 7 ? days : null;
}

/* ---------- small things ---------- */

export function readPref(key: string): string | null {
  try { return localStorage.getItem(`deck:${key}`); } catch { return null; }
}
export function writePref(key: string, value: string) {
  try { localStorage.setItem(`deck:${key}`, value); } catch { /* storage blocked: the choice lasts until reload */ }
}
export function removePref(key: string) { try { localStorage.removeItem(`deck:${key}`); } catch { /* storage blocked: nothing was kept */ } }

const onReturn = (l: () => void) => {
  window.addEventListener("focus", l);
  document.addEventListener("visibilitychange", l);
  return () => { window.removeEventListener("focus", l); document.removeEventListener("visibilitychange", l); };
};
/** Today, in the browser's timezone. Moves on when an app left open overnight is looked at again. */
export const useToday = () => useSyncExternalStore(onReturn, () => toDay(new Date()), () => "1970-01-01");

/** Resolves to false when the file was not saved. Only the Android app can tell; a browser saves by itself. */
export async function download(name: string, text: string | AsyncIterable<string>, type: string): Promise<boolean> {
  const parts = typeof text === "string" ? [text] : text;
  if (inPhoneApp()) return saveOnPhone(name, parts);
  const pieces: Blob[] = [];
  for await (const p of parts) pieces.push(new Blob([p]));
  const url = URL.createObjectURL(new Blob(pieces, { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
