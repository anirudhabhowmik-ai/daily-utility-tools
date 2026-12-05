"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

export default function TextToBinaryConverter() {
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<"encode" | "decode">("encode");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  function convert() {
    setError("");
    setStatus("");
    try {
      if (!input.trim()) throw new Error("Enter text or binary data first.");
      if (mode === "encode") {
        const bytes = new TextEncoder().encode(input);
        setOutput(Array.from(bytes, (byte) => byte.toString(2).padStart(8, "0")).join(" "));
        setStatus(`Encoded ${bytes.length.toLocaleString()} UTF-8 byte${bytes.length === 1 ? "" : "s"}.`);
        return;
      }

      const binary = input.replace(/\s+/g, "");
      if (!/^[01]+$/.test(binary)) throw new Error("Binary input may contain only 0s, 1s, and whitespace.");
      if (binary.length % 8 !== 0) throw new Error("Binary input must contain complete 8-bit bytes.");
      const bytes = Uint8Array.from(binary.match(/.{8}/g) ?? [], (byte) => parseInt(byte, 2));
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      setOutput(decoded);
      setStatus(`Decoded ${bytes.length.toLocaleString()} UTF-8 byte${bytes.length === 1 ? "" : "s"}.`);
    } catch (caught) {
      setOutput("");
      setError(caught instanceof Error ? caught.message : "The input could not be converted.");
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(output);
      setStatus("Copied the result.");
      setError("");
    } catch {
      setError("Clipboard access is unavailable in this browser.");
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([output], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = mode === "encode" ? "text-as-binary.txt" : "decoded-text.txt";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <ToolShell title="Text to Binary Converter" wide onReset={() => { setInput(""); setOutput(""); setError(""); setStatus(""); setMode("encode"); }}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro"><div><span className="suite-eyebrow">TEXT &amp; BINARY · PRIVATE BY DESIGN</span><p>Convert Unicode text to UTF-8 binary or turn complete 8-bit groups back into readable text.</p></div><span className="suite-local-badge">Runs locally</span></div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>Input</h3>
            <label className="suite-field"><span>Conversion direction</span><select className="tool-input" value={mode} onChange={(event) => { setMode(event.target.value as "encode" | "decode"); setOutput(""); setError(""); setStatus(""); }}><option value="encode">Text to binary</option><option value="decode">Binary to text</option></select></label>
            <label className="suite-field"><span>{mode === "encode" ? "Text to encode" : "Binary bytes"}</span><textarea className="tool-input suite-code-input" rows={10} value={input} onChange={(event) => { setInput(event.target.value); setError(""); setStatus(""); }} placeholder={mode === "encode" ? "Type or paste text, including Unicode characters…" : "01001000 01101001"} /></label>
            <p className="suite-muted">Text is encoded as UTF-8. Binary mode accepts whitespace between bytes but requires complete 8-bit groups.</p>
            <button type="button" className="btn" onClick={convert}>{mode === "encode" ? "Convert to binary" : "Decode binary"}</button>
          </section>
          <section className="suite-card">
            <h3>Result</h3>
            <textarea className="tool-input suite-code-input" rows={10} readOnly value={output} placeholder="Your converted result will appear here." />
            <div className="suite-actions"><button type="button" className="tool-secondary-button" disabled={!output} onClick={() => void copy()}>Copy result</button><button type="button" className="tool-secondary-button" disabled={!output} onClick={download}>Download</button></div>
            {(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
          </section>
        </div>
      </div>
    </ToolShell>
  );
}
