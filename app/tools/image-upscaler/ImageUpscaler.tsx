"use client";

import { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";
import JSZip from "jszip";

// We use a Data URI for the worker to bypass strict CORS policies on blob: workers
const UPSCALE_WORKER = `
import { pipeline, RawImage, env } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.0";
env.allowLocalModels = false;
let upscaler;
self.onmessage = async ({ data: message }) => {
  try {
    if (!upscaler) {
      upscaler = await pipeline("image-to-image", "Xenova/swin2SR-lightweight-x2-64", {
        device: "wasm",
        progress_callback: (item) => {
          if (item && typeof item.progress === "number") {
            self.postMessage({ type: "progress", value: item.progress, file: item.file });
          }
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

const WORKER_BLOB = new Blob([UPSCALE_WORKER], { type: "text/javascript" });
const WORKER_URL = URL.createObjectURL(WORKER_BLOB);

type WorkerMessage = 
  | { type: "progress"; value?: number; file?: string } 
  | { type: "done"; width: number; height: number; channels: number; pixels: Uint8ClampedArray } 
  | { type: "error"; message: string };

type Method = "smooth" | "ai";
type ExportFormat = "png" | "jpeg" | "webp";
type BatchItem = { 
  id: string; 
  file: File; 
  status: "pending" | "processing" | "done" | "error"; 
  resultUrl?: string; 
  originalUrl?: string; 
  error?: string; 
  dimensions: { w: number, h: number };
  resultDimensions?: { w: number, h: number };
};

const ACCENT = "#ff5a1f";
const ACCENT_DARK = "#e64a14";
const exportMimeTypes: Record<ExportFormat, string> = { png: "image/png", jpeg: "image/jpeg", webp: "image/webp" };

export default function ImageUpscaler() {
  const fileInput = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);
  const runIdRef = useRef(0);
  const sliderRef = useRef<HTMLDivElement>(null);

  const [batch, setBatch] = useState<BatchItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const activeItem = batch.find(b => b.id === activeId);

  const [method, setMethod] = useState<Method>("ai");
  const [scale, setScale] = useState(2);
  const [format, setFormat] = useState<ExportFormat>("png");
  const [quality, setQuality] = useState(90);
  
  const [sharpen, setSharpen] = useState(0);
  const [denoise, setDenoise] = useState(0);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [dragging, setDragging] = useState(false);
  const [sliderPos, setSliderPos] = useState(50);
  const [isSliding, setIsSliding] = useState(false);

  useEffect(() => () => {
    runIdRef.current += 1;
    cancelRef.current?.();
    workerRef.current?.terminate();
    batch.forEach(item => {
      if (item.originalUrl) URL.revokeObjectURL(item.originalUrl);
      if (item.resultUrl) URL.revokeObjectURL(item.resultUrl);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  function reset() {
    runIdRef.current += 1;
    cancelRef.current?.();
    if (fileInput.current) fileInput.current.value = "";
    workerRef.current?.terminate();
    workerRef.current = null;
    batch.forEach(item => {
      if (item.originalUrl) URL.revokeObjectURL(item.originalUrl);
      if (item.resultUrl) URL.revokeObjectURL(item.resultUrl);
    });
    setBatch([]);
    setActiveId(null);
    setMethod("ai");
    setScale(2);
    setFormat("png");
    setQuality(90);
    setSharpen(0);
    setDenoise(0);
    setBusy(false);
    setProgress("");
    setProgressPct(0);
    setError("");
    setStatus("");
  }

  async function handleFiles(files: FileList | File[]) {
    const newItems: BatchItem[] = [];
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      if (!f.type.startsWith("image/")) continue;
      if (f.size > 20 * 1024 * 1024) {
        setError(`Skipped ${f.name}: larger than 20 MB.`);
        continue;
      }
      try {
        const bmp = await createImageBitmap(f);
        newItems.push({ 
          id: Math.random().toString(36).substr(2, 9), 
          file: f, 
          status: "pending", 
          dimensions: { w: bmp.width, h: bmp.height },
          originalUrl: URL.createObjectURL(f)
        });
        bmp.close();
      } catch (e) {
        console.error("Failed to load image", f.name, e);
      }
    }
    if (newItems.length) {
      setBatch(prev => [...prev, ...newItems]);
      if (!activeId) setActiveId(newItems[0].id);
      setError("");
      setStatus("");
    }
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (busy) return;
    if (e.dataTransfer.files?.length) void handleFiles(e.dataTransfer.files);
  }

  const applyPreprocessing = (ctx: CanvasRenderingContext2D, width: number, height: number) => {
    if (sharpen === 0 && denoise === 0) return;
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;
    
    if (denoise > 0) {
      const weight = denoise / 100;
      const original = new Uint8ClampedArray(data);
      for (let i = 0; i < data.length; i += 4) {
        for (let c = 0; c < 3; c++) {
          const idx = i + c;
          const blur = ((original[idx] || 0) + (original[idx - 4] || 0) + (original[idx + 4] || 0) + (original[idx - width * 4] || 0) + (original[idx + width * 4] || 0)) / 5;
          data[idx] = original[idx] * (1 - weight) + blur * weight;
        }
      }
    }
    
    if (sharpen > 0) {
      const amount = sharpen / 100;
      const original = new Uint8ClampedArray(data);
      for (let i = 0; i < data.length; i += 4) {
        for (let c = 0; c < 3; c++) {
          const idx = i + c;
          const blur = ((original[idx] || 0) + (original[idx - 4] || 0) + (original[idx + 4] || 0) + (original[idx - width * 4] || 0) + (original[idx + width * 4] || 0)) / 5;
          const diff = original[idx] - blur;
          data[idx] = Math.max(0, Math.min(255, original[idx] + diff * amount * 3));
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
  };

  async function processImage(item: BatchItem, runId: number, outFormat: ExportFormat, outQuality: number) {
    const bitmap = await createImageBitmap(item.file);
    let width = bitmap.width;
    let height = bitmap.height;
    
    // Scale down very large images for the AI model to prevent WASM crashes
    if (method === "ai") {
      const ratio = Math.min(1, 512 / Math.max(width, height));
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("Canvas processing unavailable.");
    
    if (outFormat === "jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
    }
    
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    applyPreprocessing(ctx, width, height);

    if (method === "smooth") {
      const scaleFactor = Math.min(scale, Math.sqrt(40_000_000 / (width * height)));
      const outW = Math.max(1, Math.round(width * scaleFactor));
      const outH = Math.max(1, Math.round(height * scaleFactor));
      
      const outCanvas = document.createElement("canvas");
      outCanvas.width = outW;
      outCanvas.height = outH;
      const outCtx = outCanvas.getContext("2d");
      if (!outCtx) throw new Error("Output canvas failed.");
      
      outCtx.imageSmoothingEnabled = true;
      outCtx.imageSmoothingQuality = "high";
      if (outFormat === "jpeg") {
        outCtx.fillStyle = "#ffffff";
        outCtx.fillRect(0, 0, outW, outH);
      }
      outCtx.drawImage(canvas, 0, 0, outW, outH);
      
      const blob = await new Promise<Blob | null>(res => outCanvas.toBlob(res, exportMimeTypes[outFormat], outQuality));
      if (!blob) throw new Error("Export failed.");
      
      if (runIdRef.current === runId) {
        setBatch(prev => prev.map(b => b.id === item.id ? { 
          ...b, status: "done", resultUrl: URL.createObjectURL(blob), resultDimensions: { w: outW, h: outH } 
        } : b));
      }
      
    } else {
      // AI MODE
      const rgba = ctx.getImageData(0, 0, width, height).data;
      const rgb = new Uint8ClampedArray(width * height * 3);
      for (let s = 0, t = 0; s < rgba.length; s += 4) {
        rgb[t++] = rgba[s];
        rgb[t++] = rgba[s + 1];
        rgb[t++] = rgba[s + 2];
      }

      setProgress("Initializing AI worker…");
      const worker = new Worker(WORKER_URL, { type: "module" });
      workerRef.current = worker;

      await new Promise<void>((resolve, reject) => {
        cancelRef.current = () => reject(new Error("Canceled"));
        
        worker.onmessage = (event: MessageEvent<WorkerMessage>) => {
          const msg = event.data;
          if (msg.type === "progress") {
            setProgress(`Downloading AI model${msg.file ? ` · ${msg.file.split("/").pop()}` : ""}`);
            if (typeof msg.value === "number") setProgressPct(Math.round(msg.value));
          } else if (msg.type === "error") {
            reject(new Error(msg.message));
          } else {
            try {
              const out = document.createElement("canvas");
              out.width = msg.width;
              out.height = msg.height;
              const outCtx = out.getContext("2d");
              if (!outCtx) throw new Error("Output ctx failed.");

              const outData = new Uint8ClampedArray(msg.width * msg.height * 4);
              const ch = msg.channels;
              for (let i = 0, j = 0; i < msg.pixels.length; i += ch, j += 4) {
                outData[j] = msg.pixels[i];
                outData[j + 1] = ch > 1 ? msg.pixels[i + 1] : msg.pixels[i];
                outData[j + 2] = ch > 2 ? msg.pixels[i + 2] : msg.pixels[i];
                outData[j + 3] = 255;
              }
              outCtx.putImageData(new ImageData(outData, msg.width, msg.height), 0, 0);

              const finalize = (b: Blob | null) => {
                if (!b) return reject(new Error("Export failed."));
                if (runIdRef.current === runId) {
                  setBatch(prev => prev.map(p => p.id === item.id ? { 
                    ...p, status: "done", resultUrl: URL.createObjectURL(b), resultDimensions: { w: msg.width, h: msg.height } 
                  } : p));
                }
                resolve();
              };

              // Preserve transparency for PNGs
              if (item.file.type === "image/png") {
                createImageBitmap(item.file).then(bmp => {
                  outCtx.globalCompositeOperation = "destination-in";
                  outCtx.drawImage(bmp, 0, 0, msg.width, msg.height);
                  bmp.close();
                  out.toBlob(finalize, exportMimeTypes[outFormat], outQuality);
                });
              } else {
                if (outFormat === "jpeg") {
                  const flat = document.createElement("canvas");
                  flat.width = msg.width;
                  flat.height = msg.height;
                  const fCtx = flat.getContext("2d");
                  if (fCtx) {
                    fCtx.fillStyle = "#ffffff";
                    fCtx.fillRect(0, 0, flat.width, flat.height);
                    fCtx.drawImage(out, 0, 0);
                  }
                  flat.toBlob(finalize, exportMimeTypes[outFormat], outQuality);
                } else {
                  out.toBlob(finalize, exportMimeTypes[outFormat], outQuality);
                }
              }
            } catch (e) {
              reject(e);
            }
          }
        };
        
        worker.onerror = (err) => {
          reject(new Error(err.message || "The AI worker crashed. Your browser might be out of memory."));
        };
        
        worker.postMessage({ pixels: rgb, width, height }, [rgb.buffer]);
      });

      worker.terminate();
      workerRef.current = null;
      cancelRef.current = null;
    }
  }

  async function processBatch() {
    if (!batch.length) return;
    const runId = ++runIdRef.current;
    setBusy(true);
    setError("");
    setStatus("");
    setProgress("");
    setProgressPct(0);

    const pending = batch.filter(b => b.status === "pending" || b.status === "error");
    if (!pending.length) {
      setBusy(false);
      setStatus("All images are already processed.");
      return;
    }

    let successCount = 0;

    for (const item of pending) {
      if (runIdRef.current !== runId) break;

      setBatch(prev => prev.map(b => b.id === item.id ? { ...b, status: "processing" } : b));
      setActiveId(item.id);

      try {
        await processImage(item, runId, format, quality / 100);
        if (runIdRef.current === runId) successCount++;
      } catch (err) {
        if (runIdRef.current === runId) {
          setBatch(prev => prev.map(b => b.id === item.id ? { ...b, status: "error", error: err instanceof Error ? err.message : "Failed" } : b));
        }
      }
    }

    if (runIdRef.current === runId) {
      setBusy(false);
      setProgress("");
      setProgressPct(0);
      if (successCount > 0) setStatus(`Finished processing ${successCount} image${successCount > 1 ? "s" : ""}.`);
    }
  }

  function handleSliderMove(e: React.PointerEvent) {
    if (!isSliding) return;
    const rect = sliderRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    setSliderPos((x / rect.width) * 100);
  }

  function removeItem(id: string) {
    const item = batch.find(b => b.id === id);
    if (item) {
      if (item.originalUrl) URL.revokeObjectURL(item.originalUrl);
      if (item.resultUrl) URL.revokeObjectURL(item.resultUrl);
    }
    setBatch(prev => prev.filter(b => b.id !== id));
    if (activeId === id) {
      const next = batch.find(b => b.id !== id);
      setActiveId(next ? next.id : null);
    }
  }

  async function downloadZip() {
    const doneItems = batch.filter(b => b.status === "done" && b.resultUrl);
    if (!doneItems.length) return;
    const zip = new JSZip();
    for (let i = 0; i < doneItems.length; i++) {
      const res = await fetch(doneItems[i].resultUrl!);
      const blob = await res.blob();
      const name = doneItems[i].file.name.replace(/\.[^.]+$/, "");
      zip.file(`${name}-upscaled.${format}`, blob);
    }
    const content = await zip.generateAsync({ type: "blob" });
    const url = URL.createObjectURL(content);
    const a = document.createElement("a");
    a.href = url;
    a.download = `upscaled-images-${Date.now()}.zip`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  return (
    <ToolShell title="Pro Image Upscaler" wide onReset={reset}>
      <div className="suite-workspace">
        <style jsx>{`
          .premium-btn {
            background: linear-gradient(135deg, ${ACCENT}, ${ACCENT_DARK});
            color: #fff; border: none; padding: 12px 18px; border-radius: 10px;
            font-weight: 600; cursor: pointer; transition: all 0.12s ease; box-shadow: 0 6px 18px rgba(255, 90, 31, 0.28);
            width: 100%; display: inline-flex; align-items: center; justify-content: center; gap: 8px; text-decoration: none;
          }
          .premium-btn:disabled { opacity: 0.5; cursor: not-allowed; box-shadow: none; }
          .premium-btn:not(:disabled):hover { transform: translateY(-1px); box-shadow: 0 10px 22px rgba(255, 90, 31, 0.38); }
          
          .upload-zone {
            position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center;
            gap: 6px; padding: 26px 18px; border: 2px dashed ${dragging ? ACCENT : "#e2e8f0"}; border-radius: 14px;
            background: ${dragging ? "rgba(255,90,31,0.06)" : "linear-gradient(180deg,#fff,#fafbfc)"};
            color: #475569; cursor: pointer; text-align: center; transition: all 0.15s ease; margin-bottom: 10px;
          }
          .upload-zone:hover { border-color: ${ACCENT}; background: rgba(255, 90, 31, 0.04); }
          .upload-zone.is-dragging { transform: scale(1.01); }
          .upload-icon {
            width: 52px; height: 52px; border-radius: 14px; display: flex; align-items: center; justify-content: center;
            background: linear-gradient(135deg, ${ACCENT}, ${ACCENT_DARK}); color: #fff;
            box-shadow: 0 8px 18px rgba(255, 90, 31, 0.35); margin-bottom: 6px;
          }
          .upload-title { font-weight: 600; color: #0f172a; font-size: 14px; }
          .upload-hint { font-size: 12px; color: #64748b; }
          
          .progress-track { height: 8px; border-radius: 999px; background: #f1f5f9; overflow: hidden; margin: 10px 0 6px; }
          .progress-fill { height: 100%; background: linear-gradient(90deg, ${ACCENT}, ${ACCENT_DARK}); transition: width 0.25s ease; }
          
          .chip {
            display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border-radius: 999px;
            font-size: 11px; font-weight: 600; background: rgba(255, 90, 31, 0.1); color: ${ACCENT_DARK};
          }
          
          .badge { display: inline-block; padding: 2px 8px; border-radius: 6px; font-size: 11px; font-weight: 600; background: #f1f5f9; color: #475569; }
          .badge.success { background: #ecfdf5; color: #059669; }
          .badge.error { background: #fef2f2; color: #dc2626; }
          
          .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
          
          .batch-list { display: flex; flex-direction: column; gap: 6px; max-height: 200px; overflow-y: auto; margin-bottom: 12px; }
          .batch-item {
            display: flex; align-items: center; justify-content: space-between; padding: 8px 10px; border-radius: 8px;
            background: #f8fafc; border: 1px solid #e2e8f0; font-size: 12px; cursor: pointer; transition: all 0.15s ease;
          }
          .batch-item:hover { border-color: ${ACCENT}; background: #fff; }
          .batch-item.active { border-color: ${ACCENT}; background: rgba(255,90,31,0.04); box-shadow: 0 0 0 1px ${ACCENT}; }
          .batch-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 160px; font-weight: 500; color: #1e293b; }
          
          .comparison-wrap {
            position: relative; width: 100%; aspect-ratio: 16/9; border-radius: 12px; overflow: hidden;
            border: 1px solid #e2e8f0; background: #f8fafc; user-select: none; touch-action: none;
          }
          .comparison-img { position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: contain; pointer-events: none; }
          .comparison-handle {
            position: absolute; top: 0; bottom: 0; width: 4px; background: #fff; box-shadow: 0 0 10px rgba(0,0,0,0.3);
            cursor: ew-resize; transform: translateX(-50%); z-index: 10;
          }
          .comparison-handle::after {
            content: "⟷"; position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
            width: 32px; height: 32px; background: #fff; border-radius: 50%; display: flex; align-items: center; justify-content: center;
            box-shadow: 0 2px 8px rgba(0,0,0,0.2); color: ${ACCENT_DARK}; font-weight: bold; font-size: 16px;
          }
          
          @media (max-width: 700px) {
            .suite-grid { grid-template-columns: 1fr; }
            .grid-2 { grid-template-columns: 1fr; }
          }
        `}</style>

        <div className="suite-workspace-intro">
          <div>
            <span className="suite-eyebrow" style={{ color: ACCENT_DARK }}>PRO IMAGE UPSCALER</span>
            <p>Batch process images, enhance details, and compare results in real-time. Fully local AI processing.</p>
          </div>
          <span className="chip">● 100% Private</span>
        </div>

        <div className="suite-grid">
          <section className="suite-card">
            <h3>1. Upload & Queue</h3>
            <div
              className={`upload-zone${dragging ? " is-dragging" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={(e) => { e.preventDefault(); setDragging(false); }}
              onDrop={onDrop}
              onClick={() => !busy && fileInput.current?.click()}
            >
              <div className="upload-icon">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="17 8 12 3 7 8" /><line x1="12" y1="3" x2="12" y2="15" /></svg>
              </div>
              <div className="upload-title">Drop images here or click to browse</div>
              <div className="upload-hint">Supports batch upload · PNG, JPG, WEBP</div>
              <input
                ref={fileInput} type="file" accept="image/*" multiple disabled={busy} style={{ display: "none" }}
                onChange={(e) => { if (e.currentTarget.files) void handleFiles(e.currentTarget.files); e.currentTarget.value = ""; }}
              />
            </div>

            {batch.length > 0 && (
              <div className="batch-list">
                {batch.map((item) => (
                  <div 
                    key={item.id} 
                    className={`batch-item ${activeId === item.id ? "active" : ""}`}
                    onClick={() => setActiveId(item.id)}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 8, overflow: "hidden" }}>
                      <span className={`badge ${item.status === "done" ? "success" : item.status === "error" ? "error" : ""}`}>
                        {item.status === "pending" ? "⏳" : item.status === "processing" ? "⚙️" : item.status === "done" ? "✓" : "✗"}
                      </span>
                      <span className="batch-name">{item.file.name}</span>
                    </div>
                    {!busy && <button onClick={(e) => { e.stopPropagation(); removeItem(item.id); }} style={{ background: "none", border: "none", color: "#94a3b8", cursor: "pointer" }}>✕</button>}
                  </div>
                ))}
              </div>
            )}

            <h3>2. Processing Settings</h3>
            <div className="grid-2">
              <label className="suite-field">
                Engine
                <select className="tool-input" value={method} disabled={busy} onChange={(e) => setMethod(e.target.value as Method)}>
                  <option value="ai">AI Super-Resolution</option>
                  <option value="smooth">Smooth Resize</option>
                </select>
              </label>
              {method === "smooth" ? (
                <label className="suite-field">
                  Scale
                  <select className="tool-input" value={scale} disabled={busy} onChange={(e) => setScale(Number(e.target.value))}>
                    <option value={2}>2×</option>
                    <option value={3}>3×</option>
                    <option value={4}>4×</option>
                  </select>
                </label>
              ) : (
                <div /> // Spacer
              )}
            </div>

            <div className="grid-2">
              <label className="suite-field">
                Format
                <select className="tool-input" value={format} disabled={busy} onChange={(e) => setFormat(e.target.value as ExportFormat)}>
                  <option value="png">PNG (Transparent)</option>
                  <option value="jpeg">JPEG (White bg)</option>
                  <option value="webp">WebP (Compact)</option>
                </select>
              </label>
              {format !== "png" ? (
                <label className="suite-field">
                  Quality · {quality}%
                  <input type="range" min="60" max="100" value={quality} disabled={busy} onChange={(e) => setQuality(Number(e.target.value))} />
                </label>
              ) : <div />}
            </div>

            <details style={{ marginTop: 4, marginBottom: 12, fontSize: 13, color: "#475569" }}>
              <summary style={{ cursor: "pointer", fontWeight: 600, color: ACCENT_DARK }}>Advanced Pre-processing</summary>
              <div style={{ paddingTop: 8 }}>
                <label className="suite-field">
                  Sharpen Details · {sharpen}%
                  <input type="range" min="0" max="100" value={sharpen} disabled={busy} onChange={(e) => setSharpen(Number(e.target.value))} />
                </label>
                <label className="suite-field">
                  Denoise Artifacts · {denoise}%
                  <input type="range" min="0" max="100" value={denoise} disabled={busy} onChange={(e) => setDenoise(Number(e.target.value))} />
                </label>
              </div>
            </details>

            <button type="button" className="premium-btn" disabled={!batch.length || busy} onClick={() => void processBatch()}>
              {busy ? "Processing…" : `✨ Process ${batch.filter(b => b.status === "pending").length || ""} Images`}
            </button>
            
            {progress && (
              <>
                <div className="progress-track"><div className="progress-fill" style={{ width: `${progressPct}%` }} /></div>
                <p className="suite-message" role="status" style={{ color: ACCENT_DARK, fontSize: 12 }}>{progress}</p>
              </>
            )}
          </section>

          <section className="suite-card">
            <h3>Preview</h3>
            
            {activeItem ? (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <span className="badge">
                    {activeItem.status === "done" && activeItem.resultDimensions 
                      ? `${activeItem.resultDimensions.w} × ${activeItem.resultDimensions.h}px` 
                      : `${activeItem.dimensions.w} × ${activeItem.dimensions.h}px`}
                  </span>
                  {activeItem.status === "done" && <span className="badge success">✓ Processed</span>}
                </div>

                <div 
                  ref={sliderRef} 
                  className="comparison-wrap"
                  onPointerDown={() => setIsSliding(true)}
                  onPointerUp={() => setIsSliding(false)}
                  onPointerLeave={() => setIsSliding(false)}
                  onPointerMove={handleSliderMove}
                >
                  {activeItem.originalUrl && (
                    <img className="comparison-img" src={activeItem.originalUrl} alt="Original" />
                  )}
                  
                  {activeItem.status === "done" && activeItem.resultUrl && (
                    <>
                      <div style={{ position: "absolute", inset: 0, clipPath: `inset(0 0 0 ${sliderPos}%)` }}>
                        <img className="comparison-img" src={activeItem.resultUrl} alt="Upscaled" style={{ background: "#f8fafc" }} />
                      </div>
                      <div className="comparison-handle" style={{ left: `${sliderPos}%` }} />
                    </>
                  )}
                  
                  {activeItem.status === "processing" && (
                    <div style={{ position: "absolute", inset: 0, background: "rgba(255,255,255,0.7)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 20 }}>
                      <span style={{ fontWeight: 600, color: ACCENT_DARK }}>Processing…</span>
                    </div>
                  )}
                </div>
                <p className="suite-muted" style={{ textAlign: "center", marginTop: 8, fontSize: 12 }}>
                  {activeItem.status === "done" ? "← Drag to compare before & after →" : "Upload and process to enable comparison"}
                </p>

                {activeItem.status === "done" && activeItem.resultUrl && (
                  <a className="premium-btn" href={activeItem.resultUrl} download={`upscaled-${activeItem.file.name.replace(/\.[^.]+$/, "")}.${format}`} style={{ marginTop: 12 }}>
                    ⬇ Download This Image
                  </a>
                )}
              </>
            ) : (
              <div style={{ minHeight: 260, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", border: "1px dashed #cbd5e1", borderRadius: 12, color: "#94a3b8", padding: 20, textAlign: "center" }}>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" style={{ marginBottom: 10 }}><rect x="3" y="3" width="18" height="18" rx="2" ry="2" /><circle cx="8.5" cy="8.5" r="1.5" /><polyline points="21 15 16 10 5 21" /></svg>
                Select an image from the queue to preview
              </div>
            )}

            {batch.some(b => b.status === "done") && (
              <button 
                type="button" 
                className="tool-secondary-button" 
                onClick={() => void downloadZip()}
                style={{ width: "100%", marginTop: 10, justifyContent: "center", display: "flex", gap: 6, borderColor: ACCENT, color: ACCENT_DARK }}
              >
                📦 Download All as ZIP
              </button>
            )}

            {(error || status) && (
              <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"} style={{ marginTop: 12 }}>
                {error || status}
              </p>
            )}
          </section>
        </div>
      </div>
    </ToolShell>
  );
}