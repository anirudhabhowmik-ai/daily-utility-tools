"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Fmt = "jpg" | "png" | "webp";
type ResizeMode = "original" | "longest" | "percent" | "box";
type Pos = "br" | "bl" | "tr" | "tl" | "center";
type Status = "queued" | "working" | "done" | "error";

type Settings = {
  format: Fmt;
  quality: number;
  targetKB: number;
  resizeMode: ResizeMode;
  longest: number;
  percent: number;
  boxW: number;
  boxH: number;
  rotate: 0 | 90 | 180 | 270;
  flip: boolean;
  brightness: number;
  contrast: number;
  saturation: number;
  gray: boolean;
  bg: string;
  wmText: string;
  wmPos: Pos;
  wmOpacity: number;
  wmSize: number;
  template: string;
  allFrames: boolean;
};

type Output = {
  id: string;
  name: string;
  blob: Blob;
  url: string;
  size: number;
  w: number;
  h: number;
  note?: string;
};

type Item = {
  id: string;
  file: File;
  kind: "heic" | "image";
  status: Status;
  error?: string;
  outputs: Output[];
  sig?: string;
  ms?: number;
};

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const STORAGE_KEY = "toolsab-heic-converter-v1";
const MAX_FILES = 200;
const MIME: Record<Fmt, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };
const BRANDS = ["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"];

const DEFAULTS: Settings = {
  format: "jpg",
  quality: 90,
  targetKB: 0,
  resizeMode: "original",
  longest: 1920,
  percent: 50,
  boxW: 1920,
  boxH: 1080,
  rotate: 0,
  flip: false,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  gray: false,
  bg: "#ffffff",
  wmText: "",
  wmPos: "br",
  wmOpacity: 70,
  wmSize: 4,
  template: "{name}",
  allFrames: false,
};

const PRESETS: { id: string; label: string; hint: string; apply: Partial<Settings> }[] = [
  { id: "max", label: "Max quality", hint: "Original size, 100%", apply: { format: "jpg", quality: 100, resizeMode: "original", targetKB: 0 } },
  { id: "web", label: "Web", hint: "1920 px, 82%", apply: { format: "jpg", quality: 82, resizeMode: "longest", longest: 1920, targetKB: 0 } },
  { id: "social", label: "Social", hint: "1080 px, 85%", apply: { format: "jpg", quality: 85, resizeMode: "longest", longest: 1080, targetKB: 0 } },
  { id: "email", label: "Email", hint: "1280 px, under 500 KB", apply: { format: "jpg", quality: 80, resizeMode: "longest", longest: 1280, targetKB: 500 } },
  { id: "png", label: "Lossless PNG", hint: "Original size", apply: { format: "png", resizeMode: "original", targetKB: 0 } },
];

const POSITIONS: { id: Pos; label: string }[] = [
  { id: "tl", label: "Top left" },
  { id: "tr", label: "Top right" },
  { id: "center", label: "Center" },
  { id: "bl", label: "Bottom left" },
  { id: "br", label: "Bottom right" },
];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const uid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function fmtTime(ms: number) {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

function errText(e: unknown) {
  return e instanceof Error && e.message ? e.message : "Unknown error";
}

function sanitizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const D = DEFAULTS;
  const num = (k: keyof Settings, min: number, max: number) =>
    typeof r[k] === "number" && Number.isFinite(r[k] as number) ? clamp(r[k] as number, min, max) : (D[k] as number);
  const pick = <T extends string | number>(k: keyof Settings, list: readonly T[]): T => (list.includes(r[k] as T) ? (r[k] as T) : (D[k] as unknown as T));
  const bool = (k: keyof Settings) => (typeof r[k] === "boolean" ? (r[k] as boolean) : (D[k] as boolean));
  return {
    format: pick("format", ["jpg", "png", "webp"] as Fmt[]),
    quality: num("quality", 30, 100),
    targetKB: num("targetKB", 0, 20000),
    resizeMode: pick("resizeMode", ["original", "longest", "percent", "box"] as ResizeMode[]),
    longest: num("longest", 16, 16000),
    percent: num("percent", 5, 100),
    boxW: num("boxW", 0, 16000),
    boxH: num("boxH", 0, 16000),
    rotate: pick("rotate", [0, 90, 180, 270] as const),
    flip: bool("flip"),
    brightness: num("brightness", 50, 150),
    contrast: num("contrast", 50, 150),
    saturation: num("saturation", 0, 200),
    gray: bool("gray"),
    bg: typeof r.bg === "string" && /^#[0-9a-fA-F]{6}$/.test(r.bg) ? r.bg : D.bg,
    wmText: typeof r.wmText === "string" ? r.wmText.slice(0, 60) : "",
    wmPos: pick("wmPos", ["br", "bl", "tr", "tl", "center"] as Pos[]),
    wmOpacity: num("wmOpacity", 10, 100),
    wmSize: num("wmSize", 2, 12),
    template: typeof r.template === "string" && r.template.trim() ? r.template.slice(0, 80) : D.template,
    allFrames: bool("allFrames"),
  };
}

async function sniffHeic(file: File) {
  try {
    const buf = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const tag = String.fromCharCode(buf[4], buf[5], buf[6], buf[7]);
    const brand = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]);
    return tag === "ftyp" && BRANDS.includes(brand);
  } catch {
    return false;
  }
}

async function classify(file: File): Promise<"heic" | "image" | null> {
  if (/\.(heic|heif)$/i.test(file.name) || /image\/hei[cf]/i.test(file.type)) return "heic";
  if (await sniffHeic(file)) return "heic";
  if (file.type.startsWith("image/") || /\.(jpe?g|png|webp|avif|gif|bmp)$/i.test(file.name)) return "image";
  return null;
}

type Bitmap = { src: CanvasImageSource; w: number; h: number; close: () => void };

async function loadBitmap(blob: Blob): Promise<Bitmap> {
  if (typeof createImageBitmap === "function") {
    try {
      const b = await createImageBitmap(blob, { imageOrientation: "from-image" } as unknown as ImageBitmapOptions);
      return { src: b, w: b.width, h: b.height, close: () => b.close() };
    } catch {
      /* fall through to <img> decoding */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toBlobAsync(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The browser could not encode this image."))), type, quality);
  });
}

function adjustPixels(ctx: CanvasRenderingContext2D, w: number, h: number, s: Settings) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const bf = s.brightness / 100;
  const cf = s.contrast / 100;
  const sf = s.gray ? 0 : s.saturation / 100;
  for (let i = 0; i < d.length; i += 4) {
    let r = d[i] * bf;
    let g = d[i + 1] * bf;
    let b = d[i + 2] * bf;
    r = (r - 128) * cf + 128;
    g = (g - 128) * cf + 128;
    b = (b - 128) * cf + 128;
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    d[i] = clamp(l + (r - l) * sf, 0, 255);
    d[i + 1] = clamp(l + (g - l) * sf, 0, 255);
    d[i + 2] = clamp(l + (b - l) * sf, 0, 255);
  }
  ctx.putImageData(img, 0, 0);
}

function isAppleWebkit() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/.test(ua) || (/Safari/.test(ua) && !/Chrome|Chromium|Android/.test(ua));
}

async function renderBlob(src: Blob, s: Settings): Promise<{ blob: Blob; w: number; h: number; note?: string }> {
  const bmp = await loadBitmap(src);
  try {
    const sw = bmp.w;
    const sh = bmp.h;
    const swap = s.rotate === 90 || s.rotate === 270;
    const rw = swap ? sh : sw;
    const rh = swap ? sw : sh;

    let scale = 1;
    if (s.resizeMode === "longest") scale = Math.min(1, s.longest / Math.max(rw, rh));
    else if (s.resizeMode === "percent") scale = s.percent / 100;
    else if (s.resizeMode === "box") {
      const bw = s.boxW > 0 ? s.boxW : Infinity;
      const bh = s.boxH > 0 ? s.boxH : Infinity;
      scale = Math.min(1, bw / rw, bh / rh);
    }

    const notes: string[] = [];
    const maxPixels = isAppleWebkit() ? 16_000_000 : 120_000_000;
    const px = rw * rh * scale * scale;
    if (px > maxPixels) {
      scale *= Math.sqrt(maxPixels / px);
      notes.push("Scaled down to fit this browser's canvas limit.");
    }

    const cw = Math.max(1, Math.round(rw * scale));
    const ch = Math.max(1, Math.round(rh * scale));
    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d", { willReadFrequently: false });
    if (!ctx) throw new Error("Canvas is not available in this browser.");

    if (s.format === "jpg") {
      ctx.fillStyle = s.bg;
      ctx.fillRect(0, 0, cw, ch);
    }

    const hasAdjust = s.brightness !== 100 || s.contrast !== 100 || s.saturation !== 100 || s.gray;
    const nativeFilter = typeof (ctx as unknown as { filter?: unknown }).filter === "string";
    if (hasAdjust && nativeFilter) {
      (ctx as unknown as { filter: string }).filter = `brightness(${s.brightness}%) contrast(${s.contrast}%) saturate(${s.saturation}%) grayscale(${s.gray ? 100 : 0}%)`;
    }

    ctx.save();
    ctx.translate(cw / 2, ch / 2);
    ctx.rotate((s.rotate * Math.PI) / 180);
    if (s.flip) ctx.scale(-1, 1);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp.src, (-sw * scale) / 2, (-sh * scale) / 2, sw * scale, sh * scale);
    ctx.restore();
    if (nativeFilter) (ctx as unknown as { filter: string }).filter = "none";
    if (hasAdjust && !nativeFilter) adjustPixels(ctx, cw, ch, s);

    const mark = s.wmText.trim();
    if (mark) {
      const fs = Math.max(12, Math.round((Math.min(cw, ch) * s.wmSize) / 100));
      const m = fs * 0.8;
      ctx.save();
      ctx.globalAlpha = s.wmOpacity / 100;
      ctx.font = `600 ${fs}px Arial, Helvetica, sans-serif`;
      ctx.fillStyle = "#ffffff";
      ctx.shadowColor = "rgba(0,0,0,0.55)";
      ctx.shadowBlur = fs * 0.25;
      ctx.textBaseline = "middle";
      let x = cw / 2;
      let y = ch / 2;
      ctx.textAlign = "center";
      if (s.wmPos !== "center") {
        const left = s.wmPos === "tl" || s.wmPos === "bl";
        const top = s.wmPos === "tl" || s.wmPos === "tr";
        ctx.textAlign = left ? "left" : "right";
        x = left ? m : cw - m;
        y = top ? m + fs / 2 : ch - m - fs / 2;
      }
      ctx.fillText(mark, x, y, cw - m * 2);
      ctx.restore();
    }

    const mime = MIME[s.format];
    let blob: Blob;
    if (s.format === "png") {
      blob = await toBlobAsync(canvas, mime);
    } else if (s.targetKB > 0) {
      const target = s.targetKB * 1024;
      let lo = 0.2;
      let hi = 0.95;
      let best: Blob | null = null;
      for (let i = 0; i < 7; i++) {
        const mid = (lo + hi) / 2;
        const b = await toBlobAsync(canvas, mime, mid);
        if (b.size <= target) {
          best = b;
          lo = mid;
        } else {
          hi = mid;
        }
      }
      blob = best ?? (await toBlobAsync(canvas, mime, 0.2));
      if (blob.size > target) notes.push(`Couldn't reach ${s.targetKB} KB. Try a smaller size.`);
    } else {
      blob = await toBlobAsync(canvas, mime, s.quality / 100);
    }

    if (blob.type !== mime) throw new Error(`This browser can't encode ${s.format.toUpperCase()}. Choose another format.`);
    return { blob, w: cw, h: ch, note: notes.join(" ") || undefined };
  } finally {
    bmp.close();
  }
}

function canDirect(s: Settings, kind: Item["kind"]) {
  return (
    kind === "heic" &&
    s.format === "jpg" &&
    s.rotate === 0 &&
    !s.flip &&
    s.resizeMode === "original" &&
    s.brightness === 100 &&
    s.contrast === 100 &&
    s.saturation === 100 &&
    !s.gray &&
    !s.wmText.trim() &&
    s.targetKB === 0
  );
}

/* ------------------------------------------------------------------ */
/* Small UI pieces                                                     */
/* ------------------------------------------------------------------ */

function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: { id: T; label: string; disabled?: boolean }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="hc-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button type="button" key={String(o.id)} disabled={o.disabled} aria-pressed={value === o.id} className={value === o.id ? "on" : ""} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Range({ label, value, min, max, step = 1, unit = "", disabled, onChange }: { label: string; value: number; min: number; max: number; step?: number; unit?: string; disabled?: boolean; onChange: (v: number) => void }) {
  return (
    <label className={`hc-range ${disabled ? "off" : ""}`}>
      <span>
        {label}
        <b>
          {value}
          {unit}
        </b>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function NumberField({ label, value, min, max, onChange, suffix }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void; suffix?: string }) {
  return (
    <label className="hc-num">
      <span>{label}</span>
      <div>
        <input type="number" min={min} max={max} value={value} onChange={(e) => onChange(clamp(Number(e.target.value) || 0, min, max))} />
        {suffix && <em>{suffix}</em>}
      </div>
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Main component                                                      */
/* ------------------------------------------------------------------ */

export default function HEICToJPGConverter() {
  const [items, setItems] = useState<Item[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [hydrated, setHydrated] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, current: "" });
  const [zipPct, setZipPct] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [webpOk, setWebpOk] = useState(true);
  const [notice, setNotice] = useState("");
  const [toast, setToast] = useState("");
  const [view, setView] = useState<{ out: Output; src: string; srcSize: number } | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef(false);
  const itemsRef = useRef<Item[]>([]);
  const toastTimer = useRef<number | undefined>(undefined);
  itemsRef.current = items;

  const sig = useMemo(() => JSON.stringify(settings), [settings]);
  const patch = (p: Partial<Settings>) => setSettings((prev) => ({ ...prev, ...p }));

  /* ---- lifecycle ---- */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) setSettings(sanitizeSettings(JSON.parse(raw)));
    } catch {
      /* ignore corrupt or unavailable storage */
    }
    try {
      const c = document.createElement("canvas");
      c.width = 2;
      c.height = 2;
      setWebpOk(c.toDataURL("image/webp").startsWith("data:image/webp"));
    } catch {
      setWebpOk(false);
    }
    setHydrated(true);
    return () => {
      itemsRef.current.forEach((it) => it.outputs.forEach((o) => URL.revokeObjectURL(o.url)));
      window.clearTimeout(toastTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
      } catch {
        /* ignore */
      }
    }, 300);
    return () => window.clearTimeout(t);
  }, [settings, hydrated]);

  useEffect(() => {
    if (!webpOk && settings.format === "webp") patch({ format: "jpg" });
  }, [webpOk, settings.format]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = e.clipboardData?.files;
      if (files && files.length) {
        e.preventDefault();
        void addFiles(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!view) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setView(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [view]);

  function say(msg: string) {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2800);
  }

  /* ---- adding / removing ---- */
  async function addFiles(list: FileList | File[] | null) {
    if (!list) return;
    const incoming = Array.from(list);
    if (!incoming.length) return;
    const known = new Set(itemsRef.current.map((i) => `${i.file.name}|${i.file.size}|${i.file.lastModified}`));
    const fresh: Item[] = [];
    let skipped = 0;
    let dupes = 0;
    for (const file of incoming) {
      const key = `${file.name}|${file.size}|${file.lastModified}`;
      if (known.has(key)) {
        dupes++;
        continue;
      }
      const kind = await classify(file);
      if (!kind) {
        skipped++;
        continue;
      }
      known.add(key);
      fresh.push({ id: uid(), file, kind, status: "queued", outputs: [] });
    }
    const room = MAX_FILES - itemsRef.current.length;
    const accepted = fresh.slice(0, Math.max(0, room));
    if (accepted.length) setItems((prev) => [...prev, ...accepted]);
    const parts: string[] = [];
    if (skipped) parts.push(`${skipped} unsupported file(s) skipped`);
    if (dupes) parts.push(`${dupes} duplicate(s) ignored`);
    if (fresh.length > accepted.length) parts.push(`limit is ${MAX_FILES} files`);
    setNotice(parts.length ? `${parts.join(" · ")}.` : "");
  }

  function revokeOutputs(it?: Item) {
    it?.outputs.forEach((o) => URL.revokeObjectURL(o.url));
  }

  function removeItem(id: string) {
    revokeOutputs(itemsRef.current.find((i) => i.id === id));
    setItems((prev) => prev.filter((i) => i.id !== id));
  }

  function clearAll() {
    if (running) return;
    itemsRef.current.forEach(revokeOutputs);
    setItems([]);
    setNotice("");
    setProgress({ done: 0, total: 0, current: "" });
  }

  function clearDone() {
    if (running) return;
    itemsRef.current.filter((i) => i.status === "done").forEach(revokeOutputs);
    setItems((prev) => prev.filter((i) => i.status !== "done"));
  }

  function reset() {
    cancelRef.current = true;
    clearAll();
    setSettings(DEFAULTS);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    if (inputRef.current) inputRef.current.value = "";
  }

  /* ---- conversion ---- */
  const isPending = (i: Item) => i.status === "queued" || i.status === "error" || (i.status === "done" && i.sig !== sig);
  const pending = items.filter(isPending);
  const outdated = items.filter((i) => i.status === "done" && i.sig !== sig).length;

  function update(id: string, p: Partial<Item>) {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, ...p } : i)));
  }

  function buildName(file: File, index: number, s: Settings, frame: number, frames: number, w: number, h: number) {
    const base = file.name.replace(/\.[^.]+$/, "");
    const today = new Date().toISOString().slice(0, 10);
    let n = (s.template || "{name}")
      .replace(/\{name\}/g, base)
      .replace(/\{n\}/g, String(index + 1).padStart(2, "0"))
      .replace(/\{date\}/g, today)
      .replace(/\{size\}/g, `${w}x${h}`)
      .replace(/[\\/:*?"<>|]+/g, "-")
      .trim();
    if (!n) n = base;
    if (frames > 1) n += `-${frame + 1}`;
    return `${n}.${s.format}`;
  }

  async function processItem(it: Item, index: number, s: Settings): Promise<Output[]> {
    let blobs: Blob[] = [];
    let direct = false;

    if (it.kind === "heic") {
      direct = canDirect(s, it.kind);
      try {
        const heic2any = (await import("heic2any")).default as unknown as (o: Record<string, unknown>) => Promise<Blob | Blob[]>;
        const out = await heic2any({
          blob: it.file,
          toType: direct ? "image/jpeg" : "image/png",
          quality: direct ? s.quality / 100 : undefined,
          multiple: s.allFrames,
        });
        blobs = Array.isArray(out) ? out : [out];
      } catch (e) {
        // Some files are named .heic but are already readable images. Fall back to the browser decoder.
        try {
          const probe = await loadBitmap(it.file);
          probe.close();
          blobs = [it.file];
          direct = false;
        } catch {
          const msg = errText(e);
          throw new Error(/ERR_LIBHEIF|format not supported|not supported/i.test(msg) ? "This HEIC uses an encoding the converter can't read." : `Could not decode this file. ${msg}`);
        }
      }
    } else {
      blobs = [it.file];
    }

    if (!blobs.length || !blobs.every((b) => b instanceof Blob)) throw new Error("The converter returned no image.");

    const outputs: Output[] = [];
    for (let f = 0; f < blobs.length; f++) {
      let blob: Blob;
      let w: number;
      let h: number;
      let note: string | undefined;
      if (direct) {
        blob = blobs[f];
        const bm = await loadBitmap(blob);
        w = bm.w;
        h = bm.h;
        bm.close();
      } else {
        const r = await renderBlob(blobs[f], s);
        blob = r.blob;
        w = r.w;
        h = r.h;
        note = r.note;
      }
      outputs.push({ id: uid(), name: buildName(it.file, index, s, f, blobs.length, w, h), blob, url: URL.createObjectURL(blob), size: blob.size, w, h, note });
    }
    return outputs;
  }

  async function run() {
    if (running) return;
    const targets = itemsRef.current.filter(isPending);
    if (!targets.length) return;
    const s = settings;
    const sigNow = sig;
    cancelRef.current = false;
    setRunning(true);
    setNotice("");
    setProgress({ done: 0, total: targets.length, current: "" });
    let ok = 0;
    let failed = 0;

    for (let k = 0; k < targets.length; k++) {
      if (cancelRef.current) break;
      const it = targets[k];
      setProgress({ done: k, total: targets.length, current: it.file.name });
      update(it.id, { status: "working", error: undefined });
      await new Promise((r) => window.setTimeout(r, 20));
      const t0 = performance.now();
      try {
        const index = itemsRef.current.findIndex((x) => x.id === it.id);
        const outs = await processItem(it, index < 0 ? k : index, s);
        revokeOutputs(itemsRef.current.find((x) => x.id === it.id));
        update(it.id, { status: "done", outputs: outs, sig: sigNow, ms: performance.now() - t0 });
        ok++;
      } catch (e) {
        update(it.id, { status: "error", error: errText(e) });
        failed++;
      }
    }

    setProgress((p) => ({ ...p, done: targets.length, current: "" }));
    setRunning(false);
    say(cancelRef.current ? "Conversion stopped." : failed ? `${ok} converted, ${failed} failed.` : `${ok} image(s) converted.`);
  }

  function cancel() {
    cancelRef.current = true;
    say("Stopping after the current image...");
  }

  /* ---- downloads ---- */
  function saveBlob(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  const doneOutputs = items.filter((i) => i.status === "done").flatMap((i) => i.outputs);

  async function downloadZip() {
    if (!doneOutputs.length || zipPct !== null) return;
    setZipPct(0);
    try {
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      const used = new Set<string>();
      for (const o of doneOutputs) {
        let name = o.name;
        if (used.has(name.toLowerCase())) {
          const dot = name.lastIndexOf(".");
          const base = name.slice(0, dot);
          const ext = name.slice(dot);
          let i = 2;
          while (used.has(`${base}-${i}${ext}`.toLowerCase())) i++;
          name = `${base}-${i}${ext}`;
        }
        used.add(name.toLowerCase());
        zip.file(name, o.blob);
      }
      const blob = await zip.generateAsync({ type: "blob", compression: "STORE" }, (m) => setZipPct(Math.round(m.percent)));
      saveBlob(blob, `toolsab-${settings.format}-images.zip`);
      say("ZIP download started.");
    } catch {
      say("Couldn't create the ZIP. Download the images one by one.");
    } finally {
      setZipPct(null);
    }
  }

  /* ---- derived ---- */
  const doneCount = items.filter((i) => i.status === "done").length;
  const errorCount = items.filter((i) => i.status === "error").length;
  const totalIn = items.filter((i) => i.status === "done").reduce((s, i) => s + i.file.size, 0);
  const totalOut = doneOutputs.reduce((s, o) => s + o.size, 0);
  const totalMs = items.reduce((s, i) => s + (i.ms ?? 0), 0);
  const pct = progress.total ? Math.round(((progress.done + (running ? 0.4 : 0)) / progress.total) * 100) : 0;
  const exampleName = `${(settings.template || "{name}").replace(/\{name\}/g, "IMG_1234").replace(/\{n\}/g, "01").replace(/\{date\}/g, new Date().toISOString().slice(0, 10)).replace(/\{size\}/g, "4032x3024").replace(/[\\/:*?"<>|]+/g, "-")}.${settings.format}`;
  const adjustActive = settings.brightness !== 100 || settings.contrast !== 100 || settings.saturation !== 100 || settings.gray;

  return (
    <ToolShell title="HEIC to JPG Converter" onReset={reset} wide>
      <div className="hc">
        <header className="hc-hero">
          <div>
            <h2>Convert HEIC photos to JPG, PNG or WebP</h2>
            <p>Resize, compress, rotate, adjust and watermark in one pass. Everything runs in your browser, so your photos never leave your device.</p>
          </div>
          <div className="hc-chips">
            <span>Private</span>
            <span>Batch up to {MAX_FILES}</span>
            <span>No upload</span>
          </div>
        </header>

        <div className="hc-layout">
          {/* ---------------- main column ---------------- */}
          <div className="hc-main">
            <label
              className={`hc-drop ${dragging ? "drag" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                void addFiles(e.dataTransfer.files);
              }}
            >
              <span className="hc-drop-icon">↑</span>
              <strong>Drop HEIC, HEIF, JPG, PNG or WebP files here</strong>
              <small>Click to browse, drag and drop, or paste from your clipboard</small>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept=".heic,.heif,image/heic,image/heif,image/*"
                hidden
                onChange={(e) => {
                  void addFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </label>

            {notice && <div className="hc-alert">{notice}</div>}

            {items.length > 0 && (
              <>
                <div className="hc-bar">
                  <div className="hc-stats">
                    <div><b>{items.length}</b><span>files</span></div>
                    <div><b>{doneCount}</b><span>converted</span></div>
                    {errorCount > 0 && <div className="bad"><b>{errorCount}</b><span>failed</span></div>}
                    {doneCount > 0 && <div><b>{fmtSize(totalOut)}</b><span>output (from {fmtSize(totalIn)})</span></div>}
                    {doneCount > 0 && <div><b>{fmtTime(totalMs)}</b><span>total time</span></div>}
                  </div>
                  <div className="hc-bar-actions">
                    {running ? (
                      <button type="button" className="hc-btn" onClick={cancel}>Stop</button>
                    ) : (
                      <button type="button" className="hc-btn primary" disabled={!pending.length} onClick={run}>
                        {pending.length ? `Convert ${pending.length} file${pending.length > 1 ? "s" : ""}` : "All converted"}
                      </button>
                    )}
                    <button type="button" className="hc-btn" disabled={!doneOutputs.length || zipPct !== null} onClick={downloadZip}>
                      {zipPct !== null ? `Zipping ${zipPct}%` : `Download ZIP (${doneOutputs.length})`}
                    </button>
                  </div>
                </div>

                {outdated > 0 && !running && (
                  <div className="hc-alert info">
                    Settings changed since {outdated} file{outdated > 1 ? "s were" : " was"} converted. Press Convert to apply the new settings.
                  </div>
                )}

                {(running || (progress.total > 0 && progress.done < progress.total)) && (
                  <div className="hc-progress">
                    <div>
                      <strong>{progress.current ? `Converting ${progress.current}` : "Working..."}</strong>
                      <span>{progress.done}/{progress.total}</span>
                    </div>
                    <i><b style={{ width: `${pct}%` }} /></i>
                  </div>
                )}

                <div className="hc-list-head">
                  <h3>Your files</h3>
                  <div>
                    <button type="button" className="hc-link" disabled={running || !doneCount} onClick={clearDone}>Clear converted</button>
                    <button type="button" className="hc-link danger" disabled={running} onClick={clearAll}>Clear all</button>
                  </div>
                </div>

                <div className="hc-list">
                  {items.map((it) => {
                    const stale = it.status === "done" && it.sig !== sig;
                    return (
                      <article className={`hc-item ${it.status}`} key={it.id}>
                        <div className="hc-item-top">
                          <span className="hc-badge">{it.kind === "heic" ? "HEIC" : (it.file.name.split(".").pop() || "IMG").slice(0, 4).toUpperCase()}</span>
                          <div className="hc-item-info">
                            <strong title={it.file.name}>{it.file.name}</strong>
                            <span>
                              {fmtSize(it.file.size)}
                              {it.ms ? ` · ${fmtTime(it.ms)}` : ""}
                            </span>
                          </div>
                          <span className={`hc-status ${stale ? "stale" : it.status}`}>
                            {stale ? "Outdated" : it.status === "working" ? "Converting" : it.status === "done" ? "Done" : it.status === "error" ? "Failed" : "Ready"}
                          </span>
                          <button type="button" className="hc-x" disabled={it.status === "working"} onClick={() => removeItem(it.id)} aria-label={`Remove ${it.file.name}`}>×</button>
                        </div>

                        {it.status === "working" && <div className="hc-working"><i /></div>}
                        {it.status === "error" && <p className="hc-item-error">{it.error}</p>}

                        {it.outputs.length > 0 && (
                          <div className="hc-outs">
                            {it.outputs.map((o) => {
                              const delta = it.outputs.length === 1 ? ((o.size - it.file.size) / it.file.size) * 100 : null;
                              return (
                                <div className="hc-out" key={o.id}>
                                  <button type="button" className="hc-thumb" onClick={() => setView({ out: o, src: it.file.name, srcSize: it.file.size })} aria-label={`Preview ${o.name}`}>
                                    <img src={o.url} alt={o.name} />
                                  </button>
                                  <div className="hc-out-info">
                                    <strong title={o.name}>{o.name}</strong>
                                    <span>
                                      {o.w} × {o.h} · {fmtSize(o.size)}
                                      {delta !== null && Number.isFinite(delta) && <em className={delta > 0 ? "up" : "down"}>{delta > 0 ? "+" : ""}{delta.toFixed(0)}%</em>}
                                    </span>
                                    {o.note && <small>{o.note}</small>}
                                  </div>
                                  <button type="button" className="hc-btn small" onClick={() => saveBlob(o.blob, o.name)}>Download</button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              </>
            )}

            {items.length === 0 && (
              <div className="hc-empty">
                <h3>What you can do here</h3>
                <ul>
                  <li>Convert iPhone HEIC photos to JPG, PNG or WebP</li>
                  <li>Shrink to a target file size, or resize by pixels or percent</li>
                  <li>Rotate, flip, adjust colors and add a text watermark</li>
                  <li>Rename in bulk and download everything as a ZIP</li>
                </ul>
              </div>
            )}

            <p className="hc-note">
              Converted files contain only the picture, so camera details and GPS location from the original are not carried over. Very large photos use a lot of memory; on phones, convert them in smaller batches.
            </p>
          </div>

          {/* ---------------- settings ---------------- */}
          <aside className="hc-side" aria-label="Conversion settings">
            <div className="hc-side-head">
              <h3>Settings</h3>
              <button type="button" className="hc-link" onClick={() => setSettings(DEFAULTS)}>Reset</button>
            </div>

            <div className="hc-presets">
              {PRESETS.map((p) => (
                <button type="button" key={p.id} onClick={() => patch(p.apply)} title={p.hint}>
                  {p.label}
                  <small>{p.hint}</small>
                </button>
              ))}
            </div>

            <details open className="hc-group">
              <summary>Output</summary>
              <div className="hc-group-body">
                <div className="hc-label">Format</div>
                <Seg label="Output format" value={settings.format} onChange={(v) => patch({ format: v })} options={[{ id: "jpg", label: "JPG" }, { id: "png", label: "PNG" }, { id: "webp", label: "WebP", disabled: !webpOk }]} />
                {!webpOk && <p className="hc-hint">WebP output isn't supported by this browser.</p>}

                <Range label="Quality" value={settings.quality} min={30} max={100} unit="%" disabled={settings.format === "png" || settings.targetKB > 0} onChange={(v) => patch({ quality: v })} />
                {settings.format === "png" && <p className="hc-hint">PNG is lossless, so quality doesn't apply.</p>}

                {settings.format !== "png" && (
                  <NumberField label="Target size (0 = off)" value={settings.targetKB} min={0} max={20000} suffix="KB" onChange={(v) => patch({ targetKB: v })} />
                )}

                {settings.format === "jpg" && (
                  <label className="hc-color">
                    <span>Background for transparent areas</span>
                    <input type="color" value={settings.bg} onChange={(e) => patch({ bg: e.target.value })} />
                  </label>
                )}

                <label className="hc-switch">
                  <input type="checkbox" checked={settings.allFrames} onChange={(e) => patch({ allFrames: e.target.checked })} />
                  <span />
                  Export every image in multi-image HEIC files
                </label>
              </div>
            </details>

            <details open className="hc-group">
              <summary>Size and orientation</summary>
              <div className="hc-group-body">
                <div className="hc-label">Resize</div>
                <Seg label="Resize mode" value={settings.resizeMode} onChange={(v) => patch({ resizeMode: v })} options={[{ id: "original", label: "Original" }, { id: "longest", label: "Longest side" }, { id: "percent", label: "Percent" }, { id: "box", label: "Fit box" }]} />
                {settings.resizeMode === "longest" && <NumberField label="Longest side" value={settings.longest} min={16} max={16000} suffix="px" onChange={(v) => patch({ longest: Math.max(16, v) })} />}
                {settings.resizeMode === "percent" && <Range label="Scale" value={settings.percent} min={5} max={100} unit="%" onChange={(v) => patch({ percent: v })} />}
                {settings.resizeMode === "box" && (
                  <div className="hc-two">
                    <NumberField label="Max width" value={settings.boxW} min={0} max={16000} suffix="px" onChange={(v) => patch({ boxW: v })} />
                    <NumberField label="Max height" value={settings.boxH} min={0} max={16000} suffix="px" onChange={(v) => patch({ boxH: v })} />
                  </div>
                )}
                {settings.resizeMode !== "original" && <p className="hc-hint">Photos are never enlarged, and the aspect ratio is always kept.</p>}

                <div className="hc-label">Rotate and flip</div>
                <div className="hc-tools">
                  <button type="button" onClick={() => patch({ rotate: ((settings.rotate + 270) % 360) as Settings["rotate"] })}>↺ 90°</button>
                  <button type="button" onClick={() => patch({ rotate: ((settings.rotate + 90) % 360) as Settings["rotate"] })}>↻ 90°</button>
                  <button type="button" className={settings.flip ? "on" : ""} aria-pressed={settings.flip} onClick={() => patch({ flip: !settings.flip })}>⇋ Flip</button>
                  <span>{settings.rotate}°</span>
                </div>
              </div>
            </details>

            <details className="hc-group">
              <summary>Color adjustments {adjustActive && <i className="hc-dot" />}</summary>
              <div className="hc-group-body">
                <Range label="Brightness" value={settings.brightness} min={50} max={150} unit="%" onChange={(v) => patch({ brightness: v })} />
                <Range label="Contrast" value={settings.contrast} min={50} max={150} unit="%" onChange={(v) => patch({ contrast: v })} />
                <Range label="Saturation" value={settings.saturation} min={0} max={200} unit="%" disabled={settings.gray} onChange={(v) => patch({ saturation: v })} />
                <label className="hc-switch">
                  <input type="checkbox" checked={settings.gray} onChange={(e) => patch({ gray: e.target.checked })} />
                  <span />
                  Black and white
                </label>
                <button type="button" className="hc-link" onClick={() => patch({ brightness: 100, contrast: 100, saturation: 100, gray: false })}>Reset adjustments</button>
              </div>
            </details>

            <details className="hc-group">
              <summary>Watermark {settings.wmText.trim() && <i className="hc-dot" />}</summary>
              <div className="hc-group-body">
                <label className="hc-label" htmlFor="hc-wm">Text</label>
                <input id="hc-wm" className="hc-field" value={settings.wmText} maxLength={60} placeholder="e.g. © Your name" onChange={(e) => patch({ wmText: e.target.value })} />
                <div className="hc-label">Position</div>
                <select className="hc-field" value={settings.wmPos} onChange={(e) => patch({ wmPos: e.target.value as Pos })} aria-label="Watermark position">
                  {POSITIONS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
                <Range label="Opacity" value={settings.wmOpacity} min={10} max={100} unit="%" onChange={(v) => patch({ wmOpacity: v })} />
                <Range label="Size" value={settings.wmSize} min={2} max={12} unit="%" onChange={(v) => patch({ wmSize: v })} />
              </div>
            </details>

            <details className="hc-group">
              <summary>File names</summary>
              <div className="hc-group-body">
                <label className="hc-label" htmlFor="hc-tpl">Name template</label>
                <input id="hc-tpl" className="hc-field" value={settings.template} maxLength={80} onChange={(e) => patch({ template: e.target.value })} />
                <div className="hc-tokens">
                  {["{name}", "{n}", "{date}", "{size}"].map((t) => (
                    <button type="button" key={t} onClick={() => patch({ template: `${settings.template}${t}` })}>{t}</button>
                  ))}
                </div>
                <p className="hc-hint">Example: <b>{exampleName}</b></p>
              </div>
            </details>
          </aside>
        </div>

        {view && (
          <div className="hc-modal" role="dialog" aria-modal="true" aria-label="Image preview" onClick={() => setView(null)}>
            <div className="hc-modal-card" onClick={(e) => e.stopPropagation()}>
              <div className="hc-modal-img"><img src={view.out.url} alt={view.out.name} /></div>
              <div className="hc-modal-foot">
                <div>
                  <strong>{view.out.name}</strong>
                  <span>{view.out.w} × {view.out.h} · {fmtSize(view.out.size)} · original {fmtSize(view.srcSize)}</span>
                </div>
                <div>
                  <button type="button" className="hc-btn primary" onClick={() => saveBlob(view.out.blob, view.out.name)}>Download</button>
                  <button type="button" className="hc-btn" onClick={() => setView(null)}>Close</button>
                </div>
              </div>
            </div>
          </div>
        )}

        {toast && <div className="hc-toast" role="status">{toast}</div>}
      </div>

      <style jsx global>{`
        .hc{--ac:#ff5a1f;--ac-soft:rgba(255,90,31,.12);--bd:var(--border,rgba(128,128,128,.28));--mut:var(--muted-foreground,#777);--panel:var(--card,transparent);color:var(--foreground,#20242d);width:100%}
        .hc *{box-sizing:border-box}
        .hc button{font:inherit;color:inherit}
        .hc button:focus-visible,.hc input:focus-visible,.hc select:focus-visible,.hc summary:focus-visible{outline:2px solid var(--ac);outline-offset:2px}
        .hc-hero{display:flex;justify-content:space-between;align-items:center;gap:18px;margin:6px 0 22px;padding:22px 24px;border:1px solid var(--bd);border-radius:18px;background:var(--panel)}
        .hc-hero h2{margin:0 0 6px;font-size:clamp(20px,3vw,27px);letter-spacing:-.7px}
        .hc-hero p{margin:0;color:var(--mut);font-size:13px;line-height:1.6;max-width:640px}
        .hc-chips{display:flex;gap:7px;flex-wrap:wrap;justify-content:flex-end}
        .hc-chips span{border:1px solid var(--bd);border-radius:999px;padding:6px 11px;font-size:11px;font-weight:650;color:var(--mut);white-space:nowrap}
        .hc-layout{display:grid;grid-template-columns:minmax(0,1fr) 340px;gap:20px;align-items:start}
        .hc-main{min-width:0}
        .hc-drop{display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;padding:34px 18px;border:2px dashed var(--bd);border-radius:18px;cursor:pointer;transition:border-color .15s,background .15s}
        .hc-drop:hover,.hc-drop.drag{border-color:var(--ac);background:var(--ac-soft)}
        .hc-drop-icon{width:46px;height:46px;border-radius:14px;background:var(--ac-soft);color:var(--ac);display:grid;place-items:center;font-size:26px;font-weight:700;margin-bottom:4px}
        .hc-drop strong{font-size:15px}
        .hc-drop small{font-size:12px;color:var(--mut)}
        .hc-alert{margin-top:14px;padding:11px 14px;border-radius:11px;font-size:12px;line-height:1.5;background:rgba(220,38,38,.1);border:1px solid rgba(220,38,38,.3)}
        .hc-alert.info{background:var(--ac-soft);border-color:rgba(255,90,31,.35)}
        .hc-bar{display:flex;justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap;margin-top:18px;padding:14px 16px;border:1px solid var(--bd);border-radius:14px;background:var(--panel)}
        .hc-stats{display:flex;gap:18px;flex-wrap:wrap}
        .hc-stats div{display:grid;gap:2px}
        .hc-stats b{font-size:15px}
        .hc-stats span{font-size:10px;color:var(--mut)}
        .hc-stats .bad b{color:#dc2626}
        .hc-bar-actions{display:flex;gap:8px;flex-wrap:wrap}
        .hc-btn{border:1px solid var(--bd);background:transparent;border-radius:10px;padding:10px 16px;font-size:13px;font-weight:700;cursor:pointer;transition:border-color .15s,transform .1s}
        .hc-btn:hover:not(:disabled){border-color:var(--ac)}
        .hc-btn:active:not(:disabled){transform:scale(.98)}
        .hc-btn.primary{background:var(--ac);border-color:var(--ac);color:#fff}
        .hc-btn.small{padding:7px 12px;font-size:12px}
        .hc-btn:disabled{opacity:.5;cursor:not-allowed}
        .hc-progress{margin-top:14px;padding:13px 15px;border:1px solid var(--bd);border-radius:12px}
        .hc-progress>div{display:flex;justify-content:space-between;gap:10px;font-size:12px;margin-bottom:9px}
        .hc-progress strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .hc-progress span{color:var(--ac);font-weight:700}
        .hc-progress i{display:block;height:7px;border-radius:99px;background:var(--bd);overflow:hidden}
        .hc-progress b{display:block;height:100%;background:var(--ac);transition:width .25s}
        .hc-list-head{display:flex;justify-content:space-between;align-items:center;margin:22px 0 10px}
        .hc-list-head h3{margin:0;font-size:15px}
        .hc-list-head>div{display:flex;gap:14px}
        .hc-link{border:0;background:none;padding:2px 0;font-size:12px;font-weight:650;color:var(--ac);cursor:pointer}
        .hc-link.danger{color:#dc2626}
        .hc-link:disabled{opacity:.4;cursor:not-allowed}
        .hc-list{display:grid;gap:10px}
        .hc-item{border:1px solid var(--bd);border-radius:14px;padding:12px 14px;background:var(--panel);min-width:0}
        .hc-item.error{border-color:rgba(220,38,38,.45)}
        .hc-item-top{display:flex;align-items:center;gap:12px}
        .hc-badge{flex:none;min-width:44px;text-align:center;padding:9px 6px;border-radius:8px;background:var(--ac-soft);color:var(--ac);font-size:10px;font-weight:800}
        .hc-item-info{flex:1;min-width:0;display:grid;gap:3px}
        .hc-item-info strong{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .hc-item-info span{font-size:11px;color:var(--mut)}
        .hc-status{flex:none;font-size:11px;font-weight:700;padding:4px 10px;border-radius:99px;border:1px solid var(--bd);color:var(--mut)}
        .hc-status.done{color:#16a34a;border-color:rgba(22,163,74,.4);background:rgba(22,163,74,.1)}
        .hc-status.error{color:#dc2626;border-color:rgba(220,38,38,.4);background:rgba(220,38,38,.08)}
        .hc-status.working,.hc-status.stale{color:var(--ac);border-color:rgba(255,90,31,.4);background:var(--ac-soft)}
        .hc-x{flex:none;width:30px;height:30px;border-radius:8px;border:1px solid var(--bd);background:transparent;font-size:19px;line-height:1;cursor:pointer;color:var(--mut)}
        .hc-x:disabled{opacity:.4;cursor:not-allowed}
        .hc-working{height:4px;border-radius:99px;background:var(--bd);overflow:hidden;margin-top:11px}
        .hc-working i{display:block;height:100%;width:40%;background:var(--ac);border-radius:99px;animation:hc-slide 1.1s ease-in-out infinite}
        @keyframes hc-slide{0%{transform:translateX(-100%)}100%{transform:translateX(260%)}}
        .hc-item-error{margin:10px 0 0;font-size:12px;color:#dc2626;line-height:1.5}
        .hc-outs{display:grid;gap:8px;margin-top:12px}
        .hc-out{display:flex;align-items:center;gap:12px;padding:8px;border:1px solid var(--bd);border-radius:11px}
        .hc-thumb{flex:none;width:64px;height:64px;padding:0;border:0;border-radius:9px;overflow:hidden;cursor:zoom-in;background:rgba(128,128,128,.14)}
        .hc-thumb img{width:100%;height:100%;object-fit:cover;display:block}
        .hc-out-info{flex:1;min-width:0;display:grid;gap:3px}
        .hc-out-info strong{font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .hc-out-info span{font-size:11px;color:var(--mut)}
        .hc-out-info em{font-style:normal;font-weight:700;margin-left:8px}
        .hc-out-info em.down{color:#16a34a}
        .hc-out-info em.up{color:#d97706}
        .hc-out-info small{font-size:11px;color:#d97706}
        .hc-empty{margin-top:18px;padding:20px 22px;border:1px solid var(--bd);border-radius:14px}
        .hc-empty h3{margin:0 0 10px;font-size:14px}
        .hc-empty ul{margin:0;padding-left:18px;font-size:13px;color:var(--mut);line-height:1.9}
        .hc-note{margin:18px 0 0;font-size:11px;color:var(--mut);line-height:1.6}
        .hc-side{position:sticky;top:14px;max-height:calc(100vh - 28px);overflow:auto;border:1px solid var(--bd);border-radius:18px;background:var(--panel);padding:16px}
        .hc-side-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}
        .hc-side-head h3{margin:0;font-size:15px}
        .hc-presets{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-bottom:14px}
        .hc-presets button{border:1px solid var(--bd);border-radius:10px;background:transparent;padding:9px 10px;text-align:left;font-size:12px;font-weight:700;cursor:pointer}
        .hc-presets button:hover{border-color:var(--ac)}
        .hc-presets small{display:block;font-weight:500;font-size:10px;color:var(--mut);margin-top:2px}
        .hc-group{border-top:1px solid var(--bd)}
        .hc-group summary{display:flex;align-items:center;justify-content:space-between;padding:13px 2px;font-size:13px;font-weight:750;cursor:pointer;list-style:none}
        .hc-group summary::-webkit-details-marker{display:none}
        .hc-group summary::after{content:"+";color:var(--mut);font-size:16px}
        .hc-group[open] summary::after{content:"−"}
        .hc-group-body{padding:0 2px 16px}
        .hc-dot{width:7px;height:7px;border-radius:50%;background:var(--ac);margin-left:8px;margin-right:auto}
        .hc-label{display:block;font-size:12px;font-weight:700;margin:14px 0 7px}
        .hc-group-body>.hc-label:first-child{margin-top:2px}
        .hc-hint{font-size:11px;color:var(--mut);line-height:1.5;margin:8px 0 0}
        .hc-seg{display:flex;gap:3px;padding:3px;border:1px solid var(--bd);border-radius:11px;flex-wrap:wrap}
        .hc-seg button{flex:1;border:0;background:transparent;border-radius:8px;padding:8px 8px;font-size:12px;font-weight:650;cursor:pointer;color:var(--mut);white-space:nowrap}
        .hc-seg button.on{background:var(--ac-soft);color:var(--ac)}
        .hc-seg button:disabled{opacity:.4;cursor:not-allowed}
        .hc-range{display:block;margin-top:14px}
        .hc-range.off{opacity:.45}
        .hc-range span{display:flex;justify-content:space-between;font-size:12px;font-weight:700;margin-bottom:6px}
        .hc-range b{font-weight:600;color:var(--mut)}
        .hc-range input{width:100%;accent-color:var(--ac)}
        .hc-num{display:block;margin-top:14px}
        .hc-num span{display:block;font-size:12px;font-weight:700;margin-bottom:6px}
        .hc-num>div{display:flex;align-items:center;gap:8px}
        .hc-num input,.hc-field{width:100%;border:1px solid var(--bd);border-radius:10px;background:transparent;color:inherit;font:inherit;font-size:13px;padding:9px 11px}
        .hc-field option{color:#222;background:#fff}
        .hc-num em{font-style:normal;font-size:11px;color:var(--mut)}
        .hc-two{display:grid;grid-template-columns:1fr 1fr;gap:10px}
        .hc-color{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:14px;font-size:12px;font-weight:650}
        .hc-color input{width:38px;height:28px;border:0;padding:0;background:none;cursor:pointer}
        .hc-switch{display:flex;align-items:center;gap:10px;margin-top:14px;font-size:12px;cursor:pointer;line-height:1.4}
        .hc-switch input{position:absolute;opacity:0;pointer-events:none}
        .hc-switch span{width:34px;height:20px;border-radius:99px;background:var(--bd);position:relative;flex:none;transition:background .15s}
        .hc-switch span::after{content:"";position:absolute;top:3px;left:3px;width:14px;height:14px;border-radius:50%;background:#fff;transition:transform .15s}
        .hc-switch input:checked+span{background:var(--ac)}
        .hc-switch input:checked+span::after{transform:translateX(14px)}
        .hc-switch input:focus-visible+span{outline:2px solid var(--ac);outline-offset:2px}
        .hc-tools{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
        .hc-tools button{border:1px solid var(--bd);background:transparent;border-radius:9px;padding:8px 11px;font-size:12px;font-weight:650;cursor:pointer}
        .hc-tools button.on{border-color:var(--ac);background:var(--ac-soft);color:var(--ac)}
        .hc-tools span{font-size:11px;color:var(--mut);margin-left:auto}
        .hc-tokens{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
        .hc-tokens button{border:1px solid var(--bd);background:transparent;border-radius:99px;padding:4px 10px;font-size:11px;cursor:pointer}
        .hc-modal{position:fixed;inset:0;z-index:2000;background:rgba(0,0,0,.72);display:grid;place-items:center;padding:20px}
        .hc-modal-card{width:min(960px,100%);max-height:100%;display:flex;flex-direction:column;border-radius:16px;overflow:hidden;background:var(--card,#fff);color:var(--foreground,#20242d)}
        .hc-modal-img{flex:1;min-height:0;display:grid;place-items:center;background:rgba(128,128,128,.16);padding:10px}
        .hc-modal-img img{max-width:100%;max-height:68vh;object-fit:contain;display:block}
        .hc-modal-foot{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 16px}
        .hc-modal-foot>div:first-child{display:grid;gap:3px;min-width:0}
        .hc-modal-foot strong{font-size:13px}
        .hc-modal-foot span{font-size:11px;color:var(--mut)}
        .hc-modal-foot>div:last-child{display:flex;gap:8px}
        .hc-toast{position:fixed;z-index:3000;bottom:24px;left:50%;transform:translateX(-50%);max-width:calc(100vw - 32px);background:#1c1c1c;color:#fff;padding:12px 18px;border-radius:12px;font-size:12px;box-shadow:0 10px 30px rgba(0,0,0,.3)}
        @media(max-width:960px){.hc-layout{grid-template-columns:1fr}.hc-side{position:static;max-height:none}.hc-hero{flex-direction:column;align-items:flex-start}.hc-chips{justify-content:flex-start}}
        @media(max-width:520px){.hc-hero{padding:16px}.hc-out{flex-wrap:wrap}.hc-out .hc-btn{width:100%}.hc-bar-actions{width:100%}.hc-bar-actions .hc-btn{flex:1}.hc-presets{grid-template-columns:1fr 1fr}}
        @media(prefers-reduced-motion:reduce){.hc-working i{animation:none;width:100%}.hc *{transition:none!important}}
      `}</style>
    </ToolShell>
  );
}