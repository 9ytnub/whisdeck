import { test } from "node:test";
import assert from "node:assert/strict";
import { deviceName, readAddress } from "../src/lib/server.ts";
import { readOffer } from "../src/lib/sync.ts";

test("server address: https only, except on this same computer", () => {
  for (const [typed, is] of [
    ["deck.example.com", "https://deck.example.com"], [" https://deck.example.com/dashboard?x#y ", "https://deck.example.com"], ["deck.example.com:8443", "https://deck.example.com:8443"],
    ["localhost:8080", "http://localhost:8080"], ["http://127.0.0.1:8080", "http://127.0.0.1:8080"],
    ["http://deck.example.com", null], ["http://127.0.0.1.example.com", null], ["http://localhost@example.com", null], ["javascript:alert(1)", null], ["ftp://localhost", null], ["", null], ["two words", null],
  ] as const) assert.equal(readAddress(typed), is, typed);
});

test("pairing link: a browser connects only to the server the link was opened from", () => {
  const link = "#pair=ABCDE-FGHJK&server=https%3A%2F%2Fother.example";
  assert.deepEqual(readOffer(link, "https://mine.example", false), { code: "ABCDE-FGHJK", server: "https://mine.example" });
  assert.deepEqual(readOffer(link, "https://appassets.androidplatform.net", true), { code: "ABCDE-FGHJK", server: "https://other.example" });
  assert.equal(readOffer("#pair=A&server=http%3A%2F%2Fother.example", "x", true)?.server, "");
  assert.equal(readOffer("#server=https%3A%2F%2Fother.example", "x", true), null);
  assert.equal(readOffer("", "x", false), null);
});

test("device names the owner can tell apart", () => {
  const chrome = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36";
  assert.equal(deviceName(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome}`, false), "Chrome on Windows");
  assert.equal(deviceName(`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${chrome} Edg/149.0.0.0`, false), "Edge on Windows");
  assert.equal(deviceName(`Mozilla/5.0 (Linux; Android 16; K) ${chrome}`, false), "Chrome on Android");
  assert.equal(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1", false), "Safari on iPhone");
  assert.equal(deviceName("Mozilla/5.0 (Linux; Android 15; CPH2609 Build/AP3A.240617.008; wv) AppleWebKit/537.36 Chrome/149 Mobile", true), "Phone app, CPH2609");
  assert.equal(deviceName("", false), "Browser");
});
