"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type DrawMode = "wheel" | "lucky";
type Theme = "light" | "dark";
type Round = { id: number; title: string; winners: string[]; time: string };

const STORAGE_KEY = "toolsab-lottery-pro-v2";

const COLORS = [
  "#FF5A1F",
  "#2F6FED",
  "#14A38B",
  "#F2B01E",
  "#8B5CF6",
  "#D6409F",
  "#1F2A44",
  "#65A30D",
  "#0E9AA7",
  "#E5484D",
];

const SPEEDS = [
  { label: "Fast", seconds: 2.5 },
  { label: "Normal", seconds: 4.5 },
  { label: "Epic", seconds: 7 },
];

const DEFAULT_ENTRIES = ["Alex", "Sarah", "Michael", "Emma", "John", "Olivia"];

/* Unbiased secure random integer in [0, max) */
function secureInt(max: number) {
  if (max <= 1) return 0;
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    const buf = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / max) * max;
    do {
      window.crypto.getRandomValues(buf);
    } while (buf[0] >= limit);
    return buf[0] % max;
  }
  return Math.floor(Math.random() * max);
}

function polar(cx: number, cy: number, r: number, deg: number) {
  const rad = (deg * Math.PI) / 180;
  /* Round so server and client produce identical strings (avoids hydration mismatch) */
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return {
    x: round(cx + r * Math.sin(rad)),
    y: round(cy - r * Math.cos(rad)),
  };
}

function slicePath(cx: number, cy: number, r: number, from: number, to: number) {
  const a = polar(cx, cy, r, from);
  const b = polar(cx, cy, r, to);
  const large = to - from > 180 ? 1 : 0;
  return `M ${cx} ${cy} L ${a.x} ${a.y} A ${r} ${r} 0 ${large} 1 ${b.x} ${b.y} Z`;
}

export default function CustomLotteryBuilder() {
  const [entries, setEntries] = useState<string[]>(DEFAULT_ENTRIES);
  const [newEntry, setNewEntry] = useState("");
  const [bulkText, setBulkText] = useState("");
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<DrawMode>("wheel");
  const [winnerCount, setWinnerCount] = useState(1);
  const [noRepeat, setNoRepeat] = useState(true);
  const [sound, setSound] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [theme, setTheme] = useState<Theme>("light");
  const [isSpinning, setIsSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [ticker, setTicker] = useState("");
  const [winners, setWinners] = useState<string[]>([]);
  const [rounds, setRounds] = useState<Round[]>([]);
  const [undoSnapshot, setUndoSnapshot] = useState<string[] | null>(null);
  const [confettiKey, setConfettiKey] = useState(0);
  const [notice, setNotice] = useState("");
  const [hydrated, setHydrated] = useState(false);

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  /* ---------- persistence ---------- */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        if (Array.isArray(s.entries)) setEntries(s.entries);
        if (Array.isArray(s.rounds)) setRounds(s.rounds);
        if (s.mode === "wheel" || s.mode === "lucky") setMode(s.mode);
        if (typeof s.noRepeat === "boolean") setNoRepeat(s.noRepeat);
        if (typeof s.sound === "boolean") setSound(s.sound);
        if (typeof s.speed === "number") setSpeed(s.speed);
        if (typeof s.title === "string") setTitle(s.title);
        if (s.theme === "light" || s.theme === "dark") setTheme(s.theme);
      } else if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
        setTheme("dark");
      }
    } catch {
      /* ignore corrupt storage */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ entries, rounds, mode, noRepeat, sound, speed, title, theme })
      );
    } catch {
      /* storage may be unavailable */
    }
  }, [hydrated, entries, rounds, mode, noRepeat, sound, speed, title, theme]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (tickRef.current) clearInterval(tickRef.current);
    },
    []
  );

  /* ---------- derived ---------- */
  const slices = useMemo(() => {
    const n = entries.length;
    if (n === 0) return [];
    const seg = 360 / n;
    return entries.map((name, i) => ({
      name,
      color: COLORS[i % COLORS.length],
      from: i * seg,
      to: (i + 1) * seg,
      mid: (i + 0.5) * seg,
    }));
  }, [entries]);

  const duplicates = useMemo(() => {
    const seen = new Set<string>();
    let dup = 0;
    entries.forEach((e) => {
      const k = e.toLowerCase();
      if (seen.has(k)) dup++;
      seen.add(k);
    });
    return dup;
  }, [entries]);

  const confetti = useMemo(
    () =>
      Array.from({ length: 56 }, (_, i) => ({
        id: i,
        left: Math.random() * 100,
        delay: Math.random() * 0.5,
        duration: 2 + Math.random() * 1.6,
        color: COLORS[i % COLORS.length],
        drift: (Math.random() - 0.5) * 140,
        spin: 360 + Math.random() * 540,
        w: 6 + Math.random() * 6,
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [confettiKey]
  );

  const labelLimit = entries.length > 24 ? 6 : entries.length > 14 ? 9 : 14;
  const labelSize = entries.length > 24 ? 6 : entries.length > 14 ? 8 : entries.length > 8 ? 10 : 12;
  const busy = isSpinning;

  /* ---------- sound ---------- */
  function beep(freq: number, duration = 0.08, type: OscillatorType = "sine", gain = 0.04) {
    if (!sound || typeof window === "undefined") return;
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return;
      if (!audioRef.current) audioRef.current = new Ctx();
      const ctx = audioRef.current;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      g.gain.value = gain;
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
      osc.connect(g).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch {
      /* audio is optional */
    }
  }

  function fanfare() {
    [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => beep(f, 0.18, "triangle", 0.05), i * 110));
  }

  /* ---------- entry management ---------- */
  function resetResults() {
    setWinners([]);
  }

  function addEntry() {
    const value = newEntry.trim();
    if (!value) return setNotice("Type a name or item first.");
    setEntries((p) => [...p, value]);
    setNewEntry("");
    setNotice("");
    resetResults();
  }

  function addBulk() {
    const items = bulkText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!items.length) return setNotice("Paste at least one line.");
    setEntries((p) => [...p, ...items]);
    setBulkText("");
    setNotice(`${items.length} entries added.`);
    resetResults();
  }

  async function importFile(file?: File) {
    if (!file) return;
    try {
      const text = await file.text();
      const items = text
        .split(/\r?\n/)
        .map((line) => line.split(",")[0].replace(/^"|"$/g, "").trim())
        .filter(Boolean);
      if (!items.length) return setNotice("That file has no entries.");
      setEntries((p) => [...p, ...items]);
      setNotice(`Imported ${items.length} entries from ${file.name}.`);
      resetResults();
    } catch {
      setNotice("Could not read that file. Use a .txt or .csv file.");
    }
    if (fileRef.current) fileRef.current.value = "";
  }

  function removeEntry(index: number) {
    setEntries((p) => p.filter((_, i) => i !== index));
    resetResults();
  }

  function shuffleEntries() {
    setEntries((p) => {
      const a = [...p];
      for (let i = a.length - 1; i > 0; i--) {
        const j = secureInt(i + 1);
        [a[i], a[j]] = [a[j], a[i]];
      }
      return a;
    });
    setNotice("Entries shuffled.");
  }

  function sortEntries() {
    setEntries((p) => [...p].sort((a, b) => a.localeCompare(b)));
    setNotice("Entries sorted A to Z.");
  }

  function removeDuplicates() {
    setEntries((p) => {
      const seen = new Set<string>();
      return p.filter((e) => {
        const k = e.toLowerCase();
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    });
    setNotice("Duplicates removed.");
  }

  function clearEntries() {
    setEntries([]);
    resetResults();
    setUndoSnapshot(null);
    setNotice("All entries cleared. Your winner history is kept.");
  }

  /* ---------- drawing ---------- */
  function pickWinners() {
    if (busy) return;
    if (entries.length === 0) return setNotice("Add some entries before drawing.");

    const names = [...entries];
    const count = Math.min(winnerCount, names.length);
    const pool = names.map((_, i) => i);
    const picked: number[] = [];

    for (let i = 0; i < count; i++) {
      const k = secureInt(pool.length);
      picked.push(pool[k]);
      pool.splice(k, 1);
    }

    setIsSpinning(true);
    setWinners([]);
    setNotice("");
    beep(330, 0.1, "square", 0.025);

    if (mode === "lucky") {
      tickRef.current = setInterval(() => {
        setTicker(names[secureInt(names.length)]);
        beep(500 + secureInt(300), 0.04, "square", 0.015);
      }, 90);
      timerRef.current = setTimeout(() => finishDraw(picked, names), 2000);
      return;
    }

    /* Wheel: land the pointer on the first winner, accounting for current rotation */
    const seg = 360 / names.length;
    const jitter = (secureInt(1000) / 1000 - 0.5) * seg * 0.6;
    const target = (picked[0] + 0.5) * seg + jitter;
    const current = ((rotation % 360) + 360) % 360;
    const delta = (((360 - target - current) % 360) + 360) % 360;
    setRotation(rotation + 360 * 6 + delta);

    const ms = SPEEDS[speed].seconds * 1000;
    const steps = Math.min(30, Math.round(SPEEDS[speed].seconds * 6));
    for (let i = 1; i <= steps; i++) {
      setTimeout(() => beep(700 - i * 12, 0.03, "square", 0.012), (ms * (i / steps) ** 0.6) * 0.92);
    }
    timerRef.current = setTimeout(() => finishDraw(picked, names), ms + 80);
  }

  function finishDraw(picked: number[], names: string[]) {
    if (tickRef.current) clearInterval(tickRef.current);
    tickRef.current = null;
    timerRef.current = null;

    const result = picked.map((i) => names[i]);
    setWinners(result);
    setRounds((p) => [
      {
        id: Date.now(),
        title: title.trim() || `Draw ${p.length + 1}`,
        winners: result,
        time: new Date().toISOString(),
      },
      ...p,
    ]);

    if (noRepeat) {
      setUndoSnapshot(names);
      setEntries(names.filter((_, i) => !picked.includes(i)));
    }

    setConfettiKey((k) => k + 1);
    setIsSpinning(false);
    setNotice("Draw complete.");
    fanfare();
  }

  function undoLastDraw() {
    if (!undoSnapshot) return;
    setEntries(undoSnapshot);
    setRounds((p) => p.slice(1));
    setUndoSnapshot(null);
    setWinners([]);
    setNotice("Last draw undone. Entries restored.");
  }

  async function copyWinners() {
    if (!winners.length) return;
    const text = winners.map((w, i) => `${i + 1}. ${w}`).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Winners copied to clipboard.");
    } catch {
      setNotice("Copy was blocked by the browser. Select the names and copy manually.");
    }
  }

  function exportCsv() {
    if (!rounds.length) return;
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = ["Draw,Position,Winner,Date"];
    [...rounds].reverse().forEach((r) =>
      r.winners.forEach((w, i) =>
        rows.push([esc(r.title), i + 1, esc(w), esc(new Date(r.time).toLocaleString())].join(","))
      )
    );
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "lottery-winners.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const wheelStyle = {
    transform: `rotate(${rotation}deg)`,
    transitionDuration: `${SPEEDS[speed].seconds}s`,
  };

  const bigWinner = winners.length === 1;

  return (
    <div className="ltb" data-theme={theme}>
      <header className="top">
        <div className="brand">
          <div className="mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 3v9l6.4 6.4" />
            </svg>
          </div>
          <div>
            <h2>Lottery Builder</h2>
            <p>Fair, secure random draws for giveaways, classrooms and teams.</p>
          </div>
        </div>
        <div className="top-actions">
          <button type="button" className="chip" onClick={() => setSound((s) => !s)} aria-pressed={sound}>
            {sound ? "Sound on" : "Sound off"}
          </button>
          <button type="button" className="chip" onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}>
            {theme === "light" ? "Dark mode" : "Light mode"}
          </button>
        </div>
      </header>

      <div className="stats">
        <div><strong>{entries.length}</strong><span>Entries</span></div>
        <div><strong>{rounds.length}</strong><span>Draws</span></div>
        <div><strong>{rounds.reduce((n, r) => n + r.winners.length, 0)}</strong><span>Winners picked</span></div>
        <div><strong>Crypto</strong><span>Random source</span></div>
      </div>

      <div className="layout">
        {/* ---------------- ENTRIES ---------------- */}
        <section className="panel">
          <div className="panel-head">
            <div>
              <h3>Entries</h3>
              <p>Names, numbers, prizes or anything else.</p>
            </div>
            <span className="badge">{entries.length}</span>
          </div>

          <div className="add-row">
            <input
              value={newEntry}
              onChange={(e) => setNewEntry(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !busy && addEntry()}
              placeholder="Add an entry and press Enter"
              maxLength={80}
              disabled={busy}
              aria-label="New entry"
            />
            <button type="button" className="primary sm" onClick={addEntry} disabled={busy}>
              Add
            </button>
          </div>

          <details className="bulk">
            <summary>Paste a list or import a file</summary>
            <textarea
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
              placeholder={"One entry per line\nAlex\nSarah\nMichael"}
              rows={5}
              disabled={busy}
              aria-label="Paste multiple entries"
            />
            <div className="bulk-actions">
              <button type="button" className="primary sm" onClick={addBulk} disabled={busy || !bulkText.trim()}>
                Add list
              </button>
              <button type="button" className="ghost sm" onClick={() => fileRef.current?.click()} disabled={busy}>
                Import .txt or .csv
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".txt,.csv,text/plain,text/csv"
                hidden
                onChange={(e) => importFile(e.target.files?.[0])}
              />
            </div>
          </details>

          <div className="toolbar">
            <button type="button" onClick={shuffleEntries} disabled={entries.length < 2 || busy}>Shuffle</button>
            <button type="button" onClick={sortEntries} disabled={entries.length < 2 || busy}>Sort A–Z</button>
            <button type="button" onClick={removeDuplicates} disabled={duplicates === 0 || busy}>
              Remove duplicates{duplicates ? ` (${duplicates})` : ""}
            </button>
            <button type="button" className="danger" onClick={clearEntries} disabled={!entries.length || busy}>
              Clear all
            </button>
          </div>

          <div className="list">
            {entries.length === 0 ? (
              <div className="empty">
                <strong>No entries yet</strong>
                <p>Add a few above, paste a list, or import a file to get started.</p>
              </div>
            ) : (
              entries.map((entry, i) => (
                <div className="row" key={`${entry}-${i}`}>
                  <span className="dot" style={{ background: COLORS[i % COLORS.length] }} />
                  <span className="name" title={entry}>{entry}</span>
                  <button
                    type="button"
                    className="x"
                    onClick={() => removeEntry(i)}
                    disabled={busy}
                    aria-label={`Remove ${entry}`}
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        {/* ---------------- DRAW ---------------- */}
        <section className="panel draw">
          <div className="panel-head">
            <div className="grow">
              <h3>Draw</h3>
              <input
                className="title-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Name this draw (optional)"
                maxLength={60}
                disabled={busy}
                aria-label="Draw title"
              />
            </div>
          </div>

          <div className="modes" role="tablist" aria-label="Draw style">
            {(["wheel", "lucky"] as DrawMode[]).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                className={mode === m ? "mode active" : "mode"}
                onClick={() => {
                  setMode(m);
                  setWinners([]);
                }}
                disabled={busy}
              >
                <strong>{m === "wheel" ? "Spinning wheel" : "Name shuffle"}</strong>
                <small>{m === "wheel" ? "Watch it land" : "Fast reveal"}</small>
              </button>
            ))}
          </div>

          <div className="stage">
            {mode === "wheel" ? (
              <div className="wheel-wrap">
                <div className="pointer" />
                <div className="glow" />
                <svg
                  className="wheel"
                  viewBox="0 0 300 300"
                  style={wheelStyle}
                  role="img"
                  aria-label="Prize wheel"
                >
                  {slices.length === 0 && <circle cx="150" cy="150" r="140" fill="var(--empty)" />}
                  {slices.length === 1 && <circle cx="150" cy="150" r="140" fill={slices[0].color} />}
                  {slices.length > 1 &&
                    slices.map((s, i) => (
                      <path
                        key={i}
                        d={slicePath(150, 150, 140, s.from, s.to)}
                        fill={s.color}
                        stroke="rgba(255,255,255,.55)"
                        strokeWidth="1.2"
                      />
                    ))}
                  {slices.map((s, i) => (
                    <g key={`t${i}`} transform={`rotate(${s.mid - 90} 150 150)`}>
                      <text
                        x="274"
                        y="150"
                        textAnchor="end"
                        dominantBaseline="middle"
                        fill="#fff"
                        fontSize={labelSize}
                        fontWeight="700"
                        style={{ paintOrder: "stroke", stroke: "rgba(0,0,0,.28)", strokeWidth: 2 }}
                      >
                        {s.name.length > labelLimit ? `${s.name.slice(0, labelLimit - 1)}…` : s.name}
                      </text>
                    </g>
                  ))}
                  <circle cx="150" cy="150" r="140" fill="none" stroke="var(--rim)" strokeWidth="6" />
                  <circle cx="150" cy="150" r="30" fill="var(--hub)" stroke="var(--rim)" strokeWidth="4" />
                </svg>
                <div className="hub-label">{isSpinning ? "…" : "GO"}</div>
              </div>
            ) : (
              <div className={`shuffle ${isSpinning ? "live" : ""}`}>
                <span className="shuffle-hint">{isSpinning ? "Drawing" : "Ready"}</span>
                <strong className="shuffle-name">
                  {isSpinning ? ticker || "…" : winners.length ? winners[0] : "Press the button"}
                </strong>
              </div>
            )}
          </div>

          <div className="settings">
            <div className="field">
              <label htmlFor="wc">Winners</label>
              <select
                id="wc"
                value={Math.min(winnerCount, Math.max(1, entries.length))}
                onChange={(e) => {
                  setWinnerCount(Number(e.target.value));
                  setWinners([]);
                }}
                disabled={busy}
              >
                {[1, 2, 3, 5, 10, 20].map((n) => (
                  <option key={n} value={n} disabled={n > entries.length}>
                    {n}
                  </option>
                ))}
              </select>
            </div>

            {mode === "wheel" && (
              <div className="field">
                <label>Spin speed</label>
                <div className="seg">
                  {SPEEDS.map((s, i) => (
                    <button
                      type="button"
                      key={s.label}
                      className={speed === i ? "on" : ""}
                      onClick={() => setSpeed(i)}
                      disabled={busy}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <label className="switch">
              <input
                type="checkbox"
                checked={noRepeat}
                onChange={(e) => setNoRepeat(e.target.checked)}
                disabled={busy}
              />
              <span className="track"><span className="thumb" /></span>
              <span className="switch-text">
                <strong>Remove winners after drawing</strong>
                <small>The same entry can't win twice.</small>
              </span>
            </label>
          </div>

          <button type="button" className="go" onClick={pickWinners} disabled={busy || entries.length === 0}>
            {busy ? "Drawing…" : mode === "wheel" ? "Spin the wheel" : "Pick winner"}
          </button>

          <div className="aux">
            <button type="button" className="ghost sm" onClick={undoLastDraw} disabled={!undoSnapshot || busy}>
              Undo last draw
            </button>
          </div>

          {notice && (
            <p className="notice" role="status" aria-live="polite">
              {notice}
            </p>
          )}

          {winners.length > 0 && !busy && (
            <div className="result" key={confettiKey}>
              <div className="confetti" aria-hidden="true">
                {confetti.map((c) => (
                  <i
                    key={c.id}
                    style={{
                      left: `${c.left}%`,
                      width: c.w,
                      height: c.w * 0.5,
                      background: c.color,
                      animationDelay: `${c.delay}s`,
                      animationDuration: `${c.duration}s`,
                      ["--dx" as any]: `${c.drift}px`,
                      ["--rot" as any]: `${c.spin}deg`,
                    }}
                  />
                ))}
              </div>
              <h3>{bigWinner ? "We have a winner" : `${winners.length} winners selected`}</h3>
              {bigWinner ? (
                <div className="hero-name">{winners[0]}</div>
              ) : (
                <ol className="winner-list">
                  {winners.map((w, i) => (
                    <li key={`${w}-${i}`}>
                      <span>{i + 1}</span>
                      <strong>{w}</strong>
                    </li>
                  ))}
                </ol>
              )}
              <button type="button" className="ghost sm" onClick={copyWinners}>
                Copy {winners.length > 1 ? "winners" : "winner"}
              </button>
            </div>
          )}
        </section>
      </div>

      {rounds.length > 0 && (
        <section className="panel history">
          <div className="panel-head">
            <div>
              <h3>Draw history</h3>
              <p>Saved in this browser. Export it any time.</p>
            </div>
            <div className="history-actions">
              <button type="button" className="ghost sm" onClick={exportCsv}>Export CSV</button>
              <button type="button" className="ghost sm danger" onClick={() => setRounds([])}>Clear history</button>
            </div>
          </div>
          <div className="rounds">
            {rounds.map((r) => (
              <article className="round" key={r.id}>
                <header>
                  <strong>{r.title}</strong>
                  <time dateTime={r.time}>
                    {new Date(r.time).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
                  </time>
                </header>
                <div className="pills">
                  {r.winners.map((w, i) => (
                    <span key={`${w}-${i}`}>{w}</span>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <style jsx>{`
        .ltb {
          --bg: #f3f5f9;
          --surface: #ffffff;
          --surface-2: #f7f8fb;
          --line: #e4e8ef;
          --text: #161b27;
          --muted: #6b7587;
          --accent: #ff5a1f;
          --accent-2: #ff8a3d;
          --accent-soft: #fff0e8;
          --gold: #f5b83d;
          --ok-soft: #e9f8f1;
          --ok: #0f8a5f;
          --danger: #d23a3a;
          --empty: #e4e8ef;
          --rim: #1b2234;
          --hub: #1b2234;
          --shadow: 0 1px 2px rgba(16, 24, 40, 0.04), 0 12px 32px rgba(16, 24, 40, 0.06);
          width: 100%;
          padding: 22px;
          border-radius: 24px;
          background: var(--bg);
          color: var(--text);
          font-family: inherit;
          font-variant-numeric: tabular-nums;
          box-sizing: border-box;
        }
        .ltb[data-theme="dark"] {
          --bg: #0d1017;
          --surface: #151a24;
          --surface-2: #1b2130;
          --line: #263044;
          --text: #eef1f7;
          --muted: #8d99b0;
          --accent: #ff7a45;
          --accent-soft: #3a2116;
          --ok-soft: #12302a;
          --ok: #4ade9c;
          --danger: #ff7b7b;
          --empty: #263044;
          --rim: #e9ecf5;
          --hub: #0d1017;
          --shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 16px 40px rgba(0, 0, 0, 0.35);
        }
        .ltb *,
        .ltb *::before,
        .ltb *::after {
          box-sizing: border-box;
        }
        button {
          font-family: inherit;
          cursor: pointer;
          color: inherit;
        }
        button:disabled,
        input:disabled,
        select:disabled,
        textarea:disabled {
          cursor: not-allowed;
          opacity: 0.5;
        }
        button:focus-visible,
        input:focus-visible,
        select:focus-visible,
        textarea:focus-visible,
        summary:focus-visible {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
        }

        .top {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 16px;
          flex-wrap: wrap;
          margin-bottom: 18px;
        }
        .brand {
          display: flex;
          align-items: center;
          gap: 14px;
        }
        .mark {
          width: 46px;
          height: 46px;
          display: grid;
          place-items: center;
          border-radius: 14px;
          color: #fff;
          background: linear-gradient(135deg, var(--accent), var(--accent-2));
          box-shadow: 0 8px 20px rgba(255, 90, 31, 0.35);
        }
        .brand h2 {
          margin: 0 0 3px;
          font-size: 22px;
          font-weight: 800;
          letter-spacing: -0.02em;
        }
        .brand p,
        .panel-head p {
          margin: 0;
          color: var(--muted);
          font-size: 13px;
          line-height: 1.45;
        }
        .top-actions {
          display: flex;
          gap: 8px;
        }
        .chip {
          padding: 8px 14px;
          border: 1px solid var(--line);
          border-radius: 999px;
          background: var(--surface);
          font-size: 12px;
          font-weight: 650;
        }

        .stats {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 10px;
          margin-bottom: 18px;
        }
        .stats div {
          display: flex;
          flex-direction: column;
          gap: 2px;
          padding: 13px 15px;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: var(--surface);
        }
        .stats strong {
          font-size: 20px;
          letter-spacing: -0.02em;
        }
        .stats span {
          color: var(--muted);
          font-size: 12px;
        }

        .layout {
          display: grid;
          grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.15fr);
          gap: 18px;
          align-items: start;
        }
        .panel {
          min-width: 0;
          padding: 22px;
          border: 1px solid var(--line);
          border-radius: 20px;
          background: var(--surface);
          box-shadow: var(--shadow);
        }
        .panel-head {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 12px;
          margin-bottom: 18px;
        }
        .panel-head h3 {
          margin: 0 0 4px;
          font-size: 17px;
          font-weight: 800;
          letter-spacing: -0.01em;
        }
        .grow {
          flex: 1;
          min-width: 0;
        }
        .badge {
          padding: 5px 11px;
          border-radius: 999px;
          color: var(--accent);
          background: var(--accent-soft);
          font-size: 12px;
          font-weight: 800;
        }

        input[type="text"],
        input:not([type]),
        textarea,
        select {
          width: 100%;
          border: 1px solid var(--line);
          border-radius: 11px;
          background: var(--surface-2);
          color: var(--text);
          font: inherit;
          font-size: 13px;
        }
        .add-row {
          display: flex;
          gap: 8px;
        }
        .add-row input {
          height: 44px;
          padding: 0 14px;
        }
        .title-input {
          height: 38px;
          padding: 0 12px;
        }
        textarea {
          padding: 11px 12px;
          resize: vertical;
          margin-top: 10px;
        }
        .primary {
          padding: 0 18px;
          border: 0;
          border-radius: 11px;
          color: #fff;
          background: var(--accent);
          font-size: 13px;
          font-weight: 750;
        }
        .primary.sm,
        .ghost.sm {
          height: 36px;
          padding: 0 14px;
          font-size: 12px;
        }
        .add-row .primary {
          height: 44px;
        }
        .ghost {
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--surface-2);
          font-weight: 650;
        }
        .ghost.danger,
        .toolbar .danger {
          color: var(--danger);
        }

        .bulk {
          margin-top: 12px;
          padding: 12px 14px;
          border: 1px dashed var(--line);
          border-radius: 12px;
        }
        .bulk summary {
          cursor: pointer;
          color: var(--muted);
          font-size: 12px;
          font-weight: 650;
        }
        .bulk-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 10px;
        }

        .toolbar {
          display: flex;
          flex-wrap: wrap;
          gap: 4px 14px;
          margin: 14px 0 8px;
        }
        .toolbar button {
          padding: 4px 0;
          border: 0;
          background: none;
          color: var(--muted);
          font-size: 12px;
          font-weight: 650;
        }
        .toolbar button:hover:not(:disabled) {
          color: var(--text);
        }

        .list {
          max-height: 340px;
          overflow-y: auto;
          border-top: 1px solid var(--line);
        }
        .row {
          display: flex;
          align-items: center;
          gap: 11px;
          min-height: 42px;
          border-bottom: 1px solid var(--line);
        }
        .dot {
          width: 10px;
          height: 10px;
          flex-shrink: 0;
          border-radius: 50%;
        }
        .name {
          flex: 1;
          min-width: 0;
          overflow: hidden;
          font-size: 13px;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .x {
          width: 28px;
          height: 28px;
          border: 0;
          border-radius: 8px;
          background: none;
          color: var(--muted);
          font-size: 19px;
          line-height: 1;
        }
        .x:hover:not(:disabled) {
          color: var(--danger);
          background: var(--surface-2);
        }
        .empty {
          padding: 36px 12px;
          text-align: center;
          color: var(--muted);
        }
        .empty strong {
          color: var(--text);
          font-size: 14px;
        }
        .empty p {
          margin: 6px 0 0;
          font-size: 12px;
        }

        .modes {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
        }
        .mode {
          display: flex;
          flex-direction: column;
          gap: 3px;
          padding: 13px 15px;
          border: 1px solid var(--line);
          border-radius: 13px;
          background: var(--surface);
          text-align: left;
        }
        .mode strong {
          font-size: 13px;
        }
        .mode small {
          color: var(--muted);
          font-size: 11px;
        }
        .mode.active {
          border-color: var(--accent);
          background: var(--accent-soft);
          box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 16%, transparent);
        }

        .stage {
          display: grid;
          place-items: center;
          min-height: 340px;
          margin: 14px 0;
          padding: 14px;
          border-radius: 18px;
          background: radial-gradient(circle at 50% 45%, var(--surface-2), var(--bg));
          overflow: hidden;
        }
        .wheel-wrap {
          position: relative;
          width: min(100%, 300px);
          aspect-ratio: 1;
        }
        .wheel {
          width: 100%;
          height: 100%;
          display: block;
          transition-property: transform;
          transition-timing-function: cubic-bezier(0.1, 0.72, 0.1, 1);
          filter: drop-shadow(0 12px 22px rgba(16, 24, 40, 0.25));
        }
        .glow {
          position: absolute;
          inset: -8%;
          z-index: -1;
          border-radius: 50%;
          background: radial-gradient(circle, color-mix(in srgb, var(--accent) 28%, transparent), transparent 65%);
        }
        .pointer {
          position: absolute;
          top: -12px;
          left: 50%;
          z-index: 5;
          width: 0;
          height: 0;
          transform: translateX(-50%);
          border-left: 14px solid transparent;
          border-right: 14px solid transparent;
          border-top: 28px solid var(--rim);
          filter: drop-shadow(0 3px 3px rgba(0, 0, 0, 0.3));
        }
        .hub-label {
          position: absolute;
          top: 50%;
          left: 50%;
          transform: translate(-50%, -50%);
          color: #fff;
          font-size: 12px;
          font-weight: 900;
          letter-spacing: 0.06em;
          pointer-events: none;
        }
        .ltb[data-theme="dark"] .hub-label {
          color: var(--text);
        }

        .shuffle {
          width: 100%;
          min-height: 260px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 12px;
          padding: 20px;
          border: 1px dashed var(--line);
          border-radius: 16px;
          text-align: center;
        }
        .shuffle-hint {
          color: var(--muted);
          font-size: 12px;
          font-weight: 650;
        }
        .shuffle-name {
          max-width: 100%;
          overflow: hidden;
          font-size: clamp(26px, 5vw, 40px);
          letter-spacing: -0.03em;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .shuffle.live .shuffle-name {
          color: var(--accent);
        }

        .settings {
          display: grid;
          gap: 14px;
          padding: 15px;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: var(--surface-2);
        }
        .field {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
        }
        .field label {
          color: var(--muted);
          font-size: 12px;
          font-weight: 700;
        }
        .field select {
          width: 90px;
          padding: 7px 10px;
        }
        .seg {
          display: flex;
          padding: 3px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--surface);
        }
        .seg button {
          padding: 5px 12px;
          border: 0;
          border-radius: 7px;
          background: none;
          font-size: 12px;
          font-weight: 650;
          color: var(--muted);
        }
        .seg button.on {
          color: #fff;
          background: var(--accent);
        }

        .switch {
          display: flex;
          align-items: center;
          gap: 12px;
          cursor: pointer;
        }
        .switch input {
          position: absolute;
          opacity: 0;
          width: 1px;
          height: 1px;
        }
        .track {
          position: relative;
          width: 38px;
          height: 22px;
          flex-shrink: 0;
          border-radius: 999px;
          background: var(--line);
          transition: background 0.2s;
        }
        .thumb {
          position: absolute;
          top: 3px;
          left: 3px;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
          transition: transform 0.2s;
        }
        .switch input:checked + .track {
          background: var(--accent);
        }
        .switch input:checked + .track .thumb {
          transform: translateX(16px);
        }
        .switch input:focus-visible + .track {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
        }
        .switch-text strong,
        .switch-text small {
          display: block;
        }
        .switch-text strong {
          font-size: 12px;
        }
        .switch-text small {
          margin-top: 2px;
          color: var(--muted);
          font-size: 11px;
        }

        .go {
          width: 100%;
          min-height: 52px;
          margin-top: 14px;
          border: 0;
          border-radius: 14px;
          color: #fff;
          background: linear-gradient(115deg, #ff5a1f, #ff7a3d);
          box-shadow: 0 10px 24px rgba(255, 90, 31, 0.35);
          font-size: 14px;
          font-weight: 800;
          letter-spacing: 0.01em;
          transition: transform 0.15s, filter 0.15s;
        }
        .go:hover:not(:disabled) {
          filter: brightness(1.07);
          transform: translateY(-1px);
        }
        .go:active:not(:disabled) {
          transform: translateY(1px);
        }
        .aux {
          display: flex;
          justify-content: center;
          margin-top: 10px;
        }
        .notice {
          margin: 12px 0 0;
          color: var(--muted);
          font-size: 12px;
          text-align: center;
        }

        .result {
          position: relative;
          overflow: hidden;
          margin-top: 16px;
          padding: 24px 18px 20px;
          border: 1px solid color-mix(in srgb, var(--gold) 55%, var(--line));
          border-radius: 18px;
          background: linear-gradient(160deg, color-mix(in srgb, var(--gold) 14%, var(--surface)), var(--surface));
          text-align: center;
          animation: pop 0.4s cubic-bezier(0.2, 1.3, 0.4, 1);
        }
        .result h3 {
          margin: 0 0 12px;
          color: var(--muted);
          font-size: 13px;
          font-weight: 700;
        }
        .hero-name {
          margin-bottom: 16px;
          overflow-wrap: anywhere;
          font-size: clamp(28px, 6vw, 44px);
          font-weight: 900;
          letter-spacing: -0.035em;
          line-height: 1.1;
        }
        .winner-list {
          display: grid;
          gap: 8px;
          margin: 0 0 16px;
          padding: 0;
          list-style: none;
          text-align: left;
        }
        .winner-list li {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 10px 12px;
          border: 1px solid var(--line);
          border-radius: 11px;
          background: var(--surface);
        }
        .winner-list span {
          width: 26px;
          height: 26px;
          display: grid;
          place-items: center;
          flex-shrink: 0;
          border-radius: 50%;
          color: #3a2a00;
          background: var(--gold);
          font-size: 12px;
          font-weight: 800;
        }
        .winner-list strong {
          min-width: 0;
          overflow-wrap: anywhere;
          font-size: 14px;
        }
        .confetti {
          position: absolute;
          inset: 0;
          pointer-events: none;
        }
        .confetti i {
          position: absolute;
          top: -12px;
          border-radius: 2px;
          opacity: 0;
          animation-name: fall;
          animation-timing-function: ease-in;
          animation-fill-mode: forwards;
        }
        @keyframes fall {
          0% { opacity: 1; transform: translate(0, 0) rotate(0); }
          100% { opacity: 0; transform: translate(var(--dx), 340px) rotate(var(--rot)); }
        }
        @keyframes pop {
          from { opacity: 0; transform: scale(0.96) translateY(8px); }
          to { opacity: 1; transform: none; }
        }

        .history {
          margin-top: 18px;
        }
        .history-actions {
          display: flex;
          gap: 8px;
        }
        .rounds {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }
        .round {
          min-width: 0;
          padding: 14px;
          border: 1px solid var(--line);
          border-radius: 13px;
          background: var(--surface-2);
        }
        .round header {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 10px;
        }
        .round header strong {
          min-width: 0;
          overflow: hidden;
          font-size: 13px;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .round time {
          color: var(--muted);
          font-size: 11px;
          white-space: nowrap;
        }
        .pills {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .pills span {
          padding: 4px 10px;
          border-radius: 999px;
          color: var(--ok);
          background: var(--ok-soft);
          font-size: 12px;
          font-weight: 700;
        }

        @media (max-width: 820px) {
          .layout {
            grid-template-columns: 1fr;
          }
          .stats {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .rounds {
            grid-template-columns: 1fr;
          }
        }
        @media (max-width: 480px) {
          .ltb {
            padding: 14px;
            border-radius: 18px;
          }
          .panel {
            padding: 16px;
          }
          .field {
            flex-wrap: wrap;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .wheel {
            transition-duration: 0.01s !important;
          }
          .confetti,
          .result {
            animation: none;
          }
          .confetti {
            display: none;
          }
        }
      `}</style>
    </div>
  );
}