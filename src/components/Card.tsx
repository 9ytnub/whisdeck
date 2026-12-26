"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  CHANNELS, LINK_KINDS, addDays, allTags, displayName, findSamePhone, isUnsorted, labelOf, logged, matches, neighbourMap, newContact, newId, sayDay, setup, splitTags,
  type ChannelId, type Contact, type Day, type LinkKind, type LogEntry, type VerticalId,
} from "../lib/deck.ts";
import { bringIn } from "../lib/assistant.ts";
import { useNav, type Nav } from "../lib/nav.ts";
import { merge3 } from "../lib/merge.ts";
import { changeMany, put, removeMany, say, update } from "../lib/store.ts";
import { useSync, writeDown } from "../lib/sync.ts";
import { oneListener, useDictation, useRecorder } from "../lib/voice.ts";
import { Chips, Icon, Reach, VisitingCard, toggle } from "./ui.tsx";
import { BringInChat } from "./WhatsApp.tsx";
import { Clock, Listening, Player, SavedClip } from "./Voice.tsx";

type Props = { contacts: Contact[]; today: Day; nav: Nav };

export function CardPanel({ contacts, today, nav }: Props) {
  const [editing, setEditing] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const contact = contacts.find((c) => c.id === nav.id);

  // Opened by Call or WhatsApp: the writing box takes focus instead.
  useEffect(() => { if (!nav.log) heading.current?.focus({ preventScroll: true }); }, [nav.id, nav.log]);

  const bar = (title: string) => <div className="panel-bar"><button className="icon-button" onClick={editing ? () => setEditing(false) : nav.closeCard} aria-label={editing ? "Stop editing" : "Close"}><Icon name="close" /></button><span>{title}</span>
    {contact && !editing && <button className="button" onClick={() => setEditing(true)}><Icon name="edit" />Edit</button>}</div>;

  if (nav.id === "new") return <>{bar("Add person")}<PersonForm contacts={contacts} nav={nav} onDone={(c) => nav.openCard(c.id)} /></>;
  if (!contact) return <>{bar("Not found")}<div className="empty"><p>This person is no longer in the deck.</p></div></>;
  if (editing) return <>{bar("Edit")}<PersonForm contacts={contacts} contact={contact} nav={nav} onDone={() => setEditing(false)} /></>;

  return (
    <>
      {bar("")}
      <VisitingCard contact={contact} headingRef={heading}>
        <p className="tags">{[...contact.roles.map((r) => labelOf(setup.roles, r)), ...contact.verticals.map((v) => labelOf(setup.kinds, v))].map((t, i) => <span key={i}>{t}</span>)}
          {contact.personal && <span>Not relevant</span>}{isUnsorted(contact) && <button className="link" onClick={() => setEditing(true)}>Say who this is</button>}</p>
      </VisitingCard>
      <div className="actions reach"><Reach contact={contact} labels onReach={(ch) => nav.openCard(contact.id, ch)} /></div>
      {!contact.personal && <BringInChat contact={contact} nav={nav} />}
      {contact.next && <div className="followup"><p><strong>Follow up {sayDay(contact.next.date, today)}</strong>{contact.next.note && ` ${contact.next.note}`}</p>
        <button className="button" onClick={() => changeMany([contact.id], (c) => ({ ...c, next: null }), "Follow-up marked done.")}>Done</button></div>}
      <Composer key={contact.id} contact={contact} today={today} channel={nav.log} />
      <History contact={contact} today={today} />
      <Jobs contact={contact} />
      <Connections contact={contact} contacts={contacts} nav={nav} />
      {contact.about && <section><h3>About</h3><p className="prose">{contact.about}</p></section>}
      <div className="actions quiet-actions">
        <button className="link" onClick={() => changeMany([contact.id], (c) => ({ ...c, personal: !c.personal }), contact.personal ? "Back in the deck." : "Marked not relevant.")}>{contact.personal ? "Bring back into the deck" : "Not relevant"}</button>
        <button className="link danger" onClick={() => { nav.closeCard(); removeMany([contact.id]); }}>Delete</button>
      </div>
    </>
  );
}

/* ---------- noting a conversation ---------- */

export const LATER = [{ id: "1", label: "Tomorrow" }, { id: "3", label: "In 3 days" }, { id: "7", label: "In a week" }, { id: "30", label: "In a month" }, { id: "pick", label: "Pick a day" }] as const;
const QUICK = ["No answer", "Interested", "Not right now", "Sent details"];

function Composer({ contact, today, channel }: { contact: Contact; today: Day; channel: ChannelId | null }) {
  const [ch, setCh] = useState<ChannelId>("call");
  const [text, setText] = useState("");
  /** Empty until a day is picked, so a card left open overnight does not keep yesterday. */
  const [date, setDate] = useState("");
  const [later, setLater] = useState<(typeof LATER)[number]["id"] | null>(null);
  const [day, setDay] = useState(addDays(today, 7));
  const [why, setWhy] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);
  const words = useDictation(text, setText), voice = useRecorder();
  // Call and WhatsApp are often tapped halfway through a note, so what is typed stays.
  useEffect(() => { const known = CHANNELS.find((c) => c.id === channel); if (known) { setCh(known.id); box.current?.focus(); } }, [channel]);

  const next = later === null ? null : { date: later === "pick" ? day : addDays(today, Number(later)), note: why.trim() };
  const finishes = !next && ch !== "note" && contact.next && contact.next.date <= today;

  async function record() {
    words.drop();
    const track = await voice.start();
    if (track && words.can && !oneListener()) words.start(track);
  }
  function stopRecording() { words.stop(); void voice.stop(); }

  async function save(e: FormEvent) {
    e.preventDefault();
    words.drop();
    const clip = voice.recording ? await voice.stop() : voice.clip, audio = clip ? newId() : null;
    changeMany([contact.id], (c) => logged(c, { date: date || today, channel: ch, text: text.trim(), ...(audio ? { audio } : {}) }, next?.date ? next : null, today), next?.date ? `Saved. Follow up ${sayDay(next.date, today)}.` : "Saved.", new Map(audio && clip ? [[audio, clip]] : []));
    setText(""); setLater(null); setWhy(""); setDate(""); voice.clear();
  }

  return (
    <form className="composer" onSubmit={save}>
      <h3>Note a conversation</h3>
      <Chips label="How you spoke" options={CHANNELS} value={[ch]} onToggle={setCh} />
      <label><span className="sr">What was said</span><textarea ref={box} rows={3} value={text} onChange={(e) => { words.drop(); setText(e.target.value); }} placeholder="What was said?" /></label>
      {(words.can || voice.can) && <div className="actions voice">
        {words.can && !voice.recording && <button type="button" className="button" onClick={() => (words.listening ? words.stop() : words.start())}><Icon name={words.listening ? "stop" : "mic"} />{words.listening ? "Stop" : "Dictate"}</button>}
        {voice.can && !voice.recording && !words.listening && !voice.clip && <button type="button" className="button" onClick={record}><Icon name="wave" />Record voice note</button>}
        {voice.recording && <button type="button" className="button" onClick={stopRecording}><Icon name="stop" />Stop recording <Clock /></button>}
        {voice.clip && <div className="kept"><Player blob={voice.clip} /><button type="button" className="icon-button" aria-label="Remove voice note" onClick={voice.clear}><Icon name="close" /></button></div>}
      </div>}
      <Listening words={words} />
      {voice.problem && <p className="error" role="alert">{voice.problem}</p>}
      <div className="quick">{QUICK.map((q) => <button key={q} type="button" className="link" onClick={() => setText((t) => (t ? `${t.replace(/[.\s]*$/, "")}. ${q}` : q))}>{q}</button>)}</div>
      <div className="field"><span>Speak again</span><Chips label="Speak again" options={LATER} value={later ? [later] : []} onToggle={(id) => setLater(later === id ? null : id)} /></div>
      {later && <div className="pair">{later === "pick" && <label className="field"><span>Day</span><input type="date" required min={today} value={day} onChange={(e) => setDay(e.target.value)} /></label>}
        <label className="field"><span>What for?</span><input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Send the details" /></label></div>}
      <div className="composer-end">
        <label className="field inline"><span>Happened on</span><input type="date" max={today} value={date || today} onChange={(e) => setDate(e.target.value)} /></label>
        <button className="button primary">Save</button>
      </div>
      {finishes && <p className="muted">Saving also marks the current follow-up as done.</p>}
    </form>
  );
}

function History({ contact, today }: { contact: Contact; today: Day }) {
  const [all, setAll] = useState(false);
  // Newest day first; within a day, the one written last comes first.
  const log = contact.log.map((e, i) => ({ e, i })).sort((a, b) => b.e.date.localeCompare(a.e.date) || b.i - a.i).map(({ e }) => e);
  return (
    <section>
      <h3>History</h3>
      {log.length === 0 && <p className="none-yet">No conversations yet. The first one you save will show here.</p>}
      <ol className="history">
        {(all ? log : log.slice(0, 6)).map((e) => (
          <li key={e.id}><p className="muted"><strong>{labelOf(CHANNELS, e.channel)}</strong> <time dateTime={e.date} title={e.date}>{sayDay(e.date, today)}</time></p>{e.text && <p className="prose">{e.text}</p>}{e.audio && <SavedClip id={e.audio} call={e.id.startsWith("call-")} />}{e.audio && <Transcript contact={contact} entry={e} />}
            <button className="icon-button small" aria-label={`Remove this ${labelOf(CHANNELS, e.channel)} entry`} onClick={() => changeMany([contact.id], (c) => ({ ...c, log: c.log.filter((x) => x.id !== e.id) }), "Entry removed.")}><Icon name="close" /></button></li>
        ))}
      </ol>
      {!all && log.length > 6 && <button className="link" onClick={() => setAll(true)}>Show all {log.length}</button>}
    </section>
  );
}

/** What was said in a recording. Nothing about someone marked not relevant is sent anywhere, so for them there are no buttons. */
function Transcript({ contact, entry }: { contact: Contact; entry: LogEntry }) {
  const server = useSync(), nav = useNav();
  const [busy, setBusy] = useState(false), [written, setWritten] = useState(false), [problem, setProblem] = useState("");
  async function write() {
    setBusy(true); setProblem("");
    const got = await writeDown(entry.audio!);
    setBusy(false);
    if ("problem" in got) return setProblem(got.problem);
    setWritten(true);
    update(contact.id, (c) => ({ ...c, log: c.log.map((e) => (e.id === entry.id ? { ...e, transcript: got.text } : e)) }));
  }
  function sort() {
    if (bringIn(contact.id, `${labelOf(CHANNELS, entry.channel)} on ${entry.date}`, entry.transcript!)) nav.show("ask");
    else say("Whis is still busy with something else. Try again when he is done.");
  }
  if (entry.transcript) return (
    <>
      <details open={written}><summary className="link">What was said</summary><p className="prose">{entry.transcript}</p></details>
      {server.claude && !contact.personal && <button className="button clip" onClick={sort}>Sort with Whis</button>}
    </>
  );
  if (!server.on || contact.personal) return null;
  return (
    <>
      <button className="button clip" disabled={busy} onClick={() => void write()}><Icon name="edit" />{busy ? "Writing it down…" : "Write down"}</button>
      {problem && <p className="error" role="alert">{problem}</p>}
    </>
  );
}

/* ---------- work done together ---------- */

function Jobs({ contact }: { contact: Contact }) {
  const [adding, setAdding] = useState(false);
  const [vertical, setVertical] = useState<VerticalId>(contact.verticals.find((v) => setup.kinds.some((k) => k.id === v)) ?? setup.kinds[0]?.id ?? "");
  const [title, setTitle] = useState(""), [year, setYear] = useState("");
  function save(e: FormEvent) {
    e.preventDefault();
    update(contact.id, (c) => ({ ...c, jobs: [...c.jobs, { id: newId(), vertical, title: title.trim(), year: year.trim() }], verticals: !vertical || c.verticals.includes(vertical) ? c.verticals : [...c.verticals, vertical] }));
    setTitle(""); setYear(""); setAdding(false);
  }
  const jobs = [...contact.jobs].sort((a, b) => b.year.localeCompare(a.year));
  return (
    <section>
      <div className="section-head"><h3>Work done together</h3>{!adding && <button className="button" onClick={() => setAdding(true)}>Add work</button>}</div>
      {jobs.length > 0 && <ul className="plain">{jobs.map((j) => <li key={j.id}><span><strong>{j.title || labelOf(setup.kinds, j.vertical)}</strong> <span className="muted">{[j.title && labelOf(setup.kinds, j.vertical), j.year].filter(Boolean).join(", ")}</span></span>
        <button className="icon-button small" aria-label={`Remove ${j.title || j.vertical}`} onClick={() => changeMany([contact.id], (c) => ({ ...c, jobs: c.jobs.filter((x) => x.id !== j.id) }), "Work removed.")}><Icon name="close" /></button></li>)}</ul>}
      {jobs.length === 0 && !adding && <p className="none-yet">Deals, projects, favours: whatever you have done together.</p>}
      {adding && <form className="subform" onSubmit={save}>
        {setup.kinds.length > 0 && <Chips label="Kind of work" options={setup.kinds} value={[vertical]} onToggle={setVertical} />}
        <div className="pair"><label className="field"><span>What was it?</span><input autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Finished their project" /></label>
          <label className="field short"><span>Year</span><input inputMode="numeric" pattern="[0-9]{4}" title="Four digits, like 2024" value={year} onChange={(e) => setYear(e.target.value)} placeholder="2024" /></label></div>
        <div className="actions"><button className="button primary">Add work</button><button type="button" className="button" onClick={() => setAdding(false)}>Cancel</button></div>
      </form>}
    </section>
  );
}

/* ---------- who they know ---------- */

export const WAYS = LINK_KINDS.flatMap((k) => (k.reverse === k.label ? [{ id: k.id as string, label: k.label as string }] : [{ id: k.id as string, label: k.label as string }, { id: `${k.id}:reverse`, label: k.reverse as string }]));

function Connections({ contact, contacts, nav }: { contact: Contact; contacts: Contact[]; nav: Nav }) {
  const [adding, setAdding] = useState(false);
  const [way, setWay] = useState(WAYS[0]!.id), [q, setQ] = useState("");
  const mine = neighbourMap(contacts.filter((c) => !c.personal || c.id === contact.id)).get(contact.id) ?? [];
  const byId = new Map(contacts.map((c) => [c.id, c]));
  const found = q.trim() ? contacts.filter((c) => c.id !== contact.id && !c.personal && matches(c, q)).slice(0, 5) : [];

  function connect(other: Contact) {
    const [kind, reverse] = way.split(":") as [LinkKind, string?];
    const [owner, to] = reverse ? [other.id, contact.id] : [contact.id, other.id];
    if (!mine.some((n) => n.id === other.id && n.link.kind === kind)) update(owner, (c) => ({ ...c, links: [...c.links, { to, kind }] }));
    setQ(""); setAdding(false);
  }
  return (
    <section>
      <div className="section-head"><h3>Connected to</h3>{!adding && <button className="button" onClick={() => setAdding(true)}>Connect</button>}</div>
      {mine.length > 0 && <ul className="plain">{mine.map((n) => <li key={n.ownerId + n.id + n.link.kind}><span><span className="muted">{n.label}</span> <button className="link" onClick={() => nav.openCard(n.id)}>{displayName(byId.get(n.id)!)}</button></span>
        <button className="icon-button small" aria-label={`Disconnect ${displayName(byId.get(n.id)!)}`} onClick={() => update(n.ownerId, (c) => ({ ...c, links: c.links.filter((l) => !(l.to === n.link.to && l.kind === n.link.kind)) }))}><Icon name="close" /></button></li>)}</ul>}
      {mine.length === 0 && !adding && <p className="none-yet">Who introduced them? Who do they work with?</p>}
      {adding && <div className="subform">
        <Chips label="How they are connected" options={WAYS} value={[way]} onToggle={setWay} />
        <label className="field"><span>Who?</span><input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a name or number" /></label>
        {found.length > 0 && <ul className="plain">{found.map((c) => <li key={c.id}><button className="link" onClick={() => connect(c)}>{displayName(c)}</button><span className="muted">{c.company || c.area || c.phones[0]}</span></li>)}</ul>}
        {q.trim() && found.length === 0 && <p className="muted">Nobody in your deck matches. Add them as a person first.</p>}
        <div className="actions"><button type="button" className="button" onClick={() => setAdding(false)}>Cancel</button></div>
      </div>}
    </section>
  );
}

/* ---------- add and edit ---------- */

function PersonForm({ contacts, contact, nav, onDone }: { contacts: Contact[]; contact?: Contact; nav: Nav; onDone: (c: Contact) => void }) {
  const [opened] = useState(contact), [d, setD] = useState(() => contact ?? newContact());
  const [phones, setPhones] = useState(() => (d.phones.length ? d.phones : [""]));
  const [missing, setMissing] = useState(false);
  const [typedTags, setTags] = useState(() => d.tags.join(", "));
  const tags = splitTags(typedTags), used = allTags(contacts).slice(0, 12);
  const field = (key: "name" | "email" | "company" | "trade" | "area" | "about") => ({ value: d[key], onChange: (e: { target: { value: string } }) => setD({ ...d, [key]: e.target.value }) });
  const numbers = phones.map((p) => p.trim()).filter(Boolean);
  const twin = findSamePhone(contacts, numbers, contact?.id);

  function save(e: FormEvent) {
    e.preventDefault();
    if (!d.name.trim() && numbers.length === 0) { setMissing(true); return; }
    const edits = { name: d.name.trim(), phones: numbers, email: d.email.trim(), company: d.company.trim(), trade: d.trade.trim(), area: d.area.trim(), about: d.about.trim(), roles: d.roles, verticals: d.verticals, tags };
    // Only what was changed here is saved: sync may have brought something new to this card since it was opened.
    if (opened) update(opened.id, (c) => merge3(opened, { ...opened, ...edits, personal: opened.personal && edits.roles.every((r) => opened.roles.includes(r)), updatedAt: Date.now() }, c));
    else void put([{ ...d, ...edits }]);
    say(contact ? "Changes saved." : `${edits.name || numbers[0]} added.`);
    onDone({ ...d, ...edits });
  }
  return (
    <form className="person-form" onSubmit={save} noValidate>
      <label className="field"><span>Name</span><input autoFocus={!contact} autoComplete="off" autoCapitalize="words" aria-invalid={missing || undefined} aria-describedby={missing ? "missing" : undefined} {...field("name")} /></label>
      {missing && <p id="missing" className="error" role="alert">Enter a name or a phone number.</p>}
      {phones.map((p, i) => <label key={i} className="field"><span>{i === 0 ? "Phone" : "Another number"}</span><input type="tel" autoComplete="off" value={p} onChange={(e) => setPhones(phones.map((x, j) => (j === i ? e.target.value : x)))} /></label>)}
      {numbers.length === phones.length && <button type="button" className="link" onClick={() => setPhones([...phones, ""])}>Add another number</button>}
      {twin && <p className="notice flat" role="status"><span>{displayName(twin)} already has this number.</span><button type="button" className="button" onClick={() => nav.openCard(twin.id)}>Open their card</button></p>}
      <div className="field"><span>Who are they?</span><Chips label="Who are they?" options={setup.roles} value={d.roles} onToggle={(r) => setD({ ...d, roles: toggle(d.roles, r) })} /></div>
      {setup.kinds.length > 0 && <div className="field"><span>What are they involved in?</span><Chips label="What are they involved in?" options={setup.kinds} value={d.verticals} onToggle={(v) => setD({ ...d, verticals: toggle(d.verticals, v) })} /></div>}
      <div className="field"><label className="field"><span>Tags</span><input autoComplete="off" autoCapitalize="none" placeholder="Separate with commas" value={typedTags} onChange={(e) => setTags(e.target.value)} /></label>
        {used.length > 0 && <Chips label="Tags you use" options={used} value={tags} onToggle={(t) => setTags(toggle(tags, t).join(", "))} />}</div>
      <div className="pair"><label className="field"><span>What they do</span><input placeholder="Designer" {...field("trade")} /></label><label className="field"><span>Company</span><input {...field("company")} /></label></div>
      <div className="pair"><label className="field"><span>Area</span><input placeholder="City or neighbourhood" {...field("area")} /></label><label className="field"><span>Email</span><input type="email" autoComplete="off" autoCapitalize="none" {...field("email")} /></label></div>
      <label className="field"><span>About them</span><textarea rows={4} placeholder="What they need, what they offer, how you met" {...field("about")} /></label>
      <div className="actions sticky"><button className="button primary">{contact ? "Save changes" : "Add person"}</button></div>
    </form>
  );
}
