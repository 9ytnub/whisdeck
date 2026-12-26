import { test } from "node:test";
import assert from "node:assert/strict";
import { LOOK_BACK, callId, missingRecordings, pairRecordings, planCalls, strangers, type Call } from "../src/lib/calls.ts";
import { look } from "../src/lib/assistant-tools.ts";
import { applySetup, lastSpoke, matches, newContact, type Contact } from "../src/lib/deck.ts";
import { mergeCopies, revive, toCsv, toGraph } from "../src/lib/files.ts";
import { agreed, merge3, outgoing, outgoingSetup, receive, receiveSetup, same, type Row, type Synced } from "../src/lib/merge.ts";
import { SETUP_ID, templateFor, type Setup } from "../src/lib/setup.ts";

applySetup(templateFor("property"));
const at = new Date(2026, 11, 20, 16, 30, 5).getTime();
const call = (over: Partial<Call> = {}): Call => ({ number: "09876543210", name: "", at, seconds: 180, way: "in", ...over });
const person = (over: Partial<Contact> = {}) => newContact({ name: "Asha", phones: ["+91 98765 43210"], roles: ["buyer"], createdAt: 1, updatedAt: 1, ...over });
const file = (over = {}) => ({ uri: "u1", name: "Asha.m4a", modified: at + 182_000, size: 9, ...over });

test("calls: land once on the right card, and missed ones are not conversations", () => {
  const asha = person(), mum = person({ name: "Mum", phones: ["9000000001"], personal: true });
  const [once] = planCalls([asha, mum], [call(), call({ at: at + 1e7, seconds: 0 }), call({ number: "9000000001" }), call({ number: "" })], 0, 0);
  assert.equal(once!.log.length, 2);
  assert.equal(once!.log[0]!.text, `They called at ${new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}, 3 min`);
  assert.equal(lastSpoke({ ...once!, log: [once!.log[1]!] }), null);
  assert.equal(revive(JSON.parse(JSON.stringify(once)))!.log[1]!.missed, true);
  assert.deepEqual(planCalls([once!], [call()], 0, 0), []);
});

test("calls: a removed entry stays removed, but someone added later gets earlier calls", () => {
  assert.deepEqual(planCalls([person({ createdAt: at + 5 })], [call()], at, at + 9), []);
  assert.equal(planCalls([person({ createdAt: at + 5 })], [call()], at, at + 2).length, 1);
});

test("calls: a long call that ends after a later short one still lands, once, and stays removed", () => {
  const long = call({ seconds: 3000 }), short = call({ number: "9111111111", at: at + 600_000, seconds: 0 }), asha = person(), since = short.at, seen = new Set([callId(short)]);
  const [got] = planCalls([asha], [long, short], since, since, since, seen);
  assert.equal(got!.log[0]!.id, callId(long));
  assert.deepEqual(planCalls([asha], [long, short], since, since, since, new Set([...seen, callId(long)])), [], "removed by hand");
  assert.deepEqual(planCalls([asha], [call({ at: since - LOOK_BACK })], since, since, since, seen), [], "too old to know");
  assert.deepEqual(planCalls([asha], [long], since, since, since), [], "first run after an update");
});

test("strangers: people only, newest first", () => {
  const list = strangers([person()], [call(), call({ number: "9111111111", at: at + 1 }), call({ number: "9222222222", at: at + 9 }), call({ number: "9111111111" }), call({ number: "139" }), call({ number: "18001234567" }), call({ number: "9333333333", at: 5 })], 100);
  assert.deepEqual(list.map((s) => [s.number, s.calls]), [["9222222222", 1], ["9111111111", 2]]);
});

test("recordings: matched by time and number, never to someone else", () => {
  const next = call({ number: "9111111111", at: at + 200_000, seconds: 60 });
  const pairs = (...files: ReturnType<typeof file>[]) => [...pairRecordings([call(), next], files)].map(([id, r]) => [id, r.uri]);
  assert.deepEqual(pairs(file()), [[callId(call()), "u1"]]);
  assert.deepEqual(pairs(file({ name: "Ravi(9111111111)_20261220163330.mp3" })), [[callId(next), "u1"]]);
  assert.deepEqual(pairs(file({ name: "Asha(9876543210)_20261220163005.mp3", modified: at + 9e8 })), [[callId(call()), "u1"]], "a copied file keeps its place by name");
  assert.deepEqual(pairs(file({ name: "9333333333.mp3" })), []);
  assert.deepEqual(pairs(file({ modified: at + 9e6 })), []);
  assert.deepEqual(pairs(file(), file({ uri: "u2", modified: at + 261_000 })), [[callId(next), "u2"], [callId(call()), "u1"]].sort((a, b) => (a[1] === "u2" ? -1 : 1)));
});

test("recordings: only sorted business people, once", () => {
  const log = planCalls([person()], [call()], 0, 0)[0]!, unsorted = { ...log, roles: [] };
  assert.equal(missingRecordings([log], [call()], [file()]).length, 1);
  assert.equal(missingRecordings([unsorted], [call()], [file()]).length, 0);
  assert.equal(missingRecordings([{ ...log, personal: true }], [call()], [file()]).length, 0);
  assert.equal(missingRecordings([{ ...log, log: [{ ...log.log[0]!, audio: "x" }] }], [call()], [file()]).length, 0);
});

test("merge: both sides' edits live, and removals stay removed", () => {
  const e = (id: string, text = "") => ({ id, date: "2026-12-01", channel: "call" as const, text });
  const base = person({ id: "a", log: [e("1"), e("2")], area: "Baner" });
  const out = merge3(base, { ...base, area: "Aundh", log: [e("2"), e("3")], updatedAt: 5 }, { ...base, email: "a@b.c", log: [e("1"), e("2", "new"), e("4")], updatedAt: 9 });
  assert.deepEqual([out.area, out.email, out.log.map((x) => x.id + x.text)], ["Aundh", "a@b.c", ["2new", "4", "3"]]);
  assert.equal(merge3(base, { ...base, area: "Mine", updatedAt: 9 }, { ...base, area: "Theirs", updatedAt: 5 }).area, "Mine");
});

test("merge: notes written on both sides are both kept, and order changes on one side stay", () => {
  const base = person({ id: "a", about: "Tall\nQuiet", phones: ["1", "2"] });
  const out = merge3(base, { ...base, about: "Tall\nLikes gardens", updatedAt: 9 }, { ...base, about: "Tall\nQuiet\nHas two sons", phones: ["2", "1"], updatedAt: 5 });
  assert.equal(out.about, "Tall\nLikes gardens\nHas two sons"); assert.deepEqual(out.phones, ["2", "1"]);
});

test("transcripts: a device whose app does not know them cannot wipe them, and the server gets them back", () => {
  const e = { id: "1", date: "2026-12-01", channel: "call" as const, text: "", audio: "clip" }, full = { ...e, transcript: "Two shops" };
  const base = person({ id: "a", log: [full], updatedAt: 1 }), old = { ...base, area: "Aundh", log: [e], updatedAt: 9 };
  const { changed } = receive([base], new Map([["a", { id: "a", rev: 1, body: base }]]), [{ id: "a", rev: 2, body: old }]);
  assert.deepEqual([changed[0]!.area, changed[0]!.log], ["Aundh", [full]]);
  assert.equal(outgoing(changed, new Map([["a", { id: "a", rev: 2, body: old }]])).length, 1);
  assert.deepEqual(mergeCopies(base, old).log, [full]);
  assert.deepEqual(merge3(base, base, { ...old, log: [] }).log, [], "a removed conversation stays removed");
});

test("transcripts stay out of search, exports and what Whis and other systems read", () => {
  const c = person({ id: "a", log: [{ id: "1", date: "2026-12-01", channel: "call", text: "Called", audio: "clip", transcript: "zebra" }] });
  assert.equal(matches(c, "zebra"), false);
  const read = look({ id: "x", name: "read_cards", input: { person_ids: ["a"] } }, [c], "2026-12-02");
  for (const out of [toGraph([c]), toCsv([c]), JSON.stringify(read)]) { assert.ok(out.includes(c.name)); assert.ok(!out.includes("zebra")); }
});

test("undo takes back its own change and leaves what came later", () => {
  const e = (id: string) => ({ id, date: "2026-12-01", channel: "call" as const, text: "" });
  const before = person({ id: "a", log: [e("1"), e("2"), e("3")] }), after = { ...before, log: [e("1"), e("3")], updatedAt: 5 };
  assert.deepEqual(merge3(after, before, after).log.map((x) => x.id), ["1", "2", "3"]);
  const later = merge3(after, before, { ...after, email: "a@b.c", log: [...after.log, e("4")], updatedAt: 9 });
  assert.equal(later.email, "a@b.c"); assert.deepEqual(later.log.map((x) => x.id).sort(), ["1", "2", "3", "4"]);
});

/** A server like server/api/sync.js: a change counts only when it was based on the latest version. */
function world() {
  const rows = new Map<string, Row>(); let rev = 0;
  return () => {
    let contacts: Contact[] = [], cursor = 0; const synced = new Map<string, Synced>();
    const put = (changed: Contact[], gone: string[] = []) => { const m = new Map(contacts.map((c) => [c.id, c])); changed.forEach((c) => m.set(c.id, c)); gone.forEach((id) => m.delete(id)); contacts = [...m.values()]; };
    const sync = () => { for (let i = 0; i < 5; i++) {
      const r = receive(contacts, synced, [...rows.values()].filter((x) => x.rev > cursor).sort((a, b) => a.rev - b.rev)); put(r.changed, r.gone); r.marks.forEach((m) => synced.set(m.id, m)); cursor = Math.max(cursor, ...[...rows.values()].map((x) => x.rev));
      let refused = false;
      for (const o of outgoing(contacts, synced)) if ((rows.get(o.id)?.rev ?? 0) === o.base) { rows.set(o.id, { id: o.id, rev: ++rev, body: structuredClone(o.body) }); synced.set(o.id, { id: o.id, rev, body: o.body }); } else refused = true;
      if (!refused) return; } };
    return { put, sync, all: () => contacts, one: () => contacts[0]! };
  };
}

test("two devices: edits meet, deletes travel, and an edit beats a delete", () => {
  const device = world(), a = device(), b = device();
  a.put([person({ id: "p" })]); a.sync(); b.sync();
  a.put([{ ...a.one(), area: "Baner", updatedAt: 2 }]); b.put([{ ...b.one(), email: "x@y.z", updatedAt: 3 }]);
  a.sync(); b.sync(); a.sync();
  assert.ok(same(a.one(), b.one())); assert.deepEqual([a.one().area, a.one().email], ["Baner", "x@y.z"]);
  b.put([], ["p"]); b.sync(); a.sync(); assert.equal(a.all().length, 0);
  a.put([person({ id: "q" })]); a.sync(); b.sync();
  a.put([], ["q"]); b.put([{ ...b.one(), name: "Kept", updatedAt: 9 }]); a.sync(); b.sync(); a.sync();
  assert.deepEqual([a.one().name, b.one().name], ["Kept", "Kept"]);
});

test("two devices that imported the same phone book do not double up, and connections follow", () => {
  const device = world(), a = device(), b = device();
  a.put([person({ id: "a1", area: "Baner" })]); a.sync();
  b.put([person({ id: "b1", about: "Likes gardens", updatedAt: 5 }), person({ id: "b2", name: "Ravi", phones: ["9111111111"], links: [{ to: "b1", kind: "works_with" }] })]);
  b.sync(); a.sync();
  assert.deepEqual(b.all().map((c) => c.id).sort(), ["a1", "b2"]);
  assert.equal(a.all().find((c) => c.id === "a1")!.about, "Likes gardens");
  assert.equal(a.all().find((c) => c.id === "b2")!.links[0]!.to, "a1");
});

test("setup: a first meeting takes the server's, then the later edit wins, and it is never deleted", () => {
  const rows = new Map<string, Row>(); let rev = 0;
  const device = (field: string, updatedAt: number) => {
    let mine: Setup = { ...templateFor("property"), field, updatedAt }; const synced = new Map<string, Synced>();
    const sync = () => { for (let i = 0; i < 2; i++) {
      const r = receiveSetup(mine, synced, [...rows.values()]); mine = r.take ?? mine; if (r.mark) synced.set(SETUP_ID, r.mark);
      for (const o of outgoingSetup(mine, synced)) if ((rows.get(o.id)?.rev ?? 0) === o.base) { rows.set(o.id, { id: o.id, rev: ++rev, body: structuredClone(o.body) }); synced.set(o.id, agreed(o, rev)); }
    } };
    return { sync, synced, field: () => mine.field, edit: (field: string, updatedAt: number) => { mine = { ...mine, field, updatedAt }; } };
  };
  const a = device("A", 100), b = device("B", 999);
  a.sync(); b.sync(); assert.equal(b.field(), "A", "the server's wins the first time, newer or not");
  a.edit("A2", 200); b.edit("B2", 300); a.sync(); b.sync(); a.sync();
  assert.deepEqual([a.field(), b.field()], ["B2", "B2"]);
  assert.equal(rev, 3, "nothing is sent back and forth");

  // The server's database went back to an older copy: the mark that forgetServer(true) leaves lets the newer edit win.
  a.edit("A3", 400); a.synced.clear(); a.synced.set(SETUP_ID, { id: SETUP_ID, rev: 0, body: null, at: -1 }); a.sync();
  assert.equal(a.field(), "A3"); b.sync(); assert.equal(b.field(), "A3");

  const got = receive([], new Map(), [...rows.values()]);
  assert.deepEqual([got.changed, got.gone, got.marks], [[], [], []], "it never becomes a person");
  assert.deepEqual(outgoing([], a.synced), []);

  rows.set(SETUP_ID, { id: SETUP_ID, rev: ++rev, body: { groups: "from a newer version" } });
  a.sync(); assert.deepEqual([a.field(), rev], ["A3", 5], "one that cannot be read is not written over");
});
