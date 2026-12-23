// The only place that talks to Claude. The key, the instructions and the tools stay here, so a device cannot use the key for anything else.
import Claude from "@anthropic-ai/sdk";
import { SYSTEM, TOOLS } from "./deck/assistant-tools.js";

const MODEL = "claude-opus-5-6";
const clientFor = (apiKey) => new Claude({ apiKey, authToken: null });

/** Checks a key with a free request. Returns what is wrong with it, or null. */
export async function checkKey(apiKey) {
  try { await clientFor(apiKey).models.retrieve(MODEL); return null; } catch (e) { return explain(e); }
}

export const talk = (apiKey, messages) => clientFor(apiKey).beta.messages.stream({
  model: MODEL, max_tokens: 64_000, output_config: { effort: "medium" }, cache_control: { type: "ephemeral" },
  // If a safety check wrongly declines a question, another Claude model answers it.
  betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
  system: SYSTEM, tools: TOOLS, messages,
});

/** Whether Claude said no, so that asking again at once would not help. begun: the answer had started, and then the connection broke. */
export const isRefusal = (e, begun) => e instanceof Claude.APIError && !(e instanceof Claude.APIUserAbortError) && !(begun && e instanceof Claude.APIConnectionError);

export function explain(e) {
  if (e instanceof Claude.APIConnectionError) return "Your server could not reach Whis. Try again in a minute.";
  if (e instanceof Claude.AuthenticationError) return "Claude did not accept the key. Check it in the Claude Console, or make a new one and save it in your server's dashboard.";
  if (e instanceof Claude.PermissionDeniedError || e instanceof Claude.NotFoundError) return `The key is not allowed to use ${MODEL}. Check the key's workspace in the Claude Console.`;
  if (e instanceof Claude.RateLimitError) return "Too many questions in a short time. Wait a minute, then try again.";
  if (e instanceof Claude.InternalServerError || (e instanceof Claude.APIError && /overloaded/i.test(e.message))) return "Whis is busy right now. Try again in a minute.";
  if (e instanceof Claude.APIError && /credit balance/i.test(e.message)) return "Your Claude Console account has no credit left. Add some under Billing, then try again.";
  console.error("Claude could not answer", e);
  return "Whis could not answer. Try again, or start a new chat.";
}
