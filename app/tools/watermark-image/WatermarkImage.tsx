"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

type Format = "image/png" | "image/jpeg" | "image/webp" | "image/avif";
type Tab = "content" | "style" | "layout" | "export" | "presets";
type Status = "queued" | "working" | "done" | "error";
type Pos = "tl" | "tc" | "tr" | "ml" | "mc" | "mr" | "bl" | "bc" | "br" | "custom";
type FontKey = "sans" | "serif" | "mono" | "display" | "script";

type WM = {
  mode: "text" | "logo"; text: string; font: FontKey; bold: boolean; italic: boolean; color: string; size: number; opacity: number;
  outline: number; outlineColor: string; shadow: boolean; box: boolean; boxColor: string; boxOpacity: number; blend: string;
  rotation: number; pos: Pos; margin: number; cx: number; cy: number; tile: boolean; gap: number; stagger: boolean;
};
type Exp = { format: Format; quality: number; resize: "original" | "edge"; maxEdge: number; bg: string; suffix: string };
type Result = { url: string; blob: Blob; width: number; height: number; size: number; name: string };
type Item = { id: string; file: File; thumb: string; status: Status; error?: string; result?: Result; srcW?: number; srcH?: number };
type Preview = { id: string; canvas: HTMLCanvasElement; w: number; h: number };
type Logo = { bitmap: ImageBitmap; w: number; h: number; url: string; name: string };
type Saved = { id: string; name: string; wm: WM };

const MAX_FILES = 30;
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 100_000_000;
const MAX_OUTPUT_PIXELS = 60_000_000;
const MAX_SIDE = 16384;
const PREVIEW_EDGE = 1200;
const STORE_KEY = "toolsab-watermark-presets-v1";

const DEFAULT_WM: WM = {
  mode: "text", text: "© Your name", font: "sans", bold: true, italic: false, color: "#ffffff", size: 5, opacity: 80,
  outline: 0, outlineColor: "#000000", shadow: true, box: false, boxColor: "#000000", boxOpacity: 45, blend: "source-over",
  rotation: 0, pos: "br", margin: 3, cx: 0.5, cy: 0.5, tile: false, gap: 80, stagger: true,
};
const DEFAULT_X: Exp = { format: "image/webp", quality: 92, resize: "original", maxEdge: 2048, bg: "#ffffff", suffix: "-watermarked" };

const FONTS: Record<FontKey, { label: string; stack: string }> = {
  sans: { label: "Sans", stack: 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif' },
  serif: { label: "Serif", stack: 'Georgia, "Times New Roman", Times, serif' },
  mono: { label: "Mono", stack: 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace' },
  display: { label: "Display", stack: 'Impact, "Arial Black", "Haettenschweiler", sans-serif' },
  script: { label: "Script", stack: '"Brush Script MT", "Segoe Script", "Lucida Handwriting", cursive' },
};
const BLENDS: Array<[string, string]> = [["source-over", "Normal"], ["multiply", "Multiply"], ["screen", "Screen"], ["overlay", "Overlay"], ["soft-light", "Soft light"], ["difference", "Difference"]];
const POS_GRID: Pos[] = ["tl", "tc", "tr", "ml", "mc", "mr", "bl", "bc", "br"];
const BUILTIN: Array<{ name: string; hint: string; wm: Partial<WM> }> = [
  { name: "Corner copyright", hint: "Small, bottom right", wm: { mode: "text", text: "© Your name", pos: "br", size: 4, opacity: 80, tile: false, rotation: 0, shadow: true, outline: 0, box: false } },
  { name: "Confidential tiles", hint: "Diagonal repeat", wm: { mode: "text", text: "CONFIDENTIAL", tile: true, rotation: -30, size: 6, opacity: 30, gap: 90, outline: 3, outlineColor: "#000000", shadow: false, box: false, stagger: true } },
  { name: "Sample stamp", hint: "Big centred", wm: { mode: "text", text: "SAMPLE", pos: "mc", tile: false, rotation: -20, size: 24, opacity: 38, outline: 2, outlineColor: "#000000", shadow: false, bold: true, box: false, font: "display" } },
  { name: "Signature", hint: "Script, subtle", wm: { mode: "text", text: "Your name", font: "script", bold: false, pos: "br", size: 8, opacity: 88, tile: false, rotation: 0, shadow: true, outline: 0, box: false } },
  { name: "Soft tiled brand", hint: "Light repeat", wm: { mode: "text", text: "© Your name", tile: true, rotation: -25, size: 3.5, opacity: 20, gap: 120, shadow: false, outline: 0, box: false, stagger: true } },
  { name: "Label badge", hint: "Text on a box", wm: { mode: "text", text: "PREVIEW", pos: "tr", size: 5, opacity: 90, box: true, boxColor: "#c44b20", boxOpacity: 100, shadow: false, outline: 0, tile: false, rotation: 0, color: "#ffffff" } },
  { name: "Logo corner", hint: "Needs a logo", wm: { mode: "logo", pos: "br", size: 14, opacity: 85, tile: false, rotation: 0, shadow: true, box: false } },
];
const EXT: Record<Format, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/avif": "avif" };
const LABEL: Record<Format, string> = { "image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WebP", "image/avif": "AVIF" };
const IMAGE_EXT = /\.(png|jpe?g|webp|avif|gif|bmp|svg|ico|tiff?)$/i;

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
function fmtBytes(n: number) { return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`; }
function uid() { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`; }
function safeBase(name: string) { return name.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, "_").trim() || "image"; }
function outName(file: File, x: Exp) { return `${safeBase(file.name)}${x.suffix.replace(/[\\/:*?"<>|]+/g, "")}.${EXT[x.format]}`; }

function sanitizeWM(raw: unknown): WM {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (k: keyof WM, lo: number, hi: number, d: number) => (typeof r[k] === "number" && Number.isFinite(r[k] as number) ? clamp(r[k] as number, lo, hi) : d);
  const str = (k: keyof WM, d: string, max = 200) => (typeof r[k] === "string" ? (r[k] as string).slice(0, max) : d);
  const bool = (k: keyof WM, d: boolean) => (typeof r[k] === "boolean" ? (r[k] as boolean) : d);
  const color = (k: keyof WM, d: string) => (typeof r[k] === "string" && /^#[0-9a-fA-F]{6}$/.test(r[k] as string) ? (r[k] as string) : d);
  const d = DEFAULT_WM;
  return {
    mode: r.mode === "logo" ? "logo" : "text", text: str("text", d.text), font: (r.font as FontKey) in FONTS ? (r.font as FontKey) : d.font,
    bold: bool("bold", d.bold), italic: bool("italic", d.italic), color: color("color", d.color), size: num("size", 1, 40, d.size), opacity: num("opacity", 5, 100, d.opacity),
    outline: num("outline", 0, 10, d.outline), outlineColor: color("outlineColor", d.outlineColor), shadow: bool("shadow", d.shadow), box: bool("box", d.box),
    boxColor: color("boxColor", d.boxColor), boxOpacity: num("boxOpacity", 5, 100, d.boxOpacity),
    blend: BLENDS.some(([k]) => k === r.blend) ? (r.blend as string) : d.blend, rotation: num("rotation", -180, 180, d.rotation),
    pos: [...POS_GRID, "custom"].includes(r.pos as Pos) ? (r.pos as Pos) : d.pos, margin: num("margin", 0, 15, d.margin), cx: num("cx", 0, 1, d.cx), cy: num("cy", 0, 1, d.cy),
    tile: bool("tile", d.tile), gap: num("gap", 0, 300, d.gap), stagger: bool("stagger", d.stagger),
  };
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath(); ctx.moveTo(x + rr, y); ctx.arcTo(x + w, y, x + w, y + h, rr); ctx.arcTo(x + w, y + h, x, y + h, rr); ctx.arcTo(x, y + h, x, y, rr); ctx.arcTo(x, y, x + w, y, rr); ctx.closePath();
}

/** Build the watermark "stamp" at the pixel scale of an image that is W px wide. */
function buildStamp(wm: WM, W: number, logo: Logo | null, name: string): { canvas: HTMLCanvasElement; w: number; h: number } | null {
  const mk = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
  if (wm.mode === "logo") {
    if (!logo) return null;
    const lw = Math.max(4, (W * wm.size) / 100); const lh = (lw * logo.h) / logo.w;
    const boxPad = wm.box ? lw * 0.08 : 0; const shBlur = wm.shadow ? lw * 0.04 : 0;
    const pad = Math.ceil(shBlur * 2 + boxPad);
    const sw = Math.ceil(lw + pad * 2); const sh = Math.ceil(lh + pad * 2);
    if (sw * sh > 120_000_000 || sw > MAX_SIDE || sh > MAX_SIDE) return null;
    const canvas = mk(sw, sh); const ctx = canvas.getContext("2d"); if (!ctx) return null;
    if (wm.box) { ctx.save(); ctx.globalAlpha = wm.boxOpacity / 100; ctx.fillStyle = wm.boxColor; roundRectPath(ctx, pad - boxPad, pad - boxPad, lw + boxPad * 2, lh + boxPad * 2, lw * 0.06); ctx.fill(); ctx.restore(); }
    if (wm.shadow) { ctx.shadowColor = "rgba(0,0,0,.5)"; ctx.shadowBlur = shBlur; ctx.shadowOffsetY = lw * 0.012; }
    ctx.imageSmoothingQuality = "high"; ctx.drawImage(logo.bitmap, pad, pad, lw, lh);
    return { canvas, w: sw, h: sh };
  }
  const date = new Date().toLocaleDateString();
  const raw = wm.text.split("{date}").join(date).split("{name}").join(name).trim();
  if (!raw) return null;
  const lines = raw.split(/\r?\n/).slice(0, 6);
  const mctx = mk(1, 1).getContext("2d"); if (!mctx) return null;
  let fontPx = Math.max(6, (W * wm.size) / 100);
  const setFont = (c: CanvasRenderingContext2D, px: number) => { c.font = `${wm.italic ? "italic " : ""}${wm.bold ? 700 : 400} ${px}px ${FONTS[wm.font].stack}`; };
  const widest = (px: number) => { setFont(mctx, px); return Math.max(...lines.map((l) => mctx.measureText(l || " ").width)); };
  let tw = widest(fontPx); const limit = W * 0.92;
  if (tw > limit) { fontPx = Math.max(6, fontPx * (limit / tw)); tw = widest(fontPx); }
  const lh = fontPx * 1.22; const th = lines.length * lh;
  const lw = wm.outline > 0 ? fontPx * wm.outline * 0.02 : 0;
  const shBlur = wm.shadow ? fontPx * 0.1 : 0; const boxPad = wm.box ? fontPx * 0.35 : 0;
  const pad = Math.ceil(fontPx * 0.12 + lw + shBlur * 1.5 + boxPad);
  const sw = Math.ceil(tw + pad * 2); const sh = Math.ceil(th + pad * 2);
  if (sw * sh > 120_000_000 || sw > MAX_SIDE || sh > MAX_SIDE) return null;
  const canvas = mk(sw, sh); const ctx = canvas.getContext("2d"); if (!ctx) return null;
  if (wm.box) { ctx.save(); ctx.globalAlpha = wm.boxOpacity / 100; ctx.fillStyle = wm.boxColor; const ip = pad - boxPad; roundRectPath(ctx, ip, ip, tw + boxPad * 2, th + boxPad * 2, fontPx * 0.3); ctx.fill(); ctx.restore(); }
  setFont(ctx, fontPx); ctx.textAlign = "center"; ctx.textBaseline = "middle";
  if (wm.shadow) { ctx.shadowColor = "rgba(0,0,0,.55)"; ctx.shadowBlur = shBlur; ctx.shadowOffsetY = fontPx * 0.04; }
  lines.forEach((line, i) => {
    const y = pad + lh * (i + 0.5);
    if (lw > 0) { ctx.strokeStyle = wm.outlineColor; ctx.lineWidth = lw; ctx.lineJoin = "round"; ctx.strokeText(line, sw / 2, y); }
    ctx.fillStyle = wm.color; ctx.fillText(line, sw / 2, y);
  });
  return { canvas, w: sw, h: sh };
}

function applyWatermark(ctx: CanvasRenderingContext2D, W: number, H: number, wm: WM, logo: Logo | null, name: string) {
  const stamp = buildStamp(wm, W, logo, name); if (!stamp) return;
  const { canvas, w: sw, h: sh } = stamp;
  const rad = (wm.rotation * Math.PI) / 180;
  ctx.save();
  ctx.globalAlpha = wm.opacity / 100;
  ctx.globalCompositeOperation = wm.blend as GlobalCompositeOperation;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  if (wm.tile) {
    let stepX = sw * (1 + wm.gap / 100); let stepY = sh * (1 + wm.gap / 100);
    const diag = Math.hypot(W, H);
    const count = ((diag * 2) / stepX) * ((diag * 2) / stepY);
    if (count > 3000) { const f = Math.sqrt(count / 3000); stepX *= f; stepY *= f; }
    ctx.translate(W / 2, H / 2); ctx.rotate(rad);
    const startY = -Math.ceil(diag / stepY) * stepY; const startX = -Math.ceil(diag / stepX) * stepX;
    let row = 0;
    for (let y = startY; y <= diag; y += stepY, row++) {
      const off = wm.stagger && row % 2 === 1 ? stepX / 2 : 0;
      for (let x = startX + off; x <= diag; x += stepX) ctx.drawImage(canvas, x - sw / 2, y - sh / 2);
    }
  } else {
    const s = Math.abs(Math.sin(rad)); const c = Math.abs(Math.cos(rad));
    const bw = sw * c + sh * s; const bh = sw * s + sh * c;
    const m = (Math.min(W, H) * wm.margin) / 100;
    let cx = W / 2; let cy = H / 2;
    if (wm.pos === "custom") { cx = W * wm.cx; cy = H * wm.cy; }
    else {
      const col = wm.pos[1]; const row = wm.pos[0];
      cx = col === "l" ? m + bw / 2 : col === "r" ? W - m - bw / 2 : W / 2;
      cy = row === "t" ? m + bh / 2 : row === "b" ? H - m - bh / 2 : H / 2;
    }
    ctx.translate(cx, cy); ctx.rotate(rad);
    ctx.drawImage(canvas, -sw / 2, -sh / 2);
  }
  ctx.restore();
}

function outputSize(w: number, h: number, x: Exp) {
  const s = x.resize === "edge" ? Math.min(1, x.maxEdge / Math.max(w, h)) : 1;
  return { width: Math.max(1, Math.round(w * s)), height: Math.max(1, Math.round(h * s)) };
}

function renderMarked(canvas: HTMLCanvasElement, source: CanvasImageSource, outW: number, outH: number, wm: WM, logo: Logo | null, name: string, jpegBg: string | null, hide: boolean) {
  canvas.width = outW; canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser could not create an image canvas.");
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, outW, outH);
  if (jpegBg) { ctx.fillStyle = jpegBg; ctx.fillRect(0, 0, outW, outH); }
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, outW, outH);
  if (!hide) applyWatermark(ctx, outW, outH, wm, logo, name);
}

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  try {
    const bmp = await createImageBitmap(file);
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image(); img.src = url; await img.decode();
      if (!img.naturalWidth || !img.naturalHeight) throw new Error("empty");
      return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
    } catch { URL.revokeObjectURL(url); throw new Error("This file could not be decoded as an image."); }
  }
}

function triggerDownload(url: string, name: string) {
  const a = document.createElement("a"); a.href = url; a.download = name; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
}

export default function WatermarkImage() {
  const [items, setItems] = useState<Item[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [wm, setWm] = useState<WM>(DEFAULT_WM);
  const [x, setX] = useState<Exp>(DEFAULT_X);
  const [logo, setLogo] = useState<Logo | null>(null);
  const [pv, setPv] = useState<Preview | null>(null);
  const [tab, setTab] = useState<Tab>("content");
  const [hide, setHide] = useState(false);
  const [busy, setBusy] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [progress, setProgress] = useState(0);
  const [ranKey, setRanKey] = useState("");
  const [dragging, setDragging] = useState(false);
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [avifOk, setAvifOk] = useState(false);
  const [saved, setSaved] = useState<Saved[]>([]);
  const [presetName, setPresetName] = useState("");

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const itemsRef = useRef<Item[]>([]);
  const cancelRef = useRef(false);
  const loadToken = useRef(0);
  itemsRef.current = items;

  const patch = useCallback((p: Partial<WM>) => { setWm((s) => ({ ...s, ...p })); }, []);
  const patchX = useCallback((p: Partial<Exp>) => { setX((s) => ({ ...s, ...p })); }, []);
  const settingsKey = useMemo(() => JSON.stringify({ wm, x, logo: logo?.name ?? "" }), [wm, x, logo]);
  const selected = items.find((i) => i.id === selectedId) ?? items[0];
  const selectedFileId = selected?.id;
  const selectedName = selected ? safeBase(selected.file.name) : "image";

  useEffect(() => {
    try { const c = document.createElement("canvas"); c.width = 1; c.height = 1; setAvifOk(c.toDataURL("image/avif").startsWith("data:image/avif")); } catch { setAvifOk(false); }
    try {
      const raw = window.localStorage.getItem(STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setSaved(parsed.filter((p) => p && typeof p.id === "string" && typeof p.name === "string").slice(0, 12).map((p) => ({ id: p.id, name: String(p.name).slice(0, 40), wm: sanitizeWM(p.wm) })));
      }
    } catch { /* storage unavailable */ }
  }, []);
  useEffect(() => () => { itemsRef.current.forEach((i) => { URL.revokeObjectURL(i.thumb); if (i.result) URL.revokeObjectURL(i.result.url); }); }, []);
  useEffect(() => () => { if (logo) { URL.revokeObjectURL(logo.url); logo.bitmap.close(); } }, [logo]);

  function persist(next: Saved[]) {
    setSaved(next);
    try { window.localStorage.setItem(STORE_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  }

  const addFiles = useCallback((list: File[]) => {
    setError(""); setMessage("");
    const current = itemsRef.current;
    const known = new Set(current.map((i) => `${i.file.name}|${i.file.size}|${i.file.lastModified}`));
    const fresh: Item[] = []; const notes: string[] = [];
    let type = 0; let size = 0; let dup = 0; let limit = 0;
    for (const file of list) {
      if (!(file.type.startsWith("image/") || IMAGE_EXT.test(file.name))) { type++; continue; }
      if (file.size > MAX_FILE_BYTES) { size++; continue; }
      const key = `${file.name}|${file.size}|${file.lastModified}`;
      if (known.has(key)) { dup++; continue; }
      if (current.length + fresh.length >= MAX_FILES) { limit++; continue; }
      known.add(key);
      fresh.push({ id: uid(), file, thumb: URL.createObjectURL(file), status: "queued" });
    }
    if (type) notes.push(`${type} non-image file${type > 1 ? "s" : ""} skipped`);
    if (size) notes.push(`${size} over 100 MB skipped`);
    if (dup) notes.push(`${dup} duplicate${dup > 1 ? "s" : ""} skipped`);
    if (limit) notes.push(`limit of ${MAX_FILES} images reached`);
    if (fresh.length) { setItems((prev) => [...prev, ...fresh]); setSelectedId((id) => id || fresh[0].id); }
    if (notes.length) (fresh.length ? setMessage : setError)(`${fresh.length ? `${fresh.length} added. ` : ""}${notes.join(" · ")}.`);
  }, []);

  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
      if (files.length) { e.preventDefault(); addFiles(files); }
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addFiles]);

  async function loadLogo(file: File) {
    setError("");
    if (!(file.type.startsWith("image/") || IMAGE_EXT.test(file.name))) { setError("Choose an image file for the logo."); return; }
    if (file.size > 20 * 1024 * 1024) { setError("Choose a logo smaller than 20 MB."); return; }
    try {
      const bitmap = await createImageBitmap(file);
      if (bitmap.width * bitmap.height > 40_000_000) { bitmap.close(); throw new Error("The logo is too large. Use an image under 40 megapixels."); }
      setLogo({ bitmap, w: bitmap.width, h: bitmap.height, url: URL.createObjectURL(file), name: file.name });
      patch({ mode: "logo" });
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The logo could not be opened."); }
  }

  useEffect(() => {
    const target = itemsRef.current.find((i) => i.id === selectedFileId);
    if (!target) { setPv(null); return; }
    const token = ++loadToken.current;
    let d: Awaited<ReturnType<typeof decode>> | null = null;
    (async () => {
      try {
        d = await decode(target.file);
        if (token !== loadToken.current) return;
        if (d.width * d.height > MAX_SOURCE_PIXELS) throw new Error("This image is too large to process safely (over 100 megapixels).");
        const s = Math.min(1, PREVIEW_EDGE / Math.max(d.width, d.height));
        const w = Math.max(1, Math.round(d.width * s)); const h = Math.max(1, Math.round(d.height * s));
        const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("Your browser could not create an image canvas.");
        ctx.imageSmoothingQuality = "high"; ctx.drawImage(d.source, 0, 0, w, h);
        const sw = d.width; const sh = d.height;
        setPv({ id: target.id, canvas, w, h });
        setItems((prev) => prev.map((i) => (i.id === target.id ? { ...i, srcW: sw, srcH: sh } : i)));
      } catch (caught) {
        if (token === loadToken.current) { setPv(null); setError(caught instanceof Error ? caught.message : "This browser could not open that image."); setItems((prev) => prev.map((i) => (i.id === target.id ? { ...i, status: "error", error: "Could not open this image." } : i))); }
      } finally { d?.close(); }
    })();
  }, [selectedFileId]);

  const jpegBg = x.format === "image/jpeg" ? x.bg : null;

  useEffect(() => {
    if (!pv || pv.id !== selectedFileId) return;
    const id = requestAnimationFrame(() => {
      const canvas = canvasRef.current; if (!canvas) return;
      try { renderMarked(canvas, pv.canvas, pv.w, pv.h, wm, logo, selectedName, jpegBg, hide); } catch { /* preview errors are non-fatal */ }
    });
    return () => cancelAnimationFrame(id);
  }, [pv, wm, logo, jpegBg, hide, selectedFileId, selectedName]);

  function updateFromPointer(e: React.PointerEvent) {
    const canvas = canvasRef.current; if (!canvas) return;
    const rect = canvas.getBoundingClientRect(); if (!rect.width || !rect.height) return;
    patch({ pos: "custom", cx: clamp((e.clientX - rect.left) / rect.width, 0, 1), cy: clamp((e.clientY - rect.top) / rect.height, 0, 1) });
  }

  function removeItem(id: string) {
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) { URL.revokeObjectURL(target.thumb); if (target.result) URL.revokeObjectURL(target.result.url); }
      const next = prev.filter((i) => i.id !== id);
      if (id === selectedId) setSelectedId(next[0]?.id ?? "");
      return next;
    });
  }
  function clearAll() {
    cancelRef.current = true;
    itemsRef.current.forEach((i) => { URL.revokeObjectURL(i.thumb); if (i.result) URL.revokeObjectURL(i.result.url); });
    setItems([]); setSelectedId(""); setPv(null); setRanKey(""); setProgress(0); setError(""); setMessage(""); setBusy(false);
  }
  function reset() { clearAll(); setWm(DEFAULT_WM); setX(DEFAULT_X); setLogo(null); setTab("content"); setHide(false); }

  function validate(): string {
    if (!items.length) return "Add at least one image first.";
    if (wm.mode === "text" && !wm.text.trim()) return "Enter watermark text before exporting.";
    if (wm.mode === "logo" && !logo) return "Upload a logo before exporting.";
    if (x.resize === "edge" && !(x.maxEdge >= 16 && x.maxEdge <= MAX_SIDE)) return `Maximum edge must be between 16 and ${MAX_SIDE.toLocaleString()} pixels.`;
    return "";
  }

  async function exportAll() {
    const problem = validate();
    if (problem) { setError(problem); return; }
    setError(""); setMessage("");
    cancelRef.current = false; setBusy(true); setProgress(0);
    const snapWm = wm; const snapX = x; const snapLogo = logo; const key = settingsKey;
    const bg = snapX.format === "image/jpeg" ? snapX.bg : null;
    const ids = itemsRef.current.map((i) => i.id);
    let ok = 0; let fail = 0;
    for (let n = 0; n < ids.length; n++) {
      if (cancelRef.current) break;
      const id = ids[n];
      const input = itemsRef.current.find((i) => i.id === id); if (!input) continue;
      setItems((prev) => prev.map((i) => { if (i.id !== id) return i; if (i.result) URL.revokeObjectURL(i.result.url); return { ...i, status: "working", error: undefined, result: undefined }; }));
      await new Promise((r) => setTimeout(r, 0));
      let d: Awaited<ReturnType<typeof decode>> | null = null;
      try {
        d = await decode(input.file);
        if (d.width * d.height > MAX_SOURCE_PIXELS) throw new Error("Image exceeds the 100-megapixel source limit.");
        const dims = outputSize(d.width, d.height, snapX);
        if (dims.width > MAX_SIDE || dims.height > MAX_SIDE) throw new Error(`Output side exceeds ${MAX_SIDE.toLocaleString()} px. Use a smaller maximum edge.`);
        if (dims.width * dims.height > MAX_OUTPUT_PIXELS) throw new Error("Output dimensions exceed the safe browser limit. Use a smaller maximum edge.");
        const canvas = document.createElement("canvas");
        renderMarked(canvas, d.source, dims.width, dims.height, snapWm, snapLogo, safeBase(input.file.name), bg, false);
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(`Your browser could not export ${LABEL[snapX.format]}.`))), snapX.format, snapX.format === "image/png" ? undefined : snapX.quality / 100));
        if (blob.type !== snapX.format) throw new Error(`This browser exported ${blob.type || "an unknown format"} instead of ${LABEL[snapX.format]}.`);
        const result: Result = { url: URL.createObjectURL(blob), blob, width: dims.width, height: dims.height, size: blob.size, name: outName(input.file, snapX) };
        ok++;
        setItems((prev) => prev.map((i) => (i.id === id ? { ...i, status: "done", result } : i)));
      } catch (caught) {
        fail++;
        setItems((prev) => prev.map((i) => (i.id === id ? { ...i, status: "error", error: caught instanceof Error ? caught.message : "Export failed." } : i)));
      } finally { d?.close(); setProgress(Math.round(((n + 1) / ids.length) * 100)); }
    }
    setBusy(false);
    if (cancelRef.current) {
      setMessage(`Stopped after ${ok} image${ok === 1 ? "" : "s"}.`);
      setItems((prev) => prev.map((i) => (i.status === "working" ? { ...i, status: "queued" } : i)));
    } else { setRanKey(key); setMessage(`${ok} of ${ids.length} image${ids.length === 1 ? "" : "s"} watermarked${fail ? ` · ${fail} failed` : ""}.`); }
  }

  async function downloadZip() {
    const done = itemsRef.current.filter((i) => i.result); if (!done.length) return;
    setZipping(true); setError("");
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip(); const used = new Map<string, number>();
      for (const i of done) {
        const base = i.result!.name; const count = used.get(base) ?? 0; used.set(base, count + 1);
        zip.file(count ? base.replace(/(\.[^.]+)$/, `-${count + 1}$1`) : base, i.result!.blob);
      }
      const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
      const url = URL.createObjectURL(blob);
      triggerDownload(url, `toolsab-watermarked-${Date.now()}.zip`);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch { setError("The ZIP archive could not be created. Download images individually instead."); }
    finally { setZipping(false); }
  }

  function applyPreset(p: Partial<WM>) { setWm((s) => ({ ...sanitizeWM({ ...s, ...p }) })); setMessage(""); }
  function savePreset() {
    const name = presetName.trim().slice(0, 40);
    if (!name) { setError("Give the preset a name first."); return; }
    setError("");
    const entry: Saved = { id: uid(), name, wm };
    persist([entry, ...saved.filter((s) => s.name !== name)].slice(0, 12));
    setPresetName(""); setMessage(`Preset “${name}” saved in this browser. Logos are not stored.`);
  }

  const formats: Format[] = avifOk ? ["image/webp", "image/jpeg", "image/png", "image/avif"] : ["image/webp", "image/jpeg", "image/png"];
  const done = items.filter((i) => i.result);
  const stale = done.length > 0 && ranKey !== "" && ranKey !== settingsKey;
  const outDims = selected?.srcW && selected?.srcH ? outputSize(selected.srcW, selected.srcH, x) : null;
  const logoMissing = wm.mode === "logo" && !logo;
  const emptyText = wm.mode === "text" && !wm.text.trim();

  const rng = (label: string, value: number, min: number, max: number, step: number, origin: number, onChange: (v: number) => void, fmt?: (v: number) => string, disabled = false) => {
    const span = max - min || 1; const p = ((value - min) / span) * 100; const o = ((origin - min) / span) * 100;
    const style = { "--lo": `${Math.min(p, o)}%`, "--hi": `${Math.max(p, o)}%` } as React.CSSProperties;
    return <div className={`wm-slider${value !== origin ? " is-changed" : ""}`}>
      <div className="wm-slider-top"><span>{label}</span><b>{fmt ? fmt(value) : value}</b></div>
      <input className="wm-range" type="range" min={min} max={max} step={step} value={value} style={style} disabled={disabled} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} onDoubleClick={() => onChange(origin)} />
    </div>;
  };

  return <ToolShell title="Watermark Image" wide onReset={reset}><div className="wm">
    <div className="wm-hero">
      <div><span className="wm-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><h2>Watermark studio</h2><p>Text or logo watermarks with drag-to-place, tiling, rotation, outline, shadow, blend modes, saved presets and batch export with ZIP. Everything runs in your browser.</p></div>
      <span className="wm-badge">🔒 Files never leave your browser</span>
    </div>

    {items.length === 0 && <label className={`wm-drop${dragging ? " is-drag" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(Array.from(e.dataTransfer.files)); }}>
      <span className="wm-drop-icon">＋</span>
      <strong>{dragging ? "Drop to add" : "Drop images, click to browse, or paste"}</strong>
      <small>Up to {MAX_FILES} images · 100 MB each · the same watermark is applied to every image</small>
      <input type="file" accept="image/*" multiple onChange={(e) => { const picked = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = ""; addFiles(picked); }} />
    </label>}

    {items.length > 0 && <div className="wm-layout">
      <section className="wm-card">
        <div className="wm-toolbar">
          <span className="wm-hint">{wm.tile ? "Tiled watermark covers the whole image" : "Drag on the image to place the watermark"}</span>
          <button type="button" className={hide ? "on" : ""} onClick={() => setHide((h) => !h)}>{hide ? "Showing original" : "Hide watermark"}</button>
        </div>
        <div className="wm-stage">
          <div className={`wm-canvaswrap${wm.tile ? "" : " is-draggable"}${moving ? " is-moving" : ""}`}
            onPointerDown={(e) => { if (wm.tile || hide) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); setMoving(true); updateFromPointer(e); }}
            onPointerMove={(e) => { if (moving) updateFromPointer(e); }}
            onPointerUp={() => setMoving(false)} onPointerCancel={() => setMoving(false)}>
            <canvas ref={canvasRef} className="wm-canvas" aria-label="Live watermark preview" />
          </div>
          {!pv && <div className="wm-loading">Loading…</div>}
        </div>
        <div className="wm-info"><span>{selected?.file.name} · {fmtBytes(selected?.file.size ?? 0)}{selected?.srcW ? ` · ${selected.srcW}×${selected.srcH}px` : ""}</span><b>{outDims ? `→ ${outDims.width}×${outDims.height}px` : ""}</b></div>
        {(logoMissing || emptyText) && <p className="wm-warn">{logoMissing ? "Upload a logo in the Content tab to see it here." : "Enter some watermark text to see it here."}</p>}

        <div className="wm-strip">
          {items.map((i) => <div key={i.id} className={`wm-chip${i.id === selected?.id ? " is-active" : ""}`}>
            <button type="button" className="wm-chip-img" onClick={() => setSelectedId(i.id)} aria-label={`Select ${i.file.name}`}><img src={i.thumb} alt="" /></button>
            <span className={`wm-dotstatus is-${i.status}`} title={i.error ?? i.status} />
            <button type="button" className="wm-chip-x" disabled={busy} onClick={() => removeItem(i.id)} aria-label={`Remove ${i.file.name}`}>✕</button>
          </div>)}
          {items.length < MAX_FILES && <label className="wm-chip wm-add" aria-label="Add more images">＋<input type="file" accept="image/*" multiple disabled={busy} onChange={(e) => { const picked = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = ""; addFiles(picked); }} /></label>}
        </div>
      </section>

      <section className="wm-card">
        <div className="wm-tabs" role="tablist">{([["content", "Content"], ["style", "Style"], ["layout", "Layout"], ["export", "Export"], ["presets", "Presets"]] as Array<[Tab, string]>).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}</div>

        {tab === "content" && <div className="wm-panel">
          <div className="wm-seg" role="radiogroup" aria-label="Watermark type">
            <button type="button" role="radio" aria-checked={wm.mode === "text"} className={wm.mode === "text" ? "on" : ""} onClick={() => patch({ mode: "text" })}>Text</button>
            <button type="button" role="radio" aria-checked={wm.mode === "logo"} className={wm.mode === "logo" ? "on" : ""} onClick={() => patch({ mode: "logo" })}>Logo / image</button>
          </div>
          {wm.mode === "text" ? <>
            <label className="wm-field"><span>Watermark text</span>
              <textarea className="tool-input wm-text" rows={2} maxLength={200} value={wm.text} onChange={(e) => patch({ text: e.target.value })} />
              <small>Up to 6 lines. Use {"{name}"} for the file name and {"{date}"} for today’s date.</small>
            </label>
            <div className="wm-field"><span>Font</span><div className="wm-chips">{(Object.keys(FONTS) as FontKey[]).map((f) => <button key={f} type="button" className={wm.font === f ? "on" : ""} style={{ fontFamily: FONTS[f].stack }} onClick={() => patch({ font: f })}>{FONTS[f].label}</button>)}</div></div>
            <div className="wm-chips">
              <button type="button" className={wm.bold ? "on" : ""} onClick={() => patch({ bold: !wm.bold })}><b>B</b> Bold</button>
              <button type="button" className={wm.italic ? "on" : ""} onClick={() => patch({ italic: !wm.italic })}><i>I</i> Italic</button>
            </div>
          </> : <div className="wm-field"><span>Logo</span>
            {logo ? <div className="wm-logo"><img src={logo.url} alt="Logo preview" /><div><strong>{logo.name}</strong><small>{logo.w}×{logo.h}px</small></div><button type="button" className="wm-mini" onClick={() => { setLogo(null); }} disabled={busy}>Remove</button></div> : null}
            <label className="wm-upload">{logo ? "Replace logo" : "Choose logo (PNG with transparency works best)"}<input type="file" accept="image/*" disabled={busy} onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (f) void loadLogo(f); }} /></label>
          </div>}
          {rng(wm.mode === "logo" ? "Logo width · % of image" : "Text size · % of image width", wm.size, 1, 40, 0.5, DEFAULT_WM.size, (v) => patch({ size: v }), (v) => `${v}%`)}
          {rng("Opacity", wm.opacity, 5, 100, 1, 100, (v) => patch({ opacity: v }), (v) => `${v}%`)}
        </div>}

        {tab === "style" && <div className="wm-panel">
          {wm.mode === "text" && <label className="wm-field"><span>Text colour</span><div className="wm-color"><input type="color" value={wm.color} onChange={(e) => patch({ color: e.target.value })} aria-label="Text colour" /><code>{wm.color.toUpperCase()}</code></div></label>}
          {wm.mode === "text" && <>
            {rng("Outline", wm.outline, 0, 10, 1, 0, (v) => patch({ outline: v }), (v) => (v ? `${v}` : "Off"))}
            {wm.outline > 0 && <label className="wm-field"><span>Outline colour</span><div className="wm-color"><input type="color" value={wm.outlineColor} onChange={(e) => patch({ outlineColor: e.target.value })} aria-label="Outline colour" /><code>{wm.outlineColor.toUpperCase()}</code></div></label>}
          </>}
          <label className="wm-check"><input type="checkbox" checked={wm.shadow} onChange={(e) => patch({ shadow: e.target.checked })} /> Soft drop shadow</label>
          <label className="wm-check"><input type="checkbox" checked={wm.box} onChange={(e) => patch({ box: e.target.checked })} /> Background box</label>
          {wm.box && <>
            <label className="wm-field"><span>Box colour</span><div className="wm-color"><input type="color" value={wm.boxColor} onChange={(e) => patch({ boxColor: e.target.value })} aria-label="Box colour" /><code>{wm.boxColor.toUpperCase()}</code></div></label>
            {rng("Box opacity", wm.boxOpacity, 5, 100, 1, 100, (v) => patch({ boxOpacity: v }), (v) => `${v}%`)}
          </>}
          <label className="wm-field"><span>Blend mode</span>
            <select className="tool-input" value={wm.blend} onChange={(e) => patch({ blend: e.target.value })}>{BLENDS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </label>
        </div>}

        {tab === "layout" && <div className="wm-panel">
          <label className="wm-check"><input type="checkbox" checked={wm.tile} onChange={(e) => patch({ tile: e.target.checked })} /> Repeat as a tiled pattern</label>
          {!wm.tile && <div className="wm-field"><span>Position</span>
            <div className="wm-grid" role="radiogroup" aria-label="Position">{POS_GRID.map((p) => <button key={p} type="button" role="radio" aria-checked={wm.pos === p} className={wm.pos === p ? "on" : ""} onClick={() => patch({ pos: p })} aria-label={p}><i /></button>)}</div>
            <small>{wm.pos === "custom" ? "Custom position set by dragging on the preview." : "Or drag the watermark on the preview for a custom position."}</small>
          </div>}
          {!wm.tile && wm.pos !== "custom" && rng("Edge margin · % of shorter side", wm.margin, 0, 15, 0.5, DEFAULT_WM.margin, (v) => patch({ margin: v }), (v) => `${v}%`)}
          {!wm.tile && wm.pos === "custom" && <>
            {rng("Horizontal", Math.round(wm.cx * 100), 0, 100, 1, 50, (v) => patch({ cx: v / 100 }), (v) => `${v}%`)}
            {rng("Vertical", Math.round(wm.cy * 100), 0, 100, 1, 50, (v) => patch({ cy: v / 100 }), (v) => `${v}%`)}
          </>}
          {rng("Rotation", wm.rotation, -180, 180, 1, 0, (v) => patch({ rotation: v }), (v) => `${v}°`)}
          {wm.tile && <>
            {rng("Tile spacing", wm.gap, 0, 300, 5, DEFAULT_WM.gap, (v) => patch({ gap: v }), (v) => `${v}%`)}
            <label className="wm-check"><input type="checkbox" checked={wm.stagger} onChange={(e) => patch({ stagger: e.target.checked })} /> Stagger alternate rows</label>
          </>}
        </div>}

        {tab === "export" && <div className="wm-panel">
          <div className="wm-field"><span>Format</span><div className="wm-seg" role="radiogroup">{formats.map((f) => <button key={f} type="button" role="radio" aria-checked={x.format === f} className={x.format === f ? "on" : ""} onClick={() => patchX({ format: f })} disabled={busy}>{LABEL[f]}</button>)}</div></div>
          {x.format !== "image/png" && rng("Quality", x.quality, 30, 100, 1, 100, (v) => patchX({ quality: v }), (v) => `${v}%`, busy)}
          {x.format === "image/jpeg" && <label className="wm-field"><span>Background for transparent areas</span><div className="wm-color"><input type="color" value={x.bg} onChange={(e) => patchX({ bg: e.target.value })} aria-label="JPEG background" /><code>{x.bg.toUpperCase()}</code></div></label>}
          <div className="wm-field"><span>Size</span>
            <div className="wm-seg" role="radiogroup"><button type="button" role="radio" aria-checked={x.resize === "original"} className={x.resize === "original" ? "on" : ""} onClick={() => patchX({ resize: "original" })} disabled={busy}>Original</button><button type="button" role="radio" aria-checked={x.resize === "edge"} className={x.resize === "edge" ? "on" : ""} onClick={() => patchX({ resize: "edge" })} disabled={busy}>Max edge</button></div>
            {x.resize === "edge" && <div className="wm-inline"><input className="tool-input wm-num" type="number" min={16} max={MAX_SIDE} value={x.maxEdge} onChange={(e) => patchX({ maxEdge: Math.round(Number(e.target.value)) })} disabled={busy} /><em>px longest side · never upscales</em></div>}
          </div>
          <label className="wm-field"><span>File name suffix</span><input className="tool-input" type="text" maxLength={30} value={x.suffix} onChange={(e) => patchX({ suffix: e.target.value })} disabled={busy} /><small>Example: {selected ? outName(selected.file, x) : `photo${x.suffix}.${EXT[x.format]}`}</small></label>
        </div>}

        {tab === "presets" && <div className="wm-panel">
          <div className="wm-field"><span>Quick styles</span>
            <div className="wm-presets">{BUILTIN.map((p) => <button key={p.name} type="button" className="wm-preset" onClick={() => applyPreset(p.wm)}><strong>{p.name}</strong><small>{p.hint}</small></button>)}</div>
          </div>
          <div className="wm-field"><span>Save current style</span>
            <div className="wm-inline"><input className="tool-input" type="text" maxLength={40} placeholder="Preset name" value={presetName} onChange={(e) => setPresetName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") savePreset(); }} /><button type="button" className="wm-mini" onClick={savePreset}>Save</button></div>
          </div>
          {saved.length > 0 && <div className="wm-field"><span>Your presets</span>
            <ul className="wm-saved">{saved.map((s) => <li key={s.id}><button type="button" onClick={() => applyPreset(s.wm)}>{s.name}</button><button type="button" className="wm-x" aria-label={`Delete ${s.name}`} onClick={() => persist(saved.filter((p) => p.id !== s.id))}>✕</button></li>)}</ul>
          </div>}
        </div>}

        <div className="wm-actions">
          {!busy
            ? <button className="btn" type="button" onClick={() => void exportAll()} disabled={!items.length}>{stale ? "Re-export with new settings" : `Export ${items.length} image${items.length === 1 ? "" : "s"}`}</button>
            : <button className="btn" type="button" onClick={() => { cancelRef.current = true; }}>Stop ({progress}%)</button>}
          <button type="button" className="wm-ghost" onClick={clearAll} disabled={busy}>Clear all</button>
        </div>
        {busy && <div className="wm-bar" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${progress}%` }} /></div>}
      </section>
    </div>}

    {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}
    {stale && !busy && <p className="wm-stale">Settings changed since the last export. Press “Re-export” to apply them.</p>}

    {done.length > 0 && <section className="wm-card">
      <div className="wm-head"><h3>Results</h3>{done.length > 1 && <button className="btn" type="button" onClick={() => void downloadZip()} disabled={zipping || busy}>{zipping ? "Building ZIP…" : `Download all (${done.length}) as ZIP`}</button>}</div>
      <div className="wm-results">
        {done.map((i) => <article key={i.id} className="wm-res">
          <div className="wm-resimg"><img src={i.result!.url} alt={`Watermarked ${i.file.name}`} /></div>
          <p>{i.result!.name}<br /><small>{i.result!.width}×{i.result!.height}px · {fmtBytes(i.result!.size)}</small></p>
          <button className="btn" type="button" onClick={() => triggerDownload(i.result!.url, i.result!.name)}>Download</button>
        </article>)}
      </div>
    </section>}
    {items.some((i) => i.status === "error") && <section className="wm-card"><h3>Problems</h3><ul className="wm-errs">{items.filter((i) => i.status === "error").map((i) => <li key={i.id}><b>{i.file.name}</b>: {i.error}</li>)}</ul></section>}

    <style jsx global>{`
      .wm{display:grid;gap:18px;color:#172033}
      .wm-hero{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:center;padding:20px 22px;border-radius:18px;background:linear-gradient(135deg,#fff3ec,#fff 60%);border:1px solid #ffe0d0}
      .wm-hero h2{margin:4px 0;font-size:22px;letter-spacing:-.01em}
      .wm-hero p{margin:0;color:#5b667a;font-size:13px;line-height:1.5;max-width:640px}
      .wm-eyebrow{font-size:10.5px;font-weight:800;letter-spacing:.12em;color:#c44b20}
      .wm-badge{padding:7px 12px;border-radius:999px;background:#e9f9ef;color:#17703a;font-size:12px;font-weight:700}
      .wm-drop{position:relative;display:grid;gap:6px;justify-items:center;text-align:center;padding:52px 18px;border:2px dashed #d6deea;border-radius:18px;background:linear-gradient(135deg,#fff7f2,#fff);cursor:pointer;transition:all .18s}
      .wm-drop:hover,.wm-drop:focus-within,.wm-drop.is-drag{border-color:#ff7a47;box-shadow:0 0 0 4px rgba(255,90,31,.1)}
      .wm-drop strong{font-size:15px}.wm-drop small{color:#687489;font-size:12px}
      .wm-drop-icon{display:grid;width:44px;height:44px;place-items:center;border-radius:13px;color:#c44b20;background:#fff0e8;font-size:26px}
      .wm-drop input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
      .wm-layout{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(310px,1fr);gap:18px;align-items:start}
      .wm-card{padding:16px;border:1px solid #e5e9f0;border-radius:18px;background:#fff;box-shadow:0 8px 28px rgba(23,32,51,.05)}
      .wm-card h3{margin:0 0 12px;font-size:15px}
      .wm-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px}.wm-head h3{margin:0}
      .wm-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-bottom:12px}
      .wm-hint{font-size:12px;color:#687489;font-weight:600}
      .wm-toolbar button,.wm-mini,.wm-ghost{padding:7px 11px;border:1px solid #e1e6ee;border-radius:10px;background:#fff;font-size:12px;font-weight:700;color:#445068;cursor:pointer}
      .wm-toolbar button:hover,.wm-mini:hover:not(:disabled),.wm-ghost:hover:not(:disabled){border-color:#ff7a47;color:#c44b20}
      .wm-toolbar button.on{background:#fff0e8;border-color:#ff7a47;color:#c44b20}
      .wm-mini:disabled,.wm-ghost:disabled{opacity:.45;cursor:not-allowed}
      .wm-stage{position:relative;display:grid;place-items:center;padding:14px;border-radius:14px;border:1px solid #e5e9f0;background:#f6f8fb;min-height:240px}
      .wm-canvaswrap{position:relative;display:inline-block;line-height:0;border-radius:4px;overflow:hidden;box-shadow:0 6px 24px rgba(23,32,51,.15);background:repeating-conic-gradient(#e9edf3 0 25%,#fff 0 50%) 0 0/16px 16px}
      .wm-canvaswrap.is-draggable{cursor:grab;touch-action:none}
      .wm-canvaswrap.is-moving{cursor:grabbing}
      .wm-canvas{display:block;max-width:100%;max-height:540px;width:auto;height:auto;user-select:none;-webkit-user-select:none}
      .wm-loading{position:absolute;inset:0;display:grid;place-items:center;background:rgba(255,255,255,.7);font-weight:700;font-size:13px;color:#5b667a;border-radius:14px}
      .wm-info{display:flex;flex-wrap:wrap;gap:8px 14px;justify-content:space-between;margin-top:10px;font-size:11.5px;color:#687489;overflow-wrap:anywhere}
      .wm-info b{color:#c44b20}
      .wm-warn{margin:10px 0 0;padding:9px 12px;border-radius:10px;background:#fff7e6;color:#8a5a00;font-size:12px;font-weight:600}
      .wm-strip{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
      .wm-chip{position:relative;width:58px;height:58px;border:2px solid transparent;border-radius:12px;background:#eef1f6}
      .wm-chip.is-active{border-color:#ff5a1f;box-shadow:0 0 0 3px rgba(255,90,31,.15)}
      .wm-chip-img{display:block;width:100%;height:100%;padding:0;border:0;border-radius:10px;overflow:hidden;background:none;cursor:pointer}
      .wm-chip-img img{width:100%;height:100%;object-fit:cover;display:block}
      .wm-chip-x{position:absolute;top:-7px;right:-7px;width:20px;height:20px;padding:0;border:1px solid #e1e6ee;border-radius:50%;background:#fff;font-size:10px;cursor:pointer;color:#445068;line-height:1}
      .wm-chip-x:hover:not(:disabled){border-color:#c0392b;color:#c0392b}
      .wm-dotstatus{position:absolute;left:4px;bottom:4px;width:10px;height:10px;border-radius:50%;border:2px solid #fff;background:#c9d1de}
      .wm-dotstatus.is-done{background:#22a55a}.wm-dotstatus.is-error{background:#d6453a}.wm-dotstatus.is-working{background:#ff9a5c}
      .wm-add{display:grid;place-items:center;border:2px dashed #d6deea;background:#fff7f2;color:#c44b20;font-size:22px;cursor:pointer}
      .wm-add input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
      .wm-tabs{display:flex;gap:3px;padding:4px;border-radius:12px;background:#f1f4f9;margin-bottom:14px}
      .wm-tabs button{flex:1;padding:8px 4px;border:0;border-radius:9px;background:transparent;font-weight:700;font-size:12px;color:#445068;cursor:pointer}
      .wm-tabs button.on{background:#fff;color:#c44b20;box-shadow:0 2px 8px rgba(23,32,51,.1)}
      .wm-panel{display:grid;gap:14px}
      .wm-field{display:grid;gap:7px;font-size:12.5px;font-weight:700}
      .wm-field small{font-weight:500;color:#687489;font-size:11.5px;line-height:1.45}
      .wm-text{resize:vertical;min-height:58px;font-family:inherit}
      .wm-chips{display:flex;flex-wrap:wrap;gap:6px}
      .wm-chips button{padding:7px 12px;border:1px solid #e1e6ee;border-radius:10px;background:#fff;font-size:13px;color:#445068;cursor:pointer}
      .wm-chips button.on{border-color:#ff7a47;background:#fff0e8;color:#c44b20}
      .wm-seg{display:flex;flex-wrap:wrap;gap:4px;padding:4px;border-radius:12px;background:#f1f4f9}
      .wm-seg button{flex:1;min-width:70px;padding:8px 10px;border:0;border-radius:9px;background:transparent;font-weight:700;font-size:12px;color:#445068;cursor:pointer}
      .wm-seg button.on{background:#fff;color:#c44b20;box-shadow:0 2px 8px rgba(23,32,51,.1)}
      .wm-seg button:disabled{opacity:.5;cursor:not-allowed}
      .wm-check{display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;cursor:pointer}
      .wm-check input{accent-color:#ff5a1f;width:16px;height:16px}
      .wm-color{display:flex;align-items:center;gap:10px}
      .wm-color input{width:44px;height:34px;padding:0;border:1px solid #e1e6ee;border-radius:8px;background:#fff;cursor:pointer}
      .wm-inline{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .wm-inline em{font-style:normal;font-weight:500;color:#687489;font-size:11.5px}
      .wm-num{max-width:110px}
      .wm-logo{display:flex;align-items:center;gap:10px;padding:8px;border:1px solid #e5e9f0;border-radius:12px;background:#fbfcfe}
      .wm-logo img{width:48px;height:48px;object-fit:contain;border-radius:8px;background:repeating-conic-gradient(#f1f4f9 0 25%,#fff 0 50%) 0 0/10px 10px}
      .wm-logo div{flex:1;min-width:0;display:grid;gap:2px}.wm-logo strong{font-size:12px;overflow-wrap:anywhere}.wm-logo small{font-weight:500;color:#687489;font-size:11px}
      .wm-upload{position:relative;display:grid;place-items:center;padding:14px;border:2px dashed #d6deea;border-radius:12px;background:#fff7f2;color:#c44b20;font-size:12.5px;font-weight:700;text-align:center;cursor:pointer}
      .wm-upload:hover,.wm-upload:focus-within{border-color:#ff7a47}
      .wm-upload input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
      .wm-grid{display:grid;grid-template-columns:repeat(3,44px);gap:6px}
      .wm-grid button{position:relative;height:36px;border:1px solid #e1e6ee;border-radius:9px;background:#fff;cursor:pointer}
      .wm-grid button i{position:absolute;left:50%;top:50%;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;border-radius:50%;background:#c9d1de}
      .wm-grid button.on{border-color:#ff7a47;background:#fff0e8}.wm-grid button.on i{background:#ff5a1f}
      .wm-slider{display:grid;gap:4px;padding:10px 12px 6px;border:1px solid #eef1f6;border-radius:14px;background:#fbfcfe;transition:border-color .15s,background .15s}
      .wm-slider:hover{border-color:#ffd2bd;background:#fff}
      .wm-slider.is-changed{border-color:#ffd2bd;background:linear-gradient(135deg,#fff8f4,#fff)}
      .wm-slider-top{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12.5px;font-weight:700}
      .wm-slider-top b{min-width:46px;padding:3px 9px;border-radius:999px;background:#eef1f6;color:#445068;font-size:11.5px;font-weight:800;text-align:center;font-variant-numeric:tabular-nums}
      .wm-slider.is-changed .wm-slider-top b{background:#fff0e8;color:#c44b20}
      .wm-range{-webkit-appearance:none;appearance:none;display:block;width:100%;height:24px;margin:0;padding:0;background:transparent;cursor:pointer;accent-color:#ff5a1f;--lo:0%;--hi:0%}
      .wm-range:focus{outline:none}
      .wm-range::-webkit-slider-runnable-track{height:6px;border-radius:999px;background:linear-gradient(90deg,#e3e8f0 var(--lo),#ff7a47 var(--lo),#ff5a1f var(--hi),#e3e8f0 var(--hi))}
      .wm-range::-moz-range-track{height:6px;border-radius:999px;background:linear-gradient(90deg,#e3e8f0 var(--lo),#ff7a47 var(--lo),#ff5a1f var(--hi),#e3e8f0 var(--hi))}
      .wm-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:18px;height:18px;margin-top:-6px;border-radius:50%;background:#fff;border:3px solid #ff5a1f;box-shadow:0 2px 6px rgba(196,75,32,.35);transition:transform .12s,box-shadow .12s}
      .wm-range::-moz-range-thumb{width:12px;height:12px;border-radius:50%;background:#fff;border:3px solid #ff5a1f;box-shadow:0 2px 6px rgba(196,75,32,.35)}
      .wm-range:hover::-webkit-slider-thumb{transform:scale(1.12)}
      .wm-range:active::-webkit-slider-thumb{transform:scale(1.2);box-shadow:0 0 0 6px rgba(255,90,31,.15)}
      .wm-range:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 5px rgba(255,90,31,.25)}
      .wm-range:focus-visible::-moz-range-thumb{box-shadow:0 0 0 5px rgba(255,90,31,.25)}
      .wm-range:disabled{opacity:.5;cursor:not-allowed}
      .wm-presets{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:8px}
      .wm-preset{display:grid;gap:2px;text-align:left;padding:10px 12px;border:1px solid #e1e6ee;border-radius:12px;background:#fff;cursor:pointer}
      .wm-preset:hover{border-color:#ff7a47;background:#fff8f4}
      .wm-preset strong{font-size:12.5px;color:#172033}.wm-preset small{font-size:11px;color:#687489;font-weight:500}
      .wm-saved{list-style:none;margin:0;padding:0;display:grid;gap:6px}
      .wm-saved li{display:flex;gap:6px}
      .wm-saved li button:first-child{flex:1;text-align:left;padding:8px 12px;border:1px solid #e1e6ee;border-radius:10px;background:#fff;font-weight:700;font-size:12.5px;cursor:pointer;color:#172033}
      .wm-saved li button:first-child:hover{border-color:#ff7a47;color:#c44b20}
      .wm-x{width:34px;border:1px solid #e1e6ee;border-radius:10px;background:#fff;cursor:pointer;color:#445068}
      .wm-x:hover{border-color:#c0392b;color:#c0392b}
      .wm-actions{display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-top:16px}
      .wm-bar{height:8px;margin-top:14px;border-radius:99px;background:#eef1f6;overflow:hidden}
      .wm-bar i{display:block;height:100%;background:linear-gradient(90deg,#ff7a47,#ff5a1f);transition:width .25s}
      .wm-stale{margin:0;padding:10px 14px;border-radius:12px;background:#fff7e6;color:#8a5a00;font-size:12.5px;font-weight:600}
      .wm-results{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px}
      .wm-res{display:grid;gap:8px;padding:10px;border:1px solid #e5e9f0;border-radius:14px;background:#fbfcfe}
      .wm-res p{margin:0;font-size:12px;font-weight:700;overflow-wrap:anywhere}.wm-res small{font-weight:500;color:#687489}
      .wm-resimg{display:grid;place-items:center;height:170px;border-radius:10px;background:repeating-conic-gradient(#f1f4f9 0 25%,#fff 0 50%) 0 0/16px 16px;overflow:hidden}
      .wm-resimg img{max-width:100%;max-height:100%;object-fit:contain;display:block}
      .wm-errs{margin:0;padding-left:18px;font-size:12.5px;color:#c0392b;display:grid;gap:4px}
      @media(max-width:900px){.wm-layout{grid-template-columns:1fr}}
    `}</style>
  </div></ToolShell>;
}