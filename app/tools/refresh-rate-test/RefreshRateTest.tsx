"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type TestMode = 5 | 10 | 20;

type HistogramBin = { start: number; end: number; count: number };

type TestResult = {
  average: number;
  minimum: number;
  maximum: number;
  median: number;
  estimatedHz: number;
  samples: number;
  stdDev: number;
  jitter: number;
  stability: number;
  p5: number;
  p95: number;
  detectedRate: number | null;
  withinTolerance: number;
  duration: number;
  histogram: HistogramBin[];
  createdAt: number;
};

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const COMMON_RATES = [60, 75, 90, 100, 120, 144, 165, 180, 240, 360];

const MODES: { label: string; value: TestMode; hint: string }[] = [
  { label: "Quick", value: 5, hint: "5 sec" },
  { label: "Standard", value: 10, hint: "10 sec" },
  { label: "Extended", value: 20, hint: "20 sec" },
];

const HISTORY_KEY = "rr_history_v2";

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function percentile(sorted: number[], p: number) {
  if (!sorted.length) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.floor((p / 100) * sorted.length))
  );
  return sorted[idx];
}

function computeHistogram(intervals: number[], binCount = 24): HistogramBin[] {
  if (!intervals.length) return [];
  const sorted = [...intervals].sort((a, b) => a - b);
  const lo = percentile(sorted, 2);
  const hi = percentile(sorted, 98);
  const span = Math.max(hi - lo, 0.5);
  const width = span / binCount;

  const bins: HistogramBin[] = Array.from({ length: binCount }, (_, i) => ({
    start: lo + i * width,
    end: lo + (i + 1) * width,
    count: 0,
  }));

  for (const v of intervals) {
    const idx = Math.max(
      0,
      Math.min(binCount - 1, Math.floor((v - lo) / width))
    );
    bins[idx].count++;
  }
  return bins;
}

function computeStats(
  intervals: number[],
  duration: number
): Omit<TestResult, "createdAt"> {
  const sorted = [...intervals].sort((a, b) => a - b);
  const samples = sorted.length;
  const sum = sorted.reduce((a, b) => a + b, 0);
  const average = sum / samples;
  const median = percentile(sorted, 50);
  const minimum = sorted[0];
  const maximum = sorted[samples - 1];
  const p5 = percentile(sorted, 5);
  const p95 = percentile(sorted, 95);

  const variance =
    sorted.reduce((acc, v) => acc + (v - average) ** 2, 0) / samples;
  const stdDev = Math.sqrt(variance);

  const estimatedHz = median > 0 ? 1000 / median : 0;
  const jitter = median > 0 ? (stdDev / median) * 100 : 0;

  /* Detect nearest common refresh rate profile */
  let detectedRate: number | null = null;
  let bestDiff = Infinity;
  for (const rate of COMMON_RATES) {
    const diff = Math.abs(estimatedHz - rate);
    if (diff < bestDiff) {
      bestDiff = diff;
      detectedRate = rate;
    }
  }
  if (
    detectedRate !== null &&
    bestDiff > Math.max(2, detectedRate * 0.04)
  ) {
    detectedRate = null;
  }

  /* Frames within ±10% of the median interval */
  const tolerance = median * 0.1;
  const within = sorted.filter((v) => Math.abs(v - median) <= tolerance).length;
  const withinTolerance = (within / samples) * 100;

  /* Composite stability score 0–100 */
  const stability = Math.max(
    0,
    Math.min(
      100,
      Math.round(withinTolerance * 0.7 + Math.max(0, 100 - jitter * 4) * 0.3)
    )
  );

  return {
    average,
    minimum,
    maximum,
    median,
    estimatedHz,
    samples,
    stdDev,
    jitter,
    stability,
    p5,
    p95,
    detectedRate,
    withinTolerance,
    duration,
    histogram: computeHistogram(intervals),
  };
}

function getRefreshLabel(hz: number) {
  if (hz >= 240) return "Ultra High Refresh Rate";
  if (hz >= 165) return "Competitive Gaming Refresh Rate";
  if (hz >= 120) return "High Refresh Rate";
  if (hz >= 90) return "Above Standard Refresh Rate";
  if (hz >= 55) return "Standard Refresh Rate";
  return "Low or Unstable Frame Rate";
}

function getStabilityLabel(score: number) {
  if (score >= 90) return "Excellent";
  if (score >= 75) return "Good";
  if (score >= 60) return "Fair";
  if (score >= 40) return "Unstable";
  return "Poor";
}

function formatResultsText(r: TestResult) {
  return [
    "Refresh Rate Test Results",
    "=========================",
    `Date: ${new Date(r.createdAt).toISOString()}`,
    `Estimated refresh rate: ${r.estimatedHz.toFixed(1)} Hz`,
    `Matched profile: ${r.detectedRate ? r.detectedRate + " Hz" : "Unmatched"}`,
    `Average frame interval: ${r.average.toFixed(2)} ms`,
    `Median frame interval: ${r.median.toFixed(2)} ms`,
    `Fastest frame interval: ${r.minimum.toFixed(2)} ms`,
    `Slowest frame interval: ${r.maximum.toFixed(2)} ms`,
    `P5 / P95: ${r.p5.toFixed(2)} ms / ${r.p95.toFixed(2)} ms`,
    `Std deviation: ${r.stdDev.toFixed(2)} ms`,
    `Jitter: ${r.jitter.toFixed(1)}%`,
    `Stability score: ${r.stability}/100`,
    `Frames within ±10% of median: ${r.withinTolerance.toFixed(1)}%`,
    `Samples: ${r.samples}`,
    `Duration: ${r.duration}s`,
  ].join("\n");
}

/* ------------------------------------------------------------------ */
/*  Sub components (Uses inline styles to bypass styled-jsx scoping)   */
/* ------------------------------------------------------------------ */

function Stat({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "8px",
        padding: "16px",
        background: accent ? "linear-gradient(135deg, #fff4ee, #ffe9de)" : "#faf8f6",
        border: `1px solid ${accent ? "rgba(255, 90, 31, 0.28)" : "#f2ede9"}`,
        borderRadius: "14px",
      }}
    >
      <span
        style={{
          fontSize: "12px",
          color: accent ? "#b23a0c" : "#77777e",
          fontWeight: 600,
          lineHeight: 1.3,
          display: "block",
        }}
      >
        {label}
      </span>
      <strong
        style={{
          fontSize: "19px",
          fontWeight: 800,
          fontVariantNumeric: "tabular-nums",
          color: accent ? "#e64a14" : "#1a1a1f",
          lineHeight: 1.1,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
        title={value}
      >
        {value}
      </strong>
    </div>
  );
}

function Tip({
  icon,
  title,
  text,
}: {
  icon: string;
  title: string;
  text: string;
}) {
  return (
    <div
      style={{
        display: "flex",
        gap: "12px",
        padding: "16px",
        borderRadius: "14px",
        background: "#faf8f6",
        border: "1px solid #f2ede9",
      }}
    >
      <div
        style={{
          flexShrink: 0,
          width: "36px",
          height: "36px",
          display: "grid",
          placeItems: "center",
          borderRadius: "10px",
          background: "rgba(255, 90, 31, 0.1)",
          fontSize: "18px",
        }}
        aria-hidden="true"
      >
        {icon}
      </div>
      <div>
        <strong
          style={{
            display: "block",
            fontSize: "13.5px",
            color: "#1a1a1f",
            marginBottom: "4px",
          }}
        >
          {title}
        </strong>
        <p
          style={{
            margin: 0,
            fontSize: "12.5px",
            lineHeight: 1.55,
            color: "#6b6b72",
          }}
        >
          {text}
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Main component                                                     */
/* ------------------------------------------------------------------ */

export default function RefreshRateTest() {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<TestResult | null>(null);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<TestMode>(10);
  const [liveHz, setLiveHz] = useState(0);
  const [liveSamples, setLiveSamples] = useState(0);
  const [copied, setCopied] = useState(false);
  const [history, setHistory] = useState<TestResult[]>([]);

  const animationRef = useRef<number | null>(null);
  const startTimeRef = useRef(0);
  const lastFrameRef = useRef(0);
  const intervalsRef = useRef<number[]>([]);
  const runningRef = useRef(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const canvasSizeRef = useRef({ w: 0, h: 0 });
  const lastUIUpdateRef = useRef(0);
  const modeRef = useRef<TestMode>(mode);
  modeRef.current = mode;

  /* -------------------------------------------------------------- */
  /*  Canvas drawing                                                */
  /* -------------------------------------------------------------- */
  const drawGraph = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { w, h } = canvasSizeRef.current;
    if (w <= 0 || h <= 0) return;

    ctx.clearRect(0, 0, w, h);

    const intervals = intervalsRef.current;
    if (intervals.length < 2) return;

    const windowSize = 200;
    const start = Math.max(0, intervals.length - windowSize);
    const visible = intervals.slice(start);
    if (visible.length < 2) return;

    const sorted = [...visible].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];

    const p5 = sorted[Math.floor(sorted.length * 0.05)] ?? sorted[0];
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? sorted[sorted.length - 1];
    const spread = Math.max(p95 - p5, 1);
    const yMin = p5 - spread * 0.4;
    const yMax = p95 + spread * 0.4;
    const yRange = yMax - yMin || 1;

    const padTop = 10;
    const padBottom = 10;
    const drawH = h - padTop - padBottom;
    const toY = (v: number) =>
      padTop + (1 - (v - yMin) / yRange) * drawH;

    const xStep = w / (windowSize - 1);
    const offsetX = (windowSize - visible.length) * xStep;

    /* ±10% tolerance band */
    const bandTop = toY(median * 1.1);
    const bandBottom = toY(median * 0.9);
    ctx.fillStyle = "rgba(255, 90, 31, 0.08)";
    ctx.fillRect(0, bandTop, w, Math.max(0, bandBottom - bandTop));

    /* median reference line */
    const medY = toY(median);
    ctx.strokeStyle = "rgba(255, 90, 31, 0.35)";
    ctx.setLineDash([3, 4]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, medY);
    ctx.lineTo(w, medY);
    ctx.stroke();
    ctx.setLineDash([]);

    /* interval line path */
    const path = new Path2D();
    visible.forEach((v, i) => {
      const x = offsetX + i * xStep;
      const y = toY(v);
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    });

    /* gradient fill under the line */
    const fillPath = new Path2D(path);
    fillPath.lineTo(offsetX + (visible.length - 1) * xStep, h);
    fillPath.lineTo(offsetX, h);
    fillPath.closePath();
    const grad = ctx.createLinearGradient(0, padTop, 0, h);
    grad.addColorStop(0, "rgba(255, 90, 31, 0.30)");
    grad.addColorStop(1, "rgba(255, 90, 31, 0)");
    ctx.fillStyle = grad;
    ctx.fill(fillPath);

    /* stroke */
    ctx.strokeStyle = "#ff8a4f";
    ctx.lineWidth = 1.8;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke(path);

    /* last point glow */
    const lastX = offsetX + (visible.length - 1) * xStep;
    const lastY = toY(visible[visible.length - 1]);
    ctx.beginPath();
    ctx.arc(lastX, lastY, 5.5, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 90, 31, 0.22)";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(lastX, lastY, 2.8, 0, Math.PI * 2);
    ctx.fillStyle = "#ff5a1f";
    ctx.fill();
  }, []);

  /* -------------------------------------------------------------- */
  /*  Finish / reset                                                */
  /* -------------------------------------------------------------- */
  const finishTest = useCallback(() => {
    runningRef.current = false;
    if (animationRef.current !== null) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }
    setRunning(false);

    const intervals = intervalsRef.current;
    if (intervals.length < 15) {
      setError(
        "Not enough frame samples were collected. Please try again and keep this tab in the foreground."
      );
      return;
    }

    const stats = computeStats(intervals, modeRef.current);
    const finalResult: TestResult = { ...stats, createdAt: Date.now() };

    setResult(finalResult);
    setProgress(100);

    /* Persist to history */
    try {
      const stored = localStorage.getItem(HISTORY_KEY);
      const prev: TestResult[] = stored ? JSON.parse(stored) : [];
      const next = [finalResult, ...prev].slice(0, 5);
      localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      setHistory(next);
    } catch {
      /* localStorage may be disabled */
    }

    drawGraph();
  }, [drawGraph]);

  /* -------------------------------------------------------------- */
  /*  Per-frame measurement                                         */
  /* -------------------------------------------------------------- */
  const measureFrame = useCallback(
    (timestamp: number) => {
      if (!runningRef.current) return;

      if (lastFrameRef.current > 0) {
        const interval = timestamp - lastFrameRef.current;
        /* Ignore tab-switch gaps and gross stalls */
        if (interval > 0 && interval < 300) {
          intervalsRef.current.push(interval);
        }
      }
      lastFrameRef.current = timestamp;

      drawGraph();

      const elapsed = performance.now() - startTimeRef.current;
      const duration = modeRef.current * 1000;

      /* Throttle React state updates */
      if (timestamp - lastUIUpdateRef.current > 120) {
        lastUIUpdateRef.current = timestamp;
        setProgress(Math.min(100, (elapsed / duration) * 100));
        setLiveSamples(intervalsRef.current.length);

        const recent = intervalsRef.current.slice(-90);
        if (recent.length >= 10) {
          const sorted = [...recent].sort((a, b) => a - b);
          const med = sorted[Math.floor(sorted.length / 2)];
          setLiveHz(med > 0 ? 1000 / med : 0);
        }
      }

      if (elapsed >= duration) {
        finishTest();
        return;
      }

      animationRef.current = requestAnimationFrame(measureFrame);
    },
    [drawGraph, finishTest]
  );

  /* -------------------------------------------------------------- */
  /*  Start / cancel                                                */
  /* -------------------------------------------------------------- */
  const startTest = () => {
    if (animationRef.current !== null) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }
    runningRef.current = false;

    setError("");
    setResult(null);
    setProgress(0);
    setLiveHz(0);
    setLiveSamples(0);

    intervalsRef.current = [];
    lastFrameRef.current = 0;
    lastUIUpdateRef.current = 0;

    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
      setError("Your browser does not support this test.");
      return;
    }

    runningRef.current = true;
    setRunning(true);
    startTimeRef.current = performance.now();
    animationRef.current = requestAnimationFrame(measureFrame);
  };

  const resetTest = useCallback(() => {
    runningRef.current = false;
    if (animationRef.current !== null) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }
    setRunning(false);
    setProgress(0);
    setLiveHz(0);
    setLiveSamples(0);
    setError("");
    setResult(null);
    intervalsRef.current = [];
    lastFrameRef.current = 0;
    lastUIUpdateRef.current = 0;
    drawGraph();
  }, [drawGraph]);

  /* -------------------------------------------------------------- */
  /*  Export                                                        */
  /* -------------------------------------------------------------- */
  const copyResults = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(formatResultsText(result));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Unable to copy results — clipboard access was blocked.");
    }
  };

  const downloadResults = () => {
    if (!result) return;
    try {
      const payload = {
        generatedAt: new Date().toISOString(),
        userAgent:
          typeof navigator !== "undefined" ? navigator.userAgent : "unknown",
        result,
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `refresh-rate-${new Date()
        .toISOString()
        .slice(0, 19)
        .replace(/[:T]/g, "-")}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("Unable to download results.");
    }
  };

  /* -------------------------------------------------------------- */
  /*  Effects                                                       */
  /* -------------------------------------------------------------- */

  /* Canvas sizing */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      if (w === 0 || h === 0) return;

      canvas.width = w * dpr;
      canvas.height = h * dpr;
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      canvasSizeRef.current = { w, h };
      if (!runningRef.current) drawGraph();
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [drawGraph]);

  /* Cleanup on unmount */
  useEffect(() => {
    return () => {
      runningRef.current = false;
      if (animationRef.current !== null) {
        cancelAnimationFrame(animationRef.current);
      }
    };
  }, []);

  /* Load history */
  useEffect(() => {
    try {
      const stored = localStorage.getItem(HISTORY_KEY);
      if (!stored) return;
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) setHistory(parsed.slice(0, 5));
    } catch {
      /* ignore */
    }
  }, []);

  /* -------------------------------------------------------------- */
  /*  Derived values                                                */
  /* -------------------------------------------------------------- */
  const histogramMax = useMemo(() => {
    if (!result || !result.histogram.length) return 1;
    return Math.max(...result.histogram.map((b) => b.count), 1);
  }, [result]);

  const displayHz = running
    ? liveHz
      ? Math.round(liveHz)
      : 0
    : result
      ? Math.round(result.estimatedHz)
      : 0;

  const statusLabel = running ? "Running" : result ? "Complete" : "Idle";

  const currentLabel = running
    ? liveHz
      ? getRefreshLabel(liveHz)
      : "Calibrating…"
    : result
      ? getRefreshLabel(result.estimatedHz)
      : "Click start to begin measuring.";

  /* -------------------------------------------------------------- */
  /*  Render                                                        */
  /* -------------------------------------------------------------- */
  return (
    <div className="rr-app">
      {/* ---------- Hero ---------- */}
      <header className="rr-hero">
        <div className="rr-hero-content">
          <div className="rr-eyebrow">DISPLAY PERFORMANCE SUITE</div>
          <h1>
            Refresh Rate <span className="rr-accent">Analyzer</span>
          </h1>
          <p>
            Precision frame-timing analysis that estimates your display&apos;s
            true refresh rate, measures stability, and detects standard rate
            profiles — entirely in your browser.
          </p>
          <div className="rr-hero-badges">
            <span className="rr-badge">
              <span className="rr-dot" />
              {running ? "Live measurement" : result ? "Analysis complete" : "Ready"}
            </span>
            <span className="rr-badge-outline">{COMMON_RATES.length} rate profiles</span>
            <span className="rr-badge-outline">Real-time graph</span>
          </div>
        </div>
        <div className="rr-hero-icon" aria-hidden="true">
          <svg viewBox="0 0 64 64" width="56" height="56" fill="none">
            <circle cx="32" cy="32" r="22" stroke="url(#rrGrad)" strokeWidth="2.5" strokeDasharray="6 5" />
            <circle cx="32" cy="32" r="13" stroke="url(#rrGrad)" strokeWidth="2.5" />
            <path d="M32 19v13l9 6" stroke="url(#rrGrad)" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="32" cy="32" r="2.4" fill="#ff5a1f" />
            <defs>
              <linearGradient id="rrGrad" x1="0" y1="0" x2="64" y2="64">
                <stop offset="0%" stopColor="#ff8a4f" />
                <stop offset="100%" stopColor="#e64a14" />
              </linearGradient>
            </defs>
          </svg>
        </div>
      </header>

      {/* ---------- Main grid ---------- */}
      <div className="rr-grid">
        {/* Test panel */}
        <section className="rr-card rr-panel">
          <div className="rr-panel-head">
            <div>
              <div className="rr-eyebrow">LIVE MONITOR</div>
              <h2>
                {running
                  ? "Measuring frame rate…"
                  : result
                    ? "Latest result"
                    : "Start a test"}
              </h2>
            </div>
            <div
              className={`rr-status${
                running ? " is-running" : result ? " is-done" : ""
              }`}
            >
              <span className="rr-status-dot" />
              {statusLabel}
            </div>
          </div>

          <div className="rr-display">
            <div className="rr-display-top">
              <span>
                {running
                  ? "LIVE FRAME RATE"
                  : result
                    ? "ESTIMATED REFRESH RATE"
                    : "WAITING TO START"}
              </span>
              {result?.detectedRate && !running && (
                <span className="rr-matched">
                  {result.detectedRate} Hz profile
                </span>
              )}
            </div>

            <div className="rr-number" aria-live="off">
              {running ? (liveHz ? liveHz.toFixed(0) : "—") : result ? Math.round(result.estimatedHz) : "—"}
              <span className="rr-unit">Hz</span>
            </div>

            <div className="rr-sub">
              {running
                ? `${liveSamples.toLocaleString()} frames sampled • ${currentLabel}`
                : currentLabel}
            </div>

            {/* Live graph */}
            <div className="rr-graph-wrap">
              <canvas
                ref={canvasRef}
                className="rr-graph"
                role="img"
                aria-label="Real-time frame interval graph"
              />
              {!running && !result && (
                <div className="rr-graph-empty">
                  Real-time frame timing will appear here
                </div>
              )}
            </div>

            {/* Progress */}
            <div className="rr-progress-row">
              <div className="rr-progress">
                <div
                  className="rr-progress-fill"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <span className="rr-progress-text">{Math.round(progress)}%</span>
            </div>

            {/* Mode selector */}
            <div className="rr-modes" role="group" aria-label="Test duration">
              {MODES.map((m) => (
                <button
                  key={m.value}
                  type="button"
                  disabled={running}
                  className={`rr-mode${mode === m.value ? " is-active" : ""}`}
                  onClick={() => setMode(m.value)}
                  aria-pressed={mode === m.value}
                >
                  <span>{m.label}</span>
                  <small>{m.hint}</small>
                </button>
              ))}
            </div>

            {/* Actions */}
            <div className="rr-actions">
              {!running ? (
                <button
                  type="button"
                  className="rr-btn rr-btn-primary"
                  onClick={startTest}
                >
                  {result ? "Run Again" : "Start Refresh Rate Test"}
                </button>
              ) : (
                <button
                  type="button"
                  className="rr-btn rr-btn-stop"
                  onClick={resetTest}
                >
                  Cancel Test
                </button>
              )}
              {result && !running && (
                <button
                  type="button"
                  className="rr-btn rr-btn-dark-ghost"
                  onClick={resetTest}
                >
                  Reset
                </button>
              )}
            </div>

            {error && <div className="rr-message rr-error">{error}</div>}
          </div>
        </section>

        {/* Sidebar */}
        <aside className="rr-side">
          <div className="rr-card rr-stability">
            <div className="rr-eyebrow">CONSISTENCY</div>
            {result ? (
              <>
                <div className="rr-score">
                  <span>{result.stability}</span>
                  <small>/100</small>
                </div>
                <div className="rr-score-bar">
                  <div style={{ width: `${result.stability}%` }} />
                </div>
                <div className="rr-score-label">
                  {getStabilityLabel(result.stability)}
                </div>
                <ul className="rr-mini-list">
                  <li>
                    <span>Jitter</span>
                    <strong>{result.jitter.toFixed(1)}%</strong>
                  </li>
                  <li>
                    <span>Within ±10%</span>
                    <strong>{result.withinTolerance.toFixed(1)}%</strong>
                  </li>
                  <li>
                    <span>Std deviation</span>
                    <strong>{result.stdDev.toFixed(2)} ms</strong>
                  </li>
                </ul>
              </>
            ) : (
              <>
                <div className="rr-score rr-score-muted">
                  <span>—</span>
                  <small>/100</small>
                </div>
                <div className="rr-score-bar">
                  <div style={{ width: "0%" }} />
                </div>
                <div className="rr-score-label">Awaiting test</div>
                <ul className="rr-mini-list rr-mini-muted">
                  <li>
                    <span>Jitter</span>
                    <strong>—</strong>
                  </li>
                  <li>
                    <span>Within ±10%</span>
                    <strong>—</strong>
                  </li>
                  <li>
                    <span>Std deviation</span>
                    <strong>—</strong>
                  </li>
                </ul>
              </>
            )}
          </div>

          {history.length > 0 && (
            <div className="rr-card">
              <div className="rr-eyebrow">RECENT TESTS</div>
              <ul className="rr-history">
                {history.map((h) => (
                  <li key={h.createdAt}>
                    <div>
                      <strong>{h.estimatedHz.toFixed(1)} Hz</strong>
                      <small>
                        {new Date(h.createdAt).toLocaleString(undefined, {
                          month: "short",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </small>
                    </div>
                    <span
                      className="rr-history-stab"
                      style={{
                        background:
                          h.stability >= 75
                            ? "rgba(34,197,94,0.12)"
                            : h.stability >= 50
                              ? "rgba(245,158,11,0.14)"
                              : "rgba(239,68,68,0.12)",
                        color:
                          h.stability >= 75
                            ? "#15803d"
                            : h.stability >= 50
                              ? "#b45309"
                              : "#b91c1c",
                      }}
                    >
                      {h.stability}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>

      {/* ---------- Detailed results ---------- */}
      {result && (
        <section className="rr-card rr-results">
          <div className="rr-results-head">
            <div>
              <div className="rr-eyebrow">DETAILED ANALYSIS</div>
              <h2>Test Results</h2>
            </div>
            <div className="rr-results-actions">
              <button
                type="button"
                className="rr-btn rr-btn-ghost"
                onClick={copyResults}
              >
                {copied ? "Copied!" : "Copy results"}
              </button>
              <button
                type="button"
                className="rr-btn rr-btn-ghost"
                onClick={downloadResults}
              >
                Download JSON
              </button>
            </div>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
              gap: "12px",
            }}
          >
            <Stat
              label="Estimated refresh rate"
              value={`${result.estimatedHz.toFixed(1)} Hz`}
              accent
            />
            <Stat
              label="Matched profile"
              value={result.detectedRate ? `${result.detectedRate} Hz` : "Unmatched"}
            />
            <Stat label="Average interval" value={`${result.average.toFixed(2)} ms`} />
            <Stat label="Median interval" value={`${result.median.toFixed(2)} ms`} />
            <Stat label="Fastest interval" value={`${result.minimum.toFixed(2)} ms`} />
            <Stat label="Slowest interval" value={`${result.maximum.toFixed(2)} ms`} />
            <Stat
              label="P5 / P95"
              value={`${result.p5.toFixed(1)} / ${result.p95.toFixed(1)} ms`}
            />
            <Stat label="Std deviation" value={`${result.stdDev.toFixed(2)} ms`} />
            <Stat label="Samples collected" value={result.samples.toLocaleString()} />
            <Stat label="Test duration" value={`${result.duration}s`} />
          </div>

          {/* Histogram */}
          {result.histogram.length > 0 && (
            <div className="rr-histogram">
              <div className="rr-sub-eyebrow">FRAME TIME DISTRIBUTION</div>
              <div className="rr-histogram-bars">
                {result.histogram.map((bin, i) => (
                  <div
                    key={i}
                    className="rr-hist-bar"
                    title={`${bin.start.toFixed(1)}–${bin.end.toFixed(1)} ms • ${bin.count} frames`}
                  >
                    <div
                      className="rr-hist-fill"
                      style={{ height: `${(bin.count / histogramMax) * 100}%` }}
                    />
                  </div>
                ))}
              </div>
              <div className="rr-hist-axis">
                <span>{result.histogram[0].start.toFixed(1)} ms</span>
                <span>Frame time</span>
                <span>
                  {result.histogram[result.histogram.length - 1].end.toFixed(1)} ms
                </span>
              </div>
            </div>
          )}

          <div className="rr-disclaimer">
            <strong>Note:</strong> This is an estimate based on browser animation
            frame timing. It cannot directly read your monitor&apos;s hardware
            refresh-rate setting. Browser throttling, OS compositing and
            variable refresh-rate technologies (G-Sync, FreeSync) can influence
            results.
          </div>
        </section>
      )}

      {/* ---------- Tips ---------- */}
      <section className="rr-card rr-tips">
        <div className="rr-eyebrow">GETTING THE BEST RESULT</div>
        <h2>Maximise accuracy</h2>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: "14px",
          }}
        >
          <Tip
            icon="🖥️"
            title="Use a desktop browser"
            text="Chrome, Edge or Firefox provide more consistent frame timing than mobile browsers."
          />
          <Tip
            icon="🎯"
            title="Keep the tab focused"
            text="Background tabs are throttled and will produce inaccurate measurements."
          />
          <Tip
            icon="🔋"
            title="Disable power saving"
            text="Battery-saving modes can cap the refresh rate of your display."
          />
          <Tip
            icon="⚡"
            title="Close heavy apps"
            text="Other applications can interrupt the browser's animation frame scheduling."
          />
          <Tip
            icon="🎮"
            title="Check VRR settings"
            text="Variable refresh rate can make the measured value fluctuate."
          />
          <Tip
            icon="⚙️"
            title="Verify in OS settings"
            text="Cross-check the result with your operating system's display settings."
          />
        </div>
      </section>

      {/* ---------- Styles ---------- */}
      <style jsx>{`
        .rr-app {
          --rr-primary: #ff5a1f;
          --rr-primary-dark: #e64a14;
          --rr-text: #1a1a1f;
          --rr-muted: #6b7280;
          --rr-border: #f0ebe8;
          --rr-radius: 20px;

          max-width: 1140px;
          margin: 0 auto;
          padding: 32px 20px 64px;
          display: grid;
          gap: 20px;
          color: var(--rr-text);
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto,
            Helvetica, Arial, sans-serif;
          background: radial-gradient(
            ellipse at top,
            rgba(255, 90, 31, 0.06) 0%,
            transparent 55%
          );
          border-radius: 24px;
        }

        /* ----- Hero ----- */
        .rr-hero {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 24px;
          padding: 28px 30px;
          border-radius: 24px;
          background: linear-gradient(135deg, #fff7f2 0%, #ffece1 60%, #fff 100%);
          border: 1px solid rgba(255, 90, 31, 0.14);
          position: relative;
          overflow: hidden;
        }
        .rr-hero::before {
          content: "";
          position: absolute;
          top: -60%;
          right: -10%;
          width: 45%;
          height: 200%;
          background: radial-gradient(
            circle,
            rgba(255, 90, 31, 0.18),
            transparent 65%
          );
          filter: blur(30px);
          pointer-events: none;
        }
        .rr-hero-content {
          position: relative;
          z-index: 1;
          max-width: 640px;
        }
        .rr-eyebrow {
          color: var(--rr-primary);
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1.6px;
          text-transform: uppercase;
        }
        .rr-hero h1 {
          margin: 10px 0 10px;
          font-size: clamp(26px, 3.6vw, 38px);
          font-weight: 850;
          letter-spacing: -0.02em;
          line-height: 1.1;
        }
        .rr-accent {
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
        }
        .rr-hero p {
          margin: 0;
          color: #5b5b62;
          line-height: 1.65;
          font-size: 15px;
          max-width: 560px;
        }
        .rr-hero-badges {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 18px;
        }
        .rr-badge,
        .rr-badge-outline {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 12px;
          border-radius: 99px;
          font-size: 12px;
          font-weight: 700;
        }
        .rr-badge {
          background: rgba(255, 90, 31, 0.12);
          color: #b23a0c;
        }
        .rr-badge-outline {
          background: rgba(255, 255, 255, 0.75);
          border: 1px solid rgba(0, 0, 0, 0.06);
          color: #5b5b62;
        }
        .rr-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #ff5a1f;
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.2);
        }
        .rr-hero-icon {
          position: relative;
          z-index: 1;
          flex-shrink: 0;
          width: 92px;
          height: 92px;
          border-radius: 24px;
          display: grid;
          place-items: center;
          background: rgba(255, 255, 255, 0.7);
          border: 1px solid rgba(255, 90, 31, 0.2);
          box-shadow: 0 10px 30px -12px rgba(255, 90, 31, 0.4);
        }

        /* ----- Grid ----- */
        .rr-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
          gap: 20px;
          align-items: start;
        }
        .rr-side {
          display: grid;
          gap: 20px;
          align-content: start;
        }

        /* ----- Cards ----- */
        .rr-card {
          background: #fff;
          border: 1px solid var(--rr-border);
          border-radius: var(--rr-radius);
          padding: 24px;
          box-shadow: 0 12px 40px -20px rgba(0, 0, 0, 0.1);
        }

        .rr-panel {
          padding: 24px;
          position: relative;
          overflow: hidden;
        }
        .rr-panel::before {
          content: "";
          position: absolute;
          top: 0;
          left: 24px;
          right: 24px;
          height: 2px;
          background: linear-gradient(
            90deg,
            transparent,
            rgba(255, 90, 31, 0.6),
            transparent
          );
        }
        .rr-panel-head {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 12px;
        }
        .rr-panel-head h2 {
          margin: 8px 0 0;
          font-size: 22px;
          font-weight: 800;
        }
        .rr-status {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 6px 12px;
          border-radius: 99px;
          font-size: 12px;
          font-weight: 700;
          background: #f4f1ef;
          color: #6b6b6b;
          flex-shrink: 0;
        }
        .rr-status-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #b9b9b9;
        }
        .rr-status.is-running {
          background: rgba(34, 197, 94, 0.12);
          color: #15803d;
        }
        .rr-status.is-running .rr-status-dot {
          background: #22c55e;
          animation: rrPulse 1.2s ease-in-out infinite;
        }
        .rr-status.is-done {
          background: rgba(255, 90, 31, 0.12);
          color: #b23a0c;
        }
        .rr-status.is-done .rr-status-dot {
          background: #ff5a1f;
        }
        @keyframes rrPulse {
          0%,
          100% {
            box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.5);
          }
          50% {
            box-shadow: 0 0 0 6px rgba(34, 197, 94, 0);
          }
        }

        /* ----- Display ----- */
        .rr-display {
          margin-top: 18px;
          padding: 26px 24px;
          border-radius: 20px;
          background: linear-gradient(145deg, #1c1a22 0%, #251b18 55%, #2a1a12 100%);
          color: #f5f3f0;
          position: relative;
          overflow: hidden;
          border: 1px solid rgba(255, 90, 31, 0.18);
          box-shadow:
            0 20px 60px -25px rgba(255, 90, 31, 0.35),
            inset 0 1px 0 rgba(255, 255, 255, 0.06);
        }
        .rr-display::before {
          content: "";
          position: absolute;
          top: -40%;
          left: 50%;
          width: 60%;
          height: 80%;
          background: radial-gradient(
            circle,
            rgba(255, 90, 31, 0.22),
            transparent 70%
          );
          transform: translateX(-50%);
          filter: blur(40px);
          pointer-events: none;
        }
        .rr-display-top {
          position: relative;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 10px;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1.4px;
          color: rgba(255, 255, 255, 0.55);
        }
        .rr-matched {
          padding: 4px 10px;
          border-radius: 99px;
          background: rgba(255, 90, 31, 0.18);
          color: #ffb08a;
          letter-spacing: 0.5px;
        }
        .rr-number {
          position: relative;
          margin: 10px 0 4px;
          font-size: clamp(64px, 11vw, 104px);
          font-weight: 850;
          line-height: 1;
          letter-spacing: -0.03em;
          font-variant-numeric: tabular-nums;
          background: linear-gradient(180deg, #ffc7a8 0%, #ff5a1f 55%, #e64a14 100%);
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
          filter: drop-shadow(0 4px 24px rgba(255, 90, 31, 0.4));
        }
        .rr-unit {
          margin-left: 8px;
          font-size: 0.28em;
          font-weight: 700;
          letter-spacing: 0;
          background: none;
          -webkit-text-fill-color: rgba(255, 255, 255, 0.55);
        }
        .rr-sub {
          position: relative;
          color: rgba(255, 255, 255, 0.62);
          font-size: 14px;
          margin-bottom: 18px;
        }
        .rr-graph-wrap {
          position: relative;
          margin-bottom: 16px;
          border-radius: 14px;
          background: rgba(255, 255, 255, 0.04);
          border: 1px solid rgba(255, 255, 255, 0.07);
          overflow: hidden;
        }
        .rr-graph {
          display: block;
          width: 100%;
          height: 148px;
        }
        .rr-graph-empty {
          position: absolute;
          inset: 0;
          display: grid;
          place-items: center;
          color: rgba(255, 255, 255, 0.32);
          font-size: 13px;
          text-align: center;
          padding: 20px;
          pointer-events: none;
        }
        .rr-progress-row {
          display: flex;
          align-items: center;
          gap: 12px;
        }
        .rr-progress {
          flex: 1;
          height: 6px;
          background: rgba(255, 255, 255, 0.08);
          border-radius: 99px;
          overflow: hidden;
        }
        .rr-progress-fill {
          height: 100%;
          background: linear-gradient(90deg, #ff5a1f, #ffa37a);
          border-radius: inherit;
          transition: width 0.15s linear;
          box-shadow: 0 0 12px rgba(255, 90, 31, 0.5);
        }
        .rr-progress-text {
          font-size: 12px;
          font-weight: 700;
          color: rgba(255, 255, 255, 0.6);
          font-variant-numeric: tabular-nums;
          min-width: 36px;
          text-align: right;
        }

        /* ----- Mode segmented control ----- */
        .rr-modes {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 4px;
          margin-top: 18px;
          padding: 4px;
          background: rgba(255, 255, 255, 0.05);
          border: 1px solid rgba(255, 255, 255, 0.07);
          border-radius: 12px;
        }
        .rr-mode {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 2px;
          padding: 9px 6px;
          background: transparent;
          border: none;
          border-radius: 9px;
          color: rgba(255, 255, 255, 0.55);
          cursor: pointer;
          font-size: 13px;
          font-weight: 700;
          transition: all 0.2s ease;
        }
        .rr-mode small {
          font-size: 10px;
          font-weight: 500;
          opacity: 0.75;
        }
        .rr-mode:hover:not(:disabled):not(.is-active) {
          color: rgba(255, 255, 255, 0.85);
          background: rgba(255, 255, 255, 0.04);
        }
        .rr-mode.is-active {
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          color: #fff;
          box-shadow: 0 4px 14px -4px rgba(255, 90, 31, 0.7);
        }
        .rr-mode:disabled {
          cursor: not-allowed;
          opacity: 0.55;
        }

        /* ----- Buttons ----- */
        .rr-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          margin-top: 18px;
        }
        .rr-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          min-height: 48px;
          padding: 0 22px;
          border-radius: 12px;
          border: none;
          font-size: 14px;
          font-weight: 750;
          cursor: pointer;
          transition:
            transform 0.2s ease,
            box-shadow 0.2s ease,
            background 0.2s ease;
        }
        .rr-btn-primary {
          flex: 1;
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          color: #fff;
          box-shadow: 0 8px 24px -8px rgba(255, 90, 31, 0.7);
        }
        .rr-btn-primary:hover {
          transform: translateY(-1px);
          box-shadow: 0 12px 28px -8px rgba(255, 90, 31, 0.85);
        }
        .rr-btn-stop {
          flex: 1;
          background: rgba(255, 255, 255, 0.08);
          color: #fff;
          border: 1px solid rgba(255, 255, 255, 0.14);
        }
        .rr-btn-stop:hover {
          background: rgba(255, 255, 255, 0.14);
        }
        .rr-btn-dark-ghost {
          background: rgba(255, 255, 255, 0.05);
          color: rgba(255, 255, 255, 0.85);
          border: 1px solid rgba(255, 255, 255, 0.1);
        }
        .rr-btn-dark-ghost:hover {
          background: rgba(255, 255, 255, 0.11);
        }
        .rr-btn-ghost {
          background: #f4f1ef;
          color: #333;
        }
        .rr-btn-ghost:hover {
          background: #ebe6e2;
        }

        /* ----- Messages ----- */
        .rr-message {
          margin-top: 16px;
          padding: 13px 15px;
          border-radius: 10px;
          font-size: 13px;
          line-height: 1.6;
        }
        .rr-error {
          color: #a32222;
          background: rgba(255, 90, 31, 0.08);
          border: 1px solid rgba(255, 90, 31, 0.25);
        }

        /* ----- Sidebar cards ----- */
        .rr-stability .rr-score {
          display: flex;
          align-items: baseline;
          gap: 4px;
          margin: 14px 0 8px;
          font-size: 56px;
          font-weight: 850;
          line-height: 1;
          color: #ff5a1f;
          font-variant-numeric: tabular-nums;
          filter: drop-shadow(0 4px 18px rgba(255, 90, 31, 0.25));
        }
        .rr-stability .rr-score small {
          font-size: 18px;
          font-weight: 700;
          color: #a8a8b0;
          filter: none;
        }
        .rr-score-muted {
          color: #d8d4d0 !important;
          filter: none !important;
        }
        .rr-score-bar {
          height: 8px;
          background: #f0ebe8;
          border-radius: 99px;
          overflow: hidden;
        }
        .rr-score-bar > div {
          height: 100%;
          background: linear-gradient(90deg, #ff5a1f, #e64a14);
          border-radius: inherit;
          transition: width 0.4s ease;
        }
        .rr-score-label {
          margin-top: 8px;
          font-size: 13px;
          font-weight: 700;
          color: #555;
        }
        .rr-mini-list {
          list-style: none;
          margin: 16px 0 0;
          padding: 0;
          display: grid;
          gap: 8px;
        }
        .rr-mini-list li {
          display: flex;
          justify-content: space-between;
          font-size: 13px;
          color: #6b6b72;
          padding: 7px 0;
          border-bottom: 1px dashed #f0ebe8;
        }
        .rr-mini-list li:last-child {
          border-bottom: none;
        }
        .rr-mini-list strong {
          color: #1a1a1f;
          font-variant-numeric: tabular-nums;
        }
        .rr-mini-muted strong {
          color: #c4c0bc;
        }

        /* ----- History ----- */
        .rr-history {
          list-style: none;
          margin: 14px 0 0;
          padding: 0;
          display: grid;
          gap: 10px;
        }
        .rr-history li {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 10px 12px;
          background: #faf8f6;
          border: 1px solid #f2ede9;
          border-radius: 12px;
        }
        .rr-history li > div {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }
        .rr-history strong {
          font-size: 14px;
          color: #1a1a1f;
          font-variant-numeric: tabular-nums;
        }
        .rr-history small {
          font-size: 11px;
          color: #9b9ba2;
        }
        .rr-history-stab {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 40px;
          height: 28px;
          padding: 0 8px;
          border-radius: 8px;
          font-size: 12px;
          font-weight: 800;
          font-variant-numeric: tabular-nums;
        }

        /* ----- Detailed results ----- */
        .rr-results-head {
          display: flex;
          justify-content: space-between;
          align-items: flex-end;
          gap: 16px;
          flex-wrap: wrap;
          margin-bottom: 20px;
        }
        .rr-results-head h2 {
          margin: 8px 0 0;
          font-size: 22px;
          font-weight: 800;
        }
        .rr-results-actions {
          display: flex;
          gap: 8px;
        }
        .rr-results-actions .rr-btn {
          min-height: 40px;
          font-size: 13px;
          padding: 0 16px;
        }

        /* ----- Histogram ----- */
        .rr-histogram {
          margin-top: 24px;
          padding: 20px;
          background: #faf8f6;
          border: 1px solid #f2ede9;
          border-radius: 16px;
        }
        .rr-sub-eyebrow {
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1.3px;
          color: #9b9ba2;
          margin-bottom: 14px;
        }
        .rr-histogram-bars {
          display: flex;
          align-items: flex-end;
          gap: 3px;
          height: 110px;
        }
        .rr-hist-bar {
          flex: 1;
          height: 100%;
          display: flex;
          align-items: flex-end;
          min-width: 0;
        }
        .rr-hist-fill {
          width: 100%;
          border-radius: 4px 4px 2px 2px;
          background: linear-gradient(180deg, #ff8a4f, #ff5a1f);
          min-height: 2px;
          transition: height 0.3s ease;
          opacity: 0.85;
        }
        .rr-hist-bar:hover .rr-hist-fill {
          opacity: 1;
        }
        .rr-hist-axis {
          display: flex;
          justify-content: space-between;
          margin-top: 10px;
          font-size: 11px;
          color: #9b9ba2;
          font-variant-numeric: tabular-nums;
        }

        /* ----- Disclaimer ----- */
        .rr-disclaimer {
          margin-top: 20px;
          padding: 14px 16px;
          border-radius: 12px;
          background: #fffaf2;
          border: 1px solid #f3e6c9;
          color: #7a5b16;
          font-size: 13px;
          line-height: 1.65;
        }

        /* ----- Tips ----- */
        .rr-tips h2 {
          margin: 8px 0 18px;
          font-size: 22px;
          font-weight: 800;
        }

        /* ----- Responsive ----- */
        @media (max-width: 900px) {
          .rr-grid {
            grid-template-columns: 1fr;
          }
        }
        @media (max-width: 640px) {
          .rr-app {
            padding: 20px 14px 48px;
          }
          .rr-hero {
            flex-direction: column;
            align-items: flex-start;
            padding: 22px;
          }
          .rr-hero-icon {
            width: 72px;
            height: 72px;
            align-self: flex-end;
          }
          .rr-card {
            padding: 18px;
          }
          .rr-display {
            padding: 22px 18px;
          }
          .rr-panel-head h2,
          .rr-results-head h2,
          .rr-tips h2 {
            font-size: 19px;
          }
          .rr-results-actions {
            width: 100%;
          }
          .rr-results-actions .rr-btn {
            flex: 1;
          }
        }
      `}</style>
    </div>
  );
}