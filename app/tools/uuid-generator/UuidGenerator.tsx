"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------- types ------------------------------- */

type UuidVersion = "v4" | "v7" | "v5";
type SeparatorKind = "newline" | "comma" | "space" | "tab" | "custom";
type Tab = "generate" | "validate";

type HistoryEntry = {
  id: number;
  version: UuidVersion;
  count: number;
  at: string;
  values: string[];
};

type FormatOptions = {
  uppercase: boolean;
  hyphens: boolean;
  braces: boolean;
  quotes: boolean;
  prefix: string;
  suffix: string;
};

type ParsedUuid = {
  canonical: string;
  version: number;
  variant: string;
  timestamp: Date | null;
  isNil: boolean;
};

type ValidationRow = { input: string; parsed: ParsedUuid | null };

/* ----------------------------- constants ----------------------------- */

const NAMESPACES: Record<string, string> = {
  DNS: "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
  URL: "6ba7b811-9dad-11d1-80b4-00c04fd430c8",
  OID: "6ba7b812-9dad-11d1-80b4-00c04fd430c8",
  X500: "6ba7b814-9dad-11d1-80b4-00c04fd430c8",
};

const VERSION_LABEL: Record<UuidVersion, string> = {
  v4: "Version 4 · random",
  v7: "Version 7 · time-ordered",
  v5: "Version 5 · name-based (SHA-1)",
};

const SAMPLE_VALIDATE = [
  "6ba7b810-9dad-11d1-80b4-00c04fd430c8",
  "550e8400-e29b-41d4-a716-446655440000",
  "018f3c1e-9b3d-7c2a-9f1e-2b4d6a8c0e1f",
  "{6ba7b811-9dad-11d1-80b4-00c04fd430c8}",
  "not-a-uuid",
  "550e8400e29b41d4a716446655440000",
].join("\n");

/* ------------------------------ helpers ------------------------------ */

function bytesToUuid(bytes: Uint8Array): string {
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function uuidToBytes(uuid: string): Uint8Array {
  const hex = uuid.replace(/-/g, "");
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function uuidv4(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytesToUuid(bytes);
}

/* Monotonic UUID v7 — a 12-bit counter keeps IDs created in the same
   millisecond strictly ordered inside this browser session. */
let v7LastMs = -1;
let v7Seq = 0;

function uuidv7(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const now = Date.now();

  if (now === v7LastMs) {
    v7Seq = (v7Seq + 1) & 0x0fff;
  } else {
    v7LastMs = now;
    v7Seq = crypto.getRandomValues(new Uint16Array(1))[0] & 0x0fff;
  }

  let ts = now;
  for (let i = 5; i >= 0; i -= 1) {
    bytes[i] = ts % 256;
    ts = Math.floor(ts / 256);
  }
  bytes[6] = 0x70 | ((v7Seq >> 8) & 0x0f);
  bytes[7] = v7Seq & 0xff;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytesToUuid(bytes);
}

async function uuidv5(namespace: string, name: string): Promise<string> {
  const nsBytes = uuidToBytes(namespace);
  const nameBytes = new TextEncoder().encode(name);
  const data = new Uint8Array(nsBytes.length + nameBytes.length);
  data.set(nsBytes, 0);
  data.set(nameBytes, nsBytes.length);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-1", data));
  const bytes = digest.slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytesToUuid(bytes);
}

function formatUuid(uuid: string, o: FormatOptions): string {
  let s = o.hyphens ? uuid : uuid.replace(/-/g, "");
  if (o.uppercase) s = s.toUpperCase();
  if (o.braces) s = `{${s}}`;
  else if (o.quotes) s = `"${s}"`;
  return `${o.prefix}${s}${o.suffix}`;
}

function separatorString(sep: SeparatorKind, custom: string): string {
  switch (sep) {
    case "newline":
      return "\n";
    case "comma":
      return ", ";
    case "space":
      return " ";
    case "tab":
      return "\t";
    default:
      return custom;
  }
}

function parseUuid(input: string): ParsedUuid | null {
  let s = input.trim();
  if (!s) return null;
  s = s.replace(/^urn:uuid:/i, "").trim();
  s = s.replace(/^[{[("'\s]+/, "").replace(/[}\])\"',;\s]+$/, "");

  const compact = s.replace(/-/g, "");
  const hyphensOk = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
  const compactOk = /^[0-9a-f]{32}$/i.test(compact);
  if (!hyphensOk && !compactOk) return null;

  const hex = compact.toLowerCase();
  const canonical = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  const version = parseInt(hex[12], 16);
  const variantByte = parseInt(hex.slice(16, 18), 16);

  let variant = "Future / unknown";
  if ((variantByte & 0x80) === 0) variant = "NCS (reserved)";
  else if ((variantByte & 0xc0) === 0x80) variant = "RFC 4122";
  else if ((variantByte & 0xe0) === 0xc0) variant = "Microsoft GUID";

  let timestamp: Date | null = null;
  try {
    if (version === 7) {
      const ms = parseInt(hex.slice(0, 12), 16);
      if (Number.isFinite(ms) && ms < 8.64e15) timestamp = new Date(ms);
    } else if (version === 1) {
      // Use string concatenation and parseInt instead of BigInt to support older TS targets
      const timeHex = `${hex.slice(13, 16)}${hex.slice(8, 12)}${hex.slice(0, 8)}`;
      const ticks = parseInt(timeHex, 16);
      const ms = Math.floor(ticks / 10000) - 12219292800000;
      if (Number.isFinite(ms) && Math.abs(ms) < 8.64e15) timestamp = new Date(ms);
    }
  } catch {
    timestamp = null;
  }

  return {
    canonical,
    version,
    variant,
    timestamp,
    isNil: /^0{32}$/.test(hex),
  };
}

function isValidUuid(value: string): boolean {
  return parseUuid(value) !== null;
}

async function copyText(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to legacy path */
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function downloadFile(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function formatTimestamp(date: Date | null): string {
  if (!date) return "—";
  return `${date.toISOString().replace("T", " ").slice(0, 19)} UTC`;
}

function stamp(): string {
  return new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
}

/* ------------------------------- styles ------------------------------ */

const styles = `
.uuidx{--u-accent:#ff5a1f;--u-accent2:#e64a14;--u-soft:#fff4ef;--u-line:#f0e5df;--u-ink:#1c1917;--u-muted:#8a7b74;display:flex;flex-direction:column;gap:16px;color:var(--u-ink);font-size:14px;line-height:1.5;font-variant-numeric:tabular-nums}
.uuidx *,.uuidx *::before,.uuidx *::after{box-sizing:border-box}
.uuidx h2,.uuidx h3,.uuidx p{margin:0}
.uuidx-hero{position:relative;overflow:hidden;border-radius:20px;padding:22px 24px;color:#fff;background:radial-gradient(130% 150% at 0% 0%,#ff8a53 0%,rgba(255,138,83,0) 55%),linear-gradient(120deg,#ff5a1f 0%,#e64a14 58%,#a93509 100%);box-shadow:0 26px 50px -30px rgba(230,74,20,.95)}
.uuidx-hero::after{content:"";position:absolute;right:-70px;bottom:-110px;width:260px;height:260px;border-radius:50%;background:rgba(255,255,255,.13)}
.uuidx-hero-main{position:relative;z-index:1;max-width:640px}
.uuidx-eyebrow{display:inline-block;font-size:11px;letter-spacing:.14em;font-weight:700;text-transform:uppercase;opacity:.85}
.uuidx-hero h2{font-size:22px;line-height:1.25;margin:8px 0 8px;font-weight:700;letter-spacing:-.01em; color:#fff}
.uuidx-hero p{font-size:13.5px;opacity:.92;max-width:58ch; color:#fff}
.uuidx-hero-chips{position:relative;z-index:1;display:flex;flex-wrap:wrap;gap:8px;margin-top:16px}
.uuidx-chip{display:inline-flex;align-items:center;gap:7px;font-size:12px;font-weight:600;padding:6px 12px;border-radius:999px;background:rgba(255,255,255,.18);border:1px solid rgba(255,255,255,.28);backdrop-filter:blur(6px)}
.uuidx-chip i{width:6px;height:6px;border-radius:50%;background:#fff;display:inline-block}
.uuidx-tabs{display:inline-flex;gap:4px;padding:4px;border-radius:14px;background:#fff;border:1px solid var(--u-line);box-shadow:0 10px 24px -22px rgba(28,25,23,.6);align-self:flex-start}
.uuidx-tab{border:0;background:transparent;font:inherit;font-weight:600;color:var(--u-muted);padding:9px 18px;border-radius:10px;cursor:pointer;transition:.18s}
.uuidx-tab:hover{color:var(--u-ink);background:var(--u-soft)}
.uuidx-tab.is-active{color:#fff;background:linear-gradient(135deg,#ff5a1f,#e64a14);box-shadow:0 10px 20px -12px rgba(230,74,20,.95)}
.uuidx-grid{display:grid;gap:16px;grid-template-columns:minmax(0,1fr) minmax(0,1.12fr);align-items:start}
.uuidx-card{background:#fff;border:1px solid var(--u-line);border-radius:18px;padding:18px;box-shadow:0 14px 34px -30px rgba(28,25,23,.55);display:flex;flex-direction:column;gap:14px;min-width:0}
.uuidx-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.uuidx-card-head h3{font-size:14px;font-weight:700;letter-spacing:.01em}
.uuidx-tag{font-size:11px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:#b93a0d;background:var(--u-soft);border:1px solid #ffd9c7;border-radius:999px;padding:4px 10px}
.uuidx-label{display:block;font-size:12px;font-weight:700;letter-spacing:.03em;text-transform:uppercase;color:var(--u-muted);margin-bottom:6px}
.uuidx-input,.uuidx-select{width:100%;border:1px solid var(--u-line);border-radius:12px;padding:10px 12px;font:inherit;background:#fff;color:var(--u-ink);outline:none;transition:.16s}
.uuidx-input:hover,.uuidx-select:hover{border-color:#e3d2c9}
.uuidx-input:focus,.uuidx-select:focus{border-color:var(--u-accent);box-shadow:0 0 0 4px rgba(255,90,31,.15)}
.uuidx-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace}
.uuidx-seg{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.uuidx-seg-btn{border:1px solid var(--u-line);background:#fff;border-radius:12px;padding:10px 6px;cursor:pointer;display:flex;flex-direction:column;gap:2px;align-items:center;transition:.16s;font:inherit;color:var(--u-ink)}
.uuidx-seg-btn small{font-size:10.5px;color:var(--u-muted);font-weight:600;letter-spacing:.02em}
.uuidx-seg-btn:hover{border-color:#ffc3a8;background:var(--u-soft)}
.uuidx-seg-btn.is-active{border-color:transparent;color:#fff;background:linear-gradient(135deg,#ff5a1f,#e64a14);box-shadow:0 12px 22px -14px rgba(230,74,20,.95)}
.uuidx-seg-btn.is-active small{color:rgba(255,255,255,.82)}
.uuidx-row2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.uuidx-range{width:100%;accent-color:var(--u-accent);margin:2px 0 0}
.uuidx-check{display:flex;align-items:center;gap:9px;font-size:13px;font-weight:600;color:#40342f;cursor:pointer;padding:7px 10px;border-radius:10px;border:1px solid transparent;transition:.15s}
.uuidx-check:hover{background:var(--u-soft);border-color:#ffe1d2}
.uuidx-check input{accent-color:var(--u-accent);width:16px;height:16px;cursor:pointer;flex:0 0 auto}
.uuidx-check-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px}
.uuidx-hint{font-size:12px;color:var(--u-muted);line-height:1.5}
.uuidx-preview{display:flex;align-items:center;gap:8px;border:1px dashed #ffc9ae;background:var(--u-soft);border-radius:12px;padding:9px 12px;font-size:12.5px;overflow:hidden}
.uuidx-preview span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.uuidx-preview b{font-size:10.5px;text-transform:uppercase;letter-spacing:.08em;color:#b93a0d;flex:0 0 auto}
.uuidx-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border:0;border-radius:12px;padding:12px 18px;font:inherit;font-weight:700;color:#fff;cursor:pointer;background:linear-gradient(135deg,#ff5a1f,#e64a14);box-shadow:0 16px 28px -18px rgba(230,74,20,.95);transition:.16s}
.uuidx-btn:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 20px 32px -18px rgba(230,74,20,1)}
.uuidx-btn:active:not(:disabled){transform:translateY(0)}
.uuidx-btn:disabled{opacity:.5;cursor:not-allowed;box-shadow:none}
.uuidx-btn-block{width:100%}
.uuidx-btn-ghost{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid var(--u-line);background:#fff;border-radius:11px;padding:9px 13px;font:inherit;font-size:12.5px;font-weight:600;color:#40342f;cursor:pointer;transition:.16s}
.uuidx-btn-ghost:hover:not(:disabled){border-color:#ffc3a8;background:var(--u-soft);color:#b93a0d}
.uuidx-btn-ghost:disabled{opacity:.45;cursor:not-allowed}
.uuidx-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.uuidx-actions-label{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--u-muted);margin-right:2px}
.uuidx-stats{display:flex;flex-wrap:wrap;gap:8px}
.uuidx-stat{display:flex;flex-direction:column;gap:1px;padding:7px 12px;border-radius:11px;background:var(--u-soft);border:1px solid #ffe0d1;min-width:74px}
.uuidx-stat b{font-size:14px;font-weight:700;color:#b93a0d;line-height:1.2}
.uuidx-stat span{font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--u-muted);font-weight:700}
.uuidx-list{max-height:min(46vh,420px);overflow:auto;border:1px solid var(--u-line);border-radius:14px;background:#fffdfc}
.uuidx-list-row{display:flex;align-items:center;gap:10px;padding:8px 12px;border-bottom:1px solid #f7efeb;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;transition:background .12s}
.uuidx-list-row:last-child{border-bottom:0}
.uuidx-list-row:hover{background:var(--u-soft)}
.uuidx-idx{flex:0 0 auto;width:34px;text-align:right;font-size:11px;color:#b9a89f;font-variant-numeric:tabular-nums;font-family:inherit}
.uuidx-val{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#2b2320;user-select:all}
.uuidx-mini{flex:0 0 auto;border:1px solid transparent;background:transparent;border-radius:8px;padding:4px 8px;font:inherit;font-size:11px;font-weight:700;color:#b93a0d;cursor:pointer;transition:.15s}
.uuidx-mini:hover{background:#fff;border-color:#ffc3a8}
.uuidx-mini.is-copied{background:#e9f9ef;color:#127a3f;border-color:#b7e9cb}
.uuidx-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:38px 18px;text-align:center;color:var(--u-muted);font-size:13px}
.uuidx-empty b{color:var(--u-ink);font-size:13.5px}
.uuidx-msg{font-size:12.5px;font-weight:600;border-radius:10px;padding:9px 12px;background:#eefaf2;color:#127a3f;border:1px solid #c6ecd6;display:flex;gap:8px;align-items:center}
.uuidx-msg.is-error{background:#fff1f0;color:#b3261e;border-color:#ffd0cc}
.uuidx-history{display:flex;flex-direction:column;gap:8px}
.uuidx-history-item{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;border:1px solid var(--u-line);border-radius:12px;background:#fffdfc;font-size:12.5px}
.uuidx-history-meta{display:flex;flex-direction:column;gap:1px;min-width:0}
.uuidx-history-meta b{font-weight:700}
.uuidx-history-meta span{font-size:11px;color:var(--u-muted)}
.uuidx-textarea{min-height:150px;resize:vertical;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;line-height:1.6}
.uuidx-table-wrap{overflow:auto;border:1px solid var(--u-line);border-radius:14px;max-height:min(48vh,460px)}
.uuidx-table{width:100%;border-collapse:collapse;font-size:12.5px}
.uuidx-table thead th{position:sticky;top:0;z-index:1;background:#fffaf8;text-align:left;font-size:10.5px;letter-spacing:.07em;text-transform:uppercase;color:var(--u-muted);font-weight:700;padding:9px 12px;border-bottom:1px solid var(--u-line);white-space:nowrap}
.uuidx-table td{padding:9px 12px;border-bottom:1px solid #f7efeb;vertical-align:middle;white-space:nowrap}
.uuidx-table tbody tr:last-child td{border-bottom:0}
.uuidx-table tbody tr:hover{background:var(--u-soft)}
.uuidx-table .uuidx-td-uuid{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;user-select:all;max-width:320px;overflow:hidden;text-overflow:ellipsis}
.uuidx-badge{display:inline-block;font-size:10.5px;font-weight:700;letter-spacing:.04em;padding:3px 8px;border-radius:999px;background:var(--u-soft);color:#b93a0d;border:1px solid #ffd9c7}
.uuidx-badge.is-bad{background:#fff1f0;color:#b3261e;border-color:#ffd0cc}
.uuidx-badge.is-good{background:#eefaf2;color:#127a3f;border-color:#c6ecd6}
.uuidx-divider{height:1px;background:var(--u-line);margin:2px 0}
@media (max-width:1000px){.uuidx-grid{grid-template-columns:minmax(0,1fr)}}
@media (max-width:560px){.uuidx-hero{padding:18px}.uuidx-hero h2{font-size:19px}.uuidx-check-grid,.uuidx-row2{grid-template-columns:minmax(0,1fr)}.uuidx-seg{grid-template-columns:repeat(3,minmax(0,1fr))}}
`;

/* ----------------------------- component ----------------------------- */

export default function UuidGenerator() {
  /* generation settings */
  const [version, setVersion] = useState<UuidVersion>("v4");
  const [count, setCount] = useState("10");
  const [uppercase, setUppercase] = useState(false);
  const [hyphens, setHyphens] = useState(true);
  const [braces, setBraces] = useState(false);
  const [quotes, setQuotes] = useState(false);
  const [prefix, setPrefix] = useState("");
  const [suffix, setSuffix] = useState("");
  const [separator, setSeparator] = useState<SeparatorKind>("newline");
  const [customSep, setCustomSep] = useState("");
  const [uniqueOnly, setUniqueOnly] = useState(false);
  const [sortOutput, setSortOutput] = useState(false);
  const [namespace, setNamespace] = useState("DNS");
  const [customNamespace, setCustomNamespace] = useState("");
  const [name, setName] = useState("example.com");

  /* results */
  const [raw, setRaw] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("generate");
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);

  /* validation tab */
  const [validateInput, setValidateInput] = useState("");
  const [validateMsg, setValidateMsg] = useState("");

  const copyTimer = useRef<number | null>(null);
  const historyId = useRef(1);
  const didInit = useRef(false);

  /* ------------------------------ derived ----------------------------- */

  const fmt = useMemo<FormatOptions>(
    () => ({ uppercase, hyphens, braces, quotes, prefix, suffix }),
    [uppercase, hyphens, braces, quotes, prefix, suffix]
  );

  const display = useMemo(() => {
    let list = [...raw];
    if (uniqueOnly) list = Array.from(new Set(list));
    if (sortOutput) list.sort();
    return list;
  }, [raw, uniqueOnly, sortOutput]);

  const formatted = useMemo(() => display.map((u) => formatUuid(u, fmt)), [display, fmt]);

  const sepString = useMemo(() => separatorString(separator, customSep), [separator, customSep]);

  const outputText = useMemo(() => formatted.join(sepString), [formatted, sepString]);

  const uniqueCount = useMemo(() => new Set(raw).size, [raw]);

  const byteSize = useMemo(
    () => (outputText ? new TextEncoder().encode(outputText).length : 0),
    [outputText]
  );

  const previewValue = useMemo(
    () => formatUuid(raw[0] ?? "00000000-0000-4000-8000-000000000000", fmt),
    [raw, fmt]
  );

  const validationRows = useMemo<ValidationRow[]>(() => {
    const tokens = validateInput.split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean);
    return tokens.map((input) => ({ input, parsed: parseUuid(input) }));
  }, [validateInput]);

  const validationSummary = useMemo(() => {
    const total = validationRows.length;
    const valid = validationRows.filter((r) => r.parsed).length;
    const seen = new Set<string>();
    let dupes = 0;
    validationRows.forEach((r) => {
      if (!r.parsed) return;
      if (seen.has(r.parsed.canonical)) dupes += 1;
      else seen.add(r.parsed.canonical);
    });
    return { total, valid, invalid: total - valid, dupes };
  }, [validationRows]);

  /* ----------------------------- behaviour ---------------------------- */

  const generate = useCallback(async () => {
    setError("");
    setStatus("");
    const batchSize = Number(count);
    if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000) {
      setRaw([]);
      setError("Enter a whole number from 1 to 1,000 UUIDs.");
      return;
    }
    try {
      setBusy(true);
      let values: string[] = [];

      if (version === "v5") {
        const ns = namespace === "custom" ? customNamespace.trim() : NAMESPACES[namespace];
        if (!isValidUuid(ns)) {
          setRaw([]);
          setError("Enter a valid namespace UUID (8-4-4-4-12 hexadecimal).");
          return;
        }
        const base = name.trim() || "example.com";
        values = await Promise.all(
          Array.from({ length: batchSize }, (_, i) =>
            uuidv5(ns, batchSize === 1 ? base : `${base}-${i + 1}`)
          )
        );
      } else if (version === "v7") {
        values = Array.from({ length: batchSize }, () => uuidv7());
      } else {
        values = Array.from({ length: batchSize }, () => uuidv4());
      }

      setRaw(values);
      setStatus(
        `Generated ${batchSize.toLocaleString()} UUID ${version.toUpperCase()} value${
          batchSize === 1 ? "" : "s"
        } using the browser cryptographic random-number generator.`
      );
      setHistory((prev) =>
        [
          {
            id: historyId.current++,
            version,
            count: batchSize,
            at: new Date().toISOString(),
            values,
          },
          ...prev,
        ].slice(0, 5)
      );
    } catch {
      setRaw([]);
      setError(
        "Secure random-number generation is unavailable in this browser context. Use HTTPS or a modern browser."
      );
    } finally {
      setBusy(false);
    }
  }, [version, count, namespace, customNamespace, name]);

  useEffect(() => {
    if (didInit.current) return;
    didInit.current = true;
    void generate();
  }, [generate]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void generate();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [generate]);

  useEffect(() => {
    return () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const flashCopied = (index: number) => {
    setCopiedIndex(index);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopiedIndex(null), 1200);
  };

  const handleCopyAll = async () => {
    const ok = await copyText(outputText);
    if (ok) {
      setError("");
      setStatus(`Copied ${formatted.length.toLocaleString()} UUID${formatted.length === 1 ? "" : "s"} to the clipboard.`);
    } else {
      setError("Clipboard access is unavailable in this browser.");
    }
  };

  const handleCopyOne = async (value: string, index: number) => {
    const ok = await copyText(value);
    if (ok) {
      flashCopied(index);
      setError("");
    } else {
      setError("Clipboard access is unavailable in this browser.");
    }
  };

  const handleCopyJson = async () => {
    const payload = JSON.stringify(
      {
        version,
        count: formatted.length,
        generatedAt: new Date().toISOString(),
        uuids: formatted,
      },
      null,
      2
    );
    const ok = await copyText(payload);
    if (ok) {
      setError("");
      setStatus("JSON array copied to clipboard.");
    } else {
      setError("Clipboard access is unavailable in this browser.");
    }
  };

  const handleDownload = (type: "txt" | "json" | "csv") => {
    if (!formatted.length) return;
    if (type === "txt") {
      downloadFile(`uuids-${version}-${stamp()}.txt`, outputText, "text/plain;charset=utf-8");
    } else if (type === "json") {
      const payload = JSON.stringify(
        { version, count: formatted.length, generatedAt: new Date().toISOString(), uuids: formatted },
        null,
        2
      );
      downloadFile(`uuids-${version}-${stamp()}.json`, payload, "application/json;charset=utf-8");
    } else {
      const rows = ["uuid", ...formatted.map((v) => `"${v.replace(/"/g, '""')}"`)];
      downloadFile(`uuids-${version}-${stamp()}.csv`, rows.join("\r\n"), "text/csv;charset=utf-8");
    }
    setError("");
    setStatus(`${type.toUpperCase()} file downloaded.`);
  };

  const clearOutput = () => {
    setRaw([]);
    setStatus("");
    setError("");
  };

  const reset = () => {
    setVersion("v4");
    setCount("10");
    setUppercase(false);
    setHyphens(true);
    setBraces(false);
    setQuotes(false);
    setPrefix("");
    setSuffix("");
    setSeparator("newline");
    setCustomSep("");
    setUniqueOnly(false);
    setSortOutput(false);
    setNamespace("DNS");
    setCustomNamespace("");
    setName("example.com");
    setRaw([]);
    setStatus("");
    setError("");
    setHistory([]);
    setValidateInput("");
    setValidateMsg("");
    setTab("generate");
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    setCopiedIndex(null);
  };

  /* -------------------------- validation tab -------------------------- */

  const validCanonical = useMemo(
    () => validationRows.filter((r) => r.parsed).map((r) => r.parsed!.canonical),
    [validationRows]
  );

  const copyValidUuids = async () => {
    const ok = await copyText(validCanonical.join("\n"));
    setValidateMsg(ok ? `Copied ${validCanonical.length} valid UUID${validCanonical.length === 1 ? "" : "s"}.` : "Clipboard access is unavailable in this browser.");
  };

  const removeInvalid = () => {
    const cleaned = validationRows.filter((r) => r.parsed).map((r) => r.parsed!.canonical);
    setValidateInput(cleaned.join("\n"));
    setValidateMsg(cleaned.length ? `Removed invalid entries — ${cleaned.length} valid UUID${cleaned.length === 1 ? "" : "s"} kept.` : "No valid UUIDs were found.");
  };

  const dedupeValidation = () => {
    const seen = new Set<string>();
    const unique: string[] = [];
    validationRows.forEach((r) => {
      if (!r.parsed) return;
      if (!seen.has(r.parsed.canonical)) {
        seen.add(r.parsed.canonical);
        unique.push(r.parsed.canonical);
      }
    });
    setValidateInput(unique.join("\n"));
    setValidateMsg(`Deduplicated — ${unique.length} unique UUID${unique.length === 1 ? "" : "s"}.`);
  };

  const downloadValid = () => {
    if (!validCanonical.length) return;
    downloadFile(`valid-uuids-${stamp()}.txt`, validCanonical.join("\n"), "text/plain;charset=utf-8");
    setValidateMsg("Downloaded the valid UUIDs.");
  };

  const sliderValue = Math.max(1, Math.min(1000, Number(count) || 1));

  /* ------------------------------- render ----------------------------- */

  return (
    <ToolShell title="UUID Generator" wide onReset={reset}>
      <style>{styles}</style>

      <div className="uuidx">
        {/* Hero */}
        <section className="uuidx-hero">
          <div className="uuidx-hero-main">
            <span className="uuidx-eyebrow">UUID GENERATOR · PRIVATE BY DESIGN</span>
            <h2>Generate bulletproof unique identifiers</h2>
            <p>
              UUID v4 (random), v7 (time-ordered) and v5 (deterministic, SHA-1) identifiers created
              with the browser&apos;s cryptographic random-number generator. Format, validate,
              inspect and export — all without a single byte leaving this page.
            </p>
          </div>
          <div className="uuidx-hero-chips">
            <span className="uuidx-chip"><i /> 1–1,000 per batch</span>
            <span className="uuidx-chip"><i /> 100% local</span>
            <span className="uuidx-chip"><i /> Validator &amp; inspector</span>
            <span className="uuidx-chip"><i /> TXT · JSON · CSV</span>
          </div>
        </section>

        {/* Tabs */}
        <div className="uuidx-tabs" role="tablist" aria-label="UUID tool modes">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "generate"}
            className={`uuidx-tab${tab === "generate" ? " is-active" : ""}`}
            onClick={() => setTab("generate")}
          >
            Generate
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "validate"}
            className={`uuidx-tab${tab === "validate" ? " is-active" : ""}`}
            onClick={() => setTab("validate")}
          >
            Validate &amp; inspect
          </button>
        </div>

        {tab === "generate" ? (
          <div className="uuidx-grid">
            {/* ------------------------- settings ------------------------ */}
            <section className="uuidx-card">
              <div className="uuidx-card-head">
                <h3>Generation settings</h3>
                <span className="uuidx-tag">{VERSION_LABEL[version]}</span>
              </div>

              <div>
                <span className="uuidx-label">UUID version</span>
                <div className="uuidx-seg" role="group" aria-label="UUID version">
                  {(["v4", "v7", "v5"] as UuidVersion[]).map((v) => (
                    <button
                      key={v}
                      type="button"
                      className={`uuidx-seg-btn${version === v ? " is-active" : ""}`}
                      onClick={() => setVersion(v)}
                      aria-pressed={version === v}
                    >
                      <strong>{v.toUpperCase()}</strong>
                      <small>{v === "v4" ? "Random" : v === "v7" ? "Time-ordered" : "Name-based"}</small>
                    </button>
                  ))}
                </div>
              </div>

              {version === "v5" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <label>
                    <span className="uuidx-label">Namespace</span>
                    <select
                      className="uuidx-select"
                      value={namespace}
                      onChange={(e) => setNamespace(e.target.value)}
                    >
                      <option value="DNS">DNS · 6ba7b810…</option>
                      <option value="URL">URL · 6ba7b811…</option>
                      <option value="OID">OID · 6ba7b812…</option>
                      <option value="X500">X.500 · 6ba7b814…</option>
                      <option value="custom">Custom namespace…</option>
                    </select>
                  </label>
                  {namespace === "custom" && (
                    <label>
                      <span className="uuidx-label">Custom namespace UUID</span>
                      <input
                        className="uuidx-input uuidx-mono"
                        value={customNamespace}
                        onChange={(e) => setCustomNamespace(e.target.value)}
                        placeholder="6ba7b810-9dad-11d1-80b4-00c04fd430c8"
                        spellCheck={false}
                      />
                    </label>
                  )}
                  <label>
                    <span className="uuidx-label">Name</span>
                    <input
                      className="uuidx-input"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="example.com"
                      spellCheck={false}
                    />
                  </label>
                  <p className="uuidx-hint">
                    v5 is deterministic: the same namespace + name always yields the same UUID. With a
                    batch larger than one, a numeric suffix (<span className="uuidx-mono">-1</span>,{" "}
                    <span className="uuidx-mono">-2</span>, …) is appended to each name.
                  </p>
                </div>
              )}

              <div>
                <label htmlFor="uuid-count">
                  <span className="uuidx-label">Number to generate</span>
                </label>
                <input
                  id="uuid-count"
                  className="uuidx-input"
                  type="number"
                  min={1}
                  max={1000}
                  step={1}
                  value={count}
                  onChange={(e) => {
                    setCount(e.target.value);
                    setError("");
                    setStatus("");
                  }}
                />
                <input
                  className="uuidx-range"
                  aria-label="UUID batch size"
                  type="range"
                  min={1}
                  max={1000}
                  value={sliderValue}
                  onChange={(e) => {
                    setCount(e.target.value);
                    setError("");
                    setStatus("");
                  }}
                />
              </div>

              <div className="uuidx-divider" />

              <div>
                <span className="uuidx-label">Formatting</span>
                <div className="uuidx-check-grid">
                  <label className="uuidx-check">
                    <input
                      type="checkbox"
                      checked={uppercase}
                      onChange={(e) => setUppercase(e.target.checked)}
                    />
                    Uppercase
                  </label>
                  <label className="uuidx-check">
                    <input
                      type="checkbox"
                      checked={hyphens}
                      onChange={(e) => setHyphens(e.target.checked)}
                    />
                    Hyphens
                  </label>
                  <label className="uuidx-check">
                    <input
                      type="checkbox"
                      checked={braces}
                      onChange={(e) => {
                        setBraces(e.target.checked);
                        if (e.target.checked) setQuotes(false);
                      }}
                    />
                    {"{ Braces }"}
                  </label>
                  <label className="uuidx-check">
                    <input
                      type="checkbox"
                      checked={quotes}
                      onChange={(e) => {
                        setQuotes(e.target.checked);
                        if (e.target.checked) setBraces(false);
                      }}
                    />
                    &quot;Quotes&quot;
                  </label>
                </div>
              </div>

              <div className="uuidx-row2">
                <label>
                  <span className="uuidx-label">Prefix</span>
                  <input
                    className="uuidx-input uuidx-mono"
                    value={prefix}
                    onChange={(e) => setPrefix(e.target.value)}
                    placeholder="e.g. id_"
                    spellCheck={false}
                  />
                </label>
                <label>
                  <span className="uuidx-label">Suffix</span>
                  <input
                    className="uuidx-input uuidx-mono"
                    value={suffix}
                    onChange={(e) => setSuffix(e.target.value)}
                    placeholder="e.g. ;"
                    spellCheck={false}
                  />
                </label>
              </div>

              <div className="uuidx-row2">
                <label>
                  <span className="uuidx-label">Separator</span>
                  <select
                    className="uuidx-select"
                    value={separator}
                    onChange={(e) => setSeparator(e.target.value as SeparatorKind)}
                  >
                    <option value="newline">New line</option>
                    <option value="comma">Comma + space</option>
                    <option value="space">Space</option>
                    <option value="tab">Tab</option>
                    <option value="custom">Custom…</option>
                  </select>
                </label>
                {separator === "custom" ? (
                  <label>
                    <span className="uuidx-label">Custom separator</span>
                    <input
                      className="uuidx-input uuidx-mono"
                      value={customSep}
                      onChange={(e) => setCustomSep(e.target.value)}
                      placeholder=", "
                      spellCheck={false}
                    />
                  </label>
                ) : (
                  <div style={{ display: "flex", alignItems: "flex-end" }}>
                    <p className="uuidx-hint" style={{ paddingBottom: 10 }}>
                      Applied between every value in copy &amp; download output.
                    </p>
                  </div>
                )}
              </div>

              <div className="uuidx-check-grid">
                <label className="uuidx-check">
                  <input
                    type="checkbox"
                    checked={uniqueOnly}
                    onChange={(e) => setUniqueOnly(e.target.checked)}
                  />
                  Remove duplicates
                </label>
                <label className="uuidx-check">
                  <input
                    type="checkbox"
                    checked={sortOutput}
                    onChange={(e) => setSortOutput(e.target.checked)}
                  />
                  Sort output
                </label>
              </div>

              <div className="uuidx-preview">
                <b>Preview</b>
                <span className="uuidx-mono">{previewValue}</span>
              </div>

              <button
                className="uuidx-btn uuidx-btn-block"
                type="button"
                onClick={() => void generate()}
                disabled={busy}
              >
                {busy ? "Generating…" : `Generate ${version.toUpperCase()} UUIDs`}
              </button>
              <p className="uuidx-hint">
                Tip: press <b>Ctrl / ⌘ + Enter</b> to generate instantly. Batch size is limited to
                1–1,000.
              </p>
            </section>

            {/* -------------------------- output ------------------------- */}
            <section className="uuidx-card">
              <div className="uuidx-card-head">
                <h3>Generated UUIDs</h3>
                <span className="uuidx-tag">
                  {formatted.length.toLocaleString()} value{formatted.length === 1 ? "" : "s"}
                </span>
              </div>

              <div className="uuidx-stats">
                <div className="uuidx-stat">
                  <b>{formatted.length.toLocaleString()}</b>
                  <span>Output</span>
                </div>
                <div className="uuidx-stat">
                  <b>{uniqueCount.toLocaleString()}</b>
                  <span>Unique</span>
                </div>
                <div className="uuidx-stat">
                  <b>{byteSize.toLocaleString()}</b>
                  <span>Bytes</span>
                </div>
                <div className="uuidx-stat">
                  <b>{version.toUpperCase()}</b>
                  <span>Version</span>
                </div>
              </div>

              {formatted.length ? (
                <div className="uuidx-list" role="list">
                  {formatted.map((value, index) => (
                    <div className="uuidx-list-row" role="listitem" key={`${value}-${index}`}>
                      <span className="uuidx-idx">{index + 1}</span>
                      <span className="uuidx-val" title={value}>
                        {value}
                      </span>
                      <button
                        type="button"
                        className={`uuidx-mini${copiedIndex === index ? " is-copied" : ""}`}
                        onClick={() => void handleCopyOne(value, index)}
                        aria-label={`Copy UUID ${index + 1}`}
                      >
                        {copiedIndex === index ? "Copied" : "Copy"}
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="uuidx-empty">
                  <b>No identifiers yet</b>
                  <span>Choose your settings and hit “Generate” — results show up here instantly.</span>
                </div>
              )}

              <div className="uuidx-actions">
                <button
                  className="uuidx-btn-ghost"
                  type="button"
                  disabled={!formatted.length}
                  onClick={() => void handleCopyAll()}
                >
                  Copy all
                </button>
                <button
                  className="uuidx-btn-ghost"
                  type="button"
                  disabled={!formatted.length}
                  onClick={() => void handleCopyJson()}
                >
                  Copy as JSON
                </button>
                <span className="uuidx-actions-label">Download</span>
                <button
                  className="uuidx-btn-ghost"
                  type="button"
                  disabled={!formatted.length}
                  onClick={() => handleDownload("txt")}
                >
                  TXT
                </button>
                <button
                  className="uuidx-btn-ghost"
                  type="button"
                  disabled={!formatted.length}
                  onClick={() => handleDownload("json")}
                >
                  JSON
                </button>
                <button
                  className="uuidx-btn-ghost"
                  type="button"
                  disabled={!formatted.length}
                  onClick={() => handleDownload("csv")}
                >
                  CSV
                </button>
                <button
                  className="uuidx-btn-ghost"
                  type="button"
                  disabled={!formatted.length && !status && !error}
                  onClick={clearOutput}
                >
                  Clear
                </button>
              </div>

              {(error || status) && (
                <p className={`uuidx-msg${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>
                  {error || status}
                </p>
              )}

              {history.length > 0 && (
                <>
                  <div className="uuidx-divider" />
                  <div>
                    <span className="uuidx-label">Recent batches</span>
                    <div className="uuidx-history">
                      {history.map((entry) => (
                        <div className="uuidx-history-item" key={entry.id}>
                          <div className="uuidx-history-meta">
                            <b>
                              {entry.count.toLocaleString()} × {entry.version.toUpperCase()}
                            </b>
                            <span>{new Date(entry.at).toLocaleTimeString()}</span>
                          </div>
                          <div style={{ display: "flex", gap: 6 }}>
                            <button
                              type="button"
                              className="uuidx-btn-ghost"
                              onClick={() => {
                                setVersion(entry.version);
                                setCount(String(entry.count));
                                setRaw(entry.values);
                                setError("");
                                setStatus(`Restored batch of ${entry.count} UUID ${entry.version.toUpperCase()} values.`);
                              }}
                            >
                              Restore
                            </button>
                            <button
                              type="button"
                              className="uuidx-btn-ghost"
                              onClick={() => {
                                const text = entry.values
                                  .map((u) => formatUuid(u, fmt))
                                  .join(sepString);
                                void copyText(text).then((ok) => {
                                  setError(ok ? "" : "Clipboard access is unavailable in this browser.");
                                  if (ok) setStatus("Batch copied to clipboard.");
                                });
                              }}
                            >
                              Copy
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </section>
          </div>
        ) : (
          /* -------------------------- validate tab ------------------------- */
          <div className="uuidx-grid">
            <section className="uuidx-card">
              <div className="uuidx-card-head">
                <h3>Paste identifiers to validate</h3>
                <span className="uuidx-tag">Offline inspection</span>
              </div>

              <textarea
                className="uuidx-input uuidx-textarea"
                value={validateInput}
                onChange={(e) => {
                  setValidateInput(e.target.value);
                  setValidateMsg("");
                }}
                placeholder={"Paste UUIDs separated by spaces, commas or new lines…\n\n6ba7b810-9dad-11d1-80b4-00c04fd430c8\n018f3c1e-9b3d-7c2a-9f1e-2b4d6a8c0e1f"}
                spellCheck={false}
                aria-label="UUIDs to validate"
                style={{height: "250px"}}
              />

              <div className="uuidx-actions">
                <button
                  className="uuidx-btn-ghost"
                  type="button"
                  onClick={() => {
                    setValidateInput(SAMPLE_VALIDATE);
                    setValidateMsg("Loaded a sample list.");
                  }}
                >
                  Load sample
                </button>
                <button
                  className="uuidx-btn-ghost"
                  type="button"
                  disabled={!validCanonical.length}
                  onClick={() => void copyValidUuids()}
                >
                  Copy valid
                </button>
                <button
                  className="uuidx-btn-ghost"
                  type="button"
                  disabled={!validationRows.length}
                  onClick={removeInvalid}
                >
                  Remove invalid
                </button>
                <button
                  className="uuidx-btn-ghost"
                  type="button"
                  disabled={!validCanonical.length}
                  onClick={dedupeValidation}
                >
                  Dedupe
                </button>
                <button
                  className="uuidx-btn-ghost"
                  type="button"
                  disabled={!validCanonical.length}
                  onClick={downloadValid}
                >
                  Download valid
                </button>
                <button
                  className="uuidx-btn-ghost"
                  type="button"
                  disabled={!validateInput}
                  onClick={() => {
                    setValidateInput("");
                    setValidateMsg("");
                  }}
                >
                  Clear
                </button>
              </div>

              {validateMsg && (
                <p className="uuidx-msg" role="status">
                  {validateMsg}
                </p>
              )}

              <p className="uuidx-hint">
                Accepts hyphenated, compact (32 hex characters), braced, quoted and{" "}
                <span className="uuidx-mono">urn:uuid:</span> prefixed values. Version, variant and the
                embedded timestamp (v1 / v7) are decoded locally.
              </p>
            </section>

            <section className="uuidx-card">
              <div className="uuidx-card-head">
                <h3>Inspection report</h3>
                <span className="uuidx-tag">{validationSummary.total.toLocaleString()} parsed</span>
              </div>

              <div className="uuidx-stats">
                <div className="uuidx-stat">
                  <b>{validationSummary.total.toLocaleString()}</b>
                  <span>Total</span>
                </div>
                <div className="uuidx-stat">
                  <b>{validationSummary.valid.toLocaleString()}</b>
                  <span>Valid</span>
                </div>
                <div className="uuidx-stat">
                  <b>{validationSummary.invalid.toLocaleString()}</b>
                  <span>Invalid</span>
                </div>
                <div className="uuidx-stat">
                  <b>{validationSummary.dupes.toLocaleString()}</b>
                  <span>Duplicates</span>
                </div>
              </div>

              {validationRows.length ? (
                <div className="uuidx-table-wrap">
                  <table className="uuidx-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>UUID</th>
                        <th>Version</th>
                        <th>Variant</th>
                        <th>Timestamp</th>
                        <th>State</th>
                      </tr>
                    </thead>
                    <tbody>
                      {validationRows.map((row, index) => (
                        <tr key={`${row.input}-${index}`}>
                          <td>{index + 1}</td>
                          <td className="uuidx-td-uuid" title={row.input}>
                            {row.parsed ? row.parsed.canonical : row.input}
                          </td>
                          <td>
                            {row.parsed
                              ? row.parsed.isNil
                                ? "Nil"
                                : `v${row.parsed.version}`
                              : "—"}
                          </td>
                          <td>{row.parsed ? row.parsed.variant : "—"}</td>
                          <td>{row.parsed ? formatTimestamp(row.parsed.timestamp) : "—"}</td>
                          <td>
                            <span className={`uuidx-badge ${row.parsed ? "is-good" : "is-bad"}`}>
                              {row.parsed ? "Valid" : "Invalid"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="uuidx-empty">
                  <b>Nothing to inspect</b>
                  <span>Paste one or more UUIDs on the left, or load the sample list.</span>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </ToolShell>
  );
}