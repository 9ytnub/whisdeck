"use client";
// Two ways to use the microphone: dictation (the browser writes down what is said) and recording (the sound itself is kept).
import { useEffect, useRef, useState } from "react";
import { PhoneSpeech, inPhoneApp } from "./phone.ts";
import { readPref, writePref } from "./store.ts";

/* TypeScript's own library has the speech events but not the recogniser. */
type Recogniser = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: SpeechRecognitionEvent) => void) | null; onerror: ((e: SpeechRecognitionErrorEvent) => void) | null; onend: (() => void) | null;
  /** Hears one sentence each time it is started, and should not be restarted by itself. */
  oneTurn?: boolean;
  start(track?: MediaStreamTrack): void; stop(): void; abort(): void;
};
type SpeechWindow = Window & { SpeechRecognition?: new () => Recogniser; webkitSpeechRecognition?: new () => Recogniser };
const engineOf = (w: SpeechWindow): (new () => Recogniser) | undefined => inPhoneApp() ? PhoneSpeech : w.SpeechRecognition ?? w.webkitSpeechRecognition;

export const LANGUAGES = [
  { id: "en-US", label: "English (US)" }, { id: "en-GB", label: "English (UK)" }, { id: "en-IN", label: "English (India)" },
  { id: "es", label: "Español" }, { id: "fr", label: "Français" }, { id: "de", label: "Deutsch" }, { id: "pt-BR", label: "Português" }, { id: "it", label: "Italiano" },
  { id: "ru", label: "Русский" }, { id: "tr", label: "Türkçe" }, { id: "id", label: "Indonesia" }, { id: "ar", label: "العربية" }, { id: "zh-CN", label: "中文" }, { id: "ja", label: "日本語" }, { id: "ko", label: "한국어" },
  { id: "hi-IN", label: "हिन्दी" }, { id: "mr-IN", label: "मराठी" }, { id: "gu-IN", label: "ગુજરાતી" }, { id: "pa-Guru-IN", label: "ਪੰਜਾਬੀ" },
  { id: "bn-IN", label: "বাংলা" }, { id: "ta-IN", label: "தமிழ்" }, { id: "te-IN", label: "తెలుగు" }, { id: "kn-IN", label: "ಕನ್ನಡ" }, { id: "ml-IN", label: "മലയാളം" },
] as const;
/** The listed language closest to this one, such as "es" for "es-MX". */
function listed(tag: string) {
  const base = (id: string) => id.split("-")[0];
  return LANGUAGES.find((l) => l.id === tag) ?? LANGUAGES.find((l) => base(l.id) === base(tag));
}
/** The one chosen, or else the browser's own. */
export const spokenLanguage = (): string => LANGUAGES.find((l) => l.id === readPref("speech"))?.id ?? listed(globalThis.navigator?.language ?? "")?.id ?? "en-US";
export const setSpokenLanguage = (id: string) => writePref("speech", id);

const NO_MIC = "The microphone is blocked. Allow it for this page in your browser's settings, then try again.";
const WHY: Record<string, string> = {
  "not-allowed": NO_MIC, "service-not-allowed": NO_MIC, "audio-capture": "No microphone was found.", network: "Dictation needs the internet. You can type instead.",
  "no-voice-app": "This phone has no voice typing app. Use the microphone on your keyboard instead.",
  "language-not-supported": "This browser cannot write down that language. Choose another one in Settings.",
};

/** Phones hand the microphone to one listener at a time, so there a recording cannot be written down while it is made. */
export const oneListener = () => window.matchMedia("(pointer: coarse)").matches;

const join = (a: string, b: string) => [a.trim(), b.replace(/\s+/g, " ").trim()].filter(Boolean).join(" ");

/** Writes speech into a text box, after whatever is already in it. */
export function useDictation(text: string, setText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState("");
  const live = useRef<Recogniser | null>(null);
  const wanted = useRef(false);
  const latest = useRef({ text, setText });
  useEffect(() => { latest.current = { text, setText }; });

  /** End now. Anything still being worked out is thrown away. */
  function drop() {
    const engine = live.current;
    live.current = null; wanted.current = false;
    engine?.abort();
    setListening(false);
  }
  useEffect(() => () => { const engine = live.current; live.current = null; engine?.abort(); }, []);

  function start(track?: MediaStreamTrack) {
    drop(); setProblem("");
    const engine = new (engineOf(window)!)();
    let before = latest.current.text, heard = "", silent = 0;
    engine.lang = spokenLanguage();
    engine.interimResults = true;
    // Android repeats earlier words in continuous mode. Short turns, restarted below, avoid that.
    engine.continuous = !oneListener();
    engine.onresult = (e) => {
      if (live.current !== engine) return;
      heard = Array.from(e.results, (r) => r[0]!.transcript).join(" "); silent = 0;
      latest.current.setText(join(before, heard));
    };
    engine.onerror = (e) => { if (live.current === engine && WHY[e.error]) { setProblem(WHY[e.error]!); wanted.current = false; } };
    engine.onend = () => {
      if (live.current !== engine) return;
      before = join(before, heard); heard = "";
      // Browsers stop by themselves after a pause. Carry on, unless nobody has spoken for three turns.
      if (wanted.current && !engine.oneTurn && silent++ < 3) try { begin(); return; } catch (e) { console.error("Dictation could not restart", e); }
      live.current = null; wanted.current = false; setListening(false);
    };
    const begin = () => (track ? engine.start(track) : engine.start());
    live.current = engine; wanted.current = true;
    try { begin(); setListening(true); } catch (e) { console.error("Dictation could not start", e); live.current = null; setProblem("Dictation could not start. You can type instead."); }
  }
  /** Finish the last words, then end. */
  function stop() { wanted.current = false; live.current?.stop(); }

  return { can: !!engineOf(window), listening, problem, start, stop, drop };
}

/** Records one voice note. */
export function useRecorder() {
  const [recording, setRecording] = useState(false);
  const [clip, setClip] = useState<Blob | null>(null);
  const [problem, setProblem] = useState("");
  const recorder = useRef<MediaRecorder | null>(null);
  const done = useRef<Promise<Blob | null>>(Promise.resolve(null));
  const left = useRef(false);
  useEffect(() => { left.current = false; return () => { left.current = true; if (recorder.current?.state === "recording") recorder.current.stop(); }; }, []);

  async function start(): Promise<MediaStreamTrack | null> {
    setProblem(""); setClip(null);
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch (e) { setProblem((e as DOMException).name === "NotFoundError" ? WHY["audio-capture"]! : NO_MIC); return null; }
    const release = () => stream.getTracks().forEach((t) => t.stop());
    if (left.current) { release(); return null; }
    // Speech stays clear at this rate, and a minute takes about 200 KB.
    const r = new MediaRecorder(stream, { audioBitsPerSecond: 24_000 }), parts: Blob[] = [];
    recorder.current = r;
    r.ondataavailable = (e) => { if (e.data.size) parts.push(e.data); };
    done.current = new Promise((resolve) => {
      r.onstop = () => { release(); const blob = parts.length ? new Blob(parts, { type: r.mimeType }) : null; if (!left.current) { setRecording(false); setClip(blob); } resolve(blob); };
    });
    r.start();
    setRecording(true);
    return stream.getAudioTracks()[0] ?? null;
  }
  function stop(): Promise<Blob | null> { if (recorder.current?.state === "recording") recorder.current.stop(); return done.current; }

  return { can: !!navigator.mediaDevices && typeof MediaRecorder !== "undefined", recording, clip, problem, start, stop, clear: () => setClip(null) };
}
