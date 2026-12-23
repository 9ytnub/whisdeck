"use client";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ask, decide, newChat, stop, tryAgain, useChat, type Door, type Item } from "../lib/assistant.ts";
import { agenda, displayName, isUnsorted, type Contact, type Day } from "../lib/deck.ts";
import type { Nav } from "../lib/nav.ts";
import { TEMPLATES } from "../lib/setup.ts";
import { useDeck } from "../lib/store.ts";
import { syncNow, useSync } from "../lib/sync.ts";
import { useDictation } from "../lib/voice.ts";
import { Interview } from "./Setup.tsx";
import { Dashboard } from "./Sync.tsx";
import { Header, Icon } from "./ui.tsx";
import { Listening } from "./Voice.tsx";

export function Ask({ contacts, today, nav, go }: { contacts: Contact[]; today: Day; nav: Nav; go: (d: Door) => void }) {
  const { items, busy } = useChat();
  const { on, claude } = useSync(), { setup } = useDeck();
  const end = useRef<HTMLDivElement>(null);
  const last = items.at(-1), count = items.length, ready = on && claude;
  // At the first sight of the greeting the page stays at its top.
  useEffect(() => { if (count) end.current?.scrollIntoView({ block: "end" }); }, [count]);
  // Follow the answer as it grows, unless the reader has scrolled up.
  useEffect(() => {
    const main = end.current?.closest("main");
    if (items.length && main && main.scrollHeight - main.scrollTop - main.clientHeight < 200) end.current!.scrollIntoView({ block: "end" });
  }, [items]);

  const names = new Map(contacts.map((c) => [c.id, c]));
  const waiting = last && "state" in last ? last.state === "waiting" : last?.kind === "question" && last.waiting;
  return (
    <div className="ask">
      <Header title="Whis">{count > 0 && <button className="button" onClick={newChat}>New chat</button>}</Header>
      {count === 0 && <Greeting contacts={contacts} today={today} nav={nav} ready={ready} fresh={!setup} />}
      <ol className="talk" role="log" aria-busy={busy}>
        {items.map((item, i) => (
          <li key={i} className={item.kind === "user" ? "user" : undefined}>
            {item.kind === "changes" ? <Changes item={item} />
              : item.kind === "question" ? <Question item={item} />
              : item.kind === "door" ? <button className="button" onClick={() => go(item.door)}>{item.door.label}</button>
              : item.kind === "problem" ? <><p className="error">{item.text}</p>{item.retry && item === last && !busy && <button className="button" onClick={tryAgain}>Try again</button>}</>
              : item.kind === "user" ? <p className="prose">{item.text}</p>
              : <><p className="prose">{withLinks(item.text, names, nav, busy && item === last)}</p>{item.text.length > 80 && !(busy && item === last) && <Copy text={item.text} />}</>}
          </li>
        ))}
      </ol>
      {busy && last?.kind !== "claude" && !waiting && <p className="live"><span className="pulse" />One moment…</p>}
      {ready ? <div className="ask-end"><AskBox nav={nav} placeholder={setup ? "Tell Whis what happened, or ask…" : "I am a wedding photographer in Goa…"} /></div>
        : <div className="notice flat"><span><strong>{on ? "Whis has no Claude key yet" : "Whis can talk once you connect your own server"}</strong>{on ? "Add one in your server's dashboard, then check again." : "Everything else works without it. Your key stays on your server and never comes to this device."}</span>
          {on ? <><Dashboard /><button className="button" onClick={() => void syncNow()}>Check again</button></> : <button className="button" onClick={() => nav.show("settings")}>Connect</button>}</div>}
      <div ref={end} />
    </div>
  );
}

const hello = () => { const h = new Date().getHours(); return h < 5 ? "Still up? Very well." : h < 12 ? "Good morning." : h < 18 ? "Good afternoon." : "Good evening."; };
const people = (n: number) => (n === 1 ? "One person" : `${n} people`);

/** What Whis says before being asked. Worked out on the device, so it costs nothing and works offline. */
function Greeting({ contacts, today, nav, ready, fresh }: { contacts: Contact[]; today: Day; nav: Nav; ready: boolean; fresh: boolean }) {
  if (fresh) return (
    <div className="greeting">
      <p className="hello">{hello()} I am Whis. I keep the people you know in order, so that you can simply know them.</p>
      {ready ? <><p>Tell me what you do and who you deal with, and I will lay out your deck. A few questions, no more.</p>
        <div className="chips">{TEMPLATES.map((t) => <button key={t.id} className="chip" onClick={() => ask(t.id === "general" ? "Please set up my deck." : `Please set up my deck. My field: ${t.label}.`)}>{t.label}</button>)}</div></>
        : <><p>Three questions, and your deck is ready.</p><Interview /></>}
    </div>
  );
  const { due, quiet } = agenda(contacts, today), unsorted = contacts.filter(isUnsorted).length, card = (c: Contact) => <button className="link" onClick={() => nav.openCard(c.id)}>{displayName(c)}</button>;
  const starters = [
    ...(due.length ? ["Who should I speak to first today, and why?"] : []), ...(unsorted ? [`Sort the ${unsorted === 1 ? "person" : `${unsorted} people`} who have no role yet`] : []),
    ...(quiet.length ? ["Who have I neglected?"] : []), "I met someone new", ...(contacts.length > 4 ? ["Who could introduce me to someone I should know?"] : ["How do I bring in my phone contacts?"]),
  ].slice(0, 4);
  return (
    <div className="greeting">
      <p className="hello">{hello()}</p>
      {contacts.length === 0 ? <><p>Your deck is set up and empty. Shall we bring in the people you already know?</p>
        <div className="actions"><button className="button primary" onClick={() => nav.show("settings")}>Bring in contacts</button><button className="button" onClick={() => nav.openCard("new")}>Add one person</button></div></> : <>
        <p>{due.length ? <>{people(due.length)} {due.length === 1 ? "is" : "are"} waiting to hear from you. {card(due[0]!)}{due.length > 1 ? " has waited longest" : ""}{due[0]!.next!.note && `: ${due[0]!.next!.note}`}.</> : "Nobody is waiting on you today."}</p>
        {quiet.length > 0 && <p>{card(quiet[0]!)}{quiet.length > 1 ? ` and ${quiet.length - 1} ${quiet.length === 2 ? "other have" : "others have"}` : " has"} gone quiet.</p>}
        {unsorted > 0 && <p><button className="link" onClick={() => nav.show("sort")}>{people(unsorted)}</button> {unsorted === 1 ? "has" : "have"} no role yet.</p>}</>}
      {ready && <div className="chips">{starters.map((s) => <button key={s} className="chip" onClick={() => ask(s)}>{s}</button>)}</div>}
    </div>
  );
}

function Question({ item }: { item: Extract<Item, { kind: "question" }> }) {
  const [chosen, setChosen] = useState<string[]>([]);
  return (
    <div className="question" role="group" aria-label={item.text}>
      <p className="prose">{item.text}</p>
      {item.waiting && <div className="chips">{item.options.map((o) => <button key={o} className="chip" aria-pressed={item.several ? chosen.includes(o) : undefined} onClick={() => (item.several ? setChosen(chosen.includes(o) ? chosen.filter((x) => x !== o) : [...chosen, o]) : ask(o))}>{o}</button>)}
        {item.several && <button className="button primary" disabled={!chosen.length} onClick={() => ask(chosen.join(", "))}>Done</button>}</div>}
    </div>
  );
}

const STATES = { waiting: "Save this to your deck?", saved: "Saved", declined: "Not saved", undone: "Undone" };

function Changes({ item }: { item: Extract<Item, { kind: "changes" }> }) {
  const [why, setWhy] = useState("");
  return (
    <div className="changes" role="group" aria-label={STATES[item.state]}>
      <p><strong>{STATES[item.state]}</strong></p>
      <ul>{item.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
      {item.state === "waiting" && <div className="actions"><button className="button primary" onClick={() => decide(true)}>Save</button><button className="button" onClick={() => decide(false)}>Don’t save</button></div>}
      {item.state === "saved" && item.undo && <button className="link" onClick={() => setWhy(item.undo!() ?? "")}>Undo</button>}
      {why && <p className="error" role="alert">{why}</p>}
    </div>
  );
}

function Copy({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return <button className="link copy" onClick={() => navigator.clipboard.writeText(text.replace(/\[([^\]]+)\]\(card:[^)]+\)/g, "$1").replace(/\*\*/g, "")).then(() => setCopied(true), (e) => console.error("Could not copy", e))}>{copied ? "Copied" : "Copy"}</button>;
}

/** Turns [Name](card:id) into a button that opens the card, and **bold** into bold. Everything else stays plain text. */
function withLinks(text: string, names: Map<string, Contact>, nav: Nav, growing: boolean): ReactNode[] {
  const whole = growing ? text.replace(/\[[^\]]*(\]\(?[^)]*)?$/, "") : text;
  return whole.split(/(\[[^\]]+\]\(card:[^)]+\)|\*\*[^*]+\*\*)/).map((part, i) => {
    const [, label, id] = part.match(/^\[([^\]]+)\]\(card:([^)]+)\)$/) ?? [];
    if (label && id) return names.has(id) ? <button key={i} className="link" onClick={() => nav.openCard(id)}>{label}</button> : label;
    return part.startsWith("**") && part.endsWith("**") && part.length > 4 ? <strong key={i}>{part.slice(2, -2)}</strong> : part;
  });
}

/** One box to talk or type to Whis. Sits on Today for quick notes and at the foot of the chat. */
export function AskBox({ nav, placeholder }: { nav: Nav; placeholder: string }) {
  const { busy, items } = useChat();
  const last = items.at(-1), working = busy && !(last?.kind === "changes" && last.state === "waiting") && !(last?.kind === "question" && last.waiting);
  const [text, setText] = useState("");
  const words = useDictation(text, setText);
  function send(e?: FormEvent) {
    e?.preventDefault();
    if (!text.trim() || working) return;
    words.drop();
    ask(text);
    setText("");
    if (nav.view !== "ask") nav.show("ask");
  }
  return (
    <form className="ask-box" onSubmit={send}>
      <Listening words={words} />
      <div className="ask-row">
        <label><span className="sr">Message to Whis</span><textarea rows={1} value={text} enterKeyHint="send" placeholder={placeholder} onChange={(e) => { words.drop(); setText(e.target.value); }}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} /></label>
        {words.can && <button type="button" className="icon-button" data-on={words.listening || undefined} aria-label={words.listening ? "Stop dictating" : "Dictate"} onClick={() => (words.listening ? words.stop() : words.start())}><Icon name={words.listening ? "stop" : "mic"} /></button>}
        {working ? <button type="button" className="icon-button send" aria-label="Stop" onClick={stop}><Icon name="stop" /></button>
          : <button className="icon-button send" aria-label="Send" disabled={!text.trim()}><Icon name="send" /></button>}
      </div>
    </form>
  );
}
