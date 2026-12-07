"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";
// gifenc has no bundled type declarations.
// @ts-ignore
import { GIFEncoder, quantize, applyPalette } from "gifenc";

/* ───────────────────────── Types ───────────────────────── */

type GifFrameImage = CanvasImageSource & {
  duration?: number | null;
  displayWidth?: number;
  displayHeight?: number;
  codedWidth?: number;
  codedHeight?: number;
  close?: () => void;
};
type DecoderTrack = { frameCount: number; repetitionCount?: number };
type Decoder = {
  tracks: { ready: Promise<void>; selectedTrack: DecoderTrack | null };
  decode: (options: { frameIndex: number; completeFramesOnly?: boolean }) => Promise<{ image: GifFrameImage }>;
  close: () => void;
};
type DecoderConstructor = new (options: { data: BufferSource; type: string }) => Decoder;

type PaletteMode = "global" | "frame";
type Settings = {
  maxEdge: string; // "" = keep original size
  colors: number;
  fps: number; // 0 = keep original timing
  paletteMode: PaletteMode;
  optimizeDiff: boolean;
  keepAlpha: boolean;
  background: string;
};
type SourceInfo = { width: number; height: number; frames: number };
type Result = { url: string; size: number; frames: number; width: number; height: number; duration: number; elapsed: number };
type Notice = { kind: "info" | "warn" | "error"; text: string } | null;

/* ───────────────────────── Constants ───────────────────────── */

const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_FRAMES = 1000;
const MAX_DIMENSION = 12000;
const MAX_OUTPUT_PIXELS = 60_000_000;
const MAX_SOURCE_PIXELS = 120_000_000;
const MAX_TOTAL_PIXELS = 1_500_000_000; // frames × width × height, keeps runtime sane
const CANCELLED = "__cancelled__";

const DEFAULTS: Settings = { maxEdge: "1280", colors: 128, fps: 20, paletteMode: "global", optimizeDiff: true, keepAlpha: true, background: "#ffffff" };
const PRESETS: { id: string; label: string; hint: string; values: Partial<Settings> }[] = [
  { id: "balanced", label: "Balanced", hint: "Good size/quality mix", values: { maxEdge: "1280", colors: 128, fps: 20, paletteMode: "global", optimizeDiff: true } },
  { id: "smallest", label: "Smallest", hint: "Max savings", values: { maxEdge: "640", colors: 64, fps: 10, paletteMode: "global", optimizeDiff: true } },
  { id: "quality", label: "Best quality", hint: "Keep detail & timing", values: { maxEdge: "", colors: 256, fps: 0, paletteMode: "frame", optimizeDiff: false } },
];
const EDGE_CHIPS = [{ label: "Original", value: "" }, { label: "1920", value: "1920" }, { label: "1280", value: "1280" }, { label: "960", value: "960" }, { label: "640", value: "640" }, { label: "480", value: "480" }];
const COLOR_OPTIONS = [16, 32, 64, 128, 256];
const FPS_OPTIONS = [{ label: "Original", value: 0 }, { label: "30", value: 30 }, { label: "20", value: 20 }, { label: "15", value: 15 }, { label: "10", value: 10 }, { label: "5", value: 5 }];

/* ───────────────────────── Helpers ───────────────────────── */

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
function formatDuration(ms: number) {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10000 ? 2 : 1)} s`;
}
function hexToRgb(hex: string): [number, number, number] {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex);
  const value = parseInt(match ? match[1] : "ffffff", 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}
function hasTransparency(data: Uint8ClampedArray) {
  for (let i = 3; i < data.length; i += 4) if (data[i] < 128) return true;
  return false;
}
async function isGifFile(file: File) {
  const head = new Uint8Array(await file.slice(0, 6).arrayBuffer());
  const text = String.fromCharCode(...head);
  return text === "GIF87a" || text === "GIF89a";
}
/** Browsers treat GIF delays of 10 ms or less as 100 ms; we mirror that. */
function frameDelayMs(image: GifFrameImage) {
  const ms = image.duration ? image.duration / 1000 : 100;
  return ms <= 10 ? 100 : Math.round(ms);
}
/** Returns 0 for "keep original", NaN when invalid, otherwise the pixel value. */
function parseEdge(value: string) {
  if (value.trim() === "") return 0;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= MAX_DIMENSION ? n : NaN;
}
function fitSize(width: number, height: number, edge: number) {
  const scale = edge ? Math.min(1, edge / Math.max(width, height)) : 1;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}
function validDimensions(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > MAX_DIMENSION || height > MAX_DIMENSION || width * height > MAX_OUTPUT_PIXELS) {
    throw new Error("Output dimensions exceed the safe browser limit. Lower the maximum dimension.");
  }
}
function getDecoderClass() {
  return (window as Window & { ImageDecoder?: DecoderConstructor }).ImageDecoder;
}
function frameSize(image: GifFrameImage) {
  return { width: Number(image.displayWidth ?? image.codedWidth), height: Number(image.displayHeight ?? image.codedHeight) };
}

/* ───────────────────────── Component ───────────────────────── */

export default function GifCompressor() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [info, setInfo] = useState<SourceInfo | null>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<"idle" | "analyzing" | "encoding">("idle");
  const [progress, setProgress] = useState(0);
  const [notice, setNotice] = useState<Notice>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [dragging, setDragging] = useState(false);

  const cancelRef = useRef(false);
  const runRef = useRef(0);
  const fileTokenRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    setSupported(typeof getDecoderClass() === "function");
    return () => {
      mountedRef.current = false;
      cancelRef.current = true;
    };
  }, []);

  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    const url = result?.url;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [result?.url]);

  const edgeValue = parseEdge(settings.maxEdge);
  const outputSize = useMemo(() => {
    if (!info || Number.isNaN(edgeValue)) return null;
    return fitSize(info.width, info.height, edgeValue);
  }, [info, edgeValue]);

  function update<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings((current) => ({ ...current, [key]: value }));
  }

  function clearOutputs() {
    setResult(null);
    setNotice(null);
    setProgress(0);
  }

  function reset() {
    cancelRef.current = true;
    runRef.current++;
    fileTokenRef.current++;
    setFile(null);
    setInfo(null);
    setSettings(DEFAULTS);
    setBusy(false);
    setStage("idle");
    clearOutputs();
  }

  async function selectFile(picked: File | null | undefined) {
    cancelRef.current = true;
    const token = ++fileTokenRef.current;
    clearOutputs();
    setInfo(null);
    if (!picked) {
      setFile(null);
      return;
    }
    if (picked.size > MAX_FILE_BYTES) {
      setFile(null);
      setNotice({ kind: "error", text: "Choose an animated GIF smaller than 50 MB." });
      return;
    }
    if (!(await isGifFile(picked))) {
      if (token === fileTokenRef.current) {
        setFile(null);
        setNotice({ kind: "error", text: "That file is not a valid GIF image." });
      }
      return;
    }
    if (token !== fileTokenRef.current) return;
    setFile(picked);

    const DecoderClass = getDecoderClass();
    if (!DecoderClass) return;
    let decoder: Decoder | null = null;
    try {
      decoder = new DecoderClass({ data: await picked.arrayBuffer(), type: "image/gif" });
      await decoder.tracks.ready;
      const frames = decoder.tracks.selectedTrack?.frameCount ?? 0;
      const first = await decoder.decode({ frameIndex: 0, completeFramesOnly: true });
      const { width, height } = frameSize(first.image);
      first.image.close?.();
      if (token === fileTokenRef.current && width && height) setInfo({ width, height, frames });
    } catch {
      /* metadata is optional; compression reports real errors */
    } finally {
      decoder?.close();
    }
  }

  function cancel() {
    cancelRef.current = true;
  }

  async function compress() {
    clearOutputs();
    if (!file) return setNotice({ kind: "error", text: "Choose an animated GIF first." });
    if (file.size > MAX_FILE_BYTES) return setNotice({ kind: "error", text: "Choose an animated GIF smaller than 50 MB." });
    const edge = parseEdge(settings.maxEdge);
    if (Number.isNaN(edge)) return setNotice({ kind: "error", text: `Maximum dimension must be a whole number between 1 and ${MAX_DIMENSION.toLocaleString()} pixels, or empty for original size.` });
    const DecoderClass = getDecoderClass();
    if (!DecoderClass) return setNotice({ kind: "error", text: "Animated GIF compression requires the WebCodecs ImageDecoder API, which this browser does not support. Try a current Chromium-based browser (Chrome, Edge, Brave)." });

    const runId = ++runRef.current;
    cancelRef.current = false;
    const current = () => mountedRef.current && runId === runRef.current;
    const check = () => {
      if (cancelRef.current || !current()) throw new Error(CANCELLED);
    };
    const started = performance.now();
    setBusy(true);
    setStage("analyzing");
    let decoder: Decoder | null = null;

    try {
      decoder = new DecoderClass({ data: await file.arrayBuffer(), type: "image/gif" });
      check();
      await decoder.tracks.ready;
      check();
      const track = decoder.tracks.selectedTrack;
      const count = track?.frameCount ?? 0;
      if (count < 1) throw new Error("No animation frames were found in this GIF.");
      if (count > MAX_FRAMES) throw new Error(`This GIF has more than ${MAX_FRAMES} frames. Choose a shorter animation to avoid excessive memory use.`);

      const probe = await decoder.decode({ frameIndex: 0, completeFramesOnly: true });
      const source = frameSize(probe.image);
      probe.image.close?.();
      if (!source.width || !source.height) throw new Error("The browser could not read this GIF's frame dimensions.");
      if (source.width * source.height > MAX_SOURCE_PIXELS) throw new Error("The GIF source exceeds the 120-megapixel frame limit.");

      const { width, height } = fitSize(source.width, source.height, edge);
      validDimensions(width, height);
      if (width * height * count > MAX_TOTAL_PIXELS) throw new Error("This animation is too large to process in the browser. Reduce the maximum dimension or choose a shorter GIF.");

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Your browser could not create an image canvas.");

      const [bgR, bgG, bgB] = hexToRgb(settings.background);
      const bgCss = `rgb(${bgR},${bgG},${bgB})`;
      const paint = (ctx: CanvasRenderingContext2D, image: CanvasImageSource, w: number, h: number, transparent: boolean) => {
        ctx.globalCompositeOperation = "source-over";
        ctx.clearRect(0, 0, w, h);
        if (!transparent) {
          ctx.fillStyle = bgCss;
          ctx.fillRect(0, 0, w, h);
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(image, 0, 0, w, h);
      };

      /* ── Pass 1 (global palette only): sample frames to build one shared palette ── */
      const globalMode = settings.paletteMode === "global";
      let globalBase: number[][] | null = null;
      let globalFull: number[][] | null = null;
      let globalFormat: "rgb565" | "rgba4444" = "rgb565";
      let globalAlpha = false;
      let globalTransparentIndex = -1;
      let diffIndex = -1;

      if (globalMode) {
        const sampleScale = Math.min(1, 480 / Math.max(width, height));
        const sw = Math.max(1, Math.round(width * sampleScale));
        const sh = Math.max(1, Math.round(height * sampleScale));
        const sampleCanvas = document.createElement("canvas");
        sampleCanvas.width = sw;
        sampleCanvas.height = sh;
        const sampleContext = sampleCanvas.getContext("2d", { willReadFrequently: true });
        if (!sampleContext) throw new Error("Your browser could not create an image canvas.");
        const sampleCount = Math.min(count, 12);
        const chunks: Uint8ClampedArray[] = [];
        let alphaFound = false;
        for (let s = 0; s < sampleCount; s++) {
          check();
          const index = sampleCount === 1 ? 0 : Math.round((s * (count - 1)) / (sampleCount - 1));
          const frame = await decoder.decode({ frameIndex: index, completeFramesOnly: true });
          try {
            paint(sampleContext, frame.image, sw, sh, settings.keepAlpha);
            const data = sampleContext.getImageData(0, 0, sw, sh).data;
            if (settings.keepAlpha && !alphaFound && hasTransparency(data)) alphaFound = true;
            chunks.push(data);
          } finally {
            frame.image.close?.();
          }
          setProgress(Math.round(((s + 1) / sampleCount) * 10));
          await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        }
        const merged = new Uint8ClampedArray(chunks.reduce((total, chunk) => total + chunk.length, 0));
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.length;
        }
        globalAlpha = alphaFound;
        const diffActive = settings.optimizeDiff && !globalAlpha;
        const paletteSize = diffActive ? Math.max(2, settings.colors - 1) : settings.colors;
        if (globalAlpha) {
          globalFormat = "rgba4444";
          globalBase = quantize(merged, paletteSize, { format: "rgba4444", oneBitAlpha: true });
          globalTransparentIndex = globalBase!.findIndex((c) => c.length === 4 && c[3] === 0);
          globalFull = globalBase;
        } else {
          globalBase = quantize(merged, paletteSize);
          if (diffActive) {
            diffIndex = globalBase!.length; // reserved slot for "unchanged pixel"
            globalFull = [...globalBase!, [0, 0, 0]];
          } else globalFull = globalBase;
        }
      }

      /* ── Pass 2: decode, drop frames to hit the FPS cap, quantize and encode ── */
      setStage("encoding");
      const encoder = GIFEncoder();
      const interval = settings.fps > 0 ? 1000 / settings.fps : 0;
      const repetition = track?.repetitionCount;
      const repeat = repetition === undefined || repetition === Infinity ? 0 : repetition === 0 ? -1 : repetition;
      let written = 0;
      let outputDuration = 0;
      let previousIndexed: Uint8Array | null = null;
      let pending: { data: Uint8ClampedArray; delay: number } | null = null;

      const writeFrame = (data: Uint8ClampedArray, delay: number) => {
        outputDuration += delay;
        if (globalBase && globalFull) {
          const indexed: Uint8Array = applyPalette(data, globalBase, globalFormat);
          let toWrite = indexed;
          let transparentIndex = -1;
          let dispose = 1;
          if (globalAlpha) {
            transparentIndex = globalTransparentIndex;
            if (transparentIndex >= 0) dispose = 2;
          } else if (diffIndex >= 0) {
            if (previousIndexed) {
              const diffed = new Uint8Array(indexed.length);
              for (let i = 0; i < indexed.length; i++) diffed[i] = indexed[i] === previousIndexed[i] ? diffIndex : indexed[i];
              toWrite = diffed;
              transparentIndex = diffIndex;
            }
            previousIndexed = indexed;
          }
          encoder.writeFrame(toWrite, width, height, {
            palette: written === 0 ? globalFull : undefined,
            delay,
            repeat,
            transparent: transparentIndex >= 0,
            transparentIndex: Math.max(0, transparentIndex),
            dispose,
          });
        } else {
          const alpha = settings.keepAlpha && hasTransparency(data);
          const palette: number[][] = alpha ? quantize(data, settings.colors, { format: "rgba4444", oneBitAlpha: true }) : quantize(data, settings.colors);
          const indexed: Uint8Array = applyPalette(data, palette, alpha ? "rgba4444" : "rgb565");
          const transparentIndex = alpha ? palette.findIndex((c) => c.length === 4 && c[3] === 0) : -1;
          encoder.writeFrame(indexed, width, height, {
            palette,
            delay,
            repeat,
            transparent: transparentIndex >= 0,
            transparentIndex: Math.max(0, transparentIndex),
            dispose: transparentIndex >= 0 ? 2 : 1,
          });
        }
        written++;
      };

      for (let index = 0; index < count; index++) {
        check();
        const frame = await decoder.decode({ frameIndex: index, completeFramesOnly: true });
        try {
          const delay = frameDelayMs(frame.image);
          if (pending && pending.delay < interval) {
            // Frame is skipped; its display time is added to the frame we keep.
            pending.delay += delay;
          } else {
            if (pending) writeFrame(pending.data, pending.delay);
            paint(context, frame.image, width, height, settings.keepAlpha && !globalMode ? true : globalMode ? globalAlpha : false);
            pending = { data: context.getImageData(0, 0, width, height).data, delay };
          }
        } finally {
          frame.image.close?.();
        }
        setProgress(10 + Math.round(((index + 1) / count) * 90));
        if (index % 3 === 2) await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      }
      check();
      if (pending) writeFrame(pending.data, pending.delay);
      encoder.finish();

      const blob = new Blob([encoder.bytesView()], { type: "image/gif" });
      if (!current()) throw new Error(CANCELLED);
      setResult({ url: URL.createObjectURL(blob), size: blob.size, frames: written, width, height, duration: outputDuration, elapsed: performance.now() - started });
      setNotice(
        blob.size >= file.size
          ? { kind: "warn", text: "The result is not smaller than the original. Try fewer colors, a smaller dimension, a lower frame rate, or the Smallest preset." }
          : { kind: "info", text: `Encoded ${written} of ${count} frames at ${width} × ${height}px.` }
      );
    } catch (caught) {
      if (current()) {
        const text = caught instanceof Error ? caught.message : "The GIF could not be compressed.";
        setNotice(text === CANCELLED ? { kind: "info", text: "Compression cancelled." } : { kind: "error", text });
      }
    } finally {
      decoder?.close();
      if (current()) {
        setBusy(false);
        setStage("idle");
        setProgress(0);
      }
    }
  }

  function download() {
    if (!result || !file) return;
    const link = document.createElement("a");
    link.href = result.url;
    link.download = `${file.name.replace(/\.[^.]+$/, "")}-toolsab.gif`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  const savings = result && file ? (1 - result.size / file.size) * 100 : 0;
  const diffAvailable = settings.paletteMode === "global";

  return (
    <ToolShell title="GIF Compressor" wide onReset={reset}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div>
            <span className="suite-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span>
            <p>Shrink animated GIFs with smart palette optimization, frame-difference encoding, resizing and frame-rate control.</p>
          </div>
          <span className="suite-local-badge">Files stay in your browser</span>
        </div>

        {supported === false && (
          <p className="suite-message is-error" role="alert">
            This browser does not support the WebCodecs ImageDecoder API needed to read GIF frames. Please use a current Chromium-based browser such as Chrome, Edge or Brave.
          </p>
        )}

        <div className="suite-grid">
          {/* ── Source ── */}
          <section className="suite-card">
            <h3>Animated GIF</h3>
            <label
              className={`gc-drop${dragging ? " is-dragging" : ""}`}
              onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => { event.preventDefault(); setDragging(false); void selectFile(event.dataTransfer.files?.[0]); }}
            >
              <span className="gc-drop-icon">＋</span>
              <strong>{file?.name ?? "Drop a GIF here or click to browse"}</strong>
              <small>Up to 50 MB · decoded locally with WebCodecs · nothing is uploaded.</small>
              <input
                type="file"
                accept="image/gif,.gif"
                disabled={busy}
                onChange={(event) => {
                  const picked = event.currentTarget.files?.[0];
                  event.currentTarget.value = "";
                  void selectFile(picked);
                }}
              />
            </label>

            {file && (
              <div className="gc-chips" aria-label="File details">
                <span className="gc-chip">{formatBytes(file.size)}</span>
                {info && <span className="gc-chip">{info.width} × {info.height}px</span>}
                {info && <span className="gc-chip">{info.frames} frames</span>}
                {outputSize && info && (outputSize.width !== info.width || outputSize.height !== info.height) && <span className="gc-chip is-accent">→ {outputSize.width} × {outputSize.height}px</span>}
              </div>
            )}
            {info && info.frames === 1 && <p className="suite-muted">This GIF has a single frame, so it is not animated. It will simply be re-encoded.</p>}

            {preview && (
              <div className="gc-preview">
                <img src={preview} alt="Original animated GIF preview" />
                <span>Original animation</span>
              </div>
            )}
          </section>

          {/* ── Controls ── */}
          <section className="suite-card">
            <h3>Compression controls</h3>

            <div className="gc-field">
              <span className="gc-label">Quick preset</span>
              <div className="gc-presets">
                {PRESETS.map((preset) => (
                  <button key={preset.id} type="button" className="gc-preset" disabled={busy} onClick={() => setSettings((s) => ({ ...s, ...preset.values }))}>
                    <strong>{preset.label}</strong>
                    <small>{preset.hint}</small>
                  </button>
                ))}
              </div>
            </div>

            <div className="gc-field">
              <span className="gc-label">Maximum longest edge · pixels</span>
              <div className="gc-seg">
                {EDGE_CHIPS.map((chip) => (
                  <button key={chip.label} type="button" disabled={busy} aria-pressed={settings.maxEdge === chip.value} onClick={() => update("maxEdge", chip.value)}>{chip.label}</button>
                ))}
              </div>
              <input
                className="tool-input"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_DIMENSION}
                placeholder="Original size"
                disabled={busy}
                value={settings.maxEdge}
                onChange={(event) => update("maxEdge", event.target.value)}
                aria-invalid={Number.isNaN(edgeValue)}
              />
              {Number.isNaN(edgeValue) && <small className="gc-error-text">Enter a whole number from 1 to {MAX_DIMENSION.toLocaleString()}, or leave empty.</small>}
            </div>

            <div className="gc-field">
              <span className="gc-label">Palette size</span>
              <div className="gc-seg">
                {COLOR_OPTIONS.map((value) => (
                  <button key={value} type="button" disabled={busy} aria-pressed={settings.colors === value} onClick={() => update("colors", value)}>{value}</button>
                ))}
              </div>
              <small className="gc-hint">{settings.colors <= 32 ? "Smallest files, visible banding." : settings.colors >= 256 ? "Best color fidelity, larger files." : "Balanced quality and size."}</small>
            </div>

            <div className="gc-field">
              <span className="gc-label">Maximum frame rate · FPS</span>
              <div className="gc-seg">
                {FPS_OPTIONS.map((option) => (
                  <button key={option.label} type="button" disabled={busy} aria-pressed={settings.fps === option.value} onClick={() => update("fps", option.value)}>{option.label}</button>
                ))}
              </div>
              <small className="gc-hint">Skipped frames are merged into the previous one so total duration is preserved.</small>
            </div>

            <div className="gc-field">
              <span className="gc-label">Palette strategy</span>
              <div className="gc-radios">
                <button type="button" disabled={busy} aria-pressed={settings.paletteMode === "global"} onClick={() => update("paletteMode", "global")}>
                  <strong>Shared palette</strong><small>Smaller files, no color flicker</small>
                </button>
                <button type="button" disabled={busy} aria-pressed={settings.paletteMode === "frame"} onClick={() => update("paletteMode", "frame")}>
                  <strong>Per-frame palette</strong><small>Best color accuracy, bigger files</small>
                </button>
              </div>
            </div>

            <label className={`gc-toggle${diffAvailable ? "" : " is-disabled"}`}>
              <input type="checkbox" checked={diffAvailable && settings.optimizeDiff} disabled={busy || !diffAvailable} onChange={(event) => update("optimizeDiff", event.target.checked)} />
              <span className="gc-switch" aria-hidden="true" />
              <span><strong>Optimize unchanged pixels</strong><small>Only stores what changes between frames (shared palette, opaque GIFs).</small></span>
            </label>
            <label className="gc-toggle">
              <input type="checkbox" checked={settings.keepAlpha} disabled={busy} onChange={(event) => update("keepAlpha", event.target.checked)} />
              <span className="gc-switch" aria-hidden="true" />
              <span><strong>Preserve transparency</strong><small>Turn off to flatten onto a solid background color.</small></span>
            </label>
            {!settings.keepAlpha && (
              <label className="gc-color">
                <span className="gc-label">Background color</span>
                <input type="color" value={settings.background} disabled={busy} onChange={(event) => update("background", event.target.value)} />
                <code>{settings.background.toUpperCase()}</code>
              </label>
            )}

            <div className="gc-actions">
              <button className="btn" type="button" disabled={busy || !file || supported === false || Number.isNaN(edgeValue)} onClick={() => void compress()}>
                {busy ? (stage === "analyzing" ? "Analyzing colors…" : `Encoding ${progress}%`) : "Compress animated GIF"}
              </button>
              {busy && <button className="gc-cancel" type="button" onClick={cancel}>Cancel</button>}
            </div>
            {busy && (
              <div className="gc-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
                <div style={{ width: `${progress}%` }} />
              </div>
            )}
          </section>
        </div>

        {notice && (
          <p className={`suite-message${notice.kind === "error" ? " is-error" : ""}${notice.kind === "warn" ? " gc-warn" : ""}`} role={notice.kind === "error" ? "alert" : "status"}>
            {notice.text}
          </p>
        )}

        {/* ── Result ── */}
        {result && file && (
          <section className="suite-output">
            <div className="suite-output-heading">
              <h3>Compressed animation</h3>
              <span className="suite-muted">Finished in {formatDuration(result.elapsed)}</span>
            </div>

            <div className="gc-stats">
              <div><span>Original</span><strong>{formatBytes(file.size)}</strong></div>
              <div><span>Compressed</span><strong>{formatBytes(result.size)}</strong></div>
              <div className={savings >= 0 ? "is-good" : "is-bad"}><span>{savings >= 0 ? "Saved" : "Larger by"}</span><strong>{Math.abs(savings).toFixed(1)}%</strong></div>
              <div><span>Frames</span><strong>{result.frames}{info ? ` / ${info.frames}` : ""}</strong></div>
              <div><span>Size</span><strong>{result.width} × {result.height}</strong></div>
              <div><span>Length</span><strong>{formatDuration(result.duration)}</strong></div>
            </div>

            <div className="gc-compare">
              <figure className="gc-preview"><img src={preview} alt="Original animated GIF" /><figcaption>Original · {formatBytes(file.size)}</figcaption></figure>
              <figure className="gc-preview"><img src={result.url} alt="Compressed animated GIF preview" /><figcaption>Compressed · {formatBytes(result.size)}</figcaption></figure>
            </div>

            <button className="btn" type="button" onClick={download}>Download GIF</button>
          </section>
        )}

        <style jsx>{`
          .gc-drop{position:relative;display:grid;gap:6px;min-height:124px;align-content:center;padding:18px 20px;border:1.5px dashed #d6deea;border-radius:16px;background:linear-gradient(135deg,#fff7f2,#fff);cursor:pointer;transition:border-color .18s,box-shadow .18s,transform .18s}
          .gc-drop:hover,.gc-drop:focus-within,.gc-drop.is-dragging{border-color:#ff7a47;box-shadow:0 0 0 4px rgba(255,90,31,.1)}
          .gc-drop.is-dragging{transform:scale(1.01)}
          .gc-drop strong{color:#172033;font-size:13px;overflow-wrap:anywhere}
          .gc-drop small{color:#687489;font-size:11px;line-height:1.45}
          .gc-drop-icon{display:grid;width:34px;height:34px;place-items:center;border-radius:11px;color:#c44b20;background:#fff0e8;font-size:22px}
          .gc-drop input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
          .gc-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
          .gc-chip{padding:4px 10px;border:1px solid #e5e9f0;border-radius:999px;background:#fff;color:#44506a;font-size:11px;font-weight:600}
          .gc-chip.is-accent{border-color:#ffc9b0;background:#fff0e8;color:#c44b20}
          .gc-preview{display:grid;gap:8px;margin:14px 0 0;padding:9px;border:1px solid #e5e9f0;border-radius:14px;background:linear-gradient(135deg,#f6f8fb,#fff)}
          .gc-preview img{display:block;width:100%;max-height:380px;border-radius:9px;object-fit:contain;background-image:linear-gradient(45deg,#eef1f6 25%,transparent 25%),linear-gradient(-45deg,#eef1f6 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#eef1f6 75%),linear-gradient(-45deg,transparent 75%,#eef1f6 75%);background-size:16px 16px;background-position:0 0,0 8px,8px -8px,-8px 0}
          .gc-preview span,.gc-preview figcaption{color:#687489;font-size:11px;overflow-wrap:anywhere}
          .gc-field{display:grid;gap:8px;margin-bottom:16px}
          .gc-label{color:#172033;font-size:12px;font-weight:700}
          .gc-hint{color:#687489;font-size:11px;line-height:1.45}
          .gc-error-text{color:#c0392b;font-size:11px}
          .gc-presets{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
          .gc-preset,.gc-radios button{display:grid;gap:2px;padding:10px 12px;border:1px solid #e5e9f0;border-radius:12px;background:#fff;text-align:left;cursor:pointer;transition:border-color .15s,box-shadow .15s,background .15s}
          .gc-preset:hover:not(:disabled){border-color:#ff7a47;background:#fff7f2}
          .gc-preset strong,.gc-radios strong{color:#172033;font-size:12px}
          .gc-preset small,.gc-radios small{color:#687489;font-size:10.5px;line-height:1.35}
          .gc-seg{display:flex;flex-wrap:wrap;gap:6px}
          .gc-seg button{padding:7px 12px;border:1px solid #e5e9f0;border-radius:10px;background:#fff;color:#44506a;font-size:12px;font-weight:600;cursor:pointer;transition:all .15s}
          .gc-seg button:hover:not(:disabled){border-color:#ff9a73}
          .gc-seg button[aria-pressed="true"],.gc-radios button[aria-pressed="true"]{border-color:#ff5a1f;background:#fff0e8;box-shadow:0 0 0 3px rgba(255,90,31,.1)}
          .gc-seg button[aria-pressed="true"]{color:#c44b20}
          .gc-radios{display:grid;grid-template-columns:1fr 1fr;gap:8px}
          button:disabled{opacity:.55;cursor:not-allowed}
          .gc-toggle{display:flex;align-items:flex-start;gap:12px;margin-bottom:14px;cursor:pointer}
          .gc-toggle.is-disabled{opacity:.5;cursor:not-allowed}
          .gc-toggle input{position:absolute;opacity:0;pointer-events:none}
          .gc-toggle strong{display:block;color:#172033;font-size:12px}
          .gc-toggle small{display:block;color:#687489;font-size:11px;line-height:1.4}
          .gc-switch{position:relative;flex:none;width:38px;height:22px;margin-top:1px;border-radius:999px;background:#d6deea;transition:background .18s}
          .gc-switch::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform .18s}
          .gc-toggle input:checked + .gc-switch{background:#ff5a1f}
          .gc-toggle input:checked + .gc-switch::after{transform:translateX(16px)}
          .gc-toggle input:focus-visible + .gc-switch{box-shadow:0 0 0 3px rgba(255,90,31,.25)}
          .gc-color{display:flex;align-items:center;gap:10px;margin:-4px 0 16px}
          .gc-color input{width:38px;height:28px;padding:0;border:1px solid #e5e9f0;border-radius:8px;background:none;cursor:pointer}
          .gc-color code{color:#687489;font-size:11px}
          .gc-actions{display:flex;align-items:center;gap:10px;margin-top:6px}
          .gc-cancel{padding:9px 16px;border:1px solid #e5e9f0;border-radius:10px;background:#fff;color:#44506a;font-weight:600;cursor:pointer}
          .gc-cancel:hover{border-color:#c0392b;color:#c0392b}
          .gc-progress{height:8px;margin-top:12px;overflow:hidden;border-radius:999px;background:#eef1f6}
          .gc-progress div{height:100%;border-radius:inherit;background:linear-gradient(90deg,#ff5a1f,#ff9a73);transition:width .2s}
          .gc-warn{border-color:#f3d28b !important;background:#fff8e6 !important;color:#8a5a00 !important}
          .gc-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(108px,1fr));gap:10px;margin:12px 0}
          .gc-stats div{display:grid;gap:3px;padding:12px;border:1px solid #e5e9f0;border-radius:13px;background:#fff}
          .gc-stats span{color:#687489;font-size:10.5px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
          .gc-stats strong{color:#172033;font-size:16px}
          .gc-stats .is-good{border-color:#bfe6cc;background:#f0fbf4}
          .gc-stats .is-good strong{color:#1c7c3f}
          .gc-stats .is-bad{border-color:#f3c3bd;background:#fff3f1}
          .gc-stats .is-bad strong{color:#c0392b}
          .gc-compare{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;margin-bottom:14px}
          @media (max-width:560px){.gc-presets,.gc-radios{grid-template-columns:1fr}}
        `}</style>
      </div>
    </ToolShell>
  );
}