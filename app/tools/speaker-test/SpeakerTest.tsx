"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type Channel = "left" | "right" | "center";
type Waveform = "sine" | "triangle" | "square" | "sawtooth";
type Mode = "tone" | "sweep";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const MIN_FREQ = 20;
const MAX_FREQ = 20000;
const FREQ_STEPS = 1000;

const VOLUME_MIN = 5;
const VOLUME_MAX = 100;

const SWEEP_FROM = 80;
const SWEEP_TO = 16000;
const SWEEP_DURATION = 6;

const DURATION_MIN = 0.5;
const DURATION_MAX = 5;

const STORAGE_KEY = "speaker-test:settings:v1";

const FREQUENCY_PRESETS = [100, 250, 440, 1000, 4000, 8000, 12000] as const;

const WAVEFORMS: { id: Waveform; label: string }[] = [
  { id: "sine", label: "Sine" },
  { id: "triangle", label: "Triangle" },
  { id: "square", label: "Square" },
  { id: "sawtooth", label: "Saw" },
];

const CHANNEL_META: Record<Channel, { label: string; desc: string }> = {
  left: { label: "Left speaker", desc: "Channel L · pan −100%" },
  right: { label: "Right speaker", desc: "Channel R · pan +100%" },
  center: { label: "Both speakers", desc: "Mono · centre pan" },
};

const SEQUENCE: Channel[] = ["left", "right", "center"];

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const sliderToFrequency = (value: number) =>
  Math.round(MIN_FREQ * Math.pow(MAX_FREQ / MIN_FREQ, value / FREQ_STEPS));

const frequencyToSlider = (value: number) =>
  Math.round(
    (Math.log(clamp(value, MIN_FREQ, MAX_FREQ) / MIN_FREQ) /
      Math.log(MAX_FREQ / MIN_FREQ)) *
      FREQ_STEPS,
  );

const formatFrequency = (value: number) =>
  `${Math.round(value).toLocaleString("en-IN")} Hz`;

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function SpeakerTest() {
  /* --------------------------- settings --------------------------- */
  const [frequency, setFrequency] = useState(440);
  const [volume, setVolume] = useState(35);
  const [waveform, setWaveform] = useState<Waveform>("sine");
  const [duration, setDuration] = useState(1.5);
  const [continuous, setContinuous] = useState(false);

  /* --------------------------- runtime ---------------------------- */
  const [playing, setPlaying] = useState<Channel | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [progress, setProgress] = useState(0);
  const [sweepFrequency, setSweepFrequency] = useState<number | null>(null);
  const [sequenceRunning, setSequenceRunning] = useState(false);
  const [activeStep, setActiveStep] = useState<Channel | null>(null);
  const [error, setError] = useState("");
  const [supported, setSupported] = useState(true);

  /* ----------------------------- refs ----------------------------- */
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const timeDataRef = useRef<Uint8Array | null>(null);

  const activeRef = useRef<{
    osc: OscillatorNode;
    gain: GainNode;
    panner: StereoPannerNode | null;
  } | null>(null);

  const rafRef = useRef(0);
  const playIdRef = useRef(0);
  const sequenceTokenRef = useRef(0);
  const lastStateRef = useRef(0);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hydratedRef = useRef(false);

  const isSweeping = mode === "sweep";

  /* ---------------------------------------------------------------- */
  /*  Canvas visualiser                                               */
  /* ---------------------------------------------------------------- */

  const drawWaveform = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const cssWidth = canvas.clientWidth;
    const cssHeight = canvas.clientHeight;
    if (!cssWidth || !cssHeight) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetWidth = Math.round(cssWidth * dpr);
    const targetHeight = Math.round(cssHeight * dpr);

    if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
      canvas.width = targetWidth;
      canvas.height = targetHeight;
    }

    const ctx2d = canvas.getContext("2d");
    if (!ctx2d) return;

    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx2d.clearRect(0, 0, cssWidth, cssHeight);

    /* baseline */
    ctx2d.strokeStyle = "rgba(255, 255, 255, 0.07)";
    ctx2d.lineWidth = 1;
    ctx2d.beginPath();
    ctx2d.moveTo(0, cssHeight / 2);
    ctx2d.lineTo(cssWidth, cssHeight / 2);
    ctx2d.stroke();

    /* grid ticks */
    ctx2d.strokeStyle = "rgba(255, 255, 255, 0.04)";
    for (let i = 1; i < 6; i += 1) {
      const x = (cssWidth / 6) * i;
      ctx2d.beginPath();
      ctx2d.moveTo(x, 0);
      ctx2d.lineTo(x, cssHeight);
      ctx2d.stroke();
    }

    const analyser = analyserRef.current;
    const data = timeDataRef.current;

    const gradient = ctx2d.createLinearGradient(0, 0, cssWidth, 0);
    gradient.addColorStop(0, "#ff8a4c");
    gradient.addColorStop(0.45, "#ff5a1f");
    gradient.addColorStop(1, "#e64a14");

    ctx2d.lineWidth = 2.2;
    ctx2d.lineJoin = "round";
    ctx2d.lineCap = "round";
    ctx2d.strokeStyle = gradient;
    ctx2d.shadowColor = "rgba(255, 90, 31, 0.55)";
    ctx2d.shadowBlur = 14;

    ctx2d.beginPath();

    if (analyser && data) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      analyser.getByteTimeDomainData(data as any);

      const step = Math.max(1, Math.floor(data.length / Math.max(cssWidth, 1)));

      for (let i = 0; i < data.length; i += step) {
        const x = (i / (data.length - 1)) * cssWidth;
        const amplitude = (data[i] - 128) / 128;
        const y = cssHeight / 2 + amplitude * (cssHeight / 2 - 8);

        if (i === 0) ctx2d.moveTo(x, y);
        else ctx2d.lineTo(x, y);
      }
    } else {
      ctx2d.moveTo(0, cssHeight / 2);
      ctx2d.lineTo(cssWidth, cssHeight / 2);
    }

    ctx2d.stroke();
    ctx2d.shadowBlur = 0;
  }, []);

  /* initial paint + resize handling */
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => drawWaveform());

    const handleResize = () => drawWaveform();
    window.addEventListener("resize", handleResize);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", handleResize);
    };
  }, [drawWaveform]);

  /* ---------------------------------------------------------------- */
  /*  Audio context                                                   */
  /* ---------------------------------------------------------------- */

  const getContext = useCallback(async (): Promise<AudioContext> => {
    let ctx = audioContextRef.current;

    if (!ctx || ctx.state === "closed") {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;

      if (!Ctor) {
        throw new Error("Web Audio API unavailable");
      }

      ctx = new Ctor();

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.6;
      analyser.connect(ctx.destination);

      analyserRef.current = analyser;
      timeDataRef.current = new Uint8Array(analyser.fftSize);
      audioContextRef.current = ctx;
    }

    if (ctx.state === "suspended") {
      await ctx.resume();
    }

    return ctx;
  }, []);

  /* ---------------------------------------------------------------- */
  /*  Stop                                                            */
  /* ---------------------------------------------------------------- */

  const stopTone = useCallback(() => {
    playIdRef.current += 1;

    const active = activeRef.current;
    const ctx = audioContextRef.current;

    if (active) {
      const now = ctx ? ctx.currentTime : 0;

      try {
        if (ctx) {
          const gainParam = active.gain.gain;
          gainParam.cancelScheduledValues(now);
          gainParam.setValueAtTime(Math.max(gainParam.value, 0.0001), now);
          gainParam.exponentialRampToValueAtTime(0.0001, now + 0.06);
          active.osc.stop(now + 0.09);
        } else {
          active.osc.stop();
        }
      } catch {
        /* already stopped */
      }
    }

    setPlaying(null);
    setMode(null);
    setProgress(0);
    setSweepFrequency(null);
  }, []);

  /* ---------------------------------------------------------------- */
  /*  Play                                                            */
  /* ---------------------------------------------------------------- */

  const playTone = useCallback(
    async (
      channel: Channel,
      nextMode: Mode = "tone",
      options?: { loop?: boolean },
    ): Promise<void> => {
      const loop = options?.loop ?? continuous;

      setError("");
      stopTone();

      const myId = playIdRef.current;

      let ctx: AudioContext;

      try {
        ctx = await getContext();
      } catch {
        setSupported(false);
        setError(
          "The Web Audio API is not available in this browser. Please try a recent version of Chrome, Edge, Firefox or Safari.",
        );
        return;
      }

      if (playIdRef.current !== myId) return;

      const sweeping = nextMode === "sweep";
      const level = clamp(volume / 100, 0.0001, 1);
      const total = sweeping ? SWEEP_DURATION : duration;

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const panner =
        typeof ctx.createStereoPanner === "function"
          ? ctx.createStereoPanner()
          : null;
      const analyser = analyserRef.current;

      const start = ctx.currentTime + 0.03;
      const fadeIn = 0.03;
      const fadeOut = 0.09;

      osc.type = waveform;

      if (sweeping) {
        osc.frequency.setValueAtTime(SWEEP_FROM, start);
        osc.frequency.exponentialRampToValueAtTime(
          SWEEP_TO,
          start + SWEEP_DURATION,
        );
      } else {
        osc.frequency.setValueAtTime(frequency, start);
      }

      if (panner) {
        panner.pan.setValueAtTime(
          channel === "left" ? -1 : channel === "right" ? 1 : 0,
          start,
        );
      }

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(level, start + fadeIn);

      const end = start + total;

      if (sweeping || !loop) {
        const release = Math.max(start + fadeIn + 0.02, end - fadeOut);
        gain.gain.setValueAtTime(level, release);
        gain.gain.linearRampToValueAtTime(0, end);
      }

      osc.connect(gain);

      if (panner) {
        gain.connect(panner);
        if (analyser) panner.connect(analyser);
        else panner.connect(ctx.destination);
      } else if (analyser) {
        gain.connect(analyser);
      } else {
        gain.connect(ctx.destination);
      }

      activeRef.current = { osc, gain, panner };

      let settle: () => void = () => {};
      const finished = new Promise<void>((resolve) => {
        settle = resolve;
      });

      osc.onended = () => {
        try {
          osc.disconnect();
        } catch {
          /* noop */
        }
        try {
          gain.disconnect();
        } catch {
          /* noop */
        }
        try {
          panner?.disconnect();
        } catch {
          /* noop */
        }

        if (activeRef.current?.osc === osc) {
          activeRef.current = null;
          setPlaying(null);
          setMode(null);
          setProgress(0);
          setSweepFrequency(null);

          if (rafRef.current) {
            window.cancelAnimationFrame(rafRef.current);
            rafRef.current = 0;
          }

          window.setTimeout(() => {
            if (!activeRef.current) drawWaveform();
          }, 180);
        }

        settle();
      };

      setPlaying(channel);
      setMode(nextMode);
      setProgress(0);
      setSweepFrequency(sweeping ? SWEEP_FROM : null);

      osc.start(start);

      if (sweeping || !loop) {
        osc.stop(end + 0.02);
      }

      /* ---------------- animation loop ---------------- */
      const startedAt = performance.now();
      const runId = playIdRef.current;
      lastStateRef.current = 0;

      const tick = () => {
        if (playIdRef.current !== runId) return;

        drawWaveform();

        const now = performance.now();

        if (now - lastStateRef.current > 70) {
          lastStateRef.current = now;
          const elapsed = (now - startedAt) / 1000;

          if (sweeping) {
            const p = clamp(elapsed / SWEEP_DURATION, 0, 1);
            setProgress(p * 100);
            setSweepFrequency(
              SWEEP_FROM * Math.pow(SWEEP_TO / SWEEP_FROM, p),
            );
          } else if (!loop) {
            setProgress(clamp(elapsed / duration, 0, 1) * 100);
          }
        }

        rafRef.current = window.requestAnimationFrame(tick);
      };

      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      rafRef.current = window.requestAnimationFrame(tick);

      await finished;
    },
    [
      continuous,
      drawWaveform,
      duration,
      frequency,
      getContext,
      stopTone,
      volume,
      waveform,
    ],
  );

  /* ---------------------------------------------------------------- */
  /*  Orchestration                                                   */
  /* ---------------------------------------------------------------- */

  const cancelSequence = useCallback(() => {
    sequenceTokenRef.current += 1;
    setSequenceRunning(false);
    setActiveStep(null);
  }, []);

  const stopAll = useCallback(() => {
    cancelSequence();
    stopTone();
  }, [cancelSequence, stopTone]);

  const handleChannel = useCallback(
    (channel: Channel) => {
      cancelSequence();
      void playTone(channel);
    },
    [cancelSequence, playTone],
  );

  const handleSweep = useCallback(() => {
    cancelSequence();
    void playTone("center", "sweep", { loop: false });
  }, [cancelSequence, playTone]);

  const runSequence = useCallback(async () => {
    const token = sequenceTokenRef.current + 1;
    sequenceTokenRef.current = token;

    setSequenceRunning(true);
    setActiveStep(null);
    setError("");

    for (const channel of SEQUENCE) {
      if (sequenceTokenRef.current !== token) return;

      setActiveStep(channel);
      await playTone(channel, "tone", { loop: false });

      if (sequenceTokenRef.current !== token) return;
      await sleep(450);
    }

    if (sequenceTokenRef.current === token) {
      setSequenceRunning(false);
      setActiveStep(null);
    }
  }, [playTone]);

  /* ---------------------------------------------------------------- */
  /*  Keyboard shortcuts                                              */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;

      if (target) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          target.isContentEditable
        ) {
          return;
        }
      }

      if (event.metaKey || event.ctrlKey || event.altKey) return;

      switch (event.key.toLowerCase()) {
        case "l":
          event.preventDefault();
          handleChannel("left");
          break;
        case "r":
          event.preventDefault();
          handleChannel("right");
          break;
        case "b":
          event.preventDefault();
          handleChannel("center");
          break;
        case "s":
          event.preventDefault();
          stopAll();
          break;
        case "t":
          event.preventDefault();
          handleSweep();
          break;
        default:
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleChannel, handleSweep, stopAll]);

  /* ---------------------------------------------------------------- */
  /*  Persistence                                                     */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<{
          frequency: number;
          volume: number;
          waveform: Waveform;
          duration: number;
          continuous: boolean;
        }>;

        if (typeof saved.frequency === "number") {
          setFrequency(clamp(Math.round(saved.frequency), MIN_FREQ, MAX_FREQ));
        }
        if (typeof saved.volume === "number") {
          setVolume(clamp(Math.round(saved.volume), VOLUME_MIN, VOLUME_MAX));
        }
        if (
          typeof saved.waveform === "string" &&
          WAVEFORMS.some((item) => item.id === saved.waveform)
        ) {
          setWaveform(saved.waveform);
        }
        if (typeof saved.duration === "number") {
          setDuration(
            clamp(
              Math.round(saved.duration * 10) / 10,
              DURATION_MIN,
              DURATION_MAX,
            ),
          );
        }
        if (typeof saved.continuous === "boolean") {
          setContinuous(saved.continuous);
        }
      }
    } catch {
      /* ignore corrupt storage */
    }

    hydratedRef.current = true;
  }, []);

  useEffect(() => {
    if (!hydratedRef.current) return;

    try {
      window.localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ frequency, volume, waveform, duration, continuous }),
      );
    } catch {
      /* storage may be unavailable */
    }
  }, [continuous, duration, frequency, volume, waveform]);

  /* ---------------------------------------------------------------- */
  /*  Cleanup                                                         */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    return () => {
      sequenceTokenRef.current += 1;
      playIdRef.current += 1;

      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }

      const active = activeRef.current;
      activeRef.current = null;

      if (active) {
        try {
          active.osc.stop();
        } catch {
          /* noop */
        }
        try {
          active.osc.disconnect();
        } catch {
          /* noop */
        }
        try {
          active.gain.disconnect();
        } catch {
          /* noop */
        }
        try {
          active.panner?.disconnect();
        } catch {
          /* noop */
        }
      }

      const ctx = audioContextRef.current;
      audioContextRef.current = null;
      analyserRef.current = null;
      timeDataRef.current = null;

      if (ctx && ctx.state !== "closed") {
        void ctx.close().catch(() => {});
      }
    };
  }, []);

  /* ---------------------------------------------------------------- */
  /*  Derived values                                                  */
  /* ---------------------------------------------------------------- */

  const frequencyPercent = (frequencyToSlider(frequency) / FREQ_STEPS) * 100;
  const volumePercent =
    ((volume - VOLUME_MIN) / (VOLUME_MAX - VOLUME_MIN)) * 100;
  const durationPercent =
    ((duration - DURATION_MIN) / (DURATION_MAX - DURATION_MIN)) * 100;

  const timeLabel = (() => {
    if (!playing) return `${duration.toFixed(1)}s`;
    if (continuous && !isSweeping) return "Loop";
    if (isSweeping) {
      return `${(SWEEP_DURATION * (1 - progress / 100)).toFixed(1)}s`;
    }
    return `${(duration * (1 - progress / 100)).toFixed(1)}s`;
  })();

  const statusText = (() => {
    if (!playing) return "Idle — ready to test";
    if (isSweeping) return "Logarithmic sweep · both channels";
    if (sequenceRunning && activeStep) {
      return `Auto sequence · ${CHANNEL_META[activeStep].label}`;
    }
    return `Playing ${CHANNEL_META[playing].label}`;
  })();

  /* ---------------------------------------------------------------- */
  /*  Render                                                          */
  /* ---------------------------------------------------------------- */

  return (
    <section className="st">
      <header className="st-head">
        <div className="st-head-text">
          <span className="st-eyebrow">
            <i aria-hidden="true" />
            Audio diagnostics
          </span>
          <h2 className="st-title">
            Speaker <span>Test</span>
          </h2>
          <p className="st-subtitle">
            Verify every channel of your speakers or headphones with precision
            tones, logarithmic sweeps and a live waveform monitor. Everything
            runs locally in your browser — nothing is uploaded.
          </p>
        </div>

        <div className="st-badge" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none">
            <path
              d="M4 10v4h4l5 4V6l-5 4H4Z"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinejoin="round"
            />
            <path
              d="M16 9a5 5 0 0 1 0 6M18.5 6.5a8.5 8.5 0 0 1 0 11"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
            />
          </svg>
        </div>
      </header>

      {!supported && (
        <div className="st-error" role="alert">
          <strong>Browser not supported.</strong> This tool needs the Web Audio
          API. Try a recent version of Chrome, Edge, Firefox or Safari.
        </div>
      )}

      {/* ----------------------- visualiser ----------------------- */}
      <div className="st-viz">
        <div className="st-viz-head">
          <span className="st-viz-status" data-live={playing !== null}>
            <i aria-hidden="true" />
            {statusText}
          </span>

          <span className="st-viz-readout">
            {sweepFrequency !== null
              ? formatFrequency(sweepFrequency)
              : formatFrequency(frequency)}
            <em>{isSweeping ? "log sweep" : waveform}</em>
          </span>
        </div>

        <canvas ref={canvasRef} className="st-canvas" aria-hidden="true" />

        <div className="st-viz-foot">
          <div
            className="st-track"
            data-indeterminate={
              Boolean(playing) &&
              continuous &&
              !isSweeping &&
              !sequenceRunning
            }
          >
            <div
              className="st-track-fill"
              style={{ width: `${clamp(progress, 0, 100)}%` }}
            />
          </div>
          <span className="st-time">{timeLabel}</span>
        </div>
      </div>

      {/* ------------------------ channels ------------------------ */}
      <div className="st-card st-actions">
        <div className="st-channels">
          {(["left", "right"] as const).map((channel) => (
            <button
              key={channel}
              type="button"
              className="st-channel"
              data-active={playing === channel}
              data-step={activeStep === channel}
              aria-pressed={playing === channel}
              onClick={() => handleChannel(channel)}
            >
              <span className="st-channel-icon" aria-hidden="true">
                <svg viewBox="0 0 64 64" fill="none">
                  <rect
                    x="13"
                    y="5"
                    width="38"
                    height="54"
                    rx="9"
                    stroke="currentColor"
                    strokeWidth="2.4"
                  />
                  <circle
                    cx="32"
                    cy="23"
                    r="8.5"
                    stroke="currentColor"
                    strokeWidth="2.4"
                  />
                  <circle
                    cx="32"
                    cy="43"
                    r="5"
                    stroke="currentColor"
                    strokeWidth="2.4"
                  />
                </svg>
              </span>
              <strong className="st-channel-name">
                {CHANNEL_META[channel].label}
              </strong>
              <span className="st-channel-desc">
                {CHANNEL_META[channel].desc}
              </span>
              <span className="st-channel-cta">
                {playing === channel ? "Playing…" : "Play test"}
              </span>
            </button>
          ))}
        </div>

        <button
          type="button"
          className="st-center"
          data-active={playing === "center" && !isSweeping}
          aria-pressed={playing === "center" && !isSweeping}
          onClick={() => handleChannel("center")}
        >
          <span aria-hidden="true">◖ ))</span>
          {playing === "center" && !isSweeping
            ? "Playing both channels…"
            : "Test both speakers"}
        </button>

        <div className="st-action-foot">
          <button
            type="button"
            className="st-stop"
            onClick={stopAll}
            disabled={!playing && !sequenceRunning}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" />
            </svg>
            Stop sound
          </button>

          <span className="st-shortcuts">
            <kbd className="st-kbd">L</kbd>
            <kbd className="st-kbd">R</kbd>
            <kbd className="st-kbd">B</kbd>
            test
            <span className="st-sep">·</span>
            <kbd className="st-kbd">S</kbd>
            stop
            <span className="st-sep">·</span>
            <kbd className="st-kbd">T</kbd>
            sweep
          </span>
        </div>

        {error && (
          <div className="st-error" role="alert">
            <span aria-hidden="true">⚠</span>
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* ------------------------ settings ------------------------ */}
      <div className="st-grid">
        <div className="st-card">
          <h3 className="st-card-title">Signal</h3>
          <p className="st-card-sub">Shape the tone before you play it.</p>

          <div className="st-row">
            <div className="st-row-head">
              <label className="st-label" htmlFor="st-frequency">
                Frequency
              </label>
              <span className="st-value">{formatFrequency(frequency)}</span>
            </div>
            <input
              id="st-frequency"
              className="st-range"
              type="range"
              min={0}
              max={FREQ_STEPS}
              step={1}
              value={frequencyToSlider(frequency)}
              onChange={(event) =>
                setFrequency(sliderToFrequency(Number(event.target.value)))
              }
              style={{ "--fill": `${frequencyPercent}%` } as CSSProperties}
            />
            <div className="st-presets">
              {FREQUENCY_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="st-preset"
                  data-active={frequency === preset}
                  onClick={() => setFrequency(preset)}
                >
                  {preset >= 1000 ? `${preset / 1000}k` : preset} Hz
                </button>
              ))}
            </div>
          </div>

          <div className="st-row">
            <div className="st-row-head">
              <label className="st-label" htmlFor="st-volume">
                Volume
              </label>
              <span className="st-value">{volume}%</span>
            </div>
            <input
              id="st-volume"
              className="st-range"
              type="range"
              min={VOLUME_MIN}
              max={VOLUME_MAX}
              step={1}
              value={volume}
              onChange={(event) => setVolume(Number(event.target.value))}
              style={{ "--fill": `${volumePercent}%` } as CSSProperties}
            />
            <p className="st-hint-inline">
              Keep this low — especially when using headphones.
            </p>
          </div>

          <div className="st-row">
            <div className="st-row-head">
              <span className="st-label">Waveform</span>
            </div>
            <div className="st-segmented">
              {WAVEFORMS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  data-active={waveform === item.id}
                  onClick={() => setWaveform(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="st-card">
          <h3 className="st-card-title">Automation</h3>
          <p className="st-card-sub">
            Run a single tone, a sweep, or the full channel check.
          </p>

          <div className="st-row">
            <div className="st-row-head">
              <label className="st-label" htmlFor="st-duration">
                Tone duration
              </label>
              <span className="st-value">{duration.toFixed(1)} s</span>
            </div>
            <input
              id="st-duration"
              className="st-range"
              type="range"
              min={DURATION_MIN}
              max={DURATION_MAX}
              step={0.1}
              value={duration}
              onChange={(event) =>
                setDuration(Number(event.target.value))
              }
              style={{ "--fill": `${durationPercent}%` } as CSSProperties}
            />
          </div>

          <div className="st-toggle-row">
            <div>
              <span className="st-label">Loop until stopped</span>
              <p className="st-hint-inline">
                Hold the tone continuously instead of auto-stopping.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={continuous}
              aria-label="Loop until stopped"
              className="st-toggle"
              data-on={continuous}
              onClick={() => setContinuous((value) => !value)}
            >
              <span aria-hidden="true" />
            </button>
          </div>

          <div className="st-stack">
            <button
              type="button"
              className="st-btn st-btn-primary"
              onClick={() => void runSequence()}
              disabled={sequenceRunning}
            >
              {sequenceRunning ? "Running auto test…" : "Run full auto test"}
            </button>

            <button
              type="button"
              className="st-btn"
              onClick={handleSweep}
              disabled={sequenceRunning}
            >
              Frequency sweep · 80 Hz → 16 kHz
            </button>
          </div>
        </div>
      </div>

      {/* -------------------------- help ------------------------- */}
      <div className="st-help">
        <div className="st-card">
          <h3 className="st-card-title">How to test your speakers</h3>
          <ol className="st-steps">
            <li>Connect your headphones or speakers if needed.</li>
            <li>Set your device volume to a comfortable listening level.</li>
            <li>Click “Play test” on the left card — sound should come only from the left.</li>
            <li>Click “Play test” on the right card — sound should come only from the right.</li>
            <li>Test both speakers to confirm a centred, balanced output.</li>
            <li>Run the auto test for a hands-free left → right → centre check.</li>
          </ol>
        </div>

        <div className="st-card">
          <h3 className="st-card-title">Reading the results</h3>
          <ul className="st-bullets">
            <li>No sound on one side? Check the balance slider in your OS audio settings.</li>
            <li>Muffled or buzzing? Try a lower frequency or switch the waveform.</li>
            <li>Sound only in one ear usually points to a cable, jack, or driver issue.</li>
            <li>Silent tab? Make sure it isn’t muted and that autoplay is allowed.</li>
            <li>Using a laptop? Built-in speakers are often mono-ish — try headphones.</li>
          </ul>
        </div>
      </div>

      <div className="st-note">
        <span className="st-note-icon" aria-hidden="true">
          ⚠
        </span>
        <p>
          <strong>Safety tip:</strong> Start with a low volume and increase it
          gradually. Avoid prolonged exposure to loud tones — especially through
          headphones — as it can damage your hearing.
        </p>
      </div>

      {/* ------------------------- styles ------------------------ */}
      <style jsx>{`
        .st {
          --brand: #ff5a1f;
          --brand-dark: #e64a14;
          --brand-soft: #fff3ed;
          --brand-line: #ffd8c7;
          --ink: #101828;
          --ink-2: #344054;
          --ink-3: #475467;
          --muted: #667085;
          --line: #eaecf0;
          --line-2: #f2f4f7;
          width: 100%;
          color: var(--ink);
          -webkit-font-smoothing: antialiased;
        }

        /* ------------------------- header ------------------------ */

        .st-head {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 20px;
          margin-bottom: 20px;
        }

        .st-head-text {
          min-width: 0;
        }

        .st-eyebrow {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 6px 13px 6px 10px;
          border-radius: 999px;
          background: var(--brand-soft);
          color: var(--brand-dark);
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 1.4px;
          text-transform: uppercase;
        }

        .st-eyebrow i {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--brand);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.18);
        }

        .st-title {
          margin: 12px 0 6px;
          font-size: clamp(24px, 3.4vw, 32px);
          font-weight: 800;
          letter-spacing: -1px;
          line-height: 1.15;
        }

        .st-title span {
          background: linear-gradient(92deg, #ff5a1f, #e64a14);
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
        }

        .st-subtitle {
          margin: 0;
          max-width: 64ch;
          color: var(--muted);
          font-size: 13.5px;
          line-height: 1.65;
        }

        .st-badge {
          flex: 0 0 auto;
          display: grid;
          place-items: center;
          width: 56px;
          height: 56px;
          border-radius: 18px;
          color: #fff;
          background: linear-gradient(140deg, #ff7a45, #ff5a1f 45%, #e64a14);
          box-shadow: 0 12px 26px -12px rgba(230, 74, 20, 0.85);
        }

        .st-badge svg {
          width: 30px;
          height: 30px;
        }

        /* ---------------------- visualiser ---------------------- */

        .st-viz {
          position: relative;
          padding: 16px 18px 14px;
          border-radius: 20px;
          border: 1px solid #1e2731;
          background:
            radial-gradient(
              120% 160% at 0% 0%,
              rgba(255, 90, 31, 0.18),
              transparent 55%
            ),
            linear-gradient(160deg, #161d26, #0b0f14 72%);
          box-shadow: 0 24px 48px -34px rgba(16, 24, 40, 0.9);
          overflow: hidden;
        }

        .st-viz-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          flex-wrap: wrap;
        }

        .st-viz-status {
          display: inline-flex;
          align-items: center;
          gap: 9px;
          color: rgba(255, 255, 255, 0.6);
          font-size: 12px;
          font-weight: 600;
        }

        .st-viz-status i {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.26);
          transition: background 0.2s ease;
        }

        .st-viz-status[data-live="true"] {
          color: #fff;
        }

        .st-viz-status[data-live="true"] i {
          background: var(--brand);
          animation: st-ping 1.5s ease-out infinite;
        }

        @keyframes st-ping {
          0% {
            box-shadow: 0 0 0 0 rgba(255, 90, 31, 0.55);
          }
          100% {
            box-shadow: 0 0 0 11px rgba(255, 90, 31, 0);
          }
        }

        .st-viz-readout {
          display: inline-flex;
          align-items: baseline;
          gap: 8px;
          color: #fff;
          font-size: 13px;
          font-weight: 800;
          font-variant-numeric: tabular-nums;
          letter-spacing: 0.2px;
        }

        .st-viz-readout em {
          font-style: normal;
          color: rgba(255, 255, 255, 0.42);
          font-size: 10px;
          font-weight: 700;
          letter-spacing: 1px;
          text-transform: uppercase;
        }

        .st-canvas {
          position: relative;
          z-index: 1;
          display: block;
          width: 100%;
          height: 118px;
          margin: 6px 0 10px;
        }

        .st-viz-foot {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .st-track {
          position: relative;
          flex: 1;
          height: 6px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.1);
          overflow: hidden;
        }

        .st-track-fill {
          height: 100%;
          border-radius: 999px;
          background: linear-gradient(90deg, #ff8a4c, #ff5a1f 55%, #e64a14);
          box-shadow: 0 0 12px rgba(255, 90, 31, 0.65);
          transition: width 0.12s linear;
        }

        .st-track[data-indeterminate="true"] .st-track-fill {
          width: 34% !important;
          transition: none;
          animation: st-slide 1.2s ease-in-out infinite;
        }

        @keyframes st-slide {
          0% {
            transform: translateX(-110%);
          }
          100% {
            transform: translateX(330%);
          }
        }

        .st-time {
          min-width: 42px;
          text-align: right;
          color: rgba(255, 255, 255, 0.55);
          font-size: 11.5px;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
        }

        /* ------------------------- cards ------------------------ */

        .st-card {
          padding: 20px;
          border: 1px solid var(--line);
          border-radius: 18px;
          background: #fff;
          box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
        }

        .st-actions {
          margin-top: 16px;
        }

        .st-card-title {
          margin: 0;
          color: var(--ink);
          font-size: 15px;
          font-weight: 800;
          letter-spacing: -0.2px;
        }

        .st-card-sub {
          margin: 5px 0 0;
          color: var(--muted);
          font-size: 12.5px;
          line-height: 1.55;
        }

        /* ------------------------ channels ---------------------- */

        .st-channels {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px;
        }

        .st-channel {
          position: relative;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
          padding: 22px 14px 18px;
          border: 1px solid var(--line);
          border-radius: 16px;
          background: linear-gradient(180deg, #ffffff, #fcfcfd);
          color: var(--ink);
          text-align: center;
          cursor: pointer;
          transition:
            transform 0.18s ease,
            border-color 0.18s ease,
            box-shadow 0.18s ease,
            background 0.18s ease;
        }

        .st-channel:hover {
          transform: translateY(-2px);
          border-color: var(--brand-line);
          box-shadow: 0 18px 32px -22px rgba(230, 74, 20, 0.6);
        }

        .st-channel:active {
          transform: translateY(0);
        }

        .st-channel:focus-visible {
          outline: 2px solid var(--brand);
          outline-offset: 3px;
        }

        .st-channel[data-active="true"] {
          border-color: var(--brand);
          background: linear-gradient(180deg, #fff8f4, #fff1ea);
          box-shadow:
            0 0 0 3px rgba(255, 90, 31, 0.14),
            0 20px 36px -24px rgba(230, 74, 20, 0.85);
        }

        .st-channel[data-step="true"] {
          border-color: var(--brand-line);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.1);
        }

        .st-channel-icon {
          display: grid;
          place-items: center;
          width: 64px;
          height: 64px;
          margin-bottom: 8px;
          border-radius: 20px;
          background: linear-gradient(150deg, #fff2ec, #ffe2d4);
          color: var(--brand-dark);
          transition:
            background 0.2s ease,
            color 0.2s ease,
            box-shadow 0.2s ease;
        }

        .st-channel-icon svg {
          width: 38px;
          height: 38px;
        }

        .st-channel[data-active="true"] .st-channel-icon {
          background: linear-gradient(150deg, #ff7a45, #ff5a1f 60%, #e64a14);
          color: #fff;
          box-shadow: 0 12px 24px -14px rgba(230, 74, 20, 0.95);
          animation: st-breathe 1.3s ease-in-out infinite;
        }

        @keyframes st-breathe {
          0%,
          100% {
            transform: scale(1);
          }
          50% {
            transform: scale(1.06);
          }
        }

        .st-channel-name {
          color: var(--ink);
          font-size: 14.5px;
          font-weight: 800;
        }

        .st-channel-desc {
          color: var(--muted);
          font-size: 11.5px;
          font-weight: 500;
        }

        .st-channel-cta {
          margin-top: 13px;
          padding: 8px 20px;
          border-radius: 999px;
          background: linear-gradient(95deg, #ff5a1f, #e64a14);
          color: #fff;
          font-size: 11.5px;
          font-weight: 700;
          letter-spacing: 0.3px;
          transition: filter 0.18s ease;
        }

        .st-channel[data-active="true"] .st-channel-cta {
          filter: brightness(0.92);
        }

        .st-center {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 10px;
          width: 100%;
          margin-top: 12px;
          padding: 14px 18px;
          border: 1px dashed var(--brand-line);
          border-radius: 14px;
          background: #fffaf7;
          color: var(--brand-dark);
          font-size: 13.5px;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.18s ease;
        }

        .st-center:hover {
          border-style: solid;
          background: var(--brand-soft);
        }

        .st-center:focus-visible {
          outline: 2px solid var(--brand);
          outline-offset: 3px;
        }

        .st-center[data-active="true"] {
          border-style: solid;
          border-color: transparent;
          background: linear-gradient(90deg, #ff5a1f, #e64a14);
          color: #fff;
          box-shadow: 0 16px 30px -20px rgba(230, 74, 20, 0.95);
        }

        .st-center span[aria-hidden="true"] {
          font-size: 17px;
          letter-spacing: 1px;
        }

        /* ------------------------ action foot ------------------- */

        .st-action-foot {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
          margin-top: 16px;
        }

        .st-stop {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 11px 20px;
          border: 1px solid #fecdbb;
          border-radius: 12px;
          background: #fff;
          color: var(--brand-dark);
          font-size: 12.5px;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.18s ease;
        }

        .st-stop:hover:not(:disabled) {
          background: var(--brand-soft);
          border-color: var(--brand-line);
        }

        .st-stop:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .st-shortcuts {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          flex-wrap: wrap;
          color: var(--muted);
          font-size: 11px;
          font-weight: 600;
        }

        .st-sep {
          color: #cfd4dc;
          margin: 0 2px;
        }

        .st-kbd {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 20px;
          padding: 2px 6px;
          border: 1px solid var(--line);
          border-bottom-width: 2px;
          border-radius: 6px;
          background: #fff;
          color: var(--ink-3);
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 10px;
          font-weight: 700;
          line-height: 1.4;
        }

        .st-error {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          margin-top: 14px;
          padding: 12px 14px;
          border: 1px solid #fecdca;
          border-radius: 12px;
          background: #fef3f2;
          color: #b42318;
          font-size: 12.5px;
          line-height: 1.55;
        }

        /* ------------------------ settings ---------------------- */

        .st-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px;
          margin-top: 16px;
        }

        .st-row {
          margin-top: 20px;
        }

        .st-row:first-of-type {
          margin-top: 18px;
        }

        .st-row-head {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 11px;
        }

        .st-label {
          color: var(--ink-3);
          font-size: 12.5px;
          font-weight: 700;
        }

        .st-value {
          color: var(--brand-dark);
          font-size: 13px;
          font-weight: 800;
          font-variant-numeric: tabular-nums;
        }

        .st-hint-inline {
          margin: 8px 0 0;
          color: #98a2b3;
          font-size: 11.5px;
          line-height: 1.5;
        }

        /* ------------------------- range ------------------------ */

        .st-range {
          -webkit-appearance: none;
          appearance: none;
          display: block;
          width: 100%;
          height: 6px;
          border-radius: 999px;
          background: linear-gradient(
            90deg,
            #ff5a1f 0%,
            #e64a14 var(--fill, 50%),
            #eef1f5 var(--fill, 50%),
            #eef1f5 100%
          );
          cursor: pointer;
          outline: none;
        }

        .st-range::-webkit-slider-thumb {
          -webkit-appearance: none;
          width: 18px;
          height: 18px;
          border-radius: 50%;
          background: #fff;
          border: 3px solid var(--brand);
          box-shadow: 0 2px 8px rgba(230, 74, 20, 0.42);
          cursor: grab;
          transition: transform 0.15s ease;
        }

        .st-range::-webkit-slider-thumb:active {
          cursor: grabbing;
          transform: scale(1.14);
        }

        .st-range::-moz-range-thumb {
          width: 14px;
          height: 14px;
          border-radius: 50%;
          background: #fff;
          border: 3px solid var(--brand);
          box-shadow: 0 2px 8px rgba(230, 74, 20, 0.42);
          cursor: grab;
        }

        .st-range::-moz-range-track {
          height: 6px;
          border-radius: 999px;
          background: transparent;
        }

        .st-range:focus-visible {
          outline: 2px solid rgba(255, 90, 31, 0.55);
          outline-offset: 5px;
        }

        /* ------------------------ presets ----------------------- */

        .st-presets {
          display: flex;
          flex-wrap: wrap;
          gap: 7px;
          margin-top: 13px;
        }

        .st-preset {
          padding: 6px 11px;
          border: 1px solid var(--line);
          border-radius: 999px;
          background: #fff;
          color: var(--ink-3);
          font-size: 11px;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
          cursor: pointer;
          transition: all 0.16s ease;
        }

        .st-preset:hover {
          border-color: var(--brand-line);
          background: #fff8f4;
          color: var(--brand-dark);
        }

        .st-preset[data-active="true"] {
          border-color: transparent;
          background: linear-gradient(90deg, #ff5a1f, #e64a14);
          color: #fff;
          box-shadow: 0 8px 16px -10px rgba(230, 74, 20, 0.9);
        }

        /* ----------------------- segmented ---------------------- */

        .st-segmented {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 4px;
          padding: 4px;
          border-radius: 12px;
          background: var(--line-2);
        }

        .st-segmented button {
          padding: 9px 4px;
          border: 0;
          border-radius: 9px;
          background: transparent;
          color: var(--muted);
          font-size: 11.5px;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.16s ease;
        }

        .st-segmented button:hover {
          color: var(--ink-2);
        }

        .st-segmented button[data-active="true"] {
          background: #fff;
          color: var(--brand-dark);
          box-shadow: 0 1px 3px rgba(16, 24, 40, 0.12);
        }

        /* ------------------------- toggle ----------------------- */

        .st-toggle-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          margin-top: 22px;
          padding-top: 18px;
          border-top: 1px dashed var(--line);
        }

        .st-toggle {
          position: relative;
          flex: 0 0 auto;
          width: 46px;
          height: 26px;
          padding: 0;
          border: 0;
          border-radius: 999px;
          background: #e4e7ec;
          cursor: pointer;
          transition: background 0.2s ease;
        }

        .st-toggle[data-on="true"] {
          background: linear-gradient(90deg, #ff5a1f, #e64a14);
        }

        .st-toggle span {
          position: absolute;
          top: 3px;
          left: 3px;
          width: 20px;
          height: 20px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 3px rgba(16, 24, 40, 0.28);
          transition: transform 0.2s cubic-bezier(0.4, 0, 0.2, 1);
        }

        .st-toggle[data-on="true"] span {
          transform: translateX(20px);
        }

        /* ------------------------- buttons ---------------------- */

        .st-stack {
          display: grid;
          gap: 10px;
          margin-top: 20px;
        }

        .st-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          width: 100%;
          padding: 12px 16px;
          border: 1px solid var(--line);
          border-radius: 12px;
          background: #fff;
          color: var(--ink-2);
          font-size: 12.5px;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.18s ease;
        }

        .st-btn:hover:not(:disabled) {
          border-color: var(--brand-line);
          background: #fffaf7;
          color: var(--brand-dark);
        }

        .st-btn:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        .st-btn-primary {
          border: 0;
          background: linear-gradient(95deg, #ff5a1f, #e64a14);
          color: #fff;
          box-shadow: 0 14px 26px -16px rgba(230, 74, 20, 0.95);
        }

        .st-btn-primary:hover:not(:disabled) {
          background: linear-gradient(95deg, #ff6b33, #f0521a);
          color: #fff;
          transform: translateY(-1px);
          box-shadow: 0 18px 32px -16px rgba(230, 74, 20, 1);
        }

        /* -------------------------- help ------------------------ */

        .st-help {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px;
          margin-top: 16px;
        }

        .st-steps {
          margin: 14px 0 0;
          padding: 0;
          list-style: none;
          display: grid;
          gap: 10px;
          counter-reset: step;
        }

        .st-steps li {
          position: relative;
          padding-left: 32px;
          color: var(--ink-3);
          font-size: 12.5px;
          line-height: 1.6;
          counter-increment: step;
        }

        .st-steps li::before {
          content: counter(step);
          position: absolute;
          left: 0;
          top: 1px;
          display: grid;
          place-items: center;
          width: 21px;
          height: 21px;
          border-radius: 50%;
          background: var(--brand-soft);
          color: var(--brand-dark);
          font-size: 10.5px;
          font-weight: 800;
        }

        .st-bullets {
          margin: 14px 0 0;
          padding: 0;
          list-style: none;
          display: grid;
          gap: 10px;
        }

        .st-bullets li {
          position: relative;
          padding-left: 20px;
          color: var(--ink-3);
          font-size: 12.5px;
          line-height: 1.6;
        }

        .st-bullets li::before {
          content: "";
          position: absolute;
          left: 2px;
          top: 7px;
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: linear-gradient(140deg, #ff5a1f, #e64a14);
        }

        /* --------------------------- note ----------------------- */

        .st-note {
          display: flex;
          align-items: flex-start;
          gap: 12px;
          margin-top: 16px;
          padding: 15px 16px;
          border: 1px solid #ffe0cf;
          border-radius: 14px;
          background: linear-gradient(180deg, #fff9f5, #fff4ed);
          color: #7a5340;
          font-size: 12.5px;
          line-height: 1.65;
        }

        .st-note p {
          margin: 0;
        }

        .st-note strong {
          color: var(--brand-dark);
        }

        .st-note-icon {
          display: grid;
          place-items: center;
          flex: 0 0 auto;
          width: 24px;
          height: 24px;
          border-radius: 50%;
          background: #ffe6d8;
          color: var(--brand-dark);
          font-size: 13px;
          line-height: 1;
        }

        /* ------------------------- responsive ------------------- */

        @media (max-width: 860px) {
          .st-grid,
          .st-help {
            grid-template-columns: minmax(0, 1fr);
          }
        }

        @media (max-width: 560px) {
          .st-card {
            padding: 16px;
          }

          .st-viz {
            padding: 14px 14px 12px;
            border-radius: 16px;
          }

          .st-canvas {
            height: 96px;
          }

          .st-badge {
            width: 46px;
            height: 46px;
            border-radius: 14px;
          }

          .st-badge svg {
            width: 24px;
            height: 24px;
          }

          .st-channel {
            padding: 18px 10px 15px;
          }

          .st-channel-icon {
            width: 54px;
            height: 54px;
            border-radius: 16px;
          }

          .st-channel-icon svg {
            width: 32px;
            height: 32px;
          }

          .st-action-foot {
            justify-content: center;
          }

          .st-shortcuts {
            display: none;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .st-viz-status[data-live="true"] i,
          .st-channel[data-active="true"] .st-channel-icon,
          .st-track[data-indeterminate="true"] .st-track-fill {
            animation: none;
          }

          .st-channel,
          .st-btn,
          .st-center,
          .st-stop,
          .st-track-fill,
          .st-toggle span {
            transition: none;
          }
        }
      `}</style>
    </section>
  );
}