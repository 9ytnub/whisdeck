"use client";
import { memo, useMemo, useRef, useState, type MouseEvent } from "react";
import { displayName, isUnsorted, lastSpoke, neighbourMap, place, ringOf, sayDay, setup, sidesOf, type Contact, type Day, type SideId, type VerticalId } from "../lib/deck.ts";
import { overview } from "../lib/graph.ts";
import type { Nav } from "../lib/nav.ts";
import type { Filter } from "./Views.tsx";
import { Header, Mark, Marks, lookOf, roleLine } from "./ui.tsx";

type Node = { c: Contact; x: number; y: number; side: SideId };
type Slice = { id: string; label: string; count: number; side: SideId };

/** Ring edges, centre outwards: this week, this month, three months, longer. */
const RINGS = [62, 165, 270, 370, 488] as const;
const RING_LABELS = ["This week", "This month", "3 months", "Longer"];
/** Corners of the square, where slice names fit without covering anyone. */
const CORNERS = [
  { angle: -45, x: 496, y: -458, anchor: "end" }, { angle: 45, x: 496, y: 482, anchor: "end" },
  { angle: 135, x: -496, y: 482, anchor: "start" }, { angle: 225, x: -496, y: -458, anchor: "start" },
] as const;

function layout(people: Contact[], side: SideId | "all", today: Day) {
  const groupOf = (c: Contact) => (side === "all" ? sidesOf(c)[0] : c.roles.find((r) => setup.roles.find((x) => x.id === r)?.group === side));
  const groups: Omit<Slice, "count">[] = side === "all" ? setup.groups.map((s) => ({ ...s, side: s.id })) : setup.roles.filter((r) => r.group === side).map((r) => ({ ...r, side }));
  const width = (2 * Math.PI) / groups.length, margin = groups.length > 1 ? 0.07 : 0;
  const nodes: Node[] = [];
  let gap = 60;
  const slices = groups.map((g, i): Slice => {
    const start = -Math.PI / 2 + i * width;
    const members = people.filter((c) => groupOf(c) === g.id);
    for (const ring of [0, 1, 2, 3] as const) {
      const here = members.filter((c) => ringOf(c, today) === ring);
      const spots = place(here.length, RINGS[ring] + 6, RINGS[ring + 1]! - 6, start + margin, start + width - margin);
      gap = Math.min(gap, spots.gap);
      here.forEach((c, k) => nodes.push({ c, ...spots.points[k]!, side: g.side }));
    }
    return { ...g, count: members.length };
  });
  return { nodes, slices, scale: Math.max(0.28, Math.min(1.35, gap / 34)) };
}

/** Names that fit without covering another. The ones that matter now go first. */
function spread(nodes: Node[], first: (n: Node) => boolean, scale: number): Node[] {
  const kept: Node[] = [];
  const width = (n: Node) => Math.min(displayName(n.c).length, 18) * 11;
  for (const n of [...nodes].sort((a, b) => Number(first(b)) - Number(first(a)))) {
    const inTheWay = kept.some((k) => Math.abs(k.x - n.x) < (width(k) + width(n)) / 2 && Math.abs(k.y - n.y) < 24) || Math.hypot(n.x, n.y + 13 * scale) < RINGS[0];
    if (first(n) || !inTheWay) kept.push(n);
  }
  return kept;
}

const Dots = memo(function Dots({ nodes, scale, lit }: { nodes: Node[]; scale: number; lit: Set<string> | null }) {
  return nodes.map((n) => <path key={n.c.id} className={`dot ${lookOf(n.side).cls}`} data-dim={(lit && !lit.has(n.c.id)) || undefined} d={lookOf(n.side).shape} transform={`translate(${n.x.toFixed(1)} ${n.y.toFixed(1)}) scale(${scale.toFixed(2)})`} />);
});

export function Network({ contacts, today, nav, showList }: { contacts: Contact[]; today: Day; nav: Nav; showList: (f: Partial<Filter>) => void }) {
  const [chosenSide, setSide] = useState<SideId | "all">("all");
  const [chosenKind, setVertical] = useState<VerticalId | "all">("all");
  // The setup can change while the map is open.
  const side = setup.groups.some((g) => g.id === chosenSide) ? chosenSide : "all";
  const vertical = setup.kinds.some((k) => k.id === chosenKind) ? chosenKind : "all";
  const [picked, setPicked] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const business = useMemo(() => contacts.filter((c) => !c.personal && !isUnsorted(c)), [contacts]);
  const people = useMemo(() => business.filter((c) => (side === "all" || sidesOf(c).includes(side)) && (vertical === "all" || c.verticals.includes(vertical))), [business, side, vertical]);
  const { nodes, slices, scale } = useMemo(() => layout(people, side, today), [people, side, today]);
  const around = useMemo(() => neighbourMap(business), [business]);
  const at = useMemo(() => new Map(nodes.map((n) => [n.c.id, n])), [nodes]);
  const lines = useMemo(() => nodes.flatMap((n) => n.c.links.flatMap((l) => { const to = at.get(l.to); return to ? [{ a: n, b: to, key: `${n.c.id}${l.to}${l.kind}` }] : []; })), [nodes, at]);

  const pickedNode = picked ? at.get(picked) : undefined;
  const lit = useMemo(() => (pickedNode ? new Set([pickedNode.c.id, ...(around.get(pickedNode.c.id) ?? []).map((n) => n.id)]) : null), [pickedNode, around]);
  const connectors = useMemo(() => {
    const byId = new Map(people.map((c) => [c.id, c]));
    return overview(business, today, new Set(byId.keys())).connectors.map((x) => ({ c: byId.get(x.id)!, n: x.knows }));
  }, [business, people, today]);

  /** Dots can be tiny on a phone, so a tap takes the nearest one within a fingertip. */
  function nearest(e: MouseEvent, reach: number): string | null {
    const m = svg.current?.getScreenCTM();
    if (!m) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    let best: string | null = null, dist = Math.max(reach / m.a, 12);
    for (const n of nodes) { const d = Math.hypot(n.x - p.x, n.y - p.y); if (d < dist) { dist = d; best = n.c.id; } }
    return best;
  }

  if (business.length === 0) return (
    <><Header title="Network" /><div className="empty"><p>{contacts.length ? "Sort a few people first. Each one then takes a place on the map." : "Your network map appears here once you have people in the deck."}</p>
      <div className="actions"><button className="button primary" onClick={() => nav.show(contacts.length ? "sort" : "settings")}>{contacts.length ? "Start sorting" : "Bring in contacts"}</button></div></div></>
  );

  const matters = (n: Node) => n.c.id === hover || !!lit?.has(n.c.id);
  const named = spread(nodes.length <= 40 ? nodes : nodes.filter(matters), matters, scale);
  const links = pickedNode ? (around.get(pickedNode.c.id) ?? []) : [];
  const last = pickedNode && lastSpoke(pickedNode.c);
  return (
    <>
      <Header title="Network" sub="The closer to the centre, the more recently you spoke." />
      <div className="filters">
        <div className="chips scroll" role="group" aria-label="Show">
          <button className="chip" aria-pressed={side === "all"} onClick={() => setSide("all")}>Everyone</button>
          {setup.groups.map((s) => <button key={s.id} className="chip" aria-pressed={side === s.id} onClick={() => setSide(s.id)}><Mark side={s.id} />{s.label}</button>)}
        </div>
        <div className="selects">{setup.kinds.length > 0 && <label><span className="sr">Kind of work</span><select value={vertical} onChange={(e) => setVertical(e.target.value)}><option value="all">All kinds of work</option>{setup.kinds.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}</select></label>}
          <button className="link" onClick={() => showList({ side, vertical })}>See {people.length === 1 ? "this person" : `these ${people.length} people`} as a list</button></div>
      </div>
      <div className="network">
        <svg ref={svg} className="map" viewBox="-500 -500 1000 1000" role="img" aria-label={`Map of ${nodes.length} people. ${slices.map((s) => `${s.label}: ${s.count}`).join(". ")}. ${lines.length} connections between them.`}
          onClick={(e) => setPicked(nearest(e, 26))} onPointerMove={(e) => e.pointerType === "mouse" && setHover(nearest(e, 14))} onPointerLeave={() => setHover(null)} data-hover={hover ? "" : undefined}>
          {[...RINGS].reverse().map((r, i) => <circle key={r} className="ring" data-ring={RINGS.length - 1 - i} r={r} />)}
          {slices.length > 1 && slices.map((s, i) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / slices.length; return <line key={s.id} className="divide" x1={Math.cos(a) * RINGS[0]} y1={Math.sin(a) * RINGS[0]} x2={Math.cos(a) * RINGS[4]} y2={Math.sin(a) * RINGS[4]} />; })}
          {lines.map(({ a, b, key }) => <path key={key} className="tie" data-lit={(picked && (a.c.id === picked || b.c.id === picked)) || undefined} data-dim={!!picked || undefined} d={`M${a.x} ${a.y}Q${(a.x + b.x) * 0.3} ${(a.y + b.y) * 0.3} ${b.x} ${b.y}`} />)}
          <circle className="ring" data-ring="0" r={RINGS[0]} /><text className="you" y="9">You</text>
          <Dots nodes={nodes} scale={scale} lit={lit} />
          {RING_LABELS.map((t, i) => <text key={t} className="ring-label" y={-RINGS[i + 1]! + 24}>{t}</text>)}
          {slices.map((s, i) => { const lo = -90 + (i * 360) / slices.length, spot = CORNERS.find((c) => c.angle > lo && c.angle < lo + 360 / slices.length)!; return <text key={s.id} className="slice-label" x={spot.x} y={spot.y} textAnchor={spot.anchor}>{s.label} {s.count}</text>; })}
          {named.map((n) => <text key={n.c.id} className={`name${n.c.id === hover || lit?.has(n.c.id) ? " strong" : ""}${n.c.id === hover || n.c.id === picked ? " self" : ""}`} data-edge={n.x > 380 ? "end" : n.x < -380 ? "start" : undefined} data-dim={(lit && !lit.has(n.c.id) && n.c.id !== hover) || undefined} x={n.x} y={n.y + 13 * scale + 16}>{displayName(n.c).slice(0, 18)}</text>)}
        </svg>
        <aside className="map-side">
          <div role="status">{pickedNode ? <div className="picked">
            <p className="picked-name"><Marks contact={pickedNode.c} /><strong>{displayName(pickedNode.c)}</strong></p>
            <p className="muted">{roleLine(pickedNode.c)}</p>
            <p>{last ? `Last spoke ${sayDay(last, today)}.` : "No conversation noted yet."} {links.length ? "" : "Not connected to anyone yet."}</p>
            {links.length > 0 && <ul className="plain">{links.map((n) => <li key={n.id + n.label}><span><span className="muted">{n.label}</span> <button className="link" onClick={() => { if (!at.has(n.id)) { setSide("all"); setVertical("all"); } setPicked(n.id); }}>{displayName(business.find((c) => c.id === n.id)!)}</button></span></li>)}</ul>}
            <div className="actions"><button className="button primary" onClick={() => nav.openCard(pickedNode.c.id)}>Open card</button><button className="button" onClick={() => setPicked(null)}>Clear</button></div>
          </div> : <p className="muted">Tap a mark to see who it is and who they know.</p>}</div>
          {connectors.length > 0 && !pickedNode && <><h2>Best connected</h2><ul className="plain">{connectors.map(({ c, n }) => <li key={c.id}><button className="link" onClick={() => setPicked(c.id)}>{displayName(c)}</button><span className="muted">knows {n}</span></li>)}</ul></>}
          {connectors.length === 0 && !pickedNode && <p className="muted">Open a card and use Connect to say who introduced whom. Lines appear here.</p>}
        </aside>
      </div>
    </>
  );
}
