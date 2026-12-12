"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/* ------------------------------- constants ------------------------------- */

const GRID_COLS = 24;
const GRID_ROWS = 16;
const MAX_TRAILS = 420;
const TRAIL_LIFE = 620;
const SYNC_INTERVAL = 110;
const COVERAGE_FILL = "rgba(255, 90, 31, 0.22)";

const PALETTE = [
  "#ff5a1f",
  "#e64a14",
  "#f59e0b",
  "#22c55e",
  "#0ea5e9",
  "#6366f1",
  "#ec4899",
  "#111827",
];

const BRUSHES = [3, 6, 10, 18, 28];

/* --------------------------------- types --------------------------------- */

type PointerKind = "touch" | "pen" | "mouse" | "unknown";
type Mode = "test" | "draw";

type Contact = {
  pointerId: number;
  kind: PointerKind;
  x: number; // 0..1
  y: number; // 0..1
  pressure: number;
  tiltX: number;
  tiltY: number;
  width: number;
  height: number;
};

type Trail = { x: number; y: number; born: number };

type StrokePoint = { x: number; y: number };

type Stroke = {
  color: string;
  size: number;
  erase: boolean;
  points: StrokePoint[];
};

type Stats = {
  taps: number;
  movements: number;
  maxSimultaneous: number;
  rate: number;
  peakRate: number;
  coverage: number;
  pressure: number;
};

const EMPTY_STATS: Stats = {
  taps: 0,
  movements: 0,
  maxSimultaneous: 0,
  rate: 0,
  peakRate: 0,
  coverage: 0,
  pressure: 0,
};

/* -------------------------------- helpers -------------------------------- */

const clamp01 = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);

const pointerLabel = (kind: string) =>
  kind === "touch"
    ? "Touchscreen"
    : kind === "pen"
      ? "Stylus / Pen"
      : kind === "mouse"
        ? "Mouse"
        : "Unknown";

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function paintStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  w: number,
  h: number
) {
  const points = stroke.points;
  if (!points.length) return;

  ctx.save();
  ctx.globalCompositeOperation = stroke.erase
    ? "destination-out"
    : "source-over";
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.lineWidth = stroke.size;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0].x * w, points[0].y * h, stroke.size / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(points[0].x * w, points[0].y * h);
    for (let i = 1; i < points.length; i += 1) {
      ctx.lineTo(points[i].x * w, points[i].y * h);
    }
    ctx.stroke();
  }

  ctx.restore();
}

function paintSegment(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  from: StrokePoint,
  to: StrokePoint,
  w: number,
  h: number
) {
  ctx.save();
  ctx.globalCompositeOperation = stroke.erase
    ? "destination-out"
    : "source-over";
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = stroke.size;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(from.x * w, from.y * h);
  ctx.lineTo(to.x * w, to.y * h);
  ctx.stroke();
  ctx.restore();
}

/* ------------------------------- component ------------------------------- */

export default function TouchScreenTest() {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);

  const fxRef = useRef<HTMLCanvasElement | null>(null);
  const drawRef = useRef<HTMLCanvasElement | null>(null);
  const coverRef = useRef<HTMLCanvasElement | null>(null);

  const fxCtx = useRef<CanvasRenderingContext2D | null>(null);
  const drawCtx = useRef<CanvasRenderingContext2D | null>(null);
  const coverCtx = useRef<CanvasRenderingContext2D | null>(null);

  const sizeRef = useRef({ w: 0, h: 0, dpr: 1 });

  const contactsRef = useRef<Map<number, Contact>>(new Map());
  const activeStrokesRef = useRef<Map<number, Stroke>>(new Map());
  const strokesRef = useRef<Stroke[]>([]);
  const trailsRef = useRef<Trail[]>([]);
  const coverageRef = useRef<Set<number>>(new Set());
  const eventTimesRef = useRef<number[]>([]);

  const tapsRef = useRef(0);
  const movesRef = useRef(0);
  const maxSimRef = useRef(0);
  const peakRateRef = useRef(0);
  const pressureSumRef = useRef(0);
  const pressureCountRef = useRef(0);
  const lastContactRef = useRef<Contact | null>(null);
  const coverageOnRef = useRef(true);
  const dirtyRef = useRef(false);
  const hadContentRef = useRef(false);
  const lastSyncRef = useRef(0);
  const lastRateRef = useRef(0);
  const rafRef = useRef<number | null>(null);

  const [mode, setMode] = useState<Mode>("test");
  const [coverage, setCoverage] = useState(true);
  const [brush, setBrush] = useState({
    color: PALETTE[0],
    size: BRUSHES[1],
    erase: false,
  });

  const [supported, setSupported] = useState(true);
  const [maxTouchPoints, setMaxTouchPoints] = useState(0);
  const [coarse, setCoarse] = useState(false);

  const [stats, setStats] = useState<Stats>(EMPTY_STATS);
  const [activeList, setActiveList] = useState<Contact[]>([]);
  const [live, setLive] = useState<Contact | null>(null);
  const [lastInput, setLastInput] = useState("Waiting for input…");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [toast, setToast] = useState("");

  /* ------------------------------ environment ----------------------------- */

  useEffect(() => {
    setSupported(typeof window !== "undefined" && "PointerEvent" in window);
    setMaxTouchPoints(
      typeof navigator !== "undefined" ? navigator.maxTouchPoints || 0 : 0
    );
    setCoarse(
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(pointer: coarse)").matches
        : false
    );
  }, []);

  /* ----------------------------- canvas layers ---------------------------- */

  const redrawDraw = useCallback(() => {
    const ctx = drawCtx.current;
    if (!ctx) return;
    const { w, h } = sizeRef.current;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    for (const stroke of strokesRef.current) paintStroke(ctx, stroke, w, h);
  }, []);

  const redrawCoverage = useCallback(() => {
    const ctx = coverCtx.current;
    if (!ctx) return;
    const { w, h } = sizeRef.current;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);
    if (!coverageOnRef.current) return;

    const cellW = w / GRID_COLS;
    const cellH = h / GRID_ROWS;
    ctx.fillStyle = COVERAGE_FILL;
    ctx.beginPath();
    coverageRef.current.forEach((key) => {
      const col = key % GRID_COLS;
      const row = (key - col) / GRID_COLS;
      ctx.rect(col * cellW, row * cellH, cellW, cellH);
    });
    ctx.fill();
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    fxCtx.current = fxRef.current?.getContext("2d") ?? null;
    drawCtx.current = drawRef.current?.getContext("2d") ?? null;
    coverCtx.current = coverRef.current?.getContext("2d") ?? null;

    const setup = () => {
      const rect = stage.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      sizeRef.current = { w, h, dpr };

      const apply = (
        canvas: HTMLCanvasElement | null,
        context: CanvasRenderingContext2D | null
      ) => {
        if (!canvas || !context) return;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
      };

      apply(fxRef.current, fxCtx.current);
      apply(drawRef.current, drawCtx.current);
      apply(coverRef.current, coverCtx.current);

      redrawDraw();
      redrawCoverage();
    };

    setup();

    const observer = new ResizeObserver(setup);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [redrawCoverage, redrawDraw]);

  /* --------------------------- coverage toggling -------------------------- */

  useEffect(() => {
    coverageOnRef.current = coverage && mode === "test";
    redrawCoverage();
  }, [coverage, mode, redrawCoverage]);

  /* ------------------------------ render loop ----------------------------- */

  useEffect(() => {
    const loop = () => {
      const now = performance.now();
      const ctx = fxCtx.current;
      const { w, h } = sizeRef.current;
      const contacts = contactsRef.current;

      if (ctx && w > 0 && h > 0) {
        const trails = trailsRef.current;
        let write = 0;
        for (let i = 0; i < trails.length; i += 1) {
          if (now - trails[i].born <= TRAIL_LIFE) trails[write++] = trails[i];
        }
        trails.length = write;

        const hasContent = trails.length > 0 || contacts.size > 0;

        if (hasContent || hadContentRef.current) {
          ctx.clearRect(0, 0, w, h);

          for (let i = 0; i < trails.length; i += 1) {
            const trail = trails[i];
            const life = 1 - (now - trail.born) / TRAIL_LIFE;
            ctx.beginPath();
            ctx.arc(
              trail.x * w,
              trail.y * h,
              1.4 + life * 4,
              0,
              Math.PI * 2
            );
            ctx.fillStyle = `rgba(255,90,31,${(0.04 + life * 0.28).toFixed(3)})`;
            ctx.fill();
          }

          contacts.forEach((contact) => {
            const cx = contact.x * w;
            const cy = contact.y * h;
            const radius = 22 + contact.pressure * 12;

            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(255,90,31,0.12)";
            ctx.fill();

            ctx.beginPath();
            ctx.arc(cx, cy, radius, 0, Math.PI * 2);
            ctx.lineWidth = 2;
            ctx.strokeStyle = "rgba(230,74,20,0.9)";
            ctx.stroke();

            const inner = 5 + contact.pressure * 7;
            ctx.beginPath();
            ctx.arc(cx, cy, inner, 0, Math.PI * 2);
            ctx.fillStyle = "#e64a14";
            ctx.fill();

            ctx.beginPath();
            ctx.moveTo(cx - radius - 7, cy);
            ctx.lineTo(cx - radius + 2, cy);
            ctx.moveTo(cx + radius - 2, cy);
            ctx.lineTo(cx + radius + 7, cy);
            ctx.moveTo(cx, cy - radius - 7);
            ctx.lineTo(cx, cy - radius + 2);
            ctx.moveTo(cx, cy + radius - 2);
            ctx.lineTo(cx, cy + radius + 7);
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = "rgba(230,74,20,0.45)";
            ctx.stroke();

            const text = pointerLabel(contact.kind);
            ctx.font =
              "700 10px ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif";
            const textWidth = ctx.measureText(text).width;
            const boxW = textWidth + 14;
            const boxH = 18;
            const boxX = cx - boxW / 2;
            const boxY = cy + radius + 8;

            roundRectPath(ctx, boxX, boxY, boxW, boxH, 6);
            ctx.fillStyle = "rgba(24,24,27,0.92)";
            ctx.fill();

            ctx.fillStyle = "#ffffff";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(text, cx, boxY + boxH / 2 + 0.5);
          });

          hadContentRef.current = hasContent;
        }
      }

      /* -------------------------- throttled UI sync ------------------------ */

      if (now - lastSyncRef.current >= SYNC_INTERVAL) {
        lastSyncRef.current = now;

        const times = eventTimesRef.current;
        const cutoff = now - 1000;
        while (times.length && times[0] < cutoff) times.shift();
        const rate = times.length;

        if (rate > peakRateRef.current) peakRateRef.current = rate;

        if (dirtyRef.current || rate !== lastRateRef.current) {
          dirtyRef.current = false;
          lastRateRef.current = rate;

          const totalCells = GRID_COLS * GRID_ROWS;

          setStats({
            taps: tapsRef.current,
            movements: movesRef.current,
            maxSimultaneous: maxSimRef.current,
            rate,
            peakRate: peakRateRef.current,
            coverage: Math.round((coverageRef.current.size / totalCells) * 100),
            pressure: pressureCountRef.current
              ? pressureSumRef.current / pressureCountRef.current
              : 0,
          });

          setActiveList(Array.from(contactsRef.current.values()));
          setLive(
            contactsRef.current.size > 0 ? lastContactRef.current : null
          );
        }
      }

      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  /* ------------------------------ fullscreen ------------------------------ */

  useEffect(() => {
    const handler = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", handler);
    return () => document.removeEventListener("fullscreenchange", handler);
  }, []);

  const toggleFullscreen = async () => {
    const element = shellRef.current;
    if (!element) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        return;
      }
      if (typeof element.requestFullscreen === "function") {
        await element.requestFullscreen();
        return;
      }
      const legacy = element as HTMLDivElement & {
        webkitRequestFullscreen?: () => Promise<void>;
      };
      await legacy.webkitRequestFullscreen?.();
    } catch {
      setToast("Fullscreen is not available in this browser");
    }
  };

  /* ------------------------------- recovery ------------------------------- */

  useEffect(() => {
    const clear = () => {
      if (contactsRef.current.size === 0) return;
      contactsRef.current.clear();
      activeStrokesRef.current.clear();
      dirtyRef.current = true;
    };
    window.addEventListener("blur", clear);
    return () => window.removeEventListener("blur", clear);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(""), 2400);
    return () => window.clearTimeout(id);
  }, [toast]);

  /* ------------------------------- utilities ------------------------------ */

  const pushEventTime = (time: number) => {
    const times = eventTimesRef.current;
    times.push(time);
    if (times.length > 600) times.splice(0, times.length - 600);
  };

  const markCoverage = (x: number, y: number) => {
    if (!coverageOnRef.current) return;

    const col = Math.min(GRID_COLS - 1, Math.floor(x * GRID_COLS));
    const row = Math.min(GRID_ROWS - 1, Math.floor(y * GRID_ROWS));
    const key = row * GRID_COLS + col;
    if (coverageRef.current.has(key)) return;

    coverageRef.current.add(key);

    const ctx = coverCtx.current;
    const { w, h } = sizeRef.current;
    if (ctx && w > 0 && h > 0) {
      const cellW = w / GRID_COLS;
      const cellH = h / GRID_ROWS;
      ctx.fillStyle = COVERAGE_FILL;
      ctx.fillRect(col * cellW, row * cellH, cellW + 0.6, cellH + 0.6);
    }

    dirtyRef.current = true;
  };

  const readContact = (
    event: React.PointerEvent<HTMLDivElement>
  ): Contact => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = clamp01((event.clientX - rect.left) / (rect.width || 1));
    const y = clamp01((event.clientY - rect.top) / (rect.height || 1));

    const raw = event.pointerType;
    const kind: PointerKind =
      raw === "touch" || raw === "pen" || raw === "mouse" ? raw : "unknown";

    return {
      pointerId: event.pointerId,
      kind,
      x,
      y,
      pressure: typeof event.pressure === "number" ? event.pressure : 0,
      tiltX: typeof event.tiltX === "number" ? event.tiltX : 0,
      tiltY: typeof event.tiltY === "number" ? event.tiltY : 0,
      width: event.width || 0,
      height: event.height || 0,
    };
  };

  const addTrail = (x: number, y: number, time: number) => {
    const trails = trailsRef.current;
    trails.push({ x, y, born: time });
    if (trails.length > MAX_TRAILS) {
      trails.splice(0, trails.length - MAX_TRAILS);
    }
  };

  /* ------------------------------- handlers ------------------------------- */

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!supported) return;
    event.preventDefault();

    const now = performance.now();
    const contact = readContact(event);

    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* pointer capture may be unavailable */
    }

    contactsRef.current.set(event.pointerId, contact);
    lastContactRef.current = contact;

    tapsRef.current += 1;
    maxSimRef.current = Math.max(maxSimRef.current, contactsRef.current.size);

    if (contact.pressure > 0) {
      pressureSumRef.current += contact.pressure;
      pressureCountRef.current += 1;
    }

    pushEventTime(now);
    dirtyRef.current = true;

    if (mode === "test") {
      addTrail(contact.x, contact.y, now);
      markCoverage(contact.x, contact.y);
    } else {
      const stroke: Stroke = {
        color: brush.color,
        size: brush.size,
        erase: brush.erase,
        points: [{ x: contact.x, y: contact.y }],
      };
      strokesRef.current.push(stroke);
      activeStrokesRef.current.set(event.pointerId, stroke);

      const ctx = drawCtx.current;
      const { w, h } = sizeRef.current;
      if (ctx && w > 0 && h > 0) paintStroke(ctx, stroke, w, h);
    }

    setLastInput(`${pointerLabel(contact.kind)} contact started`);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!contactsRef.current.has(event.pointerId)) return;
    event.preventDefault();

    const now = performance.now();
    const contact = readContact(event);

    contactsRef.current.set(event.pointerId, contact);
    lastContactRef.current = contact;

    movesRef.current += 1;
    pushEventTime(now);
    dirtyRef.current = true;

    if (mode === "test") {
      addTrail(contact.x, contact.y, now);
      markCoverage(contact.x, contact.y);
      return;
    }

    const stroke = activeStrokesRef.current.get(event.pointerId);
    if (!stroke) return;

    const previous = stroke.points[stroke.points.length - 1];
    const next = { x: contact.x, y: contact.y };
    stroke.points.push(next);

    const ctx = drawCtx.current;
    const { w, h } = sizeRef.current;
    if (ctx && w > 0 && h > 0) {
      paintSegment(ctx, stroke, previous, next, w, h);
    }
  };

  const finishPointer = (
    event: React.PointerEvent<HTMLDivElement>,
    message: string
  ) => {
    if (!contactsRef.current.has(event.pointerId)) return;
    contactsRef.current.delete(event.pointerId);
    activeStrokesRef.current.delete(event.pointerId);
    dirtyRef.current = true;
    setLastInput(message);
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) =>
    finishPointer(event, "Contact released");

  const handlePointerCancel = (event: React.PointerEvent<HTMLDivElement>) =>
    finishPointer(event, "Pointer interaction cancelled");

  /* -------------------------------- actions ------------------------------- */

  const resetTest = () => {
    contactsRef.current.clear();
    activeStrokesRef.current.clear();
    strokesRef.current = [];
    trailsRef.current = [];
    coverageRef.current.clear();
    eventTimesRef.current = [];

    tapsRef.current = 0;
    movesRef.current = 0;
    maxSimRef.current = 0;
    peakRateRef.current = 0;
    pressureSumRef.current = 0;
    pressureCountRef.current = 0;
    lastContactRef.current = null;
    hadContentRef.current = false;
    dirtyRef.current = false;
    lastRateRef.current = 0;

    redrawDraw();
    redrawCoverage();

    setStats(EMPTY_STATS);
    setActiveList([]);
    setLive(null);
    setLastInput("Test reset. Ready for input.");
    setToast("Test reset");
  };

  const undoStroke = () => {
    if (strokesRef.current.length === 0) return;
    strokesRef.current.pop();
    redrawDraw();
  };

  const clearDrawing = () => {
    strokesRef.current = [];
    activeStrokesRef.current.clear();
    redrawDraw();
    setToast("Canvas cleared");
  };

  const savePng = () => {
    const canvas = drawRef.current;
    if (!canvas) return;

    const output = document.createElement("canvas");
    output.width = canvas.width;
    output.height = canvas.height;
    const ctx = output.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#fffaf7";
    ctx.fillRect(0, 0, output.width, output.height);
    ctx.drawImage(canvas, 0, 0);

    const link = document.createElement("a");
    link.download = `touch-canvas-${Date.now()}.png`;
    link.href = output.toDataURL("image/png");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    setToast("Drawing saved as PNG");
  };

  const copyReport = async () => {
    const report = [
      "Touch Screen Test — report",
      `Generated: ${new Date().toLocaleString()}`,
      `Pointer Events supported: ${supported ? "yes" : "no"}`,
      `Reported touch points: ${maxTouchPoints}`,
      `Input type: ${coarse ? "touch-first" : "mouse / trackpad"}`,
      "",
      `Total taps / contacts: ${stats.taps}`,
      `Movement events: ${stats.movements}`,
      `Maximum simultaneous contacts: ${stats.maxSimultaneous}`,
      `Live event rate: ${stats.rate} Hz`,
      `Peak event rate: ${stats.peakRate} Hz`,
      `Area coverage: ${stats.coverage}%`,
      `Average pressure: ${Math.round(stats.pressure * 100)}%`,
    ].join("\n");

    try {
      await navigator.clipboard.writeText(report);
      setToast("Report copied to clipboard");
    } catch {
      setToast("Clipboard unavailable in this browser");
    }
  };

  const showPlaceholder = mode === "test" && stats.taps === 0;

  /* ---------------------------------- JSX --------------------------------- */

  return (
    <div className="tt-root">
      <section className="tt-card">
        <header className="tt-head">
          <div className="tt-head-main">
            <span className="tt-eyebrow">DEVICE DIAGNOSTICS</span>
            <h2>Touch Screen Test</h2>
            <p>
              Verify tap response, drag tracking, multi-touch, pressure,
              stylus input and dead zones — measured live, right in your
              browser.
            </p>

            <div className="tt-chips">
              <span className={`tt-chip ${supported ? "is-ok" : "is-bad"}`}>
                <span className="tt-chip-dot" />
                {supported ? "Pointer Events active" : "Pointer Events missing"}
              </span>
              <span className="tt-chip">{maxTouchPoints} touch points</span>
              <span className="tt-chip">
                {coarse ? "Touch-first device" : "Mouse / trackpad"}
              </span>
            </div>
          </div>

          <div className="tt-head-icon" aria-hidden="true">
            ☝
          </div>
        </header>

        {!supported && (
          <div className="tt-error">
            Your browser does not support the Pointer Events API. Please use a
            modern browser such as Chrome, Edge, Firefox or Safari.
          </div>
        )}

        <div className="tt-toolbar">
          <div className="tt-segment" aria-label="Test mode">
            <button
              type="button"
              className={mode === "test" ? "is-active" : ""}
              aria-pressed={mode === "test"}
              onClick={() => setMode("test")}
            >
              Input test
            </button>
            <button
              type="button"
              className={mode === "draw" ? "is-active" : ""}
              aria-pressed={mode === "draw"}
              onClick={() => setMode("draw")}
            >
              Draw canvas
            </button>
          </div>

          <div className="tt-toolbar-actions">
            <button
              type="button"
              className={`tt-ghost ${coverage && mode === "test" ? "is-active" : ""}`}
              onClick={() => setCoverage((value) => !value)}
              disabled={mode !== "test"}
            >
              Coverage grid
            </button>
            <button type="button" className="tt-ghost" onClick={toggleFullscreen}>
              {isFullscreen ? "Exit fullscreen" : "Fullscreen"}
            </button>
            <button type="button" className="tt-ghost" onClick={resetTest}>
              Reset
            </button>
          </div>
        </div>

        {mode === "draw" && (
          <div className="tt-drawbar">
            <div className="tt-draw-group">
              <span className="tt-draw-label">Colour</span>
              <div className="tt-swatches">
                {PALETTE.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Colour ${color}`}
                    className={`tt-swatch ${
                      !brush.erase && brush.color === color ? "is-active" : ""
                    }`}
                    style={{ background: color }}
                    onClick={() =>
                      setBrush((prev) => ({ ...prev, color, erase: false }))
                    }
                  />
                ))}
              </div>
            </div>

            <div className="tt-draw-group">
              <span className="tt-draw-label">Brush</span>
              <div className="tt-brushes">
                {BRUSHES.map((size) => (
                  <button
                    key={size}
                    type="button"
                    aria-label={`Brush size ${size}`}
                    className={`tt-brush ${brush.size === size ? "is-active" : ""}`}
                    onClick={() => setBrush((prev) => ({ ...prev, size }))}
                  >
                    <i style={{ width: size, height: size }} />
                  </button>
                ))}
              </div>
            </div>

            <div className="tt-draw-group tt-draw-tools">
              <button
                type="button"
                className={`tt-ghost ${brush.erase ? "is-active" : ""}`}
                onClick={() => setBrush((prev) => ({ ...prev, erase: !prev.erase }))}
              >
                Eraser
              </button>
              <button type="button" className="tt-ghost" onClick={undoStroke}>
                Undo
              </button>
              <button type="button" className="tt-ghost" onClick={clearDrawing}>
                Clear
              </button>
              <button type="button" className="tt-ghost" onClick={savePng}>
                Save PNG
              </button>
            </div>
          </div>
        )}

        <div className="tt-shell" ref={shellRef}>
          <div className="tt-stage-head">
            <span>
              {mode === "test" ? "Interactive test area" : "Drawing canvas"}
            </span>
            <span className="tt-live">
              <span className="tt-live-dot" />
              LIVE
            </span>
          </div>

          <div
            ref={stageRef}
            className="tt-stage"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            onLostPointerCapture={handlePointerUp}
            onContextMenu={(event) => event.preventDefault()}
            onDragStart={(event) => event.preventDefault()}
            role="application"
            aria-label="Touch test area"
          >
            <div className="tt-grid" />

            <canvas ref={coverRef} className="tt-canvas tt-canvas-cover" />
            <canvas
              ref={drawRef}
              className={`tt-canvas tt-canvas-draw ${mode === "test" ? "is-hidden" : ""}`}
            />
            <canvas ref={fxRef} className="tt-canvas tt-canvas-fx" />

            {showPlaceholder && (
              <div className="tt-placeholder">
                <span className="tt-hand">☝</span>
                <strong>Touch or click here</strong>
                <small>Tap, drag and use several fingers at once</small>
              </div>
            )}
          </div>

          <div className="tt-stage-foot">
            <span>
              Active contacts: <strong>{activeList.length}</strong>
            </span>
            <span className="tt-foot-msg">{lastInput}</span>
          </div>
        </div>

        <div className="tt-readout">
          <div className="tt-readout-cell">
            <span>Pointer type</span>
            <strong>{live ? pointerLabel(live.kind) : "—"}</strong>
          </div>
          <div className="tt-readout-cell">
            <span>Position</span>
            <strong>
              {live
                ? `${(live.x * 100).toFixed(1)}% · ${(live.y * 100).toFixed(1)}%`
                : "—"}
            </strong>
          </div>
          <div className="tt-readout-cell">
            <span>Pressure</span>
            <strong>{live ? `${Math.round(live.pressure * 100)}%` : "—"}</strong>
            <span className="tt-bar">
              <i style={{ width: `${live ? Math.round(live.pressure * 100) : 0}%` }} />
            </span>
          </div>
          <div className="tt-readout-cell">
            <span>Tilt X / Y</span>
            <strong>{live ? `${live.tiltX}° · ${live.tiltY}°` : "—"}</strong>
          </div>
        </div>

        <div className="tt-stats">
          <div className="tt-stat">
            <span>Total taps / contacts</span>
            <strong>{stats.taps}</strong>
          </div>
          <div className="tt-stat">
            <span>Movement events</span>
            <strong>{stats.movements}</strong>
          </div>
          <div className="tt-stat">
            <span>Active contacts</span>
            <strong>{activeList.length}</strong>
          </div>
          <div className="tt-stat">
            <span>Max simultaneous</span>
            <strong>{stats.maxSimultaneous}</strong>
          </div>
          <div className="tt-stat">
            <span>Event rate</span>
            <strong>
              {stats.rate}
              <small>Hz</small>
            </strong>
          </div>
          <div className="tt-stat">
            <span>Peak event rate</span>
            <strong>
              {stats.peakRate}
              <small>Hz</small>
            </strong>
          </div>
          <div className="tt-stat">
            <span>Area coverage</span>
            <strong>
              {stats.coverage}
              <small>%</small>
            </strong>
          </div>
          <div className="tt-stat">
            <span>Average pressure</span>
            <strong>
              {Math.round(stats.pressure * 100)}
              <small>%</small>
            </strong>
          </div>
        </div>

        {activeList.length > 0 && (
          <div className="tt-contacts">
            {activeList.map((contact) => (
              <div key={contact.pointerId} className="tt-contact-pill">
                <span className="tt-contact-dot" />
                <strong>{pointerLabel(contact.kind)}</strong>
                <small>#{contact.pointerId}</small>
                <small>{Math.round(contact.pressure * 100)}%</small>
              </div>
            ))}
          </div>
        )}

        <div className="tt-actions">
          <button type="button" className="tt-primary" onClick={resetTest}>
            Reset test
          </button>
          <button type="button" className="tt-secondary" onClick={copyReport}>
            Copy report
          </button>
        </div>

        <div className="tt-tip">
          <strong>Tip:</strong> use a real touchscreen to measure finger input.
          A mouse only exercises mouse events — it cannot test touch hardware,
          pressure or true multi-touch.
        </div>
      </section>

      <section className="tt-card tt-help">
        <h3>What this test checks</h3>

        <div className="tt-help-list">
          <div>
            <span>01</span>
            <div>
              <strong>Touch response</strong>
              <p>
                Confirms the browser receives contact (pointer-down) events
                from the screen.
              </p>
            </div>
          </div>

          <div>
            <span>02</span>
            <div>
              <strong>Drag tracking</strong>
              <p>
                Follows the pointer across the area and reports movement events
                plus the live sampling rate.
              </p>
            </div>
          </div>

          <div>
            <span>03</span>
            <div>
              <strong>Multi-touch</strong>
              <p>
                Counts simultaneous contacts and records the highest number the
                browser reported.
              </p>
            </div>
          </div>

          <div>
            <span>04</span>
            <div>
              <strong>Dead zone mapping</strong>
              <p>
                The coverage grid highlights every region that registered
                input, revealing areas that never respond.
              </p>
            </div>
          </div>

          <div>
            <span>05</span>
            <div>
              <strong>Pressure and tilt</strong>
              <p>
                Displays pressure, tilt X/Y and contact size when the device and
                browser expose them.
              </p>
            </div>
          </div>

          <div>
            <span>06</span>
            <div>
              <strong>Stylus and mouse input</strong>
              <p>
                Identifies whether each interaction is reported as touch, pen or
                mouse.
              </p>
            </div>
          </div>
        </div>

        <div className="tt-disclaimer">
          <strong>Important:</strong> this is a browser input test. It cannot
          detect physically damaged screen regions, measure accuracy in
          millimetres, or certify the maximum hardware multi-touch capability.
          Results depend on your device, operating system and browser.
        </div>
      </section>

      {toast && <div className="tt-toast">{toast}</div>}

      <style jsx>{`
        .tt-root {
          --tt: #ff5a1f;
          --tt-deep: #e64a14;
          display: grid;
          gap: 22px;
          color: #18181b;
          font-size: 14px;
        }

        .tt-card {
          padding: 26px;
          background: #ffffff;
          border: 1px solid #ededf0;
          border-radius: 20px;
          box-shadow:
            0 1px 2px rgba(16, 24, 40, 0.04),
            0 18px 40px -26px rgba(16, 24, 40, 0.35);
        }

        /* ------------------------------- header ------------------------------ */

        .tt-head {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 18px;
        }

        .tt-head-main {
          min-width: 0;
        }

        .tt-eyebrow {
          display: inline-block;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1.6px;
          color: var(--tt);
        }

        .tt-head h2 {
          margin: 8px 0 8px;
          font-size: 26px;
          font-weight: 800;
          letter-spacing: -0.5px;
        }

        .tt-head p {
          margin: 0;
          max-width: 620px;
          color: #6b7280;
          line-height: 1.65;
        }

        .tt-head-icon {
          display: grid;
          place-items: center;
          flex-shrink: 0;
          width: 56px;
          height: 56px;
          border-radius: 16px;
          background: linear-gradient(135deg, #fff1ea, #ffdcc9);
          color: var(--tt);
          font-size: 28px;
          box-shadow: inset 0 0 0 1px rgba(255, 90, 31, 0.18);
        }

        .tt-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 14px;
        }

        .tt-chip {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 5px 11px;
          border-radius: 999px;
          background: #f4f4f6;
          color: #52525b;
          font-size: 11.5px;
          font-weight: 650;
          white-space: nowrap;
        }

        .tt-chip.is-ok {
          background: #fff1ea;
          color: #c2410c;
        }

        .tt-chip.is-bad {
          background: #fef2f2;
          color: #b91c1c;
        }

        .tt-chip-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: currentColor;
        }

        .tt-error {
          margin-top: 18px;
          padding: 13px 15px;
          border-radius: 11px;
          background: #fff0f0;
          border: 1px solid #fbd5d5;
          color: #a32222;
          font-size: 13px;
          line-height: 1.6;
        }

        /* ------------------------------ toolbar ----------------------------- */

        .tt-toolbar {
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
          justify-content: space-between;
          align-items: center;
          margin-top: 22px;
        }

        .tt-segment {
          display: inline-flex;
          gap: 4px;
          padding: 4px;
          background: #f4f4f6;
          border-radius: 13px;
        }

        .tt-segment button {
          border: 0;
          background: transparent;
          padding: 9px 20px;
          border-radius: 10px;
          font-size: 13px;
          font-weight: 700;
          color: #71717a;
          cursor: pointer;
          transition: all 0.18s ease;
        }

        .tt-segment button:hover {
          color: var(--tt-deep);
        }

        .tt-segment button.is-active {
          background: #ffffff;
          color: var(--tt);
          box-shadow: 0 1px 3px rgba(16, 24, 40, 0.14);
        }

        .tt-toolbar-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .tt-ghost {
          border: 1px solid #e5e7eb;
          background: #ffffff;
          padding: 9px 15px;
          border-radius: 10px;
          font-size: 12.5px;
          font-weight: 700;
          color: #3f3f46;
          cursor: pointer;
          transition: all 0.18s ease;
        }

        .tt-ghost:hover:not(:disabled) {
          border-color: #ffcfb8;
          color: var(--tt-deep);
          background: #fff8f4;
        }

        .tt-ghost.is-active {
          background: #fff1ea;
          border-color: #ffc9b1;
          color: var(--tt-deep);
        }

        .tt-ghost:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        /* ------------------------------ drawbar ----------------------------- */

        .tt-drawbar {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 18px;
          margin-top: 16px;
          padding: 14px 16px;
          border: 1px solid #f0e6e1;
          border-radius: 14px;
          background: linear-gradient(180deg, #fffdfc, #fff8f4);
        }

        .tt-draw-group {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .tt-draw-label {
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 0.8px;
          text-transform: uppercase;
          color: #a1a1aa;
        }

        .tt-swatches {
          display: flex;
          gap: 7px;
        }

        .tt-swatch {
          width: 22px;
          height: 22px;
          border-radius: 50%;
          border: 2px solid #ffffff;
          box-shadow: 0 0 0 1px #e4e4e7;
          cursor: pointer;
          transition: transform 0.15s ease, box-shadow 0.15s ease;
        }

        .tt-swatch:hover {
          transform: scale(1.12);
        }

        .tt-swatch.is-active {
          box-shadow: 0 0 0 2px var(--tt);
          transform: scale(1.12);
        }

        .tt-brushes {
          display: flex;
          gap: 6px;
        }

        .tt-brush {
          display: grid;
          place-items: center;
          width: 32px;
          height: 32px;
          border-radius: 9px;
          border: 1px solid #e5e7eb;
          background: #ffffff;
          cursor: pointer;
          transition: all 0.15s ease;
        }

        .tt-brush i {
          display: block;
          border-radius: 50%;
          background: #52525b;
        }

        .tt-brush.is-active {
          border-color: #ffc9b1;
          background: #fff1ea;
        }

        .tt-brush.is-active i {
          background: var(--tt);
        }

        .tt-draw-tools {
          margin-left: auto;
          gap: 8px;
          flex-wrap: wrap;
        }

        /* ------------------------------- stage ------------------------------ */

        .tt-shell {
          margin-top: 20px;
          overflow: hidden;
          border: 1px solid #e9e9ee;
          border-radius: 16px;
          background: #ffffff;
        }

        .tt-stage-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 10px;
          padding: 12px 16px;
          background: linear-gradient(180deg, #fdfdfe, #f7f7f9);
          border-bottom: 1px solid #eeeef1;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.9px;
          text-transform: uppercase;
          color: #71717a;
        }

        .tt-live {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          color: #15803d;
        }

        .tt-live-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #22c55e;
          box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.16);
          animation: tt-pulse 1.7s ease-in-out infinite;
        }

        @keyframes tt-pulse {
          0%,
          100% {
            opacity: 1;
          }
          50% {
            opacity: 0.3;
          }
        }

        .tt-stage {
          position: relative;
          width: 100%;
          height: 380px;
          overflow: hidden;
          background:
            radial-gradient(circle at 50% 0%, #fff4ee 0%, #fffaf7 55%, #fffaf7 100%);
          touch-action: none;
          user-select: none;
          -webkit-user-select: none;
          -webkit-touch-callout: none;
          cursor: crosshair;
        }

        .tt-grid {
          position: absolute;
          inset: 0;
          pointer-events: none;
          background-image:
            linear-gradient(#f4e7e0 1px, transparent 1px),
            linear-gradient(90deg, #f4e7e0 1px, transparent 1px);
          background-size: 32px 32px;
        }

        .tt-canvas {
          position: absolute;
          inset: 0;
          pointer-events: none;
          display: block;
        }

        .tt-canvas-cover {
          z-index: 1;
        }

        .tt-canvas-draw {
          z-index: 2;
          transition: opacity 0.2s ease;
        }

        .tt-canvas-draw.is-hidden {
          opacity: 0;
        }

        .tt-canvas-fx {
          z-index: 3;
        }

        .tt-placeholder {
          position: absolute;
          inset: 0;
          z-index: 4;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 10px;
          pointer-events: none;
          text-align: center;
          color: #a1a1aa;
        }

        .tt-hand {
          font-size: 42px;
          color: var(--tt);
          animation: tt-float 2.4s ease-in-out infinite;
        }

        @keyframes tt-float {
          0%,
          100% {
            transform: translateY(0);
          }
          50% {
            transform: translateY(-7px);
          }
        }

        .tt-placeholder strong {
          color: #3f3f46;
          font-size: 16px;
          font-weight: 750;
        }

        .tt-placeholder small {
          padding: 0 16px;
          font-size: 12.5px;
        }

        .tt-stage-foot {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          padding: 12px 16px;
          background: #fafafa;
          border-top: 1px solid #eeeef1;
          color: #71717a;
          font-size: 12px;
        }

        .tt-stage-foot strong {
          color: var(--tt);
        }

        .tt-foot-msg {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        /* ------------------------------ readout ----------------------------- */

        .tt-readout {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
          margin-top: 18px;
        }

        .tt-readout-cell {
          display: grid;
          gap: 6px;
          padding: 14px 15px;
          border: 1px solid #f0f0f3;
          border-radius: 13px;
          background: #fcfcfd;
        }

        .tt-readout-cell span:first-child {
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 0.6px;
          text-transform: uppercase;
          color: #a1a1aa;
        }

        .tt-readout-cell strong {
          font-size: 15px;
          font-weight: 750;
          color: #27272a;
          font-variant-numeric: tabular-nums;
        }

        .tt-bar {
          display: block;
          height: 5px;
          border-radius: 999px;
          background: #f1e6e0;
          overflow: hidden;
        }

        .tt-bar i {
          display: block;
          height: 100%;
          border-radius: 999px;
          background: linear-gradient(90deg, var(--tt), var(--tt-deep));
          transition: width 0.12s linear;
        }

        /* ------------------------------- stats ------------------------------ */

        .tt-stats {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
          margin-top: 14px;
        }

        .tt-stat {
          display: grid;
          gap: 8px;
          padding: 16px;
          border: 1px solid #f0f0f3;
          border-radius: 13px;
          background: #ffffff;
          box-shadow: 0 1px 2px rgba(16, 24, 40, 0.03);
        }

        .tt-stat span {
          color: #71717a;
          font-size: 11.5px;
          font-weight: 600;
        }

        .tt-stat strong {
          display: flex;
          align-items: baseline;
          gap: 4px;
          color: var(--tt);
          font-size: 26px;
          font-weight: 800;
          font-variant-numeric: tabular-nums;
          letter-spacing: -0.5px;
        }

        .tt-stat strong small {
          font-size: 12px;
          font-weight: 700;
          color: #a1a1aa;
        }

        /* ----------------------------- contacts ----------------------------- */

        .tt-contacts {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 14px;
        }

        .tt-contact-pill {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 7px 12px;
          border-radius: 999px;
          background: #fff5f0;
          border: 1px solid #ffdcc9;
          font-size: 12px;
          color: #9a3412;
        }

        .tt-contact-pill strong {
          font-weight: 750;
        }

        .tt-contact-pill small {
          color: #c2410c;
          opacity: 0.8;
          font-variant-numeric: tabular-nums;
        }

        .tt-contact-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--tt);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.18);
        }

        /* ------------------------------ actions ----------------------------- */

        .tt-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          margin-top: 20px;
        }

        .tt-primary {
          flex: 1 1 220px;
          min-height: 48px;
          border: 0;
          border-radius: 12px;
          background: linear-gradient(135deg, var(--tt), var(--tt-deep));
          color: #ffffff;
          font-size: 14px;
          font-weight: 750;
          cursor: pointer;
          box-shadow: 0 10px 22px -12px rgba(230, 74, 20, 0.9);
          transition: filter 0.18s ease, transform 0.12s ease;
        }

        .tt-primary:hover {
          filter: brightness(1.05);
        }

        .tt-primary:active {
          transform: translateY(1px);
        }

        .tt-secondary {
          flex: 1 1 180px;
          min-height: 48px;
          border: 1px solid #e5e7eb;
          border-radius: 12px;
          background: #ffffff;
          color: #3f3f46;
          font-size: 14px;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.18s ease;
        }

        .tt-secondary:hover {
          border-color: #ffcfb8;
          color: var(--tt-deep);
          background: #fff8f4;
        }

        .tt-tip {
          margin-top: 16px;
          padding: 13px 15px;
          border-radius: 11px;
          background: #f6f7f9;
          color: #52525b;
          font-size: 12.5px;
          line-height: 1.7;
        }

        /* -------------------------------- help ------------------------------ */

        .tt-help h3 {
          margin: 0 0 20px;
          font-size: 19px;
          font-weight: 800;
          letter-spacing: -0.3px;
        }

        .tt-help-list {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 20px;
        }

        .tt-help-list > div {
          display: flex;
          gap: 14px;
          align-items: flex-start;
        }

        .tt-help-list > div > span {
          display: grid;
          place-items: center;
          flex-shrink: 0;
          width: 36px;
          height: 36px;
          border-radius: 10px;
          background: #fff1ea;
          color: var(--tt);
          font-size: 12px;
          font-weight: 800;
        }

        .tt-help-list strong {
          font-size: 14px;
          font-weight: 750;
        }

        .tt-help-list p {
          margin: 5px 0 0;
          color: #71717a;
          font-size: 13px;
          line-height: 1.65;
        }

        .tt-disclaimer {
          margin-top: 24px;
          padding: 15px 16px;
          border: 1px solid #f6e3b7;
          border-radius: 12px;
          background: #fffaef;
          color: #7a5c22;
          font-size: 13px;
          line-height: 1.7;
        }

        /* ------------------------------- toast ------------------------------ */

        .tt-toast {
          position: fixed;
          left: 50%;
          bottom: 26px;
          transform: translateX(-50%);
          z-index: 90;
          padding: 12px 22px;
          border-radius: 12px;
          background: rgba(24, 24, 27, 0.94);
          color: #ffffff;
          font-size: 13px;
          font-weight: 650;
          box-shadow: 0 18px 40px -18px rgba(0, 0, 0, 0.55);
          animation: tt-toast-in 0.22s ease;
        }

        @keyframes tt-toast-in {
          from {
            opacity: 0;
            transform: translate(-50%, 12px);
          }
          to {
            opacity: 1;
            transform: translate(-50%, 0);
          }
        }

        /* ----------------------------- fullscreen --------------------------- */

        .tt-shell:fullscreen {
          display: flex;
          flex-direction: column;
          background: #ffffff;
          border: 0;
          border-radius: 0;
        }

        .tt-shell:fullscreen .tt-stage {
          flex: 1 1 auto;
          height: auto;
          min-height: 0;
        }

        /* ------------------------------ responsive -------------------------- */

        @media (max-width: 900px) {
          .tt-readout,
          .tt-stats {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .tt-help-list {
            grid-template-columns: minmax(0, 1fr);
          }
        }

        @media (max-width: 600px) {
          .tt-card {
            padding: 18px;
            border-radius: 16px;
          }

          .tt-head h2 {
            font-size: 21px;
          }

          .tt-head-icon {
            width: 46px;
            height: 46px;
            font-size: 23px;
          }

          .tt-stage {
            height: 320px;
          }

          .tt-stage-foot {
            flex-direction: column;
            gap: 6px;
          }

          .tt-draw-tools {
            margin-left: 0;
          }

          .tt-stat strong {
            font-size: 22px;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .tt-live-dot,
          .tt-hand,
          .tt-toast {
            animation: none;
          }
        }
      `}</style>
    </div>
  );
}