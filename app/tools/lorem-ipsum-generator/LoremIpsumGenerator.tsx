"use client";

import { useMemo, useState } from "react";
import ToolShell from "../ToolShell";

const words = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor incididunt ut labore et dolore magna aliqua ut enim ad minim veniam quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo consequat".split(" ");
const presets = {
  "UI copy": { paragraphs: 3, words: 30 },
  Balanced: { paragraphs: 4, words: 80 },
  "Long-form": { paragraphs: 6, words: 140 },
};

function makeRandom(seed: string): () => number {
  if (!seed.trim()) return Math.random;
  let state = 2166136261;
  for (const character of seed) state = Math.imul(state ^ character.charCodeAt(0), 16777619);
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
  })[character] ?? character);
}

function download(value: string, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([value], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function LoremIpsumGenerator() {
  const [paragraphs, setParagraphs] = useState(4);
  const [wordsPerParagraph, setWordsPerParagraph] = useState(80);
  const [preset, setPreset] = useState<keyof typeof presets | "Custom">("Balanced");
  const [startWithLorem, setStartWithLorem] = useState(true);
  const [htmlOutput, setHtmlOutput] = useState(false);
  const [seed, setSeed] = useState("");
  const [output, setOutput] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const result = useMemo(() => htmlOutput
    ? output.split(/\n{2,}/).filter(Boolean).map((paragraph) => `<p>${escapeHtml(paragraph)}</p>`).join("\n")
    : output, [htmlOutput, output]);
  const wordCount = output.trim() ? output.trim().split(/\s+/u).length : 0;

  function applyPreset(name: keyof typeof presets) {
    setPreset(name);
    setParagraphs(presets[name].paragraphs);
    setWordsPerParagraph(presets[name].words);
    setMessage(`${name} preset applied.`);
    setError("");
  }

  function generate() {
    setError("");
    setMessage("");
    const random = makeRandom(seed);
    const text = Array.from({ length: paragraphs }, (_, paragraphIndex) => {
      const count = Math.max(5, wordsPerParagraph + Math.floor(random() * 9) - 4);
      const paragraph = Array.from({ length: count }, (_, index) => {
        if (startWithLorem && paragraphIndex === 0 && index < 2) return index === 0 ? "Lorem" : "ipsum";
        return words[Math.floor(random() * words.length)];
      });
      paragraph[0] = paragraph[0].charAt(0).toLocaleUpperCase() + paragraph[0].slice(1);
      return `${paragraph.join(" ")}.`;
    }).join("\n\n");
    setOutput(text);
    setMessage(seed.trim() ? "Generated with your repeatable seed." : "Generated with a fresh random sequence.");
  }

  async function copy() {
    setError("");
    setMessage("");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser.");
      await navigator.clipboard.writeText(result);
      setMessage("Copied result to clipboard.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not copy to clipboard.");
    }
  }

  function reset() {
    setParagraphs(4);
    setWordsPerParagraph(80);
    setPreset("Balanced");
    setStartWithLorem(true);
    setHtmlOutput(false);
    setSeed("");
    setOutput("");
    setMessage("");
    setError("");
  }

  return (
    <ToolShell title="Lorem Ipsum Generator" onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div><span className="suite-eyebrow">TEXT STUDIO · PLACEHOLDER COPY</span><p>Shape realistic filler copy with practical presets, repeatable seeds, and clean exports.</p></div>
          <span className="suite-local-badge">No account · No upload</span>
        </div>
        <div className="suite-grid">
          <section className="suite-card" aria-label="Generation settings">
            <h3>Build your sample copy</h3>
            <label className="suite-field"><span>Starting preset</span>
              <select className="tool-input" value={preset} onChange={(event) => {
                if (event.target.value === "Custom") setPreset("Custom");
                else applyPreset(event.target.value as keyof typeof presets);
              }}>
                <option value="Custom">Custom settings</option>
                {Object.keys(presets).map((preset) => <option key={preset}>{preset}</option>)}
              </select>
            </label>
            <label className="suite-field"><span>Paragraphs · {paragraphs}</span><input type="range" min="1" max="20" value={paragraphs} onChange={(event) => { setPreset("Custom"); setParagraphs(Number(event.target.value)); }} /></label>
            <label className="suite-field"><span>Target words per paragraph · {wordsPerParagraph}</span><input type="range" min="20" max="300" step="10" value={wordsPerParagraph} onChange={(event) => { setPreset("Custom"); setWordsPerParagraph(Number(event.target.value)); }} /></label>
            <label className="suite-field"><span>Repeatable seed <span className="suite-muted">(optional)</span></span><input className="tool-input" maxLength={64} value={seed} onChange={(event) => setSeed(event.target.value)} placeholder="e.g. homepage-v2" /></label>
            <label className="suite-check"><input type="checkbox" checked={startWithLorem} onChange={(event) => setStartWithLorem(event.target.checked)} /> Start with “Lorem ipsum”</label>
            <label className="suite-check"><input type="checkbox" checked={htmlOutput} onChange={(event) => setHtmlOutput(event.target.checked)} /> Export as escaped HTML paragraphs</label>
            <p className="suite-muted">Reuse the same seed and settings to reproduce a batch. Paragraph lengths vary slightly around the target.</p>
            <button type="button" className="btn" onClick={generate}>Generate placeholder text</button>
          </section>
          <section className="suite-card">
            <div className="suite-output-heading"><div><h3>Generated copy</h3><span className="suite-muted">{wordCount} words · {output.length} characters{seed.trim() ? " · seeded" : ""}</span></div></div>
            <textarea className="tool-input suite-code-input" rows={14} readOnly value={result} placeholder="Choose your settings and generate a sample." aria-label="Generated placeholder text" />
            <div className="suite-actions">
              <button type="button" className="tool-secondary-button" disabled={!result} onClick={() => void copy()}>Copy result</button>
              <button type="button" className="tool-secondary-button" disabled={!result} onClick={() => download(result, htmlOutput ? "lorem-ipsum.html" : "lorem-ipsum.txt", htmlOutput ? "text/html;charset=utf-8" : "text/plain;charset=utf-8")}>Download {htmlOutput ? "HTML" : "text"}</button>
            </div>
            {(message || error) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}
          </section>
        </div>
      </div>
    </ToolShell>
  );
}
