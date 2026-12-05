"use client";

import { useState } from "react";
import ToolShell from "../ToolShell";

function decode(value: string, safe: boolean) {
  let normalized = value.replace(/\s+/g, "");
  if (safe) normalized = normalized.replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(normalized) || (normalized.includes("=") && normalized.indexOf("=") < normalized.length - 2)) throw new Error("Enter valid Base64 text.");
  const suppliedPadding = normalized.match(/=+$/)?.[0].length ?? 0;
  if (suppliedPadding && normalized.length % 4 !== 0) throw new Error("Padded Base64 input must have a length divisible by four.");
  const unpadded = normalized.replace(/=+$/, "");
  const expectedPadding = (4 - (unpadded.length % 4)) % 4;
  if (suppliedPadding && suppliedPadding !== expectedPadding) throw new Error("The Base64 padding does not match the encoded data.");
  normalized = unpadded;
  if (normalized.length % 4 === 1) throw new Error("The Base64 input has an invalid length.");
  normalized += "=".repeat((4 - normalized.length % 4) % 4);
  let binary: string;
  try { binary = atob(normalized); } catch { throw new Error("The input is not valid Base64."); }
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  try { return { bytes, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), isText: true }; }
  catch { return { bytes, text: "", isText: false }; }
}
export default function Base64Decoder() {
  const [input, setInput] = useState(""); const [output, setOutput] = useState(""); const [bytes, setBytes] = useState<Uint8Array | null>(null); const [urlSafe, setUrlSafe] = useState(false); const [error, setError] = useState(""); const [status, setStatus] = useState("");
  const process = () => { setError(""); setStatus(""); try { if (!input.trim()) throw new Error("Paste Base64 text to decode."); const result = decode(input, urlSafe); setBytes(result.bytes); setOutput(result.text); setStatus(result.isText ? `Decoded ${result.bytes.length.toLocaleString()} UTF-8 byte${result.bytes.length === 1 ? "" : "s"} locally.` : `Decoded ${result.bytes.length.toLocaleString()} binary bytes. The data is not valid UTF-8 text; download it to preserve the original bytes.`); } catch (e) { setOutput(""); setBytes(null); setError(e instanceof Error ? e.message : "The input could not be decoded."); } };
  const copy = async () => { try { await navigator.clipboard.writeText(output); setStatus("Copied to clipboard."); setError(""); } catch { setError("Clipboard access is unavailable in this browser."); } };
  const download = () => { if (!bytes) return; const blobBytes = new Uint8Array(bytes.byteLength); blobBytes.set(bytes); const url = URL.createObjectURL(new Blob([blobBytes.buffer], { type: output ? "text/plain;charset=utf-8" : "application/octet-stream" })); const a = document.createElement("a"); a.href = url; a.download = output ? "decoded.txt" : "decoded.bin"; a.click(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); };
  return <ToolShell title="Base64 Decoder" wide onReset={() => { setInput(""); setOutput(""); setBytes(null); setUrlSafe(false); setError(""); setStatus(""); }}><div className="suite-workspace"><div className="suite-workspace-intro"><div><span className="suite-eyebrow">BASE64 DECODER · PRIVATE BY DESIGN</span><p>Decode standard or URL-safe Base64 into readable UTF-8 text or download the exact decoded bytes.</p></div><span className="suite-local-badge">Runs locally</span></div><div className="suite-grid"><section className="suite-card"><h3>Base64 source</h3><label className="suite-field"><span>Base64 text</span><textarea className="tool-input suite-code-input" rows={12} value={input} onChange={(e) => setInput(e.target.value)} placeholder="SGVsbG8gV29ybGQh" /></label><label className="suite-check"><input type="checkbox" checked={urlSafe} onChange={(e) => setUrlSafe(e.target.checked)} /> Use URL-safe Base64 variant</label><p className="suite-muted">Whitespace is ignored. URL-safe mode accepts - and _; malformed padding is reported.</p><button className="btn" type="button" onClick={process}>Decode Base64</button></section><section className="suite-card"><h3>Decoded result</h3><textarea className="tool-input suite-code-input" rows={12} readOnly value={output} placeholder="Decoded UTF-8 text appears here. Binary results can be downloaded."/><div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={!bytes || !output} onClick={() => void copy()}>Copy text</button><button className="tool-secondary-button" type="button" disabled={!bytes} onClick={download}>Download bytes</button></div>{(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}<p className="suite-muted">Valid UTF-8 is shown as text. Non-text bytes are preserved in a .bin download; processing stays in this browser.</p></section></div></div></ToolShell>;
}
