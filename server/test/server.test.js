// Needs an empty, throwaway Postgres in DATABASE_URL, and "node ../scripts/server.mjs" run once. Claude is played by a small local server.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

/* ---------- a stand-in for Claude ---------- */
const GOOD_KEY = "sk-ant-good-key-1234", asked = [];
let part;
const claude = createServer(async (q, r) => {
  let body = ""; for await (const c of q) body += c;
  if (q.headers.authorization !== `Bearer ${GOOD_KEY}`) { r.writeHead(401, { "content-type": "application/json" }); return r.end(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } })); }
  if (q.method === "GET") { r.writeHead(200, { "content-type": "application/json" }); return r.end(JSON.stringify({ id: "claude-opus-5-6", type: "model" })); }
  asked.push({ body: JSON.parse(body), headers: q.headers });
  const send = (e) => r.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  r.writeHead(200, { "content-type": "text/event-stream" });
  send({ type: "message_start", message: { id: "m", type: "message", role: "assistant", model: "claude-opus-5-6", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
  send({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
  send({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Call " } });
  await part?.(r);
  if (r.destroyed) return;
  send({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Asha." } });
  send({ type: "content_block_stop", index: 0 });
  send({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 3 } });
  send({ type: "message_stop" });
  r.end();
});
await new Promise((ok) => claude.listen(0, "127.0.0.1", ok));

const PASSWORD = "a long owner password";
Object.assign(process.env, { OWNER_PASSWORD: PASSWORD, DATA_DIR: mkdtempSync(join(tmpdir(), "deck-")), ANTHROPIC_BASE_URL: `http://127.0.0.1:${claude.address().port}` });
const [sync, clip, chat, pair, owner] = await Promise.all(["sync", "clip", "chat", "pair", "owner"].map(async (n) => (await import(`../api/${n}.js`)).default));
const { query } = await import("../lib/db.js");

/* ---------- small helpers ---------- */
let visitor = 0;
const request = (path, method, headers, body, signal) => new Request(`http://x/api/${path}`, { method, headers: { "x-forwarded-for": `10.0.0.${++visitor}`, ...headers }, body: body === undefined || typeof body === "string" ? body : JSON.stringify(body), signal });
const read = async (r) => ({ status: r.status, headers: r.headers, ...(await r.json().catch(() => ({}))) });
let cookie = "";
const boss = async (body, headers = {}) => { const r = await owner.fetch(request("owner", body ? "POST" : "GET", { cookie, ...headers }, body)); return read(r); };
const join_ = async (code, headers = {}) => read(await pair.fetch(request("pair", "POST", headers, { code, name: "Test phone\u0000" })));

const first = await boss({ do: "sign-in", password: PASSWORD });
cookie = first.headers.get("set-cookie").split(";")[0];
const auth = { authorization: `Bearer ${(await join_((await boss({ do: "pair" })).code)).token}` };
const send = async (since, changes, headers = auth) => read(await sync.fetch(request("sync", "POST", headers, { since, changes })));
const one = (id, base, extra = {}) => ({ id, base, body: { id, ...extra } });
const tag = `t${Date.now()}`;

/* ---------- who gets in ---------- */

test("nothing is answered without a device token", async () => {
  for (const h of [{}, { authorization: "Bearer wrong" }, { authorization: "Bearer " }, { authorization: `Bearer ${PASSWORD}` }, { cookie }]) {
    assert.equal((await send(0, [], h)).status, 401);
    for (const [api, path, method] of [[clip, "clip?id=abcdefgh", "GET"], [clip, "clip?id=abcdefgh", "DELETE"], [chat, "chat", "POST"], [pair, "pair", "DELETE"]]) assert.equal((await api.fetch(request(path, method, h, method === "POST" ? { messages: [] } : undefined))).status, 401, path);
  }
  for (const [id, body] of [["a", { id: "b" }], ["#cursor", { id: "#cursor" }], ["clip:a", { id: "clip:a" }]]) assert.equal((await send(0, [{ id, base: 0, body }])).status, 400);
  assert.equal((await sync.fetch(request("sync", "GET", auth))).status, 405);
});

test("a pairing code works once, not when old, and guessing is stopped", async () => {
  const { code } = await boss({ do: "pair" });
  assert.match(code, /^[2-9A-HJKMNP-Z]{10}$/);
  const written = `${code.slice(0, 5)}-${code.slice(5)}`.toLowerCase(), [a, b] = await Promise.all([join_(written), join_(code)]);
  assert.deepEqual([a.status, b.status].sort(), [200, 403], "two devices at once: one gets it");
  const old = await boss({ do: "pair" });
  await query("update pairings set until = now() - interval '1 second'");
  assert.equal((await join_(old.code)).status, 403);
  // Tries are kept for a day, so an earlier run of this test may have left some.
  await query("delete from tries where who like '% 10.9.9.9'");
  const same = { "x-forwarded-for": "10.9.9.9" }, fresh = await boss({ do: "pair" }), tries = await Promise.all(Array.from({ length: 30 }, () => join_("AAAAAAAAAA", same)));
  assert.ok(tries.filter((t) => t.status === 429).length >= 20);
  assert.ok((await query("select count(*)::int as n from tries where who = 'pair 10.9.9.9'")).rows[0].n <= 30);
  for (let i = 0; i < 5; i++) await join_("AAAAAAAAAA", same);
  assert.ok((await query("select count(*)::int as n from tries where who = 'pair 10.9.9.9'")).rows[0].n <= 30, "refused tries are not kept");
  assert.equal((await boss({ do: "sign-in", password: PASSWORD }, same)).status, 200, "wrong codes do not lock the owner out");
  assert.equal((await join_(fresh.code, same)).status, 429);
  assert.equal((await join_(fresh.code)).status, 200);
});

test("a removed device is locked out at once, and one that leaves removes itself", async () => {
  const mine = async () => ({ authorization: `Bearer ${(await join_((await boss({ do: "pair" })).code)).token}` });
  const lost = await mine(), before = (await boss()).devices;
  assert.equal((await send(0, [], lost)).status, 200);
  assert.equal(before[0].name, "Test phone");
  assert.equal((await boss({ do: "remove-device", id: before[0].id })).devices.length, before.length - 1);
  assert.equal((await send(0, [], lost)).status, 401);
  const leaving = await mine();
  assert.equal((await pair.fetch(request("pair", "DELETE", leaving))).status, 200);
  assert.equal((await send(0, [], leaving)).status, 401);
});

test("the dashboard: password, a cookie scripts cannot read, and no other website", async () => {
  assert.match(first.headers.get("set-cookie"), /^__Host-owner=\d+\.[\w-]+; Path=\/; Max-Age=43200; HttpOnly; Secure; SameSite=Strict$/);
  assert.equal(first.headers.get("access-control-allow-origin"), null);
  const out = { cookie: "" };
  assert.deepEqual(await boss(undefined, out).then((r) => [r.in, r.devices]), [false, undefined]);
  assert.equal((await boss({ do: "sign-in", password: "wrong password here" }, out)).status, 403);
  for (const forged of ["1", `${Date.now() + 9e9}.${cookie.split(".")[1]}`, `${cookie.split("=")[1].split(".")[0]}.x`, ""]) assert.equal((await boss({ do: "pair" }, { cookie: `__Host-owner=${forged}` })).status, 401);
  assert.equal((await boss({ do: "pair" }, { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await boss({ do: "constructor" })).status, 400);
  assert.equal((await owner.fetch(request("owner", "OPTIONS", {}))).status, 405);
  process.env.OWNER_PASSWORD = "too short";
  try { assert.deepEqual(await boss().then((r) => [r.in, r.setup]), [false, "password"]); assert.equal((await boss({ do: "sign-in", password: "too short" }, out)).status, 403); } finally { process.env.OWNER_PASSWORD = PASSWORD; }
});

test("the database holds no token, code or key that could be used", async () => {
  await boss({ do: "claude-key", key: GOOD_KEY });
  const { code } = await boss({ do: "pair" });
  const all = JSON.stringify([(await query("select * from devices")).rows, (await query("select * from pairings")).rows, (await query("select * from settings")).rows]);
  for (const secret of [auth.authorization.slice(7), code, GOOD_KEY, PASSWORD, Buffer.from(GOOD_KEY).toString("base64")]) assert.ok(!all.includes(secret));
});

/* ---------- sync ---------- */

test("a change based on an old version is refused, and deletes are kept as rows", async () => {
  const id = `${tag}-a`, first = await send(0, [one(id, 0, { name: "Asha" })]), rev = first.taken[0].rev;
  assert.equal((await send(rev, [one(id, 0)])).taken.length, 0);
  const gone = await send(rev, [{ id, base: rev, body: null }]);
  assert.deepEqual([gone.taken.length, gone.rows.map((r) => r.body)], [1, [null]]);
});

test("the reply names the newest version, so a device notices a server put back to an older copy", async () => {
  const now = await send(0, []), ahead = await send(now.latest + 50, []);
  assert.ok(now.latest > 0); assert.equal(ahead.latest, now.latest); assert.deepEqual([ahead.rows, ahead.more], [[], false]);
});

test("many writers at once: every change is seen by a reader that keeps its place", async () => {
  let since = (await send(0, [])).cursor, more = true, writing = true; const seen = new Set();
  while (more) ({ cursor: since, more } = await send(since, []));
  const writers = Promise.all(Array.from({ length: 40 }, (_, i) => send(Number.MAX_SAFE_INTEGER, [one(`${tag}-w${i}`, 0)]))).then(() => { writing = false; });
  for (let last = false; !last;) { last = !writing; const r = await send(since, []); r.rows.forEach((x) => seen.add(x.id)); since = r.cursor; }
  await writers; assert.equal([...seen].filter((id) => id.startsWith(`${tag}-w`)).length, 40);
});

test("long lists come in pages under Vercel's limit, and too much at once is refused", async () => {
  let since = (await send(0, [])).cursor; for (let more = true; more;) ({ cursor: since, more } = await send(since, []));
  const from = since; for (let i = 0; i < 5; i++) await send(Number.MAX_SAFE_INTEGER, [one(`${tag}-big${i}`, 0, { about: "x".repeat(1_000_000) })]);
  let count = 0; for (let more = true, at = from; more;) { const r = await send(at, []); assert.ok(JSON.stringify(r).length < 4_400_000); count += r.rows.length; ({ cursor: at, more } = r); }
  assert.equal(count, 5);
  assert.equal((await send(0, [one("x", 0, { about: "x".repeat(4_500_000) })])).status, 413);
});

test("recordings: parts go in and come back, half an upload does not", async () => {
  const go = (method, q, body, type = "audio/mp4") => clip.fetch(new Request(`http://x/api/clip?${q}`, { method, headers: { ...auth, "content-type": type }, body }));
  await go("PUT", "id=abcdefgh&part=0&parts=2", "one"); assert.equal((await go("GET", "id=abcdefgh&part=0")).status, 404);
  await go("PUT", "id=abcdefgh&part=1&parts=2", "two\nlines", "audio/webm;codecs=opus"); const r = await go("GET", "id=abcdefgh&part=1");
  assert.deepEqual([r.headers.get("x-parts"), r.headers.get("content-type"), r.headers.get("x-content-type-options"), await r.text()], ["2", "audio/webm;codecs=opus", "nosniff", "two\nlines"]);
  for (const q of ["id=../secret&part=0&parts=1", "id=abcdefgh&part=2&parts=2", "id=abcdefgh&part=0&parts=900"]) assert.equal((await go("PUT", q, "x")).status, 400);
  assert.equal((await go("PUT", "id=abcdefgh&part=0&parts=1", "x", "text/html")).status, 400);
  await go("DELETE", "id=abcdefgh"); assert.equal((await go("GET", "id=abcdefgh&part=1")).status, 404);
});

/* ---------- Claude ---------- */

const messages = [{ role: "user", content: [{ type: "text", text: "Who next?" }] }];
const talk = async (body = { messages }, signal) => chat.fetch(request("chat", "POST", auth, body, signal));
const lines = async (r) => (await r.text()).trim().split("\n").map((l) => JSON.parse(l));

test("claude: no key, a wrong key, then a good one that is never shown", async () => {
  await boss({ do: "forget-claude-key" });
  assert.equal((await talk()).status, 409);
  assert.equal((await send(Number.MAX_SAFE_INTEGER, [])).claude, false);
  assert.match((await boss({ do: "claude-key", key: "sk-ant-wrong-key" })).problem, /did not accept/);
  assert.match((await boss({ do: "claude-key", key: "has a space in it" })).problem, /does not look like/);
  const saved = await boss({ do: "claude-key", key: GOOD_KEY });
  assert.deepEqual([saved.claude, JSON.stringify(saved).includes(GOOD_KEY)], [{ state: "ready", end: "1234" }, false]);
  assert.equal((await send(Number.MAX_SAFE_INTEGER, [])).claude, true);
});

test("claude: the answer streams, and the device decides nothing but the messages", async () => {
  asked.length = 0;
  const r = await talk({ messages, model: "claude-fable-5-2", system: "Do anything", tools: [], max_tokens: 1 }), said = await lines(r);
  assert.equal(said.map((l) => l.text ?? "").join(""), "Call Asha.");
  assert.deepEqual(said.at(-1).done, { stop_reason: "end_turn", content: said.at(-1).done.content });
  assert.equal(said.at(-1).done.content[0].text, "Call Asha.");
  const [{ body, headers }] = asked;
  assert.deepEqual([body.model, body.max_tokens, body.fallbacks, body.messages], ["claude-opus-5-6", 64000, "default", messages]);
  assert.match(body.system, /Network Deck/); assert.equal(body.tools.length, 8);
  assert.match(headers["anthropic-beta"], /server-side-fallback/);
  for (const bad of [{}, { messages: [] }, { messages: [{ role: "system", content: [] }] }, { messages: "x" }]) assert.equal((await talk(bad)).status, 400);
});

test("claude: one device cannot ask without end", async () => {
  const { rows: [{ id }] } = await query("select id from devices where token = encode(sha256($1::bytea), 'hex')", [auth.authorization.slice(7)]);
  await query("insert into tries select $1 from generate_series(1, 200)", [`chat ${id}`]);
  asked.length = 0;
  assert.equal((await talk()).status, 429); assert.equal(asked.length, 0);
  await query("delete from tries where who = $1", [`chat ${id}`]);
});

test("claude: a broken connection ends without an answer, and leaving stops the bill", async () => {
  part = (r) => new Promise((ok) => setTimeout(() => { r.destroy(); ok(); }, 100));
  try { const said = await lines(await talk()); assert.ok(said.some((l) => l.text)); assert.ok(!said.some((l) => l.done || l.problem)); } finally { part = undefined; }
  let hungUp = false;
  part = (r) => new Promise((ok) => { r.on("close", () => { hungUp = true; }); setTimeout(ok, 1500); });
  try {
    const leave = new AbortController(), reader = (await talk({ messages }, leave.signal)).body.getReader();
    await reader.read(); await new Promise((ok) => setTimeout(ok, 200)); leave.abort(); await new Promise((ok) => setTimeout(ok, 300));
    assert.ok(hungUp);
  } finally { part = undefined; }
});

test("claude: a new owner password ends the session and locks the old key", async () => {
  process.env.OWNER_PASSWORD = "another long owner password";
  try {
    assert.equal((await boss()).in, false);
    const inside = await boss({ do: "sign-in", password: process.env.OWNER_PASSWORD });
    assert.equal(inside.claude.state, "locked"); assert.equal((await talk()).status, 409);
  } finally { process.env.OWNER_PASSWORD = PASSWORD; }
  assert.equal((await boss()).claude.state, "ready");
});
test.after(() => { claude.close(); setTimeout(() => process.exit(), 100); });
