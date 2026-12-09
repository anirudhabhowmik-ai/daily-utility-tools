"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
/* -------------------------------------------------------------------------- */

type GradientType = "linear" | "radial" | "conic";
type RadialShape = "circle" | "ellipse";
type RadialSize =
  | "closest-side"
  | "closest-corner"
  | "farthest-side"
  | "farthest-corner";
type ColorSpace = "srgb" | "oklab";
type OutputTab = "css" | "tailwind" | "scss" | "react" | "svg";
type ImageFormat = "png" | "jpeg" | "webp";
type Backdrop = "checker" | "light" | "dark";
type PresetCategory = "Warm" | "Cool" | "Dark" | "Pastel" | "Special";

type ColorStop = {
  id: number;
  color: string; // always #rrggbb
  alpha: number; // 0 - 100
  position: number; // 0 - 100
};

type GradientState = {
  type: GradientType;
  angle: number;
  repeating: boolean;
  shape: RadialShape;
  size: RadialSize;
  posX: number;
  posY: number;
  space: ColorSpace;
  stops: ColorStop[];
};

type HistoryState = {
  past: GradientState[];
  present: GradientState;
  future: GradientState[];
};

type SavedItem = { id: number; state: GradientState };

type Preset = {
  name: string;
  category: PresetCategory;
  type: GradientType;
  angle?: number;
  repeating?: boolean;
  shape?: RadialShape;
  size?: RadialSize;
  posX?: number;
  posY?: number;
  space?: ColorSpace;
  stops: Array<[string, number, number?]>; // [hex, position, alpha?]
};

/* -------------------------------------------------------------------------- */
/*  Constants                                                                 */
/* -------------------------------------------------------------------------- */

const MAX_STOPS = 12;
const MIN_STOPS = 2;
const MAX_SIDE = 8000;
const MAX_PIXELS = 25_000_000;
const STORAGE_KEY = "toolsab-css-gradient-saved-v1";
const PREVIEW_HEIGHT = 380;

const TYPES = ["linear", "radial", "conic"] as const;
const SHAPES = ["circle", "ellipse"] as const;
const SIZES = [
  "closest-side",
  "closest-corner",
  "farthest-side",
  "farthest-corner",
] as const;
const SPACES = ["srgb", "oklab"] as const;

const ASPECTS: Array<{ key: string; label: string; ratio: number }> = [
  { key: "16:9", label: "16:9", ratio: 16 / 9 },
  { key: "4:3", label: "4:3", ratio: 4 / 3 },
  { key: "1:1", label: "1:1", ratio: 1 },
  { key: "9:16", label: "9:16", ratio: 9 / 16 },
];

const EXPORT_SIZES: Array<{ key: string; label: string; w: number; h: number }> = [
  { key: "1280x720", label: "HD 1280 × 720", w: 1280, h: 720 },
  { key: "1920x1080", label: "Full HD 1920 × 1080", w: 1920, h: 1080 },
  { key: "2560x1440", label: "QHD 2560 × 1440", w: 2560, h: 1440 },
  { key: "3840x2160", label: "4K 3840 × 2160", w: 3840, h: 2160 },
  { key: "1080x1080", label: "Square 1080 × 1080", w: 1080, h: 1080 },
  { key: "1080x1920", label: "Story 1080 × 1920", w: 1080, h: 1920 },
  { key: "1200x630", label: "Social card 1200 × 630", w: 1200, h: 630 },
];

const MIME: Record<ImageFormat, string> = {
  png: "image/png",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

const PRESETS: Preset[] = [
  {
    name: "ToolsAB signature",
    category: "Warm",
    type: "linear",
    angle: 135,
    stops: [
      ["#ffb38a", 0],
      ["#ff5a1f", 55],
      ["#e64a14", 100],
    ],
  },
  {
    name: "Sunset",
    category: "Warm",
    type: "linear",
    angle: 120,
    stops: [
      ["#ff512f", 0],
      ["#dd2476", 100],
    ],
  },
  {
    name: "Peach",
    category: "Warm",
    type: "radial",
    stops: [
      ["#ed6ea0", 0],
      ["#ec8c69", 100],
    ],
  },
  {
    name: "Mango",
    category: "Warm",
    type: "linear",
    angle: 90,
    stops: [
      ["#ffe259", 0],
      ["#ffa751", 100],
    ],
  },
  {
    name: "Fire",
    category: "Warm",
    type: "linear",
    angle: 160,
    stops: [
      ["#f12711", 0],
      ["#f5af19", 100],
    ],
  },
  {
    name: "Ocean blue",
    category: "Cool",
    type: "linear",
    angle: 135,
    stops: [
      ["#2193b0", 0],
      ["#6dd5ed", 100],
    ],
  },
  {
    name: "Purple dream",
    category: "Cool",
    type: "linear",
    angle: 135,
    stops: [
      ["#667eea", 0],
      ["#764ba2", 100],
    ],
  },
  {
    name: "Fresh green",
    category: "Cool",
    type: "linear",
    angle: 120,
    stops: [
      ["#56ab2f", 0],
      ["#a8e063", 100],
    ],
  },
  {
    name: "Deep sea",
    category: "Cool",
    type: "linear",
    angle: 150,
    space: "oklab",
    stops: [
      ["#43cea2", 0],
      ["#185a9d", 100],
    ],
  },
  {
    name: "Indigo glow",
    category: "Cool",
    type: "radial",
    posX: 30,
    posY: 25,
    stops: [
      ["#818cf8", 0],
      ["#312e81", 100],
    ],
  },
  {
    name: "Night sky",
    category: "Dark",
    type: "linear",
    angle: 160,
    stops: [
      ["#0f2027", 0],
      ["#203a43", 50],
      ["#2c5364", 100],
    ],
  },
  {
    name: "Neon night",
    category: "Dark",
    type: "linear",
    angle: 135,
    stops: [
      ["#0f0c29", 0],
      ["#302b63", 50],
      ["#24243e", 100],
    ],
  },
  {
    name: "Midnight",
    category: "Dark",
    type: "conic",
    angle: 135,
    stops: [
      ["#232526", 0],
      ["#414345", 50],
      ["#232526", 100],
    ],
  },
  {
    name: "Carbon",
    category: "Dark",
    type: "linear",
    angle: 180,
    stops: [
      ["#434343", 0],
      ["#000000", 100],
    ],
  },
  {
    name: "Cotton candy",
    category: "Pastel",
    type: "linear",
    angle: 135,
    stops: [
      ["#ffdde1", 0],
      ["#ee9ca7", 100],
    ],
  },
  {
    name: "Lavender mist",
    category: "Pastel",
    type: "linear",
    angle: 120,
    stops: [
      ["#e0c3fc", 0],
      ["#8ec5fc", 100],
    ],
  },
  {
    name: "Mint cream",
    category: "Pastel",
    type: "linear",
    angle: 120,
    stops: [
      ["#d4fc79", 0],
      ["#96e6a1", 100],
    ],
  },
  {
    name: "Soft peach",
    category: "Pastel",
    type: "linear",
    angle: 160,
    stops: [
      ["#ffecd2", 0],
      ["#fcb69f", 100],
    ],
  },
  {
    name: "Color wheel",
    category: "Special",
    type: "conic",
    angle: 0,
    stops: [
      ["#ff5a1f", 0],
      ["#ffd000", 20],
      ["#3ddc97", 40],
      ["#3d9bff", 60],
      ["#b04dff", 80],
      ["#ff5a1f", 100],
    ],
  },
  {
    name: "Candy stripes",
    category: "Special",
    type: "linear",
    angle: 45,
    repeating: true,
    stops: [
      ["#ff5a1f", 0],
      ["#ff5a1f", 5],
      ["#ffffff", 5],
      ["#ffffff", 10],
    ],
  },
  {
    name: "Sunburst",
    category: "Special",
    type: "conic",
    angle: 0,
    repeating: true,
    stops: [
      ["#ff5a1f", 0],
      ["#ffb38a", 4],
      ["#ff5a1f", 8],
    ],
  },
  {
    name: "Hard split",
    category: "Special",
    type: "linear",
    angle: 90,
    stops: [
      ["#ff5a1f", 0],
      ["#ff5a1f", 50],
      ["#1f2937", 50],
      ["#1f2937", 100],
    ],
  },
  {
    name: "Spotlight",
    category: "Special",
    type: "radial",
    shape: "circle",
    size: "closest-side",
    stops: [
      ["#ff5a1f", 0, 90],
      ["#ff5a1f", 100, 0],
    ],
  },
];

const PRESET_CATEGORIES: Array<PresetCategory | "All"> = [
  "All",
  "Warm",
  "Cool",
  "Dark",
  "Pastel",
  "Special",
];

const ICONS = {
  undo: "M1 4v6h6M3.51 15a9 9 0 1 0 2.13-9.36L1 10",
  redo: "M23 4v6h-6M20.49 15a9 9 0 1 1-2.12-9.36L23 10",
  shuffle: "M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5",
  upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  link: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71",
  save: "M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z",
  reset: "M23 4v6h-6M1 20v-6h6M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15",
  copy: "M9 9h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1",
  plus: "M12 5v14M5 12h14",
  trash: "M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6",
  check: "M20 6 9 17l-5-5",
  reverse: "M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3",
  distribute: "M3 4v16M21 4v16M12 8v8",
  sort: "M3 6h18M6 12h12M10 18h4",
  pipette:
    "M2 22l1-1h3l9-9M3 21v-3l9-9M15 6l3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4z",
  image:
    "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 15l-5-5L5 21",
  x: "M18 6 6 18M6 6l12 12",
} as const;

type IconName = keyof typeof ICONS;

/* -------------------------------------------------------------------------- */
/*  Small helpers                                                             */
/* -------------------------------------------------------------------------- */

let idCounter = 1000;
const nextId = () => ++idCounter;

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

const round = (v: number, digits = 2) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

const mod = (v: number, m: number) => ((v % m) + m) % m;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function oneOf<T extends string>(v: unknown, list: readonly T[], fallback: T): T {
  return typeof v === "string" && (list as readonly string[]).includes(v)
    ? (v as T)
    : fallback;
}

function num(v: unknown, fallback: number, min: number, max: number) {
  return typeof v === "number" && Number.isFinite(v) ? clamp(v, min, max) : fallback;
}

function normalizeHex(input: string): string | null {
  let v = input.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(v)) {
    v = v
      .split("")
      .map((c) => c + c)
      .join("");
  }
  if (!/^[0-9a-fA-F]{6}$/.test(v)) return null;
  return `#${v.toLowerCase()}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = normalizeHex(hex) ?? "#000000";
  return [
    parseInt(h.slice(1, 3), 16),
    parseInt(h.slice(3, 5), 16),
    parseInt(h.slice(5, 7), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number) {
  return (
    "#" +
    [r, g, b]
      .map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0"))
      .join("")
  );
}

function hslToHex(h: number, s: number, l: number) {
  const hh = mod(h, 360);
  const ss = s / 100;
  const ll = l / 100;
  const k = (n: number) => (n + hh / 30) % 12;
  const a = ss * Math.min(ll, 1 - ll);
  const f = (n: number) =>
    ll - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbToHex(f(0) * 255, f(8) * 255, f(4) * 255);
}

const sortStops = (stops: ColorStop[]) =>
  [...stops].sort((a, b) => a.position - b.position);

function stopColorCSS(stop: ColorStop) {
  if (stop.alpha >= 100) return stop.color;
  const [r, g, b] = hexToRgb(stop.color);
  return `rgba(${r}, ${g}, ${b}, ${round(stop.alpha / 100, 2)})`;
}

/* -------------------------------------------------------------------------- */
/*  State factories                                                           */
/* -------------------------------------------------------------------------- */

function createDefaultState(): GradientState {
  return {
    type: "linear",
    angle: 135,
    repeating: false,
    shape: "circle",
    size: "farthest-corner",
    posX: 50,
    posY: 50,
    space: "srgb",
    stops: [
      { id: 1, color: "#6366f1", alpha: 100, position: 0 },
      { id: 2, color: "#ec4899", alpha: 100, position: 50 },
      { id: 3, color: "#f97316", alpha: 100, position: 100 },
    ],
  };
}

function presetToState(p: Preset): GradientState {
  return {
    type: p.type,
    angle: p.angle ?? 135,
    repeating: p.repeating ?? false,
    shape: p.shape ?? "circle",
    size: p.size ?? "farthest-corner",
    posX: p.posX ?? 50,
    posY: p.posY ?? 50,
    space: p.space ?? "srgb",
    stops: p.stops.map(([color, position, alpha]) => ({
      id: nextId(),
      color,
      position,
      alpha: alpha ?? 100,
    })),
  };
}

function randomState(prev: GradientState): GradientState {
  const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
  const rnd = (min: number, max: number) => min + Math.random() * (max - min);

  const type = pick<GradientType>(["linear", "linear", "linear", "radial", "conic"]);
  const base = rnd(0, 360);
  const scheme = pick<number[]>([
    [0, 40],
    [0, 30, 60],
    [0, 180],
    [0, 120, 240],
    [0, 150, 210],
    [0, 25, 50, 75],
  ]);

  const colors = scheme.map((offset) =>
    hslToHex(base + offset + rnd(-8, 8), rnd(65, 95), rnd(48, 66))
  );
  if (type === "conic") colors.push(colors[0]); // seamless wheel

  return {
    ...prev,
    type,
    angle: Math.round(Math.random() * 24) * 15,
    repeating: false,
    shape: pick<RadialShape>(["circle", "ellipse"]),
    size: "farthest-corner",
    posX: 50,
    posY: 50,
    stops: colors.map((color, i) => ({
      id: nextId(),
      color,
      alpha: 100,
      position: round((i * 100) / (colors.length - 1), 2),
    })),
  };
}

function sanitizeState(raw: unknown): GradientState | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const rawStops = Array.isArray(o.stops) ? (o.stops as unknown[]) : [];
  const stops: ColorStop[] = [];

  for (const item of rawStops.slice(0, MAX_STOPS)) {
    if (!item || typeof item !== "object") continue;
    const s = item as Record<string, unknown>;
    const color = typeof s.color === "string" ? normalizeHex(s.color) : null;
    if (!color) continue;
    stops.push({
      id: nextId(),
      color,
      alpha: round(num(s.alpha, 100, 0, 100), 0),
      position: round(num(s.position, 0, 0, 100), 2),
    });
  }
  if (stops.length < MIN_STOPS) return null;

  return {
    type: oneOf(o.type, TYPES, "linear"),
    angle: num(o.angle, 135, 0, 360),
    repeating: o.repeating === true,
    shape: oneOf(o.shape, SHAPES, "circle"),
    size: oneOf(o.size, SIZES, "farthest-corner"),
    posX: num(o.posX, 50, 0, 100),
    posY: num(o.posY, 50, 0, 100),
    space: oneOf(o.space, SPACES, "srgb"),
    stops,
  };
}

/* -------------------------------------------------------------------------- */
/*  CSS / code generation                                                     */
/* -------------------------------------------------------------------------- */

function buildGradient(s: GradientState, space: ColorSpace = s.space): string {
  const stops = sortStops(s.stops)
    .map((st) => `${stopColorCSS(st)} ${round(st.position, 2)}%`)
    .join(", ");
  const interp = space === "oklab" ? "in oklab " : "";
  const prefix = s.repeating ? "repeating-" : "";
  const at = `${round(s.posX, 1)}% ${round(s.posY, 1)}%`;

  if (s.type === "radial") {
    return `${prefix}radial-gradient(${interp}${s.shape} ${s.size} at ${at}, ${stops})`;
  }
  if (s.type === "conic") {
    return `${prefix}conic-gradient(${interp}from ${round(s.angle, 1)}deg at ${at}, ${stops})`;
  }
  return `${prefix}linear-gradient(${interp}${round(s.angle, 1)}deg, ${stops})`;
}

function buildCSS(s: GradientState, fallback: boolean): string {
  const lines: string[] = [];
  if (fallback) lines.push(`background: ${sortStops(s.stops)[0].color};`);
  if (s.space === "oklab") lines.push(`background: ${buildGradient(s, "srgb")};`);
  lines.push(`background: ${buildGradient(s)};`);
  return lines.join("\n");
}

/** Radii (in px) of the ending shape of a CSS radial gradient. */
function radialRadii(
  shape: RadialShape,
  size: RadialSize,
  cx: number,
  cy: number,
  w: number,
  h: number
): [number, number] {
  const sx = Math.min(cx, w - cx);
  const sy = Math.min(cy, h - cy);
  const fx = Math.max(cx, w - cx);
  const fy = Math.max(cy, h - cy);
  let rx: number;
  let ry: number;

  if (shape === "circle") {
    let r: number;
    switch (size) {
      case "closest-side":
        r = Math.min(sx, sy);
        break;
      case "farthest-side":
        r = Math.max(fx, fy);
        break;
      case "closest-corner":
        r = Math.hypot(sx, sy);
        break;
      default:
        r = Math.hypot(fx, fy);
    }
    rx = r;
    ry = r;
  } else {
    switch (size) {
      case "closest-side":
        rx = sx;
        ry = sy;
        break;
      case "farthest-side":
        rx = fx;
        ry = fy;
        break;
      case "closest-corner":
        rx = sx * Math.SQRT2;
        ry = sy * Math.SQRT2;
        break;
      default:
        rx = fx * Math.SQRT2;
        ry = fy * Math.SQRT2;
    }
  }
  return [Math.max(rx, 1e-3), Math.max(ry, 1e-3)];
}

function buildSVG(s: GradientState, w: number, h: number): string | null {
  if (s.type === "conic") return null;

  const sorted = sortStops(s.stops);
  const p0 = sorted[0].position / 100;
  const pN = sorted[sorted.length - 1].position / 100;
  const rep = s.repeating;
  if (rep && pN - p0 <= 1e-6) return null;
  if (rep && s.type === "radial" && p0 > 1e-6) return null;

  const span = rep ? pN - p0 : 1;
  const origin = rep && s.type === "linear" ? p0 : 0;

  const stopsXml = sorted
    .map((st) => {
      const off = clamp((st.position / 100 - origin) / span, 0, 1);
      const opacity =
        st.alpha < 100 ? ` stop-opacity="${round(st.alpha / 100, 2)}"` : "";
      return `      <stop offset="${round(off, 4)}" stop-color="${st.color}"${opacity}/>`;
    })
    .join("\n");

  const spread = rep ? ' spreadMethod="repeat"' : "";
  let gradient: string;

  if (s.type === "linear") {
    const rad = (s.angle * Math.PI) / 180;
    const dx = Math.sin(rad);
    const dy = -Math.cos(rad);
    const len = Math.abs(w * dx) + Math.abs(h * dy) || 1;
    const cx = w / 2;
    const cy = h / 2;
    const t0 = rep ? p0 : 0;
    const t1 = rep ? pN : 1;
    const x1 = cx + dx * len * (t0 - 0.5);
    const y1 = cy + dy * len * (t0 - 0.5);
    const x2 = cx + dx * len * (t1 - 0.5);
    const y2 = cy + dy * len * (t1 - 0.5);
    gradient = `    <linearGradient id="gradient" gradientUnits="userSpaceOnUse" x1="${round(x1, 2)}" y1="${round(y1, 2)}" x2="${round(x2, 2)}" y2="${round(y2, 2)}"${spread}>\n${stopsXml}\n    </linearGradient>`;
  } else {
    const cx = (s.posX / 100) * w;
    const cy = (s.posY / 100) * h;
    const [rx, ry] = radialRadii(s.shape, s.size, cx, cy, w, h);
    const scale = rep ? pN : 1;
    gradient = `    <radialGradient id="gradient" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1" gradientTransform="translate(${round(cx, 2)} ${round(cy, 2)}) scale(${round(rx * scale, 2)} ${round(ry * scale, 2)})"${spread}>\n${stopsXml}\n    </radialGradient>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">\n  <defs>\n${gradient}\n  </defs>\n  <rect width="${w}" height="${h}" fill="url(#gradient)"/>\n</svg>`;
}

/* -------------------------------------------------------------------------- */
/*  Exact pixel renderer (matches CSS gradients, used for image export)       */
/* -------------------------------------------------------------------------- */

type PreStop = { p: number; a: number; c0: number; c1: number; c2: number };

function srgbToLinear(v: number) {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function linearToSrgb(v: number) {
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

function srgbToOklab(r: number, g: number, b: number): [number, number, number] {
  const lr = srgbToLinear(r / 255);
  const lg = srgbToLinear(g / 255);
  const lb = srgbToLinear(b / 255);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToSrgb(L: number, A: number, B: number, out: Float64Array) {
  const l = Math.pow(L + 0.3963377774 * A + 0.2158037573 * B, 3);
  const m = Math.pow(L - 0.1055613458 * A - 0.0638541728 * B, 3);
  const s = Math.pow(L - 0.0894841775 * A - 1.291485548 * B, 3);
  const r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const b = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  out[0] = clamp(linearToSrgb(clamp(r, 0, 1)), 0, 1) * 255;
  out[1] = clamp(linearToSrgb(clamp(g, 0, 1)), 0, 1) * 255;
  out[2] = clamp(linearToSrgb(clamp(b, 0, 1)), 0, 1) * 255;
}

function buildPre(stops: ColorStop[], space: ColorSpace): PreStop[] {
  return sortStops(stops).map((st) => {
    const [r, g, b] = hexToRgb(st.color);
    const a = clamp(st.alpha, 0, 100) / 100;
    const p = st.position / 100;
    if (space === "oklab") {
      const [L, A, B] = srgbToOklab(r, g, b);
      return { p, a, c0: L * a, c1: A * a, c2: B * a };
    }
    return { p, a, c0: r * a, c1: g * a, c2: b * a };
  });
}

/** Writes r, g, b (0-255) and alpha (0-1) for gradient position `t` into `out`. */
function sampleAt(
  pre: PreStop[],
  t: number,
  repeating: boolean,
  space: ColorSpace,
  out: Float64Array
) {
  const n = pre.length;
  const first = pre[0].p;
  const last = pre[n - 1].p;
  let tt = t;

  if (repeating) {
    const period = last - first;
    tt = period > 1e-9 ? first + mod(t - first, period) : last;
  }

  let a: number;
  let c0: number;
  let c1: number;
  let c2: number;

  if (tt <= first) {
    const s = pre[0];
    a = s.a;
    c0 = s.c0;
    c1 = s.c1;
    c2 = s.c2;
  } else if (tt >= last) {
    const s = pre[n - 1];
    a = s.a;
    c0 = s.c0;
    c1 = s.c1;
    c2 = s.c2;
  } else {
    let i = 1;
    while (i < n - 1 && tt >= pre[i].p) i++;
    const s0 = pre[i - 1];
    const s1 = pre[i];
    const f = (tt - s0.p) / (s1.p - s0.p);
    a = lerp(s0.a, s1.a, f);
    c0 = lerp(s0.c0, s1.c0, f);
    c1 = lerp(s0.c1, s1.c1, f);
    c2 = lerp(s0.c2, s1.c2, f);
  }

  if (a <= 0.0001) {
    out[0] = 0;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    return;
  }

  const u0 = c0 / a;
  const u1 = c1 / a;
  const u2 = c2 / a;

  if (space === "oklab") {
    oklabToSrgb(u0, u1, u2, out);
  } else {
    out[0] = u0;
    out[1] = u1;
    out[2] = u2;
  }
  out[3] = a;
}

function renderGradientData(
  s: GradientState,
  w: number,
  h: number,
  ctx: CanvasRenderingContext2D
): ImageData {
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const pre = buildPre(s.stops, s.space);
  const out = new Float64Array(4);
  const rep = s.repeating;
  const space = s.space;
  let i = 0;

  const put = (t: number) => {
    sampleAt(pre, t, rep, space, out);
    d[i] = out[0];
    d[i + 1] = out[1];
    d[i + 2] = out[2];
    d[i + 3] = out[3] * 255;
    i += 4;
  };

  if (s.type === "linear") {
    const rad = (s.angle * Math.PI) / 180;
    const dx = Math.sin(rad);
    const dy = -Math.cos(rad);
    const len = Math.abs(w * dx) + Math.abs(h * dy) || 1;
    const hw = w / 2;
    const hh = h / 2;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        put(((x + 0.5 - hw) * dx + (y + 0.5 - hh) * dy) / len + 0.5);
      }
    }
  } else if (s.type === "radial") {
    const cx = (s.posX / 100) * w;
    const cy = (s.posY / 100) * h;
    const [rx, ry] = radialRadii(s.shape, s.size, cx, cy, w, h);
    for (let y = 0; y < h; y++) {
      const ny = (y + 0.5 - cy) / ry;
      for (let x = 0; x < w; x++) {
        const nx = (x + 0.5 - cx) / rx;
        put(Math.sqrt(nx * nx + ny * ny));
      }
    }
  } else {
    const cx = (s.posX / 100) * w;
    const cy = (s.posY / 100) * h;
    for (let y = 0; y < h; y++) {
      const dy = y + 0.5 - cy;
      for (let x = 0; x < w; x++) {
        const dx = x + 0.5 - cx;
        const deg = (Math.atan2(dx, -dy) * 180) / Math.PI - s.angle;
        put(mod(deg, 360) / 360);
      }
    }
  }
  return img;
}

/* -------------------------------------------------------------------------- */
/*  Share links, import parsing, clipboard, download                          */
/* -------------------------------------------------------------------------- */

function encodeState(s: GradientState): string {
  const payload = {
    type: s.type,
    angle: s.angle,
    repeating: s.repeating,
    shape: s.shape,
    size: s.size,
    posX: s.posX,
    posY: s.posY,
    space: s.space,
    stops: s.stops.map(({ color, alpha, position }) => ({ color, alpha, position })),
  };
  return btoa(JSON.stringify(payload))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function decodeState(encoded: string): GradientState | null {
  try {
    let b64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    return sanitizeState(JSON.parse(atob(b64)));
  } catch {
    return null;
  }
}

function parseCssColor(token: string): { hex: string; alpha: number } | null {
  const t = token.trim().toLowerCase();
  const hex = t.match(/^#([0-9a-f]{3,8})$/);
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) {
      h = h
        .split("")
        .map((c) => c + c)
        .join("");
    }
    if (h.length === 6) return { hex: `#${h}`, alpha: 100 };
    if (h.length === 8) {
      return {
        hex: `#${h.slice(0, 6)}`,
        alpha: round((parseInt(h.slice(6, 8), 16) / 255) * 100, 0),
      };
    }
    return null;
  }
  if (t === "transparent") return { hex: "#000000", alpha: 0 };
  if (typeof document === "undefined") return null;

  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  // Detect invalid colors: an invalid value leaves the previous fillStyle.
  ctx.fillStyle = "#010203";
  ctx.fillStyle = t;
  const first = ctx.fillStyle;
  ctx.fillStyle = "#040506";
  ctx.fillStyle = t;
  if (first !== ctx.fillStyle) return null;

  ctx.clearRect(0, 0, 1, 1);
  ctx.fillRect(0, 0, 1, 1);
  const data = ctx.getImageData(0, 0, 1, 1).data;
  return { hex: rgbToHex(data[0], data[1], data[2]), alpha: round((data[3] / 255) * 100, 0) };
}

function splitTopLevel(str: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    if (ch === "," && depth === 0) {
      parts.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function angleToDeg(value: number, unit: string) {
  switch (unit) {
    case "turn":
      return value * 360;
    case "rad":
      return (value * 180) / Math.PI;
    case "grad":
      return value * 0.9;
    default:
      return value;
  }
}

function parsePosition(text: string): [number, number] {
  const kw: Record<string, number> = { left: 0, right: 100, top: 0, bottom: 100, center: 50 };
  const valueOf = (tok: string) =>
    tok.endsWith("%") ? clamp(parseFloat(tok) || 0, 0, 100) : kw[tok] ?? 50;
  const tokens = text.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [50, 50];
  if (tokens.length === 1) {
    return tokens[0] === "top" || tokens[0] === "bottom"
      ? [50, valueOf(tokens[0])]
      : [valueOf(tokens[0]), 50];
  }
  let a = tokens[0];
  let b = tokens[1];
  if (a === "top" || a === "bottom" || b === "left" || b === "right") {
    const tmp = a;
    a = b;
    b = tmp;
  }
  return [valueOf(a), valueOf(b)];
}

const DIRECTION_ANGLES: Record<string, number> = {
  top: 0,
  right: 90,
  bottom: 180,
  left: 270,
  "right top": 45,
  "bottom right": 135,
  "bottom left": 225,
  "left top": 315,
};

function parseGradientCSS(input: string): GradientState | null {
  const m = input.match(/(repeating-)?(linear|radial|conic)-gradient\s*\(/i);
  if (!m || m.index === undefined) return null;

  const start = m.index + m[0].length;
  let depth = 1;
  let end = -1;
  for (let i = start; i < input.length; i++) {
    if (input[i] === "(") depth++;
    else if (input[i] === ")") {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) return null;

  const type = m[2].toLowerCase() as GradientType;
  const parts = splitTopLevel(input.slice(start, end));
  const state: GradientState = {
    ...createDefaultState(),
    type,
    repeating: Boolean(m[1]),
    shape: type === "radial" ? "ellipse" : "circle", // CSS default for radial is ellipse
    angle: type === "linear" ? 180 : 0, // CSS defaults
  };

  let stopParts = parts;
  const firstPart = (parts[0] ?? "").toLowerCase();
  const isConfig = /^(-?\.?\d|to\s|in\s|from\s|at\s|circle|ellipse|closest-|farthest-)/.test(
    firstPart
  );

  if (isConfig) {
    stopParts = parts.slice(1);
    if (/\bin\s+oklab\b/.test(firstPart)) state.space = "oklab";
    const cfg = firstPart.replace(
      /\bin\s+[a-z0-9-]+(?:\s+(?:longer|shorter|increasing|decreasing)\s+hue)?/g,
      " "
    );
    const at = cfg.match(/\bat\s+(.+)$/);
    if (at) {
      const [x, y] = parsePosition(at[1]);
      state.posX = x;
      state.posY = y;
    }

    if (type === "linear") {
      const ang = cfg.match(/(-?\d*\.?\d+)(deg|turn|rad|grad)/);
      if (ang) {
        state.angle = round(mod(angleToDeg(parseFloat(ang[1]), ang[2]), 360), 1);
      } else {
        const to = cfg.match(/to\s+((?:top|bottom|left|right)(?:\s+(?:top|bottom|left|right))?)/);
        if (to) {
          const key = to[1].trim().split(/\s+/).sort().join(" ");
          if (key in DIRECTION_ANGLES) state.angle = DIRECTION_ANGLES[key];
        }
      }
    } else if (type === "radial") {
      state.shape = /\bcircle\b/.test(cfg) ? "circle" : "ellipse";
      const sz = cfg.match(/(closest-side|closest-corner|farthest-side|farthest-corner)/);
      if (sz) state.size = sz[1] as RadialSize;
    } else {
      const from = cfg.match(/from\s+(-?\d*\.?\d+)(deg|turn|rad|grad)/);
      if (from) {
        state.angle = round(mod(angleToDeg(parseFloat(from[1]), from[2]), 360), 1);
      }
    }
  }

  type RawStop = { color: string; alpha: number; pos: number | null };
  const raw: RawStop[] = [];

  for (const part of stopParts) {
    const tm = part.match(/^(#[0-9a-fA-F]+|[a-zA-Z-]+\([^)]*\)|[a-zA-Z]+)/);
    if (!tm) continue; // color hint such as "50%"
    const col = parseCssColor(tm[1]);
    if (!col) continue;
    const pcts = part.slice(tm[0].length).match(/-?\d*\.?\d+%/g);
    if (pcts && pcts.length) {
      for (const p of pcts) {
        raw.push({ color: col.hex, alpha: col.alpha, pos: clamp(parseFloat(p), 0, 100) });
      }
    } else {
      raw.push({ color: col.hex, alpha: col.alpha, pos: null });
    }
  }

  if (raw.length < MIN_STOPS) return null;
  if (raw.length > MAX_STOPS) raw.length = MAX_STOPS;

  if (raw[0].pos === null) raw[0].pos = 0;
  if (raw[raw.length - 1].pos === null) raw[raw.length - 1].pos = 100;

  let maxSoFar = 0;
  for (const st of raw) {
    if (st.pos !== null) {
      st.pos = Math.max(st.pos, maxSoFar);
      maxSoFar = st.pos;
    }
  }

  for (let i = 0; i < raw.length; i++) {
    if (raw[i].pos !== null) continue;
    let j = i;
    while (raw[j].pos === null) j++;
    const a = raw[i - 1].pos as number;
    const b = raw[j].pos as number;
    const count = j - i + 1;
    for (let k = i; k < j; k++) {
      raw[k].pos = a + ((b - a) * (k - i + 1)) / count;
    }
    i = j;
  }

  state.stops = raw.map((st) => ({
    id: nextId(),
    color: st.color,
    alpha: st.alpha,
    position: round(st.pos as number, 2),
  }));
  return state;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function interpolateStop(sorted: ColorStop[], pos: number): { color: string; alpha: number } {
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  if (pos <= first.position) return { color: first.color, alpha: first.alpha };
  if (pos >= last.position) return { color: last.color, alpha: last.alpha };
  for (let i = 1; i < sorted.length; i++) {
    if (pos <= sorted[i].position) {
      const a = sorted[i - 1];
      const b = sorted[i];
      const span = b.position - a.position || 1;
      const f = (pos - a.position) / span;
      const ca = hexToRgb(a.color);
      const cb = hexToRgb(b.color);
      return {
        color: rgbToHex(lerp(ca[0], cb[0], f), lerp(ca[1], cb[1], f), lerp(ca[2], cb[2], f)),
        alpha: round(lerp(a.alpha, b.alpha, f), 0),
      };
    }
  }
  return { color: last.color, alpha: last.alpha };
}

/* -------------------------------------------------------------------------- */
/*  Preset thumbnails (computed once)                                         */
/* -------------------------------------------------------------------------- */

const PRESET_THUMBS: string[] = PRESETS.map((p) => buildGradient(presetToState(p), "srgb"));

/* -------------------------------------------------------------------------- */
/*  Small UI components                                                       */
/* -------------------------------------------------------------------------- */

function Icon({ name }: { name: IconName }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

function NumField({
  value,
  onChange,
  min,
  max,
  step = 1,
  label,
  prefix,
  suffix,
  className = "",
}: {
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  label: string;
  prefix?: string;
  suffix?: string;
  className?: string;
}) {
  const [draft, setDraft] = useState(String(round(value, 2)));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setDraft(String(round(value, 2)));
  }, [value]);

  return (
    <span
      className={`cg-affix ${prefix ? "has-prefix" : ""} ${suffix ? "has-suffix" : ""} ${className}`}
    >
      {prefix && <span className="cg-affix-l">{prefix}</span>}
      <input
        className="cg-input"
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        aria-label={label}
        value={draft}
        onFocus={() => {
          focused.current = true;
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          const v = e.target.valueAsNumber;
          if (!Number.isNaN(v)) onChange(clamp(v, min, max));
        }}
        onBlur={() => {
          focused.current = false;
          setDraft(String(round(value, 2)));
        }}
      />
      {suffix && <span className="cg-affix-r">{suffix}</span>}
    </span>
  );
}

function HexField({
  value,
  onCommit,
  label,
}: {
  value: string;
  onCommit: (hex: string) => void;
  label: string;
}) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  return (
    <input
      className="cg-input cg-mono"
      type="text"
      aria-label={label}
      value={draft}
      maxLength={7}
      spellCheck={false}
      autoCapitalize="off"
      autoComplete="off"
      onChange={(e) => {
        let v = e.target.value.trim();
        if (v && !v.startsWith("#")) v = `#${v}`;
        setDraft(v);
        if (/^#[0-9a-fA-F]{6}$/.test(v)) onCommit(v.toLowerCase());
      }}
      onBlur={() => {
        const n = normalizeHex(draft);
        if (n) {
          onCommit(n);
          setDraft(n);
        } else {
          setDraft(value);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}

function AngleDial({
  value,
  onChange,
}: {
  value: number;
  onChange: (v: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const fromEvent = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    let deg = mod((Math.atan2(dx, -dy) * 180) / Math.PI, 360);
    deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
    onChange(deg >= 360 ? 0 : deg);
  };

  return (
    <div
      ref={ref}
      className="cg-dial"
      role="slider"
      tabIndex={0}
      aria-label="Angle"
      aria-valuemin={0}
      aria-valuemax={360}
      aria-valuenow={Math.round(value)}
      onPointerDown={(e) => {
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        fromEvent(e);
      }}
      onPointerMove={(e) => {
        if (dragging.current) fromEvent(e);
      }}
      onPointerUp={() => {
        dragging.current = false;
      }}
      onPointerCancel={() => {
        dragging.current = false;
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 15 : 1;
        if (e.key === "ArrowRight" || e.key === "ArrowUp") {
          e.preventDefault();
          onChange(mod(value + step, 361) > 360 ? 360 : Math.min(360, value + step));
        } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
          e.preventDefault();
          onChange(Math.max(0, value - step));
        }
      }}
    >
      <div className="cg-dial-needle" style={{ transform: `rotate(${value}deg)` }}>
        <span className="cg-dial-knob" />
      </div>
    </div>
  );
}

function PositionPad({
  x,
  y,
  onChange,
}: {
  x: number;
  y: number;
  onChange: (x: number, y: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const fromEvent = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    onChange(
      round(clamp(((e.clientX - r.left) / r.width) * 100, 0, 100), 0),
      round(clamp(((e.clientY - r.top) / r.height) * 100, 0, 100), 0)
    );
  };

  return (
    <div
      ref={ref}
      className="cg-pad"
      role="group"
      aria-label="Center position. Drag to move, or use arrow keys."
      tabIndex={0}
      onPointerDown={(e) => {
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        fromEvent(e);
      }}
      onPointerMove={(e) => {
        if (dragging.current) fromEvent(e);
      }}
      onPointerUp={() => {
        dragging.current = false;
      }}
      onPointerCancel={() => {
        dragging.current = false;
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 10 : 1;
        if (e.key === "ArrowLeft") onChange(clamp(x - step, 0, 100), y);
        else if (e.key === "ArrowRight") onChange(clamp(x + step, 0, 100), y);
        else if (e.key === "ArrowUp") onChange(x, clamp(y - step, 0, 100));
        else if (e.key === "ArrowDown") onChange(x, clamp(y + step, 0, 100));
        else return;
        e.preventDefault();
      }}
    >
      <span className="cg-pad-dot" style={{ left: `${x}%`, top: `${y}%` }} />
    </div>
  );
}

function StopBar({
  stops,
  selectedId,
  background,
  onSelect,
  onMove,
  onAdd,
  onRemove,
}: {
  stops: ColorStop[];
  selectedId: number;
  background: string;
  onSelect: (id: number) => void;
  onMove: (id: number, position: number) => void;
  onAdd: (position: number) => void;
  onRemove: (id: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragId = useRef<number | null>(null);

  const positionFromX = (clientX: number, precise: boolean) => {
    const el = trackRef.current;
    if (!el) return 0;
    const r = el.getBoundingClientRect();
    const raw = clamp(((clientX - r.left) / r.width) * 100, 0, 100);
    return precise ? round(raw, 1) : Math.round(raw);
  };

  return (
    <div className="cg-bar">
      <div
        ref={trackRef}
        className="cg-bar-track cg-checker"
        title="Click to add a color stop"
        onClick={(e) => onAdd(positionFromX(e.clientX, false))}
      >
        <div className="cg-bar-fill" style={{ background }} />
        {stops.map((stop) => (
          <button
            key={stop.id}
            type="button"
            role="slider"
            aria-label={`Color stop ${stop.color}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(stop.position)}
            className={`cg-handle ${stop.id === selectedId ? "is-active" : ""}`}
            style={{ left: `${stop.position}%` }}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              dragId.current = stop.id;
              onSelect(stop.id);
            }}
            onPointerMove={(e) => {
              if (dragId.current !== stop.id) return;
              onMove(stop.id, positionFromX(e.clientX, e.shiftKey));
            }}
            onPointerUp={() => {
              dragId.current = null;
            }}
            onPointerCancel={() => {
              dragId.current = null;
            }}
            onKeyDown={(e: ReactKeyboardEvent<HTMLButtonElement>) => {
              const step = e.shiftKey ? 10 : 1;
              if (e.key === "ArrowLeft") {
                e.preventDefault();
                onMove(stop.id, clamp(stop.position - step, 0, 100));
              } else if (e.key === "ArrowRight") {
                e.preventDefault();
                onMove(stop.id, clamp(stop.position + step, 0, 100));
              } else if (e.key === "Home") {
                e.preventDefault();
                onMove(stop.id, 0);
              } else if (e.key === "End") {
                e.preventDefault();
                onMove(stop.id, 100);
              } else if (e.key === "Delete" || e.key === "Backspace") {
                e.preventDefault();
                onRemove(stop.id);
              }
            }}
          >
            <span className="cg-handle-in cg-checker">
              <i style={{ background: stopColorCSS(stop) }} />
            </span>
          </button>
        ))}
      </div>
      <div className="cg-bar-scale" aria-hidden="true">
        <span>0%</span>
        <span>50%</span>
        <span>100%</span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Main component                                                            */
/* -------------------------------------------------------------------------- */

export default function CSSGradientGenerator() {
  const [hist, setHist] = useState<HistoryState>(() => ({
    past: [],
    present: createDefaultState(),
    future: [],
  }));
  const lastEdit = useRef<{ key: string; time: number }>({ key: "", time: 0 });
  const toastTimer = useRef<number | undefined>(undefined);

  const [selectedId, setSelectedId] = useState<number>(1);
  const [outputTab, setOutputTab] = useState<OutputTab>("css");
  const [fallbackColor, setFallbackColor] = useState(true);
  const [aspectKey, setAspectKey] = useState("16:9");
  const [backdrop, setBackdrop] = useState<Backdrop>("checker");
  const [presetFilter, setPresetFilter] = useState<PresetCategory | "All">("All");
  const [saved, setSaved] = useState<SavedItem[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [importError, setImportError] = useState("");
  const [exportW, setExportW] = useState(1920);
  const [exportH, setExportH] = useState(1080);
  const [format, setFormat] = useState<ImageFormat>("png");
  const [quality, setQuality] = useState(92);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ msg: string; kind: "ok" | "err" } | null>(null);
  const [supportsOklab, setSupportsOklab] = useState(true);
  const [hasEyeDropper, setHasEyeDropper] = useState(false);
  const [canCopyImage, setCanCopyImage] = useState(false);

  const state = hist.present;
  const canUndo = hist.past.length > 0;
  const canRedo = hist.future.length > 0;

  /* ---------------------------- history helpers --------------------------- */

  const apply = useCallback((updater: (s: GradientState) => GradientState, key?: string) => {
    const now = Date.now();
    const coalesce =
      Boolean(key) && lastEdit.current.key === key && now - lastEdit.current.time < 700;
    lastEdit.current = { key: key ?? "", time: now };

    setHist((h) => {
      const next = updater(h.present);
      if (next === h.present) return h;
      return {
        past: coalesce ? h.past : [...h.past, h.present].slice(-60),
        present: next,
        future: [],
      };
    });
  }, []);

  const set = useCallback(
    (patch: Partial<GradientState>, key?: string) => apply((s) => ({ ...s, ...patch }), key),
    [apply]
  );

  const undo = useCallback(() => {
    lastEdit.current = { key: "", time: 0 };
    setHist((h) =>
      h.past.length === 0
        ? h
        : {
            past: h.past.slice(0, -1),
            present: h.past[h.past.length - 1],
            future: [h.present, ...h.future],
          }
    );
  }, []);

  const redo = useCallback(() => {
    lastEdit.current = { key: "", time: 0 };
    setHist((h) =>
      h.future.length === 0
        ? h
        : {
            past: [...h.past, h.present],
            present: h.future[0],
            future: h.future.slice(1),
          }
    );
  }, []);

  const flash = useCallback((msg: string, kind: "ok" | "err" = "ok") => {
    setToast({ msg, kind });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  /* ------------------------------- effects -------------------------------- */

  useEffect(() => {
    try {
      setSupportsOklab(
        typeof CSS !== "undefined" &&
          CSS.supports("background-image", "linear-gradient(in oklab, red, blue)")
      );
    } catch {
      setSupportsOklab(false);
    }
    setHasEyeDropper(typeof window !== "undefined" && "EyeDropper" in window);
    setCanCopyImage(
      typeof ClipboardItem !== "undefined" && Boolean(navigator.clipboard?.write)
    );

    // Load a shared gradient from the URL hash (#g=...)
    const m = window.location.hash.match(/^#g=([A-Za-z0-9_-]+)$/);
    if (m) {
      const parsed = decodeState(m[1]);
      if (parsed) {
        setHist({ past: [], present: parsed, future: [] });
        setSelectedId(parsed.stops[0].id);
      }
    }

    // Load saved gradients
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) {
          const items: SavedItem[] = [];
          for (const entry of arr) {
            const st = sanitizeState(entry && (entry as { state?: unknown }).state);
            if (st) items.push({ id: nextId(), state: st });
          }
          setSaved(items.slice(0, 24));
        }
      }
    } catch {
      /* storage unavailable */
    }

    return () => window.clearTimeout(toastTimer.current);
  }, []);

  /* ------------------------------ derived data ---------------------------- */

  const sortedStops = useMemo(() => sortStops(state.stops), [state.stops]);
  const activeStop = state.stops.find((s) => s.id === selectedId) ?? sortedStops[0];
  const effectiveSpace: ColorSpace = supportsOklab ? state.space : "srgb";

  const previewCSS = useMemo(
    () => buildGradient(state, effectiveSpace),
    [state, effectiveSpace]
  );

  const barCSS = useMemo(
    () =>
      buildGradient(
        { ...state, type: "linear", angle: 90, repeating: false },
        effectiveSpace
      ),
    [state, effectiveSpace]
  );

  const sizeOk =
    exportW >= 16 &&
    exportH >= 16 &&
    exportW <= MAX_SIDE &&
    exportH <= MAX_SIDE &&
    exportW * exportH <= MAX_PIXELS;

  const svgText = useMemo(
    () => buildSVG(state, sizeOk ? exportW : 1200, sizeOk ? exportH : 700),
    [state, sizeOk, exportW, exportH]
  );

  const outputText = useMemo(() => {
    switch (outputTab) {
      case "tailwind":
        return `bg-[${buildGradient(state).replace(/\s+/g, "_")}]`;
      case "scss":
        return `$gradient: ${buildGradient(state)};\n\n.element {\n  background: $gradient;\n}`;
      case "react":
        return `const gradientStyle: React.CSSProperties = {\n  background: "${buildGradient(state)}",\n};`;
      case "svg":
        return svgText ?? "";
      default:
        return buildCSS(state, fallbackColor);
    }
  }, [outputTab, state, fallbackColor, svgText]);

  const aspect = ASPECTS.find((a) => a.key === aspectKey) ?? ASPECTS[0];
  const exportSizeKey = EXPORT_SIZES.find((s) => s.w === exportW && s.h === exportH)?.key ?? "custom";
  const visiblePresets = PRESETS.map((p, index) => ({ p, index })).filter(
    ({ p }) => presetFilter === "All" || p.category === presetFilter
  );

  /* ------------------------------- stop actions --------------------------- */

  const updateStop = useCallback(
    (id: number, patch: Partial<Omit<ColorStop, "id">>, key?: string) => {
      apply(
        (s) => ({
          ...s,
          stops: s.stops.map((st) => (st.id === id ? { ...st, ...patch } : st)),
        }),
        key ?? `stop-${id}-${Object.keys(patch).join("-")}`
      );
    },
    [apply]
  );

  const addStop = (at?: number) => {
    if (state.stops.length >= MAX_STOPS) {
      flash(`You can use up to ${MAX_STOPS} color stops`, "err");
      return;
    }
    const id = nextId();
    apply((s) => {
      if (s.stops.length >= MAX_STOPS) return s;
      const sorted = sortStops(s.stops);
      let position = at;
      if (position === undefined) {
        // place the new stop in the middle of the largest gap
        const edges = [0, ...sorted.map((st) => st.position), 100];
        let bestGap = -1;
        let bestMid = 50;
        for (let i = 0; i < edges.length - 1; i++) {
          const gap = edges[i + 1] - edges[i];
          if (gap > bestGap) {
            bestGap = gap;
            bestMid = edges[i] + gap / 2;
          }
        }
        position = round(bestMid, 0);
      }
      const { color, alpha } = interpolateStop(sorted, position);
      return { ...s, stops: [...s.stops, { id, color, alpha, position }] };
    });
    setSelectedId(id);
  };

  const removeStop = (id: number) => {
    if (state.stops.length <= MIN_STOPS) {
      flash(`Keep at least ${MIN_STOPS} color stops`, "err");
      return;
    }
    apply((s) =>
      s.stops.length <= MIN_STOPS ? s : { ...s, stops: s.stops.filter((st) => st.id !== id) }
    );
  };

  const duplicateStop = () => {
    if (!activeStop) return;
    if (state.stops.length >= MAX_STOPS) {
      flash(`You can use up to ${MAX_STOPS} color stops`, "err");
      return;
    }
    const id = nextId();
    apply((s) => ({
      ...s,
      stops: [
        ...s.stops,
        { ...activeStop, id, position: Math.min(100, round(activeStop.position + 5, 2)) },
      ],
    }));
    setSelectedId(id);
  };

  const reverseStops = () =>
    apply((s) => ({
      ...s,
      stops: s.stops.map((st) => ({ ...st, position: round(100 - st.position, 2) })),
    }));

  const distributeStops = () =>
    apply((s) => {
      const order = sortStops(s.stops).map((st) => st.id);
      const n = order.length;
      return {
        ...s,
        stops: s.stops.map((st) => ({
          ...st,
          position: round((order.indexOf(st.id) * 100) / (n - 1), 2),
        })),
      };
    });

  const sortList = () => apply((s) => ({ ...s, stops: sortStops(s.stops) }));

  const pickFromScreen = async () => {
    if (!activeStop) return;
    try {
      const Ctor = (
        window as unknown as {
          EyeDropper: new () => { open: () => Promise<{ sRGBHex: string }> };
        }
      ).EyeDropper;
      const result = await new Ctor().open();
      const hex = normalizeHex(result.sRGBHex);
      if (hex) updateStop(activeStop.id, { color: hex }, `pipette-${Date.now()}`);
    } catch {
      /* picking was cancelled */
    }
  };

  /* ---------------------------- whole-gradient actions --------------------- */

  const loadState = (next: GradientState) => {
    apply(() => next);
    setSelectedId(next.stops[0].id);
  };

  const applyPreset = (preset: Preset) => loadState(presetToState(preset));
  const randomize = () => loadState(randomState(state));
  const resetAll = () => loadState(createDefaultState());

  const persistSaved = (items: SavedItem[]) => {
    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify(items.map((item) => ({ state: item.state })))
      );
    } catch {
      flash("Could not store gradients in this browser", "err");
    }
  };

  const saveCurrent = () => {
    const snapshot: GradientState = JSON.parse(JSON.stringify(state));
    const next = [{ id: nextId(), state: snapshot }, ...saved].slice(0, 24);
    setSaved(next);
    persistSaved(next);
    flash("Saved to your gradients");
  };

  const deleteSaved = (id: number) => {
    const next = saved.filter((item) => item.id !== id);
    setSaved(next);
    persistSaved(next);
  };

  const loadSaved = (item: SavedItem) => {
    const copy = sanitizeState(item.state);
    if (copy) loadState(copy);
  };

  const shareLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}${window.location.search}#g=${encodeState(state)}`;
    flash((await copyText(url)) ? "Share link copied" : "Could not copy the link", "ok");
  };

  const handleImport = () => {
    const parsed = parseGradientCSS(importText);
    if (!parsed) {
      setImportError(
        "We couldn't read that. Paste a linear-gradient(), radial-gradient() or conic-gradient() with at least two colors."
      );
      return;
    }
    setImportError("");
    loadState(parsed);
    setImportOpen(false);
    setImportText("");
    flash("Gradient imported");
  };

  const copyOutput = async () => {
    if (!outputText) return;
    flash((await copyText(outputText)) ? "Copied to clipboard" : "Could not copy", "ok");
  };

  /* -------------------------------- exports -------------------------------- */

  const makeBlob = async (fmt: ImageFormat): Promise<Blob> => {
    const canvas = document.createElement("canvas");
    canvas.width = exportW;
    canvas.height = exportH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas is not supported in this browser.");
    const img = renderGradientData(state, exportW, exportH, ctx);

    if (fmt === "jpeg") {
      const tmp = document.createElement("canvas");
      tmp.width = exportW;
      tmp.height = exportH;
      const tctx = tmp.getContext("2d");
      if (!tctx) throw new Error("Canvas is not supported in this browser.");
      tctx.putImageData(img, 0, 0);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, exportW, exportH);
      ctx.drawImage(tmp, 0, 0);
    } else {
      ctx.putImageData(img, 0, 0);
    }

    return new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Could not create the image."))),
        MIME[fmt],
        fmt === "png" ? undefined : quality / 100
      );
    });
  };

  const requireValidSize = () => {
    if (sizeOk) return true;
    flash(
      `Use a size between 16 and ${MAX_SIDE} px per side, up to ${Math.round(MAX_PIXELS / 1_000_000)} megapixels`,
      "err"
    );
    return false;
  };

  const downloadImage = async () => {
    if (!requireValidSize()) return;
    setBusy("Rendering image…");
    await new Promise((r) => setTimeout(r, 40));
    try {
      const blob = await makeBlob(format);
      const ext = blob.type === "image/webp" ? "webp" : blob.type === "image/jpeg" ? "jpg" : "png";
      downloadBlob(blob, `toolsab-css-gradient-${exportW}x${exportH}.${ext}`);
      flash(`Downloaded ${ext.toUpperCase()}`);
    } catch (err) {
      flash(err instanceof Error ? err.message : "Export failed", "err");
    } finally {
      setBusy(null);
    }
  };

  const copyImage = async () => {
    if (!requireValidSize()) return;
    setBusy("Rendering image…");
    await new Promise((r) => setTimeout(r, 40));
    try {
      const blob = await makeBlob("png");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      flash("Image copied to clipboard");
    } catch (err) {
      flash(err instanceof Error ? err.message : "Could not copy the image", "err");
    } finally {
      setBusy(null);
    }
  };

  const downloadSVG = () => {
    if (!svgText) {
      flash("SVG export isn't available for this gradient", "err");
      return;
    }
    downloadBlob(new Blob([svgText], { type: "image/svg+xml" }), "toolsab-css-gradient.svg");
    flash("Downloaded SVG");
  };

  /* ------------------------------- shortcuts ------------------------------- */

  const onRootKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const typing =
      target.tagName === "TEXTAREA" ||
      (target.tagName === "INPUT" &&
        ["text", "number"].includes((target as HTMLInputElement).type));
    if (typing || !(e.metaKey || e.ctrlKey)) return;

    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) {
      e.preventDefault();
      undo();
    } else if ((k === "z" && e.shiftKey) || k === "y") {
      e.preventDefault();
      redo();
    }
  };

  /* ---------------------------------- JSX --------------------------------- */

  const angleVisible = state.type === "linear" || state.type === "conic";
  const positionVisible = state.type === "radial" || state.type === "conic";

  return (
    <div className="cg" onKeyDown={onRootKeyDown}>
      {/* Toolbar */}
      <div className="cg-card cg-toolbar" role="toolbar" aria-label="Gradient tools">
        <button type="button" className="cg-btn" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)">
          <Icon name="undo" />
          Undo
        </button>
        <button type="button" className="cg-btn" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)">
          <Icon name="redo" />
          Redo
        </button>
        <span className="cg-divider" aria-hidden="true" />
        <button type="button" className="cg-btn" onClick={randomize}>
          <Icon name="shuffle" />
          Randomize
        </button>
        <button
          type="button"
          className="cg-btn"
          aria-expanded={importOpen}
          onClick={() => setImportOpen((v) => !v)}
        >
          <Icon name="upload" />
          Import CSS
        </button>
        <span className="cg-toolbar-gap" />
        <button type="button" className="cg-btn" onClick={shareLink}>
          <Icon name="link" />
          Share link
        </button>
        <button type="button" className="cg-btn" onClick={saveCurrent}>
          <Icon name="save" />
          Save
        </button>
        <button type="button" className="cg-btn" onClick={resetAll}>
          <Icon name="reset" />
          Reset
        </button>
      </div>

      {importOpen && (
        <section className="cg-card">
          <div className="cg-card-head">
            <div>
              <h2 className="cg-title">Import a CSS gradient</h2>
              <p className="cg-sub">
                Paste any linear, radial or conic gradient, with or without &quot;background:&quot;.
              </p>
            </div>
            <button
              type="button"
              className="cg-btn cg-btn-sm cg-btn-icon"
              aria-label="Close import"
              onClick={() => setImportOpen(false)}
            >
              <Icon name="x" />
            </button>
          </div>
          <textarea
            className="cg-textarea"
            rows={3}
            value={importText}
            spellCheck={false}
            placeholder="background: linear-gradient(90deg, #ff5a1f 0%, #e64a14 100%);"
            onChange={(e) => {
              setImportText(e.target.value);
              setImportError("");
            }}
          />
          {importError && (
            <p className="cg-error" role="alert">
              {importError}
            </p>
          )}
          <div className="cg-actions">
            <button type="button" className="cg-btn cg-btn-primary" onClick={handleImport} disabled={!importText.trim()}>
              Apply gradient
            </button>
          </div>
        </section>
      )}

      <div className="cg-grid">
        {/* ------------------------------ Left column ----------------------------- */}
        <div className="cg-col">
          {/* Preview */}
          <section className="cg-card">
            <div className="cg-card-head">
              <div>
                <h2 className="cg-title">Live preview</h2>
                <p className="cg-sub">Drag the handles to move colors. Click the bar to add one.</p>
              </div>
              <div className="cg-head-tools">
                <div className="cg-seg" role="group" aria-label="Preview shape">
                  {ASPECTS.map((a) => (
                    <button
                      key={a.key}
                      type="button"
                      aria-pressed={aspectKey === a.key}
                      onClick={() => setAspectKey(a.key)}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
                <div className="cg-seg" role="group" aria-label="Preview background">
                  {(["checker", "light", "dark"] as const).map((b) => (
                    <button key={b} type="button" aria-pressed={backdrop === b} onClick={() => setBackdrop(b)}>
                      {b === "checker" ? "Transparent" : b === "light" ? "Light" : "Dark"}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div
              className={`cg-stage ${
                backdrop === "checker" ? "cg-checker" : backdrop === "light" ? "cg-bg-light" : "cg-bg-dark"
              }`}
            >
              <div
                className="cg-box"
                role="img"
                aria-label="Gradient preview"
                style={{
                  background: previewCSS,
                  aspectRatio: `${aspect.ratio}`,
                  width: `min(100%, ${Math.round(PREVIEW_HEIGHT * aspect.ratio)}px)`,
                }}
              />
            </div>

            <StopBar
              stops={state.stops}
              selectedId={activeStop?.id ?? -1}
              background={barCSS}
              onSelect={setSelectedId}
              onMove={(id, position) => updateStop(id, { position }, `drag-${id}`)}
              onAdd={(position) => addStop(position)}
              onRemove={removeStop}
            />
          </section>

          {/* Output */}
          <section className="cg-card">
            <div className="cg-card-head">
              <div>
                <h2 className="cg-title">Code</h2>
                <p className="cg-sub">Copy it straight into your project.</p>
              </div>
              <button type="button" className="cg-btn cg-btn-primary" onClick={copyOutput} disabled={!outputText}>
                <Icon name="copy" />
                Copy code
              </button>
            </div>

            <div className="cg-tabs" role="tablist" aria-label="Output format">
              {(
                [
                  ["css", "CSS"],
                  ["tailwind", "Tailwind"],
                  ["scss", "SCSS"],
                  ["react", "React"],
                  ["svg", "SVG"],
                ] as Array<[OutputTab, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  className="cg-tab"
                  aria-selected={outputTab === key}
                  onClick={() => setOutputTab(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {outputTab === "svg" && !svgText ? (
              <p className="cg-note">
                SVG can&apos;t represent conic gradients, or radial gradients that repeat from a
                non-zero start. Use the CSS tab or export an image instead.
              </p>
            ) : (
              <pre className="cg-code">
                <code>{outputText}</code>
              </pre>
            )}

            <div className="cg-code-foot">
              {outputTab === "css" && (
                <label className="cg-toggle">
                  <input
                    type="checkbox"
                    checked={fallbackColor}
                    onChange={(e) => setFallbackColor(e.target.checked)}
                  />
                  <span className="cg-toggle-ui" />
                  <span>Include fallback color</span>
                </label>
              )}
              {outputTab === "tailwind" && (
                <p className="cg-hint">Arbitrary value for Tailwind CSS v3.1 and newer, including v4.</p>
              )}
              {outputTab === "svg" && (
                <p className="cg-hint">SVG uses standard sRGB blending, so OKLab is not applied.</p>
              )}
              {state.space === "oklab" && outputTab === "css" && (
                <p className="cg-hint">
                  Older browsers skip the OKLab line and use the sRGB gradient above it.
                </p>
              )}
            </div>
          </section>

          {/* Export */}
          <section className="cg-card">
            <div className="cg-card-head">
              <div>
                <h2 className="cg-title">Export</h2>
                <p className="cg-sub">Pixel-accurate images, rendered in your browser.</p>
              </div>
            </div>

            <div className="cg-export-grid">
              <div className="cg-field">
                <label className="cg-label" htmlFor="cg-export-size">
                  Size
                </label>
                <select
                  id="cg-export-size"
                  className="cg-input"
                  value={exportSizeKey}
                  onChange={(e) => {
                    const found = EXPORT_SIZES.find((s) => s.key === e.target.value);
                    if (found) {
                      setExportW(found.w);
                      setExportH(found.h);
                    }
                  }}
                >
                  {EXPORT_SIZES.map((s) => (
                    <option key={s.key} value={s.key}>
                      {s.label}
                    </option>
                  ))}
                  <option value="custom">Custom</option>
                </select>
              </div>

              <div className="cg-field">
                <span className="cg-label">Width × height (px)</span>
                <div className="cg-wh">
                  <NumField
                    value={exportW}
                    min={0}
                    max={99999}
                    label="Export width in pixels"
                    onChange={(v) => setExportW(Math.round(v))}
                  />
                  <span aria-hidden="true">×</span>
                  <NumField
                    value={exportH}
                    min={0}
                    max={99999}
                    label="Export height in pixels"
                    onChange={(v) => setExportH(Math.round(v))}
                  />
                </div>
              </div>

              <div className="cg-field">
                <span className="cg-label">Format</span>
                <div className="cg-seg cg-seg-fill" role="group" aria-label="Image format">
                  {(
                    [
                      ["png", "PNG"],
                      ["jpeg", "JPG"],
                      ["webp", "WebP"],
                    ] as Array<[ImageFormat, string]>
                  ).map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={format === key} onClick={() => setFormat(key)}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {format !== "png" && (
                <div className="cg-field">
                  <div className="cg-field-head">
                    <label className="cg-label" htmlFor="cg-quality">
                      Quality
                    </label>
                    <span className="cg-muted">{quality}%</span>
                  </div>
                  <input
                    id="cg-quality"
                    className="cg-range"
                    type="range"
                    min={50}
                    max={100}
                    value={quality}
                    onChange={(e) => setQuality(Number(e.target.value))}
                  />
                </div>
              )}
            </div>

            {!sizeOk && (
              <p className="cg-error" role="alert">
                Use 16 to {MAX_SIDE} px per side, up to {Math.round(MAX_PIXELS / 1_000_000)} megapixels in total.
              </p>
            )}
            {format === "jpeg" && (
              <p className="cg-hint">JPG has no transparency, so transparent areas are filled with white.</p>
            )}

            <div className="cg-actions">
              <button type="button" className="cg-btn cg-btn-primary" onClick={downloadImage} disabled={Boolean(busy)}>
                <Icon name="download" />
                {busy ?? "Download image"}
              </button>
              {canCopyImage && (
                <button type="button" className="cg-btn" onClick={copyImage} disabled={Boolean(busy)}>
                  <Icon name="image" />
                  Copy image
                </button>
              )}
              <button type="button" className="cg-btn" onClick={downloadSVG} disabled={!svgText}>
                <Icon name="download" />
                Download SVG
              </button>
            </div>
          </section>
        </div>

        {/* ----------------------------- Right column ----------------------------- */}
        <div className="cg-col">
          {/* Settings */}
          <section className="cg-card">
            <div className="cg-card-head">
              <h2 className="cg-title">Gradient settings</h2>
            </div>

            <div className="cg-seg cg-seg-fill cg-seg-lg" role="group" aria-label="Gradient type">
              {TYPES.map((t) => (
                <button key={t} type="button" aria-pressed={state.type === t} onClick={() => set({ type: t })}>
                  {t.charAt(0).toUpperCase() + t.slice(1)}
                </button>
              ))}
            </div>

            {angleVisible && (
              <div className="cg-field">
                <div className="cg-field-head">
                  <span className="cg-label">{state.type === "conic" ? "Start angle" : "Angle"}</span>
                  <NumField
                    className="cg-w-angle"
                    value={state.angle}
                    min={0}
                    max={360}
                    suffix="°"
                    label="Angle in degrees"
                    onChange={(v) => set({ angle: v }, "angle")}
                  />
                </div>
                <div className="cg-angle">
                  <AngleDial value={state.angle} onChange={(v) => set({ angle: v }, "angle")} />
                  <div className="cg-angle-side">
                    <input
                      className="cg-range"
                      type="range"
                      min={0}
                      max={360}
                      step={1}
                      value={state.angle}
                      aria-label="Angle slider"
                      onChange={(e) => set({ angle: Number(e.target.value) }, "angle")}
                    />
                    <div className="cg-chips">
                      {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
                        <button
                          key={a}
                          type="button"
                          className="cg-chip"
                          aria-pressed={state.angle === a}
                          onClick={() => set({ angle: a }, `angle-chip-${a}`)}
                        >
                          {a}°
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {state.type === "radial" && (
              <div className="cg-row2">
                <div className="cg-field">
                  <span className="cg-label">Shape</span>
                  <div className="cg-seg cg-seg-fill" role="group" aria-label="Radial shape">
                    {SHAPES.map((sh) => (
                      <button key={sh} type="button" aria-pressed={state.shape === sh} onClick={() => set({ shape: sh })}>
                        {sh.charAt(0).toUpperCase() + sh.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="cg-field">
                  <label className="cg-label" htmlFor="cg-size">
                    Size
                  </label>
                  <select
                    id="cg-size"
                    className="cg-input"
                    value={state.size}
                    onChange={(e) => set({ size: e.target.value as RadialSize })}
                  >
                    {SIZES.map((sz) => (
                      <option key={sz} value={sz}>
                        {sz.replace("-", " ")}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}

            {positionVisible && (
              <div className="cg-field">
                <div className="cg-field-head">
                  <span className="cg-label">Center position</span>
                  <span className="cg-muted">
                    {round(state.posX, 0)}% / {round(state.posY, 0)}%
                  </span>
                </div>
                <div className="cg-pos">
                  <PositionPad
                    x={state.posX}
                    y={state.posY}
                    onChange={(x, y) => set({ posX: x, posY: y }, "pos")}
                  />
                  <div className="cg-pos-side">
                    <div className="cg-wh">
                      <NumField
                        value={state.posX}
                        min={0}
                        max={100}
                        prefix="X"
                        suffix="%"
                        label="Horizontal center in percent"
                        onChange={(v) => set({ posX: v }, "pos-x")}
                      />
                      <NumField
                        value={state.posY}
                        min={0}
                        max={100}
                        prefix="Y"
                        suffix="%"
                        label="Vertical center in percent"
                        onChange={(v) => set({ posY: v }, "pos-y")}
                      />
                    </div>
                    <div className="cg-chips">
                      {(
                        [
                          ["Center", 50, 50],
                          ["Top left", 0, 0],
                          ["Top right", 100, 0],
                          ["Bottom left", 0, 100],
                          ["Bottom right", 100, 100],
                        ] as Array<[string, number, number]>
                      ).map(([label, x, y]) => (
                        <button
                          key={label}
                          type="button"
                          className="cg-chip"
                          aria-pressed={state.posX === x && state.posY === y}
                          onClick={() => set({ posX: x, posY: y }, `pos-chip-${label}`)}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="cg-field cg-options">
              <label className="cg-toggle">
                <input
                  type="checkbox"
                  checked={state.repeating}
                  onChange={(e) => set({ repeating: e.target.checked })}
                />
                <span className="cg-toggle-ui" />
                <span>Repeating gradient</span>
              </label>
              {state.repeating && (
                <p className="cg-hint">
                  The pattern repeats between your first and last stop, so keep your stops
                  within a short range (for example 0% to 20%).
                </p>
              )}
            </div>

            <div className="cg-field">
              <span className="cg-label">Color blending</span>
              <div className="cg-seg cg-seg-fill" role="group" aria-label="Color blending">
                <button type="button" aria-pressed={state.space === "srgb"} onClick={() => set({ space: "srgb" })}>
                  sRGB (classic)
                </button>
                <button type="button" aria-pressed={state.space === "oklab"} onClick={() => set({ space: "oklab" })}>
                  OKLab (smoother)
                </button>
              </div>
              {state.space === "oklab" && !supportsOklab && (
                <p className="cg-hint">
                  Your browser can&apos;t preview OKLab gradients yet, so the preview uses sRGB.
                  Exports still use OKLab.
                </p>
              )}
              {state.space === "oklab" && supportsOklab && (
                <p className="cg-hint">Avoids the muddy middle between very different colors.</p>
              )}
            </div>
          </section>

          {/* Stops */}
          <section className="cg-card">
            <div className="cg-card-head">
              <div>
                <h2 className="cg-title">Color stops</h2>
                <p className="cg-sub">
                  {state.stops.length} of {MAX_STOPS} used
                </p>
              </div>
              <button
                type="button"
                className="cg-btn cg-btn-primary cg-btn-sm"
                onClick={() => addStop()}
                disabled={state.stops.length >= MAX_STOPS}
              >
                <Icon name="plus" />
                Add stop
              </button>
            </div>

            <div className="cg-stop-tools" role="group" aria-label="Stop tools">
              <button type="button" className="cg-btn cg-btn-sm" onClick={reverseStops} title="Mirror all stop positions">
                <Icon name="reverse" />
                Reverse
              </button>
              <button type="button" className="cg-btn cg-btn-sm" onClick={distributeStops} title="Space stops evenly">
                <Icon name="distribute" />
                Distribute
              </button>
              <button type="button" className="cg-btn cg-btn-sm" onClick={sortList} title="Order the list by position">
                <Icon name="sort" />
                Sort
              </button>
              <button
                type="button"
                className="cg-btn cg-btn-sm"
                onClick={duplicateStop}
                disabled={state.stops.length >= MAX_STOPS}
                title="Duplicate the selected stop"
              >
                <Icon name="copy" />
                Duplicate
              </button>
              {hasEyeDropper && (
                <button
                  type="button"
                  className="cg-btn cg-btn-sm"
                  onClick={pickFromScreen}
                  title="Pick a color from anywhere on your screen"
                >
                  <Icon name="pipette" />
                  Pick color
                </button>
              )}
            </div>

            <div className="cg-stops">
              {state.stops.map((stop) => (
                <div
                  key={stop.id}
                  className={`cg-stop ${stop.id === activeStop?.id ? "is-active" : ""}`}
                  onFocus={() => setSelectedId(stop.id)}
                  onClick={() => setSelectedId(stop.id)}
                >
                  <span className="cg-swatch cg-checker cg-st-sw">
                    <i style={{ background: stopColorCSS(stop) }} />
                    <input
                      type="color"
                      aria-label="Choose color"
                      value={stop.color}
                      onChange={(e) => updateStop(stop.id, { color: e.target.value.toLowerCase() })}
                    />
                  </span>

                  <span className="cg-st-hex">
                    <HexField
                      value={stop.color}
                      label="Hex color"
                      onCommit={(hex) => updateStop(stop.id, { color: hex }, `hex-${stop.id}`)}
                    />
                  </span>

                  <span className="cg-st-pos">
                    <NumField
                      value={stop.position}
                      min={0}
                      max={100}
                      prefix="Pos"
                      suffix="%"
                      label="Color position in percent"
                      onChange={(v) => updateStop(stop.id, { position: v })}
                    />
                  </span>

                  <span className="cg-st-opa">
                    <NumField
                      value={stop.alpha}
                      min={0}
                      max={100}
                      prefix="Opac"
                      suffix="%"
                      label="Color opacity in percent"
                      onChange={(v) => updateStop(stop.id, { alpha: Math.round(v) })}
                    />
                  </span>

                  <button
                    type="button"
                    className="cg-btn cg-btn-sm cg-btn-icon cg-btn-danger cg-st-del"
                    aria-label="Remove color stop"
                    title="Remove color stop"
                    disabled={state.stops.length <= MIN_STOPS}
                    onClick={(e) => {
                      e.stopPropagation();
                      removeStop(stop.id);
                    }}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              ))}
            </div>

            <p className="cg-hint">
              Tip: use two stops at the same position for a hard edge. With a handle focused, arrow keys
              nudge it and Delete removes it.
            </p>
          </section>
        </div>
      </div>

      {/* Saved */}
      <section className="cg-card">
        <div className="cg-card-head">
          <div>
            <h2 className="cg-title">My gradients</h2>
            <p className="cg-sub">Saved in this browser only.</p>
          </div>
          <button type="button" className="cg-btn cg-btn-sm" onClick={saveCurrent}>
            <Icon name="save" />
            Save current
          </button>
        </div>

        {saved.length === 0 ? (
          <p className="cg-empty">Nothing saved yet. Select Save to keep the gradient you are working on.</p>
        ) : (
          <div className="cg-presets">
            {saved.map((item) => (
              <div key={item.id} className="cg-saved">
                <button
                  type="button"
                  className="cg-preset"
                  onClick={() => loadSaved(item)}
                  aria-label="Load saved gradient"
                >
                  <span className="cg-preset-sw cg-checker">
                    <span style={{ background: buildGradient(item.state, "srgb") }} />
                  </span>
                  <span className="cg-preset-name">
                    {item.state.type.charAt(0).toUpperCase() + item.state.type.slice(1)} · {item.state.stops.length} colors
                  </span>
                </button>
                <button
                  type="button"
                  className="cg-saved-x"
                  aria-label="Delete saved gradient"
                  onClick={() => deleteSaved(item.id)}
                >
                  <Icon name="x" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Presets */}
      <section className="cg-card">
        <div className="cg-card-head">
          <div>
            <h2 className="cg-title">Gradient presets</h2>
            <p className="cg-sub">Start from a ready-made gradient, then make it yours.</p>
          </div>
          <div className="cg-chips" role="group" aria-label="Preset category">
            {PRESET_CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                className="cg-chip"
                aria-pressed={presetFilter === c}
                onClick={() => setPresetFilter(c)}
              >
                {c}
              </button>
            ))}
          </div>
        </div>

        <div className="cg-presets">
          {visiblePresets.map(({ p, index }) => (
            <button
              key={p.name}
              type="button"
              className="cg-preset"
              onClick={() => applyPreset(p)}
              aria-label={`Apply ${p.name} gradient preset`}
            >
              <span className="cg-preset-sw cg-checker">
                <span style={{ background: PRESET_THUMBS[index] }} />
              </span>
              <span className="cg-preset-name">{p.name}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="cg-live" aria-live="polite" role="status">
        {toast && (
          <div className={`cg-toast ${toast.kind === "err" ? "err" : ""}`}>
            {toast.kind === "ok" && <Icon name="check" />}
            {toast.msg}
          </div>
        )}
      </div>

      <style jsx global>{`
        .cg {
          --cg-brand: #ff5a1f;
          --cg-brand-d: #e64a14;
          --cg-brand-soft: rgba(255, 90, 31, 0.1);
          --cg-card: var(--tool-card-bg, #ffffff);
          --cg-border: var(--tool-border, #e5e7eb);
          --cg-input: var(--tool-input-bg, #ffffff);
          --cg-code: var(--tool-code-bg, #f6f7f9);
          --cg-muted: var(--tool-muted, #6b7280);
          --cg-text: var(--tool-text, #202124);
          width: 100%;
          display: flex;
          flex-direction: column;
          gap: 20px;
          color: var(--cg-text);
          font-size: 14px;
          line-height: 1.45;
        }
        .cg *,
        .cg *::before,
        .cg *::after {
          box-sizing: border-box;
        }
        .cg button,
        .cg input,
        .cg select,
        .cg textarea {
          font-family: inherit;
        }
        .cg button:focus-visible,
        .cg [tabindex]:focus-visible,
        .cg .cg-swatch:focus-within {
          outline: 2px solid var(--cg-brand);
          outline-offset: 2px;
        }

        /* ---- layout ---- */
        .cg-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.2fr) minmax(360px, 0.8fr);
          gap: 20px;
          align-items: start;
        }
        .cg-col {
          display: flex;
          flex-direction: column;
          gap: 20px;
          min-width: 0;
        }
        .cg-card {
          background: var(--cg-card);
          border: 1px solid var(--cg-border);
          border-radius: 16px;
          padding: 20px;
          min-width: 0;
          box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04), 0 10px 28px -16px rgba(16, 24, 40, 0.14);
        }
        .cg-card-head {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
          margin-bottom: 16px;
        }
        .cg-title {
          margin: 0;
          font-size: 17px;
          font-weight: 750;
          letter-spacing: -0.01em;
        }
        .cg-sub {
          margin: 3px 0 0;
          font-size: 12.5px;
          color: var(--cg-muted);
        }
        .cg-head-tools {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        /* ---- toolbar ---- */
        .cg-toolbar {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px;
          padding: 12px 14px;
        }
        .cg-toolbar-gap {
          flex: 1 1 auto;
        }
        .cg-divider {
          width: 1px;
          height: 24px;
          background: var(--cg-border);
          margin: 0 4px;
        }

        /* ---- buttons ---- */
        .cg-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          min-height: 38px;
          padding: 8px 13px;
          border: 1px solid var(--cg-border);
          border-radius: 10px;
          background: var(--cg-input);
          color: inherit;
          font-size: 13px;
          font-weight: 650;
          white-space: nowrap;
          cursor: pointer;
          transition: border-color 0.15s ease, color 0.15s ease, box-shadow 0.15s ease,
            transform 0.06s ease;
        }
        .cg-btn svg {
          flex: none;
          width: 16px;
          height: 16px;
        }
        .cg-btn:hover:not(:disabled) {
          border-color: var(--cg-brand);
          color: var(--cg-brand-d);
        }
        .cg-btn:active:not(:disabled) {
          transform: translateY(1px);
        }
        .cg-btn:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }
        .cg-btn-primary {
          border-color: var(--cg-brand-d);
          background: linear-gradient(135deg, var(--cg-brand), var(--cg-brand-d));
          color: #fff;
          box-shadow: 0 6px 16px -8px rgba(230, 74, 20, 0.8);
        }
        .cg-btn-primary:hover:not(:disabled) {
          color: #fff;
          border-color: var(--cg-brand-d);
          box-shadow: 0 10px 22px -8px rgba(230, 74, 20, 0.85);
          filter: brightness(1.04);
        }
        .cg-btn-sm {
          min-height: 32px;
          padding: 5px 10px;
          font-size: 12.5px;
          border-radius: 8px;
        }
        .cg-btn-icon {
          width: 32px;
          padding: 0;
        }
        .cg-btn-danger:hover:not(:disabled) {
          border-color: #dc4444;
          color: #dc4444;
        }
        .cg-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          margin-top: 16px;
        }

        /* ---- form controls ---- */
        .cg-field {
          margin-top: 20px;
        }
        .cg-field-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 10px;
        }
        .cg-label {
          display: block;
          margin-bottom: 8px;
          font-size: 13px;
          font-weight: 650;
        }
        .cg-field-head .cg-label {
          margin: 0;
        }
        .cg-muted {
          font-size: 12.5px;
          color: var(--cg-muted);
          font-variant-numeric: tabular-nums;
        }
        .cg-hint {
          margin: 8px 0 0;
          font-size: 12px;
          color: var(--cg-muted);
        }
        .cg-note {
          margin: 0;
          padding: 14px 16px;
          border: 1px dashed var(--cg-border);
          border-radius: 12px;
          background: var(--cg-code);
          font-size: 13px;
          color: var(--cg-muted);
        }
        .cg-error {
          margin: 10px 0 0;
          font-size: 12.5px;
          font-weight: 600;
          color: #dc4444;
        }
        .cg-empty {
          margin: 0;
          padding: 18px;
          border: 1px dashed var(--cg-border);
          border-radius: 12px;
          text-align: center;
          font-size: 13px;
          color: var(--cg-muted);
        }
        .cg-input {
          width: 100%;
          min-width: 0;
          height: 38px;
          padding: 0 10px;
          border: 1px solid var(--cg-border);
          border-radius: 9px;
          background: var(--cg-input);
          color: inherit;
          font-size: 13px;
        }
        .cg-input:focus,
        .cg-textarea:focus {
          outline: none;
          border-color: var(--cg-brand);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.2);
        }
        .cg-mono {
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 12.5px;
        }
        .cg-textarea {
          width: 100%;
          padding: 10px 12px;
          border: 1px solid var(--cg-border);
          border-radius: 10px;
          background: var(--cg-input);
          color: inherit;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 12.5px;
          resize: vertical;
        }
        .cg-affix {
          position: relative;
          display: block;
          min-width: 0;
        }
        .cg-affix .cg-input {
          -moz-appearance: textfield;
          appearance: textfield;
        }
        .cg-affix .cg-input::-webkit-inner-spin-button,
        .cg-affix .cg-input::-webkit-outer-spin-button {
          -webkit-appearance: none;
          margin: 0;
        }
        .cg-affix.has-prefix .cg-input {
          padding-left: 36px;
        }
        .cg-affix.has-suffix .cg-input {
          padding-right: 24px;
        }
        .cg-affix-l,
        .cg-affix-r {
          position: absolute;
          top: 50%;
          transform: translateY(-50%);
          font-size: 11px;
          color: var(--cg-muted);
          pointer-events: none;
        }
        .cg-affix-l {
          left: 9px;
        }
        .cg-affix-r {
          right: 9px;
        }
        .cg-w-angle {
          width: 84px;
        }
        .cg-range {
          width: 100%;
          accent-color: var(--cg-brand);
          cursor: pointer;
        }

        /* ---- segmented control + chips + tabs ---- */
        .cg-seg {
          display: inline-flex;
          gap: 3px;
          padding: 3px;
          border-radius: 11px;
          background: var(--cg-code);
        }
        .cg-seg button {
          flex: 1 1 auto;
          min-height: 30px;
          padding: 5px 11px;
          border: 0;
          border-radius: 8px;
          background: transparent;
          color: var(--cg-muted);
          font-size: 12.5px;
          font-weight: 650;
          cursor: pointer;
          transition: background 0.15s ease, color 0.15s ease;
        }
        .cg-seg button:hover {
          color: var(--cg-text);
        }
        .cg-seg button[aria-pressed="true"] {
          background: var(--cg-card);
          color: var(--cg-brand-d);
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.14);
        }
        .cg-seg-fill {
          display: flex;
          width: 100%;
        }
        .cg-seg-lg button {
          min-height: 40px;
          font-size: 13.5px;
        }
        .cg-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .cg-chip {
          padding: 4px 10px;
          border: 1px solid var(--cg-border);
          border-radius: 999px;
          background: var(--cg-input);
          color: inherit;
          font-size: 12px;
          font-weight: 650;
          cursor: pointer;
          transition: border-color 0.15s ease, background 0.15s ease;
        }
        .cg-chip:hover {
          border-color: var(--cg-brand);
        }
        .cg-chip[aria-pressed="true"] {
          border-color: var(--cg-brand-d);
          background: var(--cg-brand);
          color: #fff;
        }
        .cg-tabs {
          display: flex;
          gap: 4px;
          margin-bottom: 14px;
          border-bottom: 1px solid var(--cg-border);
          overflow-x: auto;
        }
        .cg-tab {
          margin-bottom: -1px;
          padding: 9px 13px;
          border: 0;
          border-bottom: 2px solid transparent;
          background: transparent;
          color: var(--cg-muted);
          font-size: 13px;
          font-weight: 650;
          cursor: pointer;
          white-space: nowrap;
        }
        .cg-tab:hover {
          color: var(--cg-text);
        }
        .cg-tab[aria-selected="true"] {
          border-bottom-color: var(--cg-brand);
          color: var(--cg-brand-d);
        }

        /* ---- toggle ---- */
        .cg-toggle {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          font-size: 13px;
          font-weight: 650;
          cursor: pointer;
          user-select: none;
        }
        .cg-toggle input {
          position: absolute;
          opacity: 0;
          pointer-events: none;
        }
        .cg-toggle-ui {
          position: relative;
          flex: none;
          width: 38px;
          height: 22px;
          border-radius: 999px;
          background: var(--cg-border);
          transition: background 0.18s ease;
        }
        .cg-toggle-ui::after {
          content: "";
          position: absolute;
          top: 3px;
          left: 3px;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
          transition: transform 0.18s ease;
        }
        .cg-toggle input:checked + .cg-toggle-ui {
          background: linear-gradient(135deg, var(--cg-brand), var(--cg-brand-d));
        }
        .cg-toggle input:checked + .cg-toggle-ui::after {
          transform: translateX(16px);
        }
        .cg-toggle input:focus-visible + .cg-toggle-ui {
          outline: 2px solid var(--cg-brand);
          outline-offset: 2px;
        }
        .cg-options {
          margin-top: 22px;
        }

        /* ---- preview ---- */
        .cg-checker {
          background-color: #ffffff;
          background-image: linear-gradient(45deg, #d9dce1 25%, transparent 25%, transparent 75%, #d9dce1 75%),
            linear-gradient(45deg, #d9dce1 25%, transparent 25%, transparent 75%, #d9dce1 75%);
          background-size: 16px 16px;
          background-position: 0 0, 8px 8px;
        }
        .cg-bg-light {
          background: #ffffff;
        }
        .cg-bg-dark {
          background: #0f1115;
        }
        .cg-stage {
          display: flex;
          justify-content: center;
          align-items: center;
          padding: 16px;
          border: 1px solid var(--cg-border);
          border-radius: 14px;
        }
        .cg-box {
          max-width: 100%;
          border-radius: 10px;
          box-shadow: 0 18px 40px -18px rgba(0, 0, 0, 0.45);
          transition: width 0.2s ease;
        }

        /* ---- stop bar ---- */
        .cg-bar {
          margin-top: 18px;
          padding: 0 12px;
        }
        .cg-bar-track {
          position: relative;
          height: 34px;
          border: 1px solid var(--cg-border);
          border-radius: 9px;
          cursor: copy;
        }
        .cg-bar-fill {
          position: absolute;
          inset: 0;
          border-radius: 8px;
        }
        .cg-handle {
          position: absolute;
          top: 50%;
          width: 22px;
          height: 46px;
          margin-left: -11px;
          padding: 0;
          border: 3px solid #fff;
          border-radius: 9px;
          background: #fff;
          box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.3), 0 4px 10px rgba(0, 0, 0, 0.25);
          transform: translateY(-50%);
          cursor: grab;
          touch-action: none;
          overflow: hidden;
        }
        .cg-handle:active {
          cursor: grabbing;
        }
        .cg-handle.is-active {
          z-index: 2;
          box-shadow: 0 0 0 2px var(--cg-brand), 0 6px 14px rgba(0, 0, 0, 0.3);
        }
        .cg-handle-in {
          display: block;
          width: 100%;
          height: 100%;
          border-radius: 5px;
          overflow: hidden;
        }
        .cg-handle-in i {
          display: block;
          width: 100%;
          height: 100%;
        }
        .cg-bar-scale {
          display: flex;
          justify-content: space-between;
          margin-top: 14px;
          font-size: 11px;
          color: var(--cg-muted);
        }

        /* ---- code ---- */
        .cg-code {
          margin: 0;
          max-height: 280px;
          padding: 14px 16px;
          overflow: auto;
          border: 1px solid var(--cg-border);
          border-radius: 12px;
          background: var(--cg-code);
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 12.5px;
          line-height: 1.7;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }
        .cg-code-foot {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 4px 18px;
          margin-top: 12px;
        }
        .cg-code-foot .cg-hint {
          margin: 0;
        }

        /* ---- export ---- */
        .cg-export-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 0 16px;
        }
        .cg-export-grid .cg-field {
          margin-top: 0;
          margin-bottom: 16px;
        }
        .cg-wh {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
          align-items: center;
          gap: 8px;
        }
        .cg-pos-side .cg-wh {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }

        /* ---- settings ---- */
        .cg-angle {
          display: flex;
          align-items: center;
          gap: 18px;
        }
        .cg-angle-side {
          flex: 1 1 auto;
          display: flex;
          flex-direction: column;
          gap: 12px;
          min-width: 0;
        }
        .cg-dial {
          position: relative;
          flex: none;
          width: 92px;
          height: 92px;
          border: 1px solid var(--cg-border);
          border-radius: 50%;
          background: var(--cg-input);
          box-shadow: inset 0 2px 8px rgba(0, 0, 0, 0.07);
          cursor: pointer;
          touch-action: none;
        }
        .cg-dial::before {
          content: "";
          position: absolute;
          inset: 4px;
          border-radius: 50%;
          background: repeating-conic-gradient(from -1deg, var(--cg-muted) 0 2deg, transparent 2deg 45deg);
          -webkit-mask: radial-gradient(circle, transparent 66%, #000 67%);
          mask: radial-gradient(circle, transparent 66%, #000 67%);
          opacity: 0.55;
        }
        .cg-dial-needle {
          position: absolute;
          inset: 0;
          pointer-events: none;
        }
        .cg-dial-needle::before {
          content: "";
          position: absolute;
          left: 50%;
          top: 14px;
          bottom: 50%;
          width: 3px;
          margin-left: -1.5px;
          border-radius: 2px;
          background: linear-gradient(var(--cg-brand), var(--cg-brand-d));
        }
        .cg-dial-needle::after {
          content: "";
          position: absolute;
          left: 50%;
          top: 50%;
          width: 10px;
          height: 10px;
          margin: -5px 0 0 -5px;
          border-radius: 50%;
          background: var(--cg-brand-d);
        }
        .cg-dial-knob {
          position: absolute;
          left: 50%;
          top: 7px;
          width: 14px;
          height: 14px;
          margin-left: -7px;
          border: 3px solid var(--cg-brand);
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
        }
        .cg-row2 {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 0 14px;
        }
        .cg-pos {
          display: grid;
          grid-template-columns: 150px minmax(0, 1fr);
          gap: 14px;
        }
        .cg-pos-side {
          display: flex;
          flex-direction: column;
          gap: 12px;
          min-width: 0;
        }
        .cg-pad {
          position: relative;
          height: 112px;
          border: 1px solid var(--cg-border);
          border-radius: 10px;
          background-color: var(--cg-code);
          background-image: linear-gradient(var(--cg-border) 1px, transparent 1px),
            linear-gradient(90deg, var(--cg-border) 1px, transparent 1px);
          background-size: 25% 25%;
          cursor: crosshair;
          touch-action: none;
        }
        .cg-pad-dot {
          position: absolute;
          width: 18px;
          height: 18px;
          margin: -9px 0 0 -9px;
          border: 3px solid #fff;
          border-radius: 50%;
          background: var(--cg-brand);
          box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.3), 0 3px 8px rgba(0, 0, 0, 0.3);
          pointer-events: none;
        }

        /* ---- stops list ---- */
        .cg-stop-tools {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          margin-bottom: 14px;
        }
        .cg-stops {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .cg-stop {
          display: grid;
          grid-template-columns: 38px minmax(0, 1fr) 84px 88px 32px;
          grid-template-areas: "sw hex pos opa del";
          align-items: center;
          gap: 6px;
          padding: 7px;
          border: 1px solid transparent;
          border-radius: 12px;
          transition: background 0.15s ease, border-color 0.15s ease;
        }
        .cg-stop.is-active {
          border-color: rgba(255, 90, 31, 0.5);
          background: var(--cg-brand-soft);
        }
        .cg-st-sw {
          grid-area: sw;
        }
        .cg-st-hex {
          grid-area: hex;
          min-width: 0;
        }
        .cg-st-pos {
          grid-area: pos;
          min-width: 0;
        }
        .cg-st-opa {
          grid-area: opa;
          min-width: 0;
        }
        .cg-st-del {
          grid-area: del;
        }
        .cg-swatch {
          position: relative;
          display: block;
          width: 38px;
          height: 38px;
          border: 1px solid var(--cg-border);
          border-radius: 9px;
          overflow: hidden;
        }
        .cg-swatch i {
          position: absolute;
          inset: 0;
        }
        .cg-swatch input {
          position: absolute;
          inset: -8px;
          width: calc(100% + 16px);
          height: calc(100% + 16px);
          padding: 0;
          border: 0;
          opacity: 0;
          cursor: pointer;
        }

        /* ---- presets / saved ---- */
        .cg-presets {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
          gap: 12px;
        }
        .cg-preset {
          display: block;
          width: 100%;
          min-width: 0;
          padding: 6px;
          border: 1px solid var(--cg-border);
          border-radius: 12px;
          background: var(--cg-card);
          color: inherit;
          text-align: left;
          cursor: pointer;
          transition: border-color 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease;
        }
        .cg-preset:hover {
          border-color: var(--cg-brand);
          transform: translateY(-2px);
          box-shadow: 0 10px 20px -12px rgba(230, 74, 20, 0.55);
        }
        .cg-preset-sw {
          position: relative;
          display: block;
          height: 74px;
          border-radius: 8px;
          overflow: hidden;
        }
        .cg-preset-sw > span {
          position: absolute;
          inset: 0;
        }
        .cg-preset-name {
          display: block;
          margin-top: 8px;
          padding: 0 2px 2px;
          font-size: 12.5px;
          font-weight: 700;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .cg-saved {
          position: relative;
        }
        .cg-saved-x {
          position: absolute;
          top: 12px;
          right: 12px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 26px;
          height: 26px;
          padding: 0;
          border: 0;
          border-radius: 50%;
          background: rgba(17, 24, 39, 0.78);
          color: #fff;
          cursor: pointer;
          opacity: 0;
          transition: opacity 0.15s ease, background 0.15s ease;
        }
        .cg-saved-x svg {
          width: 13px;
          height: 13px;
        }
        .cg-saved:hover .cg-saved-x,
        .cg-saved-x:focus-visible {
          opacity: 1;
        }
        .cg-saved-x:hover {
          background: #dc4444;
        }

        /* ---- toast ---- */
        .cg-toast {
          position: fixed;
          left: 50%;
          bottom: 24px;
          z-index: 9999;
          display: inline-flex;
          align-items: center;
          gap: 8px;
          max-width: calc(100vw - 32px);
          padding: 11px 18px;
          border-radius: 999px;
          background: #111827;
          color: #fff;
          font-size: 13px;
          font-weight: 650;
          box-shadow: 0 14px 34px -10px rgba(0, 0, 0, 0.5);
          transform: translateX(-50%);
          animation: cg-pop 0.2s ease;
        }
        .cg-toast svg {
          width: 15px;
          height: 15px;
          color: #4ade80;
        }
        .cg-toast.err {
          background: #b42318;
        }
        @keyframes cg-pop {
          from {
            opacity: 0;
            transform: translate(-50%, 8px);
          }
          to {
            opacity: 1;
            transform: translate(-50%, 0);
          }
        }

        /* ---- responsive ---- */
        @media (max-width: 1020px) {
          .cg-grid {
            grid-template-columns: minmax(0, 1fr);
          }
        }
        @media (max-width: 640px) {
          .cg-card {
            padding: 16px;
            border-radius: 14px;
          }
          .cg-export-grid,
          .cg-row2 {
            grid-template-columns: minmax(0, 1fr);
          }
          .cg-row2 .cg-field + .cg-field {
            margin-top: 20px;
          }
          .cg-pos {
            grid-template-columns: minmax(0, 1fr);
          }
          .cg-angle {
            flex-direction: column;
            align-items: stretch;
          }
          .cg-dial {
            align-self: center;
          }
          .cg-stage {
            padding: 10px;
          }
          .cg-divider {
            display: none;
          }
          .cg-presets {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }
        @media (max-width: 520px) {
          .cg-stop {
            grid-template-columns: 38px minmax(0, 1fr) minmax(0, 1fr) 32px;
            grid-template-areas:
              "sw hex hex del"
              "pos pos opa opa";
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .cg *,
          .cg *::before,
          .cg *::after {
            transition: none !important;
            animation: none !important;
          }
        }
      `}</style>
    </div>
  );
}