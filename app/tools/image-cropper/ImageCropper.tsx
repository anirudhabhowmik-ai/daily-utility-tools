"use client";

import { useEffect, useState } from "react";
import ToolShell from "../ToolShell";

type Format = "image/png" | "image/jpeg" | "image/webp";
export default function ImageCropper() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [result, setResult] = useState("");
  const [sourceDimensions, setSourceDimensions] = useState<[number, number] | null>(null);
  const [x, setX] = useState("0"); const [y, setY] = useState("0");
  const [width, setWidth] = useState("800"); const [height, setHeight] = useState("800");
  const [ratio, setRatio] = useState("free"); const [rotation, setRotation] = useState(0); const [format, setFormat] = useState<Format>("image/webp"); const [resultFormat, setResultFormat] = useState<Format>("image/webp"); const [quality, setQuality] = useState(90); const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { if (!file || file.size > 100 * 1024 * 1024) { setPreview(""); return; } const url = URL.createObjectURL(file); setPreview(url); return () => URL.revokeObjectURL(url); }, [file]);
  useEffect(() => { if (result) return () => URL.revokeObjectURL(result); }, [result]);
  function choose(selected: File | null) {
    setFile(selected); setResult(""); setSourceDimensions(null); setError(""); setMessage("");
    if (!selected) return;
    if (selected.size > 100 * 1024 * 1024) { setError("Choose an image smaller than 100 MB."); return; }
    void createImageBitmap(selected).then((image) => {
      if (image.width * image.height > 120000000) setError("The source exceeds the 120-megapixel image limit.");
      else { setSourceDimensions([image.width, image.height]); setWidth(String(image.width)); setHeight(String(image.height)); }
      image.close();
    }).catch(() => setError("This browser could not open that image."));
  }
  function reset() { setFile(null); setResult(""); setSourceDimensions(null); setX("0"); setY("0"); setWidth("800"); setHeight("800"); setRatio("free"); setRotation(0); setFormat("image/webp"); setResultFormat("image/webp"); setQuality(90); setError(""); setMessage(""); setBusy(false); }
  function cropPreview() {
    if (!sourceDimensions) return null;
    const [imageWidth, imageHeight] = sourceDimensions;
    const left = Math.max(0, Number(x)); const top = Math.max(0, Number(y));
    if (!Number.isFinite(left) || !Number.isFinite(top) || left >= imageWidth || top >= imageHeight) return null;
    let cropWidth = Math.max(0, Math.min(imageWidth - left, Number(width)));
    let cropHeight = Math.max(0, Math.min(imageHeight - top, Number(height)));
    if (ratio !== "free" && cropWidth > 0 && cropHeight > 0) {
      const [ratioWidth, ratioHeight] = ratio.split(":").map(Number);
      if (cropWidth / cropHeight > ratioWidth / ratioHeight) cropWidth = cropHeight * ratioWidth / ratioHeight;
      else cropHeight = cropWidth * ratioHeight / ratioWidth;
    }
    if (!cropWidth || !cropHeight) return null;
    return { left: `${left / imageWidth * 100}%`, top: `${top / imageHeight * 100}%`, width: `${cropWidth / imageWidth * 100}%`, height: `${cropHeight / imageHeight * 100}%` };
  }
  async function crop() {
    setResult(""); setError(""); setMessage("");
    if (!file) { setError("Choose an image first."); return; }
    if (file.size > 100 * 1024 * 1024) { setError("Choose an image smaller than 100 MB."); return; }
    const values = [x, y, width, height].map(Number);
    if (values.some((value) => !Number.isInteger(value)) || values[0] < 0 || values[1] < 0 || values[2] < 1 || values[3] < 1) { setError("Crop position must be zero or greater and crop dimensions must be positive whole pixels."); return; }
    setBusy(true);
    try {
      const image = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      try {
        if (image.width * image.height > 120000000) throw new Error("The source exceeds the 120-megapixel image limit.");
        if (values[0] >= image.width || values[1] >= image.height) throw new Error("Crop position must be inside the image dimensions.");
        const left = values[0]; const top = values[1];
        const maxW = image.width - left; const maxH = image.height - top;
        let w = Math.max(1, Math.min(maxW, values[2])); let h = Math.max(1, Math.min(maxH, values[3]));
        if (ratio !== "free") { const [rw, rh] = ratio.split(":").map(Number); if (w / h > rw / rh) w = Math.max(1, Math.round(h * rw / rh)); else h = Math.max(1, Math.round(w * rh / rw)); }
        if (w * h > 60000000) throw new Error("Crop area is too large to export safely.");
        const sideways = rotation % 180 !== 0;
        canvas.width = sideways ? h : w; canvas.height = sideways ? w : h;
        const context = canvas.getContext("2d"); if (!context) throw new Error("Your browser could not create an image canvas.");
        if (format === "image/jpeg") { context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); }
        context.translate(canvas.width / 2, canvas.height / 2); context.rotate(rotation * Math.PI / 180);
        context.drawImage(image, left, top, w, h, -w / 2, -h / 2, w, h);
      } finally { image.close(); }
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Image export failed.")), format, quality / 100));
      if (blob.type !== format) throw new Error(`This browser did not export ${format.split("/")[1].toUpperCase()} as requested.`);
      setResultFormat(format); setResult(URL.createObjectURL(blob)); setMessage(`Cropped to ${canvas.width} × ${canvas.height}px${rotation ? ` · rotated ${rotation}°` : ""}.`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The image could not be cropped."); }
    finally { setBusy(false); }
  }
  function download() { if (!result || !file) return; const ext = resultFormat === "image/jpeg" ? "jpg" : resultFormat.split("/")[1]; const a = document.createElement("a"); a.href = result; a.download = `${file.name.replace(/\.[^.]+$/, "")}-toolsab.${ext}`; a.click(); }
  return <ToolShell title="Image Cropper" wide onReset={reset}><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><p>Crop using pixel coordinates, an optional aspect ratio, and a preview of the source image.</p></div><span className="suite-local-badge">Files stay in your browser</span></div>
    <div className="suite-grid"><section className="suite-card"><h3>Source image</h3><label className="suite-drop"><span className="suite-drop-icon">＋</span><strong>{file?.name ?? "Choose an image"}</strong><small>Supported image formats are processed locally in your browser.</small><input type="file" accept="image/*" onChange={(event) => choose(event.currentTarget.files?.[0] ?? null)} /></label>{preview && <div className="suite-image-preview"><div style={{ position: "relative", width: sourceDimensions ? `min(100%, ${420 * sourceDimensions[0] / sourceDimensions[1]}px)` : "100%", aspectRatio: sourceDimensions ? `${sourceDimensions[0]} / ${sourceDimensions[1]}` : undefined, maxHeight: 420, margin: "auto", overflow: "hidden" }}><img src={preview} alt="Image with crop selection preview" style={{ width: "100%", height: "100%", objectFit: "contain" }} />{cropPreview() && <span aria-hidden="true" style={{ position: "absolute", border: "2px solid #ff5a1f", background: "rgba(255,90,31,.14)", boxShadow: "0 0 0 9999px rgba(23,32,51,.18)", pointerEvents: "none", ...cropPreview() }} />}</div><span className="suite-muted">Orange outline previews the crop rectangle.</span></div>}</section>
    <section className="suite-card"><h3>Crop area</h3><label className="suite-field"><span>Crop aspect ratio</span><select className="tool-input" value={ratio} disabled={busy} onChange={(event) => { setRatio(event.target.value); setResult(""); }}><option value="free">Free crop</option><option value="1:1">Square · 1:1</option><option value="4:3">Classic · 4:3</option><option value="16:9">Widescreen · 16:9</option><option value="3:2">Photo · 3:2</option><option value="5:7">Portrait · 5:7</option><option value="3:4">Portrait · 3:4</option></select></label><div className="suite-two-fields">{[[ "Left", x, setX ], [ "Top", y, setY ], [ "Width", width, setWidth ], [ "Height", height, setHeight ]].map(([label, value, setter]) => <label className="suite-field" key={String(label)}><span>{String(label)} (px)</span><input className="tool-input" type="number" min="0" value={String(value)} disabled={busy} onChange={(event) => { (setter as (value: string) => void)(event.target.value); setResult(""); }} /></label>)}</div><label className="suite-field"><span>Rotate crop before export</span><select className="tool-input" value={rotation} disabled={busy} onChange={(event) => { setRotation(Number(event.target.value)); setResult(""); }}><option value={0}>No rotation</option><option value={90}>90° clockwise</option><option value={180}>180°</option><option value={270}>90° counterclockwise</option></select></label><label className="suite-field"><span>Output format</span><select className="tool-input" value={format} disabled={busy} onChange={(event) => { setFormat(event.target.value as Format); setResult(""); }}><option value="image/webp">WebP</option><option value="image/jpeg">JPEG</option><option value="image/png">PNG</option></select></label>{format !== "image/png" && <label className="suite-field"><span>Quality · {quality}%</span><input type="range" min="30" max="100" value={quality} disabled={busy} onChange={(event) => { setQuality(Number(event.target.value)); setResult(""); }} /></label>}<p className="suite-muted">Coordinates start at the top-left. The requested crop is kept within image boundaries; rotation swaps output width and height for quarter turns.</p><button className="btn" type="button" disabled={busy} onClick={() => void crop()}>{busy ? "Cropping…" : "Crop image"}</button></section></div>
    {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}{result && <section className="suite-output"><h3>Cropped result</h3><div className="suite-output-preview"><img src={result} alt="Cropped image preview" /></div><button className="btn" type="button" onClick={download}>Download crop</button></section>}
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
