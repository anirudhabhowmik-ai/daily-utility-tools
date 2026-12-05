"use client";

import { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";
import { encodeMp3, loadMp3Encoder } from "../audio-utils/encodeMp3";

type AudioContextWindow = Window & { webkitAudioContext?: typeof AudioContext };

export default function Mp4ToMp3Converter() {
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [resultUrl, setResultUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [bitrate, setBitrate] = useState(192);
  const operationRef = useRef(0);
  const contextRef = useRef<AudioContext | null>(null);
  const cancelRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!resultUrl) return;
    return () => URL.revokeObjectURL(resultUrl);
  }, [resultUrl]);

  useEffect(() => () => {
    cancelRef.current?.();
    operationRef.current += 1;
    if (contextRef.current && contextRef.current.state !== "closed") void contextRef.current.close();
  }, []);

  function reset() {
    cancelRef.current?.();
    cancelRef.current = null;
    operationRef.current += 1;
    if (contextRef.current && contextRef.current.state !== "closed") void contextRef.current.close();
    contextRef.current = null;
    if (fileInput.current) fileInput.current.value = "";
    setFile(null);
    setResultUrl("");
    setBusy(false);
    setProgress("");
    setError("");
    setStatus("");
  }

  async function extractMp3() {
    setError("");
    setStatus("");
    setResultUrl("");
    if (!file) {
      setError("Choose an MP4 video first.");
      return;
    }
    if (file.type !== "video/mp4" && !file.name.toLowerCase().endsWith(".mp4")) {
      setError("Choose an MP4 file.");
      return;
    }
    if (file.size > 100 * 1024 * 1024) {
      setError("Choose an MP4 smaller than 100 MB to limit browser memory use.");
      return;
    }
    const audioWindow = window as AudioContextWindow;
    const AudioContextConstructor = window.AudioContext || audioWindow.webkitAudioContext;
    if (!AudioContextConstructor || typeof document.createElement("video").play !== "function") {
      setError("This browser cannot decode video audio with the required Web Audio APIs.");
      return;
    }
    const operationId = ++operationRef.current;
    setBusy(true);
    setProgress("Opening the local video and loading the MP3 encoder…");
    const inputUrl = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.preload = "auto";
    video.playsInline = true;
    video.src = inputUrl;
    let cancelled = false;
    let cancelReject: (reason: Error) => void = () => {};
    const cancellation = new Promise<never>((_, reject) => { cancelReject = reject; });
    let context: AudioContext | null = null;
    let source: MediaElementAudioSourceNode | null = null;
    let processor: ScriptProcessorNode | null = null;
    let mute: GainNode | null = null;
    const cancelOperation = () => {
      if (operationRef.current !== operationId) return;
      operationRef.current += 1;
      cancelled = true;
      video.pause();
      cancelReject(new Error("Conversion canceled."));
      if (contextRef.current && contextRef.current.state !== "closed") void contextRef.current.close();
      contextRef.current = null;
    };
    cancelRef.current = cancelOperation;
    try {
      await Promise.race([new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error("The browser could not decode this MP4. Check the codec or try another file."));
      }), cancellation]);
      if (operationRef.current !== operationId) return;
      if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error("The video duration could not be read.");
      if (video.duration > 180) throw new Error("This local MP3 converter is limited to videos up to 3 minutes.");
      context = new AudioContextConstructor();
      contextRef.current = context;
      await context.resume();
      source = context.createMediaElementSource(video);
      processor = context.createScriptProcessor(4096, 2, 2);
      const audioBuffer = context.createBuffer(2, Math.ceil(video.duration * context.sampleRate), context.sampleRate);
      const channelData = [audioBuffer.getChannelData(0), audioBuffer.getChannelData(1)];
      let frames = 0;
      let peakAmplitude = 0;
      processor.onaudioprocess = (event) => {
        const input = event.inputBuffer;
        if (!input.numberOfChannels) return;
        const length = Math.min(input.length, audioBuffer.length - frames);
        for (let channel = 0; channel < 2; channel += 1) {
          const samples = input.getChannelData(Math.min(channel, input.numberOfChannels - 1));
          channelData[channel].set(samples.subarray(0, length), frames);
          for (let index = 0; index < length; index += 1) peakAmplitude = Math.max(peakAmplitude, Math.abs(samples[index]));
        }
        frames += length;
        for (let channel = 0; channel < event.outputBuffer.numberOfChannels; channel += 1) {
          event.outputBuffer.getChannelData(channel).fill(0);
        }
        setProgress(`Extracting audio · ${Math.min(video.currentTime, video.duration).toFixed(1)} / ${video.duration.toFixed(1)} seconds`);
      };
      mute = context.createGain();
      mute.gain.value = 0;
      source.connect(processor);
      processor.connect(mute);
      mute.connect(context.destination);
      await Promise.race([loadMp3Encoder(), cancellation]);
      if (operationRef.current !== operationId) return;
      const finished = new Promise<void>((resolve, reject) => {
        video.onended = () => resolve();
        video.onerror = () => reject(new Error("Playback stopped because the MP4 could not be decoded."));
      });
      await Promise.race([video.play(), cancellation]);
      await Promise.race([finished, cancellation]);
      if (operationRef.current !== operationId) return;
      if (!frames) throw new Error("The browser produced no audio samples. The video may not contain a supported audio track.");
      if (peakAmplitude < 1e-8) throw new Error("The browser decoded no audible samples. This MP4 may have no supported audio track or may contain only silence.");
      setProgress("Encoding MP3 · 0%");
      const mp3 = await encodeMp3(audioBuffer, 0, frames / context.sampleRate, bitrate, (value) => {
        if (operationRef.current === operationId) setProgress(`Encoding MP3 · ${value}%`);
      }, () => operationRef.current !== operationId);
      if (operationRef.current !== operationId) return;
      setResultUrl(URL.createObjectURL(mp3));
      setStatus(`MP3 ready · stereo · ${bitrate} kbps · ${(mp3.size / 1024 / 1024).toFixed(1)} MB`);
    } catch (caught) {
      if (!cancelled && operationRef.current === operationId) setError(caught instanceof Error ? caught.message : "MP3 conversion failed.");
    } finally {
      if (cancelRef.current === cancelOperation) cancelRef.current = null;
      if (processor) {
        processor.onaudioprocess = null;
        try { processor.disconnect(); } catch { /* Already disconnected. */ }
      }
      if (source) {
        try { source.disconnect(); } catch { /* Already disconnected. */ }
      }
      if (mute) {
        try { mute.disconnect(); } catch { /* Already disconnected. */ }
      }
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (context && context.state !== "closed") await context.close();
      if (contextRef.current === context) contextRef.current = null;
      URL.revokeObjectURL(inputUrl);
      if (operationRef.current === operationId) {
        setBusy(false);
        setProgress("");
      }
    }
  }

  function cancel() {
    cancelRef.current?.();
    cancelRef.current = null;
    setBusy(false);
    setProgress("");
    setStatus("Conversion canceled.");
  }

  return (
    <ToolShell title="MP4 to MP3 Converter" wide onReset={reset}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro"><div><span className="suite-eyebrow">LOCAL VIDEO AUDIO CONVERSION</span><p>Extract audio from a short MP4 and encode it as a compressed MP3 file.</p></div><span className="suite-local-badge">Processed on this device</span></div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>Choose a video</h3>
            <label className="suite-field">MP4 video<input ref={fileInput} className="tool-input" type="file" accept="video/mp4,.mp4" disabled={busy} onChange={(event) => { setFile(event.currentTarget.files?.[0] ?? null); setError(""); setStatus(""); setResultUrl(""); }} /></label>
            <p className="suite-muted">{file ? `${file.name} · ${(file.size / 1024 / 1024).toFixed(1)} MB` : "MP4 only · up to 100 MB and 3 minutes"}</p>
            <label className="suite-field">MP3 quality · {bitrate} kbps<select className="tool-input" value={bitrate} disabled={busy} onChange={(event) => setBitrate(Number(event.target.value))}><option value={128}>128 kbps · smaller file</option><option value={192}>192 kbps · balanced</option><option value={256}>256 kbps · high quality</option><option value={320}>320 kbps · largest file</option></select></label>
            <button type="button" className="btn" disabled={busy || !file} onClick={() => void extractMp3()}>{busy ? "Converting…" : "Convert to MP3"}</button>
            {busy && <button type="button" className="tool-secondary-button" onClick={cancel}>Cancel</button>}
            {progress && <p className="suite-message" role="status">{progress}</p>}
          </section>
          <section className="suite-card">
            <h3>MP3 export</h3>
            {resultUrl ? <audio className="audio-player" src={resultUrl} controls /> : <p className="suite-muted">Your compressed MP3 will appear here after conversion.</p>}
            {resultUrl && <a className="btn" href={resultUrl} download="extracted-audio.mp3">Download MP3 audio</a>}
            {(error || status) && <p className={`suite-message${error ? " is-error" : ""}`} role={error ? "alert" : "status"}>{error || status}</p>}
          </section>
        </div>
        <p className="suite-muted">The first conversion loads the MP3 encoder from jsDelivr. The selected video is decoded and encoded locally in your browser and is not uploaded. The browser must support the codecs inside your MP4.</p>
        <style jsx>{`.audio-player{display:block;width:100%;margin:12px 0}@media(max-width:700px){.suite-grid{grid-template-columns:1fr}}`}</style>
      </div>
    </ToolShell>
  );
}
