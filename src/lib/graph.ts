// Questions about who knows whom, answered from the cards alone. Pure. People marked not relevant are left out.
import { daysBetween, isUnsorted, lastSpoke, neighbourMap, type Contact, type Day, type Neighbour } from "./deck.ts";

/** 0 to 100: up to 60 for how recent the last conversation is, fading over a year, and 10 for each of up to 4 in the last 180 days. */
export function strength(c: Contact, today: Day): number {
  const last = lastSpoke(c);
  if (last === null) return 0;
  const lately = c.log.filter((e) => e.channel !== "note" && !e.missed && daysBetween(e.date, today) <= 180).length;
  return Math.round(60 * Math.max(0, Math.min(1, 1 - daysBetween(last, today) / 365))) + 10 * Math.min(4, lately);
}

/** Everyone reachable from a person, nearest first, and how many steps away. */
function walk(map: Map<string, Neighbour[]>, from: string, most = Infinity): Map<string, number> {
  const steps = new Map([[from, 0]]);
  // A Map also visits what is added to it while it is being read.
  for (const [id, n] of steps) if (n < most) for (const x of map.get(id) ?? []) if (!steps.has(x.id)) steps.set(x.id, n + 1);
  return steps;
}

const visible = (contacts: Contact[]) => contacts.filter((c) => !c.personal);

/**
 * The shortest chain of introductions to a person, starting from someone already spoken to. Of equally short ones, the closest first person wins.
 * via says what the one before is to this one, as in "Asha, Introduced, Vikram". Null when no chain leads there.
 */
export function route(contacts: Contact[], toId: string, today: Day): { id: string; via: string }[] | null {
  const people = visible(contacts), map = neighbourMap(people);
  if (!people.some((c) => c.id === toId)) return null;
  const steps = walk(map, toId);
  const first = people.filter((c) => steps.has(c.id) && lastSpoke(c)).sort((a, b) => steps.get(a.id)! - steps.get(b.id)! || strength(b, today) - strength(a, today))[0];
  if (!first) return null;
  const path = [{ id: first.id, via: "" }];
  for (let at = first.id; at !== toId;) {
    const next = map.get(at)!.find((n) => steps.get(n.id) === steps.get(at)! - 1)!;
    path.push({ id: next.id, via: next.label });
    at = next.id;
  }
  return path;
}

/** Everyone within 1 to 3 steps of a person. */
export function around(contacts: Contact[], id: string, steps: number): { id: string; steps: number }[] {
  return [...walk(neighbourMap(visible(contacts)), id, Math.max(1, Math.min(3, steps)))].slice(1).map(([id, steps]) => ({ id, steps }));
}

/** The shape of the whole network. only: rank just these people as connectors, still counting everyone they know. */
export function overview(contacts: Contact[], today: Day, only?: ReadonlySet<string>): { people: number; ties: number; connectors: { id: string; knows: number }[]; circles: string[][]; alone: string[] } {
  const people = visible(contacts), map = neighbourMap(people);
  const knows = new Map(people.map((c) => [c.id, new Set((map.get(c.id) ?? []).map((n) => n.id)).size]));
  const circles: string[][] = [], seen = new Set<string>();
  for (const c of people) {
    if (seen.has(c.id) || !knows.get(c.id)) continue;
    const circle = [...walk(map, c.id).keys()];
    circle.forEach((id) => seen.add(id));
    if (circle.length > 1) circles.push(circle);
  }
  return {
    people: people.length,
    ties: [...knows.values()].reduce((sum, n) => sum + n, 0) / 2,
    connectors: people.filter((c) => knows.get(c.id)! > 0 && (only?.has(c.id) ?? true)).sort((a, b) => knows.get(b.id)! - knows.get(a.id)! || strength(b, today) - strength(a, today))
      .slice(0, 8).map((c) => ({ id: c.id, knows: knows.get(c.id)! })),
    circles: circles.sort((a, b) => b.length - a.length),
    alone: people.filter((c) => !knows.get(c.id) && !isUnsorted(c)).map((c) => c.id),
  };
}
