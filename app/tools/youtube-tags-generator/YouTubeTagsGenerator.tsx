"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import ToolShell from "../ToolShell";

/* ==========================================================================
   Constants & types
   ========================================================================== */

const CHAR_LIMIT = 500;
const STORAGE_KEY = "youtube-tags-generator.v2";

type CaseStyle = "lower" | "title" | "raw";
type SortMode = "relevance" | "custom" | "az" | "za" | "length-asc" | "length-desc";
type TagSource = "topic" | "title" | "keyword" | "modifier" | "longtail" | "word" | "manual" | "import";

type TagItem = {
  id: string;
  text: string;
  score: number;
  source: TagSource;
};

type Settings = {
  preset: string;
  customMods: string;
  targetCount: number;
  maxLen: number;
  caseStyle: CaseStyle;
  sortMode: SortMode;
  includeModifiers: boolean;
  includeLongTail: boolean;
  includeSingleWords: boolean;
  includeYear: boolean;
  avoidSimilar: boolean;
};

const DEFAULT_SETTINGS: Settings = {
  preset: "General",
  customMods: "how to, tips, guide, review, for beginners",
  targetCount: 20,
  maxLen: 40,
  caseStyle: "lower",
  sortMode: "relevance",
  includeModifiers: true,
  includeLongTail: true,
  includeSingleWords: true,
  includeYear: false,
  avoidSimilar: true,
};

const PRESETS: Record<string, string[]> = {
  General: [
    "how to", "tutorial", "tips", "guide", "explained", "for beginners", "ideas", "review",
    "step by step", "best", "easy", "free", "quick", "complete", "mistakes to avoid", "hacks",
  ],
  "Tech & Gadgets": [
    "review", "unboxing", "setup", "how to", "tips", "comparison", "buying guide", "budget",
    "best", "tested", "explained", "for beginners", "hidden features", "troubleshooting", "vs",
  ],
  Gaming: [
    "gameplay", "walkthrough", "tips", "guide", "best build", "tutorial", "no commentary",
    "speedrun", "boss fight", "beginner guide", "tricks", "settings", "review", "update",
  ],
  "Beauty & Fashion": [
    "makeup tutorial", "skincare routine", "get ready with me", "haul", "review", "dupes",
    "for beginners", "tips", "hacks", "everyday look", "product review", "how to",
  ],
  "Fitness & Health": [
    "workout", "routine", "for beginners", "home workout", "no equipment", "tips", "diet",
    "weight loss", "form guide", "challenge", "stretch", "mobility",
  ],
  "Food & Cooking": [
    "recipe", "easy recipe", "how to cook", "meal prep", "for beginners", "quick meals",
    "budget", "tasty", "homemade", "tips", "kitchen hacks", "baking",
  ],
  "Finance & Business": [
    "explained", "for beginners", "guide", "tips", "strategy", "passive income", "investing",
    "budgeting", "step by step", "mistakes", "case study", "how to",
  ],
  Education: [
    "explained", "lesson", "tutorial", "for beginners", "crash course", "study tips",
    "exam prep", "examples", "step by step", "summary", "revision", "notes",
  ],
  "DIY & Crafts": [
    "diy", "tutorial", "how to make", "ideas", "for beginners", "cheap", "upcycle",
    "step by step", "tools", "hacks", "easy", "handmade",
  ],
  "Vlog & Lifestyle": [
    "vlog", "day in the life", "routine", "morning routine", "travel", "storytime", "q&a",
    "habits", "productivity", "minimalism", "tips",
  ],
  Music: [
    "cover", "tutorial", "how to play", "chords", "for beginners", "lesson", "beat",
    "remix", "lyrics", "reaction", "tips", "practice",
  ],
  Travel: [
    "travel guide", "vlog", "itinerary", "budget travel", "things to do", "tips",
    "hidden gems", "solo travel", "packing", "review", "best time to visit",
  ],
  "Custom (my own)": [],
};

const CASE_OPTIONS: { value: CaseStyle; label: string }[] = [
  { value: "lower", label: "lowercase" },
  { value: "title", label: "Title Case" },
  { value: "raw", label: "As typed" },
];

/* ==========================================================================
   Helpers
   ========================================================================== */

let seq = 0;
const uid = () => `t${Date.now().toString(36)}${(seq++).toString(36)}`;

const normalize = (value: string) => value.trim().replace(/\s+/g, " ");

const splitKeywords = (text: string) =>
  text
    .split(/[,\n;]/)
    .map((v) => normalize(v))
    .filter(Boolean);

const uniqCi = (items: string[]) => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const value = normalize(raw);
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
};

const applyCase = (value: string, style: CaseStyle) => {
  if (style === "lower") return value.toLowerCase();
  if (style === "title") return value.replace(/(^|\s)(\S)/g, (_m, sp: string, ch: string) => sp + ch.toUpperCase());
  return value;
};

const clampScore = (n: number) => Math.max(1, Math.min(100, Math.round(n)));

const refineScore = (text: string, base: number, mainTopic: string) => {
  let score = base;
  const len = text.length;
  if (len >= 12 && len <= 32) score += 6;
  else if (len < 8) score -= 6;
  else if (len > 42) score -= 10;
  if (mainTopic && text.toLowerCase().includes(mainTopic.toLowerCase())) score += 5;
  return clampScore(score);
};

const normalizeForCompare = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, "");

const isSimilar = (a: string, b: string) => {
  const na = normalizeForCompare(a);
  const nb = normalizeForCompare(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const [short, long] = na.length <= nb.length ? [na, nb] : [nb, na];
  return short.length >= 6 && long.includes(short);
};

const sortTags = (list: TagItem[], mode: SortMode): TagItem[] => {
  const copy = [...list];
  switch (mode) {
    case "az":
      return copy.sort((a, b) => a.text.localeCompare(b.text));
    case "za":
      return copy.sort((a, b) => b.text.localeCompare(a.text));
    case "length-asc":
      return copy.sort((a, b) => a.text.length - b.text.length || a.text.localeCompare(b.text));
    case "length-desc":
      return copy.sort((a, b) => b.text.length - a.text.length || a.text.localeCompare(b.text));
    case "relevance":
      return copy.sort((a, b) => b.score - a.score || a.text.length - b.text.length);
    default:
      return copy;
  }
};

const tierOf = (score: number) => (score >= 80 ? "hi" : score >= 60 ? "mid" : "lo");

/* ==========================================================================
   Small UI pieces
   ========================================================================== */

function Switch({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`ytg-switch${checked ? " is-on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span className="ytg-switch-track">
        <span className="ytg-switch-knob" />
      </span>
      <span className="ytg-switch-label">
        {label}
        {hint ? <em>{hint}</em> : null}
      </span>
    </button>
  );
}

/* ==========================================================================
   Component
   ========================================================================== */

export default function YouTubeTagsGenerator() {
  /* ------------------------------- state ------------------------------- */
  const [topic, setTopic] = useState("");
  const [title, setTitle] = useState("");
  const [keywordText, setKeywordText] = useState("");
  const [tags, setTags] = useState<TagItem[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [history, setHistory] = useState<TagItem[][]>([]);

  const [customTag, setCustomTag] = useState("");
  const [bulkText, setBulkText] = useState("");
  const [showBulk, setShowBulk] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [search, setSearch] = useState("");

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);

  const [toast, setToast] = useState<{ type: "ok" | "err" | "info"; msg: string } | null>(null);
  const [hydrated, setHydrated] = useState(false);

  /* ------------------------------ utilities ---------------------------- */
  const notify = useCallback((type: "ok" | "err" | "info", msg: string) => {
    setToast({ type, msg });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  }, []);

  const fmt = useCallback((text: string) => applyCase(text, settings.caseStyle), [settings.caseStyle]);

  const snapshot = useCallback(() => {
    setHistory((current) => [...current.slice(-24), tags.map((tag) => ({ ...tag }))]);
  }, [tags]);

  /* ---------------------------- persistence ---------------------------- */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const data = JSON.parse(raw) as Record<string, unknown>;
        if (typeof data.topic === "string") setTopic(data.topic);
        if (typeof data.title === "string") setTitle(data.title);
        if (typeof data.keywordText === "string") setKeywordText(data.keywordText);
        if (Array.isArray(data.tags)) {
          const restored = (data.tags as unknown[])
            .map((entry) => {
              if (!entry || typeof entry !== "object") return null;
              const item = entry as Record<string, unknown>;
              if (typeof item.text !== "string" || !item.text.trim()) return null;
              return {
                id: typeof item.id === "string" ? item.id : uid(),
                text: normalize(item.text),
                score: typeof item.score === "number" ? clampScore(item.score) : 70,
                source: (typeof item.source === "string" ? item.source : "manual") as TagSource,
              } satisfies TagItem;
            })
            .filter((entry): entry is TagItem => Boolean(entry));
          setTags(restored);
        }
        if (data.settings && typeof data.settings === "object") {
          setSettings({ ...DEFAULT_SETTINGS, ...(data.settings as Partial<Settings>) });
        }
      }
    } catch {
      /* ignore corrupt storage */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ topic, title, keywordText, tags, settings })
      );
    } catch {
      /* storage full / blocked */
    }
  }, [hydrated, topic, title, keywordText, tags, settings]);

  /* --------------------------- derived values -------------------------- */
  const totalCharacters = useMemo(() => tags.map((tag) => fmt(tag.text)).join(", ").length, [tags, fmt]);

  const remaining = Math.max(0, CHAR_LIMIT - totalCharacters);

  const averageLength = useMemo(() => {
    if (!tags.length) return 0;
    const total = tags.reduce((sum, tag) => sum + fmt(tag.text).length, 0);
    return Math.round(total / tags.length);
  }, [tags, fmt]);

  const filteredTags = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return tags;
    return tags.filter((tag) => fmt(tag.text).toLowerCase().includes(query));
  }, [tags, search, fmt]);

  const hashtags = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const tag of tags) {
      const words = fmt(tag.text)
        .replace(/[^A-Za-z0-9\s]/g, " ")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (!words.length) continue;
      const body =
        words.length === 1
          ? words[0].toLowerCase()
          : words.map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()).join("");
      if (body.length < 2 || body.length > 40) continue;
      const hashtag = `#${body}`;
      const key = hashtag.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(hashtag);
      if (out.length >= 5) break;
    }
    return out;
  }, [tags, fmt]);

  /* ------------------------------ sorting ------------------------------ */
  useEffect(() => {
    if (settings.sortMode === "custom") return;
    setTags((current) => sortTags(current, settings.sortMode));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.sortMode]);

  /* ----------------------------- generation ---------------------------- */
  const generate = useCallback(() => {
    const mainTopic = normalize(topic);
    if (!mainTopic) {
      notify("err", "Add a main topic first — it seeds every suggestion.");
      return;
    }
    if (mainTopic.length < 3) {
      notify("err", "Main topic needs at least 3 characters.");
      return;
    }

    const titlePhrase = normalize(title);
    const keywords = splitKeywords(keywordText);

    const basePool =
      settings.preset === "Custom (my own)"
        ? splitKeywords(settings.customMods)
        : PRESETS[settings.preset] ?? PRESETS.General;

    const pool = [...basePool];
    if (settings.includeYear) pool.push(String(new Date().getFullYear()));

    const candidates = new Map<string, TagItem>();

    const push = (raw: string, score: number, source: TagSource) => {
      const text = normalize(raw);
      if (!text) return;
      const formatted = applyCase(text, settings.caseStyle);
      if (formatted.length < 3 || formatted.length > settings.maxLen) return;
      if (!/[a-z0-9]/i.test(formatted)) return;
      const key = formatted.toLowerCase();
      const existing = candidates.get(key);
      if (existing) {
        if (score > existing.score) {
          existing.score = clampScore(score);
          existing.source = source;
        }
        return;
      }
      candidates.set(key, { id: uid(), text, score: clampScore(score), source });
    };

    const seeds: { text: string; source: TagSource; weight: number }[] = [
      { text: mainTopic, source: "topic", weight: 100 },
    ];
    if (titlePhrase && titlePhrase.toLowerCase() !== mainTopic.toLowerCase()) {
      seeds.push({ text: titlePhrase, source: "title", weight: 95 });
    }
    keywords.forEach((keyword) => {
      if (!seeds.some((seed) => seed.text.toLowerCase() === keyword.toLowerCase())) {
        seeds.push({ text: keyword, source: "keyword", weight: 90 });
      }
    });

    seeds.forEach((seed, seedIndex) => {
      push(seed.text, seed.weight - seedIndex * 0.6, seed.source);
      if (settings.includeModifiers) {
        pool.forEach((modifier, index) =>
          push(`${modifier} ${seed.text}`, 72 - index * 0.5 - seedIndex * 0.4, "modifier")
        );
      }
      if (settings.includeLongTail) {
        pool.slice(0, 12).forEach((modifier, index) =>
          push(`${seed.text} ${modifier}`, 64 - index * 0.5 - seedIndex * 0.4, "longtail")
        );
      }
    });

    if (settings.includeSingleWords) {
      const words = uniqCi([
        ...mainTopic.split(/\s+/),
        ...keywords.flatMap((keyword) => keyword.split(/\s+/)),
      ]).filter((word) => word.length > 2);
      words.forEach((word, index) => push(word, 50 - index, "word"));
    }

    const ranked = [...candidates.values()]
      .map((tag) => ({ ...tag, score: refineScore(tag.text, tag.score, mainTopic) }))
      .sort((a, b) => b.score - a.score || a.text.length - b.text.length);

    const picked: TagItem[] = [];
    let used = 0;

    for (const candidate of ranked) {
      if (picked.length >= settings.targetCount) break;
      const formatted = applyCase(candidate.text, settings.caseStyle);
      if (
        settings.avoidSimilar &&
        picked.some((existing) => isSimilar(applyCase(existing.text, settings.caseStyle), formatted))
      ) {
        continue;
      }
      const cost = (picked.length ? 2 : 0) + formatted.length;
      if (used + cost > CHAR_LIMIT) continue;
      picked.push(candidate);
      used += cost;
    }

    if (!picked.length) {
      notify("err", "No tags fit your filters. Loosen max length or similarity settings.");
      return;
    }

    snapshot();
    setTags(sortTags(picked, settings.sortMode === "custom" ? "relevance" : settings.sortMode));
    notify("ok", `${picked.length} tags drafted · ${used}/${CHAR_LIMIT} characters used.`);
  }, [topic, title, keywordText, settings, notify, snapshot]);

  /* --------------------------- keyboard shortcut ----------------------- */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        generate();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [generate]);

  /* ------------------------------ mutations ---------------------------- */
  const addTag = useCallback(
    (raw?: string) => {
      const source = raw ?? customTag;
      const text = normalize(source);
      if (!text) {
        notify("err", "Type a tag first.");
        return;
      }
      const formatted = applyCase(text, settings.caseStyle);
      if (formatted.length > settings.maxLen) {
        notify("err", `That tag is ${formatted.length} characters — the max is ${settings.maxLen}.`);
        return;
      }
      if (
        tags.some((tag) => applyCase(tag.text, settings.caseStyle).toLowerCase() === formatted.toLowerCase())
      ) {
        notify("err", "That tag is already in your list.");
        return;
      }
      const cost = (tags.length ? 2 : 0) + formatted.length;
      if (totalCharacters + cost > CHAR_LIMIT) {
        notify("err", `Only ${CHAR_LIMIT - totalCharacters} characters left in the 500-character field.`);
        return;
      }
      snapshot();
      setTags((current) => [...current, { id: uid(), text, score: 90, source: "manual" }]);
      if (!raw) setCustomTag("");
      notify("ok", "Tag added.");
    },
    [customTag, settings.caseStyle, settings.maxLen, tags, totalCharacters, notify, snapshot]
  );

  const addBulk = useCallback(() => {
    const items = splitKeywords(bulkText);
    if (!items.length) {
      notify("err", "Paste some tags first.");
      return;
    }
    const next = [...tags];
    let used = totalCharacters;
    let added = 0;
    let skipped = 0;

    for (const item of items) {
      const text = normalize(item);
      const formatted = applyCase(text, settings.caseStyle);
      if (!formatted || formatted.length > settings.maxLen) {
        skipped += 1;
        continue;
      }
      if (next.some((tag) => applyCase(tag.text, settings.caseStyle).toLowerCase() === formatted.toLowerCase())) {
        skipped += 1;
        continue;
      }
      const cost = (next.length ? 2 : 0) + formatted.length;
      if (used + cost > CHAR_LIMIT) {
        skipped += 1;
        continue;
      }
      next.push({ id: uid(), text, score: 85, source: "import" });
      used += cost;
      added += 1;
    }

    if (!added) {
      notify("err", "Nothing new could be added — duplicates or limits reached.");
      return;
    }
    snapshot();
    setTags(next);
    setBulkText("");
    notify("ok", `${added} added${skipped ? ` · ${skipped} skipped` : ""}.`);
  }, [bulkText, tags, totalCharacters, settings.caseStyle, settings.maxLen, notify, snapshot]);

  const removeTag = useCallback(
    (id: string) => {
      snapshot();
      setTags((current) => current.filter((tag) => tag.id !== id));
      if (editingId === id) setEditingId(null);
    },
    [snapshot, editingId]
  );

  const clearAll = useCallback(() => {
    if (!tags.length) return;
    snapshot();
    setTags([]);
    setSearch("");
    notify("info", "Tag list cleared. Undo is available.");
  }, [tags.length, snapshot, notify]);

  const undo = useCallback(() => {
    setHistory((current) => {
      if (!current.length) return current;
      const previous = current[current.length - 1];
      setTags(previous);
      notify("info", "Last change undone.");
      return current.slice(0, -1);
    });
  }, [notify]);

  const moveTag = useCallback((fromId: string, toId: string) => {
    setTags((current) => {
      const from = current.findIndex((tag) => tag.id === fromId);
      const to = current.findIndex((tag) => tag.id === toId);
      if (from < 0 || to < 0 || from === to) return current;
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
    setSettings((current) => (current.sortMode === "custom" ? current : { ...current, sortMode: "custom" }));
  }, []);

  const startEdit = useCallback((tag: TagItem) => {
    setEditingId(tag.id);
    setEditValue(tag.text);
  }, []);

  const commitEdit = useCallback(() => {
    if (!editingId) return;
    const text = normalize(editValue);
    const current = tags.find((tag) => tag.id === editingId);
    setEditingId(null);
    if (!current) return;
    if (!text) {
      setTags((prev) => prev.filter((tag) => tag.id !== current.id));
      notify("info", "Empty tag removed.");
      return;
    }
    const formatted = applyCase(text, settings.caseStyle);
    if (formatted.length > settings.maxLen) {
      notify("err", `Max ${settings.maxLen} characters per tag.`);
      return;
    }
    if (
      tags.some(
        (tag) =>
          tag.id !== current.id &&
          applyCase(tag.text, settings.caseStyle).toLowerCase() === formatted.toLowerCase()
      )
    ) {
      notify("err", "Another tag already matches that.");
      return;
    }
    setTags((prev) => prev.map((tag) => (tag.id === current.id ? { ...tag, text } : tag)));
  }, [editingId, editValue, tags, settings.caseStyle, settings.maxLen, notify]);

  /* ------------------------------ clipboard ---------------------------- */
  const copyText = useCallback(
    async (value: string, successMessage: string) => {
      if (!value) {
        notify("err", "Nothing to copy yet.");
        return;
      }
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(value);
        } else {
          const area = document.createElement("textarea");
          area.value = value;
          area.style.position = "fixed";
          area.style.opacity = "0";
          document.body.appendChild(area);
          area.select();
          document.execCommand("copy");
          document.body.removeChild(area);
        }
        notify("ok", successMessage);
      } catch {
        notify("err", "Clipboard is blocked in this browser. Use Download instead.");
      }
    },
    [notify]
  );

  const copyTags = useCallback(() => {
    if (!tags.length) {
      notify("err", "Generate or add at least one tag first.");
      return;
    }
    void copyText(tags.map((tag) => fmt(tag.text)).join(", "), "Comma-separated tags copied.");
  }, [tags, fmt, copyText, notify]);

  const copyHashtags = useCallback(() => {
    if (!hashtags.length) {
      notify("err", "No hashtag-friendly tags yet.");
      return;
    }
    void copyText(hashtags.join(" "), "Hashtags copied.");
  }, [hashtags, copyText, notify]);

  /* ------------------------------ downloads ---------------------------- */
  const downloadFile = useCallback((filename: string, content: string, type: string) => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  const download = useCallback(
    (format: "txt" | "csv" | "json") => {
      if (!tags.length) {
        notify("err", "Generate or add at least one tag first.");
        return;
      }
      const formatted = tags.map((tag) => fmt(tag.text));
      if (format === "txt") {
        downloadFile("youtube-tags.txt", formatted.join(", "), "text/plain;charset=utf-8");
      } else if (format === "csv") {
        const rows = [
          "tag,score,source",
          ...tags.map((tag, index) => `"${formatted[index].replace(/"/g, '""')}",${tag.score},${tag.source}`),
        ];
        downloadFile("youtube-tags.csv", rows.join("\n"), "text/csv;charset=utf-8");
      } else {
        const payload = {
          generatedAt: new Date().toISOString(),
          topic,
          title,
          keywords: splitKeywords(keywordText),
          charactersUsed: totalCharacters,
          characterLimit: CHAR_LIMIT,
          hashtags,
          tags: tags.map((tag, index) => ({
            tag: formatted[index],
            score: tag.score,
            source: tag.source,
          })),
        };
        downloadFile("youtube-tags.json", JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
      }
      notify("ok", `Downloaded .${format} file.`);
    },
    [tags, fmt, topic, title, keywordText, totalCharacters, hashtags, downloadFile, notify]
  );

  /* -------------------------------- reset ------------------------------ */
  const reset = useCallback(() => {
    setTopic("");
    setTitle("");
    setKeywordText("");
    setTags([]);
    setSettings(DEFAULT_SETTINGS);
    setHistory([]);
    setCustomTag("");
    setBulkText("");
    setShowBulk(false);
    setShowAdvanced(false);
    setSearch("");
    setEditingId(null);
    setDragId(null);
    setToast(null);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  /* -------------------------------- render ----------------------------- */
  return (
    <ToolShell title="YouTube Tags Generator" onReset={reset} wide>
      <style>{CSS}</style>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div>
            <span className="suite-eyebrow">YOUTUBE TAGS · VIDEO METADATA DRAFT</span>
            <p>
              Build a starting tag list from your topic, title and keywords, then score, edit and export
              it. Everything runs locally in your browser.
            </p>
          </div>
          <span className="suite-local-badge">Runs locally · no ranking promises</span>
        </div>

        <div className="ytg">
          <div className="ytg-grid">
            {/* ------------------------------ LEFT ------------------------------ */}
            <section className="ytg-card">
              <h3>Describe your video</h3>
              <p className="ytg-sub">Accurate seeds produce accurate drafts. Be specific.</p>

              <label className="ytg-field">
                <span>
                  Main topic <b className="ytg-req">required</b>
                </span>
                <input
                  className="ytg-input"
                  value={topic}
                  maxLength={120}
                  onChange={(event) => setTopic(event.target.value)}
                  placeholder="e.g. beginner watercolor painting"
                />
              </label>

              <label className="ytg-field">
                <span>
                  Video title <em className="ytg-count">{title.length}/120</em>
                </span>
                <input
                  className="ytg-input"
                  value={title}
                  maxLength={120}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Your working title"
                />
              </label>

              <label className="ytg-field">
                <span>
                  Related keywords <em className="ytg-count">comma, semicolon or new line</em>
                </span>
                <textarea
                  className="ytg-textarea"
                  rows={4}
                  value={keywordText}
                  onChange={(event) => setKeywordText(event.target.value)}
                  placeholder={"beginner painting, watercolor supplies\nwatercolor techniques"}
                  aria-describedby="ytg-keyword-help"
                />
              </label>
              <p id="ytg-keyword-help" className="ytg-help">
                Each keyword becomes a seed. Modifiers such as “how to”, “tips” or “for beginners” are
                combined with them automatically.
              </p>

              <label className="ytg-field">
                <span>Niche preset</span>
                <select
                  className="ytg-select"
                  value={settings.preset}
                  onChange={(event) => update({ preset: event.target.value })}
                >
                  {Object.keys(PRESETS).map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>

              {settings.preset === "Custom (my own)" && (
                <label className="ytg-field">
                  <span>Your modifiers</span>
                  <textarea
                    className="ytg-textarea"
                    rows={3}
                    value={settings.customMods}
                    onChange={(event) => update({ customMods: event.target.value })}
                    placeholder="how to, tips, guide, review, for beginners"
                  />
                </label>
              )}

              <button
                type="button"
                className="ytg-adv-toggle"
                aria-expanded={showAdvanced}
                onClick={() => setShowAdvanced((value) => !value)}
              >
                <span>Advanced options</span>
                <span className={`ytg-caret${showAdvanced ? " is-open" : ""}`} aria-hidden="true">
                  ▾
                </span>
              </button>

              {showAdvanced && (
                <div className="ytg-adv">
                  <div className="ytg-adv-row">
                    <div className="ytg-adv-head">
                      <span>Target tag count</span>
                      <b>{settings.targetCount}</b>
                    </div>
                    <input
                      type="range"
                      className="ytg-range"
                      min={5}
                      max={50}
                      step={1}
                      value={settings.targetCount}
                      onChange={(event) => update({ targetCount: Number(event.target.value) })}
                    />
                  </div>

                  <div className="ytg-adv-row">
                    <div className="ytg-adv-head">
                      <span>Max tag length</span>
                      <b>{settings.maxLen} chars</b>
                    </div>
                    <input
                      type="range"
                      className="ytg-range"
                      min={10}
                      max={60}
                      step={1}
                      value={settings.maxLen}
                      onChange={(event) => update({ maxLen: Number(event.target.value) })}
                    />
                  </div>

                  <div className="ytg-adv-row">
                    <div className="ytg-adv-head">
                      <span>Case style</span>
                    </div>
                    <div className="ytg-seg">
                      {CASE_OPTIONS.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          className={settings.caseStyle === option.value ? "is-active" : ""}
                          onClick={() => update({ caseStyle: option.value })}
                        >
                          {option.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="ytg-adv-row">
                    <div className="ytg-adv-head">
                      <span>Sort order</span>
                    </div>
                    <select
                      className="ytg-select"
                      value={settings.sortMode}
                      onChange={(event) => update({ sortMode: event.target.value as SortMode })}
                    >
                      <option value="relevance">Relevance (best first)</option>
                      <option value="custom">Custom (drag to reorder)</option>
                      <option value="az">A → Z</option>
                      <option value="za">Z → A</option>
                      <option value="length-asc">Shortest first</option>
                      <option value="length-desc">Longest first</option>
                    </select>
                  </div>

                  <div className="ytg-switches">
                    <Switch
                      checked={settings.includeModifiers}
                      onChange={(value) => update({ includeModifiers: value })}
                      label="Prefix modifiers"
                      hint="how to · tips · guide"
                    />
                    <Switch
                      checked={settings.includeLongTail}
                      onChange={(value) => update({ includeLongTail: value })}
                      label="Long-tail phrases"
                      hint="topic + modifier"
                    />
                    <Switch
                      checked={settings.includeSingleWords}
                      onChange={(value) => update({ includeSingleWords: value })}
                      label="Single words"
                      hint="short broad tags"
                    />
                    <Switch
                      checked={settings.includeYear}
                      onChange={(value) => update({ includeYear: value })}
                      label="Include current year"
                      hint={String(new Date().getFullYear())}
                    />
                    <Switch
                      checked={settings.avoidSimilar}
                      onChange={(value) => update({ avoidSimilar: value })}
                      label="Avoid near-duplicates"
                      hint="filters overlapping tags"
                    />
                  </div>
                </div>
              )}

              <button type="button" className="ytg-btn ytg-btn-primary ytg-generate" onClick={generate}>
                <span>Generate tags</span>
                <kbd>Ctrl/⌘ + ↵</kbd>
              </button>
            </section>

            {/* ------------------------------ RIGHT ----------------------------- */}
            <section className="ytg-card">
              <div className="ytg-out-head">
                <div>
                  <h3>Tag list</h3>
                  <p className="ytg-sub">
                    {tags.length} tags · {totalCharacters}/{CHAR_LIMIT} characters
                  </p>
                </div>
                <span className={`ytg-pill${totalCharacters > CHAR_LIMIT ? " is-over" : ""}`}>
                  {remaining} left
                </span>
              </div>

              <div className="ytg-stats">
                <div className="ytg-stat">
                  <b>{tags.length}</b>
                  <span>Tags</span>
                </div>
                <div className="ytg-stat">
                  <b>{totalCharacters}</b>
                  <span>Characters</span>
                </div>
                <div className="ytg-stat">
                  <b>{remaining}</b>
                  <span>Remaining</span>
                </div>
                <div className="ytg-stat">
                  <b>{averageLength}</b>
                  <span>Avg length</span>
                </div>
              </div>

              <div
                className="ytg-bar"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={CHAR_LIMIT}
                aria-valuenow={Math.min(totalCharacters, CHAR_LIMIT)}
                aria-label="Tag characters used"
              >
                <span style={{ width: `${Math.min(100, (totalCharacters / CHAR_LIMIT) * 100)}%` }} />
              </div>

              <div className="ytg-toolbar">
                <input
                  className="ytg-input ytg-search"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Filter tags…"
                  aria-label="Filter tags"
                />
                <span className="ytg-toolbar-count">
                  {filteredTags.length}/{tags.length}
                </span>
              </div>

              {filteredTags.length ? (
                <div className="ytg-chips" aria-label="Generated tags">
                  {filteredTags.map((tag) => {
                    const label = fmt(tag.text);
                    return (
                      <div
                        key={tag.id}
                        className={`ytg-chip${dragId === tag.id ? " is-drag" : ""}`}
                        draggable={editingId !== tag.id}
                        onDragStart={() => setDragId(tag.id)}
                        onDragEnd={() => setDragId(null)}
                        onDragOver={(event) => event.preventDefault()}
                        onDrop={(event) => {
                          event.preventDefault();
                          if (dragId) moveTag(dragId, tag.id);
                          setDragId(null);
                        }}
                      >
                        <span className="ytg-chip-grip" aria-hidden="true">
                          ⠿
                        </span>
                        {editingId === tag.id ? (
                          <input
                            autoFocus
                            value={editValue}
                            onChange={(event) => setEditValue(event.target.value)}
                            onBlur={commitEdit}
                            onKeyDown={(event) => {
                              if (event.key === "Enter") {
                                event.preventDefault();
                                commitEdit();
                              }
                              if (event.key === "Escape") setEditingId(null);
                            }}
                            aria-label={`Edit ${label}`}
                          />
                        ) : (
                          <button
                            type="button"
                            className="ytg-chip-text"
                            title="Click to edit"
                            onClick={() => startEdit(tag)}
                          >
                            {label}
                          </button>
                        )}
                        <span
                          className={`ytg-dot is-${tierOf(tag.score)}`}
                          title={`Relevance ${tag.score}/100`}
                        />
                        <button
                          type="button"
                          className="ytg-chip-x"
                          aria-label={`Remove ${label}`}
                          onClick={() => removeTag(tag.id)}
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="ytg-empty">
                  <strong>{tags.length ? "No tags match your filter" : "No tags yet"}</strong>
                  <span>
                    {tags.length
                      ? "Clear the filter to see the full list."
                      : "Generate draft tags from your topic, or add your own below."}
                  </span>
                </div>
              )}

              <div className="ytg-addrow">
                <input
                  className="ytg-input"
                  value={customTag}
                  onChange={(event) => setCustomTag(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      addTag();
                    }
                  }}
                  placeholder="Add a relevant tag"
                  aria-label="Add a tag"
                />
                <button type="button" className="ytg-btn ytg-btn-primary" onClick={() => addTag()}>
                  Add
                </button>
              </div>

              <button
                type="button"
                className="ytg-link"
                aria-expanded={showBulk}
                onClick={() => setShowBulk((value) => !value)}
              >
                {showBulk ? "− Hide bulk paste" : "+ Bulk paste tags"}
              </button>

              {showBulk && (
                <div className="ytg-bulk">
                  <textarea
                    className="ytg-textarea"
                    rows={4}
                    value={bulkText}
                    onChange={(event) => setBulkText(event.target.value)}
                    placeholder="Paste many tags separated by commas, semicolons or new lines"
                    aria-label="Bulk paste tags"
                  />
                  <button type="button" className="ytg-btn" onClick={addBulk}>
                    Add all valid tags
                  </button>
                </div>
              )}

              {hashtags.length > 0 && (
                <div className="ytg-hashtags">
                  <div className="ytg-hashtags-head">
                    <span>Hashtags</span>
                    <button type="button" className="ytg-link" onClick={copyHashtags}>
                      Copy
                    </button>
                  </div>
                  <div className="ytg-hashtag-list">
                    {hashtags.map((hashtag, index) => (
                      <span key={hashtag} className={`ytg-hashtag${index < 3 ? " is-visible" : ""}`}>
                        {hashtag}
                      </span>
                    ))}
                  </div>
                  <p className="ytg-help">The first three hashtags are the ones YouTube shows above your title.</p>
                </div>
              )}

              <div className="ytg-actions">
                <button
                  type="button"
                  className="ytg-btn ytg-btn-primary"
                  onClick={copyTags}
                  disabled={!tags.length}
                >
                  Copy tags
                </button>
                <button type="button" className="ytg-btn" onClick={copyHashtags} disabled={!hashtags.length}>
                  Copy hashtags
                </button>
                <button type="button" className="ytg-btn" onClick={() => download("txt")} disabled={!tags.length}>
                  .txt
                </button>
                <button type="button" className="ytg-btn" onClick={() => download("csv")} disabled={!tags.length}>
                  .csv
                </button>
                <button type="button" className="ytg-btn" onClick={() => download("json")} disabled={!tags.length}>
                  .json
                </button>
                <button type="button" className="ytg-btn ytg-btn-ghost" onClick={undo} disabled={!history.length}>
                  Undo
                </button>
                <button type="button" className="ytg-btn ytg-btn-danger" onClick={clearAll} disabled={!tags.length}>
                  Clear
                </button>
              </div>

              <p className="ytg-note">
                These are text-based suggestions, not search-volume data or performance predictions. Tags
                do not guarantee discovery, ranking or views — only add tags that accurately describe your
                content. YouTube allows up to 500 characters in the tags field.
              </p>
            </section>
          </div>

          {toast && (
            <div className={`ytg-toast is-${toast.type}`} role={toast.type === "err" ? "alert" : "status"}>
              <span className="ytg-toast-dot" aria-hidden="true" />
              {toast.msg}
            </div>
          )}
        </div>
      </div>
    </ToolShell>
  );
}

/* ==========================================================================
   Styles (scoped under .ytg)
   ========================================================================== */

const CSS = `
.ytg{
  --brand:#ff5a1f;
  --brand2:#e64a14;
  --brand-soft:rgba(255,90,31,.10);
  --brand-line:rgba(255,90,31,.30);
  --ink:#101828;
  --ink2:#344054;
  --muted:#667085;
  --line:#e4e7ec;
  --soft:#f8fafc;
  --ok:#0f7a5a;
  --err:#b42318;
  --shadow:0 1px 2px rgba(16,24,40,.05), 0 12px 32px -14px rgba(16,24,40,.20);
  color:var(--ink);
  font-size:14px;
  line-height:1.55;
}
.ytg *{box-sizing:border-box}

.ytg-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);gap:18px;align-items:start}
@media (max-width:980px){.ytg-grid{grid-template-columns:1fr}}

.ytg-card{
  position:relative;
  background:#fff;
  border:1px solid var(--line);
  border-radius:18px;
  padding:20px;
  box-shadow:var(--shadow);
  overflow:hidden;
}
.ytg-card::before{
  content:"";
  position:absolute;inset:0 0 auto 0;height:3px;
  background:linear-gradient(90deg,var(--brand),var(--brand2));
}
.ytg-card h3{margin:0 0 2px;font-size:15px;font-weight:700;letter-spacing:-.01em}
.ytg-sub{margin:0 0 16px;color:var(--muted);font-size:12.5px}
.ytg-help{margin:6px 0 0;color:var(--muted);font-size:11.5px;line-height:1.5}

.ytg-field{display:block;margin-bottom:14px}
.ytg-field > span{
  display:flex;align-items:center;justify-content:space-between;gap:8px;
  font-size:12.5px;font-weight:600;color:var(--ink2);margin-bottom:6px;
}
.ytg-req{color:var(--brand2);font-weight:700;font-size:11px;text-transform:uppercase;letter-spacing:.04em}
.ytg-count{font-weight:500;color:var(--muted);font-style:normal;font-size:11.5px}

.ytg-input,.ytg-textarea,.ytg-select{
  width:100%;border:1px solid var(--line);background:#fff;color:var(--ink);
  border-radius:12px;padding:10px 12px;font:inherit;font-size:13.5px;
  outline:none;transition:border-color .15s,box-shadow .15s;
}
.ytg-input::placeholder,.ytg-textarea::placeholder{color:#98a2b3}
.ytg-input:focus,.ytg-textarea:focus,.ytg-select:focus{
  border-color:var(--brand);box-shadow:0 0 0 4px var(--brand-soft);
}
.ytg-textarea{resize:vertical;min-height:92px;line-height:1.6}
.ytg-select{
  appearance:none;
  background-image:linear-gradient(45deg,transparent 50%,#98a2b3 50%),linear-gradient(135deg,#98a2b3 50%,transparent 50%);
  background-position:calc(100% - 18px) 50%,calc(100% - 13px) 50%;
  background-size:5px 5px,5px 5px;background-repeat:no-repeat;
  padding-right:34px;cursor:pointer;
}

.ytg-adv-toggle{
  width:100%;display:flex;align-items:center;justify-content:space-between;
  border:1px dashed var(--line);background:var(--soft);color:var(--ink2);
  border-radius:12px;padding:9px 12px;font:inherit;font-size:12.5px;font-weight:600;
  cursor:pointer;transition:.15s;margin-bottom:14px;
}
.ytg-adv-toggle:hover{border-color:var(--brand-line);color:var(--brand2);background:var(--brand-soft)}
.ytg-caret{transition:transform .18s;display:inline-block;font-size:11px}
.ytg-caret.is-open{transform:rotate(180deg)}

.ytg-adv{
  display:flex;flex-direction:column;gap:14px;
  padding:14px;margin-bottom:14px;
  border:1px solid var(--line);border-radius:14px;background:var(--soft);
}
.ytg-adv-row{display:flex;flex-direction:column;gap:8px}
.ytg-adv-head{display:flex;align-items:center;justify-content:space-between;font-size:12.5px;font-weight:600;color:var(--ink2)}
.ytg-adv-head b{color:var(--brand2);font-variant-numeric:tabular-nums}

.ytg-range{
  -webkit-appearance:none;appearance:none;width:100%;height:6px;border-radius:999px;
  background:linear-gradient(90deg,var(--brand),var(--brand2));outline:none;cursor:pointer;
}
.ytg-range::-webkit-slider-thumb{
  -webkit-appearance:none;width:18px;height:18px;border-radius:50%;
  background:#fff;border:3px solid var(--brand);box-shadow:0 1px 4px rgba(16,24,40,.22);cursor:pointer;
}
.ytg-range::-moz-range-thumb{
  width:16px;height:16px;border-radius:50%;background:#fff;
  border:3px solid var(--brand);box-shadow:0 1px 4px rgba(16,24,40,.22);cursor:pointer;
}

.ytg-seg{display:flex;gap:4px;background:#fff;border:1px solid var(--line);border-radius:12px;padding:4px}
.ytg-seg button{
  flex:1;border:0;background:transparent;border-radius:9px;padding:7px 6px;
  font:inherit;font-size:12px;font-weight:600;color:var(--muted);cursor:pointer;transition:.15s;
}
.ytg-seg button:hover{color:var(--ink2)}
.ytg-seg button.is-active{
  background:var(--brand-soft);color:var(--brand2);
  box-shadow:inset 0 0 0 1px var(--brand-line);
}

.ytg-switches{display:flex;flex-direction:column;gap:2px;border-top:1px solid var(--line);padding-top:10px}
.ytg-switch{
  display:flex;align-items:center;gap:10px;width:100%;
  border:0;background:transparent;padding:6px 0;cursor:pointer;text-align:left;font:inherit;
}
.ytg-switch-track{
  position:relative;flex:none;width:36px;height:21px;border-radius:999px;
  background:#dfe4ec;transition:background .18s;
}
.ytg-switch-knob{
  position:absolute;top:2.5px;left:2.5px;width:16px;height:16px;border-radius:50%;
  background:#fff;box-shadow:0 1px 3px rgba(16,24,40,.25);transition:transform .18s;
}
.ytg-switch.is-on .ytg-switch-track{background:linear-gradient(135deg,var(--brand),var(--brand2))}
.ytg-switch.is-on .ytg-switch-knob{transform:translateX(15px)}
.ytg-switch-label{display:flex;flex-direction:column;font-size:12.5px;font-weight:600;color:var(--ink2);line-height:1.35}
.ytg-switch-label em{font-style:normal;font-weight:500;font-size:11px;color:var(--muted)}

.ytg-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:8px;
  border:1px solid var(--line);background:#fff;color:var(--ink2);
  border-radius:11px;padding:9px 14px;font:inherit;font-size:12.5px;font-weight:600;
  cursor:pointer;transition:.16s;white-space:nowrap;
}
.ytg-btn:hover:not(:disabled){border-color:var(--brand-line);color:var(--brand2);background:var(--brand-soft)}
.ytg-btn:disabled{opacity:.45;cursor:not-allowed}
.ytg-btn-primary{
  border:0;color:#fff;
  background:linear-gradient(135deg,var(--brand),var(--brand2));
  box-shadow:0 8px 20px -10px rgba(230,74,20,.85);
}
.ytg-btn-primary:hover:not(:disabled){
  color:#fff;background:linear-gradient(135deg,#ff6a33,#d8410f);
  box-shadow:0 10px 24px -10px rgba(230,74,20,.95);
}
.ytg-btn-ghost{background:transparent}
.ytg-btn-danger{border-color:#f2c9c5;color:var(--err);background:#fff}
.ytg-btn-danger:hover:not(:disabled){border-color:#e6a49e;color:#912018;background:#fef3f2}

.ytg-generate{width:100%;margin-top:4px;padding:13px 16px;font-size:14px;border-radius:13px;justify-content:center}
.ytg-generate kbd{
  font:inherit;font-size:10.5px;font-weight:600;opacity:.8;
  border:1px solid rgba(255,255,255,.45);border-radius:6px;padding:1px 6px;
}

.ytg-out-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:12px}
.ytg-pill{
  flex:none;font-size:11.5px;font-weight:700;color:var(--brand2);
  background:var(--brand-soft);border:1px solid var(--brand-line);
  border-radius:999px;padding:4px 10px;font-variant-numeric:tabular-nums;
}
.ytg-pill.is-over{color:var(--err);background:#fef3f2;border-color:#f2c9c5}

.ytg-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-bottom:12px}
.ytg-stat{
  background:var(--soft);border:1px solid var(--line);border-radius:12px;
  padding:8px 10px;display:flex;flex-direction:column;gap:1px;text-align:center;
}
.ytg-stat b{font-size:15px;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.ytg-stat span{font-size:10.5px;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;font-weight:600}

.ytg-bar{height:7px;border-radius:999px;background:#eef1f6;overflow:hidden;margin-bottom:16px}
.ytg-bar span{
  display:block;height:100%;border-radius:999px;
  background:linear-gradient(90deg,var(--brand),var(--brand2));
  transition:width .25s ease;
}

.ytg-toolbar{display:flex;align-items:center;gap:10px;margin-bottom:10px}
.ytg-search{flex:1}
.ytg-toolbar-count{font-size:11.5px;color:var(--muted);font-variant-numeric:tabular-nums;white-space:nowrap}

.ytg-chips{
  display:flex;flex-wrap:wrap;gap:8px;
  max-height:320px;overflow-y:auto;padding:2px 4px 2px 0;
}
.ytg-chips::-webkit-scrollbar{width:8px}
.ytg-chips::-webkit-scrollbar-thumb{background:#dfe4ec;border-radius:999px}
.ytg-chip{
  display:inline-flex;align-items:center;gap:6px;max-width:100%;
  border:1px solid var(--line);background:#fff;border-radius:999px;
  padding:5px 8px 5px 6px;font-size:13px;transition:.15s;
}
.ytg-chip:hover{border-color:var(--brand-line);box-shadow:0 3px 10px -4px rgba(255,90,31,.5)}
.ytg-chip.is-drag{opacity:.4;border-style:dashed}
.ytg-chip-grip{cursor:grab;color:#c3c9d4;font-size:11px;line-height:1;user-select:none}
.ytg-chip-grip:active{cursor:grabbing}
.ytg-chip-text{
  border:0;background:transparent;font:inherit;font-size:13px;color:var(--ink);
  cursor:text;padding:0;max-width:230px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
}
.ytg-chip input{
  border:0;outline:none;font:inherit;font-size:13px;width:150px;background:transparent;color:var(--ink);
}
.ytg-chip-x{
  border:0;background:transparent;color:#98a2b3;font-size:16px;line-height:1;
  cursor:pointer;padding:0 2px;border-radius:50%;transition:.15s;
}
.ytg-chip-x:hover{color:var(--err)}
.ytg-dot{width:7px;height:7px;border-radius:50%;flex:none}
.ytg-dot.is-hi{background:#12b76a;box-shadow:0 0 0 2px rgba(18,183,106,.16)}
.ytg-dot.is-mid{background:var(--brand);box-shadow:0 0 0 2px rgba(255,90,31,.16)}
.ytg-dot.is-lo{background:#c3c9d4}

.ytg-empty{
  display:flex;flex-direction:column;gap:4px;align-items:center;justify-content:center;
  text-align:center;padding:28px 18px;border:1px dashed var(--line);border-radius:14px;
  background:var(--soft);color:var(--muted);font-size:12.5px;
}
.ytg-empty strong{color:var(--ink2);font-size:13px}

.ytg-addrow{display:flex;gap:8px;margin-top:14px}
.ytg-addrow .ytg-input{flex:1}

.ytg-link{
  border:0;background:transparent;color:var(--brand2);font:inherit;font-size:12px;font-weight:600;
  cursor:pointer;padding:8px 0 0;text-align:left;
}
.ytg-link:hover{text-decoration:underline}

.ytg-bulk{display:flex;flex-direction:column;gap:8px;margin-top:8px}
.ytg-bulk .ytg-btn{align-self:flex-start}

.ytg-hashtags{
  margin-top:16px;padding:12px;border:1px solid var(--line);border-radius:14px;background:var(--soft);
}
.ytg-hashtags-head{display:flex;align-items:center;justify-content:space-between;font-size:12px;font-weight:700;color:var(--ink2);text-transform:uppercase;letter-spacing:.05em}
.ytg-hashtags-head .ytg-link{padding:0}
.ytg-hashtag-list{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.ytg-hashtag{
  font-size:12px;font-weight:600;color:var(--ink2);background:#fff;
  border:1px solid var(--line);border-radius:999px;padding:3px 9px;
}
.ytg-hashtag.is-visible{
  color:var(--brand2);border-color:var(--brand-line);background:var(--brand-soft);
}

.ytg-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:16px;padding-top:16px;border-top:1px solid var(--line)}

.ytg-note{
  margin:14px 0 0;font-size:11.5px;line-height:1.6;color:var(--muted);
  border-left:3px solid var(--brand-line);padding-left:10px;
}

.ytg-toast{
  position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:80;
  display:flex;align-items:center;gap:10px;max-width:min(92vw,540px);
  padding:11px 16px;border-radius:14px;font-size:13px;font-weight:600;color:#fff;
  background:linear-gradient(135deg,var(--brand),var(--brand2));
  box-shadow:0 14px 34px -10px rgba(230,74,20,.6);
  animation:ytg-in .22s ease;
}
.ytg-toast.is-err{background:linear-gradient(135deg,#f04438,#b42318);box-shadow:0 14px 34px -10px rgba(180,35,24,.55)}
.ytg-toast.is-info{background:linear-gradient(135deg,#475467,#101828);box-shadow:0 14px 34px -10px rgba(16,24,40,.5)}
.ytg-toast-dot{width:8px;height:8px;border-radius:50%;background:rgba(255,255,255,.9);flex:none}
@keyframes ytg-in{from{opacity:0;transform:translate(-50%,12px)}to{opacity:1;transform:translate(-50%,0)}}

@media (max-width:640px){
  .ytg-stats{grid-template-columns:repeat(2,minmax(0,1fr))}
  .ytg-card{padding:16px}
  .ytg-actions .ytg-btn{flex:1 1 calc(50% - 8px)}
}
`;