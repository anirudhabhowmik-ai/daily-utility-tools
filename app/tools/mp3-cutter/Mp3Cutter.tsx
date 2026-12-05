"use client";

import { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";
import { encodeMp3 } from "../audio-utils/encodeMp3";

export default function Mp3Cutter() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [duration, setDuration] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [bitrate, setBitrate] = useState(192);
  const [busy, setBusy] = useState(false);
  const [encoding, setEncoding] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [resultUrl, setResultUrl] = useState("");
  const contextRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const loadIdRef = useRef(0);
  const exportIdRef = useRef(0);

  useEffect(() => {
    if (!resultUrl) return;
    return () => URL.revokeObjectURL(resultUrl);
  }, [resultUrl]);

  useEffect(() => () => {
    loadIdRef.current += 1;
    exportIdRef.current += 1;
    try { sourceRef.current?.stop(); } catch { /* Playback may already have ended. */ }
    if (contextRef.current && contextRef.current.state !== "closed") void contextRef.current.close();
  }, []);

  function stopPreview() {
    try { sourceRef.current?.stop(); } catch { /* Playback already ended. */ }
    sourceRef.current = null;
  }

  function reset() {
    loadIdRef.current += 1;
    exportIdRef.current += 1;
    stopPreview();
    if (contextRef.current && contextRef.current.state !== "closed") void contextRef.current.close();
    contextRef.current = null;
    if (fileInput.current) fileInput.current.value = "";
    setFile(null);
    setAudioBuffer(null);
    setDuration(0);
    setStart(0);
    setEnd(0);
    setBusy(false);
    setEncoding(false);
    setError("");
    setStatus("");
    setResultUrl("");
  }

  async function loadFile(selected: File | undefined) {
    reset();
    if (!selected) return;
    if (!selected.type.includes("mpeg") && !selected.name.toLowerCase().endsWith(".mp3")) {
      setError("Choose an MP3 file.");
      return;
    }
    if (selected.size > 30 * 1024 * 1024) {
      setError("Choose an MP3 smaller than 30 MB to keep decoded audio memory manageable.");
      return;
    }

    setFile(selected);
    const loadId = ++loadIdRef.current;
    setBusy(true);
    setStatus("Decoding audio locally…");
    try {
      const AudioContextConstructor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextConstructor) throw new Error("Web Audio is not available in this browser.");
      const context = new AudioContextConstructor();
      contextRef.current = context;
      const buffer = await context.decodeAudioData(await selected.arrayBuffer());
      if (loadIdRef.current !== loadId) return;
      if (buffer.duration > 600) throw new Error("This cutter is limited to audio clips up to 10 minutes.");
      setAudioBuffer(buffer);
      setDuration(buffer.duration);
      setStart(0);
      setEnd(buffer.duration);
      setStatus(`Audio decoded · ${buffer.duration.toFixed(1)} seconds · ${buffer.sampleRate.toLocaleString()} Hz`);
    } catch (caught) {
      if (loadIdRef.current !== loadId) return;
      setAudioBuffer(null);
      setError(caught instanceof Error ? caught.message : "The browser could not decode this MP3.");
      if (contextRef.current && contextRef.current.state !== "closed") void contextRef.current.close();
      contextRef.current = null;
    } finally {
      if (loadIdRef.current === loadId) setBusy(false);
    }
  }

  async function playSelection() {
    if (!audioBuffer) return;
    stopPreview();
    const context = contextRef.current;
    if (!context) return;
    const source = context.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(context.destination);
    sourceRef.current = source;
    source.onended = () => { if (sourceRef.current === source) sourceRef.current = null; };
    try {
      await context.resume();
      source.start(0, start, Math.max(0.01, end - start));
    } catch {
      setError("Audio playback could not start in this browser.");
    }
  }

  async function exportClip() {
    if (!audioBuffer) return;
    setError("");
    setResultUrl("");
    setBusy(true);
    setEncoding(true);
    const exportId = ++exportIdRef.current;
    const selectedDuration = Math.max(0, end - start);
    setStatus("Encoding MP3 · 0%");
    try {
      const result = await encodeMp3(audioBuffer, start, end, bitrate, (progress) => {
        if (exportIdRef.current === exportId) setStatus(`Encoding MP3 · ${progress}%`);
      }, () => exportIdRef.current !== exportId);
      if (exportIdRef.current !== exportId) return;
      setResultUrl(URL.createObjectURL(result));
      setStatus(`MP3 ready · ${selectedDuration.toFixed(2)} seconds · ${bitrate} kbps`);
    } catch (caught) {
      if (exportIdRef.current === exportId) setError(caught instanceof Error ? caught.message : "The selection could not be exported as MP3.");
    } finally {
      if (exportIdRef.current === exportId) {
        setBusy(false);
        setEncoding(false);
      }
    }
  }

  function cancelExport() {
    exportIdRef.current += 1;
    setBusy(false);
    setEncoding(false);
    setStatus("MP3 encoding canceled.");
  }

  const selectedDuration = Math.max(0, end - start);

  return (
    <ToolShell title="MP3 Cutter" wide onReset={reset}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro"><div><span className="suite-eyebrow">LOCAL AUDIO EDITOR</span><p>Choose a start and end time, preview the segment, and export a compressed MP3 clip.</p></div><span className="suite-local-badge">File stays on device</span></div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>1 · Load an MP3</h3>
            <label className="suite-field">MP3 audio file<input ref={fileInput} className="tool-input" type="file" accept="audio/mpeg,.mp3" disabled={busy} onChange={(event) => void loadFile(event.currentTarget.files?.[0])} /></label>
            <p className="suite-muted">{file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : "MP3 only · up to 30 MB and 10 minutes"}</p>
            {busy && <p className="suite-message" role="status">{encoding ? status : "Decoding audio…"}</p>}
            {audioBuffer && <>
              <label className="suite-field">Start · {start.toFixed(2)} sec<input type="range" min="0" max={duration} step="0.01" disabled={busy} value={Math.min(start, Math.max(0, end - 0.01))} onChange={(event) => { setStart(Math.min(Number(event.target.value), Math.max(0, end - 0.01))); setResultUrl(""); }} /></label>
              <label className="suite-field">End · {end.toFixed(2)} sec<input type="range" min="0" max={duration} step="0.01" disabled={busy} value={Math.max(end, start + 0.01)} onChange={(event) => { setEnd(Math.max(Number(event.target.value), start + 0.01)); setResultUrl(""); }} /></label>
              <p className="suite-muted">Selection length: {selectedDuration.toFixed(2)} seconds</p>
              <label className="suite-field">MP3 quality · {bitrate} kbps<select className="tool-input" value={bitrate} disabled={busy} onChange={(event) => setBitrate(Number(event.target.value))}><option value={128}>128 kbps · smaller file</option><option value={192}>192 kbps · balanced</option><option value={256}>256 kbps · high quality</option><option value={320}>320 kbps · largest file</option></select></label>
              <div className="suite-actions"><button type="button" className="tool-secondary-button" disabled={busy} onClick={() => void playSelection()}>Preview selection</button><button type="button" className="tool-secondary-button" disabled={busy} onClick={stopPreview}>Stop preview</button></div>
              <button type="button" className="btn" disabled={busy} onClick={() => void exportClip()}>{encoding ? "Encoding MP3…" : "Export selected MP3"}</button>
              {encoding && <button type="button" className="tool-secondary-button" onClick={cancelExport}>Cancel encoding</button>}
            </>}
          </section>
          <section className="suite-card">
            <h3>2 · Review export</h3>
            {resultUrl ? <audio className="audio-player" src={resultUrl} controls /> : <p className="suite-muted">Your MP3 clip will be available here after export.</p>}
            {resultUrl && <a className="btn" href={resultUrl} download="cut-audio.mp3">Download MP3 clip</a>}
            {(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
          </section>
        </div>
        <p className="suite-muted">The first export loads the MP3 encoder from jsDelivr. Your source audio is decoded and trimmed locally in your browser and is not uploaded.</p>
        <style jsx>{`.audio-player{display:block;width:100%;margin:12px 0}@media(max-width:700px){.suite-grid{grid-template-columns:1fr}}`}</style>
      </div>
    </ToolShell>
  );
}
