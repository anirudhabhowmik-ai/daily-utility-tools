"use client";

import { useEffect, useState } from "react";
import ToolShell from "../ToolShell";

type Format = "image/png" | "image/jpeg" | "image/webp";
export default function PhotoEditor() {
  const [file, setFile] = useState<File | null>(null); const [preview, setPreview] = useState(""); const [result, setResult] = useState("");
  const [brightness, setBrightness] = useState(100); const [contrast, setContrast] = useState(100); const [saturation, setSaturation] = useState(100); const [warmth, setWarmth] = useState(0); const [sharpness, setSharpness] = useState(0);
  const [format, setFormat] = useState<Format>("image/webp"); const [resultFormat, setResultFormat] = useState<Format>("image/webp"); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [preset, setPreset] = useState("custom"); const [showOriginal, setShowOriginal] = useState(false);
  useEffect(() => { if (!file || file.size > 100 * 1024 * 1024) { setPreview(""); return; } const url = URL.createObjectURL(file); setPreview(url); return () => URL.revokeObjectURL(url); }, [file]);
  useEffect(() => { if (result) return () => URL.revokeObjectURL(result); }, [result]);
  function reset() { setFile(null); setResult(""); setBrightness(100); setContrast(100); setSaturation(100); setWarmth(0); setSharpness(0); setFormat("image/webp"); setResultFormat("image/webp"); setError(""); setMessage(""); setBusy(false); setPreset("custom"); setShowOriginal(false); }
  function applyPreset(value: string) {
    setPreset(value); setShowOriginal(false); setResult(""); setMessage("");
    const presets: Record<string, [number, number, number, number, number]> = { original: [100, 100, 100, 0, 0], vivid: [105, 112, 145, 8, 12], warm: [105, 100, 108, 32, 0], mono: [105, 112, 0, 0, 10] };
    const next = presets[value] ?? presets.original;
    setBrightness(next[0]); setContrast(next[1]); setSaturation(next[2]); setWarmth(next[3]); setSharpness(next[4]);
  }
  function updateControl(setter: (value: number) => void, value: number) {
    setter(value); setPreset("custom"); setResult(""); setMessage("");
  }
  async function edit() {
    setError(""); setMessage(""); setResult("");
    if (!file) { setError("Choose a photo first."); return; }
    if (file.size > 100 * 1024 * 1024) { setError("Choose an image smaller than 100 MB."); return; }
    setBusy(true);
    try {
      const image = await createImageBitmap(file);
      if (image.width > 12000 || image.height > 12000 || image.width * image.height > 60000000) { image.close(); throw new Error("This image is too large to edit safely. Choose an image under 60 million pixels."); }
      if (sharpness > 0 && image.width * image.height > 12000000) { image.close(); throw new Error("Sharpening is limited to 12 megapixels to avoid excessive browser memory use. Reduce the image dimensions first."); }
      const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height; const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) { image.close(); throw new Error("Your browser could not create an image canvas."); }
      if (format === "image/jpeg") { context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); }
      context.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%) sepia(${Math.max(0, warmth)}%)`;
      context.drawImage(image, 0, 0); image.close(); context.filter = "none";
      if (warmth < 0) { context.save(); context.globalAlpha = Math.min(0.35, Math.abs(warmth) / 200); context.fillStyle = "#2c79ba"; context.fillRect(0, 0, canvas.width, canvas.height); context.restore(); }
      if (sharpness > 0) {
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height); const source = new Uint8ClampedArray(pixels.data); const amount = sharpness / 100;
        for (let y = 1; y < canvas.height - 1; y++) for (let x = 1; x < canvas.width - 1; x++) {
          const index = (y * canvas.width + x) * 4;
          for (let channel = 0; channel < 3; channel++) {
            const center = source[index + channel]; const neighbors = source[index - 4 + channel] + source[index + 4 + channel] + source[index - canvas.width * 4 + channel] + source[index + canvas.width * 4 + channel];
            pixels.data[index + channel] = Math.max(0, Math.min(255, center + amount * (4 * center - neighbors)));
          }
        }
        context.putImageData(pixels, 0, 0);
      }
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Your browser could not export this image.")), format, 0.9));
      if (blob.type !== format) throw new Error(`This browser did not export ${format.split("/")[1].toUpperCase()} as requested.`);
      setResultFormat(format); setResult(URL.createObjectURL(blob)); setMessage("Edited image is ready. The original file remains unchanged.");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The photo could not be edited."); }
    finally { setBusy(false); }
  }
  function download() { if (!result || !file) return; const ext = resultFormat === "image/jpeg" ? "jpg" : resultFormat.split("/")[1]; const a = document.createElement("a"); a.href = result; a.download = `${file.name.replace(/\.[^.]+$/, "")}-toolsab.${ext}`; a.click(); }
  const controls: Array<[string, number, (value: number) => void, number, number]> = [["Brightness", brightness, setBrightness, 0, 200], ["Contrast", contrast, setContrast, 0, 200], ["Saturation", saturation, setSaturation, 0, 200], ["Warmth / tint", warmth, setWarmth, -100, 100], ["Sharpen", sharpness, setSharpness, 0, 100]];
  return <ToolShell title="Photo Editor" wide onReset={reset}><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><p>Adjust brightness, contrast, saturation, warmth and sharpening before exporting a new copy.</p></div><span className="suite-local-badge">Files stay in your browser</span></div>
    <div className="suite-grid"><section className="suite-card"><h3>Live photo preview</h3><label className="suite-drop"><span className="suite-drop-icon">＋</span><strong>{file?.name ?? "Choose a photo"}</strong><small>Adjustments are previews until you export; the source remains unchanged.</small><input type="file" accept="image/*" onChange={(event) => { setFile(event.currentTarget.files?.[0] ?? null); setResult(""); setError(""); setMessage(""); setShowOriginal(false); }} /></label>{preview && <><div className="suite-image-preview" style={{ position: "relative", overflow: "hidden" }}><img src={preview} alt={showOriginal ? "Original photo preview" : "Edited photo preview"} style={{ filter: showOriginal ? "none" : `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%) sepia(${Math.max(0, warmth)}%)`, width: "100%" }} />{!showOriginal && warmth < 0 && <span aria-hidden="true" style={{ position: "absolute", inset: 0, pointerEvents: "none", background: "#2c79ba", opacity: Math.min(0.35, Math.abs(warmth) / 200) }} />}</div><div className="suite-actions"><button className="tool-secondary-button" type="button" onClick={() => setShowOriginal((value) => !value)}>{showOriginal ? "Show adjusted preview" : "Compare original"}</button><span className="suite-muted">{showOriginal ? "Original" : `${preset === "custom" ? "Custom adjustments" : `${preset} preset`} preview`}</span></div></>}</section>
    <section className="suite-card"><h3>Non-destructive adjustments</h3><label className="suite-field"><span>Starting look</span><select className="tool-input" value={preset} onChange={(event) => applyPreset(event.target.value)}><option value="custom">Custom</option><option value="original">Original</option><option value="vivid">Vivid</option><option value="warm">Warm</option><option value="mono">Monochrome</option></select></label>{controls.map(([label, value, setter, min, max]) => <label className="suite-field" key={label}><span>{label} <b>{value}</b>{label === "Sharpen" ? " · export only" : ""}</span><input type="range" min={min} max={max} value={value} onChange={(event) => updateControl(setter, Number(event.target.value))} /></label>)}<label className="suite-field"><span>Export format</span><select className="tool-input" value={format} onChange={(event) => setFormat(event.target.value as Format)}><option value="image/jpeg">JPEG</option><option value="image/webp">WebP</option><option value="image/png">PNG</option></select></label><p className="suite-muted">Brightness, contrast, saturation and tint preview live. Sharpening is applied during export only; strong settings can create edge artifacts.</p><button className="btn" type="button" disabled={busy} onClick={() => void edit()}>{busy ? "Applying…" : "Export edited copy"}</button></section></div>
    {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}{result && <section className="suite-output"><h3>Edited copy</h3><div className="suite-output-preview"><img src={result} alt="Edited photo preview" /></div><button className="btn" type="button" onClick={download}>Download edited photo</button></section>}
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
