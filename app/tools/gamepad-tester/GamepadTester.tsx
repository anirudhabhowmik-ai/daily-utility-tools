"use client";

import { useEffect, useMemo, useRef, useState } from "react";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type ButtonState = {
  pressed: boolean;
  touched: boolean;
  value: number;
};

type ControllerState = {
  index: number;
  id: string;
  connected: boolean;
  mapping: string;
  buttons: ButtonState[];
  axes: number[];
  timestamp: number;
  hasVibration: boolean;
};

type LogEntry = {
  id: string;
  time: number;
  padIndex: number;
  buttonIndex: number;
  label: string;
  kind: "press" | "release";
};

type HitInfo = { count: number; last: number };

type Tab = "buttons" | "triggers" | "sticks" | "rumble" | "debug";

type StatusTone = "idle" | "ok" | "warn";

/* ------------------------------------------------------------------ */
/* Constants & helpers                                                 */
/* ------------------------------------------------------------------ */

const BUTTON_NAMES = [
  "A / Cross",
  "B / Circle",
  "X / Square",
  "Y / Triangle",
  "LB / L1",
  "RB / R1",
  "LT / L2",
  "RT / R2",
  "Back / Share",
  "Start / Options",
  "L3 (stick click)",
  "R3 (stick click)",
  "D-Pad Up",
  "D-Pad Down",
  "D-Pad Left",
  "D-Pad Right",
  "Home / Guide",
  "Extra 1",
  "Extra 2",
  "Extra 3",
  "Extra 4",
];

const TRIGGER_INDEXES = [6, 7];
const BUMPER_INDEXES = [4, 5];

function getButtonName(index: number) {
  return BUTTON_NAMES[index] ?? `Button ${index + 1}`;
}

/** Dead-zone with rescaling so movement starts at 0 on the edge. */
function applyDeadzone(value: number, deadzone: number) {
  const abs = Math.abs(value);
  if (abs <= deadzone) return 0;
  const scaled = (abs - deadzone) / Math.max(1e-6, 1 - deadzone);
  return Math.sign(value) * Math.min(1, scaled);
}

function formatTime(ts: number) {
  const d = new Date(ts);
  const base = d.toLocaleTimeString([], { hour12: false });
  return `${base}.${String(d.getMilliseconds()).padStart(3, "0")}`;
}

function stickLabel(index: number) {
  if (index === 0) return "Left stick";
  if (index === 1) return "Right stick";
  return `Stick ${index + 1}`;
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function GamepadTester() {
  const [supported, setSupported] = useState(true);
  const [controllers, setControllers] = useState<ControllerState[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [status, setStatus] = useState<{ text: string; tone: StatusTone }>({
    text: "Connect a controller and press any button.",
    tone: "idle",
  });

  const [activeTab, setActiveTab] = useState<Tab>("buttons");
  const [deadzone, setDeadzone] = useState(0.08);
  const [showGuide, setShowGuide] = useState(true);

  const [hits, setHits] = useState<Record<string, HitInfo>>({});
  const [peaks, setPeaks] = useState<Record<string, number>>({});
  const [log, setLog] = useState<LogEntry[]>([]);
  const [fps, setFps] = useState(0);
  const [toast, setToast] = useState<{ msg: string; tone: "ok" | "error" } | null>(
    null
  );

  const [vibDuration, setVibDuration] = useState(450);
  const [vibStrong, setVibStrong] = useState(0.85);
  const [vibWeak, setVibWeak] = useState(0.6);

  const selectedIndexRef = useRef<number | null>(null);
  const prevPressedRef = useRef<Map<number, boolean[]>>(new Map());
  const peaksRef = useRef<Record<string, number>>({});
  const toastTimerRef = useRef<number | null>(null);

  /* ---------------------------------------------------------------- */
  /* Toast                                                             */
  /* ---------------------------------------------------------------- */

  const showToast = (msg: string, tone: "ok" | "error" = "ok") => {
    setToast({ msg, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    selectedIndexRef.current = selectedIndex;
  }, [selectedIndex]);

  /* ---------------------------------------------------------------- */
  /* Polling loop                                                      */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    if (typeof navigator === "undefined" || !("getGamepads" in navigator)) {
      setSupported(false);
      return;
    }

    let active = true;
    let raf = 0;
    let frames = 0;
    let lastFpsAt = performance.now();
    const known = new Set<number>();

    const poll = () => {
      if (!active) return;

      const now = performance.now();
      frames += 1;
      if (now - lastFpsAt >= 500) {
        setFps(Math.round((frames * 1000) / (now - lastFpsAt)));
        frames = 0;
        lastFpsAt = now;
      }

      let rawPads: (Gamepad | null)[] = [];
      try {
        rawPads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
      } catch {
        rawPads = [];
      }

      const next: ControllerState[] = [];
      const events: LogEntry[] = [];
      const hitAdds: Record<string, number> = {};
      const peakAdds: Record<string, number> = {};

      for (const pad of rawPads) {
        if (!pad) continue;

        const buttons: ButtonState[] = Array.from(pad.buttons).map((b) => ({
          pressed: b.pressed,
          touched: b.touched ?? b.pressed,
          value: b.value,
        }));

        const prev = prevPressedRef.current.get(pad.index);

        buttons.forEach((button, i) => {
          const wasPressed = prev ? prev[i] ?? false : false;

          if (prev && button.pressed !== wasPressed) {
            events.push({
              id: `${pad.index}-${i}-${now}-${Math.random()
                .toString(36)
                .slice(2, 7)}`,
              time: Date.now(),
              padIndex: pad.index,
              buttonIndex: i,
              label: getButtonName(i),
              kind: button.pressed ? "press" : "release",
            });

            if (button.pressed) {
              const key = `${pad.index}:${i}`;
              hitAdds[key] = (hitAdds[key] ?? 0) + 1;
            }
          }

          const triggerKey = `b:${pad.index}:${i}`;
          if (button.value > (peaksRef.current[triggerKey] ?? 0) + 0.01) {
            peaksRef.current[triggerKey] = button.value;
            peakAdds[triggerKey] = button.value;
          }
        });

        const axes = Array.from(pad.axes);
        axes.forEach((value, i) => {
          const axisKey = `a:${pad.index}:${i}`;
          const abs = Math.abs(value);
          if (abs > (peaksRef.current[axisKey] ?? 0) + 0.01) {
            peaksRef.current[axisKey] = abs;
            peakAdds[axisKey] = abs;
          }
        });

        prevPressedRef.current.set(
          pad.index,
          buttons.map((b) => b.pressed)
        );

        next.push({
          index: pad.index,
          id: pad.id,
          connected: pad.connected,
          mapping: pad.mapping || "non-standard",
          buttons,
          axes,
          timestamp: pad.timestamp,
          hasVibration: Boolean((pad as unknown as { vibrationActuator?: unknown })
            .vibrationActuator),
        });
      }

      const present = new Set(next.map((p) => p.index));

      prevPressedRef.current.forEach((_, key) => {
        if (!present.has(key)) prevPressedRef.current.delete(key);
      });

      /* Connection / disconnection detection */
      next.forEach((pad) => {
        if (!known.has(pad.index)) {
          known.add(pad.index);
          setStatus({ text: `${pad.id} connected.`, tone: "ok" });
        }
      });
      Array.from(known).forEach((index) => {
        if (!present.has(index)) {
          known.delete(index);
          setStatus({
            text: `Controller ${index + 1} disconnected.`,
            tone: "warn",
          });
        }
      });

      /* Auto-select first controller */
      if (selectedIndexRef.current === null && next.length > 0) {
        selectedIndexRef.current = next[0].index;
        setSelectedIndex(next[0].index);
        setStatus({
          text: `Testing ${next[0].id}.`,
          tone: "ok",
        });
      }

      if (
        selectedIndexRef.current !== null &&
        !next.some((pad) => pad.index === selectedIndexRef.current)
      ) {
        selectedIndexRef.current = null;
        setSelectedIndex(null);
      }

      setControllers(next);

      if (events.length) {
        setLog((prevLog) =>
          [...events.slice().reverse(), ...prevLog].slice(0, 80)
        );
      }

      if (Object.keys(hitAdds).length) {
        setHits((prevHits) => {
          const copy = { ...prevHits };
          for (const key in hitAdds) {
            const current = copy[key] ?? { count: 0, last: 0 };
            copy[key] = {
              count: current.count + hitAdds[key],
              last: Date.now(),
            };
          }
          return copy;
        });
      }

      if (Object.keys(peakAdds).length) {
        setPeaks((prevPeaks) => ({ ...prevPeaks, ...peakAdds }));
      }

      raf = requestAnimationFrame(poll);
    };

    raf = requestAnimationFrame(poll);

    return () => {
      active = false;
      cancelAnimationFrame(raf);
    };
  }, []);

  /* ---------------------------------------------------------------- */
  /* Derived state                                                     */
  /* ---------------------------------------------------------------- */

  const selectedController = useMemo(
    () => controllers.find((pad) => pad.index === selectedIndex) ?? null,
    [controllers, selectedIndex]
  );

  const padHits = useMemo(() => {
    const out: Record<number, HitInfo> = {};
    if (!selectedController) return out;
    const prefix = `${selectedController.index}:`;
    for (const key in hits) {
      if (key.startsWith(prefix)) {
        out[Number(key.slice(prefix.length))] = hits[key];
      }
    }
    return out;
  }, [hits, selectedController?.index]); // eslint-disable-line react-hooks/exhaustive-deps

  const pressedCount = useMemo(
    () => selectedController?.buttons.filter((b) => b.pressed).length ?? 0,
    [selectedController]
  );

  const activeAxes = useMemo(
    () =>
      selectedController?.axes.filter(
        (axis) => applyDeadzone(axis, deadzone) !== 0
      ).length ?? 0,
    [selectedController, deadzone]
  );

  const testedCount = Object.keys(padHits).length;
  const totalButtons = selectedController?.buttons.length ?? 0;
  const coverage = totalButtons
    ? Math.round((Math.min(testedCount, totalButtons) / totalButtons) * 100)
    : 0;

  const sticks = useMemo(() => {
    if (!selectedController) return [];
    const axes = selectedController.axes;
    const count = Math.ceil(axes.length / 2);

    return Array.from({ length: count }, (_, i) => {
      const rawX = axes[i * 2] ?? 0;
      const rawY = axes[i * 2 + 1] ?? 0;
      const x = applyDeadzone(rawX, deadzone);
      const y = applyDeadzone(rawY, deadzone);
      const magnitude = Math.min(1, Math.hypot(x, y));
      const angle = Math.round((Math.atan2(-y, x) * 180) / Math.PI);
      return { i, rawX, rawY, x, y, magnitude, angle };
    });
  }, [selectedController, deadzone]);

  const totalButtonsAll = controllers.reduce(
    (n, pad) => n + pad.buttons.length,
    0
  );
  const totalAxesAll = controllers.reduce((n, pad) => n + pad.axes.length, 0);

  /* ---------------------------------------------------------------- */
  /* Actions                                                           */
  /* ---------------------------------------------------------------- */

  const selectController = (index: number) => {
    selectedIndexRef.current = index;
    setSelectedIndex(index);
    setStatus({ text: `Testing controller ${index + 1}.`, tone: "ok" });
  };

  const resetSelection = () => {
    selectedIndexRef.current = null;
    setSelectedIndex(null);
    setStatus({
      text: "Select a connected controller to begin testing.",
      tone: "idle",
    });
  };

  const resetTests = () => {
    if (!selectedController) return;
    const index = selectedController.index;

    setHits((prev) => {
      const copy = { ...prev };
      const prefix = `${index}:`;
      for (const key in copy) {
        if (key.startsWith(prefix)) delete copy[key];
      }
      return copy;
    });

    setPeaks((prev) => {
      const copy = { ...prev };
      for (const key in copy) {
        if (key.includes(`:${index}:`)) delete copy[key];
      }
      return copy;
    });

    peaksRef.current = {};
    setLog((prev) => prev.filter((entry) => entry.padIndex !== index));
    showToast("Test counters reset.");
  };

  const playRumble = async (strong: number, weak: number, duration: number) => {
    if (!selectedController) return;

    let pad: Gamepad | null = null;
    try {
      const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
      pad = pads.find((p) => p?.index === selectedController.index) ?? null;
    } catch {
      pad = null;
    }

    const actuator = (
      pad as unknown as {
        vibrationActuator?: {
          playEffect?: (type: string, params: unknown) => Promise<string>;
          pulse?: (value: number, duration: number) => Promise<boolean>;
          reset?: () => Promise<string>;
        };
      } | null
    )?.vibrationActuator;

    if (!actuator) {
      showToast(
        "Vibration is not available for this controller in this browser.",
        "error"
      );
      return;
    }

    try {
      if (typeof actuator.playEffect === "function") {
        await actuator.playEffect("dual-rumble", {
          startDelay: 0,
          duration,
          strongMagnitude: Math.min(1, Math.max(0, strong)),
          weakMagnitude: Math.min(1, Math.max(0, weak)),
        });
        showToast("Rumble effect sent to controller.");
      } else if (typeof actuator.pulse === "function") {
        await actuator.pulse(Math.max(strong, weak), duration);
        showToast("Pulse sent to controller.");
      } else {
        showToast("This controller does not support rumble.", "error");
      }
    } catch {
      showToast("Rumble request was blocked by the browser.", "error");
    }
  };

  const buildReport = () => {
    if (!selectedController) return null;
    const index = selectedController.index;

    const buttonPeaks: Record<string, number> = {};
    Object.keys(peaks)
      .filter((key) => key.startsWith(`b:${index}:`))
      .forEach((key) => {
        buttonPeaks[key.split(":")[2]] = Number(peaks[key].toFixed(4));
      });

    const axisPeaks: Record<string, number> = {};
    Object.keys(peaks)
      .filter((key) => key.startsWith(`a:${index}:`))
      .forEach((key) => {
        axisPeaks[key.split(":")[2]] = Number(peaks[key].toFixed(4));
      });

    return {
      generatedAt: new Date().toISOString(),
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
      deadzone,
      pollingHz: fps,
      controller: {
        index: selectedController.index,
        id: selectedController.id,
        mapping: selectedController.mapping,
        connected: selectedController.connected,
        hasVibration: selectedController.hasVibration,
        totalButtons: selectedController.buttons.length,
        totalAxes: selectedController.axes.length,
        timestamp: selectedController.timestamp,
      },
      tests: {
        coveragePercent: coverage,
        buttonPressCounts: Object.fromEntries(
          Object.entries(padHits).map(([key, value]) => [key, value.count])
        ),
        buttonPeaks,
        axisPeaks,
      },
      live: {
        buttons: selectedController.buttons.map((button, i) => ({
          index: i,
          name: getButtonName(i),
          pressed: button.pressed,
          value: Number(button.value.toFixed(3)),
        })),
        axes: selectedController.axes.map((axis) => Number(axis.toFixed(3))),
      },
    };
  };

  const copyReport = async () => {
    const report = buildReport();
    if (!report) return;

    try {
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      showToast("Diagnostics copied to clipboard.");
    } catch {
      showToast("Copy failed — open the Debug tab and copy manually.", "error");
    }
  };

  /* ---------------------------------------------------------------- */
  /* Unsupported browser                                               */
  /* ---------------------------------------------------------------- */

  if (!supported) {
    return (
      <div className="gt">
        <div className="card notice error">
          <strong>Gamepad API unavailable</strong>
          <p>
            Your browser does not expose the Gamepad API. Try a recent version of
            Chrome, Edge, Firefox or Opera on desktop.
          </p>
        </div>
        <style jsx>{styles}</style>
      </div>
    );
  }

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  return (
    <div className="gt">
      {toast && (
        <div className={`toast ${toast.tone}`} role="status" aria-live="polite">
          {toast.msg}
        </div>
      )}

      {/* ============================ HERO ============================ */}
      <section className="card hero">
        <div className="hero-grid">
          <div className="hero-main">
            <span className="eyebrow">CONTROLLER DIAGNOSTICS</span>
            <h1>
              Gamepad Tester <span className="pill-pro">PRO</span>
            </h1>
            <p className="lede">
              Live input monitoring, analog precision analysis, rumble tests and
              exportable diagnostics — everything runs locally in your browser.
            </p>

            <div className={`status-pill ${status.tone}`}>
              <span className="status-dot" />
              <span>{status.text}</span>
            </div>
          </div>

          <div className="hero-side">
            <div className={`gauge ${controllers.length > 0 ? "active" : "inactive"}`}>
              <span className="gauge-value">{controllers.length}</span>
              <span className="gauge-label">connected</span>
            </div>

            <div className="hero-metrics">
              <div>
                <strong>{fps}</strong>
                <span>Hz poll</span>
              </div>
              <div>
                <strong>{totalButtonsAll}</strong>
                <span>buttons</span>
              </div>
              <div>
                <strong>{totalAxesAll}</strong>
                <span>axes</span>
              </div>
            </div>

            <button
              type="button"
              className="gt-btn"
              onClick={() => setShowGuide((value) => !value)}
            >
              {showGuide ? "Hide setup guide" : "Show setup guide"}
            </button>
          </div>
        </div>

        {showGuide && (
          <div className="guide">
            <div className="guide-step">
              <span className="step-num">1</span>
              <div>
                <strong>Connect</strong>
                <p>Plug in via USB or pair the controller over Bluetooth.</p>
              </div>
            </div>
            <div className="guide-step">
              <span className="step-num">2</span>
              <div>
                <strong>Wake it up</strong>
                <p>Press any button — browsers only expose pads after input.</p>
              </div>
            </div>
            <div className="guide-step">
              <span className="step-num">3</span>
              <div>
                <strong>Test everything</strong>
                <p>Check buttons, triggers, sticks and rumble in real time.</p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* ======================= CONTROLLER LIST ====================== */}
      {controllers.length > 0 ? (
        <section className="card">
          <div className="section-head">
            <div>
              <h2>Connected controllers</h2>
              <p>Select a controller to inspect its inputs.</p>
            </div>
            <button type="button" className="gt-btn" onClick={resetSelection}>
              Clear selection
            </button>
          </div>

          <div className="controller-grid">
            {controllers.map((pad) => (
              <button
                type="button"
                key={pad.index}
                className={`controller-card ${
                  selectedIndex === pad.index ? "selected" : ""
                }`}
                onClick={() => selectController(pad.index)}
                aria-pressed={selectedIndex === pad.index}
              >
                <span className="controller-icon" aria-hidden>
                  🎮
                </span>
                <span className="controller-info">
                  <strong>Controller {pad.index + 1}</strong>
                  <span className="controller-id">{pad.id}</span>
                  <small>
                    {pad.mapping} · {pad.buttons.length} buttons ·{" "}
                    {pad.axes.length} axes
                  </small>
                </span>
                <span className="badge online">Connected</span>
              </button>
            ))}
          </div>
        </section>
      ) : (
        <section className="card empty-state">
          <div className="empty-icon" aria-hidden>
            🎮
          </div>
          <h2>Waiting for a controller</h2>
          <p>
            Connect your gamepad and press a button. Supported controllers are
            detected automatically — no drivers, no installs.
          </p>
          <div className="empty-hint">
            Some browsers only expose a controller after its first button press.
          </div>
        </section>
      )}

      {/* ========================= TESTING AREA ======================= */}
      {selectedController && (
        <section className="card">
          <div className="testing-head">
            <div>
              <span className="eyebrow">LIVE INPUT MONITOR</span>
              <h2>Controller {selectedController.index + 1}</h2>
              <p className="controller-id">{selectedController.id}</p>
            </div>

            <div className="testing-actions">
              <span className="live-badge">
                <span className="live-dot" /> LIVE
              </span>
              <button type="button" className="gt-btn" onClick={resetTests}>
                Reset tests
              </button>
              <button type="button" className="gt-btn" onClick={copyReport}>
                Copy report
              </button>
            </div>
          </div>

          <div className="stats-grid">
            <div className="stat">
              <span>Buttons pressed</span>
              <strong>{pressedCount}</strong>
            </div>
            <div className="stat">
              <span>Active axes</span>
              <strong>{activeAxes}</strong>
            </div>
            <div className="stat">
              <span>Coverage</span>
              <strong>{coverage}%</strong>
              <div className="mini-track">
                <div className="mini-fill" style={{ width: `${coverage}%` }} />
              </div>
            </div>
            <div className="stat">
              <span>Polling</span>
              <strong>{fps} Hz</strong>
            </div>
          </div>

          <div className="tab-bar" role="tablist">
            {(
              [
                ["buttons", "Buttons"],
                ["triggers", "Triggers"],
                ["sticks", "Sticks"],
                ["rumble", "Rumble"],
                ["debug", "Debug"],
              ] as [Tab, string][]
            ).map(([key, label]) => (
              <button
                type="button"
                key={key}
                role="tab"
                aria-selected={activeTab === key}
                className={activeTab === key ? "active" : ""}
                onClick={() => setActiveTab(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {/* ------------------------- BUTTONS ------------------------- */}
          {activeTab === "buttons" && (
            <div className="panel">
              <div className="panel-head">
                <h3>Button activity</h3>
                <span>Press any button to test · {testedCount}/{totalButtons} tested</span>
              </div>

              <div className="button-grid">
                {selectedController.buttons.map((button, index) => {
                  const hit = padHits[index];
                  return (
                    <div
                      key={index}
                      className={`btn-card ${button.pressed ? "active" : ""} ${
                        hit ? "tested" : ""
                      }`}
                    >
                      <div className="btn-card-head">
                        <span className="idx">{index + 1}</span>
                        <strong>{getButtonName(index)}</strong>
                        {hit && (
                          <span className="tick" title="Tested">
                            ✓
                          </span>
                        )}
                      </div>

                      <div className="btn-meta">
                        <span className={`state ${button.pressed ? "on" : ""}`}>
                          {button.pressed ? "PRESSED" : "IDLE"}
                        </span>
                        <span className="value">{button.value.toFixed(2)}</span>
                      </div>

                      <div className="track">
                        <div
                          className="fill"
                          style={{ width: `${Math.min(100, button.value * 100)}%` }}
                        />
                      </div>

                      <div className="btn-foot">
                        <span>
                          {hit
                            ? `${hit.count} press${hit.count === 1 ? "" : "es"}`
                            : "Not tested yet"}
                        </span>
                        {button.touched && !button.pressed && (
                          <span className="touch">touched</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="note">
                Analog buttons such as triggers report gradual values between
                0.00 and 1.00. Their live readings are shown above.
              </div>
            </div>
          )}

          {/* ------------------------- TRIGGERS ------------------------ */}
          {activeTab === "triggers" && (
            <div className="panel">
              <div className="panel-head">
                <h3>Trigger precision</h3>
                <span>Press gradually to see analog resolution</span>
              </div>

              {selectedController.buttons.length > 6 ? (
                <div className="trigger-grid">
                  {TRIGGER_INDEXES.map((index) => {
                    const button = selectedController.buttons[index];
                    if (!button) return null;
                    const peak =
                      peaks[`b:${selectedController.index}:${index}`] ?? 0;
                    const percent = Math.round(button.value * 100);

                    return (
                      <div className="trigger-card" key={index}>
                        <div className="trigger-head">
                          <strong>{getButtonName(index)}</strong>
                          <span className={`state ${button.pressed ? "on" : ""}`}>
                            {button.pressed ? "PRESSED" : "RELEASED"}
                          </span>
                        </div>

                        <div className="trigger-readout">
                          <span className="trigger-value">{percent}%</span>
                          <span className="trigger-raw">
                            raw {button.value.toFixed(3)}
                          </span>
                        </div>

                        <div className="trigger-meter">
                          <div
                            className="trigger-fill"
                            style={{ height: `${Math.max(2, button.value * 100)}%` }}
                          />
                          <div
                            className="trigger-peak"
                            style={{ bottom: `${Math.min(100, peak * 100)}%` }}
                          />
                        </div>

                        <div className="trigger-foot">
                          <span>Peak this session</span>
                          <strong>{Math.round(peak * 100)}%</strong>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="note">
                  This controller does not report analog triggers. Check the
                  Buttons tab for digital trigger states.
                </div>
              )}

              <div className="bumper-row">
                {BUMPER_INDEXES.map((index) => {
                  const button = selectedController.buttons[index];
                  if (!button) return null;
                  return (
                    <div
                      key={index}
                      className={`bumper ${button.pressed ? "active" : ""}`}
                    >
                      <span>{getButtonName(index)}</span>
                      <strong>{button.pressed ? "HELD" : "IDLE"}</strong>
                    </div>
                  );
                })}
              </div>

              <div className="note">
                The thin marker shows the highest value recorded since the last
                reset — useful for spotting triggers that never reach 100%.
              </div>
            </div>
          )}

          {/* -------------------------- STICKS ------------------------- */}
          {activeTab === "sticks" && (
            <div className="panel">
              <div className="panel-head">
                <h3>Analog stick activity</h3>
                <span>Move the sticks to test</span>
              </div>

              <div className="deadzone-row">
                <label htmlFor="deadzone">
                  Dead-zone <strong>{deadzone.toFixed(2)}</strong>
                </label>
                <input
                  id="deadzone"
                  type="range"
                  min={0}
                  max={0.3}
                  step={0.01}
                  value={deadzone}
                  onChange={(event) => setDeadzone(Number(event.target.value))}
                />
                <span className="deadzone-hint">
                  Values inside the dead-zone report as 0.000
                </span>
              </div>

              {sticks.length > 0 ? (
                <div className="stick-grid">
                  {sticks.map((stick) => (
                    <div className="stick-card" key={stick.i}>
                      <div className="stick-head">
                        <h4>{stickLabel(stick.i)}</h4>
                        <span className="stick-mag">
                          {(stick.magnitude * 100).toFixed(0)}%
                        </span>
                      </div>

                      <div className="stick-visual">
                        <div className="ring outer" />
                        <div
                          className="ring dead"
                          style={{
                            width: `${Math.max(6, deadzone * 90)}%`,
                            height: `${Math.max(6, deadzone * 90)}%`,
                          }}
                        />
                        <div className="crosshair horizontal" />
                        <div className="crosshair vertical" />
                        <div
                          className="stick-dot"
                          style={{
                            left: `${50 + stick.x * 45}%`,
                            top: `${50 + stick.y * 45}%`,
                          }}
                        />
                      </div>

                      <div className="axis-values">
                        <div>
                          <span>X axis</span>
                          <strong>{stick.x.toFixed(3)}</strong>
                        </div>
                        <div>
                          <span>Y axis</span>
                          <strong>{stick.y.toFixed(3)}</strong>
                        </div>
                        <div>
                          <span>Angle</span>
                          <strong>{stick.angle}°</strong>
                        </div>
                        <div>
                          <span>Magnitude</span>
                          <strong>{stick.magnitude.toFixed(3)}</strong>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="note">
                  This controller does not report analog axes.
                </div>
              )}

              <div className="raw-axis">
                <h4>Raw axis readings</h4>
                {selectedController.axes.map((axis, index) => {
                  const normalized = applyDeadzone(axis, deadzone);
                  const peak =
                    peaks[`a:${selectedController.index}:${index}`] ?? 0;
                  return (
                    <div className="axis-row" key={index}>
                      <span className="axis-label">Axis {index + 1}</span>
                      <div className="axis-track">
                        <div className="axis-center-line" />
                        <div
                          className="axis-dot"
                          style={{ left: `${50 + normalized * 50}%` }}
                        />
                        <div
                          className="axis-peak left"
                          style={{ left: `${50 - peak * 50}%` }}
                        />
                        <div
                          className="axis-peak right"
                          style={{ left: `${50 + peak * 50}%` }}
                        />
                      </div>
                      <strong className="axis-value">{axis.toFixed(3)}</strong>
                    </div>
                  );
                })}

                {selectedController.axes.length === 0 && (
                  <p className="note">No axes reported by this controller.</p>
                )}
              </div>
            </div>
          )}

          {/* -------------------------- RUMBLE ------------------------- */}
          {activeTab === "rumble" && (
            <div className="panel">
              <div className="panel-head">
                <h3>Rumble / haptics test</h3>
                <span>
                  {selectedController.hasVibration
                    ? "Actuator detected"
                    : "No actuator detected"}
                </span>
              </div>

              <div className="rumble-layout">
                <div className="rumble-controls">
                  <div className="slider-row">
                    <label htmlFor="vib-duration">
                      Duration <strong>{vibDuration} ms</strong>
                    </label>
                    <input
                      id="vib-duration"
                      type="range"
                      min={50}
                      max={2000}
                      step={50}
                      value={vibDuration}
                      onChange={(event) =>
                        setVibDuration(Number(event.target.value))
                      }
                    />
                  </div>

                  <div className="slider-row">
                    <label htmlFor="vib-strong">
                      Strong motor <strong>{vibStrong.toFixed(2)}</strong>
                    </label>
                    <input
                      id="vib-strong"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={vibStrong}
                      onChange={(event) =>
                        setVibStrong(Number(event.target.value))
                      }
                    />
                  </div>

                  <div className="slider-row">
                    <label htmlFor="vib-weak">
                      Weak motor <strong>{vibWeak.toFixed(2)}</strong>
                    </label>
                    <input
                      id="vib-weak"
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={vibWeak}
                      onChange={(event) =>
                        setVibWeak(Number(event.target.value))
                      }
                    />
                  </div>

                  <button
                    type="button"
                    className="gt-btn gt-btn-primary full"
                    onClick={() => playRumble(vibStrong, vibWeak, vibDuration)}
                  >
                    Test custom rumble
                  </button>
                </div>

                <div className="rumble-presets">
                  <button
                    type="button"
                    className="preset"
                    onClick={() => playRumble(0.35, 0.25, 180)}
                  >
                    <strong>Light tap</strong>
                    <span>180 ms · 0.35 / 0.25</span>
                  </button>
                  <button
                    type="button"
                    className="preset"
                    onClick={() => playRumble(0.7, 0.5, 450)}
                  >
                    <strong>Medium buzz</strong>
                    <span>450 ms · 0.70 / 0.50</span>
                  </button>
                  <button
                    type="button"
                    className="preset"
                    onClick={() => playRumble(1, 1, 900)}
                  >
                    <strong>Full blast</strong>
                    <span>900 ms · 1.00 / 1.00</span>
                  </button>
                  <button
                    type="button"
                    className="preset"
                    onClick={() => playRumble(1, 0, 600)}
                  >
                    <strong>Strong only</strong>
                    <span>600 ms · 1.00 / 0.00</span>
                  </button>
                  <button
                    type="button"
                    className="preset"
                    onClick={() => playRumble(0, 1, 600)}
                  >
                    <strong>Weak only</strong>
                    <span>600 ms · 0.00 / 1.00</span>
                  </button>
                </div>
              </div>

              <div className="note">
                Rumble support depends on the controller and the browser. Chrome
                and Edge on desktop usually support dual-rumble; Firefox and
                Safari often do not.
              </div>
            </div>
          )}

          {/* --------------------------- DEBUG ------------------------- */}
          {activeTab === "debug" && (
            <div className="panel">
              <div className="panel-head">
                <h3>Diagnostics</h3>
                <span>Raw data straight from the Gamepad API</span>
              </div>

              <div className="debug-grid">
                <div className="debug-facts">
                  <div>
                    <span>Index</span>
                    <strong>{selectedController.index}</strong>
                  </div>
                  <div>
                    <span>Mapping</span>
                    <strong>{selectedController.mapping}</strong>
                  </div>
                  <div>
                    <span>Buttons</span>
                    <strong>{selectedController.buttons.length}</strong>
                  </div>
                  <div>
                    <span>Axes</span>
                    <strong>{selectedController.axes.length}</strong>
                  </div>
                  <div>
                    <span>Vibration</span>
                    <strong>
                      {selectedController.hasVibration ? "available" : "n/a"}
                    </strong>
                  </div>
                  <div>
                    <span>Timestamp</span>
                    <strong>{selectedController.timestamp.toFixed(0)}</strong>
                  </div>
                </div>

                <div className="debug-json">
                  <div className="debug-json-head">
                    <h4>Raw snapshot</h4>
                    <button type="button" className="gt-btn" onClick={copyReport}>
                      Copy JSON
                    </button>
                  </div>
                  <pre>
                    {JSON.stringify(
                      {
                        index: selectedController.index,
                        id: selectedController.id,
                        mapping: selectedController.mapping,
                        connected: selectedController.connected,
                        timestamp: selectedController.timestamp,
                        buttons: selectedController.buttons.map(
                          (button, i) => ({
                            i,
                            name: getButtonName(i),
                            pressed: button.pressed,
                            touched: button.touched,
                            value: Number(button.value.toFixed(3)),
                          })
                        ),
                        axes: selectedController.axes.map((axis) =>
                          Number(axis.toFixed(3))
                        ),
                      },
                      null,
                      2
                    )}
                  </pre>
                </div>
              </div>

              <div className="event-log">
                <div className="debug-json-head">
                  <h4>Event log</h4>
                  <span>{log.length} events</span>
                </div>

                {log.length === 0 ? (
                  <p className="note">
                    No button events captured yet. Press a button to start
                    logging.
                  </p>
                ) : (
                  <ul>
                    {log.slice(0, 24).map((entry) => (
                      <li key={entry.id} className={entry.kind}>
                        <span className="log-time">{formatTime(entry.time)}</span>
                        <span className="log-kind">
                          {entry.kind === "press" ? "PRESS" : "RELEASE"}
                        </span>
                        <span className="log-label">
                          P{entry.padIndex + 1} · {entry.label}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* =========================== TIPS ============================= */}
      <section className="card">
        <h2 className="tips-title">Testing tips</h2>
        <div className="tips-grid">
          <div className="tip">
            <strong>Press every button</strong>
            <p>Confirm each one registers and releases cleanly.</p>
          </div>
          <div className="tip">
            <strong>Sweep the sticks</strong>
            <p>Roll them in full circles and check for jumps or dead spots.</p>
          </div>
          <div className="tip">
            <strong>Squeeze triggers slowly</strong>
            <p>Values should climb smoothly from 0.00 to 1.00.</p>
          </div>
          <div className="tip">
            <strong>Let go and check</strong>
            <p>All axes should return to 0.000 when the stick is centered.</p>
          </div>
          <div className="tip">
            <strong>Test the rumble</strong>
            <p>Both motors should respond in the Rumble tab.</p>
          </div>
          <div className="tip">
            <strong>Reconnect if stuck</strong>
            <p>Unplug and replug, then press a button again.</p>
          </div>
        </div>
      </section>

      <style jsx>{styles}</style>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const styles = `
  .gt {
    --brand: #ff5a1f;
    --brand-dark: #e64a14;
    --brand-soft: #fff2ea;
    --ink: #1b1b20;
    --muted: #6f6f7b;
    --line: #ececf2;
    --surface: #ffffff;
    --canvas: #f7f7fa;
    --ok: #12a05c;
    --bad: #d33a2c;

    display: flex;
    flex-direction: column;
    gap: 18px;
    color: var(--ink);
    font-family: inherit;
    line-height: 1.5;
  }

  .gt *,
  .gt *::before,
  .gt *::after {
    box-sizing: border-box;
  }

  .gt h1, .gt h2, .gt h3, .gt h4, .gt p {
    margin: 0;
    overflow-wrap: anywhere;
  }

  /* ------------------------------- cards ------------------------------ */

  .card {
    position: relative;
    padding: 22px;
    border: 1px solid var(--line);
    border-radius: 20px;
    background: var(--surface);
    box-shadow:
      0 1px 2px rgba(20, 20, 30, 0.04),
      0 18px 40px -30px rgba(20, 20, 30, 0.45);
  }

  .eyebrow {
    display: inline-block;
    color: var(--brand-dark);
    font-size: 10.5px;
    font-weight: 800;
    letter-spacing: 1.4px;
  }

  /* -------------------------------- hero ------------------------------ */

  .hero {
    overflow: hidden;
    border-color: #ffe0d1;
    background:
      radial-gradient(circle at 100% 0%, rgba(255, 90, 31, 0.16), transparent 45%),
      linear-gradient(135deg, #ffffff 0%, #fff8f4 48%, #ffefe6 100%);
  }

  .hero::after {
    content: "";
    position: absolute;
    top: -140px;
    right: -120px;
    width: 320px;
    height: 320px;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(255, 90, 31, 0.22), transparent 70%);
    pointer-events: none;
  }

  .hero-grid {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 24px;
    align-items: center;
  }

  .hero h1 {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-top: 6px;
    font-size: 30px;
    letter-spacing: -0.7px;
    line-height: 1.15;
  }

  .pill-pro {
    padding: 4px 9px;
    border-radius: 999px;
    background: linear-gradient(135deg, var(--brand), var(--brand-dark));
    color: #fff;
    font-size: 10px;
    font-weight: 900;
    letter-spacing: 1.2px;
    box-shadow: 0 4px 12px -6px rgba(230, 74, 20, 0.85);
  }

  .lede {
    max-width: 560px;
    margin-top: 10px !important;
    color: var(--muted);
    font-size: 13.5px;
    line-height: 1.7;
  }

  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 9px;
    max-width: 100%;
    margin-top: 16px;
    padding: 9px 14px;
    border: 1px solid #ffe0d1;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.8);
    color: #8a3a12;
    font-size: 12px;
    font-weight: 600;
  }

  .status-pill.warn {
    border-color: #ffd9b0;
    background: #fff8ef;
    color: #9a5a11;
  }

  .status-dot {
    flex: none;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #c3c3cc;
  }

  .status-pill.ok .status-dot {
    background: var(--ok);
    box-shadow: 0 0 0 4px rgba(18, 160, 92, 0.14);
  }

  .status-pill.warn .status-dot {
    background: #f0a33a;
    box-shadow: 0 0 0 4px rgba(240, 163, 58, 0.16);
  }

  .hero-side {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
  }

  .gauge {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 104px;
    height: 104px;
    border-radius: 50%;
    background:
      radial-gradient(circle at 50% 50%, #fff 68%, transparent 69%),
      conic-gradient(var(--brand) 0deg, var(--brand-dark) 360deg);
    box-shadow: inset 0 0 0 1px rgba(255, 90, 31, 0.15), 0 4px 12px rgba(0,0,0,0.05);
    transition: all 0.3s ease;
  }

  .gauge.inactive {
    background:
      radial-gradient(circle at 50% 50%, #fff 68%, transparent 69%),
      #f0f0f5;
    box-shadow: inset 0 0 0 1px rgba(0,0,0,0.05), 0 4px 12px rgba(0,0,0,0.03);
  }

  .gauge-value {
    font-size: 26px;
    font-weight: 800;
    line-height: 1;
    letter-spacing: -1px;
    color: var(--ink);
  }

  .gauge-label {
    margin-top: 4px;
    color: var(--muted);
    font-size: 9px;
    font-weight: 800;
    letter-spacing: 0.8px;
    text-transform: uppercase;
  }

  .hero-metrics {
    display: flex;
    gap: 8px;
  }

  .hero-metrics > div {
    min-width: 62px;
    padding: 8px 10px;
    border: 1px solid rgba(255, 224, 209, 0.9);
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.75);
    text-align: center;
  }

  .hero-metrics strong {
    display: block;
    font-size: 15px;
    letter-spacing: -0.3px;
  }

  .hero-metrics span {
    display: block;
    color: var(--muted);
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.5px;
    text-transform: uppercase;
  }

  .guide {
    position: relative;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
    margin-top: 20px;
    padding-top: 18px;
    border-top: 1px dashed #ffd9c7;
  }

  .guide-step {
    display: flex;
    gap: 11px;
    align-items: flex-start;
  }

  .step-num {
    display: grid;
    flex: none;
    place-items: center;
    width: 26px;
    height: 26px;
    border-radius: 9px;
    background: linear-gradient(135deg, var(--brand), var(--brand-dark));
    color: #fff;
    font-size: 11px;
    font-weight: 800;
  }

  .guide-step strong {
    display: block;
    font-size: 13px;
  }

  .guide-step p {
    margin-top: 2px !important;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.55;
  }

  /* ------------------------------ buttons ----------------------------- */

  .gt-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    padding: 10px 16px;
    border: 1px solid var(--line);
    border-radius: 11px;
    background: #fff;
    color: #3a3a44;
    font: inherit;
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
    transition: all 0.2s ease;
  }

  .gt-btn:hover {
    border-color: #ffd2bf;
    background: var(--brand-soft);
    color: var(--brand-dark);
    transform: translateY(-1px);
  }

  .gt-btn:active {
    transform: translateY(0);
  }

  .gt-btn:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 2px;
  }

  .gt-btn-primary {
    border-color: transparent;
    background: linear-gradient(135deg, var(--brand), var(--brand-dark));
    color: #fff;
    box-shadow: 0 4px 12px rgba(230, 74, 20, 0.25);
  }

  .gt-btn-primary:hover {
    color: #fff;
    box-shadow: 0 6px 16px rgba(230, 74, 20, 0.35);
    transform: translateY(-1px);
  }

  .gt-btn.full {
    width: 100%;
    padding: 13px;
  }

  /* ---------------------------- section head -------------------------- */

  .section-head,
  .testing-head,
  .panel-head,
  .debug-json-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
    flex-wrap: wrap;
  }

  .section-head h2,
  .testing-head h2 {
    margin-top: 4px;
    font-size: 19px;
    letter-spacing: -0.3px;
  }

  .section-head p,
  .testing-head p {
    margin-top: 3px !important;
    color: var(--muted);
    font-size: 12.5px;
  }

  .controller-id {
    font-size: 12px !important;
    word-break: break-word;
  }

  /* -------------------------- controller grid ------------------------- */

  .controller-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
    margin-top: 18px;
  }

  .controller-card {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
    padding: 14px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: #fff;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s, box-shadow 0.15s;
  }

  .controller-card:hover {
    border-color: #ffd2bf;
    box-shadow: 0 10px 24px -20px rgba(230, 74, 20, 0.9);
  }

  .controller-card.selected {
    border-color: var(--brand);
    background: var(--brand-soft);
    box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.12);
  }

  .controller-icon {
    font-size: 26px;
    line-height: 1;
  }

  .controller-info {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .controller-info strong {
    font-size: 13.5px;
  }

  .controller-info .controller-id {
    color: #55555f;
    font-size: 11.5px !important;
    overflow-wrap: anywhere;
  }

  .controller-info small {
    color: #9a9aa6;
    font-size: 10.5px;
  }

  .badge {
    flex: none;
    padding: 5px 9px;
    border-radius: 999px;
    font-size: 10px;
    font-weight: 800;
    letter-spacing: 0.3px;
    white-space: nowrap;
  }

  .badge.online {
    background: #e8f8ef;
    color: #1a7f4b;
  }

  /* ---------------------------- empty state -------------------------- */

  .empty-state {
    padding: 44px 22px;
    text-align: center;
  }

  .empty-icon {
    font-size: 44px;
    animation: float 3s ease-in-out infinite;
  }

  @keyframes float {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(-7px); }
  }

  .empty-state h2 {
    margin-top: 12px;
    font-size: 20px;
  }

  .empty-state p {
    max-width: 460px;
    margin: 8px auto 0 !important;
    color: var(--muted);
    font-size: 13px;
    line-height: 1.7;
  }

  .empty-hint {
    display: inline-block;
    margin-top: 16px;
    padding: 8px 14px;
    border-radius: 999px;
    background: var(--brand-soft);
    color: #a34715;
    font-size: 11.5px;
    font-weight: 600;
  }

  /* ---------------------------- testing head ------------------------- */

  .testing-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .live-badge {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 7px 12px;
    border-radius: 999px;
    background: #e8f8ef;
    color: #1a7f4b;
    font-size: 10.5px;
    font-weight: 900;
    letter-spacing: 0.9px;
  }

  .live-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--ok);
    animation: blink 1.4s ease-in-out infinite;
  }

  @keyframes blink {
    0%, 100% { opacity: 1; box-shadow: 0 0 0 0 rgba(18, 160, 92, 0.5); }
    50% { opacity: 0.55; box-shadow: 0 0 0 5px rgba(18, 160, 92, 0); }
  }

  /* ------------------------------ stats ------------------------------ */

  .stats-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 10px;
    margin: 18px 0 20px;
  }

  .stat {
    padding: 14px;
    border: 1px solid var(--line);
    border-radius: 13px;
    background: linear-gradient(180deg, #fff, #fafafc);
  }

  .stat > span {
    display: block;
    color: var(--muted);
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.4px;
    text-transform: uppercase;
  }

  .stat > strong {
    display: block;
    margin-top: 6px;
    font-size: 24px;
    letter-spacing: -0.8px;
  }

  .mini-track {
    height: 5px;
    margin-top: 8px;
    overflow: hidden;
    border-radius: 999px;
    background: #eeeef3;
  }

  .mini-fill {
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--brand), var(--brand-dark));
    transition: width 0.2s ease;
  }

  /* ------------------------------- tabs ------------------------------ */

  .tab-bar {
    display: flex;
    flex-wrap: wrap;
    gap: 7px;
    padding: 5px;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: #f7f7fa;
  }

  .tab-bar button {
    flex: 1 1 auto;
    padding: 10px 14px;
    border: 0;
    border-radius: 10px;
    background: transparent;
    color: #62626e;
    font: inherit;
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
    transition: background 0.15s, color 0.15s, box-shadow 0.15s;
  }

  .tab-bar button:hover {
    color: var(--brand-dark);
  }

  .tab-bar button.active {
    background: linear-gradient(135deg, var(--brand), var(--brand-dark));
    color: #fff;
    box-shadow: 0 8px 18px -12px rgba(230, 74, 20, 0.95);
  }

  .tab-bar button:focus-visible {
    outline: 2px solid var(--brand);
    outline-offset: 2px;
  }

  /* ------------------------------- panel ----------------------------- */

  .panel {
    padding-top: 20px;
  }

  .panel-head {
    margin-bottom: 16px;
  }

  .panel-head h3 {
    font-size: 15.5px;
  }

  .panel-head > span {
    color: #8a8a96;
    font-size: 11.5px;
  }

  /* --------------------------- button cards -------------------------- */

  .button-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 10px;
  }

  .btn-card {
    min-width: 0;
    padding: 13px;
    border: 1px solid var(--line);
    border-radius: 13px;
    background: #fbfbfd;
    transition: border-color 0.12s, background 0.12s, box-shadow 0.12s;
  }

  .btn-card.tested {
    border-color: #ffe0d1;
  }

  .btn-card.active {
    border-color: var(--brand);
    background: var(--brand-soft);
    box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.1);
  }

  .btn-card-head {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .idx {
    display: grid;
    flex: none;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 7px;
    background: #eeeef3;
    color: #6c6c78;
    font-size: 10px;
    font-weight: 800;
  }

  .btn-card.active .idx {
    background: linear-gradient(135deg, var(--brand), var(--brand-dark));
    color: #fff;
  }

  .btn-card-head strong {
    flex: 1;
    min-width: 0;
    font-size: 12.5px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tick {
    flex: none;
    display: grid;
    place-items: center;
    width: 17px;
    height: 17px;
    border-radius: 50%;
    background: #e8f8ef;
    color: #1a7f4b;
    font-size: 10px;
    font-weight: 900;
  }

  .btn-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 10px;
  }

  .state {
    color: #9a9aa6;
    font-size: 9.5px;
    font-weight: 900;
    letter-spacing: 0.8px;
  }

  .state.on {
    color: var(--brand-dark);
  }

  .value {
    color: #8a8a96;
    font-size: 10.5px;
    font-variant-numeric: tabular-nums;
    font-weight: 700;
  }

  .track {
    height: 5px;
    margin-top: 7px;
    overflow: hidden;
    border-radius: 999px;
    background: #eaeaef;
  }

  .fill {
    height: 100%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--brand), var(--brand-dark));
    transition: width 0.06s linear;
  }

  .btn-foot {
    display: flex;
    justify-content: space-between;
    gap: 6px;
    margin-top: 7px;
    color: #9a9aa6;
    font-size: 10px;
  }

  .touch {
    padding: 1px 6px;
    border-radius: 999px;
    background: #eef1ff;
    color: #4a5bd0;
    font-size: 9px;
    font-weight: 800;
  }

  /* ------------------------------ triggers --------------------------- */

  .trigger-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }

  .trigger-card {
    padding: 16px;
    border: 1px solid var(--line);
    border-radius: 15px;
    background: linear-gradient(180deg, #fff, #fafafc);
  }

  .trigger-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .trigger-head strong {
    font-size: 13.5px;
  }

  .trigger-readout {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    margin: 12px 0 10px;
  }

  .trigger-value {
    font-size: 27px;
    font-weight: 800;
    letter-spacing: -1px;
    color: var(--brand-dark);
    font-variant-numeric: tabular-nums;
  }

  .trigger-raw {
    color: #9a9aa6;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  .trigger-meter {
    position: relative;
    height: 96px;
    overflow: hidden;
    border-radius: 11px;
    background:
      repeating-linear-gradient(
        to top,
        #f2f2f7 0 1px,
        transparent 1px 20px
      ),
      #f7f7fa;
  }

  .trigger-fill {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    background: linear-gradient(180deg, var(--brand), var(--brand-dark));
    transition: height 0.06s linear;
  }

  .trigger-peak {
    position: absolute;
    left: 0;
    right: 0;
    height: 2px;
    background: #1b1b20;
    opacity: 0.55;
  }

  .trigger-foot {
    display: flex;
    justify-content: space-between;
    margin-top: 10px;
    color: #9a9aa6;
    font-size: 11px;
  }

  .trigger-foot strong {
    color: #3a3a44;
    font-variant-numeric: tabular-nums;
  }

  .bumper-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    margin-top: 14px;
  }

  .bumper {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 14px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: #fbfbfd;
    font-size: 12px;
  }

  .bumper strong {
    color: #9a9aa6;
    font-size: 10px;
    letter-spacing: 0.8px;
  }

  .bumper.active {
    border-color: var(--brand);
    background: var(--brand-soft);
  }

  .bumper.active strong {
    color: var(--brand-dark);
  }

  /* ------------------------------- sticks ---------------------------- */

  .deadzone-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 14px;
    margin-bottom: 18px;
    padding: 13px 15px;
    border: 1px solid var(--line);
    border-radius: 13px;
    background: #fbfbfd;
  }

  .deadzone-row label {
    font-size: 12px;
    font-weight: 700;
  }

  .deadzone-row label strong {
    color: var(--brand-dark);
    font-variant-numeric: tabular-nums;
  }

  .deadzone-hint {
    color: #9a9aa6;
    font-size: 11px;
  }

  input[type="range"] {
    width: 100%;
    height: 22px;
    margin: 0;
    accent-color: var(--brand);
    cursor: pointer;
  }

  .stick-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 14px;
  }

  .stick-card {
    padding: 18px;
    border: 1px solid var(--line);
    border-radius: 15px;
    background: linear-gradient(180deg, #fff, #fafafc);
  }

  .stick-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 14px;
  }

  .stick-head h4 {
    font-size: 13.5px;
  }

  .stick-mag {
    padding: 3px 9px;
    border-radius: 999px;
    background: var(--brand-soft);
    color: var(--brand-dark);
    font-size: 11px;
    font-weight: 800;
    font-variant-numeric: tabular-nums;
  }

  .stick-visual {
    position: relative;
    width: 100%;
    max-width: 200px;
    aspect-ratio: 1;
    margin: 0 auto;
    border-radius: 50%;
    background:
      radial-gradient(circle, #ffffff 0 42%, #f4f4f8 43% 72%, #ececf2 73% 100%);
    box-shadow: inset 0 0 0 1px #e6e6ee;
  }

  .ring {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    border-radius: 50%;
  }

  .ring.outer {
    width: 90%;
    height: 90%;
    border: 1px dashed #dddde6;
  }

  .ring.dead {
    border: 1px dashed rgba(255, 90, 31, 0.5);
    background: rgba(255, 90, 31, 0.05);
  }

  .crosshair {
    position: absolute;
    background: #e2e2ea;
  }

  .crosshair.horizontal {
    top: 50%;
    left: 0;
    width: 100%;
    height: 1px;
  }

  .crosshair.vertical {
    top: 0;
    left: 50%;
    width: 1px;
    height: 100%;
  }

  .stick-dot {
    position: absolute;
    width: 20px;
    height: 20px;
    transform: translate(-50%, -50%);
    border: 3px solid #fff;
    border-radius: 50%;
    background: linear-gradient(135deg, var(--brand), var(--brand-dark));
    box-shadow: 0 3px 10px rgba(230, 74, 20, 0.45);
    transition: left 0.05s linear, top 0.05s linear;
  }

  .axis-values {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
    margin-top: 15px;
  }

  .axis-values > div {
    padding: 8px 9px;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: #fff;
    text-align: center;
  }

  .axis-values span {
    display: block;
    color: #9a9aa6;
    font-size: 9.5px;
    font-weight: 700;
    letter-spacing: 0.4px;
    text-transform: uppercase;
  }

  .axis-values strong {
    display: block;
    margin-top: 3px;
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
  }

  .raw-axis {
    margin-top: 22px;
    padding-top: 18px;
    border-top: 1px solid var(--line);
  }

  .raw-axis h4 {
    margin-bottom: 12px;
    font-size: 13.5px;
  }

  .axis-row {
    display: grid;
    grid-template-columns: 68px minmax(0, 1fr) 62px;
    align-items: center;
    gap: 12px;
    margin: 11px 0;
  }

  .axis-label {
    color: var(--muted);
    font-size: 11px;
    font-weight: 600;
  }

  .axis-value {
    text-align: right;
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
  }

  .axis-track {
    position: relative;
    height: 8px;
    border-radius: 999px;
    background: linear-gradient(to right, #f0f0f5 0 49%, #d8d8e2 49% 51%, #f0f0f5 51% 100%);
  }

  .axis-center-line {
    position: absolute;
    top: -3px;
    left: 50%;
    width: 1px;
    height: 14px;
    background: #c6c6d2;
  }

  .axis-dot {
    position: absolute;
    top: 50%;
    width: 12px;
    height: 12px;
    transform: translate(-50%, -50%);
    border: 2px solid #fff;
    border-radius: 50%;
    background: linear-gradient(135deg, var(--brand), var(--brand-dark));
    box-shadow: 0 0 0 1px rgba(230, 74, 20, 0.55);
    transition: left 0.05s linear;
  }

  .axis-peak {
    position: absolute;
    top: 50%;
    width: 2px;
    height: 14px;
    transform: translate(-50%, -50%);
    border-radius: 2px;
    background: #1b1b20;
    opacity: 0.28;
  }

  /* ------------------------------- rumble ---------------------------- */

  .rumble-layout {
    display: grid;
    grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
    gap: 16px;
  }

  .rumble-controls {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 16px;
    border: 1px solid var(--line);
    border-radius: 15px;
    background: #fbfbfd;
  }

  .slider-row label {
    display: flex;
    justify-content: space-between;
    margin-bottom: 6px;
    font-size: 12px;
    font-weight: 700;
  }

  .slider-row label strong {
    color: var(--brand-dark);
    font-variant-numeric: tabular-nums;
  }

  .rumble-presets {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    align-content: start;
  }

  .preset {
    padding: 13px;
    border: 1px solid var(--line);
    border-radius: 13px;
    background: #fff;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s, transform 0.12s;
  }

  .preset:hover {
    border-color: var(--brand);
    background: var(--brand-soft);
  }

  .preset:active {
    transform: translateY(1px);
  }

  .preset strong {
    display: block;
    font-size: 12.5px;
  }

  .preset span {
    display: block;
    margin-top: 3px;
    color: #9a9aa6;
    font-size: 10.5px;
    font-variant-numeric: tabular-nums;
  }

  .preset:last-child:nth-child(odd) {
    grid-column: 1 / -1;
  }

  /* -------------------------------- debug ---------------------------- */

  .debug-grid {
    display: grid;
    grid-template-columns: 220px minmax(0, 1fr);
    gap: 14px;
  }

  .debug-facts {
    display: grid;
    gap: 8px;
    align-content: start;
  }

  .debug-facts > div {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: 11px;
    background: #fbfbfd;
    font-size: 11.5px;
  }

  .debug-facts span {
    color: var(--muted);
  }

  .debug-facts strong {
    font-variant-numeric: tabular-nums;
    text-align: right;
    overflow-wrap: anywhere;
  }

  .debug-json {
    min-width: 0;
  }

  .debug-json-head {
    margin-bottom: 10px;
  }

  .debug-json-head h4 {
    font-size: 13.5px;
  }

  .debug-json-head > span {
    color: #9a9aa6;
    font-size: 11px;
  }

  .debug-json pre {
    max-height: 340px;
    margin: 0;
    padding: 14px;
    overflow: auto;
    border: 1px solid #23232b;
    border-radius: 13px;
    background: #17171d;
    color: #d9d9e3;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 11px;
    line-height: 1.6;
  }

  .event-log {
    margin-top: 20px;
    padding-top: 18px;
    border-top: 1px solid var(--line);
  }

  .event-log ul {
    max-height: 260px;
    margin: 0;
    padding: 0;
    overflow: auto;
    list-style: none;
  }

  .event-log li {
    display: grid;
    grid-template-columns: 96px 74px minmax(0, 1fr);
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border-radius: 9px;
    font-size: 11.5px;
  }

  .event-log li:nth-child(odd) {
    background: #fbfbfd;
  }

  .log-time {
    color: #9a9aa6;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 10.5px;
    font-variant-numeric: tabular-nums;
  }

  .log-kind {
    justify-self: start;
    padding: 2px 8px;
    border-radius: 999px;
    background: #f1f1f6;
    color: #74747f;
    font-size: 9px;
    font-weight: 900;
    letter-spacing: 0.6px;
  }

  .event-log li.press .log-kind {
    background: var(--brand-soft);
    color: var(--brand-dark);
  }

  .log-label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* -------------------------------- notes ---------------------------- */

  .note {
    margin-top: 16px;
    padding: 12px 14px;
    border-radius: 11px;
    background: #f7f7fa;
    color: #74747f;
    font-size: 12px;
    line-height: 1.65;
  }

  /* -------------------------------- tips ----------------------------- */

  .tips-title {
    margin-bottom: 14px;
    font-size: 16px;
  }

  .tips-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }

  .tip {
    padding: 14px;
    border: 1px solid var(--line);
    border-radius: 13px;
    background: #fbfbfd;
  }

  .tip strong {
    display: block;
    font-size: 12.5px;
  }

  .tip p {
    margin-top: 4px !important;
    color: var(--muted);
    font-size: 11.5px;
    line-height: 1.6;
  }

  /* -------------------------------- toast ---------------------------- */

  .toast {
    position: fixed;
    left: 50%;
    bottom: 26px;
    z-index: 60;
    transform: translateX(-50%);
    padding: 12px 18px;
    border-radius: 12px;
    background: #17171d;
    color: #fff;
    font-size: 12.5px;
    font-weight: 600;
    box-shadow: 0 18px 40px -18px rgba(0, 0, 0, 0.6);
    animation: toast-in 0.2s ease-out;
  }

  .toast.error {
    background: #b32b1f;
  }

  @keyframes toast-in {
    from { opacity: 0; transform: translate(-50%, 10px); }
    to { opacity: 1; transform: translate(-50%, 0); }
  }

  /* -------------------------------- notice --------------------------- */

  .notice.error {
    border-color: #ffd6d1;
    background: #fff4f2;
    color: #992d24;
  }

  .notice.error p {
    margin-top: 6px !important;
    font-size: 12.5px;
    line-height: 1.65;
  }

  /* ------------------------------ responsive ------------------------- */

  @media (max-width: 900px) {
    .hero-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .hero-side {
      align-items: flex-start;
      flex-direction: row;
      flex-wrap: wrap;
      gap: 12px;
    }

    .gauge {
      width: 84px;
      height: 84px;
    }

    .gauge-value {
      font-size: 22px;
    }

    .guide,
    .tips-grid,
    .rumble-layout,
    .debug-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 700px) {
    .controller-grid,
    .stick-grid,
    .trigger-grid {
      grid-template-columns: minmax(0, 1fr);
    }

    .stats-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .button-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .deadzone-row {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (max-width: 480px) {
    .card {
      padding: 16px;
      border-radius: 16px;
    }

    .hero h1 {
      font-size: 24px;
    }

    .button-grid,
    .rumble-presets,
    .axis-values {
      grid-template-columns: minmax(0, 1fr);
    }

    .axis-values {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .section-head,
    .testing-head {
      align-items: flex-start;
      flex-direction: column;
    }

    .tab-bar button {
      flex: 1 1 100%;
    }

    .event-log li {
      grid-template-columns: minmax(0, 1fr);
      gap: 4px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .gt * {
      animation: none !important;
      transition: none !important;
    }
  }
`;