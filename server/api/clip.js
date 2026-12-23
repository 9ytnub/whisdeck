import { Refused, api, bytes, reply } from "../lib/api.js";
import { device } from "../lib/auth.js";
import { canKeepFiles, files } from "../lib/files.js";

// Recordings travel in parts, because Vercel refuses requests over 4.5 MB. Each part is one private file: clips/<id>/<part>-<parts>.
const ID = /^[A-Za-z0-9-]{8,80}$/, MOST = 4_400_000, MOST_PARTS = 200;

async function ask(request) {
  await device(request);
  const q = new URL(request.url).searchParams, id = q.get("id") ?? "", part = Number(q.get("part") ?? 0), parts = Number(q.get("parts") ?? MOST_PARTS);
  if (!ID.test(id) || !Number.isInteger(part) || !Number.isInteger(parts) || part < 0 || part >= parts || parts > MOST_PARTS) throw new Refused(400, "bad request");
  const kept = async () => (await files.list({ prefix: `clips/${id}/`, limit: 1000 })).blobs.map((b) => b.pathname);
  return { id, part, parts, kept };
}

export default api({
  async PUT(request) {
    const { id, part, parts } = await ask(request);
    if (!canKeepFiles()) throw new Refused(501, "no place for recordings");
    const type = request.headers.get("content-type") ?? "";
    if (!/^audio\/[\w.+-]+(;[\w=.," +-]*)?$/.test(type)) throw new Refused(400, "bad request");
    await files.put(`clips/${id}/${part}-${parts}`, await bytes(request, MOST), { access: "private", contentType: type, addRandomSuffix: false, allowOverwrite: true });
    return reply({ ok: true });
  },

  /** One part. The reply says how many there are. Missing or half-uploaded recordings are 404. */
  async GET(request) {
    const { id, part, kept } = await ask(request), have = await kept(), parts = Number(have[0]?.split("-").at(-1) ?? 0);
    const file = parts && have.length >= parts && part < parts ? await files.get(`clips/${id}/${part}-${parts}`, { access: "private" }) : null;
    if (file?.statusCode !== 200) throw new Refused(404, "not found");
    return new Response(file.stream, { headers: { "Content-Type": file.blob.contentType, "X-Parts": String(parts) } });
  },

  async DELETE(request) {
    const have = await (await ask(request)).kept();
    if (have.length) await files.del(have);
    return reply({ ok: true });
  },
});
