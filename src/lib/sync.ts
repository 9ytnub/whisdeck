"use client";
// Keeps this device and the user's own server the same. Every device works without internet and catches up later.
import { useSyncExternalStore } from "react";
import { agreed, outgoing, outgoingSetup, receive, receiveSetup, type Row } from "./merge.ts";
import { inPhoneApp } from "./phone.ts";
import { NotConnected, call, isPaired, pair, readAddress } from "./server.ts";
import { SETUP_ID } from "./setup.ts";
import { deckNow, forgetMark, forgetServer, keepClip, onChange, put, readClip, readPref, removePref, saveAgain, snapshot, takeSetup, writePref } from "./store.ts";

/** Remembers how far this device has read. Kept with the synced copies, so both are lost or kept together. */
const CURSOR = "#cursor", CLIP = "clip:", PART = 4_000_000, BATCH = 1_000_000;

/** claude: whether the server has a working Claude key saved. */
type State = { on: boolean; claude: boolean; busy: boolean; problem: string; doneAt: number };
let state: State = { on: false, claude: false, busy: false, problem: "", doneAt: 0 };
const listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
const START = state;
export const useSync = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state, () => START);

export function claudeIs(ready: boolean) {
  if (ready !== state.claude) { writePref("claude", ready ? "yes" : ""); set({ claude: ready }); }
  // Earlier versions kept a Claude key in the browser. Once the server has one, that copy is only a risk.
  if (ready) removePref("claude-key");
}
/** The server no longer knows this device. The deck stays, and so does the address, for connecting again. */
export function lostServer() { removePref("device-token"); set({ on: false, problem: "Your server no longer accepts this device. To go on syncing, connect it again with a new code." }); }

const ok = (r: Response) => { if (!r.ok) throw new Error(`The server answered ${r.status}`); return r; };
type Answer = { taken: { id: string; rev: number }[]; rows: Row[]; cursor: number; more: boolean; latest: number; claude: boolean };
async function post(since: number, changes: unknown[]): Promise<Answer> {
  const answer = (await ok(await call("sync", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ since, changes }) })).json()) as Answer;
  claudeIs(answer.claude);
  return answer;
}

const CANNOT_SAVE = "Sync is waiting until this device can save again.";
const stored = (saved: boolean) => { if (!saved) throw new Error("This device could not save"); };

async function pull() {
  for (;;) {
    const since = (await snapshot()).synced.get(CURSOR)?.rev ?? 0;
    const { rows, cursor, more, latest } = await post(since, []);
    // The server is behind what it once told this device, so its database was put back to an older copy. Start over and compare everything.
    if (since > latest) { stored(await forgetServer(true)); continue; }
    // Read again: the user may have typed something while the server was answering.
    const { contacts, synced } = await snapshot();
    // This device no longer has the setup it agreed on, or an older version filed it as a person. Compare everything afresh.
    const was = synced.get(SETUP_ID);
    if (was && (was.body || (deckNow().setup?.updatedAt ?? 0) < (was.at ?? 0))) { stored(await forgetServer(true)); continue; }
    // The setup first: it says how phone numbers are read, and so who is the same person.
    const theirs = receiveSetup(deckNow().setup, synced, rows);
    if (theirs.take) takeSetup(theirs.take);
    const { changed, gone, marks } = receive(contacts, synced, rows);
    if (deckNow().saveFailed) stored(false);
    if (rows.length) stored(await put(changed, gone, undefined, [...marks, ...(theirs.mark ? [theirs.mark] : []), { id: CURSOR, rev: cursor, body: null }]) && !deckNow().saveFailed);
    if (!more) return;
  }
}

/** Returns true when the server had newer versions, so another round is needed. */
async function push(): Promise<boolean> {
  const { contacts, synced } = await snapshot();
  const waiting = [...outgoingSetup(deckNow().setup, synced), ...outgoing(contacts, synced)];
  let refused = false;
  while (waiting.length) {
    const batch: typeof waiting = [];
    for (let size = 0; waiting.length && (batch.length === 0 || size < BATCH);) { const next = waiting.shift()!; size += new Blob([JSON.stringify(next)]).size; batch.push(next); }
    const { taken } = await post(Number.MAX_SAFE_INTEGER, batch);
    const revs = new Map(taken.map((t) => [t.id, t.rev]));
    stored(await put([], [], undefined, batch.flatMap((b) => (revs.has(b.id) ? [agreed(b, revs.get(b.id)!)] : []))) && !deckNow().saveFailed);
    refused ||= taken.length < batch.length;
  }
  return refused;
}

/** Returns false when the server has nowhere to keep recordings. */
async function sendClips(): Promise<boolean> {
  const { contacts, synced } = await snapshot();
  const used = new Set(contacts.flatMap((c) => c.log.flatMap((e) => e.audio ?? [])));
  for (const id of used) {
    if (synced.has(CLIP + id)) continue;
    const clip = await readClip(id);
    if (!clip) continue; // recorded on another device, which sends it
    const parts = Math.max(1, Math.ceil(clip.size / PART)), type = clip.type.startsWith("audio/") ? clip.type : "audio/mpeg";
    for (let i = 0; i < parts; i++) {
      const r = await call(`clip?id=${id}&part=${i}&parts=${parts}`, { method: "PUT", headers: { "content-type": type }, body: clip.slice(i * PART, (i + 1) * PART) });
      if (r.status === 501) return false;
      ok(r);
    }
    await put([], [], undefined, [{ id: CLIP + id, rev: 1, body: null }]);
  }
  // Recordings this device sent for conversations that are now deleted.
  for (const key of synced.keys()) if (key.startsWith(CLIP) && !used.has(key.slice(CLIP.length))) { ok(await call(`clip?id=${key.slice(CLIP.length)}`, { method: "DELETE" })); await forgetMark(key); }
  return true;
}

/** The sound for a conversation: from this device, or from the server the first time it is played. */
export async function clipFor(id: string): Promise<Blob | null> {
  const here = await readClip(id);
  if (here || !state.on) return here;
  const parts: Blob[] = [];
  for (let i = 0, count = 1; i < count; i++) {
    const r = await call(`clip?id=${id}&part=${i}`);
    if (r.status === 404) return null;
    ok(r);
    count = Number(r.headers.get("x-parts")) || 1;
    parts.push(await r.blob());
  }
  const clip = new Blob(parts, { type: parts[0]!.type });
  await keepClip(id, clip);
  return clip;
}

/** Has the server write down what is said in a recording. Each time costs the owner money or computing time, so it only happens when asked. */
export async function writeDown(id: string): Promise<{ text: string } | { problem: string }> {
  try {
    const r = await call(`transcribe?id=${id}`, { method: "POST", signal: AbortSignal.timeout(300_000) });
    if (r.ok) { const { text } = (await r.json()) as { text: string }; return text ? { text } : { problem: "No words were heard in this recording." }; }
    return { problem: ({
      404: "Your server does not have this recording yet. Wait for the next sync, then try again.",
      413: "This recording is too large to write down. The limit is 25 MB.",
      429: "This device has asked very often in the last hour. Try again later.",
      501: "Your server is not set up to write down recordings. Its README says how, under Written-down calls.",
    } as Record<number, string>)[r.status] ?? "The recording could not be written down. Your server's log says why." };
  } catch (e) {
    if (e instanceof NotConnected) { lostServer(); return { problem: "Your server no longer accepts this device. Connect it again in Settings." }; }
    console.warn("The recording was not written down", e);
    return { problem: navigator.onLine ? "Your server did not answer in time. Try again in a minute." : "No internet. Connect to it, then try again." };
  }
}

/** Something changed while a sync was running, so one more is needed. */
let again = false;

export async function syncNow(): Promise<void> {
  if (!state.on || deckNow().status !== "ready") return;
  if (state.busy) { again = true; return; }
  // Without a working store, people missing from it would look deleted.
  if (deckNow().saveFailed && !(await saveAgain())) return set({ problem: CANNOT_SAVE });
  set({ busy: true }); again = false;
  let clips = true;
  try {
    // Only one window syncs at a time.
    await navigator.locks.request("network-deck-sync", async () => {
      for (let round = 0; round < 6 && (await pull(), await push()); round++) {
        // Refused again and again after reading everything: what this device remembers about the server is wrong, so compare everything afresh.
        if (round === 3) stored(await forgetServer(true));
      }
      clips = await sendClips();
    });
    set({ problem: clips ? "" : "People are up to date. Recordings stay on this device, because your server has nowhere to keep them. Its dashboard says what to do.", doneAt: Date.now() });
  } catch (e) {
    again = false;
    console.warn("Sync did not finish", e);
    if (e instanceof NotConnected) lostServer();
    else if (deckNow().saveFailed) set({ problem: CANNOT_SAVE });
    else set({ problem: navigator.onLine ? "Your server could not be reached. Your changes are safe here and will be sent later." : "No internet. Your changes are safe here and will be sent later." });
  } finally { set({ busy: false }); }
  if (again) await syncNow();
}

/* ---------- connecting ---------- */

/** Returns what went wrong, or null. */
export async function connectServer(typed: string, code: string): Promise<string | null> {
  const address = readAddress(typed);
  if (!address) return "Enter the address of your server. It starts with https://";
  // The page was locked to the earlier server when it opened (see layout.tsx), and only opening it again lifts that.
  const lock = document.querySelector<HTMLMetaElement>("meta[data-lock]")?.dataset.lock;
  if (lock && lock !== address && address !== window.location.origin) return "This device was connected to another server. Close Whisdeck, open it again, then connect to this one.";
  const done = await pair(address, code);
  if ("problem" in done) return done.problem;
  // What another server held says nothing about this one.
  if (done.newServer) await forgetServer();
  set({ on: true, problem: "" });
  void syncNow();
  return null;
}

/** The page reloads because the address it may talk to is fixed when it opens. */
export async function leaveServer() {
  await call("pair", { method: "DELETE", signal: AbortSignal.timeout(10_000) }).catch((e) => console.warn("The server was not told", e));
  set({ on: false });
  for (const key of ["server", "server-id", "device-token", "claude"]) removePref(key);
  await forgetServer();
  window.location.reload();
}

/** A connection offered by a link from the dashboard. Nothing happens until the user agrees to it. */
export type Offer = { server: string; code: string };
export function readOffer(hash: string, here: string, app: boolean): Offer | null {
  const p = new URLSearchParams(hash.replace(/^#/, "")), code = p.get("pair");
  // In a browser the link can only mean the server it was opened from.
  return code ? { code, server: app ? readAddress(p.get("server") ?? "") ?? "" : here } : null;
}
let offer: Offer | null = null;
export const useOffer = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => offer, () => null);
/** Reads the link this page was opened with, and takes the code out of the address bar and the history. */
export function takeOffer(): boolean {
  const found = readOffer(window.location.hash, window.location.origin, inPhoneApp());
  if (!found) return false;
  window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  offer = found; set({});
  return true;
}
export const dropOffer = () => { offer = null; set({}); };

/** Sync on opening, on coming back, and shortly after every change. Returns what undoes it. */
export function keepSynced(): () => void {
  const look = () => set({ on: isPaired(), claude: readPref("claude") === "yes" });
  look();
  // Connected or disconnected in another window.
  const other = (e: StorageEvent) => { if (e.key === "deck:device-token" || e.key === null) look(); };
  window.addEventListener("storage", other);
  let timer: ReturnType<typeof setTimeout> | undefined, seen = deckNow().contacts;
  const soon = (wait: number) => { clearTimeout(timer); timer = setTimeout(() => void syncNow(), wait); };
  const back = () => { if (document.visibilityState === "visible") soon(300); };
  const off = onChange(() => { const now = deckNow().contacts; if (now !== seen) { seen = now; if (state.on) soon(2500); } });
  document.addEventListener("visibilitychange", back); window.addEventListener("online", back);
  const tick = setInterval(back, 60_000);
  back();
  return () => { off(); window.removeEventListener("storage", other); clearTimeout(timer); clearInterval(tick); document.removeEventListener("visibilitychange", back); window.removeEventListener("online", back); };
}
