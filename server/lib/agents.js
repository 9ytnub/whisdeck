// Other systems, such as a CRM or an AI agent. Each has a token of its own that only reads, and that can be taken back.
import { countTry, holder } from "./auth.js";

/** The agent that sent this, or a refusal. An agent gone wrong cannot keep the server busy without end. */
export async function agent(request) {
  const id = await holder("agents", request);
  await countTry(`agent ${id}`, 600, 60);
  return id;
}
