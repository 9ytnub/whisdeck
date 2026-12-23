// The network for a CRM: the same graph as the app's own export, or a spreadsheet with ?format=csv. Read only.
import { api, streamed } from "../lib/api.js";
import { agent } from "../lib/agents.js";
import { toCsv, toGraph } from "../lib/deck/files.js";
import { network } from "../lib/network.js";

export default api({
  async GET(request) {
    await agent(request);
    const csv = new URL(request.url).searchParams.get("format") === "csv", cards = await network();
    // Both leave out whoever is not sorted or marked not relevant (forCrm).
    return csv ? streamed(toCsv(cards()), "text/csv; charset=utf-8") : streamed(toGraph(cards()), "application/json");
  },
}, { open: false });
