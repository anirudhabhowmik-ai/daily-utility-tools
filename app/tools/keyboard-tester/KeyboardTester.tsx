"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type KeyDef = { code: string; label: string; w?: number };
type Spacer = { spacer: number };
type RowItem = KeyDef | Spacer;
type NavKey = KeyDef | null;
type PadKey = KeyDef & {
  col: number;
  row: number;
  colSpan?: number;
  rowSpan?: number;
};

type StyleWithVars = CSSProperties & Record<`--${string}`, string | number>;

const isSpacer = (item: RowItem): item is Spacer => "spacer" in item;

/* ------------------------------------------------------------------ */
/* Layout data                                                         */
/* ------------------------------------------------------------------ */

const FUNCTION_ROW: RowItem[] = [
  { code: "Escape", label: "Esc" },
  { spacer: 0.75 },
  { code: "F1", label: "F1" },
  { code: "F2", label: "F2" },
  { code: "F3", label: "F3" },
  { code: "F4", label: "F4" },
  { spacer: 0.625 },
  { code: "F5", label: "F5" },
  { code: "F6", label: "F6" },
  { code: "F7", label: "F7" },
  { code: "F8", label: "F8" },
  { spacer: 0.625 },
  { code: "F9", label: "F9" },
  { code: "F10", label: "F10" },
  { code: "F11", label: "F11" },
  { code: "F12", label: "F12" },
];

const MAIN_ROWS: RowItem[][] = [
  [
    { code: "Backquote", label: "`" },
    { code: "Digit1", label: "1" },
    { code: "Digit2", label: "2" },
    { code: "Digit3", label: "3" },
    { code: "Digit4", label: "4" },
    { code: "Digit5", label: "5" },
    { code: "Digit6", label: "6" },
    { code: "Digit7", label: "7" },
    { code: "Digit8", label: "8" },
    { code: "Digit9", label: "9" },
    { code: "Digit0", label: "0" },
    { code: "Minus", label: "-" },
    { code: "Equal", label: "=" },
    { code: "Backspace", label: "Backspace", w: 2 },
  ],
  [
    { code: "Tab", label: "Tab", w: 1.5 },
    { code: "KeyQ", label: "Q" },
    { code: "KeyW", label: "W" },
    { code: "KeyE", label: "E" },
    { code: "KeyR", label: "R" },
    { code: "KeyT", label: "T" },
    { code: "KeyY", label: "Y" },
    { code: "KeyU", label: "U" },
    { code: "KeyI", label: "I" },
    { code: "KeyO", label: "O" },
    { code: "KeyP", label: "P" },
    { code: "BracketLeft", label: "[" },
    { code: "BracketRight", label: "]" },
    { code: "Backslash", label: "\\", w: 1.5 },
  ],
  [
    { code: "CapsLock", label: "Caps", w: 1.75 },
    { code: "KeyA", label: "A" },
    { code: "KeyS", label: "S" },
    { code: "KeyD", label: "D" },
    { code: "KeyF", label: "F" },
    { code: "KeyG", label: "G" },
    { code: "KeyH", label: "H" },
    { code: "KeyJ", label: "J" },
    { code: "KeyK", label: "K" },
    { code: "KeyL", label: "L" },
    { code: "Semicolon", label: ";" },
    { code: "Quote", label: "'" },
    { code: "Enter", label: "Enter", w: 2.25 },
  ],
  [
    { code: "ShiftLeft", label: "Shift", w: 2.25 },
    { code: "KeyZ", label: "Z" },
    { code: "KeyX", label: "X" },
    { code: "KeyC", label: "C" },
    { code: "KeyV", label: "V" },
    { code: "KeyB", label: "B" },
    { code: "KeyN", label: "N" },
    { code: "KeyM", label: "M" },
    { code: "Comma", label: "," },
    { code: "Period", label: "." },
    { code: "Slash", label: "/" },
    { code: "ShiftRight", label: "Shift", w: 2.75 },
  ],
  [
    { code: "ControlLeft", label: "Ctrl", w: 1.25 },
    { code: "MetaLeft", label: "Win", w: 1.25 },
    { code: "AltLeft", label: "Alt", w: 1.25 },
    { code: "Space", label: "Space", w: 6.25 },
    { code: "AltRight", label: "Alt", w: 1.25 },
    { code: "MetaRight", label: "Win", w: 1.25 },
    { code: "ContextMenu", label: "Menu", w: 1.25 },
    { code: "ControlRight", label: "Ctrl", w: 1.25 },
  ],
];

const NAV_TOP: KeyDef[] = [
  { code: "PrintScreen", label: "PrtSc" },
  { code: "ScrollLock", label: "ScrLk" },
  { code: "Pause", label: "Pause" },
];

const NAV_GRID: NavKey[][] = [
  [
    { code: "Insert", label: "Ins" },
    { code: "Home", label: "Home" },
    { code: "PageUp", label: "PgUp" },
  ],
  [
    { code: "Delete", label: "Del" },
    { code: "End", label: "End" },
    { code: "PageDown", label: "PgDn" },
  ],
  [null, { code: "ArrowUp", label: "↑" }, null],
  [
    { code: "ArrowLeft", label: "←" },
    { code: "ArrowDown", label: "↓" },
    { code: "ArrowRight", label: "→" },
  ],
];

const NUMPAD: PadKey[] = [
  { code: "NumLock", label: "Num", col: 1, row: 1 },
  { code: "NumpadDivide", label: "/", col: 2, row: 1 },
  { code: "NumpadMultiply", label: "*", col: 3, row: 1 },
  { code: "NumpadSubtract", label: "−", col: 4, row: 1 },
  { code: "Numpad7", label: "7", col: 1, row: 2 },
  { code: "Numpad8", label: "8", col: 2, row: 2 },
  { code: "Numpad9", label: "9", col: 3, row: 2 },
  { code: "NumpadAdd", label: "+", col: 4, row: 2, rowSpan: 2 },
  { code: "Numpad4", label: "4", col: 1, row: 3 },
  { code: "Numpad5", label: "5", col: 2, row: 3 },
  { code: "Numpad6", label: "6", col: 3, row: 3 },
  { code: "Numpad1", label: "1", col: 1, row: 4 },
  { code: "Numpad2", label: "2", col: 2, row: 4 },
  { code: "Numpad3", label: "3", col: 3, row: 4 },
  { code: "NumpadEnter", label: "Enter", col: 4, row: 4, rowSpan: 2 },
  { code: "Numpad0", label: "0", col: 1, row: 5, colSpan: 2 },
  { code: "NumpadDecimal", label: ".", col: 3, row: 5 },
];

/* ------------------------------------------------------------------ */
/* Derived lookup tables                                              */
/* ------------------------------------------------------------------ */

const LAYOUTS = {
  full: { name: "Full size", hint: "104 keys" },
  tkl: { name: "Tenkeyless", hint: "87 keys" },
  compact: { name: "Compact", hint: "60%" },
} as const;

type LayoutId = keyof typeof LAYOUTS;

const ALL_KEY_DEFS: KeyDef[] = [
  ...FUNCTION_ROW.filter((i): i is KeyDef => !isSpacer(i)),
  ...MAIN_ROWS.flat().filter((i): i is KeyDef => !isSpacer(i)),
  ...NAV_TOP,
  ...NAV_GRID.flat().filter((k): k is KeyDef => k !== null),
  ...NUMPAD,
];

const KNOWN_CODES = new Set(ALL_KEY_DEFS.map((k) => k.code));

const PREVENT_DEFAULT = new Set([
  "Space",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  "Backspace",
]);

function keysForLayout(layout: LayoutId): KeyDef[] {
  const list: KeyDef[] = [];

  FUNCTION_ROW.forEach((i) => {
    if (!isSpacer(i)) list.push(i);
  });
  MAIN_ROWS.forEach((row) =>
    row.forEach((i) => {
      if (!isSpacer(i)) list.push(i);
    })
  );

  if (layout !== "compact") {
    NAV_TOP.forEach((k) => list.push(k));
    NAV_GRID.forEach((row) =>
      row.forEach((k) => {
        if (k) list.push(k);
      })
    );
  }

  if (layout === "full") NUMPAD.forEach((k) => list.push(k));

  return list;
}

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */

const svgProps = {
  viewBox: "0 0 24 24",
  width: 14,
  height: 14,
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

const IconReset = () => (
  <svg {...svgProps}>
    <path d="M3 12a9 9 0 1 0 2.6-6.4" />
    <path d="M3 4v5h5" />
  </svg>
);

const IconCopy = () => (
  <svg {...svgProps}>
    <rect x="9" y="9" width="11" height="11" rx="2.5" />
    <path d="M5 15V6.5A1.5 1.5 0 0 1 6.5 5H15" />
  </svg>
);

const IconDownload = () => (
  <svg {...svgProps}>
    <path d="M12 3v12" />
    <path d="m7 11 5 5 5-5" />
    <path d="M5 21h14" />
  </svg>
);

const IconSoundOn = () => (
  <svg {...svgProps}>
    <path d="M4 9.5v5h3.2L12 18.5v-13L7.2 9.5H4z" />
    <path d="M16 9a4.5 4.5 0 0 1 0 6" />
    <path d="M18.8 6.6a8 8 0 0 1 0 10.8" />
  </svg>
);

const IconSoundOff = () => (
  <svg {...svgProps}>
    <path d="M4 9.5v5h3.2L12 18.5v-13L7.2 9.5H4z" />
    <path d="m16.5 9.5 5 5" />
    <path d="m21.5 9.5-5 5" />
  </svg>
);

const IconFlame = () => (
  <svg {...svgProps}>
    <path d="M12 3s5.2 4.4 5.2 9a5.2 5.2 0 0 1-10.4 0c0-1.7.6-3.2 1.6-4.5.5 1.2 1.2 2.2 2.1 2.6C10.5 7 11.4 4.8 12 3z" />
  </svg>
);

const IconSun = () => (
  <svg {...svgProps}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
  </svg>
);

const IconMoon = () => (
  <svg {...svgProps}>
    <path d="M20.5 14.6A8.6 8.6 0 1 1 9.4 3.5a6.9 6.9 0 0 0 11.1 11.1z" />
  </svg>
);

const IconSearch = () => (
  <svg {...svgProps}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4.5 4.5" />
  </svg>
);

const IconCheck = () => (
  <svg {...svgProps}>
    <path d="m4 12.5 5 5L20 6.5" />
  </svg>
);

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

type LogEntry = { id: number; key: string; code: string };

export default function KeyboardTester() {
  const [layout, setLayout] = useState<LayoutId>("full");
  const [theme, setTheme] = useState<"light" | "dark">("light");

  const [pressed, setPressed] = useState<Set<string>>(() => new Set());
  const [tested, setTested] = useState<Set<string>>(() => new Set());
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [lastKey, setLastKey] = useState<{ key: string; code: string } | null>(
    null
  );
  const [history, setHistory] = useState<LogEntry[]>([]);
  const [unknown, setUnknown] = useState<Record<string, string>>({});
  const [maxSim, setMaxSim] = useState(0);

  const [sound, setSound] = useState(false);
  const [heatmap, setHeatmap] = useState(false);
  const [query, setQuery] = useState("");
  const [copied, setCopied] = useState(false);
  const [windowFocused, setWindowFocused] = useState(true);

  const pressedRef = useRef<Set<string>>(new Set());
  const maxRef = useRef(0);
  const soundRef = useRef(false);
  const audioRef = useRef<AudioContext | null>(null);
  const logIdRef = useRef(0);

  useEffect(() => {
    soundRef.current = sound;
  }, [sound]);

  /* ----------------------------- sound ----------------------------- */

  const playTone = useCallback((freq: number) => {
    if (!soundRef.current) return;
    try {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) return;
      if (!audioRef.current) audioRef.current = new Ctor();
      const ctx = audioRef.current;
      if (ctx.state === "suspended") void ctx.resume();

      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "triangle";
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.14, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.12);
    } catch {
      /* audio not available — silently ignore */
    }
  }, []);

  /* --------------------------- handlers ---------------------------- */

  const handleKeyDown = useCallback(
    (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      const code = event.code || event.key;
      if (!code) return;

      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        if (PREVENT_DEFAULT.has(code) || event.key === "/" || event.key === "'") {
          event.preventDefault();
        }
      }

      if (event.repeat) return;

      if (!pressedRef.current.has(code)) {
        pressedRef.current.add(code);
      }
      setPressed(new Set(pressedRef.current));

      const size = pressedRef.current.size;
      if (size > maxRef.current) {
        maxRef.current = size;
        setMaxSim(size);
      }

      setTested((prev) => {
        if (prev.has(code)) return prev;
        const next = new Set(prev);
        next.add(code);
        return next;
      });

      setCounts((prev) => ({ ...prev, [code]: (prev[code] ?? 0) + 1 }));

      const displayKey =
        event.key === " " ? "Space" : event.key.length === 1
          ? event.key.toUpperCase()
          : event.key;

      setLastKey({ key: displayKey, code });

      logIdRef.current += 1;
      const entry: LogEntry = {
        id: logIdRef.current,
        key: displayKey,
        code,
      };
      setHistory((prev) => [entry, ...prev].slice(0, 14));

      if (!KNOWN_CODES.has(code)) {
        setUnknown((prev) =>
          prev[code] ? prev : { ...prev, [code]: displayKey }
        );
      }

      playTone(event.location === 3 ? 640 : 520);
    },
    [playTone]
  );

  const handleKeyUp = useCallback((event: KeyboardEvent) => {
    const code = event.code || event.key;
    if (!code) return;
    if (!pressedRef.current.has(code)) return;
    pressedRef.current.delete(code);
    setPressed(new Set(pressedRef.current));
  }, []);

  const clearPressed = useCallback(() => {
    pressedRef.current.clear();
    setPressed(new Set());
  }, []);

  useEffect(() => {
    const onBlur = () => {
      setWindowFocused(false);
      clearPressed();
    };
    const onFocus = () => setWindowFocused(true);
    const onVisibility = () => {
      if (document.hidden) onBlur();
      else setWindowFocused(true);
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [handleKeyDown, handleKeyUp, clearPressed]);

  const resetTest = useCallback(() => {
    pressedRef.current.clear();
    maxRef.current = 0;
    setPressed(new Set());
    setTested(new Set());
    setCounts({});
    setHistory([]);
    setUnknown({});
    setMaxSim(0);
    setLastKey(null);
    setCopied(false);
  }, []);

  /* --------------------------- derived ----------------------------- */

  const activeKeys = useMemo(() => keysForLayout(layout), [layout]);
  const totalKeys = activeKeys.length;

  const testedInLayout = useMemo(
    () => activeKeys.reduce((acc, k) => acc + (tested.has(k.code) ? 1 : 0), 0),
    [activeKeys, tested]
  );

  const progress = totalKeys ? (testedInLayout / totalKeys) * 100 : 0;
  const percent = Math.round(progress);

  const maxCount = useMemo(
    () => Math.max(1, ...Object.values(counts)),
    [counts]
  );

  const totalPresses = useMemo(
    () => Object.values(counts).reduce((a, b) => a + b, 0),
    [counts]
  );

  const normalizedQuery = query.trim().toLowerCase();

  const matches = useCallback(
    (key: KeyDef) =>
      !normalizedQuery ||
      key.label.toLowerCase().includes(normalizedQuery) ||
      key.code.toLowerCase().includes(normalizedQuery),
    [normalizedQuery]
  );

  const unknownList = useMemo(() => Object.entries(unknown), [unknown]);

  const untestedKeys = useMemo(
    () => activeKeys.filter((k) => !tested.has(k.code)).map((k) => k.label),
    [activeKeys, tested]
  );

  /* ---------------------------- report ----------------------------- */

  const reportText = useMemo(() => {
    const lines: string[] = [];
    const bar = "=".repeat(46);

    lines.push("KEYBOARD TEST REPORT");
    lines.push(bar);
    lines.push(`Generated      : ${new Date().toLocaleString()}`);
    lines.push(`Layout         : ${LAYOUTS[layout].name} (${LAYOUTS[layout].hint})`);
    lines.push(`Keys tested    : ${testedInLayout} / ${totalKeys} (${percent}%)`);
    lines.push(`Total presses  : ${totalPresses}`);
    lines.push(`Peak rollover  : ${maxSim} simultaneous key(s)`);
    lines.push("");
    lines.push(
      untestedKeys.length
        ? `UNTESTED KEYS (${untestedKeys.length}): ${untestedKeys.join(", ")}`
        : "ALL KEYS TESTED SUCCESSFULLY ✔"
    );

    if (unknownList.length) {
      lines.push("");
      lines.push(
        `EXTRA / NON-LAYOUT KEYS: ${unknownList
          .map(([code, label]) => `${label} (${code})`)
          .join(", ")}`
      );
    }

    const topKeys = Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);
    if (topKeys.length) {
      lines.push("");
      lines.push("MOST PRESSED KEYS:");
      topKeys.forEach(([code, n], i) => {
        lines.push(`  ${i + 1}. ${code} — ${n}×`);
      });
    }

    lines.push("");
    lines.push(bar);
    return lines.join("\n");
  }, [
    layout,
    testedInLayout,
    totalKeys,
    percent,
    totalPresses,
    maxSim,
    untestedKeys,
    unknownList,
    counts,
  ]);

  const copyReport = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(reportText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const area = document.createElement("textarea");
      area.value = reportText;
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand("copy");
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } catch {
        /* noop */
      }
      area.remove();
    }
  }, [reportText]);

  const downloadReport = useCallback(() => {
    const blob = new Blob([reportText], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `keyboard-test-${new Date()
      .toISOString()
      .slice(0, 19)
      .replace(/[:T]/g, "-")}.txt`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  }, [reportText]);

  /* ---------------------------- render ----------------------------- */

  const renderKey = (key: KeyDef, gridStyle?: CSSProperties) => {
    const isPressed = pressed.has(key.code);
    const isTested = tested.has(key.code);
    const count = counts[key.code] ?? 0;
    const ratio = heatmap && count > 0 ? count / maxCount : 0;
    const matched = matches(key);

    const style: StyleWithVars = { "--w": key.w ?? 1 };

    if (heatmap && count > 0) {
      style["--heat-bg"] = `rgba(255, 90, 31, ${(0.12 + ratio * 0.8).toFixed(3)})`;
      style["--heat-border"] = `rgba(230, 74, 20, ${(0.35 + ratio * 0.6).toFixed(3)})`;
      style["--heat-text"] = ratio > 0.52 ? "#ffffff" : "#8a3410";
    }

    if (gridStyle) Object.assign(style, gridStyle);

    const className = [
      "kb-key",
      isTested && "is-tested",
      heatmap && count > 0 && "is-heat",
      normalizedQuery && matched && "is-match",
      normalizedQuery && !matched && "is-dim",
      isPressed && "is-pressed",
    ]
      .filter(Boolean)
      .join(" ");

    return (
      <div
        key={key.code}
        className={className}
        style={style}
        title={`${key.label} · ${key.code}${count ? ` · ${count}×` : ""}`}
      >
        <span className="kb-key-label">{key.label}</span>
        {heatmap && count > 1 && (
          <span className="kb-key-badge">{count}</span>
        )}
      </div>
    );
  };

  const renderRowItem = (item: RowItem, index: number) => {
    if (isSpacer(item)) {
      return (
        <span
          key={`spacer-${index}`}
          className="kb-spacer"
          style={{ "--w": item.spacer } as StyleWithVars}
        />
      );
    }
    return renderKey(item);
  };

  return (
    <div className="kb-tool" data-theme={theme}>
      {/* ---------------- Header ---------------- */}
      <header className="kb-header">
        <div className="kb-title-block">
          <span className="kb-eyebrow">
            <i className="kb-eyebrow-dot" />
            Hardware test tool
          </span>
          <h2>Keyboard Tester</h2>
          <p>
            Press any key on your physical keyboard to see it light up
            instantly. Detect dead keys, verify rollover and test every key in
            your layout.
          </p>
        </div>

        <div className="kb-header-actions">
          <button
            type="button"
            className="kb-btn"
            onClick={copyReport}
            aria-label="Copy test report to clipboard"
          >
            {copied ? <IconCheck /> : <IconCopy />}
            <span>{copied ? "Copied" : "Copy report"}</span>
          </button>
          <button
            type="button"
            className="kb-btn"
            onClick={downloadReport}
            aria-label="Download test report"
          >
            <IconDownload />
            <span>Export</span>
          </button>
          <button
            type="button"
            className="kb-btn kb-btn-primary"
            onClick={resetTest}
            aria-label="Reset the keyboard test"
          >
            <IconReset />
            <span>Reset</span>
          </button>
        </div>
      </header>

      {/* ---------------- Stats ---------------- */}
      <div className="kb-stats">
        <div className="kb-stat">
          <span className="kb-stat-label">Keys tested</span>
          <strong className="kb-stat-value">
            {testedInLayout}
            <em>/ {totalKeys}</em>
          </strong>
        </div>

        <div className="kb-stat">
          <span className="kb-stat-label">Last key pressed</span>
          <strong className="kb-stat-value kb-truncate">
            {lastKey ? lastKey.key : "—"}
          </strong>
        </div>

        <div className="kb-stat">
          <span className="kb-stat-label">Keys held now</span>
          <strong className="kb-stat-value">
            {pressed.size}
            {pressed.size >= 2 && <em className="kb-stat-ok">multi</em>}
          </strong>
        </div>

        <div className="kb-stat">
          <span className="kb-stat-label">Peak simultaneous</span>
          <strong className="kb-stat-value">
            {maxSim}
            {maxSim >= 6 && <em className="kb-stat-ok">NKRO</em>}
          </strong>
        </div>
      </div>

      {/* ---------------- Progress ---------------- */}
      <div className="kb-progress">
        <div className="kb-progress-head">
          <strong>Testing progress</strong>
          <span>
            {testedInLayout} of {totalKeys} keys detected · {percent}%
          </span>
        </div>
        <div className="kb-track">
          <div className="kb-fill" style={{ width: `${progress}%` }} />
        </div>
        {percent >= 100 && (
          <div className="kb-success">
            <IconCheck />
            <span>Every key on this layout has been detected. Nice board!</span>
          </div>
        )}
      </div>

      {/* ---------------- Toolbar ---------------- */}
      <div className="kb-toolbar">
        <div className="kb-segmented" role="group" aria-label="Keyboard layout">
          {(Object.keys(LAYOUTS) as LayoutId[]).map((id) => (
            <button
              key={id}
              type="button"
              className={layout === id ? "is-active" : ""}
              onClick={() => setLayout(id)}
              aria-pressed={layout === id}
            >
              {LAYOUTS[id].name}
              <em>{LAYOUTS[id].hint}</em>
            </button>
          ))}
        </div>

        <div className="kb-search">
          <IconSearch />
          <input
            type="text"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a key…"
            aria-label="Search for a key by name or code"
            autoComplete="off"
            spellCheck={false}
          />
          {query && (
            <button
              type="button"
              className="kb-search-clear"
              onClick={() => setQuery("")}
              aria-label="Clear search"
            >
              ×
            </button>
          )}
        </div>

        <div className="kb-toggles">
          <button
            type="button"
            className={`kb-toggle ${sound ? "is-on" : ""}`}
            onClick={() => setSound((v) => !v)}
            aria-pressed={sound}
            title="Key click sound"
          >
            {sound ? <IconSoundOn /> : <IconSoundOff />}
            <span>Sound</span>
          </button>

          <button
            type="button"
            className={`kb-toggle ${heatmap ? "is-on" : ""}`}
            onClick={() => setHeatmap((v) => !v)}
            aria-pressed={heatmap}
            title="Colour keys by how often they were pressed"
          >
            <IconFlame />
            <span>Heatmap</span>
          </button>

          <button
            type="button"
            className="kb-toggle kb-toggle-icon"
            onClick={() =>
              setTheme((t) => (t === "light" ? "dark" : "light"))
            }
            title="Toggle colour theme"
            aria-label="Toggle colour theme"
          >
            {theme === "light" ? <IconMoon /> : <IconSun />}
          </button>
        </div>
      </div>

      {/* ---------------- Keyboard stage ---------------- */}
      <div className="kb-stage">
        <div className="kb-focus">
          <i className={`kb-pulse ${windowFocused ? "is-live" : ""}`} />
          <span>
            {windowFocused
              ? "Keyboard detection is live — just start pressing keys"
              : "Click anywhere on this panel to resume detection"}
          </span>
        </div>

        <div className="kb-scroll">
          <div className="kb-board">
            <div className="kb-func-row">
              {FUNCTION_ROW.map(renderRowItem)}
            </div>

            <div className="kb-body">
              <div className="kb-main">
                {MAIN_ROWS.map((row, rowIndex) => (
                  <div className="kb-row" key={`row-${rowIndex}`}>
                    {row.map(renderRowItem)}
                  </div>
                ))}
              </div>

              {layout !== "compact" && (
                <div className="kb-nav">
                  <div className="kb-row">
                    {NAV_TOP.map((key) => renderKey(key))}
                  </div>
                  {NAV_GRID.map((row, rowIndex) => (
                    <div className="kb-row" key={`nav-${rowIndex}`}>
                      {row.map((key, colIndex) =>
                        key ? (
                          renderKey(key)
                        ) : (
                          <span
                            key={`ghost-${rowIndex}-${colIndex}`}
                            className="kb-key kb-key-ghost"
                            aria-hidden="true"
                          />
                        )
                      )}
                    </div>
                  ))}
                </div>
              )}

              {layout === "full" && (
                <div className="kb-pad">
                  {NUMPAD.map((key) =>
                    renderKey(key, {
                      gridColumn: `${key.col} / span ${key.colSpan ?? 1}`,
                      gridRow: `${key.row} / span ${key.rowSpan ?? 1}`,
                    })
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ---------------- Legend ---------------- */}
      <div className="kb-legend">
        <span>
          <i className="kb-swatch kb-swatch-default" /> Not tested
        </span>
        <span>
          <i className="kb-swatch kb-swatch-tested" /> Tested
        </span>
        <span>
          <i className="kb-swatch kb-swatch-pressed" /> Currently pressed
        </span>
        <span className="kb-legend-right">
          {totalPresses} total key presses recorded
        </span>
      </div>

      {/* ---------------- Activity + extra keys ---------------- */}
      <div className="kb-lower">
        <section className="kb-panel">
          <div className="kb-panel-head">
            <h3>Activity log</h3>
            <span>{history.length ? `${history.length} recent` : "waiting"}</span>
          </div>

          {history.length === 0 ? (
            <p className="kb-empty">
              Press any key to start. Events appear here in real time with their
              raw <code>event.code</code>.
            </p>
          ) : (
            <ul className="kb-log">
              {history.map((item) => (
                <li key={item.id}>
                  <span className="kb-log-key">{item.key}</span>
                  <code className="kb-log-code">{item.code}</code>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="kb-panel">
          <div className="kb-panel-head">
            <h3>Extra keys detected</h3>
            <span>{unknownList.length}</span>
          </div>

          {unknownList.length === 0 ? (
            <p className="kb-empty">
              Keys outside the standard layout — media controls, macro keys,
              vendor hotkeys — will appear here.
            </p>
          ) : (
            <div className="kb-chips">
              {unknownList.map(([code, label]) => (
                <span className="kb-chip" key={code}>
                  {label}
                  <em>{code}</em>
                </span>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* ---------------- Instructions ---------------- */}
      <section className="kb-instructions">
        <h3>How to test your keyboard</h3>
        <div className="kb-steps">
          {[
            "Click anywhere on the keyboard panel above so the page has focus.",
            "Press every key on your physical keyboard, one at a time.",
            "Detected keys turn green — anything still white is untested.",
            "Hold several keys at once to check anti-ghosting and NKRO.",
            "Use the heatmap to see your most-pressed keys, then export the report.",
          ].map((step, index) => (
            <div className="kb-step" key={index}>
              <span className="kb-step-index">{index + 1}</span>
              <p>{step}</p>
            </div>
          ))}
        </div>
      </section>

      <p className="kb-note">
        <strong>Note:</strong> Some browser, operating-system and hardware
        shortcuts are intercepted before they reach this page. Certain special
        keys, multimedia keys, Fn-layer combinations and laptop-specific
        functions may not be detectable from a web browser.
      </p>

      {/* ---------------- Styles ---------------- */}
      <style jsx>{`
        .kb-tool {
          --u: 44px;
          --g: calc(var(--u) * 0.14);
          --kw: calc(var(--u) - var(--g));
          --kh: calc(var(--u) * 0.94);

          --accent: #ff5a1f;
          --accent-2: #e64a14;
          --accent-soft: rgba(255, 90, 31, 0.1);
          --accent-ring: rgba(255, 90, 31, 0.3);

          --bg: #fbfbfd;
          --surface: #ffffff;
          --surface-2: #f3f4f8;
          --border: #e6e8ef;
          --border-2: #d8dbe4;

          --text: #14161c;
          --text-2: #5d6270;
          --text-3: #8b90a0;

          --key-bg: #ffffff;
          --key-border: #dcdfe8;
          --key-text: #3b3f4b;
          --key-edge: #d3d7e2;
          --key-shadow: rgba(20, 22, 28, 0.08);

          --tested-bg: #e9f8ef;
          --tested-border: #7cc99b;
          --tested-text: #1d7a45;

          --ok: #16a34a;

          box-sizing: border-box;
          width: 100%;
          padding: clamp(16px, 2.4vw, 30px);
          border: 1px solid var(--border);
          border-radius: 22px;
          background: var(--bg);
          color: var(--text);
          font-family: inherit;
          line-height: 1.5;
          transition: background 0.25s ease, border-color 0.25s ease,
            color 0.25s ease;
        }

        .kb-tool[data-theme="dark"] {
          --bg: #0e1015;
          --surface: #161922;
          --surface-2: #1b1f2a;
          --border: #262b38;
          --border-2: #333a4a;

          --text: #eef1f7;
          --text-2: #a2a9ba;
          --text-3: #717988;

          --key-bg: #1c212c;
          --key-border: #2e3444;
          --key-text: #d6dae4;
          --key-edge: #090b10;
          --key-shadow: rgba(0, 0, 0, 0.5);

          --tested-bg: #12301f;
          --tested-border: #2f7a4c;
          --tested-text: #77dfa0;

          --accent-soft: rgba(255, 90, 31, 0.16);
        }

        .kb-tool *,
        .kb-tool *::before,
        .kb-tool *::after {
          box-sizing: border-box;
        }

        /* ---------------- header ---------------- */

        .kb-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 20px;
          flex-wrap: wrap;
          margin-bottom: 22px;
        }

        .kb-title-block {
          min-width: 240px;
          flex: 1 1 340px;
        }

        .kb-eyebrow {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          color: var(--accent-2);
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1.3px;
          text-transform: uppercase;
        }

        .kb-eyebrow-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: linear-gradient(135deg, var(--accent), var(--accent-2));
          box-shadow: 0 0 0 3px var(--accent-soft);
        }

        .kb-title-block h2 {
          margin: 9px 0 8px;
          font-size: clamp(22px, 3.4vw, 30px);
          line-height: 1.15;
          font-weight: 800;
          letter-spacing: -0.02em;
        }

        .kb-title-block p {
          margin: 0;
          max-width: 62ch;
          color: var(--text-2);
          font-size: 14px;
        }

        .kb-header-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .kb-btn {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 9px 14px;
          border: 1px solid var(--border-2);
          border-radius: 10px;
          background: var(--surface);
          color: var(--text-2);
          font-size: 13px;
          font-weight: 650;
          cursor: pointer;
          white-space: nowrap;
          transition: color 0.15s ease, border-color 0.15s ease,
            background 0.15s ease, box-shadow 0.15s ease, transform 0.1s ease;
        }

        .kb-btn:hover {
          color: var(--accent-2);
          border-color: var(--accent);
          box-shadow: 0 4px 14px var(--accent-soft);
        }

        .kb-btn:active {
          transform: translateY(1px);
        }

        .kb-btn:focus-visible {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
        }

        .kb-btn-primary {
          background: linear-gradient(135deg, var(--accent), var(--accent-2));
          border-color: transparent;
          color: #fff;
          box-shadow: 0 6px 18px rgba(230, 74, 20, 0.32);
        }

        .kb-btn-primary:hover {
          color: #fff;
          border-color: transparent;
          box-shadow: 0 8px 24px rgba(230, 74, 20, 0.42);
        }

        /* ---------------- stats ---------------- */

        .kb-stats {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 10px;
          margin-bottom: 14px;
        }

        .kb-stat {
          padding: 14px 15px;
          border: 1px solid var(--border);
          border-radius: 14px;
          background: var(--surface);
          min-width: 0;
          transition: background 0.25s ease, border-color 0.25s ease;
        }

        .kb-stat-label {
          display: block;
          color: var(--text-3);
          font-size: 11.5px;
          font-weight: 600;
          letter-spacing: 0.02em;
          margin-bottom: 7px;
        }

        .kb-stat-value {
          display: flex;
          align-items: baseline;
          gap: 6px;
          font-size: 22px;
          font-weight: 800;
          letter-spacing: -0.02em;
          overflow: hidden;
        }

        .kb-stat-value em {
          font-style: normal;
          font-size: 12px;
          font-weight: 600;
          color: var(--text-3);
        }

        .kb-stat-value .kb-stat-ok {
          padding: 2px 7px;
          border-radius: 999px;
          background: var(--tested-bg);
          border: 1px solid var(--tested-border);
          color: var(--tested-text);
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.04em;
          text-transform: uppercase;
        }

        .kb-truncate {
          display: block;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        /* ---------------- progress ---------------- */

        .kb-progress {
          margin-bottom: 18px;
        }

        .kb-progress-head {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 9px;
          font-size: 12.5px;
        }

        .kb-progress-head strong {
          font-size: 13px;
          font-weight: 700;
        }

        .kb-progress-head span {
          color: var(--text-3);
        }

        .kb-track {
          height: 10px;
          border-radius: 999px;
          background: var(--surface-2);
          overflow: hidden;
          border: 1px solid var(--border);
        }

        .kb-fill {
          height: 100%;
          border-radius: inherit;
          background: linear-gradient(90deg, var(--accent), var(--accent-2));
          box-shadow: 0 0 14px rgba(255, 90, 31, 0.55);
          transition: width 0.28s cubic-bezier(0.4, 0, 0.2, 1);
        }

        .kb-success {
          display: flex;
          align-items: center;
          gap: 9px;
          margin-top: 11px;
          padding: 10px 13px;
          border-radius: 11px;
          background: var(--tested-bg);
          border: 1px solid var(--tested-border);
          color: var(--tested-text);
          font-size: 12.5px;
          font-weight: 600;
        }

        /* ---------------- toolbar ---------------- */

        .kb-toolbar {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
          margin-bottom: 14px;
        }

        .kb-segmented {
          display: inline-flex;
          padding: 3px;
          gap: 2px;
          border-radius: 11px;
          background: var(--surface-2);
          border: 1px solid var(--border);
        }

        .kb-segmented button {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 7px 12px;
          border: none;
          border-radius: 8px;
          background: transparent;
          color: var(--text-2);
          font-size: 12.5px;
          font-weight: 650;
          cursor: pointer;
          transition: background 0.15s ease, color 0.15s ease,
            box-shadow 0.15s ease;
        }

        .kb-segmented button em {
          font-style: normal;
          font-size: 10.5px;
          font-weight: 600;
          color: var(--text-3);
        }

        .kb-segmented button:hover {
          color: var(--text);
        }

        .kb-segmented button.is-active {
          background: var(--surface);
          color: var(--accent-2);
          box-shadow: 0 1px 4px rgba(20, 22, 28, 0.1);
        }

        .kb-segmented button.is-active em {
          color: var(--accent);
        }

        .kb-search {
          display: flex;
          align-items: center;
          gap: 8px;
          flex: 1 1 180px;
          max-width: 280px;
          padding: 0 11px;
          height: 38px;
          border-radius: 11px;
          border: 1px solid var(--border);
          background: var(--surface);
          color: var(--text-3);
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }

        .kb-search:focus-within {
          border-color: var(--accent);
          box-shadow: 0 0 0 3px var(--accent-soft);
        }

        .kb-search input {
          flex: 1;
          min-width: 0;
          border: none;
          outline: none;
          background: transparent;
          color: var(--text);
          font-size: 13px;
          font-family: inherit;
        }

        .kb-search input::placeholder {
          color: var(--text-3);
        }

        .kb-search-clear {
          border: none;
          background: transparent;
          color: var(--text-3);
          font-size: 17px;
          line-height: 1;
          cursor: pointer;
          padding: 0 2px;
        }

        .kb-search-clear:hover {
          color: var(--accent-2);
        }

        .kb-toggles {
          display: flex;
          gap: 6px;
          margin-left: auto;
        }

        .kb-toggle {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 38px;
          padding: 0 12px;
          border-radius: 11px;
          border: 1px solid var(--border);
          background: var(--surface);
          color: var(--text-2);
          font-size: 12.5px;
          font-weight: 650;
          cursor: pointer;
          transition: all 0.15s ease;
        }

        .kb-toggle:hover {
          border-color: var(--border-2);
          color: var(--text);
        }

        .kb-toggle.is-on {
          background: var(--accent-soft);
          border-color: var(--accent);
          color: var(--accent-2);
        }

        .kb-toggle-icon {
          padding: 0 10px;
        }

        /* ---------------- stage ---------------- */

        .kb-stage {
          padding: 16px;
          border-radius: 16px;
          border: 1px solid var(--border);
          background: var(--surface-2);
          transition: background 0.25s ease, border-color 0.25s ease;
        }

        .kb-focus {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          margin-bottom: 14px;
          font-size: 12px;
          color: var(--text-3);
          text-align: center;
        }

        .kb-pulse {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--text-3);
          flex: none;
        }

        .kb-pulse.is-live {
          background: var(--ok);
          box-shadow: 0 0 0 0 rgba(22, 163, 74, 0.55);
          animation: kb-pulse 1.8s ease-out infinite;
        }

        @keyframes kb-pulse {
          0% {
            box-shadow: 0 0 0 0 rgba(22, 163, 74, 0.5);
          }
          70% {
            box-shadow: 0 0 0 8px rgba(22, 163, 74, 0);
          }
          100% {
            box-shadow: 0 0 0 0 rgba(22, 163, 74, 0);
          }
        }

        .kb-scroll {
          overflow-x: auto;
          overflow-y: hidden;
          padding-bottom: 4px;
          scrollbar-width: thin;
        }

        .kb-board {
          width: max-content;
          margin: 0 auto;
        }

        .kb-func-row,
        .kb-row {
          display: flex;
          gap: var(--g);
        }

        .kb-func-row {
          margin-bottom: calc(var(--u) * 0.55);
        }

        .kb-body {
          display: flex;
          align-items: flex-start;
          gap: calc(var(--u) * 0.62);
        }

        .kb-main,
        .kb-nav {
          display: flex;
          flex-direction: column;
          gap: var(--g);
        }

        .kb-pad {
          display: grid;
          grid-template-columns: repeat(4, var(--kw));
          grid-auto-rows: var(--kh);
          gap: var(--g);
        }

        .kb-pad .kb-key {
          width: 100%;
          height: 100%;
        }

        /* ---------------- keycaps ---------------- */

        .kb-key {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          width: calc(var(--u) * var(--w, 1) - var(--g));
          height: var(--kh);
          flex: 0 0 auto;
          padding: 0 3px;
          border-radius: calc(var(--u) * 0.17);
          border: 1px solid var(--key-border);
          background: var(--key-bg);
          color: var(--key-text);
          font-size: clamp(8px, calc(var(--u) * 0.245), 12.5px);
          font-weight: 650;
          letter-spacing: 0.01em;
          white-space: nowrap;
          overflow: hidden;
          user-select: none;
          -webkit-user-select: none;
          box-shadow: 0 1px 0 var(--key-edge), 0 2px 4px var(--key-shadow);
          transition: background 0.12s ease, border-color 0.12s ease,
            color 0.12s ease, box-shadow 0.12s ease, transform 0.08s ease,
            opacity 0.15s ease;
        }

        .kb-key-label {
          overflow: hidden;
          text-overflow: ellipsis;
          pointer-events: none;
        }

        .kb-key-badge {
          position: absolute;
          top: 2px;
          right: 3px;
          font-size: 8px;
          font-weight: 800;
          opacity: 0.75;
          line-height: 1;
          pointer-events: none;
        }

        .kb-spacer {
          width: calc(var(--u) * var(--w, 1) - var(--g));
          flex: 0 0 auto;
        }

        .kb-key-ghost {
          background: transparent;
          border-color: transparent;
          box-shadow: none;
        }

        .kb-key.is-tested {
          background: var(--tested-bg);
          border-color: var(--tested-border);
          color: var(--tested-text);
        }

        .kb-key.is-heat {
          background: var(--heat-bg);
          border-color: var(--heat-border);
          color: var(--heat-text);
        }

        .kb-key.is-match {
          border-color: var(--accent);
          box-shadow: 0 0 0 2px var(--accent-ring),
            0 2px 4px var(--key-shadow);
        }

        .kb-key.is-dim {
          opacity: 0.32;
        }

        .kb-key.is-pressed {
          background: linear-gradient(180deg, #ff6a34, var(--accent-2));
          border-color: var(--accent-2);
          color: #ffffff;
          transform: translateY(1px);
          box-shadow: 0 0 0 1px rgba(255, 90, 31, 0.35),
            0 6px 18px rgba(230, 74, 20, 0.45);
        }

        /* ---------------- legend ---------------- */

        .kb-legend {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 16px;
          margin: 14px 0 20px;
          font-size: 12px;
          color: var(--text-2);
        }

        .kb-legend span {
          display: inline-flex;
          align-items: center;
          gap: 7px;
        }

        .kb-legend-right {
          margin-left: auto;
          color: var(--text-3);
        }

        .kb-swatch {
          width: 13px;
          height: 13px;
          border-radius: 4px;
          border: 1px solid var(--key-border);
          display: inline-block;
        }

        .kb-swatch-default {
          background: var(--key-bg);
        }

        .kb-swatch-tested {
          background: var(--tested-bg);
          border-color: var(--tested-border);
        }

        .kb-swatch-pressed {
          background: linear-gradient(180deg, #ff6a34, var(--accent-2));
          border-color: var(--accent-2);
        }

        /* ---------------- panels ---------------- */

        .kb-lower {
          display: grid;
          grid-template-columns: 1.15fr 1fr;
          gap: 12px;
          margin-bottom: 22px;
        }

        .kb-panel {
          padding: 16px;
          border: 1px solid var(--border);
          border-radius: 14px;
          background: var(--surface);
          min-width: 0;
          transition: background 0.25s ease, border-color 0.25s ease;
        }

        .kb-panel-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 12px;
        }

        .kb-panel-head h3 {
          margin: 0;
          font-size: 13.5px;
          font-weight: 750;
          letter-spacing: -0.01em;
        }

        .kb-panel-head span {
          font-size: 11px;
          font-weight: 700;
          color: var(--text-3);
          padding: 2px 8px;
          border-radius: 999px;
          background: var(--surface-2);
          border: 1px solid var(--border);
        }

        .kb-empty {
          margin: 0;
          font-size: 12.5px;
          line-height: 1.65;
          color: var(--text-3);
        }

        .kb-empty code {
          padding: 1px 5px;
          border-radius: 5px;
          background: var(--surface-2);
          border: 1px solid var(--border);
          font-size: 11.5px;
          color: var(--text-2);
        }

        .kb-log {
          display: flex;
          flex-direction: column;
          gap: 5px;
          margin: 0;
          padding: 0;
          list-style: none;
          max-height: 208px;
          overflow-y: auto;
          scrollbar-width: thin;
        }

        .kb-log li {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 6px 10px;
          border-radius: 8px;
          background: var(--surface-2);
          border: 1px solid var(--border);
          animation: kb-slide-in 0.18s ease-out;
        }

        @keyframes kb-slide-in {
          from {
            opacity: 0;
            transform: translateY(-4px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        .kb-log-key {
          font-size: 12.5px;
          font-weight: 750;
          color: var(--text);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .kb-log-code {
          font-size: 10.5px;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          color: var(--text-3);
          white-space: nowrap;
        }

        .kb-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }

        .kb-chip {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 10px;
          border-radius: 999px;
          background: var(--accent-soft);
          border: 1px solid var(--accent-ring);
          color: var(--accent-2);
          font-size: 11.5px;
          font-weight: 700;
        }

        .kb-chip em {
          font-style: normal;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 10px;
          font-weight: 600;
          opacity: 0.75;
        }

        /* ---------------- instructions ---------------- */

        .kb-instructions {
          padding: 18px;
          border: 1px solid var(--border);
          border-radius: 14px;
          background: var(--surface);
          transition: background 0.25s ease, border-color 0.25s ease;
        }

        .kb-instructions h3 {
          margin: 0 0 14px;
          font-size: 14.5px;
          font-weight: 750;
          letter-spacing: -0.01em;
        }

        .kb-steps {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
          gap: 12px;
        }

        .kb-step {
          display: flex;
          align-items: flex-start;
          gap: 10px;
        }

        .kb-step-index {
          flex: none;
          width: 22px;
          height: 22px;
          display: grid;
          place-items: center;
          border-radius: 7px;
          background: linear-gradient(135deg, var(--accent), var(--accent-2));
          color: #fff;
          font-size: 11px;
          font-weight: 800;
          box-shadow: 0 3px 9px rgba(230, 74, 20, 0.32);
        }

        .kb-step p {
          margin: 0;
          font-size: 12.5px;
          line-height: 1.6;
          color: var(--text-2);
        }

        .kb-note {
          margin: 16px 0 0;
          font-size: 12px;
          line-height: 1.7;
          color: var(--text-3);
        }

        .kb-note strong {
          color: var(--text-2);
        }

        /* ---------------- responsive ---------------- */

        @media (max-width: 1180px) {
          .kb-tool {
            --u: 38px;
          }
        }

        @media (max-width: 980px) {
          .kb-tool {
            --u: 33px;
          }
          .kb-stats {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .kb-lower {
            grid-template-columns: 1fr;
          }
        }

        @media (max-width: 820px) {
          .kb-tool {
            --u: 29px;
          }
          .kb-toggles {
            margin-left: 0;
          }
          .kb-search {
            max-width: none;
          }
        }

        @media (max-width: 640px) {
          .kb-tool {
            --u: 26px;
            border-radius: 16px;
            padding: 14px;
          }
          .kb-header {
            flex-direction: column;
          }
          .kb-header-actions {
            width: 100%;
          }
          .kb-btn {
            flex: 1 1 auto;
            justify-content: center;
          }
          .kb-stat-value {
            font-size: 19px;
          }
          .kb-stage {
            padding: 10px;
          }
          .kb-legend-right {
            margin-left: 0;
            flex-basis: 100%;
          }
          .kb-segmented {
            width: 100%;
          }
          .kb-segmented button {
            flex: 1;
            justify-content: center;
          }
          .kb-segmented button em {
            display: none;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .kb-key,
          .kb-fill,
          .kb-pulse,
          .kb-log li {
            transition: none !important;
            animation: none !important;
          }
        }
      `}</style>
    </div>
  );
}