"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

type Choice = { label: string; weight: number };
type DecisionRecord = {
  choices: Choice[];
  selected: string[];
  count: number;
  allowRepeats: boolean;
  seed: string | null;
  method: string;
  createdAt: string;
};

function secureFloat(): number {
  if (!globalThis.crypto?.getRandomValues) throw new Error("Secure random numbers are unavailable in this browser.");
  const words = new Uint32Array(2);
  globalThis.crypto.getRandomValues(words);
  return ((words[0] & 0x001fffff) * 0x100000000 + words[1]) / 0x20000000000000;
}

function seededFloat(seed: string): () => number {
  let state = 2166136261;
  for (let index = 0; index < seed.length; index++) {
    state ^= seed.charCodeAt(index);
    state = Math.imul(state, 16777619);
  }
  if (state === 0) state = 0x6d2b79f5;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 0x100000000;
  };
}

function parseChoices(source: string): Choice[] {
  const choices = source.split(/\r?\n/).map((line) => {
    const split = line.lastIndexOf("|");
    const label = (split < 0 ? line : line.slice(0, split)).trim();
    const weightText = split < 0 ? "1" : line.slice(split + 1).trim();
    return { label, weight: weightText === "" ? Number.NaN : Number(weightText) };
  }).filter((entry) => entry.label);
  if (!choices.length) throw new Error("Enter at least one choice, one per line.");
  if (choices.length > 500) throw new Error("Enter no more than 500 choices at a time.");
  if (choices.some((entry) => !Number.isFinite(entry.weight) || entry.weight < 0 || entry.weight > 100000)) {
    throw new Error("Each optional weight must be from 0 to 100,000. Use 0 to exclude an option.");
  }
  if (!choices.some((entry) => entry.weight > 0)) throw new Error("At least one choice must have a weight greater than zero.");
  if (!Number.isFinite(choices.reduce((sum, entry) => sum + entry.weight, 0))) throw new Error("The combined choice weights are too large to process.");
  return choices;
}

function exportRecord(record: DecisionRecord) {
  const blob = new Blob([JSON.stringify(record, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "random-decision.json";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function RandomDecisionMaker() {
  const [choices, setChoices] = useState("");
  const [choiceCount, setChoiceCount] = useState("1");
  const [repeatChoices, setRepeatChoices] = useState(false);
  const [seed, setSeed] = useState("");
  const [record, setRecord] = useState<DecisionRecord | null>(null);
  const [history, setHistory] = useState<DecisionRecord[]>([]);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  function clearCurrentResult() {
    setRecord(null);
    setError("");
    setStatus("");
  }

  function reset() {
    setChoices("");
    setChoiceCount("1");
    setRepeatChoices(false);
    setSeed("");
    setRecord(null);
    setHistory([]);
    setError("");
    setStatus("");
  }

  function decide() {
    setError("");
    setStatus("");
    try {
      const entries = parseChoices(choices);
      const amount = Number(choiceCount);
      if (!Number.isInteger(amount) || amount < 1 || amount > 100) throw new Error("Choose a whole number of results from 1 to 100.");
      const eligibleCount = entries.filter((entry) => entry.weight > 0).length;
      if (!repeatChoices && amount > eligibleCount) throw new Error(`Without repeats, request no more than the ${eligibleCount} choices with positive weight.`);
      const cleanSeed = seed.trim();
      const random = cleanSeed ? seededFloat(cleanSeed) : secureFloat;
      const pool = entries.slice();
      const selected: string[] = [];
      for (let index = 0; index < amount; index++) {
        const totalWeight = pool.reduce((sum, entry) => sum + entry.weight, 0);
        if (totalWeight <= 0 || !Number.isFinite(totalWeight)) throw new Error("No eligible weighted choices remain.");
        let pick = random() * totalWeight;
        let chosenIndex = pool.length - 1;
        for (let option = 0; option < pool.length; option++) {
          pick -= pool[option].weight;
          if (pick < 0) { chosenIndex = option; break; }
        }
        const chosen = pool[chosenIndex];
        selected.push(chosen.label);
        if (!repeatChoices) pool.splice(chosenIndex, 1);
      }
      const next: DecisionRecord = {
        choices: entries,
        selected,
        count: amount,
        allowRepeats: repeatChoices,
        seed: cleanSeed || null,
        method: cleanSeed ? "seeded deterministic generator" : "browser cryptographic randomness",
        createdAt: new Date().toISOString(),
      };
      setRecord(next);
      setHistory((current) => [next, ...current].slice(0, 10));
      setStatus(cleanSeed ? "Decision created. Reusing the same options and seed reproduces this result." : "Decision created using secure browser randomness.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The decision could not be generated.");
    }
  }

  return (
    <ToolShell title="Random Decision Maker" onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div><span className="suite-eyebrow">EVERYDAY TOOLKIT · FAST & PRIVATE</span><p>Set up weighted options, draw with or without repeats, and export a result you can reproduce.</p></div>
          <span className="suite-local-badge">Runs locally · no upload</span>
        </div>
        <div className="suite-grid decision-workspace-grid">
          <section className="suite-card">
            <h3>Your choices</h3>
            <label className="suite-field">
              <span>One option per line · optional weight as “Option | 3”</span>
              <textarea className="tool-input" rows={10} value={choices} onChange={(event) => { setChoices(event.target.value); clearCurrentResult(); }} placeholder={"Take a walk\nRead a book\nTry something new | 2\nSkip today | 0"} />
            </label>
            <p className="suite-muted">No weight means 1. A weight of 0 excludes that option. Lines stay in this page.</p>
            <div className="suite-two-fields">
              <label className="suite-field"><span>Results to draw</span><input type="number" min="1" max="100" className="tool-input" value={choiceCount} onChange={(event) => { setChoiceCount(event.target.value); clearCurrentResult(); }} /></label>
              <label className="suite-field"><span>Optional replay seed</span><input className="tool-input" value={seed} onChange={(event) => { setSeed(event.target.value); clearCurrentResult(); }} maxLength={100} placeholder="Leave blank for secure random" /></label>
            </div>
            <label className="suite-check"><input type="checkbox" checked={repeatChoices} onChange={(event) => { setRepeatChoices(event.target.checked); clearCurrentResult(); }} /> Allow the same option to be selected more than once</label>
            {seed.trim() && <p className="suite-message decision-seed-note">Seeded draws are reproducible, but are not cryptographically random. Leave the seed blank for a secure random draw.</p>}
            <button type="button" className="btn" onClick={decide}>Make a decision</button>
          </section>
          <section className="suite-card" aria-live="polite">
            <div className="suite-output-heading"><h3>Selected</h3>{record && <button type="button" className="tool-secondary-button" onClick={() => exportRecord(record)}>Export replay record</button>}</div>
            {record ? (
              <>
                <ol className="decision-results">{record.selected.map((choice, index) => <li key={`${index}-${choice}`}><span>{index + 1}</span><strong>{choice}</strong></li>)}</ol>
                <p className="suite-muted">Method: {record.method}{record.seed ? ` · Seed: ${record.seed}` : ""}</p>
                <p className="suite-muted">Export includes the original choices, weights, settings, seed, and selected results. Reuse those inputs and seed to replay a seeded draw.</p>
              </>
            ) : <p className="suite-muted">Your randomly selected option or options will appear here.</p>}
          </section>
        </div>
        {history.length > 0 && (
          <section className="suite-card decision-history">
            <div className="suite-output-heading"><div><h3>Recent decisions</h3><span className="suite-muted">Last {history.length} draws in this page session</span></div><button type="button" className="tool-secondary-button" onClick={() => setHistory([])}>Clear history</button></div>
            <ol>{history.map((item, index) => <li key={`${item.createdAt}-${index}`}><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleTimeString()}</time><span>{item.selected.join(", ")}</span><strong>{item.seed ? "Seeded" : "Secure random"}</strong><button type="button" className="tool-secondary-button" onClick={() => exportRecord(item)}>Export</button></li>)}</ol>
          </section>
        )}
        {(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
      </div>
      <style jsx>{`
        .decision-workspace-grid{grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr)}
        .decision-seed-note{margin:0 0 12px}
        .decision-results{display:grid;gap:8px;margin:0 0 14px;padding:0;list-style:none}
        .decision-results li{display:flex;align-items:center;gap:10px;padding:11px;border:1px solid #e8ebf0;border-radius:11px;background:#fff}
        .decision-results li>span{display:grid;place-items:center;width:25px;height:25px;border-radius:50%;color:#a84424;background:#fff1e9;font-size:11px;font-weight:800}
        .decision-results strong{color:#172033;overflow-wrap:anywhere}
        .decision-history ol{display:grid;gap:0;margin:0;padding:0;list-style:none}
        .decision-history li{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:9px 0;border-top:1px solid #edf0f4;font-size:11px}
        .decision-history time,.decision-history li strong{color:var(--text-muted);font-size:10px}
        .decision-history li>span{flex:1;min-width:120px;color:#172033;font-weight:600;overflow-wrap:anywhere}
        @media(max-width:720px){.decision-workspace-grid{grid-template-columns:minmax(0,1fr)}}
      `}</style>
    </ToolShell>
  );
}
