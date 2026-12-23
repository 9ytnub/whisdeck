"use client";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { guess, isUnsorted, setup, type Contact, type RoleId, type VerticalId } from "../lib/deck.ts";
import type { Nav } from "../lib/nav.ts";
import { say, update } from "../lib/store.ts";
import { Chips, Header, Icon, VisitingCard, toggle } from "./ui.tsx";

/** How far a card must be dragged, in pixels, before letting go counts. */
const FAR = 90;
/** Degrees of tilt for each pixel dragged. */
const TILT = .045;
// Not o, s, x or z, which open, skip, set aside and undo.
const ROLE_KEYS = "1234567890", WORK_KEYS = "qwertyuip";

export function Sort({ contacts, nav }: { contacts: Contact[]; nav: Nav }) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const [history, setHistory] = useState<{ before: Contact; skip: boolean }[]>([]);
  const [gone, setGone] = useState<{ contact: Contact; way: "kept" | "aside"; from: number } | null>(null);
  const [picks, setPicks] = useState<{ id: string; roles: RoleId[]; verticals: VerticalId[] } | null>(null);

  const heading = useRef<HTMLHeadingElement>(null);
  // Otherwise the menu button that opened this screen keeps the focus, and takes the first Enter.
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  const unsorted = contacts.filter(isUnsorted);
  const pile = unsorted.filter((c) => !skipped.includes(c.id));
  const top = pile[0];
  const hint = top ? guess(top) : null;
  const pick = top && picks?.id === top.id ? picks : { id: top?.id ?? "", ...(hint ?? { roles: [], verticals: [] }) };

  function leave(contact: Contact, way: "kept" | "aside", skip = false) {
    // As it was before sorting: what flies away may already show the new role.
    setHistory((h) => [...h, { before: top!, skip }]);
    setGone({ contact, way, from: drag.current?.x ?? 0 });
    setPicks(null);
    if (nav.id) nav.closeCard();
  }
  const keep = () => { if (!top || !pick.roles.length) return; // An unsorted card can still hold roles the setup no longer lists. They stay.
    update(top.id, (c) => ({ ...c, roles: [...new Set([...c.roles, ...pick.roles])], verticals: pick.verticals })); leave({ ...top, roles: pick.roles }, "kept"); };
  const aside = () => { if (!top) return; update(top.id, (c) => ({ ...c, personal: true })); leave(top, "aside"); };
  const skip = () => { if (!top) return; setSkipped((s) => [...s, top.id]); leave(top, "aside", true); };
  const undo = () => {
    const last = history.at(-1);
    if (!last) return;
    setHistory(history.slice(0, -1)); setGone(null); setPicks(null);
    if (last.skip) setSkipped((s) => s.filter((id) => id !== last.before.id));
    else update(last.before.id, (c) => ({ ...c, roles: last.before.roles, verticals: last.before.verticals, personal: last.before.personal }));
  };

  /* The card follows the finger sideways. Up and down still scroll the page. */
  const drag = useRef<{ start: number; x: number; moved: boolean } | null>(null), justDragged = useRef(false);
  function paint(el: HTMLElement, x: number) {
    el.style.setProperty("--drag", `${x}px`);
    el.style.setProperty("--turn", `${x * TILT}deg`);
    el.dataset.way = x > 24 ? "kept" : x < -24 ? "aside" : "";
    el.toggleAttribute("data-far", Math.abs(x) >= FAR);
  }
  function onDown(e: PointerEvent<HTMLElement>) { justDragged.current = false; if (e.button === 0 && e.isPrimary) drag.current = { start: e.clientX, x: 0, moved: false }; }
  function onMove(e: PointerEvent<HTMLElement>) {
    const d = drag.current;
    if (!d || !e.isPrimary) return;
    d.x = e.clientX - d.start;
    if (!d.moved && Math.abs(d.x) < 8) return;
    if (!d.moved) { d.moved = true; e.currentTarget.setPointerCapture(e.pointerId); e.currentTarget.dataset.held = ""; }
    paint(e.currentTarget, d.x);
  }
  function onUp(e: PointerEvent<HTMLElement>) {
    const d = drag.current;
    // A busy phone can leave out the last movements, so where the finger was lifted decides.
    if (d && e.type === "pointerup") { d.x = e.clientX - d.start; d.moved ||= Math.abs(d.x) >= 8; }
    const far = e.type === "pointerup" && d?.moved && Math.abs(d.x) >= FAR;
    justDragged.current = !!d?.moved;
    delete e.currentTarget.dataset.held;
    if (far && d.x < 0) aside();
    else if (far && pick.roles.length) keep();
    else { paint(e.currentTarget, 0); if (far) say("Choose who they are first."); }
    drag.current = null;
  }
  const setRole = (r: RoleId) => setPicks({ ...pick, roles: toggle(pick.roles, r) });
  const setWork = (v: VerticalId) => setPicks({ ...pick, verticals: toggle(pick.verticals, v) });

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const at = e.target as HTMLElement;
      if (e.ctrlKey || e.metaKey || e.altKey || nav.id || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName)) return;
      const key = e.key.toLowerCase(), role = setup.roles[ROLE_KEYS.indexOf(key)], work = setup.kinds[WORK_KEYS.indexOf(key)];
      if (role) setRole(role.id);
      else if (work) setWork(work.id);
      // On a chip, Enter moves on (Space still toggles it). On any other button it presses that button.
      else if (key === "enter" && (at.tagName !== "BUTTON" || at.hasAttribute("aria-pressed"))) { e.preventDefault(); keep(); }
      else if (key === "x") aside();
      else if (key === "s") skip();
      else if (key === "z") undo();
      else if (key === "o" && top) nav.openCard(top.id);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const undoButton = history.length > 0 && <button className="button" onClick={undo}>Undo<kbd>Z</kbd></button>;
  if (!top) return (
    <>
      <Header title="Sort">{undoButton}</Header>
      <div className="empty">
        {skipped.length > 0 && unsorted.length > 0 ? <><p>That is the whole pile. {unsorted.length} skipped {unsorted.length === 1 ? "card is" : "cards are"} still waiting.</p><div className="actions"><button className="button primary" onClick={() => setSkipped([])}>Go through skipped cards</button></div></>
          : contacts.length ? <><p>Everyone is sorted.</p><div className="actions"><button className="button primary" onClick={() => nav.show("network")}>See your network</button><button className="button" onClick={() => nav.show("settings")}>Bring in more contacts</button></div></>
          : <><p>Nothing to sort yet. New contacts land here as a pile of cards, one person at a time.</p><div className="actions"><button className="button primary" onClick={() => nav.show("settings")}>Bring in contacts</button></div></>}
      </div>
    </>
  );

  return (
    <div className="sorter">
      <Header title="Sort" sub={`${pile.length} ${pile.length === 1 ? "card" : "cards"} left`}>{undoButton}</Header>
      <div className="pile" data-more={Math.min(pile.length - 1, 2)}>
        <div key={top.id} className="pile-top" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onDragStart={(e) => e.preventDefault()} onClick={() => { if (!justDragged.current) nav.openCard(top.id); }}><VisitingCard headingRef={heading} contact={{ ...top, roles: pick.roles }}>{top.about && <p className="muted clamp">{top.about}</p>}<button className="open-card"><Icon name="edit" />Add details<kbd>O</kbd></button></VisitingCard>
          <span className="stamp kept" aria-hidden="true">{pick.roles.length ? "Next card" : "Choose who they are first"}</span><span className="stamp aside" aria-hidden="true">Not relevant</span></div>
        {gone && gone.contact.id !== top.id && <div key={`gone-${gone.contact.id}`} className={`leaving ${gone.way}`} style={{ "--drag": `${gone.from}px`, "--turn": `${gone.from * TILT}deg` } as React.CSSProperties} aria-hidden="true" onAnimationEnd={() => setGone(null)}><VisitingCard contact={gone.contact} /></div>}
      </div>
      <p className="muted swipe-hint">Swipe right for the next card, left if not relevant. Tap the card to open it.</p>
      <div className="field"><span>Who are they?</span><Chips label="Who are they?" options={setup.roles} value={pick.roles} onToggle={setRole} keys={ROLE_KEYS} /></div>
      {setup.kinds.length > 0 && <div className="field"><span>What are they involved in? <span className="muted">Optional</span></span><Chips label="What are they involved in?" options={setup.kinds} value={pick.verticals} onToggle={setWork} keys={WORK_KEYS.toUpperCase()} /></div>}
      {hint && hint.roles.length > 0 && !picks && <p className="muted">Picked from the name. Change it if it is wrong.</p>}
      <div className="actions sort-actions sticky">
        <button className="button primary" disabled={!pick.roles.length} onClick={keep}>Next card<kbd>Enter</kbd></button>
        <button className="button" onClick={skip}>Skip<kbd>S</kbd></button>
        <button className="button" onClick={aside}>Not relevant<kbd>X</kbd></button>
      </div>
      <p className="sr" role="status">{pile.length} cards left</p>
    </div>
  );
}
