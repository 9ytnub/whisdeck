// Reads the text file that WhatsApp's own "Export chat" makes. Plain data in, plain data out.
import { displayName, matchKey, type Contact, type Day } from "./deck.ts";

export type Message = { day: Day; time: string; from: string; text: string };
export type Chat = { title: string; messages: Message[] };

/* Android writes "24/12/26, 10:15 pm - Asha: Hello" and iPhones write "[24/12/26, 10:15:32 PM] Asha: Hello". Day, month and year follow the phone's region. */
const LINE = /^\[?(\d{1,4})[./-]\s?(\d{1,2})[./-]\s?(\d{1,4}),?\s+(\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s?[ap]\.?\s?m\.?)?)(?:\]\s*|\s+-\s+)(.*)$/i;
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const EMPTY = /^(<media omitted>|(image|video|audio|sticker|gif|document) omitted|null)$/i;

const two = (s: string) => s.padStart(2, "0");
function dayFrom([a, b, c]: readonly [string, string, string], monthFirst: boolean): Day | null {
  const [y, m, d] = a.length === 4 ? [a, b, c] : monthFirst ? [c, a, b] : [c, b, a], day = `${y.length === 2 ? `20${y}` : y}-${two(m)}-${two(d)}`;
  return !Number.isNaN(Date.parse(day)) && new Date(`${day}T00:00:00Z`).toISOString().startsWith(day) ? day : null;
}

/** null when this is not an exported chat. monthFirst settles dates such as 3/4/26 that nothing in the chat explains. */
export function readChat(name: string, text: string, today: Day, monthFirst = false): Chat | null {
  const found: { date: [string, string, string]; time: string; rest: string }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(INVISIBLE, ""), m = line.match(LINE);
    if (m) found.push({ date: [m[1]!, m[2]!, m[3]!], time: m[4]!.replace(/\s/g, " "), rest: m[5]! });
    else if (found.length) found.at(-1)!.rest += `\n${line}`;
  }
  // The right order gives real days that never run backwards or into the future.
  const fits = (first: boolean) => { let last = ""; return found.every(({ date }) => { const day = dayFrom(date, first), ok = !!day && day >= last && day <= today; last = day ?? last; return ok; }); };
  const order = [monthFirst, !monthFirst].find(fits) ?? [monthFirst, !monthFirst].find((o) => found.every(({ date }) => dayFrom(date, o)));
  if (!found.length || order === undefined) return null;
  const messages = found.flatMap(({ date, time, rest }): Message[] => {
    // Lines without a sender are WhatsApp's own, such as the note on encryption.
    const at = rest.indexOf(": "), said = rest.slice(at + 2).trim();
    return at < 1 || !said || EMPTY.test(said) ? [] : [{ day: dayFrom(date, order)!, time, from: rest.slice(0, at).trim(), text: said }];
  });
  return messages.length ? { title: name.replace(INVISIBLE, "").replace(/\.(txt|zip)$/i, "").replace(/\s*\(\d+\)$/, "").trim(), messages } : null;
}

const senders = (chat: Chat) => [...new Set(chat.messages.map((m) => m.from))];
export const isGroup = (chat: Chat) => senders(chat).length > 2;

const plain = (s: string) => s.toLowerCase().normalize("NFC").replace(/\s+/g, " ").trim();
/**
 * Whose chat this is, or null when that is not certain. Only the sender that the file is named after counts: the owner of the deck
 * is a sender too, and may have a card, which must never receive what somebody else said.
 */
export function whoseChat(chat: Chat, contacts: Contact[]): Contact | null {
  const title = ` ${plain(chat.title)} `, who = senders(chat).filter((n) => title.includes(` ${plain(n)} `)).sort((a, b) => b.length - a.length)[0];
  if (!who) return null;
  const isNumber = /^\+?[\d\s().-]{8,}$/.test(who);
  const found = contacts.filter((c) => (isNumber ? c.phones.some((p) => matchKey(p) === matchKey(who)) : plain(c.name) === plain(who)));
  return found.length === 1 ? found[0]! : null;
}

/** Tells one message from another without keeping its words. */
const markOf = (m: Message) => { let h = 5381; for (const ch of `${m.day} ${m.time} ${m.from} ${m.text}`) h = (h * 33 + ch.codePointAt(0)!) >>> 0; return `${m.day}.${h.toString(36)}`; };
export const lastMark = (chat: Chat) => markOf(chat.messages.at(-1)!);
/** What came after the message that was read last time. Everything, when that message is not in the chat. */
export function since(chat: Chat, mark: string | undefined): Message[] {
  return mark ? chat.messages.slice(chat.messages.findLastIndex((m) => markOf(m) === mark) + 1) : chat.messages;
}

const MOST = 120_000;
/** The newest messages that fit, under one line for each day. */
export function asText(messages: Message[], most = MOST): { text: string; used: Message[] } {
  let size = 0, from = messages.length;
  while (from > 0 && (size += messages[from - 1]!.from.length + messages[from - 1]!.text.length + 24) <= most) from--;
  // One message longer than everything allowed is cut, so that something is always read.
  const used = from < messages.length ? messages.slice(from) : messages.slice(-1).map((m) => ({ ...m, text: m.text.slice(0, most) }));
  let day = "";
  const text = used.map((m) => { const head = m.day === day ? "" : `\n${m.day}\n`; day = m.day; return `${head}${m.time} ${m.from}: ${m.text}`; }).join("\n").trim();
  return { text, used };
}

const days = (list: Message[], say: (d: Day) => string) => { const a = say(list[0]!.day), b = say(list.at(-1)!.day); return a === b ? a : `${a} to ${b}`; };
/** What the user sees in the chat with Whis instead of the messages themselves. */
export function describeChat(c: Contact, used: Message[], leftOut: number, say: (d: Day) => string): string {
  return `Read my WhatsApp chat with ${displayName(c)}: ${used.length} ${used.length === 1 ? "message" : "messages"}, ${days(used, say)}.${leftOut ? ` ${leftOut} older ${leftOut === 1 ? "one was" : "ones were"} left out.` : ""}`;
}
