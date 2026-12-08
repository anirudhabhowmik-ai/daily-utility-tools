"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent } from "react";
import ToolShell from "../ToolShell";

const MAX_CHARACTERS = 20000;
const STORAGE_KEY = "tts-studio-settings-v2";
const DEFAULTS = { rate: 1, pitch: 1, volume: 1 };
const WORDS_PER_MINUTE = 155;

const SAMPLE_TEXT =
  "Good writing sounds different when you hear it. Paste an article, a draft email or your own notes, and listen for the sentences that trip you up. Long sentences, repeated words and missing commas are much easier to catch by ear than by eye.";

const VOICE_SAMPLES: Record<string, string> = {
  en: "This is how this voice sounds.",
  hi: "यह आवाज़ ऐसी सुनाई देती है।",
  bn: "এই কণ্ঠস্বর এমন শোনায়।",
  es: "Así suena esta voz.",
  fr: "Voici à quoi ressemble cette voix.",
  de: "So klingt diese Stimme.",
  pt: "Esta voz soa assim.",
  it: "Questa voce suona così.",
  ar: "هكذا يبدو هذا الصوت.",
  ja: "この声はこんなふうに聞こえます。",
  ko: "이 목소리는 이렇게 들립니다.",
  zh: "这个声音听起来是这样的。",
};

const PRESETS = [
  { name: "Natural", rate: 1, pitch: 1 },
  { name: "Slow & clear", rate: 0.8, pitch: 1 },
  { name: "Quick skim", rate: 1.5, pitch: 1 },
  { name: "Deep", rate: 0.95, pitch: 0.7 },
  { name: "Bright", rate: 1.05, pitch: 1.3 },
];

type Status = "idle" | "speaking" | "paused";
type Theme = "dark" | "light";
type Chunk = { text: string; start: number; end: number };
type WordRange = { start: number; end: number };
type Tone = "info" | "error" | "success";
type Toast = { text: string; tone: Tone } | null;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function normalizeLang(code: string) {
  return code.replace("_", "-");
}

/** Chunk size is tuned to the speaking rate so no single utterance runs long enough to hit the Chrome cut-off bug. */
function chunkLimit(rate: number) {
  return clamp(Math.round(190 * rate), 90, 320);
}

/** Split text into speakable chunks while remembering exact offsets in the original text. */
function splitIntoChunks(source: string, max: number): Chunk[] {
  const pieces: Chunk[] = [];
  const sentenceRe = /[^.!?।\n]+(?:[.!?।]+["'”’)\]]*|\n|$)\s*/g;
  let match: RegExpExecArray | null;

  while ((match = sentenceRe.exec(source)) !== null) {
    if (match[0].length === 0) {
      sentenceRe.lastIndex++;
      continue;
    }
    let piece = match[0];
    let offset = match.index;

    while (piece.length > max) {
      let cut = piece.lastIndexOf(", ", max);
      if (cut < max * 0.4) cut = piece.lastIndexOf(" ", max);
      if (cut < max * 0.4) cut = max;
      else cut += 1;

      pieces.push({ text: piece.slice(0, cut), start: offset, end: offset + cut });
      piece = piece.slice(cut);
      offset += cut;
    }
    if (piece) pieces.push({ text: piece, start: offset, end: offset + piece.length });
  }

  const merged: Chunk[] = [];
  for (const piece of pieces) {
    const last = merged[merged.length - 1];
    if (last && last.end === piece.start && last.text.length + piece.text.length <= max) {
      last.text += piece.text;
      last.end = piece.end;
    } else {
      merged.push({ ...piece });
    }
  }

  return merged.filter((chunk) => chunk.text.trim().length > 0);
}

function formatDuration(minutes: number) {
  if (!isFinite(minutes) || minutes <= 0) return "under a minute";
  if (minutes < 1) return "under a minute";
  const rounded = Math.round(minutes);
  return rounded === 1 ? "about 1 minute" : `about ${rounded} minutes`;
}

/** Convert a click position inside a container into a plain text offset. */
function caretOffset(container: HTMLElement, x: number, y: number): number | null {
  type PointDoc = Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  const doc = document as PointDoc;
  let node: Node | null = null;
  let offset = 0;

  const range = doc.caretRangeFromPoint?.(x, y) ?? null;
  if (range) {
    node = range.startContainer;
    offset = range.startOffset;
  } else {
    const point = doc.caretPositionFromPoint?.(x, y) ?? null;
    if (point) {
      node = point.offsetNode;
      offset = point.offset;
    }
  }

  if (!node || !container.contains(node)) return null;

  const measure = document.createRange();
  measure.selectNodeContents(container);
  try {
    measure.setEnd(node, offset);
  } catch {
    return null;
  }
  return measure.toString().length;
}

type IconName =
  | "play"
  | "pause"
  | "stop"
  | "prev"
  | "next"
  | "paste"
  | "clear"
  | "sample"
  | "volume"
  | "copy"
  | "download"
  | "star"
  | "star-filled"
  | "sun"
  | "moon"
  | "search"
  | "restart"
  | "sparkle";

function Icon({ name }: { name: IconName }) {
  const solid = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "currentColor",
    "aria-hidden": true,
  } as const;
  const line = {
    width: 18,
    height: 18,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
  } as const;

  switch (name) {
    case "play":
      return (
        <svg {...solid}>
          <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
        </svg>
      );
    case "pause":
      return (
        <svg {...solid}>
          <rect x="6" y="5" width="4" height="14" rx="1.2" />
          <rect x="14" y="5" width="4" height="14" rx="1.2" />
        </svg>
      );
    case "stop":
      return (
        <svg {...solid}>
          <rect x="6" y="6" width="12" height="12" rx="2.4" />
        </svg>
      );
    case "prev":
      return (
        <svg {...solid}>
          <rect x="5" y="5" width="2.6" height="14" rx="1" />
          <path d="M19 6v12a1 1 0 0 1-1.56.83l-8.5-6a1 1 0 0 1 0-1.66l8.5-6A1 1 0 0 1 19 6Z" />
        </svg>
      );
    case "next":
      return (
        <svg {...solid}>
          <rect x="16.4" y="5" width="2.6" height="14" rx="1" />
          <path d="M5 6v12a1 1 0 0 0 1.56.83l8.5-6a1 1 0 0 0 0-1.66l-8.5-6A1 1 0 0 0 5 6Z" />
        </svg>
      );
    case "paste":
      return (
        <svg {...line}>
          <rect x="5" y="5" width="14" height="16" rx="2.2" />
          <path d="M9 5V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v1" />
        </svg>
      );
    case "clear":
      return (
        <svg {...line}>
          <path d="m6 6 12 12M18 6 6 18" />
        </svg>
      );
    case "sample":
      return (
        <svg {...line}>
          <path d="M7 3h7l4 4v14a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
          <path d="M14 3v4h4" />
          <path d="M9 12h6M9 16h6" />
        </svg>
      );
    case "volume":
      return (
        <svg {...solid}>
          <path d="M4 9v6h4l5 4V5L8 9H4Zm12.5 3a4.5 4.5 0 0 0-2-3.75v7.5a4.5 4.5 0 0 0 2-3.75Z" />
        </svg>
      );
    case "copy":
      return (
        <svg {...line}>
          <rect x="9" y="9" width="11" height="11" rx="2.2" />
          <path d="M5 15V5a2 2 0 0 1 2-2h8" />
        </svg>
      );
    case "download":
      return (
        <svg {...line}>
          <path d="M12 3v11" />
          <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
          <path d="M4 20h16" />
        </svg>
      );
    case "star":
      return (
        <svg {...line}>
          <path d="m12 3.6 2.6 5.3 5.9.9-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.8l5.9-.9L12 3.6Z" />
        </svg>
      );
    case "star-filled":
      return (
        <svg {...solid}>
          <path d="m12 3.6 2.6 5.3 5.9.9-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.8l5.9-.9L12 3.6Z" />
        </svg>
      );
    case "sun":
      return (
        <svg {...line}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
        </svg>
      );
    case "moon":
      return (
        <svg {...line}>
          <path d="M20.5 14.3A8.5 8.5 0 0 1 9.7 3.5a8.5 8.5 0 1 0 10.8 10.8Z" />
        </svg>
      );
    case "search":
      return (
        <svg {...line}>
          <circle cx="11" cy="11" r="6.2" />
          <path d="m20 20-4.3-4.3" />
        </svg>
      );
    case "restart":
      return (
        <svg {...line}>
          <path d="M3.5 12a8.5 8.5 0 1 0 2.7-6.2" />
          <path d="M3.5 4.5V10h5.5" />
        </svg>
      );
    case "sparkle":
      return (
        <svg {...solid}>
          <path d="M12 2.5l2 5.5 5.5 2-5.5 2-2 5.5-2-5.5-5.5-2 5.5-2 2-5.5Z" />
          <path d="M18.8 15.2l.9 2.4 2.4.9-2.4.9-.9 2.4-.9-2.4-2.4-.9 2.4-.9.9-2.4Z" opacity=".7" />
        </svg>
      );
  }
}

type SliderProps = {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
};

function Slider({ id, label, value, min, max, step, display, onChange }: SliderProps) {
  const fill = `${clamp(((value - min) / (max - min)) * 100, 0, 100)}%`;
  return (
    <div className="tts-slider">
      <div className="tts-slider-head">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{display}</output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--fill": fill } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

export default function TextToSpeech() {
  const [theme, setTheme] = useState<Theme>("dark");
  const [text, setText] = useState("");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceURI, setVoiceURI] = useState("");
  const [langFilter, setLangFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [rate, setRate] = useState(DEFAULTS.rate);
  const [pitch, setPitch] = useState(DEFAULTS.pitch);
  const [volume, setVolume] = useState(DEFAULTS.volume);
  const [autoScroll, setAutoScroll] = useState(true);
  const [fontScale, setFontScale] = useState(1);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [toast, setToast] = useState<Toast>(null);
  const [snapshot, setSnapshot] = useState("");
  const [chunks, setChunks] = useState<Chunk[]>([]);
  const [chunkIndex, setChunkIndex] = useState(0);
  const [wordRange, setWordRange] = useState<WordRange | null>(null);
  const [position, setPosition] = useState(0);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const sessionRef = useRef(0);
  const activeRef = useRef(false);
  const chunksRef = useRef<Chunk[]>([]);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const readerRef = useRef<HTMLDivElement | null>(null);
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const settingsRef = useRef({ voiceURI, rate, pitch, volume, voices });
  settingsRef.current = { voiceURI, rate, pitch, volume, voices };

  function showToast(message: string, tone: Tone = "info") {
    setToast({ text: message, tone });
  }

  // ---------------------------------------------------------------------------
  // Setup: feature detection, saved settings, voice discovery, cleanup.
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const available =
      typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
    setSupported(available);

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Record<string, unknown>;
        if (typeof saved.voiceURI === "string") setVoiceURI(saved.voiceURI);
        if (typeof saved.rate === "number") setRate(clamp(saved.rate, 0.5, 2));
        if (typeof saved.pitch === "number") setPitch(clamp(saved.pitch, 0, 2));
        if (typeof saved.volume === "number") setVolume(clamp(saved.volume, 0, 1));
        if (saved.theme === "light" || saved.theme === "dark") setTheme(saved.theme);
        if (Array.isArray(saved.favorites)) {
          setFavorites(saved.favorites.filter((item): item is string => typeof item === "string"));
        }
        if (typeof saved.autoScroll === "boolean") setAutoScroll(saved.autoScroll);
        if (typeof saved.fontScale === "number") setFontScale(clamp(saved.fontScale, 0.85, 1.5));
        if (typeof saved.langFilter === "string") setLangFilter(saved.langFilter);
      }
    } catch {
      /* storage unavailable or corrupted: fall back to defaults */
    }
    setSettingsLoaded(true);

    if (!available) return;
    const synth = window.speechSynthesis;

    const refresh = () => {
      const list = synth.getVoices();
      if (list.length) setVoices(list);
    };
    refresh();
    if (typeof synth.addEventListener === "function") synth.addEventListener("voiceschanged", refresh);
    else synth.onvoiceschanged = refresh;

    const retryA = window.setTimeout(refresh, 300);
    const retryB = window.setTimeout(refresh, 1200);

    return () => {
      window.clearTimeout(retryA);
      window.clearTimeout(retryB);
      if (typeof synth.removeEventListener === "function") synth.removeEventListener("voiceschanged", refresh);
      else synth.onvoiceschanged = null;
      sessionRef.current++;
      activeRef.current = false;
      synth.cancel();
    };
  }, []);

  // Persist preferences (never the text itself).
  useEffect(() => {
    if (!settingsLoaded) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ voiceURI, rate, pitch, volume, theme, favorites, autoScroll, fontScale, langFilter }),
      );
    } catch {
      /* ignore */
    }
  }, [voiceURI, rate, pitch, volume, theme, favorites, autoScroll, fontScale, langFilter, settingsLoaded]);

  // Auto-dismiss toasts.
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 5200);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Keep the spoken word in view.
  useEffect(() => {
    if (!autoScroll) return;
    const box = readerRef.current;
    const anchor = anchorRef.current;
    if (!box || !anchor) return;
    const top = anchor.offsetTop;
    if (top < box.scrollTop + 24 || top > box.scrollTop + box.clientHeight - 72) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      box.scrollTo({ top: Math.max(0, top - box.clientHeight / 3), behavior: reduce ? "auto" : "smooth" });
    }
  }, [wordRange, chunkIndex, snapshot, autoScroll]);

  // ---------------------------------------------------------------------------
  // Derived voice lists
  // ---------------------------------------------------------------------------
  const sortedVoices = useMemo(() => {
    const fav = new Set(favorites);
    return [...voices].sort((a, b) => {
      const fa = fav.has(a.voiceURI) ? 0 : 1;
      const fb = fav.has(b.voiceURI) ? 0 : 1;
      if (fa !== fb) return fa - fb;
      const la = normalizeLang(a.lang);
      const lb = normalizeLang(b.lang);
      if (la !== lb) return la.localeCompare(lb);
      return a.name.localeCompare(b.name);
    });
  }, [voices, favorites]);

  const languages = useMemo(() => {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([navigator.language || "en"], { type: "language" });
    } catch {
      names = null;
    }
    const codes = Array.from(new Set(sortedVoices.map((voice) => normalizeLang(voice.lang))));
    return codes
      .map((code) => {
        let label = code;
        try {
          label = names?.of(code) ?? code;
        } catch {
          label = code;
        }
        return { code, label };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [sortedVoices]);

  useEffect(() => {
    if (langFilter === "all" || !languages.length) return;
    if (!languages.some((language) => language.code === langFilter)) setLangFilter("all");
  }, [languages, langFilter]);

  const visibleVoices = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return sortedVoices.filter((voice) => {
      if (langFilter !== "all" && normalizeLang(voice.lang) !== langFilter) return false;
      if (!needle) return true;
      return (
        voice.name.toLowerCase().includes(needle) ||
        normalizeLang(voice.lang).toLowerCase().includes(needle)
      );
    });
  }, [sortedVoices, langFilter, query]);

  const selectedVoice = voices.find((voice) => voice.voiceURI === voiceURI);

  const voiceOptions = useMemo(() => {
    if (selectedVoice && !visibleVoices.includes(selectedVoice)) return [selectedVoice, ...visibleVoices];
    return visibleVoices;
  }, [visibleVoices, selectedVoice]);

  const active = status !== "idle";
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const totalMinutes = words / (WORDS_PER_MINUTE * rate);
  const nearLimit = text.length > MAX_CHARACTERS * 0.9;

  // ---------------------------------------------------------------------------
  // Speech engine
  // ---------------------------------------------------------------------------
  function finish(session: number) {
    if (session !== sessionRef.current) return;
    utteranceRef.current = null;
    activeRef.current = false;
    setStatus("idle");
    setWordRange(null);
    setSnapshot("");
    setChunks([]);
    setChunkIndex(0);
    setPosition(0);
    showToast("Finished reading.", "success");
  }

  function fail(session: number, error: string) {
    if (session !== sessionRef.current) return;
    sessionRef.current++;
    utteranceRef.current = null;
    activeRef.current = false;
    window.speechSynthesis.cancel();
    setStatus("idle");
    setWordRange(null);
    setSnapshot("");
    setChunks([]);
    setChunkIndex(0);
    setPosition(0);
    showToast(
      error === "not-allowed"
        ? "Your browser blocked audio. Press Read aloud again after interacting with the page."
        : error === "synthesis-unavailable" || error === "voice-unavailable"
          ? "This voice is unavailable right now. Pick another voice and try again."
          : `Speech could not be played${error ? ` (${error})` : ""}. Try another voice.`,
      "error",
    );
  }

  function speakChunk(index: number, session: number) {
    if (session !== sessionRef.current) return;
    const list = chunksRef.current;
    if (index >= list.length) {
      finish(session);
      return;
    }

    const chunk = list[index];
    const current = settingsRef.current;
    const utterance = new SpeechSynthesisUtterance(chunk.text);
    const voice = current.voices.find((item) => item.voiceURI === current.voiceURI);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    }
    utterance.rate = current.rate;
    utterance.pitch = current.pitch;
    utterance.volume = current.volume;

    let fallbackId: number | null = null;
    let sawBoundary = false;

    const stopFallback = () => {
      if (fallbackId !== null) {
        window.clearInterval(fallbackId);
        fallbackId = null;
      }
    };

    utterance.onstart = () => {
      if (session !== sessionRef.current) return;
      setChunkIndex(index);
      setPosition(chunk.start);
      setStatus((previous) => (previous === "paused" ? previous : "speaking"));

      // Browsers without boundary events (e.g. some Firefox builds) get an
      // estimated word highlight so the reading view still follows along.
      const wordMatches: WordRange[] = [];
      const wordRe = /\S+/g;
      let wordMatch: RegExpExecArray | null;
      while ((wordMatch = wordRe.exec(chunk.text)) !== null) {
        wordMatches.push({ start: chunk.start + wordMatch.index, end: chunk.start + wordMatch.index + wordMatch[0].length });
      }
      if (wordMatches.length > 1) {
        const perWord = ((chunk.text.length / (13 * current.rate)) * 1000) / wordMatches.length;
        let cursor = 0;
        fallbackId = window.setInterval(() => {
          if (session !== sessionRef.current || sawBoundary) {
            stopFallback();
            return;
          }
          cursor += 1;
          if (cursor >= wordMatches.length) {
            stopFallback();
            return;
          }
          setWordRange(wordMatches[cursor]);
          setPosition(wordMatches[cursor].start);
        }, Math.max(120, perWord));
      }
    };

    utterance.onboundary = (event) => {
      if (session !== sessionRef.current) return;
      if (event.name && event.name !== "word") return;
      sawBoundary = true;
      stopFallback();
      const absolute = chunk.start + event.charIndex;
      const rest = chunk.text.slice(event.charIndex);
      const wordMatch = /^\S+/.exec(rest);
      const length =
        (event as SpeechSynthesisEvent & { charLength?: number }).charLength || (wordMatch ? wordMatch[0].length : 1);
      setWordRange({ start: absolute, end: Math.min(absolute + length, chunk.end) });
      setPosition(absolute);
    };

    utterance.onend = () => {
      if (session !== sessionRef.current) return;
      stopFallback();
      setWordRange(null);
      speakChunk(index + 1, session);
    };

    utterance.onerror = (event) => {
      if (session !== sessionRef.current) return;
      stopFallback();
      if (event.error === "canceled" || event.error === "interrupted") return;
      fail(session, event.error);
    };

    utteranceRef.current = utterance;
    window.speechSynthesis.speak(utterance);
  }

  function begin(list: Chunk[], index: number, source: string) {
    if (!list.length || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    const wasActive = activeRef.current;
    const session = ++sessionRef.current;

    if (wasActive || synth.speaking || synth.pending || synth.paused) {
      synth.cancel();
      synth.resume(); // clears a lingering paused state so new speech actually plays
    }

    activeRef.current = true;
    chunksRef.current = list;
    setChunks(list);
    setSnapshot(source);
    setChunkIndex(index);
    setWordRange(null);
    setPosition(list[index].start);
    setStatus("speaking");
    setToast(null);

    const run = () => speakChunk(index, session);
    // Some browsers drop speech queued in the same tick as cancel(); a short
    // delay fixes that without breaking the iOS user-gesture requirement on
    // the very first play (nothing was cancelled there).
    if (wasActive) window.setTimeout(run, 60);
    else run();
  }

  function speak() {
    if (supported !== true) {
      showToast("Speech synthesis is not supported in this browser.", "error");
      return;
    }
    if (!trimmed) {
      showToast("Add some text to read aloud.", "info");
      return;
    }
    if (text.length > MAX_CHARACTERS) {
      showToast(`Keep the text under ${MAX_CHARACTERS.toLocaleString()} characters.`, "error");
      return;
    }
    begin(splitIntoChunks(text, chunkLimit(rate)), 0, text);
  }

  function stop() {
    sessionRef.current++;
    if (supported) {
      window.speechSynthesis.cancel();
      window.speechSynthesis.resume();
    }
    activeRef.current = false;
    utteranceRef.current = null;
    setStatus("idle");
    setWordRange(null);
    setSnapshot("");
    setChunks([]);
    setChunkIndex(0);
    setPosition(0);
    setToast(null);
  }

  function pause() {
    if (supported !== true) return;
    window.speechSynthesis.pause();
    setStatus("paused");
  }

  function resume() {
    if (supported !== true) return;
    window.speechSynthesis.resume();
    setStatus("speaking");
  }

  function skip(delta: number) {
    if (!chunksRef.current.length) return;
    const target = clamp(chunkIndex + delta, 0, chunksRef.current.length - 1);
    if (target === chunkIndex) return;
    begin(chunksRef.current, target, snapshot);
  }

  function restart() {
    if (!chunksRef.current.length) return;
    begin(chunksRef.current, 0, snapshot);
  }

  function previewVoice() {
    if (supported !== true) return;
    const lang = normalizeLang(selectedVoice?.lang ?? navigator.language ?? "en").slice(0, 2).toLowerCase();
    const sample = VOICE_SAMPLES[lang] ?? VOICE_SAMPLES.en;
    begin([{ text: sample, start: 0, end: sample.length }], 0, sample);
    showToast("Previewing voice…", "info");
  }

  function reset() {
    stop();
    setText("");
    setVoiceURI("");
    setLangFilter("all");
    setQuery("");
    setRate(DEFAULTS.rate);
    setPitch(DEFAULTS.pitch);
    setVolume(DEFAULTS.volume);
  }

  async function pasteFromClipboard() {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip.trim()) {
        showToast("The clipboard is empty.", "info");
        return;
      }
      const joined = text ? `${text.replace(/\s+$/, "")}\n\n${clip}` : clip;
      const next = joined.slice(0, MAX_CHARACTERS);
      setText(next);
      if (next.length < joined.length) {
        showToast(`Pasted text was trimmed to ${MAX_CHARACTERS.toLocaleString()} characters.`, "info");
      }
    } catch {
      showToast("Clipboard access was blocked. Paste with Ctrl+V / ⌘V instead.", "error");
    }
  }

  async function copyText() {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast("Text copied to the clipboard.", "success");
    } catch {
      showToast("Copy failed. Select the text and copy manually.", "error");
    }
  }

  function downloadText() {
    if (!trimmed) return;
    try {
      const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `speech-text-${new Date().toISOString().slice(0, 10)}.txt`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast("Text file downloaded.", "success");
    } catch {
      showToast("The download could not be started.", "error");
    }
  }

  function changeLanguage(code: string) {
    setLangFilter(code);
    if (selectedVoice && code !== "all" && normalizeLang(selectedVoice.lang) !== code) setVoiceURI("");
  }

  function toggleFavorite() {
    if (!selectedVoice) return;
    const id = selectedVoice.voiceURI;
    setFavorites((previous) =>
      previous.includes(id) ? previous.filter((item) => item !== id) : [...previous, id],
    );
  }

  function applyPreset(preset: (typeof PRESETS)[number]) {
    setRate(preset.rate);
    setPitch(preset.pitch);
  }

  function handleReaderClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (!active || !snapshot) return;
    const offset = caretOffset(event.currentTarget, event.clientX, event.clientY);
    if (offset == null) return;
    const list = chunksRef.current;
    if (!list.length) return;
    let index = list.findIndex((chunk) => offset >= chunk.start && offset < chunk.end);
    if (index < 0) index = offset >= list[list.length - 1].end ? list.length - 1 : 0;
    begin(list, index, snapshot);
  }

  // ---------------------------------------------------------------------------
  // Keyboard shortcuts
  // ---------------------------------------------------------------------------
  const handlersRef = useRef({ speak, pause, resume, stop, skip, restart, status, active });
  handlersRef.current = { speak, pause, resume, stop, skip, restart, status, active };

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      const handlers = handlersRef.current;

      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        if (handlers.status === "idle") handlers.speak();
        else if (handlers.status === "speaking") handlers.pause();
        else handlers.resume();
        return;
      }

      if (typing || event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.key === " ") {
        event.preventDefault();
        if (handlers.status === "speaking") handlers.pause();
        else if (handlers.status === "paused") handlers.resume();
        else handlers.speak();
      } else if (event.key === "Escape") {
        if (handlers.status !== "idle") {
          event.preventDefault();
          handlers.stop();
        }
      } else if (event.key === "ArrowRight" && handlers.active) {
        event.preventDefault();
        handlers.skip(1);
      } else if (event.key === "ArrowLeft" && handlers.active) {
        event.preventDefault();
        handlers.skip(-1);
      } else if (event.key === "Home" && handlers.active) {
        event.preventDefault();
        handlers.restart();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // ---------------------------------------------------------------------------
  // View state
  // ---------------------------------------------------------------------------
  const current = chunks[chunkIndex];
  const chunkStart = current?.start ?? 0;
  const chunkEnd = current?.end ?? 0;
  const liveWord = wordRange && wordRange.start >= chunkStart && wordRange.start < chunkEnd ? wordRange : null;
  const wordEnd = liveWord ? Math.min(liveWord.end, chunkEnd) : chunkStart;
  const readStart = liveWord ? liveWord.start : chunkStart;
  const progress = snapshot ? clamp((position / Math.max(1, snapshot.length)) * 100, 0, 100) : 0;
  const remainingWords = snapshot ? snapshot.slice(position).split(/\s+/).filter(Boolean).length : 0;
  const remainingMinutes = remainingWords / (WORDS_PER_MINUTE * rate);

  const voiceMode = selectedVoice
    ? selectedVoice.localService
      ? "On-device voice"
      : "Online voice"
    : "Browser default voice";
  const voiceNote = selectedVoice
    ? selectedVoice.localService
      ? "This voice runs on your device, so your text never leaves it."
      : "This voice is provided online. Your browser may send the text to the voice provider to generate speech."
    : "Your browser picks the voice. Some browsers use online voices, so avoid sensitive text unless you pick an on-device voice.";

  const statusText =
    supported === false
      ? "Speech synthesis isn't available in this browser. Try a recent version of Chrome, Edge, Safari or Firefox."
      : status === "paused"
        ? "Paused — press Resume to continue."
        : status === "speaking"
          ? `Reading passage ${Math.min(chunkIndex + 1, chunks.length)} of ${chunks.length} · ${formatDuration(remainingMinutes)} left`
          : "Ready. Paste your text and press Read aloud.";

  const primaryLabel = status === "speaking" ? "Pause" : status === "paused" ? "Resume" : "Read aloud";
  const primaryIcon: IconName = status === "speaking" ? "pause" : "play";
  const primaryAction = status === "speaking" ? pause : status === "paused" ? resume : speak;
  const primaryDisabled = supported !== true || (status === "idle" && !trimmed);
  const isFavorite = !!selectedVoice && favorites.includes(selectedVoice.voiceURI);

  return (
    <ToolShell title="Text to Speech" wide onReset={reset}>
      <div className="tts" data-theme={theme}>
        <header className="tts-head">
          <div className="tts-brand">
            <span className="tts-logo">
              <Icon name="sparkle" />
            </span>
            <div>
              <h2>Text to Speech</h2>
              <p>Turn any text into natural speech and follow along word by word.</p>
            </div>
          </div>
          <div className="tts-head-side">
            <span className={`tts-badge ${selectedVoice && !selectedVoice.localService ? "is-online" : "is-local"}`}>
              <span className="tts-dot" />
              {voiceMode}
            </span>
            <button
              type="button"
              className="tts-icon-btn"
              onClick={() => setTheme((previous) => (previous === "dark" ? "light" : "dark"))}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              title="Toggle theme"
            >
              <Icon name={theme === "dark" ? "sun" : "moon"} />
            </button>
          </div>
        </header>

        <div className="tts-layout">
          <section className="tts-stage" aria-label="Text">
            {active ? (
              <>
                <div
                  className="tts-reader"
                  ref={readerRef}
                  onClick={handleReaderClick}
                  role="presentation"
                  aria-label="Reading view. Click to jump to a point in the text."
                >
                  <p style={{ fontSize: `${fontScale}rem` }}>
                    <span className="tts-read">{snapshot.slice(0, readStart)}</span>
                    <span className="tts-anchor" ref={anchorRef} />
                    {liveWord && <mark className="tts-word">{snapshot.slice(liveWord.start, wordEnd)}</mark>}
                    <span className="tts-now">{snapshot.slice(wordEnd, chunkEnd)}</span>
                    <span className="tts-next">{snapshot.slice(chunkEnd)}</span>
                  </p>
                </div>
                <p className="tts-hint">Click anywhere in the text to jump to that point.</p>
              </>
            ) : (
              <>
                <div className="tts-toolbar">
                  <button type="button" className="tts-chip" onClick={pasteFromClipboard}>
                    <Icon name="paste" />Paste
                  </button>
                  <button
                    type="button"
                    className="tts-chip"
                    onClick={() => {
                      setText(SAMPLE_TEXT);
                      setToast(null);
                    }}
                  >
                    <Icon name="sample" />Sample
                  </button>
                  <button type="button" className="tts-chip" onClick={copyText} disabled={!text}>
                    <Icon name="copy" />Copy
                  </button>
                  <button type="button" className="tts-chip" onClick={downloadText} disabled={!trimmed}>
                    <Icon name="download" />Download
                  </button>
                  <button
                    type="button"
                    className="tts-chip tts-chip-danger"
                    onClick={() => {
                      setText("");
                      setToast(null);
                    }}
                    disabled={!text}
                  >
                    <Icon name="clear" />Clear
                  </button>
                </div>
                <label className="tts-sr" htmlFor="tts-text">
                  Text to read
                </label>
                <textarea
                  id="tts-text"
                  className="tts-textarea"
                  value={text}
                  maxLength={MAX_CHARACTERS}
                  placeholder="Type or paste text here…"
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                      event.preventDefault();
                      speak();
                    }
                  }}
                />
              </>
            )}

            <div className="tts-meta">
              {active ? (
                <span>
                  <strong>{Math.round(progress)}%</strong> read · {formatDuration(remainingMinutes)} left
                </span>
              ) : (
                <span>
                  <strong>{words.toLocaleString()}</strong> {words === 1 ? "word" : "words"} ·{" "}
                  <strong>{text.length.toLocaleString()}</strong> / {MAX_CHARACTERS.toLocaleString()} characters
                  {words > 0 ? ` · ${formatDuration(totalMinutes)} to listen` : ""}
                </span>
              )}
              {!active && nearLimit && <span className="tts-warn">Approaching the character limit</span>}
            </div>

            <div
              className="tts-progress"
              role="progressbar"
              aria-label="Reading progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress)}
            >
              <span style={{ width: `${progress}%` }} />
            </div>

            <div className="tts-transport">
              <button
                type="button"
                className="tts-icon-btn"
                onClick={() => skip(-1)}
                disabled={!active || chunkIndex === 0}
                aria-label="Previous passage"
                title="Previous passage (←)"
              >
                <Icon name="prev" />
              </button>
              <button type="button" className="tts-primary" onClick={primaryAction} disabled={primaryDisabled}>
                <Icon name={primaryIcon} />
                <span>{primaryLabel}</span>
              </button>
              <button
                type="button"
                className="tts-icon-btn"
                onClick={() => skip(1)}
                disabled={!active || chunkIndex >= chunks.length - 1}
                aria-label="Next passage"
                title="Next passage (→)"
              >
                <Icon name="next" />
              </button>
              <button
                type="button"
                className="tts-icon-btn"
                onClick={restart}
                disabled={!active}
                aria-label="Restart from the beginning"
                title="Restart (Home)"
              >
                <Icon name="restart" />
              </button>
              <button
                type="button"
                className="tts-icon-btn tts-stop"
                onClick={stop}
                disabled={!active}
                aria-label="Stop"
                title="Stop (Esc)"
              >
                <Icon name="stop" />
              </button>
            </div>

            <p role="status" aria-live="polite" className="tts-status">
              {statusText}
            </p>
          </section>

          <aside className="tts-panel" aria-label="Voice settings">
            <div className="tts-group">
              <h3>Voice</h3>

              <div className="tts-field">
                <label htmlFor="tts-language">Language</label>
                <select
                  id="tts-language"
                  value={langFilter}
                  onChange={(event) => changeLanguage(event.target.value)}
                  disabled={!languages.length}
                >
                  <option value="all">All languages ({sortedVoices.length})</option>
                  {languages.map((language) => (
                    <option key={language.code} value={language.code}>
                      {language.label} ({language.code})
                    </option>
                  ))}
                </select>
              </div>

              {voices.length > 6 && (
                <div className="tts-field">
                  <label htmlFor="tts-search">Search voices</label>
                  <div className="tts-search">
                    <Icon name="search" />
                    <input
                      id="tts-search"
                      type="search"
                      value={query}
                      placeholder="Name or language code"
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </div>
                </div>
              )}

              <div className="tts-field">
                <label htmlFor="tts-voice">Voice</label>
                <div className="tts-voice-row">
                  <select
                    id="tts-voice"
                    value={selectedVoice ? voiceURI : ""}
                    onChange={(event) => setVoiceURI(event.target.value)}
                    disabled={!voiceOptions.length}
                  >
                    <option value="">Browser default</option>
                    {voiceOptions.map((voice) => (
                      <option key={`${voice.voiceURI}-${voice.lang}`} value={voice.voiceURI}>
                        {favorites.includes(voice.voiceURI) ? "★ " : ""}
                        {voice.name} ({normalizeLang(voice.lang)})
                        {voice.localService ? "" : " · online"}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className={`tts-icon-btn tts-star ${isFavorite ? "is-on" : ""}`}
                    onClick={toggleFavorite}
                    disabled={!selectedVoice}
                    aria-pressed={isFavorite}
                    aria-label="Save this voice to favourites"
                    title="Save voice to favourites"
                  >
                    <Icon name={isFavorite ? "star-filled" : "star"} />
                  </button>
                </div>
              </div>

              {supported && !voices.length && (
                <p className="tts-note">
                  Voices can take a moment to load. If none appear, your device may have no speech voices installed.
                </p>
              )}

              <button
                type="button"
                className="tts-chip tts-wide-chip"
                onClick={previewVoice}
                disabled={supported !== true}
              >
                <Icon name="volume" />Preview voice
              </button>
            </div>

            <div className="tts-group">
              <h3>Delivery</h3>
              <div className="tts-presets" role="group" aria-label="Delivery presets">
                {PRESETS.map((preset) => {
                  const on = rate === preset.rate && pitch === preset.pitch;
                  return (
                    <button
                      key={preset.name}
                      type="button"
                      className={`tts-chip ${on ? "is-on" : ""}`}
                      aria-pressed={on}
                      onClick={() => applyPreset(preset)}
                    >
                      {preset.name}
                    </button>
                  );
                })}
              </div>
              <Slider
                id="tts-rate"
                label="Speed"
                value={rate}
                min={0.5}
                max={2}
                step={0.1}
                display={`${rate.toFixed(1)}×`}
                onChange={setRate}
              />
              <Slider
                id="tts-pitch"
                label="Pitch"
                value={pitch}
                min={0}
                max={2}
                step={0.1}
                display={pitch.toFixed(1)}
                onChange={setPitch}
              />
              <Slider
                id="tts-volume"
                label="Volume"
                value={volume}
                min={0}
                max={1}
                step={0.05}
                display={`${Math.round(volume * 100)}%`}
                onChange={setVolume}
              />
              {active && <p className="tts-note">Speed, pitch and volume apply from the next passage.</p>}
            </div>

            <div className="tts-group">
              <h3>Reading</h3>
              <label className="tts-switch">
                <input
                  type="checkbox"
                  checked={autoScroll}
                  onChange={(event) => setAutoScroll(event.target.checked)}
                />
                <span className="tts-switch-track">
                  <span className="tts-switch-thumb" />
                </span>
                <span className="tts-switch-label">Auto-scroll to the spoken word</span>
              </label>
              <Slider
                id="tts-font"
                label="Text size"
                value={fontScale}
                min={0.85}
                max={1.5}
                step={0.05}
                display={`${Math.round(fontScale * 100)}%`}
                onChange={setFontScale}
              />
            </div>

            <div className="tts-group">
              <h3>Privacy & shortcuts</h3>
              <p className="tts-note">{voiceNote}</p>
              <p className="tts-note">
                This tool plays audio live and cannot export an audio file. Quality varies by browser, operating system
                and installed voices.
              </p>
              <ul className="tts-keys">
                <li>
                  <kbd>Space</kbd> play / pause
                </li>
                <li>
                  <kbd>←</kbd> <kbd>→</kbd> previous / next passage
                </li>
                <li>
                  <kbd>Home</kbd> restart
                </li>
                <li>
                  <kbd>Esc</kbd> stop
                </li>
                <li>
                  <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Enter</kbd> read aloud
                </li>
              </ul>
            </div>
          </aside>
        </div>

        {toast && (
          <div className={`tts-toast is-${toast.tone}`} role="status">
            {toast.text}
          </div>
        )}

        <style jsx global>{`
          .tts {
            --brand: #ff5a1f;
            --brand-2: #e64a14;
            --accent: #ff5a1f;
            --accent-2: #e64a14;
            --accent-ink: #ffffff;
            position: relative;
            display: grid;
            gap: 20px;
            padding: 24px;
            color: var(--ink);
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 22px;
            font-family: inherit;
            line-height: 1.55;
            overflow: hidden;
          }
          .tts[data-theme="dark"] {
            --bg: #0d1015;
            --bg-soft: #11151c;
            --panel: #151a22;
            --raised: #1c222c;
            --line: #262d39;
            --ink: #eef1f6;
            --muted: #97a2b4;
            --danger: #ff7a6b;
            --ok: #35d399;
            --glow: rgba(255, 90, 31, 0.22);
          }
          .tts[data-theme="light"] {
            --bg: #f6f7f9;
            --bg-soft: #ffffff;
            --panel: #ffffff;
            --raised: #f1f3f7;
            --line: #e3e7ee;
            --ink: #131722;
            --muted: #5d6778;
            --danger: #c8311c;
            --ok: #0f9d68;
            --glow: rgba(255, 90, 31, 0.16);
          }
          .tts::before {
            content: "";
            position: absolute;
            inset: 0;
            border-radius: inherit;
            background:
              radial-gradient(120% 80% at 0% 0%, var(--glow), transparent 55%),
              radial-gradient(90% 70% at 100% 0%, rgba(230, 74, 20, 0.14), transparent 60%);
            pointer-events: none;
          }
          .tts > * {
            position: relative;
            z-index: 1;
          }
          .tts *,
          .tts *::before,
          .tts *::after {
            box-sizing: border-box;
          }

          .tts-head {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 16px;
            flex-wrap: wrap;
          }
          .tts-brand {
            display: flex;
            align-items: center;
            gap: 14px;
          }
          .tts-logo {
            display: grid;
            place-items: center;
            width: 44px;
            height: 44px;
            flex: none;
            color: #fff;
            background: linear-gradient(135deg, var(--accent), var(--accent-2));
            border-radius: 14px;
            box-shadow: 0 12px 26px -12px var(--accent), inset 0 1px 0 rgba(255, 255, 255, 0.28);
          }
          .tts-head h2 {
            margin: 0 0 2px;
            font-size: 1.45rem;
            line-height: 1.2;
            letter-spacing: -0.015em;
            color: var(--ink);
          }
          .tts-head p {
            margin: 0;
            max-width: 62ch;
            color: var(--muted);
            font-size: 0.92rem;
          }
          .tts-head-side {
            display: flex;
            align-items: center;
            gap: 10px;
          }
          .tts-badge {
            display: inline-flex;
            align-items: center;
            gap: 7px;
            padding: 7px 13px;
            border: 1px solid var(--line);
            border-radius: 999px;
            background: var(--panel);
            color: var(--muted);
            font-size: 0.8rem;
            font-weight: 500;
            white-space: nowrap;
          }
          .tts-dot {
            width: 7px;
            height: 7px;
            border-radius: 50%;
            background: var(--ok);
            box-shadow: 0 0 0 3px rgba(53, 211, 153, 0.18);
          }
          .tts-badge.is-online {
            border-color: color-mix(in srgb, var(--accent) 55%, var(--line));
            color: var(--accent);
          }
          .tts-badge.is-online .tts-dot {
            background: var(--accent);
            box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.2);
          }

          .tts-layout {
            display: grid;
            grid-template-columns: minmax(0, 1.55fr) minmax(300px, 1fr);
            gap: 18px;
            align-items: start;
          }
          .tts-stage,
          .tts-panel {
            display: grid;
            gap: 14px;
            padding: 18px;
            background: var(--panel);
            border: 1px solid var(--line);
            border-radius: 18px;
            box-shadow: 0 22px 50px -40px rgba(0, 0, 0, 0.9);
          }
          .tts-sr {
            position: absolute;
            width: 1px;
            height: 1px;
            overflow: hidden;
            clip: rect(0 0 0 0);
            white-space: nowrap;
          }

          .tts-toolbar,
          .tts-presets {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
          }
          .tts-textarea,
          .tts-reader {
            width: 100%;
            min-height: 290px;
            max-height: 440px;
            padding: 16px;
            color: var(--ink);
            background: var(--bg-soft);
            border: 1px solid var(--line);
            border-radius: 14px;
            font: inherit;
            font-size: 1.05rem;
            line-height: 1.75;
          }
          .tts-textarea {
            display: block;
            resize: vertical;
            transition: border-color 0.18s ease, box-shadow 0.18s ease;
          }
          .tts-textarea:focus {
            border-color: color-mix(in srgb, var(--accent) 60%, var(--line));
            box-shadow: 0 0 0 4px rgba(255, 90, 31, 0.12);
          }
          .tts-textarea::placeholder {
            color: var(--muted);
          }
          .tts-reader {
            position: relative;
            overflow-y: auto;
            cursor: pointer;
            scroll-behavior: smooth;
          }
          .tts-reader p {
            margin: 0;
            white-space: pre-wrap;
            overflow-wrap: anywhere;
          }
          .tts-read {
            color: var(--muted);
          }
          .tts-now {
            color: var(--ink);
          }
          .tts-next {
            color: var(--muted);
            opacity: 0.78;
          }
          .tts-word {
            padding: 1px 3px;
            margin: 0 -3px;
            color: #fff;
            background: linear-gradient(135deg, var(--accent), var(--accent-2));
            border-radius: 6px;
            box-shadow: 0 6px 18px -8px var(--accent);
          }
          .tts-anchor {
            display: inline-block;
            width: 0;
            height: 1em;
          }
          .tts-hint {
            margin: -4px 0 0;
            color: var(--muted);
            font-size: 0.8rem;
          }

          .tts-meta {
            display: flex;
            flex-wrap: wrap;
            gap: 10px;
            justify-content: space-between;
            color: var(--muted);
            font-size: 0.85rem;
            font-variant-numeric: tabular-nums;
          }
          .tts-meta strong {
            color: var(--ink);
            font-weight: 650;
          }
          .tts-warn {
            color: var(--accent);
            font-weight: 600;
          }

          .tts-progress {
            height: 6px;
            overflow: hidden;
            background: var(--raised);
            border-radius: 999px;
          }
          .tts-progress span {
            display: block;
            height: 100%;
            background: linear-gradient(90deg, var(--accent), var(--accent-2));
            border-radius: inherit;
            transition: width 0.25s linear;
          }

          .tts-transport {
            display: flex;
            align-items: center;
            gap: 10px;
            flex-wrap: wrap;
          }
          .tts button {
            font: inherit;
            cursor: pointer;
          }
          .tts button:disabled,
          .tts select:disabled {
            opacity: 0.4;
            cursor: not-allowed;
          }
          .tts-primary {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 9px;
            min-width: 164px;
            height: 50px;
            padding: 0 24px;
            color: var(--accent-ink);
            background: linear-gradient(135deg, var(--accent), var(--accent-2));
            border: 0;
            border-radius: 999px;
            font-weight: 650;
            letter-spacing: 0.01em;
            box-shadow: 0 14px 28px -14px var(--accent), inset 0 1px 0 rgba(255, 255, 255, 0.26);
            transition: transform 0.15s ease, box-shadow 0.2s ease, filter 0.2s ease;
          }
          .tts-primary:not(:disabled):hover {
            transform: translateY(-1px);
            filter: saturate(1.06);
            box-shadow: 0 20px 36px -16px var(--accent), inset 0 1px 0 rgba(255, 255, 255, 0.3);
          }
          .tts-primary:not(:disabled):active {
            transform: translateY(0) scale(0.99);
          }
          .tts-icon-btn {
            display: inline-grid;
            place-items: center;
            width: 46px;
            height: 46px;
            flex: none;
            color: var(--ink);
            background: var(--raised);
            border: 1px solid var(--line);
            border-radius: 50%;
            transition: border-color 0.16s ease, color 0.16s ease, background 0.16s ease, transform 0.15s ease;
          }
          .tts-icon-btn:not(:disabled):hover {
            border-color: color-mix(in srgb, var(--accent) 60%, var(--line));
            color: var(--accent);
            transform: translateY(-1px);
          }
          .tts-stop:not(:disabled):hover {
            color: var(--danger);
            border-color: var(--danger);
          }
          .tts-star.is-on {
            color: var(--accent);
            border-color: var(--accent);
            background: color-mix(in srgb, var(--accent) 14%, var(--raised));
          }

          .tts-chip {
            display: inline-flex;
            align-items: center;
            gap: 7px;
            min-height: 38px;
            padding: 0 14px;
            color: var(--ink);
            background: var(--raised);
            border: 1px solid var(--line);
            border-radius: 999px;
            font-size: 0.86rem;
            font-weight: 500;
            transition: border-color 0.16s ease, color 0.16s ease, background 0.16s ease;
          }
          .tts-chip:not(:disabled):hover {
            border-color: color-mix(in srgb, var(--accent) 55%, var(--line));
            color: var(--accent);
          }
          .tts-chip.is-on {
            color: var(--accent);
            border-color: var(--accent);
            background: color-mix(in srgb, var(--accent) 12%, var(--raised));
          }
          .tts-chip-danger:not(:disabled):hover {
            color: var(--danger);
            border-color: var(--danger);
          }
          .tts-wide-chip {
            justify-content: center;
            width: 100%;
          }

          .tts-status {
            margin: 0;
            color: var(--muted);
            font-size: 0.86rem;
          }

          .tts-group {
            display: grid;
            gap: 12px;
            padding-bottom: 16px;
            border-bottom: 1px solid var(--line);
          }
          .tts-group:last-child {
            padding-bottom: 0;
            border-bottom: 0;
          }
          .tts-group h3 {
            margin: 0;
            font-size: 0.95rem;
            letter-spacing: 0.01em;
            color: var(--ink);
          }
          .tts-field {
            display: grid;
            gap: 6px;
          }
          .tts-field label,
          .tts-slider-head label {
            color: var(--muted);
            font-size: 0.82rem;
            font-weight: 500;
          }
          .tts select {
            width: 100%;
            height: 44px;
            padding: 0 11px;
            color: var(--ink);
            background: var(--bg-soft);
            border: 1px solid var(--line);
            border-radius: 11px;
            font: inherit;
            font-size: 0.9rem;
          }
          .tts-voice-row {
            display: flex;
            gap: 8px;
          }
          .tts-voice-row select {
            flex: 1;
            min-width: 0;
          }
          .tts-voice-row .tts-icon-btn {
            width: 44px;
            height: 44px;
            border-radius: 11px;
          }
          .tts-search {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 0 11px;
            color: var(--muted);
            background: var(--bg-soft);
            border: 1px solid var(--line);
            border-radius: 11px;
          }
          .tts-search input {
            flex: 1;
            min-width: 0;
            height: 42px;
            color: var(--ink);
            background: transparent;
            border: 0;
            outline: none;
            font: inherit;
            font-size: 0.9rem;
          }
          .tts-search input::placeholder {
            color: var(--muted);
          }

          .tts-note {
            margin: 0;
            color: var(--muted);
            font-size: 0.82rem;
            line-height: 1.55;
          }
          .tts-keys {
            margin: 0;
            padding: 0;
            list-style: none;
            display: grid;
            gap: 7px;
            color: var(--muted);
            font-size: 0.82rem;
          }
          .tts-keys li {
            display: flex;
            align-items: center;
            gap: 6px;
            flex-wrap: wrap;
          }
          .tts-keys kbd {
            display: inline-block;
            min-width: 22px;
            padding: 2px 6px;
            color: var(--ink);
            background: var(--raised);
            border: 1px solid var(--line);
            border-bottom-width: 2px;
            border-radius: 6px;
            font-family: inherit;
            font-size: 0.76rem;
            text-align: center;
          }

          .tts-slider {
            display: grid;
            gap: 6px;
          }
          .tts-slider-head {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            gap: 8px;
          }
          .tts-slider-head output {
            color: var(--ink);
            font-variant-numeric: tabular-nums;
            font-weight: 650;
            font-size: 0.85rem;
          }
          .tts-slider input[type="range"] {
            width: 100%;
            height: 22px;
            margin: 0;
            background: transparent;
            -webkit-appearance: none;
            appearance: none;
            cursor: pointer;
          }
          .tts-slider input[type="range"]::-webkit-slider-runnable-track {
            height: 6px;
            border-radius: 999px;
            background: linear-gradient(90deg, var(--accent) var(--fill), var(--raised) var(--fill));
          }
          .tts-slider input[type="range"]::-moz-range-track {
            height: 6px;
            border-radius: 999px;
            background: var(--raised);
          }
          .tts-slider input[type="range"]::-moz-range-progress {
            height: 6px;
            border-radius: 999px;
            background: linear-gradient(90deg, var(--accent), var(--accent-2));
          }
          .tts-slider input[type="range"]::-webkit-slider-thumb {
            -webkit-appearance: none;
            width: 18px;
            height: 18px;
            margin-top: -6px;
            background: #fff;
            border: 3px solid var(--accent);
            border-radius: 50%;
            box-shadow: 0 3px 10px -2px rgba(0, 0, 0, 0.45);
          }
          .tts-slider input[type="range"]::-moz-range-thumb {
            width: 14px;
            height: 14px;
            background: #fff;
            border: 3px solid var(--accent);
            border-radius: 50%;
          }

          .tts-switch {
            display: flex;
            align-items: center;
            gap: 10px;
            cursor: pointer;
            font-size: 0.86rem;
            color: var(--muted);
          }
          .tts-switch input {
            position: absolute;
            opacity: 0;
            width: 0;
            height: 0;
          }
          .tts-switch-track {
            position: relative;
            width: 42px;
            height: 24px;
            flex: none;
            background: var(--raised);
            border: 1px solid var(--line);
            border-radius: 999px;
            transition: background 0.2s ease, border-color 0.2s ease;
          }
          .tts-switch-thumb {
            position: absolute;
            top: 3px;
            left: 3px;
            width: 16px;
            height: 16px;
            background: var(--muted);
            border-radius: 50%;
            transition: transform 0.2s ease, background 0.2s ease;
          }
          .tts-switch input:checked + .tts-switch-track {
            background: linear-gradient(135deg, var(--accent), var(--accent-2));
            border-color: transparent;
          }
          .tts-switch input:checked + .tts-switch-track .tts-switch-thumb {
            transform: translateX(18px);
            background: #fff;
          }
          .tts-switch input:focus-visible + .tts-switch-track {
            outline: 2px solid var(--accent);
            outline-offset: 2px;
          }
          .tts-switch-label {
            line-height: 1.35;
          }

          .tts button:focus-visible,
          .tts select:focus-visible,
          .tts-textarea:focus-visible,
          .tts-search input:focus-visible,
          .tts-slider input:focus-visible {
            outline: 2px solid var(--accent);
            outline-offset: 2px;
          }

          .tts-toast {
            position: absolute;
            left: 50%;
            bottom: 18px;
            z-index: 20;
            max-width: min(440px, calc(100% - 32px));
            padding: 11px 16px;
            color: var(--ink);
            background: var(--panel);
            border: 1px solid var(--line);
            border-radius: 13px;
            font-size: 0.85rem;
            box-shadow: 0 26px 50px -24px rgba(0, 0, 0, 0.8);
            transform: translateX(-50%);
            animation: tts-rise 0.24s ease;
          }
          .tts-toast.is-error {
            color: var(--danger);
            border-color: var(--danger);
          }
          .tts-toast.is-success {
            color: var(--ok);
            border-color: var(--ok);
          }
          @keyframes tts-rise {
            from {
              opacity: 0;
              transform: translate(-50%, 10px);
            }
            to {
              opacity: 1;
              transform: translate(-50%, 0);
            }
          }

          @media (max-width: 900px) {
            .tts {
              padding: 16px;
              border-radius: 18px;
            }
            .tts-layout {
              grid-template-columns: 1fr;
            }
            .tts-textarea,
            .tts-reader {
              min-height: 230px;
              max-height: 340px;
            }
            .tts-primary {
              flex: 1;
              min-width: 0;
            }
          }
          @media (prefers-reduced-motion: reduce) {
            .tts-progress span,
            .tts-toast {
              transition: none;
              animation: none;
            }
            .tts-reader {
              scroll-behavior: auto;
            }
          }
        `}</style>
      </div>
    </ToolShell>
  );
}