"use client";
import { useState } from "react";
import { type Contact, isUnsorted, toDay } from "../lib/deck.ts";
import { FileProblem, forCrm, planFile, toCsv, toGraph, type Plan } from "../lib/files.ts";
import type { Nav } from "../lib/nav.ts";
import { clipIds, contactsNow, download, put, say, saveBackup, useDeck } from "../lib/store.ts";
import { useSync } from "../lib/sync.ts";
import { applyTheme, themeNow, type Theme } from "../lib/theme.ts";
import { LANGUAGES, setSpokenLanguage, spokenLanguage } from "../lib/voice.ts";
import { PhoneSection, ServerSection } from "./Sync.tsx";
import { Chips, Header } from "./ui.tsx";

const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`, sounds = (n: number) => `${n} ${n === 1 ? "recording" : "recordings"}`;

export function Settings({ contacts, nav }: { contacts: Contact[]; nav: Nav }) {
  const { backedUpAt } = useDeck();
  const { on } = useSync();
  const [plan, setPlan] = useState<{ file: File; from: Contact[]; plan: Plan } | null>(null);
  const [problem, setProblem] = useState("");
  const [over, setOver] = useState(false);
  const [theme, setTheme] = useState<Theme>(themeNow);
  const [language, setLanguage] = useState(spokenLanguage);
  const ready = forCrm(contacts).length, waiting = contacts.filter(isUnsorted).length;
  const stamp = toDay(new Date());

  async function look(file: File) {
    const text = await file.text(), from = contactsNow(), found = planFile(file.name, text, from), have = found.recordings.size ? await clipIds() : new Set();
    return { file, from, plan: { ...found, recordings: new Map([...found.recordings].filter(([id]) => !have.has(id))) } };
  }
  async function read(file: File | undefined) {
    setProblem(""); setPlan(null); setOver(false);
    if (!file) return;
    try { setPlan(await look(file)); }
    catch (e) {
      if (e instanceof FileProblem) return setProblem(e.message);
      console.error(e);
      setProblem("This file could not be read. Try exporting it again.");
    }
  }
  async function apply() {
    if (!plan) return;
    setPlan(null);
    // The deck may have changed while the plan was on screen, here or through sync. An old plan would undo that.
    const { added, updated, kind, recordings } = (plan.from === contactsNow() ? plan : await look(plan.file)).plan;
    void put([...added, ...updated], [], recordings);
    say(added.length || !recordings.size ? `${people(added.length)} added.` : `${sounds(recordings.size)} brought back.`);
    if (kind === "people" && added.some(isUnsorted)) nav.show("sort");
  }

  const p = plan?.plan;
  return (
    <>
      <Header title="Settings" />
      <PhoneSection nav={nav} />
      <ServerSection nav={nav} />
      <section className="block">
        <h2>Bring in contacts</h2>
        <p>From your phone: open Contacts, choose Share or Export, and pick the .vcf file. Spreadsheets (.csv) and Network Deck backups work too.</p>
        <label className="drop" data-over={over || undefined} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); void read(e.dataTransfer.files[0]); }}>
          <input type="file" accept=".vcf,.csv,.json,text/vcard,text/x-vcard,text/csv,application/json" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ""; }} />
          <strong>Choose a file</strong><span className="muted">or drop it here</span>
        </label>
        {problem && <p className="error" role="alert">{problem}</p>}
        {p && <div className="plan" role="status">
          <p><strong>{plan.file.name}</strong></p>
          <ul>
            <li>{people(p.added.length)} to add</li>
            {p.updated.length > 0 && <li>{people(p.updated.length)} already here {p.kind === "backup" ? "will be merged" : "will get missing details filled in"}</li>}
            {p.unchanged > 0 && <li>{people(p.unchanged)} already here, nothing new</li>}
            {p.recordings.size > 0 && <li>{sounds(p.recordings.size)} to bring back</li>}
            {p.skipped > 0 && <li>{people(p.skipped)} left out, with no phone or email</li>}
          </ul>
          <div className="actions">{p.added.length + p.updated.length + p.recordings.size > 0 ? <><button className="button primary" onClick={() => void apply().catch((e) => { console.error(e); setProblem("This file could not be read. Try exporting it again."); })}>{p.added.length ? `Add ${people(p.added.length)}` : p.updated.length ? "Update details" : "Bring back recordings"}</button><button className="button" onClick={() => setPlan(null)}>Cancel</button></> : <button className="button" onClick={() => setPlan(null)}>OK</button>}</div>
        </div>}
      </section>

      <section className="block">
        <h2>Save a backup</h2>
        <p>{on ? "Your server holds a copy of your deck, but a deletion or mistake syncs too." : "Your deck lives only on this device."} A backup is one file with everything in it, voice notes included. Keep it somewhere else, like Google Drive, and use it to move your deck to another device.</p>
        <div className="actions"><button className="button primary" disabled={!contacts.length} onClick={saveBackup}>Save a backup</button>
          <span className="muted">{backedUpAt ? `Last saved ${new Date(backedUpAt).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })}` : "No backup saved from this device yet"}</span></div>
      </section>

      <section className="block">
        <h2>Dictation</h2>
        <p>Choose the language you speak. Your browser writes the words down, and may send the sound to its maker, such as Google or Apple, to do it.</p>
        <label className="field"><span>Language</span><select value={language} onChange={(e) => { setSpokenLanguage(e.target.value); setLanguage(e.target.value); }}>{LANGUAGES.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></label>
      </section>

      <section className="block">
        <h2>Send to your CRM</h2>
        <p>Exports {people(ready)}{waiting > 0 && `. ${waiting} not sorted yet will be left out`}. Anyone marked not relevant always stays here.</p>
        <div className="actions"><button className="button" disabled={!ready} onClick={async () => { if (await download(`network-deck-crm-${stamp}.json`, toGraph(contacts), "application/json")) say("Network downloaded."); }}>Network with connections (.json)</button>
          <button className="button" disabled={!ready} onClick={async () => { if (await download(`network-deck-crm-${stamp}.csv`, toCsv(contacts), "text/csv")) say("Spreadsheet downloaded."); }}>Contacts only (.csv)</button></div>
      </section>

      <section className="block">
        <h2>Appearance</h2>
        <Chips label="Appearance" options={[{ id: "system", label: "Same as device" }, { id: "light", label: "Light" }, { id: "dark", label: "Dark" }]} value={[theme]} onToggle={(t: Theme) => { applyTheme(t); setTheme(t); }} />
      </section>
    </>
  );
}
