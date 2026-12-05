"use client";

import { useDeferredValue, useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import ToolShell from "../ToolShell";

const DEFAULT_EXPRESSION = "2d6+1";
const MAX_DICE = 100;
const MAX_TERMS = 20;
const MAX_SIDES = 1000;
const MAX_FIXED = 1_000_000;
const EXPLODE_LIMIT = 100; // extra dice allowed per exploding term, so a lucky streak can never run away
const HISTORY_LIMIT = 30;
const FAVORITES_LIMIT = 12;
const MAX_ROLLS = 20;
const STORAGE_KEY = "dice-roller-settings-v1";

const TRAY = ["4", "6", "8", "10", "12", "20", "100", "%"];

const COMMON_ROLLS = [
  { label: "Advantage", expression: "2d20kh1" },
  { label: "Disadvantage", expression: "2d20kl1" },
  { label: "Ability score", expression: "4d6dl1" },
  { label: "Fireball", expression: "8d6" },
  { label: "Exploding d6", expression: "3d6!" },
  { label: "Percentile", expression: "d%" },
];

type Die = { value: number; kept: boolean; extra: boolean };
type Keep = { mode: "kh" | "kl" | "dh" | "dl"; n: number };
type DiceTerm = { sign: 1 | -1; count: number; sides: number; sidesLabel: string; explode: boolean; keep?: Keep; fixed?: number };
type DiceGroup = { notation: string; sign: 1 | -1; sides: number; dice: Die[]; subtotal: number; fixed?: number };
type RollRecord = { id: string; expression: string; total: number; groups: DiceGroup[]; rolledAt: string; target: number | null };
type Rand = (max: number) => number;

// ---------- Randomness ----------

function secureInt(max: number): number {
  if (!Number.isInteger(max) || max < 1) throw new Error("Random range must be a positive whole number.");
  if (!globalThis.crypto?.getRandomValues) throw new Error("Secure random numbers are unavailable in this browser.");
  const limit = Math.floor(0x100000000 / max) * max;
  const value = new Uint32Array(1);
  do globalThis.crypto.getRandomValues(value);
  while (value[0] >= limit);
  return value[0] % max;
}

/** Seeded generator for the odds estimate only. Same expression gives the same estimate on server and client, so hydration matches. Real rolls never use it. */
function seededInt(seed: number): Rand {
  let a = seed >>> 0;
  return (max) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * max);
  };
}

function hashString(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

// ---------- Notation ----------

function parseDiceNotation(value: string): DiceTerm[] {
  const source = value.replace(/\s+/g, "").toLowerCase();
  if (!source) throw new Error("Enter dice notation such as 2d6+1 or d20.");
  const terms: DiceTerm[] = [];
  let position = 0;
  while (position < source.length) {
    let sign: 1 | -1 = 1;
    if (source[position] === "+" || source[position] === "-") {
      sign = source[position] === "-" ? -1 : 1;
      position++;
    } else if (position > 0) {
      throw new Error(`Expected + or - at position ${position + 1}.`);
    }
    const match = /^(?:(\d*)d(%|\d+)((?:!|(?:kh|kl|dh|dl|k)\d+)*)|(\d+))/.exec(source.slice(position));
    if (!match) throw new Error(`Invalid dice term near "${source.slice(position)}".`);
    position += match[0].length;

    if (match[4] !== undefined) {
      const fixed = Number(match[4]);
      if (!Number.isSafeInteger(fixed) || fixed > MAX_FIXED) throw new Error("Modifiers must be whole numbers no greater than 1,000,000.");
      terms.push({ sign, count: 0, sides: 0, sidesLabel: "", explode: false, fixed });
    } else {
      const count = match[1] ? Number(match[1]) : 1;
      const sidesLabel = match[2];
      const sides = sidesLabel === "%" ? 100 : Number(sidesLabel);
      if (!Number.isInteger(count) || count < 1 || count > MAX_DICE) throw new Error(`Each dice term must roll between 1 and ${MAX_DICE} dice.`);
      if (!Number.isInteger(sides) || sides < 2 || sides > MAX_SIDES) throw new Error("Die sides must be between 2 and 1,000.");

      let explode = false;
      let keep: Keep | undefined;
      for (const part of (match[3] ?? "").matchAll(/!|(kh|kl|dh|dl|k)(\d+)/g)) {
        if (part[0] === "!") {
          if (explode) throw new Error("Use ! only once per dice term.");
          explode = true;
        } else {
          if (keep) throw new Error("Use only one keep or drop modifier per dice term.");
          keep = { mode: (part[1] === "k" ? "kh" : part[1]) as Keep["mode"], n: Number(part[2]) };
        }
      }
      if (keep) {
        if (keep.n < 1) throw new Error("Keep and drop amounts must be at least 1.");
        if ((keep.mode === "kh" || keep.mode === "kl") && keep.n > count) throw new Error(`You cannot keep ${keep.n} dice when rolling ${count}.`);
        if ((keep.mode === "dh" || keep.mode === "dl") && keep.n >= count) throw new Error(`Drop fewer than ${count} dice so at least one remains.`);
      }
      terms.push({ sign, count, sides, sidesLabel, explode, keep });
    }
    if (position < source.length && source[position] !== "+" && source[position] !== "-") {
      throw new Error(`Unexpected character "${source[position]}" in dice notation.`);
    }
  }
  if (terms.length > MAX_TERMS) throw new Error(`Use no more than ${MAX_TERMS} terms in one expression.`);
  if (terms.reduce((sum, term) => sum + term.count, 0) > MAX_DICE) throw new Error(`Roll no more than ${MAX_DICE} dice at a time.`);
  if (!terms.some((term) => term.fixed === undefined)) throw new Error("Add at least one die, such as d20.");
  return terms;
}

function termLabel(term: DiceTerm, index: number) {
  const sign = term.sign < 0 ? "−" : index > 0 ? "+" : "";
  if (term.fixed !== undefined) return `${sign}${term.fixed}`;
  const keep = term.keep ? `${term.keep.mode}${term.keep.n}` : "";
  return `${sign}${term.count === 1 ? "" : term.count}d${term.sidesLabel}${term.explode ? "!" : ""}${keep}`;
}

function rollTerm(term: DiceTerm, rand: Rand): Die[] {
  const dice: Die[] = [];
  let extras = 0;
  for (let i = 0; i < term.count; i++) {
    let value = rand(term.sides) + 1;
    dice.push({ value, kept: true, extra: false });
    while (term.explode && value === term.sides && extras < EXPLODE_LIMIT) {
      value = rand(term.sides) + 1;
      extras++;
      dice.push({ value, kept: true, extra: true });
    }
  }
  if (term.keep) {
    const order = dice.map((_, index) => index).sort((a, b) => dice[b].value - dice[a].value || a - b); // high to low
    const { mode, n } = term.keep;
    let dropped: number[] = [];
    if (mode === "kh") dropped = order.slice(n);
    else if (mode === "kl") dropped = order.slice(0, Math.max(0, order.length - n));
    else if (mode === "dh") dropped = order.slice(0, n);
    else dropped = order.slice(Math.max(0, order.length - n));
    dropped.forEach((index) => {
      dice[index].kept = false;
    });
  }
  return dice;
}

function rollExpression(terms: DiceTerm[], expression: string, target: number | null): RollRecord {
  let total = 0;
  const groups = terms.map((term, index): DiceGroup => {
    if (term.fixed !== undefined) {
      total += term.sign * term.fixed;
      return { notation: termLabel(term, index), sign: term.sign, sides: 0, dice: [], subtotal: term.fixed, fixed: term.fixed };
    }
    const dice = rollTerm(term, secureInt);
    const subtotal = dice.reduce((sum, die) => sum + (die.kept ? die.value : 0), 0);
    total += term.sign * subtotal;
    return { notation: termLabel(term, index), sign: term.sign, sides: term.sides, dice, subtotal };
  });
  return { id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, expression: expression.trim(), total, groups, rolledAt: new Date().toISOString(), target };
}

// ---------- Odds estimate ----------

type Stats = {
  runs: number;
  mean: number;
  min: number | null;
  max: number | null;
  totals: number[];
  bins: { lo: number; hi: number; count: number }[];
};

function possibleRange(terms: DiceTerm[]) {
  let min: number | null = 0;
  let max: number | null = 0;
  for (const term of terms) {
    if (term.fixed !== undefined) {
      const fixed = term.sign * term.fixed;
      min = min === null ? null : min + fixed;
      max = max === null ? null : max + fixed;
      continue;
    }
    const kept = term.keep ? (term.keep.mode === "kh" || term.keep.mode === "kl" ? term.keep.n : term.count - term.keep.n) : term.count;
    const lowest = kept;
    const highest = kept * term.sides;
    if (term.sign > 0) {
      min = min === null ? null : min + lowest;
      max = max === null || term.explode ? null : max + highest;
    } else {
      min = min === null || term.explode ? null : min - highest;
      max = max === null ? null : max - lowest;
    }
  }
  return { min, max };
}

function simulate(terms: DiceTerm[], seed: number): Stats {
  const rand = seededInt(seed);
  const diceCount = terms.reduce((sum, term) => sum + term.count, 0) || 1;
  const runs = Math.max(2000, Math.min(10000, Math.floor(300000 / diceCount)));
  const totals: number[] = new Array(runs);
  for (let r = 0; r < runs; r++) {
    let total = 0;
    for (const term of terms) {
      if (term.fixed !== undefined) {
        total += term.sign * term.fixed;
      } else {
        let sub = 0;
        for (const die of rollTerm(term, rand)) if (die.kept) sub += die.value;
        total += term.sign * sub;
      }
    }
    totals[r] = total;
  }
  const mean = totals.reduce((sum, value) => sum + value, 0) / runs;
  let lo = totals[0];
  let hi = totals[0];
  for (const value of totals) {
    if (value < lo) lo = value;
    if (value > hi) hi = value;
  }
  const range = hi - lo + 1;
  const width = Math.max(1, Math.ceil(range / 40));
  const bins: Stats["bins"] = [];
  for (let start = lo; start <= hi; start += width) bins.push({ lo: start, hi: Math.min(hi, start + width - 1), count: 0 });
  for (const value of totals) bins[Math.floor((value - lo) / width)].count++;
  const bounds = possibleRange(terms);
  return { runs, mean, min: bounds.min, max: bounds.max, totals, bins };
}

// ---------- Helpers ----------

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function normalize(value: string) {
  return value.replace(/\s+/g, "").toLowerCase();
}

function groupText(group: DiceGroup) {
  if (group.fixed !== undefined) return `${group.notation}`;
  const dice = group.dice.map((die) => (die.kept ? String(die.value) : `(${die.value})`)).join(", ");
  return `${group.notation}: ${dice}`;
}

function recordText(record: RollRecord) {
  const lines = [`${record.expression} = ${record.total}`, ...record.groups.map(groupText)];
  if (record.target !== null) lines.push(`Target ${record.target}: ${record.total >= record.target ? "success" : "fail"}`);
  return lines.join("\n");
}

function natural(record: RollRecord): "Natural 20" | "Natural 1" | null {
  const diceGroups = record.groups.filter((group) => group.fixed === undefined);
  if (diceGroups.length !== 1 || diceGroups[0].sides !== 20) return null;
  const kept = diceGroups[0].dice.filter((die) => die.kept);
  if (kept.length !== 1) return null;
  return kept[0].value === 20 ? "Natural 20" : kept[0].value === 1 ? "Natural 1" : null;
}

function downloadJson(records: RollRecord[]) {
  const blob = new Blob([JSON.stringify(records.length === 1 ? records[0] : records, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "dice-roll.json";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Icon({ name }: { name: "dice" | "copy" | "download" | "star" | "close" }) {
  const common = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": true } as const;
  switch (name) {
    case "dice":
      return <svg {...common}><path d="M12 2 3 7v10l9 5 9-5V7l-9-5Zm0 2.3 5.9 3.3L12 11 6.1 7.6 12 4.3ZM5 9.3l6 3.4v6.9l-6-3.3V9.3Zm8 10.3v-6.9l6-3.4v7l-6 3.3Z" /></svg>;
    case "copy":
      return <svg {...common}><path d="M8 3h10a2 2 0 0 1 2 2v12h-2V5H8V3Zm-3 4h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" /></svg>;
    case "download":
      return <svg {...common}><path d="M11 3h2v9.2l3.3-3.3 1.4 1.4L12 16l-5.7-5.7 1.4-1.4 3.3 3.3V3ZM4 18h16v3H4v-3Z" /></svg>;
    case "star":
      return <svg {...common}><path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9L12 2.5Z" /></svg>;
    case "close":
      return <svg {...common}><path d="M6.7 5.3 12 10.6l5.3-5.3 1.4 1.4-5.3 5.3 5.3 5.3-1.4 1.4-5.3-5.3-5.3 5.3-1.4-1.4 5.3-5.3-5.3-5.3 1.4-1.4Z" /></svg>;
  }
}

function Breakdown({ record }: { record: RollRecord }) {
  return (
    <div className="dr-breakdown">
      {record.groups.map((group, index) => (
        <div className="dr-row" key={`${group.notation}-${index}`}>
          <strong className="dr-notation">{group.notation}</strong>
          {group.fixed === undefined ? (
            <>
              <ul className="dr-dice" aria-label={`${group.notation} individual results`}>
                {group.dice.map((die, dieIndex) => {
                  const classes = ["dr-die", die.kept && die.value === group.sides ? "is-max" : "", die.kept ? "" : "is-dropped", die.extra ? "is-extra" : ""].filter(Boolean).join(" ");
                  const label = `Die ${dieIndex + 1}: ${die.value}${die.kept ? "" : ", dropped"}${die.extra ? ", from an exploding die" : ""}`;
                  return (
                    <li key={dieIndex} className={classes} title={label} aria-label={label} style={{ "--i": Math.min(dieIndex, 12) } as CSSProperties}>
                      {die.value}
                    </li>
                  );
                })}
              </ul>
              <span className="dr-subtotal">subtotal {group.sign < 0 ? "−" : ""}{group.subtotal}</span>
            </>
          ) : (
            <span className="dr-modifier">Modifier</span>
          )}
        </div>
      ))}
    </div>
  );
}

export default function DiceRoller() {
  const [expression, setExpression] = useState(DEFAULT_EXPRESSION);
  const [rollsInput, setRollsInput] = useState("1");
  const [targetInput, setTargetInput] = useState("");
  const [favorites, setFavorites] = useState<string[]>([]);
  const [latest, setLatest] = useState<RollRecord[]>([]);
  const [history, setHistory] = useState<RollRecord[]>([]);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [loaded, setLoaded] = useState(false);

  const rollsCount = clamp(Math.floor(Number(rollsInput)) || 1, 1, MAX_ROLLS);
  const target = targetInput.trim() !== "" && Number.isFinite(Number(targetInput)) ? Math.round(Number(targetInput)) : null;

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { expression?: unknown; rolls?: unknown; target?: unknown; favorites?: unknown };
        if (typeof saved.expression === "string" && saved.expression.length < 200) setExpression(saved.expression);
        if (typeof saved.rolls === "number") setRollsInput(String(clamp(Math.floor(saved.rolls), 1, MAX_ROLLS)));
        if (typeof saved.target === "string" && saved.target.length < 12) setTargetInput(saved.target);
        if (Array.isArray(saved.favorites)) setFavorites(saved.favorites.filter((item): item is string => typeof item === "string" && item.length < 200).slice(0, FAVORITES_LIMIT));
      }
    } catch {
      /* ignore */
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ expression, rolls: rollsCount, target: targetInput, favorites }));
    } catch {
      /* ignore */
    }
  }, [expression, rollsCount, targetInput, favorites, loaded]);

  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(""), 4000);
    return () => window.clearTimeout(timer);
  }, [status]);

  // Live validation of what is typed right now.
  const parsed = useMemo(() => {
    if (!expression.trim()) return { terms: null as DiceTerm[] | null, problem: "" };
    try {
      return { terms: parseDiceNotation(expression), problem: "" };
    } catch (caught) {
      return { terms: null, problem: caught instanceof Error ? caught.message : "Invalid dice notation." };
    }
  }, [expression]);

  // The odds estimate follows with a small delay so typing stays smooth.
  const deferredExpression = useDeferredValue(expression);
  const stats = useMemo(() => {
    try {
      return simulate(parseDiceNotation(deferredExpression), hashString(normalize(deferredExpression)));
    } catch {
      return null;
    }
  }, [deferredExpression]);

  const chanceAtLeast = stats && target !== null ? (stats.totals.filter((value) => value >= target).length / stats.runs) * 100 : null;
  const maxBin = stats ? Math.max(...stats.bins.map((bin) => bin.count)) : 0;
  const normalized = normalize(expression);
  const isFavorite = favorites.includes(normalized);

  function reset() {
    setExpression(DEFAULT_EXPRESSION);
    setRollsInput("1");
    setTargetInput("");
    setLatest([]);
    setHistory([]);
    setError("");
    setStatus("");
  }

  function roll() {
    setError("");
    setStatus("");
    try {
      const terms = parseDiceNotation(expression);
      const records = Array.from({ length: rollsCount }, () => rollExpression(terms, expression, target));
      setLatest(records);
      setHistory((current) => [...records].reverse().concat(current).slice(0, HISTORY_LIMIT));
      const diceRolled = records.reduce((sum, record) => sum + record.groups.reduce((inner, group) => inner + group.dice.length, 0), 0);
      setStatus(`Rolled ${diceRolled.toLocaleString()} ${diceRolled === 1 ? "die" : "dice"} with secure browser randomness.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Invalid dice notation.");
    }
  }

  function addDie(token: string) {
    const source = normalize(expression);
    if (!source) {
      setExpression(`d${token}`);
      return;
    }
    const pattern = new RegExp(`(^|[+-])(\\d*)d${token}(?=$|[+-])`);
    const match = pattern.exec(source);
    if (match) {
      const next = (match[2] === "" ? 1 : Number(match[2])) + 1;
      if (next > MAX_DICE) {
        setStatus(`A term can roll at most ${MAX_DICE} dice.`);
        return;
      }
      setExpression(source.replace(pattern, (_all, lead: string) => `${lead}${next}d${token}`));
    } else {
      setExpression(`${source}+d${token}`);
    }
  }

  function changeModifier(delta: number) {
    const source = normalize(expression);
    const match = /([+-])(\d+)$/.exec(source);
    const current = match ? (match[1] === "-" ? -1 : 1) * Number(match[2]) : 0;
    const base = match ? source.slice(0, match.index) : source || "d20";
    const next = clamp(current + delta, -MAX_FIXED, MAX_FIXED);
    setExpression(next === 0 ? base : `${base}${next > 0 ? "+" : "-"}${Math.abs(next)}`);
  }

  function saveFavorite() {
    if (!parsed.terms) {
      setStatus("Fix the expression before saving it.");
      return;
    }
    if (isFavorite) {
      setStatus("That roll is already saved.");
      return;
    }
    if (favorites.length >= FAVORITES_LIMIT) {
      setStatus(`You can save up to ${FAVORITES_LIMIT} rolls. Remove one first.`);
      return;
    }
    setFavorites((current) => [...current, normalized]);
    setStatus("Saved to your rolls.");
  }

  async function copyLatest() {
    if (!latest.length) return;
    try {
      await navigator.clipboard.writeText(latest.map(recordText).join("\n\n"));
      setStatus("Result copied.");
    } catch {
      setStatus("Copy is unavailable in this browser.");
    }
  }

  // ---------- Derived result view ----------

  const single = latest.length === 1 ? latest[0] : null;
  const totals = latest.map((record) => record.total);
  const summary = latest.length > 1
    ? {
        highest: Math.max(...totals),
        lowest: Math.min(...totals),
        average: totals.reduce((sum, value) => sum + value, 0) / totals.length,
        sum: totals.reduce((sum, value) => sum + value, 0),
        successes: latest[0].target === null ? null : latest.filter((record) => record.target !== null && record.total >= record.target).length,
      }
    : null;
  const flag = single ? natural(single) : null;

  return (
    <ToolShell title="Dice Roller" onReset={reset} wide>
      <div className="dr">
        <header className="dr-head">
          <div>
            <h2>Roll any dice</h2>
            <p>Build a roll with the tray or type your own, see every die, and check the odds. Keep, drop and exploding dice are supported, and every roll uses your browser&apos;s secure random numbers.</p>
          </div>
          <span className="dr-badge">Secure randomness</span>
        </header>

        <div className="dr-layout">
          <section className="dr-card" aria-label="Build your roll">
            <h3>Build your roll</h3>

            <div className="dr-field">
              <label htmlFor="dr-expression">Expression</label>
              <input
                id="dr-expression"
                className={`dr-input ${parsed.problem ? "is-invalid" : ""}`}
                value={expression}
                onChange={(event) => setExpression(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && parsed.terms) roll();
                }}
                spellCheck={false}
                autoCapitalize="off"
                autoComplete="off"
                aria-invalid={Boolean(parsed.problem)}
                aria-describedby="dr-help"
                placeholder="4d6dl1+2"
              />
              <p id="dr-help" className={`dr-note ${parsed.problem ? "is-error" : ""}`}>
                {parsed.problem || "Examples: 2d6+1, d20, d%, 4d6dl1 (drop lowest), 2d20kh1 (keep highest), 3d6! (explode on max). Up to 100 dice."}
              </p>
            </div>

            <div className="dr-group">
              <span className="dr-label">Add a die</span>
              <div className="dr-tray" role="group" aria-label="Dice tray">
                {TRAY.map((token) => (
                  <button key={token} type="button" className="dr-die-btn" onClick={() => addDie(token)} aria-label={`Add a d${token === "%" ? "percentile" : token}`}>
                    d{token}
                  </button>
                ))}
              </div>
              <div className="dr-mods">
                <span className="dr-label">Modifier</span>
                <div className="dr-stepper">
                  <button type="button" onClick={() => changeModifier(-1)} aria-label="Subtract 1">−1</button>
                  <button type="button" onClick={() => changeModifier(1)} aria-label="Add 1">+1</button>
                  <button type="button" onClick={() => changeModifier(-5)} aria-label="Subtract 5">−5</button>
                  <button type="button" onClick={() => changeModifier(5)} aria-label="Add 5">+5</button>
                </div>
                <button type="button" className="dr-link" onClick={() => setExpression("")} disabled={!expression}>Clear</button>
              </div>
            </div>

            <div className="dr-group">
              <span className="dr-label">Common rolls</span>
              <div className="dr-chips">
                {COMMON_ROLLS.map((item) => (
                  <button key={item.label} type="button" className={`dr-chip ${normalized === item.expression ? "is-on" : ""}`} onClick={() => setExpression(item.expression)} title={item.expression}>
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="dr-two">
              <div className="dr-field">
                <label htmlFor="dr-rolls">Times to roll</label>
                <input id="dr-rolls" className="dr-input" type="number" inputMode="numeric" min={1} max={MAX_ROLLS} value={rollsInput} onChange={(event) => setRollsInput(event.target.value)} onBlur={() => setRollsInput(String(rollsCount))} />
              </div>
              <div className="dr-field">
                <label htmlFor="dr-target">Target number (optional)</label>
                <input id="dr-target" className="dr-input" type="number" inputMode="numeric" value={targetInput} placeholder="e.g. 15" onChange={(event) => setTargetInput(event.target.value)} />
              </div>
            </div>

            <div className="dr-actions">
              <button type="button" className="dr-primary" onClick={roll} disabled={!parsed.terms}>
                <Icon name="dice" />
                {rollsCount === 1 ? "Roll dice" : `Roll ${rollsCount} times`}
              </button>
              <button type="button" className="dr-btn" onClick={saveFavorite} disabled={!parsed.terms || isFavorite}>
                <Icon name="star" />
                {isFavorite ? "Saved" : "Save roll"}
              </button>
            </div>

            {favorites.length > 0 && (
              <div className="dr-group">
                <span className="dr-label">My rolls</span>
                <div className="dr-chips">
                  {favorites.map((item) => (
                    <span key={item} className={`dr-fav ${normalized === item ? "is-on" : ""}`}>
                      <button type="button" onClick={() => setExpression(item)}>{item}</button>
                      <button type="button" onClick={() => setFavorites((current) => current.filter((value) => value !== item))} aria-label={`Remove ${item}`}>
                        <Icon name="close" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="dr-card" aria-label="Result" aria-live="polite">
            <div className="dr-card-head">
              <h3>Latest result</h3>
              {latest.length > 0 && (
                <div className="dr-btn-row">
                  <button type="button" className="dr-btn" onClick={() => void copyLatest()}><Icon name="copy" />Copy</button>
                  <button type="button" className="dr-btn" onClick={() => downloadJson(latest)}><Icon name="download" />JSON</button>
                </div>
              )}
            </div>

            {latest.length === 0 && (
              <div className="dr-hero is-empty">
                <strong>—</strong>
                <span>Your total will appear here</span>
              </div>
            )}

            {single && (
              <div className="dr-hero" key={single.id}>
                <strong>{single.total}</strong>
                <div className="dr-hero-meta">
                  <span>total</span>
                  {flag && <em className={flag === "Natural 20" ? "is-good" : "is-bad"}>{flag}</em>}
                  {single.target !== null && <em className={single.total >= single.target ? "is-good" : "is-bad"}>{single.total >= single.target ? `Success vs ${single.target}` : `Fail vs ${single.target}`}</em>}
                </div>
              </div>
            )}

            {summary && (
              <div className="dr-tiles">
                <div><strong>{summary.highest}</strong><span>Highest</span></div>
                <div><strong>{summary.lowest}</strong><span>Lowest</span></div>
                <div><strong>{summary.average.toFixed(1)}</strong><span>Average</span></div>
                <div><strong>{summary.sum.toLocaleString()}</strong><span>Sum of totals</span></div>
                {summary.successes !== null && <div className="is-wide"><strong>{summary.successes} of {latest.length}</strong><span>Met the target of {latest[0].target}</span></div>}
              </div>
            )}

            {latest.length > 0 && <p className="dr-note"><code>{latest[0].expression}</code> · {new Date(latest[0].rolledAt).toLocaleTimeString()}</p>}

            {single && <Breakdown record={single} />}

            {latest.length > 1 && (
              <ol className="dr-multi">
                {latest.map((record, index) => (
                  <li key={record.id}>
                    <div className="dr-multi-head">
                      <span>Roll {index + 1}</span>
                      <strong>{record.total}</strong>
                      {record.target !== null && <em className={record.total >= record.target ? "is-good" : "is-bad"}>{record.total >= record.target ? "Success" : "Fail"}</em>}
                    </div>
                    <Breakdown record={record} />
                  </li>
                ))}
              </ol>
            )}

            {latest.length > 0 && (
              <p className="dr-legend">
                <span className="dr-die is-max">6</span> highest face
                <span className="dr-die is-dropped">3</span> dropped
                <span className="dr-die is-extra">4</span> exploded
              </p>
            )}
          </section>
        </div>

        <section className="dr-card" aria-label="Odds">
          <div className="dr-card-head">
            <div>
              <h3>Odds for this expression</h3>
              <span className="dr-note">Estimated from {stats ? stats.runs.toLocaleString() : "thousands of"} simulated rolls. Your actual rolls use secure random numbers.</span>
            </div>
          </div>
          {stats ? (
            <>
              <div className="dr-tiles">
                <div><strong>{stats.mean.toFixed(2)}</strong><span>Average total</span></div>
                <div><strong>{stats.min === null ? "No limit" : stats.min}</strong><span>Lowest possible</span></div>
                <div><strong>{stats.max === null ? "No limit" : stats.max}</strong><span>Highest possible</span></div>
                {chanceAtLeast !== null && <div><strong>{chanceAtLeast < 0.05 ? "<0.1" : chanceAtLeast.toFixed(1)}%</strong><span>Chance of {target}+</span></div>}
              </div>
              <div className="dr-histogram" role="img" aria-label={`Estimated distribution of totals from ${stats.bins[0].lo} to ${stats.bins[stats.bins.length - 1].hi}, averaging ${stats.mean.toFixed(1)}`}>
                {stats.bins.map((bin) => {
                  const share = (bin.count / stats.runs) * 100;
                  const hit = target !== null && bin.lo >= target;
                  return (
                    <div key={bin.lo} className="dr-bar-wrap" title={`${bin.lo === bin.hi ? bin.lo : `${bin.lo}–${bin.hi}`}: ${share.toFixed(1)}%`}>
                      <div className={`dr-bar ${hit ? "is-hit" : ""}`} style={{ height: `${Math.max(2, (bin.count / maxBin) * 100)}%` }} />
                    </div>
                  );
                })}
              </div>
              <div className="dr-axis">
                <span>{stats.bins[0].lo}</span>
                <span>{stats.bins[stats.bins.length - 1].hi}</span>
              </div>
            </>
          ) : (
            <p className="dr-note">Enter a valid expression to see its odds.</p>
          )}
        </section>

        {history.length > 0 && (
          <section className="dr-card" aria-label="Recent rolls">
            <div className="dr-card-head">
              <div>
                <h3>Recent rolls</h3>
                <span className="dr-note">Last {history.length} this session. Select one to load its expression. Not saved.</span>
              </div>
              <button type="button" className="dr-btn" onClick={() => setHistory([])}>Clear history</button>
            </div>
            <ol className="dr-history">
              {history.map((record) => (
                <li key={record.id}>
                  <button type="button" onClick={() => setExpression(record.expression)}>
                    <code>{record.expression}</code>
                    <span className="dr-total">{record.total}</span>
                    {record.target !== null && <em className={record.total >= record.target ? "is-good" : "is-bad"}>{record.total >= record.target ? "Success" : "Fail"}</em>}
                    <time dateTime={record.rolledAt}>{new Date(record.rolledAt).toLocaleTimeString()}</time>
                  </button>
                </li>
              ))}
            </ol>
          </section>
        )}

        {(error || status) && <p className={`dr-message ${error ? "is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}

        <style jsx global>{`
          .dr {
            --bg: #0f1217;
            --panel: #171b22;
            --raised: #212630;
            --line: #2c333f;
            --ink: #eceff4;
            --muted: #9aa4b5;
            --accent: #ff5a1f;
            --accent-strong: #e64a14;
            --accent-ink: #ffffff;
            --good: #7ee0a1;
            --danger: #ff9b92;
            display: grid;
            gap: 24px;
            padding: 32px;
            color: var(--ink);
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 28px;
            box-shadow: 0 40px 80px -48px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255, 255, 255, 0.05);
            font-family: inherit;
            line-height: 1.5;
          }
          .dr *,
          .dr *::before,
          .dr *::after {
            box-sizing: border-box;
          }
          .dr-head {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 16px;
            flex-wrap: wrap;
          }
          .dr-head h2 {
            margin: 0 0 4px;
            font-size: 1.5rem;
            line-height: 1.2;
            letter-spacing: -0.01em;
            color: var(--ink);
          }
          .dr-head p {
            margin: 0;
            max-width: 66ch;
            color: var(--muted);
          }
          .dr-badge {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            padding: 7px 14px;
            color: var(--muted);
            background: var(--panel);
            border: 1px solid var(--line);
            border-radius: 999px;
            font-size: 0.85rem;
            white-space: nowrap;
          }
          .dr-badge::before {
            content: "";
            width: 7px;
            height: 7px;
            background: var(--accent);
            border-radius: 50%;
            box-shadow: 0 0 0 4px rgba(255, 90, 31, 0.22);
          }
          .dr-layout {
            display: grid;
            grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
            gap: 20px;
            align-items: start;
          }
          .dr-card {
            display: grid;
            gap: 18px;
            padding: 24px;
            background: var(--panel);
            border: 1px solid var(--line);
            border-radius: 22px;
            box-shadow: 0 24px 48px -32px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(255, 255, 255, 0.05);
          }
          .dr-card h3 {
            margin: 0;
            font-size: 1.05rem;
            color: var(--ink);
          }
          .dr-card-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            flex-wrap: wrap;
          }
          .dr-btn-row {
            display: flex;
            gap: 8px;
          }
          .dr button {
            font: inherit;
            cursor: pointer;
          }
          .dr button:disabled {
            opacity: 0.5;
            cursor: not-allowed;
          }
          .dr-field {
            display: grid;
            gap: 6px;
          }
          .dr-field label,
          .dr-label {
            color: var(--muted);
            font-size: 0.875rem;
          }
          .dr-input {
            width: 100%;
            height: 46px;
            padding: 0 14px;
            color: var(--ink);
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 12px;
            font: inherit;
            font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
            transition: border-color 0.15s, box-shadow 0.15s;
          }
          .dr-input:focus {
            border-color: var(--accent);
            outline: none;
            box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.22);
          }
          .dr-input.is-invalid {
            border-color: var(--danger);
          }
          .dr-note {
            margin: 0;
            color: var(--muted);
            font-size: 0.85rem;
          }
          .dr-note.is-error {
            color: var(--danger);
          }
          .dr-group {
            display: grid;
            gap: 10px;
          }
          .dr-tray {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 8px;
          }
          .dr-die-btn {
            height: 46px;
            color: var(--ink);
            background: var(--raised);
            border: 1px solid var(--line);
            border-radius: 12px;
            font-weight: 700;
            transition: background 0.15s, border-color 0.15s;
          }
          .dr-die-btn:hover {
            color: var(--accent);
            border-color: var(--accent);
          }
          .dr-mods {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 10px;
          }
          .dr-stepper {
            display: inline-flex;
            overflow: hidden;
            border: 1px solid var(--line);
            border-radius: 10px;
          }
          .dr-stepper button {
            min-width: 42px;
            height: 36px;
            color: var(--ink);
            background: var(--raised);
            border: 0;
            border-right: 1px solid var(--line);
            font-variant-numeric: tabular-nums;
          }
          .dr-stepper button:last-child {
            border-right: 0;
          }
          .dr-stepper button:hover {
            color: var(--accent);
          }
          .dr-link {
            margin-left: auto;
            color: var(--muted);
            background: none;
            border: 0;
            text-decoration: underline;
            font-size: 0.875rem;
          }
          .dr-chips {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
          }
          .dr-chip {
            min-height: 36px;
            padding: 0 14px;
            color: var(--ink);
            background: var(--raised);
            border: 1px solid var(--line);
            border-radius: 10px;
            font-size: 0.875rem;
            transition: background 0.15s, border-color 0.15s;
          }
          .dr-chip:hover {
            border-color: var(--muted);
          }
          .dr-chip.is-on,
          .dr-fav.is-on {
            color: var(--accent);
            background: rgba(255, 90, 31, 0.12);
            border-color: var(--accent);
          }
          .dr-fav {
            display: inline-flex;
            align-items: center;
            overflow: hidden;
            color: var(--ink);
            background: var(--raised);
            border: 1px solid var(--line);
            border-radius: 10px;
            font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
            font-size: 0.85rem;
          }
          .dr-fav button {
            height: 34px;
            padding: 0 10px;
            color: inherit;
            background: none;
            border: 0;
            font-family: inherit;
            font-size: inherit;
          }
          .dr-fav button + button {
            display: grid;
            place-items: center;
            padding: 0 8px;
            color: var(--muted);
            border-left: 1px solid var(--line);
          }
          .dr-fav button + button svg {
            width: 14px;
            height: 14px;
          }
          .dr-two {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 12px;
          }
          .dr-actions {
            display: grid;
            grid-template-columns: 1fr auto;
            gap: 10px;
          }
          .dr-primary {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            height: 50px;
            padding: 0 24px;
            color: var(--accent-ink);
            background: var(--accent);
            border: 0;
            border-radius: 12px;
            box-shadow: 0 10px 24px -10px rgba(255, 90, 31, 0.7);
            font-weight: 600;
            transition: background 0.15s;
          }
          .dr-primary:not(:disabled):hover {
            background: var(--accent-strong);
          }
          .dr-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 6px;
            min-height: 38px;
            padding: 0 14px;
            color: var(--ink);
            background: var(--raised);
            border: 1px solid var(--line);
            border-radius: 10px;
            font-size: 0.875rem;
            font-weight: 600;
            transition: background 0.15s, border-color 0.15s;
          }
          .dr-actions .dr-btn {
            min-height: 50px;
            border-radius: 12px;
          }
          .dr-btn:not(:disabled):hover {
            border-color: var(--muted);
          }
          .dr-hero {
            display: flex;
            align-items: flex-end;
            gap: 16px;
            padding: 20px 22px;
            background: var(--bg);
            border: 1px solid rgba(255, 90, 31, 0.5);
            border-radius: 18px;
          }
          .dr-hero.is-empty {
            border-color: var(--line);
          }
          .dr-hero strong {
            font-size: clamp(3rem, 9vw, 5rem);
            font-weight: 800;
            line-height: 1;
            letter-spacing: -0.04em;
            font-variant-numeric: tabular-nums;
            color: var(--accent);
          }
          .dr-hero.is-empty strong {
            color: var(--muted);
          }
          .dr-hero > span,
          .dr-hero-meta span {
            color: var(--muted);
            font-weight: 600;
          }
          .dr-hero-meta {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 8px;
            padding-bottom: 6px;
          }
          .dr em {
            padding: 2px 10px;
            font-size: 0.78rem;
            font-style: normal;
            font-weight: 700;
            border: 1px solid var(--line);
            border-radius: 999px;
          }
          .dr em.is-good {
            color: var(--good);
            border-color: rgba(126, 224, 161, 0.5);
            background: rgba(126, 224, 161, 0.1);
          }
          .dr em.is-bad {
            color: var(--danger);
            border-color: rgba(255, 155, 146, 0.5);
            background: rgba(255, 155, 146, 0.1);
          }
          .dr-tiles {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
            gap: 10px;
          }
          .dr-tiles div {
            display: grid;
            gap: 2px;
            padding: 14px 16px;
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 14px;
          }
          .dr-tiles .is-wide {
            grid-column: 1 / -1;
          }
          .dr-tiles strong {
            font-size: 1.4rem;
            line-height: 1.2;
            font-variant-numeric: tabular-nums;
          }
          .dr-tiles span {
            color: var(--muted);
            font-size: 0.8rem;
          }
          .dr-breakdown {
            display: grid;
          }
          .dr-row {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 8px 12px;
            padding: 12px 0;
            border-top: 1px solid var(--line);
          }
          .dr-notation {
            min-width: 54px;
            color: var(--ink);
            font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
            font-size: 0.85rem;
          }
          .dr-dice {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
            margin: 0;
            padding: 0;
            list-style: none;
          }
          .dr-die {
            display: inline-grid;
            place-items: center;
            min-width: 38px;
            height: 38px;
            padding: 0 8px;
            color: var(--ink);
            background: var(--raised);
            border: 1px solid var(--line);
            border-radius: 10px;
            font-size: 0.95rem;
            font-weight: 800;
            font-variant-numeric: tabular-nums;
            animation: dr-pop 0.35s cubic-bezier(0.2, 0.8, 0.3, 1.2) both;
            animation-delay: calc(var(--i, 0) * 30ms);
          }
          .dr-die.is-max {
            color: var(--accent-ink);
            background: var(--accent);
            border-color: var(--accent);
          }
          .dr-die.is-dropped {
            color: var(--muted);
            text-decoration: line-through;
            border-style: dashed;
            opacity: 0.6;
          }
          .dr-die.is-extra {
            border-color: var(--accent);
            border-style: dotted;
            border-width: 2px;
          }
          @keyframes dr-pop {
            from {
              opacity: 0;
              transform: scale(0.6);
            }
            to {
              opacity: 1;
              transform: scale(1);
            }
          }
          .dr-subtotal {
            margin-left: auto;
            color: var(--muted);
            font-size: 0.85rem;
            font-variant-numeric: tabular-nums;
          }
          .dr-modifier {
            color: var(--muted);
            font-size: 0.85rem;
          }
          .dr-legend {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 8px 10px;
            margin: 0;
            color: var(--muted);
            font-size: 0.8rem;
          }
          .dr-legend .dr-die {
            min-width: 28px;
            height: 28px;
            font-size: 0.8rem;
            animation: none;
          }
          .dr-legend .dr-die:not(:first-child) {
            margin-left: 10px;
          }
          .dr-multi {
            display: grid;
            gap: 12px;
            max-height: 520px;
            margin: 0;
            padding: 0;
            overflow-y: auto;
            list-style: none;
          }
          .dr-multi li {
            padding: 14px 16px;
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 14px;
          }
          .dr-multi-head {
            display: flex;
            align-items: baseline;
            gap: 12px;
            color: var(--muted);
            font-size: 0.85rem;
          }
          .dr-multi-head strong {
            color: var(--accent);
            font-size: 1.4rem;
            font-variant-numeric: tabular-nums;
          }
          .dr-multi .dr-row:first-of-type {
            border-top: 0;
          }
          .dr-histogram {
            display: flex;
            align-items: flex-end;
            gap: 3px;
            height: 140px;
            padding: 10px;
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 14px;
          }
          .dr-bar-wrap {
            display: flex;
            align-items: flex-end;
            flex: 1;
            height: 100%;
          }
          .dr-bar {
            width: 100%;
            background: var(--muted);
            border-radius: 3px 3px 0 0;
            opacity: 0.55;
          }
          .dr-bar.is-hit {
            background: var(--accent);
            opacity: 1;
          }
          .dr-histogram:not(:has(.is-hit)) .dr-bar {
            background: var(--accent);
            opacity: 0.85;
          }
          .dr-axis {
            display: flex;
            justify-content: space-between;
            margin-top: -8px;
            color: var(--muted);
            font-size: 0.8rem;
            font-variant-numeric: tabular-nums;
          }
          .dr-history {
            display: grid;
            margin: 0;
            padding: 0;
            list-style: none;
          }
          .dr-history li {
            border-top: 1px solid var(--line);
          }
          .dr-history button {
            display: flex;
            align-items: center;
            gap: 14px;
            width: 100%;
            padding: 11px 6px;
            color: var(--ink);
            text-align: left;
            background: none;
            border: 0;
            border-radius: 8px;
          }
          .dr-history button:hover {
            background: var(--raised);
          }
          .dr-history code {
            flex: 1;
            font-size: 0.9rem;
          }
          .dr-total {
            color: var(--accent);
            font-weight: 800;
            font-variant-numeric: tabular-nums;
          }
          .dr-history time {
            color: var(--muted);
            font-size: 0.8rem;
            font-variant-numeric: tabular-nums;
          }
          .dr-message {
            margin: 0;
            color: var(--accent);
            font-size: 0.9rem;
          }
          .dr-message.is-error {
            color: var(--danger);
          }
          .dr button:focus-visible,
          .dr-input:focus-visible {
            outline: 2px solid var(--accent);
            outline-offset: 2px;
          }
          @media (max-width: 860px) {
            .dr {
              padding: 16px;
            }
            .dr-layout {
              grid-template-columns: 1fr;
            }
          }
          @media (max-width: 480px) {
            .dr-two,
            .dr-actions {
              grid-template-columns: 1fr;
            }
          }
          @media (prefers-reduced-motion: reduce) {
            .dr-die {
              animation: none;
            }
          }
        `}</style>
      </div>
    </ToolShell>
  );
}