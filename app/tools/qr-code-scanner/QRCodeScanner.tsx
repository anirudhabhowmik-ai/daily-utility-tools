"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrowserQRCodeReader } from "@zxing/browser";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type ScanRecord = {
  id: string;
  text: string;
  date: string;
  pinned?: boolean;
};

type CameraDevice = {
  deviceId: string;
  label: string;
};

type Settings = {
  sound: boolean;
  vibrate: boolean;
  continuous: boolean;
};

type ParsedField = {
  label: string;
  value: string;
  secret?: boolean;
};

type ParsedContent = {
  type: string;
  icon: string;
  fields: ParsedField[];
  action?: { label: string; href: string };
};

type Toast = { id: number; text: string; kind: "ok" | "error" | "info" };

type ConfirmState =
  | { kind: "open"; url: string }
  | { kind: "clear" }
  | null;

type ScannerControls = { stop: () => void };

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const HISTORY_KEY = "toolsab-qr-scanner-history-v1";
const SETTINGS_KEY = "toolsab-qr-scanner-settings-v1";
const MAX_HISTORY = 100;
const MAX_FILE_SIZE = 15 * 1024 * 1024;
const DUPLICATE_WINDOW_MS = 2500;

const DEFAULT_SETTINGS: Settings = {
  sound: true,
  vibrate: true,
  continuous: false,
};

const SHORTENERS = [
  "bit.ly",
  "tinyurl.com",
  "t.co",
  "goo.gl",
  "ow.ly",
  "is.gd",
  "buff.ly",
  "rebrand.ly",
  "cutt.ly",
  "shorturl.at",
];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function isWebUrl(value: string) {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function analyzeUrl(value: string) {
  const warnings: string[] = [];
  let host = "";
  try {
    const url = new URL(value.trim());
    host = url.hostname;
    const lowerHost = host.toLowerCase();

    if (url.protocol !== "https:") {
      warnings.push("Uses an unencrypted connection (http).");
    }
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) {
      warnings.push("Points to a raw IP address instead of a domain name.");
    }
    if (lowerHost.split(".").some((part) => part.startsWith("xn--"))) {
      warnings.push("Contains lookalike (punycode) characters in the domain.");
    }
    if (url.username || url.password) {
      warnings.push("Contains login details before the domain, a common trick.");
    }
    if (SHORTENERS.some((s) => lowerHost === s || lowerHost.endsWith("." + s))) {
      warnings.push("Link shortener: the final destination is hidden.");
    }
    if (value.length > 250) {
      warnings.push("Unusually long URL.");
    }
  } catch {
    warnings.push("Could not read this URL.");
  }
  return { host, warnings };
}

function parseWifi(text: string) {
  const body = text.slice(5);
  const parts: string[] = [];
  let current = "";
  let escaped = false;

  for (const ch of body) {
    if (escaped) {
      current += ch;
      escaped = false;
    } else if (ch === "\\") {
      escaped = true;
    } else if (ch === ";") {
      parts.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  if (current) parts.push(current);

  const out: Record<string, string> = {};
  for (const part of parts) {
    const idx = part.indexOf(":");
    if (idx > 0) out[part.slice(0, idx).toUpperCase()] = part.slice(idx + 1);
  }
  return out;
}

function parseVCard(text: string) {
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const idx = rawLine.indexOf(":");
    if (idx < 1) continue;
    const key = rawLine.slice(0, idx).split(";")[0].toUpperCase();
    const val = rawLine.slice(idx + 1).trim();
    if (val && !out[key]) out[key] = val;
  }
  return out;
}

function parseContent(value: string): ParsedContent {
  const text = value.trim();

  if (isWebUrl(text)) {
    const { host } = analyzeUrl(text);
    let path = "";
    try {
      const url = new URL(text);
      path = url.pathname + url.search + url.hash;
    } catch {
      /* ignore */
    }
    const fields: ParsedField[] = [{ label: "Website", value: host }];
    if (path && path !== "/") fields.push({ label: "Path", value: path });
    return { type: "Website URL", icon: "🔗", fields };
  }

  if (/^mailto:/i.test(text)) {
    const rest = text.slice(7);
    const [address, query = ""] = rest.split("?");
    const params = new URLSearchParams(query);
    const fields: ParsedField[] = [
      { label: "Email", value: decodeURIComponent(address || "") },
    ];
    const subject = params.get("subject");
    const body = params.get("body");
    if (subject) fields.push({ label: "Subject", value: subject });
    if (body) fields.push({ label: "Message", value: body });
    return {
      type: "Email address",
      icon: "✉",
      fields,
      action: { label: "Compose email", href: text },
    };
  }

  if (/^tel:/i.test(text)) {
    const number = text.slice(4);
    return {
      type: "Phone number",
      icon: "☏",
      fields: [{ label: "Number", value: number }],
      action: { label: "Call number", href: `tel:${number.replace(/[^\d+]/g, "")}` },
    };
  }

  if (/^smsto:/i.test(text) || /^sms:/i.test(text)) {
    let number = "";
    let body = "";
    if (/^smsto:/i.test(text)) {
      const rest = text.slice(6);
      const idx = rest.indexOf(":");
      number = idx === -1 ? rest : rest.slice(0, idx);
      body = idx === -1 ? "" : rest.slice(idx + 1);
    } else {
      const rest = text.slice(4);
      const [num, query = ""] = rest.split("?");
      number = num;
      body = new URLSearchParams(query).get("body") || "";
    }
    const cleanNumber = number.replace(/[^\d+]/g, "");
    const fields: ParsedField[] = [{ label: "Number", value: number }];
    if (body) fields.push({ label: "Message", value: body });
    return {
      type: "SMS message",
      icon: "💬",
      fields,
      action: {
        label: "Open messages",
        href: `sms:${cleanNumber}${body ? `?body=${encodeURIComponent(body)}` : ""}`,
      },
    };
  }

  if (/^WIFI:/i.test(text)) {
    const w = parseWifi(text);
    const fields: ParsedField[] = [
      { label: "Network", value: w.S || "Unknown" },
      { label: "Security", value: w.T && w.T !== "nopass" ? w.T : "None" },
    ];
    if (w.P) fields.push({ label: "Password", value: w.P, secret: true });
    if (w.H) fields.push({ label: "Hidden", value: w.H === "true" ? "Yes" : "No" });
    return { type: "Wi-Fi network", icon: "📶", fields };
  }

  if (/^BEGIN:VCARD/i.test(text)) {
    const v = parseVCard(text);
    const fields: ParsedField[] = [];
    if (v.FN) fields.push({ label: "Name", value: v.FN });
    if (v.ORG) fields.push({ label: "Organization", value: v.ORG.replace(/;/g, " ") });
    if (v.TEL) fields.push({ label: "Phone", value: v.TEL });
    if (v.EMAIL) fields.push({ label: "Email", value: v.EMAIL });
    if (v.URL) fields.push({ label: "Website", value: v.URL });
    return { type: "Contact card", icon: "👤", fields };
  }

  if (/^geo:/i.test(text)) {
    const [lat, lng] = text.slice(4).split("?")[0].split(",");
    const latNum = Number(lat);
    const lngNum = Number(lng);
    const valid = Number.isFinite(latNum) && Number.isFinite(lngNum);
    return {
      type: "Location",
      icon: "📍",
      fields: [
        { label: "Latitude", value: lat || "" },
        { label: "Longitude", value: lng || "" },
      ],
      action: valid
        ? {
            label: "View on map",
            href: `https://www.google.com/maps?q=${latNum},${lngNum}`,
          }
        : undefined,
    };
  }

  return { type: "Plain text", icon: "𝐓", fields: [] };
}

function getResultType(value: string) {
  return parseContent(value).type;
}

function downloadFile(name: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function csvEscape(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

function playBeep() {
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.18);
    osc.onended = () => {
      ctx.close().catch(() => undefined);
    };
  } catch {
    /* sound is optional */
  }
}

function isValidRecord(item: unknown): item is ScanRecord {
  if (!item || typeof item !== "object") return false;
  const r = item as Record<string, unknown>;
  return (
    typeof r.id === "string" &&
    typeof r.text === "string" &&
    typeof r.date === "string"
  );
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function QRScanner() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<ScannerControls | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resultPanelRef = useRef<HTMLElement>(null);
  const handledResultRef = useRef(false);
  const startingRef = useRef(false);
  const lastScanRef = useRef<{ text: string; at: number }>({ text: "", at: 0 });
  const previewUrlRef = useRef("");
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS);

  const [mode, setMode] = useState<"camera" | "upload">("camera");
  const [isScanning, setIsScanning] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isDecoding, setIsDecoding] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [toast, setToast] = useState<Toast | null>(null);
  const [result, setResult] = useState("");
  const [showSecrets, setShowSecrets] = useState(false);
  const [history, setHistory] = useState<ScanRecord[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [cameras, setCameras] = useState<CameraDevice[]>([]);
  const [selectedCamera, setSelectedCamera] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "pinned">("all");
  const [confirm, setConfirm] = useState<ConfirmState>(null);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  /* ---------------------------- Toasts ---------------------------- */

  const showToast = useCallback((text: string, kind: Toast["kind"] = "ok") => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ id: Date.now(), text, kind });
    toastTimerRef.current = setTimeout(() => setToast(null), 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  /* ------------------------ Load / save data ----------------------- */

  useEffect(() => {
    try {
      const saved = localStorage.getItem(HISTORY_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setHistory(parsed.filter(isValidRecord));
      }
    } catch {
      /* ignore invalid local history */
    }
    try {
      const saved = localStorage.getItem(SETTINGS_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          setSettings({ ...DEFAULT_SETTINGS, ...parsed });
        }
      }
    } catch {
      /* ignore invalid settings */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch {
      /* storage unavailable: scans stay visible this session */
    }
  }, [history, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  }, [settings, hydrated]);

  /* --------------------------- Camera ----------------------------- */

  const stopCamera = useCallback(() => {
    try {
      controlsRef.current?.stop();
    } catch {
      /* camera may already be stopped */
    }
    controlsRef.current = null;

    try {
      const stream = videoRef.current?.srcObject as MediaStream | null;
      stream?.getTracks().forEach((track) => track.stop());
      if (videoRef.current) videoRef.current.srcObject = null;
    } catch {
      /* ignore */
    }

    trackRef.current = null;
    setIsScanning(false);
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  useEffect(() => {
    return () => {
      try {
        controlsRef.current?.stop();
        const stream = videoRef.current?.srcObject as MediaStream | null;
        stream?.getTracks().forEach((track) => track.stop());
      } catch {
        /* ignore cleanup errors */
      }
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  const saveResult = useCallback((value: string) => {
    const cleanValue = value.trim();
    if (!cleanValue) return;

    setResult(cleanValue);
    setShowSecrets(false);

    setHistory((current) => {
      const existing = current.find((item) => item.text === cleanValue);
      const record: ScanRecord = {
        id:
          existing?.id ??
          `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        text: cleanValue,
        date: new Date().toISOString(),
        pinned: existing?.pinned,
      };

      const next = [record, ...current.filter((item) => item.text !== cleanValue)];

      while (next.length > MAX_HISTORY) {
        let removeAt = -1;
        for (let i = next.length - 1; i >= 0; i--) {
          if (!next[i].pinned) {
            removeAt = i;
            break;
          }
        }
        if (removeAt === -1) break;
        next.splice(removeAt, 1);
      }
      return next;
    });
  }, []);

  const feedback = useCallback(() => {
    const s = settingsRef.current;
    if (s.sound) playBeep();
    if (s.vibrate && typeof navigator.vibrate === "function") {
      navigator.vibrate(60);
    }
  }, []);

  const handleDecoded = useCallback(
    (text: string) => {
      const now = Date.now();

      if (settingsRef.current.continuous) {
        const last = lastScanRef.current;
        if (last.text === text && now - last.at < DUPLICATE_WINDOW_MS) return;
      } else {
        if (handledResultRef.current) return;
        handledResultRef.current = true;
      }

      lastScanRef.current = { text, at: now };
      feedback();
      saveResult(text);
      showToast("QR code scanned.", "ok");

      if (!settingsRef.current.continuous) stopCamera();
    },
    [feedback, saveResult, showToast, stopCamera]
  );

  const startCamera = useCallback(
    async (deviceOverride?: string) => {
      if (startingRef.current) return;

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          "This browser can't access the camera. Upload a QR code image instead."
        );
        return;
      }

      startingRef.current = true;
      stopCamera();
      setCameraError("");
      setIsStarting(true);
      handledResultRef.current = false;

      const deviceId =
        (deviceOverride !== undefined ? deviceOverride : selectedCamera) ||
        undefined;

      try {
        if (!videoRef.current) {
          throw new Error("Camera preview isn't ready. Please try again.");
        }

        const reader = new BrowserQRCodeReader(undefined, {
          delayBetweenScanAttempts: 80,
        });

        const controls = await reader.decodeFromVideoDevice(
          deviceId,
          videoRef.current,
          (decoded) => {
            if (decoded) handleDecoded(decoded.getText());
          }
        );

        controlsRef.current = controls;
        setIsScanning(true);

        // Read the active track after permission is granted so labels are available.
        const stream = videoRef.current?.srcObject as MediaStream | null;
        const track = stream?.getVideoTracks()[0] ?? null;
        trackRef.current = track;

        if (track) {
          const caps = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & {
            torch?: boolean;
          };
          setTorchSupported(Boolean(caps.torch));
          const activeId = track.getSettings().deviceId;
          if (activeId) setSelectedCamera(activeId);
        }

        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const videoDevices = devices
            .filter((device) => device.kind === "videoinput")
            .map((device, index) => ({
              deviceId: device.deviceId,
              label: device.label || `Camera ${index + 1}`,
            }));
          setCameras(videoDevices);
        } catch {
          /* device list is optional */
        }
      } catch (error) {
        const err = error as Error;
        stopCamera();

        if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
          setCameraError(
            "Camera permission was denied. Allow camera access in your browser settings, then try again."
          );
        } else if (err.name === "NotFoundError" || err.name === "DevicesNotFoundError") {
          setCameraError(
            "No camera was found on this device. Upload a QR code image instead."
          );
        } else if (err.name === "NotReadableError") {
          setCameraError(
            "The camera is in use by another app. Close it and try again."
          );
        } else if (err.name === "OverconstrainedError") {
          setSelectedCamera("");
          setCameraError("That camera isn't available anymore. Press Start camera to try again.");
        } else {
          setCameraError(err.message || "Unable to start the camera. Please try again.");
        }
      } finally {
        startingRef.current = false;
        setIsStarting(false);
      }
    },
    [handleDecoded, selectedCamera, stopCamera]
  );

  const handleCameraChange = (deviceId: string) => {
    setSelectedCamera(deviceId);
    if (isScanning) startCamera(deviceId);
  };

  const cycleCamera = () => {
    if (cameras.length < 2) return;
    const index = cameras.findIndex((c) => c.deviceId === selectedCamera);
    const next = cameras[(index + 1) % cameras.length];
    handleCameraChange(next.deviceId);
  };

  const toggleTorch = async () => {
    const track = trackRef.current;
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      showToast("Flashlight isn't available on this camera.", "error");
    }
  };

  /* ---------------------------- Upload ---------------------------- */

  const scanUploadedFile = useCallback(
    async (file?: File | null) => {
      if (!file) return;

      setUploadError("");

      if (!file.type.startsWith("image/")) {
        setUploadError("That file isn't an image. Choose a PNG, JPG, WebP, GIF or BMP.");
        return;
      }

      if (file.size > MAX_FILE_SIZE) {
        setUploadError("This image is larger than 15 MB. Choose a smaller one.");
        return;
      }

      stopCamera();
      setResult("");
      setCameraError("");
      setIsDecoding(true);

      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      const objectUrl = URL.createObjectURL(file);
      previewUrlRef.current = objectUrl;
      setPreviewUrl(objectUrl);

      try {
        const reader = new BrowserQRCodeReader();
        const decoded = await reader.decodeFromImageUrl(objectUrl);
        feedback();
        saveResult(decoded.getText());
        showToast("QR code scanned.", "ok");
      } catch {
        setUploadError(
          "No QR code found. Try a sharper image with the whole code visible."
        );
      } finally {
        setIsDecoding(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    },
    [feedback, saveResult, showToast, stopCamera]
  );

  // Paste an image from the clipboard (Ctrl/Cmd + V).
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            setMode("upload");
            scanUploadedFile(file);
            return;
          }
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [scanUploadedFile]);

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setIsDragging(false);
    scanUploadedFile(event.dataTransfer.files?.[0]);
  };

  /* ---------------------------- Actions --------------------------- */

  const copyText = async (value: string, label = "Copied to clipboard.") => {
    try {
      await navigator.clipboard.writeText(value);
      showToast(label, "ok");
    } catch {
      showToast("Couldn't copy. Select the text and copy it manually.", "error");
    }
  };

  const shareResult = async (value: string) => {
    if (typeof navigator.share !== "function") {
      copyText(value);
      return;
    }
    try {
      await navigator.share({ text: value });
    } catch {
      /* user cancelled */
    }
  };

  const exportHistory = (format: "csv" | "json") => {
    if (!history.length) return;
    const stamp = new Date().toISOString().slice(0, 10);
    if (format === "json") {
      downloadFile(
        `toolsab-qr-history-${stamp}.json`,
        JSON.stringify(history, null, 2),
        "application/json"
      );
    } else {
      const rows = [
        "content,type,scanned_at,pinned",
        ...history.map((item) =>
          [
            csvEscape(item.text),
            csvEscape(getResultType(item.text)),
            csvEscape(item.date),
            item.pinned ? "yes" : "no",
          ].join(",")
        ),
      ];
      downloadFile(`toolsab-qr-history-${stamp}.csv`, rows.join("\n"), "text/csv;charset=utf-8");
    }
    showToast(`History exported as ${format.toUpperCase()}.`, "ok");
  };

  const reset = () => {
    stopCamera();
    setResult("");
    setCameraError("");
    setUploadError("");
    setToast(null);
    if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    previewUrlRef.current = "";
    setPreviewUrl("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const togglePin = (id: string) => {
    setHistory((current) =>
      current.map((item) => (item.id === id ? { ...item, pinned: !item.pinned } : item))
    );
  };

  const deleteItem = (id: string) => {
    setHistory((current) => current.filter((item) => item.id !== id));
  };

  const clearHistory = () => {
    setHistory((current) => current.filter((item) => item.pinned));
    setConfirm(null);
    showToast("History cleared. Pinned scans were kept.", "ok");
  };

  const loadHistoryItem = (item: ScanRecord) => {
    setResult(item.text);
    setShowSecrets(false);
    resultPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const confirmOpen = () => {
    if (confirm?.kind !== "open") return;
    window.open(confirm.url, "_blank", "noopener,noreferrer");
    setConfirm(null);
  };

  useEffect(() => {
    if (!confirm) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConfirm(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm]);

  /* ---------------------------- Derived --------------------------- */

  const parsed = useMemo(() => (result ? parseContent(result) : null), [result]);
  const urlAnalysis = useMemo(
    () => (result && isWebUrl(result) ? analyzeUrl(result) : null),
    [result]
  );

  const filteredHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    return history
      .filter((item) => (filter === "pinned" ? item.pinned : true))
      .filter((item) => !q || item.text.toLowerCase().includes(q))
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  }, [history, search, filter]);

  const pinnedCount = history.filter((item) => item.pinned).length;

  /* ----------------------------- Render --------------------------- */

  return (
    <ToolShell title="QR Code Scanner" onReset={reset} wide>
      <div className="qrs">
        {/* Intro */}
        <div className="qrs-intro">
          <div className="qrs-intro-icon" aria-hidden="true">▦</div>
          <div className="qrs-intro-text">
            <h2>Scan any QR code in seconds</h2>
            <p>
              Point your camera, drop in an image, or paste a screenshot. Everything is
              decoded on your device.
            </p>
          </div>
          <span className="qrs-private">
            <span /> Runs in your browser
          </span>
        </div>

        {/* Tabs */}
        <div className="qrs-tabs" role="tablist" aria-label="Scanner method">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "camera"}
            className={mode === "camera" ? "active" : ""}
            onClick={() => setMode("camera")}
          >
            <span aria-hidden="true">◉</span> Live camera
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "upload"}
            className={mode === "upload" ? "active" : ""}
            onClick={() => {
              stopCamera();
              setMode("upload");
            }}
          >
            <span aria-hidden="true">↑</span> Upload image
          </button>
        </div>

        <div className="qrs-main-grid">
          {/* Scanner panel */}
          <section className="qrs-panel qrs-scanner-panel">
            {mode === "camera" ? (
              <>
                <div className="qrs-panel-heading">
                  <div>
                    <h3>Camera scanner</h3>
                    <p>Hold the QR code inside the frame.</p>
                  </div>
                  <span className={`qrs-status ${isScanning ? "live" : ""}`}>
                    <i /> {isScanning ? "Scanning" : "Ready"}
                  </span>
                </div>

                <div className="qrs-camera">
                  <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    className={isScanning ? "visible" : ""}
                  />
                  {!isScanning && (
                    <div className="qrs-camera-placeholder">
                      <div className="qrs-camera-symbol" aria-hidden="true">▦</div>
                      <strong>{isStarting ? "Starting camera…" : "Camera is off"}</strong>
                      <span>
                        {isStarting
                          ? "Allow camera access if your browser asks."
                          : "Press Start camera to begin scanning."}
                      </span>
                    </div>
                  )}
                  {isScanning && (
                    <>
                      <div className="qrs-scan-frame" aria-hidden="true">
                        <span className="corner tl" />
                        <span className="corner tr" />
                        <span className="corner bl" />
                        <span className="corner br" />
                        <span className="qrs-scan-line" />
                      </div>
                      <div className="qrs-camera-tools">
                        {torchSupported && (
                          <button
                            type="button"
                            className={`qrs-tool ${torchOn ? "on" : ""}`}
                            onClick={toggleTorch}
                            aria-pressed={torchOn}
                            aria-label="Toggle flashlight"
                          >
                            ⚡ {torchOn ? "Light on" : "Light"}
                          </button>
                        )}
                        {cameras.length > 1 && (
                          <button
                            type="button"
                            className="qrs-tool"
                            onClick={cycleCamera}
                            aria-label="Switch camera"
                          >
                            ⟳ Flip
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {cameras.length > 1 && (
                  <div className="qrs-camera-select">
                    <label htmlFor="qrs-camera-select">Camera</label>
                    <select
                      id="qrs-camera-select"
                      value={selectedCamera}
                      onChange={(event) => handleCameraChange(event.target.value)}
                    >
                      {cameras.map((camera) => (
                        <option key={camera.deviceId} value={camera.deviceId}>
                          {camera.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {cameraError && (
                  <div className="qrs-error" role="alert">
                    {cameraError}
                  </div>
                )}

                <div className="qrs-camera-actions">
                  {!isScanning ? (
                    <button
                      type="button"
                      className="qrs-primary"
                      onClick={() => startCamera()}
                      disabled={isStarting}
                    >
                      {isStarting ? "Starting camera…" : "Start camera"}
                    </button>
                  ) : (
                    <button type="button" className="qrs-stop" onClick={stopCamera}>
                      Stop scanning
                    </button>
                  )}
                </div>

                <div className="qrs-settings">
                  <label className="qrs-switch">
                    <input
                      type="checkbox"
                      checked={settings.continuous}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, continuous: e.target.checked }))
                      }
                    />
                    <span className="qrs-switch-track" />
                    <span className="qrs-switch-text">
                      Keep scanning
                      <small>Scan several codes without restarting</small>
                    </span>
                  </label>
                  <label className="qrs-switch">
                    <input
                      type="checkbox"
                      checked={settings.sound}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, sound: e.target.checked }))
                      }
                    />
                    <span className="qrs-switch-track" />
                    <span className="qrs-switch-text">
                      Beep on scan
                      <small>Play a short sound</small>
                    </span>
                  </label>
                  <label className="qrs-switch">
                    <input
                      type="checkbox"
                      checked={settings.vibrate}
                      onChange={(e) =>
                        setSettings((s) => ({ ...s, vibrate: e.target.checked }))
                      }
                    />
                    <span className="qrs-switch-track" />
                    <span className="qrs-switch-text">
                      Vibrate on scan
                      <small>Mobile devices only</small>
                    </span>
                  </label>
                </div>

                <p className="qrs-hint">
                  The browser asks for camera access only when you press Start camera.
                  HTTPS is required outside localhost.
                </p>
              </>
            ) : (
              <>
                <div className="qrs-panel-heading">
                  <div>
                    <h3>Scan from an image</h3>
                    <p>Drop, choose or paste a picture that contains a QR code.</p>
                  </div>
                  <span className="qrs-status">Image</span>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
                  className="qrs-hidden-input"
                  onChange={(event) => scanUploadedFile(event.target.files?.[0])}
                />

                <div
                  role="button"
                  tabIndex={0}
                  aria-disabled={isDecoding}
                  className={`qrs-upload-area ${isDragging ? "dragging" : ""}`}
                  onClick={() => !isDecoding && fileInputRef.current?.click()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      if (!isDecoding) fileInputRef.current?.click();
                    }
                  }}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={onDrop}
                >
                  {previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={previewUrl} alt="Selected QR code" />
                  ) : (
                    <>
                      <span className="qrs-upload-icon" aria-hidden="true">↑</span>
                      <strong>
                        {isDecoding
                          ? "Reading image…"
                          : isDragging
                          ? "Drop the image here"
                          : "Drop an image or click to choose"}
                      </strong>
                      <span className="qrs-upload-sub">
                        PNG, JPG, WebP, GIF or BMP, up to 15 MB. You can also paste with
                        Ctrl/Cmd + V.
                      </span>
                    </>
                  )}
                  {isDecoding && previewUrl && (
                    <div className="qrs-decoding">
                      <span /> Reading image…
                    </div>
                  )}
                </div>

                {uploadError && (
                  <div className="qrs-error" role="alert">
                    {uploadError}
                  </div>
                )}

                <div className="qrs-camera-actions">
                  <button
                    type="button"
                    className="qrs-primary"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isDecoding}
                  >
                    {isDecoding ? "Scanning image…" : previewUrl ? "Choose another image" : "Choose image"}
                  </button>
                </div>
                <p className="qrs-hint">
                  Your image is read locally in your browser and never uploaded.
                </p>
              </>
            )}
          </section>

          {/* Result panel */}
          <section className="qrs-panel qrs-result-panel" ref={resultPanelRef}>
            <div className="qrs-panel-heading">
              <div>
                <h3>Scan result</h3>
                <p>The decoded content appears here.</p>
              </div>
              {result && <span className="qrs-result-check">✓ Scanned</span>}
            </div>

            {result && parsed ? (
              <div className="qrs-result-content">
                <div className="qrs-result-type">
                  <span className="qrs-type-icon" aria-hidden="true">{parsed.icon}</span>
                  <div>
                    <small>Content type</small>
                    <strong>{parsed.type}</strong>
                  </div>
                </div>

                {parsed.fields.length > 0 && (
                  <dl className="qrs-fields">
                    {parsed.fields.map((field) => (
                      <div className="qrs-field" key={field.label}>
                        <dt>{field.label}</dt>
                        <dd>
                          <span>
                            {field.secret && !showSecrets ? "••••••••" : field.value}
                          </span>
                          {field.secret && (
                            <button
                              type="button"
                              className="qrs-link-button"
                              onClick={() => setShowSecrets((v) => !v)}
                            >
                              {showSecrets ? "Hide" : "Show"}
                            </button>
                          )}
                          <button
                            type="button"
                            className="qrs-link-button"
                            onClick={() => copyText(field.value, `${field.label} copied.`)}
                          >
                            Copy
                          </button>
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}

                <div className="qrs-decoded-box">
                  <div className="qrs-decoded-label">Raw content</div>
                  <div className="qrs-decoded-text">{result}</div>
                </div>

                {urlAnalysis && (
                  <div
                    className={`qrs-url-check ${
                      urlAnalysis.warnings.length ? "warn" : "ok"
                    }`}
                  >
                    <strong>
                      {urlAnalysis.warnings.length
                        ? "Check this link before opening"
                        : "No obvious red flags"}
                    </strong>
                    {urlAnalysis.warnings.length ? (
                      <ul>
                        {urlAnalysis.warnings.map((w) => (
                          <li key={w}>{w}</li>
                        ))}
                      </ul>
                    ) : (
                      <span>
                        This is a basic check only. Open links from unknown sources with
                        care.
                      </span>
                    )}
                  </div>
                )}

                <div className="qrs-result-actions">
                  <button
                    type="button"
                    className="qrs-primary"
                    onClick={() => copyText(result)}
                  >
                    Copy result
                  </button>
                  {isWebUrl(result) && (
                    <button
                      type="button"
                      className="qrs-accent"
                      onClick={() => setConfirm({ kind: "open", url: result })}
                    >
                      Open website ↗
                    </button>
                  )}
                  {parsed.action && (
                    <a
                      className="qrs-accent"
                      href={parsed.action.href}
                      target={parsed.action.href.startsWith("http") ? "_blank" : undefined}
                      rel="noopener noreferrer"
                    >
                      {parsed.action.label}
                    </a>
                  )}
                  <button
                    type="button"
                    className="qrs-secondary"
                    onClick={() =>
                      downloadFile("toolsab-qr-scan-result.txt", result, "text/plain;charset=utf-8")
                    }
                  >
                    Download TXT
                  </button>
                  <button
                    type="button"
                    className="qrs-secondary"
                    onClick={() => shareResult(result)}
                  >
                    Share
                  </button>
                </div>
              </div>
            ) : (
              <div className="qrs-empty-result">
                <div className="qrs-empty-icon" aria-hidden="true">▦</div>
                <strong>Nothing scanned yet</strong>
                <span>
                  Start the camera or add an image. Links, Wi-Fi, contacts and other codes
                  are recognised automatically.
                </span>
              </div>
            )}
          </section>
        </div>

        {/* History */}
        <section className="qrs-panel qrs-history">
          <div className="qrs-history-heading">
            <div>
              <h3>Recent scans</h3>
              <p>
                {history.length
                  ? `${history.length} saved in this browser${
                      pinnedCount ? `, ${pinnedCount} pinned` : ""
                    }.`
                  : `Your last ${MAX_HISTORY} scans are saved in this browser.`}
              </p>
            </div>
            <div className="qrs-history-tools">
              <button
                type="button"
                className="qrs-small-button"
                onClick={() => exportHistory("csv")}
                disabled={!history.length}
              >
                Export CSV
              </button>
              <button
                type="button"
                className="qrs-small-button"
                onClick={() => exportHistory("json")}
                disabled={!history.length}
              >
                Export JSON
              </button>
              <button
                type="button"
                className="qrs-small-button danger"
                onClick={() => setConfirm({ kind: "clear" })}
                disabled={!history.length}
              >
                Clear history
              </button>
            </div>
          </div>

          {history.length > 0 && (
            <div className="qrs-history-filters">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search your scans"
                aria-label="Search scans"
              />
              <div className="qrs-chips" role="group" aria-label="Filter scans">
                <button
                  type="button"
                  className={filter === "all" ? "active" : ""}
                  onClick={() => setFilter("all")}
                >
                  All
                </button>
                <button
                  type="button"
                  className={filter === "pinned" ? "active" : ""}
                  onClick={() => setFilter("pinned")}
                >
                  Pinned
                </button>
              </div>
            </div>
          )}

          {filteredHistory.length ? (
            <div className="qrs-history-list">
              {filteredHistory.map((item) => (
                <div className="qrs-history-item" key={item.id}>
                  <div className="qrs-history-icon" aria-hidden="true">
                    {parseContent(item.text).icon}
                  </div>
                  <button
                    type="button"
                    className="qrs-history-info"
                    onClick={() => loadHistoryItem(item)}
                    title="Show this scan"
                  >
                    <strong>{item.text}</strong>
                    <span>
                      {getResultType(item.text)} · {new Date(item.date).toLocaleString()}
                    </span>
                  </button>
                  <div className="qrs-history-buttons">
                    <button
                      type="button"
                      className={`qrs-icon-button ${item.pinned ? "pinned" : ""}`}
                      onClick={() => togglePin(item.id)}
                      aria-label={item.pinned ? "Unpin scan" : "Pin scan"}
                      aria-pressed={Boolean(item.pinned)}
                      title={item.pinned ? "Unpin" : "Pin"}
                    >
                      {item.pinned ? "★" : "☆"}
                    </button>
                    <button
                      type="button"
                      className="qrs-history-copy"
                      onClick={() => copyText(item.text)}
                      aria-label="Copy saved scan"
                    >
                      Copy
                    </button>
                    <button
                      type="button"
                      className="qrs-icon-button"
                      onClick={() => deleteItem(item.id)}
                      aria-label="Delete scan"
                      title="Delete"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="qrs-history-empty">
              {history.length
                ? "No scans match your search."
                : "Scanned codes will be listed here."}
            </div>
          )}
        </section>

        <div className="qrs-privacy">
          <span aria-hidden="true">✓</span>
          <div>
            <strong>Private by design</strong>
            <p>
              Decoding happens on your device. Scan history and settings are stored only in
              this browser&apos;s local storage.
            </p>
          </div>
        </div>

        {/* Confirm dialog */}
        {confirm && (
          <div
            className="qrs-modal-backdrop"
            onClick={() => setConfirm(null)}
            role="presentation"
          >
            <div
              className="qrs-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="qrs-modal-title"
              onClick={(e) => e.stopPropagation()}
            >
              {confirm.kind === "open" ? (
                <>
                  <h4 id="qrs-modal-title">Open this website?</h4>
                  <p>
                    QR codes can hide unsafe or misleading links. Only continue if you
                    trust where this code came from.
                  </p>
                  <div className="qrs-modal-url">{confirm.url}</div>
                  <div className="qrs-modal-actions">
                    <button
                      type="button"
                      className="qrs-secondary"
                      onClick={() => setConfirm(null)}
                    >
                      Cancel
                    </button>
                    <button type="button" className="qrs-primary" onClick={confirmOpen}>
                      Open website
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <h4 id="qrs-modal-title">Clear scan history?</h4>
                  <p>
                    This removes all saved scans from this browser. Pinned scans are kept.
                  </p>
                  <div className="qrs-modal-actions">
                    <button
                      type="button"
                      className="qrs-secondary"
                      onClick={() => setConfirm(null)}
                    >
                      Cancel
                    </button>
                    <button type="button" className="qrs-stop" onClick={clearHistory}>
                      Clear history
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Toast */}
        {toast && (
          <div className={`qrs-toast ${toast.kind}`} role="status" aria-live="polite" key={toast.id}>
            {toast.text}
          </div>
        )}
      </div>

      <style jsx global>{`
        .qrs {
          --qrs-accent: #ff5a1f;
          --qrs-accent-dark: #e24a12;
          --qrs-accent-soft: #fff0e9;
          --qrs-ink: #1d212b;
          --qrs-muted: #6f7787;
          --qrs-line: #e8ebf0;
          --qrs-surface: #ffffff;
          --qrs-bg: #f7f8fa;
          --qrs-green: #1f8a5b;
          --qrs-green-soft: #e8f8ef;
          --qrs-red: #c4392a;
          --qrs-red-soft: #fff3f0;
          --qrs-amber: #8a5a12;
          --qrs-amber-soft: #fffaf0;
          position: relative;
          width: 100%;
          color: var(--qrs-ink);
          font-family: inherit;
        }
        .qrs * { box-sizing: border-box; }
        .qrs button, .qrs input, .qrs select { font: inherit; }
        .qrs button:focus-visible,
        .qrs a:focus-visible,
        .qrs input:focus-visible,
        .qrs select:focus-visible,
        .qrs-upload-area:focus-visible {
          outline: 2px solid var(--qrs-accent);
          outline-offset: 2px;
        }

        /* Intro */
        .qrs-intro {
          display: flex;
          align-items: center;
          gap: 16px;
          padding: 20px 22px;
          margin-bottom: 18px;
          border: 1px solid var(--qrs-line);
          border-radius: 18px;
          background: linear-gradient(120deg, #fff 55%, #fff4ee 100%);
        }
        .qrs-intro-icon {
          width: 52px;
          height: 52px;
          flex: 0 0 52px;
          display: grid;
          place-items: center;
          border-radius: 15px;
          background: linear-gradient(145deg, #ff7a45, #ff4d12);
          color: #fff;
          font-size: 29px;
          box-shadow: 0 8px 18px #ff5a1f33;
        }
        .qrs-intro h2 { margin: 0 0 5px; font-size: 19px; font-weight: 750; letter-spacing: -0.01em; }
        .qrs-intro p, .qrs-panel-heading p, .qrs-history-heading p {
          margin: 0;
          color: var(--qrs-muted);
          font-size: 13px;
          line-height: 1.55;
        }
        .qrs-private {
          margin-left: auto;
          white-space: nowrap;
          color: var(--qrs-green);
          font-size: 12px;
          font-weight: 700;
        }
        .qrs-private span, .qrs-status i {
          display: inline-block;
          width: 7px;
          height: 7px;
          margin-right: 6px;
          border-radius: 50%;
          background: #25a56d;
        }

        /* Tabs */
        .qrs-tabs {
          display: flex;
          gap: 6px;
          padding: 5px;
          margin-bottom: 16px;
          border: 1px solid var(--qrs-line);
          border-radius: 13px;
          background: var(--qrs-bg);
        }
        .qrs-tabs button {
          flex: 1;
          min-height: 44px;
          border: 0;
          border-radius: 10px;
          background: transparent;
          color: #667084;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          transition: background .15s ease, color .15s ease;
        }
        .qrs-tabs button:hover { color: var(--qrs-ink); }
        .qrs-tabs button.active {
          background: #fff;
          color: var(--qrs-accent);
          box-shadow: 0 1px 5px #1b263514;
        }
        .qrs-tabs button span { margin-right: 6px; font-size: 15px; }

        /* Layout */
        .qrs-main-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.05fr) minmax(0, .95fr);
          gap: 16px;
          align-items: start;
        }
        .qrs-panel {
          min-width: 0;
          padding: 20px;
          border: 1px solid var(--qrs-line);
          border-radius: 18px;
          background: var(--qrs-surface);
        }
        .qrs-panel-heading, .qrs-history-heading {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 15px;
        }
        .qrs-panel-heading h3, .qrs-history-heading h3 {
          margin: 0 0 4px;
          font-size: 16px;
          font-weight: 750;
          letter-spacing: -0.005em;
        }
        .qrs-status {
          flex: 0 0 auto;
          padding: 6px 10px;
          border-radius: 20px;
          background: #f1f2f5;
          color: #6d7481;
          font-size: 11px;
          font-weight: 700;
        }
        .qrs-status.live { background: var(--qrs-green-soft); color: var(--qrs-green); }
        .qrs-status.live i { animation: qrs-pulse 1.4s ease-in-out infinite; }
        @keyframes qrs-pulse { 50% { opacity: .35; } }

        /* Camera */
        .qrs-camera {
          position: relative;
          display: grid;
          place-items: center;
          overflow: hidden;
          width: 100%;
          aspect-ratio: 4 / 3;
          min-height: 240px;
          border-radius: 14px;
          background: radial-gradient(circle at 50% 30%, #232a36, #12161d);
        }
        .qrs-camera video {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          object-fit: cover;
          opacity: 0;
          transition: opacity .2s ease;
        }
        .qrs-camera video.visible { opacity: 1; }
        .qrs-camera-placeholder {
          position: relative;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          padding: 20px;
          color: #fff;
          text-align: center;
        }
        .qrs-camera-symbol {
          display: grid;
          place-items: center;
          width: 66px;
          height: 66px;
          margin-bottom: 6px;
          border: 1px solid #ffffff2e;
          border-radius: 19px;
          color: #ff8b60;
          font-size: 38px;
        }
        .qrs-camera-placeholder strong { font-size: 14px; }
        .qrs-camera-placeholder span { color: #aeb5c1; font-size: 12px; max-width: 240px; line-height: 1.5; }
        .qrs-scan-frame {
          position: absolute;
          top: 50%;
          left: 50%;
          width: min(58%, 230px);
          aspect-ratio: 1;
          transform: translate(-50%, -50%);
          pointer-events: none;
          box-shadow: 0 0 0 999px #0a0d1259;
          border-radius: 10px;
        }
        .qrs-scan-frame .corner {
          position: absolute;
          width: 28px;
          height: 28px;
          border-color: #ff713d;
          border-style: solid;
        }
        .qrs-scan-frame .tl { top: 0; left: 0; border-width: 3px 0 0 3px; border-radius: 9px 0 0; }
        .qrs-scan-frame .tr { top: 0; right: 0; border-width: 3px 3px 0 0; border-radius: 0 9px 0 0; }
        .qrs-scan-frame .bl { bottom: 0; left: 0; border-width: 0 0 3px 3px; border-radius: 0 0 0 9px; }
        .qrs-scan-frame .br { right: 0; bottom: 0; border-width: 0 3px 3px 0; border-radius: 0 0 9px; }
        .qrs-scan-line {
          position: absolute;
          left: 6%;
          width: 88%;
          height: 2px;
          border-radius: 2px;
          background: #ff713d;
          box-shadow: 0 0 12px #ff713d;
          animation: qrs-line 2s ease-in-out infinite alternate;
        }
        @keyframes qrs-line { from { top: 8%; } to { top: 92%; } }
        .qrs-camera-tools {
          position: absolute;
          right: 10px;
          bottom: 10px;
          display: flex;
          gap: 8px;
        }
        .qrs-tool {
          min-height: 34px;
          padding: 0 12px;
          border: 1px solid #ffffff40;
          border-radius: 20px;
          background: #12161dcc;
          color: #fff;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
          backdrop-filter: blur(6px);
        }
        .qrs-tool.on { background: #ff5a1f; border-color: #ff5a1f; }
        .qrs-camera-select {
          display: flex;
          align-items: center;
          gap: 9px;
          margin-top: 13px;
        }
        .qrs-camera-select label { color: #5f6673; font-size: 12px; font-weight: 700; }
        .qrs-camera-select select {
          flex: 1;
          min-width: 0;
          height: 38px;
          padding: 0 10px;
          border: 1px solid #e1e4e9;
          border-radius: 9px;
          background: #fff;
          color: #333;
          font-size: 12px;
        }
        .qrs-camera-actions { display: flex; gap: 9px; margin-top: 14px; }

        /* Buttons */
        .qrs-primary, .qrs-stop, .qrs-secondary, .qrs-accent {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-height: 44px;
          padding: 0 18px;
          border: 1px solid transparent;
          border-radius: 11px;
          font-size: 13px;
          font-weight: 750;
          text-decoration: none;
          cursor: pointer;
          transition: background .15s ease, transform .1s ease, border-color .15s ease;
        }
        .qrs-primary:active, .qrs-stop:active, .qrs-secondary:active, .qrs-accent:active { transform: scale(.98); }
        .qrs-camera-actions .qrs-primary, .qrs-camera-actions .qrs-stop { flex: 1; }
        .qrs-primary { background: var(--qrs-accent); color: #fff; box-shadow: 0 6px 14px #ff5a1f2e; }
        .qrs-primary:hover { background: var(--qrs-accent-dark); }
        .qrs-stop { background: var(--qrs-red-soft); color: var(--qrs-red); border-color: #ffd9d0; }
        .qrs-stop:hover { background: #ffe8e2; }
        .qrs-secondary { background: #fff; color: #414957; border-color: #dfe3e9; }
        .qrs-secondary:hover { border-color: #c9ced7; background: var(--qrs-bg); }
        .qrs-accent { background: var(--qrs-accent-soft); color: var(--qrs-accent-dark); border-color: #ffd8c7; }
        .qrs-accent:hover { background: #ffe6da; }
        .qrs-primary:disabled, .qrs-small-button:disabled {
          opacity: .5;
          cursor: not-allowed;
          box-shadow: none;
        }

        .qrs-small-button, .qrs-history-copy, .qrs-icon-button {
          border: 1px solid #e4e6eb;
          border-radius: 9px;
          padding: 8px 11px;
          background: #fff;
          color: #555e6c;
          font-size: 11px;
          font-weight: 700;
          cursor: pointer;
          transition: border-color .15s ease, background .15s ease;
        }
        .qrs-small-button:hover:not(:disabled), .qrs-history-copy:hover, .qrs-icon-button:hover { background: var(--qrs-bg); border-color: #d3d7de; }
        .qrs-small-button.danger { color: var(--qrs-red); }
        .qrs-icon-button { width: 32px; height: 32px; padding: 0; font-size: 13px; }
        .qrs-icon-button.pinned { color: #e09a00; border-color: #f5dfb5; background: var(--qrs-amber-soft); }

        .qrs-hint {
          margin: 12px 0 0;
          color: #858c98;
          font-size: 11px;
          line-height: 1.55;
        }
        .qrs-error {
          margin-top: 12px;
          padding: 11px 13px;
          border: 1px solid #ffd7cf;
          border-radius: 10px;
          background: var(--qrs-red-soft);
          color: #b03a28;
          font-size: 12px;
          line-height: 1.5;
        }

        /* Settings switches */
        .qrs-settings {
          display: flex;
          flex-direction: column;
          gap: 4px;
          margin-top: 16px;
          padding-top: 14px;
          border-top: 1px solid #f0f1f3;
        }
        .qrs-switch {
          position: relative;
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 7px 0;
          cursor: pointer;
        }
        .qrs-switch input {
          position: absolute;
          opacity: 0;
          width: 1px;
          height: 1px;
        }
        .qrs-switch-track {
          position: relative;
          flex: 0 0 38px;
          height: 22px;
          border-radius: 20px;
          background: #d6dae1;
          transition: background .18s ease;
        }
        .qrs-switch-track::after {
          content: "";
          position: absolute;
          top: 3px;
          left: 3px;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 3px #0003;
          transition: transform .18s ease;
        }
        .qrs-switch input:checked + .qrs-switch-track { background: var(--qrs-accent); }
        .qrs-switch input:checked + .qrs-switch-track::after { transform: translateX(16px); }
        .qrs-switch input:focus-visible + .qrs-switch-track { outline: 2px solid var(--qrs-accent); outline-offset: 2px; }
        .qrs-switch-text { display: flex; flex-direction: column; font-size: 13px; font-weight: 650; }
        .qrs-switch-text small { color: #8a919d; font-size: 11px; font-weight: 500; margin-top: 1px; }

        /* Upload */
        .qrs-hidden-input { display: none; }
        .qrs-upload-area {
          position: relative;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 10px;
          width: 100%;
          min-height: 280px;
          padding: 22px;
          overflow: hidden;
          border: 1.5px dashed #d3d8e0;
          border-radius: 14px;
          background: #fafbfc;
          color: #303744;
          text-align: center;
          cursor: pointer;
          transition: border-color .15s ease, background .15s ease;
        }
        .qrs-upload-area:hover, .qrs-upload-area.dragging {
          border-color: var(--qrs-accent);
          background: #fffaf7;
        }
        .qrs-upload-area[aria-disabled="true"] { cursor: progress; }
        .qrs-upload-area img {
          display: block;
          max-width: 100%;
          max-height: 250px;
          object-fit: contain;
          border-radius: 8px;
        }
        .qrs-upload-area strong { font-size: 14px; }
        .qrs-upload-sub { max-width: 280px; color: #818896; font-size: 11px; line-height: 1.55; }
        .qrs-upload-icon {
          display: grid;
          place-items: center;
          width: 56px;
          height: 56px;
          border-radius: 16px;
          background: var(--qrs-accent-soft);
          color: var(--qrs-accent);
          font-size: 30px;
        }
        .qrs-decoding {
          position: absolute;
          inset: auto 12px 12px 12px;
          padding: 9px 12px;
          border-radius: 10px;
          background: #12161de6;
          color: #fff;
          font-size: 12px;
          font-weight: 700;
        }
        .qrs-decoding span {
          display: inline-block;
          width: 10px;
          height: 10px;
          margin-right: 8px;
          border: 2px solid #ffffff55;
          border-top-color: #fff;
          border-radius: 50%;
          animation: qrs-spin .7s linear infinite;
          vertical-align: -1px;
        }
        @keyframes qrs-spin { to { transform: rotate(360deg); } }

        /* Result */
        .qrs-result-check {
          padding: 6px 10px;
          border-radius: 20px;
          background: var(--qrs-green-soft);
          color: var(--qrs-green);
          font-size: 11px;
          font-weight: 700;
        }
        .qrs-empty-result {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          min-height: 280px;
          padding: 25px;
          text-align: center;
        }
        .qrs-empty-icon {
          display: grid;
          place-items: center;
          width: 64px;
          height: 64px;
          margin-bottom: 14px;
          border-radius: 19px;
          background: #f4f5f7;
          color: #a1a7b1;
          font-size: 36px;
        }
        .qrs-empty-result strong { margin-bottom: 7px; font-size: 14px; }
        .qrs-empty-result span { max-width: 270px; color: #858c98; font-size: 12px; line-height: 1.6; }
        .qrs-result-content { display: flex; flex-direction: column; gap: 13px; }
        .qrs-result-type {
          display: flex;
          align-items: center;
          gap: 11px;
          padding: 11px 12px;
          border: 1px solid #edf0f3;
          border-radius: 12px;
          background: #fafbfc;
        }
        .qrs-type-icon {
          display: grid;
          place-items: center;
          width: 38px;
          height: 38px;
          border-radius: 10px;
          background: var(--qrs-accent-soft);
          color: var(--qrs-accent);
          font-size: 19px;
        }
        .qrs-result-type small, .qrs-result-type strong { display: block; }
        .qrs-result-type small { margin-bottom: 2px; color: #818896; font-size: 11px; }
        .qrs-result-type strong { font-size: 13px; }
        .qrs-fields { margin: 0; border: 1px solid #edf0f3; border-radius: 12px; overflow: hidden; }
        .qrs-field {
          display: grid;
          grid-template-columns: 96px minmax(0, 1fr);
          gap: 10px;
          align-items: center;
          padding: 10px 12px;
          border-top: 1px solid #f0f1f3;
        }
        .qrs-field:first-child { border-top: 0; }
        .qrs-field dt { color: #818896; font-size: 11px; font-weight: 700; }
        .qrs-field dd {
          display: flex;
          align-items: center;
          gap: 8px;
          min-width: 0;
          margin: 0;
          font-size: 12px;
        }
        .qrs-field dd > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
        .qrs-link-button {
          flex: 0 0 auto;
          padding: 2px 4px;
          border: 0;
          background: transparent;
          color: var(--qrs-accent-dark);
          font-size: 11px;
          font-weight: 700;
          cursor: pointer;
        }
        .qrs-link-button:hover { text-decoration: underline; }
        .qrs-decoded-box {
          min-height: 90px;
          max-height: 220px;
          overflow: auto;
          padding: 12px;
          border: 1px solid #e8ebef;
          border-radius: 12px;
          background: #fff;
        }
        .qrs-decoded-label { margin-bottom: 8px; color: #818896; font-size: 11px; font-weight: 700; }
        .qrs-decoded-text {
          overflow-wrap: anywhere;
          white-space: pre-wrap;
          color: #303744;
          font-size: 12px;
          line-height: 1.65;
        }
        .qrs-url-check {
          display: flex;
          flex-direction: column;
          gap: 5px;
          padding: 11px 13px;
          border-radius: 11px;
          font-size: 11px;
          line-height: 1.5;
        }
        .qrs-url-check strong { font-size: 12px; }
        .qrs-url-check ul { margin: 0; padding-left: 16px; }
        .qrs-url-check.warn { border: 1px solid #f5dfb5; background: var(--qrs-amber-soft); color: var(--qrs-amber); }
        .qrs-url-check.ok { border: 1px solid #d5eddf; background: #f5fbf7; color: #2a6a4b; }
        .qrs-result-actions { display: flex; flex-wrap: wrap; gap: 8px; }
        .qrs-result-actions > * { flex: 1 1 auto; }

        /* History */
        .qrs-history { margin-top: 16px; }
        .qrs-history-heading { align-items: center; flex-wrap: wrap; }
        .qrs-history-tools { display: flex; flex-wrap: wrap; gap: 7px; }
        .qrs-history-filters {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
          margin-bottom: 8px;
        }
        .qrs-history-filters input {
          flex: 1;
          min-width: 160px;
          height: 38px;
          padding: 0 12px;
          border: 1px solid #e1e4e9;
          border-radius: 10px;
          background: #fff;
          color: var(--qrs-ink);
          font-size: 12px;
        }
        .qrs-chips { display: flex; gap: 6px; }
        .qrs-chips button {
          height: 34px;
          padding: 0 14px;
          border: 1px solid #e1e4e9;
          border-radius: 20px;
          background: #fff;
          color: #5f6673;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
        }
        .qrs-chips button.active { background: var(--qrs-accent-soft); border-color: #ffd8c7; color: var(--qrs-accent-dark); }
        .qrs-history-list { display: flex; flex-direction: column; }
        .qrs-history-item {
          display: flex;
          align-items: center;
          gap: 11px;
          min-width: 0;
          padding: 11px 0;
          border-top: 1px solid #f0f1f3;
        }
        .qrs-history-icon {
          display: grid;
          place-items: center;
          flex: 0 0 38px;
          height: 38px;
          border-radius: 10px;
          background: var(--qrs-accent-soft);
          color: var(--qrs-accent);
          font-size: 17px;
        }
        .qrs-history-info {
          display: flex;
          flex: 1;
          flex-direction: column;
          min-width: 0;
          gap: 4px;
          padding: 0;
          border: 0;
          background: transparent;
          text-align: left;
          cursor: pointer;
        }
        .qrs-history-info strong {
          overflow: hidden;
          color: #303744;
          font-size: 12px;
          font-weight: 650;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .qrs-history-info span { color: #89909b; font-size: 11px; }
        .qrs-history-buttons { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }
        .qrs-history-empty {
          padding: 24px 10px;
          border-top: 1px solid #f0f1f3;
          color: #8a919d;
          font-size: 12px;
          text-align: center;
        }

        /* Privacy */
        .qrs-privacy {
          display: flex;
          align-items: flex-start;
          gap: 12px;
          margin-top: 16px;
          padding: 15px 17px;
          border: 1px solid #dcefe4;
          border-radius: 14px;
          background: #f5fbf7;
        }
        .qrs-privacy > span {
          display: grid;
          place-items: center;
          flex: 0 0 26px;
          height: 26px;
          border-radius: 50%;
          background: #dff3e7;
          color: var(--qrs-green);
          font-size: 13px;
          font-weight: 800;
        }
        .qrs-privacy strong { color: #286c4d; font-size: 12px; }
        .qrs-privacy p { margin: 4px 0 0; color: #648170; font-size: 11px; line-height: 1.55; }

        /* Modal + toast */
        .qrs-modal-backdrop {
          position: fixed;
          inset: 0;
          z-index: 1000;
          display: grid;
          place-items: center;
          padding: 18px;
          background: #0f131a80;
          backdrop-filter: blur(3px);
          animation: qrs-fade .15s ease;
        }
        .qrs-modal {
          width: 100%;
          max-width: 420px;
          padding: 22px;
          border-radius: 18px;
          background: #fff;
          box-shadow: 0 24px 60px #0f131a40;
          animation: qrs-pop .18s ease;
        }
        .qrs-modal h4 { margin: 0 0 8px; font-size: 17px; font-weight: 750; }
        .qrs-modal p { margin: 0 0 14px; color: var(--qrs-muted); font-size: 13px; line-height: 1.6; }
        .qrs-modal-url {
          margin-bottom: 18px;
          padding: 11px 12px;
          max-height: 110px;
          overflow: auto;
          border: 1px solid var(--qrs-line);
          border-radius: 10px;
          background: var(--qrs-bg);
          color: #303744;
          font-size: 12px;
          line-height: 1.55;
          overflow-wrap: anywhere;
        }
        .qrs-modal-actions { display: flex; justify-content: flex-end; gap: 9px; }
        @keyframes qrs-fade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes qrs-pop { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: none; } }
        .qrs-toast {
          position: fixed;
          left: 50%;
          bottom: 24px;
          z-index: 1100;
          max-width: calc(100vw - 32px);
          padding: 11px 18px;
          transform: translateX(-50%);
          border-radius: 12px;
          background: #1d212b;
          color: #fff;
          font-size: 13px;
          font-weight: 650;
          box-shadow: 0 12px 30px #0f131a40;
          animation: qrs-toast-in .2s ease;
        }
        .qrs-toast.ok { border-left: 4px solid #3ecf8e; }
        .qrs-toast.error { border-left: 4px solid #ff6b57; }
        .qrs-toast.info { border-left: 4px solid #6aa7ff; }
        @keyframes qrs-toast-in { from { opacity: 0; transform: translate(-50%, 10px); } to { opacity: 1; transform: translate(-50%, 0); } }

        @media (max-width: 760px) {
          .qrs-main-grid { grid-template-columns: 1fr; }
          .qrs-private { display: none; }
        }
        @media (max-width: 480px) {
          .qrs-intro { align-items: flex-start; padding: 15px; }
          .qrs-intro-icon { width: 42px; height: 42px; flex-basis: 42px; font-size: 24px; }
          .qrs-intro h2 { font-size: 16px; }
          .qrs-intro p { font-size: 12px; }
          .qrs-panel { padding: 14px; }
          .qrs-camera { min-height: 220px; }
          .qrs-upload-area, .qrs-empty-result { min-height: 230px; }
          .qrs-result-actions > * { flex: 1 1 100%; }
          .qrs-field { grid-template-columns: 1fr; gap: 3px; }
          .qrs-history-item { flex-wrap: wrap; }
          .qrs-history-buttons { margin-left: 49px; }
          .qrs-modal-actions { flex-direction: column-reverse; }
          .qrs-modal-actions > * { width: 100%; }
        }
        @media (prefers-reduced-motion: reduce) {
          .qrs-scan-line, .qrs-status.live i, .qrs-decoding span { animation: none; }
          .qrs-modal, .qrs-modal-backdrop, .qrs-toast { animation: none; }
        }
      `}</style>
    </ToolShell>
  );
}