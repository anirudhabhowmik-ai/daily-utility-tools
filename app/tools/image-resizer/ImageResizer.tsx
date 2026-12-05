"use client";

import { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

export default function ImageResizer() {
  const [files, setFiles] = useState<File[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [results, setResults] = useState<Array<{ file: File; url: string; width: number; height: number; size: number; error?: string }>>([]);
  const [format, setFormat] = useState<"image/png" | "image/jpeg" | "image/webp">("image/webp");
  const [quality, setQuality] = useState(82);
  const [width, setWidth] = useState("");
  const [height, setHeight] = useState("");
  const [ratio, setRatio] = useState(true);
  const [sourceSize, setSourceSize] = useState<[number, number] | null>(null);
  const [preset, setPreset] = useState("original");
  const selectionId = useRef(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!file || file.size > 100 * 1024 * 1024) { setPreview(""); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => { if (!results.length) return; return () => results.forEach((item) => { if (item.url) URL.revokeObjectURL(item.url); }); }, [results]);

  function choose(selectedFiles: File[]) {
    const selected = selectedFiles.slice(0, 10);
    const requestId = ++selectionId.current;
    setFiles(selected);
    setFile(selected[0] ?? null);
    setResults([]);
    setError("");
    setMessage("");
    if (selectedFiles.length > 10) setMessage("Only the first 10 selected images were added to the queue.");
    setSourceSize(null);
    setPreset("original");
    if (!selected.length) { setWidth(""); setHeight(""); return; }
    if (selected[0].size > 100 * 1024 * 1024) { setError("The first image exceeds the 100 MB file limit."); return; }
    void createImageBitmap(selected[0]).then((image) => {
      const dimensions: [number, number] = [image.width, image.height];
      if (requestId === selectionId.current) {
        if (image.width * image.height > 120000000) setError("The first image exceeds the 120-megapixel source limit.");
        else { setSourceSize(dimensions); setWidth(String(image.width)); setHeight(String(image.height)); }
      }
      image.close();
    }).catch(() => { if (requestId === selectionId.current) setError("This browser could not open the first image in the queue."); });
  }

  function reset() {
    selectionId.current++;
    setFiles([]); setFile(null); setResults([]); setWidth(""); setHeight(""); setRatio(true); setSourceSize(null); setPreset("original"); setFormat("image/webp"); setQuality(82);
    setError(""); setMessage("");
  }

  function applyPreset(value: string) {
    setPreset(value);
    setResults([]);
    if (!sourceSize || value === "custom") return;
    const scale = value === "half" ? 0.5 : value === "quarter" ? 0.25 : value === "web" ? Math.min(1, 1920 / Math.max(...sourceSize)) : 1;
    setRatio(true);
    setWidth(String(Math.max(1, Math.round(sourceSize[0] * scale))));
    setHeight(String(Math.max(1, Math.round(sourceSize[1] * scale))));
  }

  async function resize() {
    setError(""); setMessage(""); setResults([]);
    if (!files.length) { setError("Choose at least one image first."); return; }
    const w = Number(width); const h = Number(height);
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > 12000 || h > 12000 || w * h > 60000000) {
      setError("Enter whole pixel dimensions from 1 to 12,000, with no more than 60 million pixels total."); return;
    }
    setBusy(true);
    try {
      const output: typeof results = [];
      for (const input of files) {
        let bitmap: ImageBitmap | null = null;
        try {
          if (input.size > 100 * 1024 * 1024) throw new Error("File exceeds the 100 MB limit.");
          bitmap = await createImageBitmap(input);
          if (bitmap.width * bitmap.height > 120000000) throw new Error("Image exceeds the 120-megapixel source limit.");
          const scale = ratio ? Math.min(w / bitmap.width, h / bitmap.height) : 0;
          const outputWidth = ratio ? Math.max(1, Math.round(bitmap.width * scale)) : w;
          const outputHeight = ratio ? Math.max(1, Math.round(bitmap.height * scale)) : h;
          if (outputWidth * outputHeight > 60000000) throw new Error("Output dimensions exceed the safe browser limit.");
          const canvas = document.createElement("canvas"); canvas.width = outputWidth; canvas.height = outputHeight;
          const context = canvas.getContext("2d"); if (!context) throw new Error("Your browser could not create an image canvas.");
          if (format === "image/jpeg") { context.fillStyle = "#fff"; context.fillRect(0, 0, outputWidth, outputHeight); }
          context.drawImage(bitmap, 0, 0, outputWidth, outputHeight);
          const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Image export failed.")), format, quality / 100));
          if (blob.type !== format) throw new Error(`This browser did not export ${format.split("/")[1].toUpperCase()} as requested.`);
          output.push({ file: input, url: URL.createObjectURL(blob), width: outputWidth, height: outputHeight, size: blob.size });
        } catch (caught) { output.push({ file: input, url: "", width: 0, height: 0, size: 0, error: caught instanceof Error ? caught.message : "Resize failed." }); }
        finally { bitmap?.close(); }
      }
      setResults(output);
      setMessage(`${output.filter((item) => !item.error).length} of ${files.length} images resized. Aspect lock fits each source inside the selected dimensions.`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The image queue could not be resized."); }
    finally { setBusy(false); }
  }

  function download(item: (typeof results)[number]) {
    if (!item.url) return;
    const link = document.createElement("a");
    const extension = format === "image/jpeg" ? "jpg" : format.split("/")[1];
    link.href = item.url; link.download = `${item.file.name.replace(/\.[^.]+$/, "")}-toolsab.${extension}`; link.click();
  }

  return <ToolShell title="Image Resizer" wide onReset={reset}><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><p>Resize up to 10 images with a shared target box, aspect-ratio lock, quick presets and individual output previews.</p></div><span className="suite-local-badge">Files stay in your browser</span></div>
    <div className="suite-grid">
      <section className="suite-card"><h3>Resize queue</h3><label className="suite-drop"><span className="suite-drop-icon">＋</span><strong>{files.length ? `${files.length} image${files.length === 1 ? "" : "s"} queued` : "Choose images"}</strong><small>Select up to 10 images · up to 100 MB each</small><input type="file" accept="image/*" multiple disabled={busy} onChange={(event) => choose(Array.from(event.currentTarget.files ?? []))} /></label>{files.length > 0 && <div className="suite-muted" style={{ marginTop: 12 }}>{files.map((item, index) => <div key={`${item.name}-${item.lastModified}-${index}`}>{item.name} · {(item.size / 1024).toFixed(1)} KB</div>)}</div>}
        {preview && <div className="suite-image-preview"><img src={preview} alt="First image in the resize queue" /></div>}</section>
      <section className="suite-card"><h3>Resize settings</h3><label className="suite-field"><span>Quick size</span><select className="tool-input" value={preset} onChange={(event) => applyPreset(event.target.value)} disabled={!sourceSize}><option value="original">Original dimensions</option><option value="half">50% size</option><option value="quarter">25% size</option><option value="web">Fit within 1920 px</option><option value="custom">Custom dimensions</option></select></label><div className="suite-two-fields">
        <label className="suite-field"><span>Width (pixels)</span><input className="tool-input" type="number" min="1" max="12000" value={width} onChange={(event) => { const next = event.target.value; setWidth(next); setResults([]); if (ratio && sourceSize && Number(next) > 0) setHeight(String(Math.round(Number(next) * sourceSize[1] / sourceSize[0]))); setPreset("custom"); }} /></label>
        <label className="suite-field"><span>Height (pixels)</span><input className="tool-input" type="number" min="1" max="12000" value={height} onChange={(event) => { const next = event.target.value; setHeight(next); setResults([]); if (ratio && sourceSize && Number(next) > 0) setWidth(String(Math.round(Number(next) * sourceSize[0] / sourceSize[1]))); setPreset("custom"); }} /></label>
      </div><label className="suite-check"><input type="checkbox" checked={ratio} onChange={(event) => { const checked = event.target.checked; setRatio(checked); setResults([]); if (checked && sourceSize && Number(width) > 0) setHeight(String(Math.round(Number(width) * sourceSize[1] / sourceSize[0]))); }} /> Keep the current aspect ratio</label>
        <label className="suite-field"><span>Output format</span><select className="tool-input" value={format} disabled={busy} onChange={(event) => { setFormat(event.target.value as typeof format); setResults([]); }}><option value="image/webp">WebP · smaller, modern</option><option value="image/jpeg">JPEG · widely compatible</option><option value="image/png">PNG · lossless</option></select></label>
        {format !== "image/png" && <label className="suite-field"><span>Quality <b>{quality}%</b></span><input type="range" min="20" max="100" value={quality} disabled={busy} onChange={(event) => { setQuality(Number(event.target.value)); setResults([]); }} /></label>}
        <p className="suite-muted">With aspect lock on, each image is proportionally fit inside the width × height target box; without it, every image uses those exact dimensions and may stretch. JPEG fills transparency with white.</p>
        <button type="button" className="btn" onClick={() => void resize()} disabled={busy || !files.length}>{busy ? "Resizing queue…" : `Resize ${files.length || ""} image${files.length === 1 ? "" : "s"}`}</button></section>
    </div>
    {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}
    {results.length > 0 && <section className="suite-output"><h3>Resize results</h3><div className="suite-grid">{results.map((item, index) => <article className="suite-card" key={`${item.file.name}-${item.file.lastModified}-${index}`}>{item.error ? <p className="suite-message is-error" role="alert">{item.file.name}: {item.error}</p> : <><div className="suite-output-preview"><img src={item.url} alt={`Resized ${item.file.name}`} /></div><p className="suite-muted">{item.file.name} · {item.width} × {item.height}px · {(item.size / 1024).toFixed(1)} KB</p><button className="btn" type="button" onClick={() => download(item)}>Download</button></>}</article>)}</div></section>}
    <style jsx>{`
      .suite-drop{position:relative;display:grid;gap:6px;min-height:112px;align-content:center;padding:16px 18px;border:1px dashed #d6deea;border-radius:14px;background:linear-gradient(135deg,#fff7f2,#fff);cursor:pointer;transition:border-color .18s,box-shadow .18s}
      .suite-drop:hover,.suite-drop:focus-within{border-color:#ff7a47;box-shadow:0 0 0 3px rgba(255,90,31,.1)}
      .suite-drop strong{color:#172033;font-size:13px;overflow-wrap:anywhere}
      .suite-drop small{color:#687489;font-size:11px;line-height:1.45}
      .suite-drop-icon{display:grid;width:32px;height:32px;place-items:center;border-radius:10px;color:#c44b20;background:#fff0e8;font-size:22px}
      .suite-drop input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
      .suite-image-preview,.suite-output-preview{display:grid;gap:8px;margin-top:14px;padding:9px;border:1px solid #e5e9f0;border-radius:13px;background:linear-gradient(135deg,#f6f8fb,#fff)}
      .suite-image-preview img,.suite-output-preview img{display:block;width:100%;max-height:420px;border-radius:9px;object-fit:contain}
      .suite-image-preview span{color:#687489;font-size:10px;overflow-wrap:anywhere}
    `}</style>
  </div></ToolShell>;
}
