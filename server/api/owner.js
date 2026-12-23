// The dashboard. No other website can use it: there are no open headers here, and the cookie is not sent from elsewhere.
import { randomBytes, randomInt } from "node:crypto";
import { Refused, api, json, nameFrom, reply } from "../lib/api.js";
import { claudeKey, countTry, hash, isOwner, isPassword, lock, passwordIsSet, signIn, signOut, visitor } from "../lib/auth.js";
import { checkKey } from "../lib/claude.js";
import { keepSetting, query } from "../lib/db.js";
import { canKeepFiles } from "../lib/files.js";
import { versions } from "../lib/updates.js";

/** No letters or digits that look alike. Ten of them, valid for ten minutes, cannot be guessed. */
const LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ", MINUTES = 10;

async function status() {
  const { rows: devices } = await query("select id, name, made, seen from devices order by made desc");
  const { rows: agents } = await query("select id, name, made, seen from agents order by made desc");
  const { rows: [people] } = await query("select count(*)::int as n from people where body is not null and id <> '@setup'");
  const { key, state } = await claudeKey();
  return { in: true, devices, agents, people: people.n, recordings: canKeepFiles(), claude: { state, end: key?.slice(-4) }, ...versions() };
}
const withCookie = (body, cookie) => { const r = reply(body); r.headers.set("Set-Cookie", cookie); return r; };

const DO = {
  async pair() {
    const code = Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
    await query(`with old as (delete from pairings where until < now()) insert into pairings values ($1, now() + interval '${MINUTES} minutes')`, [hash(code)]);
    return { code, minutes: MINUTES };
  },
  async "remove-device"({ id }) { await query("delete from devices where id::text = $1", [String(id)]); return status(); },
  /** The token is in this one reply and nowhere else: only its hash is kept. */
  async "add-agent"({ name }) {
    const token = `whis_${randomBytes(32).toString("base64url")}`;
    await query("insert into agents (name, token) values ($1, $2)", [nameFrom(name, "Other system"), hash(token)]);
    return { token, ...(await status()) };
  },
  async "remove-agent"({ id }) { await query("delete from agents where id::text = $1", [String(id)]); return status(); },
  async "claude-key"({ key }) {
    if (typeof key !== "string" || !/^[\x21-\x7e]{10,500}$/.test(key)) return { problem: "That does not look like a Claude API key. Copy the whole key and paste it again." };
    const problem = await checkKey(key);
    if (problem) return { problem };
    await keepSetting("claude-key", lock(key));
    return status();
  },
  async "forget-claude-key"() { await query("delete from settings where key = 'claude-key'"); return status(); },
};

export default api({
  async GET(request) { return reply(!passwordIsSet() ? { in: false, setup: "password" } : isOwner(request) ? await status() : { in: false }); },

  async POST(request) {
    // Browsers say where a request comes from. The cookie alone would do, but this also stops a page from guessing passwords.
    if (!["same-origin", null].includes(request.headers.get("sec-fetch-site"))) throw new Refused(403, "bad request");
    const body = await json(request, 5000);
    if (body.do === "sign-in") {
      const clear = await countTry(`owner ${visitor(request)}`, 10, 15);
      if (!isPassword(body.password)) throw new Refused(403, "wrong password");
      await clear();
      return withCookie(await status(), signIn());
    }
    if (body.do === "sign-out") return withCookie({ in: false }, signOut());
    if (!isOwner(request)) throw new Refused(401, "signed out");
    if (!Object.hasOwn(DO, body.do)) throw new Refused(400, "bad request");
    return reply(await DO[body.do](body));
  },
}, { open: false });
