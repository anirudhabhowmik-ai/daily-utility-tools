"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Types & constants                                                   */
/* ------------------------------------------------------------------ */

type Contact = {
  firstName: string;
  lastName: string;
  organization: string;
  jobTitle: string;
  phone: string;
  phoneType: "CELL" | "WORK" | "HOME";
  email: string;
  website: string;
  street: string;
  city: string;
  region: string;
  postalCode: string;
  country: string;
  note: string;
};

type ErrorLevel = "L" | "M" | "Q" | "H";
type FieldErrors = Partial<Record<keyof Contact, string>>;

const INITIAL_CONTACT: Contact = {
  firstName: "",
  lastName: "",
  organization: "",
  jobTitle: "",
  phone: "",
  phoneType: "CELL",
  email: "",
  website: "",
  street: "",
  city: "",
  region: "",
  postalCode: "",
  country: "",
  note: "",
};

const DEFAULTS = {
  foreground: "#111827",
  background: "#ffffff",
  size: 400,
  margin: 4,
  level: "M" as ErrorLevel,
};

const PRESETS = [
  { name: "Classic", fg: "#111827", bg: "#ffffff" },
  { name: "Ember", fg: "#c2410c", bg: "#fff7ed" },
  { name: "Ocean", fg: "#0c4a6e", bg: "#f0f9ff" },
  { name: "Forest", fg: "#14532d", bg: "#f0fdf4" },
  { name: "Night", fg: "#f8fafc", bg: "#0f172a" },
];

const LEVELS: { value: ErrorLevel; label: string; hint: string }[] = [
  { value: "L", label: "L", hint: "7% recovery, most data" },
  { value: "M", label: "M", hint: "15% recovery, balanced" },
  { value: "Q", label: "Q", hint: "25% recovery" },
  { value: "H", label: "H", hint: "30% recovery, least data" },
];

// Max bytes in a QR (version 40, byte mode) per error-correction level.
const QR_CAPACITY: Record<ErrorLevel, number> = {
  L: 2953,
  M: 2331,
  Q: 1663,
  H: 1273,
};

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

// Escaping for vCard TEXT values (RFC 2426): backslash, newline, ; and ,
function escapeText(value: string) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\n|\r/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

// URI values must not have ; or , escaped, only line breaks are stripped.
function cleanUri(value: string) {
  return value.replace(/[\r\n]+/g, "");
}

function normalizeWebsite(value: string) {
  const v = value.trim();
  if (!v) return "";
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

function byteLength(value: string) {
  return new TextEncoder().encode(value).length;
}

function isValidWebsite(value: string) {
  try {
    const url = new URL(normalizeWebsite(value));
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      /\.[a-z]{2,}$/i.test(url.hostname)
    );
  } catch {
    return false;
  }
}

function validate(contact: Contact): FieldErrors {
  const errors: FieldErrors = {};

  if (!contact.firstName.trim() && !contact.lastName.trim()) {
    errors.firstName = "Enter a first or last name.";
  }

  const email = contact.email.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    errors.email = "Enter a valid email, like name@example.com.";
  }

  const phone = contact.phone.trim();
  if (phone) {
    const digits = phone.replace(/\D/g, "");
    if (!/^[+\d\s().\-]+$/.test(phone) || digits.length < 5 || digits.length > 15) {
      errors.phone = "Use 5–15 digits. You can include +, spaces, - and ().";
    }
  }

  if (contact.website.trim() && !isValidWebsite(contact.website)) {
    errors.website = "Enter a valid website, like www.example.com.";
  }

  return errors;
}

function createVCard(contact: Contact) {
  const first = contact.firstName.trim();
  const last = contact.lastName.trim();
  const fullName = [first, last].filter(Boolean).join(" ");

  const lines = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `N:${escapeText(last)};${escapeText(first)};;;`,
    `FN:${escapeText(fullName)}`,
  ];

  if (contact.organization.trim()) {
    lines.push(`ORG:${escapeText(contact.organization.trim())}`);
  }
  if (contact.jobTitle.trim()) {
    lines.push(`TITLE:${escapeText(contact.jobTitle.trim())}`);
  }
  if (contact.phone.trim()) {
    lines.push(`TEL;TYPE=${contact.phoneType}:${cleanUri(contact.phone.trim())}`);
  }
  if (contact.email.trim()) {
    lines.push(`EMAIL;TYPE=INTERNET:${cleanUri(contact.email.trim())}`);
  }
  if (contact.website.trim()) {
    lines.push(`URL:${cleanUri(normalizeWebsite(contact.website))}`);
  }

  const hasAddress = [
    contact.street,
    contact.city,
    contact.region,
    contact.postalCode,
    contact.country,
  ].some((v) => v.trim());

  if (hasAddress) {
    // ADR: PO box; extended; street; city; region; postal code; country
    const adr = [
      "",
      "",
      escapeText(contact.street.trim()),
      escapeText(contact.city.trim()),
      escapeText(contact.region.trim()),
      escapeText(contact.postalCode.trim()),
      escapeText(contact.country.trim()),
    ].join(";");
    lines.push(`ADR;TYPE=WORK:${adr}`);
  }

  if (contact.note.trim()) {
    lines.push(`NOTE:${escapeText(contact.note.trim())}`);
  }

  lines.push("END:VCARD");
  return lines.join("\r\n");
}

function luminance(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const channels = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(a: string, b: string) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function fileSlug(contact: Contact) {
  const slug = [contact.firstName, contact.lastName]
    .join(" ")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug ? `${slug}-contact-qr` : "contact-qr";
}

function triggerDownload(href: string, filename: string, revoke = false) {
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  if (revoke) window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function VCardQRGenerator() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const copyTimer = useRef<number | undefined>(undefined);

  const [contact, setContact] = useState<Contact>(INITIAL_CONTACT);
  const [touched, setTouched] = useState<Partial<Record<keyof Contact, boolean>>>({});
  const [foreground, setForeground] = useState(DEFAULTS.foreground);
  const [background, setBackground] = useState(DEFAULTS.background);
  const [size, setSize] = useState(DEFAULTS.size);
  const [margin, setMargin] = useState(DEFAULTS.margin);
  const [level, setLevel] = useState<ErrorLevel>(DEFAULTS.level);

  const [renderError, setRenderError] = useState("");
  const [actionError, setActionError] = useState("");
  const [copied, setCopied] = useState(false);
  const [showRaw, setShowRaw] = useState(false);

  const updateField = <K extends keyof Contact>(field: K, value: Contact[K]) => {
    setContact((c) => ({ ...c, [field]: value }));
    setActionError("");
  };

  const markTouched = (field: keyof Contact) =>
    setTouched((t) => ({ ...t, [field]: true }));

  const errors = useMemo(() => validate(contact), [contact]);
  const isValid = Object.keys(errors).length === 0;

  const vcard = useMemo(() => (isValid ? createVCard(contact) : ""), [contact, isValid]);
  const bytes = useMemo(() => (vcard ? byteLength(vcard) : 0), [vcard]);
  const capacity = QR_CAPACITY[level];
  const tooLong = bytes > capacity;
  // Only a payload that is valid and fits is rendered.
  const payload = vcard && !tooLong ? vcard : "";

  const contrast = useMemo(
    () => contrastRatio(foreground, background),
    [foreground, background]
  );
  const invertedColors = luminance(foreground) > luminance(background);
  const lowContrast = contrast < 3;

  const hasError = !!renderError || tooLong;
  const canExport = !!payload && !renderError;

  // Draw the QR code live whenever the payload or style changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (!payload) {
      const ctx = canvas.getContext("2d");
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      setRenderError("");
      return;
    }

    let cancelled = false;
    // Small debounce keeps typing and slider dragging smooth.
    const timer = window.setTimeout(async () => {
      try {
        await QRCode.toCanvas(canvas, payload, {
          width: size,
          margin,
          errorCorrectionLevel: level,
          color: { dark: foreground, light: background },
        });
        if (!cancelled) setRenderError("");
      } catch {
        if (!cancelled) {
          setRenderError(
            "This contact is too large to encode. Shorten the note or remove optional details."
          );
        }
      }
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [payload, size, margin, level, foreground, background]);

  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  const downloadPNG = () => {
    if (!canExport || !canvasRef.current) return;
    try {
      triggerDownload(canvasRef.current.toDataURL("image/png"), `${fileSlug(contact)}.png`);
      setActionError("");
    } catch {
      setActionError("Could not download the PNG image.");
    }
  };

  const downloadSVG = async () => {
    if (!canExport) return;
    try {
      const svg = await QRCode.toString(payload, {
        type: "svg",
        width: size,
        margin,
        errorCorrectionLevel: level,
        color: { dark: foreground, light: background },
      });
      const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      triggerDownload(URL.createObjectURL(blob), `${fileSlug(contact)}.svg`, true);
      setActionError("");
    } catch {
      setActionError("Could not download the SVG image.");
    }
  };

  const downloadVCF = () => {
    if (!payload) return;
    const blob = new Blob([payload + "\r\n"], { type: "text/vcard;charset=utf-8" });
    triggerDownload(
      URL.createObjectURL(blob),
      `${fileSlug(contact).replace(/-qr$/, "")}.vcf`,
      true
    );
  };

  const copyVCard = async () => {
    if (!payload) return;
    try {
      await navigator.clipboard.writeText(payload);
      setCopied(true);
      setActionError("");
      window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setActionError("Clipboard access is unavailable in this browser.");
    }
  };

  const applyPreset = (fg: string, bg: string) => {
    setForeground(fg);
    setBackground(bg);
  };

  const swapColors = () => {
    setForeground(background);
    setBackground(foreground);
  };

  const reset = () => {
    setContact(INITIAL_CONTACT);
    setTouched({});
    setForeground(DEFAULTS.foreground);
    setBackground(DEFAULTS.background);
    setSize(DEFAULTS.size);
    setMargin(DEFAULTS.margin);
    setLevel(DEFAULTS.level);
    setRenderError("");
    setActionError("");
    setCopied(false);
    setShowRaw(false);
  };

  const fieldError = (field: keyof Contact) =>
    touched[field] && errors[field] ? errors[field] : "";

  const fullName = [contact.firstName, contact.lastName].filter(Boolean).join(" ");
  const usage = capacity ? Math.min(100, Math.round((bytes / capacity) * 100)) : 0;

  const statusText = !isValid
    ? "Add a name to start"
    : tooLong || renderError
    ? "Too much data for this QR code"
    : "QR code is ready to scan";

  return (
    <ToolShell title="vCard QR Code Generator" onReset={reset} wide>
      <div className="vcard-tool">
        <div className="vcard-intro">
          <span className="vcard-eyebrow">Digital contact card</span>
          <h2>Turn your contact details into a scannable QR code</h2>
          <p>
            Fill in your details and the code updates as you type. Anyone who scans
            it can save you to their contacts in one tap.
          </p>
        </div>

        <div className="vcard-layout">
          {/* ---------------- FORM ---------------- */}
          <section className="vcard-form-panel" aria-label="Contact details form">
            <div className="vcard-section-heading">
              <span className="vcard-step">1</span>
              <div>
                <h3>Personal information</h3>
                <p>Who is this contact card for?</p>
              </div>
            </div>

            <div className="vcard-two-columns">
              <div className={`vcard-field ${fieldError("firstName") ? "has-error" : ""}`}>
                <label htmlFor="vcard-first-name">First name *</label>
                <input
                  id="vcard-first-name"
                  value={contact.firstName}
                  onChange={(e) => updateField("firstName", e.target.value)}
                  onBlur={() => markTouched("firstName")}
                  placeholder="e.g. Alex"
                  maxLength={80}
                  autoComplete="given-name"
                  aria-invalid={!!fieldError("firstName")}
                />
                {fieldError("firstName") && (
                  <em className="vcard-field-error">{errors.firstName}</em>
                )}
              </div>

              <div className="vcard-field">
                <label htmlFor="vcard-last-name">Last name</label>
                <input
                  id="vcard-last-name"
                  value={contact.lastName}
                  onChange={(e) => updateField("lastName", e.target.value)}
                  onBlur={() => markTouched("firstName")}
                  placeholder="e.g. Morgan"
                  maxLength={80}
                  autoComplete="family-name"
                />
              </div>
            </div>

            <div className="vcard-two-columns">
              <div className="vcard-field">
                <label htmlFor="vcard-organization">Company</label>
                <input
                  id="vcard-organization"
                  value={contact.organization}
                  onChange={(e) => updateField("organization", e.target.value)}
                  placeholder="Company name"
                  maxLength={100}
                  autoComplete="organization"
                />
              </div>

              <div className="vcard-field">
                <label htmlFor="vcard-job-title">Job title</label>
                <input
                  id="vcard-job-title"
                  value={contact.jobTitle}
                  onChange={(e) => updateField("jobTitle", e.target.value)}
                  placeholder="e.g. Product Designer"
                  maxLength={100}
                  autoComplete="organization-title"
                />
              </div>
            </div>

            <div className="vcard-divider" />

            <div className="vcard-section-heading">
              <span className="vcard-step">2</span>
              <div>
                <h3>Contact details</h3>
                <p>How people can reach you.</p>
              </div>
            </div>

            <div className="vcard-phone-row">
              <div className="vcard-field vcard-phone-type">
                <label htmlFor="vcard-phone-type">Type</label>
                <select
                  id="vcard-phone-type"
                  value={contact.phoneType}
                  onChange={(e) =>
                    updateField("phoneType", e.target.value as Contact["phoneType"])
                  }
                >
                  <option value="CELL">Mobile</option>
                  <option value="WORK">Work</option>
                  <option value="HOME">Home</option>
                </select>
              </div>

              <div className={`vcard-field ${fieldError("phone") ? "has-error" : ""}`}>
                <label htmlFor="vcard-phone">Phone number</label>
                <input
                  id="vcard-phone"
                  type="tel"
                  inputMode="tel"
                  value={contact.phone}
                  onChange={(e) => updateField("phone", e.target.value)}
                  onBlur={() => markTouched("phone")}
                  placeholder="+1 555 123 4567"
                  maxLength={40}
                  autoComplete="tel"
                  aria-invalid={!!fieldError("phone")}
                />
                {fieldError("phone") && (
                  <em className="vcard-field-error">{errors.phone}</em>
                )}
              </div>
            </div>

            <div className={`vcard-field ${fieldError("email") ? "has-error" : ""}`}>
              <label htmlFor="vcard-email">Email address</label>
              <input
                id="vcard-email"
                type="email"
                value={contact.email}
                onChange={(e) => updateField("email", e.target.value)}
                onBlur={() => markTouched("email")}
                placeholder="alex@example.com"
                maxLength={120}
                autoComplete="email"
                aria-invalid={!!fieldError("email")}
              />
              {fieldError("email") && (
                <em className="vcard-field-error">{errors.email}</em>
              )}
            </div>

            <div className={`vcard-field ${fieldError("website") ? "has-error" : ""}`}>
              <label htmlFor="vcard-website">Website</label>
              <input
                id="vcard-website"
                type="text"
                inputMode="url"
                value={contact.website}
                onChange={(e) => updateField("website", e.target.value)}
                onBlur={() => markTouched("website")}
                placeholder="www.example.com"
                maxLength={150}
                autoComplete="url"
                aria-invalid={!!fieldError("website")}
              />
              {fieldError("website") ? (
                <em className="vcard-field-error">{errors.website}</em>
              ) : (
                <small>https:// is added for you if you leave it out.</small>
              )}
            </div>

            <div className="vcard-divider" />

            <div className="vcard-section-heading">
              <span className="vcard-step">3</span>
              <div>
                <h3>Address and notes</h3>
                <p>Optional. Every extra detail makes the code denser.</p>
              </div>
            </div>

            <div className="vcard-field">
              <label htmlFor="vcard-street">Street address</label>
              <input
                id="vcard-street"
                value={contact.street}
                onChange={(e) => updateField("street", e.target.value)}
                placeholder="Street and building"
                maxLength={150}
                autoComplete="street-address"
              />
            </div>

            <div className="vcard-two-columns">
              <div className="vcard-field">
                <label htmlFor="vcard-city">City</label>
                <input
                  id="vcard-city"
                  value={contact.city}
                  onChange={(e) => updateField("city", e.target.value)}
                  placeholder="City"
                  maxLength={80}
                  autoComplete="address-level2"
                />
              </div>
              <div className="vcard-field">
                <label htmlFor="vcard-region">State / region</label>
                <input
                  id="vcard-region"
                  value={contact.region}
                  onChange={(e) => updateField("region", e.target.value)}
                  placeholder="State or region"
                  maxLength={80}
                  autoComplete="address-level1"
                />
              </div>
            </div>

            <div className="vcard-two-columns">
              <div className="vcard-field">
                <label htmlFor="vcard-postal">Postal code</label>
                <input
                  id="vcard-postal"
                  value={contact.postalCode}
                  onChange={(e) => updateField("postalCode", e.target.value)}
                  placeholder="Postal code"
                  maxLength={25}
                  autoComplete="postal-code"
                />
              </div>
              <div className="vcard-field">
                <label htmlFor="vcard-country">Country</label>
                <input
                  id="vcard-country"
                  value={contact.country}
                  onChange={(e) => updateField("country", e.target.value)}
                  placeholder="Country"
                  maxLength={80}
                  autoComplete="country-name"
                />
              </div>
            </div>

            <div className="vcard-field">
              <label htmlFor="vcard-note">Note</label>
              <textarea
                id="vcard-note"
                value={contact.note}
                onChange={(e) => updateField("note", e.target.value)}
                placeholder="Anything else people should know"
                maxLength={300}
                rows={3}
              />
              <small>{contact.note.length}/300 characters</small>
            </div>

            <div className="vcard-divider" />

            <div className="vcard-section-heading">
              <span className="vcard-step">4</span>
              <div>
                <h3>Appearance</h3>
                <p>Style the code. Keep strong contrast so it scans reliably.</p>
              </div>
            </div>

            <div className="vcard-field">
              <label>Color presets</label>
              <div className="vcard-presets" role="group" aria-label="Color presets">
                {PRESETS.map((p) => {
                  const active =
                    p.fg.toLowerCase() === foreground.toLowerCase() &&
                    p.bg.toLowerCase() === background.toLowerCase();
                  return (
                    <button
                      key={p.name}
                      type="button"
                      className={`vcard-preset ${active ? "active" : ""}`}
                      onClick={() => applyPreset(p.fg, p.bg)}
                      aria-pressed={active}
                      title={p.name}
                    >
                      <span
                        className="vcard-preset-swatch"
                        style={{ background: p.bg, borderColor: p.fg }}
                      >
                        <i style={{ background: p.fg }} />
                      </span>
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="vcard-two-columns vcard-color-row">
              <div className="vcard-field">
                <label htmlFor="vcard-foreground">QR color</label>
                <div className="vcard-color-control">
                  <input
                    id="vcard-foreground"
                    type="color"
                    value={foreground}
                    onChange={(e) => setForeground(e.target.value)}
                  />
                  <span>{foreground.toUpperCase()}</span>
                </div>
              </div>

              <div className="vcard-field">
                <label htmlFor="vcard-background">Background</label>
                <div className="vcard-color-control">
                  <input
                    id="vcard-background"
                    type="color"
                    value={background}
                    onChange={(e) => setBackground(e.target.value)}
                  />
                  <span>{background.toUpperCase()}</span>
                </div>
              </div>
            </div>

            <button type="button" className="vcard-link-btn" onClick={swapColors}>
              Swap colors
            </button>

            {(lowContrast || invertedColors) && (
              <div className="vcard-warning" role="status">
                {lowContrast
                  ? `Contrast is ${contrast.toFixed(1)}:1. Scanners need at least 3:1, so choose a darker code or a lighter background.`
                  : "Light code on a dark background is not read by some older scanners. Test it before printing."}
              </div>
            )}

            <div className="vcard-field">
              <label>Error correction</label>
              <div className="vcard-segmented" role="radiogroup" aria-label="Error correction level">
                {LEVELS.map((l) => (
                  <button
                    key={l.value}
                    type="button"
                    role="radio"
                    aria-checked={level === l.value}
                    className={level === l.value ? "active" : ""}
                    onClick={() => setLevel(l.value)}
                    title={l.hint}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
              <small>{LEVELS.find((l) => l.value === level)?.hint}</small>
            </div>

            <div className="vcard-field">
              <div className="vcard-range-heading">
                <label htmlFor="vcard-size">Image size</label>
                <strong>{size}px</strong>
              </div>
              <input
                id="vcard-size"
                className="vcard-range"
                type="range"
                min="160"
                max="1200"
                step="20"
                value={size}
                onChange={(e) => setSize(Number(e.target.value))}
              />
            </div>

            <div className="vcard-field">
              <div className="vcard-range-heading">
                <label htmlFor="vcard-margin">Quiet zone</label>
                <strong>{margin} modules</strong>
              </div>
              <input
                id="vcard-margin"
                className="vcard-range"
                type="range"
                min="0"
                max="8"
                step="1"
                value={margin}
                onChange={(e) => setMargin(Number(e.target.value))}
              />
              {margin < 2 && (
                <small>A quiet zone under 2 modules can stop some phones from scanning.</small>
              )}
            </div>
          </section>

          {/* ---------------- PREVIEW ---------------- */}
          <section className="vcard-preview-panel" aria-label="QR code preview">
            <div className="vcard-preview-heading">
              <div>
                <span className="vcard-eyebrow">Live preview</span>
                <h3>Contact QR code</h3>
              </div>
              <span className="vcard-local-badge">Runs in your browser</span>
            </div>

            <div className="vcard-preview-stage">
              <canvas
                ref={canvasRef}
                className="vcard-qr-canvas"
                style={{ display: payload && !renderError ? "block" : "none" }}
                role="img"
                aria-label={`QR code containing the contact card for ${fullName || "this contact"}`}
              />

              {(!payload || renderError) && (
                <div className="vcard-empty-state">
                  <div className="vcard-qr-placeholder" aria-hidden="true">
                    <span className="vcard-corner corner-one" />
                    <span className="vcard-corner corner-two" />
                    <span className="vcard-corner corner-three" />
                    <span className="vcard-placeholder-dots">••••</span>
                  </div>
                  <strong>
                    {hasError ? "This contact is too large" : "Your QR code appears here"}
                  </strong>
                  <span>
                    {hasError
                      ? "Shorten the note or remove optional details, or lower the error correction level."
                      : "Enter a name and the code builds itself as you type."}
                  </span>
                </div>
              )}
            </div>

            <div className="vcard-preview-status" aria-live="polite">
              <span
                className={`vcard-status-dot ${canExport ? "active" : hasError ? "bad" : ""}`}
              />
              {statusText}
            </div>

            {vcard && (
              <div className="vcard-capacity" aria-label="Data used">
                <div className="vcard-capacity-top">
                  <span>Data used</span>
                  <strong className={tooLong ? "over" : usage > 75 ? "high" : ""}>
                    {bytes} / {capacity} bytes
                  </strong>
                </div>
                <div className="vcard-capacity-bar">
                  <i
                    className={tooLong ? "over" : usage > 75 ? "high" : ""}
                    style={{ width: `${usage}%` }}
                  />
                </div>
                {usage > 60 && !tooLong && (
                  <small>Dense codes are harder to scan. Keep it small for print.</small>
                )}
              </div>
            )}

            <div className="vcard-download-grid">
              <button
                type="button"
                className="vcard-download-primary"
                onClick={downloadPNG}
                disabled={!canExport}
              >
                Download PNG
              </button>
              <button
                type="button"
                className="vcard-download-secondary"
                onClick={downloadSVG}
                disabled={!canExport}
              >
                Download SVG
              </button>
            </div>

            <div className="vcard-download-grid vcard-secondary-actions">
              <button
                type="button"
                className="vcard-copy-btn"
                onClick={downloadVCF}
                disabled={!payload}
              >
                Download .vcf
              </button>
              <button
                type="button"
                className="vcard-copy-btn"
                onClick={copyVCard}
                disabled={!payload}
              >
                {copied ? "Copied" : "Copy vCard text"}
              </button>
            </div>

            {actionError && (
              <div className="vcard-error" role="alert">
                {actionError}
              </div>
            )}

            {payload && (
              <>
                <div className="vcard-contact-summary">
                  <span>Contact preview</span>
                  <strong>{fullName}</strong>
                  {contact.jobTitle && <p>{contact.jobTitle}</p>}
                  {contact.organization && <p>{contact.organization}</p>}
                  {contact.phone && <p>{contact.phone}</p>}
                  {contact.email && <p>{contact.email}</p>}
                  {contact.website && <p>{normalizeWebsite(contact.website)}</p>}
                </div>

                <button
                  type="button"
                  className="vcard-link-btn"
                  onClick={() => setShowRaw((v) => !v)}
                  aria-expanded={showRaw}
                >
                  {showRaw ? "Hide raw vCard" : "Show raw vCard"}
                </button>
                {showRaw && <pre className="vcard-raw">{payload}</pre>}
              </>
            )}

            <div className="vcard-privacy-note">
              <span className="vcard-privacy-symbol" aria-hidden="true">
                ⌑
              </span>
              <div>
                <strong>Your details stay in your browser</strong>
                <p>
                  The code is generated on your device and nothing is uploaded.
                  Anyone who scans a downloaded code can read every detail in it.
                </p>
              </div>
            </div>
          </section>
        </div>

        <div className="vcard-how-to">
          <h3>How to use your code</h3>
          <ol>
            <li>Enter a name and any details you want to share.</li>
            <li>Pick colors and a size. The preview updates instantly.</li>
            <li>Download the PNG for screens or the SVG for print.</li>
            <li>Scan it with a phone to check the contact before you share it.</li>
          </ol>
          <p>
            Most phone cameras show the contact card and offer to save it. The exact
            behavior varies by device.
          </p>
        </div>
      </div>

      <style jsx>{`
        .vcard-tool {
          width: 100%;
          color: #172033;
        }

        .vcard-intro {
          margin-bottom: 26px;
          padding: 28px 28px 26px;
          border-radius: 18px;
          background: linear-gradient(135deg, #fff4ed 0%, #fff 55%, #f4f7ff 100%);
          border: 1px solid #f1e6df;
        }

        .vcard-eyebrow {
          color: #e8501a;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.6px;
        }

        .vcard-intro h2 {
          margin: 8px 0;
          max-width: 640px;
          font-size: clamp(24px, 3.2vw, 32px);
          font-weight: 800;
          letter-spacing: -0.9px;
          line-height: 1.15;
        }

        .vcard-intro p {
          margin: 0;
          max-width: 600px;
          color: #5f6b7e;
          font-size: 14px;
          line-height: 1.7;
        }

        .vcard-layout {
          display: grid;
          grid-template-columns: minmax(0, 1.15fr) minmax(320px, 0.85fr);
          gap: 22px;
          align-items: start;
        }

        .vcard-form-panel,
        .vcard-preview-panel {
          min-width: 0;
          padding: 24px;
          border: 1px solid #e8ebf0;
          border-radius: 18px;
          background: #fff;
          box-shadow: 0 8px 30px rgba(20, 30, 50, 0.05);
        }

        .vcard-section-heading {
          display: flex;
          align-items: flex-start;
          gap: 12px;
          margin-bottom: 19px;
        }

        .vcard-step {
          display: grid;
          width: 30px;
          height: 30px;
          flex: 0 0 30px;
          place-items: center;
          border-radius: 50%;
          background: #172033;
          color: #fff;
          font-size: 12px;
          font-weight: 800;
        }

        .vcard-section-heading h3,
        .vcard-preview-heading h3 {
          margin: 0;
          font-size: 16px;
          font-weight: 800;
        }

        .vcard-section-heading p {
          margin: 4px 0 0;
          color: #7a8494;
          font-size: 12px;
          line-height: 1.5;
        }

        .vcard-two-columns {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 13px;
        }

        .vcard-phone-row {
          display: grid;
          grid-template-columns: 110px 1fr;
          gap: 13px;
        }

        .vcard-field {
          min-width: 0;
          margin-bottom: 17px;
        }

        .vcard-field label {
          display: block;
          margin-bottom: 8px;
          color: #30394a;
          font-size: 12px;
          font-weight: 700;
        }

        .vcard-field input:not([type="range"]):not([type="color"]),
        .vcard-field textarea,
        .vcard-field select {
          display: block;
          width: 100%;
          min-height: 44px;
          padding: 11px 12px;
          border: 1px solid #dfe4eb;
          border-radius: 10px;
          outline: none;
          background: #fff;
          color: #172033;
          font: inherit;
          font-size: 13px;
          transition: border-color 0.2s, box-shadow 0.2s;
        }

        .vcard-field textarea {
          min-height: 82px;
          resize: vertical;
        }

        .vcard-field input:focus,
        .vcard-field textarea:focus,
        .vcard-field select:focus {
          border-color: #ff8a5f;
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.14);
        }

        .vcard-field.has-error input {
          border-color: #e5675a;
          background: #fffafa;
        }

        .vcard-field small {
          display: block;
          margin-top: 6px;
          color: #8a93a1;
          font-size: 11px;
          line-height: 1.5;
        }

        .vcard-field-error {
          display: block;
          margin-top: 6px;
          color: #bd392d;
          font-size: 11px;
          font-style: normal;
          line-height: 1.5;
        }

        .vcard-divider {
          height: 1px;
          margin: 24px 0;
          background: #edf0f4;
        }

        .vcard-presets {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .vcard-preset {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 6px 11px 6px 7px;
          border: 1px solid #e0e5ec;
          border-radius: 20px;
          background: #fff;
          color: #425068;
          font-size: 11px;
          font-weight: 700;
          cursor: pointer;
          transition: border-color 0.2s, background 0.2s;
        }

        .vcard-preset:hover {
          background: #f8f9fb;
        }

        .vcard-preset.active {
          border-color: #ff5a1f;
          background: #fff4ee;
          color: #c43e0c;
        }

        .vcard-preset-swatch {
          display: grid;
          width: 18px;
          height: 18px;
          place-items: center;
          border: 1.5px solid;
          border-radius: 5px;
        }

        .vcard-preset-swatch i {
          width: 8px;
          height: 8px;
          border-radius: 2px;
        }

        .vcard-color-control {
          display: flex;
          height: 44px;
          align-items: center;
          gap: 10px;
          padding: 5px 10px;
          border: 1px solid #e0e5ec;
          border-radius: 10px;
        }

        .vcard-color-control input {
          width: 30px;
          height: 30px;
          padding: 0;
          border: 0;
          background: transparent;
          cursor: pointer;
        }

        .vcard-color-control span {
          color: #657084;
          font-size: 11px;
          font-weight: 700;
        }

        .vcard-color-row {
          margin-bottom: 0;
        }

        .vcard-link-btn {
          margin: 0 0 16px;
          padding: 2px 0;
          border: 0;
          background: none;
          color: #d94b13;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
          text-decoration: underline;
          text-underline-offset: 3px;
        }

        .vcard-warning {
          margin: 0 0 17px;
          padding: 10px 12px;
          border: 1px solid #f4e0b5;
          border-radius: 9px;
          background: #fffaf0;
          color: #8a5a12;
          font-size: 11px;
          line-height: 1.6;
        }

        .vcard-segmented {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 4px;
          padding: 4px;
          border-radius: 10px;
          background: #f1f3f6;
        }

        .vcard-segmented button {
          min-height: 34px;
          border: 0;
          border-radius: 7px;
          background: transparent;
          color: #5b6679;
          font-size: 12px;
          font-weight: 800;
          cursor: pointer;
          transition: background 0.2s, color 0.2s;
        }

        .vcard-segmented button.active {
          background: #fff;
          color: #d94b13;
          box-shadow: 0 1px 4px rgba(20, 30, 50, 0.12);
        }

        .vcard-range-heading {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }

        .vcard-range-heading label {
          margin-bottom: 8px;
        }

        .vcard-range-heading strong {
          color: #d94b13;
          font-size: 11px;
        }

        .vcard-field .vcard-range {
          width: 100%;
          accent-color: #ff5a1f;
          cursor: pointer;
        }

        .vcard-error {
          margin-top: 13px;
          padding: 11px 13px;
          border: 1px solid #ffd6d1;
          border-radius: 8px;
          background: #fff4f2;
          color: #bd392d;
          font-size: 12px;
          line-height: 1.5;
        }

        .vcard-preview-panel {
          position: sticky;
          top: 18px;
        }

        .vcard-preview-heading {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }

        .vcard-preview-heading h3 {
          margin-top: 5px;
          font-size: 19px;
        }

        .vcard-local-badge {
          padding: 6px 10px;
          border-radius: 20px;
          background: #effaf3;
          color: #28834c;
          font-size: 10px;
          font-weight: 750;
          white-space: nowrap;
        }

        .vcard-preview-stage {
          display: flex;
          min-height: 330px;
          align-items: center;
          justify-content: center;
          margin-top: 20px;
          padding: 20px;
          overflow: hidden;
          border: 1px dashed #dfe4eb;
          border-radius: 14px;
          background-color: #fafbfc;
          background-image: radial-gradient(#e8ebef 0.7px, transparent 0.7px);
          background-size: 14px 14px;
        }

        .vcard-qr-canvas {
          display: block;
          width: min(100%, 320px);
          height: auto;
          border-radius: 6px;
          box-shadow: 0 8px 28px rgba(20, 30, 50, 0.14);
        }

        .vcard-empty-state {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 9px;
          text-align: center;
        }

        .vcard-empty-state strong {
          color: #424d5f;
          font-size: 13px;
        }

        .vcard-empty-state > span {
          max-width: 230px;
          color: #929baa;
          font-size: 11px;
          line-height: 1.5;
        }

        .vcard-qr-placeholder {
          position: relative;
          display: grid;
          width: 112px;
          height: 112px;
          place-items: center;
          margin-bottom: 8px;
          border: 1px solid #e0e5eb;
          border-radius: 10px;
          background: #fff;
          color: #d3d9e1;
        }

        .vcard-corner {
          position: absolute;
          width: 24px;
          height: 24px;
          border: 5px solid #cbd3dd;
          border-radius: 3px;
        }

        .corner-one {
          top: 10px;
          left: 10px;
        }

        .corner-two {
          top: 10px;
          right: 10px;
        }

        .corner-three {
          bottom: 10px;
          left: 10px;
        }

        .vcard-placeholder-dots {
          position: absolute;
          right: 10px;
          bottom: 13px;
          font-size: 13px;
        }

        .vcard-preview-status {
          display: flex;
          align-items: center;
          gap: 7px;
          margin: 14px 0;
          color: #778294;
          font-size: 12px;
        }

        .vcard-status-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #c5ccd5;
        }

        .vcard-status-dot.active {
          background: #22a35a;
        }

        .vcard-status-dot.bad {
          background: #e5675a;
        }

        .vcard-capacity {
          margin-bottom: 16px;
        }

        .vcard-capacity-top {
          display: flex;
          justify-content: space-between;
          margin-bottom: 7px;
          color: #778294;
          font-size: 11px;
        }

        .vcard-capacity-top strong {
          color: #425068;
          font-variant-numeric: tabular-nums;
        }

        .vcard-capacity-top strong.high {
          color: #b87920;
        }

        .vcard-capacity-top strong.over {
          color: #bd392d;
        }

        .vcard-capacity-bar {
          height: 6px;
          overflow: hidden;
          border-radius: 6px;
          background: #edf0f4;
        }

        .vcard-capacity-bar i {
          display: block;
          height: 100%;
          border-radius: 6px;
          background: #22a35a;
          transition: width 0.25s;
        }

        .vcard-capacity-bar i.high {
          background: #e0a02c;
        }

        .vcard-capacity-bar i.over {
          background: #e5675a;
        }

        .vcard-capacity small {
          display: block;
          margin-top: 7px;
          color: #8a93a1;
          font-size: 11px;
        }

        .vcard-download-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 9px;
        }

        .vcard-secondary-actions {
          margin-top: 9px;
        }

        .vcard-download-grid button {
          min-height: 44px;
          border-radius: 10px;
          font-size: 12px;
          font-weight: 800;
          cursor: pointer;
          transition: background 0.2s, transform 0.2s, opacity 0.2s;
        }

        .vcard-download-primary {
          border: 1px solid #ff5a1f;
          background: #ff5a1f;
          color: #fff;
        }

        .vcard-download-primary:not(:disabled):hover {
          background: #e94b13;
          transform: translateY(-1px);
        }

        .vcard-download-secondary {
          border: 1px solid #172033;
          background: #172033;
          color: #fff;
        }

        .vcard-download-secondary:not(:disabled):hover {
          background: #263248;
          transform: translateY(-1px);
        }

        .vcard-copy-btn {
          border: 1px solid #e0e5ec;
          background: #f8f9fb;
          color: #475366;
        }

        .vcard-copy-btn:not(:disabled):hover {
          background: #f0f2f6;
        }

        .vcard-download-grid button:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .vcard-download-grid button:focus-visible,
        .vcard-preset:focus-visible,
        .vcard-segmented button:focus-visible,
        .vcard-link-btn:focus-visible {
          outline: 2px solid #ff5a1f;
          outline-offset: 2px;
        }

        .vcard-contact-summary {
          display: flex;
          flex-direction: column;
          gap: 5px;
          margin: 17px 0 12px;
          padding: 14px;
          border: 1px solid #e9edf2;
          border-radius: 12px;
          background: #fafbfc;
        }

        .vcard-contact-summary > span {
          color: #929baa;
          font-size: 11px;
          font-weight: 700;
        }

        .vcard-contact-summary strong {
          color: #30394a;
          font-size: 15px;
        }

        .vcard-contact-summary p {
          margin: 0;
          color: #778294;
          font-size: 12px;
          overflow-wrap: anywhere;
        }

        .vcard-raw {
          max-height: 180px;
          margin: 0 0 4px;
          padding: 12px;
          overflow: auto;
          border-radius: 10px;
          background: #172033;
          color: #d6deeb;
          font-size: 11px;
          line-height: 1.6;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        .vcard-privacy-note {
          display: flex;
          gap: 10px;
          margin-top: 19px;
          padding: 13px;
          border: 1px solid #f4e4c8;
          border-radius: 12px;
          background: #fffaf1;
        }

        .vcard-privacy-symbol {
          color: #b87920;
          font-size: 20px;
          line-height: 1;
        }

        .vcard-privacy-note strong {
          display: block;
          color: #75511e;
          font-size: 12px;
        }

        .vcard-privacy-note p {
          margin: 5px 0 0;
          color: #92764c;
          font-size: 11px;
          line-height: 1.6;
        }

        .vcard-how-to {
          margin-top: 22px;
          padding: 20px 22px;
          border: 1px solid #e8ebf0;
          border-radius: 16px;
          background: #fff;
        }

        .vcard-how-to h3 {
          margin: 0 0 12px;
          font-size: 15px;
          font-weight: 800;
        }

        .vcard-how-to ol {
          margin: 0;
          padding-left: 19px;
          color: #596577;
          font-size: 12px;
          line-height: 2;
        }

        .vcard-how-to p {
          margin: 10px 0 0;
          color: #8a93a1;
          font-size: 11px;
          line-height: 1.6;
        }

        @media (max-width: 850px) {
          .vcard-layout {
            grid-template-columns: 1fr;
          }

          .vcard-preview-panel {
            position: static;
          }
        }

        @media (max-width: 480px) {
          .vcard-intro {
            padding: 20px;
          }

          .vcard-form-panel,
          .vcard-preview-panel {
            padding: 16px;
          }

          .vcard-two-columns,
          .vcard-phone-row {
            grid-template-columns: 1fr;
            gap: 0;
          }

          .vcard-color-row {
            grid-template-columns: 1fr 1fr;
            gap: 10px;
          }

          .vcard-preview-heading {
            align-items: flex-start;
            flex-direction: column;
          }

          .vcard-preview-stage {
            min-height: 250px;
            padding: 12px;
          }

          .vcard-how-to {
            padding: 17px;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          * {
            transition: none !important;
          }
        }
      `}</style>
    </ToolShell>
  );
}