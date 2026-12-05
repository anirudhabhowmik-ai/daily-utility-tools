"use client";

import { useEffect, useState } from "react";
import ToolShell from "../ToolShell";

type Format = "image/png" | "image/jpeg" | "image/webp";
export default function WatermarkImage() {
  const [file, setFile] = useState<File | null>(null); const [preview, setPreview] = useState(""); const [result, setResult] = useState("");
  const [dimensions, setDimensions] = useState<[number, number] | null>(null);
  const [text, setText] = useState("© Your name"); const [color, setColor] = useState("#ffffff"); const [size, setSize] = useState(48); const [opacity, setOpacity] = useState(72);
  const [padding, setPadding] = useState(32);
  const [position, setPosition] = useState("bottom-right"); const [tile, setTile] = useState(false); const [format, setFormat] = useState<Format>("image/webp"); const [resultFormat, setResultFormat] = useState<Format>("image/webp");
  const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { if (!file || file.size > 100 * 1024 * 1024) { setPreview(""); return; } const url = URL.createObjectURL(file); setPreview(url); return () => URL.revokeObjectURL(url); }, [file]);
  useEffect(() => { if (result) return () => URL.revokeObjectURL(result); }, [result]);
  function reset() { setFile(null); setResult(""); setDimensions(null); setText("© Your name"); setColor("#ffffff"); setSize(48); setOpacity(72); setPadding(32); setPosition("bottom-right"); setTile(false); setFormat("image/webp"); setResultFormat("image/webp"); setError(""); setMessage(""); setBusy(false); }
  async function apply() {
    setError(""); setMessage(""); setResult("");
    if (!file) { setError("Choose an image first."); return; }
    if (!text.trim()) { setError("Enter watermark text before exporting."); return; }
    if (file.size > 100 * 1024 * 1024) { setError("Choose an image smaller than 100 MB."); return; }
    if (!Number.isInteger(size) || size < 12 || size > 300) { setError("Watermark font size must be between 12 and 300 pixels."); return; }
    setBusy(true);
    try {
      const image = await createImageBitmap(file);
      if (image.width > 12000 || image.height > 12000 || image.width * image.height > 60000000) { image.close(); throw new Error("Image dimensions exceed the safe export limit."); }
      const canvas = document.createElement("canvas"); canvas.width = image.width; canvas.height = image.height; const context = canvas.getContext("2d");
      if (!context) throw new Error("Your browser could not create an image canvas.");
      if (format === "image/jpeg") { context.fillStyle = "#fff"; context.fillRect(0, 0, canvas.width, canvas.height); }
      context.drawImage(image, 0, 0); image.close();
      if (text.trim()) {
        context.save(); context.globalAlpha = opacity / 100; context.fillStyle = color; context.font = `700 ${size}px system-ui, sans-serif`; context.textBaseline = "middle";
        if (tile) {
          context.textAlign = "center";
          for (let y = size + padding; y < canvas.height; y += size * 2.4 + padding) for (let x = padding + context.measureText(text).width / 2; x < canvas.width; x += Math.max(size * 5, context.measureText(text).width + padding)) context.fillText(text, x, y, canvas.width - padding * 2);
        } else {
          const positions: Record<string, [number, number, CanvasTextAlign]> = { "top-left": [padding, padding + size / 2, "left"], "top-right": [canvas.width - padding, padding + size / 2, "right"], center: [canvas.width / 2, canvas.height / 2, "center"], "bottom-left": [padding, canvas.height - padding - size / 2, "left"], "bottom-right": [canvas.width - padding, canvas.height - padding - size / 2, "right"] };
          const [x, y, align] = positions[position] ?? positions["bottom-right"]; context.textAlign = align; context.shadowColor = "rgba(0,0,0,.45)"; context.shadowBlur = 4; context.fillText(text, x, y, Math.max(1, canvas.width - padding * 2));
        }
        context.restore();
      }
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Your browser could not export this image.")), format, 0.9));
      if (blob.type !== format) throw new Error(`This browser did not export ${format.split("/")[1].toUpperCase()} as requested.`);
      setResultFormat(format); setResult(URL.createObjectURL(blob)); setMessage("Watermark applied to a new copy of your image.");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The watermark could not be applied."); }
    finally { setBusy(false); }
  }
  function download() { if (!result || !file) return; const ext = resultFormat === "image/jpeg" ? "jpg" : resultFormat.split("/")[1]; const a = document.createElement("a"); a.href = result; a.download = `${file.name.replace(/\.[^.]+$/, "")}-toolsab.${ext}`; a.click(); }
  return <ToolShell title="Watermark Image" wide onReset={reset}><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><p>Add a custom text watermark and control its position, color, size, opacity and repetition.</p></div><span className="suite-local-badge">Files stay in your browser</span></div>
    <div className="suite-grid"><section className="suite-card"><h3>Live watermark preview</h3><label className="suite-drop"><span className="suite-drop-icon">＋</span><strong>{file?.name ?? "Choose an image"}</strong><small>Preview updates as you adjust placement. The source remains unchanged.</small><input type="file" accept="image/*" onChange={(event) => { setFile(event.currentTarget.files?.[0] ?? null); setResult(""); setDimensions(null); setError(""); setMessage(""); }} /></label>{preview && <div className="suite-image-preview"><div style={{ position: "relative", width: dimensions ? `min(100%, ${420 * dimensions[0] / dimensions[1]}px)` : "100%", aspectRatio: dimensions ? `${dimensions[0]} / ${dimensions[1]}` : undefined, maxHeight: 420, margin: "auto", overflow: "hidden" }}><img src={preview} alt="Image with live watermark preview" onLoad={(event) => setDimensions([event.currentTarget.naturalWidth, event.currentTarget.naturalHeight])} style={{ display: "block", width: "100%", height: "100%", objectFit: "contain" }} />{tile ? <span aria-hidden="true" style={{ position: "absolute", inset: 0, display: "grid", gridTemplateColumns: "repeat(3,1fr)", gridTemplateRows: "repeat(3,1fr)", alignItems: "center", justifyItems: "center", color, opacity: opacity / 100, fontWeight: 700, fontSize: "clamp(10px,3vw,24px)", textShadow: "0 1px 5px #000" }}>{Array.from({ length: 9 }, (_, index) => <span key={index}>{text}</span>)}</span> : <span aria-hidden="true" style={{ position: "absolute", color, opacity: opacity / 100, fontWeight: 700, fontSize: "clamp(10px,3vw,24px)", textShadow: "0 1px 5px #000", top: position.startsWith("top") ? "4%" : position.startsWith("bottom") ? undefined : "50%", bottom: position.startsWith("bottom") ? "4%" : undefined, left: position.endsWith("left") ? "4%" : position === "center" ? "50%" : undefined, right: position.endsWith("right") ? "4%" : undefined, transform: position === "center" ? "translate(-50%,-50%)" : undefined }}>{text}</span>}</div></div>}</section>
    <section className="suite-card"><h3>Watermark settings</h3><label className="suite-field"><span>Watermark text</span><input className="tool-input" maxLength={100} value={text} onChange={(event) => setText(event.target.value)} /></label><div className="suite-two-fields"><label className="suite-field"><span>Text color</span><input className="tool-input" type="color" value={color} onChange={(event) => setColor(event.target.value)} /></label><label className="suite-field"><span>Font size · px</span><input className="tool-input" type="number" min="12" max="300" value={size} onChange={(event) => setSize(Number(event.target.value))} /></label></div><label className="suite-field"><span>Opacity · {opacity}%</span><input type="range" min="10" max="100" value={opacity} onChange={(event) => setOpacity(Number(event.target.value))} /></label><label className="suite-field"><span>Inset / tile spacing · {padding}px</span><input type="range" min="8" max="120" value={padding} onChange={(event) => setPadding(Number(event.target.value))} /></label><label className="suite-field"><span>Position</span><select className="tool-input" value={position} onChange={(event) => setPosition(event.target.value)} disabled={tile}>{["top-left", "top-right", "center", "bottom-left", "bottom-right"].map((item) => <option key={item} value={item}>{item.replace("-", " ")}</option>)}</select></label><label className="suite-check"><input type="checkbox" checked={tile} onChange={(event) => setTile(event.target.checked)} /> Repeat as a tiled watermark</label><label className="suite-field"><span>Output format</span><select className="tool-input" value={format} onChange={(event) => setFormat(event.target.value as Format)}><option value="image/jpeg">JPEG</option><option value="image/png">PNG</option><option value="image/webp">WebP</option></select></label><button className="btn" type="button" disabled={busy || !file} onClick={() => void apply()}>{busy ? "Applying…" : "Export watermarked copy"}</button></section></div>
    {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}{result && <section className="suite-output"><h3>Watermarked image</h3><div className="suite-output-preview"><img src={result} alt="Watermarked image preview" /></div><button className="btn" type="button" onClick={download}>Download image</button></section>}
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
