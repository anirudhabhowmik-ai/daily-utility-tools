"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent } from "react";
import ToolShell from "../ToolShell";

/* ───────────────────────── Types & constants ───────────────────────── */

type OutFormat = "original" | "image/webp" | "image/jpeg" | "image/png";
type ExportType = "image/webp" | "image/jpeg" | "image/png";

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
  originalUrl: string;
  blob: Blob | null;
  width: number;
  height: number;
  size: number;
  quality: number | null;
  kept: boolean;
  targetMissed: boolean;
  originalName: string;
  originalSize: number;
  originalWidth: number;
  originalHeight: number;
  error?: string;
};

type Profile = {
  id: string;
  label: string;
  note: string;
  format: OutFormat;
  quality: number;
  maxEdge: string;
  target: string;
  shrink: boolean;
};

const MAX_FILES = 10;
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 120_000_000;
const MAX_OUTPUT_PIXELS = 60_000_000;
const MAX_SIDE = 12000;
const MIN_QUALITY = 10;

const PROFILES: Profile[] = [
  { id: "web", label: "Web optimized", note: "WebP · 1920 px · 80%", format: "image/webp", quality: 80, maxEdge: "1920", target: "", shrink: false },
  { id: "social", label: "Social media", note: "JPEG · 1600 px · 85%", format: "image/jpeg", quality: 85, maxEdge: "1600", target: "", shrink: false },
  { id: "email", label: "Email friendly", note: "JPEG · 1280 px · ≤ 250 KB", format: "image/jpeg", quality: 82, maxEdge: "1280", target: "250", shrink: true },
  { id: "quality", label: "Max quality", note: "Same format · 95%", format: "original", quality: 95, maxEdge: "", target: "", shrink: false },
  { id: "tiny", label: "Tiny previews", note: "WebP · 640 px · 70%", format: "image/webp", quality: 70, maxEdge: "640", target: "", shrink: false },
];

const EDGE_CHIPS: Array<[string, string]> = [
  ["", "Original"],
  ["3840", "3840"],
  ["2560", "2560"],
  ["1920", "1920"],
  ["1280", "1280"],
  ["800", "800"],
];

/* ───────────────────────── Helpers ───────────────────────── */

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function resolveType(file: File, format: OutFormat): ExportType {
  if (format !== "original") return format;
  if (file.type === "image/jpeg" || file.type === "image/webp" || file.type === "image/png") return file.type;
  return "image/png";
}

function extensionFor(type: ExportType): string {
  return type === "image/jpeg" ? "jpg" : type === "image/webp" ? "webp" : "png";
}

function validateSettings(maxEdge: string, targetKB: string): string {
  if (maxEdge.trim() !== "") {
    const edge = Number(maxEdge);
    if (!Number.isInteger(edge) || edge < 1 || edge > MAX_SIDE) return `Maximum dimension must be a whole number from 1 to ${MAX_SIDE.toLocaleString()} px, or empty to keep the original size.`;
  }
  if (targetKB.trim() !== "") {
    const target = Number(targetKB);
    if (!Number.isFinite(target) || target < 1 || target > 100000) return "Target file size must be between 1 and 100,000 KB, or empty.";
  }
  return "";
}

function fitEdge(srcW: number, srcH: number, maxEdge: string): { w: number; h: number } {
  const edge = maxEdge.trim() === "" ? 0 : Number(maxEdge);
  const scale = edge ? Math.min(1, edge / Math.max(srcW, srcH)) : 1;
  return { w: Math.max(1, Math.round(srcW * scale)), h: Math.max(1, Math.round(srcH * scale)) };
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

/** Draws the bitmap at w×h using step-down halving for sharper large reductions. */
function drawScaled(bitmap: ImageBitmap, w: number, h: number, type: ExportType, background: string): HTMLCanvasElement {
  let source: CanvasImageSource = bitmap;
  let sw = bitmap.width;
  let sh = bitmap.height;
  let temp: HTMLCanvasElement | null = null;

  while (sw >= w * 2 && sh >= h * 2) {
    const nw = Math.max(w, Math.round(sw / 2));
    const nh = Math.max(h, Math.round(sh / 2));
    const next = makeCanvas(nw, nh);
    const ctx = next.getContext("2d");
    if (!ctx) throw new Error("Your browser could not create an image canvas.");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(source, 0, 0, sw, sh, 0, 0, nw, nh);
    if (temp) releaseCanvas(temp);
    temp = next;
    source = next;
    sw = nw;
    sh = nh;
  }

  const out = makeCanvas(w, h);
  const context = out.getContext("2d");
  if (!context) throw new Error("Your browser could not create an image canvas.");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  if (type === "image/jpeg") {
    context.fillStyle = background;
    context.fillRect(0, 0, w, h);
  }
  context.drawImage(source, 0, 0, sw, sh, 0, 0, w, h);
  if (temp) releaseCanvas(temp);
  return out;
}

async function encodeCanvas(canvas: HTMLCanvasElement, type: ExportType, quality: number): Promise<Blob> {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error("Image export failed."))), type, quality / 100),
  );
  if (blob.type !== type) throw new Error(`This browser can't export ${type.split("/")[1].toUpperCase()}. Try PNG or JPEG.`);
  return blob;
}

type Encoded = { blob: Blob; w: number; h: number; quality: number | null; reached: boolean };

/**
 * Encodes at the requested quality. With a target size, finds the HIGHEST quality that fits (binary search);
 * if even the minimum quality is too large and shrinking is allowed, reduces dimensions step by step.
 */
async function encodeToTarget(
  bitmap: ImageBitmap,
  w0: number,
  h0: number,
  type: ExportType,
  quality: number,
  target: number,
  allowShrink: boolean,
  background: string,
): Promise<Encoded> {
  const lossy = type !== "image/png";
  let w = w0;
  let h = h0;
  let canvas = drawScaled(bitmap, w, h, type, background);
  try {
    let blob = await encodeCanvas(canvas, type, quality);
    let usedQuality: number | null = lossy ? quality : null;
    if (!target) return { blob, w, h, quality: usedQuality, reached: true };

    for (let round = 0; round < 9; round++) {
      if (blob.size <= target) return { blob, w, h, quality: usedQuality, reached: true };

      if (lossy) {
        const floor = await encodeCanvas(canvas, type, MIN_QUALITY);
        if (floor.size <= target) {
          let lo = MIN_QUALITY;
          let hi = quality - 1;
          let best = floor;
          while (lo < hi) {
            const mid = Math.ceil((lo + hi) / 2);
            const candidate = await encodeCanvas(canvas, type, mid);
            if (candidate.size <= target) { best = candidate; lo = mid; } else { hi = mid - 1; }
          }
          return { blob: best, w, h, quality: lo, reached: true };
        }
        blob = floor;
        usedQuality = MIN_QUALITY;
      }

      if (!allowShrink) break;
      const factor = Math.min(0.9, Math.max(0.5, Math.sqrt(target / blob.size) * 0.95));
      const nw = Math.max(1, Math.round(w * factor));
      const nh = Math.max(1, Math.round(h * factor));
      if (Math.min(nw, nh) < 16) break;
      releaseCanvas(canvas);
      w = nw;
      h = nh;
      canvas = drawScaled(bitmap, w, h, type, background);
      blob = await encodeCanvas(canvas, type, quality);
      usedQuality = lossy ? quality : null;
    }
    return { blob, w, h, quality: usedQuality, reached: blob.size <= target };
  } finally {
    releaseCanvas(canvas);
  }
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

export default function ImageCompressor() {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [results, setResults] = useState<ResultItem[]>([]);
  const [compare, setCompare] = useState<Record<string, number>>({});

  const [profileId, setProfileId] = useState("web");
  const [format, setFormat] = useState<OutFormat>("image/webp");
  const [quality, setQuality] = useState(80);
  const [maxEdge, setMaxEdge] = useState("1920");
  const [targetKB, setTargetKB] = useState("");
  const [allowShrink, setAllowShrink] = useState(false);
  const [keepSmaller, setKeepSmaller] = useState(true);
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

  const settingsError = useMemo(() => validateSettings(maxEdge, targetKB), [maxEdge, targetKB]);
  const readyItems = items.filter((item) => !item.error);
  const hasTarget = targetKB.trim() !== "" && !settingsError;
  const showBackground = format === "image/jpeg" || format === "original";

  /* Any settings change invalidates previous results */
  useEffect(() => {
    setResults([]);
    setMessage("");
  }, [format, quality, maxEdge, targetKB, allowShrink, keepSmaller, background]);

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
    setItems(items.filter((item) => item.id !== id));
    setResults([]);
    setError("");
  }

  function applyProfile(profile: Profile) {
    setProfileId(profile.id);
    setFormat(profile.format);
    setQuality(profile.quality);
    setMaxEdge(profile.maxEdge);
    setTargetKB(profile.target);
    setAllowShrink(profile.shrink);
  }

  function reset() {
    cancelRef.current = true;
    items.forEach((item) => { if (item.url) URL.revokeObjectURL(item.url); });
    setItems([]); setResults([]); setCompare({});
    applyProfile(PROFILES[0]);
    setKeepSmaller(true); setBackground("#ffffff");
    setError(""); setMessage(""); setBusy(false); setZipping(false); setProgress({ done: 0, total: 0 });
  }

  async function compress() {
    setError(""); setMessage("");
    if (!readyItems.length) { setError("Add at least one valid image first."); return; }
    if (settingsError) { setError(settingsError); return; }

    cancelRef.current = false;
    setBusy(true);
    setResults([]);
    setCompare({});
    setProgress({ done: 0, total: readyItems.length });

    const targetBytes = targetKB.trim() ? Math.round(Number(targetKB) * 1024) : 0;
    const output: ResultItem[] = [];
    const usedNames = new Set<string>();
    let done = 0;

    try {
      for (const item of readyItems) {
        if (cancelRef.current) break;
        let bitmap: ImageBitmap | null = null;
        const base = {
          id: item.id,
          originalUrl: item.url,
          originalName: item.file.name,
          originalSize: item.file.size,
          originalWidth: item.width,
          originalHeight: item.height,
        };
        try {
          bitmap = await createImageBitmap(item.file);
          const dims = fitEdge(bitmap.width, bitmap.height, maxEdge);
          if (dims.w * dims.h > MAX_OUTPUT_PIXELS) throw new Error("Output dimensions exceed the safe browser limit (60 MP).");
          const type = resolveType(item.file, format);
          const encoded = await encodeToTarget(bitmap, dims.w, dims.h, type, quality, targetBytes, allowShrink, background);

          const keepOriginal =
            keepSmaller &&
            type === item.file.type &&
            encoded.w === bitmap.width &&
            encoded.h === bitmap.height &&
            encoded.blob.size >= item.file.size;

          const blob: Blob = keepOriginal ? item.file : encoded.blob;
          const stem = item.file.name.replace(/\.[^.]+$/, "") || "image";
          let name = keepOriginal ? item.file.name : `${stem}-compressed.${extensionFor(type)}`;
          for (let n = 2; usedNames.has(name.toLowerCase()); n++) {
            name = keepOriginal ? `${n}-${item.file.name}` : `${stem}-compressed-${n}.${extensionFor(type)}`;
          }
          usedNames.add(name.toLowerCase());

          output.push({
            ...base,
            name,
            url: URL.createObjectURL(blob),
            blob,
            width: keepOriginal ? bitmap.width : encoded.w,
            height: keepOriginal ? bitmap.height : encoded.h,
            size: blob.size,
            quality: keepOriginal ? null : encoded.quality,
            kept: keepOriginal,
            targetMissed: targetBytes > 0 && !keepOriginal && !encoded.reached,
          });
        } catch (caught) {
          output.push({
            ...base,
            name: item.file.name, url: "", blob: null, width: 0, height: 0, size: 0, quality: null, kept: false, targetMissed: false,
            error: caught instanceof Error ? caught.message : "Compression failed.",
          });
        } finally {
          bitmap?.close();
        }
        done++;
        setProgress({ done, total: readyItems.length });
        await new Promise((resolve) => setTimeout(resolve, 0));
      }

      setResults(output);
      const ok = output.filter((item) => !item.error);
      const before = ok.reduce((sum, item) => sum + item.originalSize, 0);
      const after = ok.reduce((sum, item) => sum + item.size, 0);
      const pct = before ? ((before - after) / before) * 100 : 0;
      setMessage(
        cancelRef.current
          ? `Stopped. ${ok.length} of ${readyItems.length} images were compressed before cancelling.`
          : `${ok.length} of ${readyItems.length} images compressed · ${before ? `${Math.abs(pct).toFixed(1)}% ${pct >= 0 ? "smaller overall" : "larger overall"}` : "no successful outputs"}.`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The image queue could not be compressed.");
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
      saveUrl(url, "compressed-images-toolsab.zip");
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
  const totalSaved = totalBefore - totalAfter;
  const totalSavedPct = totalBefore ? Math.round((totalSaved / totalBefore) * 100) : 0;
  const progressPct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <ToolShell title="Image Compressor" wide onReset={reset}>
      <div className="rs-root">
        {/* Hero */}
        <header className="rs-hero">
          <div>
            <span className="rs-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span>
            <h2>Shrink images without the guesswork</h2>
            <p>Smart quality search to hit a target file size, one-click profiles, before/after comparison and ZIP export. Everything runs in your browser.</p>
          </div>
          <div className="rs-badges">
            <span className="rs-badge rs-badge-green">● Files stay in your browser</span>
            <span className="rs-badge">Up to {MAX_FILES} images</span>
            <span className="rs-badge">Target-size mode</span>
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
                  const dims = item.error || settingsError ? null : fitEdge(item.width, item.height, maxEdge);
                  const resized = dims && (dims.w !== item.width || dims.h !== item.height);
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
                            {resized && dims && <em> → {dims.w} × {dims.h}px</em>}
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
            <div className="rs-card-head"><h3>2 · Compression profile</h3></div>
            <fieldset className="rs-fieldset" disabled={busy}>
              <div className="rs-chips" role="group" aria-label="Profiles">
                {PROFILES.map((profile) => (
                  <button key={profile.id} type="button" className={`rs-chip${profileId === profile.id ? " is-active" : ""}`} onClick={() => applyProfile(profile)}>
                    {profile.label}<small>{profile.note}</small>
                  </button>
                ))}
              </div>

              <div className="rs-field">
                <span>Output format</span>
                <div className="rs-seg rs-seg-sm" role="group" aria-label="Output format">
                  {([
                    ["original", "Same"],
                    ["image/webp", "WebP"],
                    ["image/jpeg", "JPEG"],
                    ["image/png", "PNG"],
                  ] as Array<[OutFormat, string]>).map(([value, label]) => (
                    <button key={value} type="button" aria-pressed={format === value} className={format === value ? "is-active" : ""} onClick={() => { setFormat(value); setProfileId("custom"); }}>{label}</button>
                  ))}
                </div>
                <p className="rs-hint">
                  {format === "original" && "Keeps JPEG, PNG and WebP as they are; other formats (GIF, AVIF, BMP…) become PNG."}
                  {format === "image/webp" && "Smallest files with transparency support. Best for the web."}
                  {format === "image/jpeg" && "Most compatible. Transparent areas are filled with the background colour."}
                  {format === "image/png" && "Lossless: quality has no effect. Only resizing (or target-size shrinking) reduces PNG size."}
                </p>
              </div>

              {format !== "image/png" && (
                <label className="rs-field"><span>Quality ceiling <b>{quality}%</b></span>
                  <input type="range" min={20} max={100} value={quality} onChange={(event) => { setQuality(Number(event.target.value)); setProfileId("custom"); }} />
                </label>
              )}

              <div className="rs-field">
                <span>Maximum longest edge (px)</span>
                <input className="rs-input" type="number" inputMode="numeric" min={1} max={MAX_SIDE} placeholder="Original size" value={maxEdge} onChange={(event) => { setMaxEdge(event.target.value); setProfileId("custom"); }} />
                <div className="rs-chips">
                  {EDGE_CHIPS.map(([value, label]) => (
                    <button key={label} type="button" className={`rs-chip rs-chip-sm${maxEdge === value ? " is-active" : ""}`} onClick={() => { setMaxEdge(value); setProfileId("custom"); }}>{label}</button>
                  ))}
                </div>
                <p className="rs-hint">Images are only ever scaled down, never enlarged.</p>
              </div>

              <div className="rs-field">
                <span>Target file size per image (KB, optional)</span>
                <input className="rs-input" type="number" inputMode="decimal" min={1} max={100000} placeholder="Leave empty to use quality only" value={targetKB} onChange={(event) => { setTargetKB(event.target.value); setProfileId("custom"); }} />
                <p className="rs-hint">Finds the highest quality that still fits under the target. PNG can only reach it by shrinking dimensions.</p>
              </div>

              {hasTarget && (
                <label className="rs-check"><input type="checkbox" checked={allowShrink} onChange={(event) => { setAllowShrink(event.target.checked); setProfileId("custom"); }} /> Reduce dimensions if the target can&apos;t be reached by quality alone</label>
              )}

              <label className="rs-check"><input type="checkbox" checked={keepSmaller} onChange={(event) => setKeepSmaller(event.target.checked)} /> Keep the original file when compressing would make it larger (same format only)</label>

              {showBackground && (
                <label className="rs-field rs-inline"><span>JPEG background</span>
                  <input type="color" value={background} onChange={(event) => setBackground(event.target.value)} aria-label="JPEG background colour" />
                  <code>{background.toUpperCase()}</code>
                </label>
              )}
            </fieldset>

            {settingsError && <div className="rs-summary is-invalid"><span>{settingsError}</span></div>}

            <div className="rs-actions">
              <button type="button" className="rs-btn" onClick={() => void compress()} disabled={busy || !readyItems.length || !!settingsError}>
                {busy ? `Compressing ${progress.done}/${progress.total}…` : `Compress ${readyItems.length || ""} image${readyItems.length === 1 ? "" : "s"}`}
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
              <h3>Results</h3>
              {okResults.length > 0 && (
                <button type="button" className="rs-btn" onClick={() => void downloadAll()} disabled={zipping}>
                  {zipping ? "Building ZIP…" : okResults.length === 1 ? "Download image" : `Download all (${okResults.length}) as ZIP`}
                </button>
              )}
            </div>

            {okResults.length > 0 && (
              <div className="rs-tiles">
                <div className="rs-tile"><small>Original</small><strong>{formatBytes(totalBefore)}</strong></div>
                <div className="rs-tile"><small>Compressed</small><strong>{formatBytes(totalAfter)}</strong></div>
                <div className={`rs-tile ${totalSaved >= 0 ? "is-good" : "is-warn"}`}>
                  <small>{totalSaved >= 0 ? "Saved" : "Increase"}</small>
                  <strong>{formatBytes(Math.abs(totalSaved))} · {Math.abs(totalSavedPct)}%</strong>
                </div>
              </div>
            )}

            <div className="rs-result-grid">
              {results.map((item) => {
                const saved = item.originalSize ? Math.round((1 - item.size / item.originalSize) * 100) : 0;
                const position = compare[item.id] ?? 50;
                const ratio = item.originalSize ? Math.min(100, Math.round((item.size / item.originalSize) * 100)) : 100;
                return (
                  <article className="rs-card rs-result" key={item.id}>
                    {item.error ? (
                      <p className="rs-message is-error" role="alert">{item.originalName}: {item.error}</p>
                    ) : (
                      <>
                        <div className="rs-compare">
                          <img className="rs-compare-img" src={item.originalUrl} alt={`Original ${item.originalName}`} />
                          <img className="rs-compare-img" src={item.url} alt={`Compressed ${item.originalName}`} style={{ clipPath: `inset(0 0 0 ${position}%)` }} />
                          <span className="rs-compare-line" style={{ left: `${position}%` }} />
                          <span className="rs-compare-tag rs-compare-left">Original</span>
                          <span className="rs-compare-tag rs-compare-right">Compressed</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={position}
                          aria-label={`Compare original and compressed ${item.originalName}`}
                          onChange={(event) => setCompare((prev) => ({ ...prev, [item.id]: Number(event.target.value) }))}
                        />
                        <strong className="rs-result-name" title={item.name}>{item.name}</strong>
                        <div className="rs-sizebar" aria-hidden="true"><span style={{ width: `${ratio}%` }} /></div>
                        <div className="rs-stats">
                          <span>{formatBytes(item.originalSize)} → <b>{formatBytes(item.size)}</b>
                            {item.kept ? <span className="rs-pill">Original kept</span> : saved > 0 ? <span className="rs-pill rs-pill-good">−{saved}%</span> : saved < 0 ? <span className="rs-pill rs-pill-warn">+{Math.abs(saved)}%</span> : null}
                          </span>
                          <span>{item.originalWidth} × {item.originalHeight} → <b>{item.width} × {item.height}px</b>{item.quality !== null && <> · Q <b>{item.quality}%</b></>}</span>
                          {item.targetMissed && <span className="rs-error-text">Target size not reached{allowShrink ? " even after shrinking" : " — enable dimension reduction or lower the quality"}.</span>}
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
          .rs-error-text{color:#b42318;font-size:11.5px}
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
          .rs-chip-sm{padding:5px 10px}
          .rs-chip:hover:not(:disabled){border-color:#ffb08f}
          .rs-chip.is-active{border-color:var(--brand);background:#fff3ec;color:#c44b20}
          .rs-chip:disabled{opacity:.5;cursor:not-allowed}
          .rs-field{display:grid;gap:6px;font-size:12px;font-weight:600;color:#2a3550}
          .rs-field b{color:#c44b20}
          .rs-inline{display:flex;align-items:center;gap:10px}
          .rs-inline code{color:var(--muted);font-size:11px}
          .rs-inline input[type="color"]{width:36px;height:28px;padding:0;border:1px solid var(--line);border-radius:8px;background:#fff;cursor:pointer}
          .rs-input{width:100%;padding:10px 12px;border:1px solid #d6deea;border-radius:11px;background:#fff;color:var(--ink);font-size:14px;outline:none;transition:border-color .15s,box-shadow .15s}
          .rs-input:focus{border-color:var(--brand);box-shadow:0 0 0 3px rgba(255,90,31,.12)}
          .rs-check{display:flex;align-items:flex-start;gap:8px;color:#2a3550;font-size:12.5px;line-height:1.45;cursor:pointer}
          .rs-check input{margin-top:2px}
          .rs-hint{margin:0;color:var(--muted);font-size:11.5px;font-weight:400;line-height:1.5}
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
          .rs-tiles{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(160px,1fr))}
          .rs-tile{display:grid;gap:4px;padding:14px 16px;border:1px solid var(--line);border-radius:16px;background:#fff}
          .rs-tile small{color:var(--muted);font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
          .rs-tile strong{font-size:18px}
          .rs-tile.is-good{border-color:#bfe8cf;background:#effaf3;color:#157a43}
          .rs-tile.is-warn{border-color:#f6d9a8;background:#fff8ec;color:#a45a00}
          .rs-result-grid{display:grid;gap:14px;grid-template-columns:repeat(auto-fill,minmax(270px,1fr))}
          .rs-result{display:grid;gap:10px;align-content:start}
          .rs-compare{position:relative;height:240px;overflow:hidden;border:1px solid var(--line);border-radius:13px;background:conic-gradient(#f1f3f7 25%,#fff 0 50%,#f1f3f7 0 75%,#fff 0) 0 0/16px 16px}
          .rs-compare-img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}
          .rs-compare-line{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:#fff;box-shadow:0 0 0 1px rgba(23,32,51,.25)}
          .rs-compare-tag{position:absolute;bottom:8px;padding:3px 8px;border-radius:999px;background:rgba(23,32,51,.72);color:#fff;font-size:10px;font-weight:700}
          .rs-compare-left{left:8px}
          .rs-compare-right{right:8px}
          .rs-result-name{overflow:hidden;font-size:13px;text-overflow:ellipsis;white-space:nowrap}
          .rs-sizebar{height:5px;overflow:hidden;border-radius:999px;background:var(--soft)}
          .rs-sizebar span{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,var(--brand),var(--brand-2))}
          .rs-stats{display:grid;gap:3px;color:var(--muted);font-size:11.5px}
          .rs-stats b{color:var(--ink)}
          .rs-result-actions{display:flex;gap:8px}
          .rs-pill{display:inline-block;margin-left:8px;padding:2px 8px;border-radius:999px;background:var(--soft);color:#44506a;font-size:10.5px;font-weight:700}
          .rs-pill-good{background:#e6f6ec;color:#157a43}
          .rs-pill-warn{background:#fff1dc;color:#a45a00}
          @media(max-width:520px){.rs-hero{padding:18px}}
        `}</style>
      </div>
    </ToolShell>
  );
}