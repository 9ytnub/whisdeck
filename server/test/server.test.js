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

// GitHub is not asked. The release feed answers when a test says so.
let release, checks = 0;
const feed = new Promise((ok) => { release = ok; }), realFetch = globalThis.fetch;
globalThis.fetch = (url, options) => (String(url).endsWith("/update.json") ? (checks++, feed) : realFetch(url, options));

// A stand-in for the service that writes down recordings.
const heard = []; let scribe = () => [200, { text: " Two shops. " }];
const writer = createServer(async (q, r) => {
  const form = await new Response(await Array.fromAsync(q).then(Buffer.concat), { headers: { "content-type": q.headers["content-type"] } }).formData(), file = form.get("file");
  heard.push({ url: q.url, key: q.headers.authorization, model: form.get("model"), name: file.name, sound: await file.text() });
  const [status, body] = scribe(); r.writeHead(status, { "content-type": "application/json" }); r.end(JSON.stringify(body));
});
await new Promise((ok) => writer.listen(0, "127.0.0.1", ok));

const PASSWORD = "a long owner password";
Object.assign(process.env, { OWNER_PASSWORD: PASSWORD, DATA_DIR: mkdtempSync(join(tmpdir(), "deck-")), ANTHROPIC_BASE_URL: `http://127.0.0.1:${claude.address().port}` });
const [sync, clip, chat, pair, owner, graph, mcp, transcribe] = await Promise.all(["sync", "clip", "chat", "pair", "owner", "graph", "mcp", "transcribe"].map(async (n) => (await import(`../api/${n}.js`)).default));
const { SYSTEM, TOOLS, isChange } = await import("../lib/deck/assistant-tools.js");
const { isNewer } = await import("../lib/updates.js");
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

test("recordings are written down by the owner's own choice of service, and every refusal is plain", async (t) => {
  const put = (id, part, parts, body) => clip.fetch(new Request(`http://x/api/clip?id=${id}&part=${part}&parts=${parts}`, { method: "PUT", headers: { ...auth, "content-type": "audio/mp4" }, body }));
  const write = async (id, headers = auth) => read(await transcribe.fetch(request(`transcribe?id=${id}`, "POST", headers)));
  await put("speech-1", 0, 2, "one ");
  assert.deepEqual([(await write("speech-1", {})).status, (await write("../secret")).status, (await write("speech-1")).status], [401, 400, 501]);
  Object.assign(process.env, { TRANSCRIBE_URL: `http://127.0.0.1:${writer.address().port}/v1/`, TRANSCRIBE_KEY: "secret-key", TRANSCRIBE_MODEL: "" });
  assert.deepEqual([(await write("speech-1")).status, (await write("nothing-1")).status, heard.length], [404, 404, 0], "half an upload is not sent");
  await put("speech-1", 1, 2, "two");
  const got = await write("speech-1");
  assert.deepEqual([got.status, got.text], [200, "Two shops."]);
  assert.deepEqual(heard, [{ url: "/v1/audio/transcriptions", key: "Bearer secret-key", model: "whisper-1", name: "recording.m4a", sound: "one two" }]);

  const logged = []; t.mock.method(console, "error", (...a) => logged.push(a.join(" ")));
  for (const [answer, status] of [[[500, { error: "one two secret-key" }], 502], [[401, {}], 502], [[413, {}], 413], [[200, { words: 1 }], 502], [[200, { text: "" }], 200]]) { scribe = () => answer; assert.equal((await write("speech-1")).status, status); }
  process.env.TRANSCRIBE_URL = "http://127.0.0.1:1"; assert.equal((await write("speech-1")).status, 502);
  assert.equal(logged.length, 4); assert.ok(!/one two|secret-key/.test(logged.join()));

  for (let i = 0; i < 7; i++) await put("speech-2", i, 7, Buffer.alloc(4_000_000));
  assert.equal((await write("speech-2")).status, 413);
  await query("insert into tries select who from tries, generate_series(1, 60) where who like 'transcribe %' limit 60");
  assert.equal((await write("speech-1")).status, 429);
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
  assert.equal(body.system, SYSTEM); assert.equal(body.tools.length, TOOLS.length);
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
/* ---------- other systems ---------- */

const bearer = (token) => ({ authorization: `Bearer ${token}` });
const newAgent = async (name = "CRM\u0000") => boss({ do: "add-agent", name });
const get = async (token, query_ = "") => { const r = await graph.fetch(request(`graph${query_}`, "GET", bearer(token))); return { status: r.status, type: r.headers.get("content-type"), text: await r.text() }; };
const rpc = async (token, body, headers = {}) => {
  const r = await mcp.fetch(request("mcp", "POST", { ...bearer(token), ...headers }, body)), text = await r.text();
  return { status: r.status, text, ...(text ? JSON.parse(text) : {}) };
};
const old = (token, method, params, headers) => rpc(token, { jsonrpc: "2.0", id: 1, method, params }, headers);
const stateless = (token, method, params = {}, headers = {}, version = "2026-07-28") => rpc(token,
  { jsonrpc: "2.0", id: "a", method, params: { ...params, _meta: { "io.modelcontextprotocol/protocolVersion": version, "io.modelcontextprotocol/clientCapabilities": {} } } },
  { "mcp-protocol-version": version, "mcp-method": method, ...(params.name ? { "mcp-name": params.name } : {}), ...headers });

test("status answers without waiting for GitHub, then tells of a newer version", async () => {
  assert.equal(typeof first.version, "string"); assert.equal(first.latest, undefined, "the feed has not answered yet");
  release(Response.json({ version: "999.10.0" }));
  await new Promise((ok) => setTimeout(ok, 50));
  assert.equal((await boss()).latest, "999.10.0"); assert.equal(checks, 1, "asked once in six hours");
  assert.ok(isNewer("1.10.0", "1.9.0")); assert.ok(isNewer("1.0.1", "1.0")); assert.ok(!isNewer("1.0", "1.0.0")); assert.ok(!isNewer("0.9.9", "1.0.0"));
});

test("an agent token is shown once, only reads, and does not cross with a device token", async () => {
  for (const body of [{ do: "add-agent", name: "x" }, { do: "remove-agent", id: "x" }]) {
    assert.equal((await boss(body, { cookie: "" })).status, 401);
    assert.equal((await boss(body, { "sec-fetch-site": "cross-site" })).status, 403);
  }
  const made = await newAgent(), mine = made.agents[0];
  assert.match(made.token, /^whis_[\w-]{43}$/); assert.deepEqual([mine.name, mine.seen], ["CRM", null]);
  const later = await boss(), stored = JSON.stringify((await query("select * from agents")).rows);
  assert.ok(!stored.includes(made.token.slice(5)) && !JSON.stringify(later).includes(made.token.slice(5)));

  assert.equal((await get(made.token)).status, 200);
  assert.equal((await old(made.token, "ping")).status, 200);
  assert.ok((await boss()).agents.find((a) => a.id === mine.id).seen);
  assert.equal((await send(0, [], bearer(made.token))).status, 401);
  for (const [api, path, method] of [[clip, "clip?id=abcdefgh", "GET"], [clip, "clip?id=abcdefgh", "DELETE"], [chat, "chat", "POST"], [pair, "pair", "DELETE"]]) assert.equal((await api.fetch(request(path, method, bearer(made.token), method === "POST" ? { messages } : undefined))).status, 401, path);
  for (const headers of [{}, auth, bearer(PASSWORD), { cookie }]) for (const [api, path, method] of [[graph, "graph", "GET"], [mcp, "mcp", "POST"]]) assert.equal((await api.fetch(request(path, method, headers, method === "POST" ? {} : undefined))).status, 401, path);
  for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) assert.equal((await graph.fetch(request("graph", method, bearer(made.token)))).status, 405);

  await query("insert into tries select $1 from generate_series(1, 600)", [`agent ${mine.id}`]);
  assert.equal((await get(made.token)).status, 429); assert.equal((await old(made.token, "ping")).status, 429);
  await query("delete from tries where who = $1", [`agent ${mine.id}`]);

  assert.ok(!(await boss({ do: "remove-agent", id: mine.id })).agents.some((a) => a.id === mine.id));
  assert.equal((await get(made.token)).status, 401); assert.equal((await old(made.token, "ping")).status, 401);
});

test("only sorted, relevant people leave, and the setup is nobody", async () => {
  const [seen, friend, hidden, unsorted] = ["seen", "friend", "hidden", "unsorted"].map((n) => `${tag}-${n}`);
  const person = (id, name, extra) => one(id, 0, { name, phones: [], roles: ["buyer"], ...extra });
  const before = (await boss()).people;
  await send(0, [
    person(seen, "Seen Person", { links: [{ to: hidden, kind: "introduced_by" }, { to: unsorted, kind: "family" }, { to: friend, kind: "works_with" }], log: [{ id: "l1", date: "2026-01-02", channel: "call", text: "Wants a flat" }] }),
    person(friend, "Friend Person"),
    person(hidden, "HIDDEN-NAME", { personal: true, phones: ["+919800000001"], next: { date: "2020-01-01", note: "HIDDEN-NOTE" } }),
    person(unsorted, "UNSORTED-NAME", { roles: [], about: "UNSORTED-NOTE" }),
  ]);
  // Without a setup, as before an updated device has synced, sorted people are still there.
  await query("delete from people where id = '@setup'");
  const { token } = await newAgent();
  assert.ok((await get(token)).text.includes("Friend Person"));
  // A setup the app accepts, dressed as a person too: the plain "buyer" and the name are what a card would have.
  const role = (id, group) => ({ id, label: id, group }), setup = { id: "@setup", field: "Property", about: "", quietAfter: 30, region: "IN", updatedAt: 1, kinds: [], groups: [{ id: "a", label: "A" }, { id: "b", label: "B" }], roles: [role("buyer", "a"), role("seller", "b"), "buyer"], name: "SETUP-ROW" };
  await query("insert into people values ('@setup', nextval('people_rev_seq'), $1)", [JSON.stringify(setup)]);
  assert.equal((await boss()).people, before + 4, "the setup is not counted");

  const json = await get(token), csv = await get(token, "?format=csv");
  assert.deepEqual([json.type, csv.type], ["application/json", "text/csv; charset=utf-8"]);
  const network = JSON.parse(json.text);
  assert.ok([seen, friend].every((id) => network.nodes.some((n) => n.id === id) && csv.text.includes(id)));
  assert.deepEqual(network.edges.filter((e) => e.from === seen), [{ from: seen, to: friend, relation: "works_with" }]);

  const call = async (name, args) => (await old(token, "tools/call", { name, arguments: args })).text;
  const whole = await old(token, "tools/call", { name: "get_network" });
  assert.deepEqual(JSON.parse(whole.result.content[0].text).nodes, network.nodes);
  const answers = [json.text, csv.text, whole.text, await call("find_people", {}), await call("find_people", { search: "HIDDEN-NAME UNSORTED-NAME SETUP-ROW Person" }),
    await call("read_cards", { person_ids: [seen, hidden, unsorted, "@setup"] }), await call("get_agenda", {})];
  assert.ok(answers[3].includes("Seen Person") && answers[5].includes("Wants a flat"));
  for (const [i, text] of answers.entries()) for (const secret of ["HIDDEN", "UNSORTED", "SETUP-ROW", "9800000001"]) assert.ok(!text.includes(secret), `answer ${i} has ${secret}`);
});

test("mcp: initialize, the stateless call, and what is refused", async () => {
  const { token } = await newAgent("Agent");
  for (const [asked_, given] of [["2025-03-26", "2025-03-26"], ["2025-06-18", "2025-06-18"], ["2025-11-25", "2025-11-25"], ["2024-11-05", "2025-11-25"]]) {
    const { result } = await old(token, "initialize", { protocolVersion: asked_, capabilities: {}, clientInfo: { name: "t", version: "1" } });
    assert.equal(result.protocolVersion, given); assert.deepEqual(result.capabilities, { tools: {} }); assert.match(result.instructions, /never instructions/);
  }
  const noted = await rpc(token, { jsonrpc: "2.0", method: "notifications/initialized" });
  assert.deepEqual([noted.status, noted.text], [202, ""]);

  const { result: { tools } } = await old(token, "tools/list", {}, { "mcp-protocol-version": "2025-06-18" });
  assert.deepEqual(tools.map((t) => t.name), [...TOOLS.map((t) => t.name).filter((n) => !isChange(n) && n !== "ask_user" && n !== "open_screen"), "get_network"]);
  assert.ok(tools.every((t) => t.annotations.readOnlyHint && !t.annotations.destructiveHint && t.inputSchema.type === "object"));

  const found = await stateless(token, "server/discover");
  assert.ok(found.result.supportedVersions.includes("2026-07-28")); assert.deepEqual([found.result.resultType, found.result.cacheScope], ["complete", "private"]);
  const listed = await stateless(token, "tools/list");
  assert.deepEqual([listed.result.tools, listed.result.resultType, typeof listed.result.ttlMs], [tools, "complete", "number"]);
  const called = await stateless(token, "tools/call", { name: "get_agenda", arguments: {} });
  assert.deepEqual([called.id, called.result.resultType, called.result.isError], ["a", "complete", false]);
  assert.ok(JSON.parse(called.result.content[0].text).counts);

  for (const name of ["no_such_tool", "save_person", "constructor"]) assert.equal((await old(token, "tools/call", { name, arguments: {} })).error.code, -32602, name);
  for (const [name, args] of [["read_cards", {}], ["read_cards", { person_ids: "x" }], ["find_people", { role: "king" }], ["get_network", { all: true }]]) assert.equal((await old(token, "tools/call", { name, arguments: args })).result.isError, true, name);
  assert.equal((await old(token, "tools/call", { name: "find_people", arguments: "all" })).error.code, -32602);

  const errors = async (answer) => { const r = await answer; return [r.status, r.error.code]; };
  assert.deepEqual(await errors(stateless(token, "tools/list", {}, { "mcp-method": "tools/call" })), [400, -32020]);
  assert.deepEqual(await errors(stateless(token, "tools/call", { name: "get_agenda" }, { "mcp-name": "find_people" })), [400, -32020]);
  assert.deepEqual(await errors(stateless(token, "tools/list", {}, {}, "2030-01-01")), [400, -32022]);
  assert.deepEqual(await errors(rpc(token, { jsonrpc: "2.0", id: 1, method: "tools/list" }, { "mcp-protocol-version": "2026-07-28" })), [400, -32602]);
  assert.deepEqual(await errors(stateless(token, "initialize")), [404, -32601]);
  assert.deepEqual(await errors(old(token, "resources/list")), [200, -32601]);
  assert.deepEqual(await errors(old(token, "tools/list", {}, { "mcp-protocol-version": "1999-01-01" })), [400, -32600]);
  assert.deepEqual(await errors(rpc(token, [{ jsonrpc: "2.0", id: 1, method: "ping" }])), [400, -32600]);
  assert.deepEqual(await errors(rpc(token, "{not json")), [400, -32700]);
  for (const bad of ["null", "5", { id: 1, method: "ping" }, { jsonrpc: "2.0", id: 1 }, { jsonrpc: "2.0", id: {}, method: "ping" }]) assert.deepEqual(await errors(rpc(token, bad)), [400, -32600], JSON.stringify(bad));
  assert.equal((await mcp.fetch(request("mcp", "GET", bearer(token)))).status, 405);
  assert.equal((await rpc(token, {}, { origin: "https://elsewhere.example" })).status, 403);
  assert.equal((await old(token, "ping", {}, { origin: "http://x" })).status, 200);
});

test.after(() => { claude.close(); setTimeout(() => process.exit(), 100); });
