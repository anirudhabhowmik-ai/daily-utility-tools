"use client";

import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import JSZip from "jszip";
import ToolShell from "../ToolShell";

/* -------------------------------------------------------------------------- */
/*  Constants                                                                  */
/* -------------------------------------------------------------------------- */

const MAX_ITEMS = 10;
const MAX_FILE_BYTES = 12 * 1024 * 1024;
const MODEL_EDGE = 1024; // longest edge sent to the model
const SOURCE_EDGE = 4096; // longest edge kept for full-quality export
const PREVIEW_EDGE = 1100; // longest edge used for the live preview
const STAGE_MAX_HEIGHT = 560;

/*
  The model runs in a module worker created from a Blob so the page file stays self-contained.
  It uses the MODNet matting model through the lower-level AutoModel/AutoProcessor API, which returns
  the raw alpha matte directly. WebGPU is used when available, with an automatic WASM fallback.
*/
const MODEL_WORKER = `
import { AutoModel, AutoProcessor, RawImage, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3";
env.allowLocalModels = false;
const MODEL_ID = "Xenova/modnet";
const files = {};
let state = null;

function onProgress(item) {
  if (!item || !item.file) return;
  if (item.status === "progress" && typeof item.total === "number" && item.total > 0) {
    files[item.file] = { loaded: item.loaded, total: item.total };
  } else if (item.status === "done" && files[item.file]) {
    files[item.file].loaded = files[item.file].total;
  } else {
    return;
  }
  let loaded = 0;
  let total = 0;
  for (const key in files) { loaded += files[key].loaded; total += files[key].total; }
  if (total > 0) self.postMessage({ type: "progress", value: Math.min(100, (loaded / total) * 100) });
}

async function load(device) {
  const results = await Promise.all([
    AutoModel.from_pretrained(MODEL_ID, { device: device, dtype: "fp32", progress_callback: onProgress }),
    AutoProcessor.from_pretrained(MODEL_ID, { progress_callback: onProgress })
  ]);
  return { model: results[0], processor: results[1], device: device };
}

async function getState() {
  if (state) return state;
  const preferred = self.navigator && self.navigator.gpu ? "webgpu" : "wasm";
  try {
    state = await load(preferred);
  } catch (error) {
    if (preferred === "wasm") throw error;
    state = await load("wasm");
  }
  return state;
}

async function run(image) {
  const current = state;
  const processed = await current.processor(image);
  const outputs = await current.model({ input: processed.pixel_values });
  const tensor = outputs.output || Object.values(outputs)[0];
  const raw = typeof tensor.getData === "function" ? await tensor.getData() : tensor.data;
  const dims = tensor.dims;
  return { width: dims[dims.length - 1], height: dims[dims.length - 2], raw: raw };
}

self.onmessage = async function (event) {
  const data = event.data;
  let phase = "load";
  try {
    self.postMessage({ type: "stage", stage: "loading" });
    await getState();
    phase = "run";
    self.postMessage({ type: "stage", stage: "running", device: state.device });
    const image = new RawImage(data.pixels, data.width, data.height, 3);
    let result;
    try {
      result = await run(image);
    } catch (error) {
      if (state.device !== "webgpu") throw error;
      state = await load("wasm");
      self.postMessage({ type: "stage", stage: "running", device: "wasm" });
      result = await run(image);
    }
    const count = result.width * result.height;
    const alpha = new Uint8ClampedArray(count);
    for (let i = 0; i < count; i += 1) {
      const value = result.raw[i];
      alpha[i] = Math.round(Math.max(0, Math.min(1, value)) * 255);
    }
    self.postMessage({ type: "done", width: result.width, height: result.height, alpha: alpha }, [alpha.buffer]);
  } catch (error) {
    self.postMessage({ type: "error", phase: phase, message: String((error && error.message) || error) });
  }
};`;

/* -------------------------------------------------------------------------- */
/*  Types                                                                      */
/* -------------------------------------------------------------------------- */

type Backdrop = "transparent" | "color" | "blur" | "image";
type Format = "png" | "webp" | "jpeg";
type ViewMode = "split" | "result" | "original";
type ItemStatus = "queued" | "processing" | "done" | "error";
type BrushMode = "off" | "restore" | "remove";

type Settings = {
  bg: Backdrop;
  color: string;
  blur: number;
  feather: number;
  sharpness: number;
  shift: number;
  shadow: boolean;
  shadowOpacity: number;
  crop: boolean;
  padding: number;
  format: Format;
  quality: number;
  size: number; // 0 = original (capped at SOURCE_EDGE)
};

type Item = { id: string; file: File; name: string; url: string; status: ItemStatus; error?: string };
type Mask = { id: string; width: number; height: number; canvas: HTMLCanvasElement };
type AlphaCache = { key: string; alpha: Uint8ClampedArray };
type CacheRef = { current: AlphaCache | null };
type Progress = { label: string; pct: number | null };
type Notice = { kind: "ok" | "error" | "info"; text: string };
type InferenceResult = { width: number; height: number; alpha: Uint8ClampedArray };
type WorkerUpdate = { pct?: number; stage?: string; device?: string };
type RenderOptions = { maxEdge: number; crop: boolean; bgImage: HTMLCanvasElement | null; cache: CacheRef };

class WorkerError extends Error {
  fatal: boolean;
  constructor(message: string, fatal: boolean) {
    super(message);
    this.name = "WorkerError";
    this.fatal = fatal;
  }
}

const DEFAULT_SETTINGS: Settings = {
  bg: "transparent",
  color: "#ffffff",
  blur: 50,
  feather: 0,
  sharpness: 0,
  shift: 0,
  shadow: false,
  shadowOpacity: 35,
  crop: false,
  padding: 4,
  format: "png",
  quality: 92,
  size: 0,
};

const SWATCHES = ["#ff5a1f", "#e64a14", "#ffffff", "#f1f5f9", "#0f172a", "#fde68a", "#fca5a5", "#a5b4fc", "#86efac", "#00b140"];

/* -------------------------------------------------------------------------- */
/*  Pure helpers                                                               */
/* -------------------------------------------------------------------------- */

function makeId() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function wait(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function outputName(original: string, ext: string) {
  const stem = original.replace(/\.[^.]+$/, "").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "image";
  return `${stem}-no-bg.${ext}`;
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The image could not be encoded."))), type, quality);
  });
}

async function decodeToCanvas(file: File, maxEdge: number, flatten?: string) {
  let bitmap: ImageBitmap;
  if (typeof createImageBitmap !== "function") throw new Error("This browser cannot decode images for local processing.");
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    bitmap = await createImageBitmap(file);
  }
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Canvas processing is unavailable in this browser.");
    context.imageSmoothingQuality = "high";
    if (flatten) {
      context.fillStyle = flatten;
      context.fillRect(0, 0, canvas.width, canvas.height);
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return { canvas, naturalWidth: bitmap.width, naturalHeight: bitmap.height };
  } finally {
    bitmap.close();
  }
}

function makeMask(id: string, width: number, height: number, alpha: Uint8ClampedArray): Mask {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("The subject mask could not be prepared.");
  const image = context.createImageData(width, height);
  for (let i = 0, p = 0; i < alpha.length; i += 1, p += 4) {
    image.data[p] = alpha[i];
    image.data[p + 1] = alpha[i];
    image.data[p + 2] = alpha[i];
    image.data[p + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return { id, width, height, canvas };
}

function cloneMask(mask: Mask): Mask {
  const canvas = document.createElement("canvas");
  canvas.width = mask.width;
  canvas.height = mask.height;
  canvas.getContext("2d")?.drawImage(mask.canvas, 0, 0);
  return { id: mask.id, width: mask.width, height: mask.height, canvas };
}

function scaleMask(mask: Mask, w: number, h: number, cache: CacheRef) {
  const key = `${mask.id}:${w}x${h}`;
  if (cache.current && cache.current.key === key) return cache.current.alpha;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("The subject mask could not be resized.");
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(mask.canvas, 0, 0, w, h);
  const data = context.getImageData(0, 0, w, h).data;
  const alpha = new Uint8ClampedArray(w * h);
  for (let i = 0; i < alpha.length; i += 1) alpha[i] = data[i * 4];
  cache.current = { key, alpha };
  return alpha;
}

function boxPass(src: Uint8ClampedArray, dst: Uint8ClampedArray, w: number, h: number, r: number, horizontal: boolean) {
  const length = horizontal ? w : h;
  const lines = horizontal ? h : w;
  const stride = horizontal ? 1 : w;
  const lineStride = horizontal ? w : 1;
  const divisor = r * 2 + 1;
  for (let line = 0; line < lines; line += 1) {
    const base = line * lineStride;
    let sum = 0;
    for (let i = -r; i <= r; i += 1) sum += src[base + Math.min(length - 1, Math.max(0, i)) * stride];
    for (let i = 0; i < length; i += 1) {
      dst[base + i * stride] = sum / divisor;
      const add = Math.min(length - 1, i + r + 1);
      const remove = Math.max(0, i - r);
      sum += src[base + add * stride] - src[base + remove * stride];
    }
  }
}

function blurAlpha(source: Uint8ClampedArray, w: number, h: number, radius: number) {
  const a = new Uint8ClampedArray(source);
  const b = new Uint8ClampedArray(source.length);
  const r = Math.max(1, radius);
  for (let pass = 0; pass < 2; pass += 1) {
    boxPass(a, b, w, h, r, true);
    boxPass(b, a, w, h, r, false);
  }
  return a;
}

function refineAlpha(alpha: Uint8ClampedArray, w: number, h: number, s: Settings, unit: number) {
  let result = alpha;
  if (s.sharpness !== 0 || s.shift !== 0) {
    const center = 127.5 - s.shift * 1.1;
    const half = Math.max(2, 127.5 * (1 - (s.sharpness / 100) * 0.96));
    const low = center - half;
    const span = half * 2;
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v += 1) lut[v] = ((v - low) / span) * 255;
    const next = new Uint8ClampedArray(result.length);
    for (let i = 0; i < next.length; i += 1) next[i] = lut[result[i]];
    result = next;
  }
  const radius = Math.round(s.feather * unit);
  if (radius >= 1) result = blurAlpha(result, w, h, radius);
  return result;
}

function findBounds(alpha: Uint8ClampedArray, w: number, h: number, threshold: number) {
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y += 1) {
    const row = y * w;
    for (let x = 0; x < w; x += 1) {
      if (alpha[row + x] >= threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

function renderComposite(source: HTMLCanvasElement, mask: Mask, s: Settings, opts: RenderOptions) {
  const scale = Math.min(1, opts.maxEdge / Math.max(source.width, source.height));
  const w = Math.max(1, Math.round(source.width * scale));
  const h = Math.max(1, Math.round(source.height * scale));
  const unit = w / 1000;

  // Foreground: original pixels multiplied by the refined matte.
  const foreground = document.createElement("canvas");
  foreground.width = w;
  foreground.height = h;
  const fgContext = foreground.getContext("2d", { willReadFrequently: true });
  if (!fgContext) throw new Error("Canvas processing is unavailable in this browser.");
  fgContext.imageSmoothingQuality = "high";
  fgContext.drawImage(source, 0, 0, w, h);
  const pixels = fgContext.getImageData(0, 0, w, h);
  const alpha = refineAlpha(scaleMask(mask, w, h, opts.cache), w, h, s, unit);
  const data = pixels.data;
  for (let i = 0, p = 3; i < alpha.length; i += 1, p += 4) data[p] = Math.round((data[p] * alpha[i]) / 255);
  fgContext.putImageData(pixels, 0, 0);

  // Backdrop.
  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const context = out.getContext("2d");
  if (!context) throw new Error("Canvas processing is unavailable in this browser.");
  context.imageSmoothingQuality = "high";
  if (s.bg === "color") {
    context.fillStyle = s.color;
    context.fillRect(0, 0, w, h);
  } else if (s.bg === "blur") {
    const px = (s.blur / 100) * 40 * unit;
    const hasFilter = typeof context.filter === "string";
    if (px >= 0.5 && hasFilter) {
      const pad = Math.ceil(px * 2);
      context.filter = `blur(${px}px)`;
      context.drawImage(source, -pad, -pad, w + pad * 2, h + pad * 2);
      context.filter = "none";
    } else if (px >= 0.5) {
      const factor = Math.max(2, px * 1.2);
      const tiny = document.createElement("canvas");
      tiny.width = Math.max(1, Math.round(w / factor));
      tiny.height = Math.max(1, Math.round(h / factor));
      const tinyContext = tiny.getContext("2d");
      if (tinyContext) {
        tinyContext.imageSmoothingQuality = "high";
        tinyContext.drawImage(source, 0, 0, tiny.width, tiny.height);
        context.drawImage(tiny, 0, 0, w, h);
      }
    } else {
      context.drawImage(source, 0, 0, w, h);
    }
  } else if (s.bg === "image" && opts.bgImage) {
    const ratio = Math.max(w / opts.bgImage.width, h / opts.bgImage.height);
    const dw = opts.bgImage.width * ratio;
    const dh = opts.bgImage.height * ratio;
    context.drawImage(opts.bgImage, (w - dw) / 2, (h - dh) / 2, dw, dh);
  }

  // Subject, with an optional soft drop shadow.
  if (s.shadow) {
    context.save();
    context.shadowColor = `rgba(0,0,0,${(s.shadowOpacity / 100).toFixed(2)})`;
    context.shadowBlur = 36 * unit;
    context.shadowOffsetY = 14 * unit;
    context.drawImage(foreground, 0, 0);
    context.restore();
  } else {
    context.drawImage(foreground, 0, 0);
  }

  if (!opts.crop) return out;
  const box = findBounds(alpha, w, h, 12);
  if (!box) return out;
  const pad = Math.round(Math.max(box.width, box.height) * (s.padding / 100)) + (s.shadow ? Math.round(60 * unit) : 0);
  const x0 = Math.max(0, box.x - pad);
  const y0 = Math.max(0, box.y - pad);
  const x1 = Math.min(w, box.x + box.width + pad);
  const y1 = Math.min(h, box.y + box.height + pad);
  const cropped = document.createElement("canvas");
  cropped.width = Math.max(1, x1 - x0);
  cropped.height = Math.max(1, y1 - y0);
  const croppedContext = cropped.getContext("2d");
  if (!croppedContext) return out;
  croppedContext.drawImage(out, x0, y0, cropped.width, cropped.height, 0, 0, cropped.width, cropped.height);
  return cropped;
}

/* -------------------------------------------------------------------------- */
/*  Small UI pieces                                                            */
/* -------------------------------------------------------------------------- */

function Slider(props: { label: string; value: number; min: number; max: number; step?: number; unit?: string; disabled?: boolean; onChange: (value: number) => void }) {
  return (
    <label className="bgr-slider">
      <span className="bgr-slider-head">
        <span>{props.label}</span>
        <output>{props.value}{props.unit ?? ""}</output>
      </span>
      <input className="bgr-range" type="range" min={props.min} max={props.max} step={props.step ?? 1} value={props.value} disabled={props.disabled} onChange={(event) => props.onChange(Number(event.currentTarget.value))} />
    </label>
  );
}

function Toggle(props: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="bgr-toggle">
      <span>{props.label}</span>
      <button type="button" role="switch" aria-checked={props.checked} aria-label={props.label} className="bgr-switch" onClick={() => props.onChange(!props.checked)}>
        <span />
      </button>
    </div>
  );
}

function Segmented<T extends string>(props: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  return (
    <div className="bgr-seg" role="group" aria-label={props.label}>
      {props.options.map((option) => (
        <button key={option.value} type="button" aria-pressed={props.value === option.value} onClick={() => props.onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                  */
/* -------------------------------------------------------------------------- */

export default function BackgroundRemover() {
  const [items, setItems] = useState<Item[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [view, setView] = useState<ViewMode>("split");
  const [split, setSplit] = useState(50);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [device, setDevice] = useState("");
  const [autoRun, setAutoRun] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [maskVersion, setMaskVersion] = useState(0);
  const [sourceVersion, setSourceVersion] = useState(0);
  const [bgVersion, setBgVersion] = useState(0);
  const [bgName, setBgName] = useState("");
  const [stageDims, setStageDims] = useState<{ w: number; h: number } | null>(null);
  const [sourceDims, setSourceDims] = useState<{ w: number; h: number } | null>(null);
  const [brushMode, setBrushMode] = useState<BrushMode>("off");
  const [brushSize, setBrushSize] = useState(36);
  const [zoom, setZoom] = useState(100);
  const [weakMask, setWeakMask] = useState(false);

  const itemsRef = useRef<Item[]>([]);
  const masksRef = useRef<Map<string, Mask>>(new Map());
  const baseMasksRef = useRef<Map<string, Mask>>(new Map());
  const undoStackRef = useRef<Map<string, HTMLCanvasElement[]>>(new Map());
  const brushDrawingRef = useRef(false);
  const sourceRef = useRef<{ id: string; canvas: HTMLCanvasElement } | null>(null);
  const bgImageRef = useRef<HTMLCanvasElement | null>(null);
  const previewCache = useRef<AlphaCache | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const workerUrlRef = useRef("");
  const pendingRejectRef = useRef<((reason: Error) => void) | null>(null);
  const runRef = useRef(0);
  const busyRef = useRef(false);
  const draggingSplit = useRef(false);
  const origRef = useRef<HTMLCanvasElement>(null);
  const resRef = useRef<HTMLCanvasElement>(null);
  const addFilesRef = useRef<(files: File[]) => void>(() => undefined);

  const active = items.find((item) => item.id === activeId) ?? null;
  const hasResult = active?.status === "done";
  const sourceReady = !!active && sourceRef.current?.id === active.id;
  const queuedCount = items.filter((item) => item.status === "queued").length;
  const errorCount = items.filter((item) => item.status === "error").length;
  const doneCount = items.filter((item) => item.status === "done").length;

  /* ---- state helpers ---------------------------------------------------- */

  function commitItems(updater: (current: Item[]) => Item[]) {
    const next = updater(itemsRef.current);
    itemsRef.current = next;
    setItems(next);
  }

  function patchItem(id: string, patch: Partial<Item>) {
    commitItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  }

  function patchSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
  }

  function killWorker() {
    pendingRejectRef.current?.(new Error("cancelled"));
    pendingRejectRef.current = null;
    workerRef.current?.terminate();
    workerRef.current = null;
    if (workerUrlRef.current) URL.revokeObjectURL(workerUrlRef.current);
    workerUrlRef.current = "";
  }

  function ensureWorker() {
    if (workerRef.current) return workerRef.current;
    const url = URL.createObjectURL(new Blob([MODEL_WORKER], { type: "text/javascript" }));
    try {
      const worker = new Worker(url, { type: "module" });
      workerRef.current = worker;
      workerUrlRef.current = url;
      return worker;
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
  }

  /* ---- adding and removing images -------------------------------------- */

  function addFiles(list: File[]) {
    if (!list.length) return;
    const room = MAX_ITEMS - itemsRef.current.length;
    const accepted: Item[] = [];
    let wrongType = 0;
    let tooBig = 0;
    let overLimit = 0;
    for (const file of list) {
      if (!file.type.startsWith("image/")) {
        wrongType += 1;
      } else if (file.size > MAX_FILE_BYTES) {
        tooBig += 1;
      } else if (accepted.length >= room) {
        overLimit += 1;
      } else {
        accepted.push({ id: makeId(), file, name: file.name || "pasted-image.png", url: URL.createObjectURL(file), status: "queued" });
      }
    }
    const problems: string[] = [];
    if (wrongType) problems.push(`${wrongType} ${wrongType === 1 ? "file is" : "files are"} not an image`);
    if (tooBig) problems.push(`${tooBig} ${tooBig === 1 ? "image is" : "images are"} larger than 12 MB`);
    if (overLimit) problems.push(`the queue holds ${MAX_ITEMS} images at most, so ${overLimit} ${overLimit === 1 ? "was" : "were"} skipped`);
    if (problems.length) setNotice({ kind: accepted.length ? "info" : "error", text: `${problems.join("; ")}.`.replace(/^./, (c) => c.toUpperCase()) });
    else setNotice(null);
    if (!accepted.length) return;
    commitItems((current) => [...current, ...accepted]);
    setActiveId((current) => current ?? accepted[0].id);
    if (autoRun) void processQueue();
  }

  function removeItem(id: string) {
    const target = itemsRef.current.find((item) => item.id === id);
    if (!target) return;
    URL.revokeObjectURL(target.url);
    masksRef.current.delete(id);
    baseMasksRef.current.delete(id);
    undoStackRef.current.delete(id);
    const remaining = itemsRef.current.filter((item) => item.id !== id);
    commitItems(() => remaining);
    setActiveId((current) => (current === id ? (remaining[0]?.id ?? null) : current));
    if (remaining.length === 0) setStageDims(null);
  }

  function reset() {
    runRef.current += 1;
    killWorker();
    busyRef.current = false;
    for (const item of itemsRef.current) URL.revokeObjectURL(item.url);
    masksRef.current.clear();
    baseMasksRef.current.clear();
    undoStackRef.current.clear();
    sourceRef.current = null;
    bgImageRef.current = null;
    previewCache.current = null;
    commitItems(() => []);
    setActiveId(null);
    setSettings(DEFAULT_SETTINGS);
    setView("split");
    setSplit(50);
    setBusy(false);
    setProgress(null);
    setNotice(null);
    setDevice("");
    setBgName("");
    setStageDims(null);
    setSourceDims(null);
    setBrushMode("off");
    setBrushSize(36);
    setZoom(100);
    setWeakMask(false);
    setMaskVersion((v) => v + 1);
    setSourceVersion((v) => v + 1);
    setBgVersion((v) => v + 1);
  }

  /* ---- AI processing ---------------------------------------------------- */

  function runInference(rgb: Uint8ClampedArray, width: number, height: number, onUpdate: (update: WorkerUpdate) => void) {
    return new Promise<InferenceResult>((resolve, reject) => {
      let worker: Worker;
      try {
        worker = ensureWorker();
      } catch {
        reject(new WorkerError("The browser blocked the local AI worker. Check its security settings and try again.", true));
        return;
      }
      const finish = () => {
        worker.onmessage = null;
        worker.onerror = null;
        pendingRejectRef.current = null;
      };
      pendingRejectRef.current = (reason) => {
        finish();
        reject(reason);
      };
      worker.onmessage = (event: MessageEvent) => {
        const message = event.data as {
          type: string;
          value?: number;
          stage?: string;
          device?: string;
          phase?: string;
          message?: string;
          width?: number;
          height?: number;
          alpha?: Uint8ClampedArray;
        };
        if (message.type === "progress") {
          onUpdate({ pct: message.value });
        } else if (message.type === "stage") {
          onUpdate({ stage: message.stage, device: message.device });
        } else if (message.type === "done" && message.alpha && message.width && message.height) {
          finish();
          resolve({ width: message.width, height: message.height, alpha: message.alpha });
        } else if (message.type === "error") {
          finish();
          const fatal = message.phase === "load";
          reject(
            new WorkerError(
              fatal
                ? `The AI model could not be loaded. Check your connection and browser compatibility, then try again. ${message.message ?? ""}`.trim()
                : `The AI model could not process this image. ${message.message ?? ""}`.trim(),
              fatal,
            ),
          );
        }
      };
      worker.onerror = (event) => {
        event.preventDefault();
        finish();
        reject(new WorkerError("The AI worker failed to start. This tool needs a modern browser and an internet connection for the first model download.", true));
      };
      worker.postMessage({ pixels: rgb, width, height }, [rgb.buffer as ArrayBuffer]);
    });
  }

  async function processQueue() {
    if (busyRef.current) return;
    if (!itemsRef.current.some((item) => item.status === "queued")) return;
    busyRef.current = true;
    const run = ++runRef.current;
    setBusy(true);
    setNotice(null);
    let completed = 0;
    let failed = 0;
    try {
      for (;;) {
        if (runRef.current !== run) return;
        const item = itemsRef.current.find((entry) => entry.status === "queued");
        if (!item) break;
        const waiting = itemsRef.current.filter((entry) => entry.status === "queued").length - 1;
        const position = completed + failed + 1;
        patchItem(item.id, { status: "processing", error: undefined });
        setProgress({ label: `Preparing image ${position} of ${position + waiting}`, pct: null });
        try {
          const { canvas } = await decodeToCanvas(item.file, MODEL_EDGE, "#ffffff");
          if (runRef.current !== run) return;
          const context = canvas.getContext("2d", { willReadFrequently: true });
          if (!context) throw new Error("Canvas processing is unavailable in this browser.");
          const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
          const rgb = new Uint8ClampedArray(canvas.width * canvas.height * 3);
          for (let source = 0, target = 0; source < rgba.length; source += 4) {
            rgb[target++] = rgba[source];
            rgb[target++] = rgba[source + 1];
            rgb[target++] = rgba[source + 2];
          }
          const result = await runInference(rgb, canvas.width, canvas.height, (update) => {
            if (runRef.current !== run) return;
            if (typeof update.pct === "number") {
              setProgress({ label: `Downloading AI model, ${Math.round(update.pct)}%`, pct: update.pct });
            } else if (update.stage === "loading") {
              setProgress({ label: "Starting the local AI model", pct: null });
            } else if (update.stage === "running") {
              if (update.device) setDevice(update.device);
              setProgress({ label: `Removing background, image ${position} of ${position + waiting}`, pct: null });
            }
          });
          if (runRef.current !== run) return;
          if (!itemsRef.current.some((entry) => entry.id === item.id)) continue;
          const mask = makeMask(item.id, result.width, result.height, result.alpha);
          masksRef.current.set(item.id, mask);
          baseMasksRef.current.set(item.id, cloneMask(mask));
          undoStackRef.current.set(item.id, []);
          patchItem(item.id, { status: "done" });
          setMaskVersion((v) => v + 1);
          completed += 1;
        } catch (caught) {
          if (runRef.current !== run) return;
          const text = caught instanceof Error ? caught.message : "Processing failed.";
          if (caught instanceof WorkerError) killWorker();
          patchItem(item.id, { status: "error", error: text });
          failed += 1;
          if (caught instanceof WorkerError && caught.fatal) {
            setNotice({ kind: "error", text });
            return;
          }
        }
      }
      if (runRef.current === run) {
        if (failed > 0) setNotice({ kind: "error", text: `${completed} done, ${failed} failed. Select a failed image to see why, then retry.` });
        else if (completed > 0) setNotice({ kind: "ok", text: completed === 1 ? "Background removed. Fine-tune the edges or pick a new backdrop." : `Background removed from ${completed} images.` });
      }
    } finally {
      if (runRef.current === run) {
        busyRef.current = false;
        setBusy(false);
        setProgress(null);
      }
    }
  }

  function cancelProcessing() {
    runRef.current += 1;
    killWorker();
    busyRef.current = false;
    setBusy(false);
    setProgress(null);
    commitItems((current) => current.map((item) => (item.status === "processing" ? { ...item, status: "queued" as ItemStatus } : item)));
    setNotice({ kind: "info", text: "Processing cancelled. Your images are still in the queue." });
  }

  function retryFailed() {
    commitItems((current) => current.map((item) => (item.status === "error" ? { ...item, status: "queued" as ItemStatus, error: undefined } : item)));
    void processQueue();
  }

  /* ---- export ----------------------------------------------------------- */

  async function buildExport(item: Item, forced?: Format) {
    const mask = masksRef.current.get(item.id);
    if (!mask) throw new Error("Remove the background first.");
    const cached = sourceRef.current;
    const source = cached && cached.id === item.id ? cached.canvas : (await decodeToCanvas(item.file, SOURCE_EDGE)).canvas;
    let canvas = renderComposite(source, mask, settings, {
      maxEdge: settings.size || Number.POSITIVE_INFINITY,
      crop: settings.crop,
      bgImage: bgImageRef.current,
      cache: { current: null },
    });
    const format = forced ?? settings.format;
    if (format === "jpeg") {
      const flat = document.createElement("canvas");
      flat.width = canvas.width;
      flat.height = canvas.height;
      const flatContext = flat.getContext("2d");
      if (!flatContext) throw new Error("Canvas processing is unavailable in this browser.");
      flatContext.fillStyle = settings.bg === "color" ? settings.color : "#ffffff";
      flatContext.fillRect(0, 0, flat.width, flat.height);
      flatContext.drawImage(canvas, 0, 0);
      canvas = flat;
    }
    const mime = format === "jpeg" ? "image/jpeg" : format === "webp" ? "image/webp" : "image/png";
    const blob = await canvasToBlob(canvas, mime, format === "png" ? undefined : settings.quality / 100);
    const ext = blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png";
    return { blob, ext, width: canvas.width, height: canvas.height };
  }

  async function downloadActive() {
    if (!active || exporting) return;
    setExporting(true);
    try {
      const result = await buildExport(active);
      saveBlob(result.blob, outputName(active.name, result.ext));
      setNotice({ kind: "ok", text: `Saved ${result.width} × ${result.height}px ${result.ext.toUpperCase()} (${formatBytes(result.blob.size)}).` });
    } catch (caught) {
      setNotice({ kind: "error", text: caught instanceof Error ? caught.message : "The image could not be exported." });
    } finally {
      setExporting(false);
    }
  }

  async function downloadAll() {
    const ready = itemsRef.current.filter((item) => item.status === "done");
    if (!ready.length || exporting) return;
    setExporting(true);
    try {
      for (const item of ready) {
        const result = await buildExport(item);
        saveBlob(result.blob, outputName(item.name, result.ext));
        await wait(350);
      }
      setNotice({ kind: "ok", text: `Saved ${ready.length} ${ready.length === 1 ? "image" : "images"}. If your browser asked to allow multiple downloads, accept it.` });
    } catch (caught) {
      setNotice({ kind: "error", text: caught instanceof Error ? caught.message : "The images could not be exported." });
    } finally {
      setExporting(false);
    }
  }

  async function downloadAllAsZip() {
    const ready = itemsRef.current.filter((item) => item.status === "done");
    if (!ready.length || exporting) return;
    setExporting(true);
    try {
      const zip = new JSZip();
      const usedNames = new Map<string, number>();
      for (const item of ready) {
        const result = await buildExport(item);
        const name = outputName(item.name, result.ext);
        const count = usedNames.get(name) ?? 0;
        usedNames.set(name, count + 1);
        const finalName = count === 0 ? name : name.replace(/(\.[^.]+)$/, `-${count + 1}$1`);
        zip.file(finalName, result.blob);
      }
      const blob = await zip.generateAsync({ type: "blob" });
      saveBlob(blob, "background-remover-results.zip");
      setNotice({ kind: "ok", text: `Saved ${ready.length} ${ready.length === 1 ? "image" : "images"} in one ZIP archive.` });
    } catch (caught) {
      setNotice({ kind: "error", text: caught instanceof Error ? caught.message : "The ZIP archive could not be created." });
    } finally {
      setExporting(false);
    }
  }

  async function copyActive() {
    if (!active || exporting) return;
    if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
      setNotice({ kind: "error", text: "This browser cannot copy images to the clipboard. Use Download instead." });
      return;
    }
    setExporting(true);
    try {
      const pending = buildExport(active, "png").then((result) => result.blob);
      await navigator.clipboard.write([new ClipboardItem({ "image/png": pending })]);
      setNotice({ kind: "ok", text: "Copied as PNG. Paste it into any app." });
    } catch (caught) {
      setNotice({ kind: "error", text: caught instanceof Error ? caught.message : "The image could not be copied." });
    } finally {
      setExporting(false);
    }
  }

  async function chooseBackdropImage(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setNotice({ kind: "error", text: "Choose an image file for the backdrop." });
      return;
    }
    try {
      const { canvas } = await decodeToCanvas(file, 2400);
      bgImageRef.current = canvas;
      setBgName(file.name);
      setBgVersion((v) => v + 1);
      patchSetting("bg", "image");
    } catch (caught) {
      setNotice({ kind: "error", text: caught instanceof Error ? caught.message : "The backdrop image could not be opened." });
    }
  }

  /* ---- effects ---------------------------------------------------------- */

  useEffect(() => {
    addFilesRef.current = addFiles;
  });

  useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      const files = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith("image/"));
      if (!files.length) return;
      event.preventDefault();
      addFilesRef.current(files);
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  useEffect(() => {
    return () => {
      runRef.current += 1;
      pendingRejectRef.current = null;
      workerRef.current?.terminate();
      workerRef.current = null;
      if (workerUrlRef.current) URL.revokeObjectURL(workerUrlRef.current);
      workerUrlRef.current = "";
      for (const item of itemsRef.current) URL.revokeObjectURL(item.url);
    };
  }, []);

  // Load the full-quality source for the selected image.
  useEffect(() => {
    sourceRef.current = null;
    previewCache.current = null;
    setSourceDims(null);
    setSourceVersion((v) => v + 1);
    setBrushMode("off");
    setWeakMask(false);
    if (!activeId) return;
    const item = itemsRef.current.find((entry) => entry.id === activeId);
    if (!item) return;
    let cancelled = false;
    decodeToCanvas(item.file, SOURCE_EDGE)
      .then(({ canvas, naturalWidth, naturalHeight }) => {
        if (cancelled) return;
        sourceRef.current = { id: activeId, canvas };
        setSourceDims({ w: naturalWidth, h: naturalHeight });
        setSourceVersion((v) => v + 1);
      })
      .catch((caught) => {
        if (cancelled) return;
        const text = caught instanceof Error ? caught.message : "The image could not be opened.";
        patchItem(activeId, { status: "error", error: text });
        setNotice({ kind: "error", text });
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  // Redraw the live preview whenever the image, matte or any visual setting changes.
  const { bg, color, blur, feather, sharpness, shift, shadow, shadowOpacity } = settings;
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const orig = origRef.current;
      const res = resRef.current;
      if (!orig || !res) return;
      const source = sourceRef.current;
      if (!activeId || !source || source.id !== activeId) {
        orig.width = 0;
        orig.height = 0;
        res.width = 0;
        res.height = 0;
        return;
      }
      try {
        const scale = Math.min(1, PREVIEW_EDGE / Math.max(source.canvas.width, source.canvas.height));
        const w = Math.max(1, Math.round(source.canvas.width * scale));
        const h = Math.max(1, Math.round(source.canvas.height * scale));
        orig.width = w;
        orig.height = h;
        const origContext = orig.getContext("2d");
        origContext?.drawImage(source.canvas, 0, 0, w, h);
        setStageDims((previous) => (previous && previous.w === w && previous.h === h ? previous : { w, h }));
        const mask = masksRef.current.get(activeId);
        if (!mask) {
          res.width = 0;
          res.height = 0;
          return;
        }
        const preview: Settings = { ...DEFAULT_SETTINGS, bg, color, blur, feather, sharpness, shift, shadow, shadowOpacity };
        const composed = renderComposite(source.canvas, mask, preview, {
          maxEdge: PREVIEW_EDGE,
          crop: false,
          bgImage: bgImageRef.current,
          cache: previewCache,
        });
        res.width = composed.width;
        res.height = composed.height;
        const resContext = res.getContext("2d");
        resContext?.drawImage(composed, 0, 0);
        if (resContext) {
          const pixels = resContext.getImageData(0, 0, composed.width, composed.height).data;
          let visible = 0;
          let sampled = 0;
          for (let i = 3; i < pixels.length; i += 64) {
            sampled += 1;
            if (pixels[i] > 24) visible += 1;
          }
          setWeakMask(sampled > 0 && visible / sampled < 0.002);
        }
      } catch (caught) {
        setNotice({ kind: "error", text: caught instanceof Error ? caught.message : "The preview could not be drawn." });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [activeId, sourceVersion, maskVersion, bgVersion, bg, color, blur, feather, sharpness, shift, shadow, shadowOpacity]);

  /* ---- drag, drop and split handling ----------------------------------- */

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    setDragging(true);
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    addFiles(Array.from(event.dataTransfer.files));
  }

  function onFileInput(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    addFiles(files);
  }

  function moveSplit(event: ReactPointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    setSplit(Math.min(100, Math.max(0, ((event.clientX - rect.left) / rect.width) * 100)));
  }

  function onSplitKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "ArrowLeft") setSplit((value) => Math.max(0, value - 5));
    else if (event.key === "ArrowRight") setSplit((value) => Math.min(100, value + 5));
    else if (event.key === "Home") setSplit(0);
    else if (event.key === "End") setSplit(100);
    else return;
    event.preventDefault();
  }

  function pushMaskUndo(id: string) {
    const mask = masksRef.current.get(id);
    if (!mask) return;
    const snapshot = document.createElement("canvas");
    snapshot.width = mask.width;
    snapshot.height = mask.height;
    snapshot.getContext("2d")?.drawImage(mask.canvas, 0, 0);
    const stack = undoStackRef.current.get(id) ?? [];
    stack.push(snapshot);
    if (stack.length > 12) stack.shift();
    undoStackRef.current.set(id, stack);
  }

  function paintMask(event: ReactPointerEvent<HTMLDivElement>) {
    if (brushMode === "off" || !activeId) return;
    const mask = masksRef.current.get(activeId);
    if (!mask) return;
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const context = mask.canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return;
    const cx = ((event.clientX - rect.left) / rect.width) * mask.width;
    const cy = ((event.clientY - rect.top) / rect.height) * mask.height;
    const radius = Math.max(2, (brushSize * mask.width) / rect.width);
    const left = Math.max(0, Math.floor(cx - radius));
    const top = Math.max(0, Math.floor(cy - radius));
    const right = Math.min(mask.width, Math.ceil(cx + radius));
    const bottom = Math.min(mask.height, Math.ceil(cy + radius));
    if (right <= left || bottom <= top) return;
    const image = context.getImageData(left, top, right - left, bottom - top);
    for (let y = top; y < bottom; y += 1) {
      for (let x = left; x < right; x += 1) {
        const dx = x - cx;
        const dy = y - cy;
        const distance = Math.sqrt(dx * dx + dy * dy);
        if (distance > radius) continue;
        const feather = Math.max(0, 1 - distance / radius);
        const strength = feather * feather * (3 - 2 * feather);
        const index = ((y - top) * (right - left) + (x - left)) * 4;
        const target = brushMode === "restore" ? 255 : 0;
        const current = image.data[index];
        const next = brushMode === "restore"
          ? current + (target - current) * strength
          : current + (target - current) * strength;
        image.data[index] = Math.round(next);
        image.data[index + 1] = image.data[index];
        image.data[index + 2] = image.data[index];
        image.data[index + 3] = 255;
      }
    }
    context.putImageData(image, left, top);
    previewCache.current = null;
    setMaskVersion((value) => value + 1);
  }

  function beginBrush(event: ReactPointerEvent<HTMLDivElement>) {
    if (brushMode === "off" || !activeId) return;
    event.preventDefault();
    pushMaskUndo(activeId);
    brushDrawingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    paintMask(event);
  }

  function moveBrush(event: ReactPointerEvent<HTMLDivElement>) {
    if (!brushDrawingRef.current) return;
    event.preventDefault();
    paintMask(event);
  }

  function endBrush() {
    brushDrawingRef.current = false;
  }

  function undoMask() {
    if (!activeId) return;
    const stack = undoStackRef.current.get(activeId);
    if (!stack?.length) return;
    const snapshot = stack.pop();
    const mask = masksRef.current.get(activeId);
    if (!snapshot || !mask) return;
    const context = mask.canvas.getContext("2d");
    context?.clearRect(0, 0, mask.width, mask.height);
    context?.drawImage(snapshot, 0, 0);
    previewCache.current = null;
    setMaskVersion((value) => value + 1);
  }

  function resetMask() {
    if (!activeId) return;
    const base = baseMasksRef.current.get(activeId);
    if (!base) return;
    pushMaskUndo(activeId);
    const mask = masksRef.current.get(activeId);
    if (!mask) return;
    const context = mask.canvas.getContext("2d");
    context?.clearRect(0, 0, mask.width, mask.height);
    context?.drawImage(base.canvas, 0, 0);
    previewCache.current = null;
    setMaskVersion((value) => value + 1);
    setNotice({ kind: "info", text: "Manual mask edits reset to the AI result." });
  }

  /* ---- render ----------------------------------------------------------- */

  const ratio = stageDims ? stageDims.w / stageDims.h : 4 / 3;
  const fittedStageWidth = Math.round(STAGE_MAX_HEIGHT * ratio);
  const stageStyle = {
    width: `${Math.round(fittedStageWidth * zoom / 100)}px`,
    maxWidth: zoom === 100 ? "100%" : "none",
    aspectRatio: `${stageDims?.w ?? 4} / ${stageDims?.h ?? 3}`,
  };
  const showSplit = view === "split" && hasResult;
  const showResultOnly = view === "result" && hasResult;
  const origStyle = showResultOnly
    ? { visibility: "hidden" as const }
    : showSplit
      ? { clipPath: `inset(0 ${100 - split}% 0 0)` }
      : undefined;
  const resStyle = !hasResult || view === "original"
    ? { visibility: "hidden" as const }
    : showSplit
      ? { clipPath: `inset(0 0 0 ${split}%)` }
      : undefined;

  const formatOptions: { value: Format; label: string }[] = [
    { value: "png", label: "PNG" },
    { value: "webp", label: "WebP" },
    { value: "jpeg", label: "JPEG" },
  ];
  const downloadLabel = `Download ${settings.format === "jpeg" ? "JPEG" : settings.format.toUpperCase()}`;

  return (
    <ToolShell title="Background Remover" wide onReset={reset}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div>
            <span className="suite-eyebrow">AI image tool, private by design</span>
            <p>Cut a subject out of its photo, refine the edges, and export a clean cutout on a transparent, solid, blurred or custom backdrop. The model runs on your device after its first-use download.</p>
          </div>
          <span className="suite-local-badge">Images stay in your browser</span>
        </div>

        <div className="bgr" onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
          {dragging && <div className="bgr-drop-overlay">Drop images to add them</div>}

          {items.length === 0 ? (
            <label className="bgr-drop">
              <input className="bgr-sr" type="file" accept="image/*" multiple onChange={onFileInput} />
              <span className="bgr-drop-icon" aria-hidden="true">
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 16.5V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.5" />
                  <path d="M12 15V4" />
                  <path d="m7.5 8.5 4.5-4.5 4.5 4.5" />
                </svg>
              </span>
              <strong>Drop photos here, or choose files</strong>
              <span className="bgr-muted">You can also paste an image from your clipboard. Up to {MAX_ITEMS} images, 12 MB each.</span>
            </label>
          ) : (
            <div className="bgr-main">
              <div className="bgr-left">
                <div className="bgr-toolbar">
                  <Segmented<ViewMode>
                    label="Preview mode"
                    value={view}
                    onChange={setView}
                    options={[
                      { value: "split", label: "Compare" },
                      { value: "result", label: "Result" },
                      { value: "original", label: "Original" },
                    ]}
                  />
                  <div className="bgr-chips">
                    {device && <span className="bgr-chip">{device === "webgpu" ? "GPU accelerated" : "CPU (WebAssembly)"}</span>}
                    {sourceDims && <span className="bgr-chip">{sourceDims.w} × {sourceDims.h}px</span>}
                  </div>
                  <div className="bgr-zoom">
                    <button type="button" className="bgr-btn bgr-btn-small" onClick={() => setZoom((value) => Math.max(50, value - 25))} disabled={zoom === 50}>−</button>
                    <button type="button" className="bgr-zoom-value" onClick={() => setZoom(100)} title="Reset zoom">{zoom}%</button>
                    <button type="button" className="bgr-btn bgr-btn-small" onClick={() => setZoom((value) => Math.min(200, value + 25))} disabled={zoom === 200}>+</button>
                  </div>
                </div>

                {hasResult && (
                  <div className="bgr-refine-toolbar" aria-label="Manual mask tools">
                    <Segmented<BrushMode>
                      label="Mask brush"
                      value={brushMode}
                      onChange={setBrushMode}
                      options={[
                        { value: "off", label: "Pan" },
                        { value: "restore", label: "Restore" },
                        { value: "remove", label: "Remove" },
                      ]}
                    />
                    <Slider label="Brush size" value={brushSize} min={8} max={160} unit="px" onChange={setBrushSize} disabled={brushMode === "off"} />
                    <div className="bgr-refine-actions">
                      <button type="button" className="bgr-btn bgr-btn-small" onClick={undoMask} disabled={!undoStackRef.current.get(activeId ?? "")?.length}>Undo</button>
                      <button type="button" className="bgr-btn bgr-btn-small" onClick={resetMask}>Reset mask</button>
                    </div>
                  </div>
                )}

                <div className="bgr-stage-scroll">

                <div
                  className={`bgr-stage${brushMode !== "off" ? " is-brushing" : ""}`}
                  style={stageStyle}
                  onPointerDown={(event) => {
                    if (brushMode !== "off") {
                      beginBrush(event);
                      return;
                    }
                    if (!showSplit) return;
                    draggingSplit.current = true;
                    event.currentTarget.setPointerCapture(event.pointerId);
                    moveSplit(event);
                  }}
                  onPointerMove={(event) => {
                    if (brushMode !== "off") {
                      moveBrush(event);
                      return;
                    }
                    if (draggingSplit.current && showSplit) moveSplit(event);
                  }}
                  onPointerUp={() => {
                    if (brushMode !== "off") endBrush();
                    draggingSplit.current = false;
                  }}
                  onPointerCancel={() => {
                    if (brushMode !== "off") endBrush();
                    draggingSplit.current = false;
                  }}
                >
                  <canvas ref={origRef} className="bgr-layer" style={origStyle} role="img" aria-label="Original image" />
                  <canvas ref={resRef} className="bgr-layer" style={resStyle} role="img" aria-label="Image with the background removed" />

                  {weakMask && hasResult && (
                    <div className="bgr-mask-warning" role="status">
                      <strong>Very little foreground was detected</strong>
                      <span>Choose Restore and paint over the subject to rebuild the mask.</span>
                    </div>
                  )}

                  {showSplit && (
                    <>
                      <span className="bgr-tag bgr-tag-left">Original</span>
                      <span className="bgr-tag bgr-tag-right">Result</span>
                      <span className="bgr-split-line" style={{ left: `${split}%` }} aria-hidden="true" />
                      <div
                        className="bgr-split-knob"
                        style={{ left: `${split}%` }}
                        role="slider"
                        tabIndex={0}
                        aria-label="Comparison position"
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(split)}
                        onKeyDown={onSplitKey}
                      >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <path d="m9 7-5 5 5 5" />
                          <path d="m15 7 5 5-5 5" />
                        </svg>
                      </div>
                    </>
                  )}

                  {active && !sourceReady && active.status !== "error" && (
                    <div className="bgr-pill"><span className="bgr-spinner" aria-hidden="true" />Opening image</div>
                  )}
                  {active?.status === "processing" && sourceReady && (
                    <div className="bgr-pill"><span className="bgr-spinner" aria-hidden="true" />{progress?.label ?? "Removing background"}</div>
                  )}
                  {active?.status === "queued" && sourceReady && !busy && (
                    <div className="bgr-pill">Ready. Select Remove background to start.</div>
                  )}
                  {active?.status === "error" && (
                    <div className="bgr-pill is-error">{active.error ?? "This image could not be processed."}</div>
                  )}
                </div>
                </div>

                {active && (
                  <p className="bgr-fileline">
                    <span className="bgr-filename">{active.name}</span>
                    <span className="bgr-muted">{formatBytes(active.file.size)}</span>
                    {settings.crop && hasResult && <span className="bgr-muted">Export is cropped to the subject</span>}
                  </p>
                )}

                {progress && (
                  <div className="bgr-progress" role="status">
                    <div className="bgr-progress-head">
                      <span>{progress.label}</span>
                      <button type="button" className="bgr-btn bgr-btn-small" onClick={cancelProcessing}>Cancel</button>
                    </div>
                    <div
                      className={`bgr-bar${progress.pct === null ? " is-indeterminate" : ""}`}
                      role="progressbar"
                      aria-label="Processing progress"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={progress.pct === null ? undefined : Math.round(progress.pct)}
                    >
                      <span style={progress.pct === null ? undefined : { width: `${progress.pct}%` }} />
                    </div>
                  </div>
                )}

                <div className="bgr-queue" role="list" aria-label="Image queue">
                  {items.map((item) => (
                    <div key={item.id} role="listitem" className={`bgr-thumb${item.id === activeId ? " is-active" : ""}`}>
                      <button type="button" className="bgr-thumb-select" onClick={() => setActiveId(item.id)} aria-label={`${item.name}, ${item.status}`} aria-current={item.id === activeId}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={item.url} alt="" />
                        <span className={`bgr-dot is-${item.status}`} aria-hidden="true" />
                      </button>
                      <button type="button" className="bgr-thumb-remove" onClick={() => removeItem(item.id)} aria-label={`Remove ${item.name}`}>×</button>
                    </div>
                  ))}
                  {items.length < MAX_ITEMS && (
                    <label className="bgr-thumb bgr-thumb-add">
                      <input className="bgr-sr" type="file" accept="image/*" multiple onChange={onFileInput} />
                      <span aria-hidden="true">+</span>
                      <span className="bgr-sr">Add more images</span>
                    </label>
                  )}
                </div>

                {notice && (
                  <p className={`bgr-notice is-${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>{notice.text}</p>
                )}
              </div>

              <aside className="bgr-panel" aria-label="Editing controls">
                <div className="bgr-actions">
                  {busy ? (
                    <button type="button" className="bgr-btn bgr-btn-wide" onClick={cancelProcessing}>Cancel processing</button>
                  ) : queuedCount > 0 ? (
                    <button type="button" className="bgr-btn bgr-btn-primary bgr-btn-wide" onClick={() => void processQueue()}>
                      {queuedCount > 1 ? `Remove background (${queuedCount} images)` : "Remove background"}
                    </button>
                  ) : errorCount > 0 ? (
                    <button type="button" className="bgr-btn bgr-btn-primary bgr-btn-wide" onClick={retryFailed}>
                      {errorCount > 1 ? `Retry ${errorCount} failed images` : "Retry failed image"}
                    </button>
                  ) : (
                    <button type="button" className="bgr-btn bgr-btn-primary bgr-btn-wide" disabled={!hasResult || exporting} onClick={() => void downloadActive()}>
                      {exporting ? "Preparing file" : downloadLabel}
                    </button>
                  )}
                  {(busy || queuedCount > 0 || errorCount > 0) && (
                    <button type="button" className="bgr-btn bgr-btn-wide" disabled={!hasResult || exporting} onClick={() => void downloadActive()}>
                      {exporting ? "Preparing file" : downloadLabel}
                    </button>
                  )}
                  <div className="bgr-actions-row">
                    <button type="button" className="bgr-btn" disabled={!hasResult || exporting} onClick={() => void copyActive()}>Copy PNG</button>
                    <button type="button" className="bgr-btn" disabled={doneCount < 2 || exporting} onClick={() => void downloadAll()}>
                      {doneCount > 1 ? `Download all (${doneCount})` : "Download all"}
                    </button>
                    {doneCount >= 2 && (
                      <button type="button" className="bgr-btn" disabled={exporting} onClick={() => void downloadAllAsZip()}>
                        Download ZIP
                      </button>
                    )}
                  </div>
                  <Toggle label="Start automatically after adding" checked={autoRun} onChange={setAutoRun} />
                </div>

                <section className="bgr-section">
                  <h3>Backdrop</h3>
                  <Segmented<Backdrop>
                    label="Backdrop type"
                    value={settings.bg}
                    onChange={(value) => patchSetting("bg", value)}
                    options={[
                      { value: "transparent", label: "None" },
                      { value: "color", label: "Color" },
                      { value: "blur", label: "Blur" },
                      { value: "image", label: "Image" },
                    ]}
                  />
                  {settings.bg === "color" && (
                    <div className="bgr-swatches">
                      {SWATCHES.map((swatch) => (
                        <button
                          key={swatch}
                          type="button"
                          className="bgr-swatch"
                          style={{ background: swatch }}
                          aria-label={`Use ${swatch}`}
                          aria-pressed={settings.color.toLowerCase() === swatch}
                          onClick={() => patchSetting("color", swatch)}
                        />
                      ))}
                      <label className="bgr-picker">
                        <span className="bgr-sr">Custom color</span>
                        <input type="color" value={settings.color} onChange={(event) => patchSetting("color", event.currentTarget.value)} />
                      </label>
                    </div>
                  )}
                  {settings.bg === "blur" && <Slider label="Blur strength" value={settings.blur} min={5} max={100} onChange={(value) => patchSetting("blur", value)} />}
                  {settings.bg === "image" && (
                    <div className="bgr-upload">
                      <label className="bgr-btn">
                        <input className="bgr-sr" type="file" accept="image/*" onChange={(event) => { const file = event.currentTarget.files?.[0]; event.currentTarget.value = ""; void chooseBackdropImage(file); }} />
                        {bgName ? "Change backdrop image" : "Choose backdrop image"}
                      </label>
                      {bgName ? <span className="bgr-muted bgr-ellipsis">{bgName}</span> : <span className="bgr-muted">Fills the frame and keeps its proportions.</span>}
                    </div>
                  )}
                </section>

                <section className="bgr-section">
                  <h3>Edge refinement</h3>
                  <Slider label="Softness" value={settings.feather} min={0} max={20} unit=" px" onChange={(value) => patchSetting("feather", value)} />
                  <Slider label="Sharpness" value={settings.sharpness} min={0} max={100} onChange={(value) => patchSetting("sharpness", value)} />
                  <Slider label="Shrink or grow" value={settings.shift} min={-50} max={50} onChange={(value) => patchSetting("shift", value)} />
                  <p className="bgr-muted">Raise sharpness for a crisper outline. Shrink removes leftover background halo, grow restores thin details such as hair.</p>
                </section>

                <section className="bgr-section">
                  <h3>Shadow</h3>
                  <Toggle label="Add a soft drop shadow" checked={settings.shadow} onChange={(value) => patchSetting("shadow", value)} />
                  {settings.shadow && <Slider label="Shadow strength" value={settings.shadowOpacity} min={5} max={80} unit="%" onChange={(value) => patchSetting("shadowOpacity", value)} />}
                </section>

                <section className="bgr-section">
                  <h3>Export</h3>
                  <Segmented<Format> label="File format" value={settings.format} onChange={(value) => patchSetting("format", value)} options={formatOptions} />
                  {settings.format !== "png" && <Slider label="Quality" value={settings.quality} min={50} max={100} unit="%" onChange={(value) => patchSetting("quality", value)} />}
                  {settings.format === "jpeg" && settings.bg !== "color" && <p className="bgr-muted">JPEG cannot store transparency, so the backdrop is filled with white.</p>}
                  <label className="bgr-field">
                    <span>Output size</span>
                    <select className="bgr-select" value={settings.size} onChange={(event) => patchSetting("size", Number(event.currentTarget.value))}>
                      <option value={0}>Original (up to {SOURCE_EDGE} px)</option>
                      <option value={2048}>Large, 2048 px</option>
                      <option value={1024}>Medium, 1024 px</option>
                      <option value={512}>Small, 512 px</option>
                    </select>
                  </label>
                  <Toggle label="Crop to the subject" checked={settings.crop} onChange={(value) => patchSetting("crop", value)} />
                  {settings.crop && <Slider label="Padding" value={settings.padding} min={0} max={30} unit="%" onChange={(value) => patchSetting("padding", value)} />}
                  <button type="button" className="bgr-btn bgr-btn-wide" onClick={() => { setSettings(DEFAULT_SETTINGS); setBgName(""); bgImageRef.current = null; setBgVersion((v) => v + 1); }}>
                    Reset adjustments
                  </button>
                </section>
              </aside>
            </div>
          )}
        </div>

        <p className="suite-muted">
          First use needs a network connection to download Transformers.js and the MODNet model (about 25 MB, cached afterwards). Inference runs in your browser and your photos are never sent to an image-processing server. Fine hair, glass and similar-colored edges may still need a manual touch-up, so use the edge controls above to fine-tune.
        </p>

        <style jsx global>{`
          .bgr{--accent:#ff5a1f;--accent-strong:#e64a14;--line:rgba(127,127,127,.28);--soft:rgba(127,127,127,.09);position:relative;display:grid;gap:16px}
          .bgr-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
          .bgr-muted{font-size:13px;line-height:1.5;opacity:.7;margin:0}
          .bgr-ellipsis{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}

          .bgr-drop-overlay{position:absolute;inset:-6px;z-index:40;display:grid;place-items:center;border-radius:18px;border:2px dashed var(--accent);background:rgba(255,90,31,.14);backdrop-filter:blur(3px);font-weight:700;font-size:17px;color:var(--accent-strong);pointer-events:none}

          .bgr-drop{display:grid;justify-items:center;gap:10px;padding:56px 24px;text-align:center;border:1.5px dashed var(--line);border-radius:18px;background:var(--soft);cursor:pointer;transition:border-color .15s,background .15s}
          .bgr-drop:hover,.bgr-drop:focus-within{border-color:var(--accent);background:rgba(255,90,31,.08)}
          .bgr-drop strong{font-size:18px}
          .bgr-drop-icon{display:grid;place-items:center;width:60px;height:60px;border-radius:50%;background:var(--accent);color:#fff}

          .bgr-main{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:18px;align-items:start}
          .bgr-left{display:grid;gap:14px;min-width:0}
          .bgr-toolbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
          .bgr-chips{display:flex;flex-wrap:wrap;gap:6px}
          .bgr-chip{padding:4px 10px;border-radius:99px;border:1px solid var(--line);font-size:12px;font-weight:600;opacity:.85}
          .bgr-zoom{display:flex;align-items:center;gap:4px}
          .bgr-zoom-value{min-width:58px;height:32px;padding:0 8px;border:1px solid var(--line);border-radius:8px;background:var(--soft);color:inherit;font:inherit;font-size:12px;font-weight:700;cursor:pointer}
          .bgr-refine-toolbar{display:grid;grid-template-columns:minmax(220px,.8fr) minmax(180px,1fr) auto;align-items:end;gap:12px;padding:10px;border:1px solid var(--line);border-radius:12px;background:var(--soft)}
          .bgr-refine-actions{display:flex;gap:8px;align-items:center}
          .bgr-stage-scroll{width:100%;overflow:auto;padding:2px}
          .bgr-stage.is-brushing{cursor:crosshair}

          .bgr-stage{position:relative;margin:0 auto;overflow:hidden;border-radius:14px;background:repeating-conic-gradient(#e6e8ec 0% 25%,#fff 0% 50%) 50%/20px 20px;box-shadow:0 0 0 1px var(--line);user-select:none;-webkit-user-select:none;touch-action:none;color:#111827}
          .bgr-layer{position:absolute;inset:0;display:block;width:100%;height:100%}
          .bgr-tag{position:absolute;top:10px;padding:3px 10px;border-radius:99px;background:rgba(17,24,39,.72);color:#fff;font-size:12px;font-weight:600;pointer-events:none}
          .bgr-tag-left{left:10px}
          .bgr-tag-right{right:10px}
          .bgr-split-line{position:absolute;top:0;bottom:0;width:2px;margin-left:-1px;background:#fff;box-shadow:0 0 0 1px rgba(0,0,0,.3);pointer-events:none}
          .bgr-split-knob{position:absolute;top:50%;display:grid;place-items:center;width:38px;height:38px;margin:-19px 0 0 -19px;border-radius:50%;background:#fff;color:var(--accent-strong);box-shadow:0 2px 10px rgba(0,0,0,.35);cursor:ew-resize}
          .bgr-split-knob:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
          .bgr-pill{position:absolute;left:50%;bottom:14px;display:flex;align-items:center;gap:10px;max-width:calc(100% - 28px);transform:translateX(-50%);padding:8px 14px;border-radius:99px;background:rgba(17,24,39,.85);color:#fff;font-size:13px;font-weight:600;pointer-events:none}
          .bgr-pill.is-error{background:#b91c1c}
          .bgr-spinner{flex:none;width:14px;height:14px;border-radius:50%;border:2px solid rgba(255,255,255,.35);border-top-color:#fff;animation:bgr-spin .8s linear infinite}
          .bgr-mask-warning{position:absolute;left:50%;top:50%;z-index:3;display:grid;gap:3px;width:min(280px,calc(100% - 32px));transform:translate(-50%,-50%);padding:10px 12px;border:1px solid rgba(230,74,20,.35);border-radius:10px;background:rgba(255,255,255,.94);box-shadow:0 8px 24px rgba(17,24,39,.16);color:#7c2d12;text-align:center;font-size:12px;pointer-events:none}
          .bgr-mask-warning strong{font-size:13px}

          .bgr-fileline{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 14px;margin:0;font-size:14px}
          .bgr-filename{font-weight:700;overflow-wrap:anywhere}

          .bgr-progress{display:grid;gap:8px;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:var(--soft)}
          .bgr-progress-head{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:14px;font-weight:600}
          .bgr-bar{height:8px;border-radius:99px;background:var(--line);overflow:hidden}
          .bgr-bar>span{display:block;height:100%;width:0;border-radius:inherit;background:var(--accent);transition:width .2s}
          .bgr-bar.is-indeterminate>span{width:35%;animation:bgr-slide 1.3s ease-in-out infinite}

          .bgr-queue{display:flex;flex-wrap:wrap;gap:10px}
          .bgr-thumb{position:relative;flex:none;width:68px;height:68px;border-radius:10px;overflow:hidden;box-shadow:0 0 0 1px var(--line)}
          .bgr-thumb.is-active{box-shadow:0 0 0 2px var(--accent)}
          .bgr-thumb-select{display:block;width:100%;height:100%;padding:0;border:0;background:var(--soft);cursor:pointer}
          .bgr-thumb-select:focus-visible,.bgr-thumb-remove:focus-visible{outline:3px solid var(--accent);outline-offset:-3px}
          .bgr-thumb img{display:block;width:100%;height:100%;object-fit:cover}
          .bgr-dot{position:absolute;left:5px;bottom:5px;width:11px;height:11px;border-radius:50%;border:2px solid #fff;background:#94a3b8}
          .bgr-dot.is-done{background:#10b981}
          .bgr-dot.is-processing{background:#f59e0b;animation:bgr-pulse 1s ease-in-out infinite}
          .bgr-dot.is-error{background:#ef4444}
          .bgr-thumb-remove{position:absolute;top:3px;right:3px;display:grid;place-items:center;width:20px;height:20px;padding:0;border:0;border-radius:50%;background:rgba(17,24,39,.75);color:#fff;font-size:15px;line-height:1;cursor:pointer}
          .bgr-thumb-add{display:grid;place-items:center;border:0;background:var(--soft);box-shadow:0 0 0 1px var(--line);font-size:26px;cursor:pointer}
          .bgr-thumb-add:hover,.bgr-thumb-add:focus-within{box-shadow:0 0 0 2px var(--accent)}

          .bgr-notice{margin:0;padding:10px 14px;border-radius:10px;font-size:14px;line-height:1.5;border:1px solid var(--line);background:var(--soft)}
          .bgr-notice.is-ok{border-color:rgba(16,185,129,.5);background:rgba(16,185,129,.1)}
          .bgr-notice.is-error{border-color:rgba(239,68,68,.55);background:rgba(239,68,68,.1)}

          .bgr-panel{display:grid;gap:14px;min-width:0}
          .bgr-actions{display:grid;gap:10px;padding:14px;border:1px solid var(--line);border-radius:14px;background:var(--soft)}
          .bgr-actions-row{display:grid;grid-template-columns:1fr 1fr;gap:10px}
          .bgr-section{display:grid;gap:12px;padding:14px;border:1px solid var(--line);border-radius:14px}
          .bgr-section h3{margin:0;font-size:15px;font-weight:700}

          .bgr-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:40px;padding:0 14px;border:1px solid var(--line);border-radius:10px;background:transparent;color:inherit;font:inherit;font-size:14px;font-weight:600;cursor:pointer;transition:background .15s,border-color .15s}
          .bgr-btn:hover:not(:disabled){background:var(--soft);border-color:rgba(127,127,127,.5)}
          .bgr-btn:disabled{opacity:.45;cursor:not-allowed}
          .bgr-btn:focus-visible,.bgr-seg button:focus-visible,.bgr-swatch:focus-visible,.bgr-switch:focus-visible,.bgr-drop:focus-within{outline:3px solid var(--accent);outline-offset:2px}
          .bgr-btn-primary{border-color:transparent;background:var(--accent);color:#fff}
          .bgr-btn-primary:hover:not(:disabled){background:var(--accent-strong);border-color:transparent}
          .bgr-btn-wide{width:100%}
          .bgr-btn-small{min-height:32px;padding:0 12px;font-size:13px}

          .bgr-seg{display:inline-grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:3px;padding:3px;border-radius:10px;background:var(--soft);box-shadow:inset 0 0 0 1px var(--line)}
          .bgr-seg button{min-height:32px;padding:0 12px;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;font-size:13px;font-weight:600;cursor:pointer;opacity:.75}
          .bgr-seg button:hover{opacity:1}
          .bgr-seg button[aria-pressed="true"]{background:var(--accent);color:#fff;opacity:1}

          .bgr-slider{display:grid;gap:6px;font-size:14px}
          .bgr-slider-head{display:flex;justify-content:space-between;gap:10px;font-weight:600}
          .bgr-slider-head output{font-weight:500;opacity:.7;font-variant-numeric:tabular-nums}
          .bgr-range{width:100%;margin:0;accent-color:var(--accent);cursor:pointer}

          .bgr-toggle{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:14px;font-weight:600}
          .bgr-switch{position:relative;flex:none;width:42px;height:24px;padding:0;border:0;border-radius:99px;background:rgba(127,127,127,.4);cursor:pointer;transition:background .15s}
          .bgr-switch span{position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.35);transition:transform .15s}
          .bgr-switch[aria-checked="true"]{background:var(--accent)}
          .bgr-switch[aria-checked="true"] span{transform:translateX(18px)}

          .bgr-swatches{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
          .bgr-swatch{width:28px;height:28px;padding:0;border:0;border-radius:50%;box-shadow:0 0 0 1px var(--line);cursor:pointer}
          .bgr-swatch[aria-pressed="true"]{box-shadow:0 0 0 2px var(--accent)}
          .bgr-picker{display:inline-flex}
          .bgr-picker input{width:34px;height:28px;padding:0;border:0;border-radius:8px;background:transparent;cursor:pointer}
          .bgr-upload{display:grid;gap:8px;justify-items:start}

          .bgr-field{display:grid;gap:6px;font-size:14px;font-weight:600}
          .bgr-select{width:100%;min-height:40px;padding:0 10px;border:1px solid var(--line);border-radius:10px;background:transparent;color:inherit;font:inherit;font-size:14px;font-weight:500}

          @keyframes bgr-spin{to{transform:rotate(360deg)}}
          @keyframes bgr-slide{0%{transform:translateX(-100%)}100%{transform:translateX(290%)}}
          @keyframes bgr-pulse{0%,100%{opacity:1}50%{opacity:.4}}
          @media (prefers-reduced-motion:reduce){.bgr-spinner,.bgr-dot.is-processing,.bgr-bar.is-indeterminate>span{animation:none}.bgr-bar.is-indeterminate>span{width:100%;opacity:.5}.bgr *{transition:none!important}}
          @media (max-width:960px){.bgr-main{grid-template-columns:minmax(0,1fr)}}
          @media (max-width:960px){.bgr-refine-toolbar{grid-template-columns:minmax(0,1fr) minmax(160px,1fr);}.bgr-refine-actions{grid-column:1/-1}}
          @media (max-width:520px){.bgr-actions-row{grid-template-columns:1fr}.bgr-toolbar{align-items:flex-start}.bgr-refine-toolbar{grid-template-columns:1fr}}
        `}</style>
      </div>
    </ToolShell>
  );
}