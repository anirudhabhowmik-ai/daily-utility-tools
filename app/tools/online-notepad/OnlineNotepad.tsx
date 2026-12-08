"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  ChangeEvent,
  CSSProperties,
  DragEvent,
  KeyboardEvent,
  ReactNode,
} from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/*  Constants & types                                                  */
/* ------------------------------------------------------------------ */

const STORAGE_KEY = "toolsab-online-notepad-v2";
const LEGACY_KEY = "toolsab-online-notepad-v1";
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const STORAGE_BUDGET_BYTES = 5 * 1024 * 1024;
const MAX_HISTORY = 250;
const MAX_MATCHES = 5000;
const TYPE_COALESCE_MS = 800;

type ThemeName = "light" | "paper" | "dark";
type FontName = "sans" | "serif" | "mono";
type SortMode = "updated" | "created" | "title";
type PanelName = "find" | "text" | "files" | "view" | "templates";
type NoteColor = "orange" | "blue" | "green" | "purple" | "pink" | "gray";
type SaveState = "saving" | "saved" | "error" | "unavailable";
type ViewMode = "edit" | "split" | "preview";

interface Note {
  id: string;
  title: string;
  text: string;
  pinned: boolean;
  color: NoteColor;
  createdAt: number;
  updatedAt: number;
}

interface Settings {
  theme: ThemeName;
  font: FontName;
  fontSize: number;
  lineHeight: number;
  spellCheck: boolean;
  goal: number;
  viewMode: ViewMode;
  typewriter: boolean;
}

interface Store {
  notes: Note[];
  activeId: string;
  settings: Settings;
}

interface Match {
  start: number;
  end: number;
}

interface HistoryItem {
  text: string;
  selStart: number;
  selEnd: number;
}

interface HistoryEntry {
  stack: HistoryItem[];
  index: number;
  lastPush: number;
  typing: boolean;
}

interface SelectionInfo {
  line: number;
  col: number;
  chars: number;
  words: number;
}

interface PendingSelection {
  start: number;
  end: number;
  focus: boolean;
}

interface Transform {
  label: string;
  run: (value: string) => string;
  lines?: boolean;
}

interface Template {
  id: string;
  title: string;
  description: string;
  text: string;
}

interface Command {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}

const COLORS: { id: NoteColor; label: string; value: string }[] = [
  { id: "orange", label: "Orange", value: "#ff5a1f" },
  { id: "blue", label: "Blue", value: "#3b82f6" },
  { id: "green", label: "Green", value: "#22c55e" },
  { id: "purple", label: "Purple", value: "#a855f7" },
  { id: "pink", label: "Pink", value: "#ec4899" },
  { id: "gray", label: "Gray", value: "#94a3b8" },
];
const COLOR_IDS: NoteColor[] = COLORS.map((color) => color.id);
const THEMES: { id: ThemeName; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "paper", label: "Paper" },
  { id: "dark", label: "Dark" },
];
const FONT_STACKS: Record<FontName, string> = {
  sans: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  serif: 'Georgia, Cambria, "Times New Roman", Times, serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
};
const DEFAULT_SETTINGS: Settings = {
  theme: "light",
  font: "sans",
  fontSize: 17,
  lineHeight: 1.7,
  spellCheck: true,
  goal: 0,
  viewMode: "edit",
  typewriter: false,
};

const TEMPLATES: Template[] = [
  {
    id: "blank",
    title: "Blank note",
    description: "An empty canvas, ready for anything.",
    text: "",
  },
  {
    id: "meeting",
    title: "Meeting notes",
    description: "Agenda, discussion and action items.",
    text:
      "# Meeting notes\n\n" +
      "**Date:** \n**Attendees:** \n**Facilitator:** \n\n" +
      "## Agenda\n- \n- \n\n" +
      "## Discussion\n\n\n" +
      "## Decisions\n- \n\n" +
      "## Action items\n- [ ] \n- [ ] \n",
  },
  {
    id: "journal",
    title: "Daily journal",
    description: "Gratitude, focus and reflection prompts.",
    text:
      "# Daily journal\n\n" +
      "**Date:** \n\n" +
      "## Three things I am grateful for\n1. \n2. \n3. \n\n" +
      "## Today's focus\n- \n\n" +
      "## What went well\n\n\n" +
      "## What I would change\n\n",
  },
  {
    id: "todo",
    title: "Todo list",
    description: "Prioritised checklist with due dates.",
    text:
      "# Todo list\n\n" +
      "## Today\n- [ ] \n- [ ] \n\n" +
      "## This week\n- [ ] \n- [ ] \n\n" +
      "## Someday\n- [ ] \n",
  },
  {
    id: "blog",
    title: "Blog post",
    description: "Outline with hook, body and takeaway.",
    text:
      "# Working title\n\n" +
      "> One-sentence summary of the post.\n\n" +
      "## The hook\n\n\n" +
      "## Main points\n1. \n2. \n3. \n\n" +
      "## Takeaway\n\n\n" +
      "---\n\n_Word goal: 0_\n",
  },
  {
    id: "retro",
    title: "Project retro",
    description: "Went well, didn't and next steps.",
    text:
      "# Project retrospective\n\n" +
      "**Project:** \n**Date:** \n\n" +
      "## What went well\n- \n\n" +
      "## What did not go well\n- \n\n" +
      "## What we learned\n- \n\n" +
      "## Next steps\n- [ ] \n",
  },
];

/* ------------------------------------------------------------------ */
/*  Icons                                                              */
/* ------------------------------------------------------------------ */

const ICONS = {
  undo: ["M9 14 4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"],
  redo: ["m15 14 5-5-5-5", "M20 9H9.5A5.5 5.5 0 0 0 4 14.5v0A5.5 5.5 0 0 0 9.5 20H13"],
  plus: ["M5 12h14", "M12 5v14"],
  search: ["M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16z", "m21 21-4.3-4.3"],
  pin: [
    "M12 17v5",
    "M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z",
  ],
  copy: [
    "M10 8h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H10a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z",
    "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2",
  ],
  download: ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "m7 10 5 5 5-5", "M12 15V3"],
  upload: ["M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4", "m17 8-5-5-5 5", "M12 3v12"],
  trash: ["M3 6h18", "M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6", "M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"],
  maximize: ["M8 3H5a2 2 0 0 0-2 2v3", "M21 8V5a2 2 0 0 0-2-2h-3", "M3 16v3a2 2 0 0 0 2 2h3", "M16 21h3a2 2 0 0 0 2-2v-3"],
  minimize: ["M8 3v3a2 2 0 0 1-2 2H3", "M21 8h-3a2 2 0 0 1-2-2V3", "M3 16h3a2 2 0 0 1 2 2v3", "M16 21v-3a2 2 0 0 1 2-2h3"],
  speaker: ["M11 5 6 9H2v6h4l5 4V5z", "M15.54 8.46a5 5 0 0 1 0 7.07", "M19.07 4.93a10 10 0 0 1 0 14.14"],
  stop: ["M6 6h12v12H6z"],
  printer: ["M6 9V2h12v7", "M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2", "M6 14h12v8H6z"],
  sliders: ["M4 21v-7", "M4 10V3", "M12 21v-9", "M12 8V3", "M20 21v-5", "M20 12V3", "M1 14h6", "M9 8h6", "M17 16h6"],
  type: ["M4 7V4h16v3", "M9 20h6", "M12 4v16"],
  file: ["M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z", "M14 2v6h6", "M16 13H8", "M16 17H8", "M10 9H8"],
  x: ["M18 6 6 18", "M6 6l12 12"],
  up: ["m18 15-6-6-6 6"],
  down: ["m6 9 6 6 6-6"],
  menu: ["M4 6h16", "M4 12h16", "M4 18h16"],
  check: ["M20 6 9 17l-5-5"],
  command: [
    "M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z",
  ],
  pen: [
    "M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7",
    "M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4z",
  ],
  columns: ["M3 3h18v18H3z", "M12 3v18"],
  eye: ["M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z", "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"],
  keyboard: [
    "M3 6h18a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z",
    "M7 10h.01",
    "M11 10h.01",
    "M15 10h.01",
    "M7 14h10",
  ],
  layers: ["m12 2 9 5-9 5-9-5z", "m3 12 9 5 9-5", "m3 17 9 5 9-5"],
  sparkles: ["m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6z", "M19 14l.8 2.2L22 17l-2.2.8L19 20l-.8-2.2L16 17l2.2-.8z"],
  zap: ["M13 2 3 14h7l-1 8 10-12h-7z"],
  alert: ["M12 9v4", "M12 17h.01", "M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"],
} as const;

type IconName = keyof typeof ICONS;

function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICONS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Pure helpers                                                       */
/* ------------------------------------------------------------------ */

function uid(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  return `n-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function createNote(text = "", title = ""): Note {
  const now = Date.now();
  return { id: uid(), title, text, pinned: false, color: "orange", createdAt: now, updatedAt: now };
}

function freshStore(): Store {
  const note = createNote();
  return { notes: [note], activeId: note.id, settings: { ...DEFAULT_SETTINGS } };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sanitizeSettings(raw: unknown): Settings {
  const base = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== "object") return base;
  const r = raw as Record<string, unknown>;
  if (r.theme === "light" || r.theme === "paper" || r.theme === "dark") base.theme = r.theme;
  if (r.font === "sans" || r.font === "serif" || r.font === "mono") base.font = r.font;
  if (typeof r.fontSize === "number" && Number.isFinite(r.fontSize)) base.fontSize = clamp(Math.round(r.fontSize), 12, 28);
  if (typeof r.lineHeight === "number" && Number.isFinite(r.lineHeight)) base.lineHeight = clamp(r.lineHeight, 1.3, 2.2);
  if (typeof r.spellCheck === "boolean") base.spellCheck = r.spellCheck;
  if (typeof r.goal === "number" && Number.isFinite(r.goal)) base.goal = clamp(Math.round(r.goal), 0, 100000);
  if (r.viewMode === "edit" || r.viewMode === "split" || r.viewMode === "preview") base.viewMode = r.viewMode;
  if (typeof r.typewriter === "boolean") base.typewriter = r.typewriter;
  return base;
}

function sanitizeNote(raw: unknown): Note | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.text !== "string") return null;
  const now = Date.now();
  return {
    id: typeof r.id === "string" && r.id ? r.id : uid(),
    title: typeof r.title === "string" ? r.title.slice(0, 120) : "",
    text: r.text,
    pinned: r.pinned === true,
    color: COLOR_IDS.includes(r.color as NoteColor) ? (r.color as NoteColor) : "orange",
    createdAt: typeof r.createdAt === "number" ? r.createdAt : now,
    updatedAt: typeof r.updatedAt === "number" ? r.updatedAt : now,
  };
}

function parseStore(raw: string): Store | null {
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object") return null;
    const r = data as Record<string, unknown>;
    if (!Array.isArray(r.notes)) return null;
    const seen = new Set<string>();
    const notes: Note[] = [];
    for (const item of r.notes) {
      const note = sanitizeNote(item);
      if (!note) continue;
      if (seen.has(note.id)) note.id = uid();
      seen.add(note.id);
      notes.push(note);
    }
    if (!notes.length) return null;
    const activeId = typeof r.activeId === "string" && seen.has(r.activeId) ? r.activeId : notes[0].id;
    return { notes, activeId, settings: sanitizeSettings(r.settings) };
  } catch {
    return null;
  }
}

function getTitle(note: Note): string {
  const custom = note.title.trim();
  if (custom) return custom;
  const firstLine = note.text.split("\n").find((line) => line.trim());
  return firstLine ? firstLine.trim().slice(0, 48) : "Untitled note";
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/u).length : 0;
}

function formatDuration(words: number, wordsPerMinute: number): string {
  if (!words) return "0 min";
  const seconds = Math.round((words / wordsPerMinute) * 60);
  return seconds < 60 ? `${seconds} sec` : `${Math.ceil(seconds / 60)} min`;
}

function computeStats(text: string) {
  const words = countWords(text);
  const sentenceMatches = text.match(/[^.!?]+[.!?]+(\s|$)/g);
  return {
    words,
    characters: text.length,
    charactersNoSpaces: text.replace(/\s/g, "").length,
    lines: text ? text.split("\n").length : 0,
    paragraphs: text.split(/\n\s*\n/).filter((part) => part.trim()).length,
    sentences: sentenceMatches ? sentenceMatches.length : text.trim() ? 1 : 0,
    reading: formatDuration(words, 220),
    speaking: formatDuration(words, 130),
  };
}

function formatRelative(timestamp: number): string {
  const diff = Date.now() - timestamp;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatClock(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function safeFileName(title: string): string {
  const cleaned = title.replace(/[\\/:*?"<>|]+/g, "").trim().slice(0, 60);
  return cleaned || "note";
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function getSelectionInfo(area: HTMLTextAreaElement): SelectionInfo {
  const { selectionStart, selectionEnd, value } = area;
  const before = value.slice(0, selectionStart);
  const selected = value.slice(selectionStart, selectionEnd);
  return {
    line: before.split("\n").length,
    col: selectionStart - (before.lastIndexOf("\n") + 1) + 1,
    chars: selectionEnd - selectionStart,
    words: countWords(selected),
  };
}

function buildPattern(search: string, useRegex: boolean, matchCase: boolean, wholeWord: boolean) {
  if (!search) return { pattern: null as RegExp | null, error: "" };
  try {
    let source = useRegex ? search : search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (wholeWord) source = `\\b(?:${source})\\b`;
    const flags = matchCase ? "g" : "gi";
    if (new RegExp(source, flags).test("")) {
      return { pattern: null as RegExp | null, error: "This pattern matches empty text. Make it more specific." };
    }
    return { pattern: new RegExp(source, flags), error: "" };
  } catch {
    return { pattern: null as RegExp | null, error: "Invalid regular expression." };
  }
}

function findMatches(text: string, pattern: RegExp, limit = MAX_MATCHES): Match[] {
  const re = new RegExp(pattern.source, pattern.flags);
  const found: Match[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0] === "") {
      re.lastIndex += 1;
      continue;
    }
    found.push({ start: m.index, end: m.index + m[0].length });
    if (found.length >= limit) break;
  }
  return found;
}

/* ---- text transforms ---- */

const titleCase = (value: string) =>
  value
    .toLocaleLowerCase()
    .replace(/(^|[\s\-"(\[])(\p{L})/gu, (_m, lead: string, letter: string) => lead + letter.toLocaleUpperCase());

const sentenceCase = (value: string) =>
  value
    .toLocaleLowerCase()
    .replace(/(^\s*|[.!?]\s+|\n\s*)(\p{L})/gu, (_m, lead: string, letter: string) => lead + letter.toLocaleUpperCase());

const sortLines = (value: string, direction: 1 | -1) =>
  value
    .split("\n")
    .sort((a, b) => direction * a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }))
    .join("\n");

const reverseLines = (value: string) => value.split("\n").reverse().join("\n");

const removeDuplicateLines = (value: string) => {
  const seen = new Set<string>();
  return value
    .split("\n")
    .filter((line) => {
      if (seen.has(line)) return false;
      seen.add(line);
      return true;
    })
    .join("\n");
};

const removeEmptyLines = (value: string) => value.split("\n").filter((line) => line.trim() !== "").join("\n");
const trimLines = (value: string) => value.split("\n").map((line) => line.trim()).join("\n");
const collapseSpaces = (value: string) => value.replace(/(\S)[ \t]{2,}/g, "$1 ");
const joinLines = (value: string) => value.replace(/\s*\n\s*/g, " ").trim();
const bulletLines = (value: string) => value.split("\n").map((line) => (line.trim() ? `- ${line}` : line)).join("\n");
const checklistLines = (value: string) => value.split("\n").map((line) => (line.trim() ? `- [ ] ${line}` : line)).join("\n");

const numberLines = (value: string) => {
  let n = 0;
  return value
    .split("\n")
    .map((line) => (line.trim() ? `${++n}. ${line}` : line))
    .join("\n");
};

const indentLines = (value: string) => value.split("\n").map((line) => (line ? `  ${line}` : line)).join("\n");
const outdentLines = (value: string) => value.split("\n").map((line) => line.replace(/^(\t| {1,2})/, "")).join("\n");

const TRANSFORM_GROUPS: { title: string; items: Transform[] }[] = [
  {
    title: "Change case",
    items: [
      { label: "UPPERCASE", run: (v) => v.toLocaleUpperCase() },
      { label: "lowercase", run: (v) => v.toLocaleLowerCase() },
      { label: "Title Case", run: titleCase },
      { label: "Sentence case", run: sentenceCase },
    ],
  },
  {
    title: "Organize lines",
    items: [
      { label: "Sort A to Z", run: (v) => sortLines(v, 1), lines: true },
      { label: "Sort Z to A", run: (v) => sortLines(v, -1), lines: true },
      { label: "Reverse order", run: reverseLines, lines: true },
      { label: "Remove duplicates", run: removeDuplicateLines, lines: true },
      { label: "Remove empty lines", run: removeEmptyLines, lines: true },
    ],
  },
  {
    title: "Lists and indent",
    items: [
      { label: "Bullets", run: bulletLines, lines: true },
      { label: "Numbered list", run: numberLines, lines: true },
      { label: "Checklist", run: checklistLines, lines: true },
      { label: "Indent", run: indentLines, lines: true },
      { label: "Outdent", run: outdentLines, lines: true },
    ],
  },
  {
    title: "Clean up",
    items: [
      { label: "Trim lines", run: trimLines, lines: true },
      { label: "Collapse spaces", run: collapseSpaces, lines: true },
      { label: "Join into paragraph", run: joinLines, lines: true },
    ],
  },
];

/* ---- markdown preview ---- */

function mdInline(raw: string): string {
  let s = escapeHtml(raw);
  s = s.replace(/`([^`]+)`/g, (_m, code: string) => `<code>${code}</code>`);
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  s = s.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  s = s.replace(/(^|\s)_([^_]+)_(?=\s|$)/g, "$1<em>$2</em>");
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  return s;
}

const MD_BLOCK_START = /^(#{1,6})\s|^>|^\s*[-*+]\s|^\s*\d+[.)]\s|^```/;

function renderMarkdown(src: string): string {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  const out: string[] = [];
  let i = 0;
  let listType: "ul" | "ol" | null = null;

  const closeList = () => {
    if (listType) {
      out.push(`</${listType}>`);
      listType = null;
    }
  };

  while (i < lines.length) {
    const line = lines[i];

    if (/^```/.test(line)) {
      closeList();
      const lang = line.slice(3).trim();
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !/^```/.test(lines[i])) {
        buf.push(lines[i]);
        i += 1;
      }
      i += 1;
      out.push(`<pre${lang ? ` data-lang="${escapeHtml(lang)}"` : ""}><code>${escapeHtml(buf.join("\n"))}</code></pre>`);
      continue;
    }

    if (/^\s*$/.test(line)) {
      closeList();
      i += 1;
      continue;
    }

    if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      closeList();
      out.push("<hr />");
      i += 1;
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      closeList();
      const level = heading[1].length;
      out.push(`<h${level}>${mdInline(heading[2])}</h${level}>`);
      i += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      closeList();
      const buf: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        buf.push(lines[i].replace(/^>\s?/, ""));
        i += 1;
      }
      out.push(`<blockquote>${renderMarkdown(buf.join("\n"))}</blockquote>`);
      continue;
    }

    const task = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/);
    if (task) {
      if (listType !== "ul") {
        closeList();
        out.push('<ul class="md-tasks">');
        listType = "ul";
      }
      const checked = task[1].toLowerCase() === "x";
      out.push(
        `<li class="md-task${checked ? " is-done" : ""}"><span class="md-check" aria-hidden="true">${
          checked ? "✓" : ""
        }</span><span>${mdInline(task[2])}</span></li>`,
      );
      i += 1;
      continue;
    }

    const unordered = line.match(/^\s*[-*+]\s+(.*)$/);
    if (unordered) {
      if (listType !== "ul") {
        closeList();
        out.push("<ul>");
        listType = "ul";
      }
      out.push(`<li>${mdInline(unordered[1])}</li>`);
      i += 1;
      continue;
    }

    const ordered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    if (ordered) {
      if (listType !== "ol") {
        closeList();
        out.push("<ol>");
        listType = "ol";
      }
      out.push(`<li>${mdInline(ordered[1])}</li>`);
      i += 1;
      continue;
    }

    closeList();
    const paragraph: string[] = [line];
    i += 1;
    while (i < lines.length && lines[i].trim() !== "" && !MD_BLOCK_START.test(lines[i])) {
      paragraph.push(lines[i]);
      i += 1;
    }
    out.push(`<p>${paragraph.map(mdInline).join("<br />")}</p>`);
  }

  closeList();
  return out.join("\n");
}

/* ------------------------------------------------------------------ */
/*  Styles                                                             */
/* ------------------------------------------------------------------ */

const CSS = `
.np-root{
  --np-accent:#ff5a1f;--np-accent2:#e64a14;
  --np-grad:linear-gradient(135deg,#ff5a1f 0%,#e64a14 100%);
  --np-soft:rgba(255,90,31,.12);--np-ring:rgba(255,90,31,.38);
  position:relative;box-sizing:border-box;width:100%;padding:20px;border-radius:26px;
  border:1px solid var(--np-border);background:var(--np-page);color:var(--np-text);
  font-family:${FONT_STACKS.sans};box-shadow:var(--np-shadow);
  -webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility;
}
.np-root *,.np-root *::before,.np-root *::after{box-sizing:border-box}
.np-root[data-theme="light"]{
  --np-page:#ffffff;--np-surface:#ffffff;--np-surface2:#fff7f3;--np-editor:#fffdfc;
  --np-text:#221812;--np-muted:#7c6a61;--np-border:#f3ded3;--np-hover:#fff1ea;
  --np-glow:rgba(255,90,31,.10);
  --np-shadow:0 30px 70px -38px rgba(230,74,20,.55);
}
.np-root[data-theme="paper"]{
  --np-page:#fbf4e6;--np-surface:#fffaf0;--np-surface2:#f5e9d3;--np-editor:#f9f1de;
  --np-text:#3a2d1f;--np-muted:#85705a;--np-border:#e7d6b7;--np-hover:#f2e4ca;
  --np-glow:rgba(190,140,60,.16);
  --np-shadow:0 30px 70px -38px rgba(120,80,20,.45);
}
.np-root[data-theme="dark"]{
  --np-page:#16110e;--np-surface:#1e1814;--np-surface2:#251d18;--np-editor:#1a1410;
  --np-text:#f6efe9;--np-muted:#a9998f;--np-border:#372b24;--np-hover:#2b211b;
  --np-glow:rgba(255,90,31,.10);
  --np-shadow:0 30px 70px -38px rgba(0,0,0,.85);
}
.np-root::before{
  content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;
  background:radial-gradient(120% 80% at 100% 0%,var(--np-glow) 0%,transparent 62%);
}
.np-root[data-focus="true"]{position:fixed;inset:0;z-index:9999;border-radius:0;border:0;overflow:auto;padding:20px}
.np-root[data-focus="true"] .np-side,
.np-root[data-focus="true"] .np-intro,
.np-root[data-focus="true"] .np-foot{display:none}
.np-root[data-focus="true"] .np-app{grid-template-columns:minmax(0,1fr);max-width:1180px;margin:0 auto}
.np-root[data-focus="true"] .np-editor{height:calc(100vh - 300px);min-height:340px}
.np-root[data-focus="true"] .np-preview{height:calc(100vh - 300px);min-height:340px}

/* intro */
.np-intro{position:relative;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;margin-bottom:16px}
.np-intro p{margin:0;max-width:660px;color:var(--np-muted);font-size:14.5px;line-height:1.55}
.np-intro strong{display:block;margin-bottom:3px;font-size:19px;color:var(--np-text);letter-spacing:-.015em}
.np-badges{display:flex;flex-wrap:wrap;gap:8px}
.np-badge{
  display:inline-flex;align-items:center;gap:6px;padding:7px 13px;border-radius:999px;
  background:var(--np-soft);color:var(--np-accent2);font-size:12.5px;font-weight:650;
  border:1px solid rgba(255,90,31,.16);
}
.np-badge i{width:7px;height:7px;border-radius:50%;background:var(--np-accent);box-shadow:0 0 0 3px rgba(255,90,31,.18)}
.np-badge[data-state="saving"] i{animation:np-pulse 1s ease-in-out infinite}
.np-badge[data-state="error"],.np-badge[data-state="unavailable"]{background:rgba(220,38,38,.12);color:#dc2626;border-color:rgba(220,38,38,.2)}
.np-badge[data-state="error"] i,.np-badge[data-state="unavailable"] i{background:#dc2626;box-shadow:0 0 0 3px rgba(220,38,38,.18)}

/* layout */
.np-app{position:relative;display:grid;grid-template-columns:296px minmax(0,1fr);gap:16px;align-items:start}
.np-side{
  display:flex;flex-direction:column;gap:10px;padding:14px;border:1px solid var(--np-border);
  border-radius:20px;background:var(--np-surface);max-height:880px;position:sticky;top:16px;
  box-shadow:0 18px 40px -34px rgba(0,0,0,.5);
}
.np-side-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.np-side-head h3{margin:0;font-size:15px;font-weight:750;letter-spacing:-.01em}
.np-side-head span{color:var(--np-muted);font-weight:500;font-size:13px}
.np-list{display:flex;flex-direction:column;gap:6px;overflow-y:auto;min-height:120px;padding-right:2px;scrollbar-width:thin}
.np-list::-webkit-scrollbar{width:8px}
.np-list::-webkit-scrollbar-thumb{background:var(--np-border);border-radius:99px}
.np-note{
  display:flex;gap:10px;width:100%;padding:10px 12px;border:1px solid transparent;border-radius:14px;
  background:transparent;color:inherit;text-align:left;cursor:pointer;font:inherit;
  transition:background .15s,border-color .15s,transform .12s;
}
.np-note:hover{background:var(--np-hover);transform:translateY(-1px)}
.np-note[data-active="true"]{background:var(--np-soft);border-color:var(--np-ring)}
.np-dot{flex:none;width:10px;height:10px;margin-top:6px;border-radius:50%;box-shadow:0 0 0 3px rgba(0,0,0,.03)}
.np-note-body{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
.np-note-title{display:flex;align-items:center;gap:6px;font-size:14px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.np-note-title svg{flex:none;color:var(--np-accent2)}
.np-note-prev{font-size:12.5px;color:var(--np-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.np-note-meta{font-size:11.5px;color:var(--np-muted)}
.np-empty{padding:18px 8px;text-align:center;color:var(--np-muted);font-size:13px}

.np-main{display:flex;flex-direction:column;gap:12px;min-width:0}
.np-head{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
.np-title{
  flex:1 1 220px;min-width:0;padding:11px 15px;border:1px solid var(--np-border);border-radius:13px;
  background:var(--np-surface);color:var(--np-text);font:inherit;font-size:18px;font-weight:750;
  letter-spacing:-.015em;transition:border-color .15s,box-shadow .15s;
}
.np-title:hover{border-color:var(--np-ring)}
.np-colors{display:flex;gap:6px;align-items:center}
.np-swatch{
  width:20px;height:20px;border-radius:50%;border:2px solid transparent;cursor:pointer;padding:0;
  transition:transform .12s,box-shadow .12s;
}
.np-swatch:hover{transform:scale(1.12)}
.np-swatch[aria-pressed="true"]{border-color:var(--np-text);box-shadow:0 0 0 2px var(--np-page) inset}

/* toolbar */
.np-toolbar{
  position:sticky;top:10px;z-index:20;display:flex;flex-wrap:wrap;align-items:center;gap:8px;
  padding:8px;border:1px solid var(--np-border);border-radius:16px;background:var(--np-surface);
  box-shadow:0 12px 30px -24px rgba(0,0,0,.55);
  backdrop-filter:saturate(1.4) blur(10px);
}
.np-sep{width:1px;height:24px;background:var(--np-border);margin:0 2px}
.np-spacer{flex:1}

.np-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:36px;padding:0 13px;
  border:1px solid var(--np-border);border-radius:11px;background:var(--np-surface);color:var(--np-text);
  font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;
  transition:background .15s,border-color .15s,transform .06s,box-shadow .15s;
}
.np-btn:hover:not(:disabled){background:var(--np-hover);border-color:var(--np-ring);box-shadow:0 6px 16px -12px rgba(0,0,0,.6)}
.np-btn:active:not(:disabled){transform:translateY(1px)}
.np-btn:disabled{opacity:.45;cursor:not-allowed}
.np-btn[aria-pressed="true"],.np-btn[aria-expanded="true"]{background:var(--np-soft);border-color:var(--np-accent);color:var(--np-accent2)}
.np-btn.primary{
  border-color:transparent;color:#fff;background:var(--np-grad);
  box-shadow:0 10px 22px -10px rgba(230,74,20,.8);
}
.np-btn.primary:hover:not(:disabled){background:linear-gradient(135deg,#ff6a33,#ee5218);border-color:transparent}
.np-btn.danger{color:#dc2626}
.np-btn.danger[data-armed="true"]{background:#dc2626;color:#fff;border-color:#dc2626}
.np-btn.icon{padding:0;width:36px}
.np-btn.small{min-height:30px;padding:0 10px;font-size:12.5px;border-radius:9px}
.np-btn:focus-visible,.np-title:focus-visible,.np-input:focus-visible,.np-select:focus-visible,
.np-swatch:focus-visible,.np-note:focus-visible,.np-range:focus-visible,.np-palette-item:focus-visible{
  outline:2px solid var(--np-accent);outline-offset:2px;
}
.np-only-mobile{display:none}

/* panels */
.np-panel{
  display:flex;flex-direction:column;gap:14px;padding:16px;border:1px solid var(--np-border);
  border-radius:16px;background:var(--np-surface2);animation:np-pop .16s ease;
}
.np-row{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end}
.np-row.center{align-items:center}
.np-field{display:flex;flex-direction:column;gap:5px;flex:1 1 200px;min-width:0;font-size:12.5px;font-weight:600;color:var(--np-muted)}
.np-input,.np-select{
  width:100%;min-height:38px;padding:0 12px;border:1px solid var(--np-border);border-radius:10px;
  background:var(--np-surface);color:var(--np-text);font:inherit;font-size:14px;
  transition:border-color .15s,box-shadow .15s;
}
.np-input:hover,.np-select:hover{border-color:var(--np-ring)}
.np-chip-group{display:flex;flex-wrap:wrap;gap:8px}
.np-group h4{margin:0 0 8px;font-size:12.5px;font-weight:750;letter-spacing:.04em;text-transform:uppercase;color:var(--np-muted)}
.np-hint{margin:0;font-size:12.5px;color:var(--np-muted);line-height:1.55}
.np-error{margin:0;font-size:13px;color:#dc2626;font-weight:600}
.np-count{font-size:13px;font-weight:750;color:var(--np-accent2);min-width:74px;text-align:center}
.np-seg{display:inline-flex;padding:3px;border:1px solid var(--np-border);border-radius:13px;background:var(--np-surface)}
.np-seg button{
  min-height:32px;padding:0 14px;border:0;border-radius:10px;background:transparent;color:var(--np-muted);
  font:inherit;font-size:13.5px;font-weight:600;cursor:pointer;transition:background .15s,color .15s;
}
.np-seg button:hover{color:var(--np-text)}
.np-seg button[aria-pressed="true"]{background:var(--np-grad);color:#fff;box-shadow:0 6px 14px -10px rgba(230,74,20,.9)}
.np-seg-icons button{display:inline-flex;align-items:center;justify-content:center;padding:0 10px}
.np-range{width:100%;accent-color:#ff5a1f}
.np-meter{height:8px;border-radius:99px;background:var(--np-border);overflow:hidden}
.np-meter div{height:100%;border-radius:99px;background:var(--np-grad);transition:width .28s}
.np-toggle{display:inline-flex;align-items:center;gap:8px;font-size:13.5px;font-weight:600;cursor:pointer}
.np-toggle input{width:17px;height:17px;accent-color:#ff5a1f}
.np-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(112px,1fr));gap:8px}
.np-stat{padding:10px 12px;border-radius:13px;background:var(--np-surface);border:1px solid var(--np-border)}
.np-stat b{display:block;font-size:17px;letter-spacing:-.015em}
.np-stat span{font-size:12px;color:var(--np-muted)}

/* templates */
.np-tpl-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px}
.np-tpl{
  display:flex;flex-direction:column;gap:4px;padding:12px 14px;border:1px solid var(--np-border);
  border-radius:13px;background:var(--np-surface);color:inherit;text-align:left;font:inherit;cursor:pointer;
  transition:transform .12s,border-color .15s,box-shadow .15s;
}
.np-tpl:hover{transform:translateY(-2px);border-color:var(--np-ring);box-shadow:0 14px 26px -20px rgba(0,0,0,.65)}
.np-tpl b{font-size:13.5px;font-weight:700}
.np-tpl span{font-size:12px;color:var(--np-muted);line-height:1.45}

/* editor + preview */
.np-editor-zone{display:grid;gap:14px}
.np-editor-zone[data-view="split"]{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}
.np-editor{
  position:relative;height:clamp(420px,62vh,720px);border:1px solid var(--np-border);border-radius:20px;
  background:var(--np-editor);overflow:hidden;transition:border-color .15s,box-shadow .15s;
}
.np-editor:focus-within{border-color:var(--np-accent);box-shadow:0 0 0 4px var(--np-soft)}
.np-editor[data-drag="true"]{border-color:var(--np-accent);border-style:dashed;box-shadow:0 0 0 4px var(--np-soft)}
.np-editor[data-drag="true"]::after{
  content:"Drop files to import";position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
  background:var(--np-soft);color:var(--np-accent2);font-weight:750;font-size:15px;pointer-events:none;
}
.np-text,.np-mirror{
  position:absolute;inset:0;width:100%;height:100%;margin:0;padding:22px 26px;border:0;
  font-family:var(--np-font);font-size:var(--np-size);line-height:var(--np-lh);letter-spacing:normal;
  white-space:pre-wrap;overflow-wrap:break-word;word-break:normal;tab-size:2;
  overflow-x:hidden;overflow-y:scroll;
}
.np-mirror{color:transparent;pointer-events:none;scrollbar-color:transparent transparent}
.np-mirror::-webkit-scrollbar-thumb,.np-mirror::-webkit-scrollbar-track{background:transparent}
.np-mirror mark{border-radius:4px;background:rgba(255,90,31,.3);color:transparent}
.np-mirror mark.is-active{background:#ff5a1f;box-shadow:0 0 0 2px rgba(255,90,31,.4)}
.np-text{
  z-index:1;background:transparent;color:var(--np-text);caret-color:var(--np-accent);resize:none;outline:none;
}
.np-text::placeholder{color:var(--np-muted);opacity:.7}
.np-text::selection{background:rgba(255,90,31,.28)}
.np-text::-webkit-scrollbar{width:10px}
.np-text::-webkit-scrollbar-thumb{background:var(--np-border);border-radius:99px}

.np-preview{
  height:clamp(420px,62vh,720px);padding:22px 26px;border:1px solid var(--np-border);border-radius:20px;
  background:var(--np-editor);overflow:auto;scrollbar-width:thin;
}
.np-preview::-webkit-scrollbar{width:10px}
.np-preview::-webkit-scrollbar-thumb{background:var(--np-border);border-radius:99px}
.np-preview-empty{margin:0;color:var(--np-muted);font-size:14px}
.np-md{font-family:var(--np-font);font-size:var(--np-size);line-height:var(--np-lh);color:var(--np-text);word-wrap:break-word}
.np-md > *:first-child{margin-top:0}
.np-md h1,.np-md h2,.np-md h3,.np-md h4,.np-md h5,.np-md h6{margin:1.3em 0 .5em;line-height:1.25;letter-spacing:-.015em}
.np-md h1{font-size:1.62em;border-bottom:1px solid var(--np-border);padding-bottom:.28em}
.np-md h2{font-size:1.32em}
.np-md h3{font-size:1.13em}
.np-md p{margin:.7em 0}
.np-md ul,.np-md ol{margin:.6em 0;padding-left:1.4em}
.np-md li{margin:.25em 0}
.np-md blockquote{margin:.85em 0;padding:.2em 0 .2em 1em;border-left:3px solid var(--np-accent);color:var(--np-muted)}
.np-md code{font-family:${FONT_STACKS.mono};font-size:.9em;padding:.12em .38em;border-radius:6px;background:var(--np-surface2);border:1px solid var(--np-border)}
.np-md pre{margin:.85em 0;padding:14px 16px;border-radius:13px;background:var(--np-surface2);border:1px solid var(--np-border);overflow:auto}
.np-md pre code{padding:0;border:0;background:none}
.np-md hr{border:0;border-top:1px solid var(--np-border);margin:1.5em 0}
.np-md a{color:var(--np-accent2);text-decoration:underline;text-underline-offset:2px}
.np-md .md-tasks{list-style:none;padding-left:.1em}
.np-md .md-task{display:flex;gap:.55em;align-items:flex-start}
.np-md .md-check{
  flex:none;width:1.05em;height:1.05em;margin-top:.2em;border-radius:5px;border:1.5px solid var(--np-border);
  display:inline-flex;align-items:center;justify-content:center;font-size:.72em;color:#fff;
}
.np-md .md-task.is-done .md-check{background:var(--np-accent);border-color:var(--np-accent)}
.np-md .md-task.is-done span:last-child{color:var(--np-muted);text-decoration:line-through}

/* status */
.np-status{display:flex;flex-wrap:wrap;gap:6px 16px;align-items:center;justify-content:space-between;font-size:12.5px;color:var(--np-muted)}
.np-status span{white-space:nowrap}
.np-goal{display:flex;flex-direction:column;gap:6px;font-size:12.5px;color:var(--np-muted)}
.np-toast{
  position:fixed;right:20px;bottom:20px;z-index:10001;margin:0;padding:12px 18px;border-radius:14px;
  background:var(--np-grad);color:#fff;font-size:13.5px;font-weight:650;
  box-shadow:0 20px 40px -18px rgba(230,74,20,.9);animation:np-slide .2s ease;
}
.np-foot{margin:14px 0 0;font-size:12.5px;line-height:1.55;color:var(--np-muted)}
.np-print{display:none}

/* overlay, palette, modal */
.np-overlay{
  position:fixed;inset:0;z-index:10000;display:flex;align-items:flex-start;justify-content:center;
  padding:10vh 16px;background:rgba(20,12,8,.48);backdrop-filter:blur(5px);animation:np-fade .16s ease;
}
.np-palette{
  width:100%;max-width:620px;border-radius:18px;border:1px solid var(--np-border);
  background:var(--np-surface);box-shadow:0 40px 80px -40px rgba(0,0,0,.7);overflow:hidden;
  animation:np-pop .18s ease;
}
.np-palette-search{display:flex;align-items:center;gap:10px;padding:14px 16px;border-bottom:1px solid var(--np-border);color:var(--np-muted)}
.np-palette-search input{
  flex:1;min-width:0;border:0;background:transparent;color:var(--np-text);font:inherit;font-size:15px;outline:none;
}
.np-palette-list{list-style:none;margin:0;padding:8px;max-height:52vh;overflow:auto}
.np-palette-empty{padding:18px;text-align:center;color:var(--np-muted);font-size:13.5px}
.np-palette-item{
  display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;padding:10px 12px;
  border:0;border-radius:11px;background:transparent;color:var(--np-text);font:inherit;font-size:14px;
  font-weight:600;text-align:left;cursor:pointer;
}
.np-palette-item:hover,.np-palette-item[data-active="true"]{background:var(--np-soft);color:var(--np-accent2)}
.np-kbd{
  display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:6px;
  border:1px solid var(--np-border);background:var(--np-surface2);color:var(--np-muted);
  font-family:${FONT_STACKS.mono};font-size:11px;font-weight:600;white-space:nowrap;
}
.np-modal{
  width:100%;max-width:560px;border-radius:18px;border:1px solid var(--np-border);
  background:var(--np-surface);box-shadow:0 40px 80px -40px rgba(0,0,0,.7);overflow:hidden;
  animation:np-pop .18s ease;
}
.np-modal-head{
  display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;
  border-bottom:1px solid var(--np-border);
}
.np-modal-head h3{margin:0;font-size:15.5px;font-weight:750;letter-spacing:-.01em}
.np-modal-body{padding:16px;display:flex;flex-direction:column;gap:10px;max-height:60vh;overflow:auto}
.np-shortcut{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:13.5px}
.np-shortcut span{color:var(--np-muted)}

@keyframes np-fade{from{opacity:0}to{opacity:1}}
@keyframes np-pop{from{opacity:0;transform:translateY(-6px) scale(.99)}to{opacity:1;transform:none}}
@keyframes np-slide{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes np-pulse{0%,100%{opacity:1}50%{opacity:.35}}

@media (max-width:980px){
  .np-app{grid-template-columns:minmax(0,1fr)}
  .np-side{display:none;position:static;max-height:440px}
  .np-root[data-side="open"] .np-side{display:flex}
  .np-only-mobile{display:inline-flex}
  .np-root{padding:14px;border-radius:20px}
  .np-editor-zone[data-view="split"]{grid-template-columns:minmax(0,1fr)}
}
@media (max-width:620px){
  .np-btn .np-label{display:none}
  .np-btn.has-label-keep .np-label{display:inline}
  .np-toolbar{position:static}
  .np-status{justify-content:flex-start}
}
@media (prefers-reduced-motion:reduce){
  .np-btn,.np-meter div,.np-editor,.np-note,.np-tpl,.np-toast,.np-panel,.np-palette,.np-modal{transition:none;animation:none}
}
@media print{
  body *{visibility:hidden!important}
  .np-print,.np-print *{visibility:visible!important}
  .np-print{display:block!important;position:absolute;left:0;top:0;width:100%;padding:24px;color:#000;background:#fff}
  .np-print h1{font-size:22px;margin:0 0 14px}
  .np-print pre{white-space:pre-wrap;word-wrap:break-word;font:14px/1.65 Georgia,serif;margin:0}
}
`;

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function OnlineNotepad() {
  const [store, setStore] = useState<Store>({ notes: [], activeId: "", settings: { ...DEFAULT_SETTINGS } });
  const [ready, setReady] = useState(false);
  const [storageOk, setStorageOk] = useState(true);
  const [saveState, setSaveState] = useState<SaveState>("saved");
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [storageBytes, setStorageBytes] = useState(0);
  const [message, setMessage] = useState("");

  const [panel, setPanel] = useState<PanelName | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [sideOpen, setSideOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);

  const [commandOpen, setCommandOpen] = useState(false);
  const [commandQuery, setCommandQuery] = useState("");
  const [commandIndex, setCommandIndex] = useState(0);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const [noteSearch, setNoteSearch] = useState("");
  const [sortMode, setSortMode] = useState<SortMode>("updated");

  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [useRegex, setUseRegex] = useState(false);
  const [activeMatch, setActiveMatch] = useState(0);

  const [selection, setSelection] = useState<SelectionInfo>({ line: 1, col: 1, chars: 0, words: 0 });

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const mirrorRef = useRef<HTMLDivElement | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);
  const commandInputRef = useRef<HTMLInputElement | null>(null);
  const activeMarkRef = useRef<HTMLElement | null>(null);
  const storeRef = useRef(store);
  const lastSavedRef = useRef("");
  const historyRef = useRef<Map<string, HistoryEntry>>(new Map());
  const pendingSelectionRef = useRef<PendingSelection | null>(null);
  const scrollToMatchRef = useRef(false);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const metaCacheRef = useRef(new WeakMap<Note, { title: string; preview: string; words: number }>());

  storeRef.current = store;

  const activeNote = store.notes.find((note) => note.id === store.activeId) ?? store.notes[0];
  const settings = store.settings;
  const text = activeNote?.text ?? "";

  /* ---- load ---- */
  useEffect(() => {
    let loaded: Store | null = null;
    let available = true;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) loaded = parseStore(raw);
      if (!loaded) {
        const legacy = window.localStorage.getItem(LEGACY_KEY);
        if (legacy) {
          const note = createNote(legacy);
          loaded = { notes: [note], activeId: note.id, settings: { ...DEFAULT_SETTINGS } };
        }
      }
    } catch {
      available = false;
    }
    const initial = loaded ?? freshStore();
    const serialized = JSON.stringify(initial);
    lastSavedRef.current = serialized;
    setStorageBytes(serialized.length * 2);
    setStore(initial);
    setStorageOk(available);
    if (!available) {
      setSaveState("unavailable");
      setMessage("Browser storage is unavailable. Notes stay only until you leave this page. Use Backup to keep a copy.");
    }
    setReady(true);
  }, []);

  /* ---- autosave ---- */
  useEffect(() => {
    if (!ready || !storageOk) return;
    setSaveState("saving");
    const timer = window.setTimeout(() => {
      try {
        const json = JSON.stringify(store);
        if (json !== lastSavedRef.current) {
          window.localStorage.setItem(STORAGE_KEY, json);
          lastSavedRef.current = json;
          setStorageBytes(json.length * 2);
        }
        setSavedAt(Date.now());
        setSaveState("saved");
      } catch {
        setSaveState("error");
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [store, ready, storageOk]);

  /* ---- flush on leave ---- */
  useEffect(() => {
    const flush = () => {
      const current = storeRef.current;
      if (!storageOk || !current.notes.length) return;
      try {
        const json = JSON.stringify(current);
        if (json !== lastSavedRef.current) {
          window.localStorage.setItem(STORAGE_KEY, json);
          lastSavedRef.current = json;
        }
      } catch {
        /* ignore */
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [storageOk]);

  /* ---- sync across tabs ---- */
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY || !event.newValue) return;
      const parsed = parseStore(event.newValue);
      if (!parsed) return;
      lastSavedRef.current = JSON.stringify(parsed);
      historyRef.current.clear();
      setStore(parsed);
      setMessage("Notes updated from another tab.");
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  /* ---- escape exits focus mode ---- */
  useEffect(() => {
    if (!focusMode) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !commandOpen && !shortcutsOpen) setFocusMode(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [focusMode, commandOpen, shortcutsOpen]);

  /* ---- focus command input ---- */
  useEffect(() => {
    if (!commandOpen) return;
    setCommandQuery("");
    setCommandIndex(0);
    window.requestAnimationFrame(() => commandInputRef.current?.focus());
  }, [commandOpen]);

  /* ---- clean up timers and speech ---- */
  useEffect(() => {
    return () => {
      window.clearTimeout(toastTimerRef.current);
      if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, []);

  /* ---- restore caret after programmatic edits ---- */
  useEffect(() => {
    const pending = pendingSelectionRef.current;
    const area = textareaRef.current;
    if (!pending || !area) return;
    pendingSelectionRef.current = null;
    if (pending.focus) area.focus({ preventScroll: true });
    const start = Math.min(pending.start, area.value.length);
    const end = Math.min(pending.end, area.value.length);
    area.setSelectionRange(start, end);
    setSelection(getSelectionInfo(area));
  });

  /* ---- derived data ---- */
  const stats = useMemo(() => computeStats(text), [text]);
  const previewHtml = useMemo(() => renderMarkdown(text), [text]);

  const compiled = useMemo(
    () => buildPattern(findText, useRegex, matchCase, wholeWord),
    [findText, useRegex, matchCase, wholeWord],
  );

  const matches = useMemo<Match[]>(
    () => (panel === "find" && compiled.pattern ? findMatches(text, compiled.pattern) : []),
    [panel, compiled, text],
  );

  const current = matches.length ? Math.min(activeMatch, matches.length - 1) : 0;

  const highlighted = useMemo<ReactNode[] | null>(() => {
    if (!matches.length) return null;
    const nodes: ReactNode[] = [];
    let last = 0;
    matches.forEach((match, index) => {
      if (match.start > last) nodes.push(text.slice(last, match.start));
      nodes.push(
        <mark key={index} ref={index === current ? activeMarkRef : undefined} className={index === current ? "is-active" : undefined}>
          {text.slice(match.start, match.end)}
        </mark>,
      );
      last = match.end;
    });
    nodes.push(text.slice(last));
    nodes.push("\u200b");
    return nodes;
  }, [matches, text, current]);

  useEffect(() => {
    if (!scrollToMatchRef.current) return;
    scrollToMatchRef.current = false;
    const mark = activeMarkRef.current;
    const area = textareaRef.current;
    if (!mark || !area) return;
    const top = mark.offsetTop;
    const bottom = top + mark.offsetHeight;
    if (top < area.scrollTop || bottom > area.scrollTop + area.clientHeight) {
      area.scrollTop = Math.max(0, top - area.clientHeight / 3);
    }
    if (mirrorRef.current) mirrorRef.current.scrollTop = area.scrollTop;
  }, [current, matches]);

  const noteRows = useMemo(() => {
    const query = noteSearch.trim().toLocaleLowerCase();
    const cache = metaCacheRef.current;
    const rows = store.notes.map((note) => {
      let meta = cache.get(note);
      if (!meta) {
        meta = {
          title: getTitle(note),
          preview: note.text.replace(/\s+/g, " ").trim().slice(0, 90) || "Empty note",
          words: countWords(note.text),
        };
        cache.set(note, meta);
      }
      return { note, ...meta };
    });
    const filtered = query
      ? rows.filter((row) => row.title.toLocaleLowerCase().includes(query) || row.note.text.toLocaleLowerCase().includes(query))
      : rows;
    return filtered.sort((a, b) => {
      if (a.note.pinned !== b.note.pinned) return a.note.pinned ? -1 : 1;
      if (sortMode === "title") return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
      if (sortMode === "created") return b.note.createdAt - a.note.createdAt;
      return b.note.updatedAt - a.note.updatedAt;
    });
  }, [store.notes, noteSearch, sortMode]);

  if (!ready || !activeNote) {
    return (
      <ToolShell title="Online Notepad" onReset={() => undefined} wide>
        <div className="np-root" data-theme="light">
          <style>{CSS}</style>
          <p className="np-hint">Loading your notes…</p>
        </div>
      </ToolShell>
    );
  }

  /* ------------------------------------------------------------------ */
  /*  Handlers                                                           */
  /* ------------------------------------------------------------------ */

  const notify = (value: string) => {
    setMessage(value);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setMessage(""), 4500);
  };

  const updateNote = (id: string, patch: Partial<Note>, touch = true) => {
    setStore((prev) => ({
      ...prev,
      notes: prev.notes.map((note) =>
        note.id === id ? { ...note, ...patch, updatedAt: touch ? Date.now() : note.updatedAt } : note,
      ),
    }));
  };

  const updateSettings = (patch: Partial<Settings>) => {
    setStore((prev) => ({ ...prev, settings: { ...prev.settings, ...patch } }));
  };

  const applyText = (
    id: string,
    next: string,
    mode: "typing" | "push" | "none",
    caretStart?: number,
    caretEnd?: number,
  ) => {
    const target = storeRef.current.notes.find((note) => note.id === id);
    if (!target || target.text === next) return;
    if (mode !== "none") {
      let entry = historyRef.current.get(id);
      if (!entry) {
        entry = { stack: [{ text: target.text, selStart: 0, selEnd: 0 }], index: 0, lastPush: 0, typing: false };
        historyRef.current.set(id, entry);
      }
      if (entry.index < entry.stack.length - 1) entry.stack = entry.stack.slice(0, entry.index + 1);
      const now = Date.now();
      const start = caretStart ?? entry.stack[entry.index].selStart;
      const end = caretEnd ?? start;
      if (mode === "typing" && entry.typing && entry.index > 0 && now - entry.lastPush < TYPE_COALESCE_MS) {
        entry.stack[entry.index] = { text: next, selStart: start, selEnd: end };
      } else {
        entry.stack.push({ text: next, selStart: start, selEnd: end });
        if (entry.stack.length > MAX_HISTORY) entry.stack.shift();
        entry.index = entry.stack.length - 1;
      }
      entry.lastPush = now;
      entry.typing = mode === "typing";
    }
    updateNote(id, { text: next });
  };

  const typewriterScroll = () => {
    if (!settings.typewriter) return;
    const area = textareaRef.current;
    if (!area) return;
    const before = area.value.slice(0, area.selectionStart);
    const lineIndex = before.split("\n").length - 1;
    const lineHeight = settings.fontSize * settings.lineHeight;
    const target = lineIndex * lineHeight + 22 - area.clientHeight / 2 + lineHeight / 2;
    area.scrollTop = Math.max(0, target);
    if (mirrorRef.current) mirrorRef.current.scrollTop = area.scrollTop;
  };

  const syncSelection = () => {
    const area = textareaRef.current;
    if (!area) return;
    setSelection(getSelectionInfo(area));
  };

  const stepHistory = (direction: -1 | 1) => {
    const entry = historyRef.current.get(activeNote.id);
    if (!entry) return;
    const nextIndex = entry.index + direction;
    if (nextIndex < 0 || nextIndex >= entry.stack.length) return;
    entry.index = nextIndex;
    entry.typing = false;
    const item = entry.stack[nextIndex];
    pendingSelectionRef.current = { start: item.selStart, end: item.selEnd, focus: true };
    updateNote(activeNote.id, { text: item.text });
  };

  const transform = (run: (value: string) => string, label: string, lineBased = false) => {
    const area = textareaRef.current;
    const value = activeNote.text;
    let start = 0;
    let end = value.length;
    const hasSelection = !!area && area.selectionStart !== area.selectionEnd;
    if (area && hasSelection) {
      start = area.selectionStart;
      end = area.selectionEnd;
      if (lineBased) {
        start = value.lastIndexOf("\n", start - 1) + 1;
        const nextBreak = value.indexOf("\n", end);
        end = nextBreak === -1 ? value.length : nextBreak;
      }
    }
    const target = value.slice(start, end);
    const result = run(target);
    if (result === target) {
      notify("Nothing to change.");
      return;
    }
    const next = value.slice(0, start) + result + value.slice(end);
    if (hasSelection) {
      pendingSelectionRef.current = { start, end: start + result.length, focus: true };
      applyText(activeNote.id, next, "push", start + result.length, start + result.length);
    } else {
      const caret = area ? area.selectionStart : 0;
      pendingSelectionRef.current = { start: caret, end: caret, focus: false };
      applyText(activeNote.id, next, "push", caret, caret);
    }
    notify(`${label} applied to ${hasSelection ? "selection" : "note"}.`);
  };

  const insertAtCursor = (snippet: string) => {
    const area = textareaRef.current;
    const value = activeNote.text;
    const start = area ? area.selectionStart : value.length;
    const end = area ? area.selectionEnd : value.length;
    const caret = start + snippet.length;
    pendingSelectionRef.current = { start: caret, end: caret, focus: true };
    applyText(activeNote.id, value.slice(0, start) + snippet + value.slice(end), "push", caret, caret);
  };

  const resetNote = () => {
    if (activeNote.text) {
      pendingSelectionRef.current = { start: 0, end: 0, focus: true };
      applyText(activeNote.id, "", "push", 0, 0);
    }
    setFindText("");
    setReplaceText("");
    setActiveMatch(0);
    notify("Note cleared. Press Undo to bring it back.");
  };

  /* ---- notes ---- */
  const newNote = () => {
    const note = createNote();
    setStore((prev) => ({ ...prev, notes: [note, ...prev.notes], activeId: note.id }));
    setSideOpen(false);
    setConfirmDelete(false);
    setActiveMatch(0);
    pendingSelectionRef.current = { start: 0, end: 0, focus: true };
    notify("New note created.");
  };

  const selectNote = (id: string) => {
    setStore((prev) => ({ ...prev, activeId: id }));
    setSideOpen(false);
    setConfirmDelete(false);
    setActiveMatch(0);
    setSelection({ line: 1, col: 1, chars: 0, words: 0 });
  };

  const duplicateNote = () => {
    const now = Date.now();
    const copy: Note = {
      ...activeNote,
      id: uid(),
      title: `${getTitle(activeNote)} (copy)`.slice(0, 120),
      pinned: false,
      createdAt: now,
      updatedAt: now,
    };
    setStore((prev) => ({ ...prev, notes: [copy, ...prev.notes], activeId: copy.id }));
    notify("Note duplicated.");
  };

  const deleteNote = () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    const id = activeNote.id;
    historyRef.current.delete(id);
    setStore((prev) => {
      const rest = prev.notes.filter((note) => note.id !== id);
      if (!rest.length) {
        const note = createNote();
        return { ...prev, notes: [note], activeId: note.id };
      }
      return { ...prev, notes: rest, activeId: rest[0].id };
    });
    setConfirmDelete(false);
    notify("Note deleted.");
  };

  const deleteAllNotes = () => {
    if (!confirmDeleteAll) {
      setConfirmDeleteAll(true);
      return;
    }
    historyRef.current.clear();
    const fresh = createNote();
    setStore((prev) => ({ ...prev, notes: [fresh], activeId: fresh.id }));
    setConfirmDeleteAll(false);
    notify("All notes deleted.");
  };

  const addTemplate = (template: Template) => {
    const note = createNote(template.text, template.title);
    setStore((prev) => ({ ...prev, notes: [note, ...prev.notes], activeId: note.id }));
    setPanel(null);
    setSideOpen(false);
    notify(`Created “${template.title}”.`);
  };

  /* ---- find & replace ---- */
  const openFind = () => {
    const area = textareaRef.current;
    if (area && area.selectionStart !== area.selectionEnd) {
      const selected = area.value.slice(area.selectionStart, area.selectionEnd);
      if (!selected.includes("\n") && selected.length <= 80) {
        setFindText(selected);
        setUseRegex(false);
      }
    }
    setPanel("find");
    window.requestAnimationFrame(() => findInputRef.current?.focus());
  };

  const goToMatch = (delta: number) => {
    if (!matches.length) return;
    scrollToMatchRef.current = true;
    setActiveMatch((current + delta + matches.length) % matches.length);
  };

  const replaceSingle = (match: Match, value: string): string => {
    const matched = text.slice(match.start, match.end);
    if (useRegex && compiled.pattern) {
      const single = new RegExp(compiled.pattern.source, compiled.pattern.flags.replace("g", ""));
      if (single.test(matched)) return matched.replace(single, value);
    }
    return value;
  };

  const replaceCurrent = () => {
    if (!compiled.pattern || !matches.length) {
      notify("No matches to replace.");
      return;
    }
    const match = matches[current];
    const replaced = replaceSingle(match, replaceText);
    const next = text.slice(0, match.start) + replaced + text.slice(match.end);
    const caret = match.start + replaced.length;
    scrollToMatchRef.current = true;
    pendingSelectionRef.current = { start: caret, end: caret, focus: true };
    applyText(activeNote.id, next, "push", caret, caret);
    notify("Replaced 1 match.");
  };

  const replaceAll = () => {
    if (!compiled.pattern) {
      notify("Enter text to find first.");
      return;
    }
    const total = findMatches(text, compiled.pattern, Infinity).length;
    if (!total) {
      notify("No matching text was found.");
      return;
    }
    const re = new RegExp(compiled.pattern.source, compiled.pattern.flags);
    const next = useRegex ? text.replace(re, replaceText) : text.replace(re, () => replaceText);
    setActiveMatch(0);
    applyText(activeNote.id, next, "push");
    notify(`Replaced ${total} match${total === 1 ? "" : "es"}.`);
  };

  /* ---- clipboard, export, import ---- */
  const copyText = async () => {
    const area = textareaRef.current;
    const hasSelection = !!area && area.selectionStart !== area.selectionEnd;
    const value = hasSelection && area ? area.value.slice(area.selectionStart, area.selectionEnd) : text;
    if (!value) {
      notify("There is nothing to copy yet.");
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      notify(hasSelection ? "Selection copied." : "Note copied.");
    } catch {
      notify("Copy is unavailable in this browser.");
    }
  };

  const downloadBlob = (content: string, fileName: string, type: string) => {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const exportTxt = () => {
    downloadBlob(text, `${safeFileName(getTitle(activeNote))}.txt`, "text/plain;charset=utf-8");
    notify("Text file downloaded.");
  };

  const exportMarkdown = () => {
    const title = getTitle(activeNote);
    downloadBlob(`# ${title}\n\n${text}\n`, `${safeFileName(title)}.md`, "text/markdown;charset=utf-8");
    notify("Markdown file downloaded.");
  };

  const exportHtml = () => {
    const title = getTitle(activeNote);
    const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(
      title,
    )}</title><style>body{max-width:760px;margin:48px auto;padding:0 20px;font:17px/1.7 Georgia,serif;color:#241a15}h1{font-size:30px;margin:0 0 24px}pre{white-space:pre-wrap;word-wrap:break-word;font:inherit;margin:0}</style></head><body><h1>${escapeHtml(
      title,
    )}</h1><pre>${escapeHtml(text)}</pre></body></html>`;
    downloadBlob(html, `${safeFileName(title)}.html`, "text/html;charset=utf-8");
    notify("HTML file downloaded.");
  };

  const exportBackup = () => {
    const payload = {
      app: "toolsab-online-notepad",
      version: 2,
      exportedAt: new Date().toISOString(),
      activeId: store.activeId,
      notes: store.notes,
      settings: store.settings,
    };
    downloadBlob(
      JSON.stringify(payload, null, 2),
      `notepad-backup-${new Date().toISOString().slice(0, 10)}.json`,
      "application/json",
    );
    notify(`Backup of ${store.notes.length} note${store.notes.length === 1 ? "" : "s"} downloaded.`);
  };

  const printNote = () => {
    if (!text) {
      notify("Write something first, then print or save as PDF.");
      return;
    }
    window.print();
  };

  const importFiles = async (files: FileList | File[]) => {
    const added: Note[] = [];
    let skipped = 0;
    for (const file of Array.from(files)) {
      if (file.size > MAX_FILE_BYTES) {
        skipped += 1;
        continue;
      }
      try {
        const content = (await file.text()).replace(/\r\n?/g, "\n");
        if (/\.json$/i.test(file.name)) {
          const parsed = parseStore(content);
          if (parsed) {
            parsed.notes.forEach((note) => added.push({ ...note, id: uid() }));
            continue;
          }
        }
        added.push(createNote(content, file.name.replace(/\.[^.]+$/, "")));
      } catch {
        skipped += 1;
      }
    }
    if (!added.length) {
      notify(skipped ? "Those files could not be imported. Use text files under 5 MB." : "No files selected.");
      return;
    }
    setStore((prev) => ({ ...prev, notes: [...added, ...prev.notes], activeId: added[0].id }));
    notify(`Imported ${added.length} note${added.length === 1 ? "" : "s"}${skipped ? `, skipped ${skipped}` : ""}.`);
  };

  const onImportChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (files && files.length) void importFiles(files);
    event.target.value = "";
  };

  const onDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (Array.from(event.dataTransfer.types).includes("Files")) {
      event.preventDefault();
      setDragging(true);
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    if (event.dataTransfer.files.length) {
      event.preventDefault();
      setDragging(false);
      void importFiles(event.dataTransfer.files);
    }
  };

  const toggleSpeech = () => {
    if (!("speechSynthesis" in window)) {
      notify("Read aloud is not supported in this browser.");
      return;
    }
    if (speaking) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
      return;
    }
    const area = textareaRef.current;
    const hasSelection = !!area && area.selectionStart !== area.selectionEnd;
    const content = hasSelection && area ? area.value.slice(area.selectionStart, area.selectionEnd) : text;
    if (!content.trim()) {
      notify("There is nothing to read yet.");
      return;
    }
    const utterance = new SpeechSynthesisUtterance(content);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
    setSpeaking(true);
  };

  const togglePanel = (name: PanelName) => {
    if (panel === name) {
      setPanel(null);
      return;
    }
    if (name === "find") openFind();
    else setPanel(name);
  };

  /* ---- keyboard ---- */
  const continueList = (): boolean => {
    const area = textareaRef.current;
    if (!area || area.selectionStart !== area.selectionEnd) return false;
    const value = area.value;
    const caret = area.selectionStart;
    const lineStart = value.lastIndexOf("\n", caret - 1) + 1;
    const line = value.slice(lineStart, caret);

    const task = line.match(/^(\s*)([-*+])\s+\[[ xX]\]\s+(.*)$/);
    if (task) {
      if (!task[3].trim()) return false;
      insertAtCursor(`\n${task[1]}${task[2]} [ ] `);
      return true;
    }
    const unordered = line.match(/^(\s*)([-*+])\s+(.*)$/);
    if (unordered) {
      if (!unordered[3].trim()) return false;
      insertAtCursor(`\n${unordered[1]}${unordered[2]} `);
      return true;
    }
    const ordered = line.match(/^(\s*)(\d+)([.)])\s+(.*)$/);
    if (ordered) {
      if (!ordered[4].trim()) return false;
      const next = Number(ordered[2]) + 1;
      insertAtCursor(`\n${ordered[1]}${next}${ordered[3]} `);
      return true;
    }
    return false;
  };

  const onEditorKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.code === "KeyZ") {
      event.preventDefault();
      stepHistory(event.shiftKey ? 1 : -1);
      return;
    }
    if (mod && event.code === "KeyY") {
      event.preventDefault();
      stepHistory(1);
      return;
    }
    if (event.key === "Enter" && !mod && !event.shiftKey && !event.altKey) {
      if (continueList()) event.preventDefault();
      return;
    }
    if (event.key === "Tab" && !mod && !event.altKey) {
      event.preventDefault();
      const area = event.currentTarget;
      const multiLine = area.value.slice(area.selectionStart, area.selectionEnd).includes("\n");
      if (event.shiftKey || multiLine) {
        transform(event.shiftKey ? outdentLines : indentLines, event.shiftKey ? "Outdent" : "Indent", true);
      } else {
        insertAtCursor("  ");
      }
      return;
    }
    if (event.key === "Escape") event.currentTarget.blur();
  };

  const onRootKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && key === "k") {
      event.preventDefault();
      setCommandOpen((open) => !open);
      return;
    }
    if (mod && event.key === "/") {
      event.preventDefault();
      setShortcutsOpen((open) => !open);
      return;
    }
    if (mod && key === "f") {
      event.preventDefault();
      openFind();
      return;
    }
    if (mod && key === "h") {
      event.preventDefault();
      setPanel("find");
      window.requestAnimationFrame(() => findInputRef.current?.focus());
      return;
    }
    if (mod && key === "s") {
      event.preventDefault();
      exportTxt();
      return;
    }
    if (mod && event.shiftKey && key === "f") {
      event.preventDefault();
      openFind();
      return;
    }
    if (event.altKey && event.code === "KeyN") {
      event.preventDefault();
      newNote();
    }
  };

  /* ------------------------------------------------------------------ */
  /*  Command palette                                                    */
  /* ------------------------------------------------------------------ */

  const commands: Command[] = [
    { id: "new", label: "New note", hint: "Alt+N", run: newNote },
    { id: "dup", label: "Duplicate note", run: duplicateNote },
    { id: "del", label: "Delete current note", run: deleteNote },
    { id: "find", label: "Find and replace", hint: "Ctrl+F", run: openFind },
    { id: "text-tools", label: "Open text tools", run: () => setPanel("text") },
    { id: "templates", label: "Open templates", run: () => setPanel("templates") },
    { id: "files", label: "Open export and import", run: () => setPanel("files") },
    { id: "view", label: "Open view settings", run: () => setPanel("view") },
    { id: "focus", label: "Toggle focus mode", run: () => setFocusMode((value) => !value) },
    { id: "edit-mode", label: "View: Editor only", run: () => updateSettings({ viewMode: "edit" }) },
    { id: "split-mode", label: "View: Split editor and preview", run: () => updateSettings({ viewMode: "split" }) },
    { id: "preview-mode", label: "View: Preview only", run: () => updateSettings({ viewMode: "preview" }) },
    { id: "typewriter", label: "Toggle typewriter mode", run: () => updateSettings({ typewriter: !settings.typewriter }) },
    { id: "theme-light", label: "Theme: Light", run: () => updateSettings({ theme: "light" }) },
    { id: "theme-paper", label: "Theme: Paper", run: () => updateSettings({ theme: "paper" }) },
    { id: "theme-dark", label: "Theme: Dark", run: () => updateSettings({ theme: "dark" }) },
    { id: "copy", label: "Copy note or selection", run: () => void copyText() },
    { id: "read", label: speaking ? "Stop reading aloud" : "Read aloud", run: toggleSpeech },
    { id: "txt", label: "Download as .txt", hint: "Ctrl+S", run: exportTxt },
    { id: "md", label: "Download as Markdown (.md)", run: exportMarkdown },
    { id: "html", label: "Download as web page (.html)", run: exportHtml },
    { id: "print", label: "Print or save as PDF", run: printNote },
    { id: "backup", label: "Backup all notes (.json)", run: exportBackup },
    { id: "import", label: "Import files…", run: () => importInputRef.current?.click() },
    { id: "shortcuts", label: "Keyboard shortcuts", hint: "Ctrl+/", run: () => setShortcutsOpen(true) },
    ...TEMPLATES.map<Command>((template) => ({
      id: `tpl-${template.id}`,
      label: `New from template: ${template.title}`,
      run: () => addTemplate(template),
    })),
  ];

  const filteredCommands = commandQuery.trim()
    ? commands.filter((command) => {
        const q = commandQuery.trim().toLowerCase();
        return command.label.toLowerCase().includes(q) || (command.hint ?? "").toLowerCase().includes(q);
      })
    : commands;

  const safeCommandIndex = Math.max(0, Math.min(commandIndex, filteredCommands.length - 1));

  /* ------------------------------------------------------------------ */
  /*  Render                                                             */
  /* ------------------------------------------------------------------ */

  const entry = historyRef.current.get(activeNote.id);
  const canUndo = !!entry && entry.index > 0;
  const canRedo = !!entry && entry.index < entry.stack.length - 1;
  const goalPercent = settings.goal > 0 ? Math.min(100, Math.round((stats.words / settings.goal) * 100)) : 0;
  const editorVars = {
    "--np-font": FONT_STACKS[settings.font],
    "--np-size": `${settings.fontSize}px`,
    "--np-lh": settings.lineHeight,
  } as CSSProperties;
  const saveLabel =
    saveState === "unavailable"
      ? "Storage unavailable"
      : saveState === "error"
        ? "Could not save. Download a backup"
        : saveState === "saving"
          ? "Saving…"
          : savedAt
            ? `Saved ${formatClock(savedAt)}`
            : "Saved in this browser";
  const matchLabel = !findText
    ? "Type to search"
    : !matches.length
      ? "No matches"
      : `${current + 1} of ${matches.length >= MAX_MATCHES ? `${MAX_MATCHES}+` : matches.length}`;

  return (
    <ToolShell title="Online Notepad" onReset={resetNote} wide>
      <div
        className="np-root"
        data-theme={settings.theme}
        data-focus={focusMode ? "true" : "false"}
        data-side={sideOpen ? "open" : "closed"}
        onKeyDown={onRootKeyDown}
      >
        <style>{CSS}</style>

        <div className="np-intro">
          <p>
            <strong>Your private notebook, right in the browser</strong>
            Unlimited notes, live Markdown preview, find and replace, text transforms, templates and exports. Nothing
            ever leaves your device.
          </p>
          <div className="np-badges">
            <span className="np-badge">
              <i /> {store.notes.length} note{store.notes.length === 1 ? "" : "s"} · {formatBytes(storageBytes)}
            </span>
            <span className="np-badge" data-state={saveState} aria-live="polite">
              <i /> {saveLabel}
            </span>
          </div>
        </div>

        <div className="np-app">
          {/* ---------------- Sidebar ---------------- */}
          <aside className="np-side" aria-label="Your notes">
            <div className="np-side-head">
              <h3>
                Notes <span>({store.notes.length})</span>
              </h3>
              <button type="button" className="np-btn primary small" onClick={newNote} title="New note (Alt+N)">
                <Icon name="plus" size={14} /> New note
              </button>
            </div>
            <label className="np-field">
              <span className="sr-only" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
                Search notes
              </span>
              <input
                className="np-input"
                value={noteSearch}
                onChange={(event) => setNoteSearch(event.target.value)}
                placeholder="Search all notes"
              />
            </label>
            <label className="np-field">
              <span className="sr-only" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
                Sort notes
              </span>
              <select className="np-select" value={sortMode} onChange={(event) => setSortMode(event.target.value as SortMode)}>
                <option value="updated">Recently edited</option>
                <option value="created">Newest first</option>
                <option value="title">Title A to Z</option>
              </select>
            </label>
            <div className="np-list">
              {noteRows.length === 0 && <p className="np-empty">No notes match your search.</p>}
              {noteRows.map((row) => (
                <button
                  key={row.note.id}
                  type="button"
                  className="np-note"
                  data-active={row.note.id === activeNote.id}
                  aria-current={row.note.id === activeNote.id ? "true" : undefined}
                  title={row.title}
                  onClick={() => selectNote(row.note.id)}
                >
                  <span className="np-dot" style={{ background: COLORS.find((c) => c.id === row.note.color)?.value }} />
                  <span className="np-note-body">
                    <span className="np-note-title">
                      {row.note.pinned && <Icon name="pin" size={12} />}
                      {row.title}
                    </span>
                    <span className="np-note-prev">{row.preview}</span>
                    <span className="np-note-meta">
                      {row.words} words · {formatRelative(row.note.updatedAt)}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </aside>

          {/* ---------------- Main ---------------- */}
          <main className="np-main">
            <div className="np-head">
              <button type="button" className="np-btn np-only-mobile" onClick={() => setSideOpen((open) => !open)} aria-expanded={sideOpen}>
                <Icon name="menu" /> Notes ({store.notes.length})
              </button>
              <input
                className="np-title"
                value={activeNote.title}
                onChange={(event) => updateNote(activeNote.id, { title: event.target.value.slice(0, 120) })}
                placeholder={getTitle({ ...activeNote, title: "" })}
                aria-label="Note title"
              />
              <div className="np-colors" role="group" aria-label="Note color">
                {COLORS.map((color) => (
                  <button
                    key={color.id}
                    type="button"
                    className="np-swatch"
                    style={{ background: color.value }}
                    aria-label={color.label}
                    aria-pressed={activeNote.color === color.id}
                    onClick={() => updateNote(activeNote.id, { color: color.id }, false)}
                  />
                ))}
              </div>
              <button
                type="button"
                className="np-btn icon"
                aria-pressed={activeNote.pinned}
                title={activeNote.pinned ? "Unpin note" : "Pin note to top"}
                aria-label={activeNote.pinned ? "Unpin note" : "Pin note"}
                onClick={() => updateNote(activeNote.id, { pinned: !activeNote.pinned }, false)}
              >
                <Icon name="pin" />
              </button>
              <button type="button" className="np-btn icon" title="Duplicate note" aria-label="Duplicate note" onClick={duplicateNote}>
                <Icon name="copy" />
              </button>
              <button
                type="button"
                className="np-btn danger"
                data-armed={confirmDelete}
                onClick={deleteNote}
                onBlur={() => setConfirmDelete(false)}
                title="Delete note"
              >
                <Icon name="trash" /> <span className="np-label">{confirmDelete ? "Confirm delete" : "Delete"}</span>
              </button>
            </div>

            <div className="np-toolbar" role="toolbar" aria-label="Editor tools">
              <button
                type="button"
                className="np-btn icon"
                onClick={() => setCommandOpen(true)}
                title="Command palette (Ctrl+K)"
                aria-label="Open command palette"
              >
                <Icon name="command" />
              </button>
              <span className="np-sep" />
              <button type="button" className="np-btn icon" onClick={() => stepHistory(-1)} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
                <Icon name="undo" />
              </button>
              <button type="button" className="np-btn icon" onClick={() => stepHistory(1)} disabled={!canRedo} title="Redo (Ctrl+Y)" aria-label="Redo">
                <Icon name="redo" />
              </button>
              <span className="np-sep" />
              <button type="button" className="np-btn" aria-expanded={panel === "find"} onClick={() => togglePanel("find")} title="Find and replace (Ctrl+F)">
                <Icon name="search" /> <span className="np-label">Find</span>
              </button>
              <button type="button" className="np-btn" aria-expanded={panel === "text"} onClick={() => togglePanel("text")}>
                <Icon name="type" /> <span className="np-label">Text tools</span>
              </button>
              <button type="button" className="np-btn" aria-expanded={panel === "templates"} onClick={() => togglePanel("templates")}>
                <Icon name="layers" /> <span className="np-label">Templates</span>
              </button>
              <button type="button" className="np-btn" aria-expanded={panel === "files"} onClick={() => togglePanel("files")}>
                <Icon name="file" /> <span className="np-label">Files</span>
              </button>
              <button type="button" className="np-btn" aria-expanded={panel === "view"} onClick={() => togglePanel("view")}>
                <Icon name="sliders" /> <span className="np-label">View</span>
              </button>
              <span className="np-spacer" />
              <div className="np-seg np-seg-icons" role="group" aria-label="View mode">
                <button type="button" aria-pressed={settings.viewMode === "edit"} onClick={() => updateSettings({ viewMode: "edit" })} title="Editor only">
                  <Icon name="pen" size={14} />
                </button>
                <button type="button" aria-pressed={settings.viewMode === "split"} onClick={() => updateSettings({ viewMode: "split" })} title="Split editor and preview">
                  <Icon name="columns" size={14} />
                </button>
                <button type="button" aria-pressed={settings.viewMode === "preview"} onClick={() => updateSettings({ viewMode: "preview" })} title="Preview only">
                  <Icon name="eye" size={14} />
                </button>
              </div>
              <button type="button" className="np-btn" onClick={() => void copyText()} disabled={!text} title="Copy selection or whole note">
                <Icon name="copy" /> <span className="np-label">Copy</span>
              </button>
              <button type="button" className="np-btn" onClick={toggleSpeech} aria-pressed={speaking} title="Read aloud">
                <Icon name={speaking ? "stop" : "speaker"} /> <span className="np-label">{speaking ? "Stop" : "Read"}</span>
              </button>
              <button type="button" className="np-btn" onClick={() => setFocusMode((on) => !on)} aria-pressed={focusMode} title="Focus mode (Esc to exit)">
                <Icon name={focusMode ? "minimize" : "maximize"} /> <span className="np-label">{focusMode ? "Exit focus" : "Focus"}</span>
              </button>
              <button type="button" className="np-btn primary" onClick={exportTxt} title="Download .txt (Ctrl+S)">
                <Icon name="download" /> <span className="np-label">Download</span>
              </button>
            </div>

            {/* ---------- Find & replace ---------- */}
            {panel === "find" && (
              <section className="np-panel" aria-label="Find and replace">
                <div className="np-row">
                  <label className="np-field">
                    <span>Find</span>
                    <input
                      ref={findInputRef}
                      className="np-input"
                      value={findText}
                      placeholder="Text to find"
                      onChange={(event) => {
                        setFindText(event.target.value);
                        setActiveMatch(0);
                        scrollToMatchRef.current = true;
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          goToMatch(event.shiftKey ? -1 : 1);
                        }
                      }}
                    />
                  </label>
                  <label className="np-field">
                    <span>Replace with</span>
                    <input
                      className="np-input"
                      value={replaceText}
                      placeholder="Replacement text"
                      onChange={(event) => setReplaceText(event.target.value)}
                    />
                  </label>
                </div>
                <div className="np-row center">
                  <div className="np-chip-group">
                    <button type="button" className="np-btn small" aria-pressed={matchCase} onClick={() => setMatchCase((on) => !on)}>
                      Match case
                    </button>
                    <button type="button" className="np-btn small" aria-pressed={wholeWord} onClick={() => setWholeWord((on) => !on)}>
                      Whole word
                    </button>
                    <button type="button" className="np-btn small" aria-pressed={useRegex} onClick={() => setUseRegex((on) => !on)}>
                      Regex
                    </button>
                  </div>
                  <span className="np-sep" />
                  <button type="button" className="np-btn small icon" onClick={() => goToMatch(-1)} disabled={!matches.length} aria-label="Previous match" title="Previous (Shift+Enter)">
                    <Icon name="up" size={14} />
                  </button>
                  <span className="np-count" aria-live="polite">
                    {matchLabel}
                  </span>
                  <button type="button" className="np-btn small icon" onClick={() => goToMatch(1)} disabled={!matches.length} aria-label="Next match" title="Next (Enter)">
                    <Icon name="down" size={14} />
                  </button>
                  <span className="np-spacer" />
                  <button type="button" className="np-btn small" onClick={replaceCurrent} disabled={!matches.length}>
                    Replace
                  </button>
                  <button type="button" className="np-btn small primary" onClick={replaceAll} disabled={!matches.length}>
                    Replace all
                  </button>
                </div>
                {compiled.error && <p className="np-error">{compiled.error}</p>}
                {useRegex && !compiled.error && (
                  <p className="np-hint">Regex mode: use $1, $2 in the replacement to insert captured groups.</p>
                )}
              </section>
            )}

            {/* ---------- Text tools ---------- */}
            {panel === "text" && (
              <section className="np-panel" aria-label="Text tools">
                <p className="np-hint">
                  Tools apply to the selected text. When nothing is selected, they apply to the whole note. Every change can be
                  undone.
                </p>
                {TRANSFORM_GROUPS.map((group) => (
                  <div className="np-group" key={group.title}>
                    <h4>{group.title}</h4>
                    <div className="np-chip-group">
                      {group.items.map((item) => (
                        <button key={item.label} type="button" className="np-btn small" onClick={() => transform(item.run, item.label, item.lines)}>
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
                <div className="np-group">
                  <h4>Insert at cursor</h4>
                  <div className="np-chip-group">
                    <button
                      type="button"
                      className="np-btn small"
                      onClick={() =>
                        insertAtCursor(new Date().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }))
                      }
                    >
                      Date
                    </button>
                    <button
                      type="button"
                      className="np-btn small"
                      onClick={() => insertAtCursor(new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }))}
                    >
                      Time
                    </button>
                    <button
                      type="button"
                      className="np-btn small"
                      onClick={() =>
                        insertAtCursor(
                          `${new Date().toLocaleDateString(undefined, {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          })}, ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`,
                        )
                      }
                    >
                      Date and time
                    </button>
                    <button type="button" className="np-btn small" onClick={() => insertAtCursor("\n----------------------------------------\n")}>
                      Divider
                    </button>
                  </div>
                </div>
                <div className="np-group">
                  <h4>Note statistics</h4>
                  <div className="np-stats">
                    <div className="np-stat">
                      <b>{stats.words}</b>
                      <span>Words</span>
                    </div>
                    <div className="np-stat">
                      <b>{stats.characters}</b>
                      <span>Characters</span>
                    </div>
                    <div className="np-stat">
                      <b>{stats.charactersNoSpaces}</b>
                      <span>Without spaces</span>
                    </div>
                    <div className="np-stat">
                      <b>{stats.sentences}</b>
                      <span>Sentences</span>
                    </div>
                    <div className="np-stat">
                      <b>{stats.paragraphs}</b>
                      <span>Paragraphs</span>
                    </div>
                    <div className="np-stat">
                      <b>{stats.lines}</b>
                      <span>Lines</span>
                    </div>
                    <div className="np-stat">
                      <b>{stats.reading}</b>
                      <span>Reading time</span>
                    </div>
                    <div className="np-stat">
                      <b>{stats.speaking}</b>
                      <span>Speaking time</span>
                    </div>
                  </div>
                </div>
              </section>
            )}

            {/* ---------- Templates ---------- */}
            {panel === "templates" && (
              <section className="np-panel" aria-label="Templates">
                <p className="np-hint">Start a new note from a ready-made structure. Each template opens as a separate note.</p>
                <div className="np-tpl-grid">
                  {TEMPLATES.map((template) => (
                    <button key={template.id} type="button" className="np-tpl" onClick={() => addTemplate(template)}>
                      <b>
                        <Icon name="sparkles" size={13} /> {template.title}
                      </b>
                      <span>{template.description}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* ---------- Export & import ---------- */}
            {panel === "files" && (
              <section className="np-panel" aria-label="Export and import">
                <div className="np-group">
                  <h4>Export this note</h4>
                  <div className="np-chip-group">
                    <button type="button" className="np-btn small" onClick={exportTxt}>
                      <Icon name="download" size={14} /> Text (.txt)
                    </button>
                    <button type="button" className="np-btn small" onClick={exportMarkdown}>
                      <Icon name="download" size={14} /> Markdown (.md)
                    </button>
                    <button type="button" className="np-btn small" onClick={exportHtml}>
                      <Icon name="download" size={14} /> Web page (.html)
                    </button>
                    <button type="button" className="np-btn small" onClick={printNote}>
                      <Icon name="printer" size={14} /> Print or save as PDF
                    </button>
                  </div>
                </div>
                <div className="np-group">
                  <h4>Backup and import</h4>
                  <div className="np-chip-group">
                    <button type="button" className="np-btn small" onClick={exportBackup}>
                      <Icon name="download" size={14} /> Backup all notes (.json)
                    </button>
                    <button type="button" className="np-btn small primary" onClick={() => importInputRef.current?.click()}>
                      <Icon name="upload" size={14} /> Import files
                    </button>
                    <input
                      ref={importInputRef}
                      type="file"
                      multiple
                      accept=".txt,.md,.markdown,.text,.log,.csv,.json,text/plain"
                      hidden
                      onChange={onImportChange}
                    />
                  </div>
                  <p className="np-hint" style={{ marginTop: 8 }}>
                    Import text files as new notes, or restore a backup .json. You can also drop files onto the editor.
                  </p>
                </div>
                <div className="np-group">
                  <h4>Browser storage</h4>
                  <div
                    className="np-meter"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.min(100, Math.round((storageBytes / STORAGE_BUDGET_BYTES) * 100))}
                    aria-label="Storage used"
                  >
                    <div style={{ width: `${Math.min(100, (storageBytes / STORAGE_BUDGET_BYTES) * 100)}%` }} />
                  </div>
                  <p className="np-hint" style={{ marginTop: 8 }}>
                    About {formatBytes(storageBytes)} used of roughly {formatBytes(STORAGE_BUDGET_BYTES)} typically available.
                    Download a backup before clearing browser data.
                  </p>
                </div>
                <div className="np-group">
                  <button
                    type="button"
                    className="np-btn small danger"
                    data-armed={confirmDeleteAll}
                    onClick={deleteAllNotes}
                    onBlur={() => setConfirmDeleteAll(false)}
                  >
                    <Icon name="trash" size={14} /> {confirmDeleteAll ? "Click again to delete every note" : "Delete all notes"}
                  </button>
                </div>
              </section>
            )}

            {/* ---------- View ---------- */}
            {panel === "view" && (
              <section className="np-panel" aria-label="View settings">
                <div className="np-row center">
                  <div className="np-seg" role="group" aria-label="Theme">
                    {THEMES.map((theme) => (
                      <button key={theme.id} type="button" aria-pressed={settings.theme === theme.id} onClick={() => updateSettings({ theme: theme.id })}>
                        {theme.label}
                      </button>
                    ))}
                  </div>
                  <div className="np-seg" role="group" aria-label="Layout">
                    <button type="button" aria-pressed={settings.viewMode === "edit"} onClick={() => updateSettings({ viewMode: "edit" })}>
                      Editor
                    </button>
                    <button type="button" aria-pressed={settings.viewMode === "split"} onClick={() => updateSettings({ viewMode: "split" })}>
                      Split
                    </button>
                    <button type="button" aria-pressed={settings.viewMode === "preview"} onClick={() => updateSettings({ viewMode: "preview" })}>
                      Preview
                    </button>
                  </div>
                </div>
                <div className="np-row center">
                  <label className="np-field" style={{ maxWidth: 220 }}>
                    <span>Font</span>
                    <select className="np-select" value={settings.font} onChange={(event) => updateSettings({ font: event.target.value as FontName })}>
                      <option value="sans">Sans serif</option>
                      <option value="serif">Serif</option>
                      <option value="mono">Monospace</option>
                    </select>
                  </label>
                  <label className="np-toggle">
                    <input type="checkbox" checked={settings.spellCheck} onChange={(event) => updateSettings({ spellCheck: event.target.checked })} />
                    Spell check
                  </label>
                  <label className="np-toggle">
                    <input type="checkbox" checked={settings.typewriter} onChange={(event) => updateSettings({ typewriter: event.target.checked })} />
                    Typewriter scrolling
                  </label>
                </div>
                <div className="np-row">
                  <label className="np-field">
                    <span>Text size: {settings.fontSize}px</span>
                    <input
                      className="np-range"
                      type="range"
                      min={12}
                      max={28}
                      step={1}
                      value={settings.fontSize}
                      onChange={(event) => updateSettings({ fontSize: Number(event.target.value) })}
                    />
                  </label>
                  <label className="np-field">
                    <span>Line spacing: {settings.lineHeight.toFixed(1)}</span>
                    <input
                      className="np-range"
                      type="range"
                      min={1.3}
                      max={2.2}
                      step={0.1}
                      value={settings.lineHeight}
                      onChange={(event) => updateSettings({ lineHeight: Number(event.target.value) })}
                    />
                  </label>
                  <label className="np-field" style={{ maxWidth: 200 }}>
                    <span>Word goal (0 for none)</span>
                    <input
                      className="np-input"
                      type="number"
                      min={0}
                      max={100000}
                      inputMode="numeric"
                      value={settings.goal}
                      onChange={(event) => updateSettings({ goal: clamp(Math.round(Number(event.target.value) || 0), 0, 100000) })}
                    />
                  </label>
                </div>
                <div className="np-chip-group">
                  <button type="button" className="np-btn small" onClick={() => setShortcutsOpen(true)}>
                    <Icon name="keyboard" size={14} /> Keyboard shortcuts
                  </button>
                  <button type="button" className="np-btn small" onClick={() => setCommandOpen(true)}>
                    <Icon name="command" size={14} /> Command palette (Ctrl+K)
                  </button>
                </div>
              </section>
            )}

            {/* ---------- Editor & preview ---------- */}
            <div className="np-editor-zone" data-view={settings.viewMode} style={editorVars}>
              {settings.viewMode !== "preview" && (
                <div
                  className="np-editor"
                  data-drag={dragging}
                  onDragOver={onDragOver}
                  onDragLeave={() => setDragging(false)}
                  onDrop={onDrop}
                >
                  <div ref={mirrorRef} className="np-mirror" aria-hidden="true">
                    {highlighted}
                  </div>
                  <textarea
                    ref={textareaRef}
                    className="np-text"
                    value={text}
                    onChange={(event) => {
                      const caret = event.target.selectionStart;
                      applyText(activeNote.id, event.target.value, "typing", caret, caret);
                      syncSelection();
                      typewriterScroll();
                    }}
                    onKeyDown={onEditorKeyDown}
                    onKeyUp={syncSelection}
                    onClick={syncSelection}
                    onSelect={syncSelection}
                    onScroll={(event) => {
                      if (mirrorRef.current) mirrorRef.current.scrollTop = event.currentTarget.scrollTop;
                    }}
                    placeholder="Start typing your note, or drop a text file here…"
                    spellCheck={settings.spellCheck}
                    autoCapitalize="sentences"
                    aria-label="Note text"
                  />
                </div>
              )}
              {settings.viewMode !== "edit" && (
                <div className="np-preview" aria-label="Markdown preview">
                  {text.trim() ? (
                    <div className="np-md" dangerouslySetInnerHTML={{ __html: previewHtml }} />
                  ) : (
                    <p className="np-preview-empty">Start typing to see a live Markdown preview…</p>
                  )}
                </div>
              )}
            </div>

            {settings.goal > 0 && (
              <div className="np-goal">
                <span>
                  {stats.words} of {settings.goal} words ({goalPercent}%)
                </span>
                <div className="np-meter" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={goalPercent} aria-label="Word goal progress">
                  <div style={{ width: `${goalPercent}%` }} />
                </div>
              </div>
            )}

            <div className="np-status" aria-live="polite">
              <span>
                Ln {selection.line}, Col {selection.col}
                {selection.chars > 0 ? ` · ${selection.chars} selected (${selection.words} words)` : ""}
              </span>
              <span>
                {stats.words} words · {stats.characters} characters · {stats.lines} lines
              </span>
              <span>Read {stats.reading}</span>
            </div>
          </main>
        </div>

        <p className="np-foot">
          Notes are saved on this device only. They are not encrypted, synced, or backed up, so download a backup for anything
          important and avoid sensitive information on shared computers.
        </p>

        {/* ---------------- Command palette ---------------- */}
        {commandOpen && (
          <div className="np-overlay" role="presentation" onMouseDown={() => setCommandOpen(false)}>
            <div className="np-palette" role="dialog" aria-modal="true" aria-label="Command palette" onMouseDown={(event) => event.stopPropagation()}>
              <div className="np-palette-search">
                <Icon name="search" size={18} />
                <input
                  ref={commandInputRef}
                  value={commandQuery}
                  onChange={(event) => {
                    setCommandQuery(event.target.value);
                    setCommandIndex(0);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "ArrowDown") {
                      event.preventDefault();
                      setCommandIndex((index) => Math.min(index + 1, filteredCommands.length - 1));
                    } else if (event.key === "ArrowUp") {
                      event.preventDefault();
                      setCommandIndex((index) => Math.max(index - 1, 0));
                    } else if (event.key === "Enter") {
                      event.preventDefault();
                      const command = filteredCommands[safeCommandIndex];
                      if (command) {
                        setCommandOpen(false);
                        command.run();
                      }
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      setCommandOpen(false);
                    }
                  }}
                  placeholder="Type a command…"
                  aria-label="Search commands"
                />
                <span className="np-kbd">Esc</span>
              </div>
              <ul className="np-palette-list" role="listbox">
                {filteredCommands.length === 0 && <li className="np-palette-empty">No matching commands</li>}
                {filteredCommands.map((command, index) => (
                  <li key={command.id}>
                    <button
                      type="button"
                      className="np-palette-item"
                      data-active={index === safeCommandIndex}
                      onMouseEnter={() => setCommandIndex(index)}
                      onClick={() => {
                        setCommandOpen(false);
                        command.run();
                      }}
                    >
                      <span>{command.label}</span>
                      {command.hint && <span className="np-kbd">{command.hint}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {/* ---------------- Shortcuts ---------------- */}
        {shortcutsOpen && (
          <div className="np-overlay" role="presentation" onMouseDown={() => setShortcutsOpen(false)}>
            <div className="np-modal" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onMouseDown={(event) => event.stopPropagation()}>
              <div className="np-modal-head">
                <h3>Keyboard shortcuts</h3>
                <button type="button" className="np-btn icon" onClick={() => setShortcutsOpen(false)} aria-label="Close shortcuts">
                  <Icon name="x" />
                </button>
              </div>
              <div className="np-modal-body">
                {[
                  ["Ctrl / ⌘ + K", "Command palette"],
                  ["Ctrl / ⌘ + F", "Find and replace"],
                  ["Ctrl / ⌘ + H", "Find and replace"],
                  ["Ctrl / ⌘ + Shift + F", "Find and replace"],
                  ["Ctrl / ⌘ + S", "Download .txt"],
                  ["Ctrl / ⌘ + Z", "Undo"],
                  ["Ctrl / ⌘ + Y", "Redo"],
                  ["Ctrl / ⌘ + Shift + Z", "Redo"],
                  ["Alt + N", "New note"],
                  ["Tab / Shift + Tab", "Indent / outdent"],
                  ["Enter", "Continue lists automatically"],
                  ["Esc", "Leave editor or focus mode"],
                  ["Ctrl / ⌘ + /", "Toggle this panel"],
                ].map(([keys, label]) => (
                  <div className="np-shortcut" key={keys}>
                    <span>{label}</span>
                    <span className="np-kbd">{keys}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {message && (
          <p className="np-toast" role="status">
            {message}
          </p>
        )}

        <div className="np-print" aria-hidden="true">
          <h1>{getTitle(activeNote)}</h1>
          <pre>{text}</pre>
        </div>
      </div>
    </ToolShell>
  );
}