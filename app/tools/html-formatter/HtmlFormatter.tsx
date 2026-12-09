"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ============================================================================
   Types & constants
   ========================================================================== */

type Mode = "beautify" | "minify";

type Options = {
  indentSize: number;
  useTabs: boolean;
  escapeText: boolean;
  escapeAttributes: boolean;
  wrapAttributes: boolean;
  wrapWidth: number;
  sortAttributes: boolean;
  selfClosingVoid: boolean;
  removeComments: boolean;
  quote: '"' | "'";
};

const DEFAULT_OPTIONS: Options = {
  indentSize: 2,
  useTabs: false,
  escapeText: true,
  escapeAttributes: true,
  wrapAttributes: true,
  wrapWidth: 90,
  sortAttributes: false,
  selfClosingVoid: false,
  removeComments: false,
  quote: '"',
};

const VOID_ELEMENTS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr",
]);

const RAW_TEXT_ELEMENTS = new Set(["script", "style", "textarea", "title"]);

const BLOCK_ELEMENTS = new Set([
  "address", "article", "aside", "blockquote", "body", "caption", "colgroup",
  "dd", "details", "dialog", "div", "dl", "dt", "fieldset", "figcaption",
  "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "head",
  "header", "hgroup", "html", "hr", "legend", "li", "main", "menu", "nav",
  "noscript", "ol", "optgroup", "p", "pre", "section", "summary", "table",
  "tbody", "td", "tfoot", "th", "thead", "template", "tr", "ul", "iframe",
]);

const SAMPLE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Demo page</title>
<style>body{font-family:system-ui;margin:0;padding:2rem}</style>
</head>
<body>
<!-- Hero section -->
<header class="site-header" data-theme="dark" role="banner">
<h1>Welcome <em>aboard</em></h1>
<nav aria-label="Main"><ul><li><a href="/">Home</a></li><li><a href="/docs">Docs</a></li></ul></nav>
</header>
<main>
<section id="features" class="card"><h2>Features</h2><p>Fast, <strong>private</strong> and fully offline.<br>No data ever leaves your browser.</p></section>
<img src="hero.png" alt="Hero illustration" width="640" height="360">
</main>
</body>
</html>`;

const PREVIEW_PLACEHOLDER =
  "<!doctype html><body style=\"font-family:system-ui;color:#9a8d84;display:grid;place-items:center;height:100vh;margin:0\">Nothing to preview yet.</body>";

/* ============================================================================
   Low level helpers
   ========================================================================== */

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

const pad = (depth: number, opts: Options) =>
  (opts.useTabs ? "\t" : " ".repeat(opts.indentSize)).repeat(depth);

const escapeText = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const escapeAttr = (value: string, quote: '"' | "'") => {
  const base = escapeText(value);
  return quote === '"' ? base.replace(/"/g, "&quot;") : base.replace(/'/g, "&#39;");
};

function renderAttrValue(value: string, opts: Options): string {
  if (opts.escapeAttributes) return `${opts.quote}${escapeAttr(value, opts.quote)}${opts.quote}`;
  let quote = opts.quote;
  if (value.includes(quote)) {
    const alternative = quote === '"' ? "'" : '"';
    if (!value.includes(alternative)) quote = alternative as '"' | "'";
  }
  return `${quote}${value}${quote}`;
}

function attributeList(element: Element, opts: Options): string[] {
  const list = Array.from(element.attributes).map((a) => ({ name: a.name, value: a.value }));
  if (opts.sortAttributes) list.sort((a, b) => a.name.localeCompare(b.name));
  return list.map((a) => (a.value === "" ? a.name : `${a.name}=${renderAttrValue(a.value, opts)}`));
}

function doctypeString(doc: Document): string {
  const dt = doc.doctype;
  if (!dt) return "";
  let out = `<!DOCTYPE ${dt.name}`;
  if (dt.publicId) out += ` PUBLIC "${dt.publicId}"`;
  if (dt.systemId) out += `${dt.publicId ? "" : " SYSTEM"} "${dt.systemId}"`;
  return `${out}>`;
}

const hasDocumentShell = (source: string) => /<!doctype|<html[\s>]|<head[\s>]|<body[\s>]/i.test(source);

function isInline(node: Node): boolean {
  if (node.nodeType !== Node.ELEMENT_NODE) return true;
  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  if (BLOCK_ELEMENTS.has(tag)) return false;
  if (RAW_TEXT_ELEMENTS.has(tag) || tag === "pre") return false;
  if (VOID_ELEMENTS.has(tag)) return true;
  return Array.from(element.childNodes).every(isInline);
}

/* ============================================================================
   Beautifier
   ========================================================================== */

function renderOpenTag(tag: string, attrs: string[], depth: number, opts: Options): string {
  const ind = pad(depth, opts);
  const selfClose = VOID_ELEMENTS.has(tag) && opts.selfClosingVoid;
  const flat = attrs.length ? ` ${attrs.join(" ")}` : "";
  const oneLine = `${ind}<${tag}${flat}${selfClose ? " />" : ">"}`;

  if (!attrs.length || !opts.wrapAttributes || oneLine.length <= opts.wrapWidth) return oneLine;

  const inner = pad(depth + 1, opts);
  const closing = `${ind}${selfClose ? "/>" : ">"}`;
  return [`${ind}<${tag}`, ...attrs.map((a) => inner + a), closing].join("\n");
}

function inlineNode(node: Node, opts: Options): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent ?? "").replace(/\s+/g, " ");
    return opts.escapeText ? escapeText(text) : text;
  }
  if (node.nodeType === Node.COMMENT_NODE) return `<!--${node.textContent ?? ""}-->`;
  if (node.nodeType !== Node.ELEMENT_NODE) return "";

  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  const attrs = attributeList(element, opts);
  const flat = attrs.length ? ` ${attrs.join(" ")}` : "";
  const open = `<${tag}${flat}${VOID_ELEMENTS.has(tag) && opts.selfClosingVoid ? " />" : ">"}`;

  if (VOID_ELEMENTS.has(tag)) return open;
  if (RAW_TEXT_ELEMENTS.has(tag)) return `${open}${element.textContent ?? ""}</${tag}>`;
  if (tag === "pre") return `${open}${element.innerHTML}</${tag}>`;

  const inner = Array.from(element.childNodes).map((child) => inlineNode(child, opts)).join("");
  return `${open}${inner}</${tag}>`;
}

function formatElement(element: Element, depth: number, opts: Options): string[] {
  const tag = element.tagName.toLowerCase();
  const attrs = attributeList(element, opts);
  const ind = pad(depth, opts);
  const open = renderOpenTag(tag, attrs, depth, opts);
  const close = `</${tag}>`;

  if (VOID_ELEMENTS.has(tag)) return [open];
  if (RAW_TEXT_ELEMENTS.has(tag)) return [`${open}${element.textContent ?? ""}${close}`];
  if (tag === "pre") return [`${open}${element.innerHTML}${close}`];

  const nodes = Array.from(element.childNodes).filter((node) => {
    if (node.nodeType === Node.COMMENT_NODE) return !opts.removeComments;
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").trim().length > 0;
    return node.nodeType === Node.ELEMENT_NODE;
  });

  if (!nodes.length) return [`${open}${close}`];

  if (nodes.every(isInline)) {
    return [`${open}${nodes.map((n) => inlineNode(n, opts)).join("")}${close}`];
  }

  const lines: string[] = [open];
  for (const node of nodes) {
    if (node.nodeType === Node.ELEMENT_NODE) {
      lines.push(...formatElement(node as Element, depth + 1, opts));
    } else if (node.nodeType === Node.COMMENT_NODE) {
      lines.push(`${pad(depth + 1, opts)}<!--${node.textContent ?? ""}-->`);
    } else {
      const text = (node.textContent ?? "").trim();
      if (text) lines.push(`${pad(depth + 1, opts)}${opts.escapeText ? escapeText(text) : text}`);
    }
  }
  lines.push(`${ind}${close}`);
  return lines;
}

function formatNode(node: Node, depth: number, opts: Options): string[] {
  if (node.nodeType === Node.ELEMENT_NODE) return formatElement(node as Element, depth, opts);
  if (node.nodeType === Node.COMMENT_NODE) {
    if (opts.removeComments) return [];
    return [`${pad(depth, opts)}<!--${node.textContent ?? ""}-->`];
  }
  if (node.nodeType === Node.TEXT_NODE) {
    const text = (node.textContent ?? "").trim();
    return text ? [`${pad(depth, opts)}${opts.escapeText ? escapeText(text) : text}`] : [];
  }
  return [];
}

function formatHtml(source: string, opts: Options): string {
  const doc = new DOMParser().parseFromString(source, "text/html");
  const lines: string[] = [];

  if (hasDocumentShell(source)) {
    const dt = doctypeString(doc);
    if (dt) lines.push(dt);
    for (const node of Array.from(doc.childNodes)) {
      if (node.nodeType === Node.DOCUMENT_TYPE_NODE) continue;
      lines.push(...formatNode(node, 0, opts));
    }
  } else {
    for (const node of Array.from(doc.body.childNodes)) {
      lines.push(...formatNode(node, 0, opts));
    }
  }
  return lines.join("\n");
}

/* ============================================================================
   Minifier
   ========================================================================== */

function minifyNode(node: Node, opts: Options): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const parentTag = (node.parentElement?.tagName ?? "").toLowerCase();
    const raw = RAW_TEXT_ELEMENTS.has(parentTag) || parentTag === "pre";
    const text = node.textContent ?? "";
    return raw ? text : text.replace(/\s+/g, " ");
  }
  if (node.nodeType === Node.COMMENT_NODE) {
    return opts.removeComments ? "" : `<!--${node.textContent ?? ""}-->`;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";

  const element = node as Element;
  const tag = element.tagName.toLowerCase();
  const attrs = attributeList(element, opts);
  const flat = attrs.length ? ` ${attrs.join(" ")}` : "";
  const open = `<${tag}${flat}${VOID_ELEMENTS.has(tag) && opts.selfClosingVoid ? " /" : ""}>`;

  if (VOID_ELEMENTS.has(tag)) return open;
  if (RAW_TEXT_ELEMENTS.has(tag)) return `${open}${element.textContent ?? ""}</${tag}>`;
  if (tag === "pre") return `${open}${element.innerHTML}</${tag}>`;

  const children = Array.from(element.childNodes);
  const hasBlockChild = children.some((c) => c.nodeType === Node.ELEMENT_NODE && !isInline(c));
  const inner = children
    .map((child) => {
      if (hasBlockChild && child.nodeType === Node.TEXT_NODE && !(child.textContent ?? "").trim()) return "";
      return minifyNode(child, opts);
    })
    .join("");

  return `${open}${inner}</${tag}>`;
}

function minifyHtml(source: string, opts: Options): string {
  const doc = new DOMParser().parseFromString(source, "text/html");
  const parts: string[] = [];

  if (hasDocumentShell(source)) {
    const dt = doctypeString(doc);
    if (dt) parts.push(dt);
    for (const node of Array.from(doc.childNodes)) {
      if (node.nodeType === Node.DOCUMENT_TYPE_NODE) continue;
      parts.push(minifyNode(node, opts));
    }
  } else {
    for (const node of Array.from(doc.body.childNodes)) parts.push(minifyNode(node, opts));
  }
  return parts.join("").trim();
}

/* ============================================================================
   Stats
   ========================================================================== */

function byteLength(value: string) {
  if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(value).length;
  return value.length;
}

function countStats(value: string) {
  return {
    chars: value.length,
    lines: value ? value.split(/\r\n|\r|\n/).length : 0,
    bytes: byteLength(value),
    tags: (value.match(/<[a-zA-Z/!][^>]*>/g) ?? []).length,
  };
}

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

/* ============================================================================
   Small presentational pieces
   ========================================================================== */

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="hf-toggle">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

/* ============================================================================
   Styles
   ========================================================================== */

const STYLES = `
.hf-root{
  --hf-primary:#ff5a1f;
  --hf-primary-2:#e64a14;
  --hf-primary-10:rgba(255,90,31,.10);
  --hf-primary-20:rgba(255,90,31,.20);
  --hf-primary-30:rgba(255,90,31,.32);
  --hf-surface:#ffffff;
  --hf-surface-2:#fbf8f6;
  --hf-surface-3:#f4efec;
  --hf-border:#ebe4df;
  --hf-border-strong:#dbd1ca;
  --hf-text:#181310;
  --hf-text-2:#4b423c;
  --hf-muted:#877a72;
  --hf-danger:#d92d20;
  --hf-danger-bg:rgba(217,45,32,.08);
  --hf-ok:#0f7a55;
  --hf-ok-bg:rgba(15,122,85,.08);
  --hf-radius:16px;
  --hf-shadow:0 1px 2px rgba(24,19,16,.04), 0 10px 30px -18px rgba(24,19,16,.35);
  --hf-mono:ui-monospace,SFMono-Regular,"SF Mono",Menlo,Consolas,"Liberation Mono",monospace;
  display:flex;flex-direction:column;gap:16px;color:var(--hf-text);font-size:14px;line-height:1.5;
}
@media (prefers-color-scheme:dark){
  .hf-root{
    --hf-surface:#171210;
    --hf-surface-2:#1d1714;
    --hf-surface-3:#251d19;
    --hf-border:#2f2721;
    --hf-border-strong:#3f342c;
    --hf-text:#f7f2ef;
    --hf-text-2:#d9cfc8;
    --hf-muted:#a3968e;
    --hf-shadow:0 1px 2px rgba(0,0,0,.45), 0 14px 34px -18px rgba(0,0,0,.85);
  }
}
.hf-root *{box-sizing:border-box}

.hf-head{
  display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap;
  padding:18px 20px;border-radius:var(--hf-radius);border:1px solid var(--hf-border);
  background:
    radial-gradient(120% 160% at 0% 0%, rgba(255,90,31,.14), transparent 58%),
    radial-gradient(120% 160% at 100% 0%, rgba(230,74,20,.10), transparent 62%),
    var(--hf-surface);
  box-shadow:var(--hf-shadow);
}
.hf-eyebrow{
  display:inline-block;font-size:11px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;
  color:var(--hf-primary);margin-bottom:6px;
}
.hf-title{margin:0;font-size:19px;font-weight:800;letter-spacing:-.01em;color:var(--hf-text)}
.hf-sub{margin:6px 0 0;font-size:13px;color:var(--hf-muted);max-width:60ch}
.hf-badges{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
.hf-badge{
  display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 11px;border-radius:999px;
  font-size:11.5px;font-weight:700;letter-spacing:.02em;
  color:var(--hf-primary-2);background:var(--hf-primary-10);border:1px solid var(--hf-primary-20);
}
.hf-badge--soft{color:var(--hf-text-2);background:var(--hf-surface-3);border-color:var(--hf-border)}

.hf-toolbar{
  display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
  padding:12px;border-radius:var(--hf-radius);border:1px solid var(--hf-border);
  background:var(--hf-surface);box-shadow:var(--hf-shadow);
}
.hf-group{display:flex;align-items:center;gap:8px;flex-wrap:wrap}

.hf-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:7px;
  height:38px;padding:0 15px;border-radius:11px;cursor:pointer;white-space:nowrap;
  font-size:13px;font-weight:650;font-family:inherit;
  color:var(--hf-text);background:var(--hf-surface);
  border:1px solid var(--hf-border-strong);
  transition:transform .14s ease, box-shadow .14s ease, border-color .14s ease, background .14s ease, filter .14s ease;
}
.hf-btn:hover:not(:disabled){
  transform:translateY(-1px);border-color:var(--hf-primary-30);background:var(--hf-surface-2);
}
.hf-btn:active:not(:disabled){transform:translateY(0)}
.hf-btn:disabled{opacity:.42;cursor:not-allowed}
.hf-btn--primary{
  color:#fff;border-color:transparent;
  background:linear-gradient(135deg,#ff5a1f 0%,#e64a14 100%);
  box-shadow:0 8px 20px -10px rgba(255,90,31,.95);
}
.hf-btn--primary:hover:not(:disabled){
  filter:brightness(1.06);
  box-shadow:0 12px 26px -10px rgba(255,90,31,1);
  border-color:transparent;background:linear-gradient(135deg,#ff5a1f 0%,#e64a14 100%);
}
.hf-btn--ghost{background:transparent;border-color:var(--hf-border)}

.hf-seg{
  display:inline-flex;gap:2px;padding:3px;border-radius:11px;
  background:var(--hf-surface-3);border:1px solid var(--hf-border);
}
.hf-seg button{
  appearance:none;border:0;background:transparent;cursor:pointer;font-family:inherit;
  font-size:12.5px;font-weight:650;color:var(--hf-muted);
  padding:7px 13px;border-radius:8px;transition:.15s ease;white-space:nowrap;
}
.hf-seg button:hover{color:var(--hf-text)}
.hf-seg button[data-active="true"]{
  background:var(--hf-surface);color:var(--hf-primary);
  box-shadow:0 1px 3px rgba(24,19,16,.14);
}
.hf-seg--sm button{padding:5px 11px;font-size:12px}

.hf-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start}
@media (max-width:960px){.hf-grid{grid-template-columns:1fr}}

.hf-card{
  display:flex;flex-direction:column;gap:12px;min-width:0;
  padding:16px;border-radius:var(--hf-radius);
  background:var(--hf-surface);border:1px solid var(--hf-border);box-shadow:var(--hf-shadow);
}
.hf-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.hf-card-title{margin:0;font-size:13px;font-weight:750;letter-spacing:.04em;text-transform:uppercase;color:var(--hf-text-2)}
.hf-mini{
  appearance:none;border:1px solid transparent;background:transparent;cursor:pointer;
  font-family:inherit;font-size:12px;font-weight:650;color:var(--hf-muted);
  padding:5px 10px;border-radius:8px;transition:.15s ease;
}
.hf-mini:hover{color:var(--hf-primary);background:var(--hf-primary-10);border-color:var(--hf-primary-20)}

.hf-editor{
  width:100%;min-height:330px;resize:vertical;outline:none;
  font-family:var(--hf-mono);font-size:12.5px;line-height:1.65;tab-size:2;
  padding:14px 16px;border-radius:12px;
  color:var(--hf-text);background:var(--hf-surface-2);
  border:1px solid var(--hf-border);
  transition:border-color .15s ease, box-shadow .15s ease, background .15s ease;
}
.hf-editor::placeholder{color:var(--hf-muted);opacity:.75}
.hf-editor:focus{
  background:var(--hf-surface);
  border-color:var(--hf-primary-30);
  box-shadow:0 0 0 4px var(--hf-primary-10);
}

.hf-preview{
  width:100%;min-height:330px;border-radius:12px;border:1px solid var(--hf-border);
  background:#fff;resize:vertical;
}

.hf-meta{
  display:flex;flex-wrap:wrap;gap:14px;font-size:12px;color:var(--hf-muted);
  font-variant-numeric:tabular-nums;
}
.hf-meta b{color:var(--hf-text-2);font-weight:700}

.hf-msg{
  display:flex;align-items:center;gap:8px;padding:10px 13px;border-radius:11px;
  font-size:12.5px;font-weight:600;border:1px solid transparent;
}
.hf-msg--error{color:var(--hf-danger);background:var(--hf-danger-bg);border-color:rgba(217,45,32,.24)}
.hf-msg--ok{color:var(--hf-ok);background:var(--hf-ok-bg);border-color:rgba(15,122,85,.22)}

.hf-opts{display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:14px}
.hf-field{display:flex;flex-direction:column;gap:7px}
.hf-label{font-size:11.5px;font-weight:750;letter-spacing:.05em;text-transform:uppercase;color:var(--hf-muted)}
.hf-inline{display:flex;align-items:center;gap:8px}
.hf-input{
  width:88px;height:36px;padding:0 10px;border-radius:10px;font-family:inherit;
  font-size:13px;font-weight:600;color:var(--hf-text);background:var(--hf-surface-2);
  border:1px solid var(--hf-border);outline:none;transition:.15s ease;
}
.hf-input:focus{border-color:var(--hf-primary-30);box-shadow:0 0 0 4px var(--hf-primary-10);background:var(--hf-surface)}
.hf-input:disabled{opacity:.45;cursor:not-allowed}

.hf-toggles{display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:10px}
.hf-toggle{
  display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:11px;
  font-size:12.5px;font-weight:600;color:var(--hf-text-2);cursor:pointer;user-select:none;
  background:var(--hf-surface-2);border:1px solid var(--hf-border);transition:.15s ease;
}
.hf-toggle:hover{border-color:var(--hf-primary-30);background:var(--hf-surface)}
.hf-toggle input{
  width:16px;height:16px;flex:none;cursor:pointer;accent-color:var(--hf-primary);
}

.hf-btn:focus-visible,
.hf-seg button:focus-visible,
.hf-mini:focus-visible,
.hf-input:focus-visible,
.hf-toggle input:focus-visible{
  outline:2px solid var(--hf-primary);outline-offset:2px;
}
.hf-hint{margin:0;font-size:12px;color:var(--hf-muted)}
.hf-kbd{
  font-family:var(--hf-mono);font-size:11px;padding:1px 6px;border-radius:6px;
  background:var(--hf-surface-3);border:1px solid var(--hf-border);color:var(--hf-text-2);
}
`;

/* ============================================================================
   Component
   ========================================================================== */

export default function HtmlFormatter() {
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");
  const [opts, setOpts] = useState<Options>(DEFAULT_OPTIONS);
  const [mode, setMode] = useState<Mode>("beautify");
  const [view, setView] = useState<"code" | "preview">("code");
  const [auto, setAuto] = useState(true);
  const [wrap, setWrap] = useState(true);
  const [showOptions, setShowOptions] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const outputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const apply = useCallback((source: string, nextMode: Mode, nextOpts: Options, announce = true) => {
    if (!source.trim()) {
      setOutput("");
      setStatus("");
      if (announce) setError("Paste some HTML first.");
      return;
    }
    try {
      const result = nextMode === "minify" ? minifyHtml(source, nextOpts) : formatHtml(source, nextOpts);
      setOutput(result);
      setError("");
      if (announce) setStatus(nextMode === "minify" ? "HTML minified." : "HTML formatted.");
    } catch (err) {
      setOutput("");
      setStatus("");
      setError(err instanceof Error ? err.message : "Could not process this HTML.");
    }
  }, []);

  /* Live re-run */
  useEffect(() => {
    if (!auto) return;
    const id = window.setTimeout(() => {
      if (!input.trim()) {
        setOutput("");
        setError("");
        setStatus("");
        return;
      }
      try {
        setOutput(mode === "minify" ? minifyHtml(input, opts) : formatHtml(input, opts));
        setError("");
      } catch {
        setOutput("");
      }
    }, 300);
    return () => window.clearTimeout(id);
  }, [input, opts, mode, auto]);

  /* Auto dismiss status */
  useEffect(() => {
    if (!status) return;
    const id = window.setTimeout(() => setStatus(""), 2800);
    return () => window.clearTimeout(id);
  }, [status]);

  /* Keyboard shortcut */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        apply(input, mode, opts);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [apply, input, mode, opts]);

  const reset = useCallback(() => {
    setInput("");
    setOutput("");
    setOpts(DEFAULT_OPTIONS);
    setMode("beautify");
    setView("code");
    setAuto(true);
    setWrap(true);
    setShowOptions(true);
    setError("");
    setStatus("");
  }, []);

  const switchMode = (next: Mode) => {
    setMode(next);
    if (input.trim()) apply(input, next, opts, false);
  };

  const copy = async () => {
    if (!output) return;
    try {
      await navigator.clipboard.writeText(output);
      setError("");
      setStatus("Copied to clipboard.");
    } catch {
      try {
        outputRef.current?.select();
        document.execCommand("copy");
        setError("");
        setStatus("Copied to clipboard.");
      } catch {
        setError("Clipboard access is unavailable in this browser.");
      }
    }
  };

  const download = () => {
    if (!output) return;
    const blob = new Blob([output], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = mode === "minify" ? "minified.html" : "formatted.html";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    setStatus("Download started.");
  };

  const readFile = async (file?: File | null) => {
    if (!file) return;
    try {
      const text = await file.text();
      setInput(text);
      setError("");
      setStatus(`Loaded ${file.name}`);
    } catch {
      setError("Could not read that file.");
    }
  };

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return;
      setInput(text);
      setError("");
      setStatus("Pasted from clipboard.");
    } catch {
      setError("Clipboard read is unavailable in this browser.");
    }
  };

  const inStats = useMemo(() => countStats(input), [input]);
  const outStats = useMemo(() => countStats(output), [output]);
  const saving = useMemo(() => {
    if (!inStats.bytes || !outStats.bytes) return 0;
    return Math.round(((inStats.bytes - outStats.bytes) / inStats.bytes) * 1000) / 10;
  }, [inStats.bytes, outStats.bytes]);

  return (
    <ToolShell title="HTML Formatter" wide onReset={reset}>
      <style>{STYLES}</style>

      <div className="hf-root">
        {/* ---------------- header ---------------- */}
        <header className="hf-head">
          <div>
            <span className="hf-eyebrow">HTML Formatter · Pro</span>
            <h2 className="hf-title">Beautify, minify &amp; inspect HTML</h2>
            <p className="hf-sub">
              Smart indentation, inline/block awareness, attribute wrapping, comment handling,
              live preview and byte-level stats — everything runs locally in your browser.
            </p>
          </div>
          <div className="hf-badges">
            <span className="hf-badge">100% local</span>
            <span className="hf-badge hf-badge--soft">Ctrl / ⌘ + Enter to run</span>
          </div>
        </header>

        {/* ---------------- toolbar ---------------- */}
        <div className="hf-toolbar">
          <div className="hf-group">
            <div className="hf-seg" role="group" aria-label="Processing mode">
              <button type="button" data-active={mode === "beautify"} onClick={() => switchMode("beautify")}>
                Beautify
              </button>
              <button type="button" data-active={mode === "minify"} onClick={() => switchMode("minify")}>
                Minify
              </button>
            </div>
            <button type="button" className="hf-btn hf-btn--primary" onClick={() => apply(input, mode, opts)}>
              {mode === "minify" ? "Minify HTML" : "Format HTML"}
            </button>
          </div>

          <div className="hf-group">
            <button type="button" className="hf-btn" onClick={() => void copy()} disabled={!output}>
              Copy
            </button>
            <button type="button" className="hf-btn" onClick={download} disabled={!output}>
              Download
            </button>
            <button type="button" className="hf-btn" onClick={() => fileRef.current?.click()}>
              Upload
            </button>
            <button type="button" className="hf-btn hf-btn--ghost" onClick={() => setInput(SAMPLE)}>
              Sample
            </button>
            <button type="button" className="hf-btn hf-btn--ghost" onClick={reset}>
              Clear
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".html,.htm,.xhtml,.txt,.svg"
              hidden
              onChange={(event) => {
                void readFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
          </div>
        </div>

        {/* ---------------- editors ---------------- */}
        <div className="hf-grid">
          {/* source */}
          <section className="hf-card">
            <div className="hf-card-head">
              <h3 className="hf-card-title">Source HTML</h3>
              <div className="hf-group">
                <button type="button" className="hf-mini" onClick={() => void pasteFromClipboard()}>
                  Paste
                </button>
                <button
                  type="button"
                  className="hf-mini"
                  onClick={() => {
                    setInput("");
                    setOutput("");
                    setError("");
                    setStatus("");
                  }}
                >
                  Clear
                </button>
              </div>
            </div>

            <textarea
              className="hf-editor"
              spellCheck={false}
              wrap={wrap ? "soft" : "off"}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                void readFile(event.dataTransfer.files?.[0]);
              }}
              placeholder={'<main><h1>Hello</h1><p>World</p></main>\n\nDrop an .html file here, or click Upload.'}
              style={{ minHeight: "250px" }}
            />

            <div className="hf-meta">
              <span><b>{inStats.chars.toLocaleString()}</b> chars</span>
              <span><b>{inStats.lines.toLocaleString()}</b> lines</span>
              <span><b>{formatBytes(inStats.bytes)}</b></span>
              <span><b>{inStats.tags.toLocaleString()}</b> tags</span>
            </div>
          </section>

          {/* result */}
          <section className="hf-card">
            <div className="hf-card-head">
              <h3 className="hf-card-title">Result</h3>
              <div className="hf-group">
                <button
                  type="button"
                  className="hf-mini"
                  onClick={() => setWrap((value) => !value)}
                  aria-pressed={wrap}
                >
                  {wrap ? "Wrap on" : "Wrap off"}
                </button>
                <div className="hf-seg hf-seg--sm" role="group" aria-label="Result view">
                  <button type="button" data-active={view === "code"} onClick={() => setView("code")}>
                    Code
                  </button>
                  <button type="button" data-active={view === "preview"} onClick={() => setView("preview")}>
                    Preview
                  </button>
                </div>
              </div>
            </div>

            {view === "code" ? (
              <textarea
                ref={outputRef}
                className="hf-editor"
                spellCheck={false}
                readOnly
                wrap={wrap ? "soft" : "off"}
                value={output}
                placeholder="Your formatted HTML appears here."
                style={{minHeight: "190px"}}
              />
            ) : (
              <iframe
                className="hf-preview"
                title="HTML preview"
                sandbox="allow-scripts allow-forms allow-modals allow-popups"
                srcDoc={input.trim() ? input : PREVIEW_PLACEHOLDER}
              />
            )}

            <div className="hf-meta">
              <span><b>{outStats.chars.toLocaleString()}</b> chars</span>
              <span><b>{outStats.lines.toLocaleString()}</b> lines</span>
              <span><b>{formatBytes(outStats.bytes)}</b></span>
              <span><b>{outStats.tags.toLocaleString()}</b> tags</span>
              {output && inStats.bytes > 0 && (
                <span>
                  <b>{saving >= 0 ? `−${saving}%` : `+${Math.abs(saving)}%`}</b> size vs source
                </span>
              )}
            </div>

            {(error || status) && (
              <p
                className={`hf-msg ${error ? "hf-msg--error" : "hf-msg--ok"}`}
                role={error ? "alert" : "status"}
              >
                {error || status}
              </p>
            )}

            <p className="hf-hint">
              Markup is parsed by your browser, so the parser may repair or normalise malformed
              source. The preview uses a sandboxed frame.
            </p>
          </section>
        </div>

        {/* ---------------- options ---------------- */}
        <section className="hf-card">
          <div className="hf-card-head">
            <h3 className="hf-card-title">Formatting options</h3>
            <button type="button" className="hf-mini" onClick={() => setShowOptions((value) => !value)}>
              {showOptions ? "Hide" : "Show"}
            </button>
          </div>

          {showOptions && (
            <>
              <div className="hf-opts">
                <div className="hf-field">
                  <span className="hf-label">Indentation</span>
                  <div className="hf-seg hf-seg--sm" role="group" aria-label="Indent size">
                    {[2, 4, 8].map((size) => (
                      <button
                        key={size}
                        type="button"
                        data-active={!opts.useTabs && opts.indentSize === size}
                        onClick={() => setOpts((o) => ({ ...o, indentSize: size, useTabs: false }))}
                      >
                        {size}
                      </button>
                    ))}
                    <button
                      type="button"
                      data-active={opts.useTabs}
                      onClick={() => setOpts((o) => ({ ...o, useTabs: true }))}
                    >
                      Tab
                    </button>
                  </div>
                </div>

                <div className="hf-field">
                  <span className="hf-label">Attribute quotes</span>
                  <div className="hf-seg hf-seg--sm" role="group" aria-label="Attribute quote style">
                    <button
                      type="button"
                      data-active={opts.quote === '"'}
                      onClick={() => setOpts((o) => ({ ...o, quote: '"' }))}
                    >
                      Double &quot;
                    </button>
                    <button
                      type="button"
                      data-active={opts.quote === "'"}
                      onClick={() => setOpts((o) => ({ ...o, quote: "'" }))}
                    >
                      Single &apos;
                    </button>
                  </div>
                </div>

                <div className="hf-field">
                  <span className="hf-label">Wrap width</span>
                  <div className="hf-inline">
                    <input
                      className="hf-input"
                      type="number"
                      min={40}
                      max={400}
                      value={opts.wrapWidth}
                      disabled={!opts.wrapAttributes}
                      onChange={(event) =>
                        setOpts((o) => ({
                          ...o,
                          wrapWidth: clamp(Number(event.target.value) || 90, 40, 400),
                        }))
                      }
                    />
                    <span className="hf-label">chars</span>
                  </div>
                </div>
              </div>

              <div className="hf-toggles">
                <Toggle
                  label="Escape text-node characters"
                  checked={opts.escapeText}
                  onChange={(value) => setOpts((o) => ({ ...o, escapeText: value }))}
                />
                <Toggle
                  label="Escape attribute values"
                  checked={opts.escapeAttributes}
                  onChange={(value) => setOpts((o) => ({ ...o, escapeAttributes: value }))}
                />
                <Toggle
                  label="Wrap long attribute lists"
                  checked={opts.wrapAttributes}
                  onChange={(value) => setOpts((o) => ({ ...o, wrapAttributes: value }))}
                />
                <Toggle
                  label="Self-close void elements"
                  checked={opts.selfClosingVoid}
                  onChange={(value) => setOpts((o) => ({ ...o, selfClosingVoid: value }))}
                />
                <Toggle
                  label="Sort attributes alphabetically"
                  checked={opts.sortAttributes}
                  onChange={(value) => setOpts((o) => ({ ...o, sortAttributes: value }))}
                />
                <Toggle
                  label="Remove comments"
                  checked={opts.removeComments}
                  onChange={(value) => setOpts((o) => ({ ...o, removeComments: value }))}
                />
                <Toggle label="Auto-run while typing" checked={auto} onChange={setAuto} />
                <Toggle label="Soft-wrap editors" checked={wrap} onChange={setWrap} />
              </div>

              <p className="hf-hint">
                Keep escaping enabled for well-formed output. This is a formatter — it is{" "}
                <strong>not</strong> an HTML sanitizer, so never use it as a security boundary.
                Press <span className="hf-kbd">Ctrl</span> + <span className="hf-kbd">Enter</span>{" "}
                to run on demand.
              </p>
            </>
          )}
        </section>
      </div>
    </ToolShell>
  );
}