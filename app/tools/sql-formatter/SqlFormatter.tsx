"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

function formatSql(source: string, uppercase: boolean, size: number, breakBoolean: boolean, commaStyle: "trailing" | "leading") {
  const tokens: string[] = []; let i = 0;
  while (i < source.length) {
    const c = source[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "-" && source[i + 1] === "-") { let end = source.indexOf("\n", i); if (end < 0) end = source.length; tokens.push(source.slice(i, end)); i = end; continue; }
    if (c === "/" && source[i + 1] === "*") { const end = source.indexOf("*/", i + 2); if (end < 0) throw new Error("An SQL block comment is not closed."); tokens.push(source.slice(i, end + 2)); i = end + 2; continue; }
    if (c === "'" || c === '"' || c === "`") { const quote = c; let end = i + 1; while (end < source.length) { if (source[end] === quote && source[end - 1] !== "\\") { if (source[end + 1] === quote) { end += 2; continue; } end++; break; } end++; } if (end > source.length || source[end - 1] !== quote) throw new Error("An SQL quoted value is not closed."); tokens.push(source.slice(i, end)); i = end; continue; }
    const word = /^[A-Za-z_][A-Za-z0-9_$]*/.exec(source.slice(i));
    if (word) { tokens.push(word[0]); i += word[0].length; continue; }
    const op = /^(?:<=|>=|<>|!=|::|->>|->|:=)/.exec(source.slice(i));
    if (op) { tokens.push(op[0]); i += op[0].length; } else { tokens.push(c); i++; }
  }
  const clauses = new Set(["SELECT", "FROM", "WHERE", "GROUP", "ORDER", "HAVING", "LIMIT", "OFFSET", "UNION", "INSERT", "UPDATE", "DELETE", "VALUES", "SET", "JOIN", "LEFT", "RIGHT", "INNER", "OUTER", "FULL", "CROSS", "ON", "RETURNING", "WITH"]);
  const keywords = new Set([...clauses, "AS", "AND", "OR", "NOT", "NULL", "IS", "IN", "EXISTS", "CASE", "WHEN", "THEN", "ELSE", "END", "DISTINCT", "ASC", "DESC", "LIKE", "BETWEEN", "INTO", "CREATE", "ALTER", "DROP", "TABLE", "BY"]);
  const lines: string[] = []; let current = "", depth = 0;
  const indent = () => " ".repeat(Math.max(0, depth) * size);
  const flush = () => { if (current.trim()) lines.push(current.trimEnd()); current = indent(); };
  const append = (value: string, space = true) => { if (!current) current = indent(); if (space && current.trim()) current += " "; current += value; };
  for (let j = 0; j < tokens.length; j++) {
    const raw = tokens[j], upper = raw.toUpperCase(), next = tokens[j + 1]?.toUpperCase();
    const clause = clauses.has(upper) && !["LEFT", "RIGHT", "INNER", "OUTER", "FULL", "CROSS"].includes(upper);
    if (clause && current.trim()) flush();
    if (raw === ")") { depth = Math.max(0, depth - 1); append(raw); continue; }
    if (raw === "(") { append(raw, !current.trimEnd().endsWith(".")); depth++; continue; }
    if (raw === ",") {
      if (commaStyle === "leading") { flush(); append(","); }
      else { append(","); flush(); }
      continue;
    }
    if (raw === ";") { append(";"); flush(); continue; }
    if (breakBoolean && (upper === "AND" || upper === "OR")) { flush(); append(uppercase ? upper : raw); continue; }
    let value = uppercase && keywords.has(upper) ? upper : raw;
    if (upper === "GROUP" || upper === "ORDER" || ["LEFT", "RIGHT", "INNER", "OUTER", "FULL", "CROSS"].includes(upper)) value += ` ${tokens[++j]?.toUpperCase() ?? ""}`;
    append(value, raw !== ".");
    if (["SELECT", "SET", "VALUES"].includes(upper) && next) flush();
  }
  flush();
  return lines.join("\n").trim();
}
export default function SqlFormatter() {
  const [input, setInput] = useState(""); const [output, setOutput] = useState(""); const [indent, setIndent] = useState(2); const [uppercase, setUppercase] = useState(true); const [breakBoolean, setBreakBoolean] = useState(true); const [commaStyle, setCommaStyle] = useState<"trailing" | "leading">("trailing"); const [error, setError] = useState(""); const [status, setStatus] = useState("");
  const process = () => { setError(""); setStatus(""); try { if (!input.trim()) throw new Error("Paste SQL to format."); setOutput(formatSql(input, uppercase, indent, breakBoolean, commaStyle)); setStatus("SQL reformatted locally. This is a layout pass, not query validation."); } catch (e) { setOutput(""); setError(e instanceof Error ? e.message : "Could not format SQL."); } };
  const copy = async () => { try { await navigator.clipboard.writeText(output); setStatus("Copied to clipboard."); setError(""); } catch { setError("Clipboard access is unavailable in this browser."); } };
  const download = () => { const url = URL.createObjectURL(new Blob([output], { type: "text/plain" })); const a = document.createElement("a"); a.href = url; a.download = "formatted.sql"; a.click(); URL.revokeObjectURL(url); };
  return <ToolShell title="SQL Formatter" wide onReset={() => { setInput(""); setOutput(""); setIndent(2); setUppercase(true); setBreakBoolean(true); setCommaStyle("trailing"); setError(""); setStatus(""); }}><div className="suite-workspace"><div className="suite-workspace-intro"><div><span className="suite-eyebrow">SQL FORMATTER · PRIVATE BY DESIGN</span><p>Reformat common SQL clauses, choose comma and boolean-clause layout, and preserve quoted text and comments.</p></div><span className="suite-local-badge">Runs locally</span></div><div className="suite-grid"><section className="suite-card"><h3>SQL source</h3><label className="suite-field"><span>Paste SQL</span><textarea className="tool-input suite-code-input" rows={14} value={input} onChange={(e) => setInput(e.target.value)} placeholder="SELECT id, name FROM users WHERE active = true;" /></label><label className="suite-field"><span>Indent size</span><select className="tool-input" value={indent} onChange={(e) => setIndent(Number(e.target.value))}>{[2, 4, 8].map((n) => <option key={n} value={n}>{n} spaces</option>)}</select></label><label className="suite-field"><span>Comma placement</span><select className="tool-input" value={commaStyle} onChange={(e) => setCommaStyle(e.target.value as "trailing" | "leading")}><option value="trailing">Trailing commas</option><option value="leading">Leading commas</option></select></label><label className="suite-check"><input type="checkbox" checked={uppercase} onChange={(e) => setUppercase(e.target.checked)} /> Uppercase SQL keywords</label><label className="suite-check"><input type="checkbox" checked={breakBoolean} onChange={(e) => setBreakBoolean(e.target.checked)} /> Put AND / OR conditions on new lines</label><button className="btn" type="button" onClick={process}>Format SQL</button></section><section className="suite-card"><h3>Formatted SQL</h3><textarea className="tool-input suite-code-input" rows={14} readOnly value={output} placeholder="Formatted SQL will appear here."/><div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!output} onClick={() => void copy()}>Copy result</button><button className="tool-secondary-button" type="button" disabled={!output} onClick={download}>Download SQL</button></div>{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}<p className="suite-muted">Formatting uses a lightweight SQL tokenizer; it does not execute queries, validate syntax, or understand every SQL dialect. Review complex vendor-specific statements.</p></section></div></div></ToolShell>;
}
