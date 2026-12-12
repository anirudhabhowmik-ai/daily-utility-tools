"use client";

import { useEffect, useMemo, useRef, useState } from "react";

/* ───────────────────────── Types & config ───────────────────────── */

type AudioTrack = {
  id: string;
  file: File;
  buffer: AudioBuffer;
  previewUrl: string;
  duration: number;
  peaks: number[];
  volume: number; // percent, 0–200
  trimStart: number; // seconds
  trimEnd: number; // seconds
};

type JoinMode = "none" | "gap" | "crossfade";
type Format = "wav" | "mp3";
type Theme = "light" | "dark" | "auto";

type LameEncoder = {
  encodeBuffer: (left: Int16Array, right?: Int16Array) => Int8Array;
  flush: () => Int8Array;
};
type LameLib = {
  Mp3Encoder: new (channels: number, sampleRate: number, kbps: number) => LameEncoder;
};

type AudioWindow = Window &
  typeof globalThis & {
    webkitAudioContext?: typeof AudioContext;
    webkitOfflineAudioContext?: typeof OfflineAudioContext;
    lamejs?: LameLib;
  };

const MAX_TOTAL_DURATION = 10 * 60; // seconds
const MAX_FILE_MB = 150;
const PEAK_BARS = 96;
const MIN_CLIP = 0.1; // shortest allowed trimmed clip, in seconds
const UNDO_MS = 15000;
const SETTINGS_KEY = "aj_settings_v1";
const CANCELLED = "__cancelled__";
const BITRATES = [128, 192, 256, 320];
// MP3 encoding loads lamejs on demand. To self-host, copy lame.min.js into /public and use "/lame.min.js".
const LAME_URL = "https://cdnjs.cloudflare.com/ajax/libs/lamejs/1.2.1/lame.min.js";
const ACCEPT_RE = /\.(mp3|wav|ogg|oga|m4a|aac|flac|aiff|aif|webm|weba|opus|caf)$/i;
const ACCEPT_ATTR = "audio/*,.mp3,.wav,.ogg,.oga,.m4a,.aac,.flac,.aiff,.aif,.webm,.weba,.opus,.caf";

/* ───────────────────────── Helpers ───────────────────────── */

function uid() {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  }
}

function formatTime(seconds: number, precise = false) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  if (precise) {
    const t = Math.floor(seconds * 10) / 10;
    const m = Math.floor(t / 60);
    return `${m}:${(t - m * 60).toFixed(1).padStart(4, "0")}`;
  }
  const m = Math.floor(seconds / 60);
  return `${m}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes > 100 * 1024 * 1024 ? 0 : 1)} MB`;
}

/** Length of a track after trimming. */
const effDur = (t: AudioTrack) => Math.max(MIN_CLIP, t.trimEnd - t.trimStart);

function getAudioContextClass() {
  const w = window as AudioWindow;
  return w.AudioContext || w.webkitAudioContext;
}

function getOfflineContextClass() {
  const w = window as AudioWindow;
  return w.OfflineAudioContext || w.webkitOfflineAudioContext;
}

let lamePromise: Promise<LameLib> | null = null;
function loadLame(): Promise<LameLib> {
  const w = window as AudioWindow;
  if (w.lamejs) return Promise.resolve(w.lamejs);
  if (!lamePromise) {
    lamePromise = new Promise<LameLib>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = LAME_URL;
      script.async = true;
      script.onload = () => {
        if (w.lamejs) resolve(w.lamejs);
        else {
          lamePromise = null;
          reject(new Error("The MP3 encoder didn't start. Choose WAV instead."));
        }
      };
      script.onerror = () => {
        lamePromise = null;
        reject(new Error("Couldn't load the MP3 encoder. Check your connection or choose WAV."));
      };
      document.head.appendChild(script);
    });
  }
  return lamePromise;
}

function computePeaks(buffer: AudioBuffer, bars = PEAK_BARS) {
  const data = buffer.getChannelData(0);
  const size = Math.max(1, Math.floor(data.length / bars));
  const stride = Math.max(1, Math.floor(size / 200));
  const raw: number[] = [];
  let max = 0;
  for (let i = 0; i < bars; i++) {
    const start = i * size;
    const end = Math.min(data.length, start + size);
    let peak = 0;
    for (let j = start; j < end; j += stride) {
      const v = Math.abs(data[j]);
      if (v > peak) peak = v;
    }
    raw.push(peak);
    if (peak > max) max = peak;
  }
  return raw.map((p) => (max > 0 ? Math.max(0.05, p / max) : 0.05));
}

/** Works out where each track starts, how long each crossfade is, and the total length. */
function layoutTracks(durations: number[], mode: JoinMode, amount: number) {
  const starts: number[] = [];
  const fades: number[] = [];
  let cursor = 0;
  durations.forEach((d, i) => {
    let start = cursor;
    let fade = 0;
    if (i > 0) {
      if (mode === "gap") start = cursor + amount;
      if (mode === "crossfade") {
        fade = Math.min(amount, durations[i - 1] * 0.49, d * 0.49);
        start = cursor - fade;
      }
    }
    starts.push(start);
    fades.push(fade);
    cursor = start + d;
  });
  return { starts, fades, total: cursor };
}

function fadeCurve(kind: "in" | "out", gain: number, n = 128) {
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    curve[i] = gain * (kind === "in" ? Math.sin((t * Math.PI) / 2) : Math.cos((t * Math.PI) / 2));
  }
  return curve;
}

/** Gain that brings the loudest peak to −1 dBFS, or 1 when normalizing is off. */
function computeGain(buffer: AudioBuffer, normalize: boolean) {
  if (!normalize) return 1;
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < ch.length; i++) {
      const v = Math.abs(ch[i]);
      if (v > peak) peak = v;
    }
  }
  return peak > 0.0001 ? Math.pow(10, -1 / 20) / peak : 1;
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function encodeWav(
  buffer: AudioBuffer,
  bitDepth: 16 | 24,
  gain: number,
  onProgress: (p: number) => void,
  shouldCancel: () => boolean
): Promise<Blob> {
  const channels = buffer.numberOfChannels;
  const rate = buffer.sampleRate;
  const frames = buffer.length;
  const bytes = bitDepth / 8;
  const blockAlign = channels * bytes;
  const dataSize = frames * blockAlign;
  const data = Array.from({ length: channels }, (_, c) => buffer.getChannelData(c));

  const header = new ArrayBuffer(44);
  const hv = new DataView(header);
  const text = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) hv.setUint8(o + i, s.charCodeAt(i));
  };
  text(0, "RIFF");
  hv.setUint32(4, 36 + dataSize, true);
  text(8, "WAVE");
  text(12, "fmt ");
  hv.setUint32(16, 16, true);
  hv.setUint16(20, 1, true);
  hv.setUint16(22, channels, true);
  hv.setUint32(24, rate, true);
  hv.setUint32(28, rate * blockAlign, true);
  hv.setUint16(32, blockAlign, true);
  hv.setUint16(34, bitDepth, true);
  text(36, "data");
  hv.setUint32(40, dataSize, true);

  const parts: BlobPart[] = [header];
  const CHUNK = 262144;

  for (let start = 0; start < frames; start += CHUNK) {
    if (shouldCancel()) throw new Error(CANCELLED);
    const count = Math.min(CHUNK, frames - start);
    const chunk = new ArrayBuffer(count * blockAlign);
    const view = new DataView(chunk);
    let o = 0;
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < channels; c++) {
        let s = data[c][start + i] * gain;
        s = s > 1 ? 1 : s < -1 ? -1 : s;
        if (bitDepth === 16) {
          view.setInt16(o, Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), true);
          o += 2;
        } else {
          const x = Math.round(s < 0 ? s * 0x800000 : s * 0x7fffff);
          view.setUint8(o, x & 255);
          view.setUint8(o + 1, (x >> 8) & 255);
          view.setUint8(o + 2, (x >> 16) & 255);
          o += 3;
        }
      }
    }
    parts.push(chunk);
    onProgress(Math.min(1, (start + count) / frames));
    await tick();
  }

  return new Blob(parts, { type: "audio/wav" });
}

async function encodeMp3(
  buffer: AudioBuffer,
  kbps: number,
  gain: number,
  onProgress: (p: number) => void,
  shouldCancel: () => boolean
): Promise<Blob> {
  const lib = await loadLame();
  const channels = buffer.numberOfChannels;
  const frames = buffer.length;
  const encoder = new lib.Mp3Encoder(channels, buffer.sampleRate, kbps);
  const left = buffer.getChannelData(0);
  const right = channels > 1 ? buffer.getChannelData(1) : null;
  const BLOCK = 1152 * 64;
  const parts: BlobPart[] = [];

  const toInt16 = (src: Float32Array, start: number, end: number) => {
    const out = new Int16Array(end - start);
    for (let i = 0; i < out.length; i++) {
      let s = src[start + i] * gain;
      s = s > 1 ? 1 : s < -1 ? -1 : s;
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  };

  for (let start = 0; start < frames; start += BLOCK) {
    if (shouldCancel()) throw new Error(CANCELLED);
    const end = Math.min(frames, start + BLOCK);
    const l = toInt16(left, start, end);
    const encoded = right ? encoder.encodeBuffer(l, toInt16(right, start, end)) : encoder.encodeBuffer(l);
    if (encoded.length > 0) parts.push(new Uint8Array(encoded).buffer as ArrayBuffer);
    onProgress(Math.min(1, end / frames));
    await tick();
  }

  const tail = encoder.flush();
  if (tail.length > 0) parts.push(new Uint8Array(tail).buffer as ArrayBuffer);
  return new Blob(parts, { type: "audio/mpeg" });
}

/* ───────────────────────── Component ───────────────────────── */

export default function AudioJoiner({ theme = "light" }: { theme?: Theme }) {
  const [tracks, setTracks] = useState<AudioTrack[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isJoining, setIsJoining] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [outputUrl, setOutputUrl] = useState("");
  const [outputInfo, setOutputInfo] = useState<{ duration: number; size: number } | null>(null);
  const [outputBase, setOutputBase] = useState("joined-audio");
  const [removed, setRemoved] = useState<{ track: AudioTrack; index: number } | null>(null);

  const [joinMode, setJoinMode] = useState<JoinMode>("none");
  const [joinAmount, setJoinAmount] = useState(1);
  const [fadeIn, setFadeIn] = useState(0);
  const [fadeOut, setFadeOut] = useState(0);
  const [normalize, setNormalize] = useState(false);
  const [channels, setChannels] = useState<1 | 2>(2);
  const [sampleRate, setSampleRate] = useState<44100 | 48000>(44100);
  const [bitDepth, setBitDepth] = useState<16 | 24>(16);
  const [format, setFormat] = useState<Format>("wav");
  const [bitrate, setBitrate] = useState(192);
  const [ready, setReady] = useState(false);

  const [isFileDrag, setIsFileDrag] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const outputUrlRef = useRef("");
  const tracksRef = useRef<AudioTrack[]>([]);
  const busyRef = useRef(false);
  const cancelRef = useRef(false);
  const dragDepth = useRef(0);
  const removedRef = useRef<{ track: AudioTrack; index: number } | null>(null);
  const removedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const plan = useMemo(
    () =>
      layoutTracks(
        tracks.map(effDur),
        joinMode,
        joinAmount
      ),
    [tracks, joinMode, joinAmount]
  );
  const sourceDuration = tracks.reduce((sum, t) => sum + effDur(t), 0);
  const overLimit = plan.total > MAX_TOTAL_DURATION;
  const estimatedBytes =
    format === "mp3"
      ? Math.round((plan.total * bitrate * 1000) / 8)
      : Math.round(plan.total * sampleRate * channels * (bitDepth / 8)) + 44;
  const formatLabel =
    format === "mp3"
      ? `MP3 · ${bitrate} kbps · ${sampleRate / 1000} kHz · ${channels === 2 ? "Stereo" : "Mono"}`
      : `WAV · ${bitDepth}-bit · ${sampleRate / 1000} kHz · ${channels === 2 ? "Stereo" : "Mono"}`;
  const safeName = outputBase.replace(/[\\/:*?"<>|]+/g, "").trim() || "joined-audio";
  const busy = isLoading || isJoining;

  useEffect(() => {
    tracksRef.current = tracks;
  }, [tracks]);

  /* Load saved settings (client only) */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        const num = (v: unknown, min: number, max: number, fallback: number) =>
          typeof v === "number" && v >= min && v <= max ? v : fallback;
        if (["none", "gap", "crossfade"].includes(s.joinMode)) setJoinMode(s.joinMode);
        setJoinAmount(num(s.joinAmount, 0.1, 5, 1));
        setFadeIn(num(s.fadeIn, 0, 10, 0));
        setFadeOut(num(s.fadeOut, 0, 10, 0));
        setNormalize(Boolean(s.normalize));
        if (s.channels === 1 || s.channels === 2) setChannels(s.channels);
        if (s.sampleRate === 44100 || s.sampleRate === 48000) setSampleRate(s.sampleRate);
        if (s.bitDepth === 16 || s.bitDepth === 24) setBitDepth(s.bitDepth);
        if (s.format === "wav" || s.format === "mp3") setFormat(s.format);
        if (BITRATES.includes(s.bitrate)) setBitrate(s.bitrate);
      }
    } catch {
      /* storage unavailable or corrupted: use defaults */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify({ joinMode, joinAmount, fadeIn, fadeOut, normalize, channels, sampleRate, bitDepth, format, bitrate })
      );
    } catch {
      /* ignore */
    }
  }, [ready, joinMode, joinAmount, fadeIn, fadeOut, normalize, channels, sampleRate, bitDepth, format, bitrate]);

  /* Free object URLs and timers when the component unmounts */
  useEffect(() => {
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps
      tracksRef.current.forEach((t) => URL.revokeObjectURL(t.previewUrl));
      if (removedRef.current) URL.revokeObjectURL(removedRef.current.track.previewUrl);
      if (removedTimer.current) clearTimeout(removedTimer.current);
      if (outputUrlRef.current) URL.revokeObjectURL(outputUrlRef.current);
    };
  }, []);

  /* Only one audio player plays at a time */
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const onPlay = (event: Event) => {
      root.querySelectorAll("audio").forEach((a) => {
        if (a !== event.target) a.pause();
      });
    };
    root.addEventListener("play", onPlay, true);
    return () => root.removeEventListener("play", onPlay, true);
  }, []);

  /* ── output / state helpers ── */

  function clearOutput() {
    if (outputUrlRef.current) {
      URL.revokeObjectURL(outputUrlRef.current);
      outputUrlRef.current = "";
    }
    setOutputUrl("");
    setOutputInfo(null);
    setProgress(0);
  }

  function touch() {
    clearOutput();
    setMessage("");
  }

  function change(fn: () => void) {
    fn();
    touch();
  }

  function discardRemoved() {
    if (removedTimer.current) clearTimeout(removedTimer.current);
    removedTimer.current = null;
    if (removedRef.current) {
      URL.revokeObjectURL(removedRef.current.track.previewUrl);
      removedRef.current = null;
    }
    setRemoved(null);
  }

  /* ── adding files ── */

  async function handleFiles(list: FileList | File[] | null) {
    if (!list || list.length === 0 || busyRef.current) return;

    const files = Array.from(list);
    const accepted = files.filter((f) => f.type.startsWith("audio/") || ACCEPT_RE.test(f.name));

    setError("");
    setMessage("");

    if (accepted.length === 0) {
      setError("Those aren't audio files. Choose MP3, WAV, OGG, M4A, AAC, FLAC or a similar format.");
      return;
    }

    const Ctx = getAudioContextClass();
    if (!Ctx) {
      setError("Your browser doesn't support audio processing. Try the latest Chrome, Edge, Firefox or Safari.");
      return;
    }

    busyRef.current = true;
    setIsLoading(true);
    clearOutput();

    const context = new Ctx();
    const added: AudioTrack[] = [];
    const problems: string[] = [];
    let running = tracksRef.current.reduce((sum, t) => sum + effDur(t), 0);

    try {
      for (const file of accepted) {
        if (file.size > MAX_FILE_MB * 1024 * 1024) {
          problems.push(`${file.name} is larger than ${MAX_FILE_MB} MB`);
          continue;
        }
        try {
          const raw = await file.arrayBuffer();
          const buffer = await context.decodeAudioData(raw);
          if (running + buffer.duration > MAX_TOTAL_DURATION) {
            problems.push(`${file.name} would pass the ${MAX_TOTAL_DURATION / 60}-minute limit`);
            continue;
          }
          running += buffer.duration;
          added.push({
            id: uid(),
            file,
            buffer,
            previewUrl: URL.createObjectURL(file),
            duration: buffer.duration,
            peaks: computePeaks(buffer),
            volume: 100,
            trimStart: 0,
            trimEnd: buffer.duration,
          });
        } catch {
          problems.push(`${file.name} couldn't be read`);
        }
      }

      if (added.length) {
        setTracks((current) => [...current, ...added]);
        setMessage(`Added ${added.length} file${added.length === 1 ? "" : "s"}.`);
      }
      if (problems.length) setError(`Skipped: ${problems.join("; ")}.`);
    } finally {
      await context.close().catch(() => undefined);
      busyRef.current = false;
      setIsLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  /* ── track actions ── */

  function removeTrack(id: string) {
    const index = tracks.findIndex((t) => t.id === id);
    const track = tracks[index];
    if (!track) return;
    discardRemoved();
    removedRef.current = { track, index };
    setRemoved({ track, index });
    removedTimer.current = setTimeout(discardRemoved, UNDO_MS);
    setTracks((current) => current.filter((t) => t.id !== id));
    touch();
    setError("");
  }

  function undoRemove() {
    const item = removedRef.current;
    if (!item) return;
    if (sourceDuration + effDur(item.track) > MAX_TOTAL_DURATION) {
      setError(`Restoring this file would pass the ${MAX_TOTAL_DURATION / 60}-minute limit.`);
      return;
    }
    if (removedTimer.current) clearTimeout(removedTimer.current);
    removedTimer.current = null;
    removedRef.current = null;
    setRemoved(null);
    setTracks((current) => {
      const next = [...current];
      next.splice(Math.min(item.index, next.length), 0, item.track);
      return next;
    });
    setError("");
    touch();
  }

  function moveTrack(from: number, to: number) {
    if (to < 0 || to >= tracks.length || from === to) return;
    setTracks((current) => {
      const next = [...current];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
    touch();
  }

  function duplicateTrack(index: number) {
    const track = tracks[index];
    if (!track) return;
    if (sourceDuration + effDur(track) > MAX_TOTAL_DURATION) {
      setError(`Duplicating this file would pass the ${MAX_TOTAL_DURATION / 60}-minute limit.`);
      return;
    }
    const copy: AudioTrack = { ...track, id: uid(), previewUrl: URL.createObjectURL(track.file) };
    setTracks((current) => {
      const next = [...current];
      next.splice(index + 1, 0, copy);
      return next;
    });
    setError("");
    touch();
  }

  function setVolume(id: string, volume: number) {
    setTracks((current) => current.map((t) => (t.id === id ? { ...t, volume } : t)));
    touch();
  }

  function setTrim(id: string, patch: { start?: number; end?: number }) {
    setTracks((current) =>
      current.map((t) => {
        if (t.id !== id) return t;
        const maxStart = Math.max(0, t.duration - MIN_CLIP);
        let s = patch.start ?? t.trimStart;
        let e = patch.end ?? t.trimEnd;
        s = Math.max(0, Math.min(s, maxStart));
        e = Math.min(t.duration, Math.max(e, Math.min(MIN_CLIP, t.duration)));
        if (patch.start !== undefined && s > e - MIN_CLIP) s = Math.max(0, e - MIN_CLIP);
        if (patch.end !== undefined && e < s + MIN_CLIP) e = Math.min(t.duration, s + MIN_CLIP);
        return { ...t, trimStart: s, trimEnd: e };
      })
    );
    touch();
  }

  function sortTracks(kind: "name" | "reverse" | "shuffle") {
    setTracks((current) => {
      const next = [...current];
      if (kind === "name") next.sort((a, b) => a.file.name.localeCompare(b.file.name, undefined, { numeric: true }));
      if (kind === "reverse") next.reverse();
      if (kind === "shuffle") {
        for (let i = next.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [next[i], next[j]] = [next[j], next[i]];
        }
      }
      return next;
    });
    touch();
  }

  function resetSettings() {
    change(() => {
      setJoinMode("none");
      setJoinAmount(1);
      setFadeIn(0);
      setFadeOut(0);
      setNormalize(false);
      setChannels(2);
      setSampleRate(44100);
      setBitDepth(16);
      setFormat("wav");
      setBitrate(192);
    });
  }

  function resetTool() {
    tracks.forEach((t) => URL.revokeObjectURL(t.previewUrl));
    discardRemoved();
    setTracks([]);
    clearOutput();
    setMessage("");
    setError("");
    setOutputBase("joined-audio");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  /* ── joining ── */

  function cancelJoin() {
    cancelRef.current = true;
    setStage("Cancelling");
  }

  async function joinAudio() {
    if (tracks.length < 2) {
      setError("Add at least two audio files to join.");
      return;
    }
    if (overLimit) {
      setError(`The joined audio is ${formatTime(plan.total)} long. The limit is ${MAX_TOTAL_DURATION / 60} minutes.`);
      return;
    }

    const OfflineCtx = getOfflineContextClass();
    if (!OfflineCtx) {
      setError("Your browser doesn't support audio rendering. Try the latest Chrome, Edge, Firefox or Safari.");
      return;
    }

    cancelRef.current = false;
    setError("");
    setMessage("");
    clearOutput();
    discardRemoved();
    setIsJoining(true);
    setProgress(4);

    const shouldCancel = () => cancelRef.current;

    try {
      if (format === "mp3") {
        setStage("Loading MP3 encoder");
        await loadLame();
        if (shouldCancel()) throw new Error(CANCELLED);
      }

      setStage("Mixing tracks");
      setProgress(8);

      const totalFrames = Math.ceil(plan.total * sampleRate);
      if (totalFrames <= 0) throw new Error("The selected files have no audio to join.");

      const ctx = new OfflineCtx(channels, totalFrames, sampleRate);
      const master = ctx.createGain();
      master.connect(ctx.destination);

      const fi = Math.min(fadeIn, plan.total / 2);
      const fo = Math.min(fadeOut, plan.total / 2);
      if (fi > 0) {
        master.gain.setValueAtTime(0, 0);
        master.gain.linearRampToValueAtTime(1, fi);
      }
      if (fo > 0) {
        master.gain.setValueAtTime(1, plan.total - fo);
        master.gain.linearRampToValueAtTime(0, plan.total);
      }

      tracks.forEach((track, i) => {
        const source = ctx.createBufferSource();
        source.buffer = track.buffer;

        const gain = ctx.createGain();
        const level = track.volume / 100;
        const length = effDur(track);
        const start = plan.starts[i];
        const end = start + length;
        const inLen = plan.fades[i];
        const outLen = i < tracks.length - 1 ? plan.fades[i + 1] : 0;

        gain.gain.value = inLen > 0 ? 0 : level;
        if (inLen > 0) gain.gain.setValueCurveAtTime(fadeCurve("in", level), start, inLen);
        if (outLen > 0) gain.gain.setValueCurveAtTime(fadeCurve("out", level), end - outLen, outLen);

        source.connect(gain);
        gain.connect(master);
        source.start(start, track.trimStart, length);
      });

      setStage("Rendering audio");
      setProgress(14);
      const rendered = await ctx.startRendering();
      if (shouldCancel()) throw new Error(CANCELLED);

      setStage(format === "mp3" ? "Encoding MP3" : "Encoding WAV");
      setProgress(55);
      await tick();
      const gain = computeGain(rendered, normalize);
      const onProgress = (p: number) => setProgress(55 + Math.round(p * 44));
      const blob =
        format === "mp3"
          ? await encodeMp3(rendered, bitrate, gain, onProgress, shouldCancel)
          : await encodeWav(rendered, bitDepth, gain, onProgress, shouldCancel);

      const url = URL.createObjectURL(blob);
      outputUrlRef.current = url;
      setOutputUrl(url);
      setOutputInfo({ duration: plan.total, size: blob.size });
      setProgress(100);
      setMessage("Your audio is ready.");
    } catch (err) {
      setProgress(0);
      if (err instanceof Error && err.message === CANCELLED) {
        setMessage("Join cancelled. Nothing was saved.");
      } else {
        setError(
          err instanceof Error
            ? err.message
            : "Something went wrong while joining. Try fewer files or a lower sample rate."
        );
      }
    } finally {
      setIsJoining(false);
      setStage("");
    }
  }

  /* ── drag & drop (files) ── */

  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer.types).includes("Files");

  /* ── render ── */

  return (
    <div
      className="audio-joiner"
      data-theme={theme}
      ref={rootRef}
      onDragEnter={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth.current += 1;
        setIsFileDrag(true);
      }}
      onDragOver={(e) => {
        if (hasFiles(e)) e.preventDefault();
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e)) return;
        dragDepth.current = Math.max(0, dragDepth.current - 1);
        if (dragDepth.current === 0) setIsFileDrag(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        dragDepth.current = 0;
        setIsFileDrag(false);
        if (!busy) handleFiles(e.dataTransfer.files);
      }}
    >
      <div className="aj-header">
        <div>
          <h2>Join Audio Files Online</h2>
          <p>Trim, merge, reorder and blend audio files into one WAV or MP3, right in your browser.</p>
        </div>
        <button type="button" className="aj-ghost" onClick={resetTool} disabled={isJoining}>
          Reset
        </button>
      </div>

      <div
        className={isFileDrag ? "aj-upload drag" : "aj-upload"}
        onClick={() => !busy && fileInputRef.current?.click()}
      >
        <div className="aj-upload-icon" aria-hidden="true">
          ♫
        </div>
        <h3>{isFileDrag ? "Drop to add your files" : "Add audio files"}</h3>
        <p>Drag and drop files anywhere on this tool, or browse your device.</p>
        <span>MP3, WAV, OGG, M4A, AAC, FLAC and other browser-supported formats</span>

        <button
          type="button"
          className="aj-primary"
          onClick={(event) => {
            event.stopPropagation();
            fileInputRef.current?.click();
          }}
          disabled={busy}
        >
          {isLoading ? "Reading files…" : tracks.length ? "Add more files" : "Choose audio files"}
        </button>

        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPT_ATTR}
          multiple
          hidden
          onChange={(event) => handleFiles(event.target.files)}
        />
      </div>

      {error && (
        <div className="aj-alert aj-error" role="alert">
          {error}
        </div>
      )}
      {message && (
        <div className="aj-alert aj-success" role="status">
          {message}
        </div>
      )}
      {removed && (
        <div className="aj-alert aj-undo" role="status">
          <span>Removed “{removed.track.file.name}”.</span>
          <button type="button" onClick={undoRemove}>
            Undo
          </button>
        </div>
      )}

      <div className="aj-summary">
        <div>
          <span>Audio files</span>
          <strong>{tracks.length}</strong>
        </div>
        <div>
          <span>Joined length</span>
          <strong className={overLimit ? "bad" : ""}>{formatTime(plan.total)}</strong>
        </div>
        <div>
          <span>Estimated size</span>
          <strong>{tracks.length ? formatSize(estimatedBytes) : "—"}</strong>
        </div>
        <div>
          <span>Output</span>
          <strong className="small">{format.toUpperCase()}</strong>
        </div>
      </div>

      {tracks.length > 0 && (
        <>
          <div className="aj-capacity">
            <div className="aj-capacity-bar" aria-hidden="true">
              <i
                className={overLimit ? "over" : ""}
                style={{ width: `${Math.min(100, (plan.total / MAX_TOTAL_DURATION) * 100)}%` }}
              />
            </div>
            <span className={overLimit ? "bad" : ""}>
              {overLimit
                ? `Over the limit by ${formatTime(plan.total - MAX_TOTAL_DURATION)}. Remove a file, trim, or shorten the gaps.`
                : `${formatTime(plan.total)} of ${formatTime(MAX_TOTAL_DURATION)} used`}
            </span>
          </div>

          <div className="aj-timeline" role="img" aria-label="Timeline showing the order of your tracks">
            {tracks.map((track, i) => {
              const left = plan.total > 0 ? (plan.starts[i] / plan.total) * 100 : 0;
              const width = plan.total > 0 ? Math.max(0.6, (effDur(track) / plan.total) * 100) : 0;
              return (
                <div
                  key={track.id}
                  className="aj-seg"
                  title={`${i + 1}. ${track.file.name} (${formatTime(effDur(track))})`}
                  style={{
                    left: `${left}%`,
                    width: `${width}%`,
                    background: i % 2 ? "var(--brand-deep)" : "var(--brand)",
                  }}
                >
                  {width > 4 && <span>{i + 1}</span>}
                </div>
              );
            })}
          </div>
        </>
      )}

      {tracks.length > 0 && (
        <section className="aj-tracks">
          <div className="aj-section-heading">
            <div>
              <h3>Your audio files</h3>
              <p>Drag the handle or use the arrows to set the order. Trim each clip below its waveform.</p>
            </div>
            <div className="aj-tools">
              <button type="button" className="aj-ghost small" onClick={() => sortTracks("name")} disabled={isJoining}>
                Sort A–Z
              </button>
              <button type="button" className="aj-ghost small" onClick={() => sortTracks("reverse")} disabled={isJoining}>
                Reverse
              </button>
              <button type="button" className="aj-ghost small" onClick={() => sortTracks("shuffle")} disabled={isJoining}>
                Shuffle
              </button>
            </div>
          </div>

          <div className="aj-track-list">
            {tracks.map((track, index) => {
              const trimmed = track.trimStart > 0.05 || track.duration - track.trimEnd > 0.05;
              const leftPct = (track.trimStart / track.duration) * 100;
              const rightPct = ((track.duration - track.trimEnd) / track.duration) * 100;
              return (
                <div
                  key={track.id}
                  className={`aj-track${dragIndex === index ? " dragging" : ""}${
                    overIndex === index && dragIndex !== null && dragIndex !== index ? " over" : ""
                  }`}
                  onDragOver={(e) => {
                    if (dragIndex === null) return;
                    e.preventDefault();
                    setOverIndex(index);
                  }}
                  onDrop={(e) => {
                    if (dragIndex === null) return;
                    e.preventDefault();
                    moveTrack(dragIndex, index);
                    setDragIndex(null);
                    setOverIndex(null);
                  }}
                >
                  <span
                    className="aj-handle"
                    title="Drag to reorder"
                    aria-hidden="true"
                    draggable={!isJoining}
                    onDragStart={(e) => {
                      setDragIndex(index);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", track.id);
                      const row = e.currentTarget.closest(".aj-track");
                      if (row) e.dataTransfer.setDragImage(row, 24, 24);
                    }}
                    onDragEnd={() => {
                      setDragIndex(null);
                      setOverIndex(null);
                    }}
                  >
                    ⋮⋮
                  </span>

                  <div className="aj-track-number">{index + 1}</div>

                  <div className="aj-track-info">
                    <strong title={track.file.name}>{track.file.name}</strong>
                    <span>
                      {trimmed
                        ? `${formatTime(effDur(track), true)} of ${formatTime(track.duration, true)}`
                        : formatTime(track.duration, true)}{" "}
                      · {formatSize(track.file.size)} · {track.buffer.numberOfChannels === 1 ? "Mono" : "Stereo"} ·{" "}
                      {(track.buffer.sampleRate / 1000).toFixed(1)} kHz
                    </span>

                    <div className="aj-wavebox">
                      <svg
                        className="aj-wave"
                        viewBox={`0 0 ${track.peaks.length} 32`}
                        preserveAspectRatio="none"
                        aria-hidden="true"
                        focusable="false"
                      >
                        {track.peaks.map((p, i) => {
                          const h = Math.max(1, p * 15);
                          return <rect key={i} x={i + 0.15} y={16 - h} width={0.7} height={h * 2} rx={0.35} />;
                        })}
                      </svg>
                      <i className="aj-shade left" style={{ width: `${leftPct}%` }} />
                      <i className="aj-shade right" style={{ width: `${rightPct}%` }} />
                    </div>

                    <div className="aj-trim">
                      <label className="aj-volume">
                        <span>Start</span>
                        <input
                          type="range"
                          min={0}
                          max={track.duration}
                          step="any"
                          value={track.trimStart}
                          disabled={isJoining}
                          aria-label={`Trim start of ${track.file.name}`}
                          onChange={(e) => setTrim(track.id, { start: Number(e.target.value) })}
                        />
                        <b>{formatTime(track.trimStart, true)}</b>
                      </label>
                      <label className="aj-volume">
                        <span>End</span>
                        <input
                          type="range"
                          min={0}
                          max={track.duration}
                          step="any"
                          value={track.trimEnd}
                          disabled={isJoining}
                          aria-label={`Trim end of ${track.file.name}`}
                          onChange={(e) => setTrim(track.id, { end: Number(e.target.value) })}
                        />
                        <b>{formatTime(track.trimEnd, true)}</b>
                      </label>
                      {trimmed && (
                        <button
                          type="button"
                          className="aj-link"
                          disabled={isJoining}
                          onClick={() => setTrim(track.id, { start: 0, end: track.duration })}
                        >
                          Reset trim
                        </button>
                      )}
                    </div>

                    <audio controls preload="none" src={track.previewUrl} />

                    <label className="aj-volume">
                      <span>Volume</span>
                      <input
                        type="range"
                        min={0}
                        max={200}
                        step={5}
                        value={track.volume}
                        disabled={isJoining}
                        onChange={(e) => setVolume(track.id, Number(e.target.value))}
                      />
                      <b>{track.volume}%</b>
                    </label>
                  </div>

                  <div className="aj-track-actions">
                    <button
                      type="button"
                      title="Move up"
                      aria-label={`Move ${track.file.name} up`}
                      disabled={index === 0 || isJoining}
                      onClick={() => moveTrack(index, index - 1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      title="Move down"
                      aria-label={`Move ${track.file.name} down`}
                      disabled={index === tracks.length - 1 || isJoining}
                      onClick={() => moveTrack(index, index + 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      title="Duplicate"
                      aria-label={`Duplicate ${track.file.name}`}
                      disabled={isJoining}
                      onClick={() => duplicateTrack(index)}
                    >
                      ⧉
                    </button>
                    <button
                      type="button"
                      className="aj-remove"
                      title="Remove file"
                      aria-label={`Remove ${track.file.name}`}
                      disabled={isJoining}
                      onClick={() => removeTrack(track.id)}
                    >
                      ×
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {tracks.length > 0 && (
        <section className="aj-settings">
          <div className="aj-section-heading tight">
            <h3>Join settings</h3>
            <button type="button" className="aj-link" onClick={resetSettings} disabled={isJoining}>
              Reset settings
            </button>
          </div>

          <div className="aj-opt">
            <span className="aj-opt-label">Between tracks</span>
            <div className="aj-seg-ctl" role="group" aria-label="Between tracks">
              {(
                [
                  ["none", "Back to back"],
                  ["gap", "Silence gap"],
                  ["crossfade", "Crossfade"],
                ] as [JoinMode, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={joinMode === id}
                  className={joinMode === id ? "on" : ""}
                  disabled={isJoining}
                  onClick={() => change(() => setJoinMode(id))}
                >
                  {label}
                </button>
              ))}
            </div>
            {joinMode !== "none" && (
              <label className="aj-range">
                <span>{joinMode === "gap" ? "Gap length" : "Crossfade length"}</span>
                <input
                  type="range"
                  min={0.1}
                  max={5}
                  step={0.1}
                  value={joinAmount}
                  disabled={isJoining}
                  onChange={(e) => change(() => setJoinAmount(Number(e.target.value)))}
                />
                <b>{joinAmount.toFixed(1)}s</b>
              </label>
            )}
          </div>

          <div className="aj-opt-grid">
            <label className="aj-range">
              <span>Fade in</span>
              <input
                type="range"
                min={0}
                max={10}
                step={0.5}
                value={fadeIn}
                disabled={isJoining}
                onChange={(e) => change(() => setFadeIn(Number(e.target.value)))}
              />
              <b>{fadeIn.toFixed(1)}s</b>
            </label>
            <label className="aj-range">
              <span>Fade out</span>
              <input
                type="range"
                min={0}
                max={10}
                step={0.5}
                value={fadeOut}
                disabled={isJoining}
                onChange={(e) => change(() => setFadeOut(Number(e.target.value)))}
              />
              <b>{fadeOut.toFixed(1)}s</b>
            </label>
          </div>

          <div className="aj-opt" style={{ marginTop: 18 }}>
            <span className="aj-opt-label">Export format</span>
            <div className="aj-seg-ctl two" role="group" aria-label="Export format">
              {(
                [
                  ["wav", "WAV · lossless"],
                  ["mp3", "MP3 · smaller file"],
                ] as [Format, string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={format === id}
                  className={format === id ? "on" : ""}
                  disabled={isJoining}
                  onClick={() => change(() => setFormat(id))}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="aj-opt-grid three">
            <label className="aj-select">
              Channels
              <select
                value={channels}
                disabled={isJoining}
                onChange={(e) => change(() => setChannels(Number(e.target.value) as 1 | 2))}
              >
                <option value={2}>Stereo</option>
                <option value={1}>Mono</option>
              </select>
            </label>
            <label className="aj-select">
              Sample rate
              <select
                value={sampleRate}
                disabled={isJoining}
                onChange={(e) => change(() => setSampleRate(Number(e.target.value) as 44100 | 48000))}
              >
                <option value={44100}>44.1 kHz</option>
                <option value={48000}>48 kHz</option>
              </select>
            </label>
            {format === "wav" ? (
              <label className="aj-select">
                Bit depth
                <select
                  value={bitDepth}
                  disabled={isJoining}
                  onChange={(e) => change(() => setBitDepth(Number(e.target.value) as 16 | 24))}
                >
                  <option value={16}>16-bit</option>
                  <option value={24}>24-bit</option>
                </select>
              </label>
            ) : (
              <label className="aj-select">
                Bitrate
                <select
                  value={bitrate}
                  disabled={isJoining}
                  onChange={(e) => change(() => setBitrate(Number(e.target.value)))}
                >
                  {BITRATES.map((b) => (
                    <option key={b} value={b}>
                      {b} kbps
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>

          <label className="aj-check">
            <input
              type="checkbox"
              checked={normalize}
              disabled={isJoining}
              onChange={(e) => change(() => setNormalize(e.target.checked))}
            />
            <span>
              <strong>Normalize volume</strong>
              <small>Evens out loudness so the loudest peak sits just below clipping (−1 dB).</small>
            </span>
          </label>

          <button
            type="button"
            className="aj-join-button"
            onClick={joinAudio}
            disabled={busy || tracks.length < 2 || overLimit}
          >
            {isJoining
              ? `${stage}…`
              : tracks.length < 2
              ? "Add one more file to join"
              : `Join audio files as ${format.toUpperCase()}`}
          </button>

          {isJoining && (
            <>
              <div className="aj-progress" aria-live="polite">
                <div className="aj-progress-track">
                  <div style={{ width: `${progress}%` }} />
                </div>
                <span>{progress}%</span>
              </div>
              <button type="button" className="aj-ghost wide" onClick={cancelJoin} disabled={stage === "Cancelling"}>
                {stage === "Cancelling" ? "Cancelling…" : "Cancel"}
              </button>
            </>
          )}
        </section>
      )}

      {outputUrl && (
        <section className="aj-result">
          <div className="aj-result-icon" aria-hidden="true">
            ✓
          </div>
          <h3>Your joined audio is ready</h3>
          <p>Listen to the result before you download it.</p>

          {outputInfo && (
            <div className="aj-chips">
              <span>{formatTime(outputInfo.duration, true)}</span>
              <span>{formatSize(outputInfo.size)}</span>
              <span>{formatLabel}</span>
            </div>
          )}

          <audio controls src={outputUrl} />

          <label htmlFor="aj-output-name">File name</label>
          <div className="aj-name">
            <input
              id="aj-output-name"
              value={outputBase}
              maxLength={80}
              onChange={(e) => setOutputBase(e.target.value.replace(/\.(wav|mp3)$/i, ""))}
            />
            <span>.{format}</span>
          </div>

          <a className="aj-download" href={outputUrl} download={`${safeName}.${format}`}>
            Download joined audio
          </a>
          <button type="button" className="aj-ghost wide" onClick={resetTool}>
            Start a new project
          </button>
        </section>
      )}

      <div className="aj-note">
        <strong>Privacy note:</strong> Audio is processed locally in your browser and is never uploaded to a server.
        Your join settings are saved on this device only. MP3 export loads a small encoder script the first time you
        use it. Long projects at 48 kHz or 24-bit use more memory, so close heavy tabs if joining feels slow.
      </div>

      <style jsx>{`
        .audio-joiner {
          --brand: #ff5a1f;
          --brand-deep: #e64a14;
          --soft: #fff0e9;
          --wash: #fffaf7;
          --surface: #ffffff;
          --surface-2: #f4f4f5;
          --ink: #1f2024;
          --muted: #666a73;
          --faint: #777b84;
          --line: #e8e8ea;
          --line-strong: #dddde0;
          --shade: rgba(255, 255, 255, 0.72);
          --shadow: rgba(31, 32, 36, 0.05);
          --err-bg: #fff0f0;
          --err: #b42318;
          --ok-bg: #edf9f0;
          --ok: #18743a;
          --res-bg: #f6fcf7;
          --res-line: #cdebd5;
          --chip-line: #d5ecdb;
          --chip-ink: #2d5a3b;
          --check-line: #ffe0d2;
          --handle: #aaa;
          width: 100%;
          color: var(--ink);
        }
        .audio-joiner[data-theme="dark"] {
          --soft: #3a2418;
          --wash: #2a211d;
          --surface: #1c1d21;
          --surface-2: #26272c;
          --ink: #f2f2f4;
          --muted: #a4a7af;
          --faint: #8d9098;
          --line: #34353b;
          --line-strong: #46474f;
          --shade: rgba(20, 20, 23, 0.68);
          --shadow: rgba(0, 0, 0, 0.3);
          --err-bg: #3a1a1a;
          --err: #ff9d92;
          --ok-bg: #15301f;
          --ok: #7be09a;
          --res-bg: #14261b;
          --res-line: #25503a;
          --chip-line: #25503a;
          --chip-ink: #a8e6bd;
          --check-line: #5a3a2a;
          --handle: #70737b;
        }
        @media (prefers-color-scheme: dark) {
          .audio-joiner[data-theme="auto"] {
            --soft: #3a2418;
            --wash: #2a211d;
            --surface: #1c1d21;
            --surface-2: #26272c;
            --ink: #f2f2f4;
            --muted: #a4a7af;
            --faint: #8d9098;
            --line: #34353b;
            --line-strong: #46474f;
            --shade: rgba(20, 20, 23, 0.68);
            --shadow: rgba(0, 0, 0, 0.3);
            --err-bg: #3a1a1a;
            --err: #ff9d92;
            --ok-bg: #15301f;
            --ok: #7be09a;
            --res-bg: #14261b;
            --res-line: #25503a;
            --chip-line: #25503a;
            --chip-ink: #a8e6bd;
            --check-line: #5a3a2a;
            --handle: #70737b;
          }
        }
        .audio-joiner button:focus-visible,
        .audio-joiner input:focus-visible,
        .audio-joiner select:focus-visible,
        .audio-joiner a:focus-visible {
          outline: 3px solid rgba(255, 90, 31, 0.45);
          outline-offset: 2px;
        }

        .aj-header,
        .aj-section-heading {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 16px;
          flex-wrap: wrap;
        }
        .aj-header {
          margin-bottom: 22px;
        }
        .aj-header h2 {
          margin: 0 0 7px;
          font-size: 25px;
          letter-spacing: -0.02em;
        }
        .aj-header p,
        .aj-section-heading p {
          margin: 0;
          color: var(--muted);
          font-size: 14px;
          line-height: 1.5;
        }
        .aj-ghost {
          border: 1px solid var(--line-strong);
          background: var(--surface);
          border-radius: 9px;
          padding: 9px 14px;
          cursor: pointer;
          font-size: 14px;
          font-weight: 600;
          color: var(--ink);
          transition: border-color 0.15s, color 0.15s;
        }
        .aj-ghost.small {
          padding: 7px 11px;
          font-size: 13px;
        }
        .aj-ghost.wide {
          width: 100%;
          margin-top: 10px;
        }
        .aj-ghost:hover:not(:disabled) {
          border-color: var(--brand);
          color: var(--brand-deep);
        }
        .aj-ghost:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }
        .aj-link {
          border: 0;
          background: none;
          padding: 0;
          color: var(--brand-deep);
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          align-self: flex-start;
        }
        .aj-link:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .aj-upload {
          border: 2px dashed #ff8a5c;
          border-radius: 18px;
          padding: 36px 18px;
          text-align: center;
          background: radial-gradient(circle at 50% 0%, rgba(255, 90, 31, 0.1), transparent 60%), var(--wash);
          cursor: pointer;
          transition: background 0.2s, border-color 0.2s, transform 0.2s;
        }
        .aj-upload:hover {
          background: var(--soft);
        }
        .aj-upload.drag {
          border-color: var(--brand-deep);
          background: var(--soft);
          transform: scale(1.01);
        }
        .aj-upload-icon {
          width: 58px;
          height: 58px;
          margin: 0 auto 10px;
          display: grid;
          place-items: center;
          border-radius: 18px;
          font-size: 30px;
          color: #fff;
          background: linear-gradient(135deg, var(--brand), var(--brand-deep));
          box-shadow: 0 10px 24px rgba(230, 74, 20, 0.3);
        }
        .aj-upload h3 {
          margin: 5px 0 8px;
          font-size: 19px;
        }
        .aj-upload p {
          margin: 0 0 8px;
          color: var(--muted);
          font-size: 14px;
        }
        .aj-upload span {
          display: block;
          color: var(--faint);
          font-size: 12px;
          margin-bottom: 18px;
        }

        .aj-primary,
        .aj-join-button,
        .aj-download {
          display: inline-flex;
          justify-content: center;
          align-items: center;
          border: 0;
          border-radius: 12px;
          padding: 13px 22px;
          background: linear-gradient(135deg, var(--brand), var(--brand-deep));
          color: #fff;
          font-weight: 700;
          font-size: 14px;
          cursor: pointer;
          text-decoration: none;
          box-shadow: 0 8px 20px rgba(230, 74, 20, 0.28);
          transition: transform 0.15s, box-shadow 0.15s;
        }
        .aj-primary:hover:not(:disabled),
        .aj-join-button:hover:not(:disabled),
        .aj-download:hover {
          transform: translateY(-1px);
          box-shadow: 0 12px 26px rgba(230, 74, 20, 0.34);
        }
        .aj-primary:disabled,
        .aj-join-button:disabled {
          opacity: 0.55;
          cursor: not-allowed;
          box-shadow: none;
        }

        .aj-alert {
          padding: 12px 14px;
          border-radius: 10px;
          margin-top: 16px;
          font-size: 14px;
          line-height: 1.5;
          overflow-wrap: anywhere;
        }
        .aj-error {
          background: var(--err-bg);
          color: var(--err);
        }
        .aj-success {
          background: var(--ok-bg);
          color: var(--ok);
        }
        .aj-undo {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          background: var(--soft);
          color: var(--ink);
        }
        .aj-undo button {
          border: 0;
          border-radius: 8px;
          padding: 7px 14px;
          background: var(--brand);
          color: #fff;
          font-weight: 700;
          cursor: pointer;
          flex-shrink: 0;
        }

        .aj-summary {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 12px;
          margin: 22px 0 14px;
        }
        .aj-summary > div {
          background: var(--surface);
          border: 1px solid var(--line);
          border-radius: 14px;
          padding: 14px 16px;
          display: flex;
          flex-direction: column;
          gap: 6px;
          box-shadow: 0 6px 18px var(--shadow);
        }
        .aj-summary span {
          color: var(--muted);
          font-size: 12px;
        }
        .aj-summary strong {
          font-size: 20px;
          letter-spacing: -0.01em;
        }
        .aj-summary strong.small {
          color: var(--brand-deep);
        }
        .aj-summary strong.bad,
        .aj-capacity span.bad {
          color: var(--err);
        }

        .aj-capacity {
          display: flex;
          align-items: center;
          gap: 12px;
          font-size: 12px;
          color: var(--muted);
          margin-bottom: 12px;
        }
        .aj-capacity-bar {
          flex: 1;
          height: 6px;
          border-radius: 999px;
          background: var(--surface-2);
          overflow: hidden;
        }
        .aj-capacity-bar i {
          display: block;
          height: 100%;
          border-radius: 999px;
          background: var(--brand);
          transition: width 0.25s ease;
        }
        .aj-capacity-bar i.over {
          background: var(--err);
        }

        .aj-timeline {
          position: relative;
          height: 38px;
          border-radius: 12px;
          background: var(--surface-2);
          overflow: hidden;
        }
        .aj-seg {
          position: absolute;
          top: 4px;
          bottom: 4px;
          border-radius: 8px;
          opacity: 0.9;
          display: flex;
          align-items: center;
          justify-content: center;
          color: #fff;
          font-size: 12px;
          font-weight: 700;
          border-left: 1px solid rgba(255, 255, 255, 0.7);
          overflow: hidden;
        }

        .aj-tracks,
        .aj-settings {
          margin-top: 24px;
        }
        .aj-section-heading {
          margin-bottom: 16px;
        }
        .aj-section-heading.tight {
          margin-bottom: 0;
        }
        .aj-section-heading h3,
        .aj-settings h3 {
          margin: 0 0 5px;
          font-size: 18px;
        }
        .aj-tools {
          display: flex;
          gap: 6px;
          flex-wrap: wrap;
        }

        .aj-track-list {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .aj-track {
          display: flex;
          align-items: flex-start;
          gap: 12px;
          border: 1px solid var(--line);
          border-radius: 16px;
          padding: 14px;
          background: var(--surface);
          box-shadow: 0 6px 18px var(--shadow);
          transition: border-color 0.15s, opacity 0.15s;
        }
        .aj-track.dragging {
          opacity: 0.45;
        }
        .aj-track.over {
          border-color: var(--brand);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.15);
        }
        .aj-handle {
          align-self: center;
          cursor: grab;
          color: var(--handle);
          font-size: 18px;
          letter-spacing: -3px;
          padding: 6px 4px;
          user-select: none;
        }
        .aj-handle:hover {
          color: var(--brand-deep);
        }
        .aj-track-number {
          width: 30px;
          height: 30px;
          flex-shrink: 0;
          border-radius: 50%;
          display: grid;
          place-items: center;
          background: var(--soft);
          color: var(--brand-deep);
          font-weight: 700;
          font-size: 14px;
        }
        .aj-track-info {
          min-width: 0;
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .aj-track-info strong {
          overflow-wrap: anywhere;
          font-size: 14px;
        }
        .aj-track-info > span {
          color: var(--faint);
          font-size: 12px;
        }
        .aj-wavebox {
          position: relative;
          height: 38px;
          border-radius: 8px;
          overflow: hidden;
          background: var(--wash);
        }
        .aj-wave {
          display: block;
          width: 100%;
          height: 100%;
          fill: var(--brand);
          opacity: 0.9;
        }
        .aj-shade {
          position: absolute;
          top: 0;
          bottom: 0;
          background: var(--shade);
          pointer-events: none;
        }
        .aj-shade.left {
          left: 0;
          border-right: 2px solid var(--brand-deep);
        }
        .aj-shade.right {
          right: 0;
          border-left: 2px solid var(--brand-deep);
        }
        .aj-shade.left[style*="width: 0%"],
        .aj-shade.right[style*="width: 0%"] {
          border-width: 0;
        }
        .aj-trim {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .aj-track-info audio {
          width: 100%;
          max-width: 420px;
          height: 36px;
        }
        .aj-volume,
        .aj-range {
          display: flex;
          align-items: center;
          gap: 10px;
          font-size: 12px;
          color: var(--muted);
        }
        .aj-volume span {
          min-width: 44px;
        }
        .aj-volume input,
        .aj-range input {
          flex: 1;
          max-width: 260px;
          accent-color: var(--brand);
        }
        .aj-volume b,
        .aj-range b {
          min-width: 52px;
          color: var(--ink);
          font-size: 12px;
        }
        .aj-range span {
          min-width: 104px;
        }
        .aj-track-actions {
          display: flex;
          gap: 5px;
          flex-shrink: 0;
        }
        .aj-track-actions button {
          width: 34px;
          height: 34px;
          padding: 0;
          font-size: 16px;
          border: 1px solid var(--line-strong);
          background: var(--surface);
          color: var(--ink);
          border-radius: 9px;
          cursor: pointer;
        }
        .aj-track-actions button:hover:not(:disabled) {
          border-color: var(--brand);
          color: var(--brand-deep);
        }
        .aj-track-actions button:disabled {
          opacity: 0.35;
          cursor: not-allowed;
        }
        .aj-track-actions .aj-remove {
          color: var(--err);
          font-size: 22px;
        }

        .aj-settings {
          border: 1px solid var(--line);
          border-radius: 18px;
          padding: 22px;
          background: var(--surface);
          box-shadow: 0 10px 30px var(--shadow);
        }
        .aj-opt {
          display: flex;
          flex-direction: column;
          gap: 12px;
          margin-top: 16px;
        }
        .aj-opt-label,
        .aj-select {
          font-size: 13px;
          font-weight: 600;
        }
        .aj-seg-ctl {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 6px;
          background: var(--surface-2);
          padding: 4px;
          border-radius: 12px;
        }
        .aj-seg-ctl.two {
          grid-template-columns: repeat(2, 1fr);
        }
        .aj-seg-ctl button {
          border: 0;
          background: transparent;
          padding: 10px 6px;
          border-radius: 9px;
          font-weight: 600;
          font-size: 13px;
          color: var(--muted);
          cursor: pointer;
        }
        .aj-seg-ctl button.on {
          background: var(--surface);
          color: var(--brand-deep);
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.18);
        }
        .aj-seg-ctl button:disabled {
          cursor: not-allowed;
        }
        .aj-opt-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 14px 22px;
          margin-top: 16px;
        }
        .aj-opt-grid.three {
          grid-template-columns: repeat(3, 1fr);
        }
        .aj-select {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }
        .aj-select select {
          border: 1px solid var(--line-strong);
          border-radius: 10px;
          padding: 10px;
          background: var(--surface);
          font: inherit;
          font-weight: 500;
          color: var(--ink);
        }
        .aj-check {
          display: flex;
          gap: 12px;
          align-items: flex-start;
          margin-top: 18px;
          padding: 14px;
          border-radius: 12px;
          background: var(--wash);
          border: 1px solid var(--check-line);
          cursor: pointer;
        }
        .aj-check input {
          width: 18px;
          height: 18px;
          margin-top: 2px;
          accent-color: var(--brand);
        }
        .aj-check span {
          display: flex;
          flex-direction: column;
          gap: 3px;
        }
        .aj-check strong {
          font-size: 14px;
        }
        .aj-check small {
          color: var(--muted);
          font-size: 12px;
          line-height: 1.5;
        }

        .aj-join-button {
          width: 100%;
          margin-top: 20px;
          padding: 16px;
          font-size: 15px;
        }
        .aj-progress {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-top: 15px;
          font-size: 13px;
        }
        .aj-progress-track {
          flex: 1;
          height: 8px;
          border-radius: 20px;
          background: var(--surface-2);
          overflow: hidden;
        }
        .aj-progress-track div {
          height: 100%;
          background: linear-gradient(90deg, var(--brand), var(--brand-deep));
          transition: width 0.25s;
        }

        .aj-result {
          margin-top: 24px;
          padding: 26px 22px;
          border: 1px solid var(--res-line);
          border-radius: 18px;
          background: var(--res-bg);
          text-align: center;
        }
        .aj-result-icon {
          width: 44px;
          height: 44px;
          display: grid;
          place-items: center;
          margin: 0 auto 10px;
          border-radius: 50%;
          background: var(--ok-bg);
          color: var(--ok);
          font-size: 24px;
        }
        .aj-result h3 {
          margin: 0 0 7px;
        }
        .aj-result p {
          margin: 0;
          color: var(--muted);
          font-size: 14px;
        }
        .aj-chips {
          display: flex;
          justify-content: center;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 14px;
        }
        .aj-chips span {
          background: var(--surface);
          border: 1px solid var(--chip-line);
          border-radius: 999px;
          padding: 5px 12px;
          font-size: 12px;
          font-weight: 600;
          color: var(--chip-ink);
        }
        .aj-result audio {
          display: block;
          width: 100%;
          margin: 16px 0 4px;
        }
        .aj-result label {
          display: block;
          margin: 16px 0 7px;
          font-size: 13px;
          font-weight: 600;
          text-align: left;
        }
        .aj-name {
          display: flex;
          align-items: center;
          border: 1px solid var(--line-strong);
          border-radius: 10px;
          background: var(--surface);
          margin-bottom: 14px;
          overflow: hidden;
        }
        .aj-name input {
          flex: 1;
          min-width: 0;
          padding: 12px;
          border: 0;
          font: inherit;
          background: transparent;
          color: var(--ink);
        }
        .aj-name span {
          padding: 0 14px;
          color: var(--muted);
          font-weight: 600;
        }
        .aj-download {
          width: 100%;
          box-sizing: border-box;
        }

        .aj-note {
          margin-top: 22px;
          padding: 14px 16px;
          background: var(--surface-2);
          border-radius: 12px;
          color: var(--muted);
          font-size: 13px;
          line-height: 1.6;
        }

        @media (max-width: 700px) {
          .aj-summary {
            grid-template-columns: 1fr 1fr;
          }
          .aj-opt-grid,
          .aj-opt-grid.three {
            grid-template-columns: 1fr;
          }
          .aj-track {
            flex-wrap: wrap;
          }
          .aj-handle {
            display: none;
          }
          .aj-track-actions {
            margin-left: 42px;
          }
          .aj-upload {
            padding: 26px 12px;
          }
          .aj-range span {
            min-width: 82px;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .aj-upload,
          .aj-primary,
          .aj-join-button,
          .aj-download,
          .aj-capacity-bar i,
          .aj-progress-track div {
            transition: none;
          }
        }
      `}</style>
    </div>
  );
}