"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

function parseCsv(source: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < source.length; index++) {
    const character = source[index];
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        field += '"';
        index++;
      } else if (character === '"') {
        quoted = false;
      } else {
        field += character;
      }
    } else if (character === '"' && field.length === 0) {
      quoted = true;
    } else if (character === '"') {
      throw new Error(`Unexpected quote near character ${index + 1}.`);
    } else if (character === delimiter) {
      row.push(field);
      field = "";
    } else if (character === "\n" || character === "\r") {
      row.push(field);
      if (row.some((cell) => cell.trim() !== "")) rows.push(row);
      row = [];
      field = "";
      if (character === "\r" && source[index + 1] === "\n") index++;
    } else {
      field += character;
    }
  }
  if (quoted) throw new Error("A quoted CSV field was not closed.");
  row.push(field);
  if (row.some((cell) => cell.trim() !== "")) rows.push(row);
  if (!rows.length) throw new Error("The CSV contains no rows.");
  if (rows.length > 50001) throw new Error("This converter supports up to 50,000 data rows.");
  return rows;
}

function uniqueHeaders(headers: string[]): string[] {
  const seen = new Map<string, number>();
  return headers.map((header, index) => {
    const base = header.trim() || `Column ${index + 1}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

function inferValue(value: string): string | number | boolean | null {
  const trimmed = value.trim();
  if (trimmed === "") return null;
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(trimmed)) {
    const number = Number(trimmed);
    if (Number.isFinite(number)) return number;
  }
  return value;
}

export default function CsvToJsonConverter() {
  const [csv, setCsv] = useState("");
  const [hasHeaders, setHasHeaders] = useState(true);
  const [inferTypes, setInferTypes] = useState(false);
  const [delimiter, setDelimiter] = useState(",");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  function convert() {
    setError("");
    setStatus("");
    try {
      if (!csv.trim()) throw new Error("Paste CSV data to convert.");
      if (new Blob([csv]).size > 5 * 1024 * 1024) throw new Error("CSV input is limited to 5 MB.");
      const rows = parseCsv(csv.replace(/^\uFEFF/, ""), delimiter);
      const headers = hasHeaders ? [...rows[0]] : rows[0].map((_, index) => `Column ${index + 1}`);
      const data = hasHeaders ? rows.slice(1) : rows;
      const widestRow = Math.max(headers.length, ...data.map((item) => item.length));
      while (headers.length < widestRow) headers.push(`Column ${headers.length + 1}`);
      const safeHeaders = uniqueHeaders(headers);
      const result = data.map((item) => Object.fromEntries(safeHeaders.map((header, index) => {
        const value = item[index] ?? "";
        return [header, inferTypes ? inferValue(value) : value];
      })));
      setOutput(JSON.stringify(result, null, 2));
      setStatus(`Converted ${result.length.toLocaleString()} data row${result.length === 1 ? "" : "s"} and ${safeHeaders.length.toLocaleString()} column${safeHeaders.length === 1 ? "" : "s"}.`);
    } catch (caught) {
      setOutput("");
      setError(caught instanceof Error ? caught.message : "The CSV could not be converted.");
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(output);
      setStatus("Copied JSON to the clipboard.");
      setError("");
    } catch {
      setError("Clipboard access is unavailable in this browser.");
    }
  }

  return (
    <ToolShell title="CSV to JSON Converter" wide onReset={() => { setCsv(""); setOutput(""); setError(""); setStatus(""); setHasHeaders(true); setInferTypes(false); setDelimiter(","); }}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro"><div><span className="suite-eyebrow">CSV CONVERTER · PRIVATE BY DESIGN</span><p>Convert comma-separated rows into JSON objects with quoted-field support and optional type inference.</p></div><span className="suite-local-badge">Runs locally</span></div>
        <div className="suite-grid">
          <section className="suite-card"><h3>CSV input</h3><label className="suite-field"><span>Paste CSV data · maximum 5 MB</span><textarea className="tool-input suite-code-input" rows={13} value={csv} onChange={(event) => { setCsv(event.target.value); setError(""); setStatus(""); }} placeholder={'name,city,note\nAda,London,"Works with commas, too"'} /></label><label className="suite-field"><span>Column delimiter</span><select className="tool-input" value={delimiter} onChange={(event) => setDelimiter(event.target.value)}><option value=",">Comma (,)</option><option value=";">Semicolon (;)</option><option value={"\t"}>Tab (TSV)</option></select></label><label className="suite-check"><input type="checkbox" checked={hasHeaders} onChange={(event) => setHasHeaders(event.target.checked)} /> First row contains column names</label><label className="suite-check"><input type="checkbox" checked={inferTypes} onChange={(event) => setInferTypes(event.target.checked)} /> Infer numbers, booleans, and empty values</label><p className="suite-muted">Quoted fields, escaped quotes, and newlines inside quoted fields are supported for the selected delimiter.</p><button type="button" className="btn" onClick={convert}>Convert to JSON</button></section>
          <section className="suite-card"><h3>JSON output</h3><textarea className="tool-input suite-code-input" rows={13} readOnly value={output} placeholder="A JSON array of row objects will appear here."/><div className="suite-actions"><button type="button" className="tool-secondary-button" disabled={!output} onClick={() => void copy()}>Copy JSON</button><button type="button" className="tool-secondary-button" disabled={!output} onClick={() => { const url = URL.createObjectURL(new Blob([output], { type: "application/json;charset=utf-8" })); const anchor = document.createElement("a"); anchor.href = url; anchor.download = "converted.json"; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }}>Download JSON</button></div>{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}</section>
        </div>
      </div>
    </ToolShell>
  );
}
