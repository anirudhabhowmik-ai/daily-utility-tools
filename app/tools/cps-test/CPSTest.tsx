"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/* -------------------------------------------------------------------------- */
/*  Types & constants                                                         */
/* -------------------------------------------------------------------------- */

type Phase = "idle" | "countdown" | "running" | "finished";
type StartMode = "click" | "countdown";

type Entry = {
  id: number;
  ts: number;
  duration: number;
  clicks: number;
  cps: number;
  peak: number;
  consistency: number;
};

type Store = {
  bests: Record<string, number>;
  history: Entry[];
  totalTests: number;
  totalClicks: number;
};

type Settings = {
  duration: number;
  sound: boolean;
  keyboard: boolean;
  startMode: StartMode;
};

type Analysis = {
  clicks: number;
  cps: number;
  duration: number;
  peak: number;
  consistency: number;
  avgInterval: number;
  fastest: number;
  firstHalf: number;
  secondHalf: number;
  buckets: number[];
  bucketSize: number;
  isRecord: boolean;
  previousBest: number;
};

type Ripple = { id: number; x: number; y: number; t: number };

const DURATIONS = [1, 2, 5, 10, 15, 30, 60];
const MAX_CUSTOM = 120;
const STORE_KEY = "toolsab-cps-test-v2";
const SETTINGS_KEY = "toolsab-cps-settings-v2";
const HISTORY_LIMIT = 50;
const RESULT_LOCK_MS = 800;

const DEFAULT_SETTINGS: Settings = {
  duration: 5,
  sound: false,
  keyboard: false,
  startMode: "click",
};

const RANKS = [
  { min: 0, name: "Sleepy Sloth", emoji: "🦥", tip: "Loosen your wrist and try a few warm-up clicks." },
  { min: 3, name: "Rookie Clicker", emoji: "🐣", tip: "You are getting started. Keep your finger relaxed." },
  { min: 5, name: "Steady Clicker", emoji: "🙂", tip: "Solid speed. Rhythm will push you higher." },
  { min: 7, name: "Speed Runner", emoji: "⚡", tip: "Fast hands. Work on staying consistent." },
  { min: 9, name: "Click Pro", emoji: "🔥", tip: "Impressive. Few people click this quickly." },
  { min: 11, name: "Elite Clicker", emoji: "💎", tip: "Elite speed. Mind your wrist and take breaks." },
  { min: 13, name: "Legendary", emoji: "👑", tip: "Legendary. You are in rare territory." },
];

const FAQS = [
  {
    q: "What is a good CPS score?",
    a: "With normal clicking, most people land somewhere around 5 to 7 CPS. Scores of 8 to 10 are fast, and anything higher usually involves a special technique such as jitter, butterfly or drag clicking. The ranks in this tool are for fun and give you a target to beat.",
  },
  {
    q: "How is CPS calculated?",
    a: "CPS is your total number of clicks divided by the test duration in seconds. If you make 60 clicks in 10 seconds, your score is 6 CPS. This tool also shows your peak CPS, which is your fastest one-second burst during the test.",
  },
  {
    q: "Why is my score lower on longer tests?",
    a: "Your hand tires over time, so it is normal to click slower in a 30 or 60 second test than in a 1 or 2 second burst. That is why this tool saves a separate personal best for every test duration.",
  },
  {
    q: "Does my mouse affect my score?",
    a: "Yes. Mouse switches, button debounce settings and polling rate can all change how many fast clicks register. For fair comparisons, always test with the same mouse and the same surface.",
  },
  {
    q: "Does this work on phones and tablets?",
    a: "Yes. Every tap on the target counts, and you can tap with several fingers. For the cleanest result, use a phone held in landscape and tap with two thumbs or two fingers.",
  },
  {
    q: "Is my data saved or shared?",
    a: "Your personal bests, history and settings are stored only in your own browser with local storage. They are never sent to a server. Clearing your browser data or using the Clear all data button removes them.",
  },
];

/* -------------------------------------------------------------------------- */
/*  Pure helpers                                                              */
/* -------------------------------------------------------------------------- */

function emptyStore(): Store {
  return { bests: {}, history: [], totalTests: 0, totalClicks: 0 };
}

function sanitizeStore(value: unknown): Store {
  const base = emptyStore();
  if (!value || typeof value !== "object") return base;
  const o = value as Partial<Store>;

  const bests: Record<string, number> = {};
  if (o.bests && typeof o.bests === "object") {
    for (const [k, v] of Object.entries(o.bests)) {
      if (typeof v === "number" && Number.isFinite(v) && v > 0) bests[k] = v;
    }
  }

  const history = Array.isArray(o.history)
    ? o.history
        .filter(
          (e) =>
            e &&
            typeof e.cps === "number" &&
            Number.isFinite(e.cps) &&
            typeof e.duration === "number" &&
            Number.isFinite(e.duration)
        )
        .slice(0, HISTORY_LIMIT)
    : [];

  return {
    bests,
    history,
    totalTests:
      typeof o.totalTests === "number" && Number.isFinite(o.totalTests)
        ? o.totalTests
        : history.length,
    totalClicks:
      typeof o.totalClicks === "number" && Number.isFinite(o.totalClicks)
        ? o.totalClicks
        : history.reduce((sum, e) => sum + (e.clicks || 0), 0),
  };
}

function sanitizeSettings(value: unknown): Settings {
  if (!value || typeof value !== "object") return DEFAULT_SETTINGS;
  const o = value as Partial<Settings>;
  const d = Math.round(Number(o.duration));
  return {
    duration: Number.isFinite(d) && d >= 1 && d <= MAX_CUSTOM ? d : DEFAULT_SETTINGS.duration,
    sound: o.sound === true,
    keyboard: o.keyboard === true,
    startMode: o.startMode === "countdown" ? "countdown" : "click",
  };
}

function getRankIndex(cps: number) {
  let index = 0;
  RANKS.forEach((r, i) => {
    if (cps >= r.min) index = i;
  });
  return index;
}

function liveRate(times: number[], elapsed: number) {
  const w = Math.min(1, Math.max(elapsed, 0.3));
  let count = 0;
  for (let i = times.length - 1; i >= 0; i--) {
    if (elapsed - times[i] <= w) count++;
    else break;
  }
  return count / w;
}

function analyze(times: number[], duration: number): Omit<Analysis, "isRecord" | "previousBest"> {
  const n = times.length;
  const cps = n / duration;

  // Peak: busiest window of up to one second.
  const w = Math.min(1, duration);
  let peakCount = 0;
  let j = 0;
  for (let i = 0; i < n; i++) {
    while (times[i] - times[j] >= w) j++;
    peakCount = Math.max(peakCount, i - j + 1);
  }
  const peak = n > 0 ? peakCount / w : 0;

  // Intervals between clicks.
  const intervals: number[] = [];
  for (let i = 1; i < n; i++) intervals.push(times[i] - times[i - 1]);
  const mean = intervals.length ? intervals.reduce((a, b) => a + b, 0) / intervals.length : 0;
  const avgInterval = mean * 1000;
  const fastest = intervals.length ? Math.min(...intervals) * 1000 : 0;

  let consistency = 0;
  if (intervals.length >= 3 && mean > 0) {
    const variance = intervals.reduce((a, b) => a + (b - mean) ** 2, 0) / intervals.length;
    const cv = Math.sqrt(variance) / mean;
    consistency = Math.max(0, Math.min(100, Math.round(100 - cv * 100)));
  }

  // First half vs second half.
  const half = duration / 2;
  const first = times.filter((t) => t < half).length;
  const second = n - first;

  // Clicks-per-second timeline.
  const bucketSize = duration <= 2 ? 0.25 : duration <= 10 ? 0.5 : 1;
  const bucketCount = Math.max(1, Math.ceil(duration / bucketSize));
  const counts = new Array<number>(bucketCount).fill(0);
  times.forEach((t) => {
    counts[Math.min(bucketCount - 1, Math.floor(t / bucketSize))]++;
  });

  return {
    clicks: n,
    cps,
    duration,
    peak,
    consistency,
    avgInterval,
    fastest,
    firstHalf: first / half,
    secondHalf: second / half,
    buckets: counts.map((c) => c / bucketSize),
    bucketSize,
  };
}

function drawResultCard(r: Analysis, rank: { name: string; emoji: string }) {
  const canvas = document.createElement("canvas");
  canvas.width = 1200;
  canvas.height = 630;
  const g = canvas.getContext("2d");
  if (!g) return canvas;

  const font = "system-ui, -apple-system, Segoe UI, Roboto, sans-serif";
  const grad = g.createLinearGradient(0, 0, 1200, 630);
  grad.addColorStop(0, "#ff5a1f");
  grad.addColorStop(1, "#e64a14");
  g.fillStyle = grad;
  g.fillRect(0, 0, 1200, 630);

  g.fillStyle = "rgba(255,255,255,0.09)";
  g.beginPath();
  g.arc(1080, 90, 270, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(110, 620, 210, 0, Math.PI * 2);
  g.fill();

  g.fillStyle = "#ffffff";
  g.font = `700 32px ${font}`;
  g.fillText("Clicks Per Second Test", 70, 100);

  g.font = `800 200px ${font}`;
  g.fillText(r.cps.toFixed(2), 66, 310);

  g.font = `700 54px ${font}`;
  g.fillText("CPS", 72, 378);

  g.font = `700 48px ${font}`;
  g.fillText(`${rank.emoji} ${rank.name}`, 70, 462);

  g.font = `600 32px ${font}`;
  g.fillStyle = "rgba(255,255,255,0.92)";
  g.fillText(
    `${r.clicks} clicks in ${r.duration}s, peak ${r.peak.toFixed(1)} CPS`,
    70,
    530
  );

  g.font = `600 26px ${font}`;
  g.textAlign = "right";
  g.fillText(window.location.host, 1130, 580);

  return canvas;
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export default function CPSTest() {
  const [phase, setPhase] = useState<Phase>("idle");
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [store, setStore] = useState<Store>(emptyStore);
  const [loaded, setLoaded] = useState(false);

  const [clicks, setClicks] = useState(0);
  const [timeLeft, setTimeLeft] = useState(0);
  const [progress, setProgress] = useState(100);
  const [liveCps, setLiveCps] = useState(0);
  const [countdown, setCountdown] = useState(3);
  const [result, setResult] = useState<Analysis | null>(null);
  const [ripples, setRipples] = useState<Ripple[]>([]);

  const [customOpen, setCustomOpen] = useState(false);
  const [customValue, setCustomValue] = useState("");
  const [notice, setNotice] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);

  const targetRef = useRef<HTMLDivElement>(null);
  const phaseRef = useRef<Phase>("idle");
  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS);
  const storeRef = useRef<Store>(emptyStore());
  const timesRef = useRef<number[]>([]);
  const startRef = useRef(0);
  const runDurationRef = useRef(5);
  const lastUiRef = useRef(0);
  const lockRef = useRef(0);
  const rafRef = useRef(0);
  const countdownTimerRef = useRef(0);
  const noticeTimerRef = useRef(0);
  const clearTimerRef = useRef(0);
  const rippleIdRef = useRef(0);
  const audioRef = useRef<AudioContext | null>(null);

  /* ------------------------------ persistence ----------------------------- */

  useEffect(() => {
    try {
      const rawStore = localStorage.getItem(STORE_KEY);
      if (rawStore) setStore(sanitizeStore(JSON.parse(rawStore)));

      const rawSettings = localStorage.getItem(SETTINGS_KEY);
      if (rawSettings) {
        const s = sanitizeSettings(JSON.parse(rawSettings));
        setSettings(s);
        if (!DURATIONS.includes(s.duration)) {
          setCustomOpen(true);
          setCustomValue(String(s.duration));
        }
      }
    } catch {
      // The test still works if browser storage is unavailable.
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    storeRef.current = store;
  }, [store]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(store));
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage errors.
    }
  }, [store, settings, loaded]);

  /* -------------------------------- helpers ------------------------------- */

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setNotice(""), 2600);
  }, []);

  const stopTimers = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    window.clearInterval(countdownTimerRef.current);
    countdownTimerRef.current = 0;
  }, []);

  const playBlip = useCallback(() => {
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      if (!audioRef.current) audioRef.current = new AC();
      const ctx = audioRef.current;
      if (ctx.state === "suspended") void ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = 520 + Math.random() * 70;
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.06);
    } catch {
      // Sound is optional.
    }
  }, []);

  /* ------------------------------ test engine ----------------------------- */

  const finish = useCallback(() => {
    if (phaseRef.current !== "running") return;
    cancelAnimationFrame(rafRef.current);

    const duration = runDurationRef.current;
    const base = analyze(timesRef.current.slice(), duration);
    const key = String(duration);
    const previousBest = storeRef.current.bests[key] ?? 0;
    const isRecord = base.clicks > 0 && base.cps > previousBest;

    phaseRef.current = "finished";
    lockRef.current = performance.now() + RESULT_LOCK_MS;

    setPhase("finished");
    setProgress(0);
    setTimeLeft(0);
    setLiveCps(0);
    setClicks(base.clicks);
    setResult({ ...base, isRecord, previousBest });

    if (base.clicks > 0) {
      setStore((s) => {
        const entry: Entry = {
          id: Date.now(),
          ts: Date.now(),
          duration,
          clicks: base.clicks,
          cps: base.cps,
          peak: base.peak,
          consistency: base.consistency,
        };
        return {
          bests: isRecord ? { ...s.bests, [key]: base.cps } : s.bests,
          history: [entry, ...s.history].slice(0, HISTORY_LIMIT),
          totalTests: s.totalTests + 1,
          totalClicks: s.totalClicks + base.clicks,
        };
      });
    }
  }, []);

  const tick = useCallback(() => {
    if (phaseRef.current !== "running") return;
    const now = performance.now();
    const elapsed = (now - startRef.current) / 1000;
    const duration = runDurationRef.current;

    if (elapsed >= duration) {
      finish();
      return;
    }

    if (now - lastUiRef.current >= 40) {
      lastUiRef.current = now;
      setTimeLeft(duration - elapsed);
      setProgress(((duration - elapsed) / duration) * 100);
      setLiveCps(liveRate(timesRef.current, elapsed));
    }

    rafRef.current = requestAnimationFrame(tick);
  }, [finish]);

  const beginRun = useCallback(() => {
    stopTimers();
    const duration = settingsRef.current.duration;
    runDurationRef.current = duration;
    timesRef.current = [];
    startRef.current = performance.now();
    lastUiRef.current = 0;
    phaseRef.current = "running";

    setPhase("running");
    setResult(null);
    setClicks(0);
    setTimeLeft(duration);
    setProgress(100);
    setLiveCps(0);
    setRipples([]);

    rafRef.current = requestAnimationFrame(tick);
  }, [stopTimers, tick]);

  const startCountdown = useCallback(() => {
    if (phaseRef.current === "running" || phaseRef.current === "countdown") return;
    stopTimers();
    phaseRef.current = "countdown";
    setPhase("countdown");
    setResult(null);
    setClicks(0);
    setCountdown(3);

    let n = 3;
    countdownTimerRef.current = window.setInterval(() => {
      n -= 1;
      if (n <= 0) {
        window.clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = 0;
        beginRun();
      } else {
        setCountdown(n);
      }
    }, 800);
  }, [stopTimers, beginRun]);

  const resetTest = useCallback(() => {
    stopTimers();
    phaseRef.current = "idle";
    timesRef.current = [];
    setPhase("idle");
    setClicks(0);
    setProgress(100);
    setLiveCps(0);
    setRipples([]);
    setResult(null);
  }, [stopTimers]);

  const press = useCallback(
    (clientX: number | null, clientY: number | null, el: HTMLElement | null) => {
      const now = performance.now();
      const current = phaseRef.current;

      if (current === "countdown") return;
      if (current === "finished" && now < lockRef.current) return;

      if (current !== "running") {
        if (settingsRef.current.startMode === "countdown") {
          startCountdown();
          return;
        }
        beginRun();
      }

      const t = (performance.now() - startRef.current) / 1000;
      if (t >= runDurationRef.current) {
        finish();
        return;
      }

      timesRef.current.push(t);
      setClicks(timesRef.current.length);

      if (settingsRef.current.sound) playBlip();

      if (el) {
        const rect = el.getBoundingClientRect();
        const x = clientX === null ? rect.width / 2 : clientX - rect.left;
        const y = clientY === null ? rect.height / 2 : clientY - rect.top;
        setRipples((list) =>
          [...list.filter((r) => now - r.t < 600), { id: ++rippleIdRef.current, x, y, t: now }].slice(-14)
        );
      }
    },
    [beginRun, finish, playBlip, startCountdown]
  );

  /* ------------------------------ global events --------------------------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && (phaseRef.current === "running" || phaseRef.current === "countdown")) {
        resetTest();
        showNotice("Test cancelled.");
      }
    };
    const onVisibility = () => {
      if (document.hidden && (phaseRef.current === "running" || phaseRef.current === "countdown")) {
        resetTest();
        showNotice("Test cancelled because you left the tab.");
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [resetTest, showNotice]);

  useEffect(() => {
    return () => {
      cancelAnimationFrame(rafRef.current);
      window.clearInterval(countdownTimerRef.current);
      window.clearTimeout(noticeTimerRef.current);
      window.clearTimeout(clearTimerRef.current);
      void audioRef.current?.close().catch(() => undefined);
    };
  }, []);

  /* ------------------------------ UI handlers ----------------------------- */

  const busy = phase === "running" || phase === "countdown";

  function onTargetPointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!e.isTrusted) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    press(e.clientX, e.clientY, e.currentTarget);
  }

  function onTargetKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.code !== "Space" && e.key !== "Enter") return;
    e.preventDefault();
    if (e.repeat) return;
    if (!settingsRef.current.keyboard) {
      showNotice("Keyboard clicks are off. Turn on Keyboard in the options to use Space or Enter.");
      return;
    }
    press(null, null, e.currentTarget);
  }

  function setDuration(value: number) {
    if (busy) return;
    setSettings((s) => ({ ...s, duration: value }));
    if (phase === "finished") resetTest();
  }

  function pickPreset(value: number) {
    if (busy) return;
    setCustomOpen(false);
    setDuration(value);
  }

  function onCustomChange(raw: string) {
    if (busy) return;
    const digits = raw.replace(/\D/g, "").slice(0, 3);
    setCustomValue(digits);
    const n = parseInt(digits, 10);
    if (n >= 1 && n <= MAX_CUSTOM) setDuration(n);
  }

  function updateSettings(partial: Partial<Settings>) {
    setSettings((s) => ({ ...s, ...partial }));
  }

  function onPrimaryAction() {
    if (busy) {
      resetTest();
      return;
    }
    if (settings.startMode === "countdown") {
      startCountdown();
      return;
    }
    if (phase === "finished") resetTest();
    targetRef.current?.focus();
    showNotice("Ready. The timer starts on your first click.");
  }

  async function copyResult() {
    if (!result) return;
    const rank = RANKS[getRankIndex(result.cps)];
    const text = `I scored ${result.cps.toFixed(2)} CPS (${result.clicks} clicks in ${result.duration}s) and earned the ${rank.name} rank ${rank.emoji}. Can you beat me? ${window.location.href}`;
    try {
      await navigator.clipboard.writeText(text);
      showNotice("Result copied to clipboard.");
    } catch {
      showNotice("Could not copy. Please copy the result manually.");
    }
  }

  async function shareResult() {
    if (!result) return;
    const rank = RANKS[getRankIndex(result.cps)];
    const text = `I scored ${result.cps.toFixed(2)} CPS (${result.clicks} clicks in ${result.duration}s) and earned the ${rank.name} rank ${rank.emoji}. Can you beat me?`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "My CPS test result", text, url: window.location.href });
        return;
      } catch {
        return; // The person closed the share sheet.
      }
    }
    await copyResult();
  }

  function downloadResultImage() {
    if (!result) return;
    const rank = RANKS[getRankIndex(result.cps)];
    const canvas = drawResultCard(result, rank);
    canvas.toBlob((blob) => {
      if (!blob) {
        showNotice("Could not create the image.");
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cps-result-${result.cps.toFixed(2)}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      showNotice("Result image downloaded.");
    }, "image/png");
  }

  function clearAllData() {
    if (!confirmClear) {
      setConfirmClear(true);
      window.clearTimeout(clearTimerRef.current);
      clearTimerRef.current = window.setTimeout(() => setConfirmClear(false), 3500);
      return;
    }
    window.clearTimeout(clearTimerRef.current);
    setConfirmClear(false);
    setStore(emptyStore());
    try {
      localStorage.removeItem(STORE_KEY);
      localStorage.removeItem("toolsab-cps-test-best-v1");
    } catch {
      // Ignore storage errors.
    }
    showNotice("All saved scores were cleared.");
  }

  /* ------------------------------- derived UI ----------------------------- */

  const duration = settings.duration;
  const displayTime = phase === "running" ? timeLeft : phase === "finished" ? 0 : duration;
  const displayProgress = phase === "running" ? progress : phase === "finished" ? 0 : 100;
  const bestForDuration = store.bests[String(duration)] ?? 0;
  const overallBest = Math.max(0, ...Object.values(store.bests));
  const recent = store.history.slice(0, 8);
  const avgRecent = store.history.length
    ? store.history.reduce((sum, e) => sum + e.cps, 0) / store.history.length
    : 0;
  const bestKeys = Array.from(
    new Set([...DURATIONS.map(String), ...Object.keys(store.bests)])
  ).sort((a, b) => Number(a) - Number(b));

  const rankIndex = result ? getRankIndex(result.cps) : -1;
  const rank = rankIndex >= 0 ? RANKS[rankIndex] : null;
  const nextRank = rankIndex >= 0 && rankIndex < RANKS.length - 1 ? RANKS[rankIndex + 1] : null;

  const faqSchema = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQS.map((f) => ({
      "@type": "Question",
      name: f.q,
      acceptedAnswer: { "@type": "Answer", text: f.a },
    })),
  };

  function renderChart(r: Analysis) {
    const W = 600;
    const H = 170;
    const L = 36;
    const R = 8;
    const T = 12;
    const B = 24;
    const iw = W - L - R;
    const ih = H - T - B;
    const maxV = Math.max(1, ...r.buckets, r.cps);
    const top = Math.ceil(maxV * 1.1);
    const n = r.buckets.length;
    const slot = iw / n;
    const gap = n > 40 ? 1 : 3;
    const y = (v: number) => T + ih - (v / top) * ih;
    const ticks = [0, top / 2, top];

    return (
      <svg
        className="cps-chart-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Clicks per second over time. Average ${r.cps.toFixed(2)}, peak ${r.peak.toFixed(1)}.`}
      >
        <defs>
          <linearGradient id="cps-bar-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ff5a1f" />
            <stop offset="100%" stopColor="#e64a14" />
          </linearGradient>
        </defs>

        {ticks.map((tick, i) => (
          <g key={i}>
            <line x1={L} x2={W - R} y1={y(tick)} y2={y(tick)} className="cps-grid" />
            <text x={L - 6} y={y(tick) + 4} textAnchor="end" className="cps-axis">
              {Math.round(tick * 10) / 10}
            </text>
          </g>
        ))}

        {r.buckets.map((v, i) => (
          <rect
            key={i}
            x={L + i * slot + gap / 2}
            y={y(v)}
            width={Math.max(1, slot - gap)}
            height={Math.max(0, T + ih - y(v))}
            rx={2}
            fill="url(#cps-bar-grad)"
          >
            <title>{`${(i * r.bucketSize).toFixed(r.bucketSize < 1 ? 2 : 0)}s: ${v.toFixed(1)} CPS`}</title>
          </rect>
        ))}

        <line
          x1={L}
          x2={W - R}
          y1={y(r.cps)}
          y2={y(r.cps)}
          className="cps-avg-line"
        />

        <text x={L} y={H - 6} className="cps-axis">0s</text>
        <text x={L + iw / 2} y={H - 6} textAnchor="middle" className="cps-axis">
          {r.duration / 2}s
        </text>
        <text x={W - R} y={H - 6} textAnchor="end" className="cps-axis">
          {r.duration}s
        </text>
      </svg>
    );
  }

  function renderSpark() {
    const entries = store.history.slice(0, 20).reverse();
    if (entries.length < 2) return null;
    const W = 300;
    const H = 64;
    const max = Math.max(...entries.map((e) => e.cps), 1);
    const pts = entries.map((e, i) => {
      const x = (i / (entries.length - 1)) * W;
      const yv = H - 6 - (e.cps / max) * (H - 14);
      return [x, yv] as const;
    });
    const last = pts[pts.length - 1];
    return (
      <svg className="cps-spark" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Your recent CPS scores">
        <polyline
          points={pts.map(([x, yv]) => `${x.toFixed(1)},${yv.toFixed(1)}`).join(" ")}
          fill="none"
          stroke="#ff5a1f"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle cx={last[0]} cy={last[1]} r="4.5" fill="#e64a14" />
      </svg>
    );
  }

  function formatDate(ts: number) {
    return new Date(ts).toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  /* --------------------------------- render ------------------------------- */

  return (
    <div className="cps-tool">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(faqSchema).replace(/</g, "\\u003c"),
        }}
      />

      {/* ============================ Test panel ============================ */}
      <section className="cps-card cps-panel" aria-labelledby="cps-title">
        <div className="cps-heading">
          <div>
            <h2 id="cps-title">Clicks Per Second Test</h2>
            <p>
              Pick a duration, click the target as fast as you can, and get a full breakdown of
              your speed, rhythm and consistency.
            </p>
          </div>
        </div>

        {/* Duration */}
        <div className="cps-group">
          <span className="cps-label" id="cps-duration-label">Test duration</span>
          <div className="cps-chips" role="group" aria-labelledby="cps-duration-label">
            {DURATIONS.map((s) => (
              <button
                key={s}
                type="button"
                className={!customOpen && duration === s ? "cps-chip active" : "cps-chip"}
                onClick={() => pickPreset(s)}
                disabled={busy}
                aria-pressed={!customOpen && duration === s}
              >
                {s}s
              </button>
            ))}
            <button
              type="button"
              className={customOpen ? "cps-chip active" : "cps-chip"}
              onClick={() => {
                if (busy) return;
                setCustomOpen(true);
                if (!customValue) setCustomValue(String(duration));
              }}
              disabled={busy}
              aria-pressed={customOpen}
            >
              Custom
            </button>
          </div>

          {customOpen && (
            <div className="cps-custom">
              <label htmlFor="cps-custom-input">Seconds (1 to {MAX_CUSTOM})</label>
              <input
                id="cps-custom-input"
                inputMode="numeric"
                pattern="[0-9]*"
                value={customValue}
                onChange={(e) => onCustomChange(e.target.value)}
                disabled={busy}
                aria-invalid={customValue !== "" && !(Number(customValue) >= 1 && Number(customValue) <= MAX_CUSTOM)}
              />
              {customValue !== "" && !(Number(customValue) >= 1 && Number(customValue) <= MAX_CUSTOM) && (
                <span className="cps-error">Enter a number from 1 to {MAX_CUSTOM}.</span>
              )}
            </div>
          )}
        </div>

        {/* Options */}
        <div className="cps-options">
          <div className="cps-option">
            <span className="cps-option-name" id="cps-start-label">Start</span>
            <div className="cps-seg" role="group" aria-labelledby="cps-start-label">
              <button
                type="button"
                className={settings.startMode === "click" ? "active" : ""}
                onClick={() => updateSettings({ startMode: "click" })}
                disabled={busy}
                aria-pressed={settings.startMode === "click"}
              >
                First click
              </button>
              <button
                type="button"
                className={settings.startMode === "countdown" ? "active" : ""}
                onClick={() => updateSettings({ startMode: "countdown" })}
                disabled={busy}
                aria-pressed={settings.startMode === "countdown"}
              >
                3-2-1 countdown
              </button>
            </div>
          </div>

          <div className="cps-option">
            <span className="cps-option-name" id="cps-sound-label">Click sound</span>
            <button
              type="button"
              role="switch"
              aria-checked={settings.sound}
              aria-labelledby="cps-sound-label"
              className={settings.sound ? "cps-switch on" : "cps-switch"}
              onClick={() => updateSettings({ sound: !settings.sound })}
            >
              <span />
            </button>
          </div>

          <div className="cps-option">
            <span className="cps-option-name" id="cps-key-label">Keyboard (Space or Enter)</span>
            <button
              type="button"
              role="switch"
              aria-checked={settings.keyboard}
              aria-labelledby="cps-key-label"
              className={settings.keyboard ? "cps-switch on" : "cps-switch"}
              onClick={() => updateSettings({ keyboard: !settings.keyboard })}
            >
              <span />
            </button>
          </div>
        </div>

        {/* Live stats */}
        <div className="cps-stats">
          <div className="cps-stat">
            <span>Time left</span>
            <strong>{displayTime.toFixed(2)}s</strong>
          </div>
          <div className="cps-stat">
            <span>Total clicks</span>
            <strong>{clicks}</strong>
          </div>
          <div className="cps-stat">
            <span>Live CPS</span>
            <strong>{liveCps.toFixed(1)}</strong>
          </div>
          <div className="cps-stat">
            <span>Best for {duration}s</span>
            <strong>{bestForDuration.toFixed(2)}</strong>
          </div>
        </div>

        <div
          className="cps-progress"
          role="progressbar"
          aria-label="Time remaining"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(displayProgress)}
        >
          <div className="cps-progress-fill" style={{ width: `${displayProgress}%` }} />
        </div>

        {/* Click target */}
        <div
          ref={targetRef}
          role="button"
          tabIndex={0}
          aria-disabled={phase === "countdown"}
          aria-label={
            phase === "running"
              ? "Click target. Keep clicking."
              : "Click target. Click to start the test."
          }
          className={`cps-target ${phase}`}
          onPointerDown={onTargetPointerDown}
          onKeyDown={onTargetKeyDown}
          onContextMenu={(e) => e.preventDefault()}
        >
          {ripples.map((r) => (
            <span key={r.id} className="cps-ripple" style={{ left: r.x, top: r.y }} />
          ))}

          {phase === "idle" && (
            <>
              <span className="cps-target-icon">👆</span>
              <strong>
                {settings.startMode === "click" ? "Click here to start" : "Click here or press Start"}
              </strong>
              <span className="cps-target-sub">
                {settings.startMode === "click"
                  ? `Your ${duration}-second timer begins on your first click`
                  : `A 3-2-1 countdown runs, then you click for ${duration} seconds`}
              </span>
            </>
          )}

          {phase === "countdown" && (
            <>
              <span className="cps-target-count">{countdown}</span>
              <span className="cps-target-sub">Get ready</span>
            </>
          )}

          {phase === "running" && (
            <>
              <span className="cps-target-count">{clicks}</span>
              <strong>Keep clicking</strong>
              <span className="cps-target-sub">Press Esc to cancel</span>
            </>
          )}

          {phase === "finished" && (
            <>
              <span className="cps-target-icon">🏁</span>
              <strong>Time is up</strong>
              <span className="cps-target-sub">Click again to start a new test</span>
            </>
          )}
        </div>

        <div className="cps-actions">
          <button
            type="button"
            className={busy ? "cps-secondary-btn" : "cps-primary-btn"}
            onClick={onPrimaryAction}
          >
            {busy ? "Cancel test" : phase === "finished" ? "Try again" : "Start test"}
          </button>
        </div>

        <div className="cps-sr" aria-live="polite">
          {phase === "finished" && result
            ? `Test finished. You made ${result.clicks} clicks in ${result.duration} seconds, which is ${result.cps.toFixed(2)} clicks per second.`
            : ""}
        </div>

        {/* ============================= Result ============================= */}
        {result && phase === "finished" && rank && (
          <div className="cps-result">
            {result.isRecord && (
              <div className="cps-record">
                🏆 New personal best for {result.duration} seconds
                {result.previousBest > 0
                  ? `, up ${(result.cps - result.previousBest).toFixed(2)} CPS from ${result.previousBest.toFixed(2)}`
                  : ""}
              </div>
            )}

            <div className="cps-result-top">
              <div className="cps-score">
                <span className="cps-score-label">Your result</span>
                <strong>{result.cps.toFixed(2)}</strong>
                <span className="cps-score-unit">clicks per second</span>
                <p>
                  <b>{result.clicks}</b> clicks in <b>{result.duration}</b>{" "}
                  {result.duration === 1 ? "second" : "seconds"}
                </p>
              </div>

              <div className="cps-rank">
                <span className="cps-rank-emoji" aria-hidden="true">{rank.emoji}</span>
                <strong>{rank.name}</strong>
                <p>{rank.tip}</p>
                {nextRank ? (
                  <small>
                    {(nextRank.min - result.cps).toFixed(2)} CPS to reach {nextRank.name}
                  </small>
                ) : (
                  <small>You reached the top rank.</small>
                )}
                {!result.isRecord && result.previousBest > 0 && (
                  <small>
                    Your best for {result.duration}s is {result.previousBest.toFixed(2)} CPS
                  </small>
                )}
              </div>
            </div>

            <div className="cps-metrics">
              <div>
                <span>Peak CPS</span>
                <strong>{result.peak.toFixed(1)}</strong>
              </div>
              <div>
                <span>Consistency</span>
                <strong>{result.clicks >= 4 ? `${result.consistency}%` : "n/a"}</strong>
              </div>
              <div>
                <span>Average gap</span>
                <strong>{result.avgInterval ? `${result.avgInterval.toFixed(0)} ms` : "n/a"}</strong>
              </div>
              <div>
                <span>Fastest gap</span>
                <strong>{result.fastest ? `${result.fastest.toFixed(0)} ms` : "n/a"}</strong>
              </div>
              <div>
                <span>First half</span>
                <strong>{result.firstHalf.toFixed(2)} CPS</strong>
              </div>
              <div>
                <span>Second half</span>
                <strong>{result.secondHalf.toFixed(2)} CPS</strong>
              </div>
            </div>

            <div className="cps-chart">
              <div className="cps-chart-head">
                <strong>Speed over time</strong>
                <span>
                  <i className="cps-key bar" /> CPS per {result.bucketSize < 1 ? `${result.bucketSize}s` : "second"}
                  <i className="cps-key line" /> Average
                </span>
              </div>
              {renderChart(result)}
            </div>

            <div className="cps-result-actions">
              <button type="button" className="cps-ghost-btn" onClick={shareResult}>
                Share
              </button>
              <button type="button" className="cps-ghost-btn" onClick={copyResult}>
                Copy result
              </button>
              <button type="button" className="cps-ghost-btn" onClick={downloadResultImage}>
                Download image
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ============================ Your stats ============================ */}
      <section className="cps-card" aria-labelledby="cps-stats-title">
        <div className="cps-section-head">
          <h3 id="cps-stats-title">Your stats</h3>
          <button
            type="button"
            className={confirmClear ? "cps-danger-btn confirm" : "cps-danger-btn"}
            onClick={clearAllData}
            disabled={!store.totalTests && !Object.keys(store.bests).length}
          >
            {confirmClear ? "Click again to confirm" : "Clear all data"}
          </button>
        </div>

        <div className="cps-summary">
          <div>
            <span>Tests taken</span>
            <strong>{store.totalTests}</strong>
          </div>
          <div>
            <span>Total clicks</span>
            <strong>{store.totalClicks.toLocaleString()}</strong>
          </div>
          <div>
            <span>Highest CPS</span>
            <strong>{overallBest.toFixed(2)}</strong>
          </div>
          <div>
            <span>Average CPS</span>
            <strong>{avgRecent.toFixed(2)}</strong>
          </div>
        </div>

        <h4 className="cps-subhead">Personal best by duration</h4>
        <div className="cps-bests">
          {bestKeys.map((k) => (
            <div key={k} className={store.bests[k] ? "cps-best has" : "cps-best"}>
              <span>{k}s</span>
              <strong>{store.bests[k] ? store.bests[k].toFixed(2) : "none"}</strong>
            </div>
          ))}
        </div>

        <h4 className="cps-subhead">Recent tests</h4>
        {recent.length === 0 ? (
          <p className="cps-empty">
            No tests yet. Finish your first test and your history will appear here.
          </p>
        ) : (
          <>
            {renderSpark()}
            <ul className="cps-history">
              {recent.map((e) => (
                <li key={e.id}>
                  <span className="cps-history-cps">{e.cps.toFixed(2)} CPS</span>
                  <span className="cps-history-meta">
                    {e.clicks} clicks in {e.duration}s
                  </span>
                  <span className="cps-history-date">{formatDate(e.ts)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {/* ============================== Ranks =============================== */}
      <section className="cps-card" aria-labelledby="cps-rank-title">
        <h3 id="cps-rank-title">CPS ranks</h3>
        <p className="cps-lead">
          Ranks are based on your average CPS. They are meant to be fun, and longer tests are
          harder to score high on.
        </p>
        <ul className="cps-ladder">
          {RANKS.map((r, i) => {
            const next = RANKS[i + 1];
            return (
              <li key={r.name} className={i === rankIndex ? "current" : ""}>
                <span className="cps-ladder-emoji" aria-hidden="true">{r.emoji}</span>
                <strong>{r.name}</strong>
                <span className="cps-ladder-range">
                  {next ? `${r.min} to ${next.min} CPS` : `${r.min}+ CPS`}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {/* ============================ How to use ============================ */}
      <section className="cps-card" aria-labelledby="cps-how-title">
        <h3 id="cps-how-title">How to use the CPS test</h3>
        <ol className="cps-steps">
          <li>Choose a duration, or enter your own custom time.</li>
          <li>Click the target to begin. The timer starts on your first click.</li>
          <li>Click as fast as you can until the timer ends.</li>
          <li>Review your score, rank, peak speed and consistency.</li>
          <li>Share your result, then try again to beat your personal best.</li>
        </ol>
      </section>

      <section className="cps-card cps-formula" aria-labelledby="cps-calc-title">
        <h3 id="cps-calc-title">How is CPS calculated?</h3>
        <p>
          CPS means clicks per second. It measures how many times you click in one second.
        </p>
        <div className="cps-formula-box">CPS = Total clicks ÷ Test duration (seconds)</div>
        <p>
          For example, 40 clicks in 5 seconds gives you a score of 8 CPS. The timer starts at
          your first click, and clicks made after time runs out are not counted.
        </p>
      </section>

      {/* ============================ Techniques ============================ */}
      <section className="cps-card" aria-labelledby="cps-tech-title">
        <h3 id="cps-tech-title">Click techniques</h3>
        <p className="cps-lead">
          Different techniques trade comfort for speed. Try each one and see which gives you the
          best score.
        </p>
        <div className="cps-tech">
          <article>
            <h4>Normal clicking</h4>
            <p>
              One finger clicks with a relaxed wrist. It is the most comfortable way to click and
              the best way to measure your natural speed.
            </p>
          </article>
          <article>
            <h4>Jitter clicking</h4>
            <p>
              You tense the muscles in your arm and hand so your finger vibrates on the button.
              It can raise your score a lot, but it tires your hand quickly.
            </p>
          </article>
          <article>
            <h4>Butterfly clicking</h4>
            <p>
              Two fingers alternate on the same mouse button. Some mice debounce very close
              clicks, so results depend on your hardware.
            </p>
          </article>
          <article>
            <h4>Drag clicking</h4>
            <p>
              You drag a finger across the button surface so friction creates a burst of clicks.
              It works best on certain mice, and some games and communities restrict it.
            </p>
          </article>
        </div>
      </section>

      <section className="cps-card" aria-labelledby="cps-tips-title">
        <h3 id="cps-tips-title">Tips to click faster</h3>
        <ul className="cps-tips">
          <li>Warm up with a few relaxed test runs before chasing a personal best.</li>
          <li>Rest your forearm on the desk and keep your wrist loose, not locked.</li>
          <li>Aim for a steady rhythm. Consistent gaps beat sloppy bursts over longer tests.</li>
          <li>Use the same mouse and surface when you compare scores.</li>
          <li>Take breaks and stop if you feel pain or numbness. Speed is never worth an injury.</li>
        </ul>
      </section>

      {/* =============================== FAQ ================================ */}
      <section className="cps-card" aria-labelledby="cps-faq-title">
        <h3 id="cps-faq-title">Frequently asked questions</h3>
        <div className="cps-faq">
          {FAQS.map((f) => (
            <details key={f.q}>
              <summary>{f.q}</summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      {notice && (
        <div className="cps-toast" role="status">
          {notice}
        </div>
      )}

      <style jsx>{`
        .cps-tool {
          --brand: #ff5a1f;
          --brand-dark: #e64a14;
          --brand-grad: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
          --brand-tint: rgba(255, 90, 31, 0.09);
          --brand-line: rgba(255, 90, 31, 0.35);
          --t-card: var(--card, #ffffff);
          --t-surface: var(--surface, #f8fafc);
          --t-border: var(--border, #e5e7eb);
          --t-fg: var(--foreground, #202124);
          --t-muted: var(--muted, #6b7280);

          position: relative;
          display: grid;
          gap: 24px;
          color: var(--t-fg);
        }

        @media (prefers-color-scheme: dark) {
          .cps-tool {
            --t-card: var(--card, #17191e);
            --t-surface: var(--surface, #1e2127);
            --t-border: var(--border, #2d3139);
            --t-fg: var(--foreground, #f3f4f6);
            --t-muted: var(--muted, #9ca3af);
          }
        }

        .cps-card {
          padding: 26px;
          border: 1px solid var(--t-border);
          border-radius: 20px;
          background: var(--t-card);
        }

        .cps-card h3 {
          margin: 0 0 14px;
          font-size: 20px;
          font-weight: 800;
          letter-spacing: -0.01em;
        }

        .cps-lead {
          margin: -4px 0 18px;
          color: var(--t-muted);
          line-height: 1.7;
        }

        .cps-panel {
          position: relative;
          overflow: hidden;
        }

        .cps-panel::before {
          content: "";
          position: absolute;
          inset: 0 0 auto 0;
          height: 5px;
          background: var(--brand-grad);
        }

        .cps-heading {
          margin-bottom: 22px;
        }

        .cps-heading h2 {
          margin: 4px 0 8px;
          font-size: clamp(25px, 4.4vw, 34px);
          font-weight: 850;
          letter-spacing: -0.02em;
        }

        .cps-heading p {
          max-width: 62ch;
          margin: 0;
          color: var(--t-muted);
          line-height: 1.7;
        }

        /* ---------- Controls ---------- */
        .cps-group {
          margin-bottom: 18px;
        }

        .cps-label {
          display: block;
          margin-bottom: 10px;
          font-size: 14px;
          font-weight: 700;
        }

        .cps-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .cps-chip {
          min-width: 52px;
          padding: 9px 15px;
          border: 1px solid var(--t-border);
          border-radius: 10px;
          background: var(--t-card);
          color: inherit;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          transition: border-color 0.15s, background 0.15s, color 0.15s;
        }

        .cps-chip:hover:not(:disabled):not(.active) {
          border-color: var(--brand);
          color: var(--brand-dark);
        }

        .cps-chip.active {
          color: #ffffff;
          border-color: var(--brand-dark);
          background: var(--brand-grad);
        }

        .cps-chip:disabled {
          cursor: not-allowed;
          opacity: 0.55;
        }

        .cps-custom {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 10px;
          margin-top: 12px;
          font-size: 13px;
        }

        .cps-custom label {
          color: var(--t-muted);
        }

        .cps-custom input {
          width: 90px;
          padding: 9px 12px;
          border: 1px solid var(--t-border);
          border-radius: 9px;
          background: var(--t-surface);
          color: inherit;
          font-size: 15px;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
        }

        .cps-custom input:focus-visible {
          outline: 3px solid var(--brand-line);
          border-color: var(--brand);
        }

        .cps-error {
          color: #dc2626;
          font-weight: 600;
        }

        .cps-options {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
          gap: 10px;
          margin-bottom: 20px;
        }

        .cps-option {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 10px 14px;
          border: 1px solid var(--t-border);
          border-radius: 12px;
          background: var(--t-surface);
        }

        .cps-option-name {
          font-size: 13px;
          font-weight: 650;
        }

        .cps-seg {
          display: inline-flex;
          padding: 3px;
          border-radius: 9px;
          background: var(--t-card);
          border: 1px solid var(--t-border);
        }

        .cps-seg button {
          padding: 6px 10px;
          border: 0;
          border-radius: 7px;
          background: transparent;
          color: var(--t-muted);
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
        }

        .cps-seg button.active {
          color: #ffffff;
          background: var(--brand-grad);
        }

        .cps-seg button:disabled {
          cursor: not-allowed;
          opacity: 0.6;
        }

        .cps-switch {
          position: relative;
          width: 42px;
          height: 24px;
          flex: none;
          padding: 0;
          border: 0;
          border-radius: 999px;
          background: var(--t-border);
          cursor: pointer;
          transition: background 0.18s;
        }

        .cps-switch span {
          position: absolute;
          top: 3px;
          left: 3px;
          width: 18px;
          height: 18px;
          border-radius: 50%;
          background: #ffffff;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
          transition: transform 0.18s;
        }

        .cps-switch.on {
          background: var(--brand-grad);
        }

        .cps-switch.on span {
          transform: translateX(18px);
        }

        /* ---------- Stats ---------- */
        .cps-stats {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
          margin-bottom: 16px;
        }

        .cps-stat {
          display: grid;
          gap: 6px;
          padding: 15px 10px;
          border: 1px solid var(--t-border);
          border-radius: 14px;
          text-align: center;
          background: var(--t-surface);
        }

        .cps-stat span {
          color: var(--t-muted);
          font-size: 12px;
          font-weight: 600;
        }

        .cps-stat strong {
          font-size: clamp(19px, 3.6vw, 26px);
          font-weight: 850;
          font-variant-numeric: tabular-nums;
        }

        .cps-progress {
          height: 8px;
          overflow: hidden;
          margin-bottom: 22px;
          border-radius: 20px;
          background: var(--t-border);
        }

        .cps-progress-fill {
          height: 100%;
          border-radius: inherit;
          background: var(--brand-grad);
        }

        /* ---------- Click target ---------- */
        .cps-target {
          position: relative;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 10px;
          width: 100%;
          min-height: 280px;
          padding: 28px;
          border: 2px dashed var(--brand-line);
          border-radius: 22px;
          background: var(--brand-tint);
          color: var(--brand-dark);
          text-align: center;
          cursor: pointer;
          user-select: none;
          -webkit-user-select: none;
          -webkit-touch-callout: none;
          -webkit-tap-highlight-color: transparent;
          touch-action: manipulation;
          transition: background 0.15s, border-color 0.15s;
        }

        .cps-target:hover.idle,
        .cps-target:hover.finished {
          border-color: var(--brand);
          background: rgba(255, 90, 31, 0.14);
        }

        .cps-target.countdown {
          cursor: progress;
        }

        .cps-target.running {
          border-style: solid;
          border-color: var(--brand-dark);
          background: var(--brand-grad);
          color: #ffffff;
          box-shadow: 0 14px 40px rgba(230, 74, 20, 0.32);
        }

        .cps-target:focus-visible {
          outline: 3px solid var(--brand);
          outline-offset: 4px;
        }

        .cps-target strong {
          font-size: clamp(17px, 3.4vw, 22px);
          font-weight: 800;
        }

        .cps-target-icon {
          font-size: 44px;
          line-height: 1;
        }

        .cps-target-sub {
          max-width: 36ch;
          font-size: 13px;
          opacity: 0.85;
        }

        .cps-target-count {
          font-size: clamp(64px, 16vw, 112px);
          font-weight: 900;
          line-height: 1;
          font-variant-numeric: tabular-nums;
          letter-spacing: -0.03em;
        }

        .cps-ripple {
          position: absolute;
          width: 26px;
          height: 26px;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.6);
          transform: translate(-50%, -50%) scale(0);
          pointer-events: none;
          animation: cps-ripple 0.6s ease-out forwards;
        }

        @keyframes cps-ripple {
          to {
            transform: translate(-50%, -50%) scale(7);
            opacity: 0;
          }
        }

        .cps-actions {
          display: flex;
          justify-content: center;
          margin-top: 20px;
        }

        .cps-primary-btn,
        .cps-secondary-btn {
          min-width: 190px;
          padding: 14px 28px;
          border-radius: 12px;
          font-size: 15px;
          font-weight: 800;
          cursor: pointer;
          transition: transform 0.12s, box-shadow 0.12s;
        }

        .cps-primary-btn {
          border: 0;
          background: var(--brand-grad);
          color: #ffffff;
          box-shadow: 0 8px 22px rgba(230, 74, 20, 0.28);
        }

        .cps-primary-btn:hover {
          transform: translateY(-1px);
          box-shadow: 0 12px 26px rgba(230, 74, 20, 0.34);
        }

        .cps-secondary-btn {
          border: 1px solid var(--t-border);
          background: var(--t-card);
          color: inherit;
        }

        .cps-primary-btn:focus-visible,
        .cps-secondary-btn:focus-visible,
        .cps-chip:focus-visible,
        .cps-seg button:focus-visible,
        .cps-switch:focus-visible,
        .cps-ghost-btn:focus-visible,
        .cps-danger-btn:focus-visible,
        .cps-faq summary:focus-visible {
          outline: 3px solid var(--brand-line);
          outline-offset: 3px;
        }

        /* ---------- Result ---------- */
        .cps-result {
          display: grid;
          gap: 20px;
          margin-top: 26px;
          padding: 24px;
          border: 1px solid var(--brand-line);
          border-radius: 20px;
          background: var(--brand-tint);
        }

        .cps-record {
          padding: 11px 16px;
          border-radius: 12px;
          background: var(--brand-grad);
          color: #ffffff;
          font-size: 14px;
          font-weight: 750;
          text-align: center;
        }

        .cps-result-top {
          display: grid;
          grid-template-columns: 1.1fr 1fr;
          gap: 18px;
          align-items: stretch;
        }

        .cps-score,
        .cps-rank {
          display: grid;
          align-content: center;
          justify-items: center;
          gap: 4px;
          padding: 20px;
          border: 1px solid var(--t-border);
          border-radius: 16px;
          background: var(--t-card);
          text-align: center;
        }

        .cps-score-label {
          color: var(--t-muted);
          font-size: 13px;
          font-weight: 700;
        }

        .cps-score strong {
          color: var(--brand-dark);
          font-size: clamp(48px, 10vw, 72px);
          font-weight: 900;
          line-height: 1;
          letter-spacing: -0.03em;
          font-variant-numeric: tabular-nums;
        }

        .cps-score-unit {
          color: var(--t-muted);
          font-size: 13px;
        }

        .cps-score p,
        .cps-rank p {
          margin: 6px 0 0;
          font-size: 14px;
          line-height: 1.6;
          color: var(--t-muted);
        }

        .cps-rank-emoji {
          font-size: 42px;
          line-height: 1;
        }

        .cps-rank strong {
          font-size: 20px;
          font-weight: 850;
        }

        .cps-rank small {
          color: var(--brand-dark);
          font-size: 12.5px;
          font-weight: 700;
        }

        .cps-metrics {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 10px;
        }

        .cps-metrics div {
          display: grid;
          gap: 4px;
          padding: 13px 10px;
          border: 1px solid var(--t-border);
          border-radius: 12px;
          background: var(--t-card);
          text-align: center;
        }

        .cps-metrics span {
          color: var(--t-muted);
          font-size: 12px;
          font-weight: 600;
        }

        .cps-metrics strong {
          font-size: 17px;
          font-weight: 800;
          font-variant-numeric: tabular-nums;
        }

        .cps-chart {
          padding: 16px;
          border: 1px solid var(--t-border);
          border-radius: 16px;
          background: var(--t-card);
        }

        .cps-chart-head {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          margin-bottom: 8px;
          font-size: 14px;
        }

        .cps-chart-head span {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          color: var(--t-muted);
          font-size: 12px;
        }

        .cps-key {
          display: inline-block;
          margin-left: 8px;
        }

        .cps-key.bar {
          width: 10px;
          height: 10px;
          border-radius: 3px;
          background: var(--brand-grad);
        }

        .cps-key.line {
          width: 16px;
          border-top: 2px dashed var(--t-fg);
        }

        .cps-chart-svg {
          display: block;
          width: 100%;
          height: auto;
        }

        .cps-chart-svg :global(.cps-grid) {
          stroke: var(--t-border);
          stroke-width: 1;
        }

        .cps-chart-svg :global(.cps-axis) {
          fill: var(--t-muted);
          font-size: 11px;
        }

        .cps-chart-svg :global(.cps-avg-line) {
          stroke: var(--t-fg);
          stroke-width: 1.5;
          stroke-dasharray: 5 4;
          opacity: 0.7;
        }

        .cps-result-actions {
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 10px;
        }

        .cps-ghost-btn {
          padding: 11px 20px;
          border: 1px solid var(--brand-line);
          border-radius: 10px;
          background: var(--t-card);
          color: var(--brand-dark);
          font-size: 14px;
          font-weight: 750;
          cursor: pointer;
          transition: background 0.15s, color 0.15s;
        }

        .cps-ghost-btn:hover {
          color: #ffffff;
          border-color: var(--brand-dark);
          background: var(--brand-grad);
        }

        /* ---------- Stats section ---------- */
        .cps-section-head {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 14px;
        }

        .cps-section-head h3 {
          margin: 0;
        }

        .cps-danger-btn {
          padding: 8px 14px;
          border: 1px solid var(--t-border);
          border-radius: 9px;
          background: transparent;
          color: var(--t-muted);
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
        }

        .cps-danger-btn:hover:not(:disabled) {
          color: #dc2626;
          border-color: #dc2626;
        }

        .cps-danger-btn.confirm {
          color: #ffffff;
          border-color: #dc2626;
          background: #dc2626;
        }

        .cps-danger-btn:disabled {
          cursor: not-allowed;
          opacity: 0.5;
        }

        .cps-summary {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
        }

        .cps-summary div {
          display: grid;
          gap: 4px;
          padding: 14px 10px;
          border-radius: 12px;
          background: var(--t-surface);
          text-align: center;
        }

        .cps-summary span {
          color: var(--t-muted);
          font-size: 12px;
          font-weight: 600;
        }

        .cps-summary strong {
          font-size: 21px;
          font-weight: 850;
          font-variant-numeric: tabular-nums;
        }

        .cps-subhead {
          margin: 22px 0 10px;
          font-size: 15px;
          font-weight: 800;
        }

        .cps-bests {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(86px, 1fr));
          gap: 8px;
        }

        .cps-best {
          display: grid;
          gap: 2px;
          padding: 10px 8px;
          border: 1px solid var(--t-border);
          border-radius: 10px;
          text-align: center;
        }

        .cps-best span {
          color: var(--t-muted);
          font-size: 12px;
          font-weight: 600;
        }

        .cps-best strong {
          color: var(--t-muted);
          font-size: 14px;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
        }

        .cps-best.has {
          border-color: var(--brand-line);
          background: var(--brand-tint);
        }

        .cps-best.has strong {
          color: var(--brand-dark);
          font-weight: 850;
        }

        .cps-empty {
          margin: 0;
          color: var(--t-muted);
          line-height: 1.7;
        }

        .cps-spark {
          display: block;
          width: 100%;
          max-width: 420px;
          height: 64px;
          margin-bottom: 8px;
        }

        .cps-history {
          display: grid;
          gap: 6px;
          margin: 0;
          padding: 0;
          list-style: none;
        }

        .cps-history li {
          display: grid;
          grid-template-columns: 110px 1fr auto;
          align-items: center;
          gap: 12px;
          padding: 10px 14px;
          border-radius: 10px;
          background: var(--t-surface);
          font-size: 13px;
        }

        .cps-history-cps {
          color: var(--brand-dark);
          font-weight: 800;
          font-variant-numeric: tabular-nums;
        }

        .cps-history-meta,
        .cps-history-date {
          color: var(--t-muted);
        }

        /* ---------- Ranks ---------- */
        .cps-ladder {
          display: grid;
          gap: 8px;
          margin: 0;
          padding: 0;
          list-style: none;
        }

        .cps-ladder li {
          display: grid;
          grid-template-columns: 34px 1fr auto;
          align-items: center;
          gap: 10px;
          padding: 11px 14px;
          border: 1px solid var(--t-border);
          border-radius: 12px;
        }

        .cps-ladder li.current {
          border-color: var(--brand);
          background: var(--brand-tint);
          box-shadow: 0 0 0 2px var(--brand-line);
        }

        .cps-ladder-emoji {
          font-size: 22px;
        }

        .cps-ladder strong {
          font-size: 15px;
          font-weight: 750;
        }

        .cps-ladder-range {
          color: var(--t-muted);
          font-size: 13px;
          font-variant-numeric: tabular-nums;
        }

        /* ---------- Content ---------- */
        .cps-steps,
        .cps-tips {
          display: grid;
          gap: 10px;
          margin: 0;
          padding-left: 22px;
          color: var(--t-muted);
          line-height: 1.65;
        }

        .cps-steps li::marker {
          color: var(--brand);
          font-weight: 800;
        }

        .cps-tips li::marker {
          color: var(--brand);
        }

        .cps-formula {
          display: grid;
          gap: 13px;
        }

        .cps-formula h3 {
          margin: 0;
        }

        .cps-formula p {
          margin: 0;
          max-width: 70ch;
          color: var(--t-muted);
          line-height: 1.7;
        }

        .cps-formula-box {
          padding: 16px;
          border: 1px solid var(--brand-line);
          border-radius: 12px;
          background: var(--brand-tint);
          color: var(--brand-dark);
          font-size: 16px;
          font-weight: 800;
          text-align: center;
        }

        .cps-tech {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
        }

        .cps-tech article {
          padding: 16px;
          border: 1px solid var(--t-border);
          border-radius: 14px;
          background: var(--t-surface);
        }

        .cps-tech h4 {
          margin: 0 0 6px;
          font-size: 15px;
          font-weight: 800;
        }

        .cps-tech p {
          margin: 0;
          color: var(--t-muted);
          font-size: 14px;
          line-height: 1.65;
        }

        .cps-faq {
          display: grid;
          gap: 8px;
        }

        .cps-faq details {
          border: 1px solid var(--t-border);
          border-radius: 12px;
          background: var(--t-surface);
        }

        .cps-faq summary {
          padding: 14px 16px;
          font-size: 15px;
          font-weight: 700;
          cursor: pointer;
          list-style-position: inside;
        }

        .cps-faq details[open] summary {
          color: var(--brand-dark);
        }

        .cps-faq p {
          margin: 0;
          padding: 0 16px 16px;
          max-width: 70ch;
          color: var(--t-muted);
          font-size: 14px;
          line-height: 1.7;
        }

        .cps-toast {
          position: fixed;
          left: 50%;
          bottom: 24px;
          z-index: 50;
          max-width: min(92vw, 440px);
          padding: 12px 20px;
          border-radius: 999px;
          background: #1f2024;
          color: #ffffff;
          font-size: 14px;
          font-weight: 600;
          text-align: center;
          transform: translateX(-50%);
          box-shadow: 0 10px 30px rgba(0, 0, 0, 0.3);
        }

        .cps-sr {
          position: absolute;
          width: 1px;
          height: 1px;
          overflow: hidden;
          clip: rect(0 0 0 0);
          white-space: nowrap;
        }

        /* ---------- Responsive ---------- */
        @media (max-width: 720px) {
          .cps-stats,
          .cps-summary {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .cps-result-top,
          .cps-tech {
            grid-template-columns: 1fr;
          }

          .cps-history li {
            grid-template-columns: 1fr auto;
          }

          .cps-history-date {
            grid-column: 1 / -1;
          }
        }

        @media (max-width: 520px) {
          .cps-card {
            padding: 18px;
          }

          .cps-result {
            padding: 16px;
          }

          .cps-metrics {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .cps-chips {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
          }

          .cps-chip {
            min-width: 0;
            padding: 10px 4px;
          }

          .cps-target {
            min-height: 240px;
          }

          .cps-primary-btn,
          .cps-secondary-btn {
            width: 100%;
          }

          .cps-ladder li {
            grid-template-columns: 30px 1fr;
          }

          .cps-ladder-range {
            grid-column: 2;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .cps-ripple {
            display: none;
          }

          .cps-primary-btn,
          .cps-chip,
          .cps-switch,
          .cps-switch span,
          .cps-target {
            transition: none;
          }
        }
      `}</style>
    </div>
  );
}