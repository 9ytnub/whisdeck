import { Refused, api, bytes, reply } from "../lib/api.js";
import { device } from "../lib/auth.js";
import { CLIP_ID, canKeepFiles, clipPart, clipParts, files } from "../lib/files.js";

const MOST = 4_400_000, MOST_PARTS = 200;

async function ask(request) {
  await device(request);
  const q = new URL(request.url).searchParams, id = q.get("id") ?? "", part = Number(q.get("part") ?? 0), parts = Number(q.get("parts") ?? MOST_PARTS);
  if (!CLIP_ID.test(id) || !Number.isInteger(part) || !Number.isInteger(parts) || part < 0 || part >= parts || parts > MOST_PARTS) throw new Refused(400, "bad request");
  return { id, part, parts };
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
    const { id, part } = await ask(request), file = await clipPart(id, part, await clipParts(id));
    if (!file) throw new Refused(404, "not found");
    return new Response(file.stream, { headers: { "Content-Type": file.blob.contentType, "X-Parts": String(file.parts) } });
  },

  async DELETE(request) {
    const have = await clipParts((await ask(request)).id);
    if (have.length) await files.del(have);
    return reply({ ok: true });
  },
});
