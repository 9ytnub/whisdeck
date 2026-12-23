"use client";
// The files a user can take away: for a CRM or another AI agent, as a spreadsheet, or as a backup.
import type { FileKind } from "./assistant-tools.ts";
import { toDay } from "./deck.ts";
import { toCsv, toGraph } from "./files.ts";
import { contactsNow, download, saveBackup, say } from "./store.ts";

export async function exportAs(kind: FileKind) {
  if (kind === "backup") return saveBackup();
  const name = `whisdeck-${kind}-${toDay(new Date())}`, people = contactsNow();
  const saved = kind === "network" ? await download(`${name}.json`, toGraph(people), "application/json") : await download(`${name}.csv`, toCsv(people), "text/csv");
  if (saved) say(kind === "network" ? "Network downloaded." : "Spreadsheet downloaded.");
}
