"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

const quoteSets: Record<string, [string[], string[], string[]]> = {
  Motivation: [
    ["A small step taken today", "A curious mind", "The work you do with care", "A patient beginning", "A kind word offered freely", "A new idea", "The quiet choice to keep going", "A moment of attention", "A generous question", "The courage to begin again"],
    ["can make room for", "often reveals", "is one way to find", "turns uncertainty into", "helps us notice", "gives shape to", "can lead us toward", "makes a little more space for"],
    ["something better.", "a path worth following.", "the next useful answer.", "a gentler kind of progress.", "possibility in ordinary places.", "the confidence to continue.", "a brighter shared moment.", "work you can be proud of."],
  ],
  Creativity: [
    ["An unfinished sketch", "A playful experiment", "A question asked from a new angle", "A color outside the usual palette"],
    ["can uncover", "invites us to imagine", "gives a fresh shape to", "keeps open"],
    ["a surprising direction.", "a possibility not yet named.", "a more interesting next step.", "the joy of making."],
  ],
  Kindness: [
    ["A little patience", "A thoughtful message", "Listening without rushing", "A generous gesture"],
    ["can soften", "helps build", "makes room for", "reminds us of"],
    ["a difficult day.", "trust that lasts.", "the good we share.", "a more welcoming world."],
  ],
  Wisdom: [
    ["Good questions", "Time spent reflecting", "A mistake understood", "A fact checked carefully"],
    ["can clarify", "teaches us to value", "helps separate", "often brings"],
    ["what matters most.", "the useful lesson.", "assumption from evidence.", "a calmer perspective."],
  ],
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

function download(value: string, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([value], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function RandomQuoteGenerator() {
  const [theme, setTheme] = useState("Motivation");
  const [count, setCount] = useState(4);
  const [seed, setSeed] = useState("");
  const [format, setFormat] = useState<"text" | "json">("text");
  const [quotes, setQuotes] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const formattedQuotes = quotes.map((quote, index) => `${index + 1}. “${quote}”\n   — ToolsAB Original`).join("\n\n");
  const result = format === "json" ? JSON.stringify({ theme, seed: seed.trim() || null, attribution: "ToolsAB Original", quotes }, null, 2) : formattedQuotes;

  function generate() {
    setError("");
    setMessage("");
    const [openers, middles, endings] = quoteSets[theme];
    const random = makeRandom(seed);
    const candidates = openers.flatMap((opener) => middles.flatMap((middle) => endings.map((ending) => `${opener} ${middle} ${ending}`)));
    for (let index = candidates.length - 1; index > 0; index--) {
      const swapIndex = Math.floor(random() * (index + 1));
      [candidates[index], candidates[swapIndex]] = [candidates[swapIndex], candidates[index]];
    }
    const generated = candidates.slice(0, Math.min(count, candidates.length));
    setQuotes(generated);
    setMessage(`${generated.length} original quote-style ideas generated${seed.trim() ? " with your repeatable seed" : ""}. Repeats are filtered from each batch.`);
  }

  async function copy() {
    setError("");
    setMessage("");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser.");
      await navigator.clipboard.writeText(result);
      setMessage(`Copied ${format.toUpperCase()} results to clipboard.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not copy to clipboard.");
    }
  }

  function reset() {
    setTheme("Motivation");
    setCount(4);
    setSeed("");
    setFormat("text");
    setQuotes([]);
    setMessage("");
    setError("");
  }

  return (
    <ToolShell title="Random Quote Generator" onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div><span className="suite-eyebrow">TEXT STUDIO · ORIGINAL LINES</span><p>Create theme-based quote-style prompts, filter the tone, and export a repeatable batch.</p></div>
          <span className="suite-local-badge">No account · No upload</span>
        </div>
        <div className="suite-grid">
          <section className="suite-card" aria-label="Quote generation settings">
            <h3>Set the tone</h3>
            <label className="suite-field"><span>Theme filter</span><select className="tool-input" value={theme} onChange={(event) => { setTheme(event.target.value); setQuotes([]); setError(""); setMessage(""); }}>{Object.keys(quoteSets).map((item) => <option key={item}>{item}</option>)}</select></label>
            <label className="suite-field"><span>Ideas in this batch · {count}</span><input type="range" min="1" max="20" value={count} onChange={(event) => setCount(Number(event.target.value))} /></label>
            <label className="suite-field"><span>Repeatable seed <span className="suite-muted">(optional)</span></span><input className="tool-input" maxLength={64} value={seed} onChange={(event) => setSeed(event.target.value)} placeholder="e.g. monday-journal" /></label>
            <label className="suite-field"><span>Export format</span><select className="tool-input" value={format} onChange={(event) => setFormat(event.target.value as "text" | "json")}><option value="text">Formatted text</option><option value="json">JSON</option></select></label>
            <p className="suite-muted">These are original generated combinations, not quotations attributed to real people. Duplicate lines are removed.</p>
            <button type="button" className="btn" onClick={generate}>Generate quote ideas</button>
          </section>
          <section className="suite-card">
            <div className="suite-output-heading"><div><h3>Your quote ideas</h3><span className="suite-muted">{quotes.length} results · {theme} theme</span></div></div>
            {quotes.length ? <ol aria-label="Generated quote ideas" style={{ display: "grid", gap: 12, listStyle: "none", margin: "8px 0 16px", padding: 0 }}>
              {quotes.map((quote, index) => <li key={`${index}-${quote}`} style={{ borderLeft: "3px solid var(--accent)", padding: "12px 14px", borderRadius: 8, background: "#fff7f3" }}>
                <blockquote style={{ color: "var(--text-main)", fontFamily: "Space Grotesk, sans-serif", fontSize: "1.05rem" }}>“{quote}”</blockquote>
                <span className="suite-muted">Idea {index + 1} · ToolsAB Original</span>
              </li>)}
            </ol> : <p className="suite-muted">Choose a theme and generate an original batch to see your ideas here.</p>}
            <div className="suite-actions">
              <button type="button" className="tool-secondary-button" disabled={!quotes.length} onClick={() => void copy()}>Copy {format.toUpperCase()}</button>
              <button type="button" className="tool-secondary-button" disabled={!quotes.length} onClick={() => download(result, format === "json" ? "quote-ideas.json" : "quote-ideas.txt", format === "json" ? "application/json;charset=utf-8" : "text/plain;charset=utf-8")}>Download {format.toUpperCase()}</button>
            </div>
            {(message || error) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}
          </section>
        </div>
      </div>
    </ToolShell>
  );
}
