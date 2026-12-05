"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

const morse: Record<string, string> = {
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....", I: "..", J: ".---",
  K: "-.-", L: ".-..", M: "--", N: "-.", O: "---", P: ".--.", Q: "--.-", R: ".-.", S: "...", T: "-",
  U: "..-", V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..", 0: "-----", 1: ".----", 2: "..---",
  3: "...--", 4: "....-", 5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----.",
  ".": ".-.-.-", ",": "--..--", "?": "..--..", "'": ".----.", "!": "-.-.--", "/": "-..-.",
  "(": "-.--.", ")": "-.--.-", "&": ".-...", ":": "---...", ";": "-.-.-.", "=": "-...-",
  "+": ".-.-.", "-": "-....-", "_": "..--.-", "\"": ".-..-.", "$": "...-..-", "@": ".--.-.",
};
const reverseMorse = Object.fromEntries(Object.entries(morse).map(([letter, code]) => [code, letter]));
const AUDIO_LIMIT_SECONDS = 30;

function translate(input: string, mode: "encode" | "decode") {
  const issues: string[] = [];
  if (mode === "encode") {
    const tokens: string[] = [];
    for (const original of Array.from(input.normalize("NFD"))) {
      if (/\p{M}/u.test(original)) continue;
      if (/\s/u.test(original)) {
        if (tokens.length && tokens[tokens.length - 1] !== "/") tokens.push("/");
        continue;
      }
      const character = original.toLocaleUpperCase();
      const code = morse[character];
      if (code) tokens.push(code);
      else {
        tokens.push(`?(${original})`);
        issues.push(original);
      }
    }
    if (tokens[tokens.length - 1] === "/") tokens.pop();
    return { value: tokens.join(" "), issues };
  }
  if (!input.trim()) return { value: "", issues };
  const wordGroups = input.trim().replace(/\r\n?/g, "\n").split(/\s*\/\s*|\n+|\s{2,}/u);
  const decoded = wordGroups.map((word) => word.trim().split(/\s+/u).filter(Boolean).map((code) => {
    const letter = reverseMorse[code];
    if (letter) return letter;
    issues.push(code);
    return `?(${code})`;
  }).join("")).filter(Boolean);
  return { value: decoded.join(" "), issues };
}

export default function MorseCodeTranslator() {
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<"encode" | "decode">("encode");
  const [speed, setSpeed] = useState<"slow" | "standard" | "fast">("standard");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [audioPlaying, setAudioPlaying] = useState(false);
  const audioContext = useRef<AudioContext | null>(null);
  const oscillators = useRef<Set<OscillatorNode>>(new Set());
  const closeTimer = useRef<number | null>(null);
  const translation = useMemo(() => translate(input, mode), [input, mode]);
  const output = translation.value;
  const dotSeconds = speed === "slow" ? 0.12 : speed === "fast" ? 0.06 : 0.08;
  const audioUnits = output.split(/\s+/u).reduce((total, token) => {
    if (token === "/" || token.startsWith("?(")) return total + (token === "/" ? 4 : 0);
    return total + Array.from(token).reduce((units, mark) => units + (mark === "-" ? 3 : 1), 0) + Math.max(0, token.length - 1);
  }, 0) + output.split(/\s+/u).filter((token) => token && token !== "/" && !token.startsWith("?(")).length * 3;
  const estimatedSeconds = output ? Math.max(0, audioUnits - 3) * dotSeconds : 0;

  function stopAudio() {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
    for (const oscillator of oscillators.current) {
      try { oscillator.stop(); } catch { /* An oscillator may already have stopped. */ }
    }
    oscillators.current.clear();
    const context = audioContext.current;
    audioContext.current = null;
    if (context && context.state !== "closed") void context.close();
    setAudioPlaying(false);
  }

  useEffect(() => () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    const context = audioContext.current;
    if (context && context.state !== "closed") void context.close();
  }, []);

  async function copy() {
    setError("");
    setMessage("");
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable in this browser.");
      await navigator.clipboard.writeText(output);
      setMessage("Copied translation to clipboard.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not copy to clipboard.");
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([output], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = mode === "encode" ? "morse-code.txt" : "decoded-text.txt";
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function playTone() {
    setError("");
    setMessage("");
    if (mode !== "encode" || !output) {
      setError("Enter supported text and choose Text to Morse before playing tones.");
      return;
    }
    if (translation.issues.length) {
      setError("Resolve unsupported characters before audio playback; they are marked in the result.");
      return;
    }
    if (estimatedSeconds > AUDIO_LIMIT_SECONDS) {
      setError(`This message is about ${Math.ceil(estimatedSeconds)} seconds long. Audio playback is limited to ${AUDIO_LIMIT_SECONDS} seconds; shorten the message or choose a faster speed.`);
      return;
    }
    const AudioContextConstructor = window.AudioContext;
    if (!AudioContextConstructor) {
      setError("Web Audio is not available in this browser.");
      return;
    }
    stopAudio();
    try {
      const context = new AudioContextConstructor();
      audioContext.current = context;
      await context.resume();
      const dot = dotSeconds;
      let at = context.currentTime + 0.05;
      const play = (duration: number) => {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.frequency.value = 650;
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.exponentialRampToValueAtTime(0.12, at + 0.008);
        gain.gain.setValueAtTime(0.12, at + duration - 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
        oscillator.connect(gain);
        gain.connect(context.destination);
        oscillator.onended = () => oscillators.current.delete(oscillator);
        oscillator.start(at);
        oscillator.stop(at + duration);
        oscillators.current.add(oscillator);
        at += duration + dot;
      };
      for (const token of output.split(" ")) {
        if (token === "/") at += dot * 4;
        else {
          for (const mark of token) play(mark === "-" ? dot * 3 : dot);
          at += dot * 2;
        }
      }
      setAudioPlaying(true);
      setMessage(`Playing tones · about ${Math.ceil(estimatedSeconds)} seconds.`);
      closeTimer.current = window.setTimeout(() => {
        const activeContext = audioContext.current;
        audioContext.current = null;
        closeTimer.current = null;
        setAudioPlaying(false);
        setMessage("Tone playback finished.");
        if (activeContext && activeContext.state !== "closed") void activeContext.close();
      }, Math.max(300, (at - context.currentTime) * 1000 + 100));
    } catch (caught) {
      stopAudio();
      setError(caught instanceof Error ? caught.message : "Could not play audio in this browser.");
    }
  }

  function reset() {
    stopAudio();
    setInput("");
    setMode("encode");
    setSpeed("standard");
    setMessage("");
    setError("");
  }

  return (
    <ToolShell title="Morse Code Translator" onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro">
          <div><span className="suite-eyebrow">TEXT STUDIO · INTERNATIONAL MORSE</span><p>Translate letters, numbers, and punctuation with explicit word gaps, diagnostics, and bounded audio playback.</p></div>
          <span className="suite-local-badge">No account · No upload</span>
        </div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>{mode === "encode" ? "Text to Morse" : "Morse to text"}</h3>
            <label className="suite-field"><span>{mode === "encode" ? "Text to encode" : "Morse code to decode"}</span><textarea className="tool-input suite-code-input" rows={10} value={input} onChange={(event) => { setInput(event.target.value); setMessage(""); setError(""); }} placeholder={mode === "encode" ? "Type text to encode…" : "Use spaces between Morse letters and / between words…"} /></label>
            <div className="suite-segment" aria-label="Translation direction">
              <button type="button" className={mode === "encode" ? "is-active" : ""} aria-pressed={mode === "encode"} onClick={() => { stopAudio(); setMode("encode"); setMessage(""); setError(""); }}>Text to Morse</button>
              <button type="button" className={mode === "decode" ? "is-active" : ""} aria-pressed={mode === "decode"} onClick={() => { stopAudio(); setMode("decode"); setMessage(""); setError(""); }}>Morse to text</button>
            </div>
            {mode === "encode" && <label className="suite-field"><span>Tone speed</span><select className="tool-input" value={speed} onChange={(event) => setSpeed(event.target.value as "slow" | "standard" | "fast")}><option value="slow">Slow · 0.12 s dot</option><option value="standard">Standard · 0.08 s dot</option><option value="fast">Fast · 0.06 s dot</option></select></label>}
            <p className="suite-muted">Supports A–Z, 0–9, and common punctuation. Accent marks are normalized to their base letters. Use a slash or line break between Morse words; unknown symbols and code groups are identified.</p>
          </section>
          <section className="suite-card">
            <div className="suite-output-heading"><div><h3>Translation</h3><span className="suite-muted">{translation.issues.length ? `${translation.issues.length} unsupported item(s)` : "No unsupported items"} · processed locally</span></div></div>
            <textarea className="tool-input suite-code-input" rows={10} readOnly value={output} placeholder="Your translation will appear here." aria-label="Morse translation result" />
            {mode === "encode" && <p className="suite-muted">Estimated audio: {Math.ceil(estimatedSeconds)} sec · maximum {AUDIO_LIMIT_SECONDS} sec</p>}
            <div className="suite-actions">
              {mode === "encode" && <button type="button" className="btn" disabled={audioPlaying} onClick={() => void playTone()}>Play tone</button>}
              {audioPlaying && <button type="button" className="tool-secondary-button" onClick={() => { stopAudio(); setMessage("Tone playback stopped."); }}>Stop tones</button>}
              <button type="button" className="tool-secondary-button" disabled={!output} onClick={() => void copy()}>Copy result</button>
              <button type="button" className="tool-secondary-button" disabled={!output} onClick={download}>Download</button>
            </div>
            {(message || error || translation.issues.length > 0) && <p className={`suite-message${error || translation.issues.length ? " is-error" : ""}`} role={error || translation.issues.length ? "alert" : "status"}>{error || (translation.issues.length ? `${translation.issues.length} unsupported item(s) are marked ?(…) in the result.` : message)}</p>}
          </section>
        </div>
      </div>
    </ToolShell>
  );
}
