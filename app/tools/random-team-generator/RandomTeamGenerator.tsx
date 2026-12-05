"use client";

import { useEffect, useMemo, useState, type KeyboardEvent } from "react";
import ToolShell from "../ToolShell";

/* ───────────────────────────── Engine (pure logic) ───────────────────────────── */

type Person = { name: string; skill: number | null };
type Mode = "count" | "size";
type Options = {
  mode: Mode;
  target: number;
  exact: boolean;
  balance: boolean;
  together: string;
  apart: string;
  captains: string;
};
type Member = { id: number; name: string; skill: number; captain: boolean };
type Run = { teams: Member[][]; unassigned: Member[]; names: string[]; seed: string; edited: boolean; balanced: boolean; createdAt: string };
type Random = (max: number) => number;

const MAX_PEOPLE = 500;
const MAX_SKILL = 100;
const STORAGE_KEY = "random-team-generator:v2";

function secureInt(max: number): number {
  if (!globalThis.crypto?.getRandomValues) throw new Error("Secure random numbers are unavailable in this browser.");
  const limit = Math.floor(0x100000000 / max) * max;
  const value = new Uint32Array(1);
  do globalThis.crypto.getRandomValues(value); while (value[0] >= limit);
  return value[0] % max;
}

/** Deterministic generator for replay seeds (cyrb128 hash + sfc32). Not cryptographic. */
function seededInt(seed: string): Random {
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
  let a = h1 >>> 0, b = (h2 ^ h1) >>> 0, c = (h3 ^ h1) >>> 0, d = (h4 ^ h1) >>> 0;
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
  return (max) => Math.floor(next() * max);
}

function shuffle<T>(values: T[], random: Random): T[] {
  const result = values.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

const keyOf = (name: string) => name.trim().normalize("NFC").toLowerCase();

function parsePeople(source: string): Person[] {
  const people: Person[] = [];
  source.split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return;
    const split = line.lastIndexOf("|");
    const name = (split < 0 ? line : line.slice(0, split)).trim();
    const raw = split < 0 ? "" : line.slice(split + 1).trim();
    if (!name) throw new Error(`Line ${index + 1}: add a name before the “|”.`);
    let skill: number | null = null;
    if (split >= 0) {
      skill = /^\d+(\.\d+)?$/.test(raw) ? Number(raw) : Number.NaN;
      if (!(skill <= MAX_SKILL)) throw new Error(`Line ${index + 1}: the skill after “|” must be a number from 0 to ${MAX_SKILL}.`);
    }
    people.push({ name, skill });
  });
  if (people.length > MAX_PEOPLE) throw new Error(`Enter no more than ${MAX_PEOPLE} participants at a time.`);
  return people;
}

function planSizes(total: number, o: Pick<Options, "mode" | "target" | "exact">): { sizes: number[]; bench: number } {
  if (total < 2) throw new Error("Enter at least two people, one per line.");
  if (!Number.isInteger(o.target) || o.target < 2) throw new Error("Choose a whole number of 2 or more.");
  if (o.target > total) {
    throw new Error(o.mode === "count"
      ? `You have ${total} participants, so you can create no more than ${total} teams.`
      : `Team size cannot exceed the ${total} participants you entered.`);
  }
  if (o.mode === "size" && o.exact) return { sizes: Array(Math.floor(total / o.target)).fill(o.target), bench: total % o.target };
  const count = o.mode === "count" ? o.target : Math.ceil(total / o.target);
  return { sizes: Array.from({ length: count }, (_, i) => Math.floor(total / count) + (i < total % count ? 1 : 0)), bench: 0 };
}

/** Turns "A, B" lines into lists of participant ids. */
function parseGroups(text: string, people: Person[], label: string): number[][] {
  const lookup = new Map<string, number[]>();
  people.forEach((p, i) => lookup.set(keyOf(p.name), [...(lookup.get(keyOf(p.name)) ?? []), i]));
  const find = (name: string) => {
    const ids = lookup.get(keyOf(name));
    if (!ids) throw new Error(`${label}: “${name.trim()}” is not in the participant list.`);
    if (ids.length > 1) throw new Error(`${label}: “${name.trim()}” appears more than once. Give each a unique name.`);
    return ids[0];
  };
  return text.split(/\r?\n/).filter((l) => l.trim()).map((line) => Array.from(new Set(line.split(",").filter((n) => n.trim()).map(find))));
}

function generateTeams(people: Person[], o: Options, random: Random): { teams: Member[][]; unassigned: Member[] } {
  const { sizes, bench } = planSizes(people.length, o);
  const rated = people.filter((p) => p.skill !== null);
  const fallback = rated.length ? rated.reduce((s, p) => s + (p.skill as number), 0) / rated.length : 1;
  const captainIds = o.captains.split(/\r?\n/).filter((l) => l.trim()).map((line) => parseGroups(line.replace(/,/g, "\n"), people, "Captains")).flat(2);
  const captains = new Set(captainIds);
  if (captains.size > sizes.length) throw new Error(`There are ${captains.size} captains but only ${sizes.length} teams.`);
  const members: Member[] = people.map((p, id) => ({ id, name: p.name, skill: p.skill ?? fallback, captain: captains.has(id) }));

  // "Keep together" lines are merged into units with union-find.
  const parent = people.map((_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  parseGroups(o.together, people, "Keep together").forEach((g) => g.slice(1).forEach((id) => { parent[root(id)] = root(g[0]); }));

  const enemies = people.map(() => new Set<number>());
  const separate = (ids: number[]) => ids.forEach((a) => ids.forEach((b) => {
    if (a === b) return;
    if (root(a) === root(b)) throw new Error(`Rules conflict: ${people[a].name} and ${people[b].name} must be both together and apart.`);
    enemies[a].add(b);
  }));
  parseGroups(o.apart, people, "Keep apart").forEach(separate);
  separate(Array.from(captains));

  const grouped = new Map<number, number[]>();
  people.forEach((_, i) => grouped.set(root(i), [...(grouped.get(root(i)) ?? []), i]));
  const units = Array.from(grouped.values());
  const capacity = bench ? [...sizes, bench] : sizes;
  const benchIndex = bench ? sizes.length : -1;
  const constrained = units.length < people.length || enemies.some((e) => e.size > 0);

  function place(): number[][] | null {
    const order = shuffle(units, random).sort((a, b) => b.length - a.length);
    const bins: number[][] = capacity.map(() => []);
    let steps = 0;
    const fits = (unit: number[], b: number) =>
      bins[b].length + unit.length <= capacity[b] && (b === benchIndex || !unit.some((id) => bins[b].some((other) => enemies[id].has(other))));
    function solve(n: number): boolean {
      if (n === order.length) return true;
      if (++steps > 20000) return false;
      const unit = order[n];
      // Weight each bin by free seats so unconstrained people land uniformly.
      const seats = capacity.flatMap((size, b) => Array(size - bins[b].length).fill(b) as number[]);
      for (const b of Array.from(new Set(shuffle(seats, random)))) {
        if (!fits(unit, b)) continue;
        bins[b].push(...unit);
        if (solve(n + 1)) return true;
        bins[b].splice(bins[b].length - unit.length, unit.length);
      }
      return false;
    }
    return solve(0) ? bins : null;
  }

  const average = members.reduce((s, m) => s + m.skill, 0) / members.length;
  const gap = (ids: number[]) => ids.reduce((s, id) => s + members[id].skill - average, 0);
  const cost = (bins: number[][]) => sizes.reduce((s, size, b) => s + (gap(bins[b]) / size) ** 2, 0);

  /** Swaps equal-sized units between teams while that evens out average skill. */
  function improve(bins: number[][]) {
    const where = (unit: number[]) => bins.findIndex((bin) => bin.includes(unit[0]));
    for (let i = 0; i < 4000; i++) {
      const u = units[random(units.length)], v = units[random(units.length)];
      const a = where(u), b = where(v);
      if (a === b || a === benchIndex || b === benchIndex || u.length !== v.length) continue;
      const nextA = [...bins[a].filter((id) => !u.includes(id)), ...v];
      const nextB = [...bins[b].filter((id) => !v.includes(id)), ...u];
      const clash = (unit: number[], bin: number[]) => unit.some((id) => bin.some((x) => enemies[id].has(x)));
      if (clash(v, nextA) || clash(u, nextB)) continue;
      const before = (gap(bins[a]) / sizes[a]) ** 2 + (gap(bins[b]) / sizes[b]) ** 2;
      const after = (gap(nextA) / sizes[a]) ** 2 + (gap(nextB) / sizes[b]) ** 2;
      if (after < before - 1e-9) { bins[a] = nextA; bins[b] = nextB; }
    }
  }

  let best: number[][] | null = null;
  if (!constrained && !o.balance) {
    const deck = shuffle(members.map((m) => m.id), random);
    let at = 0;
    best = capacity.map((size) => deck.slice(at, (at += size)));
  } else {
    const attempts = o.balance ? 12 : 30;
    for (let i = 0; i < attempts; i++) {
      const bins = place();
      if (!bins) continue;
      if (o.balance) improve(bins);
      if (!best || cost(bins) < cost(best)) best = bins;
      if (!o.balance) break;
    }
  }
  if (!best) throw new Error("No arrangement satisfies these rules. Try more teams, fewer rules or a different team size.");

  const toMembers = (ids: number[]) => shuffle(ids, random).map((id) => members[id]).sort((a, b) => Number(b.captain) - Number(a.captain));
  return { teams: sizes.map((_, b) => toMembers(best![b])), unassigned: benchIndex >= 0 ? toMembers(best[benchIndex]) : [] };
}

function csvCell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // block spreadsheet formula injection
  return `"${text.replace(/"/g, '""')}"`;
}

const teamName = (run: Run, i: number) => run.names[i]?.trim() || `Team ${i + 1}`;
const averageSkill = (team: Member[]) => (team.length ? team.reduce((s, m) => s + m.skill, 0) / team.length : 0);

function toText(run: Run): string {
  const blocks = run.teams.map((t, i) => `${teamName(run, i)} (${t.length})\n${t.map((m) => `• ${m.name}${m.captain ? " (C)" : ""}`).join("\n")}`);
  if (run.unassigned.length) blocks.push(`Unassigned\n${run.unassigned.map((m) => `• ${m.name}`).join("\n")}`);
  return blocks.join("\n\n");
}

function toCsv(run: Run): string {
  const row = (team: string, m: Member) => [team, m.name, m.captain ? "Yes" : "", run.balanced ? Number(m.skill.toFixed(2)) : ""];
  const rows = [
    ["Team", "Participant", "Captain", "Skill"],
    ...run.teams.flatMap((t, i) => t.map((m) => row(teamName(run, i), m))),
    ...run.unassigned.map((m) => row("Unassigned", m)),
  ];
  return "﻿" + rows.map((r) => r.map(csvCell).join(",")).join("\r\n");
}

/* ───────────────────────────────── Component ─────────────────────────────────── */

const THEMES: Record<string, string[]> = {
  Numbers: [],
  Animals: ["Tigers", "Falcons", "Wolves", "Panthers", "Sharks", "Eagles", "Cobras", "Bulls"],
  Colours: ["Red", "Blue", "Green", "Gold", "Purple", "Orange", "Teal", "Silver"],
  Space: ["Orion", "Nova", "Comets", "Nebula", "Pulsars", "Titans", "Apollo", "Quasars"],
};
const COLORS = ["#e4572e", "#5b5bd6", "#12936f", "#c2860b", "#b93d8f", "#1677b8"];
const SAMPLE = "Aarav | 8\nDiya | 7\nKabir | 6\nMeera | 9\nRohan | 4\nSara | 5\nIshaan | 7\nAnaya | 6\nVivaan | 3\nZoya | 8";
const DEFAULTS: Options = { mode: "count", target: 2, exact: false, balance: false, together: "", apart: "", captains: "" };

export default function RandomTeamGenerator() {
  const [source, setSource] = useState("");
  const [options, setOptions] = useState<Options>(DEFAULTS);
  const [countText, setCountText] = useState("2");
  const [sizeText, setSizeText] = useState("4");
  const [seed, setSeed] = useState("");
  const [theme, setTheme] = useState("Numbers");
  const [remember, setRemember] = useState(false);
  const [ready, setReady] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [history, setHistory] = useState<Run[]>([]);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const target = Number(options.mode === "count" ? countText : sizeText);

  const info = useMemo(() => {
    try {
      const people = parsePeople(source);
      const names = people.map((p) => keyOf(p.name));
      return { people, duplicates: names.length - new Set(names).size, problem: "" };
    } catch (e) {
      return { people: [] as Person[], duplicates: 0, problem: (e as Error).message };
    }
  }, [source]);

  const preview = useMemo(() => {
    try {
      const { sizes, bench } = planSizes(info.people.length, { mode: options.mode, exact: options.exact, target });
      const low = Math.min(...sizes), high = Math.max(...sizes);
      return `${sizes.length} team${sizes.length === 1 ? "" : "s"} of ${low === high ? low : `${low}–${high}`}${bench ? ` · ${bench} unassigned` : ""}`;
    } catch { return ""; }
  }, [info.people.length, options.mode, options.exact, target]);

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
      if (saved && typeof saved.source === "string") {
        setSource(saved.source);
        setOptions((o) => ({ ...o, together: String(saved.together || ""), apart: String(saved.apart || ""), captains: String(saved.captains || "") }));
        setRemember(true);
      }
    } catch { /* storage blocked or corrupt */ }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      const { together, apart, captains } = options;
      if (remember) window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ source, together, apart, captains }));
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch { /* storage unavailable */ }
  }, [ready, remember, source, options]);

  function invalidate() { setRun(null); setError(""); setStatus(""); }
  function change(patch: Partial<Options>) { setOptions((o) => ({ ...o, ...patch })); invalidate(); }

  function reset() {
    invalidate();
    setSource(""); setOptions(DEFAULTS); setCountText("2"); setSizeText("4"); setSeed("");
    setTheme("Numbers"); setRemember(false); setHistory([]);
  }

  function createTeams() {
    invalidate();
    try {
      const people = parsePeople(source);
      const cleanSeed = seed.trim();
      const result = generateTeams(people, { ...options, target }, cleanSeed ? seededInt(cleanSeed) : secureInt);
      const pool = THEMES[theme];
      const names = result.teams.map((_, i) => (pool.length ? `${pool[i % pool.length]}${i >= pool.length ? ` ${Math.floor(i / pool.length) + 1}` : ""}` : `Team ${i + 1}`));
      const next: Run = { ...result, names, seed: cleanSeed, edited: false, balanced: options.balance, createdAt: new Date().toISOString() };
      setRun(next);
      setHistory((h) => [next, ...h].slice(0, 10));
      setStatus(`${people.length - next.unassigned.length} participants placed in ${next.teams.length} team${next.teams.length === 1 ? "" : "s"}.${next.unassigned.length ? ` ${next.unassigned.length} left unassigned.` : ""}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Teams could not be generated.");
    }
  }

  /** Manual move. Index -1 means the unassigned list. */
  function move(id: number, to: number) {
    if (!run) return;
    const all = [...run.teams.flat(), ...run.unassigned];
    const person = all.find((m) => m.id === id);
    if (!person) return;
    const without = (list: Member[]) => list.filter((m) => m.id !== id);
    setRun({
      ...run,
      edited: true,
      teams: run.teams.map((t, i) => (i === to ? [...without(t), person] : without(t))),
      unassigned: to === -1 ? [...without(run.unassigned), person] : without(run.unassigned),
    });
    setError("");
    setStatus("Moved. Manual changes can override your team rules.");
  }

  async function copy() {
    if (!run) return;
    try { await navigator.clipboard.writeText(toText(run)); setError(""); setStatus("Teams copied."); }
    catch { setError("Copy was blocked by the browser. Use Export CSV instead."); }
  }

  function exportCsv() {
    if (!run) return;
    const url = URL.createObjectURL(new Blob([toCsv(run)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "random-teams.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function onShortcut(e: KeyboardEvent) {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); createTeams(); }
  }

  const moveMenu = (m: Member, from: number) => run && (
    <select aria-label={`Move ${m.name}`} value={from} onChange={(e) => move(m.id, Number(e.target.value))}>
      {run.teams.map((_, i) => <option key={i} value={i}>{teamName(run, i)}</option>)}
      <option value={-1}>Unassigned</option>
    </select>
  );

  const spread = run && run.balanced
    ? (() => { const a = run.teams.filter((t) => t.length).map(averageSkill); return a.length > 1 ? Math.max(...a) - Math.min(...a) : 0; })()
    : null;

  return (
    <ToolShell title="Random Team Generator" onReset={reset} wide>
      <div className="rtg" onKeyDown={onShortcut}>
        <header className="rtg-hero">
          <div>
            <span className="rtg-eyebrow">TEAM STUDIO · PRO</span>
            <h2>Fair teams in one click.</h2>
            <p>Random or skill-balanced splits with captains, pairing rules and manual fine-tuning.</p>
          </div>
          <div className="rtg-stats">
            <div><strong>{info.people.length}</strong><span>People</span></div>
            <div><strong>{run ? run.teams.length : "–"}</strong><span>Teams</span></div>
          </div>
        </header>

        <div className="rtg-grid">
          <section className="rtg-card">
            <div className="rtg-heading">
              <h3>Team setup</h3>
              <button type="button" className="rtg-pill" onClick={() => {
                if (source.trim() && !window.confirm("Replace your current list with sample names?")) return;
                setSource(SAMPLE); change({ together: "", apart: "", captains: "" });
              }}>Load sample</button>
            </div>
            <label className="rtg-field"><span>Participants, one per line ({info.people.length}/{MAX_PEOPLE}). Optional skill: “Name | 8”</span>
              <textarea rows={9} value={source} placeholder={"Alex | 8\nJordan | 5\nSam\nTaylor"} onChange={(e) => { setSource(e.target.value); invalidate(); }} />
            </label>
            {info.problem && <p className="rtg-note is-error">{info.problem}</p>}
            {info.duplicates > 0 && <p className="rtg-note">{info.duplicates} repeated name(s) are kept as separate people.</p>}

            <div className="rtg-tabs" role="group" aria-label="Team sizing mode">
              <button type="button" aria-pressed={options.mode === "count"} onClick={() => change({ mode: "count" })}>Number of teams</button>
              <button type="button" aria-pressed={options.mode === "size"} onClick={() => change({ mode: "size" })}>People per team</button>
            </div>
            <div className="rtg-two">
              <label className="rtg-field"><span>{options.mode === "count" ? "Teams to create" : options.exact ? "People per team" : "Maximum people per team"}</span>
                <input type="number" inputMode="numeric" min={2} max={Math.max(2, info.people.length)} value={options.mode === "count" ? countText : sizeText}
                  onChange={(e) => { (options.mode === "count" ? setCountText : setSizeText)(e.target.value); invalidate(); }} />
              </label>
              <label className="rtg-field"><span>Team names</span>
                <select value={theme} onChange={(e) => { setTheme(e.target.value); invalidate(); }}>{Object.keys(THEMES).map((t) => <option key={t}>{t}</option>)}</select>
              </label>
            </div>
            {preview && <p className="rtg-note">Plan: {preview}</p>}

            <div className="rtg-checks">
              <label><input type="checkbox" checked={options.balance} onChange={(e) => change({ balance: e.target.checked })} /> Balance by skill</label>
              {options.mode === "size" && <label><input type="checkbox" checked={options.exact} onChange={(e) => change({ exact: e.target.checked })} /> Full-size teams only</label>}
              <label><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember on this device</label>
            </div>
            {options.balance && <p className="rtg-hint">Evens out average skill. People without a rating get the average of those rated.</p>}

            <details className="rtg-advanced">
              <summary>Advanced rules</summary>
              <label className="rtg-field"><span>Captains (one per line, each in a different team)</span>
                <textarea rows={2} value={options.captains} onChange={(e) => change({ captains: e.target.value })} />
              </label>
              <label className="rtg-field"><span>Keep together (comma-separated, one group per line)</span>
                <textarea rows={2} value={options.together} placeholder="Alex, Sam" onChange={(e) => change({ together: e.target.value })} />
              </label>
              <label className="rtg-field"><span>Keep apart (comma-separated, one group per line)</span>
                <textarea rows={2} value={options.apart} placeholder="Jordan, Taylor" onChange={(e) => change({ apart: e.target.value })} />
              </label>
              <label className="rtg-field"><span>Replay seed (optional)</span>
                <input value={seed} maxLength={100} placeholder="Blank = secure random" onChange={(e) => { setSeed(e.target.value); invalidate(); }} />
              </label>
              <p className="rtg-hint">The same seed, list and settings recreate the same teams. Seeded draws are not cryptographically secure.</p>
            </details>

            <button type="button" className="rtg-primary" onClick={createTeams} disabled={info.people.length < 2}>{run ? "Reshuffle teams" : "Shuffle into teams"}</button>
            <p className="rtg-hint">Shortcut: Ctrl / ⌘ + Enter</p>
          </section>

          <section className="rtg-card">
            <div className="rtg-heading">
              <h3>Team assignments</h3>
              {run && <div className="rtg-actions"><button type="button" className="rtg-pill" onClick={copy}>Copy</button><button type="button" className="rtg-pill" onClick={exportCsv}>Export CSV</button><button type="button" className="rtg-pill" onClick={() => window.print()}>Print</button></div>}
            </div>
            {(error || status) && <p className={`rtg-note${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
            {run ? (
              <div className="rtg-print">
                <p className="rtg-hint">{run.seed ? `Seed: ${run.seed}` : "Secure random"}{run.edited ? " · edited manually" : ""}{spread !== null ? ` · skill gap between teams: ${spread.toFixed(2)}` : ""}</p>
                <div className="rtg-teams">
                  {run.teams.map((team, i) => (
                    <article key={i} style={{ borderTopColor: COLORS[i % COLORS.length] }}>
                      <div className="rtg-team-head">
                        <input aria-label={`Name of team ${i + 1}`} value={run.names[i]} maxLength={40} onChange={(e) => setRun({ ...run, names: run.names.map((n, j) => (j === i ? e.target.value : n)) })} />
                        <b>{team.length}</b>
                      </div>
                      {run.balanced && <small>Average skill {averageSkill(team).toFixed(2)}</small>}
                      <ul>{team.map((m) => <li key={m.id}><span>{m.captain && <i title="Captain">👑 </i>}{m.name}{run.balanced && <em> {Number(m.skill.toFixed(1))}</em>}</span>{moveMenu(m, i)}</li>)}</ul>
                    </article>
                  ))}
                  {run.unassigned.length > 0 && (
                    <article className="is-bench">
                      <div className="rtg-team-head"><strong>Unassigned</strong><b>{run.unassigned.length}</b></div>
                      <ul>{run.unassigned.map((m) => <li key={m.id}><span>{m.name}</span>{moveMenu(m, -1)}</li>)}</ul>
                    </article>
                  )}
                </div>
              </div>
            ) : <div className="rtg-empty"><span>👥</span><p>Your teams will appear here.</p></div>}
          </section>
        </div>

        {history.length > 0 && (
          <section className="rtg-card">
            <div className="rtg-heading"><h3>Recent shuffles</h3><button type="button" className="rtg-pill" onClick={() => setHistory([])}>Clear</button></div>
            <ul className="rtg-history">
              {history.map((h, i) => (
                <li key={`${h.createdAt}-${i}`}>
                  <span>{new Date(h.createdAt).toLocaleTimeString()} · {h.teams.length} teams · {h.seed ? "seeded" : "secure"}</span>
                  <button type="button" className="rtg-pill" onClick={() => { setRun(h); setError(""); setStatus("Earlier shuffle restored."); }}>View</button>
                </li>
              ))}
            </ul>
          </section>
        )}
        <p className="rtg-hint rtg-privacy">🔒 Names stay in your browser. Nothing is uploaded.</p>
      </div>

      <style jsx global>{`
        .rtg{--ink:#172033;--soft:#667085;--line:#e6e9f0;--brand:#e4572e;display:grid;gap:16px;color:var(--ink)}
        .rtg *{box-sizing:border-box}
        .rtg h2,.rtg h3,.rtg p{margin:0}
        .rtg h3{font-size:15px}
        .rtg-hero{display:flex;justify-content:space-between;align-items:center;gap:20px;flex-wrap:wrap;padding:24px;border-radius:20px;color:#fff;background:radial-gradient(circle at 90% 0,#7c5ce7 0,transparent 50%),linear-gradient(135deg,#101828,#1d2a52)}
        .rtg-hero h2{color:#fff;font-size:clamp(20px,3vw,28px);margin:6px 0}
        .rtg-hero p{color:#d5d8e6;font-size:13px}
        .rtg-eyebrow{font-size:10px;font-weight:800;letter-spacing:.14em;color:#c9bcff}
        .rtg-stats{display:flex;gap:8px}
        .rtg-stats div{min-width:76px;padding:10px;text-align:center;border-radius:12px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.15)}
        .rtg-stats strong{display:block;font-size:20px}
        .rtg-stats span{font-size:10px;color:#d5d8e6}
        .rtg-grid{display:grid;grid-template-columns:minmax(0,.92fr) minmax(0,1.08fr);gap:16px;align-items:start}
        .rtg-card{min-width:0;padding:18px;border:1px solid var(--line);border-radius:18px;background:#fff;box-shadow:0 8px 28px rgba(23,32,51,.05)}
        .rtg-heading{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px}
        .rtg-actions{display:flex;gap:6px;flex-wrap:wrap}
        .rtg button,.rtg input,.rtg select,.rtg textarea{font-family:inherit}
        .rtg button:focus-visible,.rtg input:focus-visible,.rtg select:focus-visible,.rtg textarea:focus-visible,.rtg summary:focus-visible{outline:3px solid rgba(124,92,231,.45);outline-offset:1px}
        .rtg-pill{border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:999px;padding:7px 12px;font-size:11px;font-weight:700;cursor:pointer}
        .rtg-pill:hover{border-color:var(--brand);color:var(--brand)}
        .rtg-field{display:grid;gap:6px;margin-bottom:12px;min-width:0}
        .rtg-field>span{font-size:11px;font-weight:700;color:var(--soft)}
        .rtg-field input,.rtg-field textarea,.rtg-field select{width:100%;padding:11px 12px;border:1px solid #d9dde7;border-radius:11px;background:#fbfcfe;color:var(--ink);font-size:14px}
        .rtg-field textarea{resize:vertical;line-height:1.6}
        .rtg-tabs{display:grid;grid-template-columns:1fr 1fr;gap:5px;padding:5px;margin:12px 0;border-radius:13px;background:#eef0f5}
        .rtg-tabs button{border:0;background:transparent;border-radius:9px;padding:9px;font-size:12px;font-weight:700;color:var(--soft);cursor:pointer}
        .rtg-tabs button[aria-pressed="true"]{background:#fff;color:var(--ink);box-shadow:0 3px 10px rgba(23,32,51,.1)}
        .rtg-two{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}
        .rtg-checks{display:flex;flex-wrap:wrap;gap:10px 16px;margin:12px 0;font-size:12px}
        .rtg-checks label{display:flex;align-items:center;gap:6px;cursor:pointer}
        .rtg-checks input{accent-color:var(--brand)}
        .rtg-advanced{margin:12px 0;padding:11px 12px;border:1px solid var(--line);border-radius:12px}
        .rtg-advanced summary{cursor:pointer;font-size:12px;font-weight:800}
        .rtg-advanced[open] summary{margin-bottom:12px}
        .rtg-primary{width:100%;border:0;border-radius:13px;padding:14px;color:#fff;font-size:15px;font-weight:800;cursor:pointer;background:linear-gradient(135deg,#ff7a45,#d9411e);box-shadow:0 10px 24px rgba(228,87,46,.3)}
        .rtg-primary:disabled{opacity:.45;cursor:not-allowed}
        .rtg-hint{font-size:11px;color:var(--soft);margin-top:8px!important}
        .rtg-note{margin:8px 0!important;padding:9px 11px;border-radius:10px;font-size:12px;background:#f1efff;color:#42348f}
        .rtg-note.is-error{background:#fff0f0;color:#a61b1b}
        .rtg-empty{display:grid;place-items:center;align-content:center;gap:8px;min-height:240px;border:1px dashed #d9dde7;border-radius:15px;color:var(--soft);font-size:12px}
        .rtg-empty span{font-size:36px}
        .rtg-teams{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,210px),1fr));gap:10px;margin-top:10px}
        .rtg-teams article{min-width:0;padding:11px;border:1px solid var(--line);border-top:4px solid;border-radius:13px;background:#fcfcfe}
        .rtg-teams article.is-bench{border-color:#f1c0aa;background:#fffaf7}
        .rtg-team-head{display:flex;align-items:center;gap:8px;justify-content:space-between}
        .rtg-team-head input{min-width:0;flex:1;border:1px solid transparent;border-radius:7px;background:transparent;padding:4px;font-size:13px;font-weight:800;color:var(--ink)}
        .rtg-team-head input:hover{border-color:var(--line)}
        .rtg-team-head b{display:grid;place-items:center;min-width:24px;height:24px;border-radius:99px;background:#fff1e9;color:#a84424;font-size:11px}
        .rtg-teams small{display:block;padding-left:4px;color:var(--soft);font-size:10px}
        .rtg-teams ul,.rtg-history{list-style:none;margin:0;padding:0}
        .rtg-teams li{display:flex;align-items:center;gap:8px;padding:6px 4px;border-top:1px solid #eef0f4;font-size:12px}
        .rtg-teams li span{flex:1;min-width:0;overflow-wrap:anywhere}
        .rtg-teams li i,.rtg-teams li em{font-style:normal}
        .rtg-teams li em{color:var(--soft);font-size:10px}
        .rtg-teams select{width:62px;flex:none;border:1px solid var(--line);border-radius:7px;background:#fff;color:var(--ink);font-size:10px;padding:3px}
        .rtg-history li{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 0;border-top:1px solid var(--line);font-size:12px}
        .rtg-privacy{text-align:center}
        @media(max-width:760px){.rtg-grid{grid-template-columns:minmax(0,1fr)}.rtg-hero{padding:18px}}
        @media print{body *{visibility:hidden}.rtg-print,.rtg-print *{visibility:visible}.rtg-print{position:absolute;left:0;top:0;width:100%}.rtg-print select{display:none}}
      `}</style>
    </ToolShell>
  );
}