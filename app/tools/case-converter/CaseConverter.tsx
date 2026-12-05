"use client";

import { useMemo, useState } from "react";
import ToolShell from "../ToolShell";

type CaseVariant = { label: string; value: string; hint: string };

function firstCodePointUpper(value: string, locale: string) {
  const [first, ...rest] = Array.from(value);
  const capitalized = first ? (locale ? first.toLocaleUpperCase(locale) : first.toLocaleUpperCase()) : "";
  return capitalized + rest.join("");
}

function convertCases(input: string, locale: string): CaseVariant[] {
  if (!input) return [];
  const upper = (value: string) => locale ? value.toLocaleUpperCase(locale) : value.toLocaleUpperCase();
  const lower = (value: string) => locale ? value.toLocaleLowerCase(locale) : value.toLocaleLowerCase();
  const words = input.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const lowerWords = words.map(lower);
  const title = lower(input).replace(/(^|[\s([{])([\p{L}\p{N}])/gu, (_match, lead: string, letter: string) => lead + upper(letter));
  const sentence = lower(input).replace(/(^\s*[\p{L}\p{N}]|[.!?]+["'’”)]*\s+[\p{L}\p{N}])/gu, (match) => {
    const letter = Array.from(match).pop() ?? "";
    return match.slice(0, match.length - letter.length) + upper(letter);
  });
  let letterIndex = 0;
  const alternating = Array.from(input).map((character) => {
    const uppercase = upper(character);
    const lowercase = lower(character);
    if (uppercase === lowercase) return character;
    return letterIndex++ % 2 === 0 ? uppercase : lowercase;
  }).join("");
  const variants: CaseVariant[] = [
    { label: "UPPERCASE", value: upper(input), hint: "Preserves original spacing and punctuation" },
    { label: "lowercase", value: lower(input), hint: "Preserves original spacing and punctuation" },
    { label: "Title Case", value: title, hint: "Capitalizes words after spaces and opening punctuation" },
    { label: "Sentence case", value: sentence, hint: "Capitalizes sentence starts" },
    { label: "camelCase", value: lowerWords.map((word, index) => index ? firstCodePointUpper(word, locale) : word).join(""), hint: "Joins detected words without separators" },
    { label: "PascalCase", value: lowerWords.map((word) => firstCodePointUpper(word, locale)).join(""), hint: "Starts each detected word with a capital" },
    { label: "snake_case", value: lowerWords.join("_"), hint: "Joins detected words with underscores" },
    { label: "kebab-case", value: lowerWords.join("-"), hint: "Joins detected words with hyphens" },
    { label: "Alternating Case", value: alternating, hint: "Alternates cased Unicode letters; punctuation and symbols do not affect the sequence" },
  ];
  return variants;
}

export default function CaseConverter() {
  const [input, setInput] = useState("");
  const [locale, setLocale] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const variants = useMemo(() => convertCases(input, locale), [input, locale]);
  const output = variants.map(({ label, value }) => `${label}\n${value}`).join("\n\n");
  const characters = Array.from(input).length;

  async function copy(value: string, label: string) {
    setError("");
    setMessage("");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser.");
      await navigator.clipboard.writeText(value);
      setMessage(`Copied ${label}.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not copy to clipboard.");
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([output], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "converted-cases.txt";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function reset() {
    setInput("");
    setLocale("");
    setMessage("");
    setError("");
  }

  return (
    <ToolShell title="Case Converter" onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div><span className="suite-eyebrow">TEXT STUDIO · LETTER CASE</span><p>Compare readable capitalization and code-ready naming styles, with Unicode and locale-aware casing.</p></div>
          <span className="suite-local-badge">No account · No upload</span>
        </div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>Your text</h3>
            <label className="suite-field"><span>Text to convert</span><textarea className="tool-input suite-code-input" rows={12} value={input} onChange={(event) => { setInput(event.target.value); setMessage(""); setError(""); }} placeholder="Type or paste text here…" /></label>
            <label className="suite-field"><span>Casing locale</span><select className="tool-input" value={locale} onChange={(event) => setLocale(event.target.value)}><option value="">Browser default</option><option value="en">English</option><option value="tr">Turkish</option><option value="az">Azerbaijani</option><option value="lt">Lithuanian</option></select></label>
            <p className="suite-muted">Unicode letters and numbers are detected as words. Naming styles remove punctuation; display-case styles preserve it. Uppercase mappings may expand a character (for example, ß to SS).</p>
          </section>
          <section className="suite-card">
            <div className="suite-output-heading"><div><h3>Case variations</h3><span className="suite-muted">{characters} Unicode code points · {variants.length} styles</span></div></div>
            {variants.length ? <div role="region" aria-label="Case variations" tabIndex={0} style={{ display: "grid", gap: 10, maxHeight: 470, overflowY: "auto", paddingRight: 4 }}>
              {variants.map((variant) => <article key={variant.label} style={{ border: "1px solid #e6eaf0", borderRadius: 10, padding: 12, background: "#fff" }}>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <strong>{variant.label}</strong><button type="button" className="tool-secondary-button" aria-label={`Copy ${variant.label}`} onClick={() => void copy(variant.value, variant.label)}>Copy</button>
                </div>
                <p style={{ margin: "8px 0 2px", overflowWrap: "anywhere", color: "var(--text-main)" }}>{variant.value}</p>
                <span className="suite-muted">{variant.hint}</span>
              </article>)}
            </div> : <p className="suite-muted">Enter text to preview nine case styles.</p>}
            <div className="suite-actions">
              <button type="button" className="tool-secondary-button" disabled={!output} onClick={() => void copy(output, "all case variations")}>Copy all</button>
              <button type="button" className="tool-secondary-button" disabled={!output} onClick={download}>Download all</button>
            </div>
            {(message || error) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}
          </section>
        </div>
      </div>
    </ToolShell>
  );
}
