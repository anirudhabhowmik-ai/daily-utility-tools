"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/* ================================ types ================================ */

type PcmDepth = 16 | 24 | 32;
type SampleRateOption = "source" | "44100" | "48000";
type ChannelOption = "source" | "mono" | "stereo";

interface ProcessedResult {
  url: string;
  blob: Blob;
  duration: number;
  peaks: Float32Array;
  sampleRate: number;
  channels: number;
  size: number;
  bitDepth: PcmDepth;
  speed: number;
  elapsedMs: number;
}

/* ============================== constants ============================== */

const SPEED_MIN = 0.25;
const SPEED_MAX = 4;
const SPEED_STEP = 0.05;
const PEAK_COLUMNS = 2000;
const SPEED_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2];
const FADE_MAX = 10;
const GAIN_MIN = -24;
const GAIN_MAX = 24;

/* =============================== helpers =============================== */

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function formatTime(seconds: number, tenths = false) {
  let total = seconds;
  if (!Number.isFinite(total) || total < 0) total = 0;

  const whole = Math.floor(total);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;

  const base =
    h > 0
      ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
      : `${m}:${String(s).padStart(2, "0")}`;

  if (!tenths) return base;
  return `${base}.${Math.floor((total - whole) * 10)}`;
}

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatSpeed(speed: number) {
  return String(Math.round(speed * 100) / 100);
}

function rangeBackground(value: number, min: number, max: number) {
  const pct = ((clamp(value, min, max) - min) / (max - min)) * 100;
  return {
    background: `linear-gradient(90deg, #ff5a1f 0%, #e64a14 ${pct}%, #e9ebf0 ${pct}%, #e9ebf0 100%)`,
  };
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext || w.webkitAudioContext || null;
}

function getOfflineContextCtor(): typeof OfflineAudioContext | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    OfflineAudioContext?: typeof OfflineAudioContext;
    webkitOfflineAudioContext?: typeof OfflineAudioContext;
  };
  return w.OfflineAudioContext || w.webkitOfflineAudioContext || null;
}

function getBufferChannels(buffer: AudioBuffer): Float32Array[] {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }
  return channels;
}

function createAudioBuffer(
  channels: Float32Array[],
  sampleRate: number
): AudioBuffer {
  const numberOfChannels = channels.length;
  const length = channels[0]?.length ?? 0;

  try {
    const buffer = new AudioBuffer({ numberOfChannels, length, sampleRate });
    channels.forEach((channel, index) =>
      // Cast as any to bypass strict TS ArrayBuffer generic checks
      buffer.copyToChannel(channel as any, index)
    );
    return buffer;
  } catch {
    const OfflineCtor = getOfflineContextCtor();
    if (!OfflineCtor) {
      throw new Error("Your browser cannot create audio buffers.");
    }
    const ctx = new OfflineCtor(numberOfChannels, length, sampleRate);
    const buffer = ctx.createBuffer(numberOfChannels, length, sampleRate);
    channels.forEach((channel, index) =>
      buffer.copyToChannel(channel as any, index)
    );
    return buffer;
  }
}

/** Renders a buffer through an OfflineAudioContext (browser-grade resampling). */
async function renderThroughBuffer(
  buffer: AudioBuffer,
  playbackRate: number,
  targetRate: number,
  targetChannels: number
): Promise<AudioBuffer> {
  const OfflineCtor = getOfflineContextCtor();
  if (!OfflineCtor)
    throw new Error("Your browser does not support offline rendering.");

  const duration = buffer.duration / playbackRate;
  const length = Math.max(1, Math.ceil(duration * targetRate));
  const ctx = new OfflineCtor(targetChannels, length, targetRate);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = playbackRate;
  source.connect(ctx.destination);
  source.start(0);
  return ctx.startRendering();
}

function computePeaks(channels: Float32Array[], columns: number): Float32Array {
  const peaks = new Float32Array(columns);
  const length = channels[0]?.length ?? 0;
  if (!length) return peaks;

  const blockSize = Math.max(1, Math.floor(length / columns));
  const step = Math.max(1, Math.floor(blockSize / 400));

  for (let col = 0; col < columns; col++) {
    const start = col * blockSize;
    if (start >= length) break;
    const end = Math.min(length, start + blockSize);
    let peak = 0;

    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      for (let i = start; i < end; i += step) {
        const v = Math.abs(data[i]);
        if (v > peak) peak = v;
      }
    }
    peaks[col] = peak;
  }

  return peaks;
}

/* ------------------------------ WAV encoder ---------------------------- */

function encodeWav(
  channels: Float32Array[],
  sampleRate: number,
  depth: PcmDepth
): Blob {
  const numberOfChannels = channels.length;
  const frameCount = channels[0]?.length ?? 0;
  const bytesPerSample = depth / 8;
  const blockAlign = numberOfChannels * bytesPerSample;
  const dataSize = frameCount * blockAlign;
  const isFloat = depth === 32;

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
  view.setUint16(20, isFloat ? 3 : 1, true);
  view.setUint16(22, numberOfChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, depth, true);
  writeString(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;

  if (isFloat) {
    for (let i = 0; i < frameCount; i++) {
      for (let c = 0; c < numberOfChannels; c++) {
        view.setFloat32(offset, channels[c][i] ?? 0, true);
        offset += 4;
      }
    }
  } else if (depth === 24) {
    for (let i = 0; i < frameCount; i++) {
      for (let c = 0; c < numberOfChannels; c++) {
        const sample = clamp(channels[c][i] ?? 0, -1, 1);
        const value = Math.round(
          sample < 0 ? sample * 0x800000 : sample * 0x7fffff
        );
        view.setUint8(offset, value & 0xff);
        view.setUint8(offset + 1, (value >> 8) & 0xff);
        view.setUint8(offset + 2, (value >> 16) & 0xff);
        offset += 3;
      }
    }
  } else {
    for (let i = 0; i < frameCount; i++) {
      for (let c = 0; c < numberOfChannels; c++) {
        const sample = clamp(channels[c][i] ?? 0, -1, 1);
        const value = Math.round(sample < 0 ? sample * 0x8000 : sample * 0x7fff);
        view.setInt16(offset, value, true);
        offset += 2;
      }
    }
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}

/* --------------------------- WSOLA time stretch ------------------------ */

async function timeStretch(
  channels: Float32Array[],
  speed: number,
  sampleRate: number,
  onProgress?: (progress: number) => void
): Promise<Float32Array[]> {
  if (Math.abs(speed - 1) < 0.001) {
    return channels.map((channel) => channel.slice());
  }

  const numberOfChannels = channels.length;
  const inputLength = channels[0].length;
  const outputLength = Math.max(1, Math.round(inputLength / speed));

  let frameSize = Math.round(sampleRate * 0.045);
  frameSize -= frameSize % 2;
  frameSize = clamp(frameSize, 256, 8192);

  const hop = frameSize >> 1;
  const analysisHop = hop * speed;
  const searchRadius = Math.max(2, Math.round(sampleRate * 0.006));
  const searchStep = Math.max(1, Math.round(searchRadius / 32));
  const corrLength =
    Math.max(64, Math.min(frameSize, Math.round(sampleRate * 0.012))) & ~1;
  const corrStep = 2;

  const mono = new Float32Array(inputLength);
  if (numberOfChannels === 1) {
    mono.set(channels[0]);
  } else {
    for (let c = 0; c < numberOfChannels; c++) {
      const data = channels[c];
      for (let i = 0; i < inputLength; i++) mono[i] += data[i];
    }
    const inv = 1 / numberOfChannels;
    for (let i = 0; i < inputLength; i++) mono[i] *= inv;
  }

  const window = new Float32Array(frameSize);
  for (let i = 0; i < frameSize; i++) {
    window[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / frameSize);
  }

  const output = channels.map(
    () => new Float32Array(outputLength + frameSize)
  );

  let outPos = 0;
  let frame = 0;
  let previousRead = -1;
  let lastYield = performance.now();

  while (outPos < outputLength) {
    const nominal = Math.round(frame * analysisHop);
    let readPos = nominal;

    if (previousRead >= 0) {
      const templateStart = previousRead + hop;
      let bestScore = -Infinity;
      let bestOffset = 0;

      for (
        let offset = -searchRadius;
        offset <= searchRadius;
        offset += searchStep
      ) {
        const start = nominal + offset;
        if (
          start < 0 ||
          start + corrLength > inputLength ||
          templateStart + corrLength > inputLength
        ) {
          continue;
        }

        let sum = 0;
        let energy = 0;
        for (let i = 0; i < corrLength; i += corrStep) {
          const s = mono[start + i];
          sum += s * mono[templateStart + i];
          energy += s * s;
        }

        const score = sum / Math.sqrt(energy + 1e-9);
        if (score > bestScore) {
          bestScore = score;
          bestOffset = offset;
        }
      }

      readPos = nominal + bestOffset;
    }

    if (readPos < 0) readPos = 0;

    const available = Math.min(frameSize, inputLength - readPos);
    if (available > 0) {
      for (let c = 0; c < numberOfChannels; c++) {
        const src = channels[c];
        const dst = output[c];
        for (let i = 0; i < available; i++) {
          dst[outPos + i] += src[readPos + i] * window[i];
        }
      }
    }

    previousRead = readPos;
    outPos += hop;
    frame++;

    if ((frame & 15) === 0) {
      const now = performance.now();
      if (now - lastYield > 24) {
        onProgress?.(Math.min(1, outPos / outputLength));
        await new Promise((resolve) => setTimeout(resolve, 0));
        lastYield = performance.now();
      }
    }
  }

  onProgress?.(1);
  return output.map((channel) => channel.slice(0, outputLength));
}

/* ------------------------------ DSP effects ---------------------------- */

function applyGain(channels: Float32Array[], gainDb: number) {
  if (!gainDb) return;
  const gain = Math.pow(10, gainDb / 20);
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) channel[i] *= gain;
  }
}

function applyFades(
  channels: Float32Array[],
  sampleRate: number,
  fadeIn: number,
  fadeOut: number
) {
  const length = channels[0].length;
  const inSamples = Math.min(length, Math.round(fadeIn * sampleRate));
  const outSamples = Math.min(
    length - inSamples,
    Math.round(fadeOut * sampleRate)
  );

  if (inSamples > 0) {
    for (const channel of channels) {
      for (let i = 0; i < inSamples; i++) {
        channel[i] *= i / inSamples;
      }
    }
  }

  if (outSamples > 0) {
    for (const channel of channels) {
      for (let i = 0; i < outSamples; i++) {
        channel[length - outSamples + i] *= 1 - i / outSamples;
      }
    }
  }
}

function normalizePeak(channels: Float32Array[], targetDb = -1) {
  let peak = 0;
  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) {
      const v = Math.abs(channel[i]);
      if (v > peak) peak = v;
    }
  }
  if (peak <= 0) return;

  const target = Math.pow(10, targetDb / 20);
  const gain = target / peak;
  if (Math.abs(gain - 1) < 0.001) return;

  for (const channel of channels) {
    for (let i = 0; i < channel.length; i++) channel[i] *= gain;
  }
}

/* ----------------------------- canvas render --------------------------- */

function drawWaveform(
  canvas: HTMLCanvasElement,
  peaks: Float32Array,
  progress: number
) {
  const rect = canvas.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(rect.height));
  const dpr = Math.min(2, window.devicePixelRatio || 1);

  const pixelWidth = Math.round(width * dpr);
  const pixelHeight = Math.round(height * dpr);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const mid = height / 2;
  const playedX = Math.round(clamp(progress, 0, 1) * width);
  const count = peaks.length;

  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, "#ff7a45");
  gradient.addColorStop(1, "#e64a14");

  for (let x = 0; x < width; x++) {
    const start = Math.floor((x / width) * count);
    const end = Math.max(start + 1, Math.floor(((x + 1) / width) * count));
    let peak = 0;
    for (let i = start; i < end && i < count; i++) {
      if (peaks[i] > peak) peak = peaks[i];
    }
    const barHeight = Math.max(1.5, peak * (height - 8));
    ctx.fillStyle = x < playedX ? gradient : "#dfe2ea";
    ctx.fillRect(x, mid - barHeight / 2, 1, barHeight);
  }

  if (playedX > 0 && playedX < width) {
    ctx.fillStyle = "rgba(20, 22, 27, 0.28)";
    ctx.fillRect(playedX, 0, 1, height);
  }
}

/* ================================ icons ================================ */

function IconPlay() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <path d="M8 5.14v13.72a1 1 0 0 0 1.54.84l10.29-6.86a1 1 0 0 0 0-1.68L9.54 4.3A1 1 0 0 0 8 5.14z" />
    </svg>
  );
}

function IconPause() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
      <rect x="6" y="5" width="4" height="14" rx="1.2" />
      <rect x="14" y="5" width="4" height="14" rx="1.2" />
    </svg>
  );
}

function IconUpload() {
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 16V4" />
      <path d="m7 9 5-5 5 5" />
      <path d="M4 17v1.5A2.5 2.5 0 0 0 6.5 21h11A2.5 2.5 0 0 0 20 18.5V17" />
    </svg>
  );
}

function IconMusic() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 18V5l11-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="17" cy="16" r="3" />
    </svg>
  );
}

function IconChevron({ open }: { open: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .2s ease" }}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function IconDownload() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M4 19h16" />
    </svg>
  );
}

/* ============================== component ============================== */

export default function AudioSpeedChanger() {
  const [file, setFile] = useState<File | null>(null);
  const [sourceBuffer, setSourceBuffer] = useState<AudioBuffer | null>(null);
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourcePeaks, setSourcePeaks] = useState<Float32Array | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressLabel, setProgressLabel] = useState("");
  const [isDragging, setIsDragging] = useState(false);

  const [speed, setSpeed] = useState(1);
  const [speedInput, setSpeedInput] = useState("1");
  const [preservePitch, setPreservePitch] = useState(true);
  const [semitones, setSemitones] = useState(0);

  const [gainDb, setGainDb] = useState(0);
  const [fadeIn, setFadeIn] = useState(0);
  const [fadeOut, setFadeOut] = useState(0);
  const [normalize, setNormalize] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [bitDepth, setBitDepth] = useState<PcmDepth>(16);
  const [sampleRateOption, setSampleRateOption] = useState<SampleRateOption>("source");
  const [channelOption, setChannelOption] = useState<ChannelOption>("source");

  const [result, setResult] = useState<ProcessedResult | null>(null);
  const [downloadName, setDownloadName] = useState("audio.wav");

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [sourcePlaying, setSourcePlaying] = useState(false);
  const [sourceTime, setSourceTime] = useState(0);
  const [resultPlaying, setResultPlaying] = useState(false);
  const [resultTime, setResultTime] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const sourceAudioRef = useRef<HTMLAudioElement>(null);
  const resultAudioRef = useRef<HTMLAudioElement>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement>(null);
  const resultCanvasRef = useRef<HTMLCanvasElement>(null);

  const sourceUrlRef = useRef("");
  const resultUrlRef = useRef("");
  const dragDepth = useRef(0);

  /* ----------------------------- lifecycle ---------------------------- */

  useEffect(() => {
    return () => {
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    };
  }, []);

  useEffect(() => {
    setSpeedInput(String(Math.round(speed * 100) / 100));
  }, [speed]);

  /* ------------------------------ drawing ----------------------------- */

  const drawSourceWave = useCallback(() => {
    const canvas = sourceCanvasRef.current;
    if (!canvas || !sourcePeaks) return;
    const audio = sourceAudioRef.current;
    const p =
      audio && Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.currentTime / audio.duration
        : 0;
    drawWaveform(canvas, sourcePeaks, p);
  }, [sourcePeaks]);

  const drawResultWave = useCallback(() => {
    const canvas = resultCanvasRef.current;
    if (!canvas || !result || !result.peaks) return;
    const audio = resultAudioRef.current;
    const p =
      audio && Number.isFinite(audio.duration) && audio.duration > 0
        ? audio.currentTime / audio.duration
        : 0;
    drawWaveform(canvas, result.peaks, p);
  }, [result]);

  useEffect(() => {
    drawSourceWave();
  }, [drawSourceWave, sourceUrl]);

  useEffect(() => {
    drawResultWave();
  }, [drawResultWave, result?.url]);

  useEffect(() => {
    if (!sourcePlaying) return;
    let raf = 0;
    const tick = () => {
      drawSourceWave();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [sourcePlaying, drawSourceWave]);

  useEffect(() => {
    if (!resultPlaying) return;
    let raf = 0;
    const tick = () => {
      drawResultWave();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [resultPlaying, drawResultWave]);

  useEffect(() => {
    const onResize = () => {
      drawSourceWave();
      drawResultWave();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [drawSourceWave, drawResultWave]);

  /* ---------------------------- url helpers --------------------------- */

  const clearResult = useCallback(() => {
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = "";
    }
    resultAudioRef.current?.pause();
    setResult(null);
    setResultPlaying(false);
    setResultTime(0);
  }, []);

  const clearSource = useCallback(() => {
    if (sourceUrlRef.current) {
      URL.revokeObjectURL(sourceUrlRef.current);
      sourceUrlRef.current = "";
    }
    sourceAudioRef.current?.pause();
    setSourceUrl("");
    setFile(null);
    setSourceBuffer(null);
    setSourcePeaks(null);
    setSourcePlaying(false);
    setSourceTime(0);
  }, []);

  /* ----------------------------- file input --------------------------- */

  const handleFile = useCallback(
    async (selectedFile?: File | null) => {
      if (!selectedFile) return;
      if (isProcessing) {
        setError("Please wait until the current audio has finished processing.");
        return;
      }

      setError("");
      setNotice("");
      clearResult();
      clearSource();
      setIsLoading(true);

      const AudioCtx = getAudioContextCtor();
      if (!AudioCtx) {
        setError("Your browser does not support audio processing.");
        setIsLoading(false);
        return;
      }

      let context: AudioContext | null = null;

      try {
        context = new AudioCtx();
        const arrayBuffer = await selectedFile.arrayBuffer();
        const decoded = await context.decodeAudioData(arrayBuffer);

        if (!decoded.length || !decoded.numberOfChannels) {
          throw new Error("empty");
        }

        const url = URL.createObjectURL(selectedFile);
        sourceUrlRef.current = url;

        setFile(selectedFile);
        setSourceBuffer(decoded);
        setSourceUrl(url);
        setSourcePeaks(computePeaks(getBufferChannels(decoded), PEAK_COLUMNS));
        setNotice("Audio loaded successfully. Adjust the settings below.");
      } catch {
        setError(
          "We couldn't decode this file. Try an MP3, WAV, OGG, M4A or FLAC file."
        );
      } finally {
        if (context && context.state !== "closed") {
          try {
            await context.close();
          } catch {
            /* ignore */
          }
        }
        setIsLoading(false);
        if (inputRef.current) inputRef.current.value = "";
      }
    },
    [clearResult, clearSource, isProcessing]
  );

  /* ------------------------------ controls ---------------------------- */

  const applySpeed = useCallback((next: number) => {
    const clamped = clamp(
      Number.isFinite(next) ? next : 1,
      SPEED_MIN,
      SPEED_MAX
    );
    setSpeed(Math.round(clamped * 100) / 100);
  }, []);

  const commitSpeedInput = useCallback(() => {
    const parsed = Number(speedInput);
    const base = speedInput.trim() === "" || !Number.isFinite(parsed) ? speed : parsed;
    const clamped = Math.round(clamp(base, SPEED_MIN, SPEED_MAX) * 100) / 100;
    setSpeed(clamped);
    setSpeedInput(String(clamped));
  }, [speed, speedInput]);

  /* ------------------------------ playback ---------------------------- */

  const toggleSourcePlayback = useCallback(() => {
    const audio = sourceAudioRef.current;
    if (!audio) return;
    if (audio.paused) {
      resultAudioRef.current?.pause();
      void audio.play().catch(() => {
        setError("This audio file cannot be played in your browser.");
      });
    } else {
      audio.pause();
    }
  }, []);

  const toggleResultPlayback = useCallback(() => {
    const audio = resultAudioRef.current;
    if (!audio) return;
    if (audio.paused) {
      sourceAudioRef.current?.pause();
      void audio.play().catch(() => {
        setError("This audio file cannot be played in your browser.");
      });
    } else {
      audio.pause();
    }
  }, []);

  const seekSource = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const audio = sourceAudioRef.current;
      if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const ratio = clamp((event.clientX - rect.left) / rect.width, 0, 1);
      audio.currentTime = ratio * audio.duration;
      setSourceTime(audio.currentTime);
      drawSourceWave();
    },
    [drawSourceWave]
  );

  const seekResult = useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const audio = resultAudioRef.current;
      if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
      const rect = event.currentTarget.getBoundingClientRect();
      const ratio = clamp((event.clientX - rect.left) / rect.width, 0, 1);
      audio.currentTime = ratio * audio.duration;
      setResultTime(audio.currentTime);
      drawResultWave();
    },
    [drawResultWave]
  );

  /* ------------------------------ process ----------------------------- */

  const processAudio = useCallback(async () => {
    if (!sourceBuffer) {
      setError("Please upload an audio file first.");
      return;
    }
    if (isProcessing) return;

    setError("");
    setNotice("");
    setIsProcessing(true);
    setProgress(0);
    setProgressLabel("Preparing audio…");

    const startedAt = performance.now();

    try {
      const srcRate = sourceBuffer.sampleRate;
      const srcChannels = sourceBuffer.numberOfChannels;
      const estimatedDuration = sourceBuffer.duration / speed;

      if (!Number.isFinite(estimatedDuration) || estimatedDuration <= 0) {
        throw new Error("Unable to calculate the output duration.");
      }
      if (estimatedDuration > 60 * 60) {
        throw new Error(
          "The result would be longer than 60 minutes. Use a faster speed or a shorter file."
        );
      }

      const sourceChannels = getBufferChannels(sourceBuffer);
      const pitchRatio = preservePitch ? Math.pow(2, semitones / 12) : 1;

      let channels: Float32Array[];

      if (!preservePitch) {
        // Tape-style: pitch follows the speed.
        setProgressLabel("Rendering speed change…");
        setProgress(0.35);
        const rendered = await renderThroughBuffer(
          sourceBuffer,
          speed,
          srcRate,
          srcChannels
        );
        channels = getBufferChannels(rendered);
      } else {
        const stretchSpeed = speed / pitchRatio;

        if (Math.abs(stretchSpeed - 1) < 0.001) {
          channels = sourceChannels.map((channel) => channel.slice());
        } else {
          setProgressLabel("Time-stretching (pitch preserved)…");
          channels = await timeStretch(
            sourceChannels,
            stretchSpeed,
            srcRate,
            (value) => setProgress(value * 0.8)
          );
        }

        if (Math.abs(pitchRatio - 1) > 0.0001) {
          setProgressLabel("Shifting pitch…");
          setProgress(0.85);
          const buffer = createAudioBuffer(channels, srcRate);
          const rendered = await renderThroughBuffer(
            buffer,
            pitchRatio,
            srcRate,
            srcChannels
          );
          channels = getBufferChannels(rendered);
        }
      }

      setProgressLabel("Applying audio effects…");
      setProgress(0.9);

      if (gainDb !== 0) applyGain(channels, gainDb);
      if (fadeIn > 0 || fadeOut > 0) applyFades(channels, srcRate, fadeIn, fadeOut);
      if (normalize) normalizePeak(channels);

      const outRate =
        sampleRateOption === "source" ? srcRate : Number(sampleRateOption);
      const outChannels =
        channelOption === "source"
          ? channels.length
          : channelOption === "mono"
            ? 1
            : 2;

      let finalChannels = channels;
      let finalRate = srcRate;

      if (outRate !== srcRate || outChannels !== channels.length) {
        setProgressLabel("Converting output format…");
        setProgress(0.94);
        const buffer = createAudioBuffer(channels, srcRate);
        const rendered = await renderThroughBuffer(
          buffer,
          1,
          outRate,
          outChannels
        );
        finalChannels = getBufferChannels(rendered);
        finalRate = rendered.sampleRate;
      }

      setProgressLabel("Encoding WAV file…");
      setProgress(0.97);

      const blob = encodeWav(finalChannels, finalRate, bitDepth);
      const peaks = computePeaks(finalChannels, PEAK_COLUMNS);
      const duration = finalChannels[0].length / finalRate;
      const url = URL.createObjectURL(blob);

      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = url;

      setResult({
        url,
        blob,
        duration,
        peaks,
        sampleRate: finalRate,
        channels: finalChannels.length,
        size: blob.size,
        bitDepth,
        speed,
        elapsedMs: performance.now() - startedAt,
      });

      const base = file ? file.name.replace(/\.[^/.]+$/, "") : "audio";
      setDownloadName(`${base}-${formatSpeed(speed)}x.wav`);
      setProgress(1);
      setNotice("Processing complete — your audio is ready to download.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while processing the audio."
      );
    } finally {
      setIsProcessing(false);
      setProgressLabel("");
    }
  }, [
    bitDepth,
    channelOption,
    fadeIn,
    fadeOut,
    file,
    gainDb,
    isProcessing,
    normalize,
    preservePitch,
    sampleRateOption,
    semitones,
    sourceBuffer,
    speed,
  ]);

  /* ------------------------------- reset ------------------------------ */

  const resetAll = useCallback(() => {
    clearResult();
    clearSource();
    setSpeed(1);
    setSpeedInput("1");
    setPreservePitch(true);
    setSemitones(0);
    setGainDb(0);
    setFadeIn(0);
    setFadeOut(0);
    setNormalize(false);
    setBitDepth(16);
    setSampleRateOption("source");
    setChannelOption("source");
    setShowAdvanced(false);
    setProgress(0);
    setProgressLabel("");
    setError("");
    setNotice("");
    if (inputRef.current) inputRef.current.value = "";
  }, [clearResult, clearSource]);

  /* ----------------------------- drag&drop ---------------------------- */

  const onDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepth.current += 1;
    setIsDragging(true);
  };

  const onDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepth.current -= 1;
    if (dragDepth.current <= 0) {
      dragDepth.current = 0;
      setIsDragging(false);
    }
  };

  const onDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
  };

  const onDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    dragDepth.current = 0;
    setIsDragging(false);
    const dropped = event.dataTransfer.files?.[0];
    if (dropped) void handleFile(dropped);
  };

  /* ----------------------------- derived ------------------------------ */

  const originalDuration = sourceBuffer?.duration ?? 0;
  const estimatedDuration = sourceBuffer ? originalDuration / speed : 0;

  const outRate = sourceBuffer
    ? sampleRateOption === "source"
      ? sourceBuffer.sampleRate
      : Number(sampleRateOption)
    : 44100;
  const outChannels = sourceBuffer
    ? channelOption === "source"
      ? sourceBuffer.numberOfChannels
      : channelOption === "mono"
        ? 1
        : 2
    : 2;
  const estimatedBytes = Math.ceil(estimatedDuration * outRate) * outChannels * (bitDepth / 8) + 44;

  const safeDownloadName = (() => {
    const cleaned = downloadName.trim().replace(/[/\\?%*:|"<>]/g, "-");
    if (!cleaned) return "audio.wav";
    return /\.wav$/i.test(cleaned) ? cleaned : `${cleaned}.wav`;
  })();

  /* ------------------------------- view ------------------------------- */

  return (
    <div
      className="ast-root"
      onDragEnter={onDragEnter}
      onDragLeave={onDragLeave}
      onDragOver={onDragOver}
      onDrop={onDrop}
    >
      <div className="ast-glow" aria-hidden="true" />

      <input
        ref={inputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.oga,.m4a,.aac,.flac,.aiff,.aif,.opus"
        hidden
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />

      {/* header */}
      <header className="ast-head">
        <div className="ast-head-left">
          <div className="ast-logo">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4" />
            </svg>
          </div>
          <div>
            <h1 className="ast-title">Audio Speed Studio</h1>
            <p className="ast-subtitle">
              Slow down or speed up any audio — keep the pitch natural and
              export studio-quality WAV.
            </p>
          </div>
        </div>

        <div className="ast-head-right">
          <span className="ast-pill">
            <span className="ast-dot" />
            100% on-device
          </span>
          <button
            type="button"
            className="ast-btn ast-btn-ghost"
            onClick={resetAll}
            disabled={isProcessing}
          >
            Reset
          </button>
        </div>
      </header>

      {/* alerts */}
      {error && (
        <div className="ast-alert ast-alert-error" role="alert">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 8v5M12 16.5v.01" />
          </svg>
          <span>{error}</span>
        </div>
      )}
      {notice && !error && (
        <div className="ast-alert ast-alert-success" role="status">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9" />
            <path d="m8.5 12.5 2.5 2.5 4.5-5" />
          </svg>
          <span>{notice}</span>
        </div>
      )}

      {/* upload zone */}
      {!file && (
        <div className={`ast-drop ${isDragging ? "is-drag" : ""}`}>
          <div className="ast-drop-icon">
            <IconUpload />
          </div>
          <h2>Drop your audio file here</h2>
          <p>
            or pick a file from your device — MP3, WAV, OGG, M4A, AAC, FLAC and
            more.
          </p>
          <button
            type="button"
            className="ast-btn ast-btn-primary"
            onClick={() => inputRef.current?.click()}
            disabled={isLoading}
          >
            {isLoading ? "Decoding audio…" : "Choose audio file"}
          </button>
          <span className="ast-drop-note">
            Your files never leave your device — everything is processed locally.
          </span>
        </div>
      )}

      {/* file + editor */}
      {file && sourceBuffer && (
        <>
          <section className="ast-card ast-file-card">
            <div className="ast-file-icon">
              <IconMusic />
            </div>
            <div className="ast-file-info">
              <p className="ast-file-name" title={file.name}>
                {file.name}
              </p>
              <div className="ast-file-meta">
                <span>{formatBytes(file.size)}</span>
                <i />
                <span>{formatTime(originalDuration, true)}</span>
                <i />
                <span>{sourceBuffer.numberOfChannels === 1 ? "Mono" : "Stereo"}</span>
                <i />
                <span>{(sourceBuffer.sampleRate / 1000).toFixed(1)} kHz</span>
              </div>
            </div>
            <div className="ast-file-actions">
              <button
                type="button"
                className="ast-btn ast-btn-ghost"
                onClick={() => inputRef.current?.click()}
                disabled={isProcessing || isLoading}
              >
                Replace
              </button>
              <button
                type="button"
                className="ast-btn ast-btn-ghost ast-btn-danger"
                onClick={resetAll}
                disabled={isProcessing}
              >
                Remove
              </button>
            </div>
          </section>

          {/* source player */}
          <section className="ast-card ast-player-card">
            <div className="ast-player-row">
              <button
                type="button"
                className="ast-play"
                onClick={toggleSourcePlayback}
                aria-label={sourcePlaying ? "Pause original audio" : "Play original audio"}
              >
                {sourcePlaying ? <IconPause /> : <IconPlay />}
              </button>

              <div
                className="ast-wave"
                onClick={seekSource}
                role="presentation"
                title="Click to seek"
              >
                <canvas ref={sourceCanvasRef} className="ast-canvas" />
              </div>

              <div className="ast-time">
                {formatTime(sourceTime, true)}
                <span> / {formatTime(originalDuration, true)}</span>
              </div>
            </div>

            <audio
              ref={sourceAudioRef}
              src={sourceUrl}
              preload="metadata"
              onPlay={() => setSourcePlaying(true)}
              onPause={() => setSourcePlaying(false)}
              onEnded={() => setSourcePlaying(false)}
              onTimeUpdate={(event) =>
                setSourceTime(event.currentTarget.currentTime)
              }
              style={{ display: "none" }}
            />
          </section>

          {/* controls */}
          <section className="ast-card ast-controls">
            <div className="ast-section-head">
              <h2>Playback speed</h2>
              <span className="ast-chip">{formatSpeed(speed)}×</span>
            </div>

            <div className="ast-speed-row">
              <button
                type="button"
                className="ast-step"
                onClick={() => applySpeed(speed - SPEED_STEP)}
                disabled={isProcessing || speed <= SPEED_MIN}
                aria-label="Decrease speed"
              >
                −
              </button>

              <div className="ast-speed-input">
                <input
                  type="number"
                  inputMode="decimal"
                  min={SPEED_MIN}
                  max={SPEED_MAX}
                  step={SPEED_STEP}
                  value={speedInput}
                  disabled={isProcessing}
                  onChange={(event) => setSpeedInput(event.target.value)}
                  onBlur={commitSpeedInput}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.currentTarget.blur();
                    }
                  }}
                  aria-label="Speed multiplier"
                />
                <span>×</span>
              </div>

              <button
                type="button"
                className="ast-step"
                onClick={() => applySpeed(speed + SPEED_STEP)}
                disabled={isProcessing || speed >= SPEED_MAX}
                aria-label="Increase speed"
              >
                +
              </button>
            </div>

            <input
              className="ast-range"
              type="range"
              min={SPEED_MIN}
              max={SPEED_MAX}
              step={SPEED_STEP}
              value={speed}
              disabled={isProcessing}
              onChange={(event) => applySpeed(Number(event.target.value))}
              style={rangeBackground(speed, SPEED_MIN, SPEED_MAX)}
              aria-label="Speed slider"
            />

            <div className="ast-range-labels">
              <span>{SPEED_MIN}× slower</span>
              <span>1× normal</span>
              <span>{SPEED_MAX}× faster</span>
            </div>

            <div className="ast-presets">
              {SPEED_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={speed === preset ? "is-active" : ""}
                  disabled={isProcessing}
                  onClick={() => applySpeed(preset)}
                >
                  {preset}×
                </button>
              ))}
            </div>

            <div className="ast-duration-row">
              <div className="ast-duration-box">
                <span>Original duration</span>
                <strong>{formatTime(originalDuration, true)}</strong>
              </div>
              <div className="ast-duration-arrow">→</div>
              <div className="ast-duration-box ast-duration-new">
                <span>New duration</span>
                <strong>{formatTime(estimatedDuration, true)}</strong>
              </div>
            </div>

            {/* pitch */}
            <div className="ast-toggle-row">
              <div>
                <p className="ast-toggle-title">Preserve pitch</p>
                <p className="ast-toggle-desc">
                  Time-stretch the audio so voices and instruments keep their
                  natural tone.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={preservePitch}
                aria-label="Preserve pitch"
                className={`ast-switch ${preservePitch ? "is-on" : ""}`}
                onClick={() => setPreservePitch((value) => !value)}
                disabled={isProcessing}
              >
                <span />
              </button>
            </div>

            {preservePitch ? (
              <div className="ast-subcontrol">
                <div className="ast-subcontrol-head">
                  <span>Pitch shift</span>
                  <strong>
                    {semitones > 0 ? "+" : ""}
                    {semitones} st
                  </strong>
                </div>
                <input
                  className="ast-range ast-range-sm"
                  type="range"
                  min={-12}
                  max={12}
                  step={1}
                  value={semitones}
                  disabled={isProcessing}
                  onChange={(event) => setSemitones(Number(event.target.value))}
                  style={rangeBackground(semitones, -12, 12)}
                  aria-label="Pitch shift in semitones"
                />
                <div className="ast-range-labels">
                  <span>-12 st</span>
                  <span>0</span>
                  <span>+12 st</span>
                </div>
              </div>
            ) : (
              <p className="ast-hint">
                Tape mode: the pitch rises with faster speeds and drops with
                slower ones.
              </p>
            )}

            {/* advanced */}
            <button
              type="button"
              className="ast-disclosure"
              onClick={() => setShowAdvanced((value) => !value)}
              aria-expanded={showAdvanced}
            >
              <span>Fine-tune audio</span>
              <IconChevron open={showAdvanced} />
            </button>

            {showAdvanced && (
              <div className="ast-advanced">
                <div className="ast-slider-field">
                  <div className="ast-subcontrol-head">
                    <span>Volume</span>
                    <strong>
                      {gainDb > 0 ? "+" : ""}
                      {gainDb} dB
                    </strong>
                  </div>
                  <input
                    className="ast-range ast-range-sm"
                    type="range"
                    min={GAIN_MIN}
                    max={GAIN_MAX}
                    step={1}
                    value={gainDb}
                    disabled={isProcessing}
                    onChange={(event) => setGainDb(Number(event.target.value))}
                    style={rangeBackground(gainDb, GAIN_MIN, GAIN_MAX)}
                    aria-label="Volume in decibels"
                  />
                </div>

                <div className="ast-slider-field">
                  <div className="ast-subcontrol-head">
                    <span>Fade in</span>
                    <strong>{fadeIn.toFixed(1)} s</strong>
                  </div>
                  <input
                    className="ast-range ast-range-sm"
                    type="range"
                    min={0}
                    max={FADE_MAX}
                    step={0.1}
                    value={fadeIn}
                    disabled={isProcessing}
                    onChange={(event) => setFadeIn(Number(event.target.value))}
                    style={rangeBackground(fadeIn, 0, FADE_MAX)}
                    aria-label="Fade in duration"
                  />
                </div>

                <div className="ast-slider-field">
                  <div className="ast-subcontrol-head">
                    <span>Fade out</span>
                    <strong>{fadeOut.toFixed(1)} s</strong>
                  </div>
                  <input
                    className="ast-range ast-range-sm"
                    type="range"
                    min={0}
                    max={FADE_MAX}
                    step={0.1}
                    value={fadeOut}
                    disabled={isProcessing}
                    onChange={(event) => setFadeOut(Number(event.target.value))}
                    style={rangeBackground(fadeOut, 0, FADE_MAX)}
                    aria-label="Fade out duration"
                  />
                </div>

                <div className="ast-toggle-row ast-toggle-row-compact">
                  <div>
                    <p className="ast-toggle-title">Normalize volume</p>
                    <p className="ast-toggle-desc">
                      Raise the peak level to −1 dBFS for consistent loudness.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={normalize}
                    aria-label="Normalize volume"
                    className={`ast-switch ${normalize ? "is-on" : ""}`}
                    onClick={() => setNormalize((value) => !value)}
                    disabled={isProcessing}
                  >
                    <span />
                  </button>
                </div>
              </div>
            )}

            {/* export */}
            <div className="ast-section-head ast-section-head-spaced">
              <h2>Export settings</h2>
            </div>

            <div className="ast-grid">
              <label className="ast-field">
                <span>Format</span>
                <select
                  value={bitDepth}
                  disabled={isProcessing}
                  onChange={(event) =>
                    setBitDepth(Number(event.target.value) as PcmDepth)
                  }
                >
                  <option value={16}>WAV · 16-bit PCM</option>
                  <option value={24}>WAV · 24-bit PCM</option>
                  <option value={32}>WAV · 32-bit float</option>
                </select>
              </label>

              <label className="ast-field">
                <span>Sample rate</span>
                <select
                  value={sampleRateOption}
                  disabled={isProcessing}
                  onChange={(event) =>
                    setSampleRateOption(event.target.value as SampleRateOption)
                  }
                >
                  <option value="source">
                    Original ({(sourceBuffer.sampleRate / 1000).toFixed(1)} kHz)
                  </option>
                  <option value="44100">44,100 Hz</option>
                  <option value="48000">48,000 Hz</option>
                </select>
              </label>

              <label className="ast-field">
                <span>Channels</span>
                <select
                  value={channelOption}
                  disabled={isProcessing}
                  onChange={(event) =>
                    setChannelOption(event.target.value as ChannelOption)
                  }
                >
                  <option value="source">
                    Original ({sourceBuffer.numberOfChannels === 1 ? "Mono" : "Stereo"})
                  </option>
                  <option value="mono">Mono</option>
                  <option value="stereo">Stereo</option>
                </select>
              </label>
            </div>

            <p className="ast-estimate">
              Estimated output: {formatTime(estimatedDuration, true)} ·{" "}
              {formatBytes(estimatedBytes)} · {(outRate / 1000).toFixed(1)} kHz ·{" "}
              {outChannels === 1 ? "Mono" : "Stereo"}
            </p>

            <button
              type="button"
              className="ast-btn ast-btn-primary ast-process"
              onClick={() => void processAudio()}
              disabled={isProcessing || isLoading}
            >
              {isProcessing ? "Processing audio…" : `Process at ${formatSpeed(speed)}×`}
            </button>

            {isProcessing && (
              <div className="ast-progress">
                <div className="ast-progress-track">
                  <div
                    className="ast-progress-fill"
                    style={{ width: `${Math.round(progress * 100)}%` }}
                  />
                </div>
                <div className="ast-progress-text">
                  <span>{progressLabel || "Working…"}</span>
                  <span>{Math.round(progress * 100)}%</span>
                </div>
              </div>
            )}

            <p className="ast-note">
              Tip: pitch-preserving mode uses WSOLA time-stretching, which is
              slower to compute on long files but keeps voices natural.
            </p>
          </section>

          {/* result */}
          {result && (
            <section className="ast-card ast-result">
              <div className="ast-result-head">
                <div className="ast-check">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m5 12.5 4.5 4.5L19 7" />
                  </svg>
                </div>
                <div>
                  <h2>Your audio is ready</h2>
                  <p>
                    {formatSpeed(result.speed)}× ·{" "}
                    {result.channels === 1 ? "Mono" : "Stereo"} ·{" "}
                    {(result.sampleRate / 1000).toFixed(1)} kHz ·{" "}
                    {result.bitDepth}-bit WAV
                  </p>
                </div>
              </div>

              <div className="ast-player-row ast-player-row-result">
                <button
                  type="button"
                  className="ast-play ast-play-accent"
                  onClick={toggleResultPlayback}
                  aria-label={resultPlaying ? "Pause processed audio" : "Play processed audio"}
                >
                  {resultPlaying ? <IconPause /> : <IconPlay />}
                </button>

                <div
                  className="ast-wave ast-wave-result"
                  onClick={seekResult}
                  role="presentation"
                  title="Click to seek"
                >
                  <canvas ref={resultCanvasRef} className="ast-canvas" />
                </div>

                <div className="ast-time">
                  {formatTime(resultTime, true)}
                  <span> / {formatTime(result.duration, true)}</span>
                </div>
              </div>

              {/* === THIS WAS MISSING === */}
              <audio
                ref={resultAudioRef}
                src={result.url}
                preload="metadata"
                onPlay={() => setResultPlaying(true)}
                onPause={() => setResultPlaying(false)}
                onEnded={() => setResultPlaying(false)}
                onTimeUpdate={(event) =>
                  setResultTime(event.currentTarget.currentTime)
                }
                style={{ display: "none" }}
              />

              <div className="ast-result-meta">
                <span>{formatBytes(result.size)}</span>
                <i />
                <span>{formatTime(result.duration, true)}</span>
                <i />
                <span>Rendered in {(result.elapsedMs / 1000).toFixed(1)} s</span>
              </div>

              <label className="ast-field ast-field-name">
                <span>File name</span>
                <input
                  type="text"
                  value={downloadName}
                  onChange={(event) => setDownloadName(event.target.value)}
                  spellCheck={false}
                />
              </label>

              <a
                className="ast-btn ast-btn-primary ast-download"
                href={result.url}
                download={safeDownloadName}
              >
                <IconDownload />
                Download audio
              </a>

              <p className="ast-note ast-note-center">
                WAV · {result.bitDepth}-bit ·{" "}
                {(result.sampleRate / 1000).toFixed(1)} kHz ·{" "}
                {result.channels === 1 ? "mono" : "stereo"}
              </p>
            </section>
          )}
        </>
      )}

      <footer className="ast-privacy">
        <strong>Privacy first:</strong> your audio is decoded, processed and
        encoded entirely in your browser. Nothing is uploaded to a server. Very
        large files may require a lot of device memory.
      </footer>

      {/* ------------------------------ styles ------------------------------ */}
      <style jsx>{`
        .ast-root {
          --accent: #ff5a1f;
          --accent-2: #e64a14;
          --accent-soft: #fff2ec;
          --accent-line: #ffd8c7;
          --ink: #14161b;
          --ink-soft: #3d4350;
          --muted: #6b7280;
          --line: #e9ebf1;
          --line-strong: #dfe2ea;
          --surface: #f8f9fb;
          position: relative;
          overflow: hidden;
          width: 100%;
          padding: 26px;
          border: 1px solid var(--line);
          border-radius: 24px;
          background: #ffffff;
          box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04),
            0 30px 70px -40px rgba(16, 24, 40, 0.28);
          color: var(--ink);
          font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI",
            Roboto, "Helvetica Neue", Arial, sans-serif;
          font-size: 15px;
          line-height: 1.5;
          -webkit-font-smoothing: antialiased;
        }

        .ast-glow {
          position: absolute;
          top: -180px;
          right: -140px;
          width: 460px;
          height: 460px;
          border-radius: 50%;
          background: radial-gradient(
            circle,
            rgba(255, 90, 31, 0.16) 0%,
            rgba(255, 90, 31, 0) 68%
          );
          pointer-events: none;
        }

        /* ---------------------------- header ---------------------------- */

        .ast-head {
          position: relative;
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 18px;
          margin-bottom: 20px;
        }

        .ast-head-left {
          display: flex;
          gap: 14px;
          align-items: flex-start;
        }

        .ast-logo {
          display: grid;
          place-items: center;
          width: 46px;
          height: 46px;
          flex-shrink: 0;
          border-radius: 14px;
          color: #fff;
          background: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
          box-shadow: 0 10px 22px -10px rgba(230, 74, 20, 0.8);
        }

        .ast-title {
          margin: 2px 0 4px;
          font-size: 21px;
          font-weight: 750;
          letter-spacing: -0.02em;
          color: var(--ink);
        }

        .ast-subtitle {
          margin: 0;
          max-width: 520px;
          font-size: 13.5px;
          color: var(--muted);
        }

        .ast-head-right {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-shrink: 0;
        }

        .ast-pill {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 7px 12px;
          border-radius: 999px;
          background: var(--accent-soft);
          color: #c8400f;
          font-size: 12px;
          font-weight: 650;
          white-space: nowrap;
        }

        .ast-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #ff5a1f;
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.18);
        }

        /* ---------------------------- buttons --------------------------- */

        .ast-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          padding: 11px 18px;
          border: 1px solid transparent;
          border-radius: 12px;
          font: inherit;
          font-size: 14px;
          font-weight: 650;
          line-height: 1.2;
          cursor: pointer;
          text-decoration: none;
          transition: transform 0.16s ease, box-shadow 0.16s ease,
            background 0.16s ease, border-color 0.16s ease;
          white-space: nowrap;
        }

        .ast-btn:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        .ast-btn-ghost {
          background: #fff;
          border-color: var(--line-strong);
          color: var(--ink-soft);
        }

        .ast-btn-ghost:hover:not(:disabled) {
          background: var(--surface);
          border-color: #cfd4e0;
        }

        .ast-btn-danger {
          color: #b42318;
          border-color: #f5d3cf;
        }

        .ast-btn-danger:hover:not(:disabled) {
          background: #fff5f4;
          border-color: #eeb8b1;
        }

        .ast-btn-primary {
          background: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
          color: #fff;
          box-shadow: 0 12px 26px -14px rgba(230, 74, 20, 0.9);
        }

        .ast-btn-primary:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 16px 32px -14px rgba(230, 74, 20, 0.95);
        }

        .ast-btn-primary:active:not(:disabled) {
          transform: translateY(0);
        }

        /* ----------------------------- alerts --------------------------- */

        .ast-alert {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          margin-bottom: 16px;
          padding: 12px 14px;
          border-radius: 12px;
          font-size: 13.5px;
          line-height: 1.45;
        }

        .ast-alert svg {
          flex-shrink: 0;
          margin-top: 1px;
        }

        .ast-alert-error {
          background: #fff3f2;
          color: #b42318;
          border: 1px solid #f8d7d3;
        }

        .ast-alert-success {
          background: #f1fbf4;
          color: #18743a;
          border: 1px solid #cbead6;
        }

        /* ---------------------------- dropzone -------------------------- */

        .ast-drop {
          display: flex;
          flex-direction: column;
          align-items: center;
          padding: 44px 22px;
          border: 2px dashed var(--accent-line);
          border-radius: 20px;
          background: linear-gradient(180deg, #fff9f6 0%, #ffffff 100%);
          text-align: center;
          transition: border-color 0.18s ease, background 0.18s ease,
            transform 0.18s ease;
        }

        .ast-drop.is-drag {
          border-color: var(--accent);
          background: linear-gradient(180deg, #fff1ea 0%, #fff8f5 100%);
          transform: scale(1.006);
        }

        .ast-drop-icon {
          display: grid;
          place-items: center;
          width: 62px;
          height: 62px;
          margin-bottom: 14px;
          border-radius: 20px;
          color: var(--accent);
          background: #fff;
          border: 1px solid var(--accent-line);
          box-shadow: 0 12px 24px -16px rgba(230, 74, 20, 0.55);
        }

        .ast-drop h2 {
          margin: 0 0 6px;
          font-size: 18px;
          font-weight: 700;
          letter-spacing: -0.01em;
        }

        .ast-drop p {
          margin: 0 0 18px;
          max-width: 460px;
          font-size: 13.5px;
          color: var(--muted);
        }

        .ast-drop-note {
          margin-top: 16px;
          font-size: 12px;
          color: #98a2b3;
        }

        /* ------------------------------ cards --------------------------- */

        .ast-card {
          margin-top: 16px;
          padding: 18px;
          border: 1px solid var(--line);
          border-radius: 18px;
          background: #fff;
          box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04);
        }

        .ast-file-card {
          display: flex;
          align-items: center;
          gap: 13px;
        }

        .ast-file-icon {
          display: grid;
          place-items: center;
          width: 44px;
          height: 44px;
          flex-shrink: 0;
          border-radius: 13px;
          color: var(--accent);
          background: var(--accent-soft);
        }

        .ast-file-info {
          flex: 1;
          min-width: 0;
        }

        .ast-file-name {
          margin: 0 0 4px;
          font-size: 14px;
          font-weight: 650;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .ast-file-meta {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
          font-size: 12px;
          color: var(--muted);
        }

        .ast-file-meta i,
        .ast-result-meta i {
          width: 3px;
          height: 3px;
          border-radius: 50%;
          background: #c9ced9;
        }

        .ast-file-actions {
          display: flex;
          gap: 8px;
          flex-shrink: 0;
        }

        .ast-file-actions .ast-btn {
          padding: 9px 14px;
          font-size: 13px;
        }

        /* ----------------------------- players -------------------------- */

        .ast-player-card {
          padding: 14px 16px;
        }

        .ast-player-row {
          display: flex;
          align-items: center;
          gap: 14px;
        }

        .ast-play {
          display: grid;
          place-items: center;
          width: 46px;
          height: 46px;
          flex-shrink: 0;
          border: 0;
          border-radius: 50%;
          color: #fff;
          background: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
          box-shadow: 0 12px 24px -12px rgba(230, 74, 20, 0.85);
          cursor: pointer;
          transition: transform 0.15s ease, box-shadow 0.15s ease;
        }

        .ast-play:hover {
          transform: scale(1.05);
        }

        .ast-play:active {
          transform: scale(0.98);
        }

        .ast-wave {
          position: relative;
          flex: 1;
          min-width: 0;
          height: 62px;
          padding: 4px 0;
          border-radius: 12px;
          background: #f7f8fb;
          cursor: pointer;
          overflow: hidden;
        }

        .ast-wave-result {
          background: #fff7f3;
        }

        .ast-canvas {
          display: block;
          width: 100%;
          height: 100%;
        }

        .ast-time {
          flex-shrink: 0;
          min-width: 96px;
          font-size: 12.5px;
          font-variant-numeric: tabular-nums;
          font-weight: 650;
          color: var(--ink-soft);
          text-align: right;
        }

        .ast-time span {
          font-weight: 500;
          color: var(--muted);
        }

        /* ----------------------------- controls ------------------------- */

        .ast-section-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 16px;
        }

        .ast-section-head-spaced {
          margin-top: 24px;
          margin-bottom: 14px;
        }

        .ast-section-head h2 {
          margin: 0;
          font-size: 15.5px;
          font-weight: 700;
          letter-spacing: -0.01em;
        }

        .ast-chip {
          padding: 6px 12px;
          border-radius: 10px;
          background: var(--accent-soft);
          color: #c8400f;
          font-size: 13px;
          font-weight: 750;
          font-variant-numeric: tabular-nums;
        }

        .ast-speed-row {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 12px;
          margin-bottom: 18px;
        }

        .ast-step {
          display: grid;
          place-items: center;
          width: 42px;
          height: 42px;
          border: 1px solid var(--line-strong);
          border-radius: 12px;
          background: #fff;
          color: var(--ink-soft);
          font-size: 19px;
          font-weight: 600;
          line-height: 1;
          cursor: pointer;
          transition: background 0.15s ease, border-color 0.15s ease,
            color 0.15s ease;
        }

        .ast-step:hover:not(:disabled) {
          background: var(--accent-soft);
          border-color: var(--accent-line);
          color: var(--accent-2);
        }

        .ast-step:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .ast-speed-input {
          display: flex;
          align-items: baseline;
          gap: 4px;
          padding: 6px 14px;
          border: 1px solid var(--line-strong);
          border-radius: 14px;
          background: var(--surface);
        }

        .ast-speed-input input {
          width: 78px;
          border: 0;
          background: transparent;
          color: var(--ink);
          font: inherit;
          font-size: 26px;
          font-weight: 750;
          letter-spacing: -0.02em;
          font-variant-numeric: tabular-nums;
          text-align: right;
          outline: none;
          -moz-appearance: textfield;
          appearance: textfield;
        }

        .ast-speed-input input::-webkit-outer-spin-button,
        .ast-speed-input input::-webkit-inner-spin-button {
          -webkit-appearance: none;
          margin: 0;
        }

        .ast-speed-input span {
          font-size: 18px;
          font-weight: 700;
          color: var(--muted);
        }

        /* ------------------------------ ranges -------------------------- */

        .ast-range {
          -webkit-appearance: none;
          appearance: none;
          display: block;
          width: 100%;
          height: 8px;
          margin: 0;
          border: 0;
          border-radius: 999px;
          outline: none;
          cursor: pointer;
        }

        .ast-range-sm {
          height: 6px;
        }

        .ast-range::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 22px;
          height: 22px;
          border: 3px solid var(--accent);
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 3px 10px rgba(230, 74, 20, 0.35);
          cursor: grab;
          transition: transform 0.12s ease;
        }

        .ast-range::-webkit-slider-thumb:active {
          transform: scale(1.1);
          cursor: grabbing;
        }

        .ast-range::-moz-range-thumb {
          width: 16px;
          height: 16px;
          border: 3px solid var(--accent);
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 3px 10px rgba(230, 74, 20, 0.35);
          cursor: grab;
        }

        .ast-range:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .ast-range-labels {
          display: flex;
          justify-content: space-between;
          gap: 8px;
          margin-top: 9px;
          font-size: 11.5px;
          color: #98a2b3;
        }

        .ast-presets {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 18px;
        }

        .ast-presets button {
          flex: 1;
          min-width: 58px;
          padding: 9px 8px;
          border: 1px solid var(--line-strong);
          border-radius: 10px;
          background: #fff;
          color: var(--ink-soft);
          font: inherit;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.15s ease;
        }

        .ast-presets button:hover:not(:disabled) {
          border-color: var(--accent-line);
          background: #fffaf7;
        }

        .ast-presets button.is-active {
          border-color: var(--accent);
          background: var(--accent-soft);
          color: #c8400f;
          font-weight: 750;
        }

        .ast-presets button:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        /* ---------------------------- duration -------------------------- */

        .ast-duration-row {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-top: 22px;
        }

        .ast-duration-box {
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 5px;
          padding: 13px 15px;
          border-radius: 13px;
          background: var(--surface);
        }

        .ast-duration-box span {
          font-size: 11.5px;
          font-weight: 600;
          letter-spacing: 0.02em;
          text-transform: uppercase;
          color: #98a2b3;
        }

        .ast-duration-box strong {
          font-size: 18px;
          font-weight: 750;
          font-variant-numeric: tabular-nums;
        }

        .ast-duration-new {
          background: var(--accent-soft);
        }

        .ast-duration-new strong {
          color: #c8400f;
        }

        .ast-duration-arrow {
          color: #c9ced9;
          font-size: 18px;
        }

        /* ----------------------------- toggles -------------------------- */

        .ast-toggle-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 18px;
          margin-top: 22px;
          padding-top: 20px;
          border-top: 1px solid var(--line);
        }

        .ast-toggle-row-compact {
          margin-top: 16px;
          padding-top: 16px;
        }

        .ast-toggle-title {
          margin: 0 0 3px;
          font-size: 14px;
          font-weight: 650;
        }

        .ast-toggle-desc {
          margin: 0;
          max-width: 420px;
          font-size: 12.5px;
          color: var(--muted);
        }

        .ast-switch {
          position: relative;
          width: 48px;
          height: 28px;
          flex-shrink: 0;
          padding: 0;
          border: 0;
          border-radius: 999px;
          background: #e3e6ee;
          cursor: pointer;
          transition: background 0.2s ease;
        }

        .ast-switch span {
          position: absolute;
          top: 3px;
          left: 3px;
          width: 22px;
          height: 22px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 2px 6px rgba(16, 24, 40, 0.22);
          transition: transform 0.2s cubic-bezier(0.2, 0.9, 0.3, 1.2);
        }

        .ast-switch.is-on {
          background: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
        }

        .ast-switch.is-on span {
          transform: translateX(20px);
        }

        .ast-switch:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        /* --------------------------- subcontrols ------------------------ */

        .ast-subcontrol {
          margin-top: 16px;
          padding: 14px 16px;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: #fcfcfd;
        }

        .ast-subcontrol-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 10px;
        }

        .ast-subcontrol-head span {
          font-size: 13px;
          font-weight: 600;
          color: var(--ink-soft);
        }

        .ast-subcontrol-head strong {
          font-size: 13px;
          font-weight: 750;
          color: #c8400f;
          font-variant-numeric: tabular-nums;
        }

        .ast-hint {
          margin: 14px 0 0;
          padding: 11px 14px;
          border-radius: 12px;
          background: #f7f8fb;
          color: var(--muted);
          font-size: 12.5px;
        }

        /* --------------------------- disclosure ------------------------- */

        .ast-disclosure {
          display: flex;
          align-items: center;
          justify-content: space-between;
          width: 100%;
          margin-top: 22px;
          padding: 13px 16px;
          border: 1px solid var(--line-strong);
          border-radius: 13px;
          background: #fff;
          color: var(--ink-soft);
          font: inherit;
          font-size: 13.5px;
          font-weight: 650;
          cursor: pointer;
          transition: background 0.15s ease, border-color 0.15s ease;
        }

        .ast-disclosure:hover {
          background: var(--surface);
          border-color: #cfd4e0;
        }

        .ast-advanced {
          margin-top: 14px;
          padding: 16px;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: #fcfcfd;
        }

        .ast-slider-field + .ast-slider-field {
          margin-top: 16px;
        }

        /* ----------------------------- fields --------------------------- */

        .ast-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
        }

        .ast-field {
          display: flex;
          flex-direction: column;
          gap: 7px;
          min-width: 0;
        }

        .ast-field > span {
          font-size: 11.5px;
          font-weight: 650;
          letter-spacing: 0.02em;
          text-transform: uppercase;
          color: #98a2b3;
        }

        .ast-field select,
        .ast-field input {
          width: 100%;
          padding: 11px 36px 11px 13px;
          border: 1px solid var(--line-strong);
          border-radius: 11px;
          background-color: #fff;
          color: var(--ink);
          font: inherit;
          font-size: 13.5px;
          font-weight: 550;
          outline: none;
          cursor: pointer;
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }

        .ast-field input {
          padding-right: 13px;
          cursor: text;
        }

        .ast-field select {
          -webkit-appearance: none;
          appearance: none;
          background-image: url("data:image/svg+xml;charset=utf-8,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%236b7280' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
          background-repeat: no-repeat;
          background-position: right 11px center;
        }

        .ast-field select:focus,
        .ast-field input:focus {
          border-color: var(--accent);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.16);
        }

        .ast-field select:disabled,
        .ast-field input:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .ast-field-name {
          margin-top: 16px;
        }

        .ast-estimate {
          margin: 14px 0 0;
          font-size: 12.5px;
          color: var(--muted);
        }

        /* ---------------------------- progress -------------------------- */

        .ast-process {
          width: 100%;
          margin-top: 20px;
          padding: 15px 20px;
          font-size: 15px;
        }

        .ast-progress {
          margin-top: 14px;
        }

        .ast-progress-track {
          height: 8px;
          border-radius: 999px;
          background: #eff1f6;
          overflow: hidden;
        }

        .ast-progress-fill {
          height: 100%;
          border-radius: 999px;
          background: linear-gradient(90deg, #ff5a1f 0%, #e64a14 100%);
          transition: width 0.2s ease;
        }

        .ast-progress-text {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          margin-top: 8px;
          font-size: 12px;
          color: var(--muted);
          font-variant-numeric: tabular-nums;
        }

        .ast-note {
          margin: 14px 0 0;
          font-size: 12px;
          line-height: 1.6;
          color: #98a2b3;
        }

        .ast-note-center {
          text-align: center;
        }

        /* ----------------------------- result --------------------------- */

        .ast-result {
          border-color: #d8f0e0;
          background: linear-gradient(180deg, #f7fdf9 0%, #ffffff 60%);
        }

        .ast-result-head {
          display: flex;
          align-items: center;
          gap: 13px;
          margin-bottom: 16px;
        }

        .ast-check {
          display: grid;
          place-items: center;
          width: 44px;
          height: 44px;
          flex-shrink: 0;
          border-radius: 14px;
          color: #18743a;
          background: #dcf5e5;
        }

        .ast-result-head h2 {
          margin: 0 0 3px;
          font-size: 16.5px;
          font-weight: 750;
          letter-spacing: -0.01em;
        }

        .ast-result-head p {
          margin: 0;
          font-size: 12.5px;
          color: var(--muted);
        }

        .ast-player-row-result {
          padding: 12px;
          border: 1px solid #e2f2e8;
          border-radius: 14px;
          background: #fff;
        }

        .ast-result-meta {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 12px;
          font-size: 12px;
          color: var(--muted);
        }

        .ast-download {
          width: 100%;
          margin-top: 14px;
          padding: 15px 20px;
          font-size: 15px;
        }

        /* ----------------------------- privacy -------------------------- */

        .ast-privacy {
          margin-top: 20px;
          padding: 14px 16px;
          border-radius: 13px;
          background: var(--surface);
          color: var(--muted);
          font-size: 12.5px;
          line-height: 1.6;
        }

        .ast-privacy strong {
          color: var(--ink-soft);
        }

        /* ---------------------------- responsive ------------------------ */

        @media (max-width: 720px) {
          .ast-root {
            padding: 18px;
            border-radius: 18px;
          }

          .ast-head {
            flex-direction: column;
            align-items: stretch;
          }

          .ast-head-right {
            justify-content: space-between;
          }

          .ast-title {
            font-size: 19px;
          }

          .ast-grid {
            grid-template-columns: 1fr;
          }

          .ast-duration-row {
            flex-direction: column;
            align-items: stretch;
          }

          .ast-duration-arrow {
            text-align: center;
            transform: rotate(90deg);
          }

          .ast-file-card {
            flex-wrap: wrap;
          }

          .ast-file-actions {
            width: 100%;
          }

          .ast-file-actions .ast-btn {
            flex: 1;
          }

          .ast-player-row {
            flex-wrap: wrap;
          }

          .ast-wave {
            order: 3;
            flex-basis: 100%;
          }

          .ast-time {
            margin-left: auto;
          }

          .ast-presets button {
            min-width: 46px;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .ast-btn,
          .ast-play,
          .ast-step,
          .ast-switch span,
          .ast-drop,
          .ast-range::-webkit-slider-thumb {
            transition: none;
          }
        }
      `}</style>
    </div>
  );
}