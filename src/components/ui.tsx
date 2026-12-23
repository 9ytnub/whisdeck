"use client";
import type { ReactNode } from "react";
import { displayName, labelOf, phoneKey, setup, sidesOf, type ChannelId, type Contact, type SideId } from "../lib/deck.ts";

const PATHS = {
  today: "M4 7.5h16M8 3.5v4M16 3.5v4M5.5 5.5h13A1.5 1.5 0 0 1 20 7v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19V7a1.5 1.5 0 0 1 1.5-1.5ZM9 14l2.2 2.2L15.500 12",
  people: "M9 11.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM2.500 20c.4-3.600 2.900-5.500 6.500-5.500s6.100 1.900 6.500 5.500M16 4.800a3.500 3.500 0 0 1 0 6.400M18.500 15c1.800.8 2.800 2.500 3 5",
  sort: "M6 9.500h12A1.500 1.500 0 0 1 19.500 11v8a1.500 1.500 0 0 1-1.500 1.500H6A1.500 1.500 0 0 1 4.500 19v-8A1.500 1.500 0 0 1 6 9.500ZM6.500 6.500h11M8.500 3.500h7",
  network: "M12 14.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5ZM5 7a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM19 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM6 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18.500 20.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM6.500 6.400l3.600 3.900M17.300 7.200l-3.200 3M7.300 17.500l2.900-3.700M17 17.200l-3.200-3.400",
  backup: "M12 3.500v11M7.500 10.500l4.500 4.500 4.500-4.500M4.500 16v3A1.500 1.500 0 0 0 6 20.500h12a1.500 1.500 0 0 0 1.500-1.500v-3",
  call: "M6.500 3.500h2.700l1.500 4.200-2 1.500a12 12 0 0 0 6.100 6.100l1.500-2 4.200 1.500v2.700a2 2 0 0 1-2.200 2A17 17 0 0 1 4.500 5.700a2 2 0 0 1 2-2.200Z",
  whatsapp: "M4 20l1.300-4A8.300 8.300 0 1 1 8.300 19L4 20ZM9.200 8.500c0 3.400 2.900 6.300 6.300 6.300l.3-1.900-2-.8-.9.9a5.500 5.500 0 0 1-2-2l.9-.9-.8-2-1.800.4Z",
  email: "M5 5.500h14A1.500 1.500 0 0 1 20.500 7v10a1.500 1.500 0 0 1-1.500 1.500H5A1.500 1.500 0 0 1 3.500 17V7A1.500 1.500 0 0 1 5 5.500ZM4 7l8 6 8-6",
  plus: "M12 5v14M5 12h14",
  search: "M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13ZM15.300 15.300 20 20",
  close: "M6 6l12 12M18 6 6 18",
  ask: "M12 4c5 0 8.500 3 8.500 7s-3.500 7-8.500 7c-.9 0-1.800-.1-2.600-.3L5 20l.6-3.700C4.300 15 3.500 13.100 3.500 11c0-4 3.500-7 8.500-7ZM8.500 11h.01M12 11h.01M15.500 11h.01",
  settings: "M4 7h9M17 7h3M15 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM4 17h3M11 17h9M9 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  mic: "M12 14.500a3 3 0 0 0 3-3v-5a3 3 0 0 0-6 0v5a3 3 0 0 0 3 3ZM5.500 11.500a6.500 6.500 0 0 0 13 0M12 18v3",
  wave: "M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4",
  check: "M5.500 12.500l4.300 4.300L18.500 8",
  stop: "M7.500 7.500h9v9h-9Z",
  play: "M8 5.500v13l10.500-6.500Z",
  send: "M12 19V5.500M6 11.500l6-6 6 6",
  edit: "M4.500 19.500l.8-3.800L16 5a1.800 1.800 0 0 1 2.500 0l.5.500a1.800 1.800 0 0 1 0 2.500L8.300 18.700l-3.800.8Z",
} as const;
export type IconName = keyof typeof PATHS;

export const Icon = ({ name }: { name: IconName }) => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

/** Each group has its own shape as well as its own colour, so neither has to be told apart alone. Both go by the group's place in the setup. */
const SHAPES = [
  "M0-9A9 9 0 1 1 0 9 9 9 0 1 1 0-9Z",
  "M-8-8H8V8H-8Z",
  "M0-11 11 0 0 11-11 0Z",
  "M0-10 10.500 8.500H-10.500Z",
];
export function lookOf(side: SideId): { cls: string; shape: string } {
  const i = Math.max(0, setup.groups.findIndex((g) => g.id === side));
  return { cls: `g${i + 1}`, shape: SHAPES[i]! };
}

export const Mark = ({ side }: { side: SideId }) => (
  <svg className={`mark ${lookOf(side).cls}`} viewBox="-12 -12 24 24" aria-hidden="true"><path d={lookOf(side).shape} /></svg>
);

export const Marks = ({ contact }: { contact: Contact }) => {
  const sides = sidesOf(contact);
  return (
    <span className="marks">
      {sides.length ? sides.map((s) => <Mark key={s} side={s} />) : <span className="mark none" />}
      <span className="sr">{sides.length ? sides.map((s) => labelOf(setup.groups, s)).join(", ") : "Not sorted"}</span>
    </span>
  );
};

export const roleLine = (c: Contact) => (c.trade ? [c.trade] : c.roles.map((r) => labelOf(setup.roles, r))).concat(c.company || []).concat(c.area || []).join(", ");

export function Chips<T extends string>({ label, options, value, onToggle, keys }: {
  label: string; options: readonly { id: T; label: string; group?: SideId }[]; value: readonly T[]; onToggle: (id: T) => void; keys?: string;
}) {
  return (
    <div className="chips" role="group" aria-label={label}>
      {options.map((o, i) => (
        <button key={o.id} type="button" className="chip" aria-pressed={value.includes(o.id)} onClick={() => onToggle(o.id)}>
          {o.group && <Mark side={o.group} />}{o.label}{keys?.[i] && <kbd>{keys[i]}</kbd>}
        </button>
      ))}
    </div>
  );
}

export const toggle = <T,>(list: readonly T[], x: T): T[] => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

/** Call and WhatsApp open on the device, and leave the card ready to note what was said. */
export function Reach({ contact, onReach, labels }: { contact: Contact; onReach: (channel: ChannelId) => void; labels?: boolean }) {
  const phone = contact.phones[0], full = contact.phones.map(phoneKey).find(Boolean), name = displayName(contact);
  const cls = labels ? "button" : "icon-button";
  return (
    <>
      {phone && <a className={cls} href={`tel:${full ? `+${full}` : phone.replace(/[^\d+*#]/g, "")}`} aria-label={`Call ${name}`} onClick={() => onReach("call")}><Icon name="call" />{labels && "Call"}</a>}
      {full && <a className={cls} href={`https://wa.me/${full}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp ${name}`} onClick={() => onReach("whatsapp")}><Icon name="whatsapp" />{labels && "WhatsApp"}</a>}
      {labels && contact.email && <a className={cls} href={`mailto:${encodeURIComponent(contact.email).replace("%40", "@")}`} aria-label={`Email ${name}`} onClick={() => onReach("email")}><Icon name="email" />Email</a>}
    </>
  );
}

export const Header = ({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) => (
  <header className="top"><div><h1>{title}</h1>{sub && <p className="muted">{sub}</p>}</div>{children}</header>
);

/** The visiting card: one look for a person wherever they are the subject. */
export function VisitingCard({ contact, children, headingRef }: { contact: Contact; children?: ReactNode; headingRef?: React.Ref<HTMLHeadingElement> }) {
  const sides = sidesOf(contact);
  return (
    <article className="visiting" data-side={sides[0] ? lookOf(sides[0]).cls : "none"}>
      <div className="logo" aria-hidden="true">{sides.map((s) => <Mark key={s} side={s} />)}</div>
      <h2 ref={headingRef} tabIndex={-1}>{displayName(contact)}</h2>
      {(contact.trade || contact.company) && <p>{[contact.trade, contact.company].filter(Boolean).join(", ")}</p>}
      <p className="numbers">{contact.phones.join("   ") || contact.email}</p>
      {contact.area && <p className="muted">{contact.area}</p>}
      {contact.tags.length > 0 && <p className="muted hashes">{contact.tags.map((t) => `#${t}`).join(" ")}</p>}
      {children}
    </article>
  );
}
