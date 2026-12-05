"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

function decodeEntities(value: string): string {
  const textarea = document.createElement("textarea");
  textarea.innerHTML = value;
  return textarea.value;
}

function encodeEntities(value: string, encodeUnicode: boolean): string {
  const replacements: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return Array.from(value, (character) => {
    if (replacements[character]) return replacements[character];
    const codePoint = character.codePointAt(0) ?? 0;
    return encodeUnicode && codePoint > 127 ? `&#${codePoint};` : character;
  }).join("");
}

export default function HtmlEntityDecoder() {
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<"decode" | "encode">("decode");
  const [encodeUnicode, setEncodeUnicode] = useState(false);
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  function convert() {
    setError("");
    setStatus("");
    if (!input) {
      setOutput("");
      setError("Enter text to convert.");
      return;
    }
    try {
      const result = mode === "decode" ? decodeEntities(input) : encodeEntities(input, encodeUnicode);
      setOutput(result);
      setStatus(mode === "decode" ? "HTML entities decoded." : "HTML-sensitive characters encoded.");
    } catch {
      setOutput("");
      setError("The text could not be converted in this browser.");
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

  return (
    <ToolShell title="HTML Entity Decoder" wide onReset={() => { setInput(""); setOutput(""); setError(""); setStatus(""); setMode("decode"); setEncodeUnicode(false); }}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro"><div><span className="suite-eyebrow">HTML ENTITIES · PRIVATE BY DESIGN</span><p>Decode named and numeric HTML entities, or encode HTML-sensitive characters before displaying text in markup.</p></div><span className="suite-local-badge">Runs locally</span></div>
        <div className="suite-grid">
          <section className="suite-card"><h3>Source text</h3><label className="suite-field"><span>Conversion direction</span><select className="tool-input" value={mode} onChange={(event) => { setMode(event.target.value as "decode" | "encode"); setOutput(""); setError(""); setStatus(""); }}><option value="decode">Decode entities to text</option><option value="encode">Encode text for HTML</option></select></label><label className="suite-field"><span>{mode === "decode" ? "Encoded HTML text" : "Plain text"}</span><textarea className="tool-input suite-code-input" rows={11} value={input} onChange={(event) => { setInput(event.target.value); setError(""); setStatus(""); }} placeholder={mode === "decode" ? "&amp;copy; &lt;hello&gt; &#x1F44B;" : 'Text with <tags>, "quotes" & symbols'} /></label>{mode === "encode" && <label className="suite-check"><input type="checkbox" checked={encodeUnicode} onChange={(event) => setEncodeUnicode(event.target.checked)} /> Convert non-ASCII characters to decimal numeric entities</label>}<button type="button" className="btn" onClick={convert}>{mode === "decode" ? "Decode entities" : "Encode HTML characters"}</button></section>
          <section className="suite-card"><h3>Result</h3><textarea className="tool-input suite-code-input" rows={11} readOnly value={output} placeholder="Converted text will appear here."/><div className="suite-actions"><button type="button" className="tool-secondary-button" disabled={!output} onClick={() => void copy()}>Copy result</button></div>{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}<p className="suite-muted">Decoded text is shown as plain text and is never executed as HTML.</p></section>
        </div>
      </div>
    </ToolShell>
  );
}
