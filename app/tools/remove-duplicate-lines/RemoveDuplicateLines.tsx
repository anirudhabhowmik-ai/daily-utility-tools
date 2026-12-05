"use client";

import { useMemo, useState } from "react";
import ToolShell from "../ToolShell";

export default function RemoveDuplicateLines() {
  const [input, setInput] = useState("");
  const [whitespaceMode, setWhitespaceMode] = useState<"preserve" | "trim" | "collapse">("trim");
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [keepBlankLines, setKeepBlankLines] = useState(false);
  const [unicodeForm, setUnicodeForm] = useState<"none" | "NFC" | "NFKC">("NFC");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const inputLines = input ? input.split(/\r\n?|\n/) : [];
  const uniqueLines = useMemo(() => {
    const seen = new Set<string>();
    return inputLines.filter((line) => {
      let candidate = line;
      if (whitespaceMode === "trim") candidate = candidate.trim();
      if (whitespaceMode === "collapse") candidate = candidate.trim().replace(/\s+/gu, " ");
      if (unicodeForm !== "none") candidate = candidate.normalize(unicodeForm);
      if (!candidate && !keepBlankLines) return false;
      const key = ignoreCase ? candidate.toLocaleLowerCase() : candidate;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [ignoreCase, input, keepBlankLines, unicodeForm, whitespaceMode]);
  const output = uniqueLines.join("\n");
  const uniqueCount = uniqueLines.length;
  const removedCount = Math.max(0, inputLines.length - uniqueCount);

  async function copy() {
    setError("");
    setMessage("");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser.");
      await navigator.clipboard.writeText(output);
      setMessage("Copied cleaned lines to clipboard.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not copy to clipboard.");
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([output], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "unique-lines.txt";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function reset() {
    setInput("");
    setWhitespaceMode("trim");
    setIgnoreCase(false);
    setKeepBlankLines(false);
    setUnicodeForm("NFC");
    setMessage("");
    setError("");
  }

  return (
    <ToolShell title="Remove Duplicate Lines" onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div><span className="suite-eyebrow">TEXT STUDIO · LIST CLEANUP</span><p>Choose exact, trimmed, or whitespace-normalized matching while preserving each first occurrence.</p></div>
          <span className="suite-local-badge">No account · No upload</span>
        </div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>Clean your list</h3>
            <label className="suite-field"><span>Lines to clean</span><textarea className="tool-input suite-code-input" rows={10} value={input} onChange={(event) => { setInput(event.target.value); setMessage(""); setError(""); }} placeholder="Paste one item per line…" /></label>
            <label className="suite-field"><span>Whitespace matching</span><select className="tool-input" value={whitespaceMode} onChange={(event) => setWhitespaceMode(event.target.value as "preserve" | "trim" | "collapse")}><option value="preserve">Exact whitespace</option><option value="trim">Ignore leading and trailing spaces</option><option value="collapse">Trim and collapse repeated whitespace</option></select></label>
            <label className="suite-check"><input type="checkbox" checked={ignoreCase} onChange={(event) => setIgnoreCase(event.target.checked)} /> Ignore letter case</label>
            <label className="suite-field"><span>Unicode normalization</span><select className="tool-input" value={unicodeForm} onChange={(event) => setUnicodeForm(event.target.value as "none" | "NFC" | "NFKC")}><option value="none">Do not normalize</option><option value="NFC">Canonical (NFC)</option><option value="NFKC">Compatibility (NFKC)</option></select></label>
            <label className="suite-check"><input type="checkbox" checked={keepBlankLines} onChange={(event) => setKeepBlankLines(event.target.checked)} /> Keep one blank line</label>
            <p className="suite-muted">Normalization changes comparisons only. The first matching line keeps its original spelling and spacing.</p>
          </section>
          <section className="suite-card">
            <div className="suite-output-heading"><div><h3>Unique lines</h3><span className="suite-muted">{inputLines.length} input · {uniqueCount} kept · {removedCount} removed</span></div></div>
            <textarea className="tool-input suite-code-input" rows={10} readOnly value={output} placeholder="Cleaned text will appear here." aria-label="Deduplicated lines" />
            <div className="suite-actions">
              <button type="button" className="tool-secondary-button" disabled={!output} onClick={() => void copy()}>Copy result</button>
              <button type="button" className="tool-secondary-button" disabled={!output} onClick={download}>Download</button>
            </div>
            <p className="suite-muted">Results update as you type. Blank lines are excluded unless you choose to retain a single blank entry.</p>
            {(message || error) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}
          </section>
        </div>
      </div>
    </ToolShell>
  );
}
