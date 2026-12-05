"use client";

import { useEffect, useState } from "react";
import ToolShell from "../ToolShell";

type Format = "image/png" | "image/jpeg" | "image/webp";
export default function ImageRotator() {
  const [file, setFile] = useState<File | null>(null); const [preview, setPreview] = useState(""); const [result, setResult] = useState("");
  const [dimensions, setDimensions] = useState<[number, number] | null>(null);
  const [rotation, setRotation] = useState(0); const [flipX, setFlipX] = useState(false); const [flipY, setFlipY] = useState(false); const [format, setFormat] = useState<Format>("image/webp"); const [resultFormat, setResultFormat] = useState<Format>("image/webp");
  const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { if (!file || file.size > 100 * 1024 * 1024) { setPreview(""); return; } const url = URL.createObjectURL(file); setPreview(url); return () => URL.revokeObjectURL(url); }, [file]);
  useEffect(() => { if (result) return () => URL.revokeObjectURL(result); }, [result]);
  function reset() { setFile(null); setResult(""); setDimensions(null); setRotation(0); setFlipX(false); setFlipY(false); setFormat("image/webp"); setResultFormat("image/webp"); setError(""); setMessage(""); setBusy(false); }
  function choose(selected: File | null) {
    setFile(selected); setResult(""); setError(""); setMessage(""); setDimensions(null); setRotation(0); setFlipX(false); setFlipY(false);
    if (selected && selected.size > 100 * 1024 * 1024) { setError("Choose an image smaller than 100 MB."); return; }
    if (selected) void createImageBitmap(selected).then((image) => {
      if (image.width * image.height > 60000000) setError("Image dimensions exceed the safe 60-megapixel export limit.");
      else setDimensions([image.width, image.height]);
      image.close();
    }).catch(() => setError("This browser could not open that image."));
  }
  async function rotate() {
    setError(""); setMessage(""); setResult("");
    if (!file) { setError("Choose an image first."); return; }
    if (file.size > 100 * 1024 * 1024) { setError("Choose an image smaller than 100 MB."); return; }
    setBusy(true);
    try {
      const image = await createImageBitmap(file);
      if (image.width * image.height > 60000000) { image.close(); throw new Error("Image dimensions exceed the safe 60-megapixel export limit."); }
      const sideways = rotation % 180 !== 0;
      const width = sideways ? image.height : image.width; const height = sideways ? image.width : image.height;
      if (width > 12000 || height > 12000 || width * height > 60000000) { image.close(); throw new Error("Image dimensions exceed the safe export limit."); }
      const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height; const context = canvas.getContext("2d");
      if (!context) throw new Error("Your browser could not create an image canvas.");
      if (format === "image/jpeg") { context.fillStyle = "#fff"; context.fillRect(0, 0, width, height); }
      context.translate(width / 2, height / 2); context.rotate(rotation * Math.PI / 180); context.scale(flipX ? -1 : 1, flipY ? -1 : 1); context.drawImage(image, -image.width / 2, -image.height / 2); image.close();
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error("Image export failed.")), format, 0.9));
      setResultFormat(format); setResult(URL.createObjectURL(blob)); setMessage(`Transformed image ready · ${width} × ${height}px.`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The image could not be rotated."); }
    finally { setBusy(false); }
  }
  function download() { if (!result || !file) return; const ext = resultFormat === "image/jpeg" ? "jpg" : resultFormat.split("/")[1]; const a = document.createElement("a"); a.href = result; a.download = `${file.name.replace(/\.[^.]+$/, "")}-toolsab.${ext}`; a.click(); }
  return <ToolShell title="Image Rotator" wide onReset={reset}><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><p>Rotate in quarter-turn increments or flip an image horizontally and vertically.</p></div><span className="suite-local-badge">Files stay in your browser</span></div>
    <div className="suite-grid"><section className="suite-card"><h3>Transform preview</h3><label className="suite-drop"><span className="suite-drop-icon">＋</span><strong>{file?.name ?? "Choose an image"}</strong><small>Rotate or flip before export; the source file is never overwritten.</small><input type="file" accept="image/*" onChange={(event) => choose(event.currentTarget.files?.[0] ?? null)} /></label>{preview && <>{dimensions && <div className="suite-image-preview"><div style={{ position: "relative", width: `min(100%, ${360 * (rotation % 180 ? dimensions[1] / dimensions[0] : dimensions[0] / dimensions[1])}px)`, aspectRatio: `${rotation % 180 ? dimensions[1] : dimensions[0]} / ${rotation % 180 ? dimensions[0] : dimensions[1]}`, maxHeight: 360, margin: "auto", overflow: "hidden" }}><img src={preview} alt="Live transform preview" style={{ position: "absolute", left: "50%", top: "50%", width: rotation % 180 ? `${dimensions[0] / dimensions[1] * 100}%` : "100%", height: rotation % 180 ? `${dimensions[1] / dimensions[0] * 100}%` : "100%", maxWidth: "none", maxHeight: "none", objectFit: "contain", transform: `translate(-50%,-50%) rotate(${rotation}deg) scaleX(${flipX ? -1 : 1}) scaleY(${flipY ? -1 : 1})`, transition: "transform 180ms ease" }} /></div></div>}<p className="suite-muted">{dimensions ? `${rotation % 180 ? dimensions[1] : dimensions[0]} × ${rotation % 180 ? dimensions[0] : dimensions[1]}px output dimensions` : ""}</p></>}</section>
    <section className="suite-card"><h3>Transform</h3><div className="suite-actions"><button type="button" className="tool-secondary-button" onClick={() => setRotation((value) => (value + 270) % 360)}>↶ Rotate left</button><button type="button" className="tool-secondary-button" onClick={() => setRotation((value) => (value + 90) % 360)}>↻ Rotate right</button></div><label className="suite-field"><span>Rotation</span><select className="tool-input" value={rotation} onChange={(event) => setRotation(Number(event.target.value))}><option value={0}>No rotation</option><option value={90}>90° clockwise</option><option value={180}>180°</option><option value={270}>90° counterclockwise</option></select></label><label className="suite-check"><input type="checkbox" checked={flipX} onChange={(event) => setFlipX(event.target.checked)} /> Flip horizontally</label><label className="suite-check"><input type="checkbox" checked={flipY} onChange={(event) => setFlipY(event.target.checked)} /> Flip vertically</label><label className="suite-field"><span>Output format</span><select className="tool-input" value={format} onChange={(event) => setFormat(event.target.value as Format)}><option value="image/jpeg">JPEG</option><option value="image/png">PNG</option><option value="image/webp">WebP</option></select></label><button className="btn" type="button" disabled={busy || !file} onClick={() => void rotate()}>{busy ? "Transforming…" : "Export transformed image"}</button></section></div>
    {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}{result && <section className="suite-output"><h3>Transformed image</h3><div className="suite-output-preview"><img src={result} alt="Rotated image preview" /></div><button className="btn" type="button" onClick={download}>Download image</button></section>}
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
