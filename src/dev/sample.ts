// Made-up people for trying the app out. Loaded once into an empty deck by `pnpm dev`, never in the built app.
import { addDays, newContact, type ChannelId, type Contact, type Day, type LinkKind, type RoleId, type VerticalId } from "../lib/deck.ts";

const TALK: Record<string, string[]> = {
  demand: ["Wants a 2BHK with parking, budget 90 lakh.", "Liked the second flat. Will bring family on Sunday.", "Asked for the floor plan and maintenance charges."],
  supply: ["Open to 5% below the asking price.", "Papers are clear, society NOC pending.", "Wants a company lease, no brokers in between."],
  agent: ["Has two serious buyers for Baner.", "Agreed to split commission equally.", "Sent me three new listings."],
  vendor: ["Quoted 4.5 lakh for the full kitchen.", "Free from next Monday, needs advance.", "Finished the site, sent photos."],
};
const CHANNELS: ChannelId[] = ["call", "whatsapp", "meeting", "visit", "call", "email"];
// name, role, side, verticals, trade, company, area, days since each conversation, days until follow-up, why
type Line = [string, RoleId, keyof typeof TALK, VerticalId[], string, string, string, number[], number | null, string];
const LINES: Line[] = [
  ["Ramesh Patil", "buyer", "demand", ["residential", "sales"], "", "", "Baner", [2, 9, 30], 0, "Send floor plan"],
  ["Asha Kulkarni", "landlord", "supply", ["residential", "rental"], "", "", "Kothrud", [5, 40], -3, "Collect signed agreement"],
  ["Imran Shaikh", "agent", "agent", ["residential", "commercial"], "", "Shaikh Realty", "Wakad", [1, 12, 25], 2, "Share buyer list"],
  ["Suresh Vishwakarma", "vendor", "vendor", ["interior"], "Carpenter", "Vishwakarma Furniture", "Hadapsar", [6, 20], 1, "Confirm kitchen quote"],
  ["Neha Deshpande", "tenant", "demand", ["rental"], "", "Infotech Ltd", "Hinjewadi", [18], 5, "Show 1BHK options"],
  ["Vikram Shah", "investor", "demand", ["commercial", "land"], "", "Shah Holdings", "Shivajinagar", [45, 90], null, ""],
  ["Mahesh Jadhav", "builder", "supply", ["residential", "sales"], "", "Jadhav Developers", "Ravet", [70], null, ""],
  ["Adv. Leena Joshi", "professional", "vendor", ["sales", "land"], "Lawyer", "Joshi & Associates", "Camp", [33], null, ""],
  ["Farhan Qureshi", "vendor", "vendor", ["renovation"], "Painter", "", "Kondhwa", [3], null, ""],
  ["Sunita Pawar", "seller", "supply", ["land"], "", "", "Mulshi", [120], -10, "Ask about the 7/12 extract"],
  ["George D’Souza", "agent", "agent", ["rental"], "", "Key Homes", "Viman Nagar", [55], null, ""],
  ["Pooja Agarwal", "buyer", "demand", ["commercial"], "Cafe owner", "Bean Street", "Koregaon Park", [7], 14, "Site visit, corner shop"],
  ["राजेश शिंदे", "landlord", "supply", ["commercial", "rental"], "", "", "Pimpri", [14], 0, "Rent increase letter"],
  ["Kiran Electricals", "vendor", "vendor", ["interior", "renovation"], "Electrician", "", "Aundh", [], null, ""],
  ["Venkataramanan Subramaniam Iyer", "investor", "demand", ["residential", "commercial", "land"], "Chartered accountant", "Iyer Subramaniam and Partners", "Magarpatta City", [200], null, ""],
  ["Tanvi Bhosale", "professional", "vendor", ["sales"], "Home loan officer", "City Bank Branch", "Deccan", [10], 6, "Loan letter for Ramesh"],
];
const LINKS: [number, number, LinkKind][] = [[0, 2, "introduced_by"], [0, 15, "works_with"], [3, 8, "works_with"], [5, 6, "introduced_by"], [11, 2, "introduced_by"], [1, 4, "introduced_by"], [9, 7, "works_with"], [13, 3, "introduced_by"], [14, 5, "family"], [10, 2, "works_with"]];
const UNSORTED = ["Ganesh Plumber", "Meena Flat Owner Baner", "Sagar", "Rohit Broker Wakad", "Dinesh Tiles", "Office Security", "Anjali 2BHK Buyer", "Prakash Uncle"];

const phone = (n: number) => `+91 90000 ${String(20000 + n * 37)}`;

export function samplePeople(today: Day): Contact[] {
  const sorted = LINES.map(([name, role, side, verticals, trade, company, area, spoke, due, why], i) => newContact({
    id: `sample-${i}`, name, roles: [role], verticals, trade, company, area, phones: i % 5 === 0 ? [phone(i), phone(i + 60)] : [phone(i)],
    email: i % 3 === 0 ? `person${i}@example.com` : "", about: i % 2 === 0 ? "Prefers calls after 6 pm." : "",
    log: spoke.map((ago, k) => ({ id: `sample-${i}-${k}`, date: addDays(today, -ago), channel: CHANNELS[(i + k) % CHANNELS.length]!, text: TALK[side]![k % 3]! })),
    jobs: i % 3 === 0 ? [{ id: `sample-job-${i}`, vertical: verticals[0]!, title: `${side === "vendor" ? "Fitted a flat" : "Closed a deal"} in ${area}`, year: String(2020 + (i % 6)) }] : [],
    next: due === null ? null : { date: addDays(today, due), note: why }, links: LINKS.filter(([from]) => from === i).map(([, to, kind]) => ({ to: `sample-${to}`, kind })),
  }));
  return [...sorted, ...UNSORTED.map((name, i) => newContact({ id: `sample-u${i}`, name, phones: [phone(i + 100)] })), newContact({ id: "sample-personal", name: "Aai", phones: [phone(200)], personal: true })];
}
