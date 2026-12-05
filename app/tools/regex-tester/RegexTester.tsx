"use client";

import { useMemo, useState } from "react";
import ToolShell from "../ToolShell";

export default function RegexTester() {
  const [input, setInput] = useState("");
  const [pattern, setPattern] = useState("");
  const [flags, setFlags] = useState("g");
  const [replacement, setReplacement] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const result = useMemo(() => {
    if (!pattern) return { matches: [] as Array<{ index: number; text: string; groups: Array<string | undefined> }>, replaced: "", error: "", truncated: false };
    try {
      if (/[^dgimsuvy]/.test(flags) || new Set(flags).size !== flags.length) throw new Error("Use unique valid JavaScript regex flags only.");
      const expression = new RegExp(pattern, flags);
      const matches: Array<{ index: number; text: string; groups: Array<string | undefined> }> = [];
      let truncated = false;
      if (expression.global || expression.sticky) {
        let match: RegExpExecArray | null;
        while (matches.length < 500 && (match = expression.exec(input))) { matches.push({ index: match.index, text: match[0], groups: match.slice(1) }); if (!match[0]) expression.lastIndex++; }
        if (matches.length === 500 && expression.exec(input)) truncated = true;
      } else { const match = expression.exec(input); if (match) matches.push({ index: match.index, text: match[0], groups: match.slice(1) }); }
      return { matches, replaced: input.replace(expression, replacement), error: "", truncated };
    } catch (e) { return { matches: [], replaced: "", error: e instanceof Error ? e.message : "Invalid regular expression.", truncated: false }; }
  }, [input, pattern, flags, replacement]);
  const copy = async () => { try { await navigator.clipboard.writeText(result.replaced); setStatus("Replacement copied."); setError(""); } catch { setError("Clipboard access is unavailable in this browser."); } };
  const download = () => { const text = result.matches.map((match, index) => `${index + 1}. [${match.index}] ${JSON.stringify(match.text)}${match.groups.length ? `\n   Groups: ${match.groups.map((group) => JSON.stringify(group ?? null)).join(", ")}` : ""}`).join("\n") || "No matches found."; const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" })); const link = document.createElement("a"); link.href = url; link.download = "regex-matches.txt"; link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); };
  return <ToolShell title="Regex Tester" wide onReset={() => { setInput(""); setPattern(""); setFlags("g"); setReplacement(""); setError(""); setStatus(""); }}>
    <div className="suite-workspace"><div className="suite-workspace-intro"><div><span className="suite-eyebrow">REGEX WORKBENCH · PRIVATE BY DESIGN</span><p>Test JavaScript regular expressions against sample text, inspect capture groups, and preview replacements.</p></div><span className="suite-local-badge">Runs locally</span></div>
      <div className="suite-grid"><section className="suite-card"><h3>Test input</h3><label className="suite-field"><span>Text to search</span><textarea className="tool-input suite-code-input" rows={10} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Paste text to test against your expression…" /></label><label className="suite-field"><span>Regular expression</span><input className="tool-input suite-code-input" value={pattern} onChange={(e) => setPattern(e.target.value)} placeholder="e.g. (\\w+)@(\\w+\\.\\w+)" /></label><div className="suite-inline-flags">{["g", "i", "m", "s", "u", "d", "y"].map((flag) => <label key={flag}><input type="checkbox" checked={flags.includes(flag)} onChange={(e) => setFlags((current) => e.target.checked ? [...new Set(current + flag)].join("") : current.replace(flag, ""))} /> {flag}</label>)}</div><p className="suite-muted">Flags are JavaScript RegExp flags. The browser may reject unsupported flags or incompatible combinations (for example u and v).</p><label className="suite-field"><span>Replacement preview</span><input className="tool-input" value={replacement} onChange={(e) => setReplacement(e.target.value)} placeholder="Optional replacement text" /></label><p className="suite-muted">Patterns run locally using this browser's JavaScript RegExp engine.</p></section>
      <section className="suite-card"><h3>Matches and replacement</h3>{result.error ? <p className="suite-message is-error" role="alert">{result.error}</p> : <><strong>{result.matches.length} match{result.matches.length === 1 ? "" : "es"}{result.truncated ? " shown (500-match display limit reached)" : ""}</strong><label className="suite-field"><span>Replacement preview</span><textarea className="tool-input suite-code-input" rows={4} readOnly value={result.replaced}/></label>{result.matches.length > 0 ? <ul>{result.matches.map((match, i) => <li key={`${match.index}-${i}`}><code>{match.index}: {JSON.stringify(match.text)}</code>{match.groups.length > 0 && <small> Groups: {match.groups.map((group) => JSON.stringify(group ?? null)).join(", ")}</small>}</li>)}</ul> : <p className="suite-muted">{pattern ? "No matches for this expression." : "Enter a pattern to see its matches."}</p>}<div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!pattern || !!result.error} onClick={() => void copy()}>Copy replacement</button><button className="tool-secondary-button" type="button" disabled={!pattern || !!result.error} onClick={download}>Download matches</button></div></>}{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}</section></div>
    </div></ToolShell>;
}
