"use client";
// Setting the deck up without a server: Whis's questions, asked by the app itself, and a form to change the answers later.
import { useState, type FormEvent } from "react";
import { problemWith, setup, type Contact } from "../lib/deck.ts";
import { COUNTRIES } from "../lib/phone-match-key.ts";
import { say, saveSetup } from "../lib/store.ts";
import { LIMITS, TEMPLATES, buildSetup, templateFor, type Setup } from "../lib/setup.ts";
import { Chips } from "./ui.tsx";

const SILENCES = [{ id: "14", label: "Two weeks" }, { id: "30", label: "A month" }, { id: "90", label: "Three months" }] as const;
const names = () => new Intl.DisplayNames(undefined, { type: "region" });
/** "elsewhere" stands for no home country: the numbers then need their country code. */
const places = () => { const say = names(); return [...COUNTRIES.map((c) => ({ id: c.region, label: say.of(c.region) ?? c.region })).sort((a, b) => a.label.localeCompare(b.label)), { id: "elsewhere", label: "Elsewhere, or many" }]; };

export function Interview() {
  const [field, setField] = useState(""), [region, setRegion] = useState(""), [quiet, setQuiet] = useState("");
  const template = TEMPLATES.find((t) => t.id === field), all = places(), here = new Intl.Locale(navigator.language).region;
  // Where the device says it is comes first, so the likely answer is one tap away.
  const near = [...all].sort((a, b) => Number(b.id === here) - Number(a.id === here));
  const asked = [
    { ask: "What is your network for?", options: TEMPLATES, value: field, pick: setField },
    { ask: "Where are most of their phone numbers from?", options: near, value: region, pick: setRegion },
    { ask: "When has someone been quiet for too long?", options: SILENCES, value: quiet, pick: setQuiet },
  ];
  const at = asked.findIndex((q) => !q.value), shown = at < 0 ? asked : asked.slice(0, at + 1);
  const plan: Setup | null = template && at < 0 ? { ...templateFor(template.id), region: region === "elsewhere" ? "" : region, quietAfter: Number(quiet) } : null;
  return (
    <ol className="talk" role="log">
      {shown.flatMap((q) => [
        <li key={q.ask}><p className="prose">{q.ask}</p>{!q.value && <Chips label={q.ask} options={q.options as readonly { id: string; label: string }[]} value={[]} onToggle={q.pick} />}</li>,
        ...(q.value ? [<li key={`${q.ask}!`} className="user"><p className="prose">{(q.options as readonly { id: string; label: string }[]).find((o) => o.id === q.value)!.label}</p></li>] : []),
      ])}
      {plan && <li><div className="changes" role="group" aria-label="The proposed setup">
        <p><strong>Then I would lay it out like this.</strong></p>
        <Layout of={plan} />
        <div className="actions"><button className="button primary" onClick={() => { saveSetup(plan); say("Your deck is set up."); }}>Set it up</button><button className="button" onClick={() => { setField(""); setRegion(""); setQuiet(""); }}>Start over</button></div>
        <p className="muted">Everything can be changed later in Settings.</p>
      </div></li>}
    </ol>
  );
}

const Layout = ({ of }: { of: Setup }) => (
  <ul>
    {of.groups.map((g) => <li key={g.id}>{g.label}: {of.roles.filter((r) => r.group === g.id).map((r) => r.label).join(", ")}</li>)}
    {of.kinds.length > 0 && <li>Kinds of work: {of.kinds.map((k) => k.label).join(", ")}</li>}
  </ul>
);

type Line = { id?: string; label: string };
const blank = (lines: Line[], most: number): Line[] => (lines.length < most ? [...lines, { label: "" }] : lines);

/** Every name in the setup as a text field. An emptied one is removed, and an id keeps a renamed one the same thing on every card. */
export function SetupForm({ contacts, onDone }: { contacts: Contact[]; onDone: () => void }) {
  const [field, setField] = useState(setup.field), [about, setAbout] = useState(setup.about), [quiet, setQuiet] = useState(String(setup.quietAfter)), [region, setRegion] = useState(setup.region);
  const [groups, setGroups] = useState(() => blank(setup.groups, LIMITS.groups[1]).map((g) => ({ ...g, roles: blank(setup.roles.filter((r) => r.group === g.id), LIMITS.rolesPerGroup) as Line[] })));
  const [kinds, setKinds] = useState<Line[]>(() => blank(setup.kinds, LIMITS.kinds)), [problem, setProblem] = useState("");
  const put = (list: Line[], i: number, label: string, most: number) => { const next = list.map((x, k) => (k === i ? { ...x, label } : x)); return next.every((x) => x.label) ? blank(next, most) : next; };
  const kept = <T extends Line>(list: T[]) => list.filter((x) => x.label.trim());
  function save(e: FormEvent) {
    e.preventDefault();
    const next = buildSetup({ field, about, groups: kept(groups).map((g) => ({ ...g, roles: kept(g.roles) })), kinds: kept(kinds), quiet_after_days: Number(quiet), region }, setup), wrong = problemWith(next, contacts);
    if (wrong) return setProblem(wrong);
    saveSetup(next); say("Setup saved."); onDone();
  }
  return (
    <form className="setup" onSubmit={save}>
      <label className="field"><span>What the deck is for</span><input value={field} maxLength={80} onChange={(e) => setField(e.target.value)} /></label>
      <label className="field"><span>What you want from your network</span><textarea rows={3} value={about} maxLength={1000} onChange={(e) => setAbout(e.target.value)} /></label>
      {groups.map((g, i) => (
        <fieldset key={i}><legend className="sr">{g.label || "New group"}</legend>
          <label className="field"><span>Group {i + 1}</span><input value={g.label} maxLength={LIMITS.label} placeholder="Add a group" onChange={(e) => setGroups(groups.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} /></label>
          <div className="roles">{g.roles.map((r, k) => <input key={k} aria-label={`Role ${k + 1} in ${g.label || `group ${i + 1}`}`} value={r.label} maxLength={LIMITS.label} placeholder="Add a role" onChange={(e) => setGroups(groups.map((x, n) => (n === i ? { ...x, roles: put(x.roles, k, e.target.value, LIMITS.rolesPerGroup) } : x)))} />)}</div>
        </fieldset>
      ))}
      <fieldset><legend className="field"><span>Kinds of work</span></legend><div className="roles">{kinds.map((x, k) => <input key={k} aria-label={`Kind of work ${k + 1}`} value={x.label} maxLength={LIMITS.label} placeholder="Add a kind" onChange={(e) => setKinds(put(kinds, k, e.target.value, LIMITS.kinds))} />)}</div></fieldset>
      <label className="field"><span>Gone quiet after this many days</span><input type="number" inputMode="numeric" min={7} max={365} value={quiet} onChange={(e) => setQuiet(e.target.value)} /></label>
      <label className="field"><span>Country of numbers without a country code</span><select value={region || "elsewhere"} onChange={(e) => setRegion(e.target.value === "elsewhere" ? "" : e.target.value)}>{places().map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
      {problem && <p className="error" role="alert">{problem}</p>}
      <div className="actions"><button className="button primary">Save</button><button type="button" className="button" onClick={onDone}>Cancel</button></div>
    </form>
  );
}

/** In Settings: what the deck is set up for, and the ways to change it. */
export function SetupSection({ contacts, askWhis }: { contacts: Contact[]; askWhis: (() => void) | null }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="block">
      <h2>Your setup</h2>
      {open ? <SetupForm contacts={contacts} onDone={() => setOpen(false)} /> : <>
        <p>{setup.field || "This deck uses the general layout."}</p>
        <Layout of={setup} />
        <div className="actions">{askWhis && <button className="button primary" onClick={askWhis}>Ask Whis to change it</button>}<button className="button" onClick={() => setOpen(true)}>Edit by hand</button></div>
      </>}
    </section>
  );
}
