"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, KeyboardEvent, ReactNode } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Types & constants                                                   */
/* ------------------------------------------------------------------ */

const MAX_BYTES = 10 * 1024 * 1024;
const STORAGE_KEY = "toolsab-xml-to-json-settings-v1";
const OMIT = Symbol("omit");

type EmptyMode = "empty" | "null" | "omit";
type IndentMode = "2" | "4" | "tab" | "min";

interface ConvertOptions {
  includeRoot: boolean;
  includeAttributes: boolean;
  attributePrefix: string;
  textKey: string;
  parseValues: boolean;
  emptyMode: EmptyMode;
  trimText: boolean;
  stripNamespaces: boolean;
  alwaysArray: boolean;
  forceArrays: string;
}

interface ViewOptions {
  indent: IndentMode;
  sortKeys: boolean;
}

interface ConvertResult {
  value: unknown;
  elements: number;
  attributes: number;
  depth: number;
  arrays: number;
  nodes: number;
  rootName: string;
  ms: number;
}

interface Failure {
  message: string;
  line?: number;
  column?: number;
}

type ParseResult =
  | { ok: true; doc: Document; declaration: string; doctype: string }
  | ({ ok: false } & Failure);

type ConvertOutcome = { ok: true; result: ConvertResult } | ({ ok: false } & Failure);

const DEFAULT_CONV: ConvertOptions = {
  includeRoot: true,
  includeAttributes: true,
  attributePrefix: "@",
  textKey: "#text",
  parseValues: false,
  emptyMode: "empty",
  trimText: true,
  stripNamespaces: false,
  alwaysArray: false,
  forceArrays: "",
};

const DEFAULT_VIEW: ViewOptions = { indent: "2", sortKeys: false };

const SAMPLES: { id: string; label: string; xml: string }[] = [
  {
    id: "catalog",
    label: "Book catalog (attributes, repeated tags)",
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<catalog>
  <book id="bk101" available="true">
    <author>Gambardella, Matthew</author>
    <title>XML Developer's Guide</title>
    <price currency="USD">44.95</price>
    <genre>Computer</genre>
    <tags>
      <tag>xml</tag>
      <tag>guide</tag>
    </tags>
  </book>
  <book id="bk102" available="false">
    <author>Ralls, Kim</author>
    <title>Midnight Rain</title>
    <price currency="USD">5.95</price>
    <genre>Fantasy</genre>
    <tags>
      <tag>fantasy</tag>
    </tags>
  </book>
</catalog>`,
  },
  {
    id: "rss",
    label: "RSS feed (CDATA, text with attributes)",
    xml: `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>ToolsAB Updates</title>
    <link>https://example.com</link>
    <description>Latest releases</description>
    <item>
      <title>New converter released</title>
      <link>https://example.com/converter</link>
      <description><![CDATA[<p>Convert <b>XML</b> to JSON instantly.</p>]]></description>
      <guid isPermaLink="false">item-001</guid>
      <pubDate>Wed, 09 Dec 2026 08:00:00 GMT</pubDate>
    </item>
    <item>
      <title>Image tools update</title>
      <link>https://example.com/images</link>
      <description>Faster compression and resizing.</description>
      <guid isPermaLink="false">item-002</guid>
      <pubDate>Tue, 08 Dec 2026 08:00:00 GMT</pubDate>
    </item>
  </channel>
</rss>`,
  },
  {
    id: "soap",
    label: "SOAP envelope (namespaces)",
    xml: `<?xml version="1.0"?>
<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope" xmlns:m="https://example.com/stock">
  <soap:Header>
    <m:Auth token="abc123"/>
  </soap:Header>
  <soap:Body>
    <m:GetStockPrice>
      <m:StockName>ACME</m:StockName>
      <m:Quantity>150</m:Quantity>
      <m:Live>true</m:Live>
    </m:GetStockPrice>
  </soap:Body>
</soap:Envelope>`,
  },
  {
    id: "config",
    label: "App config (empty tags, comments)",
    xml: `<configuration>
  <!-- Database settings -->
  <database host="localhost" port="5432" ssl="false">
    <name>production</name>
    <password/>
    <pool min="2" max="20"/>
  </database>
  <features>
    <feature enabled="true">search</feature>
    <feature enabled="false">beta-editor</feature>
    <feature enabled="true">export</feature>
  </features>
  <notes>Rolled out on <b>Dec 9</b> by the platform team.</notes>
</configuration>`,
  },
];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function byteLength(text: string): number {
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text).length;
  return text.length;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function hasOwn(target: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(target, key);
}

function failure(message: string, line?: number, column?: number): { ok: false } & Failure {
  return { ok: false, message, line, column };
}

function parseXml(source: string): ParseResult {
  const text = source.replace(/^\uFEFF/, "");
  if (!text.trim()) return failure("Paste, type or upload some XML first.");
  if (/^\s*[[{]/.test(text)) {
    return failure("This looks like JSON, not XML. Paste markup that starts with a tag such as <root>.");
  }
  if (/<!DOCTYPE[^>[]*\[/i.test(text)) {
    return failure("DOCTYPE declarations with an internal [ ... ] subset are not supported for safety. Remove that section and try again.");
  }

  const leading = text.match(/^\s*/)?.[0] ?? "";
  const leadingLines = (leading.match(/\n/g) ?? []).length;
  const doc = new DOMParser().parseFromString(text.trim(), "application/xml");
  const bad = doc.getElementsByTagName("parsererror")[0];

  if (bad || !doc.documentElement) {
    const raw = (bad?.textContent ?? "").replace(/\s+/g, " ").trim();
    let message = "The XML is not well-formed. Check tag names, nesting and closing tags.";
    let line: number | undefined;
    let column: number | undefined;
    const chromeStyle = raw.match(/error on line (\d+) at column (\d+):\s*(.*?)(?:\s*Below is a rendering.*)?$/i);
    const firefoxStyle = raw.match(/Line Number (\d+), Column (\d+)/i);
    if (chromeStyle) {
      line = Number(chromeStyle[1]);
      column = Number(chromeStyle[2]);
      message = chromeStyle[3].trim() || message;
    } else if (firefoxStyle) {
      line = Number(firefoxStyle[1]);
      column = Number(firefoxStyle[2]);
      message = raw.split(/Location:/i)[0].replace(/^XML Parsing Error:\s*/i, "").trim() || message;
    } else if (raw) {
      message = raw.slice(0, 220);
    }
    return failure(message, line === undefined ? undefined : line + leadingLines, column);
  }

  return {
    ok: true,
    doc,
    declaration: text.match(/^\s*(<\?xml[\s\S]*?\?>)/)?.[1] ?? "",
    doctype: text.match(/<!DOCTYPE[^>]*>/i)?.[0] ?? "",
  };
}

const NUMBER_PATTERN = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function parseScalar(value: string, detect: boolean): string | number | boolean {
  if (!detect) return value;
  const trimmed = value.trim();
  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed !== "-0" && NUMBER_PATTERN.test(trimmed) && trimmed.replace(/[-.eE+]/g, "").length <= 15) {
    const number = Number(trimmed);
    if (Number.isFinite(number)) return number;
  }
  return value;
}

function addKey(target: Record<string, unknown>, key: string, value: unknown, forceArray: boolean) {
  if (!hasOwn(target, key)) {
    target[key] = forceArray ? [value] : value;
    return;
  }
  const current = target[key];
  if (Array.isArray(current)) current.push(value);
  else target[key] = [current, value];
}

interface Context {
  o: ConvertOptions;
  force: Set<string>;
  elements: number;
  attributes: number;
  depth: number;
}

function elementName(element: Element, ctx: Context): string {
  return ctx.o.stripNamespaces ? element.localName || element.tagName : element.tagName;
}

function convertElement(element: Element, ctx: Context, depth: number, isRoot: boolean): unknown {
  const o = ctx.o;
  ctx.elements += 1;
  if (depth > ctx.depth) ctx.depth = depth;

  const children = Array.from(element.children);
  let raw = "";
  for (const node of Array.from(element.childNodes)) {
    if (node.nodeType === 3 || node.nodeType === 4) raw += node.nodeValue ?? "";
  }
  let text = o.trimText ? raw.trim() : raw;
  if (!o.trimText && children.length && !raw.trim()) text = "";

  const attributes: Attr[] = [];
  if (o.includeAttributes) {
    for (const attribute of Array.from(element.attributes)) {
      if (o.stripNamespaces && (attribute.name === "xmlns" || attribute.name.startsWith("xmlns:"))) continue;
      attributes.push(attribute);
    }
  }
  ctx.attributes += attributes.length;

  if (!children.length && !attributes.length) {
    if (text === "") {
      if (o.emptyMode === "null") return null;
      if (o.emptyMode === "omit" && !isRoot) return OMIT;
      return "";
    }
    return parseScalar(text, o.parseValues);
  }

  const result: Record<string, unknown> = Object.create(null);
  for (const attribute of attributes) {
    const name = o.stripNamespaces ? attribute.localName || attribute.name : attribute.name;
    addKey(result, o.attributePrefix + name, parseScalar(attribute.value, o.parseValues), false);
  }
  for (const child of children) {
    const value = convertElement(child, ctx, depth + 1, false);
    if (value === OMIT) continue;
    const key = elementName(child, ctx);
    addKey(result, key, value, o.alwaysArray || ctx.force.has(key));
  }
  if (text !== "") addKey(result, o.textKey || "#text", parseScalar(text, o.parseValues), false);
  return result;
}

function analyze(value: unknown): { arrays: number; nodes: number } {
  let arrays = 0;
  let nodes = 0;
  const walk = (item: unknown) => {
    nodes += 1;
    if (Array.isArray(item)) {
      arrays += 1;
      for (const child of item) walk(child);
    } else if (item && typeof item === "object") {
      for (const child of Object.values(item as Record<string, unknown>)) walk(child);
    }
  };
  walk(value);
  return { arrays, nodes };
}

function convertXml(source: string, o: ConvertOptions): ConvertOutcome {
  const started = performance.now();
  try {
    const parsed = parseXml(source);
    if (!parsed.ok) return { ok: false, message: parsed.message, line: parsed.line, column: parsed.column };

    const ctx: Context = {
      o,
      force: new Set(o.forceArrays.split(/[\s,]+/).filter(Boolean)),
      elements: 0,
      attributes: 0,
      depth: 0,
    };
    const root = parsed.doc.documentElement;
    const rootName = elementName(root, ctx);
    const rootValue = convertElement(root, ctx, 1, true);
    let value: unknown = rootValue;
    if (o.includeRoot) {
      const wrapper: Record<string, unknown> = Object.create(null);
      wrapper[rootName] = rootValue;
      value = wrapper;
    }
    const { arrays, nodes } = analyze(value);
    return {
      ok: true,
      result: {
        value,
        elements: ctx.elements,
        attributes: ctx.attributes,
        depth: ctx.depth,
        arrays,
        nodes,
        rootName,
        ms: performance.now() - started,
      },
    };
  } catch (caught) {
    if (caught instanceof RangeError) {
      return failure("The XML is nested too deeply to convert in the browser.");
    }
    return failure(caught instanceof Error ? caught.message : "The XML could not be converted.");
  }
}

function sortDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortDeep);
  if (value && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = Object.create(null);
    for (const key of Object.keys(source).sort((a, b) => a.localeCompare(b))) out[key] = sortDeep(source[key]);
    return out;
  }
  return value;
}

function escapeXml(value: string, attribute = false): string {
  let out = value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  if (attribute) out = out.replace(/"/g, "&quot;");
  return out;
}

function writeNode(node: Node, depth: number, unit: string, out: string[]) {
  const pad = unit.repeat(depth);
  switch (node.nodeType) {
    case 1: {
      const element = node as Element;
      const attributes = Array.from(element.attributes)
        .map((attribute) => ` ${attribute.name}="${escapeXml(attribute.value, true)}"`)
        .join("");
      const kids = Array.from(element.childNodes).filter(
        (child) => !(child.nodeType === 3 && !(child.nodeValue ?? "").trim()),
      );
      if (!kids.length) {
        out.push(`${pad}<${element.tagName}${attributes}/>`);
        return;
      }
      if (kids.every((child) => child.nodeType === 3 || child.nodeType === 4)) {
        const inner = kids
          .map((child) => (child.nodeType === 4 ? `<![CDATA[${child.nodeValue ?? ""}]]>` : escapeXml((child.nodeValue ?? "").trim())))
          .join("");
        out.push(`${pad}<${element.tagName}${attributes}>${inner}</${element.tagName}>`);
        return;
      }
      out.push(`${pad}<${element.tagName}${attributes}>`);
      for (const child of kids) writeNode(child, depth + 1, unit, out);
      out.push(`${pad}</${element.tagName}>`);
      return;
    }
    case 3: {
      const text = (node.nodeValue ?? "").trim();
      if (text) out.push(pad + escapeXml(text));
      return;
    }
    case 4:
      out.push(`${pad}<![CDATA[${node.nodeValue ?? ""}]]>`);
      return;
    case 8:
      out.push(`${pad}<!--${node.nodeValue ?? ""}-->`);
      return;
    case 7: {
      const instruction = node as ProcessingInstruction;
      out.push(`${pad}<?${instruction.target}${instruction.data ? ` ${instruction.data}` : ""}?>`);
      return;
    }
    default:
      return;
  }
}

function treePath(parent: string, key: string | number): string {
  if (typeof key === "number") return `${parent}[${key}]`;
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `${parent}.${key}` : `${parent}["${key.replace(/"/g, '\\"')}"]`;
}

/* ------------------------------------------------------------------ */
/* Small components                                                    */
/* ------------------------------------------------------------------ */

function Highlighted({ text }: { text: string }) {
  const nodes = useMemo(() => {
    const out: ReactNode[] = [];
    const pattern = /("(?:\\.|[^"\\])*")(\s*:)?|\b(?:true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
    let last = 0;
    let index = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > last) out.push(text.slice(last, match.index));
      const token = match[0];
      if (match[1]) {
        if (match[2]) {
          out.push(
            <span key={index++} className="x2j-key">
              {match[1]}
            </span>,
            match[2],
          );
        } else {
          out.push(
            <span key={index++} className="x2j-str">
              {token}
            </span>,
          );
        }
      } else {
        const cls = token === "true" || token === "false" ? "x2j-bool" : token === "null" ? "x2j-null" : "x2j-num";
        out.push(
          <span key={index++} className={cls}>
            {token}
          </span>,
        );
      }
      last = pattern.lastIndex;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }, [text]);
  return <>{nodes}</>;
}

function Scalar({ value }: { value: unknown }) {
  if (value === null) return <span className="x2j-null">null</span>;
  if (typeof value === "string") {
    const shown = value.length > 400 ? `${value.slice(0, 400)}…` : value;
    return <span className="x2j-str">{`"${shown}"`}</span>;
  }
  if (typeof value === "boolean") return <span className="x2j-bool">{String(value)}</span>;
  return <span className="x2j-num">{String(value)}</span>;
}

function TreeNode({
  label,
  value,
  path,
  depth,
  level,
  onCopy,
}: {
  label: string | number;
  value: unknown;
  path: string;
  depth: number;
  level: number;
  onCopy: (path: string) => void;
}) {
  const [open, setOpen] = useState<boolean | null>(null);
  const [limit, setLimit] = useState(100);
  const isContainer = value !== null && typeof value === "object";
  const isArray = Array.isArray(value);
  const expanded = open ?? depth < level;

  const keyButton = (
    <button type="button" className={`x2j-tn-key${typeof label === "number" ? " is-index" : ""}`} onClick={() => onCopy(path)} title={`Copy path ${path}`}>
      {label}
    </button>
  );

  if (!isContainer) {
    return (
      <div className="x2j-tn-row">
        <span className="x2j-tn-spacer" />
        {keyButton}
        <span className="x2j-tn-colon">:</span>
        <Scalar value={value} />
      </div>
    );
  }

  const entries: [string | number, unknown][] = isArray
    ? (value as unknown[]).map((item, index) => [index, item])
    : Object.entries(value as Record<string, unknown>);

  return (
    <div>
      <div className="x2j-tn-row">
        <button type="button" className="x2j-tn-caret" aria-expanded={expanded} aria-label={expanded ? "Collapse" : "Expand"} onClick={() => setOpen(!expanded)}>
          {expanded ? "▾" : "▸"}
        </button>
        {keyButton}
        <span className="x2j-tn-colon">:</span>
        <span className="x2j-tn-summary">{isArray ? `[ ${entries.length} item${entries.length === 1 ? "" : "s"} ]` : `{ ${entries.length} key${entries.length === 1 ? "" : "s"} }`}</span>
      </div>
      {expanded && (
        <div className="x2j-tn-children">
          {entries.slice(0, limit).map(([key, child]) => (
            <TreeNode key={String(key)} label={key} value={child} path={treePath(path, key)} depth={depth + 1} level={level} onCopy={onCopy} />
          ))}
          {entries.length > limit && (
            <button type="button" className="x2j-tn-more" onClick={() => setLimit(limit + 200)}>
              Show 200 more ({entries.length - limit} remaining)
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (value: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="x2j-toggle">
      <input type="checkbox" checked={checked} onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.checked)} />
      <span className="x2j-track" aria-hidden="true" />
      <span className="x2j-toggle-text">
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
    </label>
  );
}

/* ------------------------------------------------------------------ */
/* Main component                                                      */
/* ------------------------------------------------------------------ */

export default function XmlToJsonConverter() {
  const [xml, setXml] = useState("");
  const [conv, setConv] = useState<ConvertOptions>(DEFAULT_CONV);
  const [view, setView] = useState<ViewOptions>(DEFAULT_VIEW);
  const [live, setLive] = useState(true);
  const [tab, setTab] = useState<"code" | "tree">("code");
  const [result, setResult] = useState<ConvertResult | null>(null);
  const [error, setError] = useState<Failure | null>(null);
  const [stale, setStale] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [fileName, setFileName] = useState("");
  const [dragging, setDragging] = useState(false);
  const [treeLevel, setTreeLevel] = useState(2);
  const [treeNonce, setTreeNonce] = useState(0);
  const [ready, setReady] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const gutterRef = useRef<HTMLPreElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const noticeTimer = useRef<number | null>(null);

  /* settings persistence */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as { conv?: Partial<ConvertOptions>; view?: Partial<ViewOptions>; live?: boolean };
        if (saved.conv) setConv({ ...DEFAULT_CONV, ...saved.conv });
        if (saved.view) setView({ ...DEFAULT_VIEW, ...saved.view });
        if (typeof saved.live === "boolean") setLive(saved.live);
      }
    } catch {
      /* ignore unreadable settings */
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ conv, view, live }));
    } catch {
      /* storage may be unavailable */
    }
  }, [conv, view, live, ready]);

  useEffect(() => {
    return () => {
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    };
  }, []);

  function flash(kind: "ok" | "error", text: string) {
    setNotice({ kind, text });
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 3500);
  }

  function setC<K extends keyof ConvertOptions>(key: K, value: ConvertOptions[K]) {
    setConv((previous) => ({ ...previous, [key]: value }));
  }

  /* derived input info */
  const inputBytes = useMemo(() => byteLength(xml), [xml]);
  const lineCount = useMemo(() => (xml ? xml.split("\n").length : 0), [xml]);
  const gutterText = useMemo(() => {
    if (lineCount > 30000) return "";
    return Array.from({ length: Math.max(lineCount, 1) }, (_, index) => index + 1).join("\n");
  }, [lineCount]);

  /* conversion */
  const run = useCallback(() => {
    if (!xml.trim()) {
      setResult(null);
      setError(null);
      setStale(false);
      return;
    }
    if (inputBytes > MAX_BYTES) {
      setError({ message: "The input is larger than 10 MB. Split the file and convert it in parts." });
      return;
    }
    const outcome = convertXml(xml, conv);
    if (outcome.ok) {
      setResult(outcome.result);
      setError(null);
    } else {
      setError({ message: outcome.message, line: outcome.line, column: outcome.column });
    }
    setStale(false);
  }, [xml, conv, inputBytes]);

  useEffect(() => {
    if (!ready || !live) return;
    if (!xml.trim()) {
      setResult(null);
      setError(null);
      setStale(false);
      return;
    }
    const timer = window.setTimeout(run, 350);
    return () => window.clearTimeout(timer);
  }, [run, live, ready, xml]);

  useEffect(() => {
    if (!live) setStale(true);
  }, [xml, conv, live]);

  const finalValue = useMemo(() => {
    if (!result) return undefined;
    return view.sortKeys ? sortDeep(result.value) : result.value;
  }, [result, view.sortKeys]);

  const jsonText = useMemo(() => {
    if (finalValue === undefined) return "";
    const space = view.indent === "tab" ? "\t" : view.indent === "4" ? 4 : view.indent === "min" ? 0 : 2;
    return JSON.stringify(finalValue, null, space) ?? "";
  }, [finalValue, view.indent]);

  const outputBytes = useMemo(() => byteLength(jsonText), [jsonText]);
  const outputLines = useMemo(() => (jsonText ? jsonText.split("\n").length : 0), [jsonText]);

  /* actions */
  async function copyText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      flash("ok", label);
    } catch {
      try {
        const area = window.document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";
        window.document.body.appendChild(area);
        area.select();
        const worked = window.document.execCommand("copy");
        window.document.body.removeChild(area);
        if (worked) flash("ok", label);
        else flash("error", "Clipboard access is unavailable in this browser.");
      } catch {
        flash("error", "Clipboard access is unavailable in this browser.");
      }
    }
  }

  function downloadJson() {
    if (!jsonText) return;
    const base = fileName.replace(/\.[^.]+$/, "") || "converted";
    const url = URL.createObjectURL(new Blob([jsonText], { type: "application/json;charset=utf-8" }));
    const anchor = window.document.createElement("a");
    anchor.href = url;
    anchor.download = `${base}.json`;
    window.document.body.appendChild(anchor);
    anchor.click();
    window.document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    flash("ok", `Downloaded ${base}.json`);
  }

  async function handleFile(file: File | null | undefined) {
    if (!file) return;
    if (file.size > MAX_BYTES) {
      flash("error", "That file is larger than 10 MB. Split it and try again.");
      return;
    }
    try {
      const text = await file.text();
      setXml(text.replace(/\r\n?/g, "\n"));
      setFileName(file.name);
      flash("ok", `Loaded ${file.name}`);
    } catch {
      flash("error", "That file could not be read.");
    }
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        flash("error", "The clipboard is empty.");
        return;
      }
      setXml(text.replace(/\r\n?/g, "\n"));
      setFileName("");
      flash("ok", "Pasted from the clipboard.");
    } catch {
      flash("error", "Clipboard access was blocked. Paste into the editor with Ctrl+V instead.");
    }
  }

  function loadSample(id: string) {
    const sample = SAMPLES.find((item) => item.id === id);
    if (!sample) return;
    setXml(sample.xml);
    setFileName(`${sample.id}.xml`);
  }

  function reformat(pretty: boolean) {
    const parsed = parseXml(xml);
    if (!parsed.ok) {
      setError({ message: parsed.message, line: parsed.line, column: parsed.column });
      flash("error", "Fix the XML errors first.");
      return;
    }
    const unit = view.indent === "tab" ? "\t" : view.indent === "4" ? "    " : "  ";
    const lines: string[] = [];
    for (const node of Array.from(parsed.doc.childNodes)) writeNode(node, 0, pretty ? unit : "", lines);
    const head = [parsed.declaration, parsed.doctype].filter(Boolean);
    setXml([...head, ...lines].join(pretty ? "\n" : ""));
    flash("ok", pretty ? "XML beautified." : "XML minified.");
  }

  function jumpToError() {
    if (!error?.line) return;
    const area = textareaRef.current;
    if (!area) return;
    const lines = xml.split("\n");
    let offset = 0;
    for (let index = 0; index < Math.min(error.line - 1, lines.length); index += 1) offset += lines[index].length + 1;
    offset = Math.min(xml.length, offset + Math.max(0, (error.column ?? 1) - 1));
    area.focus();
    area.setSelectionRange(offset, Math.min(xml.length, offset + 1));
    const lineHeight = parseFloat(window.getComputedStyle(area).lineHeight) || 20;
    area.scrollTop = Math.max(0, (error.line - 3) * lineHeight);
  }

  function resetAll() {
    setXml("");
    setResult(null);
    setError(null);
    setStale(false);
    setConv(DEFAULT_CONV);
    setView(DEFAULT_VIEW);
    setLive(true);
    setTab("code");
    setFileName("");
    setNotice(null);
  }

  function expandAll() {
    setTreeLevel(result && result.nodes > 3000 ? 6 : 9999);
    setTreeNonce((value) => value + 1);
  }

  function collapseAll() {
    setTreeLevel(1);
    setTreeNonce((value) => value + 1);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void handleFile(event.dataTransfer.files?.[0]);
  }

  function onEditorKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      run();
    }
  }

  const hasOutput = Boolean(result) && jsonText !== "";
  const compactSize = result ? `${formatBytes(inputBytes)} → ${formatBytes(outputBytes)}` : "–";

  return (
    <ToolShell title="XML to JSON Converter" wide onReset={resetAll}>
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      <div className="x2j">
        {/* Intro */}
        <header className="x2j-hero">
          <div className="x2j-hero-copy">
            <h2>Convert XML to clean JSON in seconds</h2>
            <p>Paste, drop or upload XML, tune how attributes, text, arrays and namespaces map, then copy or download the result. Your data never leaves this browser tab.</p>
          </div>
          <div className="x2j-badges">
            <span>Runs locally</span>
            <span>Files up to 10 MB</span>
            <span>Live preview</span>
          </div>
        </header>

        {/* Toolbar */}
        <div className="x2j-toolbar" role="toolbar" aria-label="XML tools">
          <div className="x2j-toolbar-group">
            <select
              className="x2j-select"
              aria-label="Load a sample"
              value=""
              onChange={(event) => loadSample(event.target.value)}
            >
              <option value="">Load sample…</option>
              {SAMPLES.map((sample) => (
                <option key={sample.id} value={sample.id}>
                  {sample.label}
                </option>
              ))}
            </select>
            <button type="button" className="x2j-btn" onClick={() => fileRef.current?.click()}>
              Upload file
            </button>
            <button type="button" className="x2j-btn" onClick={() => void pasteFromClipboard()}>
              Paste
            </button>
            <button type="button" className="x2j-btn" disabled={!xml.trim()} onClick={() => reformat(true)}>
              Beautify XML
            </button>
            <button type="button" className="x2j-btn" disabled={!xml.trim()} onClick={() => reformat(false)}>
              Minify XML
            </button>
            <button
              type="button"
              className="x2j-btn"
              disabled={!xml}
              onClick={() => {
                setXml("");
                setFileName("");
              }}
            >
              Clear
            </button>
            <input
              ref={fileRef}
              type="file"
              hidden
              accept=".xml,.svg,.rss,.atom,.xsd,.xhtml,.kml,.gpx,.plist,text/xml,application/xml,text/plain"
              onChange={(event) => {
                void handleFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </div>
          <div className="x2j-toolbar-group">
            <Toggle checked={live} onChange={setLive} label="Convert as I type" />
            <button type="button" className="x2j-btn x2j-btn-primary" onClick={run} disabled={!xml.trim()}>
              Convert to JSON
            </button>
          </div>
        </div>

        {/* Options */}
        <section className="x2j-options" aria-label="Conversion options">
          <div className="x2j-group">
            <h3>Structure</h3>
            <Toggle checked={conv.includeRoot} onChange={(value) => setC("includeRoot", value)} label="Keep root element" hint="Wrap the result in the root tag name" />
            <Toggle checked={conv.includeAttributes} onChange={(value) => setC("includeAttributes", value)} label="Include attributes" hint="Stored as keys with a prefix" />
            <div className="x2j-fields">
              <label>
                <span>Attribute prefix</span>
                <input className="x2j-input" value={conv.attributePrefix} disabled={!conv.includeAttributes} maxLength={8} onChange={(event) => setC("attributePrefix", event.target.value)} />
              </label>
              <label>
                <span>Text key</span>
                <input className="x2j-input" value={conv.textKey} maxLength={16} onChange={(event) => setC("textKey", event.target.value)} />
              </label>
            </div>
          </div>

          <div className="x2j-group">
            <h3>Values</h3>
            <Toggle checked={conv.parseValues} onChange={(value) => setC("parseValues", value)} label="Detect numbers and booleans" hint="44.95 becomes a number, true a boolean" />
            <Toggle checked={conv.trimText} onChange={(value) => setC("trimText", value)} label="Trim whitespace" hint="Remove spaces around text values" />
            <label className="x2j-field-block">
              <span>Empty elements become</span>
              <select className="x2j-select" value={conv.emptyMode} onChange={(event) => setC("emptyMode", event.target.value as EmptyMode)}>
                <option value="empty">Empty string</option>
                <option value="null">null</option>
                <option value="omit">Left out</option>
              </select>
            </label>
          </div>

          <div className="x2j-group">
            <h3>Arrays and names</h3>
            <Toggle checked={conv.alwaysArray} onChange={(value) => setC("alwaysArray", value)} label="Always use arrays" hint="Every child element becomes a list" />
            <Toggle checked={conv.stripNamespaces} onChange={(value) => setC("stripNamespaces", value)} label="Remove namespace prefixes" hint="soap:Body becomes Body, xmlns is dropped" />
            <label className="x2j-field-block">
              <span>Force arrays for tags</span>
              <input className="x2j-input" placeholder="item, book, tag" value={conv.forceArrays} onChange={(event) => setC("forceArrays", event.target.value)} />
            </label>
          </div>

          <div className="x2j-group">
            <h3>JSON output</h3>
            <label className="x2j-field-block">
              <span>Formatting</span>
              <select className="x2j-select" value={view.indent} onChange={(event) => setView((previous) => ({ ...previous, indent: event.target.value as IndentMode }))}>
                <option value="2">2 spaces</option>
                <option value="4">4 spaces</option>
                <option value="tab">Tabs</option>
                <option value="min">Minified</option>
              </select>
            </label>
            <Toggle checked={view.sortKeys} onChange={(value) => setView((previous) => ({ ...previous, sortKeys: value }))} label="Sort keys A to Z" hint="Alphabetical at every level" />
            <button
              type="button"
              className="x2j-btn x2j-btn-quiet"
              onClick={() => {
                setConv(DEFAULT_CONV);
                setView(DEFAULT_VIEW);
              }}
            >
              Restore default options
            </button>
          </div>
        </section>

        {/* Messages */}
        <div className="x2j-live" aria-live="polite">
          {notice && <p className={`x2j-notice ${notice.kind === "error" ? "is-error" : "is-ok"}`}>{notice.text}</p>}
        </div>
        {error && (
          <div className="x2j-alert" role="alert">
            <div>
              <strong>{error.line ? `Problem at line ${error.line}${error.column ? `, column ${error.column}` : ""}` : "Could not convert"}</strong>
              <p>{error.message}</p>
              {result && <small>The output below is the last version that converted successfully.</small>}
            </div>
            {error.line && (
              <button type="button" className="x2j-btn" onClick={jumpToError}>
                Go to error
              </button>
            )}
          </div>
        )}

        {/* Panes */}
        <div className="x2j-panes">
          <section className="x2j-pane">
            <div className="x2j-pane-head">
              <h3>
                <i className="x2j-dot" /> XML input
                {fileName && <span className="x2j-file">{fileName}</span>}
              </h3>
              <span className="x2j-hint">Ctrl + Enter converts</span>
            </div>
            <div
              className={`x2j-editor${dragging ? " is-dragging" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
            >
              {gutterText && (
                <pre ref={gutterRef} className="x2j-gutter" aria-hidden="true">
                  {gutterText}
                </pre>
              )}
              <textarea
                ref={textareaRef}
                className="x2j-ta"
                value={xml}
                wrap="off"
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                aria-label="XML input"
                placeholder={'<book id="7">\n  <title>Example</title>\n  <author>Ada</author>\n</book>\n\nPaste XML here, drop a file onto this panel, or load a sample.'}
                onChange={(event) => {
                  setXml(event.target.value);
                  setFileName((name) => name);
                }}
                onKeyDown={onEditorKey}
                onScroll={(event) => {
                  if (gutterRef.current) gutterRef.current.scrollTop = event.currentTarget.scrollTop;
                }}
              />
              {dragging && <div className="x2j-drop">Drop your XML file to load it</div>}
            </div>
            <div className="x2j-pane-foot">
              <span>{lineCount} lines</span>
              <span>{xml.length.toLocaleString()} characters</span>
              <span>{formatBytes(inputBytes)}</span>
            </div>
          </section>

          <section className="x2j-pane x2j-pane-out">
            <div className="x2j-pane-head">
              <h3>
                <i className="x2j-dot" /> JSON output
                {stale && result && <span className="x2j-stale">Out of date</span>}
              </h3>
              <div className="x2j-tabs" role="tablist" aria-label="Output view">
                <button type="button" role="tab" aria-selected={tab === "code"} className={tab === "code" ? "is-on" : ""} onClick={() => setTab("code")}>
                  Code
                </button>
                <button type="button" role="tab" aria-selected={tab === "tree"} className={tab === "tree" ? "is-on" : ""} onClick={() => setTab("tree")}>
                  Tree
                </button>
              </div>
            </div>

            <div className="x2j-actions">
              <button type="button" className="x2j-btn x2j-btn-primary x2j-btn-sm" disabled={!hasOutput} onClick={() => void copyText(jsonText, "Copied JSON to the clipboard.")}>
                Copy JSON
              </button>
              <button type="button" className="x2j-btn x2j-btn-sm" disabled={!hasOutput} onClick={() => void copyText(JSON.stringify(finalValue) ?? "", "Copied minified JSON.")}>
                Copy minified
              </button>
              <button type="button" className="x2j-btn x2j-btn-sm" disabled={!hasOutput} onClick={downloadJson}>
                Download .json
              </button>
              {tab === "tree" && (
                <>
                  <button type="button" className="x2j-btn x2j-btn-sm" disabled={!hasOutput} onClick={expandAll}>
                    Expand all
                  </button>
                  <button type="button" className="x2j-btn x2j-btn-sm" disabled={!hasOutput} onClick={collapseAll}>
                    Collapse all
                  </button>
                </>
              )}
            </div>

            <div className={`x2j-out${error && result ? " is-dim" : ""}`}>
              {!hasOutput && (
                <div className="x2j-empty">
                  <strong>Your JSON appears here</strong>
                  <p>Add XML on the left. Results update automatically unless you turned off live conversion.</p>
                </div>
              )}
              {hasOutput && tab === "code" && (
                <pre className="x2j-code">{jsonText.length > 250000 ? jsonText : <Highlighted text={jsonText} />}</pre>
              )}
              {hasOutput && tab === "tree" && result && (
                <div className="x2j-tree">
                  <TreeNode
                    key={treeNonce}
                    label="$"
                    value={finalValue}
                    path="$"
                    depth={0}
                    level={treeLevel}
                    onCopy={(path) => void copyText(path, `Copied path ${path}`)}
                  />
                  <p className="x2j-tree-tip">Click any key to copy its JSON path.</p>
                </div>
              )}
            </div>

            <div className="x2j-pane-foot">
              <span>{outputLines} lines</span>
              <span>{formatBytes(outputBytes)}</span>
              {result && <span>Root: {result.rootName}</span>}
            </div>
          </section>
        </div>

        {/* Stats */}
        <section className="x2j-stats" aria-label="Conversion statistics">
          {[
            ["Elements", result ? result.elements.toLocaleString() : "–"],
            ["Attributes", result ? result.attributes.toLocaleString() : "–"],
            ["Arrays created", result ? result.arrays.toLocaleString() : "–"],
            ["Nesting depth", result ? String(result.depth) : "–"],
            ["Size change", compactSize],
            ["Time", result ? `${result.ms.toFixed(1)} ms` : "–"],
          ].map(([label, value]) => (
            <div key={label} className="x2j-stat">
              <strong>{value}</strong>
              <span>{label}</span>
            </div>
          ))}
        </section>

        {/* Guide */}
        <section className="x2j-guide" aria-label="How XML maps to JSON">
          <h3>How XML maps to JSON</h3>
          <div className="x2j-guide-grid">
            <article>
              <h4>Attributes</h4>
              <p>
                <code>{'<a id="1"/>'}</code> becomes <code>{'{ "a": { "@id": "1" } }'}</code>. Change the prefix or turn attributes off.
              </p>
            </article>
            <article>
              <h4>Repeated tags</h4>
              <p>Siblings with the same name become an array. List tag names under &quot;Force arrays&quot; to keep a single item as an array too.</p>
            </article>
            <article>
              <h4>Text with attributes</h4>
              <p>
                When an element has both, the text is stored under the text key, <code>#text</code> by default.
              </p>
            </article>
            <article>
              <h4>CDATA and comments</h4>
              <p>CDATA is read as plain text. Comments and processing instructions are ignored in the JSON.</p>
            </article>
            <article>
              <h4>Namespaces</h4>
              <p>Prefixes are kept by default. Remove them to get shorter keys, which also drops xmlns declarations.</p>
            </article>
            <article>
              <h4>Privacy</h4>
              <p>Everything is parsed by your browser. Nothing is uploaded, and settings are saved only on this device.</p>
            </article>
          </div>
        </section>
      </div>
    </ToolShell>
  );
}

/* ------------------------------------------------------------------ */
/* Styles                                                              */
/* ------------------------------------------------------------------ */

const CSS = `
.x2j{--a:#ff5a1f;--b:#e64a14;--ink:#1f1612;--mut:#74655c;--line:#ecdfd6;--soft:#fff6f1;--card:#ffffff;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;display:grid;gap:16px;color:var(--ink);text-align:left}
.x2j,.x2j *{box-sizing:border-box}
.x2j h2,.x2j h3,.x2j h4,.x2j p{margin:0}
.x2j-hero{position:relative;overflow:hidden;display:flex;flex-wrap:wrap;gap:14px;align-items:center;justify-content:space-between;padding:22px 24px;border-radius:20px;border:1px solid var(--line);background:linear-gradient(120deg,#fff1e9 0%,#ffffff 65%)}
.x2j-hero::after{content:"";position:absolute;right:-70px;top:-90px;width:240px;height:240px;border-radius:50%;background:radial-gradient(circle,rgba(255,90,31,.25),rgba(255,90,31,0) 70%);pointer-events:none}
.x2j-hero-copy{position:relative;z-index:1;max-width:640px}
.x2j-hero h2{font-size:clamp(1.25rem,2.2vw,1.65rem);line-height:1.2;letter-spacing:-.01em;color:var(--ink)}
.x2j-hero p{margin-top:6px;color:var(--mut);font-size:.95rem;line-height:1.55}
.x2j-badges{position:relative;z-index:1;display:flex;flex-wrap:wrap;gap:8px}
.x2j-badges span{padding:6px 12px;border-radius:999px;background:#fff;border:1px solid #ffd2bf;color:var(--b);font-size:.8rem;font-weight:600}
.x2j-toolbar{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:center;padding:12px;border:1px solid var(--line);border-radius:16px;background:var(--card)}
.x2j-toolbar-group{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.x2j-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:38px;padding:0 14px;border-radius:10px;border:1px solid var(--line);background:#fff;color:var(--ink);font:inherit;font-size:.88rem;font-weight:600;cursor:pointer;transition:border-color .15s,background .15s,transform .1s}
.x2j-btn:hover:not(:disabled){border-color:var(--a);background:var(--soft)}
.x2j-btn:active:not(:disabled){transform:translateY(1px)}
.x2j-btn:disabled{opacity:.45;cursor:not-allowed}
.x2j-btn-primary{border-color:transparent;color:#fff;background:linear-gradient(135deg,var(--a),var(--b));box-shadow:0 6px 16px rgba(230,74,20,.28)}
.x2j-btn-primary:hover:not(:disabled){border-color:transparent;background:linear-gradient(135deg,#ff6a33,#d9430f)}
.x2j-btn-sm{height:32px;padding:0 11px;font-size:.8rem}
.x2j-btn-quiet{border-style:dashed;color:var(--mut)}
.x2j .x2j-select,.x2j .x2j-input{height:38px;width:100%;padding:0 11px;border-radius:10px;border:1px solid var(--line);background:#fff;color:var(--ink);font:inherit;font-size:.88rem}
.x2j .x2j-toolbar .x2j-select{width:auto;max-width:260px}
.x2j .x2j-input:disabled{background:#f7f2ee;color:#a39489}
.x2j-btn:focus-visible,.x2j .x2j-select:focus-visible,.x2j .x2j-input:focus-visible,.x2j-tabs button:focus-visible,.x2j-tn-key:focus-visible,.x2j-tn-caret:focus-visible{outline:2px solid var(--a);outline-offset:2px}
.x2j-toggle{position:relative;display:flex;gap:10px;align-items:flex-start;cursor:pointer}
.x2j-toggle input{position:absolute;opacity:0;width:1px;height:1px}
.x2j-track{flex:none;position:relative;width:36px;height:20px;margin-top:2px;border-radius:999px;background:#d9cbc2;transition:background .2s}
.x2j-track::after{content:"";position:absolute;left:2px;top:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.25);transition:transform .2s}
.x2j-toggle input:checked + .x2j-track{background:linear-gradient(135deg,var(--a),var(--b))}
.x2j-toggle input:checked + .x2j-track::after{transform:translateX(16px)}
.x2j-toggle input:focus-visible + .x2j-track{outline:2px solid var(--a);outline-offset:2px}
.x2j-toggle-text{display:grid;gap:1px;font-size:.88rem;line-height:1.35}
.x2j-toggle-text b{font-weight:600}
.x2j-toggle-text small{color:var(--mut);font-size:.76rem}
.x2j-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px}
.x2j-group{display:grid;gap:12px;align-content:start;padding:16px;border:1px solid var(--line);border-radius:16px;background:var(--card)}
.x2j-group h3{font-size:.95rem;font-weight:700;padding-bottom:8px;border-bottom:2px solid #ffe0d2}
.x2j-fields{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.x2j-fields label,.x2j-field-block{display:grid;gap:5px;font-size:.78rem;color:var(--mut);font-weight:600}
.x2j-live{min-height:0}
.x2j-notice{padding:10px 14px;border-radius:12px;font-size:.88rem;font-weight:600}
.x2j-notice.is-ok{background:#ecfdf3;color:#067647;border:1px solid #abefc6}
.x2j-notice.is-error{background:#fef3f2;color:#b42318;border:1px solid #fecdca}
.x2j-alert{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;padding:14px 16px;border-radius:14px;background:#fef3f2;border:1px solid #fecdca;color:#912018}
.x2j-alert strong{display:block;margin-bottom:2px}
.x2j-alert p{font-size:.9rem;line-height:1.45;word-break:break-word}
.x2j-alert small{display:block;margin-top:4px;color:#b42318;opacity:.85}
.x2j-panes{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:16px}
.x2j-pane{display:flex;flex-direction:column;min-width:0;border:1px solid var(--line);border-radius:18px;background:var(--card);overflow:hidden}
.x2j-pane-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;border-bottom:1px solid var(--line);background:linear-gradient(180deg,#fffaf7,#fff)}
.x2j-pane-head h3{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:.95rem;font-weight:700}
.x2j-dot{width:10px;height:10px;border-radius:50%;background:linear-gradient(135deg,var(--a),var(--b));display:inline-block}
.x2j-file{padding:2px 8px;border-radius:999px;background:var(--soft);border:1px solid #ffd9c8;color:var(--b);font-size:.74rem;font-weight:600;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.x2j-stale{padding:2px 8px;border-radius:999px;background:#fff4d6;border:1px solid #f5d98b;color:#8a5a00;font-size:.74rem;font-weight:600}
.x2j-hint{color:var(--mut);font-size:.76rem}
.x2j-editor{position:relative;display:flex;height:460px;background:#fffdfc}
.x2j-editor.is-dragging{outline:2px dashed var(--a);outline-offset:-6px}
.x2j-gutter{margin:0;flex:none;min-width:46px;padding:14px 10px 34px;text-align:right;color:#c7ab9b;background:#fff5ef;border-right:1px solid var(--line);font:12.5px/20px var(--mono);overflow:hidden;user-select:none;white-space:pre}
.x2j textarea.x2j-ta{flex:1;min-width:0;width:100%;height:100%;margin:0;border:0;border-radius:0;outline:0;resize:none;padding:14px 14px 34px;background:transparent;color:var(--ink);font:12.5px/20px var(--mono);white-space:pre;overflow:auto;tab-size:2;box-shadow:none}
.x2j-drop{position:absolute;inset:0;display:grid;place-items:center;background:rgba(255,246,241,.92);color:var(--b);font-weight:700;pointer-events:none}
.x2j-pane-foot{display:flex;flex-wrap:wrap;gap:14px;padding:9px 16px;border-top:1px solid var(--line);background:#fffaf7;color:var(--mut);font-size:.76rem}
.x2j-pane-out .x2j-pane-foot{background:#1b1411;border-top-color:#2c211b;color:#b9a79c}
.x2j-tabs{display:inline-flex;padding:3px;border-radius:10px;background:#f6ece6}
.x2j-tabs button{height:28px;padding:0 14px;border:0;border-radius:8px;background:transparent;color:var(--mut);font:inherit;font-size:.82rem;font-weight:600;cursor:pointer}
.x2j-tabs button.is-on{background:#fff;color:var(--b);box-shadow:0 1px 4px rgba(0,0,0,.12)}
.x2j-actions{display:flex;flex-wrap:wrap;gap:8px;padding:10px 16px;border-bottom:1px solid var(--line);background:#fff}
.x2j-out{height:460px;overflow:auto;background:#1b1411;color:#f4ebe5;font:12.5px/20px var(--mono)}
.x2j-out.is-dim{opacity:.5}
.x2j-code{margin:0;padding:14px 16px 28px;white-space:pre;font:inherit;min-width:max-content;color:#f4ebe5}
.x2j-key{color:#ffab85}
.x2j-str{color:#9be3a9}
.x2j-num{color:#8cc8ff}
.x2j-bool{color:#ffd479}
.x2j-null{color:#c9a7ff}
.x2j-empty{display:grid;gap:6px;place-content:center;height:100%;padding:24px;text-align:center;color:#cdb9ad;font-family:inherit}
.x2j-empty strong{color:#ffab85;font-size:1rem}
.x2j-empty p{max-width:300px;font-size:.88rem;line-height:1.5}
.x2j-tree{padding:12px 14px 24px}
.x2j-tn-row{display:flex;align-items:baseline;gap:6px;padding:1px 0;white-space:pre-wrap;word-break:break-word}
.x2j-tn-spacer{display:inline-block;width:18px;flex:none}
.x2j-tn-caret{flex:none;width:18px;padding:0;border:0;background:transparent;color:#ffab85;font:inherit;cursor:pointer}
.x2j-tn-key{padding:0;border:0;background:transparent;color:#ffab85;font:inherit;cursor:pointer}
.x2j-tn-key:hover{text-decoration:underline}
.x2j-tn-key.is-index{color:#a99689}
.x2j-tn-colon{color:#8a786d}
.x2j-tn-summary{color:#a99689}
.x2j-tn-children{margin-left:8px;padding-left:14px;border-left:1px dashed rgba(255,255,255,.16)}
.x2j-tn-more{margin:4px 0;padding:4px 10px;border:1px dashed #6d5a4f;border-radius:8px;background:transparent;color:#ffab85;font:inherit;font-size:.8rem;cursor:pointer}
.x2j-tree-tip{margin-top:14px;color:#8a786d;font-family:inherit;font-size:.78rem}
.x2j-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px}
.x2j-stat{display:grid;gap:2px;padding:14px 16px;border:1px solid var(--line);border-radius:14px;background:var(--card)}
.x2j-stat strong{font-size:1.1rem;color:var(--b);word-break:break-word}
.x2j-stat span{color:var(--mut);font-size:.78rem}
.x2j-guide{padding:20px;border:1px solid var(--line);border-radius:18px;background:linear-gradient(180deg,#fffaf7,#fff)}
.x2j-guide h3{font-size:1.05rem;margin-bottom:12px}
.x2j-guide-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.x2j-guide article{padding:14px;border-radius:12px;background:#fff;border:1px solid var(--line)}
.x2j-guide h4{margin-bottom:4px;font-size:.9rem;color:var(--b)}
.x2j-guide p{color:var(--mut);font-size:.85rem;line-height:1.55}
.x2j-guide code{padding:1px 5px;border-radius:5px;background:var(--soft);color:var(--b);font:.8rem var(--mono)}
@media (max-width:980px){.x2j-panes{grid-template-columns:minmax(0,1fr)}.x2j-editor,.x2j-out{height:380px}}
@media (max-width:560px){.x2j-hero{padding:18px}.x2j-toolbar{padding:10px}.x2j-fields{grid-template-columns:1fr}.x2j .x2j-toolbar .x2j-select{max-width:100%;width:100%}}
@media (prefers-reduced-motion:reduce){.x2j *{transition:none!important}}
`;