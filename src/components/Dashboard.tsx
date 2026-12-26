"use client";
// The owner's page on their own server: devices, the Claude API key, other systems, and what is still missing. It is not part of the phone app.
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { encode } from "uqr";
import { syncBrowserBar } from "../lib/theme.ts";
import { Icon } from "./ui.tsx";

type Holder = { id: string; name: string; made: string; seen: string | null };
type Inside = { in: true; devices: Holder[]; agents: Holder[]; people: number; recordings: boolean; claude: { state: "ready" | "locked" | "none"; end?: string }; version: string; latest?: string };
type Status = Inside | { in: false; setup?: "password" };
type Code = { code: string; until: number };

const WHY: Record<string, string> = {
  "wrong password": "This is not the owner password. It is the value of OWNER_PASSWORD on your server.",
  "too many tries": "Too many tries. Wait 15 minutes, then try again.",
  database: "The server cannot reach its database. Check that DATABASE_URL is set and that the database is running, then reload this page.",
};
class Trouble extends Error {}

async function owner<T>(body?: object): Promise<T> {
  let r: Response;
  try { r = await fetch("/api/owner", body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}); }
  catch { throw new Trouble("The server did not answer. Check that it is running, and your internet connection."); }
  const got = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (r.ok && got) return got;
  if (!got) throw new Trouble("There is no Whisdeck server at this address. Open the dashboard at your server's own address.");
  throw new Trouble(r.status === 401 ? "signed out" : WHY[got.error ?? ""] ?? "Something went wrong on the server. Its log says what.");
}

const since = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function Dashboard() {
  const [status, setStatus] = useState<Status | null>(null), [problem, setProblem] = useState("");
  const asked = useRef(0);
  /** Runs one request, shows what went wrong, and goes back to the sign-in form when the session is over. */
  const run = useCallback(async <T,>(body?: object): Promise<T | null> => {
    setProblem(""); asked.current++;
    try { return await owner<T>(body); }
    catch (e) { if (!(e instanceof Trouble)) throw e; if (e.message === "signed out") setStatus({ in: false }); else setProblem(e.message); return null; }
  }, []);
  useEffect(() => { syncBrowserBar(); void run<Status>().then((s) => { if (s) setStatus(s); }); }, [run]);
  /** Looks again quietly: what goes wrong here is shown when the owner next does something. */
  const refresh = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    const before = asked.current;
    // An answer from before the owner's last click would bring back what was just removed.
    try { const s = await owner<Status>(); if (before === asked.current) setStatus(s); } catch (e) { if (!(e instanceof Trouble)) throw e; }
  }, []);

  return (
    <main className="dashboard">
      <header className="top"><div><h1>Your server</h1><p className="muted">Whisdeck</p></div>
        {status?.in && <button className="button" onClick={async () => { const s = await run<Status>({ do: "sign-out" }); if (s) setStatus(s); }}>Sign out</button>}</header>
      {problem && <p className="notice alarm" role="alert">{problem}</p>}
      {!status ? !problem && <p className="none-yet">Opening…</p>
        : status.in ? <Signed status={status} setStatus={setStatus} run={run} refresh={refresh} />
        : status.setup ? <section className="block"><h2>Set the owner password first</h2><p>This server has no owner password, so nobody can use it yet. Set <code>OWNER_PASSWORD</code> to a random text of 16 characters or more where the server runs, start it again, then reload this page.</p></section>
        : <SignIn run={run} done={setStatus} />}
    </main>
  );
}

type Run = <T>(body?: object) => Promise<T | null>;

function SignIn({ run, done }: { run: Run; done: (s: Status) => void }) {
  const [password, setPassword] = useState(""), [busy, setBusy] = useState(false);
  if (!window.isSecureContext) return <section className="block"><h2>Open this page over https</h2><p>Your password would travel unprotected at this address. Use the address that starts with https.</p></section>;
  async function signIn(e: FormEvent) { e.preventDefault(); setBusy(true); const s = await run<Status>({ do: "sign-in", password }); setBusy(false); if (s) done(s); }
  return (
    <section className="block"><h2>Sign in</h2>
      <form className="connect" onSubmit={signIn}>
        <input type="text" name="username" autoComplete="username" value="owner" readOnly hidden />
        <label className="field"><span>Owner password</span><input type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <div className="actions"><button className="button primary" disabled={busy || !password}>{busy ? "Signing in…" : "Sign in"}</button></div>
      </form></section>
  );
}

const Step = ({ done, children }: { done: boolean; children: ReactNode }) => <li data-done={done || undefined}><span className="tick" aria-hidden="true"><Icon name="check" /></span><span>{children}<span className="sr">{done ? " Done." : " Not done yet."}</span></span></li>;

function Signed({ status, setStatus, run, refresh }: { status: Inside; setStatus: (s: Status) => void; run: Run; refresh: () => Promise<void> }) {
  const { devices, agents, people, recordings, claude, version, latest } = status, ready = recordings && claude.state === "ready" && devices.length > 0;
  return (
    <>
      {!ready && <section className="block"><h2>Setting up</h2>
        <ul className="steps">
          <Step done>The database works.</Step>
          <Step done={recordings}>{recordings ? "Recordings have a place to be kept." : "Recordings have nowhere to go. Connect a private Vercel Blob store, or set DATA_DIR to a folder."}</Step>
          <Step done={claude.state === "ready"}>{claude.state === "ready" ? "Whis has a Claude API key." : "Add your Claude API key below, if you want Whis."}</Step>
          <Step done={devices.length > 0}>{devices.length > 0 ? "A device is connected." : "Add your phone and your computer below."}</Step>
        </ul></section>}
      <div className="columns">
        <div>
          <Devices devices={devices} people={people} setStatus={setStatus} run={run} refresh={refresh} />
          <ClaudeKey claude={claude} setStatus={setStatus} run={run} />
        </div>
        <div>
          <Systems agents={agents} setStatus={setStatus} run={run} />
          <Version version={version} latest={latest} />
        </div>
      </div>
    </>
  );
}

/** Who holds a token, when it was last used, and a way to take it back that asks once more. */
function Holders({ list, used, action, after, remove }: { list: Holder[]; used: string; action: (name?: string) => string; after: string; remove: (id: string) => Promise<void> }) {
  const [asking, setAsking] = useState<string | null>(null);
  return (
    <>
      {list.length > 0 && <ul className="plain">{list.map((d) => <li key={d.id}>
        <span><strong>{d.name}</strong> <span className="muted">{d.seen ? `${used} ${since(d.seen)}` : `added ${since(d.made)}`}</span></span>
        {asking === d.id ? <span className="actions"><button className="button destroy" onClick={async () => { setAsking(null); await remove(d.id); }}>{action()}</button><button className="button" onClick={() => setAsking(null)}>Keep</button></span>
          : <button className="link danger" aria-label={action(d.name)} onClick={() => setAsking(d.id)}>{action()}</button>}</li>)}</ul>}
      {asking && <p role="status">{after}</p>}
    </>
  );
}

function Devices({ devices, people, setStatus, run, refresh }: { devices: Holder[]; people: number; setStatus: (s: Status) => void; run: Run; refresh: () => Promise<void> }) {
  const [offer, setOffer] = useState<Code | null>(null);
  const count = devices.length;
  // The new device shows up here by itself, and its code goes away.
  useEffect(() => { setOffer(null); }, [count]);
  useEffect(() => {
    const tick = setInterval(() => { if (offer && Date.now() > offer.until) setOffer(null); void refresh(); }, offer ? 3000 : 10_000);
    return () => clearInterval(tick);
  }, [offer, refresh]);
  const add = async () => { const made = await run<{ code: string; minutes: number }>({ do: "pair" }); return made && { code: `${made.code.slice(0, 5)}-${made.code.slice(5)}`, until: Date.now() + made.minutes * 60_000 }; };
  async function here() { const made = await add(); if (made) window.location.assign(`/#pair=${made.code}`); }

  return (
    <section className="block"><h2>Devices</h2>
      <p>{count ? `These can read and change the whole deck of ${people} ${people === 1 ? "person" : "people"}, and ask Whis.` : "No device is connected yet."}</p>
      <Holders list={devices} used="last here" action={(name) => (name ? `Remove ${name}` : "Remove")} after="A removed device can no longer sync or ask Whis. What is already on it stays there."
        remove={async (id) => { const s = await run<Status>({ do: "remove-device", id }); if (s) setStatus(s); }} />
      {offer ? <Pairing offer={offer} close={() => setOffer(null)} /> : <div className="actions"><button className="button primary" onClick={async () => setOffer(await add())}><Icon name="plus" />Add a device</button><button className="button" onClick={() => void here()}>Use the deck in this browser</button></div>}
    </section>
  );
}

function Pairing({ offer, close }: { offer: Code; close: () => void }) {
  const link = `${window.location.origin}/#pair=${offer.code}`;
  return (
    <div className="pairing">
      <Picture text={link} />
      <div>
        <p><strong>On your phone:</strong> point the camera at the picture and open the link.</p>
        <p><strong>Or by hand:</strong> in Whisdeck, open Settings, then Your server. Enter <code>{window.location.origin}</code> and this code:</p>
        <p className="code">{offer.code}</p>
        <p className="muted">It works once, until {new Date(offer.until).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}. Whoever has it can read your whole deck, so do not send it to anyone.</p>
        <div className="actions"><Copy text={link} what="the link" /><button className="button" onClick={close}>Close</button></div>
      </div>
    </div>
  );
}

function Copy({ text, what, autoFocus }: { text: string; what: string; autoFocus?: boolean }) {
  const [copied, setCopied] = useState(false);
  return <button type="button" className="button" autoFocus={autoFocus} onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), (e) => console.error("Could not copy", e))}>{copied ? "Copied" : `Copy ${what}`}</button>;
}

/** A QR code. Always dark on light, because many cameras cannot read the reverse. */
function Picture({ text }: { text: string }) {
  const { data, size } = encode(text, { ecc: "M", border: 3 });
  return <svg className="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Picture to scan with your phone's camera" shapeRendering="crispEdges"><path d={data.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : []))).join("")} /></svg>;
}

function ClaudeKey({ claude, setStatus, run }: { claude: Inside["claude"]; setStatus: (s: Status) => void; run: Run }) {
  const [key, setKey] = useState(""), [wrong, setWrong] = useState(""), [busy, setBusy] = useState(false), [changing, setChanging] = useState(false);
  async function save(e: FormEvent) {
    e.preventDefault(); setBusy(true); setWrong("");
    const s = await run<Status | { problem: string }>({ do: "claude-key", key: key.trim() });
    setBusy(false);
    if (!s) return;
    if ("problem" in s) return setWrong(s.problem);
    setKey(""); setChanging(false); setStatus(s);
  }
  return (
    <section className="block"><h2>Claude API key</h2>
      {claude.state === "ready" && !changing ? <>
        <p>Your Claude API key is saved, ending in {claude.end}. Your devices can ask Whis, but none of them can see the key.</p>
        <div className="actions"><button className="button" onClick={() => setChanging(true)}>Change the key</button><button className="link danger" onClick={async () => { const s = await run<Status>({ do: "forget-claude-key" }); if (s) setStatus(s); }}>Remove the key</button></div>
      </> : <form className="connect" onSubmit={save}>
        {claude.state === "locked" && <p>The saved key was locked with an earlier owner password and can no longer be read. Enter it again.</p>}
        <label className="field"><span>Your Claude API key</span><input type="password" autoComplete="off" spellCheck={false} placeholder="sk-ant-…" value={key} onChange={(e) => setKey(e.target.value)} /></label>
        {wrong && <p className="error" role="alert">{wrong}</p>}
        <div className="actions"><button className="button primary" disabled={busy || !key.trim()}>{busy ? "Checking…" : "Save the key"}</button>{changing && <button type="button" className="button" onClick={() => { setChanging(false); setKey(""); setWrong(""); }}>Cancel</button>}
          <a className="link" href="https://platform.claude.com/keys/api-keys" target="_blank" rel="noopener noreferrer">Get a key from the Claude Console</a></div>
        <ul className="facts">
          <li>Your Claude Console account pays for each question. You can set a spending limit there. Make a separate key for this server, so you can switch it off on its own.</li>
          <li>To answer, Whis reads the cards it needs. They go to Anthropic, which keeps them for up to 30 days. Cards marked not relevant are never sent.</li>
          <li>The key is stored locked with your owner password. If you change that password, enter the key again.</li>
        </ul>
      </form>}
    </section>
  );
}

function Systems({ agents, setStatus, run }: { agents: Holder[]; setStatus: (s: Status) => void; run: Run }) {
  const [name, setName] = useState(""), [busy, setBusy] = useState(false), [token, setToken] = useState("");
  async function create(e: FormEvent) {
    e.preventDefault(); setBusy(true);
    const s = await run<Inside & { token: string }>({ do: "add-agent", name });
    setBusy(false);
    if (!s) return;
    const { token: made, ...rest } = s;
    setStatus(rest); setToken(made); setName("");
  }
  const given = token ? [["Token", token, "the token"], ["MCP address, for an AI agent", `${window.location.origin}/api/mcp`, "the MCP address"], ["Graph address, for a CRM", `${window.location.origin}/api/graph`, "the graph address"]] as const : [];
  return (
    <section className="block"><h2>Other systems</h2>
      <p>A CRM or an AI agent can read your sorted people with a link and a token of its own. It can never change anything.</p>
      <Holders list={agents} used="last used" action={(who) => (who ? `Remove access for ${who}` : "Remove access")} after="It can no longer read your network. What it has already read stays with it."
        remove={async (id) => { const s = await run<Status>({ do: "remove-agent", id }); if (s) { setStatus(s); setToken(""); } }} />
      <p className="sr" role="status">{token && "Access created. Copy the token now: it is shown only once."}</p>
      {token && <div className="connect" key={token}>
        <p><strong>Copy the token now. It is shown only once.</strong> Whoever has it can read your sorted people.</p>
        {given.map(([label, value, what], i) => <div key={what}><p>{label}: <code>{value}</code></p><div className="actions"><Copy text={value} what={what} autoFocus={i === 0} /></div></div>)}
        <div className="actions"><button className="button" onClick={() => setToken("")}>Done</button></div>
      </div>}
      <form className="connect" onSubmit={create}>
        <label className="field"><span>Name of the system</span><input maxLength={60} placeholder="My CRM" value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="actions"><button className="button primary" disabled={busy || !name.trim()}>{busy ? "Creating…" : "Create access"}</button></div>
      </form>
    </section>
  );
}

function Version({ version, latest }: { version: string; latest?: string }) {
  return (
    <section className="block"><h2>Version</h2>
      <div role="status">
        <p>This server runs Whisdeck {version}.</p>
        {latest && <>
          <p><strong>Version {latest} is out.</strong> To update:</p>
          <ul className="facts">
            <li>Docker: it installs by itself within the hour if automatic updates are on. If they are off, run <code>docker compose pull app && docker compose up -d app</code></li>
            <li>Vercel: get the new code, then run <code>pnpm server</code></li>
          </ul>
        </>}
      </div>
    </section>
  );
}
