"use client";
/* eslint-disable @next/next/no-img-element */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type ReactNode,
} from "react";
import QRCode from "qrcode";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type QRType =
  | "text"
  | "url"
  | "email"
  | "phone"
  | "sms"
  | "wifi"
  | "vcard"
  | "whatsapp"
  | "location"
  | "upi";

type ErrorLevel = "L" | "M" | "Q" | "H";
type DotStyle = "square" | "rounded" | "dots" | "fluid";
type EyeStyle = "square" | "rounded" | "circle" | "leaf";
type FillMode = "solid" | "linear" | "radial";
type FrameMode = "none" | "label";
type ExportFormat = "png" | "jpeg" | "webp" | "svg";
type Tab = "content" | "design" | "extras";

type Fields = Record<string, string>;

type Design = {
  dotStyle: DotStyle;
  eyeStyle: EyeStyle;
  fillMode: FillMode;
  fg: string;
  fg2: string;
  angle: number;
  customEye: boolean;
  eyeColor: string;
  bg: string;
  transparent: boolean;
  margin: number;
  errorLevel: ErrorLevel;
  exportSize: number;
  logo: string | null;
  logoSize: number;
  frame: FrameMode;
  frameText: string;
  frameColor: string;
};

type Matrix = { size: number; get: (row: number, col: number) => number };

type HistoryItem = {
  id: string;
  sig: string;
  type: QRType;
  fields: Fields;
  design: Design;
  title: string;
  ts: number;
};

type Notice = { kind: "success" | "error"; text: string };

type FieldDef = {
  key: string;
  label: string;
  kind?: "text" | "textarea" | "password" | "select" | "checkbox";
  placeholder?: string;
  optional?: boolean;
  half?: boolean;
  hint?: string;
  inputMode?: "text" | "email" | "tel" | "url" | "decimal" | "numeric";
  options?: { value: string; label: string }[];
  showIf?: (fields: Fields) => boolean;
};

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const STORAGE_KEY = "toolsab-qr-generator-v2";
const HISTORY_KEY = "toolsab-qr-generator-history-v2";
const HEX = /^#[0-9a-f]{6}$/i;

const TYPE_OPTIONS: {
  value: QRType;
  label: string;
  glyph: string;
  description: string;
}[] = [
  { value: "url", label: "Website", glyph: "🌐", description: "Open a website when scanned." },
  { value: "text", label: "Text", glyph: "Aa", description: "Share a note, message or any text." },
  { value: "wifi", label: "Wi-Fi", glyph: "📶", description: "Let guests join your network instantly." },
  { value: "vcard", label: "Contact", glyph: "👤", description: "Share a contact card (vCard)." },
  { value: "whatsapp", label: "WhatsApp", glyph: "💬", description: "Start a WhatsApp chat with a message." },
  { value: "upi", label: "UPI payment", glyph: "₹", description: "Collect payments through any UPI app." },
  { value: "email", label: "Email", glyph: "✉️", description: "Prepare an email with subject and body." },
  { value: "phone", label: "Phone", glyph: "📞", description: "Let people call a number." },
  { value: "sms", label: "SMS", glyph: "📩", description: "Prepare a text message." },
  { value: "location", label: "Location", glyph: "📍", description: "Open a place in the maps app." },
];

const FIELD_DEFS: Record<QRType, FieldDef[]> = {
  text: [
    {
      key: "text",
      label: "Text content",
      kind: "textarea",
      placeholder: "Type any message, note or code…",
    },
  ],
  url: [
    {
      key: "url",
      label: "Website address",
      placeholder: "https://toolsab.com",
      inputMode: "url",
      hint: "https:// is added automatically if you leave it out.",
    },
  ],
  email: [
    { key: "emailTo", label: "Email address", placeholder: "hello@example.com", inputMode: "email" },
    { key: "emailSubject", label: "Subject", placeholder: "Subject line", optional: true },
    { key: "emailBody", label: "Message", kind: "textarea", placeholder: "Email body", optional: true },
  ],
  phone: [
    { key: "phone", label: "Phone number", placeholder: "+91 98765 43210", inputMode: "tel" },
  ],
  sms: [
    { key: "smsPhone", label: "Phone number", placeholder: "+91 98765 43210", inputMode: "tel" },
    { key: "smsMessage", label: "Message", kind: "textarea", placeholder: "Pre-filled text", optional: true },
  ],
  wifi: [
    { key: "wifiSsid", label: "Network name (SSID)", placeholder: "My Wi-Fi Network" },
    {
      key: "wifiSecurity",
      label: "Security",
      kind: "select",
      options: [
        { value: "WPA", label: "WPA / WPA2 / WPA3" },
        { value: "WEP", label: "WEP" },
        { value: "nopass", label: "No password" },
      ],
    },
    {
      key: "wifiPassword",
      label: "Password",
      kind: "password",
      placeholder: "Wi-Fi password",
      showIf: (f) => f.wifiSecurity !== "nopass",
      hint: "Passwords are never saved to history or browser storage.",
    },
    {
      key: "wifiHidden",
      label: "Hidden network",
      kind: "checkbox",
      hint: "Turn on if the network does not broadcast its name.",
    },
  ],
  vcard: [
    { key: "vcFirst", label: "First name", placeholder: "Aman", half: true },
    { key: "vcLast", label: "Last name", placeholder: "Sharma", half: true },
    { key: "vcOrg", label: "Company", placeholder: "ToolsAB", optional: true, half: true },
    { key: "vcTitle", label: "Job title", placeholder: "Founder", optional: true, half: true },
    { key: "vcPhone", label: "Phone", placeholder: "+91 98765 43210", inputMode: "tel", optional: true, half: true },
    { key: "vcEmail", label: "Email", placeholder: "hello@example.com", inputMode: "email", optional: true, half: true },
    { key: "vcWebsite", label: "Website", placeholder: "https://toolsab.com", inputMode: "url", optional: true },
    { key: "vcAddress", label: "Address", placeholder: "Street, city, country", optional: true },
  ],
  whatsapp: [
    {
      key: "waPhone",
      label: "WhatsApp number",
      placeholder: "+91 98765 43210",
      inputMode: "tel",
      hint: "Include the country code.",
    },
    { key: "waMessage", label: "Pre-filled message", kind: "textarea", placeholder: "Hi! I found you through your QR code.", optional: true },
  ],
  location: [
    { key: "geoLat", label: "Latitude", placeholder: "22.5958", inputMode: "decimal", half: true },
    { key: "geoLng", label: "Longitude", placeholder: "88.2636", inputMode: "decimal", half: true },
  ],
  upi: [
    { key: "upiId", label: "UPI ID", placeholder: "name@bank", hint: "For example name@okhdfcbank or 9876543210@ybl." },
    { key: "upiName", label: "Payee name", placeholder: "Your name or business", optional: true },
    { key: "upiAmount", label: "Amount (INR)", placeholder: "499.00", inputMode: "decimal", optional: true, half: true },
    { key: "upiNote", label: "Note", placeholder: "Invoice 1024", optional: true, half: true },
  ],
};

const SAMPLES: Record<QRType, Fields> = {
  text: { text: "Hello from ToolsAB!" },
  url: { url: "https://toolsab.com" },
  email: { emailTo: "hello@example.com", emailSubject: "Hello", emailBody: "I scanned your QR code." },
  phone: { phone: "+91 98765 43210" },
  sms: { smsPhone: "+91 98765 43210", smsMessage: "Hi there!" },
  wifi: { wifiSsid: "Guest Wi-Fi", wifiSecurity: "WPA", wifiPassword: "welcome123", wifiHidden: "false" },
  vcard: {
    vcFirst: "Aman",
    vcLast: "Sharma",
    vcOrg: "ToolsAB",
    vcTitle: "Founder",
    vcPhone: "+91 98765 43210",
    vcEmail: "hello@example.com",
    vcWebsite: "https://toolsab.com",
    vcAddress: "Howrah, West Bengal, India",
  },
  whatsapp: { waPhone: "+91 98765 43210", waMessage: "Hi! I found you through your QR code." },
  location: { geoLat: "22.5958", geoLng: "88.2636" },
  upi: { upiId: "name@okhdfcbank", upiName: "ToolsAB", upiAmount: "499", upiNote: "Order payment" },
};

const DEFAULT_FIELDS: Fields = {
  text: "Hello from ToolsAB!",
  url: "https://toolsab.com",
  emailTo: "",
  emailSubject: "",
  emailBody: "",
  phone: "",
  smsPhone: "",
  smsMessage: "",
  wifiSsid: "",
  wifiSecurity: "WPA",
  wifiPassword: "",
  wifiHidden: "false",
  vcFirst: "",
  vcLast: "",
  vcOrg: "",
  vcTitle: "",
  vcPhone: "",
  vcEmail: "",
  vcWebsite: "",
  vcAddress: "",
  waPhone: "",
  waMessage: "",
  geoLat: "",
  geoLng: "",
  upiId: "",
  upiName: "",
  upiAmount: "",
  upiNote: "",
};

const DEFAULT_DESIGN: Design = {
  dotStyle: "rounded",
  eyeStyle: "rounded",
  fillMode: "solid",
  fg: "#111827",
  fg2: "#f15a24",
  angle: 135,
  customEye: false,
  eyeColor: "#f15a24",
  bg: "#ffffff",
  transparent: false,
  margin: 3,
  errorLevel: "M",
  exportSize: 1024,
  logo: null,
  logoSize: 20,
  frame: "none",
  frameText: "SCAN ME",
  frameColor: "#f15a24",
};

const PRESETS: {
  name: string;
  fillMode: FillMode;
  fg: string;
  fg2: string;
  bg: string;
}[] = [
  { name: "Classic", fillMode: "solid", fg: "#111827", fg2: "#111827", bg: "#ffffff" },
  { name: "Ember", fillMode: "linear", fg: "#f15a24", fg2: "#9a1c0e", bg: "#ffffff" },
  { name: "Sunset", fillMode: "linear", fg: "#ea580c", fg2: "#be123c", bg: "#fff7ed" },
  { name: "Ocean", fillMode: "linear", fg: "#0369a1", fg2: "#4338ca", bg: "#ffffff" },
  { name: "Forest", fillMode: "linear", fg: "#047857", fg2: "#0f766e", bg: "#f0fdf4" },
  { name: "Violet", fillMode: "linear", fg: "#7c3aed", fg2: "#be185d", bg: "#ffffff" },
  { name: "Night", fillMode: "radial", fg: "#0f172a", fg2: "#334155", bg: "#ffffff" },
];

const DOT_OPTIONS: { value: DotStyle; label: string }[] = [
  { value: "square", label: "Square" },
  { value: "rounded", label: "Rounded" },
  { value: "dots", label: "Dots" },
  { value: "fluid", label: "Fluid" },
];

const EYE_OPTIONS: { value: EyeStyle; label: string }[] = [
  { value: "square", label: "Square" },
  { value: "rounded", label: "Rounded" },
  { value: "circle", label: "Circle" },
  { value: "leaf", label: "Leaf" },
];

const FORMAT_OPTIONS: { value: ExportFormat; label: string }[] = [
  { value: "png", label: "PNG" },
  { value: "jpeg", label: "JPG" },
  { value: "webp", label: "WebP" },
  { value: "svg", label: "SVG" },
];

/* ------------------------------------------------------------------ */
/* Helpers: payload + validation                                       */
/* ------------------------------------------------------------------ */

function escapeWifi(value: string) {
  return value.replace(/([\\;,:"])/g, "\\$1");
}

function escapeVCard(value: string) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function normalizeUrl(value: string) {
  const v = value.trim();
  if (!v) return "";
  return /^[a-z][a-z\d+.-]*:/i.test(v) ? v : `https://${v}`;
}

function digitsOnly(value: string) {
  return value.replace(/[^\d]/g, "");
}

function buildPayload(type: QRType, f: Fields): string {
  const t = (key: string) => (f[key] ?? "").trim();

  switch (type) {
    case "text":
      return t("text");

    case "url":
      return normalizeUrl(t("url"));

    case "email": {
      const to = t("emailTo");
      if (!to) return "";
      const parts: string[] = [];
      if (t("emailSubject")) parts.push(`subject=${encodeURIComponent(t("emailSubject"))}`);
      if (f.emailBody?.trim()) parts.push(`body=${encodeURIComponent(f.emailBody.trim())}`);
      return `mailto:${to}${parts.length ? `?${parts.join("&")}` : ""}`;
    }

    case "phone": {
      const num = t("phone").replace(/[^\d+]/g, "");
      return num ? `tel:${num}` : "";
    }

    case "sms": {
      const num = t("smsPhone").replace(/[^\d+]/g, "");
      return num ? `SMSTO:${num}:${f.smsMessage ?? ""}` : "";
    }

    case "wifi": {
      const ssid = t("wifiSsid");
      if (!ssid) return "";
      const security = f.wifiSecurity || "WPA";
      const password = security === "nopass" ? "" : escapeWifi(f.wifiPassword ?? "");
      const hidden = f.wifiHidden === "true" ? "H:true;" : "";
      return `WIFI:T:${security};S:${escapeWifi(ssid)};P:${password};${hidden};`;
    }

    case "vcard": {
      const first = t("vcFirst");
      const last = t("vcLast");
      const org = t("vcOrg");
      if (!first && !last && !org) return "";
      const lines = ["BEGIN:VCARD", "VERSION:3.0"];
      lines.push(`N:${escapeVCard(last)};${escapeVCard(first)};;;`);
      lines.push(`FN:${escapeVCard([first, last].filter(Boolean).join(" ") || org)}`);
      if (org) lines.push(`ORG:${escapeVCard(org)}`);
      if (t("vcTitle")) lines.push(`TITLE:${escapeVCard(t("vcTitle"))}`);
      if (t("vcPhone")) lines.push(`TEL;TYPE=CELL:${t("vcPhone").replace(/[^\d+]/g, "")}`);
      if (t("vcEmail")) lines.push(`EMAIL:${t("vcEmail")}`);
      if (t("vcWebsite")) lines.push(`URL:${normalizeUrl(t("vcWebsite"))}`);
      if (t("vcAddress")) lines.push(`ADR;TYPE=WORK:;;${escapeVCard(t("vcAddress"))};;;;`);
      lines.push("END:VCARD");
      return lines.join("\n");
    }

    case "whatsapp": {
      const num = digitsOnly(t("waPhone"));
      if (!num) return "";
      const msg = f.waMessage?.trim();
      return `https://wa.me/${num}${msg ? `?text=${encodeURIComponent(msg)}` : ""}`;
    }

    case "location": {
      const lat = t("geoLat");
      const lng = t("geoLng");
      return lat && lng ? `geo:${lat},${lng}` : "";
    }

    case "upi": {
      const id = t("upiId");
      if (!id) return "";
      const parts = [`pa=${encodeURIComponent(id)}`];
      if (t("upiName")) parts.push(`pn=${encodeURIComponent(t("upiName"))}`);
      if (t("upiAmount")) parts.push(`am=${encodeURIComponent(t("upiAmount"))}`);
      parts.push("cu=INR");
      if (t("upiNote")) parts.push(`tn=${encodeURIComponent(t("upiNote"))}`);
      return `upi://pay?${parts.join("&")}`;
    }

    default:
      return "";
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9\s().-]{5,25}$/;

function validateFields(type: QRType, f: Fields): string | null {
  const t = (key: string) => (f[key] ?? "").trim();

  switch (type) {
    case "text":
      if (!t("text")) return "Enter the text you want to encode.";
      break;

    case "url": {
      if (!t("url")) return "Enter a website address.";
      try {
        const u = new URL(normalizeUrl(t("url")));
        const web = u.protocol === "http:" || u.protocol === "https:";
        if (web && !u.hostname.includes(".") && u.hostname !== "localhost") {
          return "Enter a valid website address, like toolsab.com.";
        }
      } catch {
        return "Enter a valid website address, like toolsab.com.";
      }
      break;
    }

    case "email":
      if (!t("emailTo")) return "Enter an email address.";
      if (!EMAIL_RE.test(t("emailTo"))) return "Enter a valid email address.";
      break;

    case "phone":
      if (!t("phone")) return "Enter a phone number.";
      if (!PHONE_RE.test(t("phone")) || digitsOnly(t("phone")).length < 5) {
        return "Enter a valid phone number.";
      }
      break;

    case "sms":
      if (!t("smsPhone")) return "Enter a phone number.";
      if (!PHONE_RE.test(t("smsPhone")) || digitsOnly(t("smsPhone")).length < 5) {
        return "Enter a valid phone number.";
      }
      break;

    case "wifi": {
      if (!t("wifiSsid")) return "Enter your Wi-Fi network name (SSID).";
      if (t("wifiSsid").length > 32) return "A Wi-Fi network name can have at most 32 characters.";
      if (f.wifiSecurity !== "nopass") {
        const pw = f.wifiPassword ?? "";
        if (!pw) return "Enter the Wi-Fi password, or choose “No password”.";
        if (f.wifiSecurity === "WPA" && (pw.length < 8 || pw.length > 63)) {
          return "WPA passwords must be 8 to 63 characters long.";
        }
      }
      break;
    }

    case "vcard":
      if (!t("vcFirst") && !t("vcLast") && !t("vcOrg")) {
        return "Enter a name or company for the contact.";
      }
      if (t("vcEmail") && !EMAIL_RE.test(t("vcEmail"))) return "Enter a valid contact email.";
      if (t("vcPhone") && !PHONE_RE.test(t("vcPhone"))) return "Enter a valid contact phone number.";
      break;

    case "whatsapp": {
      if (!t("waPhone")) return "Enter a WhatsApp number with country code.";
      const d = digitsOnly(t("waPhone"));
      if (d.length < 8 || d.length > 15) {
        return "Enter the full number with country code, for example +91 98765 43210.";
      }
      break;
    }

    case "location": {
      const lat = Number(t("geoLat"));
      const lng = Number(t("geoLng"));
      if (!t("geoLat") || !t("geoLng")) return "Enter both latitude and longitude.";
      if (!Number.isFinite(lat) || lat < -90 || lat > 90) return "Latitude must be between -90 and 90.";
      if (!Number.isFinite(lng) || lng < -180 || lng > 180) return "Longitude must be between -180 and 180.";
      break;
    }

    case "upi": {
      if (!t("upiId")) return "Enter a UPI ID.";
      if (!/^[a-z0-9.\-_]{2,256}@[a-z][a-z0-9]{1,63}$/i.test(t("upiId"))) {
        return "Enter a valid UPI ID, like name@bank.";
      }
      if (t("upiAmount") && !/^\d{1,9}(\.\d{1,2})?$/.test(t("upiAmount"))) {
        return "Enter a valid amount with up to 2 decimals.";
      }
      if (t("upiAmount") && Number(t("upiAmount")) <= 0) return "Amount must be greater than zero.";
      break;
    }
  }

  return buildPayload(type, f) ? null : "The QR code content cannot be empty.";
}

function titleOf(type: QRType, f: Fields, payload: string) {
  switch (type) {
    case "wifi":
      return f.wifiSsid || "Wi-Fi network";
    case "vcard":
      return [f.vcFirst, f.vcLast].filter(Boolean).join(" ") || f.vcOrg || "Contact";
    case "upi":
      return f.upiId || "UPI payment";
    default:
      return payload.replace(/\s+/g, " ").slice(0, 80);
  }
}

/* ------------------------------------------------------------------ */
/* Helpers: colour + scoring                                           */
/* ------------------------------------------------------------------ */

function luminance(hex: string) {
  const h = HEX.test(hex) ? hex : "#000000";
  const channel = (i: number) => {
    const v = parseInt(h.slice(i, i + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(a: string, b: string) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function assess(design: Design, version: number) {
  const colors = [design.fg];
  if (design.fillMode !== "solid") colors.push(design.fg2);
  if (design.customEye) colors.push(design.eyeColor);
  const bgEff = design.transparent ? "#ffffff" : design.bg;
  const minContrast = Math.min(...colors.map((c) => contrast(c, bgEff)));
  const inverted = colors.some((c) => luminance(c) > luminance(bgEff));

  let score = 100;
  const tips: string[] = [];

  if (minContrast < 2) {
    score -= 60;
    tips.push("Contrast is very low. Choose a much darker code color or a lighter background.");
  } else if (minContrast < 3) {
    score -= 45;
    tips.push("Contrast is low. Darken the code color for reliable scans.");
  } else if (minContrast < 4.5) {
    score -= 15;
    tips.push("A little more contrast will make scanning faster.");
  }

  if (inverted) {
    score -= 25;
    tips.push("Light-on-dark codes are not read by every scanner app.");
  }
  if (design.margin < 2) {
    score -= 15;
    tips.push("Add a wider quiet zone (2 to 4 modules).");
  }
  if (design.logo && design.logoSize > 24) {
    score -= 10;
    tips.push("Large logos hide data. Keep the logo at 24% or smaller.");
  }
  if (version >= 15) {
    score -= 10;
    tips.push("This code is very dense. Shorten the content or print it larger.");
  }
  if (design.dotStyle === "dots") score -= 5;
  if (design.transparent) {
    tips.push("Transparent backgrounds only scan well on light surfaces.");
  }

  score = Math.max(5, score);
  const label = score >= 85 ? "Excellent" : score >= 65 ? "Good" : score >= 45 ? "Fair" : "Poor";
  if (!tips.length) tips.push("Looks great. Always test-scan the final file before printing.");

  return { score, label, tips: tips.slice(0, 3), minContrast };
}

/* ------------------------------------------------------------------ */
/* Helpers: SVG rendering                                              */
/* ------------------------------------------------------------------ */

const num = (v: number) => Number(v.toFixed(3));

function esc(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Rounded rectangle path with a radius per corner: [tl, tr, br, bl]. */
function rr(x: number, y: number, w: number, h: number, r: [number, number, number, number]) {
  const [tl, tr, br, bl] = r.map(num) as [number, number, number, number];
  const X = num(x);
  const Y = num(y);
  const W = num(w);
  const H = num(h);
  return (
    `M${num(X + tl)} ${Y}` +
    `H${num(X + W - tr)}` +
    (tr ? `A${tr} ${tr} 0 0 1 ${num(X + W)} ${num(Y + tr)}` : "") +
    `V${num(Y + H - br)}` +
    (br ? `A${br} ${br} 0 0 1 ${num(X + W - br)} ${num(Y + H)}` : "") +
    `H${num(X + bl)}` +
    (bl ? `A${bl} ${bl} 0 0 1 ${X} ${num(Y + H - bl)}` : "") +
    `V${num(Y + tl)}` +
    (tl ? `A${tl} ${tl} 0 0 1 ${num(X + tl)} ${Y}` : "") +
    "Z"
  );
}

function circlePath(cx: number, cy: number, r: number) {
  return `M${num(cx - r)} ${num(cy)}a${num(r)} ${num(r)} 0 1 0 ${num(r * 2)} 0a${num(r)} ${num(r)} 0 1 0 ${num(-r * 2)} 0Z`;
}

const EYE_RADII: Record<EyeStyle, [number[], number[], number[]]> = {
  square: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]],
  rounded: [[2, 2, 2, 2], [1.2, 1.2, 1.2, 1.2], [0.8, 0.8, 0.8, 0.8]],
  circle: [[3.5, 3.5, 3.5, 3.5], [2.5, 2.5, 2.5, 2.5], [1.5, 1.5, 1.5, 1.5]],
  leaf: [[3.5, 0, 3.5, 0], [2.5, 0, 2.5, 0], [1.5, 0, 1.5, 0]],
};

function eyePaths(x: number, y: number, style: EyeStyle) {
  const [outer, inner, pupil] = EYE_RADII[style];
  const ring =
    rr(x, y, 7, 7, outer as [number, number, number, number]) +
    rr(x + 1, y + 1, 5, 5, inner as [number, number, number, number]);
  const dot = rr(x + 2, y + 2, 3, 3, pupil as [number, number, number, number]);
  return { ring, dot };
}

function buildSvg(matrix: Matrix, d: Design, px: number) {
  const n = matrix.size;
  const m = d.margin;
  const total = n + m * 2;
  const hasFrame = d.frame === "label";
  const pad = hasFrame ? total * 0.07 : 0;
  const labelH = hasFrame ? total * 0.2 : 0;
  const W = total + pad * 2;
  const H = total + pad + labelH;

  const dark = (r: number, c: number) =>
    r >= 0 && c >= 0 && r < n && c < n && matrix.get(r, c) === 1;

  const inFinder = (r: number, c: number) =>
    (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);

  const logoW = d.logo ? (n * d.logoSize) / 100 : 0;
  const half = d.logo ? logoW / 2 + 0.75 : 0;
  const mid = n / 2;
  const inLogo = (r: number, c: number) =>
    d.logo
      ? Math.abs(c + 0.5 - mid) < half + 0.5 && Math.abs(r + 0.5 - mid) < half + 0.5
      : false;

  /* data modules */
  const parts: string[] = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!dark(r, c) || inFinder(r, c) || inLogo(r, c)) continue;
      const x = c + m;
      const y = r + m;

      switch (d.dotStyle) {
        case "square":
          parts.push(`M${x} ${y}h1v1h-1z`);
          break;
        case "rounded":
          parts.push(rr(x, y, 1, 1, [0.3, 0.3, 0.3, 0.3]));
          break;
        case "dots":
          parts.push(circlePath(x + 0.5, y + 0.5, 0.46));
          break;
        case "fluid": {
          const up = dark(r - 1, c);
          const down = dark(r + 1, c);
          const left = dark(r, c - 1);
          const right = dark(r, c + 1);
          parts.push(
            rr(x, y, 1, 1, [
              !up && !left ? 0.5 : 0,
              !up && !right ? 0.5 : 0,
              !down && !right ? 0.5 : 0,
              !down && !left ? 0.5 : 0,
            ])
          );
          break;
        }
      }
    }
  }

  /* finder patterns */
  const eyeOrigins: [number, number][] = [
    [m, m],
    [m + n - 7, m],
    [m, m + n - 7],
  ];
  const rings: string[] = [];
  const dots: string[] = [];
  for (const [ex, ey] of eyeOrigins) {
    const p = eyePaths(ex, ey, d.eyeStyle);
    rings.push(p.ring);
    dots.push(p.dot);
  }

  /* fill */
  const fillId = "qrfill";
  const cx = total / 2;
  let defs = "";
  if (d.fillMode === "linear") {
    const a = (d.angle * Math.PI) / 180;
    const dx = (Math.cos(a) * total) / 2;
    const dy = (Math.sin(a) * total) / 2;
    defs = `<linearGradient id="${fillId}" gradientUnits="userSpaceOnUse" x1="${num(cx - dx)}" y1="${num(cx - dy)}" x2="${num(cx + dx)}" y2="${num(cx + dy)}"><stop offset="0" stop-color="${d.fg}"/><stop offset="1" stop-color="${d.fg2}"/></linearGradient>`;
  } else if (d.fillMode === "radial") {
    defs = `<radialGradient id="${fillId}" gradientUnits="userSpaceOnUse" cx="${num(cx)}" cy="${num(cx)}" r="${num(total * 0.72)}"><stop offset="0" stop-color="${d.fg}"/><stop offset="1" stop-color="${d.fg2}"/></radialGradient>`;
  }
  const fill = d.fillMode === "solid" ? d.fg : `url(#${fillId})`;
  const eyeFill = d.customEye ? d.eyeColor : fill;

  /* background */
  const bgFill = d.transparent ? (hasFrame ? "#ffffff" : null) : d.bg;
  const qrBg = bgFill
    ? `<rect width="${num(total)}" height="${num(total)}" fill="${bgFill}"${hasFrame ? ` rx="${num(total * 0.035)}"` : ""}/>`
    : "";

  /* logo */
  let logo = "";
  if (d.logo) {
    const bx = m + mid - half;
    const side = half * 2;
    const ix = m + mid - logoW / 2;
    const logoBg = d.transparent ? "#ffffff" : d.bg;
    logo =
      `<rect x="${num(bx)}" y="${num(bx)}" width="${num(side)}" height="${num(side)}" rx="0.9" fill="${logoBg}"/>` +
      `<image href="${d.logo}" x="${num(ix)}" y="${num(ix)}" width="${num(logoW)}" height="${num(logoW)}" preserveAspectRatio="xMidYMid meet"/>`;
  }

  const body =
    qrBg +
    (parts.length
      ? `<path d="${parts.join("")}" fill="${fill}"${d.dotStyle === "square" ? ' shape-rendering="crispEdges"' : ""}/>`
      : "") +
    `<path d="${rings.join("")}" fill="${eyeFill}" fill-rule="evenodd"/>` +
    `<path d="${dots.join("")}" fill="${eyeFill}"/>` +
    logo;

  let inner = body;
  if (hasFrame) {
    const caption = (d.frameText.trim() || "SCAN ME").slice(0, 24);
    const textColor = luminance(d.frameColor) > 0.45 ? "#111827" : "#ffffff";
    const fontSize = Math.min(labelH * 0.42, (W * 0.88) / (caption.length * 0.64));
    inner =
      `<rect width="${num(W)}" height="${num(H)}" rx="${num(total * 0.06)}" fill="${d.frameColor}"/>` +
      `<g transform="translate(${num(pad)} ${num(pad)})">${body}</g>` +
      `<text x="${num(W / 2)}" y="${num(pad + total + labelH / 2)}" text-anchor="middle" dominant-baseline="central" font-family="Inter, 'Segoe UI', Arial, sans-serif" font-weight="800" font-size="${num(fontSize)}" fill="${textColor}">${esc(caption)}</text>`;
  }

  const height = num((px * H) / W);
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${height}" viewBox="0 0 ${num(W)} ${num(H)}">` +
    (defs ? `<defs>${defs}</defs>` : "") +
    inner +
    `</svg>`;

  return { svg, width: px, height };
}

function svgToUrl(svg: string) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

async function rasterize(
  built: { svg: string; width: number; height: number },
  mime: string
): Promise<Blob> {
  const img = new Image();
  img.decoding = "async";
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("The browser could not render this QR code."));
    img.src = svgToUrl(built.svg);
  });

  const canvas = document.createElement("canvas");
  canvas.width = built.width;
  canvas.height = Math.round(built.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not available in this browser.");

  if (mime !== "image/png") {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("Unable to create the image file."))),
      mime,
      0.95
    );
  });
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

/* ------------------------------------------------------------------ */
/* Helpers: storage                                                    */
/* ------------------------------------------------------------------ */

function readStorage<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable or full: safe to ignore */
  }
}

const stripFields = (f: Fields): Fields => ({ ...f, wifiPassword: "" });
const stripDesign = (d: Design): Design => ({ ...d, logo: null });

/* ------------------------------------------------------------------ */
/* Small UI components                                                 */
/* ------------------------------------------------------------------ */

function DotIcon({ kind }: { kind: DotStyle }) {
  const cells: [number, number][] = [[3, 3], [13, 3], [3, 13], [13, 13]];
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor">
      {cells.map(([x, y], i) =>
        kind === "dots" ? (
          <circle key={i} cx={x + 4} cy={y + 4} r={4} />
        ) : (
          <rect
            key={i}
            x={x}
            y={y}
            width={8}
            height={8}
            rx={kind === "square" ? 0 : kind === "rounded" ? 2.5 : i % 3 === 0 ? 4 : 1}
          />
        )
      )}
    </svg>
  );
}

function EyeIcon({ kind }: { kind: EyeStyle }) {
  const [outer, , pupil] = EYE_RADII[kind];
  const scale = 18 / 7;
  const o = outer.map((v) => v * scale) as [number, number, number, number];
  const p = pupil.map((v) => v * scale) as [number, number, number, number];
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d={rr(4, 4, 16, 16, o)} fill="none" stroke="currentColor" strokeWidth="3" />
      <path d={rr(9, 9, 6, 6, p)} fill="currentColor" />
    </svg>
  );
}

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  icon,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
  icon?: (value: T) => ReactNode;
}) {
  return (
    <div className="qcg-field">
      <span className="qcg-label">{label}</span>
      <div className="qcg-seg" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <button
            type="button"
            key={option.value}
            role="radio"
            aria-checked={option.value === value}
            className={option.value === value ? "is-active" : ""}
            onClick={() => onChange(option.value)}
          >
            {icon?.(option.value)}
            <span>{option.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Range({
  id,
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}) {
  const pct = ((value - min) / (max - min)) * 100;
  return (
    <div className="qcg-field">
      <div className="qcg-range-head">
        <label className="qcg-label" htmlFor={id}>
          {label}
        </label>
        <strong>{display}</strong>
      </div>
      <input
        id={id}
        type="range"
        className="qcg-range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--p": `${pct}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

function Toggle({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="qcg-toggle">
      <span>
        <strong>{label}</strong>
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="qcg-switch" aria-hidden="true" />
    </label>
  );
}

function ColorField({
  id,
  label,
  value,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  return (
    <div className="qcg-field">
      <label className="qcg-label" htmlFor={id}>
        {label}
      </label>
      <div className={`qcg-color ${disabled ? "is-disabled" : ""}`}>
        <input
          id={id}
          type="color"
          value={HEX.test(value) ? value : "#000000"}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value.toLowerCase())}
        />
        <input
          type="text"
          className="qcg-hex"
          aria-label={`${label} hex value`}
          value={draft.toUpperCase()}
          maxLength={7}
          spellCheck={false}
          disabled={disabled}
          onChange={(event) => {
            let v = event.target.value.trim();
            if (!v.startsWith("#")) v = `#${v}`;
            setDraft(v);
            if (HEX.test(v)) onChange(v.toLowerCase());
          }}
          onBlur={() => setDraft(value)}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main component                                                      */
/* ------------------------------------------------------------------ */

export default function QRCodeGenerator() {
  const fileRef = useRef<HTMLInputElement>(null);
  const noticeTimer = useRef<number | undefined>(undefined);

  const [type, setType] = useState<QRType>("url");
  const [fields, setFields] = useState<Fields>(DEFAULT_FIELDS);
  const [design, setDesign] = useState<Design>(DEFAULT_DESIGN);
  const [tab, setTab] = useState<Tab>("content");
  const [format, setFormat] = useState<ExportFormat>("png");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const [hydrated, setHydrated] = useState(false);

  /* ---------- load saved work ---------- */
  useEffect(() => {
    const saved = readStorage<{ type?: QRType; fields?: Fields; design?: Partial<Design> }>(STORAGE_KEY);
    if (saved) {
      if (saved.type && TYPE_OPTIONS.some((o) => o.value === saved.type)) setType(saved.type);
      if (saved.fields) setFields({ ...DEFAULT_FIELDS, ...saved.fields, wifiPassword: "" });
      if (saved.design) setDesign({ ...DEFAULT_DESIGN, ...saved.design, logo: null });
    }
    const savedHistory = readStorage<HistoryItem[]>(HISTORY_KEY);
    if (Array.isArray(savedHistory)) {
      setHistory(
        savedHistory
          .filter((item) => item && TYPE_OPTIONS.some((o) => o.value === item.type))
          .map((item) => ({
            ...item,
            fields: { ...DEFAULT_FIELDS, ...item.fields },
            design: { ...DEFAULT_DESIGN, ...item.design, logo: null },
          }))
          .slice(0, 10)
      );
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    writeStorage(STORAGE_KEY, {
      type,
      fields: stripFields(fields),
      design: stripDesign(design),
    });
  }, [hydrated, type, fields, design]);

  useEffect(() => {
    if (!hydrated) return;
    writeStorage(HISTORY_KEY, history);
  }, [hydrated, history]);

  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);

  /* ---------- derived state ---------- */
  const payload = useMemo(() => buildPayload(type, fields), [type, fields]);
  const validationError = useMemo(() => validateFields(type, fields), [type, fields]);
  const effectiveLevel: ErrorLevel = design.logo ? "H" : design.errorLevel;
  const selectedType = TYPE_OPTIONS.find((o) => o.value === type) ?? TYPE_OPTIONS[0];

  const qrResult = useMemo(() => {
    if (validationError) return { error: validationError, qr: null };
    try {
      const qr = QRCode.create(payload, { errorCorrectionLevel: effectiveLevel });
      return { error: "", qr };
    } catch {
      return {
        error:
          "This content is too long for a QR code at this error-correction level. Shorten it or choose a lower level.",
        qr: null,
      };
    }
  }, [validationError, payload, effectiveLevel]);

  const qr = qrResult.qr;
  const error = qrResult.error;

  const preview = useMemo(() => {
    if (!qr) return null;
    const built = buildSvg(qr.modules as Matrix, design, 640);
    return svgToUrl(built.svg);
  }, [qr, design]);

  const assessment = useMemo(() => (qr ? assess(design, qr.version) : null), [qr, design]);

  const thumbs = useMemo(
    () =>
      history.map((item) => {
        if (validateFields(item.type, item.fields)) return null;
        try {
          const q = QRCode.create(buildPayload(item.type, item.fields), {
            errorCorrectionLevel: "M",
          });
          const built = buildSvg(
            q.modules as Matrix,
            { ...item.design, logo: null, frame: "none", margin: 1 },
            96
          );
          return svgToUrl(built.svg);
        } catch {
          return null;
        }
      }),
    [history]
  );

  /* ---------- helpers ---------- */
  const flash = useCallback((kind: Notice["kind"], text: string) => {
    window.clearTimeout(noticeTimer.current);
    setNotice({ kind, text });
    noticeTimer.current = window.setTimeout(() => setNotice(null), 2600);
  }, []);

  const setField = (key: string, value: string) =>
    setFields((previous) => ({ ...previous, [key]: value }));

  const setD = <K extends keyof Design>(key: K, value: Design[K]) =>
    setDesign((previous) => ({ ...previous, [key]: value }));

  const applyPreset = (preset: (typeof PRESETS)[number]) =>
    setDesign((previous) => ({
      ...previous,
      fillMode: preset.fillMode,
      fg: preset.fg,
      fg2: preset.fg2,
      bg: preset.bg,
      transparent: false,
      customEye: false,
    }));

  const saveHistory = useCallback(() => {
    if (!qr) return;
    const sig = JSON.stringify({ type, fields: stripFields(fields), design: stripDesign(design) });
    const item: HistoryItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      sig,
      type,
      fields: stripFields(fields),
      design: stripDesign(design),
      title: titleOf(type, fields, payload),
      ts: Date.now(),
    };
    setHistory((previous) => [item, ...previous.filter((h) => h.sig !== sig)].slice(0, 10));
  }, [qr, type, fields, design, payload]);

  const buildForExport = () => (qr ? buildSvg(qr.modules as Matrix, design, design.exportSize) : null);

  /* ---------- actions ---------- */
  const downloadFile = async () => {
    const built = buildForExport();
    if (!built) return;
    setBusy(true);
    try {
      let blob: Blob;
      let ext: string;

      if (format === "svg") {
        blob = new Blob([built.svg], { type: "image/svg+xml;charset=utf-8" });
        ext = "svg";
      } else {
        const mime = format === "jpeg" ? "image/jpeg" : format === "webp" ? "image/webp" : "image/png";
        blob = await rasterize(built, mime);
        ext = blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png";
      }

      triggerDownload(blob, `toolsab-qr-${type}.${ext}`);
      saveHistory();
      flash("success", `Downloaded ${ext.toUpperCase()} file.`);
    } catch (err) {
      flash("error", err instanceof Error ? err.message : "Unable to download the file.");
    } finally {
      setBusy(false);
    }
  };

  const copyImage = async () => {
    const built = buildForExport();
    if (!built) return;
    if (!navigator.clipboard || typeof ClipboardItem === "undefined") {
      flash("error", "Copying images is not supported in this browser. Use Download instead.");
      return;
    }
    setBusy(true);
    try {
      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": rasterize(built, "image/png") }),
      ]);
      saveHistory();
      flash("success", "QR code image copied.");
    } catch {
      flash("error", "Unable to copy the image. Use Download instead.");
    } finally {
      setBusy(false);
    }
  };

  const copyContent = async () => {
    try {
      await navigator.clipboard.writeText(payload);
      flash("success", "Encoded content copied.");
    } catch {
      flash("error", "Clipboard access is unavailable. Copy the content manually.");
    }
  };

  const printCode = () => {
    const built = buildForExport();
    if (!built) return;
    const win = window.open("", "_blank");
    if (!win) {
      flash("error", "Pop-ups are blocked. Allow pop-ups to print.");
      return;
    }
    win.document.write(
      `<!doctype html><html><head><title>QR code</title><style>html,body{margin:0}body{display:grid;place-items:center;min-height:100vh}img{width:min(80vw,480px);height:auto}</style></head><body><img alt="QR code" src="${svgToUrl(built.svg)}" onload="setTimeout(function(){window.print()},150)"/></body></html>`
    );
    win.document.close();
    saveHistory();
  };

  const onLogoChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      flash("error", "Choose an image file (PNG, JPG, SVG or WebP).");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      flash("error", "Logo must be smaller than 2 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setD("logo", reader.result);
    };
    reader.onerror = () => flash("error", "Unable to read that image.");
    reader.readAsDataURL(file);
  };

  const restoreHistory = (item: HistoryItem) => {
    setType(item.type);
    setFields({ ...DEFAULT_FIELDS, ...item.fields });
    setDesign((previous) => ({ ...DEFAULT_DESIGN, ...item.design, logo: previous.logo }));
    setTab("content");
    flash("success", item.type === "wifi" ? "Restored. Re-enter the Wi-Fi password." : "Design restored.");
  };

  const reset = () => {
    setType("url");
    setFields(DEFAULT_FIELDS);
    setDesign(DEFAULT_DESIGN);
    setTab("content");
    setFormat("png");
    setNotice(null);
  };

  /* ---------- field renderer ---------- */
  const renderField = (def: FieldDef) => {
    if (def.showIf && !def.showIf(fields)) return null;
    const id = `qcg-f-${def.key}`;
    const value = fields[def.key] ?? "";

    if (def.kind === "checkbox") {
      return (
        <div className="qcg-field" key={def.key}>
          <Toggle
            label={def.label}
            hint={def.hint}
            checked={value === "true"}
            onChange={(checked) => setField(def.key, checked ? "true" : "false")}
          />
        </div>
      );
    }

    let control: ReactNode;
    if (def.kind === "textarea") {
      control = (
        <textarea
          id={id}
          className="qcg-textarea"
          rows={4}
          value={value}
          maxLength={2000}
          placeholder={def.placeholder}
          onChange={(event) => setField(def.key, event.target.value)}
        />
      );
    } else if (def.kind === "select") {
      control = (
        <select
          id={id}
          className="qcg-select"
          value={value}
          onChange={(event) => setField(def.key, event.target.value)}
        >
          {def.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    } else {
      control = (
        <input
          id={id}
          className="qcg-input"
          type={def.kind === "password" ? "password" : "text"}
          inputMode={def.inputMode}
          autoComplete="off"
          value={value}
          maxLength={500}
          placeholder={def.placeholder}
          onChange={(event) => setField(def.key, event.target.value)}
        />
      );
    }

    return (
      <div className={`qcg-field ${def.half ? "is-half" : ""}`} key={def.key}>
        <label className="qcg-label" htmlFor={id}>
          {def.label}
          {def.optional && <em>optional</em>}
        </label>
        {control}
        {def.hint && <p className="qcg-helper">{def.hint}</p>}
      </div>
    );
  };

  const isReady = !!qr && !error;
  const gradientOn = design.fillMode !== "solid";

  /* ---------- render ---------- */
  return (
    <ToolShell title="QR Code Generator" onReset={reset} wide>
      <div className="qcg">
        <header className="qcg-intro">
          <div className="qcg-intro-icon" aria-hidden="true">▦</div>
          <div>
            <span className="qcg-eyebrow">ToolsAB browser tool</span>
            <h2>Professional QR Code Generator</h2>
            <p>
              Build scannable QR codes for links, Wi-Fi, contacts, WhatsApp, UPI payments and
              more. Style them with gradients, custom shapes, a logo and a caption frame, then
              export in high resolution. Everything runs in your browser.
            </p>
          </div>
        </header>

        <div className="qcg-workspace">
          {/* ---------------- Editor ---------------- */}
          <section className="qcg-editor" aria-label="QR code settings">
            <div className="qcg-tabs" role="tablist" aria-label="Editor sections">
              {(
                [
                  ["content", "Content"],
                  ["design", "Design"],
                  ["extras", "Logo & frame"],
                ] as [Tab, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  className={tab === key ? "is-active" : ""}
                  onClick={() => setTab(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === "content" && (
              <div className="qcg-pane" role="tabpanel">
                <span className="qcg-label">QR code type</span>
                <div className="qcg-types" role="radiogroup" aria-label="QR code type">
                  {TYPE_OPTIONS.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      role="radio"
                      aria-checked={option.value === type}
                      className={option.value === type ? "is-active" : ""}
                      onClick={() => setType(option.value)}
                    >
                      <span className="qcg-type-glyph" aria-hidden="true">{option.glyph}</span>
                      <span>{option.label}</span>
                    </button>
                  ))}
                </div>
                <p className="qcg-helper qcg-type-desc">{selectedType.description}</p>

                <div className="qcg-form">{FIELD_DEFS[type].map(renderField)}</div>

                <div className="qcg-input-actions">
                  <button
                    type="button"
                    className="qcg-text-button"
                    onClick={() => setFields((previous) => ({ ...previous, ...SAMPLES[type] }))}
                  >
                    Fill with an example
                  </button>
                  <button
                    type="button"
                    className="qcg-text-button"
                    onClick={copyContent}
                    disabled={!isReady}
                  >
                    Copy encoded content
                  </button>
                </div>
              </div>
            )}

            {tab === "design" && (
              <div className="qcg-pane" role="tabpanel">
                <div className="qcg-field">
                  <span className="qcg-label">Color themes</span>
                  <div className="qcg-presets">
                    {PRESETS.map((preset) => (
                      <button
                        key={preset.name}
                        type="button"
                        className="qcg-preset"
                        onClick={() => applyPreset(preset)}
                        title={preset.name}
                      >
                        <span
                          className="qcg-swatch"
                          style={{
                            background: `linear-gradient(135deg, ${preset.fg}, ${preset.fg2})`,
                            outlineColor: preset.bg,
                          }}
                        />
                        <span>{preset.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <Segmented
                  label="Pattern style"
                  value={design.dotStyle}
                  options={DOT_OPTIONS}
                  onChange={(v) => setD("dotStyle", v)}
                  icon={(v) => <DotIcon kind={v} />}
                />

                <Segmented
                  label="Corner eye style"
                  value={design.eyeStyle}
                  options={EYE_OPTIONS}
                  onChange={(v) => setD("eyeStyle", v)}
                  icon={(v) => <EyeIcon kind={v} />}
                />

                <Segmented<FillMode>
                  label="Code color"
                  value={design.fillMode}
                  options={[
                    { value: "solid", label: "Solid" },
                    { value: "linear", label: "Linear gradient" },
                    { value: "radial", label: "Radial gradient" },
                  ]}
                  onChange={(v) => setD("fillMode", v)}
                />

                <div className="qcg-form">
                  <div className={`qcg-field ${gradientOn ? "is-half" : ""}`}>
                    <ColorField
                      id="qcg-fg"
                      label={gradientOn ? "Start color" : "Code color"}
                      value={design.fg}
                      onChange={(v) => setD("fg", v)}
                    />
                  </div>
                  {gradientOn && (
                    <div className="qcg-field is-half">
                      <ColorField
                        id="qcg-fg2"
                        label="End color"
                        value={design.fg2}
                        onChange={(v) => setD("fg2", v)}
                      />
                    </div>
                  )}
                </div>

                {design.fillMode === "linear" && (
                  <Range
                    id="qcg-angle"
                    label="Gradient angle"
                    value={design.angle}
                    min={0}
                    max={360}
                    step={15}
                    display={`${design.angle}°`}
                    onChange={(v) => setD("angle", v)}
                  />
                )}

                <Toggle
                  label="Custom eye color"
                  hint="Use a separate color for the three corner squares."
                  checked={design.customEye}
                  onChange={(v) => setD("customEye", v)}
                />
                {design.customEye && (
                  <ColorField
                    id="qcg-eye"
                    label="Eye color"
                    value={design.eyeColor}
                    onChange={(v) => setD("eyeColor", v)}
                  />
                )}

                <div className="qcg-divider" />

                <ColorField
                  id="qcg-bg"
                  label="Background color"
                  value={design.bg}
                  disabled={design.transparent}
                  onChange={(v) => setD("bg", v)}
                />
                <Toggle
                  label="Transparent background"
                  hint="Best for PNG, WebP and SVG on light surfaces. JPG always uses white."
                  checked={design.transparent}
                  onChange={(v) => setD("transparent", v)}
                />

                <div className="qcg-divider" />

                <Range
                  id="qcg-margin"
                  label="Quiet zone"
                  value={design.margin}
                  min={0}
                  max={8}
                  step={1}
                  display={`${design.margin} modules`}
                  onChange={(v) => setD("margin", v)}
                />

                <div className="qcg-field">
                  <label className="qcg-label" htmlFor="qcg-level">
                    Error correction
                  </label>
                  <select
                    id="qcg-level"
                    className="qcg-select"
                    value={effectiveLevel}
                    disabled={!!design.logo}
                    onChange={(event) => setD("errorLevel", event.target.value as ErrorLevel)}
                  >
                    <option value="L">Low · recovers 7%</option>
                    <option value="M">Medium · recovers 15%</option>
                    <option value="Q">Quartile · recovers 25%</option>
                    <option value="H">High · recovers 30%</option>
                  </select>
                  <p className="qcg-helper">
                    {design.logo
                      ? "High is applied automatically while a logo is on the code."
                      : "Higher levels survive more damage but make the pattern denser."}
                  </p>
                </div>
              </div>
            )}

            {tab === "extras" && (
              <div className="qcg-pane" role="tabpanel">
                <div className="qcg-field">
                  <span className="qcg-label">Center logo</span>
                  {design.logo ? (
                    <div className="qcg-logo-row">
                      <img src={design.logo} alt="Selected logo" className="qcg-logo-thumb" />
                      <div>
                        <strong>Logo added</strong>
                        <small>The code switches to high error correction.</small>
                      </div>
                      <button type="button" className="qcg-text-button" onClick={() => setD("logo", null)}>
                        Remove
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="qcg-upload"
                      onClick={() => fileRef.current?.click()}
                    >
                      <span aria-hidden="true">＋</span>
                      <strong>Upload a logo</strong>
                      <small>PNG, JPG, SVG or WebP, up to 2 MB</small>
                    </button>
                  )}
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={onLogoChange}
                  />
                </div>

                {design.logo && (
                  <Range
                    id="qcg-logo-size"
                    label="Logo size"
                    value={design.logoSize}
                    min={10}
                    max={30}
                    step={1}
                    display={`${design.logoSize}%`}
                    onChange={(v) => setD("logoSize", v)}
                  />
                )}

                <div className="qcg-divider" />

                <Segmented<FrameMode>
                  label="Frame"
                  value={design.frame}
                  options={[
                    { value: "none", label: "No frame" },
                    { value: "label", label: "Caption frame" },
                  ]}
                  onChange={(v) => setD("frame", v)}
                />

                {design.frame === "label" && (
                  <>
                    <div className="qcg-field">
                      <label className="qcg-label" htmlFor="qcg-frame-text">
                        Caption
                      </label>
                      <input
                        id="qcg-frame-text"
                        className="qcg-input"
                        value={design.frameText}
                        maxLength={24}
                        placeholder="SCAN ME"
                        onChange={(event) => setD("frameText", event.target.value)}
                      />
                    </div>
                    <ColorField
                      id="qcg-frame-color"
                      label="Frame color"
                      value={design.frameColor}
                      onChange={(v) => setD("frameColor", v)}
                    />
                  </>
                )}
              </div>
            )}

            {error && (
              <div className="qcg-error" role="alert">
                {error}
              </div>
            )}
          </section>

          {/* ---------------- Preview ---------------- */}
          <section className="qcg-preview-panel" aria-label="QR code preview">
            <div className="qcg-preview-top">
              <div>
                <span className="qcg-preview-kicker">Live preview</span>
                <h3>Your QR code</h3>
              </div>
              <span className={`qcg-status ${isReady ? "is-ready" : ""}`}>
                {isReady ? "● Ready to scan" : "○ Waiting for content"}
              </span>
            </div>

            <div className={`qcg-canvas-area ${design.transparent ? "is-checker" : ""}`}>
              {preview ? (
                <img src={preview} alt="Generated QR code preview" className="qcg-preview-img" />
              ) : (
                <div className="qcg-empty-preview">
                  <div aria-hidden="true">▦</div>
                  <strong>QR preview unavailable</strong>
                  <span>Complete the content to see your QR code.</span>
                </div>
              )}
            </div>

            <div className="qcg-stats">
              <div>
                <span>Type</span>
                <strong>{selectedType.label}</strong>
              </div>
              <div>
                <span>Version</span>
                <strong>{qr ? qr.version : "–"}</strong>
              </div>
              <div>
                <span>Grid</span>
                <strong>{qr ? `${qr.modules.size}×${qr.modules.size}` : "–"}</strong>
              </div>
              <div>
                <span>Level</span>
                <strong>{effectiveLevel}</strong>
              </div>
            </div>

            {assessment && (
              <div className={`qcg-score is-${assessment.label.toLowerCase()}`}>
                <div className="qcg-score-head">
                  <strong>Scan reliability</strong>
                  <span>{assessment.label}</span>
                </div>
                <div className="qcg-score-bar" aria-hidden="true">
                  <i style={{ width: `${assessment.score}%` }} />
                </div>
                <ul>
                  {assessment.tips.map((tip) => (
                    <li key={tip}>{tip}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="qcg-export">
              <div className="qcg-export-head">
                <h4>Export</h4>
                <span>
                  {format === "svg" ? "Vector, scales to any size" : `${design.exportSize} px wide`}
                </span>
              </div>

              <div className="qcg-seg" role="radiogroup" aria-label="File format">
                {FORMAT_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={format === option.value}
                    className={format === option.value ? "is-active" : ""}
                    onClick={() => setFormat(option.value)}
                  >
                    <span>{option.label}</span>
                  </button>
                ))}
              </div>

              {format !== "svg" && (
                <Range
                  id="qcg-export-size"
                  label="Image width"
                  value={design.exportSize}
                  min={256}
                  max={2048}
                  step={64}
                  display={`${design.exportSize}px`}
                  onChange={(v) => setD("exportSize", v)}
                />
              )}

              <button
                type="button"
                className="qcg-generate"
                onClick={() => void downloadFile()}
                disabled={!isReady || busy}
              >
                {busy ? "Preparing…" : `Download ${FORMAT_OPTIONS.find((o) => o.value === format)?.label}`}
                <span aria-hidden="true">↓</span>
              </button>

              <div className="qcg-secondary">
                <button type="button" onClick={() => void copyImage()} disabled={!isReady || busy}>
                  Copy image
                </button>
                <button type="button" onClick={printCode} disabled={!isReady || busy}>
                  Print
                </button>
                <button
                  type="button"
                  onClick={() => {
                    saveHistory();
                    flash("success", "Saved to history.");
                  }}
                  disabled={!isReady}
                >
                  Save to history
                </button>
              </div>
            </div>

            <div className="qcg-privacy">
              <span aria-hidden="true">✓</span>
              QR codes are generated locally in your browser. Your content is never uploaded to
              the ToolsAB server.
            </div>
          </section>
        </div>

        {history.length > 0 && (
          <section className="qcg-history" aria-label="History">
            <div className="qcg-history-heading">
              <div>
                <span className="qcg-preview-kicker">Recent</span>
                <h3>Saved codes</h3>
              </div>
              <button type="button" className="qcg-text-button" onClick={() => setHistory([])}>
                Clear history
              </button>
            </div>

            <div className="qcg-history-list">
              {history.map((item, index) => (
                <button
                  type="button"
                  key={item.id}
                  className="qcg-history-item"
                  onClick={() => restoreHistory(item)}
                >
                  <span className="qcg-history-icon" aria-hidden="true">
                    {thumbs[index] ? (
                      <img src={thumbs[index] as string} alt="" />
                    ) : (
                      TYPE_OPTIONS.find((o) => o.value === item.type)?.glyph
                    )}
                  </span>
                  <span className="qcg-history-content">
                    <strong>{item.title}</strong>
                    <small>
                      {TYPE_OPTIONS.find((o) => o.value === item.type)?.label}
                      {" · "}
                      {new Date(item.ts).toLocaleString([], {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </small>
                  </span>
                  <span className="qcg-restore">Restore</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {notice && (
          <div className={`qcg-toast is-${notice.kind}`} role="status" aria-live="polite">
            {notice.text}
          </div>
        )}

        <style jsx global>{`
          .qcg {
            width: 100%;
            color: #172033;
          }

          .qcg *,
          .qcg *::before,
          .qcg *::after {
            box-sizing: border-box;
          }

          .qcg button {
            font: inherit;
          }

          .qcg button:focus-visible,
          .qcg input:focus-visible,
          .qcg select:focus-visible,
          .qcg textarea:focus-visible {
            outline: 3px solid rgba(241, 90, 36, 0.28);
            outline-offset: 2px;
          }

          /* ---------- intro ---------- */
          .qcg-intro {
            display: flex;
            align-items: flex-start;
            gap: 18px;
            padding: 8px 2px 26px;
          }

          .qcg-intro-icon {
            display: grid;
            flex: 0 0 56px;
            width: 56px;
            height: 56px;
            place-items: center;
            border-radius: 17px;
            background: linear-gradient(135deg, #f15a24, #ff8a3d);
            box-shadow: 0 10px 24px rgba(241, 90, 36, 0.28);
            color: #fff;
            font-size: 30px;
          }

          .qcg-eyebrow,
          .qcg-preview-kicker {
            color: #f15a24;
            font-size: 11px;
            font-weight: 800;
            letter-spacing: 0.4px;
          }

          .qcg-intro h2 {
            margin: 4px 0 7px;
            color: #172033;
            font-size: clamp(22px, 3vw, 29px);
            font-weight: 800;
            letter-spacing: -0.8px;
          }

          .qcg-intro p {
            max-width: 700px;
            margin: 0;
            color: #697386;
            font-size: 14px;
            line-height: 1.7;
          }

          /* ---------- layout ---------- */
          .qcg-workspace {
            display: grid;
            grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
            gap: 20px;
            align-items: start;
          }

          .qcg-editor,
          .qcg-preview-panel,
          .qcg-history {
            min-width: 0;
            padding: 22px;
            border: 1px solid #e8ebf0;
            border-radius: 20px;
            background: #fff;
            box-shadow: 0 10px 34px rgba(20, 30, 50, 0.05);
          }

          .qcg-preview-panel {
            position: sticky;
            top: 18px;
            background:
              radial-gradient(120% 60% at 100% 0%, rgba(241, 90, 36, 0.07), transparent 60%),
              #fff;
          }

          /* ---------- tabs ---------- */
          .qcg-tabs {
            display: grid;
            grid-template-columns: repeat(3, 1fr);
            gap: 4px;
            margin-bottom: 22px;
            padding: 4px;
            border-radius: 13px;
            background: #f3f5f8;
          }

          .qcg-tabs button {
            min-height: 38px;
            border: 0;
            border-radius: 10px;
            background: transparent;
            color: #667085;
            font-size: 13px;
            font-weight: 700;
            cursor: pointer;
            transition: background 0.18s, color 0.18s, box-shadow 0.18s;
          }

          .qcg-tabs button:hover:not(.is-active) {
            color: #344054;
          }

          .qcg-tabs button.is-active {
            background: #fff;
            box-shadow: 0 2px 8px rgba(20, 30, 50, 0.1);
            color: #e24a14;
          }

          .qcg-pane {
            display: grid;
            gap: 18px;
          }

          /* ---------- type tiles ---------- */
          .qcg-types {
            display: grid;
            grid-template-columns: repeat(5, minmax(0, 1fr));
            gap: 8px;
          }

          .qcg-types button {
            display: flex;
            min-width: 0;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 6px;
            padding: 11px 4px;
            border: 1px solid #e5e9ef;
            border-radius: 12px;
            background: #fff;
            color: #475467;
            font-size: 11px;
            font-weight: 700;
            cursor: pointer;
            transition: border-color 0.18s, background 0.18s, transform 0.18s;
          }

          .qcg-types button > span:last-child {
            max-width: 100%;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }

          .qcg-types button:hover {
            border-color: #f5b49b;
            transform: translateY(-1px);
          }

          .qcg-types button.is-active {
            border-color: #f15a24;
            background: linear-gradient(160deg, #fff5f0, #ffe9df);
            color: #c93f0e;
            box-shadow: 0 0 0 3px rgba(241, 90, 36, 0.1);
          }

          .qcg-type-glyph {
            font-size: 19px;
            font-weight: 800;
            line-height: 1;
          }

          .qcg-type-desc {
            margin: -6px 0 0;
          }

          /* ---------- form controls ---------- */
          .qcg-form {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 16px 14px;
          }

          .qcg-field {
            min-width: 0;
            grid-column: 1 / -1;
          }

          .qcg-field.is-half {
            grid-column: auto;
          }

          .qcg-pane > .qcg-field,
          .qcg-pane > .qcg-toggle {
            grid-column: auto;
          }

          .qcg-label {
            display: block;
            margin: 0 0 8px;
            color: #354054;
            font-size: 12px;
            font-weight: 750;
          }

          .qcg-label em {
            margin-left: 6px;
            color: #98a1af;
            font-size: 10px;
            font-style: normal;
            font-weight: 600;
          }

          .qcg-select,
          .qcg-input,
          .qcg-textarea {
            width: 100%;
            min-height: 46px;
            padding: 11px 13px;
            border: 1px solid #dfe4eb;
            border-radius: 11px;
            outline: none;
            background: #fff;
            color: #202b3d;
            font: inherit;
            font-size: 13px;
            transition: border-color 0.18s, box-shadow 0.18s;
          }

          .qcg-textarea {
            min-height: 96px;
            resize: vertical;
          }

          .qcg-select:disabled {
            background: #f7f8fa;
            color: #98a1af;
          }

          .qcg-select:focus,
          .qcg-input:focus,
          .qcg-textarea:focus {
            border-color: #f15a24;
            box-shadow: 0 0 0 3px rgba(241, 90, 36, 0.12);
          }

          .qcg-helper {
            margin: 7px 0 0;
            color: #8992a1;
            font-size: 11px;
            line-height: 1.55;
          }

          .qcg-input-actions {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
          }

          .qcg-text-button {
            padding: 5px 0;
            border: 0;
            background: transparent;
            color: #e24a14;
            font-size: 12px;
            font-weight: 750;
            cursor: pointer;
          }

          .qcg-text-button:disabled {
            opacity: 0.4;
            cursor: not-allowed;
          }

          .qcg-text-button:hover:not(:disabled) {
            color: #b93a0d;
            text-decoration: underline;
          }

          .qcg-divider {
            height: 1px;
            background: #edf0f4;
          }

          /* ---------- segmented ---------- */
          .qcg-seg {
            display: grid;
            grid-auto-flow: column;
            grid-auto-columns: minmax(0, 1fr);
            gap: 4px;
            padding: 4px;
            border-radius: 12px;
            background: #f3f5f8;
          }

          .qcg-seg button {
            display: flex;
            min-height: 40px;
            align-items: center;
            justify-content: center;
            gap: 7px;
            padding: 6px 8px;
            border: 0;
            border-radius: 9px;
            background: transparent;
            color: #667085;
            font-size: 12px;
            font-weight: 700;
            cursor: pointer;
            transition: background 0.18s, color 0.18s;
          }

          .qcg-seg button span {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }

          .qcg-seg button svg {
            flex: 0 0 auto;
          }

          .qcg-seg button:hover:not(.is-active) {
            color: #344054;
          }

          .qcg-seg button.is-active {
            background: #fff;
            box-shadow: 0 2px 8px rgba(20, 30, 50, 0.1);
            color: #e24a14;
          }

          /* ---------- presets ---------- */
          .qcg-presets {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
          }

          .qcg-preset {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 6px 12px 6px 7px;
            border: 1px solid #e5e9ef;
            border-radius: 30px;
            background: #fff;
            color: #475467;
            font-size: 12px;
            font-weight: 700;
            cursor: pointer;
            transition: border-color 0.18s, transform 0.18s;
          }

          .qcg-preset:hover {
            border-color: #f5a080;
            transform: translateY(-1px);
          }

          .qcg-swatch {
            width: 22px;
            height: 22px;
            border-radius: 50%;
            outline: 2px solid;
            outline-offset: -2px;
            box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.08);
          }

          /* ---------- color field ---------- */
          .qcg-color {
            display: flex;
            min-height: 46px;
            align-items: center;
            gap: 10px;
            padding: 5px 10px 5px 6px;
            border: 1px solid #dfe4eb;
            border-radius: 11px;
            background: #fff;
          }

          .qcg-color.is-disabled {
            opacity: 0.5;
          }

          .qcg-color input[type="color"] {
            width: 34px;
            height: 34px;
            padding: 0;
            border: 0;
            border-radius: 8px;
            background: transparent;
            cursor: pointer;
          }

          .qcg-hex {
            width: 100%;
            min-width: 0;
            border: 0;
            outline: none;
            background: transparent;
            color: #344054;
            font: inherit;
            font-size: 12px;
            font-weight: 700;
            letter-spacing: 0.4px;
          }

          /* ---------- range ---------- */
          .qcg-range-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
          }

          .qcg-range-head strong {
            margin-bottom: 8px;
            color: #e24a14;
            font-size: 12px;
          }

          .qcg-range {
            width: 100%;
            height: 6px;
            margin: 8px 0 4px;
            border-radius: 6px;
            appearance: none;
            -webkit-appearance: none;
            background: linear-gradient(90deg, #f15a24 var(--p, 50%), #e6e9ef var(--p, 50%));
            cursor: pointer;
          }

          .qcg-range::-webkit-slider-thumb {
            width: 20px;
            height: 20px;
            border: 3px solid #f15a24;
            border-radius: 50%;
            appearance: none;
            -webkit-appearance: none;
            background: #fff;
            box-shadow: 0 2px 6px rgba(241, 90, 36, 0.35);
          }

          .qcg-range::-moz-range-thumb {
            width: 14px;
            height: 14px;
            border: 3px solid #f15a24;
            border-radius: 50%;
            background: #fff;
            box-shadow: 0 2px 6px rgba(241, 90, 36, 0.35);
          }

          /* ---------- toggle ---------- */
          .qcg-toggle {
            display: flex;
            position: relative;
            align-items: center;
            justify-content: space-between;
            gap: 14px;
            padding: 4px 0;
            cursor: pointer;
          }

          .qcg-toggle strong,
          .qcg-toggle small {
            display: block;
          }

          .qcg-toggle strong {
            color: #344054;
            font-size: 12px;
          }

          .qcg-toggle small {
            max-width: 330px;
            margin-top: 4px;
            color: #8992a1;
            font-size: 11px;
            line-height: 1.5;
          }

          .qcg-toggle input {
            position: absolute;
            width: 1px;
            height: 1px;
            opacity: 0;
          }

          .qcg-switch {
            position: relative;
            flex: 0 0 42px;
            width: 42px;
            height: 24px;
            border-radius: 30px;
            background: #cbd2dc;
            transition: background 0.2s;
          }

          .qcg-switch::after {
            position: absolute;
            top: 3px;
            left: 3px;
            width: 18px;
            height: 18px;
            border-radius: 50%;
            background: #fff;
            content: "";
            transition: transform 0.2s;
          }

          .qcg-toggle input:checked + .qcg-switch {
            background: linear-gradient(135deg, #f15a24, #ff8a3d);
          }

          .qcg-toggle input:checked + .qcg-switch::after {
            transform: translateX(18px);
          }

          .qcg-toggle input:focus-visible + .qcg-switch {
            outline: 3px solid rgba(241, 90, 36, 0.28);
            outline-offset: 2px;
          }

          /* ---------- logo ---------- */
          .qcg-upload {
            display: flex;
            width: 100%;
            flex-direction: column;
            align-items: center;
            gap: 4px;
            padding: 22px 16px;
            border: 1.5px dashed #f2b9a3;
            border-radius: 14px;
            background: #fffaf7;
            color: #344054;
            cursor: pointer;
            transition: background 0.18s, border-color 0.18s;
          }

          .qcg-upload:hover {
            border-color: #f15a24;
            background: #fff3ec;
          }

          .qcg-upload span {
            color: #f15a24;
            font-size: 26px;
            line-height: 1;
          }

          .qcg-upload strong {
            font-size: 13px;
          }

          .qcg-upload small,
          .qcg-logo-row small {
            display: block;
            color: #8992a1;
            font-size: 11px;
          }

          .qcg-logo-row {
            display: flex;
            align-items: center;
            gap: 12px;
            padding: 10px;
            border: 1px solid #e5e9ef;
            border-radius: 12px;
          }

          .qcg-logo-row > div {
            flex: 1;
            min-width: 0;
          }

          .qcg-logo-row strong {
            display: block;
            color: #344054;
            font-size: 12px;
          }

          .qcg-logo-thumb {
            width: 48px;
            height: 48px;
            border-radius: 10px;
            background: #f3f5f8;
            object-fit: contain;
          }

          /* ---------- error ---------- */
          .qcg-error {
            margin-top: 16px;
            padding: 11px 13px;
            border: 1px solid #fecaca;
            border-radius: 10px;
            background: #fff5f5;
            color: #b42318;
            font-size: 12px;
            line-height: 1.5;
          }

          /* ---------- preview ---------- */
          .qcg-preview-top {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            margin-bottom: 18px;
          }

          .qcg-preview-top h3,
          .qcg-history-heading h3 {
            margin: 4px 0 0;
            color: #1c2638;
            font-size: 19px;
            font-weight: 800;
          }

          .qcg-status {
            padding: 6px 11px;
            border-radius: 20px;
            background: #f3f5f8;
            color: #7a8494;
            font-size: 11px;
            font-weight: 700;
            white-space: nowrap;
          }

          .qcg-status.is-ready {
            background: #ecfdf5;
            color: #168452;
          }

          .qcg-canvas-area {
            display: flex;
            min-height: 330px;
            align-items: center;
            justify-content: center;
            padding: 22px;
            border: 1px dashed #dce2e9;
            border-radius: 16px;
            background-color: #fafbfc;
            background-image: radial-gradient(#e7eaf0 0.7px, transparent 0.7px);
            background-size: 13px 13px;
          }

          .qcg-canvas-area.is-checker {
            background-color: #fff;
            background-image:
              linear-gradient(45deg, #eceff3 25%, transparent 25%, transparent 75%, #eceff3 75%),
              linear-gradient(45deg, #eceff3 25%, transparent 25%, transparent 75%, #eceff3 75%);
            background-position: 0 0, 8px 8px;
            background-size: 16px 16px;
          }

          .qcg-preview-img {
            display: block;
            width: 100%;
            max-width: 340px;
            height: auto;
            border-radius: 6px;
            box-shadow: 0 12px 34px rgba(20, 30, 50, 0.14);
          }

          .qcg-empty-preview {
            display: flex;
            min-height: 240px;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 9px;
            text-align: center;
          }

          .qcg-empty-preview div {
            color: #c3cad5;
            font-size: 48px;
          }

          .qcg-empty-preview strong {
            color: #475467;
            font-size: 13px;
          }

          .qcg-empty-preview span {
            max-width: 240px;
            color: #929baa;
            font-size: 12px;
            line-height: 1.5;
          }

          .qcg-stats {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 10px;
            margin: 16px 0;
            padding: 14px 0;
            border-top: 1px solid #edf0f4;
            border-bottom: 1px solid #edf0f4;
          }

          .qcg-stats span,
          .qcg-stats strong {
            display: block;
          }

          .qcg-stats span {
            margin-bottom: 5px;
            color: #98a1af;
            font-size: 11px;
            font-weight: 700;
          }

          .qcg-stats strong {
            overflow-wrap: anywhere;
            color: #344054;
            font-size: 12px;
          }

          /* ---------- score ---------- */
          .qcg-score {
            margin-bottom: 20px;
            padding: 14px;
            border: 1px solid #e5eaf5;
            border-radius: 13px;
            background: #f9fafc;
            --tone: #168452;
          }

          .qcg-score.is-good {
            --tone: #3f9d2f;
          }

          .qcg-score.is-fair {
            --tone: #d97706;
          }

          .qcg-score.is-poor {
            --tone: #dc2626;
          }

          .qcg-score-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            margin-bottom: 9px;
          }

          .qcg-score-head strong {
            color: #344054;
            font-size: 12px;
          }

          .qcg-score-head span {
            color: var(--tone);
            font-size: 12px;
            font-weight: 800;
          }

          .qcg-score-bar {
            height: 7px;
            overflow: hidden;
            border-radius: 7px;
            background: #e6e9ef;
          }

          .qcg-score-bar i {
            display: block;
            height: 100%;
            border-radius: 7px;
            background: var(--tone);
            transition: width 0.35s ease;
          }

          .qcg-score ul {
            margin: 11px 0 0;
            padding-left: 17px;
            color: #667085;
            font-size: 11px;
            line-height: 1.6;
          }

          /* ---------- export ---------- */
          .qcg-export {
            display: grid;
            gap: 14px;
          }

          .qcg-export-head {
            display: flex;
            align-items: baseline;
            justify-content: space-between;
            gap: 10px;
          }

          .qcg-export-head h4 {
            margin: 0;
            color: #263247;
            font-size: 14px;
            font-weight: 800;
          }

          .qcg-export-head span {
            color: #929baa;
            font-size: 11px;
          }

          .qcg-export .qcg-field {
            grid-column: auto;
          }

          .qcg-generate {
            display: flex;
            width: 100%;
            min-height: 50px;
            align-items: center;
            justify-content: center;
            gap: 12px;
            border: 0;
            border-radius: 12px;
            background: linear-gradient(135deg, #f15a24 0%, #ff7a2f 100%);
            box-shadow: 0 10px 22px rgba(241, 90, 36, 0.28);
            color: #fff;
            font-size: 14px;
            font-weight: 800;
            cursor: pointer;
            transition: transform 0.18s, box-shadow 0.18s, filter 0.18s;
          }

          .qcg-generate:hover:not(:disabled) {
            transform: translateY(-1px);
            box-shadow: 0 14px 28px rgba(241, 90, 36, 0.34);
            filter: brightness(1.04);
          }

          .qcg-generate:disabled {
            box-shadow: none;
            opacity: 0.5;
            cursor: not-allowed;
          }

          .qcg-generate span {
            font-size: 18px;
          }

          .qcg-secondary {
            display: grid;
            grid-template-columns: repeat(3, minmax(0, 1fr));
            gap: 8px;
          }

          .qcg-secondary button {
            min-height: 42px;
            padding: 8px;
            border: 1px solid #e5e9ef;
            border-radius: 10px;
            background: #fff;
            color: #344054;
            font-size: 12px;
            font-weight: 700;
            cursor: pointer;
            transition: border-color 0.18s, background 0.18s;
          }

          .qcg-secondary button:hover:not(:disabled) {
            border-color: #f5a080;
            background: #fff9f6;
          }

          .qcg-secondary button:disabled {
            opacity: 0.45;
            cursor: not-allowed;
          }

          .qcg-privacy {
            display: flex;
            align-items: flex-start;
            gap: 9px;
            margin-top: 18px;
            padding: 12px;
            border: 1px solid #d9f1e5;
            border-radius: 10px;
            background: #f3fbf6;
            color: #557565;
            font-size: 11px;
            line-height: 1.6;
          }

          .qcg-privacy span {
            color: #168452;
            font-size: 14px;
            font-weight: 900;
          }

          /* ---------- history ---------- */
          .qcg-history {
            margin-top: 20px;
          }

          .qcg-history-heading {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            margin-bottom: 14px;
          }

          .qcg-history-list {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 8px;
          }

          .qcg-history-item {
            display: flex;
            width: 100%;
            min-width: 0;
            align-items: center;
            gap: 12px;
            padding: 10px;
            border: 1px solid #edf0f4;
            border-radius: 12px;
            background: #fff;
            text-align: left;
            cursor: pointer;
            transition: border-color 0.18s, background 0.18s;
          }

          .qcg-history-item:hover {
            border-color: #f5b49b;
            background: #fffaf8;
          }

          .qcg-history-icon {
            display: grid;
            flex: 0 0 46px;
            width: 46px;
            height: 46px;
            place-items: center;
            overflow: hidden;
            border-radius: 10px;
            background: #fff1eb;
            color: #e24a14;
            font-size: 20px;
            font-weight: 800;
          }

          .qcg-history-icon img {
            width: 100%;
            height: 100%;
            object-fit: contain;
          }

          .qcg-history-content {
            display: block;
            min-width: 0;
            flex: 1;
          }

          .qcg-history-content strong,
          .qcg-history-content small {
            display: block;
          }

          .qcg-history-content strong {
            overflow: hidden;
            color: #344054;
            font-size: 12px;
            text-overflow: ellipsis;
            white-space: nowrap;
          }

          .qcg-history-content small {
            margin-top: 4px;
            color: #929baa;
            font-size: 11px;
          }

          .qcg-restore {
            flex: 0 0 auto;
            color: #e24a14;
            font-size: 11px;
            font-weight: 800;
          }

          /* ---------- toast ---------- */
          .qcg-toast {
            position: fixed;
            z-index: 60;
            bottom: 24px;
            left: 50%;
            max-width: calc(100vw - 32px);
            padding: 12px 18px;
            border-radius: 12px;
            background: #172033;
            box-shadow: 0 14px 34px rgba(20, 30, 50, 0.3);
            color: #fff;
            font-size: 13px;
            font-weight: 600;
            transform: translateX(-50%);
            animation: qcg-toast-in 0.22s ease-out;
          }

          .qcg-toast.is-error {
            background: #b42318;
          }

          @keyframes qcg-toast-in {
            from {
              opacity: 0;
              transform: translate(-50%, 8px);
            }
            to {
              opacity: 1;
              transform: translate(-50%, 0);
            }
          }

          /* ---------- responsive ---------- */
          @media (max-width: 900px) {
            .qcg-workspace {
              grid-template-columns: minmax(0, 1fr);
            }

            .qcg-preview-panel {
              position: static;
            }
          }

          @media (max-width: 620px) {
            .qcg-intro {
              gap: 12px;
            }

            .qcg-intro-icon {
              flex-basis: 46px;
              width: 46px;
              height: 46px;
              border-radius: 13px;
              font-size: 25px;
            }

            .qcg-editor,
            .qcg-preview-panel,
            .qcg-history {
              padding: 16px;
              border-radius: 16px;
            }

            .qcg-types {
              grid-template-columns: repeat(3, minmax(0, 1fr));
            }

            .qcg-form {
              grid-template-columns: minmax(0, 1fr);
            }

            .qcg-field.is-half {
              grid-column: 1 / -1;
            }

            .qcg-seg button svg {
              display: none;
            }

            .qcg-stats {
              grid-template-columns: repeat(2, minmax(0, 1fr));
            }

            .qcg-secondary {
              grid-template-columns: minmax(0, 1fr);
            }

            .qcg-history-list {
              grid-template-columns: minmax(0, 1fr);
            }

            .qcg-canvas-area {
              min-height: 280px;
              padding: 14px;
            }
          }

          @media (prefers-reduced-motion: reduce) {
            .qcg * {
              transition: none !important;
              animation: none !important;
            }
          }
        `}</style>
      </div>
    </ToolShell>
  );
}