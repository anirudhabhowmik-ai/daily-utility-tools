"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent, KeyboardEvent } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Mode = "encode" | "decode";
type EncodeCharset = "utf-8" | "utf-16le" | "utf-16be" | "latin1";
type DecodeCharset = "utf-8" | "utf-8-lenient" | "utf-16le" | "latin1";
type Separator = "space" | "none" | "comma" | "newline";
type FormatKey = "binary" | "hex" | "decimal" | "octal" | "base64" | "escaped";

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

const SEPARATORS: { value: Separator; label: string }[] = [
  { value: "space", label: "Spaces — 01001000 01101001" },
  { value: "none", label: "Continuous — 0100100001101001" },
  { value: "comma", label: "Commas — 01001000,01101001" },
  { value: "newline", label: "One byte per line" },
];

const SEPARATOR_JOINER: Record<Separator, string> = {
  space: " ",
  none: "",
  comma: ",",
  newline: "\n",
};

const ENCODE_CHARSETS: { value: EncodeCharset; label: string }[] = [
  { value: "utf-8", label: "UTF-8 (recommended)" },
  { value: "utf-16le", label: "UTF-16 LE" },
  { value: "utf-16be", label: "UTF-16 BE" },
  { value: "latin1", label: "Latin-1 / ASCII" },
];

const DECODE_CHARSETS: { value: DecodeCharset; label: string }[] = [
  { value: "utf-8", label: "UTF-8 (strict)" },
  { value: "utf-8-lenient", label: "UTF-8 (lenient)" },
  { value: "utf-16le", label: "UTF-16 LE" },
  { value: "latin1", label: "Latin-1 / ASCII" },
];

const FORMAT_TABS: { value: FormatKey; label: string }[] = [
  { value: "binary", label: "Binary" },
  { value: "hex", label: "Hex" },
  { value: "decimal", label: "Decimal" },
  { value: "octal", label: "Octal" },
  { value: "base64", label: "Base64" },
  { value: "escaped", label: "Escaped" },
];

const SAMPLE_TEXT = "Hello, world! 👋 Café ☕ — 日本語";
const SAMPLE_BINARY = "01001000 01100101 01101100 01101100 01101111 00100001";

const INSPECTOR_PAGE = 256;
const INSPECTOR_MAX = 20000;
const MAX_FORMAT_BYTES = 100000;
const MAX_FILE_BYTES = 2 * 1024 * 1024;

/* ------------------------------------------------------------------ */
/* Pure helpers                                                        */
/* ------------------------------------------------------------------ */

function encodeText(text: string, charset: EncodeCharset): Uint8Array {
  switch (charset) {
    case "utf-16le":
    case "utf-16be": {
      const out = new Uint8Array(text.length * 2);
      for (let i = 0; i < text.length; i += 1) {
        const code = text.charCodeAt(i);
        const low = code & 0xff;
        const high = (code >> 8) & 0xff;
        out[i * 2] = charset === "utf-16le" ? low : high;
        out[i * 2 + 1] = charset === "utf-16le" ? high : low;
      }
      return out;
    }
    case "latin1": {
      const out = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i += 1) {
        const code = text.charCodeAt(i);
        if (code > 0xff) {
          throw new Error(
            `"${text[i]}" (U+${code.toString(16).toUpperCase().padStart(4, "0")}) cannot be represented in Latin-1. Switch to UTF-8.`,
          );
        }
        out[i] = code;
      }
      return out;
    }
    default:
      return new TextEncoder().encode(text);
  }
}

function decodeText(bytes: Uint8Array, charset: DecodeCharset): string {
  if (charset === "latin1") {
    let out = "";
    const CHUNK = 8192;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    return out;
  }
  if (charset === "utf-16le") {
    return new TextDecoder("utf-16le").decode(bytes);
  }
  return new TextDecoder("utf-8", { fatal: charset === "utf-8" }).decode(bytes);
}

function toBinary(bytes: Uint8Array, joiner: string): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 1) {
    parts.push(bytes[i].toString(2).padStart(8, "0"));
  }
  return parts.join(joiner);
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(binary);
}

function parseBinary(raw: string, padPartial: boolean): { bytes: Uint8Array; paddedBits: number } {
  const cleaned = raw.replace(/[\s,_\-:.|]/g, "");
  if (!cleaned) throw new Error("Enter binary digits (0s and 1s) to decode.");

  const invalid = cleaned.match(/[^01]/);
  if (invalid) {
    throw new Error(`"${invalid[0]}" is not a binary digit. Use only 0s, 1s and separators.`);
  }

  let bits = cleaned;
  let paddedBits = 0;
  const remainder = bits.length % 8;
  if (remainder !== 0) {
    if (!padPartial) {
      throw new Error(
        `Binary length (${bits.length}) is not a multiple of 8 — ${remainder} bit(s) left over. Enable “Pad incomplete byte” or fix the input.`,
      );
    }
    paddedBits = 8 - remainder;
    bits = bits.padStart(bits.length + paddedBits, "0");
  }

  const bytes = new Uint8Array(bits.length / 8);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  }
  return { bytes, paddedBits };
}

function downloadText(content: string, filename: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function TextToBinaryConverter() {
  const [mode, setMode] = useState<Mode>("encode");
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const [encodeCharset, setEncodeCharset] = useState<EncodeCharset>("utf-8");
  const [decodeCharset, setDecodeCharset] = useState<DecodeCharset>("utf-8");
  const [separator, setSeparator] = useState<Separator>("space");
  const [padPartial, setPadPartial] = useState(true);
  const [autoConvert, setAutoConvert] = useState(true);

  const [tab, setTab] = useState<FormatKey>("binary");
  const [showAllBytes, setShowAllBytes] = useState(false);
  const [toast, setToast] = useState("");

  const toastTimer = useRef<number | null>(null);

  /* -------------------------- toast -------------------------- */

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2200);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    },
    [],
  );

  /* ------------------------ conversion ----------------------- */

  const convert = useCallback(() => {
    const raw = input;
    if (!raw.trim()) {
      setOutput("");
      setBytes(null);
      setStatus("");
      setError("Enter text or binary data first.");
      return;
    }

    try {
      if (mode === "encode") {
        const encoded = encodeText(raw, encodeCharset);
        setBytes(encoded);
        setOutput(toBinary(encoded, SEPARATOR_JOINER[separator]));
        setError("");
        setStatus(
          `Encoded ${encoded.length.toLocaleString()} byte${encoded.length === 1 ? "" : "s"} · ${(
            encoded.length * 8
          ).toLocaleString()} bits · ${ENCODE_CHARSETS.find((c) => c.value === encodeCharset)?.label}`,
        );
        setShowAllBytes(false);
        return;
      }

      const { bytes: decodedBytes, paddedBits } = parseBinary(raw, padPartial);
      const text = decodeText(decodedBytes, decodeCharset);
      setBytes(decodedBytes);
      setOutput(text);
      setError("");
      setStatus(
        `Decoded ${decodedBytes.length.toLocaleString()} byte${
          decodedBytes.length === 1 ? "" : "s"
        } · ${DECODE_CHARSETS.find((c) => c.value === decodeCharset)?.label}${
          paddedBits ? ` · padded ${paddedBits} bit${paddedBits === 1 ? "" : "s"}` : ""
        }`,
      );
      setShowAllBytes(false);
    } catch (caught) {
      setOutput("");
      setBytes(null);
      setStatus("");
      setError(caught instanceof Error ? caught.message : "The input could not be converted.");
    }
  }, [input, mode, encodeCharset, decodeCharset, separator, padPartial]);

  /* ---------------------- auto conversion -------------------- */

  useEffect(() => {
    if (!autoConvert) return;
    if (!input.trim()) {
      setOutput("");
      setBytes(null);
      setError("");
      setStatus("");
      return;
    }
    const timer = window.setTimeout(() => convert(), 250);
    return () => window.clearTimeout(timer);
  }, [autoConvert, convert, input]);

  /* ------------- invalidate stale results (manual) ------------ */

  useEffect(() => {
    if (autoConvert) return;
    setOutput("");
    setBytes(null);
  }, [autoConvert, input, mode, encodeCharset, decodeCharset, separator, padPartial]);

  /* --------------------------- actions ----------------------- */

  const reset = useCallback(() => {
    setInput("");
    setOutput("");
    setBytes(null);
    setError("");
    setStatus("");
    setMode("encode");
    setShowAllBytes(false);
  }, []);

  function changeMode(next: Mode) {
    if (next === mode) return;
    setMode(next);
    setOutput("");
    setBytes(null);
    setError("");
    setStatus("");
    setShowAllBytes(false);
  }

  function swap() {
    if (!output) return;
    const nextMode: Mode = mode === "encode" ? "decode" : "encode";
    setInput(output);
    setMode(nextMode);
    setError("");
    setStatus("");
    if (!autoConvert) {
      setOutput("");
      setBytes(null);
    }
  }

  function loadSample() {
    setInput(mode === "encode" ? SAMPLE_TEXT : SAMPLE_BINARY);
    setError("");
    setStatus("");
  }

  async function copy(value: string, label: string) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setError("");
      showToast(`${label} copied`);
    } catch {
      setError("Clipboard access is unavailable in this browser.");
    }
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      setInput(text);
      setError("");
      setStatus("Pasted from clipboard.");
    } catch {
      setError("Clipboard read is blocked. Use Ctrl/⌘ + V instead.");
    }
  }

  function handleDrop(event: DragEvent<HTMLTextAreaElement>) {
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    event.preventDefault();
    if (file.size > MAX_FILE_BYTES) {
      setError("That file is larger than 2 MB. Please use a smaller text file.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setInput(String(reader.result ?? ""));
      setError("");
      setStatus(`Loaded “${file.name}”.`);
    };
    reader.onerror = () => setError("That file could not be read.");
    reader.readAsText(file);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      convert();
    }
  }

  /* ------------------------ derived data ---------------------- */

  const formatValues = useMemo(() => {
    if (!bytes || bytes.length === 0 || bytes.length > MAX_FORMAT_BYTES) return null;

    const hex: string[] = [];
    const dec: string[] = [];
    const oct: string[] = [];
    const esc: string[] = [];

    for (let i = 0; i < bytes.length; i += 1) {
      const byte = bytes[i];
      hex.push(byte.toString(16).padStart(2, "0").toUpperCase());
      dec.push(String(byte));
      oct.push(byte.toString(8).padStart(3, "0"));
      esc.push(`\\x${byte.toString(16).padStart(2, "0").toUpperCase()}`);
    }

    return {
      binary: toBinary(bytes, SEPARATOR_JOINER[separator]),
      hex: hex.join(" "),
      decimal: dec.join(" "),
      octal: oct.join(" "),
      escaped: esc.join(" "),
      base64: toBase64(bytes),
    } as Record<FormatKey, string>;
  }, [bytes, separator]);

  const activeFormatValue = formatValues ? formatValues[tab] : "";

  const stats = useMemo(() => {
    const text = mode === "encode" ? input : output;
    const byteCount = bytes?.length ?? 0;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const lines = text ? text.split(/\r\n|\r|\n/).length : 0;

    return [
      { label: "Characters", value: text.length.toLocaleString() },
      { label: "Code points", value: Array.from(text).length.toLocaleString() },
      { label: "Bytes", value: byteCount.toLocaleString() },
      { label: "Bits", value: (byteCount * 8).toLocaleString() },
      { label: "Words", value: words.toLocaleString() },
      { label: "Lines", value: lines.toLocaleString() },
    ];
  }, [mode, input, output, bytes]);

  const byteRows = useMemo(() => {
    if (!bytes || bytes.length === 0) return [];
    const limit = showAllBytes
      ? Math.min(bytes.length, INSPECTOR_MAX)
      : Math.min(bytes.length, INSPECTOR_PAGE);
    const rows: { offset: string; bin: string; hex: string; dec: number; ascii: string }[] = [];
    for (let i = 0; i < limit; i += 1) {
      const byte = bytes[i];
      rows.push({
        offset: i.toString(16).padStart(4, "0").toUpperCase(),
        bin: byte.toString(2).padStart(8, "0"),
        hex: byte.toString(16).padStart(2, "0").toUpperCase(),
        dec: byte,
        ascii: byte >= 32 && byte <= 126 ? String.fromCharCode(byte) : "·",
      });
    }
    return rows;
  }, [bytes, showAllBytes]);

  const tooLargeForFormats = !!bytes && bytes.length > MAX_FORMAT_BYTES;

  /* ---------------------------- render ------------------------ */

  return (
    <ToolShell title="Text to Binary Converter" wide onReset={reset}>
      <style dangerouslySetInnerHTML={{ __html: STYLES }} />

      <div className="tbc-root" onKeyDown={handleKeyDown}>
        {/* Hero */}
        <header className="tbc-hero">
          <div>
            <span className="tbc-eyebrow">Text &amp; Binary · UTF-8 · Private by design</span>
            <h2 className="tbc-h2">Text ⇄ Binary Converter</h2>
            <p className="tbc-sub">
              Convert Unicode text to 8-bit binary and back — with hex, decimal, octal, Base64, escaped
              bytes and a byte-level inspector. Everything runs locally in your browser.
            </p>
          </div>
          <div className="tbc-badges">
            <span className="tbc-badge tbc-badge--solid">100% local</span>
            <span className="tbc-badge">UTF-8 · UTF-16 · Latin-1</span>
          </div>
        </header>

        {/* Toolbar */}
        <div className="tbc-toolbar">
          <div className="tbc-seg" role="tablist" aria-label="Conversion direction">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "encode"}
              className={`tbc-seg-btn${mode === "encode" ? " is-active" : ""}`}
              onClick={() => changeMode("encode")}
            >
              Text → Binary
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "decode"}
              className={`tbc-seg-btn${mode === "decode" ? " is-active" : ""}`}
              onClick={() => changeMode("decode")}
            >
              Binary → Text
            </button>
          </div>

          <div className="tbc-toolbar-actions">
            <label className="tbc-switch">
              <input
                type="checkbox"
                checked={autoConvert}
                onChange={(event) => setAutoConvert(event.target.checked)}
              />
              <span>Auto-convert</span>
            </label>
            <button type="button" className="tbc-btn tbc-btn--ghost tbc-btn--sm" onClick={swap} disabled={!output}>
              <span aria-hidden="true">⇅</span> Swap
            </button>
            <button type="button" className="tbc-btn tbc-btn--ghost tbc-btn--sm" onClick={loadSample}>
              <span aria-hidden="true">✦</span> Sample
            </button>
            <button type="button" className="tbc-btn tbc-btn--ghost tbc-btn--sm" onClick={reset}>
              <span aria-hidden="true">✕</span> Clear
            </button>
          </div>
        </div>

        {/* Input / Output */}
        <div className="tbc-grid">
          <section className="tbc-card">
            <div className="tbc-card-head">
              <h3 className="tbc-h3">{mode === "encode" ? "Text input" : "Binary input"}</h3>
              <span className="tbc-chip">{input.length.toLocaleString()} chars</span>
            </div>

            <textarea
              className="tbc-textarea"
              rows={10}
              spellCheck={false}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onDrop={handleDrop}
              onDragOver={(event) => event.preventDefault()}
              aria-label={mode === "encode" ? "Text to encode" : "Binary to decode"}
              placeholder={
                mode === "encode"
                  ? "Type or paste text — emoji, accents and CJK are all fine…"
                  : "01001000 01100101 01101100 01101100 01101111"
              }
            />

            <div className="tbc-row">
              {mode === "encode" ? (
                <label className="tbc-field">
                  <span>Byte separator</span>
                  <select
                    className="tbc-select"
                    value={separator}
                    onChange={(event) => setSeparator(event.target.value as Separator)}
                  >
                    {SEPARATORS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="tbc-check">
                  <input
                    type="checkbox"
                    checked={padPartial}
                    onChange={(event) => setPadPartial(event.target.checked)}
                  />
                  Pad incomplete byte
                </label>
              )}

              <label className="tbc-field">
                <span>Character set</span>
                {mode === "encode" ? (
                  <select
                    className="tbc-select"
                    value={encodeCharset}
                    onChange={(event) => setEncodeCharset(event.target.value as EncodeCharset)}
                  >
                    {ENCODE_CHARSETS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <select
                    className="tbc-select"
                    value={decodeCharset}
                    onChange={(event) => setDecodeCharset(event.target.value as DecodeCharset)}
                  >
                    {DECODE_CHARSETS.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                )}
              </label>
            </div>

            <p className="tbc-hint">
              {mode === "encode"
                ? "Text is encoded as UTF-8 by default. Drag a .txt file onto the box to load it."
                : "Decoding ignores spaces, commas, dashes, dots and line breaks between bytes."}
            </p>

            <div className="tbc-row tbc-row--end">
              <button
                type="button"
                className="tbc-btn tbc-btn--soft"
                onClick={() => void pasteFromClipboard()}
              >
                <span aria-hidden="true">📋</span> Paste
              </button>
              <button type="button" className="tbc-btn tbc-btn--primary" onClick={convert}>
                <span aria-hidden="true">{mode === "encode" ? "⤓" : "⤒"}</span>
                {mode === "encode" ? "Convert to binary" : "Decode to text"}
              </button>
            </div>
          </section>

          <section className="tbc-card">
            <div className="tbc-card-head">
              <h3 className="tbc-h3">{mode === "encode" ? "Binary output" : "Decoded text"}</h3>
              {bytes ? (
                <span className="tbc-chip tbc-chip--accent">
                  {bytes.length.toLocaleString()} bytes · {(bytes.length * 8).toLocaleString()} bits
                </span>
              ) : (
                <span className="tbc-chip">idle</span>
              )}
            </div>

            <textarea
              className="tbc-textarea tbc-textarea--out"
              rows={10}
              readOnly
              value={output}
              aria-label="Conversion result"
              placeholder="Your converted result will appear here."
            />

            <div className="tbc-row tbc-row--end">
              <button
                type="button"
                className="tbc-btn tbc-btn--ghost"
                onClick={() =>
                  downloadText(output, mode === "encode" ? "text-as-binary.txt" : "decoded-text.txt")
                }
                disabled={!output}
              >
                <span aria-hidden="true">⭳</span> Download
              </button>
              <button
                type="button"
                className="tbc-btn tbc-btn--primary tbc-btn--sm"
                onClick={() => void copy(output, "Result")}
                disabled={!output}
              >
                Copy result
              </button>
            </div>

            {(error || status) && (
              <p className={`tbc-msg${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>
                {error || status}
              </p>
            )}
          </section>
        </div>

        {/* Metrics */}
        <section className="tbc-card">
          <div className="tbc-card-head">
            <h3 className="tbc-h3">Text metrics</h3>
            <span className="tbc-chip">Live</span>
          </div>
          <div className="tbc-stats">
            {stats.map((item) => (
              <div className="tbc-stat" key={item.label}>
                <span className="tbc-stat-value">{item.value}</span>
                <span className="tbc-stat-label">{item.label}</span>
              </div>
            ))}
          </div>
        </section>

        {/* All representations */}
        <section className="tbc-card">
          <div className="tbc-card-head">
            <h3 className="tbc-h3">All representations</h3>
            <span className="tbc-chip">{FORMAT_TABS.find((item) => item.value === tab)?.label}</span>
          </div>

          <div className="tbc-tabs" role="tablist" aria-label="Output representation">
            {FORMAT_TABS.map((item) => (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={tab === item.value}
                className={`tbc-tab${tab === item.value ? " is-active" : ""}`}
                onClick={() => setTab(item.value)}
              >
                {item.label}
              </button>
            ))}
          </div>

          {tooLargeForFormats ? (
            <p className="tbc-msg">
              This payload is too large to render every representation ({(bytes?.length ?? 0).toLocaleString()}{" "}
              bytes). The main result above is still complete.
            </p>
          ) : (
            <pre className="tbc-code">{activeFormatValue || "—"}</pre>
          )}

          <div className="tbc-row tbc-row--end">
            <span className="tbc-hint">{activeFormatValue.length.toLocaleString()} characters</span>
            <button
              type="button"
              className="tbc-btn tbc-btn--ghost tbc-btn--sm"
              onClick={() => downloadText(activeFormatValue, `text-as-${tab}.txt`)}
              disabled={!activeFormatValue}
            >
              Download
            </button>
            <button
              type="button"
              className="tbc-btn tbc-btn--soft tbc-btn--sm"
              onClick={() =>
                void copy(activeFormatValue, FORMAT_TABS.find((item) => item.value === tab)?.label ?? "Value")
              }
              disabled={!activeFormatValue}
            >
              Copy {FORMAT_TABS.find((item) => item.value === tab)?.label}
            </button>
          </div>
        </section>

        {/* Byte inspector */}
        <section className="tbc-card">
          <div className="tbc-card-head">
            <h3 className="tbc-h3">Byte inspector</h3>
            <span className="tbc-chip">{(bytes?.length ?? 0).toLocaleString()} bytes</span>
          </div>

          {byteRows.length === 0 ? (
            <p className="tbc-hint">Convert something to inspect its individual bytes.</p>
          ) : (
            <>
              <div className="tbc-table-wrap">
                <table className="tbc-table">
                  <thead>
                    <tr>
                      <th scope="col">Offset</th>
                      <th scope="col">Binary</th>
                      <th scope="col">Hex</th>
                      <th scope="col">Decimal</th>
                      <th scope="col">ASCII</th>
                    </tr>
                  </thead>
                  <tbody>
                    {byteRows.map((row) => (
                      <tr key={row.offset}>
                        <td className="tbc-idx">{row.offset}</td>
                        <td>{row.bin}</td>
                        <td>{row.hex}</td>
                        <td>{row.dec}</td>
                        <td className="tbc-char">{row.ascii}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="tbc-row tbc-row--end">
                <span className="tbc-hint">
                  Showing {byteRows.length.toLocaleString()} of {(bytes?.length ?? 0).toLocaleString()} bytes
                </span>
                {(bytes?.length ?? 0) > INSPECTOR_PAGE && (
                  <button
                    type="button"
                    className="tbc-btn tbc-btn--ghost tbc-btn--sm"
                    onClick={() => setShowAllBytes((value) => !value)}
                  >
                    {showAllBytes ? "Show less" : "Show more"}
                  </button>
                )}
              </div>

              {(bytes?.length ?? 0) > INSPECTOR_MAX && showAllBytes && (
                <p className="tbc-hint">
                  Rendering is capped at {INSPECTOR_MAX.toLocaleString()} rows for performance.
                </p>
              )}
            </>
          )}
        </section>

        <p className="tbc-hint">
          Tip: press <strong>Ctrl/⌘ + Enter</strong> to convert instantly. Nothing you paste ever leaves this
          device.
        </p>
      </div>

      {toast && (
        <div className="tbc-toast" role="status">
          {toast}
        </div>
      )}
    </ToolShell>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const STYLES = `
.tbc-root{
  --tbc-accent:#ff5a1f;
  --tbc-accent-2:#e64a14;
  --tbc-accent-ink:#c93c0d;
  --tbc-card:#ffffff;
  --tbc-soft:#fff7f3;
  --tbc-line:rgba(16,24,40,.10);
  --tbc-line-strong:rgba(16,24,40,.18);
  --tbc-ink:#101828;
  --tbc-muted:#667085;
  --tbc-code-bg:#0f1320;
  --tbc-code-ink:#e8edf6;
  --tbc-shadow:0 1px 2px rgba(16,24,40,.05),0 18px 36px -24px rgba(16,24,40,.35);
  --tbc-ring:0 0 0 4px rgba(255,90,31,.22);
  display:flex;flex-direction:column;gap:16px;color:var(--tbc-ink);
}
@media (prefers-color-scheme:dark){
  .tbc-root{
    --tbc-card:#12161d;
    --tbc-soft:#171d26;
    --tbc-line:rgba(255,255,255,.10);
    --tbc-line-strong:rgba(255,255,255,.20);
    --tbc-ink:#eaeff7;
    --tbc-muted:#94a3b8;
    --tbc-accent-ink:#ff8a5c;
    --tbc-code-bg:#080b11;
    --tbc-code-ink:#dbe3ee;
    --tbc-shadow:0 1px 2px rgba(0,0,0,.5),0 20px 40px -24px rgba(0,0,0,.9);
  }
}

/* ---------------------------- Buttons ---------------------------- */
.tbc-btn{
  --btn-pad-y:10px;
  --btn-pad-x:16px;
  display:inline-flex;
  align-items:center;
  justify-content:center;
  gap:7px;
  position:relative;
  padding:var(--btn-pad-y) var(--btn-pad-x);
  border-radius:11px;
  border:1px solid transparent;
  font:inherit;
  font-size:13px;
  font-weight:700;
  line-height:1;
  letter-spacing:.01em;
  white-space:nowrap;
  cursor:pointer;
  user-select:none;
  -webkit-tap-highlight-color:transparent;
  overflow:hidden;
  isolation:isolate;
  transition:
    transform .12s cubic-bezier(.4,0,.2,1),
    box-shadow .2s ease,
    background .2s ease,
    border-color .2s ease,
    color .2s ease,
    opacity .2s ease;
}
.tbc-btn > span[aria-hidden]{font-size:14px;line-height:1;display:inline-block;}
.tbc-btn svg{width:15px;height:15px;flex:none;}
.tbc-btn:focus-visible{
  outline:none;
  box-shadow:0 0 0 3px var(--tbc-card), 0 0 0 6px rgba(255,90,31,.55);
}
.tbc-btn:disabled{
  opacity:.42;
  cursor:not-allowed;
  transform:none !important;
  box-shadow:none !important;
  filter:saturate(.4);
}
.tbc-btn:disabled::after{display:none;}
.tbc-btn--sm{
  --btn-pad-y:8px;
  --btn-pad-x:13px;
  font-size:12px;
  border-radius:9px;
}

/* Primary — filled gradient */
.tbc-btn--primary{
  color:#fff;
  background:linear-gradient(135deg,#ff5a1f 0%,#e64a14 100%);
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.28),
    0 10px 22px -12px rgba(230,74,20,.95);
}
.tbc-btn--primary::after{
  content:"";
  position:absolute;
  inset:0;
  z-index:-1;
  background:linear-gradient(120deg,rgba(255,255,255,.38),rgba(255,255,255,0) 45%);
  opacity:0;
  transition:opacity .22s ease;
}
.tbc-btn--primary:hover:not(:disabled){
  transform:translateY(-1px);
  box-shadow:
    inset 0 1px 0 rgba(255,255,255,.34),
    0 16px 30px -12px rgba(230,74,20,1);
}
.tbc-btn--primary:hover:not(:disabled)::after{opacity:1;}
.tbc-btn--primary:active:not(:disabled){
  transform:translateY(1px) scale(.99);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.2), 0 4px 12px -8px rgba(230,74,20,1);
}

/* Ghost — outlined neutral */
.tbc-btn--ghost{
  color:var(--tbc-ink);
  background:var(--tbc-card);
  border-color:var(--tbc-line-strong);
  box-shadow:0 1px 2px rgba(16,24,40,.05);
}
.tbc-btn--ghost:hover:not(:disabled){
  color:var(--tbc-accent-ink);
  border-color:rgba(255,90,31,.6);
  background:rgba(255,90,31,.07);
  transform:translateY(-1px);
  box-shadow:0 10px 20px -14px rgba(255,90,31,.9);
}
.tbc-btn--ghost:active:not(:disabled){
  transform:translateY(1px);
  box-shadow:none;
  background:rgba(255,90,31,.12);
}

/* Soft — tonal accent */
.tbc-btn--soft{
  color:var(--tbc-accent-ink);
  background:rgba(255,90,31,.10);
  border-color:rgba(255,90,31,.30);
}
.tbc-btn--soft:hover:not(:disabled){
  background:rgba(255,90,31,.18);
  border-color:rgba(255,90,31,.55);
  transform:translateY(-1px);
  box-shadow:0 10px 20px -14px rgba(255,90,31,.9);
}
.tbc-btn--soft:active:not(:disabled){
  transform:translateY(1px);
  background:rgba(255,90,31,.24);
  box-shadow:none;
}

/* ---------------------------- Layout ---------------------------- */
.tbc-hero{display:flex;flex-wrap:wrap;gap:16px;justify-content:space-between;align-items:flex-start;padding:20px;border-radius:18px;border:1px solid var(--tbc-line);background:linear-gradient(135deg,rgba(255,90,31,.13),rgba(230,74,20,.03) 55%,transparent);}
.tbc-eyebrow{font-size:11px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--tbc-accent-ink);}
.tbc-h2{margin:6px 0;font-size:clamp(20px,2.6vw,26px);line-height:1.2;font-weight:800;letter-spacing:-.02em;}
.tbc-sub{margin:0;max-width:64ch;font-size:14px;line-height:1.6;color:var(--tbc-muted);}
.tbc-badges{display:flex;gap:8px;flex-wrap:wrap;}
.tbc-badge{display:inline-flex;align-items:center;padding:6px 11px;border-radius:999px;font-size:11.5px;font-weight:700;border:1px solid var(--tbc-line-strong);color:var(--tbc-muted);background:var(--tbc-card);white-space:nowrap;}
.tbc-badge--solid{background:linear-gradient(135deg,#ff5a1f,#e64a14);color:#fff;border-color:transparent;box-shadow:0 6px 16px -6px rgba(255,90,31,.8);}
.tbc-toolbar{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;}
.tbc-toolbar-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;}
.tbc-seg{display:inline-flex;padding:4px;gap:4px;border-radius:12px;border:1px solid var(--tbc-line);background:var(--tbc-soft);}
.tbc-seg-btn{border:0;background:transparent;color:var(--tbc-muted);font:inherit;font-size:13px;font-weight:700;padding:8px 14px;border-radius:9px;cursor:pointer;transition:background .18s,color .18s,box-shadow .18s,transform .12s;}
.tbc-seg-btn:hover{color:var(--tbc-ink);}
.tbc-seg-btn:active{transform:scale(.98);}
.tbc-seg-btn.is-active{background:linear-gradient(135deg,#ff5a1f,#e64a14);color:#fff;box-shadow:0 8px 18px -10px rgba(255,90,31,.95);}
.tbc-seg-btn:focus-visible{outline:none;box-shadow:0 0 0 3px var(--tbc-soft),0 0 0 6px rgba(255,90,31,.5);}
.tbc-switch{display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:700;color:var(--tbc-muted);cursor:pointer;user-select:none;}
.tbc-switch input{width:16px;height:16px;accent-color:var(--tbc-accent);cursor:pointer;}
.tbc-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;}
@media (max-width:900px){.tbc-grid{grid-template-columns:1fr;}}
.tbc-card{background:var(--tbc-card);border:1px solid var(--tbc-line);border-radius:16px;padding:16px;box-shadow:var(--tbc-shadow);display:flex;flex-direction:column;gap:12px;min-width:0;}
.tbc-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;}
.tbc-h3{margin:0;font-size:14px;font-weight:800;letter-spacing:.01em;}
.tbc-chip{font-size:11.5px;font-weight:700;padding:4px 10px;border-radius:999px;background:var(--tbc-soft);border:1px solid var(--tbc-line);color:var(--tbc-muted);white-space:nowrap;}
.tbc-chip--accent{color:#fff;background:linear-gradient(135deg,#ff5a1f,#e64a14);border-color:transparent;}
.tbc-textarea{width:100%;box-sizing:border-box;min-height:180px;resize:vertical;border-radius:12px;border:1px solid var(--tbc-line-strong);background:var(--tbc-soft);color:var(--tbc-ink);padding:12px 14px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:13px;line-height:1.7;outline:none;transition:border-color .15s,box-shadow .15s,background .15s;}
.tbc-textarea:focus{border-color:var(--tbc-accent);box-shadow:var(--tbc-ring);background:var(--tbc-card);}
.tbc-textarea::placeholder{color:var(--tbc-muted);opacity:.75;}
.tbc-textarea--out{background:var(--tbc-code-bg);color:var(--tbc-code-ink);border-color:transparent;}
.tbc-textarea--out:focus{box-shadow:0 0 0 4px rgba(255,90,31,.25);}
.tbc-row{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;}
.tbc-row--end{justify-content:flex-end;align-items:center;}
.tbc-field{display:flex;flex-direction:column;gap:6px;flex:1 1 190px;min-width:0;}
.tbc-field>span{font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--tbc-muted);}
.tbc-select{border-radius:10px;border:1px solid var(--tbc-line-strong);background:var(--tbc-soft);color:var(--tbc-ink);padding:9px 11px;font:inherit;font-size:13px;outline:none;cursor:pointer;transition:border-color .15s,box-shadow .15s;}
.tbc-select:focus{border-color:var(--tbc-accent);box-shadow:var(--tbc-ring);}
.tbc-check{display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;color:var(--tbc-muted);cursor:pointer;padding-bottom:10px;}
.tbc-check input{width:16px;height:16px;accent-color:var(--tbc-accent);cursor:pointer;}
.tbc-hint{margin:0;font-size:12px;line-height:1.6;color:var(--tbc-muted);}
.tbc-msg{margin:0;font-size:12.5px;font-weight:600;line-height:1.55;padding:9px 12px;border-radius:10px;background:rgba(255,90,31,.10);color:var(--tbc-accent-ink);border:1px solid rgba(255,90,31,.25);}
.tbc-msg.is-error{background:rgba(220,38,38,.10);border-color:rgba(220,38,38,.30);color:#c02626;}
@media (prefers-color-scheme:dark){.tbc-msg.is-error{color:#ff9a9a;}}
.tbc-tabs{display:flex;flex-wrap:wrap;gap:6px;border-bottom:1px solid var(--tbc-line);padding-bottom:8px;}
.tbc-tab{border:1px solid transparent;background:transparent;color:var(--tbc-muted);font:inherit;font-size:12.5px;font-weight:700;padding:6px 12px;border-radius:999px;cursor:pointer;transition:background .15s,color .15s,border-color .15s,transform .12s;}
.tbc-tab:hover{background:var(--tbc-soft);color:var(--tbc-ink);}
.tbc-tab:active{transform:scale(.97);}
.tbc-tab:focus-visible{outline:none;box-shadow:0 0 0 3px rgba(255,90,31,.45);}
.tbc-tab.is-active{background:linear-gradient(135deg,rgba(255,90,31,.16),rgba(230,74,20,.10));color:var(--tbc-accent-ink);border-color:rgba(255,90,31,.35);}
.tbc-code{margin:0;max-height:280px;overflow:auto;padding:14px;border-radius:12px;background:var(--tbc-code-bg);color:var(--tbc-code-ink);font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;line-height:1.75;white-space:pre-wrap;word-break:break-word;}
.tbc-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:10px;}
.tbc-stat{display:flex;flex-direction:column;gap:2px;padding:10px 12px;border-radius:12px;background:var(--tbc-soft);border:1px solid var(--tbc-line);}
.tbc-stat-value{font-size:16px;font-weight:800;letter-spacing:-.01em;font-variant-numeric:tabular-nums;}
.tbc-stat-label{font-size:10.5px;font-weight:800;text-transform:uppercase;letter-spacing:.08em;color:var(--tbc-muted);}
.tbc-table-wrap{max-height:360px;overflow:auto;border-radius:12px;border:1px solid var(--tbc-line);}
.tbc-table{width:100%;border-collapse:collapse;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;}
.tbc-table th{position:sticky;top:0;z-index:1;background:var(--tbc-soft);text-align:left;padding:8px 12px;font-size:10.5px;letter-spacing:.1em;text-transform:uppercase;color:var(--tbc-muted);border-bottom:1px solid var(--tbc-line);}
.tbc-table td{padding:6px 12px;border-bottom:1px solid var(--tbc-line);white-space:nowrap;}
.tbc-table tr:last-child td{border-bottom:0;}
.tbc-table tbody tr:hover td{background:rgba(255,90,31,.07);}
.tbc-idx{color:var(--tbc-muted);}
.tbc-char{color:var(--tbc-accent-ink);font-weight:700;}
.tbc-toast{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:60;padding:10px 18px;border-radius:999px;background:linear-gradient(135deg,#ff5a1f,#e64a14);color:#fff;font-size:13px;font-weight:700;box-shadow:0 18px 34px -14px rgba(230,74,20,.95);animation:tbc-pop .2s ease-out;}
@keyframes tbc-pop{from{opacity:0;transform:translate(-50%,10px);}to{opacity:1;transform:translate(-50%,0);}}
`;