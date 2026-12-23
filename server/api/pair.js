import { randomBytes } from "node:crypto";
import { Refused, api, json, reply } from "../lib/api.js";
import { countTry, device, hash, visitor } from "../lib/auth.js";
import { query, setting } from "../lib/db.js";

export default api({
  /** Swaps a code from the dashboard for a token that only this device knows. Each code works once. */
  async POST(request) {
    const { code, name } = await json(request, 2000), clear = await countTry(`pair ${visitor(request)}`, 10, 15);
    const plain = String(code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    const { rowCount } = await query("delete from pairings where code = $1 and until > now()", [hash(plain)]);
    if (!rowCount) throw new Refused(403, "wrong code");
    await clear();
    const token = randomBytes(32).toString("base64url");
    await query("insert into devices (name, token, seen) values ($1, $2, now())", [String(name ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 60) || "Device", hash(token)]);
    return reply({ token, server: await setting("server-id") });
  },

  /** A device that disconnects takes its own token away. */
  async DELETE(request) { await query("delete from devices where id = $1", [await device(request)]); return reply({ ok: true }); },
});
