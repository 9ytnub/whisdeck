"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { newContact } from "../lib/deck.ts";
import type { Nav } from "../lib/nav.ts";
import { choosePhoneFolder, connectPhone, inPhoneApp, syncPhone, usePhone } from "../lib/phone.ts";
import { readAddress, serverAddress } from "../lib/server.ts";
import { put, say } from "../lib/store.ts";
import { connectServer, dropOffer, leaveServer, syncNow, useOffer, useSync, type Offer } from "../lib/sync.ts";

const at = (ms: number) => new Date(ms).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** Calls, contacts and recordings on this phone. Shown only inside the Android app. */
export function PhoneSection({ nav }: { nav: Nav }) {
  const { status, busy, problem, doneAt, strangers, found } = usePhone();
  if (!inPhoneApp()) return null;
  const allowed = status?.calls && status.contacts;
  return (
    <section className="block">
      <h2>This phone</h2>
      {allowed ? <p>New contacts and calls are added each time you open the app.{doneAt > 0 && ` Last checked at ${at(doneAt)}.`}</p>
        : <p>Let Whisdeck read your contacts and call history. Everyone in your phone book is added to Sort, and calls go on their cards.</p>}
      <div className="actions">{allowed ? <button className="button" disabled={busy} onClick={() => void syncPhone()}>{busy ? "Checking…" : "Check now"}</button> : <button className="button primary" onClick={() => void connectPhone()}>Allow contacts and calls</button>}</div>
      {allowed && <>
        <h3>Call recordings</h3>
        <p>{status.folder ? `Reading recordings from ${status.folder}. ${found} from the last 30 days.` : "Android does not let apps record calls, so your phone's own dialer does it. Turn on automatic call recording in the dialer's settings, then choose the folder it saves to."}</p>
        <p className="muted">Recordings are copied only for people you have sorted as business. Tell people when you record them.</p>
        <div className="actions"><button className={status.folder ? "button" : "button primary"} disabled={busy} onClick={() => void choosePhoneFolder()}>{status.folder ? "Change folder" : "Choose the recordings folder"}</button></div>
      </>}
      {problem && <p className="error" role="alert">{problem}</p>}
      {strangers.length > 0 && <>
        <h3>Recent numbers not in your deck</h3>
        <ul className="plain">{strangers.slice(0, 10).map((s) => <li key={s.number}><span><strong>{s.name || s.number}</strong> <span className="muted">{s.calls} {s.calls === 1 ? "call" : "calls"}</span></span>
          <button className="button" onClick={() => { const c = newContact({ name: s.name, phones: [s.number] }); void put([c]); void syncPhone(); nav.openCard(c.id); }}>Add</button></li>)}</ul>
      </>}
    </section>
  );
}

const EVERYTHING = "your whole deck, including not relevant people and recordings,";

/** The user's own server: sync between devices, and Claude. */
export function ServerSection({ nav }: { nav: Nav }) {
  const { on, claude, busy, problem, doneAt } = useSync();
  const address = serverAddress(), offer = useOffer(), box = useRef<HTMLElement>(null);
  useEffect(() => { if (offer) box.current?.scrollIntoView(); }, [offer]);
  return (
    <section ref={box} className="block">
      <h2>Your server</h2>
      {on && address ? <>
        <p role="status">{busy ? "Syncing…" : doneAt ? `Up to date at ${at(doneAt)}.` : "Waiting to sync."} Connected to {new URL(address).host}.</p>
        <p>{claude ? "Whis is ready. The Claude key stays on your server, and this device never sees it." : "Whis cannot talk yet. Add your Claude key in the dashboard."}</p>
        <div className="actions"><button className="button" disabled={busy} onClick={() => void syncNow()}>Sync now</button>{claude && <button className="button" onClick={() => nav.show("ask")}>Talk to Whis</button>}
          <Dashboard /><button className="link danger" onClick={() => void leaveServer()}>Disconnect this device</button></div>
      </> : <ConnectForm key={offer?.code} offer={offer} />}
      {on && offer && <p className="error" role="alert">This device is already connected. To use another server, disconnect it first, then open the link again.</p>}
      {problem && <p className="error" role="alert">{problem}</p>}
    </section>
  );
}

export const Dashboard = () => <a className="link" href={`${serverAddress()}/dashboard`} target="_blank" rel="noopener noreferrer">Open the dashboard</a>;

function ConnectForm({ offer }: { offer: Offer | null }) {
  // A deck opened from a server is most likely meant for that one.
  const [address, setAddress] = useState(() => offer?.server || serverAddress() || (!inPhoneApp() && window.location.protocol === "https:" ? window.location.origin : ""));
  const [code, setCode] = useState(offer?.code ?? ""), [wrong, setWrong] = useState(""), [busy, setBusy] = useState(false);
  const known = readAddress(address);
  async function connect(e: FormEvent) { e.preventDefault(); setBusy(true); setWrong(""); const why = await connectServer(address, code); setBusy(false); if (why) setWrong(why); else { dropOffer(); say("Connected. Your deck is syncing."); } }
  // Chrome opened the link from the phone's camera, but the app may be on this phone too. Naming the app keeps the code from any other.
  const app = offer && !inPhoneApp() && /Android/.test(navigator.userAgent) ? `intent://pair?${new URLSearchParams({ server: offer.server, pair: offer.code })}#Intent;scheme=networkdeck;package=app.networkdeck;end` : null;
  // Anyone can send a link to the app, so it must be plain where the deck would go.
  const linked = !!offer && inPhoneApp(), host = known && new URL(known).host;
  return (
    <form className="connect" onSubmit={connect}>
      <p>{offer ? <>Connect this device to <strong>{host ?? "your server"}</strong>?</> : "Sync between devices and talking to Whis run on a server of your own. Open its dashboard, choose Add a device, and scan the picture or enter the code here."}</p>
      {app && <a className="button primary" href={app}>Open in the Whisdeck app</a>}
      <label className="field"><span>Server address</span><input inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="https://" value={address} onChange={(e) => setAddress(e.target.value)} /></label>
      <label className="field"><span>Code from the dashboard</span><input autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="ABCDE-FGHJK" value={code} onChange={(e) => setCode(e.target.value)} /></label>
      <p className={linked ? "notice alarm" : "muted"}>{linked && "A link filled this in. Go on only if you just made it in your own dashboard. "}When you connect, {EVERYTHING} is copied to {host ?? "the server"}. Connect only to a server that is yours.</p>
      {wrong && <p className="error" role="alert">{wrong}</p>}
      <div className="actions"><button className={app ? "button" : "button primary"} disabled={busy || !address.trim() || !code.trim()}>{busy ? "Connecting…" : app ? "Connect this browser instead" : linked && host ? `Connect to ${host}` : "Connect"}</button></div>
    </form>
  );
}
