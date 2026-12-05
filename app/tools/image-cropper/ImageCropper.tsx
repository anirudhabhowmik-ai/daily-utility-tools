"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type {
  ChangeEvent,
  DragEvent,
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from "react";
import ToolShell from "../ToolShell";

/* ───────────────────────── Types & constants ───────────────────────── */

type OutFormat = "original" | "image/webp" | "image/jpeg" | "image/png";
type ExportType = "image/webp" | "image/jpeg" | "image/png";
type Shape = "rect" | "ellipse";
type Handle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
type Field = "x" | "y" | "w" | "h";
type Crop = { x: number; y: number; w: number; h: number };

type ResultItem = {
  id: string;
  name: string;
  url: string;
  blob: Blob;
  width: number;
  height: number;
  size: number;
};

type DragState = {
  kind: "move" | "resize" | "new";
  handle?: Handle;
  startX: number;
  startY: number;
  startCrop: Crop;
  pointerId: number;
};

const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 120_000_000;
const MAX_OUTPUT_PIXELS = 60_000_000;
const MAX_SIDE = 12000;
const MAX_RESULTS = 12;
const PREVIEW_MAX_SIDE = 1600;

const RATIOS: Array<[string, string]> = [
  ["free", "Free"],
  ["original", "Original"],
  ["1:1", "1:1"],
  ["4:3", "4:3"],
  ["3:4", "3:4"],
  ["3:2", "3:2"],
  ["2:3", "2:3"],
  ["16:9", "16:9"],
  ["9:16", "9:16"],
  ["4:5", "4:5"],
  ["custom", "Custom"],
];

const SCALES: Array<[string, string]> = [
  ["100", "100%"],
  ["75", "75%"],
  ["50", "50%"],
  ["25", "25%"],
  ["custom", "Width…"],
];

const HANDLES: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/* ───────────────────────── Helpers ───────────────────────── */

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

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

function ratioFor(key: string, W: number, H: number, customW: string, customH: string): number | null {
  if (key === "free") return null;
  if (key === "original") return W && H ? W / H : null;
  if (key === "custom") {
    const a = Number(customW);
    const b = Number(customH);
    return a > 0 && b > 0 ? a / b : null;
  }
  const [a, b] = key.split(":").map(Number);
  return a > 0 && b > 0 ? a / b : null;
}

/** Shrinks (never grows) a crop so it matches the ratio, keeping its centre. */
function fitRatio(c: Crop, ratio: number | null, W: number, H: number): Crop {
  if (!ratio) return c;
  let w = c.w;
  let h = c.h;
  if (w / h > ratio) w = h * ratio;
  else h = w / ratio;
  w = Math.max(1, Math.round(w));
  h = Math.max(1, Math.round(h));
  const cx = c.x + c.w / 2;
  const cy = c.y + c.h / 2;
  return { x: clamp(Math.round(cx - w / 2), 0, Math.max(0, W - w)), y: clamp(Math.round(cy - h / 2), 0, Math.max(0, H - h)), w, h };
}

/** Starting crop: centered, 90% of the image, so the box and its handles are clearly visible. */
function defaultCrop(W: number, H: number, ratio: number | null): Crop {
  const w = Math.max(1, Math.round(W * 0.9));
  const h = Math.max(1, Math.round(H * 0.9));
  return fitRatio({ x: Math.round((W - w) / 2), y: Math.round((H - h) / 2), w, h }, ratio, W, H);
}

function finalizeCrop(c: Crop, W: number, H: number): Crop {
  const w = clamp(Math.round(c.w), 1, W);
  const h = clamp(Math.round(c.h), 1, H);
  return { x: clamp(Math.round(c.x), 0, W - w), y: clamp(Math.round(c.y), 0, H - h), w, h };
}

/** Crop spanned between a fixed anchor corner and the pointer corner. */
function cornerCrop(ax: number, ay: number, px: number, py: number, W: number, H: number, ratio: number | null, min: number): Crop {
  const dirX = px >= ax ? 1 : -1;
  const dirY = py >= ay ? 1 : -1;
  const maxW = dirX > 0 ? W - ax : ax;
  const maxH = dirY > 0 ? H - ay : ay;
  let w = clamp(Math.abs(px - ax), 0, maxW);
  let h = clamp(Math.abs(py - ay), 0, maxH);

  if (ratio) {
    if (h === 0 || w / h > ratio) w = h * ratio;
    else h = w / ratio;
    const minW = Math.max(min, min * ratio);
    if (w < minW) { w = minW; h = w / ratio; }
    if (w > maxW) { w = maxW; h = w / ratio; }
    if (h > maxH) { h = maxH; w = h * ratio; }
  } else {
    w = Math.min(Math.max(w, min), maxW);
    h = Math.min(Math.max(h, min), maxH);
  }
  const x = dirX > 0 ? ax : ax - w;
  const y = dirY > 0 ? ay : ay - h;
  return finalizeCrop({ x, y, w, h }, W, H);
}

function edgeCrop(start: Crop, handle: Handle, dx: number, dy: number, W: number, H: number, ratio: number | null, min: number): Crop {
  const { x, y, w, h } = start;
  if (!ratio) {
    let nx = x;
    let ny = y;
    let x2 = x + w;
    let y2 = y + h;
    if (handle === "w") nx = clamp(x + dx, 0, x2 - min);
    if (handle === "e") x2 = clamp(x2 + dx, x + min, W);
    if (handle === "n") ny = clamp(y + dy, 0, y2 - min);
    if (handle === "s") y2 = clamp(y2 + dy, y + min, H);
    return finalizeCrop({ x: nx, y: ny, w: x2 - nx, h: y2 - ny }, W, H);
  }

  if (handle === "e" || handle === "w") {
    const cy = y + h / 2;
    let nw = handle === "e" ? w + dx : w - dx;
    const maxByX = handle === "e" ? W - x : x + w;
    const maxByY = 2 * Math.min(cy, H - cy) * ratio;
    nw = clamp(nw, Math.max(min, min * ratio), Math.min(maxByX, maxByY));
    const nh = nw / ratio;
    return finalizeCrop({ x: handle === "e" ? x : x + w - nw, y: cy - nh / 2, w: nw, h: nh }, W, H);
  }

  const cx = x + w / 2;
  let nh = handle === "s" ? h + dy : h - dy;
  const maxByY = handle === "s" ? H - y : y + h;
  const maxByX = (2 * Math.min(cx, W - cx)) / ratio;
  nh = clamp(nh, Math.max(min, min / ratio), Math.min(maxByY, maxByX));
  const nw = nh * ratio;
  return finalizeCrop({ x: cx - nw / 2, y: handle === "s" ? y : y + h - nh, w: nw, h: nh }, W, H);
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

async function encodeCanvas(canvas: HTMLCanvasElement, type: ExportType, quality: number): Promise<Blob> {
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((value) => (value ? resolve(value) : reject(new Error("Image export failed."))), type, quality / 100),
  );
  if (blob.type !== type) throw new Error(`This browser can't export ${type.split("/")[1].toUpperCase()}. Try PNG or JPEG.`);
  return blob;
}

type Orientation = { w: number; h: number; rotation: number; flipX: boolean; flipY: boolean };

async function renderCrop(
  bitmap: ImageBitmap,
  orient: Orientation,
  crop: Crop,
  ow: number,
  oh: number,
  type: ExportType,
  quality: number,
  background: string,
  shape: Shape,
): Promise<Blob> {
  const stage = makeCanvas(crop.w, crop.h);
  const ctx = stage.getContext("2d");
  if (!ctx) throw new Error("Your browser could not create an image canvas.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  const needFinal = ow !== crop.w || oh !== crop.h || shape === "ellipse";
  if (type === "image/jpeg" && shape !== "ellipse") {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, crop.w, crop.h);
  }
  ctx.translate(-crop.x, -crop.y);
  ctx.translate(orient.w / 2, orient.h / 2);
  ctx.rotate((orient.rotation * Math.PI) / 180);
  ctx.scale(orient.flipX ? -1 : 1, orient.flipY ? -1 : 1);
  ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2);

  let output: HTMLCanvasElement = stage;
  if (needFinal) {
    let src: HTMLCanvasElement = stage;
    let sw = crop.w;
    let sh = crop.h;
    while (sw >= ow * 2 && sh >= oh * 2) {
      const nw = Math.max(ow, Math.round(sw / 2));
      const nh = Math.max(oh, Math.round(sh / 2));
      const next = makeCanvas(nw, nh);
      const nctx = next.getContext("2d");
      if (!nctx) throw new Error("Your browser could not create an image canvas.");
      nctx.imageSmoothingEnabled = true;
      nctx.imageSmoothingQuality = "high";
      nctx.drawImage(src, 0, 0, sw, sh, 0, 0, nw, nh);
      if (src !== stage) releaseCanvas(src);
      src = next;
      sw = nw;
      sh = nh;
    }
    const final = makeCanvas(ow, oh);
    const fctx = final.getContext("2d");
    if (!fctx) throw new Error("Your browser could not create an image canvas.");
    fctx.imageSmoothingEnabled = true;
    fctx.imageSmoothingQuality = "high";
    if (type === "image/jpeg") {
      fctx.fillStyle = background;
      fctx.fillRect(0, 0, ow, oh);
    }
    if (shape === "ellipse") {
      fctx.beginPath();
      fctx.ellipse(ow / 2, oh / 2, ow / 2, oh / 2, 0, 0, Math.PI * 2);
      fctx.clip();
    }
    fctx.drawImage(src, 0, 0, sw, sh, 0, 0, ow, oh);
    if (src !== stage) releaseCanvas(src);
    releaseCanvas(stage);
    output = final;
  }

  try {
    return await encodeCanvas(output, type, quality);
  } finally {
    releaseCanvas(output);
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

export default function ImageCropper() {
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState<{ w: number; h: number } | null>(null);
  const [rotation, setRotation] = useState(0);
  const [flipX, setFlipX] = useState(false);
  const [flipY, setFlipY] = useState(false);
  const [crop, setCrop] = useState<Crop>({ x: 0, y: 0, w: 0, h: 0 });

  const [ratioKey, setRatioKey] = useState("free");
  const [customW, setCustomW] = useState("16");
  const [customH, setCustomH] = useState("9");
  const [shape, setShape] = useState<Shape>("rect");
  const [draft, setDraft] = useState<{ field: Field; value: string } | null>(null);

  const [outScale, setOutScale] = useState("100");
  const [customOutW, setCustomOutW] = useState("1080");
  const [format, setFormat] = useState<OutFormat>("image/webp");
  const [quality, setQuality] = useState(90);
  const [background, setBackground] = useState("#ffffff");

  const [results, setResults] = useState<ResultItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const bitmapRef = useRef<ImageBitmap | null>(null);
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const tokenRef = useRef(0);
  const idRef = useRef(0);
  const resultsRef = useRef<ResultItem[]>([]);
  resultsRef.current = results;

  const sideways = rotation % 180 !== 0;
  const oriented = useMemo(() => (source ? { w: sideways ? source.h : source.w, h: sideways ? source.w : source.h } : null), [source, sideways]);
  const ratio = useMemo(
    () => (oriented ? ratioFor(ratioKey, oriented.w, oriented.h, customW, customH) : null),
    [oriented, ratioKey, customW, customH],
  );

  const outputSize = useMemo(() => {
    if (!crop.w || !crop.h) return { w: 0, h: 0, error: "" };
    let w = crop.w;
    if (outScale === "custom") {
      const value = Number(customOutW);
      if (!Number.isInteger(value) || value < 1 || value > MAX_SIDE) return { w: 0, h: 0, error: `Output width must be a whole number from 1 to ${MAX_SIDE.toLocaleString()} px.` };
      w = value;
    } else {
      w = Math.max(1, Math.round((crop.w * Number(outScale)) / 100));
    }
    const h = Math.max(1, Math.round((w * crop.h) / crop.w));
    if (w > MAX_SIDE || h > MAX_SIDE) return { w, h, error: `Output side can't exceed ${MAX_SIDE.toLocaleString()} px.` };
    if (w * h > MAX_OUTPUT_PIXELS || crop.w * crop.h > MAX_OUTPUT_PIXELS) return { w, h, error: "Output is above the 60-megapixel safe limit." };
    return { w, h, error: "" };
  }, [crop, outScale, customOutW]);

  const exportType: ExportType | null = file ? resolveType(file, format) : null;

  /* Cleanup on unmount */
  useEffect(() => () => {
    tokenRef.current++;
    bitmapRef.current?.close();
    resultsRef.current.forEach((item) => URL.revokeObjectURL(item.url));
  }, []);

  /* Draw oriented preview canvas */
  useEffect(() => {
    const bitmap = bitmapRef.current;
    const canvas = previewRef.current;
    if (!bitmap || !canvas || !source || !oriented) return;
    const scale = Math.min(1, PREVIEW_MAX_SIDE / Math.max(oriented.w, oriented.h));
    const cw = Math.max(1, Math.round(oriented.w * scale));
    const ch = Math.max(1, Math.round(oriented.h * scale));
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, cw, ch);
    ctx.save();
    ctx.translate(cw / 2, ch / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(flipX ? -1 : 1, flipY ? -1 : 1);
    ctx.drawImage(bitmap, (-source.w * scale) / 2, (-source.h * scale) / 2, source.w * scale, source.h * scale);
    ctx.restore();
  }, [source, oriented, rotation, flipX, flipY]);

  function revokeResults() {
    resultsRef.current.forEach((item) => URL.revokeObjectURL(item.url));
    setResults([]);
  }

  async function choose(selected: File | null) {
    const token = ++tokenRef.current;
    bitmapRef.current?.close();
    bitmapRef.current = null;
    revokeResults();
    setFile(selected);
    setSource(null);
    setError("");
    setMessage("");
    setDraft(null);
    if (!selected) return;
    if (!selected.type.startsWith("image/")) { setError("Choose an image file."); setFile(null); return; }
    if (selected.size > MAX_FILE_BYTES) { setError("Choose an image smaller than 100 MB."); return; }
    try {
      const bitmap = await createImageBitmap(selected);
      if (token !== tokenRef.current) { bitmap.close(); return; }
      if (bitmap.width * bitmap.height > MAX_SOURCE_PIXELS) {
        bitmap.close();
        setError("The source exceeds the 120-megapixel image limit.");
        return;
      }
      bitmapRef.current = bitmap;
      setRotation(0); setFlipX(false); setFlipY(false);
      setRatioKey("free"); setShape("rect");
      setCrop(defaultCrop(bitmap.width, bitmap.height, null));
      setSource({ w: bitmap.width, h: bitmap.height });
    } catch {
      if (token === tokenRef.current) setError("This browser could not open that image.");
    }
  }

  function onPick(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.currentTarget.files?.[0] ?? null;
    event.currentTarget.value = "";
    void choose(selected);
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    if (busy) return;
    const dropped = Array.from(event.dataTransfer.files).find((item) => item.type.startsWith("image/"));
    if (dropped) void choose(dropped);
  }

  /* Paste an image from clipboard */
  const chooseRef = useRef(choose);
  chooseRef.current = choose;
  useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      const pasted = Array.from(event.clipboardData?.files ?? []).find((item) => item.type.startsWith("image/"));
      if (pasted) { event.preventDefault(); void chooseRef.current(pasted); }
    }
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  function reset() {
    tokenRef.current++;
    bitmapRef.current?.close();
    bitmapRef.current = null;
    revokeResults();
    setFile(null); setSource(null); setRotation(0); setFlipX(false); setFlipY(false);
    setCrop({ x: 0, y: 0, w: 0, h: 0 });
    setRatioKey("free"); setCustomW("16"); setCustomH("9"); setShape("rect"); setDraft(null);
    setOutScale("100"); setCustomOutW("1080"); setFormat("image/webp"); setQuality(90); setBackground("#ffffff");
    setError(""); setMessage(""); setBusy(false); setZipping(false);
  }

  /* ───── Orientation ───── */
  function applyOrientation(next: { rotation: number; flipX: boolean; flipY: boolean }) {
    if (!source) return;
    setRotation(next.rotation);
    setFlipX(next.flipX);
    setFlipY(next.flipY);
    const turned = next.rotation % 180 !== 0;
    const W = turned ? source.h : source.w;
    const H = turned ? source.w : source.h;
    setCrop(defaultCrop(W, H, ratioFor(ratioKey, W, H, customW, customH)));
  }
  function rotate(direction: 1 | -1) {
    applyOrientation({ rotation: (rotation + direction * 90 + 360) % 360, flipX, flipY });
  }
  function flipHorizontal() {
    applyOrientation(sideways ? { rotation, flipX, flipY: !flipY } : { rotation, flipX: !flipX, flipY });
  }
  function flipVertical() {
    applyOrientation(sideways ? { rotation, flipX: !flipX, flipY } : { rotation, flipX, flipY: !flipY });
  }
  function resetOrientation() {
    applyOrientation({ rotation: 0, flipX: false, flipY: false });
  }

  /* ───── Ratio & numeric fields ───── */
  function selectRatio(key: string) {
    setRatioKey(key);
    if (!oriented) return;
    setCrop((current) => fitRatio(current, ratioFor(key, oriented.w, oriented.h, customW, customH), oriented.w, oriented.h));
  }
  function changeCustomRatio(nextW: string, nextH: string) {
    setCustomW(nextW);
    setCustomH(nextH);
    if (ratioKey === "custom" && oriented) {
      setCrop((current) => fitRatio(current, ratioFor("custom", oriented.w, oriented.h, nextW, nextH), oriented.w, oriented.h));
    }
  }
  function swapRatio() {
    if (ratioKey === "custom") { changeCustomRatio(customH, customW); return; }
    if (!ratio) return;
    const a = ratioKey === "original" && oriented ? oriented.w : Number(ratioKey.split(":")[0]);
    const b = ratioKey === "original" && oriented ? oriented.h : Number(ratioKey.split(":")[1]);
    setCustomW(String(b));
    setCustomH(String(a));
    setRatioKey("custom");
    if (oriented) setCrop((current) => fitRatio(current, b / a, oriented.w, oriented.h));
  }

  function commitField(field: Field, raw: string) {
    if (!oriented || raw.trim() === "") return;
    const parsed = Math.round(Number(raw));
    if (!Number.isFinite(parsed)) return;
    const { w: W, h: H } = oriented;
    let { x, y, w, h } = crop;
    if (field === "x") { x = clamp(parsed, 0, W - 1); w = Math.min(w, W - x); }
    if (field === "y") { y = clamp(parsed, 0, H - 1); h = Math.min(h, H - y); }
    if (field === "w") {
      w = clamp(parsed, 1, W - x);
      if (ratio) {
        h = Math.max(1, Math.round(w / ratio));
        if (h > H - y) { h = H - y; w = Math.max(1, Math.round(h * ratio)); }
      }
    }
    if (field === "h") {
      h = clamp(parsed, 1, H - y);
      if (ratio) {
        w = Math.max(1, Math.round(h * ratio));
        if (w > W - x) { w = W - x; h = Math.max(1, Math.round(w / ratio)); }
      }
    }
    let next: Crop = { x, y, w, h };
    if (field === "x" || field === "y") next = fitRatio(next, ratio, W, H);
    setCrop(finalizeCrop(next, W, H));
  }

  function fieldValue(field: Field): string {
    return draft?.field === field ? draft.value : String(crop[field]);
  }

  function selectAll() {
    if (!oriented) return;
    setCrop(fitRatio({ x: 0, y: 0, w: oriented.w, h: oriented.h }, ratio, oriented.w, oriented.h));
  }
  function centerCrop() {
    if (!oriented) return;
    setCrop((current) => ({ ...current, x: Math.round((oriented.w - current.w) / 2), y: Math.round((oriented.h - current.h) / 2) }));
  }

  /* ───── Pointer interactions ───── */
  function toImage(event: ReactPointerEvent<HTMLDivElement>): { x: number; y: number } {
    const stage = stageRef.current;
    if (!stage || !oriented) return { x: 0, y: 0 };
    const rect = stage.getBoundingClientRect();
    return {
      x: clamp(((event.clientX - rect.left) / rect.width) * oriented.w, 0, oriented.w),
      y: clamp(((event.clientY - rect.top) / rect.height) * oriented.h, 0, oriented.h),
    };
  }

  function onStageDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (!oriented || busy || event.button > 0) return;
    const stage = stageRef.current;
    if (!stage) return;
    const target = event.target as HTMLElement;
    const handle = target.dataset.handle as Handle | undefined;
    const role = target.dataset.role;
    const point = toImage(event);
    dragRef.current = {
      kind: handle ? "resize" : role === "box" ? "move" : "new",
      handle,
      startX: point.x,
      startY: point.y,
      startCrop: crop,
      pointerId: event.pointerId,
    };
    stage.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function onStageMove(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !oriented) return;
    const { w: W, h: H } = oriented;
    const point = toImage(event);
    const dx = point.x - drag.startX;
    const dy = point.y - drag.startY;
    const min = Math.max(1, Math.min(8, Math.floor(Math.min(W, H) / 4)));
    const c = drag.startCrop;

    if (drag.kind === "move") {
      setCrop({ ...c, x: clamp(Math.round(c.x + dx), 0, W - c.w), y: clamp(Math.round(c.y + dy), 0, H - c.h) });
    } else if (drag.kind === "new") {
      if (Math.hypot(dx, dy) < min) return;
      setCrop(cornerCrop(drag.startX, drag.startY, point.x, point.y, W, H, ratio, min));
    } else if (drag.handle) {
      const handle = drag.handle;
      if (handle.length === 2) {
        const left = handle.includes("w");
        const top = handle.includes("n");
        const cornerX = left ? c.x : c.x + c.w;
        const cornerY = top ? c.y : c.y + c.h;
        const ax = left ? c.x + c.w : c.x;
        const ay = top ? c.y + c.h : c.y;
        setCrop(cornerCrop(ax, ay, clamp(cornerX + dx, 0, W), clamp(cornerY + dy, 0, H), W, H, ratio, min));
      } else {
        setCrop(edgeCrop(c, handle, dx, dy, W, H, ratio, min));
      }
    }
  }

  function onStageUp(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    stageRef.current?.releasePointerCapture(event.pointerId);
  }

  function onBoxKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!oriented || busy) return;
    const step = event.shiftKey ? 10 : 1;
    let dx = 0;
    let dy = 0;
    if (event.key === "ArrowLeft") dx = -step;
    else if (event.key === "ArrowRight") dx = step;
    else if (event.key === "ArrowUp") dy = -step;
    else if (event.key === "ArrowDown") dy = step;
    else return;
    event.preventDefault();
    setCrop((c) => ({ ...c, x: clamp(c.x + dx, 0, oriented.w - c.w), y: clamp(c.y + dy, 0, oriented.h - c.h) }));
  }

  /* ───── Export ───── */
  async function exportCrop() {
    setError(""); setMessage("");
    const bitmap = bitmapRef.current;
    if (!file || !bitmap || !source || !oriented || !exportType) { setError("Choose an image first."); return; }
    if (outputSize.error) { setError(outputSize.error); return; }
    if (crop.w < 1 || crop.h < 1) { setError("Select a crop area first."); return; }

    setBusy(true);
    try {
      const blob = await renderCrop(
        bitmap,
        { w: oriented.w, h: oriented.h, rotation, flipX, flipY },
        crop,
        outputSize.w,
        outputSize.h,
        exportType,
        quality,
        background,
        shape,
      );
      const stem = file.name.replace(/\.[^.]+$/, "") || "image";
      const base = `${stem}-crop-${outputSize.w}x${outputSize.h}`;
      const ext = extensionFor(exportType);
      let name = `${base}.${ext}`;
      const taken = new Set(resultsRef.current.map((item) => item.name.toLowerCase()));
      for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base}-${n}.${ext}`;

      const item: ResultItem = { id: `crop-${++idRef.current}`, name, url: URL.createObjectURL(blob), blob, width: outputSize.w, height: outputSize.h, size: blob.size };
      const next = [item, ...resultsRef.current];
      const dropped = next.splice(MAX_RESULTS);
      dropped.forEach((old) => URL.revokeObjectURL(old.url));
      setResults(next);
      setMessage(`Exported ${outputSize.w} × ${outputSize.h}px · ${formatBytes(blob.size)}. You can adjust the crop and export more versions.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The image could not be cropped.");
    } finally {
      setBusy(false);
    }
  }

  function removeResult(id: string) {
    const target = results.find((item) => item.id === id);
    if (target) URL.revokeObjectURL(target.url);
    setResults(results.filter((item) => item.id !== id));
  }

  async function downloadAll() {
    if (!results.length) return;
    if (results.length === 1) { saveUrl(results[0].url, results[0].name); return; }
    setZipping(true);
    try {
      const zip = await buildZip(results.map((item) => ({ name: item.name, blob: item.blob })));
      const url = URL.createObjectURL(zip);
      saveUrl(url, "cropped-images-toolsab.zip");
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch {
      setError("Could not create the ZIP file. Download the images individually instead.");
    } finally {
      setZipping(false);
    }
  }

  const boxStyle = oriented
    ? {
        left: `${(crop.x / oriented.w) * 100}%`,
        top: `${(crop.y / oriented.h) * 100}%`,
        width: `${(crop.w / oriented.w) * 100}%`,
        height: `${(crop.h / oriented.h) * 100}%`,
      }
    : undefined;

  /* Darkening layer with a cut-out (rectangle or ellipse) – no clipping needed on the stage */
  const dimPath = oriented
    ? `M0 0H${oriented.w}V${oriented.h}H0Z` +
      (shape === "ellipse"
        ? `M${crop.x} ${crop.y + crop.h / 2}a${crop.w / 2} ${crop.h / 2} 0 1 0 ${crop.w} 0a${crop.w / 2} ${crop.h / 2} 0 1 0 ${-crop.w} 0Z`
        : `M${crop.x} ${crop.y}h${crop.w}v${crop.h}h${-crop.w}Z`)
    : "";

  const stageWidth = oriented ? `min(100%, ${Math.round((560 * oriented.w) / oriented.h)}px)` : "100%";
  const ellipseJpegWarning = shape === "ellipse" && exportType === "image/jpeg";
  const hasEdits = rotation !== 0 || flipX || flipY;

  return (
    <ToolShell title="Image Cropper" wide onReset={reset}>
      <div className="rs-root">
        {/* Hero */}
        <header className="rs-hero">
          <div>
            <span className="rs-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span>
            <h2>Crop visually, then fine-tune to the pixel</h2>
            <p>Drag and resize the crop box, lock an aspect ratio, rotate or flip, round it into an ellipse, and export multiple versions. Nothing is uploaded.</p>
          </div>
          <div className="rs-badges">
            <span className="rs-badge rs-badge-green">● Files stay in your browser</span>
            <span className="rs-badge">Drag · resize · arrow keys</span>
            <span className="rs-badge">ZIP export</span>
          </div>
        </header>

        <div className="rs-grid">
          {/* LEFT: stage */}
          <section className="rs-card">
            <div className="rs-card-head">
              <h3>1 · Image &amp; crop box</h3>
              {file && source && <span className="rs-count">{oriented?.w} × {oriented?.h}px</span>}
            </div>

            {!source ? (
              <label
                className={`rs-drop${dragging ? " is-drag" : ""}`}
                onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
              >
                <span className="rs-drop-icon">＋</span>
                <strong>{dragging ? "Drop to open image" : file ? file.name : "Drop an image here or click to browse"}</strong>
                <small>JPG, PNG, WebP, GIF, AVIF, BMP · up to 100 MB · you can also paste (Ctrl/⌘ + V)</small>
                <input type="file" accept="image/*" onChange={onPick} />
              </label>
            ) : (
              <>
                <div className="rs-toolbar" role="toolbar" aria-label="Image tools">
                  <button type="button" className="rs-tool" onClick={() => rotate(-1)} disabled={busy} title="Rotate 90° counter-clockwise">⟲ Rotate left</button>
                  <button type="button" className="rs-tool" onClick={() => rotate(1)} disabled={busy} title="Rotate 90° clockwise">⟳ Rotate right</button>
                  <button type="button" className="rs-tool" onClick={flipHorizontal} disabled={busy} title="Flip horizontally">⇋ Flip H</button>
                  <button type="button" className="rs-tool" onClick={flipVertical} disabled={busy} title="Flip vertically">⇅ Flip V</button>
                  {hasEdits && <button type="button" className="rs-tool rs-tool-quiet" onClick={resetOrientation} disabled={busy}>Undo transforms</button>}
                  <span className="rs-toolbar-spacer" />
                  <button type="button" className="rs-tool" onClick={selectAll} disabled={busy}>Select all</button>
                  <button type="button" className="rs-tool" onClick={centerCrop} disabled={busy}>Center</button>
                  <label className="rs-tool rs-tool-file">
                    Change image
                    <input type="file" accept="image/*" onChange={onPick} disabled={busy} />
                  </label>
                </div>

                <div className="rs-stage-wrap">
                  <div
                    ref={stageRef}
                    className="rs-stage"
                    style={{ width: stageWidth, aspectRatio: oriented ? `${oriented.w} / ${oriented.h}` : undefined }}
                    onPointerDown={onStageDown}
                    onPointerMove={onStageMove}
                    onPointerUp={onStageUp}
                    onPointerCancel={onStageUp}
                  >
                    <canvas ref={previewRef} className="rs-canvas" aria-label="Image preview with crop selection" />
                    {oriented && (
                      <svg className="rs-dim" viewBox={`0 0 ${oriented.w} ${oriented.h}`} preserveAspectRatio="none" aria-hidden="true">
                        <path fillRule="evenodd" fill="rgba(23,32,51,0.55)" d={dimPath} />
                      </svg>
                    )}
                    <div
                      className={`rs-box${shape === "ellipse" ? " is-ellipse" : ""}`}
                      style={boxStyle}
                      data-role="box"
                      tabIndex={0}
                      role="group"
                      aria-label={`Crop area ${crop.w} by ${crop.h} pixels. Use arrow keys to move.`}
                      onKeyDown={onBoxKey}
                    >
                      <span className="rs-grid-lines" aria-hidden="true" />
                      <span className="rs-box-label" aria-hidden="true">{crop.w} × {crop.h}</span>
                      {HANDLES.map((handle) => (
                        <span key={handle} className={`rs-handle rs-h-${handle}`} data-handle={handle} />
                      ))}
                    </div>
                  </div>
                </div>
                <p className="rs-hint">Drag the box to move it, drag the white handles to resize, or drag on the image to draw a new area. Arrow keys nudge by 1 px (Shift = 10 px).</p>
              </>
            )}
          </section>

          {/* RIGHT: settings */}
          <section className="rs-card">
            <div className="rs-card-head"><h3>2 · Crop &amp; export settings</h3></div>
            <fieldset className="rs-fieldset" disabled={busy || !source}>
              <div className="rs-field">
                <span>Aspect ratio</span>
                <div className="rs-chips" role="group" aria-label="Aspect ratio">
                  {RATIOS.map(([key, label]) => (
                    <button key={key} type="button" className={`rs-chip${ratioKey === key ? " is-active" : ""}`} onClick={() => selectRatio(key)}>{label}</button>
                  ))}
                  <button type="button" className="rs-chip" onClick={swapRatio} disabled={!ratio} title="Swap to portrait / landscape">⇄ Swap</button>
                </div>
                {ratioKey === "custom" && (
                  <div className="rs-ratio-custom">
                    <input className="rs-input" type="number" min={1} value={customW} onChange={(event) => changeCustomRatio(event.target.value, customH)} aria-label="Ratio width" />
                    <span>:</span>
                    <input className="rs-input" type="number" min={1} value={customH} onChange={(event) => changeCustomRatio(customW, event.target.value)} aria-label="Ratio height" />
                  </div>
                )}
              </div>

              <div className="rs-four">
                {([
                  ["x", "Left"],
                  ["y", "Top"],
                  ["w", "Width"],
                  ["h", "Height"],
                ] as Array<[Field, string]>).map(([field, label]) => (
                  <label className="rs-field" key={field}>
                    <span>{label} (px)</span>
                    <input
                      className="rs-input"
                      type="number"
                      inputMode="numeric"
                      min={field === "w" || field === "h" ? 1 : 0}
                      value={fieldValue(field)}
                      onChange={(event) => { setDraft({ field, value: event.target.value }); commitField(field, event.target.value); }}
                      onBlur={() => setDraft(null)}
                    />
                  </label>
                ))}
              </div>

              <div className="rs-field">
                <span>Crop shape</span>
                <div className="rs-seg rs-seg-sm" role="group" aria-label="Crop shape">
                  <button type="button" aria-pressed={shape === "rect"} className={shape === "rect" ? "is-active" : ""} onClick={() => setShape("rect")}>Rectangle</button>
                  <button type="button" aria-pressed={shape === "ellipse"} className={shape === "ellipse" ? "is-active" : ""} onClick={() => setShape("ellipse")}>Ellipse / circle</button>
                </div>
                {shape === "ellipse" && <p className="rs-hint">Tip: pick 1:1 for a perfect circle. Corners become transparent in PNG and WebP.</p>}
              </div>

              <hr className="rs-sep" />

              <div className="rs-field">
                <span>Output size</span>
                <div className="rs-chips" role="group" aria-label="Output scale">
                  {SCALES.map(([key, label]) => (
                    <button key={key} type="button" className={`rs-chip${outScale === key ? " is-active" : ""}`} onClick={() => setOutScale(key)}>{label}</button>
                  ))}
                </div>
                {outScale === "custom" && (
                  <input className="rs-input" type="number" inputMode="numeric" min={1} max={MAX_SIDE} value={customOutW} onChange={(event) => setCustomOutW(event.target.value)} aria-label="Output width in pixels" placeholder="Output width (px)" />
                )}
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
                    <button key={value} type="button" aria-pressed={format === value} className={format === value ? "is-active" : ""} onClick={() => setFormat(value)}>{label}</button>
                  ))}
                </div>
                <p className="rs-hint">
                  {format === "original" && "Keeps JPEG, PNG and WebP as they are; other formats become PNG."}
                  {format === "image/webp" && "Small files with transparency support."}
                  {format === "image/jpeg" && "Most compatible. No transparency: empty areas use the background colour."}
                  {format === "image/png" && "Lossless with transparency. Files can be larger."}
                </p>
              </div>

              {exportType !== "image/png" && (
                <label className="rs-field"><span>Quality <b>{quality}%</b></span>
                  <input type="range" min={30} max={100} value={quality} onChange={(event) => setQuality(Number(event.target.value))} />
                </label>
              )}

              {exportType === "image/jpeg" && (
                <label className="rs-field rs-inline"><span>JPEG background</span>
                  <input type="color" value={background} onChange={(event) => setBackground(event.target.value)} aria-label="JPEG background colour" />
                  <code>{background.toUpperCase()}</code>
                </label>
              )}
              {ellipseJpegWarning && <p className="rs-hint rs-warn-text">JPEG can&apos;t be transparent, so the corners outside the ellipse will use the background colour.</p>}
            </fieldset>

            <div className={`rs-summary${outputSize.error ? " is-invalid" : ""}`}>
              {!source ? (
                <span>Open an image to start cropping.</span>
              ) : outputSize.error ? (
                <span>{outputSize.error}</span>
              ) : (
                <span>Crop <b>{crop.w} × {crop.h}</b> at ({crop.x}, {crop.y}) → export <b>{outputSize.w} × {outputSize.h}px</b></span>
              )}
            </div>

            <div className="rs-actions">
              <button type="button" className="rs-btn" onClick={() => void exportCrop()} disabled={busy || !source || !!outputSize.error}>
                {busy ? "Exporting…" : results.length ? "Export another crop" : "Export crop"}
              </button>
            </div>
            <p className="rs-hint">Metadata (EXIF/location) is removed automatically because the image is re-encoded in your browser.</p>
          </section>
        </div>

        {(error || message) && <p className={`rs-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}

        {/* Results */}
        {results.length > 0 && (
          <section className="rs-results">
            <div className="rs-results-head">
              <h3>Exports ({results.length})</h3>
              <button type="button" className="rs-btn" onClick={() => void downloadAll()} disabled={zipping}>
                {zipping ? "Building ZIP…" : results.length === 1 ? "Download image" : `Download all (${results.length}) as ZIP`}
              </button>
            </div>
            <div className="rs-result-grid">
              {results.map((item) => (
                <article className="rs-card rs-result" key={item.id}>
                  <div className="rs-preview"><img src={item.url} alt={`Cropped export ${item.name}`} /></div>
                  <strong className="rs-result-name" title={item.name}>{item.name}</strong>
                  <div className="rs-stats"><span>{item.width} × {item.height}px · <b>{formatBytes(item.size)}</b></span></div>
                  <div className="rs-result-actions">
                    <button type="button" className="rs-btn rs-btn-sm" onClick={() => saveUrl(item.url, item.name)}>Download</button>
                    <a className="rs-btn rs-btn-sm rs-btn-ghost" href={item.url} target="_blank" rel="noreferrer">Open</a>
                    <button type="button" className="rs-btn rs-btn-sm rs-btn-ghost" onClick={() => removeResult(item.id)}>Remove</button>
                  </div>
                </article>
              ))}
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
          @media(min-width:1000px){.rs-grid{grid-template-columns:minmax(0,7fr) minmax(0,5fr);align-items:start}}
          .rs-card{padding:18px;border:1px solid var(--line);border-radius:18px;background:#fff;box-shadow:0 1px 2px rgba(23,32,51,.04),0 8px 24px rgba(23,32,51,.04)}
          .rs-card-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
          .rs-card h3,.rs-results h3{margin:0;font-size:15px}
          .rs-count{padding:3px 9px;border-radius:999px;background:var(--soft);color:var(--muted);font-size:11px;font-weight:700}
          .rs-drop{position:relative;display:grid;gap:6px;min-height:260px;align-content:center;justify-items:center;padding:24px;border:1.5px dashed #d6deea;border-radius:16px;background:linear-gradient(135deg,#fff7f2,#fff);text-align:center;cursor:pointer;transition:border-color .18s,box-shadow .18s,transform .18s}
          .rs-drop:hover,.rs-drop:focus-within,.rs-drop.is-drag{border-color:var(--brand);box-shadow:0 0 0 4px rgba(255,90,31,.1)}
          .rs-drop.is-drag{transform:scale(1.01)}
          .rs-drop strong{font-size:14px;overflow-wrap:anywhere}
          .rs-drop small{color:var(--muted);font-size:11.5px;line-height:1.5}
          .rs-drop-icon{display:grid;width:42px;height:42px;place-items:center;border-radius:13px;color:#c44b20;background:#fff0e8;font-size:26px}
          .rs-drop input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
          .rs-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-bottom:12px}
          .rs-toolbar-spacer{flex:1}
          .rs-tool{position:relative;display:inline-flex;align-items:center;padding:7px 11px;border:1px solid var(--line);border-radius:10px;background:#fff;color:#2a3550;font-size:11.5px;font-weight:600;cursor:pointer;transition:border-color .15s,background .15s}
          .rs-tool:hover:not(:disabled){border-color:#ffb08f;background:#fff7f2}
          .rs-tool:disabled{opacity:.5;cursor:not-allowed}
          .rs-tool-quiet{border-style:dashed;color:var(--muted)}
          .rs-tool-file input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
          .rs-stage-wrap{display:grid;place-items:center;padding:26px 24px;border:1px solid var(--line);border-radius:14px;background:conic-gradient(#f1f3f7 25%,#fff 0 50%,#f1f3f7 0 75%,#fff 0) 0 0/18px 18px}
          .rs-stage{position:relative;max-width:100%;touch-action:none;user-select:none;cursor:crosshair}
          .rs-canvas{display:block;width:100%;height:100%;border-radius:4px;box-shadow:0 4px 18px rgba(23,32,51,.22);pointer-events:none}
          .rs-dim{position:absolute;inset:0;width:100%;height:100%;border-radius:4px;pointer-events:none}
          .rs-box{position:absolute;z-index:2;box-sizing:border-box;border:2px solid #fff;box-shadow:0 0 0 1px rgba(23,32,51,.65),inset 0 0 0 1px rgba(23,32,51,.65);cursor:move;touch-action:none}
          .rs-box:focus-visible{outline:3px solid var(--brand);outline-offset:3px}
          .rs-box.is-ellipse{border-radius:50%}
          .rs-grid-lines{position:absolute;inset:0;pointer-events:none;background:linear-gradient(to right,transparent calc(33.33% - .5px),rgba(255,255,255,.6) 33.33%,transparent calc(33.33% + .5px),transparent calc(66.66% - .5px),rgba(255,255,255,.6) 66.66%,transparent calc(66.66% + .5px)),linear-gradient(to bottom,transparent calc(33.33% - .5px),rgba(255,255,255,.6) 33.33%,transparent calc(33.33% + .5px),transparent calc(66.66% - .5px),rgba(255,255,255,.6) 66.66%,transparent calc(66.66% + .5px))}
          .rs-box-label{position:absolute;left:6px;top:6px;padding:2px 7px;border-radius:6px;background:var(--brand);color:#fff;font-size:10px;font-weight:700;white-space:nowrap;pointer-events:none;box-shadow:0 1px 4px rgba(0,0,0,.3)}
          .rs-handle{position:absolute;z-index:3;width:16px;height:16px;margin:-10px 0 0 -10px;border:2px solid var(--brand);border-radius:5px;background:#fff;box-shadow:0 1px 5px rgba(0,0,0,.45)}
          .rs-handle::after{content:"";position:absolute;inset:-9px}
          .rs-h-nw{left:0;top:0;cursor:nwse-resize}
          .rs-h-n{left:50%;top:0;cursor:ns-resize}
          .rs-h-ne{left:100%;top:0;cursor:nesw-resize}
          .rs-h-e{left:100%;top:50%;cursor:ew-resize}
          .rs-h-se{left:100%;top:100%;cursor:nwse-resize}
          .rs-h-s{left:50%;top:100%;cursor:ns-resize}
          .rs-h-sw{left:0;top:100%;cursor:nesw-resize}
          .rs-h-w{left:0;top:50%;cursor:ew-resize}
          .rs-fieldset{display:grid;gap:14px;min-width:0;margin:0;padding:0;border:0}
          .rs-fieldset:disabled{opacity:.6}
          .rs-seg{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:4px;padding:4px;border-radius:12px;background:var(--soft)}
          .rs-seg button{padding:9px 10px;border:0;border-radius:9px;background:transparent;color:#44506a;font-size:12px;font-weight:600;cursor:pointer;transition:background .15s,color .15s,box-shadow .15s}
          .rs-seg-sm button{padding:7px 8px;font-size:11.5px}
          .rs-seg button.is-active{background:#fff;color:#c44b20;box-shadow:0 1px 3px rgba(23,32,51,.12)}
          .rs-chips{display:flex;flex-wrap:wrap;gap:6px}
          .rs-chip{padding:6px 11px;border:1px solid var(--line);border-radius:10px;background:#fff;color:#2a3550;font-size:11.5px;font-weight:600;cursor:pointer;transition:border-color .15s,background .15s}
          .rs-chip:hover:not(:disabled){border-color:#ffb08f}
          .rs-chip.is-active{border-color:var(--brand);background:#fff3ec;color:#c44b20}
          .rs-chip:disabled{opacity:.5;cursor:not-allowed}
          .rs-ratio-custom{display:flex;align-items:center;gap:8px}
          .rs-four{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
          @media(max-width:520px){.rs-four{grid-template-columns:repeat(2,minmax(0,1fr))}.rs-hero{padding:18px}.rs-stage-wrap{padding:22px 16px}}
          .rs-field{display:grid;gap:6px;font-size:12px;font-weight:600;color:#2a3550}
          .rs-field b{color:#c44b20}
          .rs-inline{display:flex;align-items:center;gap:10px}
          .rs-inline code{color:var(--muted);font-size:11px}
          .rs-inline input[type="color"]{width:36px;height:28px;padding:0;border:1px solid var(--line);border-radius:8px;background:#fff;cursor:pointer}
          .rs-input{width:100%;min-width:0;padding:9px 11px;border:1px solid #d6deea;border-radius:11px;background:#fff;color:var(--ink);font-size:14px;outline:none;transition:border-color .15s,box-shadow .15s}
          .rs-input:focus{border-color:var(--brand);box-shadow:0 0 0 3px rgba(255,90,31,.12)}
          .rs-hint{margin:8px 0 0;color:var(--muted);font-size:11.5px;font-weight:400;line-height:1.5}
          .rs-field .rs-hint{margin:0}
          .rs-warn-text{color:#a45a00}
          .rs-sep{width:100%;margin:2px 0;border:0;border-top:1px solid var(--line)}
          input[type="range"]{width:100%;accent-color:var(--brand)}
          .rs-summary{margin-top:14px;padding:10px 12px;border:1px solid #ffe1d2;border-radius:12px;background:#fff7f2;color:#7a3b1f;font-size:12.5px}
          .rs-summary.is-invalid{border-color:#f5c2c0;background:#fff6f6;color:#b42318}
          .rs-actions{display:flex;flex-wrap:wrap;gap:10px;margin:14px 0 4px}
          .rs-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:11px 18px;border:0;border-radius:12px;background:linear-gradient(135deg,var(--brand),var(--brand-2));color:#fff;font-size:13px;font-weight:700;text-decoration:none;cursor:pointer;box-shadow:0 6px 16px rgba(255,90,31,.28);transition:transform .15s,box-shadow .15s,opacity .15s}
          .rs-btn:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 8px 20px rgba(255,90,31,.34)}
          .rs-btn:disabled{opacity:.55;cursor:not-allowed;box-shadow:none}
          .rs-btn-ghost{border:1px solid var(--line);background:#fff;color:#2a3550;box-shadow:none}
          .rs-btn-ghost:hover:not(:disabled){box-shadow:0 2px 8px rgba(23,32,51,.08)}
          .rs-btn-sm{padding:8px 14px;font-size:12px;box-shadow:none}
          .rs-message{margin:0;padding:11px 14px;border:1px solid #bfe8cf;border-radius:12px;background:#effaf3;color:#157a43;font-size:13px}
          .rs-message.is-error{border-color:#f5c2c0;background:#fff6f6;color:#b42318}
          .rs-results{display:grid;gap:14px}
          .rs-results-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
          .rs-result-grid{display:grid;gap:14px;grid-template-columns:repeat(auto-fill,minmax(250px,1fr))}
          .rs-result{display:grid;gap:10px;align-content:start}
          .rs-preview{display:grid;place-items:center;padding:8px;border:1px solid var(--line);border-radius:13px;background:conic-gradient(#f1f3f7 25%,#fff 0 50%,#f1f3f7 0 75%,#fff 0) 0 0/16px 16px}
          .rs-preview img{display:block;width:100%;max-height:240px;border-radius:8px;object-fit:contain}
          .rs-result-name{overflow:hidden;font-size:13px;text-overflow:ellipsis;white-space:nowrap}
          .rs-stats{display:grid;gap:3px;color:var(--muted);font-size:11.5px}
          .rs-stats b{color:var(--ink)}
          .rs-result-actions{display:flex;flex-wrap:wrap;gap:8px}
        `}</style>
      </div>
    </ToolShell>
  );
}