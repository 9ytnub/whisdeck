// The network as this server holds it: the rows that sync, read the way the app reads them.
import * as deck from "./deck/deck.js";
import { revive } from "./deck/files.js";
import { query } from "./db.js";

// Only an app that has setups brings these.
const setups = "applySetup" in deck ? await import("./deck/setup.js") : null;

/** The setup to read the cards with. Someone counts as sorted only if it lists their role, so a wrong one loses people. */
function setupFor(row, cards) {
  const own = row && setups.reviveSetup(row.body);
  if (own) return own;
  // None saved: a deck from before setups, when every deck was a property deck, or one never set up, which the app reads as general.
  const used = new Set(cards.flatMap((c) => c.body.roles)), general = setups.templateFor("general");
  return general.roles.some((r) => r.id !== "professional" && used.has(r.id)) ? general : setups.templateFor("property");
}

/**
 * Loads everyone. What comes back applies the owner's setup and gives the cards. The setup is module state in the
 * app's code, so call it and use the cards without awaiting anything in between.
 */
export async function network() {
  const { rows } = await query("select id, body from people where body is not null order by rev desc");
  return () => {
    // The setup syncs as a row among the people, but it is not one of them.
    const row = rows.find((r) => r.id === "@setup"), cards = rows.filter((r) => r !== row);
    if (setups) deck.applySetup(setupFor(row, cards));
    return cards.flatMap((r) => revive(r.body) ?? []);
  };
}
