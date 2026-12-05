"use client";

import { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

const MAX_CHARACTERS = 5000;

export default function TextToSpeech() {
  const [text, setText] = useState("");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceIndex, setVoiceIndex] = useState("");
  const [rate, setRate] = useState(1);
  const [pitch, setPitch] = useState(1);
  const [volume, setVolume] = useState(1);
  const [supported, setSupported] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [paused, setPaused] = useState(false);
  const [message, setMessage] = useState("");
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    const available = typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
    setSupported(available);
    if (!available) return;
    const refresh = () => setVoices(window.speechSynthesis.getVoices());
    refresh();
    window.speechSynthesis.addEventListener("voiceschanged", refresh);
    return () => {
      window.speechSynthesis.removeEventListener("voiceschanged", refresh);
      window.speechSynthesis.cancel();
    };
  }, []);

  function stop() {
    if (supported) window.speechSynthesis.cancel();
    utteranceRef.current = null;
    setSpeaking(false);
    setPaused(false);
  }

  function reset() {
    stop();
    setText("");
    setVoiceIndex("");
    setRate(1);
    setPitch(1);
    setVolume(1);
    setMessage("");
  }

  function speak() {
    setMessage("");
    if (!supported) {
      setMessage("Speech synthesis is not available in this browser.");
      return;
    }
    const value = text.trim();
    if (!value) {
      setMessage("Enter some text to read aloud.");
      return;
    }
    if (value.length > MAX_CHARACTERS) {
      setMessage(`Keep the text under ${MAX_CHARACTERS.toLocaleString()} characters.`);
      return;
    }
    stop();
    const utterance = new SpeechSynthesisUtterance(value);
    const voice = voiceIndex === "" ? undefined : voices[Number(voiceIndex)];
    if (voice) utterance.voice = voice;
    utterance.rate = rate;
    utterance.pitch = pitch;
    utterance.volume = volume;
    utterance.onstart = () => { setSpeaking(true); setPaused(false); };
    utterance.onpause = () => setPaused(true);
    utterance.onresume = () => setPaused(false);
    utterance.onend = () => { setSpeaking(false); setPaused(false); utteranceRef.current = null; };
    utterance.onerror = (event) => {
      setSpeaking(false);
      setPaused(false);
      utteranceRef.current = null;
      setMessage(`Speech could not be played${event.error ? ` (${event.error})` : ""}.`);
    };
    utteranceRef.current = utterance;
    window.speechSynthesis.speak(utterance);
  }

  return (
    <ToolShell title="Text to Speech" wide onReset={reset}>
      <div className="suite-workspace">
        <div className="suite-workspace-intro"><div><span className="suite-eyebrow">BROWSER VOICE STUDIO</span><p>Listen to short passages using speech voices supplied by your operating system or browser.</p></div><span className="suite-local-badge">No text upload</span></div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>Text and voice</h3>
            <label className="suite-field">Text to read<textarea className="tool-input" rows={10} maxLength={MAX_CHARACTERS} value={text} onChange={(event) => setText(event.target.value)} placeholder="Type or paste text here…" /></label>
            <p className="suite-muted">{text.length.toLocaleString()} / {MAX_CHARACTERS.toLocaleString()} characters</p>
            <label className="suite-field">Voice<select className="tool-input" value={voiceIndex} onChange={(event) => setVoiceIndex(event.target.value)} disabled={!voices.length}><option value="">Default voice</option>{voices.map((voice, index) => <option value={index} key={`${voice.name}-${voice.lang}-${index}`}>{voice.name} · {voice.lang}{voice.default ? " · default" : ""}</option>)}</select></label>
            {!voices.length && supported && <p className="suite-muted">Voice options may appear after your browser finishes loading its installed voices.</p>}
            <div className="suite-two-fields">
              <label className="suite-field">Speed <b>{rate.toFixed(1)}×</b><input type="range" min="0.5" max="2" step="0.1" value={rate} onChange={(event) => setRate(Number(event.target.value))} /></label>
              <label className="suite-field">Pitch <b>{pitch.toFixed(1)}</b><input type="range" min="0" max="2" step="0.1" value={pitch} onChange={(event) => setPitch(Number(event.target.value))} /></label>
            </div>
            <label className="suite-field">Volume <b>{Math.round(volume * 100)}%</b><input type="range" min="0" max="1" step="0.05" value={volume} onChange={(event) => setVolume(Number(event.target.value))} /></label>
            <div className="suite-actions">
              <button type="button" className="btn" disabled={!supported || !text.trim()} onClick={speak}>{speaking ? "Start again" : "Speak"}</button>
              {speaking && !paused && <button type="button" className="tool-secondary-button" onClick={() => window.speechSynthesis.pause()}>Pause</button>}
              {speaking && paused && <button type="button" className="tool-secondary-button" onClick={() => window.speechSynthesis.resume()}>Resume</button>}
              {speaking && <button type="button" className="tool-secondary-button" onClick={stop}>Stop</button>}
            </div>
          </section>
          <section className="suite-card">
            <h3>Playback status</h3>
            <p role="status" className="suite-message">{!supported ? "Speech synthesis is not supported here. Try a current desktop or mobile browser." : speaking ? paused ? "Playback paused." : "Reading your text aloud…" : message || "Ready. Choose a voice and press Speak."}</p>
            <p className="suite-muted">Voice availability and sound quality vary by browser, operating system and installed voices. This tool uses the browser speech engine; it does not create an audio download.</p>
            <p className="suite-muted">Text is passed to the local browser speech-synthesis API by this page. Some operating systems may use their own voice services; review your device's privacy settings if that matters for your content.</p>
          </section>
        </div>
        <style jsx>{`@media(max-width:700px){.suite-grid{grid-template-columns:1fr}}`}</style>
      </div>
    </ToolShell>
  );
}
