"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Number naming engine                                                */
/* ------------------------------------------------------------------ */

const SMALL = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const INTL_SCALES = ["", "thousand", "million", "billion", "trillion", "quadrillion", "quintillion", "sextillion", "septillion", "octillion", "nonillion", "decillion", "undecillion", "duodecillion", "tredecillion", "quattuordecillion", "quindecillion", "sexdecillion", "septendecillion", "octodecillion", "novemdecillion", "vigintillion"];
const IND_SCALES = ["", "thousand", "lakh", "crore", "arab", "kharab", "neel", "padma", "shankh"];
const MAX_DIGITS = { intl: 66, indian: 19 } as const;
const MAX_FRACTION_DIGITS = 60;
const MAX_FRACTION_WORDS = 18;

type System = "intl" | "indian";
type Letters = "lower" | "sentence" | "title" | "upper";
const CURRENCY_IDS = ["none", "USD", "EUR", "GBP", "INR", "AUD", "CAD", "JPY"] as const;
type CurrencyId = (typeof CURRENCY_IDS)[number];
type Opts = {
  system: System; and: boolean; hyphen: boolean; negative: "negative" | "minus"; letters: Letters;
  ordinal: boolean; currency: CurrencyId; only: boolean; fractions: boolean;
};
const DEFAULTS: Opts = { system: "intl", and: false, hyphen: true, negative: "negative", letters: "lower", ordinal: false, currency: "none", only: false, fractions: false };

const CURRENCIES: Record<Exclude<CurrencyId, "none">, { label: string; major: [string, string]; minor: [string, string] | null }> = {
  USD: { label: "US dollar", major: ["dollar", "dollars"], minor: ["cent", "cents"] },
  EUR: { label: "Euro", major: ["euro", "euros"], minor: ["cent", "cents"] },
  GBP: { label: "British pound", major: ["pound", "pounds"], minor: ["penny", "pence"] },
  INR: { label: "Indian rupee", major: ["rupee", "rupees"], minor: ["paisa", "paise"] },
  AUD: { label: "Australian dollar", major: ["dollar", "dollars"], minor: ["cent", "cents"] },
  CAD: { label: "Canadian dollar", major: ["dollar", "dollars"], minor: ["cent", "cents"] },
  JPY: { label: "Japanese yen", major: ["yen", "yen"], minor: null },
};

const belowThousand = (n: number, o: Pick<Opts, "and" | "hyphen">) => {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds) parts.push(`${SMALL[hundreds]} hundred${o.and && rest ? " and" : ""}`);
  if (rest > 0 && rest < 20) parts.push(SMALL[rest]);
  else if (rest >= 20) {
    const ones = rest % 10;
    const tens = TENS[Math.floor(rest / 10)];
    parts.push(ones ? `${tens}${o.hyphen ? "-" : " "}${SMALL[ones]}` : tens);
  }
  return parts.join(" ");
};

/** Spells a string of digits. Works on strings, so there is no precision loss. */
const integerWords = (digits: string, o: Opts) => {
  const d = digits.replace(/^0+(?=\d)/, "");
  if (/^0*$/.test(d)) return "zero";
  const groups: number[] = [];
  let end = d.length;
  let size = 3;
  while (end > 0) {
    groups.push(Number(d.slice(Math.max(0, end - size), end)));
    end -= size;
    size = o.system === "intl" ? 3 : 2;
  }
  const scales = o.system === "intl" ? INTL_SCALES : IND_SCALES;
  const chunks: string[] = [];
  for (let i = groups.length - 1; i >= 0; i -= 1) {
    if (groups[i]) chunks.push(`${belowThousand(groups[i], o)}${scales[i] ? ` ${scales[i]}` : ""}`);
  }
  if (o.and && chunks.length > 1 && groups[0] > 0 && groups[0] < 100) chunks.splice(chunks.length - 1, 0, "and");
  return chunks.join(" ");
};

const IRREGULAR_ORDINALS: Record<string, string> = { one: "first", two: "second", three: "third", five: "fifth", eight: "eighth", nine: "ninth", twelve: "twelfth" };
const ordinalize = (text: string) => {
  const m = /^(.*?)([a-z]+)$/.exec(text);
  if (!m) return text;
  const [, head, word] = m;
  const ordinal = IRREGULAR_ORDINALS[word] ?? (word.endsWith("y") ? `${word.slice(0, -1)}ieth` : `${word}th`);
  return head + ordinal;
};

const applyCase = (s: string, letters: Letters) => {
  if (letters === "upper") return s.toUpperCase();
  if (letters === "sentence") return s.charAt(0).toUpperCase() + s.slice(1);
  if (letters === "title") return s.split(/(\s+|-)/).map((w) => (w === "and" ? w : w.charAt(0).toUpperCase() + w.slice(1))).join("");
  return s;
};

const incrementDigits = (s: string) => {
  const a = s.split("");
  for (let i = a.length - 1; i >= 0; i -= 1) {
    if (a[i] === "9") a[i] = "0";
    else { a[i] = String(Number(a[i]) + 1); return a.join(""); }
  }
  return `1${a.join("")}`;
};

const denominatorName = (places: number) => {
  const unit = ["", "ten", "hundred"][places % 3];
  const scale = INTL_SCALES[Math.floor(places / 3)];
  return unit && scale ? `${unit}-${scale}` : unit || scale;
};

type Parsed = { negative: boolean; int: string; frac: string };
type ParseResult = ({ ok: true } & Parsed) | { ok: false; error: string };
type WordsResult = { ok: true; words: string; note: string } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

const INTL_GROUP = /^\d{1,3}(,\d{3})+$/;
const INDIAN_GROUP = /^\d{1,2}(,\d{2})*,\d{3}$/;

const parseNumber = (raw: string): ParseResult => {
  let s = raw.trim().replace(/[\u2212\u2013]/g, "-").replace(/[\s_]/g, "");
  let negative = false;
  if (s.startsWith("-")) { negative = true; s = s.slice(1); }
  else if (s.startsWith("+")) s = s.slice(1);
  if (!s) return fail("Enter a number using digits, such as 1250 or 1,250.75.");

  let intPart: string;
  let fracPart: string;
  const sci = /^(\d*)(?:\.(\d*))?e([+-]?\d+)$/i.exec(s);
  if (sci) {
    const [, i = "", f = "", e] = sci;
    if (!i && !f) return fail("Enter digits before the “e”, such as 1e6.");
    const exp = Number(e);
    if (Math.abs(exp) > 200) return fail("That exponent is too large. Use an exponent between −200 and 200.");
    const digits = i + f;
    const point = i.length + exp;
    if (point <= 0) { intPart = "0"; fracPart = "0".repeat(-point) + digits; }
    else if (point >= digits.length) { intPart = digits + "0".repeat(point - digits.length); fracPart = ""; }
    else { intPart = digits.slice(0, point); fracPart = digits.slice(point); }
    fracPart = fracPart.replace(/0+$/, "");
  } else {
    const parts = s.split(".");
    if (parts.length > 2) return fail("Use only one decimal point.");
    intPart = parts[0];
    fracPart = parts[1] ?? "";
    if (parts.length === 2 && fracPart === "") return fail("Add digits after the decimal point, or remove it.");
    if (intPart.includes(",")) {
      if (!INTL_GROUP.test(intPart) && !INDIAN_GROUP.test(intPart)) return fail("Commas must group digits like 1,234,567 or 12,34,567.");
      intPart = intPart.replace(/,/g, "");
    }
    if (intPart === "") intPart = "0";
    if (!/^\d+$/.test(intPart) || (fracPart && !/^\d+$/.test(fracPart))) return fail("Enter a number using digits only, such as 1250 or 1,250.75.");
  }
  if (fracPart.length > MAX_FRACTION_DIGITS) return fail(`Up to ${MAX_FRACTION_DIGITS} decimal places are supported.`);
  return { ok: true, negative, int: intPart.replace(/^0+(?=\d)/, ""), frac: fracPart };
};

const numberToWords = (p: Parsed, o: Opts): WordsResult => {
  let int = p.int;
  let frac = p.frac;
  let note = "";
  const limit = MAX_DIGITS[o.system];
  const tooBig = () => fail(o.system === "intl" ? `Up to ${limit} digits are supported, as large as vigintillions.` : `Lakh and crore style supports up to ${limit} digits. Switch to International for larger numbers.`);
  if (int.length > limit) return tooBig();

  let body: string;
  let isZero: boolean;

  if (o.currency !== "none") {
    const c = CURRENCIES[o.currency];
    const places = c.minor ? 2 : 0;
    let kept = frac.slice(0, places).padEnd(places, "0");
    const dropped = frac.slice(places);
    if (/[1-9]/.test(dropped)) {
      note = places ? "Rounded to two decimal places." : `${c.label} amounts have no minor unit, so the amount was rounded to a whole number.`;
      if (dropped[0] >= "5") {
        const next = incrementDigits(int + kept);
        int = next.slice(0, next.length - places).replace(/^0+(?=\d)/, "") || "0";
        kept = places ? next.slice(next.length - places) : "";
        if (int.length > limit) return tooBig();
      }
    }
    const minor = places ? Number(kept) : 0;
    const parts: string[] = [];
    if (int !== "0" || minor === 0) parts.push(`${integerWords(int, o)} ${int === "1" ? c.major[0] : c.major[1]}`);
    if (minor > 0 && c.minor) parts.push(`${integerWords(String(minor), o)} ${minor === 1 ? c.minor[0] : c.minor[1]}`);
    body = parts.join(" and ");
    if (o.only) body += " only";
    isZero = int === "0" && minor === 0;
  } else {
    isZero = int === "0" && !/[1-9]/.test(frac);
    const intText = integerWords(int, o);
    if (!frac) {
      body = o.ordinal ? ordinalize(intText) : intText;
    } else {
      if (o.ordinal) return fail("Ordinal form needs a whole number. Remove the decimals or switch to cardinal.");
      if (o.fractions) {
        if (frac.length > MAX_FRACTION_WORDS) return fail(`Fraction wording supports up to ${MAX_FRACTION_WORDS} decimal places. Switch to “digit by digit”.`);
        if (!/[1-9]/.test(frac)) body = intText;
        else {
          const numerator = frac.replace(/^0+(?=\d)/, "");
          const den = ordinalize(denominatorName(frac.length)) + (numerator === "1" ? "" : "s");
          const numText = integerWords(numerator, o);
          body = int !== "0" ? `${intText} and ${numText} ${den}` : `${numText} ${den}`;
        }
      } else {
        body = `${intText} point ${Array.from(frac).map((d) => SMALL[Number(d)]).join(" ")}`;
      }
    }
  }

  if (p.negative && !isZero) body = `${o.negative} ${body}`;
  return { ok: true, words: applyCase(body, o.letters), note };
};

/* Words to number ---------------------------------------------------- */

const SMALL_VALUES: Record<string, number> = Object.fromEntries(SMALL.map((w, i) => [w, i]));
const TENS_VALUES: Record<string, number> = Object.fromEntries(TENS.map((w, i) => [w, i * 10]).filter(([w]) => w));
const pow10 = (n: number) => BigInt(`1${"0".repeat(n)}`);
const SCALE_VALUES: Record<string, bigint> = (() => {
  const out: Record<string, bigint> = {};
  INTL_SCALES.forEach((w, i) => { if (w) out[w] = pow10(3 * i); });
  out.lakh = pow10(5); out.lac = pow10(5); out.crore = pow10(7); out.arab = pow10(9);
  out.kharab = pow10(11); out.neel = pow10(13); out.padma = pow10(15); out.shankh = pow10(17);
  return out;
})();
const ORDINAL_IRREGULAR: Record<string, string> = { first: "one", second: "two", third: "three", fifth: "five", eighth: "eight", ninth: "nine", twelfth: "twelve" };
const isNumberWord = (w: string) => w in SMALL_VALUES || w in TENS_VALUES || w === "hundred" || w in SCALE_VALUES;
const toCardinal = (w: string): string | null => {
  if (isNumberWord(w)) return w;
  const irregular = ORDINAL_IRREGULAR[w];
  if (irregular) return irregular;
  if (w.endsWith("ieth")) { const c = `${w.slice(0, -4)}y`; if (isNumberWord(c)) return c; }
  if (w.endsWith("th")) { const c = w.slice(0, -2); if (isNumberWord(c)) return c; }
  return null;
};

type WordsParse = ({ ok: true; ordinal: boolean } & Parsed) | { ok: false; error: string };
const wordsToNumber = (text: string): WordsParse => {
  const tokens = text.toLowerCase().replace(/[,\-]/g, " ").split(/\s+/).filter(Boolean);
  let negative = false;
  if (tokens[0] === "negative" || tokens[0] === "minus") { negative = true; tokens.shift(); }
  const pointAt = tokens.indexOf("point");
  const intTokens = (pointAt === -1 ? tokens : tokens.slice(0, pointAt)).filter((t) => t !== "and");
  const fracTokens = pointAt === -1 ? [] : tokens.slice(pointAt + 1);
  if (!intTokens.length && !fracTokens.length) return fail("Type a number in words, such as “one hundred twenty-three”.");

  let total = BigInt(0);
  let current = BigInt(0);
  let lastScale = BigInt(0);
  let ordinal = false;
  for (let i = 0; i < intTokens.length; i += 1) {
    let word = intTokens[i];
    const isLast = i === intTokens.length - 1;
    if ((word === "a" || word === "an") && (intTokens[i + 1] === "hundred" || intTokens[i + 1] in SCALE_VALUES)) word = "one";
    const cardinal = toCardinal(word);
    if (!cardinal) return fail(`“${intTokens[i]}” is not a number word. Check the spelling.`);
    if (cardinal !== word) {
      if (!isLast) return fail("Ordinal words like “third” can only come at the end.");
      ordinal = true;
    }
    if (cardinal in SMALL_VALUES) current += BigInt(SMALL_VALUES[cardinal]);
    else if (cardinal in TENS_VALUES) current += BigInt(TENS_VALUES[cardinal]);
    else if (cardinal === "hundred") current = (current === BigInt(0) ? BigInt(1) : current) * BigInt(100);
    else {
      const scale = SCALE_VALUES[cardinal];
      if (current === BigInt(0) && total > BigInt(0) && scale > lastScale && lastScale > BigInt(0)) { total *= scale; }
      else { total += (current === BigInt(0) ? BigInt(1) : current) * scale; current = BigInt(0); }
      lastScale = scale;
    }
  }
  total += current;

  let frac = "";
  for (const t of fracTokens) {
    const d = SMALL_VALUES[t];
    if (d === undefined || d > 9) return fail("After “point”, say each digit as a word, like “three point one four”.");
    frac += String(d);
  }
  if (pointAt !== -1 && !fracTokens.length) return fail("Say the digits after “point”, like “three point one four”.");
  return { ok: true, negative, int: total.toString(), frac, ordinal };
};

/* Formatting helpers ------------------------------------------------- */

const groupIntl = (d: string) => d.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const groupIndian = (d: string) => (d.length <= 3 ? d : `${d.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${d.slice(-3)}`);
const ordinalSuffix = (int: string) => {
  const last2 = Number(int.slice(-2));
  const last = last2 % 10;
  return last2 >= 11 && last2 <= 13 ? "th" : last === 1 ? "st" : last === 2 ? "nd" : last === 3 ? "rd" : "th";
};
const fullNumber = (p: Parsed, group: (d: string) => string) => `${p.negative && (p.int !== "0" || /[1-9]/.test(p.frac)) ? "-" : ""}${group(p.int)}${p.frac ? `.${p.frac}` : ""}`;

type Mode = "auto" | "toWords" | "toNumber";
type RunOk = { ok: true; direction: "toWords" | "toNumber"; parsed: Parsed; words: string; number: string; primary: string; note: string; ordinalInput: boolean };
type RunResult = RunOk | { ok: false; error: string } | null;

const run = (raw: string, mode: Mode, o: Opts): RunResult => {
  const text = raw.trim();
  if (!text) return null;
  const numeric = /^[+\-\u2212\u2013]?[\d.,\s_]*(e[+-]?\d+)?$/i.test(text);
  const direction = mode === "auto" ? (numeric ? "toWords" : "toNumber") : mode;
  const group = o.system === "intl" ? groupIntl : groupIndian;

  if (direction === "toWords") {
    const p = parseNumber(text);
    if (!p.ok) return p;
    const w = numberToWords(p, o);
    if (!w.ok) return w;
    return { ok: true, direction, parsed: p, words: w.words, number: fullNumber(p, group), primary: w.words, note: w.note, ordinalInput: false };
  }
  const p = wordsToNumber(text);
  if (!p.ok) return p;
  const spelled = numberToWords(p, { ...o, currency: "none", ordinal: p.ordinal && !p.frac });
  return {
    ok: true, direction, parsed: p, words: spelled.ok ? spelled.words : "", number: fullNumber(p, group),
    primary: fullNumber(p, group), note: spelled.ok ? "" : spelled.error, ordinalInput: p.ordinal,
  };
};

/* ------------------------------------------------------------------ */
/* Persistence and constants                                           */
/* ------------------------------------------------------------------ */

type Tab = "single" | "batch";
type HistoryEntry = { id: string; input: string; output: string };
type Stored = { tab: Tab; mode: Mode; opts: Opts; history: HistoryEntry[] };
const STORAGE_KEY = "number-words-pro:v2";
const BATCH_LIMIT = 500;
const BATCH_SAMPLE = "7\n21\n100\n1,250.75\n12,34,567\n1000000\n-42\n3.14159\nforty-two\none lakh twenty-three thousand";
const EXAMPLES = ["42", "1,250.75", "100000", "-17", "12,34,567", "3.14159", "1e12", "two lakh fifty thousand", "forty-second"];
const MODES: Array<{ id: Mode; label: string }> = [{ id: "auto", label: "Auto-detect" }, { id: "toWords", label: "Number to words" }, { id: "toNumber", label: "Words to number" }];
const TABS: Array<{ id: Tab; label: string }> = [{ id: "single", label: "Convert" }, { id: "batch", label: "Batch" }];
const LETTERS: Array<{ id: Letters; label: string }> = [{ id: "lower", label: "lowercase" }, { id: "sentence", label: "Sentence case" }, { id: "title", label: "Title Case" }, { id: "upper", label: "UPPERCASE" }];

const sanitizeOpts = (raw: unknown): Opts => {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);
  const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
  return {
    system: pick(r.system, ["intl", "indian"] as const, DEFAULTS.system),
    and: bool(r.and, DEFAULTS.and),
    hyphen: bool(r.hyphen, DEFAULTS.hyphen),
    negative: pick(r.negative, ["negative", "minus"] as const, DEFAULTS.negative),
    letters: pick(r.letters, ["lower", "sentence", "title", "upper"] as const, DEFAULTS.letters),
    ordinal: bool(r.ordinal, DEFAULTS.ordinal),
    currency: pick(r.currency, CURRENCY_IDS, DEFAULTS.currency),
    only: bool(r.only, DEFAULTS.only),
    fractions: bool(r.fractions, DEFAULTS.fractions),
  };
};

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function NumberToWordsConverter() {
  const [tab, setTab] = useState<Tab>("single");
  const [mode, setMode] = useState<Mode>("auto");
  const [input, setInput] = useState("");
  const [opts, setOpts] = useState<Opts>(DEFAULTS);
  const [batch, setBatch] = useState("");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [notice, setNotice] = useState("");
  const [ready, setReady] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setOpt = <K extends keyof Opts>(key: K, value: Opts[K]) => setOpts((o) => ({ ...o, [key]: value }));

  /* Restore saved settings after mount (avoids SSR/hydration mismatch). */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<Stored>;
        if (saved.tab && TABS.some((t) => t.id === saved.tab)) setTab(saved.tab);
        if (saved.mode && MODES.some((m) => m.id === saved.mode)) setMode(saved.mode);
        setOpts(sanitizeOpts(saved.opts));
        if (Array.isArray(saved.history)) {
          setHistory(saved.history.filter((h) => h && typeof h.input === "string" && typeof h.output === "string").slice(0, 8));
        }
      }
    } catch {
      /* storage unavailable: the tool still works */
    }
    setCanSpeak(typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      const data: Stored = { tab, mode, opts, history };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      /* ignore */
    }
  }, [ready, tab, mode, opts, history]);

  useEffect(() => () => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
  }, []);

  const say = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(""), 2600);
  }, []);

  const writeClipboard = useCallback(async (text: string, message: string) => {
    const failMessage = "Copy is blocked in this browser. Select the text and copy it manually.";
    try {
      await navigator.clipboard.writeText(text);
      say(message);
    } catch {
      try {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const done = document.execCommand("copy");
        document.body.removeChild(area);
        say(done ? message : failMessage);
      } catch {
        say(failMessage);
      }
    }
  }, [say]);

  const downloadText = (name: string, content: string) => {
    const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const res = useMemo(() => run(input, mode, opts), [input, mode, opts]);
  const ok = res && res.ok ? res : null;

  /* Remember successful conversions after a short pause */
  useEffect(() => {
    if (!ready || tab !== "single" || !res || !res.ok) return;
    const r = res;
    const text = input.trim();
    const timer = setTimeout(() => {
      setHistory((h) => {
        const entry: HistoryEntry = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, input: text, output: r.primary };
        return [entry, ...h.filter((x) => x.input !== text)].slice(0, 8);
      });
    }, 1000);
    return () => clearTimeout(timer);
  }, [ready, tab, res, input]);

  const speak = () => {
    if (!ok || !ok.words) return;
    try {
      const synth = window.speechSynthesis;
      if (speaking) { synth.cancel(); setSpeaking(false); return; }
      synth.cancel();
      const u = new SpeechSynthesisUtterance(ok.words);
      u.lang = opts.and ? "en-GB" : "en-US";
      u.onend = () => setSpeaking(false);
      u.onerror = () => setSpeaking(false);
      setSpeaking(true);
      synth.speak(u);
    } catch {
      setSpeaking(false);
      say("Reading aloud is not available in this browser.");
    }
  };

  const reset = () => {
    setTab("single");
    setMode("auto");
    setInput("");
    setOpts(DEFAULTS);
    setBatch("");
    setNotice("");
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    setSpeaking(false);
  };

  const preset = (id: "us" | "uk" | "in") => {
    setOpts((o) => ({ ...o, system: id === "in" ? "indian" : "intl", and: id === "uk" }));
  };
  const activePreset = opts.system === "intl" && !opts.and ? "us" : opts.system === "intl" && opts.and ? "uk" : opts.system === "indian" && !opts.and ? "in" : "";

  const onInputKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (ok) void writeClipboard(ok.primary, "Result copied.");
    }
  };

  /* Batch */
  const batchRows = useMemo(() => {
    if (tab !== "batch") return [];
    return batch.split(/\r?\n/).slice(0, BATCH_LIMIT)
      .map((line, index) => ({ index, line, res: run(line, "auto", opts) }))
      .filter((r) => r.line.trim() !== "");
  }, [tab, batch, opts]);
  const batchTotal = useMemo(() => batch.split(/\r?\n/).length, [batch]);
  const batchOk = batchRows.filter((r) => r.res && r.res.ok).length;
  const batchOutput = (r: (typeof batchRows)[number]) => (r.res && r.res.ok ? r.res.primary : "");

  /* Derived display values */
  const wordCount = ok && ok.words ? ok.words.trim().split(/\s+/).length : 0;
  const forms = ok
    ? [
        ...(ok.direction === "toNumber" && ok.words ? [{ label: "Standard spelling", text: ok.words }] : []),
        { label: "Plain digits", text: fullNumber(ok.parsed, (d) => d) },
        { label: "International grouping", text: fullNumber(ok.parsed, groupIntl) },
        { label: "Indian grouping", text: fullNumber(ok.parsed, groupIndian) },
        ...(!ok.parsed.frac ? [{ label: "Ordinal digits", text: `${ok.parsed.int}${ordinalSuffix(ok.parsed.int)}` }] : []),
      ]
    : [];

  return (
    <ToolShell title="Number to Words Converter" onReset={reset} wide>
      <style>{CSS}</style>
      <div className="nwp">
        <header className="nwp-head">
          <div>
            <h2>Numbers in words, both ways</h2>
            <p>Spell out any number up to 66 digits, write cheque amounts in seven currencies, use lakh and crore, or turn words back into digits. Everything runs in your browser.</p>
          </div>
          <span className="nwp-badge">Runs locally</span>
        </header>

        <div className="nwp-tabs" role="tablist" aria-label="Tool mode">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={t.id === tab} className={`nwp-tab${t.id === tab ? " is-active" : ""}`} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>

        {tab === "single" && (
          <div className="nwp-main">
            <section className="nwp-panel" aria-labelledby="nwp-in">
              <h3 id="nwp-in">Your value</h3>
              <p className="nwp-sub">Type digits or words. Commas, decimals, negatives and scientific notation like 1e12 all work.</p>

              <div className="nwp-seg" role="radiogroup" aria-label="Conversion direction">
                {MODES.map((m) => (
                  <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} className={`nwp-seg-btn${mode === m.id ? " is-active" : ""}`} onClick={() => setMode(m.id)}>{m.label}</button>
                ))}
              </div>

              <label className="nwp-field">
                <span>{mode === "toWords" ? "Number" : mode === "toNumber" ? "Number in words" : "Number or words"}</span>
                <textarea
                  className={`nwp-input nwp-big${res && !res.ok ? " has-error" : ""}`}
                  rows={2}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={onInputKey}
                  placeholder={mode === "toNumber" ? "e.g. one thousand two hundred fifty" : mode === "toWords" ? "e.g. 1,250.75" : "e.g. 1,250.75 or one thousand two hundred fifty"}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(res && !res.ok)}
                  aria-describedby="nwp-help"
                />
              </label>
              <p id="nwp-help" className="nwp-hint">Press Enter to copy the result. Use Shift and Enter for a new line.</p>

              <div className="nwp-chips" aria-label="Examples">
                {EXAMPLES.map((ex) => (
                  <button key={ex} type="button" className="nwp-chip" onClick={() => { setMode("auto"); setInput(ex); }}>{ex}</button>
                ))}
                <button type="button" className="nwp-chip" onClick={() => setInput("")}>Clear</button>
              </div>

              {res && !res.ok && <div className="nwp-error" role="alert"><p>{res.error}</p></div>}
            </section>

            <section className="nwp-result" aria-live="polite" aria-labelledby="nwp-out">
              <h3 id="nwp-out" className="nwp-result-title">{ok ? (ok.direction === "toWords" ? "In words" : "As a number") : "Result"}</h3>
              {ok ? (
                <>
                  <div className={`nwp-readout${ok.direction === "toNumber" ? " is-number" : ""}`}><strong>{ok.primary}</strong></div>
                  <p className="nwp-detect">
                    {ok.direction === "toWords" ? `${wordCount} ${wordCount === 1 ? "word" : "words"}, ${ok.words.length} characters.` : ok.ordinalInput ? "Read as an ordinal number." : "Read from words."}
                    {ok.note ? ` ${ok.note}` : ""}
                  </p>
                  <div className="nwp-actions">
                    <button type="button" className="nwp-btn is-primary" onClick={() => void writeClipboard(ok.primary, ok.direction === "toWords" ? "Words copied." : "Number copied.")}>{ok.direction === "toWords" ? "Copy words" : "Copy number"}</button>
                    <button type="button" className="nwp-btn" onClick={() => downloadText(ok.direction === "toWords" ? "number-in-words.txt" : "words-to-number.txt", `${input.trim()}\n${ok.primary}\n`)}>Download text</button>
                    {canSpeak && ok.words && <button type="button" className="nwp-btn" onClick={speak}>{speaking ? "Stop" : "Read aloud"}</button>}
                  </div>
                  <ul className="nwp-forms" aria-label="Other ways to write this number">
                    {forms.map((f) => (
                      <li key={f.label}>
                        <span>{f.label}</span>
                        <b>{f.text}</b>
                        <button type="button" className="nwp-mini" onClick={() => void writeClipboard(f.text, `${f.label} copied.`)} aria-label={`Copy ${f.label}`}>Copy</button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="nwp-empty">The spelled-out number, or the digits for words you type, appears here.</p>
              )}
              <p className="nwp-notice" role="status">{notice}</p>
            </section>
          </div>
        )}

        {/* Options shared by Convert and Batch */}
        <section className="nwp-panel" aria-labelledby="nwp-opt">
          <h3 id="nwp-opt">Wording options</h3>
          <div className="nwp-opts">
            <div className="nwp-field">
              <span id="nwp-style-label">Style</span>
              <div className="nwp-seg is-three" role="radiogroup" aria-labelledby="nwp-style-label">
                {([["us", "US"], ["uk", "UK"], ["in", "Indian"]] as const).map(([id, label]) => (
                  <button key={id} type="button" role="radio" aria-checked={activePreset === id} className={`nwp-seg-btn${activePreset === id ? " is-active" : ""}`} onClick={() => preset(id)}>{label}</button>
                ))}
              </div>
              <em className="nwp-fine">US: one million. UK adds “and”. Indian uses lakh and crore.</em>
            </div>

            <div className="nwp-field">
              <span id="nwp-form-label">Form</span>
              <div className="nwp-seg" role="radiogroup" aria-labelledby="nwp-form-label">
                {([[false, "Cardinal (42)"], [true, "Ordinal (42nd)"]] as const).map(([val, label]) => (
                  <button key={label} type="button" role="radio" aria-checked={opts.ordinal === val} className={`nwp-seg-btn${opts.ordinal === val ? " is-active" : ""}`} onClick={() => setOpt("ordinal", val)}>{label}</button>
                ))}
              </div>
              <em className="nwp-fine">{opts.currency !== "none" ? "Ordinals do not apply to currency amounts." : "Ordinal turns forty-two into forty-second."}</em>
            </div>

            <label className="nwp-field">
              <span>Capitalization</span>
              <select className="nwp-input" value={opts.letters} onChange={(e) => setOpt("letters", e.target.value as Letters)}>
                {LETTERS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
              </select>
            </label>

            <label className="nwp-field">
              <span>Negative numbers</span>
              <select className="nwp-input" value={opts.negative} onChange={(e) => setOpt("negative", e.target.value as Opts["negative"])}>
                <option value="negative">Say “negative”</option>
                <option value="minus">Say “minus”</option>
              </select>
            </label>

            <label className="nwp-field">
              <span>Currency</span>
              <select className="nwp-input" value={opts.currency} onChange={(e) => setOpt("currency", e.target.value as CurrencyId)}>
                <option value="none">None, plain number</option>
                {CURRENCY_IDS.filter((c): c is Exclude<CurrencyId, "none"> => c !== "none").map((c) => <option key={c} value={c}>{CURRENCIES[c].label} ({c})</option>)}
              </select>
            </label>

            <label className="nwp-field">
              <span>Decimals</span>
              <select className="nwp-input" value={opts.fractions ? "fraction" : "digits"} onChange={(e) => setOpt("fractions", e.target.value === "fraction")} disabled={opts.currency !== "none"}>
                <option value="digits">Digit by digit (three point one four)</option>
                <option value="fraction">As a fraction (fourteen hundredths)</option>
              </select>
            </label>
          </div>

          <div className="nwp-checks">
            <label className="nwp-check"><input type="checkbox" checked={opts.and} onChange={(e) => setOpt("and", e.target.checked)} /><span>Insert “and” (one hundred and five)</span></label>
            <label className="nwp-check"><input type="checkbox" checked={opts.hyphen} onChange={(e) => setOpt("hyphen", e.target.checked)} /><span>Hyphenate compounds (twenty-one)</span></label>
            <label className="nwp-check"><input type="checkbox" checked={opts.only} disabled={opts.currency === "none"} onChange={(e) => setOpt("only", e.target.checked)} /><span>Add “only” for cheques</span></label>
          </div>
          {opts.currency === "INR" && opts.system !== "indian" && (
            <p className="nwp-hint">Rupee amounts are usually written with lakh and crore. <button type="button" className="nwp-linkbtn" onClick={() => preset("in")}>Use Indian style</button></p>
          )}
        </section>

        {tab === "single" && (
          <section className="nwp-panel" aria-labelledby="nwp-hist">
            <div className="nwp-head-row">
              <h3 id="nwp-hist">Recent conversions</h3>
              {history.length > 0 && <button type="button" className="nwp-btn" onClick={() => setHistory([])}>Clear all</button>}
            </div>
            {history.length === 0 ? (
              <p className="nwp-empty-dark">Successful conversions are kept here, in this browser only, so you can return to them.</p>
            ) : (
              <ul className="nwp-history">
                {history.map((h) => (
                  <li key={h.id}>
                    <button type="button" className="nwp-hist-btn" onClick={() => { setMode("auto"); setInput(h.input); }}>
                      <span>{h.input}</span><b>{h.output}</b>
                    </button>
                    <button type="button" className="nwp-mini" onClick={() => setHistory(history.filter((x) => x.id !== h.id))} aria-label={`Remove ${h.input} from recent conversions`}>Remove</button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {tab === "batch" && (
          <section className="nwp-panel" aria-labelledby="nwp-batch">
            <h3 id="nwp-batch">Convert a list</h3>
            <p className="nwp-sub">Put one value on each line. Numbers become words and words become numbers, using the wording options above.</p>
            <label className="nwp-field">
              <span>Values, one per line</span>
              <textarea className="nwp-input nwp-area" value={batch} onChange={(e) => setBatch(e.target.value)} placeholder={"42\n1,250.75\nforty-two"} spellCheck={false} rows={7} />
            </label>
            <div className="nwp-actions is-dark">
              <button type="button" className="nwp-btn" onClick={() => setBatch(BATCH_SAMPLE)}>Load sample</button>
              <button type="button" className="nwp-btn" onClick={() => setBatch("")}>Clear</button>
              <button type="button" className="nwp-btn" disabled={batchRows.length === 0} onClick={() => void writeClipboard(batchRows.map(batchOutput).join("\n"), "Results copied, one per line.")}>Copy results</button>
              <button type="button" className="nwp-btn" disabled={batchRows.length === 0} onClick={() => void writeClipboard(batchRows.map((r) => `${r.line.trim()}\t${batchOutput(r)}`).join("\n"), "Table copied as tab-separated text.")}>Copy as table</button>
              <button type="button" className="nwp-btn" disabled={batchRows.length === 0} onClick={() => downloadText("number-words-batch.txt", `${batchRows.map((r) => `${r.line.trim()}\t${batchOutput(r)}`).join("\n")}\n`)}>Download text</button>
            </div>
            {batchTotal > BATCH_LIMIT && <p className="nwp-error"><span>Only the first {BATCH_LIMIT} lines are converted.</span></p>}
            {batchRows.length > 0 ? (
              <>
                <p className="nwp-hint" role="status">{batchOk} of {batchRows.length} lines converted{batchRows.length - batchOk > 0 ? `, ${batchRows.length - batchOk} need attention` : ""}.</p>
                <div className="nwp-table-wrap">
                  <table className="nwp-table">
                    <thead><tr><th scope="col">Line</th><th scope="col">Input</th><th scope="col">Result</th></tr></thead>
                    <tbody>
                      {batchRows.map((r) => (
                        <tr key={r.index} className={r.res && !r.res.ok ? "is-bad" : ""}>
                          <td className="nwp-dim">{r.index + 1}</td>
                          <td>{r.line.trim()}</td>
                          <td>{r.res && r.res.ok ? batchOutput(r) : <span className="nwp-bad-text">{r.res && !r.res.ok ? r.res.error : ""}</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="nwp-empty-dark">Results appear here as you type.</p>
            )}
            <p className="nwp-notice is-dark" role="status">{notice}</p>
          </section>
        )}

        <section className="nwp-panel" aria-labelledby="nwp-rules">
          <details className="nwp-details">
            <summary id="nwp-rules">How number names work</summary>
            <ul className="nwp-rule-list">
              <li>International style uses the short scale: a billion is 1,000,000,000 and a trillion is 1,000,000,000,000. Modern UK English uses the same scale.</li>
              <li>Indian style groups digits as 12,34,567 and names the groups: thousand, lakh (100,000), crore (10,000,000), arab, kharab, neel, padma and shankh.</li>
              <li>British writing adds “and” after the hundreds and before the last two digits: one thousand and five, one hundred and twenty.</li>
              <li>Decimals are read digit by digit by default, so 3.14 is three point one four. Fraction wording reads 0.25 as twenty-five hundredths.</li>
              <li>Currency amounts round to two decimal places, or to a whole number for yen. Cents, pence and paise are spelled out after “and”.</li>
              <li>Reading words back accepts hyphens, “and”, “a hundred”, ordinals like forty-second, “negative” or “minus”, and “point” for decimals.</li>
            </ul>
          </details>
        </section>
      </div>
    </ToolShell>
  );
}

/* ------------------------------------------------------------------ */
/* Styles (scoped under .nwp and adaptive to the surrounding theme)    */
/* ------------------------------------------------------------------ */

const CSS = `
.nwp{--accent:#ff5a1f;--accent-strong:#e64a14;--accent-ink:#7a2406;--surface:rgba(128,128,128,.07);--line:rgba(128,128,128,.28);--soft:rgba(128,128,128,.14);
  --surface:color-mix(in srgb,currentColor 5%,transparent);--line:color-mix(in srgb,currentColor 16%,transparent);--soft:color-mix(in srgb,currentColor 9%,transparent);
  display:grid;gap:18px;color:inherit;font-variant-numeric:tabular-nums;max-width:1040px;margin:0 auto}
.nwp *{box-sizing:border-box}
.nwp h2,.nwp h3,.nwp p,.nwp ul{margin:0}
.nwp ul{padding:0;list-style:none}
.nwp button,.nwp select,.nwp input,.nwp textarea{font:inherit;color:inherit}
.nwp :focus-visible{outline:2px solid var(--accent);outline-offset:2px}

.nwp-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
.nwp-head h2{font-size:clamp(1.35rem,2.4vw,1.75rem);font-weight:700;letter-spacing:-.02em;line-height:1.15}
.nwp-head p{margin-top:6px;opacity:.7;max-width:66ch;line-height:1.5}
.nwp-badge{flex:none;padding:5px 12px;border-radius:999px;border:1px solid var(--accent-strong);color:var(--accent-strong);font-size:.8rem;font-weight:600}

.nwp-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
.nwp-tab{min-height:48px;padding:9px 10px;border:1px solid var(--line);border-radius:12px;background:transparent;cursor:pointer;font-weight:550;transition:background .15s,border-color .15s}
.nwp-tab:hover{border-color:var(--accent);background:var(--soft)}
.nwp-tab.is-active{background:var(--accent);border-color:var(--accent);color:#fff;font-weight:700;box-shadow:0 6px 16px -8px var(--accent)}

.nwp-main{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:18px;align-items:stretch}
.nwp-panel{border:1px solid var(--line);border-radius:14px;padding:20px;background:var(--surface);display:grid;gap:12px;align-content:start;min-width:0}
.nwp-panel h3{font-size:1.05rem;font-weight:650}
.nwp-sub{opacity:.65;font-size:.9rem;line-height:1.45}
.nwp-hint{font-size:.82rem;opacity:.7;line-height:1.45}
.nwp-fine{font-style:normal;font-size:.78rem;font-weight:400;opacity:.6;line-height:1.35}
.nwp-empty-dark{opacity:.7;line-height:1.5}
.nwp-head-row{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}

.nwp-seg{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:1px solid var(--line);border-radius:12px;padding:3px;gap:3px}
.nwp-seg.is-three{grid-template-columns:repeat(3,minmax(0,1fr))}
.nwp-field .nwp-seg:not(.is-three){grid-template-columns:repeat(2,minmax(0,1fr))}
.nwp-seg-btn{padding:8px 6px;border:0;border-radius:9px;background:transparent;cursor:pointer;font-size:.85rem;font-weight:550;transition:background .15s}
.nwp-seg-btn:hover{background:var(--soft)}
.nwp-seg-btn.is-active{background:var(--accent-strong);color:#fff;font-weight:700}

.nwp-field{display:grid;gap:6px;font-size:.88rem;font-weight:550;min-width:0;align-content:start}
.nwp-input{width:100%;min-height:44px;padding:9px 12px;border:1px solid var(--line);border-radius:10px;background:transparent;transition:border-color .15s,box-shadow .15s}
.nwp-input:hover:not(:disabled){border-color:color-mix(in srgb,currentColor 35%,transparent)}
.nwp-input:focus{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 25%,transparent);outline:none}
.nwp-input:disabled{opacity:.5;cursor:not-allowed}
.nwp-input option{background:Canvas;color:CanvasText}
.nwp-input.has-error{border-color:#dc2626;box-shadow:0 0 0 3px rgba(220,38,38,.18)}
.nwp-big{font-size:1.35rem;font-weight:650;min-height:84px;letter-spacing:-.01em;resize:vertical;line-height:1.35}
.nwp-area{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.95rem;resize:vertical;min-height:140px;line-height:1.5}

.nwp-chips{display:flex;flex-wrap:wrap;gap:8px}
.nwp-chip{padding:6px 12px;border:1px solid var(--line);border-radius:999px;background:transparent;cursor:pointer;font-size:.88rem;transition:background .15s,border-color .15s}
.nwp-chip:hover{background:var(--soft);border-color:var(--accent)}

.nwp-error{padding:10px 12px;border-radius:10px;border:1px solid rgba(220,38,38,.5);background:rgba(220,38,38,.1);color:#dc2626;font-size:.9rem;line-height:1.45}

.nwp-result{border-radius:14px;padding:22px;background-color:var(--accent-strong);color:#fff;display:grid;gap:12px;align-content:start;min-width:0;
  background-image:linear-gradient(0deg,rgba(255,255,255,.07) 1px,transparent 1px);background-size:100% 18px}
.nwp .nwp-result,.nwp .nwp-result h3,.nwp .nwp-result p,.nwp .nwp-result span,.nwp .nwp-result strong,.nwp .nwp-result b{color:#fff}
.nwp-result-title{font-size:1rem;font-weight:600;opacity:.95}
.nwp-readout{min-width:0}
.nwp-readout strong{display:block;font-size:clamp(1.35rem,3.2vw,2.05rem);font-weight:700;letter-spacing:-.01em;line-height:1.3;overflow-wrap:anywhere}
.nwp-readout.is-number strong{font-size:clamp(1.8rem,5vw,3rem);line-height:1.1;letter-spacing:-.02em}
.nwp-detect{font-size:.88rem;opacity:.95;line-height:1.4;min-height:1.2em}
.nwp-empty{opacity:.9;line-height:1.5}
.nwp-notice{min-height:1.3em;font-size:.88rem;font-weight:600}
.nwp-notice.is-dark{color:var(--accent-strong)}

.nwp-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:2px}
.nwp-btn{padding:9px 14px;min-height:40px;border:1px solid var(--line);border-radius:10px;background:transparent;cursor:pointer;font-weight:550;transition:background .15s,border-color .15s,opacity .15s}
.nwp-btn:hover:not(:disabled){background:var(--soft);border-color:var(--accent)}
.nwp-btn:disabled{opacity:.45;cursor:not-allowed}
.nwp .nwp-result .nwp-btn{border-color:rgba(255,255,255,.55);color:#fff}
.nwp .nwp-result .nwp-btn:hover{background:rgba(255,255,255,.18);border-color:#fff}
.nwp .nwp-result .nwp-btn.is-primary{background:#fff;color:var(--accent-ink);border-color:#fff}
.nwp .nwp-result .nwp-btn.is-primary:hover{background:rgba(255,255,255,.9);color:var(--accent-ink)}
.nwp-result :focus-visible{outline-color:#fff}

.nwp-forms{display:grid;gap:6px;margin-top:4px}
.nwp-forms li{display:grid;grid-template-columns:minmax(0,9.5rem) minmax(0,1fr) auto;gap:12px;align-items:center;padding:8px 10px;border-radius:10px;background:rgba(0,0,0,.14)}
.nwp-forms span{font-size:.85rem;opacity:.9}
.nwp-forms b{font-weight:650;overflow-wrap:anywhere;text-align:right;line-height:1.35}
.nwp .nwp-result .nwp-mini{border-color:rgba(255,255,255,.5);color:#fff}
.nwp .nwp-result .nwp-mini:hover{background:rgba(255,255,255,.18);border-color:#fff}
.nwp-mini{padding:5px 10px;border:1px solid var(--line);border-radius:8px;background:transparent;cursor:pointer;font-size:.8rem}
.nwp-mini:hover{background:var(--soft);border-color:var(--accent)}

.nwp-opts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px 16px}
.nwp-checks{display:flex;flex-wrap:wrap;gap:10px 22px;padding-top:4px}
.nwp-check{display:flex;align-items:center;gap:8px;font-size:.88rem;font-weight:550;cursor:pointer}
.nwp-check input{width:18px;height:18px;accent-color:var(--accent)}
.nwp-check:has(input:disabled){opacity:.5;cursor:not-allowed}
.nwp-linkbtn{padding:0;border:0;background:none;cursor:pointer;color:var(--accent-strong);font-weight:650;text-decoration:underline}

.nwp-table-wrap{border:1px solid var(--line);border-radius:10px;overflow:hidden}
.nwp-table{width:100%;border-collapse:collapse;table-layout:fixed}
.nwp-table th:first-child,.nwp-table td:first-child{width:56px}
.nwp-table th,.nwp-table td{padding:10px 14px;text-align:left;border-bottom:1px solid var(--line);overflow-wrap:anywhere;vertical-align:top}
.nwp-table tbody tr:last-child td{border-bottom:0}
.nwp-table th{font-size:.82rem;font-weight:600;background:var(--surface);opacity:.8}
.nwp-dim{opacity:.55}
.nwp-table tr.is-bad{background:rgba(220,38,38,.07)}
.nwp-bad-text{color:#dc2626;font-size:.85rem}

.nwp-history{display:grid;gap:8px}
.nwp-history li{display:flex;gap:8px;align-items:stretch}
.nwp-hist-btn{flex:1;min-width:0;display:flex;justify-content:space-between;gap:16px;align-items:center;padding:10px 14px;border:1px solid var(--line);border-radius:10px;background:transparent;cursor:pointer;text-align:left}
.nwp-hist-btn:hover{background:var(--soft);border-color:var(--accent)}
.nwp-hist-btn span{overflow-wrap:anywhere;flex:0 1 38%}
.nwp-hist-btn b{overflow-wrap:anywhere;text-align:right;font-weight:600;flex:1 1 auto}

.nwp-details summary{cursor:pointer;font-weight:650;font-size:1.05rem;padding:2px 0}
.nwp-rule-list{display:grid;gap:8px;line-height:1.5;font-size:.92rem;margin-top:14px}
.nwp-rule-list li{padding-left:16px;position:relative}
.nwp-rule-list li::before{content:"";position:absolute;left:0;top:.6em;width:6px;height:6px;border-radius:50%;background:var(--accent)}

@media (max-width:900px){.nwp-opts{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:820px){
  .nwp-main{grid-template-columns:1fr}
  .nwp-head{flex-direction:column}
}
@media (max-width:560px){
  .nwp-opts{grid-template-columns:1fr}
  .nwp-seg{grid-template-columns:1fr}
  .nwp-seg.is-three,.nwp-field .nwp-seg:not(.is-three){grid-template-columns:repeat(3,minmax(0,1fr))}
  .nwp-field .nwp-seg:not(.is-three){grid-template-columns:repeat(2,minmax(0,1fr))}
  .nwp-forms li{grid-template-columns:minmax(0,1fr) auto}
  .nwp-forms li b{grid-column:1 / -1;grid-row:2;text-align:left}
  .nwp-hist-btn{flex-direction:column;align-items:flex-start;gap:4px}
  .nwp-hist-btn b{text-align:left}
}
@media (prefers-reduced-motion:reduce){.nwp *{transition:none!important}}
`;