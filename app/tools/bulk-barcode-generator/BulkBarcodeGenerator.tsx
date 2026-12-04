"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, KeyboardEvent } from "react";
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore -- bwip-js exports a CommonJS-style namespace
import bwipjsModule from "bwip-js";
import JSZip from "jszip";
import ToolShell from "../ToolShell";

/* -------------------------------------------------------------------------- */
/*  Types                                                                      */
/* -------------------------------------------------------------------------- */

type BwipOptions = {
  bcid: string;
  text: string;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  width?: number;
  height?: number;
  includetext?: boolean;
  textxalign?: "offleft" | "left" | "center" | "right" | "offright" | "justify";
  textsize?: number;
  textcolor?: string;
  barcolor?: string;
  backgroundcolor?: string;
  rotate?: "N" | "R" | "L" | "I";
  paddingwidth?: number;
  paddingheight?: number;
  [option: string]: string | number | boolean | undefined;
};

type BwipApi = {
  toCanvas: (
    canvas: HTMLCanvasElement | string,
    options: BwipOptions
  ) => HTMLCanvasElement;
  toSVG?: (options: BwipOptions) => string;
};

const bwipjs = bwipjsModule as unknown as BwipApi;

type BarcodeItem = {
  id: number;
  value: string;
  image?: string;
  width?: number;
  height?: number;
  error?: string;
};

type FormatId =
  | "code128"
  | "code39"
  | "code93"
  | "codabar"
  | "ean13"
  | "ean8"
  | "upca"
  | "itf14"
  | "qrcode"
  | "datamatrix"
  | "pdf417";

type Rotation = "N" | "R" | "L" | "I";
type OutputFormat = "png" | "svg" | "both";
type InputMode = "list" | "sequence";
type FilenameMode = "index" | "value";
type EcLevel = "L" | "M" | "Q" | "H";
type ResultFilter = "all" | "ready" | "failed";

type Settings = {
  format: FormatId;
  barColor: string;
  backgroundColor: string;
  textColor: string;
  transparent: boolean;
  scale: number;
  height: number;
  textSize: number;
  padding: number;
  rotation: Rotation;
  showText: boolean;
  ecLevel: EcLevel;
  outputFormat: OutputFormat;
  filenameMode: FilenameMode;
  dedupe: boolean;
};

type FormatDef = {
  id: FormatId;
  bcid: string;
  label: string;
  description: string;
  group: "Retail" | "Linear" | "2D";
  is2D: boolean;
  sample: string[];
  hint: string;
  transform?: (value: string) => string;
  validate: (value: string) => string | null;
};

type GenerationConfig = {
  settings: Settings;
};

/* -------------------------------------------------------------------------- */
/*  Constants                                                                  */
/* -------------------------------------------------------------------------- */

const MAX_BARCODES = 500;
const PAGE_SIZE = 24;
const STORAGE_KEY = "toolsab-bulk-barcode-settings-v2";

const DEFAULT_SETTINGS: Settings = {
  format: "code128",
  barColor: "#111827",
  backgroundColor: "#ffffff",
  textColor: "#111827",
  transparent: false,
  scale: 3,
  height: 15,
  textSize: 12,
  padding: 10,
  rotation: "N",
  showText: true,
  ecLevel: "M",
  outputFormat: "png",
  filenameMode: "index",
  dedupe: true,
};

const COLOR_PRESETS = [
  { name: "Classic", bar: "#111827", bg: "#ffffff", text: "#111827" },
  { name: "Black", bar: "#000000", bg: "#ffffff", text: "#000000" },
  { name: "Navy", bar: "#1e3a8a", bg: "#eff6ff", text: "#1e3a8a" },
  { name: "Forest", bar: "#14532d", bg: "#f0fdf4", text: "#14532d" },
  { name: "Inverted", bar: "#ffffff", bg: "#111827", text: "#ffffff" },
];

const ROTATIONS: { value: Rotation; label: string }[] = [
  { value: "N", label: "0°" },
  { value: "R", label: "90°" },
  { value: "I", label: "180°" },
  { value: "L", label: "270°" },
];

/* -------------------------------------------------------------------------- */
/*  Validation helpers                                                         */
/* -------------------------------------------------------------------------- */

function gs1Check(body: string) {
  let sum = 0;
  let weight = 3;
  for (let i = body.length - 1; i >= 0; i--) {
    sum += Number(body[i]) * weight;
    weight = weight === 3 ? 1 : 3;
  }
  return (10 - (sum % 10)) % 10;
}

function validateGS1(value: string, bodyLength: number, name: string) {
  if (!/^\d+$/.test(value)) return `${name} accepts digits only.`;
  if (value.length !== bodyLength && value.length !== bodyLength + 1) {
    return `${name} needs ${bodyLength} digits (or ${bodyLength + 1} with a check digit). Found ${value.length}.`;
  }
  if (value.length === bodyLength + 1) {
    const expected = gs1Check(value.slice(0, bodyLength));
    if (Number(value[bodyLength]) !== expected) {
      return `Check digit is wrong. Expected ${expected}, or remove the last digit to calculate it automatically.`;
    }
  }
  return null;
}

function validateLength(value: string, max: number) {
  return value.length > max ? `Value is too long (${value.length}/${max} characters).` : null;
}

const FORMATS: FormatDef[] = [
  {
    id: "code128",
    bcid: "code128",
    label: "Code 128",
    description: "Letters, numbers and symbols",
    group: "Linear",
    is2D: false,
    sample: ["PRODUCT-1001", "PRODUCT-1002", "PRODUCT-1003", "SKU/2024/0042"],
    hint: "Printable ASCII characters, up to 80 characters.",
    validate: (v) =>
      !/^[\x20-\x7E]+$/.test(v)
        ? "Code 128 supports printable ASCII characters only."
        : validateLength(v, 80),
  },
  {
    id: "code39",
    bcid: "code39",
    label: "Code 39",
    description: "Uppercase letters, digits, - . $ / + %",
    group: "Linear",
    is2D: false,
    sample: ["CODE39-001", "CODE39-002", "ASSET 7781", "LOT.2024"],
    hint: "Lowercase letters are converted to uppercase automatically.",
    transform: (v) => v.toUpperCase(),
    validate: (v) =>
      !/^[A-Z0-9 \-.$/+%]+$/.test(v)
        ? "Code 39 supports A–Z, 0–9, space and - . $ / + % only."
        : validateLength(v, 40),
  },
  {
    id: "code93",
    bcid: "code93",
    label: "Code 93",
    description: "Compact uppercase alphanumeric",
    group: "Linear",
    is2D: false,
    sample: ["CODE93-001", "CODE93-002", "BIN-A12"],
    hint: "Uppercase letters, digits, space and - . $ / + %.",
    transform: (v) => v.toUpperCase(),
    validate: (v) =>
      !/^[A-Z0-9 \-.$/+%]+$/.test(v)
        ? "Code 93 supports A–Z, 0–9, space and - . $ / + % only."
        : validateLength(v, 40),
  },
  {
    id: "codabar",
    bcid: "rationalizedCodabar",
    label: "Codabar",
    description: "Libraries, blood banks, logistics",
    group: "Linear",
    is2D: false,
    sample: ["A123456A", "B778899B", "C2024-01D"],
    hint: "Must start and end with A, B, C or D. Digits and - $ : / . + between.",
    transform: (v) => v.toUpperCase(),
    validate: (v) =>
      !/^[A-D][0-9\-$:/.+]+[A-D]$/.test(v)
        ? "Codabar must start and end with A–D with digits or - $ : / . + in between."
        : validateLength(v, 40),
  },
  {
    id: "ean13",
    bcid: "ean13",
    label: "EAN-13",
    description: "13-digit retail product codes",
    group: "Retail",
    is2D: false,
    sample: ["5901234123457", "4006381333931", "9780201379624"],
    hint: "Enter 12 digits (check digit added) or 13 digits (check digit verified).",
    validate: (v) => validateGS1(v, 12, "EAN-13"),
  },
  {
    id: "ean8",
    bcid: "ean8",
    label: "EAN-8",
    description: "8-digit compact retail codes",
    group: "Retail",
    is2D: false,
    sample: ["96385074", "55123457", "9638507"],
    hint: "Enter 7 digits (check digit added) or 8 digits (check digit verified).",
    validate: (v) => validateGS1(v, 7, "EAN-8"),
  },
  {
    id: "upca",
    bcid: "upca",
    label: "UPC-A",
    description: "12-digit retail product codes",
    group: "Retail",
    is2D: false,
    sample: ["036000291452", "012345678905", "01234567890"],
    hint: "Enter 11 digits (check digit added) or 12 digits (check digit verified).",
    validate: (v) => validateGS1(v, 11, "UPC-A"),
  },
  {
    id: "itf14",
    bcid: "itf14",
    label: "ITF-14",
    description: "14-digit shipping and carton codes",
    group: "Retail",
    is2D: false,
    sample: ["10012345678902", "00012345600012", "40012345678903"],
    hint: "Enter 13 digits (check digit added) or 14 digits (check digit verified).",
    validate: (v) => validateGS1(v, 13, "ITF-14"),
  },
  {
    id: "qrcode",
    bcid: "qrcode",
    label: "QR Code",
    description: "URLs, text, contact and payment data",
    group: "2D",
    is2D: true,
    sample: [
      "https://example.com/product/1001",
      "https://example.com/product/1002",
      "WIFI:T:WPA;S:OfficeNet;P:secret123;;",
    ],
    hint: "Any text up to 2,000 characters. Higher error correction makes the code denser.",
    validate: (v) => validateLength(v, 2000),
  },
  {
    id: "datamatrix",
    bcid: "datamatrix",
    label: "Data Matrix",
    description: "Small 2D marking for parts and labels",
    group: "2D",
    is2D: true,
    sample: ["PART-0001", "PART-0002", "PART-0003"],
    hint: "Any text up to 1,500 characters.",
    validate: (v) => validateLength(v, 1500),
  },
  {
    id: "pdf417",
    bcid: "pdf417",
    label: "PDF417",
    description: "Stacked 2D for IDs and tickets",
    group: "2D",
    is2D: true,
    sample: ["TICKET-100001", "TICKET-100002", "TICKET-100003"],
    hint: "Any text up to 1,000 characters.",
    validate: (v) => validateLength(v, 1000),
  },
];

const FORMAT_MAP = FORMATS.reduce(
  (acc, item) => ({ ...acc, [item.id]: item }),
  {} as Record<FormatId, FormatDef>
);

const FORMAT_GROUPS: FormatDef["group"][] = ["Retail", "Linear", "2D"];

/* -------------------------------------------------------------------------- */
/*  Utility helpers                                                            */
/* -------------------------------------------------------------------------- */

function hexWithoutHash(color: string) {
  return color.replace("#", "").toUpperCase();
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function luminance(hex: string) {
  const clean = hex.replace("#", "");
  const channels = [0, 2, 4].map((i) => {
    const c = parseInt(clean.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrastRatio(a: string, b: string) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function cleanError(err: unknown) {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const cleaned = raw
    .replace(/^bwip-?js:\s*/i, "")
    .replace(/^bwipp\.[A-Za-z0-9]+#\d+:\s*/, "")
    .trim();
  return cleaned || "This value could not be encoded in the selected format.";
}

function buildOptions(text: string, s: Settings, def: FormatDef): BwipOptions {
  const options: Record<string, unknown> = {
    bcid: def.bcid,
    text,
    scale: s.scale,
    includetext: s.showText,
    textxalign: "center",
    textsize: s.textSize,
    barcolor: hexWithoutHash(s.barColor),
    textcolor: hexWithoutHash(s.textColor),
    paddingwidth: s.padding,
    paddingheight: s.padding,
    rotate: s.rotation,
  };

  if (!s.transparent) options.backgroundcolor = hexWithoutHash(s.backgroundColor);
  if (!def.is2D) options.height = s.height;
  if (def.id === "qrcode") options.eclevel = s.ecLevel;

  return options as unknown as BwipOptions;
}

function renderPng(text: string, s: Settings, def: FormatDef) {
  const canvas = document.createElement("canvas");
  bwipjs.toCanvas(canvas, buildOptions(text, s, def));
  return {
    image: canvas.toDataURL("image/png"),
    width: canvas.width,
    height: canvas.height,
  };
}

function renderSvg(text: string, s: Settings, def: FormatDef): string {
  const toSvg = (bwipjs as unknown as {
    toSVG?: (opts: BwipOptions) => string;
  }).toSVG;
  if (typeof toSvg !== "function") {
    throw new Error("SVG export is not available in this version of bwip-js.");
  }
  return toSvg(buildOptions(text, s, def));
}

function sanitizeFileName(value: string) {
  const cleaned = value
    .replace(/[^a-zA-Z0-9\-_.]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  return cleaned || "barcode";
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function csvCell(value: string | number) {
  const text = String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function firstCell(line: string, separator: string) {
  const quoted = line.match(/^"((?:[^"]|"")*)"/);
  if (quoted) return quoted[1].replace(/""/g, '"');
  return line.split(separator)[0];
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function downloadHref(href: string, filename: string) {
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                  */
/* -------------------------------------------------------------------------- */

export default function BulkBarcodeGenerator() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [hydrated, setHydrated] = useState(false);

  const [mode, setMode] = useState<InputMode>("list");
  const [input, setInput] = useState("");
  const [seq, setSeq] = useState({
    prefix: "PRODUCT-",
    start: 1001,
    count: 20,
    pad: 4,
    suffix: "",
  });
  const [dragging, setDragging] = useState(false);

  const [items, setItems] = useState<BarcodeItem[]>([]);
  const [generatedKey, setGeneratedKey] = useState("");
  const [genConfig, setGenConfig] = useState<GenerationConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [filter, setFilter] = useState<ResultFilter>("all");
  const [query, setQuery] = useState("");
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [activeId, setActiveId] = useState<number | null>(null);

  const [preview, setPreview] = useState<{ image: string; value: string; isSample: boolean } | null>(null);
  const [previewError, setPreviewError] = useState("");

  const cancelRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const def = FORMAT_MAP[settings.format];

  const update = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  /* ---------------------------- Persistence ------------------------------ */

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<Settings>;
        const merged = { ...DEFAULT_SETTINGS, ...parsed };
        if (!FORMAT_MAP[merged.format]) merged.format = DEFAULT_SETTINGS.format;
        setSettings(merged);
      }
    } catch {
      /* storage unavailable or corrupted - use defaults */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  }, [settings, hydrated]);

  /* ------------------------------ Values --------------------------------- */

  const rawValues = useMemo(() => {
    if (mode === "sequence") {
      const count = clamp(Math.floor(seq.count) || 0, 0, MAX_BARCODES);
      const start = Math.max(0, Math.floor(seq.start) || 0);
      const pad = clamp(Math.floor(seq.pad) || 0, 0, 20);
      return Array.from(
        { length: count },
        (_, i) => `${seq.prefix}${String(start + i).padStart(pad, "0")}${seq.suffix}`
      );
    }
    return input
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  }, [mode, input, seq]);

  const { values, duplicates } = useMemo(() => {
    const normalized = def.transform ? rawValues.map(def.transform) : rawValues;
    if (!settings.dedupe) return { values: normalized, duplicates: 0 };
    const seen = new Set<string>();
    const unique: string[] = [];
    for (const value of normalized) {
      if (!seen.has(value)) {
        seen.add(value);
        unique.push(value);
      }
    }
    return { values: unique, duplicates: normalized.length - unique.length };
  }, [rawValues, def, settings.dedupe]);

  const invalidValues = useMemo(
    () => values.filter((value) => def.validate(value) !== null),
    [values, def]
  );

  const overLimit = values.length > MAX_BARCODES;

  const currentKey = useMemo(() => JSON.stringify([settings, values]), [settings, values]);
  const isStale = items.length > 0 && !loading && generatedKey !== currentKey;

  const contrast = settings.transparent ? 21 : contrastRatio(settings.barColor, settings.backgroundColor);
  const lightOnDark =
    !settings.transparent && luminance(settings.barColor) > luminance(settings.backgroundColor);

  /* --------------------------- Results helpers --------------------------- */

  const successfulItems = useMemo(() => items.filter((item) => item.image), [items]);
  const failedItems = useMemo(() => items.filter((item) => item.error), [items]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((item) => {
      if (filter === "ready" && !item.image) return false;
      if (filter === "failed" && !item.error) return false;
      if (q && !item.value.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, filter, query]);

  const visibleItems = filteredItems.slice(0, visibleCount);

  const fileNames = useMemo(() => {
    const used = new Map<string, number>();
    const map = new Map<number, string>();
    items.forEach((item) => {
      let base =
        genConfig?.settings.filenameMode === "value"
          ? sanitizeFileName(item.value)
          : `barcode-${String(item.id).padStart(3, "0")}`;
      const count = used.get(base) ?? 0;
      used.set(base, count + 1);
      if (count > 0) base = `${base}-${count + 1}`;
      map.set(item.id, base);
    });
    return map;
  }, [items, genConfig]);

  const activeItem = activeId === null ? null : items.find((item) => item.id === activeId) ?? null;
  const navigableItems = useMemo(() => filteredItems.filter((item) => item.image), [filteredItems]);

  /* ----------------------------- Live preview ---------------------------- */

  useEffect(() => {
    const firstValid = values.find((value) => def.validate(value) === null);
    const sample = firstValid ?? def.sample[0];

    const timer = window.setTimeout(() => {
      try {
        const rendered = renderPng(sample, settings, def);
        setPreview({ image: rendered.image, value: sample, isSample: !firstValid });
        setPreviewError("");
      } catch (err) {
        setPreview(null);
        setPreviewError(cleanError(err));
      }
    }, 200);

    return () => window.clearTimeout(timer);
  }, [settings, def, values]);

  /* --------------------------- Lightbox keyboard ------------------------- */

  useEffect(() => {
    if (activeId === null) return;

    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        setActiveId(null);
        return;
      }
      if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        const index = navigableItems.findIndex((item) => item.id === activeId);
        if (index === -1) return;
        const next =
          event.key === "ArrowRight"
            ? navigableItems[(index + 1) % navigableItems.length]
            : navigableItems[(index - 1 + navigableItems.length) % navigableItems.length];
        if (next) setActiveId(next.id);
      }
    };

    window.addEventListener("keydown", onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [activeId, navigableItems]);

  /* ------------------------------ Generation ----------------------------- */

  const generateBarcodes = async () => {
    if (loading) return;
    setError("");
    setSuccess("");

    if (values.length === 0) {
      setError("Add at least one value to generate barcodes.");
      return;
    }

    if (values.length > MAX_BARCODES) {
      setError(
        `This batch has ${values.length} entries. Reduce it to ${MAX_BARCODES} or fewer and try again.`
      );
      return;
    }

    const snapshot: Settings = { ...settings };
    const snapshotDef = FORMAT_MAP[snapshot.format];
    const snapshotKey = currentKey;

    cancelRef.current = false;
    setLoading(true);
    setProgress(0);
    setItems([]);
    setFilter("all");
    setQuery("");
    setVisibleCount(PAGE_SIZE);

    const results: BarcodeItem[] = [];
    let cancelled = false;

    try {
      for (let index = 0; index < values.length; index++) {
        if (cancelRef.current) {
          cancelled = true;
          break;
        }

        const value = values[index];
        const validationError = snapshotDef.validate(value);

        if (validationError) {
          results.push({ id: index + 1, value, error: validationError });
        } else {
          try {
            const rendered = renderPng(value, snapshot, snapshotDef);
            results.push({ id: index + 1, value, ...rendered });
          } catch (err) {
            results.push({ id: index + 1, value, error: cleanError(err) });
          }
        }

        if (index % 4 === 3) {
          setProgress(Math.round(((index + 1) / values.length) * 100));
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }

      setItems(results);
      setGenConfig({ settings: snapshot });
      setGeneratedKey(snapshotKey);
      setProgress(100);

      const okCount = results.filter((item) => item.image).length;
      const failCount = results.length - okCount;

      if (cancelled) {
        setSuccess(`Stopped after ${results.length} of ${values.length} entries. ${okCount} generated.`);
      } else if (failCount === 0) {
        setSuccess(`${okCount} barcode${okCount === 1 ? "" : "s"} generated successfully.`);
      } else {
        setSuccess(`${okCount} generated. ${failCount} failed. See the details in the results below.`);
      }
    } catch {
      setError("Something went wrong while generating the barcodes. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const stopGeneration = () => {
    cancelRef.current = true;
  };

  /* ------------------------------ Downloads ------------------------------ */

  const getConfig = () => {
    const cfg = genConfig?.settings ?? settings;
    return { cfg, cfgDef: FORMAT_MAP[cfg.format] };
  };

  const downloadSingle = (item: BarcodeItem, type: "png" | "svg") => {
    if (!item.image) return;
    const name = fileNames.get(item.id) ?? `barcode-${item.id}`;

    if (type === "png") {
      downloadHref(item.image, `${name}.png`);
      return;
    }

    try {
      const { cfg, cfgDef } = getConfig();
      const svg = renderSvg(item.value, cfg, cfgDef);
      downloadBlob(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }), `${name}.svg`);
    } catch (err) {
      setError(cleanError(err));
    }
  };

  const downloadAll = async () => {
    if (successfulItems.length === 0) return;
    setError("");

    try {
      const { cfg, cfgDef } = getConfig();
      const wantPng = cfg.outputFormat === "png" || cfg.outputFormat === "both";
      const wantSvg = cfg.outputFormat === "svg" || cfg.outputFormat === "both";
      const zip = new JSZip();
      const both = wantPng && wantSvg;

      successfulItems.forEach((item) => {
        const name = fileNames.get(item.id) ?? `barcode-${item.id}`;
        if (wantPng) {
          zip.file(`${both ? "png/" : ""}${name}.png`, item.image!.split(",")[1], { base64: true });
        }
        if (wantSvg) {
          zip.file(`${both ? "svg/" : ""}${name}.svg`, renderSvg(item.value, cfg, cfgDef));
        }
      });

      const manifest = [
        ["index", "value", "status", "file", "error"].join(","),
        ...items.map((item) =>
          [
            item.id,
            csvCell(item.value),
            item.image ? "ok" : "failed",
            item.image ? csvCell(fileNames.get(item.id) ?? "") : "",
            csvCell(item.error ?? ""),
          ].join(",")
        ),
      ].join("\n");
      zip.file("manifest.csv", manifest);

      const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
      downloadBlob(blob, `toolsab-barcodes-${cfgDef.id}.zip`);
      setSuccess(`ZIP downloaded with ${successfulItems.length} barcode${successfulItems.length === 1 ? "" : "s"}.`);
    } catch (err) {
      setError(
        err instanceof Error && err.message.includes("SVG")
          ? err.message
          : "Could not create the ZIP file. Please try again."
      );
    }
  };

  const downloadFailedCsv = () => {
    if (failedItems.length === 0) return;
    const csv = [
      "index,value,error",
      ...failedItems.map((item) => [item.id, csvCell(item.value), csvCell(item.error ?? "")].join(",")),
    ].join("\n");
    downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), "failed-barcodes.csv");
  };

  const copyText = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setSuccess(message);
    } catch {
      setError("Could not copy to the clipboard. Your browser may have blocked it.");
    }
  };

  const printSheet = () => {
    if (successfulItems.length === 0) return;
    const popup = window.open("", "_blank");
    if (!popup) {
      setError("Your browser blocked the print window. Allow pop-ups for this site and try again.");
      return;
    }

    const cards = successfulItems
      .map(
        (item) =>
          `<div class="c"><img src="${item.image}" alt="" /><p>${escapeHtml(item.value)}</p></div>`
      )
      .join("");

    popup.document.open();
    popup.document.write(
      `<!doctype html><html><head><meta charset="utf-8"><title>Barcode sheet</title><style>
        body{font-family:Arial,sans-serif;margin:24px;color:#111}
        h1{font-size:15px;margin:0 0 16px;font-weight:600}
        .g{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
        .c{border:1px solid #ddd;padding:10px;text-align:center;break-inside:avoid}
        .c img{max-width:100%;height:auto}
        .c p{margin:6px 0 0;font-size:11px;word-break:break-all;color:#444}
        @media print{body{margin:10mm}}
      </style></head><body><h1>Barcode sheet - ${successfulItems.length} codes</h1><div class="g">${cards}</div></body></html>`
    );
    popup.document.close();
    popup.focus();
    window.setTimeout(() => popup.print(), 500);
  };

  /* ------------------------------ Input tools ---------------------------- */

  const importFile = async (file: File) => {
    setError("");
    setSuccess("");

    if (file.size > 2 * 1024 * 1024) {
      setError("That file is larger than 2 MB. Split it into smaller files and try again.");
      return;
    }

    try {
      const text = (await file.text()).replace(/^\uFEFF/, "");
      const lower = file.name.toLowerCase();
      const separator = lower.endsWith(".tsv") ? "\t" : ",";
      const isTable = lower.endsWith(".csv") || lower.endsWith(".tsv");

      const lines = text
        .split(/\r?\n/)
        .map((line) => (isTable ? firstCell(line.trim(), separator) : line.trim()))
        .map((line) => line.trim())
        .filter(Boolean);

      if (lines.length === 0) {
        setError("No values were found in that file.");
        return;
      }

      setMode("list");
      setInput((prev) => (prev.trim() ? `${prev.replace(/\s+$/, "")}\n` : "") + lines.join("\n"));
      setSuccess(
        `Imported ${lines.length} value${lines.length === 1 ? "" : "s"} from ${file.name}${
          isTable ? " (first column)" : ""
        }.`
      );
    } catch {
      setError("Could not read that file. Make sure it is a plain text or CSV file.");
    }
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) void importFile(file);
    event.target.value = "";
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void importFile(file);
  };

  const onTextareaKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void generateBarcodes();
    }
  };

  const removeInvalid = () => {
    const invalid = new Set(invalidValues);
    setMode("list");
    setInput(values.filter((value) => !invalid.has(value)).join("\n"));
    setSuccess(`Removed ${invalidValues.length} invalid value${invalidValues.length === 1 ? "" : "s"}.`);
  };

  const retryFailedOnly = () => {
    setMode("list");
    setInput(failedItems.map((item) => item.value).join("\n"));
    setSuccess("Failed values were moved into the input so you can fix and regenerate them.");
  };

  const reset = () => {
    cancelRef.current = true;
    setSettings(DEFAULT_SETTINGS);
    setMode("list");
    setInput("");
    setSeq({ prefix: "PRODUCT-", start: 1001, count: 20, pad: 4, suffix: "" });
    setItems([]);
    setGeneratedKey("");
    setGenConfig(null);
    setLoading(false);
    setProgress(0);
    setError("");
    setSuccess("");
    setFilter("all");
    setQuery("");
    setVisibleCount(PAGE_SIZE);
    setActiveId(null);
  };

  const svgAvailable =
    typeof (bwipjs as unknown as { toSVG?: unknown }).toSVG === "function";

  /* ------------------------------- Render -------------------------------- */

  return (
    <ToolShell title="Bulk Barcode Generator" onReset={reset} wide>
      <div className="bulk-barcode">
        <header className="bb-intro">
          <div>
            <h2>Generate barcodes in bulk</h2>
            <p>
              Paste a list, import a file or build a number sequence. Every barcode is created in
              your browser, so your data never leaves your device.
            </p>
          </div>
          <ul className="bb-intro-points">
            <li>11 formats</li>
            <li>PNG and SVG</li>
            <li>Up to {MAX_BARCODES} per batch</li>
          </ul>
        </header>

        <div className="bb-layout">
          {/* ------------------------------ Left ------------------------------ */}
          <div className="bb-main">
            {/* Step 1: data */}
            <section className="bb-panel">
              <div className="bb-heading">
                <span className="bb-step">1</span>
                <div>
                  <h3>Add your data</h3>
                  <p>Each value becomes its own barcode.</p>
                </div>
              </div>

              <div className="bb-segment" role="tablist" aria-label="Input method">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "list"}
                  className={mode === "list" ? "is-active" : ""}
                  onClick={() => setMode("list")}
                >
                  Paste or import list
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "sequence"}
                  className={mode === "sequence" ? "is-active" : ""}
                  onClick={() => setMode("sequence")}
                >
                  Number sequence
                </button>
              </div>

              {mode === "list" ? (
                <div className="bb-field">
                  <div className="bb-label-row">
                    <label htmlFor="bb-input">Values to encode</label>
                    <span className={overLimit ? "is-over" : ""}>
                      {values.length}/{MAX_BARCODES} entries
                    </span>
                  </div>

                  <div
                    className={`bb-drop ${dragging ? "is-dragging" : ""}`}
                    onDragOver={(event) => {
                      event.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={onDrop}
                  >
                    <textarea
                      id="bb-input"
                      value={input}
                      onChange={(event) => {
                        setInput(event.target.value);
                        setError("");
                        setSuccess("");
                      }}
                      onKeyDown={onTextareaKeyDown}
                      placeholder={def.sample.join("\n")}
                      rows={9}
                      spellCheck={false}
                    />
                    {dragging && <div className="bb-drop-hint">Drop a .txt or .csv file to import</div>}
                  </div>

                  <div className="bb-tools">
                    <button type="button" onClick={() => fileInputRef.current?.click()}>
                      Import .txt / .csv
                    </button>
                    <button type="button" onClick={() => setInput(def.sample.join("\n"))}>
                      Load {def.label} samples
                    </button>
                    <button type="button" onClick={() => setInput("")} disabled={!input}>
                      Clear
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".txt,.csv,.tsv,text/plain,text/csv"
                      onChange={onFileChange}
                      hidden
                    />
                  </div>

                  <small>
                    One value per line. Empty lines are ignored. Press Ctrl or Cmd + Enter to
                    generate. CSV files use the first column.
                  </small>
                </div>
              ) : (
                <div className="bb-seq">
                  <div className="bb-seq-grid">
                    <div className="bb-field">
                      <label htmlFor="bb-prefix">Prefix</label>
                      <input
                        id="bb-prefix"
                        type="text"
                        value={seq.prefix}
                        onChange={(e) => setSeq((p) => ({ ...p, prefix: e.target.value }))}
                      />
                    </div>
                    <div className="bb-field">
                      <label htmlFor="bb-suffix">Suffix</label>
                      <input
                        id="bb-suffix"
                        type="text"
                        value={seq.suffix}
                        onChange={(e) => setSeq((p) => ({ ...p, suffix: e.target.value }))}
                      />
                    </div>
                    <div className="bb-field">
                      <label htmlFor="bb-start">Start number</label>
                      <input
                        id="bb-start"
                        type="number"
                        min={0}
                        value={seq.start}
                        onChange={(e) => setSeq((p) => ({ ...p, start: Number(e.target.value) }))}
                      />
                    </div>
                    <div className="bb-field">
                      <label htmlFor="bb-count">How many</label>
                      <input
                        id="bb-count"
                        type="number"
                        min={1}
                        max={MAX_BARCODES}
                        value={seq.count}
                        onChange={(e) => setSeq((p) => ({ ...p, count: Number(e.target.value) }))}
                      />
                    </div>
                    <div className="bb-field">
                      <label htmlFor="bb-pad">Zero padding (digits)</label>
                      <input
                        id="bb-pad"
                        type="number"
                        min={0}
                        max={20}
                        value={seq.pad}
                        onChange={(e) => setSeq((p) => ({ ...p, pad: Number(e.target.value) }))}
                      />
                    </div>
                  </div>

                  <div className="bb-seq-preview">
                    <span>Preview</span>
                    <code>
                      {rawValues.slice(0, 3).join(", ")}
                      {rawValues.length > 3 ? ` … ${rawValues[rawValues.length - 1]}` : ""}
                    </code>
                    <strong className={overLimit ? "is-over" : ""}>{values.length} entries</strong>
                  </div>
                </div>
              )}

              <label className="bb-check">
                <input
                  type="checkbox"
                  checked={settings.dedupe}
                  onChange={(e) => update("dedupe", e.target.checked)}
                />
                <span>
                  <strong>Skip duplicate values</strong>
                  <small>
                    {settings.dedupe && duplicates > 0
                      ? `${duplicates} duplicate${duplicates === 1 ? "" : "s"} will be skipped.`
                      : "Keeps only the first copy of each value."}
                  </small>
                </span>
              </label>

              {invalidValues.length > 0 && (
                <div className="bb-alert bb-alert-warn" role="status">
                  <div>
                    <strong>
                      {invalidValues.length} value{invalidValues.length === 1 ? "" : "s"} won&apos;t work
                      with {def.label}
                    </strong>
                    <p>
                      Example: <code>{invalidValues[0]}</code> — {def.validate(invalidValues[0])}
                    </p>
                  </div>
                  <button type="button" onClick={removeInvalid}>
                    Remove invalid
                  </button>
                </div>
              )}
            </section>

            {/* Step 2: format */}
            <section className="bb-panel">
              <div className="bb-heading">
                <span className="bb-step">2</span>
                <div>
                  <h3>Choose a format</h3>
                  <p>Pick the symbology your scanner or printer expects.</p>
                </div>
              </div>

              <div className="bb-field">
                <label htmlFor="bb-format">Barcode type</label>
                <select
                  id="bb-format"
                  value={settings.format}
                  onChange={(event) => update("format", event.target.value as FormatId)}
                >
                  {FORMAT_GROUPS.map((group) => (
                    <optgroup key={group} label={group === "2D" ? "2D codes" : group === "Retail" ? "Retail and shipping" : "Linear"}>
                      {FORMATS.filter((f) => f.group === group).map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label} — {f.description}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <small>{def.hint}</small>
              </div>

              {settings.format === "qrcode" && (
                <div className="bb-field">
                  <span className="bb-fake-label">Error correction</span>
                  <div className="bb-segment bb-segment-small">
                    {(["L", "M", "Q", "H"] as EcLevel[]).map((level) => (
                      <button
                        key={level}
                        type="button"
                        className={settings.ecLevel === level ? "is-active" : ""}
                        onClick={() => update("ecLevel", level)}
                      >
                        {level}
                      </button>
                    ))}
                  </div>
                  <small>L ≈ 7%, M ≈ 15%, Q ≈ 25%, H ≈ 30% damage recovery.</small>
                </div>
              )}
            </section>

            {/* Step 3: appearance */}
            <section className="bb-panel">
              <div className="bb-heading">
                <span className="bb-step">3</span>
                <div>
                  <h3>Customize the look</h3>
                  <p>Settings apply to the whole batch and are remembered next time.</p>
                </div>
              </div>

              <div className="bb-presets">
                {COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    className="bb-preset"
                    onClick={() => {
                      setSettings((prev) => ({
                        ...prev,
                        barColor: preset.bar,
                        backgroundColor: preset.bg,
                        textColor: preset.text,
                        transparent: false,
                      }));
                    }}
                    title={`${preset.name} colors`}
                  >
                    <span className="bb-swatch" style={{ background: preset.bg, borderColor: preset.bar }}>
                      <i style={{ background: preset.bar }} />
                    </span>
                    {preset.name}
                  </button>
                ))}
              </div>

              <div className="bb-color-grid">
                <div className="bb-field">
                  <label htmlFor="bb-bar-color">Barcode</label>
                  <div className="bb-color-control">
                    <input
                      id="bb-bar-color"
                      type="color"
                      value={settings.barColor}
                      onChange={(event) => update("barColor", event.target.value)}
                    />
                    <span>{settings.barColor.toUpperCase()}</span>
                  </div>
                </div>

                <div className="bb-field">
                  <label htmlFor="bb-bg-color">Background</label>
                  <div className={`bb-color-control ${settings.transparent ? "is-disabled" : ""}`}>
                    <input
                      id="bb-bg-color"
                      type="color"
                      value={settings.backgroundColor}
                      disabled={settings.transparent}
                      onChange={(event) => update("backgroundColor", event.target.value)}
                    />
                    <span>{settings.transparent ? "TRANSPARENT" : settings.backgroundColor.toUpperCase()}</span>
                  </div>
                </div>

                <div className="bb-field">
                  <label htmlFor="bb-text-color">Text</label>
                  <div className="bb-color-control">
                    <input
                      id="bb-text-color"
                      type="color"
                      value={settings.textColor}
                      onChange={(event) => update("textColor", event.target.value)}
                    />
                    <span>{settings.textColor.toUpperCase()}</span>
                  </div>
                </div>
              </div>

              <label className="bb-check">
                <input
                  type="checkbox"
                  checked={settings.transparent}
                  onChange={(e) => update("transparent", e.target.checked)}
                />
                <span>
                  <strong>Transparent background</strong>
                  <small>Exports PNG and SVG without a background fill.</small>
                </span>
              </label>

              {!settings.transparent && (contrast < 3 || lightOnDark) && (
                <div className="bb-alert bb-alert-warn" role="status">
                  <div>
                    <strong>This color combination may not scan reliably</strong>
                    <p>
                      {contrast < 3
                        ? "Bars and background are too close in brightness. Use a darker barcode on a lighter background."
                        : "Light bars on a dark background are unreadable for many scanners. Test with your scanner before printing."}
                    </p>
                  </div>
                </div>
              )}

              <div className="bb-range-grid">
                <div className="bb-field">
                  <div className="bb-range-label">
                    <label htmlFor="bb-scale">Scale</label>
                    <strong>{settings.scale}x</strong>
                  </div>
                  <input
                    id="bb-scale"
                    className="bb-range"
                    type="range"
                    min="1"
                    max="8"
                    value={settings.scale}
                    onChange={(event) => update("scale", Number(event.target.value))}
                  />
                </div>

                {!def.is2D && (
                  <div className="bb-field">
                    <div className="bb-range-label">
                      <label htmlFor="bb-height">Bar height</label>
                      <strong>{settings.height} mm</strong>
                    </div>
                    <input
                      id="bb-height"
                      className="bb-range"
                      type="range"
                      min="8"
                      max="50"
                      value={settings.height}
                      onChange={(event) => update("height", Number(event.target.value))}
                    />
                  </div>
                )}

                <div className="bb-field">
                  <div className="bb-range-label">
                    <label htmlFor="bb-padding">Quiet zone</label>
                    <strong>{settings.padding} px</strong>
                  </div>
                  <input
                    id="bb-padding"
                    className="bb-range"
                    type="range"
                    min="0"
                    max="30"
                    value={settings.padding}
                    onChange={(event) => update("padding", Number(event.target.value))}
                  />
                </div>

                <div className="bb-field">
                  <div className="bb-range-label">
                    <label htmlFor="bb-textsize">Text size</label>
                    <strong>{settings.textSize} pt</strong>
                  </div>
                  <input
                    id="bb-textsize"
                    className="bb-range"
                    type="range"
                    min="6"
                    max="24"
                    value={settings.textSize}
                    disabled={!settings.showText}
                    onChange={(event) => update("textSize", Number(event.target.value))}
                  />
                </div>
              </div>

              <div className="bb-field">
                <span className="bb-fake-label">Rotation</span>
                <div className="bb-segment bb-segment-small">
                  {ROTATIONS.map((rotation) => (
                    <button
                      key={rotation.value}
                      type="button"
                      className={settings.rotation === rotation.value ? "is-active" : ""}
                      onClick={() => update("rotation", rotation.value)}
                    >
                      {rotation.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="bb-check">
                <input
                  type="checkbox"
                  checked={settings.showText}
                  onChange={(event) => update("showText", event.target.checked)}
                />
                <span>
                  <strong>Show value below barcode</strong>
                  <small>Prints the encoded text as a human-readable line.</small>
                </span>
              </label>
            </section>

            {/* Step 4: export */}
            <section className="bb-panel">
              <div className="bb-heading">
                <span className="bb-step">4</span>
                <div>
                  <h3>Export options</h3>
                  <p>Controls what goes into the ZIP download.</p>
                </div>
              </div>

              <div className="bb-export-grid">
                <div className="bb-field">
                  <span className="bb-fake-label">File type</span>
                  <div className="bb-segment bb-segment-small">
                    {(
                      [
                        ["png", "PNG"],
                        ["svg", "SVG"],
                        ["both", "Both"],
                      ] as [OutputFormat, string][]
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        disabled={!svgAvailable && value !== "png"}
                        className={settings.outputFormat === value ? "is-active" : ""}
                        onClick={() => update("outputFormat", value)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {!svgAvailable && <small>SVG needs a newer bwip-js version.</small>}
                </div>

                <div className="bb-field">
                  <span className="bb-fake-label">File names</span>
                  <div className="bb-segment bb-segment-small">
                    <button
                      type="button"
                      className={settings.filenameMode === "index" ? "is-active" : ""}
                      onClick={() => update("filenameMode", "index")}
                    >
                      barcode-001
                    </button>
                    <button
                      type="button"
                      className={settings.filenameMode === "value" ? "is-active" : ""}
                      onClick={() => update("filenameMode", "value")}
                    >
                      Use value
                    </button>
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* ------------------------------ Right ----------------------------- */}
          <aside className="bb-side">
            <section className="bb-summary-panel">
              <div className="bb-summary-header">
                <h3>Live preview</h3>
                <span className="bb-count">{def.label}</span>
              </div>

              <div className={`bb-preview ${settings.transparent ? "is-checker" : ""}`}>
                {preview ? (
                  <img src={preview.image} alt={`Preview of ${preview.value}`} />
                ) : (
                  <p className="bb-preview-error">{previewError || "Preview unavailable."}</p>
                )}
              </div>
              {preview && (
                <p className="bb-preview-caption" title={preview.value}>
                  {preview.isSample ? "Sample: " : "First value: "}
                  {preview.value}
                </p>
              )}

              <div className="bb-stats">
                <div>
                  <strong>{values.length}</strong>
                  <span>To generate</span>
                </div>
                <div>
                  <strong>{successfulItems.length}</strong>
                  <span>Ready</span>
                </div>
                <div>
                  <strong className={failedItems.length ? "is-bad" : ""}>{failedItems.length}</strong>
                  <span>Failed</span>
                </div>
              </div>

              {loading ? (
                <>
                  <div className="bb-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
                    <span style={{ width: `${progress}%` }} />
                  </div>
                  <button type="button" className="bb-secondary" onClick={stopGeneration}>
                    Stop ({progress}%)
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="bb-generate"
                  onClick={() => void generateBarcodes()}
                  disabled={values.length === 0}
                >
                  {isStale ? "Regenerate barcodes" : "Generate barcodes"}
                </button>
              )}

              {error && (
                <div className="bb-message bb-error" role="alert">
                  {error}
                </div>
              )}

              {success && !error && (
                <div className="bb-message bb-success" role="status">
                  {success}
                </div>
              )}

              {isStale && (
                <div className="bb-message bb-warn" role="status">
                  Your data or settings changed after the last run. Regenerate to update the
                  results.
                </div>
              )}

              {successfulItems.length > 0 && (
                <div className="bb-actions">
                  <button type="button" className="bb-download-all" onClick={() => void downloadAll()}>
                    Download ZIP ({successfulItems.length})
                  </button>
                  <button type="button" className="bb-secondary" onClick={printSheet}>
                    Print sheet
                  </button>
                </div>
              )}

              {items.length === 0 && !loading && (
                <div className="bb-empty">
                  <strong>No barcodes yet</strong>
                  <p>Add values on the left, then select Generate barcodes.</p>
                </div>
              )}

              <div className="bb-note">
                <strong>Private by design</strong>
                <p>
                  Barcodes are rendered locally. Your values are never uploaded to a ToolsAB
                  server. Always test-scan a printed sample before large print runs.
                </p>
              </div>
            </section>
          </aside>
        </div>

        {/* ------------------------------ Results ------------------------------ */}
        {items.length > 0 && (
          <section className="bb-results">
            <div className="bb-results-header">
              <div>
                <h3>Generated barcodes</h3>
                <p>
                  {successfulItems.length} ready
                  {failedItems.length > 0 ? `, ${failedItems.length} failed` : ""}. Select a barcode
                  to enlarge it.
                </p>
              </div>
              <div className="bb-results-actions">
                {failedItems.length > 0 && (
                  <>
                    <button type="button" onClick={retryFailedOnly}>
                      Fix failed values
                    </button>
                    <button type="button" onClick={downloadFailedCsv}>
                      Failed list (CSV)
                    </button>
                  </>
                )}
                <button
                  type="button"
                  className="is-primary"
                  onClick={() => void downloadAll()}
                  disabled={successfulItems.length === 0}
                >
                  Download ZIP
                </button>
              </div>
            </div>

            <div className="bb-filter-row">
              <div className="bb-segment bb-segment-small">
                {(
                  [
                    ["all", `All (${items.length})`],
                    ["ready", `Ready (${successfulItems.length})`],
                    ["failed", `Failed (${failedItems.length})`],
                  ] as [ResultFilter, string][]
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={filter === value ? "is-active" : ""}
                    onClick={() => {
                      setFilter(value);
                      setVisibleCount(PAGE_SIZE);
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <input
                type="search"
                className="bb-search"
                placeholder="Search values"
                aria-label="Search generated values"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setVisibleCount(PAGE_SIZE);
                }}
              />
            </div>

            {filteredItems.length === 0 ? (
              <div className="bb-empty bb-empty-inline">
                <strong>Nothing matches</strong>
                <p>Try a different filter or search term.</p>
              </div>
            ) : (
              <div className="bb-grid">
                {visibleItems.map((item) => (
                  <article className="bb-card" key={item.id}>
                    <div className="bb-card-header">
                      <span>#{String(item.id).padStart(3, "0")}</span>
                      {item.image ? (
                        <span className="bb-ready">Ready</span>
                      ) : (
                        <span className="bb-failed">Failed</span>
                      )}
                    </div>

                    {item.image ? (
                      <>
                        <button
                          type="button"
                          className="bb-image-wrap"
                          onClick={() => setActiveId(item.id)}
                          aria-label={`Enlarge barcode for ${item.value}`}
                        >
                          <img src={item.image} alt={`Barcode for ${item.value}`} loading="lazy" />
                        </button>

                        <p className="bb-value" title={item.value}>
                          {item.value}
                        </p>

                        <div className="bb-card-actions">
                          <button type="button" onClick={() => downloadSingle(item, "png")}>
                            PNG
                          </button>
                          {svgAvailable && (
                            <button type="button" onClick={() => downloadSingle(item, "svg")}>
                              SVG
                            </button>
                          )}
                          <button type="button" onClick={() => void copyText(item.value, "Value copied.")}>
                            Copy
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="bb-item-error">
                        <strong>{item.value}</strong>
                        <p>{item.error}</p>
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}

            {filteredItems.length > visibleCount && (
              <button
                type="button"
                className="bb-more"
                onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
              >
                Show more ({filteredItems.length - visibleCount} remaining)
              </button>
            )}
          </section>
        )}

        {/* ------------------------------ Lightbox ----------------------------- */}
        {activeItem && activeItem.image && (
          <div
            className="bb-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Barcode ${activeItem.value}`}
            onClick={() => setActiveId(null)}
          >
            <div className="bb-modal-card" onClick={(event) => event.stopPropagation()}>
              <div className="bb-modal-head">
                <div>
                  <strong>#{String(activeItem.id).padStart(3, "0")}</strong>
                  <span>
                    {activeItem.width} × {activeItem.height} px
                  </span>
                </div>
                <button type="button" onClick={() => setActiveId(null)} aria-label="Close preview">
                  ✕
                </button>
              </div>

              <div className={`bb-modal-image ${genConfig?.settings.transparent ? "is-checker" : ""}`}>
                <img src={activeItem.image} alt={`Barcode for ${activeItem.value}`} />
              </div>

              <p className="bb-modal-value">{activeItem.value}</p>

              <div className="bb-modal-actions">
                <button type="button" onClick={() => downloadSingle(activeItem, "png")}>
                  Download PNG
                </button>
                {svgAvailable && (
                  <button type="button" onClick={() => downloadSingle(activeItem, "svg")}>
                    Download SVG
                  </button>
                )}
                <button type="button" onClick={() => void copyText(activeItem.value, "Value copied.")}>
                  Copy value
                </button>
              </div>
              <small>Use the left and right arrow keys to move between barcodes. Press Esc to close.</small>
            </div>
          </div>
        )}
      </div>

      <style jsx>{`
        .bulk-barcode {
          --accent: #ff5a1f;
          --accent-strong: #e94b13;
          --accent-soft: #fff0e9;
          --ink: #172033;
          --ink-2: #30394a;
          --muted: #687386;
          --line: #e8ebf0;
          --surface: #fff;
          --surface-2: #fafbfc;
          width: 100%;
          color: var(--ink);
        }

        .bulk-barcode button:focus-visible,
        .bulk-barcode input:focus-visible,
        .bulk-barcode select:focus-visible,
        .bulk-barcode textarea:focus-visible {
          outline: 3px solid rgba(255, 90, 31, 0.3);
          outline-offset: 2px;
        }

        /* Intro */
        .bb-intro {
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          gap: 20px;
          margin-bottom: 24px;
        }

        .bb-intro h2 {
          margin: 0 0 8px;
          font-size: clamp(24px, 3vw, 32px);
          font-weight: 800;
          letter-spacing: -0.8px;
        }

        .bb-intro p {
          max-width: 620px;
          margin: 0;
          color: var(--muted);
          font-size: 14px;
          line-height: 1.7;
        }

        .bb-intro-points {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin: 0;
          padding: 0;
          list-style: none;
        }

        .bb-intro-points li {
          padding: 6px 11px;
          border: 1px solid var(--line);
          border-radius: 20px;
          background: var(--surface);
          color: var(--ink-2);
          font-size: 12px;
          font-weight: 700;
          white-space: nowrap;
        }

        /* Layout */
        .bb-layout {
          display: grid;
          grid-template-columns: minmax(0, 1.2fr) minmax(300px, 0.8fr);
          gap: 20px;
          align-items: start;
        }

        .bb-main {
          display: flex;
          min-width: 0;
          flex-direction: column;
          gap: 18px;
        }

        .bb-side {
          position: sticky;
          top: 16px;
          min-width: 0;
        }

        .bb-panel,
        .bb-summary-panel,
        .bb-results {
          min-width: 0;
          padding: 22px;
          border: 1px solid var(--line);
          border-radius: 16px;
          background: var(--surface);
          box-shadow: 0 4px 24px rgba(20, 30, 50, 0.04);
        }

        .bb-heading {
          display: flex;
          align-items: flex-start;
          gap: 12px;
          margin-bottom: 18px;
        }

        .bb-step {
          display: grid;
          flex: 0 0 30px;
          width: 30px;
          height: 30px;
          place-items: center;
          border-radius: 50%;
          background: var(--accent);
          color: #fff;
          font-size: 13px;
          font-weight: 800;
        }

        .bb-heading h3,
        .bb-summary-header h3,
        .bb-results-header h3 {
          margin: 0;
          font-size: 17px;
          font-weight: 800;
          letter-spacing: -0.2px;
        }

        .bb-heading p,
        .bb-results-header p {
          margin: 4px 0 0;
          color: #7c8798;
          font-size: 12px;
          line-height: 1.5;
        }

        /* Fields */
        .bb-field {
          min-width: 0;
          margin-bottom: 16px;
        }

        .bb-field label,
        .bb-fake-label {
          display: block;
          margin-bottom: 7px;
          color: var(--ink-2);
          font-size: 12px;
          font-weight: 700;
        }

        .bb-label-row,
        .bb-range-label {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }

        .bb-label-row span,
        .bb-range-label strong {
          color: var(--accent-strong);
          font-size: 12px;
          font-weight: 800;
        }

        .bb-label-row span.is-over,
        .bb-seq-preview strong.is-over {
          color: #c62828;
        }

        .bb-field textarea,
        .bb-field select,
        .bb-field input[type="text"],
        .bb-field input[type="number"] {
          display: block;
          width: 100%;
          border: 1px solid #dfe4eb;
          border-radius: 10px;
          outline: none;
          background: #fff;
          color: var(--ink);
          font: inherit;
          font-size: 13px;
          transition: border-color 0.2s, box-shadow 0.2s;
        }

        .bb-field textarea {
          min-height: 190px;
          padding: 14px;
          resize: vertical;
          line-height: 1.7;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        }

        .bb-field select,
        .bb-field input[type="text"],
        .bb-field input[type="number"] {
          height: 44px;
          padding: 0 12px;
        }

        .bb-field textarea:focus,
        .bb-field select:focus,
        .bb-field input[type="text"]:focus,
        .bb-field input[type="number"]:focus {
          border-color: #ff8a5f;
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.12);
        }

        .bb-field > small,
        .bb-tools + small {
          display: block;
          margin-top: 8px;
          color: #8a93a1;
          font-size: 11px;
          line-height: 1.55;
        }

        .bb-drop {
          position: relative;
          border-radius: 10px;
        }

        .bb-drop.is-dragging textarea {
          border-color: var(--accent);
          background: #fffaf6;
        }

        .bb-drop-hint {
          position: absolute;
          inset: 0;
          display: grid;
          place-items: center;
          border: 2px dashed var(--accent);
          border-radius: 10px;
          background: rgba(255, 250, 246, 0.92);
          color: var(--accent-strong);
          font-size: 13px;
          font-weight: 700;
          pointer-events: none;
        }

        .bb-tools {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 10px;
        }

        .bb-tools button {
          min-height: 34px;
          padding: 0 12px;
          border: 1px solid #e0e5ec;
          border-radius: 8px;
          background: #fff;
          color: var(--ink-2);
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
          transition: border-color 0.15s, color 0.15s;
        }

        .bb-tools button:hover:not(:disabled) {
          border-color: #ff9a78;
          color: var(--accent-strong);
        }

        .bb-tools button:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        /* Segmented control */
        .bb-segment {
          display: inline-flex;
          max-width: 100%;
          flex-wrap: wrap;
          gap: 3px;
          margin-bottom: 16px;
          padding: 3px;
          border-radius: 11px;
          background: #f2f4f7;
        }

        .bb-segment button {
          min-height: 36px;
          padding: 0 14px;
          border: 0;
          border-radius: 8px;
          background: transparent;
          color: #5b6678;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.15s, color 0.15s, box-shadow 0.15s;
        }

        .bb-segment button:hover:not(:disabled):not(.is-active) {
          color: var(--ink);
        }

        .bb-segment button.is-active {
          background: #fff;
          color: var(--accent-strong);
          box-shadow: 0 1px 4px rgba(20, 30, 50, 0.12);
        }

        .bb-segment button:disabled {
          opacity: 0.4;
          cursor: not-allowed;
        }

        .bb-segment-small {
          margin-bottom: 0;
        }

        .bb-segment-small button {
          min-height: 32px;
          padding: 0 12px;
        }

        /* Sequence */
        .bb-seq-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 0 14px;
        }

        .bb-seq-preview {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 10px;
          margin-bottom: 16px;
          padding: 11px 13px;
          border: 1px solid #f1e4d8;
          border-radius: 10px;
          background: #fffaf6;
          font-size: 12px;
        }

        .bb-seq-preview span {
          color: #81502f;
          font-weight: 700;
        }

        .bb-seq-preview code {
          flex: 1 1 160px;
          min-width: 0;
          color: #5c4636;
          font-size: 11px;
          overflow-wrap: anywhere;
        }

        .bb-seq-preview strong {
          color: var(--accent-strong);
        }

        /* Checkbox rows */
        .bb-check {
          display: flex;
          align-items: flex-start;
          gap: 11px;
          margin: 4px 0 16px;
          cursor: pointer;
        }

        .bb-check input {
          flex: 0 0 18px;
          width: 18px;
          height: 18px;
          margin: 2px 0 0;
          accent-color: var(--accent);
          cursor: pointer;
        }

        .bb-check strong {
          display: block;
          color: var(--ink-2);
          font-size: 13px;
        }

        .bb-check small {
          display: block;
          margin-top: 3px;
          color: #8992a0;
          font-size: 11px;
          line-height: 1.5;
        }

        /* Alerts */
        .bb-alert {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          margin-bottom: 16px;
          padding: 12px 14px;
          border-radius: 10px;
        }

        .bb-alert-warn {
          border: 1px solid #f6dfb2;
          background: #fffaf0;
        }

        .bb-alert strong {
          color: #7a5200;
          font-size: 12px;
        }

        .bb-alert p {
          margin: 4px 0 0;
          color: #8a6a2b;
          font-size: 11px;
          line-height: 1.55;
        }

        .bb-alert code {
          padding: 1px 5px;
          border-radius: 4px;
          background: rgba(122, 82, 0, 0.08);
          font-size: 11px;
          overflow-wrap: anywhere;
        }

        .bb-alert button {
          flex: 0 0 auto;
          min-height: 34px;
          padding: 0 12px;
          border: 1px solid #e6c987;
          border-radius: 8px;
          background: #fff;
          color: #7a5200;
          font-size: 11px;
          font-weight: 800;
          cursor: pointer;
        }

        /* Colors */
        .bb-presets {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-bottom: 16px;
        }

        .bb-preset {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          min-height: 34px;
          padding: 0 12px 0 6px;
          border: 1px solid #e0e5ec;
          border-radius: 20px;
          background: #fff;
          color: var(--ink-2);
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
          transition: border-color 0.15s;
        }

        .bb-preset:hover {
          border-color: #ff9a78;
        }

        .bb-swatch {
          display: grid;
          width: 22px;
          height: 22px;
          place-items: center;
          border: 1.5px solid;
          border-radius: 50%;
        }

        .bb-swatch i {
          display: block;
          width: 8px;
          height: 8px;
          border-radius: 50%;
        }

        .bb-color-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
        }

        .bb-color-control {
          display: flex;
          height: 44px;
          align-items: center;
          gap: 9px;
          padding: 5px 10px;
          border: 1px solid #e0e5ec;
          border-radius: 10px;
        }

        .bb-color-control.is-disabled {
          opacity: 0.5;
        }

        .bb-color-control input {
          width: 30px;
          height: 30px;
          padding: 0;
          border: 0;
          background: transparent;
          cursor: pointer;
        }

        .bb-color-control input:disabled {
          cursor: not-allowed;
        }

        .bb-color-control span {
          color: #657084;
          font-size: 11px;
          font-weight: 700;
        }

        .bb-range-grid,
        .bb-export-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 0 22px;
        }

        .bb-field .bb-range {
          width: 100%;
          accent-color: var(--accent);
          cursor: pointer;
        }

        .bb-field .bb-range:disabled {
          opacity: 0.4;
          cursor: not-allowed;
        }

        /* Side panel */
        .bb-summary-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 14px;
        }

        .bb-count {
          padding: 5px 10px;
          border-radius: 20px;
          background: var(--accent-soft);
          color: var(--accent-strong);
          font-size: 11px;
          font-weight: 800;
          white-space: nowrap;
        }

        .bb-preview {
          display: grid;
          min-height: 150px;
          padding: 14px;
          place-items: center;
          overflow: hidden;
          border: 1px solid #edf0f4;
          border-radius: 12px;
          background: var(--surface-2);
        }

        .bb-preview.is-checker,
        .bb-modal-image.is-checker {
          background-color: #fff;
          background-image: linear-gradient(45deg, #e9ecf1 25%, transparent 25%),
            linear-gradient(-45deg, #e9ecf1 25%, transparent 25%),
            linear-gradient(45deg, transparent 75%, #e9ecf1 75%),
            linear-gradient(-45deg, transparent 75%, #e9ecf1 75%);
          background-position: 0 0, 0 8px, 8px -8px, -8px 0;
          background-size: 16px 16px;
        }

        .bb-preview img {
          display: block;
          max-width: 100%;
          max-height: 200px;
          height: auto;
          object-fit: contain;
        }

        .bb-preview-error {
          margin: 0;
          color: #bd392d;
          font-size: 12px;
          line-height: 1.5;
          text-align: center;
        }

        .bb-preview-caption {
          margin: 8px 0 0;
          overflow: hidden;
          color: #8a93a1;
          font-size: 11px;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .bb-stats {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 8px;
          margin: 16px 0;
        }

        .bb-stats div {
          display: flex;
          min-width: 0;
          flex-direction: column;
          gap: 4px;
          padding: 12px 10px;
          border: 1px solid #edf0f4;
          border-radius: 10px;
          background: var(--surface-2);
        }

        .bb-stats strong {
          color: var(--ink);
          font-size: 22px;
          font-weight: 800;
        }

        .bb-stats strong.is-bad {
          color: #c62828;
        }

        .bb-stats span {
          color: #8993a2;
          font-size: 11px;
        }

        .bb-generate,
        .bb-download-all {
          display: flex;
          width: 100%;
          height: 48px;
          align-items: center;
          justify-content: center;
          border: 0;
          border-radius: 10px;
          background: var(--accent);
          color: #fff;
          font-size: 13px;
          font-weight: 800;
          cursor: pointer;
          transition: background 0.2s, transform 0.15s;
        }

        .bb-generate:hover:not(:disabled),
        .bb-download-all:hover {
          background: var(--accent-strong);
          transform: translateY(-1px);
        }

        .bb-generate:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .bb-secondary {
          display: flex;
          width: 100%;
          height: 44px;
          align-items: center;
          justify-content: center;
          border: 1px solid #e0e5ec;
          border-radius: 10px;
          background: #fff;
          color: var(--ink-2);
          font-size: 12px;
          font-weight: 800;
          cursor: pointer;
        }

        .bb-secondary:hover {
          border-color: #ff9a78;
          color: var(--accent-strong);
        }

        .bb-actions {
          display: flex;
          flex-direction: column;
          gap: 8px;
          margin-top: 12px;
        }

        .bb-progress {
          height: 8px;
          margin-bottom: 10px;
          overflow: hidden;
          border-radius: 8px;
          background: #eef1f5;
        }

        .bb-progress span {
          display: block;
          height: 100%;
          border-radius: 8px;
          background: var(--accent);
          transition: width 0.2s;
        }

        .bb-message {
          margin-top: 12px;
          padding: 11px 13px;
          border-radius: 9px;
          font-size: 12px;
          line-height: 1.55;
        }

        .bb-error {
          border: 1px solid #ffd6d1;
          background: #fff4f2;
          color: #bd392d;
        }

        .bb-success {
          border: 1px solid #d5eddf;
          background: #f1faf4;
          color: #287947;
        }

        .bb-warn {
          border: 1px solid #f6dfb2;
          background: #fffaf0;
          color: #8a6a2b;
        }

        .bb-empty {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          margin-top: 12px;
          padding: 20px;
          border: 1px dashed #dfe4eb;
          border-radius: 12px;
          background: var(--surface-2);
          text-align: center;
        }

        .bb-empty-inline {
          margin-top: 0;
          min-height: 140px;
        }

        .bb-empty strong {
          color: #465164;
          font-size: 13px;
        }

        .bb-empty p {
          max-width: 240px;
          margin: 6px 0 0;
          color: #8f98a7;
          font-size: 12px;
          line-height: 1.55;
        }

        .bb-note {
          margin-top: 16px;
          padding: 13px;
          border: 1px solid #e3eaf6;
          border-radius: 10px;
          background: #f7f9fd;
        }

        .bb-note strong {
          color: #465d82;
          font-size: 12px;
        }

        .bb-note p {
          margin: 5px 0 0;
          color: #77869f;
          font-size: 11px;
          line-height: 1.6;
        }

        /* Results */
        .bb-results {
          margin-top: 22px;
        }

        .bb-results-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          margin-bottom: 18px;
        }

        .bb-results-header h3 {
          font-size: 19px;
        }

        .bb-results-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .bb-results-actions button {
          min-height: 38px;
          padding: 0 14px;
          border: 1px solid #e0e5ec;
          border-radius: 9px;
          background: #fff;
          color: var(--ink-2);
          font-size: 12px;
          font-weight: 800;
          cursor: pointer;
          white-space: nowrap;
        }

        .bb-results-actions button:hover:not(:disabled) {
          border-color: #ff9a78;
          color: var(--accent-strong);
        }

        .bb-results-actions button.is-primary {
          border-color: var(--accent);
          background: var(--accent);
          color: #fff;
        }

        .bb-results-actions button.is-primary:hover:not(:disabled) {
          background: var(--accent-strong);
          color: #fff;
        }

        .bb-results-actions button:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .bb-filter-row {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 16px;
        }

        .bb-search {
          width: 240px;
          max-width: 100%;
          height: 40px;
          padding: 0 12px;
          border: 1px solid #dfe4eb;
          border-radius: 10px;
          outline: none;
          font: inherit;
          font-size: 13px;
        }

        .bb-search:focus {
          border-color: #ff8a5f;
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.12);
        }

        .bb-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
        }

        .bb-card {
          min-width: 0;
          padding: 13px;
          border: 1px solid var(--line);
          border-radius: 12px;
          background: #fff;
        }

        .bb-card-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }

        .bb-card-header > span:first-child {
          color: #677386;
          font-size: 11px;
          font-weight: 800;
        }

        .bb-ready {
          color: #28834c;
          font-size: 11px;
          font-weight: 800;
        }

        .bb-failed {
          color: #bd392d;
          font-size: 11px;
          font-weight: 800;
        }

        .bb-card .bb-image-wrap {
          display: grid;
          width: 100%;
          min-height: 150px;
          margin: 12px 0 0;
          padding: 12px;
          place-items: center;
          overflow: hidden;
          border: 1px solid #edf0f4;
          border-radius: 10px;
          background: var(--surface-2);
          cursor: zoom-in;
          transition: border-color 0.15s;
        }

        .bb-card .bb-image-wrap:hover {
          border-color: #ff9a78;
        }

        .bb-image-wrap img {
          display: block;
          width: 100%;
          height: auto;
          max-height: 180px;
          object-fit: contain;
        }

        .bb-value {
          display: -webkit-box;
          min-height: 34px;
          margin: 12px 0;
          overflow: hidden;
          color: #677386;
          font-size: 12px;
          line-height: 1.6;
          overflow-wrap: anywhere;
          -webkit-box-orient: vertical;
          -webkit-line-clamp: 2;
        }

        .bb-card-actions {
          display: flex;
          gap: 6px;
        }

        .bb-card-actions button {
          flex: 1;
          min-height: 36px;
          border: 1px solid #e0e5ec;
          border-radius: 8px;
          background: #fff;
          color: #3d4859;
          font-size: 11px;
          font-weight: 800;
          cursor: pointer;
        }

        .bb-card-actions button:hover {
          border-color: #ff9a78;
          color: var(--accent-strong);
        }

        .bb-item-error {
          display: flex;
          min-height: 150px;
          flex-direction: column;
          justify-content: center;
          gap: 8px;
          margin-top: 12px;
          padding: 12px;
          border: 1px solid #ffd6d1;
          border-radius: 10px;
          background: #fff7f5;
          overflow-wrap: anywhere;
        }

        .bb-item-error strong {
          color: #9e382f;
          font-size: 12px;
        }

        .bb-item-error p {
          margin: 0;
          color: #a94c43;
          font-size: 11px;
          line-height: 1.55;
        }

        .bb-more {
          display: block;
          margin: 18px auto 0;
          min-height: 40px;
          padding: 0 18px;
          border: 1px solid #e0e5ec;
          border-radius: 10px;
          background: #fff;
          color: var(--ink-2);
          font-size: 12px;
          font-weight: 800;
          cursor: pointer;
        }

        .bb-more:hover {
          border-color: #ff9a78;
          color: var(--accent-strong);
        }

        /* Modal */
        .bb-modal {
          position: fixed;
          inset: 0;
          z-index: 1000;
          display: grid;
          padding: 20px;
          place-items: center;
          background: rgba(15, 22, 36, 0.62);
        }

        .bb-modal-card {
          width: min(640px, 100%);
          max-height: 100%;
          padding: 18px;
          overflow: auto;
          border-radius: 16px;
          background: #fff;
          box-shadow: 0 24px 70px rgba(10, 16, 30, 0.35);
        }

        .bb-modal-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 12px;
        }

        .bb-modal-head div {
          display: flex;
          align-items: baseline;
          gap: 10px;
        }

        .bb-modal-head strong {
          font-size: 15px;
        }

        .bb-modal-head span {
          color: #8a93a1;
          font-size: 12px;
        }

        .bb-modal-head button {
          width: 34px;
          height: 34px;
          border: 1px solid #e0e5ec;
          border-radius: 8px;
          background: #fff;
          color: #5b6678;
          font-size: 14px;
          cursor: pointer;
        }

        .bb-modal-image {
          display: grid;
          min-height: 220px;
          padding: 20px;
          place-items: center;
          border: 1px solid #edf0f4;
          border-radius: 12px;
          background: var(--surface-2);
        }

        .bb-modal-image img {
          display: block;
          max-width: 100%;
          max-height: 50vh;
          height: auto;
        }

        .bb-modal-value {
          margin: 14px 0;
          color: var(--ink-2);
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 13px;
          overflow-wrap: anywhere;
        }

        .bb-modal-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-bottom: 12px;
        }

        .bb-modal-actions button {
          min-height: 40px;
          padding: 0 14px;
          border: 1px solid #e0e5ec;
          border-radius: 9px;
          background: #fff;
          color: var(--ink-2);
          font-size: 12px;
          font-weight: 800;
          cursor: pointer;
        }

        .bb-modal-actions button:first-child {
          border-color: var(--accent);
          background: var(--accent);
          color: #fff;
        }

        .bb-modal-card > small {
          color: #8a93a1;
          font-size: 11px;
        }

        @media (prefers-reduced-motion: reduce) {
          .bulk-barcode * {
            transition: none !important;
          }
        }

        @media (max-width: 960px) {
          .bb-layout {
            grid-template-columns: 1fr;
          }

          .bb-side {
            position: static;
          }

          .bb-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .bb-intro {
            align-items: flex-start;
            flex-direction: column;
          }
        }

        @media (max-width: 560px) {
          .bb-panel,
          .bb-summary-panel,
          .bb-results {
            padding: 16px;
          }

          .bb-color-grid,
          .bb-range-grid,
          .bb-export-grid,
          .bb-seq-grid {
            grid-template-columns: 1fr;
          }

          .bb-grid {
            grid-template-columns: 1fr;
          }

          .bb-results-header {
            align-items: flex-start;
            flex-direction: column;
          }

          .bb-results-actions,
          .bb-results-actions button {
            width: 100%;
          }

          .bb-search {
            width: 100%;
          }

          .bb-alert {
            align-items: flex-start;
            flex-direction: column;
          }
        }
      `}</style>
    </ToolShell>
  );
}