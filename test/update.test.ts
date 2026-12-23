import { test } from "node:test";
import assert from "node:assert/strict";

// A stand-in for the page inside the Android app.
const asked: string[] = [], saved = new Map<string, string>();
const app = { version: () => "1.0.0", checkUpdate: () => void asked.push("check"), installUpdate: () => void asked.push("install") };
const page = Object.assign(new EventTarget(), { DeckPhone: app as Partial<typeof app> });
const screen = Object.assign(new EventTarget(), { visibilityState: "visible" });
Object.defineProperties(globalThis, {
  window: { value: page }, document: { value: screen },
  localStorage: { value: { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) } },
});

const { canUpdate, checkForUpdate, installUpdate, keepUpdated, updateNow } = await import("../src/lib/update.ts");

const answer = (value: object) => page.dispatchEvent(new CustomEvent("deckphone", { detail: { kind: "update", value: JSON.stringify(value) } }));
const comeBack = () => screen.dispatchEvent(new Event("visibilitychange"));

test("updates: looks on opening, waits after 'none', and keeps offering a version that is waiting", () => {
  const stop = keepUpdated();
  assert.deepEqual(asked.splice(0), ["check"]);
  answer({ state: "failed" });
  assert.deepEqual(updateNow(), { newer: "", busy: "", note: "" }, "a look nobody asked for fails quietly");
  comeBack();
  assert.deepEqual(asked.splice(0), ["check"], "and is tried again");
  answer({ state: "none" });
  comeBack();
  assert.deepEqual(asked, [], "not again for 12 hours");
  saved.set("deck:update-checked", String(Date.now() - 13 * 3_600_000));
  comeBack();
  answer({ state: "ready", version: "1.2.0" });
  assert.equal(updateNow().newer, "1.2.0");
  stop();
  asked.length = 0;
});

test("updates: asking, installing, walking away and failing", () => {
  checkForUpdate();
  assert.equal(updateNow().busy, "checking");
  answer({ state: "failed" });
  assert.equal(updateNow().note, "unchecked");
  installUpdate();
  installUpdate();
  assert.deepEqual(asked.splice(0), ["check", "install"], "one install at a time");
  answer({ state: "ready", version: "1.2.0" });
  assert.deepEqual(updateNow(), { newer: "1.2.0", busy: "", note: "" }, "cancelled: offered again");
  installUpdate();
  answer({ state: "failed" });
  assert.deepEqual(updateNow(), { newer: "1.2.0", busy: "", note: "failed" });
  asked.length = 0;
});

test("updates: an app from before them is left alone", () => {
  page.DeckPhone = {};
  assert.equal(canUpdate(), false);
  keepUpdated()();
  checkForUpdate();
  installUpdate();
  assert.deepEqual(asked, []);
});
