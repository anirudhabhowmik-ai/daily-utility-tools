"use client";

import { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

const OCR_WORKER = `
import { pipeline, RawImage, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3";
env.allowLocalModels = false;
let reader;
self.onmessage = async ({ data: message }) => {
  try {
    if (!reader) {
      reader = await pipeline("image-to-text", "Xenova/trocr-small-printed", {
        device: "wasm",
        progress_callback: (item) => {
          if (item && typeof item.progress === "number") self.postMessage({ type: "progress", value: item.progress, file: item.file });
        }
      });
    }
    const image = new RawImage(new Uint8ClampedArray(message.pixels), message.width, message.height, 3);
    const result = await reader(image);
    const item = Array.isArray(result) ? result[0] : result;
    self.postMessage({ type: "done", text: item && (item.generated_text || item.text) || "" });
  } catch (error) {
    self.postMessage({ type: "error", message: String(error && error.message || error) });
  }
};`;

type WorkerMessage = { type: "progress"; value?: number; file?: string } | { type: "done"; text: string } | { type: "error"; message: string };

export default function ImageToTextOcr() {
  const imageCanvas = useRef<HTMLCanvasElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const workerUrlRef = useRef("");
  const [file, setFile] = useState<File | null>(null);
  const [cropTop, setCropTop] = useState(0);
  const [cropHeight, setCropHeight] = useState(100);
  const [contrast, setContrast] = useState(1);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => () => {
    workerRef.current?.terminate();
    if (workerUrlRef.current) URL.revokeObjectURL(workerUrlRef.current);
  }, []);

  function reset() {
    if (fileInput.current) fileInput.current.value = "";
    workerRef.current?.terminate();
    workerRef.current = null;
    if (workerUrlRef.current) URL.revokeObjectURL(workerUrlRef.current);
    workerUrlRef.current = "";
    setFile(null);
    setCropTop(0);
    setCropHeight(100);
    setContrast(1);
    setText("");
    setBusy(false);
    setProgress("");
    setError("");
    setStatus("");
    const canvas = imageCanvas.current;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  async function chooseImage(selected: File | undefined) {
    if (!selected) return;
    setError("");
    setStatus("");
    setText("");
    if (!selected.type.startsWith("image/")) {
      setError("Choose a supported image file.");
      return;
    }
    if (selected.size > 12 * 1024 * 1024) {
      setError("Choose an image smaller than 12 MB.");
      return;
    }
    try {
      if (typeof createImageBitmap !== "function") throw new Error("This browser cannot decode an image for OCR.");
      const bitmap = await createImageBitmap(selected);
      try {
        const scale = Math.min(1, 1200 / Math.max(bitmap.width, bitmap.height));
        const canvas = imageCanvas.current;
        if (!canvas) return;
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas processing is unavailable.");
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      } finally {
        bitmap.close();
      }
      setFile(selected);
      setCropTop(0);
      setCropHeight(100);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The image could not be opened.");
    }
  }

  function recognize() {
    const canvas = imageCanvas.current;
    if (!file || !canvas || !canvas.width || !canvas.height) {
      setError("Choose an image first.");
      return;
    }
    if (typeof Worker === "undefined") {
      setError("This browser does not support workers required for local OCR.");
      return;
    }
    const sourceContext = canvas.getContext("2d", { willReadFrequently: true });
    if (!sourceContext) {
      setError("Canvas processing is unavailable.");
      return;
    }
    setError("");
    setText("");
    setStatus("");
    setBusy(true);
    setProgress("Preparing the local OCR model…");
    const top = Math.floor(canvas.height * cropTop / 100);
    const height = Math.max(1, Math.floor(canvas.height * cropHeight / 100));
    const scale = Math.min(1, 1024 / Math.max(canvas.width, height));
    const width = Math.max(1, Math.round(canvas.width * scale));
    const targetHeight = Math.max(1, Math.round(height * scale));
    const cropped = document.createElement("canvas");
    cropped.width = width;
    cropped.height = targetHeight;
    const context = cropped.getContext("2d", { willReadFrequently: true });
    if (!context) {
      setBusy(false);
      setProgress("");
      setError("Canvas processing is unavailable.");
      return;
    }
    context.drawImage(canvas, 0, top, canvas.width, height, 0, 0, width, targetHeight);
    const rgba = context.getImageData(0, 0, width, targetHeight).data;
    const rgb = new Uint8ClampedArray(width * targetHeight * 3);
    for (let source = 0, target = 0; source < rgba.length; source += 4) {
      rgb[target++] = rgba[source];
      rgb[target++] = rgba[source + 1];
      rgb[target++] = rgba[source + 2];
    }
    for (let index = 0; index < rgb.length; index += 1) {
      rgb[index] = Math.max(0, Math.min(255, Math.round((rgb[index] - 128) * contrast + 128)));
    }
    const workerUrl = URL.createObjectURL(new Blob([OCR_WORKER], { type: "text/javascript" }));
    workerUrlRef.current = workerUrl;
    let worker: Worker;
    try {
      worker = new Worker(workerUrl, { type: "module" });
    } catch {
      URL.revokeObjectURL(workerUrl);
      workerUrlRef.current = "";
      setBusy(false);
      setProgress("");
      setError("The browser blocked the OCR worker. Check its security settings and try again.");
      return;
    }
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
      const message = event.data;
      if (message.type === "progress") {
        setProgress(`Downloading OCR model${message.file ? ` · ${message.file.split("/").pop()}` : ""}${typeof message.value === "number" ? ` · ${Math.round(message.value)}%` : ""}`);
      } else if (message.type === "done") {
        const recognized = message.text.trim();
        setText(recognized);
        setStatus(recognized ? "Recognition complete. Check the result for mistakes." : "No text was confidently recognized in this crop.");
        setBusy(false);
        setProgress("");
        worker.terminate();
        workerRef.current = null;
        URL.revokeObjectURL(workerUrl);
        workerUrlRef.current = "";
      } else {
        setError(`OCR could not run. Check your connection, browser memory and model compatibility. ${message.message}`);
        setBusy(false);
        setProgress("");
        worker.terminate();
        workerRef.current = null;
        URL.revokeObjectURL(workerUrl);
        workerUrlRef.current = "";
      }
    };
    worker.onerror = () => {
      setError("The OCR worker could not start. This tool needs a modern browser and network access to download the library and model.");
      setBusy(false);
      setProgress("");
      worker.terminate();
      workerRef.current = null;
      URL.revokeObjectURL(workerUrl);
      workerUrlRef.current = "";
    };
    worker.postMessage({ pixels: rgb, width, height: targetHeight }, [rgb.buffer]);
  }

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Recognized text copied.");
    } catch {
      setError("Clipboard access is unavailable. Select and copy the result manually.");
    }
  }

  function downloadText() {
    if (!text) return;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "recognized-text.txt";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus("Recognized text downloaded.");
  }

  return (
    <ToolShell title="Image to Text OCR" wide onReset={reset}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro"><div><span className="suite-eyebrow">LOCAL OCR · PRIVATE BY DESIGN</span><p>Read a short printed line from an image with an on-device model. Crop the image and adjust contrast to focus on the text you want.</p></div><span className="suite-local-badge">Image stays in browser</span></div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>Image and crop</h3>
            <label className="suite-field">Image file<input ref={fileInput} className="tool-input" type="file" accept="image/*" disabled={busy} onChange={(event) => void chooseImage(event.currentTarget.files?.[0])} /></label>
            <p className="suite-muted">{file ? `${file.name} · preview capped at 1,200 px` : "Use a clear image with one short, printed text line."}</p>
            <canvas ref={imageCanvas} className="ocr-canvas" aria-label="Uploaded image for local OCR" />
            {file && <>
              <label className="suite-field">Crop top <b>{cropTop}%</b><input type="range" min="0" max={Math.max(0, 100 - cropHeight)} step="1" value={cropTop} onChange={(event) => setCropTop(Number(event.target.value))} /></label>
              <label className="suite-field">Crop height <b>{cropHeight}%</b><input type="range" min="10" max="100" step="1" value={cropHeight} onChange={(event) => { const value = Number(event.target.value); setCropHeight(value); setCropTop((topValue) => Math.min(topValue, 100 - value)); }} /></label>
              <label className="suite-field">Text contrast · {contrast.toFixed(1)}×<input type="range" min="0.6" max="1.8" step="0.1" value={contrast} onChange={(event) => setContrast(Number(event.target.value))} /></label>
            </>}
            <button type="button" className="btn" disabled={!file || busy} onClick={recognize}>{busy ? "Reading text…" : "Recognize printed text"}</button>
            {progress && <p className="suite-message" role="status">{progress}</p>}
          </section>
          <section className="suite-card">
            <h3>Recognized text</h3>
            <label className="suite-field">Editable result<textarea className="tool-input suite-code-input" rows={8} value={text} onChange={(event) => setText(event.target.value)} placeholder="Recognized text will appear here. Review it for OCR errors." /></label>
            <div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!text} onClick={() => void copyText()}>Copy text</button><button className="tool-secondary-button" type="button" disabled={!text} onClick={downloadText}>Download .txt</button></div>
            {(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
          </section>
        </div>
        <p className="suite-muted">This version uses TrOCR for short printed text, not full-page, handwritten or multi-column document transcription. The Transformers.js library and model are downloaded from CDN/model hosting on first use; inference runs in a browser worker and the image is not uploaded. Model size, network, memory and browser support affect wait time.</p>
        <style jsx>{`.ocr-canvas{display:block;width:100%;max-height:300px;object-fit:contain;margin:8px 0 14px;border:1px solid #e6eaf0;border-radius:10px;background:#fff}@media(max-width:700px){.suite-grid{grid-template-columns:1fr}}`}</style>
      </div>
    </ToolShell>
  );
}
