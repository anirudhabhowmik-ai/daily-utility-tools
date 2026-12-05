"use client";

import { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

function supportedVideoType() {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") return "";
  return ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((type) => MediaRecorder.isTypeSupported(type)) ?? "";
}

type CaptureVideo = HTMLVideoElement & {
  captureStream: () => MediaStream;
  webkitCaptureStream?: () => MediaStream;
};

export default function VideoCompressor() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [scale, setScale] = useState(75);
  const [bitrate, setBitrate] = useState(3);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [resultUrl, setResultUrl] = useState("");
  const [resultType, setResultType] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const runId = useRef(0);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamsRef = useRef<MediaStream[]>([]);
  const frameRef = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    if (!resultUrl) return;
    return () => URL.revokeObjectURL(resultUrl);
  }, [resultUrl]);

  useEffect(() => () => {
    runId.current += 1;
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    streamsRef.current.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
    videoRef.current?.pause();
    videoRef.current?.removeAttribute("src");
    videoRef.current?.load();
  }, []);

  function reset() {
    runId.current += 1;
    if (fileInput.current) fileInput.current.value = "";
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    streamsRef.current.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
    streamsRef.current = [];
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    videoRef.current?.pause();
    videoRef.current?.removeAttribute("src");
    videoRef.current?.load();
    videoRef.current = null;
    setFile(null);
    setScale(75);
    setBitrate(3);
    setIncludeAudio(true);
    setBusy(false);
    setSeconds(0);
    setResultUrl("");
    setResultType("");
    setError("");
    setStatus("");
  }

  async function compress() {
    setError("");
    setStatus("");
    setResultUrl("");
    setSeconds(0);
    if (!file) {
      setError("Choose a video file first.");
      return;
    }
    if (file.size > 200 * 1024 * 1024) {
      setError("Choose a video smaller than 200 MB to limit local memory use.");
      return;
    }
    if (typeof MediaRecorder === "undefined" || typeof HTMLCanvasElement.prototype.captureStream !== "function") {
      setError("This browser does not support canvas capture and MediaRecorder, so it cannot compress video here.");
      return;
    }
    const mimeType = supportedVideoType();
    if (!mimeType) {
      setError("No compatible MP4 or WebM recording format is reported by this browser. No conversion was attempted.");
      return;
    }
    const currentRun = ++runId.current;
    setBusy(true);
    setStatus(`Preparing a browser-supported ${mimeType.includes("mp4") ? "MP4" : "WebM"} output…`);
    const inputUrl = URL.createObjectURL(file);
    const video = document.createElement("video") as CaptureVideo;
    video.preload = "auto";
    video.playsInline = true;
    video.src = inputUrl;
    videoRef.current = video;
    let sourceStream: MediaStream | null = null;
    let canvasStream: MediaStream | null = null;
    try {
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error("The browser could not decode this video. Check its codec and file format."));
      });
      if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error("The video duration could not be read.");
      if (video.duration > 300) throw new Error("This browser-based compressor is limited to clips up to 5 minutes.");
      const capture = typeof video.captureStream === "function"
        ? video.captureStream.bind(video)
        : video.webkitCaptureStream?.bind(video);
      if (!capture) throw new Error("This browser cannot capture the video's audio track. Try a browser with HTMLMediaElement.captureStream support.");
      const capturedVideoStream = capture();
      sourceStream = capturedVideoStream;
      const maxEdge = 1920;
      const resize = Math.min(scale / 100, maxEdge / Math.max(video.videoWidth, video.videoHeight), 1);
      const width = Math.max(2, Math.round(video.videoWidth * resize / 2) * 2);
      const height = Math.max(2, Math.round(video.videoHeight * resize / 2) * 2);
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("Canvas video encoding is unavailable.");
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      const capturedCanvasStream = canvas.captureStream(24);
      canvasStream = capturedCanvasStream;
      const audioTracks = includeAudio ? capturedVideoStream.getAudioTracks() : [];
      const audioUnavailable = includeAudio && audioTracks.length === 0;
      const stream = new MediaStream([...capturedCanvasStream.getVideoTracks(), ...audioTracks]);
      streamsRef.current = [stream, capturedVideoStream, capturedCanvasStream];
      const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bitrate * 1_000_000 });
      recorderRef.current = recorder;
      const chunks: Blob[] = [];
      const draw = () => {
        if (runId.current !== currentRun) return;
        if (video.readyState >= 2 && video.videoWidth) context.drawImage(video, 0, 0, width, height);
        frameRef.current = requestAnimationFrame(draw);
      };
      const blob = await new Promise<Blob>((resolve, reject) => {
        recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
        recorder.onerror = () => reject(new Error("The browser reported a recording error while encoding the video."));
        recorder.onstop = () => resolve(new Blob(chunks, { type: recorder.mimeType || mimeType }));
        video.onended = () => { if (recorder.state !== "inactive") recorder.stop(); };
        video.ontimeupdate = () => {
          setSeconds(Math.floor(video.currentTime));
          if (runId.current === currentRun) setStatus(`Compressing · ${video.currentTime.toFixed(1)} / ${video.duration.toFixed(1)} seconds · ${width} × ${height}px`);
        };
        draw();
        recorder.start(1000);
        void video.play().catch(() => reject(new Error("Video playback did not start. Check whether this browser supports the input codec.")));
      });
      if (runId.current !== currentRun) return;
      if (!blob.size) throw new Error("The browser produced an empty output file.");
      setResultType(blob.type || mimeType);
      setResultUrl(URL.createObjectURL(blob));
      setStatus(`${audioUnavailable ? "No audio track included · " : ""}Ready · ${blob.type || mimeType} · ${width} × ${height}px · ${(blob.size / 1024 / 1024).toFixed(1)} MB`);
    } catch (caught) {
      if (runId.current === currentRun) setError(caught instanceof Error ? caught.message : "Video compression failed.");
    } finally {
      if (runId.current === currentRun) setBusy(false);
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      video.pause();
      video.removeAttribute("src");
      video.load();
      [sourceStream, canvasStream, ...streamsRef.current].filter((stream): stream is MediaStream => Boolean(stream)).forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
      streamsRef.current = [];
      videoRef.current = null;
      recorderRef.current = null;
      URL.revokeObjectURL(inputUrl);
    }
  }

  const outExtension = resultType.includes("mp4") ? "mp4" : "webm";

  return (
    <ToolShell title="Video Compressor" wide onReset={reset}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro"><div><span className="suite-eyebrow">LOCAL VIDEO ENCODING</span><p>Resize and re-encode a short video in your browser when native capture and encoding features are available.</p></div><span className="suite-local-badge">File stays on device</span></div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>Source and output quality</h3>
            <label className="suite-field">Video file<input ref={fileInput} className="tool-input" type="file" accept="video/*,.mp4,.webm,.mov" disabled={busy} onChange={(event) => { setFile(event.currentTarget.files?.[0] ?? null); setError(""); setStatus(""); setResultUrl(""); }} /></label>
            {file && <p className="suite-muted">{file.name} · {(file.size / 1024 / 1024).toFixed(1)} MB</p>}
            <label className="suite-field">Output dimensions <b>{scale}% of source (max 1,920 px)</b><input type="range" min="40" max="100" step="5" value={scale} onChange={(event) => setScale(Number(event.target.value))} /></label>
            <label className="suite-field">Video bitrate <b>{bitrate} Mbps</b><input type="range" min="1" max="8" step="0.5" value={bitrate} onChange={(event) => setBitrate(Number(event.target.value))} /></label>
            <label className="suite-check"><input type="checkbox" checked={includeAudio} onChange={(event) => setIncludeAudio(event.target.checked)} /> Include audio when available</label>
            <p className="suite-muted">Output format: {supportedVideoType() || "No supported recorder format detected"}.</p>
            <button type="button" className="btn" disabled={!file || busy} onClick={() => void compress()}>{busy ? `Compressing · ${seconds}s` : "Compress video"}</button>
          </section>
          <section className="suite-card">
            <h3>Compressed output</h3>
            {resultUrl ? <video className="video-preview" src={resultUrl} controls playsInline /> : <p className="suite-muted">The encoded clip will appear here. Encoding takes place in real time, so a 1-minute clip can take about a minute.</p>}
            {resultUrl && <a className="btn" href={resultUrl} download={`compressed-video.${outExtension}`}>Download {outExtension.toUpperCase()}</a>}
            {(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
          </section>
        </div>
        <p className="suite-muted">Browser support is required for video decoding, canvas capture, HTML video capture (for audio) and MediaRecorder. The output is labeled from the actual MIME type selected; if your browser supports WebM only, the download is WebM, not MP4. Re-encoding can increase file size. Local processing limits: 200 MB source and 5 minutes.</p>
        <style jsx>{`.video-preview{display:block;width:100%;max-height:360px;margin-bottom:12px;border-radius:12px;background:#111}@media(max-width:700px){.suite-grid{grid-template-columns:1fr}}`}</style>
      </div>
    </ToolShell>
  );
}
