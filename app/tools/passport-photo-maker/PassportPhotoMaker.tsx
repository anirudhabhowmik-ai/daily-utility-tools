"use client";

import { useEffect, useState } from "react";
import ToolShell from "../ToolShell";

export default function PassportPhotoMaker() {
  const [file, setFile] = useState<File | null>(null); const [preview, setPreview] = useState(""); const [result, setResult] = useState("");
  const [preset, setPreset] = useState("35x45"); const [background, setBackground] = useState("#ffffff"); const [sheet, setSheet] = useState(false);
  const [dpi, setDpi] = useState(300); const [copies, setCopies] = useState(6); const [columns, setColumns] = useState(2); const [gutter, setGutter] = useState(24);
  const [format, setFormat] = useState("image/jpeg"); const [resultFormat, setResultFormat] = useState("image/jpeg"); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!file || file.size > 100 * 1024 * 1024) { setPreview(""); return; } const url = URL.createObjectURL(file); setPreview(url); return () => URL.revokeObjectURL(url); }, [file]);
  useEffect(() => { if (result) return () => URL.revokeObjectURL(result); }, [result]);
  function reset() { setFile(null); setResult(""); setPreset("35x45"); setBackground("#ffffff"); setSheet(false); setDpi(300); setCopies(6); setColumns(2); setGutter(24); setFormat("image/jpeg"); setResultFormat("image/jpeg"); setError(""); setMessage(""); setBusy(false); }
  async function createPhoto() {
    setResult(""); setError(""); setMessage("");
    if (!file) { setError("Choose a portrait photo first."); return; }
    if (file.size > 100 * 1024 * 1024) { setError("Choose an image smaller than 100 MB."); return; }
    if (![150, 300, 600].includes(dpi) || (sheet && (!Number.isInteger(copies) || copies < 2 || copies > 24 || !Number.isInteger(columns) || columns < 1 || columns > 4 || !Number.isInteger(gutter) || gutter < 0 || gutter > 80))) { setError("Check the print resolution, copy count, columns and gutter settings."); return; }
    setBusy(true);
    try {
      const image = await createImageBitmap(file);
      if (image.width * image.height > 120000000) { image.close(); throw new Error("The portrait exceeds the 120-megapixel source limit."); }
      const sizes: Record<string, [number, number]> = { "35x45": [35, 45], "2x2": [50.8, 50.8], "50x50": [50, 50] };
      const [photoWidthMm, photoHeightMm] = sizes[preset] ?? sizes["35x45"];
      const ratio = photoWidthMm / photoHeightMm;
      const width = Math.round(photoWidthMm / 25.4 * dpi); const height = Math.round(photoHeightMm / 25.4 * dpi);
      const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
      try {
        const context = canvas.getContext("2d"); if (!context) throw new Error("Your browser could not create an image canvas.");
        const sourceRatio = image.width / image.height; let sx = 0; let sy = 0; let sw = image.width; let sh = image.height;
        if (sourceRatio > ratio) { sw = image.height * ratio; sx = (image.width - sw) / 2; } else { sh = image.width / ratio; sy = (image.height - sh) / 2; }
        context.fillStyle = background; context.fillRect(0, 0, width, height); context.drawImage(image, sx, sy, sw, sh, 0, 0, width, height);
      } finally { image.close(); }
      let output = canvas;
      if (sheet) {
        const safeColumns = Math.min(copies, columns);
        const rows = Math.ceil(copies / safeColumns);
        output = document.createElement("canvas"); output.width = width * safeColumns + gutter * (safeColumns + 1); output.height = height * rows + gutter * (rows + 1);
        if (output.width * output.height > 60000000) throw new Error("The print sheet exceeds the safe 60-megapixel browser limit. Reduce the print resolution or number of copies.");
        const sheetContext = output.getContext("2d"); if (!sheetContext) throw new Error("Your browser could not create a print sheet.");
        sheetContext.fillStyle = background; sheetContext.fillRect(0, 0, output.width, output.height);
        for (let index = 0; index < copies; index++) {
          const col = index % safeColumns; const row = Math.floor(index / safeColumns);
          sheetContext.drawImage(canvas, gutter + col * (width + gutter), gutter + row * (height + gutter));
        }
      }
      const blob = await new Promise<Blob>((resolve, reject) => output.toBlob((value) => value ? resolve(value) : reject(new Error("Image export failed.")), format, 0.92));
      if (blob.type !== format) throw new Error(`This browser did not export ${format.split("/")[1].toUpperCase()} as requested.`);
      setResultFormat(format); setResult(URL.createObjectURL(blob)); setMessage(`Prepared ${sheet ? `${copies} prints` : "your cropped photo"} · ${width} × ${height}px at ${dpi} DPI nominal resolution${sheet ? ` · sheet ${output.width} × ${output.height}px` : ""}.`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The photo could not be prepared."); }
    finally { setBusy(false); }
  }
  function download() { if (!result || !file) return; const extension = resultFormat === "image/jpeg" ? "jpg" : resultFormat.split("/")[1]; const a = document.createElement("a"); a.href = result; a.download = `${file.name.replace(/\.[^.]+$/, "")}-toolsab.${extension}`; a.click(); }
  return <ToolShell title="Passport Photo Maker" wide onReset={reset}><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><p>Center-crop a portrait to common photo proportions or create a six-photo print sheet.</p></div><span className="suite-local-badge">Files stay in your browser</span></div>
    <div className="suite-grid"><section className="suite-card"><h3>Portrait photo</h3><label className="suite-drop"><span className="suite-drop-icon">＋</span><strong>{file?.name ?? "Choose a portrait"}</strong><small>Use a clear, front-facing photo. The tool does not verify official photo rules.</small><input type="file" accept="image/*" onChange={(event) => { setFile(event.currentTarget.files?.[0] ?? null); setResult(""); setError(""); setMessage(""); }} /></label>{preview && <div className="suite-image-preview"><img src={preview} alt="Original portrait preview" /></div>}</section>
    <section className="suite-card"><h3>Photo settings</h3><label className="suite-field"><span>Photo size preset</span><select className="tool-input" value={preset} onChange={(event) => setPreset(event.target.value)}><option value="35x45">35 × 45 mm · common passport size</option><option value="2x2">2 × 2 in · common US format</option><option value="50x50">50 × 50 mm · square format</option></select></label><label className="suite-field"><span>Print resolution</span><select className="tool-input" value={dpi} onChange={(event) => setDpi(Number(event.target.value))}><option value={150}>150 DPI · draft</option><option value={300}>300 DPI · standard print</option><option value={600}>600 DPI · high resolution</option></select></label><label className="suite-field"><span>Background color</span><input className="tool-input" type="color" value={background} onChange={(event) => setBackground(event.target.value)} /></label><label className="suite-check"><input type="checkbox" checked={sheet} onChange={(event) => setSheet(event.target.checked)} /> Create a multi-photo print sheet</label>{sheet && <><div className="suite-two-fields"><label className="suite-field"><span>Photo copies</span><input className="tool-input" type="number" min="2" max="24" value={copies} onChange={(event) => setCopies(Math.max(2, Math.min(24, Number(event.target.value))))} /></label><label className="suite-field"><span>Columns</span><select className="tool-input" value={columns} onChange={(event) => setColumns(Number(event.target.value))}><option value={1}>1 column</option><option value={2}>2 columns</option><option value={3}>3 columns</option><option value={4}>4 columns</option></select></label></div><label className="suite-field"><span>Gutter · {gutter}px</span><input type="range" min="0" max="80" value={gutter} onChange={(event) => setGutter(Number(event.target.value))} /></label></>}<label className="suite-field"><span>Output format</span><select className="tool-input" value={format} onChange={(event) => setFormat(event.target.value)}><option value="image/jpeg">JPEG</option><option value="image/png">PNG</option><option value="image/webp">WebP</option></select></label><p className="suite-muted">This tool center-crops and sizes your photo. DPI sets pixel dimensions only; use your print dialog to confirm the physical print size. It does not assess face position, shadows or government requirements.</p><button className="btn" type="button" disabled={busy} onClick={() => void createPhoto()}>{busy ? "Preparing…" : "Prepare photo"}</button></section></div>
    {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}{result && <section className="suite-output"><h3>Prepared photo</h3><div className="suite-output-preview"><img src={result} alt="Prepared photo preview" /></div><button className="btn" type="button" onClick={download}>Download photo</button></section>}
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
