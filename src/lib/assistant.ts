"use client";
// The conversation with Claude, who answers through the user's own server (server/api/chat.js). The server holds the key, the instructions and
// the tools. Lookups and changes run here, on the deck of this device. The chat lives in memory and ends with the tab: the deck is the lasting record.
import type Anthropic from "@anthropic-ai/sdk";
import { useSyncExternalStore } from "react";
import { change, isChange, look, wrongWith, type Call } from "./assistant-tools.ts";
import { toDay } from "./deck.ts";
import { NotConnected, call } from "./server.ts";
import { contactsNow, put } from "./store.ts";
import { claudeIs, lostServer } from "./sync.ts";

type Param = Anthropic.Beta.Messages.BetaMessageParam;
type Block = Anthropic.Beta.Messages.BetaContentBlock;
type Result = Anthropic.Beta.Messages.BetaToolResultBlockParam;
type Answer = Pick<Anthropic.Beta.Messages.BetaMessage, "stop_reason" | "content">;

export type Item =
  | { kind: "user" | "claude"; text: string }
  | { kind: "problem"; text: string; retry: boolean }
  | { kind: "changes"; lines: string[]; state: "waiting" | "saved" | "declined" | "undone"; undo?: () => string | null };
type Chat = { busy: boolean; items: Item[] };

/** Enough for "look up, look closer, save, answer" several times over, and a stop to a loop that spends money. */
const MAX_ROUNDS = 16;

const START: Chat = { busy: false, items: [] };
let chat = START;
const listeners = new Set<() => void>();
const set = (patch: Partial<Chat>) => { chat = { ...chat, ...patch }; listeners.forEach((l) => l()); };
const show = (item: Item) => set({ items: [...chat.items, item] });
export const useChat = (): Chat => useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => chat, () => START);

/** What the API has seen. Only ever added to: Claude's replies are tied to everything before them. A new chat starts a new list. */
let history: Param[] = [];
let askedAt = 0;
let stopNow: (() => void) | null = null;
let answer: ((a: { save: boolean; reply?: string }) => void) | null = null;
let news: string[] = [];

/* ---------- the server ---------- */

/** A reason to stop, in words for the user. */
class Problem extends Error { retry: boolean; constructor(text: string, retry = true) { super(text); this.retry = retry; } }
/** The connection broke part-way. Nothing was run, so the same question can be asked again. */
class CutOff extends Error {}
/** The server sends a sign of life every 10 seconds. Silence for this long means the connection is dead. */
const SILENCE = 45_000;

async function askServer(messages: Param[], onText: (more: string) => void, left: AbortController): Promise<Answer> {
  let quiet: ReturnType<typeof setTimeout> | undefined;
  const heard = () => { clearTimeout(quiet); quiet = setTimeout(() => left.abort(new CutOff()), SILENCE); };
  heard();
  try {
    const r = await call("chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages }), signal: left.signal })
      .catch((e: unknown) => { if (e instanceof TypeError) throw new Problem(navigator.onLine ? "Your server could not be reached. Try again in a minute." : "No internet. Connect to it, then try again."); throw e; });
    if (r.status === 409) { claudeIs(false); throw new Problem("Your server has no Claude key. Add one in its dashboard.", false); }
    if (r.status === 429) throw new Problem("This device has asked very often in the last hour. Try again later.");
    if (r.status === 413) throw new Problem("This chat has become too long. Start a new one. Your deck is not affected.", false);
    if (!r.ok || !r.body) throw new Problem("Your server could not answer. Try again in a minute.");
    const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
    for (let rest = ""; ;) {
      const { done, value } = await reader.read().catch((e: unknown) => { throw left.signal.aborted ? e : new CutOff(); });
      if (done) throw new CutOff();
      heard();
      const lines = (rest + value).split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        const said = JSON.parse(line) as { text?: string; problem?: string; done?: Answer };
        if (said.text) onText(said.text);
        if (said.problem) throw new Problem(said.problem);
        if (said.done) return said.done;
      }
    }
  } finally { clearTimeout(quiet); }
}

/* ---------- talking ---------- */

export function newChat() {
  history = []; news = []; askedAt = 0;
  stopNow?.(); stopNow = null;
  set({ items: [], busy: false });
}

export function ask(message: string) {
  const text = message.trim();
  if (!text || (chat.busy && !answer)) return;
  if (answer) { answer({ save: false, reply: text }); return; }
  show({ kind: "user", text });
  const now = new Date();
  // The date goes with the message. In the instructions it would change them every day and break the chat.
  const context = [`Today is ${now.toLocaleDateString("en-IN", { weekday: "long" })} ${toDay(now)}.`, ...news].join(" ");
  news = []; askedAt = history.length;
  history.push({ role: "user", content: [{ type: "text", text: context }, { type: "text", text }] });
  void run();
}
export function tryAgain() { set({ items: chat.items.slice(0, -1) }); void run(); }
export const stop = () => stopNow?.();
export const decide = (save: boolean) => answer?.({ save });

async function run() {
  const mine = history, left = () => mine !== history;
  const fail = (text: string, retry = true) => show({ kind: "problem", text, retry });
  set({ busy: true });
  try {
    for (let round = 0, dropped = 0; round < MAX_ROUNDS; round++) {
      const shown = chat.items, leave = new AbortController();
      let said = "", stopped = false, message: Answer;
      stopNow = () => { stopped = true; leave.abort(); };
      try { message = await askServer(mine, (more) => { if (!left()) { said += more; set({ items: [...shown, { kind: "claude", text: said }] }); } }, leave); dropped = 0; }
      catch (e) {
        if (left() || stopped) return;
        set({ items: shown });
        if (e instanceof CutOff && dropped++ < 2) continue;
        throw e;
      }
      if (left()) return;
      if (message.stop_reason === "refusal") {
        mine.length = askedAt;
        set({ items: shown });
        return fail("Claude declined to answer that. Try asking in a different way.", false);
      }
      if (message.stop_reason !== "end_turn" && message.stop_reason !== "tool_use") {
        set({ items: shown });
        return message.stop_reason === "model_context_window_exceeded" ? fail("This chat has become too long. Start a new one. Your deck is not affected.", false) : fail("The answer was cut short.");
      }
      const content = afterFallback(message.content);
      mine.push({ role: "assistant", content });
      if (message.stop_reason === "end_turn") return;
      const next = await runTools(content.filter((b) => b.type === "tool_use") as Call[], left);
      if (left()) return;
      mine.push({ role: "user", content: next });
    }
    fail("This is taking too many steps. Try asking for one thing at a time.");
  } catch (e) {
    if (left()) return;
    if (e instanceof NotConnected) { lostServer(); return fail("Your server no longer accepts this device. Connect it again in Settings.", false); }
    if (e instanceof Problem) return fail(e.message, e.retry);
    console.error("Claude could not answer", e);
    fail(e instanceof CutOff ? "The connection to your server keeps breaking. Check your internet, then try again." : "Something went wrong while Claude was answering. Try again.");
  } finally {
    if (!left()) { stopNow = null; set({ busy: false }); }
  }
}

/** When another model takes over part-way, the first one's thinking and unfinished tool calls must not be sent back or run. */
function afterFallback(content: Block[]): Block[] {
  const at = content.findLastIndex((b) => b.type === "fallback");
  return content.filter((b, i) => i >= at || b.type === "text" || b.type === "fallback");
}

/** Lookups run at once. Changes wait for the user, all together. */
async function runTools(calls: Call[], left: () => boolean): Promise<(Result | { type: "text"; text: string })[]> {
  const results = new Map<string, { content: string; is_error?: boolean }>();
  for (const call of calls.filter((c) => !isChange(c.name))) {
    const wrong = wrongWith(call);
    results.set(call.id, wrong ? { content: wrong, is_error: true } : { content: JSON.stringify(look(call, contactsNow(), toDay(new Date()))) });
  }
  const plan = change(calls.filter((c) => isChange(c.name)), contactsNow(), toDay(new Date())).outcomes;
  for (const o of plan) results.set(o.id, { content: o.message, is_error: true });
  const good = plan.filter((o) => o.ok);
  let reply: string | undefined;
  if (good.length) {
    const at = chat.items.length;
    const mark = (patch: Partial<Extract<Item, { kind: "changes" }>>) => set({ items: chat.items.map((item, i) => (i === at && item.kind === "changes" ? { ...item, ...patch } : item)) });
    show({ kind: "changes", lines: good.map((o) => o.line), state: "waiting" });
    stopNow = () => answer?.({ save: false });
    const said = await new Promise<{ save: boolean; reply?: string }>((resolve) => { answer = resolve; });
    answer = null;
    if (left()) return [];
    reply = said.reply;
    if (said.save) {
      const wanted = new Set(good.map((o) => o.id));
      const { outcomes, undo } = save(calls.filter((c) => wanted.has(c.id)));
      for (const o of outcomes) results.set(o.id, { content: o.message, is_error: !o.ok });
      mark({ state: outcomes.some((o) => o.ok) ? "saved" : "declined", lines: outcomes.filter((o) => o.ok).map((o) => o.line), undo: () => { const why = undo(); if (!why) { mark({ state: "undone" }); news.push("The user has undone the changes saved earlier in this chat; read a card again before relying on it."); } return why; } });
    } else {
      mark({ state: "declined" });
      for (const o of good) results.set(o.id, { content: "The user did not approve this. Nothing was saved.", is_error: true });
      if (reply) show({ kind: "user", text: reply });
    }
  }
  return [...calls.map((c): Result => ({ type: "tool_result", tool_use_id: c.id, ...results.get(c.id)! })), ...(reply ? [{ type: "text" as const, text: reply }] : [])];
}

function save(calls: Call[]) {
  const before = new Map(contactsNow().map((c) => [c.id, c]));
  const { changed, outcomes } = change(calls, contactsNow(), toDay(new Date()));
  put(changed);
  /** Returns why it could not be undone, or null. */
  const undo = (): string | null => {
    const now = new Map(contactsNow().map((c) => [c.id, c]));
    if (changed.some((c) => now.get(c.id)?.updatedAt !== c.updatedAt)) return "These cards have changed since. Open them to correct them.";
    put(changed.flatMap((c) => before.get(c.id) ?? []), changed.filter((c) => !before.has(c.id)).map((c) => c.id));
    return null;
  };
  return { outcomes, undo };
}
