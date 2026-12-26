// Joins edits made to one person on two devices. Pure, so it can be tested without a server.
import type { Contact } from "./deck.ts";
import { joinCards, keepTranscripts, revive, samePerson } from "./files.ts";
import { SETUP_ID, reviveSetup, type Setup } from "./setup.ts";

/** What the server held for a person the last time this device agreed with it. body is null for someone deleted. at: for the setup, the updatedAt agreed on. */
export type Synced = { id: string; rev: number; body: Contact | null; at?: number };
export type Row = { id: string; rev: number; body: unknown };

const text = (v: unknown) => JSON.stringify(v);
export const same = (a: Contact, b: Contact) => text(revive(a)) === text(revive(b));

/** Keep what either side added, drop what either side removed. */
function mergeList<T>(base: T[], mine: T[], theirs: T[], key: (x: T) => string, mineNewer: boolean): T[] {
  // Changed on one side only: that side's list as it is, with its order.
  if (text(theirs) === text(base)) return mine;
  if (text(mine) === text(base)) return theirs;
  const was = new Map(base.map((x) => [key(x), text(x)])), here = new Map(mine.map((x) => [key(x), x])), there = new Map(theirs.map((x) => [key(x), x]));
  return [...new Set([...there.keys(), ...here.keys()])].flatMap((k) => {
    const m = here.get(k), t = there.get(k);
    if (m && t) return [text(m) === was.get(k) ? t : text(t) === was.get(k) ? m : mineNewer ? m : t];
    return was.has(k) ? [] : [(m ?? t)!];
  });
}

export function merge3(base: Contact, mine: Contact, theirs: Contact): Contact {
  const mineNewer = mine.updatedAt > theirs.updatedAt, out = { ...theirs, updatedAt: Math.max(mine.updatedAt, theirs.updatedAt) };
  const field = <K extends keyof Contact>(k: K) => { if (text(mine[k]) !== text(base[k]) && (mineNewer || text(theirs[k]) === text(base[k]))) out[k] = mine[k]; };
  (["name", "email", "company", "trade", "area", "about", "roles", "verticals", "next", "personal"] as const).forEach(field);
  if (mine.about !== base.about && theirs.about !== base.about && mine.about !== theirs.about) {
    // Both wrote something about this person. The later text comes first, then the lines only the other one has.
    const [first, other] = mineNewer ? [mine, theirs] : [theirs, mine], known = new Set([...first.about.split("\n"), ...base.about.split("\n")]);
    out.about = [first.about, ...other.about.split("\n").filter((l) => !known.has(l))].filter(Boolean).join("\n");
  }
  out.phones = mergeList(base.phones, mine.phones, theirs.phones, (p) => p, mineNewer);
  // What was agreed before there were tags has none.
  out.tags = mergeList(base.tags ?? [], mine.tags, theirs.tags, (t) => t, mineNewer);
  out.log = keepTranscripts(mergeList(base.log, mine.log, theirs.log, (e) => e.id, mineNewer), base.log, mine.log, theirs.log);
  out.jobs = mergeList(base.jobs, mine.jobs, theirs.jobs, (j) => j.id, mineNewer);
  out.links = mergeList(base.links, mine.links, theirs.links, (l) => `${l.to} ${l.kind}`, mineNewer);
  return out;
}

/** What this device must change after hearing from the server. An edit always beats a delete, so nothing typed is lost. */
export function receive(contacts: Contact[], synced: Map<string, Synced>, rows: Row[]): { changed: Contact[]; gone: string[]; marks: Synced[] } {
  const here = new Map(contacts.map((c) => [c.id, c])), changed = new Map<string, Contact>(), gone: string[] = [], marks: Synced[] = [], moved = new Map<string, string>();
  for (const row of rows) {
    if (row.id === SETUP_ID) continue;
    const base = synced.get(row.id), theirs = revive(row.body);
    if (base && row.rev <= base.rev) continue;
    marks.push({ id: row.id, rev: row.rev, body: theirs });
    let mine = here.get(row.id);
    if (!theirs) { if (mine && base?.body && same(mine, base.body)) { here.delete(row.id); gone.push(row.id); } continue; }
    if (!mine && !base) {
      // Both devices imported the same phone book: same person, different ids. The server's id stays.
      const twin = [...here.values()].find((c) => !synced.has(c.id) && c.phones.length > 0 && samePerson(c, theirs));
      if (twin) { here.delete(twin.id); changed.delete(twin.id); gone.push(twin.id); moved.set(twin.id, row.id); mine = { ...twin, id: row.id }; }
    }
    const next = !mine ? theirs : base?.body ? merge3(base.body, mine, theirs) : joinCards(mine, theirs);
    here.set(row.id, next);
    if (!mine || !same(mine, next) || !contacts.some((c) => c.id === row.id)) changed.set(row.id, next);
  }
  if (moved.size) for (const c of here.values()) if (c.links.some((l) => moved.has(l.to))) changed.set(c.id, { ...c, links: c.links.map((l) => ({ ...l, to: moved.get(l.to) ?? l.to })) });
  return { changed: [...changed.values()], gone, marks };
}

/** What the server has not seen yet. */
export function outgoing(contacts: Contact[], synced: Map<string, Synced>): { id: string; base: number; body: Contact | null }[] {
  const here = new Set(contacts.map((c) => c.id));
  return [
    ...contacts.flatMap((c) => { const s = synced.get(c.id); return s?.body && same(s.body, c) ? [] : [{ id: c.id, base: s?.rev ?? 0, body: revive(c) }]; }),
    ...[...synced.values()].filter((s) => s.body && !here.has(s.id)).map((s) => ({ id: s.id, base: s.rev, body: null })),
  ];
}

/* The setup is one row beside the people. Its mark has no body, so it is never sent as deleted. */

/** take: the server's setup, when it should replace this one. The first time it always does; afterwards the later edit wins. */
export function receiveSetup(mine: Setup | null, synced: Map<string, Synced>, rows: Row[]): { take: Setup | null; mark: Synced | null } {
  const row = rows.find((r) => r.id === SETUP_ID), was = synced.get(SETUP_ID);
  if (!row || (was && row.rev <= was.rev)) return { take: null, mark: null };
  const theirs = reviveSetup(row.body);
  const take = theirs && (!was || !mine || theirs.updatedAt > mine.updatedAt) ? theirs : null;
  // One that cannot be read, such as from a newer version, counts as agreed, so that it is not written over.
  return { take, mark: { id: SETUP_ID, rev: row.rev, body: null, at: theirs ? theirs.updatedAt : mine?.updatedAt } };
}

export function outgoingSetup(mine: Setup | null, synced: Map<string, Synced>): { id: string; base: number; body: Setup }[] {
  const was = synced.get(SETUP_ID);
  return mine && mine.updatedAt > (was?.at ?? -1) ? [{ id: SETUP_ID, base: was?.rev ?? 0, body: mine }] : [];
}

/** What to remember once the server has taken a change. */
export const agreed = (sent: { id: string; body: Contact | Setup | null }, rev: number): Synced =>
  sent.id === SETUP_ID ? { id: sent.id, rev, body: null, at: (sent.body as Setup).updatedAt } : { id: sent.id, rev, body: sent.body as Contact | null };
