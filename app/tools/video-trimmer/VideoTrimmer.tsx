"use client";

import { useEffect, useRef, useState } from "react";
// Type only: the library is loaded at runtime, so the bundler never compiles it
import type { FFmpeg } from "@ffmpeg/ffmpeg";
import { fetchFile, toBlobURL } from "@ffmpeg/util";

const MAX_SIZE = 250 * 1024 * 1024;
const MAX_CLIP = 30 * 60;
const MAX_GIF = 30;
const MIN_CLIP = 0.1;

const DEFAULTS = {
  format: "mp4", mode: "precise", quality: "23", height: "0",
  aspect: "0", rotate: "", speed: "1", mute: false,
};

const fmt = (s: number) => {
  const t = Math.round(Math.max(0, s || 0) * 10);
  const h = Math.floor(t / 36000);
  const m = Math.floor((t % 36000) / 600);
  const sec = ((t % 600) / 10).toFixed(1).padStart(4, "0");
  return `${h ? `${h}:` : ""}${String(m).padStart(2, "0")}:${sec}`;
};

const parseTime = (v: string) =>
  /^\d+(\.\d+)?(:\d+(\.\d+)?){0,2}$/.test(v.trim())
    ? v.trim().split(":").reduce((a, p) => a * 60 + Number(p), 0)
    : NaN;

const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;

const LIB = "https://unpkg.com/@ffmpeg/ffmpeg@0.12.10/dist/umd";
const CORE = "https://unpkg.com/@ffmpeg/core@0.12.6/dist/umd";

const loadScript = (src: string) =>
  new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () => {
      script.remove();
      reject(new Error("Could not download the video engine. Check your connection."));
    };
    document.head.appendChild(script);
  });

export default function VideoTrimmer() {
  const ffmpegRef = useRef<FFmpeg | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const cancelled = useRef(false);
  const stopAtEnd = useRef(false);
  const outLength = useRef(1);

  const [file, setFile] = useState<File | null>(null);
  const [src, setSrc] = useState("");
  const [duration, setDuration] = useState(0);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [now, setNow] = useState(0);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [opt, setOpt] = useState(DEFAULTS);
  const [loop, setLoop] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [drag, setDrag] = useState(false);
  const [out, setOut] = useState<{ url: string; name: string; size: number; type: string } | null>(null);

  const length = Math.max(0, end - start);
  const fast = opt.format === "mp4" && opt.mode === "fast";
  const tooLong = opt.format === "gif" ? length > MAX_GIF : length > MAX_CLIP + 0.01;
  const valid = duration > 0 && length >= MIN_CLIP - 0.001 && !tooLong;

  useEffect(() => () => { if (src) URL.revokeObjectURL(src); }, [src]);
  useEffect(() => () => { if (out) URL.revokeObjectURL(out.url); }, [out]);
  useEffect(() => () => ffmpegRef.current?.terminate(), []);
  useEffect(() => setOut(null), [start, end, opt]);

  // Filmstrip thumbnails
  useEffect(() => {
    setThumbs([]);
    if (!src || !duration) return;
    let stop = false;
    const v = document.createElement("video");
    const canvas = document.createElement("canvas");
    v.muted = true;
    v.preload = "auto";
    v.src = src;
    v.onloadeddata = async () => {
      canvas.width = 160;
      canvas.height = Math.round((160 * v.videoHeight) / v.videoWidth) || 90;
      const list: string[] = [];
      for (let i = 0; i < 10 && !stop; i++) {
        await new Promise((done) => {
          v.onseeked = done;
          v.currentTime = (duration * (i + 0.5)) / 10;
        });
        canvas.getContext("2d")?.drawImage(v, 0, 0, canvas.width, canvas.height);
        list.push(canvas.toDataURL("image/jpeg", 0.6));
        if (!stop) setThumbs([...list]);
      }
    };
    return () => { stop = true; v.removeAttribute("src"); v.load(); };
  }, [src, duration]);

  const reset = () => {
    setFile(null); setSrc(""); setDuration(0); setStart(0); setEnd(0); setNow(0);
    setOpt(DEFAULTS); setOut(null); setError(""); setStatus(""); setProgress(0);
    if (inputRef.current) inputRef.current.value = "";
  };

  const pick = (f?: File) => {
    if (!f || busy) return;
    if (!f.type.startsWith("video/") && !/\.(mp4|mov|webm|mkv|avi|m4v)$/i.test(f.name))
      return setError("Please choose a video file.");
    if (f.size > MAX_SIZE) return setError("This file is over the 250 MB limit.");
    reset();
    setFile(f);
    setSrc(URL.createObjectURL(f));
  };

  const seek = (t: number) => {
    const next = Math.min(duration, Math.max(0, t));
    if (videoRef.current) videoRef.current.currentTime = next;
    setNow(next);
  };

  const changeStart = (t: number) => {
    if (!Number.isFinite(t)) return;
    const next = Math.max(0, Math.min(t, end - MIN_CLIP));
    setStart(next);
    seek(next);
  };

  const changeEnd = (t: number) => {
    if (!Number.isFinite(t)) return;
    const next = Math.min(duration, Math.max(t, start + MIN_CLIP));
    setEnd(next);
    seek(next);
  };

  const playSelection = () => {
    const v = videoRef.current;
    if (!v) return;
    stopAtEnd.current = true;
    v.currentTime = start;
    v.play();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const v = videoRef.current;
      const el = e.target as HTMLElement;
      if (!v || busy || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/INPUT|SELECT|TEXTAREA|BUTTON|VIDEO/.test(el.tagName) || el.isContentEditable) return;
      const key = e.key.toLowerCase();
      if (key === "i") changeStart(v.currentTime);
      else if (key === "o") changeEnd(v.currentTime);
      else if (key === " ") v.paused ? v.play() : v.pause();
      else if (key === "arrowleft") seek(v.currentTime - (e.shiftKey ? 5 : 0.1));
      else if (key === "arrowright") seek(v.currentTime + (e.shiftKey ? 5 : 0.1));
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const loadEngine = async () => {
    if (ffmpegRef.current?.loaded) return ffmpegRef.current;
    setStatus("Loading the video engine (first time only)");

    const w = window as unknown as { FFmpegWASM?: { FFmpeg: new () => FFmpeg } };
    if (!w.FFmpegWASM) await loadScript(`${LIB}/ffmpeg.js`);

    const [workerURL, coreURL, wasmURL] = await Promise.all([
      toBlobURL(`${LIB}/814.ffmpeg.js`, "text/javascript"),
      toBlobURL(`${CORE}/ffmpeg-core.js`, "text/javascript"),
      toBlobURL(`${CORE}/ffmpeg-core.wasm`, "application/wasm"),
    ]);

    const ffmpeg = new w.FFmpegWASM!.FFmpeg();
    ffmpegRef.current = ffmpeg;

    // Browsers block workers from another domain, so start the downloaded copy.
    // The swap lasts only for the synchronous part of load().
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor() {
        super(workerURL);
      }
    };
    let loading: Promise<unknown>;
    try {
      loading = ffmpeg.load({ coreURL, wasmURL });
    } finally {
      window.Worker = NativeWorker;
    }
    await loading;

    ffmpeg.on("progress", ({ time }) =>
      setProgress(Math.min(99, Math.max(0, Math.round(time / 10000 / outLength.current))))
    );
    return ffmpeg;
  };

  const buildArgs = (input: string, output: string) => {
    const cut = ["-ss", start.toFixed(3), "-t", length.toFixed(3), "-i", input];
    if (fast)
      return [...cut, "-map", "0:v:0", ...(opt.mute ? ["-an"] : ["-map", "0:a?"]),
        "-c", "copy", "-avoid_negative_ts", "make_zero", output];
    if (opt.format === "mp3")
      return [...cut, "-vn", "-af", `atempo=${opt.speed}`, "-c:a", "libmp3lame", "-q:a", "2", output];

    const r = Number(opt.aspect);
    const vf = [
      opt.rotate,
      r ? `crop='min(iw,ih*${r})':'min(ih,iw/${r})'` : "",
      Number(opt.height) ? `scale=-2:'min(${opt.height},ih)'` : "",
      `setpts=PTS/${opt.speed}`,
    ].filter(Boolean);

    if (opt.format === "gif") {
      vf.push("fps=12", "scale='min(480,iw)':-2:flags=lanczos", "split[a][b];[a]palettegen[p];[b][p]paletteuse");
      return [...cut, "-vf", vf.join(","), "-an", "-loop", "0", output];
    }
    vf.push("scale=trunc(iw/2)*2:trunc(ih/2)*2");
    return [...cut, "-map", "0:v:0", "-vf", vf.join(","),
      ...(opt.mute ? ["-an"] : ["-map", "0:a?", "-af", `atempo=${opt.speed}`, "-c:a", "aac", "-b:a", "128k"]),
      "-c:v", "libx264", "-preset", "ultrafast", "-crf", opt.quality,
      "-pix_fmt", "yuv420p", "-movflags", "+faststart", output];
  };

  const exportClip = async () => {
    if (!file || !valid) return;
    videoRef.current?.pause();
    cancelled.current = false;
    setBusy(true); setError(""); setOut(null); setProgress(0);

    const ext = file.name.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "mp4";
    const outExt = fast ? (["mp4", "mov", "webm", "mkv"].includes(ext) ? ext : "mp4") : opt.format;
    const input = `input.${ext}`;
    const output = `output.${outExt}`;
    outLength.current = fast ? length : length / Number(opt.speed);

    try {
      const ffmpeg = await loadEngine();
      if (cancelled.current) return;
      setStatus("Reading your video");
      await ffmpeg.writeFile(input, await fetchFile(file));
      setStatus("Exporting your clip");
      if ((await ffmpeg.exec(buildArgs(input, output))) !== 0)
        throw new Error(
          opt.format === "mp3"
            ? "No audio could be extracted. Check that the video has sound."
            : fast
              ? "Fast cut failed for this file. Switch to Precise and try again."
              : "Export failed. Try a lower resolution or a shorter clip."
        );
      const data = await ffmpeg.readFile(output);
      if (typeof data === "string" || !data.byteLength) throw new Error("The export was empty. Try a longer selection.");

      const types: Record<string, string> = {
        mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
        mkv: "video/x-matroska", gif: "image/gif", mp3: "audio/mpeg",
      };
      const blob = new Blob([new Uint8Array(data).slice().buffer], { type: types[outExt] });
      setOut({
        url: URL.createObjectURL(blob),
        name: `${file.name.replace(/\.[^.]+$/, "")}-trimmed.${outExt}`,
        size: blob.size,
        type: blob.type,
      });
      setProgress(100);
    } catch (e) {
      console.error(e);
      if (!cancelled.current)
        setError(e instanceof Error ? e.message : "Export failed. Check your connection and try again.");
    } finally {
      for (const name of [input, output]) {
        try { await ffmpegRef.current?.deleteFile(name); } catch {}
      }
      setBusy(false);
      setStatus("");
    }
  };

  const cancel = () => {
    cancelled.current = true;
    ffmpegRef.current?.terminate();
    ffmpegRef.current = null;
    setBusy(false);
  };

  const select = (label: string, key: keyof typeof DEFAULTS, items: string[][], off = false) => (
    <label className="tm-field">
      <span>{label}</span>
      <select value={String(opt[key])} disabled={off} onChange={(e) => setOpt({ ...opt, [key]: e.target.value })}>
        {items.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
    </label>
  );

  const timeBox = (label: string, value: number, change: (t: number) => void, keyName: string) => (
    <div className="tm-field">
      <span>{label}</span>
      <div className="tm-row">
        <input
          key={value}
          aria-label={label}
          defaultValue={fmt(value)}
          onBlur={(e) => e.target.value !== fmt(value) && change(parseTime(e.target.value))}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        <button type="button" className="tm-btn" onClick={() => change(videoRef.current?.currentTime ?? 0)}>
          Set ({keyName})
        </button>
      </div>
    </div>
  );

  const pct = (t: number) => (duration ? (t / duration) * 100 : 0);
  const videoOff = opt.format === "mp3" || fast;

  return (
    <div
      className={`tm ${drag ? "tm-drag" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDrag(false)}
      onDrop={(e) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files[0]); }}
    >
      <header className="tm-head">
        <div>
          <h2>Video Trimmer</h2>
          <p>Cut, crop, resize and export as MP4, GIF or MP3, right in your browser.</p>
        </div>
        {file && (
          <div className="tm-row">
            <button type="button" className="tm-btn" disabled={busy} onClick={() => inputRef.current?.click()}>Change video</button>
            <button type="button" className="tm-btn" disabled={busy} onClick={reset}>Reset</button>
          </div>
        )}
      </header>

      <input ref={inputRef} type="file" accept="video/*,.mkv" hidden
        onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />

      {!file ? (
        <button type="button" className="tm-drop" onClick={() => inputRef.current?.click()}>
          <b>Drop your video here</b>
          <span>or click to browse. Up to 250 MB.</span>
          <em>Choose video</em>
        </button>
      ) : (
        <fieldset disabled={busy}>
          <video
            ref={videoRef}
            className="tm-video"
            src={src}
            controls
            playsInline
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (!Number.isFinite(d)) return setError("This video has no readable duration. Try an MP4 copy.");
              setDuration(d);
              setEnd(Math.min(d, MAX_CLIP));
            }}
            onError={() => setError("Your browser can't preview this format. MP4 and WebM work best.")}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              setNow(v.currentTime);
              if (stopAtEnd.current && v.currentTime >= end) {
                if (loop) v.currentTime = start;
                else { v.pause(); stopAtEnd.current = false; }
              }
            }}
            onPause={(e) => { if (!e.currentTarget.ended) stopAtEnd.current = false; }}
          />
          <p className="tm-meta">{file.name} ({mb(file.size)}{duration ? `, ${fmt(duration)}` : ""})</p>

          <div className="tm-timeline">
            <div className="tm-strip">{thumbs.map((t, i) => <img key={i} src={t} alt="" />)}</div>
            <div className="tm-shade" style={{ left: 0, width: `${pct(start)}%` }} />
            <div className="tm-shade" style={{ right: 0, width: `${100 - pct(end)}%` }} />
            <div className="tm-window" style={{ left: `${pct(start)}%`, width: `${pct(length)}%` }} />
            <div className="tm-head-line" style={{ left: `${pct(now)}%` }} />
            <input type="range" aria-label="Clip start" min={0} max={duration} step={0.1} value={start}
              onChange={(e) => changeStart(Number(e.target.value))} />
            <input type="range" aria-label="Clip end" min={0} max={duration} step="any" value={end}
              onChange={(e) => changeEnd(Number(e.target.value))} />
          </div>

          <div className="tm-grid">
            {timeBox("Start", start, changeStart, "I")}
            {timeBox("End", end, changeEnd, "O")}
          </div>

          <div className="tm-row tm-actions">
            <button type="button" className="tm-btn" onClick={playSelection}>▶ Preview clip</button>
            <label className="tm-toggle"><input type="checkbox" role="switch" className="tm-switch" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> Loop</label>
            <strong>{fmt(length)} selected</strong>
          </div>
          <p className="tm-meta">Shortcuts: Space play, I start, O end, arrows step 0.1s (Shift for 5s).</p>

          <div className="tm-grid tm-settings">
            {select("Format", "format", [["mp4", "MP4 video"], ["gif", "Animated GIF"], ["mp3", "MP3 audio"]])}
            {select("Cut method", "mode", [["precise", "Precise (re-encode)"], ["fast", "Fast, lossless (keyframe cut)"]], opt.format !== "mp4")}
            {select("Quality", "quality", [["18", "High"], ["23", "Balanced"], ["30", "Small file"]], fast || opt.format !== "mp4")}
            {select("Max height", "height", [["0", "Original"], ["1080", "1080p"], ["720", "720p"], ["480", "480p"]], videoOff)}
            {select("Crop", "aspect", [["0", "Original"], ["1", "Square 1:1"], ["0.5625", "Vertical 9:16"], ["1.777778", "Wide 16:9"], ["0.8", "Portrait 4:5"]], videoOff)}
            {select("Rotate", "rotate", [["", "None"], ["transpose=1", "90° right"], ["transpose=2", "90° left"], ["hflip,vflip", "180°"]], videoOff)}
            {select("Speed", "speed", [["0.5", "0.5×"], ["1", "Normal"], ["1.5", "1.5×"], ["2", "2×"]], fast)}
            <label className="tm-check tm-toggle">
              <input type="checkbox" role="switch" className="tm-switch" checked={opt.mute} disabled={opt.format !== "mp4"}
                onChange={(e) => setOpt({ ...opt, mute: e.target.checked })} /> Remove audio
            </label>
          </div>

          {tooLong && <p className="tm-error">{opt.format === "gif" ? "GIFs are limited to 30 seconds." : "Clips are limited to 30 minutes."}</p>}
          <button type="button" className="tm-primary" disabled={!valid || busy} onClick={exportClip}>
            {busy ? "Exporting…" : `Export ${fast ? "clip" : opt.format.toUpperCase()}`}
          </button>
        </fieldset>
      )}

      {busy && (
        <div className="tm-progress" role="status">
          <div className="tm-row"><span>{status}</span><strong>{progress}%</strong></div>
          <progress max={100} value={progress} />
          <button type="button" className="tm-btn" onClick={cancel}>Cancel</button>
        </div>
      )}

      {error && <p className="tm-error" role="alert">{error}</p>}

      {out && (
        <section className="tm-result">
          <h3>Your clip is ready ({mb(out.size)})</h3>
          {out.type.startsWith("image") ? <img src={out.url} alt="Exported GIF" />
            : out.type.startsWith("audio") ? <audio src={out.url} controls />
            : <video src={out.url} controls playsInline />}
          <a className="tm-primary" href={out.url} download={out.name} title={out.name}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3v12m-5-5 5 5 5-5M5 21h14" />
            </svg>
            Download {out.name.split(".").pop()?.toUpperCase()} ({mb(out.size)})
          </a>
        </section>
      )}

      <p className="tm-meta">
        Your video stays on your device and is never uploaded to ToolsAB. The processing engine is downloaded from a CDN.
        Large or high-resolution files need more memory and time.
      </p>

      <style jsx global>{`
        .tm { --a:#ff5a1f; --d:#e64a14; max-width:920px; margin:auto; padding:24px; background:#fff; color:#202124; border:1px solid #eee; border-top:4px solid var(--a); border-radius:20px; box-shadow:0 18px 50px rgba(230,74,20,.09); }
        .tm * { box-sizing:border-box; }
        .tm-drag { outline:3px dashed var(--a); }
        .tm fieldset { border:0; padding:0; margin:0; min-width:0; }
        .tm h2 { margin:0; font-size:28px; letter-spacing:-.5px; }
        .tm h3 { margin:0 0 12px; font-size:16px; }
        .tm-head { display:flex; justify-content:space-between; flex-wrap:wrap; gap:12px; margin-bottom:20px; }
        .tm-head p, .tm-meta { color:#6b6b6b; font-size:13px; line-height:1.6; margin:8px 0; }
        .tm-meta { overflow-wrap:anywhere; }
        .tm-row { display:flex; align-items:center; flex-wrap:wrap; gap:10px; }
        .tm-btn, .tm select, .tm-field input { padding:10px 12px; border:1px solid #ddd; border-radius:9px; background:#fff; color:#222; font-size:14px; }
        .tm-btn { cursor:pointer; font-weight:600; }
        .tm-btn:hover { border-color:var(--a); color:var(--d); }
        .tm :focus-visible { outline:2px solid var(--d); outline-offset:2px; }
        .tm :disabled { opacity:.5; cursor:not-allowed; }
        .tm-drop { width:100%; min-height:260px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:12px; background:#fff7f3; border:2px dashed var(--a); border-radius:16px; cursor:pointer; }
        .tm-drop b { font-size:21px; }
        .tm-drop em, .tm-primary { background:var(--a); color:#fff; font-style:normal; font-weight:700; border:0; border-radius:10px; padding:14px 24px; cursor:pointer; }
        .tm-drop:hover em, .tm-primary:hover:enabled, a.tm-primary:hover { background:var(--d); }
        .tm-primary { display:block; width:100%; margin-top:16px; text-align:center; text-decoration:none; overflow-wrap:anywhere; }
        .tm-video, .tm-result video, .tm-result img { display:block; width:100%; max-height:420px; object-fit:contain; background:#161616; border-radius:12px; }
        .tm-timeline { position:relative; height:68px; margin:14px 9px; }
        .tm-strip { display:flex; height:100%; overflow:hidden; background:#333; }
        .tm-strip img { width:10%; height:100%; object-fit:cover; }
        .tm-shade, .tm-window, .tm-head-line { position:absolute; top:0; bottom:0; pointer-events:none; }
        .tm-shade { background:rgba(255,255,255,.75); }
        .tm-window { border:3px solid var(--a); }
        .tm-head-line { width:2px; background:#fff; box-shadow:0 0 3px #000; }
        .tm-timeline input { position:absolute; top:0; left:-9px; width:calc(100% + 18px); height:100%; margin:0; appearance:none; -webkit-appearance:none; background:none; pointer-events:none; }
        .tm-timeline input::-webkit-slider-thumb { -webkit-appearance:none; width:18px; height:76px; border-radius:6px; background:var(--a); border:5px solid var(--d); cursor:ew-resize; pointer-events:auto; }
        .tm-timeline input::-moz-range-thumb { width:8px; height:66px; border-radius:6px; background:var(--a); border:5px solid var(--d); cursor:ew-resize; pointer-events:auto; }
        .tm-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:14px; }
        .tm-field { display:flex; flex-direction:column; gap:6px; font-size:13px; font-weight:700; min-width:0; }
        .tm-field input { flex:1; min-width:0; width:100%; }
        .tm-actions { margin-top:14px; }
        .tm-actions strong { margin-left:auto; color:var(--d); }
        .tm-settings { margin-top:12px; padding:16px; background:#fafafa; border-radius:12px; }
        .tm-check { align-self:end; padding:10px 0; font-size:14px; }
        .tm input[type=checkbox], .tm progress { accent-color:var(--a); }
        .tm-progress, .tm-result { margin-top:18px; }
        .tm progress { width:100%; height:12px; margin:8px 0; }
        .tm audio { width:100%; }
        .tm-error { padding:12px; border-radius:9px; background:#fff1f0; color:#b42318; font-size:14px; }
        @media (max-width:600px) { .tm { padding:14px; } .tm-actions strong { margin-left:0; } }
        /* .tm prefix outranks site-wide link and button hover colours */
        .tm .tm-primary { display:flex; align-items:center; justify-content:center; gap:10px; min-height:54px; color:#fff; font-size:16px; text-decoration:none; background:linear-gradient(135deg,#ff5a1f,#e64a14); box-shadow:0 6px 18px rgba(230,74,20,.28); transition:transform .15s, box-shadow .15s, filter .15s; }
        .tm .tm-primary:hover:not(:disabled) { color:#fff; text-decoration:none; filter:brightness(.94); transform:translateY(-2px); box-shadow:0 10px 26px rgba(230,74,20,.4); }
        .tm .tm-primary:active:not(:disabled) { transform:translateY(0); box-shadow:0 3px 10px rgba(230,74,20,.3); }
        .tm .tm-primary:disabled { box-shadow:none; }
        @media (prefers-reduced-motion:reduce) { .tm .tm-primary { transition:none; } .tm .tm-primary:hover:not(:disabled) { transform:none; } }
        .tm-toggle { display:inline-flex; align-items:center; gap:10px; cursor:pointer; font-size:14px; font-weight:600; }
        .tm input.tm-switch { appearance:none; -webkit-appearance:none; position:relative; flex:none; width:44px; height:24px; margin:0; padding:0; border:0; border-radius:24px; background:#d4d4d4; cursor:pointer; transition:background .2s; }
        .tm input.tm-switch::after { content:""; position:absolute; top:3px; left:3px; width:18px; height:18px; border-radius:50%; background:#fff; box-shadow:0 1px 4px rgba(0,0,0,.3); transition:transform .2s; }
        .tm input.tm-switch:checked { background:#ff5a1f; }
        .tm input.tm-switch:checked:hover:not(:disabled) { background:#e64a14; }
        .tm input.tm-switch:checked::after { transform:translateX(20px); }
        .tm input.tm-switch:disabled { cursor:not-allowed; }
        @media (prefers-reduced-motion:reduce) { .tm input.tm-switch, .tm input.tm-switch::after { transition:none; } }
      `}</style>
    </div>
  );
}