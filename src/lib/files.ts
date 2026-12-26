import {
  CHANNELS, LINK_KINDS, cleanTags, displayName, isUnsorted, labelOf, lastSpoke, matchKey, newContact, phoneKey, setup, sidesOf, splitTags, toDay,
  type Contact, type Job, type Link, type LogEntry,
} from "./deck.ts";
import { strength } from "./graph.ts";
import { SETUP_ID, reviveSetup, templateFor, type Setup } from "./setup.ts";

export const BACKUP_FORMAT = "whisdeck/backup";
export const GRAPH_FORMAT = "whisdeck/graph";
/** The names files had before the app was renamed. They still open. */
const OLD_BACKUP = "network-deck/backup", OLD_GRAPH = "network-deck/graph";
const VERSION = 1;

/** What a file import would do. Nothing is saved until the user agrees. setup: the one inside a backup. */
export type Plan = { kind: "people" | "backup"; added: Contact[]; updated: Contact[]; unchanged: number; skipped: number; recordings: Map<string, Blob>; setup: Setup | null };
export type Draft = Pick<Contact, "name" | "phones" | "email" | "company" | "trade" | "area" | "about" | "roles" | "verticals"> & { tags?: string[] };

/** Thrown with a message meant for the user. */
export class FileProblem extends Error {}

export function planFile(fileName: string, text: string, existing: Contact[]): Plan {
  const body = text.replace(/^\uFEFF/, "");
  if (/\.json$/i.test(fileName) || body.trimStart().startsWith("{")) { const { contacts, recordings, setup } = parseBackup(body); return { ...planRestore(existing, contacts), recordings, setup }; }
  const drafts = /BEGIN:VCARD/i.test(body) ? parseVcf(body) : parseCsv(body);
  if (drafts.length === 0) throw new FileProblem("There are no contacts in this file.");
  return planImport(existing, drafts);
}

/* ---------- phone contacts (.vcf) ---------- */

function decodeQuotedPrintable(s: string): string {
  const encoder = new TextEncoder();
  const bytes = s.split(/(=[0-9A-Fa-f]{2})/).flatMap((bit) => (/^=[0-9A-Fa-f]{2}$/.test(bit) ? [parseInt(bit.slice(1), 16)] : [...encoder.encode(bit)]));
  return new TextDecoder().decode(new Uint8Array(bytes));
}

const unescapeVcf = (s: string) => s.replace(/\\([\\,;nN])/g, (_, ch: string) => (ch === "n" || ch === "N" ? "\n" : ch)).trim();
const parts = (s: string) => s.split(/(?<!\\);/).map(unescapeVcf);

export function parseVcf(text: string): Draft[] {
  const lines: string[] = [];
  for (const line of text.split(/\r\n|\n|\r/)) {
    const prev = lines.at(-1);
    if (prev !== undefined && /^[^:]*QUOTED-PRINTABLE[^:]*:/i.test(prev) && prev.endsWith("=")) lines[lines.length - 1] = prev.slice(0, -1) + line;
    else if (prev !== undefined && /^[ \t]/.test(line)) lines[lines.length - 1] = prev + line.slice(1);
    else lines.push(line);
  }
  const out: Draft[] = [];
  let card: Draft | null = null;
  let structuredName = "";
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const head = line.slice(0, colon).toUpperCase();
    const key = head.split(";")[0]!.replace(/^.*\./, ""); // "item1.TEL" is a TEL
    const value = head.includes("QUOTED-PRINTABLE") ? decodeQuotedPrintable(line.slice(colon + 1)) : line.slice(colon + 1);
    if (key === "BEGIN") { card = blankDraft(); structuredName = ""; continue; }
    if (!card) continue;
    if (key === "END") { card.name ||= structuredName; out.push(card); card = null; }
    else if (key === "FN") card.name ||= unescapeVcf(value);
    else if (key === "N") { const [last, first, middle] = parts(value); structuredName = [first, middle, last].filter(Boolean).join(" "); }
    else if (key === "TEL") card.phones.push(unescapeVcf(value).replace(/^tel:/i, ""));
    else if (key === "EMAIL") card.email ||= unescapeVcf(value);
    else if (key === "ORG") card.company ||= parts(value)[0] ?? "";
    else if (key === "TITLE") card.trade ||= unescapeVcf(value);
    else if (key === "ADR") card.area ||= parts(value)[3] ?? "";
    else if (key === "NOTE") card.about ||= unescapeVcf(value);
    else if (key === "CATEGORIES") card.tags = ownTags([...card.tags!, ...value.split(/(?<!\\),/).map(unescapeVcf)]);
  }
  return out;
}

const blankDraft = (): Draft => ({ name: "", phones: [], email: "", company: "", trade: "", area: "", about: "", roles: [], verticals: [], tags: [] });
/** Without the groups Google puts everyone in by itself. */
const ownTags = (list: string[]) => cleanTags(list).filter((t) => !t.startsWith("*") && t !== "mycontacts");

/* ---------- spreadsheets (.csv) ---------- */

export function parseRows(text: string): string[][] {
  const firstLine = text.slice(0, text.search(/[\r\n]|$/));
  const sep = [",", ";", "\t"].reduce((best, s) => (firstLine.split(s).length > firstLine.split(best).length ? s : best), ",");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

type Column = "first" | "middle" | "last" | "name" | "phones" | "email" | "company" | "trade" | "area" | "about" | "roles" | "verticals" | "tags";
const COLUMNS: [RegExp, Column | null][] = [
  [/^(roles?|type|category|contact type)$/, "roles"],
  [/^(tags?|labels?)$/, "tags"],
  [/(type|label)$|phonetic/, null], // Google's "Phone 1 - Label" and "Phonetic First Name" are not phone numbers
  [/^(first|given) name$/, "first"], [/^(middle|additional) name$/, "middle"], [/^(last|family) name$/, "last"],
  [/^(full |contact |display |person )?name$/, "name"],
  [/e-?mail/, "email"],
  [/phone|mobile|whats ?app|^tel|^contact( no\.?| number)?$|^number$/, "phones"],
  [/^company|^organi[sz]ation( \d+ -)?( name)?$|^firm/, "company"],
  [/title$|^trade$|^profession$|^occupation$/, "trade"],
  [/city$|^area$|^location$|^locality$/, "area"],
  [/^(notes?|about|remarks?|comments?)$/, "about"],
  [/^(works[ _]in|verticals?|segment)$/, "verticals"],
];

function columnFor(header: string): Column | null {
  const h = header.trim().toLowerCase().replace(/_/g, " ");
  return COLUMNS.find(([re]) => re.test(h))?.[1] ?? null;
}

const pick = <T extends { id: string; label: string }>(list: readonly T[], cell: string): T["id"][] => {
  const words = cell.toLowerCase().split(/[,;]/).flatMap((w) => [w, ...w.split("/")]).map((w) => w.trim());
  return list.filter((x) => words.includes(x.id) || words.includes(x.label.toLowerCase())).map((x) => x.id);
};

export function parseCsv(text: string): Draft[] {
  const [header, ...rows] = parseRows(text);
  const columns = (header ?? []).map(columnFor);
  if (!columns.includes("phones") && !columns.includes("email"))
    throw new FileProblem("The first row needs column names, with at least one called Phone or Email. Add them and try again.");
  return rows.map((row) => {
    const d = blankDraft();
    const name = { first: "", middle: "", last: "" };
    row.forEach((raw, i) => {
      const col = columns[i], cell = raw.trim();
      if (!col || !cell) return;
      if (col === "first" || col === "middle" || col === "last") name[col] = cell;
      else if (col === "phones") d.phones.push(...cell.split(/:::|[,;/]/).map((p) => p.trim()).filter(Boolean));
      else if (col === "roles") d.roles.push(...pick(setup.roles, cell));
      else if (col === "verticals") d.verticals.push(...pick(setup.kinds, cell));
      else if (col === "tags") d.tags = ownTags([...d.tags!, ...splitTags(cell)]);
      else d[col] ||= cell;
    });
    d.name ||= [name.first, name.middle, name.last].filter(Boolean).join(" ");
    return d;
  });
}

/* ---------- adding imported people ---------- */

function addPhones(have: string[], more: string[]): string[] {
  const out = [...have];
  const seen = new Set(have.map(matchKey));
  for (const p of more) { const k = matchKey(p); if (p && !seen.has(k)) { seen.add(k); out.push(p); } }
  return out;
}

/** Same person: a shared number, unless both also have numbers of their own (two people, one office line). */
export function samePerson(a: Contact, b: Draft): boolean {
  const ka = new Set(a.phones.map(matchKey)), kb = new Set(b.phones.map(matchKey));
  if (![...kb].some((k) => ka.has(k))) return false;
  return a.name.trim().toLowerCase() === b.name.trim().toLowerCase() || [...ka].every((k) => kb.has(k)) || [...kb].every((k) => ka.has(k));
}

/** Fill blanks only. Something already written in the deck is never replaced by a file. */
export function fillBlanks(c: Contact, d: Draft): Contact {
  const out: Contact = {
    ...c,
    name: c.name || d.name, email: c.email || d.email, company: c.company || d.company, trade: c.trade || d.trade,
    area: c.area || d.area, about: c.about || d.about,
    roles: c.roles.length ? c.roles : d.roles, verticals: c.verticals.length ? c.verticals : d.verticals,
    tags: cleanTags([...c.tags, ...(d.tags ?? [])]),
    phones: addPhones(c.phones, d.phones),
  };
  if (d.name && d.name.trim().toLowerCase() !== out.name.trim().toLowerCase()) {
    const alias = `Also saved as ${d.name}.`;
    if (!out.about.includes(alias)) out.about = [out.about, alias].filter(Boolean).join("\n");
  }
  return out;
}

const DETAILS = { email: "Email", company: "Company", trade: "Work", area: "Area" } as const;
/** Fills blanks, and writes down in About what the other card had differently, so nothing on it is lost. */
export function fillAndKeep(c: Contact, d: Contact): Contact {
  const out = fillBlanks(c, d);
  const differs = (Object.keys(DETAILS) as (keyof typeof DETAILS)[]).filter((k) => d[k] && d[k].toLowerCase() !== out[k].toLowerCase()).map((k) => `${DETAILS[k]} on another card: ${d[k]}.`);
  const lost = [d.about, ...differs].filter((t) => t && !out.about.includes(t));
  return lost.length ? { ...out, about: [out.about, ...lost].filter(Boolean).join("\n") } : out;
}

export function planImport(existing: Contact[], drafts: Draft[]): Plan {
  const now = Date.now();
  const byPhone = new Map<string, Contact[]>(), byEmail = new Map<string, Contact>(), current = new Map<string, Contact>();
  const index = (c: Contact) => {
    current.set(c.id, c);
    for (const k of c.phones.map(matchKey)) byPhone.set(k, [...(byPhone.get(k) ?? []).filter((x) => x.id !== c.id), c]);
    if (c.email && c.phones.length === 0) byEmail.set(c.email.toLowerCase(), c);
  };
  existing.forEach(index);
  const known = new Map(existing.map((c) => [c.id, c]));
  let skipped = 0, unchanged = 0;
  const touched = new Set<string>();
  for (const raw of drafts) {
    const d: Draft = { ...raw, phones: addPhones([], raw.phones) };
    if (d.phones.length === 0 && !d.email) { skipped++; continue; }
    const match = d.phones.length
      ? d.phones.flatMap((p) => byPhone.get(matchKey(p)) ?? []).find((c) => samePerson(c, d))
      : byEmail.get(d.email.toLowerCase());
    if (!match) { const c = newContact({ ...d, tags: cleanTags(d.tags ?? []), createdAt: now, updatedAt: now }); touched.add(c.id); index(c); continue; }
    const before = current.get(match.id)!, after = fillBlanks(before, d);
    if (JSON.stringify(before) === JSON.stringify(after)) { unchanged++; continue; }
    touched.add(match.id);
    index({ ...after, updatedAt: now });
  }
  const changed = [...touched].map((id) => current.get(id)!);
  return { kind: "people", added: changed.filter((c) => !known.has(c.id)), updated: changed.filter((c) => known.has(c.id)), unchanged, skipped, recordings: new Map(), setup: null };
}

/* ---------- backup ---------- */

/** Without the few characters that a database refuses: an empty one, and half an emoji. */
const str = (v: unknown) => (typeof v === "string" ? v.replaceAll("\0", "").toWellFormed() : "");
const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const oneOf = <T extends { id: string }>(opts: readonly T[], v: unknown): T["id"] | undefined => opts.find((o) => o.id === v)?.id;
/** Any role or kind id is kept, listed or not: a setup that arrives late must never strip a card. */
const shortId = (v: unknown) => (str(v).length <= 40 ? str(v) : "");
const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.map(shortId).filter(Boolean))] : []);
const time = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

/** Rebuild a contact from untrusted JSON, keeping only what the app understands. */
export function revive(v: unknown): Contact | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  if (!str(o.id) || o.id === SETUP_ID) return null;
  const next = o.next as { date?: unknown; note?: unknown } | null | undefined;
  return {
    id: str(o.id), name: str(o.name), phones: Array.isArray(o.phones) ? o.phones.map(str).filter(Boolean) : [],
    email: str(o.email), company: str(o.company), trade: str(o.trade), area: str(o.area), about: str(o.about),
    roles: ids(o.roles), verticals: ids(o.verticals), tags: Array.isArray(o.tags) ? cleanTags(o.tags.map(str)) : [],
    log: list(o.log).flatMap((e): LogEntry[] => (str(e.id) && isDay(e.date) ? [{ id: str(e.id), date: e.date, channel: oneOf(CHANNELS, e.channel) ?? "note", text: str(e.text), ...(str(e.audio) ? { audio: str(e.audio) } : {}), ...(str(e.transcript) ? { transcript: str(e.transcript) } : {}), ...(e.missed === true ? { missed: true as const } : {}) }] : [])),
    jobs: list(o.jobs).flatMap((j): Job[] => (str(j.id) ? [{ id: str(j.id), vertical: shortId(j.vertical), title: str(j.title), year: str(j.year) }] : [])),
    links: list(o.links).flatMap((l): Link[] => { const kind = oneOf(LINK_KINDS, l.kind); return str(l.to) && kind ? [{ to: str(l.to), kind }] : []; }),
    next: next && isDay(next.date) ? { date: next.date, note: str(next.note) } : null,
    personal: o.personal === true, createdAt: time(o.createdAt), updatedAt: time(o.updatedAt),
  };
}

export function parseBackup(text: string): { contacts: Contact[]; recordings: Map<string, Blob>; setup: Setup | null } {
  let data: { format?: unknown; version?: unknown; contacts?: unknown; recordings?: unknown; setup?: unknown };
  try { data = JSON.parse(text); } catch { throw new FileProblem("This file is damaged or incomplete. Try another copy of the backup."); }
  if (data?.format === GRAPH_FORMAT || data?.format === OLD_GRAPH) throw new FileProblem("This is a CRM export, not a backup. Choose the file with backup in its name.");
  if ((data?.format !== BACKUP_FORMAT && data?.format !== OLD_BACKUP) || !Array.isArray(data.contacts)) throw new FileProblem("This is not a Whisdeck backup.");
  if (typeof data.version !== "number" || data.version > VERSION) throw new FileProblem("This backup was made by a newer version of Whisdeck. Update this one first.");
  const contacts = data.contacts.flatMap((c) => revive(c) ?? []), used = new Set(contacts.flatMap((c) => c.log.flatMap((e) => e.audio ?? []))), recordings = new Map<string, Blob>();
  for (const [id, url] of Object.entries(data.recordings && typeof data.recordings === "object" ? data.recordings : {})) { const blob = used.has(id) ? fromDataUrl(url) : null; if (blob) recordings.set(id, blob); }
  // Decks from before setups existed were all property decks.
  return { contacts, recordings, setup: data.format === OLD_BACKUP ? { ...templateFor("property"), updatedAt: 1 } : reviveSetup(data.setup) };
}

function fromDataUrl(url: unknown): Blob | null {
  const [, type, data] = (typeof url === "string" && url.match(/^data:(audio\/[^,]*);base64,([A-Za-z0-9+/=]*)$/)) || [];
  if (!type || data === undefined) return null;
  try {
    // A plain loop: Uint8Array.from is 30 times slower, which froze the page for a large backup.
    const raw = atob(data), bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new Blob([bytes], { type });
  } catch { return null; }
}

async function toDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer()), out: string[] = [];
  // Pieces of a multiple of three bytes, so that they can be joined.
  for (let i = 0; i < bytes.length; i += 0x6000) out.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 0x6000))));
  return `data:${blob.type || "audio/webm"};base64,${out.join("")}`;
}

const union = <T,>(a: T[], b: T[], key: (x: T) => string): T[] => [...new Map([...a, ...b].map((x) => [key(x), x])).values()];

/** An app from before transcripts sends cards back without them, so a missing one means "unknown", never "removed". */
export function keepTranscripts(log: LogEntry[], ...copies: LogEntry[][]): LogEntry[] {
  const said = new Map(copies.flat().flatMap((e) => (e.transcript ? [[e.id, e.transcript] as const] : [])));
  return log.map((e) => { const transcript = e.transcript ?? said.get(e.id); return transcript === e.transcript ? e : { ...e, transcript }; });
}

/** The later edit wins for plain fields. Conversations, work and connections from both sides are kept. */
export function mergeCopies(mine: Contact, theirs: Contact): Contact {
  const [older, newer] = theirs.updatedAt > mine.updatedAt ? [mine, theirs] : [theirs, mine];
  return {
    ...newer, id: mine.id, createdAt: Math.min(mine.createdAt, theirs.createdAt), phones: addPhones(newer.phones, older.phones),
    tags: cleanTags([...older.tags, ...newer.tags]),
    log: keepTranscripts(union(older.log, newer.log, (e) => e.id), older.log), jobs: union(older.jobs, newer.jobs, (j) => j.id),
    links: union(older.links, newer.links, (l) => `${l.to} ${l.kind}`),
  };
}

/** Two cards for one person that were filled in apart, such as a sorted one and a fresh import. A blank on the newer one means "not filled in yet", never "deleted". */
export function joinCards(mine: Contact, theirs: Contact): Contact {
  const [older, newer] = theirs.updatedAt > mine.updatedAt ? [mine, theirs] : [theirs, mine];
  // Roles are counted as written, not by the setup, so that every device joins two cards the same way.
  return { ...fillAndKeep(mergeCopies(mine, theirs), older), next: newer.next ?? older.next, personal: newer.personal || (older.personal && newer.roles.length === 0) };
}

// shortcut: deletions are not recorded, so merging an old backup brings deleted people back. Add tombstones if two devices are used daily.
export function planRestore(existing: Contact[], incoming: Contact[]): Plan {
  const byId = new Map(existing.map((c) => [c.id, c]));
  const incomingIds = new Set(incoming.map((c) => c.id));
  // Two devices that imported the same phone book hold the same people under different ids.
  const byPhone = new Map<string, Contact>();
  for (const c of existing) if (!incomingIds.has(c.id)) for (const k of c.phones.map(matchKey)) byPhone.set(k, c);
  const taken = new Set<string>(), newIdFor = new Map<string, string>();
  const pairs = incoming.map((c) => {
    const twin = byId.get(c.id) ?? c.phones.map((p) => byPhone.get(matchKey(p))).find((x) => x && !taken.has(x.id) && samePerson(x, c));
    if (twin) { taken.add(twin.id); newIdFor.set(c.id, twin.id); }
    return { c, twin };
  });
  const plan: Plan = { kind: "backup", added: [], updated: [], unchanged: 0, skipped: 0, recordings: new Map(), setup: null };
  for (const { c, twin } of pairs) {
    const theirs = { ...c, links: c.links.map((l) => ({ ...l, to: newIdFor.get(l.to) ?? l.to })) };
    if (!twin) { plan.added.push(theirs); continue; }
    const merged = twin.id === c.id ? mergeCopies(twin, theirs) : joinCards(twin, theirs);
    if (JSON.stringify(revive(merged)) === JSON.stringify(revive(twin))) plan.unchanged++;
    else plan.updated.push(merged);
  }
  return plan;
}

/** A backup in pieces, one for each recording, because all together they can be longer than one text may be. */
export async function* backupParts(contacts: Contact[], recordings: Map<string, Blob>, now = new Date(), mine: Setup | null = null): AsyncGenerator<string> {
  yield `${JSON.stringify({ format: BACKUP_FORMAT, version: VERSION, exportedAt: now.toISOString(), ...(mine ? { setup: mine } : {}), contacts }, null, 1).slice(0, -2)},\n "recordings": {`;
  let between = "\n  ";
  for (const [id, blob] of recordings) { yield `${between}${JSON.stringify(id)}: ${JSON.stringify(await toDataUrl(blob))}`; between = ",\n  "; }
  yield "\n }\n}";
}

/* ---------- CRM export ---------- */

/** Only sorted business contacts leave for the CRM. Not relevant and unsorted people stay on the device. */
export const forCrm = (contacts: Contact[]) => contacts.filter((c) => !c.personal && !isUnsorted(c));

const e164 = (p: string) => { const k = phoneKey(p); return k ? `+${k}` : p; };

export function toGraph(contacts: Contact[], now = new Date()): string {
  const people = forCrm(contacts), ids = new Set(people.map((c) => c.id));
  return JSON.stringify({
    format: GRAPH_FORMAT, version: VERSION, exportedAt: now.toISOString(), field: setup.field, groups: setup.groups, roles: setup.roles, kinds: setup.kinds,
    nodes: people.map((c) => ({
      id: c.id, name: displayName(c), phones: c.phones.map(e164), email: c.email || null, company: c.company || null,
      trade: c.trade || null, area: c.area || null, about: c.about || null, roles: c.roles, groups: sidesOf(c), kinds: c.verticals, tags: c.tags, strength: strength(c, toDay(now)),
      lastContactOn: lastSpoke(c), followUp: c.next, createdAt: new Date(c.createdAt).toISOString(), updatedAt: new Date(c.updatedAt).toISOString(),
    })),
    // "A introduced B" always points from the introducer to the person introduced.
    edges: people.flatMap((c) => c.links.filter((l) => ids.has(l.to)).map((l) =>
      l.kind === "introduced_by" ? { from: l.to, to: c.id, relation: "introduced" } : { from: c.id, to: l.to, relation: l.kind })),
    activities: people.flatMap((c) => c.log.map((e) => ({ id: e.id, contactId: c.id, date: e.date, channel: e.channel, text: e.text || (e.audio ? "Voice note, kept in Whisdeck" : "") }))),
    work: people.flatMap((c) => c.jobs.map((j) => ({ id: j.id, contactId: c.id, kind: j.vertical || null, title: j.title, year: j.year || null }))),
  }, null, 1);
}

/** Quote a cell, and stop a spreadsheet from running text as a formula. Phone numbers keep their plus. */
function cell(v: string): string {
  const safe = /^[=@\t\r]|^[+-](?!\d+$)/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(contacts: Contact[]): string {
  const rows = forCrm(contacts).map((c) => {
    const [first = "", ...others] = c.phones.map(e164);
    return [
      displayName(c), first, others.join("; "), c.email, c.company, c.trade, c.area, c.roles.map((r) => labelOf(setup.roles, r)).join("; "),
      c.verticals.map((v) => labelOf(setup.kinds, v)).join("; "), c.tags.join("; "), lastSpoke(c) ?? "", c.next?.date ?? "", c.next?.note ?? "", c.about, c.id,
    ];
  });
  const header = ["Name", "Phone", "Other phones", "Email", "Company", "Trade", "Area", "Role", "Works in", "Tags", "Last spoke", "Follow up on", "Follow up for", "Notes", "Deck id"];
  return "\uFEFF" + [header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}
