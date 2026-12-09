"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, KeyboardEvent } from "react";
import ToolShell from "../ToolShell";

/* ────────────────────────────────────────────────────────────────────────────
   Types & constants
──────────────────────────────────────────────────────────────────────────── */

type Mode = "csv2json" | "json2csv";
type DelimiterChoice = "auto" | "," | ";" | "\t" | "|" | "custom";
type OutDelimiter = "," | ";" | "\t" | "|" | "custom";
type OutputFormat =
  | "objects"
  | "arrays"
  | "columns"
  | "keyed"
  | "ndjson"
  | "schema"
  | "typescript"
  | "markdown"
  | "sql"
  | "yaml";
type IndentChoice = "2" | "4" | "tab" | "min";
type KeyStyle = "original" | "camel" | "snake" | "kebab" | "lower" | "upper";
type ColType = "auto" | "string" | "number" | "boolean" | "json";
type Tab = "output" | "table" | "columns";
type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

interface ColumnConfig {
  include: boolean;
  type: ColType;
}

interface ParsedOk {
  status: "ok";
  headers: string[];
  rows: string[][];
  width: number;
  delimiter: string;
  rawSig: string;
  warnings: string[];
  inputBytes: number;
  parseMs: number;
  detected: ("number" | "boolean" | "string")[];
  samples: string[];
}
type Parsed = { status: "empty" } | { status: "error"; message: string } | ParsedOk;

interface ConversionOk {
  status: "ok";
  output: string;
  names: string[];
  previewRows: JsonValue[][];
  rowCount: number;
  colCount: number;
  warnings: string[];
  outputBytes: number;
  ms: number;
}
type Conversion = { status: "idle" } | { status: "error"; message: string } | ConversionOk;

interface JsonTable {
  headers: string[];
  rows: string[][];
  warnings: string[];
  shape: string;
}
type JsonParsed =
  | { status: "empty" }
  | { status: "error"; message: string }
  | { status: "ok"; headers: string[]; rows: string[][]; warnings: string[]; inputBytes: number; parseMs: number; shape: string };

type CsvOut =
  | { status: "idle" }
  | { status: "error"; message: string }
  | { status: "ok"; output: string; outputBytes: number; ms: number };

interface ConvertOptions {
  trimFields: boolean;
  infer: boolean;
  emptyAsNull: boolean;
  nullTokens: Set<string>;
}

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_ROWS = 100_000;
const DISPLAY_LIMIT = 250_000;
const PREVIEW_ROWS = 100;
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const SAMPLE = [
  "id,name,email,age,active,signup_date,address.city,address.zip,balance,notes",
  '1,Ada Lovelace,ada@example.com,36,true,2024-01-15,London,00123,"1,250.50","Pioneer, ""first programmer"""',
  "2,Grace Hopper,grace@example.com,85,true,2024-02-03,New York,10001,980,\"Invented the first compiler",
  'and popularised COBOL"',
  "3,Alan Turing,alan@example.com,41,false,2024-03-19,Wilmslow,SK9,N/A,",
].join("\n");

const SAMPLE_JSON = JSON.stringify(
  [
    {
      id: 1,
      name: "Ada Lovelace",
      email: "ada@example.com",
      age: 36,
      active: true,
      signup_date: "2024-01-15",
      address: { city: "London", zip: "00123" },
      balance: 1250.5,
      notes: 'Pioneer, "first programmer"',
    },
    {
      id: 2,
      name: "Grace Hopper",
      email: "grace@example.com",
      age: 85,
      active: true,
      signup_date: "2024-02-03",
      address: { city: "New York", zip: "10001" },
      balance: 980,
      notes: "Invented the first compiler and popularised COBOL",
    },
    {
      id: 3,
      name: "Alan Turing",
      email: "alan@example.com",
      age: 41,
      active: false,
      signup_date: "2024-03-19",
      address: { city: "Wilmslow", zip: "SK9" },
      balance: null,
      notes: "",
    },
  ],
  null,
  2,
);

const DELIMITER_NAMES: Record<string, string> = { ",": "Comma", ";": "Semicolon", "\t": "Tab", "|": "Pipe" };

const FORMATS: { id: OutputFormat; label: string; hint: string }[] = [
  { id: "objects", label: "Objects", hint: "[{ column: value }]" },
  { id: "arrays", label: "Arrays", hint: "[[header], [value]]" },
  { id: "columns", label: "Columns", hint: "{ column: [values] }" },
  { id: "keyed", label: "Keyed", hint: "{ key: { row } }" },
  { id: "ndjson", label: "JSON Lines", hint: "One object per line" },
  { id: "schema", label: "JSON Schema", hint: "Draft-07 schema" },
  { id: "typescript", label: "TypeScript", hint: "Row interface" },
  { id: "markdown", label: "Markdown", hint: "Table" },
  { id: "sql", label: "SQL INSERT", hint: "INSERT statements" },
  { id: "yaml", label: "YAML", hint: "YAML document" },
];
const FORMAT_LABEL = Object.fromEntries(FORMATS.map((f) => [f.id, f.label])) as Record<OutputFormat, string>;
const JSON_LIKE: OutputFormat[] = ["objects", "arrays", "columns", "keyed", "ndjson", "schema"];

/* ────────────────────────────────────────────────────────────────────────────
   CSV parsing
──────────────────────────────────────────────────────────────────────────── */

function detectDelimiter(text: string): string {
  const candidates = [",", ";", "\t", "|"];
  const lines = text
    .slice(0, 20000)
    .split(/\r\n|\n|\r/)
    .filter((line) => line.trim() !== "")
    .slice(0, 20);
  if (!lines.length) return ",";
  let best = ",";
  let bestScore = -1;
  for (const candidate of candidates) {
    const counts = lines.map((line) => {
      let inQuotes = false;
      let count = 0;
      for (const ch of line) {
        if (ch === '"') inQuotes = !inQuotes;
        else if (!inQuotes && ch === candidate) count++;
      }
      return count;
    });
    const mode = counts[0];
    if (!mode) continue;
    const consistency = counts.filter((n) => n === mode).length / counts.length;
    const score = consistency * 1000 + mode;
    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  return best;
}

function parseCsv(source: string, delimiter: string, skipEmpty: boolean): { rows: string[][]; lines: number[] } {
  const rows: string[][] = [];
  const lines: number[] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let fieldHadQuote = false;
  let line = 1;
  let rowLine = 1;
  let quoteStartLine = 1;

  const finishRow = () => {
    row.push(field);
    const blank = row.every((cell) => cell.trim() === "");
    if (!(blank && skipEmpty)) {
      rows.push(row);
      lines.push(rowLine);
      if (rows.length > MAX_ROWS + 1) throw new Error(`This converter supports up to ${MAX_ROWS.toLocaleString()} data rows.`);
    }
    row = [];
    field = "";
    fieldHadQuote = false;
  };

  for (let index = 0; index < source.length; index++) {
    const ch = source[index];
    if (quoted) {
      if (ch === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index++;
        } else {
          quoted = false;
        }
      } else {
        if (ch === "\n" || (ch === "\r" && source[index + 1] !== "\n")) line++;
        field += ch;
      }
    } else if (ch === '"' && field === "" && !fieldHadQuote) {
      quoted = true;
      fieldHadQuote = true;
      quoteStartLine = line;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
      fieldHadQuote = false;
    } else if (ch === "\n" || ch === "\r") {
      finishRow();
      if (ch === "\r" && source[index + 1] === "\n") index++;
      line++;
      rowLine = line;
    } else {
      field += ch;
    }
  }
  if (quoted) throw new Error(`The quoted field that starts on line ${quoteStartLine} is never closed. Add the missing closing quote.`);
  if (field !== "" || row.length > 0 || fieldHadQuote) finishRow();
  if (!rows.length) throw new Error("No rows were found. Check that the pasted text contains data.");
  return { rows, lines };
}

function words(text: string): string[] {
  return text
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, "$1 $2")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

function transformKey(header: string, style: KeyStyle): string {
  const trimmed = header.trim();
  if (style === "original" || !trimmed) return trimmed;
  const parts = words(trimmed);
  if (!parts.length) return trimmed;
  switch (style) {
    case "camel":
      return parts.map((w, i) => (i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join("");
    case "snake":
      return parts.map((w) => w.toLowerCase()).join("_");
    case "kebab":
      return parts.map((w) => w.toLowerCase()).join("-");
    case "lower":
      return trimmed.toLowerCase();
    case "upper":
      return trimmed.toUpperCase();
    default:
      return trimmed;
  }
}

function buildHeaders(raw: string[], width: number, style: KeyStyle): { headers: string[]; renamed: number } {
  const used = new Set<string>();
  let renamed = 0;
  const headers: string[] = [];
  for (let i = 0; i < width; i++) {
    const hasRaw = i < raw.length;
    let base = hasRaw ? transformKey(raw[i], style) : "";
    if (!base) {
      base = `Column ${i + 1}`;
      if (hasRaw) renamed++;
    }
    let candidate = base;
    let count = 1;
    while (used.has(candidate)) {
      count++;
      candidate = `${base} (${count})`;
    }
    if (count > 1) renamed++;
    used.add(candidate);
    headers.push(candidate);
  }
  return { headers, renamed };
}

/* ────────────────────────────────────────────────────────────────────────────
   Value conversion
──────────────────────────────────────────────────────────────────────────── */

const AUTO_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:e[+-]?\d+)?$/i;
const AUTO_BOOLEAN = /^(?:true|false)$/i;
const TRUE_WORDS = new Set(["true", "yes", "y", "1", "on"]);
const FALSE_WORDS = new Set(["false", "no", "n", "0", "off"]);

function parseAutoNumber(text: string): number | null {
  if (!AUTO_NUMBER.test(text)) return null;
  const number = Number(text);
  if (!Number.isFinite(number)) return null;
  if (/^-?\d+$/.test(text) && !Number.isSafeInteger(number)) return null;
  return number;
}

function parseLooseNumber(text: string): number | null {
  let s = text.replace(/^([+-]?)\s*[$€£¥₹]\s*/, "$1");
  if (/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) s = s.replace(/,/g, "");
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s)) return null;
  const number = Number(s);
  return Number.isFinite(number) ? number : null;
}

function convertValue(raw: string, type: ColType, options: ConvertOptions): { value: JsonValue; failed?: boolean } {
  const cell = options.trimFields ? raw.trim() : raw;
  const text = cell.trim();
  if (text === "" && options.emptyAsNull) return { value: null };
  if (type === "string") return { value: cell };
  if (type === "auto" && !options.infer) return { value: cell };
  if (text !== "" && options.nullTokens.has(text)) return { value: null };
  if (text === "") return { value: cell };

  switch (type) {
    case "auto": {
      if (AUTO_BOOLEAN.test(text)) return { value: text.toLowerCase() === "true" };
      const number = parseAutoNumber(text);
      return { value: number === null ? cell : number };
    }
    case "number": {
      const number = parseLooseNumber(text);
      return number === null ? { value: cell, failed: true } : { value: number };
    }
    case "boolean": {
      const lower = text.toLowerCase();
      if (TRUE_WORDS.has(lower)) return { value: true };
      if (FALSE_WORDS.has(lower)) return { value: false };
      return { value: cell, failed: true };
    }
    case "json": {
      try {
        return { value: JSON.parse(text) as JsonValue };
      } catch {
        return { value: cell, failed: true };
      }
    }
    default:
      return { value: cell };
  }
}

function detectType(values: string[]): "number" | "boolean" | "string" {
  let total = 0;
  let booleans = 0;
  let numbers = 0;
  for (const value of values) {
    const text = value.trim();
    if (!text) continue;
    total++;
    if (AUTO_BOOLEAN.test(text)) booleans++;
    if (parseAutoNumber(text) !== null) numbers++;
  }
  if (!total) return "string";
  if (booleans === total) return "boolean";
  if (numbers === total) return "number";
  return "string";
}

/* ────────────────────────────────────────────────────────────────────────────
   Object helpers
──────────────────────────────────────────────────────────────────────────── */

function put(target: Record<string, JsonValue>, key: string, value: JsonValue) {
  if (key === "__proto__") {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
  } else {
    target[key] = value;
  }
}

function setPath(target: Record<string, JsonValue>, key: string, value: JsonValue): boolean {
  const parts = key.split(".");
  if (parts.length < 2 || parts.some((part) => part === "" || UNSAFE_KEYS.has(part))) return false;
  let current = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const existing = Object.prototype.hasOwnProperty.call(current, parts[i]) ? current[parts[i]] : undefined;
    if (existing === undefined) {
      const created: Record<string, JsonValue> = {};
      current[parts[i]] = created;
      current = created;
    } else if (existing !== null && typeof existing === "object" && !Array.isArray(existing)) {
      current = existing as Record<string, JsonValue>;
    } else {
      return false;
    }
  }
  const last = parts[parts.length - 1];
  if (Object.prototype.hasOwnProperty.call(current, last)) return false;
  current[last] = value;
  return true;
}

function highlightJson(text: string): string {
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return escaped.replace(
    /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false)\b|\bnull\b|-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/g,
    (match: string, str?: string, colon?: string) => {
      if (str) return colon ? `<span class="c2j-k">${str}</span>${colon}` : `<span class="c2j-s">${str}</span>`;
      if (match === "true" || match === "false") return `<span class="c2j-b">${match}</span>`;
      if (match === "null") return `<span class="c2j-n">${match}</span>`;
      return `<span class="c2j-d">${match}</span>`;
    },
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? one : many}`;
}

function cellText(value: JsonValue): string {
  if (value === null) return "null";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/* ────────────────────────────────────────────────────────────────────────────
   Format writers
──────────────────────────────────────────────────────────────────────────── */

function buildMarkdown(names: string[], records: Record<string, JsonValue>[]): string {
  const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
  const head = `| ${names.map((n) => esc(n)).join(" | ")} |`;
  const sep = `| ${names.map(() => "---").join(" | ")} |`;
  const body = records.map((rec) => `| ${names.map((n) => esc(cellText(rec[n] ?? null))).join(" | ")} |`);
  return [head, sep, ...body].join("\n");
}

function sqlValue(v: JsonValue): string {
  if (v === null) return "NULL";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "object") return `'${JSON.stringify(v).replace(/'/g, "''")}'`;
  return `'${v.replace(/'/g, "''")}'`;
}

function buildSql(names: string[], records: Record<string, JsonValue>[], table: string): string {
  const safeTable = table.replace(/[^\w$]/g, "_") || "data";
  const cols = names.map((n) => `"${n.replace(/"/g, '""')}"`).join(", ");
  if (!records.length) return `-- No data rows\nCREATE TABLE "${safeTable}" (${cols});`;
  const rows = records.map((rec) => `  (${names.map((n) => sqlValue(rec[n] ?? null)).join(", ")})`);
  return `INSERT INTO "${safeTable}" (${cols}) VALUES\n${rows.join(",\n")};`;
}

function tsKey(key: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
}

function tsType(v: JsonValue): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return v.length ? `${tsType(v[0])}[]` : "unknown[]";
  if (typeof v === "object") {
    const inner = Object.entries(v as Record<string, JsonValue>)
      .map(([k, val]) => `  ${tsKey(k)}: ${tsType(val)};`)
      .join("\n");
    return `{\n${inner}\n}`;
  }
  return typeof v;
}

function buildTypeScript(records: Record<string, JsonValue>[]): string {
  if (!records.length) return "export interface Row {\n  // No data rows\n}";
  const lines = Object.entries(records[0]).map(([k, v]) => `  ${tsKey(k)}: ${tsType(v)};`);
  return `export interface Row {\n${lines.join("\n")}\n}`;
}

function inferSchema(v: JsonValue): Record<string, unknown> {
  if (v === null) return { type: "null" };
  if (Array.isArray(v)) return { type: "array", items: v.length ? inferSchema(v[0]) : {} };
  if (typeof v === "object") {
    const properties: Record<string, unknown> = {};
    const required: string[] = [];
    for (const [k, val] of Object.entries(v as Record<string, JsonValue>)) {
      properties[k] = inferSchema(val);
      required.push(k);
    }
    return { type: "object", properties, required, additionalProperties: false };
  }
  return { type: typeof v };
}

function mergeSchema(a: Record<string, unknown>, b: Record<string, unknown>): Record<string, unknown> {
  if (!a || !b) return a || b;
  if (a.type === b.type) {
    if (a.type === "object") {
      const ap = (a.properties ?? {}) as Record<string, Record<string, unknown>>;
      const bp = (b.properties ?? {}) as Record<string, Record<string, unknown>>;
      const properties: Record<string, unknown> = { ...ap };
      for (const [k, v] of Object.entries(bp)) properties[k] = properties[k] ? mergeSchema(properties[k] as Record<string, unknown>, v) : v;
      const ar = new Set((a.required ?? []) as string[]);
      const required = ((b.required ?? []) as string[]).filter((k) => ar.has(k));
      return { type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false };
    }
    if (a.type === "array") {
      return { type: "array", items: mergeSchema((a.items ?? {}) as Record<string, unknown>, (b.items ?? {}) as Record<string, unknown>) };
    }
    return a;
  }
  if (a.type === "null") return b;
  if (b.type === "null") return a;
  return {};
}

function inferSchemaFromRecords(records: Record<string, JsonValue>[]): Record<string, unknown> {
  if (!records.length) return { type: "object", properties: {}, additionalProperties: false };
  const properties: Record<string, unknown> = {};
  const counts: Record<string, number> = {};
  for (const rec of records) {
    for (const [k, v] of Object.entries(rec)) {
      const schema = inferSchema(v);
      properties[k] = properties[k] ? mergeSchema(properties[k] as Record<string, unknown>, schema) : schema;
      counts[k] = (counts[k] ?? 0) + 1;
    }
  }
  const required = Object.keys(properties).filter((k) => counts[k] === records.length);
  return { type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false };
}

function yamlKey(key: string): string {
  return /^[A-Za-z0-9_.-]+$/.test(key) && !/^(true|false|null|yes|no|on|off|~)$/i.test(key) ? key : JSON.stringify(key);
}

function yamlScalar(value: JsonValue): string {
  if (value === null) return "null";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "null";
  if (typeof value === "boolean") return String(value);
  const text = String(value);
  if (text === "") return '""';
  if (/^[A-Za-z0-9_./-]+$/.test(text) && !/^(true|false|null|yes|no|on|off|~)$/i.test(text) && !/^-?\d+(?:\.\d+)?$/.test(text)) return text;
  return JSON.stringify(text);
}

function toYaml(value: JsonValue, level = 0): string {
  const pad = "  ".repeat(level);
  if (value === null || typeof value !== "object") return `${pad}${yamlScalar(value)}`;
  if (Array.isArray(value)) {
    if (!value.length) return `${pad}[]`;
    return value
      .map((item) => {
        if (item !== null && typeof item === "object") {
          const child = toYaml(item, level + 1);
          const childPad = "  ".repeat(level + 1);
          return `${pad}- ${child.slice(childPad.length)}`;
        }
        return `${pad}- ${yamlScalar(item)}`;
      })
      .join("\n");
  }
  const entries = Object.entries(value as Record<string, JsonValue>);
  if (!entries.length) return `${pad}{}`;
  return entries
    .map(([k, v]) => {
      const key = yamlKey(k);
      if (v !== null && typeof v === "object") return `${pad}${key}:\n${toYaml(v, level + 1)}`;
      return `${pad}${key}: ${yamlScalar(v)}`;
    })
    .join("\n");
}

/* ────────────────────────────────────────────────────────────────────────────
   JSON → table
──────────────────────────────────────────────────────────────────────────── */

function stringifyValue(value: JsonValue, arraysAsJson: boolean): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value) && !arraysAsJson) {
    return value.map((v) => (v === null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v))).join("; ");
  }
  return JSON.stringify(value);
}

function flattenRecord(obj: { [key: string]: JsonValue }, flatten: boolean, arraysAsJson: boolean): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (value: JsonValue, key: string, depth: number) => {
    if (flatten && depth < 20 && value !== null && typeof value === "object" && !Array.isArray(value)) {
      const entries = Object.entries(value as Record<string, JsonValue>);
      if (!entries.length) {
        out[key] = "{}";
        return;
      }
      for (const [k, v] of entries) walk(v, key ? `${key}.${k}` : k, depth + 1);
    } else {
      out[key] = stringifyValue(value, arraysAsJson);
    }
  };
  for (const [k, v] of Object.entries(obj)) walk(v, k, 0);
  return out;
}

function jsonToTable(data: JsonValue, opts: { flatten: boolean; arraysAsJson: boolean; headerMode: "union" | "first" }): JsonTable {
  const { flatten, arraysAsJson, headerMode } = opts;
  const warnings: string[] = [];
  const isPlain = (v: JsonValue): v is { [key: string]: JsonValue } => v !== null && typeof v === "object" && !Array.isArray(v);
  const str = (v: JsonValue) => stringifyValue(v, arraysAsJson);

  let records: Record<string, string>[] = [];
  let headers: string[] = [];
  let shape = "Array of objects";

  if (Array.isArray(data)) {
    if (!data.length) return { headers: [], rows: [], warnings: ["The JSON array is empty."], shape: "Empty array" };

    if (data.every((v) => Array.isArray(v))) {
      shape = "Array of arrays";
      const matrix = data as JsonValue[][];
      const width = matrix.reduce((m, row) => Math.max(m, row.length), 0);
      headers = Array.from({ length: width }, (_, i) => `Column ${i + 1}`);
      const rows = matrix.map((row) => {
        const out = row.map(str);
        while (out.length < width) out.push("");
        return out;
      });
      return { headers, rows, warnings, shape };
    }

    if (!data.every(isPlain)) {
      warnings.push("Some array items aren’t objects, so they were placed in a single “value” column.");
      records = data.map((item) => (isPlain(item) ? flattenRecord(item, flatten, arraysAsJson) : { value: str(item) }));
    } else {
      records = data.map((item) => flattenRecord(item as { [key: string]: JsonValue }, flatten, arraysAsJson));
    }
  } else if (isPlain(data)) {
    const entries = Object.entries(data);
    if (entries.length && entries.every(([, v]) => Array.isArray(v))) {
      shape = "Object of columns";
      headers = entries.map(([k]) => k);
      const cols = entries.map(([, v]) => v as JsonValue[]);
      const height = cols.reduce((m, c) => Math.max(m, c.length), 0);
      const rows: string[][] = [];
      for (let r = 0; r < height; r++) rows.push(cols.map((c) => str(c[r] ?? null)));
      return { headers, rows, warnings, shape };
    }
    shape = "Single object";
    records = [flattenRecord(data, flatten, arraysAsJson)];
  } else {
    throw new Error("The JSON must be an object, an array of objects, or an object of arrays.");
  }

  const seen = new Set<string>();
  const push = (k: string) => {
    if (!seen.has(k)) {
      seen.add(k);
      headers.push(k);
    }
  };

  if (headerMode === "first" && records.length) {
    Object.keys(records[0]).forEach(push);
    const extra = new Set<string>();
    for (const rec of records) for (const k of Object.keys(rec)) if (!seen.has(k)) extra.add(k);
    if (extra.size) warnings.push(`Keys not in the first object were ignored: ${[...extra].slice(0, 4).join(", ")}${extra.size > 4 ? "…" : ""}.`);
  } else {
    for (const rec of records) for (const k of Object.keys(rec)) push(k);
  }

  const rows = records.map((rec) => headers.map((h) => rec[h] ?? ""));
  return { headers, rows, warnings, shape };
}

/* ────────────────────────────────────────────────────────────────────────────
   Icons
──────────────────────────────────────────────────────────────────────────── */

const Icon = {
  upload: (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 16V4" />
      <path d="m7 9 5-5 5 5" />
      <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </svg>
  ),
  paste: (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="8" y="3" width="8" height="4" rx="1.5" />
      <path d="M16 5h2a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h2" />
    </svg>
  ),
  spark: (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z" />
      <path d="M19 15.5 20 18l2.5 1-2.5 1-1 2.5-1-2.5L15.5 19l2.5-1Z" />
    </svg>
  ),
  trash: (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
      <path d="M6 7v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  ),
  bolt: (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />
    </svg>
  ),
  copy: (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V5a2 2 0 0 1 2-2h10" />
    </svg>
  ),
  download: (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 4v12" />
      <path d="m7 11 5 5 5-5" />
      <path d="M4 20h16" />
    </svg>
  ),
  lock: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  ),
  arrow: (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  ),
};

/* ────────────────────────────────────────────────────────────────────────────
   Component
──────────────────────────────────────────────────────────────────────────── */

export default function CsvToJsonConverter() {
  const [mode, setMode] = useState<Mode>("csv2json");

  // Inputs
  const [csvText, setCsvText] = useState("");
  const [csvApplied, setCsvApplied] = useState("");
  const [jsonText, setJsonText] = useState("");
  const [jsonApplied, setJsonApplied] = useState("");
  const [live, setLive] = useState(true);

  // CSV → JSON settings
  const [delimiterChoice, setDelimiterChoice] = useState<DelimiterChoice>("auto");
  const [customDelimiter, setCustomDelimiter] = useState("");
  const [hasHeaders, setHasHeaders] = useState(true);
  const [skipEmpty, setSkipEmpty] = useState(true);
  const [trimFields, setTrimFields] = useState(true);
  const [infer, setInfer] = useState(true);
  const [emptyAsNull, setEmptyAsNull] = useState(true);
  const [nullTokensText, setNullTokensText] = useState("null, NULL, N/A");
  const [format, setFormat] = useState<OutputFormat>("objects");
  const [keyStyle, setKeyStyle] = useState<KeyStyle>("original");
  const [indent, setIndent] = useState<IndentChoice>("2");
  const [expandPaths, setExpandPaths] = useState(false);
  const [keyColumn, setKeyColumn] = useState(0);
  const [columnConfig, setColumnConfig] = useState<Record<number, ColumnConfig>>({});
  const [tableName, setTableName] = useState("data");

  // JSON → CSV settings
  const [jsonFlatten, setJsonFlatten] = useState(true);
  const [jsonArraysAsJson, setJsonArraysAsJson] = useState(true);
  const [jsonHeaderMode, setJsonHeaderMode] = useState<"union" | "first">("union");
  const [csvOutDelimiter, setCsvOutDelimiter] = useState<OutDelimiter>(",");
  const [csvOutCustom, setCsvOutCustom] = useState("");
  const [quoteAll, setQuoteAll] = useState(false);
  const [includeHeader, setIncludeHeader] = useState(true);
  const [crlf, setCrlf] = useState(true);

  // UI
  const [tab, setTab] = useState<Tab>("output");
  const [fileName, setFileName] = useState("converted");
  const [dragging, setDragging] = useState(false);
  const [toast, setToast] = useState("");
  const [inputError, setInputError] = useState("");
  const [inputNote, setInputNote] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const isCsvMode = mode === "csv2json";
  const activeText = isCsvMode ? csvText : jsonText;

  /* Live mode */
  useEffect(() => {
    if (!live) return;
    const id = window.setTimeout(
      () => {
        if (mode === "csv2json") setCsvApplied(csvText);
        else setJsonApplied(jsonText);
      },
      (mode === "csv2json" ? csvText : jsonText).length > 200_000 ? 500 : 250,
    );
    return () => window.clearTimeout(id);
  }, [csvText, jsonText, live, mode]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(""), 2400);
    return () => window.clearTimeout(id);
  }, [toast]);

  useEffect(() => {
    setTab("output");
  }, [mode]);

  /* Stage 1: parse CSV */
  const parsed = useMemo<Parsed>(() => {
    if (!csvApplied.trim()) return { status: "empty" };
    try {
      const started = performance.now();
      const inputBytes = new Blob([csvApplied]).size;
      if (inputBytes > MAX_BYTES) throw new Error(`The input is ${formatBytes(inputBytes)}. The limit is 10 MB.`);
      const text = csvApplied.replace(/^\uFEFF/, "");

      let delimiter: string;
      if (delimiterChoice === "auto") delimiter = detectDelimiter(text);
      else if (delimiterChoice === "custom") {
        delimiter = customDelimiter.charAt(0);
        if (!delimiter) throw new Error("Enter a custom delimiter character.");
        if (delimiter === '"' || delimiter === "\n" || delimiter === "\r") throw new Error("The delimiter can't be a quote or a line break.");
      } else delimiter = delimiterChoice;

      const { rows: allRows, lines } = parseCsv(text, delimiter, skipEmpty);
      const first = allRows[0];
      const data = hasHeaders ? allRows.slice(1) : allRows;
      const dataLines = hasHeaders ? lines.slice(1) : lines;

      let width = hasHeaders ? first.length : 0;
      for (const item of data) if (item.length > width) width = item.length;
      if (width === 0) width = first.length;

      const { headers, renamed } = buildHeaders(hasHeaders ? first : [], width, keyStyle);
      const expected = first.length;

      const warnings: string[] = [];
      if (renamed > 0) warnings.push(`${plural(renamed, "column")} had a blank or repeated name and was renamed so every key stays unique.`);
      const ragged: number[] = [];
      for (let i = 0; i < data.length; i++) if (data[i].length !== expected) ragged.push(dataLines[i]);
      if (ragged.length) {
        const where = ragged.slice(0, 3).join(", ");
        warnings.push(
          `${plural(ragged.length, "row")} ${ragged.length === 1 ? "has" : "have"} a different number of fields than the ${hasHeaders ? "header" : "first row"} (${expected}). First seen on line ${where}${ragged.length > 3 ? "…" : ""}. Missing fields become ${emptyAsNull ? "null" : "empty strings"}.`,
        );
      }

      const detected: ("number" | "boolean" | "string")[] = [];
      const samples: string[] = [];
      const probe = data.slice(0, 300);
      for (let c = 0; c < width; c++) {
        const column = probe.map((item) => item[c] ?? "");
        detected.push(detectType(column));
        const seen = column.filter((value) => value.trim() !== "").slice(0, 3);
        samples.push(seen.map((value) => (value.length > 24 ? `${value.slice(0, 24)}…` : value)).join(", "));
      }

      return {
        status: "ok",
        headers,
        rows: data,
        width,
        delimiter,
        rawSig: `${hasHeaders}|${width}|${(hasHeaders ? first : []).join("\u0001")}`,
        warnings,
        inputBytes,
        parseMs: performance.now() - started,
        detected,
        samples,
      };
    } catch (caught) {
      return { status: "error", message: caught instanceof Error ? caught.message : "The CSV could not be read." };
    }
  }, [csvApplied, delimiterChoice, customDelimiter, hasHeaders, skipEmpty, keyStyle, emptyAsNull]);

  const rawSig = parsed.status === "ok" ? parsed.rawSig : "";
  useEffect(() => {
    setColumnConfig({});
    setKeyColumn(0);
  }, [rawSig]);

  /* Stage 2: CSV → output */
  const conversion = useMemo<Conversion>(() => {
    if (parsed.status !== "ok") return { status: "idle" };
    try {
      const started = performance.now();
      const { headers, rows } = parsed;
      const included: number[] = [];
      for (let i = 0; i < headers.length; i++) if (columnConfig[i]?.include !== false) included.push(i);
      if (!included.length) throw new Error("Every column is switched off. Turn on at least one column in the Columns tab.");

      const names = included.map((i) => headers[i]);
      const options: ConvertOptions = {
        trimFields,
        infer,
        emptyAsNull,
        nullTokens: new Set(nullTokensText.split(",").map((token) => token.trim()).filter(Boolean)),
      };
      const failures = new Map<number, number>();
      const values: JsonValue[][] = new Array(rows.length);
      for (let r = 0; r < rows.length; r++) {
        const item = rows[r];
        const out: JsonValue[] = new Array(included.length);
        for (let k = 0; k < included.length; k++) {
          const ci = included[k];
          const result = convertValue(item[ci] ?? "", columnConfig[ci]?.type ?? "auto", options);
          if (result.failed) failures.set(ci, (failures.get(ci) ?? 0) + 1);
          out[k] = result.value;
        }
        values[r] = out;
      }

      const expand = expandPaths && ["objects", "keyed", "ndjson", "schema", "typescript", "yaml"].includes(format);
      const toRecord = (row: JsonValue[]): Record<string, JsonValue> => {
        const record: Record<string, JsonValue> = {};
        for (let k = 0; k < names.length; k++) {
          if (expand && setPath(record, names[k], row[k])) continue;
          put(record, names[k], row[k]);
        }
        return record;
      };
      const records = values.map(toRecord);

      const warnings = [...parsed.warnings];
      const space: string | number | undefined = indent === "min" ? undefined : indent === "tab" ? "\t" : Number(indent);
      let output = "";

      switch (format) {
        case "arrays":
          output = JSON.stringify(hasHeaders ? [names, ...values] : values, null, space);
          break;
        case "columns": {
          const cols: Record<string, JsonValue> = {};
          names.forEach((name, k) => put(cols, name, values.map((row) => row[k])));
          output = JSON.stringify(cols, null, space);
          break;
        }
        case "keyed": {
          const keyIndex = Math.min(Math.max(keyColumn, 0), headers.length - 1);
          const keyed: Record<string, JsonValue> = {};
          let duplicates = 0;
          for (let r = 0; r < rows.length; r++) {
            const key = (rows[r][keyIndex] ?? "").trim();
            if (Object.prototype.hasOwnProperty.call(keyed, key)) duplicates++;
            put(keyed, key, records[r]);
          }
          if (duplicates) warnings.push(`${plural(duplicates, "row")} repeated a key in “${headers[keyIndex]}”. The last row with each key is kept.`);
          output = JSON.stringify(keyed, null, space);
          break;
        }
        case "ndjson":
          output = records.map((row) => JSON.stringify(row)).join("\n");
          break;
        case "schema": {
          const sample = records.slice(0, 50);
          const schema = {
            $schema: "http://json-schema.org/draft-07/schema#",
            type: "array",
            items: inferSchemaFromRecords(sample),
          };
          if (records.length > 50) warnings.push("The schema is inferred from the first 50 rows. Values in later rows may differ.");
          output = JSON.stringify(schema, null, space);
          break;
        }
        case "typescript":
          output = buildTypeScript(records);
          if (!records.length) warnings.push("There are no data rows, so the interface is empty.");
          break;
        case "markdown":
          output = buildMarkdown(names, records);
          break;
        case "sql":
          output = buildSql(names, records, tableName || "data");
          break;
        case "yaml":
          output = toYaml(records as unknown as JsonValue);
          break;
        default:
          output = JSON.stringify(records, null, space);
      }

      failures.forEach((count, ci) => {
        const type = columnConfig[ci]?.type ?? "auto";
        const target = type === "json" ? "valid JSON" : `a ${type}`;
        warnings.push(`Column “${headers[ci]}”: ${plural(count, "value")} couldn’t be read as ${target} and ${count === 1 ? "was" : "were"} kept as text.`);
      });

      return {
        status: "ok",
        output,
        names,
        previewRows: values.slice(0, PREVIEW_ROWS),
        rowCount: rows.length,
        colCount: included.length,
        warnings,
        outputBytes: new Blob([output]).size,
        ms: performance.now() - started,
      };
    } catch (caught) {
      return { status: "error", message: caught instanceof Error ? caught.message : "The data could not be converted." };
    }
  }, [parsed, columnConfig, trimFields, infer, emptyAsNull, nullTokensText, format, indent, expandPaths, keyColumn, hasHeaders, tableName]);

  /* Stage 1b: parse JSON */
  const jsonParsed = useMemo<JsonParsed>(() => {
    if (!jsonApplied.trim()) return { status: "empty" };
    try {
      const started = performance.now();
      const inputBytes = new Blob([jsonApplied]).size;
      if (inputBytes > MAX_BYTES) throw new Error(`The input is ${formatBytes(inputBytes)}. The limit is 10 MB.`);
      const text = jsonApplied.replace(/^\uFEFF/, "");

      let data: JsonValue;
      let shapeKind = "";
      try {
        data = JSON.parse(text) as JsonValue;
      } catch (firstError) {
        const lines = text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        if (!lines.length) throw firstError;
        const arr: JsonValue[] = [];
        for (let i = 0; i < lines.length; i++) {
          try {
            arr.push(JSON.parse(lines[i]) as JsonValue);
          } catch {
            throw new Error(`Line ${i + 1} isn’t valid JSON. Fix that line, or paste a single JSON document.`);
          }
        }
        data = arr;
        shapeKind = "JSON Lines";
      }

      const table = jsonToTable(data, { flatten: jsonFlatten, arraysAsJson: jsonArraysAsJson, headerMode: jsonHeaderMode });
      if (!table.headers.length) throw new Error("No columns were found in this JSON.");
      return {
        status: "ok",
        headers: table.headers,
        rows: table.rows,
        warnings: table.warnings,
        inputBytes,
        parseMs: performance.now() - started,
        shape: shapeKind || table.shape,
      };
    } catch (caught) {
      return { status: "error", message: caught instanceof Error ? caught.message : "The JSON could not be read." };
    }
  }, [jsonApplied, jsonFlatten, jsonArraysAsJson, jsonHeaderMode]);

  /* Stage 2b: JSON → CSV */
  const csvOut = useMemo<CsvOut>(() => {
    if (jsonParsed.status !== "ok") return { status: "idle" };
    try {
      const started = performance.now();
      let delimiter: string;
      if (csvOutDelimiter === "custom") {
        delimiter = csvOutCustom.charAt(0);
        if (!delimiter) throw new Error("Enter a custom output delimiter.");
        if (delimiter === '"' || delimiter === "\n" || delimiter === "\r") throw new Error("The output delimiter can't be a quote or a line break.");
      } else delimiter = csvOutDelimiter;

      const escape = (value: string): string => {
        const needs = quoteAll || value.includes(delimiter) || value.includes('"') || /[\r\n]/.test(value) || /^\s|\s$/.test(value);
        return needs ? `"${value.replace(/"/g, '""')}"` : value;
      };
      const eol = crlf ? "\r\n" : "\n";
      const lines: string[] = [];
      if (includeHeader) lines.push(jsonParsed.headers.map(escape).join(delimiter));
      for (const row of jsonParsed.rows) lines.push(row.map(escape).join(delimiter));
      const output = lines.join(eol);

      return { status: "ok", output, outputBytes: new Blob([output]).size, ms: performance.now() - started };
    } catch (caught) {
      return { status: "error", message: caught instanceof Error ? caught.message : "The JSON could not be written as CSV." };
    }
  }, [jsonParsed, csvOutDelimiter, csvOutCustom, quoteAll, includeHeader, crlf]);

  /* Output */
  const okParsed = isCsvMode && parsed.status === "ok" ? parsed : null;
  const okConversion = isCsvMode && conversion.status === "ok" ? conversion : null;
  const okJsonParsed = !isCsvMode && jsonParsed.status === "ok" ? jsonParsed : null;
  const okCsvOut = !isCsvMode && csvOut.status === "ok" ? csvOut : null;

  const output = isCsvMode ? okConversion?.output ?? "" : okCsvOut?.output ?? "";
  const jsonLike = isCsvMode && JSON_LIKE.includes(format);
  const truncated = output.length > DISPLAY_LIMIT;
  const shown = truncated ? output.slice(0, DISPLAY_LIMIT) : output;
  const highlighted = useMemo(() => (jsonLike && shown ? highlightJson(shown) : ""), [jsonLike, shown]);

  const previewHeaders = isCsvMode ? okConversion?.names ?? [] : okJsonParsed?.headers ?? [];
  const previewRows: JsonValue[][] = isCsvMode ? okConversion?.previewRows ?? [] : okJsonParsed?.rows.slice(0, PREVIEW_ROWS) ?? [];
  const rowCount = isCsvMode ? okConversion?.rowCount ?? 0 : okJsonParsed?.rows.length ?? 0;
  const colCount = isCsvMode ? okConversion?.colCount ?? 0 : okJsonParsed?.headers.length ?? 0;
  const warnings = isCsvMode ? okConversion?.warnings ?? okParsed?.warnings ?? [] : okJsonParsed?.warnings ?? [];

  const delimiterLabel = okParsed ? DELIMITER_NAMES[okParsed.delimiter] ?? `“${okParsed.delimiter}”` : "";

  const activeBytes = useMemo(() => (activeText ? new Blob([activeText]).size : 0), [activeText]);
  const activeLines = useMemo(() => (activeText ? activeText.split(/\r\n|\n|\r/).length : 0), [activeText]);

  const stale = !live && activeText !== (isCsvMode ? csvApplied : jsonApplied);
  const indentationApplies = isCsvMode && ["objects", "arrays", "columns", "keyed", "schema"].includes(format);
  const expandApplies = format !== "arrays" && format !== "columns";

  function outputExtension(): string {
    if (!isCsvMode) return "csv";
    switch (format) {
      case "ndjson":
        return "jsonl";
      case "markdown":
        return "md";
      case "sql":
        return "sql";
      case "yaml":
        return "yaml";
      case "typescript":
        return "ts";
      case "schema":
        return "schema.json";
      default:
        return "json";
    }
  }
  const extension = outputExtension();

  function outputMime(): string {
    if (!isCsvMode) return "text/csv;charset=utf-8";
    switch (format) {
      case "ndjson":
        return "application/x-ndjson;charset=utf-8";
      case "markdown":
        return "text/markdown;charset=utf-8";
      case "sql":
        return "application/sql;charset=utf-8";
      case "yaml":
        return "text/yaml;charset=utf-8";
      case "typescript":
        return "text/plain;charset=utf-8";
      default:
        return "application/json;charset=utf-8";
    }
  }

  /* Actions */
  const applyNow = useCallback(() => {
    if (mode === "csv2json") setCsvApplied(csvText);
    else setJsonApplied(jsonText);
  }, [mode, csvText, jsonText]);

  const loadFile = useCallback(
    async (file: File) => {
      setInputError("");
      setInputNote("");
      if (file.size > MAX_BYTES) {
        setInputError(`“${file.name}” is ${formatBytes(file.size)}. The limit is 10 MB.`);
        return;
      }
      try {
        const text = await file.text();
        if (mode === "csv2json") {
          setCsvText(text);
          setCsvApplied(text);
        } else {
          setJsonText(text);
          setJsonApplied(text);
        }
        setFileName(file.name.replace(/\.[^.]+$/, "") || "converted");
        if (text.includes("\uFFFD")) setInputNote("Some characters couldn’t be decoded. Save the file as UTF-8 for accurate results.");
      } catch {
        setInputError("That file couldn’t be read. Try another file or paste the data instead.");
      }
    },
    [mode],
  );

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (file) void loadFile(file);
    event.target.value = "";
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) void loadFile(file);
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) {
        setToast("Clipboard is empty");
        return;
      }
      if (isCsvMode) {
        setCsvText(text);
        setCsvApplied(text);
      } else {
        setJsonText(text);
        setJsonApplied(text);
      }
      setInputError("");
      setInputNote("");
    } catch {
      setInputError("Clipboard access was blocked. Paste into the box with Ctrl+V or ⌘V instead.");
    }
  }

  async function copyOutput() {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setToast("Copied to clipboard");
    } catch {
      try {
        const area = document.createElement("textarea");
        area.value = output;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(area);
        setToast(ok ? "Copied to clipboard" : "Copy isn’t available in this browser");
      } catch {
        setToast("Copy isn’t available in this browser");
      }
    }
  }

  function downloadOutput() {
    if (!output) return;
    const blob = new Blob([output], { type: outputMime() });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${fileName || "converted"}.${extension}`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setToast(`Downloaded ${anchor.download}`);
  }

  function updateColumn(index: number, patch: Partial<ColumnConfig>) {
    setColumnConfig((previous) => {
      const current = previous[index] ?? { include: true, type: "auto" as ColType };
      return { ...previous, [index]: { ...current, ...patch } };
    });
  }

  function setAllColumns(include: boolean) {
    if (parsed.status !== "ok") return;
    const next: Record<number, ColumnConfig> = {};
    parsed.headers.forEach((_, index) => {
      next[index] = { include, type: columnConfig[index]?.type ?? "auto" };
    });
    setColumnConfig(next);
  }

  function useSample() {
    const sample = isCsvMode ? SAMPLE : SAMPLE_JSON;
    if (isCsvMode) {
      setCsvText(sample);
      setCsvApplied(sample);
    } else {
      setJsonText(sample);
      setJsonApplied(sample);
    }
    setFileName("sample");
    setInputError("");
    setInputNote("");
  }

  function clearInput() {
    if (isCsvMode) {
      setCsvText("");
      setCsvApplied("");
    } else {
      setJsonText("");
      setJsonApplied("");
    }
    setInputError("");
    setInputNote("");
  }

  function resetAll() {
    setMode("csv2json");
    setCsvText("");
    setCsvApplied("");
    setJsonText("");
    setJsonApplied("");
    setLive(true);
    setDelimiterChoice("auto");
    setCustomDelimiter("");
    setHasHeaders(true);
    setSkipEmpty(true);
    setTrimFields(true);
    setInfer(true);
    setEmptyAsNull(true);
    setNullTokensText("null, NULL, N/A");
    setFormat("objects");
    setKeyStyle("original");
    setIndent("2");
    setExpandPaths(false);
    setKeyColumn(0);
    setColumnConfig({});
    setTableName("data");
    setJsonFlatten(true);
    setJsonArraysAsJson(true);
    setJsonHeaderMode("union");
    setCsvOutDelimiter(",");
    setCsvOutCustom("");
    setQuoteAll(false);
    setIncludeHeader(true);
    setCrlf(true);
    setTab("output");
    setFileName("converted");
    setInputError("");
    setInputNote("");
    setToast("");
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      applyNow();
    }
  }

  /* ──────────────────────────────────────────────────────────────────────── */

  return (
    <ToolShell title="CSV ⇄ JSON Studio" wide onReset={resetAll}>
      <style>{STYLES}</style>
      <div className="c2j">
        <header className="c2j-hero">
          <div className="c2j-hero-copy">
            <span className="c2j-kicker">Data studio</span>
            <h2>Convert CSV and JSON, beautifully.</h2>
            <p>
              Detects delimiters, reads quoted and multi-line cells, infers types safely, and exports to JSON, JSON&nbsp;Lines, schema,
              TypeScript, SQL, YAML, Markdown — or back to CSV. Up to 10&nbsp;MB, entirely in your browser.
            </p>
          </div>
          <div className="c2j-hero-side">
            <span className="c2j-private">
              {Icon.lock}
              Nothing leaves your device
            </span>
            <div className="c2j-modes" role="tablist" aria-label="Conversion direction">
              <button type="button" role="tab" aria-selected={isCsvMode} className={isCsvMode ? "is-active" : ""} onClick={() => setMode("csv2json")}>
                CSV
                {Icon.arrow}
                JSON
              </button>
              <button type="button" role="tab" aria-selected={!isCsvMode} className={!isCsvMode ? "is-active" : ""} onClick={() => setMode("json2csv")}>
                JSON
                {Icon.arrow}
                CSV
              </button>
            </div>
          </div>
        </header>

        <div className="c2j-layout">
          {/* ───────────── Left column ───────────── */}
          <div className="c2j-col-left">
            <section className="c2j-panel" aria-labelledby="c2j-input-title">
              <div className="c2j-panel-head">
                <div className="c2j-panel-title">
                  <span className="c2j-dot" />
                  <h3 id="c2j-input-title">{isCsvMode ? "CSV input" : "JSON input"}</h3>
                </div>
                <div className="c2j-toolbar">
                  <button type="button" className="c2j-btn c2j-btn-ghost" onClick={() => fileRef.current?.click()}>
                    {Icon.upload}
                    Upload
                  </button>
                  <button type="button" className="c2j-btn c2j-btn-ghost" onClick={() => void pasteFromClipboard()}>
                    {Icon.paste}
                    Paste
                  </button>
                  <button type="button" className="c2j-btn c2j-btn-ghost" onClick={useSample}>
                    {Icon.spark}
                    Sample
                  </button>
                  <button type="button" className="c2j-btn c2j-btn-ghost" disabled={!activeText} onClick={clearInput}>
                    {Icon.trash}
                    Clear
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept={isCsvMode ? ".csv,.tsv,.txt,.psv,text/csv,text/tab-separated-values,text/plain" : ".json,.jsonl,.ndjson,application/json,text/plain"}
                    hidden
                    onChange={onFileChange}
                  />
                </div>
              </div>

              <div
                className={`c2j-drop${dragging ? " is-dragging" : ""}`}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
              >
                <textarea
                  className="c2j-textarea"
                  aria-label={isCsvMode ? "CSV data" : "JSON data"}
                  rows={14}
                  spellCheck={false}
                  value={activeText}
                  onChange={(event) => {
                    if (isCsvMode) setCsvText(event.target.value);
                    else setJsonText(event.target.value);
                    setInputError("");
                    setInputNote("");
                  }}
                  onKeyDown={onKeyDown}
                  placeholder={
                    isCsvMode
                      ? 'Paste CSV here, or drop a .csv / .tsv file\n\nname,city,note\nAda,London,"Works with commas, too"'
                      : 'Paste JSON here, or drop a .json / .jsonl file\n\n[\n  { "name": "Ada", "city": "London" }\n]\n\nAlso accepts JSON Lines and objects of arrays.'
                  }
                />
                {dragging && <div className="c2j-drop-overlay">Drop your file to load it</div>}
              </div>

              <div className="c2j-input-meta">
                <span>
                  {formatBytes(activeBytes)} · {plural(activeLines, "line")}
                </span>
                {okParsed && <span className="c2j-chip">Delimiter: {delimiterLabel}</span>}
                {okJsonParsed && <span className="c2j-chip">{okJsonParsed.shape}</span>}
              </div>

              {inputError && (
                <p className="c2j-msg c2j-msg-error" role="alert">
                  {inputError}
                </p>
              )}
              {inputNote && <p className="c2j-msg c2j-msg-warn">{inputNote}</p>}

              <div className="c2j-input-foot">
                <label className="c2j-switch">
                  <input type="checkbox" checked={live} onChange={(event) => setLive(event.target.checked)} />
                  <span>Convert as I type</span>
                </label>
                <div className="c2j-foot-actions">
                  {stale && <span className="c2j-stale">Unsaved changes</span>}
                  <button type="button" className="c2j-btn c2j-btn-primary" onClick={applyNow} disabled={!activeText.trim()}>
                    {Icon.bolt}
                    Convert
                    <kbd>Ctrl ⏎</kbd>
                  </button>
                </div>
              </div>
            </section>

            <section className="c2j-panel" aria-labelledby="c2j-settings-title">
              <div className="c2j-panel-head">
                <div className="c2j-panel-title">
                  <span className="c2j-dot" />
                  <h3 id="c2j-settings-title">Settings</h3>
                </div>
              </div>

              {isCsvMode ? (
                <>
                  <div className="c2j-group">
                    <div className="c2j-group-head">
                      <h4>Reading the CSV</h4>
                    </div>
                    <div className="c2j-fields">
                      <label className="c2j-field">
                        <span>Delimiter</span>
                        <select className="c2j-input" value={delimiterChoice} onChange={(event) => setDelimiterChoice(event.target.value as DelimiterChoice)}>
                          <option value="auto">Auto-detect</option>
                          <option value=",">Comma ( , )</option>
                          <option value=";">Semicolon ( ; )</option>
                          <option value={"\t"}>Tab (TSV)</option>
                          <option value="|">Pipe ( | )</option>
                          <option value="custom">Custom…</option>
                        </select>
                      </label>
                      {delimiterChoice === "custom" && (
                        <label className="c2j-field">
                          <span>Custom character</span>
                          <input className="c2j-input" maxLength={1} value={customDelimiter} onChange={(event) => setCustomDelimiter(event.target.value)} placeholder="e.g. ~" />
                        </label>
                      )}
                    </div>
                    <div className="c2j-switch-grid">
                      <label className="c2j-switch">
                        <input type="checkbox" checked={hasHeaders} onChange={(event) => setHasHeaders(event.target.checked)} />
                        <span>First row has column names</span>
                      </label>
                      <label className="c2j-switch">
                        <input type="checkbox" checked={skipEmpty} onChange={(event) => setSkipEmpty(event.target.checked)} />
                        <span>Skip blank lines</span>
                      </label>
                      <label className="c2j-switch">
                        <input type="checkbox" checked={trimFields} onChange={(event) => setTrimFields(event.target.checked)} />
                        <span>Trim spaces around values</span>
                      </label>
                    </div>
                  </div>

                  <div className="c2j-group">
                    <div className="c2j-group-head">
                      <h4>Values</h4>
                    </div>
                    <label className="c2j-switch">
                      <input type="checkbox" checked={infer} onChange={(event) => setInfer(event.target.checked)} />
                      <span>Convert numbers and true/false</span>
                    </label>
                    <p className="c2j-help">IDs with leading zeros (007) and numbers too long to store exactly stay as text, so no digits are lost.</p>
                    <label className="c2j-switch">
                      <input type="checkbox" checked={emptyAsNull} onChange={(event) => setEmptyAsNull(event.target.checked)} />
                      <span>Empty cells become null</span>
                    </label>
                    <label className="c2j-field">
                      <span>Also treat these values as null</span>
                      <input className="c2j-input" value={nullTokensText} onChange={(event) => setNullTokensText(event.target.value)} placeholder="null, N/A, -" />
                    </label>
                  </div>

                  <div className="c2j-group">
                    <div className="c2j-group-head">
                      <h4>Output</h4>
                      <span className="c2j-chip">{FORMAT_LABEL[format]}</span>
                    </div>
                    <div className="c2j-formats" role="radiogroup" aria-label="Output format">
                      {FORMATS.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          role="radio"
                          aria-checked={format === item.id}
                          className={`c2j-format${format === item.id ? " is-active" : ""}`}
                          onClick={() => setFormat(item.id)}
                        >
                          <span className="c2j-format-label">{item.label}</span>
                          <span className="c2j-format-hint">{item.hint}</span>
                        </button>
                      ))}
                    </div>

                    <div className="c2j-fields">
                      <label className="c2j-field">
                        <span>Key names</span>
                        <select className="c2j-input" value={keyStyle} onChange={(event) => setKeyStyle(event.target.value as KeyStyle)}>
                          <option value="original">Keep original</option>
                          <option value="camel">camelCase</option>
                          <option value="snake">snake_case</option>
                          <option value="kebab">kebab-case</option>
                          <option value="lower">lowercase</option>
                          <option value="upper">UPPERCASE</option>
                        </select>
                      </label>
                      <label className="c2j-field">
                        <span>Indentation</span>
                        <select className="c2j-input" value={indent} onChange={(event) => setIndent(event.target.value as IndentChoice)} disabled={!indentationApplies}>
                          <option value="2">2 spaces</option>
                          <option value="4">4 spaces</option>
                          <option value="tab">Tab</option>
                          <option value="min">Minified</option>
                        </select>
                      </label>
                      {format === "keyed" && okParsed && (
                        <label className="c2j-field">
                          <span>Key column</span>
                          <select className="c2j-input" value={Math.min(keyColumn, okParsed.headers.length - 1)} onChange={(event) => setKeyColumn(Number(event.target.value))}>
                            {okParsed.headers.map((header, index) => (
                              <option key={index} value={index}>
                                {header}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      {format === "sql" && (
                        <label className="c2j-field">
                          <span>Table name</span>
                          <input className="c2j-input" value={tableName} onChange={(event) => setTableName(event.target.value)} placeholder="data" />
                        </label>
                      )}
                    </div>

                    <label className="c2j-switch" aria-disabled={!expandApplies}>
                      <input type="checkbox" checked={expandPaths} disabled={!expandApplies} onChange={(event) => setExpandPaths(event.target.checked)} />
                      <span>Nest dotted names (address.city → {"{ address: { city } }"})</span>
                    </label>
                  </div>
                </>
              ) : (
                <>
                  <div className="c2j-group">
                    <div className="c2j-group-head">
                      <h4>Reading JSON</h4>
                      {okJsonParsed && <span className="c2j-chip">{okJsonParsed.shape}</span>}
                    </div>
                    <label className="c2j-switch">
                      <input type="checkbox" checked={jsonFlatten} onChange={(event) => setJsonFlatten(event.target.checked)} />
                      <span>Flatten nested objects (address.city)</span>
                    </label>
                    <label className="c2j-switch">
                      <input type="checkbox" checked={!jsonArraysAsJson} onChange={(event) => setJsonArraysAsJson(!event.target.checked)} />
                      <span>Join arrays with “; ” instead of JSON</span>
                    </label>
                    <div className="c2j-fields">
                      <label className="c2j-field">
                        <span>Column keys</span>
                        <select className="c2j-input" value={jsonHeaderMode} onChange={(event) => setJsonHeaderMode(event.target.value as "union" | "first")}>
                          <option value="union">All keys (union)</option>
                          <option value="first">First object only</option>
                        </select>
                      </label>
                    </div>
                    <p className="c2j-help">Accepts an array of objects, an object of arrays, an array of arrays, or JSON Lines.</p>
                  </div>

                  <div className="c2j-group">
                    <div className="c2j-group-head">
                      <h4>Writing CSV</h4>
                    </div>
                    <div className="c2j-fields">
                      <label className="c2j-field">
                        <span>Delimiter</span>
                        <select className="c2j-input" value={csvOutDelimiter} onChange={(event) => setCsvOutDelimiter(event.target.value as OutDelimiter)}>
                          <option value=",">Comma ( , )</option>
                          <option value=";">Semicolon ( ; )</option>
                          <option value={"\t"}>Tab (TSV)</option>
                          <option value="|">Pipe ( | )</option>
                          <option value="custom">Custom…</option>
                        </select>
                      </label>
                      {csvOutDelimiter === "custom" && (
                        <label className="c2j-field">
                          <span>Custom character</span>
                          <input className="c2j-input" maxLength={1} value={csvOutCustom} onChange={(event) => setCsvOutCustom(event.target.value)} placeholder="e.g. ~" />
                        </label>
                      )}
                    </div>
                    <div className="c2j-switch-grid">
                      <label className="c2j-switch">
                        <input type="checkbox" checked={includeHeader} onChange={(event) => setIncludeHeader(event.target.checked)} />
                        <span>Include header row</span>
                      </label>
                      <label className="c2j-switch">
                        <input type="checkbox" checked={quoteAll} onChange={(event) => setQuoteAll(event.target.checked)} />
                        <span>Quote every field</span>
                      </label>
                      <label className="c2j-switch">
                        <input type="checkbox" checked={crlf} onChange={(event) => setCrlf(event.target.checked)} />
                        <span>Windows line endings (CRLF)</span>
                      </label>
                    </div>
                  </div>
                </>
              )}
            </section>
          </div>

          {/* ───────────── Right column ───────────── */}
          <section className="c2j-panel c2j-output" aria-labelledby="c2j-output-title">
            <div className="c2j-panel-head">
              <div className="c2j-panel-title">
                <span className="c2j-dot" />
                <h3 id="c2j-output-title">Result</h3>
                <span className="c2j-chip">{isCsvMode ? FORMAT_LABEL[format] : "CSV"}</span>
              </div>
              <div className="c2j-toolbar">
                <button type="button" className="c2j-btn c2j-btn-ghost" disabled={!output} onClick={() => void copyOutput()}>
                  {Icon.copy}
                  Copy
                </button>
                <button type="button" className="c2j-btn c2j-btn-primary" disabled={!output} onClick={downloadOutput}>
                  {Icon.download}
                  Download .{extension}
                </button>
              </div>
            </div>

            <div className="c2j-tabs" role="tablist" aria-label="Result views">
              {(
                [
                  ["output", isCsvMode ? "JSON" : "CSV"],
                  ["table", "Table preview"],
                  ...(isCsvMode ? [["columns", "Columns"] as [Tab, string]] : []),
                ] as [Tab, string][]
              ).map(([id, label]) => (
                <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "is-active" : ""} onClick={() => setTab(id)}>
                  {label}
                  {id === "columns" && okParsed ? <span className="c2j-count">{okConversion ? okConversion.colCount : okParsed.width}</span> : null}
                </button>
              ))}
            </div>

            {((isCsvMode && okConversion && okParsed) || (!isCsvMode && okJsonParsed && okCsvOut)) && (
              <dl className="c2j-stats">
                <div className="c2j-stat">
                  <dt>Rows</dt>
                  <dd>{rowCount.toLocaleString()}</dd>
                </div>
                <div className="c2j-stat">
                  <dt>Columns</dt>
                  <dd>{colCount.toLocaleString()}</dd>
                </div>
                <div className="c2j-stat">
                  <dt>{isCsvMode ? "Delimiter" : "Shape"}</dt>
                  <dd>{isCsvMode ? delimiterLabel : okJsonParsed?.shape}</dd>
                </div>
                <div className="c2j-stat">
                  <dt>Input</dt>
                  <dd>{formatBytes(isCsvMode ? okParsed!.inputBytes : okJsonParsed!.inputBytes)}</dd>
                </div>
                <div className="c2j-stat">
                  <dt>Output</dt>
                  <dd>{formatBytes(isCsvMode ? okConversion!.outputBytes : okCsvOut!.outputBytes)}</dd>
                </div>
                <div className="c2j-stat">
                  <dt>Time</dt>
                  <dd>
                    {Math.max(
                      1,
                      Math.round(isCsvMode ? okParsed!.parseMs + okConversion!.ms : okJsonParsed!.parseMs + okCsvOut!.ms),
                    )}{" "}
                    ms
                  </dd>
                </div>
              </dl>
            )}

            {warnings.length > 0 && (
              <ul className="c2j-warnings" aria-label="Warnings">
                {warnings.map((warning, index) => (
                  <li key={index}>{warning}</li>
                ))}
              </ul>
            )}

            <div className="c2j-body">
              {isCsvMode && parsed.status === "empty" && (
                <div className="c2j-empty">
                  <strong>Your JSON will appear here</strong>
                  <span>Paste CSV, drop a file onto the input box, or start with a sample.</span>
                  <button type="button" className="c2j-btn c2j-btn-primary" onClick={useSample}>
                    {Icon.spark}
                    Try a sample
                  </button>
                </div>
              )}
              {!isCsvMode && jsonParsed.status === "empty" && (
                <div className="c2j-empty">
                  <strong>Your CSV will appear here</strong>
                  <span>Paste JSON, drop a file onto the input box, or start with a sample.</span>
                  <button type="button" className="c2j-btn c2j-btn-primary" onClick={useSample}>
                    {Icon.spark}
                    Try a sample
                  </button>
                </div>
              )}

              {isCsvMode && parsed.status === "error" && (
                <div className="c2j-error" role="alert">
                  <strong>This CSV can’t be converted</strong>
                  <span>{parsed.message}</span>
                </div>
              )}
              {isCsvMode && parsed.status === "ok" && conversion.status === "error" && (
                <div className="c2j-error" role="alert">
                  <strong>The data can’t be converted</strong>
                  <span>{conversion.message}</span>
                </div>
              )}
              {!isCsvMode && jsonParsed.status === "error" && (
                <div className="c2j-error" role="alert">
                  <strong>This JSON can’t be converted</strong>
                  <span>{jsonParsed.message}</span>
                </div>
              )}
              {!isCsvMode && jsonParsed.status === "ok" && csvOut.status === "error" && (
                <div className="c2j-error" role="alert">
                  <strong>The CSV can’t be written</strong>
                  <span>{csvOut.message}</span>
                </div>
              )}

              {tab === "output" && output && (
                <>
                  {isCsvMode && okConversion && okConversion.rowCount === 0 && (
                    <p className="c2j-msg c2j-msg-warn">Only a header row was found, so there are no data rows to convert.</p>
                  )}
                  <div className="c2j-code-shell">
                    <div className="c2j-codebar">
                      <span>{isCsvMode ? FORMAT_LABEL[format] : "CSV"}</span>
                      <span>
                        {plural(rowCount, "row")} · {formatBytes(isCsvMode ? okConversion?.outputBytes ?? 0 : okCsvOut?.outputBytes ?? 0)}
                      </span>
                    </div>
                    {jsonLike ? (
                      <pre className="c2j-code" tabIndex={0} aria-label="Converted output" dangerouslySetInnerHTML={{ __html: highlighted }} />
                    ) : (
                      <pre className="c2j-code c2j-code-plain" tabIndex={0} aria-label="Converted output">
                        {shown}
                      </pre>
                    )}
                  </div>
                  {truncated && (
                    <p className="c2j-msg c2j-msg-warn">
                      Showing the first {DISPLAY_LIMIT.toLocaleString()} of {output.length.toLocaleString()} characters. Copy and Download include everything.
                    </p>
                  )}
                </>
              )}

              {tab === "table" && previewHeaders.length > 0 && (
                <>
                  <div className="c2j-table-wrap" tabIndex={0}>
                    <table className="c2j-table">
                      <thead>
                        <tr>
                          <th scope="col" className="c2j-rownum">
                            #
                          </th>
                          {previewHeaders.map((name, index) => (
                            <th key={index} scope="col">
                              {name}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {previewRows.map((row, r) => (
                          <tr key={r}>
                            <td className="c2j-rownum">{r + 1}</td>
                            {previewHeaders.map((_, c) => {
                              const value = row[c] ?? null;
                              const cls = value === null ? "is-null" : typeof value === "number" ? "is-num" : typeof value === "boolean" ? "is-bool" : "";
                              return (
                                <td key={c} className={cls}>
                                  {cellText(value)}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {rowCount > PREVIEW_ROWS && (
                    <p className="c2j-help">
                      Showing the first {PREVIEW_ROWS} of {rowCount.toLocaleString()} rows. The export includes all rows.
                    </p>
                  )}
                  {rowCount === 0 && <p className="c2j-help">There are no data rows to preview.</p>}
                </>
              )}

              {isCsvMode && tab === "columns" && okParsed && (
                <>
                  <div className="c2j-col-actions">
                    <span>Choose which columns to export and how each one is read.</span>
                    <span className="c2j-toolbar">
                      <button type="button" className="c2j-btn c2j-btn-ghost" onClick={() => setAllColumns(true)}>
                        Select all
                      </button>
                      <button type="button" className="c2j-btn c2j-btn-ghost" onClick={() => setAllColumns(false)}>
                        Select none
                      </button>
                    </span>
                  </div>
                  <ul className="c2j-columns">
                    {okParsed.headers.map((header, index) => {
                      const config = columnConfig[index] ?? { include: true, type: "auto" as ColType };
                      return (
                        <li key={index} className={config.include ? "" : "is-off"}>
                          <label className="c2j-switch c2j-col-name">
                            <input type="checkbox" checked={config.include} onChange={(event) => updateColumn(index, { include: event.target.checked })} aria-label={`Include ${header}`} />
                            <span>{header}</span>
                          </label>
                          <span className="c2j-col-sample" title={okParsed.samples[index]}>
                            {okParsed.samples[index] || "No values"}
                          </span>
                          <span className="c2j-chip">Looks like {okParsed.detected[index]}</span>
                          <select
                            className="c2j-input c2j-type"
                            aria-label={`Type for ${header}`}
                            value={config.type}
                            disabled={!config.include}
                            onChange={(event) => updateColumn(index, { type: event.target.value as ColType })}
                          >
                            <option value="auto">Auto</option>
                            <option value="string">Text</option>
                            <option value="number">Number</option>
                            <option value="boolean">Yes / No</option>
                            <option value="json">JSON value</option>
                          </select>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          </section>
        </div>

        <div className="c2j-toast" role="status" aria-live="polite">
          {toast}
        </div>
      </div>
    </ToolShell>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Styles — scoped under .c2j, brand #ff5a1f / #e64a14
──────────────────────────────────────────────────────────────────────────── */

const STYLES = `
.c2j{
  --brand:#ff5a1f; --brand-2:#e64a14;
  --brand-grad:linear-gradient(135deg,#ff7a45 0%,#ff5a1f 45%,#e64a14 100%);
  --brand-soft:rgba(255,90,31,.10); --brand-ring:rgba(255,90,31,.34);
  --ink:#1b1614; --ink-2:#4b433f; --muted:#7a706a;
  --surface:#ffffff; --surface-2:#f7f2ef; --sunken:#f4eeea;
  --line:#ece4df; --line-2:#dcd1cb;
  --code-bg:#161010; --code-fg:#f3ebe7;
  --ok:#15803d; --ok-bg:#e9f7ee;
  --warn-bg:#fff6e6; --warn-fg:#8a5300; --warn-line:#f2d9a6;
  --err-bg:#fff0ee; --err-fg:#b42318; --err-line:#f6c4bd;
  --shadow-sm:0 1px 2px rgba(28,20,16,.05);
  --shadow-md:0 14px 34px -22px rgba(28,20,16,.42);
  --shadow-lg:0 26px 54px -28px rgba(230,74,20,.55);
  --r-lg:20px; --r-md:14px; --r-sm:10px;
  color:var(--ink); font-size:14px; line-height:1.55;
  display:flex; flex-direction:column; gap:20px; position:relative;
}
:is(.dark,[data-theme="dark"]) .c2j{
  --ink:#f6efe9; --ink-2:#d8cec8; --muted:#a79c95;
  --surface:#1d1816; --surface-2:#241e1b; --sunken:#2a2320;
  --line:#342c28; --line-2:#4a403a;
  --brand-soft:rgba(255,90,31,.16);
  --code-bg:#0d0a09;
  --warn-bg:#2b2111; --warn-fg:#f2c46d; --warn-line:#4f3b16;
  --err-bg:#2c1512; --err-fg:#ff9a8d; --err-line:#5a2822;
  --ok-bg:#122a1a; --ok:#4ade80;
  --shadow-md:0 14px 34px -22px rgba(0,0,0,.7);
}
.c2j *{box-sizing:border-box}
.c2j h2,.c2j h3,.c2j h4,.c2j p,.c2j dl,.c2j dd,.c2j ul{margin:0}
.c2j ul{padding:0;list-style:none}
.c2j svg{flex:none}

/* Hero */
.c2j-hero{
  position:relative; overflow:hidden; display:flex; justify-content:space-between; align-items:flex-end;
  gap:26px; flex-wrap:wrap; padding:26px 28px; border-radius:24px;
  background:
    radial-gradient(1000px 260px at 100% -30%, rgba(255,90,31,.18), transparent 62%),
    radial-gradient(560px 200px at 0% 130%, rgba(230,74,20,.10), transparent 62%),
    var(--surface);
  border:1px solid var(--line); box-shadow:var(--shadow-md);
}
.c2j-hero::after{
  content:""; position:absolute; right:-60px; bottom:-80px; width:240px; height:240px; border-radius:50%;
  background:radial-gradient(circle at center, rgba(255,90,31,.22), transparent 70%); filter:blur(14px); pointer-events:none;
}
.c2j-kicker{display:inline-block; font-size:11.5px; font-weight:800; letter-spacing:.14em; text-transform:uppercase; color:var(--brand-2); margin-bottom:8px}
.c2j-hero h2{font-size:24px; line-height:1.2; letter-spacing:-.015em; font-weight:800}
.c2j-hero p{margin-top:6px; color:var(--muted); max-width:64ch}
.c2j-hero-side{display:flex; flex-direction:column; gap:12px; align-items:flex-end}
.c2j-private{
  display:inline-flex; align-items:center; gap:7px; padding:7px 13px; border-radius:999px;
  background:var(--brand-soft); color:var(--brand-2); font-weight:700; font-size:12.5px; white-space:nowrap;
}
.c2j-modes{display:inline-flex; gap:4px; padding:4px; border-radius:16px; background:var(--surface-2); border:1px solid var(--line)}
.c2j-modes button{
  appearance:none; border:0; background:transparent; cursor:pointer; font:inherit; font-weight:700; font-size:13.5px;
  color:var(--muted); padding:9px 16px; border-radius:12px; display:inline-flex; align-items:center; gap:7px;
  transition:background .16s, color .16s, box-shadow .16s;
}
.c2j-modes button:hover{color:var(--ink)}
.c2j-modes button.is-active{background:var(--brand-grad); color:#fff; box-shadow:var(--shadow-lg)}

/* Layout */
.c2j-layout{display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1.12fr); gap:20px; align-items:start}
.c2j-col-left{display:flex; flex-direction:column; gap:20px; min-width:0}
@media (max-width:1080px){.c2j-layout{grid-template-columns:minmax(0,1fr)}}

.c2j-panel{
  background:var(--surface); border:1px solid var(--line); border-radius:var(--r-lg);
  padding:20px; display:flex; flex-direction:column; gap:16px; min-width:0; box-shadow:var(--shadow-sm);
}
.c2j-panel-head{display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap}
.c2j-panel-title{display:flex; align-items:center; gap:10px; min-width:0}
.c2j-panel-title h3{font-size:16px; font-weight:800; letter-spacing:-.01em}
.c2j-dot{width:8px; height:8px; border-radius:50%; background:var(--brand-grad); box-shadow:0 0 0 4px var(--brand-soft)}
.c2j-toolbar{display:flex; gap:8px; flex-wrap:wrap}

/* Buttons */
.c2j-btn{
  appearance:none; border:1px solid transparent; border-radius:11px; padding:8px 14px; font:inherit;
  font-weight:700; font-size:13.5px; cursor:pointer; display:inline-flex; align-items:center; gap:8px; line-height:1.2;
  transition:background .15s, border-color .15s, box-shadow .15s, color .15s, transform .05s;
}
.c2j-btn:active:not(:disabled){transform:translateY(1px)}
.c2j-btn:disabled{opacity:.48; cursor:not-allowed}
.c2j-btn:focus-visible,
.c2j-input:focus-visible,
.c2j-textarea:focus-visible,
.c2j-format:focus-visible,
.c2j-tabs button:focus-visible,
.c2j-code:focus-visible,
.c2j-table-wrap:focus-visible,
.c2j-modes button:focus-visible{outline:none; box-shadow:0 0 0 3px var(--brand-ring)}
.c2j-btn-primary{background:var(--brand-grad); color:#fff; box-shadow:var(--shadow-lg)}
.c2j-btn-primary:hover:not(:disabled){filter:brightness(1.04)}
.c2j-btn-primary kbd{font:inherit; font-size:11px; font-weight:700; padding:2px 6px; border-radius:6px; background:rgba(255,255,255,.22)}
.c2j-btn-ghost{background:var(--surface); color:var(--ink-2); border-color:var(--line-2)}
.c2j-btn-ghost:hover:not(:disabled){border-color:var(--brand); color:var(--brand-2); background:var(--brand-soft)}

/* Input */
.c2j-drop{position:relative}
.c2j-textarea{
  width:100%; min-height:280px; resize:vertical; padding:15px; border-radius:14px; border:1.5px dashed var(--line-2);
  background:var(--sunken); color:var(--ink); font:13px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  white-space:pre; overflow:auto; transition:border-color .15s, background .15s;
}
.c2j-textarea:focus{border-style:solid; border-color:var(--brand); background:var(--surface)}
.c2j-drop.is-dragging .c2j-textarea{border-color:var(--brand); background:var(--brand-soft)}
.c2j-drop-overlay{
  position:absolute; inset:0; display:flex; align-items:center; justify-content:center; border-radius:14px;
  background:var(--brand-soft); color:var(--brand-2); font-weight:800; pointer-events:none;
}
.c2j-input-meta{display:flex; align-items:center; gap:10px; flex-wrap:wrap; font-size:12.5px; color:var(--muted)}
.c2j-input-foot{display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap}
.c2j-foot-actions{display:flex; align-items:center; gap:12px; flex-wrap:wrap}
.c2j-stale{font-size:12.5px; font-weight:700; color:var(--warn-fg); background:var(--warn-bg); border:1px solid var(--warn-line); padding:5px 10px; border-radius:999px}

/* Settings groups */
.c2j-group{display:flex; flex-direction:column; gap:12px; padding-top:16px; border-top:1px solid var(--line)}
.c2j-group:first-of-type{border-top:0; padding-top:0}
.c2j-group-head{display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap}
.c2j-group h4{font-size:13px; font-weight:800; letter-spacing:.06em; text-transform:uppercase; color:var(--ink-2)}
.c2j-fields{display:grid; grid-template-columns:repeat(auto-fit,minmax(168px,1fr)); gap:12px}
.c2j-field{display:flex; flex-direction:column; gap:6px; min-width:0}
.c2j-field>span{font-size:12.5px; font-weight:700; color:var(--muted)}
.c2j-input{
  width:100%; padding:9px 11px; border-radius:11px; border:1px solid var(--line-2); background:var(--surface);
  color:var(--ink); font:inherit; min-width:0; transition:border-color .15s, box-shadow .15s;
}
select.c2j-input{
  appearance:none; -webkit-appearance:none; padding-right:32px; cursor:pointer;
  background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%237a706a' stroke-width='2.6' stroke-linecap='round' stroke-linejoin='round'><path d='m6 9 6 6 6-6'/></svg>");
  background-repeat:no-repeat; background-position:right 11px center;
}
.c2j-input:focus{border-color:var(--brand)}
.c2j-input:disabled{opacity:.55; cursor:not-allowed}
.c2j-help{font-size:12.5px; color:var(--muted)}
.c2j-switch-grid{display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:10px 16px}

/* Toggle */
.c2j-switch{display:flex; align-items:center; gap:10px; cursor:pointer; color:var(--ink); font-size:13.5px}
.c2j-switch[aria-disabled="true"]{opacity:.5; cursor:not-allowed}
.c2j-switch input{
  appearance:none; -webkit-appearance:none; flex:none; width:38px; height:22px; border-radius:999px;
  background:var(--line-2); position:relative; margin:0; cursor:inherit; transition:background .2s;
}
.c2j-switch input::after{
  content:""; position:absolute; top:2px; left:2px; width:18px; height:18px; border-radius:50%;
  background:#fff; box-shadow:0 1px 2px rgba(0,0,0,.28); transition:transform .2s;
}
.c2j-switch input:checked{background:var(--brand-grad)}
.c2j-switch input:checked::after{transform:translateX(16px)}
.c2j-switch input:focus-visible{outline:none; box-shadow:0 0 0 3px var(--brand-ring)}
.c2j-switch input:disabled{cursor:not-allowed}

/* Format grid */
.c2j-formats{display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px}
.c2j-format{
  appearance:none; text-align:left; padding:9px 12px; border-radius:13px; cursor:pointer; font:inherit;
  border:1.5px solid var(--line); background:var(--surface); display:flex; flex-direction:column; gap:1px;
  transition:border-color .15s, background .15s, box-shadow .15s, transform .06s;
}
.c2j-format:hover{border-color:var(--line-2); transform:translateY(-1px)}
.c2j-format.is-active{
  border-color:transparent;
  background:linear-gradient(var(--surface),var(--surface)) padding-box, var(--brand-grad) border-box;
  box-shadow:0 10px 22px -16px rgba(230,74,20,.95);
}
.c2j-format-label{font-weight:800; font-size:13px; color:var(--ink)}
.c2j-format-hint{font-size:11.5px; color:var(--muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.c2j-format.is-active .c2j-format-label{color:var(--brand-2)}

/* Chips */
.c2j-chip{
  display:inline-flex; align-items:center; gap:6px; font-size:11.5px; font-weight:700; padding:3px 9px; border-radius:999px;
  background:var(--sunken); border:1px solid var(--line); color:var(--muted); white-space:nowrap;
}

/* Tabs */
.c2j-tabs{display:flex; gap:4px; border-bottom:1px solid var(--line); flex-wrap:wrap}
.c2j-tabs button{
  appearance:none; border:0; background:transparent; padding:10px 14px; margin-bottom:-1px; font:inherit; font-weight:700;
  color:var(--muted); cursor:pointer; border-bottom:2px solid transparent; display:inline-flex; align-items:center; gap:7px;
  border-radius:9px 9px 0 0; transition:color .15s, border-color .15s;
}
.c2j-tabs button:hover{color:var(--ink)}
.c2j-tabs button.is-active{color:var(--brand-2); border-bottom-color:var(--brand)}
.c2j-count{font-size:11.5px; font-weight:800; padding:1px 7px; border-radius:999px; background:var(--brand-soft); color:var(--brand-2)}

/* Stats */
.c2j-stats{display:grid; grid-template-columns:repeat(auto-fit,minmax(96px,1fr)); gap:8px}
.c2j-stat{padding:10px 12px; border-radius:13px; background:var(--surface-2); border:1px solid var(--line)}
.c2j-stat dt{font-size:10.5px; font-weight:800; letter-spacing:.08em; text-transform:uppercase; color:var(--muted)}
.c2j-stat dd{margin:2px 0 0; font-size:15px; font-weight:800; font-variant-numeric:tabular-nums; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}

/* Warnings & messages */
.c2j-warnings{
  display:flex; flex-direction:column; gap:7px; padding:12px 14px; border-radius:12px;
  background:var(--warn-bg); border:1px solid var(--warn-line); color:var(--warn-fg); font-size:13px;
}
.c2j-warnings li{padding-left:16px; position:relative}
.c2j-warnings li::before{content:""; position:absolute; left:2px; top:.62em; width:6px; height:6px; border-radius:50%; background:currentColor}
.c2j-msg{font-size:13px; padding:10px 13px; border-radius:11px}
.c2j-msg-error{background:var(--err-bg); color:var(--err-fg); border:1px solid var(--err-line)}
.c2j-msg-warn{background:var(--warn-bg); color:var(--warn-fg); border:1px solid var(--warn-line)}

/* Code output */
.c2j-body{display:flex; flex-direction:column; gap:12px; min-width:0}
.c2j-code-shell{border-radius:14px; overflow:hidden; border:1px solid #2a1f1b; background:var(--code-bg); box-shadow:var(--shadow-md)}
.c2j-codebar{
  display:flex; align-items:center; justify-content:space-between; gap:10px; padding:8px 14px;
  background:rgba(255,255,255,.04); border-bottom:1px solid rgba(255,255,255,.07);
  color:#bfb1aa; font-size:11.5px; font-weight:700; letter-spacing:.04em; text-transform:uppercase;
}
.c2j-code{
  margin:0; padding:16px; background:var(--code-bg); color:var(--code-fg);
  font:12.5px/1.65 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  max-height:560px; min-height:220px; overflow:auto; white-space:pre; tab-size:2;
}
.c2j-code-plain{color:#e8ddd7}
.c2j-k{color:#ffb089}
.c2j-s{color:#9ee0a8}
.c2j-d{color:#ffd36e}
.c2j-b{color:#ff8a5c; font-weight:700}
.c2j-n{color:#a79c95; font-style:italic}
.c2j-code::-webkit-scrollbar{width:10px; height:10px}
.c2j-code::-webkit-scrollbar-thumb{background:#3a2c26; border-radius:99px; border:2px solid var(--code-bg)}
.c2j-code::-webkit-scrollbar-track{background:transparent}

/* Table */
.c2j-table-wrap{overflow:auto; max-height:560px; border:1px solid var(--line); border-radius:14px}
.c2j-table{border-collapse:separate; border-spacing:0; width:100%; font-size:13px}
.c2j-table th{
  position:sticky; top:0; background:var(--surface-2); text-align:left; font-weight:800; padding:10px 12px;
  border-bottom:1px solid var(--line-2); white-space:nowrap; z-index:1;
}
.c2j-table td{
  padding:8px 12px; border-bottom:1px solid var(--line); max-width:280px; overflow:hidden;
  text-overflow:ellipsis; white-space:nowrap;
}
.c2j-table tbody tr:hover td{background:var(--brand-soft)}
.c2j-table .c2j-rownum{color:var(--muted); text-align:right; width:48px; font-variant-numeric:tabular-nums}
.c2j-table td.is-null{color:var(--muted); font-style:italic}
.c2j-table td.is-num{color:var(--brand-2); font-variant-numeric:tabular-nums; text-align:right}
.c2j-table td.is-bool{font-weight:800; color:var(--ok)}

/* Columns */
.c2j-col-actions{display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; color:var(--muted); font-size:13px}
.c2j-columns{display:flex; flex-direction:column; border:1px solid var(--line); border-radius:14px; overflow:hidden}
.c2j-columns li{
  display:grid; grid-template-columns:minmax(120px,1.2fr) minmax(0,1.4fr) auto 124px; gap:12px; align-items:center;
  padding:10px 13px; border-bottom:1px solid var(--line);
}
.c2j-columns li:last-child{border-bottom:0}
.c2j-columns li.is-off{opacity:.55}
.c2j-col-name span{font-weight:700; overflow-wrap:anywhere}
.c2j-col-sample{color:var(--muted); font-size:12.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.c2j-type{padding:6px 9px; font-size:13px; padding-right:30px}
@media (max-width:640px){
  .c2j-columns li{grid-template-columns:minmax(0,1fr) 112px}
  .c2j-col-sample,.c2j-columns li .c2j-chip{display:none}
  .c2j-formats{grid-template-columns:minmax(0,1fr)}
  .c2j-hero{padding:20px}
  .c2j-hero-side{align-items:flex-start}
}

/* Empty / error */
.c2j-empty,.c2j-error{display:flex; flex-direction:column; align-items:flex-start; gap:10px; padding:28px 24px; border-radius:14px}
.c2j-empty{background:var(--sunken); border:1.5px dashed var(--line-2)}
.c2j-empty strong,.c2j-error strong{font-size:15px; font-weight:800}
.c2j-empty span{color:var(--muted)}
.c2j-error{background:var(--err-bg); border:1px solid var(--err-line); color:var(--err-fg)}

/* Toast */
.c2j-toast{
  position:fixed; left:50%; bottom:26px; transform:translateX(-50%) translateY(8px);
  padding:11px 18px; border-radius:13px; background:#161010; color:#fff; font-weight:700; font-size:13.5px;
  box-shadow:0 18px 40px -14px rgba(0,0,0,.55); opacity:0; pointer-events:none;
  transition:opacity .2s, transform .2s; z-index:60; border-left:3px solid var(--brand);
}
.c2j-toast:not(:empty){opacity:1; transform:translateX(-50%) translateY(0)}

@media (prefers-reduced-motion:reduce){.c2j *{transition:none!important; animation:none!important}}
`;