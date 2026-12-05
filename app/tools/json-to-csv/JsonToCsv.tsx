"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

function flatten(value: unknown, prefix = "", out: Record<string, string> = {}): Record<string, string> {
  if (value && typeof value === "object" && !Array.isArray(value)) for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const segment = key.replace(/~/g, "~0").replace(/\./g, "~1") || "~2";
    flatten(child, prefix ? `${prefix}.${segment}` : segment, out);
  }
  else out[prefix || "value"] = value === null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  return out;
}
function convert(source: string, delimiter: string, header: boolean, quoteAll: boolean, guardFormulas: boolean) {
  const parsed: unknown = JSON.parse(source), records = Array.isArray(parsed) ? parsed : [parsed];
  if (!records.length) throw new Error("The JSON array is empty.");
  const rows = records.map((record) => flatten(record)), columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  if (!columns.length) throw new Error("The JSON data does not contain exportable fields.");
  const encode = (raw: string) => {
    const value = guardFormulas && /^\s*[=+\-@]/.test(raw) ? `'${raw}` : raw;
    return quoteAll || value.includes(delimiter) || /["\r\n]/.test(value) || value !== value.trim()
      ? `"${value.replace(/"/g, '""')}"`
      : value;
  };
  const result = rows.map((row) => columns.map((column) => encode(row[column] ?? "")).join(delimiter));
  if (header) result.unshift(columns.map(encode).join(delimiter));
  return { csv: result.join("\r\n"), rows: rows.length, columns: columns.length };
}
export default function JsonToCsv() {
  const [input, setInput] = useState(""); const [output, setOutput] = useState(""); const [delimiter, setDelimiter] = useState(","); const [header, setHeader] = useState(true); const [quoteAll, setQuoteAll] = useState(true); const [guardFormulas, setGuardFormulas] = useState(false); const [error, setError] = useState(""); const [status, setStatus] = useState("");
  const process = () => { setError(""); setStatus(""); try { const result = convert(input, delimiter, header, quoteAll, guardFormulas); setOutput(result.csv); setStatus(`${result.rows.toLocaleString()} data row${result.rows === 1 ? "" : "s"} · ${result.columns.toLocaleString()} column${result.columns === 1 ? "" : "s"} created locally.`); } catch (e) { setOutput(""); setError(e instanceof Error ? e.message : "Could not convert JSON to CSV."); } };
  const copy = async () => { try { await navigator.clipboard.writeText(output); setStatus("Copied to clipboard."); setError(""); } catch { setError("Clipboard access is unavailable in this browser."); } };
  const download = () => { const url = URL.createObjectURL(new Blob([output], { type: "text/csv;charset=utf-8" })); const a = document.createElement("a"); a.href = url; a.download = "converted.csv"; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); };
  return <ToolShell title="JSON to CSV" wide onReset={() => { setInput(""); setOutput(""); setDelimiter(","); setHeader(true); setQuoteAll(true); setGuardFormulas(false); setError(""); setStatus(""); }}><div className="suite-workspace"><div className="suite-workspace-intro"><div><span className="suite-eyebrow">JSON TO CSV · PRIVATE BY DESIGN</span><p>Flatten JSON objects and arrays into spreadsheet-friendly CSV with configurable delimiters, quoting, headers, and an optional formula guard.</p></div><span className="suite-local-badge">Runs locally</span></div><div className="suite-grid"><section className="suite-card"><h3>JSON data</h3><label className="suite-field"><span>JSON object or array of records</span><textarea className="tool-input suite-code-input" rows={14} value={input} onChange={(e) => setInput(e.target.value)} placeholder={'[{"name":"Ada","active":true}]'} /></label><label className="suite-field"><span>CSV delimiter</span><select className="tool-input" value={delimiter} onChange={(e) => setDelimiter(e.target.value)}><option value=",">Comma</option><option value=";">Semicolon</option><option value={"\t"}>Tab</option><option value="|">Pipe</option></select></label><label className="suite-check"><input type="checkbox" checked={header} onChange={(e) => setHeader(e.target.checked)} /> Include column headers</label><label className="suite-check"><input type="checkbox" checked={quoteAll} onChange={(e) => setQuoteAll(e.target.checked)} /> Quote every CSV field</label><label className="suite-check"><input type="checkbox" checked={guardFormulas} onChange={(e) => setGuardFormulas(e.target.checked)} /> Prefix formula-like cells with an apostrophe</label><p className="suite-muted">The formula guard changes values beginning with =, +, - or @ to reduce spreadsheet formula execution risk. Review before importing.</p><button className="btn" type="button" onClick={process}>Convert to CSV</button></section><section className="suite-card"><h3>CSV output</h3><textarea className="tool-input suite-code-input" rows={14} readOnly value={output} placeholder="Spreadsheet-ready CSV will appear here."/><div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!output} onClick={() => void copy()}>Copy result</button><button className="tool-secondary-button" type="button" disabled={!output} onClick={download}>Download CSV</button></div>{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}<p className="suite-muted">Nested object keys use dot notation; periods and tildes in literal keys are escaped to avoid collisions. Empty keys use ~2. Arrays in cells are serialized as JSON. CSV quoting and delimiter choices affect spreadsheet import. Input is not uploaded.</p></section></div></div></ToolShell>;
}
