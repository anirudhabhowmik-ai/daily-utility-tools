"use client";

import { useMemo, useState } from "react";
import ToolShell from "../ToolShell";

const small = ["zero","one","two","three","four","five","six","seven","eight","nine","ten","eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen","eighteen","nineteen"];
const tens = ["","","twenty","thirty","forty","fifty","sixty","seventy","eighty","ninety"];
const scales = ["","thousand","million","billion","trillion","quadrillion"];
type WordingStyle = "us" | "uk";
const threeDigitsToWords = (number: number, style: WordingStyle) => {
  const parts: string[] = [];
  const hundreds = Math.floor(number / 100);
  const rest = number % 100;
  if (hundreds) parts.push(`${small[hundreds]} hundred${style === "uk" && rest ? " and" : ""}`);
  if (rest < 20 && rest > 0) parts.push(small[rest]);
  else if (rest >= 20) parts.push(`${tens[Math.floor(rest / 10)]}${rest % 10 ? `-${small[rest % 10]}` : ""}`);
  return parts.join(" ");
};
const integerToWords = (digits: string, style: WordingStyle) => {
  const normalized = digits.replace(/^0+(?=\d)/, "");
  if (normalized === "0") return "zero";
  const chunks: string[] = [];
  let group = 0;
  for (let end = normalized.length; end > 0; end -= 3) {
    const part = Number(normalized.slice(Math.max(0, end - 3), end));
    if (part) chunks.unshift(`${threeDigitsToWords(part, style)}${scales[group] ? ` ${scales[group]}` : ""}`);
    group += 1;
  }
  if (style === "uk" && chunks.length > 1) {
    const lastGroup = Number(normalized.slice(-3));
    if (lastGroup > 0 && lastGroup < 100) return `${chunks.slice(0, -1).join(" ")} and ${chunks[chunks.length - 1]}`;
  }
  return chunks.join(" ");
};

export default function NumberToWordsConverter() {
  const [input, setInput] = useState("");
  const [style, setStyle] = useState<WordingStyle>("us");
  const [copied, setCopied] = useState("");
  const raw = input.trim();
  const validSyntax = /^-?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(raw);
  const trimmed = raw.replace(/,/g, "");
  const digits = trimmed.replace(/^-/, "").replace(/^0+(?=\d)/, "");
  const inRange = validSyntax && digits.length <= 18;
  const error = input.trim() && (!validSyntax ? "Enter a whole number. Commas are optional; decimals are not supported." : !inRange ? "The supported range is −999,999,999,999,999,999 to 999,999,999,999,999,999." : "");
  const output = useMemo(() => {
    if (!input.trim() || error) return "";
    const words = integerToWords(digits, style);
    return trimmed.startsWith("-") && digits !== "0" ? `negative ${words}` : words;
  }, [input, trimmed, digits, error, style]);
  const reset = () => { setInput(""); setStyle("us"); setCopied(""); };
  const copy = async () => {
    if (!output) return;
    try { await navigator.clipboard.writeText(output); setCopied("Words copied."); }
    catch { setCopied("Copy is unavailable in this browser."); }
  };
  const download = () => {
    if (!output) return;
    const url = URL.createObjectURL(new Blob([`${input.trim()}\n${output}\n`], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "number-in-words.txt"; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return <ToolShell title="Number to Words Converter" onReset={reset} wide><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">NUMBER TO WORDS · INTEGER SPELLING</span><p>Turn a whole number into English words, including negative values and large number groups.</p></div><span className="suite-local-badge">Runs locally</span></div>
    <div className="suite-grid">
      <section className="suite-card"><h3>Enter an integer</h3><label className="suite-field"><span>Number (up to 18 digits)</span><input className="tool-input" type="text" inputMode="numeric" value={input} onChange={(e) => { setInput(e.target.value); setCopied(""); }} placeholder="e.g. 1200456" aria-describedby="words-input-help" /></label><label className="suite-field"><span>English wording</span><select className="tool-input" value={style} onChange={(event) => setStyle(event.target.value as WordingStyle)}><option value="us">US style</option><option value="uk">UK style (uses “and”)</option></select></label><p className="suite-muted" id="words-input-help">Optional digit-grouping commas are accepted. Decimal fractions are not converted.</p>{error && <p className="suite-message is-error" role="alert">{error}</p>}</section>
      <section className="suite-card" aria-live="polite"><h3>Number in words</h3><textarea className="tool-input suite-code-input" rows={5} readOnly value={output} placeholder="The spelled-out number will appear here." aria-label="Number written in English words" /><div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!output} onClick={() => void copy()}>Copy words</button><button className="tool-secondary-button" type="button" disabled={!output} onClick={download}>Download text</button></div>{copied && <p className="suite-message" role="status">{copied}</p>}<p className="suite-muted">Choose US or UK-style use of “and” in number wording.</p></section>
    </div>
  </div></ToolShell>;
}
