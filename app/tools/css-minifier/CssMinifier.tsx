"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ========================================================================== */
/*  Types                                                                     */
/* ========================================================================== */

type MinifyOptions = {
  keepComments: boolean;
  shortenHex: boolean;
  zeroUnits: boolean;
  leadingZeros: boolean;
  removeLastSemicolon: boolean;
};

type Token =
  | { type: "text"; value: string }
  | { type: "string"; value: string }
  | { type: "comment"; value: string }
  | { type: "url"; value: string };

type Mode = "minify" | "beautify";

/* ========================================================================== */
/*  Helpers                                                                   */
/* ========================================================================== */

function syntaxError(message: string, position: number) {
  const err = new Error(message) as Error & { position?: number };
  err.position = position;
  return err;
}

const WS_RE = /\s/;
const MATH_FUNCTIONS = /^(?:calc|min|max|clamp)$/i;
const PAREN_SPACE_WORDS = /^(?:and|or|not|only)$/i;
const AT_RULE_BEFORE_PAREN = /@(?:media|supports|container|layer|scope|document|import)$/i;

/** Characters that can sit on the *left* of a preserved space. */
const SPACE_AFTER = /[A-Za-z0-9_%)\]"'\-\u00a0-\uffff]/;
/** Characters that can sit on the *right* of a preserved space. */
const SPACE_BEFORE = /[A-Za-z0-9_.#\[*\\\-\u00a0-\uffff]/;

const HEX_RE = /#(?:[0-9a-fA-F]{3,8})(?![\w-])/y;
const ZERO_UNIT_RE = /(?:px|em|rem|ex|ch|vw|vh|vmin|vmax|pt|pc|in|cm|mm|q)(?![\w-])/iy;

function needsSpace(left: string, right: string): boolean {
  if (!left || !right) return false;
  return SPACE_AFTER.test(left) && SPACE_BEFORE.test(right);
}

function byteLength(value: string): number {
  if (!value) return 0;
  try {
    return new TextEncoder().encode(value).length;
  } catch {
    return value.length;
  }
}

function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 2 : 1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function describeError(err: unknown, source: string): string {
  const message = err instanceof Error ? err.message : "Something went wrong while processing this CSS.";
  const position = (err as { position?: number } | null)?.position;
  if (typeof position === "number" && position >= 0 && position <= source.length) {
    const before = source.slice(0, position);
    const line = before.split("\n").length;
    const column = position - before.lastIndexOf("\n");
    return `${message} (line ${line}, column ${column})`;
  }
  return message;
}

function shortenHexValue(raw: string, lowercase: boolean): string {
  let hex = raw.slice(1);
  if (hex.length === 6 && hex[0] === hex[1] && hex[2] === hex[3] && hex[4] === hex[5]) {
    hex = hex[0] + hex[2] + hex[4];
  } else if (hex.length === 8 && hex[0] === hex[1] && hex[2] === hex[3] && hex[4] === hex[5] && hex[6] === hex[7]) {
    hex = hex[0] + hex[2] + hex[4] + hex[6];
  }
  return `#${lowercase ? hex.toLowerCase() : hex}`;
}

/* ========================================================================== */
/*  Tokenizer — protects strings, comments and url(...) from mangling         */
/* ========================================================================== */

function tokenizeCss(source: string): Token[] {
  const tokens: Token[] = [];
  let buffer = "";
  let i = 0;

  const flush = () => {
    if (buffer) {
      tokens.push({ type: "text", value: buffer });
      buffer = "";
    }
  };

  while (i < source.length) {
    const c = source[i];

    /* ---- comment ---- */
    if (c === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2);
      if (end === -1) throw syntaxError("Unterminated comment — a /* is missing its */.", i);
      flush();
      tokens.push({ type: "comment", value: source.slice(i, end + 2) });
      i = end + 2;
      continue;
    }

    /* ---- string ---- */
    if (c === '"' || c === "'") {
      let j = i + 1;
      let closed = false;
      while (j < source.length) {
        const ch = source[j];
        if (ch === "\\") {
          j += 2;
          continue;
        }
        if (ch === c) {
          j += 1;
          closed = true;
          break;
        }
        if (ch === "\n") break;
        j += 1;
      }
      if (!closed) throw syntaxError("Unterminated string — a quote is missing its partner.", i);
      flush();
      tokens.push({ type: "string", value: source.slice(i, j) });
      i = j;
      continue;
    }

    /* ---- url(...) ---- */
    if (
      (c === "u" || c === "U") &&
      /^url\(/i.test(source.slice(i, i + 4)) &&
      !/[\w-]/.test(source[i - 1] ?? "")
    ) {
      let j = i + 4;
      let depth = 1;
      let closed = false;
      while (j < source.length) {
        const ch = source[j];
        if (ch === "\\") {
          j += 2;
          continue;
        }
        if (ch === '"' || ch === "'") {
          const quote = ch;
          j += 1;
          while (j < source.length) {
            if (source[j] === "\\") {
              j += 2;
              continue;
            }
            if (source[j] === quote) {
              j += 1;
              break;
            }
            j += 1;
          }
          continue;
        }
        if (ch === "(") depth += 1;
        else if (ch === ")") {
          depth -= 1;
          if (depth === 0) {
            j += 1;
            closed = true;
            break;
          }
        }
        j += 1;
      }
      if (!closed) throw syntaxError("Unterminated url(...) token — a closing parenthesis is missing.", i);
      flush();
      tokens.push({ type: "url", value: source.slice(i, j) });
      i = j;
      continue;
    }

    buffer += c;
    i += 1;
  }

  flush();
  return tokens;
}

/* ========================================================================== */
/*  Minifier                                                                  */
/* ========================================================================== */

function minifyCss(source: string, options: MinifyOptions): string {
  const tokens = tokenizeCss(source);

  const out: string[] = [];
  let lastCh = "";
  let pendingSpace = false;
  let braceDepth = 0;
  let inValue = false;
  const mathStack: boolean[] = [];

  const raw = (chunk: string) => {
    if (!chunk) return;
    out.push(chunk);
    lastCh = chunk[chunk.length - 1];
  };

  const emit = (chunk: string) => {
    if (!chunk) return;
    if (pendingSpace && needsSpace(lastCh, chunk[0])) out.push(" ");
    pendingSpace = false;
    raw(chunk);
  };

  const lastWord = (): string => {
    let word = "";
    for (let k = out.length - 1; k >= 0; k -= 1) {
      const chunk = out[k];
      for (let p = chunk.length - 1; p >= 0; p -= 1) {
        const ch = chunk[p];
        if (/[-\w]/.test(ch)) {
          word = ch + word;
          if (word.length > 48) return word;
        } else {
          return word;
        }
      }
    }
    return word;
  };

  const tail = (limit: number): string => {
    let acc = "";
    for (let k = out.length - 1; k >= 0 && acc.length < limit; k -= 1) acc = out[k] + acc;
    return acc;
  };

  for (const token of tokens) {
    /* ---------------- comments ---------------- */
    if (token.type === "comment") {
      const keep = options.keepComments || token.value.startsWith("/*!");
      if (keep) {
        if (pendingSpace && needsSpace(lastCh, "/")) out.push(" ");
        raw(token.value);
      }
      pendingSpace = true;
      continue;
    }

    /* ---------------- strings & urls ---------------- */
    if (token.type === "string" || token.type === "url") {
      const value =
        token.type === "url" ? token.value.replace(/^url\(\s*/i, "url(").replace(/\s*\)$/, ")") : token.value;
      emit(value);
      continue;
    }

    /* ---------------- plain text ---------------- */
    const text = token.value;

    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];

      /* whitespace -------------------------------------------------- */
      if (WS_RE.test(ch)) {
        pendingSpace = true;
        continue;
      }

      /* { ----------------------------------------------------------- */
      if (ch === "{") {
        pendingSpace = false;
        raw("{");
        braceDepth += 1;
        inValue = false;
        continue;
      }

      /* } ----------------------------------------------------------- */
      if (ch === "}") {
        if (options.removeLastSemicolon && lastCh === ";") {
          out.pop();
          const top = out[out.length - 1];
          lastCh = top ? top[top.length - 1] : "";
        }
        pendingSpace = false;
        raw("}");
        braceDepth = Math.max(0, braceDepth - 1);
        inValue = false;
        continue;
      }

      /* ( ----------------------------------------------------------- */
      if (ch === "(") {
        const word = lastWord();
        const insideMath = mathStack.length > 0 && mathStack[mathStack.length - 1];
        mathStack.push(Boolean(insideMath) || MATH_FUNCTIONS.test(word));
        if (pendingSpace && (PAREN_SPACE_WORDS.test(word) || AT_RULE_BEFORE_PAREN.test(tail(48)))) {
          out.push(" ");
        }
        pendingSpace = false;
        raw("(");
        continue;
      }

      /* ) ----------------------------------------------------------- */
      if (ch === ")") {
        mathStack.pop();
        pendingSpace = false;
        raw(")");
        continue;
      }

      /* + / - inside math functions ---------------------------------- */
      if ((ch === "+" || ch === "-") && mathStack.length > 0 && mathStack[mathStack.length - 1]) {
        const next = text[i + 1];
        const spacedBefore = pendingSpace;
        const spacedAfter = next !== undefined && WS_RE.test(next);
        if (spacedBefore || spacedAfter) {
          raw(" ");
          raw(ch);
          pendingSpace = true;
          continue;
        }
      }

      /* ! ----------------------------------------------------------- */
      if (ch === "!") {
        pendingSpace = false;
        raw("!");
        continue;
      }

      /* ; ----------------------------------------------------------- */
      if (ch === ";") {
        pendingSpace = false;
        raw(";");
        inValue = false;
        continue;
      }

      /* , > + ~ / ---------------------------------------------------- */
      if (ch === "," || ch === ">" || ch === "+" || ch === "~" || ch === "/") {
        pendingSpace = false;
        raw(ch);
        continue;
      }

      /* : ----------------------------------------------------------- */
      if (ch === ":") {
        const next = text[i + 1];
        if (pendingSpace && next !== undefined && !WS_RE.test(next) && /[-\w]/.test(next)) {
          out.push(" ");
        }
        pendingSpace = false;
        raw(":");
        if (braceDepth > 0) inValue = true;
        continue;
      }

      /* # hex colour ------------------------------------------------ */
      if (ch === "#" && options.shortenHex && inValue) {
        HEX_RE.lastIndex = i;
        const match = HEX_RE.exec(text);
        if (match) {
          emit(shortenHexValue(match[0], true));
          i += match[0].length - 1;
          continue;
        }
      }

      /* 0px -> 0 ---------------------------------------------------- */
      if (ch === "0" && options.zeroUnits && mathStack.length === 0) {
        const prevChar = i > 0 ? text[i - 1] : lastCh;
        if (!/[\w.#%-]/.test(prevChar)) {
          ZERO_UNIT_RE.lastIndex = i + 1;
          const unit = ZERO_UNIT_RE.exec(text);
          if (unit) {
            emit("0");
            i += unit[0].length;
            continue;
          }
        }
      }

      /* 0.5 -> .5 --------------------------------------------------- */
      if (ch === "0" && options.leadingZeros && text[i + 1] === "." && /\d/.test(text[i + 2] ?? "")) {
        const prevChar = i > 0 ? text[i - 1] : lastCh;
        if (!/[\w.#]/.test(prevChar)) continue;
      }

      /* default ----------------------------------------------------- */
      emit(ch);
    }
  }

  let result = out.join("");
  if (result.endsWith(";")) result = result.slice(0, -1);
  return result.trim();
}

/* ========================================================================== */
/*  Beautifier                                                                */
/* ========================================================================== */

function isDeclarationColon(text: string, start: number): boolean {
  let depth = 0;
  for (let k = start + 1; k < text.length; k += 1) {
    const c = text[k];
    if (c === "(") depth += 1;
    else if (c === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      if (c === ";" || c === "}") return true;
      if (c === "{" || c === ",") return false;
    }
  }
  return true;
}

function formatCss(source: string, indentSize: number): string {
  const tokens = tokenizeCss(source);
  const unit = " ".repeat(Math.min(8, Math.max(0, indentSize)));
  const indent = (level: number) => unit.repeat(level);

  let result = "";
  let level = 0;
  let paren = 0;
  let pending = false;

  const trimTail = () => {
    result = result.replace(/[ \t]+$/, "");
  };

  for (const token of tokens) {
    if (token.type !== "text") {
      result += token.value;
      continue;
    }
    const text = token.value;

    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];

      if (WS_RE.test(ch)) {
        pending = true;
        continue;
      }

      if (ch === "(") {
        paren += 1;
        pending = false;
        result += "(";
        continue;
      }
      if (ch === ")") {
        paren = Math.max(0, paren - 1);
        pending = false;
        result += ")";
        continue;
      }

      if (ch === "{" && paren === 0) {
        trimTail();
        if (pending && result && !result.endsWith("{")) result += " ";
        pending = false;
        result += "{";
        level += 1;
        result += "\n" + indent(level);
        continue;
      }

      if (ch === "}" && paren === 0) {
        level = Math.max(0, level - 1);
        const trimmed = result.replace(/\s+$/, "");
        if (trimmed.endsWith("{")) {
          result = trimmed + "}";
        } else {
          result = trimmed + "\n" + indent(level) + "}";
        }
        result += "\n" + indent(level);
        pending = false;
        continue;
      }

      if (ch === ";" && paren === 0) {
        trimTail();
        result += ";\n" + indent(level);
        pending = false;
        continue;
      }

      if (ch === ":") {
        result += ":";
        if (level > 0 && isDeclarationColon(text, i)) result += " ";
        pending = false;
        continue;
      }

      if (pending && result && !/[\s(]$/.test(result)) result += " ";
      pending = false;
      result += ch;
    }
  }

  return result.replace(/\n{3,}/g, "\n\n").trim();
}

/* ========================================================================== */
/*  gzip estimate                                                             */
/* ========================================================================== */

async function gzipSize(text: string): Promise<number | null> {
  if (!text || typeof CompressionStream === "undefined") return null;
  try {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
    const buffer = await new Response(stream).arrayBuffer();
    return buffer.byteLength;
  } catch {
    return null;
  }
}

/* ========================================================================== */
/*  Sample                                                                    */
/* ========================================================================== */

const SAMPLE_CSS = `/*! build: 2024-05-01 — license header preserved */
/* Card component */
.card {
  color: #333333;
  background-color: #FFFFFF;
  padding: 0px 16px 0px 16px;
  margin: calc(100% - 1rem);
  border-radius: 0.50rem;
  transition: transform 0.3s ease, opacity 0.3s ease;
  box-shadow: 0px 2px 8px rgba(0, 0, 0, 0.08);
}

.card:hover,
.card:focus-within {
  transform: translateY(-2px);
  opacity: 1;
}

@media screen and (min-width: 768px) {
  .card {
    padding: 24px;
  }
}
`;

/* ========================================================================== */
/*  Component                                                                 */
/* ========================================================================== */

export default function CssMinifier() {
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<Mode>("minify");
  const [indentSize, setIndentSize] = useState(2);

  const [keepComments, setKeepComments] = useState(false);
  const [shortenHex, setShortenHex] = useState(true);
  const [zeroUnits, setZeroUnits] = useState(true);
  const [leadingZeros, setLeadingZeros] = useState(true);
  const [removeLastSemicolon, setRemoveLastSemicolon] = useState(true);

  const [status, setStatus] = useState("");
  const [dragging, setDragging] = useState(false);
  const [gzipStats, setGzipStats] = useState<{ input: number | null; output: number | null }>({
    input: null,
    output: null,
  });

  const fileRef = useRef<HTMLInputElement | null>(null);

  const options = useMemo<MinifyOptions>(
    () => ({ keepComments, shortenHex, zeroUnits, leadingZeros, removeLastSemicolon }),
    [keepComments, shortenHex, zeroUnits, leadingZeros, removeLastSemicolon],
  );

  /* ---------------------------- processing ---------------------------- */
  const { output, error } = useMemo(() => {
    if (!input.trim()) return { output: "", error: "" };
    try {
      const result = mode === "minify" ? minifyCss(input, options) : formatCss(input, indentSize);
      return { output: result, error: "" };
    } catch (err) {
      return { output: "", error: describeError(err, input) };
    }
  }, [input, options, mode, indentSize]);

  /* ---------------------------- statistics ---------------------------- */
  const stats = useMemo(() => {
    const inputBytes = byteLength(input);
    const outputBytes = byteLength(output);
    const delta = inputBytes > 0 ? Math.round((1 - outputBytes / inputBytes) * 100) : 0;
    const inputLines = input ? input.split("\n").length : 0;
    const outputLines = output ? output.split("\n").length : 0;
    return { inputBytes, outputBytes, delta, inputLines, outputLines };
  }, [input, output]);

  useEffect(() => {
    let cancelled = false;
    if (!output) {
      setGzipStats({ input: null, output: null });
      return;
    }
    Promise.all([gzipSize(input), gzipSize(output)]).then(([i, o]) => {
      if (!cancelled) setGzipStats({ input: i, output: o });
    });
    return () => {
      cancelled = true;
    };
  }, [input, output]);

  /* ---------------------------- actions ------------------------------- */
  const reset = useCallback(() => {
    setInput("");
    setMode("minify");
    setIndentSize(2);
    setKeepComments(false);
    setShortenHex(true);
    setZeroUnits(true);
    setLeadingZeros(true);
    setRemoveLastSemicolon(true);
    setStatus("");
    setGzipStats({ input: null, output: null });
  }, []);

  const copy = useCallback(async () => {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setStatus("Result copied to clipboard.");
    } catch {
      setStatus("Clipboard access is unavailable in this browser.");
    }
  }, [output]);

  const download = useCallback(() => {
    if (!output) return;
    const url = URL.createObjectURL(new Blob([output], { type: "text/css;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = mode === "minify" ? "minified.css" : "formatted.css";
    anchor.click();
    URL.revokeObjectURL(url);
    setStatus(`Downloaded ${anchor.download}`);
  }, [output, mode]);

  const swap = useCallback(() => {
    if (!output) return;
    setInput(output);
    setStatus("Result moved back into the source editor.");
  }, [output]);

  const loadFile = useCallback((file: File) => {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setStatus("That file is larger than 8 MB — paste it in chunks instead.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setInput(String(reader.result ?? ""));
      setStatus(`Loaded ${file.name} (${formatBytes(file.size)}).`);
    };
    reader.onerror = () => setStatus("Could not read that file.");
    reader.readAsText(file);
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setDragging(false);
      const file = event.dataTransfer?.files?.[0];
      if (file) loadFile(file);
    },
    [loadFile],
  );

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void copy();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [copy]);

  const minifyDisabled = mode !== "minify";

  /* ---------------------------- render -------------------------------- */
  return (
    <ToolShell title="CSS Minifier" wide onReset={reset}>
      <style>{STYLES}</style>

      <div className="cmx-root">
        {/* ------------------------------ hero ------------------------------ */}
        <header className="cmx-hero">
          <div className="cmx-hero-body">
            <span className="cmx-eyebrow">CSS MINIFIER · PRIVATE BY DESIGN</span>
            <h2 className="cmx-hero-title">Ship smaller, cleaner stylesheets.</h2>
            <p className="cmx-hero-text">
              Strip dead whitespace, tighten colours and zero-lengths, or pretty-print a tangled
              stylesheet back into a readable shape. Everything runs in your browser — no uploads,
              no round trips.
            </p>
          </div>
          <div className="cmx-hero-aside">
            <span className="cmx-chip">
              <i className="cmx-dot" /> Runs locally
            </span>
            <span className="cmx-chip">Live output</span>
            <span className="cmx-chip">gzip estimate</span>
          </div>
        </header>

        {/* ----------------------------- controls --------------------------- */}
        <div className="cmx-controls">
          <div className="cmx-segmented" role="tablist" aria-label="Processing mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "minify"}
              className={`cmx-segment${mode === "minify" ? " is-active" : ""}`}
              onClick={() => setMode("minify")}
            >
              Minify
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "beautify"}
              className={`cmx-segment${mode === "beautify" ? " is-active" : ""}`}
              onClick={() => setMode("beautify")}
            >
              Beautify
            </button>
          </div>

          {mode === "minify" ? (
            <div className="cmx-toggles">
              <Toggle label="Keep comments" checked={keepComments} onChange={setKeepComments} />
              <Toggle label="Shorten colours" checked={shortenHex} onChange={setShortenHex} />
              <Toggle label="Zero units → 0" checked={zeroUnits} onChange={setZeroUnits} />
              <Toggle label="Drop leading zeros" checked={leadingZeros} onChange={setLeadingZeros} />
              <Toggle
                label="Drop trailing semicolons"
                checked={removeLastSemicolon}
                onChange={setRemoveLastSemicolon}
              />
            </div>
          ) : (
            <div className="cmx-toggles">
              <label className="cmx-inline-field">
                <span>Indent</span>
                <select
                  value={indentSize}
                  onChange={(event) => setIndentSize(Number(event.target.value))}
                >
                  <option value={2}>2 spaces</option>
                  <option value={4}>4 spaces</option>
                  <option value={1}>1 space</option>
                  <option value={0}>Tabs / none</option>
                </select>
              </label>
            </div>
          )}

          <p className="cmx-hint">
            <kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>Enter</kbd> copies the result.
          </p>
        </div>

        {/* ------------------------------ grid ------------------------------ */}
        <div className="cmx-grid">
          {/* -------------------------- source --------------------------- */}
          <section
            className={`cmx-card${dragging ? " is-dragging" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <div className="cmx-card-head">
              <div>
                <h3>Source CSS</h3>
                <p>
                  {stats.inputLines.toLocaleString()} lines · {formatBytes(stats.inputBytes)}
                </p>
              </div>
              <div className="cmx-card-actions">
                <button type="button" className="cmx-ghost" onClick={() => fileRef.current?.click()}>
                  Upload
                </button>
                <button type="button" className="cmx-ghost" onClick={() => setInput(SAMPLE_CSS)}>
                  Sample
                </button>
                <button
                  type="button"
                  className="cmx-ghost"
                  onClick={() => {
                    setInput("");
                    setStatus("");
                  }}
                  disabled={!input}
                >
                  Clear
                </button>
              </div>
            </div>

            <div className="cmx-editor">
              <textarea
                className="cmx-textarea"
                value={input}
                spellCheck={false}
                onChange={(event) => setInput(event.target.value)}
                placeholder={"/* paste your stylesheet here */\n.card {\n  color: #333333;\n  padding: 0px 16px;\n}"}
                style={{ height: "250px"}}
              />
              {dragging && (
                <div className="cmx-drop-overlay">
                  <span>Drop a .css file to load it</span>
                </div>
              )}
            </div>

            <input
              ref={fileRef}
              type="file"
              accept=".css,text/css,text/plain"
              className="cmx-hidden-input"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) loadFile(file);
                event.target.value = "";
              }}
            />
          </section>

          {/* -------------------------- result --------------------------- */}
          <section className="cmx-card">
            <div className="cmx-card-head">
              <div>
                <h3>{mode === "minify" ? "Minified CSS" : "Formatted CSS"}</h3>
                <p>
                  {stats.outputLines.toLocaleString()} lines · {formatBytes(stats.outputBytes)}
                </p>
              </div>
              <div className="cmx-card-actions">
                <button type="button" className="cmx-ghost" onClick={() => void copy()} disabled={!output}>
                  Copy
                </button>
                <button type="button" className="cmx-ghost" onClick={download} disabled={!output}>
                  Download
                </button>
                <button type="button" className="cmx-ghost" onClick={swap} disabled={!output}>
                  Use as source
                </button>
              </div>
            </div>

            <textarea
              className="cmx-textarea"
              value={output}
              readOnly
              spellCheck={false}
              placeholder={
                mode === "minify" ? "Minified CSS appears here." : "Formatted CSS appears here."
              }
            />

            {error ? (
              <p className="cmx-message is-error" role="alert">
                {error}
              </p>
            ) : status ? (
              <p className="cmx-message" role="status">
                {status}
              </p>
            ) : (
              <p className="cmx-message is-muted">
                {output
                  ? "Review and test the output before shipping — this is a lexical optimiser, not a full CSS compiler."
                  : "Output updates live as you type."}
              </p>
            )}
          </section>
        </div>

        {/* ----------------------------- stats ------------------------------ */}
        <div className="cmx-stats">
          <Stat label="Source" value={formatBytes(stats.inputBytes)} />
          <Stat label={mode === "minify" ? "Minified" : "Formatted"} value={formatBytes(stats.outputBytes)} />
          <Stat
            label={mode === "minify" ? "Saved" : "Growth"}
            value={
              stats.inputBytes && output
                ? `${mode === "minify" ? stats.delta : Math.abs(stats.delta)}%`
                : "—"
            }
            tone={mode === "minify" && stats.delta > 0 ? "accent" : "plain"}
          />
          <Stat
            label="gzip (source)"
            value={gzipStats.input !== null ? formatBytes(gzipStats.input) : "—"}
          />
          <Stat
            label="gzip (result)"
            value={gzipStats.output !== null ? formatBytes(gzipStats.output) : "—"}
            tone="accent"
          />
        </div>

        <p className="cmx-footnote">
          <strong>/*!</strong> licence comments are always preserved. Character savings are exact;
          gzip figures are measured in-browser with the Compression Streams API when available.
        </p>
      </div>
    </ToolShell>
  );
}

/* ========================================================================== */
/*  Small presentational pieces                                               */
/* ========================================================================== */

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="cmx-toggle">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span className="cmx-toggle-track" aria-hidden="true">
        <span className="cmx-toggle-thumb" />
      </span>
      <span className="cmx-toggle-label">{label}</span>
    </label>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "accent" | "plain" }) {
  return (
    <div className={`cmx-stat${tone === "accent" ? " is-accent" : ""}`}>
      <span className="cmx-stat-label">{label}</span>
      <strong className="cmx-stat-value">{value}</strong>
    </div>
  );
}

/* ========================================================================== */
/*  Styles                                                                    */
/* ========================================================================== */

const STYLES = `
.cmx-root{
  --cmx-accent:#ff5a1f;
  --cmx-accent-2:#e64a14;
  --cmx-accent-soft:rgba(255,90,31,.10);
  --cmx-accent-ring:rgba(255,90,31,.28);
  --cmx-ink:#1a1512;
  --cmx-muted:#7c6f66;
  --cmx-line:#ece4dd;
  --cmx-surface:#ffffff;
  --cmx-soft:#fdf8f4;
  --cmx-code:#fbf6f2;
  display:flex;
  flex-direction:column;
  gap:16px;
  color:var(--cmx-ink);
  font-size:14px;
  line-height:1.55;
}
.cmx-root *{box-sizing:border-box}
.cmx-root button{font:inherit;cursor:pointer}
.cmx-root h2,.cmx-root h3{margin:0;line-height:1.25}
.cmx-root p{margin:0}

/* ---------------------------------- hero --------------------------------- */
.cmx-hero{
  display:flex;
  flex-wrap:wrap;
  gap:18px;
  align-items:flex-start;
  justify-content:space-between;
  padding:22px 24px;
  border-radius:20px;
  border:1px solid var(--cmx-line);
  background:
    radial-gradient(120% 160% at 0% 0%, rgba(255,90,31,.13), transparent 58%),
    linear-gradient(180deg,#ffffff,#fdf8f4);
  box-shadow:0 1px 2px rgba(26,21,18,.04), 0 12px 30px -18px rgba(230,74,20,.35);
}
.cmx-hero-body{max-width:640px}
.cmx-eyebrow{
  display:inline-block;
  font-size:11px;
  font-weight:700;
  letter-spacing:.12em;
  text-transform:uppercase;
  color:var(--cmx-accent-2);
  margin-bottom:8px;
}
.cmx-hero-title{font-size:22px;font-weight:750;letter-spacing:-.02em}
.cmx-hero-text{margin-top:8px;color:var(--cmx-muted);font-size:13.5px}
.cmx-hero-aside{display:flex;flex-wrap:wrap;gap:8px}
.cmx-chip{
  display:inline-flex;
  align-items:center;
  gap:6px;
  padding:6px 11px;
  border-radius:999px;
  font-size:11.5px;
  font-weight:600;
  color:var(--cmx-accent-2);
  background:var(--cmx-accent-soft);
  border:1px solid rgba(255,90,31,.22);
  white-space:nowrap;
}
.cmx-dot{width:6px;height:6px;border-radius:50%;background:var(--cmx-accent);box-shadow:0 0 0 3px rgba(255,90,31,.16)}

/* -------------------------------- controls ------------------------------- */
.cmx-controls{
  display:flex;
  flex-wrap:wrap;
  align-items:center;
  gap:12px 18px;
  padding:14px 18px;
  border-radius:16px;
  border:1px solid var(--cmx-line);
  background:var(--cmx-surface);
}
.cmx-segmented{
  display:inline-flex;
  padding:3px;
  gap:3px;
  border-radius:12px;
  background:var(--cmx-soft);
  border:1px solid var(--cmx-line);
}
.cmx-segment{
  border:0;
  background:transparent;
  color:var(--cmx-muted);
  font-size:13px;
  font-weight:650;
  padding:7px 16px;
  border-radius:9px;
  transition:background .16s ease,color .16s ease,box-shadow .16s ease;
}
.cmx-segment:hover{color:var(--cmx-ink)}
.cmx-segment.is-active{
  color:#fff;
  background:linear-gradient(135deg,var(--cmx-accent),var(--cmx-accent-2));
  box-shadow:0 6px 14px -6px rgba(230,74,20,.7);
}
.cmx-toggles{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;flex:1 1 auto}
.cmx-toggle{display:inline-flex;align-items:center;gap:8px;cursor:pointer;font-size:12.5px;user-select:none}
.cmx-toggle input{position:absolute;opacity:0;width:0;height:0}
.cmx-toggle-track{
  position:relative;
  width:34px;height:19px;
  border-radius:999px;
  background:#e3dad3;
  transition:background .18s ease;
  flex:0 0 auto;
}
.cmx-toggle-thumb{
  position:absolute;top:2px;left:2px;
  width:15px;height:15px;border-radius:50%;
  background:#fff;
  box-shadow:0 1px 3px rgba(26,21,18,.25);
  transition:transform .18s cubic-bezier(.4,1.6,.5,1);
}
.cmx-toggle input:checked + .cmx-toggle-track{background:linear-gradient(135deg,var(--cmx-accent),var(--cmx-accent-2))}
.cmx-toggle input:checked + .cmx-toggle-track .cmx-toggle-thumb{transform:translateX(15px)}
.cmx-toggle input:focus-visible + .cmx-toggle-track{box-shadow:0 0 0 3px var(--cmx-accent-ring)}
.cmx-toggle-label{color:var(--cmx-ink)}
.cmx-inline-field{display:inline-flex;align-items:center;gap:8px;font-size:12.5px;color:var(--cmx-muted)}
.cmx-inline-field select{
  font:inherit;font-size:12.5px;
  padding:6px 10px;border-radius:9px;
  border:1px solid var(--cmx-line);
  background:var(--cmx-surface);
  color:var(--cmx-ink);
}
.cmx-hint{font-size:11.5px;color:var(--cmx-muted);margin-left:auto}
.cmx-hint kbd{
  font:inherit;font-size:10.5px;
  padding:1px 5px;border-radius:5px;
  border:1px solid var(--cmx-line);
  background:var(--cmx-soft);
}

/* ---------------------------------- grid --------------------------------- */
.cmx-grid{display:grid;grid-template-columns:1fr;gap:16px}
@media (min-width:960px){.cmx-grid{grid-template-columns:1fr 1fr}}

.cmx-card{
  position:relative;
  display:flex;
  flex-direction:column;
  gap:12px;
  padding:16px;
  border-radius:18px;
  border:1px solid var(--cmx-line);
  background:var(--cmx-surface);
  box-shadow:0 1px 2px rgba(26,21,18,.04);
  transition:border-color .16s ease,box-shadow .16s ease;
}
.cmx-card:focus-within{border-color:rgba(255,90,31,.45);box-shadow:0 0 0 3px var(--cmx-accent-ring)}
.cmx-card.is-dragging{border-color:var(--cmx-accent);box-shadow:0 0 0 3px var(--cmx-accent-ring)}
.cmx-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap}
.cmx-card-head h3{font-size:13px;font-weight:700;letter-spacing:.02em}
.cmx-card-head p{font-size:11.5px;color:var(--cmx-muted);margin-top:2px}
.cmx-card-actions{display:flex;flex-wrap:wrap;gap:6px}
.cmx-ghost{
  border:1px solid var(--cmx-line);
  background:var(--cmx-soft);
  color:var(--cmx-ink);
  font-size:12px;font-weight:600;
  padding:6px 11px;border-radius:9px;
  transition:background .15s ease,border-color .15s ease,color .15s ease,transform .15s ease;
}
.cmx-ghost:hover:not(:disabled){border-color:rgba(255,90,31,.5);color:var(--cmx-accent-2);background:var(--cmx-accent-soft)}
.cmx-ghost:active:not(:disabled){transform:translateY(1px)}
.cmx-ghost:disabled{opacity:.45;cursor:not-allowed}

.cmx-editor{position:relative;display:flex;flex:1 1 auto}
.cmx-textarea{
  width:100%;
  min-height:320px;
  flex:1 1 auto;
  resize:vertical;
  padding:14px;
  border-radius:13px;
  border:1px solid var(--cmx-line);
  background:var(--cmx-code);
  color:var(--cmx-ink);
  font-family:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,"Liberation Mono",monospace;
  font-size:12.5px;
  line-height:1.65;
  tab-size:2;
  outline:none;
  transition:border-color .15s ease;
}
.cmx-textarea::placeholder{color:#b3a79e}
.cmx-textarea:focus{border-color:rgba(255,90,31,.5)}
.cmx-drop-overlay{
  position:absolute;inset:0;
  display:flex;align-items:center;justify-content:center;
  border-radius:13px;
  border:2px dashed var(--cmx-accent);
  background:rgba(255,90,31,.08);
  color:var(--cmx-accent-2);
  font-weight:700;font-size:13px;
  pointer-events:none;
}
.cmx-hidden-input{display:none}

.cmx-message{font-size:12px;padding:9px 12px;border-radius:10px;background:var(--cmx-soft);border:1px solid var(--cmx-line)}
.cmx-message.is-error{color:#b32b0a;background:rgba(255,90,31,.09);border-color:rgba(255,90,31,.3)}
.cmx-message.is-muted{color:var(--cmx-muted);background:transparent;border-color:transparent;padding:0 2px}

/* --------------------------------- stats --------------------------------- */
.cmx-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
@media (min-width:700px){.cmx-stats{grid-template-columns:repeat(5,minmax(0,1fr))}}
.cmx-stat{
  display:flex;flex-direction:column;gap:3px;
  padding:12px 14px;
  border-radius:14px;
  border:1px solid var(--cmx-line);
  background:var(--cmx-surface);
}
.cmx-stat.is-accent{
  border-color:rgba(255,90,31,.35);
  background:linear-gradient(160deg,rgba(255,90,31,.10),rgba(230,74,20,.04));
}
.cmx-stat-label{font-size:10.5px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--cmx-muted)}
.cmx-stat-value{font-size:16px;font-weight:750;letter-spacing:-.01em}
.cmx-stat.is-accent .cmx-stat-value{color:var(--cmx-accent-2)}

.cmx-footnote{font-size:11.5px;color:var(--cmx-muted);padding:0 2px 4px}
.cmx-footnote strong{color:var(--cmx-accent-2);font-family:ui-monospace,monospace}
`;