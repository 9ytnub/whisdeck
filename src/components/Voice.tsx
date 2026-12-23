"use client";
import { useEffect, useState } from "react";
import { clipFor } from "../lib/sync.ts";
import { LANGUAGES, spokenLanguage, type useDictation } from "../lib/voice.ts";
import { Icon } from "./ui.tsx";

type Words = ReturnType<typeof useDictation>;

export function Listening({ words }: { words: Words }) {
  return (
    <>
      {words.listening && <p className="live" role="status"><span className="pulse" />Listening in {LANGUAGES.find((l) => l.id === spokenLanguage())!.label}. Your browser may send the sound to its maker, such as Google or Apple, to write it down.</p>}
      {words.problem && <p className="error" role="alert">{words.problem}</p>}
    </>
  );
}

export function Clock() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const from = Date.now(), tick = setInterval(() => setSeconds(Math.floor((Date.now() - from) / 1000)), 250);
    return () => clearInterval(tick);
  }, []);
  return <span className="clock">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span>;
}

export function Player({ blob, play }: { blob: Blob; play?: boolean }) {
  const [url, setUrl] = useState("");
  useEffect(() => { const u = URL.createObjectURL(blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [blob]);
  return url ? <audio controls autoPlay={play} src={url} aria-label="Voice note" /> : null;
}

/** A saved voice note. The sound is read from the device only when it is asked for. */
export function SavedClip({ id, call }: { id: string; call?: boolean }) {
  const [clip, setClip] = useState<Blob | "missing" | "failed" | null>(null), [busy, setBusy] = useState(false);
  if (clip instanceof Blob) return <Player blob={clip} play />;
  if (clip === "missing") return <p className="muted">This recording is not on this device yet. It arrives when the device that made it syncs.</p>;
  async function load() {
    setBusy(true);
    setClip(await clipFor(id).then((b) => b ?? "missing" as const, (e) => { console.warn("The recording could not be read", e); return "failed" as const; }));
    setBusy(false);
  }
  return (
    <>
      <button className="button clip" disabled={busy} onClick={() => void load()}><Icon name="play" />{busy ? "Getting it…" : call ? "Play recording" : "Play voice note"}</button>
      {clip === "failed" && <p className="error" role="alert">The recording could not be fetched. Check your internet, then try again.</p>}
    </>
  );
}
