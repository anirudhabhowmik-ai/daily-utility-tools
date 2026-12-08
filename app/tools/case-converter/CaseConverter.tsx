"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type SplitMode = "auto" | "whitespace" | "custom";
type CaseGroup = "display" | "code" | "utility";

type CaseVariant = {
  id: string;
  label: string;
  value: string;
  hint: string;
  group: CaseGroup;
};

type ConvertOptions = {
  locale: string;
  splitMode: SplitMode;
  customDelimiters: string;
  capitalizeSmallWords: boolean;
  preserveCaps: boolean;
};

type ToastState = { text: string; tone: "ok" | "error"; key: number } | null;

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const FAVORITES_KEY = "case-converter:favorites:v1";

const GROUP_LABELS: Record<CaseGroup, string> = {
  display: "Display",
  code: "Code",
  utility: "Utility",
};

const SMALL_WORDS = new Set([
  "a", "an", "and", "as", "at", "but", "by", "en", "for", "from", "if", "in",
  "into", "nor", "of", "off", "on", "onto", "or", "over", "per", "so", "the",
  "to", "up", "via", "vs", "with", "yet",
]);

const SAMPLE_TEXT = `The QUICK brown fox jumps over the lazy dog. JavaScript's camelCase, snake_case and kebab-case naming conventions keep APIs readable! naïve café — İstanbul, TÜRKİYE. NASA and the EU agree: “HTTPServer v2.0” needs a better name.`;

const LOCALES: { value: string; label: string }[] = [
  { value: "", label: "Browser default" },
  { value: "en", label: "English (en)" },
  { value: "tr", label: "Turkish (tr) — i → İ" },
  { value: "az", label: "Azerbaijani (az)" },
  { value: "lt", label: "Lithuanian (lt)" },
  { value: "el", label: "Greek (el)" },
  { value: "de", label: "German (de)" },
  { value: "nl", label: "Dutch (nl)" },
  { value: "fr", label: "French (fr)" },
  { value: "es", label: "Spanish (es)" },
  { value: "pt", label: "Portuguese (pt)" },
  { value: "ru", label: "Russian (ru)" },
  { value: "uk", label: "Ukrainian (uk)" },
  { value: "ar", label: "Arabic (ar)" },
  { value: "hi", label: "Hindi (hi)" },
  { value: "ja", label: "Japanese (ja)" },
  { value: "zh", label: "Chinese (zh)" },
];

/* ------------------------------------------------------------------ */
/*  Text helpers                                                       */
/* ------------------------------------------------------------------ */

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");

const toUpper = (value: string, locale: string) =>
  locale ? value.toLocaleUpperCase(locale) : value.toLocaleUpperCase();

const toLower = (value: string, locale: string) =>
  locale ? value.toLocaleLowerCase(locale) : value.toLocaleLowerCase();

function capitalizeFirst(value: string, locale: string) {
  const chars = Array.from(value);
  if (!chars.length) return value;
  return toUpper(chars[0], locale) + chars.slice(1).join("");
}

const stripDiacritics = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "");

/* ------------------------------------------------------------------ */
/*  Word detection                                                     */
/* ------------------------------------------------------------------ */

function splitIntoWords(input: string, options: ConvertOptions): string[] {
  const source = input.normalize("NFC");
  if (!source.trim()) return [];

  let chunks: string[] = [];

  if (options.splitMode === "whitespace") {
    chunks = source.split(/\s+/u).filter(Boolean);
  } else if (options.splitMode === "custom") {
    const delimiters = Array.from(new Set(Array.from(options.customDelimiters))).filter(
      (char) => char.trim().length > 0,
    );
    if (delimiters.length) {
      const pattern = new RegExp(delimiters.map(escapeRegExp).join("|"), "gu");
      chunks = source.split(pattern).filter(Boolean);
    } else {
      chunks = source.split(/\s+/u).filter(Boolean);
    }
  } else {
    chunks = source.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  }

  const words: string[] = [];

  for (const chunk of chunks) {
    const parts =
      options.splitMode === "auto"
        ? chunk
            .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
            .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, "$1 $2")
            .split(" ")
        : [chunk];

    for (const part of parts) {
      const cleaned = part.replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
      if (cleaned) words.push(cleaned);
    }
  }

  return words;
}

/* ------------------------------------------------------------------ */
/*  Case transforms                                                    */
/* ------------------------------------------------------------------ */

function titleCase(input: string, options: ConvertOptions, capitalizeAll: boolean): string {
  const words = input.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  if (!words.length) return input;

  let index = 0;

  return input.replace(/[\p{L}\p{M}\p{N}]+/gu, (word) => {
    const position = index++;
    const lowered = toLower(word, options.locale);
    const isEdge = position === 0 || position === words.length - 1;

    if (
      options.preserveCaps &&
      word.length > 1 &&
      word === toUpper(word, options.locale) &&
      word !== lowered
    ) {
      return word;
    }

    if (!capitalizeAll && !isEdge && !options.capitalizeSmallWords && SMALL_WORDS.has(lowered)) {
      return lowered;
    }

    return capitalizeFirst(lowered, options.locale);
  });
}

function sentenceCase(input: string, options: ConvertOptions): string {
  const lowered = toLower(input, options.locale);
  let pending = true;
  const output: string[] = [];

  for (const char of lowered) {
    if (pending && /[\p{L}\p{N}]/u.test(char)) {
      output.push(toUpper(char, options.locale));
      pending = false;
      continue;
    }
    output.push(char);
    if (/[.!?…]/u.test(char) || char === "\n") pending = true;
  }

  return output.join("");
}

function capitalizeLines(input: string, options: ConvertOptions): string {
  return input
    .split(/\r?\n/)
    .map((line) =>
      line.replace(
        /^(\s*)([\p{L}])/u,
        (_match, space: string, char: string) => space + toUpper(char, options.locale),
      ),
    )
    .join("\n");
}

function alternatingLetters(input: string, options: ConvertOptions): string {
  let index = 0;
  return Array.from(input)
    .map((char) => {
      const upperChar = toUpper(char, options.locale);
      const lowerChar = toLower(char, options.locale);
      if (upperChar === lowerChar) return char;
      return index++ % 2 === 0 ? upperChar : lowerChar;
    })
    .join("");
}

function alternatingWords(input: string, options: ConvertOptions): string {
  let index = 0;
  return input.replace(/[\p{L}\p{M}\p{N}]+/gu, (word) =>
    index++ % 2 === 0 ? toLower(word, options.locale) : toUpper(word, options.locale),
  );
}

function swapCase(input: string, options: ConvertOptions): string {
  return Array.from(input)
    .map((char) => {
      const upperChar = toUpper(char, options.locale);
      const lowerChar = toLower(char, options.locale);
      if (upperChar === lowerChar) return char;
      return char === upperChar ? lowerChar : upperChar;
    })
    .join("");
}

function sortLines(input: string, direction: 1 | -1, locale: string): string {
  const collator = new Intl.Collator(locale || undefined, { sensitivity: "base", numeric: true });
  return input
    .split(/\r?\n/)
    .sort((a, b) => direction * collator.compare(a, b))
    .join("\n");
}

function dedupeLines(input: string): string {
  const seen = new Set<string>();
  return input
    .split(/\r?\n/)
    .filter((line) => {
      if (seen.has(line)) return false;
      seen.add(line);
      return true;
    })
    .join("\n");
}

/* ------------------------------------------------------------------ */
/*  Variant builder                                                    */
/* ------------------------------------------------------------------ */

function buildVariants(input: string, options: ConvertOptions): CaseVariant[] {
  if (!input.trim()) return [];

  const { locale } = options;
  const words = splitIntoWords(input, options);
  const lowerWords = words.map((word) => toLower(word, locale));
  const upperWords = words.map((word) => toUpper(word, locale));
  const capitalized = lowerWords.map((word) => capitalizeFirst(word, locale));

  const camel = lowerWords
    .map((word, index) => (index === 0 ? word : capitalized[index]))
    .join("");
  const pascal = capitalized.join("");
  const snake = lowerWords.join("_");
  const constant = upperWords.join("_");
  const kebab = lowerWords.join("-");
  const train = capitalized.join("-");
  const dot = lowerWords.join(".");
  const path = lowerWords.join("/");
  const flat = lowerWords.join("");
  const slug = lowerWords.map(stripDiacritics).join("-");

  const trimmed = input.trim();
  const reverseText = Array.from(input).reverse().join("");
  const reverseWords = trimmed ? trimmed.split(/\s+/).reverse().join(" ") : "";

  return [
    /* ---------------- Display ---------------- */
    {
      id: "upper",
      label: "UPPERCASE",
      value: toUpper(input, locale),
      hint: "Every letter uppercase · original spacing kept",
      group: "display",
    },
    {
      id: "lower",
      label: "lowercase",
      value: toLower(input, locale),
      hint: "Every letter lowercase · original spacing kept",
      group: "display",
    },
    {
      id: "title",
      label: "Title Case",
      value: titleCase(input, options, true),
      hint: "Every word capitalised, punctuation preserved",
      group: "display",
    },
    {
      id: "title-ap",
      label: "Title Case (AP style)",
      value: titleCase(input, options, false),
      hint: "Short articles & prepositions stay lowercase",
      group: "display",
    },
    {
      id: "sentence",
      label: "Sentence case",
      value: sentenceCase(input, options),
      hint: "Capitalises the start of every sentence and line",
      group: "display",
    },
    {
      id: "capitalize-lines",
      label: "Capitalize lines",
      value: capitalizeLines(input, options),
      hint: "First letter of each line is uppercased",
      group: "display",
    },
    {
      id: "alternating-letters",
      label: "aLtErNaTiNg cAsE",
      value: alternatingLetters(input, options),
      hint: "Alternates cased letters · punctuation ignored",
      group: "display",
    },
    {
      id: "alternating-words",
      label: "Alternating Word Case",
      value: alternatingWords(input, options),
      hint: "Alternates lowercase and UPPERCASE words",
      group: "display",
    },
    {
      id: "swap",
      label: "InVeRsE cAsE",
      value: swapCase(input, options),
      hint: "Swaps the case of every letter",
      group: "display",
    },

    /* ---------------- Code ---------------- */
    {
      id: "camel",
      label: "camelCase",
      value: camel,
      hint: "First word lowercase, following words capitalised",
      group: "code",
    },
    {
      id: "pascal",
      label: "PascalCase",
      value: pascal,
      hint: "Every detected word starts with a capital",
      group: "code",
    },
    {
      id: "snake",
      label: "snake_case",
      value: snake,
      hint: "Lowercase words joined with underscores",
      group: "code",
    },
    {
      id: "constant",
      label: "CONSTANT_CASE",
      value: constant,
      hint: "Uppercase words joined with underscores",
      group: "code",
    },
    {
      id: "kebab",
      label: "kebab-case",
      value: kebab,
      hint: "Lowercase words joined with hyphens",
      group: "code",
    },
    {
      id: "train",
      label: "Train-Case",
      value: train,
      hint: "Capitalised words joined with hyphens",
      group: "code",
    },
    {
      id: "dot",
      label: "dot.case",
      value: dot,
      hint: "Lowercase words joined with dots",
      group: "code",
    },
    {
      id: "path",
      label: "path/case",
      value: path,
      hint: "Lowercase words joined with slashes",
      group: "code",
    },
    {
      id: "flat",
      label: "flatcase",
      value: flat,
      hint: "Lowercase words joined with no separator",
      group: "code",
    },

    /* ---------------- Utility ---------------- */
    {
      id: "slug",
      label: "URL slug",
      value: slug,
      hint: "Accent-free, lowercase, hyphen separated",
      group: "utility",
    },
    {
      id: "no-linebreaks",
      label: "Remove line breaks",
      value: input.replace(/\s*[\r\n]+\s*/g, " ").trim(),
      hint: "Joins every line into a single paragraph",
      group: "utility",
    },
    {
      id: "collapse",
      label: "Collapse whitespace",
      value: input.replace(/\s+/g, " ").trim(),
      hint: "Trims and reduces repeated spaces",
      group: "utility",
    },
    {
      id: "trim-lines",
      label: "Trim lines",
      value: input.split(/\r?\n/).map((line) => line.trim()).join("\n"),
      hint: "Removes leading and trailing spaces per line",
      group: "utility",
    },
    {
      id: "drop-empty",
      label: "Remove empty lines",
      value: input.split(/\r?\n/).filter((line) => line.trim().length > 0).join("\n"),
      hint: "Drops blank lines while keeping order",
      group: "utility",
    },
    {
      id: "sort-asc",
      label: "Sort lines A → Z",
      value: sortLines(input, 1, locale),
      hint: "Locale-aware ascending sort",
      group: "utility",
    },
    {
      id: "sort-desc",
      label: "Sort lines Z → A",
      value: sortLines(input, -1, locale),
      hint: "Locale-aware descending sort",
      group: "utility",
    },
    {
      id: "dedupe",
      label: "Remove duplicate lines",
      value: dedupeLines(input),
      hint: "Keeps the first occurrence of each line",
      group: "utility",
    },
    {
      id: "reverse-text",
      label: "Reverse text",
      value: reverseText,
      hint: "Reverses every Unicode code point",
      group: "utility",
    },
    {
      id: "reverse-words",
      label: "Reverse word order",
      value: reverseWords,
      hint: "Keeps the words, flips their sequence",
      group: "utility",
    },
    {
      id: "strip-accents",
      label: "Remove accents",
      value: stripDiacritics(input),
      hint: "Café → Cafe, naïve → naive, İ → I",
      group: "utility",
    },
  ];
}

/* ------------------------------------------------------------------ */
/*  Clipboard helper                                                   */
/* ------------------------------------------------------------------ */

async function writeClipboard(value: string) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      /* fall through to legacy path */
    }
  }

  const area = document.createElement("textarea");
  area.value = value;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "-1000px";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();

  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }

  document.body.removeChild(area);

  if (!ok) throw new Error("Clipboard access is unavailable in this browser.");
}

/* ------------------------------------------------------------------ */
/*  Icons                                                              */
/* ------------------------------------------------------------------ */

type IconName =
  | "copy"
  | "check"
  | "download"
  | "star"
  | "search"
  | "sparkles"
  | "paste"
  | "x"
  | "wand"
  | "reuse"
  | "layers";

function Icon({ name, size = 15 }: { name: IconName; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    focusable: false,
  };

  switch (name) {
    case "copy":
      return (
        <svg {...common}>
          <rect x="9" y="9" width="11" height="11" rx="2.5" />
          <path d="M5.5 15.5V6A2.5 2.5 0 0 1 8 3.5h9" />
        </svg>
      );
    case "check":
      return (
        <svg {...common}>
          <path d="M20 6 9 17l-5-5" />
        </svg>
      );
    case "download":
      return (
        <svg {...common}>
          <path d="M12 3v12" />
          <path d="m7 10 5 5 5-5" />
          <path d="M4 20h16" />
        </svg>
      );
    case "star":
      return (
        <svg {...common}>
          <path d="m12 3.6 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8Z" />
        </svg>
      );
    case "search":
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.2-3.2" />
        </svg>
      );
    case "sparkles":
      return (
        <svg {...common}>
          <path d="M12 3v3.5M12 17.5V21M3 12h3.5M17.5 12H21" />
          <path d="M5.6 5.6l2.4 2.4M16 16l2.4 2.4M18.4 5.6 16 8M8 16l-2.4 2.4" />
        </svg>
      );
    case "paste":
      return (
        <svg {...common}>
          <rect x="6" y="4" width="12" height="17" rx="2.5" />
          <path d="M9.5 4V3h5v1" />
          <path d="M9.5 10h5M9.5 14h5M9.5 18h3" />
        </svg>
      );
    case "x":
      return (
        <svg {...common}>
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      );
    case "wand":
      return (
        <svg {...common}>
          <path d="m4 20 9.5-9.5" />
          <path d="M14.5 3.5v3M17 5h-3M19 9.5v3M20.5 11h-3M4.5 8.5 6 10" />
        </svg>
      );
    case "reuse":
      return (
        <svg {...common}>
          <path d="M9 14 4 9l5-5" />
          <path d="M4 9h10a6 6 0 0 1 6 6v4" />
        </svg>
      );
    case "layers":
      return (
        <svg {...common}>
          <path d="m12 3 8 4.5-8 4.5-8-4.5L12 3Z" />
          <path d="m4 12 8 4.5 8-4.5" />
          <path d="m4 16.5 8 4.5 8-4.5" />
        </svg>
      );
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ */
/*  Styles                                                             */
/* ------------------------------------------------------------------ */

const styles = `
.ccv {
  --cc-orange: #ff5a1f;
  --cc-orange-deep: #e64a14;
  --cc-orange-tint: #fff3ee;
  --cc-orange-ring: rgba(255, 90, 31, 0.25);
  --cc-ink: #0f172a;
  --cc-body: #475569;
  --cc-muted: #7c8798;
  --cc-line: #e8ecf2;
  --cc-line-strong: #d8dee9;
  --cc-surface: #ffffff;
  --cc-surface-alt: #f8fafc;
  --cc-radius-lg: 18px;
  --cc-radius-md: 13px;
  --cc-shadow-sm: 0 1px 2px rgba(15, 23, 42, 0.06);
  --cc-shadow-md: 0 2px 6px -2px rgba(15, 23, 42, 0.08), 0 18px 40px -30px rgba(15, 23, 42, 0.45);
  display: grid;
  gap: 16px;
  color: var(--cc-ink);
  font-size: 14px;
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
.ccv *, .ccv *::before, .ccv *::after { box-sizing: border-box; }
.ccv button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; }
.ccv input, .ccv select, .ccv textarea { font: inherit; color: inherit; }
.ccv h2, .ccv h3, .ccv h4, .ccv p { margin: 0; }
.ccv svg { flex: none; }

/* ---------- hero ---------- */
.ccv-hero {
  position: relative;
  overflow: hidden;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  padding: 20px 22px;
  border-radius: var(--cc-radius-lg);
  border: 1px solid rgba(255, 90, 31, 0.18);
  background:
    radial-gradient(120% 170% at 0% 0%, rgba(255, 90, 31, 0.13), transparent 58%),
    radial-gradient(120% 170% at 100% 0%, rgba(230, 74, 20, 0.11), transparent 58%),
    linear-gradient(180deg, #fffdfc, #fff7f3);
  box-shadow: var(--cc-shadow-md);
}
.ccv-hero::after {
  content: "";
  position: absolute;
  width: 280px;
  height: 280px;
  right: -90px;
  top: -140px;
  background: radial-gradient(circle, rgba(255, 90, 31, 0.22), transparent 68%);
  pointer-events: none;
}
.ccv-hero-main { position: relative; z-index: 1; display: grid; gap: 6px; max-width: 620px; }
.ccv-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: fit-content;
  padding: 4px 10px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--cc-orange-deep);
  background: rgba(255, 255, 255, 0.85);
  border: 1px solid rgba(255, 90, 31, 0.22);
}
.ccv-hero-title {
  font-size: clamp(18px, 2.1vw, 22px);
  font-weight: 750;
  letter-spacing: -0.015em;
  line-height: 1.25;
}
.ccv-hero-sub { font-size: 13px; color: var(--cc-body); }
.ccv-hero-stats { position: relative; z-index: 1; display: flex; flex-wrap: wrap; gap: 8px; }
.ccv-stat {
  display: grid;
  gap: 1px;
  min-width: 78px;
  padding: 8px 13px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.82);
  border: 1px solid rgba(255, 90, 31, 0.14);
  box-shadow: var(--cc-shadow-sm);
}
.ccv-stat b { font-size: 15px; font-weight: 700; font-variant-numeric: tabular-nums; }
.ccv-stat span {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--cc-muted);
}

/* ---------- layout ---------- */
.ccv-grid {
  display: grid;
  grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
  gap: 16px;
  align-items: start;
}
.ccv-panel {
  background: var(--cc-surface);
  border: 1px solid var(--cc-line);
  border-radius: var(--cc-radius-lg);
  box-shadow: var(--cc-shadow-md);
  overflow: hidden;
  min-width: 0;
}
.ccv-panel-left { position: sticky; top: 16px; }
.ccv-panel-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 13px 16px;
  border-bottom: 1px solid var(--cc-line);
  background: linear-gradient(180deg, #ffffff, #fcfdff);
}
.ccv-head-text { display: flex; align-items: center; gap: 10px; min-width: 0; }
.ccv-head-text h3 { font-size: 13.5px; font-weight: 700; letter-spacing: -0.01em; }
.ccv-head-text p { font-size: 11.5px; color: var(--cc-muted); }
.ccv-head-icon {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: 10px;
  color: #fff;
  background: linear-gradient(135deg, var(--cc-orange), var(--cc-orange-deep));
  box-shadow: 0 8px 16px -10px rgba(230, 74, 20, 0.9);
}
.ccv-head-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.ccv-panel-body { padding: 16px; display: grid; gap: 14px; }

/* ---------- buttons ---------- */
.ccv-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  border-radius: 10px;
  border: 1px solid var(--cc-line-strong);
  background: #fff;
  font-size: 12.5px;
  font-weight: 650;
  white-space: nowrap;
  transition: background 0.16s, border-color 0.16s, color 0.16s, box-shadow 0.16s, transform 0.12s;
}
.ccv-btn:hover:not(:disabled) {
  border-color: rgba(255, 90, 31, 0.45);
  color: var(--cc-orange-deep);
  background: var(--cc-orange-tint);
}
.ccv-btn:active:not(:disabled) { transform: translateY(1px); }
.ccv-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.ccv-btn-primary {
  border-color: transparent;
  color: #fff;
  background: linear-gradient(135deg, var(--cc-orange), var(--cc-orange-deep));
  box-shadow: 0 10px 20px -12px rgba(230, 74, 20, 0.95), inset 0 1px 0 rgba(255, 255, 255, 0.25);
}
.ccv-btn-primary:hover:not(:disabled) {
  color: #fff;
  border-color: transparent;
  background: linear-gradient(135deg, #ff6c37, var(--cc-orange-deep));
  box-shadow: 0 14px 26px -12px rgba(230, 74, 20, 0.95);
}

/* ---------- fields ---------- */
.ccv-textarea {
  width: 100%;
  height: 300px;
  min-height: 300px;
  resize: vertical;
  padding: 13px 15px;
  border-radius: var(--cc-radius-md);
  border: 1px solid var(--cc-line-strong);
  background: var(--cc-surface-alt);
  font-size: 14.5px;
  line-height: 1.6;
  outline: none;
  transition: border-color 0.18s, box-shadow 0.18s, background 0.18s;
}
.ccv-textarea::placeholder { color: #9aa4b2; }
.ccv-textarea:focus {
  background: #fff;
  border-color: var(--cc-orange);
  box-shadow: 0 0 0 4px var(--cc-orange-ring);
}
.ccv-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 11.5px;
  color: var(--cc-muted);
}
.ccv-metrics span {
  padding: 4px 9px;
  border-radius: 999px;
  background: var(--cc-surface-alt);
  border: 1px solid var(--cc-line);
}
.ccv-metrics b { color: var(--cc-ink); font-variant-numeric: tabular-nums; }

.ccv-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.ccv-field { display: grid; gap: 5px; min-width: 0; }
.ccv-field-wide { grid-column: 1 / -1; }
.ccv-label {
  font-size: 10.5px;
  font-weight: 750;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: var(--cc-muted);
}
.ccv-input, .ccv-select {
  width: 100%;
  padding: 9px 11px;
  border-radius: 10px;
  border: 1px solid var(--cc-line-strong);
  background: #fff;
  font-size: 13px;
  outline: none;
  transition: border-color 0.18s, box-shadow 0.18s;
}
.ccv-input:focus, .ccv-select:focus {
  border-color: var(--cc-orange);
  box-shadow: 0 0 0 3px var(--cc-orange-ring);
}
.ccv-select {
  appearance: none;
  -webkit-appearance: none;
  padding-right: 32px;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='%237c8798' stroke-width='1.9' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 8l4 4 4-4'/%3E%3C/svg%3E");
  background-repeat: no-repeat;
  background-position: right 10px center;
  background-size: 16px;
  cursor: pointer;
}

/* ---------- switches ---------- */
.ccv-switches { display: grid; gap: 8px; }
.ccv-switch {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 11px;
  border: 1px solid var(--cc-line);
  background: var(--cc-surface-alt);
  cursor: pointer;
  transition: border-color 0.16s, background 0.16s;
}
.ccv-switch:hover { border-color: rgba(255, 90, 31, 0.35); background: #fff; }
.ccv-switch input { position: absolute; opacity: 0; width: 0; height: 0; }
.ccv-switch-track {
  position: relative;
  flex: none;
  width: 36px;
  height: 21px;
  margin-top: 1px;
  border-radius: 999px;
  background: #dfe4ec;
  transition: background 0.18s;
}
.ccv-switch-track::after {
  content: "";
  position: absolute;
  top: 3px;
  left: 3px;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(16, 24, 40, 0.32);
  transition: transform 0.18s;
}
.ccv-switch input:checked + .ccv-switch-track {
  background: linear-gradient(135deg, var(--cc-orange), var(--cc-orange-deep));
}
.ccv-switch input:checked + .ccv-switch-track::after { transform: translateX(15px); }
.ccv-switch input:focus-visible + .ccv-switch-track { box-shadow: 0 0 0 4px var(--cc-orange-ring); }
.ccv-switch-text { display: grid; gap: 1px; font-size: 12.5px; line-height: 1.4; }
.ccv-switch-text b { font-weight: 650; }
.ccv-switch-text small { color: var(--cc-muted); font-size: 11px; }

/* ---------- results toolbar ---------- */
.ccv-results-toolbar { display: grid; gap: 10px; }
.ccv-search { position: relative; display: flex; align-items: center; }
.ccv-search svg { position: absolute; left: 11px; color: var(--cc-muted); pointer-events: none; }
.ccv-search .ccv-input { padding-left: 33px; padding-right: 32px; }
.ccv-search-clear {
  position: absolute;
  right: 6px;
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 7px;
  color: var(--cc-muted);
}
.ccv-search-clear:hover { background: var(--cc-orange-tint); color: var(--cc-orange-deep); }
.ccv-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.ccv-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--cc-line-strong);
  background: #fff;
  font-size: 12px;
  font-weight: 650;
  color: var(--cc-body);
  transition: all 0.16s;
}
.ccv-chip:hover { border-color: rgba(255, 90, 31, 0.45); color: var(--cc-orange-deep); }
.ccv-chip.is-active {
  border-color: transparent;
  color: #fff;
  background: linear-gradient(135deg, var(--cc-orange), var(--cc-orange-deep));
  box-shadow: 0 8px 18px -10px rgba(230, 74, 20, 0.95);
}
.ccv-chip-count { font-variant-numeric: tabular-nums; opacity: 0.65; font-size: 11px; }

/* ---------- result cards ---------- */
.ccv-results {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(255px, 1fr));
  gap: 10px;
  max-height: min(74vh, 980px);
  overflow-y: auto;
  padding-right: 4px;
  outline: none;
}
.ccv-results::-webkit-scrollbar { width: 8px; }
.ccv-results::-webkit-scrollbar-track { background: transparent; }
.ccv-results::-webkit-scrollbar-thumb { background: #e2e7ef; border-radius: 999px; }
.ccv-results::-webkit-scrollbar-thumb:hover { background: #cfd7e3; }

.ccv-card {
  position: relative;
  display: grid;
  gap: 7px;
  padding: 11px 12px 11px 15px;
  border-radius: var(--cc-radius-md);
  border: 1px solid var(--cc-line);
  background: linear-gradient(180deg, #ffffff, #fdfdff);
  box-shadow: var(--cc-shadow-sm);
  overflow: hidden;
  transition: border-color 0.18s, box-shadow 0.18s;
}
.ccv-card::before {
  content: "";
  position: absolute;
  inset: 0 auto 0 0;
  width: 3px;
  background: linear-gradient(180deg, var(--cc-orange), var(--cc-orange-deep));
  opacity: 0;
  transition: opacity 0.18s;
}
.ccv-card:hover { border-color: rgba(255, 90, 31, 0.35); box-shadow: 0 16px 30px -26px rgba(230, 74, 20, 0.85); }
.ccv-card:hover::before { opacity: 1; }
.ccv-card-head { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; }
.ccv-card-title { font-size: 12.5px; font-weight: 750; letter-spacing: 0.01em; }
.ccv-card-group {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 9.5px;
  font-weight: 750;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--cc-muted);
  background: var(--cc-surface-alt);
  border: 1px solid var(--cc-line);
}
.ccv-card-actions { margin-left: auto; display: flex; gap: 2px; }
.ccv-icon-btn {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 8px;
  color: var(--cc-muted);
  transition: background 0.16s, color 0.16s;
}
.ccv-icon-btn:hover { background: var(--cc-orange-tint); color: var(--cc-orange-deep); }
.ccv-icon-btn.is-fav { color: var(--cc-orange); }
.ccv-icon-btn.is-fav svg { fill: currentColor; }
.ccv-value {
  margin: 0;
  padding: 8px 10px;
  max-height: 148px;
  overflow: auto;
  border-radius: 9px;
  border: 1px dashed var(--cc-line-strong);
  background: var(--cc-surface-alt);
  font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  font-size: 12.5px;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--cc-ink);
}
.ccv-hint { font-size: 11px; color: var(--cc-muted); line-height: 1.4; }

/* ---------- empty state ---------- */
.ccv-empty {
  display: grid;
  justify-items: center;
  gap: 7px;
  padding: 44px 22px;
  text-align: center;
  border-radius: var(--cc-radius-md);
  border: 1px dashed var(--cc-line-strong);
  background: linear-gradient(180deg, #fdfdff, var(--cc-surface-alt));
}
.ccv-empty-icon {
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  border-radius: 14px;
  color: var(--cc-orange-deep);
  background: var(--cc-orange-tint);
  border: 1px solid rgba(255, 90, 31, 0.2);
}
.ccv-empty h4 { font-size: 13.5px; font-weight: 700; }
.ccv-empty p { max-width: 340px; font-size: 12.5px; color: var(--cc-muted); }

/* ---------- toast ---------- */
.ccv-toast {
  position: fixed;
  left: 50%;
  bottom: 26px;
  z-index: 90;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 17px;
  border-radius: 999px;
  font-size: 12.5px;
  font-weight: 650;
  color: #fff;
  background: linear-gradient(135deg, #101828, #1d2939);
  box-shadow: 0 22px 44px -22px rgba(15, 23, 42, 0.85);
  transform: translateX(-50%);
  animation: ccv-toast-in 0.2s ease;
}
.ccv-toast.is-error { background: linear-gradient(135deg, #b42318, #912018); }
@keyframes ccv-toast-in {
  from { opacity: 0; transform: translate(-50%, 10px); }
  to { opacity: 1; transform: translate(-50%, 0); }
}

/* ---------- focus ---------- */
.ccv-btn:focus-visible,
.ccv-chip:focus-visible,
.ccv-icon-btn:focus-visible,
.ccv-search-clear:focus-visible {
  outline: 2px solid var(--cc-orange);
  outline-offset: 2px;
}

/* ---------- responsive ---------- */
@media (max-width: 1040px) {
  .ccv-grid { grid-template-columns: minmax(0, 1fr); }
  .ccv-panel-left { position: static; }
  .ccv-results { max-height: none; overflow: visible; padding-right: 0; }
}
@media (max-width: 560px) {
  .ccv-hero { padding: 16px; }
  .ccv-panel-body { padding: 13px; }
  .ccv-fields { grid-template-columns: 1fr; }
  .ccv-results { grid-template-columns: 1fr; }
}
`;

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function CaseConverter() {
  const [input, setInput] = useState("");
  const [locale, setLocale] = useState("");
  const [splitMode, setSplitMode] = useState<SplitMode>("auto");
  const [customDelims, setCustomDelims] = useState("_-.,");
  const [capitalizeSmallWords, setCapitalizeSmallWords] = useState(false);
  const [preserveCaps, setPreserveCaps] = useState(true);

  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<"all" | CaseGroup>("all");
  const [favOnly, setFavOnly] = useState(false);
  const [favorites, setFavorites] = useState<string[]>([]);

  const [copiedId, setCopiedId] = useState("");
  const [toast, setToast] = useState<ToastState>(null);

  const copyTimer = useRef<number | null>(null);
  const toastTimer = useRef<number | null>(null);

  /* ---------- toast ---------- */
  const showToast = useCallback((text: string, tone: "ok" | "error" = "ok") => {
    setToast({ text, tone, key: Date.now() });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  /* ---------- favorites ---------- */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(FAVORITES_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        setFavorites(parsed.filter((item): item is string => typeof item === "string"));
      }
    } catch {
      /* ignore corrupted storage */
    }
  }, []);

  const toggleFavorite = useCallback((id: string) => {
    setFavorites((current) => {
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      try {
        window.localStorage.setItem(FAVORITES_KEY, JSON.stringify(next));
      } catch {
        /* ignore quota errors */
      }
      return next;
    });
  }, []);

  /* ---------- options + variants ---------- */
  const options = useMemo<ConvertOptions>(
    () => ({
      locale,
      splitMode,
      customDelimiters: customDelims,
      capitalizeSmallWords,
      preserveCaps,
    }),
    [locale, splitMode, customDelims, capitalizeSmallWords, preserveCaps],
  );

  const variants = useMemo(() => buildVariants(input, options), [input, options]);

  const counts = useMemo(
    () => ({
      all: variants.length,
      display: variants.filter((variant) => variant.group === "display").length,
      code: variants.filter((variant) => variant.group === "code").length,
      utility: variants.filter((variant) => variant.group === "utility").length,
    }),
    [variants],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return variants.filter((variant) => {
      if (favOnly && !favorites.includes(variant.id)) return false;
      if (group !== "all" && variant.group !== group) return false;
      if (!q) return true;
      return `${variant.label} ${variant.hint} ${variant.value}`.toLowerCase().includes(q);
    });
  }, [variants, favOnly, favorites, group, query]);

  const outputAll = useMemo(
    () => filtered.map((variant) => `${variant.label}\n${variant.value}`).join("\n\n"),
    [filtered],
  );

  const stats = useMemo(() => {
    const chars = Array.from(input).length;
    const words = (input.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).length;
    const lines = input ? input.split(/\r\n|\r|\n/).length : 0;
    const trimmed = input.trim();
    const sentences = trimmed
      ? Math.max(1, (trimmed.match(/[^.!?…\n]+[.!?…]+/g) ?? []).length)
      : 0;
    let bytes = 0;
    try {
      bytes = new TextEncoder().encode(input).length;
    } catch {
      bytes = input.length;
    }
    return { chars, words, lines, sentences, bytes };
  }, [input]);

  /* ---------- actions ---------- */
  const copy = useCallback(
    async (value: string, label: string, id?: string) => {
      if (!value) {
        showToast("Nothing to copy yet.", "error");
        return;
      }
      try {
        await writeClipboard(value);
        if (id) {
          setCopiedId(id);
          if (copyTimer.current) window.clearTimeout(copyTimer.current);
          copyTimer.current = window.setTimeout(() => setCopiedId(""), 1600);
        }
        showToast(`Copied ${label}`);
      } catch (error) {
        showToast(error instanceof Error ? error.message : "Could not copy to clipboard.", "error");
      }
    },
    [showToast],
  );

  const pasteFromClipboard = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) {
        showToast("Your clipboard is empty.", "error");
        return;
      }
      setInput(text);
      showToast("Pasted from clipboard.");
    } catch {
      showToast("Clipboard read blocked — press Ctrl/⌘ + V instead.", "error");
    }
  }, [showToast]);

  const download = useCallback(() => {
    if (!filtered.length) {
      showToast("Nothing to download yet.", "error");
      return;
    }
    const header = `Case Converter · ${new Date().toLocaleString()}\n${"-".repeat(46)}\n\n`;
    const body = filtered.map((variant) => `${variant.label}\n${variant.value}`).join("\n\n");
    const blob = new Blob([header + body], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `case-variations-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast("Download started.");
  }, [filtered, showToast]);

  const loadSample = useCallback(() => {
    setInput(SAMPLE_TEXT);
    showToast("Sample text loaded.");
  }, [showToast]);

  const clearInput = useCallback(() => {
    setInput("");
    setCopiedId("");
    showToast("Editor cleared.");
  }, [showToast]);

  const reset = useCallback(() => {
    setInput("");
    setLocale("");
    setSplitMode("auto");
    setCustomDelims("_-.,");
    setCapitalizeSmallWords(false);
    setPreserveCaps(true);
    setQuery("");
    setGroup("all");
    setFavOnly(false);
    setCopiedId("");
    setToast(null);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }, []);

  const resetFilters = useCallback(() => {
    setQuery("");
    setGroup("all");
    setFavOnly(false);
  }, []);

  /* ---------- render ---------- */
  return (
    <ToolShell title="Case Converter" onReset={reset} wide>
      <style>{styles}</style>

      <div className="ccv">
        {/* ---------------- hero ---------------- */}
        <section className="ccv-hero">
          <div className="ccv-hero-main">
            <span className="ccv-eyebrow">
              <Icon name="sparkles" size={12} /> Case engine · 100% local
            </span>
            <h2 className="ccv-hero-title">
              Convert text into any case style — instantly.
            </h2>
            <p className="ccv-hero-sub">
              Unicode-aware, locale-sensitive and completely private. Everything runs in your
              browser, so nothing is ever uploaded.
            </p>
          </div>
          <div className="ccv-hero-stats">
            <div className="ccv-stat">
              <b>{stats.chars.toLocaleString()}</b>
              <span>Characters</span>
            </div>
            <div className="ccv-stat">
              <b>{stats.words.toLocaleString()}</b>
              <span>Words</span>
            </div>
            <div className="ccv-stat">
              <b>{stats.lines.toLocaleString()}</b>
              <span>Lines</span>
            </div>
            <div className="ccv-stat">
              <b>{variants.length}</b>
              <span>Styles</span>
            </div>
          </div>
        </section>

        <div className="ccv-grid">
          {/* ---------------- input panel ---------------- */}
          <section className="ccv-panel ccv-panel-left">
            <div className="ccv-panel-head">
              <div className="ccv-head-text">
                <span className="ccv-head-icon">
                  <Icon name="wand" size={16} />
                </span>
                <div>
                  <h3>Your text</h3>
                  <p>Type, paste or load a sample</p>
                </div>
              </div>
              <div className="ccv-head-actions">
                <button type="button" className="ccv-btn" onClick={loadSample}>
                  <Icon name="wand" size={13} /> Sample
                </button>
                <button
                  type="button"
                  className="ccv-btn"
                  onClick={() => void pasteFromClipboard()}
                >
                  <Icon name="paste" size={13} /> Paste
                </button>
                <button
                  type="button"
                  className="ccv-btn"
                  onClick={clearInput}
                  disabled={!input}
                >
                  <Icon name="x" size={13} /> Clear
                </button>
              </div>
            </div>

            <div className="ccv-panel-body">
              <label className="ccv-field">
                <span className="ccv-label">Text to convert</span>
                <textarea
                  className="ccv-textarea"
                  value={input}
                  onChange={(event) => {
                    setInput(event.target.value);
                    setCopiedId("");
                  }}
                  placeholder={"Type or paste your text here…\n\nTry: “the QUICK brown fox — naïve café, İstanbul”"}
                  spellCheck={false}
                />
              </label>

              <div className="ccv-metrics" aria-label="Text statistics">
                <span>
                  <b>{stats.chars.toLocaleString()}</b> chars
                </span>
                <span>
                  <b>{stats.words.toLocaleString()}</b> words
                </span>
                <span>
                  <b>{stats.lines.toLocaleString()}</b> lines
                </span>
                <span>
                  <b>{stats.sentences.toLocaleString()}</b> sentences
                </span>
                <span>
                  <b>{stats.bytes.toLocaleString()}</b> bytes
                </span>
              </div>

              <div className="ccv-fields">
                <label className="ccv-field">
                  <span className="ccv-label">Casing locale</span>
                  <select
                    className="ccv-select"
                    value={locale}
                    onChange={(event) => setLocale(event.target.value)}
                  >
                    {LOCALES.map((item) => (
                      <option key={item.value || "default"} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="ccv-field">
                  <span className="ccv-label">Word detection</span>
                  <select
                    className="ccv-select"
                    value={splitMode}
                    onChange={(event) => setSplitMode(event.target.value as SplitMode)}
                  >
                    <option value="auto">Auto — spaces, punctuation, camelCase</option>
                    <option value="whitespace">Whitespace only</option>
                    <option value="custom">Custom delimiters</option>
                  </select>
                </label>

                {splitMode === "custom" && (
                  <label className="ccv-field ccv-field-wide">
                    <span className="ccv-label">Delimiter characters</span>
                    <input
                      className="ccv-input"
                      value={customDelims}
                      onChange={(event) => setCustomDelims(event.target.value)}
                      placeholder="_-.,"
                      spellCheck={false}
                    />
                  </label>
                )}
              </div>

              <div className="ccv-switches">
                <label className="ccv-switch">
                  <input
                    type="checkbox"
                    checked={capitalizeSmallWords}
                    onChange={(event) => setCapitalizeSmallWords(event.target.checked)}
                  />
                  <span className="ccv-switch-track" />
                  <span className="ccv-switch-text">
                    <b>Capitalize small words</b>
                    <small>“The Book Of Life” instead of “The Book of Life”</small>
                  </span>
                </label>

                <label className="ccv-switch">
                  <input
                    type="checkbox"
                    checked={preserveCaps}
                    onChange={(event) => setPreserveCaps(event.target.checked)}
                  />
                  <span className="ccv-switch-track" />
                  <span className="ccv-switch-text">
                    <b>Preserve ALL-CAPS words</b>
                    <small>Keeps acronyms such as NASA intact in title case</small>
                  </span>
                </label>
              </div>
            </div>
          </section>

          {/* ---------------- results panel ---------------- */}
          <section className="ccv-panel">
            <div className="ccv-panel-head">
              <div className="ccv-head-text">
                <span className="ccv-head-icon">
                  <Icon name="layers" size={16} />
                </span>
                <div>
                  <h3>Case variations</h3>
                  <p>
                    {filtered.length} of {variants.length} styles
                  </p>
                </div>
              </div>
              <div className="ccv-head-actions">
                <button
                  type="button"
                  className="ccv-btn"
                  disabled={!filtered.length}
                  onClick={() => void copy(outputAll, `${filtered.length} variations`)}
                >
                  <Icon name="copy" size={13} /> Copy all
                </button>
                <button
                  type="button"
                  className="ccv-btn ccv-btn-primary"
                  disabled={!filtered.length}
                  onClick={download}
                >
                  <Icon name="download" size={13} /> Download
                </button>
              </div>
            </div>

            <div className="ccv-panel-body">
              <div className="ccv-results-toolbar">
                <div className="ccv-search">
                  <Icon name="search" size={14} />
                  <input
                    className="ccv-input"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search styles, hints or output…"
                    aria-label="Search case styles"
                  />
                  {query && (
                    <button
                      type="button"
                      className="ccv-search-clear"
                      onClick={() => setQuery("")}
                      aria-label="Clear search"
                    >
                      <Icon name="x" size={13} />
                    </button>
                  )}
                </div>

                <div className="ccv-chips">
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "display", label: "Display" },
                      { id: "code", label: "Code" },
                      { id: "utility", label: "Utilities" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`ccv-chip${group === item.id ? " is-active" : ""}`}
                      aria-pressed={group === item.id}
                      onClick={() => setGroup(item.id)}
                    >
                      {item.label}
                      <span className="ccv-chip-count">{counts[item.id]}</span>
                    </button>
                  ))}
                  <button
                    type="button"
                    className={`ccv-chip${favOnly ? " is-active" : ""}`}
                    aria-pressed={favOnly}
                    onClick={() => setFavOnly((value) => !value)}
                  >
                    <Icon name="star" size={12} /> Favorites
                    <span className="ccv-chip-count">{favorites.length}</span>
                  </button>
                </div>
              </div>

              {!input.trim() ? (
                <div className="ccv-empty">
                  <span className="ccv-empty-icon">
                    <Icon name="wand" size={22} />
                  </span>
                  <h4>Your results will appear here</h4>
                  <p>
                    Paste or type text on the left and we’ll generate {28} case styles instantly —
                    including camelCase, snake_case, Title Case, slugs and line utilities.
                  </p>
                </div>
              ) : filtered.length === 0 ? (
                <div className="ccv-empty">
                  <span className="ccv-empty-icon">
                    <Icon name="search" size={22} />
                  </span>
                  <h4>No styles match</h4>
                  <p>Try a different search term, or reset the filters to see everything again.</p>
                  <button type="button" className="ccv-btn" onClick={resetFilters}>
                    Reset filters
                  </button>
                </div>
              ) : (
                <div className="ccv-results" role="region" aria-label="Case variations" tabIndex={0}>
                  {filtered.map((variant) => {
                    const isFav = favorites.includes(variant.id);
                    const isCopied = copiedId === variant.id;
                    return (
                      <article key={variant.id} className="ccv-card">
                        <header className="ccv-card-head">
                          <h4 className="ccv-card-title">{variant.label}</h4>
                          <span className="ccv-card-group">{GROUP_LABELS[variant.group]}</span>
                          <div className="ccv-card-actions">
                            <button
                              type="button"
                              className={`ccv-icon-btn${isFav ? " is-fav" : ""}`}
                              aria-pressed={isFav}
                              aria-label={
                                isFav
                                  ? `Remove ${variant.label} from favorites`
                                  : `Save ${variant.label} to favorites`
                              }
                              title={isFav ? "Remove favorite" : "Add favorite"}
                              onClick={() => toggleFavorite(variant.id)}
                            >
                              <Icon name="star" size={14} />
                            </button>
                            <button
                              type="button"
                              className="ccv-icon-btn"
                              title="Use as input"
                              aria-label={`Use ${variant.label} as new input`}
                              onClick={() => {
                                setInput(variant.value);
                                showToast("Loaded into the editor.");
                              }}
                            >
                              <Icon name="reuse" size={14} />
                            </button>
                            <button
                              type="button"
                              className="ccv-icon-btn"
                              title="Copy"
                              aria-label={`Copy ${variant.label}`}
                              onClick={() => void copy(variant.value, variant.label, variant.id)}
                            >
                              <Icon name={isCopied ? "check" : "copy"} size={14} />
                            </button>
                          </div>
                        </header>
                        <pre className="ccv-value">{variant.value || "—"}</pre>
                        <p className="ccv-hint">{variant.hint}</p>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {toast && (
        <div
          key={toast.key}
          className={`ccv-toast${toast.tone === "error" ? " is-error" : ""}`}
          role={toast.tone === "error" ? "alert" : "status"}
          aria-live="polite"
        >
          <Icon name={toast.tone === "error" ? "x" : "check"} size={14} />
          {toast.text}
        </div>
      )}
    </ToolShell>
  );
}