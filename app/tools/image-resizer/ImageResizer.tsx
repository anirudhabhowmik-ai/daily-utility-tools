"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import ToolShell from "../ToolShell";

/* ───────────────────────── Types & constants ───────────────────────── */

type OutFormat = "original" | "image/webp" | "image/jpeg" | "image/png";
type ExportType = "image/webp" | "image/jpeg" | "image/png";
type Mode = "pixels" | "percent";
type Fit = "inside" | "cover" | "stretch";

type QueueItem = {
  id: string;
  file: File;
  url: string;
  width: number;
  height: number;
  error?: string;
};

type ResultItem = {
  id: string;
  name: string;
  url: string;
  blob: Blob | null;
  width: number;
  height: number;
  size: number;
  originalName: string;
  originalSize: number;
  originalWidth: number;
  originalHeight: number;
  error?: string;
};

type Settings = {
  mode: Mode;
  percent: number;
  width: string;
  height: string;
  fit: Fit;
  noUpscale: boolean;
};

type Plan = { ow: number; oh: number; sx: number; sy: number; sw: number; sh: number };

const MAX_FILES = 10;
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 120_000_000;
const MAX_OUTPUT_PIXELS = 60_000_000;
const MAX_SIDE = 12000;

const PRESETS: Array<{ id: string; label: string; w: number; h: number; fit: Fit }> = [
  { id: "hd", label: "HD", w: 1280, h: 720, fit: "inside" },
  { id: "fhd", label: "Full HD", w: 1920, h: 1080, fit: "inside" },
  { id: "4k", label: "4K", w: 3840, h: 2160, fit: "inside" },
  { id: "square", label: "Square post", w: 1080, h: 1080, fit: "cover" },
  { id: "story", label: "Story / Reel", w: 1080, h: 1920, fit: "cover" },
  { id: "share", label: "Social share", w: 1200, h: 630, fit: "cover" },
  { id: "thumb", label: "Thumbnail", w: 400, h: 400, fit: "cover" },
  { id: "icon", label: "App icon", w: 512, h: 512, fit: "cover" },
];

const PERCENT_CHIPS = [25, 50, 75, 100, 150, 200];

/* ───────────────────────── Helpers ───────────────────────── */

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function toNumber(value: string): number {
  return value.trim() === "" ? 0 : Number(value);
}

function resolveType(file: File, format: OutFormat): ExportType {
  if (format !== "original") return format;
  if (file.type === "image/jpeg" || file.type === "image/webp" || file.type === "image/png") return file.type;
  return "image/png";
}

function extensionFor(type: ExportType): string {
  return type === "image/jpeg" ? "jpg" : type === "image/webp" ? "webp" : "png";
}

function validateSettings(s: Settings): string {
  if (s.mode === "percent") {
    if (!Number.isFinite(s.percent) || s.percent < 1 || s.percent > 400) return "Scale must be between 1% and 400%.";
    return "";
  }
  const w = toNumber(s.width);
  const h = toNumber(s.height);
  if (!w && !h) return "Enter a width, a height, or both.";
  for (const [label, raw, value] of [["Width", s.width, w], ["Height", s.height, h]] as const) {
    if (raw.trim() === "") continue;
    if (!Number.isInteger(value) || value < 1 || value > MAX_SIDE) return `${label} must be a whole number from 1 to ${MAX_SIDE.toLocaleString()} px.`;
  }
  if (w && h && w * h > MAX_OUTPUT_PIXELS) return "Target size is above 60 million pixels in total.";
  return "";
}

function planSize(srcW: number, srcH: number, s: Settings): Plan {
  let ow: number;
  let oh: number;
  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;

  if (s.mode === "percent") {
    let factor = s.percent / 100;
    if (s.noUpscale) factor = Math.min(factor, 1);
    ow = Math.max(1, Math.round(srcW * factor));
    oh = Math.max(1, Math.round(srcH * factor));
    return { ow, oh, sx, sy, sw, sh };
  }

  const W = toNumber(s.width);
  const H = toNumber(s.height);
  const both = W > 0 && H > 0;

  if (both && s.fit === "stretch") {
    ow = W;
    oh = H;
  } else if (both && s.fit === "cover") {
    const factor = Math.max(W / srcW, H / srcH);
    sw = Math.min(srcW, W / factor);
    sh = Math.min(srcH, H / factor);
    sx = (srcW - sw) / 2;
    sy = (srcH - sh) / 2;
    ow = W;
    oh = H;
  } else {
    let factor = Math.min(W ? W / srcW : Infinity, H ? H / srcH : Infinity);
    if (s.noUpscale) factor = Math.min(factor, 1);
    ow = Math.max(1, Math.round(srcW * factor));
    oh = Math.max(1, Math.round(srcH * factor));
  }
  return { ow, oh, sx, sy, sw, sh };
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** High-quality resize: halves step by step for large reductions (avoids aliasing), then final draw. */
async function renderToBlob(bitmap: ImageBitmap, plan: Plan, type: ExportType, quality: number, background: string): Promise<Blob> {
  let source: CanvasImageSource = bitmap;
  let { sx, sy, sw, sh } = plan;
  let temp: HTMLCanvasElement | null = null;

  while (sw >= plan.ow * 2 && sh >= plan.oh * 2) {
    const nw = Math.max(plan.ow, Math.round(sw / 2));
    const nh = Math.max(plan.oh, Math.round(sh / 2));
    const next = makeCanvas(nw, nh);
    const ctx = next.getContext("2d");
    if (!ctx) throw new Error("Your browser could not create an image canvas.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, sx, sy, sw, sh, 0, 0, nw, nh);
    if (temp) { temp.width = 0; temp.height = 0; }
    temp = next;
    source = next;
    sx = 0; sy = 0; sw = nw; sh = nh;
  }

  const out = makeCanvas(plan.ow, plan.oh);
  const context = out.getContext("2d");
  if (!context) throw new Error("Your browser could not create an image canvas.");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  if (type === "image/jpeg") {
    context.fillStyle = background;
    context.fillRect(0, 0, plan.ow, plan.oh);
  }
  context.drawImage(source, sx, sy, sw, sh, 0, 0, plan.ow, plan.oh);
  if (temp) { temp.width = 0; temp.height = 0; }

  const blob = await new Promise<Blob>((resolve, reject) =>
    out.toBlob((value) => (value ? resolve(value) : reject(new Error("Image export failed."))), type, quality / 100),
  );
  out.width = 0; out.height = 0;
  if (blob.type !== type) throw new Error(`This browser can't export ${type.split("/")[1].toUpperCase()}. Try PNG or JPEG.`);
  return blob;
}

/* Minimal store-only ZIP writer (no dependencies) */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function buildZip(entries: Array<{ name: string; blob: Blob }>): Promise<Blob> {
  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: BlobPart[] = [];
  let centralSize = 0;
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();

  for (const entry of entries) {
    const data = new Uint8Array(await entry.blob.arrayBuffer());
    const name = encoder.encode(entry.name);
    const crc = crc32(data);

    const header = new Uint8Array(30 + name.length);
    const h = new DataView(header.buffer);
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x0800, true);
    h.setUint16(8, 0, true);
    h.setUint16(10, dosTime, true);
    h.setUint16(12, dosDate, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true);
    h.setUint32(22, data.length, true);
    h.setUint16(26, name.length, true);
    h.setUint16(28, 0, true);
    header.set(name, 30);

    const record = new Uint8Array(46 + name.length);
    const c = new DataView(record.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true);
    c.setUint16(12, dosTime, true);
    c.setUint16(14, dosDate, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true);
    c.setUint16(30, 0, true);
    c.setUint16(32, 0, true);
    c.setUint16(34, 0, true);
    c.setUint16(36, 0, true);
    c.setUint32(38, 0, true);
    c.setUint32(42, offset, true);
    record.set(name, 46);

    parts.push(header, data);
    central.push(record);
    centralSize += record.length;
    offset += header.length + data.length;
  }

  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(4, 0, true);
  e.setUint16(6, 0, true);
  e.setUint16(8, entries.length, true);
  e.setUint16(10, entries.length, true);
  e.setUint32(12, centralSize, true);
  e.setUint32(16, offset, true);
  e.setUint16(20, 0, true);

  return new Blob([...parts, ...central, end], { type: "application/zip" });
}

function saveUrl(url: string, filename: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/* ───────────────────────── Component ───────────────────────── */

export default function ImageResizer() {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [results, setResults] = useState<ResultItem[]>([]);

  const [mode, setMode] = useState<Mode>("pixels");
  const [percent, setPercent] = useState(50);
  const [width, setWidth] = useState("");
  const [height, setHeight] = useState("");
  const [link, setLink] = useState(true);
  const [fit, setFit] = useState<Fit>("inside");
  const [noUpscale, setNoUpscale] = useState(false);
  const [presetId, setPresetId] = useState("original");

  const [format, setFormat] = useState<OutFormat>("image/webp");
  const [quality, setQuality] = useState(82);
  const [background, setBackground] = useState("#ffffff");

  const [busy, setBusy] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const itemsRef = useRef<QueueItem[]>([]);
  itemsRef.current = items;
  const idCounter = useRef(0);
  const cancelRef = useRef(false);

  const settings: Settings = useMemo(
    () => ({ mode, percent, width, height, fit, noUpscale }),
    [mode, percent, width, height, fit, noUpscale],
  );
  const settingsError = useMemo(() => validateSettings(settings), [settings]);
  const readyItems = items.filter((item) => !item.error);
  const reference = readyItems[0];

  /* Any settings change invalidates previous results */
  useEffect(() => {
    setResults([]);
    setMessage("");
  }, [mode, percent, width, height, fit, noUpscale, format, quality, background]);

  /* Revoke result URLs when replaced / unmounted */
  useEffect(() => () => results.forEach((item) => { if (item.url) URL.revokeObjectURL(item.url); }), [results]);

  /* Revoke queue URLs on unmount */
  useEffect(() => () => {
    cancelRef.current = true;
    itemsRef.current.forEach((item) => { if (item.url) URL.revokeObjectURL(item.url); });
  }, []);

  const addFiles = useCallback(async (incoming: File[]) => {
    setError("");
    setMessage("");
    if (!incoming.length) return;

    const images = incoming.filter((file) => file.type.startsWith("image/"));
    const notImages = incoming.length - images.length;
    const known = new Set(itemsRef.current.map((item) => `${item.file.name}|${item.file.size}|${item.file.lastModified}`));
    const fresh = images.filter((file) => {
      const key = `${file.name}|${file.size}|${file.lastModified}`;
      if (known.has(key)) return false;
      known.add(key);
      return true;
    });
    const room = Math.max(0, MAX_FILES - itemsRef.current.length);
    const accepted = fresh.slice(0, room);
    const overflow = fresh.length - accepted.length;

    const notes: string[] = [];
    if (notImages) notes.push(`${notImages} non-image file${notImages === 1 ? " was" : "s were"} skipped.`);
    if (overflow > 0) notes.push(`Queue limit is ${MAX_FILES} images; ${overflow} extra ${overflow === 1 ? "image was" : "images were"} skipped.`);
    if (images.length - fresh.length > 0) notes.push("Duplicate files were ignored.");

    const created: QueueItem[] = [];
    for (const file of accepted) {
      const id = `img-${++idCounter.current}`;
      let w = 0;
      let h = 0;
      let problem: string | undefined;
      let url = "";
      if (file.size > MAX_FILE_BYTES) {
        problem = "Exceeds the 100 MB file limit.";
      } else {
        url = URL.createObjectURL(file);
        try {
          const bitmap = await createImageBitmap(file);
          w = bitmap.width;
          h = bitmap.height;
          bitmap.close();
          if (w * h > MAX_SOURCE_PIXELS) problem = "Exceeds the 120-megapixel source limit.";
        } catch {
          problem = "This browser could not open the image.";
        }
      }
      created.push({ id, file, url, width: w, height: h, error: problem });
    }

    if (created.length) {
      const hadReady = itemsRef.current.some((item) => !item.error);
      const firstReady = created.find((item) => !item.error);
      if (!hadReady && firstReady) {
        setWidth(String(firstReady.width));
        setHeight(String(firstReady.height));
      }
      setItems((prev) => [...prev, ...created]);
      setResults([]);
    }
    if (notes.length) setMessage(notes.join(" "));
  }, []);

  /* Paste images from clipboard */
  useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      const files = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith("image/"));
      if (files.length) { event.preventDefault(); void addFiles(files); }
    }
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [addFiles]);

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    const list = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    void addFiles(list);
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    if (busy) return;
    void addFiles(Array.from(event.dataTransfer.files));
  }

  function removeItem(id: string) {
    const target = items.find((item) => item.id === id);
    if (target?.url) URL.revokeObjectURL(target.url);
    const next = items.filter((item) => item.id !== id);
    setItems(next);
    setResults([]);
    setError("");
    if (!next.some((item) => !item.error)) { setWidth(""); setHeight(""); }
  }

  function reset() {
    cancelRef.current = true;
    items.forEach((item) => { if (item.url) URL.revokeObjectURL(item.url); });
    setItems([]); setResults([]);
    setMode("pixels"); setPercent(50); setWidth(""); setHeight(""); setLink(true); setFit("inside"); setNoUpscale(false); setPresetId("original");
    setFormat("image/webp"); setQuality(82); setBackground("#ffffff");
    setError(""); setMessage(""); setBusy(false); setZipping(false); setProgress({ done: 0, total: 0 });
  }

  /* Dimension inputs with optional aspect link (based on first image) */
  function onWidthChange(value: string) {
    setWidth(value);
    setPresetId("custom");
    if (link && reference && Number(value) > 0) setHeight(String(Math.max(1, Math.round((Number(value) * reference.height) / reference.width))));
  }
  function onHeightChange(value: string) {
    setHeight(value);
    setPresetId("custom");
    if (link && reference && Number(value) > 0) setWidth(String(Math.max(1, Math.round((Number(value) * reference.width) / reference.height))));
  }
  function onLinkChange(checked: boolean) {
    setLink(checked);
    if (checked && reference && Number(width) > 0) setHeight(String(Math.max(1, Math.round((Number(width) * reference.height) / reference.width))));
  }

  function applyPreset(id: string) {
    setMode("pixels");
    setPresetId(id);
    if (id === "original") {
      if (reference) { setWidth(String(reference.width)); setHeight(String(reference.height)); }
      setFit("inside"); setLink(true);
      return;
    }
    const preset = PRESETS.find((item) => item.id === id);
    if (!preset) return;
    setWidth(String(preset.w));
    setHeight(String(preset.h));
    setFit(preset.fit);
    setLink(false);
  }

  /* Live prediction per queue item */
  function planFor(item: QueueItem): Plan | null {
    if (item.error || settingsError) return null;
    return planSize(item.width, item.height, settings);
  }

  async function resize() {
    setError(""); setMessage("");
    if (!readyItems.length) { setError("Add at least one valid image first."); return; }
    if (settingsError) { setError(settingsError); return; }

    cancelRef.current = false;
    setBusy(true);
    setResults([]);
    setProgress({ done: 0, total: readyItems.length });

    const output: ResultItem[] = [];
    const usedNames = new Set<string>();
    let done = 0;

    try {
      for (const item of readyItems) {
        if (cancelRef.current) break;
        let bitmap: ImageBitmap | null = null;
        const base: Omit<ResultItem, "name" | "url" | "blob" | "width" | "height" | "size"> = {
          id: item.id,
          originalName: item.file.name,
          originalSize: item.file.size,
          originalWidth: item.width,
          originalHeight: item.height,
        };
        try {
          bitmap = await createImageBitmap(item.file);
          const plan = planSize(bitmap.width, bitmap.height, settings);
          if (plan.ow * plan.oh > MAX_OUTPUT_PIXELS) throw new Error("Output dimensions exceed the safe browser limit (60 MP).");
          const type = resolveType(item.file, format);
          const blob = await renderToBlob(bitmap, plan, type, quality, background);

          const stem = item.file.name.replace(/\.[^.]+$/, "") || "image";
          let name = `${stem}-${plan.ow}x${plan.oh}.${extensionFor(type)}`;
          for (let n = 2; usedNames.has(name.toLowerCase()); n++) name = `${stem}-${plan.ow}x${plan.oh}-${n}.${extensionFor(type)}`;
          usedNames.add(name.toLowerCase());

          output.push({ ...base, name, url: URL.createObjectURL(blob), blob, width: plan.ow, height: plan.oh, size: blob.size });
        } catch (caught) {
          output.push({ ...base, name: item.file.name, url: "", blob: null, width: 0, height: 0, size: 0, error: caught instanceof Error ? caught.message : "Resize failed." });
        } finally {
          bitmap?.close();
        }
        done++;
        setProgress({ done, total: readyItems.length });
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      setResults(output);
      const okCount = output.filter((item) => !item.error).length;
      setMessage(
        cancelRef.current
          ? `Stopped. ${okCount} of ${readyItems.length} images were resized before cancelling.`
          : `${okCount} of ${readyItems.length} images resized successfully.`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The image queue could not be resized.");
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    cancelRef.current = true;
  }

  async function downloadAll() {
    const ok = results.filter((item) => item.blob && !item.error);
    if (!ok.length) return;
    if (ok.length === 1) { saveUrl(ok[0].url, ok[0].name); return; }
    setZipping(true);
    try {
      const zip = await buildZip(ok.map((item) => ({ name: item.name, blob: item.blob as Blob })));
      const url = URL.createObjectURL(zip);
      saveUrl(url, "resized-images-toolsab.zip");
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch {
      setError("Could not create the ZIP file. Download the images individually instead.");
    } finally {
      setZipping(false);
    }
  }

  const okResults = results.filter((item) => !item.error);
  const totalBefore = okResults.reduce((sum, item) => sum + item.originalSize, 0);
  const totalAfter = okResults.reduce((sum, item) => sum + item.size, 0);
  const totalSavedPct = totalBefore ? Math.round((1 - totalAfter / totalBefore) * 100) : 0;
  const referencePlan = reference ? planFor(reference) : null;
  const showBackground = format === "image/jpeg" || format === "original";
  const progressPct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <ToolShell title="Image Resizer" wide onReset={reset}>
      <div className="rs-root">
        {/* Hero */}
        <header className="rs-hero">
          <div>
            <span className="rs-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span>
            <h2>Resize, crop-to-fit and convert images in bulk</h2>
            <p>Pixel or percentage sizing, social presets, smart down-scaling, WebP / JPEG / PNG export and one-click ZIP download. Nothing is uploaded.</p>
          </div>
          <div className="rs-badges">
            <span className="rs-badge rs-badge-green">● Files stay in your browser</span>
            <span className="rs-badge">Up to {MAX_FILES} images</span>
            <span className="rs-badge">ZIP export</span>
          </div>
        </header>

        <div className="rs-grid">
          {/* LEFT: queue */}
          <section className="rs-card">
            <div className="rs-card-head">
              <h3>1 · Images</h3>
              <span className="rs-count">{items.length}/{MAX_FILES}</span>
            </div>

            <label
              className={`rs-drop${dragging ? " is-drag" : ""}${busy ? " is-disabled" : ""}`}
              onDragOver={(event) => { event.preventDefault(); if (!busy) setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
            >
              <span className="rs-drop-icon">＋</span>
              <strong>{dragging ? "Drop to add images" : items.length ? "Add more images" : "Drop images here or click to browse"}</strong>
              <small>JPG, PNG, WebP, GIF, AVIF, BMP · up to 100 MB each · you can also paste (Ctrl/⌘ + V)</small>
              <input type="file" accept="image/*" multiple disabled={busy || items.length >= MAX_FILES} onChange={onPick} />
            </label>

            {items.length > 0 && (
              <ul className="rs-queue">
                {items.map((item) => {
                  const plan = planFor(item);
                  return (
                    <li key={item.id} className={`rs-queue-item${item.error ? " has-error" : ""}`}>
                      <div className="rs-thumb">{item.url && !item.error ? <img src={item.url} alt="" /> : <span>!</span>}</div>
                      <div className="rs-queue-info">
                        <strong title={item.file.name}>{item.file.name}</strong>
                        {item.error ? (
                          <span className="rs-error-text">{item.error}</span>
                        ) : (
                          <span>
                            {item.width} × {item.height}px · {formatBytes(item.file.size)}
                            {plan && <em> → {plan.ow} × {plan.oh}px</em>}
                          </span>
                        )}
                      </div>
                      <button type="button" className="rs-icon-btn" aria-label={`Remove ${item.file.name}`} onClick={() => removeItem(item.id)} disabled={busy}>×</button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* RIGHT: settings */}
          <section className="rs-card">
            <div className="rs-card-head"><h3>2 · Size &amp; output</h3></div>
            <fieldset className="rs-fieldset" disabled={busy}>
              <div className="rs-seg" role="group" aria-label="Resize mode">
                <button type="button" aria-pressed={mode === "pixels"} className={mode === "pixels" ? "is-active" : ""} onClick={() => setMode("pixels")}>By pixels</button>
                <button type="button" aria-pressed={mode === "percent"} className={mode === "percent" ? "is-active" : ""} onClick={() => setMode("percent")}>By percentage</button>
              </div>

              {mode === "pixels" ? (
                <>
                  <div className="rs-chips" role="group" aria-label="Size presets">
                    <button type="button" className={`rs-chip${presetId === "original" ? " is-active" : ""}`} onClick={() => applyPreset("original")} disabled={!reference}>Original</button>
                    {PRESETS.map((preset) => (
                      <button key={preset.id} type="button" className={`rs-chip${presetId === preset.id ? " is-active" : ""}`} onClick={() => applyPreset(preset.id)} title={`${preset.w} × ${preset.h}`}>
                        {preset.label}<small>{preset.w}×{preset.h}</small>
                      </button>
                    ))}
                  </div>

                  <div className="rs-two">
                    <label className="rs-field"><span>Width (px)</span>
                      <input className="rs-input" type="number" inputMode="numeric" min={1} max={MAX_SIDE} placeholder="Auto" value={width} onChange={(event) => onWidthChange(event.target.value)} />
                    </label>
                    <label className="rs-field"><span>Height (px)</span>
                      <input className="rs-input" type="number" inputMode="numeric" min={1} max={MAX_SIDE} placeholder="Auto" value={height} onChange={(event) => onHeightChange(event.target.value)} />
                    </label>
                  </div>

                  <label className="rs-check"><input type="checkbox" checked={link} onChange={(event) => onLinkChange(event.target.checked)} /> Link width &amp; height to the first image&apos;s ratio</label>

                  <div className="rs-field">
                    <span>Fit method</span>
                    <div className="rs-seg rs-seg-sm" role="group" aria-label="Fit method">
                      <button type="button" aria-pressed={fit === "inside"} className={fit === "inside" ? "is-active" : ""} onClick={() => setFit("inside")}>Fit inside</button>
                      <button type="button" aria-pressed={fit === "cover"} className={fit === "cover" ? "is-active" : ""} onClick={() => setFit("cover")}>Fill &amp; crop</button>
                      <button type="button" aria-pressed={fit === "stretch"} className={fit === "stretch" ? "is-active" : ""} onClick={() => setFit("stretch")}>Stretch</button>
                    </div>
                    <p className="rs-hint">
                      {fit === "inside" && "Keeps each image's ratio and fits it inside the box. Leave one side empty to size by the other."}
                      {fit === "cover" && "Fills the exact width × height and crops the overflow from the centre. Needs both values."}
                      {fit === "stretch" && "Forces the exact width × height and may distort the image. Needs both values."}
                    </p>
                  </div>
                </>
              ) : (
                <div className="rs-field">
                  <span>Scale <b>{percent}%</b></span>
                  <input type="range" min={5} max={300} value={Math.min(300, Math.max(5, percent))} onChange={(event) => setPercent(Number(event.target.value))} />
                  <div className="rs-chips">
                    {PERCENT_CHIPS.map((value) => (
                      <button key={value} type="button" className={`rs-chip${percent === value ? " is-active" : ""}`} onClick={() => setPercent(value)}>{value}%</button>
                    ))}
                  </div>
                  <p className="rs-hint">Each image is scaled by this percentage from its own size, ideal for mixed batches.</p>
                </div>
              )}

              {(mode === "percent" || fit === "inside") && (
                <label className="rs-check"><input type="checkbox" checked={noUpscale} onChange={(event) => setNoUpscale(event.target.checked)} /> Never enlarge (smaller images stay as they are)</label>
              )}

              <hr className="rs-sep" />

              <div className="rs-field">
                <span>Output format</span>
                <div className="rs-seg rs-seg-sm" role="group" aria-label="Output format">
                  {([
                    ["original", "Same"],
                    ["image/webp", "WebP"],
                    ["image/jpeg", "JPEG"],
                    ["image/png", "PNG"],
                  ] as Array<[OutFormat, string]>).map(([value, label]) => (
                    <button key={value} type="button" aria-pressed={format === value} className={format === value ? "is-active" : ""} onClick={() => setFormat(value)}>{label}</button>
                  ))}
                </div>
                <p className="rs-hint">
                  {format === "original" && "Keeps JPEG, PNG and WebP as they are; other formats (GIF, AVIF, BMP…) become PNG."}
                  {format === "image/webp" && "Smallest files with transparency support. Best for the web."}
                  {format === "image/jpeg" && "Most compatible. Transparent areas are filled with the background colour."}
                  {format === "image/png" && "Lossless with transparency. Files can be larger."}
                </p>
              </div>

              {format !== "image/png" && (
                <label className="rs-field"><span>Quality <b>{quality}%</b></span>
                  <input type="range" min={20} max={100} value={quality} onChange={(event) => setQuality(Number(event.target.value))} />
                </label>
              )}

              {showBackground && (
                <label className="rs-field rs-inline"><span>JPEG background</span>
                  <input type="color" value={background} onChange={(event) => setBackground(event.target.value)} aria-label="JPEG background colour" />
                  <code>{background.toUpperCase()}</code>
                </label>
              )}
            </fieldset>

            <div className={`rs-summary${settingsError ? " is-invalid" : ""}`}>
              {settingsError ? (
                <span>{settingsError}</span>
              ) : referencePlan && reference ? (
                <span>First image: <b>{reference.width} × {reference.height}</b> → <b>{referencePlan.ow} × {referencePlan.oh}px</b>{readyItems.length > 1 ? ` · ${readyItems.length} images queued` : ""}</span>
              ) : (
                <span>Add an image to see the output size.</span>
              )}
            </div>

            <div className="rs-actions">
              <button type="button" className="rs-btn" onClick={() => void resize()} disabled={busy || !readyItems.length || !!settingsError}>
                {busy ? `Resizing ${progress.done}/${progress.total}…` : `Resize ${readyItems.length || ""} image${readyItems.length === 1 ? "" : "s"}`}
              </button>
              {busy && <button type="button" className="rs-btn rs-btn-ghost" onClick={cancel}>Cancel</button>}
            </div>
            {busy && <div className="rs-progress" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${progressPct}%` }} /></div>}
            <p className="rs-hint">Output is re-encoded in your browser, so EXIF/location metadata is removed automatically.</p>
          </section>
        </div>

        {(error || message) && <p className={`rs-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}

        {/* Results */}
        {results.length > 0 && (
          <section className="rs-results">
            <div className="rs-results-head">
              <div>
                <h3>Results</h3>
                {okResults.length > 0 && (
                  <p className="rs-hint">
                    {formatBytes(totalBefore)} → <b>{formatBytes(totalAfter)}</b>
                    {totalSavedPct > 0 ? <span className="rs-pill rs-pill-good">−{totalSavedPct}% smaller</span> : totalSavedPct < 0 ? <span className="rs-pill rs-pill-warn">+{Math.abs(totalSavedPct)}% larger</span> : null}
                  </p>
                )}
              </div>
              {okResults.length > 0 && (
                <button type="button" className="rs-btn" onClick={() => void downloadAll()} disabled={zipping}>
                  {zipping ? "Building ZIP…" : okResults.length === 1 ? "Download image" : `Download all (${okResults.length}) as ZIP`}
                </button>
              )}
            </div>

            <div className="rs-result-grid">
              {results.map((item) => {
                const saved = item.originalSize ? Math.round((1 - item.size / item.originalSize) * 100) : 0;
                return (
                  <article className="rs-card rs-result" key={item.id}>
                    {item.error ? (
                      <p className="rs-message is-error" role="alert">{item.originalName}: {item.error}</p>
                    ) : (
                      <>
                        <div className="rs-preview"><img src={item.url} alt={`Resized ${item.originalName}`} /></div>
                        <strong className="rs-result-name" title={item.name}>{item.name}</strong>
                        <div className="rs-stats">
                          <span>{item.originalWidth} × {item.originalHeight} → <b>{item.width} × {item.height}px</b></span>
                          <span>{formatBytes(item.originalSize)} → <b>{formatBytes(item.size)}</b>
                            {saved > 0 ? <span className="rs-pill rs-pill-good">−{saved}%</span> : saved < 0 ? <span className="rs-pill rs-pill-warn">+{Math.abs(saved)}%</span> : null}
                          </span>
                        </div>
                        <div className="rs-result-actions">
                          <button type="button" className="rs-btn rs-btn-sm" onClick={() => saveUrl(item.url, item.name)}>Download</button>
                          <a className="rs-btn rs-btn-sm rs-btn-ghost" href={item.url} target="_blank" rel="noreferrer">Open</a>
                        </div>
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        )}

        <style jsx>{`
          .rs-root{--brand:#ff5a1f;--brand-2:#ff8a4c;--ink:#172033;--muted:#687489;--line:#e5e9f0;--soft:#f6f8fb;display:grid;gap:18px;color:var(--ink)}
          .rs-hero{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-end;justify-content:space-between;padding:22px 24px;border:1px solid #ffe1d2;border-radius:20px;background:radial-gradient(circle at 0 0,#fff0e8,transparent 55%),linear-gradient(135deg,#fff7f2,#fff)}
          .rs-eyebrow{display:block;margin-bottom:6px;color:#c44b20;font-size:11px;font-weight:700;letter-spacing:.12em}
          .rs-hero h2{margin:0 0 6px;font-size:22px;line-height:1.25}
          .rs-hero p{margin:0;max-width:640px;color:var(--muted);font-size:13px;line-height:1.55}
          .rs-badges{display:flex;flex-wrap:wrap;gap:8px}
          .rs-badge{padding:6px 11px;border:1px solid var(--line);border-radius:999px;background:#fff;color:#44506a;font-size:11px;font-weight:600}
          .rs-badge-green{border-color:#bfe8cf;background:#effaf3;color:#157a43}
          .rs-grid{display:grid;gap:18px;grid-template-columns:minmax(0,1fr)}
          @media(min-width:960px){.rs-grid{grid-template-columns:minmax(0,5fr) minmax(0,6fr);align-items:start}}
          .rs-card{padding:18px;border:1px solid var(--line);border-radius:18px;background:#fff;box-shadow:0 1px 2px rgba(23,32,51,.04),0 8px 24px rgba(23,32,51,.04)}
          .rs-card-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
          .rs-card h3,.rs-results h3{margin:0;font-size:15px}
          .rs-count{padding:3px 9px;border-radius:999px;background:var(--soft);color:var(--muted);font-size:11px;font-weight:700}
          .rs-drop{position:relative;display:grid;gap:6px;min-height:128px;align-content:center;justify-items:start;padding:18px;border:1.5px dashed #d6deea;border-radius:16px;background:linear-gradient(135deg,#fff7f2,#fff);cursor:pointer;transition:border-color .18s,box-shadow .18s,transform .18s}
          .rs-drop:hover,.rs-drop:focus-within,.rs-drop.is-drag{border-color:var(--brand);box-shadow:0 0 0 4px rgba(255,90,31,.1)}
          .rs-drop.is-drag{transform:scale(1.01)}
          .rs-drop.is-disabled{opacity:.6;cursor:not-allowed}
          .rs-drop strong{font-size:13px}
          .rs-drop small{color:var(--muted);font-size:11px;line-height:1.5}
          .rs-drop-icon{display:grid;width:34px;height:34px;place-items:center;border-radius:11px;color:#c44b20;background:#fff0e8;font-size:22px}
          .rs-drop input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
          .rs-queue{display:grid;gap:8px;margin:14px 0 0;padding:0;list-style:none}
          .rs-queue-item{display:flex;align-items:center;gap:12px;padding:8px;border:1px solid var(--line);border-radius:13px;background:#fff}
          .rs-queue-item.has-error{border-color:#f5c2c0;background:#fff6f6}
          .rs-thumb{display:grid;flex:0 0 48px;height:48px;width:48px;place-items:center;overflow:hidden;border-radius:10px;background:var(--soft);color:#c0392b;font-weight:800}
          .rs-thumb img{width:100%;height:100%;object-fit:cover}
          .rs-queue-info{display:grid;min-width:0;flex:1;gap:2px;font-size:11px;color:var(--muted)}
          .rs-queue-info strong{overflow:hidden;color:var(--ink);font-size:13px;text-overflow:ellipsis;white-space:nowrap}
          .rs-queue-info em{color:#c44b20;font-style:normal;font-weight:600}
          .rs-error-text{color:#b42318}
          .rs-icon-btn{width:28px;height:28px;border:0;border-radius:9px;background:var(--soft);color:var(--muted);font-size:18px;line-height:1;cursor:pointer}
          .rs-icon-btn:hover:not(:disabled){background:#ffe9e0;color:#c44b20}
          .rs-icon-btn:disabled{opacity:.5;cursor:not-allowed}
          .rs-fieldset{display:grid;gap:14px;min-width:0;margin:0;padding:0;border:0}
          .rs-fieldset:disabled{opacity:.7}
          .rs-seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:4px;padding:4px;border-radius:12px;background:var(--soft)}
          .rs-seg button{padding:9px 10px;border:0;border-radius:9px;background:transparent;color:#44506a;font-size:12px;font-weight:600;cursor:pointer;transition:background .15s,color .15s,box-shadow .15s}
          .rs-seg-sm button{padding:7px 8px;font-size:11.5px}
          .rs-seg button.is-active{background:#fff;color:#c44b20;box-shadow:0 1px 3px rgba(23,32,51,.12)}
          .rs-chips{display:flex;flex-wrap:wrap;gap:6px}
          .rs-chip{display:grid;gap:1px;padding:6px 10px;border:1px solid var(--line);border-radius:10px;background:#fff;color:#2a3550;font-size:11.5px;font-weight:600;text-align:left;cursor:pointer;transition:border-color .15s,background .15s}
          .rs-chip small{color:var(--muted);font-size:9.5px;font-weight:500}
          .rs-chip:hover:not(:disabled){border-color:#ffb08f}
          .rs-chip.is-active{border-color:var(--brand);background:#fff3ec;color:#c44b20}
          .rs-chip:disabled{opacity:.5;cursor:not-allowed}
          .rs-two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
          .rs-field{display:grid;gap:6px;font-size:12px;font-weight:600;color:#2a3550}
          .rs-field b{color:#c44b20}
          .rs-inline{display:flex;align-items:center;gap:10px}
          .rs-inline code{color:var(--muted);font-size:11px}
          .rs-inline input[type="color"]{width:36px;height:28px;padding:0;border:1px solid var(--line);border-radius:8px;background:#fff;cursor:pointer}
          .rs-input{width:100%;padding:10px 12px;border:1px solid #d6deea;border-radius:11px;background:#fff;color:var(--ink);font-size:14px;outline:none;transition:border-color .15s,box-shadow .15s}
          .rs-input:focus{border-color:var(--brand);box-shadow:0 0 0 3px rgba(255,90,31,.12)}
          .rs-check{display:flex;align-items:center;gap:8px;color:#2a3550;font-size:12.5px;cursor:pointer}
          .rs-hint{margin:0;color:var(--muted);font-size:11.5px;font-weight:400;line-height:1.5}
          .rs-sep{width:100%;margin:2px 0;border:0;border-top:1px solid var(--line)}
          input[type="range"]{width:100%;accent-color:var(--brand)}
          input[type="checkbox"]{accent-color:var(--brand)}
          .rs-summary{margin-top:14px;padding:10px 12px;border:1px solid #ffe1d2;border-radius:12px;background:#fff7f2;color:#7a3b1f;font-size:12.5px}
          .rs-summary.is-invalid{border-color:#f5c2c0;background:#fff6f6;color:#b42318}
          .rs-actions{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0 10px}
          .rs-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:11px 18px;border:0;border-radius:12px;background:linear-gradient(135deg,var(--brand),var(--brand-2));color:#fff;font-size:13px;font-weight:700;text-decoration:none;cursor:pointer;box-shadow:0 6px 16px rgba(255,90,31,.28);transition:transform .15s,box-shadow .15s,opacity .15s}
          .rs-btn:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 8px 20px rgba(255,90,31,.34)}
          .rs-btn:disabled{opacity:.55;cursor:not-allowed;box-shadow:none}
          .rs-btn-ghost{border:1px solid var(--line);background:#fff;color:#2a3550;box-shadow:none}
          .rs-btn-ghost:hover:not(:disabled){box-shadow:0 2px 8px rgba(23,32,51,.08)}
          .rs-btn-sm{padding:8px 14px;font-size:12px;box-shadow:none}
          .rs-progress{height:6px;margin-bottom:10px;overflow:hidden;border-radius:999px;background:var(--soft)}
          .rs-progress span{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,var(--brand),var(--brand-2));transition:width .2s}
          .rs-message{margin:0;padding:11px 14px;border:1px solid #bfe8cf;border-radius:12px;background:#effaf3;color:#157a43;font-size:13px}
          .rs-message.is-error{border-color:#f5c2c0;background:#fff6f6;color:#b42318}
          .rs-results{display:grid;gap:14px}
          .rs-results-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
          .rs-result-grid{display:grid;gap:14px;grid-template-columns:repeat(auto-fill,minmax(250px,1fr))}
          .rs-result{display:grid;gap:10px;align-content:start}
          .rs-preview{display:grid;place-items:center;padding:8px;border:1px solid var(--line);border-radius:13px;background:conic-gradient(#f1f3f7 25%,#fff 0 50%,#f1f3f7 0 75%,#fff 0) 0 0/16px 16px}
          .rs-preview img{display:block;width:100%;max-height:260px;border-radius:8px;object-fit:contain}
          .rs-result-name{overflow:hidden;font-size:13px;text-overflow:ellipsis;white-space:nowrap}
          .rs-stats{display:grid;gap:3px;color:var(--muted);font-size:11.5px}
          .rs-stats b{color:var(--ink)}
          .rs-result-actions{display:flex;gap:8px}
          .rs-pill{display:inline-block;margin-left:8px;padding:2px 8px;border-radius:999px;font-size:10.5px;font-weight:700}
          .rs-pill-good{background:#e6f6ec;color:#157a43}
          .rs-pill-warn{background:#fff1dc;color:#a45a00}
          @media(max-width:520px){.rs-two{grid-template-columns:1fr}.rs-hero{padding:18px}}
        `}</style>
      </div>
    </ToolShell>
  );
}