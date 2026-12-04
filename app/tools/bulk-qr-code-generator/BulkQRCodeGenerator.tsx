"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import JSZip from "jszip";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Types & constants                                                   */
/* ------------------------------------------------------------------ */

type ErrorCorrection = "L" | "M" | "Q" | "H";
type FileFormat = "png" | "svg";
type NameMode = "numbered" | "content";

type QRItem = {
  id: number;          // stable output id (sequential among successes)
  sourceLine: number;  // original line number for reference
  value: string;
  image: string;       // data URL for PNG
  fileBase: string;
};

type FailedItem = {
  line: number;
  value: string;
  reason: string;
};

const MAX_CODES = 100;

const DEFAULTS = {
  foreground: "#111827",
  background: "#ffffff",
  size: 300,
  margin: 4,
  errorCorrection: "M" as ErrorCorrection,
  format: "png" as FileFormat,
  nameMode: "numbered" as NameMode,
  dedupe: true,
};

const PRESETS = [
  { name: "Classic", fg: "#111827", bg: "#ffffff" },
  { name: "Ember", fg: "#c2410c", bg: "#fff7ed" },
  { name: "Ocean", fg: "#0c4a6e", bg: "#f0f9ff" },
  { name: "Forest", fg: "#14532d", bg: "#f0fdf4" },
  { name: "Plum", fg: "#4c1d95", bg: "#f5f3ff" },
  { name: "Midnight", fg: "#f8fafc", bg: "#0f172a" },
];

// Max bytes in a QR (version 40, byte mode).
const QR_CAPACITY: Record<ErrorCorrection, number> = {
  L: 2953,
  M: 2331,
  Q: 1663,
  H: 1273,
};

const SAMPLE =
  "https://example.com\nhttps://example.org/contact\nWelcome to our store!\nhttps://example.com/menu";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const byteLength = (value: string) => new TextEncoder().encode(value).length;

function luminance(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

function contrastRatio(a: string, b: string) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?/, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

function buildFileBase(
  value: string,
  outputIndex: number,
  mode: NameMode,
  used: Set<string>
) {
  const number = String(outputIndex + 1).padStart(3, "0");
  let base = `qr-${number}`;

  if (mode === "content") {
    const slug = slugify(value);
    base = slug ? `${number}-${slug}` : base;
  }

  let unique = base;
  let n = 2;
  while (used.has(unique)) unique = `${base}-${n++}`;
  used.add(unique);
  return unique;
}

function csvCell(value: string) {
  return `"${value.replace(/"/g, '""')}"`;
}

function triggerDownload(href: string, filename: string, revoke = false) {
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  if (revoke) window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

const nextFrame = () =>
  new Promise<void>((resolve) => window.setTimeout(resolve, 0));

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function BulkQRCodeGenerator() {
  const runId = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [input, setInput] = useState("");
  const [items, setItems] = useState<QRItem[]>([]);
  const [failed, setFailed] = useState<FailedItem[]>([]);
  const [generatedSig, setGeneratedSig] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const [foreground, setForeground] = useState(DEFAULTS.foreground);
  const [background, setBackground] = useState(DEFAULTS.background);
  const [size, setSize] = useState(DEFAULTS.size);
  const [margin, setMargin] = useState(DEFAULTS.margin);
  const [errorCorrection, setErrorCorrection] = useState<ErrorCorrection>(
    DEFAULTS.errorCorrection
  );
  const [format, setFormat] = useState<FileFormat>(DEFAULTS.format);
  const [nameMode, setNameMode] = useState<NameMode>(DEFAULTS.nameMode);
  const [dedupe, setDedupe] = useState(DEFAULTS.dedupe);

  const [loading, setLoading] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [dragging, setDragging] = useState(false);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [previewImage, setPreviewImage] = useState("");

  // Cancel any running job if the component unmounts.
  useEffect(() => {
    return () => {
      runId.current += 1;
    };
  }, []);

  /* ---------- derived input state ---------- */

  const { values, duplicates, lineMap } = useMemo(() => {
    const raw = input.split(/\r?\n/).map((line) => line.trim());
    const pairs: { line: number; value: string }[] = [];
    raw.forEach((v, i) => {
      if (v) pairs.push({ line: i + 1, value: v });
    });

    if (!dedupe) {
      return {
        values: pairs.map((p) => p.value),
        duplicates: 0,
        lineMap: pairs.map((p) => p.line),
      };
    }

    const seen = new Set<string>();
    const unique: { line: number; value: string }[] = [];
    let dup = 0;
    pairs.forEach((p) => {
      if (!seen.has(p.value)) {
        seen.add(p.value);
        unique.push(p);
      } else {
        dup += 1;
      }
    });

    return {
      values: unique.map((p) => p.value),
      duplicates: dup,
      lineMap: unique.map((p) => p.line),
    };
  }, [input, dedupe]);

  const currentSig = useMemo(
    () =>
      JSON.stringify([
        values,
        foreground,
        background,
        size,
        margin,
        errorCorrection,
        format,
        nameMode,
      ]),
    [
      values,
      foreground,
      background,
      size,
      margin,
      errorCorrection,
      format,
      nameMode,
    ]
  );

  const isStale = items.length > 0 && generatedSig !== currentSig;

  const contrast = useMemo(
    () => contrastRatio(foreground, background),
    [foreground, background]
  );
  const lowContrast = contrast < 3;
  const invertedColors = luminance(foreground) > luminance(background);

  const overLimit = values.length > MAX_CODES;
  const oversized = useMemo(
    () => values.filter((v) => byteLength(v) > QR_CAPACITY[errorCorrection]).length,
    [values, errorCorrection]
  );

  const looksLikeUrlWithoutScheme = useMemo(
    () =>
      values.filter(
        (v) =>
          !/^[a-z][a-z0-9+.-]*:/i.test(v) &&
          /^(www\.)?[^\s/]+\.[a-z]{2,}(\/\S*)?$/i.test(v)
      ).length,
    [values]
  );

  const busy = loading || zipping;

  const selectedItems = useMemo(
    () => items.filter((i) => selected.has(i.id)),
    [items, selected]
  );

  /* ---------- live preview ---------- */

  useEffect(() => {
    const sample = values[0];
    if (!sample || byteLength(sample) > QR_CAPACITY[errorCorrection]) {
      setPreviewImage("");
      return;
    }
    let alive = true;
    const t = window.setTimeout(() => {
      QRCode.toDataURL(sample, {
        width: 220,
        margin,
        errorCorrectionLevel: errorCorrection,
        color: { dark: foreground, light: background },
      })
        .then((url) => {
          if (alive) setPreviewImage(url);
        })
        .catch(() => {
          if (alive) setPreviewImage("");
        });
    }, 180);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [values, foreground, background, errorCorrection, margin]);

  /* ---------- actions ---------- */

  const clearOutput = () => {
    setItems([]);
    setFailed([]);
    setGeneratedSig("");
    setSelected(new Set());
  };

  const generateCodes = useCallback(async () => {
    setError("");
    setSuccess("");

    if (values.length === 0) {
      setError("Enter at least one line of text or a URL.");
      return;
    }
    if (overLimit) {
      setError(
        `You can generate up to ${MAX_CODES} QR codes at once. Remove ${
          values.length - MAX_CODES
        } entries.`
      );
      return;
    }

    const myRun = ++runId.current;
    const sig = currentSig;
    const used = new Set<string>();
    const generated: QRItem[] = [];
    const failures: FailedItem[] = [];

    clearOutput();
    setLoading(true);
    setProgress(0);

    try {
      let outIndex = 0;
      for (let index = 0; index < values.length; index++) {
        if (runId.current !== myRun) return; // cancelled

        const value = values[index];
        const sourceLine = lineMap[index];

        if (byteLength(value) > QR_CAPACITY[errorCorrection]) {
          failures.push({
            line: sourceLine,
            value,
            reason: `Too long for level ${errorCorrection} (max ${QR_CAPACITY[errorCorrection]} bytes).`,
          });
        } else {
          try {
            const image = await QRCode.toDataURL(value, {
              width: size,
              margin,
              errorCorrectionLevel: errorCorrection,
              color: { dark: foreground, light: background },
            });
            generated.push({
              id: outIndex + 1,
              sourceLine,
              value,
              image,
              fileBase: buildFileBase(value, outIndex, nameMode, used),
            });
            outIndex += 1;
          } catch {
            failures.push({
              line: sourceLine,
              value,
              reason: "This entry could not be encoded.",
            });
          }
        }

        setProgress(Math.round(((index + 1) / values.length) * 100));
        if (index % 5 === 4) await nextFrame(); // keep the UI responsive
      }

      if (runId.current !== myRun) return;

      setItems(generated);
      setFailed(failures);
      setGeneratedSig(sig);

      if (generated.length === 0) {
        setError(
          "No QR codes could be generated. Check the entries listed below."
        );
      } else {
        setSuccess(
          `${generated.length} QR code${generated.length === 1 ? "" : "s"} generated` +
            (failures.length ? `, ${failures.length} skipped.` : ".")
        );
      }
    } catch {
      if (runId.current === myRun) {
        setError(
          "Something went wrong while generating the QR codes. Please try again."
        );
      }
    } finally {
      if (runId.current === myRun) {
        setLoading(false);
      }
    }
  }, [
    values,
    lineMap,
    currentSig,
    errorCorrection,
    size,
    margin,
    foreground,
    background,
    nameMode,
    overLimit,
  ]);

  /* ---------- keyboard shortcuts ---------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const isEnter = e.key === "Enter";
      const mod = e.metaKey || e.ctrlKey;
      if (mod && isEnter) {
        e.preventDefault();
        if (!busy) generateCodes();
      }
      if (e.key === "Escape" && busy) {
        runId.current += 1;
        setLoading(false);
        setZipping(false);
        setError("Generation cancelled.");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, generateCodes]);

  const svgFor = (item: QRItem) =>
    QRCode.toString(item.value, {
      type: "svg",
      width: size,
      margin,
      errorCorrectionLevel: errorCorrection,
      color: { dark: foreground, light: background },
    });

  const downloadSingle = async (item: QRItem) => {
    setError("");
    try {
      if (format === "png") {
        triggerDownload(item.image, `${item.fileBase}.png`);
      } else {
        const svg = await svgFor(item);
        const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
        triggerDownload(URL.createObjectURL(blob), `${item.fileBase}.svg`, true);
      }
    } catch {
      setError("Could not download this QR code.");
    }
  };

  const buildZip = async (list: QRItem[], name: string) => {
    if (list.length === 0 || busy) return;
    setError("");
    setSuccess("");
    setZipping(true);

    try {
      const zip = new JSZip();

      for (const item of list) {
        if (format === "png") {
          zip.file(`${item.fileBase}.png`, item.image.split(",")[1], {
            base64: true,
          });
        } else {
          try {
            zip.file(`${item.fileBase}.svg`, await svgFor(item));
          } catch {
            // Skip individual failures rather than abort the whole ZIP
          }
        }
      }

      // Manifest maps every file to the content it encodes.
      const manifest =
        "file,content,source_line\r\n" +
        list
          .map(
            (i) =>
              `${csvCell(`${i.fileBase}.${format}`)},${csvCell(i.value)},${
                i.sourceLine
              }`
          )
          .join("\r\n");
      zip.file("manifest.csv", "\ufeff" + manifest);

      const blob = await zip.generateAsync({
        type: "blob",
        compression: "DEFLATE",
        compressionOptions: { level: 6 },
      });
      triggerDownload(URL.createObjectURL(blob), name, true);
      setSuccess(
        `ZIP downloaded with ${list.length} ${format.toUpperCase()} file${
          list.length === 1 ? "" : "s"
        } and a manifest.csv.`
      );
    } catch {
      setError("Could not create the ZIP file. Please try again.");
    } finally {
      setZipping(false);
    }
  };

  const downloadAll = () => buildZip(items, "bulk-qr-codes.zip");
  const downloadSelected = () =>
    buildZip(selectedItems, "bulk-qr-codes-selected.zip");

  const removeItem = (id: number) => {
    setItems((current) => current.filter((i) => i.id !== id));
    setSelected((current) => {
      const next = new Set(current);
      next.delete(id);
      return next;
    });
    setSuccess("");
  };

  const copyValue = async (item: QRItem) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(item.value);
      } else {
        // Legacy fallback
        const ta = document.createElement("textarea");
        ta.value = item.value;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      setCopiedId(item.id);
      window.setTimeout(
        () => setCopiedId((c) => (c === item.id ? null : c)),
        1500
      );
    } catch {
      setError("Clipboard access is unavailable in this browser.");
    }
  };

  const loadText = (text: string, append = false) => {
    setInput((current) =>
      append && current.trim() ? `${current.trimEnd()}\n${text}` : text
    );
    setError("");
    setSuccess("");
  };

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 1024 * 1024) {
      setError("That file is larger than 1 MB. Split it into smaller files.");
      return;
    }
    try {
      const text = await file.text();
      loadText(text, true);
    } catch {
      setError("Could not read that file.");
    }
  };

  const reset = () => {
    runId.current += 1; // cancel any running job
    setInput("");
    clearOutput();
    setForeground(DEFAULTS.foreground);
    setBackground(DEFAULTS.background);
    setSize(DEFAULTS.size);
    setMargin(DEFAULTS.margin);
    setErrorCorrection(DEFAULTS.errorCorrection);
    setFormat(DEFAULTS.format);
    setNameMode(DEFAULTS.nameMode);
    setDedupe(DEFAULTS.dedupe);
    setLoading(false);
    setZipping(false);
    setProgress(0);
    setError("");
    setSuccess("");
    setCopiedId(null);
    setDragging(false);
  };

  const toggleSelect = (id: number) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selected.size === items.length) setSelected(new Set());
    else setSelected(new Set(items.map((i) => i.id)));
  };

  return (
    <ToolShell title="Bulk QR Code Generator" onReset={reset} wide>
      <div className="bqr">
        <header className="bqr-hero">
          <div className="bqr-hero-text">
            <span className="bqr-eyebrow">Batch generator</span>
            <h2>Create up to {MAX_CODES} QR codes in one go</h2>
            <p>
              Paste a list or import a text file. Each line becomes its own QR
              code, ready to download one by one, as a selection, or as a single
              ZIP with a manifest.
            </p>
          </div>
          <div className="bqr-hero-preview" aria-label="Live preview">
            {previewImage ? (
              <img src={previewImage} alt="Live QR preview for the first entry" />
            ) : (
              <div className="bqr-hero-preview-empty">Live preview</div>
            )}
          </div>
        </header>

        <div className="bqr-layout">
          {/* ---------------- INPUT PANEL ---------------- */}
          <section className="bqr-panel" aria-label="QR code settings">
            <div className="bqr-heading">
              <span className="bqr-step">1</span>
              <div>
                <h3>Add your content</h3>
                <p>One URL or text entry per line.</p>
              </div>
            </div>

            <div className="bqr-field">
              <div className="bqr-label-row">
                <label htmlFor="bqr-input">Text or URLs</label>
                <span className={overLimit ? "over" : ""}>
                  {values.length}/{MAX_CODES} entries
                </span>
              </div>

              <div
                className={`bqr-drop ${dragging ? "dragging" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  handleFile(e.dataTransfer.files?.[0]);
                }}
              >
                <textarea
                  id="bqr-input"
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    setError("");
                    setSuccess("");
                  }}
                  placeholder={
                    "https://example.com\nhttps://example.org/contact\nWelcome to our store!"
                  }
                  rows={10}
                  spellCheck={false}
                />
                {dragging && (
                  <div className="bqr-drop-hint">Drop a .txt or .csv file</div>
                )}
              </div>

              <div className="bqr-toolbar">
                <button type="button" onClick={() => loadText(SAMPLE)}>
                  Load sample
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Import file
                </button>
                <button
                  type="button"
                  onClick={() => setInput("")}
                  disabled={!input}
                >
                  Clear
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.csv,text/plain,text/csv"
                  hidden
                  onChange={(e) => {
                    handleFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </div>

              <small>
                Blank lines are ignored. Imported files are read line by line
                and nothing leaves your browser.
              </small>
            </div>

            <label className="bqr-check">
              <input
                type="checkbox"
                checked={dedupe}
                onChange={(e) => setDedupe(e.target.checked)}
              />
              <span>
                Skip duplicate lines
                {duplicates > 0 && (
                  <em>
                    {" "}
                    ({duplicates} duplicate{duplicates === 1 ? "" : "s"} found)
                  </em>
                )}
              </span>
            </label>

            {looksLikeUrlWithoutScheme > 0 && (
              <div className="bqr-warning" role="status">
                {looksLikeUrlWithoutScheme} entr
                {looksLikeUrlWithoutScheme === 1 ? "y looks" : "ies look"} like a
                website without https://. Some phones treat these as plain text,
                so add https:// to make them open as links.
              </div>
            )}

            {oversized > 0 && (
              <div className="bqr-warning" role="status">
                {oversized} entr{oversized === 1 ? "y is" : "ies are"} too long
                for level {errorCorrection} and will be skipped.
              </div>
            )}

            <div className="bqr-divider" />

            <div className="bqr-heading">
              <span className="bqr-step">2</span>
              <div>
                <h3>Style and export</h3>
                <p>These settings apply to every code in the batch.</p>
              </div>
            </div>

            <div className="bqr-field">
              <label>Color presets</label>
              <div className="bqr-presets" role="group" aria-label="Color presets">
                {PRESETS.map((p) => {
                  const active =
                    p.fg.toLowerCase() === foreground.toLowerCase() &&
                    p.bg.toLowerCase() === background.toLowerCase();
                  return (
                    <button
                      key={p.name}
                      type="button"
                      className={active ? "active" : ""}
                      aria-pressed={active}
                      onClick={() => {
                        setForeground(p.fg);
                        setBackground(p.bg);
                      }}
                    >
                      <span style={{ background: p.bg, borderColor: p.fg }}>
                        <i style={{ background: p.fg }} />
                      </span>
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="bqr-color-grid">
              <div className="bqr-field">
                <label htmlFor="bqr-fg">QR color</label>
                <div className="bqr-color-control">
                  <input
                    id="bqr-fg"
                    type="color"
                    value={foreground}
                    onChange={(e) => setForeground(e.target.value)}
                  />
                  <span>{foreground.toUpperCase()}</span>
                </div>
              </div>

              <div className="bqr-field">
                <label htmlFor="bqr-bg">Background</label>
                <div className="bqr-color-control">
                  <input
                    id="bqr-bg"
                    type="color"
                    value={background}
                    onChange={(e) => setBackground(e.target.value)}
                  />
                  <span>{background.toUpperCase()}</span>
                </div>
              </div>
            </div>

            {(lowContrast || invertedColors) && (
              <div className="bqr-warning" role="status">
                {lowContrast
                  ? `Contrast is ${contrast.toFixed(
                      1
                    )}:1. Scanners need at least 3:1, so use a darker code or a lighter background.`
                  : "Light code on a dark background is not read by some older scanners. Test one before printing."}
              </div>
            )}

            <div className="bqr-field">
              <div className="bqr-range-label">
                <label htmlFor="bqr-size">Image size</label>
                <strong>{size}px</strong>
              </div>
              <input
                id="bqr-size"
                className="bqr-range"
                type="range"
                min="160"
                max="1000"
                step="20"
                value={size}
                onChange={(e) => setSize(Number(e.target.value))}
              />
            </div>

            <div className="bqr-field">
              <div className="bqr-range-label">
                <label htmlFor="bqr-margin">Quiet zone</label>
                <strong>{margin} modules</strong>
              </div>
              <input
                id="bqr-margin"
                className="bqr-range"
                type="range"
                min="0"
                max="8"
                value={margin}
                onChange={(e) => setMargin(Number(e.target.value))}
              />
              {margin < 2 && (
                <small>
                  A quiet zone under 2 modules can stop some phones from scanning.
                </small>
              )}
            </div>

            <div className="bqr-field">
              <label htmlFor="bqr-correction">Error correction</label>
              <select
                id="bqr-correction"
                value={errorCorrection}
                onChange={(e) =>
                  setErrorCorrection(e.target.value as ErrorCorrection)
                }
              >
                <option value="L">Low (L): about 7% recovery</option>
                <option value="M">Medium (M): about 15% recovery</option>
                <option value="Q">Quartile (Q): about 25% recovery</option>
                <option value="H">High (H): about 30% recovery</option>
              </select>
              <small>
                Higher levels survive more damage but make codes denser.
              </small>
            </div>

            <div className="bqr-two">
              <div className="bqr-field">
                <label>File format</label>
                <div
                  className="bqr-segmented"
                  role="radiogroup"
                  aria-label="File format"
                >
                  {(["png", "svg"] as FileFormat[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      role="radio"
                      aria-checked={format === f}
                      className={format === f ? "active" : ""}
                      onClick={() => setFormat(f)}
                    >
                      {f.toUpperCase()}
                    </button>
                  ))}
                </div>
                <small>SVG stays sharp at any print size.</small>
              </div>

              <div className="bqr-field">
                <label>File names</label>
                <div
                  className="bqr-segmented"
                  role="radiogroup"
                  aria-label="File names"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={nameMode === "numbered"}
                    className={nameMode === "numbered" ? "active" : ""}
                    onClick={() => setNameMode("numbered")}
                  >
                    Numbered
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={nameMode === "content"}
                    className={nameMode === "content" ? "active" : ""}
                    onClick={() => setNameMode("content")}
                  >
                    From content
                  </button>
                </div>
                <small>Applies the next time you generate.</small>
              </div>
            </div>

            <button
              type="button"
              className="bqr-generate"
              onClick={generateCodes}
              disabled={busy || values.length === 0}
            >
              {loading
                ? `Generating… ${progress}%`
                : items.length > 0 && isStale
                ? "Regenerate with new settings"
                : `Generate ${values.length || ""} QR code${
                    values.length === 1 ? "" : "s"
                  }`.replace("  ", " ")}
            </button>

            <p className="bqr-kbd-hint">
              Tip: <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Enter</kbd> to generate,{" "}
              <kbd>Esc</kbd> to cancel.
            </p>

            {loading && (
              <div className="bqr-progress" aria-hidden="true">
                <i style={{ width: `${progress}%` }} />
              </div>
            )}

            {error && (
              <div className="bqr-message bqr-error" role="alert">
                {error}
              </div>
            )}
            {success && (
              <div className="bqr-message bqr-success" role="status">
                {success}
              </div>
            )}
          </section>

          {/* ---------------- SUMMARY PANEL ---------------- */}
          <section className="bqr-preview-panel" aria-label="Batch summary">
            <div className="bqr-preview-header">
              <div>
                <span className="bqr-eyebrow">Summary</span>
                <h3>Your batch</h3>
              </div>
              <span className={`bqr-count ${isStale ? "stale" : ""}`}>
                {isStale ? "Out of date" : `${items.length} ready`}
              </span>
            </div>

            <div className="bqr-summary">
              <div>
                <strong>{values.length}</strong>
                <span>Entries</span>
              </div>
              <div>
                <strong>{items.length}</strong>
                <span>Codes ready</span>
              </div>
              <div>
                <strong>{failed.length}</strong>
                <span>Skipped</span>
              </div>
              <div>
                <strong>{format.toUpperCase()}</strong>
                <span>Format</span>
              </div>
            </div>

            {isStale && (
              <div className="bqr-warning" role="status">
                You changed the list or settings after generating. Regenerate so
                the downloads match what you see.
              </div>
            )}

            {items.length > 0 ? (
              <>
                <button
                  type="button"
                  className="bqr-download-all"
                  onClick={downloadAll}
                  disabled={busy}
                >
                  {zipping
                    ? "Building ZIP…"
                    : `Download ZIP (${format.toUpperCase()})`}
                </button>

                {selected.size > 0 && (
                  <button
                    type="button"
                    className="bqr-download-selected"
                    onClick={downloadSelected}
                    disabled={busy}
                  >
                    {zipping
                      ? "Building ZIP…"
                      : `Download selected (${selected.size})`}
                  </button>
                )}

                <p className="bqr-download-hint">
                  Includes one {format.toUpperCase()} per code and a manifest.csv
                  that lists what each file encodes.
                </p>
              </>
            ) : (
              <div className="bqr-empty">
                <div className="bqr-empty-icon" aria-hidden="true">
                  ▦
                </div>
                <strong>No codes yet</strong>
                <p>
                  Add at least one line, then select Generate to see your codes
                  here.
                </p>
              </div>
            )}

            {failed.length > 0 && (
              <div className="bqr-failed">
                <strong>
                  {failed.length} entr{failed.length === 1 ? "y was" : "ies were"}{" "}
                  skipped
                </strong>
                <ul>
                  {failed.slice(0, 5).map((f) => (
                    <li key={`${f.line}-${f.value.slice(0, 20)}`}>
                      <span>Line {f.line}:</span> {f.reason}
                    </li>
                  ))}
                </ul>
                {failed.length > 5 && (
                  <small>and {failed.length - 5} more</small>
                )}
              </div>
            )}

            <div className="bqr-note">
              <strong>Processed on your device</strong>
              <p>
                Codes are generated in your browser and your entries are not
                uploaded anywhere. Anyone who scans a code can read what it
                contains.
              </p>
            </div>
          </section>
        </div>

        {items.length > 0 && (
          <section className="bqr-results" aria-label="Generated QR codes">
            <div className="bqr-results-header">
              <div>
                <h3>Generated QR codes</h3>
                <p>
                  Download each code as {format.toUpperCase()}, copy its content,
                  select a subset, or remove the ones you don't need before
                  exporting.
                </p>
              </div>
              <div className="bqr-results-actions">
                <button type="button" onClick={toggleSelectAll} disabled={busy}>
                  {selected.size === items.length ? "Deselect all" : "Select all"}
                </button>
                <button type="button" onClick={downloadAll} disabled={busy}>
                  {zipping ? "Building ZIP…" : "Download ZIP"}
                </button>
              </div>
            </div>

            <div className="bqr-grid">
              {items.map((item) => (
                <article
                  className={`bqr-card ${selected.has(item.id) ? "selected" : ""}`}
                  key={item.id}
                >
                  <div className="bqr-card-top">
                    <label className="bqr-card-check">
                      <input
                        type="checkbox"
                        checked={selected.has(item.id)}
                        onChange={() => toggleSelect(item.id)}
                        aria-label={`Select QR code ${item.id}`}
                      />
                      <span>#{String(item.id).padStart(3, "0")}</span>
                    </label>
                    <button
                      type="button"
                      className="bqr-remove"
                      onClick={() => removeItem(item.id)}
                      aria-label={`Remove QR code ${item.id}`}
                      title="Remove"
                    >
                      ×
                    </button>
                  </div>

                  <div className="bqr-image-wrap">
                    {/* Generated locally by the qrcode package */}
                    <img
                      src={item.image}
                      alt={`QR code for ${item.value.slice(0, 80)}`}
                      loading="lazy"
                    />
                  </div>

                  <p className="bqr-card-value" title={item.value}>
                    {item.value}
                  </p>

                  <div className="bqr-card-actions">
                    <button type="button" onClick={() => downloadSingle(item)}>
                      {format.toUpperCase()}
                    </button>
                    <button type="button" onClick={() => copyValue(item)}>
                      {copiedId === item.id ? "Copied" : "Copy text"}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>

      <style jsx>{`
        .bqr {
          width: 100%;
          color: #172033;
          --bqr-accent: #ff5a1f;
          --bqr-accent-strong: #e94b13;
          --bqr-ink: #172033;
          --bqr-muted: #677386;
          --bqr-line: #e8ebf0;
          --bqr-soft: #fafbfc;
        }

        .bqr-hero {
          display: grid;
          grid-template-columns: 1.6fr 0.9fr;
          gap: 20px;
          margin-bottom: 26px;
          padding: 28px;
          border: 1px solid #f1e6df;
          border-radius: 20px;
          background: linear-gradient(135deg, #fff4ed 0%, #fff 55%, #f4f7ff 100%);
        }

        .bqr-eyebrow {
          color: var(--bqr-accent);
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.6px;
          text-transform: uppercase;
        }

        .bqr-hero h2 {
          max-width: 640px;
          margin: 8px 0;
          font-size: clamp(24px, 3.2vw, 32px);
          font-weight: 850;
          letter-spacing: -0.9px;
          line-height: 1.15;
        }

        .bqr-hero p {
          max-width: 600px;
          margin: 0;
          color: #5f6b7e;
          font-size: 14px;
          line-height: 1.7;
        }

        .bqr-hero-preview {
          display: grid;
          min-height: 160px;
          padding: 14px;
          place-items: center;
          border: 1px solid #e8ebf0;
          border-radius: 16px;
          background: #fff;
        }

        .bqr-hero-preview img {
          width: 100%;
          max-width: 180px;
          height: auto;
          border-radius: 8px;
        }

        .bqr-hero-preview-empty {
          color: #a0a8b6;
          font-size: 12px;
          font-weight: 700;
        }

        .bqr-layout {
          display: grid;
          grid-template-columns: minmax(0, 1.15fr) minmax(300px, 0.85fr);
          gap: 22px;
          align-items: start;
        }

        .bqr-panel,
        .bqr-preview-panel,
        .bqr-results {
          min-width: 0;
          padding: 24px;
          border: 1px solid var(--bqr-line);
          border-radius: 18px;
          background: #fff;
          box-shadow: 0 8px 30px rgba(20, 30, 50, 0.05);
        }

        .bqr-preview-panel {
          position: sticky;
          top: 18px;
        }

        .bqr-heading {
          display: flex;
          align-items: flex-start;
          gap: 12px;
          margin-bottom: 19px;
        }

        .bqr-step {
          display: grid;
          flex: 0 0 30px;
          width: 30px;
          height: 30px;
          place-items: center;
          border-radius: 50%;
          background: var(--bqr-ink);
          color: #fff;
          font-size: 12px;
          font-weight: 800;
        }

        .bqr-heading h3,
        .bqr-preview-header h3,
        .bqr-results-header h3 {
          margin: 0;
          font-size: 16px;
          font-weight: 800;
        }

        .bqr-heading p,
        .bqr-results-header p {
          margin: 4px 0 0;
          color: #7a8494;
          font-size: 12px;
          line-height: 1.5;
        }

        .bqr-field {
          min-width: 0;
          margin-bottom: 18px;
        }

        .bqr-field label {
          display: block;
          margin-bottom: 8px;
          color: #30394a;
          font-size: 12px;
          font-weight: 700;
        }

        .bqr-label-row,
        .bqr-range-label {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }

        .bqr-label-row span,
        .bqr-range-label strong {
          color: #d94b13;
          font-size: 11px;
          font-weight: 800;
        }

        .bqr-label-row span.over {
          color: #bd392d;
        }

        .bqr-drop {
          position: relative;
        }

        .bqr-drop.dragging textarea {
          border-color: var(--bqr-accent);
          background: #fff8f4;
        }

        .bqr-drop-hint {
          position: absolute;
          inset: 0;
          display: grid;
          place-items: center;
          border-radius: 10px;
          background: rgba(255, 244, 238, 0.9);
          color: #d94b13;
          font-size: 13px;
          font-weight: 800;
          pointer-events: none;
        }

        .bqr-field textarea,
        .bqr-field select {
          display: block;
          width: 100%;
          border: 1px solid #dfe4eb;
          border-radius: 10px;
          outline: none;
          background: #fff;
          color: var(--bqr-ink);
          font: inherit;
          font-size: 13px;
          transition: border-color 0.2s, box-shadow 0.2s, background 0.2s;
        }

        .bqr-field textarea {
          min-height: 200px;
          padding: 13px;
          resize: vertical;
          line-height: 1.7;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        }

        .bqr-field select {
          height: 45px;
          padding: 0 12px;
        }

        .bqr-field textarea:focus,
        .bqr-field select:focus {
          border-color: #ff8a5f;
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.14);
        }

        .bqr-field small {
          display: block;
          margin-top: 7px;
          color: #8a93a1;
          font-size: 11px;
          line-height: 1.5;
        }

        .bqr-toolbar {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 10px;
        }

        .bqr-toolbar button {
          min-height: 34px;
          padding: 0 13px;
          border: 1px solid #e0e5ec;
          border-radius: 8px;
          background: #f8f9fb;
          color: #475366;
          font-size: 11px;
          font-weight: 800;
          cursor: pointer;
          transition: background 0.2s;
        }

        .bqr-toolbar button:hover:not(:disabled) {
          background: #f0f2f6;
        }

        .bqr-toolbar button:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .bqr-check {
          display: flex;
          align-items: center;
          gap: 9px;
          margin-bottom: 14px;
          color: #425068;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
        }

        .bqr-check input {
          width: 16px;
          height: 16px;
          accent-color: var(--bqr-accent);
        }

        .bqr-check em {
          color: #8a93a1;
          font-style: normal;
          font-weight: 500;
        }

        .bqr-warning {
          margin: 0 0 16px;
          padding: 10px 12px;
          border: 1px solid #f4e0b5;
          border-radius: 9px;
          background: #fffaf0;
          color: #8a5a12;
          font-size: 11px;
          line-height: 1.6;
        }

        .bqr-divider {
          height: 1px;
          margin: 24px 0;
          background: #edf0f4;
        }

        .bqr-presets {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .bqr-presets button {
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
          transition: border-color 0.2s, background 0.2s, color 0.2s;
        }

        .bqr-presets button:hover {
          background: #f8f9fb;
        }

        .bqr-presets button.active {
          border-color: var(--bqr-accent);
          background: #fff4ee;
          color: #c43e0c;
        }

        .bqr-presets button span {
          display: grid;
          width: 18px;
          height: 18px;
          place-items: center;
          border: 1.5px solid;
          border-radius: 5px;
        }

        .bqr-presets button i {
          width: 8px;
          height: 8px;
          border-radius: 2px;
        }

        .bqr-color-grid,
        .bqr-two {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 14px;
        }

        .bqr-color-control {
          display: flex;
          height: 44px;
          align-items: center;
          gap: 10px;
          padding: 5px 10px;
          border: 1px solid #e0e5ec;
          border-radius: 10px;
        }

        .bqr-color-control input {
          width: 30px;
          height: 30px;
          padding: 0;
          border: 0;
          background: transparent;
          cursor: pointer;
        }

        .bqr-color-control span {
          color: #657084;
          font-size: 11px;
          font-weight: 700;
        }

        .bqr-field .bqr-range {
          width: 100%;
          accent-color: var(--bqr-accent);
          cursor: pointer;
        }

        .bqr-segmented {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 4px;
          padding: 4px;
          border-radius: 10px;
          background: #f1f3f6;
        }

        .bqr-segmented button {
          min-height: 34px;
          border: 0;
          border-radius: 7px;
          background: transparent;
          color: #5b6679;
          font-size: 11px;
          font-weight: 800;
          cursor: pointer;
          transition: background 0.2s, color 0.2s;
        }

        .bqr-segmented button.active {
          background: #fff;
          color: #d94b13;
          box-shadow: 0 1px 4px rgba(20, 30, 50, 0.12);
        }

        .bqr-generate {
          display: flex;
          width: 100%;
          height: 48px;
          align-items: center;
          justify-content: center;
          border: 0;
          border-radius: 10px;
          background: var(--bqr-accent);
          color: #fff;
          font-size: 13px;
          font-weight: 800;
          cursor: pointer;
          transition: background 0.2s, transform 0.2s, opacity 0.2s;
        }

        .bqr-generate:hover:not(:disabled) {
          transform: translateY(-1px);
          background: var(--bqr-accent-strong);
        }

        .bqr-generate:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        .bqr-kbd-hint {
          margin: 10px 0 0;
          color: #929baa;
          font-size: 11px;
          text-align: center;
        }

        .bqr-kbd-hint kbd {
          padding: 1px 5px;
          border: 1px solid #e0e5ec;
          border-radius: 4px;
          background: #f8f9fb;
          color: #5b6679;
          font-size: 10px;
          font-family: inherit;
        }

        .bqr-progress {
          height: 5px;
          margin-top: 10px;
          overflow: hidden;
          border-radius: 5px;
          background: #edf0f4;
        }

        .bqr-progress i {
          display: block;
          height: 100%;
          border-radius: 5px;
          background: var(--bqr-accent);
          transition: width 0.15s;
        }

        .bqr-message {
          margin-top: 12px;
          padding: 11px 13px;
          border-radius: 8px;
          font-size: 12px;
          line-height: 1.5;
        }

        .bqr-error {
          border: 1px solid #ffd6d1;
          background: #fff4f2;
          color: #bd392d;
        }

        .bqr-success {
          border: 1px solid #d5eddf;
          background: #f1faf4;
          color: #287947;
        }

        .bqr-preview-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }

        .bqr-preview-header h3 {
          margin-top: 5px;
          font-size: 19px;
        }

        .bqr-count {
          padding: 6px 10px;
          border-radius: 20px;
          background: #effaf3;
          color: #28834c;
          font-size: 11px;
          font-weight: 800;
          white-space: nowrap;
        }

        .bqr-count.stale {
          background: #fff4dc;
          color: #9a6208;
        }

        .bqr-summary {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
          margin: 20px 0;
        }

        .bqr-summary div {
          display: flex;
          flex-direction: column;
          gap: 5px;
          padding: 15px;
          border: 1px solid #edf0f4;
          border-radius: 12px;
          background: var(--bqr-soft);
        }

        .bqr-summary strong {
          color: var(--bqr-ink);
          font-size: 24px;
          font-weight: 850;
          font-variant-numeric: tabular-nums;
        }

        .bqr-summary span {
          color: #8993a2;
          font-size: 11px;
        }

        .bqr-download-all,
        .bqr-download-selected {
          display: flex;
          width: 100%;
          height: 47px;
          align-items: center;
          justify-content: center;
          border: 0;
          border-radius: 10px;
          font-size: 12px;
          font-weight: 800;
          cursor: pointer;
          transition: background 0.2s, transform 0.2s, opacity 0.2s;
        }

        .bqr-download-all {
          background: var(--bqr-ink);
          color: #fff;
        }

        .bqr-download-all:hover:not(:disabled) {
          background: #263248;
          transform: translateY(-1px);
        }

        .bqr-download-selected {
          margin-top: 8px;
          border: 1px solid #ffd0c0;
          background: #fff4ee;
          color: #c43e0c;
        }

        .bqr-download-selected:hover:not(:disabled) {
          background: #ffe9e0;
        }

        .bqr-download-all:disabled,
        .bqr-download-selected:disabled {
          opacity: 0.55;
          cursor: wait;
        }

        .bqr-download-hint {
          margin: 9px 0 0;
          color: #929baa;
          font-size: 11px;
          line-height: 1.5;
          text-align: center;
        }

        .bqr-empty {
          display: flex;
          min-height: 190px;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          padding: 20px;
          border: 1px dashed #dfe4eb;
          border-radius: 14px;
          background: var(--bqr-soft);
          text-align: center;
        }

        .bqr-empty-icon {
          display: grid;
          width: 54px;
          height: 54px;
          margin-bottom: 13px;
          place-items: center;
          border-radius: 14px;
          background: #fff0e9;
          color: #f15a24;
          font-size: 28px;
        }

        .bqr-empty strong {
          color: #465164;
          font-size: 13px;
        }

        .bqr-empty p {
          max-width: 230px;
          margin: 7px 0 0;
          color: #929baa;
          font-size: 11px;
          line-height: 1.6;
        }

        .bqr-failed {
          margin-top: 16px;
          padding: 13px;
          border: 1px solid #ffd6d1;
          border-radius: 12px;
          background: #fff8f7;
        }

        .bqr-failed strong {
          color: #bd392d;
          font-size: 12px;
        }

        .bqr-failed ul {
          margin: 8px 0 0;
          padding-left: 16px;
          color: #8f4a43;
          font-size: 11px;
          line-height: 1.7;
        }

        .bqr-failed li span {
          font-weight: 700;
        }

        .bqr-failed small {
          display: block;
          margin-top: 5px;
          color: #a96a63;
          font-size: 11px;
        }

        .bqr-note {
          margin-top: 17px;
          padding: 13px;
          border: 1px solid #e3eaf6;
          border-radius: 12px;
          background: #f7f9fd;
        }

        .bqr-note strong {
          color: #465d82;
          font-size: 12px;
        }

        .bqr-note p {
          margin: 5px 0 0;
          color: #77869f;
          font-size: 11px;
          line-height: 1.6;
        }

        .bqr-results {
          margin-top: 22px;
        }

        .bqr-results-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          margin-bottom: 19px;
        }

        .bqr-results-header h3 {
          font-size: 19px;
        }

        .bqr-results-actions {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
        }

        .bqr-results-actions > button {
          min-height: 40px;
          padding: 0 16px;
          border: 1px solid var(--bqr-line);
          border-radius: 9px;
          background: #fff;
          color: #475366;
          font-size: 12px;
          font-weight: 800;
          cursor: pointer;
          white-space: nowrap;
        }

        .bqr-results-actions > button:last-child {
          border-color: var(--bqr-accent);
          color: #d94b13;
        }

        .bqr-results-actions > button:disabled {
          opacity: 0.55;
          cursor: wait;
        }

        .bqr-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
        }

        .bqr-card {
          min-width: 0;
          padding: 13px;
          border: 1px solid var(--bqr-line);
          border-radius: 14px;
          background: #fff;
          transition: border-color 0.2s, box-shadow 0.2s;
        }

        .bqr-card.selected {
          border-color: var(--bqr-accent);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.12);
        }

        .bqr-card-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          color: #677386;
          font-size: 11px;
          font-weight: 800;
          font-variant-numeric: tabular-nums;
        }

        .bqr-card-check {
          display: flex;
          align-items: center;
          gap: 8px;
          cursor: pointer;
        }

        .bqr-card-check input {
          width: 14px;
          height: 14px;
          accent-color: var(--bqr-accent);
        }

        .bqr-card .bqr-remove {
          display: grid;
          width: 26px;
          height: 26px;
          min-height: 0;
          padding: 0;
          place-items: center;
          border: 0;
          border-radius: 50%;
          background: #f3f5f8;
          color: #7a8494;
          font-size: 16px;
          line-height: 1;
          cursor: pointer;
        }

        .bqr-card .bqr-remove:hover {
          background: #ffe9e5;
          color: #bd392d;
        }

        .bqr-image-wrap {
          display: grid;
          min-height: 180px;
          margin-top: 10px;
          padding: 10px;
          place-items: center;
          border: 1px solid #edf0f4;
          border-radius: 10px;
          background: var(--bqr-soft);
        }

        .bqr-image-wrap img {
          display: block;
          width: 100%;
          max-width: 180px;
          height: auto;
          object-fit: contain;
        }

        .bqr-card-value {
          display: -webkit-box;
          min-height: 38px;
          margin: 12px 0;
          overflow: hidden;
          color: #677386;
          font-size: 11px;
          line-height: 1.6;
          overflow-wrap: anywhere;
          -webkit-box-orient: vertical;
          -webkit-line-clamp: 2;
        }

        .bqr-card-actions {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        }

        .bqr-card-actions button {
          min-height: 37px;
          border: 1px solid #e0e5ec;
          border-radius: 8px;
          background: #fff;
          color: #3d4859;
          font-size: 11px;
          font-weight: 800;
          cursor: pointer;
        }

        .bqr-card-actions button:first-child {
          border-color: var(--bqr-accent);
          background: var(--bqr-accent);
          color: #fff;
        }

        .bqr-card-actions button:first-child:hover {
          background: var(--bqr-accent-strong);
        }

        .bqr-card-actions button:last-child:hover {
          border-color: #ff9a78;
          color: #d94b13;
        }

        .bqr button:focus-visible,
        .bqr input:focus-visible,
        .bqr select:focus-visible,
        .bqr textarea:focus-visible {
          outline: 2px solid var(--bqr-accent);
          outline-offset: 2px;
        }

        @media (max-width: 900px) {
          .bqr-hero {
            grid-template-columns: 1fr;
          }

          .bqr-layout {
            grid-template-columns: 1fr;
          }

          .bqr-preview-panel {
            position: static;
          }

          .bqr-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        @media (max-width: 520px) {
          .bqr-hero {
            padding: 20px;
          }

          .bqr-panel,
          .bqr-preview-panel,
          .bqr-results {
            padding: 16px;
          }

          .bqr-color-grid,
          .bqr-two {
            grid-template-columns: 1fr;
            gap: 0;
          }

          .bqr-grid {
            grid-template-columns: 1fr;
          }

          .bqr-results-header,
          .bqr-preview-header {
            align-items: flex-start;
            flex-direction: column;
          }

          .bqr-results-actions {
            width: 100%;
          }

          .bqr-results-actions > button {
            flex: 1;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          * {
            transition: none !important;
            animation: none !important;
          }
        }
      `}</style>
    </ToolShell>
  );
}