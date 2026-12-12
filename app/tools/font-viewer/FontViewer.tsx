"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type FontAxis = { tag: string; name: string; min: number; def: number; max: number };
type FontInstance = { name: string; coords: Record<string, number> };

type FontMeta = {
  container: "sfnt" | "woff" | "woff2" | "unknown";
  outline: "TrueType" | "CFF" | "CFF2" | "Unknown";
  names: Record<number, string>;
  unitsPerEm?: number;
  glyphCount?: number;
  ascender?: number;
  descender?: number;
  lineGap?: number;
  xHeight?: number;
  capHeight?: number;
  weightClass?: number;
  widthClass?: number;
  italic: boolean;
  bold: boolean;
  monospace: boolean;
  hasColor: boolean;
  axes: FontAxis[];
  instances: FontInstance[];
  features: string[];
  codepoints: number[];
  limited?: string;
};

type FontItem = {
  id: string;
  name: string;
  fileName: string;
  family: string;
  face: FontFace;
  size: number;
  addedAt: number;
  data: ArrayBuffer;
  favorite: boolean;
  meta: FontMeta;
  cpSet: Set<number>;
};

type StoredFont = {
  id: string;
  name: string;
  fileName: string;
  size: number;
  addedAt: number;
  data: ArrayBuffer;
  favorite?: boolean;
};

type ToastType = "success" | "error" | "info";
type Toast = { id: string; type: ToastType; message: string };
type Tab = "preview" | "specimen" | "compare" | "glyphs" | "info" | "css";
type SortKey = "recent" | "name" | "size";
type Align = "left" | "center" | "right" | "justify";
type Transform = "none" | "uppercase" | "lowercase" | "capitalize";
type SnippetKind = "css" | "tailwind" | "next" | "html";
type UiTheme = "light" | "dark";

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const SUPPORTED_EXTENSIONS = [".ttf", ".otf", ".woff", ".woff2"];
const DB_NAME = "toolsab-font-viewer";
const STORE_NAME = "fonts";
const SETTINGS_KEY = "toolsab-font-viewer-settings";
const GLYPH_PAGE = 420;

const BACKGROUNDS = {
  light: { label: "Light", bg: "#ffffff", fg: "#18181b" },
  cream: { label: "Cream", bg: "#fff5df", fg: "#3f3527" },
  paper: { label: "Paper", bg: "#f3f0e9", fg: "#2e2a24" },
  midnight: { label: "Midnight", bg: "#1b1b21", fg: "#f4f4f5" },
  ink: { label: "Ink", bg: "#0f172a", fg: "#e2e8f0" },
  brand: { label: "Brand", bg: "#ff5a1f", fg: "#ffffff" },
} as const;

type BgKey = keyof typeof BACKGROUNDS;

const SAMPLE_TEXTS: { label: string; value: string }[] = [
  { label: "Pangram", value: "The quick brown fox jumps over the lazy dog." },
  { label: "Headline", value: "Design is intelligence made visible" },
  {
    label: "Alphabet",
    value: "ABCDEFGHIJKLMNOPQRSTUVWXYZ\nabcdefghijklmnopqrstuvwxyz",
  },
  { label: "Numerals", value: "0123456789 .,:;!?@#$%&*()[]{}<>+-=/" },
  {
    label: "Paragraph",
    value:
      "Typography is the craft of endowing human language with a durable visual form. Good type makes reading effortless, guiding the eye across the page with rhythm, contrast and quiet confidence.",
  },
  {
    label: "Specimen",
    value: "Aa Bb Cc Dd Ee Ff Gg\nHamburgefonstiv 0123\nRg — Ag — Ww — Mm",
  },
  {
    label: "Ligatures",
    value: "fi fl ffi ffl — office affluent fjord\n1/2 3/4 1st 2nd H₂O E=mc²",
  },
  { label: "Bengali", value: "আমার সোনার বাংলা, আমি তোমায় ভালোবাসি" },
  { label: "Hindi", value: "हर इंसान की अपनी एक अलग पहचान होती है" },
];

const GLYPH_FALLBACK =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*()-_=+[]{};:'\",.<>/?\\|`~€£¥©®™°±×÷"
    .split("")
    .map((c) => c.codePointAt(0) as number);

const WATERFALL_SIZES = [10, 12, 14, 16, 18, 24, 32, 48, 64, 96];

const UNICODE_BLOCKS: [string, number, number][] = [
  ["Basic Latin", 0x0020, 0x007f],
  ["Latin-1 Supplement", 0x0080, 0x00ff],
  ["Latin Extended-A", 0x0100, 0x017f],
  ["Latin Extended-B", 0x0180, 0x024f],
  ["IPA Extensions", 0x0250, 0x02af],
  ["Spacing Modifiers", 0x02b0, 0x02ff],
  ["Combining Diacritics", 0x0300, 0x036f],
  ["Greek & Coptic", 0x0370, 0x03ff],
  ["Cyrillic", 0x0400, 0x04ff],
  ["Armenian", 0x0530, 0x058f],
  ["Hebrew", 0x0590, 0x05ff],
  ["Arabic", 0x0600, 0x06ff],
  ["Devanagari", 0x0900, 0x097f],
  ["Bengali", 0x0980, 0x09ff],
  ["Gurmukhi", 0x0a00, 0x0a7f],
  ["Gujarati", 0x0a80, 0x0aff],
  ["Oriya (Odia)", 0x0b00, 0x0b7f],
  ["Tamil", 0x0b80, 0x0bff],
  ["Telugu", 0x0c00, 0x0c7f],
  ["Kannada", 0x0c80, 0x0cff],
  ["Malayalam", 0x0d00, 0x0d7f],
  ["Thai", 0x0e00, 0x0e7f],
  ["Georgian", 0x10a0, 0x10ff],
  ["Hangul Jamo", 0x1100, 0x11ff],
  ["Latin Extended Additional", 0x1e00, 0x1eff],
  ["Greek Extended", 0x1f00, 0x1fff],
  ["General Punctuation", 0x2000, 0x206f],
  ["Super & Subscripts", 0x2070, 0x209f],
  ["Currency Symbols", 0x20a0, 0x20cf],
  ["Letterlike Symbols", 0x2100, 0x214f],
  ["Number Forms", 0x2150, 0x218f],
  ["Arrows", 0x2190, 0x21ff],
  ["Math Operators", 0x2200, 0x22ff],
  ["Misc Technical", 0x2300, 0x23ff],
  ["Box Drawing", 0x2500, 0x257f],
  ["Block Elements", 0x2580, 0x259f],
  ["Geometric Shapes", 0x25a0, 0x25ff],
  ["Misc Symbols", 0x2600, 0x26ff],
  ["Dingbats", 0x2700, 0x27bf],
  ["CJK Symbols", 0x3000, 0x303f],
  ["Hiragana", 0x3040, 0x309f],
  ["Katakana", 0x30a0, 0x30ff],
  ["CJK Unified Ideographs", 0x4e00, 0x9fff],
  ["Hangul Syllables", 0xac00, 0xd7af],
  ["Private Use", 0xe000, 0xf8ff],
  ["Alphabetic Presentation", 0xfb00, 0xfb4f],
  ["Arabic Presentation B", 0xfe70, 0xfeff],
  ["Half & Fullwidth Forms", 0xff00, 0xffef],
  ["Emoji & Pictographs", 0x1f300, 0x1faff],
];

const AXIS_NAMES: Record<string, string> = {
  wght: "Weight",
  wdth: "Width",
  slnt: "Slant",
  ital: "Italic",
  opsz: "Optical size",
  GRAD: "Grade",
  CASL: "Casual",
  CRSV: "Cursive",
  MONO: "Monospace",
  SOFT: "Softness",
  WONK: "Wonky",
  FILL: "Fill",
  XOPQ: "Thick stroke",
  XTRA: "Counter width",
  YOPQ: "Thin stroke",
  YTLC: "Lowercase height",
  YTUC: "Uppercase height",
};

const FEATURE_INFO: Record<string, string> = {
  liga: "Standard ligatures",
  clig: "Contextual ligatures",
  dlig: "Discretionary ligatures",
  hlig: "Historical ligatures",
  calt: "Contextual alternates",
  kern: "Kerning",
  smcp: "Small caps",
  c2sc: "Caps to small caps",
  pcap: "Petite caps",
  c2pc: "Caps to petite caps",
  onum: "Oldstyle figures",
  lnum: "Lining figures",
  pnum: "Proportional figures",
  tnum: "Tabular figures",
  frac: "Fractions",
  afrc: "Alternative fractions",
  zero: "Slashed zero",
  ordn: "Ordinals",
  sups: "Superscript",
  subs: "Subscript",
  sinf: "Scientific inferiors",
  swsh: "Swashes",
  cswh: "Contextual swashes",
  salt: "Stylistic alternates",
  nalt: "Alternate annotation",
  case: "Case-sensitive forms",
  cpsp: "Capital spacing",
  titl: "Titling forms",
  hist: "Historical forms",
  locl: "Localized forms",
  ccmp: "Glyph composition",
  mark: "Mark positioning",
  mkmk: "Mark-to-mark positioning",
  rlig: "Required ligatures",
  init: "Initial forms",
  medi: "Medial forms",
  fina: "Final forms",
  isol: "Isolated forms",
};

const USER_FEATURE_RE =
  /^(liga|clig|dlig|hlig|calt|kern|smcp|c2sc|pcap|c2pc|onum|lnum|pnum|tnum|frac|afrc|zero|ordn|sups|subs|sinf|swsh|cswh|salt|nalt|case|cpsp|titl|hist|ss\d\d|cv\d\d)$/;

const DEFAULT_ON_FEATURES = new Set(["liga", "clig", "calt", "kern"]);

const WEIGHT_LABELS: Record<number, string> = {
  100: "Thin",
  200: "Extra Light",
  300: "Light",
  400: "Regular",
  500: "Medium",
  600: "Semi Bold",
  700: "Bold",
  800: "Extra Bold",
  900: "Black",
};

const TABS: [Tab, string][] = [
  ["preview", "Preview"],
  ["specimen", "Specimen"],
  ["compare", "Compare"],
  ["glyphs", "Glyphs"],
  ["info", "Details"],
  ["css", "Export"],
];

/* ------------------------------------------------------------------ */
/* Generic helpers                                                     */
/* ------------------------------------------------------------------ */

const uid = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const familyNameFor = (id: string) =>
  `ToolsABFont_${id.replace(/[^a-zA-Z0-9]/g, "")}`;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const extOf = (fileName: string) =>
  fileName.slice(fileName.lastIndexOf(".") + 1).toLowerCase();

const formatFor = (fileName: string) => {
  const ext = extOf(fileName);
  if (ext === "woff2") return "woff2";
  if (ext === "woff") return "woff";
  if (ext === "ttf") return "truetype";
  if (ext === "otf") return "opentype";
  return "woff2";
};

const mimeFor = (fileName: string) => {
  const ext = extOf(fileName);
  if (ext === "woff2") return "font/woff2";
  if (ext === "woff") return "font/woff";
  if (ext === "otf") return "font/otf";
  return "font/ttf";
};

const transformText = (text: string, mode: Transform) => {
  if (mode === "uppercase") return text.toUpperCase();
  if (mode === "lowercase") return text.toLowerCase();
  if (mode === "capitalize")
    return text.replace(/(^|\s)(\S)/g, (_m, s: string, c: string) => s + c.toUpperCase());
  return text;
};

const weightLabel = (weight: number) =>
  WEIGHT_LABELS[clamp(Math.round(weight / 100) * 100, 100, 900)] ?? "";

const hex = (cp: number, pad = 4) =>
  cp.toString(16).toUpperCase().padStart(pad, "0");

const toBase64 = (buffer: ArrayBuffer) => {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(
      null,
      Array.from(bytes.subarray(i, i + chunk))
    );
  }
  return btoa(binary);
};

const triggerDownload = (blob: Blob, fileName: string) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
};

const slugify = (value: string) =>
  value.trim().replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "font";

const describeFeature = (tag: string) => {
  if (FEATURE_INFO[tag]) return FEATURE_INFO[tag];
  if (/^ss\d\d$/.test(tag)) return `Stylistic set ${Number(tag.slice(2))}`;
  if (/^cv\d\d$/.test(tag)) return `Character variant ${Number(tag.slice(2))}`;
  return "OpenType feature";
};

const MARK_RE: RegExp | null = (() => {
  try {
    return new RegExp("^\\p{M}$", "u");
  } catch {
    return null;
  }
})();

const isRenderable = (cp: number) =>
  cp > 0x20 &&
  !(cp >= 0x7f && cp <= 0xa0) &&
  cp !== 0xad &&
  !(cp >= 0x200b && cp <= 0x200f) &&
  !(cp >= 0x2028 && cp <= 0x202e) &&
  cp !== 0xfeff &&
  !(cp >= 0xd800 && cp <= 0xdfff);

const glyphText = (cp: number) => {
  const char = String.fromCodePoint(cp);
  return MARK_RE && MARK_RE.test(char) ? `\u25CC${char}` : char;
};

/* ------------------------------------------------------------------ */
/* Font binary parser (TTF / OTF / WOFF / WOFF2)                       */
/* ------------------------------------------------------------------ */

const WOFF2_TAGS = [
  "cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm",
  "glyf", "loca", "prep", "CFF ", "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern",
  "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC",
  "JSTF", "MATH", "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix", "acnt", "avar",
  "bdat", "bloc", "bsln", "cvar", "fdsc", "feat", "fmtx", "fvar", "gvar", "hsty",
  "just", "lcar", "mort", "morx", "opbd", "prop", "trak", "Zapf", "Silf", "Glat",
  "Gloc", "Feat", "Sill",
];

type TableReader = {
  container: FontMeta["container"];
  tags: string[];
  get: (tag: string) => Promise<DataView | null>;
};

const tagAt = (v: DataView, o: number) =>
  String.fromCharCode(
    v.getUint8(o),
    v.getUint8(o + 1),
    v.getUint8(o + 2),
    v.getUint8(o + 3)
  );

async function inflate(data: Uint8Array, format: string): Promise<Uint8Array> {
  const Stream = DecompressionStream as unknown as new (
    format: string
  ) => DecompressionStream;
  const stream = new Blob([data as unknown as BlobPart])
    .stream()
    .pipeThrough(new Stream(format));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function openTables(buffer: ArrayBuffer): Promise<TableReader | null> {
  const view = new DataView(buffer);
  if (view.byteLength < 12) return null;
  const sig = tagAt(view, 0);

  if (sig === "wOFF") {
    const count = view.getUint16(12);
    const entries = new Map<string, { offset: number; comp: number; orig: number }>();
    for (let i = 0; i < count; i++) {
      const o = 44 + i * 20;
      entries.set(tagAt(view, o), {
        offset: view.getUint32(o + 4),
        comp: view.getUint32(o + 8),
        orig: view.getUint32(o + 12),
      });
    }
    return {
      container: "woff",
      tags: Array.from(entries.keys()),
      get: async (tag) => {
        const e = entries.get(tag);
        if (!e || e.offset + e.comp > buffer.byteLength) return null;
        if (e.comp === e.orig) return new DataView(buffer, e.offset, e.orig);
        const out = await inflate(new Uint8Array(buffer, e.offset, e.comp), "deflate");
        return new DataView(out.buffer as ArrayBuffer, out.byteOffset, out.byteLength);
      },
    };
  }

  if (sig === "wOF2") {
    const count = view.getUint16(12);
    const totalCompressed = view.getUint32(20);
    let p = 48;
    const readBase128 = () => {
      let acc = 0;
      for (let i = 0; i < 5; i++) {
        const b = view.getUint8(p++);
        acc = acc * 128 + (b & 0x7f);
        if (!(b & 0x80)) return acc;
      }
      throw new Error("Bad UIntBase128");
    };
    const offsets = new Map<string, { offset: number; len: number }>();
    const transformed = new Set<string>();
    let running = 0;
    for (let i = 0; i < count; i++) {
      const flags = view.getUint8(p++);
      const idx = flags & 0x3f;
      let tag: string;
      if (idx === 63) {
        tag = tagAt(view, p);
        p += 4;
      } else {
        tag = WOFF2_TAGS[idx];
      }
      const version = (flags >> 6) & 3;
      const orig = readBase128();
      const isTransformed =
        tag === "glyf" || tag === "loca" ? version === 0 : version !== 0;
      const len = isTransformed ? readBase128() : orig;
      if (isTransformed) transformed.add(tag);
      offsets.set(tag, { offset: running, len });
      running += len;
    }
    const compressed = new Uint8Array(buffer, p, Math.min(totalCompressed, buffer.byteLength - p));
    let dataPromise: Promise<Uint8Array> | null = null;
    return {
      container: "woff2",
      tags: Array.from(offsets.keys()),
      get: async (tag) => {
        const e = offsets.get(tag);
        if (!e || transformed.has(tag)) return null;
        if (!dataPromise) dataPromise = inflate(compressed, "brotli");
        const data = await dataPromise;
        if (e.offset + e.len > data.byteLength) return null;
        return new DataView(data.buffer as ArrayBuffer, data.byteOffset + e.offset, e.len);
      },
    };
  }

  const version = view.getUint32(0);
  if (version === 0x00010000 || sig === "OTTO" || sig === "true") {
    const count = view.getUint16(4);
    const entries = new Map<string, { offset: number; length: number }>();
    for (let i = 0; i < count; i++) {
      const o = 12 + i * 16;
      entries.set(tagAt(view, o), {
        offset: view.getUint32(o + 8),
        length: view.getUint32(o + 12),
      });
    }
    return {
      container: "sfnt",
      tags: Array.from(entries.keys()),
      get: async (tag) => {
        const e = entries.get(tag);
        if (!e || e.offset + e.length > buffer.byteLength) return null;
        return new DataView(buffer, e.offset, e.length);
      },
    };
  }

  return null;
}

function parseNameTable(v: DataView): Record<number, string> {
  const best = new Map<number, { score: number; text: string }>();
  const count = v.getUint16(2);
  const stringOffset = v.getUint16(4);
  for (let i = 0; i < count; i++) {
    const o = 6 + i * 12;
    if (o + 12 > v.byteLength) break;
    const platform = v.getUint16(o);
    const lang = v.getUint16(o + 4);
    const id = v.getUint16(o + 6);
    const len = v.getUint16(o + 8);
    const start = stringOffset + v.getUint16(o + 10);
    if (start + len > v.byteLength) continue;
    let text = "";
    if (platform === 3 || platform === 0) {
      for (let j = 0; j + 1 < len; j += 2) text += String.fromCharCode(v.getUint16(start + j));
    } else if (platform === 1) {
      for (let j = 0; j < len; j++) text += String.fromCharCode(v.getUint8(start + j));
    } else continue;
    text = text.replace(/\0/g, "").trim();
    if (!text) continue;
    const score =
      platform === 3 && lang === 0x409 ? 4 : platform === 3 ? 3 : platform === 0 ? 2 : 1;
    const prev = best.get(id);
    if (!prev || score > prev.score) best.set(id, { score, text });
  }
  const out: Record<number, string> = {};
  best.forEach((entry, id) => {
    out[id] = entry.text;
  });
  return out;
}

function parseCmap(v: DataView): number[] {
  const out = new Set<number>();
  const count = v.getUint16(2);
  const seen = new Set<number>();
  for (let i = 0; i < count; i++) {
    const o = 4 + i * 8;
    if (o + 8 > v.byteLength) break;
    const platform = v.getUint16(o);
    const off = v.getUint32(o + 4);
    if (platform === 1 || seen.has(off) || off + 4 > v.byteLength) continue;
    seen.add(off);
    const format = v.getUint16(off);

    if (format === 4) {
      const segX2 = v.getUint16(off + 6);
      const segCount = segX2 / 2;
      const endO = off + 14;
      const startO = endO + segX2 + 2;
      const deltaO = startO + segX2;
      const rangeO = deltaO + segX2;
      for (let s = 0; s < segCount; s++) {
        const end = v.getUint16(endO + s * 2);
        const start = v.getUint16(startO + s * 2);
        const delta = v.getInt16(deltaO + s * 2);
        const rangeOffset = v.getUint16(rangeO + s * 2);
        if (start > end || start === 0xffff) continue;
        for (let c = start; c <= end && c < 0xffff; c++) {
          let gid: number;
          if (rangeOffset === 0) {
            gid = (c + delta) & 0xffff;
          } else {
            const addr = rangeO + s * 2 + rangeOffset + (c - start) * 2;
            if (addr + 2 > v.byteLength) continue;
            gid = v.getUint16(addr);
            if (gid !== 0) gid = (gid + delta) & 0xffff;
          }
          if (gid !== 0) out.add(c);
        }
      }
    } else if (format === 12) {
      const groups = v.getUint32(off + 12);
      for (let g = 0; g < groups; g++) {
        const go = off + 16 + g * 12;
        if (go + 12 > v.byteLength) break;
        const start = v.getUint32(go);
        const end = v.getUint32(go + 4);
        const startGlyph = v.getUint32(go + 8);
        if (end < start || end > 0x10ffff || end - start > 0x20000) continue;
        for (let c = start; c <= end; c++) {
          if (startGlyph + (c - start) !== 0) out.add(c);
        }
      }
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}

function parseFeatureTags(v: DataView): string[] {
  const listOffset = v.getUint16(6);
  const count = v.getUint16(listOffset);
  const tags: string[] = [];
  for (let i = 0; i < count; i++) {
    const o = listOffset + 2 + i * 6;
    if (o + 6 > v.byteLength) break;
    tags.push(tagAt(v, o));
  }
  return tags;
}

const emptyMeta = (): FontMeta => ({
  container: "unknown",
  outline: "Unknown",
  names: {},
  italic: false,
  bold: false,
  monospace: false,
  hasColor: false,
  axes: [],
  instances: [],
  features: [],
  codepoints: [],
});

async function parseFontMeta(buffer: ArrayBuffer): Promise<FontMeta> {
  const meta = emptyMeta();
  let reader: TableReader | null = null;
  try {
    reader = await openTables(buffer);
  } catch {
    reader = null;
  }
  if (!reader) {
    meta.limited = "Detailed metadata could not be read from this file.";
    return meta;
  }
  meta.container = reader.container;
  const tags = reader.tags;
  const has = (tag: string) => tags.includes(tag);
  const open = reader;
  const table = async (tag: string) => {
    try {
      return await open.get(tag);
    } catch {
      return null;
    }
  };

  meta.outline = has("glyf")
    ? "TrueType"
    : has("CFF2")
    ? "CFF2"
    : has("CFF ")
    ? "CFF"
    : "Unknown";
  meta.hasColor = ["COLR", "CBDT", "sbix", "SVG "].some(has);

  if (reader.container === "woff2") {
    try {
      await reader.get(has("head") ? "head" : tags[0]);
    } catch {
      meta.limited =
        "This browser can't decompress WOFF2 tables, so detailed metadata is unavailable. The font still previews normally — try WOFF, TTF or OTF for full details.";
      return meta;
    }
  }

  try {
    const name = await table("name");
    if (name) meta.names = parseNameTable(name);
  } catch {
    /* ignore */
  }

  try {
    const head = await table("head");
    if (head && head.byteLength >= 46) {
      meta.unitsPerEm = head.getUint16(18);
      const macStyle = head.getUint16(44);
      meta.bold = !!(macStyle & 1);
      meta.italic = !!(macStyle & 2);
    }
  } catch {
    /* ignore */
  }

  try {
    const maxp = await table("maxp");
    if (maxp && maxp.byteLength >= 6) meta.glyphCount = maxp.getUint16(4);
  } catch {
    /* ignore */
  }

  try {
    const hhea = await table("hhea");
    if (hhea && hhea.byteLength >= 10) {
      meta.ascender = hhea.getInt16(4);
      meta.descender = hhea.getInt16(6);
      meta.lineGap = hhea.getInt16(8);
    }
  } catch {
    /* ignore */
  }

  try {
    const os2 = await table("OS/2");
    if (os2 && os2.byteLength >= 8) {
      meta.weightClass = os2.getUint16(4);
      meta.widthClass = os2.getUint16(6);
      if (os2.byteLength >= 64) {
        const sel = os2.getUint16(62);
        if (sel & 1) meta.italic = true;
        if (sel & 32) meta.bold = true;
      }
      if (os2.byteLength >= 90 && os2.getUint16(0) >= 2) {
        meta.xHeight = os2.getInt16(86);
        meta.capHeight = os2.getInt16(88);
      }
    }
  } catch {
    /* ignore */
  }

  try {
    const post = await table("post");
    if (post && post.byteLength >= 16) meta.monospace = post.getUint32(12) !== 0;
  } catch {
    /* ignore */
  }

  try {
    const fvar = await table("fvar");
    if (fvar && fvar.byteLength >= 16) {
      const axesOffset = fvar.getUint16(4);
      const axisCount = fvar.getUint16(8);
      const axisSize = fvar.getUint16(10);
      const instanceCount = fvar.getUint16(12);
      const instanceSize = fvar.getUint16(14);
      const axes: FontAxis[] = [];
      for (let i = 0; i < axisCount; i++) {
        const o = axesOffset + i * axisSize;
        if (o + 20 > fvar.byteLength) break;
        const tag = tagAt(fvar, o);
        axes.push({
          tag,
          min: fvar.getInt32(o + 4) / 65536,
          def: fvar.getInt32(o + 8) / 65536,
          max: fvar.getInt32(o + 12) / 65536,
          name: AXIS_NAMES[tag] ?? meta.names[fvar.getUint16(o + 18)] ?? tag,
        });
      }
      const instances: FontInstance[] = [];
      const base = axesOffset + axisCount * axisSize;
      for (let i = 0; i < instanceCount; i++) {
        const o = base + i * instanceSize;
        if (o + 4 + axisCount * 4 > fvar.byteLength) break;
        const coords: Record<string, number> = {};
        axes.forEach((axis, idx) => {
          coords[axis.tag] = fvar.getInt32(o + 4 + idx * 4) / 65536;
        });
        const label = meta.names[fvar.getUint16(o)] ?? `Instance ${i + 1}`;
        instances.push({ name: label, coords });
      }
      meta.axes = axes;
      meta.instances = instances;
    }
  } catch {
    /* ignore */
  }

  try {
    const found = new Set<string>();
    for (const tag of ["GSUB", "GPOS"]) {
      const t = await table(tag);
      if (t && t.byteLength >= 10) {
        try {
          parseFeatureTags(t).forEach((f) => found.add(f));
        } catch {
          /* ignore */
        }
      }
    }
    meta.features = Array.from(found).sort();
  } catch {
    /* ignore */
  }

  try {
    const cmap = await table("cmap");
    if (cmap && cmap.byteLength >= 4) meta.codepoints = parseCmap(cmap);
  } catch {
    /* ignore */
  }

  return meta;
}

/* ------------------------------------------------------------------ */
/* Font item helpers                                                   */
/* ------------------------------------------------------------------ */

const defaultNameFor = (meta: FontMeta, fileName: string) =>
  meta.names[4] ||
  [meta.names[16] || meta.names[1], meta.names[17] || meta.names[2]]
    .filter(Boolean)
    .join(" ") ||
  fileName.replace(/\.[^.]+$/, "");

async function createFontItem(input: {
  id: string;
  name?: string;
  fileName: string;
  size: number;
  addedAt: number;
  data: ArrayBuffer;
  favorite: boolean;
}): Promise<FontItem> {
  let meta = emptyMeta();
  try {
    meta = await parseFontMeta(input.data);
  } catch {
    meta.limited = "Detailed metadata could not be read from this file.";
  }

  const family = familyNameFor(input.id);
  const descriptors: FontFaceDescriptors = {};
  const wght = meta.axes.find((a) => a.tag === "wght");
  const wdth = meta.axes.find((a) => a.tag === "wdth");
  if (wght) descriptors.weight = `${wght.min} ${wght.max}`;
  else if (meta.weightClass) descriptors.weight = String(meta.weightClass);
  if (wdth) descriptors.stretch = `${wdth.min}% ${wdth.max}%`;
  if (meta.italic) descriptors.style = "italic";

  const face = new FontFace(family, input.data, descriptors);
  await face.load();
  document.fonts.add(face);

  return {
    id: input.id,
    name: input.name ?? defaultNameFor(meta, input.fileName),
    fileName: input.fileName,
    family,
    face,
    size: input.size,
    addedAt: input.addedAt,
    data: input.data,
    favorite: input.favorite,
    meta,
    cpSet: new Set(meta.codepoints),
  };
}

const toStored = (font: FontItem): StoredFont => ({
  id: font.id,
  name: font.name,
  fileName: font.fileName,
  size: font.size,
  addedAt: font.addedAt,
  data: font.data,
  favorite: font.favorite,
});

/** Weight that will actually be applied for a given font. */
const weightAt = (font: FontItem | null, requested: number) => {
  if (!font) return requested;
  const axis = font.meta.axes.find((a) => a.tag === "wght");
  if (axis) return clamp(requested, axis.min, axis.max);
  if (font.meta.weightClass) return font.meta.weightClass;
  return requested;
};

/* ------------------------------------------------------------------ */
/* IndexedDB persistence                                               */
/* ------------------------------------------------------------------ */

const hasIDB = () => typeof window !== "undefined" && "indexedDB" in window;

function openFontDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function idbRun<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T> | void
): Promise<T | undefined> {
  if (!hasIDB()) return undefined;
  const db = await openFontDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const request = action(tx.objectStore(STORE_NAME)) as IDBRequest<T> | undefined;
    tx.oncomplete = () => {
      db.close();
      resolve(request ? (request.result as T) : undefined);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  });
}

const idbGetAll = async () =>
  ((await idbRun<StoredFont[]>("readonly", (s) => s.getAll())) ?? []) as StoredFont[];
const idbPut = (record: StoredFont) =>
  idbRun("readwrite", (s) => {
    s.put(record);
  }).then(() => undefined);
const idbDelete = (id: string) =>
  idbRun("readwrite", (s) => {
    s.delete(id);
  }).then(() => undefined);
const idbClear = () =>
  idbRun("readwrite", (s) => {
    s.clear();
  }).then(() => undefined);

/* ------------------------------------------------------------------ */
/* Canvas text wrapping (PNG export)                                   */
/* ------------------------------------------------------------------ */

function wrapLine(ctx: CanvasRenderingContext2D, line: string, maxWidth: number): string[] {
  if (!line) return [""];
  if (ctx.measureText(line).width <= maxWidth) return [line];
  const out: string[] = [];
  let current = "";
  for (const word of line.split(" ")) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
      continue;
    }
    if (current) out.push(current);
    if (ctx.measureText(word).width > maxWidth) {
      let chunk = "";
      for (const ch of Array.from(word)) {
        if (chunk && ctx.measureText(chunk + ch).width > maxWidth) {
          out.push(chunk);
          chunk = ch;
        } else chunk += ch;
      }
      current = chunk;
    } else current = word;
  }
  if (current) out.push(current);
  return out;
}

/* ------------------------------------------------------------------ */
/* Settings persistence                                                */
/* ------------------------------------------------------------------ */

type Settings = Partial<{
  uiTheme: UiTheme;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  textAlign: Align;
  textTransform: Transform;
  italic: boolean;
  bgKey: BgKey;
  textColor: string;
  previewText: string;
  tab: Tab;
  sortBy: SortKey;
}>;

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function FontViewer() {
  /* --- library ---------------------------------------------------- */
  const [fonts, setFonts] = useState<FontItem[]>([]);
  const [selectedFontId, setSelectedFontId] = useState("");
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("recent");
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);

  /* --- preview settings ------------------------------------------- */
  const [previewText, setPreviewText] = useState(SAMPLE_TEXTS[0].value);
  const [fontSize, setFontSize] = useState(42);
  const [fontWeight, setFontWeight] = useState(400);
  const [letterSpacing, setLetterSpacing] = useState(0);
  const [lineHeight, setLineHeight] = useState(1.4);
  const [textAlign, setTextAlign] = useState<Align>("left");
  const [textTransform, setTextTransform] = useState<Transform>("none");
  const [italic, setItalic] = useState(false);
  const [bgKey, setBgKey] = useState<BgKey>("light");
  const [textColor, setTextColor] = useState<string>(BACKGROUNDS.light.fg);
  const [axisState, setAxisState] = useState<Record<string, Record<string, number>>>({});
  const [featureState, setFeatureState] = useState<Record<string, Record<string, boolean>>>({});
  const [showAdvanced, setShowAdvanced] = useState(false);

  /* --- ui ---------------------------------------------------------- */
  const [uiTheme, setUiTheme] = useState<UiTheme>("light");
  const [tab, setTab] = useState<Tab>("preview");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [dragActive, setDragActive] = useState(false);
  const [copied, setCopied] = useState(false);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [transparentPng, setTransparentPng] = useState(false);
  const [compareGrid, setCompareGrid] = useState(false);

  /* --- glyphs / details / export ----------------------------------- */
  const [glyphBlock, setGlyphBlock] = useState("all");
  const [glyphQuery, setGlyphQuery] = useState("");
  const [glyphLimit, setGlyphLimit] = useState(GLYPH_PAGE);
  const [selectedGlyph, setSelectedGlyph] = useState<number | null>(null);
  const [coverageText, setCoverageText] = useState("");
  const [snippetKind, setSnippetKind] = useState<SnippetKind>("css");
  const [embedCss, setEmbedCss] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const previewBoxRef = useRef<HTMLDivElement>(null);
  const fontsRef = useRef<FontItem[]>([]);
  const skipCommitRef = useRef(false);
  const persistWarnedRef = useRef(false);
  const addFontsRef = useRef<(files: FileList | File[]) => void>(() => {});

  useEffect(() => {
    fontsRef.current = fonts;
  }, [fonts]);

  /* --- toast helper ------------------------------------------------ */
  const pushToast = useCallback((message: string, type: ToastType = "info") => {
    const id = uid();
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const persist = useCallback(
    (font: FontItem) => {
      idbPut(toStored(font)).catch(() => {
        if (persistWarnedRef.current) return;
        persistWarnedRef.current = true;
        pushToast(
          "Couldn't save fonts in this browser (storage may be full or blocked). They'll be lost on refresh.",
          "error"
        );
      });
    },
    [pushToast]
  );

  const copyText = useCallback(
    async (text: string, message: string) => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const area = document.createElement("textarea");
          area.value = text;
          area.style.position = "fixed";
          area.style.opacity = "0";
          document.body.appendChild(area);
          area.select();
          const ok = document.execCommand("copy");
          area.remove();
          if (!ok) throw new Error("copy failed");
        }
        pushToast(message, "success");
        return true;
      } catch {
        pushToast("Clipboard unavailable in this browser.", "error");
        return false;
      }
    },
    [pushToast]
  );

  /* --- settings: load / save --------------------------------------- */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const s = JSON.parse(raw) as Settings;
        if (s.uiTheme === "dark" || s.uiTheme === "light") setUiTheme(s.uiTheme);
        if (typeof s.fontSize === "number") setFontSize(clamp(s.fontSize, 8, 200));
        if (typeof s.fontWeight === "number") setFontWeight(clamp(s.fontWeight, 1, 1000));
        if (typeof s.lineHeight === "number") setLineHeight(clamp(s.lineHeight, 0.6, 4));
        if (typeof s.letterSpacing === "number")
          setLetterSpacing(clamp(s.letterSpacing, -10, 40));
        if (s.textAlign && ["left", "center", "right", "justify"].includes(s.textAlign))
          setTextAlign(s.textAlign);
        if (
          s.textTransform &&
          ["none", "uppercase", "lowercase", "capitalize"].includes(s.textTransform)
        )
          setTextTransform(s.textTransform);
        if (typeof s.italic === "boolean") setItalic(s.italic);
        if (s.bgKey && s.bgKey in BACKGROUNDS) setBgKey(s.bgKey);
        if (typeof s.textColor === "string" && /^#[0-9a-fA-F]{6}$/.test(s.textColor))
          setTextColor(s.textColor);
        if (typeof s.previewText === "string") setPreviewText(s.previewText.slice(0, 5000));
        if (s.tab && TABS.some(([key]) => key === s.tab)) setTab(s.tab);
        if (s.sortBy && ["recent", "name", "size"].includes(s.sortBy)) setSortBy(s.sortBy);
      }
    } catch {
      /* ignore corrupt settings */
    }
    setSettingsLoaded(true);
  }, []);

  useEffect(() => {
    if (!settingsLoaded) return;
    const settings: Settings = {
      uiTheme,
      fontSize,
      fontWeight,
      lineHeight,
      letterSpacing,
      textAlign,
      textTransform,
      italic,
      bgKey,
      textColor,
      previewText,
      tab,
      sortBy,
    };
    try {
      window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* storage unavailable */
    }
  }, [
    settingsLoaded,
    uiTheme,
    fontSize,
    fontWeight,
    lineHeight,
    letterSpacing,
    textAlign,
    textTransform,
    italic,
    bgKey,
    textColor,
    previewText,
    tab,
    sortBy,
  ]);

  /* --- restore from IndexedDB -------------------------------------- */
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const stored = (await idbGetAll()).sort((a, b) => a.addedAt - b.addedAt);
        if (cancelled) return;

        const restored: FontItem[] = [];
        for (const record of stored) {
          if (cancelled) break;
          try {
            restored.push(
              await createFontItem({
                id: record.id,
                name: record.name,
                fileName: record.fileName,
                size: record.size,
                addedAt: record.addedAt,
                data: record.data,
                favorite: !!record.favorite,
              })
            );
          } catch {
            /* skip unreadable record */
          }
        }

        if (cancelled) {
          restored.forEach((f) => document.fonts.delete(f.face));
          return;
        }

        if (restored.length) {
          setFonts((prev) => [...prev, ...restored]);
          setSelectedFontId((prev) => prev || restored[0].id);
        }
      } catch {
        /* IndexedDB unavailable – ignore */
      } finally {
        if (!cancelled) setRestoring(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  /* --- release font faces on unmount ------------------------------- */
  useEffect(() => {
    return () => {
      fontsRef.current.forEach((font) => document.fonts.delete(font.face));
    };
  }, []);

  /* --- add fonts ---------------------------------------------------- */
  const addFonts = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (!files.length) return;

      setLoading(true);
      const accepted: FontItem[] = [];
      const problems: string[] = [];

      for (const file of files) {
        const dotIndex = file.name.lastIndexOf(".");
        const extension = dotIndex >= 0 ? file.name.slice(dotIndex).toLowerCase() : "";

        if (!SUPPORTED_EXTENSIONS.includes(extension)) {
          problems.push(`${file.name}: unsupported font format.`);
          continue;
        }
        if (file.size === 0) {
          problems.push(`${file.name}: this file is empty.`);
          continue;
        }
        if (file.size > MAX_FILE_SIZE) {
          problems.push(`${file.name}: exceeds the 20 MB limit.`);
          continue;
        }

        const duplicate =
          fontsRef.current.some((f) => f.fileName === file.name && f.size === file.size) ||
          accepted.some((f) => f.fileName === file.name && f.size === file.size);

        if (duplicate) {
          problems.push(`${file.name}: already in your library.`);
          continue;
        }

        try {
          const data = await file.arrayBuffer();
          const item = await createFontItem({
            id: uid(),
            fileName: file.name,
            size: file.size,
            addedAt: Date.now(),
            data,
            favorite: false,
          });
          accepted.push(item);
          persist(item);
        } catch {
          problems.push(`${file.name}: the browser could not load this font.`);
        }
      }

      if (accepted.length) {
        setFonts((prev) => [...prev, ...accepted]);
        setSelectedFontId(accepted[0].id);
        pushToast(
          `${accepted.length} font${accepted.length === 1 ? "" : "s"} loaded successfully.`,
          "success"
        );
      }

      problems.forEach((message) => pushToast(message, "error"));

      setLoading(false);
      if (inputRef.current) inputRef.current.value = "";
    },
    [persist, pushToast]
  );

  useEffect(() => {
    addFontsRef.current = addFonts;
  }, [addFonts]);

  /* --- page-wide drag & drop --------------------------------------- */
  useEffect(() => {
    let depth = 0;
    const hasFiles = (event: DragEvent) =>
      Array.from(event.dataTransfer?.types ?? []).includes("Files");

    const onEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth += 1;
      setDragActive(true);
    };
    const onLeave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragActive(false);
    };
    const onOver = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDragActive(false);
      if (event.dataTransfer?.files?.length) addFontsRef.current(event.dataTransfer.files);
    };

    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
    };
  }, []);

  /* --- remove / clear ----------------------------------------------- */
  const removeFont = useCallback(
    (id: string) => {
      const font = fontsRef.current.find((item) => item.id === id);
      if (font) document.fonts.delete(font.face);

      const remaining = fontsRef.current.filter((item) => item.id !== id);
      setFonts(remaining);
      setSelectedFontId((current) => (current === id ? remaining[0]?.id ?? "" : current));
      setRenamingId((current) => (current === id ? null : current));

      idbDelete(id).catch(() => {});
      pushToast("Font removed.", "info");
    },
    [pushToast]
  );

  const clearFonts = useCallback(() => {
    if (!confirmClear) {
      setConfirmClear(true);
      window.setTimeout(() => setConfirmClear(false), 3500);
      return;
    }
    setConfirmClear(false);
    fontsRef.current.forEach((font) => document.fonts.delete(font.face));
    setFonts([]);
    setSelectedFontId("");
    setRenamingId(null);
    idbClear().catch(() => {});
    pushToast("All fonts cleared.", "info");
  }, [confirmClear, pushToast]);

  /* --- rename / favourite ------------------------------------------- */
  const startRename = (font: FontItem) => {
    skipCommitRef.current = false;
    setRenamingId(font.id);
    setRenameValue(font.name);
  };

  const commitRename = useCallback(() => {
    if (skipCommitRef.current) {
      skipCommitRef.current = false;
      return;
    }
    if (!renamingId) return;
    const id = renamingId;
    const name = renameValue.trim() || "Untitled font";
    const font = fontsRef.current.find((f) => f.id === id);
    setRenamingId(null);
    setRenameValue("");
    if (!font || font.name === name) return;
    const updated = { ...font, name };
    setFonts((prev) => prev.map((f) => (f.id === id ? updated : f)));
    persist(updated);
  }, [persist, renameValue, renamingId]);

  const toggleFavorite = useCallback(
    (id: string) => {
      const font = fontsRef.current.find((f) => f.id === id);
      if (!font) return;
      const updated = { ...font, favorite: !font.favorite };
      setFonts((prev) => prev.map((f) => (f.id === id ? updated : f)));
      persist(updated);
    },
    [persist]
  );

  /* --- derived ------------------------------------------------------- */
  const activeFont = useMemo(
    () => fonts.find((font) => font.id === selectedFontId) ?? fonts[0] ?? null,
    [fonts, selectedFontId]
  );

  const visibleFonts = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = fonts.filter(
      (font) =>
        (!onlyFavorites || font.favorite) &&
        (!query ||
          font.name.toLowerCase().includes(query) ||
          font.fileName.toLowerCase().includes(query) ||
          (font.meta.names[1] ?? "").toLowerCase().includes(query))
    );
    const sorted = [...filtered];
    if (sortBy === "name") sorted.sort((a, b) => a.name.localeCompare(b.name));
    else if (sortBy === "size") sorted.sort((a, b) => b.size - a.size);
    else sorted.sort((a, b) => b.addedAt - a.addedAt);
    return sorted;
  }, [fonts, search, sortBy, onlyFavorites]);

  const palette = BACKGROUNDS[bgKey];
  const totalSize = useMemo(() => fonts.reduce((sum, f) => sum + f.size, 0), [fonts]);

  const wghtAxis = activeFont?.meta.axes.find((a) => a.tag === "wght") ?? null;
  const extraAxes = useMemo(
    () => (activeFont?.meta.axes ?? []).filter((a) => a.tag !== "wght"),
    [activeFont]
  );
  const weightMode: "variable" | "static" | "unknown" = wghtAxis
    ? "variable"
    : activeFont?.meta.weightClass
    ? "static"
    : "unknown";
  const toggleFeatures = useMemo(
    () => (activeFont?.meta.features ?? []).filter((t) => USER_FEATURE_RE.test(t)),
    [activeFont]
  );
  const advancedCount = extraAxes.length + toggleFeatures.length;

  const axisValue = useCallback(
    (font: FontItem, axis: FontAxis) => axisState[font.id]?.[axis.tag] ?? axis.def,
    [axisState]
  );

  const featureOn = useCallback(
    (font: FontItem, tag: string) =>
      featureState[font.id]?.[tag] ?? DEFAULT_ON_FEATURES.has(tag),
    [featureState]
  );

  const variationFor = useCallback(
    (font: FontItem | null) => {
      if (!font) return undefined;
      const parts = font.meta.axes
        .filter((a) => a.tag !== "wght" && axisState[font.id]?.[a.tag] !== undefined)
        .map((a) => `"${a.tag}" ${axisState[font.id][a.tag]}`);
      return parts.length ? parts.join(", ") : undefined;
    },
    [axisState]
  );

  const featuresFor = useCallback(
    (font: FontItem | null) => {
      if (!font) return undefined;
      const parts = Object.entries(featureState[font.id] ?? {}).map(
        ([tag, on]) => `"${tag}" ${on ? 1 : 0}`
      );
      return parts.length ? parts.join(", ") : undefined;
    },
    [featureState]
  );

  const textStyleFor = useCallback(
    (font: FontItem | null, extra?: CSSProperties): CSSProperties => ({
      fontFamily: font ? `"${font.family}", sans-serif` : undefined,
      fontSize: `${fontSize}px`,
      fontWeight: weightAt(font, fontWeight),
      fontStyle: italic ? "italic" : "normal",
      letterSpacing: `${letterSpacing}px`,
      lineHeight,
      textAlign,
      textTransform,
      overflowWrap: "anywhere",
      color: textColor,
      fontVariationSettings: variationFor(font),
      fontFeatureSettings: featuresFor(font),
      ...extra,
    }),
    [
      fontSize,
      fontWeight,
      italic,
      letterSpacing,
      lineHeight,
      textAlign,
      textTransform,
      textColor,
      variationFor,
      featuresFor,
    ]
  );

  const setAxis = (font: FontItem, tag: string, value: number) =>
    setAxisState((prev) => ({ ...prev, [font.id]: { ...prev[font.id], [tag]: value } }));

  const resetAxes = (font: FontItem) =>
    setAxisState((prev) => {
      const next = { ...prev };
      delete next[font.id];
      return next;
    });

  const toggleFeature = (font: FontItem, tag: string) =>
    setFeatureState((prev) => {
      const current = prev[font.id] ?? {};
      const currentValue = current[tag] ?? DEFAULT_ON_FEATURES.has(tag);
      const nextValue = !currentValue;
      const nextMap = { ...current };
      if (nextValue === DEFAULT_ON_FEATURES.has(tag)) delete nextMap[tag];
      else nextMap[tag] = nextValue;
      return { ...prev, [font.id]: nextMap };
    });

  const applyInstance = (font: FontItem, instance: FontInstance) => {
    const values: Record<string, number> = {};
    Object.entries(instance.coords).forEach(([tag, value]) => {
      if (tag === "wght") setFontWeight(Math.round(value));
      else values[tag] = value;
    });
    setAxisState((prev) => ({ ...prev, [font.id]: { ...prev[font.id], ...values } }));
    setTab("preview");
    pushToast(`Applied “${instance.name}”.`, "success");
  };

  /* --- glyph data ------------------------------------------------------ */
  const blockStats = useMemo(() => {
    if (!activeFont || !activeFont.meta.codepoints.length) return [];
    const cps = activeFont.meta.codepoints;
    return UNICODE_BLOCKS.map(([name, start, end], index) => {
      let count = 0;
      for (const cp of cps) {
        if (cp > end) break;
        if (cp >= start) count++;
      }
      return { index, name, start, end, count, total: end - start + 1 };
    }).filter((b) => b.count > 0);
  }, [activeFont]);

  const glyphList = useMemo(() => {
    if (!activeFont) return [];
    const source = activeFont.meta.codepoints.length
      ? activeFont.meta.codepoints
      : GLYPH_FALLBACK;
    let list = source.filter(isRenderable);

    if (glyphBlock !== "all") {
      const block = UNICODE_BLOCKS[Number(glyphBlock)];
      if (block) list = list.filter((cp) => cp >= block[1] && cp <= block[2]);
    }

    const query = glyphQuery.trim();
    if (query) {
      const codeMatch = /^(?:u\+|0x)([0-9a-f]{2,6})$/i.exec(query);
      if (codeMatch) {
        const target = parseInt(codeMatch[1], 16);
        list = list.filter((cp) => cp === target);
      } else {
        const wanted = new Set(Array.from(query).map((c) => c.codePointAt(0) as number));
        list = list.filter((cp) => wanted.has(cp));
      }
    }
    return list;
  }, [activeFont, glyphBlock, glyphQuery]);

  useEffect(() => {
    setGlyphLimit(GLYPH_PAGE);
  }, [glyphBlock, glyphQuery, activeFont?.id]);

  useEffect(() => {
    setSelectedGlyph(null);
    setGlyphBlock("all");
  }, [activeFont?.id]);

  const missingChars = useMemo(() => {
    if (!activeFont || !activeFont.cpSet.size) return null;
    const unique = Array.from(new Set(Array.from(coverageText)));
    const checked = unique.filter((c) => !/\s/.test(c));
    const missing = checked.filter((c) => !activeFont.cpSet.has(c.codePointAt(0) as number));
    return { total: checked.length, missing };
  }, [activeFont, coverageText]);

  /* --- export snippets -------------------------------------------------- */
  const base64 = useMemo(
    () => (embedCss && activeFont && snippetKind !== "next" ? toBase64(activeFont.data) : ""),
    [embedCss, activeFont, snippetKind]
  );

  const buildSnippet = useCallback(
    (srcUrl: string) => {
      if (!activeFont) return "";
      const meta = activeFont.meta;
      const wght = meta.axes.find((a) => a.tag === "wght");
      const wdth = meta.axes.find((a) => a.tag === "wdth");
      const familyName = activeFont.name.replace(/["\\]/g, "");
      const weightDescriptor = wght
        ? `${wght.min} ${wght.max}`
        : String(weightAt(activeFont, fontWeight));
      const usageWeight = weightAt(activeFont, fontWeight);
      const style = meta.italic ? "italic" : "normal";
      const variation = variationFor(activeFont);
      const features = featuresFor(activeFont);
      const format = formatFor(activeFont.fileName);
      const slug = slugify(familyName).toLowerCase();

      const fontFace = `@font-face {
  font-family: "${familyName}";
  src: url("${srcUrl}") format("${format}");
  font-weight: ${weightDescriptor};${
        wdth ? `\n  font-stretch: ${wdth.min}% ${wdth.max}%;` : ""
      }
  font-style: ${style};
  font-display: swap;
}`;

      const usageLines = [
        `  font-family: "${familyName}", system-ui, sans-serif;`,
        `  font-size: ${fontSize}px;`,
        `  font-weight: ${usageWeight};`,
        italic ? `  font-style: italic;` : "",
        `  line-height: ${lineHeight};`,
        `  letter-spacing: ${letterSpacing}px;`,
        `  text-align: ${textAlign};`,
        textTransform !== "none" ? `  text-transform: ${textTransform};` : "",
        variation ? `  font-variation-settings: ${variation};` : "",
        features ? `  font-feature-settings: ${features};` : "",
      ].filter(Boolean);
      const usage = `.typography {\n${usageLines.join("\n")}\n}`;

      if (snippetKind === "tailwind") {
        return `/* tailwind.config.js */
module.exports = {
  theme: {
    extend: {
      fontFamily: {
        ${slug}: ['"${familyName}"', "system-ui", "sans-serif"],
      },
    },
  },
};

/* globals.css */
${fontFace}

/* Usage: <p class="font-${slug}">Hello</p> */`;
      }

      if (snippetKind === "next") {
        const ident = slug
          .replace(/-([a-z0-9])/g, (_m, c: string) => c.toUpperCase())
          .replace(/^[0-9]/, "_$&");
        return `// app/fonts.ts
import localFont from "next/font/local";

export const ${ident} = localFont({
  src: "./fonts/${activeFont.fileName}",
  weight: "${weightDescriptor}",
  style: "${style}",
  display: "swap",
  variable: "--font-${slug}",
});

// app/layout.tsx
// <body className={${ident}.className}>`;
      }

      if (snippetKind === "html") {
        return `<link
  rel="preload"
  href="${srcUrl.startsWith("data:") ? srcUrl : `/fonts/${activeFont.fileName}`}"
  as="font"
  type="${mimeFor(activeFont.fileName)}"
  crossorigin
/>
<style>
${fontFace}

${usage}
</style>`;
      }

      return `/* 1. Register the font */\n${fontFace}\n\n/* 2. Use it */\n${usage}`;
    },
    [
      activeFont,
      fontWeight,
      fontSize,
      italic,
      lineHeight,
      letterSpacing,
      textAlign,
      textTransform,
      snippetKind,
      variationFor,
      featuresFor,
    ]
  );

  const snippetFull = useMemo(() => {
    if (!activeFont) return "";
    const url =
      embedCss && base64 && snippetKind !== "next"
        ? `data:${mimeFor(activeFont.fileName)};base64,${base64}`
        : `/fonts/${activeFont.fileName}`;
    return buildSnippet(url);
  }, [activeFont, buildSnippet, embedCss, base64, snippetKind]);

  const snippetDisplay = useMemo(() => {
    if (!activeFont) return "";
    const url =
      embedCss && snippetKind !== "next"
        ? `data:${mimeFor(activeFont.fileName)};base64,…(${formatSize(activeFont.size)} of font data)…`
        : `/fonts/${activeFont.fileName}`;
    return buildSnippet(url);
  }, [activeFont, buildSnippet, embedCss, snippetKind]);

  /* --- actions -------------------------------------------------------- */
  const copyCss = useCallback(async () => {
    const ok = await copyText(snippetFull, "Code copied to clipboard.");
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }, [copyText, snippetFull]);

  const downloadCss = useCallback(() => {
    if (!activeFont) return;
    const ext = snippetKind === "next" ? "ts" : snippetKind === "html" ? "html" : "css";
    triggerDownload(
      new Blob([snippetFull], { type: "text/plain" }),
      `${slugify(activeFont.name)}.${ext}`
    );
    pushToast("Snippet downloaded.", "success");
  }, [activeFont, pushToast, snippetFull, snippetKind]);

  const downloadFont = useCallback(() => {
    if (!activeFont) return;
    try {
      triggerDownload(new Blob([activeFont.data], { type: mimeFor(activeFont.fileName) }), activeFont.fileName);
      pushToast("Font file downloaded.", "success");
    } catch {
      pushToast("Could not download the font file.", "error");
    }
  }, [activeFont, pushToast]);

  const exportPreviewPng = useCallback(async () => {
    if (!activeFont) return;
    try {
      await document.fonts.ready;

      const weight = weightAt(activeFont, fontWeight);
      const padding = 48;
      const maxLineWidth = 1200;
      const lineHeightPx = fontSize * lineHeight;
      const fontSpec = `${italic ? "italic " : ""}${weight} ${fontSize}px "${activeFont.family}"`;

      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const applyFont = () => {
        ctx.font = fontSpec;
        if ("letterSpacing" in ctx) {
          (ctx as unknown as { letterSpacing: string }).letterSpacing = `${letterSpacing}px`;
        }
      };

      applyFont();
      const rawLines = (previewText || " ")
        .split("\n")
        .map((line) => transformText(line, textTransform));
      const lines = rawLines.flatMap((line) => wrapLine(ctx, line, maxLineWidth));
      const widest = lines.reduce((max, line) => Math.max(max, ctx.measureText(line).width), 0);

      const width = Math.max(320, Math.ceil(widest + padding * 2));
      const height = Math.ceil(lines.length * lineHeightPx + padding * 2);
      const scale = Math.min(2, 16000 / Math.max(width, height));

      canvas.width = Math.ceil(width * scale);
      canvas.height = Math.ceil(height * scale);
      ctx.scale(scale, scale);

      if (!transparentPng) {
        ctx.fillStyle = palette.bg;
        ctx.fillRect(0, 0, width, height);
      }

      applyFont();
      ctx.fillStyle = textColor;
      ctx.textBaseline = "middle";
      ctx.textAlign = textAlign === "center" ? "center" : textAlign === "right" ? "right" : "left";
      const x =
        textAlign === "center" ? width / 2 : textAlign === "right" ? width - padding : padding;

      lines.forEach((line, index) => {
        ctx.fillText(line, x, padding + index * lineHeightPx + lineHeightPx / 2);
      });

      canvas.toBlob((blob) => {
        if (!blob) {
          pushToast("Could not export the preview image.", "error");
          return;
        }
        triggerDownload(blob, `${slugify(activeFont.name)}-preview.png`);
        pushToast("Preview exported as PNG.", "success");
      }, "image/png");
    } catch {
      pushToast("Could not export the preview image.", "error");
    }
  }, [
    activeFont,
    previewText,
    fontSize,
    lineHeight,
    fontWeight,
    italic,
    letterSpacing,
    textAlign,
    textTransform,
    textColor,
    transparentPng,
    palette.bg,
    pushToast,
  ]);

  const goFullscreen = useCallback(() => {
    const node = previewBoxRef.current;
    if (!node) return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
      return;
    }
    if (node.requestFullscreen) {
      node.requestFullscreen().catch(() => pushToast("Fullscreen isn't available here.", "error"));
    } else {
      pushToast("Fullscreen isn't supported in this browser.", "error");
    }
  }, [pushToast]);

  const resetSettings = useCallback(() => {
    setFontSize(42);
    setFontWeight(400);
    setLetterSpacing(0);
    setLineHeight(1.4);
    setTextAlign("left");
    setTextTransform("none");
    setItalic(false);
    setBgKey("light");
    setTextColor(BACKGROUNDS.light.fg);
    setPreviewText(SAMPLE_TEXTS[0].value);
    setAxisState({});
    setFeatureState({});
    pushToast("Preview settings reset.", "info");
  }, [pushToast]);

  /* --- keyboard shortcuts ------------------------------------------ */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      const target = event.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (mod && event.key.toLowerCase() === "o") {
        event.preventDefault();
        inputRef.current?.click();
      } else if (mod && event.key.toLowerCase() === "k") {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key === "Escape") {
        (document.activeElement as HTMLElement | null)?.blur?.();
      } else if (!typing && !mod && !event.altKey) {
        const digit = Number(event.key);
        if (digit >= 1 && digit <= TABS.length) {
          setTab(TABS[digit - 1][0]);
        } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          const list = visibleFonts;
          if (!list.length) return;
          event.preventDefault();
          const index = list.findIndex((f) => f.id === activeFont?.id);
          const next =
            event.key === "ArrowDown"
              ? list[(index + 1) % list.length]
              : list[(index - 1 + list.length) % list.length];
          setSelectedFontId(next.id);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visibleFonts, activeFont?.id]);

  const wordCount = previewText.trim() ? previewText.trim().split(/\s+/).length : 0;
  const weightShown = weightAt(activeFont, fontWeight);
  const showTypeControls = tab === "preview" || tab === "specimen" || tab === "compare";
  const selectedGlyphFont = activeFont ? `"${activeFont.family}"` : undefined;
  const metaRows: [string, string | undefined][] = activeFont
    ? [
        ["Family", activeFont.meta.names[16] || activeFont.meta.names[1]],
        ["Style", activeFont.meta.names[17] || activeFont.meta.names[2]],
        ["Full name", activeFont.meta.names[4]],
        ["PostScript name", activeFont.meta.names[6]],
        ["Version", activeFont.meta.names[5]],
        ["Designer", activeFont.meta.names[9]],
        ["Manufacturer", activeFont.meta.names[8]],
        ["Copyright", activeFont.meta.names[0]],
        ["Trademark", activeFont.meta.names[7]],
        ["License", activeFont.meta.names[13]],
        ["License URL", activeFont.meta.names[14]],
        ["Designer URL", activeFont.meta.names[12]],
        ["Description", activeFont.meta.names[10]],
      ]
    : [];
  const techRows: [string, string | undefined][] = activeFont
    ? [
        ["File", activeFont.fileName],
        ["File size", formatSize(activeFont.size)],
        ["Format", extOf(activeFont.fileName).toUpperCase()],
        ["Outlines", activeFont.meta.outline === "Unknown" ? undefined : activeFont.meta.outline],
        ["Glyphs", activeFont.meta.glyphCount?.toLocaleString()],
        ["Characters mapped", activeFont.meta.codepoints.length ? activeFont.meta.codepoints.length.toLocaleString() : undefined],
        ["Units per em", activeFont.meta.unitsPerEm?.toString()],
        ["Ascender / Descender", activeFont.meta.ascender !== undefined ? `${activeFont.meta.ascender} / ${activeFont.meta.descender}` : undefined],
        ["Line gap", activeFont.meta.lineGap?.toString()],
        ["x-height", activeFont.meta.xHeight ? String(activeFont.meta.xHeight) : undefined],
        ["Cap height", activeFont.meta.capHeight ? String(activeFont.meta.capHeight) : undefined],
        ["Weight class", activeFont.meta.weightClass ? `${activeFont.meta.weightClass} · ${weightLabel(activeFont.meta.weightClass)}` : undefined],
        ["Width class", activeFont.meta.widthClass ? String(activeFont.meta.widthClass) : undefined],
        ["Italic", activeFont.meta.italic ? "Yes" : "No"],
        ["Monospaced", activeFont.meta.monospace ? "Yes" : "No"],
        ["Variable", activeFont.meta.axes.length ? `Yes · ${activeFont.meta.axes.length} axes` : "No"],
        ["Colour glyphs", activeFont.meta.hasColor ? "Yes" : "No"],
      ]
    : [];

  /* ------------------------------------------------------------------ */
  /* Render                                                             */
  /* ------------------------------------------------------------------ */

  return (
    <div className="font-viewer" data-theme={uiTheme}>
      {dragActive && (
        <div className="drop-overlay" aria-hidden="true">
          <div className="drop-overlay-card">
            <div className="upload-icon">Aa</div>
            <h3>Drop to add fonts</h3>
            <p>TTF · OTF · WOFF · WOFF2</p>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------- */}
      {/* Upload                                                      */}
      {/* ---------------------------------------------------------- */}
      <section className={`upload-card ${fonts.length > 0 ? "compact" : ""}`}>
        <div className="card-head">
          <div className="head-text">
            <span className="eyebrow">FONT WORKSPACE</span>
            <h2>Upload your fonts</h2>
            <p>
              Preview, compare, inspect and export fonts — variable axes, OpenType
              features, glyph coverage and ready-to-use CSS. Everything happens
              locally in your browser.
            </p>
          </div>

          <div className="head-badges">
            <span className="pill">{fonts.length} loaded</span>
            <span className="pill ghost">{formatSize(totalSize)}</span>
            <button
              type="button"
              className="theme-toggle"
              onClick={() => setUiTheme((t) => (t === "light" ? "dark" : "light"))}
              aria-label={`Switch to ${uiTheme === "light" ? "dark" : "light"} interface`}
              title="Toggle interface theme"
            >
              {uiTheme === "light" ? "☾" : "☀"}
            </button>
          </div>
        </div>

        <div className={`drop-zone ${dragActive ? "drag-active" : ""}`}>
          <div className="upload-icon">Aa</div>
          <div className="drop-copy">
            <h3>Drag and drop font files anywhere on this page</h3>
            <p>or choose files from your device</p>
          </div>

          <button
            type="button"
            className="primary-button"
            onClick={() => inputRef.current?.click()}
            disabled={loading}
          >
            {loading ? (
              <>
                <span className="spinner" /> Loading fonts…
              </>
            ) : (
              "Browse font files"
            )}
          </button>

          <input
            ref={inputRef}
            type="file"
            accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
            multiple
            hidden
            onChange={(event) => {
              if (event.target.files) addFonts(event.target.files);
            }}
          />

          <small>
            TTF · OTF · WOFF · WOFF2 — up to 20 MB per file. Fonts are saved
            locally and restored on your next visit.
          </small>
        </div>

        {restoring && (
          <div className="message info">
            <span className="spinner dark" /> Restoring your saved fonts…
          </div>
        )}
      </section>

      {/* ---------------------------------------------------------- */}
      {/* Workspace                                                   */}
      {/* ---------------------------------------------------------- */}
      {fonts.length > 0 ? (
        <div className="workspace">
          {/* ----------------------------- Library -------------------- */}
          <aside className="panel font-library">
            <div className="panel-head">
              <div>
                <h3>Your font library</h3>
                <p>Select a font to preview it.</p>
              </div>
              <button
                type="button"
                className={`text-button ${confirmClear ? "danger-text" : ""}`}
                onClick={clearFonts}
              >
                {confirmClear ? "Click again to confirm" : "Clear all"}
              </button>
            </div>

            <div className="library-tools">
              <div className="search-wrap">
                <span className="search-icon">⌕</span>
                <input
                  ref={searchRef}
                  type="search"
                  className="search-input"
                  placeholder="Search fonts…  (Ctrl/⌘ K)"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Search fonts"
                />
              </div>

              <select
                className="sort-select"
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value as SortKey)}
                aria-label="Sort fonts"
              >
                <option value="recent">Newest</option>
                <option value="name">Name A–Z</option>
                <option value="size">Largest</option>
              </select>
            </div>

            <div className="filter-row">
              <button
                type="button"
                className={`filter-chip ${!onlyFavorites ? "active" : ""}`}
                onClick={() => setOnlyFavorites(false)}
              >
                All · {fonts.length}
              </button>
              <button
                type="button"
                className={`filter-chip ${onlyFavorites ? "active" : ""}`}
                onClick={() => setOnlyFavorites(true)}
              >
                ★ Favorites · {fonts.filter((f) => f.favorite).length}
              </button>
            </div>

            <div className="font-list">
              {visibleFonts.map((font) => (
                <div
                  key={font.id}
                  className={`font-item ${activeFont?.id === font.id ? "active" : ""}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedFontId(font.id)}
                  onKeyDown={(event) => {
                    if (event.target !== event.currentTarget) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelectedFontId(font.id);
                    }
                  }}
                >
                  <span className="font-sample" style={{ fontFamily: `"${font.family}"` }}>
                    Aa
                  </span>

                  <div className="font-info">
                    {renamingId === font.id ? (
                      <input
                        autoFocus
                        className="rename-input"
                        value={renameValue}
                        onChange={(event) => setRenameValue(event.target.value)}
                        onBlur={commitRename}
                        onClick={(event) => event.stopPropagation()}
                        onKeyDown={(event) => {
                          event.stopPropagation();
                          if (event.key === "Enter") commitRename();
                          if (event.key === "Escape") {
                            skipCommitRef.current = true;
                            setRenamingId(null);
                          }
                        }}
                      />
                    ) : (
                      <strong title={font.name}>{font.name}</strong>
                    )}
                    <small>
                      <span className="badge">{extOf(font.fileName).toUpperCase()}</span>
                      {font.meta.axes.length > 0 && <span className="badge var">VAR</span>}
                      {formatSize(font.size)}
                    </small>
                  </div>

                  <div className="font-actions" onClick={(event) => event.stopPropagation()}>
                    <button
                      type="button"
                      className={`icon-button ${font.favorite ? "fav-on" : ""}`}
                      title={font.favorite ? "Remove from favorites" : "Add to favorites"}
                      aria-label={`Toggle favorite for ${font.name}`}
                      aria-pressed={font.favorite}
                      onClick={() => toggleFavorite(font.id)}
                    >
                      {font.favorite ? "★" : "☆"}
                    </button>
                    <button
                      type="button"
                      className="icon-button"
                      title="Rename font"
                      aria-label={`Rename ${font.name}`}
                      onClick={() => startRename(font)}
                    >
                      ✎
                    </button>
                    <button
                      type="button"
                      className="icon-button danger"
                      title="Remove font"
                      aria-label={`Remove ${font.fileName}`}
                      onClick={() => removeFont(font.id)}
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}

              {visibleFonts.length === 0 && (
                <p className="empty-hint">
                  {onlyFavorites && !search
                    ? "No favorites yet — tap the star on a font."
                    : `No fonts match “${search}”.`}
                </p>
              )}
            </div>
          </aside>

          {/* ----------------------------- Preview -------------------- */}
          <main className="panel preview-panel">
            <div className="panel-head preview-head">
              <div className="preview-title">
                <span className="eyebrow">LIVE PREVIEW</span>
                <h3>{activeFont?.name ?? "—"}</h3>
                {activeFont && (
                  <div className="preview-sub">
                    {activeFont.meta.axes.length > 0 && (
                      <span className="stat accent">Variable · {activeFont.meta.axes.length} axes</span>
                    )}
                    {activeFont.meta.glyphCount !== undefined && (
                      <span className="stat">{activeFont.meta.glyphCount.toLocaleString()} glyphs</span>
                    )}
                    {activeFont.meta.features.length > 0 && (
                      <span className="stat">{activeFont.meta.features.length} features</span>
                    )}
                    <span className="stat">{extOf(activeFont.fileName).toUpperCase()}</span>
                  </div>
                )}
              </div>

              <div className="tab-bar" role="tablist">
                {TABS.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={tab === key}
                    className={`tab ${tab === key ? "active" : ""}`}
                    onClick={() => setTab(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* ---------------- Shared type controls ---------------- */}
            {showTypeControls && (
              <>
                <div className="controls">
                  <label className="control">
                    <span className="control-label">
                      Size <em>{fontSize}px</em>
                    </span>
                    <input
                      type="range"
                      min={8}
                      max={200}
                      value={fontSize}
                      onChange={(event) => setFontSize(Number(event.target.value))}
                    />
                  </label>

                  <div className="control">
                    <span className="control-label">
                      Weight{" "}
                      <em>
                        {weightShown} · {weightLabel(weightShown)}
                      </em>
                    </span>
                    {weightMode === "static" ? (
                      <span className="fixed-chip" title="This font file contains a single weight">
                        Fixed weight · static font
                      </span>
                    ) : (
                      <input
                        type="range"
                        min={wghtAxis ? wghtAxis.min : 100}
                        max={wghtAxis ? wghtAxis.max : 900}
                        step={wghtAxis ? 1 : 100}
                        value={clamp(fontWeight, wghtAxis ? wghtAxis.min : 100, wghtAxis ? wghtAxis.max : 900)}
                        onChange={(event) => setFontWeight(Number(event.target.value))}
                        aria-label="Font weight"
                      />
                    )}
                  </div>

                  <label className="control">
                    <span className="control-label">
                      Line height <em>{lineHeight.toFixed(2)}</em>
                    </span>
                    <input
                      type="range"
                      min={0.8}
                      max={3}
                      step={0.05}
                      value={lineHeight}
                      onChange={(event) => setLineHeight(Number(event.target.value))}
                    />
                  </label>

                  <label className="control">
                    <span className="control-label">
                      Letter spacing <em>{letterSpacing}px</em>
                    </span>
                    <input
                      type="range"
                      min={-4}
                      max={24}
                      step={0.5}
                      value={letterSpacing}
                      onChange={(event) => setLetterSpacing(Number(event.target.value))}
                    />
                  </label>

                  <div className="control">
                    <span className="control-label">Background</span>
                    <div className="swatches">
                      {(Object.keys(BACKGROUNDS) as BgKey[]).map((key) => (
                        <button
                          key={key}
                          type="button"
                          title={BACKGROUNDS[key].label}
                          aria-label={BACKGROUNDS[key].label}
                          className={`swatch ${bgKey === key ? "active" : ""}`}
                          style={{
                            background: BACKGROUNDS[key].bg,
                            borderColor: bgKey === key ? "#ff5a1f" : "rgba(128,128,128,.35)",
                          }}
                          onClick={() => {
                            setBgKey(key);
                            setTextColor(BACKGROUNDS[key].fg);
                          }}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="control">
                    <span className="control-label">Text colour</span>
                    <div className="color-row">
                      <input
                        type="color"
                        value={textColor}
                        onChange={(event) => setTextColor(event.target.value)}
                        aria-label="Text colour"
                      />
                      <code>{textColor.toUpperCase()}</code>
                    </div>
                  </div>

                  <div className="control">
                    <span className="control-label">Alignment</span>
                    <div className="segmented">
                      {(["left", "center", "right", "justify"] as Align[]).map((value) => (
                        <button
                          key={value}
                          type="button"
                          className={textAlign === value ? "active" : ""}
                          onClick={() => setTextAlign(value)}
                          title={value[0].toUpperCase() + value.slice(1)}
                          aria-label={`Align ${value}`}
                        >
                          {value === "left" && "⯇"}
                          {value === "center" && "≡"}
                          {value === "right" && "⯈"}
                          {value === "justify" && "☰"}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="control">
                    <span className="control-label">Case &amp; style</span>
                    <div className="segmented">
                      <button
                        type="button"
                        className={textTransform === "none" ? "active" : ""}
                        onClick={() => setTextTransform("none")}
                        title="Normal case"
                      >
                        Aa
                      </button>
                      <button
                        type="button"
                        className={textTransform === "uppercase" ? "active" : ""}
                        onClick={() => setTextTransform("uppercase")}
                        title="Uppercase"
                      >
                        AA
                      </button>
                      <button
                        type="button"
                        className={textTransform === "lowercase" ? "active" : ""}
                        onClick={() => setTextTransform("lowercase")}
                        title="Lowercase"
                      >
                        aa
                      </button>
                      <button
                        type="button"
                        className={textTransform === "capitalize" ? "active" : ""}
                        onClick={() => setTextTransform("capitalize")}
                        title="Capitalize words"
                      >
                        Ab
                      </button>
                      <button
                        type="button"
                        className={italic ? "active" : ""}
                        onClick={() => setItalic((value) => !value)}
                        title="Italic (simulated if the font has no italic)"
                        aria-pressed={italic}
                      >
                        <em>I</em>
                      </button>
                    </div>
                  </div>
                </div>

                {advancedCount > 0 && (
                  <div className="advanced">
                    <button
                      type="button"
                      className="advanced-toggle"
                      onClick={() => setShowAdvanced((v) => !v)}
                      aria-expanded={showAdvanced}
                    >
                      <span>{showAdvanced ? "▾" : "▸"}</span> Variable axes &amp; OpenType features
                      <em>{advancedCount}</em>
                    </button>

                    {showAdvanced && activeFont && (
                      <div className="advanced-body">
                        {extraAxes.length > 0 && (
                          <div className="adv-section">
                            <div className="adv-head">
                              <strong>Variable axes</strong>
                              <button
                                type="button"
                                className="text-button"
                                onClick={() => resetAxes(activeFont)}
                              >
                                Reset axes
                              </button>
                            </div>
                            <div className="axis-grid">
                              {extraAxes.map((axis) => {
                                const range = axis.max - axis.min;
                                const step = range <= 5 ? 0.01 : range <= 50 ? 0.1 : 1;
                                const value = axisValue(activeFont, axis);
                                return (
                                  <label key={axis.tag} className="control">
                                    <span className="control-label">
                                      {axis.name} <em>{Number(value.toFixed(2))}</em>
                                    </span>
                                    <input
                                      type="range"
                                      min={axis.min}
                                      max={axis.max}
                                      step={step}
                                      value={value}
                                      onChange={(event) =>
                                        setAxis(activeFont, axis.tag, Number(event.target.value))
                                      }
                                      aria-label={`${axis.name} axis`}
                                    />
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {toggleFeatures.length > 0 && (
                          <div className="adv-section">
                            <div className="adv-head">
                              <strong>OpenType features</strong>
                              <button
                                type="button"
                                className="text-button"
                                onClick={() =>
                                  setFeatureState((prev) => {
                                    const next = { ...prev };
                                    delete next[activeFont.id];
                                    return next;
                                  })
                                }
                              >
                                Reset features
                              </button>
                            </div>
                            <div className="feature-grid">
                              {toggleFeatures.map((tag) => {
                                const on = featureOn(activeFont, tag);
                                return (
                                  <button
                                    key={tag}
                                    type="button"
                                    className={`feat ${on ? "on" : ""}`}
                                    title={`${describeFeature(tag)} (${tag})`}
                                    aria-pressed={on}
                                    onClick={() => toggleFeature(activeFont, tag)}
                                  >
                                    <code>{tag}</code>
                                    <span>{describeFeature(tag)}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}

            {/* ---------------- Preview tab ---------------- */}
            {tab === "preview" && (
              <>
                <div className="sample-chips">
                  {SAMPLE_TEXTS.map((sample) => (
                    <button
                      key={sample.label}
                      type="button"
                      className="chip"
                      onClick={() => setPreviewText(sample.value)}
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>

                <div
                  ref={previewBoxRef}
                  className="preview-box"
                  style={{
                    background: palette.bg,
                    borderColor: bgKey === "light" ? "var(--line)" : "rgba(255,255,255,.08)",
                  }}
                >
                  <textarea
                    value={previewText}
                    onChange={(event) => setPreviewText(event.target.value)}
                    style={textStyleFor(activeFont)}
                    placeholder="Type something to preview your font…"
                    aria-label="Font preview text"
                    spellCheck={false}
                  />
                </div>

                <div className="preview-footer">
                  <span className="meta">
                    {previewText.length} characters · {wordCount} words · {fontSize}px
                  </span>

                  <div className="footer-actions">
                    <label className="check">
                      <input
                        type="checkbox"
                        role="switch"
                        checked={transparentPng}
                        onChange={(event) => setTransparentPng(event.target.checked)}
                      />
                      Transparent PNG
                    </label>
                    <button type="button" className="ghost-button" onClick={resetSettings}>
                      Reset
                    </button>
                    <button type="button" className="ghost-button" onClick={goFullscreen}>
                      Fullscreen
                    </button>
                    <button type="button" className="ghost-button" onClick={exportPreviewPng}>
                      Export PNG
                    </button>
                    <button type="button" className="ghost-button" onClick={downloadFont}>
                      Download font
                    </button>
                  </div>
                </div>

                <div className="sample-section">
                  <h4>Character preview</h4>
                  <div
                    className="character-sample"
                    style={textStyleFor(activeFont, {
                      fontSize: `${Math.max(16, fontSize * 0.6)}px`,
                      lineHeight: 1.9,
                      textAlign: "left",
                      textTransform: "none",
                      color: undefined,
                    })}
                  >
                    ABCDEFGHIJKLMNOPQRSTUVWXYZ
                    <br />
                    abcdefghijklmnopqrstuvwxyz
                    <br />
                    0123456789 !@#$%&amp;*()?
                  </div>
                </div>
              </>
            )}

            {/* ---------------- Specimen tab ---------------- */}
            {tab === "specimen" && activeFont && (
              <div
                className="spec-wrap"
                style={{ background: palette.bg, borderColor: bgKey === "light" ? "var(--line)" : "rgba(255,255,255,.08)" }}
              >
                <div className="waterfall">
                  <h4 style={{ color: textColor, opacity: 0.6 }}>Size ladder</h4>
                  {WATERFALL_SIZES.map((size) => (
                    <div key={size} className="wf-row">
                      <span className="wf-size" style={{ color: textColor, opacity: 0.55 }}>
                        {size}px
                      </span>
                      <div
                        className="wf-text"
                        style={textStyleFor(activeFont, {
                          fontSize: `${size}px`,
                          lineHeight: 1.25,
                          textAlign: "left",
                        })}
                      >
                        {transformText(previewText.split("\n")[0] || "Sample text", textTransform)}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="article">
                  <h4 style={{ color: textColor, opacity: 0.6 }}>In context</h4>
                  <div
                    style={textStyleFor(activeFont, {
                      fontSize: "clamp(30px, 5vw, 52px)",
                      fontWeight: weightAt(activeFont, 700),
                      lineHeight: 1.1,
                      textAlign: "left",
                      letterSpacing: "-0.01em",
                    })}
                  >
                    {transformText("A quiet argument for better typography", textTransform)}
                  </div>
                  <div
                    style={textStyleFor(activeFont, {
                      fontSize: "19px",
                      fontWeight: weightAt(activeFont, 400),
                      lineHeight: 1.5,
                      textAlign: "left",
                      opacity: 0.75,
                      margin: "12px 0 20px",
                    })}
                  >
                    {transformText("Why the shape of a letter changes how long people stay.", textTransform)}
                  </div>
                  <div
                    className="article-cols"
                    style={textStyleFor(activeFont, {
                      fontSize: "16px",
                      fontWeight: weightAt(activeFont, 400),
                      lineHeight: 1.65,
                      letterSpacing: "0px",
                      textAlign: textAlign === "justify" ? "justify" : "left",
                    })}
                  >
                    {transformText(
                      "Readers rarely notice good type; they only notice when it fails. Spacing, contrast and rhythm decide whether a paragraph feels inviting or exhausting. Try your font at body size, then push the line height and letter spacing until the page breathes. Numbers 0123456789 should be clear at a glance, and the difference between I, l and 1 should never be a guess. When a design needs to be read, not just seen, the details of the letterforms do the heavy lifting.",
                      textTransform
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* ---------------- Compare tab ---------------- */}
            {tab === "compare" && (
              <>
                <div className="sample-chips">
                  {SAMPLE_TEXTS.map((sample) => (
                    <button
                      key={sample.label}
                      type="button"
                      className="chip"
                      onClick={() => setPreviewText(sample.value)}
                    >
                      {sample.label}
                    </button>
                  ))}
                </div>

                <div className="compare-toolbar">
                  <input
                    className="compare-input"
                    value={previewText}
                    onChange={(event) => setPreviewText(event.target.value)}
                    placeholder="Type text to compare across fonts…"
                    aria-label="Comparison text"
                    spellCheck={false}
                  />
                  <div className="segmented small">
                    <button
                      type="button"
                      className={!compareGrid ? "active" : ""}
                      onClick={() => setCompareGrid(false)}
                      title="List layout"
                    >
                      ☰
                    </button>
                    <button
                      type="button"
                      className={compareGrid ? "active" : ""}
                      onClick={() => setCompareGrid(true)}
                      title="Grid layout"
                    >
                      ▦
                    </button>
                  </div>
                </div>

                <div className={`compare-list ${compareGrid ? "grid" : ""}`}>
                  {visibleFonts.map((font) => (
                    <article
                      key={font.id}
                      className={`compare-card ${activeFont?.id === font.id ? "current" : ""}`}
                    >
                      <header>
                        <div>
                          <strong>{font.name}</strong>
                          <small>
                            {formatSize(font.size)} · {font.fileName}
                          </small>
                        </div>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => {
                            setSelectedFontId(font.id);
                            setTab("preview");
                          }}
                        >
                          Preview
                        </button>
                      </header>
                      <div
                        className="compare-body"
                        style={{
                          background: palette.bg,
                          ...textStyleFor(font, { fontSize: `${Math.min(fontSize, 72)}px` }),
                        }}
                      >
                        {transformText(previewText || " ", textTransform)}
                      </div>
                    </article>
                  ))}
                  {visibleFonts.length === 0 && <p className="empty-hint">No fonts to compare.</p>}
                </div>
              </>
            )}

            {/* ---------------- Glyphs tab ---------------- */}
            {tab === "glyphs" && activeFont && (
              <div className="glyph-panel">
                <div className="glyph-tools">
                  <input
                    className="compare-input"
                    value={glyphQuery}
                    onChange={(event) => setGlyphQuery(event.target.value)}
                    placeholder="Find a glyph — type a character or U+0041"
                    aria-label="Search glyphs"
                    spellCheck={false}
                  />
                  <select
                    className="sort-select"
                    value={glyphBlock}
                    onChange={(event) => setGlyphBlock(event.target.value)}
                    aria-label="Unicode block"
                  >
                    <option value="all">All blocks</option>
                    {blockStats.map((block) => (
                      <option key={block.index} value={String(block.index)}>
                        {block.name} ({block.count})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="glyph-layout">
                  <div className="glyph-main">
                    <div className="glyph-grid">
                      {glyphList.slice(0, glyphLimit).map((cp) => (
                        <button
                          key={cp}
                          type="button"
                          className={`glyph-cell ${selectedGlyph === cp ? "sel" : ""}`}
                          title={`U+${hex(cp)}`}
                          style={{ fontFamily: selectedGlyphFont }}
                          onClick={() => setSelectedGlyph(cp)}
                          onDoubleClick={() =>
                            copyText(String.fromCodePoint(cp), `Copied “${String.fromCodePoint(cp)}”.`)
                          }
                        >
                          {glyphText(cp)}
                        </button>
                      ))}
                    </div>

                    {glyphList.length === 0 && (
                      <p className="empty-hint">No glyphs match your filters.</p>
                    )}

                    {glyphList.length > glyphLimit && (
                      <div className="more-row">
                        <button
                          type="button"
                          className="ghost-button"
                          onClick={() => setGlyphLimit((n) => n + GLYPH_PAGE)}
                        >
                          Show more ({(glyphList.length - glyphLimit).toLocaleString()} left)
                        </button>
                      </div>
                    )}

                    <p className="glyph-note">
                      {glyphList.length.toLocaleString()} glyph
                      {glyphList.length === 1 ? "" : "s"} in <strong>{activeFont.name}</strong>
                      {activeFont.meta.codepoints.length === 0
                        ? " — character map unavailable, showing common glyphs (missing ones appear as boxes)."
                        : "."}{" "}
                      Click a glyph for details, double-click to copy it.
                    </p>
                  </div>

                  <aside className="glyph-detail">
                    {selectedGlyph !== null ? (
                      <>
                        <div
                          className="glyph-big"
                          style={{ fontFamily: selectedGlyphFont, fontVariationSettings: variationFor(activeFont), fontWeight: weightAt(activeFont, fontWeight) }}
                        >
                          {glyphText(selectedGlyph)}
                        </div>
                        <dl className="glyph-meta">
                          <div>
                            <dt>Unicode</dt>
                            <dd>U+{hex(selectedGlyph)}</dd>
                          </div>
                          <div>
                            <dt>Decimal</dt>
                            <dd>{selectedGlyph}</dd>
                          </div>
                          <div>
                            <dt>HTML</dt>
                            <dd>&amp;#x{hex(selectedGlyph, 1)};</dd>
                          </div>
                          <div>
                            <dt>JavaScript</dt>
                            <dd>
                              {selectedGlyph > 0xffff
                                ? `\\u{${hex(selectedGlyph, 1)}}`
                                : `\\u${hex(selectedGlyph)}`}
                            </dd>
                          </div>
                          <div>
                            <dt>Block</dt>
                            <dd>
                              {UNICODE_BLOCKS.find(
                                (b) => selectedGlyph >= b[1] && selectedGlyph <= b[2]
                              )?.[0] ?? "—"}
                            </dd>
                          </div>
                        </dl>
                        <div className="footer-actions">
                          <button
                            type="button"
                            className="ghost-button"
                            onClick={() =>
                              copyText(
                                String.fromCodePoint(selectedGlyph),
                                "Character copied."
                              )
                            }
                          >
                            Copy character
                          </button>
                          <button
                            type="button"
                            className="ghost-button"
                            onClick={() => copyText(`U+${hex(selectedGlyph)}`, "Code point copied.")}
                          >
                            Copy U+code
                          </button>
                        </div>
                      </>
                    ) : (
                      <p className="empty-hint">Select a glyph to inspect it.</p>
                    )}
                  </aside>
                </div>
              </div>
            )}

            {/* ---------------- Details tab ---------------- */}
            {tab === "info" && activeFont && (
              <div className="info-panel">
                {activeFont.meta.limited && (
                  <div className="message info">{activeFont.meta.limited}</div>
                )}

                <div className="info-grid">
                  <section className="info-card">
                    <h4>Identity</h4>
                    <dl className="kv">
                      {metaRows
                        .filter(([, value]) => !!value)
                        .map(([label, value]) => (
                          <div key={label}>
                            <dt>{label}</dt>
                            <dd>
                              {label.endsWith("URL") && value && /^https?:\/\//i.test(value) ? (
                                <a href={value} target="_blank" rel="noopener noreferrer nofollow">
                                  {value}
                                </a>
                              ) : (
                                value
                              )}
                            </dd>
                          </div>
                        ))}
                      {metaRows.every(([, value]) => !value) && (
                        <p className="empty-hint">No naming information found in this file.</p>
                      )}
                    </dl>
                  </section>

                  <section className="info-card">
                    <h4>Technical</h4>
                    <dl className="kv">
                      {techRows
                        .filter(([, value]) => !!value)
                        .map(([label, value]) => (
                          <div key={label}>
                            <dt>{label}</dt>
                            <dd>{value}</dd>
                          </div>
                        ))}
                    </dl>
                  </section>
                </div>

                {activeFont.meta.axes.length > 0 && (
                  <section className="info-card wide">
                    <h4>Variable axes &amp; named instances</h4>
                    <div className="axis-table">
                      {activeFont.meta.axes.map((axis) => (
                        <div key={axis.tag} className="axis-row">
                          <code>{axis.tag}</code>
                          <span>{axis.name}</span>
                          <em>
                            {Number(axis.min.toFixed(2))} – {Number(axis.max.toFixed(2))} · default{" "}
                            {Number(axis.def.toFixed(2))}
                          </em>
                        </div>
                      ))}
                    </div>
                    {activeFont.meta.instances.length > 0 && (
                      <div className="instance-list">
                        {activeFont.meta.instances.map((instance, index) => (
                          <button
                            key={`${instance.name}-${index}`}
                            type="button"
                            className="chip"
                            onClick={() => applyInstance(activeFont, instance)}
                            title="Apply this instance to the preview"
                          >
                            {instance.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </section>
                )}

                {activeFont.meta.features.length > 0 && (
                  <section className="info-card wide">
                    <h4>OpenType features · {activeFont.meta.features.length}</h4>
                    <div className="instance-list">
                      {activeFont.meta.features.map((tag) => (
                        <span key={tag} className="tag-chip" title={describeFeature(tag)}>
                          <code>{tag}</code> {describeFeature(tag)}
                        </span>
                      ))}
                    </div>
                  </section>
                )}

                {blockStats.length > 0 && (
                  <section className="info-card wide">
                    <h4>Unicode coverage</h4>
                    <div className="coverage">
                      {blockStats.map((block) => {
                        const pct = Math.round((block.count / block.total) * 100);
                        return (
                          <div key={block.index} className="cov-row">
                            <span className="cov-name">{block.name}</span>
                            <div className="cov-bar">
                              <i style={{ width: `${Math.max(2, pct)}%` }} />
                            </div>
                            <span className="cov-num">
                              {block.count.toLocaleString()} / {block.total.toLocaleString()}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                <section className="info-card wide">
                  <h4>Coverage checker</h4>
                  <p className="glyph-note" style={{ marginTop: 0 }}>
                    Paste your real content to see which characters this font can&apos;t display.
                  </p>
                  <textarea
                    className="checker"
                    value={coverageText}
                    onChange={(event) => setCoverageText(event.target.value)}
                    placeholder="Paste text in any language…"
                    spellCheck={false}
                    aria-label="Text to check for missing glyphs"
                  />
                  {activeFont.cpSet.size === 0 ? (
                    <p className="empty-hint">Character map unavailable for this file.</p>
                  ) : missingChars && missingChars.total > 0 ? (
                    missingChars.missing.length === 0 ? (
                      <p className="ok-note">
                        ✓ All {missingChars.total} unique characters are supported.
                      </p>
                    ) : (
                      <div>
                        <p className="warn-note">
                          {missingChars.missing.length} of {missingChars.total} unique characters
                          are missing:
                        </p>
                        <div className="instance-list">
                          {missingChars.missing.map((char) => (
                            <span key={char} className="tag-chip missing">
                              {char} <code>U+{hex(char.codePointAt(0) as number)}</code>
                            </span>
                          ))}
                        </div>
                      </div>
                    )
                  ) : null}
                </section>
              </div>
            )}

            {/* ---------------- Export tab ---------------- */}
            {tab === "css" && activeFont && (
              <div className="css-panel">
                <div className="css-head">
                  <div className="css-title">
                    <h4>Ready-to-use code</h4>
                    <select
                      className="sort-select"
                      value={snippetKind}
                      onChange={(event) => setSnippetKind(event.target.value as SnippetKind)}
                      aria-label="Snippet type"
                    >
                      <option value="css">CSS @font-face</option>
                      <option value="tailwind">Tailwind CSS</option>
                      <option value="next">Next.js (next/font/local)</option>
                      <option value="html">HTML + preload</option>
                    </select>
                  </div>
                  <div className="footer-actions">
                    {snippetKind !== "next" && (
                      <label className="check">
                        <input
                          type="checkbox"
                        role="switch"
                          checked={embedCss}
                          onChange={(event) => setEmbedCss(event.target.checked)}
                        />
                        Embed as base64
                      </label>
                    )}
                    <button type="button" className="ghost-button" onClick={copyCss}>
                      {copied ? "Copied ✓" : "Copy code"}
                    </button>
                    <button type="button" className="ghost-button" onClick={downloadCss}>
                      Download snippet
                    </button>
                    <button type="button" className="ghost-button" onClick={downloadFont}>
                      Download font
                    </button>
                  </div>
                </div>
                <pre className="code-block">
                  <code>{snippetDisplay}</code>
                </pre>
                <p className="glyph-note">
                  The snippet reflects your current size, weight, spacing, axes and features. Put{" "}
                  <code>{activeFont.fileName}</code> in a <code>/fonts</code> folder and adjust the{" "}
                  <code>src</code> path if needed.
                  {embedCss && base64 && base64.length > 1_000_000
                    ? " Embedded data is large — prefer a separate file for production."
                    : ""}
                </p>
                <p className="glyph-note">
                  Check the font&apos;s license allows web embedding before you publish it.
                </p>
              </div>
            )}

            <div className="shortcuts">
              <span><kbd>Ctrl/⌘</kbd> <kbd>O</kbd> add fonts</span>
              <span><kbd>Ctrl/⌘</kbd> <kbd>K</kbd> search</span>
              <span><kbd>↑</kbd> <kbd>↓</kbd> switch font</span>
              <span><kbd>1</kbd>–<kbd>6</kbd> switch tab</span>
            </div>
          </main>
        </div>
      ) : (
        /* ---------------------------------------------------------- */
        /* Empty state                                                 */
        /* ---------------------------------------------------------- */
        <section className="panel empty-state">
          <div className="empty-icon">Aa</div>
          <h3>Your font library is empty</h3>
          <p>Add one or more font files above to start testing typography.</p>
        </section>
      )}

      {/* ---------------------------------------------------------- */}
      {/* Toasts                                                      */}
      {/* ---------------------------------------------------------- */}
      <div className="toast-stack" aria-live="polite">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`toast ${toast.type}`}
            onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
          >
            <span className="toast-dot" />
            <span>{toast.message}</span>
          </div>
        ))}
      </div>

      {/* ---------------------------------------------------------- */}
      {/* Styles                                                      */}
      {/* ---------------------------------------------------------- */}
      <style jsx>{`
        .font-viewer {
          --brand: #ff5a1f;
          --brand-dark: #e64a14;
          --brand-soft: #fff2ec;
          --brand-ring: rgba(255, 90, 31, 0.16);
          --ink: #16151a;
          --muted: #6b7280;
          --muted-2: #8b8b96;
          --line: #ececf1;
          --card: #ffffff;
          --soft: #f4f4f7;
          --softer: #fafafc;
          --hover-line: #ffc9b4;
          --code-bg: #16151a;
          --code-ink: #e8e8ee;
          --radius: 18px;
          --shadow-sm: 0 1px 2px rgba(16, 24, 40, 0.05);
          --shadow-md: 0 16px 40px -20px rgba(16, 24, 40, 0.28);

          display: flex;
          flex-direction: column;
          gap: 22px;
          color: var(--ink);
          font-family: inherit;
        }

        .font-viewer[data-theme="dark"] {
          --brand-soft: rgba(255, 90, 31, 0.14);
          --brand-ring: rgba(255, 90, 31, 0.3);
          --ink: #f4f4f5;
          --muted: #a1a1aa;
          --muted-2: #8e8e99;
          --line: #2c2c36;
          --card: #17171c;
          --soft: #23232b;
          --softer: #1d1d24;
          --hover-line: rgba(255, 90, 31, 0.5);
          --code-bg: #0e0e12;
          --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.4);
          --shadow-md: 0 16px 40px -20px rgba(0, 0, 0, 0.8);
        }

        .font-viewer :global(*) {
          box-sizing: border-box;
        }

        .panel,
        .upload-card {
          position: relative;
          background: var(--card);
          border: 1px solid var(--line);
          border-radius: var(--radius);
          padding: 24px;
          box-shadow: var(--shadow-sm);
          transition: background 0.2s ease, border-color 0.2s ease;
        }

        .upload-card {
          overflow: hidden;
        }

        .upload-card::before {
          content: "";
          position: absolute;
          inset: 0 0 auto 0;
          height: 4px;
          background: linear-gradient(90deg, var(--brand) 0%, var(--brand-dark) 55%, #ff8a4c 100%);
        }

        button:focus-visible,
        input:focus-visible,
        select:focus-visible,
        textarea:focus-visible,
        .font-item:focus-visible {
          outline: 2px solid var(--brand);
          outline-offset: 2px;
        }

        /* ------------------------- headers ------------------------- */
        .card-head,
        .panel-head {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 16px;
        }

        .head-text h2 {
          margin: 6px 0 6px;
          font-size: 22px;
          font-weight: 750;
          letter-spacing: -0.02em;
        }

        .head-text p {
          margin: 0;
          max-width: 68ch;
          color: var(--muted);
          font-size: 14px;
          line-height: 1.55;
        }

        .eyebrow {
          color: var(--brand-dark);
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1.4px;
        }

        .head-badges {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-shrink: 0;
        }

        .pill {
          background: var(--brand-soft);
          color: var(--brand-dark);
          padding: 7px 13px;
          border-radius: 999px;
          font-size: 12px;
          font-weight: 700;
          white-space: nowrap;
        }

        .font-viewer[data-theme="dark"] .pill {
          color: #ff8a4c;
        }

        .pill.ghost {
          background: var(--soft);
          color: var(--muted);
        }

        .theme-toggle {
          width: 34px;
          height: 34px;
          border-radius: 999px;
          border: 1px solid var(--line);
          background: var(--softer);
          color: var(--ink);
          font-size: 15px;
          cursor: pointer;
          transition: border-color 0.15s ease, background 0.15s ease;
        }

        .theme-toggle:hover {
          border-color: var(--hover-line);
          background: var(--brand-soft);
        }

        /* ------------------------- drop zone ------------------------ */
        .drop-zone {
          margin-top: 22px;
          border: 2px dashed var(--line);
          border-radius: 16px;
          padding: 38px 18px;
          text-align: center;
          background: linear-gradient(180deg, var(--card) 0%, var(--softer) 100%);
          transition: border-color 0.18s ease, background 0.18s ease, transform 0.18s ease;
        }

        .drop-zone.drag-active {
          border-color: var(--brand);
          background: var(--brand-soft);
        }

        .upload-card.compact .card-head {
          align-items: center;
        }

        .upload-card.compact .head-text p,
        .upload-card.compact .drop-zone small {
          display: none;
        }

        .upload-card.compact .head-text h2 {
          margin: 4px 0 0;
          font-size: 18px;
        }

        .upload-card.compact .drop-zone {
          display: flex;
          align-items: center;
          gap: 16px;
          margin-top: 16px;
          padding: 14px 18px;
          text-align: left;
        }

        .upload-card.compact .drop-copy {
          flex: 1;
          min-width: 0;
        }

        .upload-card.compact .upload-icon {
          width: 44px;
          height: 44px;
          flex: 0 0 44px;
          margin: 0;
          font-size: 19px;
          border-radius: 12px;
        }

        .upload-card.compact .drop-zone h3 {
          margin: 0;
          font-size: 14.5px;
        }

        .upload-card.compact .drop-zone p {
          margin: 2px 0 0;
          font-size: 12.5px;
        }

        .upload-icon,
        .empty-icon {
          width: 60px;
          height: 60px;
          margin: 0 auto 14px;
          display: grid;
          place-items: center;
          border-radius: 16px;
          background: linear-gradient(140deg, #ff7a45, var(--brand-dark));
          color: #fff;
          font-size: 26px;
          font-weight: 800;
          box-shadow: 0 10px 24px -12px rgba(230, 74, 20, 0.85);
        }

        .drop-zone h3,
        .empty-state h3 {
          margin: 0 0 7px;
          font-size: 17px;
          font-weight: 700;
        }

        .drop-zone p,
        .empty-state p {
          margin: 0 0 18px;
          color: var(--muted);
          font-size: 14px;
        }

        .drop-zone small {
          display: block;
          margin-top: 16px;
          color: var(--muted-2);
          font-size: 12px;
          line-height: 1.5;
        }

        .drop-overlay {
          position: fixed;
          inset: 0;
          z-index: 100;
          display: grid;
          place-items: center;
          background: rgba(22, 21, 26, 0.55);
          backdrop-filter: blur(6px);
          pointer-events: none;
        }

        .drop-overlay-card {
          padding: 36px 54px;
          border-radius: 22px;
          text-align: center;
          background: var(--card);
          border: 2px dashed var(--brand);
          box-shadow: var(--shadow-md);
        }

        .drop-overlay-card h3 {
          margin: 0 0 4px;
          font-size: 20px;
        }

        .drop-overlay-card p {
          margin: 0;
          color: var(--muted);
          font-size: 13px;
        }

        /* ------------------------- buttons ------------------------- */
        .primary-button {
          display: inline-flex;
          align-items: center;
          gap: 9px;
          border: 0;
          border-radius: 11px;
          padding: 12px 22px;
          background: linear-gradient(135deg, var(--brand) 0%, var(--brand-dark) 100%);
          color: #fff;
          font-size: 14px;
          font-weight: 700;
          cursor: pointer;
          white-space: nowrap;
          box-shadow: 0 12px 26px -14px rgba(230, 74, 20, 0.95);
          transition: transform 0.15s ease, box-shadow 0.15s ease, filter 0.15s ease;
        }

        .primary-button:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 16px 32px -14px rgba(230, 74, 20, 1);
          filter: brightness(1.03);
        }

        .primary-button:disabled {
          opacity: 0.65;
          cursor: not-allowed;
          box-shadow: none;
        }

        .text-button {
          border: 0;
          background: transparent;
          color: var(--brand-dark);
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          white-space: nowrap;
          padding: 4px 2px;
        }

        .font-viewer[data-theme="dark"] .text-button {
          color: #ff8a4c;
        }

        .text-button:hover {
          text-decoration: underline;
        }

        .text-button.danger-text {
          color: #d92d20;
        }

        .ghost-button {
          border: 1px solid var(--line);
          background: var(--card);
          color: var(--ink);
          border-radius: 10px;
          padding: 9px 14px;
          font-size: 12.5px;
          font-weight: 650;
          cursor: pointer;
          transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease;
        }

        .ghost-button:hover {
          border-color: var(--hover-line);
          color: var(--brand-dark);
          background: var(--brand-soft);
        }

        .icon-button {
          width: 30px;
          height: 30px;
          flex: 0 0 30px;
          display: grid;
          place-items: center;
          border: 0;
          border-radius: 8px;
          background: var(--soft);
          color: var(--muted);
          font-size: 15px;
          line-height: 1;
          cursor: pointer;
          transition: background 0.15s ease, color 0.15s ease;
        }

        .icon-button:hover {
          background: var(--brand-soft);
          color: var(--brand-dark);
        }

        .icon-button.fav-on {
          color: var(--brand);
          background: var(--brand-soft);
        }

        .icon-button.danger:hover {
          background: rgba(217, 45, 32, 0.14);
          color: #d92d20;
        }

        .check {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          color: var(--muted);
          font-size: 12.5px;
          font-weight: 600;
          cursor: pointer;
          user-select: none;
        }

        .check input {
          appearance: none;
          -webkit-appearance: none;
          position: relative;
          flex: 0 0 34px;
          width: 34px;
          height: 20px;
          margin: 0;
          border-radius: 999px;
          background: var(--line);
          cursor: pointer;
          transition: background 0.18s ease;
        }

        .check input::after {
          content: "";
          position: absolute;
          top: 2px;
          left: 2px;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
          transition: transform 0.18s ease;
        }

        .check input:checked {
          background: linear-gradient(135deg, var(--brand) 0%, var(--brand-dark) 100%);
        }

        .check input:checked::after {
          transform: translateX(14px);
        }

        /* ------------------------- messages ------------------------ */
        .message {
          display: flex;
          align-items: center;
          gap: 9px;
          margin-top: 14px;
          padding: 11px 14px;
          border-radius: 10px;
          font-size: 13px;
          line-height: 1.5;
          overflow-wrap: anywhere;
        }

        .message.info {
          color: var(--muted);
          background: var(--soft);
        }

        .spinner {
          width: 14px;
          height: 14px;
          flex: 0 0 14px;
          border-radius: 50%;
          border: 2px solid rgba(255, 255, 255, 0.45);
          border-top-color: #fff;
          animation: spin 0.7s linear infinite;
        }

        .spinner.dark {
          border-color: rgba(128, 128, 128, 0.3);
          border-top-color: var(--brand);
        }

        @keyframes spin {
          to {
            transform: rotate(360deg);
          }
        }

        /* ------------------------- workspace ----------------------- */
        .workspace {
          display: grid;
          grid-template-columns: minmax(270px, 0.8fr) minmax(0, 1.9fr);
          gap: 20px;
          align-items: start;
        }

        .font-library {
          position: sticky;
          top: 16px;
        }

        .font-library,
        .preview-panel {
          min-width: 0;
        }

        .panel-head h3 {
          margin: 5px 0 3px;
          font-size: 17px;
          font-weight: 750;
          letter-spacing: -0.01em;
          overflow-wrap: anywhere;
        }

        .panel-head p {
          margin: 0;
          color: var(--muted);
          font-size: 12.5px;
        }

        /* ------------------------- library tools ------------------- */
        .library-tools {
          display: flex;
          gap: 8px;
          margin-top: 16px;
        }

        .search-wrap {
          position: relative;
          flex: 1;
          min-width: 0;
        }

        .search-icon {
          position: absolute;
          left: 11px;
          top: 50%;
          transform: translateY(-50%);
          color: var(--muted-2);
          font-size: 15px;
          pointer-events: none;
        }

        .search-input {
          width: 100%;
          padding: 10px 12px 10px 30px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--softer);
          font-size: 13px;
          color: var(--ink);
          outline: none;
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }

        .search-input:focus {
          border-color: var(--brand);
          background: var(--card);
          box-shadow: 0 0 0 3px var(--brand-ring);
        }

        .sort-select {
          padding: 10px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--softer);
          font-size: 12.5px;
          color: var(--ink);
          cursor: pointer;
          outline: none;
          max-width: 100%;
        }

        .filter-row {
          display: flex;
          gap: 6px;
          margin-top: 12px;
          flex-wrap: wrap;
        }

        .filter-chip {
          border: 1px solid var(--line);
          background: var(--card);
          color: var(--muted);
          border-radius: 999px;
          padding: 5px 11px;
          font-size: 11.5px;
          font-weight: 650;
          cursor: pointer;
          transition: all 0.15s ease;
        }

        .filter-chip.active {
          border-color: var(--brand);
          background: var(--brand-soft);
          color: var(--brand-dark);
        }

        .font-viewer[data-theme="dark"] .filter-chip.active {
          color: #ff8a4c;
        }

        /* ------------------------- font list ----------------------- */
        .font-list {
          display: flex;
          flex-direction: column;
          gap: 9px;
          margin-top: 14px;
          max-height: 560px;
          overflow-y: auto;
          padding-right: 2px;
        }

        .font-item {
          display: flex;
          align-items: center;
          gap: 10px;
          border: 1px solid var(--line);
          border-radius: 12px;
          padding: 9px 10px;
          cursor: pointer;
          background: var(--card);
          transition: border-color 0.15s ease, background 0.15s ease;
        }

        .font-item:hover {
          border-color: var(--hover-line);
          background: var(--brand-soft);
        }

        .font-item.active {
          border-color: var(--brand);
          background: var(--brand-soft);
          box-shadow: inset 3px 0 0 var(--brand);
        }

        .font-sample {
          width: 44px;
          height: 44px;
          flex: 0 0 44px;
          display: grid;
          place-items: center;
          background: var(--soft);
          border-radius: 10px;
          font-size: 22px;
          line-height: 1;
          color: var(--ink);
        }

        .font-item.active .font-sample {
          background: var(--card);
        }

        .font-info {
          display: flex;
          flex-direction: column;
          gap: 3px;
          min-width: 0;
          flex: 1;
        }

        .font-info strong {
          font-size: 13.5px;
          font-weight: 700;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .font-info small {
          display: flex;
          align-items: center;
          gap: 5px;
          color: var(--muted-2);
          font-size: 10.5px;
          white-space: nowrap;
          overflow: hidden;
        }

        .badge {
          padding: 1px 6px;
          border-radius: 5px;
          background: var(--soft);
          color: var(--muted);
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 0.4px;
        }

        .badge.var {
          background: var(--brand-soft);
          color: var(--brand-dark);
        }

        .font-viewer[data-theme="dark"] .badge.var {
          color: #ff8a4c;
        }

        .rename-input {
          width: 100%;
          padding: 5px 8px;
          border: 1px solid var(--brand);
          border-radius: 7px;
          background: var(--card);
          color: var(--ink);
          font-size: 13px;
          outline: none;
          box-shadow: 0 0 0 3px var(--brand-ring);
        }

        .font-actions {
          display: flex;
          gap: 4px;
          flex-shrink: 0;
        }

        .empty-hint {
          margin: 10px 2px;
          color: var(--muted-2);
          font-size: 12.5px;
        }

        /* ------------------------- tabs ---------------------------- */
        .preview-head {
          flex-wrap: wrap;
          gap: 12px;
          margin-bottom: 18px;
        }

        .preview-sub {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          margin-top: 6px;
        }

        .stat {
          padding: 3px 9px;
          border-radius: 999px;
          background: var(--soft);
          color: var(--muted);
          font-size: 11px;
          font-weight: 650;
        }

        .stat.accent {
          background: var(--brand-soft);
          color: var(--brand-dark);
        }

        .font-viewer[data-theme="dark"] .stat.accent {
          color: #ff8a4c;
        }

        .tab-bar {
          display: flex;
          flex-wrap: wrap;
          gap: 3px;
          padding: 4px;
          background: var(--soft);
          border-radius: 11px;
        }

        .tab {
          border: 0;
          background: transparent;
          border-radius: 8px;
          padding: 7px 14px;
          font-size: 12.5px;
          font-weight: 650;
          color: var(--muted);
          cursor: pointer;
          transition: background 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
        }

        .tab:hover {
          color: var(--brand-dark);
        }

        .tab.active {
          background: var(--card);
          color: var(--brand-dark);
          box-shadow: var(--shadow-sm);
        }

        .font-viewer[data-theme="dark"] .tab.active,
        .font-viewer[data-theme="dark"] .tab:hover {
          color: #ff8a4c;
        }

        /* ------------------------- controls ------------------------ */
        .controls {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
          gap: 14px;
          margin-bottom: 16px;
        }

        .control {
          display: flex;
          flex-direction: column;
          gap: 8px;
          min-width: 0;
        }

        .control-label {
          display: flex;
          justify-content: space-between;
          align-items: baseline;
          gap: 6px;
          color: var(--muted);
          font-size: 11.5px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }

        .control-label em {
          font-style: normal;
          font-size: 11.5px;
          font-weight: 700;
          color: var(--brand-dark);
          text-transform: none;
          letter-spacing: 0;
          white-space: nowrap;
        }

        .font-viewer[data-theme="dark"] .control-label em {
          color: #ff8a4c;
        }

        .control input[type="range"] {
          width: 100%;
          accent-color: var(--brand);
          cursor: pointer;
        }

        .fixed-chip {
          padding: 8px 10px;
          border-radius: 9px;
          background: var(--soft);
          color: var(--muted);
          font-size: 12px;
          font-weight: 600;
        }

        .swatches {
          display: flex;
          gap: 7px;
          flex-wrap: wrap;
        }

        .swatch {
          width: 26px;
          height: 26px;
          border-radius: 8px;
          border: 2px solid rgba(128, 128, 128, 0.35);
          cursor: pointer;
          transition: transform 0.15s ease, box-shadow 0.15s ease;
        }

        .swatch:hover {
          transform: translateY(-1px);
        }

        .swatch.active {
          box-shadow: 0 0 0 3px var(--brand-ring);
        }

        .color-row {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        .color-row input[type="color"] {
          width: 34px;
          height: 30px;
          padding: 0;
          border: 1px solid var(--line);
          border-radius: 8px;
          background: var(--card);
          cursor: pointer;
        }

        .color-row code {
          font-size: 11.5px;
          color: var(--muted);
          letter-spacing: 0.4px;
        }

        .segmented {
          display: flex;
          gap: 3px;
          padding: 3px;
          background: var(--soft);
          border-radius: 10px;
        }

        .segmented.small {
          flex-shrink: 0;
        }

        .segmented button {
          flex: 1;
          min-width: 28px;
          border: 0;
          background: transparent;
          border-radius: 7px;
          padding: 6px 8px;
          font-size: 12.5px;
          color: var(--muted);
          cursor: pointer;
          transition: background 0.15s ease, color 0.15s ease;
        }

        .segmented button:hover {
          color: var(--brand-dark);
        }

        .segmented button.active {
          background: var(--card);
          color: var(--brand-dark);
          font-weight: 700;
          box-shadow: var(--shadow-sm);
        }

        .font-viewer[data-theme="dark"] .segmented button.active,
        .font-viewer[data-theme="dark"] .segmented button:hover {
          color: #ff8a4c;
        }

        /* ------------------------- advanced ------------------------- */
        .advanced {
          margin-bottom: 16px;
          border: 1px solid var(--line);
          border-radius: 12px;
          background: var(--softer);
        }

        .advanced-toggle {
          width: 100%;
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 11px 14px;
          border: 0;
          background: transparent;
          color: var(--ink);
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          text-align: left;
        }

        .advanced-toggle em {
          margin-left: auto;
          padding: 1px 8px;
          border-radius: 999px;
          background: var(--brand-soft);
          color: var(--brand-dark);
          font-style: normal;
          font-size: 11px;
        }

        .advanced-body {
          padding: 4px 14px 14px;
          display: flex;
          flex-direction: column;
          gap: 16px;
        }

        .adv-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 10px;
          font-size: 12.5px;
        }

        .axis-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
          gap: 14px;
        }

        .feature-grid {
          display: flex;
          flex-wrap: wrap;
          gap: 7px;
          max-height: 190px;
          overflow-y: auto;
        }

        .feat {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          border: 1px solid var(--line);
          background: var(--card);
          color: var(--muted);
          border-radius: 9px;
          padding: 5px 10px;
          font-size: 11.5px;
          cursor: pointer;
          transition: all 0.15s ease;
        }

        .feat code {
          font-weight: 800;
          color: var(--ink);
        }

        .feat:hover {
          border-color: var(--hover-line);
        }

        .feat.on {
          border-color: var(--brand);
          background: var(--brand-soft);
        }

        .feat.on code {
          color: var(--brand-dark);
        }

        .font-viewer[data-theme="dark"] .feat.on code {
          color: #ff8a4c;
        }

        /* ------------------------- sample chips -------------------- */
        .sample-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 7px;
          margin-bottom: 14px;
        }

        .chip {
          border: 1px solid var(--line);
          background: var(--card);
          border-radius: 999px;
          padding: 6px 13px;
          font-size: 12px;
          font-weight: 600;
          color: var(--muted);
          cursor: pointer;
          transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease;
        }

        .chip:hover {
          border-color: var(--hover-line);
          color: var(--brand-dark);
          background: var(--brand-soft);
        }

        /* ------------------------- preview ------------------------- */
        .preview-box {
          border: 1px solid var(--line);
          border-radius: 14px;
          padding: 22px;
          box-shadow: var(--shadow-sm);
          transition: background 0.2s ease;
        }

        .preview-box:fullscreen {
          display: flex;
          padding: 6vh 6vw;
          border-radius: 0;
        }

        .preview-box textarea {
          display: block;
          width: 100%;
          min-height: 210px;
          padding: 0;
          border: 0;
          outline: none;
          resize: vertical;
          background: transparent;
          color: inherit;
          font: inherit;
        }

        .preview-box:fullscreen textarea {
          min-height: 100%;
          resize: none;
        }

        .preview-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 10px;
          margin-top: 12px;
        }

        .meta {
          color: var(--muted-2);
          font-size: 11.5px;
        }

        .footer-actions {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
        }

        /* ------------------------- sample section ------------------ */
        .sample-section {
          margin-top: 24px;
          padding-top: 18px;
          border-top: 1px solid var(--line);
        }

        .sample-section h4,
        .waterfall h4,
        .article h4,
        .info-card h4 {
          margin: 0 0 12px;
          font-size: 13px;
          font-weight: 750;
          text-transform: uppercase;
          letter-spacing: 0.6px;
          color: var(--muted);
        }

        .character-sample {
          color: var(--ink);
          overflow-wrap: anywhere;
        }

        /* ------------------------- specimen ------------------------- */
        .spec-wrap {
          display: flex;
          flex-direction: column;
          gap: 32px;
          padding: 26px;
          border: 1px solid var(--line);
          border-radius: 14px;
        }

        .wf-row {
          display: grid;
          grid-template-columns: 48px minmax(0, 1fr);
          align-items: baseline;
          gap: 12px;
          padding: 4px 0;
        }

        .wf-size {
          font-size: 11px;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        }

        .wf-text {
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .article-cols {
          column-count: 2;
          column-gap: 32px;
        }

        /* ------------------------- compare ------------------------- */
        .compare-toolbar,
        .glyph-tools {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-bottom: 14px;
        }

        .compare-input {
          flex: 1;
          min-width: 0;
          padding: 10px 12px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--softer);
          color: var(--ink);
          font-size: 13px;
          outline: none;
        }

        .compare-input:focus {
          border-color: var(--brand);
          background: var(--card);
          box-shadow: 0 0 0 3px var(--brand-ring);
        }

        .compare-list {
          display: flex;
          flex-direction: column;
          gap: 14px;
        }

        .compare-list.grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
        }

        .compare-card {
          border: 1px solid var(--line);
          border-radius: 14px;
          overflow: hidden;
          min-width: 0;
        }

        .compare-card.current {
          border-color: var(--brand);
          box-shadow: 0 0 0 3px var(--brand-ring);
        }

        .compare-card header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 12px 16px;
          background: var(--softer);
          border-bottom: 1px solid var(--line);
        }

        .compare-card header strong {
          display: block;
          font-size: 13px;
          font-weight: 700;
          overflow-wrap: anywhere;
        }

        .compare-card header small {
          color: var(--muted-2);
          font-size: 11px;
        }

        .compare-body {
          padding: 18px;
          overflow-wrap: anywhere;
          white-space: pre-wrap;
          min-height: 84px;
        }

        /* ------------------------- glyphs -------------------------- */
        .glyph-layout {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 250px;
          gap: 18px;
          align-items: start;
        }

        .glyph-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(54px, 1fr));
          gap: 7px;
          max-height: 520px;
          overflow-y: auto;
          padding: 2px;
        }

        .glyph-cell {
          aspect-ratio: 1 / 1;
          display: grid;
          place-items: center;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--softer);
          font-size: 22px;
          color: var(--ink);
          cursor: pointer;
          padding: 0;
          transition: border-color 0.15s ease, background 0.15s ease;
        }

        .glyph-cell:hover {
          border-color: var(--hover-line);
          background: var(--brand-soft);
        }

        .glyph-cell.sel {
          border-color: var(--brand);
          background: var(--brand-soft);
          box-shadow: 0 0 0 3px var(--brand-ring);
        }

        .glyph-detail {
          position: sticky;
          top: 16px;
          padding: 16px;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: var(--softer);
        }

        .glyph-big {
          display: grid;
          place-items: center;
          height: 170px;
          margin-bottom: 14px;
          border-radius: 12px;
          background: var(--card);
          border: 1px solid var(--line);
          font-size: 110px;
          line-height: 1;
          color: var(--ink);
          overflow: hidden;
        }

        .glyph-meta {
          margin: 0 0 14px;
          font-size: 12px;
        }

        .glyph-meta div {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          padding: 5px 0;
          border-bottom: 1px dashed var(--line);
        }

        .glyph-meta dt {
          color: var(--muted-2);
        }

        .glyph-meta dd {
          margin: 0;
          font-weight: 650;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          text-align: right;
          overflow-wrap: anywhere;
        }

        .more-row {
          margin-top: 12px;
          text-align: center;
        }

        .glyph-note {
          margin: 14px 0 0;
          color: var(--muted-2);
          font-size: 12px;
          line-height: 1.6;
        }

        .glyph-note code {
          background: var(--soft);
          border-radius: 5px;
          padding: 1px 5px;
          font-size: 11.5px;
          color: var(--brand-dark);
        }

        /* ------------------------- details -------------------------- */
        .info-panel {
          display: flex;
          flex-direction: column;
          gap: 16px;
        }

        .info-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
          gap: 16px;
        }

        .info-card {
          padding: 18px;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: var(--softer);
          min-width: 0;
        }

        .kv {
          margin: 0;
        }

        .kv > div {
          display: grid;
          grid-template-columns: 120px minmax(0, 1fr);
          gap: 12px;
          padding: 7px 0;
          border-bottom: 1px dashed var(--line);
          font-size: 12.5px;
        }

        .kv > div:last-child {
          border-bottom: 0;
        }

        .kv dt {
          color: var(--muted-2);
        }

        .kv dd {
          margin: 0;
          font-weight: 600;
          overflow-wrap: anywhere;
        }

        .kv a {
          color: var(--brand-dark);
        }

        .axis-table {
          display: flex;
          flex-direction: column;
          gap: 6px;
          margin-bottom: 12px;
        }

        .axis-row {
          display: grid;
          grid-template-columns: 56px 1fr auto;
          gap: 10px;
          align-items: center;
          font-size: 12.5px;
        }

        .axis-row code {
          padding: 2px 6px;
          border-radius: 6px;
          background: var(--brand-soft);
          color: var(--brand-dark);
          font-weight: 800;
          text-align: center;
        }

        .axis-row em {
          color: var(--muted-2);
          font-style: normal;
        }

        .instance-list {
          display: flex;
          flex-wrap: wrap;
          gap: 7px;
        }

        .tag-chip {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 10px;
          border: 1px solid var(--line);
          border-radius: 8px;
          background: var(--card);
          color: var(--muted);
          font-size: 11.5px;
        }

        .tag-chip code {
          font-weight: 800;
          color: var(--ink);
        }

        .tag-chip.missing {
          border-color: rgba(217, 45, 32, 0.4);
          background: rgba(217, 45, 32, 0.08);
          color: #d92d20;
        }

        .coverage {
          display: flex;
          flex-direction: column;
          gap: 8px;
          max-height: 340px;
          overflow-y: auto;
        }

        .cov-row {
          display: grid;
          grid-template-columns: 170px minmax(0, 1fr) 100px;
          gap: 12px;
          align-items: center;
          font-size: 12px;
        }

        .cov-name {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .cov-bar {
          height: 8px;
          border-radius: 99px;
          background: var(--soft);
          overflow: hidden;
        }

        .cov-bar i {
          display: block;
          height: 100%;
          border-radius: 99px;
          background: linear-gradient(90deg, var(--brand), var(--brand-dark));
        }

        .cov-num {
          color: var(--muted-2);
          text-align: right;
          font-size: 11px;
        }

        .checker {
          width: 100%;
          min-height: 92px;
          padding: 12px;
          margin-bottom: 8px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--card);
          color: var(--ink);
          font-size: 14px;
          resize: vertical;
          outline: none;
        }

        .checker:focus {
          border-color: var(--brand);
          box-shadow: 0 0 0 3px var(--brand-ring);
        }

        .ok-note {
          margin: 6px 0 0;
          color: #15803d;
          font-size: 12.5px;
          font-weight: 650;
        }

        .warn-note {
          margin: 6px 0 10px;
          color: #d92d20;
          font-size: 12.5px;
          font-weight: 650;
        }

        /* ------------------------- css panel ----------------------- */
        .css-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
          margin-bottom: 14px;
        }

        .css-title {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .css-head h4 {
          margin: 0;
          font-size: 14px;
          font-weight: 750;
        }

        .code-block {
          margin: 0;
          padding: 18px;
          border-radius: 12px;
          background: var(--code-bg);
          color: var(--code-ink);
          font-size: 12.5px;
          line-height: 1.75;
          overflow-x: auto;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        }

        /* ------------------------- shortcuts ------------------------ */
        .shortcuts {
          display: flex;
          flex-wrap: wrap;
          gap: 8px 18px;
          margin-top: 22px;
          padding-top: 14px;
          border-top: 1px solid var(--line);
          color: var(--muted-2);
          font-size: 11.5px;
        }

        .shortcuts kbd {
          padding: 1px 6px;
          border: 1px solid var(--line);
          border-bottom-width: 2px;
          border-radius: 5px;
          background: var(--softer);
          color: var(--muted);
          font-family: inherit;
          font-size: 10.5px;
        }

        /* ------------------------- empty state --------------------- */
        .empty-state {
          padding: 44px 24px;
          text-align: center;
        }

        .empty-state .empty-icon {
          margin-bottom: 16px;
        }

        /* ------------------------- toasts -------------------------- */
        .toast-stack {
          position: fixed;
          right: 20px;
          bottom: 20px;
          z-index: 110;
          display: flex;
          flex-direction: column;
          gap: 9px;
          max-width: min(360px, calc(100vw - 40px));
        }

        .toast {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          padding: 12px 15px;
          border-radius: 12px;
          background: #16151a;
          color: #f4f4f5;
          font-size: 12.8px;
          line-height: 1.5;
          cursor: pointer;
          box-shadow: 0 18px 40px -18px rgba(0, 0, 0, 0.7);
          animation: toast-in 0.24s ease-out;
        }

        .toast-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          margin-top: 5px;
          flex-shrink: 0;
          background: #a1a1aa;
        }

        .toast.success .toast-dot {
          background: #22c55e;
        }

        .toast.error .toast-dot {
          background: #ff5a1f;
        }

        .toast.info .toast-dot {
          background: #60a5fa;
        }

        @keyframes toast-in {
          from {
            opacity: 0;
            transform: translateY(10px) scale(0.98);
          }
          to {
            opacity: 1;
            transform: translateY(0) scale(1);
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .toast,
          .spinner {
            animation-duration: 0.01ms;
          }
          .primary-button,
          .swatch,
          .check input,
          .check input::after,
          .drop-zone {
            transition: none;
          }
        }

        /* ------------------------- responsive ---------------------- */
        @media (max-width: 1000px) {
          .workspace {
            grid-template-columns: 1fr;
          }

          .font-library {
            position: static;
          }

          .font-list {
            max-height: 320px;
          }

          .glyph-layout {
            grid-template-columns: 1fr;
          }

          .glyph-detail {
            position: static;
            order: -1;
          }
        }

        @media (max-width: 640px) {
          .panel,
          .upload-card {
            padding: 18px;
          }

          .card-head,
          .panel-head {
            flex-direction: column;
            align-items: stretch;
          }

          .head-badges {
            align-self: flex-start;
          }

          .controls {
            grid-template-columns: 1fr;
          }

          .preview-box {
            padding: 14px;
          }

          .drop-zone {
            padding: 26px 14px;
          }

          .upload-card.compact .drop-zone {
            flex-direction: column;
            text-align: center;
          }

          .article-cols {
            column-count: 1;
          }

          .kv > div {
            grid-template-columns: 1fr;
            gap: 2px;
          }

          .cov-row {
            grid-template-columns: 110px minmax(0, 1fr) 80px;
          }

          .spec-wrap {
            padding: 16px;
          }
        }
      `}</style>
    </div>
  );
}