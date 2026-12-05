"use client";

import { useMemo, useState } from "react";
import ToolShell from "../ToolShell";

type DeveloperToolName =
  | "JSON Formatter"
  | "Regex Tester"
  | "XML Formatter"
  | "Base64 Decoder"
  | "Base64 Encoder"
  | "UUID Generator"
  | "JSON Validator"
  | "URL Encoder/Decoder"
  | "YAML to JSON"
  | "SQL Formatter"
  | "CSS Minifier"
  | "HTML Formatter"
  | "JSON to CSV";

function downloadText(value: string, name: string, type = "text/plain;charset=utf-8"): void {
  const url = URL.createObjectURL(new Blob([value], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(value: string): Promise<void> {
  if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser.");
  await navigator.clipboard.writeText(value);
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function encodeBase64(value: string, urlSafe: boolean): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  const encoded = btoa(binary);
  return urlSafe ? encoded.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : encoded;
}

function decodeBase64(value: string, urlSafe: boolean): string {
  let normalized = value.replace(/\s+/g, "");
  if (urlSafe) normalized = normalized.replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) || normalized.includes("=") && normalized.indexOf("=") < normalized.length - 2) {
    throw new Error("Enter valid Base64 text.");
  }
  normalized = normalized.replace(/=+$/, "");
  if (normalized.length % 4 === 1) throw new Error("The Base64 input has an invalid length.");
  normalized += "=".repeat((4 - (normalized.length % 4)) % 4);
  let binary: string;
  try {
    binary = atob(normalized);
  } catch {
    throw new Error("The input is not valid Base64.");
  }
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return `Decoded binary data (${bytes.length} bytes). This is not valid UTF-8 text.`;
  }
}

function createUuid(version: "v4" | "v7"): string {
  const bytes = randomBytes(16);
  if (version === "v7") {
    let timestamp = Date.now();
    for (let index = 5; index >= 0; index--) {
      bytes[index] = timestamp % 256;
      timestamp = Math.floor(timestamp / 256);
    }
    bytes[6] = (bytes[6] & 0x0f) | 0x70;
  } else {
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
  }
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function validateJsonSchema(value: unknown, schema: unknown, path = "$"): string[] {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) throw new Error("The schema must be a JSON object.");
  const rule = schema as Record<string, unknown>;
  const errors: string[] = [];
  const type = rule.type;
  const actualType = value === null ? "null" : Array.isArray(value) ? "array" : typeof value === "number" && Number.isInteger(value) ? "integer" : typeof value;
  if (typeof type === "string" && !(type === actualType || type === "number" && (actualType === "number" || actualType === "integer"))) {
    errors.push(`${path}: expected ${type}, received ${actualType}.`);
    return errors;
  }
  if (Array.isArray(rule.enum) && !rule.enum.some((candidate) => JSON.stringify(candidate) === JSON.stringify(value))) {
    errors.push(`${path}: value is not one of the allowed enum options.`);
  }
  if (typeof value === "string") {
    if (typeof rule.minLength === "number" && value.length < rule.minLength) errors.push(`${path}: must contain at least ${rule.minLength} characters.`);
    if (typeof rule.maxLength === "number" && value.length > rule.maxLength) errors.push(`${path}: must contain no more than ${rule.maxLength} characters.`);
    if (typeof rule.pattern === "string") {
      try {
        if (!new RegExp(rule.pattern).test(value)) errors.push(`${path}: does not match the required pattern.`);
      } catch {
        errors.push(`${path}: schema pattern is an invalid regular expression.`);
      }
    }
  }
  if (typeof value === "number") {
    if (typeof rule.minimum === "number" && value < rule.minimum) errors.push(`${path}: must be at least ${rule.minimum}.`);
    if (typeof rule.maximum === "number" && value > rule.maximum) errors.push(`${path}: must be no greater than ${rule.maximum}.`);
  }
  if (Array.isArray(value)) {
    if (typeof rule.minItems === "number" && value.length < rule.minItems) errors.push(`${path}: must contain at least ${rule.minItems} items.`);
    if (typeof rule.maxItems === "number" && value.length > rule.maxItems) errors.push(`${path}: must contain no more than ${rule.maxItems} items.`);
    if (rule.items && typeof rule.items === "object") {
      value.forEach((item, index) => errors.push(...validateJsonSchema(item, rule.items, `${path}[${index}]`)));
    }
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const objectValue = value as Record<string, unknown>;
    if (Array.isArray(rule.required)) {
      for (const key of rule.required) if (typeof key === "string" && !(key in objectValue)) errors.push(`${path}: required property "${key}" is missing.`);
    }
    if (rule.properties && typeof rule.properties === "object" && !Array.isArray(rule.properties)) {
      const properties = rule.properties as Record<string, unknown>;
      for (const [key, propertySchema] of Object.entries(properties)) {
        if (key in objectValue) errors.push(...validateJsonSchema(objectValue[key], propertySchema, `${path}.${key}`));
      }
    }
  }
  return errors;
}

function splitYamlComment(line: string): string {
  let quote = "";
  let bracketDepth = 0;
  for (let index = 0; index < line.length; index++) {
    const character = line[index];
    if (quote) {
      if (character === quote && line[index - 1] !== "\\") quote = "";
      continue;
    }
    if (character === "\"" || character === "'") quote = character;
    else if (character === "[" || character === "{") bracketDepth++;
    else if (character === "]" || character === "}") bracketDepth--;
    else if (character === "#" && bracketDepth === 0 && (index === 0 || /\s/.test(line[index - 1]))) return line.slice(0, index).trimEnd();
  }
  return line.trimEnd();
}

function splitYamlPair(value: string): [string, string] | null {
  let quote = "";
  let depth = 0;
  for (let index = 0; index < value.length; index++) {
    const character = value[index];
    if (quote) {
      if (character === quote && value[index - 1] !== "\\") quote = "";
      continue;
    }
    if (character === "\"" || character === "'") quote = character;
    else if (character === "[" || character === "{") depth++;
    else if (character === "]" || character === "}") depth--;
    else if (character === ":" && depth === 0 && (index + 1 === value.length || /\s/.test(value[index + 1]))) {
      return [value.slice(0, index).trim(), value.slice(index + 1).trim()];
    }
  }
  return null;
}

function parseYamlScalar(raw: string): unknown {
  const value = raw.trim();
  if (!value) return null;
  if (value.startsWith("!") || value.startsWith("&") || value.startsWith("*") || value.startsWith("|") || value.startsWith(">")) {
    throw new Error("YAML tags, anchors, aliases, and block scalars are not supported by this browser-safe parser.");
  }
  if (value === "null" || value === "Null" || value === "NULL" || value === "~") return null;
  if (/^(true|True|TRUE)$/.test(value)) return true;
  if (/^(false|False|FALSE)$/.test(value)) return false;
  if (/^[-+]?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][-+]?\d+)?$/.test(value)) return Number(value);
  if (value.startsWith("\"") && value.endsWith("\"")) {
    try { return JSON.parse(value); } catch { throw new Error(`Invalid quoted string: ${value}`); }
  }
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replace(/''/g, "'");
  if (value.startsWith("[") && value.endsWith("]")) {
    const inside = value.slice(1, -1).trim();
    return inside ? inside.split(/,(?![^[]*\])/).map(parseYamlScalar) : [];
  }
  if (value.startsWith("{") && value.endsWith("}")) {
    const inside = value.slice(1, -1).trim();
    const record: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    if (!inside) return record;
    for (const entry of inside.split(",")) {
      const pair = splitYamlPair(entry);
      if (!pair) throw new Error(`Invalid inline mapping entry: ${entry}`);
      record[String(parseYamlScalar(pair[0]))] = parseYamlScalar(pair[1]);
    }
    return record;
  }
  return value;
}

function yamlToJson(source: string): unknown {
  if (/\t/.test(source)) throw new Error("Tabs are not supported for YAML indentation. Use spaces.");
  const lines = source.replace(/^\uFEFF/, "").split(/\r?\n/).map((raw, index) => {
    const line = splitYamlComment(raw);
    return { indent: line.length - line.trimStart().length, text: line.trim(), number: index + 1 };
  }).filter((line) => line.text && line.text !== "---" && line.text !== "...");
  if (!lines.length) return null;
  let cursor = 0;
  const parseNode = (indent: number): unknown => {
    const current = lines[cursor];
    if (!current || current.indent !== indent) throw new Error(`Unexpected indentation near line ${current?.number ?? "end"}.`);
    const isSequence = current.text === "-" || current.text.startsWith("- ");
    if (isSequence) {
      const result: unknown[] = [];
      while (cursor < lines.length && lines[cursor].indent === indent && (lines[cursor].text === "-" || lines[cursor].text.startsWith("- "))) {
        const line = lines[cursor++];
        const itemText = line.text.slice(1).trim();
        if (!itemText) {
          result.push(cursor < lines.length && lines[cursor].indent > indent ? parseNode(lines[cursor].indent) : null);
          continue;
        }
        const firstPair = splitYamlPair(itemText);
        if (!firstPair) {
          result.push(parseYamlScalar(itemText));
          continue;
        }
        const object: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
        const firstKey = String(parseYamlScalar(firstPair[0]));
        object[firstKey] = firstPair[1] ? parseYamlScalar(firstPair[1]) : cursor < lines.length && lines[cursor].indent > indent + 1 ? parseNode(lines[cursor].indent) : null;
        while (cursor < lines.length && lines[cursor].indent > indent && !lines[cursor].text.startsWith("- ")) {
          const nested = lines[cursor];
          const pair = splitYamlPair(nested.text);
          if (!pair) throw new Error(`Expected a mapping key on line ${nested.number}.`);
          cursor++;
          const key = String(parseYamlScalar(pair[0]));
          object[key] = pair[1] ? parseYamlScalar(pair[1]) : cursor < lines.length && lines[cursor].indent > nested.indent ? parseNode(lines[cursor].indent) : null;
        }
        result.push(object);
      }
      return result;
    }
    const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    while (cursor < lines.length && lines[cursor].indent === indent && !lines[cursor].text.startsWith("- ")) {
      const line = lines[cursor++];
      const pair = splitYamlPair(line.text);
      if (!pair) throw new Error(`Expected a mapping key on line ${line.number}.`);
      const key = String(parseYamlScalar(pair[0]));
      if (Object.prototype.hasOwnProperty.call(result, key)) throw new Error(`Duplicate mapping key "${key}" on line ${line.number}.`);
      result[key] = pair[1] ? parseYamlScalar(pair[1]) : cursor < lines.length && lines[cursor].indent > indent ? parseNode(lines[cursor].indent) : null;
    }
    return result;
  };
  const parsed = parseNode(lines[0].indent);
  if (cursor < lines.length) throw new Error(`Could not parse line ${lines[cursor].number}; check indentation or unsupported YAML syntax.`);
  return parsed;
}

function formatSql(source: string, uppercase: boolean, indentSize: number): string {
  const tokens: string[] = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) { index++; continue; }
    if (char === "-" && source[index + 1] === "-") {
      let end = source.indexOf("\n", index);
      if (end < 0) end = source.length;
      tokens.push(source.slice(index, end));
      index = end;
      continue;
    }
    if (char === "/" && source[index + 1] === "*") {
      const end = source.indexOf("*/", index + 2);
      if (end < 0) throw new Error("An SQL block comment is not closed.");
      tokens.push(source.slice(index, end + 2));
      index = end + 2;
      continue;
    }
    if (char === "'" || char === "\"" || char === "`") {
      const quote = char;
      let end = index + 1;
      while (end < source.length) {
        if (source[end] === quote && source[end - 1] !== "\\") {
          if (source[end + 1] === quote) { end += 2; continue; }
          end++;
          break;
        }
        end++;
      }
      if (end > source.length || source[end - 1] !== quote) throw new Error("An SQL quoted value is not closed.");
      tokens.push(source.slice(index, end));
      index = end;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_$]*/.exec(source.slice(index));
    if (word) {
      tokens.push(word[0]);
      index += word[0].length;
    } else {
      const operator = /^(?:<=|>=|<>|!=|::|->>|->|:=)/.exec(source.slice(index));
      if (operator) { tokens.push(operator[0]); index += operator[0].length; }
      else { tokens.push(char); index++; }
    }
  }

  const clauses = new Set(["SELECT", "FROM", "WHERE", "GROUP", "ORDER", "HAVING", "LIMIT", "OFFSET", "UNION", "INSERT", "UPDATE", "DELETE", "VALUES", "SET", "JOIN", "LEFT", "RIGHT", "INNER", "OUTER", "FULL", "CROSS", "ON", "RETURNING", "WITH"]);
  const keywords = new Set([...clauses, "AS", "AND", "OR", "NOT", "NULL", "IS", "IN", "EXISTS", "CASE", "WHEN", "THEN", "ELSE", "END", "DISTINCT", "ASC", "DESC", "LIKE", "BETWEEN", "INTO", "CREATE", "ALTER", "DROP", "TABLE", "BY"]);
  const lines: string[] = [];
  let current = "";
  let depth = 0;
  const indent = () => " ".repeat(Math.max(0, depth) * indentSize);
  const flush = () => {
    if (current.trim()) lines.push(current.trimEnd());
    current = indent();
  };
  const append = (value: string, withSpace = true) => {
    if (!current) current = indent();
    if (withSpace && current.trim()) current += " ";
    current += value;
  };
  for (let tokenIndex = 0; tokenIndex < tokens.length; tokenIndex++) {
    const raw = tokens[tokenIndex];
    const upper = raw.toUpperCase();
    const next = tokens[tokenIndex + 1]?.toUpperCase();
    const isClause = clauses.has(upper) && !(upper === "LEFT" || upper === "RIGHT" || upper === "INNER" || upper === "OUTER" || upper === "FULL" || upper === "CROSS") || ["GROUP", "ORDER"].includes(upper);
    if (isClause && current.trim()) flush();
    if (raw === ")") {
      depth = Math.max(0, depth - 1);
      if (current.trim() && !current.trimEnd().endsWith("(")) append(raw);
      else append(raw, false);
      continue;
    }
    if (raw === "(") {
      append(raw, !current.trimEnd().endsWith("."));
      depth++;
      continue;
    }
    if (raw === ",") { append(","); flush(); continue; }
    if (raw === ";") { append(";"); flush(); continue; }
    if (upper === "AND" || upper === "OR") {
      flush();
      append(uppercase ? upper : raw);
      continue;
    }
    let value = raw;
    if (uppercase && keywords.has(upper)) value = upper;
    if (upper === "GROUP" || upper === "ORDER") value += ` ${tokens[++tokenIndex]?.toUpperCase() ?? ""}`;
    if (upper === "LEFT" || upper === "RIGHT" || upper === "INNER" || upper === "OUTER" || upper === "FULL" || upper === "CROSS") value += ` ${tokens[++tokenIndex]?.toUpperCase() ?? ""}`;
    append(value, raw !== ".");
    if ((upper === "SELECT" || upper === "SET" || upper === "VALUES") && next) flush();
  }
  flush();
  return lines.join("\n").trim();
}

function minifyCss(source: string): string {
  let result = "";
  let index = 0;
  let pendingSpace = false;
  let quote = "";
  while (index < source.length) {
    const char = source[index];
    if (quote) {
      result += char;
      if (char === "\\" && index + 1 < source.length) result += source[++index];
      else if (char === quote) quote = "";
      index++;
      continue;
    }
    if (char === "\"" || char === "'") {
      if (pendingSpace && /[\w#.)%]/.test(result.slice(-1))) result += " ";
      pendingSpace = false;
      quote = char;
      result += char;
      index++;
      continue;
    }
    if (char === "/" && source[index + 1] === "*") {
      const end = source.indexOf("*/", index + 2);
      if (end < 0) throw new Error("A CSS comment is not closed.");
      const comment = source.slice(index, end + 2);
      if (comment.startsWith("/*!")) result += comment;
      index = end + 2;
      pendingSpace = true;
      continue;
    }
    if (/\s/.test(char)) {
      pendingSpace = true;
      index++;
      continue;
    }
    if ("{}:;,>+~".includes(char)) {
      result = result.trimEnd();
      result += char;
      pendingSpace = false;
      index++;
      continue;
    }
    if (pendingSpace && result && /[\w#.)%]/.test(result.slice(-1)) && /[\w#.(]/.test(char)) result += " ";
    pendingSpace = false;
    result += char;
    index++;
  }
  return result.trim();
}

function escapeText(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char] ?? char);
}

function formatHtmlElement(element: Element, depth: number): string {
  const indent = "  ".repeat(depth);
  const attrs = Array.from(element.attributes).map((attribute) => ` ${attribute.name}="${escapeText(attribute.value)}"`).join("");
  const opening = `${indent}<${element.tagName.toLowerCase()}${attrs}>`;
  const voidTags = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
  if (voidTags.has(element.tagName.toLowerCase())) return opening.slice(0, -1) + ">";
  if (["pre", "script", "style", "textarea"].includes(element.tagName.toLowerCase())) {
    return `${opening}${element.textContent ?? ""}</${element.tagName.toLowerCase()}>`;
  }
  const children = Array.from(element.childNodes).filter((node) => node.nodeType !== Node.TEXT_NODE || (node.textContent ?? "").trim());
  if (!children.length) return `${opening}</${element.tagName.toLowerCase()}>`;
  const inlineOnly = children.every((node) => node.nodeType === Node.TEXT_NODE);
  if (inlineOnly) return `${opening}${escapeText(children.map((node) => node.textContent ?? "").join("").trim())}</${element.tagName.toLowerCase()}>`;
  const body = children.map((node) => {
    if (node.nodeType === Node.ELEMENT_NODE) return formatHtmlElement(node as Element, depth + 1);
    return `${"  ".repeat(depth + 1)}${escapeText((node.textContent ?? "").trim())}`;
  }).join("\n");
  return `${opening}\n${body}\n${indent}</${element.tagName.toLowerCase()}>`;
}

function formatHtml(source: string): string {
  const parsed = new DOMParser().parseFromString(source, "text/html");
  const doctype = source.match(/<!doctype\s+html[^>]*>/i)?.[0] ?? "<!doctype html>";
  const body = Array.from(parsed.childNodes).filter((node) => node.nodeType === Node.ELEMENT_NODE).map((node) => formatHtmlElement(node as Element, 0));
  return `${doctype}\n${body.join("\n")}`;
}

function formatXml(source: string, indentSize: number): string {
  const document = new DOMParser().parseFromString(source, "application/xml");
  const errorNode = document.querySelector("parsererror");
  if (errorNode) throw new Error(errorNode.textContent?.trim() || "Invalid XML document.");
  const indent = " ".repeat(indentSize);
  const render = (node: Node, depth: number): string => {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").trim();
    if (node.nodeType === Node.COMMENT_NODE) return `${indent.repeat(depth)}<!--${node.textContent ?? ""}-->`;
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const element = node as Element;
    const attrs = Array.from(element.attributes).map((attribute) => ` ${attribute.name}="${escapeText(attribute.value)}"`).join("");
    const children = Array.from(element.childNodes).filter((child) => child.nodeType !== Node.TEXT_NODE || (child.textContent ?? "").trim());
    if (!children.length) return `${indent.repeat(depth)}<${element.tagName}${attrs}/>`;
    if (children.length === 1 && children[0].nodeType === Node.TEXT_NODE) return `${indent.repeat(depth)}<${element.tagName}${attrs}>${escapeText(children[0].textContent ?? "")}</${element.tagName}>`;
    return `${indent.repeat(depth)}<${element.tagName}${attrs}>\n${children.map((child) => render(child, depth + 1)).filter(Boolean).join("\n")}\n${indent.repeat(depth)}</${element.tagName}>`;
  };
  const header = Array.from(document.childNodes).filter((node) => node.nodeType === Node.PROCESSING_INSTRUCTION_NODE).map((node) => `<?${node.nodeName} ${node.nodeValue ?? ""}?>`);
  const root = document.documentElement;
  if (!root || root.nodeName === "parsererror") throw new Error("XML document must have a single root element.");
  return [...header, render(root, 0)].join("\n");
}

function flatten(value: unknown, prefix = "", output: Record<string, string> = {}): Record<string, string> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) flatten(nested, prefix ? `${prefix}.${key}` : key, output);
  } else {
    output[prefix || "value"] = value === null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
  }
  return output;
}

function jsonToCsv(source: string, delimiter: string, includeHeader: boolean): string {
  const parsed: unknown = JSON.parse(source);
  const records = Array.isArray(parsed) ? parsed : [parsed];
  if (!records.length) throw new Error("The JSON array is empty.");
  const rows = records.map((record) => flatten(record));
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  if (!columns.length) throw new Error("The JSON data does not contain exportable fields.");
  const quote = (value: string) => `"${value.replace(/"/g, "\"\"")}"`;
  const output = rows.map((row) => columns.map((column) => quote(row[column] ?? "")).join(delimiter));
  if (includeHeader) output.unshift(columns.map(quote).join(delimiter));
  return output.join("\r\n");
}

function sortJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortJson);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, nested]) => [key, sortJson(nested)]));
  }
  return value;
}

export default function DeveloperTools({ toolName }: { toolName: DeveloperToolName }) {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [jsonIndent, setJsonIndent] = useState(2);
  const [sortKeys, setSortKeys] = useState(false);
  const [compact, setCompact] = useState(false);
  const [regex, setRegex] = useState("");
  const [regexFlags, setRegexFlags] = useState("g");
  const [replacement, setReplacement] = useState("");
  const [schema, setSchema] = useState("");
  const [urlMode, setUrlMode] = useState<"component" | "full" | "form">("component");
  const [urlAction, setUrlAction] = useState<"encode" | "decode">("encode");
  const [base64UrlSafe, setBase64UrlSafe] = useState(false);
  const [uuidVersion, setUuidVersion] = useState<"v4" | "v7">("v4");
  const [count, setCount] = useState(10);
  const [indentSize, setIndentSize] = useState(2);
  const [uppercaseSql, setUppercaseSql] = useState(true);
  const [delimiter, setDelimiter] = useState(",");
  const [csvHeader, setCsvHeader] = useState(true);

  const title = toolName;
  const description: Record<DeveloperToolName, string> = {
    "JSON Formatter": "Validate, pretty-print, minify, and optionally sort JSON object keys.",
    "Regex Tester": "Test JavaScript regular expressions against sample text, inspect capture groups, and preview replacements.",
    "XML Formatter": "Validate XML syntax, format nested elements, or produce a compact version.",
    "Base64 Decoder": "Decode standard or URL-safe Base64 as UTF-8 text, with clear errors for malformed input.",
    "Base64 Encoder": "Encode UTF-8 text to standard or URL-safe Base64.",
    "UUID Generator": "Generate cryptographically random UUID v4 or time-ordered UUID v7 identifiers.",
    "JSON Validator": "Validate JSON syntax and optionally check a practical subset of JSON Schema constraints.",
    "URL Encoder/Decoder": "Encode or decode URI components, full URIs, and form-encoded values.",
    "YAML to JSON": "Convert a safe subset of common YAML mappings, lists, and scalars to JSON.",
    "SQL Formatter": "Reformat common SQL clauses while preserving quoted text and comments.",
    "CSS Minifier": "Remove comments and unnecessary whitespace while preserving strings and important comments.",
    "HTML Formatter": "Format an HTML document for readability using the browser's HTML parser.",
    "JSON to CSV": "Flatten JSON objects and arrays into spreadsheet-friendly CSV with selectable delimiters.",
  };

  const regexResult = useMemo(() => {
    if (toolName !== "Regex Tester" || !regex) return { matches: [] as Array<{ index: number; text: string; groups: string[] }>, replaced: "", error: "" };
    try {
      if (/[^dgimsuvy]/.test(regexFlags) || new Set(regexFlags).size !== regexFlags.length) throw new Error("Use unique valid JavaScript regex flags only.");
      const expression = new RegExp(regex, regexFlags);
      const matches: Array<{ index: number; text: string; groups: string[] }> = [];
      if (expression.global || expression.sticky) {
        let match: RegExpExecArray | null;
        while ((match = expression.exec(input)) && matches.length < 500) {
          matches.push({ index: match.index, text: match[0], groups: match.slice(1) });
          if (match[0] === "") expression.lastIndex++;
        }
      } else {
        const match = expression.exec(input);
        if (match) matches.push({ index: match.index, text: match[0], groups: match.slice(1) });
      }
      return { matches, replaced: input.replace(expression, replacement), error: "" };
    } catch (caught) {
      return { matches: [], replaced: "", error: caught instanceof Error ? caught.message : "Invalid regular expression." };
    }
  }, [input, regex, regexFlags, replacement, toolName]);

  function reset() {
    setInput("");
    setOutput("");
    setError("");
    setStatus("");
    setBusy(false);
    setJsonIndent(2);
    setSortKeys(false);
    setCompact(false);
    setRegex("");
    setRegexFlags("g");
    setReplacement("");
    setSchema("");
    setUrlMode("component");
    setUrlAction("encode");
    setBase64UrlSafe(false);
    setUuidVersion("v4");
    setCount(10);
    setIndentSize(2);
    setUppercaseSql(true);
    setDelimiter(",");
    setCsvHeader(true);
  }

  async function run() {
    setError("");
    setStatus("");
    setOutput("");
    setBusy(true);
    try {
      let result = "";
      if (toolName === "JSON Formatter" || toolName === "JSON Validator" || toolName === "JSON to CSV") {
        const parsed: unknown = JSON.parse(input);
        if (toolName === "JSON Formatter") {
          result = JSON.stringify(sortKeys ? sortJson(parsed) : parsed, null, compact ? 0 : jsonIndent);
        } else if (toolName === "JSON Validator") {
          if (!schema.trim()) result = "Valid JSON syntax.";
          else {
            const schemaValue: unknown = JSON.parse(schema);
            const problems = validateJsonSchema(parsed, schemaValue);
            result = problems.length ? `JSON is syntactically valid but does not match the supplied schema:\n\n${problems.map((problem) => `• ${problem}`).join("\n")}` : "Valid JSON. It matches the supported schema constraints.";
          }
        } else {
          result = jsonToCsv(input, delimiter, csvHeader);
        }
      } else if (toolName === "Regex Tester") {
        if (!regex) throw new Error("Enter a regular expression.");
        if (regexResult.error) throw new Error(regexResult.error);
        result = regexResult.matches.map((match, index) => `${index + 1}. [${match.index}] ${JSON.stringify(match.text)}${match.groups.length ? `\n   Groups: ${match.groups.map((group) => JSON.stringify(group ?? null)).join(", ")}` : ""}`).join("\n") || "No matches found.";
      } else if (toolName === "XML Formatter") {
        if (!input.trim()) throw new Error("Paste XML to format.");
        result = compact ? new XMLSerializer().serializeToString(new DOMParser().parseFromString(input, "application/xml")) : formatXml(input, indentSize);
        if (/<parsererror/i.test(result)) throw new Error("XML is malformed. Correct the parse error before formatting.");
      } else if (toolName === "Base64 Encoder") {
        result = encodeBase64(input, base64UrlSafe);
      } else if (toolName === "Base64 Decoder") {
        result = decodeBase64(input, base64UrlSafe);
      } else if (toolName === "UUID Generator") {
        const total = Math.max(1, Math.min(1000, count));
        result = Array.from({ length: total }, () => createUuid(uuidVersion)).join("\n");
      } else if (toolName === "URL Encoder/Decoder") {
        if (!input.trim()) throw new Error("Enter text or URL data to process.");
        if (urlMode === "component") {
          result = urlAction === "encode" ? encodeURIComponent(input) : decodeURIComponent(input);
        } else if (urlMode === "full") {
          result = urlAction === "encode" ? encodeURI(input) : decodeURI(input);
        } else {
          if (urlAction === "encode") {
            const params = new URLSearchParams();
            for (const line of input.split(/\r?\n/).filter(Boolean)) {
              const separator = line.indexOf("=");
              if (separator < 0) throw new Error(`Use key=value on each form-data line. Invalid line: ${line}`);
              params.append(line.slice(0, separator).trim(), line.slice(separator + 1));
            }
            result = params.toString();
          } else {
            const params = new URLSearchParams(input);
            result = Array.from(params.entries()).map(([key, value]) => `${key}=${value}`).join("\n");
          }
        }
      } else if (toolName === "YAML to JSON") {
        result = JSON.stringify(yamlToJson(input), null, jsonIndent);
      } else if (toolName === "SQL Formatter") {
        result = formatSql(input, uppercaseSql, indentSize);
      } else if (toolName === "CSS Minifier") {
        result = minifyCss(input);
      } else if (toolName === "HTML Formatter") {
        result = formatHtml(input);
      }
      setOutput(result);
      setStatus("Done. Your data was processed locally in this browser.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The input could not be processed.");
    } finally {
      setBusy(false);
    }
  }

  async function copy(value = output) {
    setError("");
    try {
      await copyText(value);
      setStatus("Copied to clipboard.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not copy to clipboard.");
    }
  }

  const inputLabel = toolName === "Regex Tester" ? "Test text" : toolName === "UUID Generator" ? "UUID settings" : toolName === "YAML to JSON" ? "YAML source" : toolName === "SQL Formatter" ? "SQL source" : toolName === "CSS Minifier" ? "CSS source" : toolName === "HTML Formatter" ? "HTML source" : toolName === "JSON to CSV" ? "JSON data" : toolName === "XML Formatter" ? "XML source" : toolName === "URL Encoder/Decoder" ? "URL or encoded text" : toolName === "Base64 Encoder" ? "Text to encode" : toolName === "Base64 Decoder" ? "Base64 to decode" : toolName === "JSON Validator" || toolName === "JSON Formatter" ? "JSON source" : "Input";

  return (
    <ToolShell title={title} onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro"><div><span className="suite-eyebrow">DEVELOPER WORKBENCH · PRIVATE BY DESIGN</span><p>{description[toolName]}</p></div><span className="suite-local-badge">Runs locally</span></div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>{inputLabel}</h3>
            {toolName === "UUID Generator" ? (
              <>
                <label className="suite-field"><span>UUID version</span><select className="tool-input" value={uuidVersion} onChange={(event) => setUuidVersion(event.target.value as "v4" | "v7")}><option value="v4">Version 4 · random</option><option value="v7">Version 7 · time-ordered</option></select></label>
                <label className="suite-field"><span>Count · {count}</span><input type="range" min="1" max="1000" value={count} onChange={(event) => setCount(Number(event.target.value))} /></label>
                <p className="suite-muted">UUIDs are generated with the browser's cryptographic random-number generator. Version 7 embeds the current millisecond timestamp.</p>
              </>
            ) : (
              <label className="suite-field"><span>{inputLabel}</span><textarea className="tool-input suite-code-input" rows={12} value={input} onChange={(event) => { setInput(event.target.value); setError(""); }} placeholder={toolName === "JSON Formatter" || toolName === "JSON Validator" || toolName === "JSON to CSV" ? '{"name":"Ada","active":true}' : toolName === "Regex Tester" ? "Paste text to test against your expression…" : toolName === "XML Formatter" ? "<root><item>value</item></root>" : toolName === "Base64 Decoder" ? "SGVsbG8gV29ybGQh" : toolName === "YAML to JSON" ? "name: Ada\nskills:\n  - TypeScript\n  - CSS" : "Paste or type input here…"} /></label>
            )}

            {toolName === "Regex Tester" && (
              <>
                <label className="suite-field"><span>Regular expression</span><input className="tool-input suite-code-input" value={regex} onChange={(event) => setRegex(event.target.value)} placeholder="e.g. (\\w+)@(\\w+\\.\\w+)" /></label>
                <div className="suite-inline-flags">{["g", "i", "m", "s", "u"].map((flag) => <label key={flag}><input type="checkbox" checked={regexFlags.includes(flag)} onChange={(event) => setRegexFlags((current) => event.target.checked ? [...new Set(current + flag)].join("") : current.replace(flag, ""))} /> {flag}</label>)}</div>
                <label className="suite-field"><span>Replacement preview</span><input className="tool-input" value={replacement} onChange={(event) => setReplacement(event.target.value)} placeholder="Optional replacement text" /></label>
                <p className="suite-muted">JavaScript RegExp syntax is used. Patterns run locally against the current text.</p>
              </>
            )}

            {(toolName === "JSON Formatter" || toolName === "JSON Validator" || toolName === "JSON to CSV") && (
              <>
                {toolName === "JSON Formatter" && <><label className="suite-field"><span>Indent size</span><select className="tool-input" value={jsonIndent} onChange={(event) => setJsonIndent(Number(event.target.value))}>{[2, 4, 8].map((size) => <option key={size} value={size}>{size} spaces</option>)}</select></label><label className="suite-check"><input type="checkbox" checked={compact} onChange={(event) => setCompact(event.target.checked)} /> Minify output</label><label className="suite-check"><input type="checkbox" checked={sortKeys} onChange={(event) => setSortKeys(event.target.checked)} /> Sort object keys alphabetically</label></>}
                {toolName === "JSON Validator" && <label className="suite-field"><span>JSON Schema (optional)</span><textarea className="tool-input suite-code-input" rows={6} value={schema} onChange={(event) => setSchema(event.target.value)} placeholder={'{"type":"object","required":["id"],"properties":{"id":{"type":"string"}}}'} /></label>}
                {toolName === "JSON to CSV" && <><label className="suite-field"><span>CSV delimiter</span><select className="tool-input" value={delimiter} onChange={(event) => setDelimiter(event.target.value)}><option value=",">Comma</option><option value=";">Semicolon</option><option value={"\t"}>Tab</option><option value="|">Pipe</option></select></label><label className="suite-check"><input type="checkbox" checked={csvHeader} onChange={(event) => setCsvHeader(event.target.checked)} /> Include column headers</label></>}
              </>
            )}

            {(toolName === "XML Formatter" || toolName === "SQL Formatter") && <><label className="suite-field"><span>Indent size</span><select className="tool-input" value={indentSize} onChange={(event) => setIndentSize(Number(event.target.value))}>{[2, 4, 8].map((size) => <option key={size} value={size}>{size} spaces</option>)}</select></label>{toolName === "SQL Formatter" && <label className="suite-check"><input type="checkbox" checked={uppercaseSql} onChange={(event) => setUppercaseSql(event.target.checked)} /> Uppercase SQL keywords</label>}{toolName === "XML Formatter" && <label className="suite-check"><input type="checkbox" checked={compact} onChange={(event) => setCompact(event.target.checked)} /> Compact XML</label>}</>}

            {toolName === "Base64 Encoder" || toolName === "Base64 Decoder" ? <label className="suite-check"><input type="checkbox" checked={base64UrlSafe} onChange={(event) => setBase64UrlSafe(event.target.checked)} /> Use URL-safe Base64 variant</label> : null}
            {toolName === "URL Encoder/Decoder" && <><div className="suite-segment"><button type="button" className={urlAction === "encode" ? "is-active" : ""} onClick={() => setUrlAction("encode")}>Encode</button><button type="button" className={urlAction === "decode" ? "is-active" : ""} onClick={() => setUrlAction("decode")}>Decode</button></div><div className="suite-segment"><button type="button" className={urlMode === "component" ? "is-active" : ""} onClick={() => setUrlMode("component")}>URI component</button><button type="button" className={urlMode === "full" ? "is-active" : ""} onClick={() => setUrlMode("full")}>Full URI</button><button type="button" className={urlMode === "form" ? "is-active" : ""} onClick={() => setUrlMode("form")}>Form data</button></div><p className="suite-muted">{urlMode === "component" ? "Encode or decode individual query values and text." : urlMode === "full" ? "Encode or decode a complete URI while preserving URI delimiters." : "Encode one key=value pair per line, or decode a query string into key/value lines."}</p></>}
            {toolName === "YAML to JSON" && <label className="suite-field"><span>JSON indentation</span><select className="tool-input" value={jsonIndent} onChange={(event) => setJsonIndent(Number(event.target.value))}><option value={2}>2 spaces</option><option value={4}>4 spaces</option></select></label>}
          </section>

          <section className="suite-card">
            <div className="suite-output-heading"><div><h3>{toolName === "Regex Tester" ? "Match results" : "Output"}</h3><span className="suite-muted">{toolName === "JSON Validator" ? "Syntax validation plus optional supported schema rules" : "Input is not uploaded to a server."}</span></div></div>
            {toolName === "Regex Tester" && !regexResult.error && (
              <div className="suite-match-summary">
                <strong>{regexResult.matches.length} match{regexResult.matches.length === 1 ? "" : "es"}</strong>
                <p className="suite-muted">Replacement preview</p>
                <textarea className="tool-input suite-code-input" rows={3} readOnly value={regexResult.replaced} />
                <ul>{regexResult.matches.map((match, index) => <li key={`${match.index}-${index}`}><code>{match.index}: {JSON.stringify(match.text)}</code>{match.groups.length > 0 && <small> Groups: {match.groups.map((group) => JSON.stringify(group ?? null)).join(", ")}</small>}</li>)}</ul>
              </div>
            )}
            {toolName === "Regex Tester" && regexResult.error && <p className="suite-message is-error" role="alert">{regexResult.error}</p>}
            {toolName !== "Regex Tester" && <textarea className="tool-input suite-code-input" rows={14} readOnly value={output} placeholder="Your formatted or converted result will appear here." />}
            <div className="suite-actions">
              <button type="button" className="btn" onClick={() => void run()} disabled={busy}>{busy ? "Working…" : toolName === "UUID Generator" ? "Generate UUIDs" : toolName === "JSON Validator" ? "Validate JSON" : "Process"}</button>
              <button type="button" className="tool-secondary-button" onClick={() => void copy(toolName === "Regex Tester" ? regexResult.replaced : output)} disabled={toolName === "Regex Tester" ? !regexResult.replaced : !output}>Copy result</button>
              <button type="button" className="tool-secondary-button" onClick={() => downloadText(toolName === "JSON to CSV" ? output : output, toolName.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-") + (toolName === "JSON to CSV" ? ".csv" : toolName === "JSON Formatter" || toolName === "JSON Validator" || toolName === "YAML to JSON" ? ".json" : toolName === "XML Formatter" ? ".xml" : toolName === "HTML Formatter" ? ".html" : ".txt"))} disabled={!output}>Download</button>
            </div>
            {(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
          </section>
        </div>
        {toolName === "YAML to JSON" && <p className="suite-muted">This safe parser supports common indentation-based maps and lists, strings, numbers, booleans, nulls, and simple flow lists/maps. YAML tags, anchors, aliases, and block scalars are rejected rather than evaluated.</p>}
      </div>
    </ToolShell>
  );
}
