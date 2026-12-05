"use client";

import { useEffect, useState } from "react";
import ToolShell from "../ToolShell";

function hsl(r: number, g: number, b: number) {
  const [red, green, blue] = [r, g, b].map((value) => value / 255);
  const max = Math.max(red, green, blue); const min = Math.min(red, green, blue); const delta = max - min;
  let hue = 0;
  if (delta) { if (max === red) hue = ((green - blue) / delta) % 6; else if (max === green) hue = (blue - red) / delta + 2; else hue = (red - green) / delta + 4; }
  hue = Math.round(hue * 60); if (hue < 0) hue += 360;
  const lightness = (max + min) / 2; const saturation = delta ? delta / (1 - Math.abs(2 * lightness - 1)) : 0;
  return `hsl(${hue} ${Math.round(saturation * 100)}% ${Math.round(lightness * 100)}%)`;
}

export default function ImageColorPicker() {
  const [file, setFile] = useState<File | null>(null); const [url, setUrl] = useState(""); const [sample, setSample] = useState(""); const [error, setError] = useState(""); const [message, setMessage] = useState("");
  const [palette,setPalette] = useState<Array<{ hex: string; rgb: string; rgba: string; hsl: string; alpha: number }>>([]);
  useEffect(() => { if (!file) { setUrl(""); return; } const objectUrl = URL.createObjectURL(file); setUrl(objectUrl); return () => URL.revokeObjectURL(objectUrl); }, [file]);
  function reset() { setFile(null); setSample(""); setPalette([]); setError(""); setMessage(""); }
  function choose(selected: File | null) {
    setSample(""); setPalette([]); setError(""); setMessage("");
    if (selected && selected.size > 100 * 1024 * 1024) { setFile(null); setError("Choose an image smaller than 100 MB."); return; }
    setFile(selected);
  }
  function pick(event: React.MouseEvent<HTMLCanvasElement>) {
    const canvas = event.currentTarget; const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height || !canvas.width || !canvas.height) return;
    const imageRatio = canvas.width / canvas.height;
    let drawnWidth = rect.width; let drawnHeight = rect.height; let offsetX = 0; let offsetY = 0;
    if (rect.width / rect.height > imageRatio) { drawnWidth = rect.height * imageRatio; offsetX = (rect.width - drawnWidth) / 2; }
    else { drawnHeight = rect.width / imageRatio; offsetY = (rect.height - drawnHeight) / 2; }
    const localX = event.clientX - rect.left - offsetX; const localY = event.clientY - rect.top - offsetY;
    if (localX < 0 || localY < 0 || localX >= drawnWidth || localY >= drawnHeight) return;
    const x = Math.floor(localX / drawnWidth * canvas.width);
    const y = Math.floor(localY / drawnHeight * canvas.height);
    try {
      const pixel = canvas.getContext("2d", { willReadFrequently: true })?.getImageData(x, y, 1, 1).data;
      if (!pixel) return;
      const [r, g, b, alphaByte] = pixel; const alpha = Math.round(alphaByte / 255 * 100);
      const hex = `#${[r, g, b].map((value) => value.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
      const color = { hex, rgb: `rgb(${r}, ${g}, ${b})`, rgba: `rgba(${r}, ${g}, ${b}, ${(alphaByte / 255).toFixed(3)})`, hsl: hsl(r, g, b), alpha };
      setSample(`${hex} · ${color.rgb} · ${color.hsl} · ${alpha}% opacity`);
      setPalette((current) => current.some((item) => item.hex === hex && item.alpha === alpha) ? current : [...current, color].slice(-32));
      setMessage("");
    } catch { setError("The browser could not read this image pixel. Try a smaller image."); }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(sample.split(" · ")[0]); setMessage("HEX color copied."); setError(""); }
    catch { setError("Clipboard access is unavailable. Select and copy the HEX value manually."); }
  }
  function exportPalette() {
    if (!palette.length) return;
    const contents = `:root {\n${palette.map((color, index) => `  --sample-${String(index + 1).padStart(2, "0")}: ${color.alpha < 100 ? color.rgba : color.hex};`).join("\n")}\n}\n`;
    const url = URL.createObjectURL(new Blob([contents], { type: "text/css;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "image-color-palette.css"; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <ToolShell title="Image Color Picker" wide onReset={reset}><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">IMAGE STUDIO · PRIVATE BY DESIGN</span><p>Click a pixel to sample exact HEX, RGB and HSL color values from your image.</p></div><span className="suite-local-badge">Files stay in your browser</span></div>
    <section className="suite-card"><h3>Choose an image</h3><label className="suite-drop"><span className="suite-drop-icon">＋</span><strong>{file?.name ?? "Choose an image"}</strong><small>Sampled locally · images are limited to 40 megapixels and 100 MB for reliable pixel access.</small><input type="file" accept="image/*" onChange={(event) => choose(event.currentTarget.files?.[0] ?? null)} /></label>
      {url && <div className="suite-color-sampler"><p className="suite-muted">Click anywhere on the preview to sample a pixel. Alpha is included for transparent pixels; image content is not modified.</p><canvas className="suite-sample-canvas" ref={(canvas) => { if (!canvas || !url) return; canvas.width = 0; canvas.height = 0; const image = new Image(); image.onload = () => { if (image.naturalWidth * image.naturalHeight > 40000000) { setError("This image exceeds the 40-megapixel sampling limit. Choose a smaller image."); return; } canvas.width = image.naturalWidth; canvas.height = image.naturalHeight; const context = canvas.getContext("2d", { willReadFrequently: true }); if (!context) { setError("Your browser could not read image pixels."); return; } context.drawImage(image, 0, 0); }; image.onerror = () => setError("This browser could not open that image."); image.src = url; }} onClick={pick} aria-label="Click to sample a color from the image" />{sample && <div className="suite-color-result"><span style={{ background: sample.split(" · ")[0] }} /><code>{sample}</code><button className="tool-secondary-button" type="button" onClick={() => void copy()}>Copy HEX</button></div>}{palette.length > 0 && <section className="suite-color-palette" aria-label="Sampled color palette"><div className="suite-output-heading"><h3>Sampled palette</h3><span className="suite-muted">{palette.length} unique colors · up to 32</span></div><div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(110px,1fr))", gap: 8, margin: "12px 0" }}>{palette.map((color,index) => <button key={`${color.hex}-${color.alpha}`} type="button" className="tool-secondary-button" onClick={() => { setSample(`${color.hex} · ${color.rgb} · ${color.hsl} · ${color.alpha}% opacity`); void navigator.clipboard?.writeText(color.hex).catch(() => undefined); }} title={`${color.rgba} · ${color.hsl}`} style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}><span style={{ flex: "0 0 24px", height: 24, borderRadius: 6, background: color.rgba, border: "1px solid #dce1e9" }} /><code>{color.hex}</code></button>)}</div><button className="tool-secondary-button" type="button" onClick={exportPalette}>Export CSS variables</button><button className="tool-secondary-button" type="button" onClick={() => setPalette([])}>Clear palette</button></section>}</div>}
    </section>{(error || message) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}
    <style jsx>{`
      .suite-drop{position:relative;display:grid;gap:6px;min-height:112px;align-content:center;padding:16px 18px;border:1px dashed #d6deea;border-radius:14px;background:linear-gradient(135deg,#fff7f2,#fff);cursor:pointer;transition:border-color .18s,box-shadow .18s}
      .suite-drop:hover,.suite-drop:focus-within{border-color:#ff7a47;box-shadow:0 0 0 3px rgba(255,90,31,.1)}
      .suite-drop strong{color:#172033;font-size:13px;overflow-wrap:anywhere}
      .suite-drop small{color:#687489;font-size:11px;line-height:1.45}
      .suite-drop-icon{display:grid;width:32px;height:32px;place-items:center;border-radius:10px;color:#c44b20;background:#fff0e8;font-size:22px}
      .suite-drop input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
      .suite-sample-canvas{display:block;width:100%;height:auto;max-height:72vh;border:1px solid #e5e9f0;border-radius:12px;background:#f7f8fa;object-fit:contain;cursor:crosshair}
      .suite-color-result{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px}
      .suite-color-result>span{width:38px;height:38px;border:1px solid #dce1e9;border-radius:10px;box-shadow:inset 0 0 0 1px rgba(255,255,255,.35)}
      .suite-color-result code{flex:1;min-width:170px;color:#263248;font:12px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere}
    `}</style>
  </div></ToolShell>;
}
