"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from "react";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type CameraDevice = {
  deviceId: string;
  label: string;
};

type CapturedPhoto = {
  id: string;
  url: string;
  width: number;
  height: number;
  createdAt: number;
};

type StartOptions = {
  deviceId?: string;
  resolution?: string;
  frameRate?: number;
  includeAudio?: boolean;
};

type ZoomRange = { min: number; max: number; step: number };

type CapabilityBag = {
  zoom?: { min?: number; max?: number; step?: number };
  torch?: boolean;
};

type SettingsBag = {
  deviceId?: string;
  width?: number;
  height?: number;
 frameRate?: number;
  zoom?: number;
};

type RVFCVideo = HTMLVideoElement & {
  requestVideoFrameCallback?: (
    callback: (now: number, metadata: unknown) => void
  ) => number;
  cancelVideoFrameCallback?: (handle: number) => void;
};

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const RESOLUTIONS = [
  { key: "854x480", label: "480p — SD" },
  { key: "1280x720", label: "720p — HD" },
  { key: "1920x1080", label: "1080p — Full HD" },
  { key: "2560x1440", label: "1440p — QHD" },
  { key: "3840x2160", label: "2160p — 4K UHD" },
];

const FRAME_RATES = [15, 24, 30, 60];

const COUNTDOWNS = [0, 3, 5, 10];

const MAX_PHOTOS = 12;

const RECORDING_TYPES = [
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm;codecs=h264,opus",
  "video/webm",
  "video/mp4",
];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const formatClock = (totalSeconds: number) => {
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const seconds = Math.max(0, totalSeconds % 60)
    .toString()
    .padStart(2, "0");
  return `${minutes}:${seconds}`;
};

const dataUrlToBlob = (dataUrl: string) => {
  const [header, base64] = dataUrl.split(",");
  const mime = /:(.*?);/.exec(header)?.[1] ?? "image/png";
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);

  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }

  return new Blob([bytes], { type: mime });
};

/* ------------------------------------------------------------------ */
/* Icons                                                               */
/* ------------------------------------------------------------------ */

const iconProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

const CameraIcon = () => (
  <svg {...iconProps}>
    <path d="M15 10.5V7a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-3.5l6 3.5V7l-6 3.5Z" />
  </svg>
);

const StopIcon = () => (
  <svg {...iconProps}>
    <rect x="5" y="5" width="14" height="14" rx="2.5" />
  </svg>
);

const RecordIcon = () => (
  <svg {...iconProps}>
    <circle cx="12" cy="12" r="8" />
    <circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" />
  </svg>
);

const DownloadIcon = () => (
  <svg {...iconProps}>
    <path d="M12 4v11" />
    <path d="m7.5 11 4.5 4.5L16.5 11" />
    <path d="M5 19.5h14" />
  </svg>
);

const TrashIcon = () => (
  <svg {...iconProps}>
    <path d="M4 7h16" />
    <path d="M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7" />
    <path d="M6.5 7 7.4 19a1.5 1.5 0 0 0 1.5 1.4h6.2a1.5 1.5 0 0 0 1.5-1.4L17.5 7" />
  </svg>
);

const CopyIcon = () => (
  <svg {...iconProps}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" />
  </svg>
);

const ShareIcon = () => (
  <svg {...iconProps}>
    <path d="M12 16V4" />
    <path d="m7.5 8.5 4.5-4.5 4.5 4.5" />
    <path d="M5 14v5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-5" />
  </svg>
);

const FullscreenIcon = () => (
  <svg {...iconProps}>
    <path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9" />
    <path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9" />
    <path d="M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15" />
    <path d="M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15" />
  </svg>
);

const PipIcon = () => (
  <svg {...iconProps}>
    <rect x="3" y="5" width="18" height="14" rx="2.5" />
    <rect x="12.5" y="11.5" width="6.5" height="5.5" rx="1.2" />
  </svg>
);

const ShieldIcon = () => (
  <svg {...iconProps}>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <path d="m9 12 2 2 4-4" />
  </svg>
);

const ChevronDown = () => (
  <svg {...iconProps} strokeWidth={2.5}>
    <path d="m6 9 6 6 6-6" />
  </svg>
);

/* ------------------------------------------------------------------ */
/* Main Component                                                      */
/* ------------------------------------------------------------------ */

export default function WebcamTest() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const requestIdRef = useRef(0);
  const mountedRef = useRef(true);

  // live stats
  const rafHandleRef = useRef<number | null>(null);
  const rvfcHandleRef = useRef<number | null>(null);
  const fpsIntervalRef = useRef<number | null>(null);
  const fpsCounterRef = useRef({ frames: 0, last: 0 });

  // recording
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordedUrlRef = useRef("");

  // countdown / zoom
  const countdownTimerRef = useRef<number | null>(null);
  const zoomTimerRef = useRef<number | null>(null);

  // audio meter
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioRafRef = useRef<number | null>(null);

  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [selectedDevice, setSelectedDevice] = useState("");
  const [isRunning, setIsRunning] = useState(false);
  const [isMirrored, setIsMirrored] = useState(true);
  const [showGrid, setShowGrid] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState(
    "Allow camera access to start your webcam test."
  );
  const [toast, setToast] = useState("");

  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [resolution, setResolution] = useState("1280x720");
  const [frameRate, setFrameRate] = useState(30);
  const [includeAudio, setIncludeAudio] = useState(false);

  const [countdownSeconds, setCountdownSeconds] = useState(0);
  const [countdownValue, setCountdownValue] = useState(0);

  const [actualFps, setActualFps] = useState(0);
  const [videoInfo, setVideoInfo] = useState({ width: 0, height: 0 });
  const [audioLevel, setAudioLevel] = useState(0);

  const [zoomRange, setZoomRange] = useState<ZoomRange | null>(null);
  const [zoom, setZoom] = useState(1);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordingUrl, setRecordingUrl] = useState("");
  const [recordingMime, setRecordingMime] = useState("");
  const [isFullscreen, setIsFullscreen] = useState(false);

  /* ---------------------------------------------------------------- */
  /* Countdown                                                         */
  /* ---------------------------------------------------------------- */

  const clearCountdown = useCallback(() => {
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdownValue(0);
  }, []);

  /* ---------------------------------------------------------------- */
  /* FPS loop                                                          */
  /* ---------------------------------------------------------------- */

  const stopFpsLoop = useCallback(() => {
    if (rafHandleRef.current !== null) {
      cancelAnimationFrame(rafHandleRef.current);
      rafHandleRef.current = null;
    }
    if (rvfcHandleRef.current !== null && videoRef.current) {
      const video = videoRef.current as RVFCVideo;
      video.cancelVideoFrameCallback?.(rvfcHandleRef.current);
      rvfcHandleRef.current = null;
    }
    if (fpsIntervalRef.current !== null) {
      window.clearInterval(fpsIntervalRef.current);
      fpsIntervalRef.current = null;
    }
    fpsCounterRef.current = { frames: 0, last: 0 };
    setActualFps(0);
  }, []);

  const startFpsLoop = useCallback(() => {
    stopFpsLoop();

    const video = videoRef.current as RVFCVideo | null;
    if (!video) return;

    fpsCounterRef.current = { frames: 0, last: performance.now() };

    const compute = () => {
      const counter = fpsCounterRef.current;
      const now = performance.now();
      const elapsed = now - counter.last;
      if (elapsed >= 1000) {
        setActualFps(Math.round((counter.frames * 1000) / elapsed));
        counter.frames = 0;
        counter.last = now;
      }
    };

    if (typeof video.requestVideoFrameCallback === "function") {
      const tick = () => {
        if (!streamRef.current) return;
        fpsCounterRef.current.frames += 1;
        compute();
        rvfcHandleRef.current = video.requestVideoFrameCallback!(tick);
      };
      rvfcHandleRef.current = video.requestVideoFrameCallback(tick);
      return;
    }

    fpsIntervalRef.current = window.setInterval(() => {
      const track = streamRef.current?.getVideoTracks()[0];
      const rate = track?.getSettings().frameRate;
      if (typeof rate === "number" && rate > 0) {
        setActualFps(Math.round(rate));
      }
    }, 1000);
  }, [stopFpsLoop]);

  /* ---------------------------------------------------------------- */
  /* Audio meter                                                       */
  /* ---------------------------------------------------------------- */

  const stopAudioMeter = useCallback(() => {
    if (audioRafRef.current !== null) {
      cancelAnimationFrame(audioRafRef.current);
      audioRafRef.current = null;
    }
    analyserRef.current = null;
    const ctx = audioContextRef.current;
    audioContextRef.current = null;
    if (ctx && ctx.state !== "closed") {
      void ctx.close().catch(() => undefined);
    }
    setAudioLevel(0);
  }, []);

  const startAudioMeter = useCallback((stream: MediaStream) => {
    if (stream.getAudioTracks().length === 0) return;

    try {
      const AudioCtor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;

      if (!AudioCtor) return;

      const ctx = new AudioCtor();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.75;
      source.connect(analyser);

      audioContextRef.current = ctx;
      analyserRef.current = analyser;

      const data = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        const node = analyserRef.current;
        if (!node) return;

        node.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += data[i];

        const average = sum / data.length;
        setAudioLevel(Math.min(100, Math.round((average / 255) * 170)));
        audioRafRef.current = requestAnimationFrame(tick);
      };

      audioRafRef.current = requestAnimationFrame(tick);
    } catch {
      // Audio metering is a nice-to-have; fail silently.
    }
  }, []);

  /* ---------------------------------------------------------------- */
  /* Recording                                                         */
  /* ---------------------------------------------------------------- */

  const clearRecording = useCallback(() => {
    if (recordedUrlRef.current) {
      URL.revokeObjectURL(recordedUrlRef.current);
      recordedUrlRef.current = "";
    }
    setRecordingUrl("");
    setRecordingMime("");
  }, []);

  const stopRecording = useCallback(() => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }

    const recorder = recorderRef.current;
    recorderRef.current = null;

    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        /* noop */
      }
    }

    setIsRecording(false);
  }, []);

  const startRecording = useCallback(() => {
    const stream = streamRef.current;

    if (!stream) {
      setError("Start the camera before recording a video.");
      return;
    }

    if (typeof MediaRecorder === "undefined") {
      setError("Video recording is not supported in this browser.");
      return;
    }

    const mimeType = RECORDING_TYPES.find((type) => {
      try {
        return MediaRecorder.isTypeSupported(type);
      } catch {
        return false;
      }
    });

    try {
      clearRecording();

      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined
      );

      chunksRef.current = [];

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const type = recorder.mimeType || "video/webm";
        const blob = new Blob(chunksRef.current, { type });
        chunksRef.current = [];

        if (!mountedRef.current) return;

        if (recordedUrlRef.current) {
          URL.revokeObjectURL(recordedUrlRef.current);
        }

        const url = URL.createObjectURL(blob);
        recordedUrlRef.current = url;
        setRecordingUrl(url);
        setRecordingMime(type);
        setStatus("Recording saved to this browser session.");
      };

      recorder.start(250);
      recorderRef.current = recorder;
      setIsRecording(true);
      setRecordingSeconds(0);
      setError("");
      setStatus("Recording in progress…");

      recordTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((value) => value + 1);
      }, 1000);
    } catch {
      setError("Unable to start recording. Try a different browser.");
    }
  }, [clearRecording]);

  /* ---------------------------------------------------------------- */
  /* Stop camera                                                       */
  /* ---------------------------------------------------------------- */

  const stopCamera = useCallback(() => {
    requestIdRef.current += 1;
    clearCountdown();
    stopRecording();

    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;

    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }

    stopFpsLoop();
    stopAudioMeter();

    setIsRunning(false);
    setVideoInfo({ width: 0, height: 0 });
    setZoomRange(null);
    setTorchSupported(false);
    setTorchOn(false);
    setStatus("Camera stopped. Your photos stay on this device.");
  }, [clearCountdown, stopAudioMeter, stopFpsLoop, stopRecording]);

  /* ---------------------------------------------------------------- */
  /* Devices                                                           */
  /* ---------------------------------------------------------------- */

  const loadDevices = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;

      const allDevices = await navigator.mediaDevices.enumerateDevices();
      const cameras = allDevices
        .filter((device) => device.kind === "videoinput")
        .map((device, index) => ({
          deviceId: device.deviceId,
          label: device.label || `Camera ${index + 1}`,
        }));

      setDevices(cameras);

      if (cameras.length > 0) {
        setSelectedDevice((current) =>
          current && cameras.some((camera) => camera.deviceId === current)
            ? current
            : cameras[0].deviceId
        );
      }
    } catch {
      setError("Unable to list the available cameras.");
    }
  }, []);

  /* ---------------------------------------------------------------- */
  /* Start camera                                                      */
  /* ---------------------------------------------------------------- */

  const startCamera = useCallback(
    async (options: StartOptions = {}) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(
          "Your browser does not support webcam access. Try a recent version of Chrome, Edge, Firefox, or Safari."
        );
        return;
      }

      const deviceId = options.deviceId || selectedDevice || undefined;
      const targetResolution = options.resolution ?? resolution;
      const targetFrameRate = options.frameRate ?? frameRate;
      const targetAudio = options.includeAudio ?? includeAudio;

      const [idealWidth, idealHeight] = targetResolution.split("x").map(Number);

      const requestId = ++requestIdRef.current;

      clearCountdown();
      stopRecording();
      stopFpsLoop();
      stopAudioMeter();

      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;

      setIsRunning(false);
      setError("");
      setStatus("Connecting to your camera…");
      setZoomRange(null);
      setTorchSupported(false);
      setTorchOn(false);
      setZoom(1);

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: targetAudio
            ? {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true,
              }
            : false,
          video: {
            ...(deviceId
              ? { deviceId: { exact: deviceId } }
              : { facingMode: "user" }),
            width: { ideal: idealWidth },
            height: { ideal: idealHeight },
            frameRate: { ideal: targetFrameRate },
          },
        });

        if (requestId !== requestIdRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;

        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          try {
            await video.play();
          } catch {
            /* Autoplay can be blocked; the stream still renders. */
          }
        }

        setIsRunning(true);
        setStatus("Your webcam is live.");

        await loadDevices();

        const track = stream.getVideoTracks()[0];
        const settings = (track?.getSettings() ?? {}) as SettingsBag;

        if (settings.deviceId) setSelectedDevice(settings.deviceId);
        setVideoInfo({
          width: settings.width ?? idealWidth,
          height: settings.height ?? idealHeight,
        });

        const capabilities = (track?.getCapabilities?.() ??
          {}) as unknown as CapabilityBag;

        if (
          capabilities.zoom &&
          typeof capabilities.zoom.max === "number" &&
          capabilities.zoom.max > (capabilities.zoom.min ?? 1)
        ) {
          setZoomRange({
            min: capabilities.zoom.min ?? 1,
            max: capabilities.zoom.max,
            step: capabilities.zoom.step ?? 0.1,
          });
          setZoom(settings.zoom ?? capabilities.zoom.min ?? 1);
        }

        if (capabilities.torch) setTorchSupported(true);

        track?.addEventListener("ended", () => {
          if (requestId === requestIdRef.current) {
            setIsRunning(false);
            setStatus("Camera disconnected.");
          }
        });

        startFpsLoop();
        if (targetAudio) startAudioMeter(stream);
      } catch (err) {
        if (requestId !== requestIdRef.current) return;

        const errorName = err instanceof Error ? err.name : "";

        if (errorName === "NotAllowedError" || errorName === "SecurityError") {
          setError(
            "Camera permission was denied. Allow camera access in your browser's site settings and try again."
          );
        } else if (
          errorName === "NotFoundError" ||
          errorName === "DevicesNotFoundError"
        ) {
          setError("No webcam was found. Connect a camera and try again.");
        } else if (
          errorName === "NotReadableError" ||
          errorName === "TrackStartError"
        ) {
          setError(
            "Your camera could not be started. It may already be in use by another application."
          );
        } else if (errorName === "OverconstrainedError") {
          setError(
            "This camera does not support the selected resolution or frame rate. Try a lower setting."
          );
        } else {
          setError(
            "Unable to start the webcam. Please check your camera and try again."
          );
        }

        setStatus("Camera not started.");
        streamRef.current?.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        setIsRunning(false);
        stopFpsLoop();
        stopAudioMeter();
      }
    },
    [
      clearCountdown,
      frameRate,
      includeAudio,
      loadDevices,
      resolution,
      selectedDevice,
      startAudioMeter,
      startFpsLoop,
      stopAudioMeter,
      stopFpsLoop,
      stopRecording,
    ]
  );

  /* ---------------------------------------------------------------- */
  /* Zoom / torch                                                      */
  /* ---------------------------------------------------------------- */

  const applyZoom = useCallback(async (value: number) => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;

    try {
      await track.applyConstraints({
        advanced: [{ zoom: value }],
      } as unknown as MediaTrackConstraints);
    } catch {
      /* Unsupported constraint — ignored. */
    }
  }, []);

  const handleZoomChange = useCallback(
    (value: number) => {
      setZoom(value);
      if (zoomTimerRef.current !== null) {
        window.clearTimeout(zoomTimerRef.current);
      }
      zoomTimerRef.current = window.setTimeout(() => {
        void applyZoom(value);
      }, 120);
    },
    [applyZoom]
  );

  const toggleTorch = useCallback(async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;

    const next = !torchOn;

    try {
      await track.applyConstraints({
        advanced: [{ torch: next }],
      } as unknown as MediaTrackConstraints);
      setTorchOn(next);
    } catch {
      setToast("Torch is not supported by this camera.");
    }
  }, [torchOn]);

  /* ---------------------------------------------------------------- */
  /* Snapshot                                                          */
  /* ---------------------------------------------------------------- */

  const takeSnapshot = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (!video || !canvas || !video.videoWidth || !video.videoHeight) {
      setError("Wait until the camera preview is ready before capturing.");
      return;
    }

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const context = canvas.getContext("2d");
    if (!context) {
      setError("Unable to capture the photo in this browser.");
      return;
    }

    context.save();
    if (isMirrored) {
      context.translate(canvas.width, 0);
      context.scale(-1, 1);
    }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    context.restore();

    const photo: CapturedPhoto = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      url: canvas.toDataURL("image/png"),
      width: canvas.width,
      height: canvas.height,
      createdAt: Date.now(),
    };

    setPhotos((current) => [photo, ...current].slice(0, MAX_PHOTOS));
    setError("");
    setStatus("Photo captured. It never left your device.");
    setToast("Photo captured");
  }, [isMirrored]);

  const handleCapture = useCallback(() => {
    if (!isRunning || countdownValue > 0) return;

    if (countdownSeconds <= 0) {
      takeSnapshot();
      return;
    }

    let remaining = countdownSeconds;
    setCountdownValue(remaining);

    countdownTimerRef.current = window.setInterval(() => {
      remaining -= 1;

      if (remaining <= 0) {
        if (countdownTimerRef.current !== null) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setCountdownValue(0);
        takeSnapshot();
      } else {
        setCountdownValue(remaining);
      }
    }, 1000);
  }, [countdownSeconds, countdownValue, isRunning, takeSnapshot]);

  /* ---------------------------------------------------------------- */
  /* Photo actions                                                     */
  /* ---------------------------------------------------------------- */

  const downloadPhoto = useCallback((photo: CapturedPhoto) => {
    const link = document.createElement("a");
    link.href = photo.url;
    link.download = `webcam-${photo.id}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }, []);

  const copyPhoto = useCallback(async (photo: CapturedPhoto) => {
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
        throw new Error("unsupported");
      }
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": dataUrlToBlob(photo.url) }),
      ]);
      setToast("Photo copied to clipboard");
    } catch {
      setToast("Copying images is not supported here.");
    }
  }, []);

  const sharePhoto = useCallback(async (photo: CapturedPhoto) => {
    try {
      const file = new File([dataUrlToBlob(photo.url)], `webcam-${photo.id}.png`, {
        type: "image/png",
      });

      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "Webcam photo" });
      } else {
        setToast("Sharing is not supported in this browser.");
      }
    } catch {
      /* User cancelled the share sheet. */
    }
  }, []);

  const removePhoto = useCallback((id: string) => {
    setPhotos((current) => current.filter((photo) => photo.id !== id));
  }, []);

  const clearPhotos = useCallback(() => {
    setPhotos([]);
    setStatus("Captured photos cleared.");
  }, []);

  const downloadRecording = useCallback(() => {
    if (!recordingUrl) return;

    const extension = recordingMime.includes("mp4") ? "mp4" : "webm";
    const link = document.createElement("a");
    link.href = recordingUrl;
    link.download = `webcam-recording-${Date.now()}.${extension}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }, [recordingMime, recordingUrl]);

  /* ---------------------------------------------------------------- */
  /* UI handlers                                                       */
  /* ---------------------------------------------------------------- */

  const handleDeviceChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const deviceId = event.target.value;
    setSelectedDevice(deviceId);

    if (isRunning && deviceId) {
      void startCamera({ deviceId });
    }
  };

  const handleResolutionChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const value = event.target.value;
    setResolution(value);

    if (isRunning) {
      void startCamera({ resolution: value });
    }
  };

  const handleFrameRateChange = (event: ChangeEvent<HTMLSelectElement>) => {
    const value = Number(event.target.value);
    setFrameRate(value);

    if (isRunning) {
      void startCamera({ frameRate: value });
    }
  };

  const handleAudioToggle = (value: boolean) => {
    setIncludeAudio(value);

    if (isRunning) {
      void startCamera({ includeAudio: value });
    }
  };

  const toggleFullscreen = useCallback(async () => {
    const element = previewRef.current;
    if (!element) return;

    try {
      if (!document.fullscreenElement) {
        await element.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      setToast("Fullscreen is not available here.");
    }
  }, []);

  const togglePictureInPicture = useCallback(async () => {
    const video = videoRef.current;

    if (!video || !document.pictureInPictureEnabled) {
      setToast("Picture-in-picture is not supported here.");
      return;
    }

    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      setToast("Picture-in-picture is not available here.");
    }
  }, []);

  /* ---------------------------------------------------------------- */
  /* Effects                                                           */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;

      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;

      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }

      if (rafHandleRef.current !== null) cancelAnimationFrame(rafHandleRef.current);
      if (audioRafRef.current !== null) cancelAnimationFrame(audioRafRef.current);
      if (fpsIntervalRef.current !== null) window.clearInterval(fpsIntervalRef.current);
      if (recordTimerRef.current !== null) window.clearInterval(recordTimerRef.current);
      if (countdownTimerRef.current !== null)
        window.clearInterval(countdownTimerRef.current);
      if (zoomTimerRef.current !== null) window.clearTimeout(zoomTimerRef.current);

      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (recorder && recorder.state !== "inactive") {
        try {
          recorder.stop();
        } catch {
          /* noop */
        }
      }

      const ctx = audioContextRef.current;
      audioContextRef.current = null;
      if (ctx && ctx.state !== "closed") {
        void ctx.close().catch(() => undefined);
      }

      if (recordedUrlRef.current) {
        URL.revokeObjectURL(recordedUrlRef.current);
        recordedUrlRef.current = "";
      }
    };
  }, []);

  useEffect(() => {
    if (!navigator.mediaDevices?.addEventListener) return;

    const onDeviceChange = () => {
      void loadDevices();
    };

    navigator.mediaDevices.addEventListener("devicechange", onDeviceChange);

    return () => {
      navigator.mediaDevices.removeEventListener("devicechange", onDeviceChange);
    };
  }, [loadDevices]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };

    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;

    const timer = window.setTimeout(() => setToast(""), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  /* ---------------------------------------------------------------- */
  /* Render                                                            */
  /* ---------------------------------------------------------------- */

  const latestPhoto = photos[0];

  return (
    <section className="ws-v2">
      <header className="wt-header">
        <div className="wt-header-main">
          <span className={`wt-pill ${isRunning ? "is-live" : ""}`}>
            <span className="wt-dot" />
            {isRunning ? "Live" : "Offline"}
          </span>
          <h2 className="wt-title">Webcam Studio</h2>
          <p className="wt-subtitle">{status}</p>
        </div>

        <div className="wt-header-actions">
          {!isRunning ? (
            <button
              type="button"
              className="wt-btn wt-btn-primary"
              onClick={() => void startCamera()}
            >
              <CameraIcon />
              Start Camera
            </button>
          ) : (
            <button type="button" className="wt-btn wt-btn-ghost" onClick={stopCamera}>
              <StopIcon />
              Stop Camera
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="wt-alert" role="alert">
          {error}
        </div>
      )}

      {toast && <div className="wt-toast">{toast}</div>}

      <div className="wt-layout">
        {/* ------------------------------- Stage ------------------------------ */}
        <div className="wt-main">
          <div
            className={`wt-stage ${isRecording ? "is-recording" : ""}`}
            ref={previewRef}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`wt-video ${isMirrored ? "is-mirrored" : ""}`}
            />

            {!isRunning && (
              <div className="wt-placeholder">
                <div className="wt-placeholder-icon">
                  <CameraIcon />
                </div>
                <h3>Your camera preview appears here</h3>
                <p>Click Start Camera and allow access to begin the test.</p>
                <button
                  type="button"
                  className="wt-btn wt-btn-primary"
                  onClick={() => void startCamera()}
                >
                  <CameraIcon />
                  Enable Camera
                </button>
              </div>
            )}

            {showGrid && <div className="wt-grid-overlay" aria-hidden="true" />}

            {isRunning && (
              <div className="wt-hud">
                <span className="wt-chip">
                  {videoInfo.width} × {videoInfo.height}
                </span>
                <span className="wt-chip">{actualFps} fps</span>
                {includeAudio && (
                  <span className="wt-chip wt-chip-audio">
                    <span
                      className="wt-audio-bar"
                      style={{ width: `${Math.max(6, audioLevel)}%` }}
                    />
                  </span>
                )}
              </div>
            )}

            {isRecording && (
              <div className="wt-rec">
                <span className="wt-rec-dot" />
                REC {formatClock(recordingSeconds)}
              </div>
            )}

            {countdownValue > 0 && (
              <div className="wt-countdown" key={countdownValue}>
                {countdownValue}
              </div>
            )}

            {isRunning && (
              <div className="wt-stage-tools">
                <button
                  type="button"
                  className="wt-icon-btn"
                  onClick={() => void toggleFullscreen()}
                  title="Fullscreen"
                  aria-label="Toggle fullscreen"
                  aria-pressed={isFullscreen}
                >
                  <FullscreenIcon />
                </button>
                <button
                  type="button"
                  className="wt-icon-btn"
                  onClick={() => void togglePictureInPicture()}
                  title="Picture in picture"
                  aria-label="Toggle picture in picture"
                >
                  <PipIcon />
                </button>
              </div>
            )}
          </div>

          <div className="wt-actions">
            <button
              type="button"
              className="wt-btn wt-btn-primary wt-btn-lg"
              onClick={handleCapture}
              disabled={!isRunning || countdownValue > 0}
            >
              <CameraIcon />
              {countdownValue > 0 ? "Capturing…" : "Capture Photo"}
            </button>

            {!isRecording ? (
              <button
                type="button"
                className="wt-btn wt-btn-record"
                onClick={startRecording}
                disabled={!isRunning}
              >
                <RecordIcon />
                Record Video
              </button>
            ) : (
              <button type="button" className="wt-btn wt-btn-stop" onClick={stopRecording}>
                <StopIcon />
                Stop ({formatClock(recordingSeconds)})
              </button>
            )}

            <button
              type="button"
              className="wt-btn wt-btn-ghost"
              onClick={() => latestPhoto && downloadPhoto(latestPhoto)}
              disabled={!latestPhoto}
            >
              <DownloadIcon />
              Save Latest
            </button>

            <button
              type="button"
              className="wt-btn wt-btn-ghost"
              onClick={clearPhotos}
              disabled={photos.length === 0}
            >
              <TrashIcon />
              Clear
            </button>
          </div>

          {/* ---------------------------- Gallery --------------------------- */}
          {photos.length > 0 && (
            <div className="wt-gallery">
              <div className="wt-section-head">
                <h3>
                  Captured photos <span className="wt-count">{photos.length}</span>
                </h3>
                <button type="button" className="wt-link" onClick={clearPhotos}>
                  Clear all
                </button>
              </div>

              <div className="wt-gallery-grid">
                {photos.map((photo) => (
                  <figure key={photo.id} className="wt-shot">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={photo.url}
                      alt={`Webcam capture from ${new Date(
                        photo.createdAt
                      ).toLocaleTimeString()}`}
                    />
                    <figcaption>
                      <span className="wt-shot-meta">
                        {photo.width}×{photo.height}
                      </span>
                      <div className="wt-shot-actions">
                        <button
                          type="button"
                          onClick={() => downloadPhoto(photo)}
                          title="Download"
                          aria-label="Download photo"
                        >
                          <DownloadIcon />
                        </button>
                        <button
                          type="button"
                          onClick={() => void copyPhoto(photo)}
                          title="Copy"
                          aria-label="Copy photo"
                        >
                          <CopyIcon />
                        </button>
                        <button
                          type="button"
                          onClick={() => void sharePhoto(photo)}
                          title="Share"
                          aria-label="Share photo"
                        >
                          <ShareIcon />
                        </button>
                        <button
                          type="button"
                          onClick={() => removePhoto(photo.id)}
                          title="Delete"
                          aria-label="Delete photo"
                        >
                          <TrashIcon />
                        </button>
                      </div>
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          )}

          {/* --------------------------- Recording -------------------------- */}
          {recordingUrl && (
            <div className="wt-recording">
              <div className="wt-section-head">
                <h3>Video recording</h3>
                <button type="button" className="wt-link" onClick={clearRecording}>
                  Discard
                </button>
              </div>

              <video
                className="wt-playback"
                src={recordingUrl}
                controls
                playsInline
              />

              <div className="wt-actions">
                <button
                  type="button"
                  className="wt-btn wt-btn-primary"
                  onClick={downloadRecording}
                >
                  <DownloadIcon />
                  Download Recording
                </button>
              </div>
            </div>
          )}
        </div>

        {/* ------------------------------- Panel ------------------------------ */}
        <aside className="wt-panel">
          <div className="wt-panel-section">
            <h4>Camera Settings</h4>

            <div className="wt-field">
              <span className="wt-field-label">Device</span>
              <div className="wt-select-wrap">
                <select
                  value={selectedDevice}
                  onChange={handleDeviceChange}
                  disabled={devices.length === 0}
                >
                  {devices.length === 0 ? (
                    <option value="">Start camera to detect devices</option>
                  ) : (
                    devices.map((device, index) => (
                      <option key={device.deviceId || index} value={device.deviceId}>
                        {device.label}
                      </option>
                    ))
                  )}
                </select>
                <span className="wt-select-arrow">
                  <ChevronDown />
                </span>
              </div>
            </div>

            <div className="wt-field">
              <span className="wt-field-label">Resolution</span>
              <div className="wt-select-wrap">
                <select value={resolution} onChange={handleResolutionChange}>
                  {RESOLUTIONS.map((option) => (
                    <option key={option.key} value={option.key}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <span className="wt-select-arrow">
                  <ChevronDown />
                </span>
              </div>
            </div>

            <div className="wt-field">
              <span className="wt-field-label">Frame Rate</span>
              <div className="wt-select-wrap">
                <select value={frameRate} onChange={handleFrameRateChange}>
                  {FRAME_RATES.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate} fps
                    </option>
                  ))}
                </select>
                <span className="wt-select-arrow">
                  <ChevronDown />
                </span>
              </div>
            </div>
          </div>

          <div className="wt-panel-section">
            <h4>Capture Options</h4>

            <div className="wt-field">
              <span className="wt-field-label">Self Timer</span>
              <div className="wt-select-wrap">
                <select
                  value={countdownSeconds}
                  onChange={(event) => setCountdownSeconds(Number(event.target.value))}
                >
                  {COUNTDOWNS.map((value) => (
                    <option key={value} value={value}>
                      {value === 0 ? "No timer" : `${value} seconds`}
                    </option>
                  ))}
                </select>
                <span className="wt-select-arrow">
                  <ChevronDown />
                </span>
              </div>
            </div>

            <div className="wt-switch-group">
              <label className="wt-switch">
                <input
                  type="checkbox"
                  checked={isMirrored}
                  onChange={(event) => setIsMirrored(event.target.checked)}
                />
                <span className="wt-switch-track" aria-hidden="true">
                  <span className="wt-switch-thumb" />
                </span>
                <span className="wt-switch-label">Mirror preview</span>
              </label>

              <label className="wt-switch">
                <input
                  type="checkbox"
                  checked={showGrid}
                  onChange={(event) => setShowGrid(event.target.checked)}
                />
                <span className="wt-switch-track" aria-hidden="true">
                  <span className="wt-switch-thumb" />
                </span>
                <span className="wt-switch-label">Rule-of-thirds grid</span>
              </label>

              <label className="wt-switch">
                <input
                  type="checkbox"
                  checked={includeAudio}
                  onChange={(event) => handleAudioToggle(event.target.checked)}
                />
                <span className="wt-switch-track" aria-hidden="true">
                  <span className="wt-switch-thumb" />
                </span>
                <span className="wt-switch-label">Record microphone audio</span>
              </label>
            </div>
          </div>

          {(zoomRange || torchSupported) && (
            <div className="wt-panel-section">
              <h4>Hardware Controls</h4>

              {zoomRange && (
                <div className="wt-range">
                  <div className="wt-range-head">
                    <span>Zoom</span>
                    <span className="wt-range-value">{zoom.toFixed(1)}×</span>
                  </div>
                  <input
                    type="range"
                    min={zoomRange.min}
                    max={zoomRange.max}
                    step={zoomRange.step}
                    value={zoom}
                    onChange={(event) => handleZoomChange(Number(event.target.value))}
                    aria-label="Camera zoom"
                  />
                </div>
              )}

              {torchSupported && (
                <label className="wt-switch">
                  <input
                    type="checkbox"
                    checked={torchOn}
                    onChange={() => void toggleTorch()}
                  />
                  <span className="wt-switch-track" aria-hidden="true">
                    <span className="wt-switch-thumb" />
                  </span>
                  <span className="wt-switch-label">Torch / Light</span>
                </label>
              )}
            </div>
          )}

          <div className="wt-panel-section wt-panel-meta">
            <h4>Session Data</h4>
            <dl>
              <div>
                <dt>Status</dt>
                <dd>{isRunning ? "Streaming" : "Idle"}</dd>
              </div>
              <div>
                <dt>Resolution</dt>
                <dd>
                  {videoInfo.width ? `${videoInfo.width}×${videoInfo.height}` : "—"}
                </dd>
              </div>
              <div>
                <dt>Live FPS</dt>
                <dd>{actualFps || "—"}</dd>
              </div>
              <div>
                <dt>Photos</dt>
                <dd>{photos.length}</dd>
              </div>
            </dl>
            <div className="wt-privacy">
              <ShieldIcon />
              <span>
                Everything runs locally in your browser. No frame, photo or
                recording is ever uploaded.
              </span>
            </div>
          </div>
        </aside>
      </div>

      <canvas ref={canvasRef} className="wt-hidden-canvas" />

      <div className="wt-tips">
        <h3>Webcam testing tips</h3>
        <ul>
          <li>Check that your face and surroundings look sharp and well lit.</li>
          <li>Switch between cameras if your computer has more than one.</li>
          <li>Move around to confirm the preview updates smoothly.</li>
          <li>Use the self timer to capture a hands-free photo.</li>
          <li>Record a short clip to verify both video and microphone quality.</li>
        </ul>
      </div>

      <style>{`
        .ws-v2 {
          --wt-accent: #ff5a1f;
          --wt-accent-strong: #e64a14;
          --wt-line: rgba(255, 255, 255, 0.09);
          --wt-line-strong: rgba(255, 255, 255, 0.16);
          --wt-text: #e9eef7;
          --wt-muted: #8b98ad;
          --wt-surface: rgba(255, 255, 255, 0.04);
          position: relative;
          width: 100%;
          padding: 24px;
          border-radius: 24px;
          border: 1px solid var(--wt-line);
          background:
            radial-gradient(900px 320px at 0% -20%, rgba(255, 90, 31, 0.15), transparent 62%),
            linear-gradient(180deg, #131a25 0%, #0c1017 100%);
          color: var(--wt-text);
          box-shadow: 0 30px 70px -40px #000;
          font-family: inherit;
          font-size: 14px;
          line-height: 1.5;
        }

        .ws-v2 *,
        .ws-v2 *::before,
        .ws-v2 *::after {
          box-sizing: border-box;
        }

        /* Header ------------------------------------------------------- */

        .ws-v2 .wt-header {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 16px;
          flex-wrap: wrap;
          margin-bottom: 24px;
        }

        .ws-v2 .wt-title {
          margin: 8px 0 4px;
          font-size: 22px;
          font-weight: 750;
          letter-spacing: -0.02em;
        }

        .ws-v2 .wt-subtitle {
          margin: 0;
          color: var(--wt-muted);
          font-size: 13.5px;
        }

        .ws-v2 .wt-pill {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 5px 12px;
          border-radius: 999px;
          border: 1px solid var(--wt-line);
          background: rgba(255, 255, 255, 0.05);
          font-size: 11px;
          font-weight: 750;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: var(--wt-muted);
        }

        .ws-v2 .wt-pill.is-live {
          color: #7ff0b0;
          border-color: rgba(46, 213, 115, 0.35);
          background: rgba(46, 213, 115, 0.12);
        }

        .ws-v2 .wt-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: currentColor;
        }

        .ws-v2 .wt-pill.is-live .wt-dot {
          animation: wt-pulse 1.8s infinite;
        }

        @keyframes wt-pulse {
          0% { box-shadow: 0 0 0 0 rgba(46, 213, 115, 0.55); }
          70% { box-shadow: 0 0 0 8px rgba(46, 213, 115, 0); }
          100% { box-shadow: 0 0 0 0 rgba(46, 213, 115, 0); }
        }

        /* Alerts ------------------------------------------------------- */

        .ws-v2 .wt-alert {
          margin-bottom: 18px;
          padding: 14px 16px;
          border-radius: 12px;
          border: 1px solid rgba(255, 99, 99, 0.35);
          background: rgba(255, 70, 70, 0.12);
          color: #ffb4b4;
          font-size: 13.5px;
          line-height: 1.5;
        }

        .ws-v2 .wt-toast {
          position: absolute;
          top: 20px;
          right: 20px;
          z-index: 20;
          padding: 10px 16px;
          border-radius: 12px;
          border: 1px solid rgba(255, 90, 31, 0.45);
          background: rgba(255, 90, 31, 0.16);
          color: #ffcbb4;
          font-size: 13px;
          font-weight: 600;
          backdrop-filter: blur(8px);
          animation: wt-toast-in 0.25s ease;
          box-shadow: 0 10px 30px -10px rgba(0,0,0,0.5);
        }

        @keyframes wt-toast-in {
          from { opacity: 0; transform: translateY(-8px); }
        }

        /* Layout ------------------------------------------------------- */

        .ws-v2 .wt-layout {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 360px;
          gap: 24px;
          align-items: start;
        }

        .ws-v2 .wt-main {
          min-width: 0;
        }

        /* Stage -------------------------------------------------------- */

        .ws-v2 .wt-stage {
          position: relative;
          width: 100%;
          aspect-ratio: 16 / 9;
          border-radius: 18px;
          overflow: hidden;
          border: 1px solid var(--wt-line);
          background: radial-gradient(circle at 50% 40%, #16202e 0%, #080b11 100%);
          transition: box-shadow 0.25s ease, border-color 0.25s ease;
        }

        .ws-v2 .wt-stage.is-recording {
          border-color: rgba(255, 90, 31, 0.55);
          box-shadow: 0 0 0 1px rgba(255, 90, 31, 0.25),
            0 0 40px -10px rgba(255, 90, 31, 0.5);
        }

        .ws-v2 .wt-stage:fullscreen {
          border-radius: 0;
          aspect-ratio: auto;
          height: 100vh;
          background: #000;
        }

        .ws-v2 .wt-video {
          display: block;
          width: 100%;
          height: 100%;
          object-fit: contain;
          background: #06090e;
        }

        .ws-v2 .wt-video.is-mirrored {
          transform: scaleX(-1);
        }

        .ws-v2 .wt-placeholder {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 12px;
          padding: 24px;
          text-align: center;
          background: radial-gradient(circle at 50% 35%, #172130 0%, #080b11 100%);
        }

        .ws-v2 .wt-placeholder-icon {
          display: grid;
          place-items: center;
          width: 64px;
          height: 64px;
          margin-bottom: 4px;
          border-radius: 18px;
          color: var(--wt-accent);
          background: rgba(255, 90, 31, 0.12);
          border: 1px solid rgba(255, 90, 31, 0.3);
        }

        .ws-v2 .wt-placeholder-icon svg {
          width: 28px;
          height: 28px;
        }

        .ws-v2 .wt-placeholder h3 {
          margin: 0;
          font-size: 17px;
          font-weight: 700;
        }

        .ws-v2 .wt-placeholder p {
          margin: 0 0 8px;
          max-width: 320px;
          color: var(--wt-muted);
          font-size: 13.5px;
        }

        .ws-v2 .wt-grid-overlay {
          position: absolute;
          inset: 0;
          pointer-events: none;
          background-image: linear-gradient(
              to right,
              rgba(255, 255, 255, 0.2) 1px,
              transparent 1px
            ),
            linear-gradient(
              to bottom,
              rgba(255, 255, 255, 0.2) 1px,
              transparent 1px
            );
          background-size: 33.3333% 33.3333%;
          background-position: -1px -1px;
        }

        .ws-v2 .wt-hud {
          position: absolute;
          left: 14px;
          bottom: 14px;
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
          pointer-events: none;
        }

        .ws-v2 .wt-chip {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 10px;
          border-radius: 8px;
          border: 1px solid rgba(255, 255, 255, 0.14);
          background: rgba(8, 12, 18, 0.75);
          backdrop-filter: blur(8px);
          color: #cfd8e6;
          font-size: 11.5px;
          font-weight: 650;
          font-variant-numeric: tabular-nums;
        }

        .ws-v2 .wt-chip-audio {
          width: 80px;
          padding: 5px 8px;
        }

        .ws-v2 .wt-audio-bar {
          display: block;
          height: 6px;
          border-radius: 4px;
          background: linear-gradient(90deg, #2ed573, #ffd166 70%, #ff5a1f);
          transition: width 0.08s linear;
        }

        .ws-v2 .wt-rec {
          position: absolute;
          top: 14px;
          left: 14px;
          display: inline-flex;
          align-items: center;
          gap: 8px;
          padding: 6px 12px;
          border-radius: 999px;
          background: rgba(230, 74, 20, 0.92);
          color: #fff;
          font-size: 11.5px;
          font-weight: 750;
          letter-spacing: 0.04em;
          font-variant-numeric: tabular-nums;
          box-shadow: 0 4px 12px rgba(230, 74, 20, 0.4);
        }

        .ws-v2 .wt-rec-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #fff;
          animation: wt-blink 1s steps(2, start) infinite;
        }

        @keyframes wt-blink {
          to { opacity: 0.15; }
        }

        .ws-v2 .wt-countdown {
          position: absolute;
          inset: 0;
          display: grid;
          place-items: center;
          font-size: clamp(64px, 14vw, 140px);
          font-weight: 800;
          color: #fff;
          text-shadow: 0 12px 40px rgba(0, 0, 0, 0.6);
          background: rgba(6, 9, 14, 0.35);
          animation: wt-pop 0.9s ease;
        }

        @keyframes wt-pop {
          0% { opacity: 0; transform: scale(0.7); }
          40% { opacity: 1; transform: scale(1); }
          100% { opacity: 0.9; transform: scale(1); }
        }

        .ws-v2 .wt-stage-tools {
          position: absolute;
          top: 14px;
          right: 14px;
          display: flex;
          gap: 8px;
        }

        .ws-v2 .wt-icon-btn {
          display: grid;
          place-items: center;
          width: 36px;
          height: 36px;
          border-radius: 10px;
          border: 1px solid rgba(255, 255, 255, 0.16);
          background: rgba(8, 12, 18, 0.66);
          color: #dbe3ef;
          cursor: pointer;
          backdrop-filter: blur(8px);
          transition: 0.18s ease;
        }

        .ws-v2 .wt-icon-btn:hover {
          background: rgba(255, 90, 31, 0.85);
          border-color: transparent;
          color: #fff;
        }

        .ws-v2 .wt-icon-btn svg {
          width: 16px;
          height: 16px;
        }

        /* Buttons ------------------------------------------------------ */

        .ws-v2 .wt-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
          margin-top: 18px;
        }

        .ws-v2 .wt-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          min-height: 44px;
          padding: 0 18px;
          border-radius: 12px;
          border: 1px solid transparent;
          font: inherit;
          font-size: 14px;
          font-weight: 650;
          white-space: nowrap;
          cursor: pointer;
          transition: transform 0.16s ease, background 0.16s ease,
            filter 0.16s ease, border-color 0.16s ease;
        }

        .ws-v2 .wt-btn svg {
          width: 18px;
          height: 18px;
          flex: none;
        }

        .ws-v2 .wt-btn-lg {
          min-height: 48px;
          padding: 0 24px;
          font-size: 14.5px;
        }

        .ws-v2 .wt-btn-primary {
          background: linear-gradient(180deg, #ff6a33 0%, #e64a14 100%);
          color: #fff;
          box-shadow: 0 10px 24px -12px rgba(255, 90, 31, 0.95);
        }

        .ws-v2 .wt-btn-primary:hover:not(:disabled) {
          filter: brightness(1.08);
          transform: translateY(-1px);
        }

        .ws-v2 .wt-btn-ghost {
          background: rgba(255, 255, 255, 0.05);
          border-color: var(--wt-line);
          color: var(--wt-text);
        }

        .ws-v2 .wt-btn-ghost:hover:not(:disabled) {
          background: rgba(255, 255, 255, 0.1);
          border-color: var(--wt-line-strong);
        }

        .ws-v2 .wt-btn-record {
          background: rgba(255, 90, 31, 0.14);
          border-color: rgba(255, 90, 31, 0.45);
          color: #ffb18f;
        }

        .ws-v2 .wt-btn-record:hover:not(:disabled) {
          background: rgba(255, 90, 31, 0.24);
        }

        .ws-v2 .wt-btn-stop {
          background: #e64a14;
          color: #fff;
        }

        .ws-v2 .wt-btn-stop:hover {
          background: #d24210;
        }

        .ws-v2 .wt-btn:disabled {
          opacity: 0.38;
          cursor: not-allowed;
          transform: none;
          filter: none;
        }

        .ws-v2 .wt-link {
          border: 0;
          background: none;
          padding: 0;
          color: var(--wt-accent);
          font: inherit;
          font-size: 13px;
          font-weight: 650;
          cursor: pointer;
        }

        .ws-v2 .wt-link:hover {
          color: var(--wt-accent-strong);
          text-decoration: underline;
        }

        /* Panel -------------------------------------------------------- */

        .ws-v2 .wt-panel {
          display: flex;
          flex-direction: column;
          gap: 0;
          border-radius: 18px;
          border: 1px solid var(--wt-line);
          background: linear-gradient(
            180deg,
            rgba(255, 255, 255, 0.05) 0%,
            rgba(255, 255, 255, 0.02) 100%
          );
          overflow: hidden;
        }

        .ws-v2 .wt-panel-section {
          padding: 20px;
        }

        .ws-v2 .wt-panel-section + .wt-panel-section {
          border-top: 1px solid var(--wt-line);
        }

        .ws-v2 .wt-panel h4 {
          margin: 0 0 16px;
          font-size: 11.5px;
          font-weight: 750;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--wt-muted);
        }

        .ws-v2 .wt-field {
          display: flex;
          flex-direction: column;
          gap: 6px;
          margin-bottom: 16px;
          width: 100%;
        }

        .ws-v2 .wt-field:last-child {
          margin-bottom: 0;
        }

        .ws-v2 .wt-field-label {
          font-size: 13px;
          font-weight: 550;
          color: #c3cddb;
        }

        .ws-v2 .wt-select-wrap {
          position: relative;
          display: flex;
          align-items: center;
          width: 100%;
        }

        .ws-v2 .wt-field select {
          appearance: none;
          -webkit-appearance: none;
          width: 100%;
          height: 42px;
          padding: 0 36px 0 12px;
          border-radius: 10px;
          border: 1px solid var(--wt-line-strong);
          background: #10161f;
          color: var(--wt-text);
          font: inherit;
          font-size: 13.5px;
          cursor: pointer;
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }

        .ws-v2 .wt-field select:focus {
          outline: none;
          border-color: var(--wt-accent);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.22);
        }

        .ws-v2 .wt-field select:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .ws-v2 .wt-select-arrow {
          position: absolute;
          right: 12px;
          width: 16px;
          height: 16px;
          color: var(--wt-muted);
          pointer-events: none;
        }

        .ws-v2 .wt-switch-group {
          display: flex;
          flex-direction: column;
          gap: 12px;
          margin-top: 8px;
        }

        .ws-v2 .wt-switch {
          display: flex;
          align-items: center;
          gap: 12px;
          min-height: 32px;
          cursor: pointer;
          font-size: 13.5px;
          font-weight: 500;
          color: #c3cddb;
          user-select: none;
        }

        .ws-v2 .wt-switch.is-disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .ws-v2 .wt-switch input {
          position: absolute;
          width: 1px;
          height: 1px;
          opacity: 0;
          pointer-events: none;
        }

        .ws-v2 .wt-switch-track {
          position: relative;
          width: 40px;
          height: 24px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.16);
          transition: background 0.2s ease;
          flex: none;
        }

        .ws-v2 .wt-switch-thumb {
          position: absolute;
          top: 3px;
          left: 3px;
          width: 18px;
          height: 18px;
          border-radius: 50%;
          background: #fff;
          transition: transform 0.2s cubic-bezier(0.4, 0, 0.2, 1);
          box-shadow: 0 2px 4px rgba(0,0,0,0.2);
        }

        .ws-v2 .wt-switch input:checked + .wt-switch-track {
          background: linear-gradient(180deg, #ff6a33, #e64a14);
        }

        .ws-v2 .wt-switch input:checked + .wt-switch-track .wt-switch-thumb {
          transform: translateX(16px);
        }

        .ws-v2 .wt-switch input:focus-visible + .wt-switch-track {
          outline: 2px solid var(--wt-accent);
          outline-offset: 3px;
        }

        .ws-v2 .wt-range {
          margin-bottom: 16px;
        }

        .ws-v2 .wt-range-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 8px;
          font-size: 13px;
          font-weight: 550;
          color: #c3cddb;
        }

        .ws-v2 .wt-range-value {
          font-variant-numeric: tabular-nums;
          color: var(--wt-accent);
          font-weight: 650;
        }

        .ws-v2 .wt-range input[type="range"] {
          width: 100%;
          accent-color: var(--wt-accent);
          cursor: pointer;
        }

        .ws-v2 .wt-panel-meta dl {
          display: grid;
          gap: 10px;
          margin: 0;
          font-size: 13px;
        }

        .ws-v2 .wt-panel-meta dl > div {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          align-items: center;
        }

        .ws-v2 .wt-panel-meta dt {
          color: var(--wt-muted);
        }

        .ws-v2 .wt-panel-meta dd {
          margin: 0;
          font-weight: 650;
          font-variant-numeric: tabular-nums;
          color: #fff;
        }

        .ws-v2 .wt-privacy {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          margin: 20px 0 0;
          padding: 12px;
          border-radius: 12px;
          border: 1px solid rgba(46, 213, 115, 0.22);
          background: rgba(46, 213, 115, 0.08);
          color: #9fd9b6;
          font-size: 12px;
          line-height: 1.5;
        }

        .ws-v2 .wt-privacy svg {
          width: 18px;
          height: 18px;
          flex: none;
          color: #2ed573;
        }

        /* Gallery ------------------------------------------------------ */

        .ws-v2 .wt-section-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 16px;
        }

        .ws-v2 .wt-section-head h3 {
          margin: 0;
          font-size: 15px;
          font-weight: 700;
          display: flex;
          align-items: center;
        }

        .ws-v2 .wt-count {
          display: inline-grid;
          place-items: center;
          min-width: 22px;
          height: 22px;
          margin-left: 8px;
          padding: 0 8px;
          border-radius: 999px;
          background: rgba(255, 90, 31, 0.18);
          color: var(--wt-accent);
          font-size: 11.5px;
          font-weight: 750;
        }

        .ws-v2 .wt-gallery,
        .ws-v2 .wt-recording {
          margin-top: 24px;
          padding-top: 24px;
          border-top: 1px solid var(--wt-line);
        }

        .ws-v2 .wt-gallery-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
          gap: 16px;
        }

        .ws-v2 .wt-shot {
          margin: 0;
          overflow: hidden;
          border-radius: 14px;
          border: 1px solid var(--wt-line);
          background: rgba(255, 255, 255, 0.03);
        }

        .ws-v2 .wt-shot img {
          display: block;
          width: 100%;
          aspect-ratio: 4 / 3;
          object-fit: cover;
        }

        .ws-v2 .wt-shot figcaption {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 8px 10px;
          border-top: 1px solid var(--wt-line);
          background: rgba(0,0,0,0.2);
        }

        .ws-v2 .wt-shot-meta {
          font-size: 11.5px;
          color: var(--wt-muted);
          font-variant-numeric: tabular-nums;
        }

        .ws-v2 .wt-shot-actions {
          display: flex;
          gap: 4px;
        }

        .ws-v2 .wt-shot-actions button {
          display: grid;
          place-items: center;
          width: 28px;
          height: 28px;
          border: 0;
          border-radius: 8px;
          background: transparent;
          color: var(--wt-muted);
          cursor: pointer;
          transition: 0.16s ease;
        }

        .ws-v2 .wt-shot-actions button:hover {
          background: rgba(255, 90, 31, 0.18);
          color: var(--wt-accent);
        }

        .ws-v2 .wt-shot-actions svg {
          width: 15px;
          height: 15px;
        }

        .ws-v2 .wt-playback {
          display: block;
          width: 100%;
          max-width: 600px;
          border-radius: 12px;
          border: 1px solid var(--wt-line);
          background: #06090e;
        }

        /* Tips --------------------------------------------------------- */

        .ws-v2 .wt-tips {
          margin-top: 24px;
          padding: 20px;
          border-radius: 16px;
          border: 1px solid var(--wt-line);
          background: rgba(255, 255, 255, 0.025);
        }

        .ws-v2 .wt-tips h3 {
          margin: 0 0 12px;
          font-size: 14px;
          font-weight: 700;
          letter-spacing: 0.02em;
        }

        .ws-v2 .wt-tips ul {
          margin: 0;
          padding-left: 20px;
          color: var(--wt-muted);
          font-size: 13px;
          line-height: 1.8;
        }

        .ws-v2 .wt-hidden-canvas {
          display: none;
        }

        /* Responsive --------------------------------------------------- */

        @media (max-width: 960px) {
          .ws-v2 .wt-layout {
            grid-template-columns: minmax(0, 1fr);
          }

          .ws-v2 .wt-panel {
            order: 2;
            display: grid;
            grid-template-columns: 1fr 1fr;
          }
          
          .ws-v2 .wt-panel-section + .wt-panel-section {
            border-top: 0;
            border-left: 1px solid var(--wt-line);
          }

          .ws-v2 .wt-panel-meta {
            grid-column: 1 / -1;
            border-left: 0 !important;
            border-top: 1px solid var(--wt-line);
          }
        }

        @media (max-width: 640px) {
          .ws-v2 {
            padding: 16px;
            border-radius: 20px;
          }

          .ws-v2 .wt-title {
            font-size: 20px;
          }

          .ws-v2 .wt-header-actions,
          .ws-v2 .wt-header-actions .wt-btn {
            width: 100%;
          }

          .ws-v2 .wt-actions .wt-btn {
            flex: 1 1 100%;
          }

          .ws-v2 .wt-stage-tools {
            top: 10px;
            right: 10px;
          }

          .ws-v2 .wt-hud {
            left: 10px;
            bottom: 10px;
          }

          .ws-v2 .wt-panel {
            display: flex;
          }

          .ws-v2 .wt-panel-section + .wt-panel-section {
            border-left: 0;
            border-top: 1px solid var(--wt-line);
          }

          .ws-v2 .wt-gallery-grid {
            grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
          }
        }
      `}</style>
    </section>
  );
}