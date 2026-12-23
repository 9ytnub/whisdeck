import { test } from "node:test";
import assert from "node:assert/strict";
import { SYSTEM, TOOLS, change, isChange, look, wrongWith, type Call } from "../src/lib/assistant-tools.ts";
import { applySetup, newContact, type Contact } from "../src/lib/deck.ts";
import { templateFor } from "../src/lib/setup.ts";

applySetup(templateFor("property"));

const T = "2026-12-23";
let n = 0;
const call = (name: string, input: Record<string, unknown>): Call => ({ id: `t${++n}`, name, input });
const ramesh = newContact({ id: "r", name: "Ramesh Patil", phones: ["9876543210"], roles: ["buyer"], about: "Budget 90 lakh", log: [{ id: "l", date: "2026-10-01", channel: "call", text: "Wants a garden", audio: "clip" }] });
const asha = newContact({ id: "a", name: "Asha Rao", phones: ["9123456789"], roles: ["vendor"], trade: "Carpenter", next: { date: "2026-12-20", note: "Quote" } });
const mum = newContact({ id: "m", name: "Mum", personal: true, about: "secret", links: [{ to: "r", kind: "family" }] });
const deck = [ramesh, asha, mum];
type Found = { total: number; note?: string; people: { id: string }[] };

test("claude: input is checked before anything runs", () => {
  assert.match(wrongWith(call("delete_person", {}))!, /no tool/);
  assert.match(wrongWith(call("note_conversation", { person_id: "r", channel: "call" }))!, /what_was_said is missing/);
  assert.match(wrongWith(call("note_conversation", { person_id: "r", channel: "fax", what_was_said: "x" }))!, /one of/);
  assert.match(wrongWith(call("set_follow_up", { person_id: "r", date: "2026-02-30" }))!, /real date/);
  assert.match(wrongWith(call("save_person", { roles: ["king"] }))!, /roles/);
  assert.match(wrongWith(call("save_person", { name: "A", personal: "true" }))!, /not an option/);
  assert.equal(wrongWith(call("note_conversation", { person_id: "r", channel: "call", what_was_said: "x", date: T })), null);
});

test("claude: every tool that is not a lookup needs approval", () => {
  assert.deepEqual(TOOLS.filter((t) => !isChange(t.name)).map((t) => t.name), ["find_people", "read_cards", "get_agenda"]);
});

test("claude: never sees personal people, by any route", () => {
  for (const c of [call("find_people", {}), call("find_people", { search: "mum" }), call("read_cards", { person_ids: ["m", "r"] }), call("get_agenda", {})]) assert.doesNotMatch(JSON.stringify(look(c, deck, T)), /Mum|secret|family/i, c.name);
  assert.equal(change([call("save_person", { person_id: "m", name: "X" })], deck, T).changed.length, 0);
});

test("claude: finds people, also when speech gets one word wrong", () => {
  assert.deepEqual((look(call("find_people", { search: "ramesh patil" }), deck, T) as Found).people.map((p) => p.id), ["r"]);
  const near = look(call("find_people", { search: "Ramesh Patel" }), deck, T) as Found;
  assert.deepEqual([near.people.map((p) => p.id), !!near.note], [["r"], true]);
  assert.deepEqual((look(call("find_people", { quiet_for_days: 60 }), deck, T) as Found).people.map((p) => p.id), ["r", "a"]);
});

test("claude: a new person, a note on them and an introduction arrive as one batch", () => {
  const { changed, outcomes } = change([
    call("save_person", { name: "Vikram Shah", phone: "98220 11223", roles: ["investor"], works_in: ["commercial"] }),
    call("note_conversation", { person_id: "new", channel: "meeting", what_was_said: "Wants two shops", follow_up_on: "2026-12-25", follow_up_for: "Send list" }),
    call("connect_people", { person_id: "r", relation: "introduced", other_id: "new" }),
  ], deck, T);
  assert.deepEqual(outcomes.map((o) => o.ok), [true, true, true]);
  const [v] = changed as [Contact];
  assert.equal(changed.length, 1);
  assert.deepEqual([v.name, v.log[0]!.text, v.log[0]!.date, v.next, v.links], ["Vikram Shah", "Wants two shops", T, { date: "2026-12-25", note: "Send list" }, [{ to: "r", kind: "introduced_by" }]]);
  assert.equal(outcomes[0]!.line, "Add Vikram Shah: 98220 11223; Investor; Commercial");
  assert.match(outcomes[1]!.line, /^Vikram Shah: Met, today\. Wants two shops\. Follow up in 2 days: Send list\.$/);
  assert.equal(outcomes[2]!.line, "Ramesh Patil introduced Vikram Shah");
});

test("claude: adds to a card without wiping what is there", () => {
  const { changed: [r] } = change([call("save_person", { person_id: "r", phone: "+91 98765 43210", add_to_notes: "Needs parking", area: "Baner" })], deck, T);
  assert.deepEqual([r!.phones, r!.about, r!.area, r!.roles, r!.log], [["9876543210"], "Budget 90 lakh\nNeeds parking", "Baner", ["buyer"], ramesh.log]);
  assert.equal(ramesh.about, "Budget 90 lakh");
});

test("claude: mistakes are refused with a reason, and the rest still goes through", () => {
  const { changed, outcomes } = change([
    call("save_person", { name: "Copy", phone: "09876543210" }), call("note_conversation", { person_id: "new", channel: "call", what_was_said: "x" }), call("set_follow_up", { person_id: "nobody", date: T }),
    call("set_follow_up", { person_id: "r", date: "2026-12-01" }), call("note_conversation", { person_id: "r", channel: "call", what_was_said: "x", date: "2026-12-24" }),
    call("connect_people", { person_id: "r", relation: "works_with", other_id: "r" }), call("set_follow_up", { person_id: "a" }),
  ], deck, T);
  assert.deepEqual(outcomes.map((o) => o.ok), [false, false, false, false, false, false, true]);
  assert.match(outcomes[0]!.message, /Ramesh Patil \(r\) already has this number/);
  assert.deepEqual([changed.length, changed[0]!.id, changed[0]!.next], [1, "a", null]);
});

test("claude: instructions stay the same from day to day, so a chat stays valid and cached", () => assert.doesNotMatch(SYSTEM, /\d{4}-\d{2}-\d{2}/));
