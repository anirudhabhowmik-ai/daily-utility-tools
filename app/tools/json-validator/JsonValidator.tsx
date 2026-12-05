"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

function validate(value: unknown, schema: unknown, path = "$"): string[] {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) throw new Error("The schema must be a JSON object.");
  const rule = schema as Record<string, unknown>, errors: string[] = [];
  if (Array.isArray(rule.items)) throw new Error(`${path}: tuple-style "items" schemas are not supported.`);
  const actual = value === null ? "null" : Array.isArray(value) ? "array" : typeof value === "number" && Number.isInteger(value) ? "integer" : typeof value;
  if (typeof rule.type === "string" && !(rule.type === actual || rule.type === "number" && ["number", "integer"].includes(actual))) { errors.push(`${path}: expected ${rule.type}, received ${actual}.`); return errors; }
  if (Array.isArray(rule.enum) && !rule.enum.some((candidate) => JSON.stringify(candidate) === JSON.stringify(value))) errors.push(`${path}: value is not one of the allowed enum options.`);
  if (typeof value === "string") {
    const length = Array.from(value).length;
    if (typeof rule.minLength === "number" && length < rule.minLength) errors.push(`${path}: must contain at least ${rule.minLength} characters.`);
    if (typeof rule.maxLength === "number" && length > rule.maxLength) errors.push(`${path}: must contain no more than ${rule.maxLength} characters.`);
    if (typeof rule.pattern === "string") try { if (!new RegExp(rule.pattern).test(value)) errors.push(`${path}: does not match the required pattern.`); } catch { errors.push(`${path}: schema pattern is an invalid regular expression.`); }
  }
  if (typeof value === "number") {
    if (typeof rule.minimum === "number" && value < rule.minimum) errors.push(`${path}: must be at least ${rule.minimum}.`);
    if (typeof rule.maximum === "number" && value > rule.maximum) errors.push(`${path}: must be no greater than ${rule.maximum}.`);
  }
  if (Array.isArray(value)) {
    if (typeof rule.minItems === "number" && value.length < rule.minItems) errors.push(`${path}: must contain at least ${rule.minItems} items.`);
    if (typeof rule.maxItems === "number" && value.length > rule.maxItems) errors.push(`${path}: must contain no more than ${rule.maxItems} items.`);
    if (rule.items && typeof rule.items === "object") value.forEach((item, i) => errors.push(...validate(item, rule.items, `${path}[${i}]`)));
  }
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const object = value as Record<string, unknown>;
    if (Array.isArray(rule.required)) for (const key of rule.required) if (typeof key === "string" && !Object.prototype.hasOwnProperty.call(object, key)) errors.push(`${path}: required property "${key}" is missing.`);
    if (rule.properties && typeof rule.properties === "object" && !Array.isArray(rule.properties)) for (const [key, child] of Object.entries(rule.properties as Record<string, unknown>)) if (Object.prototype.hasOwnProperty.call(object, key)) errors.push(...validate(object[key], child, propertyPath(path, key)));
  }
  return errors;
}
function propertyPath(path: string, key: string) {
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
}
const supportedSchemaKeywords = new Set(["type", "enum", "minLength", "maxLength", "pattern", "minimum", "maximum", "minItems", "maxItems", "items", "required", "properties"]);
const annotationKeywords = new Set(["$schema", "$id", "title", "description", "default", "examples"]);
function unsupportedKeywords(schema: unknown, path = "$"): string[] {
  if (!schema || typeof schema !== "object" || Array.isArray(schema)) return [];
  const rule = schema as Record<string, unknown>, warnings: string[] = [];
  for (const key of Object.keys(rule)) {
    if (!supportedSchemaKeywords.has(key) && !annotationKeywords.has(key)) warnings.push(`${path}: "${key}" is not evaluated.`);
  }
  if (Array.isArray(rule.type)) warnings.push(`${path}: union-type arrays are not supported.`);
  if (rule.properties && typeof rule.properties === "object" && !Array.isArray(rule.properties)) {
    for (const [key, child] of Object.entries(rule.properties as Record<string, unknown>)) warnings.push(...unsupportedKeywords(child, propertyPath(`${path}.properties`, key)));
  }
  if (rule.items && typeof rule.items === "object" && !Array.isArray(rule.items)) warnings.push(...unsupportedKeywords(rule.items, `${path}.items`));
  return warnings;
}
function parseErrorMessage(error: unknown, source: string) {
  const message = error instanceof Error ? error.message : "Invalid JSON.";
  const position = /position\s+(\d+)/i.exec(message);
  if (!position) return message;
  const offset = Number(position[1]), before = source.slice(0, offset);
  return `${message} (line ${before.split("\n").length}, column ${offset - before.lastIndexOf("\n")}).`;
}
export default function JsonValidator() {
  const [input, setInput] = useState(""); const [schema, setSchema] = useState(""); const [output, setOutput] = useState(""); const [error, setError] = useState(""); const [status, setStatus] = useState("");
  const process = () => { setError(""); setStatus(""); let source = input; try { const data: unknown = JSON.parse(input); if (!schema.trim()) setOutput("Valid JSON syntax."); else { source = schema; const rules: unknown = JSON.parse(schema); const issues = validate(data, rules); const warnings = unsupportedKeywords(rules); setOutput(`${issues.length ? `JSON is syntactically valid but does not match the supported schema constraints:\n\n${issues.map((issue) => `• ${issue}`).join("\n")}` : "Valid JSON. It matches the supported schema constraints."}${warnings.length ? `\n\nSchema subset warnings — not evaluated:\n${warnings.map((warning) => `• ${warning}`).join("\n")}` : ""}`); } setStatus("Validation completed locally."); } catch (e) { setOutput(""); setError(parseErrorMessage(e, source)); } };
  const copy = async () => { try { await navigator.clipboard.writeText(output); setStatus("Result copied to clipboard."); setError(""); } catch { setError("Clipboard access is unavailable in this browser."); } };
  const download = () => { const url = URL.createObjectURL(new Blob([output], { type: "text/plain;charset=utf-8" })); const a = document.createElement("a"); a.href = url; a.download = "validation-result.txt"; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); };
  return <ToolShell title="JSON Validator" wide onReset={() => { setInput(""); setSchema(""); setOutput(""); setError(""); setStatus(""); }}><div className="suite-workspace"><div className="suite-workspace-intro"><div><span className="suite-eyebrow">JSON VALIDATOR · PRIVATE BY DESIGN</span><p>Check JSON syntax and optionally validate common types, required properties, length, range, enum, pattern, and array constraints.</p></div><span className="suite-local-badge">Runs locally</span></div><div className="suite-grid"><section className="suite-card"><h3>JSON data</h3><label className="suite-field"><span>JSON source</span><textarea className="tool-input suite-code-input" rows={10} value={input} onChange={(e) => setInput(e.target.value)} placeholder={'{"id":"abc","active":true}'} /></label><label className="suite-field"><span>JSON Schema subset (optional)</span><textarea className="tool-input suite-code-input" rows={7} value={schema} onChange={(e) => setSchema(e.target.value)} placeholder={'{"type":"object","required":["id"],"properties":{"id":{"type":"string"}}}'} /></label><p className="suite-muted">Supported checks are listed in the page guidance. Unsupported keywords are reported as warnings and are not enforced.</p><button className="btn" type="button" onClick={process}>Validate JSON</button></section><section className="suite-card"><h3>Validation result</h3><textarea className="tool-input suite-code-input" rows={14} readOnly value={output} placeholder="Validation status, schema paths, and subset warnings appear here."/><div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!output} onClick={() => void copy()}>Copy result</button><button className="tool-secondary-button" type="button" disabled={!output} onClick={download}>Download</button></div>{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}<p className="suite-muted">JSON syntax errors include line and column when the browser reports an input offset. The subset checker is not a full JSON Schema implementation.</p></section></div></div></ToolShell>;
}
