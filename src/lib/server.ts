"use client";
// The user's own server (server/): where it is, and the token that lets this device in.
import { inPhoneApp } from "./phone.ts";
import { readPref, writePref } from "./store.ts";

export const serverAddress = () => readPref("server") ?? "";
export const isPaired = () => !!serverAddress() && !!readPref("device-token");
/** The owner removed this device, or its token was never right. */
export class NotConnected extends Error {}

/** Without a limit, a connection that dies silently would keep sync waiting for ever. */
const LONGEST = 120_000;

export async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const r = await fetch(`${serverAddress()}/api/${path}`, { signal: AbortSignal.timeout(LONGEST), ...init, headers: { ...init.headers, authorization: `Bearer ${readPref("device-token") ?? ""}` } });
  if (r.status === 401) throw new NotConnected();
  return r;
}

const ON_THIS_COMPUTER = /^(localhost|127\.0\.0\.1)$/;
/** What was typed, as an address the app can use, or null. Only a server on this same computer may do without https. */
export function readAddress(typed: string): string | null {
  const text = typed.trim(), bare = !/^[a-z]+:\/\//i.test(text);
  try {
    const u = new URL(bare ? `https://${text}` : text), local = ON_THIS_COMPUTER.test(u.hostname);
    if (bare && local) u.protocol = "http:";
    return u.protocol === "https:" || (local && u.protocol === "http:") ? u.origin : null;
  } catch { return null; }
}

/** What the owner will see in the list of devices. Android's page view gives the phone's model. */
export function deviceName(agent = navigator.userAgent, app = inPhoneApp()): string {
  const model = agent.match(/Android [\d.]+; ([^;)]+?)(?: Build\/[^;)]*)?(?:; wv)?\)/)?.[1];
  if (app) return `Phone app${model && model !== "K" ? `, ${model}` : ""}`;
  // The order matters: Edge also calls itself Chrome and Safari, and Android also calls itself Linux.
  const first = (...names: string[]) => names.find((n) => agent.includes(n)) ?? "";
  const browser = first("Edg", "OPR", "SamsungBrowser", "Firefox", "Chrome", "Safari") || "Browser";
  const system = first("Android", "iPhone", "iPad", "Windows", "Mac OS", "Linux");
  return `${{ Edg: "Edge", OPR: "Opera", SamsungBrowser: "Samsung Internet" }[browser] ?? browser}${system ? ` on ${system === "Mac OS" ? "Mac" : system}` : ""}`;
}

/** Swaps a code from the dashboard for this device's own token. Returns what went wrong, or null. */
export async function pair(address: string, code: string): Promise<{ problem: string } | { newServer: boolean }> {
  let r: Response;
  try { r = await fetch(`${address}/api/pair`, { method: "POST", signal: AbortSignal.timeout(30_000), headers: { "content-type": "application/json" }, body: JSON.stringify({ code, name: deviceName() }) }); }
  catch (e) { console.warn("Could not reach the server", e); return { problem: navigator.onLine ? "No Network Deck server answered at this address. Check it, and that the server is running." : "No internet. Connect to it, then try again." }; }
  if (r.status === 403) return { problem: "This code is wrong or no longer valid. Make a new one in your server's dashboard." };
  if (r.status === 429) return { problem: "Too many tries. Wait 15 minutes, then use a new code." };
  const got = r.ok ? ((await r.json().catch(() => null)) as { token?: unknown; server?: unknown } | null) : null;
  if (typeof got?.token !== "string" || typeof got.server !== "string") return { problem: r.status === 503 ? "The server is running but cannot reach its database. Open its dashboard to see what is missing." : "Something answered at this address, but it is not a working Network Deck server." };
  const newServer = readPref("server-id") !== got.server;
  writePref("server", address); writePref("server-id", got.server); writePref("device-token", got.token);
  return { newServer };
}
