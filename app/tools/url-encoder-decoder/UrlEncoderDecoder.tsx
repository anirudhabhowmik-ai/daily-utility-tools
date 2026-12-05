"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

type UrlMode = "component" | "full" | "form";
export default function UrlEncoderDecoder() {
  const [input, setInput] = useState(""); const [output, setOutput] = useState(""); const [mode, setMode] = useState<UrlMode>("component"); const [action, setAction] = useState<"encode" | "decode">("encode"); const [error, setError] = useState(""); const [status, setStatus] = useState("");
  const process = () => {
    setError(""); setStatus("");
    try {
      if (!input.trim()) throw new Error("Enter text or URL data to process.");
      let result: string;
      if (mode === "component") result = action === "encode" ? encodeURIComponent(input) : decodeURIComponent(input);
      else if (mode === "full") result = action === "encode" ? encodeURI(input) : decodeURI(input);
      else if (action === "encode") { const params = new URLSearchParams(); for (const line of input.split(/\r?\n/).filter(Boolean)) { const at = line.indexOf("="); if (at < 0) throw new Error(`Use key=value on each form-data line. Invalid line: ${line}`); params.append(line.slice(0, at).trim(), line.slice(at + 1)); } result = params.toString(); }
      else {
        if (/%(?![0-9a-fA-F]{2})/.test(input)) throw new Error("Form data contains a percent sign that is not followed by two hexadecimal digits.");
        const params = new URLSearchParams(input); result = Array.from(params.entries()).map(([key, value]) => `${key}=${value}`).join("\n");
      }
      setOutput(result); setStatus(`${action === "encode" ? "Encoded" : "Decoded"} ${input.length.toLocaleString()} input characters locally.`);
    } catch (e) { setOutput(""); setError(e instanceof Error ? e.message : "Could not process URL data."); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(output); setStatus("Copied to clipboard."); setError(""); } catch { setError("Clipboard access is unavailable in this browser."); } };
  const download = () => { const url = URL.createObjectURL(new Blob([output], { type: "text/plain;charset=utf-8" })); const a = document.createElement("a"); a.href = url; a.download = "url-result.txt"; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); };
  return <ToolShell title="URL Encoder/Decoder" wide onReset={() => { setInput(""); setOutput(""); setMode("component"); setAction("encode"); setError(""); setStatus(""); }}><div className="suite-workspace"><div className="suite-workspace-intro"><div><span className="suite-eyebrow">URL ENCODER / DECODER · PRIVATE BY DESIGN</span><p>Encode or decode URI components, complete URIs, and application/x-www-form-urlencoded data.</p></div><span className="suite-local-badge">Runs locally</span></div><div className="suite-grid"><section className="suite-card"><h3>URL input</h3><label className="suite-field"><span>Text, URL, or form values</span><textarea className="tool-input suite-code-input" rows={12} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Enter text or URL data…" /></label><div className="suite-segment"><button type="button" aria-pressed={action === "encode"} className={action === "encode" ? "is-active" : ""} onClick={() => setAction("encode")}>Encode</button><button type="button" aria-pressed={action === "decode"} className={action === "decode" ? "is-active" : ""} onClick={() => setAction("decode")}>Decode</button></div><div className="suite-segment"><button type="button" aria-pressed={mode === "component"} className={mode === "component" ? "is-active" : ""} onClick={() => setMode("component")}>URI component</button><button type="button" aria-pressed={mode === "full"} className={mode === "full" ? "is-active" : ""} onClick={() => setMode("full")}>Full URI</button><button type="button" aria-pressed={mode === "form"} className={mode === "form" ? "is-active" : ""} onClick={() => setMode("form")}>Form data</button></div><p className="suite-muted">{mode === "component" ? "Use for an individual value; a literal + stays a plus when decoded." : mode === "full" ? "Preserves URI delimiters. decodeURI also leaves reserved escapes such as %2F encoded." : "Encode one key=value pair per line, or decode a query string. Repeated keys remain repeated lines; + decodes to a space."}</p><button className="btn" type="button" onClick={process}>{action === "encode" ? "Encode" : "Decode"}</button></section><section className="suite-card"><h3>Processed result</h3><textarea className="tool-input suite-code-input" rows={14} readOnly value={output} placeholder="The result will appear here."/><div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!output} onClick={() => void copy()}>Copy result</button><button className="tool-secondary-button" type="button" disabled={!output} onClick={download}>Download</button></div>{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}<p className="suite-muted">All processing is local. Component and full-URI modes follow the browser URI functions; form mode uses URLSearchParams and rejects malformed percent escapes.</p></section></div></div></ToolShell>;
}
