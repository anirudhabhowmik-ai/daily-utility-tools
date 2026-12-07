"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

type Quality = "standard" | "high" | "ultra";
type Countdown = 0 | 3 | 5;
type Fps = 30 | 60;

const QUALITY_PRESETS: Record<
  Quality,
  { label: string; hint: string; bitsPerSecond: number }
> = {
  standard: {
    label: "Standard",
    hint: "2.5 Mbps · smaller files, great for tutorials",
    bitsPerSecond: 2_500_000,
  },
  high: {
    label: "High",
    hint: "5 Mbps · recommended balance for most screens",
    bitsPerSecond: 5_000_000,
  },
  ultra: {
    label: "Ultra",
    hint: "8 Mbps · crisp text and fast motion",
    bitsPerSecond: 8_000_000,
  },
};

const AUDIO_BITS_PER_SECOND = 128_000;

function chooseRecordingType(includeAudio: boolean): string {
  if (
    typeof MediaRecorder === "undefined" ||
    typeof MediaRecorder.isTypeSupported !== "function"
  ) {
    return "";
  }
  const types = includeAudio
    ? ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
    : ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  return types.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const mm = String(minutes).padStart(2, "0");
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024)),
  );
  const value = bytes / 1024 ** index;
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

function buildTimestampName(extension: string): string {
  const stamp = new Date()
    .toISOString()
    .replace(/[:.]/g, "-")
    .replace("T", "_")
    .slice(0, 19);
  return `screen-recording_${stamp}.${extension}`;
}

async function buildCombinedStream(
  displayStream: MediaStream,
  micStream: MediaStream | null,
  includeSystemAudio: boolean,
): Promise<{ stream: MediaStream; audioContext: AudioContext | null }> {
  const videoTracks = displayStream.getVideoTracks();
  const audioTracks = [
    ...(includeSystemAudio ? displayStream.getAudioTracks() : []),
    ...(micStream ? micStream.getAudioTracks() : []),
  ];

  if (audioTracks.length === 0) {
    return { stream: new MediaStream(videoTracks), audioContext: null };
  }

  if (audioTracks.length === 1) {
    return {
      stream: new MediaStream([...videoTracks, ...audioTracks]),
      audioContext: null,
    };
  }

  const AudioCtor: typeof AudioContext | undefined =
    typeof window !== "undefined"
      ? window.AudioContext ??
        (
          window as unknown as { webkitAudioContext?: typeof AudioContext }
        ).webkitAudioContext
      : undefined;

  if (!AudioCtor) {
    return {
      stream: new MediaStream([...videoTracks, audioTracks[0]]),
      audioContext: null,
    };
  }

  const audioContext = new AudioCtor();
  try {
    if (audioContext.state === "suspended") await audioContext.resume();
    const destination = audioContext.createMediaStreamDestination();
    for (const track of audioTracks) {
      const source = audioContext.createMediaStreamSource(
        new MediaStream([track]),
      );
      source.connect(destination);
    }
    return {
      stream: new MediaStream([
        ...videoTracks,
        ...destination.stream.getAudioTracks(),
      ]),
      audioContext,
    };
  } catch {
    await audioContext.close().catch(() => undefined);
    return {
      stream: new MediaStream([...videoTracks, audioTracks[0]]),
      audioContext: null,
    };
  }
}

export default function ScreenRecorder() {
  const [includeSystemAudio, setIncludeSystemAudio] = useState(true);
  const [includeMic, setIncludeMic] = useState(false);
  const [quality, setQuality] = useState<Quality>("high");
  const [fps, setFps] = useState<Fps>(30);
  const [countdown, setCountdown] = useState<Countdown>(3);

  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [countdownLeft, setCountdownLeft] = useState(0);
  const [seconds, setSeconds] = useState(0);

  const [resultUrl, setResultUrl] = useState("");
  const [resultType, setResultType] = useState("");
  const [resultName, setResultName] = useState("");
  const [resultSize, setResultSize] = useState(0);
  const [resultDuration, setResultDuration] = useState(0);

  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const streamRef = useRef<MediaStream | null>(null);
  const rawStreamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const countdownRef = useRef<number | null>(null);
  const countdownResolveRef = useRef<((value: boolean) => void) | null>(null);
  const secondsRef = useRef(0);
  const discardRef = useRef(false);
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (!resultUrl) return;
    return () => URL.revokeObjectURL(resultUrl);
  }, [resultUrl]);

  const cleanupMedia = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (countdownRef.current !== null) {
      window.clearInterval(countdownRef.current);
      countdownRef.current = null;
    }
    countdownResolveRef.current?.(false);
    countdownResolveRef.current = null;

    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    rawStreamRef.current?.getTracks().forEach((track) => track.stop());
    rawStreamRef.current = null;

    micStreamRef.current?.getTracks().forEach((track) => track.stop());
    micStreamRef.current = null;

    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => undefined);
      audioContextRef.current = null;
    }

    recorderRef.current = null;
  }, []);

  useEffect(
    () => () => {
      requestIdRef.current += 1;
      discardRef.current = true;
      const recorder = recorderRef.current;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state !== "inactive") {
          try {
            recorder.stop();
          } catch {
            /* ignore */
          }
        }
      }
      cleanupMedia();
    },
    [cleanupMedia],
  );

  function startTimer() {
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = window.setInterval(() => {
      const next = secondsRef.current + 1;
      secondsRef.current = next;
      setSeconds(next);
    }, 1000);
  }

  function runCountdown(total: number, requestId: number): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      if (total <= 0) {
        resolve(true);
        return;
      }
      countdownResolveRef.current = resolve;
      let remaining = total;
      setCountdownLeft(total);
      const id = window.setInterval(() => {
        if (requestId !== requestIdRef.current) {
          window.clearInterval(id);
          countdownRef.current = null;
          countdownResolveRef.current = null;
          setCountdownLeft(0);
          resolve(false);
          return;
        }
        remaining -= 1;
        if (remaining <= 0) {
          window.clearInterval(id);
          countdownRef.current = null;
          countdownResolveRef.current = null;
          setCountdownLeft(0);
          resolve(true);
          return;
        }
        setCountdownLeft(remaining);
      }, 1000);
      countdownRef.current = id;
    });
  }

  function reset() {
    requestIdRef.current += 1;
    discardRef.current = true;
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        /* ignore */
      }
    }
    cleanupMedia();
    chunksRef.current = [];
    secondsRef.current = 0;
    setRecording(false);
    setPaused(false);
    setRequesting(false);
    setStopping(false);
    setCountdownLeft(0);
    setSeconds(0);
    setResultUrl("");
    setResultType("");
    setResultName("");
    setResultSize(0);
    setResultDuration(0);
    setError("");
    setStatus("");
  }

  function cancelStart() {
    requestIdRef.current += 1;
    discardRef.current = true;
    cleanupMedia();
    setRequesting(false);
    setCountdownLeft(0);
    setSeconds(0);
    setStatus("Screen capture cancelled.");
  }

  async function start() {
    const requestId = ++requestIdRef.current;
    discardRef.current = false;
    setError("");
    setStatus("");
    setResultUrl("");
    setResultType("");
    setResultName("");
    setResultSize(0);
    setResultDuration(0);
    setSeconds(0);
    secondsRef.current = 0;
    setCountdownLeft(0);

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError(
        "Screen capture is not available in this browser. Use a current browser on a secure (HTTPS) page or localhost.",
      );
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      setError(
        "MediaRecorder is not available in this browser, so it cannot save a recording.",
      );
      return;
    }

    setRequesting(true);

    let displayStream: MediaStream;
    try {
      displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: fps, max: fps } },
        audio: includeSystemAudio,
      });
    } catch (caught) {
      const name = caught instanceof DOMException ? caught.name : "";
      if (requestId === requestIdRef.current) {
        setRequesting(false);
        setError(
          name === "NotAllowedError"
            ? "Screen sharing was cancelled or permission was denied."
            : "The browser could not start screen capture. Check your screen-sharing permissions.",
        );
      }
      return;
    }

    if (requestId !== requestIdRef.current) {
      displayStream.getTracks().forEach((track) => track.stop());
      return;
    }

    if (!displayStream.getVideoTracks().length) {
      displayStream.getTracks().forEach((track) => track.stop());
      setRequesting(false);
      setError("The capture request did not return a video track.");
      return;
    }

    rawStreamRef.current = displayStream;

    let micStream: MediaStream | null = null;
    if (includeMic) {
      try {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
      } catch {
        micStream = null;
        if (requestId === requestIdRef.current) {
          setStatus(
            "Microphone permission was denied — the recording will continue without microphone audio.",
          );
        }
      }
    }

    if (requestId !== requestIdRef.current) {
      displayStream.getTracks().forEach((track) => track.stop());
      micStream?.getTracks().forEach((track) => track.stop());
      return;
    }

    micStreamRef.current = micStream;
    setRequesting(false);

    if (includeSystemAudio && !displayStream.getAudioTracks().length) {
      setStatus(
        includeMic
          ? "The shared source does not provide system audio — only microphone audio will be captured."
          : "The shared source does not provide system audio — this recording will be silent.",
      );
    }

    const proceed = await runCountdown(countdown, requestId);
    if (!proceed) return;

    let combinedStream: MediaStream;
    try {
      const built = await buildCombinedStream(
        displayStream,
        micStream,
        includeSystemAudio,
      );
      combinedStream = built.stream;
      audioContextRef.current = built.audioContext;
    } catch {
      combinedStream = new MediaStream([
        ...displayStream.getVideoTracks(),
        ...(includeSystemAudio ? displayStream.getAudioTracks() : []),
      ]);
    }

    if (requestId !== requestIdRef.current) {
      combinedStream.getTracks().forEach((track) => track.stop());
      displayStream.getTracks().forEach((track) => track.stop());
      micStream?.getTracks().forEach((track) => track.stop());
      cleanupMedia();
      return;
    }

    const hasAudio = combinedStream.getAudioTracks().length > 0;
    const mimeType = chooseRecordingType(hasAudio);
    if (!mimeType) {
      combinedStream.getTracks().forEach((track) => track.stop());
      displayStream.getTracks().forEach((track) => track.stop());
      micStream?.getTracks().forEach((track) => track.stop());
      cleanupMedia();
      setError(
        "This browser does not report a supported WebM recording format. No recording was started.",
      );
      return;
    }

    streamRef.current = combinedStream;
    chunksRef.current = [];

    try {
      const recorder = new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: QUALITY_PRESETS[quality].bitsPerSecond,
        audioBitsPerSecond: AUDIO_BITS_PER_SECOND,
      });
      recorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };

      recorder.onerror = () => {
        discardRef.current = true;
        setError(
          "The browser reported a recording error. Try a shorter capture or a different browser.",
        );
        if (recorder.state !== "inactive") {
          try {
            recorder.stop();
          } catch {
            /* ignore */
          }
        }
        cleanupMedia();
        setRecording(false);
        setPaused(false);
        setStopping(false);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || mimeType,
        });
        chunksRef.current = [];
        const wasDiscarded = discardRef.current;
        cleanupMedia();

        setRecording(false);
        setPaused(false);
        setStopping(false);

        if (wasDiscarded) return;

        if (blob.size) {
          const blobType = blob.type || mimeType;
          const extension = blobType.includes("mp4") ? "mp4" : "webm";
          setResultType(blobType);
          setResultName(buildTimestampName(extension));
          setResultSize(blob.size);
          setResultDuration(secondsRef.current);
          setResultUrl(URL.createObjectURL(blob));
          setStatus(
            `Recording ready · ${formatBytes(blob.size)} · ${formatDuration(
              secondsRef.current,
            )}`,
          );
        } else {
          setError(
            "No recording data was produced. Check that the selected screen or window stayed shared.",
          );
        }
      };

      const [videoTrack] = displayStream.getVideoTracks();
      videoTrack?.addEventListener(
        "ended",
        () => {
          setStatus("Screen sharing ended — finishing the recording.");
          if (recorder.state !== "inactive") {
            try {
              recorder.stop();
            } catch {
              /* ignore */
            }
          }
        },
        { once: true },
      );

      recorder.start(1000);
      setRecording(true);
      setPaused(false);
      startTimer();
    } catch {
      combinedStream.getTracks().forEach((track) => track.stop());
      displayStream.getTracks().forEach((track) => track.stop());
      micStream?.getTracks().forEach((track) => track.stop());
      cleanupMedia();
      setError(
        "The browser could not create a WebM recorder for this screen capture.",
      );
    }
  }

  function stop() {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      cleanupMedia();
      setRecording(false);
      setPaused(false);
      setStopping(false);
      return;
    }
    setStopping(true);
    try {
      recorder.stop();
    } catch {
      cleanupMedia();
      setRecording(false);
      setPaused(false);
      setStopping(false);
      setError("The recording could not be finalised cleanly.");
    }
  }

  function togglePause() {
    const recorder = recorderRef.current;
    if (!recorder) return;
    try {
      if (recorder.state === "recording") {
        recorder.pause();
        setPaused(true);
        if (timerRef.current !== null) {
          window.clearInterval(timerRef.current);
          timerRef.current = null;
        }
        setStatus("Recording paused.");
      } else if (recorder.state === "paused") {
        recorder.resume();
        setPaused(false);
        startTimer();
        setStatus("Recording resumed.");
      }
    } catch {
      setError("This browser could not pause or resume the recording.");
    }
  }

  const locked = requesting || recording || countdownLeft > 0;
  const extension = resultType.includes("mp4") ? "mp4" : "webm";
  const estimatedBytes = Math.round(
    ((QUALITY_PRESETS[quality].bitsPerSecond +
      (includeSystemAudio || includeMic ? AUDIO_BITS_PER_SECOND : 0)) /
      8) *
      seconds,
  );

  const dotClass = recording
    ? paused
      ? "sr-dot is-paused"
      : "sr-dot is-recording"
    : "sr-dot";

  const heroLabel = recording
    ? paused
      ? "PAUSED"
      : "RECORDING"
    : countdownLeft > 0
      ? "STARTING"
      : requesting
        ? "WAITING FOR PERMISSION"
        : "READY";

  return (
    <ToolShell title="Screen Recorder" wide onReset={reset}>
      {/* 
        Injected a local CSS variable so you can easily swap the theme color.
        It currently falls back to #ea580c (orange) to match your screenshot's border,
        but you can replace the fallback with your exact brand hex if it's different.
      */}
      <div className="suite-workspace" style={{ "--sr-theme": "var(--accent, var(--primary, #ea580c))" } as React.CSSProperties}>
        <div className="suite-workspace-intro">
          <div>
            <span className="suite-eyebrow">LOCAL SCREEN CAPTURE</span>
            <p>
              Record a screen, application window or browser tab with optional
              system and microphone audio. Nothing is uploaded — the file is
              created on your device.
            </p>
          </div>
          <span className="suite-local-badge">Saved on your device</span>
        </div>

        <section className="sr-hero">
          <div className="sr-status">
            <span className={dotClass} aria-hidden="true" />
            <div>
              <div className="sr-label">{heroLabel}</div>
              <div className="sr-timer" aria-live="off">
                {formatDuration(seconds)}
              </div>
              <div className="sr-meta">
                {recording
                  ? `${QUALITY_PRESETS[quality].label} · ${fps} fps · ≈ ${formatBytes(
                      estimatedBytes,
                    )}`
                  : countdownLeft > 0
                    ? `Recording starts in ${countdownLeft}s…`
                    : "Nothing is captured until you press start."}
              </div>
            </div>
          </div>

          <div className="sr-hero-actions">
            {countdownLeft > 0 ? (
              <button
                className="tool-secondary-button"
                type="button"
                onClick={cancelStart}
              >
                Cancel
              </button>
            ) : !recording ? (
              <button
                className="btn"
                type="button"
                disabled={requesting}
                onClick={() => void start()}
              >
                {requesting
                  ? "Waiting for screen permission…"
                  : "Choose screen and record"}
              </button>
            ) : (
              <>
                <button
                  className="tool-secondary-button"
                  type="button"
                  onClick={togglePause}
                  disabled={stopping}
                >
                  {paused ? "Resume recording" : "Pause recording"}
                </button>
                <button
                  className="btn"
                  type="button"
                  onClick={stop}
                  disabled={stopping}
                >
                  {stopping ? "Finishing…" : "Stop recording"}
                </button>
              </>
            )}
          </div>
        </section>

        <div className="suite-grid">
          <section className="suite-card">
            <h3>Capture settings</h3>

            <div className="suite-field">
              <span>Quality</span>
              <div
                className="sr-segmented"
                role="group"
                aria-label="Recording quality"
              >
                {(Object.keys(QUALITY_PRESETS) as Quality[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={quality === key ? "is-active" : ""}
                    aria-pressed={quality === key}
                    disabled={locked}
                    onClick={() => setQuality(key)}
                  >
                    {QUALITY_PRESETS[key].label}
                  </button>
                ))}
              </div>
              <small className="suite-muted">
                {QUALITY_PRESETS[quality].hint}
              </small>
            </div>

            <div className="suite-field">
              <span>Frame rate</span>
              <div
                className="sr-segmented"
                role="group"
                aria-label="Frame rate"
              >
                {([30, 60] as Fps[]).map((value) => (
                  <button
                    key={value}
                    type="button"
                    className={fps === value ? "is-active" : ""}
                    aria-pressed={fps === value}
                    disabled={locked}
                    onClick={() => setFps(value)}
                  >
                    {value} fps
                  </button>
                ))}
              </div>
            </div>

            <div className="sr-rows">
              <label className="sr-switch-row">
                <span className="sr-switch-text">
                  System audio
                  <small>
                    Capture the sound played by the shared tab or screen.
                  </small>
                </span>
                <span className="sr-switch">
                  <input
                    type="checkbox"
                    checked={includeSystemAudio}
                    disabled={locked}
                    onChange={(event) =>
                      setIncludeSystemAudio(event.target.checked)
                    }
                  />
                  <span />
                </span>
              </label>

              <label className="sr-switch-row">
                <span className="sr-switch-text">
                  Microphone
                  <small>
                    Mix your voice into the recording (extra permission prompt).
                  </small>
                </span>
                <span className="sr-switch">
                  <input
                    type="checkbox"
                    checked={includeMic}
                    disabled={locked}
                    onChange={(event) => setIncludeMic(event.target.checked)}
                  />
                  <span />
                </span>
              </label>
            </div>

            <label className="suite-field">
              <span>Countdown before recording</span>
              <select
                className="tool-input"
                value={countdown}
                disabled={locked}
                onChange={(event) =>
                  setCountdown(Number(event.target.value) as Countdown)
                }
              >
                <option value={0}>No countdown</option>
                <option value={3}>3 seconds</option>
                <option value={5}>5 seconds</option>
              </select>
            </label>

            <p className="suite-muted">
              Your browser asks which screen, window or tab to share. Audio
              availability depends on the source and the browser.
            </p>
          </section>

          <section className="suite-card">
            <h3>Recording file</h3>

            {resultUrl ? (
              <>
                <video
                  className="recording-preview"
                  src={resultUrl}
                  controls
                  playsInline
                />
                <div className="sr-chips">
                  <span className="sr-chip">{formatBytes(resultSize)}</span>
                  <span className="sr-chip">
                    {formatDuration(resultDuration)}
                  </span>
                  <span className="sr-chip">
                    {extension.toUpperCase()}
                  </span>
                </div>
                <a
                  className="btn"
                  href={resultUrl}
                  download={resultName || `screen-recording.${extension}`}
                >
                  Download {extension.toUpperCase()} recording
                </a>
              </>
            ) : (
              <div className="sr-empty">
                <div className="sr-empty-icon" aria-hidden="true">
                  ●
                </div>
                <p className="suite-muted">
                  Your recording preview and download link will appear here
                  once you stop.
                </p>
              </div>
            )}

            {(error || status) && (
              <p
                className={`suite-message${error ? " is-error" : ""}`}
                role={error ? "alert" : "status"}
              >
                {error || status}
              </p>
            )}
          </section>
        </div>

        <p className="suite-muted">
          The output format is chosen from the formats your browser reports as
          supported. This tool does not re-encode or promise MP4 — recordings
          are usually WebM. Screen capture requires HTTPS or localhost and your
          explicit permission. Keep this page open while recording; long
          captures are held in memory, so very long sessions can be heavy on
          the device.
        </p>

        <style jsx>{`
          .sr-hero {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 18px 24px;
            padding: 22px 24px;
            margin-bottom: 18px;
            border-radius: 20px;
            border: 1px solid color-mix(in srgb, var(--sr-theme) 28%, transparent);
            background:
              radial-gradient(
                120% 180% at 0% 0%,
                color-mix(in srgb, var(--sr-theme) 16%, transparent),
                transparent 60%
              ),
              radial-gradient(
                120% 180% at 100% 100%,
                color-mix(in srgb, var(--sr-theme) 12%, transparent),
                transparent 60%
              );
            box-shadow: 0 18px 40px -28px rgba(15, 23, 42, 0.55);
          }

          .sr-status {
            display: flex;
            align-items: center;
            gap: 14px;
            min-width: 0;
          }

          .sr-dot {
            width: 12px;
            height: 12px;
            flex: none;
            border-radius: 999px;
            background: #94a3b8;
            transition: background 0.2s ease;
          }

          .sr-dot.is-recording {
            background: #ef4444;
            animation: sr-pulse 1.6s infinite;
          }

          .sr-dot.is-paused {
            background: #f59e0b;
          }

          @keyframes sr-pulse {
            0% {
              box-shadow: 0 0 0 0 rgba(239, 68, 68, 0.55);
            }
            70% {
              box-shadow: 0 0 0 12px rgba(239, 68, 68, 0);
            }
            100% {
              box-shadow: 0 0 0 0 rgba(239, 68, 68, 0);
            }
          }

          .sr-label {
            font-size: 0.72rem;
            letter-spacing: 0.16em;
            text-transform: uppercase;
            opacity: 0.7;
          }

          .sr-timer {
            font-variant-numeric: tabular-nums;
            font-size: clamp(1.9rem, 4vw, 2.6rem);
            font-weight: 700;
            line-height: 1.05;
            letter-spacing: 0.02em;
          }

          .sr-meta {
            margin-top: 4px;
            font-size: 0.82rem;
            opacity: 0.75;
          }

          .sr-hero-actions {
            display: flex;
            flex-wrap: wrap;
            gap: 10px;
          }

          .sr-segmented {
            display: inline-flex;
            flex-wrap: wrap;
            gap: 4px;
            padding: 4px;
            border-radius: 12px;
            border: 1px solid rgba(148, 163, 184, 0.35);
            background: rgba(148, 163, 184, 0.08);
          }

          .sr-segmented button {
            border: 0;
            padding: 8px 14px;
            border-radius: 9px;
            background: transparent;
            color: inherit;
            font: inherit;
            font-size: 0.86rem;
            cursor: pointer;
            opacity: 0.75;
            transition: all 0.15s ease;
          }

          /* Fixed Hover Visibility & Theme Color */
          .sr-segmented button:hover:not(:disabled) {
            opacity: 1;
            background: color-mix(in srgb, var(--sr-theme) 12%, transparent);
            color: var(--sr-theme);
          }

          /* Fixed Active State Contrast & Theme Color */
          .sr-segmented button.is-active {
            background: var(--sr-theme) !important;
            color: #ffffff !important;
            opacity: 1 !important;
            box-shadow: 0 6px 16px -8px var(--sr-theme) !important;
          }

          .sr-segmented button:disabled {
            cursor: not-allowed;
            opacity: 0.45;
          }

          .sr-rows {
            display: grid;
            gap: 10px;
            margin: 4px 0 16px;
          }

          .sr-switch-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 14px;
            padding: 12px 14px;
            border-radius: 12px;
            border: 1px solid rgba(148, 163, 184, 0.28);
            cursor: pointer;
            transition: border-color 0.15s ease, background 0.15s ease;
          }

          .sr-switch-row:hover {
            border-color: color-mix(in srgb, var(--sr-theme) 45%, transparent);
            background: color-mix(in srgb, var(--sr-theme) 5%, transparent);
          }

          .sr-switch-text {
            display: block;
            font-size: 0.9rem;
            font-weight: 600;
          }

          .sr-switch-text small {
            display: block;
            margin-top: 2px;
            font-size: 0.78rem;
            font-weight: 400;
            opacity: 0.68;
          }

          .sr-switch {
            position: relative;
            flex: none;
            width: 44px;
            height: 24px;
          }

          .sr-switch input {
            position: absolute;
            inset: 0;
            margin: 0;
            opacity: 0;
            cursor: pointer;
          }

          .sr-switch span {
            position: absolute;
            inset: 0;
            border-radius: 999px;
            background: rgba(148, 163, 184, 0.45);
            transition: background 0.18s ease;
          }

          .sr-switch span::after {
            content: "";
            position: absolute;
            top: 3px;
            left: 3px;
            width: 18px;
            height: 18px;
            border-radius: 999px;
            background: #fff;
            box-shadow: 0 1px 3px rgba(15, 23, 42, 0.35);
            transition: transform 0.18s ease;
          }

          .sr-switch input:checked + span {
            background: var(--sr-theme);
          }

          .sr-switch input:checked + span::after {
            transform: translateX(20px);
          }

          .sr-switch input:disabled + span {
            opacity: 0.5;
          }

          .sr-switch input:focus-visible + span {
            outline: 2px solid var(--sr-theme);
            outline-offset: 2px;
          }

          .sr-chips {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            margin-bottom: 12px;
          }

          .sr-chip {
            padding: 4px 10px;
            border-radius: 999px;
            font-size: 0.76rem;
            font-variant-numeric: tabular-nums;
            border: 1px solid rgba(148, 163, 184, 0.35);
            background: rgba(148, 163, 184, 0.1);
          }

          .sr-empty {
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 10px;
            min-height: 180px;
            padding: 24px;
            border-radius: 14px;
            border: 1px dashed rgba(148, 163, 184, 0.45);
            text-align: center;
          }

          .sr-empty-icon {
            font-size: 1.4rem;
            color: var(--sr-theme);
            opacity: 0.6;
          }

          .recording-preview {
            display: block;
            width: 100%;
            max-height: 360px;
            margin-bottom: 12px;
            border-radius: 12px;
            background: #111;
          }

          @media (max-width: 700px) {
            .suite-grid {
              grid-template-columns: 1fr;
            }

            .sr-hero {
              padding: 18px;
            }

            .sr-hero-actions {
              width: 100%;
            }
          }
        `}</style>
      </div>
    </ToolShell>
  );
}