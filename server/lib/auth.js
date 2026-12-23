// Who may do what. Devices and agents hold a random token each. The owner signs in to the dashboard with OWNER_PASSWORD.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { Refused } from "./api.js";
import { query, setting } from "./db.js";

/** Only this is stored of tokens and codes, so a copy of the database lets nobody in. */
export const hash = (s) => createHash("sha256").update(s).digest("hex");
const same = (a, b) => timingSafeEqual(Buffer.from(hash(a)), Buffer.from(hash(b)));

/* ---------- devices ---------- */

/** Whose token in this table came with the request, or a refusal. Notes when they were last here, at most once a minute. */
export async function holder(table, request) {
  const token = (request.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  const { rows: [found] } = token ? await query(`
    with d as (select id, seen from ${table} where token = $1),
    note as (update ${table} set seen = now() where id = (select id from d where seen is null or seen < now() - interval '1 minute'))
    select id from d`, [hash(token)]) : { rows: [] };
  if (!found) throw new Refused(401, "not connected");
  return found.id;
}
export const device = (request) => holder("devices", request);

/* ---------- limits ---------- */

/** Vercel and serve.js both write this header themselves, so a visitor cannot choose it. */
export const visitor = (request) => (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";

/** Refuses who has already tried too often. Returns what clears the count after a right answer. */
export async function countTry(who, most, minutes) {
  const recent = async () => (await query("select count(*)::int as n from tries where who = $1 and at > now() - $2 * interval '1 minute'", [who, minutes])).rows[0].n;
  // Someone over the limit leaves nothing behind, so a flood cannot fill the database.
  if (await recent() >= most) throw new Refused(429, "too many tries");
  await query("with old as (delete from tries where at < now() - interval '1 day') insert into tries values ($1)", [who]);
  // Counted again after writing it down, so sending many at once does not help.
  if (await recent() > most) throw new Refused(429, "too many tries");
  return () => query("delete from tries where who = $1", [who]);
}

/* ---------- the owner ---------- */

const password = () => process.env.OWNER_PASSWORD ?? "";
export const passwordIsSet = () => password().length >= 16;
export const isPassword = (given) => passwordIsSet() && typeof given === "string" && same(given, password());

const made = new Map();
/** A key made from the password. Slow on purpose, so each one is worked out once. */
function keyFrom(salt) {
  const id = hash(password()) + salt.toString("hex");
  if (!made.has(id)) made.set(id, scryptSync(password(), salt, 32));
  return made.get(id);
}

const HOURS = 12, COOKIE = "__Host-owner";
const sign = (until) => createHmac("sha256", keyFrom(Buffer.from("network-deck owner session"))).update(String(until)).digest("base64url");
const cookie = (value, seconds) => `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Strict`;
export const signIn = () => { const until = Date.now() + HOURS * 3_600_000; return cookie(`${until}.${sign(until)}`, HOURS * 3600); };
export const signOut = () => cookie("", 0);

/** Changing OWNER_PASSWORD ends every session. */
export function isOwner(request) {
  const [until, signature] = (request.headers.get("cookie") ?? "").split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1).split(".") ?? [];
  return passwordIsSet() && !!signature && Number(until) > Date.now() && same(signature, sign(until));
}

/* ---------- the Claude key ---------- */

/** Locked with the owner's password, which is not in the database. */
export function lock(text) {
  const salt = randomBytes(16), iv = randomBytes(12), c = createCipheriv("aes-256-gcm", keyFrom(salt), iv);
  const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return Buffer.concat([salt, iv, c.getAuthTag(), data]).toString("base64");
}
function unlock(box) {
  const b = Buffer.from(box, "base64"), c = createDecipheriv("aes-256-gcm", keyFrom(b.subarray(0, 16)), b.subarray(16, 28));
  c.setAuthTag(b.subarray(28, 44));
  try { return Buffer.concat([c.update(b.subarray(44)), c.final()]).toString("utf8"); } catch { return null; }
}
/** The key, or why there is none: "none" was ever saved, or it was "locked" with an earlier password. */
export async function claudeKey() {
  const box = passwordIsSet() ? await setting("claude-key") : null, key = box && unlock(box);
  return key ? { key, state: "ready" } : { key: null, state: box ? "locked" : "none" };
}
