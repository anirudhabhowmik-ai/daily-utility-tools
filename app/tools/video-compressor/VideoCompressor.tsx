"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const MAX_FILE_BYTES = 200 * 1024 * 1024;
const MAX_FILE_MB = Math.round(MAX_FILE_BYTES / 1024 / 1024);
const MAX_DURATION_SECONDS = 5 * 60;
const MAX_EDGE = 1920;
const AUDIO_KBPS = 128;

const MIME_CANDIDATES = [
  "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
  "video/mp4;codecs=avc1",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];

const PRESETS = [
  { id: "small", label: "Smallest", scale: 50, bitrate: 1.5, fps: 24 },
  { id: "balanced", label: "Balanced", scale: 75, bitrate: 3, fps: 30 },
  { id: "quality", label: "Quality", scale: 100, bitrate: 6, fps: 30 },
  { id: "smooth", label: "Smooth", scale: 75, bitrate: 5, fps: 60 },
] as const;

const FPS_OPTIONS = [24, 30, 60] as const;

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type CaptureVideo = HTMLVideoElement & {
  captureStream?: () => MediaStream;
  webkitCaptureStream?: () => MediaStream;
};

type VideoMeta = {
  name: string;
  size: number;
  duration: number;
  width: number;
  height: number;
};

type CompressResult = {
  url: string;
  type: string;
  size: number;
  width: number;
  height: number;
  hasAudio: boolean;
  fps: number;
};

type Support = {
  mimeType: string;
  family: "" | "MP4" | "WebM";
  canvas: boolean;
};

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function detectRecorder(): Support {
  if (
    typeof window === "undefined" ||
    typeof MediaRecorder === "undefined" ||
    typeof MediaRecorder.isTypeSupported !== "function"
  ) {
    return { mimeType: "", family: "", canvas: false };
  }
  const mimeType = MIME_CANDIDATES.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
  const family = mimeType.includes("mp4") ? "MP4" : mimeType.includes("webm") ? "WebM" : "";
  const canvas =
    typeof HTMLCanvasElement !== "undefined" &&
    typeof HTMLCanvasElement.prototype.captureStream === "function";
  return { mimeType, family, canvas };
}

function formatBytes(bytes: number) {
  if (!bytes || !Number.isFinite(bytes)) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "—";
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m > 0 ? `${m}m ${s.toString().padStart(2, "0")}s` : `${s}s`;
}

function evenRound(value: number) {
  return Math.max(2, Math.round(value / 2) * 2);
}

/** Reads duration / dimensions, working around the `Infinity` duration bug
 *  that some fragmented WebM / MP4 files report. */
function probeVideo(file: File): Promise<VideoMeta> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;

    let settled = false;
    let timer = 0;

    const cleanup = () => {
      window.clearTimeout(timer);
      video.onloadedmetadata = null;
      video.ondurationchange = null;
      video.onerror = null;
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    };

    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      cleanup();
      action();
    };

    const read = () =>
      finish(() =>
        resolve({
          name: file.name,
          size: file.size,
          duration: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0,
          width: video.videoWidth,
          height: video.videoHeight,
        }),
      );

    video.onloadedmetadata = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        read();
        return;
      }
      video.ondurationchange = () => {
        if (Number.isFinite(video.duration) && video.duration > 0) read();
      };
      timer = window.setTimeout(read, 1500);
      try {
        video.currentTime = 1e6;
      } catch {
        read();
      }
    };

    video.onerror = () =>
      finish(() =>
        reject(
          new Error(
            "The browser could not decode this video's metadata. Check the codec or container.",
          ),
        ),
      );

    video.src = url;
  });
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function VideoCompressor() {
  const fileInput = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<CaptureVideo | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamsRef = useRef<MediaStream[]>([]);
  const frameRef = useRef<number | null>(null);
  const runId = useRef(0);
  const probeId = useRef(0);
  const resultUrlRef = useRef("");
  const dragDepth = useRef(0);

  const [support, setSupport] = useState<Support>({
    mimeType: "",
    family: "",
    canvas: false,
  });

  const [file, setFile] = useState<File | null>(null);
  const [meta, setMeta] = useState<VideoMeta | null>(null);
  const [probing, setProbing] = useState(false);
  const [sourceUrl, setSourceUrl] = useState("");

  const [scale, setScale] = useState<number>(PRESETS[1].scale);
  const [bitrate, setBitrate] = useState<number>(PRESETS[1].bitrate);
  const [fps, setFps] = useState<number>(PRESETS[1].fps);
  const [includeAudio, setIncludeAudio] = useState(true);

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [result, setResult] = useState<CompressResult | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [dragging, setDragging] = useState(false);

  /* ------------------------- lifecycle ------------------------- */

  useEffect(() => {
    setSupport(detectRecorder());
  }, []);

  useEffect(() => {
    if (!file) {
      setSourceUrl("");
      return;
    }
    const url = URL.createObjectURL(file);
    setSourceUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(
    () => () => {
      runId.current += 1;
      probeId.current += 1;
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        try {
          recorderRef.current.stop();
        } catch {
          /* noop */
        }
      }
      streamsRef.current.forEach((stream) =>
        stream.getTracks().forEach((track) => track.stop()),
      );
      streamsRef.current = [];
      const video = videoRef.current;
      if (video) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = "";
    },
    [],
  );

  /* ------------------------- derived ------------------------- */

  const outSize = useMemo(() => {
    if (!meta || !meta.width || !meta.height) return { width: 0, height: 0 };
    const factor = Math.min(scale / 100, MAX_EDGE / Math.max(meta.width, meta.height), 1);
    return {
      width: evenRound(meta.width * factor),
      height: evenRound(meta.height * factor),
    };
  }, [meta, scale]);

  const estimatedBytes = useMemo(() => {
    if (!meta || !meta.duration) return 0;
    const bits = bitrate * 1_000_000 + (includeAudio ? AUDIO_KBPS * 1000 : 0);
    return (bits * meta.duration) / 8;
  }, [meta, bitrate, includeAudio]);

  const activePreset = useMemo(
    () =>
      PRESETS.find(
        (p) => p.scale === scale && p.bitrate === bitrate && p.fps === fps,
      )?.id ?? "",
    [scale, bitrate, fps],
  );

  const savings = useMemo(() => {
    if (!result || !file || !file.size) return 0;
    return Math.round((1 - result.size / file.size) * 100);
  }, [result, file]);

  const sourceFpsHint = useMemo(() => {
    if (!meta) return "";
    if (fps === 60 && meta.duration > 0) {
      return "60 fps doubles the frame count. At the same bitrate it will look worse than 30 fps, and if the source is only 30 fps the encoder will simply duplicate frames. Use it only for high-motion content, and raise the bitrate to compensate.";
    }
    return "";
  }, [fps, meta]);

  const ready = Boolean(file && meta && !busy && support.mimeType && support.canvas);

  /* ------------------------- reset / teardown ------------------------- */

  const teardown = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        /* noop */
      }
    }
    recorderRef.current = null;
    streamsRef.current.forEach((stream) =>
      stream.getTracks().forEach((track) => track.stop()),
    );
    streamsRef.current = [];
    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
      } catch {
        /* noop */
      }
      video.removeAttribute("src");
      video.load();
    }
    videoRef.current = null;
  }, []);

  const commitResult = useCallback((next: CompressResult | null) => {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    resultUrlRef.current = next?.url ?? "";
    setResult(next);
  }, []);

  const reset = useCallback(() => {
    runId.current += 1;
    probeId.current += 1;
    teardown();
    if (fileInput.current) fileInput.current.value = "";
    commitResult(null);
    setFile(null);
    setMeta(null);
    setProbing(false);
    setScale(PRESETS[1].scale);
    setBitrate(PRESETS[1].bitrate);
    setFps(PRESETS[1].fps);
    setIncludeAudio(true);
    setBusy(false);
    setProgress(0);
    setSeconds(0);
    setError("");
    setStatus("");
    setDragging(false);
    dragDepth.current = 0;
  }, [commitResult, teardown]);

  const cancel = useCallback(() => {
    runId.current += 1;
    teardown();
    setBusy(false);
    setProgress(0);
    setSeconds(0);
    setError("");
    setStatus("Compression cancelled.");
  }, [teardown]);

  /* ------------------------- file input ------------------------- */

  const handleFiles = useCallback(
    async (next: File | null) => {
      setError("");
      setStatus("");
      if (!next) return;

      const looksLikeVideo =
        next.type.startsWith("video/") ||
        /\.(mp4|webm|mov|m4v|ogv|mkv|avi)$/i.test(next.name);
      if (!looksLikeVideo) {
        setError("That file does not look like a video. Choose an MP4, WebM or MOV file.");
        return;
      }
      if (next.size > MAX_FILE_BYTES) {
        setError(
          `Choose a video smaller than ${MAX_FILE_MB} MB to keep local memory use reasonable.`,
        );
        return;
      }

      setFile(next);
      setMeta(null);
      commitResult(null);
      setProgress(0);
      setSeconds(0);

      const id = ++probeId.current;
      setProbing(true);
      try {
        const info = await probeVideo(next);
        if (probeId.current !== id) return;
        setMeta(info);
        if (!info.width || !info.height) {
          setError("This video reports no frame size and cannot be re-encoded here.");
        } else if (info.duration > MAX_DURATION_SECONDS) {
          setError(
            `This clip is ${formatTime(info.duration)} long. Browser encoding is limited to ${
              MAX_DURATION_SECONDS / 60
            } minutes.`,
          );
        }
      } catch (caught) {
        if (probeId.current !== id) return;
        setError(caught instanceof Error ? caught.message : "Could not read this video.");
      } finally {
        if (probeId.current === id) setProbing(false);
      }
    },
    [commitResult],
  );

  /* ------------------------- compress ------------------------- */

  async function compress() {
    setError("");
    setStatus("");
    setProgress(0);
    setSeconds(0);
    commitResult(null);

    if (!file) {
      setError("Choose a video file first.");
      return;
    }
    if (!support.mimeType) {
      setError(
        "This browser reports no compatible MP4 or WebM recording format, so it cannot encode video here.",
      );
      return;
    }
    if (!support.canvas) {
      setError(
        "This browser cannot capture a canvas stream, which is required for local encoding.",
      );
      return;
    }

    const currentRun = ++runId.current;
    setBusy(true);
    setStatus(`Preparing ${support.family || "video"} encoder…`);

    const inputUrl = URL.createObjectURL(file);
    const video = document.createElement("video") as CaptureVideo;
    video.preload = "auto";
    video.playsInline = true;
    video.muted = true; // output audio goes through the stream, not the speakers
    videoRef.current = video;

    let sourceStream: MediaStream | null = null;
    let canvasStream: MediaStream | null = null;

    try {
      video.src = inputUrl;
      await new Promise<void>((resolve, reject) => {
        const onLoaded = () => {
          video.removeEventListener("loadedmetadata", onLoaded);
          video.removeEventListener("error", onError);
          resolve();
        };
        const onError = () => {
          video.removeEventListener("loadedmetadata", onLoaded);
          video.removeEventListener("error", onError);
          reject(
            new Error(
              "The browser could not decode this video. Check its codec and container.",
            ),
          );
        };
        video.addEventListener("loadedmetadata", onLoaded);
        video.addEventListener("error", onError);
      });

      const duration = video.duration;
      if (!Number.isFinite(duration) || duration <= 0)
        throw new Error("The video duration could not be read.");
      if (duration > MAX_DURATION_SECONDS) {
        throw new Error(
          `Browser-based encoding is limited to clips up to ${MAX_DURATION_SECONDS / 60} minutes.`,
        );
      }

      const capture =
        typeof video.captureStream === "function"
          ? video.captureStream.bind(video)
          : video.webkitCaptureStream?.bind(video);
      if (!capture) {
        throw new Error(
          "This browser cannot capture the video's audio track (HTMLMediaElement.captureStream).",
        );
      }
      const capturedVideoStream = capture();
      sourceStream = capturedVideoStream;

      const srcWidth = video.videoWidth;
      const srcHeight = video.videoHeight;
      if (!srcWidth || !srcHeight) throw new Error("The video reports no frame size.");

      const factor = Math.min(scale / 100, MAX_EDGE / Math.max(srcWidth, srcHeight), 1);
      const width = evenRound(srcWidth * factor);
      const height = evenRound(srcHeight * factor);

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error("Canvas 2D rendering is unavailable in this browser.");
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.fillStyle = "#000000";
      context.fillRect(0, 0, width, height);

      const capturedCanvasStream = canvas.captureStream(fps);
      canvasStream = capturedCanvasStream;

      const audioTracks = includeAudio ? capturedVideoStream.getAudioTracks() : [];
      const audioMissing = includeAudio && audioTracks.length === 0;

      const stream = new MediaStream([...capturedCanvasStream.getVideoTracks(), ...audioTracks]);
      streamsRef.current = [stream, capturedVideoStream, capturedCanvasStream];

      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, {
          mimeType: support.mimeType,
          videoBitsPerSecond: Math.round(bitrate * 1_000_000),
        });
      } catch {
        recorder = new MediaRecorder(stream, {
          videoBitsPerSecond: Math.round(bitrate * 1_000_000),
        });
      }
      recorderRef.current = recorder;

      const chunks: BlobPart[] = [];
      let lastReport = -1;

      const draw = () => {
        if (runId.current !== currentRun) return;
        if (video.readyState >= 2 && video.videoWidth) {
          try {
            context.drawImage(video, 0, 0, width, height);
          } catch {
            /* transient decode hiccup — keep going */
          }
        }
        const t = video.currentTime;
        if (t - lastReport > 0.15) {
          lastReport = t;
          setSeconds(Math.floor(t));
          setProgress(Math.min(1, duration > 0 ? t / duration : 0));
          setStatus(
            `Encoding ${t.toFixed(1)}s / ${duration.toFixed(1)}s · ${width} × ${height} · ${fps} fps · ${bitrate.toFixed(
              1,
            )} Mbps`,
          );
        }
        frameRef.current = requestAnimationFrame(draw);
      };

      const blob = await new Promise<Blob>((resolve, reject) => {
        let settled = false;
        let watchdog = 0;

        const detach = () => {
          window.clearTimeout(watchdog);
          video.onended = null;
          video.ontimeupdate = null;
          video.onerror = null;
          recorder.ondataavailable = null;
          recorder.onerror = null;
          recorder.onstop = null;
        };

        const finish = (action: () => void) => {
          if (settled) return;
          settled = true;
          detach();
          action();
        };

        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) chunks.push(event.data);
        };
        recorder.onerror = () =>
          finish(() =>
            reject(new Error("The browser reported a recording error while encoding.")),
          );
        recorder.onstop = () =>
          finish(() =>
            resolve(new Blob(chunks, { type: recorder.mimeType || support.mimeType })),
          );

        video.onended = () => {
          if (recorder.state !== "inactive") recorder.stop();
        };
        video.onerror = () => {
          if (recorder.state !== "inactive") recorder.stop();
          finish(() =>
            reject(
              new Error(
                "Playback failed while encoding. The input codec may not be fully supported.",
              ),
            ),
          );
        };

        draw();

        try {
          recorder.start(1000);
        } catch {
          finish(() => reject(new Error("The recorder could not start with the selected format.")));
          return;
        }

        watchdog = window.setTimeout(
          () => {
            if (recorder.state !== "inactive") recorder.stop();
          },
          Math.ceil(duration * 1000) + 15_000,
        );

        void video.play().catch(() => {
          if (recorder.state !== "inactive") recorder.stop();
          finish(() =>
            reject(
              new Error(
                "Video playback did not start. This browser may not support the input codec.",
              ),
            ),
          );
        });
      });

      if (runId.current !== currentRun) return;
      if (!blob.size) throw new Error("The browser produced an empty output file.");

      commitResult({
        url: URL.createObjectURL(blob),
        type: blob.type || support.mimeType,
        size: blob.size,
        width,
        height,
        hasAudio: audioTracks.length > 0,
        fps,
      });
      setProgress(1);
      setStatus(
        `${audioMissing ? "No audio track found · " : ""}Ready · ${
          (blob.type || support.mimeType).includes("mp4") ? "MP4" : "WebM"
        } · ${width} × ${height} · ${fps} fps · ${formatBytes(blob.size)}`,
      );
    } catch (caught) {
      if (runId.current === currentRun) {
        setStatus("");
        setError(caught instanceof Error ? caught.message : "Video compression failed.");
      }
    } finally {
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }
      try {
        video.pause();
      } catch {
        /* noop */
      }
      video.removeAttribute("src");
      video.load();

      const all = new Set<MediaStream>(streamsRef.current);
      if (sourceStream) all.add(sourceStream);
      if (canvasStream) all.add(canvasStream);
      all.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
      streamsRef.current = [];

      if (videoRef.current === video) videoRef.current = null;
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          /* noop */
        }
      }
      recorderRef.current = null;
      URL.revokeObjectURL(inputUrl);
      if (runId.current === currentRun) setBusy(false);
    }
  }

  /* ------------------------- render ------------------------- */

  const outExtension = (result?.type || support.mimeType).includes("mp4") ? "mp4" : "webm";
  const browserBlocked = support.mimeType === "" || support.canvas === false;

  return (
    <ToolShell title="Video Compressor" wide onReset={reset}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div>
            <span className="suite-eyebrow">LOCAL VIDEO ENCODING</span>
            <p>
              Resize, re-encode and shrink a short clip entirely inside your browser. Nothing is
              uploaded and the file never leaves your device.
            </p>
          </div>
          <span className="suite-local-badge">File stays on device</span>
        </div>

        <div className="vc-grid">
          {/* ---------------- LEFT COLUMN ---------------- */}
          <div className="vc-col">
            {/* Source */}
            <section className="suite-card">
              <h3>1 · Source video</h3>

              <div
                className={`vc-drop${dragging ? " is-drag" : ""}${busy ? " is-busy" : ""}${
                  file ? " has-file" : ""
                }`}
                role="button"
                tabIndex={0}
                aria-label="Choose or drop a video file"
                aria-disabled={busy}
                onClick={() => {
                  if (!busy) fileInput.current?.click();
                }}
                onKeyDown={(event) => {
                  if (busy) return;
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    fileInput.current?.click();
                  }
                }}
                onDragEnter={(event) => {
                  event.preventDefault();
                  dragDepth.current += 1;
                  if (!busy) setDragging(true);
                }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={(event) => {
                  event.preventDefault();
                  dragDepth.current = Math.max(0, dragDepth.current - 1);
                  if (dragDepth.current === 0) setDragging(false);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  dragDepth.current = 0;
                  setDragging(false);
                  if (busy) return;
                  void handleFiles(event.dataTransfer?.files?.[0] ?? null);
                }}
              >
                <input
                  ref={fileInput}
                  type="file"
                  accept="video/*,.mp4,.webm,.mov,.m4v"
                  hidden
                  disabled={busy}
                  onChange={(event) => {
                    const next = event.currentTarget.files?.[0] ?? null;
                    event.currentTarget.value = "";
                    void handleFiles(next);
                  }}
                />
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M4 16.5V18a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.5M12 3v12m0-12 4 4m-4-4-4 4"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity="0.75"
                  />
                </svg>
                <span className="vc-drop-title">
                  {file ? "Replace video" : "Drop a video here or click to browse"}
                </span>
                <span className="vc-drop-sub">
                  MP4, WebM or MOV · up to {MAX_FILE_MB} MB · up to 5 minutes
                </span>
              </div>

              {file && (
                <>
                  <p className="vc-filename" title={file.name}>
                    {file.name}
                  </p>
                  <div className="vc-chips">
                    <span className="vc-chip">{formatBytes(file.size)}</span>
                    {meta?.width ? (
                      <span className="vc-chip">
                        {meta.width} × {meta.height}
                      </span>
                    ) : null}
                    {meta?.duration ? (
                      <span className="vc-chip">{formatTime(meta.duration)}</span>
                    ) : null}
                    {sourceUrl ? <span className="vc-chip vc-chip--muted">Preview loaded</span> : null}
                  </div>
                  {sourceUrl ? (
                    <video
                      className="vc-source-preview"
                      src={sourceUrl}
                      controls
                      playsInline
                      muted
                      preload="metadata"
                    />
                  ) : null}
                </>
              )}

              {probing && <p className="suite-muted">Reading video metadata…</p>}
            </section>

            {/* Settings */}
            <section className="suite-card">
              <h3>2 · Output settings</h3>

              <div className="vc-presets" role="group" aria-label="Quality presets">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`vc-preset${activePreset === preset.id ? " is-active" : ""}`}
                    disabled={busy}
                    aria-pressed={activePreset === preset.id}
                    onClick={() => {
                      setScale(preset.scale);
                      setBitrate(preset.bitrate);
                      setFps(preset.fps);
                    }}
                  >
                    {preset.label}
                    <small>
                      {preset.scale}% · {preset.bitrate} Mbps · {preset.fps} fps
                    </small>
                  </button>
                ))}
              </div>

              <div className="vc-field">
                <div className="vc-row">
                  <span>Resolution</span>
                  <small>
                    {scale}%{meta?.width ? ` · ${outSize.width} × ${outSize.height}` : ""}
                  </small>
                </div>
                <input
                  className="vc-range"
                  type="range"
                  min={25}
                  max={100}
                  step={5}
                  value={scale}
                  disabled={busy}
                  aria-label="Output resolution percentage"
                  onChange={(event) => setScale(Number(event.target.value))}
                />
              </div>

              <div className="vc-field">
                <div className="vc-row">
                  <span>Video bitrate</span>
                  <small>{bitrate.toFixed(1)} Mbps</small>
                </div>
                <input
                  className="vc-range"
                  type="range"
                  min={0.5}
                  max={8}
                  step={0.5}
                  value={bitrate}
                  disabled={busy}
                  aria-label="Video bitrate in megabits per second"
                  onChange={(event) => setBitrate(Number(event.target.value))}
                />
              </div>

              <div className="vc-field">
                <div className="vc-row">
                  <span>Frame rate</span>
                  <small>{fps} fps</small>
                </div>
                <div className="vc-segment" role="group" aria-label="Frame rate">
                  {FPS_OPTIONS.map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={`vc-segment-item${fps === value ? " is-active" : ""}`}
                      aria-pressed={fps === value}
                      disabled={busy}
                      onClick={() => setFps(value)}
                    >
                      {value} fps
                    </button>
                  ))}
                </div>
                {sourceFpsHint && <p className="vc-hint vc-hint--warn">{sourceFpsHint}</p>}
              </div>

              <label className="vc-check">
                <input
                  type="checkbox"
                  checked={includeAudio}
                  disabled={busy}
                  onChange={(event) => setIncludeAudio(event.target.checked)}
                />
                Include audio when the source has it
              </label>

              <div className="vc-estimate">
                <div>
                  <span>Estimated output</span>
                  <b>{estimatedBytes ? `≈ ${formatBytes(estimatedBytes)}` : "—"}</b>
                </div>
                <div>
                  <span>Container</span>
                  <b>{support.family || "Unsupported"}</b>
                </div>
              </div>

              <div className="vc-actions">
                <button type="button" className="btn" disabled={!ready} onClick={() => void compress()}>
                  {busy ? `Compressing · ${seconds}s` : "Compress video"}
                </button>
                {busy && (
                  <button type="button" className="btn vc-btn-ghost" onClick={cancel}>
                    Cancel
                  </button>
                )}
              </div>

              {busy && (
                <>
                  <div
                    className="vc-progress"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(progress * 100)}
                  >
                    <span style={{ width: `${Math.round(progress * 100)}%` }} />
                  </div>
                  <p className="vc-hint">
                    Encoding happens in real time — keep this tab visible so frames keep rendering.
                  </p>
                </>
              )}

              {browserBlocked && (
                <p className="suite-message is-error" role="alert">
                  This browser does not expose MediaRecorder + canvas capture, so local video
                  compression is not available here. Try a current version of Chrome, Edge or
                  Firefox.
                </p>
              )}
            </section>
          </div>

          {/* ---------------- RIGHT COLUMN ---------------- */}
          <div className="vc-col">
            <section className="suite-card">
              <h3>3 · Compressed output</h3>

              {result ? (
                <>
                  <video className="vc-result-video" src={result.url} controls playsInline />
                  <div className="vc-stats">
                    <div className="vc-stat">
                      <span>Original</span>
                      <b>{formatBytes(file?.size ?? 0)}</b>
                    </div>
                    <div className="vc-stat">
                      <span>Compressed</span>
                      <b>{formatBytes(result.size)}</b>
                    </div>
                    <div className="vc-stat">
                      <span>{savings >= 0 ? "Saved" : "Increase"}</span>
                      <b>{savings >= 0 ? `${savings}%` : `+${Math.abs(savings)}%`}</b>
                    </div>
                  </div>
                  <div className="vc-chips">
                    <span className="vc-chip">
                      {result.width} × {result.height}
                    </span>
                    <span className="vc-chip">{result.type.includes("mp4") ? "MP4" : "WebM"}</span>
                    <span className="vc-chip">{result.fps} fps</span>
                    <span className="vc-chip">{result.hasAudio ? "With audio" : "Silent"}</span>
                  </div>
                  <div className="vc-actions">
                    <a
                      className="btn"
                      href={result.url}
                      download={`compressed-video.${outExtension}`}
                    >
                      Download {outExtension.toUpperCase()}
                    </a>
                    <button
                      type="button"
                      className="btn vc-btn-ghost"
                      onClick={() => commitResult(null)}
                    >
                      Clear
                    </button>
                  </div>
                </>
              ) : (
                <div className="vc-placeholder">
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <rect
                      x="3"
                      y="5"
                      width="18"
                      height="14"
                      rx="3"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      opacity="0.55"
                    />
                    <path d="M10 9.5v5l4-2.5-4-2.5Z" fill="currentColor" opacity="0.55" />
                  </svg>
                  <p className="suite-muted">
                    Your encoded clip will appear here with its size and a download button.
                    Encoding runs in real time, so a one-minute clip takes roughly a minute.
                  </p>
                </div>
              )}

              {(error || status) && (
                <p
                  className={`suite-message${error ? " is-error" : ""}`}
                  role={error ? "alert" : "status"}
                  aria-live="polite"
                >
                  {error || status}
                </p>
              )}
            </section>

            <section className="suite-card vc-notes">
              <h3>How this works</h3>
              <ul>
                <li>
                  The video is played locally, redrawn onto a canvas at the size you pick, and
                  re-recorded with MediaRecorder.
                </li>
                <li>
                  The download is labelled from the MIME type your browser actually produced — if
                  only WebM is supported, you get WebM, not MP4.
                </li>
                <li>
                  Frame rate is a target request, not a guarantee. Browsers may drop frames, and
                  60 fps is only worth it for high-motion content — it doubles the frame count and
                  can increase file size if you don&apos;t also raise the bitrate.
                </li>
                <li>
                  Re-encoding a small, already-compressed file can make it larger. Lower the bitrate
                  or resolution to shrink it.
                </li>
                <li>
                  Output audio is only included when the source exposes an audio track through
                  captureStream.
                </li>
                <li>
                  Limits: {MAX_FILE_MB} MB source and {MAX_DURATION_SECONDS / 60} minutes, to keep
                  everything stable in memory.
                </li>
              </ul>
            </section>
          </div>
        </div>

        <style jsx>{`
          .vc-grid {
            display: grid;
            gap: 16px;
            grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
            align-items: start;
          }
          .vc-col {
            display: grid;
            gap: 16px;
            min-width: 0;
          }
          @media (max-width: 920px) {
            .vc-grid {
              grid-template-columns: minmax(0, 1fr);
            }
          }

          /* dropzone */
          .vc-drop {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 5px;
            padding: 24px 18px;
            border-radius: 14px;
            text-align: center;
            cursor: pointer;
            border: 1.5px dashed rgba(126, 148, 186, 0.5);
            background: linear-gradient(
              180deg,
              rgba(126, 148, 186, 0.1),
              rgba(126, 148, 186, 0.02)
            );
            transition: border-color 0.16s ease, background 0.16s ease, transform 0.16s ease;
          }
          .vc-drop:hover,
          .vc-drop:focus-visible {
            border-color: #6ea8fe;
            background: rgba(110, 168, 254, 0.1);
            outline: none;
          }
          .vc-drop.is-drag {
            border-color: #6ea8fe;
            background: rgba(110, 168, 254, 0.16);
            transform: scale(1.008);
          }
          .vc-drop.is-busy {
            cursor: not-allowed;
            opacity: 0.55;
          }
          .vc-drop.has-file {
            border-style: solid;
          }
          .vc-drop-title {
            font-size: 13.5px;
            font-weight: 700;
          }
          .vc-drop-sub {
            font-size: 11.5px;
            opacity: 0.7;
          }

          .vc-filename {
            margin: 12px 0 0;
            font-size: 12.5px;
            font-weight: 600;
            white-space: nowrap;
            overflow: hidden;
            text-overflow: ellipsis;
          }

          /* chips */
          .vc-chips {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
            margin-top: 10px;
          }
          .vc-chip {
            display: inline-flex;
            align-items: center;
            padding: 4px 9px;
            border-radius: 999px;
            font-size: 11.5px;
            font-weight: 600;
            letter-spacing: 0.01em;
            font-variant-numeric: tabular-nums;
            background: rgba(110, 168, 254, 0.12);
            border: 1px solid rgba(110, 168, 254, 0.28);
          }
          .vc-chip--muted {
            background: rgba(126, 148, 186, 0.1);
            border-color: rgba(126, 148, 186, 0.24);
            opacity: 0.85;
          }

          .vc-source-preview {
            display: block;
            width: 100%;
            max-height: 190px;
            margin-top: 12px;
            border-radius: 12px;
            background: #0b0d12;
          }

          /* presets */
          .vc-presets {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(92px, 1fr));
            gap: 8px;
            margin-bottom: 16px;
          }
          .vc-preset {
            display: flex;
            flex-direction: column;
            gap: 2px;
            padding: 10px 8px;
            border-radius: 10px;
            border: 1px solid rgba(126, 148, 186, 0.32);
            background: transparent;
            color: inherit;
            font: inherit;
            font-size: 12.5px;
            font-weight: 700;
            cursor: pointer;
            transition: border-color 0.16s ease, background 0.16s ease;
          }
          .vc-preset small {
            font-size: 10.5px;
            font-weight: 600;
            opacity: 0.62;
            font-variant-numeric: tabular-nums;
          }
          .vc-preset:hover:not(:disabled) {
            border-color: rgba(110, 168, 254, 0.65);
          }
          .vc-preset.is-active {
            border-color: #6ea8fe;
            background: rgba(110, 168, 254, 0.16);
            box-shadow: inset 0 0 0 1px rgba(110, 168, 254, 0.45);
          }
          .vc-preset:disabled {
            opacity: 0.5;
            cursor: not-allowed;
          }

          /* fields */
          .vc-field {
            margin-bottom: 14px;
          }
          .vc-row {
            display: flex;
            align-items: baseline;
            justify-content: space-between;
            gap: 10px;
            margin-bottom: 5px;
            font-size: 12.5px;
            font-weight: 700;
          }
          .vc-row small {
            font-weight: 600;
            opacity: 0.7;
            font-variant-numeric: tabular-nums;
          }
          .vc-range {
            width: 100%;
            accent-color: #6ea8fe;
            cursor: pointer;
          }
          .vc-range:disabled {
            cursor: not-allowed;
            opacity: 0.55;
          }

          .vc-segment {
            display: inline-flex;
            padding: 3px;
            gap: 3px;
            border-radius: 10px;
            background: rgba(126, 148, 186, 0.14);
          }
          .vc-segment-item {
            padding: 6px 14px;
            border: 0;
            border-radius: 8px;
            background: transparent;
            color: inherit;
            font: inherit;
            font-size: 12px;
            font-weight: 700;
            cursor: pointer;
            transition: background 0.16s ease;
          }
          .vc-segment-item.is-active {
            background: rgba(110, 168, 254, 0.28);
          }
          .vc-segment-item:disabled {
            cursor: not-allowed;
            opacity: 0.55;
          }

          .vc-check {
            display: flex;
            align-items: center;
            gap: 8px;
            margin: 4px 0 14px;
            font-size: 12.5px;
            font-weight: 600;
            cursor: pointer;
          }
          .vc-check input {
            accent-color: #6ea8fe;
            width: 15px;
            height: 15px;
          }

          .vc-estimate {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 8px;
            margin-bottom: 16px;
          }
          .vc-estimate > div {
            padding: 10px;
            border-radius: 10px;
            background: rgba(126, 148, 186, 0.1);
            border: 1px solid rgba(126, 148, 186, 0.18);
          }
          .vc-estimate span {
            display: block;
            font-size: 10.5px;
            text-transform: uppercase;
            letter-spacing: 0.08em;
            font-weight: 700;
            opacity: 0.62;
            margin-bottom: 2px;
          }
          .vc-estimate b {
            font-size: 14px;
            font-variant-numeric: tabular-nums;
          }

          .vc-actions {
            display: flex;
            flex-wrap: wrap;
            gap: 10px;
            margin-top: 4px;
          }
          .vc-actions :global(.btn) {
            flex: 1 1 auto;
            text-align: center;
          }
          .vc-btn-ghost {
            flex: 0 0 auto;
          }

          .vc-progress {
            height: 8px;
            margin-top: 14px;
            border-radius: 999px;
            overflow: hidden;
            background: rgba(126, 148, 186, 0.22);
          }
          .vc-progress > span {
            display: block;
            height: 100%;
            border-radius: 999px;
            background: linear-gradient(90deg, #6ea8fe, #8f7bff);
            transition: width 0.18s linear;
          }
          .vc-hint {
            margin: 8px 0 0;
            font-size: 11.5px;
            opacity: 0.68;
          }
          .vc-hint--warn {
            color: #f0b849;
            opacity: 0.9;
          }

          .vc-result-video {
            display: block;
            width: 100%;
            max-height: 340px;
            border-radius: 12px;
            background: #0b0d12;
          }

          .vc-stats {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 8px;
            margin: 12px 0 0;
          }
          .vc-stat {
            padding: 10px;
            border-radius: 10px;
            background: rgba(126, 148, 186, 0.1);
            border: 1px solid rgba(126, 148, 186, 0.18);
          }
          .vc-stat span {
            display: block;
            font-size: 10.5px;
            text-transform: uppercase;
            letter-spacing: 0.08em;
            font-weight: 700;
            opacity: 0.62;
            margin-bottom: 2px;
          }
          .vc-stat b {
            font-size: 14px;
            font-variant-numeric: tabular-nums;
          }

          .vc-placeholder {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 10px;
            padding: 26px 12px;
            text-align: center;
            border-radius: 12px;
            border: 1px dashed rgba(126, 148, 186, 0.35);
          }
          .vc-placeholder p {
            margin: 0;
            max-width: 38ch;
          }

          .vc-notes ul {
            margin: 0;
            padding-left: 18px;
            display: grid;
            gap: 7px;
            font-size: 12.5px;
            line-height: 1.5;
            opacity: 0.82;
          }
        `}</style>
      </div>
    </ToolShell>
  );
}