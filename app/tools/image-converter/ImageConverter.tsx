"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

type Format = "image/png" | "image/jpeg" | "image/webp" | "image/avif";
type ResizeMode = "original" | "edge" | "percent" | "box";
type Status = "queued" | "working" | "done" | "error";

type Result = { url: string; blob: Blob; width: number; height: number; size: number; format: Format; name: string; comparable: boolean };
type Item = { id: string; file: File; thumb: string; status: Status; error?: string; result?: Result };

type Settings = {
  format: Format; quality: number; resizeMode: ResizeMode; maxEdge: number; percent: number; boxW: number; boxH: number;
  background: string; rotate: 0 | 90 | 180 | 270; flipH: boolean; flipV: boolean; suffix: string;
};

const MAX_FILES = 30;
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 120_000_000;
const MAX_OUTPUT_PIXELS = 60_000_000;
const MAX_SIDE = 16384;

const DEFAULTS: Settings = {
  format: "image/webp", quality: 82, resizeMode: "edge", maxEdge: 1920, percent: 100, boxW: 1280, boxH: 720,
  background: "#ffffff", rotate: 0, flipH: false, flipV: false, suffix: "-toolsab",
};

const PRESETS: Array<{ name: string; hint: string; patch: Partial<Settings> }> = [
  { name: "Web optimised", hint: "WebP · 1920px · 82%", patch: { format: "image/webp", quality: 82, resizeMode: "edge", maxEdge: 1920 } },
  { name: "Social post", hint: "JPEG · 1080px · 85%", patch: { format: "image/jpeg", quality: 85, resizeMode: "edge", maxEdge: 1080 } },
  { name: "Email friendly", hint: "JPEG · 1280px · 70%", patch: { format: "image/jpeg", quality: 70, resizeMode: "edge", maxEdge: 1280 } },
  { name: "Thumbnail", hint: "WebP · 400px · 75%", patch: { format: "image/webp", quality: 75, resizeMode: "edge", maxEdge: 400 } },
  { name: "Lossless PNG", hint: "PNG · original size", patch: { format: "image/png", resizeMode: "original" } },
];

const EXT: Record<Format, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/avif": "avif" };
const LABEL: Record<Format, string> = { "image/png": "PNG", "image/jpeg": "JPEG", "image/webp": "WebP", "image/avif": "AVIF" };
const IMAGE_EXT = /\.(png|jpe?g|webp|avif|gif|bmp|svg|ico|tiff?)$/i;

function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
function uid() { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`; }
function clamp(n: number, lo: number, hi: number) { return Math.min(hi, Math.max(lo, n)); }
function safeBase(name: string) { return (name.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]+/g, "_").trim() || "image"); }
function outName(file: File, s: Settings) { return `${safeBase(file.name)}${s.suffix.replace(/[\\/:*?"<>|]+/g, "")}.${EXT[s.format]}`; }

function targetSize(w: number, h: number, s: Settings) {
  const swap = s.rotate === 90 || s.rotate === 270;
  const sw = swap ? h : w; const sh = swap ? w : h;
  let scale = 1;
  if (s.resizeMode === "edge") scale = Math.min(1, s.maxEdge / Math.max(sw, sh));
  else if (s.resizeMode === "percent") scale = s.percent / 100;
  else if (s.resizeMode === "box") scale = Math.min(s.boxW / sw, s.boxH / sh, 1);
  return { width: Math.max(1, Math.round(sw * scale)), height: Math.max(1, Math.round(sh * scale)) };
}

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  try {
    const bmp = await createImageBitmap(file);
    return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = "async";
      img.src = url;
      await img.decode();
      const width = img.naturalWidth || img.width; const height = img.naturalHeight || img.height;
      if (!width || !height) throw new Error("empty");
      return { source: img, width, height, close: () => URL.revokeObjectURL(url) };
    } catch {
      URL.revokeObjectURL(url);
      throw new Error("This file could not be decoded as an image.");
    }
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: Format, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(`Your browser could not export ${LABEL[type]}.`))), type, type === "image/png" ? undefined : quality);
  });
}

function triggerDownload(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url; a.download = name; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
}

export default function ImageConverter() {
  const [items, setItems] = useState<Item[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [ranKey, setRanKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [progress, setProgress] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [split, setSplit] = useState(50);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [avifOk, setAvifOk] = useState(false);
  const cancelRef = useRef(false);
  const itemsRef = useRef<Item[]>([]);
  const settingsKey = useMemo(() => JSON.stringify(settings), [settings]);

  itemsRef.current = items;

  useEffect(() => {
    try {
      const c = document.createElement("canvas"); c.width = 1; c.height = 1;
      setAvifOk(c.toDataURL("image/avif").startsWith("data:image/avif"));
    } catch { setAvifOk(false); }
  }, []);

  useEffect(() => () => {
    itemsRef.current.forEach((i) => { URL.revokeObjectURL(i.thumb); if (i.result) URL.revokeObjectURL(i.result.url); });
  }, []);

  const patch = useCallback((p: Partial<Settings>) => setSettings((s) => ({ ...s, ...p })), []);

  const addFiles = useCallback((list: File[]) => {
    setError(""); setMessage("");
    const notes: string[] = [];
    const current = itemsRef.current;
    const known = new Set(current.map((i) => `${i.file.name}|${i.file.size}|${i.file.lastModified}`));
    const fresh: Item[] = [];
    let skippedType = 0; let skippedSize = 0; let skippedDup = 0; let skippedLimit = 0;
    for (const file of list) {
      if (!(file.type.startsWith("image/") || IMAGE_EXT.test(file.name))) { skippedType++; continue; }
      if (file.size > MAX_FILE_BYTES) { skippedSize++; continue; }
      const key = `${file.name}|${file.size}|${file.lastModified}`;
      if (known.has(key)) { skippedDup++; continue; }
      if (current.length + fresh.length >= MAX_FILES) { skippedLimit++; continue; }
      known.add(key);
      fresh.push({ id: uid(), file, thumb: URL.createObjectURL(file), status: "queued" });
    }
    if (skippedType) notes.push(`${skippedType} non-image file${skippedType > 1 ? "s" : ""} skipped`);
    if (skippedSize) notes.push(`${skippedSize} over 100 MB skipped`);
    if (skippedDup) notes.push(`${skippedDup} duplicate${skippedDup > 1 ? "s" : ""} skipped`);
    if (skippedLimit) notes.push(`limit of ${MAX_FILES} images reached`);
    if (fresh.length) {
      setItems((prev) => [...prev, ...fresh]);
      setSelectedId((id) => id || fresh[0].id);
    }
    if (notes.length) (fresh.length ? setMessage : setError)(`${fresh.length ? `${fresh.length} added. ` : ""}${notes.join(" · ")}.`);
    else if (fresh.length) setMessage(`${fresh.length} image${fresh.length > 1 ? "s" : ""} added.`);
  }, []);

  useEffect(() => {
    function onPaste(e: ClipboardEvent) {
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
      if (files.length) { e.preventDefault(); addFiles(files); }
    }
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addFiles]);

  function removeItem(id: string) {
    setItems((prev) => {
      const target = prev.find((i) => i.id === id);
      if (target) { URL.revokeObjectURL(target.thumb); if (target.result) URL.revokeObjectURL(target.result.url); }
      return prev.filter((i) => i.id !== id);
    });
    setSelectedId((cur) => (cur === id ? "" : cur));
  }

  function clearResults() {
    setItems((prev) => prev.map((i) => {
      if (i.result) URL.revokeObjectURL(i.result.url);
      return { ...i, status: "queued", error: undefined, result: undefined };
    }));
    setRanKey("");
  }

  function reset() {
    cancelRef.current = true;
    itemsRef.current.forEach((i) => { URL.revokeObjectURL(i.thumb); if (i.result) URL.revokeObjectURL(i.result.url); });
    setItems([]); setSettings(DEFAULTS); setRanKey(""); setSelectedId(""); setError(""); setMessage(""); setProgress(0); setBusy(false); setSplit(50);
  }

  function validate(): string {
    if (!items.length) return "Add at least one image first.";
    if (settings.resizeMode === "edge" && (!Number.isFinite(settings.maxEdge) || settings.maxEdge < 1 || settings.maxEdge > MAX_SIDE)) return `Maximum edge must be between 1 and ${MAX_SIDE.toLocaleString()} pixels.`;
    if (settings.resizeMode === "percent" && (!Number.isFinite(settings.percent) || settings.percent < 1 || settings.percent > 400)) return "Scale must be between 1% and 400%.";
    if (settings.resizeMode === "box" && (!(settings.boxW >= 1 && settings.boxW <= MAX_SIDE) || !(settings.boxH >= 1 && settings.boxH <= MAX_SIDE))) return `Width and height must be between 1 and ${MAX_SIDE.toLocaleString()} pixels.`;
    return "";
  }

  async function convertAll() {
    const problem = validate();
    if (problem) { setError(problem); return; }
    setError(""); setMessage("");
    cancelRef.current = false;
    setBusy(true); setProgress(0);
    const snapshot = settings; const key = JSON.stringify(snapshot);
    const ids = itemsRef.current.map((i) => i.id);
    let ok = 0; let fail = 0;
    for (let n = 0; n < ids.length; n++) {
      if (cancelRef.current) break;
      const id = ids[n];
      const input = itemsRef.current.find((i) => i.id === id);
      if (!input) continue;
      setItems((prev) => prev.map((i) => {
        if (i.id !== id) return i;
        if (i.result) URL.revokeObjectURL(i.result.url);
        return { ...i, status: "working", error: undefined, result: undefined };
      }));
      await new Promise((r) => setTimeout(r, 0));
      let decoded: Awaited<ReturnType<typeof decode>> | null = null;
      try {
        decoded = await decode(input.file);
        if (decoded.width * decoded.height > MAX_SOURCE_PIXELS) throw new Error("Image exceeds the 120-megapixel source limit.");
        const { width, height } = targetSize(decoded.width, decoded.height, snapshot);
        if (width > MAX_SIDE || height > MAX_SIDE) throw new Error(`Output side exceeds ${MAX_SIDE.toLocaleString()} px. Lower the scale.`);
        if (width * height > MAX_OUTPUT_PIXELS) throw new Error("Output dimensions exceed the safe browser limit.");
        const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Your browser could not create an image canvas.");
        if (snapshot.format === "image/jpeg") { ctx.fillStyle = snapshot.background; ctx.fillRect(0, 0, width, height); }
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
        const turned = snapshot.rotate === 90 || snapshot.rotate === 270;
        const dw = turned ? height : width; const dh = turned ? width : height;
        ctx.save();
        ctx.translate(width / 2, height / 2);
        ctx.rotate((snapshot.rotate * Math.PI) / 180);
        ctx.scale(snapshot.flipH ? -1 : 1, snapshot.flipV ? -1 : 1);
        ctx.drawImage(decoded.source, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
        const blob = await canvasToBlob(canvas, snapshot.format, snapshot.quality / 100);
        if (blob.type !== snapshot.format) throw new Error(`This browser exported ${blob.type || "an unknown format"} instead of ${LABEL[snapshot.format]}.`);
        const result: Result = {
          url: URL.createObjectURL(blob), blob, width, height, size: blob.size, format: snapshot.format, name: outName(input.file, snapshot),
          comparable: snapshot.rotate === 0 && !snapshot.flipH && !snapshot.flipV,
        };
        ok++;
        setItems((prev) => prev.map((i) => (i.id === id ? { ...i, status: "done", result } : i)));
      } catch (caught) {
        fail++;
        setItems((prev) => prev.map((i) => (i.id === id ? { ...i, status: "error", error: caught instanceof Error ? caught.message : "Conversion failed." } : i)));
      } finally {
        decoded?.close();
        setProgress(Math.round(((n + 1) / ids.length) * 100));
      }
    }
    setBusy(false);
    if (cancelRef.current) {
      setMessage(`Stopped after ${ok} image${ok === 1 ? "" : "s"}.`);
      setItems((prev) => prev.map((i) => (i.status === "working" ? { ...i, status: "queued" } : i)));
    } else {
      setRanKey(key);
      setMessage(`${ok} of ${ids.length} image${ids.length === 1 ? "" : "s"} converted to ${LABEL[snapshot.format]}${fail ? ` · ${fail} failed` : ""}.`);
    }
    setSelectedId((cur) => cur || ids[0] || "");
  }

  async function downloadZip() {
    const done = itemsRef.current.filter((i) => i.result);
    if (!done.length) return;
    setZipping(true); setError("");
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      const used = new Map<string, number>();
      for (const i of done) {
        const base = i.result!.name; const count = used.get(base) ?? 0; used.set(base, count + 1);
        const name = count ? base.replace(/(\.[^.]+)$/, `-${count + 1}$1`) : base;
        zip.file(name, i.result!.blob);
      }
      const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
      const url = URL.createObjectURL(blob);
      triggerDownload(url, `toolsab-images-${Date.now()}.zip`);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch { setError("The ZIP archive could not be created. Download images individually instead."); }
    finally { setZipping(false); }
  }

  const done = items.filter((i) => i.result);
  const totalIn = done.reduce((a, i) => a + i.file.size, 0);
  const totalOut = done.reduce((a, i) => a + (i.result?.size ?? 0), 0);
  const saved = totalIn ? Math.round((1 - totalOut / totalIn) * 100) : 0;
  const stale = done.length > 0 && ranKey !== "" && ranKey !== settingsKey;
  const selected = items.find((i) => i.id === selectedId && i.result) ?? done[0];
  const formats: Format[] = avifOk ? ["image/webp", "image/jpeg", "image/png", "image/avif"] : ["image/webp", "image/jpeg", "image/png"];

  return <ToolShell title="Image Converter" wide onReset={reset}><div className="ic">
    <div className="ic-hero">
      <div><span className="ic-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><h2>Batch convert, resize &amp; compress</h2><p>PNG, JPEG, WebP{avifOk ? " and AVIF" : ""} with presets, rotate and flip, side-by-side comparison and one-click ZIP export.</p></div>
      <span className="ic-badge">🔒 Files never leave your browser</span>
    </div>

    <div className="ic-layout">
      <div className="ic-col">
        <section className="ic-card">
          <div className="ic-card-head"><h3>1 · Add images</h3>{items.length > 0 && <span className="ic-count">{items.length}/{MAX_FILES}</span>}</div>
          <label className={`ic-drop${dragging ? " is-drag" : ""}`}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(Array.from(e.dataTransfer.files)); }}>
            <span className="ic-drop-icon">＋</span>
            <strong>{dragging ? "Drop to add" : "Drop images, click to browse, or paste"}</strong>
            <small>Up to {MAX_FILES} files · 100 MB each · PNG, JPG, WebP, AVIF, GIF, BMP, SVG</small>
            <input type="file" accept="image/*" multiple disabled={busy} onChange={(e) => { const picked = Array.from(e.currentTarget.files ?? []); e.currentTarget.value = ""; addFiles(picked); }} />
          </label>

          {items.length > 0 && <ul className="ic-list">
            {items.map((i) => <li key={i.id} className={`ic-row${i.id === selected?.id ? " is-active" : ""}`}>
              <button type="button" className="ic-thumb" onClick={() => i.result && setSelectedId(i.id)} aria-label={`Preview ${i.file.name}`}><img src={i.thumb} alt="" /></button>
              <div className="ic-meta">
                <strong title={i.file.name}>{i.file.name}</strong>
                <small>
                  {fmtBytes(i.file.size)}
                  {i.status === "done" && i.result && <> → <b className={i.result.size > i.file.size ? "ic-up" : "ic-down"}>{fmtBytes(i.result.size)}</b> · {i.result.width}×{i.result.height}</>}
                  {i.status === "error" && <span className="ic-err"> · {i.error}</span>}
                </small>
              </div>
              <span className={`ic-pill is-${i.status}`}>{i.status === "working" ? "Working…" : i.status === "done" ? "Done" : i.status === "error" ? "Failed" : "Queued"}</span>
              {i.result && <button type="button" className="ic-icon" onClick={() => triggerDownload(i.result!.url, i.result!.name)} title="Download" aria-label={`Download ${i.result.name}`}>⬇</button>}
              <button type="button" className="ic-icon" disabled={busy} onClick={() => removeItem(i.id)} title="Remove" aria-label={`Remove ${i.file.name}`}>✕</button>
            </li>)}
          </ul>}
          {items.length > 0 && <button type="button" className="ic-link" disabled={busy} onClick={() => { items.forEach((i) => { URL.revokeObjectURL(i.thumb); if (i.result) URL.revokeObjectURL(i.result.url); }); setItems([]); setSelectedId(""); setRanKey(""); setMessage(""); setError(""); }}>Clear all</button>}
        </section>

        <section className="ic-card">
          <div className="ic-card-head"><h3>Presets</h3></div>
          <div className="ic-presets">{PRESETS.map((p) => <button key={p.name} type="button" className="ic-preset" disabled={busy} onClick={() => patch(p.patch)}><strong>{p.name}</strong><small>{p.hint}</small></button>)}</div>
        </section>
      </div>

      <div className="ic-col">
        <section className="ic-card">
          <div className="ic-card-head"><h3>2 · Output settings</h3></div>

          <div className="ic-field"><span>Format</span>
            <div className="ic-seg" role="radiogroup" aria-label="Output format">{formats.map((f) => <button key={f} type="button" role="radio" aria-checked={settings.format === f} className={settings.format === f ? "on" : ""} disabled={busy} onClick={() => patch({ format: f })}>{LABEL[f]}</button>)}</div>
            <small>{settings.format === "image/png" ? "Lossless · best for graphics and transparency" : settings.format === "image/jpeg" ? "Smallest for photos · no transparency" : settings.format === "image/webp" ? "Modern and compact · keeps transparency" : "Best compression · slower to encode"}</small>
          </div>

          {settings.format !== "image/png" && <label className="ic-field"><span>Quality <b>{settings.quality}%</b></span>
            <input type="range" min={10} max={100} value={settings.quality} disabled={busy} onChange={(e) => patch({ quality: Number(e.target.value) })} />
          </label>}

          {settings.format === "image/jpeg" && <label className="ic-field"><span>Background for transparent areas</span>
            <div className="ic-color"><input type="color" value={settings.background} disabled={busy} onChange={(e) => patch({ background: e.target.value })} /><code>{settings.background.toUpperCase()}</code></div>
          </label>}

          <div className="ic-field"><span>Resize</span>
            <div className="ic-seg" role="radiogroup" aria-label="Resize mode">{([["original", "Original"], ["edge", "Max edge"], ["percent", "Scale %"], ["box", "Fit box"]] as Array<[ResizeMode, string]>).map(([m, l]) => <button key={m} type="button" role="radio" aria-checked={settings.resizeMode === m} className={settings.resizeMode === m ? "on" : ""} disabled={busy} onClick={() => patch({ resizeMode: m })}>{l}</button>)}</div>
            {settings.resizeMode === "edge" && <div className="ic-inline"><input className="tool-input" type="number" min={1} max={MAX_SIDE} value={settings.maxEdge} disabled={busy} onChange={(e) => patch({ maxEdge: Math.round(Number(e.target.value)) })} /><em>px longest side · never upscales</em></div>}
            {settings.resizeMode === "percent" && <div className="ic-inline"><input className="tool-input" type="number" min={1} max={400} value={settings.percent} disabled={busy} onChange={(e) => patch({ percent: Number(e.target.value) })} /><em>% of original size</em></div>}
            {settings.resizeMode === "box" && <div className="ic-inline"><input className="tool-input" type="number" min={1} max={MAX_SIDE} value={settings.boxW} disabled={busy} onChange={(e) => patch({ boxW: Math.round(Number(e.target.value)) })} aria-label="Box width" /><span>×</span><input className="tool-input" type="number" min={1} max={MAX_SIDE} value={settings.boxH} disabled={busy} onChange={(e) => patch({ boxH: Math.round(Number(e.target.value)) })} aria-label="Box height" /><em>px · fits inside, keeps ratio</em></div>}
          </div>

          <div className="ic-field"><span>Transform</span>
            <div className="ic-tools">
              <button type="button" disabled={busy} onClick={() => patch({ rotate: ((settings.rotate + 270) % 360) as Settings["rotate"] })}>⟲ Rotate left</button>
              <button type="button" disabled={busy} onClick={() => patch({ rotate: ((settings.rotate + 90) % 360) as Settings["rotate"] })}>⟳ Rotate right</button>
              <button type="button" className={settings.flipH ? "on" : ""} disabled={busy} onClick={() => patch({ flipH: !settings.flipH })}>⇋ Flip H</button>
              <button type="button" className={settings.flipV ? "on" : ""} disabled={busy} onClick={() => patch({ flipV: !settings.flipV })}>⇅ Flip V</button>
            </div>
            <small>Rotation {settings.rotate}°{settings.flipH || settings.flipV ? " · flipped" : ""}. EXIF orientation is applied automatically.</small>
          </div>

          <label className="ic-field"><span>File name suffix</span>
            <input className="tool-input" type="text" maxLength={30} value={settings.suffix} disabled={busy} onChange={(e) => patch({ suffix: e.target.value })} />
            <small>Example: {items[0] ? outName(items[0].file, settings) : `photo${settings.suffix}.${EXT[settings.format]}`}</small>
          </label>

          <div className="ic-actions">
            {!busy
              ? <button className="btn" type="button" onClick={() => void convertAll()} disabled={!items.length}>{stale ? "Reconvert with new settings" : `Convert ${items.length || ""} image${items.length === 1 ? "" : "s"}`}</button>
              : <button className="btn" type="button" onClick={() => { cancelRef.current = true; }}>Stop ({progress}%)</button>}
            <button type="button" className="ic-ghost" disabled={busy} onClick={() => setSettings(DEFAULTS)}>Reset settings</button>
          </div>
          {busy && <div className="ic-bar" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${progress}%` }} /></div>}
        </section>
      </div>
    </div>

    {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}
    {stale && !busy && <p className="ic-stale">Settings changed since the last run. Press “Reconvert” to apply them.</p>}

    {done.length > 0 && <section className="ic-card ic-results">
      <div className="ic-card-head">
        <h3>3 · Results</h3>
        <button className="btn" type="button" onClick={() => void downloadZip()} disabled={zipping || busy}>{zipping ? "Building ZIP…" : `Download all (${done.length}) as ZIP`}</button>
      </div>
      <div className="ic-stats">
        <div><small>Original</small><strong>{fmtBytes(totalIn)}</strong></div>
        <div><small>Converted</small><strong>{fmtBytes(totalOut)}</strong></div>
        <div><small>{saved >= 0 ? "Saved" : "Larger by"}</small><strong className={saved >= 0 ? "ic-down" : "ic-up"}>{Math.abs(saved)}%</strong></div>
      </div>

      {selected?.result && <div className="ic-compare">
        <div className="ic-stage">
          {selected.result.comparable
            ? <>
                <img src={selected.thumb} alt={`Original ${selected.file.name}`} className="ic-img" />
                <img src={selected.result.url} alt={`Converted ${selected.file.name}`} className="ic-img ic-top" style={{ clipPath: `inset(0 0 0 ${split}%)` }} />
                <span className="ic-handle" style={{ left: `${split}%` }} aria-hidden />
                <span className="ic-tag l">Original</span><span className="ic-tag r">{LABEL[selected.result.format]}</span>
              </>
            : <img src={selected.result.url} alt={`Converted ${selected.file.name}`} className="ic-img" />}
        </div>
        {selected.result.comparable && <input type="range" min={0} max={100} value={split} onChange={(e) => setSplit(Number(e.target.value))} aria-label="Before and after comparison" />}
        <p className="ic-caption">{selected.file.name} · {fmtBytes(selected.file.size)} → {selected.result.name} · {fmtBytes(selected.result.size)} · {selected.result.width}×{selected.result.height}px</p>
        <button className="btn" type="button" onClick={() => triggerDownload(selected.result!.url, selected.result!.name)}>Download this image</button>
      </div>}
    </section>}

    <style jsx>{`
      .ic{display:grid;gap:18px;color:#172033}
      .ic-hero{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:center;padding:20px 22px;border-radius:18px;background:linear-gradient(135deg,#fff3ec,#fff 60%);border:1px solid #ffe0d0}
      .ic-hero h2{margin:4px 0 4px;font-size:22px;letter-spacing:-.01em}
      .ic-hero p{margin:0;color:#5b667a;font-size:13px;line-height:1.5;max-width:560px}
      .ic-eyebrow{font-size:10.5px;font-weight:800;letter-spacing:.12em;color:#c44b20}
      .ic-badge{padding:7px 12px;border-radius:999px;background:#e9f9ef;color:#17703a;font-size:12px;font-weight:700}
      .ic-layout{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:18px;align-items:start}
      .ic-col{display:grid;gap:18px}
      .ic-card{padding:18px;border:1px solid #e5e9f0;border-radius:18px;background:#fff;box-shadow:0 8px 28px rgba(23,32,51,.05)}
      .ic-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:14px}
      .ic-card-head h3{margin:0;font-size:15px}
      .ic-count{font-size:12px;color:#687489;font-weight:700}
      .ic-drop{position:relative;display:grid;gap:6px;justify-items:center;text-align:center;padding:26px 18px;border:2px dashed #d6deea;border-radius:16px;background:linear-gradient(135deg,#fff7f2,#fff);cursor:pointer;transition:all .18s}
      .ic-drop:hover,.ic-drop:focus-within,.ic-drop.is-drag{border-color:#ff7a47;box-shadow:0 0 0 4px rgba(255,90,31,.1);transform:translateY(-1px)}
      .ic-drop strong{font-size:14px}
      .ic-drop small{color:#687489;font-size:11.5px}
      .ic-drop-icon{display:grid;width:38px;height:38px;place-items:center;border-radius:12px;color:#c44b20;background:#fff0e8;font-size:24px}
      .ic-drop input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
      .ic-list{list-style:none;margin:14px 0 0;padding:0;display:grid;gap:8px;max-height:420px;overflow:auto}
      .ic-row{display:flex;align-items:center;gap:10px;padding:8px;border:1px solid #e9edf3;border-radius:12px;background:#fbfcfe}
      .ic-row.is-active{border-color:#ff9a73;background:#fff8f4}
      .ic-thumb{flex:none;width:46px;height:46px;padding:0;border:0;border-radius:9px;overflow:hidden;background:#eef1f6;cursor:pointer}
      .ic-thumb img{width:100%;height:100%;object-fit:cover;display:block}
      .ic-meta{flex:1;min-width:0;display:grid;gap:2px}
      .ic-meta strong{font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
      .ic-meta small{font-size:11px;color:#687489;overflow-wrap:anywhere}
      .ic-down{color:#17803f}.ic-up{color:#c0392b}.ic-err{color:#c0392b}
      .ic-pill{flex:none;padding:3px 8px;border-radius:999px;font-size:10.5px;font-weight:700;background:#eef1f6;color:#5b667a}
      .ic-pill.is-done{background:#e4f7ea;color:#17803f}.ic-pill.is-error{background:#fde8e6;color:#c0392b}.ic-pill.is-working{background:#fff0e8;color:#c44b20}
      .ic-icon{flex:none;width:30px;height:30px;border:1px solid #e1e6ee;border-radius:9px;background:#fff;cursor:pointer;font-size:13px;color:#445068}
      .ic-icon:hover:not(:disabled){border-color:#ff7a47;color:#c44b20}
      .ic-icon:disabled,.ic-ghost:disabled,.ic-link:disabled,.ic-tools button:disabled,.ic-preset:disabled{opacity:.5;cursor:not-allowed}
      .ic-link{margin-top:10px;border:0;background:none;color:#c44b20;font-weight:700;font-size:12px;cursor:pointer;padding:0}
      .ic-presets{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}
      .ic-preset{display:grid;gap:2px;text-align:left;padding:10px 12px;border:1px solid #e1e6ee;border-radius:12px;background:#fff;cursor:pointer}
      .ic-preset:hover:not(:disabled){border-color:#ff7a47;background:#fff8f4}
      .ic-preset strong{font-size:12.5px}.ic-preset small{font-size:11px;color:#687489}
      .ic-field{display:grid;gap:7px;margin-bottom:16px;font-size:12.5px;font-weight:700}
      .ic-field>span{display:flex;justify-content:space-between}
      .ic-field small{font-weight:500;color:#687489;font-size:11.5px}
      .ic-field input[type=range]{width:100%;accent-color:#ff5a1f}
      .ic-seg{display:flex;flex-wrap:wrap;gap:4px;padding:4px;border-radius:12px;background:#f1f4f9}
      .ic-seg button{flex:1;min-width:64px;padding:8px 10px;border:0;border-radius:9px;background:transparent;font-weight:700;font-size:12px;color:#445068;cursor:pointer}
      .ic-seg button.on{background:#fff;color:#c44b20;box-shadow:0 2px 8px rgba(23,32,51,.1)}
      .ic-inline{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .ic-inline input{max-width:120px}
      .ic-inline em{font-style:normal;font-weight:500;color:#687489;font-size:11.5px}
      .ic-color{display:flex;align-items:center;gap:10px}
      .ic-color input{width:44px;height:34px;padding:0;border:1px solid #e1e6ee;border-radius:8px;background:#fff;cursor:pointer}
      .ic-tools{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:6px}
      .ic-tools button{padding:8px;border:1px solid #e1e6ee;border-radius:10px;background:#fff;font-size:12px;font-weight:700;cursor:pointer;color:#445068}
      .ic-tools button.on{border-color:#ff7a47;background:#fff0e8;color:#c44b20}
      .ic-actions{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
      .ic-ghost{padding:10px 14px;border:1px solid #e1e6ee;border-radius:12px;background:#fff;font-weight:700;font-size:12.5px;cursor:pointer;color:#445068}
      .ic-bar{height:8px;margin-top:14px;border-radius:99px;background:#eef1f6;overflow:hidden}
      .ic-bar i{display:block;height:100%;background:linear-gradient(90deg,#ff7a47,#ff5a1f);transition:width .25s}
      .ic-stale{margin:0;padding:10px 14px;border-radius:12px;background:#fff7e6;color:#8a5a00;font-size:12.5px;font-weight:600}
      .ic-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-bottom:16px}
      .ic-stats div{padding:12px;border-radius:12px;background:#f6f8fb;text-align:center;display:grid;gap:2px}
      .ic-stats small{font-size:11px;color:#687489}.ic-stats strong{font-size:17px}
      .ic-compare{display:grid;gap:10px}
      .ic-stage{position:relative;overflow:hidden;border-radius:14px;border:1px solid #e5e9f0;background:repeating-conic-gradient(#f1f4f9 0 25%,#fff 0 50%) 0 0/18px 18px;min-height:200px;max-height:520px}
      .ic-img{display:block;width:100%;max-height:520px;object-fit:contain}
      .ic-top{position:absolute;inset:0;height:100%}
      .ic-handle{position:absolute;top:0;bottom:0;width:2px;background:#ff5a1f;box-shadow:0 0 0 1px #fff;pointer-events:none}
      .ic-tag{position:absolute;top:10px;padding:3px 9px;border-radius:99px;background:rgba(23,32,51,.75);color:#fff;font-size:11px;font-weight:700}
      .ic-tag.l{left:10px}.ic-tag.r{right:10px}
      .ic-compare input[type=range]{width:100%;accent-color:#ff5a1f}
      .ic-caption{margin:0;font-size:12px;color:#687489;overflow-wrap:anywhere}
      @media(max-width:860px){.ic-layout{grid-template-columns:1fr}}
    `}</style>
  </div></ToolShell>;
}