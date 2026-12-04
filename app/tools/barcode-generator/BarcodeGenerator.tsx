"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore -- works whether or not the installed bwip-js version ships its own typings
import bwipjsModule from "bwip-js";
import ToolShell from "../ToolShell";

/* -------------------------------------------------------------------------- */
/*  bwip-js type declarations (kept in this file on purpose)                  */
/* -------------------------------------------------------------------------- */

type BwipRotation = "N" | "R" | "L" | "I";
type BwipEcLevel = "L" | "M" | "Q" | "H";

type BwipOptions = {
  bcid: string;
  text: string;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  width?: number;
  height?: number;
  includetext?: boolean;
  textxalign?:
    | "offleft"
    | "left"
    | "center"
    | "right"
    | "offright"
    | "justify";
  textsize?: number;
  textcolor?: string;
  barcolor?: string;
  backgroundcolor?: string;
  rotate?: BwipRotation;
  padding?: number;
  paddingwidth?: number;
  paddingheight?: number;
  eclevel?: BwipEcLevel;
  [option: string]: string | number | boolean | undefined;
};

type BwipApi = {
  toCanvas: (
    canvas: HTMLCanvasElement | string,
    options: BwipOptions
  ) => HTMLCanvasElement;
  toSVG: (options: BwipOptions) => string;
};

const bwipjs = bwipjsModule as unknown as BwipApi;

/* -------------------------------------------------------------------------- */
/*  Formats                                                                   */
/* -------------------------------------------------------------------------- */

type Category = "linear" | "retail" | "2d";

type FormatDef = {
  id: string;
  /** The identifier bwip-js expects. */
  bcid: string;
  name: string;
  category: Category;
  description: string;
  example: string;
  hint: string;
  maxLength: number;
};

const CATEGORIES: { id: Category; label: string }[] = [
  { id: "linear", label: "Linear" },
  { id: "retail", label: "Retail and supply chain" },
  { id: "2d", label: "2D codes" },
];

const FORMATS: FormatDef[] = [
  {
    id: "code128",
    bcid: "code128",
    name: "Code 128",
    category: "linear",
    description: "Compact, general-purpose barcode for letters, numbers and symbols.",
    example: "TOOLSAB2026",
    hint: "Any printable ASCII text.",
    maxLength: 100,
  },
  {
    id: "code39",
    bcid: "code39",
    name: "Code 39",
    category: "linear",
    description: "Widely used for inventory, asset tags and industrial labels.",
    example: "TOOLSAB-123",
    hint: "Letters A to Z, digits, space and - . $ / + %",
    maxLength: 100,
  },
  {
    id: "code93",
    bcid: "code93",
    name: "Code 93",
    category: "linear",
    description: "Denser alternative to Code 39 with built-in check characters.",
    example: "TOOLSAB-93",
    hint: "Letters A to Z, digits, space and - . $ / + %",
    maxLength: 100,
  },
  {
    id: "interleaved2of5",
    bcid: "interleaved2of5",
    name: "Interleaved 2 of 5",
    category: "linear",
    description: "Numeric-only barcode common in warehousing and distribution.",
    example: "12345670",
    hint: "An even number of digits.",
    maxLength: 100,
  },
  {
    id: "codabar",
    bcid: "rationalizedCodabar",
    name: "Codabar",
    category: "linear",
    description: "Used in libraries, blood banks, labs and parcel logistics.",
    example: "A123456B",
    hint: "Start and end with A, B, C or D. Digits and - $ : / . + in between.",
    maxLength: 100,
  },
  {
    id: "msi",
    bcid: "msi",
    name: "MSI Plessey",
    category: "linear",
    description: "Numeric barcode used for shelf labels and inventory control.",
    example: "1234567",
    hint: "Digits only.",
    maxLength: 100,
  },
  {
    id: "pharmacode",
    bcid: "pharmacode",
    name: "Pharmacode",
    category: "linear",
    description: "Pharmaceutical packaging code that encodes a whole number.",
    example: "1234",
    hint: "A whole number from 3 to 131070.",
    maxLength: 6,
  },
  {
    id: "ean13",
    bcid: "ean13",
    name: "EAN-13",
    category: "retail",
    description: "International retail product barcode.",
    example: "590123412345",
    hint: "12 digits (check digit is added) or 13 digits.",
    maxLength: 13,
  },
  {
    id: "ean8",
    bcid: "ean8",
    name: "EAN-8",
    category: "retail",
    description: "Compact retail barcode for small packages.",
    example: "9638507",
    hint: "7 digits (check digit is added) or 8 digits.",
    maxLength: 8,
  },
  {
    id: "upca",
    bcid: "upca",
    name: "UPC-A",
    category: "retail",
    description: "Retail product barcode used in the United States and Canada.",
    example: "03600029145",
    hint: "11 digits (check digit is added) or 12 digits.",
    maxLength: 12,
  },
  {
    id: "upce",
    bcid: "upce",
    name: "UPC-E",
    category: "retail",
    description: "Zero-suppressed UPC for very small packages.",
    example: "0123456",
    hint: "7 or 8 digits starting with 0 or 1.",
    maxLength: 8,
  },
  {
    id: "itf14",
    bcid: "itf14",
    name: "ITF-14",
    category: "retail",
    description: "Identifies shipping cartons and cases (GTIN-14).",
    example: "1001234500001",
    hint: "13 digits (check digit is added) or 14 digits.",
    maxLength: 14,
  },
  {
    id: "isbn",
    bcid: "isbn",
    name: "ISBN",
    category: "retail",
    description: "Book identification barcode (Bookland EAN).",
    example: "9780306406157",
    hint: "ISBN-10 or ISBN-13. Hyphens are ignored.",
    maxLength: 17,
  },
  {
    id: "gs1-128",
    bcid: "gs1-128",
    name: "GS1-128",
    category: "retail",
    description: "Supply-chain barcode that carries GS1 application identifiers.",
    example: "(01)09506000134352",
    hint: "Application identifiers in brackets, for example (01)09506000134352.",
    maxLength: 100,
  },
  {
    id: "qrcode",
    bcid: "qrcode",
    name: "QR Code",
    category: "2d",
    description: "Links, text, Wi-Fi and contact details that phones scan instantly.",
    example: "https://toolsab.com",
    hint: "Any text or URL.",
    maxLength: 1000,
  },
  {
    id: "datamatrix",
    bcid: "datamatrix",
    name: "Data Matrix",
    category: "2d",
    description: "Small square code for electronics, medical devices and parts.",
    example: "TOOLSAB-DM-2026",
    hint: "Any text.",
    maxLength: 1000,
  },
  {
    id: "pdf417",
    bcid: "pdf417",
    name: "PDF417",
    category: "2d",
    description: "Stacked code used on boarding passes and ID cards.",
    example: "TOOLSAB PDF417 SAMPLE",
    hint: "Any text.",
    maxLength: 1000,
  },
  {
    id: "azteccode",
    bcid: "azteccode",
    name: "Aztec Code",
    category: "2d",
    description: "Compact 2D code used for tickets and transport passes.",
    example: "TOOLSAB-AZTEC-2026",
    hint: "Any text.",
    maxLength: 1000,
  },
];

const DEFAULT_FORMAT = FORMATS[0];

/* -------------------------------------------------------------------------- */
/*  Settings                                                                  */
/* -------------------------------------------------------------------------- */

type Settings = {
  format: string;
  value: string;
  showText: boolean;
  barColor: string;
  backgroundColor: string;
  textColor: string;
  transparent: boolean;
  scale: number;
  height: number;
  padding: number;
  textSize: number;
  rotate: BwipRotation;
  eclevel: BwipEcLevel;
  exportScale: number;
};

const DEFAULTS: Settings = {
  format: DEFAULT_FORMAT.id,
  value: DEFAULT_FORMAT.example,
  showText: true,
  barColor: "#1B2330",
  backgroundColor: "#FFFFFF",
  textColor: "#1B2330",
  transparent: false,
  scale: 3,
  height: 12,
  padding: 12,
  textSize: 10,
  rotate: "N",
  eclevel: "M",
  exportScale: 1,
};

const PRESETS = [
  { name: "Ink", bar: "#1B2330", bg: "#FFFFFF", text: "#1B2330" },
  { name: "Navy", bar: "#17306B", bg: "#FFFFFF", text: "#17306B" },
  { name: "Forest", bar: "#14532D", bg: "#F3FBF5", text: "#14532D" },
  { name: "Ember", bar: "#B63A0E", bg: "#FFF6F0", text: "#8F2D0B" },
  { name: "Kraft", bar: "#000000", bg: "#F2DFB8", text: "#000000" },
];

const ROTATIONS: { value: BwipRotation; label: string }[] = [
  { value: "N", label: "0°" },
  { value: "R", label: "90°" },
  { value: "I", label: "180°" },
  { value: "L", label: "270°" },
];

const EC_LEVELS: { value: BwipEcLevel; label: string }[] = [
  { value: "L", label: "Low" },
  { value: "M", label: "Medium" },
  { value: "Q", label: "Quartile" },
  { value: "H", label: "High" },
];

const EXPORT_SCALES = [1, 2, 3, 4];

const SETTINGS_KEY = "toolsab:barcode:settings";
const HISTORY_KEY = "toolsab:barcode:history";
const HISTORY_LIMIT = 12;

type HistoryItem = {
  id: string;
  savedAt: number;
  settings: Settings;
};

function findFormat(id: string): FormatDef {
  return FORMATS.find((item) => item.id === id) ?? DEFAULT_FORMAT;
}

function sanitizeSettings(raw: unknown): Settings {
  if (!raw || typeof raw !== "object") return { ...DEFAULTS };

  const r = raw as Record<string, unknown>;
  const format = findFormat(typeof r.format === "string" ? r.format : "");

  const color = (value: unknown, fallback: string) =>
    typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)
      ? value
      : fallback;

  const num = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === "number" && Number.isFinite(value)
      ? Math.min(max, Math.max(min, Math.round(value)))
      : fallback;

  const bool = (value: unknown, fallback: boolean) =>
    typeof value === "boolean" ? value : fallback;

  const pick = <T extends string>(
    value: unknown,
    allowed: readonly T[],
    fallback: T
  ): T => (allowed.includes(value as T) ? (value as T) : fallback);

  return {
    format: format.id,
    value:
      typeof r.value === "string"
        ? r.value.slice(0, format.maxLength)
        : format.example,
    showText: bool(r.showText, DEFAULTS.showText),
    barColor: color(r.barColor, DEFAULTS.barColor),
    backgroundColor: color(r.backgroundColor, DEFAULTS.backgroundColor),
    textColor: color(r.textColor, DEFAULTS.textColor),
    transparent: bool(r.transparent, DEFAULTS.transparent),
    scale: num(r.scale, 1, 6, DEFAULTS.scale),
    height: num(r.height, 5, 35, DEFAULTS.height),
    padding: num(r.padding, 0, 40, DEFAULTS.padding),
    textSize: num(r.textSize, 8, 20, DEFAULTS.textSize),
    rotate: pick(r.rotate, ROTATIONS.map((i) => i.value), DEFAULTS.rotate),
    eclevel: pick(r.eclevel, EC_LEVELS.map((i) => i.value), DEFAULTS.eclevel),
    exportScale: num(r.exportScale, 1, 4, DEFAULTS.exportScale),
  };
}

/* -------------------------------------------------------------------------- */
/*  Storage helpers                                                           */
/* -------------------------------------------------------------------------- */

function storageGet(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function storageSet(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage can be unavailable (private mode, quota) - ignore */
  }
}

/* -------------------------------------------------------------------------- */
/*  Validation                                                                */
/* -------------------------------------------------------------------------- */

type Inspection = {
  value: string;
  error: string | null;
  info: string | null;
};

const GTIN_LENGTHS: Record<string, number> = {
  ean13: 13,
  ean8: 8,
  upca: 12,
  itf14: 14,
};

function gtinCheckDigit(body: string): number {
  let sum = 0;
  for (let i = 0; i < body.length; i += 1) {
    const digit = Number(body[body.length - 1 - i]);
    sum += digit * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

function inspectInput(format: FormatDef, raw: string): Inspection {
  let value = raw.trim();

  const fail = (error: string): Inspection => ({ value, error, info: null });

  if (!value) return fail("Enter some content to generate a barcode.");

  if (value.length > format.maxLength) {
    return fail(`Keep the content within ${format.maxLength} characters.`);
  }

  switch (format.id) {
    case "code128":
      if (!/^[\x20-\x7E]+$/.test(value)) {
        return fail("Code 128 supports printable ASCII characters only.");
      }
      break;

    case "code39":
    case "code93":
      value = value.toUpperCase();
      if (!/^[0-9A-Z .\-$/+%]+$/.test(value)) {
        return fail(
          `${format.name} supports letters A to Z, digits, space and - . $ / + % only.`
        );
      }
      break;

    case "interleaved2of5":
      if (!/^\d+$/.test(value) || value.length % 2 !== 0) {
        return fail("Interleaved 2 of 5 needs an even number of digits.");
      }
      break;

    case "codabar":
      value = value.toUpperCase();
      if (!/^[A-D][0-9\-$:/.+]+[A-D]$/.test(value)) {
        return fail(
          "Codabar must start and end with A, B, C or D, with digits or - $ : / . + in between."
        );
      }
      break;

    case "msi":
      if (!/^\d+$/.test(value)) return fail("MSI Plessey accepts digits only.");
      break;

    case "pharmacode": {
      const number = Number(value);
      if (!/^\d+$/.test(value) || number < 3 || number > 131070) {
        return fail("Pharmacode needs a whole number from 3 to 131070.");
      }
      break;
    }

    case "ean13":
    case "ean8":
    case "upca":
    case "itf14": {
      const total = GTIN_LENGTHS[format.id];
      const pattern = new RegExp(`^\\d{${total - 1},${total}}$`);

      if (!pattern.test(value)) {
        return fail(
          `${format.name} needs ${total - 1} digits, or ${total} digits including the check digit.`
        );
      }

      const check = gtinCheckDigit(value.slice(0, total - 1));

      if (value.length === total) {
        if (Number(value[total - 1]) !== check) {
          return fail(`Invalid check digit. The last digit should be ${check}.`);
        }
        return { value, error: null, info: `Check digit ${check} is valid.` };
      }

      return {
        value,
        error: null,
        info: `Check digit ${check} is added automatically: ${value}${check}`,
      };
    }

    case "upce":
      if (!/^[01]\d{6,7}$/.test(value)) {
        return fail("UPC-E needs 7 or 8 digits, starting with 0 or 1.");
      }
      break;

    case "isbn": {
      value = value.replace(/[\s-]/g, "").toUpperCase();

      if (/^\d{9}[\dX]$/.test(value)) {
        let sum = 0;
        for (let i = 0; i < 9; i += 1) sum += Number(value[i]) * (10 - i);
        const last = value[9] === "X" ? 10 : Number(value[9]);
        if ((sum + last) % 11 !== 0) return fail("Invalid ISBN-10 check digit.");
      } else if (/^97[89]\d{10}$/.test(value)) {
        const check = gtinCheckDigit(value.slice(0, 12));
        if (Number(value[12]) !== check) {
          return fail(`Invalid ISBN-13 check digit. The last digit should be ${check}.`);
        }
      } else {
        return fail(
          "Enter a valid ISBN-10, or a 13-digit ISBN starting with 978 or 979."
        );
      }
      break;
    }

    case "gs1-128": {
      if (!/^(\(\d{2,4}\)[^()]+)+$/.test(value)) {
        return fail(
          "Use application identifiers in brackets, for example (01)09506000134352."
        );
      }

      const pattern = /\((\d{2,4})\)([^()]+)/g;
      let match = pattern.exec(value);

      while (match) {
        const [, ai, data] = match;
        if (ai === "01" || ai === "02") {
          if (!/^\d{14}$/.test(data)) {
            return fail(`AI (${ai}) needs exactly 14 digits.`);
          }
          const check = gtinCheckDigit(data.slice(0, 13));
          if (Number(data[13]) !== check) {
            return fail(`AI (${ai}) has an invalid check digit. It should end in ${check}.`);
          }
        }
        match = pattern.exec(value);
      }
      break;
    }

    default:
      break;
  }

  return { value, error: null, info: null };
}

function friendlyError(err: unknown): string {
  const raw =
    typeof err === "string" ? err : err instanceof Error ? err.message : "";

  if (!raw) {
    return "Unable to generate this barcode. Check the selected format and content.";
  }

  const cleaned = raw.replace(/^bwip-js:\s*/i, "").replace(/^bwipp\./i, "");

  if (/badcheckdigit/i.test(cleaned)) {
    return "The check digit does not match the content.";
  }

  const match = cleaned.match(/^[A-Za-z0-9.]+:\s*(.+)$/);
  return match ? match[1] : cleaned;
}

/* -------------------------------------------------------------------------- */
/*  Rendering helpers                                                         */
/* -------------------------------------------------------------------------- */

function toHex(color: string) {
  return color.replace("#", "").toUpperCase();
}

function buildOptions(
  settings: Settings,
  format: FormatDef,
  value: string,
  scaleOverride?: number
): BwipOptions {
  const options: BwipOptions = {
    bcid: format.bcid,
    text: value,
    scale: scaleOverride ?? settings.scale,
    barcolor: toHex(settings.barColor),
    padding: settings.padding,
    rotate: settings.rotate,
  };

  if (!settings.transparent) {
    options.backgroundcolor = toHex(settings.backgroundColor);
  }

  if (format.category !== "2d") {
    options.height = settings.height;

    if (settings.showText) {
      options.includetext = true;
      options.textxalign = "center";
      options.textsize = settings.textSize;
      options.textcolor = toHex(settings.textColor);
    }
  }

  if (format.id === "qrcode") {
    options.eclevel = settings.eclevel;
  }

  return options;
}

function getSafeFilename(value: string) {
  const cleaned = value
    .trim()
    .replace(/[^a-z0-9-_]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);

  return cleaned || "barcode";
}

function channel(value: number) {
  const s = value / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function luminance(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return (
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255)
  );
}

function contrastRatio(a: string, b: string) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Unable to export at this size. Try a smaller export size."));
    }, "image/png");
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
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* -------------------------------------------------------------------------- */
/*  Small UI pieces                                                           */
/* -------------------------------------------------------------------------- */

function RangeField(props: {
  id: string;
  label: string;
  display: string;
  value: number;
  min: number;
  max: number;
  low: string;
  high: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="bcg-range-group">
      <div className="bcg-range-heading">
        <label className="bcg-label" htmlFor={props.id}>
          {props.label}
        </label>
        <strong>{props.display}</strong>
      </div>
      <input
        id={props.id}
        className="bcg-range"
        type="range"
        min={props.min}
        max={props.max}
        step={1}
        value={props.value}
        onChange={(event) => props.onChange(Number(event.target.value))}
      />
      <div className="bcg-range-labels">
        <span>{props.low}</span>
        <span>{props.high}</span>
      </div>
    </div>
  );
}

function Toggle(props: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="bcg-toggle">
      <span>
        <strong>{props.title}</strong>
        <small>{props.description}</small>
      </span>
      <input
        type="checkbox"
        checked={props.checked}
        onChange={(event) => props.onChange(event.target.checked)}
      />
      <span className="bcg-switch" aria-hidden="true" />
    </label>
  );
}

function Segmented<T extends string>(props: {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="bcg-field">
      <span className="bcg-label">{props.label}</span>
      <div className="bcg-seg" role="group" aria-label={props.label}>
        {props.options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={props.value === option.value ? "is-active" : ""}
            aria-pressed={props.value === option.value}
            onClick={() => props.onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

type Toast = { message: string; tone: "success" | "error" } | null;

export default function BarcodeGenerator() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const toastTimer = useRef<number | null>(null);

  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [tab, setTab] = useState<Category | null>(null);
  const [renderError, setRenderError] = useState("");
  const [ready, setReady] = useState(false);
  const [dims, setDims] = useState<{ width: number; height: number } | null>(
    null
  );
  const [fit, setFit] = useState(true);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [scanKey, setScanKey] = useState(0);

  const format = useMemo(() => findFormat(settings.format), [settings.format]);
  const is2D = format.category === "2d";
  const activeTab = tab ?? format.category;

  const inspection = useMemo(
    () => inspectInput(format, settings.value),
    [format, settings.value]
  );

  const activeError = inspection.error || renderError;
  const canExport = ready && !activeError;

  const warnings = useMemo(() => {
    const list: string[] = [];
    const background = settings.transparent ? "#FFFFFF" : settings.backgroundColor;
    const ratio = contrastRatio(settings.barColor, background);

    if (ratio < 3) {
      list.push(
        `Contrast is low (${ratio.toFixed(1)}:1). Use darker bars on a lighter background so scanners can read it.`
      );
    } else if (luminance(settings.barColor) > luminance(background)) {
      list.push(
        "Light bars on a dark background are inverted. Many scanners cannot read inverted codes."
      );
    }

    if (settings.transparent) {
      list.push(
        "The background is transparent. Place the code on a light, plain surface before printing."
      );
    }

    if (!is2D && settings.scale === 1) {
      list.push("A scale of 1x produces very thin bars. Raise it before printing.");
    }

    return list;
  }, [settings, is2D]);

  const update = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((previous) => ({ ...previous, [key]: value }));
  };

  const notify = useCallback(
    (message: string, tone: "success" | "error" = "success") => {
      setToast({ message, tone });
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
      toastTimer.current = window.setTimeout(() => setToast(null), 2600);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  /* Load saved settings and history once on the client. */
  useEffect(() => {
    const savedSettings = storageGet(SETTINGS_KEY);
    if (savedSettings) setSettings(sanitizeSettings(savedSettings));

    const savedHistory = storageGet(HISTORY_KEY);
    if (Array.isArray(savedHistory)) {
      const items: HistoryItem[] = [];
      for (const entry of savedHistory) {
        if (
          entry &&
          typeof entry === "object" &&
          typeof entry.id === "string" &&
          typeof entry.savedAt === "number"
        ) {
          items.push({
            id: entry.id,
            savedAt: entry.savedAt,
            settings: sanitizeSettings(entry.settings),
          });
        }
      }
      setHistory(items.slice(0, HISTORY_LIMIT));
    }

    setHydrated(true);
  }, []);

  useEffect(() => {
    if (hydrated) storageSet(SETTINGS_KEY, settings);
  }, [settings, hydrated]);

  useEffect(() => {
    if (hydrated) storageSet(HISTORY_KEY, history);
  }, [history, hydrated]);

  /* Draw the barcode into the preview canvas. */
  const draw = useCallback((): boolean => {
    const canvas = canvasRef.current;
    if (!canvas) return false;

    const clear = () => {
      canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
    };

    if (inspection.error) {
      clear();
      setRenderError("");
      setReady(false);
      setDims(null);
      return false;
    }

    try {
      bwipjs.toCanvas(
        canvas,
        buildOptions(settings, format, inspection.value)
      );
      setRenderError("");
      setReady(true);
      setDims({ width: canvas.width, height: canvas.height });
      return true;
    } catch (err) {
      clear();
      setRenderError(friendlyError(err));
      setReady(false);
      setDims(null);
      return false;
    }
  }, [settings, format, inspection]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      draw();
    }, 150);

    return () => window.clearTimeout(timer);
  }, [draw]);

  const pushHistory = () => {
    const item: HistoryItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      savedAt: Date.now(),
      settings: { ...settings, value: inspection.value },
    };

    setHistory((previous) =>
      [
        item,
        ...previous.filter(
          (entry) =>
            !(
              entry.settings.format === settings.format &&
              entry.settings.value === inspection.value
            )
        ),
      ].slice(0, HISTORY_LIMIT)
    );
  };

  const selectFormat = (id: string) => {
    const next = FORMATS.find((item) => item.id === id);
    if (!next) return;

    setSettings((previous) => ({
      ...previous,
      format: next.id,
      value: next.example,
    }));
    setTab(null);
  };

  const generateBarcode = () => {
    if (!draw()) return;
    pushHistory();
    setScanKey((key) => key + 1);
    notify("Barcode generated and saved to history.");
  };

  const renderExportCanvas = () => {
    const canvas = document.createElement("canvas");
    bwipjs.toCanvas(
      canvas,
      buildOptions(
        settings,
        format,
        inspection.value,
        settings.scale * settings.exportScale
      )
    );
    return canvas;
  };

  const filename = (extension: string) =>
    `${getSafeFilename(inspection.value)}-${format.id}.${extension}`;

  const downloadPNG = async () => {
    if (!draw()) return;

    try {
      const blob = await canvasToBlob(renderExportCanvas());
      triggerDownload(blob, filename("png"));
      pushHistory();
      notify("PNG downloaded.");
    } catch (err) {
      notify(friendlyError(err), "error");
    }
  };

  const getSvg = () =>
    bwipjs.toSVG(
      buildOptions(settings, format, inspection.value)
    );

  const downloadSVG = () => {
    if (!draw()) return;

    try {
      const blob = new Blob([getSvg()], {
        type: "image/svg+xml;charset=utf-8",
      });
      triggerDownload(blob, filename("svg"));
      pushHistory();
      notify("SVG downloaded.");
    } catch (err) {
      notify(friendlyError(err), "error");
    }
  };

  const copyImage = async () => {
    if (!draw()) return;

    if (
      typeof ClipboardItem === "undefined" ||
      !navigator.clipboard ||
      !navigator.clipboard.write
    ) {
      notify("Your browser cannot copy images. Download the PNG instead.", "error");
      return;
    }

    try {
      const blob = await canvasToBlob(renderExportCanvas());
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      notify("Image copied to the clipboard.");
    } catch (err) {
      notify(friendlyError(err), "error");
    }
  };

  const copySvg = async () => {
    if (!draw()) return;

    try {
      await navigator.clipboard.writeText(getSvg());
      notify("SVG code copied.");
    } catch {
      notify("Clipboard access is unavailable. Download the SVG instead.", "error");
    }
  };

  const copyValue = async () => {
    try {
      await navigator.clipboard.writeText(settings.value);
      notify("Content copied.");
    } catch {
      notify("Clipboard access is unavailable. Copy the text manually.", "error");
    }
  };

  const printBarcode = () => {
    if (!draw()) return;

    try {
      const url = renderExportCanvas().toDataURL("image/png");
      const iframe = document.createElement("iframe");
      iframe.setAttribute("aria-hidden", "true");
      iframe.style.cssText =
        "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
      document.body.appendChild(iframe);

      const doc = iframe.contentDocument;
      const win = iframe.contentWindow;

      if (!doc || !win) {
        iframe.remove();
        notify("Unable to open the print dialog.", "error");
        return;
      }

      doc.open();
      doc.write(
        `<!doctype html><html><head><title>Barcode</title><style>@page{margin:12mm}html,body{margin:0}body{display:flex;justify-content:center}img{max-width:100%;height:auto}</style></head><body><img src="${url}" alt="Barcode" /></body></html>`
      );
      doc.close();

      const cleanup = () => iframe.remove();
      win.onafterprint = cleanup;
      window.setTimeout(cleanup, 60000);

      const image = doc.querySelector("img");
      const go = () => {
        win.focus();
        win.print();
      };

      if (image && !image.complete) image.addEventListener("load", go);
      else go();
    } catch (err) {
      notify(friendlyError(err), "error");
    }
  };

  const restoreHistory = (item: HistoryItem) => {
    setSettings(sanitizeSettings(item.settings));
    setTab(null);
    setRenderError("");
  };

  const removeHistory = (id: string) => {
    setHistory((previous) => previous.filter((item) => item.id !== id));
  };

  const applyPreset = (preset: (typeof PRESETS)[number]) => {
    setSettings((previous) => ({
      ...previous,
      barColor: preset.bar,
      backgroundColor: preset.bg,
      textColor: preset.text,
      transparent: false,
    }));
  };

  const reset = () => {
    setSettings({ ...DEFAULTS });
    setHistory([]);
    setTab(null);
    setRenderError("");
    setReady(false);
  };

  const visibleFormats = FORMATS.filter((item) => item.category === activeTab);

  const colorFields: {
    id: string;
    label: string;
    key: "barColor" | "backgroundColor" | "textColor";
    hidden?: boolean;
  }[] = [
    { id: "bcg-bar-color", label: "Bars", key: "barColor" },
    {
      id: "bcg-bg-color",
      label: "Background",
      key: "backgroundColor",
      hidden: settings.transparent,
    },
    {
      id: "bcg-text-color",
      label: "Text",
      key: "textColor",
      hidden: is2D || !settings.showText,
    },
  ];

  return (
    <ToolShell title="Barcode Generator" onReset={reset} wide>
      <div className="bcg">
        <header className="bcg-hero">
          <div className="bcg-hero-mark" aria-hidden="true">
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
            <i />
          </div>
          <div className="bcg-hero-copy">
            <h2>Barcode generator</h2>
            <p>
              Build linear barcodes and 2D codes, check them before you print,
              then export as PNG or SVG. Everything runs in your browser.
            </p>
            <ul className="bcg-badges">
              <li>{FORMATS.length} formats</li>
              <li>Check digits verified</li>
              <li>PNG, SVG and print</li>
              <li>Nothing is uploaded</li>
            </ul>
          </div>
        </header>

        <div className="bcg-workspace">
          <section className="bcg-editor" aria-label="Barcode settings">
            {/* Format and content */}
            <div className="bcg-block">
              <div className="bcg-block-head">
                <h3>Format and content</h3>
                <span className="bcg-live">Live preview</span>
              </div>

              <div className="bcg-tabs" role="tablist" aria-label="Format type">
                {CATEGORIES.map((category) => (
                  <button
                    key={category.id}
                    type="button"
                    role="tab"
                    aria-selected={activeTab === category.id}
                    className={activeTab === category.id ? "is-active" : ""}
                    onClick={() => setTab(category.id)}
                  >
                    {category.label}
                  </button>
                ))}
              </div>

              <div className="bcg-formats">
                {visibleFormats.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`bcg-format ${
                      item.id === format.id ? "is-selected" : ""
                    }`}
                    aria-pressed={item.id === format.id}
                    onClick={() => selectFormat(item.id)}
                  >
                    {item.name}
                  </button>
                ))}
              </div>

              <p className="bcg-helper">
                <strong>{format.name}.</strong> {format.description}
              </p>

              <div className="bcg-label-row">
                <label className="bcg-label" htmlFor="bcg-value">
                  Content
                </label>
                <span className="bcg-counter">
                  {settings.value.length}/{format.maxLength}
                </span>
              </div>

              {is2D ? (
                <textarea
                  id="bcg-value"
                  className="bcg-input bcg-textarea"
                  rows={3}
                  value={settings.value}
                  maxLength={format.maxLength}
                  spellCheck={false}
                  onChange={(event) => update("value", event.target.value)}
                  placeholder="Enter the text or link to encode"
                />
              ) : (
                <input
                  id="bcg-value"
                  className="bcg-input"
                  value={settings.value}
                  maxLength={format.maxLength}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => update("value", event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") generateBarcode();
                  }}
                  placeholder="Enter the content to encode"
                />
              )}

              <div className="bcg-input-actions">
                <span className="bcg-helper">{format.hint}</span>
                <div className="bcg-inline-actions">
                  <button
                    type="button"
                    className="bcg-text-button"
                    onClick={() => update("value", format.example)}
                  >
                    Use example
                  </button>
                  <button
                    type="button"
                    className="bcg-text-button"
                    onClick={() => update("value", "")}
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    className="bcg-text-button"
                    onClick={copyValue}
                  >
                    Copy
                  </button>
                </div>
              </div>

              {inspection.info && !inspection.error && (
                <div className="bcg-info" role="status">
                  {inspection.info}
                </div>
              )}
            </div>

            {/* Appearance */}
            <div className="bcg-block">
              <div className="bcg-block-head">
                <h3>Appearance</h3>
              </div>

              <div className="bcg-presets" role="group" aria-label="Color presets">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    className="bcg-preset"
                    onClick={() => applyPreset(preset)}
                  >
                    <span
                      className="bcg-preset-swatch"
                      style={{ background: preset.bg }}
                      aria-hidden="true"
                    >
                      <i style={{ background: preset.bar }} />
                      <i style={{ background: preset.bar }} />
                      <i style={{ background: preset.bar }} />
                    </span>
                    {preset.name}
                  </button>
                ))}
              </div>

              <div className="bcg-color-grid">
                {colorFields
                  .filter((field) => !field.hidden)
                  .map((field) => (
                    <div key={field.id}>
                      <label className="bcg-label" htmlFor={field.id}>
                        {field.label}
                      </label>
                      <div className="bcg-color-input">
                        <input
                          id={field.id}
                          type="color"
                          value={settings[field.key]}
                          onChange={(event) =>
                            update(field.key, event.target.value)
                          }
                        />
                        <span>{settings[field.key].toUpperCase()}</span>
                      </div>
                    </div>
                  ))}
              </div>

              <Toggle
                title="Transparent background"
                description="Exports without a background fill. Best for PNG overlays and SVG."
                checked={settings.transparent}
                onChange={(checked) => update("transparent", checked)}
              />
            </div>

            {/* Size and layout */}
            <div className="bcg-block">
              <div className="bcg-block-head">
                <h3>Size and layout</h3>
              </div>

              <RangeField
                id="bcg-scale"
                label={is2D ? "Module size" : "Bar width"}
                display={`${settings.scale}x`}
                value={settings.scale}
                min={1}
                max={6}
                low="Small"
                high="Large"
                onChange={(value) => update("scale", value)}
              />

              {!is2D && (
                <RangeField
                  id="bcg-height"
                  label="Bar height"
                  display={`${settings.height} mm`}
                  value={settings.height}
                  min={5}
                  max={35}
                  low="Short"
                  high="Tall"
                  onChange={(value) => update("height", value)}
                />
              )}

              <RangeField
                id="bcg-padding"
                label="Quiet zone"
                display={`${settings.padding} px`}
                value={settings.padding}
                min={0}
                max={40}
                low="None"
                high="Wide"
                onChange={(value) => update("padding", value)}
              />

              <Segmented
                label="Rotation"
                options={ROTATIONS}
                value={settings.rotate}
                onChange={(value) => update("rotate", value)}
              />

              {format.id === "qrcode" && (
                <Segmented
                  label="Error correction"
                  options={EC_LEVELS}
                  value={settings.eclevel}
                  onChange={(value) => update("eclevel", value)}
                />
              )}

              {!is2D && (
                <>
                  <Toggle
                    title="Show text below the bars"
                    description="Prints the encoded value as human-readable text."
                    checked={settings.showText}
                    onChange={(checked) => update("showText", checked)}
                  />

                  {settings.showText && (
                    <RangeField
                      id="bcg-text-size"
                      label="Text size"
                      display={`${settings.textSize} pt`}
                      value={settings.textSize}
                      min={8}
                      max={20}
                      low="Small"
                      high="Large"
                      onChange={(value) => update("textSize", value)}
                    />
                  )}
                </>
              )}
            </div>

            <button
              type="button"
              className="bcg-generate"
              onClick={generateBarcode}
              disabled={!!inspection.error}
            >
              Generate and save to history
            </button>

            {activeError && (
              <div className="bcg-error" role="alert">
                {activeError}
              </div>
            )}
          </section>

          <section className="bcg-preview-panel" aria-label="Barcode preview">
            <div className="bcg-preview-top">
              <h3>Preview</h3>
              <div className="bcg-preview-tools">
                <div className="bcg-seg bcg-seg-small" role="group" aria-label="Zoom">
                  <button
                    type="button"
                    className={fit ? "is-active" : ""}
                    aria-pressed={fit}
                    onClick={() => setFit(true)}
                  >
                    Fit
                  </button>
                  <button
                    type="button"
                    className={!fit ? "is-active" : ""}
                    aria-pressed={!fit}
                    onClick={() => setFit(false)}
                  >
                    Actual size
                  </button>
                </div>
                <span
                  className={`bcg-status ${canExport ? "is-ready" : ""}`}
                  role="status"
                >
                  {canExport ? "Ready to export" : "Waiting for valid input"}
                </span>
              </div>
            </div>

            <div className="bcg-stage">
              <div
                className={`bcg-sheet ${
                  settings.transparent ? "is-transparent" : ""
                }`}
              >
                {/* Keep the canvas mounted so bwip-js can always render into it. */}
                <canvas
                  ref={canvasRef}
                  className={`bcg-canvas ${fit ? "is-fit" : ""}`}
                  aria-label="Generated barcode preview"
                  style={{ display: activeError ? "none" : "block" }}
                />

                {activeError && (
                  <div className="bcg-empty-preview">
                    <strong>Preview unavailable</strong>
                    <span>Fix the content or settings and the barcode will appear here.</span>
                  </div>
                )}

                {scanKey > 0 && !activeError && (
                  <span key={scanKey} className="bcg-scan" aria-hidden="true" />
                )}
              </div>
            </div>

            <dl className="bcg-stats">
              <div>
                <dt>Format</dt>
                <dd>{format.name}</dd>
              </div>
              <div>
                <dt>Type</dt>
                <dd>{is2D ? "2D code" : "Linear"}</dd>
              </div>
              <div>
                <dt>Size</dt>
                <dd>
                  {dims && canExport
                    ? `${dims.width} × ${dims.height} px`
                    : "Not available"}
                </dd>
              </div>
              <div>
                <dt>Encoded</dt>
                <dd className="bcg-encoded">{inspection.value || "Empty"}</dd>
              </div>
            </dl>

            {warnings.length > 0 && (
              <ul className="bcg-warnings">
                {warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            )}

            <div className="bcg-export-head">
              <h4>Export</h4>
              <label className="bcg-export-size">
                <span>PNG size</span>
                <select
                  value={settings.exportScale}
                  onChange={(event) =>
                    update("exportScale", Number(event.target.value))
                  }
                >
                  {EXPORT_SCALES.map((value) => (
                    <option key={value} value={value}>
                      {value}x
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="bcg-download-grid">
              <button
                type="button"
                className="bcg-download-button"
                onClick={downloadPNG}
                disabled={!canExport}
              >
                <span className="bcg-file-icon">PNG</span>
                <span className="bcg-download-copy">
                  <strong>Download PNG</strong>
                  <small>Raster image for screens and documents</small>
                </span>
              </button>

              <button
                type="button"
                className="bcg-download-button"
                onClick={downloadSVG}
                disabled={!canExport}
              >
                <span className="bcg-file-icon">SVG</span>
                <span className="bcg-download-copy">
                  <strong>Download SVG</strong>
                  <small>Scales to any print size</small>
                </span>
              </button>
            </div>

            <div className="bcg-secondary-actions">
              <button type="button" onClick={copyImage} disabled={!canExport}>
                Copy image
              </button>
              <button type="button" onClick={copySvg} disabled={!canExport}>
                Copy SVG code
              </button>
              <button type="button" onClick={printBarcode} disabled={!canExport}>
                Print
              </button>
            </div>

            <p className="bcg-privacy">
              Barcodes are generated in your browser. Your content is not sent
              to the ToolsAB server. Settings and history stay on this device.
            </p>
          </section>
        </div>

        {history.length > 0 && (
          <section className="bcg-history" aria-label="Generation history">
            <div className="bcg-history-heading">
              <h3>Recent barcodes</h3>
              <button
                type="button"
                className="bcg-text-button"
                onClick={() => setHistory([])}
              >
                Clear history
              </button>
            </div>

            <ul className="bcg-history-list">
              {history.map((item) => (
                <li key={item.id} className="bcg-history-row">
                  <button
                    type="button"
                    className="bcg-history-item"
                    onClick={() => restoreHistory(item)}
                  >
                    <span
                      className="bcg-history-swatch"
                      style={{
                        background: item.settings.transparent
                          ? "#FFFFFF"
                          : item.settings.backgroundColor,
                      }}
                      aria-hidden="true"
                    >
                      <i style={{ background: item.settings.barColor }} />
                      <i style={{ background: item.settings.barColor }} />
                      <i style={{ background: item.settings.barColor }} />
                    </span>
                    <span className="bcg-history-content">
                      <strong>{item.settings.value}</strong>
                      <small>
                        {findFormat(item.settings.format).name}, saved at{" "}
                        {new Date(item.savedAt).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </small>
                    </span>
                    <span className="bcg-restore">Restore</span>
                  </button>
                  <button
                    type="button"
                    className="bcg-remove"
                    aria-label={`Remove ${item.settings.value} from history`}
                    onClick={() => removeHistory(item.id)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {toast && (
          <div
            className={`bcg-toast ${toast.tone === "error" ? "is-error" : ""}`}
            role="status"
            aria-live="polite"
          >
            {toast.message}
          </div>
        )}

        <style jsx global>{`
          .bcg {
            --bcg-ink: #1b2330;
            --bcg-text: #344054;
            --bcg-muted: #6b7587;
            --bcg-line: #e4e8ee;
            --bcg-soft: #f6f7f9;
            --bcg-brand: #f15a24;
            --bcg-brand-dark: #cf4313;
            --bcg-brand-tint: #fff1ea;
            --bcg-ok: #14784a;
            width: 100%;
            color: var(--bcg-ink);
          }

          .bcg *,
          .bcg *::before,
          .bcg *::after {
            box-sizing: border-box;
          }

          .bcg button {
            font: inherit;
          }

          .bcg button:focus-visible,
          .bcg select:focus-visible,
          .bcg input:focus-visible,
          .bcg textarea:focus-visible {
            outline: 3px solid rgba(241, 90, 36, 0.32);
            outline-offset: 2px;
          }

          /* Hero */
          .bcg-hero {
            display: flex;
            align-items: center;
            gap: 22px;
            margin-bottom: 20px;
            padding: 22px 26px;
            border: 1px solid #fbd9c9;
            border-radius: 22px 22px 22px 6px;
            background: linear-gradient(120deg, #fff6f1 0%, #ffffff 70%);
          }

          .bcg-hero-mark {
            display: flex;
            flex: 0 0 auto;
            align-items: stretch;
            gap: 3px;
            height: 52px;
          }

          .bcg-hero-mark i {
            display: block;
            width: 4px;
            border-radius: 1px;
            background: var(--bcg-ink);
          }

          .bcg-hero-mark i:nth-child(2n) {
            width: 2px;
          }

          .bcg-hero-mark i:nth-child(3) {
            width: 7px;
            background: var(--bcg-brand);
          }

          .bcg-hero-mark i:nth-child(5) {
            width: 6px;
          }

          .bcg-hero h2 {
            margin: 0 0 6px;
            font-size: clamp(22px, 3vw, 28px);
            font-weight: 800;
            letter-spacing: -0.6px;
          }

          .bcg-hero p {
            max-width: 640px;
            margin: 0;
            color: var(--bcg-muted);
            font-size: 14px;
            line-height: 1.65;
          }

          .bcg-badges {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            margin: 14px 0 0;
            padding: 0;
            list-style: none;
          }

          .bcg-badges li {
            padding: 5px 11px;
            border: 1px solid #f6cdb9;
            border-radius: 999px;
            background: #fff;
            color: #8f3410;
            font-size: 12px;
            font-weight: 650;
          }

          /* Layout */
          .bcg-workspace {
            display: grid;
            grid-template-columns: minmax(0, 0.92fr) minmax(0, 1.08fr);
            gap: 20px;
            align-items: start;
          }

          .bcg-editor,
          .bcg-preview-panel,
          .bcg-history {
            min-width: 0;
            border: 1px solid var(--bcg-line);
            background: #fff;
          }

          .bcg-editor {
            padding: 6px 24px 24px;
            border-radius: 18px;
          }

          .bcg-preview-panel {
            position: sticky;
            top: 18px;
            padding: 22px;
            border-radius: 18px;
          }

          .bcg-block {
            padding: 20px 0;
            border-bottom: 1px solid var(--bcg-line);
          }

          .bcg-block-head,
          .bcg-preview-top,
          .bcg-history-heading,
          .bcg-export-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
          }

          .bcg-block-head {
            margin-bottom: 16px;
          }

          .bcg-block-head h3,
          .bcg-preview-top h3,
          .bcg-history-heading h3 {
            margin: 0;
            font-size: 16px;
            font-weight: 800;
          }

          .bcg-live {
            padding: 4px 10px;
            border-radius: 999px;
            background: #e9f7ef;
            color: var(--bcg-ok);
            font-size: 11px;
            font-weight: 700;
          }

          /* Fields */
          .bcg-label {
            display: block;
            margin-bottom: 7px;
            color: var(--bcg-text);
            font-size: 12.5px;
            font-weight: 700;
          }

          .bcg-field {
            margin-bottom: 18px;
          }

          .bcg-input {
            width: 100%;
            min-height: 46px;
            padding: 0 13px;
            border: 1px solid #d8dde5;
            border-radius: 10px;
            background: #fff;
            color: var(--bcg-ink);
            font: inherit;
            font-size: 14px;
            transition: border-color 0.15s, box-shadow 0.15s;
          }

          .bcg-textarea {
            min-height: 88px;
            padding: 11px 13px;
            line-height: 1.5;
            resize: vertical;
          }

          .bcg-input:focus {
            border-color: var(--bcg-brand);
            box-shadow: 0 0 0 3px rgba(241, 90, 36, 0.12);
            outline: none;
          }

          .bcg-helper {
            margin: 10px 0 0;
            color: var(--bcg-muted);
            font-size: 12px;
            line-height: 1.55;
          }

          .bcg-helper strong {
            color: var(--bcg-text);
          }

          .bcg-label-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            margin-top: 18px;
          }

          .bcg-counter {
            margin-bottom: 7px;
            color: var(--bcg-muted);
            font-size: 12px;
            font-variant-numeric: tabular-nums;
          }

          .bcg-input-actions {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 14px;
          }

          .bcg-input-actions .bcg-helper {
            margin-top: 9px;
          }

          .bcg-inline-actions {
            display: flex;
            flex: 0 0 auto;
            gap: 12px;
          }

          .bcg-text-button {
            padding: 6px 0;
            border: 0;
            background: transparent;
            color: var(--bcg-brand-dark);
            font-size: 12px;
            font-weight: 700;
            cursor: pointer;
          }

          .bcg-text-button:hover {
            text-decoration: underline;
          }

          .bcg-info {
            margin-top: 12px;
            padding: 9px 12px;
            border-left: 3px solid var(--bcg-ok);
            border-radius: 4px 10px 10px 4px;
            background: #eef8f2;
            color: #0f5a37;
            font-size: 12.5px;
            line-height: 1.5;
            overflow-wrap: anywhere;
          }

          /* Tabs and format chips */
          .bcg-tabs {
            display: flex;
            flex-wrap: wrap;
            gap: 4px;
            margin-bottom: 14px;
            border-bottom: 1px solid var(--bcg-line);
          }

          .bcg-tabs button {
            margin-bottom: -1px;
            padding: 9px 12px;
            border: 0;
            border-bottom: 2px solid transparent;
            background: transparent;
            color: var(--bcg-muted);
            font-size: 13px;
            font-weight: 700;
            cursor: pointer;
          }

          .bcg-tabs button:hover {
            color: var(--bcg-ink);
          }

          .bcg-tabs button.is-active {
            border-bottom-color: var(--bcg-brand);
            color: var(--bcg-ink);
          }

          .bcg-formats {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(124px, 1fr));
            gap: 8px;
          }

          .bcg-format {
            min-height: 42px;
            padding: 8px 10px;
            border: 1px solid #d8dde5;
            border-radius: 9px;
            background: #fff;
            color: var(--bcg-text);
            font-size: 13px;
            font-weight: 650;
            cursor: pointer;
            transition: border-color 0.15s, background 0.15s;
          }

          .bcg-format:hover {
            border-color: #f0a283;
          }

          .bcg-format.is-selected {
            border-color: var(--bcg-brand);
            background: var(--bcg-brand-tint);
            color: #8f3410;
            box-shadow: inset 0 0 0 1px var(--bcg-brand);
          }

          /* Presets and colors */
          .bcg-presets {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            margin-bottom: 18px;
          }

          .bcg-preset {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            padding: 5px 12px 5px 6px;
            border: 1px solid #d8dde5;
            border-radius: 999px;
            background: #fff;
            color: var(--bcg-text);
            font-size: 12.5px;
            font-weight: 650;
            cursor: pointer;
          }

          .bcg-preset:hover {
            border-color: #f0a283;
          }

          .bcg-preset-swatch,
          .bcg-history-swatch {
            display: inline-flex;
            align-items: stretch;
            justify-content: center;
            gap: 2px;
            border: 1px solid rgba(0, 0, 0, 0.12);
          }

          .bcg-preset-swatch {
            width: 26px;
            height: 22px;
            padding: 4px 5px;
            border-radius: 6px;
          }

          .bcg-preset-swatch i,
          .bcg-history-swatch i {
            display: block;
            width: 3px;
          }

          .bcg-preset-swatch i:nth-child(2),
          .bcg-history-swatch i:nth-child(2) {
            width: 1.5px;
          }

          .bcg-color-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
            gap: 12px;
          }

          .bcg-color-input {
            display: flex;
            min-height: 44px;
            align-items: center;
            gap: 9px;
            padding: 5px 9px;
            border: 1px solid #d8dde5;
            border-radius: 10px;
            background: #fff;
          }

          .bcg-color-input input {
            width: 28px;
            height: 28px;
            padding: 0;
            border: 0;
            background: transparent;
            cursor: pointer;
          }

          .bcg-color-input span {
            color: var(--bcg-text);
            font-size: 12px;
            font-weight: 650;
            font-variant-numeric: tabular-nums;
          }

          /* Ranges */
          .bcg-range-group {
            margin-bottom: 18px;
          }

          .bcg-range-heading {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
          }

          .bcg-range-heading strong {
            margin-bottom: 7px;
            color: var(--bcg-brand-dark);
            font-size: 12.5px;
            font-variant-numeric: tabular-nums;
          }

          .bcg-range {
            width: 100%;
            accent-color: var(--bcg-brand);
            cursor: pointer;
          }

          .bcg-range-labels {
            display: flex;
            justify-content: space-between;
            color: var(--bcg-muted);
            font-size: 11px;
          }

          /* Segmented control */
          .bcg-seg {
            display: inline-flex;
            padding: 3px;
            border-radius: 10px;
            background: var(--bcg-soft);
            border: 1px solid var(--bcg-line);
          }

          .bcg-seg button {
            min-width: 54px;
            padding: 7px 12px;
            border: 0;
            border-radius: 7px;
            background: transparent;
            color: var(--bcg-muted);
            font-size: 12.5px;
            font-weight: 700;
            cursor: pointer;
          }

          .bcg-seg button.is-active {
            background: #fff;
            color: var(--bcg-ink);
            box-shadow: 0 1px 3px rgba(27, 35, 48, 0.14);
          }

          .bcg-seg-small button {
            min-width: 0;
            padding: 5px 10px;
            font-size: 12px;
          }

          /* Toggle */
          .bcg-toggle {
            position: relative;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 14px;
            margin-top: 6px;
            padding: 14px 0 4px;
            cursor: pointer;
          }

          .bcg-toggle strong,
          .bcg-toggle small {
            display: block;
          }

          .bcg-toggle strong {
            color: var(--bcg-text);
            font-size: 13px;
          }

          .bcg-toggle small {
            margin-top: 3px;
            color: var(--bcg-muted);
            font-size: 11.5px;
            line-height: 1.45;
          }

          .bcg-toggle input {
            position: absolute;
            width: 1px;
            height: 1px;
            opacity: 0;
          }

          .bcg-switch {
            position: relative;
            flex: 0 0 42px;
            width: 42px;
            height: 24px;
            border-radius: 30px;
            background: #c5ccd8;
            transition: background 0.2s;
          }

          .bcg-switch::after {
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

          .bcg-toggle input:checked + .bcg-switch {
            background: var(--bcg-brand);
          }

          .bcg-toggle input:checked + .bcg-switch::after {
            transform: translateX(18px);
          }

          .bcg-toggle input:focus-visible + .bcg-switch {
            outline: 3px solid rgba(241, 90, 36, 0.32);
            outline-offset: 2px;
          }

          /* Generate button and errors */
          .bcg-generate {
            width: 100%;
            min-height: 50px;
            margin-top: 22px;
            border: 0;
            border-radius: 12px;
            background: var(--bcg-brand);
            color: #fff;
            font-size: 14px;
            font-weight: 800;
            cursor: pointer;
            transition: background 0.15s, transform 0.15s;
          }

          .bcg-generate:hover:not(:disabled) {
            transform: translateY(-1px);
            background: var(--bcg-brand-dark);
          }

          .bcg-generate:disabled {
            opacity: 0.5;
            cursor: not-allowed;
          }

          .bcg-error {
            margin-top: 12px;
            padding: 11px 13px;
            border-left: 3px solid #d92d20;
            border-radius: 4px 10px 10px 4px;
            background: #fff4f2;
            color: #a1261b;
            font-size: 13px;
            line-height: 1.5;
          }

          /* Preview */
          .bcg-preview-top {
            margin-bottom: 16px;
            flex-wrap: wrap;
          }

          .bcg-preview-top h3 {
            font-size: 20px;
          }

          .bcg-preview-tools {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 12px;
          }

          .bcg-status {
            color: var(--bcg-muted);
            font-size: 12px;
            font-weight: 700;
          }

          .bcg-status.is-ready {
            color: var(--bcg-ok);
          }

          .bcg-stage {
            padding: 22px 16px;
            border-radius: 14px;
            background: #e9ecf1;
          }

          .bcg-sheet {
            position: relative;
            display: flex;
            min-height: 210px;
            align-items: center;
            justify-content: center;
            overflow: auto;
            padding: 8px;
            border-radius: 4px;
            background: #fff;
            box-shadow: 0 1px 2px rgba(27, 35, 48, 0.12),
              0 12px 28px rgba(27, 35, 48, 0.1);
          }

          .bcg-sheet.is-transparent {
            background-color: #fff;
            background-image: linear-gradient(45deg, #eceff3 25%, transparent 25%),
              linear-gradient(-45deg, #eceff3 25%, transparent 25%),
              linear-gradient(45deg, transparent 75%, #eceff3 75%),
              linear-gradient(-45deg, transparent 75%, #eceff3 75%);
            background-position: 0 0, 0 8px, 8px -8px, -8px 0;
            background-size: 16px 16px;
          }

          .bcg-canvas {
            display: block;
            margin: auto;
          }

          .bcg-canvas.is-fit {
            max-width: 100%;
            height: auto;
          }

          .bcg-scan {
            position: absolute;
            top: 0;
            bottom: 0;
            left: 0;
            width: 2px;
            background: #e5391a;
            box-shadow: 0 0 12px 2px rgba(229, 57, 26, 0.55);
            opacity: 0;
            pointer-events: none;
            animation: bcg-sweep 0.9s ease-out 1;
          }

          @keyframes bcg-sweep {
            0% {
              left: 0;
              opacity: 1;
            }
            90% {
              opacity: 1;
            }
            100% {
              left: calc(100% - 2px);
              opacity: 0;
            }
          }

          .bcg-empty-preview {
            display: flex;
            min-height: 170px;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 6px;
            text-align: center;
          }

          .bcg-empty-preview strong {
            color: var(--bcg-text);
            font-size: 14px;
          }

          .bcg-empty-preview span {
            max-width: 260px;
            color: var(--bcg-muted);
            font-size: 12.5px;
            line-height: 1.5;
          }

          .bcg-stats {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 12px;
            margin: 18px 0 0;
            padding: 14px 0;
            border-top: 1px solid var(--bcg-line);
            border-bottom: 1px solid var(--bcg-line);
          }

          .bcg-stats div {
            min-width: 0;
          }

          .bcg-stats dt {
            margin-bottom: 4px;
            color: var(--bcg-muted);
            font-size: 12px;
          }

          .bcg-stats dd {
            margin: 0;
            color: var(--bcg-ink);
            font-size: 13px;
            font-weight: 700;
            overflow-wrap: anywhere;
          }

          .bcg-encoded {
            display: -webkit-box;
            overflow: hidden;
            -webkit-box-orient: vertical;
            -webkit-line-clamp: 2;
            word-break: break-all;
          }

          .bcg-warnings {
            display: grid;
            gap: 8px;
            margin: 14px 0 0;
            padding: 0;
            list-style: none;
          }

          .bcg-warnings li {
            padding: 9px 12px;
            border-left: 3px solid #d98a0b;
            border-radius: 4px 10px 10px 4px;
            background: #fff8e8;
            color: #7a4b00;
            font-size: 12.5px;
            line-height: 1.5;
          }

          /* Export */
          .bcg-export-head {
            margin: 20px 0 12px;
          }

          .bcg-export-head h4 {
            margin: 0;
            font-size: 15px;
            font-weight: 800;
          }

          .bcg-export-size {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            color: var(--bcg-muted);
            font-size: 12.5px;
            font-weight: 650;
          }

          .bcg-export-size select {
            min-height: 34px;
            padding: 0 8px;
            border: 1px solid #d8dde5;
            border-radius: 8px;
            background: #fff;
            color: var(--bcg-ink);
            font: inherit;
            font-size: 13px;
          }

          .bcg-download-grid {
            display: grid;
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 10px;
          }

          .bcg-download-button {
            display: flex;
            min-width: 0;
            min-height: 66px;
            align-items: center;
            gap: 12px;
            padding: 10px 12px;
            border: 1px solid #d8dde5;
            border-radius: 12px;
            background: #fff;
            text-align: left;
            cursor: pointer;
            transition: border-color 0.15s, background 0.15s;
          }

          .bcg-download-button:hover:not(:disabled) {
            border-color: var(--bcg-brand);
            background: #fffaf7;
          }

          .bcg-download-button:disabled,
          .bcg-secondary-actions button:disabled {
            opacity: 0.45;
            cursor: not-allowed;
          }

          .bcg-file-icon {
            display: grid;
            flex: 0 0 40px;
            width: 40px;
            height: 40px;
            place-items: center;
            border-radius: 9px;
            background: var(--bcg-brand-tint);
            color: var(--bcg-brand-dark);
            font-size: 11px;
            font-weight: 900;
          }

          .bcg-download-copy {
            display: block;
            min-width: 0;
          }

          .bcg-download-copy strong,
          .bcg-download-copy small {
            display: block;
          }

          .bcg-download-copy strong {
            color: var(--bcg-ink);
            font-size: 13px;
          }

          .bcg-download-copy small {
            margin-top: 3px;
            color: var(--bcg-muted);
            font-size: 11.5px;
            line-height: 1.35;
          }

          .bcg-secondary-actions {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
            margin-top: 10px;
          }

          .bcg-secondary-actions button {
            flex: 1 1 110px;
            min-height: 38px;
            border: 1px solid var(--bcg-line);
            border-radius: 9px;
            background: var(--bcg-soft);
            color: var(--bcg-text);
            font-size: 12.5px;
            font-weight: 700;
            cursor: pointer;
          }

          .bcg-secondary-actions button:hover:not(:disabled) {
            border-color: #f0a283;
            background: #fff;
          }

          .bcg-privacy {
            margin: 16px 0 0;
            padding-top: 14px;
            border-top: 1px solid var(--bcg-line);
            color: var(--bcg-muted);
            font-size: 12px;
            line-height: 1.6;
          }

          /* History */
          .bcg-history {
            margin-top: 20px;
            padding: 22px;
            border-radius: 18px;
          }

          .bcg-history-heading {
            margin-bottom: 14px;
          }

          .bcg-history-list {
            display: grid;
            grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
            gap: 10px;
            margin: 0;
            padding: 0;
            list-style: none;
          }

          .bcg-history-row {
            position: relative;
            min-width: 0;
          }

          .bcg-history-item {
            display: flex;
            width: 100%;
            min-width: 0;
            align-items: center;
            gap: 12px;
            padding: 11px 38px 11px 11px;
            border: 1px solid var(--bcg-line);
            border-radius: 11px;
            background: #fff;
            text-align: left;
            cursor: pointer;
            transition: border-color 0.15s, background 0.15s;
          }

          .bcg-history-item:hover {
            border-color: #f0a283;
            background: #fffaf7;
          }

          .bcg-history-swatch {
            flex: 0 0 38px;
            width: 38px;
            height: 34px;
            padding: 6px 7px;
            border-radius: 7px;
          }

          .bcg-history-content {
            display: block;
            min-width: 0;
            flex: 1;
          }

          .bcg-history-content strong,
          .bcg-history-content small {
            display: block;
          }

          .bcg-history-content strong {
            overflow: hidden;
            color: var(--bcg-ink);
            font-size: 13px;
            text-overflow: ellipsis;
            white-space: nowrap;
          }

          .bcg-history-content small {
            margin-top: 3px;
            color: var(--bcg-muted);
            font-size: 11.5px;
          }

          .bcg-restore {
            position: absolute;
            right: 38px;
            top: 8px;
            color: var(--bcg-brand-dark);
            font-size: 11px;
            font-weight: 700;
            opacity: 0;
            transition: opacity 0.15s;
          }

          .bcg-history-item:hover .bcg-restore,
          .bcg-history-item:focus-visible .bcg-restore {
            opacity: 1;
          }

          .bcg-remove {
            position: absolute;
            top: 50%;
            right: 8px;
            width: 26px;
            height: 26px;
            transform: translateY(-50%);
            border: 0;
            border-radius: 50%;
            background: transparent;
            color: var(--bcg-muted);
            font-size: 18px;
            line-height: 1;
            cursor: pointer;
          }

          .bcg-remove:hover {
            background: #fde8e4;
            color: #a1261b;
          }

          /* Toast */
          .bcg-toast {
            position: fixed;
            bottom: 24px;
            left: 50%;
            z-index: 50;
            max-width: calc(100vw - 32px);
            padding: 11px 18px;
            transform: translateX(-50%);
            border-radius: 11px;
            background: var(--bcg-ink);
            color: #fff;
            font-size: 13px;
            font-weight: 650;
            box-shadow: 0 10px 30px rgba(27, 35, 48, 0.28);
          }

          .bcg-toast.is-error {
            background: #a1261b;
          }

          /* Responsive */
          @media (max-width: 960px) {
            .bcg-workspace {
              grid-template-columns: minmax(0, 1fr);
            }

            .bcg-preview-panel {
              position: static;
              order: -1;
            }
          }

          @media (max-width: 560px) {
            .bcg-hero {
              flex-direction: column;
              align-items: flex-start;
              gap: 14px;
              padding: 18px;
            }

            .bcg-editor {
              padding: 2px 16px 18px;
            }

            .bcg-preview-panel,
            .bcg-history {
              padding: 16px;
            }

            .bcg-stats {
              grid-template-columns: repeat(2, minmax(0, 1fr));
            }

            .bcg-download-grid {
              grid-template-columns: 1fr;
            }

            .bcg-input-actions {
              flex-direction: column;
              gap: 0;
            }

            .bcg-stage {
              padding: 14px 8px;
            }
          }

          @media (prefers-reduced-motion: reduce) {
            .bcg-scan {
              display: none;
            }

            .bcg-generate,
            .bcg-switch,
            .bcg-switch::after {
              transition: none;
            }
          }
        `}</style>
      </div>
    </ToolShell>
  );
}