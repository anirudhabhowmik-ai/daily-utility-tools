"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";
import { encodeMp3 } from "../audio-utils/encodeMp3";

const MAX_BYTES = 50 * 1024 * 1024;
const MAX_SECONDS = 15 * 60;
const MIN_SELECTION = 0.02;
const MAX_ZOOM = 64;

type Format = "mp3" | "wav";
type Scope = "selection" | "all";

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function formatTime(seconds: number, withMs = true) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const totalMs = Math.round(safe * 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  const base =
    h > 0
      ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
      : `${m}:${String(s).padStart(2, "0")}`;
  return withMs ? `${base}.${String(ms).padStart(3, "0")}` : base;
}

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / Math.pow(1024, index)).toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function parseTime(input: string): number | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  const parts = trimmed.split(":");
  if (parts.length < 2 || parts.length > 3) return null;
  let total = 0;
  for (const part of parts) {
    const value = Number(part);
    if (!Number.isFinite(value) || value < 0) return null;
    total = total * 60 + value;
  }
  return total;
}

type Peaks = { min: Float32Array; max: Float32Array; buckets: number };

function computePeaks(buffer: AudioBuffer): Peaks {
  const buckets = Math.min(30000, Math.max(1500, Math.ceil(buffer.length / 256)));
  const min = new Float32Array(buckets);
  const max = new Float32Array(buckets);
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c += 1) channels.push(buffer.getChannelData(c));
  const per = buffer.length / buckets;
  for (let i = 0; i < buckets; i += 1) {
    const from = Math.floor(i * per);
    const to = Math.min(buffer.length, Math.max(from + 1, Math.floor((i + 1) * per)));
    let lo = 0;
    let hi = 0;
    for (let c = 0; c < channels.length; c += 1) {
      const data = channels[c];
      for (let s = from; s < to; s += 1) {
        const value = data[s];
        if (value < lo) lo = value;
        if (value > hi) hi = value;
      }
    }
    min[i] = lo;
    max[i] = hi;
  }
  return { min, max, buckets };
}

function encodeWav(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const blockAlign = numChannels * 2;
  const dataSize = length * blockAlign;
  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);
  const writeString = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, dataSize, true);
  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c += 1) channels.push(buffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < length; i += 1) {
    for (let c = 0; c < numChannels; c += 1) {
      const sample = clamp(channels[c][i], -1, 1);
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([arrayBuffer], { type: "audio/wav" });
}

export default function Mp3Cutter() {
  const fileInput = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [buffer, setBuffer] = useState<AudioBuffer | null>(null);
  const [busy, setBusy] = useState(false);
  const [encoding, setEncoding] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [startText, setStartText] = useState("0.00");
  const [endText, setEndText] = useState("0.00");
  const startFocused = useRef(false);
  const endFocused = useRef(false);

  const [playhead, setPlayhead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [scope, setScope] = useState<Scope>("selection");
  const [loop, setLoop] = useState(true);

  const [zoom, setZoom] = useState(1);
  const [viewStart, setViewStart] = useState(0);

  const [fadeIn, setFadeIn] = useState(0);
  const [fadeOut, setFadeOut] = useState(0);
  const [gainDb, setGainDb] = useState(0);
  const [normalize, setNormalize] = useState(false);
  const [mono, setMono] = useState(false);

  const [format, setFormat] = useState<Format>("mp3");
  const [bitrate, setBitrate] = useState(192);
  const [outputName, setOutputName] = useState("cut-audio");

  const [result, setResult] = useState<{ url: string; size: number; name: string } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const contextRef = useRef<AudioContext | null>(null);
  const bufferRef = useRef<AudioBuffer | null>(null);
  const peaksRef = useRef<Peaks | null>(null);
  const playheadRef = useRef(0);
  const rafRef = useRef(0);
  const playbackRef = useRef<{
    ctx: AudioContext;
    source: AudioBufferSourceNode;
    startedAt: number;
    from: number;
    to: number;
  } | null>(null);
  const loadIdRef = useRef(0);
  const exportIdRef = useRef(0);
  const dragRef = useRef<{
    mode: "start" | "end" | "new";
    anchor: number;
    startX: number;
    moved: boolean;
    origStart: number;
    origEnd: number;
  } | null>(null);
  const stateRef = useRef({
    start: 0,
    end: 0,
    zoom: 1,
    viewStart: 0,
    duration: 0,
    loop: true,
    scope: "selection" as Scope,
  });

  const duration = buffer?.duration ?? 0;
  const selectionDuration = Math.max(0, end - start);
  const locked = busy || encoding;
  const maxFade = Math.max(0.1, selectionDuration / 2);
  const outputChannels = mono ? 1 : buffer?.numberOfChannels ?? 2;

  const estimatedSize = useMemo(() => {
    if (!buffer) return 0;
    if (format === "wav") return selectionDuration * buffer.sampleRate * outputChannels * 2 + 44;
    return ((bitrate * 1000) / 8) * selectionDuration;
  }, [buffer, format, selectionDuration, outputChannels, bitrate]);

  /* ------------------------------------------------------------------ */
  /* Waveform rendering                                                  */
  /* ------------------------------------------------------------------ */

  const drawWaveform = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (cssW < 2 || cssH < 2) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const pixelW = Math.round(cssW * dpr);
    const pixelH = Math.round(cssH * dpr);
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    const background = ctx.createLinearGradient(0, 0, 0, cssH);
    background.addColorStop(0, "#0a1120");
    background.addColorStop(1, "#060b14");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, cssW, cssH);

    const buf = bufferRef.current;
    const peaks = peaksRef.current;

    if (!buf || !peaks) {
      ctx.fillStyle = "rgba(148,163,184,0.6)";
      ctx.font = "500 12px ui-sans-serif, system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("Load an MP3 to see its waveform", cssW / 2, cssH / 2);
      ctx.textAlign = "start";
      return;
    }

    const st = stateRef.current;
    const span = st.duration / st.zoom;
    const vs = st.viewStart;
    const toX = (time: number) => ((time - vs) / span) * cssW;
    const mid = cssH / 2;
    const amp = (cssH / 2) * 0.86;

    /* --- grid + ruler ------------------------------------------------- */
    const steps = [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800];
    const step = steps.find((candidate) => candidate >= span / 8) ?? 3600;
    const firstIndex = Math.ceil(vs / step);
    const lastIndex = Math.floor((vs + span) / step);

    ctx.lineWidth = 1;
    ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    ctx.textBaseline = "top";

    for (let i = firstIndex; i <= lastIndex; i += 1) {
      const time = i * step;
      const x = Math.round(toX(time)) + 0.5;
      ctx.strokeStyle = i === 0 ? "rgba(148,163,184,0.25)" : "rgba(148,163,184,0.1)";
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, cssH);
      ctx.stroke();
      ctx.fillStyle = "rgba(148,163,184,0.65)";
      ctx.fillText(formatTime(time, step < 1), x + 4, 4);
    }

    ctx.strokeStyle = "rgba(148,163,184,0.09)";
    ctx.beginPath();
    ctx.moveTo(0, Math.round(mid) + 0.5);
    ctx.lineTo(cssW, Math.round(mid) + 0.5);
    ctx.stroke();

    /* --- waveform columns --------------------------------------------- */
    const columns: Array<{ x: number; top: number; height: number }> = [];
    const bucketsPerSecond = peaks.buckets / st.duration;

    for (let x = 0; x < cssW; x += 1) {
      const timeA = vs + (x / cssW) * span;
      const timeB = vs + ((x + 1) / cssW) * span;
      let from = Math.floor(timeA * bucketsPerSecond);
      let to = Math.ceil(timeB * bucketsPerSecond);
      if (to <= 0 || from >= peaks.buckets) continue;
      from = clamp(from, 0, peaks.buckets - 1);
      to = clamp(Math.max(from + 1, to), 1, peaks.buckets);

      let lo = 0;
      let hi = 0;
      for (let b = from; b < to; b += 1) {
        if (peaks.min[b] < lo) lo = peaks.min[b];
        if (peaks.max[b] > hi) hi = peaks.max[b];
      }
      const top = mid - hi * amp;
      const bottom = mid - lo * amp;
      columns.push({ x, top, height: Math.max(1, bottom - top) });
    }

    const paint = (color: string, clipFrom: number, clipTo: number) => {
      if (clipTo <= clipFrom) return;
      ctx.save();
      ctx.beginPath();
      ctx.rect(clipFrom, 0, clipTo - clipFrom, cssH);
      ctx.clip();
      ctx.fillStyle = color;
      for (const column of columns) ctx.fillRect(column.x, column.top, 1, column.height);
      ctx.restore();
    };

    const xStart = toX(st.start);
    const xEnd = toX(st.end);

    paint("rgba(148,163,184,0.5)", 0, cssW);
    paint("#38bdf8", xStart, xEnd);

    /* --- dim everything outside the selection ------------------------- */
    ctx.fillStyle = "rgba(2,6,23,0.55)";
    if (xStart > 0) ctx.fillRect(0, 0, Math.min(xStart, cssW), cssH);
    if (xEnd < cssW) ctx.fillRect(Math.max(0, xEnd), 0, cssW - Math.max(0, xEnd), cssH);

    /* --- selection frame ---------------------------------------------- */
    ctx.strokeStyle = "rgba(56,189,248,0.9)";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(Math.round(xStart) + 0.5, 0);
    ctx.lineTo(Math.round(xStart) + 0.5, cssH);
    ctx.moveTo(Math.round(xEnd) + 0.5, 0);
    ctx.lineTo(Math.round(xEnd) + 0.5, cssH);
    ctx.stroke();

    ctx.fillStyle = "#38bdf8";
    if (xStart >= -2 && xStart <= cssW + 2) {
      ctx.fillRect(Math.round(xStart) - 2, 0, 4, 14);
      ctx.fillRect(Math.round(xStart) - 2, cssH - 14, 4, 14);
    }
    if (xEnd >= -2 && xEnd <= cssW + 2) {
      ctx.fillRect(Math.round(xEnd) - 2, 0, 4, 14);
      ctx.fillRect(Math.round(xEnd) - 2, cssH - 14, 4, 14);
    }

    /* --- playhead ------------------------------------------------------ */
    const xHead = toX(playheadRef.current);
    if (xHead >= -1 && xHead <= cssW + 1) {
      ctx.strokeStyle = "#f472b6";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(Math.round(xHead) + 0.5, 0);
      ctx.lineTo(Math.round(xHead) + 0.5, cssH);
      ctx.stroke();
      ctx.fillStyle = "#f472b6";
      ctx.beginPath();
      ctx.moveTo(xHead - 5, 0);
      ctx.lineTo(xHead + 5, 0);
      ctx.lineTo(xHead, 8);
      ctx.closePath();
      ctx.fill();
    }
  }, []);

  useEffect(() => {
    bufferRef.current = buffer;
    const total = buffer?.duration ?? 0;
    const span = total / zoom;
    const clampedView = clamp(viewStart, 0, Math.max(0, total - span));
    stateRef.current = {
      start,
      end,
      zoom,
      viewStart: clampedView,
      duration: total,
      loop,
      scope,
    };
    drawWaveform();
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => drawWaveform());
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [drawWaveform]);

  useEffect(() => {
    if (!startFocused.current) setStartText(start.toFixed(2));
  }, [start]);

  useEffect(() => {
    if (!endFocused.current) setEndText(end.toFixed(2));
  }, [end]);

  useEffect(() => {
    if (!result) return;
    return () => URL.revokeObjectURL(result.url);
  }, [result]);

  /* ------------------------------------------------------------------ */
  /* Playback                                                            */
  /* ------------------------------------------------------------------ */

  const stopSource = useCallback(() => {
    const active = playbackRef.current;
    playbackRef.current = null;
    if (active) {
      try {
        active.source.onended = null;
      } catch {
        /* already stopped */
      }
      try {
        active.source.stop();
      } catch {
        /* already stopped */
      }
      try {
        active.source.disconnect();
      } catch {
        /* already disconnected */
      }
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    setPlaying(false);
  }, []);

  const startTicker = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    let lastUiPaint = 0;

    const tick = () => {
      const active = playbackRef.current;
      if (!active) return;

      let time = active.from + (active.ctx.currentTime - active.startedAt);

      if (time >= active.to - 0.0005) {
        if (stateRef.current.loop) {
          const buf = bufferRef.current;
          if (!buf) {
            stopSource();
            return;
          }
          try {
            active.source.disconnect();
          } catch {
            /* noop */
          }
          const source = active.ctx.createBufferSource();
          source.buffer = buf;
          source.connect(active.ctx.destination);
          try {
            source.start(0, active.from, active.to - active.from);
          } catch {
            stopSource();
            return;
          }
          active.source = source;
          active.startedAt = active.ctx.currentTime;
          time = active.from;
        } else {
          playheadRef.current = active.to;
          setPlayhead(active.to);
          drawWaveform();
          stopSource();
          return;
        }
      }

      playheadRef.current = time;
      drawWaveform();

      const st = stateRef.current;
      if (st.zoom > 1 && st.duration > 0) {
        const visible = st.duration / st.zoom;
        if (time < st.viewStart || time > st.viewStart + visible * 0.92) {
          setViewStart(clamp(time - visible * 0.12, 0, Math.max(0, st.duration - visible)));
        }
      }

      const now = performance.now();
      if (now - lastUiPaint > 90) {
        lastUiPaint = now;
        setPlayhead(time);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [drawWaveform, stopSource]);

  const togglePlay = useCallback(async () => {
    if (playbackRef.current) {
      stopSource();
      return;
    }
    const ctx = contextRef.current;
    const buf = bufferRef.current;
    if (!ctx || !buf) return;

    const total = buf.duration;
    let from: number;
    let to: number;

    if (scope === "all") {
      from = clamp(playheadRef.current, 0, Math.max(0, total - MIN_SELECTION));
      to = total;
    } else {
      from =
        playheadRef.current > start && playheadRef.current < end - MIN_SELECTION
          ? playheadRef.current
          : start;
      to = end;
    }

    if (to - from < MIN_SELECTION) {
      setError("Select at least 0.02 seconds to preview.");
      return;
    }

    try {
      await ctx.resume();
    } catch {
      /* ignore */
    }

    const source = ctx.createBufferSource();
    source.buffer = buf;
    source.connect(ctx.destination);

    try {
      source.start(0, from, to - from);
    } catch {
      setError("Playback could not start in this browser.");
      return;
    }

    playbackRef.current = { ctx, source, startedAt: ctx.currentTime, from, to };
    playheadRef.current = from;
    setPlayhead(from);
    setPlaying(true);
    startTicker();
  }, [end, scope, start, startTicker, stopSource]);

  const stopPlayback = useCallback(() => {
    stopSource();
    const from = scope === "selection" ? start : 0;
    playheadRef.current = from;
    setPlayhead(from);
    drawWaveform();
  }, [drawWaveform, scope, start, stopSource]);

  useEffect(() => {
    return () => {
      loadIdRef.current += 1;
      exportIdRef.current += 1;
      const active = playbackRef.current;
      playbackRef.current = null;
      if (active) {
        try {
          active.source.stop();
        } catch {
          /* noop */
        }
      }
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (contextRef.current && contextRef.current.state !== "closed") {
        void contextRef.current.close();
      }
    };
  }, []);

  /* ------------------------------------------------------------------ */
  /* File loading                                                        */
  /* ------------------------------------------------------------------ */

  function reset() {
    loadIdRef.current += 1;
    exportIdRef.current += 1;
    stopSource();
    if (contextRef.current && contextRef.current.state !== "closed") {
      void contextRef.current.close();
    }
    contextRef.current = null;
    bufferRef.current = null;
    peaksRef.current = null;
    playheadRef.current = 0;
    if (fileInput.current) fileInput.current.value = "";
    setFile(null);
    setBuffer(null);
    setBusy(false);
    setEncoding(false);
    setProgress(0);
    setError("");
    setStatus("");
    setStart(0);
    setEnd(0);
    setPlayhead(0);
    setZoom(1);
    setViewStart(0);
    setFadeIn(0);
    setFadeOut(0);
    setGainDb(0);
    setNormalize(false);
    setMono(false);
    setFormat("mp3");
    setBitrate(192);
    setOutputName("cut-audio");
    setResult(null);
  }

  async function loadFile(selected: File | null | undefined) {
    if (!selected) return;
    reset();

    const looksLikeMp3 =
      selected.type.includes("mpeg") || /\.mp3$/i.test(selected.name);
    if (!looksLikeMp3) {
      setError("Choose an MP3 file.");
      return;
    }
    if (selected.size > MAX_BYTES) {
      setError(`Choose an MP3 smaller than ${Math.round(MAX_BYTES / 1024 / 1024)} MB.`);
      return;
    }

    setFile(selected);
    const loadId = loadIdRef.current + 1;
    loadIdRef.current = loadId;
    setBusy(true);
    setStatus("Decoding audio locally…");

    try {
      const AudioContextConstructor =
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextConstructor) throw new Error("Web Audio is not available in this browser.");

      const context = new AudioContextConstructor();
      contextRef.current = context;

      const arrayBuffer = await selected.arrayBuffer();
      if (loadIdRef.current !== loadId) return;

      const decoded = await context.decodeAudioData(arrayBuffer);
      if (loadIdRef.current !== loadId) return;
      if (decoded.duration > MAX_SECONDS) {
        throw new Error(`This cutter supports clips up to ${Math.round(MAX_SECONDS / 60)} minutes.`);
      }

      bufferRef.current = decoded;
      peaksRef.current = computePeaks(decoded);
      playheadRef.current = 0;

      setBuffer(decoded);
      setStart(0);
      setEnd(decoded.duration);
      setPlayhead(0);
      setZoom(1);
      setViewStart(0);
      setOutputName(selected.name.replace(/\.mp3$/i, "") || "cut-audio");
      setStatus(
        `Ready · ${formatTime(decoded.duration)} · ${decoded.sampleRate.toLocaleString()} Hz · ${
          decoded.numberOfChannels === 1 ? "Mono" : "Stereo"
        }`,
      );
    } catch (caught) {
      if (loadIdRef.current !== loadId) return;
      setFile(null);
      bufferRef.current = null;
      peaksRef.current = null;
      setBuffer(null);
      setError(caught instanceof Error ? caught.message : "The browser could not decode this MP3.");
      if (contextRef.current && contextRef.current.state !== "closed") {
        void contextRef.current.close();
      }
      contextRef.current = null;
    } finally {
      if (loadIdRef.current === loadId) setBusy(false);
    }
  }

  /* ------------------------------------------------------------------ */
  /* Waveform interaction                                                */
  /* ------------------------------------------------------------------ */

  function timeAtClientX(clientX: number) {
    const canvas = canvasRef.current;
    const buf = bufferRef.current;
    if (!canvas || !buf) return 0;
    const rect = canvas.getBoundingClientRect();
    const x = clamp(clientX - rect.left, 0, rect.width);
    const st = stateRef.current;
    const span = st.duration / st.zoom;
    return clamp(st.viewStart + (x / rect.width) * span, 0, st.duration);
  }

  function handlePointerDown(event: React.PointerEvent<HTMLCanvasElement>) {
    const buf = bufferRef.current;
    const canvas = canvasRef.current;
    if (!buf || !canvas || locked) return;

    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const st = stateRef.current;
    const span = st.duration / st.zoom;
    const xStart = ((st.start - st.viewStart) / span) * rect.width;
    const xEnd = ((st.end - st.viewStart) / span) * rect.width;
    const tolerance = 9;

    let mode: "start" | "end" | "new" = "new";
    if (Math.abs(x - xStart) <= tolerance) mode = "start";
    else if (Math.abs(x - xEnd) <= tolerance) mode = "end";

    const time = timeAtClientX(event.clientX);
    dragRef.current = {
      mode,
      anchor: time,
      startX: event.clientX,
      moved: false,
      origStart: start,
      origEnd: end,
    };

    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      /* noop */
    }

    if (mode === "new") {
      setStart(time);
      setEnd(time);
    }
  }

  function handlePointerMove(event: React.PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    if (Math.abs(event.clientX - drag.startX) > 3) drag.moved = true;

    const time = timeAtClientX(event.clientX);
    const total = bufferRef.current?.duration ?? 0;

    if (drag.mode === "start") {
      setStart(clamp(time, 0, Math.max(0, end - MIN_SELECTION)));
    } else if (drag.mode === "end") {
      setEnd(clamp(time, Math.min(total, start + MIN_SELECTION), total));
    } else {
      const lo = clamp(Math.min(drag.anchor, time), 0, total);
      const hi = clamp(Math.max(drag.anchor, time), 0, total);
      setStart(lo);
      setEnd(Math.min(total, Math.max(hi, lo + MIN_SELECTION)));
    }
  }

  function handlePointerUp(event: React.PointerEvent<HTMLCanvasElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;

    try {
      canvasRef.current?.releasePointerCapture(event.pointerId);
    } catch {
      /* noop */
    }

    if (drag.mode === "new" && !drag.moved) {
      setStart(drag.origStart);
      setEnd(drag.origEnd);
      const time = clamp(drag.anchor, 0, bufferRef.current?.duration ?? 0);
      playheadRef.current = time;
      setPlayhead(time);
      drawWaveform();
    }
  }

  /* ------------------------------------------------------------------ */
  /* Selection helpers                                                   */
  /* ------------------------------------------------------------------ */

  function commitStart(value: string) {
    const parsed = parseTime(value);
    if (parsed === null || duration <= 0) {
      setStartText(start.toFixed(2));
      return;
    }
    const next = clamp(parsed, 0, Math.max(0, end - MIN_SELECTION));
    setStart(next);
    setStartText(next.toFixed(2));
  }

  function commitEnd(value: string) {
    const parsed = parseTime(value);
    if (parsed === null || duration <= 0) {
      setEndText(end.toFixed(2));
      return;
    }
    const next = clamp(parsed, Math.min(duration, start + MIN_SELECTION), duration);
    setEnd(next);
    setEndText(next.toFixed(2));
  }

  function nudgeStart(delta: number) {
    setStart(clamp(start + delta, 0, Math.max(0, end - MIN_SELECTION)));
  }

  function nudgeEnd(delta: number) {
    setEnd(clamp(end + delta, Math.min(duration, start + MIN_SELECTION), duration));
  }

  function zoomBy(factor: number) {
    const total = bufferRef.current?.duration ?? 0;
    if (total <= 0) return;
    const st = stateRef.current;
    const nextZoom = clamp(st.zoom * factor, 1, MAX_ZOOM);
    const oldSpan = total / st.zoom;
    const newSpan = total / nextZoom;
    const center = st.viewStart + oldSpan / 2;
    setZoom(nextZoom);
    setViewStart(clamp(center - newSpan / 2, 0, Math.max(0, total - newSpan)));
  }

  function zoomToSelection() {
    const total = bufferRef.current?.duration ?? 0;
    if (total <= 0 || end - start <= MIN_SELECTION) return;
    const span = Math.max(end - start, 0.1);
    const nextZoom = clamp(total / (span * 1.25), 1, MAX_ZOOM);
    const newSpan = total / nextZoom;
    const center = (start + end) / 2;
    setZoom(nextZoom);
    setViewStart(clamp(center - newSpan / 2, 0, Math.max(0, total - newSpan)));
  }

  /* ------------------------------------------------------------------ */
  /* Export                                                              */
  /* ------------------------------------------------------------------ */

  async function renderSegment(source: AudioBuffer, from: number, to: number) {
    const sampleRate = source.sampleRate;
    const startSample = Math.max(0, Math.floor(from * sampleRate));
    const endSample = Math.min(source.length, Math.max(startSample + 1, Math.ceil(to * sampleRate)));
    const length = Math.max(1, endSample - startSample);
    const renderDuration = length / sampleRate;
    const channels = mono ? 1 : source.numberOfChannels;

    const OfflineConstructor = (window.OfflineAudioContext ??
      (window as Window & { webkitOfflineAudioContext?: typeof OfflineAudioContext })
        .webkitOfflineAudioContext) as typeof OfflineAudioContext | undefined;
    if (!OfflineConstructor) throw new Error("Offline audio rendering is not available in this browser.");

    const offline = new OfflineConstructor(channels, length, sampleRate);
    const bufferSource = offline.createBufferSource();
    bufferSource.buffer = source;
    const gainNode = offline.createGain();
    bufferSource.connect(gainNode);
    gainNode.connect(offline.destination);

    const linear = Math.pow(10, gainDb / 20);
    const fadeInTime = clamp(fadeIn, 0, renderDuration / 2);
    const fadeOutTime = clamp(fadeOut, 0, renderDuration / 2);

    if (fadeInTime > 0.001) {
      gainNode.gain.setValueAtTime(0, 0);
      gainNode.gain.linearRampToValueAtTime(linear, fadeInTime);
    } else {
      gainNode.gain.setValueAtTime(linear, 0);
    }
    if (fadeOutTime > 0.001) {
      gainNode.gain.setValueAtTime(linear, Math.max(fadeInTime, renderDuration - fadeOutTime));
      gainNode.gain.linearRampToValueAtTime(0.0001, renderDuration);
    }

    bufferSource.start(0, startSample / sampleRate, renderDuration);
    const rendered = await offline.startRendering();

    if (normalize) {
      let peak = 0;
      for (let c = 0; c < rendered.numberOfChannels; c += 1) {
        const data = rendered.getChannelData(c);
        for (let i = 0; i < data.length; i += 1) {
          const magnitude = Math.abs(data[i]);
          if (magnitude > peak) peak = magnitude;
        }
      }
      if (peak > 0.0001) {
        const scale = 0.99 / peak;
        for (let c = 0; c < rendered.numberOfChannels; c += 1) {
          const data = rendered.getChannelData(c);
          for (let i = 0; i < data.length; i += 1) {
            data[i] = clamp(data[i] * scale, -1, 1);
          }
        }
      }
    }

    return rendered;
  }

  async function exportClip() {
    const source = bufferRef.current;
    if (!source) return;

    const from = clamp(start, 0, source.duration);
    const to = clamp(end, 0, source.duration);
    if (to - from < MIN_SELECTION) {
      setError("Select at least 0.02 seconds to export.");
      return;
    }

    const exportId = exportIdRef.current + 1;
    exportIdRef.current = exportId;
    setEncoding(true);
    setError("");
    setProgress(0);
    setStatus("Preparing audio…");

    try {
      const rendered = await renderSegment(source, from, to);
      if (exportIdRef.current !== exportId) return;

      let blob: Blob;
      if (format === "wav") {
        setStatus("Writing WAV file…");
        blob = encodeWav(rendered);
      } else {
        setStatus("Encoding MP3 · 0%");
        const encoded = await encodeMp3(
          rendered,
          0,
          rendered.duration,
          bitrate,
          (value: number) => {
            if (exportIdRef.current !== exportId) return;
            setProgress(value);
            setStatus(`Encoding MP3 · ${value}%`);
          },
          () => exportIdRef.current !== exportId,
        );
        if (exportIdRef.current !== exportId) return;
        blob =
          encoded instanceof Blob
            ? encoded
            : new Blob([encoded as BlobPart], { type: "audio/mpeg" });
      }

      if (exportIdRef.current !== exportId) return;

      const safeName = (outputName.trim() || "cut-audio").replace(/[\\/:*?"<>|]+/g, "-");
      const name = `${safeName}.${format}`;
      setResult({ url: URL.createObjectURL(blob), size: blob.size, name });
      setProgress(100);
      setStatus(
        `${format.toUpperCase()} ready · ${formatTime(to - from)} · ${formatBytes(blob.size)}`,
      );
    } catch (caught) {
      if (exportIdRef.current !== exportId) return;
      setError(
        caught instanceof Error ? caught.message : "The selection could not be exported.",
      );
    } finally {
      if (exportIdRef.current === exportId) setEncoding(false);
    }
  }

  function cancelExport() {
    exportIdRef.current += 1;
    setEncoding(false);
    setProgress(0);
    setStatus("Export canceled.");
  }

  /* ------------------------------------------------------------------ */
  /* Keyboard shortcuts                                                  */
  /* ------------------------------------------------------------------ */

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
          return;
        }
      }
      const buf = bufferRef.current;
      if (!buf) return;
      const total = buf.duration;

      if (event.code === "Space") {
        event.preventDefault();
        void togglePlay();
        return;
      }
      if (event.key === "Escape") {
        stopPlayback();
        return;
      }
      if (event.key === "[") {
        event.preventDefault();
        setStart(clamp(playheadRef.current, 0, Math.max(0, end - MIN_SELECTION)));
        return;
      }
      if (event.key === "]") {
        event.preventDefault();
        setEnd(clamp(playheadRef.current, Math.min(total, start + MIN_SELECTION), total));
        return;
      }
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        const delta = (event.shiftKey ? 1 : 0.1) * (event.key === "ArrowLeft" ? -1 : 1);
        const next = clamp(playheadRef.current + delta, 0, total);
        playheadRef.current = next;
        setPlayhead(next);
        drawWaveform();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawWaveform, end, start, stopPlayback, togglePlay]);

  /* ------------------------------------------------------------------ */
  /* Render                                                              */
  /* ------------------------------------------------------------------ */

  return (
    <ToolShell title="MP3 Cutter" wide onReset={reset}>
      <div className="m3">
        <style jsx>{`
          .m3 {
            --m3-ink: #0f172a;
            --m3-muted: #64748b;
            --m3-line: #e2e8f0;
            --m3-card: #ffffff;
            --m3-card2: #f1f5f9;
            --m3-accent: #2563eb;
            --m3-accent-soft: rgba(37, 99, 235, 0.1);
            --m3-danger: #b91c1c;
            display: grid;
            gap: 16px;
            color: var(--m3-ink);
            font-variant-numeric: tabular-nums;
          }
          @media (prefers-color-scheme: dark) {
            .m3 {
              --m3-ink: #e6edf7;
              --m3-muted: #93a4bd;
              --m3-line: #1e2b40;
              --m3-card: #0f172a;
              --m3-card2: #131f34;
              --m3-accent: #60a5fa;
              --m3-accent-soft: rgba(96, 165, 250, 0.14);
              --m3-danger: #f87171;
            }
          }
          .m3-hidden { display: none; }

          .m3-head { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-start; justify-content: space-between; }
          .m3-eyebrow { font-size: 11px; font-weight: 700; letter-spacing: 0.14em; color: var(--m3-accent); }
          .m3-sub { margin: 6px 0 0; font-size: 14px; line-height: 1.5; color: var(--m3-muted); max-width: 64ch; }
          .m3-badges { display: flex; gap: 8px; flex-wrap: wrap; }
          .m3-badge { font-size: 11px; font-weight: 600; padding: 5px 10px; border-radius: 999px; background: var(--m3-accent-soft); color: var(--m3-accent); }

          .m3-drop {
            display: grid; place-items: center; gap: 6px; padding: 60px 24px;
            border: 2px dashed var(--m3-line); border-radius: 18px;
            background: var(--m3-card2); cursor: pointer; text-align: center;
            transition: border-color 0.15s ease, background 0.15s ease;
          }
          .m3-drop:hover, .m3-drop:focus-visible, .m3-drop.is-over {
            border-color: var(--m3-accent); background: var(--m3-accent-soft); outline: none;
          }
          .m3-drop-icon {
            width: 52px; height: 52px; display: grid; place-items: center; border-radius: 16px;
            background: var(--m3-accent-soft); color: var(--m3-accent); font-size: 24px;
          }
          .m3-drop-title { margin: 8px 0 0; font-weight: 700; font-size: 15px; }
          .m3-drop-sub { margin: 0; font-size: 13px; color: var(--m3-muted); }

          .m3-filebar {
            display: flex; flex-wrap: wrap; gap: 12px; align-items: center; justify-content: space-between;
            padding: 12px 14px; border: 1px solid var(--m3-line); border-radius: 14px;
            background: var(--m3-card); box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
          }
          .m3-filebar-main { display: flex; gap: 12px; align-items: center; min-width: 0; }
          .m3-filebar-icon {
            width: 38px; height: 38px; display: grid; place-items: center; flex: 0 0 auto;
            border-radius: 11px; background: var(--m3-accent-soft); color: var(--m3-accent); font-size: 17px;
          }
          .m3-filebar-name { margin: 0; font-weight: 650; font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 42ch; }
          .m3-filebar-meta { margin: 2px 0 0; font-size: 12px; color: var(--m3-muted); }
          .m3-filebar-actions { display: flex; gap: 8px; }

          .m3-panel {
            display: grid; gap: 12px; padding: 16px; border-radius: 16px;
            border: 1px solid var(--m3-line); background: var(--m3-card);
            box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
          }
          .m3-h3 { margin: 0; font-size: 13px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--m3-muted); }

          .m3-transport { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
          .m3-spacer { flex: 1 1 auto; }
          .m3-timecode { display: flex; align-items: baseline; gap: 6px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 15px; font-weight: 650; }
          .m3-timecode small { font-size: 11px; font-weight: 500; color: var(--m3-muted); }

          .m3-canvas-wrap { position: relative; border-radius: 14px; overflow: hidden; border: 1px solid #16233a; }
          .m3-canvas { display: block; width: 100%; height: 170px; touch-action: none; cursor: crosshair; }

          .m3-hint { margin: 0; font-size: 11.5px; line-height: 1.6; color: var(--m3-muted); }
          .m3-hint kbd {
            font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
            font-size: 10.5px; padding: 1px 5px; border-radius: 5px;
            border: 1px solid var(--m3-line); background: var(--m3-card2);
          }

          .m3-cols { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(255px, 1fr)); }

          .m3-field { display: grid; gap: 6px; font-size: 12.5px; font-weight: 600; color: var(--m3-muted); }
          .m3-field b { color: var(--m3-ink); font-weight: 700; }
          .m3-field input[type="text"], .m3-field select, .m3-name-row input {
            width: 100%; padding: 9px 11px; border-radius: 10px; font-size: 13.5px;
            font-family: inherit; font-weight: 600; color: var(--m3-ink);
            border: 1px solid var(--m3-line); background: var(--m3-card2); outline: none;
          }
          .m3-field input[type="text"]:focus, .m3-field select:focus, .m3-name-row input:focus {
            border-color: var(--m3-accent); box-shadow: 0 0 0 3px var(--m3-accent-soft);
          }
          .m3-field input[type="range"] { width: 100%; accent-color: var(--m3-accent); margin: 0; }

          .m3-name-row { display: flex; align-items: center; gap: 8px; }
          .m3-ext { font-size: 12.5px; font-weight: 700; color: var(--m3-muted); }

          .m3-time-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
          .m3-time-input { display: grid; gap: 3px; }
          .m3-time-input small { font-size: 11px; font-weight: 600; color: var(--m3-muted); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }

          .m3-nudge { display: grid; grid-template-columns: repeat(4, 1fr) auto; gap: 6px; align-items: center; }
          .m3-nudge span { font-size: 11px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--m3-muted); text-align: center; }
          .m3-nudge button {
            padding: 6px 4px; font-size: 11.5px; font-weight: 700; border-radius: 8px; cursor: pointer;
            border: 1px solid var(--m3-line); background: var(--m3-card2); color: var(--m3-ink);
            transition: background 0.12s ease, border-color 0.12s ease;
          }
          .m3-nudge button:hover:not(:disabled) { border-color: var(--m3-accent); color: var(--m3-accent); }
          .m3-nudge button:disabled { opacity: 0.45; cursor: not-allowed; }

          .m3-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }

          .m3-btn {
            display: inline-flex; align-items: center; justify-content: center; gap: 6px;
            padding: 9px 14px; font-size: 13px; font-weight: 650; font-family: inherit;
            border-radius: 10px; cursor: pointer; white-space: nowrap;
            border: 1px solid var(--m3-line); background: var(--m3-card2); color: var(--m3-ink);
            transition: transform 0.12s ease, background 0.12s ease, border-color 0.12s ease;
          }
          .m3-btn:hover:not(:disabled) { border-color: var(--m3-accent); color: var(--m3-accent); }
          .m3-btn:active:not(:disabled) { transform: translateY(1px); }
          .m3-btn:disabled { opacity: 0.45; cursor: not-allowed; }
          .m3-btn-primary {
            background: linear-gradient(135deg, var(--m3-accent), #7c3aed);
            border-color: transparent; color: #ffffff;
          }
          .m3-btn-primary:hover:not(:disabled) { color: #ffffff; filter: brightness(1.07); }
          .m3-btn-ghost { background: transparent; }
          .m3-btn-block { width: 100%; }

          .m3-seg { display: inline-flex; padding: 3px; gap: 3px; border-radius: 10px; background: var(--m3-card2); border: 1px solid var(--m3-line); }
          .m3-seg button {
            padding: 6px 12px; font-size: 12px; font-weight: 650; font-family: inherit;
            border: none; border-radius: 8px; background: transparent; color: var(--m3-muted); cursor: pointer;
          }
          .m3-seg button.is-on { background: var(--m3-card); color: var(--m3-accent); box-shadow: 0 1px 3px rgba(15, 23, 42, 0.14); }
          .m3-seg-block { display: flex; width: 100%; }
          .m3-seg-block button { flex: 1; }

          .m3-check { display: inline-flex; align-items: center; gap: 8px; font-size: 12.5px; font-weight: 600; color: var(--m3-muted); cursor: pointer; }
          .m3-check input { width: 15px; height: 15px; accent-color: var(--m3-accent); cursor: pointer; }

          .m3-zoom { display: inline-flex; align-items: center; gap: 4px; border-radius: 10px; border: 1px solid var(--m3-line); background: var(--m3-card2); padding: 3px; }
          .m3-zoom button {
            min-width: 28px; padding: 5px 7px; font-size: 12px; font-weight: 700; font-family: inherit;
            border: none; border-radius: 7px; background: transparent; color: var(--m3-ink); cursor: pointer;
          }
          .m3-zoom button:hover:not(:disabled) { background: var(--m3-accent-soft); color: var(--m3-accent); }
          .m3-zoom button:disabled { opacity: 0.4; cursor: not-allowed; }
          .m3-zoom span { min-width: 42px; text-align: center; font-size: 11.5px; font-weight: 700; color: var(--m3-muted); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
          .m3-zoom-wide { min-width: auto !important; padding: 5px 9px !important; font-size: 11px !important; }

          .m3-readout { margin: 0; font-size: 12.5px; color: var(--m3-muted); }
          .m3-readout strong { color: var(--m3-ink); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }

          .m3-progress { position: relative; height: 7px; border-radius: 999px; overflow: hidden; background: var(--m3-card2); border: 1px solid var(--m3-line); }
          .m3-progress span { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--m3-accent), #7c3aed); transition: width 0.18s ease; }

          .m3-audio { display: block; width: 100%; }
          .m3-result-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; justify-content: space-between; font-size: 12.5px; color: var(--m3-muted); }

          .m3-msg { margin: 0; padding: 10px 12px; border-radius: 10px; font-size: 12.5px; line-height: 1.5; background: var(--m3-accent-soft); color: var(--m3-accent); }
          .m3-msg.is-error { background: rgba(185, 28, 28, 0.1); color: var(--m3-danger); }

          @media (max-width: 640px) {
            .m3-canvas { height: 128px; }
            .m3-time-grid { grid-template-columns: 1fr; }
            .m3-filebar-name { max-width: 26ch; }
          }
        `}</style>

        <input
          ref={fileInput}
          className="m3-hidden"
          type="file"
          accept="audio/mpeg,.mp3"
          onChange={(event) => {
            void loadFile(event.currentTarget.files?.[0]);
          }}
        />

        <header className="m3-head">
          <div>
            <span className="m3-eyebrow">LOCAL AUDIO EDITOR</span>
            <p className="m3-sub">
              Waveform trimming with precise selection, fades, gain, normalization and mono downmix.
              Export a compressed MP3 or a lossless WAV — everything happens in your browser.
            </p>
          </div>
          <div className="m3-badges">
            <span className="m3-badge">100% on-device</span>
            <span className="m3-badge">No upload</span>
          </div>
        </header>

        {!file ? (
          <div
            className={`m3-drop${dragOver ? " is-over" : ""}`}
            role="button"
            tabIndex={0}
            onClick={() => fileInput.current?.click()}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                fileInput.current?.click();
              }
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragOver(false);
              void loadFile(event.dataTransfer.files?.[0]);
            }}
          >
            <div className="m3-drop-icon">♪</div>
            <p className="m3-drop-title">Drop an MP3 here</p>
            <p className="m3-drop-sub">
              or click to browse · MP3 up to {Math.round(MAX_BYTES / 1024 / 1024)} MB /{" "}
              {Math.round(MAX_SECONDS / 60)} minutes
            </p>
          </div>
        ) : (
          <>
            <div className="m3-filebar">
              <div className="m3-filebar-main">
                <span className="m3-filebar-icon">♪</span>
                <div>
                  <p className="m3-filebar-name">{file.name}</p>
                  <p className="m3-filebar-meta">
                    {formatBytes(file.size)} · {formatTime(duration)} ·{" "}
                    {buffer
                      ? `${buffer.sampleRate.toLocaleString()} Hz · ${
                          buffer.numberOfChannels === 1 ? "Mono" : "Stereo"
                        }`
                      : "—"}
                  </p>
                </div>
              </div>
              <div className="m3-filebar-actions">
                <button
                  type="button"
                  className="m3-btn"
                  disabled={locked}
                  onClick={() => fileInput.current?.click()}
                >
                  Replace
                </button>
                <button
                  type="button"
                  className="m3-btn m3-btn-ghost"
                  disabled={locked}
                  onClick={reset}
                >
                  Remove
                </button>
              </div>
            </div>

            <section className="m3-panel">
              <div className="m3-transport">
                <button
                  type="button"
                  className="m3-btn m3-btn-primary"
                  disabled={!buffer || locked}
                  onClick={() => void togglePlay()}
                >
                  {playing ? "❚❚ Pause" : "▶ Play"}
                </button>
                <button
                  type="button"
                  className="m3-btn"
                  disabled={!buffer || locked}
                  onClick={stopPlayback}
                >
                  ■ Stop
                </button>
                <div className="m3-timecode">
                  <span>{formatTime(playhead)}</span>
                  <small>/ {formatTime(duration)}</small>
                </div>
                <div className="m3-spacer" />
                <div className="m3-seg">
                  <button
                    type="button"
                    className={scope === "selection" ? "is-on" : ""}
                    onClick={() => setScope("selection")}
                  >
                    Selection
                  </button>
                  <button
                    type="button"
                    className={scope === "all" ? "is-on" : ""}
                    onClick={() => setScope("all")}
                  >
                    Full track
                  </button>
                </div>
                <label className="m3-check">
                  <input
                    type="checkbox"
                    checked={loop}
                    onChange={(event) => setLoop(event.currentTarget.checked)}
                  />
                  <span>Loop</span>
                </label>
                <div className="m3-zoom">
                  <button type="button" onClick={() => zoomBy(1 / 1.7)} disabled={zoom <= 1}>
                    −
                  </button>
                  <span>{zoom < 10 ? zoom.toFixed(1) : Math.round(zoom)}×</span>
                  <button
                    type="button"
                    onClick={() => zoomBy(1.7)}
                    disabled={zoom >= MAX_ZOOM}
                  >
                    +
                  </button>
                  <button
                    type="button"
                    className="m3-zoom-wide"
                    onClick={() => {
                      setZoom(1);
                      setViewStart(0);
                    }}
                  >
                    Fit
                  </button>
                  <button type="button" className="m3-zoom-wide" onClick={zoomToSelection}>
                    Sel
                  </button>
                </div>
              </div>

              <div className="m3-canvas-wrap">
                <canvas
                  ref={canvasRef}
                  className="m3-canvas"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                />
              </div>

              <p className="m3-hint">
                Drag on the waveform to select · drag the blue edges to fine-tune · click to place
                the playhead · <kbd>Space</kbd> play/pause · <kbd>[</kbd> start here ·{" "}
                <kbd>]</kbd> end here · <kbd>←</kbd>/<kbd>→</kbd> nudge
              </p>
            </section>

            <div className="m3-cols">
              <section className="m3-panel">
                <h3 className="m3-h3">Selection</h3>

                <div className="m3-time-grid">
                  <label className="m3-field">
                    <span>Start (sec or m:ss)</span>
                    <div className="m3-time-input">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={startText}
                        disabled={locked}
                        onFocus={() => {
                          startFocused.current = true;
                        }}
                        onBlur={(event) => {
                          startFocused.current = false;
                          commitStart(event.currentTarget.value);
                        }}
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          setStartText(value);
                          const parsed = parseTime(value);
                          if (parsed !== null) {
                            setStart(clamp(parsed, 0, Math.max(0, end - MIN_SELECTION)));
                          }
                        }}
                      />
                      <small>{formatTime(start)}</small>
                    </div>
                  </label>

                  <label className="m3-field">
                    <span>End (sec or m:ss)</span>
                    <div className="m3-time-input">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={endText}
                        disabled={locked}
                        onFocus={() => {
                          endFocused.current = true;
                        }}
                        onBlur={(event) => {
                          endFocused.current = false;
                          commitEnd(event.currentTarget.value);
                        }}
                        onChange={(event) => {
                          const value = event.currentTarget.value;
                          setEndText(value);
                          const parsed = parseTime(value);
                          if (parsed !== null) {
                            setEnd(
                              clamp(parsed, Math.min(duration, start + MIN_SELECTION), duration),
                            );
                          }
                        }}
                      />
                      <small>{formatTime(end)}</small>
                    </div>
                  </label>
                </div>

                <div className="m3-nudge">
                  <button type="button" disabled={locked} onClick={() => nudgeStart(-1)}>
                    −1s
                  </button>
                  <button type="button" disabled={locked} onClick={() => nudgeStart(-0.1)}>
                    −.1
                  </button>
                  <span>Start</span>
                  <button type="button" disabled={locked} onClick={() => nudgeStart(0.1)}>
                    +.1
                  </button>
                  <button type="button" disabled={locked} onClick={() => nudgeStart(1)}>
                    +1s
                  </button>
                </div>

                <div className="m3-nudge">
                  <button type="button" disabled={locked} onClick={() => nudgeEnd(-1)}>
                    −1s
                  </button>
                  <button type="button" disabled={locked} onClick={() => nudgeEnd(-0.1)}>
                    −.1
                  </button>
                  <span>End</span>
                  <button type="button" disabled={locked} onClick={() => nudgeEnd(0.1)}>
                    +.1
                  </button>
                  <button type="button" disabled={locked} onClick={() => nudgeEnd(1)}>
                    +1s
                  </button>
                </div>

                <div className="m3-actions">
                  <button
                    type="button"
                    className="m3-btn"
                    disabled={locked}
                    onClick={() =>
                      setStart(clamp(playheadRef.current, 0, Math.max(0, end - MIN_SELECTION)))
                    }
                  >
                    Start ← playhead
                  </button>
                  <button
                    type="button"
                    className="m3-btn"
                    disabled={locked}
                    onClick={() =>
                      setEnd(
                        clamp(
                          playheadRef.current,
                          Math.min(duration, start + MIN_SELECTION),
                          duration,
                        ),
                      )
                    }
                  >
                    End ← playhead
                  </button>
                  <button
                    type="button"
                    className="m3-btn"
                    disabled={locked}
                    onClick={() => {
                      setStart(0);
                      setEnd(duration);
                    }}
                  >
                    Select all
                  </button>
                  <button
                    type="button"
                    className="m3-btn"
                    disabled={locked || selectionDuration <= MIN_SELECTION}
                    onClick={zoomToSelection}
                  >
                    Zoom to selection
                  </button>
                </div>

                <p className="m3-readout">
                  Length <strong>{formatTime(selectionDuration)}</strong>
                </p>
              </section>

              <section className="m3-panel">
                <h3 className="m3-h3">Processing</h3>

                <label className="m3-field">
                  <span>
                    Fade in <b>{Math.min(fadeIn, maxFade).toFixed(2)}s</b>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={maxFade}
                    step={0.01}
                    value={Math.min(fadeIn, maxFade)}
                    disabled={locked}
                    onChange={(event) => setFadeIn(Number(event.currentTarget.value))}
                  />
                </label>

                <label className="m3-field">
                  <span>
                    Fade out <b>{Math.min(fadeOut, maxFade).toFixed(2)}s</b>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={maxFade}
                    step={0.01}
                    value={Math.min(fadeOut, maxFade)}
                    disabled={locked}
                    onChange={(event) => setFadeOut(Number(event.currentTarget.value))}
                  />
                </label>

                <label className="m3-field">
                  <span>
                    Gain{" "}
                    <b>
                      {gainDb > 0 ? "+" : ""}
                      {gainDb.toFixed(1)} dB
                    </b>
                  </span>
                  <input
                    type="range"
                    min={-24}
                    max={24}
                    step={0.5}
                    value={gainDb}
                    disabled={locked}
                    onChange={(event) => setGainDb(Number(event.currentTarget.value))}
                  />
                </label>

                <label className="m3-check">
                  <input
                    type="checkbox"
                    checked={normalize}
                    disabled={locked}
                    onChange={(event) => setNormalize(event.currentTarget.checked)}
                  />
                  <span>Normalize peak to −0.1 dBFS</span>
                </label>

                <label className="m3-check">
                  <input
                    type="checkbox"
                    checked={mono}
                    disabled={locked}
                    onChange={(event) => setMono(event.currentTarget.checked)}
                  />
                  <span>Downmix to mono (smaller file)</span>
                </label>

                <button
                  type="button"
                  className="m3-btn m3-btn-ghost"
                  disabled={locked}
                  onClick={() => {
                    setFadeIn(0);
                    setFadeOut(0);
                    setGainDb(0);
                    setNormalize(false);
                    setMono(false);
                  }}
                >
                  Reset processing
                </button>
              </section>

              <section className="m3-panel">
                <h3 className="m3-h3">Export</h3>

                <div className="m3-seg m3-seg-block">
                  <button
                    type="button"
                    className={format === "mp3" ? "is-on" : ""}
                    onClick={() => setFormat("mp3")}
                  >
                    MP3
                  </button>
                  <button
                    type="button"
                    className={format === "wav" ? "is-on" : ""}
                    onClick={() => setFormat("wav")}
                  >
                    WAV
                  </button>
                </div>

                {format === "mp3" ? (
                  <label className="m3-field">
                    <span>Bitrate</span>
                    <select
                      value={bitrate}
                      disabled={locked}
                      onChange={(event) => setBitrate(Number(event.currentTarget.value))}
                    >
                      <option value={96}>96 kbps · voice / smallest</option>
                      <option value={128}>128 kbps · small</option>
                      <option value={192}>192 kbps · balanced</option>
                      <option value={256}>256 kbps · high quality</option>
                      <option value={320}>320 kbps · maximum</option>
                    </select>
                  </label>
                ) : (
                  <p className="m3-readout">
                    Uncompressed 16-bit PCM
                    {buffer ? ` at ${buffer.sampleRate.toLocaleString()} Hz` : ""}.
                  </p>
                )}

                <label className="m3-field">
                  <span>File name</span>
                  <div className="m3-name-row">
                    <input
                      type="text"
                      value={outputName}
                      disabled={locked}
                      onChange={(event) => setOutputName(event.currentTarget.value)}
                    />
                    <span className="m3-ext">.{format}</span>
                  </div>
                </label>

                <p className="m3-readout">
                  Estimated size <strong>{formatBytes(estimatedSize)}</strong>
                </p>

                <button
                  type="button"
                  className="m3-btn m3-btn-primary m3-btn-block"
                  disabled={!buffer || locked || selectionDuration < MIN_SELECTION}
                  onClick={() => void exportClip()}
                >
                  {encoding ? "Working…" : `Export ${format.toUpperCase()}`}
                </button>

                {encoding && (
                  <>
                    <div className="m3-progress">
                      <span style={{ width: `${Math.max(2, progress)}%` }} />
                    </div>
                    <button
                      type="button"
                      className="m3-btn m3-btn-ghost m3-btn-block"
                      onClick={cancelExport}
                    >
                      Cancel export
                    </button>
                  </>
                )}
              </section>
            </div>

            <section className="m3-panel">
              <h3 className="m3-h3">Result</h3>

              {result ? (
                <>
                  <audio className="m3-audio" src={result.url} controls />
                  <div className="m3-result-row">
                    <span>
                      {result.name} · {formatBytes(result.size)}
                    </span>
                    <a className="m3-btn m3-btn-primary" href={result.url} download={result.name}>
                      Download {format.toUpperCase()}
                    </a>
                  </div>
                </>
              ) : (
                <p className="m3-readout">
                  Your exported clip will appear here, ready to preview and download.
                </p>
              )}

              {(error || status) && (
                <p className={`m3-msg${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>
                  {error || status}
                </p>
              )}
            </section>
          </>
        )}
      </div>
    </ToolShell>
  );
}