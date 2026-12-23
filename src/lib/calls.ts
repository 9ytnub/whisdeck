// Turns the phone's call history and its call recordings into conversations on people's cards.
import { isUnsorted, matchKey, phoneKey, setup, toDay, type Contact, type LogEntry } from "./deck.ts";

/** One line of the phone's call history. at is when it started, in milliseconds. */
export type Call = { number: string; name: string; at: number; seconds: number; way: "in" | "out" };
/** A sound file in the phone's call recording folder. modified is normally the moment the call ended. */
export type Recording = { uri: string; name: string; modified: number; size: number };
export type Stranger = { number: string; name: string; calls: number; last: number };

const digits = (s: string) => s.replace(/\D/g, "").slice(-10);
/** The same on every device and every run, so a call is never written down twice. */
export const callId = (c: Call) => `call-${c.at}-${digits(c.number)}`;

const sayLength = (s: number) => (s < 60 ? `${s} sec` : `${Math.round(s / 60)} min`);
export function describe(c: Call): string {
  const time = new Date(c.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (c.seconds === 0) return c.way === "in" ? `Missed their call at ${time}` : `Called at ${time}, no answer`;
  return `${c.way === "in" ? "They called" : "Called"} at ${time}, ${sayLength(c.seconds)}`;
}

function byNumber(contacts: Contact[]): Map<string, Contact> {
  const map = new Map<string, Contact>();
  // Business people win when a number is on two cards.
  for (const c of [...contacts].sort((a, b) => Number(a.personal) - Number(b.personal))) for (const p of c.phones) { const k = matchKey(p); if (!map.has(k)) map.set(k, c); }
  return map;
}

/** The phone writes a call down when it ends, under the time it began. So a long call can appear after a later, shorter one. */
export const LOOK_BACK = 12 * 3_600_000;
/**
 * Calls after `since` become conversations, and all earlier ones too for someone added after the last check. Personal people are left alone.
 * seen: the calls from the time just before `since` that were already looked at. Without it, all of those count as seen.
 */
export function planCalls(contacts: Contact[], calls: Call[], since: number, checkedAt: number, now = Date.now(), seen: ReadonlySet<string> | null = null): Contact[] {
  const old = (c: Call) => c.at <= since && (!seen || c.at <= since - LOOK_BACK || seen.has(callId(c)));
  const people = byNumber(contacts), added = new Map<string, LogEntry[]>();
  for (const call of [...calls].sort((a, b) => a.at - b.at)) {
    const who = call.number ? people.get(matchKey(call.number)) : undefined;
    if (!who || who.personal || (old(call) && who.createdAt <= checkedAt) || who.log.some((e) => e.id === callId(call))) continue;
    const entry: LogEntry = { id: callId(call), date: toDay(new Date(call.at)), channel: "call", text: describe(call), ...(call.seconds === 0 ? { missed: true } : {}) };
    added.set(who.id, [...(added.get(who.id) ?? []), entry]);
  }
  return contacts.filter((c) => added.has(c.id)).map((c) => ({ ...c, log: [...c.log, ...added.get(c.id)!], updatedAt: now }));
}

/** Numbers that called or were called lately and are on nobody's card. */
export function strangers(contacts: Contact[], calls: Call[], after: number): Stranger[] {
  const people = byNumber(contacts), found = new Map<string, Stranger>();
  for (const c of calls) {
    // Short service numbers and toll-free lines are not people.
    if (c.at < after || (digits(c.number).length < 10 && !phoneKey(c.number)) || (setup.region === "IN" && /^(\+?91|0)?1[48]\d{8,}$/.test(c.number.replace(/[\s-]/g, "")))) continue;
    const k = matchKey(c.number);
    if (people.has(k)) continue;
    const s = found.get(k) ?? { number: c.number, name: c.name, calls: 0, last: 0 };
    found.set(k, { ...s, calls: s.calls + 1, last: Math.max(s.last, c.at) });
  }
  return [...found.values()].sort((a, b) => b.last - a.last);
}

const NEAR = 90_000;
/** Many dialers put the start of the call in the file name, like 20261223163005 or 2026-12-23 16-30-05. */
function timeInName(name: string): number | null {
  const m = name.match(/(20\d\d)[-_.]?([01]\d)[-_.]?([0-3]\d)[-_. ]*([0-2]\d)[-_.:]?([0-5]\d)[-_.:]?([0-5]\d)/);
  return m ? new Date(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!).getTime() : null;
}

/** How far a file is from a call, or null when it belongs to another one. */
function distance(r: Recording, c: Call): number | null {
  const number = r.name.match(/(?<!\d)(?:\+?91|0)?([6-9]\d{9})(?!\d)/)?.[1];
  if (number && number !== digits(c.number)) return null;
  const end = c.at + c.seconds * 1000, named = timeInName(r.name);
  // The history counts from the first ring or from the answer, depending on the phone.
  const off = named === null ? Math.abs(r.modified - end) : named < c.at ? c.at - named : named > end ? named - end : 0;
  return off <= NEAR ? off : null;
}

/** Which recording belongs to which call. Each is used once, closest pairs first. */
export function pairRecordings(calls: Call[], recordings: Recording[]): Map<string, Recording> {
  const pairs = calls.filter((c) => c.seconds > 0).flatMap((c) => recordings.flatMap((r) => { const off = distance(r, c); return off === null ? [] : [{ id: callId(c), r, off }]; })).sort((a, b) => a.off - b.off);
  const out = new Map<string, Recording>(), used = new Set<string>();
  for (const { id, r } of pairs) if (!out.has(id) && !used.has(r.uri)) { out.set(id, r); used.add(r.uri); }
  return out;
}

/** Calls on sorted business cards that have no recording yet. Nobody else's recordings are ever copied. */
export function missingRecordings(contacts: Contact[], calls: Call[], recordings: Recording[]) {
  const pairs = pairRecordings(calls, recordings);
  return contacts.filter((c) => !c.personal && !isUnsorted(c))
    .flatMap((c) => c.log.flatMap((e) => { const recording = e.audio ? undefined : pairs.get(e.id); return recording ? [{ contactId: c.id, entryId: e.id, recording }] : []; }));
}
