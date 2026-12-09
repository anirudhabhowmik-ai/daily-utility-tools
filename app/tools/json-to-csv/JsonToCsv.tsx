"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ================================ types ================================= */

type InputMode = "json" | "ndjson";
type ArrayMode = "json" | "join" | "explode";
type QuoteStyle = "minimal" | "all" | "nonNumeric";
type LineEnding = "crlf" | "lf";
type ColumnOrder = "union" | "first";

type FlattenOptions = {
  separator: string;
  arrayMode: ArrayMode;
  maxDepth: number;
  nullValue: string;
  columnOrder: ColumnOrder;
};

type CsvOptions = {
  delimiter: string;
  header: boolean;
  quoteStyle: QuoteStyle;
  guardFormulas: boolean;
  lineEnding: LineEnding;
  excelHint: boolean;
};

type Table = { rows: Record<string, string>[]; columns: string[] };

/* ============================== constants =============================== */

const NUMERIC_RE = /^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

const SAMPLE = `[
  {
    "id": 1,
    "name": "Ada Lovelace",
    "email": "ada@example.com",
    "active": true,
    "score": 98.5,
    "profile": {
      "role": "Engineer",
      "location": { "city": "London", "country": "UK" }
    },
    "tags": ["math", "computing"],
    "createdAt": "2024-01-12"
  },
  {
    "id": 2,
    "name": "Grace Hopper",
    "email": "grace@example.com",
    "active": false,
    "score": 91.25,
    "profile": {
      "role": "Admiral",
      "location": { "city": "New York", "country": "US" }
    },
    "tags": ["compilers", "navy"],
    "createdAt": "2024-02-03"
  },
  {
    "id": 3,
    "name": "Alan Turing",
    "email": "alan@example.com",
    "active": true,
    "score": 95,
    "profile": {
      "role": "Researcher",
      "location": { "city": "Manchester", "country": "UK" }
    },
    "tags": ["cryptography", "ai"],
    "createdAt": "2024-03-21"
  }
]`;

/* =============================== helpers ================================ */

function formatBytes(n: number): string {
  if (!n) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(2)} MB`;
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function escapeKey(key: string, separator: string): string {
  const escaped = key.replace(/~/g, "~0");
  const joined = separator ? escaped.split(separator).join("~1") : escaped;
  return joined || "~2";
}

function flattenInto(
  value: unknown,
  opts: FlattenOptions,
  prefix: string,
  depth: number,
  out: Record<string, string>
): Record<string, string> {
  if (Array.isArray(value)) {
    if (opts.arrayMode === "explode" && (opts.maxDepth === 0 || depth < opts.maxDepth)) {
      if (value.length === 0) {
        out[prefix || "value"] = "";
        return out;
      }
      value.forEach((child, index) => {
        const key = prefix ? `${prefix}${opts.separator}${index}` : String(index);
        flattenInto(child, opts, key, depth + 1, out);
      });
      return out;
    }
    if (opts.arrayMode === "join") {
      out[prefix || "value"] = value
        .map((v) =>
          v === null || v === undefined
            ? ""
            : typeof v === "object"
              ? JSON.stringify(v)
              : String(v)
        )
        .join("; ");
      return out;
    }
    out[prefix || "value"] = JSON.stringify(value);
    return out;
  }

  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) {
      out[prefix || "value"] = "";
      return out;
    }
    if (opts.maxDepth > 0 && depth >= opts.maxDepth) {
      out[prefix || "value"] = JSON.stringify(value);
      return out;
    }
    for (const [key, child] of entries) {
      const segment = escapeKey(key, opts.separator);
      flattenInto(
        child,
        opts,
        prefix ? `${prefix}${opts.separator}${segment}` : segment,
        depth + 1,
        out
      );
    }
    return out;
  }

  out[prefix || "value"] =
    value === null || value === undefined ? opts.nullValue : String(value);
  return out;
}

function humanizeJsonError(text: string, err: Error): string {
  const message = err.message || "Invalid JSON.";
  const match = message.match(/position\s+(\d+)/i);
  if (match) {
    const pos = Math.min(Number(match[1]), text.length);
    const before = text.slice(0, pos);
    const line = before.split("\n").length;
    const column = pos - before.lastIndexOf("\n");
    return `${message} — line ${line}, column ${column}.`;
  }
  if (/unexpected end/i.test(message)) return "Unexpected end of JSON input — a bracket or quote is missing.";
  return message;
}

function parseDocument(source: string, mode: InputMode): unknown {
  const text = source.trim();
  if (!text) throw new Error("Paste, upload, or drop some JSON first.");

  if (mode === "ndjson") {
    const lines = source.split(/\r?\n/).filter((line) => line.trim().length > 0);
    if (!lines.length) throw new Error("No JSON Lines records were found.");
    return lines.map((line, index) => {
      try {
        return JSON.parse(line);
      } catch (e) {
        const detail = e instanceof Error ? e.message : "Invalid JSON.";
        throw new Error(`Line ${index + 1} is not valid JSON: ${detail}`);
      }
    });
  }

  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(humanizeJsonError(text, e instanceof Error ? e : new Error("Invalid JSON.")));
  }
}

function resolvePath(root: unknown, path: string): unknown {
  const trimmed = path.trim();
  if (!trimmed) return root;
  const segments = trimmed.split(".").map((s) => s.trim()).filter(Boolean);
  let cursor: unknown = root;
  for (const segment of segments) {
    if (cursor === null || cursor === undefined) {
      throw new Error(`Root path "${trimmed}" is invalid — "${segment}" was not found.`);
    }
    if (Array.isArray(cursor) && /^\d+$/.test(segment)) {
      cursor = cursor[Number(segment)];
      continue;
    }
    if (typeof cursor === "object" && segment in (cursor as Record<string, unknown>)) {
      cursor = (cursor as Record<string, unknown>)[segment];
      continue;
    }
    throw new Error(`Root path "${trimmed}" is invalid — "${segment}" was not found.`);
  }
  return cursor;
}

function suggestRootPath(value: unknown): string | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value as Record<string, unknown>);
  const arrays = entries.filter(([, v]) => Array.isArray(v));
  if (arrays.length === 1 && entries.length <= 3) return arrays[0][0];
  return null;
}

function buildTable(records: unknown[], opts: FlattenOptions): Table {
  if (!records.length) {
    throw new Error("The dataset is empty — nothing to convert.");
  }
  const rows = records.map((record) => flattenInto(record, opts, "", 0, {}));

  let columns: string[];
  if (opts.columnOrder === "first") {
    columns = Object.keys(rows[0]);
  } else {
    const seen = new Set<string>();
    columns = [];
    for (const row of rows) {
      for (const key of Object.keys(row)) {
        if (!seen.has(key)) {
          seen.add(key);
          columns.push(key);
        }
      }
    }
  }

  if (!columns.length) {
    throw new Error(
      "No exportable fields were found. Check the root path, or try a different flatten mode."
    );
  }
  return { rows, columns };
}

function buildCsv(rows: Record<string, string>[], columns: string[], opts: CsvOptions): string {
  const delimiter = opts.delimiter || ",";
  const newline = opts.lineEnding === "lf" ? "\n" : "\r\n";

  const encode = (raw: string): string => {
    let value = raw ?? "";

    if (opts.guardFormulas && value && /^\s*[=+\-@]/.test(value) && !NUMERIC_RE.test(value.trim())) {
      value = `'${value}`;
    }

    let quote = false;
    if (opts.quoteStyle === "all") quote = true;
    else if (opts.quoteStyle === "nonNumeric") quote = !NUMERIC_RE.test(value);

    if (!quote && (value.includes(delimiter) || /["\r\n]/.test(value) || value !== value.trim())) {
      quote = true;
    }

    return quote ? `"${value.replace(/"/g, '""')}"` : value;
  };

  const lines: string[] = [];

  if (opts.excelHint && delimiter.length === 1 && !/[\r\n"]/.test(delimiter)) {
    lines.push(`sep=${delimiter}`);
  }
  if (opts.header) {
    lines.push(columns.map((column) => encode(column)).join(delimiter));
  }
  for (const row of rows) {
    lines.push(columns.map((column) => encode(row[column] ?? "")).join(delimiter));
  }

  return lines.join(newline);
}

/* ================================ styles ================================ */

const CSS = `
.j2c{--panel:#ffffff;--panel-2:#f9fafb;--line:#e5e7eb;--line-2:#d1d5db;
  --txt:#111827;--muted:#6b7280;--accent:#ff5a1f;--accent-2:#e64a14;
  color:var(--txt);display:flex;flex-direction:column;gap:16px;font-size:14px;line-height:1.5}
.j2c *,.j2c *::before,.j2c *::after{box-sizing:border-box}

.j2c-hero{display:flex;justify-content:space-between;align-items:flex-start;gap:18px;flex-wrap:wrap;
  padding:20px 22px;border-radius:18px;border:1px solid rgba(255,90,31,.2);
  background:radial-gradient(120% 140% at 0% 0%,rgba(255,90,31,.06),rgba(230,74,20,.02) 42%,transparent 72%),#ffffff}
.j2c-eyebrow{display:inline-block;font-size:10.5px;font-weight:800;letter-spacing:.16em;text-transform:uppercase;color:var(--accent)}
.j2c-title{margin:8px 0 6px;font-size:21px;line-height:1.25;font-weight:750;color:var(--txt);letter-spacing:-.01em}
.j2c-sub{margin:0;max-width:72ch;font-size:13px;color:var(--muted)}
.j2c-badges{display:flex;gap:8px;flex-wrap:wrap}
.j2c-badge{font-size:11px;font-weight:700;padding:6px 11px;border-radius:999px;white-space:nowrap;
  border:1px solid var(--line);background:#ffffff;color:var(--muted)}
.j2c-badge.is-accent{border-color:rgba(255,90,31,.35);background:#fff7ed;color:var(--accent-2)}

.j2c-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}
@media (max-width:920px){.j2c-grid{grid-template-columns:1fr}}

.j2c-card{background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:16px;
  display:flex;flex-direction:column;gap:14px;
  box-shadow:0 4px 6px -1px rgba(0,0,0,.03),0 2px 4px -1px rgba(0,0,0,.02)}
.j2c-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.j2c-card-head h3{margin:0;font-size:12px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;color:var(--muted)}
.j2c-head-actions{display:flex;gap:6px;flex-wrap:wrap}

.j2c-chip{font:inherit;font-size:12px;font-weight:600;padding:6px 10px;border-radius:8px;cursor:pointer;
  border:1px solid var(--line-2);background:#ffffff;color:var(--txt);transition:.15s}
.j2c-chip:hover:not(:disabled){border-color:var(--accent);color:var(--accent-2);background:#fff7ed}
.j2c-chip:disabled{opacity:.4;cursor:not-allowed}
.j2c-chip.is-danger:hover:not(:disabled){border-color:#ef4444;background:#fef2f2;color:#b91c1c}

.j2c-drop{position:relative}
.j2c-drop-overlay{position:absolute;inset:0;border-radius:12px;border:2px dashed var(--accent);
  background:rgba(255,90,31,.05);display:flex;align-items:center;justify-content:center;
  font-weight:800;color:var(--accent-2);pointer-events:none;backdrop-filter:blur(2px);z-index:3}

.j2c-code{width:100%;min-height:290px;resize:vertical;tab-size:2;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;
  font-size:12.5px;line-height:1.65;padding:14px;border-radius:12px;
  border:1px solid var(--line-2);background:#ffffff;color:var(--txt);outline:none;
  transition:border-color .15s,box-shadow .15s}
.j2c-code:focus{border-color:var(--accent);box-shadow:0 0 0 3px rgba(255,90,31,.15)}
.j2c-code::placeholder{color:#9ca3af}
.j2c-code[readonly]{cursor:text;background:#f9fafb}

.j2c-row{display:flex;gap:12px;flex-wrap:wrap}
.j2c-field{display:flex;flex-direction:column;gap:6px;flex:1 1 150px;min-width:0}
.j2c-field>span{font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:var(--muted)}
.j2c-field>span em{font-style:normal;text-transform:none;letter-spacing:0;color:#9ca3af;font-weight:600}

.j2c-input,.j2c-select{width:100%;font:inherit;font-size:13px;padding:9px 11px;border-radius:10px;
  border:1px solid var(--line-2);background:#ffffff;color:var(--txt);outline:none;transition:.15s}
.j2c-input:focus,.j2c-select:focus{border-color:var(--accent);box-shadow:0 0 0 3px rgba(255,90,31,.15)}
.j2c-input::placeholder{color:#9ca3af}
.j2c-select{appearance:none;padding-right:30px;cursor:pointer;
  background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%236b7280' stroke-width='1.7' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E");
  background-repeat:no-repeat;background-position:right 11px center;background-size:11px}
.j2c-select option{background:#ffffff;color:var(--txt)}

.j2c-group{display:flex;flex-direction:column;gap:12px;padding-top:14px;border-top:1px dashed var(--line)}
.j2c-group:first-of-type{padding-top:0;border-top:0}
.j2c-group h4{margin:0;font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--accent)}

.j2c-checks{display:grid;grid-template-columns:1fr 1fr;gap:8px}
@media (max-width:620px){.j2c-checks{grid-template-columns:1fr}}
.j2c-check{display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:600;color:var(--txt);
  cursor:pointer;padding:9px 11px;border-radius:10px;border:1px solid var(--line);
  background:#ffffff;transition:.15s;user-select:none}
.j2c-check:hover{border-color:var(--accent);background:#fff7ed}
.j2c-check input{accent-color:var(--accent);width:15px;height:15px;margin:0;cursor:pointer;flex:0 0 auto}
.j2c-check code{font-size:11px;padding:1px 5px;border-radius:5px;background:#f3f4f6;color:var(--accent-2);border:1px solid var(--line)}

.j2c-seg{display:inline-flex;gap:3px;padding:3px;border-radius:10px;background:#f3f4f6;border:1px solid var(--line)}
.j2c-seg button{font:inherit;font-size:12.5px;font-weight:700;padding:6px 13px;border-radius:7px;border:0;
  background:transparent;color:var(--muted);cursor:pointer;transition:.15s;white-space:nowrap}
.j2c-seg button:hover{color:var(--txt)}
.j2c-seg button.is-active{background:linear-gradient(135deg,var(--accent),var(--accent-2));color:#ffffff;
  box-shadow:0 4px 12px -4px rgba(255,90,31,.6)}

.j2c-primary{font:inherit;font-weight:750;font-size:13.5px;padding:11px 20px;border-radius:11px;border:0;
  cursor:pointer;color:#ffffff;background:linear-gradient(135deg,var(--accent),var(--accent-2));
  box-shadow:0 10px 20px -10px rgba(255,90,31,.8);transition:.15s;display:inline-flex;align-items:center;gap:8px}
.j2c-primary:hover:not(:disabled){filter:brightness(1.05);transform:translateY(-1px)}
.j2c-primary:active:not(:disabled){transform:translateY(0)}
.j2c-primary:disabled{opacity:.5;cursor:not-allowed;transform:none;filter:none;box-shadow:none}

.j2c-secondary{font:inherit;font-weight:700;font-size:13px;padding:10px 16px;border-radius:11px;cursor:pointer;
  border:1px solid rgba(255,90,31,.3);background:#fff7ed;color:var(--accent-2);transition:.15s}
.j2c-secondary:hover:not(:disabled){background:#ffedd5;border-color:var(--accent);color:var(--accent)}
.j2c-secondary:disabled{opacity:.5;cursor:not-allowed}

.j2c-actions{display:flex;gap:10px;flex-wrap:wrap;align-items:center}

.j2c-stats{display:flex;gap:8px;flex-wrap:wrap}
.j2c-stat{display:flex;flex-direction:column;gap:2px;padding:9px 15px;border-radius:11px;
  background:#f9fafb;border:1px solid var(--line);min-width:98px}
.j2c-stat b{font-size:15px;font-weight:800;color:var(--txt);letter-spacing:-.01em}
.j2c-stat span{font-size:10px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;color:var(--muted)}

.j2c-msg{display:flex;align-items:flex-start;gap:8px;font-size:12.5px;font-weight:600;line-height:1.5;
  padding:10px 13px;border-radius:10px;border:1px solid #bbf7d0;
  background:#f0fdf4;color:#166534;word-break:break-word}
.j2c-msg.is-error{border-color:#fecaca;background:#fef2f2;color:#991b1b}

.j2c-cols{display:flex;gap:6px;flex-wrap:wrap;max-height:112px;overflow:auto;padding:2px 2px 4px}
.j2c-col{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;font-weight:700;
  padding:5px 10px;border-radius:999px;cursor:pointer;transition:.15s;white-space:nowrap;
  border:1px solid rgba(255,90,31,.35);background:#fff7ed;color:var(--accent-2)}
.j2c-col:hover{border-color:var(--accent);color:var(--accent)}
.j2c-col.is-off{border-color:var(--line);background:#f3f4f6;color:#9ca3af;text-decoration:line-through}

.j2c-table-wrap{overflow:auto;max-height:460px;border-radius:12px;border:1px solid var(--line);background:#ffffff}
.j2c-table{border-collapse:separate;border-spacing:0;width:max-content;min-width:100%;
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}
.j2c-table th{position:sticky;top:0;z-index:2;background:#f9fafb;color:var(--accent-2);text-align:left;
  padding:10px 13px;font-weight:800;white-space:nowrap;border-bottom:1px solid var(--line-2)}
.j2c-table td{padding:8px 13px;color:var(--txt);white-space:nowrap;max-width:340px;overflow:hidden;
  text-overflow:ellipsis;border-bottom:1px solid var(--line)}
.j2c-table tbody tr:hover td{background:#fff7ed}
.j2c-table td.is-empty{color:#9ca3af}
.j2c-table .j2c-rownum{position:sticky;left:0;z-index:1;background:#ffffff;color:#9ca3af;
  text-align:right;font-weight:700;border-right:1px solid var(--line);min-width:52px}
.j2c-table th.j2c-rownum{z-index:3;background:#f9fafb}

.j2c-note{margin:0;font-size:12px;line-height:1.65;color:var(--muted)}
.j2c-note code{font-size:11.5px;padding:1px 5px;border-radius:5px;background:#f3f4f6;color:var(--accent-2);border:1px solid var(--line)}
.j2c-note strong{color:var(--txt)}
.j2c-empty{display:flex;align-items:center;justify-content:center;text-align:center;padding:42px 20px;
  border-radius:12px;border:1px dashed var(--line-2);background:#f9fafb;color:var(--muted);font-size:13px}
`;

/* =============================== component ============================== */

export default function JsonToCsv() {
  const [input, setInput] = useState("");
  const [table, setTable] = useState<Table | null>(null);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [ms, setMs] = useState<number | null>(null);
  const [tab, setTab] = useState<"csv" | "table">("csv");
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<InputMode>("json");
  const [rootPath, setRootPath] = useState("");
  const [separator, setSeparator] = useState(".");
  const [arrayMode, setArrayMode] = useState<ArrayMode>("json");
  const [maxDepth, setMaxDepth] = useState("0");
  const [nullValue, setNullValue] = useState("");
  const [columnOrder, setColumnOrder] = useState<ColumnOrder>("union");
  const [dropEmptyColumns, setDropEmptyColumns] = useState(false);

  const [delimiterPreset, setDelimiterPreset] = useState(",");
  const [customDelimiter, setCustomDelimiter] = useState(":");
  const [header, setHeader] = useState(true);
  const [quoteStyle, setQuoteStyle] = useState<QuoteStyle>("minimal");
  const [guardFormulas, setGuardFormulas] = useState(true);
  const [lineEnding, setLineEnding] = useState<LineEnding>("crlf");
  const [bom, setBom] = useState(false);
  const [excelHint, setExcelHint] = useState(false);

  const delimiter = delimiterPreset === "custom" ? customDelimiter || "," : delimiterPreset;

  const convert = useCallback(
    (manual = false) => {
      if (!input.trim()) {
        setTable(null);
        setExcluded(new Set());
        setMs(null);
        setStatus("");
        if (manual) setError("Paste some JSON (or drop a file) to convert.");
        return;
      }

      const started = performance.now();
      try {
        const parsed = parseDocument(input, mode);
        let doc: unknown = parsed;
        if (rootPath.trim()) doc = resolvePath(parsed, rootPath);

        const records = Array.isArray(doc) ? doc : [doc];
        const next = buildTable(records, {
          separator,
          arrayMode,
          maxDepth: Math.max(0, Number(maxDepth) || 0),
          nullValue,
          columnOrder,
        });

        setTable(next);
        setExcluded(new Set());
        setError("");
        setMs(Math.max(0, performance.now() - started));

        const hint = !rootPath.trim() ? suggestRootPath(parsed) : null;
        setStatus(
          `Converted ${next.rows.length.toLocaleString()} record${
            next.rows.length === 1 ? "" : "s"
          } into ${next.columns.length.toLocaleString()} column${
            next.columns.length === 1 ? "" : "s"
          }.` +
            (hint
              ? ` Tip: your JSON is wrapped — set Root path to "${hint}" to export that array.`
              : "")
        );
      } catch (e) {
        setTable(null);
        setMs(null);
        setStatus("");
        setError(e instanceof Error ? e.message : "Could not convert JSON to CSV.");
      }
    },
    [input, mode, rootPath, separator, arrayMode, maxDepth, nullValue, columnOrder]
  );

  useEffect(() => {
    if (!input.trim()) {
      setTable(null);
      setExcluded(new Set());
      setError("");
      setStatus("");
      setMs(null);
      return;
    }
    const id = window.setTimeout(() => convert(false), 420);
    return () => window.clearTimeout(id);
  }, [convert, input]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        convert(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [convert]);

  const activeColumns = useMemo(() => {
    if (!table) return [];
    let columns = table.columns.filter((column) => !excluded.has(column));
    if (dropEmptyColumns) {
      columns = columns.filter((column) =>
        table.rows.some((row) => (row[column] ?? "") !== "")
      );
    }
    return columns;
  }, [table, excluded, dropEmptyColumns]);

  const csv = useMemo(() => {
    if (!table || activeColumns.length === 0) return "";
    const body = buildCsv(table.rows, activeColumns, {
      delimiter,
      header,
      quoteStyle,
      guardFormulas,
      lineEnding,
      excelHint,
    });
    return (bom ? "\uFEFF" : "") + body;
  }, [table, activeColumns, delimiter, header, quoteStyle, guardFormulas, lineEnding, excelHint, bom]);

  const bytes = useMemo(() => {
    if (!csv) return 0;
    return new TextEncoder().encode(csv).length;
  }, [csv]);

  const preview = useMemo(() => (table ? table.rows.slice(0, 100) : []), [table]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(csv);
      setError("");
      setStatus("CSV copied to your clipboard.");
    } catch {
      setError("Clipboard access is unavailable in this browser — select the output and copy manually.");
    }
  };

  const download = () => {
    if (!csv) return;
    const name = `json-to-csv-${stamp()}.csv`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setError("");
    setStatus(`Downloaded ${name} (${formatBytes(bytes)}).`);
  };

  const beautify = () => {
    if (!input.trim()) return;
    try {
      const pretty =
        mode === "ndjson"
          ? input
              .split(/\r?\n/)
              .filter((line) => line.trim())
              .map((line) => JSON.stringify(JSON.parse(line)))
              .join("\n")
          : JSON.stringify(JSON.parse(input), null, 2);
      setInput(pretty);
      setError("");
      setStatus("JSON formatted.");
    } catch (e) {
      setError(e instanceof Error ? `Cannot format: ${e.message}` : "Cannot format this input.");
    }
  };

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setError("Your clipboard is empty.");
        return;
      }
      setInput(text);
      setError("");
    } catch {
      setError("Clipboard reading is blocked by the browser — use Ctrl/Cmd + V inside the editor.");
    }
  };

  const readFile = async (file?: File | null) => {
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      setError("That file is larger than 25 MB. Trim it and try again.");
      return;
    }
    try {
      const text = await file.text();
      setInput(text);
      setError("");
      setStatus(`Loaded ${file.name} (${formatBytes(file.size)}).`);
    } catch {
      setError("That file could not be read.");
    }
  };

  const toggleColumn = (column: string) => {
    setExcluded((previous) => {
      const next = new Set(previous);
      if (next.has(column)) next.delete(column);
      else next.add(column);
      return next;
    });
  };

  const resetAll = () => {
    setInput("");
    setTable(null);
    setExcluded(new Set());
    setError("");
    setStatus("");
    setMs(null);
    setTab("csv");
    setMode("json");
    setRootPath("");
    setSeparator(".");
    setArrayMode("json");
    setMaxDepth("0");
    setNullValue("");
    setColumnOrder("union");
    setDropEmptyColumns(false);
    setDelimiterPreset(",");
    setCustomDelimiter(":");
    setHeader(true);
    setQuoteStyle("minimal");
    setGuardFormulas(true);
    setLineEnding("crlf");
    setBom(false);
    setExcelHint(false);
  };

  const resetSettings = () => {
    setMode("json");
    setRootPath("");
    setSeparator(".");
    setArrayMode("json");
    setMaxDepth("0");
    setNullValue("");
    setColumnOrder("union");
    setDropEmptyColumns(false);
    setDelimiterPreset(",");
    setCustomDelimiter(":");
    setHeader(true);
    setQuoteStyle("minimal");
    setGuardFormulas(true);
    setLineEnding("crlf");
    setBom(false);
    setExcelHint(false);
  };

  return (
    <ToolShell title="JSON to CSV" wide onReset={resetAll}>
      <style>{CSS}</style>

      <div className="j2c">
        <header className="j2c-hero">
          <div>
            <span className="j2c-eyebrow">JSON → CSV · Pro Converter</span>
            <h2 className="j2c-title">Flatten nested JSON into clean, spreadsheet-ready CSV</h2>
            <p className="j2c-sub">
              Deep-flatten objects, control how arrays and nulls are written, pick your
              delimiter, quoting, encoding and line endings, then export or copy — everything
              runs in your browser.
            </p>
          </div>
          <div className="j2c-badges">
            <span className="j2c-badge is-accent">100% local</span>
            <span className="j2c-badge">Nothing uploaded</span>
            <span className="j2c-badge">⌘ / Ctrl + ↵</span>
          </div>
        </header>

        <div className="j2c-grid">
          <section className="j2c-card">
            <div className="j2c-card-head">
              <h3>1 · JSON input</h3>
              <div className="j2c-head-actions">
                <button type="button" className="j2c-chip" onClick={() => setInput(SAMPLE)}>
                  Sample
                </button>
                <button type="button" className="j2c-chip" onClick={beautify} disabled={!input.trim()}>
                  Format
                </button>
                <button type="button" className="j2c-chip" onClick={() => void pasteFromClipboard()}>
                  Paste
                </button>
                <button type="button" className="j2c-chip" onClick={() => fileRef.current?.click()}>
                  Upload
                </button>
                <button
                  type="button"
                  className="j2c-chip is-danger"
                  onClick={() => setInput("")}
                  disabled={!input}
                >
                  Clear
                </button>
              </div>
            </div>

            <input
              ref={fileRef}
              type="file"
              accept=".json,.jsonl,.ndjson,.txt,application/json"
              style={{ display: "none" }}
              onChange={(event) => {
                void readFile(event.target.files?.[0] ?? null);
                event.target.value = "";
              }}
            />

            <div
              className="j2c-drop"
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                void readFile(event.dataTransfer.files?.[0] ?? null);
              }}
            >
              <textarea
                className="j2c-code"
                rows={15}
                value={input}
                spellCheck={false}
                onChange={(event) => setInput(event.target.value)}
                placeholder={'[{"name":"Ada","profile":{"role":"Engineer"},"tags":["math"]}]'}
              />
              {dragging && <div className="j2c-drop-overlay">Drop a .json / .jsonl file</div>}
            </div>

            <div className="j2c-row">
              <div className="j2c-field" style={{ flex: "0 0 auto" }}>
                <span>Input format</span>
                <div className="j2c-seg">
                  <button
                    type="button"
                    className={mode === "json" ? "is-active" : ""}
                    onClick={() => setMode("json")}
                  >
                    JSON
                  </button>
                  <button
                    type="button"
                    className={mode === "ndjson" ? "is-active" : ""}
                    onClick={() => setMode("ndjson")}
                  >
                    JSON Lines
                  </button>
                </div>
              </div>
              <label className="j2c-field">
                <span>
                  Root path <em>optional</em>
                </span>
                <input
                  className="j2c-input"
                  value={rootPath}
                  onChange={(event) => setRootPath(event.target.value)}
                  placeholder="data.results"
                  spellCheck={false}
                />
              </label>
            </div>

            <p className="j2c-note">
              Supports a single object, an array of objects, or newline-delimited JSON. Drop a
              file straight onto the editor. Use <code>rootPath</code> when your records live
              inside a wrapper object.
            </p>
          </section>

          <section className="j2c-card">
            <div className="j2c-card-head">
              <h3>2 · Conversion settings</h3>
              <button type="button" className="j2c-chip" onClick={resetSettings}>
                Reset
              </button>
            </div>

            <div className="j2c-group">
              <h4>CSV format</h4>
              <div className="j2c-row">
                <label className="j2c-field">
                  <span>Delimiter</span>
                  <select
                    className="j2c-select"
                    value={delimiterPreset}
                    onChange={(event) => setDelimiterPreset(event.target.value)}
                  >
                    <option value=",">Comma (,)</option>
                    <option value=";">Semicolon (;)</option>
                    <option value={"\t"}>Tab</option>
                    <option value="|">Pipe (|)</option>
                    <option value="custom">Custom…</option>
                  </select>
                </label>
                {delimiterPreset === "custom" && (
                  <label className="j2c-field">
                    <span>Custom char</span>
                    <input
                      className="j2c-input"
                      value={customDelimiter}
                      maxLength={3}
                      onChange={(event) => setCustomDelimiter(event.target.value)}
                      placeholder=":"
                    />
                  </label>
                )}
                <label className="j2c-field">
                  <span>Line endings</span>
                  <select
                    className="j2c-select"
                    value={lineEnding}
                    onChange={(event) => setLineEnding(event.target.value as LineEnding)}
                  >
                    <option value="crlf">CRLF (Windows / Excel)</option>
                    <option value="lf">LF (Unix / macOS)</option>
                  </select>
                </label>
              </div>

              <label className="j2c-field">
                <span>Quoting strategy</span>
                <select
                  className="j2c-select"
                  value={quoteStyle}
                  onChange={(event) => setQuoteStyle(event.target.value as QuoteStyle)}
                >
                  <option value="minimal">Minimal — quote only when required</option>
                  <option value="all">All — quote every field</option>
                  <option value="nonNumeric">Non-numeric — leave numbers bare</option>
                </select>
              </label>

              <div className="j2c-checks">
                <label className="j2c-check">
                  <input
                    type="checkbox"
                    checked={header}
                    onChange={(event) => setHeader(event.target.checked)}
                  />
                  Column headers
                </label>
                <label className="j2c-check">
                  <input
                    type="checkbox"
                    checked={bom}
                    onChange={(event) => setBom(event.target.checked)}
                  />
                  UTF-8 BOM (Excel)
                </label>
                <label className="j2c-check">
                  <input
                    type="checkbox"
                    checked={excelHint}
                    onChange={(event) => setExcelHint(event.target.checked)}
                  />
                  Excel <code>sep=</code> hint
                </label>
                <label className="j2c-check">
                  <input
                    type="checkbox"
                    checked={guardFormulas}
                    onChange={(event) => setGuardFormulas(event.target.checked)}
                  />
                  Formula guard
                </label>
              </div>
            </div>

            <div className="j2c-group">
              <h4>Flattening</h4>
              <div className="j2c-row">
                <label className="j2c-field">
                  <span>Key separator</span>
                  <select
                    className="j2c-select"
                    value={separator}
                    onChange={(event) => setSeparator(event.target.value)}
                  >
                    <option value=".">Dot — profile.location.city</option>
                    <option value="_">Underscore — profile_location_city</option>
                    <option value="/">Slash — profile/location/city</option>
                    <option value="__">Double underscore — a__b</option>
                  </select>
                </label>
                <label className="j2c-field" style={{ flex: "0 0 130px" }}>
                  <span>Max depth</span>
                  <input
                    className="j2c-input"
                    type="number"
                    min={0}
                    max={20}
                    value={maxDepth}
                    onChange={(event) => setMaxDepth(event.target.value)}
                  />
                </label>
              </div>

              <label className="j2c-field">
                <span>Arrays inside a record</span>
                <select
                  className="j2c-select"
                  value={arrayMode}
                  onChange={(event) => setArrayMode(event.target.value as ArrayMode)}
                >
                  <option value="json">Serialize as JSON in one cell</option>
                  <option value="join">Join values into one cell (;)</option>
                  <option value="explode">Explode into numbered columns</option>
                </select>
              </label>

              <div className="j2c-row">
                <label className="j2c-field">
                  <span>Empty / null value</span>
                  <input
                    className="j2c-input"
                    value={nullValue}
                    onChange={(event) => setNullValue(event.target.value)}
                    placeholder="(blank)"
                  />
                </label>
                <label className="j2c-field">
                  <span>Column set</span>
                  <select
                    className="j2c-select"
                    value={columnOrder}
                    onChange={(event) => setColumnOrder(event.target.value as ColumnOrder)}
                  >
                    <option value="union">All keys across records</option>
                    <option value="first">First record only</option>
                  </select>
                </label>
              </div>

              <label className="j2c-check">
                <input
                  type="checkbox"
                  checked={dropEmptyColumns}
                  onChange={(event) => setDropEmptyColumns(event.target.checked)}
                />
                Drop columns that are empty in every row
              </label>
            </div>

            <button
              type="button"
              className="j2c-primary"
              onClick={() => convert(true)}
              style={{ alignSelf: "flex-start" }}
            >
              Convert to CSV
            </button>
          </section>
        </div>

        <section className="j2c-card">
          <div className="j2c-card-head">
            <h3>3 · Output</h3>
            <div className="j2c-seg">
              <button
                type="button"
                className={tab === "csv" ? "is-active" : ""}
                onClick={() => setTab("csv")}
              >
                CSV
              </button>
              <button
                type="button"
                className={tab === "table" ? "is-active" : ""}
                onClick={() => setTab("table")}
              >
                Table preview
              </button>
            </div>
          </div>

          <div className="j2c-stats">
            <div className="j2c-stat">
              <b>{table ? table.rows.length.toLocaleString() : "—"}</b>
              <span>Rows</span>
            </div>
            <div className="j2c-stat">
              <b>{table ? activeColumns.length.toLocaleString() : "—"}</b>
              <span>Columns</span>
            </div>
            <div className="j2c-stat">
              <b>{csv ? formatBytes(bytes) : "—"}</b>
              <span>Size</span>
            </div>
            <div className="j2c-stat">
              <b>{ms !== null ? `${Math.round(ms)} ms` : "—"}</b>
              <span>Parse time</span>
            </div>
          </div>

          {table && table.columns.length > 0 && (
            <div>
              <p className="j2c-note" style={{ marginBottom: 8 }}>
                <strong>Columns</strong> — click a chip to include or exclude it from the export.
              </p>
              <div className="j2c-cols">
                {table.columns.map((column) => (
                  <button
                    key={column}
                    type="button"
                    className={`j2c-col${excluded.has(column) ? " is-off" : ""}`}
                    onClick={() => toggleColumn(column)}
                    title={excluded.has(column) ? "Excluded — click to include" : "Included — click to exclude"}
                  >
                    {column}
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === "csv" ? (
            csv ? (
              <textarea
                className="j2c-code"
                rows={14}
                readOnly
                value={csv}
                spellCheck={false}
                placeholder="Spreadsheet-ready CSV appears here."
              />
            ) : (
              <div className="j2c-empty">
                {table && activeColumns.length === 0
                  ? "All columns are excluded — re-enable at least one chip above."
                  : "Your CSV output will appear here once there is valid JSON to convert."}
              </div>
            )
          ) : preview.length > 0 ? (
            <div className="j2c-table-wrap">
              <table className="j2c-table">
                <thead>
                  <tr>
                    <th className="j2c-rownum">#</th>
                    {activeColumns.map((column) => (
                      <th key={column}>{column}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {preview.map((row, index) => (
                    <tr key={index}>
                      <td className="j2c-rownum">{index + 1}</td>
                      {activeColumns.map((column) => {
                        const value = row[column] ?? "";
                        return (
                          <td
                            key={column}
                            className={value === "" ? "is-empty" : ""}
                            title={value}
                          >
                            {value === "" ? "—" : value}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="j2c-empty">Nothing to preview yet — convert some JSON first.</div>
          )}

          {tab === "table" && table && table.rows.length > preview.length && (
            <p className="j2c-note">
              Showing the first {preview.length.toLocaleString()} of{" "}
              {table.rows.length.toLocaleString()} rows. The exported file contains every row.
            </p>
          )}

          <div className="j2c-actions">
            <button type="button" className="j2c-primary" onClick={download} disabled={!csv}>
              Download CSV
            </button>
            <button type="button" className="j2c-secondary" onClick={() => void copy()} disabled={!csv}>
              Copy CSV
            </button>
            <button
              type="button"
              className="j2c-secondary"
              onClick={() => convert(true)}
              disabled={!input.trim()}
            >
              Re-convert
            </button>
          </div>

          {(error || status) && (
            <p className={`j2c-msg${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>
              {error || status}
            </p>
          )}

          <p className="j2c-note">
            Nested keys use the chosen separator; literal separators and tildes inside keys are
            escaped (<code>~1</code> / <code>~0</code>) so columns never collide, and empty keys
            become <code>~2</code>. The formula guard prefixes cells that start with{" "}
            <code>=</code>, <code>+</code>, <code>-</code> or <code>@</code> with an apostrophe
            (pure numbers are left untouched) to reduce spreadsheet formula-injection risk. Review
            the output before importing. Your data never leaves this page.
          </p>
        </section>
      </div>
    </ToolShell>
  );
}