import { Refused, api, reply } from "../lib/api.js";
import { countTry, device } from "../lib/auth.js";
import { CLIP_ID, clipPart, clipParts } from "../lib/files.js";

/** The most that OpenAI takes. MOST_TEXT: hours of speech, and still small enough for the card it is kept on to sync. */
const MOST = 25_000_000, MOST_TEXT = 200_000, LONGEST = 280_000;
/** Services tell the kind of sound from the file's name. */
const ENDINGS = { mpeg: "mp3", mp4: "m4a", "x-m4a": "m4a", aac: "m4a", "x-wav": "wav", "3gpp": "3gp" };

async function sound(id) {
  const have = await clipParts(id), data = [];
  let type = "", size = 0;
  for (let i = 0, count = 1; i < count; i++) {
    const part = await clipPart(id, i, have);
    if (!part) throw new Refused(404, "not found");
    ({ parts: count } = part); type ||= part.blob.contentType;
    for await (const piece of part.stream) { size += piece.length; if (size > MOST) throw new Refused(413, "too large"); data.push(piece); }
  }
  return new Blob(data, { type });
}

/** What goes wrong is logged without the sound, the words or the key. */
const failed = (why) => { console.error("A recording could not be written down:", why); return new Refused(502, "transcription failed"); };

export default api({
  /** Takes ?id= of a recording that is already here. Answers { text }, which is empty when nobody speaks. Nothing is kept. */
  // shortcut: nothing is sent while the service works, so a proxy that drops quiet connections cuts off long calls. Send signs of life as chat.js does if that happens.
  async POST(request) {
    const who = await device(request), id = new URL(request.url).searchParams.get("id") ?? "";
    if (!CLIP_ID.test(id)) throw new Refused(400, "bad request");
    const { TRANSCRIBE_URL: address, TRANSCRIBE_KEY: key, TRANSCRIBE_MODEL: model } = process.env;
    if (!address) throw new Refused(501, "no transcription service");
    await countTry(`transcribe ${who}`, 60, 60);

    const file = await sound(id), form = new FormData(), kind = file.type.match(/^audio\/([\w.+-]+)/)?.[1] ?? "mpeg";
    form.set("file", file, `recording.${ENDINGS[kind] ?? kind}`);
    form.set("model", model || "whisper-1");
    form.set("response_format", "json");
    let r, said;
    try {
      r = await fetch(`${address.replace(/\/+$/, "")}/audio/transcriptions`, { method: "POST", body: form, headers: key ? { authorization: `Bearer ${key}` } : {}, signal: AbortSignal.any([request.signal, AbortSignal.timeout(LONGEST)]) });
      said = r.ok ? await r.json() : await r.body?.cancel();
    } catch (e) { throw failed(e.cause?.code ?? e.name); }
    if (r.status === 413) throw new Refused(413, "too large");
    if (!r.ok) throw failed(`the service answered ${r.status}`);
    if (typeof said?.text !== "string" || said.text.length > MOST_TEXT) throw failed("the service's answer has no text, or far too much");
    return reply({ text: said.text.trim() });
  },
});
