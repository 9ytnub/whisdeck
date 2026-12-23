"use client";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { ask, decide, newChat, stop, tryAgain, useChat, type Item } from "../lib/assistant.ts";
import type { Contact } from "../lib/deck.ts";
import type { Nav } from "../lib/nav.ts";
import { syncNow, useSync } from "../lib/sync.ts";
import { useDictation } from "../lib/voice.ts";
import { Dashboard } from "./Sync.tsx";
import { Header, Icon } from "./ui.tsx";
import { Listening } from "./Voice.tsx";

const STARTERS = ["Who should I speak to today?", "Who does interior work?", "I met someone new. Help me add them.", "How do I bring in my phone contacts?"];

export function Ask({ contacts, nav }: { contacts: Contact[]; nav: Nav }) {
  const { items, busy } = useChat();
  const { on, claude } = useSync();
  const end = useRef<HTMLDivElement>(null);
  const last = items.at(-1), count = items.length;
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [count]);
  // Follow the answer as it grows, unless the reader has scrolled up.
  useEffect(() => {
    const main = end.current?.closest("main");
    if (main && main.scrollHeight - main.scrollTop - main.clientHeight < 200) end.current!.scrollIntoView({ block: "end" });
  }, [items]);

  if (!on || !claude) return (
    <><Header title="Ask Claude" /><div className="empty">
      <p>Say what happened in your own words, and Claude fills in the cards. Ask who to call next, who does what, or how anything here works.</p>
      <p>{on ? "Your server has no Claude key yet. Add one in its dashboard, then come back here." : "Claude runs on your own server, so your key never has to be on this device. Connect this device to your server first."}</p>
      <div className="actions">{on ? <><Dashboard /><button className="button primary" onClick={() => void syncNow()}>Check again</button></> : <button className="button primary" onClick={() => nav.show("settings")}>Connect to your server</button>}</div>
    </div></>
  );
  const names = new Map(contacts.map((c) => [c.id, c]));
  return (
    <div className="ask">
      <Header title="Ask Claude">{count > 0 && <button className="button" onClick={newChat}>New chat</button>}</Header>
      {count === 0 && <div className="empty">
        <p>Say what happened in your own words, and Claude fills in the cards. You approve every change before it is saved.</p>
        <div className="chips">{STARTERS.map((s) => <button key={s} className="chip" onClick={() => ask(s)}>{s}</button>)}</div>
      </div>}
      <ol className="talk" role="log" aria-busy={busy}>
        {items.map((item, i) => (
          <li key={i} className={item.kind === "user" ? "user" : undefined}>
            {item.kind === "changes" ? <Changes item={item} />
              : item.kind === "problem" ? <><p className="error">{item.text}</p>{item.retry && item === last && !busy && <button className="button" onClick={tryAgain}>Try again</button>}</>
              : item.kind === "user" ? <p className="prose">{item.text}</p>
              : <><p className="prose">{withLinks(item.text, names, nav, busy && item === last)}</p>{item.text.length > 80 && !(busy && item === last) && <Copy text={item.text} />}</>}
          </li>
        ))}
      </ol>
      {busy && last?.kind !== "claude" && !(last?.kind === "changes" && last.state === "waiting") && <p className="live"><span className="pulse" />Claude is thinking…</p>}
      <div className="ask-end"><AskBox nav={nav} placeholder="Met Ramesh, wants a 2BHK…" /></div>
      <div ref={end} />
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

/** One box to talk or type to Claude. Sits on Today for quick notes and at the foot of the chat. */
export function AskBox({ nav, placeholder }: { nav: Nav; placeholder: string }) {
  const { busy, items } = useChat();
  const last = items.at(-1), working = busy && !(last?.kind === "changes" && last.state === "waiting");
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
        <label><span className="sr">Message to Claude</span><textarea rows={1} value={text} enterKeyHint="send" placeholder={placeholder} onChange={(e) => { words.drop(); setText(e.target.value); }}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} /></label>
        {words.can && <button type="button" className="icon-button" data-on={words.listening || undefined} aria-label={words.listening ? "Stop dictating" : "Dictate"} onClick={() => (words.listening ? words.stop() : words.start())}><Icon name={words.listening ? "stop" : "mic"} /></button>}
        {working ? <button type="button" className="icon-button send" aria-label="Stop Claude" onClick={stop}><Icon name="stop" /></button>
          : <button className="icon-button send" aria-label="Send" disabled={!text.trim()}><Icon name="send" /></button>}
      </div>
    </form>
  );
}
