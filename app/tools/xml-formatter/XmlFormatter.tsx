"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type UIEvent,
} from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ types */

type Size = number | "tab";
type Options = { size: Size; minify: boolean; sort: boolean; comments: boolean; decl: boolean };
type Tab = "Formatted" | "Tree" | "JSON" | "XPath";
type Notice = { text: string; kind: "ok" | "err" } | null;

const TABS: Tab[] = ["Formatted", "Tree", "JSON", "XPath"];
const MAX_FILE = 5_000_000;
const MAX_RESULTS = 500;
const MAX_TREE_CHILDREN = 200;

const SAMPLE = `<?xml version="1.0" encoding="UTF-8"?>
<catalog xmlns:dc="http://purl.org/dc/elements/1.1/">
  <!-- Demo catalogue -->
  <book id="b1" lang="en">
    <title>XML Basics</title>
    <dc:creator>Ada Lovelace</dc:creator>
    <price currency="INR">499</price>
  </book>
  <book id="b2" lang="hi">
    <title>Data &amp; Design</title>
    <dc:creator>Grace Hopper</dc:creator>
    <price currency="INR">650</price>
    <note><![CDATA[5 < 10 && 10 > 5]]></note>
  </book>
</catalog>`;

const JSON_SAMPLE = `{
  "catalog": {
    "@version": "1.0",
    "book": [
      { "@id": "b1", "title": "XML Basics", "price": { "@currency": "INR", "#text": "499" } },
      { "@id": "b2", "title": "Data & Design", "price": { "@currency": "INR", "#text": "650" } }
    ]
  }
}`;

const ERROR_NS = [
  "http://www.w3.org/1999/xhtml",
  "http://www.mozilla.org/newlayout/xml/parsererror.xml",
];

const XPATH_PRESETS = ["//book", "//@id", "//title/text()", "count(//*)", "//book[price>500]"];

const ICON = {
  spark: "M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M18.4 5.6l-2.8 2.8M8.4 15.6l-2.8 2.8",
  copy: "M9 9h10v10H9zM5 15V5h10",
  download: "M12 3v11m0 0 4-4m-4 4-4-4M4 19h16",
  upload: "M12 16V5m0 0 4 4m-4-4-4 4M4 20h16",
  check: "M4 12.5 9 17.5 20 6.5",
  alert: "M12 8v5m0 3.5h.01M10.3 3.9 2.7 17a1.6 1.6 0 0 0 1.4 2.4h15.8a1.6 1.6 0 0 0 1.4-2.4L13.7 3.9a1.6 1.6 0 0 0-2.8 0Z",
  code: "M8 6 3 12l5 6M16 6l5 6-5 6",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  reset: "M4 4v6h6M20 20v-6h-6M20 9A8 8 0 0 0 6 6.3L4 10M4 15a8 8 0 0 0 14 2.7L20 14",
};

/* ---------------------------------------------------------------- helpers */

const blank = (v: string | null) => !/[^ \t\r\n]/.test(v ?? "");
const isText = (n: Node) => n.nodeType === Node.TEXT_NODE || n.nodeType === Node.CDATA_SECTION_NODE;
const isElement = (n: Node): n is Element => n.nodeType === Node.ELEMENT_NODE;

const escText = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r/g, "&#13;");

const escAttr = (v: string) =>
  escText(v).replace(/"/g, "&quot;").replace(/\n/g, "&#10;").replace(/\t/g, "&#9;");

const unitOf = (o: Options) => (o.size === "tab" ? "\t" : " ".repeat(o.size));

/* ------------------------------------------------------------------ parse */

function cleanParserText(raw: string): string {
  return raw
    .replace(/^This page contains the following errors:\s*/i, "")
    .replace(/Below is a rendering of the page up to the first error\.?/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseXml(source: string): Document {
  const doc = new DOMParser().parseFromString(source, "application/xml");
  const bad = ERROR_NS.map((ns) => doc.getElementsByTagNameNS(ns, "parsererror")[0]).find(Boolean);
  if (bad) throw new Error(cleanParserText(bad.textContent ?? "") || "This is not well-formed XML.");
  if (!doc.documentElement) throw new Error("The document has no root element.");
  return doc;
}

/* --------------------------------------------------------------- format */

function formatXml(doc: Document, source: string, o: Options): string {
  const unit = unitOf(o);
  const nl = o.minify ? "" : "\n";
  const ser = new XMLSerializer();

  const render = (node: Node, depth: number): string => {
    const pad = o.minify ? "" : unit.repeat(depth);

    switch (node.nodeType) {
      case Node.COMMENT_NODE:
        return o.comments ? `${pad}<!--${node.textContent ?? ""}-->` : "";
      case Node.PROCESSING_INSTRUCTION_NODE:
        return pad + ser.serializeToString(node);
      case Node.CDATA_SECTION_NODE:
        return pad + ser.serializeToString(node);
      case Node.TEXT_NODE:
        return blank(node.textContent) ? "" : pad + escText(node.textContent ?? "");
      case Node.DOCUMENT_TYPE_NODE:
        // Pulled from the source so an internal subset is not lost.
        return /<!DOCTYPE[^[>]*(\[[\s\S]*?\]\s*)?>/i.exec(source)?.[0] ?? ser.serializeToString(node);
      default:
        break;
    }

    if (!isElement(node)) return pad + ser.serializeToString(node);

    const el = node;
    const attrs = Array.from(el.attributes);
    if (o.sort) attrs.sort((a, b) => a.name.localeCompare(b.name));

    const open = `<${el.tagName}${attrs.map((a) => ` ${a.name}="${escAttr(a.value)}"`).join("")}`;

    const kids = Array.from(el.childNodes).filter((k) => {
      if (k.nodeType === Node.COMMENT_NODE) return o.comments;
      if (isText(k) && blank(k.textContent)) return false;
      return true;
    });

    if (!kids.length) return `${pad}${open}/>`;

    const textOnly = kids.every(isText);
    const mixed = !textOnly && kids.some(isText);

    if (mixed || el.getAttribute("xml:space") === "preserve") {
      return pad + ser.serializeToString(el);
    }

    if (textOnly) {
      const inner = kids
        .map((k) =>
          k.nodeType === Node.CDATA_SECTION_NODE
            ? ser.serializeToString(k)
            : escText(k.textContent ?? ""),
        )
        .join("");
      return `${pad}${open}>${inner}</${el.tagName}>`;
    }

    const body = kids
      .map((k) => render(k, depth + 1))
      .filter(Boolean)
      .join(nl);

    return body ? `${pad}${open}>${nl}${body}${nl}${pad}</${el.tagName}>` : `${pad}${open}/>`;
  };

  const declMatch = /^\uFEFF?\s*(<\?xml\s[\s\S]*?\?>)/i.exec(source);
  const declaration =
    o.decl && declMatch
      ? declMatch[1].replace(/encoding\s*=\s*(["'])[^"']*\1/i, 'encoding="UTF-8"')
      : "";

  const body = Array.from(doc.childNodes)
    .filter((n) => !(n.nodeType === Node.PROCESSING_INSTRUCTION_NODE && n.nodeName.toLowerCase() === "xml"))
    .map((n) => render(n, 0))
    .filter(Boolean);

  return [declaration, ...body].filter(Boolean).join(nl);
}

/* ------------------------------------------------------------ xml → json */

function toJson(el: Element): unknown {
  const out: Record<string, unknown> = Object.create(null);

  for (const a of Array.from(el.attributes)) out[`@${a.name}`] = a.value;

  for (const c of Array.from(el.children)) {
    const value = toJson(c);
    const prev = out[c.tagName];
    if (prev === undefined) out[c.tagName] = value;
    else if (Array.isArray(prev)) (prev as unknown[]).push(value);
    else out[c.tagName] = [prev, value];
  }

  const text = Array.from(el.childNodes)
    .filter(isText)
    .map((n) => n.textContent ?? "")
    .join("")
    .trim();

  const keys = Object.keys(out);
  if (!keys.length) return text;
  if (text) out["#text"] = text;
  return out;
}

/* ------------------------------------------------------------ json → xml */

function jsonToXml(root: unknown, o: Options): string {
  if (root === null || typeof root !== "object" || Array.isArray(root)) {
    throw new Error('The JSON root must be an object such as { "catalog": { ... } }.');
  }
  const entries = Object.entries(root as Record<string, unknown>);
  if (entries.length !== 1) {
    throw new Error('The JSON root must contain exactly one element name, e.g. { "catalog": { ... } }.');
  }

  const [rootName, rootValue] = entries[0];
  const unit = unitOf(o);
  const nl = o.minify ? "" : "\n";
  const NAME = /^[A-Za-z_:][A-Za-z0-9_.:\-]*$/;

  const name = (raw: string) => {
    if (!NAME.test(raw)) throw new Error(`"${raw}" is not a valid XML name.`);
    return raw;
  };

  const build = (tagRaw: string, value: unknown, depth: number): string => {
    const tag = name(tagRaw);
    const pad = o.minify ? "" : unit.repeat(depth);

    if (value === null || value === undefined) return `${pad}<${tag}/>`;

    if (typeof value !== "object") {
      const text = String(value);
      return blank(text) ? `${pad}<${tag}/>` : `${pad}<${tag}>${escText(text)}</${tag}>`;
    }

    if (Array.isArray(value)) {
      return value.map((v) => build(tag, v, depth)).filter(Boolean).join(nl);
    }

    const obj = value as Record<string, unknown>;
    const attrs: string[] = [];
    const kids: string[] = [];
    let text = "";

    const keys = Object.keys(obj);
    if (o.sort) keys.sort((a, b) => a.localeCompare(b));

    for (const key of keys) {
      const v = obj[key];
      if (key === "#text") {
        text = v === null || v === undefined ? "" : String(v);
        continue;
      }
      if (key === "#comment") {
        if (o.comments) {
          const padChild = o.minify ? "" : unit.repeat(depth + 1);
          kids.push(`${padChild}<!--${String(v ?? "").replace(/--+/g, "- -")}-->`);
        }
        continue;
      }
      if (key.startsWith("@")) {
        attrs.push(` ${name(key.slice(1))}="${escAttr(v === null || v === undefined ? "" : String(v))}"`);
        continue;
      }
      kids.push(build(key, v, depth + 1));
    }

    const head = `<${tag}${attrs.join("")}`;
    const inner: string[] = [];
    if (!blank(text)) inner.push((o.minify ? "" : unit.repeat(depth + 1)) + escText(text));
    inner.push(...kids.filter(Boolean));

    if (!inner.length) return `${pad}${head}/>`;
    if (o.minify) return `${head}>${inner.join("")}</${tag}>`;
    return `${pad}${head}>${nl}${inner.join(nl)}${nl}${pad}</${tag}>`;
  };

  const body = build(rootName, rootValue, 0);
  const declaration = o.decl ? '<?xml version="1.0" encoding="UTF-8"?>' : "";
  return [declaration, body].filter(Boolean).join(nl);
}

/* ------------------------------------------------------------------ xpath */

type XPathOutcome = { type: string; items: string[]; truncated: boolean };

function runXPath(doc: Document, expr: string): XPathOutcome {
  const resolver = (prefix: string | null): string | null => {
    const root = doc.documentElement;
    if (!root) return null;
    if (prefix === null) return root.lookupNamespaceURI(null);
    const direct = root.lookupNamespaceURI(prefix);
    if (direct) return direct;
    for (const el of Array.from(doc.getElementsByTagName("*"))) {
      const uri = el.lookupNamespaceURI(prefix);
      if (uri) return uri;
    }
    return null;
  };

  const res = doc.evaluate(expr, doc, resolver, XPathResult.ANY_TYPE, null);
  const ser = new XMLSerializer();
  const show = (n: Node) =>
    n.nodeType === Node.ATTRIBUTE_NODE
      ? `${n.nodeName}="${n.nodeValue}"`
      : ser.serializeToString(n).trim();

  switch (res.resultType) {
    case XPathResult.NUMBER_TYPE:
      return { type: "number", items: [String(res.numberValue)], truncated: false };
    case XPathResult.STRING_TYPE:
      return { type: "string", items: [res.stringValue], truncated: false };
    case XPathResult.BOOLEAN_TYPE:
      return { type: "boolean", items: [String(res.booleanValue)], truncated: false };
    case XPathResult.UNORDERED_NODE_SNAPSHOT_TYPE:
    case XPathResult.ORDERED_NODE_SNAPSHOT_TYPE: {
      const total = res.snapshotLength;
      const items: string[] = [];
      for (let i = 0; i < total && items.length < MAX_RESULTS; i++) {
        const node = res.snapshotItem(i);
        if (node) items.push(show(node));
      }
      return { type: "nodes", items, truncated: total > MAX_RESULTS };
    }
    default: {
      const items: string[] = [];
      let total = 0;
      for (let n = res.iterateNext(); n; n = res.iterateNext()) {
        total++;
        if (items.length < MAX_RESULTS) items.push(show(n));
      }
      return { type: "nodes", items, truncated: total > MAX_RESULTS };
    }
  }
}

/* ------------------------------------------------------------------- tree */

function subtreeMatch(el: Element, needle: string): boolean {
  const q = needle.toLowerCase();
  const self = `${el.tagName} ${Array.from(el.attributes)
    .map((a) => `${a.name}="${a.value}"`)
    .join(" ")}`.toLowerCase();
  if (self.includes(q)) return true;
  if (!el.children.length && (el.textContent ?? "").toLowerCase().includes(q)) return true;
  return Array.from(el.children).some((c) => subtreeMatch(c, needle));
}

function TreeNode({
  el,
  depth,
  expandAll,
  filter,
  onCopy,
}: {
  el: Element;
  depth: number;
  expandAll: boolean;
  filter: string;
  onCopy: (text: string) => void;
}) {
  const [open, setOpen] = useState(depth < 2 || expandAll || !!filter);
  const kids = Array.from(el.children);
  const attrs = Array.from(el.attributes);

  if (filter && !subtreeMatch(el, filter)) return null;

  const label = (
    <>
      <span className="xf-tag">{el.tagName}</span>
      {attrs.map((a) => (
        <span className="xf-attr" key={a.name}>
          {" "}
          <i>{a.name}</i>=&quot;{a.value}&quot;
        </span>
      ))}
    </>
  );

  const copyNode = () => onCopy(new XMLSerializer().serializeToString(el));

  if (!kids.length) {
    const text = (el.textContent ?? "").trim();
    return (
      <div className="xf-leaf">
        <span className="xf-caret" />
        {label}
        {text && <span className="xf-text">{text.length > 120 ? `${text.slice(0, 120)}…` : text}</span>}
        <button type="button" className="xf-mini" title="Copy this node" aria-label="Copy this node" onClick={copyNode}>
          ⧉
        </button>
      </div>
    );
  }

  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="xf-caret">▶</span>
        {label}
        <small className="xf-count">({kids.length})</small>
        <button
          type="button"
          className="xf-mini"
          title="Copy this node"
          aria-label="Copy this node"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            copyNode();
          }}
        >
          ⧉
        </button>
      </summary>
      {open &&
        kids.slice(0, MAX_TREE_CHILDREN).map((c, i) => (
          <TreeNode
            key={`${c.tagName}-${i}`}
            el={c}
            depth={depth + 1}
            expandAll={expandAll}
            filter={filter}
            onCopy={onCopy}
          />
        ))}
      {open && kids.length > MAX_TREE_CHILDREN && (
        <div className="xf-note">Showing the first {MAX_TREE_CHILDREN} children.</div>
      )}
    </details>
  );
}

/* ------------------------------------------------------------------- icon */

function Icon({ d, size = 15 }: { d: string; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={d} />
    </svg>
  );
}

/* -------------------------------------------------------------- component */

export default function XmlFormatter() {
  const [input, setInput] = useState("");
  const [source, setSource] = useState("");
  const [options, setOptions] = useState<Options>({
    size: 2,
    minify: false,
    sort: false,
    comments: true,
    decl: true,
  });
  const [tab, setTab] = useState<Tab>("Formatted");
  const [path, setPath] = useState("//book");
  const [treeQuery, setTreeQuery] = useState("");
  const [expandAll, setExpandAll] = useState(false);
  const [treeKey, setTreeKey] = useState(0);
  const [jsonDir, setJsonDir] = useState<"toJson" | "toXml">("toJson");
  const [jsonIn, setJsonIn] = useState("");
  const [wrap, setWrap] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const editor = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const noticeTimer = useRef<number | null>(null);

  /* ------------------------------------------------------------ feedback */

  const notify = useCallback((text: string, kind: "ok" | "err" = "ok") => {
    setNotice({ text, kind });
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(null), 2600);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    },
    [],
  );

  const copyText = useCallback(
    async (text: string, label = "Copied to clipboard") => {
      try {
        await navigator.clipboard.writeText(text);
        notify(label);
        return;
      } catch {
        /* fall through to the legacy path */
      }
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.top = "-1000px";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        notify(ok ? label : "Copy failed — select the text and copy manually.", ok ? "ok" : "err");
      } catch {
        notify("Copy failed — select the text and copy manually.", "err");
      }
    },
    [notify],
  );

  const download = useCallback(
    (text: string, name: string, type: string) => {
      try {
        const url = URL.createObjectURL(new Blob([text], { type }));
        const a = document.createElement("a");
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        notify(`Downloaded ${name}`);
      } catch {
        notify("Download failed in this browser.", "err");
      }
    },
    [notify],
  );

  /* ------------------------------------------------------------ debounce */

  useEffect(() => {
    const id = window.setTimeout(() => setSource(input), 220);
    return () => window.clearTimeout(id);
  }, [input]);

  /* -------------------------------------------------------------- derive */

  const { doc, output, error } = useMemo(() => {
    if (!source.trim()) return { doc: null as Document | null, output: "", error: "" };
    try {
      const parsed = parseXml(source);
      return { doc: parsed, output: formatXml(parsed, source, options), error: "" };
    } catch (e) {
      return {
        doc: null as Document | null,
        output: "",
        error: e instanceof Error ? e.message : "Could not parse this XML.",
      };
    }
  }, [source, options]);

  const ready = !!doc && !!output;
  const pending = input !== source;

  const where = useMemo(() => {
    const m = /line(?: number)?\s*(\d+)\D+?column\s*(\d+)/i.exec(error);
    return m ? { line: Number(m[1]), column: Number(m[2]) } : null;
  }, [error]);

  const jsonOut = useMemo(() => {
    if (!doc) return "";
    try {
      return JSON.stringify({ [doc.documentElement.tagName]: toJson(doc.documentElement) }, null, options.minify ? 0 : 2);
    } catch {
      return "";
    }
  }, [doc, options.minify]);

  const jsonToXmlResult = useMemo(() => {
    if (jsonDir !== "toXml" || !jsonIn.trim()) return { xml: "", error: "" };
    try {
      return { xml: jsonToXml(JSON.parse(jsonIn), options), error: "" };
    } catch (e) {
      return { xml: "", error: e instanceof Error ? e.message : "Invalid JSON." };
    }
  }, [jsonIn, jsonDir, options]);

  const xpath = useMemo(() => {
    if (!doc || !path.trim()) {
      return { type: "", items: [] as string[], truncated: false, error: "" };
    }
    try {
      return { ...runXPath(doc, path), error: "" };
    } catch (e) {
      return {
        type: "",
        items: [] as string[],
        truncated: false,
        error: e instanceof Error ? e.message : "Invalid XPath expression.",
      };
    }
  }, [doc, path]);

  const stats = useMemo(() => {
    if (!doc) return null;
    const all = Array.from(doc.getElementsByTagName("*"));
    let attrs = 0;
    let depth = 0;
    let texts = 0;
    let comments = 0;

    const walker = doc.createTreeWalker(doc, 0xffffffff);
    while (walker.nextNode()) {
      const n = walker.currentNode;
      if (n.nodeType === Node.TEXT_NODE) texts++;
      else if (n.nodeType === Node.COMMENT_NODE) comments++;
    }

    for (const el of all) {
      attrs += el.attributes.length;
      let d = 0;
      for (let n: Element | null = el; n; n = n.parentElement) d++;
      if (d > depth) depth = d;
    }

    return [
      { label: "elements", value: all.length },
      { label: "attributes", value: attrs },
      { label: "text nodes", value: texts },
      { label: "comments", value: comments },
      { label: "max depth", value: depth },
    ];
  }, [doc]);

  const lineCount = useMemo(() => (input ? input.split("\n").length : 1), [input]);

  const gutterNumbers = useMemo(() => {
    if (lineCount > 4000) return null;
    return Array.from({ length: lineCount }, (_, i) => i + 1);
  }, [lineCount]);

  const byteSize = useMemo(() => (input ? new TextEncoder().encode(input).length : 0), [input]);

  /* ------------------------------------------------------------- actions */

  const set = (patch: Partial<Options>) => setOptions((o) => ({ ...o, ...patch }));

  const openFile = useCallback(
    async (file?: File) => {
      if (!file) return;
      if (file.size > MAX_FILE) {
        notify("Please choose a file under 5 MB.", "err");
        return;
      }
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        let enc = "utf-8";

        if (bytes[0] === 0xff && bytes[1] === 0xfe) enc = "utf-16le";
        else if (bytes[0] === 0xfe && bytes[1] === 0xff) enc = "utf-16be";
        else {
          const head = new TextDecoder("utf-8").decode(bytes.slice(0, 200));
          const declared = /encoding\s*=\s*["']([\w.:-]+)["']/i.exec(head)?.[1]?.toLowerCase();
          if (declared && /^(iso-8859-1|latin1|windows-1252)$/.test(declared)) enc = "windows-1252";
        }

        const text = new TextDecoder(enc).decode(bytes).replace(/^\uFEFF/, "");
        setInput(text);
        notify(`Loaded ${file.name}`);
      } catch {
        notify("Could not read that file or its encoding.", "err");
      }
    },
    [notify],
  );

  const pasteFromClipboard = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        notify("Clipboard is empty.", "err");
        return;
      }
      setInput(text);
      notify("Pasted from clipboard");
    } catch {
      notify("Clipboard read was blocked — use Ctrl/Cmd+V instead.", "err");
    }
  }, [notify]);

  const jumpToError = () => {
    if (!where || !editor.current) return;
    const lines = input.split("\n");
    const line = Math.max(1, Math.min(where.line, lines.length));
    let start = 0;
    for (let i = 0; i < line - 1; i++) start += lines[i].length + 1;
    const end = start + (lines[line - 1]?.length ?? 0);

    editor.current.focus();
    editor.current.setSelectionRange(start, end);
    editor.current.scrollTop = Math.max(0, (line - 1) * 19.2 - editor.current.clientHeight / 2);
    if (gutter.current) gutter.current.scrollTop = editor.current.scrollTop;
  };

  const reset = () => {
    setInput("");
    setSource("");
    setOptions({ size: 2, minify: false, sort: false, comments: true, decl: true });
    setTab("Formatted");
    setPath("//book");
    setTreeQuery("");
    setExpandAll(false);
    setJsonDir("toJson");
    setJsonIn("");
    setWrap(false);
    setNotice(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    if (e.key === "Enter") {
      e.preventDefault();
      setSource(input);
      notify("Formatted");
    } else if (e.key.toLowerCase() === "s") {
      e.preventDefault();
      if (output) download(output, options.minify ? "minified.xml" : "formatted.xml", "application/xml;charset=utf-8");
    }
  };

  const syncScroll = (e: UIEvent<HTMLTextAreaElement>) => {
    if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop;
  };

  const onDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(true);
  };

  const onDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    void openFile(e.dataTransfer.files?.[0]);
  };

  const flipTree = (open: boolean) => {
    setExpandAll(open);
    setTreeKey((k) => k + 1);
  };

  const shown = tab === "JSON" ? jsonOut : output;
  const acceptTypes =
    ".xml,.svg,.xsd,.xsl,.xslt,.rss,.atom,.wsdl,.kml,.gpx,.plist,.config,.csproj,.pom,text/xml,application/xml,image/svg+xml";

  /* ---------------------------------------------------------------- view */

  return (
    <ToolShell title="XML Formatter" wide onReset={reset}>
      <div className="xf" onKeyDown={onKeyDown}>
        <style>{CSS}</style>

        <header className="xf-head">
          <div className="xf-badge">
            <Icon d={ICON.code} size={22} />
          </div>
          <div>
            <h2>
              XML Studio <span className="xf-pro">PRO</span>
            </h2>
            <p>Format, validate, minify, convert and query XML — everything runs in your browser.</p>
          </div>
        </header>

        {/* ------------------------------------------------------- toolbar */}
        <div className="xf-card xf-bar">
          <label className="xf-field">
            <span>Indent</span>
            <select
              className="xf-input"
              value={String(options.size)}
              onChange={(e) => set({ size: e.target.value === "tab" ? "tab" : Number(e.target.value) })}
            >
              <option value="2">2 spaces</option>
              <option value="4">4 spaces</option>
              <option value="8">8 spaces</option>
              <option value="tab">Tab</option>
            </select>
          </label>

          <label className="xf-check">
            <input type="checkbox" checked={options.minify} onChange={(e) => set({ minify: e.target.checked })} />
            Minify
          </label>
          <label className="xf-check">
            <input type="checkbox" checked={options.sort} onChange={(e) => set({ sort: e.target.checked })} />
            Sort attributes
          </label>
          <label className="xf-check">
            <input type="checkbox" checked={options.comments} onChange={(e) => set({ comments: e.target.checked })} />
            Keep comments
          </label>
          <label className="xf-check">
            <input type="checkbox" checked={options.decl} onChange={(e) => set({ decl: e.target.checked })} />
            XML declaration
          </label>

          <span className="xf-spacer" />

          <button type="button" className="xf-btn primary" onClick={() => { setSource(input); notify("Formatted"); }}>
            <Icon d={ICON.spark} /> Format
            <kbd className="xf-kbd">⌘↵</kbd>
          </button>
        </div>

        {/* ---------------------------------------------------------- grid */}
        <div className="xf-grid">
          {/* ------------------------------------------------------ source */}
          <section className="xf-card">
            <div className="xf-row">
              <h3>Source</h3>
              <span className="xf-spacer" />
              <label className="xf-btn">
                <Icon d={ICON.upload} /> Open
                <input
                  type="file"
                  hidden
                  accept={acceptTypes}
                  onChange={(e) => {
                    void openFile(e.target.files?.[0]);
                    e.target.value = "";
                  }}
                />
              </label>
              <button type="button" className="xf-btn" onClick={() => void pasteFromClipboard()}>
                Paste
              </button>
              <button type="button" className="xf-btn" onClick={() => { setInput(SAMPLE); notify("Sample loaded"); }}>
                Sample
              </button>
              <button type="button" className="xf-btn" disabled={!input} onClick={() => setInput("")}>
                <Icon d={ICON.trash} /> Clear
              </button>
            </div>

            <div
              className={`xf-editor${dragging ? " xf-drag" : ""}`}
              onDragOver={onDragOver}
              onDragLeave={onDragLeave}
              onDrop={onDrop}
            >
              {gutterNumbers && (
                <div className="xf-gutter" ref={gutter} aria-hidden="true">
                  {gutterNumbers.map((n) => (
                    <span key={n} className={where && where.line === n ? "bad" : undefined}>
                      {n}
                    </span>
                  ))}
                </div>
              )}
              <textarea
                ref={editor}
                aria-label="XML source"
                value={input}
                wrap="off"
                spellCheck={false}
                placeholder="Paste XML here, or drop a .xml / .svg / .rss file"
                onChange={(e) => setInput(e.target.value)}
                onScroll={syncScroll}
              />
            </div>

            <div className="xf-meta">
              <span>{input.length.toLocaleString()} chars</span>
              <span>{lineCount.toLocaleString()} lines</span>
              <span>{byteSize.toLocaleString()} bytes</span>
              {pending && <span className="xf-pending">formatting…</span>}
            </div>

            {error ? (
              <div className="xf-error" role="alert">
                <div className="xf-error-head">
                  <Icon d={ICON.alert} />
                  <strong>
                    Invalid XML
                    {where ? ` — line ${where.line}, column ${where.column}` : ""}
                  </strong>
                </div>
                <pre>{error}</pre>
                <div className="xf-row">
                  {where && (
                    <button type="button" className="xf-btn" onClick={jumpToError}>
                      Go to line {where.line}
                    </button>
                  )}
                  <button type="button" className="xf-btn" onClick={() => void copyText(error, "Error copied")}>
                    <Icon d={ICON.copy} /> Copy error
                  </button>
                </div>
              </div>
            ) : ready ? (
              <p className="xf-ok">
                <Icon d={ICON.check} /> Well-formed XML
              </p>
            ) : null}
          </section>

          {/* ------------------------------------------------------ output */}
          <section className="xf-card">
            <div className="xf-seg" role="tablist" aria-label="Output view">
              {TABS.map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={tab === t}
                  onClick={() => setTab(t)}
                >
                  {t}
                </button>
              ))}
            </div>

            {tab === "Formatted" && (
              <>
                <div className="xf-row">
                  <button
                    type="button"
                    className="xf-btn primary"
                    disabled={!ready}
                    onClick={() => void copyText(output)}
                  >
                    <Icon d={ICON.copy} /> Copy
                  </button>
                  <button
                    type="button"
                    className="xf-btn"
                    disabled={!ready}
                    onClick={() =>
                      download(output, options.minify ? "minified.xml" : "formatted.xml", "application/xml;charset=utf-8")
                    }
                  >
                    <Icon d={ICON.download} /> Download
                  </button>
                  <button type="button" className="xf-btn" disabled={!ready} onClick={() => setInput(output)}>
                    Use as input
                  </button>
                  <span className="xf-spacer" />
                  <label className="xf-check">
                    <input type="checkbox" checked={wrap} onChange={(e) => setWrap(e.target.checked)} />
                    Wrap
                  </label>
                </div>

                <textarea
                  className="xf-out"
                  aria-label="Formatted XML"
                  readOnly
                  value={output}
                  wrap={wrap ? "soft" : "off"}
                  spellCheck={false}
                  placeholder="Your formatted XML appears here."
                />
              </>
            )}

            {tab === "JSON" && (
              <>
                <div className="xf-seg" role="tablist" aria-label="Conversion direction">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={jsonDir === "toJson"}
                    onClick={() => setJsonDir("toJson")}
                  >
                    XML → JSON
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={jsonDir === "toXml"}
                    onClick={() => {
                      setJsonDir("toXml");
                      if (!jsonIn.trim()) setJsonIn(JSON_SAMPLE);
                    }}
                  >
                    JSON → XML
                  </button>
                </div>

                {jsonDir === "toJson" ? (
                  <>
                    <div className="xf-row">
                      <button
                        type="button"
                        className="xf-btn primary"
                        disabled={!jsonOut}
                        onClick={() => void copyText(jsonOut)}
                      >
                        <Icon d={ICON.copy} /> Copy
                      </button>
                      <button
                        type="button"
                        className="xf-btn"
                        disabled={!jsonOut}
                        onClick={() => download(jsonOut, "converted.json", "application/json;charset=utf-8")}
                      >
                        <Icon d={ICON.download} /> Download
                      </button>
                    </div>
                    <textarea
                      className="xf-out"
                      aria-label="Converted JSON"
                      readOnly
                      value={jsonOut}
                      wrap={wrap ? "soft" : "off"}
                      spellCheck={false}
                      placeholder="Converted JSON appears here."
                    />
                    <small className="xf-hint">
                      Attributes are prefixed with <code>@</code>, text content uses <code>#text</code>. Comments and
                      the original order of mixed content are not preserved.
                    </small>
                  </>
                ) : (
                  <>
                    <textarea
                      className="xf-out small"
                      aria-label="JSON input"
                      value={jsonIn}
                      spellCheck={false}
                      placeholder='Paste JSON such as { "root": { "@id": "1", "item": "value" } }'
                      onChange={(e) => setJsonIn(e.target.value)}
                    />
                    {jsonToXmlResult.error && (
                      <p className="xf-error" role="alert">
                        {jsonToXmlResult.error}
                      </p>
                    )}
                    <div className="xf-row">
                      <button
                        type="button"
                        className="xf-btn primary"
                        disabled={!jsonToXmlResult.xml}
                        onClick={() => void copyText(jsonToXmlResult.xml)}
                      >
                        <Icon d={ICON.copy} /> Copy XML
                      </button>
                      <button
                        type="button"
                        className="xf-btn"
                        disabled={!jsonToXmlResult.xml}
                        onClick={() => download(jsonToXmlResult.xml, "converted.xml", "application/xml;charset=utf-8")}
                      >
                        <Icon d={ICON.download} /> Download
                      </button>
                      <button
                        type="button"
                        className="xf-btn"
                        disabled={!jsonToXmlResult.xml}
                        onClick={() => {
                          setInput(jsonToXmlResult.xml);
                          setTab("Formatted");
                          notify("XML moved to the input");
                        }}
                      >
                        Use as input
                      </button>
                    </div>
                    <textarea
                      className="xf-out"
                      aria-label="Converted XML"
                      readOnly
                      value={jsonToXmlResult.xml}
                      wrap={wrap ? "soft" : "off"}
                      spellCheck={false}
                      placeholder="Converted XML appears here."
                    />
                  </>
                )}
              </>
            )}

            {tab === "Tree" && (
              <>
                <div className="xf-row">
                  <div className="xf-search">
                    <Icon d={ICON.search} />
                    <input
                      className="xf-input"
                      aria-label="Filter tree"
                      value={treeQuery}
                      placeholder="Filter by tag, attribute or text"
                      spellCheck={false}
                      onChange={(e) => setTreeQuery(e.target.value)}
                    />
                  </div>
                  <button type="button" className="xf-btn" onClick={() => flipTree(true)}>
                    Expand all
                  </button>
                  <button type="button" className="xf-btn" onClick={() => flipTree(false)}>
                    Collapse all
                  </button>
                </div>

                <div className="xf-tree">
                  {doc ? (
                    <TreeNode
                      key={`${treeKey}-${source}`}
                      el={doc.documentElement}
                      depth={0}
                      expandAll={expandAll}
                      filter={treeQuery}
                      onCopy={(text) => void copyText(text, "Node copied")}
                    />
                  ) : (
                    <span className="xf-hint">Add valid XML to explore it.</span>
                  )}
                </div>
              </>
            )}

            {tab === "XPath" && (
              <>
                <input
                  className="xf-input xf-mono"
                  aria-label="XPath expression"
                  value={path}
                  placeholder="//book[price>500]/title"
                  spellCheck={false}
                  onChange={(e) => setPath(e.target.value)}
                />
                <div className="xf-chips">
                  {XPATH_PRESETS.map((p) => (
                    <button type="button" key={p} className="xf-chip" onClick={() => setPath(p)}>
                      {p}
                    </button>
                  ))}
                </div>
                <small className="xf-hint">
                  Default namespaces cannot be matched by prefix — use{" "}
                  <code>//*[local-name()=&quot;item&quot;]</code>. Results are capped at {MAX_RESULTS}.
                </small>

                {xpath.error ? (
                  <p className="xf-error" role="alert">
                    {xpath.error}
                  </p>
                ) : (
                  <>
                    <div className="xf-row">
                      <span className="xf-stat">
                        <b>{xpath.items.length}</b> result{xpath.items.length === 1 ? "" : "s"}
                      </span>
                      {xpath.type && <span className="xf-stat">{xpath.type}</span>}
                      {xpath.truncated && <span className="xf-stat">truncated</span>}
                      <span className="xf-spacer" />
                      <button
                        type="button"
                        className="xf-btn"
                        disabled={!xpath.items.length}
                        onClick={() => void copyText(xpath.items.join("\n"), "Results copied")}
                      >
                        <Icon d={ICON.copy} /> Copy results
                      </button>
                    </div>
                    <div className="xf-tree xf-results">
                      {xpath.items.length ? (
                        xpath.items.map((item, i) => <pre key={i}>{item}</pre>)
                      ) : (
                        <span className="xf-hint">No results yet.</span>
                      )}
                    </div>
                  </>
                )}
              </>
            )}

            {stats && (
              <div className="xf-stats">
                {stats.map((s) => (
                  <span className="xf-stat" key={s.label}>
                    <b>{s.value.toLocaleString()}</b> {s.label}
                  </span>
                ))}
              </div>
            )}
          </section>
        </div>

        <small className="xf-hint">
          This tool checks XML syntax (well-formedness). It does not validate against an XSD or DTD schema.
        </small>

        {notice && (
          <div className={`xf-toast${notice.kind === "err" ? " err" : ""}`} role="status" aria-live="polite">
            <Icon d={notice.kind === "err" ? ICON.alert : ICON.check} />
            {notice.text}
          </div>
        )}
      </div>
    </ToolShell>
  );
}

/* -------------------------------------------------------------------- css */

const CSS = `
.xf{
  --a:#ff5a1f;
  --b:#e64a14;
  --line:rgba(128,128,128,.24);
  --soft:rgba(128,128,128,.09);
  --muted:rgba(128,128,128,.95);
  --err:#e5484d;
  --ok:#0a9b63;
  color-scheme:light dark;
  display:grid;
  gap:16px;
  text-align:left;
}
.xf *{box-sizing:border-box}
.xf h2,.xf h3,.xf p{margin:0}
.xf h3{font-size:.95rem;letter-spacing:.01em}
.xf :focus-visible{outline:2px solid var(--a);outline-offset:2px;border-radius:8px}

/* header */
.xf-head{display:flex;align-items:center;gap:14px}
.xf-head h2{display:flex;align-items:center;gap:8px;font-size:1.22rem;letter-spacing:-.01em}
.xf-head p{margin-top:3px;font-size:.85rem;color:var(--muted)}
.xf-badge{
  flex:0 0 auto;display:grid;place-items:center;width:46px;height:46px;border-radius:14px;color:#fff;
  background:linear-gradient(135deg,var(--a),var(--b));
  box-shadow:0 10px 24px color-mix(in srgb,var(--a) 34%,transparent);
}
.xf-pro{
  font-size:.6rem;font-weight:800;letter-spacing:.14em;padding:3px 8px;border-radius:99px;color:#fff;
  background:linear-gradient(135deg,var(--a),var(--b));
}

/* surfaces */
.xf-card{
  position:relative;display:flex;flex-direction:column;gap:12px;min-width:0;padding:18px;
  border:1px solid var(--line);border-radius:16px;background:var(--soft);
}
.xf-bar{
  flex-direction:row;flex-wrap:wrap;align-items:center;gap:12px;
  background:linear-gradient(180deg,color-mix(in srgb,var(--a) 11%,transparent),transparent);
  border-color:color-mix(in srgb,var(--a) 32%,var(--line));
}
.xf-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,400px),1fr));gap:16px;align-items:start}
.xf-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.xf-spacer{flex:1 1 auto}

/* buttons */
.xf-btn{
  display:inline-flex;align-items:center;gap:6px;
  font:inherit;font-size:.85rem;line-height:1;
  padding:9px 13px;border-radius:10px;border:1px solid var(--line);
  background:transparent;color:inherit;cursor:pointer;
  transition:border-color .15s,background .15s,transform .1s,box-shadow .15s;
}
.xf-btn:hover:not(:disabled){
  border-color:color-mix(in srgb,var(--a) 60%,var(--line));
  background:color-mix(in srgb,var(--a) 9%,transparent);
}
.xf-btn:active:not(:disabled){transform:translateY(1px)}
.xf-btn:disabled{opacity:.45;cursor:not-allowed}
.xf-btn.primary{
  border-color:transparent;color:#fff;
  background:linear-gradient(135deg,var(--a),var(--b));
  box-shadow:0 8px 18px color-mix(in srgb,var(--a) 30%,transparent);
}
.xf-btn.primary:hover:not(:disabled){background:linear-gradient(135deg,var(--b),var(--a));border-color:transparent}
.xf-kbd{
  font-size:.68rem;opacity:.85;padding:2px 5px;border-radius:5px;
  background:rgba(255,255,255,.22);border:1px solid rgba(255,255,255,.25);
}

/* segmented control */
.xf-seg{
  display:inline-flex;flex-wrap:wrap;gap:4px;padding:4px;border-radius:12px;
  border:1px solid var(--line);background:var(--soft);align-self:flex-start;
}
.xf-seg button{
  font:inherit;font-size:.84rem;padding:7px 13px;border:0;border-radius:9px;
  background:transparent;color:inherit;cursor:pointer;transition:.15s;
}
.xf-seg button:hover:not([aria-selected="true"]){background:color-mix(in srgb,var(--a) 10%,transparent)}
.xf-seg button[aria-selected="true"]{
  color:#fff;background:linear-gradient(135deg,var(--a),var(--b));
  box-shadow:0 6px 14px color-mix(in srgb,var(--a) 30%,transparent);
}

/* form controls */
.xf-field{display:inline-flex;align-items:center;gap:8px;font-size:.85rem}
.xf-field>span{color:var(--muted)}
.xf-input{
  font:inherit;font-size:.85rem;color:inherit;width:100%;
  padding:9px 12px;border-radius:10px;border:1px solid var(--line);
  background:color-mix(in srgb,currentColor 4%,transparent);
}
.xf-input:focus{outline:none;border-color:var(--a);box-shadow:0 0 0 3px color-mix(in srgb,var(--a) 22%,transparent)}
.xf-mono{font-family:ui-monospace,Menlo,Consolas,monospace}
.xf-check{
  display:inline-flex;align-items:center;gap:7px;cursor:pointer;user-select:none;
  font-size:.85rem;padding:8px 11px;border-radius:10px;border:1px solid var(--line);transition:.15s;
}
.xf-check:hover{border-color:color-mix(in srgb,var(--a) 45%,var(--line))}
.xf-check:has(input:checked){
  border-color:color-mix(in srgb,var(--a) 60%,var(--line));
  background:color-mix(in srgb,var(--a) 11%,transparent);
}
.xf-check input{accent-color:var(--a);margin:0}

/* editor */
.xf-editor{
  display:flex;border:1px solid var(--line);border-radius:12px;overflow:hidden;
  background:color-mix(in srgb,currentColor 3%,transparent);
  transition:border-color .15s,box-shadow .15s;
}
.xf-editor.xf-drag{
  border-color:var(--a);
  box-shadow:0 0 0 3px color-mix(in srgb,var(--a) 24%,transparent);
  background:color-mix(in srgb,var(--a) 8%,transparent);
}
.xf-gutter{
  flex:0 0 auto;overflow:hidden;min-width:48px;
  padding:12px 8px 12px 10px;text-align:right;
  font:12px/1.6 ui-monospace,Menlo,Consolas,monospace;
  color:var(--muted);border-right:1px solid var(--line);
  background:color-mix(in srgb,currentColor 5%,transparent);
  user-select:none;
}
.xf-gutter span{display:block}
.xf-gutter span.bad{color:#fff;background:var(--err);border-radius:4px}
.xf-editor textarea{
  flex:1 1 auto;min-width:0;border:0;border-radius:0;outline:none;
  padding:12px;min-height:340px;resize:vertical;
  font:12px/1.6 ui-monospace,Menlo,Consolas,monospace;
  color:inherit;background:transparent;
}
.xf-editor textarea::placeholder{color:var(--muted);opacity:.8}

/* output */
.xf-out{
  width:100%;min-height:340px;resize:vertical;
  padding:12px;border-radius:12px;border:1px solid var(--line);
  font:12px/1.6 ui-monospace,Menlo,Consolas,monospace;
  color:inherit;background:color-mix(in srgb,currentColor 3%,transparent);
  height: 250px;
}
.xf-out:focus{outline:none;border-color:var(--a);box-shadow:0 0 0 3px color-mix(in srgb,var(--a) 22%,transparent)}
.xf-out.small{min-height:150px}

/* meta & states */
.xf-meta{display:flex;flex-wrap:wrap;gap:14px;font-size:.77rem;color:var(--muted)}
.xf-pending{color:var(--a)}
.xf-ok{display:inline-flex;align-items:center;gap:7px;font-size:.85rem;color:var(--ok)}
.xf-hint{font-size:.78rem;line-height:1.55;color:var(--muted)}
.xf-hint code{
  font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.95em;
  padding:1px 5px;border-radius:5px;background:color-mix(in srgb,currentColor 9%,transparent);
}
.xf-error{
  display:grid;gap:9px;padding:12px 14px;border-radius:12px;
  border:1px solid color-mix(in srgb,var(--err) 45%,var(--line));
  background:color-mix(in srgb,var(--err) 10%,transparent);
  color:var(--err);font-size:.85rem;
}
.xf-error-head{display:flex;align-items:center;gap:7px}
.xf-error pre{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.55 ui-monospace,Menlo,Consolas,monospace}
.xf-error .xf-btn{color:inherit;border-color:color-mix(in srgb,var(--err) 45%,var(--line))}

/* stats */
.xf-stats{display:flex;flex-wrap:wrap;gap:8px;padding-top:2px}
.xf-stat{
  display:inline-flex;align-items:baseline;gap:6px;font-size:.78rem;
  padding:6px 12px;border-radius:99px;border:1px solid var(--line);
  background:color-mix(in srgb,var(--a) 9%,transparent);
}
.xf-stat b{font-size:.92rem;color:var(--b)}

/* tree */
.xf-search{position:relative;flex:1 1 200px;display:flex;align-items:center;gap:8px}
.xf-search svg{position:absolute;left:11px;opacity:.55;pointer-events:none}
.xf-search .xf-input{padding-left:33px}
.xf-tree{
  max-height:470px;min-height:200px;overflow:auto;padding:12px;
  border:1px solid var(--line);border-radius:12px;
  background:color-mix(in srgb,currentColor 3%,transparent);
  font:12px/1.75 ui-monospace,Menlo,Consolas,monospace;
}
.xf-tree details{margin-left:14px}
.xf-tree>details{margin-left:0}
.xf-tree summary{
  display:flex;align-items:center;gap:6px;cursor:pointer;list-style:none;
  padding:1px 4px;border-radius:6px;
}
.xf-tree summary::-webkit-details-marker{display:none}
.xf-tree summary:hover,.xf-leaf:hover{background:color-mix(in srgb,currentColor 8%,transparent)}
.xf-caret{display:inline-block;flex:0 0 auto;width:10px;font-size:.62rem;opacity:.55;transition:transform .15s}
.xf-tree details[open]>summary .xf-caret{transform:rotate(90deg)}
.xf-leaf{display:flex;align-items:center;gap:6px;margin-left:14px;padding:1px 4px;border-radius:6px}
.xf-tag{color:var(--b);font-weight:700}
.xf-attr{opacity:.75}
.xf-attr i{font-style:normal;color:color-mix(in srgb,var(--b) 65%,currentColor)}
.xf-text{opacity:.62;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.xf-count{opacity:.5}
.xf-mini{
  margin-left:2px;border:1px solid transparent;background:transparent;color:inherit;
  opacity:0;cursor:pointer;border-radius:6px;font-size:.85rem;line-height:1;padding:2px 5px;
  transition:opacity .12s,background .12s;
}
.xf-tree summary:hover .xf-mini,.xf-leaf:hover .xf-mini{opacity:.55}
.xf-mini:hover{opacity:1 !important;background:color-mix(in srgb,var(--a) 18%,transparent)}
.xf-note{padding-left:18px;font-size:.74rem;color:var(--muted)}
.xf-results pre{margin:0 0 8px;white-space:pre-wrap;overflow-wrap:anywhere}
.xf-results pre:last-child{margin-bottom:0}

/* chips */
.xf-chips{display:flex;flex-wrap:wrap;gap:6px}
.xf-chip{
  font:inherit;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:.76rem;
  padding:5px 10px;border-radius:99px;cursor:pointer;color:inherit;
  border:1px solid var(--line);background:transparent;transition:.15s;
}
.xf-chip:hover{
  border-color:color-mix(in srgb,var(--a) 60%,var(--line));
  background:color-mix(in srgb,var(--a) 12%,transparent);
}

/* toast */
.xf-toast{
  position:fixed;right:20px;bottom:20px;z-index:80;
  display:flex;align-items:center;gap:9px;
  padding:11px 16px;border-radius:12px;font-size:.86rem;color:#fff;
  background:linear-gradient(135deg,var(--a),var(--b));
  box-shadow:0 14px 34px rgba(0,0,0,.28);
  animation:xf-in .18s ease-out;
}
.xf-toast.err{background:linear-gradient(135deg,#ef4444,#b42318)}
@keyframes xf-in{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){
  .xf *{transition:none !important;animation:none !important}
}
@media (max-width:520px){
  .xf-card{padding:14px}
  .xf-editor textarea,.xf-out{min-height:260px}
}
`;