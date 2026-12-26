"use client";
// Talks to the Android app around this page (android/). In a browser there is no such app, and nothing here runs.
import { useSyncExternalStore } from "react";
import { LOOK_BACK, callId, missingRecordings, planCalls, strangers, type Call, type Recording, type Stranger } from "./calls.ts";
import { newId } from "./deck.ts";
import { planImport, type Draft } from "./files.ts";
import { contactsNow, deckNow, put, readPref, update, writePref } from "./store.ts";

// The last three came later, so an app installed before them does not have them.
type Bridge = { allow(): void; pickFolder(): void; listen(language: string): void; part(text: string, first: boolean): boolean; save(name: string): void; version?(): string; checkUpdate?(): void; installUpdate?(): void };
type Status = { contacts: boolean; calls: boolean; folder: string };
export const bridge = () => (typeof window === "undefined" ? undefined : (window as Window & { DeckPhone?: Bridge }).DeckPhone);
export const inPhoneApp = () => !!bridge();

type State = { status: Status | null; busy: boolean; problem: string; doneAt: number; strangers: Stranger[]; found: number };
let state: State = { status: null, busy: false, problem: "", doneAt: 0, strangers: [], found: 0 };
const START = state, listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const usePhone = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state, () => START);

const read = async <T,>(what: string): Promise<T> => { const r = await fetch(`/__phone/${what}`); if (!r.ok) throw new Error(`The phone answered ${r.status} for ${what}`); return r.json() as Promise<T>; };
/** Resolves when the app reports back, for example after a permission question. */
const answer = (kind: string) => new Promise<string>((resolve) => { const on = (e: Event) => { const d = (e as CustomEvent<{ kind: string; value: string }>).detail; if (d.kind === kind) { window.removeEventListener("deckphone", on); resolve(d.value); } }; window.addEventListener("deckphone", on); });

export async function connectPhone() { const done = answer("allow"); bridge()!.allow(); await done; await syncPhone(); }
export async function choosePhoneFolder() { const done = answer("folder"); bridge()!.pickFolder(); await done; await syncPhone(); }

/** Small enough for the app to hold in memory at once. */
const PIECE = 4_000_000;
export async function saveOnPhone(name: string, parts: Iterable<string> | AsyncIterable<string>): Promise<boolean> {
  let first = true;
  for await (const p of parts) for (let at = 0; at < p.length;) {
    let to = Math.min(at + PIECE, p.length);
    // An emoji is two halves. A cut between them would destroy it.
    if (to < p.length && /[\uD800-\uDBFF]/.test(p[to - 1]!)) to--;
    if (!bridge()!.part(p.slice(at, to), first)) return false;
    first = false; at = to;
  }
  const done = answer("save");
  bridge()!.save(name);
  return (await done) === "saved";
}

/** A file that another app shared with Whisdeck, once. null when there is none. Files that are too large or not text come without text. */
export const takeShared = () => read<{ name: string; text: string | null } | null>("shared");
export function onShared(l: () => void): () => void {
  const on = (e: Event) => { if ((e as CustomEvent<{ kind: string }>).detail.kind === "shared") l(); };
  window.addEventListener("deckphone", on);
  return () => window.removeEventListener("deckphone", on);
}

const DAY = 86_400_000;
/** A file changed this recently may still be growing. It is taken at the next check. */
const STILL_WRITING = 30_000;
const mark = (d: Draft) => { let h = 5381; for (const ch of JSON.stringify(d)) h = (h * 33 + ch.codePointAt(0)!) >>> 0; return h.toString(36); };

/** Entries already read once are left out, so someone deleted from the deck does not come back at the next sync. */
async function takeContacts() {
  const all = await read<Draft[]>("contacts"), seen = new Set((readPref("phone-seen") ?? "").split(" "));
  const plan = planImport(contactsNow(), all.filter((d) => !seen.has(mark(d))));
  if (!(await put([...plan.added, ...plan.updated]))) throw new Error("The contacts could not be stored");
  writePref("phone-seen", all.map(mark).join(" "));
}

async function takeCalls(folder: boolean) {
  const calls = await read<Call[]>("calls"), since = Number(readPref("calls-since")) || 0;
  const before = Number(readPref("calls-checked")) || 0, checked = Date.now();
  const known = readPref("calls-seen");
  if (!(await put(planCalls(contactsNow(), calls, since, before, Date.now(), known === null ? null : new Set(known.split(" ")))))) throw new Error("The calls could not be stored");
  writePref("calls-checked", String(checked));
  set({ strangers: strangers(contactsNow(), calls, Date.now() - 14 * DAY) });
  const latest = Math.max(since, ...calls.map((c) => c.at));
  if (latest) writePref("calls-since", String(latest));
  writePref("calls-seen", calls.filter((c) => c.at > latest - LOOK_BACK).map(callId).join(" "));
  if (!folder) return;
  // shortcut: only the last 30 days of recordings are copied, so the first run cannot fill the phone. Raise it if older ones are wanted.
  const from = Date.now() - 30 * DAY, recordings = (await read<Recording[]>("recordings")).filter((r) => r.modified > from && r.modified < Date.now() - STILL_WRITING);
  set({ found: recordings.length });
  let failed = 0;
  for (const { contactId, entryId, recording } of missingRecordings(contactsNow(), calls.filter((c) => c.at > from - DAY), recordings)) {
    const sound = await fetch(`/__phone/recording?uri=${encodeURIComponent(recording.uri)}`);
    const clip = sound.ok ? await sound.blob() : null;
    if (!clip?.size) { failed++; continue; }
    const audio = newId();
    update(contactId, (c) => ({ ...c, log: c.log.map((e) => (e.id === entryId ? { ...e, audio } : e)) }), new Map([[audio, clip]]));
  }
  if (failed) throw new Error(`${failed} recordings could not be read`);
}

export async function syncPhone(): Promise<void> {
  if (!inPhoneApp() || state.busy || deckNow().status !== "ready") return;
  set({ busy: true });
  try {
    const status = await read<Status>("status");
    set({ status });
    if (status.contacts) await takeContacts();
    if (status.calls) await takeCalls(!!status.folder);
    set({ problem: "", ...(status.contacts || status.calls ? { doneAt: Date.now() } : {}) });
  } catch (e) { console.error("Phone sync failed", e); set({ problem: "Some calls or recordings could not be read. They will be tried again next time." }); }
  finally { set({ busy: false }); }
}

/** Android's page view has no speech engine. The app opens Google's or the maker's voice box instead, one turn at a time. */
export class PhoneSpeech {
  lang = "en-IN"; continuous = false; interimResults = false; oneTurn = true;
  onresult: ((e: SpeechRecognitionEvent) => void) | null = null; onerror: ((e: SpeechRecognitionErrorEvent) => void) | null = null; onend: (() => void) | null = null;
  start() {
    void answer("speech").then((words) => {
      if (words === "!none") this.onerror?.({ error: "no-voice-app" as string } as SpeechRecognitionErrorEvent);
      else if (words) this.onresult?.({ results: [[{ transcript: words }]] } as unknown as SpeechRecognitionEvent);
      this.onend?.();
    });
    bridge()!.listen(this.lang);
  }
  stop() {} abort() {}
}

export function keepPhoneSynced(): () => void {
  if (!inPhoneApp()) return () => {};
  const back = () => { if (document.visibilityState === "visible") setTimeout(() => void syncPhone(), 1500); };
  document.addEventListener("visibilitychange", back);
  // A call can end while the app is open.
  const tick = setInterval(back, 60_000);
  back();
  return () => { document.removeEventListener("visibilitychange", back); clearInterval(tick); };
}
