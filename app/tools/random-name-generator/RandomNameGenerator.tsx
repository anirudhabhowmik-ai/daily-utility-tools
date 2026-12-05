"use client";

import { useMemo, useState } from "react";
import ToolShell from "../ToolShell";

const firstNames: Record<string, string[]> = {
  Global: ["Aarav", "Aisha", "Amara", "Anaya", "Arjun", "Ava", "Daniel", "Elena", "Ethan", "Fatima", "Hana", "Isaac", "Kai", "Leila", "Luca", "Maya", "Noah", "Nia", "Ravi", "Sofia", "Yuna", "Zara"],
  Indian: ["Aarav", "Aditi", "Advait", "Ananya", "Arjun", "Diya", "Ishaan", "Kavya", "Meera", "Neel", "Riya", "Vihaan"],
  Japanese: ["Aiko", "Akira", "Emi", "Haruto", "Hina", "Hiro", "Itsuki", "Kaito", "Mio", "Ren", "Sakura", "Yuki"],
  Arabic: ["Aaliyah", "Amir", "Farah", "Hassan", "Layla", "Malik", "Nadia", "Omar", "Samira", "Zayn"],
  Spanish: ["Alma", "Carlos", "Diego", "Elena", "Isabella", "Javier", "Lucia", "Mateo", "Sofia", "Valentina"],
};
const lastNames: Record<string, string[]> = {
  Global: ["Adams", "Ahmed", "Bennett", "Chen", "Costa", "Diaz", "Garcia", "Gupta", "Haddad", "Kim", "Mori", "Patel", "Reed", "Singh", "Tanaka", "Williams"],
  Indian: ["Agarwal", "Banerjee", "Desai", "Iyer", "Joshi", "Kapoor", "Mehta", "Nair", "Patel", "Rao", "Shah", "Singh"],
  Japanese: ["Aoki", "Fujita", "Hayashi", "Ito", "Kato", "Kobayashi", "Nakamura", "Saito", "Suzuki", "Tanaka", "Watanabe", "Yamamoto"],
  Arabic: ["Abbas", "Darwish", "Farouk", "Haddad", "Khalil", "Mansour", "Nasser", "Rahman", "Saleh", "Youssef"],
  Spanish: ["Alonso", "Castillo", "Cruz", "Fernandez", "Garcia", "Gomez", "Herrera", "Lopez", "Martinez", "Morales", "Reyes", "Vega"],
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

export default function RandomNameGenerator() {
  const [region, setRegion] = useState("Global");
  const [initial, setInitial] = useState("Any");
  const [count, setCount] = useState(10);
  const [seed, setSeed] = useState("");
  const [format, setFormat] = useState<"text" | "csv">("text");
  const [names, setNames] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const availableNames = useMemo(() => (firstNames[region] ?? firstNames.Global)
    .filter((name) => initial === "Any" || name.toLocaleUpperCase().startsWith(initial)), [initial, region]);
  const combinations = availableNames.length * (lastNames[region]?.length ?? 0);
  const maxCount = Math.max(1, Math.min(100, combinations));
  const result = !names.length ? "" : format === "csv"
    ? `First name,Last name\n${names.map((name) => name.split(" ").map((part) => `"${part.replace(/"/g, '""')}"`).join(",")).join("\n")}`
    : names.join("\n");

  function generate() {
    setError("");
    setMessage("");
    if (!combinations) {
      setNames([]);
      setError("No sample names match this filter. Choose another initial or region.");
      return;
    }
    if (count > combinations) {
      setError(`This filtered sample contains ${combinations} unique combinations. Lower the count or broaden the filter.`);
      return;
    }
    const candidates = availableNames.flatMap((first) => (lastNames[region] ?? []).map((last) => `${first} ${last}`));
    const random = makeRandom(seed);
    for (let index = candidates.length - 1; index > 0; index--) {
      const swapIndex = Math.floor(random() * (index + 1));
      [candidates[index], candidates[swapIndex]] = [candidates[swapIndex], candidates[index]];
    }
    const generated = candidates.slice(0, count);
    setNames(generated);
    setMessage(`${generated.length} distinct name ideas generated${seed.trim() ? " with your repeatable seed" : ""}.`);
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
    setRegion("Global");
    setInitial("Any");
    setCount(10);
    setSeed("");
    setFormat("text");
    setNames([]);
    setMessage("");
    setError("");
  }

  return (
    <ToolShell title="Random Name Generator" onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div><span className="suite-eyebrow">TEXT STUDIO · NAME IDEAS</span><p>Build a focused batch of sample name ideas and reproduce it later with a seed.</p></div>
          <span className="suite-local-badge">No account · No upload</span>
        </div>
        <div className="suite-grid">
          <section className="suite-card" aria-label="Name generation settings">
            <h3>Shape your batch</h3>
            <label className="suite-field"><span>Name sample</span><select className="tool-input" value={region} onChange={(event) => {
              const nextRegion = event.target.value;
              const nextAvailable = firstNames[nextRegion].filter((name) => initial === "Any" || name.toLocaleUpperCase().startsWith(initial)).length;
              setRegion(nextRegion);
              setCount((current) => Math.min(current, Math.max(1, Math.min(100, nextAvailable * lastNames[nextRegion].length))));
              setNames([]);
              setError("");
              setMessage("");
            }}>{Object.keys(firstNames).map((item) => <option key={item}>{item}</option>)}</select></label>
            <label className="suite-field"><span>First-name initial</span><select className="tool-input" value={initial} onChange={(event) => {
              const nextInitial = event.target.value;
              const nextAvailable = firstNames[region].filter((name) => nextInitial === "Any" || name.toLocaleUpperCase().startsWith(nextInitial)).length;
              setInitial(nextInitial);
              setCount((current) => Math.min(current, Math.max(1, Math.min(100, nextAvailable * lastNames[region].length))));
              setNames([]);
              setError("");
              setMessage("");
            }}><option>Any</option>{Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", (letter) => <option key={letter}>{letter}</option>)}</select></label>
            <label className="suite-field"><span>Names to generate · {count} (up to {maxCount} available)</span><input type="range" min="1" max={maxCount} value={Math.min(count, maxCount)} onChange={(event) => setCount(Number(event.target.value))} /></label>
            <label className="suite-field"><span>Repeatable seed <span className="suite-muted">(optional)</span></span><input className="tool-input" maxLength={64} value={seed} onChange={(event) => setSeed(event.target.value)} placeholder="e.g. character-set-04" /></label>
            <label className="suite-field"><span>Export format</span><select className="tool-input" value={format} onChange={(event) => setFormat(event.target.value as "text" | "csv")}><option value="text">Plain text</option><option value="csv">CSV columns</option></select></label>
            <p className="suite-muted">These curated sample lists are for brainstorming, not a complete or culturally authoritative name database.</p>
            <button type="button" className="btn" onClick={generate}>Generate names</button>
          </section>
          <section className="suite-card">
            <div className="suite-output-heading"><div><h3>Your name ideas</h3><span className="suite-muted">{names.length} generated · {combinations} combinations match filters</span></div></div>
            <textarea className="tool-input suite-code-input" rows={14} readOnly value={result} placeholder="Choose a sample and generate a batch." aria-label="Generated name ideas" />
            <div className="suite-actions">
              <button type="button" className="tool-secondary-button" disabled={!names.length} onClick={() => void copy()}>Copy results</button>
              <button type="button" className="tool-secondary-button" disabled={!names.length} onClick={() => download(result, format === "csv" ? "name-ideas.csv" : "name-ideas.txt", format === "csv" ? "text/csv;charset=utf-8" : "text/plain;charset=utf-8")}>Download {format.toUpperCase()}</button>
            </div>
            {(message || error) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || message}</p>}
          </section>
        </div>
      </div>
    </ToolShell>
  );
}
