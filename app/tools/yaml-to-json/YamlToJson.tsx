"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

function stripComment(line: string) {
  let quote = "", depth = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) { if (c === quote && line[i - 1] !== "\\") quote = ""; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") depth--;
    else if (c === "#" && depth === 0 && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i).trimEnd();
  }
  return line.trimEnd();
}
function pairOf(value: string): [string, string] | null {
  let quote = "", depth = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (quote) { if (c === quote && value[i - 1] !== "\\") quote = ""; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") depth--;
    else if (c === ":" && depth === 0 && (i + 1 === value.length || /\s/.test(value[i + 1]))) return [value.slice(0, i).trim(), value.slice(i + 1).trim()];
  }
  return null;
}
function splitFlow(value: string): string[] {
  const entries: string[] = [];
  const brackets: string[] = [];
  let quote = "", start = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (quote) {
      if (c === quote && value[i - 1] !== "\\") {
        if (quote === "'" && value[i + 1] === "'") { i++; continue; }
        quote = "";
      }
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === "[") brackets.push("]");
    else if (c === "{") brackets.push("}");
    else if (c === "]" || c === "}") {
      if (brackets.pop() !== c) throw new Error("An inline YAML collection has mismatched brackets.");
    } else if (c === "," && brackets.length === 0) { entries.push(value.slice(start, i).trim()); start = i + 1; }
  }
  if (quote || brackets.length) throw new Error("An inline YAML collection has an unclosed quote or bracket.");
  entries.push(value.slice(start).trim());
  return entries.filter(Boolean);
}
function scalar(raw: string): unknown {
  const value = raw.trim();
  if (!value) return null;
  if (/^[!&*|>]/.test(value)) throw new Error("YAML tags, anchors, aliases, and block scalars are not supported by this browser-safe parser.");
  if (/^[-+]?\.(?:nan|inf)$/i.test(value)) throw new Error("YAML special floating-point values (.nan and .inf) are not supported by this subset parser.");
  if (/^(null|Null|NULL|~)$/.test(value)) return null;
  if (/^(true|True|TRUE)$/.test(value)) return true;
  if (/^(false|False|FALSE)$/.test(value)) return false;
  if (/^[-+]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?$/.test(value)) return Number(value);
  if (value.startsWith('"') && value.endsWith('"')) { try { return JSON.parse(value); } catch { throw new Error(`Invalid quoted string: ${value}`); } }
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replace(/''/g, "'");
  if (value.startsWith("[") && value.endsWith("]")) { const inner = value.slice(1, -1).trim(); return inner ? splitFlow(inner).map(scalar) : []; }
  if (value.startsWith("{") && value.endsWith("}")) {
    const inner = value.slice(1, -1).trim(), result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    if (!inner) return result;
    for (const entry of splitFlow(inner)) { const pair = pairOf(entry); if (!pair) throw new Error(`Invalid inline mapping entry: ${entry}`); const key = String(scalar(pair[0])); if (Object.prototype.hasOwnProperty.call(result, key)) throw new Error(`Duplicate inline mapping key "${key}".`); result[key] = scalar(pair[1]); }
    return result;
  }
  return value;
}
function parseYaml(source: string): unknown {
  if (/\t/.test(source)) throw new Error("Tabs are not supported for YAML indentation. Use spaces.");
  const lines = source.replace(/^\uFEFF/, "").split(/\r?\n/).map((raw, i) => { const line = stripComment(raw); return { indent: line.length - line.trimStart().length, text: line.trim(), number: i + 1 }; }).filter((line) => line.text && line.text !== "---" && line.text !== "...");
  if (!lines.length) return null;
  let cursor = 0;
  const scalarAt = (value: string, line: number) => {
    try { return scalar(value); }
    catch (error) { throw new Error(`Line ${line}: ${error instanceof Error ? error.message : "Unsupported YAML scalar."}`); }
  };
  const node = (indent: number): unknown => {
    const current = lines[cursor];
    if (!current || current.indent !== indent) throw new Error(`Unexpected indentation near line ${current?.number ?? "end"}.`);
    if (current.text === "-" || current.text.startsWith("- ")) {
      const list: unknown[] = [];
      while (cursor < lines.length && lines[cursor].indent === indent && (lines[cursor].text === "-" || lines[cursor].text.startsWith("- "))) {
        const line = lines[cursor++], text = line.text.slice(1).trim();
        if (!text) { list.push(cursor < lines.length && lines[cursor].indent > indent ? node(lines[cursor].indent) : null); continue; }
        const first = pairOf(text);
        if (!first) { list.push(scalarAt(text, line.number)); continue; }
        const object: Record<string, unknown> = Object.create(null) as Record<string, unknown>, key = String(scalarAt(first[0], line.number));
        object[key] = first[1] ? scalarAt(first[1], line.number) : cursor < lines.length && lines[cursor].indent > indent + 1 ? node(lines[cursor].indent) : null;
        while (cursor < lines.length && lines[cursor].indent > indent && !lines[cursor].text.startsWith("- ")) {
          const nested = lines[cursor], pair = pairOf(nested.text);
          if (!pair) throw new Error(`Expected a mapping key on line ${nested.number}.`);
          cursor++; const nestedKey = String(scalarAt(pair[0], nested.number));
          if (Object.prototype.hasOwnProperty.call(object, nestedKey)) throw new Error(`Duplicate mapping key "${nestedKey}" on line ${nested.number}.`);
          object[nestedKey] = pair[1] ? scalarAt(pair[1], nested.number) : cursor < lines.length && lines[cursor].indent > nested.indent ? node(lines[cursor].indent) : null;
        }
        list.push(object);
      }
      return list;
    }
    const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    while (cursor < lines.length && lines[cursor].indent === indent && !lines[cursor].text.startsWith("- ")) {
      const line = lines[cursor++], pair = pairOf(line.text);
      if (!pair) throw new Error(`Expected a mapping key on line ${line.number}.`);
      const key = String(scalarAt(pair[0], line.number));
      if (Object.prototype.hasOwnProperty.call(result, key)) throw new Error(`Duplicate mapping key "${key}" on line ${line.number}.`);
      result[key] = pair[1] ? scalarAt(pair[1], line.number) : cursor < lines.length && lines[cursor].indent > indent ? node(lines[cursor].indent) : null;
    }
    return result;
  };
  const parsed = node(lines[0].indent);
  if (cursor < lines.length) throw new Error(`Could not parse line ${lines[cursor].number}; check indentation or unsupported YAML syntax.`);
  return parsed;
}
export default function YamlToJson() {
  const [input, setInput] = useState(""); const [output, setOutput] = useState(""); const [indent, setIndent] = useState(2); const [error, setError] = useState(""); const [status, setStatus] = useState("");
  const process = () => { setError(""); setStatus(""); try { setOutput(JSON.stringify(parseYaml(input), null, indent)); setStatus("Converted safely in your browser."); } catch (e) { setOutput(""); setError(e instanceof Error ? e.message : "Could not parse YAML."); } };
  const copy = async () => { try { await navigator.clipboard.writeText(output); setStatus("Copied to clipboard."); setError(""); } catch { setError("Clipboard access is unavailable in this browser."); } };
  const download = () => { const url = URL.createObjectURL(new Blob([output], { type: "application/json" })); const a = document.createElement("a"); a.href = url; a.download = "converted.json"; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); };
  return <ToolShell title="YAML to JSON" wide onReset={() => { setInput(""); setOutput(""); setIndent(2); setError(""); setStatus(""); }}><div className="suite-workspace"><div className="suite-workspace-intro"><div><span className="suite-eyebrow">YAML CONVERTER · PRIVATE BY DESIGN</span><p>Convert common indentation-based YAML maps, lists, and scalar values into readable JSON, with clear line diagnostics for unsupported constructs.</p></div><span className="suite-local-badge">Runs locally</span></div><div className="suite-grid"><section className="suite-card"><h3>YAML source</h3><label className="suite-field"><span>Paste YAML</span><textarea className="tool-input suite-code-input" rows={14} value={input} onChange={(e) => setInput(e.target.value)} placeholder={"name: Ada\nskills:\n  - TypeScript\n  - CSS"} /></label><label className="suite-field"><span>JSON indentation</span><select className="tool-input" value={indent} onChange={(e) => setIndent(Number(e.target.value))}><option value={2}>2 spaces</option><option value={4}>4 spaces</option></select></label><button className="btn" type="button" onClick={process}>Convert to JSON</button></section><section className="suite-card"><h3>JSON output</h3><textarea className="tool-input suite-code-input" rows={14} readOnly value={output} placeholder="Converted JSON appears here."/><div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!output} onClick={() => void copy()}>Copy result</button><button className="tool-secondary-button" type="button" disabled={!output} onClick={download}>Download JSON</button></div>{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}<p className="suite-muted">This hand-written subset supports common maps, lists, strings, numbers, booleans, nulls, and simple flow collections. It is not a full YAML parser: tags, anchors, aliases, block scalars, tabs, and YAML special floats are rejected with an error instead of being interpreted. Unsupported YAML features can still differ from the full specification; review results before use.</p></section></div></div></ToolShell>;
}
