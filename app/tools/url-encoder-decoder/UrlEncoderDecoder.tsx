"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Action = "encode" | "decode";
type Mode = "component" | "full" | "form";
type FormFormat = "lines" | "json" | "csv";

type Options = {
  strict: boolean;
  preserve: boolean;
  perLine: boolean;
  lenient: boolean;
  repeat: boolean;
  plusAsSpace: boolean;
  formFormat: FormFormat;
};

const DEFAULT_OPTIONS: Options = {
  strict: false,
  preserve: false,
  perLine: false,
  lenient: false,
  repeat: false,
  plusAsSpace: true,
  formFormat: "lines",
};

type HistoryEntry = {
  id: number;
  at: number;
  action: Action;
  mode: Mode;
  input: string;
  output: string;
};

type Inspection = {
  protocol: string;
  host: string;
  port: string;
  path: string;
  hash: string;
  search: string;
  params: { index: number; key: string; value: string }[];
};

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

const ESCAPE_ONE = /^%[0-9A-Fa-f]{2}$/;
const ESCAPE_RUN = /^(?:%[0-9A-Fa-f]{2})+$/;

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function byteLength(value: string): number {
  try {
    return new TextEncoder().encode(value).length;
  } catch {
    return value.length;
  }
}

function countEscapes(value: string): number {
  return value.match(/%[0-9A-Fa-f]{2}/g)?.length ?? 0;
}

function lineCount(value: string): number {
  return value ? value.split(/\r?\n/).length : 0;
}

function timeAgo(ts: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.round(minutes / 60)}h ago`;
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Encoding / decoding core                                            */
/* ------------------------------------------------------------------ */

function strictRfc3986(value: string): string {
  return value.replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function encodeText(value: string, encoder: (v: string) => string, options: Options): string {
  const encodeChunk = (chunk: string) => {
    const encoded = encoder(chunk);
    return options.strict ? strictRfc3986(encoded) : encoded;
  };
  const encodeValue = (chunk: string) => {
    if (!options.preserve) return encodeChunk(chunk);
    // Re-attach already-encoded %XX sequences so they are not double encoded.
    return chunk
      .split(/(%[0-9A-Fa-f]{2})/g)
      .map((part) => (ESCAPE_ONE.test(part) ? part.toUpperCase() : encodeChunk(part)))
      .join("");
  };
  if (options.perLine) return value.split(/\r?\n/).map(encodeValue).join("\n");
  return encodeValue(value);
}

function lenientDecode(value: string, decoder: (v: string) => string): string {
  try {
    return decoder(value);
  } catch {
    /* fall through to per-run recovery */
  }
  return value
    .split(/((?:%[0-9A-Fa-f]{2})+)/g)
    .map((part) => {
      if (!part || !ESCAPE_RUN.test(part)) return part;
      try {
        return decoder(part);
      } catch {
        return part.replace(/%[0-9A-Fa-f]{2}/g, (escape) => {
          try {
            return decoder(escape);
          } catch {
            return escape;
          }
        });
      }
    })
    .join("");
}

function decodeText(value: string, decoder: (v: string) => string, options: Options): string {
  const decodeOnce = (chunk: string) => (options.lenient ? lenientDecode(chunk, decoder) : decoder(chunk));
  const decodeValue = (chunk: string) => {
    let result = decodeOnce(chunk);
    if (!options.repeat) return result;
    for (let pass = 0; pass < 4; pass += 1) {
      let next: string;
      try {
        next = decodeOnce(result);
      } catch {
        break;
      }
      if (next === result) break;
      result = next;
    }
    return result;
  };
  if (options.perLine) return value.split(/\r?\n/).map(decodeValue).join("\n");
  return decodeValue(value);
}

function formatForm(entries: [string, string][], format: FormFormat): string {
  if (format === "json") {
    const bag: Record<string, string | string[]> = {};
    for (const [key, value] of entries) {
      const current = bag[key];
      if (current === undefined) bag[key] = value;
      else if (Array.isArray(current)) current.push(value);
      else bag[key] = [current, value];
    }
    return JSON.stringify(bag, null, 2);
  }
  if (format === "csv") {
    const cell = (raw: string) => (/[",\n\r]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw);
    return ["key,value", ...entries.map(([key, value]) => `${cell(key)},${cell(value)}`)].join("\n");
  }
  return entries.map(([key, value]) => `${key}=${value}`).join("\n");
}

function formEncode(value: string, options: Options): string {
  const params = new URLSearchParams();
  let used = 0;
  value.split(/\r?\n/).forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) return;
    const at = line.indexOf("=");
    if (at < 0) {
      throw new Error(
        `Form data needs one key=value pair per line. Line ${index + 1} has no “=”: “${truncate(line, 48)}”.`
      );
    }
    const key = line.slice(0, at).trim();
    if (!key) throw new Error(`Line ${index + 1} has an empty key.`);
    params.append(key, line.slice(at + 1));
    used += 1;
  });
  if (!used) throw new Error("Add at least one key=value line to encode as form data.");
  return params.toString();
}

function formDecode(value: string, options: Options): string {
  let raw = value.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\/\S*$/i.test(raw)) {
    try {
      raw = new URL(raw).search;
    } catch {
      /* keep the raw value */
    }
  }
  raw = raw.replace(/^[?&]/, "");
  if (!raw) throw new Error("Enter a query string such as a=1&b=2 to decode.");
  if (!options.plusAsSpace) raw = raw.replace(/\+/g, "%2B");
  if (!options.lenient && /%(?![0-9A-Fa-f]{2})/.test(raw)) {
    throw new Error(
      "Malformed percent escape: every “%” must be followed by two hex digits (for example %20). Turn on “Lenient decode” to recover what is valid."
    );
  }
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(raw);
  } catch {
    throw new Error("Could not parse this query string.");
  }
  const entries = Array.from(params.entries());
  if (!entries.length) throw new Error("No key=value pairs were found in this query string.");
  return formatForm(entries, options.formFormat);
}

function computeResult(input: string, action: Action, mode: Mode, options: Options): string {
  if (!input.trim()) throw new Error("Enter text or URL data to process.");
  if (mode === "form") return action === "encode" ? formEncode(input, options) : formDecode(input, options);
  const encoder = mode === "component" ? encodeURIComponent : encodeURI;
  const decoder = mode === "component" ? decodeURIComponent : decodeURI;
  return action === "encode" ? encodeText(input, encoder, options) : decodeText(input, decoder, options);
}

function friendlyError(message: string): string {
  if (/URI malformed|malformed URI|invalid URI/i.test(message)) {
    return "Malformed percent-encoding: a “%” is not followed by two valid hex digits, or the escape sequence is incomplete. Enable “Lenient decode” to recover what is valid.";
  }
  return message;
}

/* ------------------------------------------------------------------ */
/* URL inspection                                                      */
/* ------------------------------------------------------------------ */

function looksLikeUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.includes("\n")) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return true;
  if (trimmed.startsWith("?")) return true;
  if (/^[\w.-]+\.[a-z]{2,}(?::\d+)?([/?#]|$)/i.test(trimmed)) return true;
  return false;
}

function analyzeUrl(value: string): Inspection | null {
  const trimmed = value.trim();
  if (!looksLikeUrl(trimmed)) return null;
  let candidate = trimmed;
  if (candidate.startsWith("?")) candidate = `https://example.invalid/${candidate}`;
  else if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) candidate = `https://${candidate}`;
  try {
    const url = new URL(candidate);
    const params = Array.from(new URLSearchParams(url.search).entries()).map(([key, value2], index) => ({
      index,
      key,
      value: value2,
    }));
    return {
      protocol: url.protocol.replace(/:$/, ""),
      host: url.hostname,
      port: url.port,
      path: url.pathname,
      hash: url.hash.replace(/^#/, ""),
      search: url.search.replace(/^\?/, ""),
      params,
    };
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Tiny presentational helpers                                         */
/* ------------------------------------------------------------------ */

function Toggle({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className={`uxd-opt${disabled ? " is-disabled" : ""}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="uxd-opt-text">
        <span className="uxd-opt-title">{label}</span>
        <span className="uxd-opt-hint">{hint}</span>
      </span>
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const styles = `
.uxd-root{
  --uxd-a:#ff5a1f;
  --uxd-b:#e64a14;
  --uxd-soft:rgba(255,90,31,.09);
  --uxd-soft-2:rgba(255,90,31,.18);
  --uxd-line:rgba(255,90,31,.28);
  display:grid;gap:16px;
}
.uxd-card{display:grid;gap:12px;align-content:start}
.uxd-control-row{display:flex;flex-wrap:wrap;gap:14px;align-items:flex-end}
.uxd-control{display:grid;gap:6px;min-width:0}
.uxd-grow{flex:1 1 300px}
.uxd-label{font-size:11px;line-height:1;letter-spacing:.12em;text-transform:uppercase;font-weight:700;opacity:.6}
.uxd-seg{display:inline-flex;flex-wrap:wrap;gap:4px;padding:4px;border-radius:12px;background:var(--uxd-soft);border:1px solid var(--uxd-line)}
.uxd-seg button{appearance:none;border:0;background:transparent;color:inherit;font:inherit;font-size:13px;font-weight:600;line-height:1.2;padding:8px 14px;border-radius:9px;cursor:pointer;white-space:nowrap;transition:background .15s ease,color .15s ease,box-shadow .15s ease}
.uxd-seg button:hover{background:var(--uxd-soft-2)}
.uxd-seg button.is-active{background:linear-gradient(135deg,var(--uxd-a),var(--uxd-b));color:#fff;box-shadow:0 8px 18px -10px rgba(230,74,20,.95)}
.uxd-seg button:focus-visible{outline:2px solid var(--uxd-a);outline-offset:2px}
.uxd-ghost{display:inline-flex;align-items:center;gap:8px;appearance:none;border:1px solid var(--uxd-line);background:var(--uxd-soft);color:inherit;font:inherit;font-size:13px;font-weight:600;padding:8px 13px;border-radius:10px;cursor:pointer;transition:background .15s ease,border-color .15s ease}
.uxd-ghost:hover{background:var(--uxd-soft-2);border-color:var(--uxd-a)}
.uxd-pill{display:inline-grid;place-items:center;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:linear-gradient(135deg,var(--uxd-a),var(--uxd-b));color:#fff;font-size:10.5px;font-weight:800}
.uxd-switch{display:inline-flex;align-items:center;gap:9px;border:1px solid var(--uxd-line);background:var(--uxd-soft);color:inherit;font:inherit;font-size:13px;font-weight:600;padding:5px 13px 5px 5px;border-radius:999px;cursor:pointer}
.uxd-switch-track{position:relative;width:34px;height:20px;border-radius:999px;background:rgba(130,130,130,.4);transition:background .18s ease;flex:none}
.uxd-switch-knob{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.35);transition:transform .18s ease}
.uxd-switch.is-on .uxd-switch-track{background:linear-gradient(135deg,var(--uxd-a),var(--uxd-b))}
.uxd-switch.is-on .uxd-switch-knob{transform:translateX(14px)}
.uxd-switch:focus-visible{outline:2px solid var(--uxd-a);outline-offset:2px}
.uxd-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:8px;padding:12px;border-radius:14px;background:var(--uxd-soft);border:1px dashed var(--uxd-line)}
.uxd-opt{display:flex;gap:10px;align-items:flex-start;padding:8px 10px;border-radius:10px;cursor:pointer;transition:background .15s ease}
.uxd-opt:hover{background:var(--uxd-soft-2)}
.uxd-opt input{margin-top:2px;accent-color:var(--uxd-a);width:16px;height:16px;flex:none;cursor:pointer}
.uxd-opt-text{display:grid;gap:3px;min-width:0}
.uxd-opt-title{font-size:13px;font-weight:600}
.uxd-opt-hint{font-size:12px;line-height:1.35;opacity:.68}
.uxd-opt.is-disabled{opacity:.42;cursor:not-allowed}
.uxd-select{margin-top:4px;width:100%;appearance:none;border:1px solid var(--uxd-line);background:transparent;color:inherit;font:inherit;font-size:12.5px;padding:6px 9px;border-radius:8px;cursor:pointer}
.uxd-hint-line{margin:0;font-size:12.5px;line-height:1.5;opacity:.72}
.uxd-actions{display:flex;flex-wrap:wrap;align-items:center;gap:12px}
.uxd-primary{background:linear-gradient(135deg,var(--uxd-a),var(--uxd-b))!important;color:#fff!important;border:1px solid transparent!important;font-weight:700;box-shadow:0 12px 24px -14px rgba(230,74,20,1)}
.uxd-primary:hover{filter:brightness(1.06)}
.uxd-primary kbd{font:inherit;font-size:11px;opacity:.9;margin-left:9px;padding:2px 6px;border-radius:5px;background:rgba(255,255,255,.22)}
.uxd-actions-hint{font-size:12.5px;opacity:.7}
.uxd-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(330px,1fr));gap:16px;align-items:start}
.uxd-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.uxd-card-head h3{margin:0;font-size:15px;letter-spacing:.01em}
.uxd-head-actions{display:flex;gap:6px;flex-wrap:wrap}
.uxd-mini{appearance:none;border:1px solid var(--uxd-line);background:transparent;color:inherit;font:inherit;font-size:12px;font-weight:600;padding:5px 10px;border-radius:8px;cursor:pointer;transition:background .15s ease,border-color .15s ease,color .15s ease}
.uxd-mini:hover:not(:disabled){background:var(--uxd-soft-2);border-color:var(--uxd-a)}
.uxd-mini:disabled{opacity:.38;cursor:not-allowed}
.uxd-textarea{width:100%;min-height:250px;resize:vertical;line-height:1.55;tab-size:2}
.uxd-meta{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12px;opacity:.72;font-variant-numeric:tabular-nums}
.uxd-msg{margin:0;font-size:13px;font-weight:600;line-height:1.45;padding:9px 12px;border-radius:10px;border:1px solid var(--uxd-line);background:var(--uxd-soft)}
.uxd-msg.is-error{border-color:rgba(230,74,20,.55);background:rgba(230,74,20,.13);color:#e64a14}
.uxd-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:10px}
.uxd-stat{display:grid;gap:2px;padding:11px 14px;border-radius:14px;border:1px solid var(--uxd-line);background:var(--uxd-soft);min-width:0}
.uxd-stat-label{font-size:10.5px;letter-spacing:.11em;text-transform:uppercase;font-weight:700;opacity:.62}
.uxd-stat-value{font-size:18px;font-weight:700;line-height:1.2;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.uxd-stat-unit{font-size:11px;font-weight:600;opacity:.6}
.uxd-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.uxd-fact{display:grid;gap:3px;padding:10px 12px;border-radius:12px;border:1px solid var(--uxd-line);background:var(--uxd-soft);min-width:0}
.uxd-fact-label{font-size:10.5px;letter-spacing:.11em;text-transform:uppercase;font-weight:700;opacity:.6}
.uxd-fact-value{font-size:12.5px;font-weight:600;overflow-wrap:anywhere;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.uxd-tag{font-size:10.5px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;padding:4px 9px;border-radius:999px;background:var(--uxd-soft);border:1px solid var(--uxd-line);color:var(--uxd-b)}
.uxd-table-wrap{overflow:auto;border-radius:12px;border:1px solid var(--uxd-line)}
.uxd-table{width:100%;border-collapse:collapse;font-size:13px}
.uxd-table th{text-align:left;font-size:10.5px;letter-spacing:.11em;text-transform:uppercase;font-weight:700;padding:9px 12px;background:var(--uxd-soft);opacity:.85;white-space:nowrap}
.uxd-table td{padding:8px 12px;border-top:1px solid var(--uxd-line);vertical-align:top;overflow-wrap:anywhere}
.uxd-table code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px}
.uxd-num{opacity:.55;font-variant-numeric:tabular-nums;width:1%}
.uxd-history{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.uxd-history-item{display:flex;align-items:center;gap:10px;width:100%;text-align:left;appearance:none;border:1px solid var(--uxd-line);background:transparent;color:inherit;font:inherit;padding:8px 12px;border-radius:10px;cursor:pointer;transition:background .15s ease,border-color .15s ease}
.uxd-history-item:hover{background:var(--uxd-soft-2);border-color:var(--uxd-a)}
.uxd-history-badge{font-size:10px;font-weight:800;letter-spacing:.08em;padding:3px 7px;border-radius:6px;background:linear-gradient(135deg,var(--uxd-a),var(--uxd-b));color:#fff;flex:none}
.uxd-history-badge.is-decode{background:rgba(130,130,130,.3);color:inherit}
.uxd-history-text{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.uxd-history-time{font-size:11px;opacity:.55;flex:none}
.uxd-accordion{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;appearance:none;border:0;background:transparent;color:inherit;font:inherit;font-size:14px;font-weight:700;padding:0;cursor:pointer;text-align:left}
.uxd-accordion:focus-visible{outline:2px solid var(--uxd-a);outline-offset:3px;border-radius:6px}
.uxd-accordion span:last-child{font-size:18px;line-height:1;color:var(--uxd-b)}
@media (max-width:640px){
  .uxd-seg button{padding:7px 11px;font-size:12.5px}
  .uxd-textarea{min-height:180px}
}
`;

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function UrlEncoderDecoder() {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [action, setAction] = useState<Action>("encode");
  const [mode, setMode] = useState<Mode>("component");
  const [options, setOptions] = useState<Options>(DEFAULT_OPTIONS);
  const [auto, setAuto] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [showOptions, setShowOptions] = useState(false);
  const [showReference, setShowReference] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  const isForm = mode === "form";
  const isEncode = action === "encode";
  const isDecode = action === "decode";

  const inspection = useMemo(() => analyzeUrl(input), [input]);

  const activeOptions = useMemo(() => {
    return [
      options.strict,
      options.preserve,
      options.perLine,
      options.lenient,
      options.repeat,
      !options.plusAsSpace,
      options.formFormat !== "lines",
    ].filter(Boolean).length;
  }, [options]);

  const outputBytes = useMemo(() => byteLength(output), [output]);
  const outputEscapes = useMemo(() => countEscapes(output), [output]);
  const delta = output.length - input.length;

  const setOption = useCallback(<K extends keyof Options>(key: K, value: Options[K]) => {
    setOptions((prev) => ({ ...prev, [key]: value }));
  }, []);

  const pushHistory = useCallback(
    (nextInput: string, nextOutput: string) => {
      setHistory((prev) => {
        const now = Date.now();
        const head = prev[0];
        const entry: HistoryEntry = {
          id: now,
          at: now,
          action,
          mode,
          input: nextInput,
          output: nextOutput,
        };
        // Coalesce rapid typing bursts into a single entry.
        if (head && now - head.at < 2500 && head.action === action && head.mode === mode) {
          return [entry, ...prev.slice(1)];
        }
        return [entry, ...prev].slice(0, 10);
      });
    },
    [action, mode]
  );

  const process = useCallback(() => {
    if (!input.trim()) {
      setOutput("");
      setError("");
      setStatus("");
      return;
    }
    try {
      const result = computeResult(input, action, mode, options);
      setOutput(result);
      setError("");
      setStatus(
        `${isEncode ? "Encoded" : "Decoded"} ${input.length.toLocaleString()} → ${result.length.toLocaleString()} characters locally.`
      );
      pushHistory(input, result);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not process URL data.";
      setOutput("");
      setError(friendlyError(message));
      setStatus("");
    }
  }, [input, action, mode, options, isEncode, pushHistory]);

  /* Live mode: re-run shortly after the user stops typing. */
  useEffect(() => {
    if (!auto) return;
    const timer = window.setTimeout(() => process(), 220);
    return () => window.clearTimeout(timer);
  }, [auto, process]);

  const copyResult = useCallback(async () => {
    if (!output) return;
    const ok = await writeClipboard(output);
    if (ok) {
      setStatus("Copied result to clipboard.");
      setError("");
    } else {
      setError("Clipboard access is unavailable in this browser.");
    }
  }, [output]);

  const copyValue = useCallback(async (value: string) => {
    const ok = await writeClipboard(value);
    if (ok) {
      setStatus("Copied value to clipboard.");
      setError("");
    } else {
      setError("Clipboard access is unavailable in this browser.");
    }
  }, []);

  const download = useCallback(() => {
    if (!output) return;
    const isJson = isForm && isDecode && options.formFormat === "json";
    const isCsv = isForm && isDecode && options.formFormat === "csv";
    const extension = isJson ? "json" : isCsv ? "csv" : "txt";
    const mime = isJson ? "application/json" : isCsv ? "text/csv" : "text/plain";
    const url = URL.createObjectURL(new Blob([output], { type: `${mime};charset=utf-8` }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `url-${action}-result.${extension}`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus(`Downloaded ${anchor.download}.`);
  }, [output, isForm, isDecode, options.formFormat, action]);

  const swap = useCallback(() => {
    if (!output) return;
    const nextInput = output;
    setInput(nextInput);
    setOutput(input);
    setAction((prev) => (prev === "encode" ? "decode" : "encode"));
    setStatus("Swapped input and result.");
    setError("");
  }, [output, input]);

  const pasteFromClipboard = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) {
        setError("Clipboard is empty.");
        return;
      }
      setInput(text);
      setError("");
      setStatus("Pasted from clipboard.");
    } catch {
      setError("Clipboard read is blocked by this browser. Paste manually with Ctrl/Cmd + V.");
    }
  }, []);

  const loadSample = useCallback(() => {
    const samples: Record<Mode, Record<Action, string>> = {
      component: {
        encode: "Search for café & crème brûlée? #1",
        decode: "Search%20for%20caf%C3%A9%20%26%20cr%C3%A8me%20br%C3%BBl%C3%A9e%3F%20%231",
      },
      full: {
        encode: "https://example.com/search?q=café au lait&page=2#results",
        decode: "https://example.com/search?q=caf%C3%A9%20au%20lait&page=2#results",
      },
      form: {
        encode: "name=Ada Lovelace\nemail=ada@example.com\ntags=math & logic\ntags=computing",
        decode: "?name=Ada+Lovelace&email=ada%40example.com&tags=math+%26+logic&tags=computing",
      },
    };
    setInput(samples[mode][action]);
    setError("");
    setStatus("Loaded a sample — tweak it or press Process.");
  }, [mode, action]);

  const clearAll = useCallback(() => {
    setInput("");
    setOutput("");
    setError("");
    setStatus("");
  }, []);

  const restore = useCallback((entry: HistoryEntry) => {
    setAction(entry.action);
    setMode(entry.mode);
    setInput(entry.input);
    setOutput(entry.output);
    setError("");
    setStatus("Restored a previous run.");
  }, []);

  const reset = useCallback(() => {
    setInput("");
    setOutput("");
    setMode("component");
    setAction("encode");
    setOptions(DEFAULT_OPTIONS);
    setAuto(true);
    setError("");
    setStatus("");
    setHistory([]);
    setShowOptions(false);
    setShowReference(false);
  }, []);

  /* Keyboard shortcuts */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key === "Enter") {
        event.preventDefault();
        process();
        return;
      }
      if (mod && event.shiftKey && (event.key === "c" || event.key === "C") && output) {
        event.preventDefault();
        void copyResult();
        return;
      }
      if (event.key === "Escape") setShowOptions(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [process, copyResult, output]);

  const modeHint = isForm
    ? isEncode
      ? "One key=value pair per line. Space becomes +, everything else is percent-encoded per the form-urlencoded spec. Repeated keys are kept."
      : "Paste a query string (a=1&b=2), a full URL, or a value starting with “?”. Repeated keys stay repeated; + decodes to a space."
    : mode === "component"
      ? "For a single value. encodeURIComponent escapes every reserved character — a literal + stays a plus."
      : "For a whole URL. Delimiters such as : / ? & = # stay intact, and decodeURI leaves reserved escapes like %2F encoded.";

  return (
    <ToolShell title="URL Encoder / Decoder" wide onReset={reset}>
      <style>{styles}</style>
      <div className="suite-workspace uxd-root">
        <div className="suite-workspace-intro">
          <div>
            <span className="suite-eyebrow">URL ENCODER / DECODER · PRIVATE BY DESIGN</span>
            <p>
              Encode and decode URI components, full URIs, and <code>application/x-www-form-urlencoded</code> data — with
              strict RFC 3986 mode, lenient recovery, a live URL inspector, and instant stats.
            </p>
          </div>
          <span className="suite-local-badge">Runs locally</span>
        </div>

        {/* ---------------------------- controls ---------------------------- */}
        <section className="suite-card uxd-card">
          <div className="uxd-control-row">
            <div className="uxd-control">
              <span className="uxd-label">Action</span>
              <div className="uxd-seg" role="group" aria-label="Action">
                <button type="button" aria-pressed={isEncode} className={isEncode ? "is-active" : ""} onClick={() => setAction("encode")}>
                  Encode
                </button>
                <button type="button" aria-pressed={isDecode} className={isDecode ? "is-active" : ""} onClick={() => setAction("decode")}>
                  Decode
                </button>
              </div>
            </div>

            <div className="uxd-control uxd-grow">
              <span className="uxd-label">Mode</span>
              <div className="uxd-seg" role="group" aria-label="Mode">
                <button type="button" aria-pressed={mode === "component"} className={mode === "component" ? "is-active" : ""} onClick={() => setMode("component")}>
                  URI component
                </button>
                <button type="button" aria-pressed={mode === "full"} className={mode === "full" ? "is-active" : ""} onClick={() => setMode("full")}>
                  Full URI
                </button>
                <button type="button" aria-pressed={isForm} className={isForm ? "is-active" : ""} onClick={() => setMode("form")}>
                  Form data
                </button>
              </div>
            </div>

            <div className="uxd-control">
              <span className="uxd-label">Advanced</span>
              <button type="button" className="uxd-ghost" aria-expanded={showOptions} onClick={() => setShowOptions((value) => !value)}>
                <span>⚙ Options</span>
                {activeOptions > 0 && <span className="uxd-pill">{activeOptions}</span>}
              </button>
            </div>

            <div className="uxd-control">
              <span className="uxd-label">Live mode</span>
              <button
                type="button"
                role="switch"
                aria-checked={auto}
                className={`uxd-switch${auto ? " is-on" : ""}`}
                onClick={() => setAuto((value) => !value)}
              >
                <span className="uxd-switch-track">
                  <span className="uxd-switch-knob" />
                </span>
                <span>{auto ? "Auto" : "Manual"}</span>
              </button>
            </div>
          </div>

          {showOptions && (
            <div className="uxd-options">
              <Toggle
                label="Strict RFC 3986"
                hint="Also escape ! ' ( ) * — which encodeURIComponent leaves alone."
                checked={options.strict}
                disabled={isDecode || isForm}
                onChange={(value) => setOption("strict", value)}
              />
              <Toggle
                label="Keep existing %XX escapes"
                hint="Avoids double-encoding strings that already contain valid escapes."
                checked={options.preserve}
                disabled={isDecode || isForm}
                onChange={(value) => setOption("preserve", value)}
              />
              <Toggle
                label="Treat each line separately"
                hint="Process every line on its own instead of the whole block."
                checked={options.perLine}
                disabled={isForm}
                onChange={(value) => setOption("perLine", value)}
              />
              <Toggle
                label="Lenient decode"
                hint="Never fails: decodes what is valid and leaves broken escapes as-is."
                checked={options.lenient}
                disabled={isEncode}
                onChange={(value) => setOption("lenient", value)}
              />
              <Toggle
                label="Decode repeatedly"
                hint="Unwraps double-encoded values (up to 5 passes) until stable."
                checked={options.repeat}
                disabled={isEncode}
                onChange={(value) => setOption("repeat", value)}
              />
              <Toggle
                label="+ means space"
                hint="Form mode: treat + as a space when decoding (default)."
                checked={options.plusAsSpace}
                disabled={isEncode || !isForm}
                onChange={(value) => setOption("plusAsSpace", value)}
              />
              <label className={`uxd-opt${isEncode || !isForm ? " is-disabled" : ""}`}>
                <span className="uxd-opt-text" style={{ width: "100%" }}>
                  <span className="uxd-opt-title">Form output</span>
                  <span className="uxd-opt-hint">How decoded pairs are written.</span>
                  <select
                    className="uxd-select"
                    value={options.formFormat}
                    disabled={isEncode || !isForm}
                    onChange={(event) => setOption("formFormat", event.target.value as FormFormat)}
                  >
                    <option value="lines">key=value lines</option>
                    <option value="json">JSON object</option>
                    <option value="csv">CSV</option>
                  </select>
                </span>
              </label>
            </div>
          )}

          <p className="uxd-hint-line">{modeHint}</p>
        </section>

        {/* ---------------------------- action bar --------------------------- */}
        <div className="uxd-actions">
          <button className="btn uxd-primary" type="button" onClick={process}>
            {isEncode ? "Encode" : "Decode"}
            <kbd>⌘/Ctrl + ↵</kbd>
          </button>
          <span className="uxd-actions-hint">
            {auto ? "Live mode re-processes as you type." : "Manual mode — press the button or use ⌘/Ctrl + Enter."}
          </span>
        </div>

        {/* ---------------------------- input / output ----------------------- */}
        <div className="suite-grid uxd-grid">
          <section className="suite-card uxd-card">
            <div className="uxd-card-head">
              <h3>Input</h3>
              <div className="uxd-head-actions">
                <button type="button" className="uxd-mini" onClick={() => void pasteFromClipboard()}>
                  Paste
                </button>
                <button type="button" className="uxd-mini" onClick={loadSample}>
                  Sample
                </button>
                <button type="button" className="uxd-mini" onClick={clearAll} disabled={!input && !output}>
                  Clear
                </button>
              </div>
            </div>

            <label className="suite-field">
              <span className="sr-only">Text, URL, or form values</span>
              <textarea
                className="tool-input suite-code-input uxd-textarea"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                placeholder={
                  isForm && isEncode
                    ? "name=Ada Lovelace\nemail=ada@example.com"
                    : "Enter text, a URL, or form data…"
                }
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                aria-label="Input to encode or decode"
              />
            </label>

            <div className="uxd-meta">
              <span>{input.length.toLocaleString()} chars</span>
              <span>{lineCount(input).toLocaleString()} lines</span>
              <span>{byteLength(input).toLocaleString()} UTF-8 bytes</span>
              {countEscapes(input) > 0 && <span>{countEscapes(input).toLocaleString()} %XX escapes</span>}
            </div>
          </section>

          <section className="suite-card uxd-card">
            <div className="uxd-card-head">
              <h3>Processed result</h3>
              <div className="uxd-head-actions">
                <button type="button" className="uxd-mini" onClick={swap} disabled={!output}>
                  Swap ⇅
                </button>
                <button type="button" className="uxd-mini" onClick={() => void copyResult()} disabled={!output}>
                  Copy
                </button>
                <button type="button" className="uxd-mini" onClick={download} disabled={!output}>
                  Download
                </button>
              </div>
            </div>

            <label className="suite-field">
              <span className="sr-only">Result</span>
              <textarea
                className="tool-input suite-code-input uxd-textarea"
                rows={12}
                readOnly
                value={output}
                placeholder="The result will appear here."
                spellCheck={false}
                aria-label="Processed result"
              />
            </label>

            <div className="uxd-meta">
              <span>{output.length.toLocaleString()} chars</span>
              <span>{lineCount(output).toLocaleString()} lines</span>
              <span>{outputBytes.toLocaleString()} UTF-8 bytes</span>
              {outputEscapes > 0 && <span>{outputEscapes.toLocaleString()} %XX escapes</span>}
            </div>

            {(error || status) && (
              <p className={`uxd-msg${error ? " is-error" : ""}`} role={error ? "alert" : "status"} aria-live="polite">
                {error || status}
              </p>
            )}
          </section>
        </div>

        {/* ---------------------------- stats -------------------------------- */}
        <div className="uxd-stats">
          <div className="uxd-stat">
            <span className="uxd-stat-label">Input</span>
            <span className="uxd-stat-value">{input.length.toLocaleString()}</span>
            <span className="uxd-stat-unit">characters</span>
          </div>
          <div className="uxd-stat">
            <span className="uxd-stat-label">Output</span>
            <span className="uxd-stat-value">{output.length.toLocaleString()}</span>
            <span className="uxd-stat-unit">characters</span>
          </div>
          <div className="uxd-stat">
            <span className="uxd-stat-label">UTF-8 size</span>
            <span className="uxd-stat-value">{outputBytes.toLocaleString()}</span>
            <span className="uxd-stat-unit">bytes</span>
          </div>
          <div className="uxd-stat">
            <span className="uxd-stat-label">Escapes</span>
            <span className="uxd-stat-value">{outputEscapes.toLocaleString()}</span>
            <span className="uxd-stat-unit">%XX sequences</span>
          </div>
          <div className="uxd-stat">
            <span className="uxd-stat-label">Delta</span>
            <span className="uxd-stat-value">
              {delta > 0 ? "+" : ""}
              {delta.toLocaleString()}
            </span>
            <span className="uxd-stat-unit">characters</span>
          </div>
        </div>

        {/* ---------------------------- inspector ---------------------------- */}
        {inspection && (
          <section className="suite-card uxd-card">
            <div className="uxd-card-head">
              <h3>URL inspector</h3>
              <span className="uxd-tag">Auto-detected</span>
            </div>

            <div className="uxd-facts">
              <div className="uxd-fact">
                <span className="uxd-fact-label">Scheme</span>
                <span className="uxd-fact-value">{inspection.protocol || "—"}</span>
              </div>
              <div className="uxd-fact">
                <span className="uxd-fact-label">Host</span>
                <span className="uxd-fact-value">{inspection.host || "—"}</span>
              </div>
              <div className="uxd-fact">
                <span className="uxd-fact-label">Port</span>
                <span className="uxd-fact-value">{inspection.port || "default"}</span>
              </div>
              <div className="uxd-fact">
                <span className="uxd-fact-label">Path</span>
                <span className="uxd-fact-value">{inspection.path || "/"}</span>
              </div>
              <div className="uxd-fact">
                <span className="uxd-fact-label">Hash</span>
                <span className="uxd-fact-value">{inspection.hash ? `#${inspection.hash}` : "—"}</span>
              </div>
              <div className="uxd-fact">
                <span className="uxd-fact-label">Parameters</span>
                <span className="uxd-fact-value">{inspection.params.length}</span>
              </div>
            </div>

            {inspection.params.length > 0 && (
              <div className="uxd-table-wrap">
                <table className="uxd-table">
                  <thead>
                    <tr>
                      <th scope="col">#</th>
                      <th scope="col">Key (decoded)</th>
                      <th scope="col">Value (decoded)</th>
                      <th scope="col">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {inspection.params.map((param) => (
                      <tr key={`${param.index}-${param.key}`}>
                        <td className="uxd-num">{param.index + 1}</td>
                        <td>
                          <code>{param.key}</code>
                        </td>
                        <td>
                          <code>{param.value}</code>
                        </td>
                        <td>
                          <button type="button" className="uxd-mini" onClick={() => void copyValue(param.value)}>
                            Copy
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {inspection.search && (
              <p className="uxd-meta" style={{ margin: 0 }}>
                <span>Raw query: {truncate(inspection.search, 160)}</span>
              </p>
            )}
          </section>
        )}

        {/* ---------------------------- history ------------------------------ */}
        {history.length > 0 && (
          <section className="suite-card uxd-card">
            <div className="uxd-card-head">
              <h3>Recent runs</h3>
              <button type="button" className="uxd-mini" onClick={() => setHistory([])}>
                Clear history
              </button>
            </div>
            <ul className="uxd-history">
              {history.map((entry) => (
                <li key={entry.id}>
                  <button type="button" className="uxd-history-item" onClick={() => restore(entry)}>
                    <span className={`uxd-history-badge${entry.action === "decode" ? " is-decode" : ""}`}>
                      {entry.action === "encode" ? "ENC" : "DEC"}
                    </span>
                    <span className="uxd-history-text">
                      {entry.mode} · {truncate(entry.input.replace(/\s+/g, " "), 90)}
                    </span>
                    <span className="uxd-history-time">{timeAgo(entry.at)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <p className="uxd-hint-line">History lives only in this tab — nothing is stored or sent anywhere.</p>
          </section>
        )}

        {/* ---------------------------- cheat sheet -------------------------- */}
        <section className="suite-card uxd-card">
          <button
            type="button"
            className="uxd-accordion"
            aria-expanded={showReference}
            onClick={() => setShowReference((value) => !value)}
          >
            <span>Cheat sheet — what gets encoded</span>
            <span aria-hidden="true">{showReference ? "−" : "+"}</span>
          </button>

          {showReference && (
            <>
              <div className="uxd-table-wrap">
                <table className="uxd-table">
                  <thead>
                    <tr>
                      <th scope="col">Character</th>
                      <th scope="col">URI component</th>
                      <th scope="col">Form data</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr><td>space</td><td><code>%20</code></td><td><code>+</code></td></tr>
                    <tr><td>&amp;</td><td><code>%26</code></td><td><code>%26</code></td></tr>
                    <tr><td>=</td><td><code>%3D</code></td><td><code>%3D</code></td></tr>
                    <tr><td>?</td><td><code>%3F</code></td><td><code>%3F</code></td></tr>
                    <tr><td>/</td><td><code>%2F</code></td><td><code>%2F</code></td></tr>
                    <tr><td>#</td><td><code>%23</code></td><td><code>%23</code></td></tr>
                    <tr><td>+</td><td><code>%2B</code></td><td><code>%2B</code></td></tr>
                    <tr><td>*</td><td><code>*</code> (strict: <code>%2A</code>)</td><td><code>*</code></td></tr>
                    <tr><td>~</td><td><code>~</code></td><td><code>%7E</code></td></tr>
                    <tr><td>é</td><td><code>%C3%A9</code></td><td><code>%C3%A9</code></td></tr>
                  </tbody>
                </table>
              </div>
              <p className="uxd-hint-line">
                Non-ASCII characters are encoded as UTF-8 bytes. Use <strong>URI component</strong> for a single value,{" "}
                <strong>Full URI</strong> when the URL structure must survive, and <strong>Form data</strong> for
                query strings produced by HTML forms.
              </p>
            </>
          )}
        </section>
      </div>
    </ToolShell>
  );
}