"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type MouseEvent,
} from "react";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type RecorderStatus = "idle" | "countdown" | "recording" | "paused";

type Recording = {
  id: string;
  blob: Blob;
  url: string;
  duration: number;
  createdAt: number;
  name: string;
  peaks: number[] | null;
  extension: string;
};

type RecorderSettings = {
  noiseSuppression: boolean;
  echoCancellation: boolean;
  autoGainControl: boolean;
};

type InputDevice = {
  deviceId: string;
  label: string;
};

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const LIVE_BARS = 56;
const PEAK_BUCKETS = 160;
const COUNTDOWN_FROM = 3;

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function VoiceRecorder() {
  /* ----------------------------- state ----------------------------- */
  const [status, setStatus] = useState<RecorderStatus>("idle");
  const [countdownValue, setCountdownValue] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [devices, setDevices] = useState<InputDevice[]>([]);
  const [selectedDevice, setSelectedDevice] = useState("");
  const [maxDuration, setMaxDuration] = useState(0);
  const [countdownEnabled, setCountdownEnabled] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState<RecorderSettings>({
    noiseSuppression: true,
    echoCancellation: true,
    autoGainControl: true,
  });

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);

  /* ----------------------------- refs ------------------------------ */
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef(0);
  const elapsedBeforePauseRef = useRef(0);
  const finalDurationRef = useRef(0);
  const statusRef = useRef<RecorderStatus>("idle");

  const countdownTimerRef = useRef<number | null>(null);
  const countdownResolveRef = useRef<(() => void) | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  
  // FIX: Explicitly type as Uint8Array<ArrayBuffer> to satisfy modern TS DOM types
  const timeDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null); 
  
  const levelsRef = useRef<number[]>([]);
  const rafRef = useRef(0);

  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const autoPlayRef = useRef(false);

  /* --------------------------- derived ----------------------------- */
  const selected = useMemo(
    () => recordings.find((r) => r.id === selectedId) ?? null,
    [recordings, selectedId]
  );

  const selectedDuration = selected ? Math.max(selected.duration, 0.1) : 0;
  const trimLength = Math.max(0, trimEnd - trimStart);
  const totalSize = useMemo(
    () => recordings.reduce((sum, r) => sum + r.blob.size, 0),
    [recordings]
  );

  const isBusy = status === "recording" || status === "paused";
  const progress = selectedDuration > 0 ? currentTime / selectedDuration : 0;

  /* ------------------------- notifications ------------------------- */
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(""), 2800);
    return () => window.clearTimeout(id);
  }, [toast]);

  /* -------------------------- devices ------------------------------ */
  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const inputs: InputDevice[] = list
        .filter((d) => d.kind === "audioinput")
        .map((d, i) => ({
          deviceId: d.deviceId,
          label: d.label || `Microphone ${i + 1}`,
        }));
      setDevices(inputs);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    void refreshDevices();

    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;

    const handler = () => void refreshDevices();
    md.addEventListener("devicechange", handler);
    return () => md.removeEventListener("devicechange", handler);
  }, [refreshDevices]);

  /* ------------------------- time helpers -------------------------- */
  const getElapsedSeconds = () => {
    if (statusRef.current === "recording") {
      return (
        elapsedBeforePauseRef.current +
        (Date.now() - startedAtRef.current) / 1000
      );
    }
    return elapsedBeforePauseRef.current;
  };

  /* ------------------------ live visualizer ------------------------ */
  const paintIdleWave = useCallback(() => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = "#e6eaf1";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();
  }, []);

  const drawLive = () => {
    rafRef.current = requestAnimationFrame(drawLive);

    const canvas = liveCanvasRef.current;
    const analyser = analyserRef.current;
    const data = timeDataRef.current;
    if (!canvas || !analyser || !data) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;

    if (
      canvas.width !== Math.floor(w * dpr) ||
      canvas.height !== Math.floor(h * dpr)
    ) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    analyser.getByteTimeDomainData(data);

    let sum = 0;
    for (let i = 0; i < data.length; i += 1) {
      const v = (data[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / data.length);

    const levels = levelsRef.current;
    levels.push(Math.min(1, rms * 3.4));
    while (levels.length > LIVE_BARS) levels.shift();
    while (levels.length < LIVE_BARS) levels.unshift(0);

    const gap = 3;
    const barWidth = Math.max(2, (w - gap * (LIVE_BARS - 1)) / LIVE_BARS);
    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    gradient.addColorStop(0, "#ff5a1f");
    gradient.addColorStop(1, "#e64a14");

    ctx.fillStyle = gradient;

    for (let i = 0; i < levels.length; i += 1) {
      const value = Math.max(0.04, levels[i]);
      const barHeight = Math.max(3, value * (h - 10));
      const x = i * (barWidth + gap);
      const y = (h - barHeight) / 2;
      const radius = Math.min(barWidth / 2, 4);

      ctx.beginPath();
      if (typeof ctx.roundRect === "function") {
        ctx.roundRect(x, y, barWidth, barHeight, radius);
      } else {
        ctx.rect(x, y, barWidth, barHeight);
      }
      ctx.fill();
    }
  };

  const startVisualizer = (stream: MediaStream) => {
    try {
      const Ctor = getAudioContextCtor();
      const ctx = new Ctor();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.75;
      source.connect(analyser);

      audioCtxRef.current = ctx;
      analyserRef.current = analyser;
      
      // FIX: Explicitly create ArrayBuffer to avoid ArrayBufferLike inference
      timeDataRef.current = new Uint8Array(new ArrayBuffer(analyser.fftSize)); 
      
      levelsRef.current = new Array(LIVE_BARS).fill(0);

      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(drawLive);
    } catch {
      /* visualizer is optional */
    }
  };

  const stopVisualizer = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    analyserRef.current = null;
    timeDataRef.current = null;

    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx && ctx.state !== "closed") {
      void ctx.close().catch(() => {});
    }

    paintIdleWave();
  };

  /* --------------------------- stream ------------------------------ */
  const stopStream = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  /* ------------------------- recording ----------------------------- */
  const startRecording = async () => {
    setError("");
    setToast("");

    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setError(
        "Your browser does not support audio recording. Try a recent version of Chrome, Edge, Firefox or Safari."
      );
      return;
    }

    try {
      stopStream();
      stopVisualizer();
      chunksRef.current = [];
      elapsedBeforePauseRef.current = 0;
      finalDurationRef.current = 0;
      setElapsed(0);

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: selectedDevice ? { ideal: selectedDevice } : undefined,
          noiseSuppression: settings.noiseSuppression,
          echoCancellation: settings.echoCancellation,
          autoGainControl: settings.autoGainControl,
        },
      });

      streamRef.current = stream;
      void refreshDevices();
      startVisualizer(stream);

      stream.getAudioTracks().forEach((track) => {
        track.onended = () => {
          if (statusRef.current === "recording" || statusRef.current === "paused") {
            stopRecording();
          }
        };
      });

      if (countdownEnabled) {
        statusRef.current = "countdown";
        setStatus("countdown");
        setCountdownValue(COUNTDOWN_FROM);

        await new Promise<void>((resolve) => {
          countdownResolveRef.current = resolve;
          let remaining = COUNTDOWN_FROM;

          countdownTimerRef.current = window.setInterval(() => {
            remaining -= 1;
            setCountdownValue(remaining);
            if (remaining <= 0) {
              if (countdownTimerRef.current) {
                window.clearInterval(countdownTimerRef.current);
              }
              countdownTimerRef.current = null;
              countdownResolveRef.current = null;
              resolve();
            }
          }, 1000);
        });

        if (statusRef.current !== "countdown") return; // cancelled
        setCountdownValue(0);
      }

      if (!streamRef.current) {
        statusRef.current = "idle";
        setStatus("idle");
        return;
      }

      const mimeTypes = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ];

      const supportedMimeType = mimeTypes.find((type) =>
        MediaRecorder.isTypeSupported(type)
      );

      const recorder = supportedMimeType
        ? new MediaRecorder(streamRef.current, { mimeType: supportedMimeType })
        : new MediaRecorder(streamRef.current);

      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };

      recorder.onerror = () => {
        setError("An error occurred while recording. Please try again.");
        statusRef.current = "idle";
        setStatus("idle");
        stopStream();
        stopVisualizer();
        mediaRecorderRef.current = null;
      };

      recorder.onstop = async () => {
        const mimeType = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mimeType });
        chunksRef.current = [];

        stopStream();
        stopVisualizer();
        mediaRecorderRef.current = null;

        statusRef.current = "idle";
        setStatus("idle");

        if (blob.size === 0) {
          setError("No audio was captured. Please try recording again.");
          return;
        }

        const duration = Math.max(0.3, finalDurationRef.current);
        setElapsed(Math.floor(duration));

        setProcessing(true);
        let peaks: number[] | null = null;
        try {
          const buffer = await decodeBlob(blob);
          peaks = computePeaks(buffer, PEAK_BUCKETS);
        } catch {
          peaks = null;
        }
        setProcessing(false);

        const url = URL.createObjectURL(blob);
        const id = createId();
        const extension = getAudioExtension(mimeType);

        const entry: Recording = {
          id,
          blob,
          url,
          duration,
          createdAt: Date.now(),
          name: "Recording",
          peaks,
          extension,
        };

        setRecordings((prev) => {
          const named = { ...entry, name: `Recording ${prev.length + 1}` };
          return [named, ...prev];
        });
        setSelectedId(id);
        setToast("Recording saved to your library.");
      };

      startedAtRef.current = Date.now();
      statusRef.current = "recording";
      setStatus("recording");
      recorder.start(250);
    } catch (err) {
      stopStream();
      stopVisualizer();
      mediaRecorderRef.current = null;
      statusRef.current = "idle";
      setStatus("idle");
      setCountdownValue(0);

      if (err instanceof DOMException && err.name === "NotAllowedError") {
        setError(
          "Microphone access was denied. Allow microphone permission in your browser settings and try again."
        );
      } else if (err instanceof DOMException && err.name === "NotFoundError") {
        setError("No microphone was found on your device.");
      } else if (err instanceof DOMException && err.name === "NotReadableError") {
        setError(
          "Your microphone is being used by another application. Close it and try again."
        );
      } else {
        setError(
          "Unable to start recording. Check your microphone connection and try again."
        );
      }
    }
  };

  const cancelCountdown = () => {
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    const resolve = countdownResolveRef.current;
    countdownResolveRef.current = null;

    statusRef.current = "idle";
    setStatus("idle");
    setCountdownValue(0);
    stopStream();
    stopVisualizer();
    resolve?.();
  };

  const pauseRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "recording") return;

    elapsedBeforePauseRef.current = getElapsedSeconds();
    recorder.pause();
    statusRef.current = "paused";
    setStatus("paused");
    setElapsed(Math.floor(elapsedBeforePauseRef.current));
  };

  const resumeRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "paused") return;

    startedAtRef.current = Date.now();
    recorder.resume();
    statusRef.current = "recording";
    setStatus("recording");
  };

  const stopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state === "inactive") return;

    finalDurationRef.current = getElapsedSeconds();
    recorder.stop();
  };

  /* --------------------------- playback ---------------------------- */
  const togglePlayback = () => {
    const audio = audioRef.current;
    if (!audio || !selected) return;

    if (audio.paused) {
      if (audio.currentTime >= selectedDuration - 0.05) audio.currentTime = 0;
      audio.playbackRate = playbackRate;
      void audio
        .play()
        .catch(() =>
          setError("Playback failed. Try selecting the recording again.")
        );
    } else {
      audio.pause();
    }
  };

  const seekTo = (seconds: number) => {
    const audio = audioRef.current;
    const clamped = Math.min(Math.max(seconds, 0), selectedDuration);
    if (audio) audio.currentTime = clamped;
    setCurrentTime(clamped);
  };

  const selectRecording = (id: string, play: boolean) => {
    if (id === selectedId) {
      if (play) togglePlayback();
      return;
    }
    autoPlayRef.current = play;
    setSelectedId(id);
  };

  const renameRecording = (id: string, name: string) => {
    setRecordings((prev) =>
      prev.map((r) => (r.id === id ? { ...r, name } : r))
    );
  };

  const deleteRecording = (id: string) => {
    setRecordings((prev) => {
      const target = prev.find((r) => r.id === id);
      if (target) URL.revokeObjectURL(target.url);
      const next = prev.filter((r) => r.id !== id);

      if (selectedId === id) {
        const nextSelected = next[0]?.id ?? null;
        setSelectedId(nextSelected);
        if (!nextSelected) setElapsed(0);
      }
      return next;
    });
    setToast("Recording deleted.");
  };

  const clearAllRecordings = () => {
    recordings.forEach((r) => URL.revokeObjectURL(r.url));
    setRecordings([]);
    setSelectedId(null);
    setElapsed(0);
    setCurrentTime(0);
    setIsPlaying(false);
    setToast("All recordings cleared.");
  };

  /* --------------------------- exports ----------------------------- */
  const downloadOriginal = (rec: Recording) => {
    triggerDownload(rec.blob, `${sanitizeFileName(rec.name)}.${rec.extension}`);
    setToast("Download started.");
  };

  const downloadWav = async (rec: Recording) => {
    setExporting(true);
    setError("");
    try {
      const buffer = await decodeBlob(rec.blob);
      const wav = encodeWav(buffer);
      triggerDownload(wav, `${sanitizeFileName(rec.name)}.wav`);
      setToast("WAV file downloaded.");
    } catch {
      setError("Could not convert this recording to WAV. Try the original file.");
    } finally {
      setExporting(false);
    }
  };

  const downloadTrimmed = async () => {
    if (!selected) return;
    if (trimLength < 0.15) {
      setError("Select a trim range of at least 0.15 seconds.");
      return;
    }
    setExporting(true);
    setError("");
    try {
      const buffer = await decodeBlob(selected.blob);
      const slice = sliceBuffer(buffer, trimStart, trimEnd);
      const wav = encodeWav(slice);
      triggerDownload(wav, `${sanitizeFileName(selected.name)}-trimmed.wav`);
      setToast("Trimmed clip downloaded.");
    } catch {
      setError("Could not trim this recording. Try the original file.");
    } finally {
      setExporting(false);
    }
  };

  /* ---------------------------- effects ---------------------------- */
  // Timer + auto stop at the configured limit
  useEffect(() => {
    if (status !== "recording") return;

    const id = window.setInterval(() => {
      const seconds = Math.floor(getElapsedSeconds());
      setElapsed(seconds);

      if (maxDuration > 0 && seconds >= maxDuration) {
        const recorder = mediaRecorderRef.current;
        if (recorder && recorder.state !== "inactive") {
          finalDurationRef.current = getElapsedSeconds();
          recorder.stop();
        }
      }
    }, 200);

    return () => window.clearInterval(id);
  }, [status, maxDuration]);

  // Smooth playback progress
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      const audio = audioRef.current;
      if (audio) setCurrentTime(audio.currentTime);
    }, 100);
    return () => window.clearInterval(id);
  }, [isPlaying]);

  // React to selection changes
  useEffect(() => {
    const audio = audioRef.current;
    setCurrentTime(0);
    setTrimStart(0);

    const rec = recordings.find((r) => r.id === selectedId) ?? null;
    setTrimEnd(rec ? Math.max(rec.duration, 0.1) : 0);

    if (!audio) return;
    audio.pause();
    audio.currentTime = 0;
    setIsPlaying(false);

    if (autoPlayRef.current && rec) {
      autoPlayRef.current = false;
      audio.playbackRate = playbackRate;
      void audio.play().catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  // Playback rate
  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = playbackRate;
  }, [playbackRate, selectedId]);

  // Idle canvas
  useEffect(() => {
    if (status === "idle") paintIdleWave();
  }, [status, paintIdleWave]);

  // Waveform drawing (playback card)
  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;

    const draw = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth || 1;
      const h = canvas.clientHeight || 1;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const peaks = selected?.peaks;
      const duration = selectedDuration;

      if (!peaks || peaks.length === 0) {
        ctx.fillStyle = "#eef1f6";
        ctx.fillRect(0, h / 2 - 1, w, 2);
        return;
      }

      const barCount = peaks.length;
      const gap = 2;
      const barWidth = Math.max(1.5, (w - gap * (barCount - 1)) / barCount);
      const playedRatio = duration > 0 ? Math.min(1, currentTime / duration) : 0;
      const trimStartRatio = duration > 0 ? Math.min(1, trimStart / duration) : 0;
      const trimEndRatio = duration > 0 ? Math.min(1, trimEnd / duration) : 1;

      for (let i = 0; i < barCount; i += 1) {
        const ratio = (i + 0.5) / barCount;
        const amplitude = Math.max(0.045, peaks[i]);
        const barHeight = Math.max(2, amplitude * (h - 8));
        const x = i * (barWidth + gap);
        const y = (h - barHeight) / 2;

        ctx.fillStyle = ratio <= playedRatio ? "#ff5a1f" : "#dde3ec";

        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(x, y, barWidth, barHeight, barWidth / 2);
        } else {
          ctx.rect(x, y, barWidth, barHeight);
        }
        ctx.fill();
      }

      // Dim the regions outside the trim window
      ctx.fillStyle = "rgba(255, 255, 255, 0.72)";
      if (trimStartRatio > 0) {
        ctx.fillRect(0, 0, w * trimStartRatio, h);
      }
      if (trimEndRatio < 1) {
        ctx.fillRect(w * trimEndRatio, 0, w * (1 - trimEndRatio), h);
      }

      // Trim handles
      ctx.strokeStyle = "#e64a14";
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      [trimStartRatio, trimEndRatio].forEach((ratio) => {
        const x = Math.min(w - 1, Math.max(1, ratio * w));
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      });
      ctx.setLineDash([]);

      // Playhead
      const playheadX = Math.min(w - 1, Math.max(1, playedRatio * w));
      ctx.strokeStyle = "#1c2433";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(playheadX, 0);
      ctx.lineTo(playheadX, h);
      ctx.stroke();
    };

    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, [selected, selectedDuration, currentTime, trimStart, trimEnd]);

  // Keyboard shortcuts
  const handlersRef = useRef({
    startRecording,
    stopRecording,
    pauseRecording,
    resumeRecording,
    togglePlayback,
  });
  handlersRef.current = {
    startRecording,
    stopRecording,
    pauseRecording,
    resumeRecording,
    togglePlayback,
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }

      const current = statusRef.current;

      if (event.code === "Space") {
        event.preventDefault();
        if (current === "idle") void handlersRef.current.startRecording();
        else if (current === "recording" || current === "paused") {
          handlersRef.current.stopRecording();
        } else if (current === "countdown") {
          cancelCountdown();
        }
      } else if (event.key.toLowerCase() === "p") {
        if (current === "recording") handlersRef.current.pauseRecording();
        else if (current === "paused") handlersRef.current.resumeRecording();
      } else if (event.key.toLowerCase() === "k") {
        handlersRef.current.togglePlayback();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (countdownTimerRef.current) {
        window.clearInterval(countdownTimerRef.current);
      }
      if (rafRef.current) cancelAnimationFrame(rafRef.current);

      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.stop();
      }

      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;

      const ctx = audioCtxRef.current;
      if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});

      recordingsRef.current.forEach((r) => URL.revokeObjectURL(r.url));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const recordingsRef = useRef<Recording[]>([]);
  recordingsRef.current = recordings;

  /* --------------------------- handlers ---------------------------- */
  const handleWaveformClick = (event: MouseEvent<HTMLCanvasElement>) => {
    const canvas = waveCanvasRef.current;
    if (!canvas || !selected) return;

    const rect = canvas.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    seekTo(ratio * selectedDuration);
  };

  const handleTrimStart = (event: ChangeEvent<HTMLInputElement>) => {
    const value = Number(event.target.value);
    setTrimStart(Math.min(value, Math.max(0, trimEnd - 0.15)));
  };

  const handleTrimEnd = (event: ChangeEvent<HTMLInputElement>) => {
    const value = Number(event.target.value);
    setTrimEnd(Math.max(value, Math.min(selectedDuration, trimStart + 0.15)));
  };

  /* ---------------------------- render ----------------------------- */
  return (
    <section className="voice-recorder">
      {/* ---------------- header ---------------- */}
      <header className="vr-header">
        <div className="vr-header-text">
          <span className="vr-eyebrow">AUDIO RECORDING STUDIO</span>
          <h2>Voice Recorder</h2>
          <p>
            Record, preview, trim and download studio-clean audio — everything
            runs privately inside your browser.
          </p>
        </div>

        <div className="vr-header-actions">
          <button
            type="button"
            className={`vr-icon-button ${showSettings ? "vr-icon-button-active" : ""}`}
            onClick={() => setShowSettings((v) => !v)}
            aria-label="Recorder settings"
            aria-expanded={showSettings}
          >
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="3.2" stroke="currentColor" strokeWidth="1.7" />
              <path
                d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6h.09A1.65 1.65 0 0 0 10.1 3.09V3a2 2 0 1 1 4 0v.09A1.65 1.65 0 0 0 15 4.6a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9v.09a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          <div className="vr-header-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <rect x="9" y="2" width="6" height="13" rx="3" stroke="currentColor" strokeWidth="1.8" />
              <path
                d="M5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </div>
        </div>
      </header>

      {/* ---------------- settings ---------------- */}
      {showSettings && (
        <div className="vr-settings">
          <div className="vr-settings-grid">
            <label className="vr-field">
              <span>Microphone</span>
              <select
                className="vr-select"
                value={selectedDevice}
                onChange={(e) => setSelectedDevice(e.target.value)}
                disabled={isBusy || status === "countdown"}
              >
                <option value="">System default</option>
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="vr-field">
              <span>Auto-stop after</span>
              <select
                className="vr-select"
                value={maxDuration}
                onChange={(e) => setMaxDuration(Number(e.target.value))}
                disabled={isBusy || status === "countdown"}
              >
                <option value={0}>No limit</option>
                <option value={30}>30 seconds</option>
                <option value={60}>1 minute</option>
                <option value={180}>3 minutes</option>
                <option value={300}>5 minutes</option>
                <option value={600}>10 minutes</option>
              </select>
            </label>
          </div>

          <div className="vr-switch-list">
            <label className="vr-switch">
              <input
                type="checkbox"
                checked={countdownEnabled}
                onChange={(e) => setCountdownEnabled(e.target.checked)}
                disabled={isBusy || status === "countdown"}
              />
              <span>3 second countdown before recording</span>
            </label>

            <label className="vr-switch">
              <input
                type="checkbox"
                checked={settings.noiseSuppression}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, noiseSuppression: e.target.checked }))
                }
                disabled={isBusy || status === "countdown"}
              />
              <span>Noise suppression</span>
            </label>

            <label className="vr-switch">
              <input
                type="checkbox"
                checked={settings.echoCancellation}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, echoCancellation: e.target.checked }))
                }
                disabled={isBusy || status === "countdown"}
              />
              <span>Echo cancellation</span>
            </label>

            <label className="vr-switch">
              <input
                type="checkbox"
                checked={settings.autoGainControl}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, autoGainControl: e.target.checked }))
                }
                disabled={isBusy || status === "countdown"}
              />
              <span>Automatic gain control</span>
            </label>
          </div>

          <p className="vr-settings-hint">
            Shortcuts: <kbd>Space</kbd> start / stop · <kbd>P</kbd> pause /
            resume · <kbd>K</kbd> play / pause preview.
          </p>
        </div>
      )}

      {/* ---------------- main card ---------------- */}
      <div className="vr-main-card">
        <div className="vr-status-row">
          <span
            className={`vr-status-dot ${
              status === "recording"
                ? "vr-dot-active"
                : status === "paused"
                  ? "vr-dot-paused"
                  : status === "countdown"
                    ? "vr-dot-countdown"
                    : ""
            }`}
          />
          <span>
            {status === "recording"
              ? "Recording in progress"
              : status === "paused"
                ? "Recording paused"
                : status === "countdown"
                  ? "Get ready…"
                  : recordings.length > 0
                    ? "Ready for another take"
                    : "Ready to record"}
          </span>
        </div>

        <div className="vr-timer" aria-live="off">
          {status === "countdown"
            ? String(Math.max(countdownValue, 0))
            : formatTime(elapsed)}
        </div>

        <p className="vr-timer-caption">
          {status === "countdown"
            ? "Recording starts automatically"
            : status === "recording"
              ? maxDuration > 0
                ? `Auto-stops at ${formatTime(maxDuration)}`
                : "Capturing your voice…"
              : status === "paused"
                ? "Recording is paused — resume when you are ready"
                : recordings.length > 0
                  ? "Pick a take below or start a new recording"
                  : "Your recording time will appear here"}
        </p>

        <canvas
          ref={liveCanvasRef}
          className="vr-live-canvas"
          aria-hidden="true"
        />

        {maxDuration > 0 && (status === "recording" || status === "paused") && (
          <div className="vr-limit-bar">
            <div
              className="vr-limit-fill"
              style={{
                width: `${Math.min(100, (elapsed / maxDuration) * 100)}%`,
              }}
            />
          </div>
        )}

        <div className="vr-controls">
          {status === "idle" && (
            <button
              type="button"
              className="vr-button vr-primary"
              onClick={() => void startRecording()}
            >
              <span className="vr-record-icon" />
              {recordings.length > 0 ? "Record again" : "Start recording"}
            </button>
          )}

          {status === "countdown" && (
            <button
              type="button"
              className="vr-button vr-secondary"
              onClick={cancelCountdown}
            >
              Cancel
            </button>
          )}

          {status === "recording" && (
            <>
              <button
                type="button"
                className="vr-button vr-secondary"
                onClick={pauseRecording}
              >
                <span className="vr-pause-icon" />
                Pause
              </button>
              <button
                type="button"
                className="vr-button vr-danger"
                onClick={stopRecording}
              >
                <span className="vr-stop-icon" />
                Stop &amp; save
              </button>
            </>
          )}

          {status === "paused" && (
            <>
              <button
                type="button"
                className="vr-button vr-primary"
                onClick={resumeRecording}
              >
                <span className="vr-play-icon" />
                Resume
              </button>
              <button
                type="button"
                className="vr-button vr-danger"
                onClick={stopRecording}
              >
                <span className="vr-stop-icon" />
                Stop &amp; save
              </button>
            </>
          )}
        </div>

        {processing && (
          <div className="vr-message vr-message-busy" role="status">
            <span className="vr-spinner vr-spinner-dark" />
            Analysing your recording…
          </div>
        )}

        {error && (
          <div className="vr-error" role="alert">
            {error}
          </div>
        )}

        {toast && !error && (
          <div className="vr-message" role="status">
            {toast}
          </div>
        )}
      </div>

      {/* ---------------- library ---------------- */}
      {recordings.length > 0 && (
        <div className="vr-library">
          <div className="vr-library-head">
            <div>
              <h3>Your recordings</h3>
              <p>
                {recordings.length} clip{recordings.length === 1 ? "" : "s"} ·{" "}
                {formatFileSize(totalSize)} in this session
              </p>
            </div>
            <button
              type="button"
              className="vr-text-button"
              onClick={clearAllRecordings}
            >
              Clear all
            </button>
          </div>

          <ul className="vr-clip-list">
            {recordings.map((rec) => {
              const active = rec.id === selectedId;
              const playingThis = active && isPlaying;
              return (
                <li
                  key={rec.id}
                  className={`vr-clip ${active ? "vr-clip-active" : ""}`}
                  onClick={() => selectRecording(rec.id, false)}
                >
                  <button
                    type="button"
                    className="vr-clip-play"
                    aria-label={playingThis ? "Pause recording" : "Play recording"}
                    onClick={(e) => {
                      e.stopPropagation();
                      selectRecording(rec.id, true);
                    }}
                  >
                    {playingThis ? (
                      <span className="vr-pause-icon" />
                    ) : (
                      <span className="vr-play-icon" />
                    )}
                  </button>

                  <div className="vr-clip-info">
                    <span className="vr-clip-name">{rec.name || "Untitled"}</span>
                    <span className="vr-clip-meta">
                      {formatTime(rec.duration)} · {formatFileSize(rec.blob.size)} ·{" "}
                      {rec.extension.toUpperCase()}
                    </span>
                  </div>

                  <div className="vr-clip-actions">
                    <button
                      type="button"
                      className="vr-clip-action"
                      aria-label="Download recording"
                      onClick={(e) => {
                        e.stopPropagation();
                        downloadOriginal(rec);
                      }}
                    >
                      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M12 3v12m0 0 5-5m-5 5-5-5M4 17v3h16v-3"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className="vr-clip-action vr-clip-delete"
                      aria-label="Delete recording"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteRecording(rec.id);
                      }}
                    >
                      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M4 7h16M9 7V5h6v2m-8 0 1 13h8l1-13"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* ---------------- playback / editor ---------------- */}
      {selected && (
        <div className="vr-playback-card">
          <div className="vr-playback-heading">
            <div className="vr-playback-title">
              <input
                className="vr-name-input"
                value={selected.name}
                onChange={(e) => renameRecording(selected.id, e.target.value)}
                aria-label="Recording name"
                spellCheck={false}
                maxLength={60}
              />
              <span className="vr-file-meta">
                {formatTime(selected.duration)} ·{" "}
                {formatFileSize(selected.blob.size)} ·{" "}
                {new Date(selected.createdAt).toLocaleTimeString()}
              </span>
            </div>
            <span className="vr-file-badge">
              {selected.extension.toUpperCase()}
            </span>
          </div>

          <canvas
            ref={waveCanvasRef}
            className="vr-waveform"
            onClick={handleWaveformClick}
            role="slider"
            tabIndex={0}
            aria-label="Seek within the recording"
            aria-valuemin={0}
            aria-valuemax={Math.round(selected.duration)}
            aria-valuenow={Math.round(currentTime)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") {
                e.preventDefault();
                seekTo(currentTime + 5);
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                seekTo(currentTime - 5);
              }
            }}
          />

          <div className="vr-playback-controls">
            <button
              type="button"
              className="vr-round-button"
              onClick={togglePlayback}
              aria-label={isPlaying ? "Pause playback" : "Play recording"}
            >
              {isPlaying ? (
                <span className="vr-pause-icon" />
              ) : (
                <span className="vr-play-icon" />
              )}
            </button>

            <span className="vr-time-readout">
              {formatTime(currentTime)} / {formatTime(selected.duration)}
            </span>

            <div className="vr-rate-group" role="group" aria-label="Playback speed">
              {[0.75, 1, 1.25, 1.5, 2].map((rate) => (
                <button
                  key={rate}
                  type="button"
                  className={`vr-rate ${playbackRate === rate ? "vr-rate-active" : ""}`}
                  onClick={() => setPlaybackRate(rate)}
                >
                  {rate}×
                </button>
              ))}
            </div>
          </div>

          <div className="vr-trim">
            <div className="vr-trim-header">
              <span>Trim range</span>
              <span className="vr-trim-value">
                {formatTime(trimStart)} → {formatTime(trimEnd)} ·{" "}
                {formatTime(trimLength)}
              </span>
            </div>

            <label className="vr-trim-row">
              <span>Start</span>
              <input
                type="range"
                min={0}
                max={selectedDuration}
                step={0.05}
                value={Math.min(trimStart, selectedDuration)}
                onChange={handleTrimStart}
              />
            </label>

            <label className="vr-trim-row">
              <span>End</span>
              <input
                type="range"
                min={0}
                max={selectedDuration}
                step={0.05}
                value={Math.min(trimEnd, selectedDuration)}
                onChange={handleTrimEnd}
              />
            </label>
          </div>

          <div className="vr-download-row">
            <button
              type="button"
              className="vr-button vr-primary vr-grow"
              onClick={() => void downloadTrimmed()}
              disabled={exporting}
            >
              {exporting ? (
                <span className="vr-spinner" />
              ) : (
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M12 3v12m0 0 5-5m-5 5-5-5M4 17v3h16v-3"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              )}
              Download trimmed WAV
            </button>

            <button
              type="button"
              className="vr-button vr-secondary"
              onClick={() => downloadOriginal(selected)}
            >
              Original {selected.extension.toUpperCase()}
            </button>

            <button
              type="button"
              className="vr-button vr-secondary"
              onClick={() => void downloadWav(selected)}
              disabled={exporting}
            >
              Full WAV
            </button>
          </div>
        </div>
      )}

      {/* ---------------- instructions ---------------- */}
      <div className="vr-instructions">
        <h3>How to use the voice recorder</h3>
        <ol>
          <li>Click <strong>Start recording</strong> and allow microphone access.</li>
          <li>Speak into your microphone — the live waveform shows your input.</li>
          <li>Use <strong>Pause</strong> and <strong>Resume</strong> whenever you need a break.</li>
          <li>Click <strong>Stop &amp; save</strong> to add the clip to your library.</li>
          <li>Preview it, drag on the waveform to seek, then set a trim range.</li>
          <li>Download the original file, a trimmed WAV, or the full WAV.</li>
        </ol>
      </div>

      <div className="vr-privacy-note">
        <strong>Privacy:</strong> every recording stays in your browser and is
        never uploaded. Download your clips before closing or refreshing the
        page, because session recordings are cleared on reload.
      </div>

      {/* Hidden audio element used for preview */}
      <audio
        ref={audioRef}
        src={selected?.url}
        preload="metadata"
        className="vr-audio-hidden"
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
          if (audioRef.current) audioRef.current.currentTime = 0;
        }}
      />

      <style jsx>{`
        .voice-recorder {
          --vr-1: #ff5a1f;
          --vr-2: #e64a14;
          --vr-soft: #fff2ec;
          --vr-soft-2: #ffe3d5;
          --vr-ink: #1c2433;
          --vr-ink-soft: #4a5568;
          --vr-muted: #6b7688;
          --vr-line: #e9ecf2;
          width: 100%;
          color: var(--vr-ink);
        }

        /* ---------------- header ---------------- */
        .vr-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 18px;
          margin-bottom: 22px;
        }

        .vr-eyebrow {
          display: inline-block;
          color: var(--vr-1);
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1.4px;
        }

        .vr-header h2 {
          margin: 8px 0 6px;
          font-size: clamp(24px, 4vw, 32px);
          font-weight: 800;
          letter-spacing: -0.9px;
        }

        .vr-header p {
          margin: 0;
          max-width: 560px;
          color: var(--vr-muted);
          font-size: 14px;
          line-height: 1.65;
        }

        .vr-header-actions {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .vr-icon-button {
          display: grid;
          place-items: center;
          width: 46px;
          height: 46px;
          border: 1px solid var(--vr-line);
          border-radius: 14px;
          background: #fff;
          color: var(--vr-ink-soft);
          cursor: pointer;
          transition: all 0.18s ease;
        }

        .vr-icon-button:hover {
          border-color: var(--vr-soft-2);
          background: var(--vr-soft);
          color: var(--vr-2);
        }

        .vr-icon-button-active {
          border-color: var(--vr-soft-2);
          background: var(--vr-soft);
          color: var(--vr-2);
        }

        .vr-icon-button svg {
          width: 21px;
          height: 21px;
        }

        .vr-header-icon {
          display: grid;
          place-items: center;
          flex: 0 0 52px;
          width: 52px;
          height: 52px;
          border-radius: 16px;
          background: linear-gradient(135deg, var(--vr-1), var(--vr-2));
          color: #fff;
          box-shadow: 0 10px 22px -12px rgba(230, 74, 20, 0.9);
        }

        .vr-header-icon svg {
          width: 28px;
          height: 28px;
        }

        /* ---------------- settings ---------------- */
        .vr-settings {
          margin-bottom: 18px;
          padding: 20px;
          border: 1px solid var(--vr-line);
          border-radius: 18px;
          background: linear-gradient(180deg, #fffdfc, #fff);
          box-shadow: 0 18px 40px -32px rgba(28, 36, 51, 0.5);
        }

        .vr-settings-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
          gap: 14px;
        }

        .vr-field {
          display: flex;
          flex-direction: column;
          gap: 7px;
        }

        .vr-field > span {
          color: var(--vr-ink-soft);
          font-size: 12px;
          font-weight: 700;
        }

        .vr-select {
          width: 100%;
          padding: 10px 12px;
          border: 1px solid var(--vr-line);
          border-radius: 10px;
          background: #fff;
          color: var(--vr-ink);
          font-size: 13px;
          font-weight: 600;
          outline: none;
          cursor: pointer;
        }

        .vr-select:focus {
          border-color: var(--vr-1);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.14);
        }

        .vr-select:disabled {
          opacity: 0.6;
          cursor: not-allowed;
        }

        .vr-switch-list {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
          gap: 10px;
          margin-top: 16px;
        }

        .vr-switch {
          display: flex;
          align-items: center;
          gap: 10px;
          color: var(--vr-ink-soft);
          font-size: 12.5px;
          font-weight: 600;
          cursor: pointer;
        }

        .vr-switch input {
          appearance: none;
          -webkit-appearance: none;
          position: relative;
          flex: 0 0 40px;
          width: 40px;
          height: 22px;
          margin: 0;
          border-radius: 999px;
          background: #dfe4ec;
          cursor: pointer;
          transition: background 0.18s ease;
        }

        .vr-switch input::after {
          content: "";
          position: absolute;
          top: 3px;
          left: 3px;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.2);
          transition: transform 0.18s ease;
        }

        .vr-switch input:checked {
          background: linear-gradient(135deg, var(--vr-1), var(--vr-2));
        }

        .vr-switch input:checked::after {
          transform: translateX(18px);
        }

        .vr-switch input:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .vr-settings-hint {
          margin: 14px 0 0;
          color: var(--vr-muted);
          font-size: 11.5px;
        }

        .vr-settings-hint kbd {
          padding: 1px 6px;
          border: 1px solid var(--vr-line);
          border-bottom-width: 2px;
          border-radius: 5px;
          background: #f7f9fc;
          font-family: inherit;
          font-size: 11px;
          font-weight: 700;
        }

        /* ---------------- main card ---------------- */
        .vr-main-card,
        .vr-library,
        .vr-playback-card,
        .vr-instructions {
          padding: 24px;
          border: 1px solid var(--vr-line);
          border-radius: 18px;
          background: #fff;
          box-shadow: 0 24px 60px -48px rgba(28, 36, 51, 0.7);
        }

        .vr-main-card {
          text-align: center;
          background:
            radial-gradient(120% 90% at 50% -30%, #fff4ee 0%, #ffffff 62%);
        }

        .vr-status-row {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          color: var(--vr-muted);
          font-size: 12.5px;
          font-weight: 600;
          letter-spacing: 0.2px;
        }

        .vr-status-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #a6afbc;
        }

        .vr-dot-active {
          background: #e54835;
          animation: vr-blink 1s infinite alternate;
        }

        .vr-dot-paused {
          background: #f0a92c;
        }

        .vr-dot-countdown {
          background: var(--vr-1);
          animation: vr-blink 0.6s infinite alternate;
        }

        @keyframes vr-blink {
          from { opacity: 0.3; }
          to { opacity: 1; }
        }

        .vr-timer {
          margin-top: 14px;
          color: var(--vr-ink);
          font-size: clamp(42px, 9vw, 62px);
          font-weight: 800;
          font-variant-numeric: tabular-nums;
          letter-spacing: 1px;
          line-height: 1.1;
        }

        .vr-timer-caption {
          margin: 6px 0 16px;
          color: #8a93a2;
          font-size: 12px;
          font-weight: 600;
        }

        .vr-live-canvas {
          display: block;
          width: 100%;
          height: 86px;
          border-radius: 14px;
          background: #fbfcfe;
          border: 1px solid var(--vr-line);
        }

        .vr-limit-bar {
          width: 100%;
          height: 5px;
          margin-top: 10px;
          border-radius: 999px;
          background: #eef1f6;
          overflow: hidden;
        }

        .vr-limit-fill {
          height: 100%;
          border-radius: 999px;
          background: linear-gradient(90deg, var(--vr-1), var(--vr-2));
          transition: width 0.2s linear;
        }

        .vr-controls {
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 10px;
          margin-top: 20px;
        }

        .vr-button {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 9px;
          min-width: 140px;
          padding: 12px 20px;
          border: 1px solid transparent;
          border-radius: 11px;
          font-size: 13px;
          font-weight: 750;
          letter-spacing: 0.1px;
          cursor: pointer;
          transition: transform 0.12s ease, box-shadow 0.18s ease,
            background 0.18s ease;
        }

        .vr-button:active {
          transform: translateY(1px);
        }

        .vr-button:disabled {
          opacity: 0.65;
          cursor: not-allowed;
        }

        .vr-primary {
          background: linear-gradient(135deg, var(--vr-1), var(--vr-2));
          color: #fff;
          box-shadow: 0 12px 26px -14px rgba(230, 74, 20, 0.95);
        }

        .vr-primary:hover:not(:disabled) {
          box-shadow: 0 16px 30px -14px rgba(230, 74, 20, 0.95);
        }

        .vr-secondary {
          border-color: #dfe4eb;
          background: #fff;
          color: var(--vr-ink-soft);
        }

        .vr-secondary:hover:not(:disabled) {
          border-color: var(--vr-soft-2);
          background: var(--vr-soft);
          color: var(--vr-2);
        }

        .vr-danger {
          background: #fff1ef;
          color: #c7372c;
          border-color: #ffdcd7;
        }

        .vr-danger:hover:not(:disabled) {
          background: #ffe4e0;
        }

        .vr-grow {
          flex: 1 1 220px;
        }

        .vr-record-icon {
          width: 10px;
          height: 10px;
          border-radius: 50%;
          background: currentColor;
        }

        .vr-stop-icon {
          width: 10px;
          height: 10px;
          border-radius: 2px;
          background: currentColor;
        }

        .vr-play-icon {
          width: 0;
          height: 0;
          border-top: 5px solid transparent;
          border-bottom: 5px solid transparent;
          border-left: 8px solid currentColor;
        }

        .vr-pause-icon {
          position: relative;
          display: inline-block;
          width: 9px;
          height: 11px;
          background: currentColor;
          box-shadow: 4px 0 0 0 currentColor;
        }

        .vr-pause-icon::after {
          content: "";
          position: absolute;
          top: 0;
          left: 5px;
          width: 0;
          height: 0;
        }

        .vr-error,
        .vr-message {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 9px;
          margin-top: 16px;
          padding: 11px 14px;
          border-radius: 10px;
          font-size: 12.5px;
          font-weight: 600;
          line-height: 1.55;
        }

        .vr-error {
          background: #fff1ef;
          color: #b42318;
          border: 1px solid #ffdcd7;
        }

        .vr-message {
          background: #f1fbf4;
          color: #2f7d4f;
          border: 1px solid #d6f0e0;
        }

        .vr-message-busy {
          background: #f5f7fb;
          color: var(--vr-ink-soft);
          border-color: var(--vr-line);
        }

        .vr-spinner {
          width: 15px;
          height: 15px;
          border-radius: 50%;
          border: 2px solid rgba(255, 255, 255, 0.45);
          border-top-color: #fff;
          animation: vr-spin 0.7s linear infinite;
        }

        .vr-spinner-dark {
          border-color: rgba(28, 36, 51, 0.2);
          border-top-color: var(--vr-1);
        }

        @keyframes vr-spin {
          to { transform: rotate(360deg); }
        }

        /* ---------------- library ---------------- */
        .vr-library {
          margin-top: 18px;
        }

        .vr-library-head {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 14px;
        }

        .vr-library-head h3,
        .vr-playback-heading h3,
        .vr-instructions h3 {
          margin: 0;
          color: var(--vr-ink);
          font-size: 16px;
          font-weight: 800;
          letter-spacing: -0.2px;
        }

        .vr-library-head p {
          margin: 5px 0 0;
          color: var(--vr-muted);
          font-size: 12px;
        }

        .vr-text-button {
          padding: 7px 12px;
          border: 1px solid var(--vr-line);
          border-radius: 9px;
          background: #fff;
          color: var(--vr-muted);
          font-size: 11.5px;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.16s ease;
        }

        .vr-text-button:hover {
          border-color: #ffd7c6;
          background: var(--vr-soft);
          color: var(--vr-2);
        }

        .vr-clip-list {
          display: flex;
          flex-direction: column;
          gap: 9px;
          margin: 0;
          padding: 0;
          list-style: none;
        }

        .vr-clip {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 11px 13px;
          border: 1px solid var(--vr-line);
          border-radius: 13px;
          background: #fff;
          cursor: pointer;
          transition: all 0.16s ease;
        }

        .vr-clip:hover {
          border-color: #ffd7c6;
          background: #fffaf7;
        }

        .vr-clip-active {
          border-color: var(--vr-1);
          background: var(--vr-soft);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.1);
        }

        .vr-clip-play {
          display: grid;
          place-items: center;
          flex: 0 0 38px;
          width: 38px;
          height: 38px;
          border: 0;
          border-radius: 50%;
          background: linear-gradient(135deg, var(--vr-1), var(--vr-2));
          color: #fff;
          cursor: pointer;
          transition: transform 0.14s ease;
        }

        .vr-clip-play:hover {
          transform: scale(1.06);
        }

        .vr-clip-info {
          display: flex;
          flex-direction: column;
          gap: 3px;
          min-width: 0;
          flex: 1 1 auto;
        }

        .vr-clip-name {
          overflow: hidden;
          color: var(--vr-ink);
          font-size: 13px;
          font-weight: 700;
          white-space: nowrap;
          text-overflow: ellipsis;
        }

        .vr-clip-meta {
          color: var(--vr-muted);
          font-size: 11px;
          font-variant-numeric: tabular-nums;
        }

        .vr-clip-actions {
          display: flex;
          gap: 6px;
        }

        .vr-clip-action {
          display: grid;
          place-items: center;
          width: 32px;
          height: 32px;
          border: 1px solid var(--vr-line);
          border-radius: 9px;
          background: #fff;
          color: var(--vr-muted);
          cursor: pointer;
          transition: all 0.16s ease;
        }

        .vr-clip-action:hover {
          border-color: var(--vr-soft-2);
          background: var(--vr-soft);
          color: var(--vr-2);
        }

        .vr-clip-action svg {
          width: 16px;
          height: 16px;
        }

        .vr-clip-delete:hover {
          border-color: #ffd7cf;
          background: #fff1ef;
          color: #c7372c;
        }

        /* ---------------- playback ---------------- */
        .vr-playback-card {
          margin-top: 18px;
          background: linear-gradient(180deg, #fffaf7, #ffffff 55%);
          border-color: #f7e6dc;
        }

        .vr-playback-heading {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 14px;
        }

        .vr-playback-title {
          display: flex;
          flex-direction: column;
          gap: 5px;
          min-width: 0;
          flex: 1 1 auto;
        }

        .vr-name-input {
          width: 100%;
          max-width: 340px;
          padding: 6px 9px;
          border: 1px solid transparent;
          border-radius: 8px;
          background: transparent;
          color: var(--vr-ink);
          font-size: 15px;
          font-weight: 800;
          outline: none;
          transition: all 0.16s ease;
        }

        .vr-name-input:hover {
          border-color: var(--vr-line);
          background: #fff;
        }

        .vr-name-input:focus {
          border-color: var(--vr-1);
          background: #fff;
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.14);
        }

        .vr-file-meta {
          color: var(--vr-muted);
          font-size: 11.5px;
          font-variant-numeric: tabular-nums;
        }

        .vr-file-badge {
          flex: 0 0 auto;
          padding: 6px 10px;
          border-radius: 8px;
          background: var(--vr-soft);
          color: var(--vr-2);
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.6px;
        }

        .vr-waveform {
          display: block;
          width: 100%;
          height: 96px;
          border-radius: 12px;
          background: #fbfcfe;
          border: 1px solid var(--vr-line);
          cursor: pointer;
          outline: none;
        }

        .vr-waveform:focus-visible {
          border-color: var(--vr-1);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.14);
        }

        .vr-playback-controls {
          display: flex;
          align-items: center;
          flex-wrap: wrap;
          gap: 12px;
          margin-top: 14px;
        }

        .vr-round-button {
          display: grid;
          place-items: center;
          width: 44px;
          height: 44px;
          border: 0;
          border-radius: 50%;
          background: linear-gradient(135deg, var(--vr-1), var(--vr-2));
          color: #fff;
          cursor: pointer;
          box-shadow: 0 10px 22px -14px rgba(230, 74, 20, 1);
          transition: transform 0.14s ease;
        }

        .vr-round-button:hover {
          transform: scale(1.05);
        }

        .vr-time-readout {
          color: var(--vr-ink-soft);
          font-size: 12.5px;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
        }

        .vr-rate-group {
          display: flex;
          gap: 4px;
          margin-left: auto;
          padding: 3px;
          border: 1px solid var(--vr-line);
          border-radius: 10px;
          background: #fff;
        }

        .vr-rate {
          padding: 5px 9px;
          border: 0;
          border-radius: 7px;
          background: transparent;
          color: var(--vr-muted);
          font-size: 11px;
          font-weight: 800;
          cursor: pointer;
          transition: all 0.14s ease;
        }

        .vr-rate:hover {
          color: var(--vr-2);
        }

        .vr-rate-active {
          background: var(--vr-soft);
          color: var(--vr-2);
        }

        .vr-trim {
          margin-top: 16px;
          padding: 14px;
          border: 1px dashed #f0dccf;
          border-radius: 12px;
          background: #fffdfb;
        }

        .vr-trim-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 10px;
          color: var(--vr-ink-soft);
          font-size: 12px;
          font-weight: 800;
        }

        .vr-trim-value {
          color: var(--vr-muted);
          font-size: 11.5px;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
        }

        .vr-trim-row {
          display: flex;
          align-items: center;
          gap: 10px;
          margin-bottom: 8px;
          color: var(--vr-muted);
          font-size: 11.5px;
          font-weight: 700;
        }

        .vr-trim-row:last-child {
          margin-bottom: 0;
        }

        .vr-trim-row > span {
          flex: 0 0 38px;
        }

        .vr-trim-row input[type="range"] {
          flex: 1 1 auto;
          height: 5px;
          border-radius: 999px;
          background: #edf0f5;
          appearance: none;
          -webkit-appearance: none;
          outline: none;
          cursor: pointer;
        }

        .vr-trim-row input[type="range"]::-webkit-slider-thumb {
          appearance: none;
          -webkit-appearance: none;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          border: 2px solid #fff;
          background: linear-gradient(135deg, var(--vr-1), var(--vr-2));
          box-shadow: 0 1px 5px rgba(230, 74, 20, 0.55);
          cursor: pointer;
        }

        .vr-trim-row input[type="range"]::-moz-range-thumb {
          width: 14px;
          height: 14px;
          border-radius: 50%;
          border: 2px solid #fff;
          background: linear-gradient(135deg, var(--vr-1), var(--vr-2));
          box-shadow: 0 1px 5px rgba(230, 74, 20, 0.55);
          cursor: pointer;
        }

        .vr-download-row {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          margin-top: 16px;
        }

        .vr-download-row .vr-button {
          min-width: 0;
        }

        .vr-download-row svg {
          width: 17px;
          height: 17px;
        }

        /* ---------------- instructions ---------------- */
        .vr-instructions {
          margin-top: 18px;
        }

        .vr-instructions ol {
          margin: 12px 0 0;
          padding-left: 20px;
          color: var(--vr-ink-soft);
          font-size: 13px;
          line-height: 1.95;
        }

        .vr-instructions strong {
          color: var(--vr-2);
        }

        .vr-privacy-note {
          margin-top: 16px;
          padding: 14px 16px;
          border: 1px solid var(--vr-line);
          border-radius: 12px;
          background: #f8fafc;
          color: var(--vr-muted);
          font-size: 12px;
          line-height: 1.7;
        }

        .vr-privacy-note strong {
          color: var(--vr-ink-soft);
        }

        .vr-audio-hidden {
          display: none;
        }

        /* ---------------- responsive ---------------- */
        @media (max-width: 640px) {
          .vr-main-card,
          .vr-library,
          .vr-playback-card,
          .vr-instructions {
            padding: 18px;
          }

          .vr-header-icon {
            flex-basis: 44px;
            width: 44px;
            height: 44px;
            border-radius: 13px;
          }

          .vr-header-icon svg {
            width: 24px;
            height: 24px;
          }

          .vr-icon-button {
            width: 42px;
            height: 42px;
          }

          .vr-button {
            flex: 1 1 auto;
            min-width: 120px;
          }

          .vr-rate-group {
            margin-left: 0;
            width: 100%;
            justify-content: space-between;
          }

          .vr-rate {
            flex: 1 1 auto;
          }

          .vr-name-input {
            max-width: 100%;
          }
        }
      `}</style>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function createId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `rec-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function formatTime(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getAudioExtension(mimeType: string) {
  if (mimeType.includes("mp4")) return "m4a";
  if (mimeType.includes("ogg")) return "ogg";
  if (mimeType.includes("wav")) return "wav";
  if (mimeType.includes("webm")) return "webm";
  return "webm";
}

function sanitizeFileName(name: string) {
  const cleaned = name
    .trim()
    .replace(/[^\w\s.-]+/g, "")
    .replace(/\s+/g, "-")
    .slice(0, 60);
  return cleaned || "recording";
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function getAudioContextCtor(): typeof AudioContext {
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = w.AudioContext || w.webkitAudioContext;
  if (!Ctor) {
    throw new Error("Web Audio API is not supported in this browser.");
  }
  return Ctor;
}

async function decodeBlob(blob: Blob): Promise<AudioBuffer> {
  const arrayBuffer = await blob.arrayBuffer();
  const Ctor = getAudioContextCtor();
  const ctx = new Ctor();
  try {
    return await ctx.decodeAudioData(arrayBuffer);
  } finally {
    void ctx.close().catch(() => {});
  }
}

function computePeaks(buffer: AudioBuffer, buckets = PEAK_BUCKETS): number[] {
  const channel = buffer.getChannelData(0);
  const blockSize = Math.max(1, Math.floor(channel.length / buckets));
  const peaks: number[] = [];
  let max = 0;

  for (let i = 0; i < buckets; i += 1) {
    const start = i * blockSize;
    let peak = 0;
    for (let j = 0; j < blockSize; j += 1) {
      const value = Math.abs(channel[start + j] ?? 0);
      if (value > peak) peak = value;
    }
    if (peak > max) max = peak;
    peaks.push(peak);
  }

  const divisor = max > 0.01 ? max : 0.01;
  return peaks.map((p) => Math.min(1, p / divisor));
}

function sliceBuffer(
  buffer: AudioBuffer,
  start: number,
  end: number
): AudioBuffer {
  const sampleRate = buffer.sampleRate;
  const startSample = Math.max(0, Math.floor(start * sampleRate));
  const endSample = Math.min(buffer.length, Math.ceil(end * sampleRate));
  const frameCount = Math.max(1, endSample - startSample);

  const Ctor = getAudioContextCtor();
  const ctx = new Ctor();
  const output = ctx.createBuffer(buffer.numberOfChannels, frameCount, sampleRate);

  for (let ch = 0; ch < buffer.numberOfChannels; ch += 1) {
    const source = buffer.getChannelData(ch);
    const target = output.getChannelData(ch);
    target.set(source.subarray(startSample, startSample + frameCount));
  }

  void ctx.close().catch(() => {});
  return output;
}

function encodeWav(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const bufferSize = 44 + dataSize;

  const arrayBuffer = new ArrayBuffer(bufferSize);
  const view = new DataView(arrayBuffer);
  let offset = 0;

  const writeString = (value: string) => {
    for (let i = 0; i < value.length; i += 1) {
      view.setUint8(offset, value.charCodeAt(i));
      offset += 1;
    }
  };

  writeString("RIFF");
  view.setUint32(offset, 36 + dataSize, true);
  offset += 4;
  writeString("WAVE");
  writeString("fmt ");
  view.setUint32(offset, 16, true);
  offset += 4;
  view.setUint16(offset, 1, true);
  offset += 2;
  view.setUint16(offset, numChannels, true);
  offset += 2;
  view.setUint32(offset, sampleRate, true);
  offset += 4;
  view.setUint32(offset, sampleRate * blockAlign, true);
  offset += 4;
  view.setUint16(offset, blockAlign, true);
  offset += 2;
  view.setUint16(offset, 16, true);
  offset += 2;
  writeString("data");
  view.setUint32(offset, dataSize, true);
  offset += 4;

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch += 1) {
    channels.push(buffer.getChannelData(ch));
  }

  for (let i = 0; i < numFrames; i += 1) {
    for (let ch = 0; ch < numChannels; ch += 1) {
      const sample = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(
        offset,
        sample < 0 ? sample * 0x8000 : sample * 0x7fff,
        true
      );
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}