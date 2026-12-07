"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Format = "text" | "html" | "markdown" | "json" | "jsx";
type Vocabulary = "classic" | "extended";
type Rhythm = "short" | "medium" | "long" | "mixed";

type SampleConfig = {
  paragraphCount: number;
  wordsPerParagraph: number;
  rhythm: Rhythm;
  vocabulary: Vocabulary;
  seed: string;
  startWithLorem: boolean;
};

/* ------------------------------------------------------------------ */
/* Word banks                                                          */
/* ------------------------------------------------------------------ */

const CLASSIC_VOCABULARY = (
  "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor " +
  "incididunt ut labore et dolore magna aliqua ut enim ad minim veniam quis nostrud " +
  "exercitation ullamco laboris nisi aliquip ex ea commodo consequat duis aute irure " +
  "in reprehenderit voluptate velit esse cillum eu fugiat nulla pariatur excepteur " +
  "sint occaecat cupidatat non proident sunt culpa qui officia deserunt mollit anim " +
  "id est laborum"
).split(" ");

const EXTENDED_VOCABULARY = [
  ...CLASSIC_VOCABULARY,
  ...(
    "adipisci architecto beatae blanditiis consequatur corporis debitis delectus " +
    "distinctio doloremque dolores dolorum ducimus eaque earum eius eligendi eos error " +
    "eveniet excepturi expedita explicabo facere facilis fugit harum hic illum impedit " +
    "incidunt inventore ipsa iste iure iusto laudantium libero magnam maiores maxime " +
    "minima minus modi molestiae molestias necessitatibus nemo neque nesciunt nihil " +
    "nobis nostrum nulla numquam odio officiis omnis optio pariatur perferendis " +
    "perspiciatis placeat porro possimus praesentium provident quas quasi qui quia " +
    "quibusdam quidem quisquam quo quod ratione recusandae reiciendis rem repellat " +
    "repellendus reprehenderit repudiandae rerum saepe sapiente sequi similique sint " +
    "soluta suscipit tempora tempore temporibus tenetur totam ullam unde vel velit " +
    "veritatis vero vitae voluptas voluptate voluptatem voluptates voluptatibus"
  ).split(" "),
];

/* ------------------------------------------------------------------ */
/* Presets & formats                                                   */
/* ------------------------------------------------------------------ */

const PRESETS = {
  "UI copy": { paragraphs: 2, words: 25, rhythm: "short" },
  Balanced: { paragraphs: 4, words: 80, rhythm: "medium" },
  "Long-form": { paragraphs: 6, words: 160, rhythm: "long" },
  "Blog intro": { paragraphs: 3, words: 110, rhythm: "mixed" },
  Microcopy: { paragraphs: 1, words: 15, rhythm: "short" },
} as const;

type PresetName = keyof typeof PRESETS;

const SENTENCE_RANGES: Record<Rhythm, readonly [number, number]> = {
  short: [4, 9],
  medium: [8, 16],
  long: [14, 26],
  mixed: [4, 26],
};

const RHYTHMS: ReadonlyArray<{ id: Rhythm; label: string }> = [
  { id: "short", label: "Short" },
  { id: "medium", label: "Medium" },
  { id: "long", label: "Long" },
  { id: "mixed", label: "Mixed" },
];

const FORMATS: ReadonlyArray<{
  id: Format;
  label: string;
  extension: string;
  mime: string;
}> = [
  { id: "text", label: "Text", extension: "txt", mime: "text/plain;charset=utf-8" },
  { id: "html", label: "HTML", extension: "html", mime: "text/html;charset=utf-8" },
  { id: "markdown", label: "Markdown", extension: "md", mime: "text/markdown;charset=utf-8" },
  { id: "json", label: "JSON", extension: "json", mime: "application/json;charset=utf-8" },
  { id: "jsx", label: "JSX", extension: "jsx", mime: "text/plain;charset=utf-8" },
];

/* ------------------------------------------------------------------ */
/* Pure helpers                                                        */
/* ------------------------------------------------------------------ */

const HTML_ENTITIES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

const JSX_ENTITIES: Record<string, string> = {
  "{": "&#123;",
  "}": "&#125;",
  "<": "&lt;",
  ">": "&gt;",
  "&": "&amp;",
};

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => HTML_ENTITIES[character] ?? character);
}

function escapeJsx(value: string): string {
  return value.replace(/[{}<>&]/g, (character) => JSX_ENTITIES[character] ?? character);
}

/**
 * Deterministic FNV-1a + mulberry32 random source.
 * Empty seed falls back to Math.random (fresh sequence each run).
 */
function createRandom(seed: string): () => number {
  const trimmed = seed.trim();
  if (!trimmed) return Math.random;

  let state = 2166136261;
  for (let index = 0; index < trimmed.length; index += 1) {
    state = Math.imul(state ^ trimmed.charCodeAt(index), 16777619);
  }

  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function punctuateSentence(words: string[]): string {
  if (words.length === 0) return "";
  const sentence = words.join(" ");
  return sentence.charAt(0).toLocaleUpperCase() + sentence.slice(1) + ".";
}

function buildParagraph(
  random: () => number,
  target: number,
  bank: readonly string[],
  range: readonly [number, number],
  forceLorem: boolean,
): string {
  const [minLength, maxLength] = range;
  const sentences: string[] = [];
  let produced = 0;
  let previousWord = "";
  let guard = 0;

  while (produced < target && guard < 1000) {
    guard += 1;
    const remaining = target - produced;
    let length = minLength + Math.floor(random() * (maxLength - minLength + 1));
    length = Math.max(1, Math.min(length, remaining));

    // Keep "Lorem ipsum" together inside the first sentence.
    if (forceLorem && sentences.length === 0 && remaining > 1) {
      length = Math.max(length, 2);
    }

    const words: string[] = [];
    for (let index = 0; index < length; index += 1) {
      const position = produced + index;
      if (forceLorem && position === 0) {
        words.push("Lorem");
        previousWord = "ipsum";
        continue;
      }
      if (forceLorem && position === 1) {
        words.push("ipsum");
        continue;
      }

      let word = bank[Math.floor(random() * bank.length)];
      let attempts = 0;
      while (word === previousWord && attempts < 6) {
        word = bank[Math.floor(random() * bank.length)];
        attempts += 1;
      }
      previousWord = word;
      words.push(word);
    }

    produced += length;
    sentences.push(punctuateSentence(words));
  }

  return sentences.join(" ");
}

function createSample(config: SampleConfig): string[] {
  const random = createRandom(config.seed);
  const bank = config.vocabulary === "extended" ? EXTENDED_VOCABULARY : CLASSIC_VOCABULARY;
  const range = SENTENCE_RANGES[config.rhythm];

  return Array.from({ length: config.paragraphCount }, (_, index) =>
    buildParagraph(random, config.wordsPerParagraph, bank, range, config.startWithLorem && index === 0),
  );
}

function buildOutput(
  paragraphs: string[],
  format: Format,
  meta: { seed: string; wordCount: number },
): string {
  switch (format) {
    case "html":
      return paragraphs.map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join("\n");
    case "markdown":
      return paragraphs.join("\n\n");
    case "json":
      return JSON.stringify(
        {
          generator: "Lorem Ipsum Generator",
          seed: meta.seed || null,
          wordCount: meta.wordCount,
          paragraphCount: paragraphs.length,
          paragraphs,
        },
        null,
        2,
      );
    case "jsx":
      return [
        "export default function Placeholder() {",
        "  return (",
        "    <>",
        ...paragraphs.map((paragraph) => `      <p>${escapeJsx(paragraph)}</p>`),
        "    </>",
        "  );",
        "}",
      ].join("\n");
    default:
      return paragraphs.join("\n\n");
  }
}

async function writeClipboard(value: string): Promise<void> {
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    await navigator.clipboard.writeText(value);
    return;
  }

  if (typeof document === "undefined") {
    throw new Error("Clipboard access is unavailable in this browser.");
  }

  const area = document.createElement("textarea");
  area.value = value;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "-9999px";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();

  let copied = false;
  try {
    copied = document.execCommand("copy");
  } finally {
    area.remove();
  }

  if (!copied) throw new Error("Clipboard access is unavailable in this browser.");
}

function downloadFile(value: string, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([value], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const STYLES = `
.lxp {
  --lxp-bg: #ffffff;
  --lxp-panel: #f6f7fb;
  --lxp-panel-2: #eceff7;
  --lxp-border: #e2e6f0;
  --lxp-text: #0f1320;
  --lxp-muted: #5d6780;
  --lxp-accent: #ff5a1f;
  --lxp-accent-2: #e64a14;
  --lxp-accent-soft: #fff0e8;
  --lxp-danger: #b42318;
  --lxp-danger-soft: #fef3f2;
  --lxp-warn: #b54708;
  --lxp-warn-soft: #fffaeb;
  --lxp-shadow: 0 1px 2px rgba(15, 19, 32, 0.04), 0 18px 40px -26px rgba(15, 19, 32, 0.45);
  display: grid;
  gap: 18px;
  color: var(--lxp-text);
  font-size: 14px;
  line-height: 1.5;
}
@media (prefers-color-scheme: dark) {
  .lxp {
    --lxp-bg: #14161f;
    --lxp-panel: #1a1d29;
    --lxp-panel-2: #212533;
    --lxp-border: #2b3042;
    --lxp-text: #eef1f8;
    --lxp-muted: #9aa4bd;
    --lxp-accent: #ff5a1f;
    --lxp-accent-2: #e64a14;
    --lxp-accent-soft: #3a2116;
    --lxp-danger: #ff9b90;
    --lxp-danger-soft: #3a1d1b;
    --lxp-warn: #ffce73;
    --lxp-warn-soft: #3a2c14;
    --lxp-shadow: 0 1px 2px rgba(0, 0, 0, 0.5), 0 18px 40px -26px rgba(0, 0, 0, 0.9);
  }
}
.lxp *, .lxp *::before, .lxp *::after { box-sizing: border-box; }

.lxp-intro { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; justify-content: space-between; }
.lxp-eyebrow { font-size: 11px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--lxp-accent); }
.lxp-lede { margin: 6px 0 0; max-width: 62ch; color: var(--lxp-muted); font-size: 13.5px; }
.lxp-tags { display: flex; flex-wrap: wrap; gap: 8px; }
.lxp-tag { border: 1px solid var(--lxp-border); background: var(--lxp-panel); color: var(--lxp-muted); border-radius: 999px; padding: 4px 10px; font-size: 11.5px; font-weight: 600; }

.lxp-grid { display: grid; gap: 18px; grid-template-columns: minmax(0, 400px) minmax(0, 1fr); align-items: start; }
@media (max-width: 980px) { .lxp-grid { grid-template-columns: minmax(0, 1fr); } }

.lxp-card {
  display: grid; gap: 16px; align-content: start; padding: 20px;
  border: 1px solid var(--lxp-border); border-radius: 18px;
  background: var(--lxp-bg); box-shadow: var(--lxp-shadow);
}
.lxp-card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.lxp-card-head h3 { margin: 0; font-size: 15px; font-weight: 700; letter-spacing: -0.01em; }
.lxp-chip { border-radius: 999px; padding: 4px 10px; font-size: 11px; font-weight: 700; letter-spacing: 0.02em; background: var(--lxp-accent-soft); color: var(--lxp-accent); white-space: nowrap; }
.lxp-chip.is-warn { background: var(--lxp-warn-soft); color: var(--lxp-warn); }

.lxp-field { display: grid; gap: 8px; }
.lxp-label { font-size: 12.5px; font-weight: 700; }
.lxp-label-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.lxp-label-row label { font-size: 12.5px; font-weight: 700; }
.lxp-muted { color: var(--lxp-muted); font-weight: 600; }
.lxp-hint { margin: 0; font-size: 11.5px; color: var(--lxp-muted); }

.lxp-range { width: 100%; accent-color: var(--lxp-accent); cursor: pointer; }
.lxp-number {
  width: 78px; padding: 6px 8px; text-align: center; border-radius: 9px;
  border: 1px solid var(--lxp-border); background: var(--lxp-panel); color: var(--lxp-text);
  font: inherit; font-size: 12.5px; font-weight: 700; font-variant-numeric: tabular-nums;
}
.lxp-input, .lxp-select {
  width: 100%; padding: 10px 12px; border-radius: 11px; border: 1px solid var(--lxp-border);
  background: var(--lxp-panel); color: var(--lxp-text); font: inherit; font-size: 13px;
}

.lxp-pills { display: flex; flex-wrap: wrap; gap: 8px; }
.lxp-pill {
  border: 1px solid var(--lxp-border); background: var(--lxp-panel); color: var(--lxp-text);
  padding: 7px 12px; border-radius: 999px; font: inherit; font-size: 12.5px; font-weight: 600;
  cursor: pointer; transition: border-color .15s ease, color .15s ease, background .15s ease;
}
.lxp-pill:hover { border-color: var(--lxp-accent); color: var(--lxp-accent); }
.lxp-pill.is-active {
  border-color: transparent; color: #ffffff;
  background: linear-gradient(135deg, var(--lxp-accent), var(--lxp-accent-2));
  box-shadow: 0 8px 18px -12px var(--lxp-accent);
}

.lxp-seg { display: inline-flex; padding: 3px; gap: 2px; border: 1px solid var(--lxp-border); background: var(--lxp-panel); border-radius: 999px; }
.lxp-seg.is-block { display: flex; width: 100%; }
.lxp-seg button {
  flex: 1 1 auto; border: 0; background: transparent; color: var(--lxp-muted);
  font: inherit; font-size: 12.5px; font-weight: 600; padding: 7px 12px;
  border-radius: 999px; cursor: pointer; white-space: nowrap;
  transition: background .15s ease, color .15s ease, box-shadow .15s ease;
}
.lxp-seg button:hover { color: var(--lxp-text); }
.lxp-seg button.is-active { background: var(--lxp-bg); color: var(--lxp-text); box-shadow: 0 1px 2px rgba(15, 19, 32, 0.14); }

.lxp-seed-row { display: flex; gap: 8px; }
.lxp-seed-row .lxp-input { flex: 1 1 auto; min-width: 0; }
.lxp-icon-btn {
  flex: 0 0 auto; width: 44px; display: grid; place-items: center;
  border-radius: 11px; border: 1px solid var(--lxp-border); background: var(--lxp-panel);
  color: var(--lxp-muted); cursor: pointer;
  transition: color .15s ease, border-color .15s ease, transform .15s ease;
}
.lxp-icon-btn:hover { color: var(--lxp-accent); border-color: var(--lxp-accent); transform: rotate(-8deg); }

.lxp-details { border: 1px dashed var(--lxp-border); border-radius: 14px; padding: 10px 14px; }
.lxp-details summary {
  cursor: pointer; font-size: 12.5px; font-weight: 700; color: var(--lxp-muted);
  list-style: none; display: flex; align-items: center; justify-content: space-between; gap: 10px;
}
.lxp-details summary::-webkit-details-marker { display: none; }
.lxp-details summary::after { content: "+"; font-size: 15px; line-height: 1; }
.lxp-details[open] summary::after { content: "\\2013"; }
.lxp-details-body { display: grid; gap: 14px; padding-top: 14px; }

.lxp-switch { display: flex; align-items: center; gap: 10px; font-size: 13px; font-weight: 600; cursor: pointer; }
.lxp-switch input { width: 16px; height: 16px; accent-color: var(--lxp-accent); cursor: pointer; }

.lxp-primary {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  border: 0; border-radius: 12px; padding: 12px 16px; font: inherit;
  font-size: 13.5px; font-weight: 700; color: #ffffff;
  background: linear-gradient(135deg, var(--lxp-accent), var(--lxp-accent-2));
  box-shadow: 0 10px 22px -12px var(--lxp-accent); cursor: pointer;
  transition: transform .15s ease, box-shadow .15s ease, opacity .15s ease;
}
.lxp-primary:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 14px 26px -12px var(--lxp-accent); }
.lxp-primary:active:not(:disabled) { transform: translateY(0); }
.lxp-primary:disabled { opacity: .5; cursor: not-allowed; box-shadow: none; }

.lxp-secondary, .lxp-ghost {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  border-radius: 12px; padding: 11px 14px; font: inherit; font-size: 13px; font-weight: 600;
  cursor: pointer; transition: border-color .15s ease, color .15s ease, background .15s ease;
}
.lxp-secondary { border: 1px solid var(--lxp-border); background: var(--lxp-panel); color: var(--lxp-text); }
.lxp-secondary:hover:not(:disabled) { border-color: var(--lxp-accent); color: var(--lxp-accent); }
.lxp-ghost { border: 1px solid transparent; background: transparent; color: var(--lxp-muted); }
.lxp-ghost:hover:not(:disabled) { color: var(--lxp-danger); }
.lxp-secondary:disabled, .lxp-ghost:disabled { opacity: .45; cursor: not-allowed; }

.lxp-actions { display: flex; flex-wrap: wrap; gap: 8px; }

.lxp-stats {
  display: flex; flex-wrap: wrap; gap: 6px 14px; margin-top: 6px;
  color: var(--lxp-muted); font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums;
}

.lxp-textarea {
  width: 100%; min-height: 300px; resize: vertical; padding: 14px; border-radius: 14px;
  border: 1px solid var(--lxp-border); background: var(--lxp-panel); color: var(--lxp-text);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 13px; line-height: 1.65; tab-size: 2;
}

.lxp-message {
  margin: 0; padding: 10px 12px; border-radius: 10px; font-size: 12.5px; font-weight: 600;
  background: var(--lxp-accent-soft); color: var(--lxp-accent);
}
.lxp-message.is-error { background: var(--lxp-danger-soft); color: var(--lxp-danger); }

.lxp kbd {
  font-family: inherit; font-size: 11px; font-weight: 700; border: 1px solid var(--lxp-border);
  background: var(--lxp-panel-2); border-radius: 5px; padding: 1px 5px;
}

.lxp button:focus-visible,
.lxp input:focus-visible,
.lxp select:focus-visible,
.lxp textarea:focus-visible,
.lxp summary:focus-visible {
  outline: 2px solid var(--lxp-accent);
  outline-offset: 2px;
}
`;

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function LoremIpsumGenerator() {
  const [paragraphCount, setParagraphCount] = useState(4);
  const [wordsPerParagraph, setWordsPerParagraph] = useState(80);
  const [rhythm, setRhythm] = useState<Rhythm>("medium");
  const [vocabulary, setVocabulary] = useState<Vocabulary>("classic");
  const [seed, setSeed] = useState("");
  const [startWithLorem, setStartWithLorem] = useState(true);
  const [format, setFormat] = useState<Format>("text");
  const [preset, setPreset] = useState<PresetName | "Custom">("Balanced");

  const [paragraphs, setParagraphs] = useState<string[]>([]);
  const [lastSignature, setLastSignature] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const initialised = useRef(false);
  const copyTimer = useRef<number | null>(null);

  /* ---------------- derived data ---------------- */

  const signature = useMemo(
    () =>
      JSON.stringify({
        paragraphCount,
        wordsPerParagraph,
        rhythm,
        vocabulary,
        seed: seed.trim(),
        startWithLorem,
      }),
    [paragraphCount, wordsPerParagraph, rhythm, vocabulary, seed, startWithLorem],
  );

  const plainText = useMemo(() => paragraphs.join("\n\n"), [paragraphs]);

  const wordCount = useMemo(
    () => (plainText.trim() ? plainText.trim().split(/\s+/u).length : 0),
    [plainText],
  );

  const charCount = plainText.length;

  const sentenceCount = useMemo(
    () => (plainText.match(/[.!?](\s|$)/g) ?? []).length,
    [plainText],
  );

  const readMinutes = Math.max(1, Math.ceil(wordCount / 200));

  const formatted = useMemo(
    () => buildOutput(paragraphs, format, { seed: seed.trim(), wordCount }),
    [paragraphs, format, seed, wordCount],
  );

  const activeFormat = FORMATS.find((option) => option.id === format) ?? FORMATS[0];
  const isStale = paragraphs.length > 0 && signature !== lastSignature;

  /* ---------------- actions ---------------- */

  const generate = useCallback(() => {
    const config: SampleConfig = {
      paragraphCount,
      wordsPerParagraph,
      rhythm,
      vocabulary,
      seed: seed.trim(),
      startWithLorem,
    };

    setParagraphs(createSample(config));
    setLastSignature(JSON.stringify(config));
    setError("");
    setCopied(false);
    setMessage(
      config.seed
        ? `Generated with seed “${config.seed}” — reuse it for identical copy.`
        : "Generated with a fresh random sequence.",
    );
  }, [paragraphCount, wordsPerParagraph, rhythm, vocabulary, seed, startWithLorem]);

  const applyPreset = useCallback(
    (name: PresetName) => {
      const config = PRESETS[name];
      const next: SampleConfig = {
        paragraphCount: config.paragraphs,
        wordsPerParagraph: config.words,
        rhythm: config.rhythm,
        vocabulary,
        seed: seed.trim(),
        startWithLorem,
      };

      setParagraphCount(next.paragraphCount);
      setWordsPerParagraph(next.wordsPerParagraph);
      setRhythm(next.rhythm);
      setPreset(name);
      setParagraphs(createSample(next));
      setLastSignature(JSON.stringify(next));
      setError("");
      setCopied(false);
      setMessage(`${name} preset applied.`);
    },
    [vocabulary, seed, startWithLorem],
  );

  const copy = useCallback(async () => {
    setError("");
    setMessage("");
    try {
      await writeClipboard(formatted);
      setCopied(true);
      setMessage(`Copied ${formatted.length.toLocaleString()} characters as ${activeFormat.label}.`);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not copy to clipboard.");
    }
  }, [formatted, activeFormat.label]);

  const download = useCallback(() => {
    const name = `lorem-ipsum-${paragraphCount}p-${wordCount}w.${activeFormat.extension}`;
    downloadFile(formatted, name, activeFormat.mime);
    setError("");
    setMessage(`Downloaded ${name}.`);
  }, [formatted, activeFormat, paragraphCount, wordCount]);

  const clear = useCallback(() => {
    setParagraphs([]);
    setLastSignature("");
    setMessage("");
    setError("");
    setCopied(false);
  }, []);

  const reset = useCallback(() => {
    setParagraphCount(4);
    setWordsPerParagraph(80);
    setRhythm("medium");
    setVocabulary("classic");
    setSeed("");
    setStartWithLorem(true);
    setFormat("text");
    setPreset("Balanced");
    setParagraphs([]);
    setLastSignature("");
    setMessage("");
    setError("");
    setCopied(false);
  }, []);

  const randomiseSeed = useCallback(() => {
    setSeed(Math.random().toString(36).slice(2, 10));
    setPreset("Custom");
    setError("");
    setMessage("New seed ready — press Generate to produce a repeatable batch.");
  }, []);

  /* ---------------- effects ---------------- */

  // Generate a first sample on mount (client only, avoids hydration mismatch).
  useEffect(() => {
    if (initialised.current) return;
    initialised.current = true;
    generate();
  }, [generate]);

  // Ctrl / Cmd + Enter regenerates from anywhere on the page.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        generate();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [generate]);

  // Clear pending copy-feedback timer on unmount.
  useEffect(
    () => () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  /* ---------------- render ---------------- */

  return (
    <ToolShell title="Lorem Ipsum Generator" onReset={reset} wide>
      <style>{STYLES}</style>

      <div className="lxp">
        <div className="lxp-intro">
          <div>
            <span className="lxp-eyebrow">TEXT STUDIO · PLACEHOLDER COPY</span>
            <p className="lxp-lede">
              Production-ready filler copy with exact word targets, deterministic seeds and
              five export formats — all generated locally in your browser.
            </p>
          </div>
          <div className="lxp-tags">
            <span className="lxp-tag">100% local</span>
            <span className="lxp-tag">Repeatable seeds</span>
            <span className="lxp-tag">Ctrl / ⌘ + Enter</span>
          </div>
        </div>

        <div className="lxp-grid">
          {/* ------------------------- Settings ------------------------- */}
          <section className="lxp-card" aria-labelledby="lxp-settings-heading">
            <div className="lxp-card-head">
              <h3 id="lxp-settings-heading">Build your sample copy</h3>
              <span className="lxp-chip">{preset === "Custom" ? "Custom" : preset}</span>
            </div>

            <div className="lxp-field">
              <span className="lxp-label">Presets</span>
              <div className="lxp-pills" role="group" aria-label="Presets">
                {(Object.keys(PRESETS) as PresetName[]).map((name) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={preset === name}
                    className={`lxp-pill${preset === name ? " is-active" : ""}`}
                    onClick={() => applyPreset(name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>

            <div className="lxp-field">
              <div className="lxp-label-row">
                <label htmlFor="lxp-paragraphs">Paragraphs</label>
                <input
                  className="lxp-number"
                  type="number"
                  min={1}
                  max={20}
                  value={paragraphCount}
                  aria-label="Paragraph count"
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (!Number.isFinite(value)) return;
                    setPreset("Custom");
                    setParagraphCount(Math.min(20, Math.max(1, Math.round(value))));
                  }}
                />
              </div>
              <input
                id="lxp-paragraphs"
                className="lxp-range"
                type="range"
                min={1}
                max={20}
                step={1}
                value={paragraphCount}
                onChange={(event) => {
                  setPreset("Custom");
                  setParagraphCount(Number(event.target.value));
                }}
              />
            </div>

            <div className="lxp-field">
              <div className="lxp-label-row">
                <label htmlFor="lxp-words">Words per paragraph</label>
                <input
                  className="lxp-number"
                  type="number"
                  min={5}
                  max={300}
                  value={wordsPerParagraph}
                  aria-label="Words per paragraph"
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (!Number.isFinite(value)) return;
                    setPreset("Custom");
                    setWordsPerParagraph(Math.min(300, Math.max(5, Math.round(value))));
                  }}
                />
              </div>
              <input
                id="lxp-words"
                className="lxp-range"
                type="range"
                min={5}
                max={300}
                step={1}
                value={wordsPerParagraph}
                onChange={(event) => {
                  setPreset("Custom");
                  setWordsPerParagraph(Number(event.target.value));
                }}
              />
              <p className="lxp-hint">
                Total output: {(paragraphCount * wordsPerParagraph).toLocaleString()} words across{" "}
                {paragraphCount} paragraph{paragraphCount === 1 ? "" : "s"}.
              </p>
            </div>

            <div className="lxp-field">
              <label className="lxp-label" htmlFor="lxp-seed">
                Repeatable seed <span className="lxp-muted">(optional)</span>
              </label>
              <div className="lxp-seed-row">
                <input
                  id="lxp-seed"
                  className="lxp-input"
                  maxLength={64}
                  value={seed}
                  placeholder="e.g. homepage-v2"
                  onChange={(event) => {
                    setSeed(event.target.value);
                    setPreset("Custom");
                  }}
                />
                <button
                  type="button"
                  className="lxp-icon-btn"
                  onClick={randomiseSeed}
                  title="Generate a random seed"
                  aria-label="Generate a random seed"
                >
                  <svg
                    viewBox="0 0 24 24"
                    width="17"
                    height="17"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
                    <circle cx="8.5" cy="8.5" r="1.3" fill="currentColor" stroke="none" />
                    <circle cx="15.5" cy="8.5" r="1.3" fill="currentColor" stroke="none" />
                    <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
                    <circle cx="8.5" cy="15.5" r="1.3" fill="currentColor" stroke="none" />
                    <circle cx="15.5" cy="15.5" r="1.3" fill="currentColor" stroke="none" />
                  </svg>
                </button>
              </div>
              <p className="lxp-hint">Same seed + same settings always produce identical copy.</p>
            </div>

            <details className="lxp-details">
              <summary>Advanced options</summary>
              <div className="lxp-details-body">
                <div className="lxp-field">
                  <span className="lxp-label">Sentence rhythm</span>
                  <div className="lxp-seg" role="group" aria-label="Sentence rhythm">
                    {RHYTHMS.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        aria-pressed={rhythm === option.id}
                        className={rhythm === option.id ? "is-active" : ""}
                        onClick={() => {
                          setRhythm(option.id);
                          setPreset("Custom");
                        }}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="lxp-field">
                  <span className="lxp-label">Vocabulary</span>
                  <select
                    className="lxp-select"
                    value={vocabulary}
                    onChange={(event) => {
                      setVocabulary(event.target.value as Vocabulary);
                      setPreset("Custom");
                    }}
                  >
                    <option value="classic">Classic Latin</option>
                    <option value="extended">Extended Latin</option>
                  </select>
                </label>
              </div>
            </details>

            <label className="lxp-switch">
              <input
                type="checkbox"
                checked={startWithLorem}
                onChange={(event) => {
                  setStartWithLorem(event.target.checked);
                  setPreset("Custom");
                }}
              />
              <span>Start with “Lorem ipsum”</span>
            </label>

            <button type="button" className="lxp-primary" onClick={generate}>
              <svg
                viewBox="0 0 24 24"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 3.5 13.6 8l4.5 1.6L13.6 11 12 15.5 10.4 11 5.9 9.6 10.4 8Z" />
                <path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8Z" />
              </svg>
              Generate placeholder text
            </button>
            <p className="lxp-hint lxp-kbd-hint">
              Tip: press <kbd>Ctrl</kbd> / <kbd>⌘</kbd> + <kbd>Enter</kbd> to regenerate instantly.
            </p>
          </section>

          {/* -------------------------- Output -------------------------- */}
          <section className="lxp-card" aria-labelledby="lxp-output-heading">
            <div className="lxp-card-head">
              <div>
                <h3 id="lxp-output-heading">Generated copy</h3>
                <div className="lxp-stats">
                  <span>{wordCount.toLocaleString()} words</span>
                  <span>{charCount.toLocaleString()} characters</span>
                  <span>
                    {paragraphs.length} paragraph{paragraphs.length === 1 ? "" : "s"}
                  </span>
                  <span>
                    {sentenceCount} sentence{sentenceCount === 1 ? "" : "s"}
                  </span>
                  <span>~{readMinutes} min read</span>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {isStale && <span className="lxp-chip is-warn">Settings changed</span>}
                <span className="lxp-chip">{activeFormat.extension.toUpperCase()}</span>
              </div>
            </div>

            <div className="lxp-seg is-block" role="group" aria-label="Output format">
              {FORMATS.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={format === option.id}
                  className={format === option.id ? "is-active" : ""}
                  onClick={() => setFormat(option.id)}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <textarea
              className="lxp-textarea"
              rows={16}
              readOnly
              spellCheck={false}
              value={formatted}
              placeholder="Choose your settings and generate a sample."
              aria-label="Generated placeholder text"
            />

            <div className="lxp-actions">
              <button type="button" className="lxp-primary" disabled={!formatted} onClick={() => void copy()}>
                {copied ? (
                  <svg
                    viewBox="0 0 24 24"
                    width="15"
                    height="15"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m5 12.5 4.5 4.5L19 7.5" />
                  </svg>
                ) : (
                  <svg
                    viewBox="0 0 24 24"
                    width="15"
                    height="15"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="9" y="9" width="11" height="11" rx="2.5" />
                    <path d="M5 15V6a2 2 0 0 1 2-2h9" />
                  </svg>
                )}
                {copied ? "Copied" : "Copy result"}
              </button>

              <button
                type="button"
                className="lxp-secondary"
                disabled={!formatted}
                onClick={download}
              >
                <svg
                  viewBox="0 0 24 24"
                  width="15"
                  height="15"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 4v10" />
                  <path d="m7 11 5 5 5-5" />
                  <path d="M5 19h14" />
                </svg>
                Download {activeFormat.label}
              </button>

              <button type="button" className="lxp-ghost" disabled={!formatted} onClick={clear}>
                Clear
              </button>
            </div>

            {(message || error) && (
              <p
                className={`lxp-message${error ? " is-error" : ""}`}
                role={error ? "alert" : "status"}
                aria-live={error ? "assertive" : "polite"}
              >
                {error || message}
              </p>
            )}
          </section>
        </div>
      </div>
    </ToolShell>
  );
}