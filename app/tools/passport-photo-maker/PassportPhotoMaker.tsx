"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, CSSProperties, DragEvent, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import ToolShell from "../ToolShell";

/* ───────────────────────── Types & constants ───────────────────────── */

type Settings = {
  preset: string; customW: string; customH: string; customUnit: "mm" | "in" | "px"; dpi: number;
  zoom: number; ox: number; oy: number; angle: number; quarter: number; flip: boolean;
  bg: string; replaceBg: boolean; tolerance: number;
  brightness: number; contrast: number; saturation: number; auto: boolean; guides: boolean;
  sheet: boolean; paper: string; copies: number; fill: boolean; margin: number; gap: number; cols: number; cutLines: boolean;
  format: string; quality: number; limitOn: boolean; limitKb: number;
};
type NumKey = "zoom" | "ox" | "oy" | "angle" | "brightness" | "contrast" | "saturation" | "tolerance" | "margin" | "gap";
type BoolKey = "replaceBg" | "auto" | "guides" | "sheet" | "fill" | "cutLines" | "limitOn" | "flip";
type Tab = "size" | "edit" | "bg" | "print" | "export";
type Result = { url: string; bytes: number; type: string; w: number; h: number; dpi: number; sheet: boolean; count: number; mmW: number; mmH: number; name: string; note: string };
type FileInfo = { name: string; size: number; width: number; height: number };

const PRESETS = [
  { id: "35x45", label: "35 × 45 mm", w: 35, h: 45, hint: "UK, EU, Schengen, Australia" },
  { id: "2x2", label: "2 × 2 in", w: 50.8, h: 50.8, hint: "US passport and visa" },
  { id: "33x48", label: "33 × 48 mm", w: 33, h: 48, hint: "China" },
  { id: "50x70", label: "50 × 70 mm", w: 50, h: 70, hint: "Canada" },
  { id: "50x50", label: "50 × 50 mm", w: 50, h: 50, hint: "Square format" },
  { id: "20x25", label: "20 × 25 mm", w: 20, h: 25, hint: "Stamp size" },
];
const PAPERS = [
  { id: "auto", label: "Fit sheet to photos", w: 0, h: 0 },
  { id: "4x6", label: "4 × 6 in", w: 101.6, h: 152.4 },
  { id: "5x7", label: "5 × 7 in", w: 127, h: 177.8 },
  { id: "a6", label: "A6", w: 105, h: 148 },
  { id: "a4", label: "A4", w: 210, h: 297 },
  { id: "letter", label: "US Letter", w: 215.9, h: 279.4 },
];
const SWATCHES = [
  { c: "#ffffff", n: "White" }, { c: "#d6e6f5", n: "Light blue" }, { c: "#e5e7eb", n: "Light grey" }, { c: "#d62839", n: "Red" },
];
const FRAMING = { zoom: 1, ox: 0, oy: 0, angle: 0, quarter: 0, flip: false };
const DEFAULTS: Settings = {
  preset: "35x45", customW: "35", customH: "45", customUnit: "mm", dpi: 300, ...FRAMING,
  bg: "#ffffff", replaceBg: false, tolerance: 40,
  brightness: 0, contrast: 0, saturation: 0, auto: false, guides: true,
  sheet: false, paper: "4x6", copies: 8, fill: true, margin: 5, gap: 3, cols: 3, cutLines: true,
  format: "image/jpeg", quality: 92, limitOn: false, limitKb: 100,
};
const ZMIN = 0.6;
const ZMAX = 4;
const MAX_FILE = 100 * 1024 * 1024;
const MAX_SOURCE_PX = 120000000;

class LoadError extends Error {}

/* ───────────────────────── Pure helpers ───────────────────────── */

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
const fmtMm = (n: number) => `${Math.round(n * 10) / 10}`;
const extOf = (type: string) => (type === "image/jpeg" ? "jpg" : type.split("/")[1]);

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Image export failed. Try a smaller size or resolution."))), type, quality));
}

function saveUrl(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(bytes: Uint8Array) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Writes the real print density into JPEG (JFIF) and PNG (pHYs) so print apps open it at the right physical size. */
async function embedDpi(blob: Blob, dpi: number): Promise<Blob> {
  const b = new Uint8Array(await blob.arrayBuffer());
  if (blob.type === "image/jpeg") {
    const jfif = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff && b[3] === 0xe0 && b[6] === 0x4a && b[7] === 0x46 && b[8] === 0x49 && b[9] === 0x46;
    if (!jfif) return blob;
    b[13] = 1; b[14] = dpi >> 8; b[15] = dpi & 255; b[16] = dpi >> 8; b[17] = dpi & 255;
    return new Blob([b as unknown as BlobPart], { type: blob.type });
  }
  if (blob.type === "image/png") {
    const ihdr = b[12] === 0x49 && b[13] === 0x48 && b[14] === 0x44 && b[15] === 0x52;
    if (!ihdr) return blob;
    const ppm = Math.round(dpi / 0.0254);
    const chunk = new Uint8Array(21); const dv = new DataView(chunk.buffer);
    dv.setUint32(0, 9); chunk.set([0x70, 0x48, 0x59, 0x73], 4); dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1; dv.setUint32(17, crc32(chunk.subarray(4, 17)));
    const out = new Uint8Array(b.length + 21);
    out.set(b.subarray(0, 33), 0); out.set(chunk, 33); out.set(b.subarray(33), 54);
    return new Blob([out as unknown as BlobPart], { type: blob.type });
  }
  return blob;
}

/** Finds the highest quality that still fits the file-size limit. */
async function fitToSize(canvas: HTMLCanvasElement, type: string, maxBytes: number, topQuality: number) {
  let best = await toBlob(canvas, type, topQuality);
  if (best.size <= maxBytes) return { blob: best, quality: topQuality, met: true };
  const floor = await toBlob(canvas, type, 0.2);
  if (floor.size > maxBytes) return { blob: floor, quality: 0.2, met: false };
  let lo = 0.2; let hi = topQuality; let q = 0.2; best = floor;
  for (let i = 0; i < 8; i++) {
    const mid = (lo + hi) / 2; const b = await toBlob(canvas, type, mid);
    if (b.size <= maxBytes) { best = b; q = mid; lo = mid; } else hi = mid;
  }
  return { blob: best, quality: q, met: true };
}

async function buildPdf(canvas: HTMLCanvasElement, dpi: number): Promise<Blob> {
  const jpg = new Uint8Array(await (await toBlob(canvas, "image/jpeg", 0.95)).arrayBuffer());
  const pw = (canvas.width / dpi) * 72; const ph = (canvas.height / dpi) * 72;
  const f = (n: number) => n.toFixed(2);
  const enc = new TextEncoder(); const parts: Uint8Array[] = []; const offsets: number[] = []; let len = 0;
  const push = (v: Uint8Array | string) => { const u = typeof v === "string" ? enc.encode(v) : v; parts.push(u); len += u.length; };
  const obj = (n: number, body: string) => { offsets[n] = len; push(`${n} 0 obj\n${body}\nendobj\n`); };
  push("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(pw)} ${f(ph)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  offsets[4] = len;
  push(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`);
  push(jpg); push("\nendstream\nendobj\n");
  const content = `q ${f(pw)} 0 0 ${f(ph)} 0 0 cm /Im0 Do Q`;
  obj(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  const xref = len; let x = "xref\n0 6\n0000000000 65535 f \n";
  for (let n = 1; n <= 5; n++) x += `${String(offsets[n]).padStart(10, "0")} 00000 n \n`;
  push(x); push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts as unknown as BlobPart[], { type: "application/pdf" });
}

function adjustPixels(ctx: CanvasRenderingContext2D, W: number, H: number, s: Settings) {
  if (!(s.auto || s.brightness !== 0 || s.contrast !== 0 || s.saturation !== 0)) return;
  const img = ctx.getImageData(0, 0, W, H); const d = img.data;
  let lo = 0; let k = 1;
  if (s.auto) {
    const hist = new Uint32Array(256); let total = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 200) continue; hist[(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) | 0]++; total++; }
    if (total > 0) {
      const cut = total * 0.01; let acc = 0; let a = 0; let b = 255;
      for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= cut) { a = v; break; } }
      acc = 0;
      for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= cut) { b = v; break; } }
      if (b - a > 20) { lo = a; k = 255 / (b - a); }
    }
  }
  const br = s.brightness * 2.55; const cc = s.contrast * 2.55; const cf = (259 * (cc + 255)) / (255 * (259 - cc)); const sat = 1 + s.saturation / 100;
  for (let i = 0; i < d.length; i += 4) {
    let r = (d[i] - lo) * k + br; let g = (d[i + 1] - lo) * k + br; let b = (d[i + 2] - lo) * k + br;
    r = cf * (r - 128) + 128; g = cf * (g - 128) + 128; b = cf * (b - 128) + 128;
    const gray = r * 0.299 + g * 0.587 + b * 0.114;
    d[i] = gray + (r - gray) * sat; d[i + 1] = gray + (g - gray) * sat; d[i + 2] = gray + (b - gray) * sat;
  }
  ctx.putImageData(img, 0, 0);
}

/** Makes a plain background transparent by flood-filling inward from the edges. */
function removeBackground(ctx: CanvasRenderingContext2D, W: number, H: number, tol: number) {
  const img = ctx.getImageData(0, 0, W, H); const d = img.data;
  const rs: number[] = []; const gs: number[] = []; const bs: number[] = [];
  const take = (x: number, y: number) => { const i = (y * W + x) * 4; if (d[i + 3] >= 200) { rs.push(d[i]); gs.push(d[i + 1]); bs.push(d[i + 2]); } };
  const band = Math.max(2, Math.round(H * 0.04)); const side = Math.max(2, Math.round(W * 0.04));
  for (let y = 0; y < band; y++) for (let x = 0; x < W; x += 3) take(x, y);
  for (let y = 0; y < Math.round(H * 0.4); y += 3) { for (let x = 0; x < side; x++) take(x, y); for (let x = W - side; x < W; x++) take(x, y); }
  if (rs.length < 20) return;
  const med = (a: number[]) => { a.sort((p, q) => p - q); return a[a.length >> 1]; };
  const R = med(rs); const G = med(gs); const B = med(bs); const tol2 = tol * tol;
  const mask = new Uint8Array(W * H); const stack = new Int32Array(W * H); let sp = 0;
  const isBg = (p: number) => { const i = p * 4; if (d[i + 3] < 200) return true; const dr = d[i] - R; const dg = d[i + 1] - G; const db = d[i + 2] - B; return dr * dr + dg * dg + db * db <= tol2; };
  const seed = (p: number) => { if (!mask[p] && isBg(p)) { mask[p] = 1; stack[sp++] = p; } };
  for (let x = 0; x < W; x++) { seed(x); seed((H - 1) * W + x); }
  for (let y = 0; y < H; y++) { seed(y * W); seed(y * W + W - 1); }
  while (sp > 0) {
    const p = stack[--sp]; const x = p % W; const y = (p - x) / W;
    if (x > 0) seed(p - 1); if (x < W - 1) seed(p + 1); if (y > 0) seed(p - W); if (y < H - 1) seed(p + W);
  }
  for (let p = 0; p < W * H; p++) {
    if (mask[p]) { d[p * 4 + 3] = 0; continue; }
    const x = p % W; const y = (p - x) / W;
    if ((x > 0 && mask[p - 1]) || (x < W - 1 && mask[p + 1]) || (y > 0 && mask[p - W]) || (y < H - 1 && mask[p + W])) d[p * 4 + 3] = Math.round(d[p * 4 + 3] * 0.6);
  }
  ctx.putImageData(img, 0, 0);
}

/** Draws the framed, adjusted photo at exactly W × H pixels. Used for the live preview and the final export. */
function renderPhoto(src: CanvasImageSource, sw: number, sh: number, W: number, H: number, s: Settings): HTMLCanvasElement {
  const layer = document.createElement("canvas"); layer.width = W; layer.height = H;
  const ctx = layer.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Your browser couldn't create an image canvas.");
  const theta = ((s.quarter * 90 + s.angle) * Math.PI) / 180;
  const c = Math.abs(Math.cos(theta)); const sn = Math.abs(Math.sin(theta));
  const scale = Math.max((W * c + H * sn) / sw, (W * sn + H * c) / sh) * s.zoom;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  ctx.save();
  ctx.translate(W / 2 + s.ox * W, H / 2 + s.oy * H); ctx.rotate(theta); ctx.scale(s.flip ? -1 : 1, 1);
  ctx.drawImage(src, (-sw * scale) / 2, (-sh * scale) / 2, sw * scale, sh * scale);
  ctx.restore();
  adjustPixels(ctx, W, H, s);
  if (s.replaceBg) removeBackground(ctx, W, H, s.tolerance);
  const out = document.createElement("canvas"); out.width = W; out.height = H;
  const oc = out.getContext("2d");
  if (!oc) throw new Error("Your browser couldn't create an image canvas.");
  oc.fillStyle = s.bg; oc.fillRect(0, 0, W, H); oc.drawImage(layer, 0, 0);
  return out;
}

type Layout = { pageW: number; pageH: number; cols: number; rows: number; cap: number; count: number; landscape: boolean; cells: { x: number; y: number }[]; error: string };

function layoutSheet(s: Settings, w: number, h: number): Layout {
  const { gap, margin: m } = s;
  const empty: Layout = { pageW: 0, pageH: 0, cols: 0, rows: 0, cap: 0, count: 0, landscape: false, cells: [], error: "" };
  let pageW = 0; let pageH = 0; let cols = 0; let rows = 0; let cap = 0; let count = 0; let landscape = false;
  if (s.paper === "auto") {
    count = s.copies; cols = Math.max(1, Math.min(s.cols, count)); rows = Math.ceil(count / cols); cap = count;
    pageW = cols * w + (cols - 1) * gap + 2 * m; pageH = rows * h + (rows - 1) * gap + 2 * m;
  } else {
    const paper = PAPERS.find((p) => p.id === s.paper) ?? PAPERS[1];
    const fit = (pw: number, ph: number) => ({ c: Math.max(0, Math.floor((pw - 2 * m + gap) / (w + gap))), r: Math.max(0, Math.floor((ph - 2 * m + gap) / (h + gap))) });
    const a = fit(paper.w, paper.h); const b = fit(paper.h, paper.w);
    landscape = b.c * b.r > a.c * a.r;
    const pick = landscape ? b : a;
    pageW = landscape ? paper.h : paper.w; pageH = landscape ? paper.w : paper.h; cols = pick.c; rows = pick.r; cap = cols * rows;
    count = s.fill ? cap : Math.min(s.copies, cap);
    if (cap === 0) return { ...empty, pageW, pageH, error: "This photo doesn't fit on that paper. Reduce the margin or gap, or choose larger paper." };
  }
  const usedCols = Math.min(cols, count); const usedRows = Math.ceil(count / cols);
  const gridW = usedCols * w + (usedCols - 1) * gap; const gridH = usedRows * h + (usedRows - 1) * gap;
  const x0 = (pageW - gridW) / 2; const y0 = (pageH - gridH) / 2;
  const cells = Array.from({ length: count }, (_, i) => ({ x: x0 + (i % cols) * (w + gap), y: y0 + Math.floor(i / cols) * (h + gap) }));
  return { pageW, pageH, cols, rows, cap, count, landscape, cells, error: "" };
}

/* ───────────────────────── Component ───────────────────────── */

export default function PassportPhotoMaker() {
  const [s, setS] = useState<Settings>(DEFAULTS);
  const [file, setFile] = useState<FileInfo | null>(null);
  const [tab, setTab] = useState<Tab>("size");
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(false); const [dragOver, setDragOver] = useState(false);

  const srcRef = useRef<ImageBitmap | null>(null);
  const proxyRef = useRef<HTMLCanvasElement | null>(null);
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const outRef = useRef<HTMLCanvasElement | null>(null);
  const urlRef = useRef("");
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number; w: number; h: number } | null>(null);

  const set = (patch: Partial<Settings>) => setS((p) => ({ ...p, ...patch }));
  const hasFile = file !== null;

  const clearResult = useCallback(() => {
    if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = ""; }
    outRef.current = null; setResult(null);
  }, []);

  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current); srcRef.current?.close(); }, []);

  const size = useMemo(() => {
    if (s.preset !== "custom") { const p = PRESETS.find((x) => x.id === s.preset) ?? PRESETS[0]; return { w: p.w, h: p.h, error: "" }; }
    const w = parseFloat(s.customW); const h = parseFloat(s.customH);
    if (!(w > 0) || !(h > 0)) return { w: 35, h: 45, error: "Enter a width and height for the custom size." };
    const f = s.customUnit === "mm" ? 1 : s.customUnit === "in" ? 25.4 : 25.4 / s.dpi;
    const mw = w * f; const mh = h * f;
    if (mw < 10 || mh < 10 || mw > 300 || mh > 300) return { w: clamp(mw, 10, 300), h: clamp(mh, 10, 300), error: "Custom size must be between 10 and 300 mm on each side." };
    return { w: mw, h: mh, error: "" };
  }, [s.preset, s.customW, s.customH, s.customUnit, s.dpi]);
  const ratio = size.w / size.h;
  const pxW = Math.round((size.w / 25.4) * s.dpi); const pxH = Math.round((size.h / 25.4) * s.dpi);
  const layout = useMemo(() => layoutSheet(s, size.w, size.h), [s, size.w, size.h]);

  const loadFile = useCallback(async (f: File) => {
    setError(""); setMessage("");
    if (!(f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name))) { setError("That file isn't an image. Choose a JPG, PNG or WebP portrait."); return; }
    if (f.size > MAX_FILE) { setError("Choose an image smaller than 100 MB."); return; }
    setLoading(true);
    try {
      let bmp: ImageBitmap;
      try { bmp = await createImageBitmap(f, { imageOrientation: "from-image" }); } catch { bmp = await createImageBitmap(f); }
      if (bmp.width * bmp.height > MAX_SOURCE_PX) { bmp.close(); throw new LoadError("That portrait exceeds the 120-megapixel limit. Resize it first."); }
      const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
      const proxy = document.createElement("canvas"); proxy.width = Math.max(1, Math.round(bmp.width * k)); proxy.height = Math.max(1, Math.round(bmp.height * k));
      const pc = proxy.getContext("2d");
      if (!pc) { bmp.close(); throw new LoadError("Your browser couldn't create an image canvas."); }
      pc.imageSmoothingQuality = "high"; pc.drawImage(bmp, 0, 0, proxy.width, proxy.height);
      srcRef.current?.close(); srcRef.current = bmp; proxyRef.current = proxy;
      clearResult(); setFile({ name: f.name, size: f.size, width: bmp.width, height: bmp.height });
      setS((p) => ({ ...p, ...FRAMING }));
    } catch (e) {
      const heic = /\.(heic|heif)$/i.test(f.name) || /hei[cf]/i.test(f.type);
      setError(e instanceof LoadError ? e.message : heic ? "This browser can't open HEIC photos. Convert it to JPG first, then add it here." : "This image couldn't be read. Try a JPG, PNG or WebP file.");
    } finally { setLoading(false); }
  }, [clearResult]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const f = Array.from(e.clipboardData?.files ?? []).find((x) => x.type.startsWith("image/"));
      if (f) { e.preventDefault(); void loadFile(f); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [loadFile]);

  // Live preview
  useEffect(() => {
    const cv = previewRef.current; const src = proxyRef.current;
    if (!hasFile || !cv || !src) return;
    const raf = requestAnimationFrame(() => {
      try {
        const pw = Math.round(Math.min(520, 640 * ratio)); const ph = Math.max(1, Math.round(pw / ratio));
        const out = renderPhoto(src, src.width, src.height, pw, ph, s);
        cv.width = pw; cv.height = ph; cv.getContext("2d")?.drawImage(out, 0, 0);
      } catch { /* preview is best-effort */ }
    });
    return () => cancelAnimationFrame(raf);
  }, [s, ratio, hasFile, file]);

  // Wheel zoom (needs a non-passive listener)
  useEffect(() => {
    const el = frameRef.current; if (!el) return;
    const onWheel = (e: WheelEvent) => { e.preventDefault(); setS((p) => ({ ...p, zoom: clamp(p.zoom * (e.deltaY < 0 ? 1.06 : 1 / 1.06), ZMIN, ZMAX) })); };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [hasFile]);

  function reset() {
    srcRef.current?.close(); srcRef.current = null; proxyRef.current = null;
    clearResult(); setFile(null); setS(DEFAULTS); setTab("size"); setError(""); setMessage(""); setBusy(false); setLoading(false);
    if (inputRef.current) inputRef.current.value = "";
  }
  function removePhoto() {
    srcRef.current?.close(); srcRef.current = null; proxyRef.current = null;
    clearResult(); setFile(null); setError(""); setMessage("");
    if (inputRef.current) inputRef.current.value = "";
  }

  function onPick(e: ChangeEvent<HTMLInputElement>) { const f = e.currentTarget.files?.[0]; if (f) void loadFile(f); e.currentTarget.value = ""; }
  function onDrop(e: DragEvent<HTMLElement>) { e.preventDefault(); setDragOver(false); const f = e.dataTransfer.files?.[0]; if (f) void loadFile(f); }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    dragRef.current = { x: e.clientX, y: e.clientY, ox: s.ox, oy: s.oy, w: r.width, h: r.height };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current; if (!d) return;
    set({ ox: clamp(d.ox + (e.clientX - d.x) / d.w, -0.8, 0.8), oy: clamp(d.oy + (e.clientY - d.y) / d.h, -0.8, 0.8) });
  }
  function onPointerUp() { dragRef.current = null; }
  function onFrameKey(e: ReactKeyboardEvent<HTMLDivElement>) {
    const step = 0.01;
    if (e.key === "ArrowLeft") set({ ox: clamp(s.ox - step, -0.8, 0.8) });
    else if (e.key === "ArrowRight") set({ ox: clamp(s.ox + step, -0.8, 0.8) });
    else if (e.key === "ArrowUp") set({ oy: clamp(s.oy - step, -0.8, 0.8) });
    else if (e.key === "ArrowDown") set({ oy: clamp(s.oy + step, -0.8, 0.8) });
    else if (e.key === "+" || e.key === "=") set({ zoom: clamp(s.zoom * 1.05, ZMIN, ZMAX) });
    else if (e.key === "-") set({ zoom: clamp(s.zoom / 1.05, ZMIN, ZMAX) });
    else return;
    e.preventDefault();
  }

  async function createPhoto() {
    clearResult(); setError(""); setMessage("");
    const src = srcRef.current;
    if (!src || !file) { setError("Add a portrait photo first."); return; }
    if (size.error) { setError(size.error); setTab("size"); return; }
    if (s.sheet && layout.error) { setError(layout.error); setTab("print"); return; }
    if (s.limitOn && !s.sheet && s.format !== "image/png" && !(s.limitKb >= 5)) { setError("Enter a target file size of at least 5 KB."); setTab("export"); return; }
    setBusy(true);
    await new Promise<void>((r) => setTimeout(r, 40));
    try {
      if (pxW < 20 || pxH < 20) throw new Error("The photo would be under 20 px. Increase the size or resolution.");
      if (pxW * pxH > 40000000) throw new Error("A single photo above 40 megapixels isn't supported. Lower the size or resolution.");
      const photo = renderPhoto(src, src.width, src.height, pxW, pxH, s);
      let out = photo; let count = 1; let mmW = size.w; let mmH = size.h;
      if (s.sheet) {
        const pw = Math.round((layout.pageW / 25.4) * s.dpi); const ph = Math.round((layout.pageH / 25.4) * s.dpi);
        if (pw * ph > 80000000) throw new Error("The print sheet exceeds the safe 80-megapixel browser limit. Lower the resolution or choose smaller paper.");
        out = document.createElement("canvas"); out.width = pw; out.height = ph;
        const c = out.getContext("2d"); if (!c) throw new Error("Your browser couldn't create a print sheet.");
        c.fillStyle = "#ffffff"; c.fillRect(0, 0, pw, ph);
        for (const cell of layout.cells) c.drawImage(photo, Math.round((cell.x / 25.4) * s.dpi), Math.round((cell.y / 25.4) * s.dpi));
        if (s.cutLines) {
          c.strokeStyle = "#b8c0cc"; c.lineWidth = Math.max(1, Math.round(s.dpi / 150));
          const lw = c.lineWidth;
          for (const cell of layout.cells) c.strokeRect(Math.round((cell.x / 25.4) * s.dpi) + lw / 2, Math.round((cell.y / 25.4) * s.dpi) + lw / 2, pxW - lw, pxH - lw);
        }
        count = layout.count; mmW = layout.pageW; mmH = layout.pageH;
      }
      const type = s.format; let blob: Blob; let note = "";
      if (type === "image/png") blob = await toBlob(out, type);
      else if (s.limitOn && !s.sheet) {
        const r = await fitToSize(out, type, s.limitKb * 1024, s.quality / 100); blob = r.blob;
        note = r.met ? `Quality auto-set to ${Math.round(r.quality * 100)}% to stay under ${s.limitKb} KB.` : `Even at minimum quality this is ${fmtBytes(blob.size)}, above your ${s.limitKb} KB limit. Lower the resolution or size.`;
      } else blob = await toBlob(out, type, s.quality / 100);
      if (blob.type !== type) throw new Error(`This browser can't export ${type.split("/")[1].toUpperCase()}. Choose JPEG or PNG.`);
      blob = await embedDpi(blob, s.dpi);
      const url = URL.createObjectURL(blob); urlRef.current = url; outRef.current = out;
      const base = file.name.replace(/\.[^.]+$/, "") || "photo";
      setResult({ url, bytes: blob.size, type, w: out.width, h: out.height, dpi: s.dpi, sheet: s.sheet, count, mmW, mmH, name: `${base}-passport-${fmtMm(size.w)}x${fmtMm(size.h)}${s.sheet ? "-sheet" : ""}-toolsab`, note });
      setMessage(s.sheet ? `Print sheet ready with ${count} photo${count === 1 ? "" : "s"}.` : "Photo ready.");
    } catch (e) { setError(e instanceof Error ? e.message : "The photo could not be prepared."); }
    finally { setBusy(false); }
  }

  function download() { if (result) saveUrl(result.url, `${result.name}.${extOf(result.type)}`); }
  async function downloadPdf() {
    if (!result || !outRef.current) return;
    try {
      const url = URL.createObjectURL(await buildPdf(outRef.current, result.dpi));
      saveUrl(url, `${result.name}.pdf`); setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (e) { setError(e instanceof Error ? e.message : "The PDF could not be created."); }
  }
  async function copyImage() {
    if (!outRef.current) return;
    try {
      if (!navigator.clipboard || typeof ClipboardItem === "undefined") throw new Error("Copying images isn't supported in this browser. Use Download instead.");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": await toBlob(outRef.current, "image/png") })]);
      setError(""); setMessage("Copied to clipboard.");
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't copy the image."); }
  }

  /* render helpers (called as functions so scoped styles apply) */
  const fill = (v: number, min: number, max: number) => ({ "--p": `${((v - min) / (max - min)) * 100}%` }) as CSSProperties;
  const slider = (label: string, key: NumKey, min: number, max: number, step: number, show: (v: number) => string) => (
    <label className="pp-field" key={key}>
      <span className="pp-field-top"><span>{label}</span><output>{show(s[key])}</output></span>
      <input type="range" min={min} max={max} step={step} value={s[key]} style={fill(s[key], min, max)} onChange={(e) => set({ [key]: Number(e.currentTarget.value) } as Partial<Settings>)} />
    </label>
  );
  const toggle = (label: string, key: BoolKey, hint?: string) => (
    <label className="pp-check" key={key}>
      <span className="pp-check-text"><strong>{label}</strong>{hint && <small>{hint}</small>}</span>
      <input className="pp-switch" type="checkbox" role="switch" checked={s[key]} onChange={(e) => set({ [key]: e.currentTarget.checked } as Partial<Settings>)} />
    </label>
  );
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  const signed = (v: number) => (v > 0 ? `+${v}` : `${v}`);

  const vh = 100 / ratio; const ry = vh * 0.36; const rx = Math.min(ry * 0.74, 46);
  const tabs: [Tab, string][] = [["size", "Size"], ["edit", "Edit"], ["bg", "Background"], ["print", "Print"], ["export", "Export"]];
  const paperLabel = PAPERS.find((p) => p.id === s.paper)?.label ?? "";

  return (
    <ToolShell title="Passport Photo Maker" wide onReset={reset}>
      <div className="pp">
        <header className="pp-head">
          <div>
            <h2>Passport and ID photos, print-ready</h2>
            <p>Frame your portrait, set a clean background, and export a single photo, a print sheet or a PDF at the exact physical size.</p>
          </div>
          <span className="pp-badge">Private: photos never leave your browser</span>
        </header>

        <div className="pp-main">
          {/* ───────── Stage ───────── */}
          <section className="pp-card pp-stage" aria-label="Photo editor">
            <input ref={inputRef} className="pp-hidden" type="file" accept="image/*,.heic,.heif" onChange={onPick} />
            {!hasFile ? (
              <div
                className={`pp-drop${dragOver ? " is-over" : ""}`}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={onDrop}
                onClick={() => inputRef.current?.click()} role="button" tabIndex={0}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inputRef.current?.click(); } }}
              >
                <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" /></svg>
                <strong>{loading ? "Opening photo…" : "Drop a portrait here"}</strong>
                <span>Click to browse, or paste with Ctrl+V. Use a sharp, front-facing photo with even light.</span>
                <small>JPG, PNG or WebP, up to 100 MB</small>
              </div>
            ) : (
              <>
                <div className="pp-filebar">
                  <div className="pp-fileinfo"><strong title={file.name}>{file.name}</strong><span>{file.width} × {file.height} px, {fmtBytes(file.size)}</span></div>
                  <div className="pp-row">
                    <button type="button" className="pp-btn pp-btn-ghost" onClick={() => inputRef.current?.click()}>Replace</button>
                    <button type="button" className="pp-btn pp-btn-ghost" onClick={removePhoto}>Remove</button>
                  </div>
                </div>
                <div className="pp-matte">
                  <div
                    ref={frameRef} className="pp-frame" style={{ aspectRatio: `${size.w} / ${size.h}`, maxWidth: `${Math.min(380, 460 * ratio)}px` }}
                    tabIndex={0} role="group" aria-label="Photo framing. Drag to move, scroll or press plus and minus to zoom, arrow keys to nudge."
                    onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onKeyDown={onFrameKey}
                    onDragOver={(e) => e.preventDefault()} onDrop={onDrop}
                  >
                    <canvas ref={previewRef} />
                    {s.guides && (
                      <svg viewBox={`0 0 100 ${vh}`} preserveAspectRatio="none" aria-hidden="true">
                        <g fill="none" strokeLinecap="round">
                          <ellipse cx="50" cy={vh * 0.46} rx={rx} ry={ry} stroke="rgba(0,0,0,.45)" strokeWidth="3" vectorEffect="non-scaling-stroke" />
                          <ellipse cx="50" cy={vh * 0.46} rx={rx} ry={ry} stroke="#fff" strokeWidth="1.5" strokeDasharray="5 4" vectorEffect="non-scaling-stroke" />
                          <line x1="10" x2="90" y1={vh * 0.4} y2={vh * 0.4} stroke="rgba(0,0,0,.4)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
                          <line x1="10" x2="90" y1={vh * 0.4} y2={vh * 0.4} stroke="#fff" strokeWidth="1" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
                          <line x1="50" x2="50" y1="0" y2={vh} stroke="rgba(255,255,255,.55)" strokeWidth="1" strokeDasharray="2 6" vectorEffect="non-scaling-stroke" />
                        </g>
                      </svg>
                    )}
                  </div>
                  <p className="pp-hint">Drag to reposition. Scroll to zoom. The dashed oval and eye line are a framing aid, not an official check.</p>
                </div>
                <div className="pp-toolbar">
                  <button type="button" className="pp-icon" onClick={() => set({ zoom: clamp(s.zoom / 1.1, ZMIN, ZMAX) })} aria-label="Zoom out">−</button>
                  <input type="range" min={ZMIN} max={ZMAX} step={0.01} value={s.zoom} style={fill(s.zoom, ZMIN, ZMAX)} onChange={(e) => set({ zoom: Number(e.currentTarget.value) })} aria-label="Zoom" />
                  <button type="button" className="pp-icon" onClick={() => set({ zoom: clamp(s.zoom * 1.1, ZMIN, ZMAX) })} aria-label="Zoom in">+</button>
                  <span className="pp-sep" />
                  <button type="button" className="pp-chip" onClick={() => set({ quarter: (s.quarter + 3) % 4 })}>Rotate left</button>
                  <button type="button" className="pp-chip" onClick={() => set({ quarter: (s.quarter + 1) % 4 })}>Rotate right</button>
                  <button type="button" className={`pp-chip${s.flip ? " is-on" : ""}`} aria-pressed={s.flip} onClick={() => set({ flip: !s.flip })}>Mirror</button>
                  <button type="button" className={`pp-chip${s.guides ? " is-on" : ""}`} aria-pressed={s.guides} onClick={() => set({ guides: !s.guides })}>Guides</button>
                  <button type="button" className="pp-chip" onClick={() => set(FRAMING)}>Reset framing</button>
                </div>
              </>
            )}
          </section>

          {/* ───────── Panel ───────── */}
          <section className="pp-card pp-panel" aria-label="Photo settings">
            <div className="pp-tabs" role="tablist" aria-label="Settings sections">
              {tabs.map(([id, label]) => (
                <button key={id} id={`pp-tab-${id}`} type="button" role="tab" aria-selected={tab === id} aria-controls="pp-tabpanel" className={`pp-tab${tab === id ? " is-active" : ""}`} onClick={() => setTab(id)}>{label}</button>
              ))}
            </div>

            <div className="pp-tabpanel" id="pp-tabpanel" role="tabpanel" aria-labelledby={`pp-tab-${tab}`}>
              {tab === "size" && (
                <>
                  <div className="pp-presets" role="radiogroup" aria-label="Photo size">
                    {[...PRESETS, { id: "custom", label: "Custom", w: 0, h: 0, hint: "Any size or pixels" }].map((p) => (
                      <button key={p.id} type="button" role="radio" aria-checked={s.preset === p.id} className={`pp-preset${s.preset === p.id ? " is-on" : ""}`} onClick={() => set({ preset: p.id })}>
                        <strong>{p.label}</strong><small>{p.hint}</small>
                      </button>
                    ))}
                  </div>
                  {s.preset === "custom" && (
                    <div className="pp-three">
                      <label className="pp-field"><span>Width</span><input className="pp-input" inputMode="decimal" value={s.customW} onChange={(e) => set({ customW: e.currentTarget.value })} /></label>
                      <label className="pp-field"><span>Height</span><input className="pp-input" inputMode="decimal" value={s.customH} onChange={(e) => set({ customH: e.currentTarget.value })} /></label>
                      <label className="pp-field"><span>Unit</span><select className="pp-input" value={s.customUnit} onChange={(e) => set({ customUnit: e.currentTarget.value as Settings["customUnit"] })}><option value="mm">mm</option><option value="in">inches</option><option value="px">pixels</option></select></label>
                    </div>
                  )}
                  <label className="pp-field">
                    <span>Print resolution</span>
                    <select className="pp-input" value={s.dpi} onChange={(e) => set({ dpi: Number(e.currentTarget.value) })}>
                      <option value={150}>150 DPI, draft</option><option value={300}>300 DPI, standard print</option><option value={600}>600 DPI, high resolution</option>
                    </select>
                  </label>
                  <p className="pp-note">
                    {size.error ? <span className="pp-bad">{size.error}</span> : <>Output: <strong>{pxW} × {pxH} px</strong> ({fmtMm(size.w)} × {fmtMm(size.h)} mm). The resolution is saved inside JPEG and PNG files so print apps open them at the correct physical size.</>}
                  </p>
                </>
              )}

              {tab === "edit" && (
                <>
                  {slider("Zoom", "zoom", ZMIN, ZMAX, 0.01, (v) => `${v.toFixed(2)}×`)}
                  {slider("Move left or right", "ox", -0.5, 0.5, 0.002, pct)}
                  {slider("Move up or down", "oy", -0.5, 0.5, 0.002, pct)}
                  {slider("Straighten", "angle", -30, 30, 0.1, (v) => `${v.toFixed(1)}°`)}
                  <div className="pp-divider" />
                  {slider("Brightness", "brightness", -50, 50, 1, signed)}
                  {slider("Contrast", "contrast", -50, 50, 1, signed)}
                  {slider("Color", "saturation", -100, 100, 1, signed)}
                  {toggle("Auto levels", "auto", "Stretches shadows and highlights for a clearer face.")}
                  <button type="button" className="pp-btn pp-btn-ghost" onClick={() => set({ brightness: 0, contrast: 0, saturation: 0, auto: false })}>Reset adjustments</button>
                </>
              )}

              {tab === "bg" && (
                <>
                  <div className="pp-field">
                    <span>Background color</span>
                    <div className="pp-swatches">
                      {SWATCHES.map((w) => (
                        <button key={w.c} type="button" className={`pp-swatch${s.bg.toLowerCase() === w.c ? " is-on" : ""}`} style={{ background: w.c }} aria-label={w.n} aria-pressed={s.bg.toLowerCase() === w.c} title={w.n} onClick={() => set({ bg: w.c })} />
                      ))}
                      <input className="pp-color" type="color" value={s.bg} onChange={(e) => set({ bg: e.currentTarget.value })} aria-label="Custom background color" />
                    </div>
                  </div>
                  {toggle("Replace the photo's background", "replaceBg", "Detects a plain backdrop from the edges and swaps it for the color above.")}
                  {s.replaceBg && slider("Sensitivity", "tolerance", 5, 120, 1, (v) => `${v}`)}
                  <p className="pp-note">Works best on a plain, evenly lit wall. If clothing or hair starts to disappear, lower the sensitivity. If wall remains, raise it. The color also fills any space revealed when you zoom out or rotate.</p>
                </>
              )}

              {tab === "print" && (
                <>
                  {toggle("Create a multi-photo print sheet", "sheet", "Repeats the photo on paper for printing or a photo lab.")}
                  {s.sheet && (
                    <>
                      <label className="pp-field">
                        <span>Paper</span>
                        <select className="pp-input" value={s.paper} onChange={(e) => set({ paper: e.currentTarget.value })}>{PAPERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
                      </label>
                      {s.paper !== "auto" && toggle("Fill the page", "fill", "Place as many photos as fit.")}
                      <div className="pp-two">
                        <label className="pp-field">
                          <span>Photo copies</span>
                          <input className="pp-input" type="number" min={1} max={48} disabled={s.paper !== "auto" && s.fill} value={s.paper !== "auto" && s.fill ? layout.count : s.copies} onChange={(e) => set({ copies: clamp(Math.round(Number(e.currentTarget.value) || 1), 1, 48) })} />
                        </label>
                        {s.paper === "auto" && (
                          <label className="pp-field">
                            <span>Columns</span>
                            <select className="pp-input" value={s.cols} onChange={(e) => set({ cols: Number(e.currentTarget.value) })}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}</select>
                          </label>
                        )}
                      </div>
                      {slider("Page margin", "margin", 0, 25, 0.5, (v) => `${v} mm`)}
                      {slider("Gap between photos", "gap", 0, 20, 0.5, (v) => `${v} mm`)}
                      {toggle("Cut guides", "cutLines", "Draws a thin outline around each photo.")}
                      <p className="pp-note">
                        {layout.error ? <span className="pp-bad">{layout.error}</span> : s.paper === "auto"
                          ? <>Sheet size: <strong>{fmtMm(layout.pageW)} × {fmtMm(layout.pageH)} mm</strong> with {layout.count} photo{layout.count === 1 ? "" : "s"}.</>
                          : <>{paperLabel} {layout.landscape ? "landscape" : "portrait"} fits up to <strong>{layout.cap}</strong> photos ({layout.cols} × {layout.rows}). Placing {layout.count}.</>}
                      </p>
                    </>
                  )}
                </>
              )}

              {tab === "export" && (
                <>
                  <div className="pp-field">
                    <span>File format</span>
                    <div className="pp-seg" role="radiogroup" aria-label="File format">
                      {[["image/jpeg", "JPEG"], ["image/png", "PNG"], ["image/webp", "WebP"]].map(([v, l]) => (
                        <button key={v} type="button" role="radio" aria-checked={s.format === v} className={s.format === v ? "is-on" : ""} onClick={() => set({ format: v })}>{l}</button>
                      ))}
                    </div>
                  </div>
                  {s.format !== "image/png" && (
                    <label className="pp-field">
                      <span className="pp-field-top"><span>Quality</span><output>{s.quality}%</output></span>
                      <input type="range" min={50} max={100} step={1} value={s.quality} style={fill(s.quality, 50, 100)} onChange={(e) => set({ quality: Number(e.currentTarget.value) })} />
                    </label>
                  )}
                  {s.format !== "image/png" && !s.sheet && (
                    <>
                      {toggle("Limit file size", "limitOn", "Handy for online forms that cap uploads.")}
                      {s.limitOn && (
                        <label className="pp-field"><span>Maximum size (KB)</span><input className="pp-input" type="number" min={5} max={20000} value={s.limitKb} onChange={(e) => set({ limitKb: Math.max(0, Math.round(Number(e.currentTarget.value) || 0)) })} /></label>
                      )}
                    </>
                  )}
                  <p className="pp-note">After creating, you can also download a PDF at the exact paper size or copy the image to your clipboard.</p>
                </>
              )}
            </div>

            <div className="pp-action">
              <div className="pp-summary">{s.sheet && !layout.error ? `${layout.count} photos, ${fmtMm(layout.pageW)} × ${fmtMm(layout.pageH)} mm` : `${fmtMm(size.w)} × ${fmtMm(size.h)} mm, ${pxW} × ${pxH} px`}</div>
              <button type="button" className="pp-btn pp-btn-primary" disabled={busy || loading || !hasFile} onClick={() => void createPhoto()}>
                {busy ? "Creating…" : s.sheet ? "Create print sheet" : "Create photo"}
              </button>
            </div>
          </section>
        </div>

        {(error || message) && <p className={`pp-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}

        {result && (
          <section className="pp-card pp-output" aria-label="Result">
            <div className="pp-out-preview"><img src={result.url} alt={result.sheet ? "Print sheet preview" : "Prepared photo preview"} /></div>
            <div className="pp-out-side">
              <h3>{result.sheet ? "Print sheet" : "Prepared photo"}</h3>
              <dl className="pp-stats">
                <div><dt>Pixels</dt><dd>{result.w} × {result.h}</dd></div>
                <div><dt>Print size</dt><dd>{fmtMm(result.mmW)} × {fmtMm(result.mmH)} mm</dd></div>
                <div><dt>Resolution</dt><dd>{result.dpi} DPI</dd></div>
                <div><dt>File size</dt><dd>{fmtBytes(result.bytes)}</dd></div>
                <div><dt>Format</dt><dd>{extOf(result.type).toUpperCase()}</dd></div>
                {result.sheet && <div><dt>Photos</dt><dd>{result.count}</dd></div>}
              </dl>
              {result.note && <p className="pp-note">{result.note}</p>}
              <div className="pp-row pp-wrap">
                <button type="button" className="pp-btn pp-btn-primary" onClick={download}>Download {extOf(result.type).toUpperCase()}</button>
                <button type="button" className="pp-btn" onClick={() => void downloadPdf()}>Download PDF</button>
                <button type="button" className="pp-btn pp-btn-ghost" onClick={() => void copyImage()}>Copy image</button>
              </div>
              <p className="pp-note">This tool crops and sizes your photo. It doesn't verify face position, expression, shadows or any country's official requirements, so check the rules for your application before you submit or print.</p>
            </div>
          </section>
        )}

        <style jsx global>{`
          .pp{--ink:#0f172a;--muted:#64748b;--line:#e2e8f0;--soft:#f1f5f9;--accent:#e8541e;--accent-dark:#c2410c;--accent-soft:#fff1ea;display:grid;gap:18px;color:var(--ink);font-size:14px}
          .pp *,.pp *::before,.pp *::after{box-sizing:border-box}
          .pp-head{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap}
          .pp .pp-head h2{margin:0 0 4px;font-size:22px;line-height:1.2;letter-spacing:-.015em}
          .pp .pp-head p{margin:0;max-width:62ch;color:var(--muted);font-size:13.5px;line-height:1.55}
          .pp .pp-badge{padding:7px 12px;border:1px solid #c7ecd6;border-radius:999px;background:#effaf3;color:#166534;font-size:12px;font-weight:600}
          .pp .pp-main{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);gap:18px;align-items:start}
          .pp .pp-card{border:1px solid var(--line);border-radius:18px;background:#fff;box-shadow:0 1px 2px rgba(15,23,42,.04),0 8px 24px -12px rgba(15,23,42,.12)}
          .pp .pp-stage{padding:16px;display:grid;gap:14px;position:sticky;top:14px}
          .pp .pp-hidden{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
          .pp .pp-drop{display:grid;justify-items:center;gap:8px;min-height:340px;align-content:center;padding:28px 22px;border:1.5px dashed #cbd5e1;border-radius:14px;background:linear-gradient(160deg,#fff7f2,#f8fafc 60%);color:var(--muted);text-align:center;cursor:pointer;transition:border-color .15s,background .15s}
          .pp .pp-drop:hover,.pp .pp-drop:focus-visible,.pp .pp-drop.is-over{border-color:var(--accent);background:linear-gradient(160deg,#ffece2,#fff)}
          .pp .pp-drop svg{color:var(--accent)}
          .pp .pp-drop strong{color:var(--ink);font-size:17px}
          .pp .pp-drop span{max-width:34ch;line-height:1.5}
          .pp .pp-drop small{font-size:12px}
          .pp .pp-filebar{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
          .pp .pp-fileinfo{display:grid;min-width:0}
          .pp .pp-fileinfo strong{max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13.5px}
          .pp .pp-fileinfo span{color:var(--muted);font-size:12px}
          .pp .pp-row{display:flex;gap:8px;align-items:center}
          .pp .pp-wrap{flex-wrap:wrap}
          .pp .pp-matte{display:grid;justify-items:center;gap:10px;padding:18px 14px 12px;border-radius:14px;background:conic-gradient(#e8edf3 25%,#f6f8fb 0 50%,#e8edf3 0 75%,#f6f8fb 0) 0 0/18px 18px}
          .pp .pp-frame{position:relative;width:100%;overflow:hidden;border-radius:3px;box-shadow:0 0 0 1px rgba(15,23,42,.18),0 14px 30px -10px rgba(15,23,42,.35);cursor:grab;touch-action:none;user-select:none;background:#fff}
          .pp .pp-frame:active{cursor:grabbing}
          .pp .pp-frame:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
          .pp .pp-frame canvas{display:block;width:100%;height:100%}
          .pp .pp-frame svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
          .pp .pp-hint{margin:0;max-width:44ch;color:#475569;font-size:11.5px;line-height:1.45;text-align:center;background:rgba(255,255,255,.8);padding:4px 8px;border-radius:8px}
          .pp .pp-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
          .pp .pp-toolbar input[type=range]{flex:1 1 120px;width:auto;min-width:100px}
          .pp .pp-sep{width:1px;height:22px;background:var(--line)}
          .pp .pp-icon{width:32px;height:32px;border:1px solid var(--line);border-radius:9px;background:#fff;color:var(--ink);font-size:18px;line-height:1;cursor:pointer}
          .pp .pp-chip{padding:7px 11px;border:1px solid var(--line);border-radius:999px;background:#fff;color:var(--ink);font-size:12px;font-weight:600;cursor:pointer;transition:background .15s,border-color .15s}
          .pp .pp-chip:hover,.pp .pp-icon:hover{background:var(--soft)}
          .pp .pp-chip.is-on{border-color:var(--accent);background:var(--accent-soft);color:var(--accent-dark)}
          .pp .pp-panel{display:grid;overflow:hidden}
          .pp .pp-tabs{display:flex;gap:2px;padding:8px 8px 0;border-bottom:1px solid var(--line);overflow-x:auto}
          .pp .pp-tab{padding:10px 14px;border:0;border-bottom:2px solid transparent;background:none;color:var(--muted);font-size:13px;font-weight:600;white-space:nowrap;cursor:pointer}
          .pp .pp-tab:hover{color:var(--ink)}
          .pp .pp-tab.is-active{border-bottom-color:var(--accent);color:var(--ink)}
          .pp .pp-tabpanel{display:grid;gap:16px;align-content:start;padding:18px;min-height:360px}
          .pp .pp-field{display:grid;gap:8px;font-size:12.5px;font-weight:600;color:#334155}
          .pp .pp-field-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
          .pp .pp-field-top output{padding:2px 8px;border-radius:999px;background:var(--soft);color:#475569;font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums}
          .pp .pp-input{width:100%;min-height:40px;padding:8px 11px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:var(--ink);font-size:14px;font-weight:500}
          .pp .pp-input:disabled{background:var(--soft);color:var(--muted)}
          .pp .pp-two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
          .pp .pp-three{display:grid;grid-template-columns:1fr 1fr 1.1fr;gap:10px}

          /* Range slider */
          .pp input[type=range]{--p:50%;-webkit-appearance:none;appearance:none;display:block;width:100%;height:22px;margin:0;padding:0;border:0;background:transparent;cursor:pointer}
          .pp input[type=range]:focus{outline:none}
          .pp input[type=range]::-webkit-slider-runnable-track{height:6px;border-radius:999px;background:linear-gradient(to right,var(--accent) var(--p),#e2e8f0 var(--p))}
          .pp input[type=range]::-moz-range-track{height:6px;border-radius:999px;background:#e2e8f0}
          .pp input[type=range]::-moz-range-progress{height:6px;border-radius:999px;background:var(--accent)}
          .pp input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;box-sizing:border-box;width:18px;height:18px;margin-top:-6px;border:2px solid var(--accent);border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(15,23,42,.3);transition:transform .12s,box-shadow .12s}
          .pp input[type=range]::-moz-range-thumb{box-sizing:border-box;width:18px;height:18px;border:2px solid var(--accent);border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(15,23,42,.3);transition:transform .12s,box-shadow .12s}
          .pp input[type=range]:hover::-webkit-slider-thumb{transform:scale(1.12)}
          .pp input[type=range]:hover::-moz-range-thumb{transform:scale(1.12)}
          .pp input[type=range]:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 4px rgba(232,84,30,.25)}
          .pp input[type=range]:focus-visible::-moz-range-thumb{box-shadow:0 0 0 4px rgba(232,84,30,.25)}

          /* Switch toggle */
          .pp .pp-check{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:#fff;cursor:pointer;transition:border-color .15s,background .15s}
          .pp .pp-check:hover{border-color:#cbd5e1;background:#fafbfc}
          .pp .pp-check-text{display:grid;gap:2px;min-width:0}
          .pp .pp-check-text strong{font-size:13px;color:var(--ink)}
          .pp .pp-check-text small{color:var(--muted);font-size:12px;font-weight:400;line-height:1.4}
          .pp .pp-switch{-webkit-appearance:none;appearance:none;position:relative;flex:none;width:42px;height:24px;margin:0;padding:0;border:0;border-radius:999px;background:#cbd5e1;cursor:pointer;transition:background .2s}
          .pp .pp-switch::after{content:"";position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(15,23,42,.35);transition:transform .2s}
          .pp .pp-switch:checked{background:var(--accent)}
          .pp .pp-switch:checked::after{transform:translateX(18px)}
          .pp .pp-switch:focus-visible{outline:2px solid var(--accent);outline-offset:2px}

          .pp .pp-presets{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
          .pp .pp-preset{display:grid;gap:2px;padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:#fff;color:var(--ink);text-align:left;cursor:pointer;transition:border-color .15s,background .15s}
          .pp .pp-preset strong{font-size:13.5px}
          .pp .pp-preset small{color:var(--muted);font-size:11.5px;line-height:1.35}
          .pp .pp-preset:hover{border-color:#cbd5e1;background:#fafbfc}
          .pp .pp-preset.is-on{border-color:var(--accent);background:var(--accent-soft);box-shadow:0 0 0 3px rgba(232,84,30,.12)}
          .pp .pp-divider{height:1px;background:var(--line)}
          .pp .pp-swatches{display:flex;gap:8px;align-items:center}
          .pp .pp-swatch{width:36px;height:36px;border:1px solid rgba(15,23,42,.2);border-radius:10px;cursor:pointer}
          .pp .pp-swatch.is-on{outline:2px solid var(--accent);outline-offset:2px}
          .pp .pp-color{width:44px;height:36px;padding:2px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;cursor:pointer}
          .pp .pp-seg{display:inline-flex;padding:3px;border-radius:11px;background:var(--soft);width:fit-content}
          .pp .pp-seg button{padding:7px 16px;border:0;border-radius:8px;background:none;color:var(--muted);font-size:13px;font-weight:600;cursor:pointer}
          .pp .pp-seg button.is-on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(15,23,42,.15)}
          .pp .pp-note{margin:0;color:var(--muted);font-size:12.5px;line-height:1.55}
          .pp .pp-note strong{color:var(--ink)}
          .pp .pp-bad{color:#b42318;font-weight:600}
          .pp .pp-action{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 18px;border-top:1px solid var(--line);background:#fafbfc}
          .pp .pp-summary{color:var(--muted);font-size:12.5px;font-variant-numeric:tabular-nums}
          .pp .pp-btn{min-height:40px;padding:9px 16px;border:1px solid #cbd5e1;border-radius:11px;background:#fff;color:var(--ink);font-size:13.5px;font-weight:700;cursor:pointer;transition:background .15s,transform .1s,box-shadow .15s}
          .pp .pp-btn:hover{background:var(--soft)}
          .pp .pp-btn:active{transform:translateY(1px)}
          .pp .pp-btn:disabled{opacity:.5;cursor:not-allowed}
          .pp .pp-btn-primary{border-color:var(--accent);background:linear-gradient(180deg,#f0652f,#e8541e);color:#fff;box-shadow:0 6px 16px -6px rgba(232,84,30,.6)}
          .pp .pp-btn-primary:hover{background:linear-gradient(180deg,#e8541e,#d94a15)}
          .pp .pp-btn-ghost{border-color:transparent;background:transparent;color:#334155}
          .pp .pp-message{margin:0;padding:11px 14px;border:1px solid #c7ecd6;border-radius:12px;background:#effaf3;color:#166534;font-weight:600}
          .pp .pp-message.is-error{border-color:#fecdca;background:#fef3f2;color:#b42318}
          .pp .pp-output{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;padding:18px}
          .pp .pp-out-preview{display:grid;place-items:center;padding:16px;border-radius:14px;background:conic-gradient(#e8edf3 25%,#f6f8fb 0 50%,#e8edf3 0 75%,#f6f8fb 0) 0 0/18px 18px}
          .pp .pp-out-preview img{display:block;max-width:100%;max-height:460px;box-shadow:0 0 0 1px rgba(15,23,42,.15),0 14px 30px -10px rgba(15,23,42,.35)}
          .pp .pp-out-side{display:grid;gap:14px;align-content:start}
          .pp .pp-out-side h3{margin:0;font-size:18px}
          .pp .pp-stats{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;margin:0}
          .pp .pp-stats div{padding:10px 12px;border:1px solid var(--line);border-radius:12px;background:#fafbfc}
          .pp .pp-stats dt{color:var(--muted);font-size:11.5px}
          .pp .pp-stats dd{margin:2px 0 0;font-size:14px;font-weight:700;font-variant-numeric:tabular-nums}
          .pp button:focus-visible,.pp select:focus-visible,.pp .pp-input:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
          @media (max-width:900px){
            .pp .pp-main,.pp .pp-output{grid-template-columns:minmax(0,1fr)}
            .pp .pp-stage{position:static}
            .pp .pp-tabpanel{min-height:0}
          }
          @media (prefers-reduced-motion:reduce){
            .pp .pp-drop,.pp .pp-btn,.pp .pp-chip,.pp .pp-preset,.pp .pp-check,.pp .pp-switch,.pp .pp-switch::after{transition:none}
          }
        `}</style>
      </div>
    </ToolShell>
  );
}