"use client";

import { useEffect, useState } from "react";
import ToolShell from "../ToolShell";
// gifenc has no bundled type declarations.
// @ts-ignore
import { GIFEncoder, quantize, applyPalette } from "gifenc";

type GifFrameImage = CanvasImageSource & { duration?: number; close?: () => void };
type Decoder = { tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } | null }; decode: (options: { frameIndex: number; completeFramesOnly?: boolean }) => Promise<{ image: GifFrameImage }>; close: () => void };
type DecoderConstructor = new (options: { data: BufferSource; type: string }) => Decoder;
function validDimensions(width: number, height: number) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 12000 || height > 12000 || width * height > 60000000) throw new Error("Output dimensions exceed the safe browser limit.");
}
export default function GifCompressor() {
  const [file, setFile] = useState<File | null>(null); const [preview, setPreview] = useState(""); const [result, setResult] = useState(""); const [maxEdge, setMaxEdge] = useState(1920);
  const [colors, setColors] = useState(128); const [maxFps, setMaxFps] = useState(20); const [resultSize, setResultSize] = useState(0); const [outputFrames, setOutputFrames] = useState(0); const [progress, setProgress] = useState(0); const [busy, setBusy] = useState(false);
  const [error, setError] = useState(""); const [message, setMessage] = useState("");
  useEffect(() => { if (!file || file.size > 50 * 1024 * 1024) { setPreview(""); return; } const url = URL.createObjectURL(file); setPreview(url); return () => URL.revokeObjectURL(url); }, [file]);
  useEffect(() => { if (result) return () => URL.revokeObjectURL(result); }, [result]);
  function reset() { setFile(null); setResult(""); setMaxEdge(1920); setColors(128); setMaxFps(20); setResultSize(0); setOutputFrames(0); setProgress(0); setBusy(false); setError(""); setMessage(""); }
  async function compress() {
    setError(""); setMessage(""); setResult(""); setProgress(0);
    if (!file) { setError("Choose an animated GIF first."); return; }
    if (file.size > 50 * 1024 * 1024) { setError("Choose an animated GIF smaller than 50 MB."); return; }
    if (!Number.isInteger(maxEdge) || maxEdge < 1 || maxEdge > 12000) { setError("Maximum image dimension must be between 1 and 12,000 pixels."); return; }
    const DecoderClass = (window as Window & { ImageDecoder?: DecoderConstructor }).ImageDecoder;
    if (!DecoderClass) { setError("Animated GIF compression requires the WebCodecs ImageDecoder API, which this browser does not support. Try a current Chromium-based browser."); return; }
    setBusy(true);
    let decoder: Decoder | null = null;
    try {
      decoder = new DecoderClass({ data: await file.arrayBuffer(), type: "image/gif" });
      await decoder.tracks.ready; const count = decoder.tracks.selectedTrack?.frameCount ?? 0;
      if (count < 1) throw new Error("No animation frames were found in this GIF.");
      if (count > 300) throw new Error("This GIF has more than 300 frames. Choose a shorter animation to avoid excessive memory use.");
      const first = await decoder.decode({ frameIndex: 0, completeFramesOnly: true }); const firstFrame = first.image as GifFrameImage & { displayWidth?: number; displayHeight?: number; codedWidth?: number; codedHeight?: number };
      const sourceWidth = Number(firstFrame.displayWidth ?? firstFrame.codedWidth); const sourceHeight = Number(firstFrame.displayHeight ?? firstFrame.codedHeight);
      if (!sourceWidth || !sourceHeight) { firstFrame.close?.(); throw new Error("The browser could not read this GIF's frame dimensions."); }
      if (sourceWidth * sourceHeight > 120000000) { firstFrame.close?.(); throw new Error("The GIF source exceeds the 120-megapixel frame limit."); }
      const scale = Math.min(1, maxEdge / Math.max(sourceWidth, sourceHeight)); const width = Math.max(1, Math.round(sourceWidth * scale)); const height = Math.max(1, Math.round(sourceHeight * scale)); validDimensions(width, height);
      const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height; const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) { firstFrame.close?.(); throw new Error("Your browser could not create an image canvas."); }
      const encoder = GIFEncoder();
      let elapsed = 0; let writtenFrames = 0; const frameInterval = 1000 / maxFps;
      for (let index = 0; index < count; index++) {
        const frame = index === 0 ? first : await decoder.decode({ frameIndex: index, completeFramesOnly: true });
        context.clearRect(0, 0, width, height); context.drawImage(frame.image, 0, 0, width, height);
        const delay = Math.max(20, Math.round((frame.image.duration ?? 100000) / 1000));
        elapsed += delay;
        if (index === 0 || elapsed >= frameInterval || index === count - 1) {
          const pixels = context.getImageData(0, 0, width, height).data; const palette = quantize(pixels, colors); const indexed = applyPalette(pixels, palette);
          encoder.writeFrame(indexed, width, height, { palette, delay: elapsed, repeat: 0, dispose: 1 }); writtenFrames++; elapsed = 0;
        }
        frame.image.close?.();
        setProgress(Math.round((index + 1) / count * 100)); if (index % 4 === 3) await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
      }
      encoder.finish(); const blob = new Blob([encoder.bytes()], { type: "image/gif" }); setResult(URL.createObjectURL(blob)); setResultSize(blob.size); setOutputFrames(writtenFrames);
      const difference = ((blob.size / file.size - 1) * 100).toFixed(1);
      setMessage(`Encoded ${writtenFrames} of ${count} frames at ${width} × ${height}px · ${blob.size <= file.size ? `${Math.abs(Number(difference))}% smaller` : `${difference}% larger`} than source.`);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The GIF could not be compressed."); }
    finally { decoder?.close(); setBusy(false); setProgress(0); }
  }
  function download() { if (!result || !file) return; const a = document.createElement("a"); a.href = result; a.download = `${file.name.replace(/\.[^.]+$/, "")}-toolsab.gif`; a.click(); }
  return <ToolShell title="GIF Compressor" wide onReset={reset}><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><p>Re-encode animated GIF frames with a smaller color palette and optional dimension reduction.</p></div><span className="suite-local-badge">Files stay in your browser</span></div>
    <div className="suite-grid"><section className="suite-card"><h3>Animated GIF</h3><label className="suite-drop"><span className="suite-drop-icon">＋</span><strong>{file?.name ?? "Choose an animated GIF"}</strong><small>Up to 50 MB · frame decoding uses your browser's WebCodecs support.</small><input type="file" accept="image/gif,.gif" onChange={(event) => { setFile(event.currentTarget.files?.[0] ?? null); setResult(""); setResultSize(0); setError(""); setMessage(""); }} /></label>{preview && <div className="suite-image-preview"><img src={preview} alt="Original animated GIF preview" /><span>{((file?.size ?? 0) / 1024).toFixed(1)} KB · original animation</span></div>}</section>
    <section className="suite-card"><h3>Compression controls</h3><label className="suite-field"><span>Maximum longest edge · pixels</span><input className="tool-input" type="number" min="1" max="12000" value={maxEdge} onChange={(event) => setMaxEdge(Number(event.target.value))} /></label><label className="suite-field"><span>Palette quality</span><select className="tool-input" value={colors} onChange={(event) => setColors(Number(event.target.value))}>{[32, 64, 128, 256].map((value) => <option key={value} value={value}>{value} colors · {value <= 64 ? "smaller" : value >= 256 ? "best color fidelity" : "balanced"}</option>)}</select></label><label className="suite-field"><span>Maximum output frame rate</span><select className="tool-input" value={maxFps} onChange={(event) => setMaxFps(Number(event.target.value))}>{[5, 10, 15, 20, 30].map((value) => <option key={value} value={value}>{value} FPS</option>)}</select></label><p className="suite-muted">Lower frame rates skip redundant frames and accumulate their display time. Output is re-encoded to loop continuously; timing and color appearance may differ slightly.</p><button className="btn" type="button" disabled={busy} onClick={() => void compress()}>{busy ? `Processing ${progress}%` : "Compress animated GIF"}</button></section></div>
    {(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}{result && <section className="suite-output"><div className="suite-output-heading"><h3>Compressed animation</h3><span className="suite-muted">{outputFrames} frames · {((resultSize) / 1024).toFixed(1)} KB</span></div><div className="suite-output-preview"><img src={result} alt="Compressed animated GIF preview" /></div><button className="btn" type="button" onClick={download}>Download GIF</button></section>}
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
