"use client";

import { useEffect, useState } from "react";
import ToolShell from "../ToolShell";

export default function ImageToBase64() {
  const [file, setFile] = useState<File | null>(null); const [text, setText] = useState(""); const [mode, setMode] = useState<"encode" | "decode">("encode");
  const [error, setError] = useState(""); const [message, setMessage] = useState(""); const [result, setResult] = useState(""); const [resultExtension, setResultExtension] = useState("png"); const [busy, setBusy] = useState(false);
  useEffect(() => { if (result) return () => URL.revokeObjectURL(result); }, [result]);
  function reset() { setFile(null); setText(""); setMode("encode"); setError(""); setMessage(""); setResult(""); setResultExtension("png"); setBusy(false); }
  async function process() {
    setError(""); setMessage(""); setResult("");
    setBusy(true);
    try {
      if (mode === "decode") {
        const value = text.trim();
        const match = /^data:(image\/(?:png|jpeg|webp|gif|bmp|avif));base64,([A-Za-z0-9+/]*={0,2})$/i.exec(value);
        if (!match) throw new Error("Paste a standard Base64 data URL for a supported raster image (PNG, JPEG, WebP, GIF, BMP or AVIF).");
        const payload = match[2];
        if (payload.length > 35_000_000) throw new Error("The encoded data exceeds the 25 MB decoded-image limit.");
        if (!payload.length || payload.length % 4 !== 0) throw new Error("The Base64 payload is incomplete or has invalid padding.");
        let binary: string;
        try { binary = atob(payload); } catch { throw new Error("The Base64 payload is malformed."); }
        if (binary.length > 25 * 1024 * 1024) throw new Error("The decoded image exceeds the 25 MB limit.");
        const bytes = new Uint8Array(binary.length);
        for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
        const blob = new Blob([bytes], { type: match[1].toLowerCase() });
        const bitmap = await createImageBitmap(blob); const width = bitmap.width; const height = bitmap.height; bitmap.close();
        setResultExtension(blob.type === "image/jpeg" ? "jpg" : blob.type.split("/")[1]?.split("+")[0] || "img");
        setResult(URL.createObjectURL(blob)); setMessage(`Decoded image ready · ${width} × ${height}px.`);
      } else {
        if (!file) throw new Error("Choose an image to encode.");
        if (file.size > 25 * 1024 * 1024) throw new Error("Choose an image smaller than 25 MB to keep the generated text manageable.");
        const bytes = new Uint8Array(await file.arrayBuffer()); let binary = "";
        for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
        setText(`data:${file.type || "application/octet-stream"};base64,${btoa(binary)}`); setMessage("Image encoded as a data URL.");
      }
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Base64 conversion failed."); }
    finally { setBusy(false); }
  }
  async function copy() { try { await navigator.clipboard.writeText(text); setMessage("Data URL copied."); setError(""); } catch { setError("Clipboard access is unavailable. Select and copy the data URL manually."); } }
  function downloadText() { const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" })); link.download = "image-data-url.txt"; link.click(); window.setTimeout(() => URL.revokeObjectURL(link.href), 1000); }
  return <ToolShell title="Image to Base64" wide onReset={reset}><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><p>Encode a local image as a Base64 data URL, or decode a validated raster image data URL into a downloadable file.</p></div><span className="suite-local-badge">Files stay in your browser</span></div>
    <div className="suite-grid"><section className="suite-card"><h3>{mode === "encode" ? "Image input" : "Data URL input"}</h3><div className="suite-segment"><button type="button" className={mode === "encode" ? "is-active" : ""} onClick={() => { setMode("encode"); setError(""); setMessage(""); }}>Encode image</button><button type="button" className={mode === "decode" ? "is-active" : ""} onClick={() => { setMode("decode"); setError(""); setMessage(""); }}>Decode data URL</button></div>
      {mode === "encode" ? <label className="suite-drop"><span className="suite-drop-icon">＋</span><strong>{file?.name ?? "Choose an image"}</strong><small>Encoding is performed in this browser.</small><input type="file" accept="image/*" onChange={(event) => { setFile(event.currentTarget.files?.[0] ?? null); setError(""); setMessage(""); }} /></label> : <label className="suite-field"><span>Image data URL</span><textarea className="tool-input suite-code-input" rows={8} value={text} onChange={(event) => setText(event.target.value)} placeholder="data:image/png;base64,..." /></label>}
      <p className="suite-muted">Inputs are limited to 25 MB. Data URLs are validated as Base64 raster images; SVG is excluded to avoid active content in previews.</p><button className="btn" type="button" disabled={busy} onClick={() => void process()}>{busy ? "Processing…" : mode === "encode" ? "Encode image" : "Decode data URL"}</button></section>
      <section className="suite-card"><h3>Result</h3>{mode === "encode" ? <><label className="suite-field"><span>Data URL {text ? `· ${text.length.toLocaleString()} characters` : ""}</span><textarea className="tool-input suite-code-input" rows={8} readOnly value={text} placeholder="Your encoded data URL will appear here." /></label><div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!text} onClick={() => void copy()}>Copy data URL</button><button className="tool-secondary-button" type="button" disabled={!text} onClick={downloadText}>Download text</button></div></> : result ? <div className="suite-output-preview"><img src={result} alt="Decoded image preview" /></div> : <p className="suite-muted">Decoded image preview will appear here.</p>}{result && mode === "decode" && <a className="btn" href={result} download={`decoded-image.${resultExtension}`}>Download image</a>}</section></div>
    {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}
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
