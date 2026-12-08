"use client";

import { useEffect, useMemo, useRef, useState, type SVGProps } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ *
 *  Types
 * ------------------------------------------------------------------ */

type Format = "text" | "markdown" | "json" | "csv";

type QuotePart = { openers: string[]; middles: string[]; endings: string[] };

type Candidate = { text: string; theme: string };

type Quote = Candidate & { id: string };

type QuoteLike = { id: string; text: string; theme: string };

type Favorite = { text: string; theme: string };

type HistoryEntry = { seed: string; theme: string; at: number };

type Toast = { id: number; kind: "ok" | "error"; text: string };

type IconName =
  | "copy"
  | "check"
  | "heart"
  | "heartFilled"
  | "shuffle"
  | "trash"
  | "search"
  | "dice"
  | "x"
  | "sparkles"
  | "download"
  | "sun"
  | "moon"
  | "refresh";

/* ------------------------------------------------------------------ *
 *  Quote data
 * ------------------------------------------------------------------ */

const MIXED = "Mixed";

const QUOTE_SETS: Record<string, QuotePart> = {
  Motivation: {
    openers: [
      "A small step taken today",
      "A curious mind",
      "The work you do with care",
      "A patient beginning",
      "A kind word offered freely",
      "A new idea",
      "The quiet choice to keep going",
      "A moment of attention",
    ],
    middles: [
      "can make room for",
      "often reveals",
      "is one way to find",
      "turns uncertainty into",
      "helps us notice",
      "gives shape to",
      "can lead us toward",
      "makes a little more space for",
    ],
    endings: [
      "something better.",
      "a path worth following.",
      "the next useful answer.",
      "a gentler kind of progress.",
      "possibility in ordinary places.",
      "the confidence to continue.",
      "a brighter shared moment.",
      "work you can be proud of.",
    ],
  },
  Creativity: {
    openers: [
      "An unfinished sketch",
      "A playful experiment",
      "A question asked from a new angle",
      "A color outside the usual palette",
      "Ten minutes of aimless play",
      "A constraint accepted on purpose",
      "A wild first draft",
      "The blank page before anything is decided",
    ],
    middles: [
      "can uncover",
      "invites us to imagine",
      "gives a fresh shape to",
      "keeps open",
      "quietly improves",
      "often becomes",
      "makes it easier to reach",
      "points toward",
    ],
    endings: [
      "a surprising direction.",
      "a possibility not yet named.",
      "a more interesting next step.",
      "the joy of making.",
      "an idea worth keeping.",
      "a braver version of the plan.",
      "the detail that makes it sing.",
      "a better question to chase.",
    ],
  },
  Kindness: {
    openers: [
      "A little patience",
      "A thoughtful message",
      "Listening without rushing",
      "A generous gesture",
      "An honest apology",
      "A name remembered",
      "A seat saved for someone new",
      "A quiet favour, unannounced",
    ],
    middles: [
      "can soften",
      "helps build",
      "makes room for",
      "reminds us of",
      "turns an ordinary day into",
      "gives weight to",
      "carries more than",
      "steadies",
    ],
    endings: [
      "a difficult day.",
      "trust that lasts.",
      "the good we share.",
      "a more welcoming world.",
      "a moment someone remembers.",
      "the courage to ask again.",
      "kindness we did not plan.",
      "the people in front of us.",
    ],
  },
  Wisdom: {
    openers: [
      "Good questions",
      "Time spent reflecting",
      "A mistake understood",
      "A fact checked carefully",
      "An opinion held loosely",
      "The pause before a reply",
      "Advice you actually tested",
      "A long walk with no phone",
    ],
    middles: [
      "can clarify",
      "teaches us to value",
      "helps us find",
      "often brings",
      "gives us",
      "points us toward",
      "is the beginning of",
      "leads to",
    ],
    endings: [
      "what matters most.",
      "the useful lesson.",
      "a calmer perspective.",
      "a better first question.",
      "a wiser next step.",
      "the patience to listen.",
      "a more honest answer.",
      "the long view.",
    ],
  },
  Focus: {
    openers: [
      "One tab, closed",
      "A single clear priority",
      "Twenty quiet minutes",
      "A phone left in the other room",
      "A list cut down to three",
      "The first hard thing, done first",
      "A door that stays shut",
      "A timer set with intent",
    ],
    middles: [
      "can protect",
      "makes space for",
      "turns a scattered morning into",
      "is how we earn",
      "quietly buys back",
      "gives us",
      "keeps hold of",
      "pays for",
    ],
    endings: [
      "the work that matters.",
      "an hour of real progress.",
      "a calmer kind of momentum.",
      "the attention we usually lose.",
      "a finished first draft.",
      "the result you wanted.",
      "a clearer next move.",
      "the energy you spend twice.",
    ],
  },
  Resilience: {
    openers: [
      "A hard week survived",
      "The second attempt",
      "A plan that had to change",
      "A setback taken seriously",
      "An honest look at what broke",
      "A slower pace that holds",
      "Asking for help early",
      "One more ordinary try",
    ],
    middles: [
      "can rebuild",
      "teaches us to trust",
      "makes room for",
      "is the start of",
      "often leads to",
      "gives us back",
      "reminds us to choose",
      "quietly restores",
    ],
    endings: [
      "a steadier next step.",
      "patience we did not know we had.",
      "the courage to begin again.",
      "a more honest kind of strength.",
      "the ground under our feet.",
      "a way through.",
      "a reason to continue.",
      "a gentler kind of progress.",
    ],
  },
  Growth: {
    openers: [
      "A skill practised badly",
      "Feedback taken without flinching",
      "A boring habit kept",
      "A question you keep returning to",
      "A small stretch outside the routine",
      "A lesson from a failed attempt",
      "A mentor's sharpest sentence",
      "A year of showing up",
    ],
    middles: [
      "can compound into",
      "slowly turns into",
      "points toward",
      "is how we build",
      "often becomes",
      "quietly raises",
      "makes possible",
      "adds up to",
    ],
    endings: [
      "a craft you can trust.",
      "a better question.",
      "the confidence to try again.",
      "a more useful habit.",
      "progress you can measure.",
      "the standard you keep.",
      "a wider horizon.",
      "work that lasts.",
    ],
  },
  Leadership: {
    openers: [
      "A clear yes or no",
      "Credit given in public",
      "A decision made with the team",
      "A standard kept when it was inconvenient",
      "A question asked before the answer",
      "The hard conversation, had early",
      "A promise kept quietly",
      "Space for someone else to lead",
    ],
    middles: [
      "can build",
      "makes room for",
      "earns",
      "sets up",
      "protects",
      "teaches",
      "grows into",
      "makes possible",
    ],
    endings: [
      "trust that lasts.",
      "a braver kind of honesty.",
      "a clearer path forward.",
      "the culture you want.",
      "better decisions, faster.",
      "the courage to disagree.",
      "a team that speaks up.",
      "respect that is real.",
    ],
  },
  Calm: {
    openers: [
      "One slow breath",
      "A walk without headphones",
      "A screen set down",
      "A morning with nothing scheduled",
      "A long exhale",
      "An unfinished thing left unfinished",
      "A cup of tea, actually tasted",
      "Five minutes of nothing",
    ],
    middles: [
      "can bring",
      "makes space for",
      "gives back",
      "turns a loud day into",
      "restores",
      "is a way to find",
      "quietly settles",
      "brings us to",
    ],
    endings: [
      "a steadier heartbeat.",
      "the calm you were missing.",
      "a clearer head.",
      "a gentler afternoon.",
      "the present moment.",
      "a softer edge to the day.",
      "patience you can feel.",
      "a little more room to think.",
    ],
  },
  Gratitude: {
    openers: [
      "A thank-you sent late",
      "Noticing what already works",
      "A meal someone else cooked",
      "A door held open",
      "A friend who checks in",
      "A body that carried you here",
      "An ordinary Tuesday",
      "A second chance, quietly given",
    ],
    middles: [
      "reminds us to name",
      "makes more of",
      "is a way to honour",
      "keeps us close to",
      "adds weight to",
      "multiplies",
      "protects",
      "quietly reframes",
    ],
    endings: [
      "the good already here.",
      "the people who stayed.",
      "a better mood.",
      "the ordinary luck of being alive.",
      "what we usually rush past.",
      "a kinder week.",
      "the small things that hold us.",
      "a moment worth keeping.",
    ],
  },
};

const THEME_KEYS = Object.keys(QUOTE_SETS);

const THEME_META: Record<string, string> = {
  Motivation: "Forward motion, small steps, quiet persistence.",
  Creativity: "Play, drafts and sideways thinking.",
  Kindness: "Patience, generosity and the everyday gesture.",
  Wisdom: "Reflection, evidence and the long view.",
  Focus: "Attention, boundaries and one clear priority.",
  Resilience: "Setbacks, second attempts and steady ground.",
  Growth: "Practice, feedback and compounding progress.",
  Leadership: "Trust, standards and making space.",
  Calm: "Breath, pause and a quieter afternoon.",
  Gratitude: "Noticing, naming and keeping close.",
  [MIXED]: "Every theme, shuffled together into one batch.",
};

const FORMAT_LABEL: Record<Format, string> = {
  text: "plain text",
  markdown: "Markdown",
  json: "JSON",
  csv: "CSV",
};

const STORAGE = {
  favorites: "toolsab.quote.favorites.v1",
  history: "toolsab.quote.history.v1",
  theme: "toolsab.quote.dark.v1",
};

/* ------------------------------------------------------------------ *
 *  Helpers
 * ------------------------------------------------------------------ */

let idSeq = 0;
function makeId(): string {
  idSeq += 1;
  return `q${Date.now().toString(36)}${idSeq.toString(36)}`;
}

/** FNV-1a — turns a seed string into a 32-bit integer. */
function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** mulberry32 — small, fast, deterministic PRNG. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(input: readonly T[], random: () => number): T[] {
  const items = input.slice();
  for (let index = items.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    const temp = items[index];
    items[index] = items[swap];
    items[swap] = temp;
  }
  return items;
}

function parseAvoid(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((word) => word.trim().toLowerCase())
    .filter(Boolean);
}

function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function buildCandidates(theme: string, avoid: string[]): Candidate[] {
  const keys = theme === MIXED ? THEME_KEYS : [theme];
  const seen = new Set<string>();
  const result: Candidate[] = [];

  for (const key of keys) {
    const set = QUOTE_SETS[key];
    if (!set) continue;

    for (const opener of set.openers) {
      for (const middle of set.middles) {
        for (const ending of set.endings) {
          const text = `${opener} ${middle} ${ending}`.replace(/\s+/g, " ").trim();
          const fingerprint = text.toLowerCase();

          if (seen.has(fingerprint)) continue;
          if (/\b(\w+)\s+\1\b/i.test(text)) continue;
          if (avoid.length && avoid.some((word) => fingerprint.includes(word))) continue;

          seen.add(fingerprint);
          result.push({ text, theme: key });
        }
      }
    }
  }

  return result;
}

function serialize(
  format: Format,
  list: QuoteLike[],
  meta: { theme: string; seed: string; attribution: boolean },
): string {
  const credit = meta.attribution ? "ToolsAB Original" : "";
  const themeLabel = meta.theme === MIXED ? "Mixed themes" : meta.theme;

  if (format === "json") {
    return JSON.stringify(
      {
        generator: "Random Quote Generator",
        source: "ToolsAB",
        theme: themeLabel,
        seed: meta.seed || null,
        attribution: credit || null,
        exportedAt: new Date().toISOString(),
        count: list.length,
        quotes: list.map((item, index) => ({
          index: index + 1,
          text: item.text,
          theme: item.theme,
          credit: credit || null,
        })),
      },
      null,
      2,
    );
  }

  if (format === "csv") {
    const cell = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const rows = [
      ["Index", "Quote", "Theme", "Credit"].join(","),
      ...list.map((item, index) =>
        [index + 1, cell(item.text), cell(item.theme), cell(credit)].join(","),
      ),
    ];
    return rows.join("\r\n");
  }

  if (format === "markdown") {
    const head = `# Quote ideas — ${themeLabel}${
      meta.seed ? ` (seed: \`${meta.seed}\`)` : ""
    }\n`;
    const body = list
      .map(
        (item, index) =>
          `${index + 1}. “${item.text}”${credit ? " — *ToolsAB Original*" : ""}`,
      )
      .join("\n");
    return `${head}\n${body}\n`;
  }

  return list
    .map((item, index) => {
      const line = `${index + 1}. “${item.text}”`;
      return credit ? `${line}\n   — ${credit}` : line;
    })
    .join("\n\n");
}

function fileName(format: Format, theme: string): string {
  const ext = format === "text" ? "txt" : format === "markdown" ? "md" : format;
  const slug = theme.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const stamp = new Date().toISOString().slice(0, 10);
  return `quote-ideas-${slug}-${stamp}.${ext}`;
}

function mimeType(format: Format): string {
  switch (format) {
    case "json":
      return "application/json;charset=utf-8";
    case "csv":
      return "text/csv;charset=utf-8";
    case "markdown":
      return "text/markdown;charset=utf-8";
    default:
      return "text/plain;charset=utf-8";
  }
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

async function writeClipboard(text: string): Promise<void> {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
    /* fall through to the legacy path */
  }

  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "-1000px";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();

  if (!ok) {
    throw new Error("Your browser blocked clipboard access. Select the text and copy it manually.");
  }
}

function loadJSON<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function saveJSON(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage may be full or disabled */
  }
}

/* ------------------------------------------------------------------ *
 *  Icons
 * ------------------------------------------------------------------ */

function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  // Fixed: Explicitly typed as SVGProps to resolve the 'focusable' TypeScript error.
  const base: SVGProps<SVGSVGElement> = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    "aria-hidden": true,
    focusable: "false",
  };

  switch (name) {
    case "copy":
      return (
        <svg {...base}>
          <rect x="9" y="9" width="12" height="12" rx="2.5" />
          <path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1" />
        </svg>
      );
    case "check":
      return (
        <svg {...base}>
          <path d="m4 12.5 5 5L20 6.5" />
        </svg>
      );
    case "heart":
      return (
        <svg {...base}>
          <path d="M12 20s-7-4.4-7-9a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 4.6-7 9-7 9Z" />
        </svg>
      );
    case "heartFilled":
      return (
        <svg {...base} fill="currentColor" stroke="none">
          <path d="M12 20s-7-4.4-7-9a4 4 0 0 1 7-2.6A4 4 0 0 1 19 11c0 4.6-7 9-7 9Z" />
        </svg>
      );
    case "shuffle":
      return (
        <svg {...base}>
          <path d="M16 3h5v5" />
          <path d="M4 20 21 3" />
          <path d="M21 16v5h-5" />
          <path d="m15 15 6 6" />
          <path d="m4 4 5 5" />
        </svg>
      );
    case "trash":
      return (
        <svg {...base}>
          <path d="M3 6h18" />
          <path d="M8 6V4h8v2" />
          <path d="m6 6 1 14h10l1-14" />
        </svg>
      );
    case "search":
      return (
        <svg {...base}>
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.6-3.6" />
        </svg>
      );
    case "dice":
      return (
        <svg {...base}>
          <rect x="3" y="3" width="18" height="18" rx="4" />
          <circle cx="8.5" cy="8.5" r="1.15" fill="currentColor" stroke="none" />
          <circle cx="15.5" cy="8.5" r="1.15" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.15" fill="currentColor" stroke="none" />
          <circle cx="8.5" cy="15.5" r="1.15" fill="currentColor" stroke="none" />
          <circle cx="15.5" cy="15.5" r="1.15" fill="currentColor" stroke="none" />
        </svg>
      );
    case "x":
      return (
        <svg {...base}>
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      );
    case "sparkles":
      return (
        <svg {...base}>
          <path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z" />
          <path d="M18.5 16.5 19.4 19l2.5.9-2.5.9-.9 2.5" transform="translate(0,-2.2)" />
        </svg>
      );
    case "download":
      return (
        <svg {...base}>
          <path d="M12 3v12" />
          <path d="m7 11 5 5 5-5" />
          <path d="M4 21h16" />
        </svg>
      );
    case "sun":
      return (
        <svg {...base}>
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
        </svg>
      );
    case "moon":
      return (
        <svg {...base}>
          <path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
        </svg>
      );
    case "refresh":
      return (
        <svg {...base}>
          <path d="M21 12a9 9 0 1 1-2.6-6.4" />
          <path d="M21 3v6h-6" />
        </svg>
      );
    default:
      return null;
  }
}

/* ------------------------------------------------------------------ *
 *  Component
 * ------------------------------------------------------------------ */

export default function RandomQuoteGenerator() {
  const [theme, setTheme] = useState<string>("Motivation");
  const [count, setCount] = useState(6);
  const [seed, setSeed] = useState("");
  const [avoid, setAvoid] = useState("");
  const [format, setFormat] = useState<Format>("text");
  const [attribution, setAttribution] = useState(true);

  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const [tab, setTab] = useState<"batch" | "favorites">("batch");
  const [query, setQuery] = useState("");
  const [dark, setDark] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [toast, setToast] = useState<Toast | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const poolRef = useRef<Candidate[]>([]);
  const toastTimer = useRef<number | null>(null);
  const copyTimer = useRef<number | null>(null);
  const generateRef = useRef<() => void>(() => {});

  /* ---------------- persistence ---------------- */

  useEffect(() => {
    setFavorites(loadJSON<Favorite[]>(STORAGE.favorites, []));
    setHistory(loadJSON<HistoryEntry[]>(STORAGE.history, []));
    setDark(loadJSON<boolean>(STORAGE.theme, false));
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) saveJSON(STORAGE.favorites, favorites);
  }, [favorites, hydrated]);

  useEffect(() => {
    if (hydrated) saveJSON(STORAGE.history, history);
  }, [history, hydrated]);

  useEffect(() => {
    if (hydrated) saveJSON(STORAGE.theme, dark);
  }, [dark, hydrated]);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    },
    [],
  );

  /* ---------------- notifications ---------------- */

  function notify(kind: Toast["kind"], text: string) {
    setToast({ id: Date.now(), kind, text });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3400);
  }

  /* ---------------- generation ---------------- */

  const possibleCombinations = useMemo(() => {
    const keys = theme === MIXED ? THEME_KEYS : [theme];
    return keys.reduce((total, key) => {
      const set = QUOTE_SETS[key];
      if (!set) return total;
      return total + set.openers.length * set.middles.length * set.endings.length;
    }, 0);
  }, [theme]);

  function generate() {
    const avoidWords = parseAvoid(avoid);
    const candidates = buildCandidates(theme, avoidWords);

    if (candidates.length === 0) {
      notify("error", "No lines match that filter. Remove an avoided word or switch themes.");
      return;
    }

    const trimmedSeed = seed.trim();
    const random = trimmedSeed
      ? mulberry32(hashSeed(`${trimmedSeed}::${theme}::${avoidWords.join(",")}`))
      : Math.random;

    const shuffled = shuffle(candidates, random);
    const take = Math.min(count, shuffled.length);
    const picked = shuffled.slice(0, take);

    poolRef.current = shuffled.slice(take);
    setQuotes(picked.map((item) => ({ ...item, id: makeId() })));
    setTab("batch");

    if (trimmedSeed) {
      setHistory((previous) =>
        [
          { seed: trimmedSeed, theme, at: Date.now() },
          ...previous.filter((entry) => entry.seed !== trimmedSeed || entry.theme !== theme),
        ].slice(0, 8),
      );
    }

    notify(
      "ok",
      `${picked.length} original line${picked.length === 1 ? "" : "s"} generated${
        trimmedSeed ? " — repeatable with this seed" : ""
      }.`,
    );
  }

  generateRef.current = generate;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        generateRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function replaceQuote(id: string) {
    const used = new Set(quotes.map((quote) => quote.text));
    let next = poolRef.current.find((candidate) => !used.has(candidate.text));

    if (!next) {
      const avoidWords = parseAvoid(avoid);
      const candidates = buildCandidates(theme, avoidWords).filter(
        (candidate) => !used.has(candidate.text),
      );

      if (candidates.length === 0) {
        notify("error", "No unused lines left in this theme. Generate a fresh batch.");
        return;
      }

      const trimmedSeed = seed.trim();
      const random = trimmedSeed
        ? mulberry32(hashSeed(`${trimmedSeed}::refill::${Date.now()}`))
        : Math.random;
      const reshuffled = shuffle(candidates, random);
      next = reshuffled[0];
      poolRef.current = reshuffled.slice(1);
    } else {
      poolRef.current = poolRef.current.filter((candidate) => candidate.text !== next!.text);
    }

    const replacement = next;
    setQuotes((previous) =>
      previous.map((quote) => (quote.id === id ? { ...quote, text: replacement.text } : quote)),
    );
  }

  function removeQuote(id: string) {
    setQuotes((previous) => previous.filter((quote) => quote.id !== id));
  }

  function toggleFavorite(item: QuoteLike) {
    setFavorites((previous) => {
      const exists = previous.some((favorite) => favorite.text === item.text);
      if (exists) {
        return previous.filter((favorite) => favorite.text !== item.text);
      }
      return [{ text: item.text, theme: item.theme }, ...previous];
    });
  }

  function randomSeed() {
    const words = [
      "monday",
      "journal",
      "morning",
      "studio",
      "ember",
      "harbor",
      "paper",
      "signal",
      "copper",
      "lantern",
    ];
    const pick = () => words[Math.floor(Math.random() * words.length)];
    setSeed(`${pick()}-${pick()}-${Math.floor(1000 + Math.random() * 9000)}`);
  }

  /* ---------------- export ---------------- */

  const batchList: QuoteLike[] = useMemo(
    () => quotes.map((quote) => ({ id: quote.id, text: quote.text, theme: quote.theme })),
    [quotes],
  );

  const favoriteList: QuoteLike[] = useMemo(
    () =>
      favorites.map((favorite) => ({
        id: `fav-${favorite.text}`,
        text: favorite.text,
        theme: favorite.theme,
      })),
    [favorites],
  );

  const sourceList = tab === "favorites" ? favoriteList : batchList;

  const visibleList = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return sourceList;
    return sourceList.filter((item) => item.text.toLowerCase().includes(needle));
  }, [sourceList, query]);

  const meta = { theme, seed: seed.trim(), attribution };

  async function copyAll() {
    if (!visibleList.length) return;
    try {
      await writeClipboard(serialize(format, visibleList, meta));
      notify(
        "ok",
        `Copied ${visibleList.length} line${visibleList.length === 1 ? "" : "s"} as ${FORMAT_LABEL[format]}.`,
      );
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Could not copy to clipboard.");
    }
  }

  function downloadAll() {
    if (!visibleList.length) return;
    downloadFile(serialize(format, visibleList, meta), fileName(format, theme), mimeType(format));
    notify("ok", `Downloaded ${visibleList.length} line${visibleList.length === 1 ? "" : "s"}.`);
  }

  async function copyOne(item: QuoteLike) {
    const payload = attribution
      ? `“${item.text}”\n— ToolsAB Original`
      : `“${item.text}”`;
    try {
      await writeClipboard(payload);
      setCopiedId(item.id);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopiedId(null), 1600);
      notify("ok", "Line copied to clipboard.");
    } catch (error) {
      notify("error", error instanceof Error ? error.message : "Could not copy to clipboard.");
    }
  }

  /* ---------------- reset ---------------- */

  function reset() {
    setTheme("Motivation");
    setCount(6);
    setSeed("");
    setAvoid("");
    setFormat("text");
    setAttribution(true);
    setQuotes([]);
    setQuery("");
    setTab("batch");
    poolRef.current = [];
    setToast(null);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
  }

  /* ---------------- render ---------------- */

  return (
    <ToolShell title="Random Quote Generator" onReset={reset} wide>
      <style>{STYLES}</style>

      <div className="rqg" data-theme={dark ? "dark" : "light"}>
        {/* Hero ------------------------------------------------------ */}
        <header className="rqg-hero">
          <div className="rqg-hero-main">
            <span className="rqg-eyebrow">Text studio · original lines</span>
            <p className="rqg-sub">
              Compose theme-based, quote-style lines with a repeatable seed, curate the ones you
              love, and export in four formats. Everything runs in your browser — nothing is
              uploaded.
            </p>
            <div className="rqg-badges">
              <span className="rqg-badge">
                <Icon name="check" size={13} /> No account
              </span>
              <span className="rqg-badge">
                <Icon name="check" size={13} /> No upload
              </span>
              <span className="rqg-badge">
                <Icon name="refresh" size={13} /> Seeded &amp; repeatable
              </span>
            </div>
          </div>
          <button
            type="button"
            className="rqg-icon-btn"
            onClick={() => setDark((value) => !value)}
            aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
            title={dark ? "Light mode" : "Dark mode"}
          >
            <Icon name={dark ? "sun" : "moon"} size={18} />
          </button>
        </header>

        <div className="rqg-grid">
          {/* Controls ------------------------------------------------ */}
          <aside className="rqg-panel" aria-label="Quote generation settings">
            <div className="rqg-panel-head">
              <h3 className="rqg-panel-title">Set the tone</h3>
              <p className="rqg-hint">{THEME_META[theme]}</p>
            </div>

            <label className="rqg-field">
              <span className="rqg-label">Theme</span>
              <select
                className="rqg-select"
                value={theme}
                onChange={(event) => {
                  setTheme(event.target.value);
                  setQuotes([]);
                  poolRef.current = [];
                }}
              >
                <option value={MIXED}>Mixed — all themes</option>
                {THEME_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
              </select>
              <span className="rqg-hint">
                {possibleCombinations.toLocaleString()} possible combinations in this selection.
              </span>
            </label>

            <label className="rqg-field">
              <span className="rqg-label">
                Lines in this batch <b className="rqg-value">{count}</b>
              </span>
              <input
                className="rqg-range"
                type="range"
                min={1}
                max={50}
                value={count}
                onChange={(event) => setCount(Number(event.target.value))}
                aria-label="Number of lines in the batch"
              />
              <span className="rqg-scale">
                <span>1</span>
                <span>50</span>
              </span>
            </label>

            <div className="rqg-field">
              <span className="rqg-label">
                Repeatable seed <em className="rqg-optional">optional</em>
              </span>
              <div className="rqg-inline">
                <input
                  className="rqg-input"
                  value={seed}
                  maxLength={64}
                  placeholder="e.g. monday-journal"
                  onChange={(event) => setSeed(event.target.value)}
                />
                <button
                  type="button"
                  className="rqg-icon-btn"
                  onClick={randomSeed}
                  title="Suggest a seed"
                  aria-label="Suggest a random seed"
                >
                  <Icon name="dice" size={17} />
                </button>
                {seed && (
                  <button
                    type="button"
                    className="rqg-icon-btn"
                    onClick={() => setSeed("")}
                    title="Clear seed"
                    aria-label="Clear seed"
                  >
                    <Icon name="x" size={17} />
                  </button>
                )}
              </div>
              <span className="rqg-hint">
                {seed.trim()
                  ? "Same seed + same theme always rebuilds this exact batch."
                  : "Leave empty for a fresh random batch every time."}
              </span>
            </div>

            <label className="rqg-field">
              <span className="rqg-label">
                Avoid words <em className="rqg-optional">optional</em>
              </span>
              <input
                className="rqg-input"
                value={avoid}
                placeholder="comma, separated, words"
                onChange={(event) => setAvoid(event.target.value)}
              />
              <span className="rqg-hint">Any line containing these words is filtered out.</span>
            </label>

            <label className="rqg-field">
              <span className="rqg-label">Export format</span>
              <select
                className="rqg-select"
                value={format}
                onChange={(event) => setFormat(event.target.value as Format)}
              >
                <option value="text">Plain text (.txt)</option>
                <option value="markdown">Markdown (.md)</option>
                <option value="json">JSON (.json)</option>
                <option value="csv">CSV (.csv)</option>
              </select>
            </label>

            <label className="rqg-switch">
              <input
                type="checkbox"
                checked={attribution}
                onChange={(event) => setAttribution(event.target.checked)}
              />
              <span className="rqg-switch-track" aria-hidden="true" />
              <span className="rqg-switch-text">Include “— ToolsAB Original” credit</span>
            </label>

            <button type="button" className="rqg-generate" onClick={generate}>
              <Icon name="sparkles" size={17} />
              Generate quote ideas
              <kbd className="rqg-kbd">⌘↵</kbd>
            </button>

            <p className="rqg-disclaimer">
              These are original generated combinations, not quotations attributed to real people.
              Duplicate lines are removed automatically.
            </p>

            {history.length > 0 && (
              <div className="rqg-history">
                <span className="rqg-label">Recent seeds</span>
                <div className="rqg-chips">
                  {history.map((entry) => (
                    <button
                      key={`${entry.seed}-${entry.at}`}
                      type="button"
                      className="rqg-chip"
                      title={`${entry.theme} · reuse this seed`}
                      onClick={() => {
                        setSeed(entry.seed);
                        setTheme(entry.theme);
                        notify("ok", "Seed loaded — press Generate to rebuild that batch.");
                      }}
                    >
                      {entry.seed}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </aside>

          {/* Results ------------------------------------------------- */}
          <section className="rqg-main" aria-label="Generated quote ideas">
            <div className="rqg-toolbar">
              <div className="rqg-tabs" role="tablist" aria-label="Result view">
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "batch"}
                  className={tab === "batch" ? "is-on" : ""}
                  onClick={() => setTab("batch")}
                >
                  Batch <span>{quotes.length}</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab === "favorites"}
                  className={tab === "favorites" ? "is-on" : ""}
                  onClick={() => setTab("favorites")}
                >
                  Favorites <span>{favorites.length}</span>
                </button>
              </div>

              <div className="rqg-tools">
                <div className="rqg-search">
                  <Icon name="search" size={15} />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Filter results…"
                    aria-label="Filter results"
                  />
                  {query && (
                    <button
                      type="button"
                      className="rqg-search-clear"
                      onClick={() => setQuery("")}
                      aria-label="Clear filter"
                    >
                      <Icon name="x" size={13} />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  className="rqg-btn"
                  onClick={() => void copyAll()}
                  disabled={!visibleList.length}
                >
                  <Icon name="copy" size={15} /> Copy
                </button>
                <button
                  type="button"
                  className="rqg-btn rqg-btn-primary"
                  onClick={downloadAll}
                  disabled={!visibleList.length}
                >
                  <Icon name="download" size={15} /> Download
                </button>
              </div>
            </div>

            <div className="rqg-meta-row">
              <span className="rqg-meta" aria-live="polite">
                {visibleList.length} line{visibleList.length === 1 ? "" : "s"}
                {query.trim() ? " matching your filter" : ""} · {THEME_META[theme]}
              </span>
              {tab === "batch" && quotes.length > 0 && (
                <button
                  type="button"
                  className="rqg-link"
                  onClick={() => {
                    setQuotes([]);
                    poolRef.current = [];
                  }}
                >
                  Clear batch
                </button>
              )}
              {tab === "favorites" && favorites.length > 0 && (
                <button type="button" className="rqg-link" onClick={() => setFavorites([])}>
                  Clear favorites
                </button>
              )}
            </div>

            {visibleList.length === 0 ? (
              <div className="rqg-empty">
                <span className="rqg-empty-icon">
                  <Icon name="sparkles" size={26} />
                </span>
                <h4>
                  {tab === "favorites"
                    ? favorites.length === 0
                      ? "No favorites saved yet"
                      : "No favorites match that filter"
                    : query.trim()
                      ? "Nothing matches that filter"
                      : "Your batch will appear here"}
                </h4>
                <p>
                  {tab === "favorites"
                    ? "Tap the heart on any line to keep it — favorites are saved in this browser."
                    : "Pick a theme, choose how many lines you want, then generate."}
                </p>
                {tab === "batch" && (
                  <button type="button" className="rqg-btn rqg-btn-primary" onClick={generate}>
                    <Icon name="sparkles" size={15} /> Generate now
                  </button>
                )}
              </div>
            ) : (
              <ol className="rqg-list">
                {visibleList.map((item, index) => {
                  const isFavorite = favorites.some((favorite) => favorite.text === item.text);
                  return (
                    <li className="rqg-quote" key={item.id}>
                      <div className="rqg-quote-head">
                        <span className="rqg-index">{String(index + 1).padStart(2, "0")}</span>
                        <span className="rqg-tag">{item.theme}</span>
                        <span className="rqg-words">{countWords(item.text)} words</span>
                      </div>

                      <blockquote className="rqg-text">{item.text}</blockquote>

                      <div className="rqg-quote-foot">
                        <span className="rqg-credit">
                          {attribution ? "— ToolsAB Original" : "— Original line"}
                        </span>

                        <div className="rqg-actions">
                          <button
                            type="button"
                            onClick={() => void copyOne(item)}
                            title="Copy this line"
                            aria-label="Copy this line"
                          >
                            <Icon name={copiedId === item.id ? "check" : "copy"} size={15} />
                          </button>

                          <button
                            type="button"
                            className={isFavorite ? "is-on" : ""}
                            onClick={() => toggleFavorite(item)}
                            aria-pressed={isFavorite}
                            title={isFavorite ? "Remove from favorites" : "Save to favorites"}
                            aria-label={isFavorite ? "Remove from favorites" : "Save to favorites"}
                          >
                            <Icon name={isFavorite ? "heartFilled" : "heart"} size={15} />
                          </button>

                          {tab === "batch" && (
                            <>
                              <button
                                type="button"
                                onClick={() => replaceQuote(item.id)}
                                title="Swap for another line"
                                aria-label="Swap for another line"
                              >
                                <Icon name="shuffle" size={15} />
                              </button>
                              <button
                                type="button"
                                onClick={() => removeQuote(item.id)}
                                title="Remove from batch"
                                aria-label="Remove from batch"
                              >
                                <Icon name="trash" size={15} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>

        {toast && (
          <div
            key={toast.id}
            className={`rqg-toast${toast.kind === "error" ? " is-error" : ""}`}
            role={toast.kind === "error" ? "alert" : "status"}
            aria-live={toast.kind === "error" ? "assertive" : "polite"}
          >
            <span className="rqg-toast-dot" aria-hidden="true" />
            {toast.text}
          </div>
        )}
      </div>
    </ToolShell>
  );
}

/* ------------------------------------------------------------------ *
 *  Styles (scoped to .rqg — safe to drop into any page)
 * ------------------------------------------------------------------ */

const STYLES = `
.rqg {
  --rqg-a: #ff5a1f;
  --rqg-a2: #e64a14;
  --rqg-a-text: #e64a14;
  --rqg-a-soft: rgba(255, 90, 31, 0.10);
  --rqg-a-line: rgba(255, 90, 31, 0.24);
  --rqg-ink: #1c1512;
  --rqg-muted: #7a6d66;
  --rqg-line: #f0e2d9;
  --rqg-card: #ffffff;
  --rqg-soft: #fff7f2;
  --rqg-shadow: 0 1px 2px rgba(28,21,18,.04), 0 18px 40px -28px rgba(230,74,20,.55);
  --rqg-radius: 20px;
  position: relative;
  display: grid;
  gap: 18px;
  color: var(--rqg-ink);
  font-size: 14px;
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
.rqg *, .rqg *::before, .rqg *::after { box-sizing: border-box; }
.rqg[data-theme="dark"] {
  --rqg-a-text: #ff9166;
  --rqg-a-soft: rgba(255, 90, 31, 0.16);
  --rqg-a-line: rgba(255, 90, 31, 0.34);
  --rqg-ink: #f7efe9;
  --rqg-muted: #a5968d;
  --rqg-line: #342a24;
  --rqg-card: #191310;
  --rqg-soft: #221a15;
  --rqg-shadow: 0 1px 2px rgba(0,0,0,.5), 0 24px 48px -32px rgba(255,90,31,.85);
}

/* ---------- hero ---------- */
.rqg-hero {
  position: relative;
  display: flex;
  gap: 18px;
  align-items: flex-start;
  justify-content: space-between;
  padding: 22px 24px;
  border: 1px solid var(--rqg-line);
  border-radius: var(--rqg-radius);
  background:
    radial-gradient(120% 160% at 0% 0%, rgba(255,90,31,.16), transparent 58%),
    radial-gradient(120% 160% at 100% 0%, rgba(230,74,20,.11), transparent 55%),
    var(--rqg-card);
  box-shadow: var(--rqg-shadow);
  overflow: hidden;
}
.rqg-hero::after {
  content: "";
  position: absolute;
  right: -70px;
  bottom: -110px;
  width: 240px;
  height: 240px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255,90,31,.22), transparent 70%);
  pointer-events: none;
}
.rqg-hero-main { position: relative; z-index: 1; max-width: 70ch; }
.rqg-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  font-size: 11px;
  font-weight: 800;
  letter-spacing: .14em;
  text-transform: uppercase;
  color: var(--rqg-a-text);
}
.rqg-eyebrow::before {
  content: "";
  width: 24px;
  height: 2px;
  border-radius: 2px;
  background: linear-gradient(90deg, var(--rqg-a), var(--rqg-a2));
}
.rqg-sub { margin: 10px 0 0; color: var(--rqg-muted); font-size: 14px; }
.rqg-badges { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 15px; }
.rqg-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: 999px;
  border: 1px solid var(--rqg-a-line);
  background: var(--rqg-a-soft);
  color: var(--rqg-a-text);
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: .01em;
}

/* ---------- layout ---------- */
.rqg-grid {
  display: grid;
  grid-template-columns: minmax(0, 348px) minmax(0, 1fr);
  gap: 18px;
  align-items: start;
}
@media (max-width: 1020px) {
  .rqg-grid { grid-template-columns: minmax(0, 1fr); }
}

/* ---------- panel ---------- */
.rqg-panel {
  position: sticky;
  top: 16px;
  display: grid;
  gap: 16px;
  padding: 18px;
  border: 1px solid var(--rqg-line);
  border-radius: var(--rqg-radius);
  background: var(--rqg-card);
  box-shadow: var(--rqg-shadow);
}
@media (max-width: 1020px) { .rqg-panel { position: static; } }
.rqg-panel-head { display: grid; gap: 4px; }
.rqg-panel-title {
  margin: 0;
  font-size: 15px;
  font-weight: 800;
  letter-spacing: -.01em;
}
.rqg-field { display: grid; gap: 7px; }
.rqg-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: .04em;
  text-transform: uppercase;
  color: var(--rqg-muted);
}
.rqg-value {
  margin-left: auto;
  padding: 1px 9px;
  border-radius: 999px;
  background: var(--rqg-a-soft);
  color: var(--rqg-a-text);
  font-size: 12px;
  letter-spacing: 0;
}
.rqg-optional {
  font-style: normal;
  font-weight: 600;
  letter-spacing: .02em;
  text-transform: none;
  opacity: .75;
}
.rqg-hint { font-size: 12px; color: var(--rqg-muted); }
.rqg-inline { display: flex; gap: 8px; align-items: center; }
.rqg-inline .rqg-input { flex: 1 1 auto; min-width: 0; }

.rqg-input, .rqg-select {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--rqg-line);
  border-radius: 11px;
  background: var(--rqg-soft);
  color: var(--rqg-ink);
  font: inherit;
  font-size: 13.5px;
  outline: none;
  transition: border-color .16s, box-shadow .16s, background .16s;
}
.rqg-select { padding-right: 30px; cursor: pointer; }
.rqg-input::placeholder { color: var(--rqg-muted); opacity: .8; }
.rqg-input:focus, .rqg-select:focus {
  border-color: var(--rqg-a);
  background: var(--rqg-card);
  box-shadow: 0 0 0 3px rgba(255,90,31,.18);
}

.rqg-range {
  width: 100%;
  height: 22px;
  margin: 0;
  accent-color: var(--rqg-a);
  cursor: pointer;
}
.rqg-scale {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--rqg-muted);
}

/* ---------- switch ---------- */
.rqg-switch {
  display: flex;
  align-items: center;
  gap: 11px;
  cursor: pointer;
  user-select: none;
}
.rqg-switch input {
  position: absolute;
  opacity: 0;
  width: 1px;
  height: 1px;
}
.rqg-switch-track {
  position: relative;
  flex: 0 0 auto;
  width: 40px;
  height: 23px;
  border-radius: 999px;
  border: 1px solid var(--rqg-line);
  background: var(--rqg-soft);
  transition: background .18s, border-color .18s;
}
.rqg-switch-track::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 17px;
  height: 17px;
  border-radius: 50%;
  background: var(--rqg-muted);
  transition: transform .18s, background .18s;
}
.rqg-switch input:checked + .rqg-switch-track {
  background: linear-gradient(135deg, var(--rqg-a), var(--rqg-a2));
  border-color: transparent;
}
.rqg-switch input:checked + .rqg-switch-track::after {
  transform: translateX(17px);
  background: #fff;
}
.rqg-switch input:focus-visible + .rqg-switch-track {
  box-shadow: 0 0 0 3px rgba(255,90,31,.22);
}
.rqg-switch-text { font-size: 13px; color: var(--rqg-ink); }

/* ---------- buttons ---------- */
.rqg-generate {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 100%;
  padding: 13px 18px;
  border: 0;
  border-radius: 13px;
  background: linear-gradient(135deg, var(--rqg-a), var(--rqg-a2));
  color: #fff;
  font: inherit;
  font-size: 14px;
  font-weight: 800;
  letter-spacing: .01em;
  cursor: pointer;
  box-shadow: 0 10px 24px -12px rgba(230,74,20,.9);
  transition: transform .16s, box-shadow .16s, filter .16s;
}
.rqg-generate:hover {
  transform: translateY(-1px);
  filter: saturate(1.06);
  box-shadow: 0 16px 32px -14px rgba(230,74,20,.95);
}
.rqg-generate:active { transform: translateY(0) scale(.996); }
.rqg-generate:focus-visible { outline: 3px solid rgba(255,90,31,.35); outline-offset: 2px; }
.rqg-kbd {
  margin-left: auto;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(255,255,255,.2);
  font: inherit;
  font-size: 11px;
  font-weight: 700;
}

.rqg-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  width: 34px;
  height: 34px;
  border: 1px solid var(--rqg-line);
  border-radius: 10px;
  background: var(--rqg-card);
  color: var(--rqg-muted);
  cursor: pointer;
  transition: color .16s, border-color .16s, background .16s, transform .16s;
}
.rqg-icon-btn:hover {
  color: var(--rqg-a-text);
  border-color: var(--rqg-a-line);
  background: var(--rqg-a-soft);
}
.rqg-icon-btn:focus-visible { outline: 3px solid rgba(255,90,31,.3); outline-offset: 2px; }

.rqg-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 14px;
  border: 1px solid var(--rqg-line);
  border-radius: 10px;
  background: var(--rqg-card);
  color: var(--rqg-ink);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: border-color .16s, color .16s, background .16s, transform .16s;
}
.rqg-btn:hover:not(:disabled) {
  color: var(--rqg-a-text);
  border-color: var(--rqg-a-line);
  background: var(--rqg-a-soft);
}
.rqg-btn:disabled { opacity: .45; cursor: not-allowed; }
.rqg-btn:focus-visible { outline: 3px solid rgba(255,90,31,.3); outline-offset: 2px; }
.rqg-btn-primary {
  border-color: transparent;
  background: linear-gradient(135deg, var(--rqg-a), var(--rqg-a2));
  color: #fff;
  box-shadow: 0 8px 20px -12px rgba(230,74,20,.9);
}
.rqg-btn-primary:hover:not(:disabled) {
  color: #fff;
  border-color: transparent;
  background: linear-gradient(135deg, var(--rqg-a), var(--rqg-a2));
  filter: saturate(1.08);
}

.rqg-link {
  border: 0;
  background: none;
  padding: 0;
  color: var(--rqg-a-text);
  font: inherit;
  font-size: 12.5px;
  font-weight: 700;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 3px;
  opacity: .9;
}
.rqg-link:hover { opacity: 1; }

.rqg-disclaimer {
  margin: 0;
  padding: 10px 12px;
  border-radius: 11px;
  border: 1px dashed var(--rqg-a-line);
  background: var(--rqg-a-soft);
  font-size: 12px;
  color: var(--rqg-muted);
}

/* ---------- history chips ---------- */
.rqg-history { display: grid; gap: 8px; }
.rqg-chips { display: flex; flex-wrap: wrap; gap: 7px; }
.rqg-chip {
  max-width: 100%;
  padding: 5px 11px;
  border: 1px solid var(--rqg-line);
  border-radius: 999px;
  background: var(--rqg-soft);
  color: var(--rqg-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: color .16s, border-color .16s, background .16s;
}
.rqg-chip:hover {
  color: var(--rqg-a-text);
  border-color: var(--rqg-a-line);
  background: var(--rqg-a-soft);
}

/* ---------- main / toolbar ---------- */
.rqg-main {
  display: grid;
  gap: 14px;
  padding: 18px;
  border: 1px solid var(--rqg-line);
  border-radius: var(--rqg-radius);
  background: var(--rqg-card);
  box-shadow: var(--rqg-shadow);
}
.rqg-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: center;
  justify-content: space-between;
}
.rqg-tabs {
  display: inline-flex;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--rqg-line);
  border-radius: 12px;
  background: var(--rqg-soft);
}
.rqg-tabs button {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 14px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--rqg-muted);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: background .16s, color .16s, box-shadow .16s;
}
.rqg-tabs button.is-on {
  background: var(--rqg-card);
  color: var(--rqg-ink);
  box-shadow: 0 1px 2px rgba(0,0,0,.07);
}
.rqg-tabs span {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--rqg-a-soft);
  color: var(--rqg-a-text);
  font-size: 11px;
  font-weight: 800;
}
.rqg-tools { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.rqg-search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 11px;
  border: 1px solid var(--rqg-line);
  border-radius: 10px;
  background: var(--rqg-soft);
  color: var(--rqg-muted);
  transition: border-color .16s, box-shadow .16s;
}
.rqg-search:focus-within {
  border-color: var(--rqg-a);
  box-shadow: 0 0 0 3px rgba(255,90,31,.16);
}
.rqg-search input {
  width: 148px;
  border: 0;
  background: transparent;
  color: var(--rqg-ink);
  font: inherit;
  font-size: 13px;
  outline: none;
}
.rqg-search input::placeholder { color: var(--rqg-muted); opacity: .85; }
.rqg-search-clear {
  display: inline-flex;
  border: 0;
  background: none;
  padding: 0;
  color: var(--rqg-muted);
  cursor: pointer;
}
.rqg-search-clear:hover { color: var(--rqg-a-text); }

.rqg-meta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  justify-content: space-between;
}
.rqg-meta { font-size: 12.5px; color: var(--rqg-muted); font-weight: 600; }

/* ---------- quote list ---------- */
.rqg-list {
  display: grid;
  gap: 11px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.rqg-quote {
  position: relative;
  display: grid;
  gap: 10px;
  padding: 15px 16px 12px 19px;
  border: 1px solid var(--rqg-line);
  border-radius: 15px;
  background:
    linear-gradient(180deg, var(--rqg-a-soft), transparent 60%),
    var(--rqg-card);
  transition: transform .18s, box-shadow .18s, border-color .18s;
}
.rqg-quote::before {
  content: "";
  position: absolute;
  left: 0;
  top: 14px;
  bottom: 14px;
  width: 3px;
  border-radius: 3px;
  background: linear-gradient(180deg, var(--rqg-a), var(--rqg-a2));
}
.rqg-quote:hover {
  transform: translateY(-1px);
  border-color: var(--rqg-a-line);
  box-shadow: 0 16px 32px -24px rgba(230,74,20,.85);
}
.rqg-quote-head { display: flex; align-items: center; gap: 9px; }
.rqg-index {
  font-size: 11px;
  font-weight: 800;
  letter-spacing: .08em;
  color: var(--rqg-a-text);
}
.rqg-tag {
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid var(--rqg-a-line);
  background: var(--rqg-a-soft);
  color: var(--rqg-a-text);
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: .06em;
  text-transform: uppercase;
}
.rqg-words { margin-left: auto; font-size: 11px; color: var(--rqg-muted); }
.rqg-text {
  margin: 0;
  font-family: ui-serif, Georgia, "Iowan Old Style", "Palatino Linotype", serif;
  font-size: 16px;
  line-height: 1.5;
  letter-spacing: -.005em;
  color: var(--rqg-ink);
}
.rqg-quote-foot {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  align-items: center;
  justify-content: space-between;
  padding-top: 10px;
  border-top: 1px dashed var(--rqg-line);
}
.rqg-credit { font-size: 11.5px; font-weight: 600; color: var(--rqg-muted); }
.rqg-actions { display: flex; gap: 5px; }
.rqg-actions button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: 1px solid var(--rqg-line);
  border-radius: 9px;
  background: var(--rqg-card);
  color: var(--rqg-muted);
  cursor: pointer;
  transition: color .15s, border-color .15s, background .15s, transform .15s;
}
.rqg-actions button:hover {
  color: var(--rqg-a-text);
  border-color: var(--rqg-a-line);
  background: var(--rqg-a-soft);
  transform: translateY(-1px);
}
.rqg-actions button.is-on {
  color: var(--rqg-a-text);
  border-color: var(--rqg-a-line);
  background: var(--rqg-a-soft);
}
.rqg-actions button:focus-visible { outline: 3px solid rgba(255,90,31,.3); outline-offset: 1px; }

/* ---------- empty state ---------- */
.rqg-empty {
  display: grid;
  justify-items: center;
  gap: 9px;
  padding: 42px 22px;
  border: 1px dashed var(--rqg-a-line);
  border-radius: 16px;
  background: var(--rqg-soft);
  text-align: center;
}
.rqg-empty-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 54px;
  height: 54px;
  border-radius: 50%;
  background: var(--rqg-a-soft);
  color: var(--rqg-a-text);
}
.rqg-empty h4 { margin: 4px 0 0; font-size: 15px; font-weight: 800; }
.rqg-empty p { margin: 0; max-width: 42ch; font-size: 13px; color: var(--rqg-muted); }

/* ---------- toast ---------- */
.rqg-toast {
  position: fixed;
  left: 50%;
  bottom: 24px;
  z-index: 60;
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: min(92vw, 560px);
  padding: 12px 18px;
  border-radius: 12px;
  background: linear-gradient(135deg, #241812, #17100c);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  box-shadow: 0 20px 44px -20px rgba(0,0,0,.7), 0 0 0 1px rgba(255,90,31,.35);
  animation: rqg-rise .22s ease-out;
}
.rqg-toast-dot {
  flex: 0 0 auto;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--rqg-a);
  box-shadow: 0 0 0 4px rgba(255,90,31,.22);
}
.rqg-toast.is-error { background: linear-gradient(135deg, #3b1210, #240b0a); }
.rqg-toast.is-error .rqg-toast-dot {
  background: #ff6b6b;
  box-shadow: 0 0 0 4px rgba(255,107,107,.22);
}
@keyframes rqg-rise {
  from { opacity: 0; transform: translate(-50%, 12px); }
  to { opacity: 1; transform: translate(-50%, 0); }
}

@media (prefers-reduced-motion: reduce) {
  .rqg *, .rqg *::before, .rqg *::after {
    animation-duration: .001ms !important;
    transition-duration: .001ms !important;
  }
}
@media (max-width: 640px) {
  .rqg-hero { padding: 18px; }
  .rqg-main { padding: 14px; }
  .rqg-text { font-size: 15px; }
  .rqg-search input { width: 110px; }
  .rqg-tools { width: 100%; }
  .rqg-btn { flex: 1 1 auto; justify-content: center; }
}
`;