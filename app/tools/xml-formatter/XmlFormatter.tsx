"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

function escapeXml(value: string) { return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&apos;" })[c] ?? c); }
function formatXml(source: string, size: number, compact: boolean) {
  const doc = new DOMParser().parseFromString(source, "application/xml");
  if (doc.documentElement?.localName === "parsererror") throw new Error(doc.documentElement.textContent?.trim() || "Invalid XML document.");
  const declaration = /^\s*(<\?xml\s+[^?]*\?>)/i.exec(source)?.[1] ?? "";
  if (compact) return [declaration, new XMLSerializer().serializeToString(doc)].filter(Boolean).join("\n");
  const render = (node: Node, depth: number): string => {
    const pad = " ".repeat(depth * size);
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").trim();
    if (node.nodeType === Node.COMMENT_NODE) return `${pad}<!--${node.textContent ?? ""}-->`;
    if (node.nodeType === Node.CDATA_SECTION_NODE) return `${pad}<![CDATA[${node.textContent ?? ""}]]>`;
    if (node.nodeType === Node.PROCESSING_INSTRUCTION_NODE || node.nodeType === Node.DOCUMENT_TYPE_NODE) return `${pad}${new XMLSerializer().serializeToString(node)}`;
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const element = node as Element;
    const attrs = Array.from(element.attributes).map((a) => ` ${a.name}="${escapeXml(a.value)}"`).join("");
    const allChildren = Array.from(element.childNodes);
    const hasText = allChildren.some((child) => child.nodeType === Node.TEXT_NODE && (child.textContent ?? "").trim());
    const hasMarkup = allChildren.some((child) => child.nodeType !== Node.TEXT_NODE);
    if (hasText && hasMarkup) return `${pad}${new XMLSerializer().serializeToString(element)}`;
    if (allChildren.length && allChildren.every((child) => child.nodeType === Node.TEXT_NODE)) return `${pad}<${element.tagName}${attrs}>${escapeXml(allChildren.map((child) => child.textContent ?? "").join(""))}</${element.tagName}>`;
    const children = allChildren.filter((child) => child.nodeType !== Node.TEXT_NODE || (child.textContent ?? "").trim());
    if (!children.length) return `${pad}<${element.tagName}${attrs}/>`;
    return `${pad}<${element.tagName}${attrs}>\n${children.map((child) => render(child, depth + 1)).filter(Boolean).join("\n")}\n${pad}</${element.tagName}>`;
  };
  if (!doc.documentElement) throw new Error("XML document must have a single root element.");
  const body = Array.from(doc.childNodes).filter((node) => !(node.nodeType === Node.PROCESSING_INSTRUCTION_NODE && node.nodeName.toLowerCase() === "xml")).map((node) => render(node, 0)).filter(Boolean);
  return [declaration, ...body].filter(Boolean).join("\n");
}
export default function XmlFormatter() {
  const [input, setInput] = useState(""); const [output, setOutput] = useState(""); const [indent, setIndent] = useState(2); const [compact, setCompact] = useState(false); const [error, setError] = useState(""); const [status, setStatus] = useState("");
  const process = () => { setError(""); setStatus(""); try { if (!input.trim()) throw new Error("Paste XML to format."); setOutput(formatXml(input, indent, compact)); setStatus("XML validated and formatted locally."); } catch (e) { setOutput(""); setError(e instanceof Error ? e.message : "Could not format XML."); } };
  const copy = async () => { try { await navigator.clipboard.writeText(output); setStatus("Copied to clipboard."); } catch { setError("Clipboard access is unavailable in this browser."); } };
  const download = () => { const url = URL.createObjectURL(new Blob([output], { type: "application/xml" })); const a = document.createElement("a"); a.href = url; a.download = "formatted.xml"; a.click(); URL.revokeObjectURL(url); };
  return <ToolShell title="XML Formatter" wide onReset={() => { setInput(""); setOutput(""); setIndent(2); setCompact(false); setError(""); setStatus(""); }}><div className="suite-workspace"><div className="suite-workspace-intro"><div><span className="suite-eyebrow">XML WORKBENCH · PRIVATE BY DESIGN</span><p>Validate XML syntax, choose indentation, and preserve comments, document declarations, and mixed text content.</p></div><span className="suite-local-badge">Runs locally</span></div><div className="suite-grid"><section className="suite-card"><h3>XML source</h3><label className="suite-field"><span>Paste XML</span><textarea className="tool-input suite-code-input" rows={12} value={input} onChange={(e) => setInput(e.target.value)} placeholder={'<?xml version="1.0"?><root><item>value</item></root>'} /></label><label className="suite-field"><span>Indent size</span><select className="tool-input" value={indent} onChange={(e) => setIndent(Number(e.target.value))}>{[2, 4, 8].map((n) => <option key={n} value={n}>{n} spaces</option>)}</select></label><label className="suite-check"><input type="checkbox" checked={compact} onChange={(e) => setCompact(e.target.checked)} /> Compact XML</label><p className="suite-muted">Elements with mixed text and markup stay inline to preserve their text spacing. Compact mode uses the browser XML serializer.</p><button className="btn" type="button" onClick={process}>Format XML</button></section><section className="suite-card"><h3>Formatted XML</h3><textarea className="tool-input suite-code-input" rows={14} readOnly value={output} placeholder="Your formatted XML appears here."/><div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!output} onClick={() => void copy()}>Copy result</button><button className="tool-secondary-button" type="button" disabled={!output} onClick={download}>Download XML</button></div>{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}<p className="suite-muted">This uses the browser XML parser and serializer. It is not an XML Schema validator and may normalize serialization; no server upload occurs.</p></section></div></div></ToolShell>;
}
