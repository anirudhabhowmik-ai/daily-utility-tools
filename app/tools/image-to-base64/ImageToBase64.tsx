"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, CSSProperties, DragEvent } from "react";
import ToolShell from "../ToolShell";

/* ───────────────────────── Types & constants ───────────────────────── */

type Mode = "encode" | "decode";
type OutFmt = "dataurl" | "base64" | "html" | "css" | "markdown";
type Conv = "original" | "image/jpeg" | "image/png" | "image/webp";
type Opts = { conv: Conv; quality: number; maxSide: number };
type Item = { id: string; file: File; url: string; status: "working" | "ok" | "error"; error: string; key: string; mime: string; b64: string; w: number; h: number; outBytes: number; processed: boolean };
type Decoded = { blob: Blob; mime: string; declared: string; ext: string; w: number; h: number; bytes: number; note: string };

const MAX_FILE = 25 * 1024 * 1024;
const MAX_TOTAL = 60 * 1024 * 1024;
const MAX_FILES = 20;
const MAX_B64 = 35000000;
const PREVIEW_CHARS = 12000;
const MAX_SIDES = [0, 2048, 1600, 1280, 1024, 800, 512, 256, 128, 64];
const OUT_FORMATS: [OutFmt, string][] = [["dataurl", "Data URL"], ["base64", "Base64 only"], ["html", "HTML img"], ["css", "CSS"], ["markdown", "Markdown"]];
const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp", "image/bmp": "bmp", "image/avif": "avif", "image/x-icon": "ico", "image/svg+xml": "svg" };
const IMAGE_NAME = /\.(jpe?g|png|webp|gif|bmp|avif|svg|ico)$/i;

/* ───────────────────────── Helpers ───────────────────────── */

const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(2)} MB`);
const fmtNum = (n: number) => n.toLocaleString("en-US");
const baseName = (name: string) => name.replace(/\.[^.]+$/, "") || "image";

function sniff(b: Uint8Array): string {
  const eq = (o: number, s: string) => s.split("").every((c, i) => b[o + i] === c.charCodeAt(0));
  if (b[0] === 0x89 && eq(1, "PNG")) return "image/png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (eq(0, "GIF87a") || eq(0, "GIF89a")) return "image/gif";
  if (eq(0, "RIFF") && eq(8, "WEBP")) return "image/webp";
  if (eq(0, "BM")) return "image/bmp";
  if (eq(4, "ftyp") && (eq(8, "avif") || eq(8, "avis"))) return "image/avif";
  if (b[0] === 0 && b[1] === 0 && b[2] === 1 && b[3] === 0) return "image/x-icon";
  const head = new TextDecoder().decode(b.subarray(0, Math.min(b.length, 512))).trimStart().toLowerCase();
  if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) return "image/svg+xml";
  return "";
}

function toB64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => { const s = String(r.result); resolve(s.slice(s.indexOf(",") + 1)); };
    r.onerror = () => reject(new Error("The file couldn't be read."));
    r.readAsDataURL(blob);
  });
}

async function measure(blob: Blob): Promise<{ w: number; h: number }> {
  try { const b = await createImageBitmap(blob); const r = { w: b.width, h: b.height }; b.close(); return r; } catch { /* fall back to <img> */ }
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<{ w: number; h: number }>((res, rej) => {
      const im = new Image(); im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => rej(new Error("The data isn't a valid image.")); im.src = url;
    });
  } finally { URL.revokeObjectURL(url); }
}

async function drawable(blob: Blob): Promise<{ src: CanvasImageSource; w: number; h: number; done: () => void }> {
  try { const b = await createImageBitmap(blob, { imageOrientation: "from-image" }); return { src: b, w: b.width, h: b.height, done: () => b.close() }; } catch { /* fall back */ }
  const url = URL.createObjectURL(blob);
  const im = await new Promise<HTMLImageElement>((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("This browser can't decode the image.")); i.src = url; });
  return { src: im, w: im.naturalWidth || 512, h: im.naturalHeight || 512, done: () => URL.revokeObjectURL(url) };
}

function canvasToBlob(c: HTMLCanvasElement, type: string, q?: number) {
  return new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("Image export failed."))), type, q));
}

async function encodeFile(f: File, o: Opts) {
  const head = new Uint8Array(await f.slice(0, 512).arrayBuffer());
  let mime = sniff(head) || (f.type.startsWith("image/") ? f.type : "") || (/\.svg$/i.test(f.name) ? "image/svg+xml" : "");
  if (!mime) throw new Error("This file doesn't look like a supported image.");
  const isSvg = mime === "image/svg+xml";
  let w = 0; let h = 0; let blob: Blob = f; let processed = false;
  if (isSvg) {
    try { const m = await measure(f); w = m.w; h = m.h; } catch { /* dimensions are optional */ }
  } else {
    const wants = o.conv !== "original" || o.maxSide > 0;
    let bmp: ImageBitmap | null = null;
    try { bmp = await createImageBitmap(f, { imageOrientation: "from-image" }); } catch { try { bmp = await createImageBitmap(f); } catch { bmp = null; } }
    if (bmp) { w = bmp.width; h = bmp.height; }
    if (wants) {
      if (!bmp) throw new Error("This browser can't decode the image, so it can't be optimized. Turn off optimization to encode it as-is.");
      const scale = o.maxSide > 0 ? Math.min(1, o.maxSide / Math.max(bmp.width, bmp.height)) : 1;
      const cw = Math.max(1, Math.round(bmp.width * scale)); const ch = Math.max(1, Math.round(bmp.height * scale));
      const target = o.conv !== "original" ? o.conv : ["image/jpeg", "image/png", "image/webp"].includes(mime) ? mime : "image/png";
      const cv = document.createElement("canvas"); cv.width = cw; cv.height = ch;
      const ctx = cv.getContext("2d");
      if (!ctx) { bmp.close(); throw new Error("Your browser couldn't create an image canvas."); }
      if (target === "image/jpeg") { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, cw, ch); }
      ctx.imageSmoothingQuality = "high"; ctx.drawImage(bmp, 0, 0, cw, ch); bmp.close();
      blob = await canvasToBlob(cv, target, target === "image/png" ? undefined : o.quality / 100);
      if (blob.type !== target) throw new Error(`This browser can't export ${target.split("/")[1].toUpperCase()}. Choose another format.`);
      mime = blob.type; w = cw; h = ch; processed = true;
    } else bmp?.close();
  }
  const b64 = await toB64(blob);
  if (b64.length > MAX_B64) throw new Error("The encoded text would be too large for this browser to handle.");
  return { mime, b64, w, h, outBytes: blob.size, processed };
}

function formatOutput(it: Item, fmt: OutFmt): string {
  const data = `data:${it.mime};base64,${it.b64}`;
  const alt = baseName(it.file.name).replace(/["<>\[\]]/g, "");
  if (fmt === "base64") return it.b64;
  if (fmt === "html") return `<img src="${data}" alt="${alt}"${it.w ? ` width="${it.w}" height="${it.h}"` : ""}>`;
  if (fmt === "css") return `background-image: url("${data}");`;
  if (fmt === "markdown") return `![${alt}](${data})`;
  return data;
}

async function decodeInput(raw: string): Promise<Decoded> {
  const s = raw.trim(); let declared = ""; let payload: string;
  const idx = s.indexOf("base64,");
  if (idx >= 0) {
    const d = s.lastIndexOf("data:", idx);
    if (d >= 0) { const m = /^data:([^;,\s"'()]*)/i.exec(s.slice(d, d + 120)); declared = (m?.[1] ?? "").toLowerCase(); }
    const re = /[A-Za-z0-9+/_\-=\s]*/y; re.lastIndex = idx + 7; const m2 = re.exec(s); payload = m2 ? m2[0] : "";
  } else payload = s.replace(/^["'`]+|["'`;]+$/g, "");
  const stripped = payload.replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/").replace(/=+$/, "");
  if (!stripped) throw new Error("No Base64 data found. Paste a data URL, an HTML or CSS snippet containing one, or raw Base64.");
  if (!/^[A-Za-z0-9+/]+$/.test(stripped)) throw new Error("The text contains characters that aren't valid Base64.");
  if (stripped.length > MAX_B64) throw new Error("The encoded data exceeds the 25 MB decoded-image limit.");
  if (stripped.length % 4 === 1) throw new Error("The Base64 data is incomplete (its length is invalid).");
  const clean = stripped + "=".repeat((4 - (stripped.length % 4)) % 4);
  let binary: string;
  try { binary = atob(clean); } catch { throw new Error("The Base64 data is malformed."); }
  if (binary.length > MAX_FILE) throw new Error("The decoded image exceeds the 25 MB limit.");
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const mime = sniff(bytes);
  if (!mime) throw new Error("The data decoded successfully, but it isn't a supported image (PNG, JPEG, WebP, GIF, BMP, AVIF, ICO or SVG).");
  const blob = new Blob([bytes as unknown as BlobPart], { type: mime });
  const { w, h } = await measure(blob);
  const note = declared && declared !== mime && !(declared === "image/jpg" && mime === "image/jpeg") ? `The text says ${declared}, but the data is really ${mime}. Using the real type.` : "";
  return { blob, mime, declared, ext: EXT[mime] ?? "img", w, h, bytes: bytes.length, note };
}

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const a = document.createElement("a");
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ───────────────────────── Component ───────────────────────── */

export default function ImageToBase64() {
  const [mode, setMode] = useState<Mode>("encode");
  const [items, setItems] = useState<Item[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [optimize, setOptimize] = useState(false);
  const [conv, setConv] = useState<Conv>("image/webp");
  const [quality, setQuality] = useState(80);
  const [maxSide, setMaxSide] = useState(0);
  const [outFmt, setOutFmt] = useState<OutFmt>("dataurl");
  const [text, setText] = useState("");
  const [decoded, setDecoded] = useState<(Decoded & { url: string }) | null>(null);
  const [decoding, setDecoding] = useState(false);
  const [decodeError, setDecodeError] = useState("");
  const [dlFmt, setDlFmt] = useState<Conv>("original");
  const [dlQuality, setDlQuality] = useState(92);
  const [error, setError] = useState(""); const [flash, setFlash] = useState("");
  const [dragOver, setDragOver] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const textFileRef = useRef<HTMLInputElement | null>(null);
  const itemsRef = useRef<Item[]>([]);
  const runRef = useRef(0); const decRun = useRef(0);
  const decodedUrl = useRef(""); const flashTimer = useRef<number | undefined>(undefined);
  itemsRef.current = items;

  const opts = useMemo<Opts>(() => (optimize ? { conv, quality, maxSide } : { conv: "original", quality: 92, maxSide: 0 }), [optimize, conv, quality, maxSide]);
  const optsKey = `${opts.conv}|${opts.quality}|${opts.maxSide}`;

  const showFlash = useCallback((m: string) => { setFlash(m); window.clearTimeout(flashTimer.current); flashTimer.current = window.setTimeout(() => setFlash(""), 1800); }, []);

  useEffect(() => () => {
    window.clearTimeout(flashTimer.current);
    itemsRef.current.forEach((i) => URL.revokeObjectURL(i.url));
    if (decodedUrl.current) URL.revokeObjectURL(decodedUrl.current);
  }, []);

  /* ── Encode: add files ── */
  const addFiles = useCallback((list: File[]) => {
    const images = list.filter((f) => f.type.startsWith("image/") || IMAGE_NAME.test(f.name));
    if (!images.length) { setError("No image files found. Choose PNG, JPEG, WebP, GIF, BMP, AVIF, ICO or SVG images."); return; }
    const next = [...itemsRef.current]; let total = next.reduce((a, i) => a + i.file.size, 0); const skipped: string[] = []; let firstNew = "";
    for (const f of images) {
      if (next.length >= MAX_FILES) { skipped.push(`Only ${MAX_FILES} images can be added at once.`); break; }
      if (f.size > MAX_FILE) { skipped.push(`${f.name} is larger than 25 MB.`); continue; }
      if (total + f.size > MAX_TOTAL) { skipped.push(`${f.name} would exceed the 60 MB total limit.`); continue; }
      total += f.size;
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
      if (!firstNew) firstNew = id;
      next.push({ id, file: f, url: URL.createObjectURL(f), status: "working", error: "", key: "", mime: "", b64: "", w: 0, h: 0, outBytes: 0, processed: false });
    }
    setError(skipped.length ? Array.from(new Set(skipped)).join(" ") : "");
    if (next.length !== itemsRef.current.length) { setItems(next); setSelectedId((cur) => cur || firstNew); }
  }, []);

  // (Re)encode whatever is new or was encoded with different options.
  const sig = items.map((i) => i.id).join(",");
  useEffect(() => {
    if (!itemsRef.current.length) return;
    const run = ++runRef.current;
    const t = window.setTimeout(async () => {
      for (const it of itemsRef.current) {
        if (runRef.current !== run) return;
        if (it.status === "ok" && it.key === optsKey) continue;
        setItems((p) => p.map((x) => (x.id === it.id ? { ...x, status: "working" } : x)));
        try {
          const r = await encodeFile(it.file, opts);
          if (runRef.current !== run) return;
          setItems((p) => p.map((x) => (x.id === it.id ? { ...x, ...r, key: optsKey, status: "ok", error: "" } : x)));
        } catch (e) {
          if (runRef.current !== run) return;
          setItems((p) => p.map((x) => (x.id === it.id ? { ...x, key: optsKey, status: "error", error: e instanceof Error ? e.message : "Encoding failed." } : x)));
        }
      }
    }, 200);
    return () => { window.clearTimeout(t); runRef.current++; };
  }, [sig, opts, optsKey]);

  useEffect(() => {
    if (mode !== "encode") return;
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
      if (files.length) { e.preventDefault(); addFiles(files); }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [mode, addFiles]);

  /* ── Decode: live ── */
  useEffect(() => {
    if (mode !== "decode") return;
    const run = ++decRun.current;
    if (!text.trim()) { setDecoded(null); setDecodeError(""); setDecoding(false); return () => { decRun.current++; }; }
    setDecoding(true);
    const t = window.setTimeout(async () => {
      try {
        const d = await decodeInput(text);
        if (decRun.current !== run) return;
        const url = URL.createObjectURL(d.blob);
        if (decodedUrl.current) URL.revokeObjectURL(decodedUrl.current);
        decodedUrl.current = url; setDecoded({ ...d, url }); setDecodeError("");
      } catch (e) {
        if (decRun.current !== run) return;
        setDecoded(null); setDecodeError(e instanceof Error ? e.message : "Base64 decoding failed.");
      } finally { if (decRun.current === run) setDecoding(false); }
    }, 350);
    return () => { window.clearTimeout(t); decRun.current++; };
  }, [text, mode]);

  /* ── Actions ── */
  function removeItem(id: string) {
    const it = items.find((x) => x.id === id); if (it) URL.revokeObjectURL(it.url);
    const rest = items.filter((x) => x.id !== id); setItems(rest);
    if (selectedId === id) setSelectedId(rest[0]?.id ?? "");
  }
  function clearItems() { items.forEach((i) => URL.revokeObjectURL(i.url)); setItems([]); setSelectedId(""); setError(""); }
  function reset() {
    clearItems(); setMode("encode"); setOptimize(false); setConv("image/webp"); setQuality(80); setMaxSide(0); setOutFmt("dataurl");
    setText(""); setDecoded(null); setDecodeError(""); setDlFmt("original"); setDlQuality(92); setFlash("");
    if (decodedUrl.current) { URL.revokeObjectURL(decodedUrl.current); decodedUrl.current = ""; }
  }
  function onFilePick(e: ChangeEvent<HTMLInputElement>) { const fs = Array.from(e.currentTarget.files ?? []); if (fs.length) addFiles(fs); e.currentTarget.value = ""; }
  async function loadTextFile(f: File) {
    if (f.size > 40 * 1024 * 1024) { setDecodeError("That text file is larger than 40 MB."); return; }
    setText(await f.text());
  }
  function onDrop(e: DragEvent<HTMLElement>) {
    e.preventDefault(); setDragOver(false);
    const fs = Array.from(e.dataTransfer.files ?? []); if (!fs.length) return;
    if (mode === "encode") addFiles(fs); else void loadTextFile(fs[0]);
  }
  async function copyText(value: string, label: string) {
    try { await navigator.clipboard.writeText(value); }
    catch {
      const ta = document.createElement("textarea"); ta.value = value; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select(); const ok = document.execCommand("copy"); ta.remove();
      if (!ok) { setError("Couldn't copy to the clipboard. Download the text file instead."); return; }
    }
    setError(""); showFlash(`${label} copied`);
  }
  async function pasteFromClipboard() {
    try { setText(await navigator.clipboard.readText()); }
    catch { setDecodeError("Clipboard access was blocked. Paste into the box with Ctrl+V instead."); }
  }

  const sel = items.find((i) => i.id === selectedId) ?? items[0];
  const okItems = items.filter((i) => i.status === "ok");
  const outText = useMemo(() => (sel && sel.status === "ok" ? formatOutput(sel, outFmt) : ""), [sel, outFmt]);
  const outExt = outFmt === "html" ? "html" : outFmt === "css" ? "css" : outFmt === "markdown" ? "md" : "txt";
  const working = items.some((i) => i.status === "working");

  function downloadOutput() { if (sel && outText) saveBlob(new Blob([outText], { type: "text/plain;charset=utf-8" }), `${baseName(sel.file.name)}-base64.${outExt}`); }
  function downloadAll() {
    if (!okItems.length) return;
    const data = okItems.map((i) => ({ name: i.file.name, mime: i.mime, width: i.w || undefined, height: i.h || undefined, bytes: i.outBytes, dataUrl: `data:${i.mime};base64,${i.b64}` }));
    saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }), "images-base64.json");
  }

  async function downloadDecoded() {
    if (!decoded) return;
    if (dlFmt === "original") { saveBlob(decoded.blob, `decoded-image.${decoded.ext}`); return; }
    try {
      const d = await drawable(decoded.blob);
      const cv = document.createElement("canvas"); cv.width = d.w; cv.height = d.h;
      const ctx = cv.getContext("2d"); if (!ctx) { d.done(); throw new Error("Your browser couldn't create an image canvas."); }
      if (dlFmt === "image/jpeg") { ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, d.w, d.h); }
      ctx.drawImage(d.src, 0, 0, d.w, d.h); d.done();
      const out = await canvasToBlob(cv, dlFmt, dlFmt === "image/png" ? undefined : dlQuality / 100);
      if (out.type !== dlFmt) throw new Error(`This browser can't export ${dlFmt.split("/")[1].toUpperCase()}. Choose another format.`);
      saveBlob(out, `decoded-image.${EXT[dlFmt]}`);
    } catch (e) { setDecodeError(e instanceof Error ? e.message : "Conversion failed."); }
  }

  const fill = (v: number, min: number, max: number) => ({ "--p": `${((v - min) / (max - min)) * 100}%` }) as CSSProperties;
  const checker = "conic-gradient(#e2e8f0 25%,#f8fafc 0 50%,#e2e8f0 0 75%,#f8fafc 0) 0 0/14px 14px";
  const shownText = outText.length > PREVIEW_CHARS ? `${outText.slice(0, PREVIEW_CHARS)}…` : outText;
  const gifNote = optimize && items.some((i) => i.file.type === "image/gif" || /\.gif$/i.test(i.file.name));
  const totalOrig = okItems.reduce((a, i) => a + i.file.size, 0); const totalOut = okItems.reduce((a, i) => a + i.outBytes, 0);

  const seg = <T extends string,>(label: string, value: T, options: [T, string][], onChange: (v: T) => void) => (
    <div className="ib-seg" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? "is-on" : ""} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );

  return (
    <ToolShell title="Image to Base64" wide onReset={reset}>
      <div className="ib">
        <header className="ib-head">
          <div>
            <h2>Convert images to Base64 and back</h2>
            <p>Encode one or many images into data URLs, HTML, CSS or Markdown, optimize them first to shrink the text, or decode Base64 into a downloadable image.</p>
          </div>
          <span className="ib-badge">Private: nothing is uploaded</span>
        </header>

        <div className="ib-tabs" role="tablist" aria-label="Mode">
          {([["encode", "Image to Base64"], ["decode", "Base64 to image"]] as [Mode, string][]).map(([m, l]) => (
            <button key={m} type="button" role="tab" aria-selected={mode === m} className={`ib-tab${mode === m ? " is-active" : ""}`} onClick={() => { setMode(m); setError(""); }}>{l}</button>
          ))}
        </div>

        <input ref={inputRef} className="ib-hidden" type="file" accept="image/*,.svg,.ico" multiple onChange={onFilePick} />
        <input ref={textFileRef} className="ib-hidden" type="file" accept=".txt,.html,.css,.md,.json,text/*" onChange={(e) => { const f = e.currentTarget.files?.[0]; if (f) void loadTextFile(f); e.currentTarget.value = ""; }} />

        {mode === "encode" ? (
          <div className="ib-grid">
            <section className="ib-card ib-pad" aria-label="Input">
              <h3>Images</h3>
              <div className={`ib-drop${dragOver ? " is-over" : ""}`} role="button" tabIndex={0}
                onClick={() => inputRef.current?.click()} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inputRef.current?.click(); } }}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={onDrop}>
                <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="9" cy="9" r="1.8" /><path d="m21 15-4.5-4.5L6 21" /></svg>
                <strong>Drop images here</strong>
                <span>Click to browse or paste with Ctrl+V. You can add several at once.</span>
                <small>PNG, JPEG, WebP, GIF, BMP, AVIF, ICO or SVG. Up to {MAX_FILES} files, 25 MB each.</small>
              </div>

              {items.length > 0 && (
                <>
                  <div className="ib-listhead"><span className="ib-label">{items.length} image{items.length === 1 ? "" : "s"}</span><button type="button" className="ib-btn ib-btn-ghost" onClick={clearItems}>Clear all</button></div>
                  <ul className="ib-list">
                    {items.map((it) => (
                      <li key={it.id} className={it.id === sel?.id ? "is-on" : ""}>
                        <button type="button" className="ib-item" onClick={() => setSelectedId(it.id)}>
                          <span className="ib-thumb" style={{ background: checker }}><img src={it.url} alt="" /></span>
                          <span className="ib-item-text">
                            <strong title={it.file.name}>{it.file.name}</strong>
                            <small>{fmtBytes(it.file.size)}{it.status === "ok" && it.processed ? ` → ${fmtBytes(it.outBytes)}` : ""}</small>
                          </span>
                          <span className={`ib-status is-${it.status}`}>{it.status === "working" ? "Encoding…" : it.status === "ok" ? "Ready" : "Failed"}</span>
                        </button>
                        <button type="button" className="ib-x" aria-label={`Remove ${it.file.name}`} onClick={() => removeItem(it.id)}>×</button>
                        {it.status === "error" && <p className="ib-item-err">{it.error}</p>}
                      </li>
                    ))}
                  </ul>
                </>
              )}

              <label className="ib-check">
                <span className="ib-check-text"><strong>Optimize before encoding</strong><small>Convert the format, compress or shrink the image to get shorter text.</small></span>
                <input className="ib-switch" type="checkbox" role="switch" checked={optimize} onChange={(e) => setOptimize(e.currentTarget.checked)} />
              </label>
              {optimize && (
                <div className="ib-opts">
                  <div className="ib-field"><span className="ib-label">Output format</span>{seg<Conv>("Output format", conv, [["original", "Keep"], ["image/webp", "WebP"], ["image/jpeg", "JPEG"], ["image/png", "PNG"]], setConv)}</div>
                  {(conv === "image/webp" || conv === "image/jpeg") && (
                    <label className="ib-field">
                      <span className="ib-field-top"><span className="ib-label">Quality</span><output>{quality}%</output></span>
                      <input type="range" min={30} max={100} step={1} value={quality} style={fill(quality, 30, 100)} onChange={(e) => setQuality(Number(e.currentTarget.value))} />
                    </label>
                  )}
                  <label className="ib-field">
                    <span className="ib-label">Longest side</span>
                    <select className="ib-input" value={maxSide} onChange={(e) => setMaxSide(Number(e.currentTarget.value))}>{MAX_SIDES.map((n) => <option key={n} value={n}>{n === 0 ? "Original size" : `${n} px (never enlarges)`}</option>)}</select>
                  </label>
                  {gifNote && <p className="ib-note">Animated GIFs are flattened to a single frame when optimized. Turn optimization off to keep the animation.</p>}
                  <p className="ib-note">SVG images are always encoded as-is.</p>
                </div>
              )}
            </section>

            <section className="ib-card ib-pad" aria-label="Output">
              <h3>Output</h3>
              {!sel ? <p className="ib-empty">Add an image to see its Base64 here.</p> : (
                <>
                  <div className="ib-seltop">
                    <span className="ib-thumb ib-thumb-lg" style={{ background: checker }}><img src={sel.url} alt={`Preview of ${sel.file.name}`} /></span>
                    <dl className="ib-stats">
                      <div><dt>File</dt><dd title={sel.file.name}>{sel.file.name}</dd></div>
                      <div><dt>Type</dt><dd>{sel.status === "ok" ? sel.mime : "…"}</dd></div>
                      <div><dt>Size</dt><dd>{sel.w ? `${sel.w} × ${sel.h} px` : "n/a"}</dd></div>
                      <div><dt>Binary</dt><dd>{sel.status === "ok" ? fmtBytes(sel.outBytes) : fmtBytes(sel.file.size)}</dd></div>
                      <div><dt>Text length</dt><dd>{sel.status === "ok" ? `${fmtNum(outText.length)} chars` : "…"}</dd></div>
                    </dl>
                  </div>
                  <div className="ib-field"><span className="ib-label">Format</span>{seg<OutFmt>("Output format", outFmt, OUT_FORMATS, setOutFmt)}</div>
                  <textarea className="ib-code" readOnly rows={9} spellCheck={false} aria-label="Encoded output"
                    value={sel.status === "ok" ? shownText : sel.status === "error" ? sel.error : "Encoding…"} onFocus={(e) => e.currentTarget.select()} />
                  {outText.length > PREVIEW_CHARS && <p className="ib-note">Showing the first {fmtNum(PREVIEW_CHARS)} of {fmtNum(outText.length)} characters. Copy and Download always include everything.</p>}
                  <div className="ib-row ib-wrap">
                    <button type="button" className="ib-btn ib-btn-primary" disabled={!outText} onClick={() => void copyText(outText, "Output")}>Copy</button>
                    <button type="button" className="ib-btn" disabled={!outText} onClick={downloadOutput}>Download .{outExt}</button>
                    {okItems.length > 1 && <button type="button" className="ib-btn" onClick={downloadAll}>All as JSON</button>}
                  </div>
                  {okItems.length > 0 && !working && (
                    <p className="ib-note">{okItems.length} image{okItems.length === 1 ? "" : "s"} ready. Binary size {fmtBytes(totalOrig)}{totalOut !== totalOrig ? ` → ${fmtBytes(totalOut)}` : ""}. Base64 text is about 33% larger than the binary.</p>
                  )}
                </>
              )}
            </section>
          </div>
        ) : (
          <div className="ib-grid">
            <section className="ib-card ib-pad" aria-label="Input">
              <h3>Base64 input</h3>
              <textarea className="ib-code ib-code-in" rows={13} spellCheck={false} value={text} onChange={(e) => setText(e.currentTarget.value)}
                onDragOver={(e) => e.preventDefault()} onDrop={onDrop}
                placeholder={"Paste a data URL, raw Base64, or an HTML/CSS snippet that contains one.\n\ndata:image/png;base64,iVBORw0KGgo..."} aria-label="Base64 input" />
              <div className="ib-row ib-wrap">
                <button type="button" className="ib-btn" onClick={() => void pasteFromClipboard()}>Paste</button>
                <button type="button" className="ib-btn" onClick={() => textFileRef.current?.click()}>Load text file</button>
                <button type="button" className="ib-btn ib-btn-ghost" disabled={!text} onClick={() => setText("")}>Clear</button>
                <span className="ib-dim">{text ? `${fmtNum(text.length)} characters` : ""}</span>
              </div>
              <p className="ib-note">Decoding starts automatically. Standard and URL-safe Base64 both work, line breaks are ignored, and missing padding is fixed for you. The image type is detected from the data itself.</p>
            </section>

            <section className="ib-card ib-pad" aria-label="Result">
              <h3>Image</h3>
              {decoding && !decoded ? <p className="ib-empty">Decoding…</p> : decoded ? (
                <>
                  <div className="ib-preview" style={{ background: checker }}><img src={decoded.url} alt="Decoded image preview" /></div>
                  <dl className="ib-stats ib-stats-grid">
                    <div><dt>Type</dt><dd>{decoded.mime}</dd></div>
                    <div><dt>Size</dt><dd>{decoded.w ? `${decoded.w} × ${decoded.h} px` : "n/a"}</dd></div>
                    <div><dt>File size</dt><dd>{fmtBytes(decoded.bytes)}</dd></div>
                  </dl>
                  {decoded.note && <p className="ib-note ib-warn">{decoded.note}</p>}
                  <div className="ib-field"><span className="ib-label">Download as</span>{seg<Conv>("Download format", dlFmt, [["original", `Original (${decoded.ext.toUpperCase()})`], ["image/png", "PNG"], ["image/jpeg", "JPEG"], ["image/webp", "WebP"]], setDlFmt)}</div>
                  {(dlFmt === "image/jpeg" || dlFmt === "image/webp") && (
                    <label className="ib-field">
                      <span className="ib-field-top"><span className="ib-label">Quality</span><output>{dlQuality}%</output></span>
                      <input type="range" min={50} max={100} step={1} value={dlQuality} style={fill(dlQuality, 50, 100)} onChange={(e) => setDlQuality(Number(e.currentTarget.value))} />
                    </label>
                  )}
                  <button type="button" className="ib-btn ib-btn-primary" onClick={() => void downloadDecoded()}>Download image</button>
                </>
              ) : <p className="ib-empty">{decodeError ? "Fix the input to see the image." : "The decoded image will appear here."}</p>}
            </section>
          </div>
        )}

        {mode === "decode" && decodeError && <p className="ib-message is-error" role="alert">{decodeError}</p>}
        {mode === "encode" && (error || flash) && <p className={`ib-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || flash}</p>}
        {mode === "decode" && !decodeError && flash && <p className="ib-message" role="status">{flash}</p>}

        <style jsx global>{`
          .ib{--ink:#0f172a;--muted:#64748b;--line:#e2e8f0;--soft:#f1f5f9;--accent:#e8541e;--accent-dark:#c2410c;--accent-soft:#fff1ea;display:grid;gap:18px;color:var(--ink);font-size:14px}
          .ib *,.ib *::before,.ib *::after{box-sizing:border-box}
          .ib .ib-head{display:flex;justify-content:space-between;align-items:flex-start;gap:14px;flex-wrap:wrap}
          .ib .ib-head h2{margin:0 0 4px;font-size:22px;line-height:1.2;letter-spacing:-.015em}
          .ib .ib-head p{margin:0;max-width:66ch;color:var(--muted);font-size:13.5px;line-height:1.55}
          .ib .ib-badge{padding:7px 12px;border:1px solid #c7ecd6;border-radius:999px;background:#effaf3;color:#166534;font-size:12px;font-weight:600}
          .ib .ib-hidden{position:absolute;width:1px;height:1px;opacity:0;pointer-events:none}
          .ib .ib-tabs{display:inline-flex;width:fit-content;padding:4px;border-radius:14px;background:var(--soft)}
          .ib .ib-tab{padding:9px 18px;border:0;border-radius:10px;background:none;color:var(--muted);font-size:13.5px;font-weight:700;cursor:pointer}
          .ib .ib-tab.is-active{background:#fff;color:var(--ink);box-shadow:0 1px 4px rgba(15,23,42,.15)}
          .ib .ib-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;align-items:start}
          .ib .ib-card{min-width:0;border:1px solid var(--line);border-radius:18px;background:#fff;box-shadow:0 1px 2px rgba(15,23,42,.04),0 8px 24px -12px rgba(15,23,42,.12)}
          .ib .ib-pad{display:grid;gap:14px;padding:18px}
          .ib .ib-pad h3{margin:0;font-size:16px}
          .ib .ib-drop{display:grid;justify-items:center;gap:6px;min-height:170px;align-content:center;padding:22px 18px;border:1.5px dashed #cbd5e1;border-radius:14px;background:linear-gradient(160deg,#fff7f2,#f8fafc 60%);color:var(--muted);text-align:center;cursor:pointer;transition:border-color .15s,background .15s}
          .ib .ib-drop:hover,.ib .ib-drop:focus-visible,.ib .ib-drop.is-over{border-color:var(--accent);background:linear-gradient(160deg,#ffece2,#fff)}
          .ib .ib-drop svg{color:var(--accent)}
          .ib .ib-drop strong{color:var(--ink);font-size:16px}
          .ib .ib-drop span{max-width:38ch;line-height:1.5}
          .ib .ib-drop small{font-size:12px}
          .ib .ib-listhead{display:flex;justify-content:space-between;align-items:center}
          .ib .ib-label{color:#334155;font-size:12.5px;font-weight:600}
          .ib .ib-dim{color:var(--muted);font-size:12px}
          .ib .ib-list{display:grid;gap:8px;margin:0;padding:0;list-style:none;max-height:300px;overflow:auto}
          .ib .ib-list li{position:relative;border:1px solid var(--line);border-radius:12px;background:#fff;transition:border-color .15s}
          .ib .ib-list li.is-on{border-color:var(--accent);box-shadow:0 0 0 3px rgba(232,84,30,.12)}
          .ib .ib-item{display:grid;grid-template-columns:44px minmax(0,1fr) auto;gap:10px;align-items:center;width:100%;padding:8px 36px 8px 8px;border:0;background:none;text-align:left;cursor:pointer}
          .ib .ib-thumb{display:block;width:44px;height:44px;border-radius:9px;overflow:hidden;box-shadow:0 0 0 1px var(--line)}
          .ib .ib-thumb img{display:block;width:100%;height:100%;object-fit:cover}
          .ib .ib-thumb-lg{flex:none;width:92px;height:92px;border-radius:12px}
          .ib .ib-item-text{display:grid;min-width:0}
          .ib .ib-item-text strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
          .ib .ib-item-text small{color:var(--muted);font-size:12px}
          .ib .ib-status{padding:2px 9px;border-radius:999px;font-size:11.5px;font-weight:700;background:var(--soft);color:#475569}
          .ib .ib-status.is-ok{background:#e7f8ee;color:#166534}
          .ib .ib-status.is-error{background:#fee4e2;color:#b42318}
          .ib .ib-x{position:absolute;top:50%;right:8px;width:22px;height:22px;margin-top:-11px;border:0;border-radius:50%;background:var(--soft);color:#475569;font-size:15px;line-height:1;cursor:pointer}
          .ib .ib-x:hover{background:#e2e8f0}
          .ib .ib-item-err{margin:0;padding:0 10px 9px;color:#b42318;font-size:12px;line-height:1.4}
          .ib .ib-opts{display:grid;gap:14px;padding:14px;border:1px solid var(--line);border-radius:14px;background:#fafbfc}
          .ib .ib-field{display:grid;gap:8px}
          .ib .ib-field-top{display:flex;justify-content:space-between;align-items:center;gap:8px}
          .ib .ib-field-top output{padding:2px 8px;border-radius:999px;background:var(--soft);color:#475569;font-size:11.5px;font-weight:600;font-variant-numeric:tabular-nums}
          .ib .ib-input{width:100%;min-height:40px;padding:8px 11px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:var(--ink);font-size:14px;font-weight:500}
          .ib .ib-seg{display:inline-flex;flex-wrap:wrap;padding:3px;border-radius:11px;background:var(--soft);width:fit-content;max-width:100%}
          .ib .ib-seg button{padding:7px 12px;border:0;border-radius:8px;background:none;color:var(--muted);font-size:12.5px;font-weight:600;cursor:pointer}
          .ib .ib-seg button.is-on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(15,23,42,.15)}
          .ib input[type=range]{--p:50%;-webkit-appearance:none;appearance:none;display:block;width:100%;height:22px;margin:0;padding:0;border:0;background:transparent;cursor:pointer}
          .ib input[type=range]:focus{outline:none}
          .ib input[type=range]::-webkit-slider-runnable-track{height:6px;border-radius:999px;background:linear-gradient(to right,var(--accent) var(--p),#e2e8f0 var(--p))}
          .ib input[type=range]::-moz-range-track{height:6px;border-radius:999px;background:#e2e8f0}
          .ib input[type=range]::-moz-range-progress{height:6px;border-radius:999px;background:var(--accent)}
          .ib input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;box-sizing:border-box;width:18px;height:18px;margin-top:-6px;border:2px solid var(--accent);border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(15,23,42,.3);transition:transform .12s}
          .ib input[type=range]::-moz-range-thumb{box-sizing:border-box;width:18px;height:18px;border:2px solid var(--accent);border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(15,23,42,.3);transition:transform .12s}
          .ib input[type=range]:hover::-webkit-slider-thumb{transform:scale(1.12)}
          .ib input[type=range]:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 4px rgba(232,84,30,.25)}
          .ib input[type=range]:focus-visible::-moz-range-thumb{box-shadow:0 0 0 4px rgba(232,84,30,.25)}
          .ib .ib-check{display:flex;justify-content:space-between;align-items:center;gap:14px;padding:12px 14px;border:1px solid var(--line);border-radius:12px;background:#fff;cursor:pointer;transition:border-color .15s,background .15s}
          .ib .ib-check:hover{border-color:#cbd5e1;background:#fafbfc}
          .ib .ib-check-text{display:grid;gap:2px;min-width:0}
          .ib .ib-check-text strong{font-size:13px}
          .ib .ib-check-text small{color:var(--muted);font-size:12px;line-height:1.4}
          .ib .ib-switch{-webkit-appearance:none;appearance:none;position:relative;flex:none;width:42px;height:24px;margin:0;padding:0;border:0;border-radius:999px;background:#cbd5e1;cursor:pointer;transition:background .2s}
          .ib .ib-switch::after{content:"";position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(15,23,42,.35);transition:transform .2s}
          .ib .ib-switch:checked{background:var(--accent)}
          .ib .ib-switch:checked::after{transform:translateX(18px)}
          .ib .ib-seltop{display:flex;gap:14px;align-items:flex-start}
          .ib .ib-stats{display:grid;flex:1;min-width:0;gap:6px;margin:0}
          .ib .ib-stats div{display:flex;justify-content:space-between;gap:10px;font-size:12.5px}
          .ib .ib-stats dt{color:var(--muted)}
          .ib .ib-stats dd{margin:0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:700;text-align:right;font-variant-numeric:tabular-nums}
          .ib .ib-stats-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
          .ib .ib-stats-grid div{display:grid;gap:2px;padding:9px 11px;border:1px solid var(--line);border-radius:11px;background:#fafbfc}
          .ib .ib-stats-grid dd{text-align:left}
          .ib .ib-code{width:100%;padding:12px;border:1px solid #1e293b;border-radius:12px;background:#0f172a;color:#e2e8f0;font:12px/1.55 ui-monospace,SFMono-Regular,Consolas,monospace;resize:vertical;word-break:break-all}
          .ib .ib-code-in{background:#fff;border-color:#cbd5e1;color:var(--ink)}
          .ib .ib-preview{display:grid;place-items:center;min-height:220px;padding:14px;border-radius:14px;box-shadow:inset 0 0 0 1px var(--line)}
          .ib .ib-preview img{display:block;max-width:100%;max-height:380px;box-shadow:0 0 0 1px rgba(15,23,42,.15),0 10px 24px -10px rgba(15,23,42,.35)}
          .ib .ib-row{display:flex;gap:8px;align-items:center}
          .ib .ib-wrap{flex-wrap:wrap}
          .ib .ib-note{margin:0;color:var(--muted);font-size:12.5px;line-height:1.55}
          .ib .ib-warn{padding:9px 12px;border-radius:10px;background:#fffbeb;color:#92400e}
          .ib .ib-empty{margin:0;padding:34px 18px;border:1px dashed #cbd5e1;border-radius:12px;color:var(--muted);font-size:13px;line-height:1.5;text-align:center}
          .ib .ib-btn{min-height:38px;padding:8px 14px;border:1px solid #cbd5e1;border-radius:11px;background:#fff;color:var(--ink);font-size:13px;font-weight:700;cursor:pointer;transition:background .15s,transform .1s}
          .ib .ib-btn:hover{background:var(--soft)}
          .ib .ib-btn:active{transform:translateY(1px)}
          .ib .ib-btn:disabled{opacity:.5;cursor:not-allowed}
          .ib .ib-btn-primary{border-color:var(--accent);background:linear-gradient(180deg,#f0652f,#e8541e);color:#fff;box-shadow:0 6px 16px -6px rgba(232,84,30,.6)}
          .ib .ib-btn-primary:hover{background:linear-gradient(180deg,#e8541e,#d94a15)}
          .ib .ib-btn-ghost{border-color:transparent;background:transparent;color:#334155}
          .ib .ib-message{margin:0;padding:11px 14px;border:1px solid #c7ecd6;border-radius:12px;background:#effaf3;color:#166534;font-weight:600}
          .ib .ib-message.is-error{border-color:#fecdca;background:#fef3f2;color:#b42318}
          .ib button:focus-visible,.ib .ib-input:focus-visible,.ib .ib-code:focus-visible,.ib .ib-switch:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
          @media (max-width:900px){
            .ib .ib-grid{grid-template-columns:minmax(0,1fr)}
          }
          @media (max-width:480px){
            .ib .ib-seltop{flex-direction:column}
            .ib .ib-stats-grid{grid-template-columns:minmax(0,1fr)}
            .ib .ib-item{grid-template-columns:44px minmax(0,1fr)}
            .ib .ib-status{display:none}
          }
          @media (prefers-reduced-motion:reduce){
            .ib .ib-drop,.ib .ib-btn,.ib .ib-check,.ib .ib-switch,.ib .ib-switch::after,.ib .ib-list li{transition:none}
          }
        `}</style>
      </div>
    </ToolShell>
  );
}