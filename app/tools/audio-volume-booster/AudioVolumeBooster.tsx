"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const MAX_DURATION = 30 * 60;
const MAX_FILE_MB = 500;
const MAX_GAIN = 30;
const SHAPER_RANGE = 16;
const MIN_SELECTION = 0.1;
const WAVE_HEIGHT = 150;
const WAVE_BUCKETS = 2000;
const MAX_RESULTS = 5;
const STORAGE_KEY = "toolsab-audio-volume-booster-v1";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type GainMode = "manual" | "peak" | "rms";
type Protection = "off" | "soft" | "warm";
type OutFormat = "wav16" | "wav24" | "wav32f";
type TabId = "volume" | "tone" | "fade" | "export";
type DragMode = "start" | "end" | "seek" | null;

interface Settings {
  gainMode: GainMode;
  volumePct: number;
  targetPeakDb: number;
  targetRmsDb: number;
  protection: Protection;
  bassDb: number;
  trebleDb: number;
  balance: number;
  mono: boolean;
  fadeIn: number;
  fadeOut: number;
  format: OutFormat;
  sampleRate: number;
  dither: boolean;
}

interface Stats {
  peak: number;
  rms: number;
  clipped: number;
}

interface ResultItem {
  id: number;
  url: string;
  name: string;
  sizeBytes: number;
  duration: number;
  channels: number;
  sampleRate: number;
  formatLabel: string;
  gain: number;
  before: Stats;
  after: Stats;
}

interface Chain {
  head: AudioNode;
  tail: AudioNode;
  gainNode: GainNode;
  bass: BiquadFilterNode;
  treble: BiquadFilterNode;
  fade: GainNode;
  pan: StereoPannerNode | null;
  nodes: AudioNode[];
}

interface LiveNodes {
  gain: GainNode;
  bass: BiquadFilterNode;
  treble: BiquadFilterNode;
  pan: StereoPannerNode | null;
}

const DEFAULT_SETTINGS: Settings = {
  gainMode: "manual",
  volumePct: 200,
  targetPeakDb: -1,
  targetRmsDb: -16,
  protection: "soft",
  bassDb: 0,
  trebleDb: 0,
  balance: 0,
  mono: false,
  fadeIn: 0,
  fadeOut: 0,
  format: "wav16",
  sampleRate: 0,
  dither: true,
};

const PROTECTION_OPTIONS: { id: Protection; label: string; desc: string; knee: number }[] = [
  { id: "off", label: "Off", desc: "Hard clip. Loud peaks may distort.", knee: 1 },
  { id: "soft", label: "Soft clip", desc: "Smoothly rounds peaks. Recommended.", knee: 0.75 },
  { id: "warm", label: "Loud saturate", desc: "Stronger rounding for maximum loudness.", knee: 0.4 },
];

const GAIN_MODES: { id: GainMode; label: string; desc: string }[] = [
  { id: "manual", label: "Manual gain", desc: "Choose the exact volume yourself." },
  { id: "peak", label: "Normalize peak", desc: "Raise to the loudest safe level." },
  { id: "rms", label: "Match loudness", desc: "Auto-level to a target average loudness." },
];

const FORMAT_OPTIONS: { id: OutFormat; label: string; desc: string; bytes: number }[] = [
  { id: "wav16", label: "WAV 16-bit", desc: "Universal. Works everywhere.", bytes: 2 },
  { id: "wav24", label: "WAV 24-bit", desc: "Studio quality, larger file.", bytes: 3 },
  { id: "wav32f", label: "WAV 32-bit float", desc: "Keeps headroom above 0 dB.", bytes: 4 },
];

const SAMPLE_RATES = [
  { value: 0, label: "Original" },
  { value: 22050, label: "22.05 kHz" },
  { value: 44100, label: "44.1 kHz" },
  { value: 48000, label: "48 kHz" },
  { value: 96000, label: "96 kHz" },
];

const PRESETS: { id: string; label: string; desc: string; apply: Partial<Settings> }[] = [
  {
    id: "boost",
    label: "Quick Boost",
    desc: "2x louder with soft clipping",
    apply: { gainMode: "manual", volumePct: 200, protection: "soft", bassDb: 0, trebleDb: 0 },
  },
  {
    id: "voice",
    label: "Podcast Voice",
    desc: "Leveled to -16 dB, clearer highs",
    apply: { gainMode: "rms", targetRmsDb: -16, protection: "soft", bassDb: -2, trebleDb: 2 },
  },
  {
    id: "music",
    label: "Loud Music",
    desc: "Punchy -12 dB loudness",
    apply: { gainMode: "rms", targetRmsDb: -12, protection: "warm", bassDb: 2, trebleDb: 1 },
  },
  {
    id: "quiet",
    label: "Fix Quiet Audio",
    desc: "Auto-gain a weak recording",
    apply: { gainMode: "rms", targetRmsDb: -18, protection: "soft", bassDb: 0, trebleDb: 0 },
  },
  {
    id: "safe",
    label: "Safe Normalize",
    desc: "Peak to -1 dB, no clipping",
    apply: { gainMode: "peak", targetPeakDb: -1, protection: "off", bassDb: 0, trebleDb: 0 },
  },
  {
    id: "lower",
    label: "Lower Volume",
    desc: "Make it 50% quieter",
    apply: { gainMode: "manual", volumePct: 50, protection: "off", bassDb: 0, trebleDb: 0 },
  },
];

const VOLUME_PRESETS = [50, 100, 150, 200, 300, 500, 800, 1000];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

type AudioContextCtor = typeof AudioContext;

function getAudioContextClass(): AudioContextCtor | null {
  if (typeof window === "undefined") return null;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext ||
    null
  );
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const remaining = Math.floor(seconds % 60);
  return `${minutes}:${String(remaining).padStart(2, "0")}`;
}

function formatPrecise(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00.0";
  const minutes = Math.floor(seconds / 60);
  const remaining = seconds - minutes * 60;
  return `${minutes}:${remaining.toFixed(1).padStart(4, "0")}`;
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function toDb(value: number) {
  return value <= 1e-9 ? -Infinity : 20 * Math.log10(value);
}

function dbToGain(db: number) {
  return Math.pow(10, db / 20);
}

function formatDb(db: number, withSign = false) {
  if (!Number.isFinite(db)) return "-∞ dB";
  const text = db.toFixed(1);
  return `${withSign && db > 0 ? "+" : ""}${text} dB`;
}

function sanitizeSettings(input: Partial<Settings>): Settings {
  const d = DEFAULT_SETTINGS;
  const num = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === "number" && Number.isFinite(value) ? clamp(value, min, max) : fallback;
  const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(value as T) ? (value as T) : fallback;

  return {
    gainMode: pick(input.gainMode, ["manual", "peak", "rms"] as const, d.gainMode),
    volumePct: num(input.volumePct, 0, 1000, d.volumePct),
    targetPeakDb: num(input.targetPeakDb, -12, 0, d.targetPeakDb),
    targetRmsDb: num(input.targetRmsDb, -30, -6, d.targetRmsDb),
    protection: pick(input.protection, ["off", "soft", "warm"] as const, d.protection),
    bassDb: num(input.bassDb, -12, 12, d.bassDb),
    trebleDb: num(input.trebleDb, -12, 12, d.trebleDb),
    balance: num(input.balance, -100, 100, d.balance),
    mono: typeof input.mono === "boolean" ? input.mono : d.mono,
    fadeIn: num(input.fadeIn, 0, 30, d.fadeIn),
    fadeOut: num(input.fadeOut, 0, 30, d.fadeOut),
    format: pick(input.format, ["wav16", "wav24", "wav32f"] as const, d.format),
    sampleRate: [0, 22050, 44100, 48000, 96000].includes(input.sampleRate as number)
      ? (input.sampleRate as number)
      : d.sampleRate,
    dither: typeof input.dither === "boolean" ? input.dither : d.dither,
  };
}

function analyzeRange(buffer: AudioBuffer, startSec: number, endSec: number): Stats {
  const sampleRate = buffer.sampleRate;
  const from = Math.max(0, Math.floor(startSec * sampleRate));
  const to = Math.min(buffer.length, Math.ceil(endSec * sampleRate));
  let peak = 0;
  let sumSq = 0;
  let clipped = 0;
  let count = 0;

  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = from; i < to; i++) {
      const value = Math.abs(data[i]);
      if (value > peak) peak = value;
      sumSq += value * value;
      if (value >= 0.9999) clipped++;
    }
    count += Math.max(0, to - from);
  }

  return { peak, rms: count > 0 ? Math.sqrt(sumSq / count) : 0, clipped };
}

function computePeaks(buffer: AudioBuffer): Float32Array {
  const peaks = new Float32Array(WAVE_BUCKETS);
  const bucketSize = buffer.length / WAVE_BUCKETS;

  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let b = 0; b < WAVE_BUCKETS; b++) {
      const from = Math.floor(b * bucketSize);
      const to = Math.min(buffer.length, Math.floor((b + 1) * bucketSize));
      let max = peaks[b];
      for (let i = from; i < to; i++) {
        const value = Math.abs(data[i]);
        if (value > max) max = value;
      }
      peaks[b] = max;
    }
  }

  return peaks;
}

function computeGain(settings: Settings, stats: Stats | null) {
  if (settings.gainMode === "manual" || !stats) {
    return { gain: settings.volumePct / 100, capped: false };
  }

  const reference = settings.gainMode === "peak" ? stats.peak : stats.rms;
  const target = dbToGain(settings.gainMode === "peak" ? settings.targetPeakDb : settings.targetRmsDb);

  if (reference <= 1e-6) return { gain: 1, capped: false };

  const wanted = target / reference;
  return { gain: Math.min(wanted, MAX_GAIN), capped: wanted > MAX_GAIN };
}

function getOutChannels(buffer: AudioBuffer, settings: Settings) {
  if (settings.mono) return 1;
  if (buffer.numberOfChannels > 2) return 2;
  if (buffer.numberOfChannels === 1 && settings.balance !== 0) return 2;
  return buffer.numberOfChannels;
}

function getSoftClipCurve(knee: number) {
  const size = 65537;
  const curve = new Float32Array(size);

  for (let i = 0; i < size; i++) {
    const u = (i / (size - 1)) * 2 - 1;
    const amplitude = u * SHAPER_RANGE;
    const abs = Math.abs(amplitude);
    const y = abs <= knee ? abs : knee + (1 - knee) * Math.tanh((abs - knee) / (1 - knee));
    curve[i] = amplitude < 0 ? -y : y;
  }

  return curve;
}

function buildChain(ctx: BaseAudioContext, settings: Settings, gain: number): Chain {
  const nodes: AudioNode[] = [];

  const bass = ctx.createBiquadFilter();
  bass.type = "lowshelf";
  bass.frequency.value = 200;
  bass.gain.value = settings.bassDb;

  const treble = ctx.createBiquadFilter();
  treble.type = "highshelf";
  treble.frequency.value = 4000;
  treble.gain.value = settings.trebleDb;

  const gainNode = ctx.createGain();
  gainNode.gain.value = settings.protection === "off" ? gain : gain / SHAPER_RANGE;

  bass.connect(treble);
  treble.connect(gainNode);
  nodes.push(bass, treble, gainNode);

  let last: AudioNode = gainNode;

  if (settings.protection !== "off") {
    const option = PROTECTION_OPTIONS.find((item) => item.id === settings.protection);
    const shaper = ctx.createWaveShaper();
    shaper.curve = getSoftClipCurve(option ? option.knee : 0.75);
    shaper.oversample = "4x";
    last.connect(shaper);
    last = shaper;
    nodes.push(shaper);
  }

  const fade = ctx.createGain();
  last.connect(fade);
  last = fade;
  nodes.push(fade);

  let pan: StereoPannerNode | null = null;

  if (!settings.mono && settings.balance !== 0) {
    pan = ctx.createStereoPanner();
    pan.pan.value = settings.balance / 100;
    last.connect(pan);
    last = pan;
    nodes.push(pan);
  }

  if (settings.mono) {
    const mono = ctx.createGain();
    mono.channelCount = 1;
    mono.channelCountMode = "explicit";
    mono.channelInterpretation = "speakers";
    last.connect(mono);
    last = mono;
    nodes.push(mono);
  }

  return { head: bass, tail: last, gainNode, bass, treble, fade, pan, nodes };
}

function applyFades(
  param: AudioParam,
  t0: number,
  position: number,
  start: number,
  end: number,
  fadeIn: number,
  fadeOut: number
) {
  const total = Math.max(0, end - start);
  const fi = Math.min(fadeIn, total);
  const fo = Math.min(fadeOut, total);

  const factor = (p: number) => {
    let f = 1;
    if (fi > 0 && p < start + fi) f = Math.min(f, Math.max(0, (p - start) / fi));
    if (fo > 0 && p > end - fo) f = Math.min(f, Math.max(0, (end - p) / fo));
    return f;
  };

  param.cancelScheduledValues(t0);
  param.setValueAtTime(factor(position), t0);

  if (fi > 0 && position < start + fi) {
    param.linearRampToValueAtTime(1, t0 + (start + fi - position));
  }

  if (fo > 0) {
    const foStart = end - fo;

    if (position < foStart) {
      param.setValueAtTime(1, t0 + (foStart - position));
    }

    param.linearRampToValueAtTime(0, t0 + Math.max(0.001, end - position));
  }
}

async function encodeWav(
  buffer: AudioBuffer,
  format: OutFormat,
  dither: boolean,
  onProgress: (progress: number) => void
): Promise<Blob> {
  const channels = buffer.numberOfChannels;
  const frames = buffer.length;
  const sampleRate = buffer.sampleRate;
  const bytesPerSample = format === "wav16" ? 2 : format === "wav24" ? 3 : 4;
  const blockAlign = channels * bytesPerSample;
  const dataSize = frames * blockAlign;

  if (dataSize + 44 > 4294967295) {
    throw new Error("The output is too large for the WAV format. Trim the audio or lower the sample rate.");
  }

  const arrayBuffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) {
      view.setUint8(offset + i, value.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, format === "wav32f" ? 3 : 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bytesPerSample * 8, true);
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  const data = Array.from({ length: channels }, (_, channel) => buffer.getChannelData(channel));
  const CHUNK = 262144;
  let offset = 44;

  for (let start = 0; start < frames; start += CHUNK) {
    const end = Math.min(frames, start + CHUNK);

    for (let i = start; i < end; i++) {
      for (let channel = 0; channel < channels; channel++) {
        const sample = data[channel][i];

        if (format === "wav32f") {
          view.setFloat32(offset, sample, true);
          offset += 4;
        } else if (format === "wav24") {
          const v = clamp(sample, -1, 1);
          const int = Math.round(v < 0 ? v * 0x800000 : v * 0x7fffff);
          view.setUint8(offset, int & 255);
          view.setUint8(offset + 1, (int >> 8) & 255);
          view.setUint8(offset + 2, (int >> 16) & 255);
          offset += 3;
        } else {
          const v = clamp(sample, -1, 1);
          let scaled = v < 0 ? v * 0x8000 : v * 0x7fff;
          if (dither) scaled += Math.random() - Math.random();
          view.setInt16(offset, clamp(Math.round(scaled), -32768, 32767), true);
          offset += 2;
        }
      }
    }

    onProgress(end / frames);
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function AudioVolumeBooster() {
  const [file, setFile] = useState<File | null>(null);
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [peaks, setPeaks] = useState<Float32Array | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [tab, setTab] = useState<TabId>("volume");
  const [selStart, setSelStart] = useState(0);
  const [selEnd, setSelEnd] = useState(0);
  const [playhead, setPlayhead] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loop, setLoop] = useState(false);
  const [previewMode, setPreviewMode] = useState<"processed" | "original">("processed");
  const [isDragging, setIsDragging] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [baseName, setBaseName] = useState("boosted-audio");
  const [results, setResults] = useState<ResultItem[]>([]);
  const [canvasWidth, setCanvasWidth] = useState(640);

  const inputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const waveWrapRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragMode>(null);

  const ctxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const nodesRef = useRef<AudioNode[]>([]);
  const liveRef = useRef<LiveNodes | null>(null);
  const rafRef = useRef(0);
  const playingRef = useRef(false);
  const playheadRef = useRef(0);
  const bufferRef = useRef<AudioBuffer | null>(null);
  const resultsRef = useRef<ResultItem[]>([]);
  const resultCounterRef = useRef(0);
  const resultIdRef = useRef(0);

  /* ------------------------- derived values ------------------------- */

  const duration = audioBuffer ? audioBuffer.duration : 0;
  const selDuration = Math.max(0, selEnd - selStart);
  const gainInfo = useMemo(() => computeGain(settings, stats), [settings, stats]);
  const gain = gainInfo.gain;
  const gainDb = toDb(gain);
  const predictedPeak = stats ? stats.peak * gain : 0;
  const willClip = predictedPeak > 1;

  const outChannels = audioBuffer ? getOutChannels(audioBuffer, settings) : 2;
  const outRate = settings.sampleRate || (audioBuffer ? audioBuffer.sampleRate : 44100);
  const formatInfo = FORMAT_OPTIONS.find((item) => item.id === settings.format) || FORMAT_OPTIONS[0];
  const estimatedBytes = Math.round(selDuration * outRate) * outChannels * formatInfo.bytes + 44;
  const maxSafeGain = stats && stats.peak > 1e-6 ? 1 / stats.peak : null;

  /* ------------------ refs mirrored for audio engine ----------------- */

  const settingsRef = useRef(settings);
  const gainRef = useRef(gain);
  const selRef = useRef({ start: 0, end: 0 });
  const loopRef = useRef(loop);
  const previewRef = useRef(previewMode);

  settingsRef.current = settings;
  gainRef.current = gain;
  selRef.current = { start: selStart, end: selEnd };
  loopRef.current = loop;
  previewRef.current = previewMode;
  resultsRef.current = results;

  /* ------------------------- audio engine --------------------------- */

  const getCtx = useCallback(() => {
    if (!ctxRef.current || ctxRef.current.state === "closed") {
      const Ctor = getAudioContextClass();
      if (!Ctor) throw new Error("Your browser does not support audio processing.");
      ctxRef.current = new Ctor();
    }
    return ctxRef.current;
  }, []);

  const teardown = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;

    const source = sourceRef.current;
    sourceRef.current = null;

    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        /* already stopped */
      }
    }

    nodesRef.current.forEach((node) => {
      try {
        node.disconnect();
      } catch {
        /* already disconnected */
      }
    });
    nodesRef.current = [];
    liveRef.current = null;

    if (source) {
      try {
        source.disconnect();
      } catch {
        /* already disconnected */
      }
    }
  }, []);

  const pausePlayback = useCallback(() => {
    teardown();
    playingRef.current = false;
    setIsPlaying(false);
  }, [teardown]);

  const startPlayback = useCallback(
    (from?: number) => {
      const buffer = bufferRef.current;
      if (!buffer) return;

      teardown();

      let ctx: AudioContext;
      try {
        ctx = getCtx();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Playback is not available.");
        return;
      }

      void ctx.resume();

      const s = settingsRef.current;
      const g = gainRef.current;
      const a = selRef.current.start;
      const b = selRef.current.end;
      const looping = loopRef.current;

      let pos = from ?? playheadRef.current;
      if (pos < a || pos >= b - 0.02) pos = a;

      const source = ctx.createBufferSource();
      source.buffer = buffer;

      const t0 = ctx.currentTime;

      if (previewRef.current === "processed") {
        const chain = buildChain(ctx, s, g);
        source.connect(chain.head);
        chain.tail.connect(ctx.destination);
        if (!looping) applyFades(chain.fade.gain, t0, pos, a, b, s.fadeIn, s.fadeOut);
        nodesRef.current = chain.nodes;
        liveRef.current = {
          gain: chain.gainNode,
          bass: chain.bass,
          treble: chain.treble,
          pan: chain.pan,
        };
      } else {
        source.connect(ctx.destination);
        nodesRef.current = [];
        liveRef.current = null;
      }

      if (looping) {
        source.loop = true;
        source.loopStart = a;
        source.loopEnd = b;
        source.start(t0, pos);
      } else {
        source.start(t0, pos, Math.max(0.01, b - pos));
      }

      source.onended = () => {
        if (sourceRef.current !== source) return;
        teardown();
        playingRef.current = false;
        setIsPlaying(false);
        playheadRef.current = selRef.current.start;
        setPlayhead(selRef.current.start);
      };

      sourceRef.current = source;
      playingRef.current = true;
      setIsPlaying(true);

      const tick = () => {
        if (sourceRef.current !== source) return;
        const elapsed = ctx.currentTime - t0;
        let p: number;

        if (looping) {
          const length = Math.max(0.05, b - a);
          p = a + ((pos - a + elapsed) % length);
        } else {
          p = Math.min(b, pos + elapsed);
        }

        playheadRef.current = p;
        setPlayhead(p);
        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    },
    [getCtx, teardown]
  );

  const togglePlay = useCallback(() => {
    if (!bufferRef.current) return;
    if (playingRef.current) {
      pausePlayback();
    } else {
      startPlayback(playheadRef.current);
    }
  }, [pausePlayback, startPlayback]);

  const stopPlayback = useCallback(() => {
    pausePlayback();
    playheadRef.current = selRef.current.start;
    setPlayhead(selRef.current.start);
  }, [pausePlayback]);

  const seekTo = useCallback(
    (time: number) => {
      const t = clamp(time, selRef.current.start, Math.max(selRef.current.start, selRef.current.end - 0.02));
      playheadRef.current = t;
      setPlayhead(t);
      if (playingRef.current) startPlayback(t);
    },
    [startPlayback]
  );

  const skipBy = useCallback(
    (delta: number) => {
      seekTo(playheadRef.current + delta);
    },
    [seekTo]
  );

  /* --------------------------- effects ------------------------------ */

  // Load saved settings
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<Settings>;
        setSettings(sanitizeSettings({ ...DEFAULT_SETTINGS, ...parsed }));
      }
    } catch {
      /* storage unavailable */
    }
    setSettingsLoaded(true);
  }, []);

  // Save settings
  useEffect(() => {
    if (!settingsLoaded) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* storage unavailable */
    }
  }, [settings, settingsLoaded]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      teardown();
      if (ctxRef.current && ctxRef.current.state !== "closed") {
        void ctxRef.current.close();
      }
      resultsRef.current.forEach((item) => URL.revokeObjectURL(item.url));
    };
  }, [teardown]);

  // Selection stats (debounced)
  useEffect(() => {
    if (!audioBuffer || selEnd <= selStart) return;
    const id = window.setTimeout(() => {
      setStats(analyzeRange(audioBuffer, selStart, selEnd));
    }, 180);
    return () => window.clearTimeout(id);
  }, [audioBuffer, selStart, selEnd]);

  // Keep playhead inside the selection
  useEffect(() => {
    if (playingRef.current) return;
    const p = clamp(playheadRef.current, selStart, Math.max(selStart, selEnd));
    if (p !== playheadRef.current) {
      playheadRef.current = p;
      setPlayhead(p);
    }
  }, [selStart, selEnd]);

  // Restart preview when structure changes
  const structKey = [
    settings.protection,
    settings.mono,
    settings.balance !== 0,
    settings.fadeIn,
    settings.fadeOut,
    loop,
    previewMode,
    selStart.toFixed(2),
    selEnd.toFixed(2),
  ].join("|");

  useEffect(() => {
    if (playingRef.current) startPlayback(playheadRef.current);
  }, [structKey, startPlayback]);

  // Live parameter updates while playing
  useEffect(() => {
    const live = liveRef.current;
    const ctx = ctxRef.current;
    if (!live || !ctx) return;
    const t = ctx.currentTime;
    live.gain.gain.setTargetAtTime(settings.protection === "off" ? gain : gain / SHAPER_RANGE, t, 0.015);
    live.bass.gain.setTargetAtTime(settings.bassDb, t, 0.02);
    live.treble.gain.setTargetAtTime(settings.trebleDb, t, 0.02);
    if (live.pan) live.pan.pan.setTargetAtTime(settings.balance / 100, t, 0.02);
  }, [gain, settings.protection, settings.bassDb, settings.trebleDb, settings.balance]);

  // Waveform width
  useEffect(() => {
    const el = waveWrapRef.current;
    if (!el) return;
    const update = () => setCanvasWidth(Math.max(200, el.clientWidth));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [audioBuffer]);

  // Draw waveform
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !peaks || !audioBuffer) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvasWidth;
    const h = WAVE_HEIGHT;

    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const dur = audioBuffer.duration;
    const mid = h / 2;
    const amp = mid - 10;
    const startX = (selStart / dur) * w;
    const endX = (selEnd / dur) * w;

    ctx.fillStyle = "#fffaf7";
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = "rgba(230,74,20,0.28)";
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, mid - amp);
    ctx.lineTo(w, mid - amp);
    ctx.moveTo(0, mid + amp);
    ctx.lineTo(w, mid + amp);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = "rgba(0,0,0,0.12)";
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(w, mid);
    ctx.stroke();

    for (let x = 0; x < w; x++) {
      const index = Math.min(peaks.length - 1, Math.floor((x / w) * peaks.length));
      const p = peaks[index];
      const inSelection = x >= startX && x <= endX;
      const boosted = p * gain;
      const boostedHeight = Math.min(boosted, 1) * amp;

      ctx.fillStyle = boosted > 1 ? "rgba(217,45,32,0.55)" : "rgba(255,90,31,0.3)";
      ctx.fillRect(x, mid - boostedHeight, 1, boostedHeight * 2);

      const originalHeight = Math.max(1, p * amp);
      ctx.fillStyle = inSelection ? "#e64a14" : "#cbbfb8";
      ctx.fillRect(x, mid - originalHeight, 1, originalHeight * 2);
    }

    ctx.fillStyle = "rgba(255,255,255,0.6)";
    ctx.fillRect(0, 0, startX, h);
    ctx.fillRect(endX, 0, w - endX, h);

    ctx.fillStyle = "#e64a14";
    ctx.fillRect(startX - 1, 0, 2, h);
    ctx.fillRect(endX - 1, 0, 2, h);
    ctx.fillRect(startX - 1, mid - 16, 9, 32);
    ctx.fillRect(endX - 8, mid - 16, 9, 32);

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(startX + 2, mid - 8, 2, 16);
    ctx.fillRect(endX - 4, mid - 8, 2, 16);

    ctx.fillStyle = "#202124";
    ctx.fillRect((playhead / dur) * w - 1, 0, 2, h);
  }, [peaks, audioBuffer, canvasWidth, selStart, selEnd, playhead, gain]);

  // Keyboard shortcut: space toggles preview
  useEffect(() => {
    if (!audioBuffer) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space") return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        const isRange = tag === "INPUT" && (target as HTMLInputElement).type === "range";
        if (tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON" || tag === "A") return;
        if (tag === "INPUT" && !isRange) return;
      }
      event.preventDefault();
      togglePlay();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [audioBuffer, togglePlay]);

  /* --------------------------- actions ------------------------------ */

  function updateSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings((prev) => ({ ...prev, [key]: value }));
    setMessage("");
  }

  function applyPreset(preset: (typeof PRESETS)[number]) {
    setSettings((prev) => sanitizeSettings({ ...prev, ...preset.apply }));
    setMessage(`${preset.label} preset applied.`);
    setError("");
  }

  function clearResults() {
    resultsRef.current.forEach((item) => URL.revokeObjectURL(item.url));
    resultsRef.current = [];
    setResults([]);
  }

  function removeResult(id: number) {
    const item = resultsRef.current.find((entry) => entry.id === id);
    if (item) URL.revokeObjectURL(item.url);
    setResults((prev) => prev.filter((entry) => entry.id !== id));
  }

  async function handleFile(selectedFile?: File) {
    if (!selectedFile) return;

    setError("");
    setMessage("");

    if (selectedFile.size > MAX_FILE_MB * 1024 * 1024) {
      setError(`This file is too large. Choose a file under ${MAX_FILE_MB} MB.`);
      return;
    }

    const Ctor = getAudioContextClass();

    if (!Ctor) {
      setError("Your browser does not support audio processing.");
      return;
    }

    pausePlayback();
    setIsLoading(true);

    let context: AudioContext | null = null;

    try {
      context = new Ctor();
      const arrayBuffer = await selectedFile.arrayBuffer();
      const decoded = await context.decodeAudioData(arrayBuffer);

      if (decoded.length <= 0) {
        throw new Error("The selected file has no audio data.");
      }

      if (decoded.duration > MAX_DURATION) {
        throw new Error("Choose an audio file shorter than 30 minutes.");
      }

      clearResults();
      resultCounterRef.current = 0;

      bufferRef.current = decoded;
      playheadRef.current = 0;

      setFile(selectedFile);
      setAudioBuffer(decoded);
      setPeaks(computePeaks(decoded));
      setStats(analyzeRange(decoded, 0, decoded.duration));
      setSelStart(0);
      setSelEnd(decoded.duration);
      setPlayhead(0);
      setBaseName(`${selectedFile.name.replace(/\.[^/.]+$/, "") || "audio"}-boosted`);
      setMessage("Audio loaded. Pick a preset or adjust the settings below.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to open this file. Try another audio format."
      );
    } finally {
      if (context && context.state !== "closed") {
        await context.close();
      }

      setIsLoading(false);

      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  }

  async function boostAudio() {
    const buffer = bufferRef.current;

    if (!buffer) {
      setError("Upload an audio file first.");
      return;
    }

    if (selEnd - selStart < MIN_SELECTION) {
      setError("The selected range is too short.");
      return;
    }

    pausePlayback();
    setError("");
    setMessage("");
    setIsProcessing(true);
    setProgress(0);
    setStage("Applying volume and effects...");

    try {
      await new Promise((resolve) => setTimeout(resolve, 40));

      const s = settingsRef.current;
      const g = gainRef.current;
      const before = analyzeRange(buffer, selStart, selEnd);
      const rate = s.sampleRate || buffer.sampleRate;
      const dur = selEnd - selStart;
      const length = Math.max(1, Math.round(dur * rate));
      const channels = getOutChannels(buffer, s);

      const offline = new OfflineAudioContext(channels, length, rate);
      const source = offline.createBufferSource();
      source.buffer = buffer;

      const chain = buildChain(offline, s, g);
      source.connect(chain.head);
      chain.tail.connect(offline.destination);
      applyFades(chain.fade.gain, 0, selStart, selStart, selEnd, s.fadeIn, s.fadeOut);

      source.start(0, selStart, dur);

      const rendered = await offline.startRendering();
      const after = analyzeRange(rendered, 0, rendered.duration);

      setStage("Encoding WAV file...");

      const blob = await encodeWav(rendered, s.format, s.dither, setProgress);
      const url = URL.createObjectURL(blob);

      resultCounterRef.current += 1;
      resultIdRef.current += 1;

      const safeBase = (baseName.trim() || "boosted-audio").replace(/[\\/:*?"<>|]+/g, "-");
      const suffix = resultCounterRef.current > 1 ? `-v${resultCounterRef.current}` : "";
      const info = FORMAT_OPTIONS.find((item) => item.id === s.format) || FORMAT_OPTIONS[0];

      const item: ResultItem = {
        id: resultIdRef.current,
        url,
        name: `${safeBase}${suffix}.wav`,
        sizeBytes: blob.size,
        duration: rendered.duration,
        channels,
        sampleRate: rate,
        formatLabel: info.label,
        gain: g,
        before,
        after,
      };

      const next = [item, ...resultsRef.current];
      const dropped = next.slice(MAX_RESULTS);
      dropped.forEach((entry) => URL.revokeObjectURL(entry.url));

      resultsRef.current = next.slice(0, MAX_RESULTS);
      setResults(resultsRef.current);
      setMessage("Your audio is ready to play and download.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while processing the audio. Try a shorter range or a lower sample rate."
      );
    } finally {
      setIsProcessing(false);
      setStage("");
      setProgress(0);
    }
  }

  function resetSettings() {
    setSettings(DEFAULT_SETTINGS);
    setMessage("Settings were reset to defaults.");
  }

  function resetTool() {
    teardown();
    playingRef.current = false;
    setIsPlaying(false);
    clearResults();
    resultCounterRef.current = 0;
    bufferRef.current = null;
    playheadRef.current = 0;

    setFile(null);
    setAudioBuffer(null);
    setPeaks(null);
    setStats(null);
    setSelStart(0);
    setSelEnd(0);
    setPlayhead(0);
    setLoop(false);
    setPreviewMode("processed");
    setSettings(DEFAULT_SETTINGS);
    setError("");
    setMessage("The tool has been reset.");

    if (inputRef.current) {
      inputRef.current.value = "";
    }
  }

  function commitStart(value: number) {
    if (!Number.isFinite(value)) return;
    setSelStart(clamp(value, 0, Math.max(0, selEnd - MIN_SELECTION)));
  }

  function commitEnd(value: number) {
    if (!Number.isFinite(value)) return;
    setSelEnd(clamp(value, selStart + MIN_SELECTION, duration));
  }

  /* ------------------------ waveform pointer ------------------------ */

  function pointerInfo(event: ReactPointerEvent<HTMLCanvasElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = clamp(event.clientX - rect.left, 0, rect.width);
    return { x, width: rect.width, time: (x / rect.width) * duration };
  }

  function onWavePointerDown(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!audioBuffer) return;
    const { x, width, time } = pointerInfo(event);
    const startX = (selStart / duration) * width;
    const endX = (selEnd / duration) * width;
    const ds = Math.abs(x - startX);
    const de = Math.abs(x - endX);

    let mode: DragMode = "seek";
    if (Math.min(ds, de) <= 14) mode = ds <= de ? "start" : "end";

    dragRef.current = mode;
    event.currentTarget.setPointerCapture(event.pointerId);

    if (mode === "seek") seekTo(time);
  }

  function onWavePointerMove(event: ReactPointerEvent<HTMLCanvasElement>) {
    if (!audioBuffer || !dragRef.current) return;
    const { time } = pointerInfo(event);

    if (dragRef.current === "start") {
      setSelStart(clamp(time, 0, Math.max(0, selEnd - MIN_SELECTION)));
    } else if (dragRef.current === "end") {
      setSelEnd(clamp(time, selStart + MIN_SELECTION, duration));
    } else {
      seekTo(time);
    }
  }

  function onWavePointerUp(event: ReactPointerEvent<HTMLCanvasElement>) {
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* not captured */
    }
  }

  /* ----------------------------- render ----------------------------- */

  const headroomPercent = clamp(predictedPeak * 100, 0, 100);
  const headroomClass = predictedPeak > 1 ? "danger" : predictedPeak > 0.89 ? "warn" : "ok";
  const maxFade = Math.max(0, Math.min(30, selDuration));
  const isBusy = isProcessing || isLoading;

  function renderVolumeTab() {
    return (
      <div className="avb-tab-body">
        <div className="avb-segment" role="tablist" aria-label="Volume mode">
          {GAIN_MODES.map((mode) => (
            <button
              key={mode.id}
              type="button"
              className={settings.gainMode === mode.id ? "active" : ""}
              onClick={() => updateSetting("gainMode", mode.id)}
              disabled={isProcessing}
            >
              <strong>{mode.label}</strong>
              <span>{mode.desc}</span>
            </button>
          ))}
        </div>

        {settings.gainMode === "manual" && (
          <div className="avb-block">
            <div className="avb-gain-readout">
              <div>
                <strong>{Math.round(settings.volumePct)}%</strong>
                <span>Volume level</span>
              </div>
              <div className="avb-gain-chip">{formatDb(gainDb, true)}</div>
            </div>

            <input
              className="avb-slider"
              type="range"
              min="0"
              max="1000"
              step="5"
              value={settings.volumePct}
              disabled={isProcessing}
              aria-label="Volume percentage"
              onChange={(event) => updateSetting("volumePct", Number(event.target.value))}
            />

            <div className="avb-range-labels">
              <span>0% Mute</span>
              <span>100% Original</span>
              <span>1000% Max</span>
            </div>

            <div className="avb-stepper">
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => updateSetting("volumePct", clamp(settings.volumePct - 10, 0, 1000))}
              >
                -10%
              </button>
              <label>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  step={5}
                  value={Math.round(settings.volumePct)}
                  disabled={isProcessing}
                  onChange={(event) => {
                    const v = Number(event.target.value);
                    if (Number.isFinite(v)) updateSetting("volumePct", clamp(v, 0, 1000));
                  }}
                />
                <span>%</span>
              </label>
              <button
                type="button"
                disabled={isProcessing}
                onClick={() => updateSetting("volumePct", clamp(settings.volumePct + 10, 0, 1000))}
              >
                +10%
              </button>
            </div>

            <div className="avb-chips">
              {VOLUME_PRESETS.map((value) => (
                <button
                  key={value}
                  type="button"
                  className={Math.round(settings.volumePct) === value ? "active" : ""}
                  disabled={isProcessing}
                  onClick={() => updateSetting("volumePct", value)}
                >
                  {value}%
                </button>
              ))}
            </div>

            {maxSafeGain && (
              <button
                type="button"
                className="avb-link-btn"
                disabled={isProcessing}
                onClick={() => updateSetting("volumePct", clamp(Math.floor(maxSafeGain * 100), 0, 1000))}
              >
                Set max safe gain without clipping ({Math.floor(maxSafeGain * 100)}%)
              </button>
            )}
          </div>
        )}

        {settings.gainMode === "peak" && (
          <div className="avb-block">
            <div className="avb-gain-readout">
              <div>
                <strong>{formatDb(settings.targetPeakDb)}</strong>
                <span>Target peak level</span>
              </div>
              <div className="avb-gain-chip">
                {Math.round(gain * 100)}% ({formatDb(gainDb, true)})
              </div>
            </div>

            <input
              className="avb-slider"
              type="range"
              min="-12"
              max="0"
              step="0.1"
              value={settings.targetPeakDb}
              disabled={isProcessing}
              aria-label="Target peak in decibels"
              onChange={(event) => updateSetting("targetPeakDb", Number(event.target.value))}
            />

            <div className="avb-range-labels">
              <span>-12 dB</span>
              <span>-1 dB (safe)</span>
              <span>0 dB</span>
            </div>

            <p className="avb-hint">
              The loudest moment of your selection is raised to this level, so nothing is cut off.
            </p>
          </div>
        )}

        {settings.gainMode === "rms" && (
          <div className="avb-block">
            <div className="avb-gain-readout">
              <div>
                <strong>{formatDb(settings.targetRmsDb)}</strong>
                <span>Target average loudness</span>
              </div>
              <div className="avb-gain-chip">
                {Math.round(gain * 100)}% ({formatDb(gainDb, true)})
              </div>
            </div>

            <input
              className="avb-slider"
              type="range"
              min="-30"
              max="-6"
              step="0.5"
              value={settings.targetRmsDb}
              disabled={isProcessing}
              aria-label="Target loudness in decibels"
              onChange={(event) => updateSetting("targetRmsDb", Number(event.target.value))}
            />

            <div className="avb-range-labels">
              <span>-30 dB Quiet</span>
              <span>-16 dB Voice</span>
              <span>-6 dB Loud</span>
            </div>

            {gainInfo.capped && (
              <div className="avb-alert avb-warning">
                The gain is limited to {MAX_GAIN}x to avoid amplifying noise. Choose a lower target.
              </div>
            )}

            <p className="avb-hint">
              Raises or lowers the average level to your target. Keep clipping protection on for
              best results.
            </p>
          </div>
        )}

        <div className="avb-block">
          <h4>Clipping protection</h4>
          <div className="avb-options">
            {PROTECTION_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={settings.protection === option.id ? "active" : ""}
                disabled={isProcessing}
                onClick={() => updateSetting("protection", option.id)}
              >
                <strong>{option.label}</strong>
                <span>{option.desc}</span>
              </button>
            ))}
          </div>
        </div>

        {stats && (
          <div className="avb-block">
            <div className="avb-meter-head">
              <h4>Predicted peak level</h4>
              <span className={`avb-meter-value ${headroomClass}`}>{formatDb(toDb(predictedPeak))}</span>
            </div>
            <div className="avb-meter">
              <div className={`avb-meter-fill ${headroomClass}`} style={{ width: `${headroomPercent}%` }} />
            </div>
            <p className={`avb-hint ${willClip ? "avb-hint-danger" : ""}`}>
              {willClip
                ? settings.protection === "off"
                  ? "Peaks will clip and sound distorted. Lower the volume or turn on clipping protection."
                  : "Peaks go past 0 dB and will be softly rounded. Lower the volume for cleaner sound."
                : "Peaks stay within the safe range."}
            </p>
          </div>
        )}
      </div>
    );
  }

  function renderToneTab() {
    return (
      <div className="avb-tab-body">
        <div className="avb-block">
          <div className="avb-section-heading">
            <h4>Bass</h4>
            <span>{formatDb(settings.bassDb, true)}</span>
          </div>
          <input
            className="avb-slider"
            type="range"
            min="-12"
            max="12"
            step="0.5"
            value={settings.bassDb}
            disabled={isProcessing}
            aria-label="Bass in decibels"
            onChange={(event) => updateSetting("bassDb", Number(event.target.value))}
          />
          <div className="avb-range-labels">
            <span>-12 dB</span>
            <span>0</span>
            <span>+12 dB</span>
          </div>
        </div>

        <div className="avb-block">
          <div className="avb-section-heading">
            <h4>Treble</h4>
            <span>{formatDb(settings.trebleDb, true)}</span>
          </div>
          <input
            className="avb-slider"
            type="range"
            min="-12"
            max="12"
            step="0.5"
            value={settings.trebleDb}
            disabled={isProcessing}
            aria-label="Treble in decibels"
            onChange={(event) => updateSetting("trebleDb", Number(event.target.value))}
          />
          <div className="avb-range-labels">
            <span>-12 dB</span>
            <span>0</span>
            <span>+12 dB</span>
          </div>
        </div>

        <div className="avb-block">
          <div className="avb-section-heading">
            <h4>Stereo balance</h4>
            <span>
              {settings.balance === 0
                ? "Center"
                : settings.balance < 0
                ? `${Math.abs(settings.balance)}% Left`
                : `${settings.balance}% Right`}
            </span>
          </div>
          <input
            className="avb-slider"
            type="range"
            min="-100"
            max="100"
            step="1"
            value={settings.balance}
            disabled={isProcessing || settings.mono}
            aria-label="Stereo balance"
            onChange={(event) => updateSetting("balance", Number(event.target.value))}
          />
          <div className="avb-range-labels">
            <span>Left</span>
            <span>Center</span>
            <span>Right</span>
          </div>
        </div>

        <label className="avb-switch">
          <input
            type="checkbox"
            checked={settings.mono}
            disabled={isProcessing}
            onChange={(event) => updateSetting("mono", event.target.checked)}
          />
          <span className="avb-switch-track" />
          <span className="avb-switch-text">
            <strong>Convert to mono</strong>
            <small>Mix all channels into one. Useful for voice recordings and phone speakers.</small>
          </span>
        </label>

        <button
          type="button"
          className="avb-link-btn"
          disabled={isProcessing}
          onClick={() => setSettings((prev) => ({ ...prev, bassDb: 0, trebleDb: 0, balance: 0, mono: false }))}
        >
          Reset tone and stereo settings
        </button>
      </div>
    );
  }

  function renderFadeTab() {
    return (
      <div className="avb-tab-body">
        <div className="avb-block">
          <div className="avb-section-heading">
            <h4>Fade in</h4>
            <span>{settings.fadeIn.toFixed(1)} s</span>
          </div>
          <input
            className="avb-slider"
            type="range"
            min="0"
            max={Math.max(0.1, maxFade)}
            step="0.1"
            value={Math.min(settings.fadeIn, maxFade)}
            disabled={isProcessing}
            aria-label="Fade in seconds"
            onChange={(event) => updateSetting("fadeIn", Number(event.target.value))}
          />
        </div>

        <div className="avb-block">
          <div className="avb-section-heading">
            <h4>Fade out</h4>
            <span>{settings.fadeOut.toFixed(1)} s</span>
          </div>
          <input
            className="avb-slider"
            type="range"
            min="0"
            max={Math.max(0.1, maxFade)}
            step="0.1"
            value={Math.min(settings.fadeOut, maxFade)}
            disabled={isProcessing}
            aria-label="Fade out seconds"
            onChange={(event) => updateSetting("fadeOut", Number(event.target.value))}
          />
        </div>

        <div className="avb-chips">
          {[0, 1, 2, 3, 5].map((value) => (
            <button
              key={value}
              type="button"
              disabled={isProcessing}
              onClick={() => setSettings((prev) => ({ ...prev, fadeIn: value, fadeOut: value }))}
            >
              {value === 0 ? "No fades" : `${value}s in + out`}
            </button>
          ))}
        </div>

        <p className="avb-hint">
          Fades apply to the selected range only. Drag the orange handles on the waveform to trim
          the start and end of your audio.
        </p>
      </div>
    );
  }

  function renderExportTab() {
    return (
      <div className="avb-tab-body">
        <div className="avb-block">
          <h4>Output format</h4>
          <div className="avb-options">
            {FORMAT_OPTIONS.map((option) => (
              <button
                key={option.id}
                type="button"
                className={settings.format === option.id ? "active" : ""}
                disabled={isProcessing}
                onClick={() => updateSetting("format", option.id)}
              >
                <strong>{option.label}</strong>
                <span>{option.desc}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="avb-grid-2">
          <div className="avb-block">
            <label className="avb-label" htmlFor="avb-rate">
              Sample rate
            </label>
            <select
              id="avb-rate"
              className="avb-select"
              value={settings.sampleRate}
              disabled={isProcessing}
              onChange={(event) => updateSetting("sampleRate", Number(event.target.value))}
            >
              {SAMPLE_RATES.map((rate) => (
                <option key={rate.value} value={rate.value}>
                  {rate.value === 0 && audioBuffer
                    ? `Original (${(audioBuffer.sampleRate / 1000).toFixed(1)} kHz)`
                    : rate.label}
                </option>
              ))}
            </select>
          </div>

          <div className="avb-block">
            <label className="avb-label" htmlFor="avb-name">
              Output filename
            </label>
            <div className="avb-name-field">
              <input
                id="avb-name"
                className="avb-text"
                value={baseName}
                disabled={isProcessing}
                onChange={(event) => setBaseName(event.target.value.replace(/\.wav$/i, ""))}
              />
              <span>.wav</span>
            </div>
          </div>
        </div>

        <label className="avb-switch">
          <input
            type="checkbox"
            checked={settings.dither}
            disabled={isProcessing || settings.format !== "wav16"}
            onChange={(event) => updateSetting("dither", event.target.checked)}
          />
          <span className="avb-switch-track" />
          <span className="avb-switch-text">
            <strong>Dither (16-bit only)</strong>
            <small>Adds tiny noise that hides rounding errors on quiet passages.</small>
          </span>
        </label>

        <div className="avb-estimate">
          <span>Estimated file size</span>
          <strong>{formatBytes(estimatedBytes)}</strong>
        </div>
      </div>
    );
  }

  return (
    <div className="avb-tool">
      <div className="avb-header">
        <div className="avb-header-text">
          <h2>Audio Volume Booster</h2>
          <p>
            Boost quiet audio, lower loud audio, normalize loudness, trim, fade and fine-tune
            tone. Everything runs in your browser.
          </p>
        </div>

        <div className="avb-header-actions">
          <span className="avb-badge">100% private</span>
          <button type="button" className="avb-reset" onClick={resetTool} disabled={isBusy}>
            Reset all
          </button>
        </div>
      </div>

      {!file && (
        <div
          className={`avb-upload ${isDragging ? "dragging" : ""}`}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            handleFile(event.dataTransfer.files?.[0]);
          }}
        >
          <div className="avb-upload-icon">♫</div>
          <h3>Upload Your Audio</h3>
          <p>Drag and drop a file here or choose one from your device.</p>
          <span>
            MP3, WAV, OGG, M4A, AAC, FLAC, OPUS, plus audio from MP4 and WebM video. Up to 30
            minutes.
          </span>

          <button
            type="button"
            className="avb-primary"
            onClick={() => inputRef.current?.click()}
            disabled={isBusy}
          >
            {isLoading ? "Loading audio..." : "Choose Audio File"}
          </button>
        </div>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="audio/*,video/mp4,video/webm,.mp3,.wav,.ogg,.m4a,.aac,.flac,.aiff,.opus,.mp4,.webm"
        hidden
        onChange={(event) => handleFile(event.target.files?.[0])}
      />

      {error && (
        <div className="avb-alert avb-error" role="alert">
          {error}
        </div>
      )}
      {message && !error && (
        <div className="avb-alert avb-success" role="status">
          {message}
        </div>
      )}

      {file && audioBuffer && (
        <>
          <section
            className={`avb-file-card ${isDragging ? "dragging" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setIsDragging(false);
              handleFile(event.dataTransfer.files?.[0]);
            }}
          >
            <div className="avb-file-icon">♫</div>

            <div className="avb-file-details">
              <strong>{file.name}</strong>
              <span>
                {formatBytes(file.size)} · {formatTime(audioBuffer.duration)} ·{" "}
                {(audioBuffer.sampleRate / 1000).toFixed(1)} kHz ·{" "}
                {audioBuffer.numberOfChannels === 1
                  ? "Mono"
                  : audioBuffer.numberOfChannels === 2
                  ? "Stereo"
                  : `${audioBuffer.numberOfChannels} channels`}
              </span>
            </div>

            <button
              type="button"
              className="avb-change"
              onClick={() => inputRef.current?.click()}
              disabled={isBusy}
            >
              {isLoading ? "Loading..." : "Change file"}
            </button>
          </section>

          {stats && (
            <div className="avb-stats">
              <div>
                <span>Peak level</span>
                <strong>{formatDb(toDb(stats.peak))}</strong>
              </div>
              <div>
                <span>Average loudness</span>
                <strong>{formatDb(toDb(stats.rms))}</strong>
              </div>
              <div>
                <span>Applied gain</span>
                <strong>
                  {Math.round(gain * 100)}% · {formatDb(gainDb, true)}
                </strong>
              </div>
              <div>
                <span>Clipped samples</span>
                <strong className={stats.clipped > 0 ? "warn-text" : ""}>
                  {stats.clipped.toLocaleString()}
                </strong>
              </div>
            </div>
          )}

          <section className="avb-card">
            <div className="avb-toolbar">
              <div className="avb-transport">
                <button
                  type="button"
                  className="avb-play"
                  onClick={togglePlay}
                  disabled={isProcessing}
                  aria-label={isPlaying ? "Pause preview" : "Play preview"}
                >
                  {isPlaying ? "❚❚ Pause" : "▶ Play"}
                </button>
                <button type="button" onClick={stopPlayback} disabled={isProcessing} aria-label="Stop">
                  ■
                </button>
                <button type="button" onClick={() => skipBy(-5)} disabled={isProcessing} aria-label="Back 5 seconds">
                  -5s
                </button>
                <button type="button" onClick={() => skipBy(5)} disabled={isProcessing} aria-label="Forward 5 seconds">
                  +5s
                </button>
              </div>

              <div className="avb-toolbar-right">
                <div className="avb-ab" role="group" aria-label="Preview source">
                  <button
                    type="button"
                    className={previewMode === "original" ? "active" : ""}
                    onClick={() => setPreviewMode("original")}
                  >
                    Original
                  </button>
                  <button
                    type="button"
                    className={previewMode === "processed" ? "active" : ""}
                    onClick={() => setPreviewMode("processed")}
                  >
                    Boosted
                  </button>
                </div>

                <button
                  type="button"
                  className={`avb-toggle ${loop ? "active" : ""}`}
                  onClick={() => setLoop((value) => !value)}
                  aria-pressed={loop}
                >
                  Loop
                </button>
              </div>
            </div>

            <div className="avb-wave" ref={waveWrapRef}>
              <canvas
                ref={canvasRef}
                className="avb-canvas"
                style={{ height: WAVE_HEIGHT }}
                onPointerDown={onWavePointerDown}
                onPointerMove={onWavePointerMove}
                onPointerUp={onWavePointerUp}
                onPointerCancel={onWavePointerUp}
              />
            </div>

            <div className="avb-wave-legend">
              <span>
                <i className="dot dark" /> Original
              </span>
              <span>
                <i className="dot light" /> Boosted
              </span>
              <span>
                <i className="dot red" /> Clipping
              </span>
              <span className="avb-time">
                {formatPrecise(playhead)} / {formatPrecise(duration)}
              </span>
            </div>

            <div className="avb-trim">
              <label>
                <span>Start (s)</span>
                <input
                  key={`s-${selStart.toFixed(2)}`}
                  type="number"
                  min={0}
                  step={0.1}
                  defaultValue={selStart.toFixed(2)}
                  onBlur={(event) => commitStart(Number(event.target.value))}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") (event.target as HTMLInputElement).blur();
                  }}
                />
              </label>
              <label>
                <span>End (s)</span>
                <input
                  key={`e-${selEnd.toFixed(2)}`}
                  type="number"
                  min={0}
                  step={0.1}
                  defaultValue={selEnd.toFixed(2)}
                  onBlur={(event) => commitEnd(Number(event.target.value))}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") (event.target as HTMLInputElement).blur();
                  }}
                />
              </label>
              <div className="avb-trim-info">
                <span>Selected</span>
                <strong>{formatPrecise(selDuration)}</strong>
              </div>
              <div className="avb-trim-buttons">
                <button type="button" onClick={() => commitStart(playheadRef.current)} disabled={isProcessing}>
                  Start here
                </button>
                <button type="button" onClick={() => commitEnd(playheadRef.current)} disabled={isProcessing}>
                  End here
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelStart(0);
                    setSelEnd(duration);
                  }}
                  disabled={isProcessing}
                >
                  Select all
                </button>
              </div>
            </div>

            <p className="avb-hint">
              Drag the orange handles to trim. Click the waveform to jump. Press Space to play or
              pause. Volume, tone and stereo changes are heard live while playing.
            </p>
          </section>

          <section className="avb-card">
            <div className="avb-section-heading">
              <h3>Quick presets</h3>
              <button type="button" className="avb-link-btn" onClick={resetSettings} disabled={isProcessing}>
                Reset settings
              </button>
            </div>

            <div className="avb-presets">
              {PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  disabled={isProcessing}
                  onClick={() => applyPreset(preset)}
                >
                  <strong>{preset.label}</strong>
                  <span>{preset.desc}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="avb-card">
            <div className="avb-tabs" role="tablist">
              {(
                [
                  ["volume", "Volume"],
                  ["tone", "Tone & Stereo"],
                  ["fade", "Fades"],
                  ["export", "Export"],
                ] as [TabId, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  className={tab === id ? "active" : ""}
                  onClick={() => setTab(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === "volume" && renderVolumeTab()}
            {tab === "tone" && renderToneTab()}
            {tab === "fade" && renderFadeTab()}
            {tab === "export" && renderExportTab()}

            <div className="avb-summary">
              <div>
                <span>Gain</span>
                <strong>
                  {Math.round(gain * 100)}% · {formatDb(gainDb, true)}
                </strong>
              </div>
              <div>
                <span>Range</span>
                <strong>{formatPrecise(selDuration)}</strong>
              </div>
              <div>
                <span>Format</span>
                <strong>{formatInfo.label}</strong>
              </div>
              <div>
                <span>Estimated size</span>
                <strong>{formatBytes(estimatedBytes)}</strong>
              </div>
            </div>

            <button type="button" className="avb-process" onClick={boostAudio} disabled={isBusy}>
              {isProcessing ? stage || "Processing..." : "Apply Volume & Create Audio"}
            </button>

            {isProcessing && (
              <div className="avb-progress" aria-hidden="true">
                <div style={{ width: `${Math.max(4, Math.round(progress * 100))}%` }} />
              </div>
            )}

            <p className="avb-note">
              Very high volume can cause clipping or distortion. Use clipping protection or
              Normalize peak for the cleanest loud result.
            </p>
          </section>
        </>
      )}

      {results.length > 0 && (
        <section className="avb-results">
          <div className="avb-section-heading">
            <h3>Your Audio Files</h3>
            <span>
              {results.length} of {MAX_RESULTS}
            </span>
          </div>

          {results.map((item, index) => (
            <article key={item.id} className={`avb-result ${index === 0 ? "latest" : ""}`}>
              <div className="avb-result-head">
                <div className="avb-check">✓</div>
                <div>
                  <strong>{item.name}</strong>
                  <span>
                    {item.formatLabel} · {(item.sampleRate / 1000).toFixed(1)} kHz ·{" "}
                    {item.channels === 1 ? "Mono" : "Stereo"} · {formatTime(item.duration)} ·{" "}
                    {formatBytes(item.sizeBytes)}
                  </span>
                </div>
                <button
                  type="button"
                  className="avb-remove"
                  onClick={() => removeResult(item.id)}
                  aria-label={`Remove ${item.name}`}
                >
                  ✕
                </button>
              </div>

              <audio controls preload="metadata" src={item.url} />

              <div className="avb-compare">
                <div>
                  <span>Gain</span>
                  <strong>
                    {Math.round(item.gain * 100)}% ({formatDb(toDb(item.gain), true)})
                  </strong>
                </div>
                <div>
                  <span>Peak</span>
                  <strong>
                    {formatDb(toDb(item.before.peak))} → {formatDb(toDb(item.after.peak))}
                  </strong>
                </div>
                <div>
                  <span>Loudness</span>
                  <strong>
                    {formatDb(toDb(item.before.rms))} → {formatDb(toDb(item.after.rms))}
                  </strong>
                </div>
                <div>
                  <span>Clipped samples</span>
                  <strong className={item.after.clipped > 0 ? "warn-text" : ""}>
                    {item.after.clipped.toLocaleString()}
                  </strong>
                </div>
              </div>

              <a className="avb-download" href={item.url} download={item.name}>
                Download {item.name}
              </a>
            </article>
          ))}
        </section>
      )}

      <div className="avb-privacy">
        <strong>Privacy:</strong> Your audio is processed locally in your browser. Files are not
        uploaded to a server. Large files may need significant browser memory, and your settings are
        remembered on this device only.
      </div>

      <style jsx global>{`
.avb-tool {
          width: 100%;
          color: #202124;
          line-height: 1.5;
        }

.avb-tool button {
          font-family: inherit;
        }

.avb-tool button:focus-visible,
.avb-tool input:focus-visible,
.avb-tool select:focus-visible {
          outline: 3px solid rgba(255, 90, 31, 0.35);
          outline-offset: 2px;
        }

.avb-tool .avb-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 18px;
          margin-bottom: 20px;
          padding: 22px;
          border-radius: 18px;
          background: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
          color: #fff;
          box-shadow: 0 14px 30px rgba(230, 74, 20, 0.25);
        }

.avb-tool .avb-header-text h2 {
          margin: 0 0 7px;
          font-size: 25px;
          color: #fff;
        }

.avb-tool .avb-header-text p {
          margin: 0;
          max-width: 560px;
          color: rgba(255, 255, 255, 0.92);
          font-size: 14px;
        }

.avb-tool .avb-header-actions {
          display: flex;
          flex-direction: column;
          align-items: flex-end;
          gap: 10px;
          flex-shrink: 0;
        }

.avb-tool .avb-badge {
          padding: 5px 11px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.2);
          font-size: 12px;
          font-weight: 700;
        }

.avb-tool .avb-reset {
          padding: 9px 15px;
          border: 1px solid rgba(255, 255, 255, 0.55);
          border-radius: 9px;
          background: rgba(255, 255, 255, 0.12);
          color: #fff;
          font-weight: 600;
          cursor: pointer;
        }

.avb-tool .avb-reset:hover:not(:disabled) {
          background: rgba(255, 255, 255, 0.24);
        }

.avb-tool .avb-reset:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

.avb-tool .avb-upload {
          padding: 38px 18px;
          border: 2px dashed #ff8a5c;
          border-radius: 16px;
          background: #fffaf7;
          text-align: center;
          transition: background 0.15s, border-color 0.15s;
        }

.avb-tool .avb-upload.dragging,
.avb-tool .avb-file-card.dragging {
          border-color: #e64a14;
          background: #fff0e9;
        }

.avb-tool .avb-upload-icon {
          color: #ff5a1f;
          font-size: 44px;
        }

.avb-tool .avb-upload h3 {
          margin: 7px 0;
          font-size: 20px;
        }

.avb-tool .avb-upload p {
          margin: 0 0 8px;
          color: #555;
          font-size: 14px;
        }

.avb-tool .avb-upload span {
          display: block;
          max-width: 460px;
          margin: 0 auto 18px;
          color: #777;
          font-size: 12px;
        }

.avb-tool .avb-primary,
.avb-tool .avb-process,
.avb-tool .avb-download {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          padding: 12px 22px;
          border: 0;
          border-radius: 10px;
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          color: #fff;
          font-weight: 700;
          font-size: 14px;
          cursor: pointer;
          text-decoration: none;
          box-shadow: 0 8px 18px rgba(230, 74, 20, 0.25);
          transition: transform 0.12s, box-shadow 0.12s;
        }

.avb-tool .avb-primary:hover:not(:disabled),
.avb-tool .avb-process:hover:not(:disabled),
.avb-tool .avb-download:hover {
          transform: translateY(-1px);
          box-shadow: 0 10px 22px rgba(230, 74, 20, 0.32);
        }

.avb-tool .avb-primary:disabled,
.avb-tool .avb-process:disabled {
          opacity: 0.6;
          cursor: not-allowed;
          transform: none;
        }

.avb-tool .avb-alert {
          margin-top: 15px;
          padding: 12px 14px;
          border-radius: 10px;
          font-size: 14px;
        }

.avb-tool .avb-error {
          background: #fff0f0;
          color: #b42318;
        }

.avb-tool .avb-success {
          background: #edf9f0;
          color: #18743a;
        }

.avb-tool .avb-warning {
          background: #fff6e5;
          color: #9a5b00;
        }

.avb-tool .avb-file-card {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-top: 18px;
          padding: 14px;
          border: 1px solid #f0e4dd;
          border-radius: 14px;
          background: #fff;
        }

.avb-tool .avb-file-icon {
          display: grid;
          place-items: center;
          width: 44px;
          height: 44px;
          flex-shrink: 0;
          border-radius: 11px;
          background: #fff0e9;
          color: #ff5a1f;
          font-size: 23px;
        }

.avb-tool .avb-file-details {
          display: flex;
          flex: 1;
          flex-direction: column;
          gap: 4px;
          min-width: 0;
        }

.avb-tool .avb-file-details strong {
          overflow-wrap: anywhere;
          font-size: 14px;
        }

.avb-tool .avb-file-details span {
          color: #777;
          font-size: 12px;
        }

.avb-tool .avb-change {
          padding: 9px 14px;
          border: 1px solid #ffc9b3;
          border-radius: 9px;
          background: #fff;
          color: #e64a14;
          font-weight: 600;
          cursor: pointer;
        }

.avb-tool .avb-change:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

.avb-tool .avb-stats {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 10px;
          margin-top: 14px;
        }

.avb-tool .avb-stats div {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 12px;
          border-radius: 12px;
          background: #fff6f1;
        }

.avb-tool .avb-stats span {
          color: #8a6657;
          font-size: 11px;
        }

.avb-tool .avb-stats strong {
          font-size: 14px;
          color: #e64a14;
        }

.avb-tool .warn-text {
          color: #d92d20 !important;
        }

.avb-tool .avb-card,
.avb-tool .avb-results {
          margin-top: 18px;
          padding: 20px;
          border: 1px solid #f0e4dd;
          border-radius: 16px;
          background: #fff;
          box-shadow: 0 8px 24px rgba(230, 74, 20, 0.05);
        }

.avb-tool .avb-section-heading {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          margin-bottom: 12px;
        }

.avb-tool .avb-section-heading h3,
.avb-tool .avb-section-heading h4 {
          margin: 0;
          font-size: 17px;
        }

.avb-tool .avb-section-heading h4 {
          font-size: 15px;
        }

.avb-tool .avb-section-heading > span {
          padding: 6px 11px;
          border-radius: 8px;
          background: #fff0e9;
          color: #e64a14;
          font-size: 13px;
          font-weight: 700;
        }

.avb-toolbar {
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 10px;
          margin-bottom: 14px;
        }

.avb-tool .avb-transport,
.avb-toolbar-right {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
        }

.avb-tool .avb-transport button,
.avb-tool .avb-toggle,
.avb-tool .avb-trim-buttons button {
          padding: 9px 13px;
          border: 1px solid #ead9d0;
          border-radius: 9px;
          background: #fff;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }

.avb-tool .avb-transport button:hover:not(:disabled),
.avb-tool .avb-toggle:hover,
.avb-tool .avb-trim-buttons button:hover:not(:disabled) {
          border-color: #ff5a1f;
          color: #e64a14;
        }

.avb-tool .avb-transport button:disabled,
.avb-tool .avb-trim-buttons button:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

.avb-tool .avb-transport .avb-play {
          min-width: 92px;
          border-color: transparent;
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          color: #fff;
        }

.avb-tool .avb-transport .avb-play:hover:not(:disabled) {
          color: #fff;
        }

.avb-tool .avb-toggle.active {
          border-color: #ff5a1f;
          background: #fff0e9;
          color: #e64a14;
        }

.avb-tool .avb-ab {
          display: inline-flex;
          padding: 3px;
          border-radius: 10px;
          background: #f6efeb;
        }

.avb-tool .avb-ab button {
          padding: 7px 13px;
          border: 0;
          border-radius: 8px;
          background: transparent;
          color: #6b5a52;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }

.avb-tool .avb-ab button.active {
          background: #fff;
          color: #e64a14;
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12);
        }

.avb-tool .avb-wave {
          width: 100%;
          overflow: hidden;
          border: 1px solid #f0e4dd;
          border-radius: 12px;
        }

.avb-tool .avb-canvas {
          display: block;
          width: 100%;
          touch-action: none;
          cursor: col-resize;
        }

.avb-tool .avb-wave-legend {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 14px;
          margin-top: 10px;
          color: #777;
          font-size: 12px;
        }

.avb-tool .avb-wave-legend .dot {
          display: inline-block;
          width: 9px;
          height: 9px;
          margin-right: 5px;
          border-radius: 50%;
        }

.avb-tool .dot.dark {
          background: #e64a14;
        }

.avb-tool .dot.light {
          background: rgba(255, 90, 31, 0.35);
        }

.avb-tool .dot.red {
          background: #d92d20;
        }

.avb-tool .avb-time {
          margin-left: auto;
          font-variant-numeric: tabular-nums;
          font-weight: 700;
          color: #202124;
        }

.avb-tool .avb-trim {
          display: grid;
          grid-template-columns: 110px 110px 1fr auto;
          align-items: end;
          gap: 12px;
          margin-top: 16px;
        }

.avb-tool .avb-trim label {
          display: flex;
          flex-direction: column;
          gap: 5px;
          font-size: 12px;
          color: #666;
        }

.avb-tool .avb-trim input,
.avb-tool .avb-text,
.avb-tool .avb-select {
          width: 100%;
          box-sizing: border-box;
          padding: 10px;
          border: 1px solid #ddd;
          border-radius: 8px;
          background: #fff;
          font: inherit;
          font-size: 14px;
        }

.avb-tool .avb-trim-info {
          display: flex;
          flex-direction: column;
          gap: 4px;
          font-size: 12px;
          color: #666;
        }

.avb-tool .avb-trim-info strong {
          font-size: 15px;
          color: #e64a14;
        }

.avb-tool .avb-trim-buttons {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

.avb-tool .avb-hint {
          margin: 12px 0 0;
          color: #777;
          font-size: 12px;
          line-height: 1.6;
        }

.avb-tool .avb-hint-danger {
          color: #d92d20;
        }

.avb-tool .avb-presets {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 10px;
        }

.avb-tool .avb-presets button,
.avb-tool .avb-options button,
.avb-tool .avb-segment button {
          display: flex;
          flex-direction: column;
          gap: 3px;
          padding: 12px;
          border: 1px solid #ead9d0;
          border-radius: 12px;
          background: #fff;
          text-align: left;
          cursor: pointer;
          transition: border-color 0.12s, background 0.12s;
        }

.avb-tool .avb-presets button:hover:not(:disabled),
.avb-tool .avb-options button:hover:not(:disabled),
.avb-tool .avb-segment button:hover:not(:disabled) {
          border-color: #ff5a1f;
          background: #fffaf7;
        }

.avb-tool .avb-presets button:disabled,
.avb-tool .avb-options button:disabled,
.avb-tool .avb-segment button:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

.avb-tool .avb-presets strong,
.avb-tool .avb-options strong,
.avb-tool .avb-segment strong {
          font-size: 13px;
        }

.avb-tool .avb-presets span,
.avb-tool .avb-options span,
.avb-tool .avb-segment span {
          color: #777;
          font-size: 11px;
          line-height: 1.4;
        }

.avb-tool .avb-options button.active,
.avb-tool .avb-segment button.active {
          border-color: #ff5a1f;
          background: #fff0e9;
          box-shadow: inset 0 0 0 1px #ff5a1f;
        }

.avb-tool .avb-options button.active strong,
.avb-tool .avb-segment button.active strong {
          color: #e64a14;
        }

.avb-tool .avb-tabs {
          display: flex;
          gap: 6px;
          margin-bottom: 18px;
          padding: 4px;
          border-radius: 12px;
          background: #f6efeb;
        }

.avb-tool .avb-tabs button {
          flex: 1;
          padding: 10px 8px;
          border: 0;
          border-radius: 9px;
          background: transparent;
          color: #6b5a52;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
        }

.avb-tool .avb-tabs button.active {
          background: #fff;
          color: #e64a14;
          box-shadow: 0 1px 5px rgba(0, 0, 0, 0.12);
        }

.avb-tool .avb-tab-body {
          display: flex;
          flex-direction: column;
          gap: 18px;
        }

.avb-tool .avb-block h4 {
          margin: 0 0 10px;
          font-size: 15px;
        }

.avb-tool .avb-segment {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 10px;
        }

.avb-tool .avb-options {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 10px;
        }

.avb-tool .avb-gain-readout {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          margin-bottom: 12px;
        }

.avb-tool .avb-gain-readout div:first-child {
          display: flex;
          flex-direction: column;
        }

.avb-tool .avb-gain-readout strong {
          font-size: 32px;
          line-height: 1.1;
          color: #ff5a1f;
        }

.avb-tool .avb-gain-readout span {
          color: #777;
          font-size: 12px;
        }

.avb-tool .avb-gain-chip {
          padding: 7px 12px;
          border-radius: 9px;
          background: #fff0e9;
          color: #e64a14;
          font-size: 13px;
          font-weight: 700;
        }

.avb-tool .avb-slider {
          width: 100%;
          accent-color: #ff5a1f;
          cursor: pointer;
        }

.avb-tool .avb-range-labels {
          display: flex;
          justify-content: space-between;
          gap: 8px;
          margin-top: 6px;
          color: #777;
          font-size: 11px;
        }

.avb-tool .avb-stepper {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 10px;
          margin-top: 16px;
        }

.avb-tool .avb-stepper button,
.avb-tool .avb-chips button {
          padding: 9px 13px;
          border: 1px solid #ddd;
          border-radius: 8px;
          background: #fff;
          font-size: 13px;
          cursor: pointer;
        }

.avb-tool .avb-stepper button:hover:not(:disabled),
.avb-tool .avb-chips button:hover:not(:disabled) {
          border-color: #ff5a1f;
          color: #e64a14;
        }

.avb-tool .avb-stepper label {
          display: flex;
          align-items: center;
          gap: 6px;
        }

.avb-tool .avb-stepper input {
          width: 86px;
          padding: 9px;
          border: 1px solid #ddd;
          border-radius: 8px;
          font: inherit;
          font-size: 14px;
          text-align: center;
        }

.avb-tool .avb-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 14px;
        }

.avb-tool .avb-chips button.active {
          border-color: #ff5a1f;
          background: #fff0e9;
          color: #e64a14;
          font-weight: 700;
        }

.avb-tool .avb-link-btn {
          align-self: flex-start;
          margin-top: 12px;
          padding: 0;
          border: 0;
          background: transparent;
          color: #e64a14;
          font-size: 13px;
          font-weight: 700;
          text-decoration: underline;
          cursor: pointer;
        }

.avb-tool .avb-section-heading .avb-link-btn {
          margin-top: 0;
        }

.avb-tool .avb-link-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

.avb-tool .avb-meter-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 8px;
        }

.avb-tool .avb-meter-head h4 {
          margin: 0;
        }

.avb-tool .avb-meter-value {
          font-size: 14px;
          font-weight: 800;
        }

.avb-tool .avb-meter-value.ok {
          color: #18743a;
        }

.avb-tool .avb-meter-value.warn {
          color: #c27700;
        }

.avb-tool .avb-meter-value.danger {
          color: #d92d20;
        }

.avb-tool .avb-meter {
          height: 10px;
          overflow: hidden;
          border-radius: 999px;
          background: #f1e8e3;
        }

.avb-tool .avb-meter-fill {
          height: 100%;
          border-radius: 999px;
          transition: width 0.15s;
        }

.avb-tool .avb-meter-fill.ok {
          background: #34a853;
        }

.avb-tool .avb-meter-fill.warn {
          background: #f5a524;
        }

.avb-tool .avb-meter-fill.danger {
          background: #d92d20;
        }

.avb-tool .avb-switch {
          display: flex;
          align-items: flex-start;
          gap: 12px;
          cursor: pointer;
        }

.avb-tool .avb-switch input {
          position: absolute;
          opacity: 0;
          pointer-events: none;
        }

.avb-tool .avb-switch-track {
          position: relative;
          width: 42px;
          height: 24px;
          flex-shrink: 0;
          border-radius: 999px;
          background: #d9cfca;
          transition: background 0.15s;
        }

.avb-tool .avb-switch-track::after {
          content: "";
          position: absolute;
          top: 3px;
          left: 3px;
          width: 18px;
          height: 18px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
          transition: transform 0.15s;
        }

.avb-tool .avb-switch input:checked + .avb-switch-track {
          background: #ff5a1f;
        }

.avb-tool .avb-switch input:checked + .avb-switch-track::after {
          transform: translateX(18px);
        }

.avb-tool .avb-switch input:focus-visible + .avb-switch-track {
          outline: 3px solid rgba(255, 90, 31, 0.35);
          outline-offset: 2px;
        }

.avb-tool .avb-switch input:disabled + .avb-switch-track {
          opacity: 0.5;
        }

.avb-tool .avb-switch-text {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

.avb-tool .avb-switch-text strong {
          font-size: 14px;
        }

.avb-tool .avb-switch-text small {
          color: #777;
          font-size: 12px;
        }

.avb-tool .avb-grid-2 {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 14px;
        }

.avb-tool .avb-label {
          display: block;
          margin-bottom: 7px;
          font-size: 13px;
          font-weight: 700;
        }

.avb-tool .avb-name-field {
          display: flex;
          align-items: center;
          gap: 7px;
        }

.avb-tool .avb-name-field span {
          color: #777;
          font-size: 13px;
        }

.avb-tool .avb-estimate {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 13px 15px;
          border-radius: 11px;
          background: #fff6f1;
          font-size: 13px;
        }

.avb-tool .avb-estimate strong {
          color: #e64a14;
        }

.avb-tool .avb-process {
          width: 100%;
          margin-top: 22px;
          padding: 15px;
          font-size: 15px;
        }

.avb-tool .avb-progress {
          height: 8px;
          margin-top: 12px;
          overflow: hidden;
          border-radius: 999px;
          background: #f1e8e3;
        }

.avb-tool .avb-progress div {
          height: 100%;
          border-radius: 999px;
          background: linear-gradient(90deg, #ff5a1f, #e64a14);
          transition: width 0.2s;
        }

.avb-tool .avb-note {
          margin: 13px 0 0;
          color: #777;
          font-size: 12px;
          line-height: 1.6;
        }

.avb-tool .avb-result {
          margin-top: 14px;
          padding: 16px;
          border: 1px solid #ead9d0;
          border-radius: 13px;
          background: #fff;
        }

.avb-tool .avb-result.latest {
          border-color: #cdebd5;
          background: #f6fcf7;
        }

.avb-tool .avb-result-head {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-bottom: 12px;
        }

.avb-tool .avb-result-head > div:nth-child(2) {
          display: flex;
          flex: 1;
          flex-direction: column;
          gap: 3px;
          min-width: 0;
        }

.avb-tool .avb-result-head strong {
          overflow-wrap: anywhere;
          font-size: 14px;
        }

.avb-tool .avb-result-head span {
          color: #777;
          font-size: 12px;
        }

.avb-tool .avb-check {
          display: grid;
          place-items: center;
          width: 36px;
          height: 36px;
          flex-shrink: 0;
          border-radius: 50%;
          background: #d9f3df;
          color: #18743a;
          font-size: 20px;
        }

.avb-tool .avb-remove {
          width: 32px;
          height: 32px;
          border: 1px solid #ddd;
          border-radius: 8px;
          background: #fff;
          color: #777;
          cursor: pointer;
        }

.avb-tool .avb-remove:hover {
          border-color: #d92d20;
          color: #d92d20;
        }

.avb-tool .avb-result audio {
          display: block;
          width: 100%;
        }

.avb-tool .avb-compare {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 10px;
          margin: 14px 0;
        }

.avb-tool .avb-compare div {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 10px;
          border-radius: 10px;
          background: rgba(255, 90, 31, 0.07);
        }

.avb-tool .avb-compare span {
          color: #8a6657;
          font-size: 11px;
        }

.avb-tool .avb-compare strong {
          font-size: 12px;
          color: #202124;
        }

.avb-tool .avb-download {
          width: 100%;
          box-sizing: border-box;
          overflow-wrap: anywhere;
          text-align: center;
        }

.avb-tool .avb-privacy {
          margin-top: 20px;
          padding: 14px;
          border-radius: 10px;
          background: #f7f7f7;
          color: #555;
          font-size: 13px;
          line-height: 1.6;
        }

@media (max-width: 760px) {
.avb-tool .avb-header {
            flex-direction: column;
            padding: 18px;
          }

.avb-tool .avb-header-actions {
            flex-direction: row;
            align-items: center;
          }

.avb-tool .avb-stats,
.avb-tool .avb-compare {
            grid-template-columns: repeat(2, 1fr);
          }

.avb-tool .avb-presets,
.avb-tool .avb-options,
.avb-tool .avb-segment {
            grid-template-columns: 1fr 1fr;
          }

.avb-tool .avb-trim {
            grid-template-columns: 1fr 1fr;
          }

.avb-tool .avb-trim-info,
.avb-tool .avb-trim-buttons {
            grid-column: 1 / -1;
          }

.avb-tool .avb-grid-2 {
            grid-template-columns: 1fr;
          }
}

@media (max-width: 480px) {
.avb-tool .avb-card,
.avb-tool .avb-results {
            padding: 15px;
          }

.avb-tool .avb-presets,
.avb-tool .avb-options,
.avb-tool .avb-segment {
            grid-template-columns: 1fr;
          }

.avb-tool .avb-tabs button {
            padding: 9px 4px;
            font-size: 12px;
          }

.avb-tool .avb-time {
            margin-left: 0;
          }
}

@media (prefers-reduced-motion: reduce) {
.avb-tool .avb-primary,
.avb-tool .avb-process,
.avb-tool .avb-download,
.avb-tool .avb-meter-fill,
.avb-tool .avb-progress div,
.avb-tool .avb-switch-track,
.avb-tool .avb-switch-track::after {
            transition: none;
          }
}

.avb-tool,
.avb-tool *,
.avb-tool *::before,
.avb-tool *::after {
  box-sizing: border-box;
}

.avb-tool .avb-slider {
  -webkit-appearance: none;
  appearance: none;
  height: 8px;
  border-radius: 999px;
  background: linear-gradient(90deg, #ffd5c4, #ff5a1f);
  outline: none;
}

.avb-tool .avb-slider::-webkit-slider-thumb {
  -webkit-appearance: none;
  appearance: none;
  width: 22px;
  height: 22px;
  border: 4px solid #e64a14;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 2px 8px rgba(230, 74, 20, 0.4);
  cursor: pointer;
}

.avb-tool .avb-slider::-moz-range-thumb {
  width: 14px;
  height: 14px;
  border: 4px solid #e64a14;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 2px 8px rgba(230, 74, 20, 0.4);
  cursor: pointer;
}

.avb-tool .avb-slider::-moz-range-track {
  height: 8px;
  border-radius: 999px;
  background: linear-gradient(90deg, #ffd5c4, #ff5a1f);
}

.avb-tool .avb-slider:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.avb-tool .avb-summary {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
  margin-top: 22px;
}

.avb-tool .avb-summary div {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 11px 12px;
  border: 1px solid #f0e4dd;
  border-radius: 11px;
  background: #fffaf7;
}

.avb-tool .avb-summary span {
  color: #8a6657;
  font-size: 11px;
}

.avb-tool .avb-summary strong {
  color: #e64a14;
  font-size: 13px;
}

.avb-tool .avb-process {
  margin-top: 14px;
}

.avb-tool .avb-tab-body .avb-block {
  padding: 16px;
  border: 1px solid #f3e8e2;
  border-radius: 14px;
  background: #fffdfc;
}

.avb-tool .avb-tab-body .avb-switch {
  padding: 14px 16px;
  border: 1px solid #f3e8e2;
  border-radius: 14px;
  background: #fffdfc;
}

@media (max-width: 600px) {
  .avb-tool .avb-summary {
    grid-template-columns: repeat(2, 1fr);
  }
}
`}</style>
    </div>
  );
}