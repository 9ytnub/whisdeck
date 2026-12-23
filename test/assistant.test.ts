import { test } from "node:test";
import assert from "node:assert/strict";
import { SYSTEM, TOOLS, change, isChange, look, wrongWith, type Call } from "../src/lib/assistant-tools.ts";
import { applySetup, newContact, type Contact } from "../src/lib/deck.ts";
import { buildSetup, templateFor, type SetupDraft } from "../src/lib/setup.ts";

applySetup(templateFor("property"));

const T = "2026-12-23";
let n = 0;
const call = (name: string, input: Record<string, unknown>): Call => ({ id: `t${++n}`, name, input });
const ramesh = newContact({ id: "r", name: "Ramesh Patil", phones: ["9876543210"], roles: ["buyer"], about: "Budget 90 lakh", log: [{ id: "l", date: "2026-10-01", channel: "call", text: "Wants a garden", audio: "clip" }] });
const asha = newContact({ id: "a", name: "Asha Rao", phones: ["9123456789"], roles: ["vendor"], trade: "Carpenter", next: { date: "2026-12-20", note: "Quote" } });
const mum = newContact({ id: "m", name: "Mum", personal: true, about: "secret", links: [{ to: "r", kind: "family" }] });
const deck = [ramesh, asha, mum];
type Found = { total: number; note?: string; people: { id: string }[] };

test("whis: input is checked before anything runs", () => {
  assert.match(wrongWith(call("delete_person", {}))!, /no tool/);
  assert.match(wrongWith(call("note_conversation", { person_id: "r", channel: "call" }))!, /what_was_said is missing/);
  assert.match(wrongWith(call("note_conversation", { person_id: "r", channel: "fax", what_was_said: "x" }))!, /one of/);
  assert.match(wrongWith(call("set_follow_up", { person_id: "r", date: "2026-02-30" }))!, /real date/);
  assert.match(wrongWith(call("save_person", { roles: ["king"] }))!, /roles: there is no "king"/);
  assert.match(wrongWith(call("organise_people", { people: [{ person_id: "r", roles: ["king"] }] }))!, /no "king"/);
  assert.match(wrongWith(call("organise_people", { people: Array.from({ length: 51 }, () => ({ person_id: "r" })) }))!, /at most 50/);
  assert.match(wrongWith(call("ask_user", { question: "Which?", options: ["One"] }))!, /at least 2/);
  assert.match(wrongWith(call("save_file", { kind: "everything" }))!, /one of/);
  assert.match(wrongWith(call("save_person", { name: "A", personal: "true" }))!, /not an option/);
  assert.equal(wrongWith(call("note_conversation", { person_id: "r", channel: "call", what_was_said: "x", date: T })), null);
});

test("whis: every tool that is not a lookup needs approval", () => {
  assert.deepEqual(TOOLS.filter((t) => !isChange(t.name)).map((t) => t.name), ["find_people", "read_cards", "get_agenda", "read_network", "ask_user", "open_screen"]);
});

test("whis: never sees personal people, by any route", () => {
  for (const c of [call("find_people", {}), call("find_people", { search: "mum" }), call("read_cards", { person_ids: ["m", "r"] }), call("get_agenda", {}), call("read_network", { about: "overview" }), call("read_network", { about: "around", person_id: "r" }), call("read_network", { about: "route", person_id: "m" })]) assert.doesNotMatch(JSON.stringify(look(c, deck, T)), /Mum|secret|family/i, c.name);
  assert.equal(change([call("save_person", { person_id: "m", name: "X" })], deck, T).changed.length, 0);
});

test("whis: finds people, also when speech gets one word wrong", () => {
  assert.deepEqual((look(call("find_people", { search: "ramesh patil" }), deck, T) as Found).people.map((p) => p.id), ["r"]);
  const near = look(call("find_people", { search: "Ramesh Patel" }), deck, T) as Found;
  assert.deepEqual([near.people.map((p) => p.id), !!near.note], [["r"], true]);
  assert.deepEqual((look(call("find_people", { quiet_for_days: 60 }), deck, T) as Found).people.map((p) => p.id), ["r", "a"]);
});

test("whis: a new person, a note on them and an introduction arrive as one batch", () => {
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

test("whis: adds to a card without wiping what is there", () => {
  const { changed: [r] } = change([call("save_person", { person_id: "r", phone: "+91 98765 43210", add_to_notes: "Needs parking", area: "Baner" })], deck, T);
  assert.deepEqual([r!.phones, r!.about, r!.area, r!.roles, r!.log], [["9876543210"], "Budget 90 lakh\nNeeds parking", "Baner", ["buyer"], ramesh.log]);
  assert.equal(ramesh.about, "Budget 90 lakh");
});

test("whis: mistakes are refused with a reason, and the rest still goes through", () => {
  const { changed, outcomes } = change([
    call("save_person", { name: "Copy", phone: "09876543210" }), call("note_conversation", { person_id: "new", channel: "call", what_was_said: "x" }), call("set_follow_up", { person_id: "nobody", date: T }),
    call("set_follow_up", { person_id: "r", date: "2026-12-01" }), call("note_conversation", { person_id: "r", channel: "call", what_was_said: "x", date: "2026-12-24" }),
    call("connect_people", { person_id: "r", relation: "works_with", other_id: "r" }), call("set_follow_up", { person_id: "a" }),
  ], deck, T);
  assert.deepEqual(outcomes.map((o) => o.ok), [false, false, false, false, false, false, true]);
  assert.match(outcomes[0]!.message, /Ramesh Patil \(r\) already has this number/);
  assert.deepEqual([changed.length, changed[0]!.id, changed[0]!.next], [1, "a", null]);
});

test("whis: instructions stay the same from day to day, so a chat stays valid and cached", () => assert.doesNotMatch(SYSTEM, /\d{4}-\d{2}-\d{2}/));

const PHOTOS: SetupDraft = {
  field: "Wedding photography", about: "More bookings through planners.", quiet_after_days: 45, region: "IN",
  groups: [{ label: "Clients", roles: [{ label: "Couple" }] }, { label: "Partners", roles: [{ label: "Planner", words: ["events"] }, { label: "Venue" }] }], kinds: [],
};

test("whis: sets the deck up, and later calls in the same reply use the new roles", () => {
  const { outcomes, setup, changed } = change([call("set_up_deck", PHOTOS), call("save_person", { name: "Lena", roles: ["planner"], add_tags: ["Goa "] }), call("save_person", { name: "Tom", roles: ["buyer"] })], [], T);
  assert.deepEqual(outcomes.map((o) => o.ok), [true, true, false]);
  assert.match(outcomes[0]!.line, /^Set up the deck for: Wedding photography\nClients: Couple\nPartners: Planner, Venue/);
  assert.deepEqual([setup!.roles.map((r) => `${r.group}/${r.id}`), setup!.quietAfter], [["clients/couple", "partners/planner", "partners/venue"], 45]);
  assert.deepEqual([changed[0]!.roles, changed[0]!.tags], [["planner"], ["goa"]]);
});

test("whis: a setup that would strand people is refused until they have another role", () => {
  const people = [newContact({ id: "p", name: "P", roles: ["buyer"] })];
  const [refused] = change([call("set_up_deck", PHOTOS)], people, T).outcomes;
  assert.equal(refused!.ok, false);
  assert.match(refused!.message, /Buyer/);
  assert.equal(change([call("set_up_deck", PHOTOS)], [{ ...people[0]!, personal: true }], T).outcomes[0]!.ok, true);
});

test("setup: a rename keeps its id, and a new name never takes over an old one", () => {
  const old = templateFor("property"), draft: SetupDraft = { field: "F", about: "", kinds: [], quiet_after_days: 30, region: "IN", groups: [{ id: "demand", label: "Clients", roles: [{ label: "Buyer" }, { id: "buyer", label: "Purchaser" }, { label: "tenant" }] }, { label: "Others", roles: [{ label: "Other" }] }] };
  const next = buildSetup(draft, old);
  assert.deepEqual(next.roles.map((r) => [r.id, r.label]), [["buyer-2", "Buyer"], ["buyer", "Purchaser"], ["tenant", "tenant"], ["other", "Other"]]);
  assert.equal(next.groups[0]!.id, "demand");
});

test("whis: sorts many people in one step, or none when an id is wrong", () => {
  const { changed, outcomes } = change([call("organise_people", { people: [{ person_id: "r", add_tags: ["VIP"], works_in: ["land"] }, { person_id: "a", not_relevant: true }] })], deck, T);
  assert.deepEqual(changed.map((c) => [c.id, c.tags, c.verticals, c.roles, c.personal]), [["r", ["vip"], ["land"], ["buyer"], false], ["a", [], [], ["vendor"], true]]);
  assert.equal(outcomes[0]!.line, "Ramesh Patil: Land; tag vip\nAsha Rao: not relevant");
  const bad = change([call("organise_people", { people: [{ person_id: "r", add_tags: ["x"] }, { person_id: "m", add_tags: ["x"] }] })], deck, T);
  assert.deepEqual([bad.outcomes[0]!.ok, bad.changed.length], [false, 0]);
});

test("whis: files are only named here, and wait for approval like any change", () => {
  const { files, changed } = change([call("save_file", { kind: "network" })], deck, T);
  assert.deepEqual([files, changed.length], [["network"], 0]);
});

test("whis: pages through people without a role, with hints from their names", () => {
  const many = Array.from({ length: 60 }, (_, i) => newContact({ id: `u${i}`, name: `Person ${i} Plumber`, phones: [`90000000${String(i).padStart(2, "0")}`] }));
  const page = (skip: number) => look(call("find_people", { not_sorted: true, skip }), many, T) as { total: number; showing?: string; people: { name_hints_at?: string[] }[] };
  assert.deepEqual([page(0).total, page(0).people.length, page(0).showing, page(50).people.length], [60, 50, "1 to 50", 10]);
  assert.deepEqual(page(0).people[0]!.name_hints_at, ["vendor"]);
});

test("whis: one approval never covers more than 50 people, however the calls are split", () => {
  const many = Array.from({ length: 60 }, (_, i) => newContact({ id: `u${i}`, name: `P${i}` })), tag = (from: number, to: number) => call("organise_people", { people: many.slice(from, to).map((c) => ({ person_id: c.id, add_tags: ["x"] })) });
  const { changed, outcomes } = change([tag(0, 40), tag(40, 60), tag(30, 50), call("save_person", { name: "New" }), call("save_person", { person_id: "u1", area: "Baner" })], many, T);
  assert.deepEqual([changed.length, outcomes.map((o) => o.ok)], [50, [true, false, true, false, true]]);
});
