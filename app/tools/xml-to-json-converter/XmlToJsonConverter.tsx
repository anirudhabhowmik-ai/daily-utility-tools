"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

function elementValue(element: Element, includeAttributes: boolean): unknown {
  const children = Array.from(element.children);
  const text = Array.from(element.childNodes)
    .filter((node) => node.nodeType === Node.TEXT_NODE || node.nodeType === Node.CDATA_SECTION_NODE)
    .map((node) => node.textContent ?? "")
    .join("")
    .trim();
  const attributes = includeAttributes ? Array.from(element.attributes) : [];

  if (!children.length && !attributes.length) return text;

  const result: Record<string, unknown> = {};
  for (const attribute of attributes) result[`@${attribute.name}`] = attribute.value;
  for (const child of children) {
    const value = elementValue(child, includeAttributes);
    if (Object.prototype.hasOwnProperty.call(result, child.tagName)) {
      const current = result[child.tagName];
      result[child.tagName] = Array.isArray(current) ? [...current, value] : [current, value];
    } else {
      result[child.tagName] = value;
    }
  }
  if (text) result["#text"] = text;
  return result;
}

export default function XmlToJsonConverter() {
  const [xml, setXml] = useState("");
  const [includeAttributes, setIncludeAttributes] = useState(true);
  const [output, setOutput] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  function convert() {
    setError("");
    setStatus("");
    try {
      if (!xml.trim()) throw new Error("Paste XML to convert.");
      if (/<!DOCTYPE/i.test(xml)) throw new Error("Document type declarations are not supported. Remove the DOCTYPE and try again.");
      const document = new DOMParser().parseFromString(xml, "application/xml");
      const parseError = document.querySelector("parsererror");
      if (parseError || !document.documentElement) throw new Error("The XML is not well-formed. Check tag names, nesting, and closing tags.");
      const json = { [document.documentElement.tagName]: elementValue(document.documentElement, includeAttributes) };
      setOutput(JSON.stringify(json, null, 2));
      setStatus(`Converted the <${document.documentElement.tagName}> root element.`);
    } catch (caught) {
      setOutput("");
      setError(caught instanceof Error ? caught.message : "The XML could not be converted.");
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(output);
      setStatus("Copied JSON to the clipboard.");
      setError("");
    } catch {
      setError("Clipboard access is unavailable in this browser.");
    }
  }

  return (
    <ToolShell title="XML to JSON Converter" wide onReset={() => { setXml(""); setOutput(""); setError(""); setStatus(""); setIncludeAttributes(true); }}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro"><div><span className="suite-eyebrow">XML CONVERTER · PRIVATE BY DESIGN</span><p>Turn well-formed XML into readable JSON with repeated elements, attributes, and text represented consistently.</p></div><span className="suite-local-badge">Runs locally</span></div>
        <div className="suite-grid">
          <section className="suite-card"><h3>XML input</h3><label className="suite-field"><span>Paste XML</span><textarea className="tool-input suite-code-input" rows={13} value={xml} onChange={(event) => { setXml(event.target.value); setError(""); setStatus(""); }} placeholder={'<book id="7"><title>Example</title><author>Ada</author></book>'} /></label><label className="suite-check"><input type="checkbox" checked={includeAttributes} onChange={(event) => setIncludeAttributes(event.target.checked)} /> Include XML attributes as @name fields</label><p className="suite-muted">Repeated sibling tags become JSON arrays. Text-only leaf elements remain strings.</p><button type="button" className="btn" onClick={convert}>Convert to JSON</button></section>
          <section className="suite-card"><h3>JSON output</h3><textarea className="tool-input suite-code-input" rows={13} readOnly value={output} placeholder="Formatted JSON will appear here."/><div className="suite-actions"><button type="button" className="tool-secondary-button" disabled={!output} onClick={() => void copy()}>Copy JSON</button><button type="button" className="tool-secondary-button" disabled={!output} onClick={() => { const url = URL.createObjectURL(new Blob([output], { type: "application/json;charset=utf-8" })); const anchor = document.createElement("a"); anchor.href = url; anchor.download = "converted.json"; anchor.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }}>Download JSON</button></div>{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}</section>
        </div>
      </div>
    </ToolShell>
  );
}
