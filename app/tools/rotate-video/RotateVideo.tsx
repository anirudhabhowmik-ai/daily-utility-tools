"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, SyntheticEvent } from "react";
import type { FFmpeg } from "@ffmpeg/ffmpeg";
import type { fetchFile, toBlobURL } from "@ffmpeg/util";

// FFmpeg is loaded from a CDN at runtime (UMD build) instead of being bundled.
// This avoids the Next.js 16 / Turbopack error:
// "Module not found: Can't resolve <dynamic> | 'undefined'"
declare global {
  interface Window {
    FFmpegWASM?: { FFmpeg: new () => FFmpeg };
    FFmpegUtil?: {
      fetchFile: typeof fetchFile;
      toBlobURL: typeof toBlobURL;
    };
  }
}

type Format = "mp4" | "webm";
type Quality = "fast" | "balanced" | "high";
type Resolution = "original" | "1080" | "720" | "480" | "360";

const MAX_FILE_SIZE = 250 * 1024 * 1024;
const MAX_DURATION = 10 * 60;

const FFMPEG_VERSION = "0.12.10";
const UTIL_VERSION = "0.12.1";
const CORE_VERSION = "0.12.6";

const CDN_SOURCES = [
  {
    ffmpeg: `https://unpkg.com/@ffmpeg/ffmpeg@${FFMPEG_VERSION}/dist/umd/ffmpeg.js`,
    worker: `https://unpkg.com/@ffmpeg/ffmpeg@${FFMPEG_VERSION}/dist/umd/814.ffmpeg.js`,
    util: `https://unpkg.com/@ffmpeg/util@${UTIL_VERSION}/dist/umd/index.js`,
    core: `https://unpkg.com/@ffmpeg/core@${CORE_VERSION}/dist`,
  },
  {
    ffmpeg: `https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@${FFMPEG_VERSION}/dist/umd/ffmpeg.js`,
    worker: `https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@${FFMPEG_VERSION}/dist/umd/814.ffmpeg.js`,
    util: `https://cdn.jsdelivr.net/npm/@ffmpeg/util@${UTIL_VERSION}/dist/umd/index.js`,
    core: `https://cdn.jsdelivr.net/npm/@ffmpeg/core@${CORE_VERSION}/dist`,
  },
];

// The core build must match how the worker loads it, so try the ESM core
// first and fall back to the UMD core (and to the second CDN) if needed.
const LOAD_ATTEMPTS = CDN_SOURCES.flatMap((cdn) =>
  (["esm", "umd"] as const).map((variant) => ({
    ...cdn,
    coreDir: `${cdn.core}/${variant}`,
  }))
);

const loadScript = (src: string) =>
  new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[data-ffmpeg-src="${src}"]`
    );

    if (existing) {
      if (existing.dataset.loaded === "1") {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () =>
        reject(new Error(`Failed to load ${src}`))
      );
      return;
    }

    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.dataset.ffmpegSrc = src;
    script.onload = () => {
      script.dataset.loaded = "1";
      resolve();
    };
    script.onerror = () => {
      script.remove();
      reject(new Error(`Failed to load ${src}`));
    };
    document.head.appendChild(script);
  });

const VIDEO_EXTENSIONS = [
  "mp4",
  "mov",
  "m4v",
  "webm",
  "mkv",
  "avi",
  "3gp",
  "flv",
  "wmv",
  "mpg",
  "mpeg",
  "ts",
];

const QUALITY_OPTIONS: Record<
  Quality,
  { label: string; hint: string; preset: string; crf: string; vp8: string }
> = {
  fast: {
    label: "Fast",
    hint: "Quickest, smaller file",
    preset: "ultrafast",
    crf: "28",
    vp8: "32",
  },
  balanced: {
    label: "Balanced",
    hint: "Good quality and speed",
    preset: "veryfast",
    crf: "23",
    vp8: "26",
  },
  high: {
    label: "High",
    hint: "Best quality, slower",
    preset: "fast",
    crf: "18",
    vp8: "20",
  },
};

const RESOLUTION_OPTIONS: { value: Resolution; label: string }[] = [
  { value: "original", label: "Original" },
  { value: "1080", label: "1080p" },
  { value: "720", label: "720p" },
  { value: "480", label: "480p" },
  { value: "360", label: "360p" },
];

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 2];

const formatBytes = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const formatTime = (seconds: number, decimals = false) => {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  if (decimals) {
    return `${minutes}:${rest.toFixed(1).padStart(4, "0")}`;
  }
  return `${minutes}:${String(Math.floor(rest)).padStart(2, "0")}`;
};

const toEven = (value: number) => Math.max(2, Math.floor(value / 2) * 2);

export default function RotateVideo() {
  const ffmpegRef = useRef<FFmpeg | null>(null);
  const loadPromiseRef = useRef<Promise<FFmpeg> | null>(null);
  const logsRef = useRef<string[]>([]);
  const cancelledRef = useRef(false);
  const startTimeRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const utilRef = useRef<Window["FFmpegUtil"] | null>(null);

  const inputUrlRef = useRef("");
  const outputUrlRef = useRef("");

  const [file, setFile] = useState<File | null>(null);
  const [inputUrl, setInputUrl] = useState("");
  const [outputUrl, setOutputUrl] = useState("");
  const [outputSize, setOutputSize] = useState(0);
  const [processMs, setProcessMs] = useState(0);
  const [dragging, setDragging] = useState(false);

  // Orientation (angle is cumulative so the preview animates smoothly)
  const [angle, setAngle] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);

  // Output settings
  const [format, setFormat] = useState<Format>("mp4");
  const [quality, setQuality] = useState<Quality>("balanced");
  const [resolution, setResolution] = useState<Resolution>("original");
  const [speed, setSpeed] = useState(1);
  const [removeAudio, setRemoveAudio] = useState(false);
  const [stripMetadata, setStripMetadata] = useState(false);

  // Trim
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);

  // Video info
  const [videoDuration, setVideoDuration] = useState(0);
  const [videoSize, setVideoSize] = useState<{ w: number; h: number } | null>(
    null
  );
  const [previewFailed, setPreviewFailed] = useState(false);

  // Player
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);

  // Engine / processing
  const [loadingFFmpeg, setLoadingFFmpeg] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const rotation = (((angle % 360) + 360) % 360) as 0 | 90 | 180 | 270;
  const swapped = rotation === 90 || rotation === 270;

  const revokeUrl = (url: string) => {
    if (url) URL.revokeObjectURL(url);
  };

  /* ------------------------------ FFmpeg engine ----------------------------- */

  const loadFFmpeg = useCallback(async (): Promise<FFmpeg> => {
    if (ffmpegRef.current) return ffmpegRef.current;
    if (loadPromiseRef.current) return loadPromiseRef.current;

    const promise = (async () => {
      setLoadingFFmpeg(true);
      setStatus("Loading video processing engine...");

      try {
        for (const cdn of LOAD_ATTEMPTS) {
          let ffmpeg: FFmpeg | null = null;

          try {
            if (!window.FFmpegWASM) await loadScript(cdn.ffmpeg);
            if (!window.FFmpegUtil) await loadScript(cdn.util);

            if (!window.FFmpegWASM || !window.FFmpegUtil) {
              throw new Error("FFmpeg scripts did not initialise.");
            }

            const util = window.FFmpegUtil;
            utilRef.current = util;

            ffmpeg = new window.FFmpegWASM.FFmpeg();

            ffmpeg.on("progress", ({ progress: value }) => {
              setProgress(
                Math.min(99, Math.max(0, Math.round((value || 0) * 100)))
              );
            });

            ffmpeg.on("log", ({ message }) => {
              logsRef.current.push(message);
              if (logsRef.current.length > 60) logsRef.current.shift();
            });

            const classWorkerURL = await util.toBlobURL(
              cdn.worker,
              "text/javascript"
            );
            const coreURL = await util.toBlobURL(
              `${cdn.coreDir}/ffmpeg-core.js`,
              "text/javascript"
            );
            const wasmURL = await util.toBlobURL(
              `${cdn.coreDir}/ffmpeg-core.wasm`,
              "application/wasm"
            );

            await ffmpeg.load({ classWorkerURL, coreURL, wasmURL });

            ffmpegRef.current = ffmpeg;
            setStatus("");
            return ffmpeg;
          } catch (err) {
            console.warn("FFmpeg load attempt failed, trying next source:", err);
            try {
              ffmpeg?.terminate();
            } catch {
              /* ignore */
            }
          }
        }

        throw new Error(
          "Could not load the video processing engine. Check your internet connection and try again."
        );
      } finally {
        setLoadingFFmpeg(false);
        loadPromiseRef.current = null;
      }
    })();

    loadPromiseRef.current = promise;
    return promise;
  }, []);

  useEffect(() => {
    return () => {
      revokeUrl(inputUrlRef.current);
      revokeUrl(outputUrlRef.current);

      if (ffmpegRef.current) {
        try {
          ffmpegRef.current.terminate();
        } catch {
          /* ignore */
        }
        ffmpegRef.current = null;
      }
    };
  }, []);

  // Elapsed timer while processing
  useEffect(() => {
    if (!processing) return;
    const id = window.setInterval(() => {
      setElapsed((Date.now() - startTimeRef.current) / 1000);
    }, 500);
    return () => window.clearInterval(id);
  }, [processing]);

  // Preview playback speed
  useEffect(() => {
    if (videoRef.current && !outputUrl) {
      videoRef.current.playbackRate = speed;
    }
  }, [speed, outputUrl, inputUrl]);

  /* ------------------------------ File handling ----------------------------- */

  const isVideoFile = (f: File) => {
    if (f.type.startsWith("video/")) return true;
    const ext = f.name.split(".").pop()?.toLowerCase() || "";
    return VIDEO_EXTENSIONS.includes(ext);
  };

  const selectFile = (selectedFile?: File) => {
    if (!selectedFile) return;

    setError("");
    setStatus("");
    setProgress(0);

    if (!isVideoFile(selectedFile)) {
      setError("Please select a valid video file.");
      return;
    }

    if (selectedFile.size > MAX_FILE_SIZE) {
      setError("The maximum supported file size is 250 MB.");
      return;
    }

    revokeUrl(inputUrlRef.current);
    revokeUrl(outputUrlRef.current);

    const url = URL.createObjectURL(selectedFile);
    inputUrlRef.current = url;
    outputUrlRef.current = "";

    setFile(selectedFile);
    setInputUrl(url);
    setOutputUrl("");
    setOutputSize(0);
    setVideoDuration(0);
    setVideoSize(null);
    setPreviewFailed(false);
    setTrimStart(0);
    setTrimEnd(0);
    setCurrentTime(0);
    setPlaying(false);

    // Warm up the engine while the user picks settings.
    void loadFFmpeg().catch(() => {});
  };

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    selectFile(event.target.files?.[0]);
    event.target.value = "";
  };

  const handleDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragging(false);
    selectFile(event.dataTransfer.files?.[0]);
  };

  const handleVideoMetadata = (event: SyntheticEvent<HTMLVideoElement>) => {
    const video = event.currentTarget;

    if (Number.isFinite(video.duration)) {
      setVideoDuration(video.duration);
      setTrimStart(0);
      setTrimEnd(Number(video.duration.toFixed(2)));

      if (video.duration > MAX_DURATION) {
        setError("Videos longer than 10 minutes are not supported.");
      }
    }

    if (video.videoWidth && video.videoHeight) {
      setVideoSize({ w: video.videoWidth, h: video.videoHeight });
    }

    video.playbackRate = speed;
  };

  /* --------------------------------- Player -------------------------------- */

  const togglePlay = () => {
    const video = videoRef.current;
    if (!video) return;

    if (video.paused) {
      if (
        videoDuration > 0 &&
        (video.currentTime < trimStart || video.currentTime >= trimEnd - 0.05)
      ) {
        video.currentTime = trimStart;
      }
      void video.play().catch(() => {});
    } else {
      video.pause();
    }
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;

    setCurrentTime(video.currentTime);

    if (
      videoDuration > 0 &&
      trimEnd < videoDuration - 0.05 &&
      video.currentTime >= trimEnd
    ) {
      video.pause();
      video.currentTime = trimStart;
    }
  };

  const seekTo = (value: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = value;
      setCurrentTime(value);
    }
  };

  /* ------------------------------ Orientation ------------------------------- */

  const rotateLeft = () => setAngle((a) => a - 90);
  const rotateRight = () => setAngle((a) => a + 90);
  const rotate180 = () => setAngle((a) => a + 180);

  const resetOrientation = () => {
    setAngle((a) => (rotation > 180 ? a + (360 - rotation) : a - rotation));
    setFlipH(false);
    setFlipV(false);
  };

  /* --------------------------------- Trim ---------------------------------- */

  const updateTrimStart = (value: number) => {
    if (!Number.isFinite(value)) return;
    setTrimStart(Math.min(Math.max(0, value), Math.max(0, trimEnd - 0.5)));
  };

  const updateTrimEnd = (value: number) => {
    if (!Number.isFinite(value)) return;
    setTrimEnd(Math.max(Math.min(videoDuration, value), trimStart + 0.5));
  };

  const trimmed =
    videoDuration > 0 && (trimStart > 0.05 || trimEnd < videoDuration - 0.05);

  const effectiveDuration = videoDuration > 0 ? trimEnd - trimStart : 0;

  /* ------------------------------ Output maths ------------------------------ */

  const outputDims = useMemo(() => {
    if (!videoSize) return null;

    let w = swapped ? videoSize.h : videoSize.w;
    let h = swapped ? videoSize.w : videoSize.h;

    if (resolution !== "original") {
      const target = Number(resolution);
      const short = Math.min(w, h);

      if (short > target) {
        const factor = target / short;
        w *= factor;
        h *= factor;
      }
    }

    return { w: toEven(w), h: toEven(h) };
  }, [videoSize, swapped, resolution]);

  const orientationLabel = useMemo(() => {
    const parts: string[] = [];
    if (rotation !== 0) parts.push(`${rotation}° clockwise`);
    if (flipH) parts.push("Flip horizontal");
    if (flipV) parts.push("Flip vertical");
    return parts.length ? parts.join(" · ") : "No orientation change";
  }, [rotation, flipH, flipV]);

  const buildVideoFilter = () => {
    const filters: string[] = [];

    if (rotation === 90) filters.push("transpose=1");
    if (rotation === 180) filters.push("hflip", "vflip");
    if (rotation === 270) filters.push("transpose=2");

    if (flipH) filters.push("hflip");
    if (flipV) filters.push("vflip");

    if (speed !== 1) filters.push(`setpts=PTS/${speed}`);

    if (outputDims) {
      filters.push(`scale=${outputDims.w}:${outputDims.h}`);
    } else if (resolution === "original") {
      filters.push("scale=trunc(iw/2)*2:trunc(ih/2)*2");
    } else {
      filters.push(`scale=-2:${resolution}`);
    }

    return filters.join(",");
  };

  /* ------------------------------- Processing ------------------------------- */

  const startProcessing = async () => {
    if (!file || !inputUrl) {
      setError("Please upload a video first.");
      return;
    }

    if (videoDuration > MAX_DURATION) {
      setError("Videos longer than 10 minutes are not supported.");
      return;
    }

    if (videoDuration > 0 && effectiveDuration < 0.2) {
      setError("The selected trim range is too short.");
      return;
    }

    setError("");
    setStatus("");
    setProgress(0);
    setElapsed(0);
    setProcessing(true);

    cancelledRef.current = false;
    logsRef.current = [];
    startTimeRef.current = Date.now();

    videoRef.current?.pause();

    let inputName = "";
    const outputName = `rotated-output.${format}`;

    try {
      const ffmpeg = await loadFFmpeg();

      setStatus("Preparing your video...");

      const rawExt = file.name.split(".").pop()?.toLowerCase() || "mp4";
      const extension = /^[a-z0-9]{1,5}$/.test(rawExt) ? rawExt : "mp4";

      inputName = `input-video.${extension}`;

      const util = utilRef.current ?? window.FFmpegUtil;

      if (!util) {
        throw new Error("Video engine is not ready. Please try again.");
      }

      await ffmpeg.writeFile(inputName, await util.fetchFile(file));

      setStatus("Rotating and exporting video...");

      const q = QUALITY_OPTIONS[quality];
      const args: string[] = [];

      if (trimmed && trimStart > 0) {
        args.push("-ss", trimStart.toFixed(3));
      }

      args.push("-i", inputName);

      if (trimmed) {
        args.push("-t", effectiveDuration.toFixed(3));
      }

      args.push("-map", "0:v:0", "-map", "0:a:0?");
      args.push("-vf", buildVideoFilter());

      if (format === "mp4") {
        args.push(
          "-c:v",
          "libx264",
          "-preset",
          q.preset,
          "-crf",
          q.crf,
          "-pix_fmt",
          "yuv420p"
        );
      } else {
        args.push(
          "-c:v",
          "libvpx",
          "-deadline",
          "realtime",
          "-cpu-used",
          "5",
          "-b:v",
          "4M",
          "-crf",
          q.vp8,
          "-pix_fmt",
          "yuv420p"
        );
      }

      if (removeAudio) {
        args.push("-an");
      } else {
        if (speed !== 1) args.push("-af", `atempo=${speed}`);
        args.push(
          "-c:a",
          format === "mp4" ? "aac" : "libopus",
          "-b:a",
          "128k"
        );
      }

      if (stripMetadata) args.push("-map_metadata", "-1");
      args.push("-metadata:s:v:0", "rotate=0");

      if (format === "mp4") args.push("-movflags", "+faststart");

      args.push("-y", outputName);

      const exitCode = await ffmpeg.exec(args);

      if (cancelledRef.current) return;

      if (exitCode !== 0) {
        throw new Error(
          "Video conversion failed. Try another video format, a lower resolution or a smaller file."
        );
      }

      setStatus("Preparing your rotated video...");

      const data = await ffmpeg.readFile(outputName);

      if (typeof data === "string") {
        throw new Error("Could not read the converted video.");
      }

      // Copy into a fresh ArrayBuffer to avoid the
      // Uint8Array<ArrayBufferLike> vs BlobPart TypeScript issue.
      const outputBuffer = new ArrayBuffer(data.byteLength);
      new Uint8Array(outputBuffer).set(data);

      const outputBlob = new Blob([outputBuffer], {
        type: format === "mp4" ? "video/mp4" : "video/webm",
      });

      revokeUrl(outputUrlRef.current);

      const url = URL.createObjectURL(outputBlob);
      outputUrlRef.current = url;

      setOutputUrl(url);
      setOutputSize(outputBlob.size);
      setProcessMs(Date.now() - startTimeRef.current);
      setProgress(100);
      setStatus("Your rotated video is ready to download.");

      await ffmpeg.deleteFile(inputName).catch(() => {});
      await ffmpeg.deleteFile(outputName).catch(() => {});

      inputName = "";
    } catch (err) {
      if (cancelledRef.current) return;

      console.error(err);

      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while rotating the video."
      );
      setStatus("");
    } finally {
      if (inputName && ffmpegRef.current) {
        await ffmpegRef.current.deleteFile(inputName).catch(() => {});
      }

      setProcessing(false);
    }
  };

  const cancelProcessing = () => {
    cancelledRef.current = true;

    const ffmpeg = ffmpegRef.current;
    ffmpegRef.current = null;

    try {
      ffmpeg?.terminate();
    } catch {
      /* ignore */
    }

    setProcessing(false);
    setProgress(0);
    setStatus("Processing cancelled. You can adjust settings and try again.");

    // Prepare a fresh engine for the next run.
    void loadFFmpeg().catch(() => {});
  };

  /* -------------------------------- Actions -------------------------------- */

  const downloadVideo = () => {
    if (!outputUrl || !file) return;

    const originalName = file.name.replace(/\.[^/.]+$/, "");
    const flips = `${flipH ? "-flipH" : ""}${flipV ? "-flipV" : ""}`;

    const link = document.createElement("a");
    link.href = outputUrl;
    link.download = `${originalName}-rotated-${rotation}${flips}.${format}`;

    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const adjustAgain = () => {
    revokeUrl(outputUrlRef.current);
    outputUrlRef.current = "";

    setOutputUrl("");
    setOutputSize(0);
    setProgress(0);
    setStatus("");
    setError("");
  };

  const resetTool = () => {
    if (processing) return;

    revokeUrl(inputUrlRef.current);
    revokeUrl(outputUrlRef.current);

    inputUrlRef.current = "";
    outputUrlRef.current = "";

    setFile(null);
    setInputUrl("");
    setOutputUrl("");
    setOutputSize(0);

    setAngle(0);
    setFlipH(false);
    setFlipV(false);
    setFormat("mp4");
    setQuality("balanced");
    setResolution("original");
    setSpeed(1);
    setRemoveAudio(false);
    setStripMetadata(false);

    setTrimStart(0);
    setTrimEnd(0);
    setVideoDuration(0);
    setVideoSize(null);
    setPreviewFailed(false);
    setCurrentTime(0);
    setPlaying(false);

    setProgress(0);
    setError("");
    setStatus("");
  };

  /* ---------------------------------- View --------------------------------- */

  const stageRatio = videoSize
    ? swapped
      ? videoSize.h / videoSize.w
      : videoSize.w / videoSize.h
    : 16 / 9;

  const eta =
    progress > 4 && progress < 100
      ? (elapsed / progress) * (100 - progress)
      : null;

  const sizeChange =
    file && outputSize
      ? Math.round(((outputSize - file.size) / file.size) * 100)
      : 0;

  const toggles = [
    {
      key: "audio",
      label: "Remove audio",
      hint: "Export a silent video",
      checked: removeAudio,
      onChange: setRemoveAudio,
    },
    {
      key: "meta",
      label: "Strip metadata",
      hint: "Remove location, device and date info",
      checked: stripMetadata,
      onChange: setStripMetadata,
    },
  ];

  return (
    <div className="rv-tool">
      <div className="rv-card">
        <div className="rv-heading">
          <div>
            <span className="rv-eyebrow">VIDEO EDITOR · PRO</span>
            <h2>Rotate &amp; Flip Video Online</h2>
            <p>
              Rotate, flip, trim, resize and change the speed of your video,
              then export a clean MP4 or WebM. 100% private — nothing is
              uploaded.
            </p>
          </div>

          <div className="rv-icon">↻</div>
        </div>

        {!file ? (
          <label
            className={dragging ? "rv-upload dragging" : "rv-upload"}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <input type="file" accept="video/*" onChange={handleInputChange} />

            <span className="rv-upload-icon">↑</span>
            <strong>Choose a video or drag &amp; drop it here</strong>
            <span>MP4, MOV, WebM, MKV, AVI and more</span>
            <small>Maximum 250 MB · up to 10 minutes</small>
          </label>
        ) : (
          <>
            <div className="rv-file-info">
              <div>
                <strong>{file.name}</strong>
                <span>
                  {formatBytes(file.size)}
                  {videoDuration > 0 && ` · ${formatTime(videoDuration)}`}
                  {videoSize && ` · ${videoSize.w}×${videoSize.h}`}
                </span>
              </div>

              <button
                type="button"
                className="rv-remove"
                onClick={resetTool}
                disabled={processing}
              >
                Remove
              </button>
            </div>

            {outputUrl ? (
              /* ------------------------------ Result ------------------------------ */
              <div className="rv-result">
                <div className="rv-preview">
                  <span className="rv-preview-label">ROTATED VIDEO</span>
                  <video
                    key={outputUrl}
                    src={outputUrl}
                    controls
                    playsInline
                    className="rv-result-video"
                  />
                </div>

                <div className="rv-success">
                  <div className="rv-success-icon">✓</div>
                  <div>
                    <strong>Video rotated successfully</strong>
                    <span>
                      Processed in {formatTime(processMs / 1000)} · everything
                      stayed on your device.
                    </span>
                  </div>
                </div>

                <div className="rv-stats">
                  <div>
                    <small>Original</small>
                    <strong>{formatBytes(file.size)}</strong>
                  </div>
                  <div>
                    <small>New file</small>
                    <strong>{formatBytes(outputSize)}</strong>
                  </div>
                  <div>
                    <small>Size change</small>
                    <strong>
                      {sizeChange > 0 ? "+" : ""}
                      {sizeChange}%
                    </strong>
                  </div>
                  <div>
                    <small>Resolution</small>
                    <strong>
                      {outputDims
                        ? `${outputDims.w}×${outputDims.h}`
                        : "Auto"}
                    </strong>
                  </div>
                </div>

                <button
                  type="button"
                  className="rv-primary"
                  onClick={downloadVideo}
                >
                  Download {format.toUpperCase()}
                </button>

                <div className="rv-two">
                  <button
                    type="button"
                    className="rv-secondary"
                    onClick={adjustAgain}
                  >
                    Adjust &amp; Export Again
                  </button>
                  <button
                    type="button"
                    className="rv-secondary"
                    onClick={resetTool}
                  >
                    Rotate Another Video
                  </button>
                </div>
              </div>
            ) : (
              /* ----------------------------- Workspace ---------------------------- */
              <div className="rv-workspace">
                <div className="rv-left">
                  <div className="rv-preview">
                    <span className="rv-preview-label">
                      LIVE PREVIEW · {orientationLabel.toUpperCase()}
                    </span>

                    {previewFailed ? (
                      <div className="rv-no-preview">
                        <strong>Preview not available</strong>
                        <span>
                          Your browser can&apos;t play this format, but the
                          converter may still be able to process it. Orientation
                          and trim controls use default values.
                        </span>
                      </div>
                    ) : (
                      <>
                        <div
                          className="rv-stage"
                          style={{
                            aspectRatio: String(stageRatio),
                            width: `min(100%, ${Math.round(
                              380 * stageRatio
                            )}px)`,
                          }}
                        >
                          <video
                            ref={videoRef}
                            key={inputUrl}
                            src={inputUrl}
                            playsInline
                            preload="metadata"
                            muted={muted || removeAudio}
                            onLoadedMetadata={handleVideoMetadata}
                            onTimeUpdate={handleTimeUpdate}
                            onPlay={() => setPlaying(true)}
                            onPause={() => setPlaying(false)}
                            onError={() => setPreviewFailed(true)}
                            onClick={togglePlay}
                            style={{
                              width: swapped ? `${100 / stageRatio}%` : "100%",
                              transform: `translate(-50%, -50%) scale(${
                                flipH ? -1 : 1
                              }, ${flipV ? -1 : 1}) rotate(${angle}deg)`,
                            }}
                          />
                        </div>

                        <div className="rv-player">
                          <button
                            type="button"
                            onClick={togglePlay}
                            aria-label={playing ? "Pause" : "Play"}
                          >
                            {playing ? "❚❚" : "▶"}
                          </button>

                          <input
                            type="range"
                            min={0}
                            max={videoDuration || 1}
                            step={0.01}
                            value={Math.min(currentTime, videoDuration || 1)}
                            onChange={(event) =>
                              seekTo(Number(event.target.value))
                            }
                            aria-label="Seek"
                          />

                          <span>
                            {formatTime(currentTime)} /{" "}
                            {formatTime(videoDuration)}
                          </span>

                          <button
                            type="button"
                            onClick={() => setMuted((m) => !m)}
                            aria-label={muted ? "Unmute" : "Mute"}
                          >
                            {muted || removeAudio ? "🔇" : "🔊"}
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  {outputDims && (
                    <div className="rv-note">
                      <strong>Output size:</strong> {videoSize?.w}×
                      {videoSize?.h} → {outputDims.w}×{outputDims.h}
                      {trimmed &&
                        ` · ${formatTime(effectiveDuration, true)} after trim`}
                    </div>
                  )}
                </div>

                <fieldset className="rv-right" disabled={processing}>
                  <div className="rv-section">
                    <h3>Orientation</h3>

                    <div className="rv-actions">
                      <button type="button" onClick={rotateLeft}>
                        <span>↺</span>Rotate left
                      </button>
                      <button type="button" onClick={rotateRight}>
                        <span>↻</span>Rotate right
                      </button>
                      <button type="button" onClick={rotate180}>
                        <span>↕</span>180°
                      </button>
                      <button
                        type="button"
                        className={flipH ? "on" : ""}
                        onClick={() => setFlipH((v) => !v)}
                      >
                        <span>⇋</span>Flip H
                      </button>
                      <button
                        type="button"
                        className={flipV ? "on" : ""}
                        onClick={() => setFlipV((v) => !v)}
                      >
                        <span>⇅</span>Flip V
                      </button>
                      <button type="button" onClick={resetOrientation}>
                        <span>⟲</span>Reset
                      </button>
                    </div>
                  </div>

                  {videoDuration > 0 && (
                    <div className="rv-section">
                      <h3>
                        Trim{" "}
                        <small>
                          {formatTime(trimStart, true)} –{" "}
                          {formatTime(trimEnd, true)}
                        </small>
                      </h3>

                      <label className="rv-slider">
                        <span>Start</span>
                        <input
                          type="range"
                          min={0}
                          max={videoDuration}
                          step={0.1}
                          value={trimStart}
                          onChange={(event) =>
                            updateTrimStart(Number(event.target.value))
                          }
                        />
                        <button
                          type="button"
                          onClick={() => updateTrimStart(currentTime)}
                        >
                          Use current
                        </button>
                      </label>

                      <label className="rv-slider">
                        <span>End</span>
                        <input
                          type="range"
                          min={0}
                          max={videoDuration}
                          step={0.1}
                          value={trimEnd}
                          onChange={(event) =>
                            updateTrimEnd(Number(event.target.value))
                          }
                        />
                        <button
                          type="button"
                          onClick={() => updateTrimEnd(currentTime)}
                        >
                          Use current
                        </button>
                      </label>
                    </div>
                  )}

                  <div className="rv-section">
                    <h3>Output format</h3>

                    <div className="rv-segment two">
                      {(["mp4", "webm"] as Format[]).map((item) => (
                        <button
                          type="button"
                          key={item}
                          className={format === item ? "active" : ""}
                          onClick={() => setFormat(item)}
                        >
                          <strong>{item.toUpperCase()}</strong>
                          <small>
                            {item === "mp4"
                              ? "H.264 · works everywhere"
                              : "VP8 · web friendly"}
                          </small>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rv-section">
                    <h3>Quality</h3>

                    <div className="rv-segment three">
                      {(Object.keys(QUALITY_OPTIONS) as Quality[]).map(
                        (item) => (
                          <button
                            type="button"
                            key={item}
                            className={quality === item ? "active" : ""}
                            onClick={() => setQuality(item)}
                          >
                            <strong>{QUALITY_OPTIONS[item].label}</strong>
                            <small>{QUALITY_OPTIONS[item].hint}</small>
                          </button>
                        )
                      )}
                    </div>
                  </div>

                  <div className="rv-section">
                    <h3>Resolution</h3>

                    <div className="rv-chips">
                      {RESOLUTION_OPTIONS.map((item) => (
                        <button
                          type="button"
                          key={item.value}
                          className={resolution === item.value ? "active" : ""}
                          onClick={() => setResolution(item.value)}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rv-section">
                    <h3>Playback speed</h3>

                    <div className="rv-chips">
                      {SPEED_OPTIONS.map((item) => (
                        <button
                          type="button"
                          key={item}
                          className={speed === item ? "active" : ""}
                          onClick={() => setSpeed(item)}
                        >
                          {item}x
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="rv-section">
                    <h3>Audio &amp; privacy</h3>

                    <div className="rv-toggles">
                      {toggles.map((item) => (
                        <label key={item.key} className="rv-toggle">
                          <input
                            type="checkbox"
                            checked={item.checked}
                            onChange={(event) =>
                              item.onChange(event.target.checked)
                            }
                          />
                          <span className="rv-switch" />
                          <span className="rv-toggle-text">
                            <strong>{item.label}</strong>
                            <small>{item.hint}</small>
                          </span>
                        </label>
                      ))}
                    </div>
                  </div>
                </fieldset>
              </div>
            )}

            {!outputUrl && !processing && (
              <button
                type="button"
                className="rv-primary"
                onClick={startProcessing}
                disabled={loadingFFmpeg}
              >
                {loadingFFmpeg ? "Loading engine..." : "Rotate & Export Video"}
              </button>
            )}

            {processing && (
              <div className="rv-progress-area">
                <div className="rv-progress-heading">
                  <span>{status || "Processing..."}</span>
                  <strong>{progress}%</strong>
                </div>

                <div className="rv-progress">
                  <div
                    className="rv-progress-fill"
                    style={{ width: `${progress}%` }}
                  />
                </div>

                <div className="rv-progress-meta">
                  <small>
                    Elapsed {formatTime(elapsed)}
                    {eta !== null && ` · about ${formatTime(eta)} left`}
                  </small>
                  <small>Keep this tab open until processing is complete.</small>
                </div>

                <button
                  type="button"
                  className="rv-secondary"
                  onClick={cancelProcessing}
                >
                  Cancel
                </button>
              </div>
            )}
          </>
        )}

        {status && !processing && !outputUrl && (
          <div className="rv-status">{status}</div>
        )}

        {error && <div className="rv-error">{error}</div>}

        <div className="rv-privacy">
          <span>🔒</span>
          Video processing runs locally in your browser. Your files are never
          uploaded.
        </div>
      </div>

      <div className="rv-card rv-help">
        <h3>How to rotate a video</h3>

        <ol>
          <li>Upload or drag &amp; drop the video you want to fix.</li>
          <li>Rotate or flip it and watch the live preview update.</li>
          <li>Optionally trim, resize, change speed or remove audio.</li>
          <li>Click Rotate &amp; Export, then download your video.</li>
        </ol>

        <h3>What you can do</h3>

        <div className="rv-help-grid">
          <div>
            <strong>Rotate 90° / 180° / 270°</strong>
            <span>Fix sideways or upside-down phone videos.</span>
          </div>
          <div>
            <strong>Flip &amp; mirror</strong>
            <span>Mirror horizontally or flip vertically.</span>
          </div>
          <div>
            <strong>Trim</strong>
            <span>Keep only the part of the video you need.</span>
          </div>
          <div>
            <strong>Resize</strong>
            <span>Export in 1080p, 720p, 480p or 360p.</span>
          </div>
          <div>
            <strong>Speed</strong>
            <span>Slow down to 0.5x or speed up to 2x.</span>
          </div>
          <div>
            <strong>MP4 &amp; WebM</strong>
            <span>Pick the format that suits your platform.</span>
          </div>
        </div>

        <p>
          Large videos can take longer to process and use significant browser
          memory. For faster results choose Fast quality or a lower resolution.
          WebM export is slower than MP4 in the browser.
        </p>
      </div>

      <style jsx>{`
        .rv-tool {
          display: grid;
          gap: 22px;
          color: #222;
        }

        .rv-card {
          padding: 28px;
          background: #fff;
          border: 1px solid #ececec;
          border-radius: 20px;
          box-shadow: 0 8px 32px rgba(230, 74, 20, 0.06);
        }

        .rv-heading {
          display: flex;
          justify-content: space-between;
          gap: 16px;
        }

        .rv-eyebrow {
          display: inline-block;
          padding: 5px 10px;
          color: #e64a14;
          background: #fff0e9;
          border-radius: 20px;
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 1.2px;
        }

        .rv-heading h2 {
          margin: 12px 0 8px;
          font-size: 27px;
          font-weight: 800;
          letter-spacing: -0.4px;
        }

        .rv-heading p {
          max-width: 640px;
          margin: 0;
          color: #777;
          line-height: 1.65;
        }

        .rv-icon {
          display: grid;
          place-items: center;
          flex-shrink: 0;
          width: 54px;
          height: 54px;
          color: #fff;
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          border-radius: 16px;
          box-shadow: 0 8px 20px rgba(255, 90, 31, 0.3);
          font-size: 32px;
        }

        .rv-upload {
          display: flex;
          align-items: center;
          flex-direction: column;
          gap: 10px;
          margin-top: 26px;
          padding: 46px 18px;
          text-align: center;
          border: 2px dashed #ffc4ad;
          border-radius: 16px;
          background: linear-gradient(180deg, #fffaf7, #fff3ec);
          cursor: pointer;
          transition: border-color 0.2s, background 0.2s, transform 0.2s;
        }

        .rv-upload:hover,
        .rv-upload.dragging {
          border-color: #ff5a1f;
          background: #fff1e9;
          transform: translateY(-1px);
        }

        .rv-upload input {
          display: none;
        }

        .rv-upload-icon {
          display: grid;
          place-items: center;
          width: 56px;
          height: 56px;
          border-radius: 50%;
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          box-shadow: 0 8px 18px rgba(255, 90, 31, 0.32);
          color: #fff;
          font-size: 28px;
        }

        .rv-upload strong {
          font-size: 16px;
        }

        .rv-upload span:not(.rv-upload-icon) {
          color: #777;
          font-size: 13px;
        }

        .rv-upload small {
          color: #999;
          font-size: 12px;
        }

        .rv-file-info {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-top: 24px;
          padding: 14px 16px;
          background: #fafafa;
          border: 1px solid #eee;
          border-radius: 12px;
        }

        .rv-file-info div {
          display: grid;
          gap: 5px;
          min-width: 0;
        }

        .rv-file-info strong {
          overflow-wrap: anywhere;
          font-size: 13px;
        }

        .rv-file-info span {
          color: #888;
          font-size: 12px;
        }

        .rv-remove {
          flex-shrink: 0;
          padding: 8px 13px;
          color: #b42318;
          background: #fff0ef;
          border: 0;
          border-radius: 8px;
          font-weight: 600;
          cursor: pointer;
        }

        .rv-remove:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .rv-workspace {
          display: grid;
          grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
          gap: 22px;
          margin-top: 20px;
          align-items: start;
        }

        .rv-left {
          display: grid;
          gap: 14px;
          position: sticky;
          top: 16px;
        }

        .rv-preview {
          display: grid;
          gap: 12px;
          justify-items: center;
          padding: 16px;
          background: #171717;
          border-radius: 14px;
        }

        .rv-preview-label {
          justify-self: start;
          color: #bbb;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 1px;
        }

        .rv-stage {
          position: relative;
          overflow: hidden;
          max-width: 100%;
          background: #000;
          border-radius: 9px;
        }

        .rv-stage video {
          position: absolute;
          top: 50%;
          left: 50%;
          height: auto;
          cursor: pointer;
          transform-origin: center;
          transition: transform 0.3s ease;
        }

        .rv-result-video {
          display: block;
          width: 100%;
          max-height: 420px;
          background: #000;
          border-radius: 9px;
        }

        .rv-no-preview {
          display: grid;
          gap: 8px;
          padding: 30px 18px;
          color: #ddd;
          text-align: center;
          line-height: 1.6;
          font-size: 13px;
        }

        .rv-no-preview strong {
          color: #fff;
          font-size: 15px;
        }

        .rv-player {
          display: flex;
          align-items: center;
          gap: 10px;
          width: 100%;
          color: #ddd;
          font-size: 12px;
        }

        .rv-player button {
          flex-shrink: 0;
          width: 34px;
          height: 34px;
          color: #fff;
          background: #ff5a1f;
          border: 0;
          border-radius: 50%;
          font-size: 12px;
          cursor: pointer;
        }

        .rv-player button:last-child {
          background: #333;
        }

        .rv-player input {
          flex: 1;
          min-width: 0;
          accent-color: #ff5a1f;
        }

        .rv-player span {
          flex-shrink: 0;
          font-variant-numeric: tabular-nums;
        }

        .rv-right {
          display: grid;
          gap: 18px;
          min-width: 0;
          margin: 0;
          padding: 0;
          border: 0;
        }

        .rv-right:disabled {
          opacity: 0.6;
        }

        .rv-section h3 {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          margin: 0 0 10px;
          font-size: 14px;
          font-weight: 800;
        }

        .rv-section h3 small {
          color: #e64a14;
          font-size: 12px;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
        }

        .rv-actions {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 8px;
        }

        .rv-actions button {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 4px;
          padding: 10px 4px;
          color: #333;
          background: #fafafa;
          border: 1px solid #e7e7e7;
          border-radius: 11px;
          font-size: 11.5px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.15s;
        }

        .rv-actions button span {
          font-size: 22px;
          line-height: 1;
        }

        .rv-actions button:hover {
          border-color: #ffb496;
          background: #fff5f0;
        }

        .rv-actions button.on {
          color: #e64a14;
          background: #fff5f0;
          border: 2px solid #ff5a1f;
        }

        .rv-slider {
          display: grid;
          grid-template-columns: 42px minmax(0, 1fr) auto;
          align-items: center;
          gap: 10px;
          margin-bottom: 8px;
          font-size: 12px;
          color: #666;
        }

        .rv-slider input {
          accent-color: #ff5a1f;
          min-width: 0;
        }

        .rv-slider button {
          padding: 6px 9px;
          color: #e64a14;
          background: #fff0e9;
          border: 0;
          border-radius: 7px;
          font-size: 11px;
          font-weight: 700;
          cursor: pointer;
        }

        .rv-segment {
          display: grid;
          gap: 8px;
        }

        .rv-segment.two {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }

        .rv-segment.three {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }

        .rv-segment button {
          display: grid;
          gap: 4px;
          padding: 11px 8px;
          color: #333;
          background: #fafafa;
          border: 1px solid #e7e7e7;
          border-radius: 11px;
          text-align: center;
          cursor: pointer;
        }

        .rv-segment button strong {
          font-size: 14px;
        }

        .rv-segment button small {
          color: #888;
          font-size: 10.5px;
          line-height: 1.35;
        }

        .rv-segment button.active {
          background: #fff5f0;
          border: 2px solid #ff5a1f;
          color: #e64a14;
        }

        .rv-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .rv-chips button {
          padding: 8px 14px;
          color: #444;
          background: #fafafa;
          border: 1px solid #e7e7e7;
          border-radius: 20px;
          font-size: 12.5px;
          font-weight: 600;
          cursor: pointer;
        }

        .rv-chips button.active {
          color: #fff;
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          border-color: transparent;
        }

        .rv-toggles {
          display: grid;
          gap: 8px;
        }

        .rv-toggle {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 11px 13px;
          background: #fafafa;
          border: 1px solid #eee;
          border-radius: 11px;
          cursor: pointer;
        }

        .rv-toggle input {
          display: none;
        }

        .rv-switch {
          position: relative;
          flex-shrink: 0;
          width: 38px;
          height: 22px;
          background: #d6d6d6;
          border-radius: 20px;
          transition: background 0.2s;
        }

        .rv-switch::after {
          content: "";
          position: absolute;
          top: 3px;
          left: 3px;
          width: 16px;
          height: 16px;
          background: #fff;
          border-radius: 50%;
          transition: transform 0.2s;
        }

        .rv-toggle input:checked + .rv-switch {
          background: #ff5a1f;
        }

        .rv-toggle input:checked + .rv-switch::after {
          transform: translateX(16px);
        }

        .rv-toggle-text {
          display: grid;
          gap: 2px;
        }

        .rv-toggle-text strong {
          font-size: 13px;
        }

        .rv-toggle-text small {
          color: #888;
          font-size: 11.5px;
        }

        .rv-note {
          padding: 12px 14px;
          color: #65502b;
          background: #fff8e9;
          border: 1px solid #f3e4bd;
          border-radius: 10px;
          font-size: 12.5px;
          line-height: 1.6;
        }

        .rv-primary,
        .rv-secondary {
          width: 100%;
          min-height: 50px;
          padding: 12px 18px;
          border: 0;
          border-radius: 11px;
          font-size: 14.5px;
          font-weight: 750;
          cursor: pointer;
          transition: transform 0.15s, box-shadow 0.15s, background 0.15s;
        }

        .rv-primary {
          margin-top: 20px;
          color: #fff;
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          box-shadow: 0 8px 20px rgba(255, 90, 31, 0.28);
        }

        .rv-primary:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 10px 24px rgba(230, 74, 20, 0.36);
        }

        .rv-primary:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .rv-secondary {
          margin-top: 10px;
          color: #333;
          background: #f1f1f1;
        }

        .rv-secondary:hover {
          background: #e8e8e8;
        }

        .rv-two {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }

        .rv-progress-area {
          margin-top: 22px;
        }

        .rv-progress-heading {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 9px;
          font-size: 13px;
        }

        .rv-progress-heading strong {
          color: #e64a14;
        }

        .rv-progress {
          height: 10px;
          overflow: hidden;
          background: #eee;
          border-radius: 20px;
        }

        .rv-progress-fill {
          height: 100%;
          background: linear-gradient(90deg, #ff5a1f, #e64a14);
          border-radius: 20px;
          transition: width 0.25s;
        }

        .rv-progress-meta {
          display: flex;
          flex-wrap: wrap;
          justify-content: space-between;
          gap: 6px;
          margin-top: 9px;
        }

        .rv-progress-meta small {
          color: #888;
          font-size: 12px;
        }

        .rv-result {
          display: grid;
          gap: 16px;
          margin-top: 20px;
        }

        .rv-success {
          display: flex;
          align-items: center;
          gap: 14px;
          padding: 16px;
          background: #f3fbf5;
          border: 1px solid #d5efdc;
          border-radius: 13px;
        }

        .rv-success-icon {
          display: grid;
          place-items: center;
          flex-shrink: 0;
          width: 42px;
          height: 42px;
          color: #fff;
          background: #24964c;
          border-radius: 50%;
          font-size: 22px;
          font-weight: 800;
        }

        .rv-success div:last-child {
          display: grid;
          gap: 4px;
        }

        .rv-success strong {
          font-size: 16px;
        }

        .rv-success span {
          color: #647568;
          font-size: 13px;
          line-height: 1.5;
        }

        .rv-stats {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 10px;
        }

        .rv-stats div {
          display: grid;
          gap: 5px;
          padding: 13px;
          background: #fafafa;
          border: 1px solid #eee;
          border-radius: 11px;
        }

        .rv-stats small {
          color: #888;
          font-size: 11px;
        }

        .rv-stats strong {
          font-size: 14px;
        }

        .rv-result .rv-primary {
          margin-top: 4px;
        }

        .rv-result .rv-secondary {
          margin-top: 0;
        }

        .rv-status,
        .rv-error {
          margin-top: 16px;
          padding: 13px 14px;
          border-radius: 10px;
          font-size: 13px;
          line-height: 1.6;
        }

        .rv-status {
          color: #65502b;
          background: #fff8e9;
        }

        .rv-error {
          color: #a32222;
          background: #fff0f0;
          border: 1px solid #ffd4d4;
        }

        .rv-privacy {
          display: flex;
          justify-content: center;
          align-items: center;
          gap: 8px;
          margin-top: 20px;
          color: #777;
          font-size: 12px;
          text-align: center;
        }

        .rv-help h3 {
          margin: 0 0 13px;
          font-size: 18px;
          font-weight: 800;
        }

        .rv-help ol {
          padding-left: 22px;
          margin: 0 0 24px;
          color: #555;
          line-height: 1.9;
        }

        .rv-help-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
        }

        .rv-help-grid div {
          display: grid;
          gap: 7px;
          padding: 14px;
          background: #fafafa;
          border: 1px solid #eee;
          border-radius: 11px;
        }

        .rv-help-grid strong {
          font-size: 13px;
        }

        .rv-help-grid span {
          color: #777;
          font-size: 12px;
          line-height: 1.5;
        }

        .rv-help p {
          margin: 20px 0 0;
          color: #777;
          font-size: 13px;
          line-height: 1.7;
        }

        @media (max-width: 900px) {
          .rv-workspace {
            grid-template-columns: 1fr;
          }

          .rv-left {
            position: static;
          }
        }

        @media (max-width: 600px) {
          .rv-card {
            padding: 18px;
          }

          .rv-heading h2 {
            font-size: 22px;
          }

          .rv-icon {
            width: 44px;
            height: 44px;
            font-size: 26px;
          }

          .rv-stats,
          .rv-two {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .rv-help-grid {
            grid-template-columns: 1fr;
          }

          .rv-slider {
            grid-template-columns: 36px minmax(0, 1fr);
          }

          .rv-slider button {
            grid-column: 2;
            justify-self: start;
          }

          .rv-segment.three button small {
            display: none;
          }
        }
      `}</style>
    </div>
  );
}