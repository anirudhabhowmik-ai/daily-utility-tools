"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type Variant = "auto" | "standard" | "urlsafe";
type VariantUsed = "standard" | "urlsafe";
type ViewMode = "text" | "hex" | "details";
type FileKind = { label: string; mime: string; ext: string };

type DecodeOk = {
  bytes: Uint8Array;
  text: string | null;
  preview: string;
  isText: boolean;
  variantUsed: VariantUsed;
  paddingLabel: string;
  dataUriMime?: string;
  kind: FileKind;
};

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function startsWith(bytes: Uint8Array, sig: number[], offset = 0) {
  if (bytes.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i += 1) if (bytes[offset + i] !== sig[i]) return false;
  return true;
}

function ascii(bytes: Uint8Array, start: number, len: number) {
  let out = "";
  const end = Math.min(bytes.length, start + len);
  for (let i = start; i < end; i += 1) out += String.fromCharCode(bytes[i]);
  return out;
}

function extFromMime(mime: string) {
  const sub = (mime.split("/")[1] || "").split("+")[0].toLowerCase();
  const map: Record<string, string> = {
    plain: "txt",
    json: "json",
    xml: "xml",
    html: "html",
    "octet-stream": "bin",
    jpeg: "jpg",
    svg: "svg",
    mpeg: "mp3",
    quicktime: "mov",
  };
  return map[sub] || sub || "bin";
}

function detectKind(bytes: Uint8Array, text: string | null, dataUriMime?: string): FileKind {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return { label: "PNG image", mime: "image/png", ext: "png" };
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { label: "JPEG image", mime: "image/jpeg", ext: "jpg" };
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return { label: "GIF image", mime: "image/gif", ext: "gif" };
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return { label: "PDF document", mime: "application/pdf", ext: "pdf" };
  if (
    startsWith(bytes, [0x50, 0x4b, 0x03, 0x04]) ||
    startsWith(bytes, [0x50, 0x4b, 0x05, 0x06]) ||
    startsWith(bytes, [0x50, 0x4b, 0x07, 0x08])
  )
    return { label: "ZIP archive", mime: "application/zip", ext: "zip" };
  if (startsWith(bytes, [0x1f, 0x8b])) return { label: "GZIP archive", mime: "application/gzip", ext: "gz" };
  if (startsWith(bytes, [0x42, 0x4d])) return { label: "BMP image", mime: "image/bmp", ext: "bmp" };
  if (startsWith(bytes, [0x00, 0x00, 0x01, 0x00])) return { label: "ICO image", mime: "image/x-icon", ext: "ico" };
  if (startsWith(bytes, [0x49, 0x49, 0x2a, 0x00]) || startsWith(bytes, [0x4d, 0x4d, 0x00, 0x2a]))
    return { label: "TIFF image", mime: "image/tiff", ext: "tiff" };
  if (startsWith(bytes, [0x4f, 0x67, 0x67, 0x53])) return { label: "OGG media", mime: "audio/ogg", ext: "ogg" };
  if (startsWith(bytes, [0x66, 0x4c, 0x61, 0x43])) return { label: "FLAC audio", mime: "audio/flac", ext: "flac" };
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && ascii(bytes, 8, 4) === "WEBP")
    return { label: "WebP image", mime: "image/webp", ext: "webp" };
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && ascii(bytes, 8, 4) === "WAVE")
    return { label: "WAV audio", mime: "audio/wav", ext: "wav" };
  if (startsWith(bytes, [0x49, 0x44, 0x33]) || (bytes.length > 1 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0))
    return { label: "MP3 audio", mime: "audio/mpeg", ext: "mp3" };
  if (ascii(bytes, 4, 4) === "ftyp") return { label: "MP4 video", mime: "video/mp4", ext: "mp4" };
  if (startsWith(bytes, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) return { label: "RAR archive", mime: "application/vnd.rar", ext: "rar" };
  if (startsWith(bytes, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]))
    return { label: "7-Zip archive", mime: "application/x-7z-compressed", ext: "7z" };
  if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) return { label: "Matroska / WebM video", mime: "video/webm", ext: "webm" };
  if (startsWith(bytes, [0x7f, 0x45, 0x4c, 0x46])) return { label: "ELF executable", mime: "application/x-elf", ext: "elf" };
  if (startsWith(bytes, [0x00, 0x61, 0x73, 0x6d])) return { label: "WebAssembly module", mime: "application/wasm", ext: "wasm" };
  if (startsWith(bytes, [0x4d, 0x5a])) return { label: "Windows executable", mime: "application/vnd.microsoft.portable-executable", ext: "exe" };
  if (startsWith(bytes, [0x78, 0x9c]) || startsWith(bytes, [0x78, 0xda]) || startsWith(bytes, [0x78, 0x01]))
    return { label: "zlib stream", mime: "application/zlib", ext: "zlib" };
  if (startsWith(bytes, [0x75, 0x73, 0x74, 0x61, 0x72])) return { label: "TAR archive", mime: "application/x-tar", ext: "tar" };

  if (text) {
    const t = text.trimStart();
    if (/^[[{]/.test(t)) {
      try {
        JSON.parse(text);
        return { label: "JSON data", mime: "application/json", ext: "json" };
      } catch {
        /* not json */
      }
    }
    if (/^<\?xml/i.test(t)) return { label: "XML document", mime: "application/xml", ext: "xml" };
    if (/^<svg[\s>]/i.test(t)) return { label: "SVG image", mime: "image/svg+xml", ext: "svg" };
    if (/^<!doctype html/i.test(t) || /^<html[\s>]/i.test(t))
      return { label: "HTML document", mime: "text/html", ext: "html" };
  }
  if (dataUriMime) return { label: `Data URI payload`, mime: dataUriMime, ext: extFromMime(dataUriMime) };
  if (text !== null) return { label: "UTF-8 text", mime: "text/plain", ext: "txt" };
  return { label: "Binary data", mime: "application/octet-stream", ext: "bin" };
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 2 : 1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function hexDump(bytes: Uint8Array, limit = 4096) {
  const lines: string[] = [];
  const n = Math.min(bytes.length, limit);
  for (let i = 0; i < n; i += 16) {
    const chunk = bytes.subarray(i, Math.min(i + 16, n));
    const hex = Array.from(chunk, (b) => b.toString(16).padStart(2, "0")).join(" ").padEnd(47, " ");
    const asc = Array.from(chunk, (b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : ".")).join("");
    lines.push(`${i.toString(16).padStart(8, "0")}  ${hex}  |${asc}|`);
  }
  return { text: lines.join("\n"), truncated: bytes.length > limit };
}

/* ------------------------------------------------------------------ */
/*  Core decoder                                                       */
/* ------------------------------------------------------------------ */

function decodeBase64(
  rawInput: string,
  opts: { variant: Variant; allowMissingPadding: boolean },
): DecodeOk {
  let value = rawInput.trim();
  if (!value) throw new Error("Paste Base64 text to decode.");

  let dataUriMime: string | undefined;
  const dataUri = value.match(/^data:([^,;]*)(?:;[^,;]*)*;base64,/i);
  if (dataUri) {
    dataUriMime = (dataUri[1] || "application/octet-stream").trim() || "application/octet-stream";
    value = value.slice(dataUri[0].length);
  }

  value = value.replace(/[\s\u00a0]+/g, "");
  if (!value) throw new Error("No Base64 data found after removing whitespace.");

  let variantUsed: VariantUsed;
  if (opts.variant === "auto") variantUsed = /[-_]/.test(value) ? "urlsafe" : "standard";
  else variantUsed = opts.variant;

  if (variantUsed === "urlsafe") {
    value = value.replace(/-/g, "+").replace(/_/g, "/");
  } else if (/[-_]/.test(value)) {
    throw new Error('Found URL-safe characters ("-" or "_"). Switch the variant to URL-safe, or leave it on Auto.');
  }

  const badIndex = value.search(/[^A-Za-z0-9+/=]/);
  if (badIndex !== -1) {
    throw new Error(
      `Invalid character "${value[badIndex]}" at position ${badIndex + 1}. Base64 allows A–Z, a–z, 0–9, "+", "/" and trailing "=" padding.`,
    );
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) {
    throw new Error('Padding ("=") may only appear at the very end, at most twice.');
  }

  const unpadded = value.replace(/=+$/, "");
  const suppliedPad = value.length - unpadded.length;

  if (suppliedPad && value.length % 4 !== 0) {
    throw new Error("Padded Base64 must have a total length divisible by 4.");
  }

  const remainder = unpadded.length % 4;
  if (remainder === 1) {
    throw new Error("Invalid Base64 length — one leftover character cannot form a complete byte.");
  }
  const expectedPad = remainder === 0 ? 0 : 4 - remainder;

  if (suppliedPad !== expectedPad) {
    if (suppliedPad) {
      throw new Error(
        `Incorrect padding: expected ${expectedPad} "=" character${expectedPad === 1 ? "" : "s"} but found ${suppliedPad}.`,
      );
    }
    if (!opts.allowMissingPadding) {
      throw new Error(
        `Missing ${expectedPad} "=" padding character${expectedPad === 1 ? "" : "s"}. Enable “Auto-add padding” to decode anyway.`,
      );
    }
  }

  const normalized = unpadded + "=".repeat(expectedPad);
  let binary: string;
  try {
    binary = atob(normalized);
  } catch {
    throw new Error("This is not decodable Base64 data.");
  }

  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);

  let text: string | null = null;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = null;
  }
  const preview = text ?? new TextDecoder("utf-8", { fatal: false }).decode(bytes);

  const paddingLabel = expectedPad === 0 ? "Not required" : suppliedPad === expectedPad ? "Present" : "Auto-added";

  return {
    bytes,
    text,
    preview,
    isText: text !== null,
    variantUsed,
    paddingLabel,
    dataUriMime,
    kind: detectKind(bytes, text, dataUriMime),
  };
}

/* ------------------------------------------------------------------ */
/*  Samples                                                            */
/* ------------------------------------------------------------------ */

const SAMPLES: { label: string; value: string }[] = [
  { label: "Hello, World!", value: "SGVsbG8sIFdvcmxkIQ==" },
  { label: "JSON", value: "eyJtZXNzYWdlIjoiSGVsbG8ifQ==" },
  { label: "PNG 1×1", value: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" },
  { label: "URL-safe", value: "-_-_" },
  { label: "No padding", value: "SGVsbG8gV29ybGQ" },
  { label: "Data URI", value: "data:text/plain;base64,SGVsbG8gZnJvbSBhIGRhdGEgVVJJ" },
];

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function Base64Decoder() {
  const [input, setInput] = useState("");
  const [result, setResult] = useState<DecodeOk | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [variant, setVariant] = useState<Variant>("auto");
  const [autoPad, setAutoPad] = useState(true);
  const [autoDecode, setAutoDecode] = useState(true);
  const [view, setView] = useState<ViewMode>("text");
  const [dragging, setDragging] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);

  const runDecode = useCallback(
    (raw: string) => {
      if (!raw.trim()) {
        setResult(null);
        setError("");
        setStatus("");
        return;
      }
      try {
        const decoded = decodeBase64(raw, { variant, allowMissingPadding: autoPad });
        setResult(decoded);
        setError("");
        setStatus(
          `Decoded ${decoded.bytes.length.toLocaleString()} byte${decoded.bytes.length === 1 ? "" : "s"} locally${
            decoded.isText ? " as UTF-8 text" : " — binary output ready to download"
          }.`,
        );
      } catch (e) {
        setResult(null);
        setError(e instanceof Error ? e.message : "The input could not be decoded.");
        setStatus("");
      }
    },
    [variant, autoPad],
  );

  /* Live decoding */
  useEffect(() => {
    if (!autoDecode) return;
    const id = window.setTimeout(() => {
      if (!input.trim()) {
        setResult(null);
        setError("");
        setStatus("");
        return;
      }
      runDecode(input);
    }, 250);
    return () => window.clearTimeout(id);
  }, [input, autoDecode, runDecode]);

  const reset = () => {
    setInput("");
    setResult(null);
    setError("");
    setStatus("");
    setVariant("auto");
    setAutoPad(true);
    setAutoDecode(true);
    setView("text");
  };

  /* -------- actions -------- */

  const loadValue = (value: string) => {
    setInput(value);
    setView("text");
    runDecode(value);
  };

  const copy = async (value: string, label: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setStatus(`${label} copied to clipboard.`);
      setError("");
    } catch {
      setError("Clipboard access is blocked by the browser. Select the text and copy manually.");
    }
  };

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setError("Your clipboard is empty.");
        return;
      }
      loadValue(text);
    } catch {
      setError("Clipboard read permission was denied. Paste with Ctrl/Cmd + V instead.");
    }
  };

  const downloadBytes = () => {
    if (!result) return;
    const copyBytes = new Uint8Array(result.bytes.byteLength);
    copyBytes.set(result.bytes);
    const url = URL.createObjectURL(new Blob([copyBytes.buffer], { type: result.kind.mime }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `decoded.${result.kind.ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setStatus(`Downloaded ${formatBytes(result.bytes.length)} as decoded.${result.kind.ext}.`);
  };

  const downloadText = () => {
    if (!result?.text) return;
    const url = URL.createObjectURL(new Blob([result.text], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "decoded.txt";
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setStatus("Downloaded decoded text as decoded.txt.");
  };

  const decodeAgain = () => {
    const next = result?.text?.trim();
    if (!next) return;
    setInput(next);
    setStatus("Loaded the decoded text back into the input and decoded it again.");
    runDecode(next);
  };

  const readFile = async (file: File) => {
    if (file.size > 15 * 1024 * 1024) {
      setError("That file is larger than 15 MB. Open it in an editor and paste the Base64 text instead.");
      return;
    }
    try {
      const text = await file.text();
      loadValue(text);
      setStatus(`Loaded “${file.name}” (${formatBytes(file.size)}) and decoded it locally.`);
    } catch {
      setError("That file could not be read.");
    }
  };

  /* -------- derived -------- */

  const hex = useMemo(() => (result ? hexDump(result.bytes) : null), [result]);

  const canDecodeAgain = useMemo(() => {
    const t = result?.text?.trim();
    if (!t) return false;
    const clean = t.replace(/\s+/g, "");
    return clean.length >= 8 && clean.length % 4 !== 1 && /^[A-Za-z0-9+/=_-]+$/.test(clean);
  }, [result]);

  const symbols = input.replace(/\s+/g, "").length;
  const firstBytes = result
    ? Array.from(result.bytes.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join(" ")
    : "";

  const inputState = !input.trim() ? "empty" : result ? "ok" : "bad";

  return (
    <ToolShell title="Base64 Decoder" wide onReset={reset}>
      <style>{styles}</style>

      <div className="b64-root">
        {/* Hero */}
        <header className="b64-hero">
          <div>
            <span className="b64-eyebrow">
              <i className="b64-dot-accent" /> BASE64 DECODER · PRIVATE BY DESIGN
            </span>
            <p className="b64-sub">
              Decode standard or URL-safe Base64 into readable UTF-8 text, inspect the raw bytes, and download the
              exact binary output — all processed inside your browser.
            </p>
          </div>
          <span className="b64-pill">
            <i className="b64-dot-accent" /> Runs 100% locally
          </span>
        </header>

        {/* Stats */}
        <div className="b64-stats">
          <div className="b64-stat">
            <span>Input characters</span>
            <strong>{input.length.toLocaleString()}</strong>
          </div>
          <div className="b64-stat">
            <span>Base64 symbols</span>
            <strong>{symbols.toLocaleString()}</strong>
          </div>
          <div className="b64-stat">
            <span>Decoded size</span>
            <strong>{result ? formatBytes(result.bytes.length) : "—"}</strong>
          </div>
          <div className="b64-stat">
            <span>Detected type</span>
            <strong>{result ? result.kind.label : "—"}</strong>
          </div>
        </div>

        <div className="b64-grid">
          {/* ---------------- Input ---------------- */}
          <section className="b64-card">
            <div className="b64-card-head">
              <h3>Base64 source</h3>
              <div className="b64-tools">
                <button type="button" className="b64-ghost" onClick={() => void pasteFromClipboard()}>
                  Paste
                </button>
                <button type="button" className="b64-ghost" onClick={() => fileRef.current?.click()}>
                  Upload
                </button>
                <button type="button" className="b64-ghost" onClick={reset}>
                  Clear
                </button>
              </div>
            </div>

            <input
              ref={fileRef}
              type="file"
              accept=".txt,.b64,.base64,text/*"
              className="b64-hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void readFile(file);
                e.target.value = "";
              }}
            />

            <div
              className={`b64-drop${dragging ? " is-drag" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void readFile(file);
              }}
            >
              <textarea
                className="b64-input"
                rows={12}
                value={input}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                placeholder={"Paste Base64 here…\n\nSGVsbG8sIFdvcmxkIQ=="}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    runDecode(input);
                  }
                }}
              />
              {dragging && <div className="b64-drop-overlay">Drop a .txt or .b64 file to decode</div>}
            </div>

            <div className="b64-input-foot">
              <span>
                {symbols.toLocaleString()} Base64 symbol{symbols === 1 ? "" : "s"} · whitespace ignored
              </span>
              <span className={`b64-badge b64-badge--${inputState}`}>
                {inputState === "empty" ? "Waiting for input" : inputState === "ok" ? "Valid Base64" : "Needs attention"}
              </span>
            </div>

            <div className="b64-chips">
              <span className="b64-chips-label">Try:</span>
              {SAMPLES.map((s) => (
                <button key={s.label} type="button" className="b64-chip" onClick={() => loadValue(s.value)}>
                  {s.label}
                </button>
              ))}
            </div>

            <div className="b64-options">
              <div className="b64-option-row">
                <span className="b64-option-label">Variant</span>
                <div className="b64-seg" role="group" aria-label="Base64 variant">
                  {(["auto", "standard", "urlsafe"] as Variant[]).map((v) => (
                    <button
                      key={v}
                      type="button"
                      className={variant === v ? "is-active" : ""}
                      aria-pressed={variant === v}
                      onClick={() => {
                        setVariant(v);
                        if (input.trim()) window.setTimeout(() => runDecode(input), 0);
                      }}
                    >
                      {v === "auto" ? "Auto" : v === "standard" ? "Standard" : "URL-safe"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="b64-toggle-row">
                <label className="b64-switch">
                  <input type="checkbox" checked={autoDecode} onChange={(e) => setAutoDecode(e.target.checked)} />
                  <span className="b64-track">
                    <span className="b64-thumb" />
                  </span>
                  Live decode
                </label>
                <label className="b64-switch">
                  <input type="checkbox" checked={autoPad} onChange={(e) => setAutoPad(e.target.checked)} />
                  <span className="b64-track">
                    <span className="b64-thumb" />
                  </span>
                  Auto-add padding
                </label>
              </div>
            </div>

            <button type="button" className="b64-primary" onClick={() => runDecode(input)}>
              Decode Base64
              <span className="b64-kbd">⌘ / Ctrl + ⏎</span>
            </button>
          </section>

          {/* ---------------- Output ---------------- */}
          <section className="b64-card">
            <div className="b64-card-head">
              <h3>Decoded result</h3>
              <div className="b64-seg" role="group" aria-label="Result view">
                {(["text", "hex", "details"] as ViewMode[]).map((v) => (
                  <button
                    key={v}
                    type="button"
                    className={view === v ? "is-active" : ""}
                    aria-pressed={view === v}
                    onClick={() => setView(v)}
                  >
                    {v === "text" ? "Text" : v === "hex" ? "Hex" : "Details"}
                  </button>
                ))}
              </div>
            </div>

            {view === "text" && (
              <textarea
                className="b64-input b64-output"
                rows={12}
                readOnly
                spellCheck={false}
                value={result ? result.preview : ""}
                placeholder="Decoded UTF-8 text appears here. Binary results are preserved in the Download button."
              />
            )}

            {view === "hex" && (
              <pre className="b64-hex">{hex && hex.text ? hex.text : "Decode something to inspect its bytes."}</pre>
            )}

            {view === "details" && (
              <div className="b64-details">
                {result ? (
                  <>
                    <div className="b64-detail">
                      <span>Detected type</span>
                      <strong>{result.kind.label}</strong>
                    </div>
                    <div className="b64-detail">
                      <span>MIME</span>
                      <strong>{result.kind.mime}</strong>
                    </div>
                    <div className="b64-detail">
                      <span>Decoded size</span>
                      <strong>
                        {formatBytes(result.bytes.length)} · {result.bytes.length.toLocaleString()} bytes
                      </strong>
                    </div>
                    <div className="b64-detail">
                      <span>UTF-8 text</span>
                      <strong>{result.isText ? "Valid" : "Not valid"}</strong>
                    </div>
                    <div className="b64-detail">
                      <span>Encoding</span>
                      <strong>{result.variantUsed === "urlsafe" ? "URL-safe" : "Standard"}</strong>
                    </div>
                    <div className="b64-detail">
                      <span>Padding</span>
                      <strong>{result.paddingLabel}</strong>
                    </div>
                    {result.dataUriMime && (
                      <div className="b64-detail">
                        <span>Data URI MIME</span>
                        <strong>{result.dataUriMime}</strong>
                      </div>
                    )}
                    <div className="b64-detail b64-detail--wide">
                      <span>First bytes</span>
                      <strong className="b64-mono">{firstBytes || "—"}</strong>
                    </div>
                  </>
                ) : (
                  <p className="b64-empty">Decode something to see type, size and byte-level details.</p>
                )}
              </div>
            )}

            {hex?.truncated && view === "hex" && (
              <p className="b64-hint">Hex preview limited to the first 4,096 bytes — the download contains everything.</p>
            )}

            <div className="b64-actions">
              <button
                type="button"
                className="b64-ghost"
                disabled={!result?.isText}
                onClick={() => void copy(result?.text ?? "", "Decoded text")}
              >
                Copy text
              </button>
              <button
                type="button"
                className="b64-ghost"
                disabled={!hex?.text}
                onClick={() => void copy(hex?.text ?? "", "Hex dump")}
              >
                Copy hex
              </button>
              <button type="button" className="b64-ghost" disabled={!result} onClick={downloadBytes}>
                Download bytes
              </button>
              <button type="button" className="b64-ghost" disabled={!result?.isText} onClick={downloadText}>
                Download .txt
              </button>
              <button type="button" className="b64-ghost" disabled={!canDecodeAgain} onClick={decodeAgain}>
                Decode again
              </button>
            </div>

            {(error || status) && (
              <p className={`b64-msg ${error ? "is-error" : "is-ok"}`} role={error ? "alert" : "status"}>
                <span className="b64-msg-icon">{error ? "!" : "✓"}</span>
                {error || status}
              </p>
            )}

            {result && !result.isText && (
              <p className="b64-hint">
                This payload is not valid UTF-8 text. The bytes are preserved exactly — use <b>Download bytes</b> to
                save them as <code>decoded.{result.kind.ext}</code>.
              </p>
            )}

            <p className="b64-hint">
              Nothing is uploaded. Whitespace is ignored, padding is validated, and URL-safe characters are handled
              automatically.
            </p>
          </section>
        </div>
      </div>
    </ToolShell>
  );
}

/* ------------------------------------------------------------------ */
/*  Styles                                                             */
/* ------------------------------------------------------------------ */

const styles = `
.b64-root{
  --b64-accent:#ff5a1f;
  --b64-accent-2:#e64a14;
  --b64-ink:#171310;
  --b64-muted:#6f665d;
  --b64-line:#e9e3dc;
  --b64-bg:#ffffff;
  --b64-soft:#fbf8f5;
  --b64-radius:16px;
  display:flex;
  flex-direction:column;
  gap:16px;
  color:var(--b64-ink);
  font-size:14px;
  line-height:1.5;
}
@media (prefers-color-scheme: dark){
  .b64-root{
    --b64-ink:#f6f2ee;
    --b64-muted:#a79c92;
    --b64-line:#2c2621;
    --b64-bg:#171310;
    --b64-soft:#1e1915;
  }
}
.b64-root *{box-sizing:border-box;}

.b64-hero{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;flex-wrap:wrap;}
.b64-eyebrow{display:inline-flex;align-items:center;gap:8px;font-size:10.5px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--b64-accent-2);}
.b64-sub{margin:6px 0 0;max-width:62ch;color:var(--b64-muted);font-size:13.5px;}
.b64-dot-accent{width:7px;height:7px;border-radius:50%;background:linear-gradient(135deg,#ff5a1f,#e64a14);display:inline-block;box-shadow:0 0 0 3px rgba(255,90,31,.16);}
.b64-pill{display:inline-flex;align-items:center;gap:8px;padding:7px 13px;border-radius:999px;font-size:11.5px;font-weight:700;color:var(--b64-accent-2);background:rgba(255,90,31,.09);border:1px solid rgba(255,90,31,.26);white-space:nowrap;}

.b64-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;}
.b64-stat{background:var(--b64-soft);border:1px solid var(--b64-line);border-radius:12px;padding:10px 13px;min-width:0;}
.b64-stat span{display:block;font-size:9.5px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--b64-muted);margin-bottom:2px;}
.b64-stat strong{display:block;font-size:15px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}

.b64-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:16px;align-items:start;}
.b64-card{background:var(--b64-bg);border:1px solid var(--b64-line);border-radius:var(--b64-radius);padding:16px;display:flex;flex-direction:column;gap:13px;box-shadow:0 1px 2px rgba(23,19,16,.04),0 18px 40px -30px rgba(23,19,16,.55);min-width:0;}
.b64-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;}
.b64-card-head h3{margin:0;font-size:14px;font-weight:800;letter-spacing:-.01em;}
.b64-tools{display:flex;gap:6px;flex-wrap:wrap;}

.b64-ghost{
  border:1px solid var(--b64-line);background:var(--b64-bg);color:var(--b64-ink);
  border-radius:10px;padding:7px 12px;font-size:12px;font-weight:700;cursor:pointer;
  transition:border-color .18s,color .18s,background .18s,transform .12s;
}
.b64-ghost:hover:not(:disabled){border-color:var(--b64-accent);color:var(--b64-accent-2);background:rgba(255,90,31,.06);}
.b64-ghost:active:not(:disabled){transform:translateY(1px);}
.b64-ghost:disabled{opacity:.42;cursor:not-allowed;}
.b64-ghost:focus-visible{outline:none;box-shadow:0 0 0 3px rgba(255,90,31,.28);}

.b64-hidden{display:none;}

.b64-drop{position:relative;border-radius:12px;}
.b64-drop.is-drag .b64-input{border-color:var(--b64-accent);border-style:dashed;background:rgba(255,90,31,.05);}
.b64-drop-overlay{
  position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
  border-radius:12px;font-size:13px;font-weight:700;color:var(--b64-accent-2);
  background:rgba(255,90,31,.08);border:2px dashed rgba(255,90,31,.55);pointer-events:none;
}

.b64-input{
  width:100%;min-height:230px;resize:vertical;border:1px solid var(--b64-line);
  border-radius:12px;padding:13px 14px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;
  font-size:12.5px;line-height:1.65;background:var(--b64-bg);color:var(--b64-ink);
  outline:none;transition:border-color .18s,box-shadow .18s;
}
.b64-input::placeholder{color:var(--b64-muted);opacity:.75;}
.b64-input:focus{border-color:var(--b64-accent);box-shadow:0 0 0 3px rgba(255,90,31,.14);}
.b64-output{background:var(--b64-soft);}

.b64-input-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:11.5px;color:var(--b64-muted);}
.b64-badge{font-size:10.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;padding:4px 9px;border-radius:999px;border:1px solid transparent;}
.b64-badge--empty{background:rgba(120,113,108,.1);border-color:rgba(120,113,108,.22);color:var(--b64-muted);}
.b64-badge--ok{background:rgba(16,185,129,.1);border-color:rgba(16,185,129,.3);color:#0b7a5b;}
.b64-badge--bad{background:rgba(220,38,38,.1);border-color:rgba(220,38,38,.3);color:#b91c1c;}

.b64-chips{display:flex;flex-wrap:wrap;align-items:center;gap:6px;}
.b64-chips-label{font-size:11px;font-weight:700;color:var(--b64-muted);text-transform:uppercase;letter-spacing:.1em;margin-right:2px;}
.b64-chip{
  border:1px dashed var(--b64-line);background:transparent;color:var(--b64-muted);
  border-radius:999px;padding:5px 11px;font-size:11.5px;font-weight:700;cursor:pointer;
  transition:border-color .18s,color .18s,background .18s;
}
.b64-chip:hover{border-color:var(--b64-accent);color:var(--b64-accent-2);background:rgba(255,90,31,.06);}
.b64-chip:focus-visible{outline:none;box-shadow:0 0 0 3px rgba(255,90,31,.28);}

.b64-options{display:flex;flex-direction:column;gap:11px;padding:12px;border:1px solid var(--b64-line);border-radius:12px;background:var(--b64-soft);}
.b64-option-row{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;}
.b64-option-label{font-size:11px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--b64-muted);}
.b64-toggle-row{display:flex;gap:18px;flex-wrap:wrap;}

.b64-seg{display:inline-flex;gap:2px;padding:3px;border-radius:999px;background:var(--b64-soft);border:1px solid var(--b64-line);}
.b64-seg button{
  border:0;background:transparent;padding:6px 13px;border-radius:999px;cursor:pointer;
  font-size:11.5px;font-weight:700;color:var(--b64-muted);transition:background .18s,color .18s,box-shadow .18s;
}
.b64-seg button:hover{color:var(--b64-accent-2);}
.b64-seg button.is-active{
  background:linear-gradient(135deg,#ff5a1f,#e64a14);color:#fff;
  box-shadow:0 6px 16px -10px rgba(255,90,31,1);
}
.b64-seg button:focus-visible{outline:none;box-shadow:0 0 0 3px rgba(255,90,31,.3);}

.b64-switch{position:relative;display:inline-flex;align-items:center;gap:9px;font-size:12.5px;font-weight:600;color:var(--b64-muted);cursor:pointer;user-select:none;}
.b64-switch input{position:absolute;opacity:0;width:0;height:0;}
.b64-track{position:relative;width:36px;height:20px;border-radius:999px;background:#d9d2ca;transition:background .2s;flex:0 0 auto;}
.b64-switch input:checked + .b64-track{background:linear-gradient(135deg,#ff5a1f,#e64a14);}
.b64-thumb{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .2s;box-shadow:0 1px 3px rgba(0,0,0,.35);}
.b64-switch input:checked + .b64-track .b64-thumb{transform:translateX(16px);}
.b64-switch input:focus-visible + .b64-track{box-shadow:0 0 0 3px rgba(255,90,31,.3);}

.b64-primary{
  display:flex;align-items:center;justify-content:center;gap:10px;
  border:0;border-radius:12px;padding:13px 20px;font-size:14px;font-weight:800;color:#fff;
  background:linear-gradient(135deg,#ff5a1f,#e64a14);cursor:pointer;
  box-shadow:0 12px 28px -14px rgba(255,90,31,.95);
  transition:transform .15s,box-shadow .15s,filter .15s;
}
.b64-primary:hover{transform:translateY(-1px);box-shadow:0 16px 32px -14px rgba(255,90,31,1);filter:brightness(1.03);}
.b64-primary:active{transform:translateY(0);}
.b64-primary:focus-visible{outline:none;box-shadow:0 0 0 3px rgba(255,90,31,.35),0 12px 28px -14px rgba(255,90,31,.95);}
.b64-kbd{font-size:10.5px;font-weight:700;padding:3px 8px;border-radius:999px;background:rgba(255,255,255,.2);letter-spacing:.02em;}

.b64-hex{
  margin:0;min-height:230px;max-height:440px;overflow:auto;
  background:var(--b64-soft);border:1px solid var(--b64-line);border-radius:12px;padding:13px 14px;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;
  font-size:11.5px;line-height:1.6;white-space:pre;color:var(--b64-ink);
}

.b64-details{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;min-height:230px;align-content:start;}
.b64-detail{background:var(--b64-soft);border:1px solid var(--b64-line);border-radius:12px;padding:10px 12px;min-width:0;}
.b64-detail--wide{grid-column:1 / -1;}
.b64-detail span{display:block;font-size:9.5px;font-weight:800;letter-spacing:.11em;text-transform:uppercase;color:var(--b64-muted);margin-bottom:3px;}
.b64-detail strong{display:block;font-size:12.5px;font-weight:700;word-break:break-word;}
.b64-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;letter-spacing:.02em;}
.b64-empty{margin:0;color:var(--b64-muted);font-size:13px;grid-column:1 / -1;}

.b64-actions{display:flex;flex-wrap:wrap;gap:7px;}

.b64-msg{
  display:flex;align-items:flex-start;gap:9px;margin:0;padding:10px 12px;border-radius:10px;
  font-size:12.5px;font-weight:600;border:1px solid transparent;
}
.b64-msg-icon{
  flex:0 0 auto;width:17px;height:17px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;
  font-size:11px;font-weight:900;color:#fff;margin-top:1px;
}
.b64-msg.is-error{background:rgba(220,38,38,.08);border-color:rgba(220,38,38,.26);color:#b91c1c;}
.b64-msg.is-error .b64-msg-icon{background:#dc2626;}
.b64-msg.is-ok{background:rgba(16,185,129,.09);border-color:rgba(16,185,129,.28);color:#047857;}
.b64-msg.is-ok .b64-msg-icon{background:#059669;}

.b64-hint{margin:0;font-size:11.5px;line-height:1.55;color:var(--b64-muted);}
.b64-hint code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;padding:1px 5px;border-radius:5px;background:rgba(255,90,31,.1);color:var(--b64-accent-2);}

@media (max-width:640px){
  .b64-grid{grid-template-columns:1fr;}
  .b64-input{min-height:180px;}
  .b64-primary{width:100%;}
}
@media (prefers-reduced-motion:reduce){
  .b64-root *{transition:none !important;animation:none !important;}
}
`;