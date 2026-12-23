"use client";
// New versions of the Android app. The app fetches and installs them itself (android/). This page only asks, and says what it hears.
import { useSyncExternalStore } from "react";
import { bridge } from "./phone.ts";
import { readPref, writePref } from "./store.ts";

/** How long until the next look, once the app is known to be the newest. */
const OFTEN = 12 * 3_600_000;
/** Android does not always say that someone walked away from its install question, so the button comes back by itself. */
const GIVE_UP = 180_000;

type State = { newer: string; busy: "" | "checking" | "installing"; note: "" | "newest" | "unchecked" | "failed" };
let state: State = { newer: "", busy: "", note: "" };
const START = state, listeners = new Set<() => void>();
const set = (patch: Partial<State>) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
export const updateNow = () => state;
export const useUpdate = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, updateNow, () => START);

export const canUpdate = () => !!bridge()?.checkUpdate;

let waiting: ReturnType<typeof setTimeout> | undefined;
/** The app's answer to checkUpdate or installUpdate. A look that nobody asked for says nothing when it fails or finds nothing. */
function hear(e: Event) {
  const { kind, value } = (e as CustomEvent<{ kind: string; value: string }>).detail;
  if (kind !== "update") return;
  const news = JSON.parse(value) as { state: "ready" | "none" | "failed"; version?: string };
  clearTimeout(waiting);
  // Only "none" holds off the next look: a version that is waiting is offered again each time the app opens.
  if (news.state === "none") writePref("update-checked", String(Date.now()));
  if (news.state === "ready") set({ newer: news.version ?? "", busy: "", note: "" });
  else if (news.state === "none") set({ newer: "", busy: "", note: state.busy ? "newest" : "" });
  else if (state.busy) set({ busy: "", note: state.busy === "checking" ? "unchecked" : "failed" });
}
const listen = () => window.addEventListener("deckphone", hear);

export function checkForUpdate() {
  if (!canUpdate() || state.busy) return;
  listen();
  set({ busy: "checking", note: "" });
  bridge()!.checkUpdate!();
}

export function installUpdate() {
  if (!bridge()?.installUpdate || state.busy === "installing") return;
  listen();
  set({ busy: "installing", note: "" });
  waiting = setTimeout(() => set({ busy: "" }), GIVE_UP);
  bridge()!.installUpdate!();
}

/** Looks when the app opens or comes back to the screen. */
export function keepUpdated(): () => void {
  if (!canUpdate()) return () => {};
  const look = () => {
    // Math.abs: a clock that was set back must not put the next look years away.
    if (document.visibilityState === "visible" && !state.busy && !state.newer && Math.abs(Date.now() - (Number(readPref("update-checked")) || 0)) >= OFTEN) bridge()!.checkUpdate!();
  };
  listen();
  document.addEventListener("visibilitychange", look);
  look();
  return () => { window.removeEventListener("deckphone", hear); document.removeEventListener("visibilitychange", look); };
}
