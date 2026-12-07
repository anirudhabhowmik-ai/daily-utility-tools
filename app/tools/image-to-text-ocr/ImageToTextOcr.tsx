"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

const ACCENT = "#ff5a1f";
const ACCENT_DARK = "#e64a14";

export default function ImageToTextOcr() {
  const imageCanvas = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const workerRef = useRef<Worker | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [imageUrl, setImageUrl] = useState("");
  
  // Crop state (percentages 0-100)
  const [crop, setCrop] = useState({ x: 0, y: 0, w: 100, h: 100 });
  const [isDrawing, setIsDrawing] = useState(false);
  const [drawStart, setDrawStart] = useState({ x: 0, y: 0 });

  const [language, setLanguage] = useState("eng");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [dragging, setDragging] = useState(false);

  useEffect(
    () => () => {
      workerRef.current?.terminate();
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    },
    [imageUrl]
  );

  function reset() {
    if (fileInput.current) fileInput.current.value = "";
    workerRef.current?.terminate();
    workerRef.current = null;
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    setFile(null);
    setImageUrl("");
    setCrop({ x: 0, y: 0, w: 100, h: 100 });
    setText("");
    setBusy(false);
    setProgress("");
    setProgressPct(0);
    setError("");
    setStatus("");
    const canvas = imageCanvas.current;
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  const drawImageToCanvas = useCallback(async (selected: File) => {
    const bitmap = await createImageBitmap(selected);
    try {
      const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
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
  }, []);

  async function chooseImage(selected: File | undefined) {
    if (!selected) return;
    setError("");
    setStatus("");
    setText("");
    if (!selected.type.startsWith("image/")) {
      setError("Choose a supported image file.");
      return;
    }
    if (selected.size > 15 * 1024 * 1024) {
      setError("Choose an image smaller than 15 MB.");
      return;
    }
    try {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      setImageUrl(URL.createObjectURL(selected));
      await drawImageToCanvas(selected);
      setFile(selected);
      setCrop({ x: 0, y: 0, w: 100, h: 100 });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The image could not be opened.");
    }
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    setDragging(false);
    if (busy) return;
    const f = e.dataTransfer.files?.[0];
    void chooseImage(f);
  }

  // ---- Crop Box Dragging Logic ----
  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (busy || !file) return;
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setDrawStart({ x, y });
    setCrop({ x, y, w: 0, h: 0 });
    setIsDrawing(true);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!isDrawing || busy) return;
    const rect = overlayRef.current?.getBoundingClientRect();
    if (!rect) return;
    const currentX = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const currentY = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
    
    const x = Math.min(drawStart.x, currentX);
    const y = Math.min(drawStart.y, currentY);
    const w = Math.abs(currentX - drawStart.x);
    const h = Math.abs(currentY - drawStart.y);
    setCrop({ x, y, w, h });
  }

  function handlePointerUp() {
    setIsDrawing(false);
    if (crop.w < 2 || crop.h < 2) {
      setCrop({ x: 0, y: 0, w: 100, h: 100 }); // Reset if click without drag
    }
  }

  // ---- OCR Logic ----
  function recognize() {
    const canvas = imageCanvas.current;
    if (!file || !canvas || !canvas.width || !canvas.height) {
      setError("Choose an image first.");
      return;
    }
    setError("");
    setText("");
    setStatus("");
    setBusy(true);
    setProgress("Initializing OCR engine…");
    setProgressPct(0);

    // 1. Crop the image to the drawn box
    const sourceX = (crop.x / 100) * canvas.width;
    const sourceY = (crop.y / 100) * canvas.height;
    const sourceW = (crop.w / 100) * canvas.width;
    const sourceH = (crop.h / 100) * canvas.height;

    const cropped = document.createElement("canvas");
    cropped.width = Math.max(1, Math.round(sourceW));
    cropped.height = Math.max(1, Math.round(sourceH));
    const ctx = cropped.getContext("2d");
    if (!ctx) {
      setBusy(false);
      setError("Canvas processing is unavailable.");
      return;
    }
    ctx.drawImage(canvas, sourceX, sourceY, sourceW, sourceH, 0, 0, cropped.width, cropped.height);

    // 2. Setup Tesseract.js Worker
    if (workerRef.current) workerRef.current.terminate();
    
    // We load tesseract.js directly via CDN in a worker
    const workerCode = `
      importScripts("https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js");
      self.onmessage = async (e) => {
        try {
          const { image, lang } = e.data;
          const worker = await Tesseract.createWorker(lang, 1, {
            logger: (m) => {
              if (m.status === "recognizing text" || m.progress) {
                self.postMessage({ type: "progress", status: m.status, progress: m.progress || 0 });
              }
            }
          });
          const ret = await worker.recognize(image);
          await worker.terminate();
          self.postMessage({ type: "done", text: ret.data.text });
        } catch (err) {
          self.postMessage({ type: "error", message: err.message || String(err) });
        }
      };
    `;

    const worker = new Worker(
      URL.createObjectURL(new Blob([workerCode], { type: "text/javascript" }))
    );

    workerRef.current = worker;

    worker.onmessage = (e) => {
      const { type, status, progress, text, message } = e.data;
      if (type === "progress") {
        setProgress(`Processing: ${status}…`);
        setProgressPct(Math.round(progress * 100));
      } else if (type === "done") {
        setText(text.trim());
        setStatus(text.trim() ? "Recognition complete. Review the result for mistakes." : "No text found in this region.");
        setBusy(false);
        setProgress("");
        setProgressPct(0);
        worker.terminate();
        workerRef.current = null;
      } else if (type === "error") {
        setError(`OCR failed: ${message}`);
        setBusy(false);
        setProgress("");
        worker.terminate();
        workerRef.current = null;
      }
    };

    // Send the cropped base64 image to the worker
    worker.postMessage({ image: cropped.toDataURL("image/png"), lang: language });
  }

  async function copyText() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("Recognized text copied to clipboard.");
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

  const wordCount = text ? text.trim().split(/\s+/).filter(Boolean).length : 0;
  const charCount = text.length;

  return (
    <ToolShell title="Image to Text OCR" wide onReset={reset}>
      <div className="suite-workspace">
        <style jsx>{`
          .premium-btn {
            background: linear-gradient(135deg, ${ACCENT}, ${ACCENT_DARK});
            color: #fff;
            border: none;
            padding: 12px 18px;
            border-radius: 10px;
            font-weight: 600;
            cursor: pointer;
            transition: transform 0.12s ease, box-shadow 0.12s ease, opacity 0.12s ease;
            box-shadow: 0 6px 18px rgba(255, 90, 31, 0.28);
            width: 100%;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
          }
          .premium-btn:disabled {
            opacity: 0.5;
            cursor: not-allowed;
            box-shadow: none;
          }
          .premium-btn:not(:disabled):hover {
            transform: translateY(-1px);
            box-shadow: 0 10px 22px rgba(255, 90, 31, 0.38);
          }
          .upload-zone {
            position: relative;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 6px;
            padding: 26px 18px;
            border: 2px dashed ${dragging ? ACCENT : "#e2e8f0"};
            border-radius: 14px;
            background: ${dragging ? "rgba(255,90,31,0.06)" : "linear-gradient(180deg,#fff,#fafbfc)"};
            color: #475569;
            cursor: pointer;
            text-align: center;
            transition: border-color 0.15s ease, background 0.15s ease, transform 0.15s ease;
            margin-bottom: 10px;
          }
          .upload-zone:hover {
            border-color: ${ACCENT};
            background: rgba(255, 90, 31, 0.04);
          }
          .upload-zone.is-dragging {
            transform: scale(1.01);
          }
          .upload-icon {
            width: 52px;
            height: 52px;
            border-radius: 14px;
            display: flex;
            align-items: center;
            justify-content: center;
            background: linear-gradient(135deg, ${ACCENT}, ${ACCENT_DARK});
            color: #fff;
            box-shadow: 0 8px 18px rgba(255, 90, 31, 0.35);
            margin-bottom: 6px;
          }
          .upload-title {
            font-weight: 600;
            color: #0f172a;
            font-size: 14px;
          }
          .upload-hint {
            font-size: 12px;
            color: #64748b;
          }
          .upload-cta {
            margin-top: 8px;
            padding: 8px 16px;
            border-radius: 999px;
            font-size: 13px;
            font-weight: 600;
            color: #fff;
            background: linear-gradient(135deg, ${ACCENT}, ${ACCENT_DARK});
            box-shadow: 0 6px 16px rgba(255, 90, 31, 0.3);
            pointer-events: none;
          }
          .preview-container {
            position: relative;
            margin: 8px 0 14px;
            border-radius: 12px;
            overflow: hidden;
            background: #f8fafc;
            border: 1px solid #e6eaf0;
            display: flex;
            align-items: center;
            justify-content: center;
            user-select: none;
          }
          .ocr-canvas {
            display: block;
            width: 100%;
            max-height: 400px;
            object-fit: contain;
            pointer-events: none;
          }
          .crop-overlay {
            position: absolute;
            inset: 0;
            cursor: crosshair;
          }
          .crop-box {
            position: absolute;
            border: 2px solid ${ACCENT};
            background: rgba(255, 90, 31, 0.1);
            box-shadow: 0 0 0 9999px rgba(15, 23, 42, 0.6);
            pointer-events: none;
          }
          .progress-track {
            height: 8px;
            border-radius: 999px;
            background: #f1f5f9;
            overflow: hidden;
            margin: 10px 0 6px;
          }
          .progress-fill {
            height: 100%;
            background: linear-gradient(90deg, ${ACCENT}, ${ACCENT_DARK});
            transition: width 0.25s ease;
          }
          .chip {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            padding: 4px 10px;
            border-radius: 999px;
            font-size: 11px;
            font-weight: 600;
            background: rgba(255, 90, 31, 0.1);
            color: ${ACCENT_DARK};
          }
          .stat {
            display: flex;
            justify-content: space-between;
            font-size: 11px;
            color: #64748b;
            margin-top: 4px;
            margin-bottom: 10px;
          }
          @media (max-width: 700px) {
            .suite-grid { grid-template-columns: 1fr; }
          }
        `}</style>

        <div className="suite-workspace-intro">
          <div>
            <span className="suite-eyebrow" style={{ color: ACCENT_DARK }}>
              LOCAL OCR · PRIVATE BY DESIGN
            </span>
            <p>
              Extract text from images with an on-device engine. Draw a box over the text to isolate it for the best accuracy, or scan the whole image.
            </p>
          </div>
          <span className="chip">● Image stays in browser</span>
        </div>

        <div className="suite-grid">
          {/* LEFT PANEL */}
          <section className="suite-card">
            <h3>Image &amp; Region</h3>

            <div
              className={`upload-zone${dragging ? " is-dragging" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={(e) => { e.preventDefault(); setDragging(false); }}
              onDrop={onDrop}
              onClick={() => !busy && fileInput.current?.click()}
              role="button"
              tabIndex={0}
            >
              <div className="upload-icon">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="17 8 12 3 7 8" />
                  <line x1="12" y1="3" x2="12" y2="15" />
                </svg>
              </div>
              <div className="upload-title">{file ? "Replace image" : "Drop your image here"}</div>
              <div className="upload-hint">or click to browse · PNG, JPG, WEBP</div>
              <div className="upload-cta">{file ? "Choose another file" : "Upload image"}</div>
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                disabled={busy}
                style={{ display: "none" }}
                onChange={(e) => void chooseImage(e.currentTarget.files?.[0])}
              />
            </div>

            <p className="suite-muted">
              {file ? `${file.name} · Click and drag on the image below to select a text region.` : "Select an image to begin."}
            </p>

            <div className="preview-container">
              <canvas ref={imageCanvas} className="ocr-canvas" aria-label="Uploaded image" />
              {file && (
                <div 
                  ref={overlayRef} 
                  className="crop-overlay"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerLeave={handlePointerUp}
                >
                  {(crop.w > 0 || crop.h > 0) && (
                    <div 
                      className="crop-box"
                      style={{
                        left: `${crop.x}%`,
                        top: `${crop.y}%`,
                        width: `${crop.w}%`,
                        height: `${crop.h}%`,
                      }}
                    />
                  )}
                </div>
              )}
            </div>

            {file && (
              <>
                <div style={{ display: "flex", gap: 10, marginBottom: 12 }}>
                  <label className="suite-field" style={{ flex: 1, margin: 0 }}>
                    OCR Language
                    <select 
                      className="tool-input" 
                      value={language} 
                      onChange={(e) => setLanguage(e.target.value)}
                      disabled={busy}
                    >
                      <option value="eng">English</option>
                      <option value="spa">Spanish</option>
                      <option value="fra">French</option>
                      <option value="deu">German</option>
                      <option value="ita">Italian</option>
                      <option value="por">Portuguese</option>
                    </select>
                  </label>
                  {(crop.w < 100 || crop.h < 100) && (
                    <button
                      type="button"
                      className="tool-secondary-button"
                      onClick={() => setCrop({ x: 0, y: 0, w: 100, h: 100 })}
                      disabled={busy}
                      style={{ alignSelf: "flex-end", height: 42 }}
                    >
                      Reset Crop
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  className="premium-btn"
                  disabled={!file || busy}
                  onClick={recognize}
                >
                  {busy ? "Reading text…" : "✨ Extract text"}
                </button>

                {progress && (
                  <>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${progressPct}%` }} />
                    </div>
                    <p className="suite-message" role="status" style={{ color: ACCENT_DARK, fontSize: 12 }}>
                      {progress}
                    </p>
                  </>
                )}
              </>
            )}
          </section>

          {/* RIGHT PANEL */}
          <section className="suite-card">
            <h3>Recognized text</h3>
            <label className="suite-field">
              Editable result
              <textarea
                className="tool-input suite-code-input"
                rows={10}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Extracted text will appear here. You can edit it before copying."
              />
            </label>
            <div className="stat">
              <span>{charCount} characters</span>
              <span>{wordCount} words</span>
            </div>
            <div className="suite-actions" style={{ marginTop: 10 }}>
              <button className="tool-secondary-button" type="button" disabled={!text} onClick={() => void copyText()}>
                Copy text
              </button>
              <button className="tool-secondary-button" type="button" disabled={!text} onClick={downloadText}>
                Download .txt
              </button>
            </div>
            {(error || status) && (
              <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>
                {error || status}
              </p>
            )}
          </section>
        </div>
      </div>
    </ToolShell>
  );
}