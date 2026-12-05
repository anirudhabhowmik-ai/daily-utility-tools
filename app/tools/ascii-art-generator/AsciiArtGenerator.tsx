"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Types, presets and defaults                                         */
/* ------------------------------------------------------------------ */

type OutputMode = "ramp" | "braille";
type Theme = "paper" | "terminal" | "midnight";
type Transparent = "white" | "black";
type Align = "left" | "center" | "right";
type SourceTab = "image" | "text";

type Settings = {
  mode: OutputMode; width: number; aspect: number; chars: string; invert: boolean; dither: boolean;
  brightness: number; contrast: number; gamma: number; sharpen: number; auto: boolean; threshold: number;
  transparent: Transparent; color: boolean; theme: Theme; fit: boolean; fontSize: number; trim: boolean;
};
type TextSettings = { text: string; font: string; bold: boolean; align: Align };

const CLASSIC = "@%#*+=-:. ";
const DETAILED = "$@B%8&WM#*oahkbdpqwmZO0QLCJUYXzcvunxrjft/\\|()1{}[]?-_+~<>i!lI;:,\"^`'. ";
const RAMPS: Array<{ id: string; label: string; chars: string }> = [
  { id: "classic", label: "Classic", chars: CLASSIC },
  { id: "detailed", label: "Detailed (70 levels)", chars: DETAILED },
  { id: "blocks", label: "Blocks", chars: "█▓▒░ " },
  { id: "minimal", label: "Minimal", chars: "#*:. " },
  { id: "bold", label: "Bold and simple", chars: "@#. " },
];

const DEFAULTS: Settings = {
  mode: "ramp", width: 100, aspect: 0.52, chars: CLASSIC, invert: false, dither: false,
  brightness: 0, contrast: 0, gamma: 1, sharpen: 0, auto: false, threshold: 0.5,
  transparent: "white", color: false, theme: "paper", fit: true, fontSize: 8, trim: true,
};
const TEXT_DEFAULTS: TextSettings = { text: "", font: "sans", bold: true, align: "center" };

const FONTS: Array<{ id: string; label: string; css: string }> = [
  { id: "sans", label: "Sans serif", css: 'system-ui, "Segoe UI", Arial, sans-serif' },
  { id: "serif", label: "Serif", css: 'Georgia, "Times New Roman", serif' },
  { id: "display", label: "Heavy display", css: 'Impact, Haettenschweiler, "Arial Black", sans-serif' },
  { id: "mono", label: "Monospace", css: 'ui-monospace, Menlo, Consolas, monospace' },
  { id: "script", label: "Handwriting", css: '"Brush Script MT", "Segoe Script", cursive' },
];

const THEMES: Record<Theme, { label: string; bg: string; fg: string }> = {
  paper: { label: "Paper", bg: "#fbfaf7", fg: "#1b1b1b" },
  terminal: { label: "Terminal", bg: "#0b140d", fg: "#39ff6a" },
  midnight: { label: "Midnight", bg: "#12141a", fg: "#e8e8ee" },
};

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_PIXELS = 100_000_000;
const MAX_ROWS = 400;
const MAX_TEXT = 2000;
const MAX_TEXT_LINES = 40;
const SIZE_PRESETS = [{ label: "Small", value: 60 }, { label: "Medium", value: 100 }, { label: "Large", value: 160 }, { label: "Extra large", value: 240 }];
const STORAGE_KEY = "ascii-art-pro:v2";

/* ------------------------------------------------------------------ */
/* Pure image-to-art engine                                            */
/* ------------------------------------------------------------------ */

type Art = { grid: string[][]; cols: number; rows: number; colors: Uint8ClampedArray | null };

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

const sharpenField = (v: Float32Array, w: number, h: number, amount: number) => {
  const out = new Float32Array(v.length);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        const yy = Math.min(h - 1, Math.max(0, y + dy));
        for (let dx = -1; dx <= 1; dx += 1) sum += v[yy * w + Math.min(w - 1, Math.max(0, x + dx))];
      }
      const i = y * w + x;
      out[i] = v[i] + amount * (v[i] - sum / 9);
    }
  }
  return out;
};

const toneField = (v: Float32Array, s: Pick<Settings, "auto" | "contrast" | "brightness" | "gamma">) => {
  let lo = 0;
  let hi = 1;
  if (s.auto) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < v.length; i += 1) hist[Math.min(255, Math.floor(clamp01(v[i]) * 255.999))] += 1;
    const cut = v.length * 0.02;
    let acc = 0;
    let loBin = 0;
    for (let b = 0; b < 256; b += 1) { acc += hist[b]; if (acc >= cut) { loBin = b; break; } }
    acc = 0;
    let hiBin = 255;
    for (let b = 255; b >= 0; b -= 1) { acc += hist[b]; if (acc >= cut) { hiBin = b; break; } }
    lo = loBin / 255;
    hi = hiBin / 255;
  }
  const factor = s.contrast >= 0 ? 1 + s.contrast / 50 : 1 + s.contrast / 100;
  const shift = s.brightness / 200;
  const exponent = 1 / Math.max(0.05, s.gamma);
  for (let i = 0; i < v.length; i += 1) {
    let x = clamp01(v[i]);
    if (s.auto && hi - lo > 0.02) x = (x - lo) / (hi - lo);
    x = clamp01((clamp01(x) - 0.5) * factor + 0.5 + shift);
    v[i] = exponent === 1 ? x : Math.pow(x, exponent);
  }
};

/** Floyd–Steinberg error diffusion into the pixels that have not been visited yet. */
const spreadError = (v: Float32Array, w: number, h: number, x: number, y: number, err: number) => {
  if (x + 1 < w) v[y * w + x + 1] += err * (7 / 16);
  if (y + 1 < h) {
    if (x > 0) v[(y + 1) * w + x - 1] += err * (3 / 16);
    v[(y + 1) * w + x] += err * (5 / 16);
    if (x + 1 < w) v[(y + 1) * w + x + 1] += err * (1 / 16);
  }
};

const BRAILLE_LEFT = [0x01, 0x02, 0x04, 0x40];
const BRAILLE_RIGHT = [0x08, 0x10, 0x20, 0x80];

/** Turns RGBA pixels into art. Pixel grid is cols x rows for characters, or (2 x cols) by (4 x rows) for braille. */
const artFromPixels = (data: ArrayLike<number>, cols: number, rows: number, s: Settings): Art => {
  const braille = s.mode === "braille";
  const pw = braille ? cols * 2 : cols;
  const ph = braille ? rows * 4 : rows;
  const n = pw * ph;
  const bg = s.transparent === "black" ? 0 : 255;
  let v = new Float32Array(n);
  const rgb = s.color ? new Float32Array(n * 3) : null;
  for (let i = 0; i < n; i += 1) {
    const a = data[i * 4 + 3] / 255;
    const r = bg * (1 - a) + data[i * 4] * a;
    const g = bg * (1 - a) + data[i * 4 + 1] * a;
    const b = bg * (1 - a) + data[i * 4 + 2] * a;
    v[i] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    if (rgb) { rgb[i * 3] = r; rgb[i * 3 + 1] = g; rgb[i * 3 + 2] = b; }
  }
  if (s.sharpen > 0) v = sharpenField(v, pw, ph, (s.sharpen / 100) * 2);
  toneField(v, s);
  if (s.invert) for (let i = 0; i < n; i += 1) v[i] = 1 - v[i];

  const grid: string[][] = [];
  if (!braille) {
    const ramp = Array.from(s.chars);
    const levels = ramp.length;
    for (let y = 0; y < ph; y += 1) {
      const row: string[] = [];
      for (let x = 0; x < pw; x += 1) {
        const i = y * pw + x;
        const old = clamp01(v[i]);
        let index: number;
        if (s.dither) {
          index = Math.round(old * (levels - 1));
          spreadError(v, pw, ph, x, y, old - index / (levels - 1));
        } else {
          index = Math.min(levels - 1, Math.floor(old * levels));
        }
        row.push(ramp[index]);
      }
      grid.push(row);
    }
  } else {
    const shift = 0.5 - s.threshold;
    const on = new Uint8Array(n);
    for (let y = 0; y < ph; y += 1) {
      for (let x = 0; x < pw; x += 1) {
        const i = y * pw + x;
        const old = v[i] + shift;
        const dot = old < 0.5;
        on[i] = dot ? 1 : 0;
        if (s.dither) spreadError(v, pw, ph, x, y, old - (dot ? 0 : 1));
      }
    }
    for (let cy = 0; cy < rows; cy += 1) {
      const row: string[] = [];
      for (let cx = 0; cx < cols; cx += 1) {
        let bits = 0;
        for (let dy = 0; dy < 4; dy += 1) {
          if (on[(cy * 4 + dy) * pw + cx * 2]) bits |= BRAILLE_LEFT[dy];
          if (on[(cy * 4 + dy) * pw + cx * 2 + 1]) bits |= BRAILLE_RIGHT[dy];
        }
        row.push(String.fromCharCode(0x2800 + bits));
      }
      grid.push(row);
    }
  }

  let colors: Uint8ClampedArray | null = null;
  if (rgb) {
    colors = new Uint8ClampedArray(cols * rows * 3);
    const bw = braille ? 2 : 1;
    const bh = braille ? 4 : 1;
    for (let cy = 0; cy < rows; cy += 1) {
      for (let cx = 0; cx < cols; cx += 1) {
        let r = 0; let g = 0; let b = 0;
        for (let dy = 0; dy < bh; dy += 1) {
          for (let dx = 0; dx < bw; dx += 1) {
            const i = ((cy * bh + dy) * pw + cx * bw + dx) * 3;
            r += rgb[i]; g += rgb[i + 1]; b += rgb[i + 2];
          }
        }
        const o = (cy * cols + cx) * 3;
        const count = bw * bh;
        colors[o] = r / count; colors[o + 1] = g / count; colors[o + 2] = b / count;
      }
    }
  }
  return { grid, cols, rows, colors };
};

const gridSize = (sw: number, sh: number, s: Settings) => ({
  cols: s.width,
  rows: Math.max(1, Math.min(MAX_ROWS, Math.round(s.width * (sh / sw) * s.aspect))),
});

const makeCanvas = (w: number, h: number) => {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Your browser could not create a drawing canvas.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
};

/** Halves the image repeatedly before the final draw, which avoids the jagged look of one huge downscale. */
const downscale = (src: CanvasImageSource, sw: number, sh: number, pw: number, ph: number) => {
  let current: CanvasImageSource = src;
  let cw = sw;
  let ch = sh;
  while (cw / 2 >= pw && ch / 2 >= ph) {
    const nw = Math.max(pw, Math.floor(cw / 2));
    const nh = Math.max(ph, Math.floor(ch / 2));
    const step = makeCanvas(nw, nh);
    step.ctx.drawImage(current, 0, 0, nw, nh);
    current = step.canvas;
    cw = nw;
    ch = nh;
  }
  const last = makeCanvas(pw, ph);
  last.ctx.drawImage(current, 0, 0, pw, ph);
  return last.ctx.getImageData(0, 0, pw, ph).data;
};

const buildArt = (src: CanvasImageSource, sw: number, sh: number, s: Settings): Art => {
  const { cols, rows } = gridSize(sw, sh, s);
  const braille = s.mode === "braille";
  const data = downscale(src, sw, sh, braille ? cols * 2 : cols, braille ? rows * 4 : rows);
  return artFromPixels(data, cols, rows, s);
};

const renderTextSource = (t: TextSettings): HTMLCanvasElement => {
  const lines = t.text.split(/\r\n?|\n/);
  const family = FONTS.find((f) => f.id === t.font)?.css ?? FONTS[0].css;
  const weight = t.bold ? "700" : "400";
  const probe = makeCanvas(1, 1).ctx;
  const widthAt = (size: number) => {
    probe.font = `${weight} ${size}px ${family}`;
    return Math.max(1, ...lines.map((line) => probe.measureText(line).width));
  };
  let size = 120;
  let widest = widthAt(size);
  if (widest > 3000) { size = Math.max(8, Math.floor((size * 3000) / widest)); widest = widthAt(size); }
  const lineHeight = Math.ceil(size * 1.2);
  const pad = 24;
  const { canvas, ctx } = makeCanvas(Math.ceil(widest + pad * 2), Math.min(4000, lines.length * lineHeight + pad * 2));
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000";
  ctx.font = `${weight} ${size}px ${family}`;
  ctx.textBaseline = "top";
  ctx.textAlign = t.align;
  const x = t.align === "left" ? pad : t.align === "center" ? canvas.width / 2 : canvas.width - pad;
  lines.forEach((line, i) => ctx.fillText(line, x, pad + i * lineHeight));
  return canvas;
};

/** Draws the art onto a canvas using a fixed cell grid, for the colour preview and PNG export. */
const paintArt = (canvas: HTMLCanvasElement, art: Art, o: { cellW: number; fontPx: number; aspect: number; fg: string; bg: string; color: boolean; dpr: number }) => {
  const cellH = o.cellW / o.aspect;
  const w = art.cols * o.cellW;
  const h = art.rows * cellH;
  const dpr = Math.max(1, Math.min(o.dpr, 16000 / Math.max(w, h)));
  canvas.width = Math.max(1, Math.round(w * dpr));
  canvas.height = Math.max(1, Math.round(h * dpr));
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;
  const ctx = canvas.getContext("2d");
  if (!ctx) return false;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = o.bg;
  ctx.fillRect(0, 0, w, h);
  ctx.font = `${o.fontPx}px ${MONO}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const useColor = o.color && art.colors;
  for (let y = 0; y < art.rows; y += 1) {
    for (let x = 0; x < art.cols; x += 1) {
      const ch = art.grid[y][x];
      if (ch === " " || ch === "\u2800") continue;
      if (useColor && art.colors) {
        const i = (y * art.cols + x) * 3;
        ctx.fillStyle = `rgb(${art.colors[i]},${art.colors[i + 1]},${art.colors[i + 2]})`;
      } else ctx.fillStyle = o.fg;
      ctx.fillText(ch, x * o.cellW + o.cellW / 2, y * cellH + cellH / 2);
    }
  }
  return true;
};

/* ------------------------------------------------------------------ */
/* Image loading helpers                                               */
/* ------------------------------------------------------------------ */

type Source = { bitmap: ImageBitmap; name: string; w: number; h: number; bytes: number; thumb: string };

const decodeViaImage = async (file: File): Promise<ImageBitmap> => {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const { canvas, ctx } = makeCanvas(img.naturalWidth || 512, img.naturalHeight || 512);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await createImageBitmap(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
};

const makeThumb = (b: ImageBitmap) => {
  const k = Math.min(1, 160 / Math.max(b.width, b.height));
  const { canvas, ctx } = makeCanvas(Math.max(1, Math.round(b.width * k)), Math.max(1, Math.round(b.height * k)));
  ctx.drawImage(b, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
};

const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

type Stored = { tab: SourceTab; s: Settings; t: TextSettings };
const num = (v: unknown, min: number, max: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const pick = <T extends string>(v: unknown, allowed: readonly T[], d: T): T => (allowed.includes(v as T) ? (v as T) : d);
const sanitizeSettings = (raw: unknown): Settings => {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const chars = typeof r.chars === "string" && Array.from(r.chars).length >= 2 && Array.from(r.chars).length <= 96 ? r.chars : DEFAULTS.chars;
  return {
    mode: pick(r.mode, ["ramp", "braille"] as const, DEFAULTS.mode),
    width: Math.round(num(r.width, 20, 300, DEFAULTS.width)),
    aspect: num(r.aspect, 0.3, 1, DEFAULTS.aspect),
    chars,
    invert: bool(r.invert, DEFAULTS.invert), dither: bool(r.dither, DEFAULTS.dither),
    brightness: num(r.brightness, -100, 100, 0), contrast: num(r.contrast, -100, 100, 0),
    gamma: num(r.gamma, 0.3, 3, 1), sharpen: num(r.sharpen, 0, 100, 0), auto: bool(r.auto, false),
    threshold: num(r.threshold, 0.1, 0.9, 0.5),
    transparent: pick(r.transparent, ["white", "black"] as const, DEFAULTS.transparent),
    color: bool(r.color, false), theme: pick(r.theme, ["paper", "terminal", "midnight"] as const, DEFAULTS.theme),
    fit: bool(r.fit, true), fontSize: Math.round(num(r.fontSize, 4, 20, DEFAULTS.fontSize)), trim: bool(r.trim, true),
  };
};
const sanitizeText = (raw: unknown): TextSettings => {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    text: typeof r.text === "string" ? r.text.slice(0, MAX_TEXT) : "",
    font: FONTS.some((f) => f.id === r.font) ? (r.font as string) : TEXT_DEFAULTS.font,
    bold: bool(r.bold, true),
    align: pick(r.align, ["left", "center", "right"] as const, TEXT_DEFAULTS.align),
  };
};

/* ------------------------------------------------------------------ */
/* Small stable control (defined at module level so it never remounts) */
/* ------------------------------------------------------------------ */

function Range({ label, value, min, max, step = 1, onChange, format }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string }) {
  return (
    <label className="asc-field">
      <span className="asc-lab"><b>{label}</b><output>{format ? format(value) : value}</output></span>
      <input className="asc-range" type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function AsciiArtGenerator() {
  const [tab, setTab] = useState<SourceTab>("image");
  const [s, setS] = useState<Settings>(DEFAULTS);
  const [t, setT] = useState<TextSettings>(TEXT_DEFAULTS);
  const [source, setSource] = useState<Source | null>(null);
  const [art, setArt] = useState<Art | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dragging, setDragging] = useState(false);
  const [ready, setReady] = useState(false);
  const [ratio, setRatio] = useState(0.6);
  const [stageWidth, setStageWidth] = useState(0);

  const bitmapRef = useRef<ImageBitmap | null>(null);
  const loadToken = useRef(0);
  const runToken = useRef(0);
  const fileInput = useRef<HTMLInputElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => setS((prev) => ({ ...prev, [key]: value }));

  const say = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(""), 2600);
  }, []);

  /* Restore settings after mount (no image is stored). */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<Stored>;
        setS(sanitizeSettings(saved.s));
        setT(sanitizeText(saved.t));
        if (saved.tab === "image" || saved.tab === "text") setTab(saved.tab);
      }
    } catch {
      /* storage unavailable: the tool still works */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      const data: Stored = { tab, s, t };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      /* ignore */
    }
  }, [ready, tab, s, t]);

  useEffect(() => () => {
    bitmapRef.current?.close();
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
  }, []);

  /* Measure real monospace cell width so the preview and PNG match the chosen character shape. */
  useEffect(() => {
    try {
      const { ctx } = makeCanvas(4, 4);
      ctx.font = `100px ${MONO}`;
      const m = ctx.measureText("M").width / 100;
      const b = s.mode === "braille" ? ctx.measureText("\u28FF").width / 100 : 0;
      const value = Math.max(m, b);
      if (value > 0.2 && value < 1.2) setRatio(value);
    } catch {
      /* keep the default */
    }
  }, [s.mode]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const box = entries[0]?.contentRect;
      if (box) setStageWidth(box.width);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  /* Image loading */
  const adopt = useCallback((bitmap: ImageBitmap, name: string, bytes: number) => {
    bitmapRef.current?.close();
    bitmapRef.current = bitmap;
    setSource({ bitmap, name, w: bitmap.width, h: bitmap.height, bytes, thumb: makeThumb(bitmap) });
  }, []);

  const loadFile = useCallback(async (file: File) => {
    const token = (loadToken.current += 1);
    setError("");
    if (!file.type.startsWith("image/")) { setError("That file is not an image. Choose a PNG, JPG, GIF, WebP, BMP or SVG file."); return; }
    if (file.size > MAX_BYTES) { setError("Choose an image smaller than 20 MB."); return; }
    try {
      let bitmap: ImageBitmap;
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: "from-image" } as unknown as ImageBitmapOptions);
      } catch {
        bitmap = await decodeViaImage(file);
      }
      if (token !== loadToken.current) { bitmap.close(); return; }
      if (bitmap.width * bitmap.height > MAX_PIXELS) { bitmap.close(); setError("The image is larger than the 100-megapixel processing limit."); return; }
      adopt(bitmap, file.name, file.size);
      setTab("image");
    } catch {
      setError("This image could not be read. Try saving it as a PNG or JPG first.");
    }
  }, [adopt]);

  const loadSample = async () => {
    setError("");
    try {
      const { canvas, ctx } = makeCanvas(640, 640);
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, 640, 640);
      const g = ctx.createRadialGradient(250, 240, 20, 320, 320, 300);
      g.addColorStop(0, "#fff3b0"); g.addColorStop(0.35, "#ff7a2f"); g.addColorStop(0.75, "#c2310b"); g.addColorStop(1, "#2a0d05");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(320, 320, 290, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.92)";
      ctx.font = "800 150px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("ASCII", 320, 330);
      const bitmap = await createImageBitmap(canvas);
      adopt(bitmap, "sample.png", 0);
      setTab("image");
    } catch {
      setError("The sample image could not be created in this browser.");
    }
  };

  const removeSource = () => {
    loadToken.current += 1;
    bitmapRef.current?.close();
    bitmapRef.current = null;
    setSource(null);
    setArt(null);
  };

  /* Paste an image from the clipboard */
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select")) return;
      const item = Array.from(e.clipboardData?.items ?? []).find((i) => i.kind === "file" && i.type.startsWith("image/"));
      const file = item?.getAsFile();
      if (file) { e.preventDefault(); void loadFile(file); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [loadFile]);

  /* Generation (debounced, ignores stale runs) */
  const rampError = useMemo(() => {
    if (s.mode !== "ramp") return "";
    const count = Array.from(s.chars).length;
    return count < 2 ? "Use at least 2 characters in the brightness ramp." : count > 96 ? "Use no more than 96 characters in the brightness ramp." : "";
  }, [s.mode, s.chars]);

  const textProblem = useMemo(() => {
    if (tab !== "text") return "";
    if (!t.text.trim()) return "";
    if (t.text.length > MAX_TEXT || t.text.split(/\r\n?|\n/).length > MAX_TEXT_LINES) return `Enter up to ${MAX_TEXT.toLocaleString("en-US")} characters across no more than ${MAX_TEXT_LINES} lines.`;
    return "";
  }, [tab, t.text]);

  useEffect(() => {
    if (!ready) return;
    const hasInput = tab === "image" ? Boolean(source) : Boolean(t.text.trim()) && !textProblem;
    if (!hasInput || rampError) { runToken.current += 1; setArt(null); setBusy(false); return; }
    const id = (runToken.current += 1);
    setBusy(true);
    const timer = setTimeout(() => {
      try {
        let result: Art;
        if (tab === "image" && source) {
          result = buildArt(source.bitmap, source.w, source.h, s);
        } else {
          const canvas = renderTextSource(t);
          result = buildArt(canvas, canvas.width, canvas.height, s);
        }
        if (id === runToken.current) { setArt(result); setError(""); }
      } catch (caught) {
        if (id === runToken.current) { setArt(null); setError(caught instanceof Error ? caught.message : "The art could not be created."); }
      } finally {
        if (id === runToken.current) setBusy(false);
      }
    }, 90);
    return () => clearTimeout(timer);
  }, [ready, tab, source, s, t, rampError, textProblem]);

  /* Preview sizing */
  const theme = THEMES[s.theme];
  const fontPx = useMemo(() => {
    if (!art) return s.fontSize;
    if (!s.fit) return s.fontSize;
    const available = Math.max(120, stageWidth - 32);
    return Math.max(3, Math.min(20, Math.floor((available / (art.cols * ratio)) * 10) / 10));
  }, [art, s.fit, s.fontSize, stageWidth, ratio]);
  const cellW = fontPx * ratio;

  useEffect(() => {
    if (!art || !s.color || !canvasRef.current) return;
    paintArt(canvasRef.current, art, { cellW, fontPx, aspect: s.aspect, fg: theme.fg, bg: theme.bg, color: true, dpr: window.devicePixelRatio || 1 });
  }, [art, s.color, s.aspect, cellW, fontPx, theme]);

  const outText = useMemo(
    () => (art ? art.grid.map((row) => { const line = row.join(""); return s.trim ? line.replace(/ +$/, "") : line; }).join("\n") : ""),
    [art, s.trim]
  );
  const outBytes = useMemo(() => (outText ? new TextEncoder().encode(outText).length : 0), [outText]);

  /* Actions */
  const copy = async () => {
    if (!outText) return;
    try {
      await navigator.clipboard.writeText(outText);
      say("Copied ASCII art.");
    } catch {
      try {
        const area = document.createElement("textarea");
        area.value = outText;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const done = document.execCommand("copy");
        document.body.removeChild(area);
        say(done ? "Copied ASCII art." : "Clipboard access is blocked. Select the art and copy it manually.");
      } catch {
        say("Clipboard access is blocked. Select the art and copy it manually.");
      }
    }
  };

  const saveBlob = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadTxt = () => { if (outText) saveBlob(new Blob([`${outText}\n`], { type: "text/plain;charset=utf-8" }), "ascii-art.txt"); };

  const downloadPng = () => {
    if (!art) return;
    try {
      const px = Math.max(6, Math.min(18, Math.floor(12000 / (art.cols * ratio))));
      const canvas = document.createElement("canvas");
      const ok = paintArt(canvas, art, { cellW: px * ratio, fontPx: px, aspect: s.aspect, fg: theme.fg, bg: theme.bg, color: s.color, dpr: 1 });
      if (!ok) throw new Error("canvas");
      canvas.toBlob((blob) => {
        if (blob) { saveBlob(blob, "ascii-art.png"); say("PNG saved."); }
        else say("The PNG could not be created in this browser.");
      }, "image/png");
    } catch {
      say("The PNG could not be created in this browser.");
    }
  };

  const reset = () => {
    setS(DEFAULTS);
    setT(TEXT_DEFAULTS);
    setTab("image");
    removeSource();
    setError("");
    setNotice("");
  };

  const rampId = RAMPS.find((r) => r.chars === s.chars)?.id ?? "custom";
  const size = art ? `${art.cols} × ${art.rows} characters, ${(art.cols * art.rows).toLocaleString("en-US")} total, ${formatBytes(outBytes)}` : "";
  const message = error || rampError || textProblem;

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void loadFile(file);
  };

  return (
    <ToolShell title="ASCII Art Generator" wide onReset={reset}>
      <style>{CSS}</style>
      <div className="asc">
        <header className="asc-head">
          <div>
            <h2>Turn pictures and words into text art</h2>
            <p>Convert an image or short text into characters or braille dots, tune the tone, preview it live, then copy it or save a TXT or PNG. Nothing leaves your browser.</p>
          </div>
          <span className="asc-badge">Runs locally</span>
        </header>

        <div className="asc-layout">
          {/* ---------------- Source ---------------- */}
          <section className="asc-panel asc-source" aria-labelledby="asc-src">
            <h3 id="asc-src">Source</h3>
            <div className="asc-seg" role="radiogroup" aria-label="Source type">
              {([["image", "Image"], ["text", "Text"]] as const).map(([id, label]) => (
                <button key={id} type="button" role="radio" aria-checked={tab === id} className={`asc-seg-btn${tab === id ? " is-active" : ""}`} onClick={() => { setTab(id); setError(""); }}>{label}</button>
              ))}
            </div>

            {tab === "image" ? (
              <>
                <input
                  ref={fileInput}
                  className="asc-hidden"
                  type="file"
                  accept="image/*"
                  tabIndex={-1}
                  onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (f) void loadFile(f); }}
                />
                {source ? (
                  <div className="asc-file">
                    <div className="asc-thumb"><img src={source.thumb} alt="Source image preview" /></div>
                    <div className="asc-file-info">
                      <b title={source.name}>{source.name}</b>
                      <span>{source.w} × {source.h} pixels{source.bytes ? `, ${formatBytes(source.bytes)}` : ""}</span>
                      <div className="asc-row">
                        <button type="button" className="asc-btn" onClick={() => fileInput.current?.click()}>Replace</button>
                        <button type="button" className="asc-btn" onClick={removeSource}>Remove</button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    className={`asc-drop${dragging ? " is-over" : ""}`}
                    role="button"
                    tabIndex={0}
                    aria-label="Choose an image, or drop one here"
                    onClick={() => fileInput.current?.click()}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileInput.current?.click(); } }}
                    onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={onDrop}
                  >
                    <strong>Drop an image here</strong>
                    <span>or click to choose a file. You can also paste one with Ctrl+V. PNG, JPG, GIF, WebP, BMP and SVG, up to 20 MB.</span>
                  </div>
                )}
                {!source && <button type="button" className="asc-btn" onClick={() => void loadSample()}>Try a sample image</button>}
                <label className="asc-field">
                  <span className="asc-lab"><b>Transparent areas</b></span>
                  <select className="asc-input" value={s.transparent} onChange={(e) => set("transparent", e.target.value as Transparent)}>
                    <option value="white">Treat as white</option>
                    <option value="black">Treat as black</option>
                  </select>
                </label>
              </>
            ) : (
              <>
                <label className="asc-field">
                  <span className="asc-lab"><b>Text</b><output>{t.text.length} / {MAX_TEXT}</output></span>
                  <textarea className="asc-input asc-area" rows={4} maxLength={MAX_TEXT} value={t.text} onChange={(e) => setT({ ...t, text: e.target.value })} placeholder="Type a short heading or phrase" spellCheck={false} />
                </label>
                <div className="asc-two">
                  <label className="asc-field">
                    <span className="asc-lab"><b>Font</b></span>
                    <select className="asc-input" value={t.font} onChange={(e) => setT({ ...t, font: e.target.value })}>
                      {FONTS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
                    </select>
                  </label>
                  <label className="asc-field">
                    <span className="asc-lab"><b>Alignment</b></span>
                    <select className="asc-input" value={t.align} onChange={(e) => setT({ ...t, align: e.target.value as Align })}>
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                    </select>
                  </label>
                </div>
                <label className="asc-check"><input type="checkbox" checked={t.bold} onChange={(e) => setT({ ...t, bold: e.target.checked })} /><span>Bold letters (clearer at small sizes)</span></label>
                <p className="asc-hint">Text is drawn on your device first, then converted. Heavy fonts and larger widths give the cleanest result.</p>
              </>
            )}
          </section>

          {/* ---------------- Preview ---------------- */}
          <section className="asc-view" aria-labelledby="asc-out">
            <div className="asc-view-head">
              <div>
                <h3 id="asc-out">Preview</h3>
                <p className="asc-stat" aria-live="polite">{busy ? "Updating" : size || "Add an image or text to see the art."}</p>
              </div>
              <div className="asc-row">
                <button type="button" className="asc-btn is-primary" disabled={!outText} onClick={() => void copy()}>Copy art</button>
                <button type="button" className="asc-btn is-light" disabled={!outText} onClick={downloadTxt}>Download TXT</button>
                <button type="button" className="asc-btn is-light" disabled={!art} onClick={downloadPng}>Download PNG</button>
              </div>
            </div>

            <div ref={stageRef} className={`asc-stage${s.fit ? "" : " is-scroll"}${busy ? " is-busy" : ""}`} style={{ background: theme.bg, color: theme.fg }}>
              {art ? (
                s.color ? (
                  <canvas ref={canvasRef} className="asc-canvas" role="img" aria-label="Colour ASCII art preview" />
                ) : (
                  <pre className="asc-pre" style={{ fontSize: `${fontPx}px`, lineHeight: `${cellW / s.aspect}px` }} aria-label="ASCII art">{outText}</pre>
                )
              ) : (
                <div className="asc-empty">
                  <strong>{tab === "image" ? "Your art appears here" : "Type some text to begin"}</strong>
                  <span>{tab === "image" ? "Drop an image on the left, or try the sample image." : "Short phrases in heavy fonts work best."}</span>
                </div>
              )}
            </div>
            <p className="asc-notice" role="status">{notice}</p>
            {message && <p className="asc-error" role="alert">{message}</p>}
          </section>

          {/* ---------------- Style ---------------- */}
          <section className="asc-panel asc-style" aria-labelledby="asc-sty">
            <h3 id="asc-sty">Style</h3>

            <div className="asc-field">
              <span className="asc-lab"><b>Output</b></span>
              <div className="asc-seg" role="radiogroup" aria-label="Output type">
                {([["ramp", "Characters"], ["braille", "Braille dots"]] as const).map(([id, label]) => (
                  <button key={id} type="button" role="radio" aria-checked={s.mode === id} className={`asc-seg-btn${s.mode === id ? " is-active" : ""}`} onClick={() => set("mode", id)}>{label}</button>
                ))}
              </div>
              <em className="asc-fine">{s.mode === "braille" ? "Braille packs 8 dots into each character for about 4 times the detail." : "Characters are chosen by how bright each pixel is."}</em>
            </div>

            <Range label="Width" value={s.width} min={20} max={300} onChange={(v) => set("width", v)} format={(v) => `${v} characters`} />
            <div className="asc-chips" aria-label="Width presets">
              {SIZE_PRESETS.map((p) => <button key={p.value} type="button" className={`asc-chip${s.width === p.value ? " is-active" : ""}`} onClick={() => set("width", p.value)}>{p.label}</button>)}
            </div>
            <Range label="Character shape" value={s.aspect} min={0.3} max={1} step={0.01} onChange={(v) => set("aspect", v)} format={(v) => `${v.toFixed(2)} wide per tall`} />
            <em className="asc-fine">If pasted art looks stretched, nudge this. Most fonts sit between 0.45 and 0.6.</em>

            {s.mode === "ramp" ? (
              <>
                <label className="asc-field">
                  <span className="asc-lab"><b>Character set</b></span>
                  <select className="asc-input" value={rampId} onChange={(e) => { const r = RAMPS.find((x) => x.id === e.target.value); if (r) set("chars", r.chars); }}>
                    {RAMPS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
                    {rampId === "custom" && <option value="custom">Custom</option>}
                  </select>
                </label>
                <label className="asc-field">
                  <span className="asc-lab"><b>Characters, dark to light</b><output>{Array.from(s.chars).length}</output></span>
                  <input className="asc-input asc-code" value={s.chars} onChange={(e) => set("chars", e.target.value)} spellCheck={false} autoComplete="off" aria-invalid={Boolean(rampError)} />
                </label>
              </>
            ) : (
              <Range label="Dot threshold" value={s.threshold} min={0.1} max={0.9} step={0.01} onChange={(v) => set("threshold", v)} format={(v) => v.toFixed(2)} />
            )}

            <div className="asc-split" />
            <Range label="Brightness" value={s.brightness} min={-100} max={100} onChange={(v) => set("brightness", v)} />
            <Range label="Contrast" value={s.contrast} min={-100} max={100} onChange={(v) => set("contrast", v)} />
            <Range label="Midtones" value={s.gamma} min={0.3} max={3} step={0.05} onChange={(v) => set("gamma", v)} format={(v) => v.toFixed(2)} />
            <Range label="Detail boost" value={s.sharpen} min={0} max={100} onChange={(v) => set("sharpen", v)} />

            <div className="asc-checks">
              <label className="asc-check"><input type="checkbox" checked={s.auto} onChange={(e) => set("auto", e.target.checked)} /><span>Auto contrast</span></label>
              <label className="asc-check"><input type="checkbox" checked={s.dither} onChange={(e) => set("dither", e.target.checked)} /><span>Dithering for smoother shading</span></label>
              <label className="asc-check"><input type="checkbox" checked={s.invert} onChange={(e) => set("invert", e.target.checked)} /><span>Reverse brightness mapping</span></label>
              <label className="asc-check"><input type="checkbox" checked={s.trim} onChange={(e) => set("trim", e.target.checked)} /><span>Trim trailing spaces when copying</span></label>
            </div>

            <div className="asc-split" />
            <div className="asc-field">
              <span className="asc-lab"><b>Preview background</b></span>
              <div className="asc-seg is-three" role="radiogroup" aria-label="Preview background">
                {(Object.keys(THEMES) as Theme[]).map((id) => (
                  <button key={id} type="button" role="radio" aria-checked={s.theme === id} className={`asc-seg-btn${s.theme === id ? " is-active" : ""}`} onClick={() => set("theme", id)}>{THEMES[id].label}</button>
                ))}
              </div>
              <em className="asc-fine">On a dark background, switch on “Reverse brightness mapping” so bright areas use the heavier characters.</em>
            </div>
            <div className="asc-checks">
              <label className="asc-check"><input type="checkbox" checked={s.color} onChange={(e) => set("color", e.target.checked)} /><span>Colour (preview and PNG only; copied text stays plain)</span></label>
              <label className="asc-check"><input type="checkbox" checked={s.fit} onChange={(e) => set("fit", e.target.checked)} /><span>Fit preview to the panel width</span></label>
            </div>
            {!s.fit && <Range label="Preview text size" value={s.fontSize} min={4} max={20} onChange={(v) => set("fontSize", v)} format={(v) => `${v}px`} />}

            <button type="button" className="asc-btn" onClick={() => setS({ ...DEFAULTS, mode: s.mode, theme: s.theme })}>Reset style</button>
          </section>
        </div>

        <section className="asc-panel" aria-labelledby="asc-tips">
          <details className="asc-details">
            <summary id="asc-tips">Tips for better results</summary>
            <ul className="asc-tips">
              <li>Paste the art into a monospace font such as Consolas, Menlo or Courier. Proportional fonts break the alignment.</li>
              <li>Photos with a clear subject and a plain background work best. Raise contrast or turn on auto contrast for flat images.</li>
              <li>Use Detailed characters at 160 or more columns for photos, and Bold and simple at 60 for logos.</li>
              <li>Braille dots give the sharpest result but need a font with braille glyphs. Most modern systems have one.</li>
              <li>Dithering adds the look of shading with few characters, and works well with Minimal and braille.</li>
            </ul>
          </details>
        </section>
      </div>
    </ToolShell>
  );
}

/* ------------------------------------------------------------------ */
/* Styles (scoped under .asc, adaptive to the surrounding theme)       */
/* ------------------------------------------------------------------ */

const CSS = `
.asc{--accent:#ff5a1f;--accent-strong:#e64a14;--accent-ink:#7a2406;--surface:rgba(128,128,128,.07);--line:rgba(128,128,128,.28);--soft:rgba(128,128,128,.14);
  --surface:color-mix(in srgb,currentColor 5%,transparent);--line:color-mix(in srgb,currentColor 16%,transparent);--soft:color-mix(in srgb,currentColor 9%,transparent);
  display:grid;gap:18px;color:inherit;max-width:1100px;margin:0 auto}
.asc *{box-sizing:border-box}
.asc h2,.asc h3,.asc p,.asc ul{margin:0}
.asc ul{padding:0;list-style:none}
.asc button,.asc select,.asc input,.asc textarea{font:inherit;color:inherit}
.asc :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.asc-hidden{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}

.asc-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
.asc-head h2{font-size:clamp(1.35rem,2.4vw,1.75rem);font-weight:700;letter-spacing:-.02em;line-height:1.15}
.asc-head p{margin-top:6px;opacity:.7;max-width:70ch;line-height:1.5}
.asc-badge{flex:none;padding:5px 12px;border-radius:999px;border:1px solid var(--accent-strong);color:var(--accent-strong);font-size:.8rem;font-weight:600}

.asc-layout{display:grid;grid-template-columns:minmax(300px,380px) minmax(0,1fr);grid-template-areas:"source view" "style view";gap:18px;align-items:start}
.asc-source{grid-area:source}
.asc-style{grid-area:style}
.asc-view{grid-area:view;position:sticky;top:12px;border:1px solid var(--line);border-radius:14px;padding:18px;background:var(--surface);display:grid;gap:12px;min-width:0}

.asc-panel{border:1px solid var(--line);border-radius:14px;padding:18px;background:var(--surface);display:grid;gap:12px;align-content:start;min-width:0}
.asc-panel h3,.asc-view h3{font-size:1.05rem;font-weight:650}
.asc-hint{font-size:.82rem;opacity:.7;line-height:1.45}
.asc-fine{font-style:normal;font-size:.78rem;font-weight:400;opacity:.62;line-height:1.4}
.asc-split{height:1px;background:var(--line);margin:2px 0}
.asc-row{display:flex;flex-wrap:wrap;gap:8px}
.asc-two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}

.asc-seg{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));border:1px solid var(--line);border-radius:12px;padding:3px;gap:3px}
.asc-seg.is-three{grid-template-columns:repeat(3,minmax(0,1fr))}
.asc-seg-btn{padding:8px 6px;border:0;border-radius:9px;background:transparent;cursor:pointer;font-size:.88rem;font-weight:550;transition:background .15s}
.asc-seg-btn:hover{background:var(--soft)}
.asc-seg-btn.is-active{background:var(--accent-strong);color:#fff;font-weight:700}

.asc-field{display:grid;gap:6px;font-size:.88rem;min-width:0;align-content:start}
.asc-lab{display:flex;justify-content:space-between;gap:10px;align-items:baseline}
.asc-lab b{font-weight:600}
.asc-lab output{font-size:.82rem;opacity:.7;font-variant-numeric:tabular-nums}
.asc-input{width:100%;min-height:42px;padding:8px 12px;border:1px solid var(--line);border-radius:10px;background:transparent;transition:border-color .15s,box-shadow .15s}
.asc-input:hover{border-color:color-mix(in srgb,currentColor 35%,transparent)}
.asc-input:focus{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 25%,transparent);outline:none}
.asc-input option{background:Canvas;color:CanvasText}
.asc-area{resize:vertical;min-height:92px;line-height:1.4}
.asc-code{font-family:${MONO};letter-spacing:.04em}
.asc-range{width:100%;accent-color:var(--accent);height:22px;margin:0;cursor:pointer}

.asc-check{display:flex;align-items:flex-start;gap:8px;font-size:.88rem;font-weight:500;cursor:pointer;line-height:1.35}
.asc-check input{width:18px;height:18px;margin-top:1px;accent-color:var(--accent);flex:none}
.asc-checks{display:grid;gap:8px}

.asc-chips{display:flex;flex-wrap:wrap;gap:8px}
.asc-chip{padding:5px 12px;border:1px solid var(--line);border-radius:999px;background:transparent;cursor:pointer;font-size:.84rem;transition:background .15s,border-color .15s}
.asc-chip:hover{background:var(--soft);border-color:var(--accent)}
.asc-chip.is-active{border-color:var(--accent-strong);color:var(--accent-strong);font-weight:650}

.asc-btn{padding:8px 14px;min-height:40px;border:1px solid var(--line);border-radius:10px;background:transparent;cursor:pointer;font-weight:550;transition:background .15s,border-color .15s,opacity .15s}
.asc-btn:hover:not(:disabled){background:var(--soft);border-color:var(--accent)}
.asc-btn:disabled{opacity:.45;cursor:not-allowed}
.asc-btn.is-primary{background:var(--accent-strong);border-color:var(--accent-strong);color:#fff;font-weight:650}
.asc-btn.is-primary:hover:not(:disabled){background:var(--accent);border-color:var(--accent)}

.asc-drop{display:grid;gap:6px;justify-items:center;text-align:center;padding:26px 16px;border:2px dashed var(--line);border-radius:14px;cursor:pointer;transition:border-color .15s,background .15s}
.asc-drop strong{font-size:1rem}
.asc-drop span{font-size:.84rem;opacity:.7;line-height:1.45;max-width:30ch}
.asc-drop:hover,.asc-drop.is-over{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 8%,transparent)}
.asc-file{display:grid;grid-template-columns:96px minmax(0,1fr);gap:14px;align-items:center}
.asc-thumb{width:96px;height:96px;border-radius:10px;border:1px solid var(--line);display:grid;place-items:center;overflow:hidden;
  background:repeating-conic-gradient(rgba(128,128,128,.25) 0% 25%,transparent 0% 50%) 50%/16px 16px}
.asc-thumb img{max-width:100%;max-height:100%;display:block}
.asc-file-info{display:grid;gap:6px;min-width:0}
.asc-file-info b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.asc-file-info span{font-size:.82rem;opacity:.7}

.asc-view-head{display:flex;flex-wrap:wrap;gap:10px 14px;justify-content:space-between;align-items:flex-start}
.asc-stat{font-size:.84rem;opacity:.7;margin-top:2px;min-height:1.2em;font-variant-numeric:tabular-nums}
.asc-stage{border-radius:12px;border:1px solid var(--line);padding:16px;min-height:260px;transition:opacity .15s}
.asc-stage.is-scroll{overflow:auto}
.asc-stage.is-busy{opacity:.75}
.asc-pre{margin:0;font-family:${MONO};white-space:pre;font-variant-ligatures:none;letter-spacing:0;color:inherit;background:transparent;border:0;padding:0;overflow:visible}
.asc-canvas{display:block;max-width:none}
.asc-empty{display:grid;gap:6px;justify-items:center;text-align:center;min-height:228px;align-content:center;opacity:.75}
.asc-empty span{font-size:.88rem;max-width:36ch;line-height:1.45}
.asc-notice{min-height:1.3em;font-size:.88rem;font-weight:600;color:var(--accent-strong)}
.asc-error{padding:10px 12px;border-radius:10px;border:1px solid rgba(220,38,38,.5);background:rgba(220,38,38,.1);color:#dc2626;font-size:.9rem;line-height:1.45}

.asc-details summary{cursor:pointer;font-weight:650;font-size:1.05rem;padding:2px 0}
.asc-tips{display:grid;gap:8px;line-height:1.5;font-size:.92rem;margin-top:14px}
.asc-tips li{padding-left:16px;position:relative}
.asc-tips li::before{content:"";position:absolute;left:0;top:.6em;width:6px;height:6px;border-radius:50%;background:var(--accent)}

@media (max-width:900px){
  .asc-layout{grid-template-columns:1fr;grid-template-areas:"source" "view" "style"}
  .asc-view{position:static}
  .asc-head{flex-direction:column}
}
@media (max-width:480px){
  .asc-file{grid-template-columns:72px minmax(0,1fr)}
  .asc-thumb{width:72px;height:72px}
  .asc-two{grid-template-columns:1fr}
}
@media (prefers-reduced-motion:reduce){.asc *{transition:none!important}}
`;