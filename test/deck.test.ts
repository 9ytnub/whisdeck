import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, agenda, allTags, applySetup, daysBetween, findSamePhone, guess, logged, matches, neighbourMap, newContact, phoneKey, place, ringOf, sayDay } from "../src/lib/deck.ts";
import { merge3 } from "../src/lib/merge.ts";
import { templateFor } from "../src/lib/setup.ts";
import { mergePeople, repoint, sweep } from "../src/lib/bulk.ts";
import { FileProblem, backupParts, forCrm, parseBackup, parseCsv, parseRows, parseVcf, planFile, planImport, planRestore, revive, toCsv, toGraph } from "../src/lib/files.ts";

applySetup(templateFor("property"));
const T = "2026-12-23";
const toBackup = async (...of: Parameters<typeof backupParts>) => (await Array.fromAsync(backupParts(...of))).join("");
const say = (date: string, channel: "call" | "note" = "call") => ({ id: date + channel, date, channel, text: "" });

test("days: month ends, wording, whole-day distance", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(daysBetween("2026-12-01", T), 22);
  assert.deepEqual([sayDay(T, T), sayDay("2026-12-24", T), sayDay("2026-12-20", T), sayDay("2026-12-28", T)], ["today", "tomorrow", "3 days ago", "in 5 days"]);
});

test("phone: spellings from phone books meet on one key", () => {
  for (const p of ["9876543210", "098765 43210", "+91 98765-43210", "\u202a+91\u00a098765\u201143210\u202c"]) assert.equal(phoneKey(p), "919876543210", p);
  assert.equal(phoneKey("139"), null);
});

test("today: due, soon and quiet do not overlap, and personal people never show", () => {
  const due = newContact({ roles: ["buyer"], next: { date: "2026-12-20", note: "" } });
  const soon = newContact({ roles: ["buyer"], next: { date: "2026-12-30", note: "" } });
  const later = newContact({ roles: ["buyer"], next: { date: "2027-03-01", note: "" } });
  const quiet = newContact({ roles: ["agent"], log: [say("2026-10-01")] });
  const never = newContact({ roles: ["agent"], log: [say(T, "note")] });
  const fresh = newContact({ roles: ["agent"], log: [say("2026-12-20")] });
  const personal = newContact({ roles: ["agent"], personal: true, next: { date: T, note: "" } });
  const a = agenda([never, later, soon, quiet, due, fresh, personal], T);
  assert.deepEqual(a, { due: [due], soon: [soon], quiet: [quiet, never] });
});

test("logging finishes a due follow-up, keeps a later one, and a note changes neither", () => {
  const due = newContact({ next: { date: T, note: "send plan" } }), later = newContact({ next: { date: "2027-01-05", note: "" } });
  assert.equal(logged(due, { date: T, channel: "call", text: "" }, null, T).next, null);
  assert.deepEqual(logged(later, { date: T, channel: "call", text: "" }, null, T).next, later.next);
  assert.deepEqual(logged(due, { date: T, channel: "note", text: "x" }, null, T).next, due.next);
  assert.equal(due.log.length, 0, "the original is not changed");
});

test("search covers words in any order, roles, history and partial numbers", () => {
  const c = newContact({ name: "Ramesh Patil", roles: ["vendor"], trade: "Carpenter", phones: ["+91 98765 43210"], log: [{ ...say(T), text: "wants 2BHK in Baner" }] });
  for (const q of ["patil ram", "carpenter", "vendor", "baner", "98765 432", "09876543210", "+91 98765"]) assert.ok(matches(c, q), q);
  for (const q of ["patil plumber", "11111"]) assert.ok(!matches(c, q), q);
});

test("names give sorting a head start without inventing roles", () => {
  assert.deepEqual(guess(newContact({ name: "Suresh Carpenter" })), { roles: ["vendor"], verticals: ["interior"] });
  assert.deepEqual(guess(newContact({ name: "Amit 2BHK buyer" })).roles, ["buyer"]);
  assert.deepEqual(guess(newContact({ name: "Priya Shah" })), { roles: [], verticals: [] });
});

test("vcf: folded lines, grouped keys, quoted-printable Hindi names, skipped photos", () => {
  const vcf = ["BEGIN:VCARD", "VERSION:2.1", "N;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:;=E0=A4=B0=E0=A4=BE=", "=E0=A4=9C;;;", "TEL;CELL:98765 43210", "END:VCARD",
    "BEGIN:VCARD", "VERSION:3.0", "FN:Neha\\, Rao", "item1.TEL;TYPE=CELL:+91 91234 56789", "TEL:02223456789", "ORG:Rao Interiors;Design", "PHOTO;ENCODING=b:AAAA", " BBBB", "NOTE:Kitchen", "  work", "ADR;TYPE=WORK:;;12 MG Road;Pune;MH;411001;India", "END:VCARD"].join("\r\n");
  const [a, b] = parseVcf(vcf);
  assert.equal(a!.name, "राज");
  assert.deepEqual([b!.name, b!.company, b!.area, b!.about, b!.phones], ["Neha, Rao", "Rao Interiors", "Pune", "Kitchen work", ["+91 91234 56789", "02223456789"]]);
});

test("csv: quoted cells, Google headers, and a clear refusal without column names", () => {
  assert.deepEqual(parseRows('a,"b ""x"", y"\r\n"line1\nline2",2\n'), [["a", 'b "x", y'], ["line1\nline2", "2"]]);
  const [g] = parseCsv("First Name,Phonetic First Name,Last Name,Phone 1 - Label,Phone 1 - Value,Organization Name\nAsha,AA,Joshi,Mobile,98765 43210 ::: 9123456789,Joshi Realty\n");
  assert.deepEqual([g!.name, g!.phones, g!.company], ["Asha Joshi", ["98765 43210", "9123456789"], "Joshi Realty"]);
  assert.throws(() => parseCsv("Ramesh,somewhere\nSuresh,else\n"), FileProblem);
});

const draft = (name: string, ...phones: string[]) => ({ name, phones, email: "", company: "", trade: "", area: "", about: "", roles: [], verticals: [] });

test("import: twice changes nothing, blanks fill, written fields stay", () => {
  const first = planImport([], [draft("Ramesh", "9876543210"), draft("Railway", "139"), draft("No number")]);
  assert.deepEqual([first.added.length, first.skipped], [2, 1]);
  const again = planImport(first.added, [draft("Ramesh", "+919876543210"), draft("Railway", "139")]);
  assert.deepEqual([again.added.length, again.updated.length, again.unchanged], [0, 0, 2]);
  const mine = newContact({ name: "Ramesh Patil", phones: ["9876543210"], company: "Patil & Co" });
  const { updated: [u] } = planImport([mine], [{ ...draft("Ramesh Broker", "9876543210", "9000000001"), company: "Other", area: "Baner" }]);
  assert.deepEqual([u!.id, u!.name, u!.company, u!.area, u!.phones.length, u!.about], [mine.id, "Ramesh Patil", "Patil & Co", "Baner", 2, "Also saved as Ramesh Broker."]);
});

test("import: two people on one office line stay two people", () => {
  const p = planImport([], [draft("Asha", "9876543210", "02223456789"), draft("Vikram", "9123456789", "02223456789")]);
  assert.equal(p.added.length, 2);
});

test("backup: restoring into an empty deck gives back exactly what was saved", async () => {
  const a = newContact({ name: "A", phones: ["02223456789"], roles: ["buyer"], log: [{ ...say(T), audio: "clip", transcript: "Two shops, by May" }], jobs: [{ id: "j", vertical: "land", title: "Plot", year: "2024" }], next: { date: T, note: "n" } });
  const b = newContact({ name: "B", phones: ["02223456789"], personal: true, links: [{ to: a.id, kind: "introduced_by" }] });
  const sound = new Uint8Array(100_000).map((_, i) => i % 256), file = await toBackup([a, b], new Map([["clip", new Blob([sound], { type: "audio/webm;codecs=opus" })]]));
  const plan = planFile("b.json", file, []);
  assert.deepEqual(plan.added, [a, b]);
  assert.equal(plan.recordings.get("clip")!.type, "audio/webm;codecs=opus");
  assert.deepEqual(new Uint8Array(await plan.recordings.get("clip")!.arrayBuffer()), sound);
  assert.equal(planFile("b.json", file, [a, b]).unchanged, 2);
});

test("backup: two devices merge, keep both histories and re-point links", () => {
  const desk = newContact({ id: "d1", name: "Ramesh", phones: ["9876543210"], log: [say("2026-12-01")], updatedAt: 1 });
  const phone = newContact({ id: "p1", name: "Ramesh Patil", phones: ["+919876543210"], log: [say("2026-12-10")], updatedAt: 2 });
  const friend = newContact({ id: "p2", name: "Asha", phones: ["9123456789"], links: [{ to: "p1", kind: "works_with" }] });
  const plan = planRestore([desk], [phone, friend]);
  assert.deepEqual([plan.updated[0]!.id, plan.updated[0]!.name, plan.updated[0]!.log.length], ["d1", "Ramesh Patil", 2]);
  assert.deepEqual(plan.added[0]!.links, [{ to: "d1", kind: "works_with" }]);
});

test("backup: without recordings it is still a whole file, and unused recordings are left out", async () => {
  assert.equal(planFile("b.json", await toBackup([newContact({ name: "A", phones: ["9876543210"] })], new Map()), []).added.length, 1);
  const a = newContact({ name: "A", log: [{ ...say(T), audio: "one" }] }), sound = new Blob(["x"], { type: "audio/webm" }), file = await toBackup([a], new Map([["one", sound], ["two", sound]]));
  assert.deepEqual([...parseBackup(file).recordings.keys()], ["one"]);
});

test("restoring over a fresh phone import keeps everything that was written, and a second time changes nothing", () => {
  const sorted = newContact({ id: "old", name: "Ramesh Patil", phones: ["9876543210"], roles: ["buyer"], verticals: ["land"], email: "r@p.in", company: "Patil Homes", about: "Wants a corner plot", next: { date: T, note: "Call" }, log: [say(T)], updatedAt: 5 });
  const fresh = newContact({ id: "new", name: "Ramesh", phones: ["+919876543210"], company: "Patil & Sons", updatedAt: 9 });
  const [out] = planRestore([fresh], [sorted]).updated;
  assert.deepEqual([out!.id, out!.roles, out!.verticals, out!.email, out!.next?.note, out!.log.length], ["new", ["buyer"], ["land"], "r@p.in", "Call", 1]);
  for (const kept of ["Wants a corner plot", "Patil Homes", "Ramesh Patil"]) assert.ok(out!.about.includes(kept), kept);
  assert.equal(planRestore([out!], [sorted]).unchanged, 1);
  assert.equal(planRestore([fresh], [{ ...sorted, roles: [], personal: true }]).updated[0]!.personal, true);
  assert.equal(planRestore([{ ...fresh, roles: ["agent"] }], [{ ...sorted, roles: [], personal: true }]).updated[0]!.personal, false);
});

test("text a database would refuse is cleaned", () => {
  assert.equal(revive({ ...newContact(), name: "A\0sha \ud83d", about: "ok \u{1f600}" })!.name, "Asha \ufffd");
  assert.equal(revive({ ...newContact(), about: "ok \u{1f600}" })!.about, "ok \u{1f600}");
});

test("backup: junk is refused in plain words and unknown fields are dropped", () => {
  assert.throws(() => planFile("x.json", "{oops", []), /damaged/);
  assert.throws(() => planFile("x.json", '{"format":"network-deck/backup","version":9,"contacts":[]}', []), /newer version/);
  assert.throws(() => planFile("x.json", toGraph([]), []), /CRM export/);
  const { contacts: [c], recordings } = parseBackup('{"format":"network-deck/backup","version":1,"recordings":{"a":"data:text/html;base64,PGI+","b":"javascript:1","c":7},"contacts":[{"id":"1","roles":["king","buyer"],"evil":1,"next":{"date":"soon"}},{"name":"no id"},null]}');
  assert.deepEqual([c!.roles, c!.next, "evil" in c!], [["king", "buyer"], null, false]);
  assert.equal(recordings.size, 0);
});

test("crm export: business people only, no dangling links, introductions point outward", () => {
  const a = newContact({ id: "a", name: "A", phones: ["9876543210"], roles: ["agent"] });
  const b = newContact({ id: "b", name: "B", roles: ["buyer"], links: [{ to: "a", kind: "introduced_by" }, { to: "p", kind: "family" }, { to: "gone", kind: "family" }] });
  const p = newContact({ id: "p", name: "Mum", roles: ["buyer"], personal: true }), u = newContact({ id: "u", name: "Unsorted" });
  const g = JSON.parse(toGraph([a, b, p, u]));
  assert.deepEqual(g.nodes.map((n: { id: string }) => n.id), ["a", "b"]);
  assert.deepEqual(g.nodes[0].phones, ["+919876543210"]);
  assert.deepEqual(g.edges, [{ from: "a", to: "b", relation: "introduced" }]);
  assert.equal(forCrm([a, b, p, u]).length, 2);
});

test("csv export: formulas are defused, phones keep their plus, and it imports back", () => {
  const c = newContact({ name: "=HYPERLINK(1)", phones: ["9876543210"], roles: ["professional"], verticals: ["land"], about: 'said "yes", twice' });
  const out = toCsv([c]);
  assert.ok(out.includes("'=HYPERLINK(1),+919876543210,"));
  const { updated: [u] } = planFile("a.csv", out, [newContact({ phones: ["9876543210"] })]);
  assert.deepEqual([u!.roles, u!.verticals, u!.about], [["professional"], ["land"], 'said "yes", twice']);
});

test("connections show from both ends", () => {
  const a = newContact({ id: "a" }), b = newContact({ id: "b", links: [{ to: "a", kind: "introduced_by" }] });
  const m = neighbourMap([a, b]);
  assert.deepEqual([m.get("b")![0]!.label, m.get("a")![0]!.label], ["Introduced by", "Introduced"]);
});

test("map: every person gets a spot inside their slice, and spots do not overlap", () => {
  for (const n of [1, 2, 7, 60, 900]) {
    const { points, gap } = place(n, 370, 480, 0, Math.PI / 2);
    assert.equal(points.length, n);
    for (const p of points) { const r = Math.hypot(p.x, p.y); assert.ok(r > 370 && r < 480 && p.x > 0 && p.y > 0); }
    if (n <= 60) for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) assert.ok(Math.hypot(points[i]!.x - points[j]!.x, points[i]!.y - points[j]!.y) > gap * 0.6);
  }
  assert.deepEqual([ringOf(newContact({ log: [say(T)] }), T), ringOf(newContact(), T)], [0, 3]);
});

test("duplicate check ignores the person being edited", () => {
  const c = newContact({ phones: ["9876543210"] });
  assert.equal(findSamePhone([c], ["+91 9876543210"])?.id, c.id);
  assert.equal(findSamePhone([c], ["9876543210"], c.id), undefined);
  assert.equal(findSamePhone([c], []), undefined);
});

test("merge: one card keeps every number, note and connection, and points to nobody twice", () => {
  const a = newContact({ id: "a", name: "Asha", phones: ["9876543210"], roles: ["buyer"], log: [say(T)], links: [{ to: "b", kind: "family" }, { to: "z", kind: "works_with" }], about: "Tall" });
  const b = newContact({ id: "b", name: "Asha K", phones: ["+91 98765 43210", "9111111111"], roles: ["agent"], company: "Key Homes", log: [say("2026-12-01")], links: [{ to: "z", kind: "works_with" }], about: "Likes gardens", next: { date: T, note: "Call" } });
  const z = newContact({ id: "z", links: [{ to: "a", kind: "introduced_by" }, { to: "b", kind: "introduced_by" }] }), other = newContact({ id: "o" });
  const { changed, gone } = mergePeople([a, b, z, other], "a", ["a", "b"]), [m, zz] = changed;
  assert.deepEqual(gone, ["b"]); assert.equal(changed.length, 2);
  assert.deepEqual([m!.name, m!.phones.length, m!.company, m!.roles, m!.log.length, m!.next?.note], ["Asha", 2, "Key Homes", ["buyer", "agent"], 2, "Call"]);
  assert.match(m!.about, /Tall[^]*Likes gardens/); assert.deepEqual(m!.links, [{ to: "z", kind: "works_with" }]); assert.deepEqual(zz!.links, [{ to: "a", kind: "introduced_by" }]);
  const clash = mergePeople([a, { ...b, email: "b@k.in", phones: b.phones }, { ...other, email: "o@k.in", company: "Other Homes" }], "a", ["a", "b", "o"]).changed[0]!;
  assert.equal(clash.email, "b@k.in"); assert.match(clash.about, /Email on another card: o@k\.in\.[^]*Company on another card: Other Homes\./);
  assert.deepEqual(repoint([z, other], (id) => (id === "a" ? null : id)).map((c) => c.links.length), [1]);
});

test("dragging over rows: picks both ways, gives back what it leaves, and unpicks from a picked row", () => {
  const ids = ["a", "b", "c", "d", "e"], picks = (before: string[], from: number, to: number) => [...sweep(ids, new Set(before), from, to)].sort().join("");
  assert.equal(picks([], 1, 3), "bcd"); assert.equal(picks([], 3, 1), "bcd"); assert.equal(picks([], 2, 2), "c");
  assert.equal(picks(["d", "x"], 1, 2), "bcdx"); assert.equal(picks(["b", "c", "e"], 1, 3), "e");
});

test("revive keeps roles, kinds and tags it does not know, so a setup that arrives late strips nothing", () => {
  const c = revive({ id: "1", roles: ["pilot", "x".repeat(41), 7], verticals: ["aviation"], tags: [" VIP ", "vip", ""], jobs: [{ id: "j", vertical: "aviation", title: "Flight" }, { id: "k", title: "No kind" }] })!;
  assert.deepEqual([c.roles, c.verticals, c.tags, c.jobs.map((j) => j.vertical)], [["pilot"], ["aviation"], ["vip"], ["aviation", ""]]);
  assert.deepEqual(revive({ id: "old" })!.tags, []);
  assert.equal(revive({ id: "@setup" }), null);
});

test("an old network-deck backup opens, and brings the property setup its cards were made with", () => {
  const plan = planFile("network-deck-backup.json", '{"format":"network-deck/backup","version":1,"contacts":[{"id":"1","name":"A","roles":["buyer"]}]}', []);
  assert.deepEqual([plan.added[0]!.roles, plan.added[0]!.tags, plan.setup!.roles[0]!.id, plan.setup!.updatedAt], [["buyer"], [], "buyer", 1]);
});

test("backup: the setup travels inside", async () => {
  const mine = { ...templateFor("sales"), updatedAt: 7 };
  assert.deepEqual(planFile("b.json", await toBackup([], new Map(), new Date(), mine), []).setup, mine);
  assert.equal(planFile("b.json", await toBackup([], new Map()), []).setup, null);
});

test("tags: both sides' additions and removals meet, and joined cards keep them all", () => {
  const base = newContact({ id: "a", tags: ["old", "pune"], updatedAt: 1 });
  assert.deepEqual(merge3(base, { ...base, tags: ["pune", "vip"], updatedAt: 2 }, { ...base, tags: ["old", "pune", "expo"], updatedAt: 3 }).tags.sort(), ["expo", "pune", "vip"]);
  const before = { ...base, tags: undefined } as unknown as typeof base;
  assert.deepEqual(merge3(before, { ...base, tags: ["vip"], updatedAt: 2 }, { ...base, tags: [] }).tags, ["vip"], "agreed before there were tags");
  assert.deepEqual(mergePeople([base, newContact({ id: "b", tags: ["vip", "pune"] })], "a", ["a", "b"]).changed[0]!.tags, ["old", "pune", "vip"]);
  assert.deepEqual(allTags([base, newContact({ tags: ["pune"] })]).map((t) => [t.id, t.count]), [["pune", 2], ["old", 1]]);
  assert.ok(matches(base, "pune"));
});

test("tags: read from a spreadsheet and a phone export, and written back out", () => {
  const [row] = parseCsv("Name,Phone,Labels\nAsha,98765 43210,* myContacts ::: VIP; Pune\n");
  assert.deepEqual(row!.tags, ["vip", "pune"]);
  const [card] = parseVcf("BEGIN:VCARD\nFN:Asha\nTEL:9876543210\nCATEGORIES:VIP,Expo,myContacts\nEND:VCARD");
  assert.deepEqual(card!.tags, ["vip", "expo"]);
  const out = toCsv([newContact({ name: "A", phones: ["9876543210"], roles: ["buyer"], tags: ["vip", "expo"] })]);
  const [back] = parseCsv(out);
  assert.deepEqual([back!.roles, back!.tags], [["buyer"], ["vip", "expo"]]);
  assert.deepEqual(planImport([newContact({ phones: ["9876543210"], tags: ["old"] })], [row!]).updated[0]!.tags, ["old", "vip", "pune"]);
});

test("graph export carries the setup, groups, tags and strength", () => {
  const g = JSON.parse(toGraph([newContact({ name: "A", roles: ["agent", "gone"], tags: ["vip"], log: [say(T)], jobs: [{ id: "j", vertical: "land", title: "Plot", year: "" }] })], new Date(2026, 11, 23)));
  assert.deepEqual([g.format, g.version, g.field, g.groups.length, g.roles.length, g.kinds.length], ["whisdeck/graph", 1, "Property dealing", 4, 9, 7]);
  assert.deepEqual([g.nodes[0].roles, g.nodes[0].groups, g.nodes[0].tags, g.nodes[0].strength, g.work[0].kind], [["agent", "gone"], ["agent"], ["vip"], 70, "land"]);
});
