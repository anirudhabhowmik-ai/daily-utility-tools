"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import ToolShell from "../ToolShell";

const MAX_FLIPS = 10000;
const SLIDER_MAX = 1000;
const GRID_LIMIT = 500;
const HISTORY_LIMIT = 20;
const FLIP_MS = 1400;
const STORAGE_KEY = "coin-flip-settings-v1";
const COUNT_PRESETS = [1, 10, 100, 1000, 10000];

type Side = "Heads" | "Tails";
type Call = "none" | Side;
type Batch = {
  id: string;
  count: number;
  heads: number;
  tails: number;
  longest: number;
  longestSide: Side;
  currentStreak: number;
  ending: Side;
  chance: number;
  called: Call;
  correct: number;
  flippedAt: string;
};

// ---------- Randomness and maths ----------

function secureInt(max: number): number {
  if (!globalThis.crypto?.getRandomValues) throw new Error("Secure random numbers are unavailable in this browser.");
  const limit = Math.floor(0x100000000 / max) * max;
  const value = new Uint32Array(1);
  do globalThis.crypto.getRandomValues(value);
  while (value[0] >= limit);
  return value[0] % max;
}

/** One toss with the given heads chance (percent, in 0.1 steps) using unbiased secure randomness. */
function secureSide(chance: number): Side {
  return secureInt(1000) < Math.round(chance * 10) ? "Heads" : "Tails";
}

function erfc(x: number) {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) * Math.exp(-ax * ax);
  return 1 - sign * y;
}

function summarize(results: Side[], chance: number, called: Call): Batch {
  const heads = results.filter((side) => side === "Heads").length;
  let longest = 0;
  let longestSide: Side = results[0];
  let streak = 0;
  results.forEach((side, index) => {
    streak = index > 0 && side === results[index - 1] ? streak + 1 : 1;
    if (streak > longest) {
      longest = streak;
      longestSide = side;
    }
  });
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    count: results.length,
    heads,
    tails: results.length - heads,
    longest,
    longestSide,
    currentStreak: streak,
    ending: results[results.length - 1],
    chance,
    called,
    correct: called === "none" ? 0 : results.filter((side) => side === called).length,
    flippedAt: new Date().toISOString(),
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function percent(value: number, digits = 1) {
  return `${value.toFixed(digits)}%`;
}

function sequenceText(flips: Side[]) {
  const text = flips.map((side) => (side === "Heads" ? "H" : "T")).join("");
  return text.length > 500 ? `${text.slice(0, 500)}… (first 500 of ${flips.length})` : text;
}

function downloadCsv(flips: Side[]) {
  let heads = 0;
  const rows = flips.map((side, index) => {
    if (side === "Heads") heads++;
    return `${index + 1},${side},${heads},${((heads / (index + 1)) * 100).toFixed(2)}`;
  });
  const csv = `flip,result,heads_so_far,heads_percent\r\n${rows.join("\r\n")}\r\n`;
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "coin-flips.csv";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Small components ----------

function Icon({ name }: { name: "copy" | "download" | "flip" }) {
  const common = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": true } as const;
  switch (name) {
    case "copy":
      return <svg {...common}><path d="M8 3h10a2 2 0 0 1 2 2v12h-2V5H8V3Zm-3 4h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" /></svg>;
    case "download":
      return <svg {...common}><path d="M11 3h2v9.2l3.3-3.3 1.4 1.4L12 16l-5.7-5.7 1.4-1.4 3.3 3.3V3ZM4 18h16v3H4v-3Z" /></svg>;
    case "flip":
      return <svg {...common}><path d="M12 4a8 8 0 0 1 7.5 5.2l1.9-.7-.8 4.6-3.8-2.7 1.8-.7A6 6 0 0 0 12 6V4Zm0 16a8 8 0 0 1-7.5-5.2l-1.9.7.8-4.6 3.8 2.7-1.8.7A6 6 0 0 0 12 18v2Z" /></svg>;
  }
}

function RunningChart({ flips, chance }: { flips: Side[]; chance: number }) {
  const width = 420;
  const height = 150;
  const pad = { left: 38, right: 10, top: 10, bottom: 22 };
  const step = Math.max(1, Math.ceil(flips.length / 200));
  const points: { x: number; y: number }[] = [];
  let heads = 0;
  flips.forEach((side, index) => {
    if (side === "Heads") heads++;
    const n = index + 1;
    if (n % step === 0 || n === flips.length) points.push({ x: n, y: (heads / n) * 100 });
  });
  const sx = (n: number) => pad.left + ((n - 1) / Math.max(1, flips.length - 1)) * (width - pad.left - pad.right);
  const sy = (value: number) => pad.top + (1 - value / 100) * (height - pad.top - pad.bottom);
  const path = points.map((point, index) => `${index ? "L" : "M"}${sx(point.x).toFixed(1)},${sy(point.y).toFixed(1)}`).join(" ");
  return (
    <svg className="cf-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Running percentage of heads across ${flips.length} flips, settling toward ${chance} percent`}>
      {[0, 50, 100].map((tick) => (
        <g key={tick}>
          <line x1={pad.left} x2={width - pad.right} y1={sy(tick)} y2={sy(tick)} className="cf-grid-line" />
          <text x={pad.left - 8} y={sy(tick) + 4} textAnchor="end" className="cf-axis">{tick}%</text>
        </g>
      ))}
      <line x1={pad.left} x2={width - pad.right} y1={sy(chance)} y2={sy(chance)} className="cf-expected" />
      <path d={path} className="cf-line" />
      <text x={pad.left} y={height - 4} className="cf-axis">Flip 1</text>
      <text x={width - pad.right} y={height - 4} textAnchor="end" className="cf-axis">Flip {flips.length.toLocaleString()}</text>
    </svg>
  );
}

export default function CoinFlip() {
  const [countInput, setCountInput] = useState("1");
  const [chance, setChance] = useState(50);
  const [call, setCall] = useState<Call>("none");
  const [flips, setFlips] = useState<Side[]>([]);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [history, setHistory] = useState<Batch[]>([]);
  const [flipping, setFlipping] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [loaded, setLoaded] = useState(false);
  const timerRef = useRef<number | null>(null);

  const flipCount = clamp(Math.floor(Number(countInput)) || 1, 1, MAX_FLIPS);
  const weighted = chance !== 50;

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { count?: unknown; chance?: unknown; call?: unknown };
        if (typeof saved.count === "number") setCountInput(String(clamp(Math.floor(saved.count), 1, MAX_FLIPS)));
        if (typeof saved.chance === "number") setChance(clamp(Math.round(saved.chance * 10) / 10, 0, 100));
        if (saved.call === "none" || saved.call === "Heads" || saved.call === "Tails") setCall(saved.call);
      }
    } catch {
      /* ignore */
    }
    setLoaded(true);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ count: flipCount, chance, call }));
    } catch {
      /* ignore */
    }
  }, [flipCount, chance, call, loaded]);

  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(""), 4000);
    return () => window.clearTimeout(timer);
  }, [status]);

  function reset() {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setCountInput("1");
    setChance(50);
    setCall("none");
    setFlips([]);
    setBatch(null);
    setHistory([]);
    setFlipping(false);
    setError("");
    setStatus("");
  }

  function flipCoins() {
    if (flipping) return;
    setError("");
    setStatus("");
    try {
      const results = Array.from({ length: flipCount }, () => secureSide(chance));
      const last = results[results.length - 1];
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      setRotation((previous) => Math.ceil(previous / 360) * 360 + (reduce ? 0 : 1800) + (last === "Tails" ? 180 : 0));

      const commit = () => {
        const latest = summarize(results, chance, call);
        setFlips(results);
        setBatch(latest);
        setHistory((current) => [latest, ...current].slice(0, HISTORY_LIMIT));
        setFlipping(false);
        timerRef.current = null;
        setStatus(`Completed ${results.length.toLocaleString()} independent flip${results.length === 1 ? "" : "s"} using secure browser randomness.`);
      };

      if (reduce) {
        commit();
      } else {
        setFlipping(true);
        timerRef.current = window.setTimeout(commit, FLIP_MS);
      }
    } catch (caught) {
      setFlipping(false);
      setError(caught instanceof Error ? caught.message : "The coin flip could not be completed.");
    }
  }

  async function copyResults() {
    if (!batch) return;
    const lines = [
      `Coin flip: ${batch.count.toLocaleString()} flip${batch.count === 1 ? "" : "s"}: ${batch.heads} Heads, ${batch.tails} Tails (${percent((batch.heads / batch.count) * 100)} heads)`,
      `Longest streak: ${batch.longest} ${batch.longestSide}`,
      batch.chance !== 50 ? `Weighted coin: ${batch.chance}% heads` : "Fair coin: 50% heads",
      `Sequence: ${sequenceText(flips)}`,
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setStatus("Results copied.");
    } catch {
      setStatus("Copy is unavailable in this browser.");
    }
  }

  function exportCsv() {
    if (!flips.length) return;
    downloadCsv(flips);
    setStatus("CSV downloaded.");
  }

  // ---------- Derived stats ----------

  const headsShare = batch ? (batch.heads / batch.count) * 100 : 0;
  const expectedHeads = batch ? (batch.count * batch.chance) / 100 : 0;
  const analysis = useMemo(() => {
    if (!batch || batch.count < 20) return null;
    const p = batch.chance / 100;
    const sd = Math.sqrt(batch.count * p * (1 - p));
    if (sd === 0) return null;
    const z = (batch.heads - batch.count * p) / sd;
    const pValue = erfc(Math.abs(z) / Math.SQRT2);
    const verdict = pValue >= 0.05 ? "Ordinary" : pValue >= 0.001 ? "Unusual, but it happens" : "Very unusual";
    return { z, pValue, verdict };
  }, [batch]);

  const allFlips = history.reduce((sum, item) => sum + item.count, 0);
  const allHeads = history.reduce((sum, item) => sum + item.heads, 0);
  const calledBatches = history.filter((item) => item.called !== "none");
  const calledFlips = calledBatches.reduce((sum, item) => sum + item.count, 0);
  const calledRight = calledBatches.reduce((sum, item) => sum + item.correct, 0);

  const headline = flipping ? "Flipping…" : !batch ? "Tap the coin" : batch.count === 1 ? batch.ending : `${batch.heads.toLocaleString()} Heads · ${batch.tails.toLocaleString()} Tails`;
  const callLine =
    batch && !flipping && batch.called !== "none"
      ? batch.count === 1
        ? batch.correct === 1
          ? `You called ${batch.called}. Correct.`
          : `You called ${batch.called}. Not this time.`
        : `Your call, ${batch.called}, matched ${batch.correct.toLocaleString()} of ${batch.count.toLocaleString()} flips.`
      : "";

  const shown = flips.slice(0, GRID_LIMIT);

  return (
    <ToolShell title="Coin Flip" onReset={reset} wide>
      <div className="cf">
        <header className="cf-head">
          <div>
            <h2>Flip a coin, or thousands</h2>
            <p>Run one toss or a big batch, then see how the results compare with the odds. Every flip uses your browser&apos;s secure random numbers and nothing leaves your device.</p>
          </div>
          <span className="cf-badge">Secure randomness</span>
        </header>

        <div className="cf-layout">
          <section className="cf-card cf-toss" aria-label="Flip settings">
            <div className="cf-scene">
              <button type="button" className={`cf-coin-btn ${flipping ? "is-flipping" : ""}`} onClick={flipCoins} disabled={flipping} aria-label={flipCount === 1 ? "Flip coin" : `Flip ${flipCount.toLocaleString()} coins`}>
                <span className="cf-coin" style={{ "--rot": `${rotation}deg` } as CSSProperties}>
                  <span className="cf-face cf-heads">H</span>
                  <span className="cf-face cf-tails">T</span>
                </span>
              </button>
              <div className="cf-result">
                <strong>{headline}</strong>
                {callLine && <span className={batch && batch.correct > 0 && batch.count === 1 ? "is-win" : ""}>{callLine}</span>}
              </div>
            </div>

            <button type="button" className="cf-primary" onClick={flipCoins} disabled={flipping}>
              <Icon name="flip" />
              {flipping ? "Flipping…" : flipCount === 1 ? "Flip coin" : `Flip ${flipCount.toLocaleString()} coins`}
            </button>
            {weighted && <p className="cf-warn">Weighted coin on: {chance}% heads. Turn it off under Advanced for a fair 50/50 flip.</p>}

            <div className="cf-group">
              <div className="cf-label-row">
                <label htmlFor="cf-count">Number of flips</label>
                <input
                  id="cf-count"
                  className="cf-number"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_FLIPS}
                  value={countInput}
                  onChange={(event) => setCountInput(event.target.value)}
                  onBlur={() => setCountInput(String(flipCount))}
                />
              </div>
              <input
                aria-label="Number of coin flips"
                className="cf-range"
                type="range"
                min={1}
                max={SLIDER_MAX}
                value={Math.min(flipCount, SLIDER_MAX)}
                style={{ "--fill": `${((Math.min(flipCount, SLIDER_MAX) - 1) / (SLIDER_MAX - 1)) * 100}%` } as CSSProperties}
                onChange={(event) => setCountInput(event.target.value)}
              />
              <div className="cf-chips" role="group" aria-label="Quick amounts">
                {COUNT_PRESETS.map((value) => (
                  <button key={value} type="button" className={`cf-chip ${flipCount === value ? "is-on" : ""}`} aria-pressed={flipCount === value} onClick={() => setCountInput(String(value))}>
                    {value.toLocaleString()}
                  </button>
                ))}
              </div>
            </div>

            <div className="cf-group">
              <span className="cf-label">Your call (optional)</span>
              <div className="cf-segment" role="group" aria-label="Your call">
                {(["none", "Heads", "Tails"] as const).map((option) => (
                  <button key={option} type="button" className={call === option ? "is-on" : ""} aria-pressed={call === option} onClick={() => setCall(option)}>
                    {option === "none" ? "No call" : option}
                  </button>
                ))}
              </div>
            </div>

            <details className="cf-advanced">
              <summary>Advanced: weighted coin</summary>
              <div className="cf-group">
                <div className="cf-label-row">
                  <label htmlFor="cf-chance">Chance of heads</label>
                  <output htmlFor="cf-chance">{chance}%</output>
                </div>
                <input
                  id="cf-chance"
                  className="cf-range"
                  type="range"
                  min={0}
                  max={100}
                  step={0.5}
                  value={chance}
                  style={{ "--fill": `${chance}%` } as CSSProperties}
                  onChange={(event) => setChance(Number(event.target.value))}
                />
                <p className="cf-note">For simulations and teaching. A real coin is fair at 50%.</p>
                <button type="button" className="cf-chip" onClick={() => setChance(50)} disabled={!weighted}>Make fair (50%)</button>
              </div>
            </details>
          </section>

          <section className="cf-card" aria-label="Latest batch" aria-live="polite">
            <div className="cf-card-head">
              <h3>Latest batch</h3>
              {batch && (
                <div className="cf-actions">
                  <button type="button" className="cf-btn" onClick={() => void copyResults()}><Icon name="copy" />Copy</button>
                  <button type="button" className="cf-btn" onClick={exportCsv}><Icon name="download" />CSV</button>
                </div>
              )}
            </div>

            {batch ? (
              <>
                <div className="cf-tiles">
                  <div className="cf-tile is-heads">
                    <strong>{batch.heads.toLocaleString()}</strong>
                    <span>Heads · {percent(headsShare)}</span>
                    <div className="cf-bar"><span style={{ width: `${headsShare}%` }} /></div>
                  </div>
                  <div className="cf-tile">
                    <strong>{batch.tails.toLocaleString()}</strong>
                    <span>Tails · {percent(100 - headsShare)}</span>
                    <div className="cf-bar is-tails"><span style={{ width: `${100 - headsShare}%` }} /></div>
                  </div>
                </div>

                <dl className="cf-facts">
                  <div><dt>Current streak</dt><dd>{batch.currentStreak} {batch.ending}</dd></div>
                  <div><dt>Longest streak</dt><dd>{batch.longest} {batch.longestSide}</dd></div>
                  <div><dt>Expected heads</dt><dd>{expectedHeads.toLocaleString(undefined, { maximumFractionDigits: 1 })} of {batch.count.toLocaleString()}</dd></div>
                  <div><dt>Odds each toss</dt><dd>{batch.chance}% heads · {percent(100 - batch.chance, batch.chance % 1 ? 1 : 0)} tails</dd></div>
                </dl>

                {analysis && (
                  <div className="cf-analysis">
                    <div>
                      <strong>{analysis.verdict}</strong>
                      <span>
                        {batch.heads.toLocaleString()} heads is {Math.abs(analysis.z).toFixed(2)} standard deviations {analysis.z >= 0 ? "above" : "below"} the expected {expectedHeads.toLocaleString(undefined, { maximumFractionDigits: 1 })}.
                        About {analysis.pValue < 0.001 ? "less than 0.1" : (analysis.pValue * 100).toFixed(1)}% of batches this size land this far from the expected count or further (normal approximation).
                      </span>
                    </div>
                  </div>
                )}

                {batch.count >= 10 && (
                  <div className="cf-group">
                    <span className="cf-label">Running share of heads</span>
                    <RunningChart flips={flips} chance={batch.chance} />
                    <p className="cf-note">Short runs wobble. As flips pile up, the line settles near the dashed odds line.</p>
                  </div>
                )}

                <div className="cf-group">
                  <span className="cf-label">
                    {flips.length > GRID_LIMIT ? `First ${GRID_LIMIT.toLocaleString()} of ${flips.length.toLocaleString()} flips` : `All ${flips.length.toLocaleString()} flip${flips.length === 1 ? "" : "s"}`}
                  </span>
                  <ol className="cf-grid" aria-label="Individual flip results">
                    {shown.map((side, index) => (
                      <li key={index} className={side === "Heads" ? "is-heads" : "is-tails"} title={`Flip ${index + 1}: ${side}`} aria-label={`Flip ${index + 1}: ${side}`}>
                        {side === "Heads" ? "H" : "T"}
                      </li>
                    ))}
                  </ol>
                  {flips.length > GRID_LIMIT && <p className="cf-note">Export the CSV to get every flip.</p>}
                </div>
              </>
            ) : (
              <p className="cf-empty">Flip the coin to see totals, streaks, how the result compares with the odds, and a chart of the running share of heads.</p>
            )}
          </section>
        </div>

        {history.length > 0 && (
          <section className="cf-card" aria-label="Recent batches">
            <div className="cf-card-head">
              <div>
                <h3>Recent batches</h3>
                <span className="cf-note">Last {history.length} this session. Not saved.</span>
              </div>
              <button type="button" className="cf-btn" onClick={() => setHistory([])}>Clear history</button>
            </div>
            <div className="cf-summary">
              <div><span>Flips in history</span><strong>{allFlips.toLocaleString()}</strong></div>
              <div><span>Observed heads</span><strong>{percent(allFlips ? (allHeads / allFlips) * 100 : 0)}</strong></div>
              <div><span>Calls correct</span><strong>{calledFlips ? `${calledRight.toLocaleString()} / ${calledFlips.toLocaleString()}` : "No calls"}</strong></div>
            </div>
            <ol className="cf-history">
              {history.map((item) => (
                <li key={item.id}>
                  <time dateTime={item.flippedAt}>{new Date(item.flippedAt).toLocaleTimeString()}</time>
                  <span>{item.count.toLocaleString()} flip{item.count === 1 ? "" : "s"}</span>
                  <span>{item.heads.toLocaleString()} heads · {item.tails.toLocaleString()} tails</span>
                  <span>Longest streak: {item.longest}</span>
                  {item.chance !== 50 && <span className="cf-tag">Weighted {item.chance}%</span>}
                  {item.called !== "none" && <span className="cf-tag">Called {item.called}: {item.correct.toLocaleString()}</span>}
                </li>
              ))}
            </ol>
            <p className="cf-note">History describes what happened. It does not predict the next toss, because every flip is independent.</p>
          </section>
        )}

        {(error || status) && <p className={`cf-message ${error ? "is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}

        <style jsx global>{`
          .cf {
            --bg: #0f1217;
            --panel: #171b22;
            --raised: #212630;
            --line: #2c333f;
            --ink: #eceff4;
            --muted: #9aa4b5;
            --accent: #ff5a1f;
            --accent-strong: #e64a14;
            --accent-ink: #ffffff;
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
          .cf *,
          .cf *::before,
          .cf *::after {
            box-sizing: border-box;
          }
          .cf-head {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 16px;
            flex-wrap: wrap;
          }
          .cf-head h2 {
            margin: 0 0 4px;
            font-size: 1.5rem;
            line-height: 1.2;
            letter-spacing: -0.01em;
            color: var(--ink);
          }
          .cf-head p {
            margin: 0;
            max-width: 64ch;
            color: var(--muted);
          }
          .cf-badge {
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
          .cf-badge::before {
            content: "";
            width: 7px;
            height: 7px;
            background: var(--accent);
            border-radius: 50%;
            box-shadow: 0 0 0 4px rgba(255, 90, 31, 0.22);
          }
          .cf-layout {
            display: grid;
            grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr);
            gap: 20px;
            align-items: start;
          }
          .cf-card {
            display: grid;
            gap: 18px;
            padding: 24px;
            background: var(--panel);
            border: 1px solid var(--line);
            border-radius: 22px;
            box-shadow: 0 24px 48px -32px rgba(0, 0, 0, 0.7), inset 0 1px 0 rgba(255, 255, 255, 0.05);
          }
          .cf-card h3 {
            margin: 0;
            font-size: 1.05rem;
            color: var(--ink);
          }
          .cf-card-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            flex-wrap: wrap;
          }
          .cf-actions {
            display: flex;
            gap: 8px;
          }
          .cf-scene {
            display: grid;
            justify-items: center;
            gap: 16px;
            padding: 8px 0 4px;
          }
          .cf-coin-btn {
            width: 168px;
            height: 168px;
            padding: 0;
            background: transparent;
            border: 0;
            border-radius: 50%;
            perspective: 900px;
          }
          .cf-coin-btn.is-flipping {
            animation: cf-toss 1.4s cubic-bezier(0.3, 0.7, 0.4, 1);
          }
          .cf-coin {
            position: relative;
            display: block;
            width: 100%;
            height: 100%;
            transform-style: preserve-3d;
            transform: rotateX(var(--rot, 0deg));
            transition: transform 1.4s cubic-bezier(0.2, 0.7, 0.2, 1);
          }
          .cf-face {
            position: absolute;
            inset: 0;
            display: grid;
            place-items: center;
            border-radius: 50%;
            backface-visibility: hidden;
            -webkit-backface-visibility: hidden;
            font-size: 4.5rem;
            font-weight: 800;
            letter-spacing: -0.02em;
          }
          .cf-heads {
            color: #ffffff;
            background: var(--accent);
            box-shadow: inset 0 0 0 8px var(--accent-strong), inset 0 0 0 11px rgba(255, 255, 255, 0.35), 0 20px 40px -18px rgba(255, 90, 31, 0.7);
          }
          .cf-tails {
            color: var(--ink);
            background: var(--raised);
            transform: rotateX(180deg);
            box-shadow: inset 0 0 0 8px #2a3140, inset 0 0 0 11px rgba(255, 255, 255, 0.18), 0 20px 40px -18px rgba(0, 0, 0, 0.8);
          }
          .cf-result {
            display: grid;
            justify-items: center;
            gap: 2px;
            min-height: 3.2rem;
            text-align: center;
          }
          .cf-result strong {
            font-size: 1.5rem;
            line-height: 1.2;
            font-variant-numeric: tabular-nums;
          }
          .cf-result span {
            color: var(--muted);
            font-size: 0.9rem;
          }
          .cf-result span.is-win {
            color: var(--accent);
            font-weight: 600;
          }
          @keyframes cf-toss {
            0% {
              transform: translateY(0) scale(1);
            }
            40% {
              transform: translateY(-46px) scale(1.12);
            }
            100% {
              transform: translateY(0) scale(1);
            }
          }
          .cf button {
            font: inherit;
            cursor: pointer;
          }
          .cf button:disabled {
            opacity: 0.5;
            cursor: not-allowed;
          }
          .cf-primary {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            width: 100%;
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
          .cf-primary:not(:disabled):hover {
            background: var(--accent-strong);
          }
          .cf-warn {
            margin: 0;
            padding: 10px 12px;
            color: var(--accent);
            background: rgba(255, 90, 31, 0.1);
            border: 1px solid rgba(255, 90, 31, 0.4);
            border-radius: 10px;
            font-size: 0.875rem;
          }
          .cf-group {
            display: grid;
            gap: 10px;
          }
          .cf-label,
          .cf-label-row label {
            color: var(--muted);
            font-size: 0.875rem;
          }
          .cf-label-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
          }
          .cf-label-row output {
            font-weight: 600;
            font-variant-numeric: tabular-nums;
          }
          .cf-number {
            width: 110px;
            height: 38px;
            padding: 0 10px;
            color: var(--ink);
            text-align: right;
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 10px;
            font: inherit;
            font-variant-numeric: tabular-nums;
          }
          .cf-chips {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
          }
          .cf-chip {
            min-height: 36px;
            padding: 0 14px;
            color: var(--ink);
            background: var(--raised);
            border: 1px solid var(--line);
            border-radius: 10px;
            font-size: 0.875rem;
            font-variant-numeric: tabular-nums;
            transition: background 0.15s, border-color 0.15s;
          }
          .cf-chip:not(:disabled):hover {
            border-color: var(--muted);
          }
          .cf-chip.is-on {
            color: var(--accent);
            background: rgba(255, 90, 31, 0.12);
            border-color: var(--accent);
          }
          .cf-segment {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 4px;
            padding: 4px;
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 12px;
          }
          .cf-segment button {
            height: 38px;
            color: var(--muted);
            background: transparent;
            border: 0;
            border-radius: 8px;
            font-weight: 600;
          }
          .cf-segment button.is-on {
            color: var(--accent-ink);
            background: var(--accent);
          }
          .cf-range {
            width: 100%;
            height: 20px;
            margin: 0;
            background: transparent;
            -webkit-appearance: none;
            appearance: none;
          }
          .cf-range::-webkit-slider-runnable-track {
            height: 6px;
            border-radius: 999px;
            background: linear-gradient(to right, var(--accent) var(--fill), var(--raised) var(--fill));
          }
          .cf-range::-moz-range-track {
            height: 6px;
            border-radius: 999px;
            background: var(--raised);
          }
          .cf-range::-moz-range-progress {
            height: 6px;
            border-radius: 999px;
            background: var(--accent);
          }
          .cf-range::-webkit-slider-thumb {
            -webkit-appearance: none;
            width: 18px;
            height: 18px;
            margin-top: -6px;
            background: var(--ink);
            border: 3px solid var(--bg);
            border-radius: 50%;
            box-shadow: 0 0 0 1px var(--muted);
          }
          .cf-range::-moz-range-thumb {
            width: 14px;
            height: 14px;
            background: var(--ink);
            border: 3px solid var(--bg);
            border-radius: 50%;
            box-shadow: 0 0 0 1px var(--muted);
          }
          .cf-advanced {
            padding-top: 14px;
            border-top: 1px solid var(--line);
          }
          .cf-advanced summary {
            margin-bottom: 12px;
            color: var(--muted);
            font-size: 0.9rem;
            cursor: pointer;
          }
          .cf-btn {
            display: inline-flex;
            align-items: center;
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
          .cf-btn:hover {
            border-color: var(--muted);
          }
          .cf-tiles {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 12px;
          }
          .cf-tile {
            display: grid;
            gap: 4px;
            padding: 16px;
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 16px;
          }
          .cf-tile.is-heads {
            border-color: rgba(255, 90, 31, 0.5);
          }
          .cf-tile strong {
            font-size: 2rem;
            line-height: 1.1;
            font-variant-numeric: tabular-nums;
          }
          .cf-tile.is-heads strong {
            color: var(--accent);
          }
          .cf-tile > span {
            color: var(--muted);
            font-size: 0.85rem;
          }
          .cf-bar {
            height: 6px;
            margin-top: 6px;
            overflow: hidden;
            background: var(--raised);
            border-radius: 999px;
          }
          .cf-bar span {
            display: block;
            height: 100%;
            background: var(--accent);
            border-radius: inherit;
          }
          .cf-bar.is-tails span {
            background: var(--muted);
          }
          .cf-facts {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 0 20px;
            margin: 0;
          }
          .cf-facts div {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            gap: 12px;
            padding: 10px 0;
            border-top: 1px solid var(--line);
          }
          .cf-facts dt {
            color: var(--muted);
            font-size: 0.85rem;
          }
          .cf-facts dd {
            margin: 0;
            font-weight: 600;
            text-align: right;
            font-variant-numeric: tabular-nums;
          }
          .cf-analysis {
            padding: 14px 16px;
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 14px;
          }
          .cf-analysis div {
            display: grid;
            gap: 4px;
          }
          .cf-analysis span {
            color: var(--muted);
            font-size: 0.875rem;
          }
          .cf-chart {
            width: 100%;
            height: auto;
            padding: 8px;
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 14px;
          }
          .cf-grid-line {
            stroke: var(--line);
            stroke-width: 1;
          }
          .cf-expected {
            stroke: var(--muted);
            stroke-width: 1;
            stroke-dasharray: 4 4;
          }
          .cf-line {
            fill: none;
            stroke: var(--accent);
            stroke-width: 2;
            stroke-linejoin: round;
            stroke-linecap: round;
          }
          .cf-axis {
            fill: var(--muted);
            font-size: 10px;
          }
          .cf-grid {
            display: flex;
            flex-wrap: wrap;
            gap: 5px;
            max-height: 220px;
            margin: 0;
            padding: 2px;
            overflow: auto;
            list-style: none;
          }
          .cf-grid li {
            display: grid;
            place-items: center;
            width: 28px;
            height: 28px;
            border: 1px solid var(--line);
            border-radius: 8px;
            font-size: 0.75rem;
            font-weight: 700;
          }
          .cf-grid li.is-heads {
            color: var(--accent);
            background: rgba(255, 90, 31, 0.12);
            border-color: rgba(255, 90, 31, 0.5);
          }
          .cf-grid li.is-tails {
            color: var(--muted);
            background: var(--raised);
          }
          .cf-note {
            margin: 0;
            color: var(--muted);
            font-size: 0.85rem;
          }
          .cf-empty {
            margin: 0;
            padding: 24px 0;
            color: var(--muted);
          }
          .cf-summary {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 10px;
          }
          .cf-summary div {
            display: grid;
            gap: 2px;
            padding: 12px 14px;
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 12px;
          }
          .cf-summary span {
            color: var(--muted);
            font-size: 0.8rem;
          }
          .cf-summary strong {
            font-variant-numeric: tabular-nums;
          }
          .cf-history {
            display: grid;
            margin: 0;
            padding: 0;
            list-style: none;
          }
          .cf-history li {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 8px 16px;
            padding: 10px 0;
            border-top: 1px solid var(--line);
            font-size: 0.9rem;
          }
          .cf-history time {
            color: var(--muted);
            font-variant-numeric: tabular-nums;
          }
          .cf-history li span:first-of-type {
            font-weight: 600;
          }
          .cf-tag {
            padding: 2px 10px;
            color: var(--accent);
            background: rgba(255, 90, 31, 0.12);
            border: 1px solid rgba(255, 90, 31, 0.4);
            border-radius: 999px;
            font-size: 0.78rem;
          }
          .cf-message {
            margin: 0;
            color: var(--accent);
            font-size: 0.9rem;
          }
          .cf-message.is-error {
            color: var(--danger);
          }
          .cf button:focus-visible,
          .cf summary:focus-visible,
          .cf-number:focus-visible,
          .cf-range:focus-visible {
            outline: 2px solid var(--accent);
            outline-offset: 2px;
          }
          @media (max-width: 860px) {
            .cf {
              padding: 16px;
            }
            .cf-layout {
              grid-template-columns: 1fr;
            }
          }
          @media (max-width: 520px) {
            .cf-facts,
            .cf-summary {
              grid-template-columns: 1fr;
            }
          }
          @media (prefers-reduced-motion: reduce) {
            .cf-coin {
              transition: none;
            }
            .cf-coin-btn.is-flipping {
              animation: none;
            }
          }
        `}</style>
      </div>
    </ToolShell>
  );
}