import { Refused, api, json } from "../lib/api.js";
import { claudeKey, countTry, device } from "../lib/auth.js";
import { explain, isRefusal, talk } from "../lib/claude.js";

/** Thinking can be silent for minutes. A sign of life this often keeps phones and proxies from hanging up. */
const PULSE = 10_000, MOST = 4_400_000;
const isMessage = (m) => (m?.role === "user" || m?.role === "assistant") && Array.isArray(m.content);

export default api({
  /**
   * Takes { messages }. Answers one JSON line at a time: { text } as it is written, {} as a sign of life,
   * then { done: { stop_reason, content } } or { problem }. A reply that ends without either was cut off.
   */
  async POST(request) {
    const id = await device(request);
    const { messages } = await json(request, MOST);
    if (!Array.isArray(messages) || !messages.length || messages.length > 1000 || !messages.every(isMessage)) throw new Refused(400, "bad request");
    const { key } = await claudeKey();
    if (!key) throw new Refused(409, "no claude key");

    // One question can take several requests. Nobody asks this much by hand, so a lost phone cannot spend without end.
    await countTry(`chat ${id}`, 200, 60);

    const answer = talk(key, messages), encoder = new TextEncoder();
    // Someone who leaves should not go on paying for the answer.
    const stop = () => answer.abort();
    request.signal.addEventListener("abort", stop);
    let pulse, begun = false;
    return new Response(new ReadableStream({
      async start(out) {
        const send = (line) => { try { out.enqueue(encoder.encode(`${JSON.stringify(line)}\n`)); } catch { stop(); } };
        pulse = setInterval(() => send({}), PULSE);
        send({});
        answer.on("connect", () => { begun = true; });
        answer.on("text", (text) => send({ text }));
        try { const { stop_reason, content } = await answer.finalMessage(); send({ done: { stop_reason, content } }); }
        catch (e) { if (isRefusal(e, begun)) send({ problem: explain(e) }); else console.error("An answer was cut off:", e.message); }
        finally { clearInterval(pulse); try { out.close(); } catch { /* the reader has already left */ } }
      },
      cancel() { clearInterval(pulse); stop(); },
    }), { headers: { "Content-Type": "application/x-ndjson", "X-Accel-Buffering": "no" } });
  },
});
