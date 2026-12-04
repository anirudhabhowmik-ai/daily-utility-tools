"use client";

import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import QRCode from "qrcode";
import ToolShell from "../ToolShell";

type SecurityType = "WPA" | "WEP" | "nopass";
type DotStyle = "square" | "rounded" | "dots";
type EyeStyle = "square" | "rounded";
type ECLevel = "M" | "Q" | "H";
type LogoMode = "none" | "wifi" | "custom";
type Layout = "qr" | "card";
type Tab = "network" | "design" | "card";

const ACCENT = "#ff5a1f";

const PRESETS = [
  { name: "Midnight", fg: "#111827", bg: "#ffffff", eye: "#111827" },
  { name: "Ember", fg: "#1f2937", bg: "#ffffff", eye: "#c2410c" },
  { name: "Rust", fg: "#7c2d12", bg: "#fff7ed", eye: "#7c2d12" },
  { name: "Ocean", fg: "#0c4a6e", bg: "#f0f9ff", eye: "#075985" },
  { name: "Forest", fg: "#14532d", bg: "#f0fdf4", eye: "#166534" },
  { name: "Royal", fg: "#3b0764", bg: "#faf5ff", eye: "#6b21a8" },
];

const DEFAULTS = {
  ssid: "",
  password: "",
  security: "WPA" as SecurityType,
  hidden: false,
  foreground: "#111827",
  background: "#ffffff",
  eyeColor: "#111827",
  dotStyle: "square" as DotStyle,
  eyeStyle: "square" as EyeStyle,
  ecLevel: "Q" as ECLevel,
  size: 1000,
  margin: 4,
  logoMode: "none" as LogoMode,
  layout: "qr" as Layout,
  title: "Free WiFi",
  subtitle: "Scan with your camera to connect",
  showName: true,
  showPassword: false,
};

type Settings = typeof DEFAULTS;

/* ---------- WiFi payload and validation ---------- */

function escapeWifiValue(value: string) {
  return value.replace(/([\\;,:"])/g, "\\$1");
}

function createWifiPayload(s: Settings) {
  let payload = `WIFI:T:${s.security};S:${escapeWifiValue(s.ssid)};`;
  if (s.security !== "nopass") payload += `P:${escapeWifiValue(s.password)};`;
  if (s.hidden) payload += "H:true;";
  return `${payload};`;
}

const byteLength = (value: string) => new TextEncoder().encode(value).length;

function getSsidError(ssid: string) {
  if (!ssid.trim()) return "Enter your WiFi network name (SSID).";
  if (byteLength(ssid) > 32)
    return "Network name is too long (maximum 32 bytes; emoji and non-Latin letters use more than one).";
  return "";
}

function getPasswordError(password: string, security: SecurityType) {
  if (security === "nopass") return "";
  if (!password) return "Enter your WiFi password.";

  if (security === "WPA") {
    if (/^[0-9a-fA-F]{64}$/.test(password)) return "";
    if (password.length < 8 || password.length > 63)
      return "WPA passwords must be 8 to 63 characters (or a 64-digit hex key).";
    return "";
  }

  const validAscii = [5, 13].includes(byteLength(password));
  const validHex = /^([0-9a-fA-F]{10}|[0-9a-fA-F]{26})$/.test(password);
  return validAscii || validHex
    ? ""
    : "WEP keys must be 5 or 13 characters, or 10 or 26 hex digits.";
}

function getStrength(password: string) {
  if (!password) return { score: 0, label: "" };
  let score = 0;
  if (password.length >= 8) score++;
  if (password.length >= 12) score++;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
  if (/\d/.test(password) && /[^A-Za-z0-9]/.test(password)) score++;
  if (
    /^(.)\1+$/.test(password) ||
    /^(password|12345678|qwerty)/i.test(password)
  )
    score = 1;
  score = Math.max(1, score);
  return { score, label: ["", "Weak", "Fair", "Good", "Strong"][score] };
}

function randomPassword(length: number) {
  const chars =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*?";
  const limit = 256 - (256 % chars.length); // avoids modulo bias
  let result = "";
  while (result.length < length) {
    const byte = crypto.getRandomValues(new Uint8Array(1))[0];
    if (byte < limit) result += chars[byte % chars.length];
  }
  return result;
}

/* ---------- Colour safety ---------- */

function luminance(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string) {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

function getColorError(s: Settings) {
  const bg = luminance(s.background);
  if (luminance(s.foreground) >= bg || luminance(s.eyeColor) >= bg)
    return "QR and corner colours must be darker than the background.";
  if (
    contrast(s.foreground, s.background) < 4 ||
    contrast(s.eyeColor, s.background) < 4
  )
    return "Contrast is too low to scan reliably. Use darker QR colours or a lighter background.";
  return "";
}

/* ---------- SVG rendering (used by preview and every export) ---------- */

function escapeXml(value: string) {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildQrParts(payload: string, s: Settings, logo: string) {
  const useLogo = s.logoMode === "wifi" || (s.logoMode === "custom" && !!logo);
  const qr = QRCode.create(payload, {
    errorCorrectionLevel: useLogo ? "H" : s.ecLevel,
  });
  const modules = qr.modules as unknown as {
    size: number;
    data: ArrayLike<number>;
  };
  const count = modules.size;
  const total = count + s.margin * 2;

  const isEye = (r: number, c: number) =>
    (r < 7 && c < 7) || (r < 7 && c >= count - 7) || (r >= count - 7 && c < 7);

  // Clear an odd-sized square in the centre so the logo stays aligned.
  let hole = useLogo ? Math.floor(count * 0.22) : 0;
  if (hole && hole % 2 === 0) hole++;
  const start = (count - hole) / 2;
  const inHole = (r: number, c: number) =>
    hole > 0 &&
    r >= start &&
    r < start + hole &&
    c >= start &&
    c < start + hole;

  let path = "";
  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (!modules.data[r * count + c] || isEye(r, c) || inHole(r, c)) continue;
      const x = c + s.margin;
      const y = r + s.margin;
      if (s.dotStyle === "dots") {
        path += `M${x} ${y + 0.5}a.5 .5 0 1 0 1 0a.5 .5 0 1 0 -1 0z`;
      } else if (s.dotStyle === "rounded") {
        path += `M${x + 0.3} ${y}h.4q.3 0 .3 .3v.4q0 .3-.3 .3h-.4q-.3 0-.3-.3v-.4q0-.3 .3-.3z`;
      } else {
        path += `M${x} ${y}h1v1h-1z`;
      }
    }
  }

  const rounded = s.eyeStyle === "rounded";
  const eyes = [
    [0, 0],
    [count - 7, 0],
    [0, count - 7],
  ]
    .map(([cx, cy]) => {
      const x = cx + s.margin;
      const y = cy + s.margin;
      return (
        `<rect x="${x}" y="${y}" width="7" height="7" rx="${rounded ? 1.4 : 0}" fill="${s.eyeColor}"/>` +
        `<rect x="${x + 1}" y="${y + 1}" width="5" height="5" rx="${rounded ? 0.9 : 0}" fill="${s.background}"/>` +
        `<rect x="${x + 2}" y="${y + 2}" width="3" height="3" rx="${rounded ? 0.6 : 0}" fill="${s.eyeColor}"/>`
      );
    })
    .join("");

  let logoSvg = "";
  if (useLogo) {
    const pos = s.margin + start + 0.5;
    const w = hole - 1;
    if (s.logoMode === "custom") {
      logoSvg = `<image href="${logo}" x="${pos}" y="${pos}" width="${w}" height="${w}" preserveAspectRatio="xMidYMid meet"/>`;
    } else {
      logoSvg =
        `<g transform="translate(${pos} ${pos}) scale(${w / 24})">` +
        `<rect width="24" height="24" rx="6" fill="${ACCENT}"/>` +
        `<path d="M5 10q7-6 14 0M8 13.5q4-3.5 8 0" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>` +
        `<circle cx="12" cy="17.5" r="1.8" fill="#fff"/></g>`;
    }
  }

  return {
    total,
    body:
      `<rect width="${total}" height="${total}" fill="${s.background}"/>` +
      `<path d="${path}" fill="${s.foreground}"/>${eyes}${logoSvg}`,
  };
}

function buildSvg(payload: string, s: Settings, logo: string) {
  const qr = buildQrParts(payload, s, logo);

  if (s.layout === "qr") {
    return {
      width: s.size,
      height: s.size,
      svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${s.size}" height="${s.size}" viewBox="0 0 ${qr.total} ${qr.total}">${qr.body}</svg>`,
    };
  }

  const text = (
    value: string,
    y: number,
    fontSize: number,
    color: string,
    weight = 400,
    font = "Arial, Helvetica, sans-serif",
  ) => {
    // Shrink long lines so they always fit inside the card.
    const fitted = Math.min(fontSize, 520 / (Math.max(value.length, 1) * 0.65));
    return `<text x="300" y="${y}" text-anchor="middle" font-family="${font}" font-size="${fitted}" font-weight="${weight}" fill="${color}">${escapeXml(value)}</text>`;
  };

  let y = 720;
  let details = "";
  if (s.showName) {
    details += text("NETWORK", y, 14, "#8a93a1", 700);
    details += text(s.ssid, y + 34, 28, "#172033", 700);
    y += 82;
  }
  if (s.showPassword && s.security !== "nopass") {
    details += text("PASSWORD", y, 14, "#8a93a1", 700);
    details += text(
      s.password,
      y + 34,
      26,
      "#172033",
      700,
      "Courier New, monospace",
    );
    y += 82;
  }
  const height = y + 10;

  const svgHeight = Math.round((s.size * height) / 600);
  return {
    width: s.size,
    height: svgHeight,
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" width="${s.size}" height="${svgHeight}" viewBox="0 0 600 ${height}">` +
      `<rect width="600" height="${height}" fill="#ffffff"/>` +
      `<rect width="600" height="150" fill="${ACCENT}"/>` +
      text(s.title, 78, 46, "#ffffff", 800) +
      text(s.subtitle, 118, 20, "#ffffff") +
      `<rect x="70" y="180" width="460" height="460" rx="22" fill="${s.background}" stroke="#e8ebf0" stroke-width="2"/>` +
      `<svg x="85" y="195" width="430" height="430" viewBox="0 0 ${qr.total} ${qr.total}">${qr.body}</svg>` +
      details +
      `</svg>`,
  };
}

const toDataUrl = (svg: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

function svgToPng(svg: string, width: number, height: number) {
  return new Promise<Blob>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) return reject(new Error("Canvas unavailable"));
      context.drawImage(image, 0, 0, width, height);
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Export failed"))),
        "image/png",
      );
    };
    image.onerror = () => reject(new Error("Image failed to load"));
    image.src = toDataUrl(svg);
  });
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ---------- Component ---------- */

export default function WifiQRCodeGenerator() {
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [tab, setTab] = useState<Tab>("network");
  const [reveal, setReveal] = useState(false);
  const [logo, setLogo] = useState("");
  const [touched, setTouched] = useState({ ssid: false, password: false });
  const [notice, setNotice] = useState<{
    type: "ok" | "error";
    text: string;
  } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const fileRef = useRef<HTMLInputElement>(null);

  const s = settings;
  const update = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setSettings((current) => ({ ...current, [key]: value }));

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const notify = (text: string, type: "ok" | "error" = "ok") => {
    window.clearTimeout(timer.current);
    setNotice({ type, text });
    timer.current = window.setTimeout(() => setNotice(null), 3500);
  };

  const ssidError = getSsidError(s.ssid);
  const passwordError = getPasswordError(s.password, s.security);
  const colorError = getColorError(s);
  const inputsValid = !ssidError && !passwordError;

  const result = useMemo(() => {
    if (!inputsValid || colorError) return null;
    try {
      const payload = createWifiPayload(settings);
      return { payload, ...buildSvg(payload, settings, logo) };
    } catch {
      return null;
    }
  }, [settings, logo, inputsValid, colorError]);

  const ready = !!result;
  const strength = getStrength(s.password);
  const hasLogo = s.logoMode === "wifi" || (s.logoMode === "custom" && !!logo);

  const warnings = [
    s.ssid !== s.ssid.trim() && "The network name starts or ends with a space.",
    s.security === "WEP" &&
      "WEP is outdated and insecure. Use WPA2 or WPA3 if your router allows it.",
    s.security === "nopass" &&
      "Open networks do not protect your traffic with a password.",
    s.margin < 4 && "A quiet zone below 4 may make scanning harder.",
    s.layout === "card" &&
      s.showPassword &&
      s.security !== "nopass" &&
      "The password will be printed in readable text on the card.",
  ].filter(Boolean) as string[];

  const fileName = (extension: string) => {
    const safe = s.ssid
      .trim()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "");
    return `wifi-${safe || "qr"}${s.layout === "card" ? "-card" : ""}.${extension}`;
  };

  const getPng = () => svgToPng(result!.svg, result!.width, result!.height);

  const downloadPNG = async () => {
    if (!result) return;
    try {
      saveBlob(await getPng(), fileName("png"));
      notify("PNG downloaded.");
    } catch {
      notify("Could not download the PNG file.", "error");
    }
  };

  const downloadSVG = () => {
    if (!result) return;
    saveBlob(
      new Blob([result.svg], { type: "image/svg+xml;charset=utf-8" }),
      fileName("svg"),
    );
    notify("SVG downloaded.");
  };

  const copyImage = async () => {
    if (!result) return;
    try {
      // Passing a promise keeps Safari's user-gesture permission.
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": getPng() }),
      ]);
      notify("Image copied to clipboard.");
    } catch {
      notify(
        "This browser cannot copy images. Download the PNG instead.",
        "error",
      );
    }
  };

  const copyText = async (value: string, message: string) => {
    try {
      await navigator.clipboard.writeText(value);
      notify(message);
    } catch {
      notify("Clipboard access is unavailable in this browser.", "error");
    }
  };

  const shareImage = async () => {
    if (!result) return;
    try {
      const file = new File([await getPng()], fileName("png"), {
        type: "image/png",
      });
      if (!navigator.canShare?.({ files: [file] })) {
        notify(
          "Sharing is not supported here. Download the PNG instead.",
          "error",
        );
        return;
      }
      await navigator.share({ files: [file], title: "WiFi QR code" });
    } catch (error) {
      if ((error as Error).name !== "AbortError")
        notify("Could not share the image.", "error");
    }
  };

  const printCode = () => {
    if (!result) return;
    const frame = document.createElement("iframe");
    frame.style.cssText = "position:fixed;width:0;height:0;border:0;";
    frame.onload = () => {
      const win = frame.contentWindow;
      const image = win?.document.querySelector("img");
      if (!win || !image) return;
      const run = () => {
        win.onafterprint = () => frame.remove();
        win.focus();
        win.print();
        window.setTimeout(() => frame.remove(), 60000);
      };
      if (image.complete) run();
      else image.onload = run;
    };
    frame.srcdoc = `<!doctype html><html><head><style>@page{margin:12mm}body{margin:0;display:flex;justify-content:center}img{max-width:100%;max-height:250mm}</style></head><body><img src="${toDataUrl(result.svg)}" alt="WiFi QR code"></body></html>`;
    document.body.appendChild(frame);
  };

  const uploadLogo = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type))
      return notify("Upload a PNG, JPG or WebP image.", "error");
    if (file.size > 1024 * 1024)
      return notify("Logo must be smaller than 1 MB.", "error");
    const reader = new FileReader();
    reader.onload = () => {
      setLogo(String(reader.result));
      update("logoMode", "custom");
    };
    reader.onerror = () => notify("Could not read that image.", "error");
    reader.readAsDataURL(file);
  };

  const generatePassword = () => {
    update("password", randomPassword(s.security === "WEP" ? 13 : 16));
    setReveal(true);
    setTouched((t) => ({ ...t, password: true }));
    notify("Password created. Set the same one in your router settings.");
  };

  const reset = () => {
    setSettings(DEFAULTS);
    setTab("network");
    setReveal(false);
    setLogo("");
    setTouched({ ssid: false, password: false });
    setNotice(null);
  };

  const showSsidError = touched.ssid && ssidError;
  const showPasswordError = touched.password && passwordError;

  return (
    <ToolShell title="WiFi QR Code Generator" onReset={reset} wide>
      <div className="wq">
        <header className="wq-hero">
          <div>
            <span className="wq-eyebrow">WIRELESS NETWORK TOOL · PRO</span>
            <h2>Create a premium WiFi QR code</h2>
            <p>
              Guests scan once and connect. Design it, brand it and print it.
            </p>
          </div>
          <div className="wq-pills">
            <span>Live preview</span>
            <span>PNG · SVG · Print</span>
            <span>Runs in your browser</span>
          </div>
        </header>

        <div className="wq-layout">
          <section className="wq-panel">
            <div className="wq-tabs" role="tablist">
              {(
                [
                  ["network", "1. Network"],
                  ["design", "2. Design"],
                  ["card", "3. Print card"],
                ] as [Tab, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  className={tab === key ? "active" : ""}
                  onClick={() => setTab(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === "network" && (
              <div>
                <div className="wq-field">
                  <div className="wq-row">
                    <label htmlFor="wq-ssid">Network name (SSID)</label>
                    <span>{byteLength(s.ssid)}/32</span>
                  </div>
                  <input
                    id="wq-ssid"
                    className={showSsidError ? "wq-input invalid" : "wq-input"}
                    value={s.ssid}
                    onChange={(e) => update("ssid", e.target.value)}
                    onBlur={() => setTouched((t) => ({ ...t, ssid: true }))}
                    placeholder="e.g. MyHomeWiFi"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  {showSsidError ? (
                    <small className="wq-bad" role="alert">
                      {ssidError}
                    </small>
                  ) : (
                    <small>
                      Capital letters and spaces must match exactly.
                    </small>
                  )}
                </div>

                <div className="wq-field">
                  <span className="wq-label">Security type</span>
                  <div className="wq-segment">
                    {(
                      [
                        ["WPA", "WPA / WPA2 / WPA3"],
                        ["WEP", "WEP"],
                        ["nopass", "Open"],
                      ] as [SecurityType, string][]
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={s.security === key}
                        className={s.security === key ? "active" : ""}
                        onClick={() => update("security", key)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {s.security !== "nopass" && (
                  <div className="wq-field">
                    <div className="wq-row">
                      <label htmlFor="wq-pass">WiFi password</label>
                      <button
                        type="button"
                        className="wq-link"
                        onClick={generatePassword}
                      >
                        Generate strong password
                      </button>
                    </div>
                    <div className="wq-password">
                      <input
                        id="wq-pass"
                        className={
                          showPasswordError ? "wq-input invalid" : "wq-input"
                        }
                        type={reveal ? "text" : "password"}
                        value={s.password}
                        onChange={(e) => update("password", e.target.value)}
                        onBlur={() =>
                          setTouched((t) => ({ ...t, password: true }))
                        }
                        placeholder="Enter your WiFi password"
                        autoComplete="off"
                        autoCapitalize="off"
                        spellCheck={false}
                      />
                      <button
                        type="button"
                        className="wq-link"
                        onClick={() => setReveal((v) => !v)}
                      >
                        {reveal ? "Hide" : "Show"}
                      </button>
                    </div>
                    {s.password && (
                      <div className="wq-strength" data-score={strength.score}>
                        {[1, 2, 3, 4].map((n) => (
                          <i
                            key={n}
                            className={n <= strength.score ? "on" : ""}
                          />
                        ))}
                        <b>{strength.label}</b>
                      </div>
                    )}
                    {showPasswordError && (
                      <small className="wq-bad" role="alert">
                        {passwordError}
                      </small>
                    )}
                  </div>
                )}

                <label className="wq-toggle">
                  <input
                    type="checkbox"
                    checked={s.hidden}
                    onChange={(e) => update("hidden", e.target.checked)}
                  />
                  <span>
                    <strong>Hidden network</strong>
                    <small>
                      Turn on if your router does not broadcast the name.
                    </small>
                  </span>
                </label>
              </div>
            )}

            {tab === "design" && (
              <div>
                <div className="wq-field">
                  <span className="wq-label">Colour themes</span>
                  <div className="wq-presets">
                    {PRESETS.map((p) => (
                      <button
                        key={p.name}
                        type="button"
                        className={
                          s.foreground === p.fg &&
                          s.background === p.bg &&
                          s.eyeColor === p.eye
                            ? "active"
                            : ""
                        }
                        onClick={() =>
                          setSettings((c) => ({
                            ...c,
                            foreground: p.fg,
                            background: p.bg,
                            eyeColor: p.eye,
                          }))
                        }
                      >
                        <i
                          style={{
                            background: `linear-gradient(135deg, ${p.fg} 50%, ${p.eye} 50%)`,
                          }}
                        />
                        {p.name}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="wq-grid3">
                  {(
                    [
                      ["foreground", "Dots"],
                      ["eyeColor", "Corners"],
                      ["background", "Background"],
                    ] as ["foreground" | "eyeColor" | "background", string][]
                  ).map(([key, label]) => (
                    <label key={key} className="wq-color">
                      <input
                        type="color"
                        value={s[key]}
                        onChange={(e) => update(key, e.target.value)}
                      />
                      <span>
                        <strong>{label}</strong>
                        <small>{s[key].toUpperCase()}</small>
                      </span>
                    </label>
                  ))}
                </div>
                {colorError && (
                  <div className="wq-alert error" role="alert">
                    {colorError}
                  </div>
                )}

                <div className="wq-field">
                  <span className="wq-label">Dot style</span>
                  <div className="wq-segment">
                    {(["square", "rounded", "dots"] as DotStyle[]).map((v) => (
                      <button
                        key={v}
                        type="button"
                        className={s.dotStyle === v ? "active" : ""}
                        onClick={() => update("dotStyle", v)}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="wq-field">
                  <span className="wq-label">Corner style</span>
                  <div className="wq-segment">
                    {(["square", "rounded"] as EyeStyle[]).map((v) => (
                      <button
                        key={v}
                        type="button"
                        className={s.eyeStyle === v ? "active" : ""}
                        onClick={() => update("eyeStyle", v)}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="wq-field">
                  <span className="wq-label">Centre logo</span>
                  <div className="wq-segment">
                    <button
                      type="button"
                      className={s.logoMode === "none" ? "active" : ""}
                      onClick={() => update("logoMode", "none")}
                    >
                      None
                    </button>
                    <button
                      type="button"
                      className={s.logoMode === "wifi" ? "active" : ""}
                      onClick={() => update("logoMode", "wifi")}
                    >
                      WiFi icon
                    </button>
                    <button
                      type="button"
                      className={s.logoMode === "custom" ? "active" : ""}
                      onClick={() => fileRef.current?.click()}
                    >
                      Upload logo
                    </button>
                  </div>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={uploadLogo}
                    hidden
                  />
                  <small>
                    PNG, JPG or WebP up to 1 MB. A logo switches error
                    correction to High.
                  </small>
                </div>

                <div className="wq-field">
                  <label htmlFor="wq-ec">Error correction</label>
                  <select
                    id="wq-ec"
                    className="wq-input"
                    value={hasLogo ? "H" : s.ecLevel}
                    disabled={hasLogo}
                    onChange={(e) =>
                      update("ecLevel", e.target.value as ECLevel)
                    }
                  >
                    <option value="M">Medium (cleaner code)</option>
                    <option value="Q">Quartile (recommended)</option>
                    <option value="H">High (best for print wear)</option>
                  </select>
                </div>

                <div className="wq-field">
                  <div className="wq-row">
                    <label htmlFor="wq-size">Export width</label>
                    <span>{s.size}px</span>
                  </div>
                  <input
                    id="wq-size"
                    type="range"
                    min={400}
                    max={2400}
                    step={100}
                    value={s.size}
                    onChange={(e) => update("size", Number(e.target.value))}
                  />
                </div>

                <div className="wq-field">
                  <div className="wq-row">
                    <label htmlFor="wq-margin">Quiet zone (margin)</label>
                    <span>{s.margin}</span>
                  </div>
                  <input
                    id="wq-margin"
                    type="range"
                    min={2}
                    max={8}
                    value={s.margin}
                    onChange={(e) => update("margin", Number(e.target.value))}
                  />
                </div>
              </div>
            )}

            {tab === "card" && (
              <div>
                <div className="wq-field">
                  <span className="wq-label">Output layout</span>
                  <div className="wq-segment">
                    <button
                      type="button"
                      className={s.layout === "qr" ? "active" : ""}
                      onClick={() => update("layout", "qr")}
                    >
                      QR only
                    </button>
                    <button
                      type="button"
                      className={s.layout === "card" ? "active" : ""}
                      onClick={() => update("layout", "card")}
                    >
                      Printable card
                    </button>
                  </div>
                </div>

                {s.layout === "card" ? (
                  <div>
                    <div className="wq-field">
                      <label htmlFor="wq-title">Card title</label>
                      <input
                        id="wq-title"
                        className="wq-input"
                        maxLength={30}
                        value={s.title}
                        onChange={(e) => update("title", e.target.value)}
                      />
                    </div>
                    <div className="wq-field">
                      <label htmlFor="wq-sub">Subtitle</label>
                      <input
                        id="wq-sub"
                        className="wq-input"
                        maxLength={50}
                        value={s.subtitle}
                        onChange={(e) => update("subtitle", e.target.value)}
                      />
                    </div>
                    <label className="wq-toggle">
                      <input
                        type="checkbox"
                        checked={s.showName}
                        onChange={(e) => update("showName", e.target.checked)}
                      />
                      <span>
                        <strong>Show network name</strong>
                      </span>
                    </label>
                    {s.security !== "nopass" && (
                      <label className="wq-toggle">
                        <input
                          type="checkbox"
                          checked={s.showPassword}
                          onChange={(e) =>
                            update("showPassword", e.target.checked)
                          }
                        />
                        <span>
                          <strong>Show password</strong>
                          <small>Helps guests whose device cannot scan.</small>
                        </span>
                      </label>
                    )}
                  </div>
                ) : (
                  <p className="wq-muted">
                    Choose “Printable card” to add a title and network details,
                    ideal for cafés, hotels and offices.
                  </p>
                )}
              </div>
            )}

            {warnings.map((warning) => (
              <div key={warning} className="wq-alert">
                {warning}
              </div>
            ))}
          </section>

          <section className="wq-preview">
            <div className="wq-row">
              <h3>Your QR code</h3>
              <span className={ready ? "wq-badge ready" : "wq-badge"}>
                {ready ? "Ready" : "Waiting"}
              </span>
            </div>

            <div className="wq-stage">
              {result ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={toDataUrl(result.svg)}
                  width={result.width}
                  height={result.height}
                  alt="Generated WiFi QR code"
                />
              ) : (
                <div className="wq-empty">
                  <div>▦</div>
                  <strong>Your QR code will appear here</strong>
                  <span>
                    {ssidError ||
                      passwordError ||
                      colorError ||
                      "Could not generate the QR code."}
                  </span>
                </div>
              )}
            </div>

            <div className="wq-actions">
              <button
                type="button"
                className="primary"
                onClick={downloadPNG}
                disabled={!ready}
              >
                Download PNG
              </button>
              <button type="button" onClick={downloadSVG} disabled={!ready}>
                Download SVG
              </button>
              <button type="button" onClick={printCode} disabled={!ready}>
                Print
              </button>
              <button type="button" onClick={copyImage} disabled={!ready}>
                Copy image
              </button>
              <button type="button" onClick={shareImage} disabled={!ready}>
                Share
              </button>
              <button
                type="button"
                onClick={() =>
                  result &&
                  copyText(
                    result.payload,
                    "WiFi data copied (includes the password).",
                  )
                }
                disabled={!ready}
              >
                Copy WiFi data
              </button>
            </div>

            <div aria-live="polite">
              {notice && (
                <div className={`wq-alert ${notice.type}`}>{notice.text}</div>
              )}
            </div>

            <p className="wq-muted">
              🔒 Your details are processed in this browser. Anyone with this
              code can get your WiFi password, so share it only with people you
              trust.
            </p>
          </section>
        </div>

        <div className="wq-how">
          {[
            [
              "Enter details",
              "Type the exact network name, security type and password.",
            ],
            ["Style it", "Pick a theme, dot style, logo or printable card."],
            [
              "Test and share",
              "Scan it with your phone before printing copies.",
            ],
          ].map(([title, text], index) => (
            <div key={title}>
              <b>{index + 1}</b>
              <strong>{title}</strong>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </div>

      <style jsx>{`
        .wq {
          width: 100%;
          color: #172033;
        }
        .wq * {
          box-sizing: border-box;
        }

        .wq-hero {
          display: flex;
          flex-wrap: wrap;
          justify-content: space-between;
          align-items: flex-end;
          gap: 16px;
          padding: 26px;
          margin-bottom: 20px;
          border-radius: 18px;
          color: #fff;
          background:
            radial-gradient(
              circle at 90% 0%,
              rgba(255, 90, 31, 0.55),
              transparent 45%
            ),
            #111827;
        }
        .wq-eyebrow {
          color: #ff8a5f;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 1.4px;
        }
        .wq-hero h2 {
          margin: 8px 0 6px;
          font-size: clamp(23px, 3vw, 31px);
          font-weight: 800;
          letter-spacing: -0.8px;
          color: #fff;
        }
        .wq-hero p {
          margin: 0;
          color: #c4cbd8;
          font-size: 13px;
        }
        .wq-pills {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }
        .wq-pills span {
          padding: 7px 11px;
          border-radius: 30px;
          border: 1px solid rgba(255, 255, 255, 0.18);
          background: rgba(255, 255, 255, 0.07);
          font-size: 11px;
          font-weight: 700;
        }

        .wq-layout {
          display: grid;
          grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
          gap: 20px;
          align-items: start;
        }
        .wq-panel,
        .wq-preview {
          min-width: 0;
          padding: 22px;
          background: #fff;
          border: 1px solid #e8ebf0;
          border-radius: 18px;
          box-shadow: 0 12px 34px rgba(20, 30, 50, 0.06);
        }
        .wq-preview {
          position: sticky;
          top: 18px;
        }
        .wq-preview h3 {
          margin: 0;
          font-size: 18px;
          font-weight: 800;
        }

        .wq button {
          font-family: inherit;
          cursor: pointer;
          transition: all 0.18s;
        }
        .wq button:focus-visible,
        .wq input:focus-visible {
          outline: 2px solid #ff5a1f;
          outline-offset: 2px;
        }

        .wq-tabs {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 4px;
          padding: 4px;
          margin-bottom: 22px;
          border-radius: 12px;
          background: #f3f5f8;
        }
        .wq-tabs button {
          padding: 11px 6px;
          border: 0;
          border-radius: 9px;
          background: transparent;
          color: #687386;
          font-size: 12px;
          font-weight: 800;
        }
        .wq-tabs button.active {
          background: #fff;
          color: #f15a24;
          box-shadow: 0 3px 10px rgba(20, 30, 50, 0.08);
        }

        .wq-field {
          margin-bottom: 18px;
        }
        .wq-field label,
        .wq-label {
          display: block;
          margin-bottom: 8px;
          color: #30394a;
          font-size: 12px;
          font-weight: 750;
        }
        .wq-field small,
        .wq-toggle small {
          display: block;
          margin-top: 6px;
          color: #7a8494;
          font-size: 11px;
          line-height: 1.5;
        }
        .wq-field small.wq-bad {
          color: #bd392d;
        }
        .wq-row {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 10px;
        }
        .wq-row > span {
          margin-bottom: 8px;
          color: #8a93a1;
          font-size: 11px;
          font-weight: 700;
        }
        .wq-preview .wq-row > span {
          margin: 0;
        }

        .wq-input {
          width: 100%;
          height: 46px;
          padding: 0 13px;
          border: 1px solid #dfe4eb;
          border-radius: 10px;
          background: #fff;
          color: #172033;
          font: inherit;
          font-size: 14px;
          outline: none;
        }
        .wq-input:focus {
          border-color: #ff8a5f;
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.12);
        }
        .wq-input.invalid {
          border-color: #e5675b;
        }
        .wq-input:disabled {
          background: #f5f6f8;
          color: #7a8494;
        }
        .wq input[type="range"] {
          width: 100%;
          accent-color: #ff5a1f;
          cursor: pointer;
        }

        .wq-password {
          position: relative;
        }
        .wq-password input {
          padding-right: 62px;
        }
        .wq-password button {
          position: absolute;
          right: 12px;
          top: 15px;
        }
        .wq-link {
          padding: 0;
          margin-bottom: 8px;
          border: 0;
          background: none;
          color: #f15a24;
          font-size: 11px;
          font-weight: 800;
        }
        .wq-password .wq-link {
          margin: 0;
        }

        .wq-strength {
          display: flex;
          align-items: center;
          gap: 5px;
          margin-top: 9px;
        }
        .wq-strength i {
          flex: 1;
          height: 4px;
          border-radius: 4px;
          background: #e8ebf0;
        }
        .wq-strength i.on {
          background: #22a35a;
        }
        .wq-strength[data-score="1"] i.on {
          background: #dc4c3f;
        }
        .wq-strength[data-score="2"] i.on {
          background: #e99a22;
        }
        .wq-strength b {
          min-width: 44px;
          text-align: right;
          font-size: 11px;
        }

        .wq-segment {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }
        .wq-segment button {
          flex: 1 1 90px;
          min-height: 42px;
          padding: 8px 10px;
          border: 1px solid #e0e5ec;
          border-radius: 10px;
          background: #fff;
          color: #475366;
          font-size: 12px;
          font-weight: 750;
          text-transform: capitalize;
        }
        .wq-segment button.active,
        .wq-presets button.active {
          border-color: #ff5a1f;
          background: #fff0e9;
          color: #d9480f;
        }

        .wq-presets {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 8px;
        }
        .wq-presets button {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 9px;
          border: 1px solid #e0e5ec;
          border-radius: 10px;
          background: #fff;
          color: #475366;
          font-size: 11px;
          font-weight: 750;
        }
        .wq-presets i {
          width: 22px;
          height: 22px;
          flex: 0 0 22px;
          border-radius: 7px;
        }

        .wq-grid3 {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 8px;
          margin-bottom: 18px;
        }
        .wq-color {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 9px;
          border: 1px solid #e0e5ec;
          border-radius: 10px;
          cursor: pointer;
          min-width: 0;
        }
        .wq-color input {
          width: 30px;
          height: 30px;
          flex: 0 0 30px;
          padding: 0;
          border: 0;
          background: none;
          cursor: pointer;
        }
        .wq-color strong {
          display: block;
          font-size: 11px;
        }
        .wq-color small {
          color: #7a8494;
          font-size: 10px;
        }

        .wq-toggle {
          display: flex;
          align-items: flex-start;
          gap: 11px;
          padding: 13px;
          margin-bottom: 10px;
          border: 1px solid #e9edf2;
          border-radius: 11px;
          cursor: pointer;
        }
        .wq-toggle input {
          width: 18px;
          height: 18px;
          flex: 0 0 18px;
          margin: 0;
          accent-color: #ff5a1f;
        }
        .wq-toggle strong {
          display: block;
          font-size: 12px;
          line-height: 18px;
        }

        .wq-alert {
          margin: 10px 0;
          padding: 11px 13px;
          border: 1px solid #f4e4c8;
          border-radius: 9px;
          background: #fffaf1;
          color: #85601f;
          font-size: 12px;
          line-height: 1.5;
        }
        .wq-alert.error {
          border-color: #ffd6d1;
          background: #fff4f2;
          color: #bd392d;
        }
        .wq-alert.ok {
          border-color: #cdebd8;
          background: #effaf3;
          color: #1f7041;
        }

        .wq-badge {
          padding: 6px 10px;
          border-radius: 20px;
          background: #f1f3f6;
          color: #7a8494;
          font-size: 10px;
          font-weight: 800;
        }
        .wq-badge.ready {
          background: #effaf3;
          color: #28834c;
        }

        .wq-stage {
          display: flex;
          align-items: center;
          justify-content: center;
          min-height: 330px;
          margin: 16px 0;
          padding: 20px;
          border: 1px dashed #dfe4eb;
          border-radius: 14px;
          background: #fafbfc radial-gradient(#e2e6eb 0.8px, transparent 0.8px);
          background-size: 14px 14px;
        }
        .wq-stage img {
          display: block;
          width: auto;
          height: auto;
          max-width: 100%;
          max-height: 460px;
          border-radius: 10px;
          box-shadow: 0 14px 36px rgba(20, 30, 50, 0.16);
        }
        .wq-empty {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          text-align: center;
        }
        .wq-empty div {
          color: #ffb396;
          font-size: 74px;
          line-height: 1;
        }
        .wq-empty strong {
          font-size: 13px;
        }
        .wq-empty span {
          max-width: 260px;
          color: #7a8494;
          font-size: 11px;
          line-height: 1.5;
        }

        .wq-actions {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 9px;
        }
        .wq-actions button {
          min-height: 43px;
          border: 1px solid #e0e5ec;
          border-radius: 9px;
          background: #fff;
          color: #3b4658;
          font-size: 12px;
          font-weight: 800;
        }
        .wq-actions button.primary {
          border-color: #ff5a1f;
          background: #ff5a1f;
          color: #fff;
        }
        .wq-actions button:hover:not(:disabled) {
          border-color: #ff5a1f;
          transform: translateY(-1px);
        }
        .wq-actions button:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }
        .wq-muted {
          margin: 14px 0 0;
          color: #7a8494;
          font-size: 11px;
          line-height: 1.6;
        }

        .wq-how {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 14px;
          margin-top: 20px;
        }
        .wq-how > div {
          padding: 18px;
          border: 1px solid #e8ebf0;
          border-radius: 14px;
          background: #fff;
        }
        .wq-how b {
          display: grid;
          place-items: center;
          width: 30px;
          height: 30px;
          margin-bottom: 12px;
          border-radius: 9px;
          background: #fff0e9;
          color: #f15a24;
          font-size: 12px;
        }
        .wq-how strong {
          font-size: 13px;
        }
        .wq-how p {
          margin: 6px 0 0;
          color: #7a8494;
          font-size: 12px;
          line-height: 1.6;
        }

        @media (max-width: 850px) {
          .wq-layout {
            grid-template-columns: minmax(0, 1fr);
          }
          .wq-preview {
            position: static;
          }
          .wq-how {
            grid-template-columns: 1fr;
          }
        }
        @media (max-width: 480px) {
          .wq-hero,
          .wq-panel,
          .wq-preview {
            padding: 16px;
          }
          .wq-presets {
            grid-template-columns: 1fr 1fr;
          }
          .wq-grid3 {
            grid-template-columns: 1fr;
          }
          .wq-stage {
            min-height: 260px;
            padding: 12px;
          }
        }
      `}</style>
    </ToolShell>
  );
}
