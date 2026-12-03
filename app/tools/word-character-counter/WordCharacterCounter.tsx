"use client";

import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

// Same key as v1, so drafts saved by the old version still load.
const STORAGE_KEY = "toolsab-word-character-counter-v1";
const SETTINGS_KEY = "toolsab-word-character-counter-settings-v2";

const MAX_HISTORY = 100;
const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
const CUSTOM_LIMIT_NAME = "Custom limit";
const NO_LIMIT_NAME = "Custom text";

type PlatformGroup = { group: string; items: { name: string; limit: number }[] };

const PLATFORM_GROUPS: PlatformGroup[] = [
  {
    group: "Social media",
    items: [
      { name: "X post", limit: 280 },
      { name: "Threads post", limit: 500 },
      { name: "Bluesky post", limit: 300 },
      { name: "Instagram bio", limit: 150 },
      { name: "Instagram caption", limit: 2200 },
      { name: "Facebook post", limit: 63206 },
      { name: "LinkedIn post", limit: 3000 },
      { name: "LinkedIn headline", limit: 220 },
      { name: "Pinterest title", limit: 100 },
      { name: "Pinterest description", limit: 500 },
    ],
  },
  {
    group: "YouTube",
    items: [
      { name: "YouTube title", limit: 100 },
      { name: "YouTube description", limit: 5000 },
    ],
  },
  {
    group: "SEO & ads",
    items: [
      { name: "Meta title", limit: 60 },
      { name: "Meta description", limit: 160 },
      { name: "Google Ads headline", limit: 30 },
      { name: "Google Ads description", limit: 90 },
      { name: "SMS (single message)", limit: 160 },
    ],
  },
];

const ALL_PLATFORMS = PLATFORM_GROUPS.flatMap((group) => group.items);

const READING_SPEEDS = [
  { label: "Slow · 150 wpm", value: 150 },
  { label: "Average · 200 wpm", value: 200 },
  { label: "Fast · 250 wpm", value: 250 },
  { label: "Skimming · 300 wpm", value: 300 },
];

const SPEAKING_WPM = 130;

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "you", "your", "are", "was",
  "were", "have", "has", "had", "from", "they", "their", "them", "his", "her",
  "she", "him", "its", "not", "but", "can", "will", "would", "could", "should",
  "what", "when", "where", "who", "how", "why", "all", "any", "our", "out",
  "about", "into", "than", "then", "there", "here", "been", "being", "also",
  "just", "very", "more", "some", "one", "two", "each", "which", "while",
  "because", "such", "use", "used", "using", "is", "of", "to", "in", "on",
  "at", "as", "by", "an", "a", "it", "or", "be", "if", "so", "do", "we", "my",
  "me", "no", "up", "i", "he", "am", "us", "these", "those", "does", "did",
]);

const TITLE_SMALL_WORDS = new Set([
  "a", "an", "and", "as", "at", "but", "by", "for", "in", "nor", "of", "on",
  "or", "the", "to", "up", "via", "vs",
]);

// Letters/numbers, plus combining marks and ZWJ/ZWNJ so Indic scripts
// (Bengali, Hindi, ...) are not split in the middle of a word.
const TOKEN_RE =
  /[\p{L}\p{N}][\p{L}\p{N}\p{M}\u200C\u200D]*(?:['’-][\p{L}\p{N}][\p{L}\p{N}\p{M}\u200C\u200D]*)*/gu;

// Sentence = text up to . ! ? … (followed by space/end) or । ॥ 。 ！ ？
const SENTENCE_RE =
  /.+?(?:(?:[.!?…]+["'”’)\]]*(?=\s|$))|(?:[।॥。！？]+["'”’)\]」』]*)|$)/gu;

/* ------------------------------------------------------------------ */
/* Pure helpers                                                        */
/* ------------------------------------------------------------------ */

type SegmenterCtor = new (
  locale?: string,
  options?: { granularity: "grapheme" }
) => { segment: (input: string) => Iterable<{ segment: string }> };

function getSegmenter() {
  const Segmenter = (Intl as unknown as { Segmenter?: SegmenterCtor }).Segmenter;
  return Segmenter ? new Segmenter(undefined, { granularity: "grapheme" }) : null;
}

function countGraphemes(text: string) {
  if (!text) return 0;
  const segmenter = getSegmenter();
  if (segmenter) {
    let total = 0;
    for (const part of segmenter.segment(text)) {
      void part;
      total += 1;
    }
    return total;
  }
  return Array.from(text).length;
}

function countEmojis(text: string) {
  if (!text) return 0;
  const pictographic = /\p{Extended_Pictographic}/u;
  const plainSymbol = /^[©®™]\uFE0F?$/u;
  const segmenter = getSegmenter();
  if (segmenter) {
    let total = 0;
    for (const part of segmenter.segment(text)) {
      if (pictographic.test(part.segment) && !plainSymbol.test(part.segment)) total += 1;
    }
    return total;
  }
  return (text.match(/\p{Extended_Pictographic}/gu) || []).length;
}

function getWords(text: string) {
  return text.trim() ? text.trim().split(/\s+/u) : [];
}

function getSentences(text: string) {
  const sentences: string[] = [];
  for (const line of text.split(/\r\n|\r|\n/u)) {
    if (!line.trim()) continue;
    for (const part of line.match(SENTENCE_RE) || []) {
      if (/[\p{L}\p{N}]/u.test(part)) sentences.push(part);
    }
  }
  return sentences;
}

function countSyllables(word: string) {
  let value = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!value) return 0;
  if (value.length <= 3) return 1;
  value = value.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "").replace(/^y/, "");
  const groups = value.match(/[aeiouy]{1,2}/g);
  return groups ? groups.length : 1;
}

function formatDuration(seconds: number) {
  if (seconds <= 0) return "0 sec";
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} sec`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return rest ? `${minutes} min ${rest} sec` : `${minutes} min`;
}

function readabilityLabel(score: number) {
  if (score >= 90) return "Very easy";
  if (score >= 80) return "Easy";
  if (score >= 70) return "Fairly easy";
  if (score >= 60) return "Standard";
  if (score >= 50) return "Fairly difficult";
  if (score >= 30) return "Difficult";
  return "Very difficult";
}

function getKeywords(
  text: string,
  size: 1 | 2 | 3,
  filterStopWords: boolean
) {
  const tokens = text.toLocaleLowerCase().match(TOKEN_RE) || [];
  const frequency = new Map<string, number>();

  for (let index = 0; index + size <= tokens.length; index += 1) {
    const gram = tokens.slice(index, index + size);

    if (filterStopWords) {
      if (size === 1) {
        const word = gram[0];
        // Very short Latin words/numbers are noise; short words in other
        // scripts (Bengali, Chinese, ...) are often real words, so keep them.
        if (STOP_WORDS.has(word) || (/^[a-z0-9]+$/i.test(word) && word.length < 3)) continue;
      } else if (STOP_WORDS.has(gram[0]) || STOP_WORDS.has(gram[size - 1])) {
        continue;
      }
    }

    const key = gram.join(" ");
    frequency.set(key, (frequency.get(key) || 0) + 1);
  }

  const total = tokens.length || 1;

  return Array.from(frequency.entries())
    .filter(([, count]) => (size === 1 ? true : count >= 2))
    .map(([word, count]) => ({ word, count, density: (count / total) * 100 }))
    .sort((a, b) => b.count - a.count || a.word.localeCompare(b.word))
    .slice(0, 15);
}

function analyze(text: string, readingWpm: number) {
  const words = getWords(text);
  const tokens = text.toLocaleLowerCase().match(TOKEN_RE) || [];
  const sentenceList = getSentences(text);

  const characters = countGraphemes(text);
  const charactersNoSpaces = countGraphemes(text.replace(/\s/gu, ""));
  const paragraphs = text.trim()
    ? text.trim().split(/\n\s*\n/u).filter((paragraph) => paragraph.trim()).length
    : 0;
  const lines = text.length ? text.split(/\r\n|\r|\n/u).length : 0;

  const cleanWords = words.map((word) =>
    word.replace(/^[^\p{L}\p{N}\p{M}]+|[^\p{L}\p{N}\p{M}]+$/gu, "")
  );
  const longestWord = cleanWords.reduce(
    (longest, word) =>
      Array.from(word).length > Array.from(longest).length ? word : longest,
    ""
  );
  const averageWordLength = words.length
    ? cleanWords.reduce((total, word) => total + Array.from(word).length, 0) / words.length
    : 0;

  const sentenceWordCounts = sentenceList.map((sentence) => getWords(sentence).length);
  const sentenceCount = sentenceList.length;
  const wordsPerSentence = sentenceCount ? words.length / sentenceCount : words.length;
  const longestSentence = sentenceWordCounts.reduce((max, count) => Math.max(max, count), 0);
  const longSentences = sentenceWordCounts.filter((count) => count > 25).length;

  // Readability (English-oriented heuristic).
  const latinWords = tokens.filter((token) => /[a-z]/i.test(token));
  let readability: {
    score: number;
    grade: number;
    label: string;
    syllablesPerWord: number;
  } | null = null;

  if (
    tokens.length >= 5 &&
    sentenceCount > 0 &&
    latinWords.length >= tokens.length * 0.6
  ) {
    const syllables = latinWords.reduce((total, word) => total + countSyllables(word), 0);
    const syllablesPerWord = syllables / latinWords.length;
    const perSentence = tokens.length / sentenceCount;
    const rawScore = 206.835 - 1.015 * perSentence - 84.6 * syllablesPerWord;
    const score = Math.max(0, Math.min(100, rawScore));
    const grade = Math.max(0, 0.39 * perSentence + 11.8 * syllablesPerWord - 15.59);
    readability = { score, grade, label: readabilityLabel(score), syllablesPerWord };
  }

  const unique = new Set(tokens).size;

  return {
    words: words.length,
    characters,
    charactersNoSpaces,
    sentences: sentenceCount,
    paragraphs,
    lines,
    readingSeconds: (words.length / readingWpm) * 60,
    speakingSeconds: (words.length / SPEAKING_WPM) * 60,
    longestWord,
    averageWordLength,
    wordsPerSentence,
    longestSentence,
    longSentences,
    uniqueWords: unique,
    lexicalDiversity: tokens.length ? (unique / tokens.length) * 100 : 0,
    bytes: new TextEncoder().encode(text).length,
    urls: (text.match(/https?:\/\/[^\s]+/giu) || []).length,
    emails: (text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/gu) || []).length,
    hashtags: (text.match(/(?:^|[^\p{L}\p{N}_&/#])#[\p{L}\p{N}\p{M}_]+/gu) || []).length,
    mentions: (text.match(/(?:^|[^\p{L}\p{N}_@.])@[\p{L}\p{N}\p{M}_]+/gu) || []).length,
    numbers: (text.match(/\p{Nd}+(?:[.,]\p{Nd}+)*/gu) || []).length,
    emojis: countEmojis(text),
    readability,
  };
}

function splitLines(value: string) {
  return value.split(/\r\n|\r|\n/u);
}

function splitWordsForCase(line: string) {
  return line.split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);
}

function titleCase(value: string) {
  let first = true;
  return value
    .toLocaleLowerCase()
    .replace(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:['’][\p{L}][\p{L}\p{M}]*)*/gu, (word) => {
      const isFirst = first;
      first = false;
      if (!isFirst && TITLE_SMALL_WORDS.has(word)) return word;
      return word.charAt(0).toLocaleUpperCase() + word.slice(1);
    });
}

const EMOJI_RE =
  /\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})*(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})*)*/gu;

type Transform = { id: string; label: string; fn: (value: string) => string };

const TRANSFORM_TABS: { id: string; label: string; items: Transform[] }[] = [
  {
    id: "case",
    label: "Case",
    items: [
      { id: "upper", label: "UPPERCASE", fn: (v) => v.toLocaleUpperCase() },
      { id: "lower", label: "lowercase", fn: (v) => v.toLocaleLowerCase() },
      {
        id: "capitalize",
        label: "Capitalize Words",
        fn: (v) =>
          v.replace(
            /(^|[^\p{L}\p{N}\p{M}'’])(\p{L})/gu,
            (_m, lead: string, letter: string) => lead + letter.toLocaleUpperCase()
          ),
      },
      {
        id: "sentence",
        label: "Sentence case",
        fn: (v) =>
          v
            .toLocaleLowerCase()
            .replace(/(^\s*\p{L}|[.!?]\s+\p{L}|\n\s*\p{L})/gu, (m) => m.toLocaleUpperCase()),
      },
      { id: "title", label: "Title Case", fn: titleCase },
      {
        id: "toggle",
        label: "tOGGLE cASE",
        fn: (v) =>
          Array.from(v)
            .map((c) => (c === c.toLocaleUpperCase() ? c.toLocaleLowerCase() : c.toLocaleUpperCase()))
            .join(""),
      },
      {
        id: "camel",
        label: "camelCase",
        fn: (v) =>
          splitLines(v)
            .map((line) =>
              splitWordsForCase(line.toLocaleLowerCase())
                .map((w, i) => (i === 0 ? w : w.charAt(0).toLocaleUpperCase() + w.slice(1)))
                .join("")
            )
            .join("\n"),
      },
      {
        id: "snake",
        label: "snake_case",
        fn: (v) =>
          splitLines(v)
            .map((line) => splitWordsForCase(line.toLocaleLowerCase()).join("_"))
            .join("\n"),
      },
      {
        id: "kebab",
        label: "kebab-case",
        fn: (v) =>
          splitLines(v)
            .map((line) => splitWordsForCase(line.toLocaleLowerCase()).join("-"))
            .join("\n"),
      },
    ],
  },
  {
    id: "clean",
    label: "Clean up",
    items: [
      {
        id: "spaces",
        label: "Remove extra spaces",
        fn: (v) => v.replace(/[ \t]+/gu, " ").replace(/ ?\n ?/gu, "\n").trim(),
      },
      { id: "blank", label: "Clean blank lines", fn: (v) => v.replace(/\n{3,}/gu, "\n\n").trim() },
      {
        id: "empty-lines",
        label: "Remove empty lines",
        fn: (v) => splitLines(v).filter((l) => l.trim()).join("\n"),
      },
      {
        id: "trim-lines",
        label: "Trim each line",
        fn: (v) => splitLines(v).map((l) => l.trim()).join("\n"),
      },
      {
        id: "line-breaks",
        label: "Remove line breaks",
        fn: (v) => v.replace(/\s*(?:\r\n|\r|\n)\s*/gu, " ").trim(),
      },
      {
        id: "punct",
        label: "Remove punctuation",
        fn: (v) => v.replace(/[^\p{L}\p{N}\p{M}\s\u200C\u200D]/gu, ""),
      },
      { id: "emoji", label: "Remove emojis", fn: (v) => v.replace(EMOJI_RE, "") },
      { id: "html", label: "Strip HTML tags", fn: (v) => v.replace(/<[^>]*>/gu, "") },
      {
        id: "diacritics",
        label: "Remove accents",
        fn: (v) => v.normalize("NFD").replace(/[\u0300-\u036f]/gu, "").normalize("NFC"),
      },
      {
        id: "quotes",
        label: "Straighten quotes",
        fn: (v) => v.replace(/[‘’]/gu, "'").replace(/[“”]/gu, '"'),
      },
    ],
  },
  {
    id: "lines",
    label: "Lines",
    items: [
      {
        id: "dedupe",
        label: "Remove duplicate lines",
        fn: (v) => Array.from(new Set(splitLines(v))).join("\n"),
      },
      {
        id: "sort-az",
        label: "Sort A → Z",
        fn: (v) =>
          splitLines(v)
            .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }))
            .join("\n"),
      },
      {
        id: "sort-za",
        label: "Sort Z → A",
        fn: (v) =>
          splitLines(v)
            .sort((a, b) => b.localeCompare(a, undefined, { numeric: true, sensitivity: "base" }))
            .join("\n"),
      },
      { id: "reverse-lines", label: "Reverse line order", fn: (v) => splitLines(v).reverse().join("\n") },
      {
        id: "number",
        label: "Number lines",
        fn: (v) => splitLines(v).map((l, i) => `${i + 1}. ${l}`).join("\n"),
      },
      { id: "reverse-text", label: "Reverse text", fn: (v) => Array.from(v).reverse().join("") },
    ],
  },
];

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function normalizeNewlines(value: string) {
  return value.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n");
}

function downloadFile(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Revoking immediately can cancel the download in some browsers.
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function hasFiles(event: DragEvent<HTMLElement>) {
  return Array.from(event.dataTransfer?.types ?? []).includes("Files");
}

/* ------------------------------------------------------------------ */
/* Toggle switch                                                       */
/* ------------------------------------------------------------------ */

function Toggle({
  checked,
  onChange,
  label,
  hint,
  className = "",
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint?: string;
  className?: string;
}) {
  return (
    <label className={`wc-toggle ${className}`}>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="wc-toggle-track" aria-hidden="true">
        <span className="wc-toggle-thumb" />
      </span>
      <span className="wc-toggle-label">{label}</span>
      {hint ? <span className="wc-hint">{hint}</span> : null}
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function WordCharacterCounter() {
  const [text, setText] = useState("");
  const [platform, setPlatform] = useState(NO_LIMIT_NAME);
  const [customLimit, setCustomLimit] = useState(500);
  const [wordGoal, setWordGoal] = useState(0);
  const [readingWpm, setReadingWpm] = useState(200);
  const [autosave, setAutosave] = useState(true);

  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);

  const [toast, setToast] = useState("");
  const [savedText, setSavedText] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const [sideTab, setSideTab] = useState<"insights" | "readability">("insights");
  const [transformTab, setTransformTab] = useState("case");
  const [showAnalysis, setShowAnalysis] = useState(true);
  const [keywordSize, setKeywordSize] = useState<1 | 2 | 3>(1);
  const [filterStopWords, setFilterStopWords] = useState(true);

  const [focusMode, setFocusMode] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [historyInfo, setHistoryInfo] = useState({ undo: 0, redo: 0 });

  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimer = useRef<number | null>(null);
  const selectionRef = useRef({ start: 0, end: 0 });
  const pastRef = useRef<string[]>([]);
  const futureRef = useRef<string[]>([]);
  const lastTypedAt = useRef(0);
  const firstFocusRender = useRef(true);

  /* ---------- toast ---------- */

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2500);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    []
  );

  /* ---------- load saved draft + settings ---------- */

  useEffect(() => {
    try {
      const savedDraft = localStorage.getItem(STORAGE_KEY);
      if (savedDraft !== null) {
        setText(savedDraft);
        setSavedText(savedDraft);
      }

      const rawSettings = localStorage.getItem(SETTINGS_KEY);
      if (rawSettings) {
        const data = JSON.parse(rawSettings) as Record<string, unknown>;
        if (
          typeof data.platform === "string" &&
          (data.platform === NO_LIMIT_NAME ||
            data.platform === CUSTOM_LIMIT_NAME ||
            ALL_PLATFORMS.some((item) => item.name === data.platform))
        ) {
          setPlatform(data.platform);
        }
        if (typeof data.customLimit === "number" && data.customLimit >= 0) {
          setCustomLimit(data.customLimit);
        }
        if (typeof data.wordGoal === "number" && data.wordGoal >= 0) setWordGoal(data.wordGoal);
        if (
          typeof data.readingWpm === "number" &&
          READING_SPEEDS.some((speed) => speed.value === data.readingWpm)
        ) {
          setReadingWpm(data.readingWpm);
        }
        if (typeof data.autosave === "boolean") setAutosave(data.autosave);
        if (typeof data.filterStopWords === "boolean") setFilterStopWords(data.filterStopWords);
      }
    } catch {
      // Local storage may be unavailable (private browsing) or corrupted.
    }
    setLoaded(true);
  }, []);

  /* ---------- persist settings ---------- */

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({ platform, customLimit, wordGoal, readingWpm, autosave, filterStopWords })
      );
    } catch {
      // Ignore unavailable storage.
    }
  }, [loaded, platform, customLimit, wordGoal, readingWpm, autosave, filterStopWords]);

  /* ---------- autosave draft (debounced) ---------- */

  useEffect(() => {
    if (!loaded || !autosave || text === savedText) return;
    // Nothing typed and nothing ever saved: nothing to do.
    if (!text && savedText === null) return;
    const timer = window.setTimeout(() => {
      try {
        if (text) {
          localStorage.setItem(STORAGE_KEY, text);
        } else {
          // Text was emptied: remove the old draft so it does not come back.
          localStorage.removeItem(STORAGE_KEY);
        }
        setSavedText(text);
      } catch {
        // Ignore unavailable storage.
      }
    }, 900);
    return () => window.clearTimeout(timer);
  }, [loaded, autosave, text, savedText]);

  /* ---------- focus mode ---------- */

  useEffect(() => {
    if (!focusMode) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setFocusMode(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [focusMode]);

  // The textarea is re-mounted when moving in/out of the portal,
  // so restore focus and the caret position afterwards.
  useEffect(() => {
    if (firstFocusRender.current) {
      firstFocusRender.current = false;
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const editor = editorRef.current;
      if (!editor) return;
      const { start, end } = selectionRef.current;
      editor.focus();
      try {
        editor.setSelectionRange(start, end);
      } catch {
        // Ignore invalid ranges.
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusMode]);

  /* ---------- derived data ---------- */

  // Deferred so typing/pasting very large text stays responsive.
  const deferredText = useDeferredValue(text);
  const stats = useMemo(() => analyze(deferredText, readingWpm), [deferredText, readingWpm]);
  const keywords = useMemo(
    () => (showAnalysis ? getKeywords(deferredText, keywordSize, filterStopWords) : []),
    [deferredText, keywordSize, filterStopWords, showAnalysis]
  );

  const selectedText = text.slice(selection.start, selection.end);
  const selectionStats = useMemo(
    () => ({
      words: getWords(selectedText).length,
      characters: countGraphemes(selectedText),
    }),
    [selectedText]
  );

  const activeLimit =
    platform === CUSTOM_LIMIT_NAME
      ? Math.max(0, customLimit)
      : ALL_PLATFORMS.find((item) => item.name === platform)?.limit ?? 0;

  const usedPercentage = activeLimit
    ? Math.min((stats.characters / activeLimit) * 100, 100)
    : 0;
  const overLimit = activeLimit > 0 && stats.characters > activeLimit;
  const nearLimit = !overLimit && activeLimit > 0 && usedPercentage >= 90;

  const goalPercentage = wordGoal > 0 ? Math.min((stats.words / wordGoal) * 100, 100) : 0;
  const saved = savedText === text;

  /* ---------- selection helpers ---------- */

  function collapseSelection(position: number) {
    const range = { start: position, end: position };
    selectionRef.current = range;
    setSelection(range);
  }

  function updateSelection(target: HTMLTextAreaElement) {
    const range = { start: target.selectionStart, end: target.selectionEnd };
    selectionRef.current = range;
    setSelection(range);
  }

  function selectRange(start: number, end: number) {
    window.requestAnimationFrame(() => {
      const editor = editorRef.current;
      if (!editor) return;
      editor.focus();
      editor.setSelectionRange(start, end);
      selectionRef.current = { start, end };
      setSelection({ start, end });
    });
  }

  /* ---------- history (undo / redo) ---------- */

  function syncHistoryInfo() {
    setHistoryInfo({ undo: pastRef.current.length, redo: futureRef.current.length });
  }

  function commit(next: string, grouped: boolean) {
    if (next === text) return;
    const now = Date.now();

    // Group fast typing into a single undo step.
    if (!grouped || now - lastTypedAt.current > 800) {
      pastRef.current.push(text);
      if (pastRef.current.length > MAX_HISTORY) pastRef.current.shift();
    }
    lastTypedAt.current = grouped ? now : 0;
    futureRef.current = [];
    setText(next);
    // Programmatic changes move the browser caret to the end; keep our
    // selection state in sync so tools never use a stale range.
    if (!grouped) collapseSelection(next.length);
    syncHistoryInfo();
  }

  function undo() {
    const previous = pastRef.current.pop();
    if (previous === undefined) return;
    futureRef.current.push(text);
    lastTypedAt.current = 0;
    setText(previous);
    collapseSelection(previous.length);
    syncHistoryInfo();
  }

  function redo() {
    const next = futureRef.current.pop();
    if (next === undefined) return;
    pastRef.current.push(text);
    lastTypedAt.current = 0;
    setText(next);
    collapseSelection(next.length);
    syncHistoryInfo();
  }

  /* ---------- actions ---------- */

  async function copyText(value = text, label = "Copied to clipboard!") {
    if (!value) {
      notify("There is no text to copy.");
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      notify(label);
    } catch {
      notify("Clipboard access was unavailable. Please select and copy manually.");
    }
  }

  async function pasteText() {
    try {
      const raw = await navigator.clipboard.readText();
      if (!raw) {
        notify("The clipboard is empty.");
        return;
      }
      const pasted = normalizeNewlines(raw);
      const start = Math.min(selectionRef.current.start, text.length);
      const end = Math.min(selectionRef.current.end, text.length);
      const next = text.slice(0, start) + pasted + text.slice(end);
      commit(next, false);
      selectRange(start + pasted.length, start + pasted.length);
      notify("Text pasted.");
    } catch {
      notify("Paste was blocked. Click the editor and press Ctrl+V instead.");
    }
  }

  function downloadText() {
    if (!text) {
      notify("Enter some text before downloading.");
      return;
    }
    downloadFile("toolsab-text.txt", text, "text/plain;charset=utf-8");
    notify("Text file downloaded.");
  }

  function buildReport() {
    return {
      generatedAt: new Date().toISOString(),
      words: stats.words,
      characters: stats.characters,
      charactersWithoutSpaces: stats.charactersNoSpaces,
      sentences: stats.sentences,
      paragraphs: stats.paragraphs,
      lines: stats.lines,
      uniqueWords: stats.uniqueWords,
      readingTime: formatDuration(stats.readingSeconds),
      speakingTime: formatDuration(stats.speakingSeconds),
      averageWordLength: Number(stats.averageWordLength.toFixed(2)),
      wordsPerSentence: Number(stats.wordsPerSentence.toFixed(1)),
      longestWord: stats.longestWord,
      fleschReadingEase: stats.readability ? Math.round(stats.readability.score) : null,
      gradeLevel: stats.readability ? Number(stats.readability.grade.toFixed(1)) : null,
      topKeywords: getKeywords(text, 1, true).slice(0, 10),
    };
  }

  function exportReport() {
    if (!text) {
      notify("Enter some text before exporting a report.");
      return;
    }
    downloadFile(
      "toolsab-text-report.json",
      JSON.stringify(buildReport(), null, 2),
      "application/json;charset=utf-8"
    );
    notify("Report exported.");
  }

  function copySummary() {
    if (!text) {
      notify("There is no text to summarize.");
      return;
    }
    const summary = [
      `Words: ${stats.words}`,
      `Characters: ${stats.characters} (${stats.charactersNoSpaces} without spaces)`,
      `Sentences: ${stats.sentences}`,
      `Paragraphs: ${stats.paragraphs}`,
      `Reading time: ${formatDuration(stats.readingSeconds)}`,
      `Speaking time: ${formatDuration(stats.speakingSeconds)}`,
      stats.readability
        ? `Readability: ${Math.round(stats.readability.score)} (${stats.readability.label})`
        : null,
    ]
      .filter(Boolean)
      .join("\n");
    void copyText(summary, "Stats summary copied.");
  }

  function saveDraft() {
    if (!text) {
      notify("There is no text to save.");
      return;
    }
    try {
      localStorage.setItem(STORAGE_KEY, text);
      setSavedText(text);
      notify("Draft saved in this browser.");
    } catch {
      notify("Could not save the draft in this browser.");
    }
  }

  function clearText() {
    if (!text) return;
    commit("", false);
    setSavedText(null);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore unavailable storage.
    }
    notify("Text cleared. You can undo this.");
  }

  async function importFile(file: File | undefined | null) {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      notify("That file is larger than 5 MB.");
      return;
    }
    const looksLikeText =
      file.type.startsWith("text/") ||
      file.type === "application/json" ||
      file.type === "application/xml" ||
      /\.(txt|md|markdown|csv|tsv|json|html?|xml|log)$/iu.test(file.name);
    if (!looksLikeText) {
      notify("Only text files can be imported.");
      return;
    }
    try {
      const content = normalizeNewlines(await file.text());
      if (content.includes("\u0000")) {
        notify("That file does not look like plain text.");
        return;
      }
      commit(content, false);
      notify(`Imported ${file.name}. You can undo this.`);
    } catch {
      notify("Could not read that file.");
    }
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    void importFile(event.target.files?.[0]);
    event.target.value = "";
  }

  function onDragOver(event: DragEvent<HTMLElement>) {
    // Only react to files, so dragging selected text inside the editor
    // keeps working normally.
    if (!hasFiles(event)) return;
    event.preventDefault();
    setDragging(true);
  }

  function onDragLeave(event: DragEvent<HTMLElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDragging(false);
    }
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    setDragging(false);
    if (!hasFiles(event)) return;
    event.preventDefault();
    void importFile(event.dataTransfer.files?.[0]);
  }

  function applyTransform(transform: Transform) {
    const { start, end } = selectionRef.current;

    if (end > start && end <= text.length) {
      const chunk = text.slice(start, end);
      const parts = chunk.match(/^(\s*)([\s\S]*?)(\s*)$/u);
      const lead = parts?.[1] ?? "";
      const core = parts?.[2] ?? chunk;
      const trail = parts?.[3] ?? "";

      if (!core) {
        notify("Select some text first.");
        return;
      }

      // Keep the selection's surrounding whitespace so words never get joined.
      const replaced = lead + transform.fn(core) + trail;
      const next = text.slice(0, start) + replaced + text.slice(end);
      if (next === text) {
        notify("Nothing to change.");
        return;
      }
      commit(next, false);
      selectRange(start, start + replaced.length);
      notify("Selection updated.");
      return;
    }

    const next = transform.fn(text);
    if (next === text) {
      notify("Nothing to change.");
      return;
    }
    commit(next, false);
    notify("Text updated.");
  }

  /* ---------- find & replace ---------- */

  const finder = useMemo(() => {
    if (!findText) return { re: null as RegExp | null, error: "" };

    const base = useRegex ? findText : escapeRegExp(findText);
    const source = wholeWord
      ? `(?<![\\p{L}\\p{N}\\p{M}_])(?:${base})(?![\\p{L}\\p{N}\\p{M}_])`
      : base;
    const flags = caseSensitive ? "g" : "gi";
    // Prefer unicode mode; fall back to legacy syntax for plain regex patterns.
    const candidates = wholeWord ? [`${flags}u`] : [`${flags}u`, flags];

    for (const candidate of candidates) {
      try {
        const re = new RegExp(source, candidate);
        if (new RegExp(source, candidate.replace("g", "")).test("")) {
          return { re: null as RegExp | null, error: "Pattern can't match empty text" };
        }
        return { re, error: "" };
      } catch {
        // Try the next candidate.
      }
    }
    return { re: null as RegExp | null, error: "Invalid pattern" };
  }, [findText, useRegex, wholeWord, caseSensitive]);

  const matchCount = useMemo(() => {
    if (!finder.re) return 0;
    let total = 0;
    for (const match of text.matchAll(finder.re)) {
      if (match[0] !== "") total += 1;
    }
    return total;
  }, [finder, text]);

  function findNext() {
    if (!finder.re) {
      notify(finder.error || "Enter the text you want to find.");
      return;
    }
    const re = new RegExp(finder.re.source, finder.re.flags);
    re.lastIndex = Math.min(selectionRef.current.end, text.length);
    let match = re.exec(text);
    if (!match || match[0] === "") {
      re.lastIndex = 0;
      match = re.exec(text);
    }
    if (!match || match[0] === "") {
      notify("No matching text found.");
      return;
    }
    selectRange(match.index, match.index + match[0].length);
  }

  function replaceAll() {
    if (!findText) {
      notify("Enter the text you want to find.");
      return;
    }
    if (!finder.re) {
      notify(finder.error || "Invalid pattern.");
      return;
    }
    if (!matchCount) {
      notify("No matching text found.");
      return;
    }
    const next = useRegex
      ? text.replace(finder.re, replaceText)
      : text.replace(finder.re, () => replaceText);
    if (next === text) {
      notify("Nothing to change.");
      return;
    }
    commit(next, false);
    notify(`${matchCount} replacement(s) made.`);
  }

  function resetAll() {
    setText("");
    setPlatform(NO_LIMIT_NAME);
    setCustomLimit(500);
    setWordGoal(0);
    setFindText("");
    setReplaceText("");
    setCaseSensitive(false);
    setWholeWord(false);
    setUseRegex(false);
    setSavedText(null);
    setFocusMode(false);
    collapseSelection(0);
    pastRef.current = [];
    futureRef.current = [];
    syncHistoryInfo();
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore unavailable storage.
    }
  }

  /* ---------- keyboard ---------- */

  function onEditorKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    const mod = event.ctrlKey || event.metaKey;
    if (!mod) return;
    const key = event.key.toLowerCase();

    if (key === "z" && !event.shiftKey) {
      event.preventDefault();
      undo();
    } else if ((key === "z" && event.shiftKey) || key === "y") {
      event.preventDefault();
      redo();
    } else if (key === "s") {
      event.preventDefault();
      saveDraft();
    }
  }

  /* ---------- render data ---------- */

  const insightRows: [string, string][] = [
    ["Reading time", formatDuration(stats.readingSeconds)],
    ["Speaking time", formatDuration(stats.speakingSeconds)],
    ["Average word length", `${stats.averageWordLength.toFixed(1)} chars`],
    ["Words per sentence", stats.wordsPerSentence.toFixed(1)],
    ["Longest sentence", `${stats.longestSentence} words`],
    ["Unique words", stats.uniqueWords.toLocaleString()],
    ["Lexical diversity", `${stats.lexicalDiversity.toFixed(0)}%`],
    ["Size in UTF-8", `${stats.bytes.toLocaleString()} bytes`],
    ["Links · Emails", `${stats.urls} · ${stats.emails}`],
    ["Hashtags · Mentions", `${stats.hashtags} · ${stats.mentions}`],
    ["Numbers · Emojis", `${stats.numbers} · ${stats.emojis}`],
  ];

  const activeTransforms = TRANSFORM_TABS.find((tab) => tab.id === transformTab) || TRANSFORM_TABS[0];
  const hasSelection = selection.end > selection.start;

  const readabilityTip = !stats.readability
    ? "Add at least a few English sentences to see a readability score."
    : stats.readability.score >= 60
      ? "Easy to read for most audiences. Nice work."
      : stats.readability.score >= 30
        ? "Try shorter sentences and simpler words to widen your audience."
        : "This is dense. Split long sentences and replace complex words.";

  // Focus mode is rendered into document.body (portal) so that no parent
  // element (transform / overflow / stacking context) can clip or hide it.
  const useFocusPortal = focusMode && loaded && typeof document !== "undefined";

  const editorCard = (
    <section
      className={`wc-editor-card ${focusMode ? "wc-focus" : ""} ${dragging ? "wc-drop" : ""}`}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="wc-section-header">
        <div>
          <h3>Your text</h3>
          <p>Type, paste, or drop a .txt file anywhere on this card.</p>
        </div>
        <div className="wc-header-tools">
          <button
            type="button"
            className="wc-icon-btn"
            onClick={undo}
            disabled={!historyInfo.undo}
            title="Undo (Ctrl+Z)"
          >
            Undo
          </button>
          <button
            type="button"
            className="wc-icon-btn"
            onClick={redo}
            disabled={!historyInfo.redo}
            title="Redo (Ctrl+Shift+Z)"
          >
            Redo
          </button>
          <button
            type="button"
            className="wc-icon-btn"
            onClick={() => setFocusMode((value) => !value)}
            aria-pressed={focusMode}
            title="Toggle focus mode (Esc to exit)"
          >
            {focusMode ? "Exit focus" : "Focus mode"}
          </button>
          <span className="wc-live">LIVE COUNTING</span>
        </div>
      </div>

      <textarea
        ref={editorRef}
        className="wc-editor"
        value={text}
        onChange={(event) => {
          commit(event.target.value, true);
          updateSelection(event.target);
        }}
        onSelect={(event) => updateSelection(event.currentTarget)}
        onKeyDown={onEditorKeyDown}
        placeholder="Start typing or paste your text here..."
        spellCheck
        aria-label="Text to analyze"
      />

      <div className="wc-editor-footer">
        <span>
          {hasSelection
            ? `Selected: ${selectionStats.words.toLocaleString()} words · ${selectionStats.characters.toLocaleString()} characters`
            : `${stats.words.toLocaleString()} words · ${stats.characters.toLocaleString()} characters`}
        </span>
        <span>
          {!text
            ? autosave
              ? "Autosave is on"
              : "Autosave is off"
            : saved
              ? "Draft saved"
              : autosave
                ? "Saving soon…"
                : "Unsaved changes"}
        </span>
      </div>

      <div className="wc-actions">
        <button type="button" onClick={() => copyText()}>
          Copy text
        </button>
        <button type="button" onClick={pasteText}>
          Paste
        </button>
        <button type="button" onClick={() => fileInputRef.current?.click()}>
          Import file
        </button>
        <button type="button" onClick={downloadText}>
          Download TXT
        </button>
        <button type="button" onClick={saveDraft}>
          Save draft
        </button>
        <button type="button" className="wc-danger" onClick={clearText}>
          Clear text
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".txt,.md,.markdown,.csv,.tsv,.json,.html,.htm,.xml,.log,text/*"
          className="wc-hidden-input"
          onChange={onFileChange}
        />
      </div>

      <Toggle
        className="wc-autosave"
        checked={autosave}
        onChange={setAutosave}
        label="Autosave draft in this browser"
        hint="Ctrl+S saves · Ctrl+Z undoes"
      />

      {dragging && <div className="wc-drop-overlay">Drop file to import</div>}
    </section>
  );

  const toastNode = toast ? (
    <div className="wc-toast" role="status">
      {toast}
    </div>
  ) : null;

  return (
    <ToolShell title="Word & Character Counter" onReset={resetAll} wide>
      <div className="wc-tool">
        <div className="wc-heading">
          <div>
            <div className="wc-eyebrow">TEXT & WRITING TOOL · PRO</div>
            <h2>Word & Character Counter</h2>
            <p>
              Write, analyze and optimize your text with live statistics, readability
              scoring and powerful editing tools. Everything runs in your browser.
            </p>
          </div>
          <div className="wc-private">
            <span className="wc-private-dot" />
            Private browser processing
          </div>
        </div>

        <div className="wc-stats">
          <div className="wc-stat wc-stat-primary">
            <span>Words</span>
            <strong>{stats.words.toLocaleString()}</strong>
            <small>Total words</small>
          </div>
          <div className="wc-stat">
            <span>Characters</span>
            <strong>{stats.characters.toLocaleString()}</strong>
            <small>Including spaces</small>
          </div>
          <div className="wc-stat">
            <span>No spaces</span>
            <strong>{stats.charactersNoSpaces.toLocaleString()}</strong>
            <small>Characters only</small>
          </div>
          <div className="wc-stat">
            <span>Sentences</span>
            <strong>{stats.sentences.toLocaleString()}</strong>
            <small>Estimated count</small>
          </div>
          <div className="wc-stat">
            <span>Paragraphs</span>
            <strong>{stats.paragraphs.toLocaleString()}</strong>
            <small>Text blocks</small>
          </div>
          <div className="wc-stat">
            <span>Lines</span>
            <strong>{stats.lines.toLocaleString()}</strong>
            <small>Line breaks</small>
          </div>
        </div>

        <div className="wc-main-grid">
          {useFocusPortal ? (
            <>
              <section className="wc-panel wc-focus-placeholder">
                <h3>Focus mode is on</h3>
                <p className="wc-panel-description">
                  Your editor is open full screen. Press Esc or click “Exit focus” to return.
                </p>
                <div className="wc-actions" style={{ marginTop: 12 }}>
                  <button type="button" onClick={() => setFocusMode(false)}>
                    Exit focus mode
                  </button>
                </div>
              </section>
              {createPortal(editorCard, document.body)}
            </>
          ) : (
            editorCard
          )}

          <aside className="wc-side">
            <section className="wc-panel">
              <div className="wc-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={sideTab === "insights"}
                  className={`wc-tab ${sideTab === "insights" ? "wc-tab-active" : ""}`}
                  onClick={() => setSideTab("insights")}
                >
                  Insights
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={sideTab === "readability"}
                  className={`wc-tab ${sideTab === "readability" ? "wc-tab-active" : ""}`}
                  onClick={() => setSideTab("readability")}
                >
                  Readability
                </button>
              </div>

              {sideTab === "insights" ? (
                <>
                  <div className="wc-estimate">
                    <span>Reading speed</span>
                    <select
                      className="wc-mini-select"
                      value={readingWpm}
                      onChange={(event) => setReadingWpm(Number(event.target.value))}
                      aria-label="Reading speed"
                    >
                      {READING_SPEEDS.map((speed) => (
                        <option key={speed.value} value={speed.value}>
                          {speed.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {insightRows.map(([label, value]) => (
                    <div className="wc-estimate" key={label}>
                      <span>{label}</span>
                      <strong>{value}</strong>
                    </div>
                  ))}
                  <div className="wc-estimate">
                    <span>Longest word</span>
                    <strong className="wc-longest">{stats.longestWord || "—"}</strong>
                  </div>
                </>
              ) : (
                <div className="wc-readability">
                  {stats.readability ? (
                    <>
                      <div className="wc-score-row">
                        <strong className="wc-score">{Math.round(stats.readability.score)}</strong>
                        <span className="wc-score-label">{stats.readability.label}</span>
                      </div>
                      <div className="wc-gauge" aria-hidden="true">
                        <div
                          className="wc-gauge-marker"
                          style={{ left: `${stats.readability.score}%` }}
                        />
                      </div>
                      <div className="wc-gauge-scale">
                        <span>Hard</span>
                        <span>Easy</span>
                      </div>
                      <div className="wc-estimate">
                        <span>Grade level</span>
                        <strong>{stats.readability.grade.toFixed(1)}</strong>
                      </div>
                      <div className="wc-estimate">
                        <span>Syllables per word</span>
                        <strong>{stats.readability.syllablesPerWord.toFixed(2)}</strong>
                      </div>
                      <div className="wc-estimate">
                        <span>Sentences over 25 words</span>
                        <strong>{stats.longSentences}</strong>
                      </div>
                    </>
                  ) : null}
                  <p className="wc-tip">{readabilityTip}</p>
                  <p className="wc-panel-description">
                    Flesch Reading Ease and grade level are estimates designed for English text.
                  </p>
                </div>
              )}
            </section>

            <section className="wc-panel">
              <h3>Limits & goals</h3>
              <p className="wc-panel-description">
                Check your character count against a platform limit or set your own.
              </p>

              <select
                className="wc-select"
                value={platform}
                onChange={(event) => setPlatform(event.target.value)}
                aria-label="Platform or content field"
              >
                <option value={NO_LIMIT_NAME}>Custom text (no limit)</option>
                {PLATFORM_GROUPS.map((group) => (
                  <optgroup key={group.group} label={group.group}>
                    {group.items.map((item) => (
                      <option key={item.name} value={item.name}>
                        {item.name} · {item.limit.toLocaleString()}
                      </option>
                    ))}
                  </optgroup>
                ))}
                <option value={CUSTOM_LIMIT_NAME}>{CUSTOM_LIMIT_NAME}</option>
              </select>

              {platform === CUSTOM_LIMIT_NAME && (
                <input
                  className="wc-number"
                  type="number"
                  min={1}
                  placeholder="Enter a limit"
                  value={customLimit || ""}
                  onChange={(event) => setCustomLimit(Math.max(0, Number(event.target.value) || 0))}
                  aria-label="Custom character limit"
                />
              )}

              {activeLimit > 0 ? (
                <>
                  <div className="wc-limit-numbers">
                    <strong>{stats.characters.toLocaleString()}</strong>
                    <span> / {activeLimit.toLocaleString()} characters</span>
                  </div>
                  <div className="wc-progress">
                    <div
                      className={`wc-progress-fill ${overLimit ? "wc-over" : nearLimit ? "wc-near" : ""}`}
                      style={{ width: `${usedPercentage}%` }}
                    />
                  </div>
                  <div className={`wc-limit-status ${overLimit ? "wc-limit-error" : ""}`}>
                    {overLimit
                      ? `${(stats.characters - activeLimit).toLocaleString()} characters over the limit`
                      : `${(activeLimit - stats.characters).toLocaleString()} characters remaining`}
                  </div>
                  <p className="wc-fineprint">
                    Platforms change their limits and count some characters (like links)
                    differently. Verify on the platform before publishing.
                  </p>
                </>
              ) : (
                <div className="wc-custom-note">
                  {platform === CUSTOM_LIMIT_NAME
                    ? "Enter a limit above to track your characters."
                    : "Custom text has no character limit."}
                </div>
              )}

              <div className="wc-goal">
                <label htmlFor="wc-word-goal">Word goal</label>
                <input
                  id="wc-word-goal"
                  className="wc-number"
                  type="number"
                  min={0}
                  placeholder="0 = off"
                  value={wordGoal || ""}
                  onChange={(event) => setWordGoal(Math.max(0, Number(event.target.value) || 0))}
                />
              </div>
              {wordGoal > 0 && (
                <>
                  <div className="wc-progress">
                    <div
                      className={`wc-progress-fill ${stats.words >= wordGoal ? "wc-done" : ""}`}
                      style={{ width: `${goalPercentage}%` }}
                    />
                  </div>
                  <div className="wc-limit-status">
                    {stats.words >= wordGoal
                      ? `Goal reached · ${stats.words.toLocaleString()} words`
                      : `${(wordGoal - stats.words).toLocaleString()} words to go`}
                  </div>
                </>
              )}
            </section>
          </aside>
        </div>

        <section className="wc-panel wc-tools-panel">
          <div className="wc-section-header">
            <div>
              <h3>Text editing tools</h3>
              <p>
                {hasSelection
                  ? "Tools will apply to your selected text only."
                  : "Clean up and transform your text instantly. Select text to edit just that part."}
              </p>
            </div>
            <div className="wc-tabs wc-tabs-inline" role="tablist">
              {TRANSFORM_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={transformTab === tab.id}
                  className={`wc-tab ${transformTab === tab.id ? "wc-tab-active" : ""}`}
                  onClick={() => setTransformTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="wc-transform-grid">
            {activeTransforms.items.map((item) => (
              <button key={item.id} type="button" onClick={() => applyTransform(item)}>
                {item.label}
              </button>
            ))}
          </div>

          <div className="wc-replace">
            <div className="wc-replace-head">
              <h4>Find and replace</h4>
              <span className={`wc-match-count ${finder.error ? "wc-limit-error" : ""}`}>
                {finder.error
                  ? finder.error
                  : findText
                    ? `${matchCount.toLocaleString()} match${matchCount === 1 ? "" : "es"}`
                    : ""}
              </span>
            </div>
            <div className="wc-replace-fields">
              <input
                value={findText}
                onChange={(event) => setFindText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") findNext();
                }}
                placeholder="Find text..."
                aria-label="Find text"
              />
              <input
                value={replaceText}
                onChange={(event) => setReplaceText(event.target.value)}
                placeholder="Replace with..."
                aria-label="Replace with"
              />
              <div className="wc-replace-buttons">
                <button type="button" className="wc-secondary" onClick={findNext}>
                  Find next
                </button>
                <button type="button" onClick={replaceAll}>
                  Replace all
                </button>
              </div>
            </div>
            <div className="wc-options">
              <Toggle checked={caseSensitive} onChange={setCaseSensitive} label="Match case" />
              <Toggle checked={wholeWord} onChange={setWholeWord} label="Whole word" />
              <Toggle checked={useRegex} onChange={setUseRegex} label="Regular expression" />
            </div>
          </div>
        </section>

        <section className="wc-panel wc-analysis">
          <button
            type="button"
            className="wc-analysis-toggle"
            onClick={() => setShowAnalysis(!showAnalysis)}
            aria-expanded={showAnalysis}
          >
            <span>
              <strong>Keyword frequency analysis</strong>
              <small>See which words and phrases appear most often in your text.</small>
            </span>
            <span>{showAnalysis ? "−" : "+"}</span>
          </button>

          {showAnalysis && (
            <>
              <div className="wc-keyword-controls">
                <div className="wc-tabs wc-tabs-inline" role="tablist">
                  {([1, 2, 3] as const).map((size) => (
                    <button
                      key={size}
                      type="button"
                      role="tab"
                      aria-selected={keywordSize === size}
                      className={`wc-tab ${keywordSize === size ? "wc-tab-active" : ""}`}
                      onClick={() => setKeywordSize(size)}
                    >
                      {size === 1 ? "Words" : size === 2 ? "2-word phrases" : "3-word phrases"}
                    </button>
                  ))}
                </div>
                <Toggle
                  checked={filterStopWords}
                  onChange={setFilterStopWords}
                  label="Hide common words"
                />
                <button
                  type="button"
                  className="wc-link-btn"
                  onClick={() =>
                    copyText(
                      keywords.map((k) => `${k.word}, ${k.count}, ${k.density.toFixed(1)}%`).join("\n"),
                      "Keywords copied."
                    )
                  }
                >
                  Copy list
                </button>
              </div>

              <div className="wc-keywords">
                {keywords.length ? (
                  keywords.map((item) => (
                    <div className="wc-keyword" key={item.word}>
                      <span className="wc-keyword-name">{item.word}</span>
                      <span className="wc-keyword-bar" aria-hidden="true">
                        <span
                          style={{
                            width: `${Math.min(100, (item.count / keywords[0].count) * 100)}%`,
                          }}
                        />
                      </span>
                      <strong>
                        {item.count}× · {item.density.toFixed(1)}%
                      </strong>
                    </div>
                  ))
                ) : (
                  <p className="wc-empty">
                    {keywordSize === 1
                      ? "Add more text to see keyword frequency analysis."
                      : "No phrase appears twice yet. Add more text or try single words."}
                  </p>
                )}
              </div>
            </>
          )}
          <p className="wc-analysis-note">
            Density is the share of all words in your text. This is a simple frequency
            analysis, not an SEO score.
          </p>
        </section>

        <section className="wc-panel wc-export">
          <div>
            <h3>Export & share</h3>
            <p className="wc-panel-description">
              Save your statistics as a JSON report or copy a quick summary.
            </p>
          </div>
          <div className="wc-actions">
            <button type="button" onClick={copySummary}>
              Copy stats summary
            </button>
            <button type="button" onClick={exportReport}>
              Export JSON report
            </button>
          </div>
        </section>

        <div className="wc-bottom-note">
          <strong>Your privacy matters.</strong>
          <span>
            Text is processed locally in your browser. Saving a draft stores it in this
            browser only; it does not sync across devices.
          </span>
        </div>

        {/* Toast goes to <body> so it always sits above focus mode */}
        {toastNode && loaded && typeof document !== "undefined"
          ? createPortal(toastNode, document.body)
          : toastNode}
      </div>

      <style jsx global>{`
        .wc-tool {
          color: #20242d;
          width: 100%;
          display: flex;
          flex-direction: column;
          gap: 20px;
          font-family: inherit;
        }

        .wc-heading {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 18px;
          flex-wrap: wrap;
        }

        .wc-eyebrow {
          color: #f05a28;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1.4px;
          margin-bottom: 8px;
        }

        .wc-heading h2 {
          font-size: clamp(23px, 3vw, 31px);
          line-height: 1.2;
          margin: 0 0 8px;
          font-weight: 800;
          letter-spacing: -0.8px;
        }

        .wc-heading p,
        .wc-section-header p,
        .wc-panel-description {
          color: #737985;
          font-size: 13px;
          line-height: 1.6;
          margin: 0;
        }

        .wc-private {
          display: flex;
          align-items: center;
          gap: 8px;
          background: #f1faf5;
          border: 1px solid #d9f0e2;
          border-radius: 30px;
          padding: 9px 13px;
          color: #287a4a;
          font-size: 11px;
          font-weight: 700;
        }

        .wc-private-dot {
          height: 7px;
          width: 7px;
          background: #26a65b;
          border-radius: 50%;
        }

        .wc-stats {
          display: grid;
          grid-template-columns: repeat(6, minmax(0, 1fr));
          gap: 10px;
        }

        .wc-stat {
          border: 1px solid #e9eaf0;
          background: #fff;
          border-radius: 13px;
          padding: 14px;
          min-width: 0;
        }

        .wc-stat-primary {
          border-color: #ffd7c8;
          background: #fff8f4;
        }

        .wc-stat span,
        .wc-stat small {
          display: block;
          color: #737985;
          font-size: 11px;
        }

        .wc-stat strong {
          display: block;
          font-size: clamp(20px, 2.4vw, 27px);
          margin: 7px 0 5px;
          font-weight: 800;
          letter-spacing: -0.6px;
          overflow-wrap: anywhere;
        }

        .wc-stat-primary strong {
          color: #ed5b2b;
        }

        .wc-main-grid {
          display: grid;
          grid-template-columns: minmax(0, 2fr) minmax(280px, 0.8fr);
          gap: 15px;
          align-items: start;
        }

        .wc-editor-card,
        .wc-panel {
          background: #fff;
          border: 1px solid #e9eaf0;
          border-radius: 15px;
          padding: 17px;
          min-width: 0;
          box-sizing: border-box;
          color: #20242d;
          font-family: inherit;
        }

        .wc-editor-card {
          position: relative;
        }

        .wc-editor-card.wc-drop {
          border-color: #f0784d;
          box-shadow: 0 0 0 3px rgba(240, 90, 40, 0.12);
        }

        .wc-editor-card.wc-focus {
          position: fixed;
          top: 0;
          right: 0;
          bottom: 0;
          left: 0;
          width: 100vw;
          height: 100vh;
          height: 100dvh;
          z-index: 9000;
          border-radius: 0;
          border: 0;
          background: #fff;
          padding: 22px clamp(16px, 6vw, 90px);
          display: flex;
          flex-direction: column;
          overflow: auto;
        }

        .wc-focus .wc-editor {
          flex: 1 1 auto;
          min-height: 200px;
          height: auto;
          resize: none;
          font-size: 17px;
          line-height: 1.9;
        }

        .wc-focus-placeholder {
          min-height: 120px;
        }

        .wc-drop-overlay {
          position: absolute;
          inset: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          background: rgba(255, 248, 244, 0.92);
          border-radius: 15px;
          color: #e85c2d;
          font-size: 14px;
          font-weight: 800;
          pointer-events: none;
        }

        .wc-section-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          margin-bottom: 13px;
          flex-wrap: wrap;
        }

        .wc-section-header h3,
        .wc-panel h3 {
          margin: 0 0 4px;
          font-size: 15px;
          font-weight: 800;
        }

        .wc-header-tools {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
        }

        .wc-icon-btn {
          border: 1px solid #e5e6eb;
          background: #fff;
          color: #303541;
          border-radius: 7px;
          padding: 6px 10px;
          font-family: inherit;
          font-size: 11px;
          font-weight: 700;
          cursor: pointer;
          transition: 0.2s;
        }

        .wc-icon-btn:hover:not(:disabled) {
          border-color: #f0784d;
          color: #e85c2d;
          background: #fff8f4;
        }

        .wc-icon-btn:disabled {
          opacity: 0.4;
          cursor: not-allowed;
        }

        .wc-live {
          color: #e85c2d;
          background: #fff1e9;
          border-radius: 5px;
          padding: 6px 8px;
          font-size: 9px;
          font-weight: 800;
          letter-spacing: 0.7px;
        }

        .wc-editor {
          display: block;
          width: 100%;
          box-sizing: border-box;
          min-height: clamp(420px, 60vh, 720px);
          resize: vertical;
          padding: 18px;
          border: 1px solid #e3e5eb;
          border-radius: 10px;
          background: #fcfcfd;
          color: #242832;
          font-family: inherit;
          font-size: 15px;
          line-height: 1.8;
          outline: none;
          transition: border-color 0.2s, box-shadow 0.2s;
          height: 400px;
        }

        .wc-editor:focus,
        .wc-select:focus,
        .wc-number:focus,
        .wc-mini-select:focus,
        .wc-replace input:focus {
          border-color: #f0784d;
          box-shadow: 0 0 0 3px rgba(240, 90, 40, 0.1);
        }

        .wc-editor-footer {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          flex-wrap: wrap;
          padding: 10px 1px 12px;
          color: #858a94;
          font-size: 11px;
        }

        .wc-actions {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
        }

        .wc-actions button,
        .wc-transform-grid button,
        .wc-replace button {
          border: 1px solid #e5e6eb;
          background: #fff;
          color: #303541;
          border-radius: 8px;
          padding: 9px 12px;
          font-family: inherit;
          font-size: 11px;
          font-weight: 700;
          cursor: pointer;
          transition: 0.2s;
        }

        .wc-actions button:hover,
        .wc-transform-grid button:hover {
          border-color: #f0784d;
          color: #e85c2d;
          background: #fff8f4;
        }

        .wc-actions .wc-danger {
          color: #c04444;
        }

        .wc-hidden-input {
          display: none;
        }

        /* ---------- toggle switch ---------- */

        .wc-toggle {
          position: relative;
          display: inline-flex;
          align-items: center;
          gap: 9px;
          color: #4b515d;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          user-select: none;
        }

        .wc-toggle input {
          position: absolute;
          opacity: 0;
          width: 1px;
          height: 1px;
          margin: 0;
          pointer-events: none;
        }

        .wc-toggle-track {
          position: relative;
          flex: none;
          width: 36px;
          height: 20px;
          border-radius: 20px;
          background: #d3d6dd;
          transition: background 0.2s;
        }

        .wc-toggle-thumb {
          position: absolute;
          top: 2px;
          left: 2px;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.28);
          transition: transform 0.2s;
        }

        .wc-toggle:hover .wc-toggle-track {
          background: #c3c7d0;
        }

        .wc-toggle input:checked + .wc-toggle-track {
          background: #f05a28;
        }

        .wc-toggle:hover input:checked + .wc-toggle-track {
          background: #d94a1c;
        }

        .wc-toggle input:checked + .wc-toggle-track .wc-toggle-thumb {
          transform: translateX(16px);
        }

        .wc-toggle input[role="switch"]:focus-visible {
          outline: none;
        }

        .wc-toggle input[role="switch"]:focus-visible + .wc-toggle-track {
          outline: 2px solid #f05a28;
          outline-offset: 2px;
        }

        .wc-autosave {
          margin-top: 13px;
          flex-wrap: wrap;
        }

        .wc-hint {
          color: #9a9fa9;
          font-size: 11px;
          font-weight: 500;
          margin-left: 2px;
        }

        .wc-side {
          display: flex;
          flex-direction: column;
          gap: 13px;
        }

        .wc-panel h3 {
          margin-bottom: 13px;
        }

        .wc-tabs {
          display: flex;
          gap: 4px;
          background: #f4f5f8;
          border-radius: 9px;
          padding: 3px;
          margin-bottom: 8px;
        }

        .wc-tabs-inline {
          margin-bottom: 0;
          flex-wrap: wrap;
        }

        .wc-tab {
          flex: 1;
          border: 0;
          background: transparent;
          color: #737985;
          border-radius: 7px;
          padding: 7px 11px;
          font-family: inherit;
          font-size: 11px;
          font-weight: 700;
          cursor: pointer;
          white-space: nowrap;
          transition: 0.2s;
        }

        .wc-tab:hover {
          color: #e85c2d;
        }

        .wc-tab-active {
          background: #fff;
          color: #e85c2d;
          box-shadow: 0 1px 4px rgba(32, 36, 45, 0.08);
        }

        .wc-estimate {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 10px;
          padding: 10px 0;
          border-bottom: 1px solid #f0f0f3;
          font-size: 12px;
        }

        .wc-estimate:last-child {
          border-bottom: 0;
        }

        .wc-estimate span {
          color: #747985;
        }

        .wc-estimate strong {
          font-size: 12px;
          text-align: right;
          overflow-wrap: anywhere;
        }

        .wc-longest {
          max-width: 120px;
        }

        .wc-mini-select {
          border: 1px solid #e5e6eb;
          border-radius: 7px;
          background: #fff;
          color: #303541;
          padding: 5px 7px;
          font-family: inherit;
          font-size: 11px;
          outline: none;
        }

        .wc-readability {
          padding-top: 6px;
        }

        .wc-score-row {
          display: flex;
          align-items: baseline;
          gap: 10px;
        }

        .wc-score {
          font-size: 36px;
          font-weight: 800;
          letter-spacing: -1px;
          color: #ed5b2b;
        }

        .wc-score-label {
          font-size: 13px;
          font-weight: 700;
          color: #303541;
        }

        .wc-gauge {
          position: relative;
          height: 8px;
          margin: 12px 0 6px;
          border-radius: 20px;
          background: linear-gradient(90deg, #dc4b4b 0%, #f0a028 45%, #27a66b 100%);
        }

        .wc-gauge-marker {
          position: absolute;
          top: -4px;
          width: 4px;
          height: 16px;
          margin-left: -2px;
          border-radius: 3px;
          background: #20242d;
          transition: left 0.25s;
        }

        .wc-gauge-scale {
          display: flex;
          justify-content: space-between;
          color: #858a94;
          font-size: 10px;
          margin-bottom: 8px;
        }

        .wc-tip {
          margin: 12px 0 8px;
          padding: 10px 12px;
          background: #fff8f4;
          border: 1px solid #ffd7c8;
          border-radius: 9px;
          color: #8a3a1a;
          font-size: 12px;
          line-height: 1.5;
        }

        .wc-select,
        .wc-number {
          width: 100%;
          box-sizing: border-box;
          padding: 11px;
          margin-top: 12px;
          background: #fff;
          border: 1px solid #e5e6eb;
          border-radius: 8px;
          color: #303541;
          font-family: inherit;
          font-size: 12px;
          outline: none;
        }

        .wc-limit-numbers {
          margin-top: 15px;
          font-size: 12px;
          color: #777d88;
        }

        .wc-limit-numbers strong {
          color: #242832;
          font-size: 22px;
          font-weight: 800;
        }

        .wc-progress {
          height: 8px;
          margin: 10px 0;
          background: #f0f1f4;
          border-radius: 20px;
          overflow: hidden;
        }

        .wc-progress-fill {
          height: 100%;
          background: #27a66b;
          border-radius: 20px;
          transition: width 0.2s;
        }

        .wc-progress-fill.wc-near {
          background: #f0a028;
        }

        .wc-progress-fill.wc-over {
          background: #dc4b4b;
        }

        .wc-progress-fill.wc-done {
          background: #f05a28;
        }

        .wc-limit-status {
          color: #24834f;
          font-size: 11px;
          font-weight: 700;
        }

        .wc-limit-error {
          color: #c43e3e;
        }

        .wc-fineprint {
          margin: 8px 0 0;
          color: #9a9fa9;
          font-size: 10px;
          line-height: 1.5;
        }

        .wc-custom-note {
          padding: 15px 0 2px;
          color: #747985;
          font-size: 12px;
        }

        .wc-goal {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-top: 16px;
          padding-top: 14px;
          border-top: 1px solid #f0f0f3;
        }

        .wc-goal label {
          color: #4b515d;
          font-size: 12px;
          font-weight: 700;
        }

        .wc-goal .wc-number {
          width: 110px;
          margin-top: 0;
        }

        .wc-transform-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 9px;
        }

        .wc-transform-grid button {
          min-height: 42px;
        }

        .wc-replace {
          border-top: 1px solid #eeeef2;
          margin-top: 18px;
          padding-top: 17px;
        }

        .wc-replace-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 10px;
          margin-bottom: 10px;
        }

        .wc-replace h4 {
          margin: 0;
          font-size: 12px;
          font-weight: 800;
        }

        .wc-match-count {
          color: #e85c2d;
          font-size: 11px;
          font-weight: 700;
        }

        .wc-replace-fields {
          display: grid;
          grid-template-columns: 1fr 1fr auto;
          gap: 8px;
        }

        .wc-replace-buttons {
          display: flex;
          gap: 8px;
        }

        .wc-replace-fields > input {
          min-width: 0;
          border: 1px solid #e5e6eb;
          border-radius: 8px;
          padding: 10px;
          outline: none;
          font-family: inherit;
          font-size: 12px;
        }

        .wc-replace-buttons button {
          background: #f05a28;
          color: white;
          border-color: #f05a28;
        }

        .wc-replace-buttons button:hover {
          background: #d94a1c;
        }

        .wc-replace-buttons .wc-secondary {
          background: #fff;
          color: #303541;
          border-color: #e5e6eb;
        }

        .wc-replace-buttons .wc-secondary:hover {
          background: #fff8f4;
          color: #e85c2d;
          border-color: #f0784d;
        }

        .wc-options {
          display: flex;
          gap: 20px;
          flex-wrap: wrap;
          margin-top: 14px;
        }

        .wc-analysis {
          padding: 0;
          overflow: hidden;
        }

        .wc-analysis-toggle {
          width: 100%;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          text-align: left;
          border: 0;
          background: #fff;
          padding: 17px;
          cursor: pointer;
          color: #252a34;
          font-family: inherit;
        }

        .wc-analysis-toggle strong,
        .wc-analysis-toggle small {
          display: block;
        }

        .wc-analysis-toggle strong {
          font-size: 14px;
        }

        .wc-analysis-toggle small {
          color: #818692;
          font-size: 11px;
          margin-top: 4px;
        }

        .wc-analysis-toggle > span:last-child {
          font-size: 22px;
          color: #ed5b2b;
        }

        .wc-keyword-controls {
          display: flex;
          align-items: center;
          gap: 16px;
          flex-wrap: wrap;
          padding: 0 17px 13px;
        }

        .wc-link-btn {
          margin-left: auto;
          border: 0;
          background: transparent;
          color: #e85c2d;
          font-family: inherit;
          font-size: 11px;
          font-weight: 700;
          cursor: pointer;
        }

        .wc-link-btn:hover {
          text-decoration: underline;
        }

        .wc-keywords {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 8px;
          padding: 0 17px 15px;
        }

        .wc-keyword {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 56px auto;
          align-items: center;
          gap: 10px;
          padding: 10px 12px;
          border-radius: 8px;
          background: #f8f8fa;
          font-size: 12px;
          min-width: 0;
        }

        .wc-keyword-name {
          overflow-wrap: anywhere;
        }

        .wc-keyword-bar {
          display: block;
          height: 5px;
          background: #ececf0;
          border-radius: 10px;
          overflow: hidden;
        }

        .wc-keyword-bar span {
          display: block;
          height: 100%;
          background: #f05a28;
          border-radius: 10px;
        }

        .wc-keyword strong {
          color: #e85c2d;
          white-space: nowrap;
          font-size: 11px;
        }

        .wc-empty {
          color: #818692;
          font-size: 12px;
          grid-column: 1 / -1;
        }

        .wc-analysis-note {
          margin: 0;
          padding: 0 17px 15px;
          color: #8a8f99;
          font-size: 10px;
          line-height: 1.6;
        }

        .wc-export {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 14px;
          flex-wrap: wrap;
        }

        .wc-export h3 {
          margin-bottom: 4px;
        }

        .wc-bottom-note {
          display: flex;
          gap: 7px;
          flex-wrap: wrap;
          padding: 13px 15px;
          background: #f6f7f9;
          border-radius: 9px;
          color: #727985;
          font-size: 11px;
          line-height: 1.6;
        }

        .wc-bottom-note strong {
          color: #424854;
        }

        .wc-toast {
          position: fixed;
          z-index: 9500;
          bottom: 25px;
          left: 50%;
          transform: translateX(-50%);
          background: #252a34;
          color: #fff;
          padding: 12px 18px;
          border-radius: 9px;
          font-size: 12px;
          font-weight: 700;
          box-shadow: 0 8px 30px rgba(0, 0, 0, 0.18);
          max-width: calc(100vw - 30px);
          text-align: center;
        }

        .wc-editor-card button:focus-visible,
        .wc-editor-card textarea:focus-visible,
        .wc-tool button:focus-visible,
        .wc-tool select:focus-visible,
        .wc-tool input:not([role="switch"]):focus-visible {
          outline: 2px solid #f05a28;
          outline-offset: 2px;
        }

        @media (max-width: 1050px) {
          .wc-stats {
            grid-template-columns: repeat(3, minmax(0, 1fr));
          }

          .wc-main-grid {
            grid-template-columns: 1fr;
          }

          .wc-side {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            align-items: start;
          }
        }

        @media (max-width: 650px) {
          .wc-stats {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 8px;
          }

          .wc-stat {
            padding: 12px;
          }

          .wc-editor-card,
          .wc-panel {
            padding: 13px;
          }

          .wc-editor-card.wc-focus {
            padding: 14px;
          }

          .wc-side {
            grid-template-columns: 1fr;
          }

          .wc-transform-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .wc-replace-fields {
            grid-template-columns: 1fr;
          }

          .wc-replace-buttons button {
            flex: 1;
            min-height: 40px;
          }

          .wc-keywords {
            grid-template-columns: 1fr;
          }

          .wc-editor {
            min-height: 340px;
          }

          .wc-actions button {
            flex: 1 1 calc(50% - 8px);
          }

          .wc-link-btn {
            margin-left: 0;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .wc-tool *,
          .wc-editor-card *,
          .wc-toast {
            transition: none !important;
          }
        }
      `}</style>
    </ToolShell>
  );
}