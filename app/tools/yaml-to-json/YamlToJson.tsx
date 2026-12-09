"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* =========================================================================
   YAML PARSER  (browser-safe subset with anchors, aliases, merge keys,
   block scalars, tags, flow collections, multi-document files)
   ========================================================================= */

type ParserOptions = {
  legacyBooleans?: boolean;
};

type YLine = {
  raw: string;
  indent: number;
  text: string;
  number: number;
  blank: boolean;
};

const WS = /\s/;

function fail(message: string, line?: number): never {
  const err = new Error(message) as Error & { line?: number };
  err.line = line;
  throw err;
}

/* ------------------------------ lexing helpers --------------------------- */

function isQuoteStart(text: string, i: number): boolean {
  if (i === 0) return true;
  return /[\s:,\[{\-?]/.test(text[i - 1]);
}

function stripComment(line: string): string {
  let quote: "" | '"' | "'" = "";
  let depth = 0;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote === '"') {
      if (c === "\\") {
        i++;
        continue;
      }
      if (c === '"') quote = "";
      continue;
    }
    if (quote === "'") {
      if (c === "'") {
        if (line[i + 1] === "'") {
          i++;
          continue;
        }
        quote = "";
      }
      continue;
    }
    if ((c === '"' || c === "'") && isQuoteStart(line, i)) {
      quote = c;
      continue;
    }
    if (c === "[" || c === "{") {
      depth++;
      continue;
    }
    if (c === "]" || c === "}") {
      if (depth > 0) depth--;
      continue;
    }
    if (c === "#" && depth === 0 && (i === 0 || WS.test(line[i - 1]))) {
      return line.slice(0, i).replace(/\s+$/, "");
    }
  }
  return line.replace(/\s+$/, "");
}

function findPair(text: string): [string, string] | null {
  let quote: "" | '"' | "'" = "";
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote === '"') {
      if (c === "\\") {
        i++;
        continue;
      }
      if (c === '"') quote = "";
      continue;
    }
    if (quote === "'") {
      if (c === "'") {
        if (text[i + 1] === "'") {
          i++;
          continue;
        }
        quote = "";
      }
      continue;
    }
    if ((c === '"' || c === "'") && isQuoteStart(text, i)) {
      quote = c;
      continue;
    }
    if (c === "[" || c === "{") {
      depth++;
      continue;
    }
    if (c === "]" || c === "}") {
      depth--;
      continue;
    }
    if (c === ":" && depth === 0) {
      const next = text[i + 1];
      if (next === undefined || WS.test(next)) {
        return [text.slice(0, i).trim(), text.slice(i + 1).trim()];
      }
    }
  }
  return null;
}

function isSeqItem(text: string): boolean {
  return text === "-" || text.startsWith("- ");
}

function takeProps(text: string): { anchor?: string; tag?: string; rest: string } {
  let rest = text.trim();
  let anchor: string | undefined;
  let tag: string | undefined;
  for (;;) {
    if (rest.startsWith("&")) {
      const m = /^&([^\s,\[\]{}]+)\s*/.exec(rest);
      if (!m) break;
      anchor = m[1];
      rest = rest.slice(m[0].length);
      continue;
    }
    if (rest.startsWith("!")) {
      const m = /^(![^\s,\[\]{}]*)\s*/.exec(rest);
      if (!m) break;
      tag = m[1];
      rest = rest.slice(m[0].length);
      continue;
    }
    break;
  }
  return { anchor, tag, rest };
}

function flowBalanced(s: string): boolean {
  let quote: "" | '"' | "'" = "";
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote === '"') {
      if (c === "\\") {
        i++;
        continue;
      }
      if (c === '"') quote = "";
      continue;
    }
    if (quote === "'") {
      if (c === "'") {
        if (s[i + 1] === "'") {
          i++;
          continue;
        }
        quote = "";
      }
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") depth--;
  }
  return depth === 0 && !quote;
}

/* ------------------------------ scalar helpers --------------------------- */

function unescapeDouble(raw: string, line?: number): string {
  const inner = raw.slice(1, -1);
  let out = "";
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c !== "\\") {
      out += c;
      continue;
    }
    const n = inner[++i];
    switch (n) {
      case "0":
        out += "\u0000";
        break;
      case "a":
        out += "\u0007";
        break;
      case "b":
        out += "\b";
        break;
      case "t":
      case "\t":
        out += "\t";
        break;
      case "n":
        out += "\n";
        break;
      case "v":
        out += "\v";
        break;
      case "f":
        out += "\f";
        break;
      case "r":
        out += "\r";
        break;
      case "e":
        out += "\u001b";
        break;
      case " ":
        out += " ";
        break;
      case '"':
        out += '"';
        break;
      case "/":
        out += "/";
        break;
      case "\\":
        out += "\\";
        break;
      case "N":
        out += "\u0085";
        break;
      case "_":
        out += "\u00a0";
        break;
      case "L":
        out += "\u2028";
        break;
      case "P":
        out += "\u2029";
        break;
      case "x":
      case "u":
      case "U": {
        const len = n === "x" ? 2 : n === "u" ? 4 : 8;
        const hex = inner.slice(i + 1, i + 1 + len);
        if (hex.length !== len || !/^[0-9a-fA-F]+$/.test(hex)) {
          fail("Invalid hexadecimal escape sequence in a double-quoted string.", line);
        }
        out += String.fromCodePoint(parseInt(hex, 16));
        i += len;
        break;
      }
      default:
        fail(`Unknown escape sequence "\\${n ?? ""}" in a double-quoted string.`, line);
    }
  }
  return out;
}

function tagKind(tag?: string): "str" | "int" | "float" | "bool" | "null" | null {
  if (!tag) return null;
  const t = tag.replace(/^!+/, "").toLowerCase();
  if (t === "str" || t === "string" || t === "binary") return "str";
  if (t === "int" || t === "integer") return "int";
  if (t === "float" || t === "double") return "float";
  if (t === "bool" || t === "boolean") return "bool";
  if (t === "null") return "null";
  return null;
}

function resolveScalar(raw: string, line: number, tag: string | undefined, opts: ParserOptions): unknown {
  const value = raw.trim();
  const isDouble = value.length >= 2 && value.startsWith('"') && value.endsWith('"');
  const isSingle = value.length >= 2 && value.startsWith("'") && value.endsWith("'");
  const quoted = isDouble || isSingle;
  const text = isDouble
    ? unescapeDouble(value, line)
    : isSingle
    ? value.slice(1, -1).replace(/''/g, "'")
    : value;

  const forced = tagKind(tag);
  if (forced === "str") return text;
  if (forced === "null") return null;
  if (forced === "int") {
    const n = Number(String(text).replace(/_/g, ""));
    if (!Number.isFinite(n)) fail(`"${text}" is not a valid !!int value.`, line);
    return Math.trunc(n);
  }
  if (forced === "float") {
    const n = Number(String(text).replace(/_/g, ""));
    if (!Number.isFinite(n)) fail(`"${text}" is not a valid !!float value.`, line);
    return n;
  }
  if (forced === "bool") {
    const t = String(text).toLowerCase();
    return t === "true" || t === "yes" || t === "on" || t === "1";
  }

  if (quoted) return text;
  if (value === "" || value === "~") return null;
  if (/^(null|Null|NULL)$/.test(value)) return null;
  if (/^(true|True|TRUE)$/.test(value)) return true;
  if (/^(false|False|FALSE)$/.test(value)) return false;
  if (opts.legacyBooleans) {
    if (/^(yes|Yes|YES|on|On|ON)$/.test(value)) return true;
    if (/^(no|No|NO|off|Off|OFF)$/.test(value)) return false;
  }
  if (/^[-+]?\.(inf|Inf|INF)$/.test(value)) return value;
  if (/^\.(nan|NaN|NAN)$/.test(value)) return value;
  if (/^[-+]?\d+$/.test(value)) return Number(value);
  if (/^0x[0-9a-fA-F]+$/.test(value)) return parseInt(value.slice(2), 16);
  if (/^0o[0-7]+$/.test(value)) return parseInt(value.slice(2), 8);
  if (/^[-+]?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][-+]?\d+)?$/.test(value)) return Number(value);
  return text;
}

/* ------------------------------ flow reader ------------------------------ */

class FlowReader {
  private s: string;
  private pos = 0;
  private line: number;
  private opts: ParserOptions;
  private parser: YamlParser;

  constructor(s: string, line: number, opts: ParserOptions, parser: YamlParser) {
    this.s = s;
    this.line = line;
    this.opts = opts;
    this.parser = parser;
  }

  atEnd(): boolean {
    return this.pos >= this.s.length;
  }

  private peek(): string | undefined {
    return this.s[this.pos];
  }

  private skipWs() {
    while (this.pos < this.s.length && WS.test(this.s[this.pos])) this.pos++;
  }

  private readName(): string {
    const start = this.pos;
    while (this.pos < this.s.length && !/[\s,\[\]{}]/.test(this.s[this.pos])) this.pos++;
    return this.s.slice(start, this.pos);
  }

  private readProps(): { anchor?: string; tag?: string } {
    let anchor: string | undefined;
    let tag: string | undefined;
    for (;;) {
      this.skipWs();
      const c = this.peek();
      if (c === "&") {
        this.pos++;
        anchor = this.readName();
        continue;
      }
      if (c === "!") {
        this.pos++;
        tag = "!" + this.readName();
        continue;
      }
      break;
    }
    return { anchor, tag };
  }

  private readPlain(): string {
    const start = this.pos;
    while (this.pos < this.s.length) {
      const c = this.s[this.pos];
      if (c === "," || c === "]" || c === "}") break;
      if (c === ":") {
        const n = this.s[this.pos + 1];
        if (n === undefined || /[\s,\]}]/.test(n)) break;
      }
      this.pos++;
    }
    return this.s.slice(start, this.pos).trim();
  }

  private readQuoted(): string {
    const quote = this.s[this.pos];
    this.pos++;
    let out = "";
    if (quote === '"') {
      while (this.pos < this.s.length) {
        const c = this.s[this.pos];
        if (c === "\\") {
          out += c + (this.s[this.pos + 1] ?? "");
          this.pos += 2;
          continue;
        }
        if (c === '"') {
          this.pos++;
          return unescapeDouble('"' + out + '"', this.line);
        }
        out += c;
        this.pos++;
      }
    } else {
      while (this.pos < this.s.length) {
        const c = this.s[this.pos];
        if (c === "'") {
          if (this.s[this.pos + 1] === "'") {
            out += "'";
            this.pos += 2;
            continue;
          }
          this.pos++;
          return out;
        }
        out += c;
        this.pos++;
      }
    }
    fail("Unterminated quoted string inside an inline collection.", this.line);
  }

  readValue(): unknown {
    this.skipWs();
    const props = this.readProps();
    const c = this.peek();
    let value: unknown;

    if (c === "[") value = this.readSeq();
    else if (c === "{") value = this.readMap();
    else if (c === '"' || c === "'") value = this.readQuoted();
    else if (c === "*") {
      this.pos++;
      const name = this.readName();
      value = this.parser.resolveAlias(name, this.line);
    } else {
      value = resolveScalar(this.readPlain(), this.line, props.tag, this.opts);
    }

    if (props.anchor) this.parser.setAnchor(props.anchor, value);
    return value;
  }

  private readSeq(): unknown[] {
    const list: unknown[] = [];
    this.pos++; // [
    for (;;) {
      this.skipWs();
      if (this.atEnd()) fail("Unterminated inline sequence.", this.line);
      if (this.peek() === "]") {
        this.pos++;
        return list;
      }
      list.push(this.readValue());
      this.skipWs();
      const c = this.peek();
      if (c === ",") {
        this.pos++;
        continue;
      }
      if (c === "]") {
        this.pos++;
        return list;
      }
      fail("Expected ',' or ']' inside an inline sequence.", this.line);
    }
  }

  private readMap(): Record<string, unknown> {
    const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    this.pos++; // {
    for (;;) {
      this.skipWs();
      if (this.atEnd()) fail("Unterminated inline mapping.", this.line);
      if (this.peek() === "}") {
        this.pos++;
        return result;
      }
      let key: string;
      if (this.peek() === '"' || this.peek() === "'") key = String(this.readQuoted());
      else {
        const rawKey = this.readPlain();
        if (!rawKey) fail("Missing key inside an inline mapping.", this.line);
        key = String(resolveScalar(rawKey, this.line, undefined, this.opts));
      }
      this.skipWs();
      let value: unknown = null;
      if (this.peek() === ":") {
        this.pos++;
        value = this.readValue();
      }
      if (Object.prototype.hasOwnProperty.call(result, key)) {
        fail(`Duplicate key "${key}" inside an inline mapping.`, this.line);
      }
      result[key] = value;
      this.skipWs();
      const c = this.peek();
      if (c === ",") {
        this.pos++;
        continue;
      }
      if (c === "}") {
        this.pos++;
        return result;
      }
      fail("Expected ',' or '}' inside an inline mapping.", this.line);
    }
  }
}

/* -------------------------------- parser --------------------------------- */

class YamlParser {
  private lines: YLine[];
  private i = 0;
  private anchors = new Map<string, unknown>();
  private opts: ParserOptions;

  constructor(lines: YLine[], opts: ParserOptions) {
    this.lines = lines;
    this.opts = opts;
  }

  resolveAlias(name: string, line: number): unknown {
    if (!this.anchors.has(name)) fail(`Unknown alias "*${name}" — the anchor was never defined.`, line);
    return this.anchors.get(name);
  }

  setAnchor(name: string, value: unknown) {
    this.anchors.set(name, value);
  }

  private skipBlank() {
    while (this.i < this.lines.length && this.lines[this.i].blank) this.i++;
  }

  private peek(): YLine | null {
    this.skipBlank();
    return this.i < this.lines.length ? this.lines[this.i] : null;
  }

  parseDocument(): unknown {
    const first = this.peek();
    if (!first) return null;
    const value = this.parseNode(first.indent, 0);
    this.skipBlank();
    if (this.i < this.lines.length) {
      fail("Unexpected content — check the indentation of this line.", this.lines[this.i].number);
    }
    return value;
  }

  private parseNode(indent: number, depth: number): unknown {
    if (depth > 150) fail("This document is nested too deeply to convert safely.");
    const line = this.peek();
    if (!line) return null;
    const realIndent = line.indent;
    if (isSeqItem(line.text)) return this.parseSeq(realIndent, depth);
    if (findPair(line.text)) return this.parseMap(realIndent, depth);
    this.i++;
    return this.parseValueText(line.text, line.number, realIndent, realIndent, depth);
  }

  private parseSeq(indent: number, depth: number): unknown[] {
    const list: unknown[] = [];
    for (;;) {
      const line = this.peek();
      if (!line) break;
      if (line.indent < indent) break;
      if (line.indent > indent) fail("Unexpected indentation inside a sequence.", line.number);
      if (!isSeqItem(line.text)) break;

      const text = line.text;
      const rest = text.slice(1).trim();
      const restCol = line.indent + (text.length - rest.length);
      this.i++;
      list.push(this.parseValueText(rest, line.number, indent, restCol, depth));
    }
    return list;
  }

  private parseMap(indent: number, depth: number): Record<string, unknown> {
    const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    const merges: unknown[] = [];

    for (;;) {
      const line = this.peek();
      if (!line) break;
      if (line.indent < indent) break;
      if (line.indent > indent) {
        fail("Unexpected indentation — this block does not line up with its parent key.", line.number);
      }
      if (isSeqItem(line.text)) fail("Expected a mapping key but found a list item.", line.number);

      const pair = findPair(line.text);
      if (!pair) fail('Expected a mapping entry in the form "key: value".', line.number);

      this.i++;
      const [rawKey, rawValue] = pair;
      const key = String(this.resolveKey(rawKey, line.number));
      const valueCol = line.indent + line.text.length - rawValue.length;
      const value = this.parseValueText(rawValue, line.number, indent, valueCol, depth);

      if (key === "<<") {
        merges.push(value);
        continue;
      }
      if (Object.prototype.hasOwnProperty.call(result, key)) {
        fail(`Duplicate mapping key "${key}".`, line.number);
      }
      result[key] = value;
    }

    if (!merges.length) return result;

    const merged: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const source of merges) {
      const list = Array.isArray(source) ? source : [source];
      for (const item of list) {
        if (item && typeof item === "object" && !Array.isArray(item)) {
          for (const k of Object.keys(item as Record<string, unknown>)) {
            if (!Object.prototype.hasOwnProperty.call(merged, k)) {
              merged[k] = (item as Record<string, unknown>)[k];
            }
          }
        }
      }
    }
    for (const k of Object.keys(result)) merged[k] = result[k];
    return merged;
  }

  private resolveKey(raw: string, lineNumber: number): unknown {
    const { tag, rest } = takeProps(raw);
    if (!rest) fail("Empty mapping key.", lineNumber);
    if (rest[0] === "*") return this.resolveAlias(rest.slice(1).trim(), lineNumber);
    if (rest[0] === "[" || rest[0] === "{") return this.parseFlow(rest, lineNumber);
    return resolveScalar(rest, lineNumber, tag, this.opts);
  }

  private parseValueText(
    text: string,
    lineNumber: number,
    parentIndent: number,
    restCol: number,
    depth: number
  ): unknown {
    const { anchor, tag, rest } = takeProps(text);
    let value: unknown;

    if (!rest) {
      const next = this.peek();
      if (next && next.indent > parentIndent) value = this.parseNode(next.indent, depth + 1);
      else if (next && next.indent === parentIndent && isSeqItem(next.text)) {
        value = this.parseSeq(next.indent, depth + 1);
      } else value = null;
    } else if (rest[0] === "|" || rest[0] === ">") {
      value = this.parseBlockScalar(rest, parentIndent, lineNumber);
    } else if (rest[0] === "*") {
      value = this.resolveAlias(rest.slice(1).trim(), lineNumber);
    } else if (rest[0] === "[" || rest[0] === "{") {
      value = this.parseFlow(rest, lineNumber);
    } else if (isSeqItem(rest) || findPair(rest)) {
      const prev = this.i > 0 ? this.lines[this.i - 1] : null;
      if (prev && prev.text.slice(-rest.length) === rest) {
        this.lines[this.i - 1] = {
          raw: prev.raw,
          indent: restCol,
          text: rest,
          number: prev.number,
          blank: false,
        };
        this.i -= 1;
        value = this.parseNode(restCol, depth + 1);
      } else {
        value = resolveScalar(rest, lineNumber, tag, this.opts);
      }
    } else if (rest[0] === '"' || rest[0] === "'") {
      value = resolveScalar(rest, lineNumber, tag, this.opts);
    } else {
      const combined = this.parsePlainScalar(rest, parentIndent);
      value = resolveScalar(combined, lineNumber, tag, this.opts);
    }

    if (anchor) this.anchors.set(anchor, value);
    return value;
  }

  private parsePlainScalar(text: string, parentIndent: number): string {
    let value = text;
    while (this.i < this.lines.length) {
      const next = this.lines[this.i];
      if (next.blank) break;
      if (next.indent <= parentIndent) break;
      if (isSeqItem(next.text)) break;
      if (findPair(next.text)) {
        fail("A mapping entry appeared inside a multi-line scalar — check your indentation.", next.number);
      }
      value += " " + next.text;
      this.i++;
    }
    return value;
  }

  private parseBlockScalar(header: string, parentIndent: number, lineNumber: number): string {
    const m = /^([|>])([+-]?)([0-9]?)([+-]?)$/.exec(header.trim());
    if (!m) fail('Invalid block scalar header — use |, >, |-, |+, >- or >+ (optionally with an indent indicator).', lineNumber);

    const style = m[1];
    const chomp = (m[2] || m[4] || "") as "" | "+" | "-";
    const explicit = m[3] ? parseInt(m[3], 10) : 0;

    const collected: string[] = [];
    let blockIndent = explicit ? parentIndent + explicit : -1;

    while (this.i < this.lines.length) {
      const line = this.lines[this.i];
      const rawBlank = line.raw.trim().length === 0;
      if (rawBlank) {
        collected.push("");
        this.i++;
        continue;
      }
      if (blockIndent < 0) {
        if (line.indent <= parentIndent) break;
        blockIndent = line.indent;
      }
      if (line.indent < blockIndent) break;
      collected.push(line.raw.length >= blockIndent ? line.raw.slice(blockIndent) : "");
      this.i++;
    }

    let trailing = 0;
    while (collected.length && collected[collected.length - 1] === "") {
      collected.pop();
      trailing++;
    }

    const body =
      style === "|" ? collected.join("\n") : foldLines(collected);

    if (chomp === "-") return body;
    if (chomp === "+") {
      if (!body) return "\n".repeat(trailing);
      return body + "\n".repeat(trailing + 1);
    }
    return body ? body + "\n" : "";
  }

  private parseFlow(text: string, lineNumber: number): unknown {
    let src = text;
    let guard = 0;
    while (!flowBalanced(src)) {
      if (this.i >= this.lines.length) fail("Unterminated inline collection.", lineNumber);
      src += "\n" + this.lines[this.i].text;
      this.i++;
      if (++guard > 20000) fail("Unterminated inline collection.", lineNumber);
    }
    const reader = new FlowReader(src, lineNumber, this.opts, this);
    const value = reader.readValue();
    return value;
  }
}

function foldLines(lines: string[]): string {
  let out = "";
  let started = false;
  let blankRun = 0;
  for (const line of lines) {
    if (line === "") {
      blankRun++;
      continue;
    }
    if (!started) {
      out += line;
      started = true;
      blankRun = 0;
      continue;
    }
    out += blankRun > 0 ? "\n".repeat(blankRun) : " ";
    out += line;
    blankRun = 0;
  }
  return out;
}

/* --------------------------- document handling --------------------------- */

function splitDocuments(lines: YLine[]): YLine[][] {
  const docs: YLine[][] = [];
  let current: YLine[] = [];
  let started = false;

  for (const line of lines) {
    if (line.indent === 0 && line.text === "...") {
      if (current.length || started) docs.push(current);
      current = [];
      started = false;
      continue;
    }
    if (line.indent === 0 && (line.text === "---" || line.text.startsWith("--- "))) {
      if (current.length || started) docs.push(current);
      current = [];
      started = true;
      if (line.text.length > 3) {
        const rest = line.text.slice(3).trim();
        if (rest) {
          current.push({ raw: line.raw, indent: 0, text: rest, number: line.number, blank: false });
        }
      }
      continue;
    }
    if (line.blank && !current.length && !started) continue;
    current.push(line);
  }
  if (current.length || started) docs.push(current);
  return docs;
}

function parseYamlDocuments(source: string, opts: ParserOptions): unknown[] {
  const normalized = source.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "");
  const rawLines = normalized.split("\n");
  const lines: YLine[] = [];

  for (let k = 0; k < rawLines.length; k++) {
    const raw = rawLines[k];
    const leading = /^[ \t]*/.exec(raw)?.[0] ?? "";
    if (leading.includes("\t")) {
      fail("Tabs are not allowed for indentation — use spaces instead.", k + 1);
    }
    const text = stripComment(raw).trim();
    lines.push({ raw, indent: leading.length, text, number: k + 1, blank: text.length === 0 });
  }

  return splitDocuments(lines).map((doc) => new YamlParser(doc, opts).parseDocument());
}

/* =========================================================================
   JSON → YAML EMITTER
   ========================================================================= */

function isPlainSafe(s: string): boolean {
  if (!s) return false;
  if (/^\s|\s$/.test(s)) return false;
  if (/^[-?:,\[\]{}#&*!|>'"%@`]/.test(s)) return false;
  if (/:(?:\s|$)/.test(s)) return false;
  if (/\s#/.test(s)) return false;
  if (/[\n\r\t]/.test(s)) return false;
  if (/^(?:null|Null|NULL|~|true|True|TRUE|false|False|FALSE|yes|Yes|YES|no|No|NO|on|On|ON|off|Off|OFF)$/.test(s)) {
    return false;
  }
  if (/^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?$/.test(s)) return false;
  if (/^0x[0-9a-fA-F]+$/.test(s)) return false;
  if (/^[-+]?\.(inf|Inf|INF|nan|NaN|NAN)$/.test(s)) return false;
  return true;
}

function yamlString(s: string): string {
  return isPlainSafe(s) ? s : JSON.stringify(s);
}

function yamlKey(s: string): string {
  return isPlainSafe(s) ? s : JSON.stringify(s);
}

function numberText(n: number): string {
  if (Number.isNaN(n)) return ".nan";
  if (n === Infinity) return ".inf";
  if (n === -Infinity) return "-.inf";
  return String(n);
}

function blockSafe(s: string): boolean {
  if (!s) return false;
  const parts = s.split("\n");
  if (parts[0] === "") return false;
  for (const part of parts) {
    if (/[ \t]$/.test(part)) return false;
    if (/^[ \t]/.test(part)) return false;
  }
  return true;
}

function blockLines(s: string, indent: number, step: number, pad: string): string[] {
  let body = s;
  let trailing = 0;
  while (body.endsWith("\n")) {
    body = body.slice(0, -1);
    trailing++;
  }
  const header = trailing === 0 ? "|-" : trailing === 1 ? "|" : "|+";
  const inner = " ".repeat(indent + step);
  const out: string[] = [`${pad}${header}`];
  for (const line of body.split("\n")) out.push(line === "" ? "" : inner + line);
  if (trailing > 1) for (let i = 0; i < trailing - 1; i++) out.push("");
  return out;
}

function isEmptyCollection(v: unknown): boolean {
  if (Array.isArray(v)) return v.length === 0;
  if (v && typeof v === "object") return Object.keys(v as Record<string, unknown>).length === 0;
  return false;
}

function emitNode(node: unknown, indent: number, step: number): string[] {
  const pad = " ".repeat(indent);

  if (node === null || node === undefined) return [`${pad}null`];

  if (typeof node === "string") {
    if (node.includes("\n") && blockSafe(node)) return blockLines(node, indent, step, pad);
    return [`${pad}${yamlString(node)}`];
  }
  if (typeof node === "number") return [`${pad}${numberText(node)}`];
  if (typeof node === "boolean") return [`${pad}${node ? "true" : "false"}`];

  if (Array.isArray(node)) {
    if (!node.length) return [`${pad}[]`];
    const out: string[] = [];
    for (const item of node) {
      const child = emitNode(item, indent + step, step);
      out.push(`${pad}- ${child[0].slice(indent + step)}`);
      for (let k = 1; k < child.length; k++) out.push(child[k]);
    }
    return out;
  }

  if (typeof node === "object") {
    const entries = Object.entries(node as Record<string, unknown>);
    if (!entries.length) return [`${pad}{}`];
    const out: string[] = [];
    for (const [k, v] of entries) {
      const key = yamlKey(k);
      if (v && typeof v === "object" && !isEmptyCollection(v)) {
        out.push(`${pad}${key}:`);
        out.push(...emitNode(v, indent + step, step));
      } else if (typeof v === "string" && v.includes("\n") && blockSafe(v)) {
        const block = blockLines(v, indent + step, step, " ".repeat(indent + step));
        out.push(`${pad}${key}: ${block[0].slice(indent + step)}`);
        for (let k2 = 1; k2 < block.length; k2++) out.push(block[k2]);
      } else {
        out.push(`${pad}${key}: ${emitNode(v, indent + step, step)[0].slice(indent + step)}`);
      }
    }
    return out;
  }

  return [`${pad}${String(node)}`];
}

function toYaml(value: unknown, step: number): string {
  return emitNode(value, 0, step).join("\n") + "\n";
}

/* =========================================================================
   SMALL UTILITIES
   ========================================================================= */

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as Record<string, unknown>).sort((a, b) => a.localeCompare(b))) {
      out[k] = sortDeep((value as Record<string, unknown>)[k]);
    }
    return out;
  }
  return value;
}

function analyze(value: unknown): { keys: number; depth: number } {
  let keys = 0;
  let depth = 0;
  const walk = (v: unknown, d: number) => {
    if (d > depth) depth = d;
    if (d > 100) return;
    if (Array.isArray(v)) {
      for (const item of v) walk(item, d + 1);
    } else if (v && typeof v === "object") {
      const entries = Object.entries(v as Record<string, unknown>);
      keys += entries.length;
      for (const [, val] of entries) walk(val, d + 1);
    }
  };
  walk(value, 0);
  return { keys, depth };
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

/* =========================================================================
   SAMPLE DATA
   ========================================================================= */

const SAMPLE_YAML = `# Sample deployment configuration
version: "3.9"

services:
  web:
    image: nginx:1.25
    ports:
      - "80:80"
      - "443:443"
    environment:
      - NODE_ENV=production
      - TZ=UTC
    labels: { tier: frontend, owner: platform }
    deploy:
      replicas: 3
      resources:
        limits: { cpus: 0.5, memory: 512M }

  api:
    image: registry.example.com/api:2.4.1
    command: >
      node server.js
      --port 8080
    healthcheck: &hc
      interval: 30s
      retries: 3
      timeout: 5s
    depends_on:
      - db

  db:
    image: postgres:16
    healthcheck:
      <<: *hc
      interval: 10s
    volumes:
      - data:/var/lib/postgresql/data

volumes:
  data: {}
`;

const SAMPLE_JSON = `{
  "name": "yaml-json-studio",
  "version": "2.0.0",
  "private": true,
  "keywords": ["yaml", "json", "converter", "parser"],
  "config": {
    "indent": 2,
    "strict": false,
    "retries": 3,
    "endpoint": "https://api.example.com/v1"
  },
  "notes": "Handles anchors, aliases, merge keys and block scalars."
}`;

/* =========================================================================
   STYLES
   ========================================================================= */

const STYLES = `
.y2j-root {
  --y2j-a1: #ff5a1f;
  --y2j-a2: #e64a14;
  --y2j-a-soft: rgba(255, 90, 31, 0.10);
  --y2j-a-soft-2: rgba(255, 90, 31, 0.20);
  --y2j-bg: #ffffff;
  --y2j-panel: #ffffff;
  --y2j-panel-2: #f7f8fa;
  --y2j-soft: #f3f4f7;
  --y2j-border: #e7e9ee;
  --y2j-border-2: #d8dbe2;
  --y2j-text: #101318;
  --y2j-text-2: #555d6b;
  --y2j-muted: #8b93a1;
  --y2j-code-bg: #fbfbfd;
  --y2j-code-text: #1b2030;
  --y2j-gutter-bg: #f4f5f8;
  --y2j-gutter-text: #b3b9c5;
  --y2j-danger: #d92d20;
  --y2j-danger-soft: rgba(217, 45, 32, 0.08);
  --y2j-success: #0b8a4b;
  --y2j-success-soft: rgba(11, 138, 75, 0.09);
  --y2j-radius: 16px;
  --y2j-radius-sm: 10px;
  --y2j-shadow: 0 1px 2px rgba(16,19,24,0.05), 0 18px 40px -26px rgba(16,19,24,0.45);
  --y2j-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  display: flex;
  flex-direction: column;
  gap: 16px;
  color: var(--y2j-text);
  font-family: inherit;
}
.y2j-root.is-dark {
  --y2j-bg: #0b0d12;
  --y2j-panel: #12151c;
  --y2j-panel-2: #171b24;
  --y2j-soft: #1a1f29;
  --y2j-border: #232936;
  --y2j-border-2: #2e3646;
  --y2j-text: #eef1f6;
  --y2j-text-2: #a5aebe;
  --y2j-muted: #6e7889;
  --y2j-code-bg: #0e1117;
  --y2j-code-text: #dfe4ee;
  --y2j-gutter-bg: #0b0e13;
  --y2j-gutter-text: #3b4453;
  --y2j-a-soft: rgba(255, 90, 31, 0.16);
  --y2j-a-soft-2: rgba(255, 90, 31, 0.28);
  --y2j-danger-soft: rgba(217, 45, 32, 0.18);
  --y2j-success-soft: rgba(11, 138, 75, 0.18);
  --y2j-shadow: 0 1px 2px rgba(0,0,0,0.45), 0 22px 48px -24px rgba(0,0,0,0.95);
}

/* ---------- header ---------- */
.y2j-head { display: flex; gap: 18px; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; }
.y2j-eyebrow {
  display: inline-flex; align-items: center; gap: 8px;
  font-size: 11px; font-weight: 700; letter-spacing: 0.14em;
  color: var(--y2j-a2); text-transform: uppercase;
}
.y2j-dot {
  width: 8px; height: 8px; border-radius: 999px;
  background: linear-gradient(135deg, var(--y2j-a1), var(--y2j-a2));
  box-shadow: 0 0 0 4px var(--y2j-a-soft);
}
.y2j-title { margin: 8px 0 6px; font-size: 22px; line-height: 1.25; font-weight: 800; letter-spacing: -0.01em; }
.y2j-sub { margin: 0; max-width: 640px; color: var(--y2j-text-2); font-size: 13.5px; line-height: 1.6; }
.y2j-head-actions { display: flex; gap: 8px; }

/* ---------- buttons ---------- */
.y2j-btn, .y2j-ghost, .y2j-primary, .y2j-chip {
  font: inherit; cursor: pointer; border-radius: var(--y2j-radius-sm);
  transition: transform .12s ease, background .15s ease, border-color .15s ease, box-shadow .15s ease, color .15s ease;
  border: 1px solid var(--y2j-border-2);
  background: var(--y2j-panel);
  color: var(--y2j-text);
  font-size: 12.5px; font-weight: 600;
  padding: 7px 12px;
  display: inline-flex; align-items: center; gap: 6px;
  white-space: nowrap;
}
.y2j-btn:hover, .y2j-ghost:hover { border-color: var(--y2j-a1); color: var(--y2j-a2); background: var(--y2j-a-soft); }
.y2j-btn:disabled, .y2j-ghost:disabled { opacity: .45; cursor: not-allowed; }
.y2j-btn:active, .y2j-ghost:active, .y2j-primary:active { transform: translateY(1px); }
.y2j-ghost { background: transparent; border-color: var(--y2j-border); padding: 7px 10px; }
.y2j-primary {
  border: none;
  background: linear-gradient(135deg, var(--y2j-a1), var(--y2j-a2));
  color: #fff;
  padding: 10px 18px;
  font-size: 13px; font-weight: 700;
  box-shadow: 0 8px 20px -10px rgba(255, 90, 31, 0.9);
}
.y2j-primary:hover { box-shadow: 0 12px 26px -10px rgba(255, 90, 31, 0.95); }
.y2j-primary:disabled { opacity: .5; box-shadow: none; cursor: not-allowed; }

/* ---------- mode switch ---------- */
.y2j-modes { display: inline-flex; padding: 4px; gap: 4px; background: var(--y2j-soft); border-radius: 999px; border: 1px solid var(--y2j-border); }
.y2j-modes button {
  font: inherit; font-size: 12.5px; font-weight: 700; cursor: pointer;
  border: none; background: transparent; color: var(--y2j-text-2);
  padding: 8px 16px; border-radius: 999px; transition: all .16s ease;
}
.y2j-modes button:hover { color: var(--y2j-a2); }
.y2j-modes button.is-active {
  background: linear-gradient(135deg, var(--y2j-a1), var(--y2j-a2));
  color: #fff;
  box-shadow: 0 6px 16px -8px rgba(255, 90, 31, 0.9);
}

/* ---------- option bar ---------- */
.y2j-bar {
  display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px;
  padding: 12px 14px;
  background: var(--y2j-panel);
  border: 1px solid var(--y2j-border);
  border-radius: var(--y2j-radius);
  box-shadow: var(--y2j-shadow);
}
.y2j-bar-spacer { flex: 1 1 auto; }
.y2j-field { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--y2j-text-2); font-weight: 600; }
.y2j-field select {
  font: inherit; font-size: 12.5px; font-weight: 600;
  padding: 7px 10px; border-radius: var(--y2j-radius-sm);
  border: 1px solid var(--y2j-border-2);
  background: var(--y2j-panel-2); color: var(--y2j-text);
  cursor: pointer; outline: none;
}
.y2j-field select:focus { border-color: var(--y2j-a1); box-shadow: 0 0 0 3px var(--y2j-a-soft); }
.y2j-check {
  display: inline-flex; align-items: center; gap: 7px;
  font-size: 12.5px; font-weight: 600; color: var(--y2j-text-2);
  padding: 7px 11px; border-radius: 999px;
  border: 1px solid var(--y2j-border-2);
  background: var(--y2j-panel-2);
  cursor: pointer; user-select: none;
  transition: all .15s ease;
}
.y2j-check:hover { border-color: var(--y2j-a1); }
.y2j-check.is-on { background: var(--y2j-a-soft); border-color: var(--y2j-a1); color: var(--y2j-a2); }
.y2j-check input { accent-color: var(--y2j-a1); width: 14px; height: 14px; cursor: pointer; }

/* ---------- grid ---------- */
.y2j-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
@media (max-width: 900px) { .y2j-grid { grid-template-columns: 1fr; } }

.y2j-pane {
  display: flex; flex-direction: column; min-width: 0;
  background: var(--y2j-panel);
  border: 1px solid var(--y2j-border);
  border-radius: var(--y2j-radius);
  box-shadow: var(--y2j-shadow);
  overflow: hidden;
  transition: border-color .15s ease, box-shadow .15s ease;
}
.y2j-pane.is-dragover { border-color: var(--y2j-a1); box-shadow: 0 0 0 3px var(--y2j-a-soft), var(--y2j-shadow); }
.y2j-pane-head {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 11px 14px;
  border-bottom: 1px solid var(--y2j-border);
  background: var(--y2j-panel-2);
}
.y2j-pane-head h3 { margin: 0; font-size: 12.5px; font-weight: 800; letter-spacing: 0.06em; text-transform: uppercase; color: var(--y2j-text-2); }
.y2j-pane-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.y2j-pane-actions .y2j-ghost { padding: 5px 9px; font-size: 11.5px; }

/* ---------- editor ---------- */
.y2j-editor { display: flex; min-height: 300px; max-height: 62vh; background: var(--y2j-code-bg); position: relative; }
.y2j-gutter {
  flex: 0 0 auto; overflow: hidden;
  padding: 12px 8px 12px 12px;
  background: var(--y2j-gutter-bg);
  border-right: 1px solid var(--y2j-border);
  font-family: var(--y2j-mono); font-size: 12.5px; line-height: 21px;
  color: var(--y2j-gutter-text);
  text-align: right; user-select: none;
  min-width: 46px;
}
.y2j-gutter div { height: 21px; }
.y2j-gutter div.is-error { color: #fff; background: var(--y2j-danger); border-radius: 4px; font-weight: 700; }
.y2j-editor textarea {
  flex: 1 1 auto; min-width: 0; resize: none; border: none; outline: none;
  background: transparent; color: var(--y2j-code-text);
  font-family: var(--y2j-mono); font-size: 12.5px; line-height: 21px;
  padding: 12px 14px;
  white-space: pre; overflow: auto;
  tab-size: 2;
}
.y2j-editor textarea::placeholder { color: var(--y2j-muted); }
.y2j-editor textarea::-webkit-scrollbar { width: 10px; height: 10px; }
.y2j-editor textarea::-webkit-scrollbar-thumb { background: var(--y2j-border-2); border-radius: 999px; }
.y2j-editor textarea::-webkit-scrollbar-thumb:hover { background: var(--y2j-a1); }

.y2j-pane-foot {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  padding: 8px 14px;
  border-top: 1px solid var(--y2j-border);
  background: var(--y2j-panel-2);
  font-size: 11.5px; color: var(--y2j-muted); font-weight: 600;
}

/* ---------- alerts ---------- */
.y2j-alert {
  display: flex; align-items: flex-start; gap: 10px; flex-wrap: wrap;
  padding: 12px 14px; border-radius: var(--y2j-radius-sm);
  font-size: 13px; line-height: 1.55; font-weight: 500;
  border: 1px solid transparent;
}
.y2j-alert.is-error { background: var(--y2j-danger-soft); border-color: rgba(217,45,32,.35); color: var(--y2j-danger); }
.y2j-alert.is-ok { background: var(--y2j-success-soft); border-color: rgba(11,138,75,.3); color: var(--y2j-success); }
.y2j-alert strong { font-weight: 800; }
.y2j-alert button {
  font: inherit; font-size: 12px; font-weight: 700; cursor: pointer;
  border-radius: 999px; padding: 3px 10px;
  border: 1px solid currentColor; background: transparent; color: inherit;
}
.y2j-alert button:hover { background: currentColor; }
.y2j-alert button:hover span { color: #fff; }

/* ---------- meta chips ---------- */
.y2j-meta { display: flex; flex-wrap: wrap; gap: 8px; }
.y2j-chip {
  font-size: 11.5px; font-weight: 700; cursor: default;
  padding: 5px 11px; border-radius: 999px;
  background: var(--y2j-panel-2); border: 1px solid var(--y2j-border);
  color: var(--y2j-text-2);
}
.y2j-chip b { color: var(--y2j-a2); font-weight: 800; }

.y2j-note { font-size: 12px; line-height: 1.65; color: var(--y2j-muted); margin: 0; }
.y2j-note code {
  font-family: var(--y2j-mono); font-size: 11.5px;
  background: var(--y2j-soft); padding: 1px 5px; border-radius: 5px;
  border: 1px solid var(--y2j-border);
}
.y2j-hidden { display: none; }
`;

/* =========================================================================
   COMPONENT
   ========================================================================= */

type Mode = "yaml2json" | "json2yaml";
type ConvertError = { message: string; line?: number };

export default function YamlToJson() {
  const [mode, setMode] = useState<Mode>("yaml2json");
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [indent, setIndent] = useState(2);
  const [minify, setMinify] = useState(false);
  const [sortKeys, setSortKeys] = useState(false);
  const [legacyBooleans, setLegacyBooleans] = useState(false);
  const [multiDoc, setMultiDoc] = useState<"array" | "first">("array");
  const [error, setError] = useState<ConvertError | null>(null);
  const [status, setStatus] = useState("");
  const [meta, setMeta] = useState<{ keys: number; depth: number; docs?: number } | null>(null);
  const [dark, setDark] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [copied, setCopied] = useState(false);

  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const outputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  /* ------------------------- theme + persistence ------------------------- */
  useEffect(() => {
    try {
      const storedTheme = window.localStorage.getItem("y2j:theme");
      if (storedTheme === "dark") setDark(true);
      const storedInput = window.localStorage.getItem("y2j:input");
      if (storedInput) setInput(storedInput);
      const storedOpts = window.localStorage.getItem("y2j:opts");
      if (storedOpts) {
        const parsed = JSON.parse(storedOpts) as Record<string, unknown>;
        if (typeof parsed.indent === "number") setIndent(parsed.indent);
        if (typeof parsed.minify === "boolean") setMinify(parsed.minify);
        if (typeof parsed.sortKeys === "boolean") setSortKeys(parsed.sortKeys);
        if (typeof parsed.legacyBooleans === "boolean") setLegacyBooleans(parsed.legacyBooleans);
        if (parsed.multiDoc === "array" || parsed.multiDoc === "first") setMultiDoc(parsed.multiDoc);
        if (parsed.mode === "yaml2json" || parsed.mode === "json2yaml") setMode(parsed.mode);
      }
    } catch {
      /* storage unavailable — ignore */
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem("y2j:theme", dark ? "dark" : "light");
    } catch {
      /* ignore */
    }
  }, [dark]);

  useEffect(() => {
    try {
      if (input.length < 400000) window.localStorage.setItem("y2j:input", input);
      window.localStorage.setItem(
        "y2j:opts",
        JSON.stringify({ indent, minify, sortKeys, legacyBooleans, multiDoc, mode })
      );
    } catch {
      /* ignore */
    }
  }, [input, indent, minify, sortKeys, legacyBooleans, multiDoc, mode]);

  /* ------------------------------ conversion ----------------------------- */
  const convert = useCallback(
    (source: string) => {
      if (!source.trim()) {
        setOutput("");
        setError(null);
        setMeta(null);
        setStatus("");
        return;
      }

      const started = typeof performance !== "undefined" ? performance.now() : Date.now();

      try {
        if (mode === "yaml2json") {
          const docs = parseYamlDocuments(source, { legacyBooleans });
          let data: unknown;
          if (docs.length === 0) data = null;
          else if (docs.length === 1) data = docs[0];
          else data = multiDoc === "first" ? docs[0] : docs;

          if (sortKeys) data = sortDeep(data);

          const json = minify ? JSON.stringify(data) : JSON.stringify(data, null, indent);
          setOutput(json === undefined ? "null" : json);
          setError(null);

          const info = analyze(data);
          setMeta({ ...info, docs: docs.length });

          const elapsed = (typeof performance !== "undefined" ? performance.now() : Date.now()) - started;
          setStatus(
            `Converted ${docs.length > 1 ? `${docs.length} YAML documents` : "1 YAML document"} in ${elapsed.toFixed(
              1
            )} ms — everything ran locally.`
          );
        } else {
          const data = JSON.parse(source) as unknown;
          const tree = sortKeys ? sortDeep(data) : data;
          setOutput(toYaml(tree, indent));
          setError(null);

          const info = analyze(data);
          setMeta(info);

          const elapsed = (typeof performance !== "undefined" ? performance.now() : Date.now()) - started;
          setStatus(`Converted JSON to YAML in ${elapsed.toFixed(1)} ms — everything ran locally.`);
        }
      } catch (err) {
        const e = err as Error & { line?: number };
        const message =
          e instanceof SyntaxError && mode === "json2yaml"
            ? `Invalid JSON — ${e.message}`
            : e.message || "Could not convert this document.";
        setError({ message, line: e.line });
        setOutput("");
        setMeta(null);
        setStatus("");
      }
    },
    [mode, indent, minify, sortKeys, legacyBooleans, multiDoc]
  );

  /* debounced auto-convert */
  useEffect(() => {
    if (input.length > 250000) return;
    const timer = window.setTimeout(() => convert(input), 320);
    return () => window.clearTimeout(timer);
  }, [input, convert]);

  /* -------------------------------- actions ------------------------------ */
  const resetAll = () => {
    setInput("");
    setOutput("");
    setIndent(2);
    setMinify(false);
    setSortKeys(false);
    setLegacyBooleans(false);
    setMultiDoc("array");
    setError(null);
    setStatus("");
    setMeta(null);
    setMode("yaml2json");
  };

  const loadSample = () => {
    setInput(mode === "yaml2json" ? SAMPLE_YAML : SAMPLE_JSON);
  };

  const swap = () => {
    if (!output) return;
    setInput(output);
    setMode(mode === "yaml2json" ? "json2yaml" : "yaml2json");
    setStatus("Swapped input and output.");
  };

  const copy = async () => {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      setError(null);
      setStatus("Copied to clipboard.");
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError({ message: "Clipboard access is unavailable in this browser — select the text and copy manually." });
    }
  };

  const download = () => {
    if (!output) return;
    const name = mode === "yaml2json" ? "converted.json" : "converted.yaml";
    const type = mode === "yaml2json" ? "application/json" : "text/yaml";
    const url = URL.createObjectURL(new Blob([output], { type: `${type};charset=utf-8` }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setStatus(`Downloaded ${name}.`);
  };

  const openFile = () => fileRef.current?.click();

  const readFile = async (file: File) => {
    try {
      const text = await file.text();
      setInput(text);
      setStatus(`Loaded ${file.name} (${formatBytes(file.size)}).`);
    } catch {
      setError({ message: "That file could not be read. Try a plain-text .yaml or .json file." });
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void readFile(file);
  };

  const jumpToLine = (n: number) => {
    const ta = inputRef.current;
    if (!ta) return;
    const lines = input.split("\n");
    let pos = 0;
    for (let i = 0; i < n - 1 && i < lines.length; i++) pos += lines[i].length + 1;
    ta.focus();
    ta.setSelectionRange(pos, pos + (lines[n - 1]?.length ?? 0));
    const lineHeight = 21;
    ta.scrollTop = Math.max(0, (n - 4) * lineHeight);
    syncScroll();
  };

  const syncScroll = () => {
    if (gutterRef.current && inputRef.current) {
      gutterRef.current.scrollTop = inputRef.current.scrollTop;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      convert(input);
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const ta = e.currentTarget;
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      const next = input.slice(0, start) + "  " + input.slice(end);
      setInput(next);
      window.requestAnimationFrame(() => {
        ta.selectionStart = ta.selectionEnd = start + 2;
      });
    }
  };

  /* -------------------------------- derived ------------------------------ */
  const lineNumbers = useMemo(() => {
    const count = input.split("\n").length;
    return Array.from({ length: Math.min(count, 4000) }, (_, i) => i + 1);
  }, [input]);

  const inputStats = useMemo(() => {
    const lines = input ? input.split("\n").length : 0;
    return { lines, chars: input.length, bytes: new Blob([input]).size };
  }, [input]);

  const outputStats = useMemo(() => {
    const lines = output ? output.split("\n").length : 0;
    return { lines, bytes: new Blob([output]).size };
  }, [output]);

  const inputLabel = mode === "yaml2json" ? "YAML input" : "JSON input";
  const outputLabel = mode === "yaml2json" ? "JSON output" : "YAML output";

  /* --------------------------------- view -------------------------------- */
  return (
    <ToolShell title="YAML ⇄ JSON Studio" wide onReset={resetAll}>
      <div className={`y2j-root${dark ? " is-dark" : ""}`}>
        <style>{STYLES}</style>

        <div className="y2j-head">
          <div>
            <span className="y2j-eyebrow">
              <span className="y2j-dot" />
              YAML ⇄ JSON STUDIO · PRIVATE BY DESIGN
            </span>
            <h2 className="y2j-title">Convert YAML and JSON — entirely in your browser</h2>
            <p className="y2j-sub">
              Anchors, aliases, merge keys, block scalars, inline collections, tags and multi-document
              files are all supported. Nothing leaves this tab.
            </p>
          </div>
          <div className="y2j-head-actions">
            <button
              type="button"
              className="y2j-ghost"
              onClick={() => setDark((v) => !v)}
              title="Toggle light / dark appearance"
              aria-label="Toggle light or dark appearance"
            >
              {dark ? "☀️ Light" : "🌙 Dark"}
            </button>
          </div>
        </div>

        <div className="y2j-modes" role="tablist" aria-label="Conversion direction">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "yaml2json"}
            className={mode === "yaml2json" ? "is-active" : ""}
            onClick={() => setMode("yaml2json")}
          >
            YAML → JSON
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "json2yaml"}
            className={mode === "json2yaml" ? "is-active" : ""}
            onClick={() => setMode("json2yaml")}
          >
            JSON → YAML
          </button>
        </div>

        <div className="y2j-bar">
          <label className="y2j-field">
            <span>Indent</span>
            <select value={indent} onChange={(e) => setIndent(Number(e.target.value))}>
              <option value={2}>2 spaces</option>
              <option value={4}>4 spaces</option>
              <option value={8}>8 spaces</option>
            </select>
          </label>

          {mode === "yaml2json" && (
            <button
              type="button"
              className={`y2j-check${minify ? " is-on" : ""}`}
              onClick={() => setMinify((v) => !v)}
              aria-pressed={minify}
            >
              <input type="checkbox" checked={minify} readOnly tabIndex={-1} />
              <span>Minify</span>
            </button>
          )}

          <button
            type="button"
            className={`y2j-check${sortKeys ? " is-on" : ""}`}
            onClick={() => setSortKeys((v) => !v)}
            aria-pressed={sortKeys}
          >
            <input type="checkbox" checked={sortKeys} readOnly tabIndex={-1} />
            <span>Sort keys</span>
          </button>

          {mode === "yaml2json" && (
            <button
              type="button"
              className={`y2j-check${legacyBooleans ? " is-on" : ""}`}
              onClick={() => setLegacyBooleans((v) => !v)}
              aria-pressed={legacyBooleans}
              title="Treat yes / no / on / off as booleans (YAML 1.1 behaviour)"
            >
              <input type="checkbox" checked={legacyBooleans} readOnly tabIndex={-1} />
              <span>YAML 1.1 booleans</span>
            </button>
          )}

          {mode === "yaml2json" && (
            <label className="y2j-field">
              <span>Multi-document</span>
              <select value={multiDoc} onChange={(e) => setMultiDoc(e.target.value as "array" | "first")}>
                <option value="array">Wrap in array</option>
                <option value="first">First document only</option>
              </select>
            </label>
          )}

          <div className="y2j-bar-spacer" />

          <button type="button" className="y2j-primary" onClick={() => convert(input)} disabled={!input.trim()}>
            Convert ⌘/Ctrl + ↵
          </button>
        </div>

        <div className="y2j-grid">
          {/* ------------------------------ input ------------------------------ */}
          <section
            className={`y2j-pane${dragging ? " is-dragover" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={handleDrop}
          >
            <header className="y2j-pane-head">
              <h3>{inputLabel}</h3>
              <div className="y2j-pane-actions">
                <button type="button" className="y2j-ghost" onClick={loadSample}>
                  Sample
                </button>
                <button type="button" className="y2j-ghost" onClick={openFile}>
                  Open file
                </button>
                <button type="button" className="y2j-ghost" onClick={() => setInput("")} disabled={!input}>
                  Clear
                </button>
              </div>
            </header>

            <div className="y2j-editor">
              <div className="y2j-gutter" ref={gutterRef} aria-hidden="true">
                {lineNumbers.map((n) => (
                  <div key={n} className={error?.line === n ? "is-error" : undefined}>
                    {n}
                  </div>
                ))}
              </div>
              <textarea
                ref={inputRef}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onScroll={syncScroll}
                onKeyDown={handleKeyDown}
                spellCheck={false}
                wrap="off"
                aria-label={inputLabel}
                placeholder={
                  mode === "yaml2json"
                    ? "name: Ada\nskills:\n  - TypeScript\n  - CSS\nnested:\n  enabled: true"
                    : '{\n  "name": "Ada",\n  "skills": ["TypeScript", "CSS"]\n}'
                }
              />
            </div>

            <footer className="y2j-pane-foot">
              <span>
                {inputStats.lines} lines · {inputStats.chars.toLocaleString()} chars · {formatBytes(inputStats.bytes)}
              </span>
              <span>Drop a file here</span>
            </footer>

            <input
              ref={fileRef}
              type="file"
              accept={mode === "yaml2json" ? ".yaml,.yml,.txt,text/plain" : ".json,application/json,.txt,text/plain"}
              className="y2j-hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void readFile(file);
                e.target.value = "";
              }}
            />
          </section>

          {/* ------------------------------ output ----------------------------- */}
          <section className="y2j-pane">
            <header className="y2j-pane-head">
              <h3>{outputLabel}</h3>
              <div className="y2j-pane-actions">
                <button type="button" className="y2j-ghost" onClick={() => void copy()} disabled={!output}>
                  {copied ? "Copied ✓" : "Copy"}
                </button>
                <button type="button" className="y2j-ghost" onClick={download} disabled={!output}>
                  Download
                </button>
                <button type="button" className="y2j-ghost" onClick={swap} disabled={!output}>
                  Use as input ↺
                </button>
              </div>
            </header>

            <div className="y2j-editor">
              <textarea
                ref={outputRef}
                value={output}
                readOnly
                spellCheck={false}
                wrap="off"
                aria-label={outputLabel}
                placeholder="Converted output appears here automatically."
              />
            </div>

            <footer className="y2j-pane-foot">
              <span>
                {outputStats.lines} lines · {formatBytes(outputStats.bytes)}
              </span>
              <span>{meta ? `${meta.keys} keys · depth ${meta.depth}` : "Ready"}</span>
            </footer>
          </section>
        </div>

        {(error || status) && (
          <div className={`y2j-alert ${error ? "is-error" : "is-ok"}`} role={error ? "alert" : "status"}>
            {error ? (
              <>
                <strong>Could not convert.</strong>
                <span>
                  {error.line ? `Line ${error.line}: ` : ""}
                  {error.message}
                </span>
                {error.line ? (
                  <button type="button" onClick={() => jumpToLine(error.line as number)}>
                    <span>Go to line {error.line}</span>
                  </button>
                ) : null}
              </>
            ) : (
              <span>{status}</span>
            )}
          </div>
        )}

        <div className="y2j-meta">
          <span className="y2j-chip">
            Mode <b>{mode === "yaml2json" ? "YAML → JSON" : "JSON → YAML"}</b>
          </span>
          <span className="y2j-chip">
            Indent <b>{indent}</b>
          </span>
          {meta?.docs && meta.docs > 1 ? (
            <span className="y2j-chip">
              Documents <b>{meta.docs}</b>
            </span>
          ) : null}
          <span className="y2j-chip">
            Runs <b>100% locally</b>
          </span>
          <span className="y2j-chip">
            Anchors · Aliases · Merge keys <b>supported</b>
          </span>
          <span className="y2j-chip">
            Block scalars <b>supported</b>
          </span>
        </div>

        <p className="y2j-note">
          Supported out of the box: nested maps and sequences, single/double quoted strings with escapes,
          plain multi-line scalars, literal <code>|</code> and folded <code>&gt;</code> block scalars with
          chomping (<code>-</code>, <code>+</code>) and indent indicators, anchors <code>&amp;</code>,
          aliases <code>*</code>, merge keys <code>&lt;&lt;</code>, core tags such as{" "}
          <code>!!str</code> / <code>!!int</code>, inline <code>[…]</code> and <code>{'{…}'}</code> collections
          (including multi-line), and <code>---</code> multi-document files. <code>.inf</code> and{" "}
          <code>.nan</code> are kept as literal strings because JSON has no representation for them.
          Unknown tags are ignored while the underlying value is preserved. Always review generated output
          before shipping it.
        </p>
      </div>
    </ToolShell>
  );
}