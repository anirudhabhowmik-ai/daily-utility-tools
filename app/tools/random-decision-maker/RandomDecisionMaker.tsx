"use client";
/* eslint-disable @typescript-eslint/no-explicit-any -- imported JSON is validated field by field */

import { useEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import ToolShell from "../ToolShell";

/* ───────────────────────────── Engine (pure logic) ───────────────────────────── */

type Choice = { label: string; weight: number };
type Mode = "pick" | "rank" | "teams";
type Algorithm = "xorshift32-v1" | "sfc32-v2" | "webcrypto";
type DecisionRecord = {
  version: 2;
  title: string;
  mode: Mode;
  choices: Choice[];
  selected: string[];
  teams: string[][] | null;
  count: number;
  teamCount: number;
  allowRepeats: boolean;
  seed: string | null;
  algorithm: Algorithm;
  method: string;
  createdAt: string;
};
type DrawSettings = { mode: Mode; count: number; teamCount: number; allowRepeats: boolean };

const MAX_CHOICES = 500;
const MAX_RESULTS = 100;
const MAX_WEIGHT = 100000;
const MAX_LABEL = 2000;
const STORAGE_KEY = "random-decision-maker:v2";

function secureFloat(): number {
  if (!globalThis.crypto?.getRandomValues) throw new Error("Secure random numbers are unavailable in this browser.");
  const words = new Uint32Array(2);
  globalThis.crypto.getRandomValues(words);
  return ((words[0] & 0x001fffff) * 0x100000000 + words[1]) / 0x20000000000000;
}

/** Original generator, kept so replay files exported by the old version still verify. */
function legacySeededFloat(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    state ^= seed.charCodeAt(i);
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

/** Better-mixed seeded generator (cyrb128 hash + sfc32), so similar seeds diverge. */
function seededFloat(seed: string): () => number {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < seed.length; i++) {
    const k = seed.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  h1 ^= h2 ^ h3 ^ h4;
  h2 ^= h1;
  h3 ^= h1;
  h4 ^= h1;
  let a = h1 >>> 0, b = h2 >>> 0, c = h3 >>> 0, d = h4 >>> 0;
  const next = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 0x100000000;
  };
  for (let i = 0; i < 12; i++) next();
  return next;
}

function parseChoices(source: string, mergeDuplicates: boolean): { choices: Choice[]; merged: number } {
  const list: Choice[] = [];
  const seen = new Map<string, number>();
  let merged = 0;
  source.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    const at = `Line ${index + 1}`;
    const split = line.lastIndexOf("|");
    const label = (split < 0 ? line : line.slice(0, split)).trim();
    const weightText = split < 0 ? "1" : line.slice(split + 1).trim();
    if (!label) throw new Error(`${at}: add an option name before the “|”.`);
    if (label.length > MAX_LABEL) throw new Error(`${at}: keep option names to ${MAX_LABEL} characters.`);
    const weight = /^(\d+(\.\d*)?|\.\d+)$/.test(weightText) ? Number(weightText) : Number.NaN;
    if (!Number.isFinite(weight) || weight > MAX_WEIGHT) {
      throw new Error(`${at}: the weight after “|” must be a number from 0 to 100,000.`);
    }
    const key = label.normalize("NFC").toLowerCase();
    const existing = seen.get(key);
    if (mergeDuplicates && existing !== undefined) {
      list[existing].weight += weight;
      merged++;
      if (list[existing].weight > MAX_WEIGHT) throw new Error(`${at}: merged weight for “${label}” exceeds 100,000.`);
      return;
    }
    seen.set(key, list.length);
    list.push({ label, weight });
  });
  if (list.length > MAX_CHOICES) throw new Error(`Enter no more than ${MAX_CHOICES} choices at a time.`);
  return { choices: list, merged };
}

function weightedDraw(choices: Choice[], amount: number, allowRepeats: boolean, random: () => number): string[] {
  // Zero-weight options never enter the pool, so rounding can never select one.
  const pool = choices.filter((c) => c.weight > 0);
  const selected: string[] = [];
  for (let n = 0; n < amount; n++) {
    const total = pool.reduce((sum, c) => sum + c.weight, 0);
    if (total <= 0) throw new Error("No eligible choices remain.");
    let pick = random() * total;
    let index = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      pick -= pool[i].weight;
      if (pick < 0) { index = i; break; }
    }
    selected.push(pool[index].label);
    if (!allowRepeats) pool.splice(index, 1);
  }
  return selected;
}

function runDraw(choices: Choice[], s: DrawSettings, random: () => number): { selected: string[]; teams: string[][] | null } {
  const eligible = choices.filter((c) => c.weight > 0);
  if (!choices.length) throw new Error("Enter at least one choice, one per line.");
  if (!eligible.length) throw new Error("At least one choice must have a weight greater than zero.");
  if (s.mode === "pick") {
    if (!Number.isInteger(s.count) || s.count < 1 || s.count > MAX_RESULTS) throw new Error(`Choose a whole number of results from 1 to ${MAX_RESULTS}.`);
    if (!s.allowRepeats && s.count > eligible.length) throw new Error(`Without repeats, request no more than ${eligible.length} result(s).`);
    return { selected: weightedDraw(eligible, s.count, s.allowRepeats, random), teams: null };
  }
  if (s.mode === "rank") return { selected: weightedDraw(eligible, eligible.length, false, random), teams: null };
  if (!Number.isInteger(s.teamCount) || s.teamCount < 2 || s.teamCount > eligible.length) {
    throw new Error(`Choose a whole number of teams from 2 to the number of active options (${eligible.length}).`);
  }
  // Teams are an unweighted shuffle; weight 0 still excludes someone.
  const order = weightedDraw(eligible.map((c) => ({ label: c.label, weight: 1 })), eligible.length, false, random);
  const teams: string[][] = Array.from({ length: s.teamCount }, () => []);
  order.forEach((name, i) => teams[i % s.teamCount].push(name));
  return { selected: order, teams };
}

function generatorFor(algorithm: Algorithm, seed: string | null): () => number {
  if (algorithm === "webcrypto" || !seed) return secureFloat;
  return algorithm === "xorshift32-v1" ? legacySeededFloat(seed) : seededFloat(seed);
}

/** Validates an imported replay file (current or old format). */
function readRecord(text: string): DecisionRecord {
  const bad = () => new Error("This is not a valid decision replay file.");
  let data: any;
  try { data = JSON.parse(text); } catch { throw bad(); }
  if (!data || !Array.isArray(data.choices) || !Array.isArray(data.selected)) throw bad();
  if (!data.choices.length || data.choices.length > MAX_CHOICES || data.selected.length > MAX_CHOICES) throw bad();
  const choices: Choice[] = data.choices.map((c: any) => {
    if (!c || typeof c.label !== "string" || !c.label.trim() || c.label.length > 2000 || /[\r\n]/.test(c.label)) throw bad();
    if (typeof c.weight !== "number" || !Number.isFinite(c.weight) || c.weight < 0 || c.weight > MAX_WEIGHT) throw bad();
    return { label: c.label, weight: c.weight };
  });
  if (!data.selected.every((x: unknown) => typeof x === "string")) throw bad();
  const mode: Mode = data.mode === "rank" || data.mode === "teams" ? data.mode : "pick";
  const seed = typeof data.seed === "string" && data.seed ? data.seed.slice(0, 100) : null;
  const algorithm: Algorithm = !seed ? "webcrypto" : data.version === 2 ? "sfc32-v2" : "xorshift32-v1";
  const teams = mode === "teams" && Array.isArray(data.teams) && data.teams.every((t: unknown) => Array.isArray(t) && t.every((x) => typeof x === "string"))
    ? (data.teams as string[][]) : null;
  return {
    version: 2,
    title: typeof data.title === "string" ? data.title.slice(0, 100) : "",
    mode, choices, selected: data.selected, teams,
    count: Number(data.count) || data.selected.length,
    teamCount: Number(data.teamCount) || teams?.length || 2,
    allowRepeats: data.allowRepeats === true,
    seed, algorithm,
    method: seed ? "Seeded (replayable)" : "Secure browser randomness",
    createdAt: typeof data.createdAt === "string" && !Number.isNaN(Date.parse(data.createdAt)) ? data.createdAt : new Date().toISOString(),
  };
}

function verifyRecord(r: DecisionRecord): boolean {
  if (!r.seed) return false;
  const result = runDraw(r.choices, r, generatorFor(r.algorithm, r.seed));
  return JSON.stringify(result.selected) === JSON.stringify(r.selected);
}

function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // block spreadsheet formula injection
  return `"${text.replace(/"/g, '""')}"`;
}

function resultText(r: DecisionRecord): string {
  const head = r.title ? `${r.title}\n` : "";
  if (r.teams) return head + r.teams.map((t, i) => `Team ${i + 1}: ${t.join(", ")}`).join("\n");
  return head + r.selected.map((x, i) => `${i + 1}. ${x}`).join("\n");
}

function resultCsv(r: DecisionRecord): string {
  const rows: (string | number)[][] = r.teams
    ? [["Team", "Member"], ...r.teams.flatMap((t, i) => t.map((m) => [i + 1, m]))]
    : [["Position", "Option"], ...r.selected.map((x, i) => [i + 1, x])];
  return rows.map((row) => row.map(csvCell).join(",")).join("\r\n");
}

/* ───────────────────────────────── Component ─────────────────────────────────── */

function download(content: string, type: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const stamp = (iso: string) => iso.replace(/[:.]/g, "-");

const TEMPLATES: { name: string; title: string; text: string }[] = [
  { name: "🍽️ Dinner", title: "What's for dinner?", text: "Biryani | 3\nPizza | 2\nHome-cooked dal rice | 2\nNoodles\nSalad" },
  { name: "✅ Yes / No", title: "Should I do it?", text: "Yes\nNo" },
  { name: "🎬 Weekend", title: "Weekend plan", text: "Watch a movie\nGo for a walk\nRead a book\nVisit friends\nLearn something new" },
  { name: "👥 Team names", title: "Team split", text: "Aarav\nDiya\nKabir\nMeera\nRohan\nSara" },
];

const MODES: { id: Mode; name: string; hint: string }[] = [
  { id: "pick", name: "Pick", hint: "Draw winners" },
  { id: "rank", name: "Rank", hint: "Order everything" },
  { id: "teams", name: "Teams", hint: "Split into groups" },
];

export default function RandomDecisionMaker() {
  const [title, setTitle] = useState("");
  const [source, setSource] = useState("");
  const [mode, setMode] = useState<Mode>("pick");
  const [count, setCount] = useState("1");
  const [teamCount, setTeamCount] = useState("2");
  const [allowRepeats, setAllowRepeats] = useState(false);
  const [merge, setMerge] = useState(true);
  const [seed, setSeed] = useState("");
  const [animate, setAnimate] = useState(true);
  const [remember, setRemember] = useState(false);
  const [ready, setReady] = useState(false);
  const [record, setRecord] = useState<DecisionRecord | null>(null);
  const [history, setHistory] = useState<DecisionRecord[]>([]);
  const [rolling, setRolling] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const timer = useRef<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const parsed = useMemo(() => {
    try { return { ...parseChoices(source, merge), problem: "" }; }
    catch (e) { return { choices: [] as Choice[], merged: 0, problem: (e as Error).message }; }
  }, [source, merge]);

  const eligible = parsed.choices.filter((c) => c.weight > 0);
  const totalWeight = eligible.reduce((s, c) => s + c.weight, 0);

  function stopRolling() {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
    setRolling(null);
  }

  function invalidate() {
    stopRolling();
    setRecord(null);
    setError("");
    setStatus("");
  }

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
      if (saved && typeof saved.source === "string") {
        setSource(saved.source);
        setTitle(String(saved.title || ""));
        setRemember(true);
      }
    } catch { /* storage blocked or corrupt: start fresh */ }
    setReady(true);
    return () => { if (timer.current !== null) window.clearInterval(timer.current); };
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      if (remember) window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ title, source }));
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch { /* storage unavailable */ }
  }, [ready, remember, title, source]);

  function reset() {
    invalidate();
    setTitle(""); setSource(""); setMode("pick"); setCount("1"); setTeamCount("2");
    setAllowRepeats(false); setMerge(true); setSeed(""); setRemember(false); setHistory([]);
  }

  function publish(next: DecisionRecord) {
    setRecord(next);
    setHistory((h) => [next, ...h].slice(0, 20));
    setStatus(next.seed ? "Done. The same options, settings and seed will reproduce this result." : "Done. Drawn with secure browser randomness.");
  }

  function decide() {
    if (rolling !== null) return;
    invalidate();
    try {
      const { choices } = parseChoices(source, merge);
      const cleanSeed = seed.trim();
      const algorithm: Algorithm = cleanSeed ? "sfc32-v2" : "webcrypto";
      const settings: DrawSettings = { mode, count: Number(count), teamCount: Number(teamCount), allowRepeats: mode === "pick" && allowRepeats };
      const result = runDraw(choices, settings, generatorFor(algorithm, cleanSeed));
      const next: DecisionRecord = {
        version: 2, title: title.trim(), choices, ...settings, ...result,
        count: mode === "pick" ? settings.count : result.selected.length,
        seed: cleanSeed || null, algorithm,
        method: cleanSeed ? "Seeded (replayable)" : "Secure browser randomness",
        createdAt: new Date().toISOString(),
      };
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      const names = choices.filter((c) => c.weight > 0).map((c) => c.label);
      if (!animate || reduced || names.length < 2) return publish(next);
      let tick = 0;
      setRolling(names[0]);
      timer.current = window.setInterval(() => {
        tick++;
        if (tick >= 14) { stopRolling(); publish(next); }
        else setRolling(names[tick % names.length]); // visual only; result is already fixed
      }, 70);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The decision could not be generated.");
    }
  }

  function onShortcut(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); decide(); }
  }

  function writeChoices(list: Choice[]) {
    invalidate();
    setSource(list.map((c) => (c.weight === 1 && !c.label.includes("|") ? c.label : `${c.label} | ${c.weight}`)).join("\n"));
  }

  function setWeight(index: number, weight: number) {
    writeChoices(parsed.choices.map((c, i) => (i === index ? { ...c, weight: Number(Math.min(MAX_WEIGHT, Math.max(0, weight)).toFixed(6)) } : c)));
  }

  function removeWinners() {
    if (!record) return;
    const winners = new Set(record.selected);
    writeChoices(parsed.choices.filter((c) => !winners.has(c.label)));
    setStatus("Selected options removed. Ready for the next round.");
  }

  async function copy() {
    if (!record) return;
    try {
      await navigator.clipboard.writeText(resultText(record));
      setError(""); setStatus("Result copied.");
    } catch {
      setError("Copy was blocked by the browser. Use an export button instead.");
    }
  }

  function load(r: DecisionRecord) {
    invalidate();
    writeChoices(r.choices);
    setMerge(new Set(r.choices.map((c) => c.label.normalize("NFC").toLowerCase())).size === r.choices.length);
    setTitle(r.title); setMode(r.mode); setAllowRepeats(r.allowRepeats);
    if (r.mode === "pick") setCount(String(r.count));
    if (r.mode === "teams") setTeamCount(String(r.teamCount));
    setSeed(r.seed ?? "");
  }

  async function importFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw new Error("Replay files must be smaller than 2 MB.");
      const r = readRecord(await file.text());
      const verified = r.seed ? verifyRecord(r) : null;
      load(r);
      setRecord(r);
      if (verified === false) setError("Warning: the seed does NOT reproduce the results in this file. It may have been edited.");
      else setStatus(verified ? "Imported and verified: the seed reproduces these results." : "Imported. Secure random draws cannot be re-verified.");
      if (r.algorithm === "xorshift32-v1") setStatus((s) => s && `${s} This is an old-format file; new draws use the improved generator.`);
    } catch (err) {
      invalidate();
      setError(err instanceof Error ? err.message : "The file could not be imported.");
    }
  }

  const chance = (weight: number) => {
    if (!totalWeight || weight <= 0) return 0;
    const p = weight / totalWeight;
    const n = Number(count);
    return mode === "pick" && allowRepeats && Number.isInteger(n) && n > 1 && n <= MAX_RESULTS ? 1 - Math.pow(1 - p, n) : p;
  };
  const chanceLabel = mode === "pick" && allowRepeats && Number(count) > 1 ? "chance of appearing at least once" : "chance on the first draw";

  return (
    <ToolShell title="Random Decision Maker" onReset={reset} wide>
      <div className="rdm" onKeyDown={onShortcut}>
        <header className="rdm-hero">
          <div>
            <span className="rdm-eyebrow">DECISION STUDIO · PRO</span>
            <h2>Stop overthinking. Draw it.</h2>
            <p>Weighted picks, rankings and team splits with replayable, verifiable results.</p>
          </div>
          <div className="rdm-stats">
            <div><strong>{parsed.choices.length}</strong><span>Options</span></div>
            <div><strong>{eligible.length}</strong><span>Active</span></div>
            <div><strong>{history.length}</strong><span>Draws</span></div>
          </div>
        </header>

        <div className="rdm-tabs" role="group" aria-label="Decision mode">
          {MODES.map((m) => (
            <button key={m.id} type="button" aria-pressed={mode === m.id} onClick={() => { setMode(m.id); invalidate(); }}>
              <strong>{m.name}</strong><span>{m.hint}</span>
            </button>
          ))}
        </div>

        <div className="rdm-grid">
          <section className="rdm-card">
            <h3>Your choices</h3>
            <div className="rdm-chips">
              {TEMPLATES.map((t) => (
                <button key={t.name} type="button" onClick={() => {
                  if (source.trim() && !window.confirm("Replace your current options with this template?")) return;
                  invalidate(); setTitle(t.title); setSource(t.text);
                }}>{t.name}</button>
              ))}
            </div>
            <label className="rdm-field"><span>Question (optional)</span>
              <input value={title} maxLength={100} placeholder="What should we do today?" onChange={(e) => { setTitle(e.target.value); invalidate(); }} />
            </label>
            <label className="rdm-field"><span>One option per line. Add a weight as “Option | 3”</span>
              <textarea rows={8} value={source} placeholder={"Take a walk\nRead a book\nTry something new | 2\nSkip today | 0"} onChange={(e) => { setSource(e.target.value); invalidate(); }} />
            </label>
            {parsed.problem && <p className="rdm-note is-error">{parsed.problem}</p>}
            {parsed.merged > 0 && <p className="rdm-note">{parsed.merged} duplicate line(s) merged; their weights were added.</p>}

            <div className="rdm-fields">
              {mode === "pick" && <label className="rdm-field"><span>Results to draw</span><input type="number" inputMode="numeric" min={1} max={MAX_RESULTS} value={count} onChange={(e) => { setCount(e.target.value); invalidate(); }} /></label>}
              {mode === "teams" && <label className="rdm-field"><span>Number of teams</span><input type="number" inputMode="numeric" min={2} max={Math.max(2, eligible.length)} value={teamCount} onChange={(e) => { setTeamCount(e.target.value); invalidate(); }} /></label>}
              <label className="rdm-field"><span>Replay seed (optional)</span>
                <input value={seed} maxLength={100} placeholder="Blank = secure random" onChange={(e) => { setSeed(e.target.value); invalidate(); }} />
              </label>
            </div>
            {mode === "teams" && <p className="rdm-note">Teams are balanced in size. Weights are ignored, except 0 which excludes.</p>}
            {seed.trim() && <p className="rdm-note">Seeded draws are reproducible, not cryptographically secure.</p>}

            <div className="rdm-checks">
              {mode === "pick" && <label><input type="checkbox" checked={allowRepeats} onChange={(e) => { setAllowRepeats(e.target.checked); invalidate(); }} /> Allow repeats</label>}
              <label><input type="checkbox" checked={merge} onChange={(e) => { setMerge(e.target.checked); invalidate(); }} /> Merge duplicates</label>
              <label><input type="checkbox" checked={animate} onChange={(e) => setAnimate(e.target.checked)} /> Animation</label>
              <label><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember list on this device</label>
            </div>
            <button type="button" className="rdm-primary" onClick={decide} disabled={rolling !== null || !eligible.length}>
              {rolling !== null ? "Drawing…" : mode === "teams" ? "Create teams" : mode === "rank" ? "Rank my options" : "Make a decision"}
            </button>
            <p className="rdm-hint">Shortcut: Ctrl / ⌘ + Enter</p>
          </section>

          <div className="rdm-column">
            <section className="rdm-card rdm-result">
              <h3>{record?.title || "Result"}</h3>
              {rolling !== null ? (
                <div className="rdm-rolling" aria-hidden="true">{rolling}</div>
              ) : record ? (
                <div aria-live="polite">
                  {record.teams ? (
                    <div className="rdm-teams">{record.teams.map((team, i) => <div key={i}><h4>Team {i + 1}</h4><ul>{team.map((m, j) => <li key={j}>{m}</li>)}</ul></div>)}</div>
                  ) : record.mode === "pick" && record.selected.length === 1 ? (
                    <div className="rdm-winner"><span>🎉 Your pick</span><strong>{record.selected[0]}</strong></div>
                  ) : (
                    <ol className="rdm-list">{record.selected.map((x, i) => <li key={i}><span>{i + 1}</span><strong>{x}</strong></li>)}</ol>
                  )}
                  <p className="rdm-hint">{record.method}{record.seed ? ` · Seed: ${record.seed}` : ""}</p>
                  <div className="rdm-actions">
                    <button type="button" onClick={copy}>Copy</button>
                    <button type="button" onClick={() => download(resultCsv(record), "text/csv;charset=utf-8", `decision-${stamp(record.createdAt)}.csv`)}>CSV</button>
                    <button type="button" onClick={() => download(JSON.stringify(record.algorithm === "xorshift32-v1" ? { ...record, version: 1 } : record, null, 2), "application/json", `decision-${stamp(record.createdAt)}.json`)}>Replay file</button>
                    {record.mode === "pick" && <button type="button" onClick={removeWinners}>Remove winners</button>}
                  </div>
                </div>
              ) : <div className="rdm-empty"><span>🎲</span><p>Your result will appear here.</p></div>}
              <div className="rdm-actions">
                <button type="button" onClick={() => fileInput.current?.click()}>Import replay file</button>
                <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={importFile} />
              </div>
              {(error || status) && <p className={`rdm-note${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
            </section>

            {parsed.choices.length > 0 && (
              <section className="rdm-card">
                <h3>{mode === "teams" ? "Participants" : "Odds & weights"}</h3>
                {mode !== "teams" && <p className="rdm-hint">Percentages show the {chanceLabel}.</p>}
                <ul className="rdm-odds">
                  {parsed.choices.map((c, i) => (
                    <li key={`${i}-${c.label}`} className={c.weight > 0 ? "" : "is-off"}>
                      <div className="rdm-odds-row">
                        <span className="rdm-name">{c.label}</span>
                        {mode !== "teams" && <b>{(chance(c.weight) * 100).toFixed(1)}%</b>}
                        {mode !== "teams" && <>
                          <button type="button" aria-label={`Lower weight of ${c.label}`} disabled={c.weight <= 0} onClick={() => setWeight(i, c.weight - 1)}>−</button>
                          <em>{c.weight}</em>
                          <button type="button" aria-label={`Raise weight of ${c.label}`} disabled={c.weight >= MAX_WEIGHT} onClick={() => setWeight(i, c.weight + 1)}>+</button>
                        </>}
                        <button type="button" aria-label={`Remove ${c.label}`} onClick={() => writeChoices(parsed.choices.filter((_, j) => j !== i))}>×</button>
                      </div>
                      {mode !== "teams" && <div className="rdm-bar"><i style={{ width: `${chance(c.weight) * 100}%` }} /></div>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </div>

        {history.length > 0 && (
          <section className="rdm-card">
            <div className="rdm-heading"><h3>Recent draws</h3><div className="rdm-actions"><button type="button" onClick={() => setHistory([])}>Clear</button></div></div>
            <ul className="rdm-history">
              {history.map((h, i) => (
                <li key={`${h.createdAt}-${i}`}>
                  <time dateTime={h.createdAt}>{new Date(h.createdAt).toLocaleTimeString()}</time>
                  <span>{h.teams ? h.teams.map((t) => t.join(", ")).join("  /  ") : h.selected.join(", ")}</span>
                  <small>{h.mode} · {h.seed ? "seeded" : "secure"}</small>
                  <div className="rdm-actions"><button type="button" onClick={() => { load(h); setRecord(h); }}>Restore</button></div>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="rdm-hint rdm-privacy">🔒 Runs locally in your browser. Nothing is uploaded.</p>
      </div>

      {/* Global with an .rdm prefix, so styles apply reliably without leaking. */}
      <style jsx global>{`
        .rdm{--ink:#172033;--soft:#667085;--line:#e6e9f0;--brand:#e4572e;display:grid;gap:16px;color:var(--ink)}
        .rdm *{box-sizing:border-box}
        .rdm h2,.rdm h3,.rdm h4,.rdm p{margin:0}
        .rdm h3{font-size:15px;margin-bottom:12px;overflow-wrap:anywhere}
        .rdm-hero{display:flex;justify-content:space-between;align-items:center;gap:20px;flex-wrap:wrap;padding:24px;border-radius:20px;color:#fff;background:radial-gradient(circle at 90% 0,#ff8a5c 0,transparent 45%),linear-gradient(135deg,#141b2d,#2b2250)}
        .rdm-hero h2{color:#fff;font-size:clamp(20px,3vw,28px);margin:6px 0}
        .rdm-hero p{color:#d5d8e6;font-size:13px}
        .rdm-eyebrow{font-size:10px;font-weight:800;letter-spacing:.14em;color:#ffb497}
        .rdm-stats{display:flex;gap:8px}
        .rdm-stats div{min-width:72px;padding:10px;text-align:center;border-radius:12px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.14)}
        .rdm-stats strong{display:block;font-size:20px}
        .rdm-stats span{font-size:10px;color:#d5d8e6}
        .rdm-tabs{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:6px;border-radius:16px;background:#eef0f5}
        .rdm-tabs button{border:0;background:transparent;border-radius:11px;padding:9px;cursor:pointer;color:var(--soft)}
        .rdm-tabs button[aria-pressed="true"]{background:#fff;color:var(--ink);box-shadow:0 3px 12px rgba(23,32,51,.1)}
        .rdm-tabs strong{display:block;font-size:13px}
        .rdm-tabs span{font-size:10px}
        .rdm-grid{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr);gap:16px;align-items:start}
        .rdm-column{display:grid;gap:16px;min-width:0}
        .rdm-card{min-width:0;padding:18px;border:1px solid var(--line);border-radius:18px;background:#fff;box-shadow:0 8px 28px rgba(23,32,51,.05)}
        .rdm button{font-family:inherit}
        .rdm button:focus-visible,.rdm input:focus-visible,.rdm textarea:focus-visible{outline:3px solid rgba(228,87,46,.4);outline-offset:1px}
        .rdm button:disabled{opacity:.45;cursor:not-allowed}
        .rdm-chips,.rdm-actions{display:flex;gap:7px;flex-wrap:wrap}
        .rdm-chips{margin-bottom:12px}
        .rdm-chips button,.rdm-actions button{border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:999px;padding:7px 12px;font-size:11px;font-weight:700;cursor:pointer}
        .rdm-chips button:hover,.rdm-actions button:hover:not(:disabled){border-color:var(--brand);color:var(--brand)}
        .rdm-field{display:grid;gap:6px;margin-bottom:12px;min-width:0}
        .rdm-field span{font-size:11px;font-weight:700;color:var(--soft)}
        .rdm-field input,.rdm-field textarea{width:100%;padding:11px 12px;border:1px solid #d9dde7;border-radius:11px;background:#fbfcfe;color:var(--ink);font:inherit;font-size:14px}
        .rdm-field textarea{resize:vertical;line-height:1.6}
        .rdm-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
        .rdm-checks{display:flex;flex-wrap:wrap;gap:10px 16px;margin:12px 0;font-size:12px}
        .rdm-checks label{display:flex;align-items:center;gap:6px;cursor:pointer}
        .rdm-checks input{accent-color:var(--brand)}
        .rdm-primary{width:100%;border:0;border-radius:13px;padding:14px;color:#fff;font-size:15px;font-weight:800;cursor:pointer;background:linear-gradient(135deg,#ff7a45,#d9411e);box-shadow:0 10px 24px rgba(228,87,46,.3)}
        .rdm-primary:hover:not(:disabled){filter:brightness(1.06)}
        .rdm-hint{font-size:11px;color:var(--soft);margin-top:8px!important}
        .rdm-note{margin:8px 0!important;padding:9px 11px;border-radius:10px;font-size:12px;background:#eef6ff;color:#1d4f82}
        .rdm-note.is-error{background:#fff0f0;color:#a61b1b}
        .rdm-empty,.rdm-rolling,.rdm-winner{display:grid;place-items:center;align-content:center;gap:8px;min-height:160px;padding:18px;text-align:center;border-radius:15px;overflow-wrap:anywhere}
        .rdm-empty{border:1px dashed #d9dde7;color:var(--soft);font-size:12px}
        .rdm-empty span{font-size:34px}
        .rdm-rolling{background:#141b2d;color:#fff;font-size:22px;font-weight:800}
        .rdm-winner{background:linear-gradient(135deg,#fff4ee,#fff9e8);border:1px solid #ffd7c4;animation:rdm-pop .35s ease-out}
        .rdm-winner span{font-size:11px;font-weight:800;color:#a84424}
        .rdm-winner strong{font-size:28px;max-width:100%}
        .rdm-result .rdm-actions{margin-top:12px}
        .rdm-list,.rdm-odds,.rdm-history,.rdm-teams ul{list-style:none;margin:0;padding:0}
        .rdm-list{display:grid;gap:7px;max-height:380px;overflow:auto}
        .rdm-list li{display:flex;align-items:center;gap:10px;padding:10px;border:1px solid var(--line);border-radius:11px}
        .rdm-list li span{flex:none;display:grid;place-items:center;width:28px;height:28px;border-radius:50%;background:#fff1e9;color:#a84424;font-size:11px;font-weight:800}
        .rdm-list strong{min-width:0;overflow-wrap:anywhere}
        .rdm-teams{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:9px;max-height:380px;overflow:auto}
        .rdm-teams>div{padding:12px;border-radius:12px;background:#f6f4ff;border:1px solid #e4defc;overflow-wrap:anywhere}
        .rdm-teams h4{font-size:12px;color:#5b45b0;margin-bottom:7px}
        .rdm-teams li{font-size:13px;padding:3px 0}
        .rdm-odds{display:grid;gap:11px;max-height:340px;overflow:auto;margin-top:10px}
        .rdm-odds li.is-off{opacity:.5}
        .rdm-odds-row{display:flex;align-items:center;gap:7px;font-size:12px}
        .rdm-name{flex:1;min-width:0;overflow-wrap:anywhere;font-weight:600}
        .rdm-odds b{font-size:11px;min-width:44px;text-align:right}
        .rdm-odds em{font-style:normal;min-width:22px;text-align:center}
        .rdm-odds button{flex:none;width:26px;height:26px;border-radius:8px;border:1px solid var(--line);background:#fff;color:var(--ink);cursor:pointer}
        .rdm-bar{height:5px;margin-top:5px;border-radius:9px;background:#eef0f5;overflow:hidden}
        .rdm-bar i{display:block;height:100%;background:linear-gradient(90deg,#ff7a45,#7c5ce7);transition:width .25s}
        .rdm-heading{display:flex;justify-content:space-between;align-items:start;gap:10px}
        .rdm-history{max-height:320px;overflow:auto}
        .rdm-history li{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:9px 0;border-top:1px solid var(--line);font-size:12px}
        .rdm-history time,.rdm-history small{color:var(--soft);font-size:10px}
        .rdm-history li>span{flex:1;min-width:140px;font-weight:600;overflow-wrap:anywhere}
        .rdm-privacy{text-align:center}
        @keyframes rdm-pop{from{transform:scale(.94);opacity:0}to{transform:scale(1);opacity:1}}
        @media(max-width:760px){.rdm-grid{grid-template-columns:minmax(0,1fr)}.rdm-hero{padding:18px}}
        @media(prefers-reduced-motion:reduce){.rdm *{animation:none!important;transition:none!important}}
      `}</style>
    </ToolShell>
  );
}