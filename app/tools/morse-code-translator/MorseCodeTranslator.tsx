"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import ToolShell from "../ToolShell";

/* ────────────────────────────── Data ────────────────────────────── */

const MORSE: Record<string, string> = {
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....",
  I: "..", J: ".---", K: "-.-", L: ".-..", M: "--", N: "-.", O: "---", P: ".--.",
  Q: "--.-", R: ".-.", S: "...", T: "-", U: "..-", V: "...-", W: ".--", X: "-..-",
  Y: "-.--", Z: "--..",
  "0": "-----", "1": ".----", "2": "..---", "3": "...--", "4": "....-",
  "5": ".....", "6": "-....", "7": "--...", "8": "---..", "9": "----.",
  ".": ".-.-.-", ",": "--..--", "?": "..--..", "'": ".----.", "!": "-.-.--",
  "/": "-..-.", "(": "-.--.", ")": "-.--.-", "&": ".-...", ":": "---...",
  ";": "-.-.-.", "=": "-...-", "+": ".-.-.", "-": "-....-", "_": "..--.-",
  '"': ".-..-.", "$": "...-..-", "@": ".--.-.",
  // International characters (proper Morse, not just transliteration)
  "Ä": ".-.-", "Ö": "---.", "Ü": "..--", "ß": "...--..",
  "Ñ": "--.--", "CH": "----", "É": "..-..", "À": ".--.-",
  "Ç": "-.-..", "È": ".-..-",
};

const REVERSE_MORSE: Record<string, string> = Object.fromEntries(
  Object.entries(MORSE).map(([character, code]) => [code, character]),
);

/** Characters that have no Morse code of their own but a common plain equivalent. */
const SUBSTITUTIONS: Record<string, string> = {
  "Æ": "AE", "æ": "AE", "Œ": "OE", "œ": "OE", "Ø": "O", "ø": "O", "Ł": "L", "ł": "L",
  "Đ": "D", "đ": "D", "Þ": "TH", "þ": "TH", "“": "\"", "”": "\"", "„": "\"", "«": "\"", "»": "\"",
  "‘": "'", "’": "'", "‚": "'", "–": "-", "—": "-", "−": "-", "…": "...", "×": "X",
};

const INTERNATIONAL_KEYS = ["Ä", "Ö", "Ü", "ß", "Ñ", "CH", "É", "À", "Ç", "È"];

const REFERENCE_GROUPS = {
  letters: Object.keys(MORSE).filter((key) => /^[A-Z]$/.test(key)),
  numbers: Object.keys(MORSE).filter((key) => /^[0-9]$/.test(key)).sort(),
  punctuation: Object.keys(MORSE).filter(
    (key) => !/^[A-Z0-9]$/.test(key) && !INTERNATIONAL_KEYS.includes(key),
  ),
  international: INTERNATIONAL_KEYS,
};

const PROSIGNS = [
  { name: "AR", meaning: "End of message", code: ".-.-." },
  { name: "SK", meaning: "End of contact", code: "...-.-" },
  { name: "BT", meaning: "New paragraph", code: "-...-" },
  { name: "KN", meaning: "Invitation to transmit", code: "-.--." },
  { name: "VE", meaning: "Understood", code: "...-." },
  { name: "HH", meaning: "Error / correction", code: "........" },
  { name: "AS", meaning: "Wait", code: ".-..." },
  { name: "SOS", meaning: "Distress call", code: "...---..." },
];

const MAX_INPUT = 20000;
const MAX_FILE_BYTES = 1_000_000;
const PLAY_LIMIT_SECONDS = 600;
const WAV_LIMIT_SECONDS = 300;
const VIBRATE_LIMIT_SECONDS = 60;
const SAMPLE_RATE = 22050;
const CHIP_RENDER_LIMIT = 600;
const STORAGE_KEY = "morse-translator:settings:v2";
const HISTORY_KEY = "morse-translator:history:v1";
const DARK_KEY = "morse-translator:dark:v1";
const HISTORY_LIMIT = 8;

/* ────────────────────────────── Types ────────────────────────────── */

type Mode = "encode" | "decode";
type Wave = "sine" | "triangle" | "square";
type CharItem = { kind: "char"; label: string; code: string };
type Item = CharItem | { kind: "space" } | { kind: "bad"; label: string; code: string };
type Settings = { wpm: number; farnsworth: number; frequency: number; volume: number; wave: Wave; tapWpm: number };
type Timing = { dot: number; letterGap: number; wordGap: number };
type Tone = { start: number; duration: number };
type Span = { index: number; start: number; end: number };
type Schedule = { tones: Tone[]; spans: Span[]; total: number };
type Notice = { type: "ok" | "error" | "info"; text: string } | null;
type ReferenceTab = keyof typeof REFERENCE_GROUPS;
type HistoryEntry = { id: string; input: string; mode: Mode; at: number };

const DEFAULTS: Settings = { wpm: 18, farnsworth: 18, frequency: 650, volume: 60, wave: "sine", tapWpm: 12 };

const PRESETS = [
  { id: "learner", label: "Learner", hint: "18 / 8 WPM", wpm: 18, farnsworth: 8 },
  { id: "slow", label: "Slow", hint: "10 WPM", wpm: 10, farnsworth: 10 },
  { id: "standard", label: "Standard", hint: "18 WPM", wpm: 18, farnsworth: 18 },
  { id: "fast", label: "Fast", hint: "28 WPM", wpm: 28, farnsworth: 28 },
] as const;

/* ────────────────────────────── Translation ────────────────────────────── */

function normalizeMorseInput(input: string) {
  return input.replace(/\r\n?/g, "\n").replace(/[·•∙⋅]/g, ".").replace(/[−–—_]/g, "-");
}

function looksLikeMorse(input: string) {
  const text = input.trim();
  return text.length > 0 && /[.\-·•∙⋅−–—_]/.test(text) && /^[\s.\-·•∙⋅−–—_/|]+$/.test(text);
}

function translate(input: string, mode: Mode) {
  const items: Item[] = [];
  const issues = new Set<string>();

  if (mode === "encode") {
    for (const original of Array.from(input.normalize("NFC"))) {
      if (/\s/u.test(original)) {
        if (items.length && items[items.length - 1].kind !== "space") items.push({ kind: "space" });
        continue;
      }

      const upper = original.toUpperCase();

      // 1. Direct lookup — extended MORSE includes international characters
      const directKey = [original, upper, original.toLowerCase()].find((key) => MORSE[key]);
      if (directKey) {
        items.push({ kind: "char", label: directKey, code: MORSE[directKey] });
        continue;
      }

      // 2. Substitution — e.g. Æ → AE
      const subKey = SUBSTITUTIONS[original] ?? SUBSTITUTIONS[upper];
      if (subKey) {
        for (const character of Array.from(subKey)) {
          const code = MORSE[character];
          if (code) items.push({ kind: "char", label: character, code });
          else {
            items.push({ kind: "bad", label: character, code: `?(${character})` });
            issues.add(character);
          }
        }
        continue;
      }

      // 3. NFD fallback — drop diacritics (É → E)
      const decomposed = Array.from(original.normalize("NFD")).filter((char) => !/\p{M}/u.test(char));
      let handled = false;
      for (const base of decomposed) {
        const baseUpper = base.toUpperCase();
        const code = MORSE[baseUpper];
        if (code) {
          items.push({ kind: "char", label: baseUpper, code });
          handled = true;
          continue;
        }
        const sub = SUBSTITUTIONS[base] ?? SUBSTITUTIONS[baseUpper];
        if (sub) {
          for (const character of Array.from(sub)) {
            const c = MORSE[character];
            if (c) items.push({ kind: "char", label: character, code: c });
            else {
              items.push({ kind: "bad", label: character, code: `?(${character})` });
              issues.add(character);
            }
          }
          handled = true;
        }
      }
      if (!handled) {
        items.push({ kind: "bad", label: original, code: `?(${original})` });
        issues.add(original);
      }
    }
    while (items.length && items[items.length - 1].kind === "space") items.pop();
    const value = items.map((item) => (item.kind === "space" ? "/" : item.code)).join(" ");
    return { items, value, issues: Array.from(issues) };
  }

  const normalized = normalizeMorseInput(input).trim();
  if (!normalized) return { items, value: "", issues: [] as string[] };
  const words = normalized.split(/\s*[/|]\s*|\n+|\s{2,}/u);
  for (const word of words) {
    const codes = word.trim().split(/\s+/u).filter(Boolean);
    if (!codes.length) continue;
    if (items.length) items.push({ kind: "space" });
    for (const code of codes) {
      const letter = REVERSE_MORSE[code];
      if (letter) items.push({ kind: "char", label: letter, code });
      else {
        items.push({ kind: "bad", label: "?", code });
        issues.add(code);
      }
    }
  }
  const value = items
    .map((item) => (item.kind === "space" ? " " : item.kind === "char" ? item.label : `?(${item.code})`))
    .join("");
  return { items, value, issues: Array.from(issues) };
}

/* ────────────────────────────── Timing & audio ────────────────────────────── */

function getTiming(wpm: number, effective: number): Timing {
  const dot = 1.2 / wpm;
  const eff = Math.min(effective, wpm);
  if (eff >= wpm) return { dot, letterGap: dot * 3, wordGap: dot * 7 };
  const delay = (60 * wpm - 37.2 * eff) / (eff * wpm);
  return { dot, letterGap: (3 * delay) / 19, wordGap: (7 * delay) / 19 };
}

function buildSchedule(items: Item[], timing: Timing): Schedule {
  const tones: Tone[] = [];
  const spans: Span[] = [];
  let at = 0;
  let started = false;
  let pendingWord = false;
  items.forEach((item, index) => {
    if (item.kind === "space") {
      pendingWord = true;
      return;
    }
    if (item.kind !== "char") return;
    if (started) at += pendingWord ? timing.wordGap : timing.letterGap;
    pendingWord = false;
    started = true;
    const start = at;
    Array.from(item.code).forEach((mark, position) => {
      if (position) at += timing.dot;
      const duration = mark === "-" ? timing.dot * 3 : timing.dot;
      tones.push({ start: at, duration });
      at += duration;
    });
    spans.push({ index, start, end: at });
  });
  return { tones, spans, total: at };
}

function peakGain(settings: Settings) {
  const waveScale = settings.wave === "square" ? 0.35 : settings.wave === "triangle" ? 0.85 : 1;
  return Math.pow(settings.volume / 100, 2) * 0.5 * waveScale;
}

function getAudioContextConstructor(): typeof AudioContext | undefined {
  if (typeof window === "undefined") return undefined;
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}

function encodeWav(samples: Float32Array, sampleRate: number) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const writeString = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
    offset += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

function renderWav(schedule: Schedule, settings: Settings, timing: Timing) {
  const lead = 0.1;
  const tail = 0.25;
  const samples = new Float32Array(Math.ceil((schedule.total + lead + tail) * SAMPLE_RATE));
  const peak = Math.min(0.9, peakGain(settings) * 1.6);
  const ramp = Math.max(0.003, Math.min(0.006, timing.dot / 4));
  const omega = 2 * Math.PI * settings.frequency;
  const shape = (phase: number) => {
    const sine = Math.sin(phase);
    if (settings.wave === "square") return sine >= 0 ? 1 : -1;
    if (settings.wave === "triangle") return (2 / Math.PI) * Math.asin(sine);
    return sine;
  };
  for (const tone of schedule.tones) {
    const first = Math.floor((lead + tone.start) * SAMPLE_RATE);
    const count = Math.floor(tone.duration * SAMPLE_RATE);
    for (let k = 0; k < count && first + k < samples.length; k += 1) {
      const t = k / SAMPLE_RATE;
      const envelope = Math.min(1, t / ramp, (tone.duration - t) / ramp);
      samples[first + k] = shape((omega * (first + k)) / SAMPLE_RATE) * envelope * peak;
    }
  }
  return encodeWav(samples, SAMPLE_RATE);
}

/* ────────────────────────────── Helpers ────────────────────────────── */

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function writeClipboard(text: string) {
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  if (!ok) throw new Error("Clipboard access is blocked in this browser.");
}

function formatDuration(seconds: number) {
  if (!seconds) return "0 s";
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes}:${String(rest).padStart(2, "0")} min`;
}

function formatRelativeTime(timestamp: number) {
  const diff = Date.now() - timestamp;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

function sanitizeSettings(raw: unknown): Settings {
  const source = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof Settings, unknown>>;
  const num = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
  const wpm = num(source.wpm, 5, 40, DEFAULTS.wpm);
  const wave = source.wave === "sine" || source.wave === "triangle" || source.wave === "square" ? source.wave : DEFAULTS.wave;
  return {
    wpm,
    farnsworth: num(source.farnsworth, 5, wpm, Math.min(DEFAULTS.farnsworth, wpm)),
    frequency: num(source.frequency, 300, 1200, DEFAULTS.frequency),
    volume: num(source.volume, 0, 100, DEFAULTS.volume),
    wave,
    tapWpm: num(source.tapWpm, 5, 25, DEFAULTS.tapWpm),
  };
}

/* ────────────────────────────── Icons ────────────────────────────── */

const ICONS = {
  play: "M7 5l12 7-12 7z",
  stop: "M7 7h10v10H7z",
  copy: "M9 9h10v10H9z M5 15V5h10",
  download: "M12 4v11 M7 10l5 5 5-5 M5 20h14",
  swap: "M7 7h13 M16 3l4 4-4 4 M17 17H4 M8 13l-4 4 4 4",
  share: "M12 3v12 M7 8l5-5 5 5 M5 14v6h14v-6",
  upload: "M12 20V9 M7 14l5-5 5 5 M5 4h14",
  trash: "M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13",
  paste: "M9 3h6v4H9z M7 5H5v16h14V5h-2",
  wave: "M3 12h3l2-6 4 12 3-9 2 3h4",
  vibrate: "M8 4h8v16H8z M4 8v8 M20 8v8",
  search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20 20l-4-4",
  undo: "M9 14L4 9l5-5 M4 9h11a5 5 0 0 1 0 10h-3",
  speak: "M11 5 6 9H3v6h3l5 4V5z M15.5 8.5a5 5 0 0 1 0 7 M18.5 5.5a9 9 0 0 1 0 13",
  history: "M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5 M12 8v5l3 2",
  sun: "M12 4v2 M12 18v2 M4 12h2 M18 12h2 M6 6l1.5 1.5 M16.5 16.5 18 18 M6 18l1.5-1.5 M16.5 7.5 18 6 M9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0",
  moon: "M21 12.5A8.5 8.5 0 1 1 11.5 3a7 7 0 0 0 9.5 9.5z",
  signal: "M4 18h3v-4H4zM10 18h3V9h-3zM16 18h3V5h-3z",
} as const;

function Icon({ name }: { name: keyof typeof ICONS }) {
  const filled = name === "play" || name === "stop";
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill={filled ? "currentColor" : "none"}
      stroke="currentColor" strokeWidth={filled ? 1.5 : 2} strokeLinecap="round" strokeLinejoin="round">
      <path d={ICONS[name]} />
    </svg>
  );
}

/* ────────────────────────────── Component ────────────────────────────── */

export default function MorseCodeTranslator() {
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<Mode>("encode");
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [playing, setPlaying] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [lampOn, setLampOn] = useState(false);
  const [progress, setProgress] = useState(0);
  const [tapPattern, setTapPattern] = useState("");
  const [keyPressed, setKeyPressed] = useState(false);
  const [referenceTab, setReferenceTab] = useState<ReferenceTab>("letters");
  const [referenceQuery, setReferenceQuery] = useState("");
  const [canShare, setCanShare] = useState(false);
  const [canVibrate, setCanVibrate] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const ctxRef = useRef<AudioContext | null>(null);
  const oscRef = useRef<OscillatorNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const announceRef = useRef(true);
  const sideCtxRef = useRef<AudioContext | null>(null);
  const sideNodeRef = useRef<{ osc: OscillatorNode; gain: GainNode } | null>(null);
  const pressStartRef = useRef<number | null>(null);
  const tapBufferRef = useRef("");
  const letterTimerRef = useRef<number | null>(null);
  const wordTimerRef = useRef<number | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const shortcutRef = useRef<(event: KeyboardEvent) => void>(() => undefined);

  const translation = useMemo(() => translate(input, mode), [input, mode]);
  const output = translation.value;
  const timing = useMemo(() => getTiming(settings.wpm, settings.farnsworth), [settings.wpm, settings.farnsworth]);
  const schedule = useMemo(() => buildSchedule(translation.items, timing), [translation.items, timing]);

  const stats = useMemo(() => {
    let dits = 0;
    let dahs = 0;
    let characters = 0;
    let words = 0;
    let inWord = false;
    for (const item of translation.items) {
      if (item.kind === "space") {
        inWord = false;
        continue;
      }
      if (!inWord) {
        words += 1;
        inWord = true;
      }
      if (item.kind === "char") {
        characters += 1;
        for (const mark of item.code) {
          if (mark === "-") dahs += 1;
          else dits += 1;
        }
      }
    }
    return { dits, dahs, characters, words };
  }, [translation.items]);

  /* ── Settings persistence & capability detection ── */
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored) setSettings(sanitizeSettings(JSON.parse(stored)));
      const storedHistory = window.localStorage.getItem(HISTORY_KEY);
      if (storedHistory) {
        const parsed: unknown = JSON.parse(storedHistory);
        if (Array.isArray(parsed)) {
          setHistory(
            parsed
              .filter((entry): entry is HistoryEntry =>
                Boolean(entry) && typeof entry === "object" &&
                typeof (entry as HistoryEntry).input === "string" &&
                ((entry as HistoryEntry).mode === "encode" || (entry as HistoryEntry).mode === "decode"),
              )
              .slice(0, HISTORY_LIMIT),
          );
        }
      }
      const storedDark = window.localStorage.getItem(DARK_KEY);
      if (storedDark === "1") setDarkMode(true);
      else if (storedDark === "0") setDarkMode(false);
      else if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) setDarkMode(true);
    } catch {
      /* Storage unavailable: keep defaults. */
    }
    setSettingsLoaded(true);
    setCanShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
    setCanVibrate(typeof navigator !== "undefined" && typeof navigator.vibrate === "function");
    setCanSpeak(typeof window !== "undefined" && "speechSynthesis" in window);
  }, []);

  useEffect(() => {
    if (!settingsLoaded) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* Storage unavailable. */
    }
  }, [settings, settingsLoaded]);

  useEffect(() => {
    try {
      window.localStorage.setItem(DARK_KEY, darkMode ? "1" : "0");
    } catch {
      /* Storage unavailable. */
    }
  }, [darkMode]);

  /* ── Save history when input is stable ── */
  useEffect(() => {
    if (input.trim().length < 3) return;
    const timer = window.setTimeout(() => {
      setHistory((previous) => {
        const filtered = previous.filter((entry) => entry.input !== input || entry.mode !== mode);
        const next = [
          { id: String(Date.now()), input: input.slice(0, 200), mode, at: Date.now() },
          ...filtered,
        ].slice(0, HISTORY_LIMIT);
        try {
          window.localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
        } catch {
          /* Storage unavailable. */
        }
        return next;
      });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [input, mode]);

  /* ── Waveform canvas rendering ── */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = darkMode ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.045)";
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
      ctx.stroke();
    }

    if (!schedule.tones.length) {
      ctx.fillStyle = darkMode ? "rgba(255,255,255,0.32)" : "rgba(31,26,23,0.32)";
      ctx.font = "14px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("Type to preview the transmission timeline", w / 2, h / 2);
      return;
    }

    const pad = 10;
    const scale = (w - pad * 2) / Math.max(schedule.total, 0.1);
    const centerY = h / 2;
    const barHeight = h * 0.62;

    const gradient = ctx.createLinearGradient(0, 0, w, 0);
    gradient.addColorStop(0, "#ff5a1f");
    gradient.addColorStop(1, "#e64a14");
    ctx.fillStyle = gradient;

    for (const tone of schedule.tones) {
      const x1 = pad + tone.start * scale;
      const width = Math.max(1.5, tone.duration * scale);
      ctx.fillRect(x1, centerY - barHeight / 2, width, barHeight);
    }

    // Baseline
    ctx.strokeStyle = darkMode ? "rgba(255,255,255,0.12)" : "rgba(31,26,23,0.12)";
    ctx.beginPath();
    ctx.moveTo(pad, centerY + barHeight / 2 + 4);
    ctx.lineTo(w - pad, centerY + barHeight / 2 + 4);
    ctx.stroke();
  }, [schedule, darkMode]);

  /* ── Playback ── */
  const stopPlayback = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    const osc = oscRef.current;
    oscRef.current = null;
    if (osc) {
      osc.onended = null;
      try { osc.stop(); } catch { /* already stopped */ }
    }
    const ctx = ctxRef.current;
    ctxRef.current = null;
    if (ctx && ctx.state !== "closed") void ctx.close().catch(() => undefined);
    setPlaying(false);
    setActiveIndex(-1);
    setLampOn(false);
    setProgress(0);
  }, []);

  async function startPlayback(target: Schedule, highlight: boolean, announce: boolean) {
    if (!target.tones.length) return;
    if (target.total > PLAY_LIMIT_SECONDS) {
      setNotice({ type: "error", text: `This message is ${formatDuration(target.total)} long. Live playback is limited to ${PLAY_LIMIT_SECONDS / 60} minutes — raise the speed or shorten the text.` });
      return;
    }
    const AudioContextConstructor = getAudioContextConstructor();
    if (!AudioContextConstructor) {
      setNotice({ type: "error", text: "Web Audio isn't available in this browser. You can still download a WAV file." });
      return;
    }
    stopPlayback();
    announceRef.current = announce;
    try {
      const ctx = new AudioContextConstructor();
      ctxRef.current = ctx;
      await ctx.resume();
      if (ctxRef.current !== ctx) return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = settings.wave;
      osc.frequency.value = settings.frequency;
      const startAt = ctx.currentTime + 0.08;
      const peak = peakGain(settings);
      const ramp = Math.min(0.005, timing.dot / 4);
      gain.gain.setValueAtTime(0, ctx.currentTime);
      for (const tone of target.tones) {
        const start = startAt + tone.start;
        const end = start + tone.duration;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(peak, start + ramp);
        gain.gain.setValueAtTime(peak, end - ramp);
        gain.gain.linearRampToValueAtTime(0, end);
      }
      osc.connect(gain).connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + target.total + 0.05);
      oscRef.current = osc;
      osc.onended = () => {
        if (oscRef.current !== osc) return;
        const shouldAnnounce = announceRef.current;
        stopPlayback();
        if (shouldAnnounce) setNotice({ type: "ok", text: "Playback finished." });
      };
      setPlaying(true);
      if (announce) setNotice({ type: "info", text: `Transmitting · ${formatDuration(target.total)} at ${settings.wpm} WPM.` });

      const { tones, spans } = target;
      let toneIndex = 0;
      let spanIndex = 0;
      let lastIndex = -2;
      let lastLamp = false;
      let lastPercent = -1;
      const tick = () => {
        if (ctxRef.current !== ctx) return;
        const t = ctx.currentTime - startAt;
        while (toneIndex < tones.length && tones[toneIndex].start + tones[toneIndex].duration <= t) toneIndex += 1;
        const lamp = toneIndex < tones.length && t >= tones[toneIndex].start;
        while (spanIndex < spans.length - 1 && spans[spanIndex + 1].start <= t) spanIndex += 1;
        const index = highlight && t >= 0 && spans.length ? spans[spanIndex].index : -1;
        const percent = Math.max(0, Math.min(100, (t / target.total) * 100));
        if (lamp !== lastLamp) { lastLamp = lamp; setLampOn(lamp); }
        if (index !== lastIndex) { lastIndex = index; setActiveIndex(index); }
        if (Math.abs(percent - lastPercent) >= 0.5) { lastPercent = percent; setProgress(percent); }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch (caught) {
      stopPlayback();
      setNotice({ type: "error", text: caught instanceof Error ? caught.message : "Could not play audio in this browser." });
    }
  }

  function playMain() {
    if (!input.trim()) {
      setNotice({ type: "error", text: "Type or paste something to play first." });
      return;
    }
    if (!schedule.tones.length) {
      setNotice({ type: "error", text: "Nothing playable yet — every item is unsupported." });
      return;
    }
    void startPlayback(schedule, true, true);
  }

  function previewCharacter(label: string, code: string) {
    void startPlayback(buildSchedule([{ kind: "char", label, code }], timing), false, false);
  }

  /* ── Scroll the active chip into view ── */
  useEffect(() => {
    if (activeIndex < 0) return;
    const box = stripRef.current;
    const chip = box?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`);
    if (!box || !chip) return;
    if (chip.offsetTop < box.scrollTop || chip.offsetTop + chip.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = Math.max(0, chip.offsetTop - box.clientHeight / 2);
    }
  }, [activeIndex]);

  /* ── Global shortcuts ── */
  shortcutRef.current = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      if (playing) stopPlayback();
      else playMain();
    } else if (event.key === "Escape" && playing) {
      stopPlayback();
      setNotice({ type: "info", text: "Playback stopped." });
    }
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => shortcutRef.current(event);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* ── Cleanup on unmount ── */
  useEffect(() => () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    if (oscRef.current) {
      oscRef.current.onended = null;
      try { oscRef.current.stop(); } catch { /* already stopped */ }
    }
    for (const ctx of [ctxRef.current, sideCtxRef.current]) {
      if (ctx && ctx.state !== "closed") void ctx.close().catch(() => undefined);
    }
    if (letterTimerRef.current !== null) window.clearTimeout(letterTimerRef.current);
    if (wordTimerRef.current !== null) window.clearTimeout(wordTimerRef.current);
  }, []);

  /* ── Input actions ── */
  function updateInput(next: string) {
    if (playing) stopPlayback();
    setInput(next.slice(0, MAX_INPUT));
    setNotice(null);
  }

  function changeMode(next: Mode) {
    if (next === mode) return;
    stopPlayback();
    clearTap();
    setMode(next);
    setNotice(null);
  }

  function acceptExternalText(text: string, source: string) {
    const trimmed = text.slice(0, MAX_INPUT);
    stopPlayback();
    setInput(trimmed);
    const detected: Mode = looksLikeMorse(trimmed) ? "decode" : "encode";
    if (detected !== mode) setMode(detected);
    const clipped = text.length > MAX_INPUT ? ` Trimmed to ${MAX_INPUT.toLocaleString()} characters.` : "";
    setNotice({
      type: "ok",
      text: `${source}${detected !== mode ? ` Detected ${detected === "decode" ? "Morse code" : "plain text"} and switched direction.` : ""}${clipped}`,
    });
  }

  async function pasteFromClipboard() {
    try {
      if (!navigator.clipboard?.readText) throw new Error("Clipboard reading isn't available here — use Ctrl+V / ⌘V in the box.");
      const text = await navigator.clipboard.readText();
      if (!text) {
        setNotice({ type: "info", text: "Your clipboard is empty." });
        return;
      }
      acceptExternalText(text, "Pasted from clipboard.");
    } catch (caught) {
      setNotice({ type: "error", text: caught instanceof Error && caught.message ? caught.message : "Clipboard permission was denied." });
    }
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      setNotice({ type: "error", text: "That file is larger than 1 MB. Please import a smaller text file." });
      return;
    }
    try {
      acceptExternalText(await file.text(), `Imported “${file.name}”.`);
    } catch {
      setNotice({ type: "error", text: "Could not read that file. Make sure it's a plain-text file." });
    }
  }

  function swapDirection() {
    if (!output) return;
    const next: Mode = mode === "encode" ? "decode" : "encode";
    stopPlayback();
    clearTap();
    setInput(output.slice(0, MAX_INPUT));
    setMode(next);
    setNotice({ type: "info", text: "Swapped: the result is now your input." });
  }

  /* ── Output actions ── */
  async function copyOutput() {
    try {
      await writeClipboard(output);
      setNotice({ type: "ok", text: "Copied the translation to your clipboard." });
    } catch (caught) {
      setNotice({ type: "error", text: caught instanceof Error ? caught.message : "Could not copy to clipboard." });
    }
  }

  async function copyCode(code: string) {
    try {
      await writeClipboard(code);
      setNotice({ type: "ok", text: `Copied code ${code}.` });
    } catch {
      setNotice({ type: "error", text: "Could not copy to clipboard." });
    }
  }

  function downloadText() {
    saveBlob(new Blob([output], { type: "text/plain;charset=utf-8" }), mode === "encode" ? "morse-code.txt" : "decoded-text.txt");
    setNotice({ type: "ok", text: "Text file downloaded." });
  }

  function downloadAudio() {
    if (!schedule.tones.length) {
      setNotice({ type: "error", text: "Nothing playable to export yet." });
      return;
    }
    if (schedule.total > WAV_LIMIT_SECONDS) {
      setNotice({ type: "error", text: `Audio export is limited to ${WAV_LIMIT_SECONDS / 60} minutes; this message is ${formatDuration(schedule.total)}. Raise the speed or shorten the text.` });
      return;
    }
    try {
      saveBlob(renderWav(schedule, settings, timing), "morse-audio.wav");
      setNotice({ type: "ok", text: `WAV downloaded · ${formatDuration(schedule.total)} at ${settings.wpm} WPM, ${settings.frequency} Hz.` });
    } catch {
      setNotice({ type: "error", text: "Could not create the audio file in this browser." });
    }
  }

  async function shareOutput() {
    try {
      await navigator.share({ title: "Morse code translation", text: output });
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      setNotice({ type: "error", text: "Sharing isn't available right now. Try Copy instead." });
    }
  }

  function speakOutput() {
    if (!output) {
      setNotice({ type: "error", text: "Nothing to speak yet." });
      return;
    }
    if (!canSpeak) {
      setNotice({ type: "error", text: "Speech synthesis isn't available in this browser." });
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const text = mode === "encode"
        ? output.replace(/\./g, " dit ").replace(/-/g, " dah ").replace(/\//g, " stop ")
        : output;
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1;
      utterance.pitch = 1;
      const voices = window.speechSynthesis.getVoices();
      const preferred = voices.find((voice) => voice.lang.startsWith("en")) ?? voices[0];
      if (preferred) utterance.voice = preferred;
      utterance.onend = () => setNotice({ type: "ok", text: "Finished speaking." });
      utterance.onerror = () => setNotice({ type: "error", text: "Speech was interrupted." });
      window.speechSynthesis.speak(utterance);
      setNotice({ type: "info", text: `Speaking ${mode === "encode" ? "morse code" : "translation"}…` });
    } catch {
      setNotice({ type: "error", text: "Could not start speech synthesis." });
    }
  }

  function vibrateOutput() {
    if (!schedule.tones.length) {
      setNotice({ type: "error", text: "Nothing to vibrate yet." });
      return;
    }
    if (schedule.total > VIBRATE_LIMIT_SECONDS) {
      setNotice({ type: "error", text: `Vibration is limited to ${VIBRATE_LIMIT_SECONDS} seconds of Morse.` });
      return;
    }
    const pattern: number[] = [];
    let cursor = 0;
    schedule.tones.forEach((tone, index) => {
      if (index) pattern.push(Math.round((tone.start - cursor) * 1000));
      pattern.push(Math.max(10, Math.round(tone.duration * 1000)));
      cursor = tone.start + tone.duration;
    });
    const ok = navigator.vibrate(pattern);
    setNotice(ok
      ? { type: "info", text: `Vibrating · ${formatDuration(schedule.total)}. Silent mode or battery saver may block it.` }
      : { type: "error", text: "Your device refused the vibration request." });
  }

  /* ── Telegraph key ── */
  function clearTapTimers() {
    if (letterTimerRef.current !== null) window.clearTimeout(letterTimerRef.current);
    if (wordTimerRef.current !== null) window.clearTimeout(wordTimerRef.current);
    letterTimerRef.current = null;
    wordTimerRef.current = null;
  }

  function clearTap() {
    clearTapTimers();
    tapBufferRef.current = "";
    setTapPattern("");
  }

  function commitLetter() {
    letterTimerRef.current = null;
    const code = tapBufferRef.current;
    tapBufferRef.current = "";
    setTapPattern("");
    if (!code) return;
    setInput((previous) => {
      const base = previous.trimEnd();
      return (base ? `${base} ${code}` : code).slice(0, MAX_INPUT);
    });
  }

  function commitWord() {
    wordTimerRef.current = null;
    setInput((previous) => {
      const base = previous.trimEnd();
      if (!base || base.endsWith("/")) return previous;
      return `${base} / `.slice(0, MAX_INPUT);
    });
  }

  function sidetoneOn() {
    try {
      const AudioContextConstructor = getAudioContextConstructor();
      if (!AudioContextConstructor) return;
      let ctx = sideCtxRef.current;
      if (!ctx || ctx.state === "closed") {
        ctx = new AudioContextConstructor();
        sideCtxRef.current = ctx;
      }
      void ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = settings.wave;
      osc.frequency.value = settings.frequency;
      const now = ctx.currentTime;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(peakGain(settings), now + 0.005);
      osc.connect(gain).connect(ctx.destination);
      osc.start(now);
      sideNodeRef.current = { osc, gain };
    } catch {
      /* Sidetone is optional. */
    }
  }

  function sidetoneOff() {
    const node = sideNodeRef.current;
    const ctx = sideCtxRef.current;
    sideNodeRef.current = null;
    if (!node || !ctx) return;
    const now = ctx.currentTime;
    node.gain.gain.cancelScheduledValues(now);
    node.gain.gain.setValueAtTime(node.gain.gain.value, now);
    node.gain.gain.linearRampToValueAtTime(0, now + 0.006);
    try { node.osc.stop(now + 0.02); } catch { /* already stopped */ }
  }

  function keyDown() {
    if (mode !== "decode" || pressStartRef.current !== null) return;
    if (playing) stopPlayback();
    clearTapTimers();
    pressStartRef.current = performance.now();
    setKeyPressed(true);
    setLampOn(true);
    sidetoneOn();
  }

  function keyUp() {
    const startedAt = pressStartRef.current;
    if (startedAt === null) return;
    pressStartRef.current = null;
    setKeyPressed(false);
    setLampOn(false);
    sidetoneOff();
    const dotMs = (1.2 / settings.tapWpm) * 1000;
    const symbol = performance.now() - startedAt < dotMs * 2 ? "." : "-";
    tapBufferRef.current += symbol;
    setTapPattern(tapBufferRef.current);
    letterTimerRef.current = window.setTimeout(commitLetter, dotMs * 3);
    wordTimerRef.current = window.setTimeout(commitWord, dotMs * 7);
  }

  function onKeyPointerDown(event: ReactPointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    keyDown();
  }

  function onKeyKeyboard(event: ReactKeyboardEvent<HTMLButtonElement>, down: boolean) {
    if (event.code !== "Space" && event.key !== "Enter") return;
    event.preventDefault();
    if (down && !event.repeat) keyDown();
    if (!down) keyUp();
  }

  function tapWordSpace() {
    clearTapTimers();
    commitLetter();
    commitWord();
  }

  function tapUndo() {
    clearTap();
    setInput((previous) => previous.trimEnd().replace(/\s*(\/|[^\s/]+)$/u, ""));
  }

  /* ── Reference chart ── */
  const referenceEntries = useMemo(() => {
    const query = referenceQuery.trim();
    const source = query ? Object.keys(MORSE) : REFERENCE_GROUPS[referenceTab];
    if (!query) return source;
    const upper = query.toUpperCase();
    const morseQuery = normalizeMorseInput(query).replace(/\s+/g, "");
    return source.filter((key) => key === upper || (/^[.-]+$/.test(morseQuery) && MORSE[key].startsWith(morseQuery)));
  }, [referenceQuery, referenceTab]);

  function insertReference(character: string) {
    const code = MORSE[character];
    if (playing) stopPlayback();
    if (mode === "encode") setInput((previous) => (previous + character).slice(0, MAX_INPUT));
    else setInput((previous) => {
      const base = previous.trimEnd();
      return (base ? `${base} ${code}` : code).slice(0, MAX_INPUT);
    });
    previewCharacter(character, code);
  }

  /* ── Settings ── */
  function updateSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings((current) => {
      if (key === "wpm") {
        const wpm = value as number;
        const followsSpeed = current.farnsworth >= current.wpm;
        return { ...current, wpm, farnsworth: followsSpeed ? wpm : Math.min(current.farnsworth, wpm) };
      }
      return { ...current, [key]: value };
    });
  }

  function restoreHistory(entry: HistoryEntry) {
    stopPlayback();
    clearTap();
    setInput(entry.input);
    setMode(entry.mode);
    setNotice({ type: "ok", text: "Restored from history." });
  }

  function clearHistory() {
    setHistory([]);
    try { window.localStorage.removeItem(HISTORY_KEY); } catch { /* ignore */ }
    setNotice({ type: "info", text: "History cleared." });
  }

  function reset() {
    stopPlayback();
    clearTap();
    sidetoneOff();
    pressStartRef.current = null;
    setKeyPressed(false);
    setInput("");
    setMode("encode");
    setSettings(DEFAULTS);
    setReferenceQuery("");
    setReferenceTab("letters");
    setNotice(null);
  }

  const activePreset = PRESETS.find((preset) => preset.wpm === settings.wpm && preset.farnsworth === Math.min(settings.farnsworth, settings.wpm))?.id;
  const effectiveSpeed = Math.min(settings.farnsworth, settings.wpm);
  const visibleItems = translation.items.slice(0, CHIP_RENDER_LIMIT);
  const hiddenCount = translation.items.length - visibleItems.length;
  const showDecodeHint = mode === "encode" && looksLikeMorse(input);
  const showEncodeHint = mode === "decode" && /[A-Za-z0-9]/.test(input);

  return (
    <ToolShell title="Morse Code Translator" onReset={reset} wide>
      <div className="mct" data-theme={darkMode ? "dark" : "light"}>
        <style>{STYLES}</style>

        {/* Hero */}
        <header className="mct-hero">
          <div className="mct-hero-copy">
            <span className="mct-eyebrow">Text studio · International Morse (ITU)</span>
            <h2>Translate, hear, see and send Morse code</h2>
            <p>Live two-way translation, adjustable WPM with Farnsworth spacing, a signal lamp, WAV export, vibration, speech synthesis and a telegraph key you can tap.</p>
            <div className="mct-badges">
              <span>No account</span><span>No upload</span><span>Runs in your browser</span>
            </div>
          </div>
          <div className="mct-signal" aria-live="off">
            <span className={`mct-lamp${lampOn ? " is-on" : ""}`} aria-hidden="true" />
            <span className="mct-signal-label">{playing ? "Transmitting" : keyPressed ? "Keying" : "Standby"}</span>
          </div>
        </header>

        {/* Direction bar */}
        <div className="mct-bar">
          <div className="mct-seg" role="group" aria-label="Translation direction">
            <button type="button" className={mode === "encode" ? "is-active" : ""} aria-pressed={mode === "encode"} onClick={() => changeMode("encode")}>Text → Morse</button>
            <button type="button" className={mode === "decode" ? "is-active" : ""} aria-pressed={mode === "decode"} onClick={() => changeMode("decode")}>Morse → Text</button>
          </div>
          <div className="mct-bar-actions">
            <button type="button" className="mct-btn mct-btn-ghost" onClick={swapDirection} disabled={!output} title="Use the result as the new input">
              <Icon name="swap" /> Swap
            </button>
            <button
              type="button"
              className="mct-icon-btn mct-theme-toggle"
              onClick={() => setDarkMode((value) => !value)}
              title={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
            >
              <Icon name={darkMode ? "sun" : "moon"} />
            </button>
          </div>
        </div>

        <div className="mct-grid">
          {/* Input */}
          <section className="mct-card">
            <div className="mct-card-head">
              <div>
                <h3>{mode === "encode" ? "Your text" : "Morse code"}</h3>
                <span className="mct-muted">{input.length.toLocaleString()} / {MAX_INPUT.toLocaleString()} characters</span>
              </div>
              <div className="mct-tools">
                <button type="button" className="mct-icon-btn" onClick={() => void pasteFromClipboard()} title="Paste from clipboard" aria-label="Paste from clipboard"><Icon name="paste" /></button>
                <button type="button" className="mct-icon-btn" onClick={() => fileRef.current?.click()} title="Import a .txt file" aria-label="Import a text file"><Icon name="upload" /></button>
                <button type="button" className="mct-icon-btn" onClick={() => updateInput("")} disabled={!input} title="Clear input" aria-label="Clear input"><Icon name="trash" /></button>
                <input ref={fileRef} type="file" accept=".txt,text/plain" hidden onChange={(event) => void importFile(event)} />
              </div>
            </div>
            <textarea
              className="mct-area"
              rows={9}
              value={input}
              maxLength={MAX_INPUT}
              spellCheck={mode === "encode"}
              aria-label={mode === "encode" ? "Text to encode" : "Morse code to decode"}
              onChange={(event) => updateInput(event.target.value)}
              placeholder={mode === "encode" ? "Type or paste text… e.g. SOS, help is on the way" : "... --- ... / .... . .-.. .--.   (spaces between letters, / between words)"}
            />
            {showDecodeHint && (
              <div className="mct-hint">
                <span>This looks like Morse code.</span>
                <button type="button" onClick={() => changeMode("decode")}>Switch to Morse → Text</button>
              </div>
            )}
            {showEncodeHint && (
              <div className="mct-hint">
                <span>This contains letters or numbers.</span>
                <button type="button" onClick={() => changeMode("encode")}>Switch to Text → Morse</button>
              </div>
            )}
            <p className="mct-muted mct-small">
              {mode === "encode"
                ? "Supports A–Z, 0–9, 24 punctuation marks and international characters (Ä Ö Ü ß Ñ CH É À Ç È). Unsupported accents fall back to their base letter."
                : "Separate letters with spaces and words with “/”, “|”, a line break or two spaces. · • and — – _ are accepted as dots and dashes."}
            </p>
          </section>

          {/* Output */}
          <section className="mct-card">
            <div className="mct-card-head">
              <div>
                <h3>Translation</h3>
                <span className={`mct-muted${translation.issues.length ? " mct-warn" : ""}`}>
                  {translation.issues.length ? `${translation.issues.length} unsupported item(s)` : "All items supported"} · processed locally
                </span>
              </div>
              <div className="mct-tools">
                <button type="button" className="mct-icon-btn" onClick={() => void copyOutput()} disabled={!output} title="Copy result" aria-label="Copy result"><Icon name="copy" /></button>
                <button type="button" className="mct-icon-btn" onClick={downloadText} disabled={!output} title="Download .txt" aria-label="Download as text file"><Icon name="download" /></button>
                {canShare && <button type="button" className="mct-icon-btn" onClick={() => void shareOutput()} disabled={!output} title="Share" aria-label="Share result"><Icon name="share" /></button>}
              </div>
            </div>
            <textarea className="mct-area mct-area-out" rows={9} readOnly value={output} placeholder="Your translation appears here as you type." aria-label="Translation result" />

            <div className="mct-progress" aria-hidden="true"><span style={{ width: `${progress}%` }} /></div>

            <div className="mct-actions">
              {playing ? (
                <button type="button" className="mct-btn mct-btn-primary" onClick={() => { stopPlayback(); setNotice({ type: "info", text: "Playback stopped." }); }}>
                  <Icon name="stop" /> Stop
                </button>
              ) : (
                <button type="button" className="mct-btn mct-btn-primary" onClick={playMain} disabled={!schedule.tones.length}>
                  <Icon name="play" /> Play
                </button>
              )}
              <button type="button" className="mct-btn mct-btn-ghost" onClick={downloadAudio} disabled={!schedule.tones.length}><Icon name="wave" /> WAV</button>
              {canSpeak && <button type="button" className="mct-btn mct-btn-ghost" onClick={speakOutput} disabled={!output}><Icon name="speak" /> Speak</button>}
              {canVibrate && <button type="button" className="mct-btn mct-btn-ghost" onClick={vibrateOutput} disabled={!schedule.tones.length}><Icon name="vibrate" /> Vibrate</button>}
              <span className="mct-muted mct-small mct-duration">{formatDuration(schedule.total)} · {settings.wpm} WPM</span>
            </div>

            {notice && (
              <p className={`mct-notice is-${notice.type}`} role={notice.type === "error" ? "alert" : "status"}>{notice.text}</p>
            )}
            {translation.issues.length > 0 && (
              <div className="mct-issues" role="note">
                <span>Unsupported (marked ?(…) and skipped in audio):</span>
                <div>
                  {translation.issues.slice(0, 12).map((issue) => <code key={issue}>{issue}</code>)}
                  {translation.issues.length > 12 && <em>+{translation.issues.length - 12} more</em>}
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Waveform */}
        <section className="mct-card">
          <div className="mct-card-head">
            <div>
              <h3>Waveform</h3>
              <span className="mct-muted">Each bar is a dit or dah · the playhead tracks the audio</span>
            </div>
            <div className="mct-tools">
              <span className="mct-muted mct-small">{schedule.tones.length.toLocaleString()} tones · {formatDuration(schedule.total)}</span>
            </div>
          </div>
          <div className="mct-waveform-wrap">
            <canvas ref={canvasRef} width={1200} height={100} className="mct-waveform" aria-label="Transmission waveform" />
            <div
              className={`mct-playhead${playing ? " is-live" : ""}`}
              style={{ left: `calc(10px + (100% - 20px) * ${progress / 100})` }}
            />
          </div>
        </section>

        {/* Signal view */}
        <section className="mct-card">
          <div className="mct-card-head">
            <div>
              <h3>Signal view</h3>
              <span className="mct-muted">Click to hear · right-click to copy the code. The current character lights up during playback.</span>
            </div>
          </div>
          {visibleItems.length ? (
            <div className="mct-strip" ref={stripRef}>
              {visibleItems.map((item, index) => item.kind === "space" ? (
                <span key={index} className="mct-gap" aria-hidden="true" />
              ) : (
                <button
                  key={index}
                  type="button"
                  data-index={index}
                  className={`mct-chip${item.kind === "bad" ? " is-bad" : ""}${activeIndex === index ? " is-active" : ""}`}
                  onClick={() => item.kind === "char" && previewCharacter(item.label, item.code)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    void copyCode(item.code);
                  }}
                  title={item.kind === "char" ? `${item.label}  ${item.code} — click to preview, right-click to copy` : `Unsupported: ${item.kind === "bad" ? item.code : ""}`}
                  aria-label={item.kind === "char" ? `${item.label}, ${item.code.replace(/\./g, "dit ").replace(/-/g, "dah ")}` : "Unsupported item"}
                >
                  <span className="mct-chip-label">{item.label}</span>
                  <span className="mct-chip-code">
                    {item.kind === "char"
                      ? Array.from(item.code).map((mark, k) => <i key={k} className={mark === "-" ? "dah" : "dit"} />)
                      : <em>{mode === "decode" ? item.code : "n/a"}</em>}
                  </span>
                </button>
              ))}
              {hiddenCount > 0 && <span className="mct-more">+{hiddenCount.toLocaleString()} more</span>}
            </div>
          ) : (
            <div className="mct-empty">Start typing to see each character as dots and dashes.</div>
          )}
        </section>

        <div className="mct-grid">
          {/* Sound settings */}
          <section className="mct-card">
            <div className="mct-card-head"><div><h3>Sound &amp; speed</h3><span className="mct-muted">Saved on this device</span></div></div>

            <div className="mct-presets">
              {PRESETS.map((preset) => (
                <button key={preset.id} type="button" className={activePreset === preset.id ? "is-active" : ""}
                  onClick={() => setSettings((current) => ({ ...current, wpm: preset.wpm, farnsworth: preset.farnsworth }))}>
                  <strong>{preset.label}</strong><span>{preset.hint}</span>
                </button>
              ))}
            </div>

            <label className="mct-range">
              <span>Character speed <b>{settings.wpm} WPM</b></span>
              <input type="range" min={5} max={40} value={settings.wpm} onChange={(event) => updateSetting("wpm", Number(event.target.value))} />
            </label>
            <label className="mct-range">
              <span>Farnsworth spacing <b>{effectiveSpeed < settings.wpm ? `${effectiveSpeed} WPM effective` : "Off"}</b></span>
              <input type="range" min={5} max={settings.wpm} value={effectiveSpeed} onChange={(event) => updateSetting("farnsworth", Number(event.target.value))} />
            </label>
            <label className="mct-range">
              <span>Tone pitch <b>{settings.frequency} Hz</b></span>
              <input type="range" min={300} max={1200} step={10} value={settings.frequency} onChange={(event) => updateSetting("frequency", Number(event.target.value))} />
            </label>
            <label className="mct-range">
              <span>Volume <b>{settings.volume}%</b></span>
              <input type="range" min={0} max={100} value={settings.volume} onChange={(event) => updateSetting("volume", Number(event.target.value))} />
            </label>
            <div className="mct-field">
              <span>Waveform</span>
              <div className="mct-seg mct-seg-sm" role="group" aria-label="Waveform">
                {(["sine", "triangle", "square"] as Wave[]).map((wave) => (
                  <button key={wave} type="button" className={settings.wave === wave ? "is-active" : ""} aria-pressed={settings.wave === wave} onClick={() => updateSetting("wave", wave)}>
                    {wave[0].toUpperCase() + wave.slice(1)}
                  </button>
                ))}
              </div>
            </div>
            <button type="button" className="mct-btn mct-btn-ghost mct-test" onClick={() => previewCharacter("V", MORSE.V)}>
              <Icon name="play" /> Test sound
            </button>

            <dl className="mct-stats">
              <div><dt>Duration</dt><dd>{formatDuration(schedule.total)}</dd></div>
              <div><dt>Characters</dt><dd>{stats.characters.toLocaleString()}</dd></div>
              <div><dt>Words</dt><dd>{stats.words.toLocaleString()}</dd></div>
              <div><dt>Dits · Dahs</dt><dd>{stats.dits.toLocaleString()} · {stats.dahs.toLocaleString()}</dd></div>
            </dl>
          </section>

          {/* Telegraph key */}
          <section className="mct-card">
            <div className="mct-card-head">
              <div>
                <h3>Telegraph key</h3>
                <span className="mct-muted">Hold to send: short = dit, long = dah. Pauses split letters and words.</span>
              </div>
            </div>
            <div className={`mct-keypad${mode !== "decode" ? " is-locked" : ""}`}>
              <button
                type="button"
                className={`mct-key${keyPressed ? " is-down" : ""}`}
                disabled={mode !== "decode"}
                onPointerDown={onKeyPointerDown}
                onPointerUp={keyUp}
                onPointerCancel={keyUp}
                onKeyDown={(event) => onKeyKeyboard(event, true)}
                onKeyUp={(event) => onKeyKeyboard(event, false)}
                onBlur={keyUp}
                onContextMenu={(event) => event.preventDefault()}
                aria-label="Telegraph key. Hold with mouse, touch, Space or Enter."
              >
                <span>KEY</span>
                <small>Space / Enter</small>
              </button>
              <div className="mct-tap-readout" aria-live="polite">
                <span className="mct-muted mct-small">Current letter</span>
                <code>{tapPattern || "—"}</code>
                <strong>{tapPattern ? REVERSE_MORSE[tapPattern] ?? "?" : " "}</strong>
              </div>
              {mode !== "decode" && (
                <div className="mct-lock">
                  <p>The key types Morse into the input.</p>
                  <button type="button" className="mct-btn mct-btn-primary" onClick={() => changeMode("decode")}>Switch to Morse → Text</button>
                </div>
              )}
            </div>
            <label className="mct-range">
              <span>Keying speed <b>{settings.tapWpm} WPM</b> <em className="mct-muted">(dah ≥ {Math.round((2.4 / settings.tapWpm) * 1000)} ms)</em></span>
              <input type="range" min={5} max={25} value={settings.tapWpm} onChange={(event) => updateSetting("tapWpm", Number(event.target.value))} />
            </label>
            <div className="mct-actions">
              <button type="button" className="mct-btn mct-btn-ghost" onClick={tapWordSpace} disabled={mode !== "decode"}>Word space /</button>
              <button type="button" className="mct-btn mct-btn-ghost" onClick={tapUndo} disabled={mode !== "decode" || !input}><Icon name="undo" /> Undo letter</button>
            </div>
          </section>
        </div>

        {/* Reference */}
        <section className="mct-card">
          <div className="mct-card-head mct-ref-head">
            <div>
              <h3>Morse reference</h3>
              <span className="mct-muted">Click to insert into your input and hear it.</span>
            </div>
            <label className="mct-search">
              <Icon name="search" />
              <input type="search" value={referenceQuery} onChange={(event) => setReferenceQuery(event.target.value)} placeholder="Find a letter or a code like .-" aria-label="Search the Morse reference" />
            </label>
          </div>
          {!referenceQuery.trim() && (
            <div className="mct-seg mct-seg-sm mct-ref-tabs" role="tablist" aria-label="Reference groups">
              {(Object.keys(REFERENCE_GROUPS) as ReferenceTab[]).map((tab) => (
                <button key={tab} type="button" role="tab" aria-selected={referenceTab === tab} className={referenceTab === tab ? "is-active" : ""} onClick={() => setReferenceTab(tab)}>
                  {tab[0].toUpperCase() + tab.slice(1)}
                </button>
              ))}
            </div>
          )}
          {referenceEntries.length ? (
            <div className="mct-ref-grid">
              {referenceEntries.map((character) => (
                <button key={character} type="button" className="mct-ref" onClick={() => insertReference(character)} title={`Insert ${character}`}>
                  <strong>{character}</strong>
                  <span className="mct-chip-code">{Array.from(MORSE[character]).map((mark, k) => <i key={k} className={mark === "-" ? "dah" : "dit"} />)}</span>
                  <code>{MORSE[character]}</code>
                </button>
              ))}
            </div>
          ) : (
            <div className="mct-empty">No matching characters.</div>
          )}
        </section>

        {/* Prosigns */}
        <section className="mct-card">
          <div className="mct-card-head">
            <div>
              <h3>Prosigns</h3>
              <span className="mct-muted">Special amateur-radio signals sent as a single continuous sequence.</span>
            </div>
          </div>
          <div className="mct-prosigns">
            {PROSIGNS.map((sign) => (
              <div key={sign.name} className="mct-prosign">
                <div className="mct-prosign-head">
                  <strong>{sign.name}</strong>
                  <code>{sign.code}</code>
                </div>
                <span className="mct-muted mct-small">{sign.meaning}</span>
              </div>
            ))}
          </div>
        </section>

        {/* History */}
        {history.length > 0 && (
          <section className="mct-card">
            <div className="mct-card-head">
              <div>
                <h3>Recent translations</h3>
                <span className="mct-muted">Click to restore · stored on this device only</span>
              </div>
              <button type="button" className="mct-icon-btn" onClick={clearHistory} title="Clear history" aria-label="Clear history">
                <Icon name="trash" />
              </button>
            </div>
            <div className="mct-history">
              {history.map((entry) => (
                <button key={entry.id} type="button" className="mct-history-item" onClick={() => restoreHistory(entry)}>
                  <span className={`mct-history-mode is-${entry.mode}`}>
                    {entry.mode === "encode" ? "→ Morse" : "→ Text"}
                  </span>
                  <span className="mct-history-preview">{entry.input}</span>
                  <span className="mct-history-time">{formatRelativeTime(entry.at)}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        <p className="mct-foot mct-muted mct-small">
          Shortcuts: <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Enter</kbd> play or stop · <kbd>Esc</kbd> stop · <kbd>Space</kbd> on the key to send · right-click a chip to copy its code.
        </p>
      </div>
    </ToolShell>
  );
}

/* ────────────────────────────── Styles (scoped to .mct) ────────────────────────────── */

const STYLES = `
.mct{--a:#ff5a1f;--a2:#e64a14;--a-soft:rgba(255,90,31,.09);--a-ring:rgba(255,90,31,.32);--bg:#ffffff;--bg2:#fff8f4;--bd:#f0e3db;--tx:#1f1a17;--mu:#74685f;--ok:#15803d;--ok-soft:rgba(21,128,61,.08);--bad:#dc2626;--bad-soft:rgba(220,38,38,.07);--sh:0 1px 2px rgba(31,26,23,.04),0 10px 28px rgba(31,26,23,.06);display:grid;gap:18px;color:var(--tx);font-variant-numeric:tabular-nums}
.mct[data-theme="dark"]{--bg:#1b1715;--bg2:#221c19;--bd:#3a2f29;--tx:#f7f0ec;--mu:#b6a89f;--a-soft:rgba(255,90,31,.15);--ok-soft:rgba(34,197,94,.12);--bad-soft:rgba(248,113,113,.12);--sh:0 1px 2px rgba(0,0,0,.3),0 10px 28px rgba(0,0,0,.28)}
.mct *{box-sizing:border-box}
.mct h2,.mct h3,.mct p{margin:0}
.mct-hero{position:relative;overflow:hidden;display:flex;gap:24px;align-items:center;justify-content:space-between;padding:28px 30px;border-radius:22px;color:#2b211c;background:radial-gradient(circle at 1px 1px,rgba(255,255,255,.16) 1px,transparent 0) 0 0/18px 18px,linear-gradient(135deg,var(--a) 0%,var(--a2) 100%);box-shadow:0 18px 40px -18px rgba(230,74,20,.65)}
.mct-hero-copy{display:grid;gap:10px;max-width:640px}
.mct-eyebrow{color:#fff7ed;font-size:.72rem;font-weight:800;letter-spacing:.14em;text-transform:uppercase;opacity:1;text-shadow:0 1px 2px rgba(91,38,12,.35)}
.mct-hero h2{color:#fffaf5;font-size:clamp(1.35rem,2.6vw,1.9rem);line-height:1.15;font-weight:800;letter-spacing:-.02em;text-shadow:0 2px 3px rgba(91,38,12,.32)}
.mct-hero p{color:#fff7ed;opacity:1;line-height:1.55;font-size:.95rem;text-shadow:0 1px 2px rgba(91,38,12,.28)}
.mct-badges{display:flex;flex-wrap:wrap;gap:8px;margin-top:4px}
.mct-badges span{color:#fffaf5;font-size:.75rem;font-weight:700;padding:5px 11px;border-radius:999px;background:rgba(91,38,12,.28);border:1px solid rgba(255,247,237,.45);backdrop-filter:blur(4px)}
.mct-signal{display:grid;justify-items:center;gap:10px;flex:none}
.mct-lamp{width:74px;height:74px;border-radius:50%;background:rgba(255,247,237,.18);border:3px solid rgba(255,247,237,.68);transition:background .05s,box-shadow .05s}
.mct-lamp.is-on{background:#fff;box-shadow:0 0 0 6px rgba(255,255,255,.25),0 0 38px 10px rgba(255,236,210,.9)}
.mct-signal-label{color:#fffaf5;font-size:.72rem;font-weight:800;letter-spacing:.12em;text-transform:uppercase;opacity:1;text-shadow:0 1px 2px rgba(91,38,12,.32)}
.mct-bar{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between}
.mct-bar-actions{display:flex;align-items:center;gap:8px}
.mct-seg{display:inline-flex;padding:4px;gap:4px;border-radius:14px;background:var(--bg2);border:1px solid var(--bd)}
.mct-seg button{appearance:none;border:0;background:transparent;color:var(--mu);font:inherit;font-weight:650;font-size:.92rem;padding:10px 18px;border-radius:10px;cursor:pointer;transition:all .15s}
.mct-seg button:hover{color:var(--tx)}
.mct-seg button.is-active{color:#fff;background:linear-gradient(135deg,var(--a),var(--a2));box-shadow:0 6px 16px -6px rgba(230,74,20,.7)}
.mct-seg-sm button{padding:7px 13px;font-size:.84rem}
.mct-grid{display:grid;gap:18px;grid-template-columns:minmax(0,1fr)}
@media (min-width:960px){.mct-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}}
.mct-card{position:relative;display:grid;gap:14px;align-content:start;padding:20px;border-radius:18px;background:var(--bg);border:1px solid var(--bd);box-shadow:var(--sh)}
.mct-card-head{display:flex;gap:12px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap}
.mct-card-head h3{font-size:1.02rem;font-weight:750;letter-spacing:-.01em;margin-bottom:3px}
.mct-muted{color:var(--mu);font-size:.84rem}
.mct-small{font-size:.8rem;line-height:1.5}
.mct-warn{color:var(--bad)}
.mct-tools{display:flex;gap:6px;flex:none;align-items:center}
.mct-icon-btn{display:inline-grid;place-items:center;width:36px;height:36px;border-radius:10px;border:1px solid var(--bd);background:var(--bg);color:var(--tx);cursor:pointer;transition:all .15s}
.mct-icon-btn:hover:not(:disabled){border-color:var(--a);color:var(--a);background:var(--a-soft)}
.mct-icon-btn:disabled{opacity:.4;cursor:not-allowed}
.mct-theme-toggle{background:var(--bg2)}
.mct-area{width:100%;resize:vertical;min-height:180px;padding:14px 16px;border-radius:14px;border:1.5px solid var(--bd);background:var(--bg2);color:var(--tx);font:500 .98rem/1.65 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;transition:border-color .15s,box-shadow .15s}
.mct-area:focus{outline:none;border-color:var(--a);box-shadow:0 0 0 4px var(--a-ring)}
.mct-area-out{background:var(--bg)}
.mct-hint{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;padding:10px 14px;border-radius:12px;background:var(--a-soft);border:1px dashed var(--a);font-size:.86rem}
.mct-hint button{border:0;background:none;color:var(--a2);font:inherit;font-weight:700;cursor:pointer;text-decoration:underline;text-underline-offset:3px}
.mct-actions{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.mct-duration{margin-left:auto}
.mct-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:10px 16px;border-radius:12px;font:inherit;font-weight:700;font-size:.9rem;cursor:pointer;transition:transform .12s,box-shadow .15s,background .15s,color .15s,border-color .15s;border:1.5px solid transparent;white-space:nowrap}
.mct-btn:disabled{opacity:.45;cursor:not-allowed;transform:none!important;box-shadow:none!important}
.mct-btn-primary{color:#fff;background:linear-gradient(135deg,var(--a),var(--a2));box-shadow:0 8px 20px -8px rgba(230,74,20,.75)}
.mct-btn-primary:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 12px 24px -8px rgba(230,74,20,.85)}
.mct-btn-ghost{color:var(--tx);background:var(--bg);border-color:var(--bd)}
.mct-btn-ghost:hover:not(:disabled){border-color:var(--a);color:var(--a2);background:var(--a-soft)}
.mct-btn:focus-visible,.mct-icon-btn:focus-visible,.mct-seg button:focus-visible,.mct-chip:focus-visible,.mct-ref:focus-visible,.mct-presets button:focus-visible,.mct-key:focus-visible{outline:none;box-shadow:0 0 0 4px var(--a-ring)}
.mct-progress{height:6px;border-radius:999px;background:var(--bd);overflow:hidden}
.mct-progress span{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--a),var(--a2));transition:width .1s linear}
.mct-notice{padding:10px 14px;border-radius:12px;font-size:.86rem;font-weight:600}
.mct-notice.is-ok{color:var(--ok);background:var(--ok-soft)}
.mct-notice.is-info{color:var(--a2);background:var(--a-soft)}
.mct-notice.is-error{color:var(--bad);background:var(--bad-soft)}
.mct-issues{display:grid;gap:8px;padding:12px 14px;border-radius:12px;background:var(--bad-soft);color:var(--bad);font-size:.84rem;font-weight:600}
.mct-issues div{display:flex;flex-wrap:wrap;gap:6px}
.mct-issues code{padding:2px 8px;border-radius:6px;background:var(--bg);border:1px solid currentColor;font-size:.82rem}
.mct-waveform-wrap{position:relative;border-radius:14px;overflow:hidden;border:1px solid var(--bd)}
.mct-waveform{display:block;width:100%;height:100px;background:var(--bg2)}
.mct-playhead{position:absolute;top:0;bottom:0;width:2px;background:linear-gradient(to bottom,transparent,var(--a2),transparent);transform:translateX(-1px);pointer-events:none;opacity:0;transition:left .1s linear,opacity .2s}
.mct-playhead.is-live{opacity:1;box-shadow:0 0 12px rgba(255,90,31,.55)}
.mct-strip{position:relative;display:flex;flex-wrap:wrap;gap:8px;max-height:300px;overflow:auto;padding:4px;scroll-behavior:smooth}
.mct-gap{width:18px}
.mct-chip{display:grid;justify-items:center;gap:6px;min-width:52px;padding:9px 10px 10px;border-radius:12px;border:1.5px solid var(--bd);background:var(--bg2);color:var(--tx);font:inherit;cursor:pointer;transition:all .12s}
.mct-chip:hover{border-color:var(--a)}
.mct-chip.is-active{border-color:var(--a);background:var(--a-soft);color:var(--a2);transform:translateY(-2px);box-shadow:0 8px 18px -10px rgba(230,74,20,.8)}
.mct-chip.is-bad{border-style:dashed;border-color:var(--bad);color:var(--bad);background:var(--bad-soft);cursor:default}
.mct-chip-label{font-weight:800;font-size:1rem;line-height:1}
.mct-chip-code{display:flex;gap:3px;align-items:center;min-height:6px}
.mct-chip-code em{font-style:normal;font-size:.7rem;font-family:ui-monospace,monospace}
.mct-chip-code .dit,.mct-chip-code .dah{display:block;height:6px;border-radius:3px;background:currentColor}
.mct-chip-code .dit{width:6px}
.mct-chip-code .dah{width:16px}
.mct-chip:not(.is-active):not(.is-bad) .mct-chip-code{color:var(--a)}
.mct-more{align-self:center;padding:0 8px;color:var(--mu);font-size:.84rem;font-weight:600}
.mct-empty{display:grid;place-items:center;min-height:90px;border-radius:14px;border:1.5px dashed var(--bd);color:var(--mu);font-size:.9rem;text-align:center;padding:16px}
.mct-presets{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px}
.mct-presets button{display:grid;gap:2px;text-align:left;padding:10px 12px;border-radius:12px;border:1.5px solid var(--bd);background:var(--bg2);color:var(--tx);font:inherit;cursor:pointer;transition:all .15s}
.mct-presets button span{font-size:.76rem;color:var(--mu)}
.mct-presets button:hover{border-color:var(--a)}
.mct-presets button.is-active{border-color:var(--a);background:var(--a-soft)}
.mct-presets button.is-active strong{color:var(--a2)}
.mct-range{display:grid;gap:6px;font-size:.88rem}
.mct-range>span{display:flex;flex-wrap:wrap;gap:6px;align-items:baseline}
.mct-range b{margin-left:auto;color:var(--a2);font-weight:750}
.mct-range em{font-style:normal;font-size:.76rem}
.mct-range input[type=range]{width:100%;accent-color:var(--a);height:20px;cursor:pointer}
.mct-field{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;font-size:.88rem}
.mct-test{justify-self:start}
.mct-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:4px 0 0}
@media (min-width:560px){.mct-stats{grid-template-columns:repeat(4,minmax(0,1fr))}}
.mct-stats div{padding:10px 12px;border-radius:12px;background:var(--bg2);border:1px solid var(--bd)}
.mct-stats dt{font-size:.72rem;color:var(--mu);font-weight:600;text-transform:uppercase;letter-spacing:.06em}
.mct-stats dd{margin:4px 0 0;font-weight:800;font-size:.98rem}
.mct-keypad{position:relative;display:flex;flex-wrap:wrap;gap:22px;align-items:center;justify-content:center;padding:22px;border-radius:16px;background:var(--bg2);border:1px solid var(--bd)}
.mct-key{display:grid;place-items:center;align-content:center;gap:4px;width:150px;height:150px;border-radius:50%;border:0;color:#fff;cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;background:radial-gradient(circle at 35% 30%,#ff8a5c 0%,var(--a) 45%,var(--a2) 100%);box-shadow:0 14px 0 -4px #b9390d,0 22px 34px -14px rgba(230,74,20,.9);transition:transform .06s,box-shadow .06s}
.mct-key span{font-weight:900;letter-spacing:.2em;font-size:1.15rem}
.mct-key small{font-size:.68rem;opacity:.85;font-weight:600}
.mct-key.is-down{transform:translateY(8px);box-shadow:0 6px 0 -4px #b9390d,0 0 0 10px var(--a-ring),0 0 40px rgba(255,90,31,.6)}
.mct-key:disabled{cursor:not-allowed;filter:grayscale(.4);opacity:.5}
.mct-tap-readout{display:grid;justify-items:center;gap:6px;min-width:120px}
.mct-tap-readout code{font-size:1.5rem;font-weight:800;letter-spacing:.15em;color:var(--a2);min-height:2rem}
.mct-tap-readout strong{font-size:2rem;line-height:1;min-height:2rem}
.mct-lock{position:absolute;inset:0;display:grid;place-items:center;align-content:center;gap:12px;padding:16px;text-align:center;border-radius:inherit;background:color-mix(in srgb,var(--bg) 82%,transparent);backdrop-filter:blur(3px);font-size:.9rem;font-weight:600}
.mct-ref-head{flex-wrap:wrap}
.mct-search{display:flex;align-items:center;gap:8px;min-width:min(100%,260px);padding:0 12px;border-radius:12px;border:1.5px solid var(--bd);background:var(--bg2);color:var(--mu);transition:border-color .15s,box-shadow .15s}
.mct-search:focus-within{border-color:var(--a);box-shadow:0 0 0 4px var(--a-ring)}
.mct-search input{flex:1;min-width:0;border:0;background:transparent;color:var(--tx);font:inherit;font-size:.9rem;padding:10px 0;outline:none}
.mct-ref-tabs{justify-self:start}
.mct-ref-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:8px}
.mct-ref{display:grid;justify-items:center;gap:7px;padding:12px 8px;border-radius:12px;border:1.5px solid var(--bd);background:var(--bg2);color:var(--tx);font:inherit;cursor:pointer;transition:all .15s}
.mct-ref strong{font-size:1.15rem;font-weight:800}
.mct-ref code{font-size:.78rem;color:var(--mu);letter-spacing:.08em}
.mct-ref .mct-chip-code{color:var(--a)}
.mct-ref:hover{border-color:var(--a);background:var(--a-soft);transform:translateY(-1px)}
.mct-prosigns{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px}
.mct-prosign{display:grid;gap:4px;padding:10px 12px;border-radius:12px;border:1px solid var(--bd);background:var(--bg2)}
.mct-prosign-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.mct-prosign-head strong{font-weight:800;color:var(--a2);font-size:.95rem}
.mct-prosign-head code{font-family:ui-monospace,monospace;font-size:.85rem;letter-spacing:.1em;color:var(--mu)}
.mct-history{display:grid;gap:6px}
.mct-history-item{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:10px;align-items:center;padding:10px 12px;border-radius:12px;border:1px solid var(--bd);background:var(--bg2);color:var(--tx);font:inherit;text-align:left;cursor:pointer;transition:all .15s}
.mct-history-item:hover{border-color:var(--a);background:var(--a-soft)}
.mct-history-mode{font-size:.72rem;font-weight:750;padding:3px 8px;border-radius:999px;letter-spacing:.05em;text-transform:uppercase;background:var(--a-soft);color:var(--a2);white-space:nowrap}
.mct-history-mode.is-decode{background:rgba(59,130,246,.12);color:#2563eb}
.mct-history-preview{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.86rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mct-history-time{font-size:.74rem;color:var(--mu);white-space:nowrap;font-weight:600}
.mct-foot{text-align:center}
.mct kbd{display:inline-block;padding:1px 6px;border-radius:6px;border:1px solid var(--bd);border-bottom-width:2px;background:var(--bg);font:600 .74rem ui-monospace,monospace;color:var(--tx)}
@media (max-width:640px){.mct-hero{flex-direction:column;align-items:flex-start;padding:22px}.mct-signal{flex-direction:row;justify-self:start}.mct-lamp{width:46px;height:46px}.mct-card{padding:16px}.mct-seg button{padding:9px 12px}.mct-duration{margin-left:0;width:100%}.mct-history-item{grid-template-columns:1fr;gap:4px}.mct-history-time{justify-self:end}}
@media (prefers-reduced-motion:reduce){.mct *{transition:none!important;scroll-behavior:auto!important}}
`;