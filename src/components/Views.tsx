"use client";
import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { sweep } from "../lib/bulk.ts";
import { agenda, allTags, daysBetween, displayName, isUnsorted, labelOf, lastSpoke, matches, sayDay, setup, sidesOf, type ChannelId, type Contact, type Day, type RoleId, type SideId, type VerticalId } from "../lib/deck.ts";
import type { Nav } from "../lib/nav.ts";
import { backupAge, useDeck } from "../lib/store.ts";
import { useSync } from "../lib/sync.ts";
import { AskBox } from "./Ask.tsx";
import { BulkBar } from "./Bulk.tsx";
import { useHoldAndDrag } from "./holdAndDrag.ts";
import { useRowsInSight } from "./rowsInSight.ts";
import { Header, Icon, Mark, Marks, Reach, roleLine } from "./ui.tsx";

type Props = { contacts: Contact[]; today: Day; nav: Nav };

const AddButton = ({ nav }: { nav: Nav }) => (
  <button className="button primary" onClick={() => nav.openCard("new")}><Icon name="plus" />Add person</button>
);

const sayLate = (day: Day, today: Day) => { const n = daysBetween(day, today); return n > 30 ? `since ${sayDay(day, today)}` : `${n} ${n === 1 ? "day" : "days"} late`; };

type RowProps = {
  contact: Contact; note?: string; late?: boolean; today: Day; nav: Nav;
  /** Position in a list that is only partly drawn, for screen readers. */
  place?: number; of?: number;
  /** Whether this person is picked. Undefined while nobody is being selected. */
  on?: boolean; onPick?: (id: string, range: boolean) => void;
};

// Memoised so that dragging over a long list only redraws the rows whose tick changes.
const Row = memo(function Row({ contact, note, late, today, nav, place, of, on, onPick }: RowProps) {
  const last = lastSpoke(contact), choosing = on !== undefined;
  const click = (e: MouseEvent) => { if (onPick && (choosing || e.ctrlKey || e.metaKey)) onPick(contact.id, e.shiftKey); else nav.openCard(contact.id); };
  return (
    <li className="row" aria-posinset={place} aria-setsize={of} data-open={nav.id === contact.id || undefined} data-picked={on || undefined}>
      <button className="row-main" aria-pressed={on} onClick={click}>
        {choosing && <span className="tick" aria-hidden="true"><Icon name="check" /></span>}
        <Marks contact={contact} />
        <span className="who"><strong>{displayName(contact)}</strong><span className="muted">{note ?? roleLine(contact)}{contact.tags.length > 0 && <span className="hashes"> {contact.tags.map((t) => `#${t}`).join(" ")}</span>}</span></span>
        <span className={late ? "when late" : "when"}>{note === undefined ? (last ? `Spoke ${sayDay(last, today)}` : "") : contact.next ? (late ? sayLate(contact.next.date, today) : sayDay(contact.next.date, today)) : ""}</span>
      </button>
      {!choosing && <Reach contact={contact} onReach={(ch: ChannelId) => nav.openCard(contact.id, ch)} />}
    </li>
  );
});

/* ---------- Today ---------- */

export function Today({ contacts, today, nav }: Props) {
  const deck = useDeck();
  const { on, claude } = useSync();
  const { due, soon, quiet } = agenda(contacts, today);
  const unsorted = contacts.filter(isUnsorted).length;
  const age = backupAge(deck);
  const date = new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });

  if (contacts.length === 0) return (
    <>
      <Header title="Start your deck" />
      <div className="empty">
        <p>Bring in the contacts already on your phone, then say who each person is, a few at a time.</p>
        <div className="actions"><button className="button primary" onClick={() => nav.show("settings")}>Bring in contacts</button><button className="button" onClick={() => nav.openCard("new")}>Add one person</button></div>
        <p className="muted">Your deck stays on this device unless you connect a server of your own in Settings. Dictation also uses the internet.</p>
      </div>
    </>
  );

  return (
    <>
      <Header title="Today" sub={date}><AddButton nav={nav} /></Header>
      {on && claude && <AskBox nav={nav} placeholder="What happened? Tell Claude…" />}
      {unsorted > 0 && <button className="notice" onClick={() => nav.show("sort")}><Icon name="sort" /><span><strong>{unsorted} {unsorted === 1 ? "person" : "people"} to sort</strong> Say who they are so they show up in the right place.</span></button>}
      {age !== null && <button className="notice" onClick={() => nav.show("settings")}><Icon name="backup" /><span><strong>Save a backup</strong> {age === "never" ? "This device holds the only copy of your deck." : `The last one is ${age} days old.`}</span></button>}

      <section>
        <h2>Follow up now</h2>
        {due.length ? <ul className="rows">{due.map((c) => <Row key={c.id} contact={c} note={c.next!.note || roleLine(c)} late={daysBetween(c.next!.date, today) > 0} today={today} nav={nav} />)}</ul>
          : <p className="none-yet">Nobody is waiting on you today.</p>}
      </section>
      {soon.length > 0 && <section><h2>In the next 7 days</h2><ul className="rows">{soon.map((c) => <Row key={c.id} contact={c} note={c.next!.note || roleLine(c)} today={today} nav={nav} />)}</ul></section>}
      {quiet.length > 0 && <section>
        <h2>Keep in touch</h2>
        <p className="muted">No conversation in the last {setup.quietAfter} days, and nothing planned.</p>
        <ul className="rows">{quiet.slice(0, 5).map((c) => { const last = lastSpoke(c); return <Row key={c.id} contact={c} note={last ? `Last spoke ${sayDay(last, today)}` : "Nothing noted yet"} today={today} nav={nav} />; })}</ul>
      </section>}
    </>
  );
}

/* ---------- People ---------- */

export type Filter = { q: string; side: SideId | "all" | "unsorted" | "personal"; vertical: VerticalId | "all"; tag: string | "all"; role: RoleId | "all"; order: "name" | "recent" | "quiet" | "added" };
export const NO_FILTER: Filter = { q: "", side: "all", vertical: "all", tag: "all", role: "all", order: "name" };

const inSide = (c: Contact, side: Filter["side"]) =>
  side === "personal" ? c.personal : !c.personal && (side === "all" || (side === "unsorted" ? isUnsorted(c) : sidesOf(c).includes(side)));

const tabs = (): { id: Filter["side"]; label: string; group?: true }[] => [{ id: "all", label: "Everyone" }, ...setup.groups.map((g) => ({ ...g, group: true as const })), { id: "unsorted", label: "Not sorted" }, { id: "personal", label: "Not relevant" }];
const names = new Intl.Collator(undefined, { sensitivity: "base" });

export function People({ contacts, today, nav, filter, setFilter }: Props & { filter: Filter; setFilter: (f: Filter) => void }) {
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);
  const lastPick = useRef<string | null>(null), top = useRef<HTMLDivElement>(null);
  // The pressed filter shows at once; the list follows without blocking taps or typing.
  const tags = useMemo(() => allTags(contacts), [contacts]);
  // A group, kind or tag can be gone since it was chosen, and its control with it.
  const known = (f: Filter): Filter => ({
    ...f, side: tabs().some((t) => t.id === f.side) ? f.side : "all",
    vertical: setup.kinds.some((k) => k.id === f.vertical) ? f.vertical : "all", tag: tags.some((t) => t.id === f.tag) ? f.tag : "all",
  });
  const shown = known(filter), { q, side, vertical, tag, role, order } = known(useDeferredValue(filter));
  // The filters can be reached from anywhere in the list, so the new list starts from its top.
  const change = (patch: Partial<Filter>) => { setFilter({ ...filter, ...patch }); top.current?.closest("main")?.scrollTo(0, 0); };
  const { found, inList, counts } = useMemo(() => {
    const pool = contacts.filter((c) => (vertical === "all" || c.verticals.includes(vertical)) && (tag === "all" || c.tags.includes(tag)) && (role === "all" || c.roles.includes(role)) && matches(c, q));
    const found = pool.filter((c) => inSide(c, side));
    const byName = (a: Contact, b: Contact) => names.compare(displayName(a), displayName(b));
    const spoke = (c: Contact) => lastSpoke(c) ?? "";
    found.sort(order === "name" ? byName : order === "added" ? (a, b) => b.createdAt - a.createdAt || byName(a, b) : (a, b) => (order === "recent" ? spoke(b).localeCompare(spoke(a)) : spoke(a).localeCompare(spoke(b))) || byName(a, b));
    return { found, inList: new Set(found.map((c) => c.id)), counts: new Map(tabs().map((t) => [t.id, pool.filter((c) => inSide(c, t.id)).length])) };
  }, [contacts, q, side, vertical, tag, role, order]);

  const picked = chosen ? contacts.filter((c) => chosen.has(c.id)) : [];
  const allPicked = found.length > 0 && found.every((c) => chosen?.has(c.id));
  const stop = () => { setChosen(null); lastPick.current = null; };
  const now = useRef({ found, chosen });
  useLayoutEffect(() => { now.current = { found, chosen }; });
  const pickRow = useCallback((id: string, range: boolean) => {
    const { found, chosen } = now.current;
    const next = new Set(chosen), a = found.findIndex((c) => c.id === lastPick.current), b = found.findIndex((c) => c.id === id);
    if (range && a >= 0) found.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((c) => next.add(c.id));
    else if (!next.delete(id)) next.add(id);
    lastPick.current = id;
    setChosen(next);
  }, []);

  const drag = useRef<{ from: string; before: ReadonlySet<string> }>({ from: "", before: new Set() });
  function reach(row: number) {
    const to = found[row];
    if (!to) return;
    const from = found.findIndex((c) => c.id === drag.current.from);
    lastPick.current = to.id;
    setChosen(sweep(found.map((c) => c.id), drag.current.before, from < 0 ? row : from, row));
  }
  const drags = useHoldAndDrag({ hold: (row) => { drag.current = { from: found[row]?.id ?? "", before: chosen ?? new Set() }; reach(row); }, reach });

  const { ref: sight, first, end, space } = useRowsInSight(found.length);
  const list = useCallback((ul: HTMLUListElement) => { const stops = [drags(ul), sight(ul)]; return () => stops.forEach((off) => off()); }, [drags, sight]);

  const choosing = chosen !== null;
  useEffect(() => {
    if (!choosing || nav.id) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) stop(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [choosing, nav.id]);

  return (
    <>
      <div ref={top} className="pinned">
        <Header title="People">{choosing
          ? <div className="actions"><button className="button" disabled={!found.length} onClick={() => setChosen(allPicked ? new Set([...chosen].filter((id) => !inList.has(id))) : new Set([...chosen, ...inList]))}>{allPicked ? "Select none" : `Select all ${found.length}`}</button><button className="button primary" onClick={stop}>Done</button></div>
          : <div className="actions">{found.length > 0 && <button className="button" onClick={() => { if (nav.id) nav.closeCard(); setChosen(new Set()); }}>Select</button>}<AddButton nav={nav} /></div>}</Header>
        <div className="filters">
          <label className="search"><Icon name="search" /><span className="sr">Search people</span>
            <input type="search" enterKeyHint="search" value={filter.q} onChange={(e) => change({ q: e.target.value })} placeholder="Name, number, area or anything you noted" /></label>
          <div className="selects">
            {setup.kinds.length > 0 && <label><span className="sr">Kind of work</span><select value={shown.vertical} onChange={(e) => change({ vertical: e.target.value })}><option value="all">All kinds of work</option>{setup.kinds.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>}
            {tags.length > 0 && <label><span className="sr">Tag</span><select value={shown.tag} onChange={(e) => change({ tag: e.target.value })}><option value="all">All tags</option>{tags.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</select></label>}
            <label><span className="sr">Order</span><select value={filter.order} onChange={(e) => change({ order: e.target.value as Filter["order"] })}><option value="name">By name</option><option value="recent">Spoke to recently</option><option value="quiet">Quiet the longest</option><option value="added">Added last</option></select></label>
          </div>
          <div className="chips scroll" role="group" aria-label="Show">
            {filter.role !== "all" && <button className="chip" aria-pressed="true" aria-label={`Stop showing only ${labelOf(setup.roles, filter.role)}`} onClick={() => change({ role: "all" })}>{labelOf(setup.roles, filter.role)}<Icon name="close" /></button>}
            {tabs().map((t) => {
              const n = counts.get(t.id)!;
              if (n === 0 && (t.id === "unsorted" || t.id === "personal") && filter.side !== t.id) return null;
              return <button key={t.id} className="chip" aria-pressed={shown.side === t.id} onClick={() => change({ side: t.id })}>{t.group && <Mark side={t.id} />}{t.label}<span className="count">{n}</span></button>;
            })}
          </div>
        </div>
      </div>
      <p className="sr" role="status">{found.length} people shown</p>
      {found.length ? <ul ref={list} className="rows long" style={space} data-first={first}>{found.slice(first, end).map((c, i) => <Row key={c.id} contact={c} place={first + i + 1} of={found.length} today={today} nav={nav} on={chosen?.has(c.id)} onPick={pickRow} />)}</ul>
        : <div className="empty"><p>{contacts.length === 0 ? "Your deck is empty." : q ? `Nobody matches “${q}”.` : `No ${vertical === "all" ? "" : `${labelOf(setup.kinds, vertical).toLowerCase()} `}people here yet.`}</p>
          <div className="actions">{contacts.length === 0 ? <button className="button primary" onClick={() => nav.show("settings")}>Bring in contacts</button> : <button className="button" onClick={() => change(NO_FILTER)}>Show everyone</button>}</div></div>}
      {choosing && <BulkBar contacts={contacts} picked={picked} hidden={picked.filter((c) => !inList.has(c.id)).length} today={today} onDone={stop} />}
    </>
  );
}
