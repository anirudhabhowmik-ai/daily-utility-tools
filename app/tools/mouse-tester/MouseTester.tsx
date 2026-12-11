"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/* -------------------------------------------------------------------------- */
/*                                   types                                    */
/* -------------------------------------------------------------------------- */

type MouseButtonName = "left" | "middle" | "right" | "back" | "forward";

type LogType = "click" | "double" | "drag" | "scroll";

type LogEntry = {
  id: number;
  time: string;
  type: LogType;
  label: string;
  detail: string;
};

type Ripple = { id: number; x: number; y: number };

const BUTTON_MAP: Record<number, MouseButtonName> = {
  0: "left",
  1: "middle",
  2: "right",
  3: "back",
  4: "forward",
};

const BUTTON_LABELS: Record<MouseButtonName, string> = {
  left: "Left button",
  middle: "Middle button",
  right: "Right button",
  back: "Back button",
  forward: "Forward button",
};

const BUTTON_ORDER: MouseButtonName[] = [
  "left",
  "middle",
  "right",
  "back",
  "forward",
];

const DOUBLE_CLICK_MS = 400;

const emptyClicks = (): Record<MouseButtonName, number> => ({
  left: 0,
  middle: 0,
  right: 0,
  back: 0,
  forward: 0,
});

/* -------------------------------------------------------------------------- */
/*                                 component                                  */
/* -------------------------------------------------------------------------- */

export default function MouseTester() {
  /* ------------------------------- counters ------------------------------- */
  const [clicks, setClicks] = useState(emptyClicks);
  const [pressed, setPressed] = useState<Set<MouseButtonName>>(new Set());
  const [lastButton, setLastButton] = useState("None");
  const [lastHold, setLastHold] = useState<{
    button: MouseButtonName;
    duration: number;
  } | null>(null);

  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [movements, setMovements] = useState(0);
  const [distance, setDistance] = useState(0);
  const [speed, setSpeed] = useState(0);
  const [maxSpeed, setMaxSpeed] = useState(0);
  const [pollingRate, setPollingRate] = useState(0);

  const [scrollEvents, setScrollEvents] = useState(0);
  const [scrollDelta, setScrollDelta] = useState(0);
  const [scrollDirection, setScrollDirection] = useState<
    "up" | "down" | "none"
  >("none");

  const [cps, setCps] = useState(0);
  const [maxCps, setMaxCps] = useState(0);
  const [doubleClicks, setDoubleClicks] = useState(0);
  const [lastDoubleInterval, setLastDoubleInterval] = useState<number | null>(
    null
  );

  const [isInside, setIsInside] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [events, setEvents] = useState<LogEntry[]>([]);
  const [ripples, setRipples] = useState<Ripple[]>([]);

  /* --------------------------------- refs --------------------------------- */
  const trackRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef(0);

  const posRef = useRef({ x: 0, y: 0 });
  const lastMoveRef = useRef({ x: 0, y: 0, time: 0 });
  const moveStatsRef = useRef({
    count: 0,
    distance: 0,
    speed: 0,
    maxSpeed: 0,
    lastMove: 0,
  });
  const moveTimesRef = useRef<number[]>([]);
  const clickTimesRef = useRef<number[]>([]);
  const pressStartRef = useRef<Record<string, number>>({});
  const dragRef = useRef<{ x: number; y: number; active: boolean } | null>(null);
  const lastClickRef = useRef({ button: -1, time: 0 });
  const scrollLogRef = useRef(0);
  const logIdRef = useRef(0);
  const rippleIdRef = useRef(0);

  /* -------------------------------- helpers ------------------------------- */
  const isPressed = (button: MouseButtonName) => pressed.has(button);

  const pushEvent = useCallback(
    (type: LogType, label: string, detail: string) => {
      const now = new Date();
      const pad = (n: number, len = 2) => String(n).padStart(len, "0");
      const time = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(
        now.getSeconds()
      )}.${pad(now.getMilliseconds(), 3)}`;

      logIdRef.current += 1;
      const entry: LogEntry = {
        id: logIdRef.current,
        time,
        type,
        label,
        detail,
      };

      setEvents((prev) => [entry, ...prev].slice(0, 10));
    },
    []
  );

  const releaseButton = useCallback(
    (name: MouseButtonName) => {
      const start = pressStartRef.current[name];
      if (start != null) {
        const duration = Math.round(performance.now() - start);
        setLastHold({ button: name, duration });
        delete pressStartRef.current[name];
      }

      setPressed((prev) => {
        if (!prev.has(name)) return prev;
        const next = new Set(prev);
        next.delete(name);
        return next;
      });

      dragRef.current = null;
      setIsDragging(false);
    },
    []
  );

  /* ------------------------------ mouse down ------------------------------ */
  const handleMouseDown = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const name = BUTTON_MAP[event.button];
      if (!name) return;

      // stops text selection, middle-click autoscroll and native drag
      event.preventDefault();

      const now = performance.now();
      const rect = event.currentTarget.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;

      /* ripple */
      rippleIdRef.current += 1;
      const rippleId = rippleIdRef.current;
      setRipples((prev) => [...prev.slice(-5), { id: rippleId, x, y }]);
      window.setTimeout(() => {
        setRipples((prev) => prev.filter((r) => r.id !== rippleId));
      }, 700);

      /* counters */
      setClicks((prev) => ({ ...prev, [name]: prev[name] + 1 }));
      setPressed((prev) => {
        const next = new Set(prev);
        next.add(name);
        return next;
      });
      setLastButton(BUTTON_LABELS[name]);

      pressStartRef.current[name] = now;
      dragRef.current = { x, y, active: false };

      /* cps */
      const times = clickTimesRef.current;
      times.push(now);
      while (times.length && now - times[0] > 1000) times.shift();
      const currentCps = times.length;
      setCps(currentCps);
      setMaxCps((prev) => Math.max(prev, currentCps));

      /* double click */
      const last = lastClickRef.current;
      if (last.button === event.button && now - last.time <= DOUBLE_CLICK_MS) {
        const gap = Math.round(now - last.time);
        setDoubleClicks((prev) => prev + 1);
        setLastDoubleInterval(gap);
        pushEvent("double", "Double click", `${BUTTON_LABELS[name]} · ${gap} ms`);
        lastClickRef.current = { button: -1, time: 0 };
      } else {
        pushEvent("click", "Button down", BUTTON_LABELS[name]);
        lastClickRef.current = { button: event.button, time: now };
      }
    },
    [pushEvent]
  );

  /* ------------------------------ mouse move ------------------------------ */
  const handleMouseMove = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const rect = event.currentTarget.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const now = performance.now();

      /* position — rAF throttled so 1000 Hz mice don't kill the UI */
      posRef.current = { x: Math.round(x), y: Math.round(y) };
      if (!rafRef.current) {
        rafRef.current = requestAnimationFrame(() => {
          rafRef.current = 0;
          setPosition({ ...posRef.current });
        });
      }

      const stats = moveStatsRef.current;
      stats.count += 1;
      stats.lastMove = now;
      moveTimesRef.current.push(now);

      const prev = lastMoveRef.current;
      if (prev.time) {
        const dx = x - prev.x;
        const dy = y - prev.y;
        const dist = Math.hypot(dx, dy);
        stats.distance += dist;

        const dt = now - prev.time;
        if (dt > 0 && dt < 120) {
          const instant = (dist / dt) * 1000;
          stats.speed = stats.speed
            ? stats.speed * 0.75 + instant * 0.25
            : instant;
          if (stats.speed > stats.maxSpeed) stats.maxSpeed = stats.speed;
        }

        /* drag detection */
        const drag = dragRef.current;
        if (
          drag &&
          !drag.active &&
          Object.keys(pressStartRef.current).length > 0 &&
          Math.hypot(x - drag.x, y - drag.y) > 6
        ) {
          drag.active = true;
          setIsDragging(true);
          pushEvent("drag", "Drag detected", `Started at ${drag.x}, ${drag.y}`);
        }
      }

      lastMoveRef.current = { x, y, time: now };
    },
    [pushEvent]
  );

  /* ------------------------------ wheel (non-passive) --------------------- */
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();

      const delta =
        event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;

      setScrollEvents((prev) => prev + 1);
      setScrollDelta((prev) => prev + Math.round(delta));
      setScrollDirection(delta < 0 ? "up" : delta > 0 ? "down" : "none");

      const now = performance.now();
      if (now - scrollLogRef.current > 200) {
        scrollLogRef.current = now;
        pushEvent(
          "scroll",
          delta < 0 ? "Scroll up" : "Scroll down",
          `${Math.abs(Math.round(delta))} px`
        );
      }
    };

    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [pushEvent]);

  /* ---------------------- global release / blur handling ------------------ */
  useEffect(() => {
    const handleUp = (event: MouseEvent) => {
      const name = BUTTON_MAP[event.button];
      if (!name) return;

      // stop browser back/forward navigation on side buttons
      if (
        (event.button === 3 || event.button === 4) &&
        trackRef.current?.contains(event.target as Node)
      ) {
        event.preventDefault();
      }

      releaseButton(name);
    };

    const handleBlur = () => {
      setPressed(new Set());
      pressStartRef.current = {};
      dragRef.current = null;
      setIsDragging(false);
    };

    window.addEventListener("mouseup", handleUp);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("mouseup", handleUp);
      window.removeEventListener("blur", handleBlur);
    };
  }, [releaseButton]);

  /* --------------------------- 100 ms stats tick -------------------------- */
  useEffect(() => {
    const id = window.setInterval(() => {
      const now = performance.now();

      const moveTimes = moveTimesRef.current;
      while (moveTimes.length && now - moveTimes[0] > 1000) moveTimes.shift();

      const stats = moveStatsRef.current;
      if (now - stats.lastMove > 160) stats.speed = 0;

      setMovements(stats.count);
      setDistance(Math.round(stats.distance));
      setSpeed(Math.round(stats.speed));
      setMaxSpeed(Math.round(stats.maxSpeed));
      setPollingRate(moveTimes.length);

      const clickTimes = clickTimesRef.current;
      while (clickTimes.length && now - clickTimes[0] > 1000) clickTimes.shift();
      setCps(clickTimes.length);
    }, 100);

    return () => window.clearInterval(id);
  }, []);

  /* ----------------------------- raf cleanup ------------------------------ */
  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  /* -------------------------------- reset --------------------------------- */
  const resetTest = useCallback(() => {
    setClicks(emptyClicks());
    setPressed(new Set());
    setLastButton("None");
    setLastHold(null);

    setPosition({ x: 0, y: 0 });
    setMovements(0);
    setDistance(0);
    setSpeed(0);
    setMaxSpeed(0);
    setPollingRate(0);

    setScrollEvents(0);
    setScrollDelta(0);
    setScrollDirection("none");

    setCps(0);
    setMaxCps(0);
    setDoubleClicks(0);
    setLastDoubleInterval(null);

    setIsDragging(false);
    setEvents([]);
    setRipples([]);

    lastClickRef.current = { button: -1, time: 0 };
    pressStartRef.current = {};
    clickTimesRef.current = [];
    moveTimesRef.current = [];
    moveStatsRef.current = {
      count: 0,
      distance: 0,
      speed: 0,
      maxSpeed: 0,
      lastMove: 0,
    };
    posRef.current = { x: 0, y: 0 };
    lastMoveRef.current = { x: 0, y: 0, time: 0 };
    dragRef.current = null;
    scrollLogRef.current = 0;
    logIdRef.current = 0;
    rippleIdRef.current = 0;
  }, []);

  const totalClicks = BUTTON_ORDER.reduce(
    (sum, key) => sum + clicks[key],
    0
  );

  /* -------------------------------- render -------------------------------- */
  return (
    <div className="mt-root">
      {/* ------------------------------ header ------------------------------ */}
      <header className="mt-header">
        <div className="mt-header-text">
          <span className="mt-eyebrow">Hardware test suite</span>
          <h2 className="mt-title">
            Mouse Tester <span>Pro</span>
          </h2>
          <p className="mt-sub">
            Full diagnostics for every button, movement, scroll and click
            speed — live in your browser, no install required.
          </p>
        </div>

        <button type="button" className="mt-reset" onClick={resetTest}>
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M3 12a9 9 0 1 0 3-6.7" />
            <path d="M3 4v5h5" />
          </svg>
          Reset test
        </button>
      </header>

      {/* ------------------------------- stats ------------------------------ */}
      <div className="mt-stats">
        <div className="mt-stat is-accent">
          <span className="mt-stat-label">Total clicks</span>
          <div className="mt-stat-value">{totalClicks}</div>
        </div>

        <div className="mt-stat">
          <span className="mt-stat-label">Clicks / sec</span>
          <div className="mt-stat-value">{cps}</div>
        </div>

        <div className="mt-stat">
          <span className="mt-stat-label">Peak CPS</span>
          <div className="mt-stat-value">{maxCps}</div>
        </div>

        <div className="mt-stat">
          <span className="mt-stat-label">Double clicks</span>
          <div className="mt-stat-value">{doubleClicks}</div>
        </div>

        <div className="mt-stat">
          <span className="mt-stat-label">Movements</span>
          <div className="mt-stat-value">{movements}</div>
        </div>

        <div className="mt-stat">
          <span className="mt-stat-label">Polling rate</span>
          <div className="mt-stat-value">
            {pollingRate}
            <em className="mt-stat-unit">Hz</em>
          </div>
        </div>

        <div className="mt-stat">
          <span className="mt-stat-label">Scroll events</span>
          <div className="mt-stat-value">{scrollEvents}</div>
        </div>

        <div className="mt-stat">
          <span className="mt-stat-label">Distance</span>
          <div className="mt-stat-value">
            {distance}
            <em className="mt-stat-unit">px</em>
          </div>
        </div>
      </div>

      {/* --------------------------- button test ---------------------------- */}
      <section className="mt-panel">
        <div className="mt-panel-head">
          <div>
            <h3>Button test</h3>
            <p>Press any button on your physical mouse inside the arena.</p>
          </div>
          <span className={`mt-pill ${isInside ? "is-live" : ""}`}>
            {isInside ? "Mouse detected" : "Waiting for input"}
          </span>
        </div>

        <div className="mt-visual">
          <div className="mt-side-stack">
            <div
              className={`mt-side-btn ${isPressed("back") ? "is-active" : ""}`}
            >
              BACK
            </div>
            <div
              className={`mt-side-btn ${
                isPressed("forward") ? "is-active" : ""
              }`}
            >
              FWD
            </div>
          </div>

          <div className="mt-mouse">
            <div className={`mt-half left ${isPressed("left") ? "is-active" : ""}`}>
              LEFT
            </div>
            <div
              className={`mt-half right ${isPressed("right") ? "is-active" : ""}`}
            >
              RIGHT
            </div>
            <div
              className={`mt-wheel ${isPressed("middle") ? "is-active" : ""}`}
            >
              <span className="mt-wheel-lines" />
            </div>
            <div className="mt-mouse-body" />
          </div>
        </div>

        <div className="mt-results">
          {BUTTON_ORDER.map((key) => (
            <div
              key={key}
              className={`mt-result ${isPressed(key) ? "is-active" : ""}`}
            >
              <span className="mt-dot" />
              <div className="mt-result-text">
                <strong>{BUTTON_LABELS[key]}</strong>
                <small>{clicks[key]} detected</small>
              </div>
              <span className="mt-count">{clicks[key]}</span>
            </div>
          ))}
        </div>
      </section>

      {/* ------------------------ movement / scroll ------------------------- */}
      <section className="mt-panel">
        <div className="mt-panel-head">
          <div>
            <h3>Movement, drag &amp; scroll test</h3>
            <p>Move, click, drag and scroll inside the arena below.</p>
          </div>
          <span className={`mt-pill ${isDragging ? "is-live" : ""}`}>
            {isDragging ? "Dragging" : "Idle"}
          </span>
        </div>

        <div
          ref={trackRef}
          className={`mt-track ${isInside ? "is-inside" : ""}`}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseEnter={() => setIsInside(true)}
          onMouseLeave={() => {
            setIsInside(false);
            setPressed(new Set());
            pressStartRef.current = {};
            dragRef.current = null;
            setIsDragging(false);
          }}
          onContextMenu={(event) => event.preventDefault()}
        >
          <div className="mt-track-center">
            <span className="mt-crosshair">+</span>
            <strong>Interact here</strong>
            <small>
              Left · Middle · Right · Back · Forward — click, drag and scroll
            </small>
          </div>

          <span className="mt-badge tl">
            X {position.x} · Y {position.y}
          </span>
          <span className="mt-badge tr">{isDragging ? "DRAG" : "HOVER"}</span>
          <span className="mt-badge bl">
            {scrollDirection === "none"
              ? "SCROLL —"
              : scrollDirection === "up"
              ? "SCROLL ↑"
              : "SCROLL ↓"}
          </span>
          <span className="mt-badge br">{speed} px/s</span>

          {ripples.map((ripple) => (
            <span
              key={ripple.id}
              className="mt-ripple"
              style={{ left: ripple.x, top: ripple.y }}
            />
          ))}
        </div>

        <div className="mt-track-foot">
          <div className="mt-foot-item">
            <span>Last button</span>
            <strong>{lastButton}</strong>
          </div>
          <div className="mt-foot-item">
            <span>Last hold</span>
            <strong>{lastHold ? `${lastHold.duration} ms` : "—"}</strong>
          </div>
          <div className="mt-foot-item">
            <span>Double-click gap</span>
            <strong>
              {lastDoubleInterval != null ? `${lastDoubleInterval} ms` : "—"}
            </strong>
          </div>
          <div className="mt-foot-item">
            <span>Scroll total</span>
            <strong>{scrollDelta} px</strong>
          </div>
        </div>
      </section>

      {/* --------------------------- log + steps ---------------------------- */}
      <div className="mt-split">
        <section className="mt-panel">
          <div className="mt-panel-head">
            <div>
              <h3>Live event log</h3>
              <p>Last 10 captured events with millisecond timestamps.</p>
            </div>
          </div>

          <ul className="mt-log">
            {events.length === 0 ? (
              <li className="mt-log-empty">
                No events yet — start clicking in the arena above.
              </li>
            ) : (
              events.map((entry) => (
                <li key={entry.id} className="mt-log-row">
                  <span className="mt-log-time">{entry.time}</span>
                  <span className="mt-log-label">{entry.label}</span>
                  <span className="mt-log-detail">{entry.detail}</span>
                </li>
              ))
            )}
          </ul>
        </section>

        <section className="mt-panel">
          <div className="mt-panel-head">
            <div>
              <h3>How to test your mouse</h3>
              <p>A quick 60-second checklist.</p>
            </div>
          </div>

          <ol className="mt-steps">
            {[
              "Move the mouse inside the arena and watch X/Y + speed.",
              "Click left, right and middle — each counter should rise.",
              "Try the side (back / forward) buttons if you have them.",
              "Double-click the same button to measure the gap in ms.",
              "Scroll up and down — direction and delta are tracked.",
              "Press reset to clear every result and start over.",
            ].map((step, index) => (
              <li key={step} className="mt-step">
                <span className="mt-step-num">{index + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <p className="mt-note">
        <strong>Note:</strong> this tool reads the mouse events your browser
        receives. Touchpads, trackpads, OS acceleration, browser restrictions
        and vendor-specific buttons may behave differently. It measures input
        events only and cannot diagnose physical hardware faults.
      </p>

      {/* -------------------------------- css ------------------------------- */}
      <style jsx>{`
        .mt-root {
          --primary: #ff5a1f;
          --primary-dark: #e64a14;
          --primary-soft: rgba(255, 90, 31, 0.1);
          --ink: #16161c;
          --muted: #6d6d78;
          --line: #e9e9ef;
          --surface: #ffffff;
          width: 100%;
          color: var(--ink);
          font-family: inherit;
          -webkit-font-smoothing: antialiased;
        }

        /* ------------------------------ header ----------------------------- */
        .mt-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 18px;
          margin-bottom: 22px;
          flex-wrap: wrap;
        }

        .mt-eyebrow {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1.4px;
          text-transform: uppercase;
          color: var(--primary-dark);
        }

        .mt-eyebrow::before {
          content: "";
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--primary);
          box-shadow: 0 0 0 4px rgba(255, 90, 31, 0.16);
          animation: mt-pulse 2s ease-in-out infinite;
        }

        .mt-title {
          font-size: clamp(24px, 3.4vw, 32px);
          font-weight: 800;
          letter-spacing: -0.7px;
          line-height: 1.1;
          margin: 10px 0 8px;
        }

        .mt-title span {
          background: linear-gradient(135deg, var(--primary), var(--primary-dark));
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
        }

        .mt-sub {
          margin: 0;
          max-width: 560px;
          font-size: 13.5px;
          line-height: 1.6;
          color: var(--muted);
        }

        .mt-reset {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          border: 1px solid var(--line);
          background: #fff;
          color: #3a3a44;
          padding: 11px 18px;
          border-radius: 11px;
          font-size: 13px;
          font-weight: 700;
          font-family: inherit;
          cursor: pointer;
          white-space: nowrap;
          box-shadow: 0 1px 2px rgba(20, 20, 40, 0.04);
          transition: border-color 0.18s, color 0.18s, box-shadow 0.18s,
            transform 0.18s;
        }

        .mt-reset:hover {
          border-color: var(--primary);
          color: var(--primary-dark);
          box-shadow: 0 8px 20px rgba(255, 90, 31, 0.16);
          transform: translateY(-1px);
        }

        .mt-reset:active {
          transform: translateY(0);
          box-shadow: 0 2px 6px rgba(255, 90, 31, 0.2);
        }

        .mt-reset:focus-visible {
          outline: 2px solid var(--primary);
          outline-offset: 2px;
        }

        /* ------------------------------- stats ----------------------------- */
        .mt-stats {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 12px;
          margin-bottom: 18px;
        }

        .mt-stat {
          position: relative;
          padding: 15px 16px;
          border-radius: 14px;
          border: 1px solid var(--line);
          background: linear-gradient(180deg, #ffffff, #fcfcfd);
          min-width: 0;
          transition: border-color 0.2s, box-shadow 0.2s, transform 0.2s;
        }

        .mt-stat:hover {
          border-color: rgba(255, 90, 31, 0.35);
          box-shadow: 0 10px 24px rgba(20, 20, 40, 0.07);
          transform: translateY(-1px);
        }

        .mt-stat.is-accent {
          background: linear-gradient(135deg, var(--primary), var(--primary-dark));
          border-color: transparent;
          box-shadow: 0 12px 26px rgba(230, 74, 20, 0.28);
        }

        .mt-stat-label {
          display: block;
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.5px;
          text-transform: uppercase;
          color: #90909c;
          margin-bottom: 8px;
        }

        .mt-stat.is-accent .mt-stat-label {
          color: rgba(255, 255, 255, 0.86);
        }

        .mt-stat-value {
          font-size: 23px;
          font-weight: 800;
          letter-spacing: -0.6px;
          font-variant-numeric: tabular-nums;
          line-height: 1.1;
        }

        .mt-stat.is-accent .mt-stat-value {
          color: #fff;
        }

        .mt-stat-unit {
          font-size: 11.5px;
          font-weight: 700;
          font-style: normal;
          color: #9a9aa5;
          margin-left: 4px;
          letter-spacing: 0;
        }

        /* ------------------------------- panel ----------------------------- */
        .mt-panel {
          background: var(--surface);
          border: 1px solid var(--line);
          border-radius: 16px;
          padding: 22px;
          margin-bottom: 18px;
          box-shadow: 0 1px 3px rgba(20, 20, 40, 0.04);
        }

        .mt-panel-head {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 14px;
          margin-bottom: 18px;
          flex-wrap: wrap;
        }

        .mt-panel-head h3 {
          font-size: 15px;
          font-weight: 750;
          letter-spacing: -0.2px;
          margin: 0 0 5px;
        }

        .mt-panel-head p {
          margin: 0;
          font-size: 12.5px;
          line-height: 1.5;
          color: var(--muted);
        }

        .mt-pill {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 7px 12px;
          border-radius: 999px;
          background: #f3f3f6;
          color: #8b8b97;
          font-size: 11.5px;
          font-weight: 700;
          white-space: nowrap;
          transition: background 0.2s, color 0.2s;
        }

        .mt-pill::before {
          content: "";
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: currentColor;
          opacity: 0.65;
        }

        .mt-pill.is-live {
          background: var(--primary-soft);
          color: var(--primary-dark);
        }

        .mt-pill.is-live::before {
          opacity: 1;
          animation: mt-pulse 1.4s ease-in-out infinite;
        }

        /* ----------------------------- mouse art --------------------------- */
        .mt-visual {
          display: flex;
          justify-content: center;
          align-items: center;
          gap: 18px;
          padding: 32px 16px;
          margin-bottom: 18px;
          border-radius: 14px;
          border: 1px solid #f1f1f5;
          background: radial-gradient(
            circle at 50% 0%,
            #fff7f2 0%,
            #fafafc 62%
          );
        }

        .mt-side-stack {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .mt-side-btn {
          width: 46px;
          height: 30px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 9px;
          border: 1px solid #e2e2e9;
          background: #f3f3f7;
          color: #9b9ba6;
          font-size: 9px;
          font-weight: 800;
          letter-spacing: 0.6px;
          transition: background 0.12s, color 0.12s, box-shadow 0.12s,
            border-color 0.12s, transform 0.12s;
        }

        .mt-side-btn.is-active {
          border-color: transparent;
          background: linear-gradient(135deg, var(--primary), var(--primary-dark));
          color: #fff;
          box-shadow: 0 8px 16px rgba(230, 74, 20, 0.3);
          transform: scale(0.96);
        }

        .mt-mouse {
          position: relative;
          width: 128px;
          height: 186px;
          display: grid;
          grid-template-columns: 1fr 1fr;
          grid-template-rows: 76px 1fr;
          border-radius: 62px 62px 40px 40px;
          border: 2px solid #dcdce4;
          background: linear-gradient(165deg, #fbfbfd, #ececf1);
          box-shadow: inset 0 -10px 20px rgba(20, 20, 40, 0.05),
            0 16px 32px rgba(20, 20, 40, 0.1);
          overflow: hidden;
        }

        .mt-half {
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 1.1px;
          color: #a2a2ad;
          transition: background 0.12s, color 0.12s, box-shadow 0.12s;
        }

        .mt-half.left {
          border-right: 1px solid #d5d5de;
          border-bottom: 1px solid #d5d5de;
          border-radius: 60px 0 0 0;
        }

        .mt-half.right {
          border-bottom: 1px solid #d5d5de;
          border-radius: 0 60px 0 0;
        }

        .mt-half.is-active {
          background: linear-gradient(135deg, var(--primary), var(--primary-dark));
          color: #fff;
          box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.28),
            0 6px 16px rgba(230, 74, 20, 0.3);
        }

        .mt-wheel {
          position: absolute;
          z-index: 3;
          top: 14px;
          left: 50%;
          transform: translateX(-50%);
          width: 24px;
          height: 52px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 13px;
          background: linear-gradient(180deg, #dcdce4, #bcbcc7);
          box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.7),
            0 2px 6px rgba(20, 20, 40, 0.12);
          transition: background 0.12s, box-shadow 0.12s;
        }

        .mt-wheel.is-active {
          background: linear-gradient(180deg, var(--primary), var(--primary-dark));
          box-shadow: 0 0 0 5px rgba(255, 90, 31, 0.16),
            0 6px 14px rgba(230, 74, 20, 0.35);
        }

        .mt-wheel-lines {
          width: 3px;
          height: 18px;
          border-radius: 2px;
          background: rgba(255, 255, 255, 0.9);
        }

        .mt-mouse-body {
          grid-column: 1 / 3;
          background: linear-gradient(180deg, #f5f5f8, #e9e9ef);
        }

        /* --------------------------- result cards -------------------------- */
        .mt-results {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(155px, 1fr));
          gap: 10px;
        }

        .mt-result {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 12px;
          border-radius: 12px;
          border: 1px solid var(--line);
          background: #fcfcfd;
          min-width: 0;
          transition: border-color 0.18s, background 0.18s, box-shadow 0.18s;
        }

        .mt-result.is-active {
          border-color: rgba(255, 90, 31, 0.4);
          background: rgba(255, 90, 31, 0.05);
          box-shadow: 0 8px 18px rgba(255, 90, 31, 0.12);
        }

        .mt-dot {
          width: 9px;
          height: 9px;
          flex-shrink: 0;
          border-radius: 50%;
          background: #d7d7e0;
          transition: background 0.15s, box-shadow 0.15s;
        }

        .mt-result.is-active .mt-dot {
          background: var(--primary);
          box-shadow: 0 0 0 4px rgba(255, 90, 31, 0.16);
        }

        .mt-result-text {
          flex: 1;
          min-width: 0;
        }

        .mt-result-text strong {
          display: block;
          font-size: 12px;
          font-weight: 700;
          overflow-wrap: anywhere;
        }

        .mt-result-text small {
          display: block;
          margin-top: 3px;
          font-size: 10.5px;
          color: #8f8f9b;
        }

        .mt-count {
          font-size: 16px;
          font-weight: 800;
          font-variant-numeric: tabular-nums;
        }

        /* ------------------------------ arena ------------------------------ */
        .mt-track {
          position: relative;
          min-height: 260px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 14px;
          border: 2px dashed #dedee6;
          background: radial-gradient(circle at 50% 50%, #ffffff, #fbfbfd);
          cursor: crosshair;
          user-select: none;
          overflow: hidden;
          touch-action: pan-y;
          transition: border-color 0.2s, box-shadow 0.2s;
        }

        .mt-track::before {
          content: "";
          position: absolute;
          inset: 0;
          background-image: linear-gradient(
              rgba(255, 90, 31, 0.055) 1px,
              transparent 1px
            ),
            linear-gradient(
              90deg,
              rgba(255, 90, 31, 0.055) 1px,
              transparent 1px
            );
          background-size: 34px 34px;
          pointer-events: none;
        }

        .mt-track.is-inside {
          border-color: rgba(255, 90, 31, 0.55);
          box-shadow: inset 0 0 0 4px rgba(255, 90, 31, 0.05);
        }

        .mt-track-center {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          padding: 16px;
          text-align: center;
          pointer-events: none;
        }

        .mt-crosshair {
          font-size: 34px;
          font-weight: 300;
          line-height: 1;
          color: var(--primary);
        }

        .mt-track-center strong {
          font-size: 15px;
          font-weight: 750;
        }

        .mt-track-center small {
          font-size: 12px;
          line-height: 1.5;
          color: #8f8f9b;
          max-width: 340px;
        }

        .mt-badge {
          position: absolute;
          padding: 6px 10px;
          border-radius: 9px;
          border: 1px solid var(--line);
          background: rgba(255, 255, 255, 0.86);
          color: #5d5d69;
          font-size: 11px;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
          pointer-events: none;
          backdrop-filter: blur(6px);
        }

        .mt-badge.tl {
          top: 12px;
          left: 12px;
        }

        .mt-badge.tr {
          top: 12px;
          right: 12px;
        }

        .mt-badge.bl {
          bottom: 12px;
          left: 12px;
        }

        .mt-badge.br {
          bottom: 12px;
          right: 12px;
        }

        .mt-ripple {
          position: absolute;
          width: 14px;
          height: 14px;
          margin: -7px 0 0 -7px;
          border-radius: 50%;
          border: 2px solid var(--primary);
          pointer-events: none;
          animation: mt-ripple 0.7s ease-out forwards;
        }

        .mt-track-foot {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
          gap: 10px;
          margin-top: 14px;
        }

        .mt-foot-item {
          padding: 11px 13px;
          border-radius: 10px;
          border: 1px solid #f1f1f5;
          background: #fafafc;
        }

        .mt-foot-item span {
          display: block;
          margin-bottom: 5px;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.6px;
          text-transform: uppercase;
          color: #9d9da8;
        }

        .mt-foot-item strong {
          font-size: 13px;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
        }

        /* ------------------------------- split ----------------------------- */
        .mt-split {
          display: grid;
          grid-template-columns: 1.15fr 1fr;
          gap: 18px;
          align-items: start;
        }

        /* -------------------------------- log ------------------------------ */
        .mt-log {
          list-style: none;
          margin: 0;
          padding: 0;
          display: flex;
          flex-direction: column;
          gap: 6px;
          max-height: 250px;
          overflow-y: auto;
        }

        .mt-log-row {
          display: grid;
          grid-template-columns: 100px minmax(0, 1fr) auto;
          gap: 10px;
          align-items: center;
          padding: 9px 11px;
          border-radius: 9px;
          border: 1px solid #f2f2f6;
          background: #fafafc;
          font-size: 12px;
          animation: mt-slide 0.22s ease-out;
        }

        .mt-log-time {
          font-size: 10.5px;
          color: #a3a3ae;
          font-variant-numeric: tabular-nums;
        }

        .mt-log-label {
          font-weight: 700;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .mt-log-detail {
          font-size: 11px;
          color: #8b8b97;
          text-align: right;
          white-space: nowrap;
        }

        .mt-log-empty {
          padding: 22px 14px;
          border-radius: 10px;
          border: 1px dashed #e4e4ea;
          background: #fbfbfd;
          text-align: center;
          font-size: 12.5px;
          color: #9b9ba6;
        }

        /* ------------------------------- steps ----------------------------- */
        .mt-steps {
          list-style: none;
          margin: 0;
          padding: 0;
          display: flex;
          flex-direction: column;
          gap: 11px;
        }

        .mt-step {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          font-size: 12.5px;
          line-height: 1.55;
          color: #5b5b67;
        }

        .mt-step-num {
          flex-shrink: 0;
          width: 21px;
          height: 21px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 7px;
          background: var(--primary-soft);
          color: var(--primary-dark);
          font-size: 11px;
          font-weight: 800;
        }

        /* -------------------------------- note ----------------------------- */
        .mt-note {
          margin: 4px 0 0;
          font-size: 12px;
          line-height: 1.7;
          color: #8b8b97;
        }

        .mt-note strong {
          color: #5b5b67;
        }

        /* ----------------------------- animation --------------------------- */
        @keyframes mt-pulse {
          0%,
          100% {
            opacity: 1;
            transform: scale(1);
          }
          50% {
            opacity: 0.45;
            transform: scale(0.82);
          }
        }

        @keyframes mt-ripple {
          from {
            transform: scale(0.4);
            opacity: 0.9;
          }
          to {
            transform: scale(3.2);
            opacity: 0;
          }
        }

        @keyframes mt-slide {
          from {
            opacity: 0;
            transform: translateY(-4px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        /* ---------------------------- responsive --------------------------- */
        @media (max-width: 900px) {
          .mt-stats {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .mt-split {
            grid-template-columns: 1fr;
          }
        }

        @media (max-width: 620px) {
          .mt-header {
            flex-direction: column;
          }

          .mt-panel {
            padding: 16px;
          }

          .mt-visual {
            padding: 24px 10px;
            gap: 12px;
          }

          .mt-log-row {
            grid-template-columns: 84px minmax(0, 1fr);
          }

          .mt-log-detail {
            grid-column: 2;
            text-align: left;
            white-space: normal;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .mt-root *,
          .mt-root *::before,
          .mt-root *::after {
            animation-duration: 0.001ms !important;
            animation-iteration-count: 1 !important;
            transition-duration: 0.001ms !important;
          }
        }
      `}</style>
    </div>
  );
}