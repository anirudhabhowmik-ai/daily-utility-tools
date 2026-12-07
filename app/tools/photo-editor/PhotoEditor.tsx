"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

type Format = "image/png" | "image/jpeg" | "image/webp" | "image/avif";
type Tab = "adjust" | "looks" | "crop" | "export";
type ResizeMode = "original" | "edge" | "percent";

type Edit = {
  brightness: number; contrast: number; saturation: number; warmth: number; tint: number; sepia: number; vignette: number; sharpness: number;
  rotate: 0 | 90 | 180 | 270; flipH: boolean; flipV: boolean; aspect: string; zoom: number; posX: number; posY: number;
};
type Exp = { format: Format; quality: number; resize: ResizeMode; maxEdge: number; percent: number; background: string; suffix: string };
type Preview = { canvas: HTMLCanvasElement; w: number; h: number };
type Result = { url: string; size: number; width: number; height: number; name: string; format: Format };

const NEUTRAL_ADJ = { brightness: 100, contrast: 100, saturation: 100, warmth: 0, tint: 0, sepia: 0, vignette: 0, sharpness: 0 };
const DEFAULT_EDIT: Edit = { ...NEUTRAL_ADJ, rotate: 0, flipH: false, flipV: false, aspect: "original", zoom: 100, posX: 50, posY: 50 };
const DEFAULT_EXP: Exp = { format: "image/webp", quality: 90, resize: "original", maxEdge: 2048, percent: 100, background: "#ffffff", suffix: "-toolsab" };

const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 100_000_000;
const MAX_EXPORT_PIXELS = 40_000_000;
const PREVIEW_EDGE = 1100;

const LOOKS: Array<{ name: string; swatch: string; patch: Partial<Edit> }> = [
  { name: "Original", swatch: "linear-gradient(135deg,#d9dee7,#f4f6fa)", patch: {} },
  { name: "Vivid", swatch: "linear-gradient(135deg,#ff5a1f,#ffb800)", patch: { brightness: 104, contrast: 112, saturation: 140, warmth: 6, sharpness: 12 } },
  { name: "Warm", swatch: "linear-gradient(135deg,#ff9a5c,#ffd9a8)", patch: { brightness: 104, saturation: 108, warmth: 35 } },
  { name: "Cool", swatch: "linear-gradient(135deg,#4a90e2,#bfe0ff)", patch: { warmth: -35, contrast: 104, saturation: 104 } },
  { name: "Mono", swatch: "linear-gradient(135deg,#222,#bbb)", patch: { saturation: 0, contrast: 115, brightness: 104, sharpness: 10 } },
  { name: "Vintage", swatch: "linear-gradient(135deg,#8a6a3c,#e8d3a4)", patch: { sepia: 45, contrast: 92, saturation: 85, warmth: 20, vignette: 35, brightness: 104 } },
  { name: "Cinematic", swatch: "linear-gradient(135deg,#0f2b3d,#c97b3a)", patch: { contrast: 125, saturation: 90, warmth: -12, tint: 8, vignette: 30, brightness: 95 } },
  { name: "Soft", swatch: "linear-gradient(135deg,#ffd6e0,#fff4d6)", patch: { brightness: 108, contrast: 90, saturation: 95, warmth: 10 } },
];

const ASPECTS: Array<[string, string]> = [["original", "Original"], ["1:1", "1:1"], ["4:3", "4:3"], ["3:2", "3:2"], ["16:9", "16:9"], ["3:4", "3:4"], ["2:3", "2:3"], ["9:16", "9:16"]];
const EXT: Record<Format, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/avif": "avif" };
const LABEL: Record<Format, string> = { "image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WebP", "image/avif": "AVIF" };

function fmtBytes(n: number) { return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`; }
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const tick = () => new Promise<void>((r) => setTimeout(r, 0));

function geom(w: number, h: number, e: Edit) {
  const turned = e.rotate === 90 || e.rotate === 270;
  const rw = turned ? h : w; const rh = turned ? w : h;
  let ratio = rw / rh;
  if (e.aspect !== "original") { const [a, b] = e.aspect.split(":").map(Number); if (a > 0 && b > 0) ratio = a / b; }
  let bw: number; let bh: number;
  if (rw / rh > ratio) { bh = rh; bw = rh * ratio; } else { bw = rw; bh = rw / ratio; }
  const z = Math.max(1, e.zoom / 100);
  const cw = bw / z; const ch = bh / z;
  const cx = (rw - cw) * (e.posX / 100); const cy = (rh - ch) * (e.posY / 100);
  return { rw, rh, cx, cy, cw, ch };
}

function outputSize(w: number, h: number, e: Edit, x: Exp) {
  const { cw, ch } = geom(w, h, e);
  let s = 1;
  if (x.resize === "edge") s = Math.min(1, x.maxEdge / Math.max(cw, ch));
  else if (x.resize === "percent") s = x.percent / 100;
  return { width: Math.max(1, Math.round(cw * s)), height: Math.max(1, Math.round(ch * s)) };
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

function isNeutral(e: Edit) {
  return e.brightness === 100 && e.contrast === 100 && e.saturation === 100 && e.warmth === 0 && e.tint === 0 && e.sepia === 0 && e.vignette === 0;
}

async function processPixels(img: ImageData, e: Edit, yieldy: boolean) {
  const { data, width: w, height: h } = img;
  if (!isNeutral(e)) {
    const b = e.brightness / 100; const c = e.contrast / 100; const warm = e.warmth * 0.5; const tint = e.tint * 0.4;
    const mk = (off: number) => { const t = new Uint8ClampedArray(256); for (let v = 0; v < 256; v++) t[v] = (v * b - 128) * c + 128 + off; return t; };
    const lr = mk(warm + tint * 0.4); const lg = mk(-tint); const lb = mk(-warm + tint * 0.4);
    const sat = e.saturation / 100; const sep = e.sepia / 100; const vig = e.vignette / 100;
    const cx = w / 2; const cy = h / 2;
    const rowsPerChunk = Math.max(16, Math.floor(1_500_000 / w));
    for (let y = 0; y < h; y++) {
      const ny = (y - cy) / cy; const ny2 = ny * ny;
      let i = y * w * 4;
      for (let x = 0; x < w; x++, i += 4) {
        let r = lr[data[i]]; let g = lg[data[i + 1]]; let bl = lb[data[i + 2]];
        if (sat !== 1) { const l = 0.2126 * r + 0.7152 * g + 0.0722 * bl; r = l + (r - l) * sat; g = l + (g - l) * sat; bl = l + (bl - l) * sat; }
        if (sep > 0) {
          const sr = 0.393 * r + 0.769 * g + 0.189 * bl; const sg = 0.349 * r + 0.686 * g + 0.168 * bl; const sb = 0.272 * r + 0.534 * g + 0.131 * bl;
          r += (Math.min(255, sr) - r) * sep; g += (Math.min(255, sg) - g) * sep; bl += (Math.min(255, sb) - bl) * sep;
        }
        if (vig > 0) {
          const nx = (x - cx) / cx; const d = (nx * nx + ny2) / 2;
          const f = 1 - vig * 0.9 * Math.pow(d, 1.2);
          r *= f; g *= f; bl *= f;
        }
        data[i] = r; data[i + 1] = g; data[i + 2] = bl;
      }
      if (yieldy && y % rowsPerChunk === rowsPerChunk - 1) await tick();
    }
  }
  if (e.sharpness > 0 && w > 2 && h > 2) {
    const amt = (e.sharpness / 100) * 0.6; const rowLen = w * 4;
    let prev = new Uint8ClampedArray(rowLen); let cur = new Uint8ClampedArray(rowLen);
    prev.set(data.subarray(0, rowLen));
    for (let y = 1; y < h - 1; y++) {
      const base = y * rowLen;
      cur.set(data.subarray(base, base + rowLen));
      for (let x = 1; x < w - 1; x++) {
        const idx = x * 4;
        for (let ch = 0; ch < 3; ch++) {
          const c0 = cur[idx + ch];
          const n = prev[idx + ch] + data[base + rowLen + idx + ch] + cur[idx - 4 + ch] + cur[idx + 4 + ch];
          data[base + idx + ch] = c0 + amt * (4 * c0 - n);
        }
      }
      const t = prev; prev = cur; cur = t;
      if (yieldy && y % 256 === 0) await tick();
    }
  }
}

async function runPipeline(target: HTMLCanvasElement, source: CanvasImageSource, sw: number, sh: number, e: Edit, outW: number, outH: number, background: string | null, neutral: boolean, yieldy: boolean) {
  target.width = outW; target.height = outH;
  const ctx = target.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Your browser could not create an image canvas.");
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, outW, outH);
  if (background) { ctx.fillStyle = background; ctx.fillRect(0, 0, outW, outH); }
  const { rw, rh, cx, cy, cw, ch } = geom(sw, sh, e);
  const sx = outW / cw; const sy = outH / ch;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  ctx.setTransform(sx, 0, 0, sy, -cx * sx, -cy * sy);
  ctx.translate(rw / 2, rh / 2);
  ctx.rotate((e.rotate * Math.PI) / 180);
  ctx.scale(e.flipH ? -1 : 1, e.flipV ? -1 : 1);
  ctx.drawImage(source, -sw / 2, -sh / 2, sw, sh);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const img = ctx.getImageData(0, 0, outW, outH);
  if (!neutral) await processPixels(img, e, yieldy);
  ctx.putImageData(img, 0, 0);
  return img;
}

function Slider({ label, value, min, max, def, onChange, unit = "" }: { label: string; value: number; min: number; max: number; def: number; onChange: (v: number) => void; unit?: string }) {
  const span = max - min || 1;
  const pct = ((value - min) / span) * 100;
  const origin = ((def - min) / span) * 100;
  const style = { "--lo": `${Math.min(pct, origin)}%`, "--hi": `${Math.max(pct, origin)}%` } as React.CSSProperties;
  return <label className={`pe-slider${value !== def ? " is-changed" : ""}`}>
    <span className="pe-slider-top">
      <span className="pe-slider-label">{label}</span>
      <span className="pe-slider-right">
        {value !== def && <button type="button" className="pe-dot" onClick={(ev) => { ev.preventDefault(); onChange(def); }} title="Reset" aria-label={`Reset ${label}`}>↺</button>}
        <b className="pe-slider-value">{value > 0 && min < 0 ? `+${value}` : value}{unit}</b>
      </span>
    </span>
    <input className="pe-range" type="range" min={min} max={max} value={value} style={style} onChange={(ev) => onChange(Number(ev.target.value))} onDoubleClick={() => onChange(def)} />
  </label>;
}

export default function PhotoEditor() {
  const [file, setFile] = useState<File | null>(null);
  const [pv, setPv] = useState<Preview | null>(null);
  const [info, setInfo] = useState<{ w: number; h: number } | null>(null);
  const [edit, setEdit] = useState<Edit>(DEFAULT_EDIT);
  const [exp, setExp] = useState<Exp>(DEFAULT_EXP);
  const [tab, setTab] = useState<Tab>("adjust");
  const [showOriginal, setShowOriginal] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [avifOk, setAvifOk] = useState(false);
  const [, setHv] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const histRef = useRef<HTMLCanvasElement>(null);
  const editRef = useRef<Edit>(DEFAULT_EDIT);
  const past = useRef<Edit[]>([]); const future = useRef<Edit[]>([]);
  const lastChange = useRef(0);
  const resultRef = useRef<Result | null>(null);
  const loadToken = useRef(0);

  useEffect(() => {
    try { const c = document.createElement("canvas"); c.width = 1; c.height = 1; setAvifOk(c.toDataURL("image/avif").startsWith("data:image/avif")); } catch { setAvifOk(false); }
  }, []);
  useEffect(() => () => { if (resultRef.current) URL.revokeObjectURL(resultRef.current.url); }, []);

  const clearResult = useCallback(() => {
    if (resultRef.current) { URL.revokeObjectURL(resultRef.current.url); resultRef.current = null; setResult(null); }
  }, []);

  const change = useCallback((p: Partial<Edit>, force = false) => {
    const now = Date.now(); const cur = editRef.current;
    if (force || now - lastChange.current > 600) { past.current.push(cur); if (past.current.length > 100) past.current.shift(); }
    lastChange.current = now;
    const next = { ...cur, ...p };
    editRef.current = next; future.current = [];
    setEdit(next); setHv((v) => v + 1); setMessage(""); clearResult();
  }, [clearResult]);

  const undo = useCallback(() => {
    const prev = past.current.pop(); if (!prev) return;
    future.current.push(editRef.current); editRef.current = prev; lastChange.current = 0;
    setEdit(prev); setHv((v) => v + 1); clearResult();
  }, [clearResult]);
  const redo = useCallback(() => {
    const next = future.current.pop(); if (!next) return;
    past.current.push(editRef.current); editRef.current = next; lastChange.current = 0;
    setEdit(next); setHv((v) => v + 1); clearResult();
  }, [clearResult]);

  useEffect(() => {
    function onKey(ev: KeyboardEvent) {
      if (!(ev.ctrlKey || ev.metaKey)) return;
      const t = ev.target as HTMLElement | null;
      if (t && (t.tagName === "TEXTAREA" || (t.tagName === "INPUT" && ["text", "number"].includes((t as HTMLInputElement).type)))) return;
      const k = ev.key.toLowerCase();
      if (k === "z" && !ev.shiftKey) { ev.preventDefault(); undo(); }
      else if (k === "y" || (k === "z" && ev.shiftKey)) { ev.preventDefault(); redo(); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, redo]);

  const loadFile = useCallback(async (next: File) => {
    setError(""); setMessage(""); clearResult();
    if (!(next.type.startsWith("image/") || /\.(png|jpe?g|webp|avif|gif|bmp|svg)$/i.test(next.name))) { setError("Please choose an image file."); return; }
    if (next.size > MAX_FILE_BYTES) { setError("Choose an image smaller than 100 MB."); return; }
    const token = ++loadToken.current;
    setLoading(true);
    try {
      const d = await decode(next);
      try {
        if (d.width * d.height > MAX_SOURCE_PIXELS) throw new Error("This image is too large to edit safely (over 100 megapixels).");
        const scale = Math.min(1, PREVIEW_EDGE / Math.max(d.width, d.height));
        const w = Math.max(1, Math.round(d.width * scale)); const h = Math.max(1, Math.round(d.height * scale));
        const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("Your browser could not create an image canvas.");
        ctx.imageSmoothingQuality = "high"; ctx.drawImage(d.source, 0, 0, w, h);
        if (token !== loadToken.current) return;
        past.current = []; future.current = [];
        const fresh = { ...editRef.current, rotate: 0 as const, flipH: false, flipV: false, zoom: 100, posX: 50, posY: 50 };
        editRef.current = fresh; setEdit(fresh);
        setFile(next); setPv({ canvas, w, h }); setInfo({ w: d.width, h: d.height }); setShowOriginal(false);
      } finally { d.close(); }
    } catch (caught) { if (token === loadToken.current) setError(caught instanceof Error ? caught.message : "The photo could not be opened."); }
    finally { if (token === loadToken.current) setLoading(false); }
  }, [clearResult]);

  useEffect(() => {
    function onPaste(ev: ClipboardEvent) {
      const f = Array.from(ev.clipboardData?.files ?? []).find((x) => x.type.startsWith("image/"));
      if (f) { ev.preventDefault(); void loadFile(f); }
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [loadFile]);

  const previewBg = exp.format === "image/jpeg" ? exp.background : null;

  useEffect(() => {
    if (!pv) return;
    let cancelled = false;
    const id = requestAnimationFrame(async () => {
      const canvas = canvasRef.current; if (!canvas) return;
      try {
        const { cw, ch } = geom(pv.w, pv.h, edit);
        const data = await runPipeline(canvas, pv.canvas, pv.w, pv.h, edit, Math.max(1, Math.round(cw)), Math.max(1, Math.round(ch)), previewBg, showOriginal, false);
        if (cancelled) return;
        const hc = histRef.current; const hctx = hc?.getContext("2d");
        if (hc && hctx) {
          const bins = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
          const d = data.data;
          for (let i = 0; i < d.length; i += 4) { if (d[i + 3] === 0) continue; bins[0][d[i]]++; bins[1][d[i + 1]]++; bins[2][d[i + 2]]++; }
          const peak = Math.max(1, ...bins.map((b) => { let m = 0; for (let k = 1; k < 255; k++) if (b[k] > m) m = b[k]; return m; }));
          hctx.clearRect(0, 0, hc.width, hc.height);
          hctx.globalCompositeOperation = "lighter";
          const colors = ["rgba(255,70,70,.55)", "rgba(60,200,90,.55)", "rgba(70,120,255,.55)"];
          bins.forEach((b, ci) => {
            hctx.fillStyle = colors[ci];
            for (let k = 0; k < 256; k++) { const hh = Math.min(hc.height, (b[k] / peak) * hc.height); hctx.fillRect(k, hc.height - hh, 1, hh); }
          });
          hctx.globalCompositeOperation = "source-over";
        }
      } catch { /* preview errors are non-fatal */ }
    });
    return () => { cancelled = true; cancelAnimationFrame(id); };
  }, [pv, edit, showOriginal, previewBg]);

  function autoEnhance() {
    if (!pv) return;
    const c = document.createElement("canvas"); const s = Math.min(1, 240 / Math.max(pv.w, pv.h));
    c.width = Math.max(1, Math.round(pv.w * s)); c.height = Math.max(1, Math.round(pv.h * s));
    const ctx = c.getContext("2d", { willReadFrequently: true }); if (!ctx) return;
    ctx.drawImage(pv.canvas, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    const hist = new Uint32Array(256); let n = 0; let sum = 0;
    for (let i = 0; i < d.length; i += 4) { if (d[i + 3] < 8) continue; const l = Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]); hist[l]++; n++; sum += l; }
    if (!n) return;
    const pct = (p: number) => { let acc = 0; for (let k = 0; k < 256; k++) { acc += hist[k]; if (acc >= n * p) return k; } return 255; };
    const lo = pct(0.02); const hi = pct(0.98); const mean = sum / n;
    const contrast = clamp(Math.round((210 / Math.max(40, hi - lo)) * 100), 100, 135);
    const brightness = clamp(Math.round(Math.pow(125 / Math.max(mean, 1), 0.6) * 100), 85, 130);
    change({ brightness, contrast, saturation: 108, sharpness: Math.max(editRef.current.sharpness, 10) }, true);
    setMessage("Auto enhance applied. Fine-tune the sliders or undo with Ctrl+Z.");
  }

  function reset() {
    loadToken.current++;
    clearResult();
    past.current = []; future.current = []; editRef.current = DEFAULT_EDIT;
    setFile(null); setPv(null); setInfo(null); setEdit(DEFAULT_EDIT); setExp(DEFAULT_EXP); setTab("adjust"); setShowOriginal(false);
    setError(""); setMessage(""); setBusy(false); setLoading(false);
  }

  const outDims = useMemo(() => (info ? outputSize(info.w, info.h, edit, exp) : null), [info, edit, exp]);

  async function exportImage() {
    if (!file || !info) { setError("Choose a photo first."); return; }
    setError(""); setMessage(""); clearResult();
    if (exp.resize === "edge" && !(exp.maxEdge >= 16 && exp.maxEdge <= 16384)) { setError("Maximum edge must be between 16 and 16,384 pixels."); return; }
    if (exp.resize === "percent" && !(exp.percent >= 1 && exp.percent <= 400)) { setError("Scale must be between 1% and 400%."); return; }
    const dims = outputSize(info.w, info.h, edit, exp);
    if (dims.width > 16384 || dims.height > 16384 || dims.width * dims.height > MAX_EXPORT_PIXELS) { setError("The export would be too large for the browser (limit 40 megapixels). Lower the size in the Export tab."); return; }
    setBusy(true);
    let d: Awaited<ReturnType<typeof decode>> | null = null;
    try {
      await tick();
      d = await decode(file);
      const canvas = document.createElement("canvas");
      await runPipeline(canvas, d.source, d.width, d.height, edit, dims.width, dims.height, exp.format === "image/jpeg" ? exp.background : null, false, true);
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(`Your browser could not export ${LABEL[exp.format]}.`))), exp.format, exp.format === "image/png" ? undefined : exp.quality / 100));
      if (blob.type !== exp.format) throw new Error(`This browser exported ${blob.type || "an unknown format"} instead of ${LABEL[exp.format]}. Choose another format.`);
      const base = (file.name.replace(/\.[^.]+$/, "") || "photo").replace(/[\\/:*?"<>|]+/g, "_");
      const name = `${base}${exp.suffix.replace(/[\\/:*?"<>|]+/g, "")}.${EXT[exp.format]}`;
      const res: Result = { url: URL.createObjectURL(blob), size: blob.size, width: dims.width, height: dims.height, name, format: exp.format };
      resultRef.current = res; setResult(res);
      setMessage("Edited copy is ready. Your original file is unchanged.");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The photo could not be exported."); }
    finally { d?.close(); setBusy(false); }
  }

  function download() {
    if (!result) return;
    const a = document.createElement("a"); a.href = result.url; a.download = result.name; a.rel = "noopener";
    document.body.appendChild(a); a.click(); a.remove();
  }

  const formats: Format[] = avifOk ? ["image/webp", "image/jpeg", "image/png", "image/avif"] : ["image/webp", "image/jpeg", "image/png"];
  const patchExp = (p: Partial<Exp>) => { setExp((x) => ({ ...x, ...p })); setMessage(""); clearResult(); };
  const hasPast = past.current.length > 0; const hasFuture = future.current.length > 0;
  const changed = JSON.stringify(edit) !== JSON.stringify(DEFAULT_EDIT);

  return <ToolShell title="Photo Editor" wide onReset={reset}><div className="pe">
    <div className="pe-hero">
      <div><span className="pe-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><h2>Photo editor</h2><p>Live adjustments, looks, crop and transform with matching full-resolution export, undo history and a live histogram.</p></div>
      <span className="pe-badge">🔒 Files never leave your browser</span>
    </div>

    {!file && <label className={`pe-drop${dragging ? " is-drag" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files?.[0]; if (f) void loadFile(f); }}>
      <span className="pe-drop-icon">＋</span>
      <strong>{loading ? "Opening photo…" : dragging ? "Drop to open" : "Drop a photo, click to browse, or paste"}</strong>
      <small>PNG, JPG, WebP, AVIF, GIF, BMP · up to 100 MB · edits are applied to a copy</small>
      <input type="file" accept="image/*" disabled={loading} onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (f) void loadFile(f); }} />
    </label>}

    {file && <div className="pe-layout">
      <section className="pe-card pe-stagecard">
        <div className="pe-toolbar">
          <button type="button" onClick={undo} disabled={!hasPast || busy} title="Undo (Ctrl+Z)">↶ Undo</button>
          <button type="button" onClick={redo} disabled={!hasFuture || busy} title="Redo (Ctrl+Y)">↷ Redo</button>
          <button type="button" className={showOriginal ? "on" : ""} onClick={() => setShowOriginal((v) => !v)}>{showOriginal ? "Showing original" : "Compare original"}</button>
          <button type="button" disabled={!changed || busy} onClick={() => change(DEFAULT_EDIT, true)}>Reset all</button>
          <label className="pe-replace">Change photo<input type="file" accept="image/*" disabled={loading || busy} onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ""; if (f) void loadFile(f); }} /></label>
        </div>
        <div className="pe-stage">
          <canvas ref={canvasRef} className="pe-canvas" aria-label={showOriginal ? "Original photo preview" : "Edited photo preview"} />
          {(loading || !pv) && <div className="pe-loading">Loading…</div>}
          {showOriginal && <span className="pe-tag">Original</span>}
        </div>
        <div className="pe-foot">
          <span>{file.name} · {fmtBytes(file.size)}{info ? ` · ${info.w}×${info.h}px` : ""}</span>
          <canvas ref={histRef} className="pe-hist" width={256} height={56} aria-label="Colour histogram" />
        </div>
      </section>

      <section className="pe-card">
        <div className="pe-tabs" role="tablist">{([["adjust", "Adjust"], ["looks", "Looks"], ["crop", "Crop"], ["export", "Export"]] as Array<[Tab, string]>).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}</button>)}</div>

        {tab === "adjust" && <div className="pe-panel">
          <button type="button" className="pe-auto" onClick={autoEnhance}>✨ Auto enhance</button>
          <Slider label="Brightness" value={edit.brightness} min={50} max={150} def={100} onChange={(v) => change({ brightness: v })} />
          <Slider label="Contrast" value={edit.contrast} min={50} max={150} def={100} onChange={(v) => change({ contrast: v })} />
          <Slider label="Saturation" value={edit.saturation} min={0} max={200} def={100} onChange={(v) => change({ saturation: v })} />
          <Slider label="Warmth" value={edit.warmth} min={-100} max={100} def={0} onChange={(v) => change({ warmth: v })} />
          <Slider label="Tint (green ↔ magenta)" value={edit.tint} min={-100} max={100} def={0} onChange={(v) => change({ tint: v })} />
          <Slider label="Sepia" value={edit.sepia} min={0} max={100} def={0} onChange={(v) => change({ sepia: v })} unit="%" />
          <Slider label="Vignette" value={edit.vignette} min={0} max={100} def={0} onChange={(v) => change({ vignette: v })} unit="%" />
          <Slider label="Sharpen" value={edit.sharpness} min={0} max={100} def={0} onChange={(v) => change({ sharpness: v })} />
          <p className="pe-note">Preview and export use the same pipeline, so what you see is what you get. Strong sharpening can create halos.</p>
        </div>}

        {tab === "looks" && <div className="pe-panel"><div className="pe-looks">{LOOKS.map((l) => <button key={l.name} type="button" className="pe-look" onClick={() => change({ ...NEUTRAL_ADJ, ...l.patch }, true)}><i style={{ background: l.swatch }} /><span>{l.name}</span></button>)}</div><p className="pe-note">Looks replace the adjustment sliders only. Crop and rotation are kept. You can undo any look.</p></div>}

        {tab === "crop" && <div className="pe-panel">
          <div className="pe-field"><span>Aspect ratio</span><div className="pe-chips">{ASPECTS.map(([k, l]) => <button key={k} type="button" className={edit.aspect === k ? "on" : ""} onClick={() => change({ aspect: k }, true)}>{l}</button>)}</div></div>
          <Slider label="Zoom" value={edit.zoom} min={100} max={400} def={100} onChange={(v) => change({ zoom: v })} unit="%" />
          <Slider label="Position X" value={edit.posX} min={0} max={100} def={50} onChange={(v) => change({ posX: v })} unit="%" />
          <Slider label="Position Y" value={edit.posY} min={0} max={100} def={50} onChange={(v) => change({ posY: v })} unit="%" />
          <div className="pe-field"><span>Transform · {edit.rotate}°</span>
            <div className="pe-tools">
              <button type="button" onClick={() => change({ rotate: ((edit.rotate + 270) % 360) as Edit["rotate"] }, true)}>⟲ Left</button>
              <button type="button" onClick={() => change({ rotate: ((edit.rotate + 90) % 360) as Edit["rotate"] }, true)}>⟳ Right</button>
              <button type="button" className={edit.flipH ? "on" : ""} onClick={() => change({ flipH: !edit.flipH }, true)}>⇋ Flip H</button>
              <button type="button" className={edit.flipV ? "on" : ""} onClick={() => change({ flipV: !edit.flipV }, true)}>⇅ Flip V</button>
            </div>
          </div>
          <p className="pe-note">Cropping happens after rotation. Zoom in and move the position to choose the area that is kept.</p>
        </div>}

        {tab === "export" && <div className="pe-panel">
          <div className="pe-field"><span>Format</span><div className="pe-seg" role="radiogroup">{formats.map((f) => <button key={f} type="button" role="radio" aria-checked={exp.format === f} className={exp.format === f ? "on" : ""} onClick={() => patchExp({ format: f })}>{LABEL[f]}</button>)}</div></div>
          {exp.format !== "image/png" && <Slider label="Quality" value={exp.quality} min={30} max={100} def={90} onChange={(v) => patchExp({ quality: v })} unit="%" />}
          {exp.format === "image/jpeg" && <label className="pe-field"><span>Background for transparent areas</span><div className="pe-color"><input type="color" value={exp.background} onChange={(e) => patchExp({ background: e.target.value })} /><code>{exp.background.toUpperCase()}</code></div></label>}
          <div className="pe-field"><span>Size</span>
            <div className="pe-seg" role="radiogroup">{([["original", "Original"], ["edge", "Max edge"], ["percent", "Scale %"]] as Array<[ResizeMode, string]>).map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={exp.resize === k} className={exp.resize === k ? "on" : ""} onClick={() => patchExp({ resize: k })}>{l}</button>)}</div>
            {exp.resize === "edge" && <div className="pe-inline"><input className="tool-input" type="number" min={16} max={16384} value={exp.maxEdge} onChange={(e) => patchExp({ maxEdge: Math.round(Number(e.target.value)) })} /><em>px longest side · never upscales</em></div>}
            {exp.resize === "percent" && <div className="pe-inline"><input className="tool-input" type="number" min={1} max={400} value={exp.percent} onChange={(e) => patchExp({ percent: Number(e.target.value) })} /><em>% of cropped size</em></div>}
            {outDims && <small className="pe-note">Output: {outDims.width} × {outDims.height}px</small>}
          </div>
          <label className="pe-field"><span>File name suffix</span><input className="tool-input" type="text" maxLength={30} value={exp.suffix} onChange={(e) => patchExp({ suffix: e.target.value })} /></label>
          <button className="btn" type="button" disabled={busy || loading} onClick={() => void exportImage()}>{busy ? "Exporting…" : "Export edited copy"}</button>
        </div>}
      </section>
    </div>}

    {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}

    {result && file && <section className="pe-card pe-result">
      <div className="pe-card-head"><h3>Edited copy</h3><button className="btn" type="button" onClick={download}>Download {LABEL[result.format]}</button></div>
      <div className="pe-resultimg"><img src={result.url} alt="Edited photo" /></div>
      <p className="pe-note">{result.name} · {result.width}×{result.height}px · {fmtBytes(result.size)} (original {fmtBytes(file.size)})</p>
    </section>}

    <style jsx>{`
      .pe{display:grid;gap:18px;color:#172033}
      .pe-hero{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:center;padding:20px 22px;border-radius:18px;background:linear-gradient(135deg,#fff3ec,#fff 60%);border:1px solid #ffe0d0}
      .pe-hero h2{margin:4px 0;font-size:22px;letter-spacing:-.01em}
      .pe-hero p{margin:0;color:#5b667a;font-size:13px;line-height:1.5;max-width:580px}
      .pe-eyebrow{font-size:10.5px;font-weight:800;letter-spacing:.12em;color:#c44b20}
      .pe-badge{padding:7px 12px;border-radius:999px;background:#e9f9ef;color:#17703a;font-size:12px;font-weight:700}
      .pe-drop{position:relative;display:grid;gap:6px;justify-items:center;text-align:center;padding:52px 18px;border:2px dashed #d6deea;border-radius:18px;background:linear-gradient(135deg,#fff7f2,#fff);cursor:pointer;transition:all .18s}
      .pe-drop:hover,.pe-drop:focus-within,.pe-drop.is-drag{border-color:#ff7a47;box-shadow:0 0 0 4px rgba(255,90,31,.1)}
      .pe-drop strong{font-size:15px}.pe-drop small{color:#687489;font-size:12px}
      .pe-drop-icon{display:grid;width:44px;height:44px;place-items:center;border-radius:13px;color:#c44b20;background:#fff0e8;font-size:26px}
      .pe-drop input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
      .pe-layout{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(300px,1fr);gap:18px;align-items:start}
      .pe-card{padding:16px;border:1px solid #e5e9f0;border-radius:18px;background:#fff;box-shadow:0 8px 28px rgba(23,32,51,.05)}
      .pe-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px}
      .pe-card-head h3{margin:0;font-size:15px}
      .pe-toolbar{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
      .pe-toolbar button,.pe-replace{position:relative;padding:7px 11px;border:1px solid #e1e6ee;border-radius:10px;background:#fff;font-size:12px;font-weight:700;color:#445068;cursor:pointer}
      .pe-toolbar button:hover:not(:disabled),.pe-replace:hover{border-color:#ff7a47;color:#c44b20}
      .pe-toolbar button.on{background:#fff0e8;border-color:#ff7a47;color:#c44b20}
      .pe-toolbar button:disabled{opacity:.45;cursor:not-allowed}
      .pe-replace input{position:absolute;inset:0;width:100%;opacity:0;cursor:pointer}
      .pe-stage{position:relative;display:grid;place-items:center;border-radius:14px;border:1px solid #e5e9f0;overflow:hidden;background:repeating-conic-gradient(#f1f4f9 0 25%,#fff 0 50%) 0 0/18px 18px;min-height:220px}
      .pe-canvas{display:block;max-width:100%;max-height:560px;width:auto;height:auto}
      .pe-loading{position:absolute;inset:0;display:grid;place-items:center;background:rgba(255,255,255,.7);font-weight:700;font-size:13px;color:#5b667a}
      .pe-tag{position:absolute;top:10px;left:10px;padding:3px 9px;border-radius:99px;background:rgba(23,32,51,.75);color:#fff;font-size:11px;font-weight:700}
      .pe-foot{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;justify-content:space-between;margin-top:12px;font-size:11.5px;color:#687489;overflow-wrap:anywhere}
      .pe-hist{width:200px;height:48px;border-radius:8px;background:#172033}
      .pe-tabs{display:flex;gap:4px;padding:4px;border-radius:12px;background:#f1f4f9;margin-bottom:14px}
      .pe-tabs button{flex:1;padding:8px;border:0;border-radius:9px;background:transparent;font-weight:700;font-size:12.5px;color:#445068;cursor:pointer}
      .pe-tabs button.on{background:#fff;color:#c44b20;box-shadow:0 2px 8px rgba(23,32,51,.1)}
      .pe-panel{display:grid;gap:14px}
      .pe-auto{padding:10px;border:1px solid #ffd2bd;border-radius:12px;background:linear-gradient(135deg,#fff3ec,#fff);font-weight:800;font-size:13px;color:#c44b20;cursor:pointer}
      .pe-note{margin:0;color:#687489;font-size:11.5px;line-height:1.5}
      .pe-looks{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:8px}
      .pe-look{display:grid;gap:6px;padding:8px;border:1px solid #e1e6ee;border-radius:12px;background:#fff;cursor:pointer;font-weight:700;font-size:12px;color:#445068;text-align:left}
      .pe-look:hover{border-color:#ff7a47;background:#fff8f4}
      .pe-look i{display:block;height:44px;border-radius:8px}
      .pe-field{display:grid;gap:7px;font-size:12.5px;font-weight:700}
      .pe-chips,.pe-seg,.pe-tools{display:flex;flex-wrap:wrap;gap:6px}
      .pe-chips button,.pe-tools button{padding:7px 11px;border:1px solid #e1e6ee;border-radius:10px;background:#fff;font-size:12px;font-weight:700;color:#445068;cursor:pointer}
      .pe-chips button.on,.pe-tools button.on{border-color:#ff7a47;background:#fff0e8;color:#c44b20}
      .pe-seg{padding:4px;border-radius:12px;background:#f1f4f9;gap:4px}
      .pe-seg button{flex:1;min-width:64px;padding:8px;border:0;border-radius:9px;background:transparent;font-weight:700;font-size:12px;color:#445068;cursor:pointer}
      .pe-seg button.on{background:#fff;color:#c44b20;box-shadow:0 2px 8px rgba(23,32,51,.1)}
      .pe-inline{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .pe-inline input{max-width:120px}
      .pe-inline em{font-style:normal;font-weight:500;color:#687489;font-size:11.5px}
      .pe-color{display:flex;align-items:center;gap:10px}
      .pe-color input{width:44px;height:34px;padding:0;border:1px solid #e1e6ee;border-radius:8px;background:#fff;cursor:pointer}
      .pe-resultimg{padding:9px;border:1px solid #e5e9f0;border-radius:13px;background:repeating-conic-gradient(#f1f4f9 0 25%,#fff 0 50%) 0 0/18px 18px}
      .pe-resultimg img{display:block;width:100%;max-height:520px;object-fit:contain;border-radius:9px}
      .pe-result .pe-note{margin-top:10px}
      @media(max-width:900px){.pe-layout{grid-template-columns:1fr}}
    `}</style>
    <style jsx global>{`
      .pe-slider{display:grid;gap:4px;padding:10px 12px 6px;border:1px solid #eef1f6;border-radius:14px;background:#fbfcfe;transition:border-color .15s,background .15s}
      .pe-slider:hover{border-color:#ffd2bd;background:#fff}
      .pe-slider.is-changed{border-color:#ffd2bd;background:linear-gradient(135deg,#fff8f4,#fff)}
      .pe-slider-top{display:flex;align-items:center;justify-content:space-between;gap:10px}
      .pe-slider-label{font-size:12.5px;font-weight:700;font-style:normal;color:#172033;line-height:1.3}
      .pe-slider-right{display:flex;align-items:center;gap:6px;flex:none}
      .pe-slider-value{min-width:46px;padding:3px 9px;border-radius:999px;background:#eef1f6;color:#445068;font-size:11.5px;font-weight:800;text-align:center;font-variant-numeric:tabular-nums}
      .pe-slider.is-changed .pe-slider-value{background:#fff0e8;color:#c44b20}
      .pe-dot{display:grid;place-items:center;width:22px;height:22px;padding:0;border:0;border-radius:7px;background:#fff0e8;color:#c44b20;font-size:12px;line-height:1;cursor:pointer}
      .pe-dot:hover{background:#ffe0d0}
      .pe-range{-webkit-appearance:none;appearance:none;display:block;width:100%;height:24px;margin:0;padding:0;background:transparent;cursor:pointer;accent-color:#ff5a1f;--lo:0%;--hi:0%}
      .pe-range:focus{outline:none}
      .pe-range::-webkit-slider-runnable-track{height:6px;border-radius:999px;background:linear-gradient(90deg,#e3e8f0 var(--lo),#ff7a47 var(--lo),#ff5a1f var(--hi),#e3e8f0 var(--hi))}
      .pe-range::-moz-range-track{height:6px;border-radius:999px;background:linear-gradient(90deg,#e3e8f0 var(--lo),#ff7a47 var(--lo),#ff5a1f var(--hi),#e3e8f0 var(--hi))}
      .pe-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:18px;height:18px;margin-top:-6px;border-radius:50%;background:#fff;border:3px solid #ff5a1f;box-shadow:0 2px 6px rgba(196,75,32,.35);transition:transform .12s,box-shadow .12s}
      .pe-range::-moz-range-thumb{width:12px;height:12px;border-radius:50%;background:#fff;border:3px solid #ff5a1f;box-shadow:0 2px 6px rgba(196,75,32,.35);transition:transform .12s,box-shadow .12s}
      .pe-range:hover::-webkit-slider-thumb{transform:scale(1.12)}
      .pe-range:active::-webkit-slider-thumb{transform:scale(1.2);box-shadow:0 0 0 6px rgba(255,90,31,.15)}
      .pe-range:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 5px rgba(255,90,31,.25)}
      .pe-range:focus-visible::-moz-range-thumb{box-shadow:0 0 0 5px rgba(255,90,31,.25)}
      .pe-range:disabled{opacity:.5;cursor:not-allowed}
    `}</style>
  </div></ToolShell>;
}