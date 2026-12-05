"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

type DiceTerm = { sign: 1 | -1; count: number; sides: number; fixed?: number };
type DiceGroup = { notation: string; sign: 1 | -1; values: number[]; fixed?: number };
type RollRecord = { expression: string; total: number; groups: DiceGroup[]; rolledAt: string };

function secureInt(max: number): number {
  if (!Number.isInteger(max) || max < 1) throw new Error("Random range must be a positive whole number.");
  if (!globalThis.crypto?.getRandomValues) throw new Error("Secure random numbers are unavailable in this browser.");
  const limit = Math.floor(0x100000000 / max) * max;
  const value = new Uint32Array(1);
  do globalThis.crypto.getRandomValues(value); while (value[0] >= limit);
  return value[0] % max;
}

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
    const match = /^(?:(\d*)d(%|\d+)|(\d+))/.exec(source.slice(position));
    if (!match) throw new Error(`Invalid dice term near "${source.slice(position)}".`);
    position += match[0].length;
    if (match[3]) {
      const fixed = Number(match[3]);
      if (!Number.isSafeInteger(fixed) || fixed > 1000000) throw new Error("Modifiers must be whole numbers no greater than 1,000,000.");
      terms.push({ sign, count: 0, sides: 0, fixed });
    } else {
      const count = match[1] ? Number(match[1]) : 1;
      const sides = match[2] === "%" ? 100 : Number(match[2]);
      if (!Number.isInteger(count) || count < 1 || count > 100) throw new Error("Each dice term must roll between 1 and 100 dice.");
      if (!Number.isInteger(sides) || sides < 2 || sides > 1000) throw new Error("Die sides must be between 2 and 1,000.");
      terms.push({ sign, count, sides });
    }
    if (position < source.length && source[position] !== "+" && source[position] !== "-") {
      throw new Error(`Unexpected character "${source[position]}" in dice notation.`);
    }
  }
  if (!terms.length || terms.reduce((sum, term) => sum + term.count, 0) > 100) {
    throw new Error("Roll no more than 100 dice at a time.");
  }
  return terms;
}

function downloadRecord(record: RollRecord) {
  const blob = new Blob([JSON.stringify(record, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "dice-roll.json";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function DiceRoller() {
  const [expression, setExpression] = useState("2d6+1");
  const [latest, setLatest] = useState<RollRecord | null>(null);
  const [history, setHistory] = useState<RollRecord[]>([]);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  function reset() {
    setExpression("2d6+1");
    setLatest(null);
    setHistory([]);
    setError("");
    setStatus("");
  }

  function rollDice() {
    setError("");
    setStatus("");
    try {
      const terms = parseDiceNotation(expression);
      let total = 0;
      const groups = terms.map((term): DiceGroup => {
        const values = term.fixed === undefined
          ? Array.from({ length: term.count }, () => secureInt(term.sides) + 1)
          : [];
        const subtotal = term.fixed ?? values.reduce((sum, value) => sum + value, 0);
        total += term.sign * subtotal;
        const magnitude = term.fixed === undefined ? `${term.count === 1 ? "" : term.count}d${term.sides === 100 ? "%" : term.sides}` : String(term.fixed);
        return { notation: `${term.sign < 0 ? "−" : terms.indexOf(term) > 0 ? "+" : ""}${magnitude}`, sign: term.sign, values, fixed: term.fixed };
      });
      const record = { expression: expression.trim(), total, groups, rolledAt: new Date().toISOString() };
      setLatest(record);
      setHistory((current) => [record, ...current].slice(0, 10));
      setStatus(`Rolled ${groups.reduce((sum, group) => sum + group.values.length, 0)} dice with secure browser randomness.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Invalid dice notation.");
    }
  }

  return (
    <ToolShell title="Dice Roller" onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div><span className="suite-eyebrow">EVERYDAY TOOLKIT · FAST & PRIVATE</span><p>Build a dice expression, inspect every die, and revisit your recent rolls.</p></div>
          <span className="suite-local-badge">Secure randomness · stays local</span>
        </div>
        <div className="suite-grid dice-workspace-grid">
          <section className="suite-card">
            <h3>Dice notation</h3>
            <label className="suite-field">
              <span>Expression</span>
              <input
                className="tool-input suite-code-input"
                value={expression}
                onChange={(event) => setExpression(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter") rollDice(); }}
                aria-describedby="dice-expression-help"
                placeholder="2d6+1d4-2"
              />
            </label>
            <p className="suite-muted" id="dice-expression-help">Use d4, 2d6, d%, and whole-number modifiers (for example 2d6+1d4-2). Up to 100 dice per roll.</p>
            <div className="suite-segment" aria-label="Dice presets">
              {["d4", "d6", "d8", "d10", "d12", "d20", "d100", "d%"].map((preset) => (
                <button key={preset} type="button" onClick={() => setExpression(preset === "d6" ? "2d6" : preset)}>{preset}</button>
              ))}
            </div>
            <button type="button" className="btn" onClick={rollDice}>Roll dice</button>
          </section>
          <section className="suite-card" aria-live="polite">
            <div className="suite-output-heading"><h3>Latest result</h3>{latest && <button type="button" className="tool-secondary-button" onClick={() => downloadRecord(latest)}>Export roll</button>}</div>
            <div className="suite-age-hero"><strong>{latest?.total ?? "—"}</strong><span>total</span></div>
            {latest ? (
              <div className="dice-breakdown">
                <p className="suite-muted"><code>{latest.expression}</code> · {new Date(latest.rolledAt).toLocaleTimeString()}</p>
                {latest.groups.map((group, index) => (
                  <div className="dice-breakdown-row" key={`${group.notation}-${index}`}>
                    <strong>{group.notation}</strong>
                    {group.fixed === undefined
                      ? <div className="suite-dice-results" aria-label={`${group.notation} individual results`}>{group.values.map((value, dieIndex) => <span key={dieIndex}>{value}</span>)}</div>
                      : <span className="dice-modifier">{group.sign < 0 ? "−" : "+"}{group.fixed}</span>}
                    {group.fixed === undefined && <span className="dice-subtotal">subtotal {group.sign < 0 ? "−" : ""}{group.values.reduce((sum, value) => sum + value, 0)}</span>}
                  </div>
                ))}
              </div>
            ) : <p className="suite-muted">Your dice and total will appear here.</p>}
          </section>
        </div>
        {history.length > 0 && (
          <section className="suite-card dice-history">
            <div className="suite-output-heading"><div><h3>Recent rolls</h3><span className="suite-muted">Last {history.length} rolls · held for this page session</span></div><button type="button" className="tool-secondary-button" onClick={() => setHistory([])}>Clear history</button></div>
            <ol>{history.map((roll, index) => <li key={`${roll.rolledAt}-${index}`}><code>{roll.expression}</code><span>{roll.total}</span><time dateTime={roll.rolledAt}>{new Date(roll.rolledAt).toLocaleTimeString()}</time></li>)}</ol>
          </section>
        )}
        {(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
      </div>
      <style jsx>{`
        .dice-workspace-grid{grid-template-columns:minmax(0,.82fr) minmax(0,1.18fr)}
        .suite-age-hero{display:flex;align-items:baseline;gap:12px;padding:4px 0 12px;color:#172033}
        .suite-age-hero strong{font-size:clamp(2.4rem,8vw,4rem);line-height:1;color:var(--accent);letter-spacing:-.06em}
        .suite-age-hero span{color:var(--text-muted);font-weight:600}
        .suite-dice-results{display:flex;flex-wrap:wrap;gap:6px;margin:0}
        .suite-dice-results span{display:grid;place-items:center;min-width:34px;height:34px;padding:0 7px;border:1px solid #f1c0aa;border-radius:10px;color:#a84424;background:#fff5ef;font-size:13px;font-weight:800}
        .dice-breakdown{display:grid;gap:10px}
        .dice-breakdown>p{margin:0}
        .dice-breakdown-row{display:flex;align-items:center;gap:9px;flex-wrap:wrap;padding:9px 0;border-top:1px solid #edf0f4}
        .dice-breakdown-row>strong{min-width:38px;color:#172033;font:700 12px ui-monospace,SFMono-Regular,Consolas,monospace}
        .dice-modifier{color:#39465c;font-weight:700}
        .dice-subtotal{margin-left:auto;color:var(--text-muted);font-size:10px}
        .dice-history ol{display:grid;gap:0;margin:0;padding:0;list-style:none}
        .dice-history li{display:flex;align-items:center;gap:12px;padding:9px 0;border-top:1px solid #edf0f4}
        .dice-history li code{flex:1;color:#39465c;font-size:11px}
        .dice-history li>span{color:var(--accent);font-weight:800}
        .dice-history time{color:var(--text-muted);font-size:10px}
        @media(max-width:720px){.dice-workspace-grid{grid-template-columns:minmax(0,1fr)}}
      `}</style>
    </ToolShell>
  );
}
