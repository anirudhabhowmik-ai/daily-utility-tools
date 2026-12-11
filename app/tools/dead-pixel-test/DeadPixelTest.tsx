"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  TouchEvent as ReactTouchEvent,
} from "react";
import { createPortal } from "react-dom";

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
/* -------------------------------------------------------------------------- */

type SetId =
  | "solid"
  | "grays"
  | "contrast"
  | "gradients"
  | "colorbars"
  | "patterns"
  | "motion"
  | "custom";

type Mode = "idle" | "test" | "fixer";
type FixerMode = "noise" | "cycle";
type Verdict = "clean" | "issues" | "incomplete";

interface Slide {
  id: string;
  name: string;
  group: string;
  background: string;
  kind?: "motion";
}

interface Marker {
  id: number;
  x: number;
  y: number;
  slideId: string;
}

interface Report {
  id: string;
  createdAt: string;
  durationSec: number;
  viewed: number;
  total: number;
  flagged: string[];
  markers: { slide: string; px: number; py: number }[];
  screen: string;
  native: string;
  viewport: string;
  dpr: string;
  refresh: string;
  verdict: Verdict;
}

interface DisplayInfo {
  screen: string;
  native: string;
  viewport: string;
  dpr: string;
  depth: string;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

type NavigatorWithWakeLock = Navigator & {
  wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
};

type FullscreenDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FullscreenEl = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

/* -------------------------------------------------------------------------- */
/*  Test data                                                                 */
/* -------------------------------------------------------------------------- */

const SOLID_COLORS = [
  { name: "Black", value: "#000000" },
  { name: "White", value: "#ffffff" },
  { name: "Red", value: "#ff0000" },
  { name: "Green", value: "#00ff00" },
  { name: "Blue", value: "#0000ff" },
  { name: "Cyan", value: "#00ffff" },
  { name: "Magenta", value: "#ff00ff" },
  { name: "Yellow", value: "#ffff00" },
];

const GRAY_LEVELS = [
  { name: "Gray 5%", value: "#0d0d0d" },
  { name: "Gray 10%", value: "#1a1a1a" },
  { name: "Gray 25%", value: "#404040" },
  { name: "Gray 50%", value: "#808080" },
  { name: "Gray 75%", value: "#bfbfbf" },
  { name: "Gray 95%", value: "#f2f2f2" },
];

const CONTRAST_STEPS = [
  { name: "Pure black", value: "#000000" },
  { name: "Near black 1", value: "#010101" },
  { name: "Near black 2", value: "#020202" },
  { name: "Near black 3", value: "#040404" },
  { name: "Near black 4", value: "#080808" },
  { name: "Dark step 16", value: "#101010" },
  { name: "Dark step 32", value: "#202020" },
  { name: "Pure white", value: "#ffffff" },
  { name: "Near white 1", value: "#fcfcfc" },
  { name: "Near white 2", value: "#f5f5f5" },
];

const GRADIENTS = [
  { name: "Grayscale ramp", background: "linear-gradient(90deg, #000000, #ffffff)" },
  { name: "Vertical grayscale ramp", background: "linear-gradient(180deg, #000000, #ffffff)" },
  { name: "Red ramp", background: "linear-gradient(90deg, #000000, #ff0000)" },
  { name: "Green ramp", background: "linear-gradient(90deg, #000000, #00ff00)" },
  { name: "Blue ramp", background: "linear-gradient(90deg, #000000, #0000ff)" },
  {
    name: "Rainbow sweep",
    background:
      "linear-gradient(90deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)",
  },
  {
    name: "Diagonal rainbow",
    background: "linear-gradient(135deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff)",
  },
];

const COLOR_BARS = [
  {
    name: "SMPTE bars",
    background:
      "linear-gradient(90deg, #c0c0c0 0 14.28%, #c0c000 14.28% 28.56%, #00c0c0 28.56% 42.84%, #00c000 42.84% 57.12%, #c000c0 57.12% 71.4%, #c00000 71.4% 85.68%, #0000c0 85.68% 100%)",
  },
  {
    name: "Primary bars",
    background:
      "linear-gradient(90deg, #ff0000 0 20%, #00ff00 20% 40%, #0000ff 40% 60%, #00ffff 60% 80%, #ff00ff 80% 100%)",
  },
  {
    name: "Saturation ramp",
    background: "linear-gradient(90deg, #808080, #ff0000)",
  },
];

const PATTERNS = [
  {
    name: "Checkerboard (1 px)",
    background: "repeating-conic-gradient(#000000 0% 25%, #ffffff 0% 50%) 0 0 / 2px 2px",
  },
  {
    name: "Checkerboard (8 px)",
    background: "repeating-conic-gradient(#000000 0% 25%, #ffffff 0% 50%) 0 0 / 16px 16px",
  },
  {
    name: "Horizontal lines",
    background:
      "repeating-linear-gradient(0deg, #000000 0px, #000000 1px, #ffffff 1px, #ffffff 2px)",
  },
  {
    name: "Vertical lines",
    background:
      "repeating-linear-gradient(90deg, #000000 0px, #000000 1px, #ffffff 1px, #ffffff 2px)",
  },
  {
    name: "Fine grid (8 px)",
    background:
      "linear-gradient(#ffffff 1px, transparent 1px) 0 0 / 8px 8px, linear-gradient(90deg, #ffffff 1px, transparent 1px) 0 0 / 8px 8px, #000000",
  },
  {
    name: "Grid (40 px)",
    background:
      "linear-gradient(#ffffff 1px, transparent 1px) 0 0 / 40px 40px, linear-gradient(90deg, #ffffff 1px, transparent 1px) 0 0 / 40px 40px, #000000",
  },
  {
    name: "Dot grid",
    background: "radial-gradient(#ffffff 1px, transparent 1.6px) 0 0 / 12px 12px, #000000",
  },
];

const SET_META: {
  id: SetId;
  title: string;
  description: string;
  count: number;
  preview: string;
}[] = [
  {
    id: "solid",
    title: "Solid colors",
    description: "Black, white, RGB and mixed colors. Finds dead, stuck and hot pixels.",
    count: SOLID_COLORS.length,
    preview:
      "linear-gradient(90deg, #000 0 14%, #fff 14% 28%, #f00 28% 42%, #0f0 42% 56%, #00f 56% 70%, #0ff 70% 84%, #f0f 84% 100%)",
  },
  {
    id: "grays",
    title: "Gray levels",
    description: "Six gray steps. Shows uneven brightness, clouding, tinting and banding.",
    count: GRAY_LEVELS.length,
    preview:
      "linear-gradient(90deg, #0d0d0d 0 16%, #1a1a1a 16% 33%, #404040 33% 50%, #808080 50% 66%, #bfbfbf 66% 83%, #f2f2f2 83% 100%)",
  },
  {
    id: "contrast",
    title: "Contrast and black level",
    description: "Near-black and near-white steps. Checks shadow detail and clipping.",
    count: CONTRAST_STEPS.length,
    preview:
      "linear-gradient(90deg, #000 0 16%, #020202 16% 33%, #080808 33% 50%, #fff 50% 66%, #fcfcfc 66% 83%, #f5f5f5 83% 100%)",
  },
  {
    id: "gradients",
    title: "Gradients",
    description: "Smooth ramps that reveal color banding and weak panels.",
    count: GRADIENTS.length,
    preview: "linear-gradient(90deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff)",
  },
  {
    id: "colorbars",
    title: "Color bars",
    description: "Reference bars for saturation, tint and channel balance.",
    count: COLOR_BARS.length,
    preview:
      "linear-gradient(90deg, #c0c0c0 0 14%, #c0c000 14% 28%, #00c0c0 28% 42%, #00c000 42% 57%, #c000c0 57% 71%, #c00000 71% 85%, #0000c0 85% 100%)",
  },
  {
    id: "patterns",
    title: "Patterns",
    description: "Checkerboards, lines and grids for sharpness and geometry.",
    count: PATTERNS.length,
    preview: "repeating-conic-gradient(#111 0% 25%, #fff 0% 50%) 0 0 / 8px 8px",
  },
  {
    id: "motion",
    title: "Motion and ghosting",
    description: "Moving bars to check blur, trailing and response time.",
    count: 1,
    preview:
      "linear-gradient(90deg, #161616 0 30%, #ff5a1f 30% 42%, #161616 42% 70%, #fff 70% 78%, #161616 78%)",
  },
  {
    id: "custom",
    title: "Custom color",
    description: "Pick any color and check it full screen.",
    count: 1,
    preview: "linear-gradient(135deg, #ff5a1f, #e64a14)",
  },
];

const SET_ORDER: SetId[] = [
  "solid",
  "grays",
  "contrast",
  "gradients",
  "colorbars",
  "patterns",
  "motion",
  "custom",
];

const QUICK_SETS: SetId[] = ["solid"];
const FULL_SETS: SetId[] = [
  "solid",
  "grays",
  "contrast",
  "gradients",
  "colorbars",
  "patterns",
  "motion",
];

const CUSTOM_PRESETS = [
  "#ff5a1f",
  "#e64a14",
  "#ffffff",
  "#000000",
  "#808080",
  "#ff0000",
  "#00ff00",
  "#0000ff",
  "#00ffff",
  "#ff00ff",
  "#ffff00",
];

const MOTION_ROWS = [
  { color: "#ffffff", width: 90, factor: 1 },
  { color: "#ff3b30", width: 70, factor: 0.8 },
  { color: "#34c759", width: 110, factor: 1.2 },
  { color: "#0a84ff", width: 60, factor: 0.9 },
  { color: "#ffd60a", width: 80, factor: 1.1 },
];

const MOTION_DURATIONS: Record<number, number> = { 1: 7, 2: 3.5, 3: 1.8 };
const CYCLE_COLORS = ["#ff0000", "#00ff00", "#0000ff", "#ffffff", "#000000"];
const FIXER_TARGET_SECONDS = 600;
const STORAGE_KEY = "dpt-reports-v1";
const MAX_HISTORY = 5;
const MAX_MARKERS = 200;

const VERDICT_TEXT: Record<Verdict, string> = {
  clean: "No issues flagged",
  issues: "Possible pixel issues found",
  incomplete: "Test not finished",
};

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

function slug(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function buildSlides(enabled: SetId[], customColor: string): Slide[] {
  const slides: Slide[] = [];

  SET_ORDER.forEach((setId) => {
    if (!enabled.includes(setId)) return;

    if (setId === "solid") {
      SOLID_COLORS.forEach((c) =>
        slides.push({
          id: `solid-${slug(c.name)}`,
          name: `${c.name} screen`,
          group: "Solid colors",
          background: c.value,
        })
      );
    }

    if (setId === "grays") {
      GRAY_LEVELS.forEach((c) =>
        slides.push({
          id: `gray-${slug(c.name)}`,
          name: c.name,
          group: "Gray levels",
          background: c.value,
        })
      );
    }

    if (setId === "contrast") {
      CONTRAST_STEPS.forEach((c) =>
        slides.push({
          id: `contrast-${slug(c.name)}`,
          name: c.name,
          group: "Contrast",
          background: c.value,
        })
      );
    }

    if (setId === "gradients") {
      GRADIENTS.forEach((g) =>
        slides.push({
          id: `gradient-${slug(g.name)}`,
          name: g.name,
          group: "Gradients",
          background: g.background,
        })
      );
    }

    if (setId === "colorbars") {
      COLOR_BARS.forEach((g) =>
        slides.push({
          id: `bars-${slug(g.name)}`,
          name: g.name,
          group: "Color bars",
          background: g.background,
        })
      );
    }

    if (setId === "patterns") {
      PATTERNS.forEach((p) =>
        slides.push({
          id: `pattern-${slug(p.name)}`,
          name: p.name,
          group: "Patterns",
          background: p.background,
        })
      );
    }

    if (setId === "motion") {
      slides.push({
        id: "motion",
        name: "Motion and ghosting",
        group: "Motion",
        background: "#161616",
        kind: "motion",
      });
    }

    if (setId === "custom") {
      slides.push({
        id: "custom",
        name: `Custom ${customColor.toUpperCase()}`,
        group: "Custom color",
        background: customColor,
      });
    }
  });

  return slides;
}

function isFullscreenActive(): boolean {
  const doc = document as FullscreenDoc;
  return Boolean(document.fullscreenElement || doc.webkitFullscreenElement);
}

async function requestFullscreenSafe(): Promise<void> {
  const el = document.documentElement as FullscreenEl;
  try {
    if (el.requestFullscreen) {
      await el.requestFullscreen();
    } else if (el.webkitRequestFullscreen) {
      await el.webkitRequestFullscreen();
    }
  } catch {
    // The test still works without fullscreen mode.
  }
}

async function exitFullscreenSafe(): Promise<void> {
  if (!isFullscreenActive()) return;
  const doc = document as FullscreenDoc;
  try {
    if (document.exitFullscreen) {
      await document.exitFullscreen();
    } else if (doc.webkitExitFullscreen) {
      await doc.webkitExitFullscreen();
    }
  } catch {
    // Fullscreen may already be closed.
  }
}

function formatTime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function reportToText(r: Report): string {
  const lines: string[] = [
    "DEAD PIXEL TEST REPORT",
    `Generated: ${r.createdAt}`,
    `Duration: ${formatTime(r.durationSec)}`,
    "",
    `Screen: ${r.screen} (native about ${r.native}, pixel ratio ${r.dpr})`,
    `Viewport: ${r.viewport}`,
    `Refresh rate: ${r.refresh}`,
    `Screens inspected: ${r.viewed} of ${r.total}`,
    `Result: ${VERDICT_TEXT[r.verdict]}`,
    "",
  ];

  if (r.flagged.length > 0) {
    lines.push("Flagged screens:");
    r.flagged.forEach((name) => lines.push(`  - ${name}`));
    lines.push("");
  }

  if (r.markers.length > 0) {
    lines.push("Marked pixels (approximate device pixel position):");
    r.markers.forEach((m, i) => lines.push(`  ${i + 1}. x ${m.px}, y ${m.py} on ${m.slide}`));
    lines.push("");
  }

  if (r.flagged.length === 0 && r.markers.length === 0) {
    lines.push("No flagged screens or marked pixels.");
  }

  return lines.join("\n");
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export default function DeadPixelTest() {
  /* ---- refs ---- */
  const modeRef = useRef<Mode>("idle");
  const closeRef = useRef<() => void>(() => {});
  const fsSeenRef = useRef(false);
  const hideTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const refreshTimeoutRef = useRef<number | null>(null);
  const controlsRef = useRef(true);
  const markerIdRef = useRef(0);
  const lastPointerTypeRef = useRef("mouse");
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const swipedRef = useRef(false);
  const prevIndexRef = useRef(0);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);
  const reportRef = useRef<HTMLDivElement>(null);
  const refreshRafRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);

  /* ---- general state ---- */
  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<Mode>("idle");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [wakeActive, setWakeActive] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [displayInfo, setDisplayInfo] = useState<DisplayInfo | null>(null);
  const [refreshHz, setRefreshHz] = useState<number | null>(null);
  const [measuring, setMeasuring] = useState(false);

  /* ---- setup state ---- */
  const [enabledSets, setEnabledSets] = useState<SetId[]>(QUICK_SETS);
  const [customColor, setCustomColor] = useState("#ff5a1f");
  const [hexDraft, setHexDraft] = useState("#ff5a1f");
  const [autoPlay, setAutoPlay] = useState(false);
  const [intervalSec, setIntervalSec] = useState(3);
  const [autoHide, setAutoHide] = useState(true);
  const [keepAwake, setKeepAwake] = useState(true);

  /* ---- test state ---- */
  const [currentIndex, setCurrentIndex] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [markMode, setMarkMode] = useState(false);
  const [showMarkers, setShowMarkers] = useState(true);
  const [markers, setMarkers] = useState<Marker[]>([]);
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [visited, setVisited] = useState<Record<string, boolean>>({});
  const [motionSpeed, setMotionSpeed] = useState(2);
  const [report, setReport] = useState<Report | null>(null);
  const [history, setHistory] = useState<Report[]>([]);
  const [sessionElapsed, setSessionElapsed] = useState(0);

  /* ---- fixer state ---- */
  const [fixerAck, setFixerAck] = useState(false);
  const [fixerMode, setFixerMode] = useState<FixerMode>("noise");
  const [fixerSize, setFixerSize] = useState(160);
  const [fixerPos, setFixerPos] = useState<{ x: number; y: number } | null>(null);
  const [fixerRunning, setFixerRunning] = useState(true);
  const [fixerElapsed, setFixerElapsed] = useState(0);
  const [fixerPanelVisible, setFixerPanelVisible] = useState(true);

  /* ---- derived ---- */
  const slides = useMemo(
    () => buildSlides(enabledSets, customColor),
    [enabledSets, customColor]
  );
  const safeIndex = slides.length ? Math.min(currentIndex, slides.length - 1) : 0;
  const currentSlide: Slide | undefined = slides[safeIndex];
  const slideMarkers = currentSlide
    ? markers.filter((m) => m.slideId === currentSlide.id)
    : [];
  const visitedCount = slides.filter((s) => visited[s.id]).length;
  const flaggedCount = slides.filter((s) => flagged[s.id]).length;

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    controlsRef.current = controlsVisible;
  }, [controlsVisible]);

  /* ---------------------------------------------------------------------- */
  /*  Utilities                                                             */
  /* ---------------------------------------------------------------------- */

  const showToast = useCallback((message: string, ms = 1600) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), ms);
  }, []);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const revealControls = useCallback(() => {
    setControlsVisible(true);
    clearHideTimer();
    if (autoHide) {
      hideTimerRef.current = window.setTimeout(() => setControlsVisible(false), 3500);
    }
  }, [autoHide, clearHideTimer]);

  const toggleControls = useCallback(() => {
    if (controlsRef.current) {
      clearHideTimer();
      setControlsVisible(false);
      showToast("Controls hidden. Tap the screen or press H to show them.", 1800);
    } else {
      revealControls();
    }
  }, [clearHideTimer, revealControls, showToast]);

  const measureRefresh = useCallback(() => {
    if (refreshRafRef.current) cancelAnimationFrame(refreshRafRef.current);
    if (refreshTimeoutRef.current) window.clearTimeout(refreshTimeoutRef.current);
    setMeasuring(true);

    const deltas: number[] = [];
    let last = 0;
    let frames = 0;
    let finished = false;

    const finish = () => {
      if (finished) return;
      finished = true;
      if (refreshRafRef.current) {
        cancelAnimationFrame(refreshRafRef.current);
        refreshRafRef.current = null;
      }
      if (refreshTimeoutRef.current) {
        window.clearTimeout(refreshTimeoutRef.current);
        refreshTimeoutRef.current = null;
      }
      const usable = deltas.slice(5).sort((a, b) => a - b);
      const median = usable[Math.floor(usable.length / 2)];
      setRefreshHz(median ? Math.round(1000 / median) : null);
      setMeasuring(false);
    };

    const loop = (t: number) => {
      if (last) deltas.push(t - last);
      last = t;
      frames += 1;

      if (frames < 70) {
        refreshRafRef.current = requestAnimationFrame(loop);
      } else {
        finish();
      }
    };

    refreshRafRef.current = requestAnimationFrame(loop);
    refreshTimeoutRef.current = window.setTimeout(finish, 4000);
  }, []);

  /* ---------------------------------------------------------------------- */
  /*  Test navigation                                                       */
  /* ---------------------------------------------------------------------- */

  const nextColor = useCallback(() => {
    setCurrentIndex((c) => (slides.length ? (c + 1) % slides.length : 0));
  }, [slides.length]);

  const previousColor = useCallback(() => {
    setCurrentIndex((c) => (slides.length ? (c - 1 + slides.length) % slides.length : 0));
  }, [slides.length]);

  const goTo = useCallback(
    (index: number) => {
      if (!slides.length) return;
      setCurrentIndex(Math.min(slides.length - 1, Math.max(0, index)));
    },
    [slides.length]
  );

  const toggleFlag = useCallback(() => {
    if (!currentSlide) return;
    const id = currentSlide.id;
    const willFlag = !flagged[id];
    setFlagged((prev) => ({ ...prev, [id]: willFlag }));
    showToast(willFlag ? "Screen flagged as having an issue" : "Flag removed", 1100);
  }, [currentSlide, flagged, showToast]);

  const toggleMarkMode = useCallback(() => {
    const next = !markMode;
    setMarkMode(next);
    if (next) setShowMarkers(true);
    showToast(
      next
        ? "Mark mode on. Tap a suspect pixel to mark it. Tap a marker to remove it."
        : "Mark mode off",
      2000
    );
  }, [markMode, showToast]);

  const clearMarkers = useCallback(() => {
    if (!markers.length) {
      showToast("No markers to clear", 1100);
      return;
    }
    setMarkers([]);
    showToast("All markers cleared", 1200);
  }, [markers.length, showToast]);

  const toggleFullscreen = useCallback(async () => {
    if (isFullscreenActive()) {
      fsSeenRef.current = false;
      await exitFullscreenSafe();
    } else {
      await requestFullscreenSafe();
    }
  }, []);

  /* ---------------------------------------------------------------------- */
  /*  Start / stop                                                          */
  /* ---------------------------------------------------------------------- */

  const buildReport = useCallback((): Report => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = window.devicePixelRatio || 1;
    const viewed = slides.filter((s) => visited[s.id]).length;
    const flaggedNames = slides.filter((s) => flagged[s.id]).map((s) => `${s.group}: ${s.name}`);
    const reportMarkers = markers.map((m) => {
      const slide = slides.find((s) => s.id === m.slideId);
      return {
        slide: slide ? `${slide.group}: ${slide.name}` : "Unknown screen",
        px: Math.round(m.x * w * dpr),
        py: Math.round(m.y * h * dpr),
      };
    });

    let verdict: Verdict = "clean";
    if (flaggedNames.length > 0 || reportMarkers.length > 0) verdict = "issues";
    else if (viewed < slides.length) verdict = "incomplete";

    return {
      id: Date.now().toString(36),
      createdAt: new Date().toLocaleString(),
      durationSec: elapsedRef.current,
      viewed,
      total: slides.length,
      flagged: flaggedNames,
      markers: reportMarkers,
      screen: displayInfo?.screen ?? `${window.screen.width} × ${window.screen.height}`,
      native: displayInfo?.native ?? "unknown",
      viewport: `${w} × ${h}`,
      dpr: String(Math.round(dpr * 100) / 100),
      refresh: refreshHz ? `about ${refreshHz} Hz` : "not measured",
      verdict,
    };
  }, [slides, visited, flagged, markers, displayInfo, refreshHz]);

  const startTest = async () => {
    if (slides.length === 0) return;
    // Request fullscreen first so the browser still sees the click as a user gesture.
    const fullscreenPromise = requestFullscreenSafe();

    setCurrentIndex(0);
    prevIndexRef.current = 0;
    setMarkers([]);
    setFlagged({});
    setVisited({});
    setMarkMode(false);
    setShowMarkers(true);
    setPlaying(autoPlay);
    setSessionElapsed(0);
    elapsedRef.current = 0;
    setMode("test");
    revealControls();
    fsSeenRef.current = false;

    await fullscreenPromise;
  };

  const stopTest = useCallback(async () => {
    setReport(buildReport());
    clearHideTimer();
    setPlaying(false);
    setMarkMode(false);
    setMode("idle");
    fsSeenRef.current = false;
    await exitFullscreenSafe();
  }, [buildReport, clearHideTimer]);

  const startFixer = async () => {
    if (!fixerAck) return;
    const fullscreenPromise = requestFullscreenSafe();
    const half = fixerSize / 2;

    setFixerPos({
      x: Math.max(half, Math.min(window.innerWidth - half, window.innerWidth / 2)),
      y: Math.max(half, Math.min(window.innerHeight - half, window.innerHeight / 2)),
    });
    setFixerElapsed(0);
    setFixerRunning(true);
    setFixerPanelVisible(true);
    setMode("fixer");
    fsSeenRef.current = false;

    await fullscreenPromise;
  };

  const stopFixer = useCallback(async () => {
    setMode("idle");
    setFixerRunning(false);
    fsSeenRef.current = false;
    await exitFullscreenSafe();
  }, []);

  const closeActive = useCallback(() => {
    if (modeRef.current === "test") void stopTest();
    else if (modeRef.current === "fixer") void stopFixer();
  }, [stopTest, stopFixer]);

  useEffect(() => {
    closeRef.current = closeActive;
  }, [closeActive]);

  /* ---------------------------------------------------------------------- */
  /*  Effects                                                               */
  /* ---------------------------------------------------------------------- */

  // Mounted flag (portal needs document), display info and first refresh probe.
  useEffect(() => {
    setMounted(true);

    const readInfo = () => {
      const dpr = window.devicePixelRatio || 1;
      setDisplayInfo({
        screen: `${window.screen.width} × ${window.screen.height}`,
        native: `${Math.round(window.screen.width * dpr)} × ${Math.round(
          window.screen.height * dpr
        )}`,
        viewport: `${window.innerWidth} × ${window.innerHeight}`,
        dpr: `${Math.round(dpr * 100) / 100}x`,
        depth: `${window.screen.colorDepth}-bit`,
      });
    };

    readInfo();
    window.addEventListener("resize", readInfo);
    measureRefresh();

    return () => {
      window.removeEventListener("resize", readInfo);
      if (refreshRafRef.current) cancelAnimationFrame(refreshRafRef.current);
      if (refreshTimeoutRef.current) window.clearTimeout(refreshTimeoutRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [measureRefresh]);

  // Keep the hex draft in sync when the color changes from a picker or preset.
  useEffect(() => {
    setHexDraft(customColor);
  }, [customColor]);

  // Load report history.
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Report[];
        if (Array.isArray(parsed)) setHistory(parsed.slice(0, MAX_HISTORY));
      }
    } catch {
      // Storage may be unavailable.
    }
  }, []);

  // Persist the newest report.
  useEffect(() => {
    if (!report) return;
    setHistory((prev) => {
      if (prev[0]?.id === report.id) return prev;
      const next = [report, ...prev].slice(0, MAX_HISTORY);
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Storage may be full or blocked.
      }
      return next;
    });
  }, [report]);

  // Fullscreen change handling.
  useEffect(() => {
    const handleChange = () => {
      const active = isFullscreenActive();
      setIsFullscreen(active);

      if (active) {
        fsSeenRef.current = true;
      } else if (fsSeenRef.current && modeRef.current !== "idle") {
        // The person left fullscreen (for example with Esc): end the session.
        fsSeenRef.current = false;
        closeRef.current();
      }
    };

    document.addEventListener("fullscreenchange", handleChange);
    document.addEventListener("webkitfullscreenchange", handleChange);

    return () => {
      document.removeEventListener("fullscreenchange", handleChange);
      document.removeEventListener("webkitfullscreenchange", handleChange);
    };
  }, []);

  // Lock page scroll during a session.
  useEffect(() => {
    if (mode === "idle") return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [mode]);

  // Keep the screen awake during a session.
  useEffect(() => {
    if (mode === "idle" || !keepAwake) {
      setWakeActive(false);
      return;
    }

    let sentinel: WakeLockSentinelLike | null = null;
    let cancelled = false;

    const acquire = async () => {
      try {
        const nav = navigator as NavigatorWithWakeLock;
        if (!nav.wakeLock) return;
        const lock = await nav.wakeLock.request("screen");
        if (cancelled) {
          void lock.release().catch(() => undefined);
          return;
        }
        sentinel = lock;
        setWakeActive(true);
      } catch {
        if (!cancelled) setWakeActive(false);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") void acquire();
    };

    void acquire();
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      if (sentinel) void sentinel.release().catch(() => undefined);
      setWakeActive(false);
    };
  }, [mode, keepAwake]);

  // Track which screens were viewed.
  useEffect(() => {
    if (mode !== "test" || !currentSlide) return;
    const id = currentSlide.id;
    setVisited((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
  }, [mode, currentSlide]);

  // Session timer.
  useEffect(() => {
    if (mode !== "test") {
      elapsedRef.current = 0;
      setSessionElapsed(0);
      return;
    }
    const start = Date.now();
    elapsedRef.current = 0;
    setSessionElapsed(0);
    const id = window.setInterval(() => {
      const sec = Math.floor((Date.now() - start) / 1000);
      elapsedRef.current = sec;
      setSessionElapsed(sec);
    }, 1000);
    return () => window.clearInterval(id);
  }, [mode]);

  // Show a small label when controls are hidden and the screen changes.
  useEffect(() => {
    if (mode !== "test") return;
    if (prevIndexRef.current === safeIndex) return;
    prevIndexRef.current = safeIndex;
    if (!controlsVisible && currentSlide) {
      showToast(`${safeIndex + 1} of ${slides.length}: ${currentSlide.name}`, 1100);
    }
  }, [mode, safeIndex, controlsVisible, currentSlide, slides.length, showToast]);

  // Auto-play.
  useEffect(() => {
    if (mode !== "test" || !playing || slides.length < 2) return;
    const id = window.setTimeout(nextColor, intervalSec * 1000);
    return () => window.clearTimeout(id);
  }, [mode, playing, intervalSec, slides.length, safeIndex, nextColor]);

  // Keyboard controls.
  useEffect(() => {
    if (mode === "idle") return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement
      ) {
        return;
      }

      const key = event.key.toLowerCase();

      const releaseFocus = () => {
        if (document.activeElement instanceof HTMLButtonElement) {
          document.activeElement.blur();
        }
      };

      if (key === "escape") {
        closeRef.current();
        return;
      }

      if (mode === "test") {
        if (key === "arrowright" || key === " ") {
          event.preventDefault();
          releaseFocus();
          nextColor();
        } else if (key === "arrowleft") {
          event.preventDefault();
          previousColor();
        } else if (key === "h") {
          toggleControls();
        } else if (key === "f") {
          void toggleFullscreen();
        } else if (key === "p") {
          setPlaying((p) => !p);
        } else if (key === "m") {
          toggleMarkMode();
        } else if (key === "x") {
          toggleFlag();
        } else if (/^[1-9]$/.test(key)) {
          const index = Number(key) - 1;
          if (index < slides.length) setCurrentIndex(index);
        }
        return;
      }

      // Fixer mode
      if (key === " ") {
        event.preventDefault();
        releaseFocus();
        setFixerRunning((r) => !r);
      } else if (key === "h") {
        setFixerPanelVisible((v) => !v);
      } else if (key === "f") {
        void toggleFullscreen();
      } else if (key.startsWith("arrow")) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        const half = fixerSize / 2;
        setFixerPos((pos) => {
          if (!pos) return pos;
          const dx = key === "arrowright" ? step : key === "arrowleft" ? -step : 0;
          const dy = key === "arrowdown" ? step : key === "arrowup" ? -step : 0;
          return {
            x: Math.max(half, Math.min(window.innerWidth - half, pos.x + dx)),
            y: Math.max(half, Math.min(window.innerHeight - half, pos.y + dy)),
          };
        });
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    mode,
    slides.length,
    nextColor,
    previousColor,
    toggleControls,
    toggleFullscreen,
    toggleMarkMode,
    toggleFlag,
    fixerSize,
  ]);

  // Stuck pixel fixer drawing loop.
  useEffect(() => {
    if (mode !== "fixer") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    if (!fixerRunning) {
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return;
    }

    let raf = 0;
    let lastSwap = 0;
    let colorIndex = 0;
    const image = ctx.createImageData(canvas.width, canvas.height);
    const data32 = new Uint32Array(image.data.buffer);

    const draw = (time: number) => {
      if (fixerMode === "noise") {
        for (let i = 0; i < data32.length; i += 1) {
          data32[i] = 0xff000000 | ((Math.random() * 0xffffff) | 0);
        }
        ctx.putImageData(image, 0, 0);
      } else if (time - lastSwap > 70) {
        lastSwap = time;
        colorIndex = (colorIndex + 1) % CYCLE_COLORS.length;
        ctx.fillStyle = CYCLE_COLORS[colorIndex];
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [mode, fixerRunning, fixerMode]);

  // Stuck pixel fixer timer.
  useEffect(() => {
    if (mode !== "fixer" || !fixerRunning) return;
    const id = window.setInterval(() => setFixerElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [mode, fixerRunning]);

  useEffect(() => {
    if (mode === "fixer" && fixerElapsed === FIXER_TARGET_SECONDS) {
      showToast("10 minutes complete. Pause and check your pixel.", 4000);
    }
  }, [mode, fixerElapsed, showToast]);

  // Scroll to the report after a test ends.
  useEffect(() => {
    if (report && modeRef.current === "idle") {
      requestAnimationFrame(() =>
        reportRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
      );
    }
  }, [report]);

  /* ---------------------------------------------------------------------- */
  /*  Setup handlers                                                        */
  /* ---------------------------------------------------------------------- */

  const toggleSet = (id: SetId) => {
    setEnabledSets((prev) => {
      if (prev.includes(id)) {
        return prev.length === 1 ? prev : prev.filter((s) => s !== id);
      }
      return [...prev, id];
    });
  };

  const copyReport = async () => {
    if (!report) return;
    try {
      await navigator.clipboard.writeText(reportToText(report));
      showToast("Report copied to clipboard");
    } catch {
      showToast("Copy failed. Use Download instead.");
    }
  };

  const downloadReport = () => {
    if (!report) return;
    const blob = new Blob([reportToText(report)], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "dead-pixel-test-report.txt";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const downloadJson = () => {
    if (!report) return;
    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "dead-pixel-test-report.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const clearHistory = () => {
    setHistory([]);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
    showToast("Report history cleared");
  };

  /* ---------------------------------------------------------------------- */
  /*  Test screen handlers                                                  */
  /* ---------------------------------------------------------------------- */

  const handleScreenPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    lastPointerTypeRef.current = event.pointerType;
  };

  const handleScreenPointerMove = () => {
    if (autoHide) revealControls();
  };

  const handleScreenClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;

    if (swipedRef.current) {
      swipedRef.current = false;
      return;
    }

    if (markMode && currentSlide) {
      const rect = event.currentTarget.getBoundingClientRect();
      const x = (event.clientX - rect.left) / rect.width;
      const y = (event.clientY - rect.top) / rect.height;
      const near = slideMarkers.find(
        (m) => Math.hypot((m.x - x) * rect.width, (m.y - y) * rect.height) < 16
      );

      if (near) {
        setMarkers((prev) => prev.filter((m) => m.id !== near.id));
        showToast("Marker removed", 900);
      } else if (markers.length >= MAX_MARKERS) {
        showToast("Marker limit reached", 1200);
      } else {
        markerIdRef.current += 1;
        const id = markerIdRef.current;
        setMarkers((prev) => [...prev, { id, x, y, slideId: currentSlide.id }]);
        showToast("Marker placed", 900);
      }
      return;
    }

    if (lastPointerTypeRef.current !== "mouse") toggleControls();
  };

  const handleTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    const touch = event.touches[0];
    touchStartRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  };

  const handleTouchEnd = (event: ReactTouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    const touch = event.changedTouches[0];
    touchStartRef.current = null;
    if (!start || !touch || markMode) return;

    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;

    if (Math.abs(dx) > 60 && Math.abs(dy) < 60) {
      swipedRef.current = true;
      window.setTimeout(() => {
        swipedRef.current = false;
      }, 350);
      if (dx < 0) nextColor();
      else previousColor();
    }
  };

  /* ---------------------------------------------------------------------- */
  /*  Fixer handlers                                                        */
  /* ---------------------------------------------------------------------- */

  const moveFixer = (x: number, y: number) => {
    const half = fixerSize / 2;
    setFixerPos({
      x: Math.max(half, Math.min(window.innerWidth - half, x)),
      y: Math.max(half, Math.min(window.innerHeight - half, y)),
    });
  };

  const handleFixerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    draggingRef.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    moveFixer(event.clientX, event.clientY);
  };

  const handleFixerPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingRef.current) moveFixer(event.clientX, event.clientY);
  };

  const handleFixerPointerUp = () => {
    draggingRef.current = false;
  };

  /* ---------------------------------------------------------------------- */
  /*  Render helpers                                                        */
  /* ---------------------------------------------------------------------- */

  const renderSwitch = (
    label: string,
    hint: string,
    checked: boolean,
    onChange: (value: boolean) => void
  ) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="dpt-switch-row"
      onClick={() => onChange(!checked)}
    >
      <span className="dpt-switch-text">
        <strong>{label}</strong>
        <span>{hint}</span>
      </span>
      <span className={`dpt-switch-track ${checked ? "on" : ""}`}>
        <span className="dpt-switch-thumb" />
      </span>
    </button>
  );

  const infoItems = [
    { label: "Screen size", value: displayInfo?.screen ?? "..." },
    { label: "Native resolution", value: displayInfo?.native ?? "..." },
    { label: "Browser viewport", value: displayInfo?.viewport ?? "..." },
    { label: "Pixel ratio", value: displayInfo?.dpr ?? "..." },
    { label: "Color depth", value: displayInfo?.depth ?? "..." },
    {
      label: "Refresh rate",
      value: measuring ? "Measuring..." : refreshHz ? `about ${refreshHz} Hz` : "Unknown",
    },
  ];

  /* ---------------------------------------------------------------------- */
  /*  Overlays                                                              */
  /* ---------------------------------------------------------------------- */

  const toastNode = toast ? (
    <div className="dpt-toast" role="status" aria-live="polite">
      {toast}
    </div>
  ) : null;

  const testOverlay =
    mode === "test" && currentSlide ? (
      <div
        className="dpt-test-screen"
        style={{
          background: currentSlide.background,
          cursor: markMode ? "crosshair" : autoHide && !controlsVisible ? "none" : "default",
        }}
        onPointerDown={handleScreenPointerDown}
        onPointerMove={handleScreenPointerMove}
        onClick={handleScreenClick}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {currentSlide.kind === "motion" && (
          <div className="dpt-motion-layer" aria-hidden="true">
            {MOTION_ROWS.map((row, i) => (
              <div className="dpt-motion-row" key={i}>
                <span
                  className="dpt-motion-bar"
                  style={{
                    background: row.color,
                    width: row.width,
                    animationDuration: `${MOTION_DURATIONS[motionSpeed] * row.factor}s`,
                  }}
                />
              </div>
            ))}
          </div>
        )}

        {(showMarkers || markMode) &&
          slideMarkers.map((m, i) => (
            <span
              key={m.id}
              className="dpt-marker"
              style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }}
            >
              <span className="dpt-marker-num">{i + 1}</span>
            </span>
          ))}

        {toastNode}

        {controlsVisible && (
          <>
            <div className="dpt-top-chip" onPointerDown={(e) => e.stopPropagation()}>
              <span className="dpt-live-badge">
                <span className="dpt-live-dot" /> Live
              </span>
              <span className="dpt-chip-group">{currentSlide.group}</span>
              <strong>{currentSlide.name}</strong>
              {flagged[currentSlide.id] && <span className="dpt-chip-flag">Flagged</span>}
              {markMode && <span className="dpt-chip-mark">Mark mode</span>}
              {isFullscreen && <span className="dpt-chip-soft">Fullscreen</span>}
              {wakeActive && <span className="dpt-chip-soft">Awake</span>}
            </div>

            <button
              type="button"
              className="dpt-close-btn"
              onClick={() => void stopTest()}
              onPointerDown={(e) => e.stopPropagation()}
              aria-label="End test"
              title="End test (Esc)"
            >
              ✕
            </button>

            <div className="dpt-panel" onPointerDown={(e) => e.stopPropagation()}>
              {playing && slides.length > 1 && (
                <div className="dpt-countdown" key={safeIndex}>
                  <span style={{ animationDuration: `${intervalSec}s` }} />
                </div>
              )}

              <div className="dpt-scrubber" role="tablist" aria-label="Screens">
                {slides.map((s, i) => (
                  <button
                    key={s.id}
                    type="button"
                    role="tab"
                    aria-selected={i === safeIndex}
                    aria-label={`${i + 1}: ${s.name}`}
                    title={`${i + 1}. ${s.group} — ${s.name}`}
                    className={`dpt-scrub-dot ${i === safeIndex ? "active" : ""} ${
                      flagged[s.id] ? "flagged" : ""
                    }`}
                    style={{ background: s.background }}
                    onClick={() => goTo(i)}
                  />
                ))}
              </div>

              <div className="dpt-panel-progress">
                <span>
                  Screen {safeIndex + 1} of {slides.length} · {visitedCount} seen ·{" "}
                  {formatTime(sessionElapsed)}
                </span>
                <div className="dpt-progress-track">
                  <div
                    className="dpt-progress-fill"
                    style={{ width: `${((safeIndex + 1) / slides.length) * 100}%` }}
                  />
                </div>
              </div>

              <div className="dpt-panel-actions">
                <button type="button" onClick={previousColor}>
                  ← Previous
                </button>
                <button
                  type="button"
                  className={playing ? "active" : ""}
                  aria-pressed={playing}
                  onClick={() => setPlaying((p) => !p)}
                >
                  {playing ? "Pause" : "Auto-play"}
                </button>
                <button type="button" onClick={nextColor}>
                  Next →
                </button>
              </div>

              <div className="dpt-panel-actions secondary">
                <button
                  type="button"
                  className={flagged[currentSlide.id] ? "active" : ""}
                  aria-pressed={Boolean(flagged[currentSlide.id])}
                  onClick={toggleFlag}
                >
                  {flagged[currentSlide.id] ? "Flagged" : "Flag issue"}
                </button>
                <button
                  type="button"
                  className={markMode ? "active" : ""}
                  aria-pressed={markMode}
                  onClick={toggleMarkMode}
                >
                  Mark pixel
                </button>
                <button
                  type="button"
                  className={showMarkers ? "active" : ""}
                  aria-pressed={showMarkers}
                  onClick={() => setShowMarkers((v) => !v)}
                >
                  Markers ({slideMarkers.length})
                </button>
                <button type="button" onClick={clearMarkers}>
                  Clear markers
                </button>
                <button type="button" onClick={() => void toggleFullscreen()}>
                  {isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                </button>
                <button type="button" onClick={toggleControls}>
                  Hide controls
                </button>
              </div>

              <div className="dpt-panel-meta">
                <label>
                  Auto-play every
                  <select
                    value={intervalSec}
                    onChange={(e) => {
                      setIntervalSec(Number(e.target.value));
                      e.currentTarget.blur();
                    }}
                  >
                    {[1, 2, 3, 5, 10].map((s) => (
                      <option key={s} value={s}>
                        {s} sec
                      </option>
                    ))}
                  </select>
                </label>

                {currentSlide.kind === "motion" && (
                  <label>
                    Bar speed
                    <select
                      value={motionSpeed}
                      onChange={(e) => {
                        setMotionSpeed(Number(e.target.value));
                        e.currentTarget.blur();
                      }}
                    >
                      <option value={1}>Slow</option>
                      <option value={2}>Medium</option>
                      <option value={3}>Fast</option>
                    </select>
                  </label>
                )}
              </div>

              <p className="dpt-keyboard-hint">
                Left and Right arrows or Space: change screen. H: hide controls. X: flag. M: mark
                pixel. P: auto-play. F: fullscreen. 1 to 9: jump. Esc: end.
              </p>
            </div>
          </>
        )}
      </div>
    ) : null;

  const fixerProgress = Math.min(100, (fixerElapsed / FIXER_TARGET_SECONDS) * 100);

  const fixerOverlay =
    mode === "fixer" ? (
      <div
        className="dpt-fixer-screen"
        onPointerDown={handleFixerPointerDown}
        onPointerMove={handleFixerPointerMove}
        onPointerUp={handleFixerPointerUp}
        onPointerCancel={handleFixerPointerUp}
      >
        {fixerPos && (
          <canvas
            ref={canvasRef}
            className="dpt-fixer-canvas"
            width={fixerSize}
            height={fixerSize}
            style={{
              left: fixerPos.x - fixerSize / 2,
              top: fixerPos.y - fixerSize / 2,
              width: fixerSize,
              height: fixerSize,
            }}
          />
        )}

        {toastNode}

        {fixerPanelVisible && (
          <>
            {fixerElapsed < 8 && (
              <p className="dpt-fixer-hint">
                Tap or drag to move the flashing square over the stuck pixel.
              </p>
            )}

            <button
              type="button"
              className="dpt-close-btn"
              onClick={() => void stopFixer()}
              onPointerDown={(e) => e.stopPropagation()}
              aria-label="Close pixel fixer"
              title="Close (Esc)"
            >
              ✕
            </button>

            <div className="dpt-panel" onPointerDown={(e) => e.stopPropagation()}>
              <div className="dpt-panel-progress">
                <span>
                  Running time {formatTime(fixerElapsed)} of {formatTime(FIXER_TARGET_SECONDS)}
                </span>
                <div className="dpt-progress-track">
                  <div className="dpt-progress-fill" style={{ width: `${fixerProgress}%` }} />
                </div>
              </div>

              <div className="dpt-panel-actions">
                <button
                  type="button"
                  className={fixerRunning ? "active" : ""}
                  onClick={() => setFixerRunning((r) => !r)}
                >
                  {fixerRunning ? "Pause" : "Resume"}
                </button>
                <button
                  type="button"
                  className={fixerMode === "noise" ? "active" : ""}
                  aria-pressed={fixerMode === "noise"}
                  onClick={() => setFixerMode("noise")}
                >
                  Color noise
                </button>
                <button
                  type="button"
                  className={fixerMode === "cycle" ? "active" : ""}
                  aria-pressed={fixerMode === "cycle"}
                  onClick={() => setFixerMode("cycle")}
                >
                  Color cycle
                </button>
                <button type="button" onClick={() => setFixerElapsed(0)}>
                  Reset timer
                </button>
                <button type="button" onClick={() => void toggleFullscreen()}>
                  {isFullscreen ? "Exit fullscreen" : "Fullscreen"}
                </button>
                <button type="button" onClick={() => setFixerPanelVisible(false)}>
                  Hide controls
                </button>
              </div>

              <div className="dpt-panel-meta">
                <label>
                  Square size
                  <select
                    value={fixerSize}
                    onChange={(e) => {
                      setFixerSize(Number(e.target.value));
                      e.currentTarget.blur();
                    }}
                  >
                    {[80, 120, 160, 240, 320].map((s) => (
                      <option key={s} value={s}>
                        {s} px
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <p className="dpt-keyboard-hint">
                Arrow keys nudge the square 1 px (hold Shift for 10 px). Space: pause. H: hide
                controls. F: fullscreen. Esc: close.
              </p>
            </div>
          </>
        )}

        {!fixerPanelVisible && (
          <button
            type="button"
            className="dpt-show-fixer-controls"
            onClick={() => setFixerPanelVisible(true)}
            onPointerDown={(e) => e.stopPropagation()}
          >
            Show controls
          </button>
        )}
      </div>
    ) : null;

  /* ---------------------------------------------------------------------- */
  /*  Page                                                                  */
  /* ---------------------------------------------------------------------- */

  return (
    <div className="dpt-tool">
      <style>{`
        .dpt-tool {
          display: flex;
          flex-direction: column;
          gap: 18px;
          width: 100%;
          max-width: 940px;
          margin: 0 auto;
          color: #20242c;
        }

        .dpt-card {
          padding: 26px 28px;
          background: #ffffff;
          border: 1px solid #e7e9ee;
          border-radius: 18px;
          box-shadow: 0 1px 2px rgba(20, 24, 32, 0.04);
        }

        .dpt-hero {
          padding: 42px 28px 30px;
          text-align: center;
          background: radial-gradient(
              ellipse at 50% -20%,
              rgba(255, 90, 31, 0.16),
              transparent 65%
            ),
            #ffffff;
        }

        .dpt-hero-icon {
          display: grid;
          place-items: center;
          width: 64px;
          height: 64px;
          margin: 0 auto 18px;
          border-radius: 18px;
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          color: #ffffff;
          font-size: 32px;
          box-shadow: 0 12px 28px rgba(230, 74, 20, 0.32);
        }

        .dpt-tool h2 {
          margin: 0 0 10px;
          font-size: clamp(25px, 4vw, 34px);
          line-height: 1.18;
          letter-spacing: -0.5px;
        }

        .dpt-tool h3 {
          margin: 0;
          font-size: 18px;
          letter-spacing: -0.2px;
        }

        .dpt-tool h4 {
          margin: 0 0 8px;
          font-size: 14px;
        }

        .dpt-hero-description {
          max-width: 660px;
          margin: 0 auto;
          color: #5f6877;
          font-size: 15px;
          line-height: 1.7;
        }

        .dpt-hero-actions {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: center;
          gap: 10px;
          margin-top: 26px;
        }

        .dpt-hero-stats {
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 8px 22px;
          margin-top: 22px;
          color: #7a8190;
          font-size: 12.5px;
        }

        .dpt-hero-stats strong {
          color: #e64a14;
        }

        .dpt-btn-primary {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          padding: 14px 26px;
          border: 0;
          border-radius: 11px;
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          color: #ffffff;
          font-size: 15px;
          font-weight: 700;
          cursor: pointer;
          box-shadow: 0 8px 20px rgba(230, 74, 20, 0.28);
          transition: transform 0.15s, box-shadow 0.15s, filter 0.15s;
        }

        .dpt-btn-primary:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 12px 26px rgba(230, 74, 20, 0.34);
          filter: brightness(1.04);
        }

        .dpt-btn-primary:disabled {
          background: #d9dce3;
          box-shadow: none;
          cursor: not-allowed;
        }

        .dpt-btn-primary.small {
          padding: 11px 20px;
          font-size: 14px;
        }

        .dpt-btn-ghost {
          padding: 13px 18px;
          border: 1px solid #e0e3ea;
          border-radius: 11px;
          background: #ffffff;
          color: #3a4150;
          font-size: 14px;
          font-weight: 600;
          cursor: pointer;
          transition: border-color 0.15s, color 0.15s, background 0.15s;
        }

        .dpt-btn-ghost:hover {
          border-color: #ff5a1f;
          color: #e64a14;
          background: #fff7f3;
        }

        .dpt-btn-link {
          padding: 6px 10px;
          border: 0;
          border-radius: 8px;
          background: transparent;
          color: #e64a14;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
        }

        .dpt-btn-link:hover:not(:disabled) {
          background: #fff0e9;
        }

        .dpt-btn-link:disabled {
          color: #a3a9b5;
          cursor: default;
        }

        .dpt-tool button:focus-visible,
        .dpt-tool input:focus-visible,
        .dpt-tool select:focus-visible {
          outline: 3px solid rgba(255, 90, 31, 0.45);
          outline-offset: 2px;
        }

        .dpt-section-head {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          margin-bottom: 16px;
        }

        .dpt-section-sub {
          color: #8a909c;
          font-size: 13px;
        }

        .dpt-body-text {
          margin: 0 0 14px;
          color: #5f6877;
          font-size: 14px;
          line-height: 1.7;
        }

        .dpt-small-note {
          margin: 12px 0 0;
          color: #8a909c;
          font-size: 12px;
          line-height: 1.6;
        }

        /* ---- test set cards ---- */
        .dpt-set-grid {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 12px;
        }

        .dpt-set-card {
          position: relative;
          display: flex;
          flex-direction: column;
          gap: 12px;
          padding: 14px;
          border: 1.5px solid #e7e9ee;
          border-radius: 14px;
          background: #ffffff;
          color: inherit;
          text-align: left;
          cursor: pointer;
          transition: border-color 0.15s, background 0.15s, transform 0.15s;
        }

        .dpt-set-card:hover {
          border-color: #ffb89d;
          transform: translateY(-1px);
        }

        .dpt-set-card.active {
          border-color: #ff5a1f;
          background: #fff8f4;
        }

        .dpt-set-preview {
          display: block;
          height: 38px;
          border: 1px solid rgba(0, 0, 0, 0.08);
          border-radius: 8px;
        }

        .dpt-set-body {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .dpt-set-body strong {
          font-size: 14px;
        }

        .dpt-set-body span {
          color: #687080;
          font-size: 12.5px;
          line-height: 1.55;
        }

        .dpt-set-body em {
          color: #e64a14;
          font-size: 12px;
          font-style: normal;
          font-weight: 700;
        }

        .dpt-set-check {
          position: absolute;
          top: 10px;
          right: 10px;
          display: grid;
          place-items: center;
          width: 22px;
          height: 22px;
          border-radius: 50%;
          background: #ff5a1f;
          color: #ffffff;
          font-size: 13px;
          font-weight: 800;
          opacity: 0;
          transform: scale(0.7);
          transition: opacity 0.15s, transform 0.15s;
        }

        .dpt-set-card.active .dpt-set-check {
          opacity: 1;
          transform: scale(1);
        }

        .dpt-custom-row {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 12px;
          margin-top: 16px;
          padding: 14px 16px;
          border-radius: 12px;
          background: #f7f8fa;
        }

        .dpt-custom-row label {
          font-size: 13px;
          font-weight: 700;
        }

        .dpt-custom-row input[type="color"] {
          width: 44px;
          height: 36px;
          padding: 2px;
          border: 1px solid #d9dce3;
          border-radius: 8px;
          background: #ffffff;
          cursor: pointer;
        }

        .dpt-hex-input {
          width: 110px;
          padding: 8px 10px;
          border: 1px solid #d9dce3;
          border-radius: 8px;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 13px;
        }

        .dpt-hex-input:focus {
          border-color: #ff5a1f;
          outline: none;
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.18);
        }

        .dpt-preset-row {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }

        .dpt-preset-swatch {
          width: 24px;
          height: 24px;
          padding: 0;
          border: 1px solid rgba(0, 0, 0, 0.15);
          border-radius: 7px;
          cursor: pointer;
          transition: transform 0.12s, box-shadow 0.12s;
        }

        .dpt-preset-swatch:hover {
          transform: scale(1.1);
        }

        .dpt-preset-swatch.active {
          box-shadow: 0 0 0 2px #ffffff, 0 0 0 4px #ff5a1f;
        }

        /* ---- switches ---- */
        .dpt-switch-list {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .dpt-switch-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          width: 100%;
          padding: 14px 16px;
          border: 1px solid #e7e9ee;
          border-radius: 12px;
          background: #ffffff;
          color: inherit;
          text-align: left;
          cursor: pointer;
        }

        .dpt-switch-row:hover {
          background: #fafbfc;
        }

        .dpt-switch-text {
          display: flex;
          flex-direction: column;
          gap: 3px;
        }

        .dpt-switch-text strong {
          font-size: 14px;
        }

        .dpt-switch-text span {
          color: #687080;
          font-size: 12.5px;
          line-height: 1.5;
        }

        .dpt-switch-track {
          position: relative;
          flex-shrink: 0;
          width: 44px;
          height: 25px;
          border-radius: 999px;
          background: #d3d7df;
          transition: background 0.2s;
        }

        .dpt-switch-track.on {
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
        }

        .dpt-switch-thumb {
          position: absolute;
          top: 3px;
          left: 3px;
          width: 19px;
          height: 19px;
          border-radius: 50%;
          background: #ffffff;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
          transition: transform 0.2s;
        }

        .dpt-switch-track.on .dpt-switch-thumb {
          transform: translateX(19px);
        }

        .dpt-segmented {
          display: inline-flex;
          align-self: flex-start;
          padding: 4px;
          gap: 4px;
          border-radius: 11px;
          background: #f1f3f6;
        }

        .dpt-segmented button {
          padding: 8px 16px;
          border: 0;
          border-radius: 8px;
          background: transparent;
          color: #5f6877;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
        }

        .dpt-segmented button.active {
          background: #ffffff;
          color: #e64a14;
          box-shadow: 0 1px 3px rgba(20, 24, 32, 0.12);
        }

        /* ---- display info ---- */
        .dpt-info-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 12px;
        }

        .dpt-info-item {
          display: flex;
          flex-direction: column;
          gap: 5px;
          padding: 14px 16px;
          border-radius: 12px;
          background: #f7f8fa;
        }

        .dpt-info-item span {
          color: #7a8190;
          font-size: 12px;
        }

        .dpt-info-item strong {
          font-size: 15px;
          word-break: break-word;
        }

        /* ---- report ---- */
        .dpt-verdict {
          padding: 6px 12px;
          border-radius: 999px;
          font-size: 12.5px;
          font-weight: 800;
        }

        .dpt-verdict.clean {
          background: #e6f7ec;
          color: #1b7a3f;
        }

        .dpt-verdict.issues {
          background: #ffeae0;
          color: #d03f0c;
        }

        .dpt-verdict.incomplete {
          background: #fff4d6;
          color: #8a6100;
        }

        .dpt-verdict.mini {
          padding: 2px 8px;
          font-size: 11px;
          font-style: normal;
        }

        .dpt-report-block {
          margin-top: 16px;
        }

        .dpt-report-block ul,
        .dpt-plain-list {
          margin: 0;
          padding-left: 20px;
          color: #4a5160;
          font-size: 13.5px;
          line-height: 1.85;
        }

        .dpt-report-ok,
        .dpt-report-warn {
          margin: 16px 0 0;
          padding: 12px 14px;
          border-radius: 10px;
          font-size: 13.5px;
          line-height: 1.6;
        }

        .dpt-report-ok {
          background: #e6f7ec;
          color: #1b6a39;
        }

        .dpt-report-warn {
          background: #fff4d6;
          color: #7a5600;
        }

        .dpt-report-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          margin-top: 20px;
        }

        .dpt-history-list {
          display: flex;
          flex-direction: column;
          gap: 8px;
          margin: 0;
          padding: 0;
          list-style: none;
        }

        .dpt-history-list button {
          display: flex;
          flex-direction: column;
          gap: 4px;
          width: 100%;
          padding: 12px 14px;
          border: 1px solid #e7e9ee;
          border-radius: 12px;
          background: #ffffff;
          color: inherit;
          text-align: left;
          cursor: pointer;
          transition: border-color 0.15s, background 0.15s;
        }

        .dpt-history-list button:hover {
          border-color: #ffb89d;
          background: #fff8f4;
        }

        .dpt-history-main {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px;
          font-size: 13.5px;
        }

        .dpt-history-sub {
          color: #7a8190;
          font-size: 12px;
        }

        /* ---- fixer setup ---- */
        .dpt-warning-box {
          display: flex;
          flex-direction: column;
          gap: 4px;
          margin-bottom: 14px;
          padding: 14px 16px;
          border: 1px solid #ffd2bf;
          border-radius: 12px;
          background: #fff4ee;
          color: #8a3510;
          font-size: 13px;
          line-height: 1.6;
        }

        .dpt-ack-row {
          display: flex;
          align-items: center;
          gap: 10px;
          margin-bottom: 16px;
          font-size: 13.5px;
          cursor: pointer;
        }

        .dpt-ack-row input {
          width: 18px;
          height: 18px;
          accent-color: #ff5a1f;
        }

        .dpt-fixer-options {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 16px;
          margin-bottom: 18px;
        }

        .dpt-select-row {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          font-size: 13px;
          font-weight: 700;
        }

        .dpt-select-row select {
          padding: 8px 10px;
          border: 1px solid #d9dce3;
          border-radius: 8px;
          background: #ffffff;
          font-size: 13px;
        }

        /* ---- guide ---- */
        .dpt-steps {
          margin: 0;
          padding-left: 22px;
          color: #4a5160;
          font-size: 14px;
          line-height: 1.9;
        }

        .dpt-defect-grid {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 12px;
        }

        .dpt-defect {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 14px 16px;
          border-left: 3px solid #ff5a1f;
          border-radius: 4px 12px 12px 4px;
          background: #f7f8fa;
        }

        .dpt-defect strong {
          font-size: 14px;
        }

        .dpt-defect span {
          color: #626b79;
          font-size: 13px;
          line-height: 1.6;
        }

        .dpt-shortcut-grid {
          display: grid;
          grid-template-columns: repeat(2, 1fr);
          gap: 10px 20px;
        }

        .dpt-shortcut {
          display: flex;
          align-items: center;
          gap: 12px;
          font-size: 13px;
          color: #4a5160;
        }

        .dpt-tool kbd {
          flex-shrink: 0;
          min-width: 70px;
          padding: 5px 9px;
          border: 1px solid #d9dce3;
          border-bottom-width: 2px;
          border-radius: 7px;
          background: #ffffff;
          color: #20242c;
          font-family: inherit;
          font-size: 12px;
          font-weight: 700;
          text-align: center;
        }

        /* ---- faq ---- */
        .dpt-faq-list {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .dpt-faq-list details {
          border: 1px solid #e7e9ee;
          border-radius: 12px;
          background: #ffffff;
          overflow: hidden;
        }

        .dpt-faq-list summary {
          padding: 14px 16px;
          font-size: 14px;
          font-weight: 700;
          cursor: pointer;
          list-style: none;
        }

        .dpt-faq-list summary::-webkit-details-marker {
          display: none;
        }

        .dpt-faq-list summary::after {
          content: "+";
          float: right;
          color: #e64a14;
          font-weight: 800;
        }

        .dpt-faq-list details[open] summary::after {
          content: "–";
        }

        .dpt-faq-list p {
          margin: 0;
          padding: 0 16px 16px;
          color: #5f6877;
          font-size: 13.5px;
          line-height: 1.7;
        }

        /* ---- toast ---- */
        .dpt-toast {
          position: fixed;
          left: 50%;
          bottom: 28px;
          z-index: 10001;
          max-width: calc(100vw - 32px);
          padding: 11px 18px;
          border-radius: 999px;
          background: rgba(20, 22, 28, 0.92);
          color: #ffffff;
          font-size: 13px;
          font-weight: 600;
          text-align: center;
          transform: translateX(-50%);
          pointer-events: none;
        }

        /* ---- test overlay ---- */
        .dpt-test-screen,
        .dpt-fixer-screen {
          position: fixed;
          inset: 0;
          z-index: 9999;
          overflow: hidden;
          user-select: none;
          -webkit-user-select: none;
          touch-action: manipulation;
          font-family: inherit;
        }

        .dpt-fixer-screen {
          background: #000000;
          cursor: crosshair;
          touch-action: none;
        }

        .dpt-fixer-canvas {
          position: absolute;
          background: #000000;
          outline: 1px dashed rgba(255, 90, 31, 0.7);
          outline-offset: 4px;
          pointer-events: none;
        }

        .dpt-fixer-hint {
          position: absolute;
          top: 22px;
          left: 50%;
          max-width: calc(100vw - 140px);
          margin: 0;
          padding: 9px 16px;
          border-radius: 999px;
          background: rgba(20, 22, 28, 0.85);
          color: #ffffff;
          font-size: 13px;
          font-weight: 600;
          text-align: center;
          transform: translateX(-50%);
          pointer-events: none;
        }

        .dpt-motion-layer {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          pointer-events: none;
        }

        .dpt-motion-row {
          position: relative;
          flex: 1;
          overflow: hidden;
        }

        .dpt-motion-bar {
          position: absolute;
          top: 15%;
          bottom: 15%;
          left: 0;
          will-change: transform;
          animation-name: dpt-sweep;
          animation-timing-function: linear;
          animation-iteration-count: infinite;
        }

        @keyframes dpt-sweep {
          from {
            transform: translateX(-140px);
          }
          to {
            transform: translateX(calc(100vw + 140px));
          }
        }

        .dpt-marker {
          position: absolute;
          display: grid;
          place-items: center;
          width: 26px;
          height: 26px;
          border: 2px solid #ffffff;
          border-radius: 50%;
          box-shadow: 0 0 0 2px #000000, inset 0 0 0 2px #000000;
          transform: translate(-50%, -50%);
          pointer-events: none;
        }

        .dpt-marker-num {
          color: #ffffff;
          font-size: 10px;
          font-weight: 800;
          text-shadow: 0 1px 2px #000000;
        }

        .dpt-top-chip {
          position: absolute;
          top: calc(16px + env(safe-area-inset-top, 0px));
          left: 16px;
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px 10px;
          max-width: calc(100vw - 90px);
          padding: 10px 16px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 14px;
          background: rgba(18, 20, 26, 0.82);
          color: #ffffff;
          backdrop-filter: blur(10px);
          -webkit-backdrop-filter: blur(10px);
        }

        .dpt-top-chip strong {
          font-size: 15px;
        }

        .dpt-chip-group {
          color: #ffb89d;
          font-size: 12px;
          font-weight: 700;
        }

        .dpt-chip-flag,
        .dpt-chip-mark,
        .dpt-chip-soft {
          padding: 3px 9px;
          border-radius: 999px;
          background: #ff5a1f;
          color: #ffffff;
          font-size: 11px;
          font-weight: 800;
        }

        .dpt-chip-mark {
          background: #ffffff;
          color: #e64a14;
        }

        .dpt-chip-soft {
          background: rgba(255, 255, 255, 0.12);
          color: #ffffff;
          font-weight: 700;
        }

        .dpt-live-badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 10px;
          border-radius: 999px;
          background: rgba(255, 90, 31, 0.15);
          color: #ff5a1f;
          font-size: 11px;
          font-weight: 800;
          text-transform: uppercase;
          letter-spacing: 0.5px;
        }

        .dpt-live-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #ff5a1f;
          box-shadow: 0 0 0 2px rgba(255, 90, 31, 0.3);
          animation: dpt-pulse 1.5s infinite;
        }

        @keyframes dpt-pulse {
          0% { transform: scale(1); opacity: 1; }
          50% { transform: scale(1.2); opacity: 0.6; }
          100% { transform: scale(1); opacity: 1; }
        }

        .dpt-close-btn {
          position: absolute;
          top: calc(16px + env(safe-area-inset-top, 0px));
          right: 16px;
          display: grid;
          place-items: center;
          width: 42px;
          height: 42px;
          border: 1px solid rgba(255, 255, 255, 0.2);
          border-radius: 50%;
          background: rgba(18, 20, 26, 0.82);
          color: #ffffff;
          font-size: 17px;
          cursor: pointer;
          backdrop-filter: blur(10px);
          -webkit-backdrop-filter: blur(10px);
        }

        .dpt-close-btn:hover {
          background: #e64a14;
        }

        .dpt-panel {
          position: absolute;
          left: 50%;
          bottom: calc(18px + env(safe-area-inset-bottom, 0px));
          width: min(760px, calc(100vw - 24px));
          padding: 14px 18px 16px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          border-radius: 18px;
          background: rgba(18, 20, 26, 0.86);
          color: #ffffff;
          transform: translateX(-50%);
          backdrop-filter: blur(14px);
          -webkit-backdrop-filter: blur(14px);
          cursor: default;
        }

        .dpt-countdown {
          height: 3px;
          margin-bottom: 10px;
          border-radius: 3px;
          background: rgba(255, 255, 255, 0.16);
          overflow: hidden;
        }

        .dpt-countdown span {
          display: block;
          width: 100%;
          height: 100%;
          background: linear-gradient(90deg, #ff5a1f, #e64a14);
          transform-origin: left;
          animation-name: dpt-countdown;
          animation-timing-function: linear;
          animation-fill-mode: forwards;
        }

        @keyframes dpt-countdown {
          from {
            transform: scaleX(1);
          }
          to {
            transform: scaleX(0);
          }
        }

        .dpt-scrubber {
          display: flex;
          gap: 3px;
          margin-bottom: 12px;
          padding-bottom: 4px;
          overflow-x: auto;
          scrollbar-width: thin;
        }

        .dpt-scrubber::-webkit-scrollbar {
          height: 4px;
        }

        .dpt-scrubber::-webkit-scrollbar-thumb {
          border-radius: 4px;
          background: rgba(255, 255, 255, 0.25);
        }

        .dpt-scrub-dot {
          position: relative;
          flex: 1 0 9px;
          height: 16px;
          padding: 0;
          border: 1px solid rgba(255, 255, 255, 0.28);
          border-radius: 4px;
          cursor: pointer;
          opacity: 0.7;
          transition: opacity 0.15s, transform 0.15s;
        }

        .dpt-scrub-dot:hover {
          opacity: 1;
          transform: translateY(-1px);
        }

        .dpt-scrub-dot.active {
          opacity: 1;
          box-shadow: 0 0 0 2px #ff5a1f;
          transform: translateY(-2px);
        }

        .dpt-scrub-dot.flagged::after {
          content: "";
          position: absolute;
          top: -3px;
          right: -3px;
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #ff5a1f;
          box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.5);
        }

        .dpt-panel-progress {
          max-width: 340px;
          margin: 0 auto 12px;
          text-align: center;
          font-size: 12px;
          font-weight: 700;
        }

        .dpt-progress-track {
          height: 4px;
          margin-top: 8px;
          overflow: hidden;
          border-radius: 10px;
          background: rgba(255, 255, 255, 0.2);
        }

        .dpt-progress-fill {
          height: 100%;
          background: #ff5a1f;
          transition: width 0.2s;
        }

        .dpt-panel-actions {
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 8px;
        }

        .dpt-panel-actions.secondary {
          margin-top: 8px;
        }

        .dpt-panel-actions button,
        .dpt-show-fixer-controls {
          padding: 10px 15px;
          border: 1px solid rgba(255, 255, 255, 0.22);
          border-radius: 10px;
          background: rgba(255, 255, 255, 0.07);
          color: #ffffff;
          font-size: 12.5px;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.15s, border-color 0.15s;
        }

        .dpt-panel-actions button:hover,
        .dpt-show-fixer-controls:hover {
          background: rgba(255, 255, 255, 0.16);
        }

        .dpt-panel-actions button.active {
          border-color: #ff5a1f;
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
        }

        .dpt-panel-actions button:focus-visible,
        .dpt-close-btn:focus-visible,
        .dpt-show-fixer-controls:focus-visible,
        .dpt-scrub-dot:focus-visible {
          outline: 3px solid rgba(255, 140, 90, 0.8);
          outline-offset: 2px;
        }

        .dpt-panel-meta {
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 8px 20px;
          margin-top: 12px;
        }

        .dpt-panel-meta label {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-size: 12px;
          font-weight: 600;
        }

        .dpt-panel-meta select {
          padding: 6px 8px;
          border: 1px solid rgba(255, 255, 255, 0.25);
          border-radius: 8px;
          background: #1b1e26;
          color: #ffffff;
          font-size: 12px;
        }

        .dpt-keyboard-hint {
          margin: 12px 0 0;
          color: rgba(255, 255, 255, 0.65);
          font-size: 11px;
          line-height: 1.6;
          text-align: center;
        }

        .dpt-show-fixer-controls {
          position: absolute;
          right: 18px;
          bottom: 18px;
          opacity: 0.5;
        }

        .dpt-show-fixer-controls:hover {
          opacity: 1;
        }

        @media (prefers-reduced-motion: reduce) {
          .dpt-btn-primary,
          .dpt-set-card,
          .dpt-preset-swatch,
          .dpt-scrub-dot {
            transition: none;
          }
        }

        @media (max-width: 680px) {
          .dpt-card {
            padding: 20px 16px;
          }

          .dpt-hero {
            padding: 30px 16px 24px;
          }

          .dpt-set-grid,
          .dpt-defect-grid,
          .dpt-shortcut-grid {
            grid-template-columns: 1fr;
          }

          .dpt-info-grid {
            grid-template-columns: repeat(2, 1fr);
          }

          .dpt-hero-actions {
            flex-direction: column;
            align-items: stretch;
          }

          .dpt-panel {
            padding: 12px;
          }

          .dpt-panel-actions button {
            padding: 9px 10px;
            font-size: 12px;
          }

          .dpt-keyboard-hint {
            display: none;
          }

          .dpt-scrub-dot {
            flex: 0 0 10px;
          }
        }
      `}</style>

      {/* ---------------- Hero ---------------- */}
      <section className="dpt-card dpt-hero">
        <div className="dpt-hero-icon" aria-hidden="true">
          ▦
        </div>
        <h2>Dead pixel and screen health test</h2>
        <p className="dpt-hero-description">
          A complete, local-only screen checker for monitors, laptops, tablets and phones. Test for
          dead pixels, stuck pixels, hot pixels, backlight bleed, uneven brightness, banding, color
          balance and motion blur. Mark suspect pixels, download a report, and try the stuck pixel
          fixer — all without leaving this page.
        </p>

        <div className="dpt-hero-actions">
          <button
            type="button"
            className="dpt-btn-primary"
            onClick={() => void startTest()}
            disabled={slides.length === 0}
          >
            Start test with {slides.length} {slides.length === 1 ? "screen" : "screens"}
          </button>
          <button type="button" className="dpt-btn-ghost" onClick={() => setEnabledSets(FULL_SETS)}>
            Select full suite
          </button>
          <button type="button" className="dpt-btn-ghost" onClick={() => setEnabledSets(QUICK_SETS)}>
            Quick test only
          </button>
        </div>

        <div className="dpt-hero-stats">
          <span>
            <strong>{slides.length}</strong> screens ready
          </span>
          <span>
            <strong>{enabledSets.length}</strong> test sets selected
          </span>
          <span>
            <strong>100%</strong> local, nothing uploaded
          </span>
        </div>
      </section>

      {/* ---------------- Test sets ---------------- */}
      <section className="dpt-card">
        <div className="dpt-section-head">
          <h3>Choose what to test</h3>
          <span className="dpt-section-sub">
            {enabledSets.length} of {SET_META.length} selected
          </span>
        </div>

        <div className="dpt-set-grid">
          {SET_META.map((set) => {
            const active = enabledSets.includes(set.id);
            return (
              <button
                type="button"
                key={set.id}
                role="switch"
                aria-checked={active}
                className={`dpt-set-card ${active ? "active" : ""}`}
                onClick={() => toggleSet(set.id)}
              >
                <span className="dpt-set-preview" style={{ background: set.preview }} />
                <span className="dpt-set-body">
                  <strong>{set.title}</strong>
                  <span>{set.description}</span>
                  <em>
                    {set.count} {set.count === 1 ? "screen" : "screens"}
                  </em>
                </span>
                <span className="dpt-set-check" aria-hidden="true">
                  {active ? "✓" : ""}
                </span>
              </button>
            );
          })}
        </div>

        {enabledSets.includes("custom") && (
          <div className="dpt-custom-row">
            <label htmlFor="dpt-custom-color">Custom color</label>
            <input
              id="dpt-custom-color"
              type="color"
              value={customColor}
              onChange={(e) => setCustomColor(e.target.value)}
            />
            <input
              type="text"
              className="dpt-hex-input"
              value={hexDraft}
              maxLength={7}
              spellCheck={false}
              aria-label="Custom color hex value"
              onChange={(e) => {
                const raw = e.target.value;
                setHexDraft(raw);
                const normalized = raw.startsWith("#") ? raw : `#${raw}`;
                if (/^#[0-9a-fA-F]{6}$/.test(normalized)) {
                  setCustomColor(normalized.toLowerCase());
                }
              }}
              onBlur={() => setHexDraft(customColor)}
            />
            <div className="dpt-preset-row">
              {CUSTOM_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`dpt-preset-swatch ${customColor === c ? "active" : ""}`}
                  style={{ background: c }}
                  aria-label={`Use ${c}`}
                  title={c}
                  onClick={() => setCustomColor(c)}
                />
              ))}
            </div>
          </div>
        )}
      </section>

      {/* ---------------- Settings ---------------- */}
      <section className="dpt-card">
        <div className="dpt-section-head">
          <h3>Test settings</h3>
        </div>

        <div className="dpt-switch-list">
          {renderSwitch(
            "Auto-play screens",
            "Move through the screens on a timer so you can focus on the display.",
            autoPlay,
            setAutoPlay
          )}

          {autoPlay && (
            <div className="dpt-segmented" role="group" aria-label="Auto-play interval">
              {[2, 3, 5, 10].map((s) => (
                <button
                  type="button"
                  key={s}
                  className={intervalSec === s ? "active" : ""}
                  aria-pressed={intervalSec === s}
                  onClick={() => setIntervalSec(s)}
                >
                  {s} sec
                </button>
              ))}
            </div>
          )}

          {renderSwitch(
            "Auto-hide controls",
            "Controls fade away after a few seconds. Move the mouse to bring them back.",
            autoHide,
            setAutoHide
          )}

          {renderSwitch(
            "Keep screen awake",
            "Stops the display from dimming or sleeping during the test.",
            keepAwake,
            setKeepAwake
          )}
        </div>
      </section>

      {/* ---------------- Display info ---------------- */}
      <section className="dpt-card">
        <div className="dpt-section-head">
          <h3>Your display</h3>
          <button
            type="button"
            className="dpt-btn-link"
            onClick={measureRefresh}
            disabled={measuring}
          >
            {measuring ? "Measuring..." : "Measure refresh rate again"}
          </button>
        </div>

        <div className="dpt-info-grid">
          {infoItems.map((item) => (
            <div className="dpt-info-item" key={item.label}>
              <span>{item.label}</span>
              <strong>{item.value}</strong>
            </div>
          ))}
        </div>
        <p className="dpt-small-note">
          Refresh rate is measured from this browser tab and can read lower if the device is in
          power saving mode or the tab is busy. Pixel ratio above 1 means your browser scales the
          page, not that the panel has more pixels.
        </p>
      </section>

      {/* ---------------- Report ---------------- */}
      {report && (
        <section className="dpt-card dpt-report" ref={reportRef}>
          <div className="dpt-section-head">
            <h3>Last test report</h3>
            <span className={`dpt-verdict ${report.verdict}`}>{VERDICT_TEXT[report.verdict]}</span>
          </div>

          <div className="dpt-info-grid">
            <div className="dpt-info-item">
              <span>Screens inspected</span>
              <strong>
                {report.viewed} of {report.total}
              </strong>
            </div>
            <div className="dpt-info-item">
              <span>Flagged screens</span>
              <strong>{report.flagged.length}</strong>
            </div>
            <div className="dpt-info-item">
              <span>Marked pixels</span>
              <strong>{report.markers.length}</strong>
            </div>
            <div className="dpt-info-item">
              <span>Duration</span>
              <strong>{formatTime(report.durationSec)}</strong>
            </div>
            <div className="dpt-info-item">
              <span>Refresh rate</span>
              <strong>{report.refresh}</strong>
            </div>
            <div className="dpt-info-item">
              <span>Generated</span>
              <strong>{report.createdAt}</strong>
            </div>
          </div>

          {report.flagged.length > 0 && (
            <div className="dpt-report-block">
              <h4>Flagged screens</h4>
              <ul>
                {report.flagged.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </div>
          )}

          {report.markers.length > 0 && (
            <div className="dpt-report-block">
              <h4>Marked pixels (approximate device pixel position)</h4>
              <ul>
                {report.markers.map((m, i) => (
                  <li key={i}>
                    x {m.px}, y {m.py} on {m.slide}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {report.verdict === "clean" && (
            <p className="dpt-report-ok">
              Nothing was flagged and every screen was viewed. Your display looks healthy.
            </p>
          )}
          {report.verdict === "incomplete" && (
            <p className="dpt-report-warn">
              You viewed {report.viewed} of {report.total} screens. Run the test again and go
              through every screen for a complete result.
            </p>
          )}

          <div className="dpt-report-actions">
            <button
              type="button"
              className="dpt-btn-primary small"
              onClick={() => void copyReport()}
            >
              Copy report
            </button>
            <button type="button" className="dpt-btn-ghost" onClick={downloadReport}>
              Download .txt
            </button>
            <button type="button" className="dpt-btn-ghost" onClick={downloadJson}>
              Download .json
            </button>
            <button type="button" className="dpt-btn-ghost" onClick={() => setReport(null)}>
              Clear report
            </button>
          </div>
        </section>
      )}

      {/* ---------------- Recent reports ---------------- */}
      {history.length > 0 && (
        <section className="dpt-card">
          <div className="dpt-section-head">
            <h3>Recent reports</h3>
            <button type="button" className="dpt-btn-link" onClick={clearHistory}>
              Clear history
            </button>
          </div>
          <ul className="dpt-history-list">
            {history.map((h) => (
              <li key={h.id}>
                <button type="button" onClick={() => setReport(h)}>
                  <span className="dpt-history-main">
                    <strong>{h.createdAt}</strong>
                    <em className={`dpt-verdict mini ${h.verdict}`}>{VERDICT_TEXT[h.verdict]}</em>
                  </span>
                  <span className="dpt-history-sub">
                    {h.viewed}/{h.total} screens · {formatTime(h.durationSec)} · {h.refresh}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className="dpt-small-note">Stored only in this browser. Cleared with your site data.</p>
        </section>
      )}

      {/* ---------------- Stuck pixel fixer ---------------- */}
      <section className="dpt-card">
        <div className="dpt-section-head">
          <h3>Stuck pixel fixer</h3>
          <span className="dpt-section-sub">Sometimes recovers pixels stuck on one color</span>
        </div>

        <p className="dpt-body-text">
          Place a small flashing square over a stuck pixel and let it run for 10 minutes or more.
          This can free a pixel that is stuck on a color, but it cannot repair a truly dead pixel.
        </p>

        <div className="dpt-warning-box">
          <strong>Photosensitivity warning</strong>
          <span>
            The fixer flashes rapidly changing colors. Do not use it if you or anyone nearby is
            sensitive to flashing lights or has epilepsy.
          </span>
        </div>

        <label className="dpt-ack-row">
          <input
            type="checkbox"
            checked={fixerAck}
            onChange={(e) => setFixerAck(e.target.checked)}
          />
          <span>I have read the warning and want to continue</span>
        </label>

        <div className="dpt-fixer-options">
          <div className="dpt-segmented" role="group" aria-label="Fixer mode">
            <button
              type="button"
              className={fixerMode === "noise" ? "active" : ""}
              aria-pressed={fixerMode === "noise"}
              onClick={() => setFixerMode("noise")}
            >
              Color noise
            </button>
            <button
              type="button"
              className={fixerMode === "cycle" ? "active" : ""}
              aria-pressed={fixerMode === "cycle"}
              onClick={() => setFixerMode("cycle")}
            >
              Color cycle
            </button>
          </div>

          <label className="dpt-select-row">
            Square size
            <select value={fixerSize} onChange={(e) => setFixerSize(Number(e.target.value))}>
              {[80, 120, 160, 240, 320].map((s) => (
                <option key={s} value={s}>
                  {s} px
                </option>
              ))}
            </select>
          </label>
        </div>

        <button
          type="button"
          className="dpt-btn-primary"
          onClick={() => void startFixer()}
          disabled={!fixerAck}
        >
          Open stuck pixel fixer
        </button>
      </section>

      {/* ---------------- Guide ---------------- */}
      <section className="dpt-card">
        <div className="dpt-section-head">
          <h3>How to run a good test</h3>
        </div>

        <ol className="dpt-steps">
          <li>
            Clean the screen with a soft, dry microfiber cloth so dust is not mistaken for a defect.
          </li>
          <li>Set brightness to about 80 percent and turn off night mode, HDR and color filters.</li>
          <li>Dim the room lights. Many defects are only visible in a dark environment.</li>
          <li>Start the test and look at each screen from about 30 cm away, then from further back.</li>
          <li>Look for tiny dots that stay black on a bright screen or stay bright on a dark screen.</li>
          <li>Use Mark pixel to place a ring on each suspect spot, then check it on the next colors.</li>
          <li>End the test to get a report you can copy or download for a seller or warranty claim.</li>
        </ol>
      </section>

      <section className="dpt-card">
        <div className="dpt-section-head">
          <h3>What each defect looks like</h3>
        </div>

        <div className="dpt-defect-grid">
          <div className="dpt-defect">
            <strong>Dead pixel</strong>
            <span>Stays black on every color. It is easiest to see on the white and green screens.</span>
          </div>
          <div className="dpt-defect">
            <strong>Stuck pixel</strong>
            <span>Stays one color, such as red, green or blue, while the screen around it changes.</span>
          </div>
          <div className="dpt-defect">
            <strong>Hot pixel</strong>
            <span>Stays white on every color. It is easiest to see on the black screen.</span>
          </div>
          <div className="dpt-defect">
            <strong>Sub-pixel defect</strong>
            <span>Part of a pixel is off, so one color channel looks wrong on that spot.</span>
          </div>
          <div className="dpt-defect">
            <strong>Backlight bleed</strong>
            <span>Bright patches near the edges on a fully black screen. Common on LCD panels.</span>
          </div>
          <div className="dpt-defect">
            <strong>Clouding or mura</strong>
            <span>Uneven bright or dark patches visible on the 25 percent and 50 percent gray screens.</span>
          </div>
        </div>
      </section>

      <section className="dpt-card">
        <div className="dpt-section-head">
          <h3>If you find a defective pixel</h3>
        </div>

        <ul className="dpt-plain-list">
          <li>Run the stuck pixel fixer for 10 to 30 minutes. It only helps pixels stuck on a color.</li>
          <li>Do not press hard on the screen. Pressure can damage the panel and void the warranty.</li>
          <li>
            Check the warranty policy. Many makers accept a return only above a set number of bad
            pixels, and the limit differs by brand and model.
          </li>
          <li>Keep the downloaded report and photos of the defect as proof for a seller or the maker.</li>
        </ul>
      </section>

      <section className="dpt-card">
        <div className="dpt-section-head">
          <h3>Keyboard shortcuts</h3>
        </div>

        <div className="dpt-shortcut-grid">
          {[
            ["Left or Right arrow", "Previous or next screen"],
            ["Space", "Next screen"],
            ["1 to 9", "Jump to a screen"],
            ["P", "Start or stop auto-play"],
            ["X", "Flag the current screen"],
            ["M", "Mark pixel mode"],
            ["H", "Hide or show controls"],
            ["F", "Enter or leave fullscreen"],
            ["Esc", "End the test"],
            ["Swipe left or right", "Change screen on touch devices"],
          ].map(([keys, action]) => (
            <div className="dpt-shortcut" key={keys}>
              <kbd>{keys}</kbd>
              <span>{action}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="dpt-card">
        <div className="dpt-section-head">
          <h3>Frequently asked</h3>
        </div>

        <div className="dpt-faq-list">
          <details>
            <summary>Can this tool fix a dead pixel?</summary>
            <p>
              No. A dead pixel has no power reaching it. The fixer can sometimes unstick a pixel
              that is stuck on one color, but a truly dead pixel needs a panel replacement.
            </p>
          </details>
          <details>
            <summary>How many bad pixels are covered by warranty?</summary>
            <p>
              It depends on the brand and the panel class. Many consumer monitors allow a few
              defects, while premium and professional panels often guarantee zero bright pixels.
              Check your model&apos;s pixel policy before opening a claim.
            </p>
          </details>
          <details>
            <summary>Does this test upload anything?</summary>
            <p>
              No. Every screen, marker and report is generated in your browser. Reports are saved
              only in this browser&apos;s local storage and you can clear them at any time.
            </p>
          </details>
          <details>
            <summary>Why does the refresh rate reading look low?</summary>
            <p>
              The measurement uses animation frames from this tab. Power saving, background tabs
              and heavy pages can all reduce the number. Run it once on a clean, focused tab for
              the most accurate result.
            </p>
          </details>
          <details>
            <summary>Can I use this on a phone or tablet?</summary>
            <p>
              Yes. Swipe left or right to change screens, tap to hide controls, and use the
              on-screen panel for every action. Fullscreen and screen wake lock depend on the
              browser, but the test works without them.
            </p>
          </details>
        </div>
      </section>

      {mode === "idle" && toastNode}

      {mounted && testOverlay ? createPortal(testOverlay, document.body) : null}
      {mounted && fixerOverlay ? createPortal(fixerOverlay, document.body) : null}
    </div>
  );
}