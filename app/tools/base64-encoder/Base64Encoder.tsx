"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

function encode(value: string, safe: boolean, format: "text" | "hex") {
  let bytes: Uint8Array;
  if (format === "hex") {
    const compact = value.replace(/[\s:_-]/g, "");
    if (!/^(?:[0-9a-fA-F]{2})*$/.test(compact)) throw new Error("Enter hexadecimal bytes in complete pairs, for example: 48 65 6c 6c 6f.");
    bytes = Uint8Array.from(compact.match(/.{2}/g) ?? [], (pair) => Number.parseInt(pair, 16));
  } else bytes = new TextEncoder().encode(value);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + 0x8000, bytes.length)));
  const encoded = btoa(binary);
  return { output: safe ? encoded.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : encoded, byteLength: bytes.length };
}

export default function Base64Encoder() {
  const [input, setInput] = useState(""); const [output, setOutput] = useState(""); const [urlSafe, setUrlSafe] = useState(false); const [format, setFormat] = useState<"text" | "hex">("text"); const [error, setError] = useState(""); const [status, setStatus] = useState("");
  const process = () => { setError(""); setStatus(""); try { const result = encode(input, urlSafe, format); setOutput(result.output); setStatus(`Encoded ${result.byteLength.toLocaleString()} byte${result.byteLength === 1 ? "" : "s"} locally.`); } catch (e) { setOutput(""); setError(e instanceof Error ? e.message : "The input could not be encoded."); } };
  const copy = async () => { try { await navigator.clipboard.writeText(output); setStatus("Copied to clipboard."); setError(""); } catch { setError("Clipboard access is unavailable in this browser."); } };
  const download = () => { const url = URL.createObjectURL(new Blob([output], { type: "text/plain;charset=utf-8" })); const a = document.createElement("a"); a.href = url; a.download = "encoded.txt"; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); };
  return <ToolShell title="Base64 Encoder" wide onReset={() => { setInput(""); setOutput(""); setUrlSafe(false); setFormat("text"); setError(""); setStatus(""); }}><div className="suite-workspace"><div className="suite-workspace-intro"><div><span className="suite-eyebrow">BASE64 ENCODER · PRIVATE BY DESIGN</span><p>Encode UTF-8 text or raw hexadecimal bytes as standard or URL-safe Base64.</p></div><span className="suite-local-badge">Runs locally</span></div><div className="suite-grid"><section className="suite-card"><h3>Data to encode</h3><label className="suite-field"><span>Input format</span><select className="tool-input" value={format} onChange={(e) => setFormat(e.target.value as "text" | "hex")}><option value="text">UTF-8 text</option><option value="hex">Hexadecimal bytes</option></select></label><label className="suite-field"><span>{format === "text" ? "Text" : "Hex bytes (pairs separated by spaces are allowed)"}</span><textarea className="tool-input suite-code-input" rows={12} value={input} onChange={(e) => setInput(e.target.value)} placeholder={format === "text" ? "Enter Unicode text to encode…" : "48 65 6c 6c 6f"} /></label><label className="suite-check"><input type="checkbox" checked={urlSafe} onChange={(e) => setUrlSafe(e.target.checked)} /> Use URL-safe Base64 variant</label><p className="suite-muted">URL-safe output replaces + and / with - and _, and omits trailing padding.</p><button className="btn" type="button" onClick={process}>Encode {format === "text" ? "text" : "bytes"}</button></section><section className="suite-card"><h3>Base64 output</h3><textarea className="tool-input suite-code-input" rows={12} readOnly value={output} placeholder="Encoded Base64 will appear here."/><div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!output} onClick={() => void copy()}>Copy result</button><button className="tool-secondary-button" type="button" disabled={!output} onClick={download}>Download</button></div>{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}<p className="suite-muted">Hex input must contain complete byte pairs. Processing stays in this browser; Base64 is encoding, not encryption.</p></section></div></div></ToolShell>;
}
