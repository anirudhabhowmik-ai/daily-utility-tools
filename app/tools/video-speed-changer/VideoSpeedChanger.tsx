"use client";

import { useEffect, useMemo, useRef, useState } from "react";
// Type-only import: erased at build time, so Turbopack/webpack never try to
// bundle the FFmpeg web worker. The class itself is loaded at runtime from
// /public/ffmpeg (see FFMPEG_MODULE_URL below).
import type { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";

/* -------------------------------------------------------------------------- */
/*  Config                                                                     */
/* -------------------------------------------------------------------------- */

const MAX_FILE_SIZE = 250 * 1024 * 1024;
const MIN_SPEED = 0.25;
const MAX_SPEED = 8;
const SPEED_STEP = 0.05;
const MAX_RESULTS = 4;
const MIN_TRIM_GAP = 0.5;

// Optional: a local copy of the @ffmpeg/ffmpeg ES module in /public/ffmpeg.
// If it is not there, the CDN copies below are used automatically, so no
// manual setup is required.
const LOCAL_MODULE_URL = "/ffmpeg/index.js";

const FFMPEG_PACKAGE_SOURCES = [
  "https://unpkg.com/@ffmpeg/ffmpeg@0.12.15/dist/esm",
  "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.15/dist/esm",
];

// FFmpeg runs inside a module worker, which needs the ESM build of the core
// (dist/esm, not dist/umd). Tried in order. For best reliability you can
// self-host ffmpeg-core.js + ffmpeg-core.wasm and put your own URL first.
const CORE_SOURCES = [
  "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm",
  "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm",
];

const VIDEO_EXTENSIONS = /\.(mp4|m4v|mov|webm|mkv|avi|wmv|flv|3gp|mpg|mpeg|ogv|ts|mts|m2ts)$/i;

const SPEED_PRESETS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4, 8];

const RESOLUTIONS = [
  { value: "original", label: "Original", hint: "Keep source size" },
  { value: "1080", label: "1080p", hint: "Full HD" },
  { value: "720", label: "720p", hint: "HD" },
  { value: "480", label: "480p", hint: "Small file" },
  { value: "360", label: "360p", hint: "Smallest" },
] as const;

const FRAME_RATES = [
  { value: "original", label: "Original" },
  { value: "24", label: "24 fps" },
  { value: "30", label: "30 fps" },
  { value: "60", label: "60 fps" },
] as const;

const QUALITIES = {
  fast: {
    label: "Fast",
    hint: "Quickest export, larger file",
    preset: "ultrafast",
    crf: 28,
  },
  balanced: {
    label: "Balanced",
    hint: "Good quality, reasonable speed",
    preset: "superfast",
    crf: 23,
  },
  high: {
    label: "High quality",
    hint: "Best picture, slower export",
    preset: "veryfast",
    crf: 19,
  },
} as const;

type ResolutionValue = (typeof RESOLUTIONS)[number]["value"];
type FrameRateValue = (typeof FRAME_RATES)[number]["value"];
type QualityKey = keyof typeof QUALITIES;
type AudioMode = "keep" | "mute";
type TabKey = "speed" | "trim" | "output";

type ResultItem = {
  id: string;
  url: string;
  size: number;
  speed: number;
  duration: number;
  filename: string;
  summary: string;
  sourceDuration: number;
  measured?: number;
};

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                    */
/* -------------------------------------------------------------------------- */

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

const roundSpeed = (value: number) =>
  Number(clamp(value, MIN_SPEED, MAX_SPEED).toFixed(2));

const formatSpeed = (value: number) => `${Number(value.toFixed(2))}×`;

const formatTime = (seconds: number) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";

  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }

  return `${minutes}:${String(secs).padStart(2, "0")}`;
};

const formatBytes = (bytes: number) => {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

/**
 * ffmpeg's `atempo` filter only accepts values between 0.5 and 2.0 in older
 * builds, so anything outside that range is chained: 4× = atempo=2,atempo=2.
 * `atempo` changes tempo WITHOUT changing pitch, so voices stay natural.
 */
const buildAtempoChain = (speed: number) => {
  const parts: string[] = [];
  let remaining = speed;

  while (remaining > 2) {
    parts.push("atempo=2.0");
    remaining /= 2;
  }

  while (remaining < 0.5) {
    parts.push("atempo=0.5");
    remaining /= 0.5;
  }

  parts.push(`atempo=${remaining.toFixed(4)}`);

  return parts.join(",");
};

const isVideoFile = (file: File) =>
  file.type.startsWith("video/") || VIDEO_EXTENSIONS.test(file.name);

const speedMood = (speed: number) => {
  if (speed < 1) return "Slow motion";
  if (speed === 1) return "Original speed";
  if (speed <= 2) return "Fast forward";
  return "Time-lapse";
};

const applyRate = (video: HTMLVideoElement | null, rate: number) => {
  if (!video) return;

  try {
    video.defaultPlaybackRate = rate;
    video.playbackRate = rate;
  } catch {
    // Some browsers limit the supported playback-rate range.
  }
};

type FFmpegModule = typeof import("@ffmpeg/ffmpeg");

type FFmpegRuntime = {
  FFmpegClass: FFmpegModule["FFmpeg"];
  classWorkerURL?: string;
};

// The URL is passed as a variable and the import is marked as ignored so that
// Turbopack/webpack leave it alone and the browser loads it natively.
const importModule = (url: string) =>
  import(/* webpackIgnore: true */ /* turbopackIgnore: true */ url) as Promise<FFmpegModule>;

let runtimePromise: Promise<FFmpegRuntime> | null = null;

/**
 * Loads the FFmpeg class without bundling it:
 *  1. from /public/ffmpeg if the files were copied there, otherwise
 *  2. from a CDN, with the worker rebuilt as a same-origin blob (browsers do
 *     not allow a Worker to be created straight from a cross-origin URL).
 */
const loadFFmpegRuntime = (): Promise<FFmpegRuntime> => {
  if (!runtimePromise) {
    runtimePromise = (async (): Promise<FFmpegRuntime> => {
      try {
        const head = await fetch(LOCAL_MODULE_URL, { method: "HEAD", cache: "no-store" });
        const type = head.headers.get("content-type") || "";

        if (head.ok && /javascript|ecmascript/i.test(type)) {
          const local = await importModule(LOCAL_MODULE_URL);
          return { FFmpegClass: local.FFmpeg };
        }
      } catch {
        // No local copy, fall through to the CDN.
      }

      let lastError: unknown;

      for (const base of FFMPEG_PACKAGE_SOURCES) {
        try {
          const response = await fetch(`${base}/worker.js`);
          if (!response.ok) throw new Error(`worker.js: HTTP ${response.status}`);

          const source = (await response.text()).replace(
            /from\s+(["'])\.\/([^"']+)\1/g,
            (_match, quote: string, file: string) => `from ${quote}${base}/${file}${quote}`
          );

          const classWorkerURL = URL.createObjectURL(
            new Blob([source], { type: "text/javascript" })
          );

          const remote = await importModule(`${base}/index.js`);

          return { FFmpegClass: remote.FFmpeg, classWorkerURL };
        } catch (error) {
          lastError = error;
          console.warn(`Could not load FFmpeg from ${base}`, error);
        }
      }

      throw lastError instanceof Error
        ? lastError
        : new Error("Could not load the FFmpeg library.");
    })().catch((error) => {
      runtimePromise = null;
      throw error;
    });
  }

  return runtimePromise;
};

/* -------------------------------------------------------------------------- */
/*  Component                                                                  */
/* -------------------------------------------------------------------------- */

export default function VideoSpeedChanger() {
  const ffmpegRef = useRef<FFmpeg | null>(null);
  const loadingInstanceRef = useRef<FFmpeg | null>(null);
  const originalUrlRef = useRef<string | null>(null);
  const resultsRef = useRef<ResultItem[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const originalVideoRef = useRef<HTMLVideoElement>(null);
  const resultVideoRef = useRef<HTMLVideoElement>(null);
  const previewRateRef = useRef(1);
  const hasAudioRef = useRef(false);
  const logsRef = useRef<string[]>([]);
  const cancelledRef = useRef(false);
  const startedAtRef = useRef(0);

  const [file, setFile] = useState<File | null>(null);
  const [originalUrl, setOriginalUrl] = useState("");
  const [results, setResults] = useState<ResultItem[]>([]);
  const [selectedResultId, setSelectedResultId] = useState("");

  const [speed, setSpeed] = useState(1.5);
  const [audioMode, setAudioMode] = useState<AudioMode>("keep");
  const [resolution, setResolution] = useState<ResolutionValue>("original");
  const [frameRate, setFrameRate] = useState<FrameRateValue>("original");
  const [quality, setQuality] = useState<QualityKey>("balanced");

  const [trimEnabled, setTrimEnabled] = useState(false);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);

  const [activeTab, setActiveTab] = useState<TabKey>("speed");
  const [previewing, setPreviewing] = useState(true);
  const [dragging, setDragging] = useState(false);

  const [loadingFFmpeg, setLoadingFFmpeg] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [eta, setEta] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [errorDetails, setErrorDetails] = useState("");
  const [previewWarning, setPreviewWarning] = useState("");

  const [duration, setDuration] = useState(0);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });

  const busy = processing || loadingFFmpeg;

  /* ------------------------------ cleanup -------------------------------- */

  useEffect(() => {
    return () => {
      if (originalUrlRef.current) URL.revokeObjectURL(originalUrlRef.current);
      resultsRef.current.forEach((item) => URL.revokeObjectURL(item.url));
      loadingInstanceRef.current?.terminate();
      ffmpegRef.current?.terminate();
    };
  }, []);

  /* ---------------------- live preview playback rate --------------------- */

  useEffect(() => {
    applyRate(originalVideoRef.current, previewing ? speed : 1);
  }, [previewing, speed, originalUrl]);

  previewRateRef.current = previewing ? speed : 1;

  /* ------------------------------ derived -------------------------------- */

  const effectiveDuration = useMemo(() => {
    if (duration <= 0) return 0;
    if (trimEnabled) return Math.max(0, trimEnd - trimStart);
    return duration;
  }, [duration, trimEnabled, trimStart, trimEnd]);

  const estimatedDuration = effectiveDuration > 0 ? effectiveDuration / speed : 0;

  const hasChanges =
    speed !== 1 ||
    trimEnabled ||
    resolution !== "original" ||
    frameRate !== "original" ||
    audioMode === "mute";

  const speedPercent =
    ((speed - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)) * 100;

  const selectedResult = results.find((item) => item.id === selectedResultId);

  const resolutionLabel =
    resolution === "original"
      ? dimensions.width
        ? `${dimensions.width}×${dimensions.height}`
        : "Original size"
      : `${resolution}p`;

  /* ----------------------------- results ---------------------------------- */

  const commitResults = (next: ResultItem[]) => {
    resultsRef.current = next;
    setResults(next);
  };

  const clearResults = () => {
    resultsRef.current.forEach((item) => URL.revokeObjectURL(item.url));
    commitResults([]);
    setSelectedResultId("");
  };

  const removeResult = (id: string) => {
    const target = resultsRef.current.find((item) => item.id === id);
    if (target) URL.revokeObjectURL(target.url);

    const next = resultsRef.current.filter((item) => item.id !== id);
    commitResults(next);

    if (selectedResultId === id) {
      setSelectedResultId(next[0]?.id ?? "");
    }
  };

  const downloadResult = (item: ResultItem) => {
    const link = document.createElement("a");
    link.href = item.url;
    link.download = item.filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  /* ------------------------------ file input ------------------------------ */

  const openFilePicker = () => {
    if (busy) return;
    fileInputRef.current?.click();
  };

  const handleFileChange = (selectedFile?: File | null) => {
    if (!selectedFile) return;

    setError("");
    setErrorDetails("");
    setStatus("");
    setPreviewWarning("");

    if (!isVideoFile(selectedFile)) {
      setError("This file type is not supported. Please choose a video file such as MP4, MOV, WebM or MKV.");
      return;
    }

    if (selectedFile.size > MAX_FILE_SIZE) {
      setError(
        `This file is ${formatBytes(selectedFile.size)}. The maximum supported size is ${formatBytes(MAX_FILE_SIZE)}.`
      );
      return;
    }

    clearResults();
    setProgress(0);
    setPreviewing(true);

    if (originalUrlRef.current) {
      URL.revokeObjectURL(originalUrlRef.current);
    }

    const url = URL.createObjectURL(selectedFile);
    originalUrlRef.current = url;

    setOriginalUrl(url);
    setFile(selectedFile);
    setDuration(0);
    setDimensions({ width: 0, height: 0 });
    setTrimEnabled(false);
    setTrimStart(0);
    setTrimEnd(0);
    setStatus("Video loaded. Choose a speed and export when you are ready.");
  };

  const onInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    handleFileChange(event.target.files?.[0]);
    // Allows choosing the same file again later.
    event.target.value = "";
  };

  const onDrop = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
    if (busy) return;
    handleFileChange(event.dataTransfer.files?.[0]);
  };

  const onDragOver = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    if (!busy) setDragging(true);
  };

  const onDragLeave = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDragging(false);
  };

  /* ------------------------------ FFmpeg ---------------------------------- */

  const loadFFmpeg = async () => {
    if (ffmpegRef.current?.loaded) return ffmpegRef.current;

    setLoadingFFmpeg(true);
    setStatus("Loading the video engine. This only happens once per visit.");

    try {
      let runtime: FFmpegRuntime;

      try {
        runtime = await loadFFmpegRuntime();
      } catch (runtimeError) {
        console.error(runtimeError);
        throw new Error(
          "The video engine library could not be loaded. Check your internet connection and try again."
        );
      }

      const { FFmpegClass, classWorkerURL } = runtime;

      for (const baseURL of CORE_SOURCES) {
        if (cancelledRef.current) throw new Error("cancelled");

        if (cancelledRef.current) throw new Error("cancelled");

        const ffmpeg = new FFmpegClass();
        loadingInstanceRef.current = ffmpeg;

        ffmpeg.on("log", ({ message }) => {
          logsRef.current.push(message);
          if (logsRef.current.length > 500) logsRef.current.shift();
          if (/Stream #\d+:\d+.*Audio:/.test(message)) hasAudioRef.current = true;
        });

        ffmpeg.on("progress", ({ progress: value }) => {
          if (!Number.isFinite(value) || value < 0) return;

          const percent = clamp(Math.round(value * 100), 1, 99);
          setProgress(percent);

          if (startedAtRef.current && percent >= 3) {
            const elapsed = (Date.now() - startedAtRef.current) / 1000;
            const remaining = elapsed / (percent / 100) - elapsed;
            setEta(formatTime(remaining));
          }
        });

        try {
          const coreURL = await toBlobURL(`${baseURL}/ffmpeg-core.js`, "text/javascript");
          const wasmURL = await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, "application/wasm");

          await ffmpeg.load({ coreURL, wasmURL, classWorkerURL });

          if (cancelledRef.current) {
            ffmpeg.terminate();
            throw new Error("cancelled");
          }

          ffmpegRef.current = ffmpeg;
          return ffmpeg;
        } catch (loadError) {
          ffmpeg.terminate();
          if (cancelledRef.current) throw new Error("cancelled");
          console.warn(`FFmpeg core failed to load from ${baseURL}`, loadError);
        }
      }

      throw new Error(
        "The video engine could not be loaded. Check your internet connection and try again."
      );
    } finally {
      loadingInstanceRef.current = null;
      setLoadingFFmpeg(false);
    }
  };

  const cancelProcessing = () => {
    cancelledRef.current = true;

    loadingInstanceRef.current?.terminate();
    ffmpegRef.current?.terminate();
    ffmpegRef.current = null;

    setProcessing(false);
    setLoadingFFmpeg(false);
    setProgress(0);
    setEta("");
    setError("");
    setErrorDetails("");
    setStatus("Export cancelled. Your original video is untouched.");
  };

  const processVideo = async () => {
    if (!file) {
      setError("Please upload a video first.");
      return;
    }

    if (trimEnabled && trimEnd - trimStart < MIN_TRIM_GAP) {
      setError("The trimmed section is too short. Move the start and end points further apart.");
      return;
    }

    cancelledRef.current = false;
    logsRef.current = [];

    setError("");
    setErrorDetails("");
    setStatus("");
    setProgress(0);
    setEta("");
    setProcessing(true);

    let inputName = "";
    let outputName = "";

    try {
      const ffmpeg = await loadFFmpeg();

      const stamp = Date.now();
      inputName = `input-${stamp}.${(file.name.split(".").pop() || "mp4").replace(/[^a-z0-9]/gi, "") || "mp4"}`;
      outputName = `output-${stamp}.mp4`;

      setStatus("Preparing your video...");
      setProgress(1);

      await ffmpeg.writeFile(inputName, await fetchFile(file));

      if (cancelledRef.current) return;

      const includeAudio = audioMode === "keep";

      const speedValue = roundSpeed(speed);
      const settings = QUALITIES[quality];

      /* Video filter chain. */
      const videoFilters = [`setpts=PTS/${speedValue}`];

      if (frameRate !== "original") {
        videoFilters.push(`fps=${frameRate}`);
      }

      if (resolution !== "original") {
        // Never upscale; width is kept even so H.264 stays happy.
        videoFilters.push(`scale=-2:min(${resolution}\\,ih)`);
      } else {
        // H.264 + yuv420p needs even dimensions.
        videoFilters.push("scale=trunc(iw/2)*2:trunc(ih/2)*2");
      }

      /* Build the full command. */
      const args: string[] = [];

      if (trimEnabled) {
        args.push("-ss", trimStart.toFixed(2), "-t", (trimEnd - trimStart).toFixed(2));
      }

      args.push("-i", inputName, "-map", "0:v:0");

      // The trailing "?" makes the audio map optional, so silent videos still work.
      if (includeAudio) args.push("-map", "0:a:0?");

      args.push("-vf", videoFilters.join(","));

      if (includeAudio) {
        args.push("-af", buildAtempoChain(speedValue));
      } else {
        args.push("-an");
      }

      args.push(
        "-c:v", "libx264",
        "-preset", settings.preset,
        "-crf", String(settings.crf),
        "-pix_fmt", "yuv420p"
      );

      if (includeAudio) {
        args.push("-c:a", "aac", "-b:a", "128k");
      }

      args.push("-max_muxing_queue_size", "1024", "-movflags", "+faststart", outputName);

      setStatus(`Exporting at ${formatSpeed(speedValue)}...`);
      logsRef.current = [];
      hasAudioRef.current = false;
      startedAtRef.current = Date.now();

      const exitCode = await ffmpeg.exec(args);

      if (cancelledRef.current) return;

      if (exitCode !== 0) {
        throw new Error(
          "FFmpeg could not process this video. The format or codec may not be supported."
        );
      }

      const hasAudio = hasAudioRef.current;

      const data = await ffmpeg.readFile(outputName);

      if (typeof data === "string") {
        throw new Error("Unexpected output format. Please try another video.");
      }

      // Copy into a fresh ArrayBuffer for Blob compatibility.
      const outputBuffer = new ArrayBuffer(data.byteLength);
      new Uint8Array(outputBuffer).set(data);

      const blob = new Blob([outputBuffer], { type: "video/mp4" });
      const url = URL.createObjectURL(blob);

      const baseName = file.name.replace(/\.[^/.]+$/, "");
      const id = `${stamp}`;

      const item: ResultItem = {
        id,
        url,
        size: blob.size,
        speed: speedValue,
        duration: effectiveDuration > 0 ? effectiveDuration / speedValue : 0,
        sourceDuration: effectiveDuration,
        filename: `${baseName}-${speedValue}x.mp4`,
        summary: [
          formatSpeed(speedValue),
          resolution === "original" ? "original size" : `${resolution}p`,
          includeAudio && hasAudio ? "with audio" : "no audio",
        ].join(", "),
      };

      const next = [item, ...resultsRef.current];
      const removed = next.splice(MAX_RESULTS);
      removed.forEach((old) => URL.revokeObjectURL(old.url));

      commitResults(next);
      setSelectedResultId(id);
      setProgress(100);
      setEta("");

      if (audioMode === "keep" && !hasAudio) {
        setStatus("Your video is ready. This file has no audio track, so the export is video only.");
      } else {
        setStatus("Your video is ready to download.");
      }
    } catch (err) {
      if (cancelledRef.current) return;

      console.error(err);

      const tail = logsRef.current.slice(-12).join("\n").trim();

      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while processing the video."
      );
      setErrorDetails(tail);
      setStatus("");
      setProgress(0);

      // A crashed WASM instance can be left in a bad state, so start fresh next time.
      ffmpegRef.current?.terminate();
      ffmpegRef.current = null;
    } finally {
      const ffmpeg = ffmpegRef.current;

      if (ffmpeg && !cancelledRef.current) {
        for (const name of [inputName, outputName]) {
          if (!name) continue;
          try {
            await ffmpeg.deleteFile(name);
          } catch {
            // Temporary file may already have been removed.
          }
        }
      }

      startedAtRef.current = 0;
      setProcessing(false);
    }
  };

  /* ------------------------------ actions --------------------------------- */

  const resetTool = () => {
    if (busy) return;

    if (originalUrlRef.current) {
      URL.revokeObjectURL(originalUrlRef.current);
      originalUrlRef.current = null;
    }

    clearResults();

    setFile(null);
    setOriginalUrl("");
    setSpeed(1.5);
    setAudioMode("keep");
    setResolution("original");
    setFrameRate("original");
    setQuality("balanced");
    setTrimEnabled(false);
    setTrimStart(0);
    setTrimEnd(0);
    setActiveTab("speed");
    setPreviewing(true);
    setDuration(0);
    setDimensions({ width: 0, height: 0 });
    setProgress(0);
    setEta("");
    setError("");
    setErrorDetails("");
    setStatus("");
    setPreviewWarning("");
  };

  const playBoth = () => {
    const original = originalVideoRef.current;
    const result = resultVideoRef.current;
    if (!original || !result) return;

    previewRateRef.current = 1;
    setPreviewing(false);

    applyRate(original, 1);
    applyRate(result, 1);

    original.currentTime = trimEnabled ? trimStart : 0;
    result.currentTime = 0;

    void original.play().catch(() => {});
    void result.play().catch(() => {});
  };

  const changeSpeedBy = (delta: number) => setSpeed((current) => roundSpeed(current + delta));

  const onTrimStartChange = (value: number) => {
    setTrimStart(clamp(value, 0, Math.max(0, trimEnd - MIN_TRIM_GAP)));
  };

  const onTrimEndChange = (value: number) => {
    setTrimEnd(clamp(value, Math.min(duration, trimStart + MIN_TRIM_GAP), duration));
  };

  const onMetadata = (event: React.SyntheticEvent<HTMLVideoElement>) => {
    const video = event.currentTarget;

    if (Number.isFinite(video.duration)) {
      setDuration(video.duration);
      setTrimStart(0);
      setTrimEnd(video.duration);
    }

    setDimensions({ width: video.videoWidth, height: video.videoHeight });
    setPreviewWarning("");

    applyRate(video, previewRateRef.current);
  };

  /* -------------------------------- UI ------------------------------------ */

  const tabs: { key: TabKey; label: string }[] = [
    { key: "speed", label: "Speed" },
    { key: "trim", label: "Trim" },
    { key: "output", label: "Output" },
  ];

  return (
    <div className="vsc">
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,.mkv,.mov,.avi,.ts,.mts,.m2ts"
        hidden
        onChange={onInputChange}
      />

      <div className="card">
        {/* ------------------------------ header ----------------------------- */}
        <header className="head">
          <div className="head-text">
            <span className="badge">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 2 4 6v6c0 5 3.4 8.7 8 10 4.6-1.3 8-5 8-10V6l-8-4Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                <path d="m9 12 2 2 4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              Private, runs in your browser
            </span>
            <h2>Video Speed Changer</h2>
            <p>
              Speed up or slow down any video, trim it, resize it and export a
              clean MP4. No upload, no watermark.
            </p>
          </div>

          <button type="button" className="btn-ghost" onClick={resetTool} disabled={busy || !file}>
            Start over
          </button>
        </header>

        {/* ----------------------------- dropzone ---------------------------- */}
        {!file && (
          <div
            className={`dropzone ${dragging ? "is-dragging" : ""}`}
            role="button"
            tabIndex={0}
            onClick={openFilePicker}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                openFilePicker();
              }
            }}
            onDrop={onDrop}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            aria-label="Choose a video file"
          >
            <span className="drop-icon">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 16V4m0 0L7 9m5-5 5 5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
            </span>
            <strong>{dragging ? "Drop your video here" : "Drag a video here, or click to browse"}</strong>
            <span className="drop-sub">MP4, MOV, WebM, MKV and more, up to {formatBytes(MAX_FILE_SIZE)}</span>
          </div>
        )}

        {file && (
          <>
            {/* ----------------------------- file bar ------------------------- */}
            <div className="filebar">
              <div className="file-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" />
                </svg>
              </div>

              <div className="file-meta">
                <strong title={file.name}>{file.name}</strong>
                <span>
                  {formatBytes(file.size)}
                  {duration > 0 && `, ${formatTime(duration)} long`}
                  {dimensions.width > 0 && `, ${dimensions.width}×${dimensions.height}`}
                </span>
              </div>

              <button type="button" className="btn-ghost" onClick={openFilePicker} disabled={busy}>
                Change video
              </button>
            </div>

            {/* ---------------------------- previews -------------------------- */}
            <div className={`players ${selectedResult ? "two" : ""}`}>
              <div className="player">
                <div className="player-head">
                  <h3>Original</h3>
                  <button
                    type="button"
                    className={`chip ${previewing ? "chip-on" : ""}`}
                    onClick={() => setPreviewing((value) => !value)}
                    aria-pressed={previewing}
                  >
                    {previewing ? `Previewing at ${formatSpeed(speed)}` : `Preview at ${formatSpeed(speed)}`}
                  </button>
                </div>

                <div className="stage">
                  <video
                    ref={originalVideoRef}
                    src={originalUrl}
                    controls
                    playsInline
                    onLoadedMetadata={onMetadata}
                    onPlay={(event) => applyRate(event.currentTarget, previewRateRef.current)}
                    onError={() =>
                      setPreviewWarning(
                        "Your browser cannot preview this format, but it can often still be converted."
                      )
                    }
                  />
                  {previewing && <span className="speed-badge">Playing at {formatSpeed(speed)}</span>}
                </div>

                {previewWarning && <p className="note-warn">{previewWarning}</p>}
              </div>

              {selectedResult && (
                <div className="player">
                  <div className="player-head">
                    <h3>Result</h3>
                    <button type="button" className="chip" onClick={playBoth}>
                      Play both from start
                    </button>
                  </div>
                  <div className="stage">
                    <video
                      key={selectedResult.id}
                      ref={resultVideoRef}
                      src={selectedResult.url}
                      controls
                      playsInline
                      onLoadedMetadata={(event) => {
                        const measured = event.currentTarget.duration;
                        if (!Number.isFinite(measured)) return;

                        const id = selectedResult.id;
                        commitResults(
                          resultsRef.current.map((item) =>
                            item.id === id ? { ...item, measured } : item
                          )
                        );
                      }}
                    />
                    <span className="speed-badge">Exported at {formatSpeed(selectedResult.speed)}</span>
                  </div>
                </div>
              )}
            </div>

            {/* ----------------------------- settings ------------------------- */}
            <section className="panel" aria-label="Export settings">
              <div className="tabs" role="tablist">
                {tabs.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === tab.key}
                    className={`tab ${activeTab === tab.key ? "tab-on" : ""}`}
                    onClick={() => setActiveTab(tab.key)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* ----- speed tab ----- */}
              {activeTab === "speed" && (
                <div className="tab-body">
                  <div className="speed-top">
                    <div>
                      <h3>Playback speed</h3>
                      <p className="muted">{speedMood(speed)}. Drag the slider or pick a preset.</p>
                    </div>
                    <div className="speed-big">{formatSpeed(speed)}</div>
                  </div>

                  <div className="slider-row">
                    <button
                      type="button"
                      className="step-btn"
                      onClick={() => changeSpeedBy(-SPEED_STEP)}
                      disabled={busy || speed <= MIN_SPEED}
                      aria-label="Decrease speed"
                    >
                      −
                    </button>

                    <input
                      type="range"
                      className="range"
                      min={MIN_SPEED}
                      max={MAX_SPEED}
                      step={SPEED_STEP}
                      value={speed}
                      disabled={busy}
                      aria-label="Playback speed"
                      style={{ "--pct": `${speedPercent}%` } as React.CSSProperties}
                      onChange={(event) => setSpeed(roundSpeed(Number(event.target.value)))}
                    />

                    <button
                      type="button"
                      className="step-btn"
                      onClick={() => changeSpeedBy(SPEED_STEP)}
                      disabled={busy || speed >= MAX_SPEED}
                      aria-label="Increase speed"
                    >
                      +
                    </button>
                  </div>

                  <div className="range-scale" aria-hidden="true">
                    <span>{MIN_SPEED}×</span>
                    <span>{MAX_SPEED}×</span>
                  </div>

                  <div className="presets">
                    {SPEED_PRESETS.map((value) => (
                      <button
                        key={value}
                        type="button"
                        className={`preset ${speed === value ? "preset-on" : ""}`}
                        onClick={() => setSpeed(value)}
                        disabled={busy}
                        aria-pressed={speed === value}
                      >
                        {formatSpeed(value)}
                      </button>
                    ))}
                  </div>

                  <div className="field">
                    <div className="field-label">
                      <strong>Audio</strong>
                      <span className="muted">Pitch stays natural, voices will not sound squeaky.</span>
                    </div>
                    <div className="seg">
                      <button
                        type="button"
                        className={audioMode === "keep" ? "seg-on" : ""}
                        onClick={() => setAudioMode("keep")}
                        disabled={busy}
                      >
                        Keep audio
                      </button>
                      <button
                        type="button"
                        className={audioMode === "mute" ? "seg-on" : ""}
                        onClick={() => setAudioMode("mute")}
                        disabled={busy}
                      >
                        Remove audio
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ----- trim tab ----- */}
              {activeTab === "trim" && (
                <div className="tab-body">
                  <div className="speed-top">
                    <div>
                      <h3>Trim before changing speed</h3>
                      <p className="muted">Export only the part of the video you need.</p>
                    </div>

                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={trimEnabled}
                        disabled={busy || duration <= 0}
                        onChange={(event) => setTrimEnabled(event.target.checked)}
                      />
                      <span className="switch-track" />
                      <span className="switch-text">{trimEnabled ? "On" : "Off"}</span>
                    </label>
                  </div>

                  <div className={`trim ${trimEnabled ? "" : "trim-off"}`}>
                    <div className="trim-row">
                      <label htmlFor="trim-start">Start</label>
                      <input
                        id="trim-start"
                        type="range"
                        className="range"
                        min={0}
                        max={duration || 0}
                        step={0.1}
                        value={trimStart}
                        disabled={busy || !trimEnabled || duration <= 0}
                        style={{ "--pct": `${duration ? (trimStart / duration) * 100 : 0}%` } as React.CSSProperties}
                        onChange={(event) => onTrimStartChange(Number(event.target.value))}
                      />
                      <span className="trim-time">{formatTime(trimStart)}</span>
                    </div>

                    <div className="trim-row">
                      <label htmlFor="trim-end">End</label>
                      <input
                        id="trim-end"
                        type="range"
                        className="range"
                        min={0}
                        max={duration || 0}
                        step={0.1}
                        value={trimEnd}
                        disabled={busy || !trimEnabled || duration <= 0}
                        style={{ "--pct": `${duration ? (trimEnd / duration) * 100 : 0}%` } as React.CSSProperties}
                        onChange={(event) => onTrimEndChange(Number(event.target.value))}
                      />
                      <span className="trim-time">{formatTime(trimEnd)}</span>
                    </div>

                    <p className="muted">
                      Selected section: {formatTime(Math.max(0, trimEnd - trimStart))}
                    </p>
                  </div>
                </div>
              )}

              {/* ----- output tab ----- */}
              {activeTab === "output" && (
                <div className="tab-body">
                  <div className="field">
                    <div className="field-label">
                      <strong>Quality</strong>
                      <span className="muted">{QUALITIES[quality].hint}</span>
                    </div>
                    <div className="seg">
                      {(Object.keys(QUALITIES) as QualityKey[]).map((key) => (
                        <button
                          key={key}
                          type="button"
                          className={quality === key ? "seg-on" : ""}
                          onClick={() => setQuality(key)}
                          disabled={busy}
                        >
                          {QUALITIES[key].label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="field">
                    <div className="field-label">
                      <strong>Resolution</strong>
                      <span className="muted">Smaller sizes export faster and make lighter files. Never upscaled.</span>
                    </div>
                    <div className="seg seg-wrap">
                      {RESOLUTIONS.map((item) => (
                        <button
                          key={item.value}
                          type="button"
                          className={resolution === item.value ? "seg-on" : ""}
                          onClick={() => setResolution(item.value)}
                          disabled={busy}
                          title={item.hint}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="field">
                    <div className="field-label">
                      <strong>Frame rate</strong>
                      <span className="muted">Leave on original unless you need a specific frame rate.</span>
                    </div>
                    <div className="seg seg-wrap">
                      {FRAME_RATES.map((item) => (
                        <button
                          key={item.value}
                          type="button"
                          className={frameRate === item.value ? "seg-on" : ""}
                          onClick={() => setFrameRate(item.value)}
                          disabled={busy}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* ----- summary ----- */}
              <div className="summary">
                <div>
                  <span>Original length</span>
                  <strong>{duration > 0 ? formatTime(effectiveDuration) : "—"}</strong>
                </div>
                <div className="summary-arrow" aria-hidden="true">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                    <path d="M5 12h14m0 0-5-5m5 5-5 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </div>
                <div>
                  <span>New length</span>
                  <strong className="accent">{duration > 0 ? formatTime(estimatedDuration) : "—"}</strong>
                </div>
                <div>
                  <span>Speed</span>
                  <strong>{formatSpeed(speed)}</strong>
                </div>
                <div>
                  <span>Size</span>
                  <strong>{resolutionLabel}</strong>
                </div>
              </div>

              {/* ----- action ----- */}
              {!processing ? (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={processVideo}
                  disabled={!file || busy || !hasChanges}
                >
                  {loadingFFmpeg ? "Loading engine..." : "Export video"}
                </button>
              ) : (
                <button type="button" className="btn-cancel" onClick={cancelProcessing}>
                  Cancel export
                </button>
              )}

              {!hasChanges && !busy && (
                <p className="helper">
                  Choose a speed other than 1×, or turn on trim, resizing or audio removal.
                </p>
              )}
            </section>
          </>
        )}

        {/* ------------------------------ progress --------------------------- */}
        {busy && (
          <div className="progress" role="status" aria-live="polite">
            <div className="progress-head">
              <span>{status || "Working..."}</span>
              <strong>{loadingFFmpeg || progress <= 1 ? "" : `${progress}%`}</strong>
            </div>

            <div
              className="track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={loadingFFmpeg ? undefined : progress}
            >
              <div
                className={`fill ${loadingFFmpeg || progress <= 1 ? "fill-wait" : ""}`}
                style={loadingFFmpeg || progress <= 1 ? undefined : { width: `${progress}%` }}
              />
            </div>

            <small>
              Keep this tab open.{eta && ` About ${eta} left.`}
            </small>
          </div>
        )}

        {status && !busy && <div className="msg msg-ok" role="status">{status}</div>}

        {error && (
          <div className="msg msg-err" role="alert">
            <strong>{error}</strong>
            {errorDetails && (
              <details>
                <summary>Technical details</summary>
                <pre>{errorDetails}</pre>
              </details>
            )}
          </div>
        )}

        {/* ------------------------------ results ---------------------------- */}
        {results.length > 0 && (
          <section className="results" aria-label="Exported videos">
            <h3>Your exports</h3>

            <ul>
              {results.map((item) => (
                <li key={item.id} className={item.id === selectedResultId ? "result-on" : ""}>
                  <button
                    type="button"
                    className="result-main"
                    onClick={() => setSelectedResultId(item.id)}
                    aria-pressed={item.id === selectedResultId}
                  >
                    <strong>{item.filename}</strong>
                    <span>
                      {item.summary}, {formatBytes(item.size)}
                      {item.measured && item.measured > 0
                        ? `, length ${formatTime(item.sourceDuration)} to ${formatTime(item.measured)} (measured ${Number((item.sourceDuration / item.measured).toFixed(2))}×)`
                        : item.duration > 0
                          ? `, ${formatTime(item.duration)}`
                          : ""}
                    </span>
                  </button>

                  <div className="result-actions">
                    <button type="button" className="btn-download" onClick={() => downloadResult(item)}>
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path d="M12 4v12m0 0 5-5m-5 5-5-5M5 20h14" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      Download MP4
                    </button>
                    <button
                      type="button"
                      className="btn-icon"
                      onClick={() => removeResult(item.id)}
                      aria-label={`Remove ${item.filename}`}
                      title="Remove"
                    >
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path d="m6 6 12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
                      </svg>
                    </button>
                  </div>
                </li>
              ))}
            </ul>

            <p className="muted">
              Try another speed and export again to compare. Your last {MAX_RESULTS} exports are kept until you leave this page.
            </p>
          </section>
        )}
      </div>

      <div className="notice">
        <strong>Processing and privacy</strong>
        <p>
          Video processing runs locally in your browser using FFmpeg.wasm. Your
          video is not uploaded to a ToolsAB server. The first export downloads
          the video engine, so it may take a little longer to start.
        </p>
        <p>
          Audio is time-stretched, so voices keep their natural pitch at any
          speed. Large or high-resolution videos need a lot of memory and
          time, so choosing a smaller resolution or the Fast quality setting
          helps on slower devices.
        </p>
      </div>

      <style jsx>{`
        .vsc {
          --brand: #ff5a1f;
          --brand-dark: #e64a14;
          --brand-grad: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
          --brand-soft: rgba(255, 90, 31, 0.09);
          --brand-line: rgba(255, 90, 31, 0.35);
          --ink: #1d1a18;
          --muted: #6f6a66;
          --line: #ebe6e2;
          --surface: #ffffff;
          --surface-2: #faf8f6;

          width: 100%;
          color: var(--ink);
        }

        .vsc :global(*) {
          box-sizing: border-box;
        }

        .card {
          padding: 28px;
          border: 1px solid var(--line);
          border-radius: 20px;
          background: var(--surface);
          box-shadow: 0 1px 2px rgba(29, 26, 24, 0.04), 0 16px 40px -12px rgba(230, 74, 20, 0.14);
        }

        /* header */
        .head {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 16px;
          margin-bottom: 24px;
        }

        .badge {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 10px;
          border-radius: 999px;
          background: var(--brand-soft);
          color: var(--brand-dark);
          font-size: 12px;
          font-weight: 700;
        }

        .head h2 {
          margin: 12px 0 6px;
          font-size: 28px;
          line-height: 1.15;
          font-weight: 800;
          letter-spacing: -0.02em;
        }

        .head p {
          max-width: 560px;
          margin: 0;
          color: var(--muted);
          font-size: 14.5px;
          line-height: 1.6;
        }

        /* buttons */
        button {
          font-family: inherit;
        }

        button:focus-visible,
        .dropzone:focus-visible,
        input:focus-visible + .switch-track {
          outline: 3px solid var(--brand-line);
          outline-offset: 2px;
        }

        button:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .btn-ghost {
          flex-shrink: 0;
          padding: 9px 15px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--surface);
          color: #46413d;
          font-size: 13.5px;
          font-weight: 650;
          cursor: pointer;
          transition: border-color 0.15s, color 0.15s;
        }

        .btn-ghost:hover:not(:disabled) {
          border-color: var(--brand);
          color: var(--brand-dark);
        }

        .btn-primary {
          width: 100%;
          margin-top: 18px;
          padding: 15px 20px;
          border: 0;
          border-radius: 12px;
          background: var(--brand-grad);
          color: #fff;
          font-size: 15.5px;
          font-weight: 750;
          cursor: pointer;
          box-shadow: 0 10px 22px -10px rgba(230, 74, 20, 0.65);
          transition: transform 0.15s, box-shadow 0.15s, filter 0.15s;
        }

        .btn-primary:hover:not(:disabled) {
          filter: brightness(1.05);
          box-shadow: 0 14px 26px -10px rgba(230, 74, 20, 0.7);
        }

        .btn-primary:active:not(:disabled) {
          transform: translateY(1px);
        }

        .btn-primary:disabled {
          box-shadow: none;
        }

        .btn-cancel {
          width: 100%;
          margin-top: 18px;
          padding: 14px 20px;
          border: 1.5px solid var(--brand);
          border-radius: 12px;
          background: #fff;
          color: var(--brand-dark);
          font-size: 15px;
          font-weight: 750;
          cursor: pointer;
        }

        .btn-cancel:hover {
          background: var(--brand-soft);
        }

        /* dropzone */
        .dropzone {
          display: flex;
          min-height: 240px;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 10px;
          padding: 28px 20px;
          border: 2px dashed var(--brand-line);
          border-radius: 16px;
          background: linear-gradient(180deg, #fffaf7 0%, #fff4ee 100%);
          text-align: center;
          cursor: pointer;
          transition: border-color 0.15s, background 0.15s;
        }

        .dropzone:hover,
        .dropzone.is-dragging {
          border-color: var(--brand);
          background: #fff1ea;
        }

        .drop-icon {
          display: grid;
          width: 54px;
          height: 54px;
          place-items: center;
          border-radius: 16px;
          background: var(--brand-grad);
          color: #fff;
          box-shadow: 0 10px 20px -8px rgba(230, 74, 20, 0.6);
        }

        .dropzone strong {
          font-size: 17px;
        }

        .drop-sub {
          color: var(--muted);
          font-size: 13px;
        }

        /* file bar */
        .filebar {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-bottom: 20px;
          padding: 12px 14px;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: var(--surface-2);
        }

        .file-icon {
          display: grid;
          width: 40px;
          height: 40px;
          flex-shrink: 0;
          place-items: center;
          border-radius: 11px;
          background: var(--brand-soft);
          color: var(--brand-dark);
        }

        .file-meta {
          display: flex;
          min-width: 0;
          flex: 1;
          flex-direction: column;
          gap: 3px;
        }

        .file-meta strong {
          overflow: hidden;
          font-size: 13.5px;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .file-meta span {
          color: var(--muted);
          font-size: 12.5px;
        }

        /* players */
        .players {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 16px;
          margin-bottom: 20px;
        }

        .players.two {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }

        .player {
          min-width: 0;
        }

        .player-head {
          display: flex;
          min-height: 34px;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 8px;
        }

        .player-head h3 {
          margin: 0;
          font-size: 15px;
        }

        .player-meta {
          color: var(--muted);
          font-size: 12.5px;
        }

        .player video {
          display: block;
          width: 100%;
          max-height: 340px;
          border-radius: 13px;
          background: #14110f;
        }

        .chip {
          padding: 6px 12px;
          border: 1px solid var(--line);
          border-radius: 999px;
          background: #fff;
          color: #46413d;
          font-size: 12.5px;
          font-weight: 650;
          cursor: pointer;
        }

        .chip:hover {
          border-color: var(--brand);
        }

        .chip-on {
          border-color: var(--brand);
          background: var(--brand-soft);
          color: var(--brand-dark);
        }

        .note-warn {
          margin: 8px 0 0;
          color: #9a5b00;
          font-size: 12.5px;
          line-height: 1.5;
        }

        .stage {
          position: relative;
        }

        .speed-badge {
          position: absolute;
          top: 10px;
          left: 10px;
          padding: 5px 11px;
          border-radius: 999px;
          background: var(--brand-grad);
          color: #fff;
          font-size: 12.5px;
          font-weight: 800;
          box-shadow: 0 6px 14px -6px rgba(230, 74, 20, 0.7);
          pointer-events: none;
        }

        /* panel + tabs */
        .panel {
          padding: 18px;
          border: 1px solid var(--line);
          border-radius: 16px;
          background: var(--surface-2);
        }

        .tabs {
          display: inline-flex;
          gap: 4px;
          padding: 4px;
          border-radius: 12px;
          background: #efebe8;
        }

        .tab {
          padding: 8px 18px;
          border: 0;
          border-radius: 9px;
          background: transparent;
          color: #5a5450;
          font-size: 13.5px;
          font-weight: 700;
          cursor: pointer;
        }

        .tab-on {
          background: #fff;
          color: var(--brand-dark);
          box-shadow: 0 1px 3px rgba(29, 26, 24, 0.12);
        }

        .tab-body {
          padding: 22px 2px 4px;
        }

        .tab-body h3 {
          margin: 0 0 4px;
          font-size: 16px;
        }

        .muted {
          margin: 0;
          color: var(--muted);
          font-size: 13px;
          line-height: 1.55;
        }

        .speed-top {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 14px;
        }

        .speed-big {
          color: var(--brand);
          font-size: 36px;
          font-weight: 850;
          letter-spacing: -0.03em;
          line-height: 1;
          white-space: nowrap;
        }

        /* slider */
        .slider-row {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-top: 22px;
        }

        .step-btn {
          display: grid;
          width: 36px;
          height: 36px;
          flex-shrink: 0;
          place-items: center;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: #fff;
          color: #46413d;
          font-size: 18px;
          font-weight: 700;
          line-height: 1;
          cursor: pointer;
        }

        .step-btn:hover:not(:disabled) {
          border-color: var(--brand);
          color: var(--brand-dark);
        }

        .range {
          --pct: 50%;
          width: 100%;
          height: 8px;
          margin: 0;
          border-radius: 999px;
          background: linear-gradient(
            90deg,
            var(--brand) 0%,
            var(--brand-dark) var(--pct),
            #e3ddd8 var(--pct),
            #e3ddd8 100%
          );
          appearance: none;
          -webkit-appearance: none;
          cursor: pointer;
        }

        .range:disabled {
          cursor: not-allowed;
          opacity: 0.5;
        }

        .range::-webkit-slider-thumb {
          width: 24px;
          height: 24px;
          border: 4px solid #fff;
          border-radius: 50%;
          background: var(--brand);
          box-shadow: 0 2px 8px rgba(230, 74, 20, 0.5);
          appearance: none;
          -webkit-appearance: none;
        }

        .range::-moz-range-thumb {
          width: 16px;
          height: 16px;
          border: 4px solid #fff;
          border-radius: 50%;
          background: var(--brand);
          box-shadow: 0 2px 8px rgba(230, 74, 20, 0.5);
        }

        .range:focus-visible {
          outline: 3px solid var(--brand-line);
          outline-offset: 5px;
        }

        .range-scale {
          display: flex;
          justify-content: space-between;
          margin: 8px 48px 0;
          color: #9a948f;
          font-size: 11.5px;
          font-weight: 600;
        }

        .presets {
          display: grid;
          grid-template-columns: repeat(5, minmax(0, 1fr));
          gap: 8px;
          margin-top: 16px;
        }

        .preset {
          padding: 10px 4px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: #fff;
          color: #46413d;
          font-size: 13.5px;
          font-weight: 700;
          cursor: pointer;
          transition: border-color 0.15s, background 0.15s;
        }

        .preset:hover:not(:disabled) {
          border-color: var(--brand);
        }

        .preset-on {
          border-color: var(--brand);
          background: var(--brand-grad);
          color: #fff;
        }

        /* fields */
        .field {
          margin-top: 22px;
        }

        .field:first-child {
          margin-top: 0;
        }

        .field-label {
          display: flex;
          flex-wrap: wrap;
          align-items: baseline;
          justify-content: space-between;
          gap: 4px 12px;
          margin-bottom: 9px;
        }

        .field-label strong {
          font-size: 14px;
        }

        .seg {
          display: grid;
          grid-auto-flow: column;
          grid-auto-columns: 1fr;
          gap: 4px;
          padding: 4px;
          border-radius: 12px;
          background: #efebe8;
        }

        .seg-wrap {
          grid-auto-flow: row;
          grid-template-columns: repeat(auto-fit, minmax(92px, 1fr));
        }

        .seg button {
          padding: 10px 8px;
          border: 0;
          border-radius: 9px;
          background: transparent;
          color: #5a5450;
          font-size: 13.5px;
          font-weight: 700;
          cursor: pointer;
        }

        .seg button.seg-on {
          background: #fff;
          color: var(--brand-dark);
          box-shadow: 0 1px 3px rgba(29, 26, 24, 0.12);
        }

        /* switch */
        .switch {
          display: inline-flex;
          flex-shrink: 0;
          align-items: center;
          gap: 9px;
          cursor: pointer;
        }

        .switch input {
          position: absolute;
          opacity: 0;
          pointer-events: none;
        }

        .switch-track {
          position: relative;
          width: 44px;
          height: 26px;
          border-radius: 999px;
          background: #d8d1cc;
          transition: background 0.2s;
        }

        .switch-track::after {
          position: absolute;
          top: 3px;
          left: 3px;
          width: 20px;
          height: 20px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
          content: "";
          transition: transform 0.2s;
        }

        .switch input:checked + .switch-track {
          background: var(--brand-grad);
        }

        .switch input:checked + .switch-track::after {
          transform: translateX(18px);
        }

        .switch input:disabled + .switch-track {
          opacity: 0.5;
        }

        .switch-text {
          min-width: 22px;
          color: #5a5450;
          font-size: 13px;
          font-weight: 700;
        }

        /* trim */
        .trim {
          display: grid;
          gap: 18px;
          margin-top: 22px;
        }

        .trim-off {
          opacity: 0.55;
        }

        .trim-row {
          display: grid;
          grid-template-columns: 42px minmax(0, 1fr) 52px;
          align-items: center;
          gap: 12px;
        }

        .trim-row label {
          font-size: 13.5px;
          font-weight: 700;
        }

        .trim-time {
          font-size: 13.5px;
          font-variant-numeric: tabular-nums;
          font-weight: 700;
          text-align: right;
        }

        /* summary */
        .summary {
          display: grid;
          grid-template-columns: 1fr auto 1fr 1fr 1fr;
          align-items: center;
          gap: 14px;
          margin-top: 24px;
          padding: 16px;
          border: 1px solid var(--line);
          border-radius: 13px;
          background: #fff;
        }

        .summary div {
          display: flex;
          flex-direction: column;
          gap: 4px;
          min-width: 0;
        }

        .summary span {
          color: var(--muted);
          font-size: 12px;
        }

        .summary strong {
          overflow: hidden;
          font-size: 17px;
          font-variant-numeric: tabular-nums;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .summary .accent {
          color: var(--brand);
        }

        .summary-arrow {
          color: #b5aea8;
        }

        .helper {
          margin: 10px 0 0;
          color: var(--muted);
          font-size: 12.5px;
          text-align: center;
        }

        /* progress */
        .progress {
          margin-top: 20px;
        }

        .progress-head {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 9px;
          font-size: 13.5px;
        }

        .track {
          position: relative;
          height: 10px;
          overflow: hidden;
          border-radius: 999px;
          background: #eee8e4;
        }

        .fill {
          height: 100%;
          border-radius: inherit;
          background: var(--brand-grad);
          transition: width 0.25s ease;
        }

        .fill-wait {
          width: 38%;
          animation: slide 1.2s ease-in-out infinite;
        }

        @keyframes slide {
          0% {
            transform: translateX(-100%);
          }
          100% {
            transform: translateX(270%);
          }
        }

        .progress small {
          display: block;
          margin-top: 8px;
          color: var(--muted);
          font-size: 12.5px;
        }

        /* messages */
        .msg {
          margin-top: 16px;
          padding: 12px 14px;
          border-radius: 11px;
          font-size: 13.5px;
          line-height: 1.55;
        }

        .msg-ok {
          background: #eff8f1;
          color: #25603a;
        }

        .msg-err {
          background: #fff1ee;
          color: #a8300d;
        }

        .msg-err details {
          margin-top: 8px;
          font-size: 12.5px;
        }

        .msg-err summary {
          cursor: pointer;
          font-weight: 650;
        }

        .msg-err pre {
          max-height: 160px;
          margin: 8px 0 0;
          padding: 10px;
          overflow: auto;
          border-radius: 8px;
          background: rgba(168, 48, 13, 0.08);
          font-size: 11.5px;
          white-space: pre-wrap;
          word-break: break-word;
        }

        /* results */
        .results {
          margin-top: 24px;
          padding-top: 22px;
          border-top: 1px solid var(--line);
        }

        .results h3 {
          margin: 0 0 12px;
          font-size: 16px;
        }

        .results ul {
          display: grid;
          gap: 10px;
          margin: 0 0 12px;
          padding: 0;
          list-style: none;
        }

        .results li {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 12px 14px;
          border: 1px solid var(--line);
          border-radius: 13px;
          background: #fff;
        }

        .results li.result-on {
          border-color: var(--brand-line);
          background: #fffaf7;
        }

        .result-main {
          display: flex;
          min-width: 0;
          flex: 1;
          flex-direction: column;
          gap: 3px;
          padding: 0;
          border: 0;
          background: none;
          color: inherit;
          text-align: left;
          cursor: pointer;
        }

        .result-main strong {
          overflow: hidden;
          font-size: 13.5px;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .result-main span {
          color: var(--muted);
          font-size: 12.5px;
        }

        .result-actions {
          display: flex;
          flex-shrink: 0;
          align-items: center;
          gap: 8px;
        }

        .btn-download {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 10px 16px;
          border: 0;
          border-radius: 10px;
          background: var(--brand-grad);
          color: #fff;
          font-size: 13.5px;
          font-weight: 750;
          cursor: pointer;
          box-shadow: 0 8px 16px -8px rgba(230, 74, 20, 0.7);
        }

        .btn-download:hover {
          filter: brightness(1.06);
        }

        .btn-icon {
          display: grid;
          width: 36px;
          height: 36px;
          place-items: center;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: #fff;
          color: #6f6a66;
          cursor: pointer;
        }

        .btn-icon:hover {
          border-color: var(--brand);
          color: var(--brand-dark);
        }

        /* notice */
        .notice {
          margin-top: 18px;
          padding: 16px 18px;
          border: 1px solid var(--line);
          border-radius: 13px;
          background: var(--surface-2);
        }

        .notice strong {
          font-size: 14px;
        }

        .notice p {
          margin: 8px 0 0;
          color: #67615d;
          font-size: 13px;
          line-height: 1.7;
        }

        /* responsive */
        @media (max-width: 720px) {
          .card {
            padding: 18px;
            border-radius: 16px;
          }

          .head {
            flex-direction: column;
          }

          .head h2 {
            font-size: 24px;
          }

          .players.two {
            grid-template-columns: minmax(0, 1fr);
          }

          .presets {
            grid-template-columns: repeat(4, minmax(0, 1fr));
          }

          .summary {
            grid-template-columns: 1fr 1fr;
          }

          .summary-arrow {
            display: none;
          }

          .results li {
            flex-direction: column;
            align-items: stretch;
          }

          .result-actions {
            justify-content: space-between;
          }

          .btn-download {
            flex: 1;
            justify-content: center;
          }

          .range-scale {
            margin: 8px 0 0;
          }

          .speed-big {
            font-size: 30px;
          }

          .tabs {
            display: flex;
          }

          .tab {
            flex: 1;
            padding: 8px 10px;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .fill-wait {
            animation: none;
            width: 100%;
            opacity: 0.6;
          }

          .btn-primary,
          .switch-track,
          .switch-track::after,
          .fill {
            transition: none;
          }
        }
      `}</style>
    </div>
  );
}