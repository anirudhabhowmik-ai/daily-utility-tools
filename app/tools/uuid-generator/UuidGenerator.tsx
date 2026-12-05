"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

function makeUuid(version: "v4" | "v7") {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  if (version === "v7") { let time = Date.now(); for (let i = 5; i >= 0; i--) { bytes[i] = time % 256; time = Math.floor(time / 256); } bytes[6] = (bytes[6] & 15) | 112; }
  else bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export default function UuidGenerator() {
  const [version, setVersion] = useState<"v4" | "v7">("v4"); const [count, setCount] = useState("10"); const [uppercase, setUppercase] = useState(false); const [output, setOutput] = useState(""); const [status, setStatus] = useState(""); const [error, setError] = useState("");
  const generate = () => {
    setStatus(""); setError("");
    const batchSize = Number(count);
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000) { setOutput(""); setError("Enter a whole number from 1 to 1,000 UUIDs."); return; }
    try { const values = Array.from({ length: batchSize }, () => makeUuid(version)); setOutput(values.map((value) => uppercase ? value.toUpperCase() : value).join("\n")); setStatus(`Generated ${batchSize.toLocaleString()} UUID v${version === "v4" ? "4" : "7"} value${batchSize === 1 ? "" : "s"} with the browser cryptographic random-number generator.`); }
    catch { setOutput(""); setError("Secure random-number generation is unavailable in this browser context."); }
  };
  const copy = async () => { setError(""); try { await navigator.clipboard.writeText(output); setStatus("UUIDs copied to clipboard."); } catch { setError("Clipboard access is unavailable in this browser."); } };
  const download = () => { const url = URL.createObjectURL(new Blob([output], { type: "text/plain;charset=utf-8" })); const a = document.createElement("a"); a.href = url; a.download = "uuids.txt"; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); };
  return <ToolShell title="UUID Generator" wide onReset={() => { setVersion("v4"); setCount("10"); setUppercase(false); setOutput(""); setStatus(""); setError(""); }}><div className="suite-workspace"><div className="suite-workspace-intro"><div><span className="suite-eyebrow">UUID GENERATOR · PRIVATE BY DESIGN</span><p>Generate batches of UUID v4 or timestamp-based UUID v7 identifiers with browser cryptographic randomness.</p></div><span className="suite-local-badge">Runs locally</span></div><div className="suite-grid"><section className="suite-card"><h3>Generation settings</h3><label className="suite-field"><span>UUID version</span><select className="tool-input" value={version} onChange={(e) => setVersion(e.target.value as "v4" | "v7")}><option value="v4">Version 4 · random</option><option value="v7">Version 7 · timestamp-based</option></select></label><label className="suite-field"><span>Number to generate</span><input className="tool-input" type="number" min="1" max="1000" value={count} onChange={(e) => { setCount(e.target.value); setError(""); setStatus(""); }}/></label><input aria-label="UUID batch size" type="range" min="1" max="1000" value={Math.max(1, Math.min(1000, Number(count) || 1))} onChange={(e) => { setCount(e.target.value); setError(""); setStatus(""); }}/><label className="suite-check"><input type="checkbox" checked={uppercase} onChange={(e) => setUppercase(e.target.checked)} /> Use uppercase letters</label><p className="suite-muted">Batch size is limited to 1–1,000. UUID v7 embeds the current millisecond timestamp; values created within the same millisecond are not guaranteed to be strictly ordered relative to one another.</p><button className="btn" type="button" onClick={generate}>Generate UUIDs</button></section><section className="suite-card"><h3>Generated UUIDs</h3><textarea className="tool-input suite-code-input" rows={14} readOnly value={output} placeholder="Your generated identifiers will appear here."/><div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!output} onClick={() => void copy()}>Copy all</button><button className="tool-secondary-button" type="button" disabled={!output} onClick={download}>Download</button></div>{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}</section></div></div></ToolShell>;
}
