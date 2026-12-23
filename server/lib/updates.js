// The version this server runs, and whether a newer one is out. GitHub is asked now and then, and nobody waits for it.
import { waitUntil } from "@vercel/functions";
import { VERSION } from "./version.js";

const FEED = "https://github.com/9ytnub/whisdeck/releases/latest/download/update.json", EVERY = 6 * 3_600_000;
let newest = "", asked = 0;

/** Compared number by number, so 1.10.0 is newer than 1.9.0. */
export function isNewer(a, b) {
  const x = a.split("."), y = b.split(".");
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const by = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0); if (by) return by > 0; }
  return false;
}

async function ask() {
  const r = await fetch(FEED, { signal: AbortSignal.timeout(5000) });
  const { version } = r.ok ? await r.json() : {};
  if (typeof version === "string" && /^\d+(\.\d+)*$/.test(version)) newest = version;
}

export function versions() {
  // Silent when it fails: no internet, or no release yet, is not a fault of this server. On Vercel, waitUntil lets it finish after the reply.
  if (Date.now() - asked >= EVERY) { asked = Date.now(); waitUntil(ask().catch(() => {})); }
  return { version: VERSION, ...(newest && isNewer(newest, VERSION) ? { latest: newest } : {}) };
}
