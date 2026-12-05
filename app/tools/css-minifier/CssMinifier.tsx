"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

function minifyCss(source: string, keepComments: boolean) {
  let result = "", i = 0, pendingSpace = false, quote = "";
  const mathFunctions: boolean[] = [];
  while (i < source.length) {
    const c = source[i];
    if (quote) { result += c; if (c === "\\" && i + 1 < source.length) result += source[++i]; else if (c === quote) quote = ""; i++; continue; }
    if (c === '"' || c === "'") { if (pendingSpace && /[\w#.)%]/.test(result.slice(-1))) result += " "; pendingSpace = false; quote = c; result += c; i++; continue; }
    if (c === "/" && source[i + 1] === "*") { const end = source.indexOf("*/", i + 2); if (end < 0) throw new Error("A CSS comment is not closed."); const comment = source.slice(i, end + 2); if (keepComments || comment.startsWith("/*!")) result += comment; i = end + 2; pendingSpace = true; continue; }
    if (/\s/.test(c)) { pendingSpace = true; i++; continue; }
    if (c === "(") {
      mathFunctions.push(mathFunctions[mathFunctions.length - 1] === true || /(?:calc|min|max|clamp)\s*$/i.test(result));
      if (pendingSpace && /[\w#.)%]/.test(result.slice(-1))) result += " ";
      pendingSpace = false; result += c; i++; continue;
    }
    if (c === ")") { mathFunctions.pop(); result = result.trimEnd(); result += c; pendingSpace = false; i++; continue; }
    if ((c === "+" || c === "-") && mathFunctions[mathFunctions.length - 1] && ((i > 0 && /\s/.test(source[i - 1])) || /\s/.test(source[i + 1] ?? ""))) {
      result = `${result.trimEnd()} ${c} `;
      pendingSpace = false; i++; continue;
    }
    if ("{}:;,>+~".includes(c)) { result = result.trimEnd(); result += c; pendingSpace = false; i++; continue; }
    if (pendingSpace && result && /[\w#.)%]/.test(result.slice(-1)) && /[\w#.(]/.test(c)) result += " ";
    pendingSpace = false; result += c; i++;
  }
  if (quote) throw new Error("A CSS string is not closed.");
  return result.trim();
}
export default function CssMinifier() {
  const [input, setInput] = useState(""); const [output, setOutput] = useState(""); const [keepComments, setKeepComments] = useState(false); const [error, setError] = useState(""); const [status, setStatus] = useState("");
  const process = () => { setError(""); setStatus(""); try { if (!input.trim()) throw new Error("Paste CSS to minify."); const result = minifyCss(input, keepComments); const saved = input.length ? Math.max(0, Math.round((1 - result.length / input.length) * 100)) : 0; setOutput(result); setStatus(`${input.length.toLocaleString()} → ${result.length.toLocaleString()} characters · ${saved}% smaller by character count.`); } catch (e) { setOutput(""); setError(e instanceof Error ? e.message : "Could not minify CSS."); } };
  const copy = async () => { try { await navigator.clipboard.writeText(output); setStatus("Copied to clipboard."); setError(""); } catch { setError("Clipboard access is unavailable in this browser."); } };
  const download = () => { const url = URL.createObjectURL(new Blob([output], { type: "text/css" })); const a = document.createElement("a"); a.href = url; a.download = "minified.css"; a.click(); URL.revokeObjectURL(url); };
  return <ToolShell title="CSS Minifier" wide onReset={() => { setInput(""); setOutput(""); setKeepComments(false); setError(""); setStatus(""); }}><div className="suite-workspace"><div className="suite-workspace-intro"><div><span className="suite-eyebrow">CSS MINIFIER · PRIVATE BY DESIGN</span><p>Remove unnecessary whitespace, optionally keep comments, and preserve required operator spacing in common CSS math functions.</p></div><span className="suite-local-badge">Runs locally</span></div><div className="suite-grid"><section className="suite-card"><h3>CSS source</h3><label className="suite-field"><span>Paste stylesheet</span><textarea className="tool-input suite-code-input" rows={12} value={input} onChange={(e) => setInput(e.target.value)} placeholder={"/* styles */\n.card {\n  color: #333;\n  padding: calc(100% - 1rem);\n}"} /></label><label className="suite-check"><input type="checkbox" checked={keepComments} onChange={(e) => setKeepComments(e.target.checked)} /> Keep ordinary comments (/*! comments are always kept)</label><button className="btn" type="button" onClick={process}>Minify CSS</button></section><section className="suite-card"><h3>Minified CSS</h3><textarea className="tool-input suite-code-input" rows={14} readOnly value={output} placeholder="Minified CSS appears here."/><div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!output} onClick={() => void copy()}>Copy result</button><button className="tool-secondary-button" type="button" disabled={!output} onClick={download}>Download CSS</button></div>{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}<p className="suite-muted">Character savings are approximate, not a transfer-size measurement. This lexical minifier is not a full CSS optimizer or syntax validator; review and test output before shipping.</p></section></div></div></ToolShell>;
}
