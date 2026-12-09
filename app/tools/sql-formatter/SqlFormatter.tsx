"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, KeyboardEvent, ReactNode } from "react";
import ToolShell from "../ToolShell";

/* ════════════════════════════════════════════════════════════════════════
   Types & options
   ════════════════════════════════════════════════════════════════════════ */

type Dialect = "standard" | "postgres" | "mysql" | "mssql" | "sqlite";
type Mode = "beautify" | "single" | "minify";
type CaseStyle = "upper" | "lower" | "preserve";
type CommaStyle = "trailing" | "leading";
type CopyAs = "plain" | "js" | "json" | "python";

interface Options {
  mode: Mode;
  dialect: Dialect;
  indent: number; // 0 = tabs
  keywordCase: CaseStyle;
  functionCase: CaseStyle;
  commaStyle: CommaStyle;
  breakBoolean: boolean;
  linesBetween: number;
  maxWidth: number; // 0 = off
  stripComments: boolean;
  autoFormat: boolean;
}

const DEFAULTS: Options = {
  mode: "beautify",
  dialect: "standard",
  indent: 2,
  keywordCase: "upper",
  functionCase: "preserve",
  commaStyle: "trailing",
  breakBoolean: true,
  linesBetween: 1,
  maxWidth: 80,
  stripComments: false,
  autoFormat: true,
};

const MODES: readonly Mode[] = ["beautify", "single", "minify"];
const DIALECTS: readonly Dialect[] = ["standard", "postgres", "mysql", "mssql", "sqlite"];
const CASES: readonly CaseStyle[] = ["upper", "lower", "preserve"];
const COMMAS: readonly CommaStyle[] = ["trailing", "leading"];
const STORAGE_KEY = "sql-formatter:settings:v2";

function sanitize(raw: unknown): Options {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = <T extends string>(v: unknown, allowed: readonly T[], d: T): T =>
    (allowed as readonly string[]).includes(v as string) ? (v as T) : d;
  const num = (v: unknown, allowed: readonly number[], d: number): number =>
    typeof v === "number" && allowed.includes(v) ? v : d;
  const bool = (v: unknown, d: boolean): boolean => (typeof v === "boolean" ? v : d);
  return {
    mode: pick(r.mode, MODES, DEFAULTS.mode),
    dialect: pick(r.dialect, DIALECTS, DEFAULTS.dialect),
    indent: num(r.indent, [0, 2, 4, 8], DEFAULTS.indent),
    keywordCase: pick(r.keywordCase, CASES, DEFAULTS.keywordCase),
    functionCase: pick(r.functionCase, CASES, DEFAULTS.functionCase),
    commaStyle: pick(r.commaStyle, COMMAS, DEFAULTS.commaStyle),
    breakBoolean: bool(r.breakBoolean, DEFAULTS.breakBoolean),
    linesBetween: num(r.linesBetween, [0, 1, 2], DEFAULTS.linesBetween),
    maxWidth: num(r.maxWidth, [0, 60, 80, 100, 120], DEFAULTS.maxWidth),
    stripComments: bool(r.stripComments, DEFAULTS.stripComments),
    autoFormat: bool(r.autoFormat, DEFAULTS.autoFormat),
  };
}

/* ════════════════════════════════════════════════════════════════════════
   Tokenizer
   ════════════════════════════════════════════════════════════════════════ */

type TokType = "word" | "string" | "ident" | "number" | "param" | "op" | "punct" | "lcomment" | "bcomment";

interface Tok {
  t: TokType;
  v: string;
  sp: boolean; // whitespace before this token in the source
  br: boolean; // a line break before this token in the source
  s: number;
  e: number;
}

class SqlError extends Error {
  pos: number;
  constructor(message: string, pos: number) {
    super(message);
    this.name = "SqlError";
    this.pos = pos;
  }
}

const OPS3 = ["<=>", "->>", "#>>", "!~*"];
const OPS2 = ["<=", ">=", "<>", "!=", "::", "->", "#>", ":=", "||", "&&", "<<", ">>", "~*", "!~", "@>", "<@", "=>", "**"];

const R_WORD = /[A-Za-z_\u0080-\uFFFF][A-Za-z0-9_$\u0080-\uFFFF]*/y;
const R_NUM = /0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;
const R_DOLLAR = /\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/y;
const R_DPARAM = /\$\d+/y;
const R_NAMED = /:[A-Za-z_][A-Za-z0-9_]*/y;
const R_AT = /@@?[A-Za-z_#][A-Za-z0-9_$#]*/y;
const R_QMARK = /\?\d*/y;
const R_PCT = /%(?:\([A-Za-z_]\w*\))?[sd](?![A-Za-z0-9_])/y;
const R_TEMP = /##?[A-Za-z_][A-Za-z0-9_$]*/y;

function m(re: RegExp, src: string, i: number): string | null {
  re.lastIndex = i;
  const r = re.exec(src);
  return r ? r[0] : null;
}

function scanQuoted(src: string, from: number, close: string, backslash: boolean): number {
  let j = from + 1;
  while (j < src.length) {
    const ch = src[j];
    if (backslash && ch === "\\") {
      j += 2;
      continue;
    }
    if (ch === close) {
      if (src[j + 1] === close) {
        j += 2;
        continue;
      }
      return j + 1;
    }
    j++;
  }
  return -1;
}

function tokenize(src: string, dialect: Dialect): Tok[] {
  const toks: Tok[] = [];
  const n = src.length;
  let i = 0;
  let sp = false;
  let br = false;
  const push = (t: TokType, s: number, e: number) => {
    toks.push({ t, v: src.slice(s, e), sp, br, s, e });
    sp = false;
    br = false;
    i = e;
  };
  while (i < n) {
    const c = src[i];
    const c2 = src[i + 1];
    if (c === "\n") {
      sp = true;
      br = true;
      i++;
      continue;
    }
    if (/\s/.test(c)) {
      sp = true;
      i++;
      continue;
    }
    if ((c === "-" && c2 === "-") || (c === "#" && dialect === "mysql")) {
      let e = src.indexOf("\n", i);
      if (e < 0) e = n;
      if (src[e - 1] === "\r") e--;
      push("lcomment", i, e);
      continue;
    }
    if (c === "/" && c2 === "*") {
      const e = src.indexOf("*/", i + 2);
      if (e < 0) throw new SqlError("Block comment is never closed", i);
      push("bcomment", i, e + 2);
      continue;
    }
    if (c === "'") {
      const e = scanQuoted(src, i, "'", dialect === "mysql");
      if (e < 0) throw new SqlError("String literal is never closed", i);
      push("string", i, e);
      continue;
    }
    if (c === '"') {
      const mysql = dialect === "mysql";
      const e = scanQuoted(src, i, '"', mysql);
      if (e < 0) throw new SqlError(mysql ? "String literal is never closed" : "Quoted identifier is never closed", i);
      push(mysql ? "string" : "ident", i, e);
      continue;
    }
    if (c === "`") {
      const e = scanQuoted(src, i, "`", false);
      if (e < 0) throw new SqlError("Backtick identifier is never closed", i);
      push("ident", i, e);
      continue;
    }
    if (c === "[" && dialect === "mssql") {
      const e = scanQuoted(src, i, "]", false);
      if (e < 0) throw new SqlError("Bracketed identifier is never closed", i);
      push("ident", i, e);
      continue;
    }
    if (c === "$") {
      if (dialect === "postgres") {
        const tag = m(R_DOLLAR, src, i);
        if (tag) {
          const e = src.indexOf(tag, i + tag.length);
          if (e < 0) throw new SqlError("Dollar-quoted string is never closed", i);
          push("string", i, e + tag.length);
          continue;
        }
      }
      const dp = m(R_DPARAM, src, i);
      if (dp) {
        push("param", i, i + dp.length);
        continue;
      }
    }
    if (c === ":") {
      if (c2 === ":" || c2 === "=") {
        push("op", i, i + 2);
        continue;
      }
      const np = m(R_NAMED, src, i);
      if (np) {
        push("param", i, i + np.length);
        continue;
      }
      push("op", i, i + 1);
      continue;
    }
    if (c === "@") {
      const ap = m(R_AT, src, i);
      if (ap) {
        push("param", i, i + ap.length);
        continue;
      }
    }
    if (c === "?") {
      const qp = m(R_QMARK, src, i);
      if (qp) {
        push("param", i, i + qp.length);
        continue;
      }
    }
    if (c === "%") {
      const pp = m(R_PCT, src, i);
      if (pp) {
        push("param", i, i + pp.length);
        continue;
      }
    }
    if (c === "#" && dialect === "mssql") {
      const tp = m(R_TEMP, src, i);
      if (tp) {
        push("word", i, i + tp.length);
        continue;
      }
    }
    const last = toks.length ? toks[toks.length - 1] : null;
    const afterOperand = !!last && (last.t === "word" || last.t === "ident" || last.v === ")");
    if ((c >= "0" && c <= "9") || (c === "." && c2 !== undefined && c2 >= "0" && c2 <= "9" && !afterOperand)) {
      const np = m(R_NUM, src, i);
      if (np) {
        push("number", i, i + np.length);
        continue;
      }
    }
    const w = m(R_WORD, src, i);
    if (w) {
      if (w.length === 1 && c2 === "'" && /[EeNnBbXx]/.test(w)) {
        const e = scanQuoted(src, i + 1, "'", dialect === "mysql" || w === "E" || w === "e");
        if (e < 0) throw new SqlError("String literal is never closed", i);
        push("string", i, e);
        continue;
      }
      push("word", i, i + w.length);
      continue;
    }
    if (c === "(" || c === ")" || c === "," || c === ";" || c === "." || c === "[" || c === "]") {
      push("punct", i, i + 1);
      continue;
    }
    const t3 = src.slice(i, i + 3);
    if (OPS3.includes(t3)) {
      push("op", i, i + 3);
      continue;
    }
    const t2 = src.slice(i, i + 2);
    if (OPS2.includes(t2)) {
      push("op", i, i + 2);
      continue;
    }
    push("op", i, i + 1);
  }
  return toks;
}

const isComment = (t: Tok): boolean => t.t === "lcomment" || t.t === "bcomment";
const up = (t: Tok | null | undefined): string => (t && t.t === "word" ? t.v.toUpperCase() : "");

interface Links {
  nxt: number[];
  prv: number[];
}

function links(toks: Tok[]): Links {
  const n = toks.length;
  const nxt = new Array<number>(n).fill(-1);
  const prv = new Array<number>(n).fill(-1);
  let last = -1;
  for (let i = 0; i < n; i++) {
    prv[i] = last;
    if (!isComment(toks[i])) last = i;
  }
  let nx = -1;
  for (let i = n - 1; i >= 0; i--) {
    nxt[i] = nx;
    if (!isComment(toks[i])) nx = i;
  }
  return { nxt, prv };
}

/* ════════════════════════════════════════════════════════════════════════
   Vocabulary
   ════════════════════════════════════════════════════════════════════════ */

const set = (s: string): Set<string> => new Set(s.trim().split(/\s+/));

const KEYWORDS = set(`
SELECT FROM WHERE GROUP BY ORDER HAVING LIMIT OFFSET FETCH ROWS ONLY UNION ALL INTERSECT EXCEPT MINUS
INSERT INTO VALUES UPDATE SET DELETE MERGE USING MATCHED JOIN INNER LEFT RIGHT FULL OUTER CROSS NATURAL LATERAL APPLY
ON AS AND OR NOT NULL IS IN EXISTS ANY SOME CASE WHEN THEN ELSE END DISTINCT ASC DESC NULLS LIKE ILIKE SIMILAR TO BETWEEN ESCAPE
CREATE ALTER DROP TRUNCATE TABLE VIEW INDEX UNIQUE PRIMARY KEY FOREIGN REFERENCES CONSTRAINT DEFAULT CHECK IF TEMPORARY TEMP
DATABASE SCHEMA COLUMN ADD RENAME MODIFY CASCADE RESTRICT RETURNING WITH RECURSIVE OVER PARTITION WINDOW QUALIFY TOP PERCENT
CONFLICT DO NOTHING DUPLICATE REPLACE BEGIN COMMIT ROLLBACK TRANSACTION GRANT REVOKE EXPLAIN ANALYZE FOR SHARE TRUE FALSE
UNBOUNDED PRECEDING FOLLOWING FILTER WITHIN AUTO_INCREMENT AUTOINCREMENT COLLATE
INT INTEGER BIGINT SMALLINT TINYINT DECIMAL NUMERIC REAL BOOLEAN BOOL CHAR VARCHAR NVARCHAR TEXT DATE TIMESTAMP TIMESTAMPTZ
DATETIME UUID JSONB SERIAL BIGSERIAL BLOB
`);

const PAREN_KW = set(`
IN EXISTS VALUES AS ON USING OVER NOT AND OR ANY ALL SOME WHEN THEN ELSE WHERE FROM SELECT SET BETWEEN LIKE ILIKE IS JOIN
UNION INTERSECT EXCEPT MINUS INTO BY HAVING WITH RETURNING DISTINCT CASE END TABLE FILTER CONFLICT UNIQUE CHECK DEFAULT KEY
INDEX PARTITION TO LIMIT OFFSET WINDOW QUALIFY LATERAL APPLY GROUP ORDER DO INNER LEFT RIGHT FULL OUTER CROSS NATURAL
`);

const TABLE_INTRO = set("INTO TABLE JOIN FROM UPDATE REFERENCES VIEW INDEX");
const SIMPLE_CLAUSES = set(`
SELECT WHERE HAVING LIMIT OFFSET FETCH WINDOW QUALIFY RETURNING VALUES SET INSERT CREATE ALTER DROP TRUNCATE
`);
const JOIN_MODS = set("NATURAL LEFT RIGHT FULL INNER CROSS OUTER");
const JOIN_WORDS = set("NATURAL LEFT RIGHT FULL INNER CROSS OUTER JOIN APPLY");
const LIST_CLAUSES = set("SELECT|GROUP BY|ORDER BY|SET|RETURNING|FROM|VALUES|ON DUPLICATE KEY UPDATE".replace(/ /g, "_").replace(/\|/g, " "));
const COND_CLAUSES = set("WHERE HAVING QUALIFY");
const UNARY_AFTER = set(`
SELECT AND OR NOT WHEN THEN ELSE WHERE ON IN BY BETWEEN LIKE CASE SET HAVING VALUES LIMIT OFFSET RETURN RETURNING IS
`);

const applyCase = (v: string, c: CaseStyle): string => (c === "upper" ? v.toUpperCase() : c === "lower" ? v.toLowerCase() : v);

function isFuncAt(toks: Tok[], L: Links, i: number): boolean {
  const t = toks[i];
  if (t.t !== "word") return false;
  const ni = L.nxt[i];
  const nx = ni >= 0 ? toks[ni] : null;
  if (!nx || nx.t !== "punct" || nx.v !== "(" || nx.sp) return false;
  if (PAREN_KW.has(t.v.toUpperCase())) return false;
  const pi = L.prv[i];
  const p = pi >= 0 ? toks[pi] : null;
  if (p && p.t === "word" && TABLE_INTRO.has(p.v.toUpperCase())) return false;
  return true;
}

function styleWord(toks: Tok[], L: Links, i: number, o: Options): string {
  const t = toks[i];
  const pi = L.prv[i];
  const ni = L.nxt[i];
  const p = pi >= 0 ? toks[pi] : null;
  const nx = ni >= 0 ? toks[ni] : null;
  if (p && p.t === "punct" && p.v === ".") return t.v;
  if (nx && nx.t === "punct" && nx.v === ".") return t.v;
  if (isFuncAt(toks, L, i)) return applyCase(t.v, o.functionCase);
  const upper = t.v.toUpperCase();
  if (KEYWORDS.has(upper)) return applyCase(t.v, o.keywordCase);
  if ((upper === "FIRST" || upper === "LAST") && p && up(p) === "NULLS") return applyCase(t.v, o.keywordCase);
  return t.v;
}

/* ════════════════════════════════════════════════════════════════════════
   Beautifier
   ════════════════════════════════════════════════════════════════════════ */

class Out {
  lines: string[] = [];
  cur = "";
  lvl = 0;
  pendingSpace = false;
  unit: string;
  oneLine: boolean;
  constructor(unit: string, oneLine: boolean) {
    this.unit = unit;
    this.oneLine = oneLine;
  }
  get blank(): boolean {
    return this.oneLine ? this.cur === "" : this.cur.trim() === "";
  }
  nl(l: number): void {
    this.lvl = l;
    if (this.oneLine) {
      if (this.cur !== "") this.pendingSpace = true;
      return;
    }
    if (this.cur.trim() !== "") this.lines.push(this.cur.replace(/[ \t]+$/, ""));
    this.cur = this.unit.repeat(l);
  }
  hardBreak(): void {
    if (this.cur.trim() !== "") this.lines.push(this.cur);
    this.cur = "";
    this.pendingSpace = false;
  }
  put(s: string, space: boolean): void {
    if (space) this.cur += " ";
    this.cur += s;
    this.pendingSpace = false;
  }
  finish(): string {
    if (this.oneLine) this.hardBreak();
    else this.nl(0);
    return this.lines.join("\n").replace(/^\s+|\s+$/g, "");
  }
}

interface CaseCtx {
  lvl: number;
  broken: boolean;
}

interface Frame {
  kind: "root" | "sub" | "inline";
  lvl: number;
  closeLvl: number;
  clause: string;
  commaMode: "inline" | "list" | "with";
  condBreak: boolean;
  pendingBreak: number | null;
  allowMods: boolean;
  inJoin: boolean;
  onUsed: boolean;
  stmtStart: boolean;
  between: boolean;
  cases: CaseCtx[];
  broken: boolean;
  createTable: boolean;
  bracket: number;
}

const newFrame = (kind: Frame["kind"], lvl: number, closeLvl: number): Frame => ({
  kind,
  lvl,
  closeLvl,
  clause: "",
  commaMode: "inline",
  condBreak: false,
  pendingBreak: null,
  allowMods: false,
  inJoin: false,
  onUsed: false,
  stmtStart: true,
  between: false,
  cases: [],
  broken: false,
  createTable: false,
  bracket: 0,
});

function formatTokens(toks: Tok[], o: Options, oneLine: boolean): string {
  const n = toks.length;
  const L = links(toks);
  const unit = o.indent === 0 ? "\t" : " ".repeat(o.indent);
  const out = new Out(unit, oneLine);
  const maxWidth = oneLine ? 0 : o.maxWidth;
  const stack: Frame[] = [newFrame("root", 0, 0)];
  const top = (): Frame => stack[stack.length - 1];
  const tokAt = (k: number): Tok | null => (k >= 0 && k < n ? toks[k] : null);

  let tight = false;
  let prev: Tok | null = null;
  let pendingGap = false;

  const emit = (s: string, space = true, hug = false): void => {
    const need = !tight && !hug && !out.blank && (space || out.pendingSpace);
    out.put(s, need);
    tight = false;
  };

  const applyGap = (): void => {
    pendingGap = false;
    if (oneLine) {
      out.hardBreak();
    } else {
      out.nl(0);
      for (let k = 0; k < o.linesBetween; k++) out.lines.push("");
    }
  };

  /* ── lookahead helpers ─────────────────────────────────────────────── */

  const matchParen = (i: number): number => {
    let d = 0;
    for (let k = i; k < n; k++) {
      const t = toks[k];
      if (t.t !== "punct") continue;
      if (t.v === "(") d++;
      else if (t.v === ")") {
        d--;
        if (d === 0) return k;
      }
    }
    return -1;
  };

  const matchCase = (i: number): number => {
    let d = 0;
    for (let k = i; k < n; k++) {
      const t = toks[k];
      if (t.t !== "word") continue;
      const u = t.v.toUpperCase();
      if (u === "CASE") d++;
      else if (u === "END") {
        d--;
        if (d === 0) return k;
      }
    }
    return -1;
  };

  const span = (a: number, b: number): { len: number; comments: boolean } => {
    let len = 0;
    let cnt = 0;
    let comments = false;
    for (let k = a; k <= b; k++) {
      const t = toks[k];
      if (isComment(t)) {
        comments = true;
        continue;
      }
      len += t.v.length;
      cnt++;
    }
    return { len: len + Math.max(0, cnt - 1), comments };
  };

  const commasIn = (a: number, b: number): number => {
    let d = 0;
    let c = 0;
    for (let k = a; k <= b; k++) {
      const t = toks[k];
      if (t.t !== "punct") continue;
      if (t.v === "(" || t.v === "[") d++;
      else if (t.v === ")" || t.v === "]") d--;
      else if (t.v === "," && d === 1) c++;
    }
    return c;
  };

  const joinChain = (k: number): number => {
    let j = k;
    for (;;) {
      const t = toks[j];
      if (!t || t.t !== "word") return -1;
      const u = t.v.toUpperCase();
      if (u === "JOIN" || u === "APPLY") return j;
      if (!JOIN_MODS.has(u)) return -1;
      const nj = j + 1;
      if (nj >= n || isComment(toks[nj])) return -1;
      j = nj;
    }
  };

  const stopAt = (k: number): boolean => {
    const t = toks[k];
    if (t.t !== "word") return false;
    const u = t.v.toUpperCase();
    const p = up(tokAt(L.prv[k]));
    const nu = up(tokAt(L.nxt[k]));
    switch (u) {
      case "SELECT":
      case "WHERE":
      case "HAVING":
      case "LIMIT":
      case "OFFSET":
      case "FETCH":
      case "WINDOW":
      case "QUALIFY":
      case "RETURNING":
      case "VALUES":
      case "INSERT":
      case "UNION":
      case "INTERSECT":
      case "EXCEPT":
      case "MINUS":
      case "SET":
      case "CREATE":
      case "ALTER":
      case "DROP":
      case "TRUNCATE":
      case "JOIN":
      case "APPLY":
        return true;
      case "GROUP":
      case "ORDER":
        return nu === "BY" && p !== "WITHIN";
      case "FROM":
        return p !== "DISTINCT";
      case "UPDATE":
        return !["FOR", "DO", "KEY", "ON"].includes(p);
      case "DELETE":
        return p !== "ON";
      case "INNER":
      case "NATURAL":
      case "CROSS":
      case "FULL":
      case "OUTER":
      case "LEFT":
      case "RIGHT":
        return joinChain(k) >= 0;
      case "ON":
        return nu === "CONFLICT" || nu === "DUPLICATE";
      case "FOR":
        return nu === "UPDATE" || nu === "SHARE";
      default:
        return false;
    }
  };

  const scan = (from: number): { commas: number; bools: number } => {
    let d = 0;
    let cd = 0;
    let commas = 0;
    let bools = 0;
    let between = false;
    for (let k = from; k < n; k++) {
      const t = toks[k];
      if (isComment(t)) continue;
      if (t.t === "punct") {
        if (t.v === "(" || t.v === "[") d++;
        else if (t.v === ")" || t.v === "]") {
          d--;
          if (d < 0) break;
        } else if (t.v === ";" && d === 0) break;
        else if (t.v === "," && d === 0 && cd === 0) commas++;
        continue;
      }
      if (d !== 0 || t.t !== "word") continue;
      const u = t.v.toUpperCase();
      if (u === "CASE") cd++;
      else if (u === "END") {
        if (cd > 0) cd--;
      } else if (cd === 0) {
        if (stopAt(k)) break;
        if (u === "BETWEEN") between = true;
        else if (u === "AND" || u === "OR") {
          if (u === "AND" && between) between = false;
          else bools++;
        }
      }
    }
    return { commas, bools };
  };

  const hasTableKw = (k: number): boolean => {
    let c = k;
    for (let s = 0; s < 8; s++) {
      c = L.nxt[c];
      if (c < 0) return false;
      const t = toks[c];
      if (t.t === "punct" && (t.v === "(" || t.v === ";")) return false;
      if (up(t) === "TABLE") return true;
    }
    return false;
  };

  const detectClause = (
    i: number,
    f: Frame,
    upper: string,
    prevUp: string,
    wasStart: boolean,
  ): { name: string; idxs: number[] } | null => {
    const idxs = [i];
    const adj = (k: number): number => (k + 1 < n && !isComment(toks[k + 1]) ? k + 1 : -1);
    const w1i = adj(i);
    const w1 = w1i >= 0 ? up(toks[w1i]) : "";
    if (upper === "GROUP" || upper === "ORDER") {
      if (w1 === "BY" && prevUp !== "WITHIN") {
        idxs.push(w1i);
        return { name: upper + " BY", idxs };
      }
      return null;
    }
    if (upper === "UNION" || upper === "INTERSECT" || upper === "EXCEPT" || upper === "MINUS") {
      if (w1 === "ALL" || w1 === "DISTINCT") idxs.push(w1i);
      return { name: "SETOP", idxs };
    }
    if (upper === "DELETE") {
      if (prevUp === "ON") return null;
      if (w1 === "FROM") idxs.push(w1i);
      return { name: "DELETE", idxs };
    }
    if (upper === "REPLACE") return w1 === "INTO" ? { name: "INSERT", idxs } : null;
    if (upper === "UPDATE") return ["FOR", "DO", "KEY", "ON"].includes(prevUp) ? null : { name: "UPDATE", idxs };
    if (upper === "FROM") return prevUp === "DISTINCT" ? null : { name: "FROM", idxs };
    if (upper === "WITH") return wasStart ? { name: "WITH", idxs } : null;
    if (upper === "ON") {
      if (w1 === "CONFLICT") {
        idxs.push(w1i);
        return { name: "ON CONFLICT", idxs };
      }
      if (w1 === "DUPLICATE") {
        const w2i = adj(w1i);
        const w3i = w2i >= 0 ? adj(w2i) : -1;
        if (w2i >= 0 && w3i >= 0 && up(toks[w2i]) === "KEY" && up(toks[w3i]) === "UPDATE") {
          idxs.push(w1i, w2i, w3i);
          return { name: "ON DUPLICATE KEY UPDATE", idxs };
        }
      }
      return null;
    }
    if (upper === "FOR") {
      if (w1 === "UPDATE" || w1 === "SHARE") {
        idxs.push(w1i);
        return { name: "FOR", idxs };
      }
      return null;
    }
    if (upper === "WHEN") return f.cases.length === 0 ? { name: "WHEN", idxs } : null;
    if (SIMPLE_CLAUSES.has(upper)) return { name: upper, idxs };
    if (JOIN_WORDS.has(upper)) {
      const j = joinChain(i);
      if (j >= 0) {
        for (let k = i + 1; k <= j; k++) idxs.push(k);
        return { name: "JOIN", idxs };
      }
    }
    return null;
  };

  /* ── comments ──────────────────────────────────────────────────────── */

  const handleComment = (tk: Tok): void => {
    if (o.stripComments) return;
    if (pendingGap && tk.br) applyGap();
    if (tk.br && !out.blank) out.nl(out.lvl);
    emit(tk.v, true);
    if (tk.t === "lcomment" || tk.br) out.nl(out.lvl);
  };

  /* ── main loop ─────────────────────────────────────────────────────── */

  for (let i = 0; i < n; i++) {
    const tk = toks[i];
    if (isComment(tk)) {
      handleComment(tk);
      continue;
    }
    if (pendingGap) applyGap();

    const f = top();
    const wasStart = f.stmtStart;
    f.stmtStart = false;
    const upper = tk.t === "word" ? tk.v.toUpperCase() : "";
    const prevUp = up(prev);
    const nextTok = tokAt(L.nxt[i]);

    /* clause keywords */
    if (tk.t === "word" && f.kind !== "inline") {
      const c = detectClause(i, f, upper, prevUp, wasStart);
      if (c) {
        const lastIdx = c.idxs[c.idxs.length - 1];
        const text = applyCase(c.idxs.map((k) => toks[k].v).join(" "), o.keywordCase);
        out.nl(f.lvl);
        emit(text, false);
        f.clause = c.name;
        f.inJoin = c.name === "JOIN";
        f.onUsed = false;
        f.between = false;
        f.pendingBreak = null;
        f.condBreak = false;
        f.commaMode = "inline";
        f.allowMods = false;
        const info = scan(lastIdx + 1);
        if (LIST_CLAUSES.has(c.name.replace(/ /g, "_"))) {
          if (info.commas > 0) {
            f.commaMode = "list";
            f.pendingBreak = f.lvl + 1;
            f.allowMods = c.name === "SELECT";
          }
        } else if (COND_CLAUSES.has(c.name)) {
          f.condBreak = o.breakBoolean && info.bools > 0;
          if (f.condBreak) f.pendingBreak = f.lvl + 1;
        } else if (c.name === "WITH") {
          f.commaMode = "with";
        } else if (c.name === "CREATE") {
          f.createTable = hasTableKw(lastIdx);
        }
        i = lastIdx;
        prev = toks[lastIdx];
        continue;
      }
    }

    /* deferred line break (after list/condition clause keywords and commas) */
    if (f.pendingBreak !== null && !(tk.t === "punct" && (tk.v === ")" || tk.v === ";"))) {
      const isMod =
        f.allowMods &&
        ((tk.t === "word" &&
          (upper === "DISTINCT" || upper === "ALL" || upper === "TOP" || upper === "PERCENT" || (upper === "ON" && prevUp === "DISTINCT"))) ||
          (tk.t === "punct" && tk.v === "(" && (prevUp === "TOP" || prevUp === "ON")) ||
          (tk.t === "number" && prevUp === "TOP"));
      if (!isMod) {
        out.nl(f.pendingBreak);
        f.pendingBreak = null;
        tight = false;
      }
    }

    if (tk.t === "punct") {
      const v = tk.v;
      if (v === "(") {
        let sp = true;
        if (prev) {
          if (prev.t === "word") sp = PAREN_KW.has(prevUp) ? true : tk.sp;
          else if (prev.t === "ident" || prev.t === "param" || prev.v === ")" || prev.v === "]") sp = tk.sp;
        }
        const nu = up(nextTok);
        if (nu === "SELECT" || nu === "WITH" || nu === "VALUES") {
          emit("(", sp);
          tight = true;
          const base = out.lvl;
          stack.push(newFrame("sub", base + 1, base));
          out.nl(base + 1);
        } else {
          const close = matchParen(i);
          let broken = false;
          if (close > 0 && !oneLine) {
            const isCreate = f.kind !== "inline" && f.clause === "CREATE" && f.createTable;
            if (isCreate) f.createTable = false;
            const { len } = span(i, close);
            const commas = commasIn(i, close);
            broken = isCreate || (maxWidth > 0 && commas > 0 && out.cur.length + len + 2 > maxWidth);
          }
          emit("(", sp);
          tight = true;
          const base = out.lvl;
          const nf = newFrame("inline", base + 1, base);
          nf.broken = broken;
          if (broken) nf.pendingBreak = base + 1;
          stack.push(nf);
        }
      } else if (v === ")") {
        if (stack.length > 1) {
          const fr = stack.pop() as Frame;
          if (fr.kind === "sub" || fr.broken) out.nl(fr.closeLvl);
          emit(")", false, true);
        } else {
          emit(")", false, true);
        }
        tight = false;
      } else if (v === ",") {
        const mode: Frame["commaMode"] = f.bracket > 0 ? "inline" : f.kind === "inline" ? (f.broken ? "list" : "inline") : f.commaMode;
        const lv = f.kind === "inline" || mode === "with" ? f.lvl : f.lvl + 1;
        if (mode === "inline") {
          emit(",", false, true);
        } else if (o.commaStyle === "leading") {
          out.nl(lv);
          emit(",", false, true);
        } else {
          emit(",", false, true);
          f.pendingBreak = lv;
          f.allowMods = false;
        }
      } else if (v === ";") {
        while (stack.length > 1) stack.pop();
        const r = top();
        emit(";", false, true);
        r.clause = "";
        r.stmtStart = true;
        r.inJoin = false;
        r.onUsed = false;
        r.pendingBreak = null;
        r.commaMode = "inline";
        r.condBreak = false;
        r.cases = [];
        r.bracket = 0;
        r.between = false;
        pendingGap = true;
        tight = false;
      } else if (v === ".") {
        emit(".", false, true);
        tight = true;
      } else if (v === "[") {
        const attach =
          prev !== null &&
          ((prev.t === "word" && !PAREN_KW.has(prevUp)) || prev.t === "ident" || prev.t === "param" || prev.v === ")" || prev.v === "]");
        if (attach) emit("[", false, true);
        else emit("[", true);
        f.bracket++;
        tight = true;
      } else {
        emit("]", false, true);
        f.bracket = Math.max(0, f.bracket - 1);
      }
    } else if (tk.t === "word") {
      const styled = styleWord(toks, L, i, o);
      if (upper === "CASE") {
        const e = matchCase(i);
        let broken = false;
        if (e > 0 && !oneLine) {
          const { len, comments } = span(i, e);
          broken = comments || len > 60 || (maxWidth > 0 && out.cur.length + len > maxWidth);
        }
        f.cases.push({ lvl: out.lvl, broken });
        emit(styled);
      } else if ((upper === "WHEN" || upper === "ELSE") && f.cases.length > 0) {
        const c = f.cases[f.cases.length - 1];
        if (c.broken) out.nl(c.lvl + 1);
        emit(styled);
      } else if (upper === "END" && f.cases.length > 0) {
        const c = f.cases.pop() as CaseCtx;
        if (c.broken) out.nl(c.lvl);
        emit(styled);
      } else if (upper === "BETWEEN") {
        f.between = true;
        emit(styled);
      } else if (upper === "AND" && f.between) {
        f.between = false;
        emit(styled);
      } else if ((upper === "AND" || upper === "OR") && f.kind !== "inline" && f.condBreak && f.cases.length === 0) {
        out.nl(f.lvl + 1);
        emit(styled, false);
      } else if (upper === "ON" && f.kind !== "inline" && f.inJoin && !f.onUsed) {
        const info = scan(i + 1);
        f.onUsed = true;
        f.condBreak = o.breakBoolean && info.bools > 0;
        if (f.condBreak) out.nl(f.lvl + 1);
        emit(styled);
      } else {
        emit(styled);
      }
    } else if (tk.t === "op") {
      const v = tk.v;
      if (v === "::" || v === ":") {
        emit(v, false, true);
        tight = true;
      } else if (v === "->" || v === "->>" || v === "#>" || v === "#>>") {
        const tl = !tk.sp;
        emit(v, !tl, tl);
        tight = nextTok ? !nextTok.sp : false;
      } else if (
        (v === "-" || v === "+") &&
        (prev === null || prev.t === "op" || prev.v === "(" || prev.v === "," || prev.v === "[" || prev.v === ";" || (prev.t === "word" && UNARY_AFTER.has(prevUp)))
      ) {
        emit(v);
        tight = true;
      } else {
        emit(v);
      }
    } else {
      emit(tk.v);
    }
    prev = tk;
  }

  return out.finish();
}

/* ════════════════════════════════════════════════════════════════════════
   Minifier
   ════════════════════════════════════════════════════════════════════════ */

const toBlockComment = (v: string): string => {
  const body = v.replace(/^(--|#)\s?/, "").replace(/\*\//g, "* /").replace(/\s+$/, "");
  return body ? `/* ${body} */` : "/* */";
};

const softComments = (t: Tok): Tok => (t.t === "lcomment" ? { ...t, t: "bcomment", v: toBlockComment(t.v) } : t);

const wordish = (t: Tok): boolean => t.t === "word" || t.t === "number" || t.t === "param" || t.t === "ident" || t.t === "string";

function needsSpace(a: Tok, b: Tok): boolean {
  if (b.t === "punct" && (b.v === "," || b.v === ")" || b.v === ";" || b.v === "." || b.v === "]")) return false;
  if (a.t === "punct" && (a.v === "(" || a.v === "." || a.v === "[")) return false;
  if (isComment(a) || isComment(b)) return true;
  if (a.t === "op" && b.t === "op") return true;
  if (a.t === "punct" && a.v === ")" && wordish(b)) return true;
  if (wordish(a) && wordish(b)) return true;
  return false;
}

function minifyTokens(toks: Tok[], o: Options): string {
  const L = links(toks);
  let res = "";
  let prev: Tok | null = null;
  for (let i = 0; i < toks.length; i++) {
    const raw = toks[i];
    let t = raw;
    if (isComment(raw)) {
      if (o.stripComments) continue;
      t = softComments(raw);
    }
    const text = t.t === "word" ? styleWord(toks, L, i, o) : t.v;
    if (prev && needsSpace(prev, t)) res += " ";
    res += text;
    if (t.t === "punct" && t.v === ";") {
      res += "\n";
      prev = null;
    } else {
      prev = t;
    }
  }
  return res.replace(/\s+$/, "");
}

/* ════════════════════════════════════════════════════════════════════════
   Analysis (statements, lint)
   ════════════════════════════════════════════════════════════════════════ */

interface Issue {
  level: "error" | "warn" | "info";
  msg: string;
  line: number;
}

function splitStatements(toks: Tok[]): Tok[][] {
  const res: Tok[][] = [];
  let cur: Tok[] = [];
  let d = 0;
  for (const t of toks) {
    if (isComment(t)) continue;
    if (t.t === "punct") {
      if (t.v === "(") d++;
      else if (t.v === ")") d = Math.max(0, d - 1);
      else if (t.v === ";" && d === 0) {
        if (cur.length) res.push(cur);
        cur = [];
        continue;
      }
    }
    cur.push(t);
  }
  if (cur.length) res.push(cur);
  return res;
}

function stmtKind(st: Tok[]): string {
  const first = up(st[0]);
  if (first !== "WITH") return first || (st[0].v === "(" ? "SELECT" : "OTHER");
  let d = 0;
  for (const t of st) {
    if (t.t === "punct" && t.v === "(") d++;
    else if (t.t === "punct" && t.v === ")") d--;
    else if (d === 0 && t.t === "word") {
      const u = t.v.toUpperCase();
      if (u === "SELECT" || u === "INSERT" || u === "UPDATE" || u === "DELETE" || u === "MERGE") return u;
    }
  }
  return "WITH";
}

function makeLineOf(src: string): (pos: number) => number {
  const nls: number[] = [];
  for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) nls.push(i);
  return (pos: number) => {
    let lo = 0;
    let hi = nls.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (nls[mid] < pos) lo = mid + 1;
      else hi = mid;
    }
    return lo + 1;
  };
}

const CLAUSE_AFTER_COMMA = set("FROM WHERE GROUP ORDER HAVING LIMIT UNION INTERSECT EXCEPT");

function analyze(toks: Tok[], sts: Tok[][], src: string): Issue[] {
  const issues: Issue[] = [];
  const lineOf = makeLineOf(src);
  const add = (level: Issue["level"], msg: string, pos: number) => {
    if (issues.length < 60) issues.push({ level, msg, line: lineOf(pos) });
  };

  const opens: Tok[] = [];
  for (const t of toks) {
    if (t.t !== "punct") continue;
    if (t.v === "(") opens.push(t);
    else if (t.v === ")") {
      if (opens.length) opens.pop();
      else add("error", "Unmatched closing parenthesis.", t.s);
    }
  }
  for (const t of opens) add("error", "Parenthesis is never closed.", t.s);

  for (const st of sts) {
    const kind = stmtKind(st);
    if ((kind === "UPDATE" || kind === "DELETE") && !st.some((t) => up(t) === "WHERE")) {
      add("warn", `${kind} has no WHERE clause and will affect every row.`, st[0].s);
    }
    for (let k = 0; k < st.length; k++) {
      const t = st[k];
      const p = k > 0 ? st[k - 1] : null;
      const nx = k + 1 < st.length ? st[k + 1] : null;
      if (t.t === "op" && t.v === "*" && p && nx) {
        const pu = up(p);
        if ((pu === "SELECT" || pu === "DISTINCT" || p.v === ",") && (up(nx) === "FROM" || nx.v === ",")) {
          add("info", "SELECT * returns every column; list the columns you need in production queries.", t.s);
        }
      }
      if (t.t === "op" && (t.v === "=" || t.v === "<>" || t.v === "!=") && up(nx) === "NULL") {
        add("warn", `"${t.v} NULL" is never true; use IS NULL or IS NOT NULL.`, t.s);
      }
      if (t.t === "punct" && t.v === "," && nx && (nx.v === ")" || CLAUSE_AFTER_COMMA.has(up(nx)))) {
        add("error", "Trailing comma before " + (nx.v === ")" ? "a closing parenthesis." : `${up(nx)}.`), t.s);
      }
      const u = up(t);
      if ((u === "LIKE" || u === "ILIKE") && nx && nx.t === "string" && /^[EeNn]?'%/.test(nx.v)) {
        add("info", "A leading wildcard in LIKE usually prevents index use.", nx.s);
      }
      if (u === "NOT" && up(nx) === "IN" && k + 3 < st.length && st[k + 2].v === "(" && up(st[k + 3]) === "SELECT") {
        add("info", "NOT IN with a subquery returns nothing if the subquery yields NULL; consider NOT EXISTS.", t.s);
      }
    }
  }
  return issues;
}

/* ════════════════════════════════════════════════════════════════════════
   Pipeline
   ════════════════════════════════════════════════════════════════════════ */

type Outcome =
  | {
      ok: true;
      output: string;
      issues: Issue[];
      statements: number;
      kinds: [string, number][];
      ms: number;
      inBytes: number;
      outBytes: number;
      inLines: number;
      outLines: number;
    }
  | { ok: false; error: string; line: number; col: number; pos: number };

const byteLen = (s: string): number => new TextEncoder().encode(s).length;

function execute(source: string, o: Options): Outcome {
  try {
    const t0 = performance.now();
    const raw = tokenize(source, o.dialect);
    let output: string;
    if (o.mode === "minify") output = minifyTokens(raw, o);
    else if (o.mode === "single") output = formatTokens(raw.map(softComments), o, true);
    else output = formatTokens(raw, o, false);
    const sts = splitStatements(raw);
    const issues = analyze(raw, sts, source);
    const counts = new Map<string, number>();
    for (const st of sts) {
      const k = stmtKind(st);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    const kinds = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
    return {
      ok: true,
      output,
      issues,
      statements: sts.length,
      kinds,
      ms: performance.now() - t0,
      inBytes: byteLen(source),
      outBytes: byteLen(output),
      inLines: source.split("\n").length,
      outLines: output.split("\n").length,
    };
  } catch (e) {
    if (e instanceof SqlError) {
      let line = 1;
      let last = -1;
      for (let i = 0; i < e.pos && i < source.length; i++) {
        if (source.charCodeAt(i) === 10) {
          line++;
          last = i;
        }
      }
      return { ok: false, error: e.message, line, col: e.pos - last, pos: e.pos };
    }
    return { ok: false, error: e instanceof Error ? e.message : "Could not format this SQL.", line: 1, col: 1, pos: 0 };
  }
}

/* ════════════════════════════════════════════════════════════════════════
   Output helpers
   ════════════════════════════════════════════════════════════════════════ */

function highlight(text: string, dialect: Dialect): ReactNode[] {
  if (text.length > 250000) return [text];
  let toks: Tok[];
  try {
    toks = tokenize(text, dialect);
  } catch {
    return [text];
  }
  const L = links(toks);
  const nodes: ReactNode[] = [];
  let pos = 0;
  toks.forEach((t, i) => {
    if (t.s > pos) nodes.push(text.slice(pos, t.s));
    let cls = "";
    if (t.t === "lcomment" || t.t === "bcomment") cls = "c";
    else if (t.t === "string") cls = "s";
    else if (t.t === "number") cls = "n";
    else if (t.t === "param") cls = "p";
    else if (t.t === "ident") cls = "i";
    else if (t.t === "op") cls = "o";
    else if (t.t === "word") {
      const pi = L.prv[i];
      const afterDot = pi >= 0 && toks[pi].t === "punct" && toks[pi].v === ".";
      if (!afterDot) {
        if (isFuncAt(toks, L, i)) cls = "f";
        else if (KEYWORDS.has(t.v.toUpperCase())) cls = "k";
      }
    }
    if (cls) nodes.push(<span key={i} className={cls}>{t.v}</span>);
    else nodes.push(t.v);
    pos = t.e;
  });
  if (pos < text.length) nodes.push(text.slice(pos));
  return nodes;
}

function wrapFor(text: string, as: CopyAs): string {
  switch (as) {
    case "js":
      return "`" + text.replace(/\\/g, "\\\\").replace(/`/g, "\\`").replace(/\$\{/g, "\\${") + "`";
    case "json":
      return JSON.stringify(text);
    case "python":
      return '"""' + text.replace(/\\/g, "\\\\").replace(/"""/g, '\\"\\"\\"') + '"""';
    default:
      return text;
  }
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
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
}

const numbers = (count: number): string => {
  const c = Math.min(Math.max(count, 1), 30000);
  let s = "";
  for (let i = 1; i <= c; i++) s += i + (i < c ? "\n" : "");
  return s;
};

const fmtBytes = (b: number): string => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(2)} MB`);

const SAMPLES: { label: string; sql: string }[] = [
  {
    label: "Joins, grouping & filters",
    sql: "select u.id,u.name,count(o.id) as orders,sum(o.total) total from users u left join orders o on o.user_id=u.id and o.status='paid' where u.active=true and u.created_at>='2024-01-01' and u.country in ('IN','US','GB') group by u.id,u.name having count(o.id)>0 order by total desc limit 20;",
  },
  {
    label: "CTE + window functions",
    sql: "with monthly as (select date_trunc('month',created_at) as month,sum(amount) as revenue from payments where status='succeeded' group by 1), ranked as (select month,revenue,lag(revenue) over (order by month) as prev_revenue,rank() over (order by revenue desc) as rnk from monthly) select month,revenue,round((revenue-prev_revenue)/nullif(prev_revenue,0)*100,2) as growth_pct,rnk from ranked order by month;",
  },
  {
    label: "CASE & subquery",
    sql: "select p.id,p.title,case when p.stock=0 then 'out of stock' when p.stock<10 then 'low' else 'ok' end as stock_level,(select avg(r.rating) from reviews r where r.product_id=p.id) as avg_rating from products p where p.id not in (select product_id from discontinued) and p.price between 10 and 100 -- price band\norder by avg_rating desc nulls last;",
  },
  {
    label: "INSERT & upsert",
    sql: "insert into users (id,name,email,created_at) values (1,'Asha','asha@example.com',now()),(2,'Ravi','ravi@example.com',now()) on conflict (id) do update set name=excluded.name,email=excluded.email returning id;",
  },
  {
    label: "UPDATE & DELETE",
    sql: "update accounts set balance=balance-100,updated_at=now() where id=42 and balance>=100;\ndelete from sessions where expires_at<now() or revoked=true;",
  },
  {
    label: "CREATE TABLE",
    sql: "create table if not exists invoices (id bigserial primary key,customer_id bigint not null references customers(id) on delete cascade,total numeric(12,2) not null default 0,status varchar(20) not null check (status in ('draft','sent','paid')),created_at timestamptz not null default now());",
  },
];

/* ════════════════════════════════════════════════════════════════════════
   UI atoms
   ════════════════════════════════════════════════════════════════════════ */

function Seg<T extends string | number>(props: {
  value: T;
  options: { v: T; l: string }[];
  onChange: (v: T) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <div className={`sqlf-seg${props.disabled ? " is-disabled" : ""}`} role="radiogroup" aria-label={props.label}>
      {props.options.map((opt) => (
        <button
          key={String(opt.v)}
          type="button"
          role="radio"
          aria-checked={opt.v === props.value}
          disabled={props.disabled}
          className={opt.v === props.value ? "on" : ""}
          onClick={() => props.onChange(opt.v)}
        >
          {opt.l}
        </button>
      ))}
    </div>
  );
}

function Switch(props: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string; disabled?: boolean }) {
  return (
    <label className={`sqlf-switch${props.disabled ? " is-disabled" : ""}`}>
      <input type="checkbox" checked={props.checked} disabled={props.disabled} onChange={(e) => props.onChange(e.target.checked)} />
      <span className="sqlf-track" aria-hidden="true" />
      <span className="sqlf-switch-text">
        <b>{props.label}</b>
        {props.hint && <small>{props.hint}</small>}
      </span>
    </label>
  );
}

function OptGroup(props: { title: string; children: ReactNode }) {
  return (
    <div className="sqlf-optgroup">
      <h4>{props.title}</h4>
      {props.children}
    </div>
  );
}

function Row(props: { label: string; children: ReactNode }) {
  return (
    <div className="sqlf-row">
      <span>{props.label}</span>
      {props.children}
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════
   Component
   ════════════════════════════════════════════════════════════════════════ */

interface Status {
  text: string;
  error?: boolean;
}

export default function SqlFormatter() {
  const [input, setInput] = useState("");
  const [opts, setOpts] = useState<Options>(DEFAULTS);
  const [applied, setApplied] = useState<{ input: string; opts: Options } | null>(null);
  const [debounced, setDebounced] = useState("");
  const [highlightOn, setHighlightOn] = useState(true);
  const [copyAs, setCopyAs] = useState<CopyAs>("plain");
  const [status, setStatus] = useState<Status>({ text: "" });
  const [fileName, setFileName] = useState("");
  const [showOpts, setShowOpts] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const inGutter = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const setOpt = <K extends keyof Options>(k: K, v: Options[K]) => setOpts((o) => ({ ...o, [k]: v }));

  /* settings persistence (SQL itself is never stored) */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setOpts(sanitize(JSON.parse(raw)));
    } catch {
      /* ignore */
    }
    setLoaded(true);
  }, []);
  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(opts));
    } catch {
      /* ignore */
    }
  }, [opts, loaded]);

  /* debounce typing */
  useEffect(() => {
    const t = setTimeout(() => setDebounced(input), input.length > 50000 ? 500 : 180);
    return () => clearTimeout(t);
  }, [input]);

  /* status auto-clear */
  useEffect(() => {
    if (!status.text) return;
    const t = setTimeout(() => setStatus({ text: "" }), 2600);
    return () => clearTimeout(t);
  }, [status]);

  const jobInput = opts.autoFormat ? debounced : applied ? applied.input : "";
  const jobOpts: Options | null = opts.autoFormat ? opts : applied ? applied.opts : null;
  const result = useMemo<Outcome | null>(() => {
    if (!jobOpts || !jobInput.trim()) return null;
    return execute(jobInput, jobOpts);
  }, [jobInput, jobOpts]);

  const stale = !opts.autoFormat && applied !== null && applied.opts !== opts;
  const outText = result && result.ok ? result.output : "";
  const shownDialect = jobOpts ? jobOpts.dialect : opts.dialect;
  const highlighted = useMemo(() => (outText && highlightOn ? highlight(outText, shownDialect) : null), [outText, highlightOn, shownDialect]);
  const inNums = useMemo(() => numbers(input ? input.split("\n").length : 1), [input]);
  const outNums = useMemo(() => numbers(outText ? outText.split("\n").length : 1), [outText]);
  const inputStats = useMemo(() => ({ lines: input ? input.split("\n").length : 0, chars: input.length }), [input]);

  const beautify = opts.mode === "beautify";

  /* ── actions ── */
  const formatNow = () => {
    if (!input.trim()) {
      setStatus({ text: "Paste or type some SQL first.", error: true });
      return;
    }
    setApplied({ input, opts });
    setDebounced(input);
  };

  const copy = async () => {
    if (!outText) return;
    const ok = await writeClipboard(wrapFor(outText, copyAs));
    setStatus(ok ? { text: copyAs === "plain" ? "Copied to clipboard." : "Copied as a string literal." } : { text: "Clipboard access is unavailable in this browser.", error: true });
  };

  const download = () => {
    if (!outText) return;
    const base = fileName.replace(/\.[^.]+$/, "") || "query";
    const name = opts.mode === "minify" ? `${base}.min.sql` : `${base}.formatted.sql`;
    const url = URL.createObjectURL(new Blob([outText + "\n"], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus({ text: `Downloaded ${name}.` });
  };

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        setStatus({ text: "Clipboard is empty.", error: true });
        return;
      }
      setInput(text);
      setFileName("");
    } catch {
      setStatus({ text: "Clipboard read was blocked. Paste with Ctrl/Cmd+V instead.", error: true });
    }
  };

  const loadFile = async (file: File) => {
    if (file.size > 5 * 1024 * 1024) {
      setStatus({ text: "File is larger than 5 MB.", error: true });
      return;
    }
    try {
      const text = await file.text();
      setInput(text);
      setFileName(file.name);
      setStatus({ text: `Loaded ${file.name}.` });
    } catch {
      setStatus({ text: "Could not read that file.", error: true });
    }
  };

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (f) void loadFile(f);
  };

  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) void loadFile(f);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      formatNow();
    }
  };

  const jumpToError = () => {
    if (!result || result.ok || !taRef.current) return;
    const ta = taRef.current;
    ta.focus();
    ta.setSelectionRange(result.pos, Math.min(result.pos + 1, ta.value.length));
    ta.scrollTop = Math.max(0, (result.line - 3) * 20);
  };

  const reset = () => {
    setInput("");
    setApplied(null);
    setDebounced("");
    setOpts(DEFAULTS);
    setFileName("");
    setStatus({ text: "" });
    setCopyAs("plain");
    setHighlightOn(true);
  };

  /* ── render ── */
  const delta = result && result.ok && result.inBytes > 0 ? Math.round(((result.outBytes - result.inBytes) / result.inBytes) * 100) : 0;

  return (
    <ToolShell title="SQL Formatter" wide onReset={reset}>
      <div className="sqlf" onKeyDown={onKey}>
        <style>{STYLES}</style>

        <div className="sqlf-hero">
          <div>
            <span className="sqlf-eyebrow">SQL FORMATTER · PRIVATE BY DESIGN</span>
            <h2>Beautify, minify and lint SQL without leaving the page.</h2>
            <p>Five dialects, readable CTEs, joins, CASE and subqueries, a one-click minifier, instant lint hints, and copy-ready string literals for your code. Your SQL never leaves this browser tab.</p>
          </div>
          <div className="sqlf-badges">
            <span className="sqlf-badge live"><i />Runs locally</span>
            <span className="sqlf-badge">Auto-format</span>
            <span className="sqlf-badge">Ctrl / ⌘ + Enter</span>
          </div>
        </div>

        <div className="sqlf-bar">
          <Seg
            label="Output mode"
            value={opts.mode}
            onChange={(v) => setOpt("mode", v)}
            options={[
              { v: "beautify", l: "Beautify" },
              { v: "single", l: "Single line" },
              { v: "minify", l: "Minify" },
            ]}
          />
          <label className="sqlf-sel">
            <span>Dialect</span>
            <select className="tool-input" value={opts.dialect} onChange={(e) => setOpt("dialect", e.target.value as Dialect)}>
              <option value="standard">Standard SQL</option>
              <option value="postgres">PostgreSQL</option>
              <option value="mysql">MySQL / MariaDB</option>
              <option value="mssql">SQL Server (T-SQL)</option>
              <option value="sqlite">SQLite</option>
            </select>
          </label>
          <label className="sqlf-sel">
            <span>Examples</span>
            <select
              className="tool-input"
              value=""
              onChange={(e) => {
                const s = SAMPLES[Number(e.target.value)];
                if (s) {
                  setInput(s.sql);
                  setFileName("");
                }
              }}
            >
              <option value="">Load an example…</option>
              {SAMPLES.map((s, i) => (
                <option key={s.label} value={i}>{s.label}</option>
              ))}
            </select>
          </label>
          <button type="button" className="sqlf-ghost" aria-expanded={showOpts} onClick={() => setShowOpts((v) => !v)}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" />
              <circle cx="16" cy="6" r="2" />
              <circle cx="10" cy="12" r="2" />
              <circle cx="18" cy="18" r="2" />
            </svg>
            Options
          </button>
        </div>

        {showOpts && (
          <div className="sqlf-opts">
            <OptGroup title="Layout">
              <Row label="Indent">
                <Seg label="Indent size" disabled={!beautify} value={opts.indent} onChange={(v) => setOpt("indent", v)} options={[{ v: 2, l: "2" }, { v: 4, l: "4" }, { v: 8, l: "8" }, { v: 0, l: "Tab" }]} />
              </Row>
              <Row label="Wrap at">
                <Seg label="Maximum line width" disabled={!beautify} value={opts.maxWidth} onChange={(v) => setOpt("maxWidth", v)} options={[{ v: 0, l: "Off" }, { v: 60, l: "60" }, { v: 80, l: "80" }, { v: 100, l: "100" }, { v: 120, l: "120" }]} />
              </Row>
              <Row label="Blank lines between statements">
                <Seg label="Blank lines between statements" disabled={!beautify} value={opts.linesBetween} onChange={(v) => setOpt("linesBetween", v)} options={[{ v: 0, l: "0" }, { v: 1, l: "1" }, { v: 2, l: "2" }]} />
              </Row>
            </OptGroup>
            <OptGroup title="Style">
              <Row label="Keywords">
                <Seg label="Keyword case" value={opts.keywordCase} onChange={(v) => setOpt("keywordCase", v)} options={[{ v: "upper", l: "UPPER" }, { v: "lower", l: "lower" }, { v: "preserve", l: "Keep" }]} />
              </Row>
              <Row label="Functions">
                <Seg label="Function name case" value={opts.functionCase} onChange={(v) => setOpt("functionCase", v)} options={[{ v: "upper", l: "UPPER" }, { v: "lower", l: "lower" }, { v: "preserve", l: "Keep" }]} />
              </Row>
              <Row label="Commas">
                <Seg label="Comma placement" disabled={!beautify} value={opts.commaStyle} onChange={(v) => setOpt("commaStyle", v)} options={[{ v: "trailing", l: "Trailing" }, { v: "leading", l: "Leading" }]} />
              </Row>
            </OptGroup>
            <OptGroup title="Behavior">
              <Switch checked={opts.breakBoolean} disabled={!beautify} onChange={(v) => setOpt("breakBoolean", v)} label="AND / OR on new lines" hint="Splits WHERE, HAVING and ON conditions" />
              <Switch checked={opts.stripComments} onChange={(v) => setOpt("stripComments", v)} label="Remove comments" hint="Drops -- and /* */ comments" />
              <Switch checked={opts.autoFormat} onChange={(v) => setOpt("autoFormat", v)} label="Format as I type" hint="Turn off to format on demand" />
            </OptGroup>
          </div>
        )}

        <div className="sqlf-grid">
          <section className="sqlf-card" onDragOver={(e) => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={onDrop}>
            <div className="sqlf-card-h">
              <h3>SQL source</h3>
              <div className="sqlf-tools">
                <button type="button" className="sqlf-chip" onClick={() => fileRef.current?.click()}>Upload</button>
                <button type="button" className="sqlf-chip" onClick={() => void paste()}>Paste</button>
                <button type="button" className="sqlf-chip" disabled={!input} onClick={() => { setInput(""); setFileName(""); taRef.current?.focus(); }}>Clear</button>
                <input ref={fileRef} type="file" accept=".sql,.txt,.ddl,.dml,text/plain" hidden onChange={onFile} />
              </div>
            </div>
            <div className={`sqlf-editor${dragging ? " is-drag" : ""}`}>
              <div className="sqlf-gutter" ref={inGutter} aria-hidden="true"><pre>{inNums}</pre></div>
              <textarea
                ref={taRef}
                className="sqlf-ta"
                value={input}
                wrap="off"
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                aria-label="SQL source"
                placeholder={"SELECT id, name FROM users WHERE active = true;\n\n…or drop a .sql file here."}
                onChange={(e) => setInput(e.target.value)}
                onScroll={(e) => { if (inGutter.current) inGutter.current.scrollTop = e.currentTarget.scrollTop; }}
              />
              {dragging && <div className="sqlf-drop">Drop a .sql or .txt file</div>}
            </div>
            <div className="sqlf-meta">
              <span>{inputStats.lines} lines · {inputStats.chars.toLocaleString()} chars</span>
              {fileName && <span className="sqlf-file">{fileName}</span>}
              <span className="sqlf-grow" />
              <button type="button" className="sqlf-btn" onClick={formatNow}>
                {opts.mode === "minify" ? "Minify SQL" : opts.mode === "single" ? "Collapse to one line" : "Format SQL"}
              </button>
            </div>
          </section>

          <section className="sqlf-card">
            <div className="sqlf-card-h">
              <h3>{opts.mode === "minify" ? "Minified SQL" : opts.mode === "single" ? "Single-line SQL" : "Formatted SQL"}</h3>
              <div className="sqlf-tools">
                <button type="button" className={`sqlf-chip${highlightOn ? " on" : ""}`} aria-pressed={highlightOn} onClick={() => setHighlightOn((v) => !v)}>Highlight</button>
                <button type="button" className="sqlf-chip" disabled={!outText} onClick={() => { setInput(outText); setFileName(""); }}>Use as input</button>
              </div>
            </div>
            <div className="sqlf-outbox">
              {result && !result.ok ? (
                <div className="sqlf-error" role="alert">
                  <b>Can’t parse this SQL</b>
                  <p>{result.error} — line {result.line}, column {result.col}.</p>
                  <button type="button" className="sqlf-chip" onClick={jumpToError}>Show in editor</button>
                </div>
              ) : outText ? (
                <>
                  <div className="sqlf-gutter sqlf-gutter-out" aria-hidden="true"><pre>{outNums}</pre></div>
                  <pre className="sqlf-pre" tabIndex={0} aria-label="Formatted SQL output">{highlighted ?? outText}</pre>
                </>
              ) : (
                <div className="sqlf-empty">
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M8 6 3 12l5 6M16 6l5 6-5 6M14 4l-4 16" />
                  </svg>
                  <p>{!opts.autoFormat && !applied ? "Press Format SQL to see the result." : "Formatted SQL will appear here."}</p>
                </div>
              )}
            </div>
            <div className="sqlf-meta">
              <div className="sqlf-copyas" role="radiogroup" aria-label="Copy format">
                {([["plain", "SQL"], ["js", "JS"], ["json", "JSON"], ["python", "Python"]] as [CopyAs, string][]).map(([v, l]) => (
                  <button key={v} type="button" role="radio" aria-checked={copyAs === v} className={copyAs === v ? "on" : ""} onClick={() => setCopyAs(v)}>{l}</button>
                ))}
              </div>
              <span className="sqlf-grow" />
              <button type="button" className="sqlf-ghost" disabled={!outText} onClick={download}>Download</button>
              <button type="button" className="sqlf-btn" disabled={!outText} onClick={() => void copy()}>Copy result</button>
            </div>
            {stale && <p className="sqlf-note">Options changed — press the button to apply them.</p>}
          </section>
        </div>

        <div className="sqlf-status" role={status.error ? "alert" : "status"} aria-live="polite">
          {status.text && <span className={status.error ? "err" : "ok"}>{status.text}</span>}
        </div>

        {result && result.ok && (
          <section className="sqlf-insights">
            <div className="sqlf-stats">
              <div><small>Statements</small><b>{result.statements}</b></div>
              <div><small>Lines</small><b>{result.inLines} → {result.outLines}</b></div>
              <div><small>Size</small><b>{fmtBytes(result.inBytes)} → {fmtBytes(result.outBytes)}</b><em className={delta <= 0 ? "down" : "up"}>{delta > 0 ? "+" : ""}{delta}%</em></div>
              <div><small>Processed in</small><b>{result.ms < 1 ? "<1" : Math.round(result.ms)} ms</b></div>
            </div>
            {result.kinds.length > 0 && (
              <div className="sqlf-kinds">
                {result.kinds.map(([k, c]) => (
                  <span key={k} className="sqlf-kind">{k}<i>×{c}</i></span>
                ))}
              </div>
            )}
            <div className="sqlf-lint">
              <h3>Query review</h3>
              {result.issues.length === 0 ? (
                <p className="sqlf-clean">No common problems found. Quick checks cover unclosed parentheses, trailing commas, UPDATE/DELETE without WHERE, = NULL, SELECT * and leading-wildcard LIKE.</p>
              ) : (
                <ul>
                  {result.issues.map((it, k) => (
                    <li key={k} className={`sqlf-issue ${it.level}`}>
                      <b>{it.level === "error" ? "Error" : it.level === "warn" ? "Warning" : "Tip"}</b>
                      <span>{it.msg}</span>
                      <em>Line {it.line}</em>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}

        <p className="sqlf-foot">
          Everything runs in your browser: nothing is uploaded, executed or stored (only your option choices are remembered on this device). Formatting uses a dialect-aware tokenizer, not a full SQL parser, so it never validates against your schema. Review vendor-specific or procedural statements before running them.
        </p>
      </div>
    </ToolShell>
  );
}

/* ════════════════════════════════════════════════════════════════════════
   Styles (scoped to .sqlf) — brand: #ff5a1f / #e64a14
   ════════════════════════════════════════════════════════════════════════ */

const STYLES = `
.sqlf{--b1:#ff5a1f;--b2:#e64a14;--soft:rgba(255,90,31,.1);--card:#fff;--card2:#f6f3f1;--line:rgba(24,24,32,.12);--txt:#1a1a21;--mut:#6a6a77;--ok:#15803d;--warn:#b45309;--err:#dc2626;--info:#2563eb;--cbg:#fdfcfb;--cbg2:#f4f1ef;--cline:rgba(24,24,32,.12);--ctxt:#1a1a21;--cmut:#9a9aa8;color:var(--txt);display:flex;flex-direction:column;gap:18px;font-size:14px;line-height:1.5;text-align:left}
.sqlf *{box-sizing:border-box}
.sqlf button{font:inherit;cursor:pointer}
.sqlf button:disabled{cursor:not-allowed;opacity:.5}
.sqlf :focus-visible{outline:2px solid var(--b1);outline-offset:2px}

.sqlf-hero{display:flex;gap:20px;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;padding:22px 24px;border-radius:18px;border:1px solid var(--line);background:radial-gradient(120% 140% at 0% 0%,var(--soft),transparent 60%),var(--card)}
.sqlf-hero>div:first-child{flex:1 1 420px;min-width:0}
.sqlf-eyebrow{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.14em;color:var(--b1)}
.sqlf-hero h2{margin:6px 0 6px;font-size:clamp(20px,2.4vw,26px);line-height:1.2;letter-spacing:-.01em}
.sqlf-hero p{margin:0;color:var(--mut);max-width:70ch}
.sqlf-badges{display:flex;gap:8px;flex-wrap:wrap}
.sqlf-badge{display:inline-flex;align-items:center;gap:7px;padding:6px 12px;border-radius:999px;border:1px solid var(--line);background:var(--card2);font-size:12px;font-weight:600;color:var(--mut);white-space:nowrap}
.sqlf-badge.live{color:var(--b2);border-color:rgba(255,90,31,.35);background:var(--soft)}
.sqlf-badge i{width:7px;height:7px;border-radius:50%;background:var(--b1);box-shadow:0 0 0 0 rgba(255,90,31,.6);animation:sqlfpulse 2s infinite}
@keyframes sqlfpulse{70%{box-shadow:0 0 0 7px rgba(255,90,31,0)}100%{box-shadow:0 0 0 0 rgba(255,90,31,0)}}

.sqlf-bar{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end}
.sqlf-sel{display:flex;flex-direction:column;gap:4px;min-width:170px}
.sqlf-sel span{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--mut)}
.sqlf-sel select{width:100%;padding:9px 12px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--txt);font:inherit}
.sqlf-sel select:hover{border-color:rgba(255,90,31,.5)}
.sqlf-ghost{display:inline-flex;align-items:center;gap:8px;padding:9px 14px;border-radius:10px;border:1px solid var(--line);background:var(--card);color:var(--txt);font-weight:600}
.sqlf-ghost:hover:not(:disabled){border-color:var(--b1);color:var(--b2)}
.sqlf-bar>.sqlf-ghost{margin-left:auto}

.sqlf-seg{display:inline-flex;padding:3px;border-radius:11px;background:var(--card2);border:1px solid var(--line);gap:2px;flex-wrap:wrap}
.sqlf-seg button{border:0;background:transparent;color:var(--mut);padding:6px 12px;border-radius:8px;font-weight:600;font-size:13px;transition:all .15s}
.sqlf-seg button:hover:not(:disabled){color:var(--txt)}
.sqlf-seg button.on{background:linear-gradient(135deg,var(--b1),var(--b2));color:#fff;box-shadow:0 4px 12px rgba(255,90,31,.35)}
.sqlf-seg.is-disabled{opacity:.5}

.sqlf-opts{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px;padding:18px;border-radius:16px;border:1px solid var(--line);background:var(--card)}
.sqlf-optgroup{display:flex;flex-direction:column;gap:12px;min-width:0}
.sqlf-optgroup h4{margin:0;font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:var(--b1)}
.sqlf-row{display:flex;flex-direction:column;gap:5px}
.sqlf-row>span{font-size:12px;color:var(--mut);font-weight:600}
.sqlf-switch{display:flex;gap:12px;align-items:flex-start;cursor:pointer}
.sqlf-switch input{position:absolute;opacity:0;pointer-events:none}
.sqlf-track{flex:none;width:38px;height:22px;border-radius:999px;background:var(--card2);border:1px solid var(--line);position:relative;transition:all .18s;margin-top:1px}
.sqlf-track::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.35);transition:transform .18s}
.sqlf-switch input:checked+.sqlf-track{background:linear-gradient(135deg,var(--b1),var(--b2));border-color:transparent}
.sqlf-switch input:checked+.sqlf-track::after{transform:translateX(16px)}
.sqlf-switch input:focus-visible+.sqlf-track{outline:2px solid var(--b1);outline-offset:2px}
.sqlf-switch-text{display:flex;flex-direction:column;min-width:0}
.sqlf-switch-text b{font-size:13px}
.sqlf-switch-text small{color:var(--mut);font-size:12px}
.sqlf-switch.is-disabled{opacity:.5;cursor:not-allowed}

.sqlf-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
@media (max-width:980px){.sqlf-grid{grid-template-columns:minmax(0,1fr)}}
.sqlf-card{display:flex;flex-direction:column;gap:12px;padding:16px;border-radius:18px;border:1px solid var(--line);background:var(--card);min-width:0;box-shadow:0 1px 0 rgba(255,255,255,.04) inset,0 10px 30px -18px rgba(0,0,0,.35)}
.sqlf-card-h{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.sqlf-card-h h3{margin:0;font-size:15px}
.sqlf-tools{display:flex;gap:6px;flex-wrap:wrap}
.sqlf-chip{padding:6px 12px;border-radius:999px;border:1px solid var(--line);background:var(--card2);color:var(--txt);font-size:12px;font-weight:600}
.sqlf-chip:hover:not(:disabled){border-color:var(--b1);color:var(--b2)}
.sqlf-chip.on{background:var(--soft);border-color:rgba(255,90,31,.45);color:var(--b2)}

.sqlf-editor,.sqlf-outbox{position:relative;display:flex;height:430px;border-radius:14px;border:1px solid var(--cline);background:var(--cbg);overflow:hidden;color:var(--ctxt)}
.sqlf-outbox{overflow:auto}
.sqlf-editor:focus-within{border-color:var(--b1);box-shadow:0 0 0 3px rgba(255,90,31,.16)}
.sqlf-editor.is-drag{border-color:var(--b1);box-shadow:0 0 0 3px rgba(255,90,31,.25)}
.sqlf-gutter{flex:none;min-width:46px;overflow:hidden;background:var(--cbg2);border-right:1px solid var(--cline);color:var(--cmut);text-align:right;user-select:none;padding:14px 10px 40px 12px}
.sqlf-gutter pre{margin:0;font:12.5px/20px ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace}
.sqlf-gutter-out{position:sticky;left:0;overflow:visible;padding-bottom:14px;min-height:100%}
.sqlf-ta,.sqlf-pre{font:13px/20px ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;font-variant-ligatures:none;tab-size:2;white-space:pre;color:var(--ctxt);margin:0}
.sqlf .sqlf-ta{flex:1;min-width:0;border:0!important;outline:0!important;box-shadow:none!important;border-radius:0!important;resize:none;background:transparent!important;color:var(--ctxt)!important;padding:14px 16px;overflow:auto;caret-color:var(--b1)}
.sqlf-ta::placeholder{color:var(--cmut)}
.sqlf-ta::selection,.sqlf-pre ::selection{background:rgba(255,90,31,.35)}
.sqlf-pre{flex:1;padding:14px 16px;min-width:max-content;outline:0}
.sqlf-pre .k{color:#e64a14;font-weight:600}
.sqlf-pre .f{color:#0369a1}
.sqlf-pre .s{color:#15803d}
.sqlf-pre .n{color:#b45309}
.sqlf-pre .c{color:#8a8fa3;font-style:italic}
.sqlf-pre .p{color:#a21caf}
.sqlf-pre .i{color:#9a3412}
.sqlf-pre .o{color:#6b5a52}
.sqlf-drop{position:absolute;inset:0;display:grid;place-items:center;background:rgba(255,255,255,.92);color:var(--b2);font-weight:700;border:2px dashed var(--b1);border-radius:14px;pointer-events:none}
.sqlf-empty{margin:auto;display:flex;flex-direction:column;align-items:center;gap:8px;color:var(--cmut);text-align:center;padding:20px}
.sqlf-empty svg{color:var(--b1);opacity:.85}
.sqlf-empty p{margin:0}
.sqlf-error{margin:auto;max-width:420px;padding:20px;text-align:center;display:flex;flex-direction:column;gap:8px;align-items:center}
.sqlf-error b{color:var(--err);font-size:15px}
.sqlf-error p{margin:0;color:var(--ctxt)}

.sqlf-meta{display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:12px;color:var(--mut)}
.sqlf-grow{flex:1}
.sqlf-file{padding:2px 10px;border-radius:999px;background:var(--soft);color:var(--b2);font-weight:600;max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sqlf-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:10px 18px;border-radius:11px;border:0;color:#fff;font-weight:700;background:linear-gradient(135deg,var(--b1),var(--b2));box-shadow:0 8px 20px -6px rgba(255,90,31,.55);transition:transform .15s,box-shadow .15s,filter .15s}
.sqlf-btn:hover:not(:disabled){transform:translateY(-1px);filter:brightness(1.05);box-shadow:0 12px 24px -8px rgba(255,90,31,.65)}
.sqlf-btn:active:not(:disabled){transform:translateY(0)}
.sqlf-copyas{display:inline-flex;padding:3px;border-radius:10px;background:var(--card2);border:1px solid var(--line);gap:2px}
.sqlf-copyas button{border:0;background:transparent;color:var(--mut);padding:5px 10px;border-radius:7px;font-size:12px;font-weight:700}
.sqlf-copyas button.on{background:var(--soft);color:var(--b2)}
.sqlf-note{margin:0;font-size:12px;color:var(--warn)}

.sqlf-status{min-height:20px;margin-top:-6px}
.sqlf-status span{font-size:13px;font-weight:600}
.sqlf-status .ok{color:var(--ok)}
.sqlf-status .err{color:var(--err)}

.sqlf-insights{display:flex;flex-direction:column;gap:14px;padding:18px;border-radius:18px;border:1px solid var(--line);background:var(--card)}
.sqlf-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
.sqlf-stats>div{padding:12px 14px;border-radius:12px;background:var(--card2);border:1px solid var(--line);display:flex;flex-direction:column;gap:2px;min-width:0}
.sqlf-stats small{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:var(--mut);font-weight:700}
.sqlf-stats b{font-size:16px;overflow-wrap:anywhere}
.sqlf-stats em{font-style:normal;font-size:12px;font-weight:700}
.sqlf-stats em.down{color:var(--ok)}
.sqlf-stats em.up{color:var(--warn)}
.sqlf-kinds{display:flex;gap:8px;flex-wrap:wrap}
.sqlf-kind{display:inline-flex;gap:6px;align-items:baseline;padding:4px 11px;border-radius:999px;background:var(--soft);color:var(--b2);font-weight:700;font-size:12px;letter-spacing:.04em}
.sqlf-kind i{font-style:normal;opacity:.7}
.sqlf-lint h3{margin:0 0 8px;font-size:15px}
.sqlf-lint ul{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:8px}
.sqlf-clean{margin:0;color:var(--mut);padding:12px 14px;border-radius:12px;border:1px dashed var(--line)}
.sqlf-issue{display:grid;grid-template-columns:78px 1fr auto;gap:10px;align-items:baseline;padding:10px 14px;border-radius:12px;border:1px solid var(--line);border-left-width:4px;background:var(--card2)}
.sqlf-issue b{font-size:11px;letter-spacing:.08em;text-transform:uppercase}
.sqlf-issue em{font-style:normal;color:var(--mut);font-size:12px;white-space:nowrap}
.sqlf-issue.error{border-left-color:var(--err)}.sqlf-issue.error b{color:var(--err)}
.sqlf-issue.warn{border-left-color:var(--warn)}.sqlf-issue.warn b{color:var(--warn)}
.sqlf-issue.info{border-left-color:var(--info)}.sqlf-issue.info b{color:var(--info)}
@media (max-width:560px){.sqlf-issue{grid-template-columns:1fr}.sqlf-bar>.sqlf-ghost{margin-left:0}}
.sqlf-foot{margin:0;color:var(--mut);font-size:12px;max-width:90ch}
@media (prefers-reduced-motion:reduce){.sqlf *{animation:none!important;transition:none!important}}
`;