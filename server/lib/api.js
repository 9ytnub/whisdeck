// What every address under /api shares: which methods exist, size limits, and plain errors that give nothing away.

/** Thrown to stop a request with a reason the app understands. */
export class Refused extends Error { constructor(status, reason) { super(reason); this.status = status; } }

export const reply = (body, status = 200) => Response.json(body, { status });

/** Vercel refuses a reply over 4.5 MB unless it goes out in pieces. */
export function streamed(text, type, status = 200) {
  const data = Buffer.from(text);
  let at = 0;
  return new Response(new ReadableStream({ pull(out) { if (at < data.length) out.enqueue(data.subarray(at, (at += 65_536))); else out.close(); } }), { status, headers: { "Content-Type": type } });
}

/** A name someone typed, made fit to keep and show. */
export const nameFrom = (v, otherwise) => String(v ?? "").replace(/[\u0000-\u001f]/g, "").trim().slice(0, 60) || otherwise;

/** The phone app and the deck on another address call these. A device's own token is the only way in, and no cookies are used, so any page may ask. */
const OPEN = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type", "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE", "Access-Control-Expose-Headers": "X-Parts", "Access-Control-Max-Age": "86400" };

export const api = (methods, { open = true } = {}) => ({
  async fetch(request) {
    let response;
    try {
      if (open && request.method === "OPTIONS") response = new Response(null, { status: 204 });
      else if (Object.hasOwn(methods, request.method)) response = await methods[request.method](request);
      else throw new Refused(405, "bad request");
    } catch (e) {
      if (!(e instanceof Refused)) console.error(e);
      response = e instanceof Refused ? reply({ error: e.message }, e.status) : reply({ error: "failed" }, 500);
    }
    for (const [k, v] of Object.entries({ "Cache-Control": "no-store, no-transform", "X-Content-Type-Options": "nosniff", ...(open ? OPEN : {}) })) response.headers.set(k, v);
    return response;
  },
});

/** Reads what was sent, and stops as soon as it is larger than allowed. */
export async function bytes(request, most) {
  const parts = [];
  let size = 0;
  for await (const part of request.body ?? []) { size += part.length; if (size > most) throw new Refused(413, "too large"); parts.push(part); }
  return Buffer.concat(parts);
}
export async function json(request, most) {
  const text = (await bytes(request, most)).toString("utf8");
  try { const body = JSON.parse(text); if (body && typeof body === "object") return body; } catch { /* answered below */ }
  throw new Refused(400, "bad request");
}
