"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";
import ToolShell from "../ToolShell";

/* ───────────────────────── Types & constants ───────────────────────── */

type Swatch = { id: string; r: number; g: number; b: number; a: number }; // a: 0-255
type Raw = Omit<Swatch, "id">;
type Extracted = { r: number; g: number; b: number; share: number };
type ExportFmt = "css" | "scss" | "json" | "tailwind";
type Zoom = "fit" | 1 | 2 | 4 | 8;
type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };

const MAX_FILE = 100 * 1024 * 1024;
const MAX_PIXELS = 40000000;
const PALETTE_MAX = 64;
const SIZES = [1, 3, 5, 11];
const ZOOMS: Zoom[] = ["fit", 1, 2, 4, 8];
const HARMONIES = [
  { name: "Complementary", hues: [180] },
  { name: "Analogous", hues: [-30, 30] },
  { name: "Triadic", hues: [120, 240] },
  { name: "Split complementary", hues: [150, 210] },
];
const EXPORTS: [ExportFmt, string, string][] = [["css", "CSS", "css"], ["scss", "SCSS", "scss"], ["json", "JSON", "json"], ["tailwind", "Tailwind", "js"]];

/* ───────────────────────── Color math ───────────────────────── */

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const h2 = (v: number) => v.toString(16).padStart(2, "0").toUpperCase();
const hex = (c: Raw) => `#${h2(c.r)}${h2(c.g)}${h2(c.b)}`;
const hex8 = (c: Raw) => `${hex(c)}${h2(c.a)}`;
const alphaOf = (c: Raw) => Number((c.a / 255).toFixed(3));
const makeSwatch = (c: Raw): Swatch => ({ ...c, id: hex8(c) });

function rgbToHsl(r: number, g: number, b: number) {
  const R = r / 255; const G = g / 255; const B = b / 255;
  const max = Math.max(R, G, B); const min = Math.min(R, G, B); const d = max - min;
  let h = 0;
  if (d) { if (max === R) h = ((G - B) / d) % 6; else if (max === G) h = (B - R) / d + 2; else h = (R - G) / d + 4; }
  h = Math.round(h * 60); if (h < 0) h += 360;
  const l = (max + min) / 2; const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0;
  return { h, s: Math.round(s * 100), l: Math.round(l * 100) };
}
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hh = ((h % 360) + 360) % 360; const ss = s / 100; const ll = l / 100;
  const k = (n: number) => (n + hh / 30) % 12; const a = ss * Math.min(ll, 1 - ll);
  const f = (n: number) => ll - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(255 * f(0)), Math.round(255 * f(8)), Math.round(255 * f(4))];
}
function rgbToHsv(r: number, g: number, b: number) {
  const max = Math.max(r, g, b) / 255; const min = Math.min(r, g, b) / 255; const d = max - min;
  const hsl = rgbToHsl(r, g, b);
  return { h: hsl.h, s: Math.round((max ? d / max : 0) * 100), v: Math.round(max * 100) };
}
function rgbToCmyk(r: number, g: number, b: number) {
  const R = r / 255; const G = g / 255; const B = b / 255; const k = 1 - Math.max(R, G, B);
  if (k >= 1) return { c: 0, m: 0, y: 0, k: 100 };
  return { c: Math.round(((1 - R - k) / (1 - k)) * 100), m: Math.round(((1 - G - k) / (1 - k)) * 100), y: Math.round(((1 - B - k) / (1 - k)) * 100), k: Math.round(k * 100) };
}
const lin = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); };
function luminance(c: Raw) { return 0.2126729 * lin(c.r) + 0.7151522 * lin(c.g) + 0.072175 * lin(c.b); }
function rgbToLab(r: number, g: number, b: number) {
  const R = lin(r); const G = lin(g); const B = lin(b);
  const X = (R * 0.4124564 + G * 0.3575761 + B * 0.1804375) / 0.95047; const Y = R * 0.2126729 + G * 0.7151522 + B * 0.072175; const Z = (R * 0.0193339 + G * 0.119192 + B * 0.9503041) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return { l: 116 * f(Y) - 16, a: 500 * (f(X) - f(Y)), b: 200 * (f(Y) - f(Z)) };
}
function contrastWith(c: Raw) {
  const L = luminance(c);
  return { white: 1.05 / (L + 0.05), black: (L + 0.05) / 0.05 };
}
const textOn = (c: Raw) => { const k = contrastWith(c); return k.white >= k.black ? "#ffffff" : "#0f172a"; };
function grade(ratio: number) { return ratio >= 7 ? "AAA" : ratio >= 4.5 ? "AA" : ratio >= 3 ? "AA Large" : "Fail"; }

function formatRows(c: Raw): [string, string][] {
  const hsl = rgbToHsl(c.r, c.g, c.b); const hsv = rgbToHsv(c.r, c.g, c.b); const cmyk = rgbToCmyk(c.r, c.g, c.b); const lab = rgbToLab(c.r, c.g, c.b);
  return [
    ["HEX", hex(c)],
    ["HEX + alpha", hex8(c)],
    ["RGB", `rgb(${c.r}, ${c.g}, ${c.b})`],
    ["RGBA", `rgba(${c.r}, ${c.g}, ${c.b}, ${alphaOf(c)})`],
    ["HSL", `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)`],
    ["HSV", `hsv(${hsv.h}, ${hsv.s}%, ${hsv.v}%)`],
    ["CMYK", `cmyk(${cmyk.c}%, ${cmyk.m}%, ${cmyk.y}%, ${cmyk.k}%)`],
    ["LAB", `lab(${lab.l.toFixed(1)} ${lab.a.toFixed(1)} ${lab.b.toFixed(1)})`],
  ];
}

/** k-means (seeded k-means++ start) on a downsampled copy of the image. */
function extractPalette(src: HTMLCanvasElement, k: number): Extracted[] {
  const sc = Math.min(1, 160 / Math.max(src.width, src.height));
  const w = Math.max(1, Math.round(src.width * sc)); const h = Math.max(1, Math.round(src.height * sc));
  const tmp = document.createElement("canvas"); tmp.width = w; tmp.height = h;
  const tc = tmp.getContext("2d", { willReadFrequently: true }); if (!tc) return [];
  tc.imageSmoothingQuality = "high"; tc.drawImage(src, 0, 0, w, h);
  const d = tc.getImageData(0, 0, w, h).data; const list: number[] = [];
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] >= 128) list.push(d[i], d[i + 1], d[i + 2]);
  const n = list.length / 3; if (!n) return [];
  const pts = Float64Array.from(list); const kk = Math.min(k, n);
  let seed = 1234567; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const centers = new Float64Array(kk * 3); const dist = new Float64Array(n).fill(Infinity);
  const setCenter = (c: number, i: number) => {
    centers[c * 3] = pts[i * 3]; centers[c * 3 + 1] = pts[i * 3 + 1]; centers[c * 3 + 2] = pts[i * 3 + 2];
    for (let p = 0; p < n; p++) { const dr = pts[p * 3] - pts[i * 3]; const dg = pts[p * 3 + 1] - pts[i * 3 + 1]; const db = pts[p * 3 + 2] - pts[i * 3 + 2]; const dd = dr * dr + dg * dg + db * db; if (dd < dist[p]) dist[p] = dd; }
  };
  setCenter(0, Math.floor(rnd() * n));
  for (let c = 1; c < kk; c++) {
    let total = 0; for (let p = 0; p < n; p++) total += dist[p];
    let target = rnd() * total; let pick = n - 1;
    for (let p = 0; p < n; p++) { target -= dist[p]; if (target <= 0) { pick = p; break; } }
    setCenter(c, pick);
  }
  const counts = new Int32Array(kk);
  for (let iter = 0; iter < 12; iter++) {
    const sums = new Float64Array(kk * 3); counts.fill(0);
    for (let p = 0; p < n; p++) {
      let best = 0; let bd = Infinity;
      for (let c = 0; c < kk; c++) { const dr = pts[p * 3] - centers[c * 3]; const dg = pts[p * 3 + 1] - centers[c * 3 + 1]; const db = pts[p * 3 + 2] - centers[c * 3 + 2]; const dd = dr * dr + dg * dg + db * db; if (dd < bd) { bd = dd; best = c; } }
      sums[best * 3] += pts[p * 3]; sums[best * 3 + 1] += pts[p * 3 + 1]; sums[best * 3 + 2] += pts[p * 3 + 2]; counts[best]++;
    }
    for (let c = 0; c < kk; c++) if (counts[c]) { centers[c * 3] = sums[c * 3] / counts[c]; centers[c * 3 + 1] = sums[c * 3 + 1] / counts[c]; centers[c * 3 + 2] = sums[c * 3 + 2] / counts[c]; }
  }
  const out: Extracted[] = [];
  for (let c = 0; c < kk; c++) if (counts[c]) out.push({ r: Math.round(centers[c * 3]), g: Math.round(centers[c * 3 + 1]), b: Math.round(centers[c * 3 + 2]), share: counts[c] / n });
  return out.sort((a, b) => b.share - a.share);
}

function buildExport(list: Swatch[], fmt: ExportFmt, prefixRaw: string) {
  const prefix = prefixRaw.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "color";
  const name = (i: number) => `${prefix}-${String(i + 1).padStart(2, "0")}`;
  const val = (c: Swatch) => (c.a < 255 ? `rgba(${c.r}, ${c.g}, ${c.b}, ${alphaOf(c)})` : hex(c));
  if (fmt === "css") return `:root {\n${list.map((c, i) => `  --${name(i)}: ${val(c)};`).join("\n")}\n}\n`;
  if (fmt === "scss") return `${list.map((c, i) => `$${name(i)}: ${val(c)};`).join("\n")}\n`;
  if (fmt === "json") return `${JSON.stringify(list.map((c, i) => { const hsl = rgbToHsl(c.r, c.g, c.b); return { name: name(i), hex: hex(c), rgb: [c.r, c.g, c.b], hsl: [hsl.h, hsl.s, hsl.l], alpha: alphaOf(c) }; }), null, 2)}\n`;
  return `module.exports = {\n  theme: {\n    extend: {\n      colors: {\n${list.map((c, i) => `        "${name(i)}": "${val(c)}",`).join("\n")}\n      },\n    },\n  },\n};\n`;
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function paletteImage(list: Swatch[]): Promise<Blob> {
  const cols = Math.min(8, list.length); const rows = Math.ceil(list.length / cols); const tw = 160; const th = 180;
  const cv = document.createElement("canvas"); cv.width = cols * tw; cv.height = rows * th;
  const ctx = cv.getContext("2d");
  return new Promise((resolve, reject) => {
    if (!ctx) { reject(new Error("Your browser couldn't create an image canvas.")); return; }
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.textAlign = "center"; ctx.font = "600 15px system-ui, sans-serif";
    list.forEach((c, i) => {
      const x = (i % cols) * tw; const y = Math.floor(i / cols) * th;
      ctx.fillStyle = `rgba(${c.r},${c.g},${c.b},${alphaOf(c)})`; ctx.fillRect(x, y, tw, th - 44);
      ctx.fillStyle = "#0f172a"; ctx.fillText(c.a < 255 ? hex8(c) : hex(c), x + tw / 2, y + th - 16);
    });
    cv.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't create the palette image."))), "image/png");
  });
}

const fmtBytes = (n: number) => (n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);

/* ───────────────────────── Component ───────────────────────── */

export default function ImageColorPicker() {
  const [img, setImg] = useState<{ w: number; h: number; name: string; size: number } | null>(null);
  const [error, setError] = useState(""); const [flash, setFlash] = useState("");
  const [selected, setSelected] = useState<Swatch | null>(null);
  const [hover, setHover] = useState<Swatch | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [palette, setPalette] = useState<Swatch[]>([]);
  const [size, setSize] = useState(1); const [autoAdd, setAutoAdd] = useState(true); const [zoom, setZoom] = useState<Zoom>("fit");
  const [extracted, setExtracted] = useState<Extracted[]>([]); const [extractN, setExtractN] = useState(8); const [extracting, setExtracting] = useState(false);
  const [fmt, setFmt] = useState<ExportFmt>("css"); const [prefix, setPrefix] = useState("color");
  const [dragOver, setDragOver] = useState(false); const [loading, setLoading] = useState(false); const [eyeOk, setEyeOk] = useState(false);
  const [box, setBox] = useState({ w: 600, h: 520 });

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loupeRef = useRef<HTMLCanvasElement | null>(null);
  const viewRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const bmpRef = useRef<ImageBitmap | null>(null);
  const flashTimer = useRef<number | undefined>(undefined);
  const hasImg = img !== null;

  const showFlash = useCallback((msg: string) => {
    setFlash(msg); window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(""), 1800);
  }, []);

  useEffect(() => {
    setEyeOk(typeof (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper !== "undefined");
    return () => { window.clearTimeout(flashTimer.current); bmpRef.current?.close(); };
  }, []);

  /* sampling */
  const sampleAt = useCallback((x: number, y: number, area: number): Raw | null => {
    const cv = canvasRef.current; if (!cv || !cv.width) return null;
    const ctx = cv.getContext("2d", { willReadFrequently: true }); if (!ctx) return null;
    const half = (area - 1) / 2;
    const x0 = Math.max(0, x - half); const y0 = Math.max(0, y - half);
    const w = Math.min(cv.width - 1, x + half) - x0 + 1; const h = Math.min(cv.height - 1, y + half) - y0 + 1;
    if (w < 1 || h < 1) return null;
    const d = ctx.getImageData(x0, y0, w, h).data; const n = w * h;
    let A = 0; let R = 0; let G = 0; let B = 0;
    for (let i = 0; i < d.length; i += 4) { const a = d[i + 3]; A += a; R += d[i] * a; G += d[i + 1] * a; B += d[i + 2] * a; }
    if (A === 0) return { r: 0, g: 0, b: 0, a: 0 };
    return { r: Math.round(R / A), g: Math.round(G / A), b: Math.round(B / A), a: Math.round(A / n) };
  }, []);

  /* load */
  const loadFile = useCallback(async (f: File) => {
    setError("");
    if (!(f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|bmp|avif|svg)$/i.test(f.name))) { setError("That file isn't an image. Choose a JPG, PNG, WebP or similar image."); return; }
    if (f.size > MAX_FILE) { setError("Choose an image smaller than 100 MB."); return; }
    setLoading(true);
    try {
      let bmp: ImageBitmap;
      try { bmp = await createImageBitmap(f, { imageOrientation: "from-image" }); } catch { bmp = await createImageBitmap(f); }
      if (bmp.width * bmp.height > MAX_PIXELS) { bmp.close(); setError("This image exceeds the 40-megapixel sampling limit. Choose a smaller image."); return; }
      bmpRef.current?.close(); bmpRef.current = bmp;
      setSelected(null); setHover(null); setExtracted([]); setZoom("fit");
      setImg({ w: bmp.width, h: bmp.height, name: f.name, size: f.size });
    } catch { setError("This browser couldn't open that image. Try a JPG, PNG or WebP file."); }
    finally { setLoading(false); }
  }, []);

  // Draw the decoded bitmap once into the visible canvas, then release it.
  useEffect(() => {
    const bmp = bmpRef.current; const cv = canvasRef.current;
    if (!img || !bmp || !cv) return;
    cv.width = bmp.width; cv.height = bmp.height;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    if (!ctx) { setError("Your browser couldn't read image pixels."); return; }
    ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(bmp, 0, 0);
    bmp.close(); bmpRef.current = null;
    setCursor({ x: Math.floor(cv.width / 2), y: Math.floor(cv.height / 2) });
  }, [img]);

  // Live color under the cursor
  useEffect(() => {
    if (!img || !cursor) { setHover(null); return; }
    const c = sampleAt(cursor.x, cursor.y, size);
    setHover(c ? makeSwatch(c) : null);
  }, [cursor, size, img, sampleAt]);

  // Magnifier
  useEffect(() => {
    const lp = loupeRef.current; const src = canvasRef.current;
    if (!lp || !src || !cursor || !img) return;
    const N = 11; const cell = 12; const S = N * cell; const half = 5;
    lp.width = S; lp.height = S;
    const ctx = lp.getContext("2d"); if (!ctx) return;
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = "#e5e7eb"; ctx.fillRect(0, 0, S, S);
    const sx = Math.max(0, cursor.x - half); const ex = Math.min(src.width, cursor.x + half + 1);
    const sy = Math.max(0, cursor.y - half); const ey = Math.min(src.height, cursor.y + half + 1);
    if (ex > sx && ey > sy) ctx.drawImage(src, sx, sy, ex - sx, ey - sy, (sx - (cursor.x - half)) * cell, (sy - (cursor.y - half)) * cell, (ex - sx) * cell, (ey - sy) * cell);
    ctx.strokeStyle = "rgba(15,23,42,.14)"; ctx.lineWidth = 1; ctx.beginPath();
    for (let i = 1; i < N; i++) { ctx.moveTo(i * cell + 0.5, 0); ctx.lineTo(i * cell + 0.5, S); ctx.moveTo(0, i * cell + 0.5); ctx.lineTo(S, i * cell + 0.5); }
    ctx.stroke();
    const a = Math.min(size, N) * cell; const o = (S - a) / 2;
    ctx.lineWidth = 3; ctx.strokeStyle = "#ffffff"; ctx.strokeRect(o + 1.5, o + 1.5, a - 3, a - 3);
    ctx.lineWidth = 1; ctx.strokeStyle = "#0f172a"; ctx.strokeRect(o + 0.5, o + 0.5, a - 1, a - 1);
  }, [cursor, size, img]);

  // Size of the viewing area (drives the "Fit" zoom)
  useEffect(() => {
    const el = viewRef.current; if (!el) return;
    const update = () => setBox({ w: Math.max(200, Math.floor(el.clientWidth) - 24), h: Math.max(260, Math.round(window.innerHeight * 0.66)) });
    update();
    const ro = new ResizeObserver(update); ro.observe(el);
    window.addEventListener("resize", update);
    return () => { ro.disconnect(); window.removeEventListener("resize", update); };
  }, [hasImg]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.files ?? []).find((x) => x.type.startsWith("image/"));
      if (f) { e.preventDefault(); void loadFile(f); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [loadFile]);

  /* palette */
  const addToPalette = useCallback((c: Swatch) => {
    setPalette((p) => (p.some((x) => x.id === c.id) ? p : [...p, c].slice(-PALETTE_MAX)));
  }, []);
  const commit = useCallback((raw: Raw) => {
    const sw = makeSwatch(raw); setSelected(sw); setError("");
    if (autoAdd) addToPalette(sw);
  }, [autoAdd, addToPalette]);

  /* image interaction */
  const scale = !img ? 1 : zoom === "fit" ? Math.min(box.w / img.w, (box.h - 24) / img.h, 16) : zoom;
  const dispW = img ? Math.max(1, Math.round(img.w * scale)) : 0; const dispH = img ? Math.max(1, Math.round(img.h * scale)) : 0;

  function locate(clientX: number, clientY: number) {
    const cv = canvasRef.current; if (!cv) return null;
    const r = cv.getBoundingClientRect(); if (!r.width || !r.height) return null;
    return { x: clamp(Math.floor(((clientX - r.left) / r.width) * cv.width), 0, cv.width - 1), y: clamp(Math.floor(((clientY - r.top) / r.height) * cv.height), 0, cv.height - 1) };
  }
  function onMove(e: ReactPointerEvent<HTMLCanvasElement>) { const p = locate(e.clientX, e.clientY); if (p) setCursor((c) => (c && c.x === p.x && c.y === p.y ? c : p)); }
  function onPick(e: ReactMouseEvent<HTMLCanvasElement>) {
    const p = locate(e.clientX, e.clientY); if (!p) return;
    setCursor(p);
    const c = sampleAt(p.x, p.y, size);
    if (c) commit(c); else setError("The browser couldn't read this pixel. Try a smaller image.");
  }
  function onKey(e: ReactKeyboardEvent<HTMLCanvasElement>) {
    if (!img || !cursor) return;
    const step = e.shiftKey ? 10 : 1;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); const c = sampleAt(cursor.x, cursor.y, size); if (c) commit(c); return; }
    const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
    const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    setCursor({ x: clamp(cursor.x + dx, 0, img.w - 1), y: clamp(cursor.y + dy, 0, img.h - 1) });
  }

  function onFileInput(e: ChangeEvent<HTMLInputElement>) { const f = e.currentTarget.files?.[0]; if (f) void loadFile(f); e.currentTarget.value = ""; }
  function onDrop(e: DragEvent<HTMLElement>) { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files?.[0]; if (f) void loadFile(f); }

  function removeImage() {
    bmpRef.current?.close(); bmpRef.current = null;
    setImg(null); setCursor(null); setHover(null); setExtracted([]); setError("");
    if (inputRef.current) inputRef.current.value = "";
  }
  function reset() { removeImage(); setSelected(null); setPalette([]); setSize(1); setAutoAdd(true); setZoom("fit"); setFmt("css"); setPrefix("color"); setFlash(""); }

  async function copyText(text: string, label: string) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand("copy"); ta.remove();
      if (!ok) { setError("Couldn't copy to the clipboard. Select the value and copy it manually."); return; }
    }
    setError(""); showFlash(`${label} copied`);
  }

  async function useEyeDropper() {
    const ED = (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper; if (!ED) return;
    try {
      const r = await new ED().open(); const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(r.sRGBHex);
      if (m) commit({ r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16), a: 255 });
    } catch { /* cancelled */ }
  }

  async function runExtract() {
    const cv = canvasRef.current; if (!cv || !img) return;
    setExtracting(true); setError("");
    await new Promise<void>((r) => setTimeout(r, 30));
    try {
      const res = extractPalette(cv, extractN);
      if (!res.length) setError("No visible pixels to analyze. The image may be fully transparent.");
      setExtracted(res);
    } catch { setError("Couldn't analyze this image. Try a smaller one."); }
    finally { setExtracting(false); }
  }
  function addExtracted(e: Extracted) { const sw = makeSwatch({ r: e.r, g: e.g, b: e.b, a: 255 }); addToPalette(sw); showFlash("Added to palette"); }
  function addAllExtracted() { extracted.forEach((e) => addToPalette(makeSwatch({ r: e.r, g: e.g, b: e.b, a: 255 }))); showFlash(`Added ${extracted.length} colors`); }

  const exportText = useMemo(() => (palette.length ? buildExport(palette, fmt, prefix) : ""), [palette, fmt, prefix]);
  function downloadExport() {
    if (!exportText) return; const ext = EXPORTS.find((x) => x[0] === fmt)?.[2] ?? "txt";
    saveBlob(new Blob([exportText], { type: "text/plain;charset=utf-8" }), `image-palette.${ext}`);
  }
  async function downloadImage() {
    if (!palette.length) return;
    try { saveBlob(await paletteImage(palette), "image-palette.png"); } catch (e) { setError(e instanceof Error ? e.message : "Couldn't create the palette image."); }
  }

  const rows = selected ? formatRows(selected) : [];
  const contrast = selected ? contrastWith(selected) : null;
  const harmonies = useMemo(() => {
    if (!selected) return [];
    const hsl = rgbToHsl(selected.r, selected.g, selected.b);
    return HARMONIES.map((hm) => ({ name: hm.name, colors: hm.hues.map((deg) => { const [r, g, b] = hslToRgb(hsl.h + deg, hsl.s, hsl.l); return makeSwatch({ r, g, b, a: 255 }); }) }));
  }, [selected]);

  const seg = <T extends string | number>(label: string, value: T, options: [T, string][], onChange: (v: T) => void) => (
    <div className="cp-seg" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => <button key={String(v)} type="button" role="radio" aria-checked={value === v} className={value === v ? "is-on" : ""} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
  const checker = "conic-gradient(#e2e8f0 25%,#f8fafc 0 50%,#e2e8f0 0 75%,#f8fafc 0) 0 0/12px 12px";

  return (
    <ToolShell title="Image Color Picker" wide onReset={reset}>
      <div className="cp">
        <header className="cp-head">
          <div>
            <h2>Pick exact colors from any image</h2>
            <p>Hover to inspect pixels under a magnifier, click to sample, then copy values, check contrast, build a palette and export it.</p>
          </div>
          <span className="cp-badge">Private: images never leave your browser</span>
        </header>

        <input ref={inputRef} className="cp-hidden" type="file" accept="image/*" onChange={onFileInput} />

        <div className="cp-main">
          {/* Stage */}
          <section className="cp-card cp-stage" aria-label="Image">
            {!hasImg ? (
              <div className={`cp-drop${dragOver ? " is-over" : ""}`} role="button" tabIndex={0}
                onClick={() => inputRef.current?.click()} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inputRef.current?.click(); } }}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={onDrop}>
                <svg width="46" height="46" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m2 22 1-1h3l9-9" /><path d="M3 21v-3l9-9" /><path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z" /></svg>
                <strong>{loading ? "Opening image…" : "Drop an image here"}</strong>
                <span>Click to browse, or paste an image with Ctrl+V.</span>
                <small>Any image up to 100 MB and 40 megapixels. Colors are read as sRGB.</small>
              </div>
            ) : (
              <>
                <div className="cp-filebar">
                  <div className="cp-fileinfo"><strong title={img.name}>{img.name}</strong><span>{img.w} × {img.h} px, {fmtBytes(img.size)}</span></div>
                  <div className="cp-row">
                    <button type="button" className="cp-btn cp-btn-ghost" onClick={() => inputRef.current?.click()}>Replace</button>
                    <button type="button" className="cp-btn cp-btn-ghost" onClick={removeImage}>Remove</button>
                  </div>
                </div>
                <div className="cp-zoombar">
                  <span className="cp-label">Zoom</span>
                  {seg<Zoom>("Zoom", zoom, ZOOMS.map((z) => [z, z === "fit" ? "Fit" : `${z * 100}%`] as [Zoom, string]), setZoom)}
                  <span className="cp-dim">{Math.round(scale * 100)}%</span>
                </div>
              </>
            )}
            <div ref={viewRef} className="cp-view" style={{ display: hasImg ? "block" : "none", maxHeight: box.h }} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
              <div className="cp-stagebox" style={{ width: dispW, height: dispH }}>
                <canvas ref={canvasRef} className="cp-canvas" style={{ width: dispW, height: dispH, imageRendering: scale >= 2 ? "pixelated" : "auto" }}
                  tabIndex={0} aria-label="Image. Move the pointer or use arrow keys to inspect pixels, click or press Enter to sample a color."
                  onPointerMove={onMove} onClick={onPick} onKeyDown={onKey} />
                {cursor && img && (
                  <span className="cp-marker" style={{ left: `${((cursor.x + 0.5) / img.w) * 100}%`, top: `${((cursor.y + 0.5) / img.h) * 100}%` }} aria-hidden="true" />
                )}
              </div>
            </div>
            {hasImg && <p className="cp-hint">Click to sample. Arrow keys move the cursor one pixel (hold Shift for ten), Enter samples.</p>}
          </section>

          {/* Right column */}
          <div className="cp-side">
            <section className="cp-card cp-pad" aria-label="Pixel inspector">
              <h3>Pixel inspector</h3>
              <div className="cp-inspect">
                <div className="cp-loupe" style={{ background: checker }}>
                  {hasImg ? <canvas ref={loupeRef} aria-label="Magnified pixels around the cursor" /> : <span>Load an image to inspect pixels</span>}
                </div>
                <div className="cp-live">
                  {hover ? (
                    <>
                      <span className="cp-chipcolor" style={{ background: `linear-gradient(rgba(${hover.r},${hover.g},${hover.b},${alphaOf(hover)}),rgba(${hover.r},${hover.g},${hover.b},${alphaOf(hover)})), ${checker}` }} />
                      <code>{hex(hover)}</code>
                      <small>rgb({hover.r}, {hover.g}, {hover.b}){hover.a < 255 ? `, ${Math.round((hover.a / 255) * 100)}% opacity` : ""}</small>
                      {cursor && <small>x {cursor.x}, y {cursor.y}</small>}
                    </>
                  ) : <small>Hover over the image to preview a color.</small>}
                </div>
              </div>
              <div className="cp-field"><span className="cp-label">Sample area</span>{seg<number>("Sample area", size, SIZES.map((n) => [n, n === 1 ? "Pixel" : `${n}×${n} avg`] as [number, string]), setSize)}</div>
              <label className="cp-check"><span className="cp-check-text"><strong>Add picks to palette</strong><small>Every click is saved automatically.</small></span><input className="cp-switch" type="checkbox" role="switch" checked={autoAdd} onChange={(e) => setAutoAdd(e.currentTarget.checked)} /></label>
              {eyeOk && <button type="button" className="cp-btn" onClick={() => void useEyeDropper()}>Pick from anywhere on screen</button>}
            </section>

            <section className="cp-card cp-pad" aria-label="Selected color">
              <h3>Selected color</h3>
              {!selected ? <p className="cp-empty">Click the image to pick a color. Its values, contrast and harmonies appear here.</p> : (
                <>
                  <div className="cp-big" style={{ background: `linear-gradient(rgba(${selected.r},${selected.g},${selected.b},${alphaOf(selected)}),rgba(${selected.r},${selected.g},${selected.b},${alphaOf(selected)})), ${checker}`, color: textOn(selected) }}>
                    <strong>{selected.a < 255 ? hex8(selected) : hex(selected)}</strong>
                    <button type="button" className="cp-btn cp-btn-glass" style={{ color: textOn(selected) }} onClick={() => { addToPalette(selected); showFlash("Added to palette"); }} disabled={palette.some((p) => p.id === selected.id)}>
                      {palette.some((p) => p.id === selected.id) ? "In palette" : "Add to palette"}
                    </button>
                  </div>
                  <ul className="cp-values">
                    {rows.map(([label, value]) => (
                      <li key={label}><span>{label}</span><code>{value}</code><button type="button" className="cp-copy" onClick={() => void copyText(value, label)} aria-label={`Copy ${label}`}>Copy</button></li>
                    ))}
                  </ul>
                  {contrast && (
                    <div className="cp-contrast">
                      <div style={{ background: "#fff", color: hex(selected) }}><strong>Aa</strong><span>On white {contrast.white.toFixed(2)}:1</span><em className={grade(contrast.white) === "Fail" ? "is-fail" : ""}>{grade(contrast.white)}</em></div>
                      <div style={{ background: "#000", color: hex(selected) }}><strong>Aa</strong><span>On black {contrast.black.toFixed(2)}:1</span><em className={grade(contrast.black) === "Fail" ? "is-fail" : ""}>{grade(contrast.black)}</em></div>
                    </div>
                  )}
                  <div className="cp-harm">
                    <span className="cp-label">Harmonies (click to add to palette)</span>
                    {harmonies.map((hm) => (
                      <div key={hm.name} className="cp-harm-row">
                        <small>{hm.name}</small>
                        <div>{[selected, ...hm.colors].map((c, i) => (
                          <button key={`${hm.name}-${i}`} type="button" className="cp-dot" style={{ background: hex(c) }} title={hex(c)} aria-label={`Add ${hex(c)} to palette`} onClick={() => { if (i > 0) { addToPalette(c); showFlash("Added to palette"); } }} />
                        ))}</div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </section>
          </div>
        </div>

        {/* Palette */}
        <section className="cp-card cp-pad cp-palette" aria-label="Palette">
          <div className="cp-palette-head">
            <h3>Palette <span className="cp-dim">{palette.length} / {PALETTE_MAX}</span></h3>
            <button type="button" className="cp-btn cp-btn-ghost" disabled={!palette.length} onClick={() => setPalette([])}>Clear palette</button>
          </div>
          {!palette.length ? <p className="cp-empty">Your palette is empty. Pick colors from the image or extract the dominant colors below.</p> : (
            <div className="cp-swatches">
              {palette.map((c) => (
                <div key={c.id} className={`cp-swatch${selected?.id === c.id ? " is-on" : ""}`}>
                  <button type="button" className="cp-swatch-main" onClick={() => setSelected(c)} title={`${hex8(c)} · ${formatRows(c)[2][1]}`}>
                    <span style={{ background: `linear-gradient(rgba(${c.r},${c.g},${c.b},${alphaOf(c)}),rgba(${c.r},${c.g},${c.b},${alphaOf(c)})), ${checker}` }} />
                    <code>{c.a < 255 ? hex8(c) : hex(c)}</code>
                  </button>
                  <button type="button" className="cp-x" aria-label={`Remove ${hex(c)}`} onClick={() => setPalette((p) => p.filter((x) => x.id !== c.id))}>×</button>
                </div>
              ))}
            </div>
          )}

          <div className="cp-split">
            <div className="cp-block">
              <h4>Extract dominant colors</h4>
              <p className="cp-note">Groups similar pixels to find the main colors in the image.</p>
              <div className="cp-row cp-wrap">
                {seg<number>("Number of colors", extractN, [[5, "5"], [8, "8"], [12, "12"]], setExtractN)}
                <button type="button" className="cp-btn cp-btn-primary" disabled={!hasImg || extracting} onClick={() => void runExtract()}>{extracting ? "Analyzing…" : "Extract from image"}</button>
              </div>
              {extracted.length > 0 && (
                <>
                  <div className="cp-extract">
                    {extracted.map((e) => { const c = makeSwatch({ r: e.r, g: e.g, b: e.b, a: 255 }); return (
                      <button key={c.id} type="button" onClick={() => addExtracted(e)} title={`Add ${hex(c)}`}>
                        <span style={{ background: hex(c), color: textOn(c) }}>{(e.share * 100).toFixed(e.share < 0.1 ? 1 : 0)}%</span><code>{hex(c)}</code>
                      </button>
                    ); })}
                  </div>
                  <button type="button" className="cp-btn" onClick={addAllExtracted}>Add all to palette</button>
                </>
              )}
            </div>

            <div className="cp-block">
              <h4>Export palette</h4>
              <div className="cp-row cp-wrap">
                {seg<ExportFmt>("Export format", fmt, EXPORTS.map(([v, l]) => [v, l] as [ExportFmt, string]), setFmt)}
                <input className="cp-input" value={prefix} onChange={(e) => setPrefix(e.currentTarget.value)} aria-label="Color name prefix" placeholder="Name prefix" maxLength={24} />
              </div>
              <pre className="cp-code" tabIndex={0}>{exportText || "Add colors to the palette to see the export here."}</pre>
              <div className="cp-row cp-wrap">
                <button type="button" className="cp-btn" disabled={!palette.length} onClick={() => void copyText(exportText, "Export")}>Copy</button>
                <button type="button" className="cp-btn cp-btn-primary" disabled={!palette.length} onClick={downloadExport}>Download file</button>
                <button type="button" className="cp-btn" disabled={!palette.length} onClick={() => void downloadImage()}>Palette image (PNG)</button>
              </div>
            </div>
          </div>
        </section>

        {(error || flash) && <p className={`cp-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || flash}</p>}

        <style jsx global>{`
          .cp{--ink:#0f172a;--muted:#64748b;--line:#e2e8f0;--soft:#f1f5f9;--accent:#e8541e;--accent-dark:#c2410c;--accent-soft:#fff1ea;display:grid;gap:18px;color:var(--ink);font-size:14px}
          .cp *,.cp *::before,.cp *::after{box-sizing:border-box}
          .cp .cp-head{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap}
          .cp .cp-head h2{margin:0 0 4px;font-size:22px;line-height:1.2;letter-spacing:-.015em}
          .cp .cp-head p{margin:0;max-width:64ch;color:var(--muted);font-size:13.5px;line-height:1.55}
          .cp .cp-badge{padding:7px 12px;border:1px solid #c7ecd6;border-radius:999px;background:#effaf3;color:#166534;font-size:12px;font-weight:600}
          .cp .cp-hidden{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
          .cp .cp-main{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,1fr);gap:18px;align-items:start}
          .cp .cp-side{display:grid;gap:18px;min-width:0}
          .cp .cp-card{border:1px solid var(--line);border-radius:18px;background:#fff;box-shadow:0 1px 2px rgba(15,23,42,.04),0 8px 24px -12px rgba(15,23,42,.12);min-width:0}
          .cp .cp-pad{padding:18px;display:grid;gap:14px}
          .cp .cp-pad h3,.cp .cp-block h4{margin:0;font-size:16px}
          .cp .cp-block h4{font-size:14px}
          .cp .cp-stage{padding:16px;display:grid;gap:12px}
          .cp .cp-drop{display:grid;justify-items:center;gap:8px;min-height:380px;align-content:center;padding:28px 22px;border:1.5px dashed #cbd5e1;border-radius:14px;background:linear-gradient(160deg,#fff7f2,#f8fafc 60%);color:var(--muted);text-align:center;cursor:pointer;transition:border-color .15s,background .15s}
          .cp .cp-drop:hover,.cp .cp-drop:focus-visible,.cp .cp-drop.is-over{border-color:var(--accent);background:linear-gradient(160deg,#ffece2,#fff)}
          .cp .cp-drop svg{color:var(--accent)}
          .cp .cp-drop strong{color:var(--ink);font-size:17px}
          .cp .cp-drop span{max-width:36ch;line-height:1.5}
          .cp .cp-drop small{font-size:12px}
          .cp .cp-filebar{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
          .cp .cp-fileinfo{display:grid;min-width:0}
          .cp .cp-fileinfo strong{max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13.5px}
          .cp .cp-fileinfo span{color:var(--muted);font-size:12px}
          .cp .cp-row{display:flex;gap:8px;align-items:center}
          .cp .cp-wrap{flex-wrap:wrap}
          .cp .cp-zoombar{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
          .cp .cp-label{color:#334155;font-size:12.5px;font-weight:600}
          .cp .cp-dim{color:var(--muted);font-size:12px;font-weight:500}
          .cp .cp-view{overflow:auto;padding:12px;border-radius:14px;background:conic-gradient(#e8edf3 25%,#f6f8fb 0 50%,#e8edf3 0 75%,#f6f8fb 0) 0 0/18px 18px}
          .cp .cp-stagebox{position:relative}
          .cp .cp-view .cp-stagebox{margin:0 auto;box-shadow:0 0 0 1px rgba(15,23,42,.2),0 12px 28px -10px rgba(15,23,42,.35)}
          .cp .cp-canvas{display:block;cursor:crosshair;background:#fff;outline-offset:3px}
          .cp .cp-canvas:focus-visible{outline:2px solid var(--accent)}
          .cp .cp-marker{position:absolute;width:18px;height:18px;margin:-9px 0 0 -9px;border:2px solid #fff;border-radius:50%;box-shadow:0 0 0 1.5px #0f172a,0 2px 6px rgba(0,0,0,.35);pointer-events:none}
          .cp .cp-hint{margin:0;color:var(--muted);font-size:12px;line-height:1.5}
          .cp .cp-seg{display:inline-flex;flex-wrap:wrap;padding:3px;border-radius:11px;background:var(--soft);width:fit-content}
          .cp .cp-seg button{padding:6px 12px;border:0;border-radius:8px;background:none;color:var(--muted);font-size:12.5px;font-weight:600;cursor:pointer}
          .cp .cp-seg button.is-on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(15,23,42,.15)}
          .cp .cp-field{display:grid;gap:8px}
          .cp .cp-inspect{display:grid;grid-template-columns:132px minmax(0,1fr);gap:14px;align-items:center}
          .cp .cp-loupe{display:grid;place-items:center;width:132px;height:132px;border-radius:12px;overflow:hidden;box-shadow:0 0 0 1px var(--line);color:var(--muted);font-size:11.5px;text-align:center;padding:8px}
          .cp .cp-loupe canvas{display:block;width:132px;height:132px;image-rendering:pixelated}
          .cp .cp-live{display:grid;gap:4px;min-width:0}
          .cp .cp-live code{font:700 18px/1.2 ui-monospace,SFMono-Regular,Consolas,monospace}
          .cp .cp-live small{color:var(--muted);font-size:12px;overflow-wrap:anywhere}
          .cp .cp-chipcolor{display:block;width:100%;height:34px;border-radius:9px;box-shadow:0 0 0 1px rgba(15,23,42,.15)}
          .cp .cp-big{display:flex;justify-content:space-between;align-items:flex-end;gap:10px;flex-wrap:wrap;min-height:110px;padding:14px;border-radius:14px;box-shadow:0 0 0 1px rgba(15,23,42,.12)}
          .cp .cp-big strong{font:700 24px/1 ui-monospace,SFMono-Regular,Consolas,monospace;text-shadow:none}
          .cp .cp-values{display:grid;margin:0;padding:0;list-style:none;border:1px solid var(--line);border-radius:12px;overflow:hidden}
          .cp .cp-values li{display:grid;grid-template-columns:86px minmax(0,1fr) auto;gap:10px;align-items:center;padding:8px 10px;border-top:1px solid var(--line)}
          .cp .cp-values li:first-child{border-top:0}
          .cp .cp-values span{color:var(--muted);font-size:12px;font-weight:600}
          .cp .cp-values code{font:12.5px/1.4 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere}
          .cp .cp-copy{padding:4px 10px;border:1px solid var(--line);border-radius:8px;background:#fff;color:#334155;font-size:12px;font-weight:600;cursor:pointer}
          .cp .cp-copy:hover{background:var(--soft)}
          .cp .cp-contrast{display:grid;grid-template-columns:1fr 1fr;gap:10px}
          .cp .cp-contrast div{display:grid;gap:2px;padding:10px 12px;border-radius:12px;box-shadow:0 0 0 1px var(--line)}
          .cp .cp-contrast strong{font-size:22px;line-height:1.1}
          .cp .cp-contrast span{font-size:12px}
          .cp .cp-contrast em{width:fit-content;padding:1px 8px;border-radius:999px;background:rgba(128,128,128,.25);font-size:11.5px;font-style:normal;font-weight:700}
          .cp .cp-contrast em.is-fail{background:#fee4e2;color:#b42318}
          .cp .cp-harm{display:grid;gap:8px}
          .cp .cp-harm-row{display:flex;justify-content:space-between;align-items:center;gap:10px}
          .cp .cp-harm-row small{color:var(--muted);font-size:12px}
          .cp .cp-harm-row div{display:flex;gap:6px}
          .cp .cp-dot{width:28px;height:28px;border:2px solid #fff;border-radius:50%;box-shadow:0 0 0 1px rgba(15,23,42,.25);cursor:pointer}
          .cp .cp-empty{margin:0;padding:18px;border:1px dashed #cbd5e1;border-radius:12px;color:var(--muted);font-size:13px;line-height:1.5;text-align:center}
          .cp .cp-palette-head{display:flex;justify-content:space-between;align-items:center;gap:10px}
          .cp .cp-swatches{display:grid;grid-template-columns:repeat(auto-fill,minmax(118px,1fr));gap:10px}
          .cp .cp-swatch{position:relative;border:1px solid var(--line);border-radius:12px;background:#fff;overflow:hidden}
          .cp .cp-swatch.is-on{border-color:var(--accent);box-shadow:0 0 0 3px rgba(232,84,30,.15)}
          .cp .cp-swatch-main{display:grid;width:100%;padding:0;border:0;background:none;text-align:center;cursor:pointer}
          .cp .cp-swatch-main span{display:block;height:58px}
          .cp .cp-swatch-main code{padding:6px 4px;font:600 12px ui-monospace,SFMono-Regular,Consolas,monospace}
          .cp .cp-x{position:absolute;top:4px;right:4px;width:22px;height:22px;border:0;border-radius:50%;background:rgba(15,23,42,.65);color:#fff;font-size:15px;line-height:1;cursor:pointer;opacity:0;transition:opacity .15s}
          .cp .cp-swatch:hover .cp-x,.cp .cp-x:focus-visible{opacity:1}
          .cp .cp-split{display:grid;grid-template-columns:1fr 1fr;gap:18px;padding-top:6px;border-top:1px solid var(--line)}
          .cp .cp-block{display:grid;gap:12px;align-content:start;min-width:0;padding-top:12px}
          .cp .cp-note{margin:0;color:var(--muted);font-size:12.5px;line-height:1.5}
          .cp .cp-extract{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:8px}
          .cp .cp-extract button{display:grid;gap:4px;padding:0;border:1px solid var(--line);border-radius:10px;background:#fff;overflow:hidden;cursor:pointer}
          .cp .cp-extract span{display:grid;place-items:center;height:44px;font-size:12px;font-weight:700}
          .cp .cp-extract code{padding:0 4px 6px;font:600 11.5px ui-monospace,SFMono-Regular,Consolas,monospace}
          .cp .cp-input{min-height:36px;width:150px;padding:6px 10px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:var(--ink);font-size:13px}
          .cp .cp-code{margin:0;max-height:210px;overflow:auto;padding:12px;border-radius:12px;background:#0f172a;color:#e2e8f0;font:12px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace;white-space:pre}
          .cp .cp-check{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:#fff;cursor:pointer;transition:border-color .15s,background .15s}
          .cp .cp-check:hover{border-color:#cbd5e1;background:#fafbfc}
          .cp .cp-check-text{display:grid;gap:2px;min-width:0}
          .cp .cp-check-text strong{font-size:13px}
          .cp .cp-check-text small{color:var(--muted);font-size:12px;line-height:1.4}
          .cp .cp-switch{-webkit-appearance:none;appearance:none;position:relative;flex:none;width:42px;height:24px;margin:0;padding:0;border:0;border-radius:999px;background:#cbd5e1;cursor:pointer;transition:background .2s}
          .cp .cp-switch::after{content:"";position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(15,23,42,.35);transition:transform .2s}
          .cp .cp-switch:checked{background:var(--accent)}
          .cp .cp-switch:checked::after{transform:translateX(18px)}
          .cp .cp-btn{min-height:38px;padding:8px 14px;border:1px solid #cbd5e1;border-radius:11px;background:#fff;color:var(--ink);font-size:13px;font-weight:700;cursor:pointer;transition:background .15s,transform .1s}
          .cp .cp-btn:hover{background:var(--soft)}
          .cp .cp-btn:active{transform:translateY(1px)}
          .cp .cp-btn:disabled{opacity:.5;cursor:not-allowed}
          .cp .cp-btn-primary{border-color:var(--accent);background:linear-gradient(180deg,#f0652f,#e8541e);color:#fff;box-shadow:0 6px 16px -6px rgba(232,84,30,.6)}
          .cp .cp-btn-primary:hover{background:linear-gradient(180deg,#e8541e,#d94a15)}
          .cp .cp-btn-ghost{border-color:transparent;background:transparent;color:#334155}
          .cp .cp-btn-glass{border-color:currentColor;background:rgba(255,255,255,.18);min-height:34px;padding:6px 12px}
          .cp .cp-btn-glass:hover{background:rgba(255,255,255,.3)}
          .cp .cp-message{margin:0;padding:11px 14px;border:1px solid #c7ecd6;border-radius:12px;background:#effaf3;color:#166534;font-weight:600}
          .cp .cp-message.is-error{border-color:#fecdca;background:#fef3f2;color:#b42318}
          .cp button:focus-visible,.cp .cp-input:focus-visible,.cp .cp-code:focus-visible,.cp .cp-switch:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
          @media (max-width:980px){
            .cp .cp-main,.cp .cp-split{grid-template-columns:minmax(0,1fr)}
          }
          @media (max-width:480px){
            .cp .cp-inspect{grid-template-columns:minmax(0,1fr);justify-items:start}
            .cp .cp-values li{grid-template-columns:70px minmax(0,1fr) auto}
          }
          @media (prefers-reduced-motion:reduce){
            .cp .cp-drop,.cp .cp-btn,.cp .cp-check,.cp .cp-switch,.cp .cp-switch::after,.cp .cp-x{transition:none}
          }
        `}</style>
      </div>
    </ToolShell>
  );
}