"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Style =
  | "random"
  | "gaming"
  | "aesthetic"
  | "professional"
  | "cute"
  | "minimal"
  | "funny"
  | "fantasy"
  | "tech";

type Casing = "lower" | "camel" | "upper";
type NumberStyle = "random" | "year" | "lucky";
type KeywordPosition = "any" | "start" | "end";
type SortMode = "generated" | "short" | "long" | "az";
type PlatformId =
  | "any"
  | "instagram"
  | "x"
  | "tiktok"
  | "youtube"
  | "github"
  | "discord"
  | "twitch"
  | "reddit";

type Options = {
  keyword: string;
  style: Style;
  count: number;
  minLength: number;
  maxLength: number;
  useNumbers: boolean;
  numberStyle: NumberStyle;
  separator: string;
  casing: Casing;
  platform: PlatformId;
  leet: boolean;
  keywordPosition: KeywordPosition;
  startWithLetter: boolean;
};

type Favorite = {
  id: string;
  username: string;
  date: string;
};

type Toast = { id: number; text: string; kind: "ok" | "error" | "info" };

type Platform = {
  id: PlatformId;
  label: string;
  min: number;
  max: number;
  separators: string[];
  charset: RegExp;
  charsText: string;
  lowercaseOnly?: boolean;
  edge?: RegExp;
  double?: RegExp;
  url?: (username: string) => string;
};

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */

function uniq(list: string[]) {
  return Array.from(new Set(list));
}

const WORDS: Record<Style, string[]> = {
  random: uniq([
    "nova", "pixel", "orbit", "echo", "spark", "shadow", "comet", "vortex",
    "zenith", "raven", "frost", "cosmic", "blaze", "drift", "lunar", "ember",
    "storm", "mystic", "atlas", "neon", "quest", "cloud", "wave", "quantum",
    "aurora", "phoenix", "vector", "rocket", "river", "summit", "falcon",
    "harbor", "cinder", "ripple", "prism", "tundra",
  ]),
  gaming: uniq([
    "phantom", "slayer", "sniper", "shadow", "reaper", "venom", "blaze",
    "hunter", "viper", "legend", "warrior", "ninja", "rogue", "dragon",
    "storm", "ranger", "fury", "glitch", "striker", "clutch", "pixel",
    "trigger", "stealth", "savage", "titan", "havoc", "outlaw", "nitro",
    "onyx", "wraith", "hydra", "rampage", "cyber", "jinx",
  ]),
  aesthetic: uniq([
    "moon", "velvet", "lavender", "dream", "cloud", "pearl", "blossom",
    "luna", "daisy", "serene", "willow", "rosie", "honey", "muse", "angel",
    "mist", "petal", "ivory", "starlight", "bloom", "sunday", "opal",
    "lilac", "softie", "amber", "coral", "dawn", "dusk", "jasmine", "meadow",
    "sage", "silk", "twilight", "wisp",
  ]),
  professional: uniq([
    "studio", "creates", "digital", "design", "official", "works", "media",
    "creative", "expert", "builds", "solutions", "labs", "consults",
    "vision", "tech", "portfolio", "connect", "group", "insights",
    "ventures", "network", "hq", "projects", "global", "advisor", "craft",
    "strategy", "partners", "agency", "collective", "analytics",
  ]),
  cute: uniq([
    "bunny", "peach", "cupcake", "panda", "muffin", "cookie", "kitty",
    "bubbles", "cherry", "poppy", "sunshine", "mochi", "teddy", "berry",
    "sprinkle", "jelly", "pudding", "buttercup", "doodle", "pinky",
    "marshmallow", "honey", "paws", "twinkle", "snuggle", "puffy",
    "sweetie", "biscuit", "cocoa", "lollipop", "button",
  ]),
  minimal: uniq([
    "mono", "zen", "pure", "form", "line", "calm", "still", "plain",
    "north", "quiet", "space", "mode", "frame", "tone", "core", "simple",
    "soft", "base", "clear", "grain", "ink", "void", "axis", "slate",
    "halo", "fold",
  ]),
  funny: uniq([
    "potato", "noodle", "pickle", "waffle", "nacho", "goofball", "penguin",
    "banana", "biscuit", "taco", "snacc", "oops", "silly", "mango", "donut",
    "pancake", "meow", "quack", "boop", "noob", "giggles", "cheese",
    "llama", "sausage", "burrito", "wobble", "sneeze", "gremlin", "yeet",
    "bagel", "kazoo",
  ]),
  fantasy: uniq([
    "dragon", "elf", "wizard", "mythic", "rune", "arcane", "sorcerer",
    "griffin", "knight", "oracle", "ember", "frost", "shade", "moonblade",
    "elder", "ranger", "sylph", "titan", "valor", "wyvern", "crystal",
    "enchant", "druid", "phoenix", "saga", "relic", "thorn", "aether",
    "warlock", "fable",
  ]),
  tech: uniq([
    "byte", "pixel", "kernel", "cipher", "binary", "vector", "quantum",
    "cloud", "stack", "node", "logic", "syntax", "matrix", "debug", "cache",
    "proxy", "token", "pulse", "robo", "cyber", "digit", "script", "socket",
    "vertex", "neural", "forge", "compile", "runtime", "array",
  ]),
};

const STYLES: { value: Style; label: string; description: string }[] = [
  { value: "random", label: "Random", description: "Mixed ideas" },
  { value: "gaming", label: "Gaming", description: "Gamer tags" },
  { value: "aesthetic", label: "Aesthetic", description: "Soft, dreamy" },
  { value: "professional", label: "Professional", description: "Clean, polished" },
  { value: "cute", label: "Cute", description: "Sweet, playful" },
  { value: "minimal", label: "Minimal", description: "Short, simple" },
  { value: "funny", label: "Funny", description: "Quirky, silly" },
  { value: "fantasy", label: "Fantasy", description: "Myth, magic" },
  { value: "tech", label: "Tech", description: "Code, digital" },
];

const PLATFORMS: Platform[] = [
  {
    id: "any",
    label: "Any platform",
    min: 3,
    max: 30,
    separators: ["_", ".", "-", ""],
    charset: /^[a-z0-9._-]+$/i,
    charsText: "letters, numbers, . _ -",
  },
  {
    id: "instagram",
    label: "Instagram",
    min: 3,
    max: 30,
    separators: ["_", ".", ""],
    charset: /^[a-z0-9._]+$/,
    charsText: "letters, numbers, . _",
    lowercaseOnly: true,
    edge: /^\.|\.$/,
    double: /\.\./,
    url: (u) => `https://www.instagram.com/${encodeURIComponent(u)}/`,
  },
  {
    id: "x",
    label: "X (Twitter)",
    min: 4,
    max: 15,
    separators: ["_", ""],
    charset: /^[a-z0-9_]+$/i,
    charsText: "letters, numbers, _",
    url: (u) => `https://x.com/${encodeURIComponent(u)}`,
  },
  {
    id: "tiktok",
    label: "TikTok",
    min: 2,
    max: 24,
    separators: ["_", ".", ""],
    charset: /^[a-z0-9._]+$/,
    charsText: "letters, numbers, . _",
    lowercaseOnly: true,
    edge: /\.$/,
    url: (u) => `https://www.tiktok.com/@${encodeURIComponent(u)}`,
  },
  {
    id: "youtube",
    label: "YouTube handle",
    min: 3,
    max: 30,
    separators: ["_", "-", ".", ""],
    charset: /^[a-z0-9._-]+$/i,
    charsText: "letters, numbers, . _ -",
    url: (u) => `https://www.youtube.com/@${encodeURIComponent(u)}`,
  },
  {
    id: "github",
    label: "GitHub",
    min: 3,
    max: 39,
    separators: ["-", ""],
    charset: /^[a-z0-9-]+$/i,
    charsText: "letters, numbers, hyphen",
    edge: /^-|-$/,
    double: /--/,
    url: (u) => `https://github.com/${encodeURIComponent(u)}`,
  },
  {
    id: "discord",
    label: "Discord",
    min: 2,
    max: 32,
    separators: ["_", ".", ""],
    charset: /^[a-z0-9._]+$/,
    charsText: "lowercase letters, numbers, . _",
    lowercaseOnly: true,
    double: /\.\./,
  },
  {
    id: "twitch",
    label: "Twitch",
    min: 4,
    max: 25,
    separators: ["_", ""],
    charset: /^[a-z0-9_]+$/i,
    charsText: "letters, numbers, _",
    url: (u) => `https://www.twitch.tv/${encodeURIComponent(u)}`,
  },
  {
    id: "reddit",
    label: "Reddit",
    min: 3,
    max: 20,
    separators: ["_", "-", ""],
    charset: /^[a-z0-9_-]+$/i,
    charsText: "letters, numbers, _ -",
    url: (u) => `https://www.reddit.com/user/${encodeURIComponent(u)}`,
  },
];

const LEET: Record<string, string> = { a: "4", e: "3", i: "1", o: "0", s: "5", t: "7" };
const LUCKY = ["7", "8", "9", "11", "13", "21", "23", "77", "88", "99", "007", "101", "111", "777"];

const OPTIONS_KEY = "toolsab-username-options-v2";
const FAVORITES_KEY = "toolsab-username-favorites-v1";
const MAX_RESULTS = 300;
const MAX_FAVORITES = 500;

const DEFAULT_OPTIONS: Options = {
  keyword: "",
  style: "random",
  count: 20,
  minLength: 6,
  maxLength: 16,
  useNumbers: true,
  numberStyle: "random",
  separator: "_",
  casing: "lower",
  platform: "any",
  leet: false,
  keywordPosition: "any",
  startWithLetter: true,
};

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function randomInt(max: number) {
  if (max <= 1) return 0;
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % max;
  }
  return Math.floor(Math.random() * max);
}

function pick<T>(items: T[]): T {
  return items[randomInt(items.length)];
}

function getPlatform(id: PlatformId) {
  return PLATFORMS.find((p) => p.id === id) ?? PLATFORMS[0];
}

function lengthRange(platform: Platform) {
  return { lo: platform.min, hi: Math.min(platform.max, 32) };
}

function clamp(value: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, value));
}

function parseKeywords(raw: string) {
  const parts = raw
    .toLowerCase()
    .split(/[\s,;]+/)
    .map((p) => p.replace(/[^a-z0-9]/g, ""))
    .filter(Boolean);
  return uniq(parts).slice(0, 5);
}

function capitalize(value: string) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function makeNumber(style: NumberStyle) {
  if (style === "lucky") return pick(LUCKY);
  if (style === "year") {
    const year = 1980 + randomInt(33);
    return randomInt(2) === 0 ? String(year).slice(2) : String(year);
  }
  return String(10 + randomInt(9990));
}

function isValidName(name: string, opts: Options, platform: Platform) {
  if (name.length < opts.minLength || name.length > opts.maxLength) return false;
  if (name.length < platform.min || name.length > platform.max) return false;
  if (!platform.charset.test(name)) return false;
  if (/^[._-]|[._-]$/.test(name) || /[._-]{2,}/.test(name)) return false;
  if (platform.edge?.test(name)) return false;
  if (platform.double?.test(name)) return false;
  if (opts.startWithLetter && !/^[a-z]/i.test(name)) return false;
  return true;
}

function generateOne(opts: Options, keywords: string[], platform: Platform): string | null {
  const words = WORDS[opts.style];
  const sep = platform.separators.includes(opts.separator)
    ? opts.separator
    : platform.separators[0];
  const forceLower = platform.lowercaseOnly || opts.casing === "lower";
  const maxKeyword = Math.max(2, opts.maxLength - 3);

  for (let attempt = 0; attempt < 50; attempt++) {
    const keyword = keywords.length ? pick(keywords).slice(0, maxKeyword) : "";
    const hasKeyword = keyword.length > 0;

    let patterns: string[][];
    if (hasKeyword) {
      patterns = opts.useNumbers
        ? [
            ["kw", "w"],
            ["w", "kw"],
            ["kw", "w", "w"],
            ["w", "kw", "#"],
            ["kw", "#"],
            ["kw", "w", "#"],
          ]
        : [["kw", "w"], ["w", "kw"], ["kw", "w", "w"], ["w", "w", "kw"], ["w", "kw", "w"]];

      if (opts.keywordPosition === "start") {
        patterns = patterns.filter((p) => p[0] === "kw");
      } else if (opts.keywordPosition === "end") {
        patterns = patterns.filter((p) => p.filter((t) => t !== "#").slice(-1)[0] === "kw");
      }
      if (!patterns.length) patterns = [["kw", "w"]];
    } else {
      patterns = opts.useNumbers
        ? [["w", "w"], ["w", "w", "#"], ["w", "#"], ["w", "w", "w"]]
        : [["w", "w"], ["w", "w", "w"]];
    }

    const pattern = pick(patterns);
    const parts: string[] = [];
    let number = "";

    for (const token of pattern) {
      if (token === "kw") parts.push(keyword);
      else if (token === "w") {
        let word = pick(words);
        for (let t = 0; t < 4 && parts.includes(word); t++) word = pick(words);
        parts.push(word);
      } else number = makeNumber(opts.numberStyle);
    }

    const cased = opts.casing === "camel" && !forceLower ? parts.map(capitalize) : parts;
    let name = cased.join(sep);
    if (number) name += sep && randomInt(10) < 3 ? sep + number : number;

    if (opts.leet && opts.useNumbers) {
      name = name
        .split("")
        .map((ch) => (LEET[ch.toLowerCase()] && randomInt(2) === 0 ? LEET[ch.toLowerCase()] : ch))
        .join("");
    }

    if (forceLower) name = name.toLowerCase();
    else if (opts.casing === "upper") name = name.toUpperCase();

    if (isValidName(name, opts, platform)) return name;
  }
  return null;
}

function generateMany(opts: Options, existing: Set<string>, count: number) {
  const platform = getPlatform(opts.platform);
  const keywords = parseKeywords(opts.keyword);
  const seen = new Set(Array.from(existing).map((n) => n.toLowerCase()));
  const list: string[] = [];
  let attempts = 0;

  while (list.length < count && attempts < count * 40) {
    attempts++;
    const name = generateOne(opts, keywords, platform);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(name);
  }
  return list;
}

function downloadFile(name: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function newId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeOptions(raw: unknown): Options {
  if (!raw || typeof raw !== "object") return DEFAULT_OPTIONS;
  const r = raw as Record<string, unknown>;
  const styles = STYLES.map((s) => s.value) as string[];
  const platformId = PLATFORMS.some((p) => p.id === r.platform)
    ? (r.platform as PlatformId)
    : DEFAULT_OPTIONS.platform;
  const platform = getPlatform(platformId);
  const { lo, hi } = lengthRange(platform);

  const minLength = clamp(Number(r.minLength) || DEFAULT_OPTIONS.minLength, lo, hi);
  const maxLength = clamp(Number(r.maxLength) || DEFAULT_OPTIONS.maxLength, minLength, hi);
  const separator =
    typeof r.separator === "string" && platform.separators.includes(r.separator)
      ? r.separator
      : platform.separators[0];

  return {
    keyword: typeof r.keyword === "string" ? r.keyword.slice(0, 40) : "",
    style: styles.includes(r.style as string) ? (r.style as Style) : DEFAULT_OPTIONS.style,
    count: [10, 20, 50, 100].includes(Number(r.count)) ? Number(r.count) : DEFAULT_OPTIONS.count,
    minLength,
    maxLength,
    useNumbers: typeof r.useNumbers === "boolean" ? r.useNumbers : DEFAULT_OPTIONS.useNumbers,
    numberStyle: ["random", "year", "lucky"].includes(r.numberStyle as string)
      ? (r.numberStyle as NumberStyle)
      : DEFAULT_OPTIONS.numberStyle,
    separator,
    casing: ["lower", "camel", "upper"].includes(r.casing as string)
      ? (r.casing as Casing)
      : DEFAULT_OPTIONS.casing,
    platform: platformId,
    leet: typeof r.leet === "boolean" ? r.leet : DEFAULT_OPTIONS.leet,
    keywordPosition: ["any", "start", "end"].includes(r.keywordPosition as string)
      ? (r.keywordPosition as KeywordPosition)
      : DEFAULT_OPTIONS.keywordPosition,
    startWithLetter:
      typeof r.startWithLetter === "boolean" ? r.startWithLetter : DEFAULT_OPTIONS.startWithLetter,
  };
}

function separatorLabel(sep: string) {
  if (sep === "_") return "Underscore ( _ )";
  if (sep === ".") return "Period ( . )";
  if (sep === "-") return "Hyphen ( - )";
  return "None";
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function UsernameGenerator() {
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [opts, setOpts] = useState<Options>(DEFAULT_OPTIONS);
  const [usernames, setUsernames] = useState<string[]>([]);
  const [favorites, setFavorites] = useState<Favorite[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [activeTab, setActiveTab] = useState<"results" | "favorites">("results");
  const [sort, setSort] = useState<SortMode>("generated");
  const [filter, setFilter] = useState("");
  const [toast, setToast] = useState<Toast | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [hasGenerated, setHasGenerated] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const platform = getPlatform(opts.platform);
  const { lo, hi } = lengthRange(platform);
  const keywords = useMemo(() => parseKeywords(opts.keyword), [opts.keyword]);

  const setOpt = <K extends keyof Options>(key: K, value: Options[K]) =>
    setOpts((current) => ({ ...current, [key]: value }));

  /* ---------------------------- Toasts ---------------------------- */

  const showToast = useCallback((text: string, kind: Toast["kind"] = "ok") => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), text, kind });
    toastTimerRef.current = setTimeout(() => setToast(null), 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  /* ------------------------ Load / save data ----------------------- */

  useEffect(() => {
    try {
      const saved = localStorage.getItem(FAVORITES_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          const valid = parsed
            .filter((f) => f && typeof f.username === "string")
            .map((f) => ({
              id: typeof f.id === "string" ? f.id : newId(),
              username: f.username as string,
              date: typeof f.date === "string" ? f.date : new Date().toISOString(),
            }));
          setFavorites(valid);
        }
      }
    } catch {
      /* ignore invalid saved favorites */
    }
    try {
      const saved = localStorage.getItem(OPTIONS_KEY);
      if (saved) {
        const restored = sanitizeOptions(JSON.parse(saved));
        setOpts(restored);
        if (
          restored.casing !== DEFAULT_OPTIONS.casing ||
          restored.keywordPosition !== DEFAULT_OPTIONS.keywordPosition ||
          restored.numberStyle !== DEFAULT_OPTIONS.numberStyle ||
          restored.startWithLetter !== DEFAULT_OPTIONS.startWithLetter ||
          restored.leet !== DEFAULT_OPTIONS.leet
        ) {
          setAdvancedOpen(true);
        }
      }
    } catch {
      /* ignore invalid saved options */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(favorites));
    } catch {
      /* storage unavailable */
    }
  }, [favorites, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(OPTIONS_KEY, JSON.stringify(opts));
    } catch {
      /* storage unavailable */
    }
  }, [opts, hydrated]);

  /* ---------------------------- Handlers -------------------------- */

  const changePlatform = (id: PlatformId) => {
    const next = getPlatform(id);
    const range = lengthRange(next);
    setOpts((current) => {
      const min = clamp(current.minLength, range.lo, range.hi);
      const max = clamp(current.maxLength, min, range.hi);
      return {
        ...current,
        platform: id,
        minLength: min,
        maxLength: max,
        separator: next.separators.includes(current.separator)
          ? current.separator
          : next.separators[0],
      };
    });
  };

  const changeMin = (value: number) =>
    setOpts((c) => ({ ...c, minLength: value, maxLength: Math.max(c.maxLength, value) }));

  const changeMax = (value: number) =>
    setOpts((c) => ({ ...c, maxLength: value, minLength: Math.min(c.minLength, value) }));

  const run = (append: boolean) => {
    const existing = append ? new Set(usernames) : new Set<string>();
    const room = MAX_RESULTS - existing.size;
    if (room <= 0) {
      showToast(`You've reached ${MAX_RESULTS} results. Regenerate to start fresh.`, "info");
      return;
    }

    const wanted = Math.min(append ? Math.min(opts.count, 20) : opts.count, room);
    const list = generateMany(opts, existing, wanted);

    if (!list.length) {
      showToast(
        "No usernames fit these limits. Widen the length range or turn off a restriction.",
        "error"
      );
      return;
    }

    setUsernames((current) => (append ? [...current, ...list] : list));
    setHasGenerated(true);
    setActiveTab("results");
    setFilter("");

    if (list.length < wanted) {
      showToast(
        `${list.length} usernames generated. Widen the length range for more.`,
        "info"
      );
    } else {
      showToast(
        append ? `${list.length} more usernames added.` : `${list.length} usernames generated.`,
        "ok"
      );
    }
  };

  const copyText = async (value: string, message = "Copied to clipboard.") => {
    try {
      await navigator.clipboard.writeText(value);
      showToast(message, "ok");
    } catch {
      showToast("Couldn't copy. Select the text and copy it manually.", "error");
    }
  };

  const favoriteSet = useMemo(
    () => new Set(favorites.map((f) => f.username)),
    [favorites]
  );

  const toggleFavorite = (username: string) => {
    if (favoriteSet.has(username)) {
      setFavorites((current) => current.filter((f) => f.username !== username));
      showToast("Removed from favorites.", "info");
      return;
    }
    if (favorites.length >= MAX_FAVORITES) {
      showToast(`Favorites are full (${MAX_FAVORITES}). Remove some first.`, "error");
      return;
    }
    setFavorites((current) => [
      { id: newId(), username, date: new Date().toISOString() },
      ...current,
    ]);
    showToast("Saved to favorites.", "ok");
  };

  const clearFavorites = () => {
    setFavorites([]);
    setConfirmClear(false);
    showToast("Favorites cleared.", "ok");
  };

  const reset = () => {
    setOpts(DEFAULT_OPTIONS);
    setUsernames([]);
    setHasGenerated(false);
    setFilter("");
    setSort("generated");
    setActiveTab("results");
    setToast(null);
  };

  /* ---------------------------- Derived --------------------------- */

  const baseList = useMemo(
    () => (activeTab === "favorites" ? favorites.map((f) => f.username) : usernames),
    [activeTab, favorites, usernames]
  );

  const visibleList = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const filtered = q ? baseList.filter((n) => n.toLowerCase().includes(q)) : [...baseList];
    if (sort === "short") filtered.sort((a, b) => a.length - b.length || a.localeCompare(b));
    if (sort === "long") filtered.sort((a, b) => b.length - a.length || a.localeCompare(b));
    if (sort === "az") filtered.sort((a, b) => a.localeCompare(b));
    return filtered;
  }, [baseList, filter, sort]);

  const exportList = (type: "txt" | "csv") => {
    if (!visibleList.length) {
      showToast("There are no usernames to download.", "error");
      return;
    }
    const stamp = new Date().toISOString().slice(0, 10);
    if (type === "txt") {
      downloadFile(`toolsab-usernames-${stamp}.txt`, visibleList.join("\n"), "text/plain;charset=utf-8");
    } else {
      const rows = ["username,length", ...visibleList.map((n) => `"${n.replace(/"/g, '""')}",${n.length}`)];
      downloadFile(`toolsab-usernames-${stamp}.csv`, rows.join("\n"), "text/csv;charset=utf-8");
    }
    showToast(`Downloaded ${visibleList.length} usernames.`, "ok");
  };

  const keywordTooLong =
    keywords.length > 0 && keywords.some((k) => k.length > Math.max(2, opts.maxLength - 3));
  const keywordIgnored = opts.keyword.trim().length > 0 && keywords.length === 0;
  const lengthOptions = Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);

  /* ----------------------------- Render --------------------------- */

  return (
    <ToolShell title="Username Generator" onReset={reset} wide>
      <div className="ug">
        <div className="ug-intro">
          <div className="ug-intro-icon" aria-hidden="true">✦</div>
          <div className="ug-intro-text">
            <h2>Find a username that fits</h2>
            <p>
              Generate names for gaming, social media and work. Pick a platform and the
              results follow its length and character rules.
            </p>
          </div>
          <span className="ug-local">
            <i /> Runs in your browser
          </span>
        </div>

        <div className="ug-layout">
          {/* ------------------------ Settings ------------------------ */}
          <section className="ug-panel ug-settings">
            <div className="ug-section-title">
              <h3>Customize</h3>
              <p>Choose a platform and style, then generate.</p>
            </div>

            <div className="ug-field">
              <label htmlFor="ug-keyword">
                Name or keywords <span>Optional</span>
              </label>
              <input
                id="ug-keyword"
                value={opts.keyword}
                onChange={(e) => setOpt("keyword", e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") run(false);
                }}
                maxLength={40}
                placeholder="e.g. alex, shadow, blue"
                autoComplete="off"
              />
              {keywordIgnored ? (
                <small className="ug-warn">
                  Only letters and numbers are used. This keyword will be ignored.
                </small>
              ) : keywords.length > 0 ? (
                <small>Using: {keywords.join(", ")}. Separate several with commas.</small>
              ) : (
                <small>Use your name, nickname or any word as inspiration.</small>
              )}
              {keywordTooLong && (
                <small className="ug-warn">
                  A keyword is long for this length limit and may be shortened.
                </small>
              )}
            </div>

            <div className="ug-field">
              <label htmlFor="ug-platform">Platform</label>
              <select
                id="ug-platform"
                value={opts.platform}
                onChange={(e) => changePlatform(e.target.value as PlatformId)}
              >
                {PLATFORMS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <small>
                {platform.min}–{platform.max} characters · {platform.charsText}. These are typical
                rules and platforms can change them.
              </small>
            </div>

            <div className="ug-field">
              <label id="ug-style-label">Style</label>
              <div className="ug-style-grid" role="group" aria-labelledby="ug-style-label">
                {STYLES.map((item) => (
                  <button
                    type="button"
                    key={item.value}
                    className={`ug-style ${opts.style === item.value ? "selected" : ""}`}
                    onClick={() => setOpt("style", item.value)}
                    aria-pressed={opts.style === item.value}
                  >
                    <strong>{item.label}</strong>
                    <span>{item.description}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="ug-row">
              <div className="ug-field">
                <label htmlFor="ug-count">How many</label>
                <select
                  id="ug-count"
                  value={opts.count}
                  onChange={(e) => setOpt("count", Number(e.target.value))}
                >
                  {[10, 20, 50, 100].map((n) => (
                    <option key={n} value={n}>
                      {n} usernames
                    </option>
                  ))}
                </select>
              </div>
              <div className="ug-field">
                <label htmlFor="ug-separator">Separator</label>
                <select
                  id="ug-separator"
                  value={platform.separators.includes(opts.separator) ? opts.separator : platform.separators[0]}
                  onChange={(e) => setOpt("separator", e.target.value)}
                >
                  {platform.separators.map((s) => (
                    <option key={s || "none"} value={s}>
                      {separatorLabel(s)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="ug-field">
              <label>Length</label>
              <div className="ug-row">
                <div>
                  <small className="ug-sub">Minimum</small>
                  <select
                    aria-label="Minimum length"
                    value={clamp(opts.minLength, lo, hi)}
                    onChange={(e) => changeMin(Number(e.target.value))}
                  >
                    {lengthOptions.map((n) => (
                      <option key={n} value={n}>
                        {n} characters
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <small className="ug-sub">Maximum</small>
                  <select
                    aria-label="Maximum length"
                    value={clamp(opts.maxLength, lo, hi)}
                    onChange={(e) => changeMax(Number(e.target.value))}
                  >
                    {lengthOptions.map((n) => (
                      <option key={n} value={n}>
                        {n} characters
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <label className="ug-switch">
              <input
                type="checkbox"
                checked={opts.useNumbers}
                onChange={(e) => setOpt("useNumbers", e.target.checked)}
              />
              <span className="ug-switch-track" />
              <span className="ug-switch-text">
                Include numbers
                <small>Add digits to the end of some names</small>
              </span>
            </label>

            <details
              className="ug-advanced"
              open={advancedOpen}
              onToggle={(e) => setAdvancedOpen((e.currentTarget as HTMLDetailsElement).open)}
            >
              <summary>More options</summary>

              <div className="ug-advanced-body">
                <div className="ug-field">
                  <label>Letter case</label>
                  <div className="ug-segment" role="group" aria-label="Letter case">
                    {(
                      [
                        ["lower", "lowercase"],
                        ["camel", "CamelCase"],
                        ["upper", "UPPERCASE"],
                      ] as [Casing, string][]
                    ).map(([value, label]) => (
                      <button
                        type="button"
                        key={value}
                        className={opts.casing === value ? "active" : ""}
                        onClick={() => setOpt("casing", value)}
                        disabled={platform.lowercaseOnly && value !== "lower"}
                        aria-pressed={opts.casing === value}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {platform.lowercaseOnly && (
                    <small>{platform.label} usernames are lowercase only.</small>
                  )}
                </div>

                {keywords.length > 0 && (
                  <div className="ug-field">
                    <label>Keyword position</label>
                    <div className="ug-segment" role="group" aria-label="Keyword position">
                      {(
                        [
                          ["any", "Anywhere"],
                          ["start", "At start"],
                          ["end", "At end"],
                        ] as [KeywordPosition, string][]
                      ).map(([value, label]) => (
                        <button
                          type="button"
                          key={value}
                          className={opts.keywordPosition === value ? "active" : ""}
                          onClick={() => setOpt("keywordPosition", value)}
                          aria-pressed={opts.keywordPosition === value}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {opts.useNumbers && (
                  <div className="ug-field">
                    <label htmlFor="ug-number-style">Number style</label>
                    <select
                      id="ug-number-style"
                      value={opts.numberStyle}
                      onChange={(e) => setOpt("numberStyle", e.target.value as NumberStyle)}
                    >
                      <option value="random">Random digits (e.g. 4821)</option>
                      <option value="year">Year style (e.g. 98 or 2004)</option>
                      <option value="lucky">Lucky numbers (e.g. 7, 99, 007)</option>
                    </select>
                  </div>
                )}

                <label className="ug-switch">
                  <input
                    type="checkbox"
                    checked={opts.startWithLetter}
                    onChange={(e) => setOpt("startWithLetter", e.target.checked)}
                  />
                  <span className="ug-switch-track" />
                  <span className="ug-switch-text">
                    Always start with a letter
                    <small>Avoids names that begin with a number</small>
                  </span>
                </label>

                <label className={`ug-switch ${!opts.useNumbers ? "disabled" : ""}`}>
                  <input
                    type="checkbox"
                    checked={opts.leet && opts.useNumbers}
                    disabled={!opts.useNumbers}
                    onChange={(e) => setOpt("leet", e.target.checked)}
                  />
                  <span className="ug-switch-track" />
                  <span className="ug-switch-text">
                    Leet speak
                    <small>
                      {opts.useNumbers
                        ? "Swap some letters for numbers (e → 3, o → 0)"
                        : "Turn on numbers to use this"}
                    </small>
                  </span>
                </label>
              </div>
            </details>

            <button type="button" className="ug-generate" onClick={() => run(false)}>
              <span aria-hidden="true">✦</span> Generate usernames
            </button>
            <p className="ug-note">Made in your browser. No account needed.</p>
          </section>

          {/* ------------------------ Results ------------------------- */}
          <section className="ug-panel ug-results">
            <div className="ug-results-heading">
              <div>
                <h3>Your username ideas</h3>
                <p>Star the ones you like. Favorites stay saved in this browser.</p>
              </div>
              <span className="ug-count">
                {visibleList.length}
                {visibleList.length !== baseList.length ? ` of ${baseList.length}` : ""} shown
              </span>
            </div>

            <div className="ug-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "results"}
                className={activeTab === "results" ? "active" : ""}
                onClick={() => setActiveTab("results")}
              >
                Generated ({usernames.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "favorites"}
                className={activeTab === "favorites" ? "active" : ""}
                onClick={() => setActiveTab("favorites")}
              >
                Favorites ({favorites.length})
              </button>
            </div>

            {baseList.length > 0 && (
              <div className="ug-toolbar">
                <input
                  type="search"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Filter this list"
                  aria-label="Filter usernames"
                />
                <select
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SortMode)}
                  aria-label="Sort usernames"
                >
                  <option value="generated">
                    {activeTab === "favorites" ? "Newest first" : "Generated order"}
                  </option>
                  <option value="short">Shortest first</option>
                  <option value="long">Longest first</option>
                  <option value="az">A to Z</option>
                </select>
              </div>
            )}

            {visibleList.length > 0 ? (
              <>
                <div className="ug-list">
                  {visibleList.map((username) => {
                    const saved = favoriteSet.has(username);
                    const checkUrl = platform.url?.(username);
                    return (
                      <div className="ug-item" key={username}>
                        <strong className="ug-username">{username}</strong>
                        <span className="ug-length">{username.length}</span>
                        <button
                          type="button"
                          className={`ug-star ${saved ? "saved" : ""}`}
                          onClick={() => toggleFavorite(username)}
                          aria-label={saved ? `Remove ${username} from favorites` : `Save ${username} to favorites`}
                          aria-pressed={saved}
                          title={saved ? "Remove favorite" : "Save favorite"}
                        >
                          {saved ? "★" : "☆"}
                        </button>
                        {checkUrl && (
                          <a
                            className="ug-check"
                            href={checkUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={`Open this name on ${platform.label} to see if it's taken`}
                          >
                            Check ↗
                          </a>
                        )}
                        <button
                          type="button"
                          className="ug-copy"
                          onClick={() => copyText(username)}
                        >
                          Copy
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="ug-actions">
                  {activeTab === "results" && (
                    <>
                      <button type="button" className="ug-primary" onClick={() => run(false)}>
                        ↻ Regenerate
                      </button>
                      <button
                        type="button"
                        className="ug-secondary"
                        onClick={() => run(true)}
                        disabled={usernames.length >= MAX_RESULTS}
                      >
                        + Add more
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    className="ug-secondary"
                    onClick={() =>
                      copyText(visibleList.join("\n"), `${visibleList.length} usernames copied.`)
                    }
                  >
                    Copy all
                  </button>
                  <button type="button" className="ug-secondary" onClick={() => exportList("txt")}>
                    ↓ TXT
                  </button>
                  <button type="button" className="ug-secondary" onClick={() => exportList("csv")}>
                    ↓ CSV
                  </button>
                  {activeTab === "favorites" && (
                    <button
                      type="button"
                      className="ug-secondary danger"
                      onClick={() => setConfirmClear(true)}
                    >
                      Clear favorites
                    </button>
                  )}
                </div>

                {platform.url ? (
                  <p className="ug-hint">
                    “Check” opens the name on {platform.label} in a new tab. Availability can only
                    be confirmed there, and the name may be taken or blocked.
                  </p>
                ) : (
                  <p className="ug-hint">
                    These are suggestions, not availability checks. Pick a platform above to get
                    quick check links.
                  </p>
                )}
              </>
            ) : baseList.length > 0 ? (
              <div className="ug-empty">
                <strong>No usernames match your filter</strong>
                <p>Clear the filter to see the full list again.</p>
                <button type="button" onClick={() => setFilter("")}>
                  Clear filter
                </button>
              </div>
            ) : (
              <div className="ug-empty">
                <div className="ug-empty-icon" aria-hidden="true">
                  {activeTab === "favorites" ? "☆" : "✦"}
                </div>
                <strong>
                  {activeTab === "favorites"
                    ? "No favorites yet"
                    : hasGenerated
                    ? "Nothing to show"
                    : "Ready when you are"}
                </strong>
                <p>
                  {activeTab === "favorites"
                    ? "Tap the star next to a username to keep it here."
                    : "Set your preferences and press Generate usernames."}
                </p>
                {activeTab === "favorites" ? (
                  <button type="button" onClick={() => setActiveTab("results")}>
                    Back to generated names
                  </button>
                ) : (
                  <button type="button" onClick={() => run(false)}>
                    Generate now
                  </button>
                )}
              </div>
            )}
          </section>
        </div>

        <div className="ug-disclaimer">
          <span aria-hidden="true">ⓘ</span>
          <p>
            Generated usernames are ideas only. A name may already be taken, reserved or
            restricted on the platform you choose, so always confirm there before you commit.
          </p>
        </div>

        {confirmClear && (
          <div className="ug-modal-backdrop" onClick={() => setConfirmClear(false)} role="presentation">
            <div
              className="ug-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="ug-modal-title"
              onClick={(e) => e.stopPropagation()}
            >
              <h4 id="ug-modal-title">Clear all favorites?</h4>
              <p>This removes {favorites.length} saved usernames from this browser.</p>
              <div className="ug-modal-actions">
                <button type="button" className="ug-secondary" onClick={() => setConfirmClear(false)}>
                  Cancel
                </button>
                <button type="button" className="ug-stop" onClick={clearFavorites}>
                  Clear favorites
                </button>
              </div>
            </div>
          </div>
        )}

        {toast && (
          <div className={`ug-toast ${toast.kind}`} role="status" aria-live="polite" key={toast.id}>
            {toast.text}
          </div>
        )}
      </div>

      <style jsx global>{`
        .ug {
          --ug-accent: #ff5a1f;
          --ug-accent-dark: #e24a12;
          --ug-accent-soft: #fff0e9;
          --ug-ink: #1d212b;
          --ug-muted: #6f7787;
          --ug-line: #e8ebf0;
          --ug-bg: #f7f8fa;
          --ug-green: #1f8a5b;
          --ug-red: #c4392a;
          --ug-red-soft: #fff3f0;
          --ug-amber: #8a5a12;
          position: relative;
          width: 100%;
          color: var(--ug-ink);
          font-family: inherit;
        }
        .ug * { box-sizing: border-box; }
        .ug button, .ug input, .ug select, .ug summary { font: inherit; }
        .ug button:focus-visible, .ug a:focus-visible, .ug input:focus-visible,
        .ug select:focus-visible, .ug summary:focus-visible {
          outline: 2px solid var(--ug-accent);
          outline-offset: 2px;
        }

        .ug-intro {
          display: flex; align-items: center; gap: 16px; padding: 20px 22px; margin-bottom: 18px;
          border: 1px solid var(--ug-line); border-radius: 18px;
          background: linear-gradient(120deg, #fff 55%, #fff4ee 100%);
        }
        .ug-intro-icon {
          display: grid; place-items: center; flex: 0 0 52px; width: 52px; height: 52px;
          border-radius: 15px; background: linear-gradient(145deg, #ff7a45, #ff4d12);
          color: #fff; font-size: 27px; box-shadow: 0 8px 18px #ff5a1f33;
        }
        .ug-intro-text { min-width: 0; }
        .ug-intro h2 { margin: 0 0 5px; font-size: 19px; font-weight: 750; letter-spacing: -0.01em; }
        .ug-intro p { margin: 0; color: var(--ug-muted); font-size: 13px; line-height: 1.55; }
        .ug-local { margin-left: auto; white-space: nowrap; color: var(--ug-green); font-size: 12px; font-weight: 700; }
        .ug-local i { display: inline-block; width: 7px; height: 7px; margin-right: 6px; border-radius: 50%; background: #25a56d; }

        .ug-layout {
          display: grid; grid-template-columns: minmax(300px, .9fr) minmax(0, 1.3fr);
          gap: 16px; align-items: start;
        }
        .ug-panel { min-width: 0; padding: 20px; border: 1px solid var(--ug-line); border-radius: 18px; background: #fff; }
        .ug-section-title { margin-bottom: 16px; }
        .ug-section-title h3, .ug-results-heading h3 { margin: 0 0 4px; font-size: 16px; font-weight: 750; }
        .ug-section-title p, .ug-results-heading p { margin: 0; color: var(--ug-muted); font-size: 12px; line-height: 1.5; }

        .ug-field { margin-bottom: 16px; min-width: 0; }
        .ug-field > label {
          display: flex; justify-content: space-between; gap: 8px; margin-bottom: 7px;
          color: #3a404c; font-size: 12px; font-weight: 700;
        }
        .ug-field > label span { color: #999faa; font-size: 11px; font-weight: 500; }
        .ug-field input:not([type="checkbox"]), .ug-field select, .ug-row select, .ug-toolbar input, .ug-toolbar select {
          width: 100%; height: 42px; padding: 0 12px; border: 1px solid #e1e4e9; border-radius: 10px;
          background: #fff; color: #303642; font-size: 13px;
        }
        .ug-field input:focus, .ug-field select:focus, .ug-row select:focus {
          border-color: #ff8b60; box-shadow: 0 0 0 3px #ff5a1f1a; outline: none;
        }
        .ug-field > small { display: block; margin-top: 6px; color: #8b919d; font-size: 11px; line-height: 1.5; }
        .ug-sub { display: block; margin-bottom: 5px; color: #8b919d; font-size: 11px; }
        .ug-warn { color: var(--ug-amber) !important; }
        .ug-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .ug-row > div { min-width: 0; }

        .ug-style-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 7px; }
        .ug-style {
          display: flex; flex-direction: column; gap: 3px; min-height: 56px; padding: 9px 10px;
          border: 1px solid #e8eaf0; border-radius: 10px; background: #fff; text-align: left; cursor: pointer;
          transition: border-color .15s ease, background .15s ease;
        }
        .ug-style:hover { border-color: #ffc4ac; }
        .ug-style strong { color: #424956; font-size: 12px; }
        .ug-style span { color: #8b919d; font-size: 10px; line-height: 1.3; }
        .ug-style.selected { border-color: var(--ug-accent); background: #fff8f4; box-shadow: 0 0 0 1px var(--ug-accent) inset; }
        .ug-style.selected strong { color: var(--ug-accent-dark); }

        .ug-switch { position: relative; display: flex; align-items: center; gap: 12px; padding: 9px 0; cursor: pointer; }
        .ug-switch.disabled { opacity: .55; cursor: not-allowed; }
        .ug-switch input { position: absolute; opacity: 0; width: 1px; height: 1px; }
        .ug-switch-track { position: relative; flex: 0 0 38px; height: 22px; border-radius: 20px; background: #d6dae1; transition: background .18s ease; }
        .ug-switch-track::after {
          content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%;
          background: #fff; box-shadow: 0 1px 3px #0003; transition: transform .18s ease;
        }
        .ug-switch input:checked + .ug-switch-track { background: var(--ug-accent); }
        .ug-switch input:checked + .ug-switch-track::after { transform: translateX(16px); }
        .ug-switch input:focus-visible + .ug-switch-track { outline: 2px solid var(--ug-accent); outline-offset: 2px; }
        .ug-switch-text { display: flex; flex-direction: column; font-size: 13px; font-weight: 650; }
        .ug-switch-text small { margin-top: 1px; color: #8a919d; font-size: 11px; font-weight: 500; }

        .ug-advanced { margin-top: 6px; border-top: 1px solid #f0f1f3; padding-top: 4px; }
        .ug-advanced summary {
          padding: 10px 0; color: #4a5260; font-size: 13px; font-weight: 700; cursor: pointer; list-style: none;
        }
        .ug-advanced summary::-webkit-details-marker { display: none; }
        .ug-advanced summary::after { content: "＋"; float: right; color: #9aa0ab; }
        .ug-advanced[open] summary::after { content: "－"; }
        .ug-advanced-body { padding-top: 4px; }
        .ug-segment { display: flex; gap: 4px; padding: 4px; border: 1px solid var(--ug-line); border-radius: 11px; background: var(--ug-bg); }
        .ug-segment button {
          flex: 1; min-height: 34px; border: 0; border-radius: 8px; background: transparent;
          color: #667084; font-size: 12px; font-weight: 700; cursor: pointer;
        }
        .ug-segment button.active { background: #fff; color: var(--ug-accent-dark); box-shadow: 0 1px 4px #1b263514; }
        .ug-segment button:disabled { opacity: .45; cursor: not-allowed; }

        .ug-generate {
          display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; min-height: 48px;
          margin-top: 12px; border: 0; border-radius: 12px; background: var(--ug-accent); color: #fff;
          font-size: 14px; font-weight: 750; cursor: pointer; box-shadow: 0 8px 18px #ff5a1f33;
          transition: background .15s ease, transform .1s ease;
        }
        .ug-generate:hover { background: var(--ug-accent-dark); }
        .ug-generate:active { transform: scale(.99); }
        .ug-note { margin: 10px 0 0; color: #9298a3; font-size: 11px; text-align: center; }

        .ug-results-heading { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 14px; }
        .ug-count { flex: 0 0 auto; padding: 6px 10px; border-radius: 20px; background: var(--ug-accent-soft); color: #e95320; font-size: 11px; font-weight: 750; }
        .ug-tabs { display: flex; gap: 18px; margin-bottom: 12px; border-bottom: 1px solid var(--ug-line); }
        .ug-tabs button {
          position: relative; padding: 10px 1px; border: 0; background: transparent;
          color: #858b97; font-size: 12px; font-weight: 700; cursor: pointer;
        }
        .ug-tabs button.active { color: #e95320; }
        .ug-tabs button.active::after { content: ""; position: absolute; right: 0; bottom: -1px; left: 0; height: 2px; background: var(--ug-accent); }

        .ug-toolbar { display: flex; gap: 8px; margin-bottom: 6px; }
        .ug-toolbar input { flex: 1; min-width: 0; height: 38px; font-size: 12px; }
        .ug-toolbar select { width: auto; height: 38px; font-size: 12px; }

        .ug-list { display: flex; flex-direction: column; max-height: 560px; overflow-y: auto; }
        .ug-item { display: flex; align-items: center; gap: 9px; min-width: 0; min-height: 50px; border-bottom: 1px solid #f0f1f3; }
        .ug-username { flex: 1; min-width: 0; overflow-wrap: anywhere; color: #303642; font-size: 14px; font-weight: 650; }
        .ug-length { flex: 0 0 auto; padding: 2px 7px; border-radius: 10px; background: #f1f2f5; color: #7d8491; font-size: 10px; font-weight: 700; font-variant-numeric: tabular-nums; }
        .ug-star { width: 32px; height: 32px; border: 0; border-radius: 8px; background: transparent; color: #a3a8b2; font-size: 20px; cursor: pointer; }
        .ug-star:hover { background: var(--ug-bg); }
        .ug-star.saved { color: #ed9a25; }
        .ug-copy, .ug-check {
          display: inline-flex; align-items: center; justify-content: center; min-width: 50px; height: 30px; padding: 0 9px;
          border: 1px solid #e5e7eb; border-radius: 8px; background: #fff; color: #626a77;
          font-size: 11px; font-weight: 700; text-decoration: none; cursor: pointer; white-space: nowrap;
          transition: border-color .15s ease, color .15s ease;
        }
        .ug-copy:hover, .ug-check:hover { border-color: #ffb094; color: #e95320; }

        .ug-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
        .ug-primary, .ug-secondary, .ug-stop {
          display: inline-flex; align-items: center; justify-content: center; min-height: 40px; padding: 0 14px;
          border: 1px solid transparent; border-radius: 10px; font-size: 12px; font-weight: 750; cursor: pointer;
          transition: background .15s ease, border-color .15s ease, transform .1s ease;
        }
        .ug-primary:active, .ug-secondary:active, .ug-stop:active { transform: scale(.98); }
        .ug-primary { background: var(--ug-accent); color: #fff; }
        .ug-primary:hover { background: var(--ug-accent-dark); }
        .ug-secondary { background: #fff; color: #4a5260; border-color: #dfe3e9; }
        .ug-secondary:hover:not(:disabled) { border-color: #c9ced7; background: var(--ug-bg); }
        .ug-secondary:disabled { opacity: .5; cursor: not-allowed; }
        .ug-secondary.danger { color: var(--ug-red); }
        .ug-stop { background: var(--ug-red-soft); color: var(--ug-red); border-color: #ffd9d0; }
        .ug-hint { margin: 12px 0 0; color: #8b919d; font-size: 11px; line-height: 1.55; }

        .ug-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 320px; padding: 25px; text-align: center; }
        .ug-empty-icon {
          display: grid; place-items: center; width: 60px; height: 60px; margin-bottom: 14px;
          border-radius: 18px; background: var(--ug-accent-soft); color: var(--ug-accent); font-size: 28px;
        }
        .ug-empty strong { color: #3b414d; font-size: 14px; }
        .ug-empty p { max-width: 280px; margin: 7px 0 14px; color: #8b919d; font-size: 12px; line-height: 1.6; }
        .ug-empty button {
          min-height: 38px; padding: 0 14px; border: 1px solid #e5e7eb; border-radius: 10px;
          background: #fff; color: #e95320; font-size: 12px; font-weight: 700; cursor: pointer;
        }
        .ug-empty button:hover { border-color: #ffb094; }

        .ug-disclaimer { display: flex; gap: 10px; margin-top: 16px; padding: 14px 16px; border: 1px solid var(--ug-line); border-radius: 14px; background: #fafbfc; }
        .ug-disclaimer span { color: #858b97; font-size: 15px; }
        .ug-disclaimer p { margin: 0; color: #777f8c; font-size: 11px; line-height: 1.6; }

        .ug-modal-backdrop {
          position: fixed; inset: 0; z-index: 1000; display: grid; place-items: center; padding: 18px;
          background: #0f131a80; backdrop-filter: blur(3px); animation: ug-fade .15s ease;
        }
        .ug-modal { width: 100%; max-width: 400px; padding: 22px; border-radius: 18px; background: #fff; box-shadow: 0 24px 60px #0f131a40; animation: ug-pop .18s ease; }
        .ug-modal h4 { margin: 0 0 8px; font-size: 17px; font-weight: 750; }
        .ug-modal p { margin: 0 0 18px; color: var(--ug-muted); font-size: 13px; line-height: 1.6; }
        .ug-modal-actions { display: flex; justify-content: flex-end; gap: 9px; }
        @keyframes ug-fade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes ug-pop { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: none; } }
        .ug-toast {
          position: fixed; left: 50%; bottom: 24px; z-index: 1100; max-width: calc(100vw - 32px);
          padding: 11px 18px; transform: translateX(-50%); border-radius: 12px; background: #1d212b;
          color: #fff; font-size: 13px; font-weight: 650; box-shadow: 0 12px 30px #0f131a40;
          animation: ug-toast-in .2s ease;
        }
        .ug-toast.ok { border-left: 4px solid #3ecf8e; }
        .ug-toast.error { border-left: 4px solid #ff6b57; }
        .ug-toast.info { border-left: 4px solid #6aa7ff; }
        @keyframes ug-toast-in { from { opacity: 0; transform: translate(-50%, 10px); } to { opacity: 1; transform: translate(-50%, 0); } }

        @media (min-width: 821px) and (min-height: 640px) {
          .ug-results {
            position: sticky;
            top: 16px;
            display: flex;
            flex-direction: column;
            max-height: calc(100vh - 32px);
          }
          .ug-results > * { flex-shrink: 0; }
          .ug-results > .ug-list { flex: 1 1 auto; flex-shrink: 1; min-height: 0; max-height: none; }
        }
        @media (max-width: 820px) {
          .ug-layout { grid-template-columns: 1fr; }
          .ug-local { display: none; }
        }
        @media (max-width: 480px) {
          .ug-intro { align-items: flex-start; padding: 15px; }
          .ug-intro-icon { width: 42px; height: 42px; flex-basis: 42px; font-size: 22px; }
          .ug-intro h2 { font-size: 16px; }
          .ug-intro p { font-size: 12px; }
          .ug-panel { padding: 14px; }
          .ug-style-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .ug-row { grid-template-columns: 1fr; }
          .ug-item { flex-wrap: wrap; padding: 8px 0; }
          .ug-username { flex-basis: 100%; }
          .ug-actions > button { flex: 1 1 calc(50% - 8px); }
          .ug-modal-actions { flex-direction: column-reverse; }
          .ug-modal-actions > * { width: 100%; }
        }
        @media (prefers-reduced-motion: reduce) {
          .ug-modal, .ug-modal-backdrop, .ug-toast { animation: none; }
        }
      `}</style>
    </ToolShell>
  );
}