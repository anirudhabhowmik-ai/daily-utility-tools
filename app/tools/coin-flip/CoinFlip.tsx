"use client";

import { useRef, useState } from "react";
import ToolShell from "../ToolShell";

type Side = "Heads" | "Tails";
type Batch = { id: string; count: number; heads: number; tails: number; longest: number; ending: Side; flippedAt: string };

function secureInt(max: number): number {
  if (!globalThis.crypto?.getRandomValues) throw new Error("Secure random numbers are unavailable in this browser.");
  const limit = Math.floor(0x100000000 / max) * max;
  const value = new Uint32Array(1);
  do globalThis.crypto.getRandomValues(value); while (value[0] >= limit);
  return value[0] % max;
}

function downloadCsv(flips: Side[]) {
  const csv = `flip,result\r\n${flips.map((side, index) => `${index + 1},${side}`).join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "coin-flips.csv";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function CoinFlip() {
  const batchCounter = useRef(0);
  const [flipCount, setFlipCount] = useState(1);
  const [flips, setFlips] = useState<Side[]>([]);
  const [batch, setBatch] = useState<Batch | null>(null);
  const [history, setHistory] = useState<Batch[]>([]);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  function reset() {
    setFlipCount(1);
    setFlips([]);
    setBatch(null);
    setHistory([]);
    setError("");
    setStatus("");
  }

  function flipCoins() {
    setError("");
    setStatus("");
    try {
      const results = Array.from({ length: flipCount }, () => secureInt(2) === 0 ? "Heads" as const : "Tails" as const);
      const heads = results.filter((side) => side === "Heads").length;
      let longest = 0;
      let streak = 0;
      results.forEach((side, index) => {
        streak = index > 0 && side === results[index - 1] ? streak + 1 : 1;
        longest = Math.max(longest, streak);
      });
      const latest: Batch = {
        id: `${Date.now()}-${++batchCounter.current}`,
        count: results.length,
        heads,
        tails: results.length - heads,
        longest,
        ending: results[results.length - 1],
        flippedAt: new Date().toISOString(),
      };
      setFlips(results);
      setBatch(latest);
      setHistory((current) => [latest, ...current].slice(0, 10));
      setStatus(`Completed ${results.length} independent flip${results.length === 1 ? "" : "s"} using secure browser randomness.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The coin flip could not be completed.");
    }
  }

  const allFlips = history.reduce((sum, item) => sum + item.count, 0);
  const allHeads = history.reduce((sum, item) => sum + item.heads, 0);
  const empiricalHeads = allFlips ? (allHeads / allFlips) * 100 : 0;
  const streakCount = flips.length ? flips.slice().reverse().findIndex((side) => side !== batch?.ending) : 0;
  const currentStreak = flips.length ? (streakCount < 0 ? flips.length : streakCount) : 0;

  return (
    <ToolShell title="Coin Flip" onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div><span className="suite-eyebrow">EVERYDAY TOOLKIT · FAST & PRIVATE</span><p>Run a single toss or a batch, then compare observed results with the coin&apos;s fair 50/50 probability.</p></div>
          <span className="suite-local-badge">Secure randomness · stays local</span>
        </div>
        <div className="suite-grid coin-workspace-grid">
          <section className="suite-card">
            <h3>Flip settings</h3>
            <label className="suite-field">
              <span>Number of flips · {flipCount}</span>
              <input aria-label="Number of coin flips" type="range" min="1" max="1000" value={flipCount} onChange={(event) => setFlipCount(Number(event.target.value))} />
            </label>
            <div className="coin-range-labels"><span>1 flip</span><span>1,000 flips</span></div>
            <p className="suite-muted">Every toss is independent. A fair coin has a 50% chance of heads and 50% chance of tails; short runs may not look evenly split.</p>
            <button type="button" className="btn" onClick={flipCoins}>Flip {flipCount === 1 ? "coin" : `${flipCount} coins`}</button>
            {batch && <div className="coin-probability-grid">
              <div><span>Observed heads</span><strong>{((batch.heads / batch.count) * 100).toFixed(1)}%</strong></div>
              <div><span>Fair chance each toss</span><strong>50% heads · 50% tails</strong></div>
              <div><span>Expected heads this batch</span><strong>{(batch.count / 2).toLocaleString(undefined, { maximumFractionDigits: 1 })} / {batch.count}</strong></div>
            </div>}
          </section>
          <section className="suite-card" aria-live="polite">
            <div className="suite-output-heading"><h3>Latest batch</h3>{flips.length > 0 && <button type="button" className="tool-secondary-button" onClick={() => downloadCsv(flips)}>Export CSV</button>}</div>
            {batch ? (
              <>
                <div className="suite-age-stats">
                  <div><strong>{batch.heads}</strong><span>Heads</span></div>
                  <div><strong>{batch.tails}</strong><span>Tails</span></div>
                </div>
                <div className="coin-streak-stats">
                  <div><span>Current streak</span><strong>{currentStreak} {batch.ending}</strong></div>
                  <div><span>Longest streak</span><strong>{batch.longest}</strong></div>
                </div>
                <p className="suite-muted">Showing all {flips.length} tosses in this batch.</p>
                <ol className="coin-flip-results" aria-label="Individual flip results">{flips.map((side, index) => <li key={index} className={side === "Heads" ? "is-heads" : "is-tails"}><span>{index + 1}</span>{side}</li>)}</ol>
              </>
            ) : <p className="suite-muted">Flip a coin to see the individual outcomes, batch totals, and streaks.</p>}
          </section>
        </div>
        {history.length > 0 && (
          <section className="suite-card coin-history">
            <div className="suite-output-heading"><div><h3>Recent batches</h3><span className="suite-muted">Last {history.length} batches</span></div><button type="button" className="tool-secondary-button" onClick={() => setHistory([])}>Clear history</button></div>
            <div className="coin-history-summary"><div><span>Flips in history</span><strong>{allFlips.toLocaleString()}</strong></div><div><span>Observed heads</span><strong>{empiricalHeads.toFixed(1)}%</strong></div><div><span>Fair probability</span><strong>50% heads</strong></div></div>
            <ol>{history.map((item) => <li key={item.id}><time dateTime={item.flippedAt}>{new Date(item.flippedAt).toLocaleTimeString()}</time><span>{item.count} flips</span><span>{item.heads} heads · {item.tails} tails</span><span>Longest streak: {item.longest}</span></li>)}</ol>
            <p className="suite-muted">Observed history is descriptive, not a prediction. Past flips do not change the probability of the next toss.</p>
          </section>
        )}
        {(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
      </div>
      <style jsx>{`
        .coin-workspace-grid{grid-template-columns:minmax(0,.8fr) minmax(0,1.2fr)}
        .coin-range-labels{display:flex;justify-content:space-between;margin:-6px 0 12px;color:var(--text-muted);font-size:10px}
        .suite-age-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin:12px 0}
        .suite-age-stats>div{display:grid;gap:4px;padding:13px;border:1px solid #e7ebf1;border-radius:12px;background:#fff}
        .suite-age-stats strong{font-size:22px;color:#172033}
        .suite-age-stats span,.suite-muted{color:var(--text-muted);font-size:11px;line-height:1.55}
        .coin-probability-grid{display:grid;gap:0;margin-top:8px}
        .coin-probability-grid>div,.coin-streak-stats>div{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 0;border-top:1px solid #edf0f4;color:var(--text-muted);font-size:11px}
        .coin-probability-grid strong,.coin-streak-stats strong{color:#172033}
        .coin-streak-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px}
        .coin-flip-results{display:flex;flex-wrap:wrap;gap:6px;max-height:210px;overflow:auto;margin:0;padding:0;list-style:none}
        .coin-flip-results li{display:flex;align-items:center;gap:5px;padding:5px 8px;border:1px solid #e7ebf1;border-radius:8px;font-size:10px;font-weight:700}
        .coin-flip-results li.is-heads{color:#a84424;background:#fff5ef;border-color:#f1c0aa}
        .coin-flip-results li.is-tails{color:#34445f;background:#f5f7fb}
        .coin-flip-results li span{color:var(--text-muted);font-size:9px}
        .coin-history-summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:10px}
        .coin-history-summary>div{display:grid;gap:3px;padding:9px;border-radius:10px;background:#f7f8fa}
        .coin-history-summary span{color:var(--text-muted);font-size:10px}
        .coin-history-summary strong{color:#172033;font-size:12px}
        .coin-history ol{display:grid;gap:0;margin:0 0 8px;padding:0;list-style:none}
        .coin-history li{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:9px 0;border-top:1px solid #edf0f4;font-size:11px}
        .coin-history li time{color:var(--text-muted)}
        .coin-history li span:first-of-type{font-weight:700}
        .coin-history .suite-muted{margin-bottom:0}
        @media(max-width:720px){.coin-workspace-grid{grid-template-columns:minmax(0,1fr)}}
        @media(max-width:480px){.coin-history-summary{grid-template-columns:1fr}}
      `}</style>
    </ToolShell>
  );
}
