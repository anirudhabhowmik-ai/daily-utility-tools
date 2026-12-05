"use client";

import { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

function chooseRecordingType(includeAudio: boolean) {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return "";
  const types = includeAudio
    ? ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
    : ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];
  return types.find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

export default function ScreenRecorder() {
  const [includeAudio, setIncludeAudio] = useState(true);
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [quality, setQuality] = useState<"standard" | "high">("high");
  const [seconds, setSeconds] = useState(0);
  const [resultUrl, setResultUrl] = useState("");
  const [resultType, setResultType] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const discardRef = useRef(false);
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (!resultUrl) return;
    return () => URL.revokeObjectURL(resultUrl);
  }, [resultUrl]);

  useEffect(() => () => {
    requestIdRef.current += 1;
    discardRef.current = true;
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  function reset() {
    requestIdRef.current += 1;
    discardRef.current = true;
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    recorderRef.current = null;
    if (timerRef.current !== null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    chunksRef.current = [];
    setRecording(false);
    setPaused(false);
    setRequesting(false);
    setQuality("high");
    setSeconds(0);
    setResultUrl("");
    setResultType("");
    setError("");
    setStatus("");
  }

  async function start() {
    const requestId = ++requestIdRef.current;
    discardRef.current = false;
    setError("");
    setStatus("");
    setResultUrl("");
    setSeconds(0);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError("Screen capture is not available in this browser. Use a current browser on a secure (HTTPS) page.");
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      setError("MediaRecorder is not available in this browser, so it cannot save a recording.");
      return;
    }
    const mimeType = chooseRecordingType(includeAudio);
    if (!mimeType) {
      setError("This browser does not report a supported WebM recording format. No recording was started.");
      return;
    }
    setRequesting(true);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: includeAudio });
    } catch (caught) {
      const name = caught instanceof DOMException ? caught.name : "";
      if (requestId === requestIdRef.current) {
        setRequesting(false);
        setError(name === "NotAllowedError" ? "Screen sharing was canceled or permission was denied." : "The browser could not start screen capture. Check screen-sharing permissions.");
      }
      return;
    }
    if (requestId === requestIdRef.current) setRequesting(false);
    if (requestId !== requestIdRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    if (!stream.getVideoTracks().length) {
      stream.getTracks().forEach((track) => track.stop());
      setError("The capture request did not return a video track.");
      return;
    }
    if (includeAudio && !stream.getAudioTracks().length) setStatus("The selected source did not provide system audio; this recording will be silent.");
    const audioUnavailable = includeAudio && !stream.getAudioTracks().length;
    streamRef.current = stream;
    chunksRef.current = [];
    try {
      const recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: quality === "high" ? 5_000_000 : 2_500_000,
        audioBitsPerSecond: 128_000,
      });
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onerror = () => {
        discardRef.current = true;
        setError("The browser reported a recording error. Try a shorter capture or a different browser.");
        setRecording(false);
        setPaused(false);
        stream.getTracks().forEach((track) => track.stop());
        if (timerRef.current !== null) window.clearInterval(timerRef.current);
        timerRef.current = null;
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || mimeType });
        if (!discardRef.current && blob.size) {
          setResultType(blob.type || mimeType);
          setResultUrl(URL.createObjectURL(blob));
          setStatus(`${audioUnavailable ? "No system audio captured · " : ""}Recording ready · ${blob.type || mimeType} · ${(blob.size / 1024 / 1024).toFixed(1)} MB`);
        } else if (!discardRef.current) {
          setError("No recording data was produced. Check that the selected screen or window was shared.");
        }
        chunksRef.current = [];
        stream.getTracks().forEach((track) => track.stop());
        if (streamRef.current === stream) streamRef.current = null;
        setRecording(false);
        setPaused(false);
        if (timerRef.current !== null) window.clearInterval(timerRef.current);
        timerRef.current = null;
      };
      stream.getVideoTracks()[0].addEventListener("ended", () => {
        if (recorder.state !== "inactive") recorder.stop();
      }, { once: true });
      recorder.start(1000);
      setRecording(true);
      setPaused(false);
      timerRef.current = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setError("The browser could not create a WebM recorder for this screen capture.");
    }
  }

  function stop() {
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
  }

  function togglePause() {
    const recorder = recorderRef.current;
    if (!recorder) return;
    try {
      if (recorder.state === "recording") {
        recorder.pause();
        setPaused(true);
        if (timerRef.current !== null) window.clearInterval(timerRef.current);
        timerRef.current = null;
        setStatus("Recording paused.");
      } else if (recorder.state === "paused") {
        recorder.resume();
        setPaused(false);
        timerRef.current = window.setInterval(() => setSeconds((value) => value + 1), 1000);
        setStatus("Recording resumed.");
      }
    } catch {
      setError("This browser could not pause or resume the recording.");
    }
  }

  return (
    <ToolShell title="Screen Recorder" wide onReset={reset}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro"><div><span className="suite-eyebrow">LOCAL SCREEN CAPTURE</span><p>Record a screen, application window or browser tab and save the exact format provided by your browser.</p></div><span className="suite-local-badge">Saved on your device</span></div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>Recording options</h3>
            <label className="suite-field"><span>Recording quality</span><select className="tool-input" value={quality} onChange={(event) => setQuality(event.target.value as "standard" | "high")} disabled={recording || requesting}><option value="standard">Standard · 2.5 Mbps</option><option value="high">High · 5 Mbps</option></select></label>
            <label className="suite-check"><input type="checkbox" checked={includeAudio} onChange={(event) => setIncludeAudio(event.target.checked)} disabled={recording || requesting} /> Request system audio when available</label>
            <p className="suite-muted">Your browser will ask you to choose which screen, window or tab to share. Audio availability depends on the source and browser.</p>
            {!recording ? <button className="btn" type="button" disabled={requesting} onClick={() => void start()}>{requesting ? "Waiting for screen permission…" : "Choose screen and record"}</button> : <div className="suite-actions"><button className="tool-secondary-button" type="button" onClick={togglePause}>{paused ? "Resume recording" : "Pause recording"}</button><button className="btn" type="button" onClick={stop}>Stop · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</button></div>}
            <p className="suite-muted" role="status">{recording ? `${paused ? "Paused" : "Recording"} · ${seconds} seconds · ${quality} quality` : "Capture is only active after you grant permission."}</p>
          </section>
          <section className="suite-card">
            <h3>Recording file</h3>
            {resultUrl ? <video className="recording-preview" src={resultUrl} controls playsInline /> : <p className="suite-muted">Your saved recording preview will appear here after you stop.</p>}
            {resultUrl && <a className="btn" href={resultUrl} download={`screen-recording.${resultType.includes("mp4") ? "mp4" : "webm"}`}>Download {resultType.includes("mp4") ? "MP4" : "WebM"} recording</a>}
            {(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
          </section>
        </div>
        <p className="suite-muted">Output format is selected from formats the browser reports as supported. This version does not re-encode or promise MP4; recordings are commonly WebM. Screen capture requires HTTPS or localhost and user permission. Keep the page open while recording. A long recording can use substantial device memory.</p>
        <style jsx>{`.recording-preview{display:block;width:100%;max-height:360px;margin-bottom:12px;border-radius:12px;background:#111}@media(max-width:700px){.suite-grid{grid-template-columns:1fr}}`}</style>
      </div>
    </ToolShell>
  );
}
