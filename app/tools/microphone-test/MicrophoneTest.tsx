"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type MicrophoneDevice = {
  deviceId: string;
  label: string;
};

type VisualizerTab = "waveform" | "spectrum";

const BRAND = "#ff5a1f";
const BRAND_DARK = "#e64a14";

const CLIP_PEAK = 0.98;
const SILENCE_RMS = 0.012;
const SILENCE_MS = 1600;
const UI_THROTTLE_MS = 90;

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function formatTime(totalSeconds: number) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function getSupportedMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;

  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/ogg",
    "audio/mp4",
  ];

  for (const candidate of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(candidate)) return candidate;
    } catch {
      // ignore and keep trying
    }
  }

  return undefined;
}

function extensionForMime(mime: string) {
  if (mime.includes("ogg")) return "ogg";
  if (mime.includes("mp4")) return "m4a";
  if (mime.includes("mpeg")) return "mp3";
  return "webm";
}

export default function MicrophoneTest() {
  // ---------------------------------------------------------------- state
  const [isTesting, setIsTesting] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [level, setLevel] = useState(0);
  const [peak, setPeak] = useState(0);
  const [db, setDb] = useState(-60);
  const [sessionPeak, setSessionPeak] = useState(0);
  const [silent, setSilent] = useState(true);
  const [isClipping, setIsClipping] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [sampleRate, setSampleRate] = useState(0);

  const [devices, setDevices] = useState<MicrophoneDevice[]>([]);
  const [selectedDevice, setSelectedDevice] = useState("");
  const [sensitivity, setSensitivity] = useState(1);

  const [status, setStatus] = useState(
    "Ready when you are. Press “Start microphone test” to begin."
  );
  const [error, setError] = useState("");

  const [activeTab, setActiveTab] = useState<VisualizerTab>("waveform");

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const [recordingExt, setRecordingExt] = useState("webm");
  const [recordingError, setRecordingError] = useState("");

  // ----------------------------------------------------------------- refs
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const rafRef = useRef<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const meterFillRef = useRef<HTMLDivElement | null>(null);
  const peakMarkerRef = useRef<HTMLDivElement | null>(null);

  const levelRef = useRef(0);
  const peakRef = useRef(0);
  const sessionPeakRef = useRef(0);
  const clipUntilRef = useRef(0);
  const lastSoundAtRef = useRef(0);
  const lastUiRef = useRef(0);

  const sensitivityRef = useRef(1);
  const activeTabRef = useRef<VisualizerTab>("waveform");
  const isTestingRef = useRef(false);
  const startingRef = useRef(false);
  const aliveRef = useRef(true);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingUrlRef = useRef<string | null>(null);

  // keep mirrors in sync
  useEffect(() => {
    sensitivityRef.current = sensitivity;
  }, [sensitivity]);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  // ------------------------------------------------------------- devices
  const loadDevices = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;

      const allDevices = await navigator.mediaDevices.enumerateDevices();

      const microphones = allDevices
        .filter((device) => device.kind === "audioinput" && device.deviceId)
        .map((device, index) => ({
          deviceId: device.deviceId,
          label: device.label || `Microphone ${index + 1}`,
        }));

      setDevices(microphones);
      setSelectedDevice((prev) =>
        prev && !microphones.some((device) => device.deviceId === prev)
          ? ""
          : prev
      );
    } catch {
      setError("Unable to list microphone devices.");
    }
  }, []);

  // ------------------------------------------------------------- cleanup
  const releaseAudio = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    try {
      sourceRef.current?.disconnect();
    } catch {
      // ignore
    }
    sourceRef.current = null;
    analyserRef.current = null;

    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context && context.state !== "closed") {
      void context.close().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    aliveRef.current = true;

    void loadDevices();

    const mediaDevices = navigator.mediaDevices;
    const handleDeviceChange = () => {
      void loadDevices();
    };
    mediaDevices?.addEventListener?.("devicechange", handleDeviceChange);

    return () => {
      aliveRef.current = false;
      mediaDevices?.removeEventListener?.("devicechange", handleDeviceChange);
      releaseAudio();

      const recorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
      if (recorder && recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }

      if (recordingUrlRef.current) {
        URL.revokeObjectURL(recordingUrlRef.current);
        recordingUrlRef.current = null;
      }
    };
  }, [loadDevices, releaseAudio]);

  // ------------------------------------------------------------- timers
  useEffect(() => {
    if (!isTesting) return;
    const id = window.setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => window.clearInterval(id);
  }, [isTesting]);

  useEffect(() => {
    if (!isRecording) return;
    const id = window.setInterval(
      () => setRecordingSeconds((value) => value + 1),
      1000
    );
    return () => window.clearInterval(id);
  }, [isRecording]);

  // --------------------------------------------------------- visualizer
  const drawVisualizer = useCallback(
    (timeData: Uint8Array, freqData: Uint8Array) => {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const rect = canvas.getBoundingClientRect();
      const cssWidth = rect.width;
      const cssHeight = rect.height;
      if (cssWidth < 2 || cssHeight < 2) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetWidth = Math.round(cssWidth * dpr);
      const targetHeight = Math.round(cssHeight * dpr);

      if (canvas.width !== targetWidth || canvas.height !== targetHeight) {
        canvas.width = targetWidth;
        canvas.height = targetHeight;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssWidth, cssHeight);

      if (activeTabRef.current === "waveform") {
        ctx.strokeStyle = "rgba(255, 90, 31, 0.09)";
        ctx.lineWidth = 1;
        for (let i = 1; i < 4; i += 1) {
          const y = Math.round((cssHeight / 4) * i) + 0.5;
          ctx.beginPath();
          ctx.moveTo(0, y);
          ctx.lineTo(cssWidth, y);
          ctx.stroke();
        }

        const gradient = ctx.createLinearGradient(0, 0, cssWidth, 0);
        gradient.addColorStop(0, BRAND);
        gradient.addColorStop(1, BRAND_DARK);

        ctx.strokeStyle = gradient;
        ctx.lineWidth = 2;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        ctx.beginPath();

        const length = timeData.length;
        for (let x = 0; x <= cssWidth; x += 1) {
          const index = Math.min(
            length - 1,
            Math.floor((x / cssWidth) * length)
          );
          const value = (timeData[index] - 128) / 128;
          const y = cssHeight / 2 + value * (cssHeight / 2) * 0.9;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        return;
      }

      const bars = Math.min(56, freqData.length);
      const gap = 2;
      const barWidth = Math.max(1, (cssWidth - gap * (bars - 1)) / bars);

      const gradient = ctx.createLinearGradient(0, cssHeight, 0, 0);
      gradient.addColorStop(0, "#ffb08a");
      gradient.addColorStop(0.55, BRAND);
      gradient.addColorStop(1, BRAND_DARK);
      ctx.fillStyle = gradient;

      const usable = Math.max(1, Math.floor(freqData.length * 0.72));

      for (let i = 0; i < bars; i += 1) {
        const index = Math.min(
          usable - 1,
          Math.floor(Math.pow(i / bars, 1.4) * usable)
        );
        const value = freqData[index] / 255;
        const height = Math.max(2, value * (cssHeight - 6));
        const x = i * (barWidth + gap);
        const y = cssHeight - height;
        const radius = Math.min(barWidth / 2, 3);

        if (typeof ctx.roundRect === "function") {
          ctx.beginPath();
          ctx.roundRect(x, y, barWidth, height, radius);
          ctx.fill();
        } else {
          ctx.fillRect(x, y, barWidth, height);
        }
      }
    },
    []
  );

  // --------------------------------------------------------------- stop
  const stopTest = useCallback(() => {
    if (!isTestingRef.current) return;
    isTestingRef.current = false;

    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
    setIsRecording(false);

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    try {
      sourceRef.current?.disconnect();
    } catch {
      // ignore
    }
    sourceRef.current = null;
    analyserRef.current = null;

    const context = audioContextRef.current;
    audioContextRef.current = null;
    if (context && context.state !== "closed") {
      void context.close().catch(() => undefined);
    }

    levelRef.current = 0;
    peakRef.current = 0;
    if (meterFillRef.current) meterFillRef.current.style.width = "0%";
    if (peakMarkerRef.current) peakMarkerRef.current.style.left = "0%";

    const canvas = canvasRef.current;
    const canvasContext = canvas?.getContext("2d");
    if (canvas && canvasContext) {
      canvasContext.save();
      canvasContext.setTransform(1, 0, 0, 1, 0, 0);
      canvasContext.clearRect(0, 0, canvas.width, canvas.height);
      canvasContext.restore();
    }

    setIsTesting(false);
    setLevel(0);
    setPeak(0);
    setDb(-60);
    setSilent(true);
    setIsClipping(false);
    setSampleRate(0);
    setStatus("Test stopped. You can start again at any time.");
  }, []);

  // -------------------------------------------------------------- start
  const startTest = async () => {
    if (isTestingRef.current || startingRef.current) return;
    startingRef.current = true;
    setIsStarting(true);

    setError("");
    setRecordingError("");
    setLevel(0);
    setPeak(0);
    setDb(-60);
    setSessionPeak(0);
    setElapsed(0);
    setSilent(true);
    setIsClipping(false);
    levelRef.current = 0;
    peakRef.current = 0;
    sessionPeakRef.current = 0;
    if (meterFillRef.current) meterFillRef.current.style.width = "0%";
    if (peakMarkerRef.current) peakMarkerRef.current.style.left = "0%";

    if (!navigator.mediaDevices?.getUserMedia) {
      setError(
        "Microphone access is not supported here. Use a modern browser over HTTPS or localhost."
      );
      setStatus("Microphone test could not start.");
      startingRef.current = false;
      setIsStarting(false);
      return;
    }

    try {
      setStatus("Requesting microphone permission…");

      const audioConstraints: MediaTrackConstraints = selectedDevice
        ? {
            deviceId: { exact: selectedDevice },
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          }
        : {
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          };

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: audioConstraints,
        video: false,
      });

      if (!aliveRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;

      const AudioContextCtor =
        window.AudioContext ??
        (
          window as unknown as {
            webkitAudioContext?: typeof AudioContext;
          }
        ).webkitAudioContext;

      if (!AudioContextCtor) {
        throw new Error("AudioContextUnavailable");
      }

      const audioContext = new AudioContextCtor();
      audioContextRef.current = audioContext;

      if (audioContext.state === "suspended") {
        await audioContext.resume();
      }

      const source = audioContext.createMediaStreamSource(stream);
      sourceRef.current = source;

      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.72;
      analyser.minDecibels = -90;
      analyser.maxDecibels = -10;
      source.connect(analyser);
      analyserRef.current = analyser;

      setSampleRate(audioContext.sampleRate);

      await loadDevices();

      stream.getAudioTracks().forEach((track) => {
        track.addEventListener("ended", () => {
          if (aliveRef.current && isTestingRef.current) {
            stopTest();
            setStatus("Microphone disconnected.");
          }
        });
      });

      const timeData = new Uint8Array(analyser.fftSize);
      const freqData = new Uint8Array(analyser.frequencyBinCount);

      const now = performance.now();
      lastSoundAtRef.current = now;
      lastUiRef.current = now;
      clipUntilRef.current = 0;

      isTestingRef.current = true;
      setIsTesting(true);
      setSilent(false);
      setStatus("Microphone is live. Speak normally to see the meter move.");

      const tick = (frameTime: number) => {
        const currentAnalyser = analyserRef.current;
        if (!currentAnalyser) return;

        currentAnalyser.getByteTimeDomainData(timeData);

        let sum = 0;
        let peakSample = 0;

        for (let i = 0; i < timeData.length; i += 1) {
          const value = (timeData[i] - 128) / 128;
          sum += value * value;
          const abs = value < 0 ? -value : value;
          if (abs > peakSample) peakSample = abs;
        }

        const rms = Math.sqrt(sum / timeData.length);
        const dbValue = 20 * Math.log10(Math.max(rms, 0.000001));

        if (activeTabRef.current === "spectrum") {
          currentAnalyser.getByteFrequencyData(freqData);
        }

        const mapped =
          clamp(((dbValue + 60) / 60) * 100, 0, 100) *
          sensitivityRef.current;

        const previous = levelRef.current;
        const target = clamp(mapped, 0, 100);
        const factor = target > previous ? 0.55 : 0.12;
        const next = previous + (target - previous) * factor;
        levelRef.current = next;

        if (next >= peakRef.current) {
          peakRef.current = next;
        } else {
          peakRef.current = Math.max(next, peakRef.current - 0.7);
        }

        if (peakSample > CLIP_PEAK) {
          clipUntilRef.current = frameTime + 900;
        }

        if (next > sessionPeakRef.current) {
          sessionPeakRef.current = next;
        }

        if (rms > SILENCE_RMS) {
          lastSoundAtRef.current = frameTime;
        }

        if (meterFillRef.current) {
          meterFillRef.current.style.width = `${next.toFixed(2)}%`;
        }
        if (peakMarkerRef.current) {
          peakMarkerRef.current.style.left = `${peakRef.current.toFixed(2)}%`;
        }

        drawVisualizer(timeData, freqData);

        if (frameTime - lastUiRef.current > UI_THROTTLE_MS) {
          lastUiRef.current = frameTime;
          setLevel(Math.round(next));
          setPeak(Math.round(peakRef.current));
          setDb(Math.max(-60, Math.round(dbValue)));
          setIsClipping(frameTime < clipUntilRef.current);
          setSessionPeak(Math.round(sessionPeakRef.current));
          setSilent(frameTime - lastSoundAtRef.current > SILENCE_MS);
        }

        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    } catch (err) {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;

      try {
        sourceRef.current?.disconnect();
      } catch {
        // ignore
      }
      sourceRef.current = null;
      analyserRef.current = null;

      if (audioContextRef.current) {
        void audioContextRef.current.close().catch(() => undefined);
        audioContextRef.current = null;
      }

      isTestingRef.current = false;
      setIsTesting(false);
      setLevel(0);
      setPeak(0);
      setDb(-60);
      setSilent(true);

      const errorName = err instanceof Error ? err.name : "UnknownError";

      if (errorName === "NotAllowedError" || errorName === "SecurityError") {
        setError(
          "Microphone permission was denied. Allow microphone access in your browser settings and try again."
        );
      } else if (errorName === "NotFoundError") {
        setError(
          "No microphone was found. Connect a microphone and try again."
        );
      } else if (errorName === "NotReadableError") {
        setError(
          "The microphone may be in use by another application or is unavailable."
        );
      } else if (errorName === "OverconstrainedError") {
        setError(
          "The selected microphone is unavailable. Choose another device and try again."
        );
      } else if (errorName === "AbortError") {
        setError("The microphone request was aborted. Please try again.");
      } else if (errorName === "AudioContextUnavailable") {
        setError(
          "Your browser could not create an audio context. Try a different browser."
        );
      } else {
        setError(
          "Unable to start the microphone test. Check your microphone and browser permissions."
        );
      }

      setStatus("Microphone test could not start.");
    } finally {
      startingRef.current = false;
      setIsStarting(false);
    }
  };

  // ----------------------------------------------------------- recording
  const startRecording = useCallback(() => {
    const stream = streamRef.current;
    if (!stream || !isTestingRef.current) return;

    if (typeof MediaRecorder === "undefined") {
      setRecordingError(
        "Audio recording is not supported in this browser. Try Chrome, Edge or Firefox."
      );
      return;
    }

    try {
      if (recordingUrlRef.current) {
        URL.revokeObjectURL(recordingUrlRef.current);
        recordingUrlRef.current = null;
      }
      setRecordingUrl(null);
      setRecordingError("");
      setRecordingSeconds(0);
      chunksRef.current = [];

      const mimeType = getSupportedMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const type = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type });
        chunksRef.current = [];

        if (blob.size === 0) {
          if (aliveRef.current) {
            setRecordingError("Nothing was captured. Please record again.");
            setIsRecording(false);
          }
          return;
        }

        const url = URL.createObjectURL(blob);
        if (recordingUrlRef.current) {
          URL.revokeObjectURL(recordingUrlRef.current);
        }
        recordingUrlRef.current = url;

        if (aliveRef.current) {
          setRecordingUrl(url);
          setRecordingExt(extensionForMime(type));
          setIsRecording(false);
        }
      };

      recorder.onerror = () => {
        if (aliveRef.current) {
          setRecordingError("Recording failed. Please try again.");
          setIsRecording(false);
        }
      };

      recorder.start();
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
    } catch {
      setRecordingError(
        "Unable to start recording. Your microphone may already be in use."
      );
      setIsRecording(false);
    }
  }, []);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;

    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        setIsRecording(false);
      }
    } else {
      setIsRecording(false);
    }
  }, []);

  const clearRecording = useCallback(() => {
    if (recordingUrlRef.current) {
      URL.revokeObjectURL(recordingUrlRef.current);
      recordingUrlRef.current = null;
    }
    setRecordingUrl(null);
    setRecordingSeconds(0);
  }, []);

  // ------------------------------------------------------------- derived
  const levelLabel = !isTesting
    ? "Not testing"
    : silent
      ? "No sound detected"
      : level < 15
        ? "Very quiet"
        : level < 40
          ? "Low level"
          : level < 70
            ? "Good level"
            : level < 90
              ? "Strong signal"
              : "Very loud";

  const recordingSupported =
    typeof window !== "undefined" && typeof MediaRecorder !== "undefined";

  // ----------------------------------------------------------------- ui
  return (
    <div className="mt-root">
      <header className="mt-hero">
        <div className="mt-hero-text">
          <span className="mt-eyebrow">AUDIO HARDWARE TEST</span>
          <h1 className="mt-title">Microphone Test</h1>
          <p className="mt-subtitle">
            Verify your microphone in seconds — live level metering, waveform
            and spectrum analysis, instant recording and playback. Everything is
            processed locally in your browser.
          </p>
          <div className="mt-chips">
            <span className="mt-chip">100% private</span>
            <span className="mt-chip">No sign-up</span>
            <span className="mt-chip">Real-time analysis</span>
          </div>
        </div>

        <div className={`mt-badge ${isTesting ? "is-live" : ""}`}>
          <span className="mt-badge-dot" />
          {isTesting ? "Live" : "Idle"}
        </div>
      </header>

      <div className="mt-grid">
        {/* ---------------------------------------------------- main panel */}
        <section className="mt-panel mt-main">
          <div className="mt-row">
            <span className="mt-label">Input level</span>
            <span className="mt-db">{isTesting ? `${db} dB` : "— dB"}</span>
          </div>

          <div
            className="mt-meter"
            role="meter"
            aria-label="Live microphone input level"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={isTesting ? level : 0}
          >
            <div className="mt-meter-fill" ref={meterFillRef} />
            <div className="mt-meter-peak" ref={peakMarkerRef} />
          </div>

          <div className="mt-scale" aria-hidden="true">
            <span>-60</span>
            <span>-45</span>
            <span>-30</span>
            <span>-15</span>
            <span>0</span>
          </div>

          <div className="mt-meter-foot">
            <span
              className={`mt-verdict ${isTesting && silent ? "is-muted" : ""}`}
            >
              {levelLabel}
            </span>
            <div className="mt-foot-right">
              {isClipping && <span className="mt-clip">CLIPPING</span>}
              <span className="mt-percent">{isTesting ? `${level}%` : "—"}</span>
            </div>
          </div>

          <div className="mt-visualizer">
            <div className="mt-visualizer-head">
              <div
                className="mt-tabs"
                role="tablist"
                aria-label="Visualizer mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "waveform"}
                  className={`mt-tab ${activeTab === "waveform" ? "is-active" : ""}`}
                  onClick={() => setActiveTab("waveform")}
                >
                  Waveform
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "spectrum"}
                  className={`mt-tab ${activeTab === "spectrum" ? "is-active" : ""}`}
                  onClick={() => setActiveTab("spectrum")}
                >
                  Spectrum
                </button>
              </div>
              <span className="mt-viz-meta">
                {isTesting ? `Peak ${peak}%` : "Idle"}
              </span>
            </div>

            <div className="mt-canvas-wrap">
              <canvas ref={canvasRef} className="mt-canvas" aria-hidden="true" />
              {!isTesting && (
                <div className="mt-canvas-empty">
                  Start the test to see live audio
                </div>
              )}
            </div>
          </div>

          <p className="mt-status-line" aria-live="polite">
            {status}
          </p>

          {error && (
            <div className="mt-alert" role="alert">
              {error}
            </div>
          )}

          <div className="mt-actions">
            <button
              type="button"
              className="mt-btn mt-btn-primary"
              onClick={startTest}
              disabled={isTesting || isStarting}
            >
              {isStarting
                ? "Starting…"
                : isTesting
                  ? "Microphone active"
                  : "Start microphone test"}
            </button>

            <button
              type="button"
              className="mt-btn mt-btn-ghost"
              onClick={stopTest}
              disabled={!isTesting}
            >
              Stop test
            </button>
          </div>

          <div className="mt-stats">
            <div className="mt-stat">
              <span>Session peak</span>
              <strong>{sessionPeak > 0 ? `${sessionPeak}%` : "—"}</strong>
            </div>
            <div className="mt-stat">
              <span>Duration</span>
              <strong>{formatTime(elapsed)}</strong>
            </div>
            <div className="mt-stat">
              <span>Sample rate</span>
              <strong>{sampleRate ? `${(sampleRate / 1000).toFixed(1)} kHz` : "—"}</strong>
            </div>
          </div>
        </section>

        {/* -------------------------------------------------------- sidebar */}
        <aside className="mt-side">
          <section className="mt-panel">
            <h2 className="mt-panel-title">Microphone</h2>

            <label className="mt-label" htmlFor="mt-device">
              Input device
            </label>
            <select
              id="mt-device"
              className="mt-select"
              value={selectedDevice}
              onChange={(event) => setSelectedDevice(event.target.value)}
              disabled={isTesting}
            >
              <option value="">Default microphone</option>
              {devices.map((device, index) => (
                <option key={device.deviceId || index} value={device.deviceId}>
                  {device.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="mt-btn mt-btn-soft mt-btn-block"
              onClick={() => void loadDevices()}
              disabled={isTesting}
            >
              Refresh device list
            </button>

            <div className="mt-field">
              <div className="mt-field-head">
                <label htmlFor="mt-sensitivity">Input sensitivity</label>
                <span>{sensitivity.toFixed(1)}×</span>
              </div>
              <input
                id="mt-sensitivity"
                className="mt-range"
                type="range"
                min={0.5}
                max={2}
                step={0.1}
                value={sensitivity}
                onChange={(event) =>
                  setSensitivity(Number(event.target.value))
                }
              />
            </div>

            <p className="mt-hint">
              Device names appear after you grant microphone permission. Select a
              specific device to test individual inputs on your computer.
            </p>
          </section>

          <section className="mt-panel">
            <h2 className="mt-panel-title">Record &amp; listen</h2>
            <p className="mt-hint">
              Record a short sample to hear exactly what your microphone
              captures.
            </p>

            <div className="mt-record-row">
              <button
                type="button"
                className={`mt-btn ${isRecording ? "mt-btn-primary" : "mt-btn-soft"}`}
                onClick={isRecording ? stopRecording : startRecording}
                disabled={!isTesting || !recordingSupported}
              >
                <span
                  className={`mt-rec-dot ${isRecording ? "is-recording" : ""}`}
                />
                {isRecording ? "Stop recording" : "Record sample"}
              </button>
              {isRecording && (
                <span className="mt-rec-time">{formatTime(recordingSeconds)}</span>
              )}
            </div>

            {!recordingSupported && (
              <div className="mt-alert mt-alert-sm">
                Recording is not supported in this browser.
              </div>
            )}

            {recordingError && (
              <div className="mt-alert mt-alert-sm" role="alert">
                {recordingError}
              </div>
            )}

            {recordingUrl && (
              <div className="mt-playback">
                {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
                <audio className="mt-audio" controls src={recordingUrl} />
                <div className="mt-playback-actions">
                  <a
                    className="mt-btn mt-btn-soft mt-btn-sm"
                    href={recordingUrl}
                    download={`microphone-test.${recordingExt}`}
                  >
                    Download
                  </a>
                  <button
                    type="button"
                    className="mt-btn mt-btn-ghost mt-btn-sm"
                    onClick={clearRecording}
                  >
                    Clear
                  </button>
                </div>
              </div>
            )}
          </section>
        </aside>
      </div>

      {/* ---------------------------------------------------------- info */}
      <section className="mt-info">
        <div className="mt-panel">
          <h2 className="mt-panel-title">How to test your microphone</h2>
          <ol className="mt-list mt-list-numbered">
            <li>Connect your microphone or headset to your computer.</li>
            <li>Click “Start microphone test”.</li>
            <li>Allow microphone access when your browser asks.</li>
            <li>Speak normally or make a sound near the microphone.</li>
            <li>Watch the meter, waveform and spectrum respond.</li>
            <li>Record a sample and play it back to check clarity.</li>
            <li>Click “Stop test” when you are finished.</li>
          </ol>
        </div>

        <div className="mt-panel">
          <h2 className="mt-panel-title">Reading the meter</h2>
          <ul className="mt-list">
            <li>
              <strong>Green zone</strong> — quiet input, ideal background level.
            </li>
            <li>
              <strong>Yellow zone</strong> — healthy speech level for calls and
              recordings.
            </li>
            <li>
              <strong>Orange / red zone</strong> — too hot. Lower your input gain
              to avoid distortion.
            </li>
            <li>
              <strong>CLIPPING</strong> means the signal exceeded the maximum and
              may sound distorted.
            </li>
          </ul>
        </div>

        <div className="mt-panel">
          <h2 className="mt-panel-title">Troubleshooting</h2>
          <ul className="mt-list">
            <li>Check the browser address bar for a blocked microphone icon.</li>
            <li>Close other apps that may be holding the microphone.</li>
            <li>Try a different USB port or re-plug your headset.</li>
            <li>Select a specific device instead of “Default microphone”.</li>
            <li>Reload the page after changing system privacy settings.</li>
          </ul>
        </div>
      </section>

      <div className="mt-note">
        <strong>Privacy:</strong> Audio is processed locally in your browser to
        display levels and visualisations. Nothing is uploaded. Recordings stay
        on your device until you reload or clear them.
      </div>

      <div className="mt-note mt-note-warn">
        <strong>Important:</strong> A moving meter confirms that microphone input
        is reaching the browser. It does not guarantee recording quality, clarity
        or the absence of background noise.
      </div>

      {/* --------------------------------------------------------- styles */}
      <style jsx>{`
        .mt-root {
          --brand: #ff5a1f;
          --brand-dark: #e64a14;
          --brand-soft: #fff3ee;
          --brand-line: #ffd9c8;
          --ink: #1c1917;
          --ink-soft: #44403c;
          --muted: #78716c;
          --line: #ece8e5;
          --surface: #ffffff;
          --surface-2: #faf8f7;
          width: 100%;
          color: var(--ink);
          font-size: 14px;
          line-height: 1.55;
        }

        .mt-root *,
        .mt-root *::before,
        .mt-root *::after {
          box-sizing: border-box;
        }

        /* ---------------------------------------------------------- hero */
        .mt-hero {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 18px;
          margin-bottom: 20px;
        }

        .mt-eyebrow {
          display: inline-block;
          color: var(--brand);
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1.4px;
        }

        .mt-title {
          margin: 8px 0 8px;
          font-size: clamp(24px, 4vw, 32px);
          font-weight: 800;
          letter-spacing: -0.6px;
          line-height: 1.15;
        }

        .mt-subtitle {
          margin: 0;
          max-width: 620px;
          color: var(--muted);
          font-size: 14px;
          line-height: 1.65;
        }

        .mt-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 14px;
        }

        .mt-chip {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 11px;
          border-radius: 999px;
          background: var(--brand-soft);
          border: 1px solid var(--brand-line);
          color: var(--brand-dark);
          font-size: 11.5px;
          font-weight: 700;
          letter-spacing: 0.2px;
        }

        .mt-badge {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          flex-shrink: 0;
          padding: 8px 14px;
          border-radius: 999px;
          border: 1px solid var(--line);
          background: var(--surface);
          color: var(--muted);
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.3px;
        }

        .mt-badge-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #b8b1ab;
        }

        .mt-badge.is-live {
          border-color: var(--brand-line);
          background: var(--brand-soft);
          color: var(--brand-dark);
        }

        .mt-badge.is-live .mt-badge-dot {
          background: var(--brand);
          animation: mt-pulse 1.6s infinite;
        }

        @keyframes mt-pulse {
          0% {
            box-shadow: 0 0 0 0 rgba(255, 90, 31, 0.55);
          }
          70% {
            box-shadow: 0 0 0 8px rgba(255, 90, 31, 0);
          }
          100% {
            box-shadow: 0 0 0 0 rgba(255, 90, 31, 0);
          }
        }

        /* --------------------------------------------------------- layout */
        .mt-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
          gap: 18px;
          align-items: start;
        }

        .mt-side {
          display: grid;
          gap: 18px;
        }

        .mt-panel {
          background: var(--surface);
          border: 1px solid var(--line);
          border-radius: 18px;
          padding: 22px;
          box-shadow:
            0 1px 2px rgba(28, 25, 23, 0.04),
            0 18px 34px -26px rgba(28, 25, 23, 0.4);
        }

        .mt-panel-title {
          margin: 0 0 14px;
          font-size: 15px;
          font-weight: 800;
          letter-spacing: -0.2px;
        }

        .mt-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 10px;
        }

        .mt-label {
          display: block;
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 0.5px;
          text-transform: uppercase;
          color: var(--muted);
        }

        .mt-db {
          font-variant-numeric: tabular-nums;
          font-size: 12.5px;
          font-weight: 800;
          color: var(--brand-dark);
          background: var(--brand-soft);
          border: 1px solid var(--brand-line);
          border-radius: 8px;
          padding: 3px 9px;
        }

        /* ---------------------------------------------------------- meter */
        .mt-meter {
          position: relative;
          height: 24px;
          border-radius: 999px;
          background: linear-gradient(180deg, #f6f2ef, #eae5e1);
          box-shadow: inset 0 1px 4px rgba(28, 25, 23, 0.14);
          overflow: hidden;
        }

        .mt-meter-fill {
          width: 0%;
          height: 100%;
          border-radius: inherit;
          background: linear-gradient(
            90deg,
            #2fbf63 0%,
            #8fd032 32%,
            #ffc53d 58%,
            #ff5a1f 82%,
            #e64a14 100%
          );
          transition: width 70ms linear;
        }

        .mt-meter-peak {
          position: absolute;
          top: 2px;
          bottom: 2px;
          left: 0%;
          width: 3px;
          margin-left: -1.5px;
          border-radius: 2px;
          background: rgba(28, 25, 23, 0.72);
          box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.75);
          transition: left 110ms linear;
        }

        .mt-scale {
          display: flex;
          justify-content: space-between;
          margin-top: 7px;
          font-size: 10.5px;
          font-weight: 700;
          letter-spacing: 0.4px;
          color: #a8a29e;
          font-variant-numeric: tabular-nums;
        }

        .mt-meter-foot {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-top: 12px;
        }

        .mt-verdict {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 5px 11px;
          border-radius: 999px;
          background: #f0fdf4;
          border: 1px solid #bbf7d0;
          color: #15803d;
          font-size: 12px;
          font-weight: 700;
        }

        .mt-verdict.is-muted {
          background: var(--surface-2);
          border-color: var(--line);
          color: var(--muted);
        }

        .mt-foot-right {
          display: flex;
          align-items: center;
          gap: 9px;
        }

        .mt-clip {
          padding: 4px 9px;
          border-radius: 7px;
          background: #fff1f0;
          border: 1px solid #fecaca;
          color: #b42318;
          font-size: 10.5px;
          font-weight: 900;
          letter-spacing: 0.8px;
          animation: mt-blink 0.9s steps(2, start) infinite;
        }

        @keyframes mt-blink {
          50% {
            opacity: 0.35;
          }
        }

        .mt-percent {
          font-size: 18px;
          font-weight: 800;
          font-variant-numeric: tabular-nums;
          color: var(--ink);
          min-width: 52px;
          text-align: right;
        }

        /* ----------------------------------------------------- visualizer */
        .mt-visualizer {
          margin-top: 20px;
          padding-top: 18px;
          border-top: 1px dashed var(--line);
        }

        .mt-visualizer-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 12px;
        }

        .mt-tabs {
          display: inline-flex;
          gap: 3px;
          padding: 3px;
          border-radius: 11px;
          background: #f4f1ee;
        }

        .mt-tab {
          border: none;
          background: transparent;
          padding: 7px 15px;
          border-radius: 9px;
          font-size: 12.5px;
          font-weight: 700;
          color: var(--muted);
          cursor: pointer;
          transition:
            background 0.15s ease,
            color 0.15s ease;
        }

        .mt-tab:hover {
          color: var(--brand-dark);
        }

        .mt-tab.is-active {
          background: var(--surface);
          color: var(--brand-dark);
          box-shadow: 0 1px 3px rgba(28, 25, 23, 0.12);
        }

        .mt-viz-meta {
          font-size: 11.5px;
          font-weight: 700;
          color: var(--muted);
          font-variant-numeric: tabular-nums;
        }

        .mt-canvas-wrap {
          position: relative;
        }

        .mt-canvas {
          display: block;
          width: 100%;
          height: 172px;
          border-radius: 14px;
          border: 1px solid var(--line);
          background:
            radial-gradient(
              120% 140% at 50% 0%,
              #fff6f2 0%,
              rgba(255, 255, 255, 0) 62%
            ),
            #ffffff;
        }

        .mt-canvas-empty {
          position: absolute;
          inset: 0;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 12.5px;
          font-weight: 600;
          color: #b3aca6;
          pointer-events: none;
        }

        /* -------------------------------------------------------- status */
        .mt-status-line {
          margin: 16px 0 0;
          padding: 11px 14px;
          border-radius: 11px;
          background: var(--surface-2);
          border: 1px solid var(--line);
          color: var(--ink-soft);
          font-size: 12.5px;
          line-height: 1.55;
        }

        .mt-alert {
          margin-top: 12px;
          padding: 12px 14px;
          border-radius: 11px;
          border: 1px solid #f3c9c4;
          background: #fff4f3;
          color: #b42318;
          font-size: 12.5px;
          line-height: 1.6;
        }

        .mt-alert-sm {
          padding: 9px 12px;
          font-size: 12px;
        }

        /* ------------------------------------------------------- buttons */
        .mt-actions {
          display: flex;
          gap: 10px;
          margin-top: 18px;
        }

        .mt-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          min-height: 46px;
          padding: 11px 20px;
          border-radius: 12px;
          border: 1px solid transparent;
          font-size: 14px;
          font-weight: 700;
          font-family: inherit;
          cursor: pointer;
          transition:
            transform 0.15s ease,
            box-shadow 0.15s ease,
            background 0.15s ease,
            color 0.15s ease,
            border-color 0.15s ease;
        }

        .mt-btn-primary {
          flex: 1;
          color: #ffffff;
          background: linear-gradient(135deg, var(--brand) 0%, var(--brand-dark) 100%);
          box-shadow: 0 10px 22px -12px rgba(230, 74, 20, 0.95);
        }

        .mt-btn-primary:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 14px 26px -12px rgba(230, 74, 20, 0.95);
        }

        .mt-btn-ghost {
          background: var(--surface);
          border-color: var(--line);
          color: var(--ink-soft);
        }

        .mt-btn-ghost:hover:not(:disabled) {
          border-color: var(--brand);
          color: var(--brand-dark);
        }

        .mt-btn-soft {
          background: var(--brand-soft);
          border-color: var(--brand-line);
          color: var(--brand-dark);
        }

        .mt-btn-soft:hover:not(:disabled) {
          background: #ffe8dd;
        }

        .mt-btn-block {
          width: 100%;
          margin-top: 10px;
        }

        .mt-btn-sm {
          min-height: 38px;
          padding: 8px 14px;
          font-size: 12.5px;
          border-radius: 10px;
          text-decoration: none;
        }

        .mt-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
          transform: none;
          box-shadow: none;
        }

        /* --------------------------------------------------------- stats */
        .mt-stats {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 10px;
          margin-top: 18px;
          padding-top: 16px;
          border-top: 1px dashed var(--line);
        }

        .mt-stat {
          display: flex;
          flex-direction: column;
          gap: 3px;
          padding: 10px 12px;
          border-radius: 12px;
          background: var(--surface-2);
          border: 1px solid var(--line);
        }

        .mt-stat span {
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 0.6px;
          text-transform: uppercase;
          color: var(--muted);
        }

        .mt-stat strong {
          font-size: 16px;
          font-weight: 800;
          font-variant-numeric: tabular-nums;
          color: var(--ink);
        }

        /* -------------------------------------------------- side controls */
        .mt-select {
          width: 100%;
          min-height: 46px;
          margin-bottom: 4px;
          padding: 10px 12px;
          border: 1px solid var(--line);
          border-radius: 12px;
          background: var(--surface);
          color: var(--ink);
          font-size: 13.5px;
          font-family: inherit;
          outline: none;
          transition:
            border-color 0.15s ease,
            box-shadow 0.15s ease;
        }

        .mt-select:focus {
          border-color: var(--brand);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.16);
        }

        .mt-select:disabled {
          opacity: 0.6;
        }

        .mt-field {
          margin-top: 18px;
        }

        .mt-field-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 10px;
        }

        .mt-field-head label {
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 0.4px;
          color: var(--ink-soft);
        }

        .mt-field-head span {
          font-size: 12px;
          font-weight: 800;
          color: var(--brand-dark);
          font-variant-numeric: tabular-nums;
        }

        .mt-range {
          -webkit-appearance: none;
          appearance: none;
          width: 100%;
          height: 6px;
          border-radius: 999px;
          background: linear-gradient(90deg, var(--brand) 0%, var(--brand-dark) 100%);
          outline: none;
          cursor: pointer;
        }

        .mt-range::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 19px;
          height: 19px;
          border-radius: 50%;
          background: #ffffff;
          border: 3px solid var(--brand);
          box-shadow: 0 2px 6px rgba(28, 25, 23, 0.25);
          cursor: pointer;
        }

        .mt-range::-moz-range-thumb {
          width: 19px;
          height: 19px;
          border-radius: 50%;
          background: #ffffff;
          border: 3px solid var(--brand);
          box-shadow: 0 2px 6px rgba(28, 25, 23, 0.25);
          cursor: pointer;
        }

        .mt-range:focus-visible {
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.2);
        }

        .mt-hint {
          margin: 14px 0 0;
          color: var(--muted);
          font-size: 12px;
          line-height: 1.65;
        }

        /* ------------------------------------------------------ recording */
        .mt-record-row {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .mt-rec-dot {
          width: 9px;
          height: 9px;
          border-radius: 50%;
          background: var(--brand);
          opacity: 0.45;
        }

        .mt-rec-dot.is-recording {
          opacity: 1;
          animation: mt-blink 1s steps(2, start) infinite;
        }

        .mt-rec-time {
          font-size: 12.5px;
          font-weight: 800;
          font-variant-numeric: tabular-nums;
          color: var(--brand-dark);
        }

        .mt-playback {
          margin-top: 14px;
          display: grid;
          gap: 10px;
        }

        .mt-audio {
          width: 100%;
          height: 40px;
        }

        .mt-playback-actions {
          display: flex;
          gap: 8px;
        }

        /* ----------------------------------------------------------- info */
        .mt-info {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 18px;
          margin-top: 18px;
        }

        .mt-list {
          margin: 0;
          padding-left: 18px;
          color: var(--muted);
          font-size: 12.5px;
          line-height: 1.85;
        }

        .mt-list-numbered {
          padding-left: 20px;
        }

        .mt-list li {
          margin-bottom: 2px;
        }

        .mt-list strong {
          color: var(--ink-soft);
        }

        /* ---------------------------------------------------------- notes */
        .mt-note {
          margin-top: 16px;
          padding: 14px 16px;
          border-radius: 13px;
          border: 1px solid #d7ebdf;
          background: #f4fbf6;
          color: #3f6349;
          font-size: 12.5px;
          line-height: 1.7;
        }

        .mt-note-warn {
          border-color: #f2e3c6;
          background: #fffbf2;
          color: #77633d;
        }

        .mt-note strong {
          color: inherit;
        }

        /* ------------------------------------------------------ responsive */
        @media (max-width: 980px) {
          .mt-grid {
            grid-template-columns: minmax(0, 1fr);
          }

          .mt-info {
            grid-template-columns: minmax(0, 1fr);
          }
        }

        @media (max-width: 640px) {
          .mt-hero {
            flex-direction: column;
            align-items: stretch;
          }

          .mt-badge {
            align-self: flex-start;
          }

          .mt-panel {
            padding: 18px 16px;
            border-radius: 16px;
          }

          .mt-actions {
            flex-direction: column;
          }

          .mt-btn {
            width: 100%;
          }

          .mt-stats {
            grid-template-columns: minmax(0, 1fr);
          }

          .mt-canvas {
            height: 140px;
          }

          .mt-percent {
            font-size: 16px;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .mt-badge.is-live .mt-badge-dot,
          .mt-clip,
          .mt-rec-dot.is-recording {
            animation: none;
          }

          .mt-btn-primary:hover:not(:disabled) {
            transform: none;
          }
        }
      `}</style>
    </div>
  );
}