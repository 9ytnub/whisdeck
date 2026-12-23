"use client";
// New versions of the Android app. In a browser, and in an app from before updates came, both of these show nothing.
import { bridge } from "../lib/phone.ts";
import { canUpdate, checkForUpdate, installUpdate, useUpdate } from "../lib/update.ts";
import { Icon } from "./ui.tsx";

// Updating ends the app, which looks like a crash unless it was said first.
const INSTALLING = "Updating… The app will close. Open it again in a moment.";
const FAILED = "The update could not be installed. Try again later.";

export function UpdateNotice() {
  const { newer, busy, note } = useUpdate();
  if (!newer || !canUpdate()) return null;
  return (
    <button className="notice" disabled={busy === "installing"} onClick={installUpdate}>
      <Icon name="backup" />
      <span><strong>Version {newer} is ready.</strong> {busy === "installing" ? INSTALLING : note === "failed" ? `${FAILED} Tap to try now.` : "Update now"}</span>
    </button>
  );
}

const SAID = { "": "", newest: "You have the newest version.", unchecked: "Could not check. Connect to the internet and try again.", failed: FAILED };

export function AppVersion() {
  const { newer, busy, note } = useUpdate();
  if (!canUpdate()) return null;
  return (
    <section className="block">
      <h2>This app</h2>
      <p>Version {bridge()!.version?.()}.{newer && ` Version ${newer} is ready.`}</p>
      <div className="actions">
        {newer ? <button className="button primary" disabled={busy === "installing"} onClick={installUpdate}>{busy === "installing" ? "Updating…" : "Update now"}</button>
          : <button className="button" disabled={busy === "checking"} onClick={checkForUpdate}>{busy === "checking" ? "Checking…" : "Check for updates"}</button>}
      </div>
      <p className="muted" role="status">{busy === "installing" ? INSTALLING : SAID[note]}</p>
    </section>
  );
}
