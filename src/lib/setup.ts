// What a deck is for: the groups, roles and kinds of work its people are sorted by. It is data, so a deck fits any line of work. Pure.
import { COUNTRIES } from "./phone-match-key.ts";

export type Group = { id: string; label: string };
/** words: words in a saved contact name that hint at this role, such as "plumber". */
export type Role = { id: string; label: string; group: string; words?: string[] };
export type Kind = { id: string; label: string; words?: string[] };
export type Setup = { id: "@setup"; field: string; about: string; groups: Group[]; roles: Role[]; kinds: Kind[]; quietAfter: number; region: string; updatedAt: number };

/** The name the setup syncs under. No person may have it. */
export const SETUP_ID = "@setup";
/** Few enough to stay clear on the map and in the lists. */
export const LIMITS = { groups: [2, 4], rolesPerGroup: 4, kinds: 10, label: 30, words: 12 } as const;

/* ---------- starting points ---------- */

/** id, label, and the hint words separated by commas. */
type Item = [string, string, string?];
const item = ([id, label, words]: Item): Kind => ({ id, label, ...(words ? { words: words.split(", ") } : {}) });

function template(id: string, label: string, field: string, quietAfter: number, groups: [string, string, Item[]][], kinds: Item[], region = ""): { id: string; label: string; setup: Setup } {
  return { id, label, setup: {
    id: SETUP_ID, field, about: "", quietAfter, region, updatedAt: 0,
    groups: groups.map(([id, label]) => ({ id, label })),
    roles: groups.flatMap(([group, , roles]) => roles.map((r) => ({ ...item(r), group }))),
    kinds: kinds.map(item),
  } };
}

export const TEMPLATES: { id: string; label: string; setup: Setup }[] = [
  // The ids and labels of the decks made before setups existed. Changing one would unsort their cards.
  template("property", "Property", "Property dealing", 30, [
    ["demand", "Buyers & tenants", [["buyer", "Buyer", "buyer, purchaser"], ["tenant", "Tenant", "tenant"], ["investor", "Investor", "investor"]]],
    ["supply", "Sellers & owners", [["seller", "Seller", "seller"], ["landlord", "Landlord", "owner, landlord"], ["builder", "Builder", "builder, developer, construction, infra"]]],
    ["agent", "Agents", [["agent", "Agent", "broker, agent, realtor, realty, estate, property, properties"]]],
    ["vendor", "Vendors & services", [["vendor", "Vendor", "carpenter, interior, furniture, modular, painter, plumber, electrician, contractor, tile, mason, waterproofing, renovation"], ["professional", "Legal & loans", "advocate, adv, lawyer, notary, loan, bank, registration, architect"]]],
  ], [
    ["residential", "Residential", "flat, bhk, bungalow, villa, residential"], ["commercial", "Commercial", "shop, office, showroom, godown, warehouse, commercial"], ["land", "Land", "plot, land, na plot, farm"],
    ["rental", "Rental", "tenant, rent, rental, lease"], ["sales", "Sales", "buyer, purchaser, seller"], ["interior", "Interior", "carpenter, interior, furniture, modular, decor, curtain"],
    ["renovation", "Renovation", "painter, plumber, electrician, contractor, tile, mason, pop, waterproofing, renovation, civil, ac repair"],
  ], "IN"),
  template("freelance", "Freelance & consulting", "Freelancing and consulting", 45, [
    ["clients", "Clients", [["client", "Client", "client"], ["lead", "Lead", "lead, prospect, enquiry, inquiry"]]],
    ["peers", "Collaborators", [["partner", "Partner", "partner, studio, agency"], ["freelancer", "Freelancer", "freelancer, designer, developer, writer, editor, photographer"]]],
    ["referrers", "Referrers", [["referrer", "Referrer", "referral"], ["mentor", "Mentor", "mentor, coach, advisor"]]],
    ["services", "Services", [["finance", "Accounts & legal", "accountant, lawyer, tax, bank"], ["supplier", "Supplier", "vendor, supplier, printer, hosting"]]],
  ], [["strategy", "Strategy", "consultant, consulting"], ["design", "Design", "design, designer"], ["development", "Development", "developer, web, app"], ["writing", "Writing", "writer, content, editor"], ["marketing", "Marketing", "marketing, seo, media"]]),
  template("sales", "Sales", "Sales", 21, [
    ["buyers", "Buyers", [["prospect", "Prospect", "prospect, lead, enquiry, inquiry"], ["customer", "Customer", "customer, client"]]],
    ["deciders", "Decision makers", [["decider", "Decision maker", "ceo, founder, director, owner, president"], ["champion", "Champion"], ["buying", "Purchasing", "purchase, purchasing, procurement"]]],
    ["partners", "Partners", [["reseller", "Reseller", "reseller, distributor, dealer"], ["referrer", "Referrer", "referral"]]],
    ["support", "Colleagues & vendors", [["colleague", "Colleague", "colleague"], ["vendor", "Vendor", "vendor, supplier"]]],
  ], [["new", "New business"], ["renewal", "Renewal", "renewal"], ["upsell", "Upsell"], ["support-work", "Support", "support"]]),
  template("recruiting", "Recruiting", "Recruiting", 45, [
    ["candidates", "Candidates", [["candidate", "Candidate", "candidate, applicant"], ["talent", "Possible talent", "engineer, developer, designer, analyst"], ["placed", "Placed", "placed"]]],
    ["employers", "Employers", [["hiring", "Hiring manager", "hiring manager, founder, director"], ["people-team", "HR contact", "hr, talent acquisition"]]],
    ["referrers", "Referrers", [["referrer", "Referrer", "referral"], ["reference", "Reference", "reference"]]],
    ["partners", "Partners", [["agency", "Agency", "agency, consultancy, recruiter"], ["campus", "College or community", "college, professor, placement"]]],
  ], [["engineering", "Engineering", "engineer, developer"], ["design", "Product & design", "designer, product"], ["sales", "Sales & marketing", "sales, marketing"], ["operations", "Operations", "operations"], ["finance", "Finance", "finance, accounts"]]),
  template("founder", "Startup & investors", "Building a startup", 30, [
    ["investors", "Investors", [["investor", "Fund", "investor, vc, ventures, capital"], ["angel", "Angel", "angel"]]],
    ["customers", "Customers", [["customer", "Customer", "customer, client"], ["prospect", "Prospect", "prospect, lead"]]],
    ["talent", "Team & talent", [["team", "Team"], ["candidate", "Candidate", "candidate, engineer, developer, designer"]]],
    ["allies", "Advisers & partners", [["adviser", "Adviser", "adviser, advisor, mentor"], ["partner", "Partner", "partner"], ["counsel", "Legal & finance", "lawyer, legal, accountant, bank"], ["press", "Press", "press, media, journalist"]]],
  ], [["fundraising", "Fundraising", "investor, vc"], ["sales", "Sales", "customer"], ["hiring", "Hiring", "candidate"], ["product", "Product", "product"], ["publicity", "Publicity", "press, media"]]),
  template("community", "Clubs & non-profits", "Running a community", 60, [
    ["members", "Members", [["member", "Member", "member"], ["volunteer", "Volunteer", "volunteer"], ["organiser", "Organiser", "secretary, treasurer, president, organiser, organizer"]]],
    ["backers", "Supporters", [["donor", "Donor", "donor, trust, foundation"], ["sponsor", "Sponsor", "sponsor"]]],
    ["guests", "Speakers & guests", [["speaker", "Speaker", "speaker, professor"], ["guest", "Guest", "guest"]]],
    ["services", "Venues & services", [["venue", "Venue", "venue, hall, hotel"], ["supplier", "Supplier", "caterer, catering, decorator, sound, printer, photographer"], ["official", "Press & officials", "press, media, councillor"]]],
  ], [["events", "Events", "event"], ["fundraising", "Fundraising", "donor, sponsor"], ["outreach", "Outreach"], ["programmes", "Programmes"]]),
  template("general", "Something else", "", 60, [
    ["work", "Work", [["colleague", "Colleague", "colleague, office"], ["client", "Client", "client, customer"]]],
    ["services", "Help & services", [["service", "Service", "plumber, electrician, carpenter, painter, mechanic, repair, driver"], ["professional", "Professional", "doctor, dr, lawyer, advocate, accountant, teacher, bank"]]],
    ["close", "Friends & family", [["friend", "Friend"], ["family", "Family", "uncle, aunt, aunty, cousin"]]],
    ["others", "Acquaintances", [["acquaintance", "Acquaintance", "neighbour, neighbor"], ["mentor", "Mentor", "mentor, coach"]]],
  ], [["project", "Project"], ["advice", "Advice"], ["favour", "Favour"]]),
];

export const templateFor = (id: string): Setup => structuredClone((TEMPLATES.find((t) => t.id === id) ?? TEMPLATES.at(-1)!).setup);

/* ---------- checking ---------- */

/** A stable id from a label. Letters of every script are kept. */
export const slug = (label: string): string => [...label.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().replaceAll(" ", "-")].slice(0, 40).join("").replace(/-$/, "");

const str = (v: unknown) => (typeof v === "string" ? v.replaceAll("\0", "").toWellFormed().trim() : "");
const objects = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
const words = (v: unknown) => { const list = Array.isArray(v) ? v.map(str).filter(Boolean) : []; return list.length ? { words: list } : {}; };

/** Rebuild a setup from untrusted JSON, or null when it cannot be used. */
export function reviveSetup(v: unknown): Setup | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const s: Setup = {
    id: SETUP_ID, field: str(o.field), about: str(o.about),
    groups: objects(o.groups).map((g) => ({ id: str(g.id), label: str(g.label) })),
    roles: objects(o.roles).map((r) => ({ id: str(r.id), label: str(r.label), group: str(r.group), ...words(r.words) })),
    kinds: objects(o.kinds).map((k) => ({ id: str(k.id), label: str(k.label), ...words(k.words) })),
    quietAfter: typeof o.quietAfter === "number" ? o.quietAfter : 30, region: str(o.region),
    updatedAt: typeof o.updatedAt === "number" && Number.isFinite(o.updatedAt) ? o.updatedAt : 0,
  };
  return setupProblem(s) ? null : s;
}

/** Why this setup cannot be used, in words for the user, or null. */
export function setupProblem(s: Setup): string | null {
  if (s.groups.length < 2 || s.groups.length > 4) return "A deck needs 2 to 4 groups of people.";
  if (s.kinds.length > 10) return "There can be at most 10 kinds of work.";
  // The list filters use these three words for themselves.
  for (const [what, list, taken] of [["group", s.groups, ["all", "unsorted", "personal"]], ["role", s.roles, ["all"]], ["kind", s.kinds, ["all"]]] as const) {
    const seen = new Set<string>();
    for (const x of list as Kind[]) {
      if (!x.label.trim() || x.label.length > 30) return `Every ${what} needs a name of 1 to 30 letters.`;
      if (!x.id || x.id.length > 40 || (taken as readonly string[]).includes(x.id)) return `“${x.label}” cannot be used as the name of a ${what}.`;
      if (seen.has(x.id)) return `There are two ${what}s called “${x.label}”. Give one another name.`;
      seen.add(x.id);
      if ((x.words?.length ?? 0) > 12) return `“${x.label}” can have at most 12 hint words.`;
    }
  }
  const lost = s.roles.find((r) => !s.groups.some((g) => g.id === r.group));
  if (lost) return `“${lost.label}” is in a group that does not exist.`;
  for (const g of s.groups) { const n = s.roles.filter((r) => r.group === g.id).length; if (n < 1 || n > 4) return `“${g.label}” needs 1 to 4 roles.`; }
  if (!Number.isInteger(s.quietAfter) || s.quietAfter < 7 || s.quietAfter > 365) return "Someone can count as quiet after 7 to 365 days.";
  if (s.region && !COUNTRIES.some((c) => c.region === s.region)) return `Local phone numbers cannot be read for “${s.region}” yet. Leave the country empty.`;
  if (s.field.length > 80) return "Describe the line of work in 80 letters or fewer.";
  if (s.about.length > 1000) return "Keep what the deck is for to 1000 letters or fewer.";
  return null;
}

/** What Whis or the setup form sends. An id is given only to keep or rename something that is already there. */
type Named = { id?: string; label: string; words?: string[] };
export type SetupDraft = { field: string; about: string; groups: { id?: string; label: string; roles: Named[] }[]; kinds: Named[]; quiet_after_days: number; region: string };

/** Turns a draft into a setup. What keeps its id or its name stays the same thing on every card. Check the result with setupProblem. */
export function buildSetup(d: SetupDraft, old: Setup): Setup {
  const namer = (was: readonly Named[], given: readonly Named[]) => {
    const known = (id?: string) => was.find((w) => w.id === id)?.id, taken = new Set<string>(), claimed = new Set(given.flatMap((g) => known(g.id) ?? []));
    return (x: Named) => {
      const first = known(x.id) ?? was.find((w) => !claimed.has(w.id!) && w.label.toLowerCase() === x.label.trim().toLowerCase())?.id ?? slug(x.label);
      let id = first;
      for (let n = 2; taken.has(id) || (id !== known(x.id) && claimed.has(id)); n++) id = `${first}-${n}`;
      taken.add(id);
      return id;
    };
  };
  const words = (x: Named, id: string, was: readonly Named[]) => { const w = (x.words ?? was.find((o) => o.id === id)?.words ?? []).map((s) => s.trim()).filter(Boolean); return w.length ? { words: w } : {}; };
  const group = namer(old.groups, d.groups), role = namer(old.roles, d.groups.flatMap((g) => g.roles)), kind = namer(old.kinds, d.kinds);
  const groups = d.groups.map((g) => ({ id: group(g), label: g.label.trim() }));
  return {
    id: SETUP_ID, field: d.field.trim(), about: d.about.trim(), groups,
    roles: d.groups.flatMap((g, i) => g.roles.map((r) => { const id = role(r); return { id, label: r.label.trim(), group: groups[i]!.id, ...words(r, id, old.roles) }; })),
    kinds: d.kinds.map((k) => { const id = kind(k); return { id, label: k.label.trim(), ...words(k, id, old.kinds) }; }),
    quietAfter: d.quiet_after_days, region: d.region.trim().toUpperCase(), updatedAt: old.updatedAt,
  };
}
