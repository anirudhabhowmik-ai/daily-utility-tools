"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

const DEFAULT_CHARACTERS = "@%#*+=-:. ";

export default function AsciiArtGenerator() {
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"image" | "text">("image");
  const [sourceText, setSourceText] = useState("");
  const [width, setWidth] = useState(96);
  const [characters, setCharacters] = useState(DEFAULT_CHARACTERS);
  const [invert, setInvert] = useState(false);
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  async function generate() {
    setError("");
    setStatus("");
    setOutput("");
    if (mode === "image" && !file) { setError("Choose an image to turn into ASCII art."); return; }
    if (mode === "image" && file && file.size > 20 * 1024 * 1024) { setError("Choose an image smaller than 20 MB."); return; }
    if (mode === "text" && (!sourceText.trim() || sourceText.length > 2000 || sourceText.split(/\r\n?|\n/).length > 40)) { setError("Enter up to 2,000 characters across no more than 40 lines."); return; }
    if (!Number.isInteger(width) || width < 20 || width > 160) {
      setError("Output width must be between 20 and 160 characters.");
      return;
    }
    const shades = Array.from(characters);
    if (shades.length < 2 || shades.length > 32) {
      setError("Use between 2 and 32 characters in the brightness ramp.");
      return;
    }

    setBusy(true);
    let bitmap: ImageBitmap | null = null;
    try {
      let source: CanvasImageSource;
      let sourceWidth: number;
      let sourceHeight: number;
      if (mode === "image" && file) {
        bitmap = await createImageBitmap(file);
        if (bitmap.width * bitmap.height > 100_000_000) throw new Error("The image is larger than the 100-megapixel processing limit.");
        source = bitmap;
        sourceWidth = bitmap.width;
        sourceHeight = bitmap.height;
      } else {
        const lines = sourceText.split(/\r\n?|\n/);
        const canvas = document.createElement("canvas");
        canvas.width = 1200;
        canvas.height = Math.min(1200, Math.max(120, lines.length * 100));
        const textContext = canvas.getContext("2d");
        if (!textContext) throw new Error("Your browser could not create a text canvas.");
        textContext.fillStyle = "#fff";
        textContext.fillRect(0, 0, canvas.width, canvas.height);
        textContext.fillStyle = "#111";
        textContext.font = "700 72px monospace";
        const widestLine = Math.max(...lines.map((line) => textContext.measureText(line).width), 1);
        const fontSize = Math.max(12, Math.min(72, Math.floor(1160 / widestLine * 72)));
        textContext.font = `700 ${fontSize}px monospace`;
        textContext.textBaseline = "top";
        lines.forEach((line, index) => textContext.fillText(line, 20, 12 + index * Math.ceil(fontSize * 1.25), 1160));
        source = canvas;
        sourceWidth = canvas.width;
        sourceHeight = canvas.height;
      }
      const rows = Math.max(1, Math.min(240, Math.round(width * sourceHeight / sourceWidth * 0.52)));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = rows;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) throw new Error("Your browser could not create an image canvas.");
      context.drawImage(source, 0, 0, width, rows);
      const pixels = context.getImageData(0, 0, width, rows).data;
      const ramp = invert ? [...shades].reverse() : shades;
      const lines: string[] = [];
      for (let y = 0; y < rows; y++) {
        let line = "";
        for (let x = 0; x < width; x++) {
          const offset = (y * width + x) * 4;
          const alpha = pixels[offset + 3] / 255;
          const red = 255 * (1 - alpha) + pixels[offset] * alpha;
          const green = 255 * (1 - alpha) + pixels[offset + 1] * alpha;
          const blue = 255 * (1 - alpha) + pixels[offset + 2] * alpha;
          const brightness = (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255;
          const characterIndex = Math.min(ramp.length - 1, Math.floor(brightness * ramp.length));
          line += ramp[characterIndex];
        }
        lines.push(line);
      }
      setOutput(lines.join("\n"));
      setStatus(mode === "image" ? `Created ${width} × ${rows} character art from ${file?.name}.` : `Created ${width} × ${rows} character art from your text.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The image could not be converted.");
    } finally {
      bitmap?.close();
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(output);
      setStatus("Copied ASCII art.");
      setError("");
    } catch {
      setError("Clipboard access is unavailable in this browser.");
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([output], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "ascii-art.txt";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <ToolShell title="ASCII Art Generator" wide onReset={() => { setFile(null); setMode("image"); setSourceText(""); setWidth(96); setCharacters(DEFAULT_CHARACTERS); setInvert(false); setOutput(""); setError(""); setStatus(""); setBusy(false); }}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro"><div><span className="suite-eyebrow">ASCII ART STUDIO · PRIVATE BY DESIGN</span><p>Turn an image or short text into copyable art by mapping pixel brightness to a character ramp.</p></div><span className="suite-local-badge">Runs locally</span></div>
        <div className="suite-grid">
          <section className="suite-card"><h3>Source and style</h3><label className="suite-field"><span>Source type</span><select className="tool-input" value={mode} disabled={busy} onChange={(event) => { setMode(event.target.value as "image" | "text"); setOutput(""); setError(""); setStatus(""); }}><option value="image">Image to ASCII</option><option value="text">Text to ASCII</option></select></label>{mode === "image" ? <label className="suite-field"><span>Source image · up to 20 MB</span><input className="tool-input" type="file" accept="image/*" disabled={busy} onChange={(event) => { setFile(event.currentTarget.files?.[0] ?? null); setOutput(""); setError(""); setStatus(""); }} /></label> : <label className="suite-field"><span>Text · maximum 2,000 characters</span><textarea className="tool-input" rows={4} maxLength={2000} value={sourceText} disabled={busy} onChange={(event) => setSourceText(event.target.value)} placeholder="Type a short heading or phrase…" /> </label>}<label className="suite-field"><span>Output width · {width} characters</span><input className="tool-input" type="range" min="20" max="160" value={width} disabled={busy} onChange={(event) => setWidth(Number(event.target.value))} /></label><label className="suite-field"><span>Brightness character ramp · dark to light</span><input className="tool-input" value={characters} maxLength={32} disabled={busy} onChange={(event) => setCharacters(event.target.value)} /></label><label className="suite-check"><input type="checkbox" checked={invert} disabled={busy} onChange={(event) => setInvert(event.target.checked)} /> Reverse brightness mapping</label><p className="suite-muted">Use a monospace font when pasting the result. Images are sampled on a small pixel grid; typed text is rasterized locally first.</p><button type="button" className="btn" disabled={busy || (mode === "image" ? !file : !sourceText.trim())} onClick={() => void generate()}>{busy ? "Creating art…" : "Generate ASCII art"}</button></section>
          <section className="suite-card"><h3>Text art preview</h3><pre className="suite-output-preview" style={{ maxHeight: 420, overflow: "auto", whiteSpace: "pre", fontFamily: "monospace", fontSize: 8, lineHeight: 1.05 }}>{output || "Your image-based ASCII art will appear here."}</pre><div className="suite-actions"><button type="button" className="tool-secondary-button" disabled={!output} onClick={() => void copy()}>Copy art</button><button type="button" className="tool-secondary-button" disabled={!output} onClick={download}>Download TXT</button></div>{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}</section>
        </div>
      </div>
    </ToolShell>
  );
}
