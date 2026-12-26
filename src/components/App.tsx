"use client";
import { useEffect, useRef, useState } from "react";
import { isUnsorted } from "../lib/deck.ts";
import { keepUpdated } from "../lib/update.ts";
import { useNav, type View } from "../lib/nav.ts";
import { inPhoneApp, keepPhoneSynced } from "../lib/phone.ts";
import type { Door } from "../lib/assistant.ts";
import { hush, load, saveBackup, useDeck, useToday } from "../lib/store.ts";
import { keepSynced, takeOffer } from "../lib/sync.ts";
import { syncBrowserBar } from "../lib/theme.ts";
import { Ask } from "./Ask.tsx";
import { CardPanel } from "./Card.tsx";
import { Network } from "./Network.tsx";
import { Settings } from "./Settings.tsx";
import { Sort } from "./Sort.tsx";
import { UpdateNotice } from "./Update.tsx";
import { NO_FILTER, People, Today, type Filter } from "./Views.tsx";
import { SharedChat, useSharedChat } from "./WhatsApp.tsx";
import { Icon } from "./ui.tsx";

const TABS: { id: View; label: string }[] = [{ id: "ask", label: "Whis" }, { id: "today", label: "Today" }, { id: "people", label: "People" }, { id: "sort", label: "Sort" }, { id: "network", label: "Network" }, { id: "settings", label: "Settings" }];

export function App() {
  const { status, contacts, saveFailed, toast } = useDeck();
  const nav = useNav();
  const today = useToday();
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const main = useRef<HTMLElement>(null);
  const { arrived, drop } = useSharedChat(status === "ready", nav);

  useEffect(() => {
    const stops: (() => void)[] = [];
    let left = false;
    void load().then(() => { if (!left) stops.push(keepSynced(), keepPhoneSynced(), keepUpdated()); });
    syncBrowserBar();
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator && !inPhoneApp()) navigator.serviceWorker.register("/sw.js").catch((e) => console.error("Offline mode is not available", e));
    return () => { left = true; stops.forEach((stop) => stop()); };
  }, []);
  // A link from the server's dashboard, opened by the phone's camera or by the app.
  useEffect(() => {
    const look = () => { if (takeOffer()) nav.show("settings"); };
    look();
    window.addEventListener("hashchange", look);
    return () => window.removeEventListener("hashchange", look);
  }, []);
  useEffect(() => { if (nav.view !== "ask") main.current?.scrollTo(0, 0); }, [nav.view]);
  useEffect(() => {
    if (!nav.id) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) nav.closeCard(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const shared = { contacts, today, nav };
  const unsorted = contacts.filter(isUnsorted).length;
  const go = (d: Door) => { if (d.id) return nav.openCard(d.id); if (d.view === "people") setFilter({ ...NO_FILTER, ...d.filter }); nav.show(d.view); };
  return (
    <div className="app" data-card={nav.id ? "" : undefined}>
      <nav className="tabs" aria-label="Main">
        <p className="brand">Whisdeck</p>
        {TABS.map((t) => <button key={t.id} aria-current={nav.view === t.id ? "page" : undefined} onClick={() => nav.show(t.id)}><Icon name={t.id} /><span>{t.label}</span>{t.id === "sort" && unsorted > 0 && <span className="badge">{unsorted > 999 ? "999+" : unsorted}<span className="sr"> to sort</span></span>}</button>)}
      </nav>
      <main ref={main}>
        <UpdateNotice />
        {saveFailed && <div className="notice alarm" role="alert"><span><strong>Your last change is not saved on this device.</strong> The storage may be full. Save a backup now so nothing is lost.</span><button className="button" onClick={saveBackup}>Save a backup</button></div>}
        {status === "failed" ? <div className="empty"><p>This browser is not letting Whisdeck store anything. Leave private browsing, or allow site data for this page, then reload.</p><div className="actions"><button className="button primary" onClick={() => window.location.reload()}>Reload</button></div></div>
          : status === "loading" ? <p className="none-yet">Opening your deck…</p>
          : arrived && nav.view === "ask" ? <SharedChat key={arrived.chat?.title ?? ""} arrived={arrived} drop={drop} contacts={contacts} nav={nav} />
          : nav.view === "today" ? <Today {...shared} />
          : nav.view === "people" ? <People {...shared} filter={filter} setFilter={setFilter} />
          : nav.view === "sort" ? <Sort contacts={contacts} nav={nav} />
          : nav.view === "network" ? <Network {...shared} showList={(f) => { setFilter({ ...NO_FILTER, ...f }); nav.show("people"); }} />
          : nav.view === "ask" ? <Ask {...shared} go={go} />
          : <Settings contacts={contacts} nav={nav} />}
      </main>
      {nav.id && status === "ready" && <aside className="panel" aria-label="Contact card" key={nav.id}><CardPanel {...shared} /></aside>}
      <div className="toast-area" role="status">{toast && <div className="toast"><span>{toast.text}</span>{toast.undo && <button className="link" onClick={() => { toast.undo!(); hush(); }}>Undo</button>}</div>}</div>
    </div>
  );
}
