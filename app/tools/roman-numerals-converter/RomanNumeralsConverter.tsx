"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

const romanValues: Array<[string, number]> = [["M",1000],["CM",900],["D",500],["CD",400],["C",100],["XC",90],["L",50],["XL",40],["X",10],["IX",9],["V",5],["IV",4],["I",1]];
const toRoman = (number: number) => {
  let remainder = number;
  let output = "";
  for (const [symbol, value] of romanValues) while (remainder >= value) { output += symbol; remainder -= value; }
  return output;
};
const fromRoman = (input: string) => {
  let total = 0;
  for (let index = 0; index < input.length; index += 1) {
    const current = romanValues.find(([symbol]) => symbol.length === 1 && symbol === input[index])?.[1] ?? 0;
    const next = romanValues.find(([symbol]) => symbol.length === 1 && symbol === input[index + 1])?.[1] ?? 0;
    total += current < next ? -current : current;
  }
  return total;
};
const breakdown = (number: number) => {
  let remainder = number;
  const parts: string[] = [];
  for (const [symbol, value] of romanValues) {
    while (remainder >= value) {
      parts.push(symbol);
      remainder -= value;
    }
  }
  return parts.join(" + ");
};

export default function RomanNumeralsConverter() {
  const [mode, setMode] = useState<"number" | "roman">("number");
  const [input, setInput] = useState("");
  const [copied, setCopied] = useState("");
  const trimmed = input.trim();
  let output = "";
  let error = "";
  if (trimmed) {
    if (mode === "number") {
      if (!/^\d+$/.test(trimmed)) error = "Enter a whole number using digits only.";
      else {
        const number = Number(trimmed);
        if (!Number.isSafeInteger(number) || number < 1 || number > 3999) error = "Enter an integer from 1 to 3,999.";
        else output = toRoman(number);
      }
    } else {
      const normalized = trimmed.toUpperCase();
      if (!/^[IVXLCDM]+$/.test(normalized)) error = "Use Roman numeral symbols I, V, X, L, C, D, and M only.";
      else {
        const number = fromRoman(normalized);
        if (number < 1 || number > 3999 || toRoman(number) !== normalized) error = "That is not a standard Roman numeral from I to MMMCMXCIX.";
        else output = String(number);
      }
    }
  }
  const reset = () => { setMode("number"); setInput(""); setCopied(""); };
  const copy = async () => {
    if (!output) return;
    try { await navigator.clipboard.writeText(output); setCopied("Result copied."); }
    catch { setCopied("Copy is unavailable in this browser."); }
  };
  return <ToolShell title="Roman Numerals Converter" onReset={reset} wide><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">ROMAN NUMERALS · TWO-WAY CONVERSION</span><p>Convert whole numbers to standard Roman numerals or check that a Roman numeral uses a valid conventional form.</p></div><span className="suite-local-badge">Runs locally</span></div>
    <div className="suite-grid">
      <section className="suite-card"><h3>Enter a value</h3>
        <label className="suite-field"><span>Conversion direction</span><select className="tool-input" value={mode} onChange={(e) => { setMode(e.target.value as "number" | "roman"); setInput(""); setCopied(""); }}><option value="number">Number to Roman numerals</option><option value="roman">Roman numerals to number</option></select></label>
        <label className="suite-field"><span>{mode === "number" ? "Whole number (1–3,999)" : "Roman numeral"}</span><input className="tool-input" value={input} onChange={(e) => { setInput(e.target.value); setCopied(""); }} placeholder={mode === "number" ? "e.g. 2026" : "e.g. MMXXVI"} autoComplete="off" /></label>
        {error && <p className="suite-message is-error" role="alert">{error}</p>}
      </section>
      <section className="suite-card" aria-live="polite"><h3>Converted result</h3>{output ? <><div className="suite-age-hero"><strong>{output}</strong></div><p className="suite-muted">Breakdown: {breakdown(mode === "number" ? Number(trimmed) : Number(output))}</p><button className="tool-secondary-button" type="button" onClick={() => void copy()}>Copy result</button>{copied && <p className="suite-message" role="status">{copied}</p>}</> : <p className="suite-muted">A valid conversion appears here. Supported range: 1 to 3,999.</p>}<p className="suite-muted">This uses the standard subtractive notation (for example, IV = 4 and CM = 900); extended numerals are not supported.</p></section>
    </div>
  </div></ToolShell>;
}
