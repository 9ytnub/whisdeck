import { test } from "node:test";
import assert from "node:assert/strict";
import { applySetup, newContact, type Contact } from "../src/lib/deck.ts";
import { around, overview, route, strength } from "../src/lib/graph.ts";
import { templateFor } from "../src/lib/setup.ts";

applySetup(templateFor("property"));
const T = "2026-12-23";
const said = (...dates: string[]) => dates.map((date, i) => ({ id: `${date}${i}`, date, channel: "call" as const, text: "" }));
const p = (id: string, over: Partial<Contact> = {}) => newContact({ id, roles: ["buyer"], ...over });

test("strength: how lately and how often", () => {
  assert.equal(strength(p("a"), T), 0);
  assert.equal(strength(p("a", { log: said(T) }), T), 70);
  assert.equal(strength(p("a", { log: said(T, T, T, T, T) }), T), 100);
  assert.equal(strength(p("a", { log: said("2025-12-01") }), T), 0);
  assert.equal(strength(p("a", { log: [{ ...said(T)[0]!, channel: "note" }, { ...said(T)[0]!, missed: true }] }), T), 0);
});

// near - mid - far - end, and strong - mid. lone has nobody. mum is not relevant.
const deck = [
  p("near", { log: said("2026-10-01"), links: [{ to: "mid", kind: "works_with" }] }),
  p("strong", { log: said(T, T), links: [{ to: "mid", kind: "family" }] }),
  p("mid", { links: [] }),
  p("far", { links: [{ to: "mid", kind: "introduced_by" }] }),
  p("end", { links: [{ to: "far", kind: "works_with" }] }),
  p("one", { links: [{ to: "two", kind: "family" }] }), p("two"), p("lone"), p("unsorted", { roles: [] }),
  p("mum", { personal: true, log: said(T), links: [{ to: "end", kind: "family" }, { to: "lone", kind: "family" }] }),
];

test("route: the shortest chain from someone spoken to, the closest of them first", () => {
  assert.deepEqual(route(deck, "far", T), [{ id: "strong", via: "" }, { id: "mid", via: "Family of" }, { id: "far", via: "Introduced" }]);
  assert.deepEqual(route(deck, "near", T), [{ id: "near", via: "" }]);
  assert.equal(route(deck, "two", T), null);
  assert.equal(route(deck, "mum", T), null);
});

test("around: everyone within a few steps", () => {
  assert.deepEqual(around(deck, "end", 1), [{ id: "far", steps: 1 }]);
  assert.deepEqual(around(deck, "end", 9).map((x) => x.id + x.steps), ["far1", "mid2", "near3", "strong3"]);
});

test("overview: connectors, separate circles and the unconnected", () => {
  const o = overview(deck, T);
  assert.deepEqual([o.people, o.ties, o.alone], [9, 5, ["lone"]]);
  assert.deepEqual(o.connectors.slice(0, 2), [{ id: "mid", knows: 3 }, { id: "far", knows: 2 }]);
  assert.deepEqual(o.circles.map((c) => c.length), [5, 2]);
  assert.deepEqual(overview(deck, T, new Set(["far"])).connectors, [{ id: "far", knows: 2 }]);
});
