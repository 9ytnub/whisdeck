import { normalizePhone } from "./phone-match-key.ts";
import { setupProblem, templateFor, type Setup } from "./setup.ts";

/** What this deck is for. Everything that names a group, role or kind of work reads it. */
export let setup: Setup = templateFor("general");
export function applySetup(s: Setup) {
  setup = s;
  // Search text holds role names and phone numbers, and both come from the setup.
  haystacks = new WeakMap();
}

/** Ids from the setup: a group, a role and a kind of work. */
export type SideId = string;
export type RoleId = string;
export type VerticalId = string;

export const CHANNELS = [
  { id: "call", label: "Call" },
  { id: "whatsapp", label: "WhatsApp" },
  { id: "meeting", label: "Met" },
  { id: "visit", label: "Visit" },
  { id: "email", label: "Email" },
  { id: "note", label: "Note" },
] as const;
export type ChannelId = (typeof CHANNELS)[number]["id"];

export const LINK_KINDS = [
  { id: "introduced_by", label: "Introduced by", reverse: "Introduced" },
  { id: "works_with", label: "Works with", reverse: "Works with" },
  { id: "family", label: "Family of", reverse: "Family of" },
] as const;
export type LinkKind = (typeof LINK_KINDS)[number]["id"];

/** A calendar day in the user's own timezone, "YYYY-MM-DD". Sorts as text. */
export type Day = string;

/** audio is the id of a recording kept in the device's audio store. transcript: what was said in it; like the sound, it stays out of search, exports and other systems. missed: a call nobody answered, so not a conversation. */
export type LogEntry = { id: string; date: Day; channel: ChannelId; text: string; audio?: string; transcript?: string; missed?: true };
export type Job = { id: string; vertical: VerticalId; title: string; year: string };
export type Link = { to: string; kind: LinkKind };

export type Contact = {
  id: string;
  name: string;
  phones: string[];
  email: string;
  company: string;
  trade: string;
  area: string;
  about: string;
  roles: RoleId[];
  verticals: VerticalId[];
  /** Free words of the user's own, cleaned by cleanTags. */
  tags: string[];
  log: LogEntry[];
  jobs: Job[];
  links: Link[];
  next: { date: Day; note: string } | null;
  /** Shown as "Not relevant": out of the network, the lists, the CRM export and Claude's sight, but kept so that syncing the phone does not add them again. */
  personal: boolean;
  createdAt: number;
  updatedAt: number;
};

export function newId(): string {
  // randomUUID is missing when the page is opened over plain http from another device.
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function newContact(fields: Partial<Contact> = {}): Contact {
  const now = Date.now();
  return {
    id: newId(), name: "", phones: [], email: "", company: "", trade: "", area: "", about: "",
    roles: [], verticals: [], tags: [], log: [], jobs: [], links: [], next: null, personal: false,
    createdAt: now, updatedAt: now, ...fields,
  };
}

/* ---------- days ---------- */

export function toDay(d: Date): Day {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fromDay(day: Day): Date {
  const [y = 0, m = 1, d = 1] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(day: Day, n: number): Day {
  const d = fromDay(day);
  d.setDate(d.getDate() + n);
  return toDay(d);
}

export function daysBetween(from: Day, to: Day): number {
  return Math.round((fromDay(to).getTime() - fromDay(from).getTime()) / 86_400_000);
}

export function sayDay(day: Day, today: Day): string {
  const n = daysBetween(today, day);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  if (n > 1 && n <= 7) return `in ${n} days`;
  if (n < 0 && n >= -30) return `${-n} days ago`;
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return fromDay(day).toLocaleDateString(undefined, { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
}

/* ---------- reading a contact ---------- */

/** One comparable form for every spelling of a number, or null when it is not a full phone number. */
export function phoneKey(raw: string): string | null {
  return normalizePhone(raw.replace(/[\u00a0\u2007\u202f]/g, " ").replace(/[\u2010-\u2015]/g, "-").replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ""), setup.region)?.digits ?? null;
}

/** For comparing two numbers. Short codes and toll-free numbers have no full form, so their digits stand in. */
export const matchKey = (raw: string): string => phoneKey(raw) ?? (raw.replace(/\D/g, "") || raw);

export function sidesOf(c: Contact): SideId[] {
  return [...new Set(c.roles.flatMap((r) => setup.roles.find((x) => x.id === r)?.group ?? []))];
}

/** Also true for someone whose roles the setup no longer lists, so that they come back to Sort. */
export const isUnsorted = (c: Contact) => !c.personal && sidesOf(c).length === 0;

/** Why the deck cannot change to this setup, in words for the user, or null. */
export function problemWith(s: Setup, contacts: Contact[]): string | null {
  const wrong = setupProblem(s);
  if (wrong) return wrong;
  const people = contacts.filter((c) => !c.personal);
  for (const [dropped, has] of [
    [setup.roles.filter((r) => !s.roles.some((x) => x.id === r.id)), (c: Contact, id: string) => c.roles.includes(id)],
    [setup.kinds.filter((k) => !s.kinds.some((x) => x.id === k.id)), (c: Contact, id: string) => c.verticals.includes(id) || c.jobs.some((j) => j.vertical === id)],
  ] as const) for (const { id, label } of dropped) {
    const n = people.filter((c) => has(c, id)).length;
    if (n) return `“${label}” cannot be removed: ${n} ${n === 1 ? "person still has" : "people still have"} it. Change them first.`;
  }
  return null;
}

/* ---------- tags ---------- */

export const cleanTags = (list: string[]): string[] => [...new Set(list.map((t) => t.trim().toLowerCase().slice(0, 40).replace(/[\ud800-\udbff]$/, "").trim()).filter(Boolean))];

/** Tags typed or filed as one text. The commas of Arabic, Chinese and Japanese count too, as does Google's ":::". */
export const splitTags = (text: string): string[] => cleanTags(text.split(/:::|[,;\u060c\u3001\uff0c]/));

/** Most used first. */
export function allTags(contacts: Contact[]): { id: string; label: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const c of contacts) for (const t of c.tags) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([id, count]) => ({ id, label: id, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

export function lastSpoke(c: Contact): Day | null {
  let last: Day | null = null;
  for (const e of c.log) if (e.channel !== "note" && !e.missed && (last === null || e.date > last)) last = e.date;
  return last;
}

export const displayName = (c: Contact) => c.name || c.phones[0] || c.email || "No name";

/** An id the list does not have, such as a role since removed, is shown in a readable form. */
export function labelOf<T extends { id: string; label: string }>(list: readonly T[], id: string): string {
  return list.find((x) => x.id === id)?.label ?? id.replace(/[-_]+/g, " ").replace(/^./, (ch) => ch.toUpperCase());
}

let haystacks = new WeakMap<Contact, string>();
function haystack(c: Contact): string {
  let h = haystacks.get(c);
  if (h === undefined) {
    h = [
      c.name, c.company, c.trade, c.area, c.about, c.email, c.next?.note ?? "",
      ...c.roles.map((r) => labelOf(setup.roles, r)), ...c.verticals.map((v) => labelOf(setup.kinds, v)), ...c.tags, ...c.jobs.map((j) => `${j.title} ${j.year} ${labelOf(setup.kinds, j.vertical)}`), ...c.log.map((e) => e.text),
      ...c.phones.map((p) => `${p.replace(/\D/g, "")} ${phoneKey(p) ?? ""}`),
    ].join(" ").toLowerCase();
    haystacks.set(c, h);
  }
  return h;
}

export function matches(c: Contact, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const digits = q.replace(/[\s()+-]/g, "");
  if (/^\d{3,}$/.test(digits)) return haystack(c).includes(digits.replace(/^0+/, ""));
  return q.split(/\s+/).every((word) => haystack(c).includes(word));
}

/** People already in the deck who share a phone number with this one. */
export function findSamePhone(contacts: Contact[], phones: string[], exceptId?: string): Contact | undefined {
  const keys = new Set(phones.map(matchKey));
  return keys.size ? contacts.find((c) => c.id !== exceptId && c.phones.some((p) => keys.has(matchKey(p)))) : undefined;
}

/* ---------- today ---------- */

export function agenda(contacts: Contact[], today: Day) {
  const planned = contacts.filter((c) => !c.personal && c.next).sort((a, b) => a.next!.date.localeCompare(b.next!.date));
  const weekOut = addDays(today, 7);
  const quiet = contacts
    .filter((c) => !c.personal && !isUnsorted(c) && !c.next)
    .map((c) => ({ c, last: lastSpoke(c) }))
    .filter(({ last }) => last === null || daysBetween(last, today) >= setup.quietAfter)
    // Longest silence first. People with nothing logged come after those with a known gap.
    .sort((a, b) => (a.last ?? "9999").localeCompare(b.last ?? "9999"))
    .map(({ c }) => c);
  return {
    due: planned.filter((c) => c.next!.date <= today),
    soon: planned.filter((c) => c.next!.date > today && c.next!.date <= weekOut),
    quiet,
  };
}

/** Add a conversation. A follow-up that has come due counts as done; one still ahead stays. */
export function logged(c: Contact, entry: Omit<LogEntry, "id">, next: Contact["next"], today: Day): Contact {
  const kept = c.next && c.next.date > today ? c.next : null;
  return { ...c, log: [...c.log, { ...entry, id: newId() }], next: next ?? (entry.channel === "note" ? c.next : kept) };
}

/* ---------- connections ---------- */

export type Neighbour = { id: string; label: string; ownerId: string; link: Link };

/** Each link is stored once, on one of the two people. This shows it from both ends. */
export function neighbourMap(contacts: Contact[]): Map<string, Neighbour[]> {
  const known = new Set(contacts.map((c) => c.id));
  const map = new Map<string, Neighbour[]>();
  const add = (at: string, n: Neighbour) => map.set(at, [...(map.get(at) ?? []), n]);
  for (const c of contacts) {
    for (const link of c.links) {
      if (!known.has(link.to)) continue;
      const kind = LINK_KINDS.find((k) => k.id === link.kind)!;
      add(c.id, { id: link.to, label: kind.label, ownerId: c.id, link });
      add(link.to, { id: c.id, label: kind.reverse, ownerId: c.id, link });
    }
  }
  return map;
}

/* ---------- sorting help ---------- */

// Chinese, Japanese and Thai write words without spaces, so there a word sits inside a run of letters.
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** A whole word, or its plural with an s. A digit may touch it, as in "2BHK". */
function hasWord(text: string, word: string): boolean {
  const w = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(UNSPACED.test(word) ? w : `(?<![\\p{L}\\p{M}])${w}s?(?![\\p{L}\\p{M}])`, "iu").test(text);
}

/** People save contacts as "Ramesh Carpenter". Read the obvious words so sorting starts half done. */
export function guess(c: Contact): { roles: RoleId[]; verticals: VerticalId[] } {
  const text = `${c.name} ${c.company} ${c.trade}`;
  const hit = (x: { words?: string[] }) => !!x.words?.some((w) => hasWord(text, w));
  return {
    roles: setup.roles.filter(hit).map((r) => r.id),
    verticals: [...new Set([...c.verticals, ...setup.kinds.filter(hit).map((k) => k.id)])],
  };
}

/* ---------- network map ---------- */

/** How far out a person sits: 0 spoke this week, 1 this month, 2 within three months, 3 longer or never. */
export function ringOf(c: Contact, today: Day): 0 | 1 | 2 | 3 {
  const last = lastSpoke(c);
  if (last === null) return 3;
  const n = daysBetween(last, today);
  return n <= 7 ? 0 : n <= 30 ? 1 : n <= 90 ? 2 : 3;
}

/** Spread n points evenly over a slice of a ring. Same input, same picture. */
export function place(n: number, r0: number, r1: number, a0: number, a1: number): { points: { x: number; y: number }[]; gap: number } {
  if (n === 0) return { points: [], gap: Infinity };
  let gap = r1 - r0;
  let lanes: { r: number; slots: number }[] = [];
  let room = 0;
  while (room < n) {
    const count = Math.max(1, Math.floor((r1 - r0) / gap));
    lanes = Array.from({ length: count }, (_, i) => {
      const r = r0 + ((i + 0.5) * (r1 - r0)) / count;
      return { r, slots: Math.floor(((a1 - a0) * r) / gap) };
    });
    room = lanes.reduce((sum, l) => sum + l.slots, 0);
    if (room < n) gap *= 0.94;
  }
  const points: { x: number; y: number }[] = [];
  let seen = 0;
  for (const lane of lanes) {
    seen += lane.slots;
    const take = Math.round((seen * n) / room) - points.length;
    for (let i = 0; i < take; i++) {
      const a = a0 + ((i + 0.5) * (a1 - a0)) / take;
      points.push({ x: Math.cos(a) * lane.r, y: Math.sin(a) * lane.r });
    }
  }
  return { points, gap };
}
