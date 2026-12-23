// Changes to several people at once. Pure: the caller saves the result and offers Undo.
import { cleanTags, type Contact } from "./deck.ts";
import { fillAndKeep } from "./files.ts";

const once = <T,>(list: T[], key: (x: T) => string): T[] => [...new Map(list.map((x) => [key(x), x])).values()];

/**
 * Who is picked after dragging from one row to another. The first row decides whether the drag picks or unpicks,
 * and dragging back gives the rows it leaves what they had before.
 */
export function sweep(ids: string[], before: ReadonlySet<string>, from: number, to: number): Set<string> {
  const next = new Set(before), unpick = before.has(ids[from]!);
  for (const id of ids.slice(Math.min(from, to), Math.max(from, to) + 1)) { if (unpick) next.delete(id); else next.add(id); }
  return next;
}

/** Point everyone's connections at someone else, or drop them when `to` gives nothing. */
export function repoint(contacts: Contact[], to: (id: string) => string | null): Contact[] {
  return contacts.flatMap((c) => {
    if (c.links.every((l) => to(l.to) === l.to)) return [];
    const links = c.links.flatMap((l) => { const id = to(l.to); return id && id !== c.id ? [{ ...l, to: id }] : []; });
    return [{ ...c, links: once(links, (l) => `${l.to} ${l.kind}`), updatedAt: Date.now() }];
  });
}

/** One person out of several cards. The kept card's details win, and nothing noted on the others is lost. */
export function mergePeople(contacts: Contact[], keepId: string, ids: string[]): { changed: Contact[]; gone: string[] } {
  const keep = contacts.find((c) => c.id === keepId)!, others = contacts.filter((c) => c.id !== keepId && ids.includes(c.id)), all = [keep, ...others];
  const gone = others.map((c) => c.id), one = (id: string) => (gone.includes(id) ? keepId : id);
  const next = all.flatMap((c) => c.next ?? []).sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
  const merged: Contact = {
    ...others.reduce(fillAndKeep, keep),
    roles: [...new Set(all.flatMap((c) => c.roles))], verticals: [...new Set(all.flatMap((c) => c.verticals))], tags: cleanTags(all.flatMap((c) => c.tags)),
    log: once(all.flatMap((c) => c.log), (e) => e.id), jobs: once(all.flatMap((c) => c.jobs), (j) => j.id),
    links: once(all.flatMap((c) => c.links).map((l) => ({ ...l, to: one(l.to) })).filter((l) => l.to !== keepId), (l) => `${l.to} ${l.kind}`),
    next, personal: all.every((c) => c.personal), createdAt: Math.min(...all.map((c) => c.createdAt)), updatedAt: Date.now(),
  };
  return { changed: [merged, ...repoint(contacts.filter((c) => !all.includes(c)), one)], gone };
}
