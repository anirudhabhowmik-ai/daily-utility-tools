"use client";

import { useEffect, useState } from "react";
import ToolShell from "../ToolShell";

type Format = "image/png" | "image/jpeg" | "image/webp";
export default function ImageConverter() {
  const [files, setFiles] = useState<File[]>([]); const [file, setFile] = useState<File | null>(null); const [preview, setPreview] = useState("");
  const [results, setResults] = useState<Array<{ file: File; url: string; width: number; height: number; size: number; error?: string }>>([]);
  const [format, setFormat] = useState<Format>("image/webp"); const [quality, setQuality] = useState(82); const [maxEdge, setMaxEdge] = useState(1920);
  const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { if (!file || file.size > 100 * 1024 * 1024) { setPreview(""); return; } const url = URL.createObjectURL(file); setPreview(url); return () => URL.revokeObjectURL(url); }, [file]);
  useEffect(() => { if (results.length) return () => results.forEach((item) => { if (item.url) URL.revokeObjectURL(item.url); }); }, [results]);
  function reset() { setFiles([]); setFile(null); setResults([]); setFormat("image/webp"); setQuality(82); setMaxEdge(1920); setError(""); setMessage(""); }
  async function convert() {
    setError(""); setMessage(""); setResults([]);
    if (!files.length) { setError("Choose at least one image first."); return; }
    if (!Number.isInteger(maxEdge) || maxEdge < 1 || maxEdge > 12000) { setError("Maximum image dimension must be between 1 and 12,000 pixels."); return; }
    setBusy(true);
    try {
      const output: typeof results = [];
      for (const input of files) {
        let image: ImageBitmap | null = null;
        try {
          if (input.size > 100 * 1024 * 1024) throw new Error("File exceeds the 100 MB limit.");
          image = await createImageBitmap(input); const scale = Math.min(1, maxEdge / Math.max(image.width, image.height));
          if (image.width * image.height > 120000000) throw new Error("Image exceeds the 120-megapixel source limit.");
          const width = Math.max(1, Math.round(image.width * scale)); const height = Math.max(1, Math.round(image.height * scale));
          if (width * height > 60000000) throw new Error("Output dimensions exceed the safe browser limit.");
          const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height; const context = canvas.getContext("2d");
          if (!context) throw new Error("Your browser could not create an image canvas.");
          if (format === "image/jpeg") { context.fillStyle = "#fff"; context.fillRect(0, 0, width, height); }
          context.drawImage(image, 0, 0, width, height);
          const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Your browser could not export this image format.")), format, quality / 100));
          if (blob.type !== format) throw new Error(`This browser did not export ${format.split("/")[1].toUpperCase()} as requested.`);
          output.push({ file: input, url: URL.createObjectURL(blob), width, height, size: blob.size });
        } catch (caught) { output.push({ file: input, url: "", width: 0, height: 0, size: 0, error: caught instanceof Error ? caught.message : "Conversion failed." }); }
        finally { image?.close(); }
      }
      setResults(output);
      const succeeded = output.filter((item) => !item.error).length;
      setMessage(`${succeeded} of ${files.length} image${files.length === 1 ? "" : "s"} converted to ${format.split("/")[1].toUpperCase()}.`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The image could not be converted."); }
    finally { setBusy(false); }
  }
  function download(item: (typeof results)[number]) { if (!item.url) return; const ext = format === "image/jpeg" ? "jpg" : format.split("/")[1]; const a = document.createElement("a"); a.href = item.url; a.download = `${item.file.name.replace(/\.[^.]+$/, "")}-toolsab.${ext}`; a.click(); }
  return <ToolShell title="Image Converter" wide onReset={reset}><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><p>Convert a batch of images between PNG, JPEG and WebP with one consistent resize and quality profile.</p></div><span className="suite-local-badge">Files stay in your browser</span></div>
    <div className="suite-grid"><section className="suite-card"><h3>Image queue</h3><label className="suite-drop"><span className="suite-drop-icon">＋</span><strong>{files.length ? `${files.length} image${files.length === 1 ? "" : "s"} queued` : "Choose images"}</strong><small>Select up to 10 files · up to 100 MB per image</small><input type="file" accept="image/*" multiple disabled={busy} onChange={(event) => { const selected = Array.from(event.currentTarget.files ?? []).slice(0, 10); setFiles(selected); setFile(selected[0] ?? null); setResults([]); setError(""); setMessage(selected.length === (event.currentTarget.files?.length ?? 0) ? "" : "Only the first 10 selected images were added."); }} /></label>{files.length > 0 && <div className="suite-muted" style={{ marginTop: 12 }}>{files.map((item, index) => <div key={`${item.name}-${item.lastModified}-${index}`}>{item.name} · {(item.size / 1024).toFixed(1)} KB</div>)}</div>}{preview && <div className="suite-image-preview"><img src={preview} alt="First image in the conversion queue" /></div>}</section>
    <section className="suite-card"><h3>Batch conversion profile</h3><label className="suite-field"><span>Maximum longest edge · pixels</span><input className="tool-input" type="number" min="1" max="12000" value={maxEdge} disabled={busy} onChange={(event) => { setMaxEdge(Number(event.target.value)); setResults([]); }} /></label><label className="suite-field"><span>Output format</span><select className="tool-input" value={format} disabled={busy} onChange={(event) => { setFormat(event.target.value as Format); setResults([]); }}><option value="image/webp">WebP · modern and compact</option><option value="image/jpeg">JPEG · widely compatible</option><option value="image/png">PNG · lossless</option></select></label>{format !== "image/png" && <label className="suite-field"><span>Quality <b>{quality}%</b></span><input type="range" min="20" max="100" value={quality} disabled={busy} onChange={(event) => { setQuality(Number(event.target.value)); setResults([]); }} /></label>}<p className="suite-muted">Every image keeps its aspect ratio and is scaled only when it exceeds the maximum edge.</p><button className="btn" type="button" onClick={() => void convert()} disabled={busy || !files.length}>{busy ? "Converting queue…" : `Convert ${files.length || ""} image${files.length === 1 ? "" : "s"}`}</button></section></div>
    {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}{results.length > 0 && <section className="suite-output"><h3>Conversion results</h3><div className="suite-grid">{results.map((item, index) => <article className="suite-card" key={`${item.file.name}-${item.file.lastModified}-${index}`}>{item.error ? <p className="suite-message is-error" role="alert">{item.file.name}: {item.error}</p> : <><div className="suite-output-preview"><img src={item.url} alt={`Converted ${item.file.name}`} /></div><p className="suite-muted">{item.file.name} · {item.width} × {item.height}px · {(item.size / 1024).toFixed(1)} KB</p><button className="btn" type="button" onClick={() => download(item)}>Download</button></>}</article>)}</div></section>}
    <style jsx>{`
      .suite-drop{position:relative;display:grid;gap:6px;min-height:112px;align-content:center;padding:16px 18px;border:1px dashed #d6deea;border-radius:14px;background:linear-gradient(135deg,#fff7f2,#fff);cursor:pointer;transition:border-color .18s,box-shadow .18s}
      .suite-drop:hover,.suite-drop:focus-within{border-color:#ff7a47;box-shadow:0 0 0 3px rgba(255,90,31,.1)}
      .suite-drop strong{color:#172033;font-size:13px;overflow-wrap:anywhere}
      .suite-drop small{color:#687489;font-size:11px;line-height:1.45}
      .suite-drop-icon{display:grid;width:32px;height:32px;place-items:center;border-radius:10px;color:#c44b20;background:#fff0e8;font-size:22px}
      .suite-drop input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
      .suite-image-preview,.suite-output-preview{display:grid;gap:8px;margin-top:14px;padding:9px;border:1px solid #e5e9f0;border-radius:13px;background:linear-gradient(135deg,#f6f8fb,#fff)}
      .suite-image-preview img,.suite-output-preview img{display:block;width:100%;max-height:420px;border-radius:9px;object-fit:contain}
    `}</style>
  </div></ToolShell>;
}
