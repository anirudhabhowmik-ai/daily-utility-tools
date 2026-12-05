"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, sortJson(child)]));
  }
  return value;
}

function formatParseError(error: unknown, source: string) {
  const message = error instanceof Error ? error.message : "Invalid JSON.";
  const position = /position\s+(\d+)/i.exec(message);
  if (!position) return message;
  const offset = Number(position[1]);
  const before = source.slice(0, offset);
  const line = before.split("\n").length;
  const column = offset - before.lastIndexOf("\n");
  return `${message} (line ${line}, column ${column}).`;
}

function readJsonPath(value: unknown, path: string): unknown {
  if (!path.trim() || path.trim() === "$") return value;
  const tokens: Array<string | number> = [];
  let index = 0;
  const source = path.trim();
  if (source[index] === "$") index++;
  while (index < source.length) {
    if (source[index] === ".") {
      index++;
      const match = /^[A-Za-z_$][\w$-]*/.exec(source.slice(index));
      if (!match) throw new Error(`Expected a property name at character ${index + 1}.`);
      tokens.push(match[0]);
      index += match[0].length;
    } else if (source[index] === "[") {
      const close = source.indexOf("]", index + 1);
      if (close < 0) throw new Error("A JSON path bracket is not closed.");
      const part = source.slice(index + 1, close).trim();
      if (/^\d+$/.test(part)) tokens.push(Number(part));
      else if (/^(['"]).*\1$/.test(part)) tokens.push(part.slice(1, -1).replace(/\\(['"\\])/g, "$1"));
      else throw new Error(`Use a numeric index or quoted property inside brackets at character ${index + 1}.`);
      index = close + 1;
    } else throw new Error(`Unexpected character at position ${index + 1}; start with $, then use .property or [index].`);
  }
  return tokens.reduce<unknown>((current, token) => {
    if (current === null || typeof current !== "object" || !Object.prototype.hasOwnProperty.call(current, token)) return undefined;
    return (current as Record<string | number, unknown>)[token];
  }, value);
}

export default function JsonFormatter() {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [indent, setIndent] = useState(2);
  const [compact, setCompact] = useState(false);
  const [sortKeys, setSortKeys] = useState(false);
  const [queryPath, setQueryPath] = useState("");
  const [queryOutput, setQueryOutput] = useState("");
  const [pathError, setPathError] = useState("");
  const [inputError, setInputError] = useState("");
  const [status, setStatus] = useState("");
  const process = () => {
    setStatus(""); setInputError(""); setPathError(""); setQueryOutput("");
    try {
      const parsed: unknown = JSON.parse(input);
      setOutput(JSON.stringify(sortKeys ? sortJson(parsed) : parsed, null, compact ? 0 : indent));
      if (queryPath.trim()) {
        try {
          const result = readJsonPath(parsed, queryPath);
          if (result === undefined) setPathError(`No value found at ${queryPath}.`);
          else setQueryOutput(JSON.stringify(result, null, compact ? 0 : indent));
        } catch (e) { setPathError(e instanceof Error ? e.message : "Could not evaluate this JSON path."); }
      }
      setStatus("JSON parsed and formatted locally.");
    } catch (e) { setOutput(""); setQueryOutput(""); setInputError(formatParseError(e, input)); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(output); setStatus("Copied to clipboard."); setInputError(""); } catch { setInputError("Clipboard access is unavailable in this browser."); } };
  const download = () => { const url = URL.createObjectURL(new Blob([output], { type: "application/json" })); const link = document.createElement("a"); link.href = url; link.download = "formatted.json"; link.click(); URL.revokeObjectURL(url); };
  return <ToolShell title="JSON Formatter" wide onReset={() => { setInput(""); setOutput(""); setStatus(""); setIndent(2); setCompact(false); setSortKeys(false); setQueryPath(""); setQueryOutput(""); setPathError(""); setInputError(""); }}>
    <div className="suite-workspace"><div className="suite-workspace-intro"><div><span className="suite-eyebrow">JSON WORKBENCH · PRIVATE BY DESIGN</span><p>Validate JSON syntax, format nested data, minify output, or sort object keys.</p></div><span className="suite-local-badge">Runs locally</span></div>
      <div className="suite-grid"><section className="suite-card"><h3>JSON source</h3><label className="suite-field"><span>Paste or type JSON</span><textarea className="tool-input suite-code-input" rows={14} value={input} onChange={(e) => { setInput(e.target.value); setInputError(""); setPathError(""); setQueryOutput(""); }} placeholder={'{"name":"Ada","active":true}'} /></label><label className="suite-field"><span>Indent size</span><select className="tool-input" value={indent} onChange={(e) => setIndent(Number(e.target.value))}>{[2, 4, 8].map((n) => <option key={n} value={n}>{n} spaces</option>)}</select></label><label className="suite-check"><input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} /> Minify output</label><label className="suite-check"><input type="checkbox" checked={sortKeys} onChange={(e) => setSortKeys(e.target.checked)} /> Sort object keys alphabetically</label><button className="btn" type="button" onClick={process}>Format JSON</button></section>
      <section className="suite-card"><h3>Formatted output</h3><textarea className="tool-input suite-code-input" rows={12} readOnly value={output} placeholder="Formatted JSON will appear here."/><div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!output} onClick={() => void copy()}>Copy result</button><button className="tool-secondary-button" type="button" disabled={!output} onClick={download}>Download JSON</button></div>{inputError && <p className="suite-message is-error" role="alert">{inputError}</p>}{status && !inputError && <p className="suite-message" role="status">{status}</p>}<label className="suite-field"><span>Inspect a JSON path</span><input className="tool-input suite-code-input" value={queryPath} onChange={(e) => setQueryPath(e.target.value)} placeholder="$.user.name or $[0].id" /></label><p className="suite-muted">Supports a simple path subset: $, .property, [index], and quoted bracket properties.</p>{(queryOutput || pathError) && <><h3>Path result</h3><textarea className="tool-input suite-code-input" rows={5} readOnly value={queryOutput} placeholder={pathError}/>{pathError && <p className="suite-message is-error" role="alert">{pathError}</p>}</>}<p className="suite-muted">Your input stays in this browser and is not uploaded. JSON comments and non-standard syntax are not accepted.</p></section></div>
    </div></ToolShell>;
}
