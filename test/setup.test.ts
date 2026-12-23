import { test } from "node:test";
import assert from "node:assert/strict";
import { agenda, applySetup, guess, isUnsorted, labelOf, matches, newContact, phoneKey, problemWith, setup, sidesOf } from "../src/lib/deck.ts";
import { forCrm } from "../src/lib/files.ts";
import { TEMPLATES, reviveSetup, setupProblem, slug, templateFor } from "../src/lib/setup.ts";

test("every starting point is usable and survives the trip through JSON", () => {
  assert.deepEqual(TEMPLATES.map((t) => t.id), ["property", "freelance", "sales", "recruiting", "founder", "community", "general"]);
  for (const { id, setup } of TEMPLATES) {
    assert.equal(setupProblem(setup), null, id);
    assert.deepEqual(reviveSetup(JSON.parse(JSON.stringify(setup))), setup, id);
    assert.equal(setup.groups.length, 4, id);
  }
});

test("property keeps the ids and labels that cards were sorted by", () => {
  const p = templateFor("property"), pairs = (list: { id: string; label: string }[]) => list.map((x) => `${x.id}=${x.label}`);
  assert.deepEqual(pairs(p.groups), ["demand=Buyers & tenants", "supply=Sellers & owners", "agent=Agents", "vendor=Vendors & services"]);
  assert.deepEqual(pairs(p.roles), ["buyer=Buyer", "tenant=Tenant", "investor=Investor", "seller=Seller", "landlord=Landlord", "builder=Builder", "agent=Agent", "vendor=Vendor", "professional=Legal & loans"]);
  assert.deepEqual(p.kinds.map((k) => k.id), ["residential", "commercial", "land", "rental", "sales", "interior", "renovation"]);
  assert.deepEqual([p.quietAfter, p.region], [30, "IN"]);
});

test("a setup that cannot be used is refused with a reason", () => {
  const s = templateFor("general"), wrong = (patch: object) => setupProblem({ ...s, ...patch });
  assert.match(wrong({ groups: s.groups.slice(0, 1) })!, /2 to 4 groups/);
  assert.match(wrong({ roles: s.roles.slice(2) })!, /needs 1 to 4 roles/);
  assert.match(wrong({ roles: [...s.roles, s.roles[0]] })!, /two roles/);
  assert.match(wrong({ roles: [...s.roles, { id: "x", label: "X", group: "nowhere" }] })!, /does not exist/);
  assert.match(wrong({ groups: [{ id: "personal", label: "Personal" }, ...s.groups.slice(1)] })!, /cannot be used/);
  assert.match(wrong({ quietAfter: 3 })!, /7 to 365/);
  assert.match(wrong({ region: "XX" })!, /XX/);
  assert.equal(reviveSetup({ groups: s.groups }), null);
  assert.equal(reviveSetup("junk"), null);
});

test("ids come from labels in any script", () => {
  assert.deepEqual([slug("  Legal & loans "), slug("बढ़ई काम"), slug("Ünder Writers"), slug("x".repeat(50)).length], ["legal-loans", "बढ़ई-काम", "ünder-writers", 40]);
});

test("a role or kind that people still have cannot be dropped", () => {
  applySetup(templateFor("property"));
  const buyer = newContact({ roles: ["buyer"], jobs: [{ id: "j", vertical: "land", title: "Plot", year: "" }] }), aside = newContact({ roles: ["tenant"], personal: true });
  const without = (role: string, kind = "") => ({ ...setup, roles: setup.roles.filter((r) => r.id !== role), kinds: setup.kinds.filter((k) => k.id !== kind) });
  assert.match(problemWith(without("buyer"), [buyer])!, /“Buyer”.*1 person still has/);
  assert.match(problemWith(without("", "land"), [buyer, buyer])!, /“Land”.*2 people still have/);
  assert.equal(problemWith(without("tenant"), [buyer, aside]), null);
});

test("a card whose roles vanished goes back to Sort and stays off the map and exports", () => {
  applySetup(templateFor("property"));
  const c = newContact({ roles: ["buyer"] });
  assert.equal(matches(c, "buyer"), true);
  applySetup(templateFor("recruiting"));
  assert.deepEqual([isUnsorted(c), sidesOf(c), forCrm([c]), agenda([c], "2026-12-23").quiet, c.roles], [true, [], [], [], ["buyer"]]);
  assert.equal(labelOf(setup.roles, "legal-loans"), "Legal loans");
});

test("hint words work in any script, and only as whole words where words are spaced", () => {
  const s = templateFor("property");
  applySetup({ ...s, roles: s.roles.map((r) => (r.id === "vendor" ? { ...r, words: ["बढ़ई", "水道"] } : r)) });
  const roles = (name: string) => guess(newContact({ name })).roles;
  assert.deepEqual([roles("रमेश बढ़ई"), roles("रमेश बढ़ईगिरी"), roles("田中水道店")], [["vendor"], [], ["vendor"]]);
  assert.deepEqual(guess(newContact({ name: "Amit 2BHK" })).verticals, ["residential"]);
});

test("phone numbers are read by the setup's country", () => {
  applySetup({ ...templateFor("general"), region: "SG" });
  assert.equal(phoneKey("9123 4567"), "6591234567");
  applySetup(templateFor("general"));
  assert.deepEqual([phoneKey("9123 4567"), phoneKey("650 555 1234"), phoneKey("+91 98765 43210")], [null, null, "919876543210"]);
});
