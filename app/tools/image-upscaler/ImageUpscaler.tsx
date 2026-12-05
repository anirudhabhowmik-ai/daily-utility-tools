"use client";

import { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

const UPSCALE_WORKER = `
import { pipeline, RawImage, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3";
env.allowLocalModels = false;
let upscaler;
self.onmessage = async ({ data: message }) => {
  try {
    if (!upscaler) {
      upscaler = await pipeline("image-to-image", "Xenova/swin2SR-lightweight-x2-64", {
        device: "wasm",
        progress_callback: (item) => {
          if (item && typeof item.progress === "number") self.postMessage({ type: "progress", value: item.progress, file: item.file });
        }
      });
    }
    const image = new RawImage(new Uint8ClampedArray(message.pixels), message.width, message.height, 3);
    const result = await upscaler(image);
    const output = Array.isArray(result) ? result[0] : result;
    const pixels = new Uint8ClampedArray(output.data);
    self.postMessage({ type: "done", width: output.width, height: output.height, channels: output.channels, pixels }, [pixels.buffer]);
  } catch (error) {
    self.postMessage({ type: "error", message: String(error && error.message || error) });
  }
};`;

type WorkerMessage = { type: "progress"; value?: number; file?: string } | { type: "done"; width: number; height: number; channels: number; pixels: Uint8ClampedArray } | { type: "error"; message: string };
type Method = "smooth" | "ai";
type ExportFormat = "png" | "jpeg" | "webp";
const exportMimeTypes: Record<ExportFormat, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };

function putOutput(canvas: HTMLCanvasElement, message: Extract<WorkerMessage, { type: "done" }>) {
  canvas.width = message.width;
  canvas.height = message.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Canvas processing is unavailable.");
  const output = new Uint8ClampedArray(message.width * message.height * 4);
  if (message.channels === 4) output.set(message.pixels.subarray(0, output.length));
  else {
    for (let source = 0, target = 0; source < message.pixels.length; source += message.channels) {
      output[target++] = message.pixels[source];
      output[target++] = message.channels > 1 ? message.pixels[source + 1] : message.pixels[source];
      output[target++] = message.channels > 2 ? message.pixels[source + 2] : message.pixels[source];
      output[target++] = 255;
    }
  }
  context.putImageData(new ImageData(output, message.width, message.height), 0, 0);
}

export default function ImageUpscaler() {
  const fileInput = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const workerUrlRef = useRef("");
  const cancelRef = useRef<(() => void) | null>(null);
  const runIdRef = useRef(0);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [resultUrl, setResultUrl] = useState("");
  const [resultFormat, setResultFormat] = useState<ExportFormat>("png");
  const [format, setFormat] = useState<ExportFormat>("png");
  const [method, setMethod] = useState<Method>("ai");
  const [scale, setScale] = useState(2);
  const [quality, setQuality] = useState(90);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (!previewUrl) return;
    return () => URL.revokeObjectURL(previewUrl);
  }, [previewUrl]);
  useEffect(() => {
    if (!resultUrl) return;
    return () => URL.revokeObjectURL(resultUrl);
  }, [resultUrl]);
  useEffect(() => () => {
    runIdRef.current += 1;
    cancelRef.current?.();
    workerRef.current?.terminate();
    if (workerUrlRef.current) URL.revokeObjectURL(workerUrlRef.current);
  }, []);

  function reset() {
    runIdRef.current += 1;
    cancelRef.current?.();
    cancelRef.current = null;
    if (fileInput.current) fileInput.current.value = "";
    workerRef.current?.terminate();
    workerRef.current = null;
    if (workerUrlRef.current) URL.revokeObjectURL(workerUrlRef.current);
    workerUrlRef.current = "";
    setFile(null);
    setPreviewUrl("");
    setResultUrl("");
    setResultFormat("png");
    setFormat("png");
    setMethod("ai");
    setScale(2);
    setQuality(90);
    setBusy(false);
    setProgress("");
    setError("");
    setStatus("");
  }

  function chooseFile(selected: File | undefined) {
    if (!selected) return;
    setError("");
    setStatus("");
    setResultUrl("");
    if (!selected.type.startsWith("image/")) {
      setError("Choose a supported image file.");
      return;
    }
    if (selected.size > 20 * 1024 * 1024) {
      setError("Choose an image smaller than 20 MB to limit browser memory use.");
      return;
    }
    setFile(selected);
    setPreviewUrl(URL.createObjectURL(selected));
  }

  async function smoothUpscale(selected: File, runId: number, format: ExportFormat, outputQuality: number) {
    if (typeof createImageBitmap !== "function") throw new Error("This browser cannot decode images for resizing.");
    const bitmap = await createImageBitmap(selected);
    try {
      if (bitmap.width * bitmap.height >= 40_000_000) throw new Error("This image is already at the 40-megapixel output limit; reduce its resolution before upscaling.");
      const factor = Math.min(scale, Math.sqrt(40_000_000 / (bitmap.width * bitmap.height)));
      const width = Math.max(1, Math.round(bitmap.width * factor));
      const height = Math.max(1, Math.round(bitmap.height * factor));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas processing is unavailable.");
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      if (format === "jpeg") {
        context.fillStyle = "#ffffff";
        context.fillRect(0, 0, width, height);
      }
      context.drawImage(bitmap, 0, 0, width, height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, exportMimeTypes[format], outputQuality));
      if (!blob) throw new Error(`The browser could not export the upscaled ${format.toUpperCase()} image.`);
      if (blob.type !== exportMimeTypes[format]) throw new Error(`${format.toUpperCase()} export is not supported by this browser. Choose another format.`);
      if (runIdRef.current === runId) {
        setResultUrl(URL.createObjectURL(blob));
        setResultFormat(format);
        setStatus(`Smooth browser resize complete · ${width} × ${height}px · ${factor < scale ? `${factor.toFixed(2)}× (limited to 40 MP)` : `${scale}×`}`);
      }
    } finally {
      bitmap.close();
    }
  }

  async function upscaleWithAi(selected: File, runId: number, format: ExportFormat, outputQuality: number) {
    if (typeof Worker === "undefined" || typeof createImageBitmap !== "function") throw new Error("This browser does not support the worker and image APIs required for local AI upscaling.");
    const bitmap = await createImageBitmap(selected);
    const ratio = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * ratio));
    const height = Math.max(1, Math.round(bitmap.height * ratio));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      bitmap.close();
      throw new Error("Canvas processing is unavailable.");
    }
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const rgba = context.getImageData(0, 0, width, height).data;
    const rgb = new Uint8ClampedArray(width * height * 3);
    for (let source = 0, target = 0; source < rgba.length; source += 4) {
      rgb[target++] = rgba[source];
      rgb[target++] = rgba[source + 1];
      rgb[target++] = rgba[source + 2];
    }
    setProgress("Downloading or starting the local AI model…");
    const workerUrl = URL.createObjectURL(new Blob([UPSCALE_WORKER], { type: "text/javascript" }));
    workerUrlRef.current = workerUrl;
    const worker = new Worker(workerUrl, { type: "module" });
    workerRef.current = worker;
    await new Promise<void>((resolve, reject) => {
      cancelRef.current = () => reject(new Error("Upscaling canceled."));
      worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
        const message = event.data;
        if (message.type === "progress") {
          setProgress(`Downloading AI model${message.file ? ` · ${message.file.split("/").pop()}` : ""}${typeof message.value === "number" ? ` · ${Math.round(message.value)}%` : ""}`);
        } else if (message.type === "error") {
          reject(new Error(message.message));
        } else {
          try {
            const output = document.createElement("canvas");
            putOutput(output, message);
            output.toBlob((blob) => {
              if (!blob) reject(new Error(`The AI result could not be exported as ${format.toUpperCase()}.`));
              else if (blob.type !== exportMimeTypes[format]) reject(new Error(`${format.toUpperCase()} export is not supported by this browser. Choose another format.`));
              else {
                if (runIdRef.current === runId) {
                  setResultUrl(URL.createObjectURL(blob));
                  setResultFormat(format);
                  setStatus(`AI super-resolution complete · ${message.width} × ${message.height}px · model input capped at 512 px`);
                }
                resolve();
              }
            }, exportMimeTypes[format], outputQuality);
          } catch (caught) {
            reject(caught instanceof Error ? caught : new Error("The AI result could not be prepared."));
          }
        }
      };
      worker.onerror = () => reject(new Error("The AI worker failed to start. Check your connection and browser compatibility."));
      worker.postMessage({ pixels: rgb, width, height }, [rgb.buffer]);
    });
    worker.terminate();
    workerRef.current = null;
    cancelRef.current = null;
    URL.revokeObjectURL(workerUrl);
    workerUrlRef.current = "";
  }

  async function process() {
    if (!file) {
      setError("Choose an image first.");
      return;
    }
    const runId = ++runIdRef.current;
    setBusy(true);
    setError("");
    setStatus("");
    setProgress("");
    setResultUrl("");
    const outputFormat = format;
    const outputQuality = quality / 100;
    try {
      if (method === "ai") await upscaleWithAi(file, runId, outputFormat, outputQuality);
      else await smoothUpscale(file, runId, outputFormat, outputQuality);
    } catch (caught) {
      if (runIdRef.current === runId) setError(method === "ai"
        ? `AI upscaling failed. Check your internet connection, browser memory and model support. ${caught instanceof Error ? caught.message : ""}`
        : caught instanceof Error ? caught.message : "The image could not be resized.");
      workerRef.current?.terminate();
      workerRef.current = null;
      if (workerUrlRef.current) URL.revokeObjectURL(workerUrlRef.current);
      workerUrlRef.current = "";
    } finally {
      if (runIdRef.current === runId) setBusy(false);
      setProgress("");
    }
  }

  return (
    <ToolShell title="Image Upscaler" wide onReset={reset}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro"><div><span className="suite-eyebrow">IMAGE UPSCALING STUDIO</span><p>Choose AI super-resolution for a model-generated 2× result, or a quick smooth browser resize up to 4×.</p></div><span className="suite-local-badge">Image stays in browser</span></div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>Image and method</h3>
            <label className="suite-field">Image file<input ref={fileInput} className="tool-input" type="file" accept="image/*" disabled={busy} onChange={(event) => chooseFile(event.currentTarget.files?.[0])} /></label>
            <p className="suite-muted">{file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : "Image limit: 20 MB"}</p>
            <label className="suite-field">Upscaling method<select className="tool-input" value={method} disabled={busy} onChange={(event) => setMethod(event.target.value as Method)}><option value="ai">AI super-resolution · 2×</option><option value="smooth">Smooth browser resize</option></select></label>
            {method === "smooth" && <label className="suite-field">Scale <select className="tool-input" value={scale} disabled={busy} onChange={(event) => setScale(Number(event.target.value))}><option value={2}>2×</option><option value={3}>3×</option><option value={4}>4×</option></select></label>}
            <label className="suite-field">Export format<select className="tool-input" value={format} disabled={busy} onChange={(event) => setFormat(event.target.value as ExportFormat)}><option value="png">PNG · lossless</option><option value="jpeg">JPEG · smaller, white background</option><option value="webp">WebP · compact</option></select></label>
            {format !== "png" && <label className="suite-field">Export quality · {quality}%<input type="range" min="60" max="100" step="1" value={quality} disabled={busy} onChange={(event) => setQuality(Number(event.target.value))} /></label>}
            {previewUrl && <div className="image-preview"><img src={previewUrl} alt={`Original image ${file?.name ?? ""}`} /></div>}
            <button type="button" className="btn" disabled={!file || busy} onClick={() => void process()}>{busy ? "Upscaling…" : "Upscale image"}</button>
            {progress && <p className="suite-message" role="status">{progress}</p>}
          </section>
          <section className="suite-card">
            <h3>Upscaled image</h3>
            {resultUrl ? <div className="image-preview"><img src={resultUrl} alt="Upscaled image result" /></div> : <p className="suite-muted">The result will appear here. Smooth resizing enlarges pixels but cannot recover missing details.</p>}
            {resultUrl && <a className="btn" href={resultUrl} download={`upscaled-image.${resultFormat}`}>Download {resultFormat.toUpperCase()}</a>}
            {(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
          </section>
        </div>
        <p className="suite-muted">AI mode downloads Transformers.js and the Swin2SR model from a CDN/model host on first use; your image is processed in a browser worker and is not uploaded. AI input is limited to 512 px on the longest side before 2× inference. Smooth mode uses Canvas interpolation and is not AI. Large output images are capped at about 40 megapixels; AI model output varies by device and browser.</p>
        <style jsx>{`.image-preview{display:grid;min-height:120px;place-items:center;margin:10px 0;padding:10px;border:1px solid #e6eaf0;border-radius:12px;background:#f7f8fa}.image-preview img{max-width:100%;max-height:300px;object-fit:contain}@media(max-width:700px){.suite-grid{grid-template-columns:1fr}}`}</style>
      </div>
    </ToolShell>
  );
}
