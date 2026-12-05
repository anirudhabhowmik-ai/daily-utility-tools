"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

function escapeText(value: string) { return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[c] ?? c); }
const voidElements = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
function renderInline(node: Node, escapeTextNodes: boolean, escapeAttributes: boolean): string {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? "";
    return escapeTextNodes ? escapeText(text) : text;
  }
  if (node.nodeType === Node.COMMENT_NODE) return `<!--${node.textContent ?? ""}-->`;
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as Element, tag = element.tagName.toLowerCase();
  const attrs = Array.from(element.attributes).map((attribute) => ` ${attribute.name}="${escapeAttributes ? escapeText(attribute.value) : attribute.value}"`).join("");
  const opening = `<${tag}${attrs}>`;
  if (voidElements.has(tag)) return opening;
  if (["pre", "script", "style", "textarea"].includes(tag)) return `${opening}${element.textContent ?? ""}</${tag}>`;
  return `${opening}${Array.from(element.childNodes).map((child) => renderInline(child, escapeTextNodes, escapeAttributes)).join("")}</${tag}>`;
}
function formatElement(element: Element, depth: number, indentSize: number, escapeTextNodes: boolean, escapeAttributes: boolean): string {
  const pad = " ".repeat(depth * indentSize), tag = element.tagName.toLowerCase();
  const attrs = Array.from(element.attributes).map((a) => ` ${a.name}="${escapeAttributes ? escapeText(a.value) : a.value}"`).join("");
  const opening = `${pad}<${tag}${attrs}>`;
  if (voidElements.has(tag)) return opening;
  if (["pre", "script", "style", "textarea"].includes(tag)) return `${opening}${element.textContent ?? ""}</${tag}>`;
  const allChildren = Array.from(element.childNodes);
  if (allChildren.length && allChildren.every((node) => node.nodeType === Node.TEXT_NODE)) {
    const text = allChildren.map((node) => node.textContent ?? "").join("");
    return `${opening}${escapeTextNodes ? escapeText(text) : text}</${tag}>`;
  }
  const children = allChildren.filter((node) => node.nodeType !== Node.TEXT_NODE || (node.textContent ?? "").trim());
  if (!children.length) return `${opening}</${tag}>`;
  if (children.some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim())) {
    return `${pad}${children.map((node) => renderInline(node, escapeTextNodes, escapeAttributes)).join("")}`;
  }
  const body = children.map((node) => {
    if (node.nodeType === Node.ELEMENT_NODE) return formatElement(node as Element, depth + 1, indentSize, escapeTextNodes, escapeAttributes);
    if (node.nodeType === Node.COMMENT_NODE) return `${" ".repeat((depth + 1) * indentSize)}<!--${node.textContent ?? ""}-->`;
    const text = (node.textContent ?? "").trim();
    return text ? `${" ".repeat((depth + 1) * indentSize)}${escapeTextNodes ? escapeText(text) : text}` : "";
  }).filter(Boolean).join("\n");
  return `${opening}\n${body}\n${pad}</${tag}>`;
}
function formatHtml(source: string, indentSize: number, escapeTextNodes: boolean, escapeAttributes: boolean) {
  const parsed = new DOMParser().parseFromString(source, "text/html");
  const doctype = parsed.doctype ? source.match(/<!doctype\s+html[^>]*>/i)?.[0] ?? "<!doctype html>" : "";
  const body = Array.from(parsed.childNodes).filter((node) => node.nodeType === Node.ELEMENT_NODE || node.nodeType === Node.COMMENT_NODE).map((node) => node.nodeType === Node.ELEMENT_NODE ? formatElement(node as Element, 0, indentSize, escapeTextNodes, escapeAttributes) : `<!--${node.textContent ?? ""}-->`);
  return [doctype, ...body].filter(Boolean).join("\n");
}
export default function HtmlFormatter() {
  const [input, setInput] = useState(""); const [output, setOutput] = useState(""); const [indent, setIndent] = useState(2); const [escapeTextNodes, setEscapeTextNodes] = useState(true); const [escapeAttributes, setEscapeAttributes] = useState(true); const [error, setError] = useState(""); const [status, setStatus] = useState("");
  const process = () => { setError(""); setStatus(""); try { if (!input.trim()) throw new Error("Paste HTML to format."); setOutput(formatHtml(input, indent, escapeTextNodes, escapeAttributes)); setStatus("HTML formatted using your browser's HTML parser; parser normalization may change malformed source."); } catch (e) { setOutput(""); setError(e instanceof Error ? e.message : "Could not format HTML."); } };
  const copy = async () => { try { await navigator.clipboard.writeText(output); setStatus("Copied to clipboard."); setError(""); } catch { setError("Clipboard access is unavailable in this browser."); } };
  const download = () => { const url = URL.createObjectURL(new Blob([output], { type: "text/html" })); const a = document.createElement("a"); a.href = url; a.download = "formatted.html"; a.click(); URL.revokeObjectURL(url); };
  return <ToolShell title="HTML Formatter" wide onReset={() => { setInput(""); setOutput(""); setIndent(2); setEscapeTextNodes(true); setEscapeAttributes(true); setError(""); setStatus(""); }}><div className="suite-workspace"><div className="suite-workspace-intro"><div><span className="suite-eyebrow">HTML FORMATTER · PRIVATE BY DESIGN</span><p>Format HTML with adjustable indentation, preserved comments, and explicit text and attribute escaping options.</p></div><span className="suite-local-badge">Runs locally</span></div><div className="suite-grid"><section className="suite-card"><h3>HTML source</h3><label className="suite-field"><span>Paste HTML markup</span><textarea className="tool-input suite-code-input" rows={12} value={input} onChange={(e) => setInput(e.target.value)} placeholder={"<main><h1>Hello</h1><p>World</p></main>"} /></label><label className="suite-field"><span>Indent size</span><select className="tool-input" value={indent} onChange={(e) => setIndent(Number(e.target.value))}><option value={2}>2 spaces</option><option value={4}>4 spaces</option><option value={8}>8 spaces</option></select></label><label className="suite-check"><input type="checkbox" checked={escapeTextNodes} onChange={(e) => setEscapeTextNodes(e.target.checked)} /> Escape text-node characters</label><label className="suite-check"><input type="checkbox" checked={escapeAttributes} onChange={(e) => setEscapeAttributes(e.target.checked)} /> Escape attribute values</label><p className="suite-muted">Keep both escaping options enabled for well-formed output. This is formatting, not HTML sanitization.</p><button className="btn" type="button" onClick={process}>Format HTML</button></section><section className="suite-card"><h3>Formatted HTML</h3><textarea className="tool-input suite-code-input" rows={14} readOnly value={output} placeholder="Formatted HTML appears here."/><div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!output} onClick={() => void copy()}>Copy result</button><button className="tool-secondary-button" type="button" disabled={!output} onClick={download}>Download HTML</button></div>{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}<p className="suite-muted">The browser parser may insert, repair, or normalize markup. Comments are retained where the parser preserves them; processing is local.</p></section></div></div></ToolShell>;
}
