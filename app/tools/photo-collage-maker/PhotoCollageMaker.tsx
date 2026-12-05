"use client";

import { useEffect, useState } from "react";
import ToolShell from "../ToolShell";

type Format = "image/png" | "image/jpeg" | "image/webp";
export default function PhotoCollageMaker() {
  const [files, setFiles] = useState<File[]>([]); const [result, setResult] = useState("");
  const [columns, setColumns] = useState(2); const [gap, setGap] = useState(16); const [background, setBackground] = useState("#ffffff");
  const [layout, setLayout] = useState<"grid" | "featured">("grid"); const [fit, setFit] = useState<"cover" | "contain">("cover"); const [resultSize, setResultSize] = useState(0); const [resultDimensions, setResultDimensions] = useState<[number, number] | null>(null);
  const [format, setFormat] = useState<Format>("image/webp"); const [resultFormat, setResultFormat] = useState<Format>("image/webp"); const [quality, setQuality] = useState(82); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (result) return () => URL.revokeObjectURL(result); }, [result]);
  function reset() { setFiles([]); setResult(""); setColumns(2); setGap(16); setBackground("#ffffff"); setLayout("grid"); setFit("cover"); setResultSize(0); setResultDimensions(null); setFormat("image/webp"); setResultFormat("image/webp"); setQuality(82); setError(""); setMessage(""); setBusy(false); }
  async function createCollage() {
    setError(""); setMessage(""); setResult(""); setResultSize(0); setResultDimensions(null);
    if (files.length < 2) { setError("Choose at least two images for a collage."); return; }
    if (files.length > 20 || (layout === "grid" && (!Number.isInteger(columns) || columns < 1 || columns > 6)) || !Number.isInteger(gap) || gap < 0 || gap > 60 || quality < 20 || quality > 100) { setError("Check the queue, layout, gutter and export quality settings."); return; }
    setBusy(true);
    let images: ImageBitmap[] = [];
    try {
      for (const file of files) {
        if (file.size > 100 * 1024 * 1024) throw new Error("Choose images smaller than 100 MB each.");
        let image: ImageBitmap;
        try { image = await createImageBitmap(file); } catch { throw new Error(`Could not open ${file.name}. Choose a browser-supported image.`); }
        if (image.width * image.height > 120000000) { image.close(); throw new Error(`${file.name} exceeds the 120-megapixel source limit.`); }
        images.push(image);
      }
      const count = Math.max(1, Math.min(6, Math.floor(columns)));
      const cellWidth = 600; const cellHeight = 450; const padding = Math.max(0, Math.min(60, Math.floor(gap)));
      const featuredRows = Math.max(1, Math.ceil((images.length - 1) / 2));
      const width = layout === "grid" ? count * cellWidth + (count + 1) * padding : 1600 + 3 * padding;
      const height = layout === "grid" ? Math.ceil(images.length / count) * cellHeight + (Math.ceil(images.length / count) + 1) * padding : featuredRows * 300 + (featuredRows + 1) * padding;
      if (width * height > 60000000) throw new Error("The collage dimensions are too large to export safely.");
      const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height; const context = canvas.getContext("2d");
      if (!context) throw new Error("Your browser could not create an image canvas.");
      context.fillStyle = background; context.fillRect(0, 0, width, height);
      const drawPhoto = (image: ImageBitmap, x: number, y: number, targetWidth: number, targetHeight: number) => {
        context.save(); context.beginPath(); context.rect(x, y, targetWidth, targetHeight); context.clip();
        const scale = fit === "cover" ? Math.max(targetWidth / image.width, targetHeight / image.height) : Math.min(targetWidth / image.width, targetHeight / image.height);
        const drawWidth = image.width * scale; const drawHeight = image.height * scale;
        if (fit === "cover") { context.beginPath(); context.rect(x, y, targetWidth, targetHeight); context.clip(); }
        context.drawImage(image, x + (targetWidth - drawWidth) / 2, y + (targetHeight - drawHeight) / 2, drawWidth, drawHeight); context.restore();
      };
      if (layout === "grid") images.forEach((image, index) => drawPhoto(image, padding + (index % count) * (cellWidth + padding), padding + Math.floor(index / count) * (cellHeight + padding), cellWidth, cellHeight));
      else images.forEach((image, index) => {
        if (index === 0) drawPhoto(image, padding, padding, 800, height - padding * 2);
        else { const item = index - 1; drawPhoto(image, padding * 2 + 800 + (item % 2) * (400 + padding), padding + Math.floor(item / 2) * (300 + padding), 400, 300); }
      });
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Your browser could not export the collage.")), format, quality / 100));
      if (blob.type !== format) throw new Error(`This browser did not export ${format.split("/")[1].toUpperCase()} as requested.`);
      setResultFormat(format); setResult(URL.createObjectURL(blob)); setResultSize(blob.size); setResultDimensions([width, height]); setMessage(`Collage ready · ${files.length} photos · ${layout === "grid" ? `${count}-column grid` : "featured layout"}.`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The collage could not be created."); }
    finally { images.forEach((image) => image.close()); setBusy(false); }
  }
  function download() { if (!result) return; const extension = resultFormat === "image/jpeg" ? "jpg" : resultFormat.split("/")[1]; const a = document.createElement("a"); a.href = result; a.download = `photo-collage.${extension}`; a.click(); }
  return <ToolShell title="Photo Collage Maker" wide onReset={reset}><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><p>Compose a balanced grid or featured-first collage, tune cell fit and gutters, and export one image file.</p></div><span className="suite-local-badge">Files stay in your browser</span></div>
    <div className="suite-grid"><section className="suite-card"><h3>Photo queue</h3><label className="suite-drop"><span className="suite-drop-icon">＋</span><strong>{files.length ? `${files.length} photos selected` : "Select 2–20 images"}</strong><small>Processing stays in your browser. Selection order determines layout order.</small><input type="file" accept="image/*" multiple disabled={busy} onChange={(event) => { const selected = Array.from(event.currentTarget.files ?? []).slice(0, 20); setFiles(selected); setResult(""); setError(""); setMessage(selected.length === (event.currentTarget.files?.length ?? 0) ? "" : "Only the first 20 selected images were added."); }} /></label>{files.length > 0 && <ol className="suite-muted" style={{ paddingLeft: 22 }}>{files.map((file, index) => <li key={`${file.name}-${file.lastModified}-${index}`} style={{ margin: "8px 0" }}>{file.name}<span style={{ display: "inline-flex", gap: 4, marginLeft: 8 }}><button type="button" className="tool-secondary-button" disabled={busy || index === 0} onClick={() => { setFiles((current) => { const next = [...current]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; }); setResult(""); }} aria-label={`Move ${file.name} up`}>↑</button><button type="button" className="tool-secondary-button" disabled={busy || index === files.length - 1} onClick={() => { setFiles((current) => { const next = [...current]; [next[index + 1], next[index]] = [next[index], next[index + 1]]; return next; }); setResult(""); }} aria-label={`Move ${file.name} down`}>↓</button><button type="button" className="tool-secondary-button" disabled={busy} onClick={() => { setFiles((current) => current.filter((_, itemIndex) => itemIndex !== index)); setResult(""); }} aria-label={`Remove ${file.name}`}>Remove</button></span></li>)}</ol>}</section>
    <section className="suite-card"><h3>Layout and export</h3><label className="suite-field"><span>Composition</span><select className="tool-input" value={layout} onChange={(event) => setLayout(event.target.value as "grid" | "featured")}><option value="grid">Balanced grid</option><option value="featured">Featured first photo</option></select></label>{layout === "grid" && <label className="suite-field"><span>Columns</span><input className="tool-input" type="number" min="1" max="6" value={columns} onChange={(event) => setColumns(Math.max(1, Math.min(6, Number(event.target.value))))} /></label>}<label className="suite-field"><span>Photo fit</span><select className="tool-input" value={fit} onChange={(event) => setFit(event.target.value as "cover" | "contain")}><option value="cover">Fill cells · crop edges</option><option value="contain">Fit whole photo · use background bars</option></select></label><label className="suite-field"><span>Gutter · pixels</span><input className="tool-input" type="number" min="0" max="60" value={gap} onChange={(event) => setGap(Math.max(0, Math.min(60, Number(event.target.value))))} /></label><label className="suite-field"><span>Canvas background</span><input className="tool-input" type="color" value={background} onChange={(event) => setBackground(event.target.value)} /></label><label className="suite-field"><span>Export format</span><select className="tool-input" value={format} onChange={(event) => setFormat(event.target.value as Format)}><option value="image/webp">WebP</option><option value="image/jpeg">JPEG</option><option value="image/png">PNG</option></select></label>{format !== "image/png" && <label className="suite-field"><span>Quality <b>{quality}%</b></span><input type="range" min="20" max="100" value={quality} onChange={(event) => setQuality(Number(event.target.value))} /></label>}<p className="suite-muted">Choose fill to crop photo edges into equal cells, or fit to show every pixel with background bars. Reorder the queue to change placement.</p><button className="btn" type="button" disabled={busy || files.length < 2} onClick={() => void createCollage()}>{busy ? "Creating…" : "Create collage"}</button></section></div>
    {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}{result && <section className="suite-output"><div className="suite-output-heading"><h3>Collage preview</h3><span className="suite-muted">{resultDimensions?.[0]} × {resultDimensions?.[1]}px · {(resultSize / 1024).toFixed(1)} KB</span></div><div className="suite-output-preview"><img src={result} alt="Generated photo collage preview" /></div><button className="btn" type="button" onClick={download}>Download collage</button></section>}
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
