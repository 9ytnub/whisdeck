import { test } from "node:test";
import assert from "node:assert/strict";
import { applySetup, newContact } from "../src/lib/deck.ts";
import { templateFor } from "../src/lib/setup.ts";
import { asText, isGroup, lastMark, readChat, since, whoseChat } from "../src/lib/whatsapp.ts";

applySetup(templateFor("property"));
const T = "2026-12-27", NAME = "WhatsApp Chat with Asha Rao.txt";
const android = `24/12/26, 10:15\u202fpm - Messages and calls are end-to-end encrypted.
24/12/26, 10:15\u202fpm - Asha Rao: Hello
second line: with a colon
24/12/26, 10:16\u202fpm - Bunty: <Media omitted>
25/12/26, 9:01\u202fam - Bunty: Call me at 5: urgent`;

test("whatsapp: Android and iPhone exports read the same", () => {
  const a = readChat(NAME, android, T)!;
  assert.deepEqual(a.messages, [
    { day: "2026-12-24", time: "10:15 pm", from: "Asha Rao", text: "Hello\nsecond line: with a colon" },
    { day: "2026-12-25", time: "9:01 am", from: "Bunty", text: "Call me at 5: urgent" },
  ]);
  const i = readChat(NAME, "\ufeff[24/12/26, 10:15:32\u202fPM] Asha Rao: Hello\r\n\u200e[24/12/26, 10:16:00\u202fPM] Bunty: \u200eimage omitted", T)!;
  assert.deepEqual(i.messages, [{ day: "2026-12-24", time: "10:15:32 PM", from: "Asha Rao", text: "Hello" }]);
  assert.equal(readChat("notes.txt", "Shopping: milk\n24 eggs", T), null);
  assert.equal(readChat("x.txt", "", T), null);
});

test("whatsapp: the order of day and month comes from the chat itself", () => {
  const day = (text: string, monthFirst = false) => readChat("c.txt", text, T, monthFirst)?.messages.map((m) => m.day);
  assert.deepEqual(day("12/24/26, 10:15 - A: x"), ["2026-12-24"]);
  assert.deepEqual(day("3/11/26, 10:15 - A: x\n4/2/26, 10:15 - A: y"), ["2026-03-11", "2026-04-02"]);
  assert.deepEqual(day("3/4/26, 10:15 - A: x"), ["2026-04-03"]);
  assert.deepEqual(day("3/4/26, 10:15 - A: x", true), ["2026-03-04"]);
  assert.deepEqual(day("2026-04-03, 10:15 - A: x"), ["2026-04-03"]);
  assert.deepEqual(day("03.04.26, 10:15 - A: x"), ["2026-04-03"]);
});

test("whatsapp: the chat finds its card, and asks when it is not certain", () => {
  const asha = newContact({ name: "Asha Rao", phones: ["9123456789"] }), rao = newContact({ name: "Rao" }), me = newContact({ name: "Bunty" });
  const chat = readChat(NAME, android, T)!;
  assert.equal(whoseChat(chat, [me, rao, asha]), asha);
  assert.equal(whoseChat(chat, [asha, newContact({ name: "asha rao" })]), null);
  assert.equal(whoseChat({ ...chat, title: "_chat" }, [asha]), null);
  // The owner's own card, or someone who shares a last name, never gets another person's chat.
  assert.equal(whoseChat(chat, [me, rao]), null);
  const text = "1/12/26, 10:15 - +91 91234 56789: x\n1/12/26, 10:16 - Bunty: y";
  assert.equal(whoseChat(readChat("WhatsApp Chat with +91 91234 56789.txt", text, T)!, [me, asha]), asha);
  assert.equal(isGroup(chat), false);
  assert.equal(isGroup(readChat("g.txt", "1/12/26, 10:15 - A: x\n1/12/26, 10:15 - B: x\n1/12/26, 10:15 - C: x", T)!), true);
});

test("whatsapp: a second export brings only what is new, and long chats keep the newest", () => {
  const first = readChat(NAME, android, T)!, later = readChat(NAME, `${android}\n26/12/26, 8:00 am - Asha Rao: Done`, T)!;
  assert.deepEqual(since(later, lastMark(first)).map((m) => m.text), ["Done"]);
  assert.equal(since(first, lastMark(first)).length, 0);
  assert.equal(since(first, "2020-01-01.gone").length, first.messages.length);
  assert.equal(asText(later.messages, 40).text, "2026-12-26\n8:00 am Asha Rao: Done");
  assert.equal(asText([{ ...later.messages[0]!, text: "x".repeat(500) }], 100).used[0]!.text.length, 100);
});
