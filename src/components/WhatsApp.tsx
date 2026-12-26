"use client";
// Bringing in a WhatsApp chat: shared from WhatsApp to the Android app, or chosen as a file. Whis reads it and proposes what to keep.
import { useCallback, useEffect, useState } from "react";
import { bringIn } from "../lib/assistant.ts";
import { displayName, matches, phoneKey, sayDay, toDay, type Contact } from "../lib/deck.ts";
import type { Nav } from "../lib/nav.ts";
import { inPhoneApp, onShared, takeShared } from "../lib/phone.ts";
import { contactsNow, readPref, writePref } from "../lib/store.ts";
import { useSync } from "../lib/sync.ts";
import { asText, describeChat, isGroup, lastMark, readChat, since, whoseChat, type Chat } from "../lib/whatsapp.ts";
import { Header, Icon } from "./ui.tsx";

const NOT_A_CHAT = "This is not a WhatsApp chat. In WhatsApp, open the chat, then its menu, More, Export chat.";
const GROUP = "This is a group chat. A card is for one person, so choose the chat you have with them alone.";
const monthFirst = () => new Intl.DateTimeFormat(undefined, { month: "numeric", day: "numeric" }).formatToParts(new Date()).find((p) => p.type !== "literal")?.type === "month";
const open = (name: string, text: string | null) => (text === null ? null : readChat(name, text, toDay(new Date()), monthFirst()));

/* How far each chat was read. shortcut: kept on this device only, so another device reads the whole chat once more. Sync it if that costs too much. */
const key = (c: Contact) => `whatsapp-${c.id}`;
const isNew = (c: Contact, chat: Chat) => since(chat, readPref(key(c)) ?? undefined).length > 0;

/** Returns what stands in the way, or null when Whis has started. */
function start(c: Contact, chat: Chat, again: boolean): string | null {
  const wanted = again ? chat.messages : since(chat, readPref(key(c)) ?? undefined), { text, used } = asText(wanted), today = toDay(new Date());
  if (c.personal) return `${displayName(c)} is marked not relevant, so Whis does not read about them. Bring them back into the deck first.`;
  return bringIn(c.id, describeChat(c, used, wanted.length - used.length, (d) => sayDay(d, today)), text, () => writePref(key(c), lastMark(chat))) ? null : "Whis is still busy. Wait for the answer, then try again.";
}

/** On the card: how to get the chat out of WhatsApp, or a file to choose. */
export function BringInChat({ contact, nav }: { contact: Contact; nav: Nav }) {
  const [asking, setAsking] = useState(false), [problem, setProblem] = useState(""), [old, setOld] = useState<Chat | null>(null);
  const { on, claude } = useSync(), app = inPhoneApp(), full = contact.phones.map(phoneKey).find(Boolean), name = displayName(contact);
  function go(chat: Chat, again = false) { const why = start(contact, chat, again); if (why) setProblem(why); else nav.show("ask"); }
  async function read(file: File | undefined) {
    if (!file) return;
    setProblem(""); setOld(null);
    const chat = open(file.name, await file.text().catch(() => null));
    if (!chat) return setProblem(/\.zip$/i.test(file.name) ? "Unpack the .zip file first, then choose the .txt file inside it." : NOT_A_CHAT);
    if (isGroup(chat)) return setProblem(GROUP);
    const other = whoseChat(chat, contactsNow());
    if (other && other.id !== contact.id) return setProblem(`This is the chat with ${displayName(other)}. Open their card to bring it in.`);
    if (!isNew(contact, chat)) return setOld(chat);
    go(chat);
  }
  if (!asking) return <button className="button" onClick={() => setAsking(true)}><Icon name="whatsapp" />Bring in WhatsApp chat</button>;
  return (
    <section className="subform">
      <h3>Bring in WhatsApp chat</h3>
      {!on || !claude ? <><p>Whis reads the chat, so he needs {on ? "a Claude key on your server" : "your own server"} first.</p><div className="actions"><button className="button primary" onClick={() => nav.show("settings")}>Open Settings</button><button className="button" onClick={() => setAsking(false)}>Cancel</button></div></> : <>
        <ol className="facts numbered">
          <li>In WhatsApp, open the chat with {name}.</li>
          <li>Open the menu, then More, then Export chat, without media.</li>
          <li>{app ? "Choose Whisdeck from the list." : "Save the file, then choose it here."}</li>
        </ol>
        <p className="muted">Whis reads the messages and proposes what to keep. You approve it before it is saved. The messages go through your server to Anthropic.</p>
        {!app && <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void read(e.dataTransfer.files[0]); }}>
          <input type="file" accept=".txt,.zip,text/plain" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
          <strong>Choose the exported chat</strong><span className="muted">or drop it here</span>
        </label>}
        {problem && <p className="error" role="alert">{problem}</p>}
        {old && <p role="status">There is nothing new in this chat since Whis last read it.</p>}
        <div className="actions">{app && full && <a className="button primary" href={`https://wa.me/${full}`} target="_blank" rel="noopener noreferrer">Open the chat</a>}
          {old && <button className="button primary" onClick={() => go(old, true)}>Read it all again</button>}
          <button className="button" onClick={() => setAsking(false)}>Cancel</button></div></>}
    </section>
  );
}

type Arrived = { chat: Chat; who: Contact | null; problem?: string } | { chat: null; problem: string };

/** A chat shared from WhatsApp. When it is clear whose it is, Whis starts by himself. Otherwise this returns what to ask. */
export function useSharedChat(ready: boolean, nav: Nav): { arrived: Arrived | null; drop: () => void } {
  const [arrived, setArrived] = useState<Arrived | null>(null), { on, claude } = useSync(), can = on && claude;
  const look = useCallback(async () => {
    const file = await takeShared().catch((e) => { console.error("Could not read what was shared", e); return { name: "", text: null }; });
    if (!file) return;
    nav.show("ask");
    const chat = open(file.name, file.text);
    if (!chat || isGroup(chat)) return setArrived({ chat: null, problem: chat ? GROUP : NOT_A_CHAT });
    setArrived({ chat, who: whoseChat(chat, contactsNow()) });
  }, []);
  // When the app has only just opened, it learns a moment later that its server is connected.
  useEffect(() => {
    if (!can || !arrived?.chat || !arrived.who || arrived.problem || !isNew(arrived.who, arrived.chat)) return;
    const problem = start(arrived.who, arrived.chat, false);
    setArrived(problem ? { ...arrived, problem } : null);
  }, [arrived, can]);
  useEffect(() => { if (!ready || !inPhoneApp()) return; void look(); return onShared(() => void look()); }, [ready, look]);
  return { arrived, drop: () => setArrived(null) };
}

export function SharedChat({ arrived, drop, contacts, nav }: { arrived: Arrived; drop: () => void; contacts: Contact[]; nav: Nav }) {
  const [q, setQ] = useState(""), [chosen, setChosen] = useState<Contact | null>(null), [wrong, setProblem] = useState(""), problem = wrong || arrived.problem || "";
  const { on, claude } = useSync(), { chat } = arrived, who = chosen ?? (arrived.chat ? arrived.who : null);
  const found = q.trim() ? contacts.filter((c) => !c.personal && matches(c, q)).slice(0, 5) : [];
  function go(c: Contact, again: boolean) { const why = start(c, chat!, again); if (why) setProblem(why); else drop(); }
  function choose(c: Contact) { setChosen(c); setProblem(""); if (isNew(c, chat!)) go(c, false); }
  return (
    <div>
      <Header title="WhatsApp chat" />
      <section className="block">
        {!chat ? <p className="error" role="alert">{problem}</p>
          : !on || !claude ? <><p>Whis reads the chat, so he needs {on ? "a Claude key on your server" : "your own server"} first. Then share the chat again.</p><div className="actions"><button className="button primary" onClick={() => { drop(); nav.show("settings"); }}>Open Settings</button></div></>
          : who ? <><h2>{displayName(who)}</h2>
            {problem ? <p className="error" role="alert">{problem}</p> : <p>There is nothing new in this chat since Whis last read it.</p>}
            <div className="actions"><button className="button primary" onClick={() => go(who, !isNew(who, chat))}>{isNew(who, chat) ? "Try again" : "Read it all again"}</button></div></>
          : <><h2>Whose chat is this?</h2>
            <p>{[...new Set(chat.messages.map((m) => m.from))].join(" and ")}, {chat.messages.length} {chat.messages.length === 1 ? "message" : "messages"}. Choose their card, and Whis starts reading.</p>
            <label className="field"><span>Who?</span><input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a name or number" /></label>
            {found.length > 0 && <ul className="plain">{found.map((c) => <li key={c.id}><button className="link" onClick={() => choose(c)}>{displayName(c)}</button><span className="muted">{c.company || c.area || c.phones[0]}</span></li>)}</ul>}
            {q.trim() && found.length === 0 && <p className="muted">Nobody in your deck matches. Add them as a person first, then share the chat again.</p>}</>}
        <div className="actions"><button className="button" onClick={drop}>Close</button></div>
      </section>
    </div>
  );
}
