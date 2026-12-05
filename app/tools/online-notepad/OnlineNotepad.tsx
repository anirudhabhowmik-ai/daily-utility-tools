"use client";

import { useEffect, useMemo, useState } from "react";
import ToolShell from "../ToolShell";

const STORAGE_KEY = "toolsab-online-notepad-v1";
export default function OnlineNotepad() {
  const [text, setText] = useState("");
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");
  const [storageAvailable, setStorageAvailable] = useState(true);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved !== null) setText(saved);
    } catch {
      setStorageAvailable(false);
      setMessage("Browser storage is unavailable. Your note will remain only until you leave this page.");
    } finally { setReady(true); }
  }, []);

  useEffect(() => {
    if (!ready || !storageAvailable) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, text);
      setMessage("Saved in this browser.");
    } catch {
      setStorageAvailable(false);
      setMessage("Could not save to browser storage. Download your note to keep a copy.");
    }
  }, [text, ready, storageAvailable]);

  const stats = useMemo(() => {
    const words = text.trim() ? text.trim().split(/\s+/u).length : 0;
    return { words, characters: text.length, lines: text ? text.split(/\r\n|\r|\n/).length : 0 };
  }, [text]);
  const reset = () => {
    setText("");
    setMessage("Note cleared.");
    try { window.localStorage.removeItem(STORAGE_KEY); }
    catch { setMessage("Note cleared from the editor, but browser storage could not be updated."); }
  };
  const copy = async () => {
    if (!text) { setMessage("There is no note to copy yet."); return; }
    try { await navigator.clipboard.writeText(text); setMessage("Note copied."); }
    catch { setMessage("Copy is unavailable in this browser."); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "my-notes.txt"; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage("Text file downloaded.");
  };
  return <ToolShell title="Online Notepad" onReset={reset} wide><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">ONLINE NOTEPAD · PRIVATE BY DESIGN</span><p>Draft plain-text notes in a clean browser editor. Notes auto-save to this browser when local storage is available.</p></div><span className="suite-local-badge">Stored in this browser</span></div>
    <section className="suite-card"><h3>Your note</h3>
      <label className="suite-field"><span>Note text</span><textarea className="tool-input suite-code-input" rows={18} value={text} onChange={(e) => setText(e.target.value)} placeholder="Start typing your note…" spellCheck autoCapitalize="sentences" /></label>
      <div className="suite-output-heading"><p className="suite-muted" aria-live="polite">{stats.words} words · {stats.characters} characters · {stats.lines} lines</p><div className="suite-actions"><button className="tool-secondary-button" type="button" onClick={() => void copy()} disabled={!text}>Copy note</button><button className="tool-secondary-button" type="button" onClick={download}>Download .txt</button></div></div>
      {message && <p className="suite-message" role="status">{message}</p>}
      <p className="suite-muted">This simple editor stores text on this device only. It is not encrypted, synced, or backed up. Avoid entering sensitive information on shared devices.</p>
    </section>
  </div></ToolShell>;
}
