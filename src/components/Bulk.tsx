"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { mergePeople } from "../lib/bulk.ts";
import { CHANNELS, addDays, allTags, cleanTags, displayName, labelOf, logged, matches, phoneKey, sayDay, setup, splitTags, type ChannelId, type Contact, type Day, type LinkKind, type RoleId, type VerticalId } from "../lib/deck.ts";
import { changeMany, contactsNow, put, removeMany, say, takeBack } from "../lib/store.ts";
import { LATER, WAYS } from "./Card.tsx";
import { Chips, Icon, toggle } from "./ui.tsx";

type Tool = "roles" | "work" | "tag" | "untag" | "follow" | "note" | "connect" | "merge" | "delete";
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

/** What can be done to the people ticked in the list. */
export function BulkBar({ contacts, picked, hidden, today, onDone }: { contacts: Contact[]; picked: Contact[]; hidden: number; today: Day; onDone: () => void }) {
  const [tool, setTool] = useState<Tool | null>(null);
  const worn = allTags(picked);
  const n = picked.length, ids = picked.map((c) => c.id), aside = n > 0 && picked.every((c) => c.personal);
  // Messages sit just above this bar, whatever height it has, so they never cover a button.
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = document.documentElement, seen = new ResizeObserver(() => root.style.setProperty("--bar", `${bar.current?.offsetHeight ?? 0}px`));
    seen.observe(bar.current!);
    return () => { seen.disconnect(); root.style.removeProperty("--bar"); };
  }, []);
  const open = (t: Tool) => setTool(tool === t ? null : t);
  const done = () => { setTool(null); onDone(); };

  /** A chip is on when everyone has it. Pressing it gives it to all, or takes it from all. */
  function give<K extends "roles" | "verticals">(key: K, id: Contact[K][number], label: string) {
    const had = picked.every((c) => (c[key] as string[]).includes(id));
    changeMany(ids, (c) => ({ ...c, [key]: had ? (c[key] as string[]).filter((x) => x !== id) : (c[key] as string[]).includes(id) ? c[key] : toggle(c[key] as string[], id as string) }), `${label} ${had ? "removed from" : "added to"} ${people(n)}.`);
  }
  const shared = <T extends RoleId | VerticalId>(key: "roles" | "verticals") => (n ? (picked[0]![key] as T[]).filter((x) => picked.every((c) => (c[key] as T[]).includes(x))) : []);
  async function copyNumbers() {
    const numbers = [...new Set(picked.flatMap((c) => { const k = c.phones.map(phoneKey).find(Boolean); return k ? [`+${k}`] : []; }))];
    if (!numbers.length) return say("None of them has a full phone number.");
    try { await navigator.clipboard.writeText(numbers.join("\n")); say(`${numbers.length} ${numbers.length === 1 ? "number" : "numbers"} copied.`); } catch { say("The numbers could not be copied."); }
  }
  const button = (t: Tool, label: string, off = false) => <button className="chip" aria-expanded={tool === t} disabled={!n || off} onClick={() => open(t)}>{label}</button>;

  return (
    <div ref={bar} className="bulk" role="region" aria-label="Actions for selected people">
      {n > 0 && tool && <div className="bulk-tool">
        {tool === "roles" && <Chips label="Who are they?" options={setup.roles} value={shared<RoleId>("roles")} onToggle={(r) => give("roles", r, labelOf(setup.roles, r))} />}
        {tool === "work" && <Chips label="What are they involved in?" options={setup.kinds} value={shared<VerticalId>("verticals")} onToggle={(v) => give("verticals", v, labelOf(setup.kinds, v))} />}
        {tool === "tag" && <AddTag ids={ids} contacts={contacts} close={() => setTool(null)} />}
        {tool === "untag" && (worn.length ? <Chips label="Remove which tag?" options={worn} value={[]} onToggle={(t) => changeMany(ids, (c) => ({ ...c, tags: c.tags.filter((x) => x !== t) }), `Tag “${t}” removed.`)} /> : <p className="muted">Nobody picked has a tag.</p>)}
        {tool === "follow" && <Follow ids={ids} today={today} close={() => setTool(null)} />}
        {tool === "note" && <Note ids={ids} today={today} close={() => setTool(null)} />}
        {tool === "connect" && <Connect ids={ids} contacts={contacts} close={() => setTool(null)} />}
        {tool === "merge" && <Merge picked={picked} done={done} />}
        {tool === "delete" && <><p><strong>Delete {people(n)} for good?</strong> Their history and recordings go too.{!aside && " To only take them out of the network, choose Not relevant instead."}</p>
          <div className="actions"><button className="button destroy" onClick={() => { removeMany(ids); done(); }}>Delete {people(n)}</button><button className="button" onClick={() => setTool(null)}>Cancel</button></div></>}
      </div>}
      <p className="bulk-count" role="status"><strong>{n ? `${people(n)} selected` : "Tap people to select them"}</strong>{hidden > 0 && <span className="muted"> {hidden} not in this list</span>}</p>
      <div className="chips scroll">
        {aside ? <button className="chip" onClick={() => { changeMany(ids, (c) => ({ ...c, personal: false }), `${people(n)} back in the deck.`); done(); }}>Bring back</button> : <>
          {button("roles", "Who they are")}{setup.kinds.length > 0 && button("work", "Work")}{button("tag", "Add a tag")}{button("untag", "Remove a tag", !worn.length)}{button("follow", "Follow up")}{button("note", "Note")}{button("connect", "Connect")}
          <button className="chip" disabled={!n} onClick={() => void copyNumbers()}>Copy numbers</button>
          {button("merge", "Merge", n < 2 || n > 5)}
          <button className="chip" disabled={!n} onClick={() => { changeMany(ids, (c) => ({ ...c, personal: true }), `${people(n)} marked not relevant.`); done(); }}>Not relevant</button></>}
        <button className="chip danger" aria-expanded={tool === "delete"} disabled={!n} onClick={() => open("delete")}>Delete</button>
      </div>
    </div>
  );
}

type Form = { ids: string[]; close: () => void };

function AddTag({ ids, contacts, close }: Form & { contacts: Contact[] }) {
  const [text, setText] = useState("");
  const used = allTags(contacts).slice(0, 12);
  function add(tags: string[]) {
    if (!tags.length) return;
    changeMany(ids, (c) => ({ ...c, tags: cleanTags([...c.tags, ...tags]) }), `Tagged ${people(ids.length)}: ${tags.join(", ")}.`); close();
  }
  return (
    <form className="subform" onSubmit={(e) => { e.preventDefault(); add(splitTags(text)); }}>
      <label className="field"><span>Tag</span><input autoFocus autoComplete="off" autoCapitalize="none" value={text} onChange={(e) => setText(e.target.value)} /></label>
      {used.length > 0 && <Chips label="Tags you use" options={used} value={[]} onToggle={(t) => add([t])} />}
      <div className="actions"><button className="button primary">Add tag</button></div>
    </form>
  );
}

function Follow({ ids, today, close }: Form & { today: Day }) {
  const [later, setLater] = useState<(typeof LATER)[number]["id"]>("7"), [day, setDay] = useState(addDays(today, 7)), [why, setWhy] = useState("");
  function save(e: FormEvent) {
    e.preventDefault();
    const date = later === "pick" ? day : addDays(today, Number(later));
    if (!date) return;
    changeMany(ids, (c) => ({ ...c, next: { date, note: why.trim() } }), `Follow up with ${people(ids.length)} ${sayDay(date, today)}.`); close();
  }
  return (
    <form className="subform" onSubmit={save}>
      <Chips label="Speak again" options={LATER} value={[later]} onToggle={setLater} />
      <div className="pair">{later === "pick" && <label className="field"><span>Day</span><input type="date" required min={today} value={day} onChange={(e) => setDay(e.target.value)} /></label>}
        <label className="field"><span>What for?</span><input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Send the details" /></label></div>
      <div className="actions"><button className="button primary">Set follow-up</button><button type="button" className="button" onClick={() => { changeMany(ids, (c) => ({ ...c, next: null }), `Follow-ups cleared for ${people(ids.length)}.`); close(); }}>Clear follow-ups</button></div>
    </form>
  );
}

function Note({ ids, today, close }: Form & { today: Day }) {
  const [ch, setCh] = useState<ChannelId>("whatsapp"), [text, setText] = useState("");
  function save(e: FormEvent) {
    e.preventDefault();
    changeMany(ids, (c) => logged(c, { date: today, channel: ch, text: text.trim() }, null, today), `Noted for ${people(ids.length)}.`); close();
  }
  return (
    <form className="subform" onSubmit={save}>
      <Chips label="How you spoke" options={CHANNELS} value={[ch]} onToggle={setCh} />
      <label className="field"><span>What was said?</span><textarea required rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Sent the details" /></label>
      <div className="actions"><button className="button primary">Save for {people(ids.length)}</button></div>
    </form>
  );
}

function Connect({ ids, contacts, close }: Form & { contacts: Contact[] }) {
  const [way, setWay] = useState(WAYS[0]!.id), [q, setQ] = useState("");
  const found = q.trim() ? contacts.filter((c) => !ids.includes(c.id) && !c.personal && matches(c, q)).slice(0, 5) : [];
  function connect(other: Contact) {
    const [kind, reverse] = way.split(":") as [LinkKind, string?];
    const add = (c: Contact, to: string): Contact => (c.links.some((l) => l.to === to && l.kind === kind) ? c : { ...c, links: [...c.links, { to, kind }] });
    changeMany(reverse ? [other.id] : ids, (c) => (reverse ? ids.reduce(add, c) : add(c, other.id)), `${people(ids.length)} connected to ${displayName(other)}.`); close();
  }
  return (
    <div className="subform">
      <Chips label="How they are connected" options={WAYS} value={[way]} onToggle={setWay} />
      <label className="field"><span>Who?</span><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a name or number" /></label>
      {found.length > 0 && <ul className="plain">{found.map((c) => <li key={c.id}><button className="link" onClick={() => connect(c)}>{displayName(c)}</button><span className="muted">{c.company || c.area || c.phones[0]}</span></li>)}</ul>}
      {q.trim() && found.length === 0 && <p className="muted">Nobody else in your deck matches.</p>}
    </div>
  );
}

function Merge({ picked, done }: { picked: Contact[]; done: () => void }) {
  // The card with the most history is the likeliest one to keep.
  const [choice, setChoice] = useState(() => [...picked].sort((a, b) => b.log.length - a.log.length)[0]!.id);
  const keep = picked.find((c) => c.id === choice) ?? picked[0]!;
  function merge() {
    const before = contactsNow(), { changed, gone } = mergePeople(before, keep.id, picked.map((c) => c.id)), touched = new Set([...changed.map((c) => c.id), ...gone]);
    void put(changed, gone);
    say(`Merged into ${displayName(keep)}.`, () => takeBack(before.filter((c) => touched.has(c.id)), changed));
    done();
  }
  return (
    <>
      <p><strong>Same person on {picked.length} cards?</strong> Everything noted on them is kept, on one card. Whose name should it have?</p>
      <Chips label="Keep the name" options={picked.map((c) => ({ id: c.id, label: displayName(c) }))} value={[keep.id]} onToggle={setChoice} />
      <div className="actions"><button className="button primary" disabled={picked.length < 2 || picked.length > 5} onClick={merge}><Icon name="people" />Merge into one</button></div>
    </>
  );
}
