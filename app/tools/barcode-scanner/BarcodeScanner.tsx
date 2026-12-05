"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BrowserMultiFormatReader } from "@zxing/browser";
import { BarcodeFormat, DecodeHintType } from "@zxing/library";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type ScanRecord = {
  id: string;
  text: string;
  format: string;
  date: string;
  pinned?: boolean;
};

type CameraDevice = { deviceId: string; label: string };

type Settings = { sound: boolean; vibrate: boolean; continuous: boolean };

type ParsedField = { label: string; value: string; secret?: boolean };

type Action = { label: string; href: string; primary?: boolean };

type Described = {
  type: string;
  icon: string;
  fields: ParsedField[];
  actions: Action[];
  external?: boolean;
};

type Toast = { id: number; text: string; kind: "ok" | "error" | "info" };

type ConfirmState = { kind: "open"; url: string } | { kind: "clear" } | null;

type PresetKey = "all" | "product" | "industrial" | "twoD";

type ScannerControls = { stop: () => void };

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const HISTORY_KEY = "toolsab-barcode-scanner-history-v1";
const SETTINGS_KEY = "toolsab-barcode-scanner-settings-v1";
const MAX_HISTORY = 100;
const MAX_FILE_SIZE = 15 * 1024 * 1024;
const DUPLICATE_WINDOW_MS = 2500;

const DEFAULT_SETTINGS: Settings = { sound: true, vibrate: true, continuous: false };

const PRESETS: Record<
  PresetKey,
  { label: string; hint: string; formats: BarcodeFormat[] }
> = {
  all: {
    label: "All formats",
    hint: "Barcodes and 2D codes",
    formats: [
      BarcodeFormat.QR_CODE,
      BarcodeFormat.DATA_MATRIX,
      BarcodeFormat.AZTEC,
      BarcodeFormat.PDF_417,
      BarcodeFormat.EAN_13,
      BarcodeFormat.EAN_8,
      BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E,
      BarcodeFormat.CODE_128,
      BarcodeFormat.CODE_39,
      BarcodeFormat.CODE_93,
      BarcodeFormat.ITF,
      BarcodeFormat.CODABAR,
    ],
  },
  product: {
    label: "Products",
    hint: "EAN and UPC",
    formats: [
      BarcodeFormat.EAN_13,
      BarcodeFormat.EAN_8,
      BarcodeFormat.UPC_A,
      BarcodeFormat.UPC_E,
    ],
  },
  industrial: {
    label: "Logistics",
    hint: "Code 128, 39, 93, ITF",
    formats: [
      BarcodeFormat.CODE_128,
      BarcodeFormat.CODE_39,
      BarcodeFormat.CODE_93,
      BarcodeFormat.ITF,
      BarcodeFormat.CODABAR,
    ],
  },
  twoD: {
    label: "2D codes",
    hint: "QR, Data Matrix, PDF417, Aztec",
    formats: [
      BarcodeFormat.QR_CODE,
      BarcodeFormat.DATA_MATRIX,
      BarcodeFormat.AZTEC,
      BarcodeFormat.PDF_417,
    ],
  },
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

function getFormatName(format: BarcodeFormat) {
  const name = BarcodeFormat[format] || String(format);
  return name.replace(/_/g, " ");
}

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
  try {
    const url = new URL(value.trim());
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:") warnings.push("Uses an unencrypted connection (http).");
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) {
      warnings.push("Points to a raw IP address instead of a domain name.");
    }
    if (host.split(".").some((p) => p.startsWith("xn--"))) {
      warnings.push("Contains lookalike (punycode) characters in the domain.");
    }
    if (url.username || url.password) {
      warnings.push("Contains login details before the domain, a common trick.");
    }
    if (SHORTENERS.some((s) => host === s || host.endsWith("." + s))) {
      warnings.push("Link shortener: the final destination is hidden.");
    }
    if (value.length > 250) warnings.push("Unusually long URL.");
  } catch {
    warnings.push("Could not read this URL.");
  }
  return warnings;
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
    } else if (ch === "\\") escaped = true;
    else if (ch === ";") {
      parts.push(current);
      current = "";
    } else current += ch;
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
  for (const line of text.split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx < 1) continue;
    const key = line.slice(0, idx).split(";")[0].toUpperCase();
    const val = line.slice(idx + 1).trim();
    if (val && !out[key]) out[key] = val;
  }
  return out;
}

/** Verifies a GTIN-style check digit (EAN-8, UPC-A, EAN-13, GTIN-14). */
function hasValidCheckDigit(code: string) {
  if (!/^\d+$/.test(code)) return false;
  const digits = code.split("").map(Number);
  const check = digits.pop() as number;
  let sum = 0;
  digits.reverse().forEach((d, i) => {
    sum += d * (i % 2 === 0 ? 3 : 1);
  });
  return (10 - (sum % 10)) % 10 === check;
}

function isbn13To10(isbn13: string) {
  if (!/^978\d{10}$/.test(isbn13)) return "";
  const core = isbn13.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(core[i]) * (10 - i);
  const check = (11 - (sum % 11)) % 11;
  return core + (check === 10 ? "X" : String(check));
}

function describe(value: string, formatName: string): Described {
  const text = value.trim();
  const fmt = formatName.replace(/ /g, "_");

  if (isWebUrl(text)) {
    let host = "";
    let path = "";
    try {
      const url = new URL(text);
      host = url.hostname;
      path = url.pathname + url.search + url.hash;
    } catch {
      /* ignore */
    }
    const fields: ParsedField[] = [{ label: "Website", value: host }];
    if (path && path !== "/") fields.push({ label: "Path", value: path });
    return { type: "Website URL", icon: "🔗", fields, actions: [] };
  }

  if (/^mailto:/i.test(text)) {
    const [address, query = ""] = text.slice(7).split("?");
    const params = new URLSearchParams(query);
    const fields: ParsedField[] = [{ label: "Email", value: address }];
    if (params.get("subject")) fields.push({ label: "Subject", value: params.get("subject") || "" });
    if (params.get("body")) fields.push({ label: "Message", value: params.get("body") || "" });
    return {
      type: "Email address",
      icon: "✉",
      fields,
      actions: [{ label: "Compose email", href: text }],
    };
  }

  if (/^tel:/i.test(text)) {
    const number = text.slice(4);
    return {
      type: "Phone number",
      icon: "☏",
      fields: [{ label: "Number", value: number }],
      actions: [{ label: "Call number", href: `tel:${number.replace(/[^\d+]/g, "")}` }],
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
      const [num, query = ""] = text.slice(4).split("?");
      number = num;
      body = new URLSearchParams(query).get("body") || "";
    }
    const fields: ParsedField[] = [{ label: "Number", value: number }];
    if (body) fields.push({ label: "Message", value: body });
    return {
      type: "SMS message",
      icon: "💬",
      fields,
      actions: [
        {
          label: "Open messages",
          href: `sms:${number.replace(/[^\d+]/g, "")}${body ? `?body=${encodeURIComponent(body)}` : ""}`,
        },
      ],
    };
  }

  if (/^WIFI:/i.test(text)) {
    const w = parseWifi(text);
    const fields: ParsedField[] = [
      { label: "Network", value: w.S || "Unknown" },
      { label: "Security", value: w.T && w.T !== "nopass" ? w.T : "None" },
    ];
    if (w.P) fields.push({ label: "Password", value: w.P, secret: true });
    return { type: "Wi-Fi network", icon: "📶", fields, actions: [] };
  }

  if (/^BEGIN:VCARD/i.test(text)) {
    const v = parseVCard(text);
    const fields: ParsedField[] = [];
    if (v.FN) fields.push({ label: "Name", value: v.FN });
    if (v.ORG) fields.push({ label: "Organization", value: v.ORG.replace(/;/g, " ") });
    if (v.TEL) fields.push({ label: "Phone", value: v.TEL });
    if (v.EMAIL) fields.push({ label: "Email", value: v.EMAIL });
    return { type: "Contact card", icon: "👤", fields, actions: [] };
  }

  if (/^geo:/i.test(text)) {
    const [lat, lng] = text.slice(4).split("?")[0].split(",");
    const la = Number(lat);
    const ln = Number(lng);
    const ok = Number.isFinite(la) && Number.isFinite(ln);
    return {
      type: "Location",
      icon: "📍",
      fields: [
        { label: "Latitude", value: lat || "" },
        { label: "Longitude", value: lng || "" },
      ],
      actions: ok
        ? [{ label: "View on map", href: `https://www.google.com/maps?q=${la},${ln}` }]
        : [],
      external: ok,
    };
  }

  const digitsOnly = /^\d+$/.test(text);
  const enc = encodeURIComponent(text);

  // Books (ISBN is an EAN-13 starting with 978 or 979)
  if (fmt === "EAN_13" && /^97[89]\d{10}$/.test(text)) {
    const fields: ParsedField[] = [
      { label: "ISBN-13", value: text },
      {
        label: "Check digit",
        value: hasValidCheckDigit(text) ? "Valid" : "Does not match",
      },
    ];
    const isbn10 = isbn13To10(text);
    if (isbn10) fields.splice(1, 0, { label: "ISBN-10", value: isbn10 });
    return {
      type: "Book (ISBN)",
      icon: "📖",
      fields,
      actions: [
        { label: "Find on Open Library", href: `https://openlibrary.org/isbn/${enc}`, primary: true },
        { label: "Search the web", href: `https://www.google.com/search?q=ISBN+${enc}` },
      ],
      external: true,
    };
  }

  // Retail product codes
  if (["EAN_13", "EAN_8", "UPC_A", "UPC_E"].includes(fmt) && digitsOnly) {
    const standard = fmt.replace("_", "-");
    const fields: ParsedField[] = [
      { label: "Standard", value: standard },
      { label: "Code", value: text },
    ];
    if (fmt !== "UPC_E") {
      fields.push({
        label: "Check digit",
        value: hasValidCheckDigit(text) ? "Valid" : "Does not match",
      });
    }
    if (fmt === "EAN_13" && text.startsWith("0")) {
      fields.push({ label: "UPC-A", value: text.slice(1) });
    }
    return {
      type: "Retail product code",
      icon: "🛒",
      fields,
      actions: [
        {
          label: "Look up product",
          href: `https://world.openfoodfacts.org/product/${enc}`,
          primary: true,
        },
        { label: "Search the web", href: `https://www.google.com/search?q=${enc}` },
      ],
      external: true,
    };
  }

  if (["CODE_128", "CODE_39", "CODE_93", "ITF", "CODABAR"].includes(fmt)) {
    return {
      type: "Logistics or inventory code",
      icon: "📦",
      fields: [{ label: "Length", value: `${text.length} characters` }],
      actions: [],
    };
  }

  if (digitsOnly) {
    return {
      type: "Numeric code",
      icon: "#",
      fields: [{ label: "Length", value: `${text.length} digits` }],
      actions: [],
    };
  }

  return { type: "Text", icon: "𝐓", fields: [], actions: [] };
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
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 1040;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.16);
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
    typeof r.format === "string" &&
    typeof r.date === "string"
  );
}

function createReader(preset: PresetKey) {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.POSSIBLE_FORMATS, PRESETS[preset].formats);
  hints.set(DecodeHintType.TRY_HARDER, true);
  return new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 80 });
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function BarcodeScanner() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resultPanelRef = useRef<HTMLElement>(null);
  const controlsRef = useRef<ScannerControls | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const handledRef = useRef(false);
  const startingRef = useRef(false);
  const lastScanRef = useRef<{ key: string; at: number }>({ key: "", at: 0 });
  const previewRef = useRef("");
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const settingsRef = useRef<Settings>(DEFAULT_SETTINGS);
  const presetRef = useRef<PresetKey>("all");

  const [mode, setMode] = useState<"camera" | "upload">("camera");
  const [preset, setPreset] = useState<PresetKey>("all");
  const [isScanning, setIsScanning] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isDecoding, setIsDecoding] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [toast, setToast] = useState<Toast | null>(null);
  const [result, setResult] = useState("");
  const [format, setFormat] = useState("");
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
  const [onlyPinned, setOnlyPinned] = useState(false);
  const [formatFilter, setFormatFilter] = useState("all");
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
      /* ignore invalid history */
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
      /* storage unavailable */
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
      /* may already be stopped */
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
        /* ignore */
      }
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  const saveResult = useCallback((text: string, barcodeFormat: string) => {
    const clean = text.trim();
    if (!clean) return;

    setResult(clean);
    setFormat(barcodeFormat);
    setShowSecrets(false);

    setHistory((current) => {
      const existing = current.find(
        (item) => item.text === clean && item.format === barcodeFormat
      );
      const record: ScanRecord = {
        id: existing?.id ?? `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        text: clean,
        format: barcodeFormat,
        date: new Date().toISOString(),
        pinned: existing?.pinned,
      };
      const next = [
        record,
        ...current.filter((item) => !(item.text === clean && item.format === barcodeFormat)),
      ];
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
    if (s.vibrate && typeof navigator.vibrate === "function") navigator.vibrate(60);
  }, []);

  const handleDecoded = useCallback(
    (text: string, formatName: string) => {
      const now = Date.now();
      const key = `${formatName}|${text}`;

      if (settingsRef.current.continuous) {
        const last = lastScanRef.current;
        if (last.key === key && now - last.at < DUPLICATE_WINDOW_MS) return;
      } else {
        if (handledRef.current) return;
        handledRef.current = true;
      }

      lastScanRef.current = { key, at: now };
      feedback();
      saveResult(text, formatName);
      showToast("Barcode scanned.", "ok");

      if (!settingsRef.current.continuous) stopCamera();
    },
    [feedback, saveResult, showToast, stopCamera]
  );

  const startCamera = useCallback(
    async (deviceOverride?: string) => {
      if (startingRef.current) return;

      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError("This browser can't access the camera. Upload a barcode image instead.");
        return;
      }

      startingRef.current = true;
      stopCamera();
      setCameraError("");
      setIsStarting(true);
      handledRef.current = false;

      const deviceId =
        (deviceOverride !== undefined ? deviceOverride : selectedCamera) || undefined;

      try {
        if (!videoRef.current) {
          throw new Error("Camera preview isn't ready. Please try again.");
        }

        const reader = createReader(presetRef.current);

        // Higher resolution makes thin 1D barcodes much easier to read.
        const constraints: MediaStreamConstraints = {
          audio: false,
          video: {
            ...(deviceId
              ? { deviceId: { exact: deviceId } }
              : { facingMode: { ideal: "environment" } }),
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        };

        const controls = await reader.decodeFromConstraints(
          constraints,
          videoRef.current,
          (decoded) => {
            if (decoded) {
              handleDecoded(decoded.getText(), getFormatName(decoded.getBarcodeFormat()));
            }
          }
        );

        controlsRef.current = controls;
        setIsScanning(true);

        const stream = videoRef.current?.srcObject as MediaStream | null;
        const track = stream?.getVideoTracks()[0] ?? null;
        trackRef.current = track;

        if (track) {
          const caps = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & {
            torch?: boolean;
            focusMode?: string[];
          };
          setTorchSupported(Boolean(caps.torch));

          if (caps.focusMode?.includes("continuous")) {
            track
              .applyConstraints({
                advanced: [{ focusMode: "continuous" } as unknown as MediaTrackConstraintSet],
              })
              .catch(() => undefined);
          }

          const activeId = track.getSettings().deviceId;
          if (activeId) setSelectedCamera(activeId);
        }

        try {
          const devices = await navigator.mediaDevices.enumerateDevices();
          setCameras(
            devices
              .filter((d) => d.kind === "videoinput")
              .map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Camera ${i + 1}` }))
          );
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
          setCameraError("No camera was found. Upload a barcode image instead.");
        } else if (err.name === "NotReadableError") {
          setCameraError("The camera is in use by another app. Close it and try again.");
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
    handleCameraChange(cameras[(index + 1) % cameras.length].deviceId);
  };

  const handlePresetChange = (key: PresetKey) => {
    presetRef.current = key;
    setPreset(key);
    if (isScanning) startCamera();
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
      setFormat("");
      setCameraError("");
      setIsDecoding(true);

      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
      const objectUrl = URL.createObjectURL(file);
      previewRef.current = objectUrl;
      setPreviewUrl(objectUrl);

      try {
        const reader = createReader(presetRef.current);
        const decoded = await reader.decodeFromImageUrl(objectUrl);
        feedback();
        saveResult(decoded.getText(), getFormatName(decoded.getBarcodeFormat()));
        showToast("Barcode scanned.", "ok");
      } catch {
        setUploadError(
          presetRef.current === "all"
            ? "No barcode found. Try a sharper image with the whole barcode visible."
            : `No ${PRESETS[presetRef.current].label.toLowerCase()} barcode found. Try "All formats" or a sharper image.`
        );
      } finally {
        setIsDecoding(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    },
    [feedback, saveResult, showToast, stopCamera]
  );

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

  const exportHistory = (type: "csv" | "json") => {
    if (!history.length) return;
    const stamp = new Date().toISOString().slice(0, 10);
    if (type === "json") {
      downloadFile(
        `toolsab-barcode-history-${stamp}.json`,
        JSON.stringify(history, null, 2),
        "application/json"
      );
    } else {
      const rows = [
        "content,format,type,scanned_at,pinned",
        ...history.map((item) =>
          [
            csvEscape(item.text),
            csvEscape(item.format),
            csvEscape(describe(item.text, item.format).type),
            csvEscape(item.date),
            item.pinned ? "yes" : "no",
          ].join(",")
        ),
      ];
      downloadFile(
        `toolsab-barcode-history-${stamp}.csv`,
        rows.join("\n"),
        "text/csv;charset=utf-8"
      );
    }
    showToast(`History exported as ${type.toUpperCase()}.`, "ok");
  };

  const reset = () => {
    stopCamera();
    setResult("");
    setFormat("");
    setCameraError("");
    setUploadError("");
    setToast(null);
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = "";
    setPreviewUrl("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const togglePin = (id: string) =>
    setHistory((c) => c.map((i) => (i.id === id ? { ...i, pinned: !i.pinned } : i)));

  const deleteItem = (id: string) => setHistory((c) => c.filter((i) => i.id !== id));

  const clearHistory = () => {
    setHistory((c) => c.filter((i) => i.pinned));
    setConfirm(null);
    showToast("History cleared. Pinned scans were kept.", "ok");
  };

  const loadHistoryItem = (item: ScanRecord) => {
    setResult(item.text);
    setFormat(item.format);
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
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConfirm(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm]);

  /* ---------------------------- Derived --------------------------- */

  const described = useMemo(() => (result ? describe(result, format) : null), [result, format]);
  const urlWarnings = useMemo(
    () => (result && isWebUrl(result) ? analyzeUrl(result) : null),
    [result]
  );

  const formatsInHistory = useMemo(
    () => Array.from(new Set(history.map((h) => h.format))).sort(),
    [history]
  );

  const filteredHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    return history
      .filter((i) => (onlyPinned ? i.pinned : true))
      .filter((i) => (formatFilter === "all" ? true : i.format === formatFilter))
      .filter((i) => !q || i.text.toLowerCase().includes(q))
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)));
  }, [history, search, onlyPinned, formatFilter]);

  const pinnedCount = history.filter((i) => i.pinned).length;

  /* ----------------------------- Render --------------------------- */

  return (
    <ToolShell title="Barcode Scanner" onReset={reset} wide>
      <div className="bcs">
        <div className="bcs-intro">
          <div className="bcs-intro-icon" aria-hidden="true">▥</div>
          <div className="bcs-intro-copy">
            <h2>Scan barcodes and QR codes in seconds</h2>
            <p>
              Reads product barcodes, book ISBNs, logistics labels and 2D codes from your
              camera, an image, or a pasted screenshot.
            </p>
          </div>
          <span className="bcs-private">
            <i /> Runs in your browser
          </span>
        </div>

        <div className="bcs-tabs" role="tablist" aria-label="Scanner method">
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

        <div className="bcs-formats" role="group" aria-label="Barcode types to look for">
          {(Object.keys(PRESETS) as PresetKey[]).map((key) => (
            <button
              key={key}
              type="button"
              className={preset === key ? "active" : ""}
              onClick={() => handlePresetChange(key)}
              aria-pressed={preset === key}
              title={PRESETS[key].hint}
            >
              {PRESETS[key].label}
            </button>
          ))}
          <span className="bcs-formats-hint">{PRESETS[preset].hint}</span>
        </div>

        <div className="bcs-grid">
          {/* Scanner */}
          <section className="bcs-panel">
            <div className="bcs-panel-heading">
              <div>
                <h3>{mode === "camera" ? "Camera scanner" : "Scan from an image"}</h3>
                <p>
                  {mode === "camera"
                    ? "Hold the barcode flat inside the frame, about 15 to 25 cm away."
                    : "Drop, choose or paste a picture that contains a barcode."}
                </p>
              </div>
              <span className={`bcs-status ${isScanning ? "live" : ""}`}>
                <i /> {isScanning ? "Scanning" : isDecoding ? "Reading" : "Ready"}
              </span>
            </div>

            {mode === "camera" ? (
              <>
                <div className="bcs-camera">
                  <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    className={isScanning ? "visible" : ""}
                  />
                  {!isScanning && (
                    <div className="bcs-camera-placeholder">
                      <div className="bcs-camera-symbol" aria-hidden="true">▥</div>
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
                      <div className="bcs-target" aria-hidden="true">
                        <span className="corner tl" />
                        <span className="corner tr" />
                        <span className="corner bl" />
                        <span className="corner br" />
                        <span className="bcs-target-line" />
                      </div>
                      <div className="bcs-camera-tools">
                        {torchSupported && (
                          <button
                            type="button"
                            className={`bcs-tool ${torchOn ? "on" : ""}`}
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
                            className="bcs-tool"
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
                  <div className="bcs-camera-select">
                    <label htmlFor="bcs-camera">Camera</label>
                    <select
                      id="bcs-camera"
                      value={selectedCamera}
                      onChange={(e) => handleCameraChange(e.target.value)}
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
                  <div className="bcs-error" role="alert">
                    {cameraError}
                  </div>
                )}

                <div className="bcs-actions">
                  {!isScanning ? (
                    <button
                      type="button"
                      className="bcs-primary"
                      onClick={() => startCamera()}
                      disabled={isStarting}
                    >
                      {isStarting ? "Starting camera…" : "Start camera"}
                    </button>
                  ) : (
                    <button type="button" className="bcs-stop" onClick={stopCamera}>
                      Stop scanning
                    </button>
                  )}
                </div>

                <div className="bcs-settings">
                  <label className="bcs-switch">
                    <input
                      type="checkbox"
                      checked={settings.continuous}
                      onChange={(e) => setSettings((s) => ({ ...s, continuous: e.target.checked }))}
                    />
                    <span className="bcs-switch-track" />
                    <span className="bcs-switch-text">
                      Keep scanning
                      <small>Scan a stack of items without restarting</small>
                    </span>
                  </label>
                  <label className="bcs-switch">
                    <input
                      type="checkbox"
                      checked={settings.sound}
                      onChange={(e) => setSettings((s) => ({ ...s, sound: e.target.checked }))}
                    />
                    <span className="bcs-switch-track" />
                    <span className="bcs-switch-text">
                      Beep on scan
                      <small>Play a short sound</small>
                    </span>
                  </label>
                  <label className="bcs-switch">
                    <input
                      type="checkbox"
                      checked={settings.vibrate}
                      onChange={(e) => setSettings((s) => ({ ...s, vibrate: e.target.checked }))}
                    />
                    <span className="bcs-switch-track" />
                    <span className="bcs-switch-text">
                      Vibrate on scan
                      <small>Mobile devices only</small>
                    </span>
                  </label>
                </div>

                <p className="bcs-hint">
                  The browser asks for camera access only when you press Start camera. HTTPS is
                  required outside localhost.
                </p>
              </>
            ) : (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
                  className="bcs-hidden"
                  onChange={(e) => scanUploadedFile(e.target.files?.[0])}
                />

                <div
                  role="button"
                  tabIndex={0}
                  aria-disabled={isDecoding}
                  className={`bcs-upload ${isDragging ? "dragging" : ""}`}
                  onClick={() => !isDecoding && fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      if (!isDecoding) fileInputRef.current?.click();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={onDrop}
                >
                  {previewUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={previewUrl} alt="Selected barcode" />
                  ) : (
                    <>
                      <span className="bcs-upload-icon" aria-hidden="true">↑</span>
                      <strong>
                        {isDecoding
                          ? "Reading image…"
                          : isDragging
                          ? "Drop the image here"
                          : "Drop an image or click to choose"}
                      </strong>
                      <span className="bcs-upload-sub">
                        PNG, JPG, WebP, GIF or BMP, up to 15 MB. You can also paste with Ctrl/Cmd +
                        V.
                      </span>
                    </>
                  )}
                  {isDecoding && previewUrl && (
                    <div className="bcs-decoding">
                      <span /> Reading image…
                    </div>
                  )}
                </div>

                {uploadError && (
                  <div className="bcs-error" role="alert">
                    {uploadError}
                  </div>
                )}

                <div className="bcs-actions">
                  <button
                    type="button"
                    className="bcs-primary"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isDecoding}
                  >
                    {isDecoding
                      ? "Scanning image…"
                      : previewUrl
                      ? "Choose another image"
                      : "Choose image"}
                  </button>
                </div>
                <p className="bcs-hint">
                  Your image is read locally in your browser and never uploaded.
                </p>
              </>
            )}
          </section>

          {/* Result */}
          <section className="bcs-panel" ref={resultPanelRef}>
            <div className="bcs-panel-heading">
              <div>
                <h3>Decoded result</h3>
                <p>What the barcode contains.</p>
              </div>
              {result && <span className="bcs-done">✓ Scanned</span>}
            </div>

            {result && described ? (
              <div className="bcs-result">
                <div className="bcs-info-row">
                  <div className="bcs-info-icon" aria-hidden="true">{described.icon}</div>
                  <div>
                    <small>Content type</small>
                    <strong>{described.type}</strong>
                  </div>
                  <span className="bcs-format-badge">{format || "Barcode"}</span>
                </div>

                {described.fields.length > 0 && (
                  <dl className="bcs-fields">
                    {described.fields.map((field) => (
                      <div className="bcs-field" key={field.label}>
                        <dt>{field.label}</dt>
                        <dd>
                          <span
                            className={
                              field.value === "Valid"
                                ? "bcs-good"
                                : field.value === "Does not match"
                                ? "bcs-bad"
                                : undefined
                            }
                          >
                            {field.secret && !showSecrets
                              ? "••••••••"
                              : field.value === "Valid"
                              ? "✓ Valid"
                              : field.value}
                          </span>
                          {field.secret && (
                            <button
                              type="button"
                              className="bcs-link-button"
                              onClick={() => setShowSecrets((v) => !v)}
                            >
                              {showSecrets ? "Hide" : "Show"}
                            </button>
                          )}
                          <button
                            type="button"
                            className="bcs-link-button"
                            onClick={() => copyText(field.value, `${field.label} copied.`)}
                          >
                            Copy
                          </button>
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}

                <div className="bcs-decoded">
                  <label>Raw content</label>
                  <div>{result}</div>
                </div>

                {urlWarnings && (
                  <div className={`bcs-url-check ${urlWarnings.length ? "warn" : "ok"}`}>
                    <strong>
                      {urlWarnings.length ? "Check this link before opening" : "No obvious red flags"}
                    </strong>
                    {urlWarnings.length ? (
                      <ul>
                        {urlWarnings.map((w) => (
                          <li key={w}>{w}</li>
                        ))}
                      </ul>
                    ) : (
                      <span>
                        This is a basic check only. Open links from unknown sources with care.
                      </span>
                    )}
                  </div>
                )}

                <div className="bcs-result-actions">
                  <button type="button" className="bcs-primary" onClick={() => copyText(result)}>
                    Copy result
                  </button>
                  {isWebUrl(result) && (
                    <button
                      type="button"
                      className="bcs-accent"
                      onClick={() => setConfirm({ kind: "open", url: result })}
                    >
                      Open website ↗
                    </button>
                  )}
                  {described.actions.map((action) => (
                    <a
                      key={action.label}
                      className="bcs-accent"
                      href={action.href}
                      target={action.href.startsWith("http") ? "_blank" : undefined}
                      rel="noopener noreferrer"
                    >
                      {action.label}
                      {action.href.startsWith("http") ? " ↗" : ""}
                    </a>
                  ))}
                  <button
                    type="button"
                    className="bcs-secondary"
                    onClick={() =>
                      downloadFile("toolsab-barcode-result.txt", result, "text/plain;charset=utf-8")
                    }
                  >
                    Download TXT
                  </button>
                  <button type="button" className="bcs-secondary" onClick={() => shareResult(result)}>
                    Share
                  </button>
                </div>

                {described.external && (
                  <p className="bcs-hint bcs-hint-tight">
                    Lookup buttons open another website and send it this code. Nothing is sent
                    unless you press one.
                  </p>
                )}
              </div>
            ) : (
              <div className="bcs-empty">
                <div className="bcs-empty-icon" aria-hidden="true">▥</div>
                <strong>Nothing scanned yet</strong>
                <span>
                  Start the camera or add an image. Product codes, ISBNs, links, Wi-Fi and contacts
                  are recognised automatically.
                </span>
              </div>
            )}
          </section>
        </div>

        {/* History */}
        <section className="bcs-history">
          <div className="bcs-history-heading">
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
            <div className="bcs-history-tools">
              <button
                type="button"
                className="bcs-small-button"
                onClick={() => exportHistory("csv")}
                disabled={!history.length}
              >
                Export CSV
              </button>
              <button
                type="button"
                className="bcs-small-button"
                onClick={() => exportHistory("json")}
                disabled={!history.length}
              >
                Export JSON
              </button>
              <button
                type="button"
                className="bcs-small-button danger"
                onClick={() => setConfirm({ kind: "clear" })}
                disabled={!history.length}
              >
                Clear history
              </button>
            </div>
          </div>

          {history.length > 0 && (
            <div className="bcs-history-filters">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search your scans"
                aria-label="Search scans"
              />
              <select
                value={formatFilter}
                onChange={(e) => setFormatFilter(e.target.value)}
                aria-label="Filter by format"
              >
                <option value="all">All formats</option>
                {formatsInHistory.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
              <div className="bcs-chips" role="group" aria-label="Pinned filter">
                <button
                  type="button"
                  className={!onlyPinned ? "active" : ""}
                  onClick={() => setOnlyPinned(false)}
                >
                  All
                </button>
                <button
                  type="button"
                  className={onlyPinned ? "active" : ""}
                  onClick={() => setOnlyPinned(true)}
                >
                  Pinned
                </button>
              </div>
            </div>
          )}

          {filteredHistory.length ? (
            <div className="bcs-history-list">
              {filteredHistory.map((item) => (
                <div className="bcs-history-item" key={item.id}>
                  <div className="bcs-history-icon" aria-hidden="true">
                    {describe(item.text, item.format).icon}
                  </div>
                  <button
                    type="button"
                    className="bcs-history-info"
                    onClick={() => loadHistoryItem(item)}
                    title="Show this scan"
                  >
                    <strong>{item.text}</strong>
                    <span>
                      {item.format} · {describe(item.text, item.format).type} ·{" "}
                      {new Date(item.date).toLocaleString()}
                    </span>
                  </button>
                  <div className="bcs-history-buttons">
                    <button
                      type="button"
                      className={`bcs-icon-button ${item.pinned ? "pinned" : ""}`}
                      onClick={() => togglePin(item.id)}
                      aria-label={item.pinned ? "Unpin scan" : "Pin scan"}
                      aria-pressed={Boolean(item.pinned)}
                      title={item.pinned ? "Unpin" : "Pin"}
                    >
                      {item.pinned ? "★" : "☆"}
                    </button>
                    <button
                      type="button"
                      className="bcs-history-copy"
                      onClick={() => copyText(item.text)}
                      aria-label="Copy saved scan"
                    >
                      Copy
                    </button>
                    <button
                      type="button"
                      className="bcs-icon-button"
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
            <div className="bcs-history-empty">
              {history.length ? "No scans match your filters." : "Scanned codes will be listed here."}
            </div>
          )}
        </section>

        <div className="bcs-privacy">
          <span aria-hidden="true">✓</span>
          <div>
            <strong>Private by design</strong>
            <p>
              Decoding happens on your device. Scan history and settings are stored only in this
              browser&apos;s local storage.
            </p>
          </div>
        </div>

        {confirm && (
          <div className="bcs-modal-backdrop" onClick={() => setConfirm(null)} role="presentation">
            <div
              className="bcs-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="bcs-modal-title"
              onClick={(e) => e.stopPropagation()}
            >
              {confirm.kind === "open" ? (
                <>
                  <h4 id="bcs-modal-title">Open this website?</h4>
                  <p>
                    Codes can hide unsafe or misleading links. Only continue if you trust where this
                    code came from.
                  </p>
                  <div className="bcs-modal-url">{confirm.url}</div>
                  <div className="bcs-modal-actions">
                    <button type="button" className="bcs-secondary" onClick={() => setConfirm(null)}>
                      Cancel
                    </button>
                    <button type="button" className="bcs-primary" onClick={confirmOpen}>
                      Open website
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <h4 id="bcs-modal-title">Clear scan history?</h4>
                  <p>This removes all saved scans from this browser. Pinned scans are kept.</p>
                  <div className="bcs-modal-actions">
                    <button type="button" className="bcs-secondary" onClick={() => setConfirm(null)}>
                      Cancel
                    </button>
                    <button type="button" className="bcs-stop" onClick={clearHistory}>
                      Clear history
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {toast && (
          <div className={`bcs-toast ${toast.kind}`} role="status" aria-live="polite" key={toast.id}>
            {toast.text}
          </div>
        )}
      </div>

      <style jsx global>{`
        .bcs {
          --bcs-accent: #ff5a1f;
          --bcs-accent-dark: #e24a12;
          --bcs-accent-soft: #fff0e9;
          --bcs-ink: #1d212b;
          --bcs-muted: #6f7787;
          --bcs-line: #e8ebf0;
          --bcs-bg: #f7f8fa;
          --bcs-green: #1f8a5b;
          --bcs-green-soft: #e8f8ef;
          --bcs-red: #c4392a;
          --bcs-red-soft: #fff3f0;
          --bcs-amber: #8a5a12;
          --bcs-amber-soft: #fffaf0;
          position: relative;
          width: 100%;
          color: var(--bcs-ink);
          font-family: inherit;
        }
        .bcs * { box-sizing: border-box; }
        .bcs button, .bcs input, .bcs select { font: inherit; }
        .bcs button:focus-visible, .bcs a:focus-visible, .bcs input:focus-visible,
        .bcs select:focus-visible, .bcs-upload:focus-visible {
          outline: 2px solid var(--bcs-accent);
          outline-offset: 2px;
        }

        .bcs-intro {
          display: flex; align-items: center; gap: 16px;
          padding: 20px 22px; margin-bottom: 18px;
          border: 1px solid var(--bcs-line); border-radius: 18px;
          background: linear-gradient(120deg, #fff 55%, #fff4ee 100%);
        }
        .bcs-intro-icon {
          display: grid; place-items: center; flex: 0 0 52px;
          width: 52px; height: 52px; border-radius: 15px;
          background: linear-gradient(145deg, #ff7a45, #ff4d12);
          color: #fff; font-size: 29px; box-shadow: 0 8px 18px #ff5a1f33;
        }
        .bcs-intro-copy { min-width: 0; }
        .bcs-intro h2 { margin: 0 0 5px; font-size: 19px; font-weight: 750; letter-spacing: -0.01em; }
        .bcs-intro p, .bcs-panel-heading p, .bcs-history-heading p {
          margin: 0; color: var(--bcs-muted); font-size: 13px; line-height: 1.55;
        }
        .bcs-private { margin-left: auto; white-space: nowrap; color: var(--bcs-green); font-size: 12px; font-weight: 700; }
        .bcs-private i, .bcs-status i {
          display: inline-block; width: 7px; height: 7px; margin-right: 6px;
          border-radius: 50%; background: #25a56d;
        }

        .bcs-tabs {
          display: flex; gap: 6px; padding: 5px; margin-bottom: 14px;
          border: 1px solid var(--bcs-line); border-radius: 13px; background: var(--bcs-bg);
        }
        .bcs-tabs button {
          flex: 1; min-height: 44px; border: 0; border-radius: 10px;
          background: transparent; color: #667084; font-size: 13px; font-weight: 700;
          cursor: pointer; transition: background .15s ease, color .15s ease;
        }
        .bcs-tabs button:hover { color: var(--bcs-ink); }
        .bcs-tabs button.active { background: #fff; color: var(--bcs-accent); box-shadow: 0 1px 5px #1b263514; }
        .bcs-tabs button span { margin-right: 6px; font-size: 15px; }

        .bcs-formats { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 16px; }
        .bcs-formats button {
          height: 34px; padding: 0 14px; border: 1px solid #e1e4e9; border-radius: 20px;
          background: #fff; color: #5f6673; font-size: 12px; font-weight: 700; cursor: pointer;
          transition: border-color .15s ease, background .15s ease;
        }
        .bcs-formats button:hover { border-color: #cfd4dc; }
        .bcs-formats button.active { background: var(--bcs-accent-soft); border-color: #ffd0bb; color: var(--bcs-accent-dark); }
        .bcs-formats-hint { color: #8a919d; font-size: 12px; margin-left: 4px; }

        .bcs-grid {
          display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, .95fr);
          gap: 16px; align-items: start;
        }
        .bcs-panel, .bcs-history {
          min-width: 0; padding: 20px; border: 1px solid var(--bcs-line);
          border-radius: 18px; background: #fff;
        }
        .bcs-panel-heading, .bcs-history-heading {
          display: flex; align-items: flex-start; justify-content: space-between;
          gap: 12px; margin-bottom: 15px;
        }
        .bcs-panel-heading h3, .bcs-history-heading h3 { margin: 0 0 4px; font-size: 16px; font-weight: 750; }
        .bcs-status, .bcs-done {
          flex: 0 0 auto; padding: 6px 10px; border-radius: 20px;
          background: #f1f2f5; color: #6d7481; font-size: 11px; font-weight: 700;
        }
        .bcs-status.live, .bcs-done { background: var(--bcs-green-soft); color: var(--bcs-green); }
        .bcs-status.live i { animation: bcs-pulse 1.4s ease-in-out infinite; }
        @keyframes bcs-pulse { 50% { opacity: .35; } }

        .bcs-camera {
          position: relative; display: grid; place-items: center; overflow: hidden;
          width: 100%; aspect-ratio: 4 / 3; min-height: 240px; border-radius: 14px;
          background: radial-gradient(circle at 50% 30%, #232a36, #12161d);
        }
        .bcs-camera video {
          position: absolute; inset: 0; width: 100%; height: 100%;
          object-fit: cover; opacity: 0; transition: opacity .2s ease;
        }
        .bcs-camera video.visible { opacity: 1; }
        .bcs-camera-placeholder {
          position: relative; display: flex; flex-direction: column; align-items: center;
          gap: 8px; padding: 20px; color: #fff; text-align: center;
        }
        .bcs-camera-symbol {
          display: grid; place-items: center; width: 66px; height: 66px; margin-bottom: 6px;
          border: 1px solid #ffffff2e; border-radius: 19px; color: #ff8b60; font-size: 38px;
        }
        .bcs-camera-placeholder strong { font-size: 14px; }
        .bcs-camera-placeholder span { color: #aeb5c1; font-size: 12px; max-width: 240px; line-height: 1.5; }
        .bcs-target {
          position: absolute; top: 50%; left: 50%; width: 84%; height: 34%;
          transform: translate(-50%, -50%); pointer-events: none;
          border-radius: 10px; box-shadow: 0 0 0 999px #0a0d1259;
        }
        .bcs-target .corner { position: absolute; width: 26px; height: 26px; border-color: #ff713d; border-style: solid; }
        .bcs-target .tl { top: 0; left: 0; border-width: 3px 0 0 3px; border-radius: 9px 0 0; }
        .bcs-target .tr { top: 0; right: 0; border-width: 3px 3px 0 0; border-radius: 0 9px 0 0; }
        .bcs-target .bl { bottom: 0; left: 0; border-width: 0 0 3px 3px; border-radius: 0 0 0 9px; }
        .bcs-target .br { right: 0; bottom: 0; border-width: 0 3px 3px 0; border-radius: 0 0 9px; }
        .bcs-target-line {
          position: absolute; left: 4%; width: 92%; height: 2px; border-radius: 2px;
          background: #ff713d; box-shadow: 0 0 12px #ff713d;
          animation: bcs-scan 1.8s ease-in-out infinite alternate;
        }
        @keyframes bcs-scan { from { top: 10%; } to { top: 90%; } }
        .bcs-camera-tools { position: absolute; right: 10px; bottom: 10px; display: flex; gap: 8px; }
        .bcs-tool {
          min-height: 34px; padding: 0 12px; border: 1px solid #ffffff40; border-radius: 20px;
          background: #12161dcc; color: #fff; font-size: 12px; font-weight: 700; cursor: pointer;
          backdrop-filter: blur(6px);
        }
        .bcs-tool.on { background: #ff5a1f; border-color: #ff5a1f; }
        .bcs-camera-select { display: flex; align-items: center; gap: 9px; margin-top: 13px; }
        .bcs-camera-select label { color: #5f6673; font-size: 12px; font-weight: 700; }
        .bcs-camera-select select {
          flex: 1; min-width: 0; height: 38px; padding: 0 10px; border: 1px solid #e1e4e9;
          border-radius: 9px; background: #fff; color: #333; font-size: 12px;
        }
        .bcs-actions { display: flex; gap: 9px; margin-top: 14px; }

        .bcs-primary, .bcs-stop, .bcs-secondary, .bcs-accent {
          display: inline-flex; align-items: center; justify-content: center;
          min-height: 44px; padding: 0 18px; border: 1px solid transparent; border-radius: 11px;
          font-size: 13px; font-weight: 750; text-decoration: none; cursor: pointer;
          transition: background .15s ease, transform .1s ease, border-color .15s ease;
        }
        .bcs-primary:active, .bcs-stop:active, .bcs-secondary:active, .bcs-accent:active { transform: scale(.98); }
        .bcs-actions .bcs-primary, .bcs-actions .bcs-stop { flex: 1; }
        .bcs-primary { background: var(--bcs-accent); color: #fff; box-shadow: 0 6px 14px #ff5a1f2e; }
        .bcs-primary:hover { background: var(--bcs-accent-dark); }
        .bcs-stop { background: var(--bcs-red-soft); color: var(--bcs-red); border-color: #ffd9d0; }
        .bcs-stop:hover { background: #ffe8e2; }
        .bcs-secondary { background: #fff; color: #414957; border-color: #dfe3e9; }
        .bcs-secondary:hover { border-color: #c9ced7; background: var(--bcs-bg); }
        .bcs-accent { background: var(--bcs-accent-soft); color: var(--bcs-accent-dark); border-color: #ffd8c7; }
        .bcs-accent:hover { background: #ffe6da; }
        .bcs-primary:disabled, .bcs-small-button:disabled { opacity: .5; cursor: not-allowed; box-shadow: none; }

        .bcs-small-button, .bcs-history-copy, .bcs-icon-button {
          border: 1px solid #e4e6eb; border-radius: 9px; padding: 8px 11px; background: #fff;
          color: #555e6c; font-size: 11px; font-weight: 700; cursor: pointer;
          transition: border-color .15s ease, background .15s ease;
        }
        .bcs-small-button:hover:not(:disabled), .bcs-history-copy:hover, .bcs-icon-button:hover { background: var(--bcs-bg); border-color: #d3d7de; }
        .bcs-small-button.danger { color: var(--bcs-red); }
        .bcs-icon-button { width: 32px; height: 32px; padding: 0; font-size: 13px; }
        .bcs-icon-button.pinned { color: #e09a00; border-color: #f5dfb5; background: var(--bcs-amber-soft); }

        .bcs-hint { margin: 12px 0 0; color: #858c98; font-size: 11px; line-height: 1.55; }
        .bcs-hint-tight { margin-top: 0; }
        .bcs-error {
          margin-top: 12px; padding: 11px 13px; border: 1px solid #ffd7cf; border-radius: 10px;
          background: var(--bcs-red-soft); color: #b03a28; font-size: 12px; line-height: 1.5;
        }

        .bcs-settings {
          display: flex; flex-direction: column; gap: 4px; margin-top: 16px;
          padding-top: 14px; border-top: 1px solid #f0f1f3;
        }
        .bcs-switch { position: relative; display: flex; align-items: center; gap: 12px; padding: 7px 0; cursor: pointer; }
        .bcs-switch input { position: absolute; opacity: 0; width: 1px; height: 1px; }
        .bcs-switch-track {
          position: relative; flex: 0 0 38px; height: 22px; border-radius: 20px;
          background: #d6dae1; transition: background .18s ease;
        }
        .bcs-switch-track::after {
          content: ""; position: absolute; top: 3px; left: 3px; width: 16px; height: 16px;
          border-radius: 50%; background: #fff; box-shadow: 0 1px 3px #0003;
          transition: transform .18s ease;
        }
        .bcs-switch input:checked + .bcs-switch-track { background: var(--bcs-accent); }
        .bcs-switch input:checked + .bcs-switch-track::after { transform: translateX(16px); }
        .bcs-switch input:focus-visible + .bcs-switch-track { outline: 2px solid var(--bcs-accent); outline-offset: 2px; }
        .bcs-switch-text { display: flex; flex-direction: column; font-size: 13px; font-weight: 650; }
        .bcs-switch-text small { color: #8a919d; font-size: 11px; font-weight: 500; margin-top: 1px; }

        .bcs-hidden { display: none; }
        .bcs-upload {
          position: relative; display: flex; flex-direction: column; align-items: center;
          justify-content: center; gap: 10px; width: 100%; min-height: 280px; padding: 22px;
          overflow: hidden; border: 1.5px dashed #d3d8e0; border-radius: 14px;
          background: #fafbfc; color: #303744; text-align: center; cursor: pointer;
          transition: border-color .15s ease, background .15s ease;
        }
        .bcs-upload:hover, .bcs-upload.dragging { border-color: var(--bcs-accent); background: #fffaf7; }
        .bcs-upload[aria-disabled="true"] { cursor: progress; }
        .bcs-upload img { display: block; max-width: 100%; max-height: 250px; object-fit: contain; border-radius: 8px; }
        .bcs-upload strong { font-size: 14px; }
        .bcs-upload-sub { max-width: 280px; color: #818896; font-size: 11px; line-height: 1.55; }
        .bcs-upload-icon {
          display: grid; place-items: center; width: 56px; height: 56px; border-radius: 16px;
          background: var(--bcs-accent-soft); color: var(--bcs-accent); font-size: 30px;
        }
        .bcs-decoding {
          position: absolute; inset: auto 12px 12px 12px; padding: 9px 12px; border-radius: 10px;
          background: #12161de6; color: #fff; font-size: 12px; font-weight: 700;
        }
        .bcs-decoding span {
          display: inline-block; width: 10px; height: 10px; margin-right: 8px;
          border: 2px solid #ffffff55; border-top-color: #fff; border-radius: 50%;
          animation: bcs-spin .7s linear infinite; vertical-align: -1px;
        }
        @keyframes bcs-spin { to { transform: rotate(360deg); } }

        .bcs-result { display: flex; flex-direction: column; gap: 13px; }
        .bcs-info-row {
          display: flex; align-items: center; gap: 11px; padding: 11px 12px;
          border: 1px solid #edf0f3; border-radius: 12px; background: #fafbfc;
        }
        .bcs-info-icon {
          display: grid; place-items: center; flex: 0 0 38px; height: 38px; border-radius: 10px;
          background: var(--bcs-accent-soft); color: var(--bcs-accent); font-size: 19px;
        }
        .bcs-info-row small, .bcs-info-row strong { display: block; }
        .bcs-info-row small { margin-bottom: 2px; color: #818896; font-size: 11px; }
        .bcs-info-row strong { font-size: 13px; }
        .bcs-format-badge {
          margin-left: auto; padding: 5px 10px; border-radius: 20px; background: #1d212b;
          color: #fff; font-size: 11px; font-weight: 700; white-space: nowrap;
        }
        .bcs-fields { margin: 0; border: 1px solid #edf0f3; border-radius: 12px; overflow: hidden; }
        .bcs-field {
          display: grid; grid-template-columns: 96px minmax(0, 1fr); gap: 10px; align-items: center;
          padding: 10px 12px; border-top: 1px solid #f0f1f3;
        }
        .bcs-field:first-child { border-top: 0; }
        .bcs-field dt { color: #818896; font-size: 11px; font-weight: 700; }
        .bcs-field dd { display: flex; align-items: center; gap: 8px; min-width: 0; margin: 0; font-size: 12px; }
        .bcs-field dd > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
        .bcs-good { color: var(--bcs-green); font-weight: 700; }
        .bcs-bad { color: var(--bcs-red); font-weight: 700; }
        .bcs-link-button {
          flex: 0 0 auto; padding: 2px 4px; border: 0; background: transparent;
          color: var(--bcs-accent-dark); font-size: 11px; font-weight: 700; cursor: pointer;
        }
        .bcs-link-button:hover { text-decoration: underline; }
        .bcs-decoded {
          min-height: 80px; max-height: 220px; overflow: auto; padding: 12px;
          border: 1px solid #e8ebef; border-radius: 12px; background: #fff;
        }
        .bcs-decoded label { display: block; margin-bottom: 8px; color: #818896; font-size: 11px; font-weight: 700; }
        .bcs-decoded div { overflow-wrap: anywhere; white-space: pre-wrap; color: #303744; font-size: 12px; line-height: 1.65; }
        .bcs-url-check { display: flex; flex-direction: column; gap: 5px; padding: 11px 13px; border-radius: 11px; font-size: 11px; line-height: 1.5; }
        .bcs-url-check strong { font-size: 12px; }
        .bcs-url-check ul { margin: 0; padding-left: 16px; }
        .bcs-url-check.warn { border: 1px solid #f5dfb5; background: var(--bcs-amber-soft); color: var(--bcs-amber); }
        .bcs-url-check.ok { border: 1px solid #d5eddf; background: #f5fbf7; color: #2a6a4b; }
        .bcs-result-actions { display: flex; flex-wrap: wrap; gap: 8px; }
        .bcs-result-actions > * { flex: 1 1 auto; }

        .bcs-empty {
          display: flex; flex-direction: column; align-items: center; justify-content: center;
          min-height: 280px; padding: 25px; text-align: center;
        }
        .bcs-empty-icon {
          display: grid; place-items: center; width: 64px; height: 64px; margin-bottom: 14px;
          border-radius: 19px; background: #f4f5f7; color: #a1a7b1; font-size: 36px;
        }
        .bcs-empty strong { margin-bottom: 7px; font-size: 14px; }
        .bcs-empty span { max-width: 280px; color: #858c98; font-size: 12px; line-height: 1.6; }

        .bcs-history { margin-top: 16px; }
        .bcs-history-heading { align-items: center; flex-wrap: wrap; }
        .bcs-history-tools { display: flex; flex-wrap: wrap; gap: 7px; }
        .bcs-history-filters { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; }
        .bcs-history-filters input {
          flex: 1; min-width: 160px; height: 38px; padding: 0 12px; border: 1px solid #e1e4e9;
          border-radius: 10px; background: #fff; color: var(--bcs-ink); font-size: 12px;
        }
        .bcs-history-filters select {
          height: 38px; padding: 0 10px; border: 1px solid #e1e4e9; border-radius: 10px;
          background: #fff; color: var(--bcs-ink); font-size: 12px;
        }
        .bcs-chips { display: flex; gap: 6px; }
        .bcs-chips button {
          height: 34px; padding: 0 14px; border: 1px solid #e1e4e9; border-radius: 20px;
          background: #fff; color: #5f6673; font-size: 12px; font-weight: 700; cursor: pointer;
        }
        .bcs-chips button.active { background: var(--bcs-accent-soft); border-color: #ffd8c7; color: var(--bcs-accent-dark); }
        .bcs-history-list { display: flex; flex-direction: column; }
        .bcs-history-item { display: flex; align-items: center; gap: 11px; min-width: 0; padding: 11px 0; border-top: 1px solid #f0f1f3; }
        .bcs-history-icon {
          display: grid; place-items: center; flex: 0 0 38px; height: 38px; border-radius: 10px;
          background: var(--bcs-accent-soft); color: var(--bcs-accent); font-size: 17px;
        }
        .bcs-history-info {
          display: flex; flex: 1; flex-direction: column; min-width: 0; gap: 4px; padding: 0;
          border: 0; background: transparent; text-align: left; cursor: pointer;
        }
        .bcs-history-info strong {
          overflow: hidden; color: #303744; font-size: 12px; font-weight: 650;
          text-overflow: ellipsis; white-space: nowrap;
        }
        .bcs-history-info span { color: #89909b; font-size: 11px; }
        .bcs-history-buttons { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; }
        .bcs-history-empty { padding: 24px 10px; border-top: 1px solid #f0f1f3; color: #8a919d; font-size: 12px; text-align: center; }

        .bcs-privacy {
          display: flex; align-items: flex-start; gap: 12px; margin-top: 16px; padding: 15px 17px;
          border: 1px solid #dcefe4; border-radius: 14px; background: #f5fbf7;
        }
        .bcs-privacy > span {
          display: grid; place-items: center; flex: 0 0 26px; height: 26px; border-radius: 50%;
          background: #dff3e7; color: var(--bcs-green); font-size: 13px; font-weight: 800;
        }
        .bcs-privacy strong { color: #286c4d; font-size: 12px; }
        .bcs-privacy p { margin: 4px 0 0; color: #648170; font-size: 11px; line-height: 1.55; }

        .bcs-modal-backdrop {
          position: fixed; inset: 0; z-index: 1000; display: grid; place-items: center; padding: 18px;
          background: #0f131a80; backdrop-filter: blur(3px); animation: bcs-fade .15s ease;
        }
        .bcs-modal {
          width: 100%; max-width: 420px; padding: 22px; border-radius: 18px; background: #fff;
          box-shadow: 0 24px 60px #0f131a40; animation: bcs-pop .18s ease;
        }
        .bcs-modal h4 { margin: 0 0 8px; font-size: 17px; font-weight: 750; }
        .bcs-modal p { margin: 0 0 14px; color: var(--bcs-muted); font-size: 13px; line-height: 1.6; }
        .bcs-modal-url {
          margin-bottom: 18px; padding: 11px 12px; max-height: 110px; overflow: auto;
          border: 1px solid var(--bcs-line); border-radius: 10px; background: var(--bcs-bg);
          color: #303744; font-size: 12px; line-height: 1.55; overflow-wrap: anywhere;
        }
        .bcs-modal-actions { display: flex; justify-content: flex-end; gap: 9px; }
        @keyframes bcs-fade { from { opacity: 0; } to { opacity: 1; } }
        @keyframes bcs-pop { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: none; } }
        .bcs-toast {
          position: fixed; left: 50%; bottom: 24px; z-index: 1100; max-width: calc(100vw - 32px);
          padding: 11px 18px; transform: translateX(-50%); border-radius: 12px; background: #1d212b;
          color: #fff; font-size: 13px; font-weight: 650; box-shadow: 0 12px 30px #0f131a40;
          animation: bcs-toast-in .2s ease;
        }
        .bcs-toast.ok { border-left: 4px solid #3ecf8e; }
        .bcs-toast.error { border-left: 4px solid #ff6b57; }
        .bcs-toast.info { border-left: 4px solid #6aa7ff; }
        @keyframes bcs-toast-in { from { opacity: 0; transform: translate(-50%, 10px); } to { opacity: 1; transform: translate(-50%, 0); } }

        @media (max-width: 760px) {
          .bcs-grid { grid-template-columns: 1fr; }
          .bcs-private { display: none; }
        }
        @media (max-width: 480px) {
          .bcs-intro { align-items: flex-start; padding: 15px; }
          .bcs-intro-icon { width: 42px; height: 42px; flex-basis: 42px; font-size: 24px; }
          .bcs-intro h2 { font-size: 16px; }
          .bcs-intro p { font-size: 12px; }
          .bcs-panel, .bcs-history { padding: 14px; }
          .bcs-camera { min-height: 220px; }
          .bcs-upload, .bcs-empty { min-height: 230px; }
          .bcs-result-actions > * { flex: 1 1 100%; }
          .bcs-field { grid-template-columns: 1fr; gap: 3px; }
          .bcs-history-item { flex-wrap: wrap; }
          .bcs-history-buttons { margin-left: 49px; }
          .bcs-formats-hint { flex-basis: 100%; margin-left: 0; }
          .bcs-modal-actions { flex-direction: column-reverse; }
          .bcs-modal-actions > * { width: 100%; }
        }
        @media (prefers-reduced-motion: reduce) {
          .bcs-target-line, .bcs-status.live i, .bcs-decoding span { animation: none; }
          .bcs-modal, .bcs-modal-backdrop, .bcs-toast { animation: none; }
        }
      `}</style>
    </ToolShell>
  );
}