"use client";

import { useEffect, useState } from "react";
import ToolShell from "../ToolShell";

type Format = "image/png" | "image/jpeg" | "image/webp";
export default function ImageCompressor() {
  const [files, setFiles] = useState<File[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [results, setResults] = useState<Array<{ file: File; url: string; size: number; width: number; height: number; error?: string }>>([]);
  const [quality, setQuality] = useState(82);
  const [format, setFormat] = useState<Format>("image/webp");
  const [maxEdge, setMaxEdge] = useState(1920);
  const [targetKB, setTargetKB] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!file || file.size > 100 * 1024 * 1024) { setPreview(""); return; } const url = URL.createObjectURL(file); setPreview(url); return () => URL.revokeObjectURL(url); }, [file]);
  useEffect(() => { if (results.length) return () => results.forEach((item) => { if (item.url) URL.revokeObjectURL(item.url); }); }, [results]);
  function reset() { setFiles([]); setFile(null); setResults([]); setQuality(82); setFormat("image/webp"); setMaxEdge(1920); setTargetKB(""); setError(""); setMessage(""); }
  async function compress() {
    setError(""); setMessage(""); setResults([]);
    if (!files.length) { setError("Choose at least one image first."); return; }
    if (!Number.isInteger(maxEdge) || maxEdge < 1 || maxEdge > 12000) { setError("Maximum image dimension must be between 1 and 12,000 pixels."); return; }
    if (targetKB.trim() && (!Number.isFinite(Number(targetKB)) || Number(targetKB) <= 0 || Number(targetKB) > 100000)) { setError("Target file size must be between 1 and 100,000 kilobytes, or leave it blank."); return; }
    setBusy(true);
    try {
      const output: typeof results = [];
      for (const input of files) {
        let bitmap: ImageBitmap | null = null;
        try {
          if (input.size > 100 * 1024 * 1024) throw new Error("File exceeds the 100 MB limit.");
          bitmap = await createImageBitmap(input);
          if (bitmap.width * bitmap.height > 120000000) throw new Error("Image exceeds the 120-megapixel source limit.");
          const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
          const width = Math.max(1, Math.round(bitmap.width * scale)); const height = Math.max(1, Math.round(bitmap.height * scale));
          if (width * height > 60000000) throw new Error("Output dimensions exceed the safe browser limit.");
          const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
          const context = canvas.getContext("2d"); if (!context) throw new Error("Your browser could not create an image canvas.");
          if (format === "image/jpeg") { context.fillStyle = "#fff"; context.fillRect(0, 0, width, height); }
          context.drawImage(bitmap, 0, 0, width, height);
          const encode = (value: number) => new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Your browser could not export this image format.")), format, value / 100));
          let blob = await encode(quality);
          const target = Number(targetKB) * 1024;
          if (target > 0 && format !== "image/png") {
            let low = 20; let high = quality; let smallest = blob;
            for (let attempt = 0; blob.size > target && attempt < 7 && low <= high; attempt++) {
              const candidateQuality = Math.floor((low + high) / 2);
              const candidate = await encode(candidateQuality);
              if (candidate.size < smallest.size) smallest = candidate;
              if (candidate.size <= target) { blob = candidate; low = candidateQuality + 1; }
              else high = candidateQuality - 1;
            }
            if (blob.size > target) blob = smallest;
          }
          if (blob.type !== format) throw new Error(`This browser did not export ${format.split("/")[1].toUpperCase()} as requested.`);
          output.push({ file: input, url: URL.createObjectURL(blob), size: blob.size, width, height });
        } catch (caught) {
          output.push({ file: input, url: "", size: 0, width: 0, height: 0, error: caught instanceof Error ? caught.message : "Compression failed." });
        } finally { bitmap?.close(); }
      }
      setResults(output);
      const successful = output.filter((item) => !item.error);
      const successfulSavings = successful.reduce((total, item) => total + item.file.size - item.size, 0);
      const totalOriginal = successful.reduce((total, item) => total + item.file.size, 0);
      const percentChange = totalOriginal ? successfulSavings / totalOriginal * 100 : 0;
      setMessage(`${successful.length} of ${files.length} images compressed · ${totalOriginal ? `${Math.abs(percentChange).toFixed(1)}% average ${percentChange >= 0 ? "size reduction" : "size increase"}` : "no successful outputs"}.`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The image queue could not be compressed."); }
    finally { setBusy(false); }
  }
  function download(item: (typeof results)[number]) { if (!item.url) return; const ext = format === "image/jpeg" ? "jpg" : format.split("/")[1]; const link = document.createElement("a"); link.href = item.url; link.download = `${item.file.name.replace(/\.[^.]+$/, "")}-toolsab.${ext}`; link.click(); }
  return <ToolShell title="Image Compressor" wide onReset={reset}><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><p>Compress up to 10 images with a shared quality and dimension profile, and review each file's size change before download.</p></div><span className="suite-local-badge">Files stay in your browser</span></div>
    <div className="suite-grid">    <section className="suite-card"><h3>Compression queue</h3><label className="suite-drop"><span className="suite-drop-icon">＋</span><strong>{files.length ? `${files.length} image${files.length === 1 ? "" : "s"} queued` : "Choose images"}</strong><small>Select up to 10 images · up to 100 MB each</small><input type="file" accept="image/*" multiple disabled={busy} onChange={(event) => { const selected = Array.from(event.currentTarget.files ?? []).slice(0, 10); setFiles(selected); setFile(selected[0] ?? null); setResults([]); setError(""); setMessage(selected.length === (event.currentTarget.files?.length ?? 0) ? "" : "Only the first 10 selected images were added."); }} /></label>{files.length > 0 && <div className="suite-muted" style={{ marginTop: 12 }}>{files.map((item, index) => <div key={`${item.name}-${item.lastModified}-${index}`}>{item.name} · {(item.size / 1024).toFixed(1)} KB</div>)}</div>}{preview && <div className="suite-image-preview"><img src={preview} alt="First image in the compression queue" /></div>}</section>
    <section className="suite-card"><h3>Shared compression profile</h3><label className="suite-field"><span>Maximum longest edge · pixels</span><input className="tool-input" type="number" min="1" max="12000" value={maxEdge} disabled={busy} onChange={(event) => { setMaxEdge(Number(event.target.value)); setResults([]); }} /></label><label className="suite-field"><span>Target file size per image · KB (optional)</span><input className="tool-input" type="number" min="1" max="100000" value={targetKB} disabled={busy} onChange={(event) => { setTargetKB(event.target.value); setResults([]); }} placeholder="Leave blank to use quality only" /></label><label className="suite-field"><span>Output format</span><select className="tool-input" value={format} disabled={busy} onChange={(event) => { setFormat(event.target.value as Format); setResults([]); }}><option value="image/webp">WebP · smaller, modern</option><option value="image/jpeg">JPEG · widely compatible</option><option value="image/png">PNG · lossless</option></select></label>{format !== "image/png" && <label className="suite-field"><span>Quality ceiling <b>{quality}%</b></span><input type="range" min="20" max="100" value={quality} disabled={busy} onChange={(event) => { setQuality(Number(event.target.value)); setResults([]); }} /></label>}<p className="suite-muted">Target size is a best-effort goal applied separately to each JPEG or WebP. PNG exports are lossless and do not use quality adjustments.</p><button className="btn" type="button" onClick={() => void compress()} disabled={busy || !files.length}>{busy ? "Compressing queue…" : `Compress ${files.length || ""} image${files.length === 1 ? "" : "s"}`}</button></section></div>
    {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}
    {results.length > 0 && <section className="suite-output"><h3>Compression results</h3><div className="suite-grid">{results.map((item, index) => <article className="suite-card" key={`${item.file.name}-${item.file.lastModified}-${index}`}>{item.error ? <p className="suite-message is-error" role="alert">{item.file.name}: {item.error}</p> : <><div className="suite-output-preview"><img src={item.url} alt={`Compressed ${item.file.name}`} /></div><p className="suite-muted">{item.file.name} · {item.width} × {item.height}px · {(item.file.size / 1024).toFixed(1)} KB → {(item.size / 1024).toFixed(1)} KB</p><button className="btn" type="button" onClick={() => download(item)}>Download</button></>}</article>)}</div></section>}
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
