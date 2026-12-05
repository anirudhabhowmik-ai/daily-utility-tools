"use client";

import { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

const MODEL_WORKER = `
import { pipeline, RawImage, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3";
env.allowLocalModels = false;
let remover;
self.onmessage = async ({ data: message }) => {
  try {
    if (!remover) {
      remover = await pipeline("background-removal", "Xenova/modnet", {
        device: "wasm",
        progress_callback: (item) => {
          if (item && typeof item.progress === "number") self.postMessage({ type: "progress", value: item.progress, file: item.file });
        }
      });
    }
    const image = new RawImage(new Uint8ClampedArray(message.pixels), message.width, message.height, 3);
    const result = await remover(image);
    const output = Array.isArray(result) ? result[0] : result;
    const pixels = new Uint8ClampedArray(output.data);
    self.postMessage({ type: "done", width: output.width, height: output.height, channels: output.channels, pixels }, [pixels.buffer]);
  } catch (error) {
    self.postMessage({ type: "error", message: String(error && error.message || error) });
  }
};`;

type WorkerResult = { width: number; height: number; channels: number; pixels: Uint8ClampedArray };

export default function BackgroundRemover() {
  const fileInput = useRef<HTMLInputElement>(null);
  const inputCanvas = useRef<HTMLCanvasElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const workerUrlRef = useRef("");
  const selectionRef = useRef(0);
  const processRef = useRef(0);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [resultUrl, setResultUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    if (!previewUrl && !file) return;
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl, file]);

  useEffect(() => {
    if (!resultUrl) return;
    return () => URL.revokeObjectURL(resultUrl);
  }, [resultUrl]);

  useEffect(() => {
    return () => {
      selectionRef.current += 1;
      processRef.current += 1;
      workerRef.current?.terminate();
      if (workerUrlRef.current) URL.revokeObjectURL(workerUrlRef.current);
    };
  }, []);

  function reset() {
    selectionRef.current += 1;
    processRef.current += 1;
    if (fileInput.current) fileInput.current.value = "";
    workerRef.current?.terminate();
    workerRef.current = null;
    if (workerUrlRef.current) URL.revokeObjectURL(workerUrlRef.current);
    workerUrlRef.current = "";
    setBusy(false);
    setFile(null);
    setPreviewUrl("");
    setResultUrl("");
    setProgress("");
    setError("");
    setStatus("");
  }

  async function chooseFile(selected: File | undefined) {
    if (!selected) return;
    const selectionId = ++selectionRef.current;
    setError("");
    setStatus("");
    setFile(null);
    setPreviewUrl("");
    setResultUrl("");
    const canvas = inputCanvas.current;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
    if (!selected.type.startsWith("image/")) {
      setError("Choose a supported image file.");
      return;
    }
    if (selected.size > 12 * 1024 * 1024) {
      setError("Choose an image smaller than 12 MB to keep browser memory use manageable.");
      return;
    }
    try {
      if (typeof createImageBitmap !== "function") throw new Error("This browser cannot decode images for local processing.");
      const bitmap = await createImageBitmap(selected);
      try {
        if (selectionRef.current !== selectionId) return;
        const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height));
        if (!canvas) return;
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("Canvas processing is unavailable in this browser.");
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      } finally {
        bitmap.close();
      }
      if (selectionRef.current !== selectionId) return;
      setFile(selected);
      setPreviewUrl(URL.createObjectURL(selected));
    } catch (caught) {
      if (selectionRef.current !== selectionId) return;
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      setError(caught instanceof Error ? caught.message : "The image could not be opened.");
    }
  }

  async function removeBackground() {
    const canvas = inputCanvas.current;
    if (!file || !canvas) {
      setError("Choose an image first.");
      return;
    }
    if (typeof Worker === "undefined" || typeof URL.createObjectURL !== "function") {
      setError("This browser does not support the worker feature required for local AI processing.");
      return;
    }
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) {
      setError("Canvas processing is unavailable in this browser.");
      return;
    }
    setError("");
    setStatus("");
    const processId = ++processRef.current;
    setBusy(true);
    setProgress("Preparing the local AI model…");
    const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const rgb = new Uint8ClampedArray(canvas.width * canvas.height * 3);
    for (let source = 0, target = 0; source < rgba.length; source += 4) {
      rgb[target++] = rgba[source];
      rgb[target++] = rgba[source + 1];
      rgb[target++] = rgba[source + 2];
    }
    const workerUrl = URL.createObjectURL(new Blob([MODEL_WORKER], { type: "text/javascript" }));
    workerUrlRef.current = workerUrl;
    let worker: Worker;
    try {
      worker = new Worker(workerUrl, { type: "module" });
    } catch {
      URL.revokeObjectURL(workerUrl);
      workerUrlRef.current = "";
      setBusy(false);
      setProgress("");
      setError("The browser blocked the local AI worker. Check its security settings and try again.");
      return;
    }
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<WorkerResult & { type?: string; value?: number; file?: string; message?: string }>) => {
      if (processRef.current !== processId) return;
      const message = event.data;
      if (message.type === "progress") {
        setProgress(`Downloading AI model${message.file ? ` · ${message.file.split("/").pop()}` : ""}${typeof message.value === "number" ? ` · ${Math.round(message.value)}%` : ""}`);
        return;
      }
      if (message.type === "error") {
        setError(`The AI model could not run. Check your connection and browser compatibility, then try again. ${message.message ?? ""}`);
        setBusy(false);
        setProgress("");
        worker.terminate();
        workerRef.current = null;
        URL.revokeObjectURL(workerUrl);
        workerUrlRef.current = "";
        return;
      }
      if (message.type === "done") {
        const sourceCanvas = inputCanvas.current;
        const sourceContext = sourceCanvas?.getContext("2d", { willReadFrequently: true });
        const expectedPixels = message.width * message.height * message.channels;
        if (!sourceCanvas || !sourceContext || message.width < 1 || message.height < 1 || message.channels < 1 || message.pixels.length !== expectedPixels) {
          setError("The AI model returned an invalid matte, so a transparent image could not be created.");
          setBusy(false);
          setProgress("");
        } else {
          try {
            const maskCanvas = document.createElement("canvas");
            maskCanvas.width = message.width;
            maskCanvas.height = message.height;
            const maskContext = maskCanvas.getContext("2d");
            if (!maskContext) throw new Error("The subject mask could not be prepared.");
            const maskPixels = new Uint8ClampedArray(message.width * message.height * 4);
            for (let pixel = 0; pixel < message.width * message.height; pixel += 1) {
              const value = message.pixels[pixel * message.channels];
              const target = pixel * 4;
              maskPixels[target] = value;
              maskPixels[target + 1] = value;
              maskPixels[target + 2] = value;
              maskPixels[target + 3] = 255;
            }
            maskContext.putImageData(new ImageData(maskPixels, message.width, message.height), 0, 0);

            const scaledMask = document.createElement("canvas");
            scaledMask.width = sourceCanvas.width;
            scaledMask.height = sourceCanvas.height;
            const scaledContext = scaledMask.getContext("2d", { willReadFrequently: true });
            if (!scaledContext) throw new Error("The subject mask could not be resized.");
            scaledContext.imageSmoothingEnabled = true;
            scaledContext.imageSmoothingQuality = "high";
            scaledContext.drawImage(maskCanvas, 0, 0, scaledMask.width, scaledMask.height);

            const original = sourceContext.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
            const alpha = scaledContext.getImageData(0, 0, scaledMask.width, scaledMask.height).data;
            for (let pixel = 0; pixel < original.data.length; pixel += 4) {
              original.data[pixel + 3] = Math.round(original.data[pixel + 3] * alpha[pixel] / 255);
            }

            const outputCanvas = document.createElement("canvas");
            outputCanvas.width = sourceCanvas.width;
            outputCanvas.height = sourceCanvas.height;
            const outputContext = outputCanvas.getContext("2d");
            if (!outputContext) throw new Error("The transparent image could not be prepared for download.");
            outputContext.putImageData(original, 0, 0);
            outputCanvas.toBlob((blob) => {
              if (processRef.current !== processId) return;
              if (!blob) {
                setError("The transparent PNG could not be created.");
              } else {
                setResultUrl(URL.createObjectURL(blob));
                setStatus(`Background removed · ${sourceCanvas.width} × ${sourceCanvas.height}px · PNG with transparency`);
              }
              setBusy(false);
              setProgress("");
            }, "image/png");
          } catch (caught) {
            setError(caught instanceof Error ? caught.message : "The transparent image could not be prepared.");
            setBusy(false);
            setProgress("");
          }
        }
        worker.terminate();
        workerRef.current = null;
        URL.revokeObjectURL(workerUrl);
        workerUrlRef.current = "";
      }
    };
    worker.onerror = () => {
      if (processRef.current !== processId) return;
      setError("The AI worker failed to start. This tool needs a modern browser and an internet connection to download the model.");
      setBusy(false);
      setProgress("");
      worker.terminate();
      workerRef.current = null;
      URL.revokeObjectURL(workerUrl);
      workerUrlRef.current = "";
    };
    worker.postMessage({ pixels: rgb, width: canvas.width, height: canvas.height }, [rgb.buffer]);
  }

  return (
    <ToolShell title="Background Remover" wide onReset={reset}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div><span className="suite-eyebrow">AI IMAGE TOOL · PRIVATE BY DESIGN</span><p>Separate a subject from its background and save a transparent PNG. The model runs on your device after its first-use download.</p></div>
          <span className="suite-local-badge">Image stays in your browser</span>
        </div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>1 · Choose an image</h3>
            <label className="suite-field">Image file<input ref={fileInput} className="tool-input" type="file" accept="image/*" disabled={busy} onChange={(event) => void chooseFile(event.currentTarget.files?.[0])} /></label>
            <p className="suite-muted">Images up to 12 MB; processing is reduced to a 1,024 px longest edge to fit browser memory.</p>
            <canvas ref={inputCanvas} className="preview-canvas" aria-label="Image prepared for background removal" />
            {previewUrl && <p className="suite-muted">Selected: {file?.name}</p>}
            <button type="button" className="btn" disabled={!file || busy} onClick={() => void removeBackground()}>{busy ? "Removing background…" : "Remove background"}</button>
            {progress && <p className="suite-message" role="status">{progress}</p>}
          </section>
          <section className="suite-card">
            <h3>2 · Review and download</h3>
            {resultUrl ? <div className="transparent-preview"><img src={resultUrl} alt="AI background removal result with transparent background" /></div> : <p className="suite-muted">Your transparent result will appear here. Fine hair, shadows and similar-colored edges may need manual touch-up in an image editor.</p>}
            {resultUrl && <a className="btn" href={resultUrl} download="background-removed.png">Download transparent PNG</a>}
            {(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
          </section>
        </div>
        <p className="suite-muted">First use requires a network connection to download Transformers.js and the MODNet model from their CDN/model host. Inference uses your browser; the selected photo is not sent to an image-processing server. Results can vary, and this tool is not a precision mask editor.</p>
        <style jsx>{`
          .preview-canvas{display:block;width:100%;max-height:300px;object-fit:contain;border-radius:12px;background:repeating-conic-gradient(#f0f2f5 0% 25%,#fff 0% 50%) 50%/18px 18px}
          .transparent-preview{display:grid;min-height:180px;place-items:center;margin-bottom:12px;padding:12px;border-radius:12px;background:repeating-conic-gradient(#eef0f3 0% 25%,#fff 0% 50%) 50%/18px 18px}
          .transparent-preview img{max-width:100%;max-height:420px;object-fit:contain}
          @media(max-width:700px){.suite-grid{grid-template-columns:1fr}}
        `}</style>
      </div>
    </ToolShell>
  );
}
