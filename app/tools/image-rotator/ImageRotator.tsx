"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

type Format = "image/png" | "image/jpeg" | "image/webp" | "image/avif";
type Fit = "expand" | "crop" | "original";
type Status = "queued" | "working" | "done" | "error";

type Transform = { quarter: 0 | 1 | 2 | 3; fine: number; flipH: boolean; flipV: boolean; fit: Fit; bgMode: "transparent" | "color"; bg: string };
type Exp = { format: Format; quality: number; resize: "original" | "edge"; maxEdge: number; suffix: string };
type Result = { url: string; blob: Blob; width: number; height: number; size: number; name: string };
type Item = { id: string; file: File; thumb: string; status: Status; error?: string; result?: Result; srcW?: number; srcH?: number };
type Preview = { id: string; canvas: HTMLCanvasElement; w: number; h: number };

const MAX_FILES = 20;
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 100_000_000;
const MAX_OUTPUT_PIXELS = 60_000_000;
const MAX_SIDE = 16384;
const PREVIEW_EDGE = 1200;

const DEFAULT_T: Transform = { quarter: 0, fine: 0, flipH: false, flipV: false, fit: "expand", bgMode: "transparent", bg: "#ffffff" };
const DEFAULT_X: Exp = { format: "image/webp", quality: 92, resize: "original", maxEdge: 2048, suffix: "-toolsab" };
const EXT: Record<Format, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/avif": "avif" };
const LABEL: Record<Format, string> = { "image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WebP", "image/avif": "AVIF" };
const IMAGE_EXT = /\.(png|jpe?g|webp|avif|gif|bmp|svg|ico|tiff?)$/i;

const FIT_INFO: Record<Fit, [string, string]> = {
  expand: ["Expand canvas", "Keeps every pixel; corners are filled"],
  crop: ["Crop to fit", "Largest clean rectangle; no empty corners"],
  original: ["Keep size", "Same canvas size; corners are filled"],
};

function fmtBytes(n: number) { return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`; }
function uid() { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`; }
function safeBase(name: string) { return name.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, "_").trim() || "image"; }
function outName(file: File, x: Exp) { return `${safeBase(file.name)}${x.suffix.replace(/[\\/:*?"<>|]+/g, "")}.${EXT[x.format]}`; }
function totalAngle(t: Transform) { return ((t.quarter * 90 + t.fine) % 360 + 360) % 360; }

/** Canvas size (unrounded) for a source of w×h under transform t. */
function layout(w: number, h: number, t: Transform) {
  const odd = t.quarter % 2 === 1;
  const W = odd ? h : w; const H = odd ? w : h;
  if (t.fine === 0 || t.fit === "original") return { cw: W, ch: H };
  const a = (Math.abs(t.fine) * Math.PI) / 180; const s = Math.abs(Math.sin(a)); const c = Math.abs(Math.cos(a));
  if (t.fit === "expand") return { cw: W * c + H * s, ch: W * s + H * c };
  const longer = W >= H; const sideLong = longer ? W : H; const sideShort = longer ? H : W;
  let wr: number; let hr: number;
  if (sideShort <= 2 * s * c * sideLong || Math.abs(s - c) < 1e-10) {
    const x = 0.5 * sideShort;
    if (longer) { wr = x / s; hr = x / c; } else { wr = x / c; hr = x / s; }
  } else {
    const c2 = c * c - s * s;
    wr = (W * c - H * s) / c2; hr = (H * c - W * s) / c2;
  }
  if (!Number.isFinite(wr) || !Number.isFinite(hr) || wr <= 0 || hr <= 0) return { cw: W, ch: H };
  return { cw: Math.min(wr, W * c + H * s), ch: Math.min(hr, W * s + H * c) };
}

function outputSize(w: number, h: number, t: Transform, x: Exp) {
  const { cw, ch } = layout(w, h, t);
  const s = x.resize === "edge" ? Math.min(1, x.maxEdge / Math.max(cw, ch)) : 1;
  return { width: Math.max(1, Math.floor(cw * s + 1e-6) || 1), height: Math.max(1, Math.floor(ch * s + 1e-6) || 1), cw, ch };
}

function drawTransform(canvas: HTMLCanvasElement, source: CanvasImageSource, sw: number, sh: number, t: Transform, outW: number, outH: number, bg: string | null) {
  canvas.width = outW; canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser could not create an image canvas.");
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, outW, outH);
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, outW, outH); }
  const { cw, ch } = layout(sw, sh, t);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  ctx.setTransform(outW / cw, 0, 0, outH / ch, 0, 0);
  ctx.translate(cw / 2, ch / 2);
  ctx.rotate((totalAngle(t) * Math.PI) / 180);
  ctx.scale(t.flipH ? -1 : 1, t.flipV ? -1 : 1);
  ctx.drawImage(source, -sw / 2, -sh / 2, sw, sh);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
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

export default function ImageRotator() {
  const [items, setItems] = useState<Item[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [t, setT] = useState<Transform>(DEFAULT_T);
  const [x, setX] = useState<Exp>(DEFAULT_X);
  const [pv, setPv] = useState<Preview | null>(null);
  const [grid, setGrid] = useState(true);
  const [busy, setBusy] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [progress, setProgress] = useState(0);
  const [ranKey, setRanKey] = useState("");
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [avifOk, setAvifOk] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const itemsRef = useRef<Item[]>([]);
  const cancelRef = useRef(false);
  const loadToken = useRef(0);
  itemsRef.current = items;

  const settingsKey = useMemo(() => JSON.stringify({ t, x }), [t, x]);
  const selected = items.find((i) => i.id === selectedId) ?? items[0];
  const patchT = useCallback((p: Partial<Transform>) => setT((s) => ({ ...s, ...p })), []);
  const patchX = useCallback((p: Partial<Exp>) => setX((s) => ({ ...s, ...p })), []);

  useEffect(() => {
    try { const c = document.createElement("canvas"); c.width = 1; c.height = 1; setAvifOk(c.toDataURL("image/avif").startsWith("data:image/avif")); } catch { setAvifOk(false); }
  }, []);
  useEffect(() => () => { itemsRef.current.forEach((i) => { URL.revokeObjectURL(i.thumb); if (i.result) URL.revokeObjectURL(i.result.url); }); }, []);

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

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "TEXTAREA" || el.tagName === "SELECT" || (el.tagName === "INPUT" && ["text", "number"].includes((el as HTMLInputElement).type)))) return;
      if (e.key === "[") setT((s) => ({ ...s, quarter: ((s.quarter + 3) % 4) as Transform["quarter"] }));
      else if (e.key === "]") setT((s) => ({ ...s, quarter: ((s.quarter + 1) % 4) as Transform["quarter"] }));
      else if (e.key.toLowerCase() === "h") setT((s) => ({ ...s, flipH: !s.flipH }));
      else if (e.key.toLowerCase() === "v") setT((s) => ({ ...s, flipV: !s.flipV }));
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Load a downscaled preview source for the selected image.
  const selectedFileId = selected?.id;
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

  const effectiveBg = x.format === "image/jpeg" || t.bgMode === "color" ? t.bg : null;

  // Live preview uses the same drawing routine as the export.
  useEffect(() => {
    if (!pv || pv.id !== selectedFileId) return;
    const id = requestAnimationFrame(() => {
      const canvas = canvasRef.current; if (!canvas) return;
      try {
        const { cw, ch } = layout(pv.w, pv.h, t);
        drawTransform(canvas, pv.canvas, pv.w, pv.h, t, Math.max(1, Math.round(cw)), Math.max(1, Math.round(ch)), effectiveBg);
      } catch { /* preview errors are non-fatal */ }
    });
    return () => cancelAnimationFrame(id);
  }, [pv, t, effectiveBg, selectedFileId]);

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

  function reset() { clearAll(); setT(DEFAULT_T); setX(DEFAULT_X); }

  function setFine(v: number) {
    if (!Number.isFinite(v)) return;
    patchT({ fine: Math.round(clamp(v, -45, 45) * 10) / 10 });
  }
  function clamp(n: number, lo: number, hi: number) { return Math.min(hi, Math.max(lo, n)); }

  function validate(): string {
    if (!items.length) return "Add at least one image first.";
    if (x.resize === "edge" && !(x.maxEdge >= 16 && x.maxEdge <= MAX_SIDE)) return `Maximum edge must be between 16 and ${MAX_SIDE.toLocaleString()} pixels.`;
    return "";
  }

  async function exportAll() {
    const problem = validate();
    if (problem) { setError(problem); return; }
    setError(""); setMessage("");
    cancelRef.current = false; setBusy(true); setProgress(0);
    const snapT = t; const snapX = x; const key = settingsKey;
    const bg = snapX.format === "image/jpeg" || snapT.bgMode === "color" ? snapT.bg : null;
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
        const dims = outputSize(d.width, d.height, snapT, snapX);
        if (dims.width > MAX_SIDE || dims.height > MAX_SIDE) throw new Error(`Output side exceeds ${MAX_SIDE.toLocaleString()} px. Use a smaller maximum edge.`);
        if (dims.width * dims.height > MAX_OUTPUT_PIXELS) throw new Error("Output dimensions exceed the safe browser limit. Use a smaller maximum edge.");
        const canvas = document.createElement("canvas");
        drawTransform(canvas, d.source, d.width, d.height, snapT, dims.width, dims.height, bg);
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
    } else { setRanKey(key); setMessage(`${ok} of ${ids.length} image${ids.length === 1 ? "" : "s"} exported as ${LABEL[snapX.format]}${fail ? ` · ${fail} failed` : ""}.`); }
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
      triggerDownload(url, `toolsab-rotated-${Date.now()}.zip`);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch { setError("The ZIP archive could not be created. Download images individually instead."); }
    finally { setZipping(false); }
  }

  const formats: Format[] = avifOk ? ["image/webp", "image/jpeg", "image/png", "image/avif"] : ["image/webp", "image/jpeg", "image/png"];
  const done = items.filter((i) => i.result);
  const stale = done.length > 0 && ranKey !== "" && ranKey !== settingsKey;
  const angle = totalAngle(t);
  const outDims = selected?.srcW && selected?.srcH ? outputSize(selected.srcW, selected.srcH, t, x) : null;
  const changed = JSON.stringify(t) !== JSON.stringify(DEFAULT_T);
  const pct = ((t.fine + 45) / 90) * 100;
  const fineStyle = { "--lo": `${Math.min(pct, 50)}%`, "--hi": `${Math.max(pct, 50)}%` } as React.CSSProperties;
  const qPct = ((x.quality - 30) / 70) * 100;
  const qStyle = { "--lo": "0%", "--hi": `${qPct}%` } as React.CSSProperties;

  return <ToolShell title="Image Rotator" wide onReset={reset}><div className="ir">
    <div className="ir-hero">
      <div><span className="ir-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><h2>Rotate, flip &amp; straighten</h2><p>Quarter turns, fine straightening, flips and smart canvas fitting for a single photo or a whole batch, with a live preview that matches the export.</p></div>
      <span className="ir-badge">🔒 Files never leave your browser</span>
    </div>

    {items.length === 0 && <label className={`ir-drop${dragging ? " is-drag" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(Array.from(e.dataTransfer.files)); }}>
      <span className="ir-drop-icon">＋</span>
      <strong>{dragging ? "Drop to add" : "Drop images, click to browse, or paste"}</strong>
      <small>Up to {MAX_FILES} images · 100 MB each · EXIF orientation is applied automatically</small>
      <input type="file" accept="image/*" multiple onChange={(e) => { const picked = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = ""; addFiles(picked); }} />
    </label>}

    {items.length > 0 && <div className="ir-layout">
      <section className="ir-card">
        <div className="ir-toolbar">
          <button type="button" onClick={() => patchT({ quarter: ((t.quarter + 3) % 4) as Transform["quarter"] })} disabled={busy} title="Rotate left ( [ )">⟲ Left</button>
          <button type="button" onClick={() => patchT({ quarter: ((t.quarter + 1) % 4) as Transform["quarter"] })} disabled={busy} title="Rotate right ( ] )">⟳ Right</button>
          <button type="button" onClick={() => patchT({ quarter: ((t.quarter + 2) % 4) as Transform["quarter"] })} disabled={busy}>180°</button>
          <button type="button" className={t.flipH ? "on" : ""} onClick={() => patchT({ flipH: !t.flipH })} disabled={busy} title="Flip horizontal ( H )">⇋ Flip H</button>
          <button type="button" className={t.flipV ? "on" : ""} onClick={() => patchT({ flipV: !t.flipV })} disabled={busy} title="Flip vertical ( V )">⇅ Flip V</button>
          <button type="button" className={grid ? "on" : ""} onClick={() => setGrid((g) => !g)}>▦ Grid</button>
          <button type="button" onClick={() => setT((s) => ({ ...DEFAULT_T, bgMode: s.bgMode, bg: s.bg, fit: s.fit }))} disabled={busy || !changed}>Reset</button>
        </div>
        <div className="ir-stage">
          <div className="ir-canvaswrap">
            <canvas ref={canvasRef} className="ir-canvas" aria-label="Live transform preview" />
            {grid && <span className="ir-grid" aria-hidden="true" />}
          </div>
          {!pv && <div className="ir-loading">Loading…</div>}
        </div>
        <div className="ir-info">
          <span>{selected?.file.name} · {fmtBytes(selected?.file.size ?? 0)}{selected?.srcW ? ` · ${selected.srcW}×${selected.srcH}px` : ""}</span>
          <b>{outDims ? `→ ${outDims.width}×${outDims.height}px` : ""} · {angle % 1 === 0 ? angle : angle.toFixed(1)}°{t.flipH ? " · H-flip" : ""}{t.flipV ? " · V-flip" : ""}</b>
        </div>

        <div className="ir-strip">
          {items.map((i) => <div key={i.id} className={`ir-chip${i.id === selected?.id ? " is-active" : ""}`}>
            <button type="button" className="ir-chip-img" onClick={() => setSelectedId(i.id)} aria-label={`Select ${i.file.name}`}><img src={i.thumb} alt="" /></button>
            <span className={`ir-dotstatus is-${i.status}`} title={i.error ?? i.status} />
            <button type="button" className="ir-chip-x" disabled={busy} onClick={() => removeItem(i.id)} aria-label={`Remove ${i.file.name}`}>✕</button>
          </div>)}
          {items.length < MAX_FILES && <label className="ir-chip ir-add" aria-label="Add more images">＋<input type="file" accept="image/*" multiple disabled={busy} onChange={(e) => { const picked = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = ""; addFiles(picked); }} /></label>}
        </div>
      </section>

      <section className="ir-card">
        <div className="ir-field">
          <div className="ir-sliderhead"><span>Straighten</span><span className="ir-val">{t.fine > 0 ? "+" : ""}{t.fine}°</span></div>
          <input className="ir-range" type="range" min={-45} max={45} step={0.1} value={t.fine} style={fineStyle} onChange={(e) => setFine(Number(e.target.value))} onDoubleClick={() => setFine(0)} aria-label="Straighten angle" />
          <div className="ir-inline">
            <button type="button" className="ir-mini" onClick={() => setFine(t.fine - 0.1)} disabled={busy}>−0.1°</button>
            <input className="tool-input ir-num" type="number" step={0.1} min={-45} max={45} value={t.fine} onChange={(e) => setFine(Number(e.target.value))} aria-label="Exact fine angle" />
            <button type="button" className="ir-mini" onClick={() => setFine(t.fine + 0.1)} disabled={busy}>+0.1°</button>
            <button type="button" className="ir-mini" onClick={() => setFine(0)} disabled={busy || t.fine === 0}>Zero</button>
          </div>
          <small>Fine tune tilted horizons from −45° to +45°. Double-click the slider to reset.</small>
        </div>

        <div className="ir-field"><span>When the angle isn’t a quarter turn</span>
          <div className="ir-fit" role="radiogroup" aria-label="Canvas fit">{(Object.keys(FIT_INFO) as Fit[]).map((f) => <button key={f} type="button" role="radio" aria-checked={t.fit === f} className={t.fit === f ? "on" : ""} onClick={() => patchT({ fit: f })} disabled={busy}><strong>{FIT_INFO[f][0]}</strong><small>{FIT_INFO[f][1]}</small></button>)}</div>
        </div>

        {t.fit !== "crop" && <div className="ir-field"><span>Empty corners</span>
          <div className="ir-seg" role="radiogroup"><button type="button" role="radio" aria-checked={t.bgMode === "transparent"} className={t.bgMode === "transparent" ? "on" : ""} onClick={() => patchT({ bgMode: "transparent" })} disabled={busy}>Transparent</button><button type="button" role="radio" aria-checked={t.bgMode === "color"} className={t.bgMode === "color" ? "on" : ""} onClick={() => patchT({ bgMode: "color" })} disabled={busy}>Colour</button></div>
          {(t.bgMode === "color" || x.format === "image/jpeg") && <div className="ir-color"><input type="color" value={t.bg} onChange={(e) => patchT({ bg: e.target.value })} aria-label="Background colour" disabled={busy} /><code>{t.bg.toUpperCase()}</code></div>}
          {x.format === "image/jpeg" && <small>JPEG has no transparency, so the colour is used.</small>}
        </div>}

        <div className="ir-field"><span>Output format</span>
          <div className="ir-seg" role="radiogroup">{formats.map((f) => <button key={f} type="button" role="radio" aria-checked={x.format === f} className={x.format === f ? "on" : ""} onClick={() => patchX({ format: f })} disabled={busy}>{LABEL[f]}</button>)}</div>
        </div>

        {x.format !== "image/png" && <div className="ir-field">
          <div className="ir-sliderhead"><span>Quality</span><span className="ir-val">{x.quality}%</span></div>
          <input className="ir-range" type="range" min={30} max={100} value={x.quality} style={qStyle} onChange={(e) => patchX({ quality: Number(e.target.value) })} disabled={busy} aria-label="Quality" />
        </div>}

        <div className="ir-field"><span>Size</span>
          <div className="ir-seg" role="radiogroup"><button type="button" role="radio" aria-checked={x.resize === "original"} className={x.resize === "original" ? "on" : ""} onClick={() => patchX({ resize: "original" })} disabled={busy}>Original</button><button type="button" role="radio" aria-checked={x.resize === "edge"} className={x.resize === "edge" ? "on" : ""} onClick={() => patchX({ resize: "edge" })} disabled={busy}>Max edge</button></div>
          {x.resize === "edge" && <div className="ir-inline"><input className="tool-input ir-num" type="number" min={16} max={MAX_SIDE} value={x.maxEdge} onChange={(e) => patchX({ maxEdge: Math.round(Number(e.target.value)) })} disabled={busy} /><em>px longest side · never upscales</em></div>}
        </div>

        <label className="ir-field"><span>File name suffix</span>
          <input className="tool-input" type="text" maxLength={30} value={x.suffix} onChange={(e) => patchX({ suffix: e.target.value })} disabled={busy} />
          <small>Example: {selected ? outName(selected.file, x) : `photo${x.suffix}.${EXT[x.format]}`}</small>
        </label>

        <div className="ir-actions">
          {!busy
            ? <button className="btn" type="button" onClick={() => void exportAll()} disabled={!items.length}>{stale ? "Re-export with new settings" : `Export ${items.length} image${items.length === 1 ? "" : "s"}`}</button>
            : <button className="btn" type="button" onClick={() => { cancelRef.current = true; }}>Stop ({progress}%)</button>}
          <button type="button" className="ir-ghost" onClick={clearAll} disabled={busy}>Clear all</button>
        </div>
        {busy && <div className="ir-bar" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${progress}%` }} /></div>}
        <p className="ir-note">The same transform is applied to every image in the batch. Shortcuts: [ and ] rotate, H and V flip.</p>
      </section>
    </div>}

    {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}
    {stale && !busy && <p className="ir-stale">Settings changed since the last export. Press “Re-export” to apply them.</p>}

    {done.length > 0 && <section className="ir-card">
      <div className="ir-head"><h3>Results</h3>{done.length > 1 && <button className="btn" type="button" onClick={() => void downloadZip()} disabled={zipping || busy}>{zipping ? "Building ZIP…" : `Download all (${done.length}) as ZIP`}</button>}</div>
      <div className="ir-results">
        {done.map((i) => <article key={i.id} className="ir-res">
          <div className="ir-resimg"><img src={i.result!.url} alt={`Transformed ${i.file.name}`} /></div>
          <p>{i.result!.name}<br /><small>{i.result!.width}×{i.result!.height}px · {fmtBytes(i.result!.size)}</small></p>
          <button className="btn" type="button" onClick={() => triggerDownload(i.result!.url, i.result!.name)}>Download</button>
        </article>)}
      </div>
    </section>}
    {items.some((i) => i.status === "error") && <section className="ir-card"><h3>Problems</h3><ul className="ir-errs">{items.filter((i) => i.status === "error").map((i) => <li key={i.id}><b>{i.file.name}</b>: {i.error}</li>)}</ul></section>}

    <style jsx global>{`
      .ir{display:grid;gap:18px;color:#172033}
      .ir-hero{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:center;padding:20px 22px;border-radius:18px;background:linear-gradient(135deg,#fff3ec,#fff 60%);border:1px solid #ffe0d0}
      .ir-hero h2{margin:4px 0;font-size:22px;letter-spacing:-.01em}
      .ir-hero p{margin:0;color:#5b667a;font-size:13px;line-height:1.5;max-width:600px}
      .ir-eyebrow{font-size:10.5px;font-weight:800;letter-spacing:.12em;color:#c44b20}
      .ir-badge{padding:7px 12px;border-radius:999px;background:#e9f9ef;color:#17703a;font-size:12px;font-weight:700}
      .ir-drop{position:relative;display:grid;gap:6px;justify-items:center;text-align:center;padding:52px 18px;border:2px dashed #d6deea;border-radius:18px;background:linear-gradient(135deg,#fff7f2,#fff);cursor:pointer;transition:all .18s}
      .ir-drop:hover,.ir-drop:focus-within,.ir-drop.is-drag{border-color:#ff7a47;box-shadow:0 0 0 4px rgba(255,90,31,.1)}
      .ir-drop strong{font-size:15px}.ir-drop small{color:#687489;font-size:12px}
      .ir-drop-icon{display:grid;width:44px;height:44px;place-items:center;border-radius:13px;color:#c44b20;background:#fff0e8;font-size:26px}
      .ir-drop input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
      .ir-layout{display:grid;grid-template-columns:minmax(0,1.3fr) minmax(300px,1fr);gap:18px;align-items:start}
      .ir-card{padding:16px;border:1px solid #e5e9f0;border-radius:18px;background:#fff;box-shadow:0 8px 28px rgba(23,32,51,.05)}
      .ir-card h3{margin:0 0 12px;font-size:15px}
      .ir-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:12px}.ir-head h3{margin:0}
      .ir-toolbar{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
      .ir-toolbar button,.ir-mini,.ir-ghost{padding:7px 11px;border:1px solid #e1e6ee;border-radius:10px;background:#fff;font-size:12px;font-weight:700;color:#445068;cursor:pointer}
      .ir-toolbar button:hover:not(:disabled),.ir-mini:hover:not(:disabled),.ir-ghost:hover:not(:disabled){border-color:#ff7a47;color:#c44b20}
      .ir-toolbar button.on{background:#fff0e8;border-color:#ff7a47;color:#c44b20}
      .ir-toolbar button:disabled,.ir-mini:disabled,.ir-ghost:disabled{opacity:.45;cursor:not-allowed}
      .ir-stage{position:relative;display:grid;place-items:center;padding:14px;border-radius:14px;border:1px solid #e5e9f0;background:#f6f8fb;min-height:240px}
      .ir-canvaswrap{position:relative;display:inline-block;line-height:0;background:repeating-conic-gradient(#e9edf3 0 25%,#fff 0 50%) 0 0/16px 16px;box-shadow:0 6px 24px rgba(23,32,51,.15);border-radius:4px;overflow:hidden}
      .ir-canvas{display:block;max-width:100%;max-height:520px;width:auto;height:auto}
      .ir-grid{position:absolute;inset:0;pointer-events:none;background-image:linear-gradient(rgba(255,255,255,.55) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.55) 1px,transparent 1px);background-size:12.5% 12.5%;mix-blend-mode:difference;opacity:.7}
      .ir-loading{position:absolute;inset:0;display:grid;place-items:center;background:rgba(255,255,255,.7);font-weight:700;font-size:13px;color:#5b667a;border-radius:14px}
      .ir-info{display:flex;flex-wrap:wrap;gap:8px 14px;justify-content:space-between;margin-top:10px;font-size:11.5px;color:#687489;overflow-wrap:anywhere}
      .ir-info b{color:#c44b20}
      .ir-strip{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
      .ir-chip{position:relative;width:58px;height:58px;border:2px solid transparent;border-radius:12px;background:#eef1f6;overflow:visible}
      .ir-chip.is-active{border-color:#ff5a1f;box-shadow:0 0 0 3px rgba(255,90,31,.15)}
      .ir-chip-img{display:block;width:100%;height:100%;padding:0;border:0;border-radius:10px;overflow:hidden;background:none;cursor:pointer}
      .ir-chip-img img{width:100%;height:100%;object-fit:cover;display:block}
      .ir-chip-x{position:absolute;top:-7px;right:-7px;width:20px;height:20px;padding:0;border:1px solid #e1e6ee;border-radius:50%;background:#fff;font-size:10px;cursor:pointer;color:#445068;line-height:1}
      .ir-chip-x:hover:not(:disabled){border-color:#c0392b;color:#c0392b}
      .ir-dotstatus{position:absolute;left:4px;bottom:4px;width:10px;height:10px;border-radius:50%;border:2px solid #fff;background:#c9d1de}
      .ir-dotstatus.is-done{background:#22a55a}.ir-dotstatus.is-error{background:#d6453a}.ir-dotstatus.is-working{background:#ff9a5c}
      .ir-add{display:grid;place-items:center;border:2px dashed #d6deea;background:#fff7f2;color:#c44b20;font-size:22px;cursor:pointer}
      .ir-add input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
      .ir-field{display:grid;gap:8px;margin-bottom:16px;font-size:12.5px;font-weight:700}
      .ir-field small{font-weight:500;color:#687489;font-size:11.5px;line-height:1.45}
      .ir-sliderhead{display:flex;align-items:center;justify-content:space-between}
      .ir-val{min-width:54px;padding:3px 9px;border-radius:999px;background:#fff0e8;color:#c44b20;font-size:11.5px;font-weight:800;text-align:center;font-variant-numeric:tabular-nums}
      .ir-range{-webkit-appearance:none;appearance:none;display:block;width:100%;height:24px;margin:0;padding:0;background:transparent;cursor:pointer;accent-color:#ff5a1f;--lo:0%;--hi:0%}
      .ir-range:focus{outline:none}
      .ir-range::-webkit-slider-runnable-track{height:6px;border-radius:999px;background:linear-gradient(90deg,#e3e8f0 var(--lo),#ff7a47 var(--lo),#ff5a1f var(--hi),#e3e8f0 var(--hi))}
      .ir-range::-moz-range-track{height:6px;border-radius:999px;background:linear-gradient(90deg,#e3e8f0 var(--lo),#ff7a47 var(--lo),#ff5a1f var(--hi),#e3e8f0 var(--hi))}
      .ir-range::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:18px;height:18px;margin-top:-6px;border-radius:50%;background:#fff;border:3px solid #ff5a1f;box-shadow:0 2px 6px rgba(196,75,32,.35);transition:transform .12s,box-shadow .12s}
      .ir-range::-moz-range-thumb{width:12px;height:12px;border-radius:50%;background:#fff;border:3px solid #ff5a1f;box-shadow:0 2px 6px rgba(196,75,32,.35)}
      .ir-range:hover::-webkit-slider-thumb{transform:scale(1.12)}
      .ir-range:active::-webkit-slider-thumb{transform:scale(1.2);box-shadow:0 0 0 6px rgba(255,90,31,.15)}
      .ir-range:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 5px rgba(255,90,31,.25)}
      .ir-range:focus-visible::-moz-range-thumb{box-shadow:0 0 0 5px rgba(255,90,31,.25)}
      .ir-range:disabled{opacity:.5;cursor:not-allowed}
      .ir-inline{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .ir-inline em{font-style:normal;font-weight:500;color:#687489;font-size:11.5px}
      .ir-num{max-width:96px}
      .ir-fit{display:grid;gap:6px}
      .ir-fit button{display:grid;gap:2px;text-align:left;padding:9px 12px;border:1px solid #e1e6ee;border-radius:12px;background:#fff;cursor:pointer}
      .ir-fit button strong{font-size:12.5px;color:#172033}.ir-fit button small{font-size:11px;color:#687489;font-weight:500}
      .ir-fit button.on{border-color:#ff7a47;background:#fff8f4}.ir-fit button.on strong{color:#c44b20}
      .ir-fit button:disabled{opacity:.5;cursor:not-allowed}
      .ir-seg{display:flex;flex-wrap:wrap;gap:4px;padding:4px;border-radius:12px;background:#f1f4f9}
      .ir-seg button{flex:1;min-width:70px;padding:8px 10px;border:0;border-radius:9px;background:transparent;font-weight:700;font-size:12px;color:#445068;cursor:pointer}
      .ir-seg button.on{background:#fff;color:#c44b20;box-shadow:0 2px 8px rgba(23,32,51,.1)}
      .ir-seg button:disabled{opacity:.5;cursor:not-allowed}
      .ir-color{display:flex;align-items:center;gap:10px}
      .ir-color input{width:44px;height:34px;padding:0;border:1px solid #e1e6ee;border-radius:8px;background:#fff;cursor:pointer}
      .ir-actions{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
      .ir-bar{height:8px;margin-top:14px;border-radius:99px;background:#eef1f6;overflow:hidden}
      .ir-bar i{display:block;height:100%;background:linear-gradient(90deg,#ff7a47,#ff5a1f);transition:width .25s}
      .ir-note{margin:12px 0 0;color:#687489;font-size:11.5px;line-height:1.5}
      .ir-stale{margin:0;padding:10px 14px;border-radius:12px;background:#fff7e6;color:#8a5a00;font-size:12.5px;font-weight:600}
      .ir-results{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px}
      .ir-res{display:grid;gap:8px;padding:10px;border:1px solid #e5e9f0;border-radius:14px;background:#fbfcfe}
      .ir-res p{margin:0;font-size:12px;font-weight:700;overflow-wrap:anywhere}
      .ir-res small{font-weight:500;color:#687489}
      .ir-resimg{display:grid;place-items:center;height:170px;border-radius:10px;background:repeating-conic-gradient(#f1f4f9 0 25%,#fff 0 50%) 0 0/16px 16px;overflow:hidden}
      .ir-resimg img{max-width:100%;max-height:100%;object-fit:contain;display:block}
      .ir-errs{margin:0;padding-left:18px;font-size:12.5px;color:#c0392b;display:grid;gap:4px}
      @media(max-width:900px){.ir-layout{grid-template-columns:1fr}}
    `}</style>
  </div></ToolShell>;
}