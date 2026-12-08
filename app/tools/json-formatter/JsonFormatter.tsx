"use client";

import {
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import ToolShell from "../ToolShell";

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
/* -------------------------------------------------------------------------- */

type IndentOption = "2" | "4" | "8" | "tab";
type SortOrder = "off" | "asc" | "desc";
type ViewTab = "formatted" | "tree" | "query" | "convert" | "compare";
type ConvertTarget =
  | "csv"
  | "tsv"
  | "yaml"
  | "typescript"
  | "schema"
  | "xml"
  | "markdown"
  | "urlquery"
  | "jsonl"
  | "base64"
  | "string";
type Tone = "ok" | "error" | "info";
type Theme = "dark" | "light";

type ParseFailure = {
  message: string;
  line: number;
  column: number;
  offset: number;
  context: string;
};

type Analysis =
  | { kind: "empty" }
  | { kind: "error"; error: ParseFailure }
  | { kind: "ok"; value: unknown; unwrapped: boolean };

type PathToken =
  | { t: "key"; v: string }
  | { t: "idx"; v: number }
  | { t: "wild" }
  | { t: "slice"; start: number | null; end: number | null; step: number | null }
  | { t: "desc"; v: string }
  | { t: "filter"; key: string; op: string; value: unknown; hasValue: boolean };

type Stats = {
  nodes: number;
  keys: number;
  depth: number;
  objects: number;
  arrays: number;
  strings: number;
  numbers: number;
  booleans: number;
  nulls: number;
  chars: number;
};

type DiffEntry = {
  path: string;
  type: "added" | "removed" | "changed";
  a?: unknown;
  b?: unknown;
};

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const HIGHLIGHT_LIMIT = 250_000;
const GUTTER_LIMIT = 5_000;
const LINE_LIMIT = 4_000;
const DIFF_LIMIT = 600;
const TREE_FILTER_LIMIT = 20_000;

const SAMPLE = `{
  "company": "Northwind Labs",
  "founded": 2019,
  "active": true,
  "address": { "city": "Kolkata", "country": "IN", "geo": { "lat": 22.5726, "lng": 88.3639 } },
  "tags": ["api", "analytics", "open-source"],
  "employees": [
    { "id": 1, "name": "Ada", "role": "Engineer", "skills": ["go", "rust"], "manager": null },
    { "id": 2, "name": "Grace", "role": "Designer", "skills": ["figma"], "remote": true },
    { "id": 3, "name": "Linus", "role": "Engineer", "skills": [], "manager": 1 }
  ]
}`;

/* -------------------------------------------------------------------------- */
/*  Helpers: parsing and repair                                               */
/* -------------------------------------------------------------------------- */

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stripBom(src: string) {
  return src.charCodeAt(0) === 0xfeff ? src.slice(1) : src;
}

function describeError(error: unknown, source: string): ParseFailure {
  const raw = error instanceof Error ? error.message : "Invalid JSON.";
  let offset = -1;
  const pos = /position\s+(\d+)/i.exec(raw);
  const lc = /line\s+(\d+)\s+column\s+(\d+)/i.exec(raw);
  if (pos) offset = Number(pos[1]);
  else if (lc) {
    const lines = source.split("\n");
    const ln = Math.min(Math.max(Number(lc[1]), 1), Math.max(lines.length, 1));
    offset =
      lines.slice(0, ln - 1).reduce((sum, l) => sum + l.length + 1, 0) +
      Math.max(Number(lc[2]) - 1, 0);
  } else if (/end of (json|data|input)/i.test(raw)) offset = source.length;
  else if (/unexpected end/i.test(raw)) offset = source.length;

  const message = raw
    .replace(/\s*\(line \d+ column \d+\)/i, "")
    .replace(/\s*in JSON at position \d+/i, "")
    .replace(/\s*at position \d+/i, "")
    .replace(/\s*at line \d+ column \d+ of the JSON data/i, "")
    .replace(/\s*of the JSON data/i, "")
    .trim();

  if (offset < 0) return { message, line: 0, column: 0, offset: -1, context: "" };
  offset = Math.min(Math.max(offset, 0), source.length);
  const before = source.slice(0, offset);
  const line = before.split("\n").length;
  const column = offset - before.lastIndexOf("\n");
  const from = Math.max(0, offset - 28);
  const context = `${from > 0 ? "…" : ""}${source.slice(from, offset)}⟦${source.charAt(offset) || "end"}⟧${source
    .slice(offset + 1, offset + 28)
    .replace(/\s+/g, " ")}`;
  return { message, line, column, offset, context };
}

function parseJson(source: string): Analysis {
  const text = stripBom(source);
  if (!text.trim()) return { kind: "empty" };
  try {
    let value: unknown = JSON.parse(text);
    let unwrapped = false;
    if (typeof value === "string" && /^\s*[[{]/.test(value)) {
      try {
        value = JSON.parse(value);
        unwrapped = true;
      } catch {
        /* keep the original string */
      }
    }
    return { kind: "ok", value, unwrapped };
  } catch (error) {
    return { kind: "error", error: describeError(error, text) };
  }
}

function repairJson(src: string): string {
  const pairs: Record<string, string> = {
    '"': '"',
    "'": "'",
    "\u201C": "\u201D",
    "\u201D": "\u201D",
    "\u2018": "\u2019",
  };
  let out = "";
  let i = 0;
  const n = src.length;

  const skipTrivia = (from: number) => {
    let j = from;
    while (j < n) {
      const ch = src[j];
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
        j++;
        continue;
      }
      if (ch === "/" && src[j + 1] === "/") {
        while (j < n && src[j] !== "\n") j++;
        continue;
      }
      if (ch === "/" && src[j + 1] === "*") {
        const end = src.indexOf("*/", j + 2);
        j = end < 0 ? n : end + 2;
        continue;
      }
      if (ch === "#") {
        while (j < n && src[j] !== "\n") j++;
        continue;
      }
      break;
    }
    return j;
  };

  while (i < n) {
    const c = src[i];

    if (c === "/" && src[i + 1] === "/") {
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end < 0 ? n : end + 2;
      continue;
    }
    if (c === "#") {
      while (i < n && src[i] !== "\n") i++;
      continue;
    }

    if ((c === "N" || c === "I" || c === "-" || c === "+") && (i === 0 || !/[\w$]/.test(src[i - 1]))) {
      const special = /^[-+]?(?:Infinity|NaN)\b/.exec(src.slice(i, i + 12));
      if (special) {
        out += "null";
        i += special[0].length;
        continue;
      }
    }

    if (pairs[c]) {
      const closing = pairs[c];
      i++;
      let s = "";
      while (i < n) {
        const ch = src[i];
        if (ch === closing) {
          i++;
          break;
        }
        if (c !== '"' && ch === '"' && closing === "\u201D") {
          i++;
          break;
        }
        if (ch === "\\" && i + 1 < n) {
          const nx = src[i + 1];
          if (nx === "'") s += "'";
          else s += `\\${nx}`;
          i += 2;
          continue;
        }
        if (ch === '"') {
          s += '\\"';
          i++;
          continue;
        }
        if (ch === "\n") {
          s += "\\n";
          i++;
          continue;
        }
        if (ch === "\r") {
          i++;
          continue;
        }
        if (ch === "\t") {
          s += "\\t";
          i++;
          continue;
        }
        s += ch;
        i++;
      }
      out += `"${s}"`;
      continue;
    }

    if (/[-+.\d]/.test(c)) {
      const m = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i, i + 64));
      if (m) {
        let num = m[0];
        if (num.endsWith(".")) num = num.slice(0, -1);
        if (num.startsWith("+")) num = num.slice(1);
        if (num.startsWith(".")) num = `0${num}`;
        if (num.startsWith("-.")) num = `-0${num.slice(1)}`;
        out += num;
        i += m[0].length;
      } else {
        out += c;
        i++;
      }
      continue;
    }

    if (/[A-Za-z_$]/.test(c)) {
      const m = /^[A-Za-z_$][\w$-]*/.exec(src.slice(i, i + 200));
      const word = m ? m[0] : c;
      i += word.length;
      const j = skipTrivia(i);
      const isKey = src[j] === ":";
      if (isKey) out += JSON.stringify(word);
      else if (word === "True") out += "true";
      else if (word === "False") out += "false";
      else if (word === "None" || word === "undefined" || word === "NaN" || word === "Infinity") out += "null";
      else if (word === "true" || word === "false" || word === "null") out += word;
      else out += JSON.stringify(word);
      continue;
    }

    if (c === ",") {
      const j = skipTrivia(i + 1);
      if (src[j] === "}" || src[j] === "]") {
        i++;
      } else {
        out += c;
        i++;
      }
      continue;
    }

    out += c;
    i++;
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/*  Helpers: transforms                                                       */
/* -------------------------------------------------------------------------- */

function sortJson(value: unknown, order: SortOrder): unknown {
  if (order === "off") return value;
  if (Array.isArray(value)) return value.map((v) => sortJson(v, order));
  if (isPlainObject(value)) {
    const dir = order === "asc" ? 1 : -1;
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }) * dir)
        .map(([k, v]) => [k, sortJson(v, order)]),
    );
  }
  return value;
}

function sortArrays(value: unknown, on: boolean): unknown {
  if (!on) return value;
  if (Array.isArray(value)) {
    const mapped = value.map((v) => sortArrays(v, on));
    const allPrimitive = mapped.every((v) => v === null || typeof v !== "object");
    if (allPrimitive) {
      return [...mapped].sort((a, b) => {
        if (a === b) return 0;
        if (a === null) return 1;
        if (b === null) return -1;
        if (typeof a === "number" && typeof b === "number") return a - b;
        return String(a).localeCompare(String(b), undefined, { numeric: true });
      });
    }
    return mapped;
  }
  if (isPlainObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, sortArrays(v, on)]));
  }
  return value;
}

function dedupeArrays(value: unknown, on: boolean): unknown {
  if (!on) return value;
  if (Array.isArray(value)) {
    const mapped = value.map((v) => dedupeArrays(v, on));
    const seen = new Set<string>();
    const out: unknown[] = [];
    for (const v of mapped) {
      const key = JSON.stringify(v) ?? "null";
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(v);
    }
    return out;
  }
  if (isPlainObject(value)) {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, dedupeArrays(v, on)]));
  }
  return value;
}

function prune(value: unknown, nulls: boolean, empties: boolean): unknown {
  if (!nulls && !empties) return value;
  const keep = (v: unknown) => {
    if (nulls && v === null) return false;
    if (empties) {
      if (v === "") return false;
      if (Array.isArray(v) && v.length === 0) return false;
      if (isPlainObject(v) && Object.keys(v).length === 0) return false;
    }
    return true;
  };
  if (Array.isArray(value)) return value.map((v) => prune(v, nulls, empties)).filter(keep);
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .map(([k, v]) => [k, prune(v, nulls, empties)] as const)
        .filter(([, v]) => keep(v)),
    );
  }
  return value;
}

function flattenJson(value: unknown): unknown {
  if (!isPlainObject(value) && !Array.isArray(value)) return { value };
  const out: Record<string, unknown> = {};
  const walk = (node: unknown, prefix: string) => {
    if (Array.isArray(node)) {
      if (node.length === 0 && prefix) out[prefix] = [];
      else node.forEach((v, i) => walk(v, `${prefix}[${i}]`));
      return;
    }
    if (isPlainObject(node)) {
      const keys = Object.keys(node);
      if (keys.length === 0 && prefix) out[prefix] = {};
      else keys.forEach((k) => walk(node[k], prefix ? `${prefix}.${k}` : k));
      return;
    }
    if (prefix) out[prefix] = node;
  };
  walk(value, "");
  return out;
}

function serialize(value: unknown, indent: IndentOption, compact: boolean): string {
  const space = compact ? 0 : indent === "tab" ? "\t" : Number(indent);
  return JSON.stringify(value, null, space) ?? "";
}

function collectStats(root: unknown): Stats {
  const s: Stats = {
    nodes: 0,
    keys: 0,
    depth: 0,
    objects: 0,
    arrays: 0,
    strings: 0,
    numbers: 0,
    booleans: 0,
    nulls: 0,
    chars: 0,
  };
  const walk = (v: unknown, depth: number) => {
    s.nodes++;
    s.depth = Math.max(s.depth, depth);
    if (v === null) s.nulls++;
    else if (Array.isArray(v)) {
      s.arrays++;
      v.forEach((c) => walk(c, depth + 1));
    } else if (typeof v === "object") {
      s.objects++;
      const entries = Object.entries(v as Record<string, unknown>);
      s.keys += entries.length;
      entries.forEach(([, c]) => walk(c, depth + 1));
    } else if (typeof v === "string") {
      s.strings++;
      s.chars += v.length;
    } else if (typeof v === "number") s.numbers++;
    else if (typeof v === "boolean") s.booleans++;
  };
  walk(root, 0);
  return s;
}

function byteLength(text: string) {
  try {
    return new TextEncoder().encode(text).length;
  } catch {
    return text.length;
  }
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

/* -------------------------------------------------------------------------- */
/*  Helpers: JSON path                                                        */
/* -------------------------------------------------------------------------- */

function parseFilter(expr: string, fail: (msg: string) => never): PathToken {
  let body = expr.trim();
  if (body.startsWith("?")) body = body.slice(1).trim();
  if (body.startsWith("(") && body.endsWith(")")) body = body.slice(1, -1).trim();
  if (!body.startsWith("@")) fail("Filters must start with @, for example [?(@.price > 10)]");
  let rest = body.slice(1);
  const keyPath: string[] = [];
  for (;;) {
    const m1 = /^\.([A-Za-z_$][\w$-]*)/.exec(rest);
    if (m1) {
      keyPath.push(m1[1]);
      rest = rest.slice(m1[0].length);
      continue;
    }
    const m2 = /^\[['"]([^'"]+)['"]\]/.exec(rest);
    if (m2) {
      keyPath.push(m2[1]);
      rest = rest.slice(m2[0].length);
      continue;
    }
    break;
  }
  rest = rest.trim();
  const key = keyPath.join(".");
  if (!rest) return { t: "filter", key, op: "exists", value: null, hasValue: false };
  const opm = /^(==|!=|>=|<=|>|<)/.exec(rest);
  if (!opm) return fail("Unsupported filter operator. Use ==, !=, >, >=, < or <=");
  const op = opm[1];
  const raw = rest.slice(op.length).trim();
  let value: unknown;
  if (/^['"]/.test(raw)) {
    const q = raw[0];
    const end = raw.indexOf(q, 1);
    if (end < 0) fail("A quoted value inside the filter is not closed");
    value = raw.slice(1, end);
  } else if (/^-?\d+(\.\d+)?$/.test(raw)) value = Number(raw);
  else if (raw === "true") value = true;
  else if (raw === "false") value = false;
  else if (raw === "null") value = null;
  else fail("Filter values must be a quoted string, a number, true, false or null");
  return { t: "filter", key, op, value, hasValue: true };
}

function parsePath(path: string): PathToken[] {
  let s = path.trim();
  if (!s) throw new Error("Enter a path such as $.items[0].name");
  if (!s.startsWith("$")) s = s[0] === "." || s[0] === "[" ? `$${s}` : `$.${s}`;

  const tokens: PathToken[] = [];
  let i = 1;
  const fail = (msg: string): never => {
    throw new Error(`${msg} (character ${i + 1})`);
  };

  while (i < s.length) {
    const ch = s[i];

    if (ch === ".") {
      if (s[i + 1] === ".") {
        i += 2;
        if (s[i] === "*") {
          tokens.push({ t: "desc", v: "*" });
          i++;
          continue;
        }
        const m = /^[A-Za-z_$][\w$-]*/.exec(s.slice(i));
        if (!m) return fail('Expected a property name after ".."');
        tokens.push({ t: "desc", v: m[0] });
        i += m[0].length;
        continue;
      }
      i++;
      if (s[i] === "*") {
        tokens.push({ t: "wild" });
        i++;
        continue;
      }
      const m = /^[A-Za-z_$][\w$-]*/.exec(s.slice(i));
      if (!m) return fail('Expected a property name after "."');
      tokens.push({ t: "key", v: m[0] });
      i += m[0].length;
      continue;
    }

    if (ch === "[") {
      let j = i + 1;
      while (j < s.length && s[j] === " ") j++;

      if (s[j] === "'" || s[j] === '"') {
        const q = s[j];
        j++;
        let str = "";
        while (j < s.length && s[j] !== q) {
          if (s[j] === "\\" && j + 1 < s.length) {
            str += s[j + 1];
            j += 2;
          } else str += s[j++];
        }
        if (j >= s.length) fail("A quoted property name is not closed");
        j++;
        while (s[j] === " ") j++;
        if (s[j] !== "]") fail('Expected "]" after the quoted name');
        tokens.push({ t: "key", v: str });
        i = j + 1;
        continue;
      }

      if (s[j] === "?") {
        let depth = 0;
        let k = j;
        for (; k < s.length; k++) {
          if (s[k] === "[") depth++;
          else if (s[k] === "]") {
            depth--;
            if (depth === 0) break;
          }
        }
        if (k >= s.length) fail("This filter is not closed with ]");
        tokens.push(parseFilter(s.slice(j + 1, k), fail));
        i = k + 1;
        continue;
      }

      const close = s.indexOf("]", j);
      if (close < 0) fail("A bracket is not closed. Add a matching ]");
      const part = s.slice(j, close).trim();
      if (part === "*") tokens.push({ t: "wild" });
      else if (/^-?\d+$/.test(part)) tokens.push({ t: "idx", v: Number(part) });
      else if (/^-?\d*:-?\d*(?::-?\d*)?$/.test(part) && part.includes(":")) {
        const [a, b, c] = part.split(":");
        tokens.push({
          t: "slice",
          start: a === "" ? null : Number(a),
          end: b === "" || b === undefined ? null : Number(b),
          step: c === "" || c === undefined ? null : Number(c),
        });
      } else {
        fail('Use a number, *, a slice like [1:3], a filter like [?(@.id>1)] or a quoted name');
      }
      i = close + 1;
      continue;
    }

    fail(`Unexpected "${ch}"`);
  }
  return tokens;
}

function getRelative(node: unknown, key: string): unknown {
  if (!key) return node;
  let cur: unknown = node;
  for (const part of key.split(".")) {
    if (isPlainObject(cur)) cur = cur[part];
    else if (Array.isArray(cur) && /^-?\d+$/.test(part)) cur = cur[Number(part)];
    else return undefined;
  }
  return cur;
}

function looseEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null) return a === b;
  if (typeof a === "object" || typeof b === "object") {
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch {
      return false;
    }
  }
  return String(a) === String(b);
}

function compareValues(a: unknown, op: string, b: unknown): boolean {
  if (op === "==") return looseEqual(a, b);
  if (op === "!=") return !looseEqual(a, b);
  const na = typeof a === "number" ? a : Number(a);
  const nb = typeof b === "number" ? b : Number(b);
  if (!Number.isNaN(na) && !Number.isNaN(nb)) {
    if (op === ">") return na > nb;
    if (op === ">=") return na >= nb;
    if (op === "<") return na < nb;
    if (op === "<=") return na <= nb;
    return false;
  }
  const sa = String(a);
  const sb = String(b);
  if (op === ">") return sa > sb;
  if (op === ">=") return sa >= sb;
  if (op === "<") return sa < sb;
  if (op === "<=") return sa <= sb;
  return false;
}

function collectDescendants(node: unknown, key: string, out: unknown[]) {
  if (Array.isArray(node)) {
    node.forEach((child, i) => {
      if (key === "*" || String(i) === key) out.push(child);
      collectDescendants(child, key, out);
    });
    return;
  }
  if (isPlainObject(node)) {
    for (const [k, v] of Object.entries(node)) {
      if (key === "*" || k === key) out.push(v);
      collectDescendants(v, key, out);
    }
  }
}

function runPath(root: unknown, path: string): { matches: unknown[]; multi: boolean } {
  const tokens = parsePath(path);
  let nodes: unknown[] = [root];
  let multi = false;

  for (const tok of tokens) {
    const next: unknown[] = [];
    for (const n of nodes) {
      if (tok.t === "key") {
        if (isPlainObject(n) && Object.prototype.hasOwnProperty.call(n, tok.v)) next.push(n[tok.v]);
      } else if (tok.t === "idx") {
        if (Array.isArray(n)) {
          const ix = tok.v < 0 ? n.length + tok.v : tok.v;
          if (ix >= 0 && ix < n.length) next.push(n[ix]);
        }
      } else if (tok.t === "wild") {
        if (Array.isArray(n)) next.push(...n);
        else if (isPlainObject(n)) next.push(...Object.values(n));
      } else if (tok.t === "slice") {
        if (Array.isArray(n)) {
          const len = n.length;
          const step = tok.step ?? 1;
          if (step === 0) continue;
          const normalize = (v: number | null, fallback: number) => {
            if (v === null) return fallback;
            return v < 0 ? Math.max(len + v, 0) : Math.min(v, len);
          };
          const start = normalize(tok.start, step > 0 ? 0 : len - 1);
          const end = normalize(tok.end, step > 0 ? len : -1);
          if (step > 0) for (let k = start; k < end; k += step) next.push(n[k]);
          else for (let k = start; k > end; k += step) next.push(n[k]);
        }
      } else if (tok.t === "desc") {
        collectDescendants(n, tok.v, next);
      } else {
        const items = Array.isArray(n) ? n : isPlainObject(n) ? Object.values(n) : [];
        for (const item of items) {
          if (!tok.hasValue) {
            const v = getRelative(item, tok.key);
            if (v !== undefined && v !== null && v !== false) next.push(item);
          } else if (compareValues(getRelative(item, tok.key), tok.op, tok.value)) {
            next.push(item);
          }
        }
      }
    }
    if (tok.t === "wild" || tok.t === "desc" || tok.t === "slice" || tok.t === "filter") multi = true;
    nodes = next;
  }
  return { matches: nodes, multi };
}

function childPath(parent: string, key: string | number) {
  if (typeof key === "number") return `${parent}[${key}]`;
  if (/^[A-Za-z_$][\w$]*$/.test(key)) return `${parent}.${key}`;
  return `${parent}['${key.replace(/\\/g, "\\\\").replace(/'/g, "\\'")}']`;
}

/* -------------------------------------------------------------------------- */
/*  Helpers: converters                                                       */
/* -------------------------------------------------------------------------- */

function flatObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const walk = (o: Record<string, unknown>, prefix: string) => {
    for (const [k, v] of Object.entries(o)) {
      const key = prefix ? `${prefix}.${k}` : k;
      if (isPlainObject(v) && Object.keys(v).length > 0) walk(v, key);
      else out[key] = v;
    }
  };
  walk(obj, "");
  return out;
}

function toDelimited(value: unknown, sep: string): string {
  const rows = Array.isArray(value) ? value : [value];
  if (rows.length === 0) return "";
  const flat: Record<string, unknown>[] = rows.map((r) => (isPlainObject(r) ? flatObject(r) : { value: r }));
  const headers: string[] = [];
  const seen = new Set<string>();
  flat.forEach((r) =>
    Object.keys(r).forEach((k) => {
      if (!seen.has(k)) {
        seen.add(k);
        headers.push(k);
      }
    }),
  );
  const cell = (v: unknown) => {
    if (v === null || v === undefined) return "";
    const s = typeof v === "object" ? JSON.stringify(v) : String(v);
    const needsQuotes = s.includes(sep) || /["\n\r]/.test(s);
    return needsQuotes ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [headers.map(cell).join(sep), ...flat.map((r) => headers.map((h) => cell(r[h])).join(sep))].join(
    "\n",
  );
}

function yamlScalar(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "string") {
    const plain =
      /^[A-Za-z_][A-Za-z0-9_ ./-]*$/.test(v) &&
      v.trim() === v &&
      !/^(true|false|null|yes|no|on|off|y|n)$/i.test(v);
    return plain ? v : JSON.stringify(v);
  }
  return String(v);
}

function yamlKey(k: string) {
  return /^[A-Za-z_][A-Za-z0-9_-]*$/.test(k) ? k : JSON.stringify(k);
}

function isEmptyContainer(v: unknown) {
  return (Array.isArray(v) && v.length === 0) || (isPlainObject(v) && Object.keys(v).length === 0);
}

function toYaml(value: unknown, level = 0): string {
  const pad = "  ".repeat(level);
  if (Array.isArray(value)) {
    if (value.length === 0) return `${pad}[]`;
    return value
      .map((item) => {
        if (typeof item !== "object" || item === null) return `${pad}- ${yamlScalar(item)}`;
        if (isEmptyContainer(item)) return `${pad}- ${Array.isArray(item) ? "[]" : "{}"}`;
        return `${pad}-\n${toYaml(item, level + 1)}`;
      })
      .join("\n");
  }
  if (isPlainObject(value)) {
    const entries = Object.entries(value);
    if (entries.length === 0) return `${pad}{}`;
    return entries
      .map(([k, v]) => {
        if (typeof v !== "object" || v === null) return `${pad}${yamlKey(k)}: ${yamlScalar(v)}`;
        if (isEmptyContainer(v)) return `${pad}${yamlKey(k)}: ${Array.isArray(v) ? "[]" : "{}"}`;
        return `${pad}${yamlKey(k)}:\n${toYaml(v, level + 1)}`;
      })
      .join("\n");
  }
  return `${pad}${yamlScalar(value)}`;
}

function toTypeScript(root: unknown): string {
  const interfaces: string[] = [];
  const used = new Set<string>();
  const unique = (base: string) => {
    let name = base;
    let n = 2;
    while (used.has(name)) name = `${base}${n++}`;
    used.add(name);
    return name;
  };
  const pascal = (s: string) => {
    const p = s.replace(/[^A-Za-z0-9]+(.)?/g, (_m, c: string | undefined) => (c ? c.toUpperCase() : ""));
    const r = p.charAt(0).toUpperCase() + p.slice(1);
    if (!r) return "Item";
    return /^\d/.test(r) ? `T${r}` : r;
  };
  const safeKey = (k: string) => (/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k));

  const build = (values: unknown[], hint: string): string => {
    if (values.length === 0) return "unknown";
    const parts = new Set<string>();
    const arrays: unknown[][] = [];
    const objects: Record<string, unknown>[] = [];
    for (const v of values) {
      if (v === null) parts.add("null");
      else if (Array.isArray(v)) arrays.push(v);
      else if (typeof v === "object") objects.push(v as Record<string, unknown>);
      else parts.add(typeof v);
    }
    if (arrays.length) {
      const inner = build(arrays.flat(), hint);
      parts.add(inner.includes(" | ") ? `(${inner})[]` : `${inner}[]`);
    }
    if (objects.length) {
      const name = unique(pascal(hint));
      const keys = [...new Set(objects.flatMap((o) => Object.keys(o)))];
      const lines = keys.map((k) => {
        const present = objects.filter((o) => Object.prototype.hasOwnProperty.call(o, k));
        const type = build(
          present.map((o) => o[k]),
          k,
        );
        return `  ${safeKey(k)}${present.length < objects.length ? "?" : ""}: ${type};`;
      });
      interfaces.push(`interface ${name} ${lines.length ? `{\n${lines.join("\n")}\n}` : "{}"}`);
      parts.add(name);
    }
    return [...parts].join(" | ");
  };

  const result = build([root], Array.isArray(root) ? "Item" : "Root");
  const body = interfaces.join("\n\n");
  if (result === "Root" && body) return body;
  return `${body ? `${body}\n\n` : ""}type Root = ${result};`;
}

function schemaFor(values: unknown[], hint: string): Record<string, unknown> {
  const types = new Set<string>();
  const objects: Record<string, unknown>[] = [];
  const arrayItems: unknown[] = [];
  for (const v of values) {
    if (v === null) types.add("null");
    else if (Array.isArray(v)) {
      types.add("array");
      arrayItems.push(...v);
    } else if (typeof v === "object") {
      types.add("object");
      objects.push(v as Record<string, unknown>);
    } else if (typeof v === "number") types.add(Number.isInteger(v) ? "integer" : "number");
    else types.add(typeof v);
  }

  const schema: Record<string, unknown> = {};
  const typeList = [...types];
  if (typeList.length === 1) schema.type = typeList[0];
  else if (typeList.length > 1) schema.type = typeList;

  if (objects.length) {
    const keys = [...new Set(objects.flatMap((o) => Object.keys(o)))];
    const properties: Record<string, unknown> = {};
    const required: string[] = [];
    for (const k of keys) {
      const present = objects.filter((o) => Object.prototype.hasOwnProperty.call(o, k));
      properties[k] = schemaFor(
        present.map((o) => o[k]),
        k,
      );
      if (present.length === objects.length) required.push(k);
    }
    schema.properties = properties;
    if (required.length) schema.required = required;
  }

  if (types.has("array")) {
    schema.items = arrayItems.length ? schemaFor(arrayItems, `${hint}Item`) : {};
  }
  return schema;
}

function toSchema(root: unknown): string {
  const schema = {
    $schema: "http://json-schema.org/draft-07/schema#",
    title: "GeneratedSchema",
    ...schemaFor([root], "Root"),
  };
  return JSON.stringify(schema, null, 2);
}

function xmlEscape(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function xmlName(k: string, fallback: string) {
  const cleaned = k.replace(/[^\w.\-:]/g, "_");
  if (!cleaned) return fallback;
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `_${cleaned}`;
}

function toXml(value: unknown, rootName = "root"): string {
  const lines: string[] = ['<?xml version="1.0" encoding="UTF-8"?>'];
  const build = (v: unknown, name: string, level: number) => {
    const pad = "  ".repeat(level);
    if (Array.isArray(v)) {
      const itemName = /s$/.test(name) && name.length > 1 ? name.slice(0, -1) : "item";
      if (v.length === 0) {
        lines.push(`${pad}<${name}/>`);
        return;
      }
      lines.push(`${pad}<${name}>`);
      v.forEach((item) => build(item, itemName, level + 1));
      lines.push(`${pad}</${name}>`);
      return;
    }
    if (isPlainObject(v)) {
      const keys = Object.keys(v);
      if (keys.length === 0) {
        lines.push(`${pad}<${name}/>`);
        return;
      }
      lines.push(`${pad}<${name}>`);
      keys.forEach((k) => build(v[k], xmlName(k, "field"), level + 1));
      lines.push(`${pad}</${name}>`);
      return;
    }
    lines.push(`${pad}<${name}>${xmlEscape(v === null ? "" : String(v))}</${name}>`);
  };
  build(value, xmlName(rootName, "root"), 0);
  return lines.join("\n");
}

function toMarkdown(value: unknown): string {
  const rows = Array.isArray(value) ? value : [value];
  if (rows.length === 0) return "";
  const flat: Record<string, unknown>[] = rows.map((r) => (isPlainObject(r) ? flatObject(r) : { value: r }));
  const headers: string[] = [];
  const seen = new Set<string>();
  flat.forEach((r) =>
    Object.keys(r).forEach((k) => {
      if (!seen.has(k)) {
        seen.add(k);
        headers.push(k);
      }
    }),
  );
  const cell = (v: unknown) => {
    if (v === null || v === undefined) return "";
    if (typeof v === "object") return `\`${JSON.stringify(v).replace(/\|/g, "\\|")}\``;
    return String(v)
      .replace(/\|/g, "\\|")
      .replace(/\r?\n/g, " ");
  };
  const head = `| ${headers.map(cell).join(" | ")} |`;
  const divider = `| ${headers.map(() => "---").join(" | ")} |`;
  const body = flat.map((r) => `| ${headers.map((h) => cell(r[h])).join(" | ")} |`);
  return [head, divider, ...body].join("\n");
}

function toUrlQuery(value: unknown): string {
  const flat = isPlainObject(value) ? flatObject(value) : { value };
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(flat)) {
    if (v === null || v === undefined) continue;
    params.append(k, typeof v === "object" ? JSON.stringify(v) : String(v));
  }
  return params.toString();
}

function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const chunks: string[] = [];
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    chunks.push(String.fromCharCode(...Array.from(bytes.subarray(i, i + CHUNK))));
  }
  return btoa(chunks.join(""));
}

function fromBase64(text: string): string {
  const bin = atob(text.replace(/\s+/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function diffJson(a: unknown, b: unknown, path: string, out: DiffEntry[], limit = DIFF_LIMIT): void {
  if (out.length >= limit) return;
  if (a === b) return;
  const aObj = isPlainObject(a);
  const bObj = isPlainObject(b);
  const aArr = Array.isArray(a);
  const bArr = Array.isArray(b);

  if (aObj && bObj) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      if (out.length >= limit) return;
      const p = childPath(path, k);
      if (!Object.prototype.hasOwnProperty.call(a, k)) out.push({ path: p, type: "added", b: b[k] });
      else if (!Object.prototype.hasOwnProperty.call(b, k)) out.push({ path: p, type: "removed", a: a[k] });
      else diffJson(a[k], b[k], p, out, limit);
    }
    return;
  }
  if (aArr && bArr) {
    const max = Math.max(a.length, b.length);
    for (let i = 0; i < max; i++) {
      if (out.length >= limit) return;
      const p = `${path}[${i}]`;
      if (i >= a.length) out.push({ path: p, type: "added", b: b[i] });
      else if (i >= b.length) out.push({ path: p, type: "removed", a: a[i] });
      else diffJson(a[i], b[i], p, out, limit);
    }
    return;
  }
  out.push({ path, type: "changed", a, b });
}

/* -------------------------------------------------------------------------- */
/*  Helpers: UI                                                               */
/* -------------------------------------------------------------------------- */

function highlight(text: string): ReactNode {
  if (text.length > HIGHLIGHT_LIMIT) return text;
  const re =
    /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  const nodes: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(re)) {
    const idx = m.index ?? 0;
    if (idx > last) nodes.push(text.slice(last, idx));
    const tok = m[0];
    if (m[1] !== undefined) {
      if (m[2] !== undefined) nodes.push(<span key={n++} className="jx-k">{m[1]}</span>, m[2]);
      else nodes.push(<span key={n++} className="jx-s">{m[1]}</span>);
    } else if (tok === "true" || tok === "false") nodes.push(<span key={n++} className="jx-b">{tok}</span>);
    else if (tok === "null") nodes.push(<span key={n++} className="jx-z">{tok}</span>);
    else nodes.push(<span key={n++} className="jx-n">{tok}</span>);
    last = idx + tok.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function downloadText(filename: string, text: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function nodeHasMatch(name: string | number | null, value: unknown, q: string): boolean {
  const needle = q.toLowerCase();
  if (name !== null && String(name).toLowerCase().includes(needle)) return true;
  if (typeof value === "string" && value.toLowerCase().includes(needle)) return true;
  if (Array.isArray(value)) return value.some((v, i) => nodeHasMatch(i, v, q));
  if (isPlainObject(value)) return Object.entries(value).some(([k, v]) => nodeHasMatch(k, v, q));
  return false;
}

function CodeView({
  text,
  plainLabel,
  highlightLine,
  wrap,
}: {
  text: string;
  plainLabel?: string;
  highlightLine?: number;
  wrap?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => (text ? text.split("\n") : []), [text]);
  const perLine = lines.length > 0 && lines.length <= LINE_LIMIT;

  useEffect(() => {
    const box = ref.current;
    if (!box || !perLine || !highlightLine) return;
    const el = box.querySelector<HTMLElement>(`[data-line="${highlightLine}"]`);
    if (el) {
      box.scrollTop = Math.max(0, el.offsetTop - box.clientHeight / 2);
    }
  }, [highlightLine, perLine, text]);

  if (!perLine) {
    return (
      <div className="jx-code" ref={ref} aria-label={plainLabel}>
        <pre className="jx-pre" tabIndex={0}>
          <code>{highlight(text)}</code>
        </pre>
      </div>
    );
  }

  return (
    <div className={`jx-code ${wrap ? "is-wrap" : ""}`} ref={ref} aria-label={plainLabel}>
      <div className="jx-lines" tabIndex={0}>
        {lines.map((line, i) => (
          <div
            key={i}
            data-line={i + 1}
            className={`jx-line ${highlightLine === i + 1 ? "is-hit" : ""}`}
          >
            <span className="jx-ln" aria-hidden="true">
              {i + 1}
            </span>
            <span className="jx-lc">{highlight(line)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function TreeNode({
  name,
  value,
  path,
  depth,
  openDepth,
  filter,
  onPick,
  onCopy,
}: {
  name: string | number | null;
  value: unknown;
  path: string;
  depth: number;
  openDepth: number;
  filter: string;
  onPick: (path: string) => void;
  onCopy: (value: unknown) => void;
}) {
  const container = value !== null && typeof value === "object";
  const isArr = Array.isArray(value);
  const [open, setOpen] = useState(depth < openDepth);
  const [limit, setLimit] = useState(100);

  const selfMatch =
    filter !== "" &&
    ((name !== null && String(name).toLowerCase().includes(filter.toLowerCase())) ||
      (!container && String(value).toLowerCase().includes(filter.toLowerCase())));

  const visible = useMemo(() => {
    if (!filter) return true;
    return nodeHasMatch(name, value, filter);
  }, [filter, name, value]);

  const entries: Array<[string | number, unknown]> = !container
    ? []
    : isArr
      ? (value as unknown[]).map((v, i) => [i, v] as [number, unknown])
      : Object.entries(value as Record<string, unknown>);

  if (!visible) return null;

  const childFilter = selfMatch ? "" : filter;
  const effectiveOpen = open || (filter !== "" && depth < 8);

  let preview: ReactNode;
  if (container) {
    preview = (
      <span className="jx-tree-meta">{isArr ? `[ ${entries.length} ]` : `{ ${entries.length} }`}</span>
    );
  } else if (typeof value === "string") {
    const shown = value.length > 140 ? `${value.slice(0, 140)}…` : value;
    preview = (
      <span className="jx-s" title={value}>
        {JSON.stringify(shown)}
      </span>
    );
  } else if (typeof value === "number") preview = <span className="jx-n">{String(value)}</span>;
  else if (typeof value === "boolean") preview = <span className="jx-b">{String(value)}</span>;
  else preview = <span className="jx-z">null</span>;

  return (
    <div className="jx-node">
      <div className="jx-row">
        {container && entries.length > 0 ? (
          <button
            type="button"
            className="jx-twist"
            aria-expanded={effectiveOpen}
            aria-label={effectiveOpen ? "Collapse" : "Expand"}
            onClick={() => setOpen(!open)}
          >
            <svg
              viewBox="0 0 10 10"
              width="10"
              height="10"
              aria-hidden="true"
              style={{ transform: effectiveOpen ? "rotate(90deg)" : "none" }}
            >
              <path
                d="M3 1.5 7 5 3 8.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        ) : (
          <span className="jx-twist jx-twist-empty" />
        )}
        {name !== null && (
          <button type="button" className="jx-key" title={`Copy path ${path}`} onClick={() => onPick(path)}>
            {typeof name === "number" ? name : JSON.stringify(name)}
          </button>
        )}
        {name !== null && <span className="jx-colon">:</span>}
        {preview}
        <span className="jx-node-actions">
          <button type="button" className="jx-mini" onClick={() => onPick(path)} title="Copy path">
            path
          </button>
          <button type="button" className="jx-mini" onClick={() => onCopy(value)} title="Copy value">
            copy
          </button>
        </span>
      </div>
      {container && effectiveOpen && entries.length > 0 && (
        <div className="jx-children">
          {entries.slice(0, limit).map(([k, v]) => (
            <TreeNode
              key={String(k)}
              name={k}
              value={v}
              path={childPath(path, k)}
              depth={depth + 1}
              openDepth={openDepth}
              filter={childFilter}
              onPick={onPick}
              onCopy={onCopy}
            />
          ))}
          {entries.length > limit && (
            <button type="button" className="jx-more" onClick={() => setLimit(limit + 200)}>
              Show {Math.min(200, entries.length - limit)} more of {entries.length - limit} remaining
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Convert registry                                                          */
/* -------------------------------------------------------------------------- */

const CONVERT_TARGETS: Array<[ConvertTarget, string]> = [
  ["csv", "CSV"],
  ["tsv", "TSV"],
  ["yaml", "YAML"],
  ["typescript", "TypeScript"],
  ["schema", "JSON Schema"],
  ["xml", "XML"],
  ["markdown", "Markdown table"],
  ["urlquery", "URL query"],
  ["jsonl", "JSON Lines"],
  ["base64", "Base64"],
  ["string", "Escaped string"],
];

const CONVERT_FILES: Record<ConvertTarget, [string, string]> = {
  csv: ["data.csv", "text/csv"],
  tsv: ["data.tsv", "text/tab-separated-values"],
  yaml: ["data.yaml", "text/yaml"],
  typescript: ["types.ts", "text/plain"],
  schema: ["schema.json", "application/json"],
  xml: ["data.xml", "application/xml"],
  markdown: ["table.md", "text/markdown"],
  urlquery: ["query.txt", "text/plain"],
  jsonl: ["data.jsonl", "application/x-ndjson"],
  base64: ["data.base64.txt", "text/plain"],
  string: ["escaped.txt", "text/plain"],
};

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export default function JsonFormatter() {
  const [input, setInput] = useState("");
  const [indent, setIndent] = useState<IndentOption>("2");
  const [compact, setCompact] = useState(false);
  const [sortOrder, setSortOrder] = useState<SortOrder>("off");
  const [sortArr, setSortArr] = useState(false);
  const [dedupe, setDedupe] = useState(false);
  const [stripNulls, setStripNulls] = useState(false);
  const [stripEmpty, setStripEmpty] = useState(false);
  const [flatten, setFlatten] = useState(false);
  const [tab, setTab] = useState<ViewTab>("formatted");
  const [target, setTarget] = useState<ConvertTarget>("csv");
  const [queryPath, setQueryPath] = useState("");
  const [treeDepth, setTreeDepth] = useState(2);
  const [treeKey, setTreeKey] = useState(0);
  const [treeFilter, setTreeFilter] = useState("");
  const [find, setFind] = useState("");
  const [findIndex, setFindIndex] = useState(0);
  const [wrapLines, setWrapLines] = useState(false);
  const [compareText, setCompareText] = useState("");
  const [fileName, setFileName] = useState("");
  const [dragging, setDragging] = useState(false);
  const [theme, setTheme] = useState<Theme>("dark");
  const [toast, setToast] = useState<{ text: string; tone: Tone } | null>(null);
  const [caret, setCaret] = useState({ line: 1, col: 1 });

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const historyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const historyRef = useRef<{ stack: string[]; index: number }>({ stack: [""], index: 0 });
  const inputRef = useRef("");
  inputRef.current = input;

  /* ----------------------------- analysis ------------------------------ */

  const deferred = useDeferredValue(input);
  const analysis = useMemo(() => parseJson(deferred), [deferred]);
  const deferredCompare = useDeferredValue(compareText);
  const compareAnalysis = useMemo(() => parseJson(deferredCompare), [deferredCompare]);
  const pending = deferred !== input;

  const processed = useMemo(() => {
    if (analysis.kind !== "ok") return undefined;
    let value: unknown = analysis.value;
    if (flatten) value = flattenJson(value);
    value = prune(value, stripNulls, stripEmpty);
    value = sortArrays(value, sortArr);
    value = dedupeArrays(value, dedupe);
    value = sortJson(value, sortOrder);
    return value;
  }, [analysis, flatten, stripNulls, stripEmpty, sortArr, dedupe, sortOrder]);

  const output = useMemo(
    () => (analysis.kind === "ok" && processed !== undefined ? serialize(processed, indent, compact) : ""),
    [analysis, processed, indent, compact],
  );

  const stats = useMemo(() => (processed !== undefined ? collectStats(processed) : null), [processed]);
  const inputBytes = useMemo(() => byteLength(deferred), [deferred]);
  const outputBytes = useMemo(() => byteLength(output), [output]);

  const bigNumberWarning = useMemo(
    () => /[:[,]\s*-?\d{17,}(?=\s*[,\]}\n]|$)/.test(deferred),
    [deferred],
  );

  /* ------------------------------ query -------------------------------- */

  const query = useMemo(() => {
    if (processed === undefined || !queryPath.trim()) return null;
    try {
      const { matches, multi } = runPath(processed, queryPath);
      if (matches.length === 0) return { error: `Nothing matches ${queryPath.trim()}.`, text: "", count: 0 };
      const result = multi ? matches : matches[0];
      return { error: "", text: serialize(result, indent, compact), count: matches.length };
    } catch (e) {
      return {
        error: e instanceof Error ? e.message : "This path could not be read.",
        text: "",
        count: 0,
      };
    }
  }, [processed, queryPath, indent, compact]);

  /* ----------------------------- convert ------------------------------- */

  const converted = useMemo(() => {
    if (analysis.kind !== "ok" || processed === undefined) return { text: "", note: "" };
    try {
      if (target === "csv")
        return {
          text: toDelimited(processed, ","),
          note: "Nested objects become dot-separated columns. Arrays stay as JSON text.",
        };
      if (target === "tsv")
        return { text: toDelimited(processed, "\t"), note: "Tab separated values, ready for spreadsheets." };
      if (target === "yaml")
        return { text: toYaml(processed), note: "Strings that could be misread are quoted for you." };
      if (target === "typescript")
        return { text: toTypeScript(processed), note: "Keys missing from some objects are marked optional." };
      if (target === "schema")
        return { text: toSchema(processed), note: "Draft-07 schema inferred from the current data." };
      if (target === "xml")
        return { text: toXml(processed), note: "Arrays repeat the singular tag name for each item." };
      if (target === "markdown")
        return { text: toMarkdown(processed), note: "A GitHub-flavoured Markdown table." };
      if (target === "urlquery")
        return { text: toUrlQuery(processed), note: "Flattened key/value pairs, URL-encoded." };
      if (target === "jsonl")
        return {
          text: Array.isArray(processed)
            ? processed.map((v) => JSON.stringify(v)).join("\n")
            : JSON.stringify(processed),
          note: "One JSON document per line.",
        };
      if (target === "base64")
        return {
          text: toBase64(serialize(processed, indent, true)),
          note: "Base64 of the minified JSON, UTF-8 safe.",
        };
      return {
        text: JSON.stringify(serialize(processed, indent, true)),
        note: "A JSON string literal holding the minified JSON.",
      };
    } catch (e) {
      return { text: "", note: e instanceof Error ? e.message : "Conversion failed." };
    }
  }, [target, analysis, processed, indent]);

  /* ------------------------------ diff --------------------------------- */

  const diff = useMemo(() => {
    if (processed === undefined || compareAnalysis.kind !== "ok") return null;
    const entries: DiffEntry[] = [];
    diffJson(processed, compareAnalysis.value, "$", entries);
    return { entries, truncated: entries.length >= DIFF_LIMIT };
  }, [processed, compareAnalysis]);

  /* ----------------------------- find ---------------------------------- */

  const findMatches = useMemo(() => {
    if (!find.trim() || !output) return [];
    const needle = find.toLowerCase();
    const lines = output.toLowerCase().split("\n");
    const hits: number[] = [];
    lines.forEach((line, i) => {
      if (line.includes(needle)) hits.push(i + 1);
    });
    return hits;
  }, [find, output]);

  useEffect(() => {
    setFindIndex(0);
  }, [find, output]);

  const findLine =
    findMatches.length > 0 ? findMatches[Math.min(findIndex, findMatches.length - 1)] : undefined;

  const errorLine = analysis.kind === "error" ? analysis.error.line : 0;
  const lineCount = useMemo(() => (input ? input.split("\n").length : 0), [input]);
  const showGutter = lineCount > 0 && lineCount <= GUTTER_LIMIT;

  /* ---------------------------- feedback ------------------------------- */

  const flash = (text: string, tone: Tone = "ok") => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ text, tone });
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  };

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      if (historyTimer.current) clearTimeout(historyTimer.current);
    },
    [],
  );

  const copy = async (text: string, label: string) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("clipboard unavailable");
      await navigator.clipboard.writeText(text);
      flash(`${label} copied.`);
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        flash(ok ? `${label} copied.` : "Copy failed. Select the text and copy manually.", ok ? "ok" : "error");
      } catch {
        flash("Copy failed. Select the text and copy manually.", "error");
      }
    }
  };

  /* --------------------------- history --------------------------------- */

  const commitHistory = (value: string) => {
    const h = historyRef.current;
    if (h.stack[h.index] === value) return;
    h.stack = h.stack.slice(0, h.index + 1);
    h.stack.push(value);
    if (h.stack.length > 80) h.stack.shift();
    h.index = h.stack.length - 1;
  };

  const flushHistory = () => {
    if (historyTimer.current) {
      clearTimeout(historyTimer.current);
      historyTimer.current = null;
    }
    commitHistory(inputRef.current);
  };

  const scheduleHistory = (value: string) => {
    if (historyTimer.current) clearTimeout(historyTimer.current);
    historyTimer.current = setTimeout(() => {
      historyTimer.current = null;
      commitHistory(value);
    }, 400);
  };

  const replaceInput = (value: string) => {
    flushHistory();
    setInput(value);
    commitHistory(value);
  };

  const undo = () => {
    flushHistory();
    const h = historyRef.current;
    if (h.index > 0) {
      h.index--;
      setInput(h.stack[h.index]);
      flash("Undo", "info");
    }
  };

  const redo = () => {
    flushHistory();
    const h = historyRef.current;
    if (h.index < h.stack.length - 1) {
      h.index++;
      setInput(h.stack[h.index]);
      flash("Redo", "info");
    }
  };

  /* --------------------------- persistence ----------------------------- */

  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem("jx-theme");
      if (savedTheme === "light" || savedTheme === "dark") {
        setTheme(savedTheme);
      } else if (window.matchMedia?.("(prefers-color-scheme: light)").matches) {
        setTheme("light");
      }
    } catch {
      /* ignore */
    }
    try {
      const raw = localStorage.getItem("jx-state");
      if (!raw) return;
      const s = JSON.parse(raw) as Record<string, unknown>;
      if (typeof s.input === "string" && s.input) {
        setInput(s.input);
        historyRef.current = { stack: [s.input], index: 0 };
      }
      if (s.indent === "2" || s.indent === "4" || s.indent === "8" || s.indent === "tab") setIndent(s.indent);
      if (typeof s.compact === "boolean") setCompact(s.compact);
      if (s.sortOrder === "off" || s.sortOrder === "asc" || s.sortOrder === "desc") setSortOrder(s.sortOrder);
      if (typeof s.stripNulls === "boolean") setStripNulls(s.stripNulls);
      if (typeof s.stripEmpty === "boolean") setStripEmpty(s.stripEmpty);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(
          "jx-state",
          JSON.stringify({
            input: input.length < 120_000 ? input : "",
            indent,
            compact,
            sortOrder,
            stripNulls,
            stripEmpty,
          }),
        );
      } catch {
        /* storage full or blocked */
      }
    }, 600);
    return () => clearTimeout(t);
  }, [input, indent, compact, sortOrder, stripNulls, stripEmpty]);

  const toggleTheme = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      localStorage.setItem("jx-theme", next);
    } catch {
      /* ignore */
    }
  };

  /* ----------------------------- actions ------------------------------- */

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      flash(`${file.name} is ${formatBytes(file.size)}. The limit is 25 MB.`, "error");
      return;
    }
    try {
      const text = await file.text();
      replaceInput(stripBom(text));
      setFileName(file.name);
      flash(`Loaded ${file.name}.`);
    } catch {
      flash("This file could not be read.", "error");
    }
  };

  const onFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    void loadFile(e.target.files?.[0]);
    e.target.value = "";
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    void loadFile(e.dataTransfer.files?.[0]);
  };

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) {
        flash("The clipboard is empty.", "info");
        return;
      }
      replaceInput(text);
      setFileName("");
    } catch {
      flash("Clipboard access was denied. Paste with Ctrl+V or Cmd+V.", "error");
    }
  };

  const autoFix = () => {
    const repairedSource = repairJson(input);
    try {
      const repaired = JSON.parse(repairedSource);
      replaceInput(serialize(repaired, indent, compact));
      flash("Fixed the common syntax problems.");
    } catch (e) {
      const info = describeError(e, repairedSource);
      flash(`Auto-fix could not finish: ${info.message}`, "error");
    }
  };

  const decodeBase64Input = () => {
    try {
      const text = fromBase64(input.trim());
      replaceInput(text);
      flash("Base64 decoded.");
    } catch {
      flash("This does not look like valid Base64.", "error");
    }
  };

  const goToError = (error: ParseFailure) => {
    const el = textareaRef.current;
    if (!el || error.offset < 0) return;
    el.focus();
    el.setSelectionRange(error.offset, Math.min(error.offset + 1, el.value.length));
    setCaret({ line: error.line, col: error.column });
  };

  const updateCaret = () => {
    const el = textareaRef.current;
    if (!el) return;
    const pos = el.selectionStart ?? 0;
    const before = el.value.slice(0, pos);
    setCaret({ line: before.split("\n").length, col: pos - before.lastIndexOf("\n") });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const mod = e.metaKey || e.ctrlKey;
    if (mod && e.key === "Enter") {
      e.preventDefault();
      if (output) replaceInput(output);
      flash("Editor now holds the formatted result.");
      return;
    }
    if (mod && (e.key === "z" || e.key === "Z")) {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if (mod && (e.key === "y" || e.key === "Y")) {
      e.preventDefault();
      redo();
      return;
    }
    if (e.key === "Tab" && !e.shiftKey && !mod) {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart ?? 0;
      const end = el.selectionEnd ?? 0;
      const unit = indent === "tab" ? "\t" : " ".repeat(Number(indent));
      const next = `${el.value.slice(0, start)}${unit}${el.value.slice(end)}`;
      setInput(next);
      scheduleHistory(next);
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = start + unit.length;
      });
    }
  };

  const syncGutter = () => {
    const ta = textareaRef.current;
    const inner = gutterRef.current;
    if (!ta || !inner) return;
    inner.style.transform = `translateY(${-ta.scrollTop}px)`;
  };

  const pickTreePath = (path: string) => {
    setQueryPath(path);
    void copy(path, "Path");
  };

  const copyValue = (value: unknown) => {
    const text = typeof value === "string" ? value : JSON.stringify(value, null, 2) ?? "null";
    void copy(text, "Value");
  };

  const reset = () => {
    replaceInput("");
    setIndent("2");
    setCompact(false);
    setSortOrder("off");
    setSortArr(false);
    setDedupe(false);
    setStripNulls(false);
    setStripEmpty(false);
    setFlatten(false);
    setTab("formatted");
    setTarget("csv");
    setQueryPath("");
    setTreeDepth(2);
    setTreeFilter("");
    setFind("");
    setCompareText("");
    setTreeKey((k) => k + 1);
    setFileName("");
    setToast(null);
    try {
      localStorage.removeItem("jx-state");
    } catch {
      /* ignore */
    }
  };

  /* ------------------------------ derived ------------------------------ */

  const statusPill =
    analysis.kind === "ok" ? (
      <span className="jx-pill jx-pill-ok">Valid JSON</span>
    ) : analysis.kind === "error" ? (
      <span className="jx-pill jx-pill-bad">Invalid JSON</span>
    ) : (
      <span className="jx-pill">{pending ? "Parsing…" : "Waiting for input"}</span>
    );

  const tabs: Array<[ViewTab, string]> = [
    ["formatted", "Formatted"],
    ["tree", "Tree"],
    ["query", "Query"],
    ["convert", "Convert"],
    ["compare", "Compare"],
  ];

  const saving =
    inputBytes > 0 && outputBytes > 0 ? Math.round((1 - outputBytes / inputBytes) * 100) : 0;

  const treeFilterEnabled = treeFilter.trim().length > 0 && (stats?.nodes ?? 0) <= TREE_FILTER_LIMIT;

  const gutterLines = useMemo(
    () => (showGutter ? Array.from({ length: lineCount }, (_, i) => i + 1) : []),
    [showGutter, lineCount],
  );

  const looksLikeCsv = /^[^\n{]+\n[^\n]*[,;\t][^\n]*/.test(deferred.trim()) && analysis.kind === "error";
  const looksLikeBase64 = /^[A-Za-z0-9+/=\s]{24,}$/.test(deferred.trim()) && analysis.kind === "error";

  return (
    <ToolShell title="JSON Formatter" wide onReset={reset}>
      <style>{STYLES}</style>
      <div className="jx-root" data-theme={theme}>
        <div className="jx-hero">
          <div className="jx-hero-main">
            <h2>Format, validate, explore and convert JSON</h2>
            <p>
              Precise error locations, one-click repair, a navigable tree, JSONPath queries, schema and type
              generation, diffing and eleven export formats — all offline in your browser.
            </p>
          </div>
          <div className="jx-hero-actions">
            <span className="jx-badge">
              <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path
                  d="M8 1.5 2.5 3.8v3.9c0 3.2 2.2 5.6 5.5 6.8 3.3-1.2 5.5-3.6 5.5-6.8V3.8L8 1.5Z"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinejoin="round"
                />
                <path
                  d="m5.6 8 1.7 1.7L10.6 6.4"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              100% local
            </span>
            <button
              type="button"
              className="jx-icon-btn"
              onClick={toggleTheme}
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
              title="Toggle theme"
            >
              {theme === "dark" ? (
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <circle cx="12" cy="12" r="4.2" fill="currentColor" />
                  <g stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4 17 7M7 17l-1.6 1.6" />
                  </g>
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
                  <path
                    d="M20 14.2A8.2 8.2 0 0 1 9.8 4 8.4 8.4 0 1 0 20 14.2Z"
                    fill="currentColor"
                  />
                </svg>
              )}
            </button>
          </div>
        </div>

        <div className="jx-grid">
          {/* ------------------------------ Editor ------------------------------ */}
          <section className="jx-card" aria-label="JSON input">
            <div className="jx-card-head">
              <h3>
                Input {fileName && <span className="jx-file">{fileName}</span>}
              </h3>
              {statusPill}
            </div>

            <div className="jx-toolbar">
              <button type="button" className="jx-btn" onClick={() => fileRef.current?.click()}>
                Open file
              </button>
              <button type="button" className="jx-btn" onClick={() => void pasteFromClipboard()}>
                Paste
              </button>
              <button
                type="button"
                className="jx-btn"
                onClick={() => {
                  replaceInput(SAMPLE);
                  setFileName("");
                }}
              >
                Sample
              </button>
              <button type="button" className="jx-btn" onClick={undo} disabled={historyRef.current.index <= 0}>
                Undo
              </button>
              <button type="button" className="jx-btn" onClick={redo}>
                Redo
              </button>
              <button
                type="button"
                className="jx-btn jx-btn-danger"
                disabled={!input}
                onClick={() => {
                  replaceInput("");
                  setFileName("");
                }}
              >
                Clear
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,.txt,.geojson,.jsonc,.jsonl,.ndjson,application/json,text/plain"
                hidden
                onChange={onFileInput}
              />
            </div>

            <div
              className={`jx-editor ${dragging ? "is-over" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
            >
              {showGutter && (
                <div className="jx-gutter" aria-hidden="true">
                  <div className="jx-gutter-inner" ref={gutterRef}>
                    {gutterLines.map((n) => (
                      <div key={n} className={`jx-gutter-line ${n === errorLine ? "is-err" : ""}`}>
                        {n}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <textarea
                ref={textareaRef}
                className={`jx-textarea ${showGutter ? "has-gutter" : ""}`}
                value={input}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                aria-label="JSON source"
                onChange={(e) => {
                  const v = e.target.value;
                  setInput(v);
                  scheduleHistory(v);
                }}
                onScroll={syncGutter}
                onKeyDown={onKeyDown}
                onKeyUp={updateCaret}
                onClick={updateCaret}
                onSelect={updateCaret}
                style={{ height: "250px" }}
                placeholder={'Paste JSON here, or drop a .json file.\n\n{"name":"Ada","active":true}'}
              />
              {dragging && <div className="jx-drop-hint">Drop to load this file</div>}
            </div>

            <div className="jx-editor-foot">
              <span>
                Ln {caret.line}, Col {caret.col}
              </span>
              <span>{lineCount.toLocaleString()} lines</span>
              <span>{input.length.toLocaleString()} chars</span>
              <span>{formatBytes(inputBytes)}</span>
              <span className="jx-meta-hint">
                <kbd className="jx-kbd">Ctrl</kbd>+<kbd className="jx-kbd">Enter</kbd> apply
              </span>
            </div>

            {analysis.kind === "error" && (
              <div className="jx-alert jx-alert-bad" role="alert">
                <strong>{analysis.error.message || "This is not valid JSON."}</strong>
                {analysis.error.offset >= 0 && (
                  <span className="jx-alert-loc">
                    Line {analysis.error.line}, column {analysis.error.column}
                  </span>
                )}
                {analysis.error.context && <code className="jx-alert-ctx">{analysis.error.context}</code>}
                <div className="jx-alert-actions">
                  {analysis.error.offset >= 0 && (
                    <button type="button" className="jx-btn jx-btn-sm" onClick={() => goToError(analysis.error)}>
                      Go to error
                    </button>
                  )}
                  <button type="button" className="jx-btn jx-btn-sm jx-btn-primary" onClick={autoFix}>
                    Auto-fix
                  </button>
                  {looksLikeBase64 && (
                    <button type="button" className="jx-btn jx-btn-sm" onClick={decodeBase64Input}>
                      Decode Base64
                    </button>
                  )}
                </div>
                <small>
                  Auto-fix removes comments and trailing commas, converts single or curly quotes, quotes bare
                  keys, and replaces True, False, None, NaN and Infinity.
                  {looksLikeCsv && " This also looks like CSV — paste it into a converter or wrap it as an array."}
                </small>
              </div>
            )}
            {analysis.kind === "ok" && analysis.unwrapped && (
              <div className="jx-alert jx-alert-info" role="status">
                This input was a JSON string that contained JSON. It has been unwrapped for you.
              </div>
            )}
            {bigNumberWarning && analysis.kind === "ok" && (
              <div className="jx-alert jx-alert-warn" role="status">
                Numbers with more than 16 digits lose precision in JavaScript. Keep them as strings if every
                digit matters.
              </div>
            )}

            <fieldset className="jx-options">
              <legend>Transform</legend>

              <div className="jx-opt">
                <span className="jx-opt-label">Indent</span>
                <div className="jx-seg" role="radiogroup" aria-label="Indent size">
                  {(["2", "4", "8", "tab"] as IndentOption[]).map((o) => (
                    <button
                      key={o}
                      type="button"
                      role="radio"
                      aria-checked={indent === o}
                      className={indent === o ? "is-on" : ""}
                      disabled={compact}
                      onClick={() => setIndent(o)}
                    >
                      {o === "tab" ? "Tab" : o}
                    </button>
                  ))}
                </div>
              </div>

              <div className="jx-opt">
                <span className="jx-opt-label">Sort keys</span>
                <div className="jx-seg" role="radiogroup" aria-label="Sort keys">
                  {(
                    [
                      ["off", "Off"],
                      ["asc", "A → Z"],
                      ["desc", "Z → A"],
                    ] as Array<[SortOrder, string]>
                  ).map(([o, label]) => (
                    <button
                      key={o}
                      type="button"
                      role="radio"
                      aria-checked={sortOrder === o}
                      className={sortOrder === o ? "is-on" : ""}
                      onClick={() => setSortOrder(o)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="jx-switches">
                <label className="jx-switch">
                  <input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} />
                  <span className="track" />
                  Minify output
                </label>
                <label className="jx-switch">
                  <input type="checkbox" checked={sortArr} onChange={(e) => setSortArr(e.target.checked)} />
                  <span className="track" />
                  Sort arrays
                </label>
                <label className="jx-switch">
                  <input type="checkbox" checked={dedupe} onChange={(e) => setDedupe(e.target.checked)} />
                  <span className="track" />
                  Dedupe arrays
                </label>
                <label className="jx-switch">
                  <input type="checkbox" checked={stripNulls} onChange={(e) => setStripNulls(e.target.checked)} />
                  <span className="track" />
                  Remove nulls
                </label>
                <label className="jx-switch">
                  <input type="checkbox" checked={stripEmpty} onChange={(e) => setStripEmpty(e.target.checked)} />
                  <span className="track" />
                  Remove empty values
                </label>
                <label className="jx-switch">
                  <input type="checkbox" checked={flatten} onChange={(e) => setFlatten(e.target.checked)} />
                  <span className="track" />
                  Flatten keys
                </label>
              </div>
            </fieldset>
          </section>

          {/* ------------------------------ Result ------------------------------ */}
          <section className="jx-card" aria-label="Result">
            <div className="jx-card-head">
              <div className="jx-tabs" role="tablist" aria-label="Result views">
                {tabs.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    id={`jx-tab-${id}`}
                    aria-selected={tab === id}
                    aria-controls={`jx-panel-${id}`}
                    className={tab === id ? "is-on" : ""}
                    onClick={() => setTab(id)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {analysis.kind !== "ok" || processed === undefined ? (
              <div className="jx-empty">
                <strong>
                  {analysis.kind === "error" ? "Fix the error to see results" : "Your result will appear here"}
                </strong>
                <p>
                  {analysis.kind === "error"
                    ? "The input on the left is not valid JSON yet. Try Auto-fix, or jump to the error."
                    : "Paste JSON, open a file, or load the sample to start."}
                </p>
              </div>
            ) : (
              <>
                {stats && (
                  <dl className="jx-stats">
                    <div>
                      <dt>Output size</dt>
                      <dd>
                        {formatBytes(outputBytes)}
                        {saving !== 0 && (
                          <small className={saving > 0 ? "is-down" : "is-up"}>
                            {saving > 0 ? `${saving}% smaller` : `${Math.abs(saving)}% larger`}
                          </small>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>Keys</dt>
                      <dd>{stats.keys.toLocaleString()}</dd>
                    </div>
                    <div>
                      <dt>Values</dt>
                      <dd>{stats.nodes.toLocaleString()}</dd>
                    </div>
                    <div>
                      <dt>Depth</dt>
                      <dd>{stats.depth}</dd>
                    </div>
                    <div>
                      <dt>Types</dt>
                      <dd className="jx-types">
                        {stats.objects} obj · {stats.arrays} arr · {stats.strings} str · {stats.numbers} num ·{" "}
                        {stats.booleans} bool · {stats.nulls} null
                      </dd>
                    </div>
                  </dl>
                )}

                {tab === "formatted" && (
                  <div role="tabpanel" id="jx-panel-formatted" aria-labelledby="jx-tab-formatted">
                    <div className="jx-actions jx-actions-top">
                      <div className="jx-find">
                        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                          <circle cx="7" cy="7" r="4.4" fill="none" stroke="currentColor" strokeWidth="1.5" />
                          <path d="m10.4 10.4 3.4 3.4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                        </svg>
                        <input
                          className="jx-input jx-input-compact"
                          value={find}
                          onChange={(e) => setFind(e.target.value)}
                          placeholder="Find in result…"
                          spellCheck={false}
                          aria-label="Find in result"
                        />
                        {find && (
                          <span className="jx-find-count">
                            {findMatches.length ? `${Math.min(findIndex + 1, findMatches.length)}/${findMatches.length}` : "0"}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="jx-btn jx-btn-sm"
                        disabled={findMatches.length === 0}
                        onClick={() => setFindIndex((i) => (findMatches.length ? (i - 1 + findMatches.length) % findMatches.length : 0))}
                      >
                        Prev
                      </button>
                      <button
                        type="button"
                        className="jx-btn jx-btn-sm"
                        disabled={findMatches.length === 0}
                        onClick={() => setFindIndex((i) => (findMatches.length ? (i + 1) % findMatches.length : 0))}
                      >
                        Next
                      </button>
                      <button
                        type="button"
                        className={`jx-btn jx-btn-sm ${wrapLines ? "is-active" : ""}`}
                        onClick={() => setWrapLines((w) => !w)}
                      >
                        {wrapLines ? "No wrap" : "Wrap"}
                      </button>
                    </div>

                    <CodeView text={output} plainLabel="Formatted JSON" highlightLine={findLine} wrap={wrapLines} />

                    <div className="jx-actions">
                      <button type="button" className="jx-btn jx-btn-primary" onClick={() => void copy(output, "Result")}>
                        Copy result
                      </button>
                      <button
                        type="button"
                        className="jx-btn"
                        onClick={() => downloadText("formatted.json", output, "application/json")}
                      >
                        Download .json
                      </button>
                      <button
                        type="button"
                        className="jx-btn"
                        onClick={() => {
                          replaceInput(output);
                          flash("Editor now holds the formatted result.");
                        }}
                      >
                        Use as input
                      </button>
                    </div>
                  </div>
                )}

                {tab === "tree" && (
                  <div role="tabpanel" id="jx-panel-tree" aria-labelledby="jx-tab-tree">
                    <div className="jx-actions jx-actions-top">
                      <button
                        type="button"
                        className="jx-btn jx-btn-sm"
                        onClick={() => {
                          setTreeDepth(99);
                          setTreeKey((k) => k + 1);
                        }}
                      >
                        Expand all
                      </button>
                      <button
                        type="button"
                        className="jx-btn jx-btn-sm"
                        onClick={() => {
                          setTreeDepth(1);
                          setTreeKey((k) => k + 1);
                        }}
                      >
                        Collapse all
                      </button>
                      <input
                        className="jx-input jx-input-compact"
                        value={treeFilter}
                        onChange={(e) => setTreeFilter(e.target.value)}
                        placeholder="Filter keys or values…"
                        spellCheck={false}
                        aria-label="Filter tree"
                      />
                    </div>
                    <p className="jx-hint">
                      Click a key to copy its JSONPath. Hover a row for value and path copy actions.
                      {!treeFilterEnabled && treeFilter.trim() !== "" && " Filtering is disabled for very large documents."}
                    </p>
                    <div className="jx-tree">
                      <TreeNode
                        key={treeKey}
                        name={null}
                        value={processed}
                        path="$"
                        depth={0}
                        openDepth={treeDepth}
                        filter={treeFilterEnabled ? treeFilter.trim() : ""}
                        onPick={pickTreePath}
                        onCopy={copyValue}
                      />
                    </div>
                  </div>
                )}

                {tab === "query" && (
                  <div role="tabpanel" id="jx-panel-query" aria-labelledby="jx-tab-query">
                    <label className="jx-field">
                      <span>JSONPath</span>
                      <input
                        className="jx-input"
                        value={queryPath}
                        onChange={(e) => setQueryPath(e.target.value)}
                        placeholder="$.employees[*].name"
                        spellCheck={false}
                      />
                    </label>
                    <div className="jx-chips">
                      {[
                        "$",
                        "$.employees[0]",
                        "$.employees[*].name",
                        "$.employees[-1].skills",
                        "$..id",
                        "$.employees[?(@.role=='Engineer')].name",
                        "$.tags[0:2]",
                        "$.address.geo",
                      ].map((p) => (
                        <button key={p} type="button" className="jx-chip" onClick={() => setQueryPath(p)}>
                          {p}
                        </button>
                      ))}
                    </div>
                    {!queryPath.trim() && (
                      <p className="jx-hint">
                        Supports <code>$</code>, <code>.property</code>, <code>[index]</code>, negative
                        indexes, <code>[*]</code>, wildcards, <code>..deep</code> recursion, <code>[1:3]</code>{" "}
                        slices and <code>[?(@.price&gt;10)]</code> filters.
                      </p>
                    )}
                    {query?.error && (
                      <div className="jx-alert jx-alert-bad" role="alert">
                        {query.error}
                      </div>
                    )}
                    {query && !query.error && (
                      <>
                        <p className="jx-hint">
                          {query.count} {query.count === 1 ? "match" : "matches"}
                        </p>
                        <CodeView text={query.text} plainLabel="Query result" />
                        <div className="jx-actions">
                          <button
                            type="button"
                            className="jx-btn jx-btn-primary"
                            onClick={() => void copy(query.text, "Query result")}
                          >
                            Copy result
                          </button>
                          <button
                            type="button"
                            className="jx-btn"
                            onClick={() => downloadText("query-result.json", query.text, "application/json")}
                          >
                            Download .json
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {tab === "convert" && (
                  <div role="tabpanel" id="jx-panel-convert" aria-labelledby="jx-tab-convert">
                    <div className="jx-opt jx-opt-wide">
                      <span className="jx-opt-label">Convert to</span>
                      <select
                        className="jx-select"
                        value={target}
                        onChange={(e) => setTarget(e.target.value as ConvertTarget)}
                        aria-label="Convert to"
                      >
                        {CONVERT_TARGETS.map(([id, label]) => (
                          <option key={id} value={id}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                    {converted.note && <p className="jx-hint">{converted.note}</p>}
                    <CodeView text={converted.text} plainLabel="Converted output" wrap />
                    <div className="jx-actions">
                      <button
                        type="button"
                        className="jx-btn jx-btn-primary"
                        disabled={!converted.text}
                        onClick={() => void copy(converted.text, CONVERT_TARGETS.find(([t]) => t === target)?.[1] ?? "Output")}
                      >
                        Copy
                      </button>
                      <button
                        type="button"
                        className="jx-btn"
                        disabled={!converted.text}
                        onClick={() => downloadText(CONVERT_FILES[target][0], converted.text, CONVERT_FILES[target][1])}
                      >
                        Download file
                      </button>
                    </div>
                  </div>
                )}

                {tab === "compare" && (
                  <div role="tabpanel" id="jx-panel-compare" aria-labelledby="jx-tab-compare">
                    <label className="jx-field">
                      <span>Compare with (second JSON document)</span>
                      <textarea
                        className="jx-input-area"
                        value={compareText}
                        onChange={(e) => setCompareText(e.target.value)}
                        placeholder='{"name":"Ada","active":false}'
                        spellCheck={false}
                      />
                    </label>
                    {compareAnalysis.kind === "error" && (
                      <div className="jx-alert jx-alert-bad" role="alert">
                        <strong>{compareAnalysis.error.message}</strong>
                        {compareAnalysis.error.offset >= 0 && (
                          <span className="jx-alert-loc">
                            Line {compareAnalysis.error.line}, column {compareAnalysis.error.column}
                          </span>
                        )}
                      </div>
                    )}
                    {compareAnalysis.kind === "empty" && (
                      <p className="jx-hint">Paste a second document above to see what changed.</p>
                    )}
                    {diff && (
                      <>
                        <div className="jx-diff-summary">
                          <span className="jx-diff-badge is-added">
                            {diff.entries.filter((d) => d.type === "added").length} added
                          </span>
                          <span className="jx-diff-badge is-removed">
                            {diff.entries.filter((d) => d.type === "removed").length} removed
                          </span>
                          <span className="jx-diff-badge is-changed">
                            {diff.entries.filter((d) => d.type === "changed").length} changed
                          </span>
                        </div>
                        {diff.entries.length === 0 ? (
                          <div className="jx-empty">
                            <strong>No differences</strong>
                            <p>Both documents are structurally identical.</p>
                          </div>
                        ) : (
                          <ul className="jx-diff">
                            {diff.entries.map((d, i) => (
                              <li key={`${d.path}-${i}`} className={`jx-diff-row is-${d.type}`}>
                                <span className={`jx-diff-badge is-${d.type}`}>{d.type}</span>
                                <code className="jx-diff-path">{d.path}</code>
                                <span className="jx-diff-val">
                                  {d.type === "changed"
                                    ? `${preview(d.a)} → ${preview(d.b)}`
                                    : preview(d.type === "added" ? d.b : d.a)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {diff.truncated && (
                          <p className="jx-hint">Showing the first {DIFF_LIMIT} differences.</p>
                        )}
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        </div>

        <div className="jx-toast-wrap" aria-live="polite">
          {toast && <div className={`jx-toast jx-toast-${toast.tone}`}>{toast.text}</div>}
        </div>
      </div>
    </ToolShell>
  );
}

function preview(v: unknown): string {
  if (v === undefined) return "undefined";
  let text: string;
  try {
    text = typeof v === "string" ? JSON.stringify(v) : JSON.stringify(v) ?? "null";
  } catch {
    text = String(v);
  }
  return text.length > 90 ? `${text.slice(0, 90)}…` : text;
}

/* -------------------------------------------------------------------------- */
/*  Styles (scoped under .jx-root, theme: #ff5a1f / #e64a14)                  */
/* -------------------------------------------------------------------------- */

const STYLES = `
.jx-root{
  --accent:#ff5a1f;--accent-2:#e64a14;
  --accent-soft:rgba(255,90,31,.12);
  --accent-line:rgba(255,90,31,.42);
  --line:rgba(148,163,184,.22);
  --line-strong:rgba(148,163,184,.36);
  --card:rgba(22,25,32,.78);
  --card-2:rgba(255,255,255,.035);
  --ink:#e9ecf3;
  --muted:#98a1b2;
  --soft:rgba(255,255,255,.045);
  --code-bg:#0e1015;
  --code-ink:#dfe3ea;
  --code-line:#242833;
  --danger:#ff5c63;--ok:#2ecc71;--warn:#f5a524;
  --shadow:0 30px 70px -40px rgba(0,0,0,.95);
  display:grid;gap:18px;position:relative;font-size:15px;line-height:1.5;color:var(--ink);
}
.jx-root[data-theme="light"]{
  --line:rgba(15,23,42,.13);
  --line-strong:rgba(15,23,42,.22);
  --card:rgba(255,255,255,.9);
  --card-2:rgba(15,23,42,.025);
  --ink:#101623;
  --muted:#5a6472;
  --soft:rgba(15,23,42,.035);
  --shadow:0 30px 70px -45px rgba(15,23,42,.45);
}
.jx-root *{box-sizing:border-box}
.jx-root code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.9em}

/* hero */
.jx-hero{display:flex;gap:18px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap;
  padding:22px 24px;border-radius:20px;border:1px solid var(--line);background:
  linear-gradient(135deg,rgba(255,90,31,.16),rgba(230,74,20,.05) 55%,transparent 80%),var(--card);
  box-shadow:var(--shadow);position:relative;overflow:hidden}
.jx-hero::before{content:"";position:absolute;left:0;top:0;bottom:0;width:5px;
  background:linear-gradient(180deg,var(--accent),var(--accent-2))}
.jx-hero-main{max-width:66ch}
.jx-hero h2{margin:0 0 6px;font-size:1.4rem;letter-spacing:-.015em}
.jx-hero p{margin:0;color:var(--muted);font-size:.94rem}
.jx-hero-actions{display:flex;align-items:center;gap:10px}
.jx-badge{display:inline-flex;align-items:center;gap:7px;padding:7px 12px;border-radius:999px;
  border:1px solid var(--accent-line);color:var(--accent-2);background:var(--accent-soft);
  font-size:.8rem;font-weight:700;white-space:nowrap}
.jx-root[data-theme="dark"] .jx-badge{color:#ffb591}
.jx-icon-btn{display:inline-grid;place-items:center;width:38px;height:38px;border-radius:11px;
  border:1px solid var(--line);background:var(--card-2);color:inherit;cursor:pointer;transition:.15s}
.jx-icon-btn:hover{border-color:var(--accent);color:var(--accent);background:var(--accent-soft)}

/* layout */
.jx-grid{display:grid;gap:18px;grid-template-columns:minmax(0,1fr)}
@media (min-width:1120px){.jx-grid{grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start}}
.jx-card{border:1px solid var(--line);border-radius:18px;padding:18px;display:grid;gap:14px;
  background:var(--card);box-shadow:var(--shadow);min-width:0}
.jx-card-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.jx-card-head h3{margin:0;font-size:1rem;display:flex;gap:10px;align-items:center}
.jx-file{font-weight:500;font-size:.78rem;padding:2px 9px;border-radius:999px;border:1px solid var(--line);
  color:var(--muted);max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}

/* pills */
.jx-pill{font-size:.76rem;font-weight:700;padding:4px 11px;border-radius:999px;border:1px solid var(--line);
  color:var(--muted);letter-spacing:.01em}
.jx-pill-ok{color:#1f9d55;border-color:rgba(46,204,113,.45);background:rgba(46,204,113,.12)}
.jx-pill-bad{color:#e5484d;border-color:rgba(229,72,77,.45);background:rgba(229,72,77,.12)}
.jx-root[data-theme="dark"] .jx-pill-ok{color:#5ee08f}
.jx-root[data-theme="dark"] .jx-pill-bad{color:#ff8b90}

/* buttons */
.jx-toolbar,.jx-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.jx-actions-top{margin-bottom:12px}
.jx-btn{font:inherit;font-size:.86rem;font-weight:650;color:inherit;background:var(--card-2);
  border:1px solid var(--line);border-radius:11px;padding:8px 14px;cursor:pointer;
  transition:border-color .15s,background .15s,transform .12s,color .15s}
.jx-btn:hover:not(:disabled){border-color:var(--accent);background:var(--accent-soft);color:var(--accent-2)}
.jx-root[data-theme="dark"] .jx-btn:hover:not(:disabled){color:#ffb591}
.jx-btn:active:not(:disabled){transform:translateY(1px)}
.jx-btn:disabled{opacity:.42;cursor:not-allowed}
.jx-btn-sm{padding:5px 11px;font-size:.79rem;border-radius:9px}
.jx-btn.is-active{border-color:var(--accent);color:var(--accent-2);background:var(--accent-soft)}
.jx-btn-danger:hover:not(:disabled){border-color:var(--danger);color:var(--danger);background:rgba(229,72,77,.1)}
.jx-btn-primary{color:#fff;border-color:transparent;
  background:linear-gradient(135deg,var(--accent),var(--accent-2));
  box-shadow:0 10px 24px -12px rgba(230,74,20,.95)}
.jx-btn-primary:hover:not(:disabled){color:#fff;background:linear-gradient(135deg,#ff7038,var(--accent-2));
  border-color:transparent}
.jx-kbd{font:inherit;font-size:.7rem;padding:1px 5px;border-radius:5px;border:1px solid var(--line);
  background:var(--card-2)}
.jx-root :is(button,input,textarea,select,pre,[tabindex]):focus-visible{outline:2px solid var(--accent);outline-offset:2px}

/* editor */
.jx-editor{position:relative;border-radius:14px;overflow:hidden;border:1px solid var(--code-line);background:var(--code-bg)}
.jx-editor.is-over{box-shadow:0 0 0 3px rgba(255,90,31,.35)}
.jx-textarea{display:block;width:100%;min-height:360px;resize:vertical;border:0;border-radius:0;
  background:transparent;color:var(--code-ink);padding:14px 16px;
  font:13px/20px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;tab-size:2;
  white-space:pre;overflow:auto;caret-color:var(--accent)}
.jx-textarea.has-gutter{padding-left:68px}
.jx-textarea::placeholder{color:#6f7787}
.jx-textarea::selection{background:rgba(255,90,31,.42)}
.jx-gutter{position:absolute;top:0;left:0;bottom:0;width:56px;overflow:hidden;
  background:rgba(255,255,255,.022);border-right:1px solid var(--code-line);z-index:2;pointer-events:none}
.jx-gutter-inner{padding:14px 0;will-change:transform}
.jx-gutter-line{height:20px;line-height:20px;text-align:right;padding-right:12px;
  font:11.5px/20px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#555d6c;user-select:none}
.jx-gutter-line.is-err{color:#ff6b70;font-weight:700;background:rgba(229,72,77,.18)}
.jx-drop-hint{position:absolute;inset:0;display:grid;place-items:center;border-radius:14px;
  background:rgba(12,14,18,.82);color:#fff;font-weight:700;pointer-events:none;z-index:3}
.jx-editor-foot{display:flex;gap:14px;flex-wrap:wrap;align-items:center;font-size:.76rem;color:var(--muted)}
.jx-meta-hint{margin-left:auto;display:inline-flex;gap:3px;align-items:center}

/* alerts */
.jx-alert{display:grid;gap:7px;padding:12px 14px;border-radius:12px;border:1px solid var(--line);
  font-size:.87rem;background:var(--card-2)}
.jx-alert small{color:var(--muted);line-height:1.45}
.jx-alert-bad{border-color:rgba(229,72,77,.5);background:rgba(229,72,77,.09)}
.jx-alert-bad strong{color:#e5484d}
.jx-root[data-theme="dark"] .jx-alert-bad strong{color:#ff8b90}
.jx-alert-info{border-color:var(--accent-line);background:var(--accent-soft)}
.jx-alert-warn{border-color:rgba(245,165,36,.5);background:rgba(245,165,36,.09)}
.jx-alert-loc{font-weight:700;font-size:.82rem;color:var(--muted)}
.jx-alert-ctx{display:block;padding:8px 10px;border-radius:9px;background:var(--code-bg);color:var(--code-ink);
  font:12px/1.6 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;overflow-x:auto;white-space:pre}
.jx-alert-actions{display:flex;gap:8px;flex-wrap:wrap}

/* options */
.jx-options{margin:0;padding:14px;border:1px solid var(--line);border-radius:14px;display:grid;gap:14px;
  background:var(--card-2)}
.jx-options legend{padding:0 6px;font-size:.8rem;font-weight:700;color:var(--muted);text-transform:uppercase;
  letter-spacing:.06em}
.jx-opt{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:.88rem}
.jx-opt-wide{justify-content:flex-start}
.jx-opt-label{font-weight:650;color:var(--muted)}
.jx-seg{display:inline-flex;border:1px solid var(--line);border-radius:11px;padding:3px;gap:2px;flex-wrap:wrap;
  background:var(--soft)}
.jx-seg button{font:inherit;font-size:.8rem;font-weight:650;color:inherit;background:transparent;border:0;
  border-radius:8px;padding:5px 12px;cursor:pointer;opacity:.7;transition:.15s}
.jx-seg button:hover:not(:disabled){opacity:1;background:var(--accent-soft)}
.jx-seg button.is-on{color:#fff;opacity:1;background:linear-gradient(135deg,var(--accent),var(--accent-2));
  box-shadow:0 8px 18px -12px rgba(230,74,20,.95)}
.jx-seg button:disabled{opacity:.35;cursor:not-allowed}
.jx-switches{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(190px,1fr))}
.jx-switch{position:relative;display:flex;align-items:center;gap:10px;cursor:pointer;font-size:.87rem}
.jx-switch input{position:absolute;opacity:0;width:1px;height:1px}
.jx-switch .track{flex:none;width:36px;height:20px;border-radius:999px;background:rgba(127,127,127,.4);
  position:relative;transition:background .2s}
.jx-switch .track::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;
  background:#fff;transition:transform .2s;box-shadow:0 1px 3px rgba(0,0,0,.35)}
.jx-switch input:checked+.track{background:linear-gradient(135deg,var(--accent),var(--accent-2))}
.jx-switch input:checked+.track::after{transform:translateX(16px)}
.jx-switch input:focus-visible+.track{outline:2px solid var(--accent);outline-offset:2px}

/* tabs */
.jx-tabs{display:flex;gap:4px;border:1px solid var(--line);border-radius:13px;padding:4px;flex-wrap:wrap;
  background:var(--card-2)}
.jx-tabs button{font:inherit;font-size:.85rem;font-weight:650;color:inherit;background:transparent;border:0;
  border-radius:9px;padding:7px 15px;cursor:pointer;opacity:.72;transition:.15s}
.jx-tabs button:hover{opacity:1;background:var(--accent-soft)}
.jx-tabs button.is-on{color:#fff;opacity:1;background:linear-gradient(135deg,var(--accent),var(--accent-2));
  box-shadow:0 10px 22px -14px rgba(230,74,20,1)}

/* stats */
.jx-stats{margin:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.jx-stats>div{padding:9px 12px;border-radius:11px;border:1px solid var(--line);min-width:0;background:var(--card-2)}
.jx-stats>div:last-child{grid-column:1/-1}
.jx-stats dt{font-size:.72rem;color:var(--muted);font-weight:650;text-transform:uppercase;letter-spacing:.04em}
.jx-stats dd{margin:0;font-weight:750;font-size:.96rem;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
.jx-stats dd small{font-size:.71rem;font-weight:700}
.jx-stats .is-down{color:#1f9d55}
.jx-stats .is-up{color:var(--warn)}
.jx-root[data-theme="dark"] .jx-stats .is-down{color:#5ee08f}
.jx-stats .jx-types{font-size:.81rem;font-weight:600;color:var(--muted)}
@media (max-width:560px){.jx-stats{grid-template-columns:repeat(2,minmax(0,1fr))}}

/* code */
.jx-code{position:relative;border-radius:13px;border:1px solid var(--code-line);background:var(--code-bg);
  color:var(--code-ink);overflow:auto;max-height:540px;min-height:140px;margin-bottom:12px}
.jx-lines{padding:12px 0;font:13px/20px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  min-width:max-content}
.jx-line{display:flex;gap:12px;padding-right:16px;min-height:20px}
.jx-line.is-hit{background:rgba(255,90,31,.17);box-shadow:inset 3px 0 0 var(--accent)}
.jx-ln{flex:none;width:52px;text-align:right;color:#555d6c;user-select:none;padding-right:12px;
  border-right:1px solid var(--code-line);font-size:11.5px}
.jx-lc{white-space:pre;flex:1;padding-left:2px}
.jx-code.is-wrap .jx-lines{min-width:0}
.jx-code.is-wrap .jx-lc{white-space:pre-wrap;overflow-wrap:anywhere}
.jx-pre{margin:0;padding:14px 16px;font:13px/20px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  white-space:pre;overflow:auto;tab-size:2}
.jx-k{color:#ffa37a}.jx-s{color:#9be3ae}.jx-n{color:#7cc4ff}.jx-b{color:#ff8fb8}
.jx-z{color:#9aa1b0;font-style:italic}

/* empty */
.jx-empty{padding:44px 18px;text-align:center;border:1px dashed var(--line-strong);border-radius:14px;
  display:grid;gap:5px;background:var(--card-2)}
.jx-empty p{margin:0;color:var(--muted);font-size:.9rem}

/* fields */
.jx-field{display:grid;gap:6px;font-size:.86rem;font-weight:650;margin-bottom:10px}
.jx-field>span{color:var(--muted)}
.jx-input,.jx-input-area,.jx-select{width:100%;font:13px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  color:var(--code-ink);background:var(--code-bg);border:1px solid var(--code-line);border-radius:11px;
  padding:10px 12px}
.jx-input-compact{width:auto;flex:1 1 160px;min-width:140px;padding:7px 11px;font-size:12.5px}
.jx-input-area{min-height:130px;resize:vertical;line-height:1.55}
.jx-select{font:inherit;font-size:.86rem;font-weight:650;max-width:260px;cursor:pointer;padding:8px 12px}
.jx-find{position:relative;display:flex;align-items:center;gap:8px;flex:1 1 200px;
  color:var(--muted)}
.jx-find svg{position:absolute;left:11px;pointer-events:none;opacity:.7}
.jx-find .jx-input{padding-left:32px;padding-right:56px;background:var(--card-2);color:var(--ink)}
.jx-find-count{position:absolute;right:10px;font-size:.72rem;font-weight:700;color:var(--muted)}
.jx-chips{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}
.jx-chip{font:12px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:inherit;background:var(--card-2);
  border:1px solid var(--line);border-radius:999px;padding:4px 11px;cursor:pointer;transition:.15s}
.jx-chip:hover{border-color:var(--accent);background:var(--accent-soft);color:var(--accent-2)}
.jx-hint{margin:0 0 10px;font-size:.81rem;color:var(--muted);line-height:1.55}
.jx-hint code{background:var(--card-2);padding:1px 5px;border-radius:5px;border:1px solid var(--line)}

/* tree */
.jx-tree{border-radius:13px;border:1px solid var(--code-line);background:var(--code-bg);color:var(--code-ink);
  padding:12px;max-height:540px;overflow:auto;font:13px/1.75 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.jx-row{display:flex;align-items:baseline;gap:6px;min-width:0;border-radius:6px}
.jx-row:hover{background:rgba(255,90,31,.09)}
.jx-children{margin-left:9px;padding-left:14px;border-left:1px solid var(--code-line)}
.jx-twist{flex:none;width:18px;height:18px;display:inline-grid;place-items:center;color:#8b92a1;
  background:transparent;border:0;padding:0;cursor:pointer;align-self:center;border-radius:4px}
.jx-twist:hover{color:var(--accent)}
.jx-twist svg{transition:transform .15s}
.jx-twist-empty{cursor:default}
.jx-key{font:inherit;color:#ffa37a;background:transparent;border:0;padding:0;cursor:pointer;text-align:left}
.jx-key:hover{text-decoration:underline;text-decoration-color:var(--accent)}
.jx-colon{color:#6d7482}
.jx-tree-meta{color:#8b92a1}
.jx-node-actions{display:inline-flex;gap:4px;margin-left:auto;opacity:0;transition:opacity .12s}
.jx-row:hover .jx-node-actions{opacity:1}
.jx-mini{font:10px/1 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#9aa1b0;
  background:rgba(255,255,255,.06);border:1px solid var(--code-line);border-radius:5px;padding:3px 6px;
  cursor:pointer;letter-spacing:.02em}
.jx-mini:hover{color:#fff;border-color:var(--accent);background:rgba(255,90,31,.3)}
.jx-more{margin:4px 0 4px 20px;font:inherit;font-size:.76rem;color:var(--accent);background:transparent;
  border:1px dashed var(--accent-line);border-radius:8px;padding:3px 10px;cursor:pointer}

/* diff */
.jx-diff-summary{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}
.jx-diff-badge{font-size:.72rem;font-weight:750;padding:3px 9px;border-radius:999px;border:1px solid var(--line);
  text-transform:uppercase;letter-spacing:.05em}
.jx-diff-badge.is-added{color:#1f9d55;border-color:rgba(46,204,113,.5);background:rgba(46,204,113,.12)}
.jx-diff-badge.is-removed{color:#e5484d;border-color:rgba(229,72,77,.5);background:rgba(229,72,77,.12)}
.jx-diff-badge.is-changed{color:var(--warn);border-color:rgba(245,165,36,.5);background:rgba(245,165,36,.12)}
.jx-diff{list-style:none;margin:0;padding:0;display:grid;gap:6px;max-height:460px;overflow:auto}
.jx-diff-row{display:grid;grid-template-columns:auto minmax(0,1.2fr) minmax(0,1fr);gap:10px;align-items:center;
  padding:8px 11px;border-radius:10px;border:1px solid var(--line);background:var(--card-2);font-size:.82rem}
.jx-diff-row.is-added{border-left:3px solid #2ecc71}
.jx-diff-row.is-removed{border-left:3px solid #e5484d}
.jx-diff-row.is-changed{border-left:3px solid var(--warn)}
.jx-diff-path{font-size:12px;color:var(--accent-2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.jx-root[data-theme="dark"] .jx-diff-path{color:#ffb591}
.jx-diff-val{font-size:12px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@media (max-width:620px){.jx-diff-row{grid-template-columns:auto 1fr}.jx-diff-val{grid-column:1/-1}}

/* toast */
.jx-toast-wrap{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:80;pointer-events:none;
  width:max-content;max-width:calc(100vw - 32px)}
.jx-toast{padding:11px 16px;border-radius:12px;font-size:.87rem;font-weight:650;color:#fff;background:#1b1f27;
  border:1px solid #333845;box-shadow:0 18px 40px -16px rgba(0,0,0,.75);border-left:4px solid var(--ok);
  animation:jx-toast-in .18s ease-out}
.jx-toast-error{border-left-color:var(--danger)}
.jx-toast-info{border-left-color:var(--accent)}
@keyframes jx-toast-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.jx-root *{transition:none!important;animation:none!important}}
`;