"use client";

import { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";
import { encodeMp3, loadMp3Encoder } from "../audio-utils/encodeMp3";

type AudioContextWindow = Window & { webkitAudioContext?: typeof AudioContext };

const MAX_BYTES = 150 * 1024 * 1024;
const MAX_FAST_SECONDS = 20 * 60;
const MAX_REALTIME_SECONDS = 3 * 60;

const BITRATE_OPTIONS = [
  { value: 128, label: "128 kbps · compact" },
  { value: 192, label: "192 kbps · balanced" },
  { value: 256, label: "256 kbps · high quality" },
  { value: 320, label: "320 kbps · maximum" },
];

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function probeVideoDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "metadata";

    let settled = false;
    const cleanup = () => {
      video.onloadedmetadata = null;
      video.onerror = null;
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    };

    video.onloadedmetadata = () => {
      if (settled) return;
      settled = true;
      const duration = video.duration;
      cleanup();
      if (!Number.isFinite(duration) || duration <= 0) {
        reject(new Error("The video duration could not be read."));
        return;
      }
      resolve(duration);
    };

    video.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("The browser could not decode this MP4. Check the codec or try another file."));
    };

    video.src = url;
  });
}

function peakAmplitude(buffer: AudioBuffer, startSeconds: number, endSeconds: number): number {
  const rate = buffer.sampleRate;
  const from = Math.max(0, Math.floor(startSeconds * rate));
  const to = Math.min(buffer.length, Math.ceil(endSeconds * rate));
  if (to <= from) return 0;
  const stride = Math.max(1, Math.floor((to - from) / 250000));
  let peak = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
    const data = buffer.getChannelData(channel);
    for (let index = from; index < to; index += stride) {
      const value = Math.abs(data[index]);
      if (value > peak) peak = value;
    }
  }
  return peak;
}

export default function Mp4ToMp3Converter() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [duration, setDuration] = useState(0);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [bitrate, setBitrate] = useState(192);
  const [resultUrl, setResultUrl] = useState("");
  const [resultMeta, setResultMeta] = useState<{ name: string; size: number; seconds: number; bitrate: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [percent, setPercent] = useState(0);
  const [progressText, setProgressText] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);

  const operationRef = useRef(0);
  const probeTokenRef = useRef(0);
  const contextRef = useRef<AudioContext | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!resultUrl) return;
    return () => URL.revokeObjectURL(resultUrl);
  }, [resultUrl]);

  useEffect(
    () => () => {
      cancelRef.current?.();
      operationRef.current += 1;
      probeTokenRef.current += 1;
      const context = contextRef.current;
      if (context && context.state !== "closed") void context.close();
    },
    [],
  );

  function teardownContext() {
    const context = contextRef.current;
    if (context && context.state !== "closed") void context.close();
    contextRef.current = null;
  }

  async function pickFile(next: File | null) {
    cancelRef.current?.();
    cancelRef.current = null;
    operationRef.current += 1;
    teardownContext();

    const probeToken = ++probeTokenRef.current;
    if (fileInput.current) fileInput.current.value = "";

    setFile(null);
    setDuration(0);
    setTrimStart(0);
    setTrimEnd(0);
    setResultUrl("");
    setResultMeta(null);
    setBusy(false);
    setPercent(0);
    setProgressText("");
    setStatus("");
    setError("");

    if (!next) return;

    if (next.type !== "video/mp4" && !next.name.toLowerCase().endsWith(".mp4")) {
      setError("Choose an MP4 file.");
      return;
    }
    if (next.size > MAX_BYTES) {
      setError(`Choose an MP4 smaller than ${formatBytes(MAX_BYTES)} to keep browser memory use reasonable.`);
      return;
    }

    setFile(next);
    setProgressText("Reading video metadata…");

    try {
      const seconds = await probeVideoDuration(next);
      if (probeTokenRef.current !== probeToken) return;
      setDuration(seconds);
      setTrimStart(0);
      setTrimEnd(seconds);
      setProgressText("");
    } catch (caught) {
      if (probeTokenRef.current !== probeToken) return;
      setFile(null);
      setProgressText("");
      setError(caught instanceof Error ? caught.message : "Could not read this video.");
    }
  }

  function reset() {
    void pickFile(null);
  }

  function cancel() {
    cancelRef.current?.();
    cancelRef.current = null;
    setBusy(false);
    setPercent(0);
    setProgressText("");
    setError("");
    setStatus("Conversion canceled.");
  }

  async function convert() {
    setError("");
    setStatus("");
    setResultUrl("");
    setResultMeta(null);
    setPercent(0);

    if (!file) {
      setError("Choose an MP4 video first.");
      return;
    }
    if (duration > 0 && trimEnd - trimStart < 1) {
      setError("Choose at least 1 second of audio to convert.");
      return;
    }

    const AudioContextConstructor = window.AudioContext || (window as AudioContextWindow).webkitAudioContext;
    if (!AudioContextConstructor) {
      setError("This browser does not support the Web Audio API.");
      return;
    }

    const operationId = ++operationRef.current;
    const isStale = () => operationRef.current !== operationId;

    let cancelled = false;
    let rejectCancel: (reason: Error) => void = () => {};
    const cancellation = new Promise<never>((_, reject) => {
      rejectCancel = reject;
    });
    void cancellation.catch(() => {});

    let audioContext: AudioContext | null = null;
    let video: HTMLVideoElement | null = null;
    let processor: ScriptProcessorNode | null = null;
    let sourceNode: MediaElementAudioSourceNode | null = null;
    let muteNode: GainNode | null = null;
    let inputUrl = "";
    let encoderError: unknown = null;

    const encoderPromise = loadMp3Encoder().catch((caught) => {
      encoderError = caught;
    });

    const cancelOperation = () => {
      if (isStale()) return;
      cancelled = true;
      operationRef.current += 1;
      rejectCancel(new Error("Conversion canceled."));
      if (video) video.pause();
      if (audioContext && audioContext.state !== "closed") void audioContext.close();
      audioContext = null;
      contextRef.current = null;
    };
    cancelRef.current = cancelOperation;

    setBusy(true);
    setPercent(0);
    setProgressText("Opening the MP4 and decoding its audio track…");

    try {
      const context = new AudioContextConstructor();
      audioContext = context;
      contextRef.current = context;

      if (context.state === "suspended") {
        await Promise.race([context.resume(), cancellation]);
      }
      if (isStale()) return;

      let audioBuffer: AudioBuffer | null = null;

      try {
        const raw = await Promise.race([file.arrayBuffer(), cancellation]);
        if (isStale()) return;
        audioBuffer = await Promise.race([context.decodeAudioData(raw), cancellation]);
      } catch (caught) {
        if (cancelled || isStale()) throw caught;
        audioBuffer = null;
      }
      if (isStale()) return;

      let availableSeconds = 0;

      if (audioBuffer && audioBuffer.length > 0) {
        if (audioBuffer.duration > MAX_FAST_SECONDS) {
          throw new Error(`This tool supports videos up to ${MAX_FAST_SECONDS / 60} minutes.`);
        }
        availableSeconds = audioBuffer.length / audioBuffer.sampleRate;
      } else {
        setProgressText("Falling back to real-time decoding…");

        inputUrl = URL.createObjectURL(file);
        const element = document.createElement("video");
        video = element;
        element.preload = "auto";
        element.playsInline = true;
        element.src = inputUrl;

        await Promise.race([
          new Promise<void>((resolve, reject) => {
            element.onloadedmetadata = () => resolve();
            element.onerror = () => reject(new Error("The browser could not decode this MP4. Check the codec or try another file."));
          }),
          cancellation,
        ]);
        if (isStale()) return;

        const videoDuration = element.duration;
        if (!Number.isFinite(videoDuration) || videoDuration <= 0) {
          throw new Error("The video duration could not be read.");
        }
        if (videoDuration > MAX_REALTIME_SECONDS) {
          throw new Error("Real-time decoding is limited to 3 minutes. Try a shorter clip.");
        }

        sourceNode = context.createMediaElementSource(element);
        processor = context.createScriptProcessor(4096, 2, 2);

        const totalFrames = Math.ceil(videoDuration * context.sampleRate);
        const captured = context.createBuffer(2, totalFrames, context.sampleRate);
        const channelData = [captured.getChannelData(0), captured.getChannelData(1)];

        let frames = 0;
        let peak = 0;

        processor.onaudioprocess = (event) => {
          if (isStale()) return;
          const input = event.inputBuffer;
          if (!input.numberOfChannels) return;
          const length = Math.min(input.length, totalFrames - frames);
          if (length <= 0) return;

          for (let channel = 0; channel < 2; channel += 1) {
            const samples = input.getChannelData(Math.min(channel, input.numberOfChannels - 1));
            channelData[channel].set(samples.subarray(0, length), frames);
            for (let index = 0; index < length; index += 1) {
              const value = samples[index];
              if (value > peak) peak = value;
              else if (-value > peak) peak = -value;
            }
          }
          frames += length;

          for (let channel = 0; channel < event.outputBuffer.numberOfChannels; channel += 1) {
            event.outputBuffer.getChannelData(channel).fill(0);
          }

          const current = Math.min(element.currentTime, videoDuration);
          setPercent(Math.min(99, Math.round((current / videoDuration) * 100)));
          setProgressText(`Decoding in real time · ${formatTime(current)} / ${formatTime(videoDuration)}`);
        };

        muteNode = context.createGain();
        muteNode.gain.value = 0;
        sourceNode.connect(processor);
        processor.connect(muteNode);
        muteNode.connect(context.destination);

        const finished = new Promise<void>((resolve, reject) => {
          element.onended = () => resolve();
          element.onerror = () => reject(new Error("Playback stopped because the MP4 could not be decoded."));
        });

        await Promise.race([element.play(), cancellation]);
        await Promise.race([finished, cancellation]);
        if (isStale()) return;

        processor.onaudioprocess = null;

        if (frames < context.sampleRate * 0.25) {
          throw new Error("The browser produced almost no audio samples. This MP4 may not contain a supported audio track.");
        }
        if (peak < 1e-6) {
          throw new Error("The decoded audio is silent. This MP4 may have no audio track or may contain only silence.");
        }

        audioBuffer = captured;
        availableSeconds = frames / context.sampleRate;
      }

      if (!audioBuffer) throw new Error("Could not decode audio from this MP4.");
      if (isStale()) return;

      const start = Math.min(Math.max(0, trimStart), availableSeconds);
      const end = Math.min(Math.max(start + 0.5, trimEnd), availableSeconds);
      if (end - start < 0.5) throw new Error("The selected range is too short.");

      if (peakAmplitude(audioBuffer, start, end) < 1e-6) {
        throw new Error("The selected range is silent. Pick a section that contains audio.");
      }

      setProgressText("Loading the MP3 encoder…");
      await encoderPromise;
      if (isStale()) return;
      if (encoderError) throw new Error("The MP3 encoder could not be loaded. Check your connection and try again.");

      setPercent(0);
      setProgressText("Encoding MP3 · 0%");

      const mp3 = await encodeMp3(
        audioBuffer,
        start,
        end,
        bitrate,
        (value) => {
          if (isStale()) return;
          setPercent(value);
          setProgressText(`Encoding MP3 · ${value}%`);
        },
        isStale,
      );
      if (isStale()) return;

      const url = URL.createObjectURL(mp3);
      const baseName = file.name.replace(/\.[^.]+$/, "") || "extracted-audio";
      setResultUrl(url);
      setResultMeta({ name: `${baseName}.mp3`, size: mp3.size, seconds: end - start, bitrate });
      setPercent(100);
      setProgressText("");
      setStatus(`MP3 ready · ${formatTime(end - start)} · ${bitrate} kbps · ${formatBytes(mp3.size)}`);
    } catch (caught) {
      if (!cancelled && !isStale()) {
        setError(caught instanceof Error ? caught.message : "MP3 conversion failed.");
        setProgressText("");
      }
    } finally {
      if (cancelRef.current === cancelOperation) cancelRef.current = null;

      if (processor) {
        processor.onaudioprocess = null;
        try {
          processor.disconnect();
        } catch {
          /* already disconnected */
        }
      }
      if (sourceNode) {
        try {
          sourceNode.disconnect();
        } catch {
          /* already disconnected */
        }
      }
      if (muteNode) {
        try {
          muteNode.disconnect();
        } catch {
          /* already disconnected */
        }
      }
      if (video) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
      if (inputUrl) URL.revokeObjectURL(inputUrl);
      if (audioContext && audioContext.state !== "closed") await audioContext.close();
      if (contextRef.current === audioContext) contextRef.current = null;

      if (!isStale()) {
        setBusy(false);
      }
    }
  }

  const selectedSeconds = duration > 0 ? Math.max(0, trimEnd - trimStart) : 0;
  const estimatedSize = (bitrate * 1000 * selectedSeconds) / 8;

  return (
    <ToolShell title="MP4 to MP3 Converter" wide onReset={reset}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div>
            <span className="suite-eyebrow">LOCAL VIDEO → AUDIO</span>
            <p>Extract a clean MP3 from a short MP4. Decoding and encoding happen entirely on this device.</p>
          </div>
          <span className="suite-local-badge">100% on-device</span>
        </div>

        <div className="suite-grid">
          <section className="suite-card">
            <h3>1 · Choose a video</h3>

            <input
              ref={fileInput}
              className="tool-input"
              type="file"
              accept="video/mp4,.mp4"
              hidden
              disabled={busy}
              onChange={(event) => void pickFile(event.currentTarget.files?.[0] ?? null)}
            />

            <div
              className={`dropzone${dragging ? " is-over" : ""}${file ? " has-file" : ""}${busy ? " is-disabled" : ""}`}
              role="button"
              tabIndex={busy ? -1 : 0}
              aria-label="Choose an MP4 file"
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
              onDragOver={(event) => {
                event.preventDefault();
                if (!busy) setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                if (busy) return;
                const dropped = event.dataTransfer.files?.[0];
                if (dropped) void pickFile(dropped);
              }}
            >
              {file ? (
                <>
                  <strong>{file.name}</strong>
                  <span className="dropzone-meta">
                    {formatBytes(file.size)}
                    {duration > 0 ? ` · ${formatTime(duration)}` : ""}
                  </span>
                  <span className="dropzone-hint">Click or drop to replace</span>
                </>
              ) : (
                <>
                  <strong>Drop an MP4 here</strong>
                  <span className="dropzone-hint">or click to browse · up to {formatBytes(MAX_BYTES)} · 20 minutes</span>
                </>
              )}
            </div>

            {duration > 0 && (
              <div className="trim">
                <div className="trim-row">
                  <label htmlFor="trim-start">
                    <span>Start</span>
                    <span className="trim-value">{formatTime(trimStart)}</span>
                  </label>
                  <input
                    id="trim-start"
                    type="range"
                    min={0}
                    max={duration}
                    step={0.1}
                    value={trimStart}
                    disabled={busy}
                    onChange={(event) => {
                      const next = Math.min(Number(event.target.value), trimEnd - 0.5);
                      setTrimStart(Math.max(0, next));
                    }}
                  />
                </div>
                <div className="trim-row">
                  <label htmlFor="trim-end">
                    <span>End</span>
                    <span className="trim-value">{formatTime(trimEnd)}</span>
                  </label>
                  <input
                    id="trim-end"
                    type="range"
                    min={0}
                    max={duration}
                    step={0.1}
                    value={trimEnd}
                    disabled={busy}
                    onChange={(event) => {
                      const next = Math.max(Number(event.target.value), trimStart + 0.5);
                      setTrimEnd(Math.min(duration, next));
                    }}
                  />
                </div>
                <p className="suite-muted">
                  Selected {formatTime(selectedSeconds)} · estimated output {formatBytes(estimatedSize)}
                </p>
              </div>
            )}

            <label className="suite-field">
              MP3 quality · {bitrate} kbps
              <select
                className="tool-input"
                value={bitrate}
                disabled={busy}
                onChange={(event) => setBitrate(Number(event.target.value))}
              >
                {BITRATE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="actions">
              <button
                type="button"
                className="btn"
                disabled={busy || !file || duration <= 0}
                onClick={() => void convert()}
              >
                {busy ? "Converting…" : "Convert to MP3"}
              </button>
              {busy && (
                <button type="button" className="tool-secondary-button" onClick={cancel}>
                  Cancel
                </button>
              )}
            </div>

            {busy && (
              <div className="progress">
                <div className="progress-track" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percent)}>
                  <div className="progress-fill" style={{ width: `${Math.max(2, Math.min(100, percent))}%` }} />
                </div>
                <p className="progress-label" role="status">
                  {progressText || "Working…"}
                </p>
              </div>
            )}
          </section>

          <section className="suite-card">
            <h3>2 · MP3 export</h3>

            {resultUrl ? (
              <>
                <audio className="audio-player" src={resultUrl} controls />
                <div className="result-meta">
                  <span>{formatTime(resultMeta?.seconds ?? 0)}</span>
                  <span>{resultMeta?.bitrate ?? bitrate} kbps</span>
                  <span>{resultMeta ? formatBytes(resultMeta.size) : ""}</span>
                </div>
                <a className="btn" href={resultUrl} download={resultMeta?.name || "extracted-audio.mp3"}>
                  Download MP3
                </a>
              </>
            ) : (
              <p className="suite-muted">Your MP3 will appear here. Nothing is uploaded to a server.</p>
            )}

            {error && (
              <p className="suite-message is-error" role="alert">
                {error}
              </p>
            )}
            {!error && status && (
              <p className="suite-message" role="status">
                {status}
              </p>
            )}
          </section>
        </div>

        <p className="suite-muted">
          The first conversion loads the MP3 encoder from jsDelivr. The selected video is decoded and encoded locally in
          your browser and is never uploaded. Your browser must support the codecs inside your MP4.
        </p>

        <style jsx>{`
          .dropzone {
            display: flex;
            flex-direction: column;
            gap: 4px;
            align-items: center;
            justify-content: center;
            text-align: center;
            padding: 22px 16px;
            border-radius: 14px;
            border: 1.5px dashed rgba(120, 130, 155, 0.45);
            background: rgba(120, 130, 155, 0.06);
            cursor: pointer;
            transition: border-color 0.18s ease, background 0.18s ease, transform 0.18s ease;
            outline: none;
          }
          .dropzone:hover,
          .dropzone:focus-visible {
            border-color: rgba(99, 102, 241, 0.65);
            background: rgba(99, 102, 241, 0.07);
          }
          .dropzone:focus-visible {
            box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.28);
          }
          .dropzone.is-over {
            border-color: #6366f1;
            background: rgba(99, 102, 241, 0.14);
            transform: scale(1.01);
          }
          .dropzone.has-file {
            border-style: solid;
            border-color: rgba(34, 197, 94, 0.55);
            background: rgba(34, 197, 94, 0.07);
          }
          .dropzone.is-disabled {
            cursor: not-allowed;
            opacity: 0.65;
          }
          .dropzone strong {
            font-size: 15px;
            font-weight: 600;
            word-break: break-all;
          }
          .dropzone-meta {
            font-size: 12.5px;
            opacity: 0.75;
            font-variant-numeric: tabular-nums;
          }
          .dropzone-hint {
            font-size: 12px;
            opacity: 0.6;
          }

          .trim {
            display: flex;
            flex-direction: column;
            gap: 10px;
            margin: 16px 0 4px;
          }
          .trim-row {
            display: grid;
            gap: 4px;
          }
          .trim-row label {
            display: flex;
            justify-content: space-between;
            align-items: baseline;
            font-size: 12.5px;
            font-weight: 600;
            letter-spacing: 0.02em;
          }
          .trim-value {
            font-variant-numeric: tabular-nums;
            opacity: 0.75;
            font-weight: 500;
          }
          .trim-row input[type="range"] {
            width: 100%;
            accent-color: #6366f1;
          }

          .actions {
            display: flex;
            flex-wrap: wrap;
            gap: 10px;
            margin-top: 6px;
          }

          .progress {
            display: grid;
            gap: 8px;
            margin-top: 14px;
          }
          .progress-track {
            height: 8px;
            border-radius: 999px;
            background: rgba(120, 130, 155, 0.22);
            overflow: hidden;
          }
          .progress-fill {
            height: 100%;
            border-radius: 999px;
            background: linear-gradient(90deg, #6366f1, #06b6d4);
            transition: width 0.2s ease;
          }
          .progress-label {
            margin: 0;
            font-size: 12.5px;
            opacity: 0.8;
            font-variant-numeric: tabular-nums;
          }

          .audio-player {
            display: block;
            width: 100%;
            margin: 10px 0;
          }
          .result-meta {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            margin: 4px 0 12px;
          }
          .result-meta span {
            font-size: 11.5px;
            font-weight: 600;
            letter-spacing: 0.03em;
            padding: 4px 9px;
            border-radius: 999px;
            background: rgba(120, 130, 155, 0.14);
            font-variant-numeric: tabular-nums;
          }

          @media (max-width: 700px) {
            .suite-grid {
              grid-template-columns: 1fr;
            }
          }
        `}</style>
      </div>
    </ToolShell>
  );
}