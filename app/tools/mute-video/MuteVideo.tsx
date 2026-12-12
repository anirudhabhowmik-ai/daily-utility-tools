"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";

/* ------------------------------------------------------------------ */
/*  Config                                                             */
/* ------------------------------------------------------------------ */

const MAX_FILE_SIZE = 250 * 1024 * 1024; // 250 MB
const MAX_DURATION = 10 * 60; // 10 minutes

// Note: AVI and MKV are included, but browser support is highly limited.
const VIDEO_EXTENSIONS =
  /\.(mp4|m4v|webm|mov|ogv|ogg|mkv|3gp|3g2|ts|mts|m2ts)$/i;

type VideoElementWithCapture = HTMLVideoElement & {
  captureStream?: () => MediaStream;
  mozCaptureStream?: () => MediaStream;
};

type CanvasWithCapture = HTMLCanvasElement & {
  captureStream?: (frameRate?: number) => MediaStream;
};

type Phase = "idle" | "preparing" | "recording" | "finalizing";
type TabId = "original" | "silent";

interface FormatOption {
  id: string;
  label: string;
  mime: string;
  ext: string;
}

const FORMAT_CANDIDATES: FormatOption[] = [
  {
    id: "mp4-h264",
    label: "MP4 · H.264",
    mime: "video/mp4;codecs=avc1.42E01E",
    ext: "mp4",
  },
  {
    id: "webm-vp9",
    label: "WebM · VP9",
    mime: "video/webm;codecs=vp9",
    ext: "webm",
  },
  {
    id: "webm-vp8",
    label: "WebM · VP8",
    mime: "video/webm;codecs=vp8",
    ext: "webm",
  },
  { id: "webm", label: "WebM", mime: "video/webm", ext: "webm" },
  { id: "mp4", label: "MP4", mime: "video/mp4", ext: "mp4" },
];

interface QualityOption {
  id: string;
  label: string;
  hint: string;
  factor: number;
}

const QUALITY_OPTIONS: QualityOption[] = [
  { id: "high", label: "High", hint: "Best visual quality", factor: 1.35 },
  { id: "balanced", label: "Balanced", hint: "Recommended", factor: 0.75 },
  { id: "compact", label: "Compact", hint: "Smaller file", factor: 0.35 },
];

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";

  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;

  return h > 0
    ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
    : `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatSize(bytes: number) {
  if (!bytes || bytes <= 0) return "0 KB";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024)
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function computeBitrate(width: number, height: number, factor: number) {
  const pixels = Math.max(640 * 360, (width || 1280) * (height || 720));
  const raw = pixels * 4 * factor;
  return Math.round(Math.min(28_000_000, Math.max(700_000, raw)));
}

function seekToStart(video: HTMLVideoElement) {
  return new Promise<void>((resolve, reject) => {
    if (!video.currentTime) {
      resolve();
      return;
    }

    const cleanup = () => {
      video.removeEventListener("seeked", handleSeeked);
      video.removeEventListener("error", handleError);
    };

    const handleSeeked = () => {
      cleanup();
      resolve();
    };

    const handleError = () => {
      cleanup();
      reject(new Error("Could not seek to the beginning of the video."));
    };

    video.addEventListener("seeked", handleSeeked);
    video.addEventListener("error", handleError);

    try {
      video.currentTime = 0;
    } catch {
      cleanup();
      resolve();
    }
  });
}

function waitForReady(video: HTMLVideoElement) {
  if (video.readyState >= 2) return Promise.resolve();

  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener("loadeddata", handleLoaded);
      video.removeEventListener("error", handleError);
    };

    const handleLoaded = () => {
      cleanup();
      resolve();
    };

    const handleError = () => {
      cleanup();
      reject(new Error("Could not load this video file."));
    };

    video.addEventListener("loadeddata", handleLoaded);
    video.addEventListener("error", handleError);

    try {
      video.load();
    } catch {
      cleanup();
      resolve();
    }
  });
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function MuteVideo() {
  /* ---------------- refs ---------------- */
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const originalUrlRef = useRef<string | null>(null);
  const outputUrlRef = useRef<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const sourceStreamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawRafRef = useRef<number | null>(null);

  const chunksRef = useRef<Blob[]>([]);
  const processingRef = useRef(false);
  const runIdRef = useRef(0);

  const tickRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);

  const selectFileRef = useRef<(file?: File | null) => void>(() => {});

  /* ---------------- state ---------------- */
  const [file, setFile] = useState<File | null>(null);
  const [originalUrl, setOriginalUrl] = useState("");
  const [thumbUrl, setThumbUrl] = useState("");

  const [outputUrl, setOutputUrl] = useState("");
  const [outputBlob, setOutputBlob] = useState<Blob | null>(null);
  const [outputExt, setOutputExt] = useState("webm");
  const [outputLabel, setOutputLabel] = useState("");

  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [resolution, setResolution] = useState({ w: 0, h: 0 });

  const [processing, setProcessing] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [elapsed, setElapsed] = useState(0);

  const [error, setError] = useState("");
  const [videoError, setVideoError] = useState(""); // New: specific for media errors
  const [status, setStatus] = useState("");

  const [dragging, setDragging] = useState(false);
  const [tab, setTab] = useState<TabId>("original");

  const [formats, setFormats] = useState<FormatOption[]>([]);
  const [formatId, setFormatId] = useState("");
  const [qualityId, setQualityId] = useState("balanced");
  const [nativeCapture, setNativeCapture] = useState(true);
  const [canvasCapture, setCanvasCapture] = useState(true);

  /* ---------------- derived ---------------- */
  const activeFormat = useMemo(
    () => formats.find((item) => item.id === formatId) ?? formats[0],
    [formats, formatId]
  );

  const activeQuality = useMemo(
    () =>
      QUALITY_OPTIONS.find((item) => item.id === qualityId) ??
      QUALITY_OPTIONS[1],
    [qualityId]
  );

  const targetBitrate = useMemo(
    () =>
      computeBitrate(resolution.w, resolution.h, activeQuality.factor),
    [resolution, activeQuality]
  );

  const estimatedSize = useMemo(
    () => (duration > 0 ? (targetBitrate * duration) / 8 : 0),
    [targetBitrate, duration]
  );

  const eta = useMemo(() => {
    if (!processing || progress <= 2 || progress >= 100) return 0;
    return (elapsed * (100 - progress)) / progress;
  }, [processing, progress, elapsed]);

  const canProcess =
    !!file &&
    duration > 0 &&
    duration <= MAX_DURATION &&
    !processing &&
    !videoError &&
    !!activeFormat;

  /* ---------------- small utilities ---------------- */

  const stopTicker = () => {
    if (tickRef.current !== null) {
      window.clearInterval(tickRef.current);
      tickRef.current = null;
    }
  };

  const startTicker = () => {
    stopTicker();
    startedAtRef.current = performance.now();
    setElapsed(0);
    tickRef.current = window.setInterval(() => {
      setElapsed((performance.now() - startedAtRef.current) / 1000);
    }, 300);
  };

  const stopDrawLoop = () => {
    if (drawRafRef.current !== null) {
      cancelAnimationFrame(drawRafRef.current);
      drawRafRef.current = null;
    }
    canvasRef.current = null;
  };

  const clearSourceStream = () => {
    sourceStreamRef.current?.getTracks().forEach((track) => track.stop());
    sourceStreamRef.current = null;
  };

  const clearOutput = () => {
    if (outputUrlRef.current) {
      URL.revokeObjectURL(outputUrlRef.current);
      outputUrlRef.current = null;
    }
    setOutputUrl("");
    setOutputBlob(null);
    setOutputLabel("");
  };

  /* ---------------- mount effects ---------------- */

  useEffect(() => {
    let supported: FormatOption[] = [];

    if (typeof window !== "undefined" && typeof MediaRecorder !== "undefined") {
      supported = FORMAT_CANDIDATES.filter((option) => {
        try {
          return MediaRecorder.isTypeSupported(option.mime);
        } catch {
          return false;
        }
      });
    }

    setFormats(supported);
    setFormatId((prev) =>
      supported.some((item) => item.id === prev)
        ? prev
        : supported[0]?.id ?? ""
    );

    if (typeof document !== "undefined") {
      const probe = document.createElement("video") as VideoElementWithCapture;
      setNativeCapture(
        typeof probe.captureStream === "function" ||
          typeof probe.mozCaptureStream === "function"
      );

      const canvas = document.createElement("canvas") as CanvasWithCapture;
      setCanvasCapture(typeof canvas.captureStream === "function");
    }
  }, []);

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const pasted = event.clipboardData?.files?.[0];
      if (pasted) selectFileRef.current(pasted);
    };

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, []);

  useEffect(() => {
    return () => {
      processingRef.current = false;

      if (tickRef.current !== null) window.clearInterval(tickRef.current);
      if (drawRafRef.current !== null)
        cancelAnimationFrame(drawRafRef.current);

      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        try {
          recorder.stop();
        } catch {
          /* already stopped */
        }
      }

      sourceStreamRef.current?.getTracks().forEach((t) => t.stop());

      if (originalUrlRef.current) URL.revokeObjectURL(originalUrlRef.current);
      if (outputUrlRef.current) URL.revokeObjectURL(outputUrlRef.current);
    };
  }, []);

  /* ---------------- file selection ---------------- */

  const selectFile = (selected?: File | null) => {
    if (!selected) return;

    if (processingRef.current) {
      setError("Please wait until the current recording finishes.");
      return;
    }

    const looksLikeVideo =
      selected.type.startsWith("video/") ||
      VIDEO_EXTENSIONS.test(selected.name);

    if (!looksLikeVideo) {
      setError("That file does not look like a video. Please pick a video file.");
      return;
    }

    if (selected.size > MAX_FILE_SIZE) {
      setError(
        `This file is ${formatSize(
          selected.size
        )}. The maximum supported size is 250 MB.`
      );
      return;
    }

    setError("");
    setVideoError("");
    setStatus("");
    clearOutput();
    setTab("original");

    if (originalUrlRef.current) {
      URL.revokeObjectURL(originalUrlRef.current);
    }

    const url = URL.createObjectURL(selected);
    originalUrlRef.current = url;

    setThumbUrl("");
    setOriginalUrl(url);
    setFile(selected);
    setDuration(0);
    setCurrentTime(0);
    setResolution({ w: 0, h: 0 });
    setProgress(0);
    setElapsed(0);
    setStatus("Video loaded — ready to remove the audio.");
  };

  selectFileRef.current = selectFile;

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    selectFile(event.target.files?.[0]);
    event.target.value = "";
  };

  /* ---------------- media events ---------------- */

  const handleLoadedMetadata = () => {
    const video = videoRef.current;
    if (!video) return;

    const rawDuration = video.duration;
    const safeDuration = Number.isFinite(rawDuration) ? rawDuration : 0;

    setDuration(safeDuration);
    setResolution({ w: video.videoWidth, h: video.videoHeight });

    if (!safeDuration && !videoError) {
      // Sometimes streams or unsupported formats fail to load duration
      setVideoError("Could not read the video duration. The format might be unsupported.");
      return;
    }

    if (safeDuration > MAX_DURATION) {
      setError(
        `This video is ${formatTime(
          safeDuration
        )} long. The maximum supported duration is 10 minutes.`
      );
    }
  };

  const handleVideoError = () => {
    const video = videoRef.current;
    if (!video) return;

    // If the user selects a new file, don't show an error for the old one
    if (!video.currentSrc && !video.src) return;

    let errorMsg = "This video format is not supported by your browser.";
    
    // Check if it's likely an AVI/MKV based on the file name
    if (file && /\.(avi|mkv|flv|wmv)$/i.test(file.name)) {
      errorMsg = `Your browser cannot play .${file.name.split('.').pop()} files natively. Please convert it to MP4 or WebM first.`;
    } else if (video.error) {
      if (video.error.code === 4) {
        errorMsg = "The video format is not supported or the file is corrupt.";
      } else if (video.error.code === 3) {
        errorMsg = "The video could not be decoded. It might use an unsupported codec.";
      }
    }

    setVideoError(errorMsg);
    setDuration(0); // Ensure button is disabled
    setStatus("");
  };

  const handleLoadedData = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    // Clear any previous video errors on successful load
    setVideoError("");

    try {
      const width = 360;
      const height = Math.round(
        (video.videoHeight / video.videoWidth) * width
      );

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height || 200;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      setThumbUrl(canvas.toDataURL("image/jpeg", 0.72));
    } catch {
      /* thumbnail is optional */
    }
  };

  const handleTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;

    setCurrentTime(video.currentTime);

    if (processingRef.current && video.duration > 0) {
      setProgress(
        Math.min(99, (video.currentTime / video.duration) * 100)
      );
    }
  };

  const handleVideoEnded = () => {
    if (!processingRef.current) return;

    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        /* ignore */
      }
    }
  };

  /* ---------------- processing ---------------- */

  const processVideo = async () => {
    const video = videoRef.current;

    if (!file || !video) {
      setError("Please upload a video first.");
      return;
    }

    if (processingRef.current) return;

    if (videoError) {
      setError(videoError);
      return;
    }

    if (!activeFormat) {
      setError(
        "This browser does not support any video recording format. Please try Chrome or Edge."
      );
      return;
    }

    if (typeof MediaRecorder === "undefined") {
      setError("MediaRecorder is not supported in this browser.");
      return;
    }

    if (!Number.isFinite(video.duration) || video.duration <= 0) {
      setError("The video duration could not be detected.");
      return;
    }

    if (video.duration > MAX_DURATION) {
      setError("Videos longer than 10 minutes are not supported.");
      return;
    }

    if (!nativeCapture && !canvasCapture) {
      setError(
        "This browser cannot capture video frames. Please use a recent version of Chrome, Edge, Firefox or Safari."
      );
      return;
    }

    const runId = ++runIdRef.current;

    processingRef.current = true;
    setProcessing(true);
    setPhase("preparing");
    setProgress(0);
    setElapsed(0);
    setError("");
    setStatus("");
    setTab("original");
    clearOutput();

    chunksRef.current = [];

    let recorder: MediaRecorder | null = null;

    try {
      video.pause();
      video.muted = true;

      await seekToStart(video);
      await waitForReady(video);

      /* ---------- build the (silent) source stream ---------- */

      let stream: MediaStream;

      if (nativeCapture) {
        const captureVideo = video as VideoElementWithCapture;
        const captured =
          captureVideo.captureStream?.() ??
          captureVideo.mozCaptureStream?.();

        if (!captured) throw new Error("Could not capture the video stream.");
        stream = captured;
      } else {
        const canvas = document.createElement("canvas") as CanvasWithCapture;
        canvas.width = video.videoWidth || 1280;
        canvas.height = video.videoHeight || 720;

        const ctx = canvas.getContext("2d");
        if (!ctx) {
          throw new Error("Canvas rendering is not available in this browser.");
        }

        canvasRef.current = canvas;

        const draw = () => {
          if (!processingRef.current) return;
          try {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          } catch {
            /* frame not ready yet */
          }
          drawRafRef.current = requestAnimationFrame(draw);
        };
        draw();

        if (typeof canvas.captureStream !== "function") {
          throw new Error("Canvas capture is not supported in this browser.");
        }

        stream = canvas.captureStream(30);
      }

      sourceStreamRef.current = stream;

      const videoTracks = stream.getVideoTracks();
      if (!videoTracks.length) {
        throw new Error("No video track was found in this file.");
      }

      // Audio tracks are deliberately excluded → the output is silent.
      const silentStream = new MediaStream(videoTracks);

      /* ---------- recorder ---------- */

      const bitrate = computeBitrate(
        video.videoWidth,
        video.videoHeight,
        activeQuality.factor
      );

      recorder = new MediaRecorder(silentStream, {
        mimeType: activeFormat.mime,
        videoBitsPerSecond: bitrate,
      });

      recorderRef.current = recorder;

      let settle: ((blob: Blob | null) => void) | null = null;

      const stopped = new Promise<Blob | null>((resolve) => {
        settle = resolve;
      });

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onerror = () => {
        settle?.(null);
      };

      recorder.onstop = () => {
        if (!chunksRef.current.length) {
          settle?.(null);
          return;
        }
        settle?.(
          new Blob(chunksRef.current, { type: activeFormat.mime })
        );
      };

      recorder.start(1000);

      setPhase("recording");
      startTicker();

      try {
        await video.play();
      } catch {
        throw new Error(
          "Playback was blocked by the browser. Press “Remove audio” again to retry."
        );
      }

      const blob = await stopped;

      if (!processingRef.current) return; // cancelled

      if (!blob || blob.size === 0) {
        throw new Error(
          "The output video is empty. Please try a different file or format."
        );
      }

      setPhase("finalizing");
      setProgress(100);

      const url = URL.createObjectURL(blob);
      outputUrlRef.current = url;

      setOutputUrl(url);
      setOutputBlob(blob);
      setOutputExt(activeFormat.ext);
      setOutputLabel(activeFormat.label);
      setTab("silent");
      setStatus("Audio removed successfully — your silent video is ready.");
    } catch (err) {
      if (runIdRef.current === runId) {
        setError(
          err instanceof Error
            ? err.message
            : "Unable to process this video. Please try another file."
        );
      }
    } finally {
      processingRef.current = false;
      stopTicker();
      stopDrawLoop();

      const activeRecorder = recorderRef.current;
      recorderRef.current = null;

      if (activeRecorder && activeRecorder.state !== "inactive") {
        activeRecorder.ondataavailable = null;
        activeRecorder.onstop = null;
        activeRecorder.onerror = null;
        try {
          activeRecorder.stop();
        } catch {
          /* ignore */
        }
      }

      clearSourceStream();

      if (videoRef.current) {
        videoRef.current.muted = false;
        videoRef.current.pause();
      }

      if (runIdRef.current === runId) {
        setProcessing(false);
        setPhase("idle");
      }
    }
  };

  /* ---------------- cancel / reset / download ---------------- */

  const cancelProcessing = () => {
    if (!processingRef.current) return;

    processingRef.current = false;

    stopTicker();
    stopDrawLoop();
    videoRef.current?.pause();

    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        /* ignore */
      }
    }

    setProcessing(false);
    setPhase("idle");
    setProgress(0);
    setElapsed(0);
    setStatus("");
    setError("Processing cancelled — no output video was created.");
  };

  const resetTool = () => {
    if (processingRef.current) cancelProcessing();

    stopTicker();
    stopDrawLoop();
    clearSourceStream();

    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder && recorder.state !== "inactive") {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      try {
        recorder.stop();
      } catch {
        /* ignore */
      }
    }

    if (originalUrlRef.current) {
      URL.revokeObjectURL(originalUrlRef.current);
      originalUrlRef.current = null;
    }

    clearOutput();

    setFile(null);
    setOriginalUrl("");
    setThumbUrl("");
    setDuration(0);
    setCurrentTime(0);
    setResolution({ w: 0, h: 0 });
    setProgress(0);
    setElapsed(0);
    setError("");
    setVideoError("");
    setStatus("");
    setTab("original");

    if (inputRef.current) inputRef.current.value = "";
  };

  const downloadVideo = () => {
    if (!outputUrl || !file) return;

    const base = file.name.replace(/\.[^/.]+$/, "") || "video";

    const link = document.createElement("a");
    link.href = outputUrl;
    link.download = `${base}-muted.${outputExt}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const switchTab = (next: TabId) => {
    if (processing) return;
    if (next === "silent" && !outputUrl) return;

    setTab(next);
    if (next === "silent") videoRef.current?.pause();
  };

  const phaseLabel =
    phase === "preparing"
      ? "Preparing video…"
      : phase === "finalizing"
      ? "Finalizing output…"
      : "Removing audio…";

  const compatibilityMode = !nativeCapture;

  /* ---------------- render ---------------- */

  return (
    <div className="mv">
      {/* ---------------- header ---------------- */}
      <header className="mv-head">
        <div className="mv-head-icon" aria-hidden="true">
          🔇
        </div>

        <div className="mv-head-text">
          <h2>Mute Video</h2>
          <p>
            Strip the audio track from any video — entirely inside your
            browser.
          </p>
        </div>

        <div className="mv-head-badges">
          <span className="mv-badge">No upload</span>
          <span className="mv-badge">Private</span>
        </div>
      </header>

      {/* ---------------- upload / workspace ---------------- */}
      {!file ? (
        <div
          className={`mv-drop${dragging ? " is-drag" : ""}`}
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            selectFile(event.dataTransfer.files?.[0]);
          }}
        >
          <div className="mv-drop-icon" aria-hidden="true">
            🎬
          </div>

          <h3>Drop your video here</h3>
          <p className="mv-drop-sub">
            or click to browse · you can also paste a file with Ctrl / Cmd + V
          </p>

          <div className="mv-drop-meta">
            <span>MP4 · MOV · WebM</span>
            <span>Up to 250 MB</span>
            <span>Up to 10 min</span>
          </div>

          <button
            type="button"
            className="mv-btn mv-btn-primary"
            onClick={(event) => {
              event.stopPropagation();
              inputRef.current?.click();
            }}
          >
            Choose video
          </button>

          <input
            ref={inputRef}
            type="file"
            accept="video/mp4,video/webm,video/ogg,video/quicktime"
            hidden
            onChange={handleInputChange}
          />
        </div>
      ) : (
        <>
          {/* ---------------- file bar ---------------- */}
          <div className="mv-file">
            <div className="mv-file-icon">VIDEO</div>

            <div className="mv-file-text">
              <strong title={file.name}>{file.name}</strong>
              <span>
                {formatSize(file.size)}
                {resolution.w > 0 &&
                  ` · ${resolution.w}×${resolution.h}`}
                {duration > 0 && ` · ${formatTime(duration)}`}
              </span>
            </div>

            <div className="mv-file-actions">
              <button
                type="button"
                className="mv-btn mv-btn-ghost"
                onClick={() => inputRef.current?.click()}
                disabled={processing}
              >
                Change
              </button>

              <button
                type="button"
                className="mv-btn mv-btn-ghost mv-btn-danger"
                onClick={resetTool}
              >
                Reset
              </button>
            </div>

            <input
              ref={inputRef}
              type="file"
              accept="video/mp4,video/webm,video/ogg,video/quicktime"
              hidden
              onChange={handleInputChange}
            />
          </div>

          {/* ---------------- workspace ---------------- */}
          <div className="mv-workspace">
            {/* preview column */}
            <div className="mv-preview-card">
              <div className="mv-preview-head">
                <div className="mv-tabs">
                  <button
                    type="button"
                    className={tab === "original" ? "is-active" : ""}
                    onClick={() => switchTab("original")}
                  >
                    Original
                  </button>
                  <button
                    type="button"
                    className={tab === "silent" ? "is-active" : ""}
                    onClick={() => switchTab("silent")}
                    disabled={!outputUrl}
                  >
                    Silent
                  </button>
                </div>

                <span className="mv-preview-tag">
                  {tab === "original"
                    ? processing
                      ? "Processing…"
                      : "Audio included"
                    : "No audio track"}
                </span>
              </div>

              <div className="mv-stage" style={{ position: "relative" }}>
                <video
                  ref={videoRef}
                  src={originalUrl}
                  poster={thumbUrl || undefined}
                  controls={!processing && !videoError}
                  playsInline
                  preload="auto"
                  onLoadedMetadata={handleLoadedMetadata}
                  onLoadedData={handleLoadedData}
                  onError={handleVideoError}
                  onTimeUpdate={handleTimeUpdate}
                  onEnded={handleVideoEnded}
                  className="mv-video"
                  style={{
                    display: tab === "original" ? "block" : "none",
                  }}
                />

                {/* Error Overlay for Unsupported Formats */}
                {videoError && tab === "original" && (
                  <div className="mv-stage-error">
                    <div className="mv-stage-error-icon">⚠️</div>
                    <h4>Cannot play this video</h4>
                    <p>{videoError}</p>
                  </div>
                )}

                {outputUrl && (
                  <video
                    src={outputUrl}
                    controls
                    playsInline
                    className="mv-video"
                    style={{
                      display: tab === "silent" ? "block" : "none",
                    }}
                  />
                )}
              </div>

              <div className="mv-preview-foot">
                <span>
                  {resolution.w > 0
                    ? `${resolution.w} × ${resolution.h}`
                    : "Resolution —"}
                </span>
                <span>
                  {formatTime(currentTime)} / {formatTime(duration)}
                </span>
              </div>
            </div>

            {/* panel column */}
            <aside className="mv-panel">
              {/* settings */}
              <section className="mv-card">
                <div className="mv-card-head">
                  <h3>Output settings</h3>
                  <span>Applied on next run</span>
                </div>

                <div className="mv-field">
                  <label>Format</label>
                  <div className="mv-seg">
                    {formats.length === 0 && (
                      <span className="mv-seg-empty">Detecting…</span>
                    )}
                    {formats.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        className={
                          formatId === option.id ? "is-active" : ""
                        }
                        onClick={() => setFormatId(option.id)}
                        disabled={processing}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <p className="mv-hint">
                    MP4 plays everywhere. WebM produces smaller files.
                  </p>
                </div>

                <div className="mv-field">
                  <label>Quality</label>
                  <div className="mv-seg">
                    {QUALITY_OPTIONS.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        className={
                          qualityId === option.id ? "is-active" : ""
                        }
                        onClick={() => setQualityId(option.id)}
                        disabled={processing}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <p className="mv-hint">
                    {activeQuality.hint} · ~
                    {(targetBitrate / 1_000_000).toFixed(1)} Mbps
                    {estimatedSize > 0 &&
                      ` · ≈ ${formatSize(estimatedSize)}`}
                  </p>
                </div>

                {compatibilityMode && (
                  <p className="mv-note">
                    Compatibility mode is active — frames are re-drawn on a
                    canvas because this browser cannot capture the video
                    element directly.
                  </p>
                )}
              </section>

              {/* action / progress */}
              <section className="mv-card">
                {!processing ? (
                  <button
                    type="button"
                    className="mv-btn mv-btn-primary mv-btn-block"
                    onClick={processVideo}
                    disabled={!canProcess}
                  >
                    <span aria-hidden="true">🔇</span>
                    {outputUrl ? "Process again" : "Remove audio"}
                  </button>
                ) : (
                  <div className="mv-running">
                    <div className="mv-running-head">
                      <strong>{phaseLabel}</strong>
                      <strong className="mv-pct">
                        {Math.round(progress)}%
                      </strong>
                    </div>

                    <div
                      className="mv-progress"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.round(progress)}
                    >
                      <i style={{ width: `${progress}%` }} />
                    </div>

                    <div className="mv-running-meta">
                      <span>
                        {formatTime(currentTime)} / {formatTime(duration)}
                      </span>
                      <span>
                        Elapsed {formatTime(elapsed)}
                        {eta > 1 && ` · ~${formatTime(eta)} left`}
                      </span>
                    </div>

                    <p className="mv-hint">
                      Recording happens in real time. Keep this tab visible
                      and open until it finishes.
                    </p>

                    <button
                      type="button"
                      className="mv-btn mv-btn-ghost mv-btn-block"
                      onClick={cancelProcessing}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </section>

              {/* result */}
              {outputUrl && !processing && (
                <section className="mv-card mv-result">
                  <div className="mv-result-head">
                    <div className="mv-result-icon" aria-hidden="true">
                      ✓
                    </div>
                    <div className="mv-result-text">
                      <strong>Silent video ready</strong>
                      <span>
                        {outputLabel}
                        {outputBlob && ` · ${formatSize(outputBlob.size)}`}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="mv-btn mv-btn-primary mv-btn-block"
                    onClick={downloadVideo}
                  >
                    ↓ Download silent video
                  </button>
                </section>
              )}
            </aside>
          </div>
        </>
      )}

      {/* ---------------- messages ---------------- */}
      {error && (
        <div className="mv-alert mv-alert-error" role="alert">
          <span aria-hidden="true">⚠</span>
          <span>{error}</span>
        </div>
      )}

      {status && !error && (
        <div className="mv-alert mv-alert-ok" role="status">
          <span aria-hidden="true">✓</span>
          <span>{status}</span>
        </div>
      )}

      {/* ---------------- info ---------------- */}
      <details className="mv-notice">
        <summary>How it works &amp; limitations</summary>
        <ul>
          <li>Everything runs locally — your video is never uploaded.</li>
          <li>
            The output contains the video track only; the original audio is
            never recorded.
          </li>
          <li>
            Recording happens in real time, so a 4 minute video takes roughly
            4 minutes.
          </li>
          <li>Keep this browser tab open and visible while processing.</li>
          <li>
            MP4 output is available on browsers that support MP4 recording;
            otherwise WebM is used.
          </li>
          <li>Files like .AVI or .MKV may not be supported by your browser.</li>
          <li>The original file on your device is never modified.</li>
        </ul>
      </details>

      {/* ---------------- styles ---------------- */}
      <style jsx>{`
        .mv {
          --mv1: #ff5a1f;
          --mv2: #e64a14;
          --mv-grad: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
          --mv-ink: #17171b;
          --mv-muted: #71717a;
          --mv-line: #ececf1;
          --mv-soft: #fff6f2;
          width: 100%;
          max-width: 1120px;
          margin: 0 auto;
          color: var(--mv-ink);
          font-size: 14px;
          line-height: 1.55;
        }

        .mv * {
          box-sizing: border-box;
        }

        /* ---------- header ---------- */
        .mv-head {
          display: flex;
          align-items: center;
          gap: 14px;
          margin-bottom: 22px;
          flex-wrap: wrap;
        }

        .mv-head-icon {
          width: 54px;
          height: 54px;
          flex: none;
          border-radius: 17px;
          background: var(--mv-grad);
          color: #fff;
          display: grid;
          place-items: center;
          font-size: 24px;
          box-shadow: 0 16px 32px -14px rgba(255, 90, 31, 0.95);
        }

        .mv-head-text {
          min-width: 0;
        }

        .mv-head-text h2 {
          margin: 0;
          font-size: 22px;
          font-weight: 800;
          letter-spacing: -0.02em;
        }

        .mv-head-text p {
          margin: 3px 0 0;
          color: var(--mv-muted);
          font-size: 13px;
        }

        .mv-head-badges {
          margin-left: auto;
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
        }

        .mv-badge {
          font-size: 11px;
          font-weight: 700;
          padding: 6px 11px;
          border-radius: 999px;
          background: var(--mv-soft);
          color: var(--mv2);
          border: 1px solid rgba(255, 90, 31, 0.18);
          white-space: nowrap;
        }

        /* ---------- dropzone ---------- */
        .mv-drop {
          position: relative;
          padding: 56px 24px;
          border-radius: 22px;
          border: 2px dashed #e3e3ea;
          background: radial-gradient(
            120% 120% at 50% 0%,
            #fff7f3 0%,
            #ffffff 58%
          );
          text-align: center;
          cursor: pointer;
          outline: none;
          transition: border-color 0.2s ease, box-shadow 0.25s ease,
            background 0.2s ease, transform 0.2s ease;
        }

        .mv-drop:hover,
        .mv-drop:focus-visible {
          border-color: var(--mv1);
          box-shadow: 0 24px 60px -36px rgba(255, 90, 31, 0.9);
        }

        .mv-drop.is-drag {
          border-color: var(--mv1);
          background: #fff3ec;
          transform: scale(1.006);
        }

        .mv-drop-icon {
          width: 76px;
          height: 76px;
          margin: 0 auto 18px;
          border-radius: 22px;
          display: grid;
          place-items: center;
          font-size: 32px;
          color: #fff;
          background: var(--mv-grad);
          box-shadow: 0 20px 38px -18px rgba(255, 90, 31, 0.95);
        }

        .mv-drop h3 {
          margin: 0 0 6px;
          font-size: 19px;
          font-weight: 800;
          letter-spacing: -0.01em;
        }

        .mv-drop-sub {
          margin: 0 0 18px;
          color: var(--mv-muted);
          font-size: 13px;
        }

        .mv-drop-meta {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          justify-content: center;
          margin-bottom: 22px;
        }

        .mv-drop-meta span {
          font-size: 11.5px;
          font-weight: 600;
          color: #8a8a95;
          background: #fff;
          border: 1px solid var(--mv-line);
          border-radius: 999px;
          padding: 5px 11px;
        }

        /* ---------- buttons ---------- */
        .mv-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          height: 46px;
          padding: 0 22px;
          border-radius: 12px;
          border: 1px solid transparent;
          font-family: inherit;
          font-size: 14px;
          font-weight: 700;
          cursor: pointer;
          transition: transform 0.15s ease, box-shadow 0.2s ease,
            background 0.2s ease, border-color 0.2s ease, opacity 0.2s ease;
        }

        .mv-btn-primary {
          background: var(--mv-grad);
          color: #fff;
          box-shadow: 0 14px 28px -14px rgba(255, 90, 31, 1);
        }

        .mv-btn-primary:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 18px 32px -14px rgba(255, 90, 31, 1);
        }

        .mv-btn-primary:disabled {
          opacity: 0.5;
          cursor: not-allowed;
          box-shadow: none;
        }

        .mv-btn-ghost {
          background: #fff;
          border-color: var(--mv-line);
          color: var(--mv-ink);
        }

        .mv-btn-ghost:hover:not(:disabled) {
          border-color: #dcdce4;
          background: #fafafc;
        }

        .mv-btn-ghost:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .mv-btn-danger {
          color: #b4341b;
        }

        .mv-btn-danger:hover:not(:disabled) {
          border-color: #f3c9bd;
          background: #fff6f3;
        }

        .mv-btn-block {
          width: 100%;
        }

        /* ---------- file bar ---------- */
        .mv-file {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 13px 14px;
          margin-bottom: 18px;
          border: 1px solid var(--mv-line);
          border-radius: 14px;
          background: #fff;
          box-shadow: 0 10px 30px -26px rgba(23, 23, 27, 0.6);
        }

        .mv-file-icon {
          width: 46px;
          height: 46px;
          flex: none;
          display: grid;
          place-items: center;
          border-radius: 11px;
          background: var(--mv-soft);
          color: var(--mv2);
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 0.06em;
        }

        .mv-file-text {
          flex: 1;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .mv-file-text strong {
          font-size: 13px;
          overflow-wrap: anywhere;
        }

        .mv-file-text span {
          font-size: 12px;
          color: var(--mv-muted);
        }

        .mv-file-actions {
          display: flex;
          gap: 8px;
          flex: none;
        }

        .mv-file-actions .mv-btn {
          height: 38px;
          padding: 0 14px;
          font-size: 12.5px;
          border-radius: 10px;
        }

        /* ---------- workspace ---------- */
        .mv-workspace {
          display: grid;
          grid-template-columns: minmax(0, 1.65fr) minmax(280px, 1fr);
          gap: 18px;
          align-items: start;
        }

        .mv-preview-card {
          border: 1px solid var(--mv-line);
          border-radius: 18px;
          background: #fff;
          overflow: hidden;
          box-shadow: 0 20px 50px -40px rgba(23, 23, 27, 0.7);
        }

        .mv-preview-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 10px 12px;
          border-bottom: 1px solid var(--mv-line);
          flex-wrap: wrap;
        }

        .mv-tabs {
          display: flex;
          gap: 4px;
          padding: 4px;
          border-radius: 11px;
          background: #f6f6f9;
          border: 1px solid var(--mv-line);
        }

        .mv-tabs button {
          height: 32px;
          padding: 0 15px;
          border: 0;
          border-radius: 8px;
          background: transparent;
          font: inherit;
          font-size: 12.5px;
          font-weight: 700;
          color: var(--mv-muted);
          cursor: pointer;
          transition: 0.18s ease;
        }

        .mv-tabs button:hover:not(:disabled) {
          color: var(--mv-ink);
        }

        .mv-tabs button.is-active {
          background: #fff;
          color: var(--mv2);
          box-shadow: 0 2px 10px rgba(24, 24, 32, 0.09);
        }

        .mv-tabs button:disabled {
          opacity: 0.4;
          cursor: not-allowed;
        }

        .mv-preview-tag {
          font-size: 11.5px;
          font-weight: 700;
          color: var(--mv-muted);
        }

        .mv-stage {
          background: #0e0e12;
          min-height: 200px; /* Ensure space for error overlay */
        }

        .mv-video {
          display: block;
          width: 100%;
          max-height: 460px;
          background: #0e0e12;
        }

        /* Error overlay */
        .mv-stage-error {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          background: #17171b;
          color: #fff;
          text-align: center;
          padding: 24px;
          z-index: 10;
        }

        .mv-stage-error-icon {
          font-size: 32px;
          margin-bottom: 12px;
        }

        .mv-stage-error h4 {
          margin: 0 0 8px;
          font-size: 16px;
          color: #ff5a1f;
        }

        .mv-stage-error p {
          margin: 0;
          font-size: 13px;
          color: #a1a1aa;
          max-width: 400px;
          line-height: 1.6;
        }

        .mv-preview-foot {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          padding: 10px 14px;
          font-size: 12px;
          color: var(--mv-muted);
          border-top: 1px solid var(--mv-line);
        }

        /* ---------- panel ---------- */
        .mv-panel {
          display: flex;
          flex-direction: column;
          gap: 14px;
        }

        .mv-card {
          border: 1px solid var(--mv-line);
          border-radius: 18px;
          background: #fff;
          padding: 16px;
          box-shadow: 0 20px 50px -44px rgba(23, 23, 27, 0.75);
        }

        .mv-card-head {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 14px;
          flex-wrap: wrap;
        }

        .mv-card-head h3 {
          margin: 0;
          font-size: 14px;
          font-weight: 800;
        }

        .mv-card-head span {
          font-size: 11.5px;
          color: var(--mv-muted);
        }

        .mv-field {
          margin-bottom: 14px;
        }

        .mv-field:last-child {
          margin-bottom: 0;
        }

        .mv-field label {
          display: block;
          margin-bottom: 7px;
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 0.02em;
          text-transform: uppercase;
          color: #9a9aa4;
        }

        .mv-seg {
          display: flex;
          gap: 5px;
          padding: 5px;
          border-radius: 13px;
          background: #f6f6f9;
          border: 1px solid var(--mv-line);
        }

        .mv-seg button {
          flex: 1;
          min-width: 0;
          height: 34px;
          padding: 0 6px;
          border: 0;
          border-radius: 9px;
          background: transparent;
          font: inherit;
          font-size: 12px;
          font-weight: 700;
          color: var(--mv-muted);
          cursor: pointer;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          transition: 0.18s ease;
        }

        .mv-seg button.is-active {
          background: #fff;
          color: var(--mv2);
          box-shadow: 0 2px 10px rgba(24, 24, 32, 0.09);
        }

        .mv-seg button:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        .mv-seg-empty {
          padding: 6px 10px;
          font-size: 12px;
          color: var(--mv-muted);
        }

        .mv-hint {
          margin: 8px 0 0;
          font-size: 11.5px;
          line-height: 1.55;
          color: var(--mv-muted);
        }

        .mv-note {
          margin: 12px 0 0;
          padding: 9px 11px;
          border-radius: 10px;
          background: #fff8f4;
          border: 1px solid #f7ded2;
          font-size: 11.5px;
          line-height: 1.6;
          color: #8a5a45;
        }

        /* ---------- progress ---------- */
        .mv-running-head {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 11px;
          font-size: 13px;
        }

        .mv-pct {
          color: var(--mv2);
        }

        .mv-progress {
          height: 10px;
          border-radius: 999px;
          background: #f1f1f5;
          overflow: hidden;
        }

        .mv-progress i {
          position: relative;
          display: block;
          height: 100%;
          border-radius: inherit;
          background: var(--mv-grad);
          overflow: hidden;
          transition: width 0.3s ease;
        }

        .mv-progress i::after {
          content: "";
          position: absolute;
          inset: 0;
          background: linear-gradient(
            90deg,
            transparent,
            rgba(255, 255, 255, 0.6),
            transparent
          );
          animation: mv-shimmer 1.5s linear infinite;
        }

        @keyframes mv-shimmer {
          from {
            transform: translateX(-100%);
          }
          to {
            transform: translateX(100%);
          }
        }

        .mv-running-meta {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          margin-top: 9px;
          font-size: 11.5px;
          color: var(--mv-muted);
          flex-wrap: wrap;
        }

        .mv-running .mv-btn {
          margin-top: 12px;
        }

        /* ---------- result ---------- */
        .mv-result {
          border-color: #d8ecdf;
          background: linear-gradient(180deg, #f7fdf9 0%, #ffffff 60%);
        }

        .mv-result-head {
          display: flex;
          align-items: center;
          gap: 11px;
          margin-bottom: 14px;
        }

        .mv-result-icon {
          width: 38px;
          height: 38px;
          flex: none;
          display: grid;
          place-items: center;
          border-radius: 12px;
          background: #e7f7ee;
          color: #16834b;
          font-size: 17px;
          font-weight: 800;
        }

        .mv-result-text {
          display: flex;
          flex-direction: column;
          min-width: 0;
        }

        .mv-result-text strong {
          font-size: 13.5px;
        }

        .mv-result-text span {
          font-size: 12px;
          color: var(--mv-muted);
        }

        /* ---------- alerts ---------- */
        .mv-alert {
          display: flex;
          align-items: flex-start;
          gap: 9px;
          margin-top: 16px;
          padding: 12px 14px;
          border-radius: 12px;
          font-size: 12.5px;
          line-height: 1.6;
        }

        .mv-alert-error {
          border: 1px solid #f4cccc;
          background: #fff5f5;
          color: #a52b2b;
        }

        .mv-alert-ok {
          border: 1px solid #d8ecdf;
          background: #f4fbf7;
          color: #1f6b41;
        }

        /* ---------- notice ---------- */
        .mv-notice {
          margin-top: 20px;
          padding: 13px 15px;
          border: 1px solid #f2e3d8;
          border-radius: 14px;
          background: #fffaf6;
          font-size: 12px;
        }

        .mv-notice summary {
          cursor: pointer;
          font-weight: 800;
          font-size: 12.5px;
          color: #8a5a45;
          list-style: none;
        }

        .mv-notice summary::-webkit-details-marker {
          display: none;
        }

        .mv-notice summary::before {
          content: "＋";
          display: inline-block;
          width: 16px;
          color: var(--mv2);
        }

        .mv-notice[open] summary::before {
          content: "−";
        }

        .mv-notice ul {
          margin: 10px 0 0;
          padding-left: 20px;
          color: #7a6a5f;
          line-height: 1.9;
        }

        /* ---------- responsive ---------- */
        @media (max-width: 940px) {
          .mv-workspace {
            grid-template-columns: minmax(0, 1fr);
          }
        }

        @media (max-width: 620px) {
          .mv-head-text h2 {
            font-size: 19px;
          }

          .mv-head-badges {
            margin-left: 0;
            width: 100%;
          }

          .mv-drop {
            padding: 40px 18px;
          }

          .mv-file {
            flex-wrap: wrap;
          }

          .mv-file-actions {
            margin-left: auto;
          }

          .mv-video {
            max-height: 320px;
          }

          .mv-seg button {
            font-size: 11px;
          }
        }
      `}</style>
    </div>
  );
}