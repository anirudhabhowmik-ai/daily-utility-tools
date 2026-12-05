"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import ToolShell from "../ToolShell";

const MAX_CHARACTERS = 20000;
const CHUNK_SIZE = 200; // short chunks avoid the ~15s cut-off bug in Chrome and long-text failures elsewhere
const STORAGE_KEY = "tts-studio-settings-v1";
const DEFAULTS = { rate: 1, pitch: 1, volume: 1 };
const WORDS_PER_MINUTE = 155;

const SAMPLE_TEXT =
  "Good writing sounds different when you hear it. Paste an article, a draft email or your own notes, and listen for the sentences that trip you up. Long sentences, repeated words and missing commas are much easier to catch by ear than by eye.";

const VOICE_SAMPLES: Record<string, string> = {
  en: "This is how this voice sounds.",
  hi: "यह आवाज़ ऐसी सुनाई देती है।",
  bn: "এই কণ্ঠস্বর এমন শোনায়।",
  es: "Así suena esta voz.",
  fr: "Voici à quoi ressemble cette voix.",
  de: "So klingt diese Stimme.",
};

const PRESETS = [
  { name: "Natural", rate: 1, pitch: 1 },
  { name: "Slow and clear", rate: 0.8, pitch: 1 },
  { name: "Quick skim", rate: 1.5, pitch: 1 },
  { name: "Deep", rate: 0.95, pitch: 0.7 },
  { name: "Bright", rate: 1.05, pitch: 1.3 },
];

type Status = "idle" | "speaking" | "paused";
type Chunk = { text: string; start: number };
type WordRange = { start: number; end: number };

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function normalizeLang(code: string) {
  return code.replace("_", "-");
}

/** Split text into speakable chunks while remembering where each chunk starts in the original text. */
function splitIntoChunks(source: string, max = CHUNK_SIZE): Chunk[] {
  const pieces: Chunk[] = [];
  const sentenceRe = /[^.!?।\n]+(?:[.!?।]+["')\]]*|\n|$)\s*/g;
  let match: RegExpExecArray | null;
  while ((match = sentenceRe.exec(source)) !== null) {
    if (match[0].length === 0) {
      sentenceRe.lastIndex++;
      continue;
    }
    let piece = match[0];
    let offset = match.index;
    while (piece.length > max) {
      let cut = piece.lastIndexOf(",", max);
      if (cut < max * 0.4) cut = piece.lastIndexOf(" ", max);
      cut = cut <= 0 ? max : cut + 1;
      pieces.push({ text: piece.slice(0, cut), start: offset });
      piece = piece.slice(cut);
      offset += cut;
    }
    if (piece) pieces.push({ text: piece, start: offset });
  }
  const merged: Chunk[] = [];
  for (const piece of pieces) {
    const last = merged[merged.length - 1];
    if (last && last.start + last.text.length === piece.start && last.text.length + piece.text.length <= max) {
      last.text += piece.text;
    } else {
      merged.push({ ...piece });
    }
  }
  return merged.filter((chunk) => chunk.text.trim().length > 0);
}

function formatDuration(minutes: number) {
  if (!isFinite(minutes) || minutes <= 0) return "under a minute";
  if (minutes < 1) return "under a minute";
  const rounded = Math.round(minutes);
  return rounded === 1 ? "about 1 minute" : `about ${rounded} minutes`;
}

type IconName = "play" | "pause" | "stop" | "prev" | "next" | "paste" | "clear" | "sample" | "volume";

function Icon({ name }: { name: IconName }) {
  const common = { width: 18, height: 18, viewBox: "0 0 24 24", fill: "currentColor", "aria-hidden": true } as const;
  switch (name) {
    case "play":
      return <svg {...common}><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5Z" /></svg>;
    case "pause":
      return <svg {...common}><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>;
    case "stop":
      return <svg {...common}><rect x="6" y="6" width="12" height="12" rx="2" /></svg>;
    case "prev":
      return <svg {...common}><rect x="5" y="5" width="2.5" height="14" rx="1" /><path d="M19 6v12a1 1 0 0 1-1.56.83l-8.5-6a1 1 0 0 1 0-1.66l8.5-6A1 1 0 0 1 19 6Z" /></svg>;
    case "next":
      return <svg {...common}><rect x="16.5" y="5" width="2.5" height="14" rx="1" /><path d="M5 6v12a1 1 0 0 0 1.56.83l8.5-6a1 1 0 0 0 0-1.66l-8.5-6A1 1 0 0 0 5 6Z" /></svg>;
    case "paste":
      return <svg {...common}><path d="M9 3a2 2 0 0 0-2 2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-1a2 2 0 0 0-2-2H9Zm0 2h6v2H9V5Z" /></svg>;
    case "clear":
      return <svg {...common}><path d="M6.7 5.3 12 10.6l5.3-5.3 1.4 1.4-5.3 5.3 5.3 5.3-1.4 1.4-5.3-5.3-5.3 5.3-1.4-1.4 5.3-5.3-5.3-5.3 1.4-1.4Z" /></svg>;
    case "sample":
      return <svg {...common}><path d="M5 4h10l4 4v12a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm2 8v2h10v-2H7Zm0 4v2h7v-2H7Z" /></svg>;
    case "volume":
      return <svg {...common}><path d="M4 9v6h4l5 4V5L8 9H4Zm12.5 3a4.5 4.5 0 0 0-2-3.75v7.5a4.5 4.5 0 0 0 2-3.75Z" /></svg>;
  }
}

type SliderProps = {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
};

function Slider({ id, label, value, min, max, step, display, onChange }: SliderProps) {
  const fill = `${((value - min) / (max - min)) * 100}%`;
  return (
    <div className="tts-slider">
      <div className="tts-slider-head">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{display}</output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--fill": fill } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

export default function TextToSpeech() {
  const [text, setText] = useState("");
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceURI, setVoiceURI] = useState("");
  const [langFilter, setLangFilter] = useState("all");
  const [rate, setRate] = useState(DEFAULTS.rate);
  const [pitch, setPitch] = useState(DEFAULTS.pitch);
  const [volume, setVolume] = useState(DEFAULTS.volume);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("");
  const [snapshot, setSnapshot] = useState("");
  const [chunks, setChunks] = useState<Chunk[]>([]);
  const [chunkIndex, setChunkIndex] = useState(0);
  const [wordRange, setWordRange] = useState<WordRange | null>(null);
  const [position, setPosition] = useState(0);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  const sessionRef = useRef(0);
  const chunksRef = useRef<Chunk[]>([]);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null); // keeps a reference so the utterance is not garbage collected mid-speech
  const readerRef = useRef<HTMLDivElement | null>(null);
  const anchorRef = useRef<HTMLSpanElement | null>(null);
  const settingsRef = useRef({ voiceURI, rate, pitch, volume, voices });
  settingsRef.current = { voiceURI, rate, pitch, volume, voices };

  // Setup: feature detection, saved settings, voice loading, cleanup.
  useEffect(() => {
    const available = "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
    setSupported(available);

    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<Record<string, unknown>>;
        if (typeof saved.voiceURI === "string") setVoiceURI(saved.voiceURI);
        if (typeof saved.rate === "number") setRate(clamp(saved.rate, 0.5, 2));
        if (typeof saved.pitch === "number") setPitch(clamp(saved.pitch, 0, 2));
        if (typeof saved.volume === "number") setVolume(clamp(saved.volume, 0, 1));
      }
    } catch {
      /* storage unavailable or corrupted: use defaults */
    }
    setSettingsLoaded(true);

    if (!available) return;
    const synth = window.speechSynthesis;
    const refresh = () => {
      const list = synth.getVoices();
      if (list.length) setVoices(list);
    };
    refresh();
    if (typeof synth.addEventListener === "function") synth.addEventListener("voiceschanged", refresh);
    else synth.onvoiceschanged = refresh;
    const retryA = window.setTimeout(refresh, 300);
    const retryB = window.setTimeout(refresh, 1200);

    return () => {
      window.clearTimeout(retryA);
      window.clearTimeout(retryB);
      if (typeof synth.removeEventListener === "function") synth.removeEventListener("voiceschanged", refresh);
      else synth.onvoiceschanged = null;
      sessionRef.current++;
      synth.cancel();
    };
  }, []);

  // Save voice and sliders (never the text itself).
  useEffect(() => {
    if (!settingsLoaded) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ voiceURI, rate, pitch, volume }));
    } catch {
      /* ignore */
    }
  }, [voiceURI, rate, pitch, volume, settingsLoaded]);

  // Keep the word being read in view.
  useEffect(() => {
    const box = readerRef.current;
    const anchor = anchorRef.current;
    if (!box || !anchor) return;
    const top = anchor.offsetTop;
    if (top < box.scrollTop + 16 || top > box.scrollTop + box.clientHeight - 64) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      box.scrollTo({ top: Math.max(0, top - box.clientHeight / 3), behavior: reduce ? "auto" : "smooth" });
    }
  }, [wordRange, chunkIndex, snapshot]);

  const sortedVoices = useMemo(
    () =>
      [...voices].sort((a, b) => {
        const lang = normalizeLang(a.lang).localeCompare(normalizeLang(b.lang));
        return lang !== 0 ? lang : a.name.localeCompare(b.name);
      }),
    [voices],
  );

  const languages = useMemo(() => {
    let names: Intl.DisplayNames | null = null;
    try {
      names = new Intl.DisplayNames([navigator.language || "en"], { type: "language" });
    } catch {
      names = null;
    }
    const codes = Array.from(new Set(sortedVoices.map((voice) => normalizeLang(voice.lang))));
    return codes
      .map((code) => {
        let label = code;
        try {
          label = names?.of(code) ?? code;
        } catch {
          label = code;
        }
        return { code, label };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [sortedVoices]);

  const visibleVoices = useMemo(
    () => (langFilter === "all" ? sortedVoices : sortedVoices.filter((voice) => normalizeLang(voice.lang) === langFilter)),
    [sortedVoices, langFilter],
  );

  const selectedVoice = voices.find((voice) => voice.voiceURI === voiceURI);
  const selectValue = selectedVoice && visibleVoices.includes(selectedVoice) ? voiceURI : "";

  const active = status !== "idle";
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const totalMinutes = words / (WORDS_PER_MINUTE * rate);

  // ----- Speech engine -----

  function finish(session: number) {
    if (session !== sessionRef.current) return;
    utteranceRef.current = null;
    setStatus("idle");
    setWordRange(null);
    setSnapshot("");
    setChunks([]);
    setChunkIndex(0);
    setPosition(0);
    setMessage("Finished reading.");
  }

  function fail(session: number, error: string) {
    if (session !== sessionRef.current) return;
    sessionRef.current++;
    utteranceRef.current = null;
    window.speechSynthesis.cancel();
    setStatus("idle");
    setWordRange(null);
    setSnapshot("");
    setChunks([]);
    setPosition(0);
    setMessage(
      error === "not-allowed"
        ? "Your browser blocked audio. Press Read aloud again after interacting with the page."
        : error === "synthesis-unavailable" || error === "voice-unavailable"
          ? "This voice is not available right now. Pick another voice and try again."
          : `Speech could not be played${error ? ` (${error})` : ""}. Try another voice.`,
    );
  }

  function speakChunk(index: number, session: number) {
    if (session !== sessionRef.current) return;
    const list = chunksRef.current;
    if (index >= list.length) {
      finish(session);
      return;
    }
    const chunk = list[index];
    const current = settingsRef.current;
    const utterance = new SpeechSynthesisUtterance(chunk.text);
    const voice = current.voices.find((item) => item.voiceURI === current.voiceURI);
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    }
    utterance.rate = current.rate;
    utterance.pitch = current.pitch;
    utterance.volume = current.volume;

    utterance.onstart = () => {
      if (session !== sessionRef.current) return;
      setChunkIndex(index);
      setPosition(chunk.start);
      setStatus((previous) => (previous === "paused" ? previous : "speaking"));
    };
    utterance.onboundary = (event) => {
      if (session !== sessionRef.current) return;
      if (event.name && event.name !== "word") return;
      const absolute = chunk.start + event.charIndex;
      const rest = chunk.text.slice(event.charIndex);
      const wordMatch = /^\S+/.exec(rest);
      const length = (event as SpeechSynthesisEvent & { charLength?: number }).charLength || (wordMatch ? wordMatch[0].length : 1);
      setWordRange({ start: absolute, end: absolute + length });
      setPosition(absolute);
    };
    utterance.onend = () => {
      if (session !== sessionRef.current) return;
      setWordRange(null);
      speakChunk(index + 1, session);
    };
    utterance.onerror = (event) => {
      if (session !== sessionRef.current) return;
      if (event.error === "canceled" || event.error === "interrupted") return;
      fail(session, event.error);
    };

    utteranceRef.current = utterance;
    window.speechSynthesis.speak(utterance);
  }

  function begin(list: Chunk[], index: number, source: string) {
    if (!list.length) return;
    const synth = window.speechSynthesis;
    const session = ++sessionRef.current;
    synth.cancel();
    synth.resume(); // clears a lingering paused state so the new speech actually plays
    chunksRef.current = list;
    setChunks(list);
    setSnapshot(source);
    setChunkIndex(index);
    setWordRange(null);
    setPosition(list[index].start);
    setStatus("speaking");
    setMessage("");
    // Some browsers drop speech queued in the same tick as cancel().
    window.setTimeout(() => speakChunk(index, session), 60);
  }

  function speak() {
    setMessage("");
    if (!supported) {
      setMessage("Speech synthesis is not available in this browser.");
      return;
    }
    if (!trimmed) {
      setMessage("Enter some text to read aloud.");
      return;
    }
    if (text.length > MAX_CHARACTERS) {
      setMessage(`Keep the text under ${MAX_CHARACTERS.toLocaleString()} characters.`);
      return;
    }
    begin(splitIntoChunks(text), 0, text);
  }

  function stop() {
    sessionRef.current++;
    if (supported) {
      window.speechSynthesis.cancel();
      window.speechSynthesis.resume();
    }
    utteranceRef.current = null;
    setStatus("idle");
    setWordRange(null);
    setSnapshot("");
    setChunks([]);
    setChunkIndex(0);
    setPosition(0);
  }

  function pause() {
    window.speechSynthesis.pause();
    setStatus("paused");
  }

  function resume() {
    window.speechSynthesis.resume();
    setStatus("speaking");
  }

  function skip(delta: number) {
    const target = clamp(chunkIndex + delta, 0, chunksRef.current.length - 1);
    begin(chunksRef.current, target, snapshot);
  }

  function previewVoice() {
    if (!supported) return;
    const lang = normalizeLang(selectedVoice?.lang ?? navigator.language ?? "en").slice(0, 2).toLowerCase();
    const sample = VOICE_SAMPLES[lang] ?? VOICE_SAMPLES.en;
    begin([{ text: sample, start: 0 }], 0, sample);
  }

  function reset() {
    stop();
    setText("");
    setVoiceURI("");
    setLangFilter("all");
    setRate(DEFAULTS.rate);
    setPitch(DEFAULTS.pitch);
    setVolume(DEFAULTS.volume);
    setMessage("");
  }

  async function pasteFromClipboard() {
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip) {
        setMessage("The clipboard is empty.");
        return;
      }
      setText((previous) => (previous + (previous && !previous.endsWith("\n") ? "\n" : "") + clip).slice(0, MAX_CHARACTERS));
      setMessage(text.length + clip.length > MAX_CHARACTERS ? `Pasted text was shortened to ${MAX_CHARACTERS.toLocaleString()} characters.` : "");
    } catch {
      setMessage("Your browser did not allow clipboard access. Paste with Ctrl+V or Cmd+V instead.");
    }
  }

  function changeLanguage(code: string) {
    setLangFilter(code);
    if (selectedVoice && code !== "all" && normalizeLang(selectedVoice.lang) !== code) setVoiceURI("");
  }

  function applyPreset(preset: (typeof PRESETS)[number]) {
    setRate(preset.rate);
    setPitch(preset.pitch);
  }

  // ----- Derived view state -----

  const current = chunks[chunkIndex];
  const chunkStart = current?.start ?? 0;
  const chunkEnd = current ? chunkStart + current.text.length : 0;
  const liveWord = wordRange && wordRange.start >= chunkStart && wordRange.start < chunkEnd ? wordRange : null;
  const readEnd = liveWord ? liveWord.start : chunkStart;
  const progress = snapshot ? clamp((position / snapshot.length) * 100, 0, 100) : 0;
  const remainingWords = snapshot ? snapshot.slice(position).split(/\s+/).filter(Boolean).length : 0;
  const remainingMinutes = remainingWords / (WORDS_PER_MINUTE * rate);

  const voiceMode = selectedVoice ? (selectedVoice.localService ? "On-device voice" : "Online voice") : "Browser default voice";
  const voiceNote = selectedVoice
    ? selectedVoice.localService
      ? "This voice runs on your device, so your text stays here."
      : "This voice is provided online. Your browser may send the text to the voice provider to generate speech."
    : "Your browser picks the voice. Some browsers use online voices, so avoid sensitive text unless you pick an on-device voice.";

  const statusText =
    supported === false
      ? "Speech synthesis is not supported in this browser. Try a current version of Chrome, Edge, Safari or Firefox."
      : status === "paused"
        ? "Paused."
        : status === "speaking"
          ? `Reading sentence ${Math.min(chunkIndex + 1, chunks.length)} of ${chunks.length}. About ${formatDuration(remainingMinutes)} left.`
          : message || "Ready. Press Read aloud or use Ctrl+Enter.";

  const primaryLabel = status === "speaking" ? "Pause" : status === "paused" ? "Resume" : "Read aloud";
  const primaryIcon: IconName = status === "speaking" ? "pause" : "play";
  const primaryAction = status === "speaking" ? pause : status === "paused" ? resume : speak;
  const primaryDisabled = supported !== true || (status === "idle" && !trimmed);

  return (
    <ToolShell title="Text to Speech" wide onReset={reset}>
      <div className="tts">
        <header className="tts-head">
          <div>
            <h2>Listen to your text</h2>
            <p>Read passages aloud with the voices installed on your device or browser, and follow along word by word.</p>
          </div>
          <span className={`tts-badge ${selectedVoice && !selectedVoice.localService ? "is-online" : ""}`}>{voiceMode}</span>
        </header>

        <div className="tts-layout">
          <section className="tts-stage" aria-label="Text">
            {active ? (
              <div className="tts-reader" ref={readerRef} aria-label="Reading view">
                <p>
                  <span className="tts-read">{snapshot.slice(0, readEnd)}</span>
                  <span className="tts-anchor" ref={anchorRef} />
                  {liveWord && <mark className="tts-word">{snapshot.slice(liveWord.start, liveWord.end)}</mark>}
                  <span className="tts-now">{snapshot.slice(liveWord ? liveWord.end : chunkStart, chunkEnd)}</span>
                  <span className="tts-next">{snapshot.slice(chunkEnd)}</span>
                </p>
              </div>
            ) : (
              <>
                <div className="tts-toolbar">
                  <button type="button" className="tts-chip" onClick={pasteFromClipboard}><Icon name="paste" />Paste</button>
                  <button type="button" className="tts-chip" onClick={() => { setText(SAMPLE_TEXT); setMessage(""); }}><Icon name="sample" />Sample text</button>
                  <button type="button" className="tts-chip" onClick={() => { setText(""); setMessage(""); }} disabled={!text}><Icon name="clear" />Clear</button>
                </div>
                <label className="tts-sr" htmlFor="tts-text">Text to read</label>
                <textarea
                  id="tts-text"
                  className="tts-textarea"
                  value={text}
                  maxLength={MAX_CHARACTERS}
                  placeholder="Type or paste text here…"
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                      event.preventDefault();
                      speak();
                    }
                  }}
                />
              </>
            )}

            <div className="tts-meta">
              {active ? (
                <span>{Math.round(progress)}% read</span>
              ) : (
                <span>
                  {words.toLocaleString()} {words === 1 ? "word" : "words"} · {text.length.toLocaleString()} / {MAX_CHARACTERS.toLocaleString()} characters
                  {words > 0 ? ` · ${formatDuration(totalMinutes)} to listen` : ""}
                </span>
              )}
            </div>

            <div className="tts-progress" role="progressbar" aria-label="Reading progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)}>
              <span style={{ width: `${progress}%` }} />
            </div>

            <div className="tts-transport">
              <button type="button" className="tts-icon-btn" onClick={() => skip(-1)} disabled={!active || chunkIndex === 0} aria-label="Previous sentence"><Icon name="prev" /></button>
              <button type="button" className="tts-primary" onClick={primaryAction} disabled={primaryDisabled}><Icon name={primaryIcon} />{primaryLabel}</button>
              <button type="button" className="tts-icon-btn" onClick={() => skip(1)} disabled={!active || chunkIndex >= chunks.length - 1} aria-label="Next sentence"><Icon name="next" /></button>
              <button type="button" className="tts-icon-btn" onClick={stop} disabled={!active} aria-label="Stop"><Icon name="stop" /></button>
            </div>

            <p role="status" aria-live="polite" className={`tts-status ${message && !active && supported ? "is-note" : ""}`}>{statusText}</p>
          </section>

          <aside className="tts-panel" aria-label="Voice settings">
            <div className="tts-group">
              <h3>Voice</h3>
              <div className="tts-field">
                <label htmlFor="tts-language">Language</label>
                <select id="tts-language" value={langFilter} onChange={(event) => changeLanguage(event.target.value)} disabled={!languages.length}>
                  <option value="all">All languages ({sortedVoices.length})</option>
                  {languages.map((language) => (
                    <option key={language.code} value={language.code}>{language.label} ({language.code})</option>
                  ))}
                </select>
              </div>
              <div className="tts-field">
                <label htmlFor="tts-voice">Voice</label>
                <select id="tts-voice" value={selectValue} onChange={(event) => setVoiceURI(event.target.value)} disabled={!visibleVoices.length}>
                  <option value="">Browser default</option>
                  {visibleVoices.map((voice) => (
                    <option key={`${voice.voiceURI}-${voice.lang}`} value={voice.voiceURI}>
                      {voice.name} ({normalizeLang(voice.lang)}){voice.localService ? "" : " · online"}
                    </option>
                  ))}
                </select>
              </div>
              {supported && !voices.length && <p className="tts-note">Voices can take a moment to load. If none appear, your device may have no speech voices installed.</p>}
              <button type="button" className="tts-chip tts-wide-chip" onClick={previewVoice} disabled={supported !== true}><Icon name="volume" />Preview voice</button>
            </div>

            <div className="tts-group">
              <h3>Delivery</h3>
              <div className="tts-presets" role="group" aria-label="Presets">
                {PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    className={`tts-chip ${rate === preset.rate && pitch === preset.pitch ? "is-on" : ""}`}
                    aria-pressed={rate === preset.rate && pitch === preset.pitch}
                    onClick={() => applyPreset(preset)}
                  >
                    {preset.name}
                  </button>
                ))}
              </div>
              <Slider id="tts-rate" label="Speed" value={rate} min={0.5} max={2} step={0.1} display={`${rate.toFixed(1)}×`} onChange={setRate} />
              <Slider id="tts-pitch" label="Pitch" value={pitch} min={0} max={2} step={0.1} display={pitch.toFixed(1)} onChange={setPitch} />
              <Slider id="tts-volume" label="Volume" value={volume} min={0} max={1} step={0.05} display={`${Math.round(volume * 100)}%`} onChange={setVolume} />
              {active && <p className="tts-note">Changes to speed, pitch and volume apply from the next sentence.</p>}
            </div>

            <div className="tts-group">
              <h3>Privacy and limits</h3>
              <p className="tts-note">{voiceNote}</p>
              <p className="tts-note">Voice quality varies by browser, operating system and installed voices. This tool plays audio live and cannot save an audio file.</p>
            </div>
          </aside>
        </div>

        <style jsx global>{`
          .tts {
            --bg: #13161c;
            --panel: #1b1f27;
            --raised: #242a35;
            --line: #2f3643;
            --ink: #eceff4;
            --muted: #9aa4b5;
            --accent: #f4b860;
            --accent-ink: #1c1405;
            --danger: #ff9b92;
            display: grid;
            gap: 20px;
            padding: 24px;
            color: var(--ink);
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 20px;
            font-family: inherit;
            line-height: 1.5;
          }
          .tts *,
          .tts *::before,
          .tts *::after {
            box-sizing: border-box;
          }
          .tts-head {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 16px;
            flex-wrap: wrap;
          }
          .tts-head h2 {
            margin: 0 0 4px;
            font-size: 1.5rem;
            line-height: 1.2;
            letter-spacing: -0.01em;
            color: var(--ink);
          }
          .tts-head p {
            margin: 0;
            max-width: 60ch;
            color: var(--muted);
          }
          .tts-badge {
            padding: 6px 12px;
            border: 1px solid var(--line);
            border-radius: 999px;
            background: var(--panel);
            color: var(--muted);
            font-size: 0.85rem;
            white-space: nowrap;
          }
          .tts-badge.is-online {
            border-color: var(--accent);
            color: var(--accent);
          }
          .tts-layout {
            display: grid;
            grid-template-columns: minmax(0, 1.5fr) minmax(280px, 1fr);
            gap: 20px;
            align-items: start;
          }
          .tts-stage,
          .tts-panel {
            display: grid;
            gap: 14px;
            padding: 18px;
            background: var(--panel);
            border: 1px solid var(--line);
            border-radius: 16px;
          }
          .tts-sr {
            position: absolute;
            width: 1px;
            height: 1px;
            overflow: hidden;
            clip: rect(0 0 0 0);
            white-space: nowrap;
          }
          .tts-toolbar,
          .tts-presets {
            display: flex;
            flex-wrap: wrap;
            gap: 8px;
          }
          .tts-textarea,
          .tts-reader {
            width: 100%;
            min-height: 280px;
            max-height: 420px;
            padding: 16px;
            color: var(--ink);
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 12px;
            font: inherit;
            font-size: 1.05rem;
            line-height: 1.7;
          }
          .tts-textarea {
            display: block;
            resize: vertical;
          }
          .tts-textarea::placeholder {
            color: var(--muted);
          }
          .tts-reader {
            position: relative;
            overflow-y: auto;
          }
          .tts-reader p {
            margin: 0;
            white-space: pre-wrap;
            overflow-wrap: anywhere;
          }
          .tts-read {
            color: var(--muted);
          }
          .tts-now {
            color: var(--ink);
          }
          .tts-next {
            color: #c4cbd8;
            opacity: 0.75;
          }
          .tts-word {
            padding: 0 2px;
            margin: 0 -2px;
            color: var(--accent-ink);
            background: var(--accent);
            border-radius: 4px;
          }
          .tts-anchor {
            display: inline-block;
            width: 0;
            height: 1em;
          }
          .tts-meta {
            color: var(--muted);
            font-size: 0.875rem;
            font-variant-numeric: tabular-nums;
          }
          .tts-progress {
            height: 6px;
            overflow: hidden;
            background: var(--raised);
            border-radius: 999px;
          }
          .tts-progress span {
            display: block;
            height: 100%;
            background: var(--accent);
            border-radius: inherit;
            transition: width 0.25s linear;
          }
          .tts-transport {
            display: flex;
            align-items: center;
            gap: 10px;
            flex-wrap: wrap;
          }
          .tts button {
            font: inherit;
            cursor: pointer;
          }
          .tts button:disabled,
          .tts select:disabled {
            opacity: 0.45;
            cursor: not-allowed;
          }
          .tts-primary {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: 8px;
            min-width: 150px;
            height: 46px;
            padding: 0 22px;
            color: var(--accent-ink);
            background: var(--accent);
            border: 0;
            border-radius: 999px;
            font-weight: 600;
          }
          .tts-primary:not(:disabled):hover {
            filter: brightness(1.08);
          }
          .tts-icon-btn {
            display: inline-grid;
            place-items: center;
            width: 46px;
            height: 46px;
            color: var(--ink);
            background: var(--raised);
            border: 1px solid var(--line);
            border-radius: 50%;
          }
          .tts-icon-btn:not(:disabled):hover,
          .tts-chip:not(:disabled):hover {
            border-color: var(--muted);
          }
          .tts-chip {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            min-height: 36px;
            padding: 0 12px;
            color: var(--ink);
            background: var(--raised);
            border: 1px solid var(--line);
            border-radius: 999px;
            font-size: 0.875rem;
          }
          .tts-chip.is-on {
            color: var(--accent);
            border-color: var(--accent);
          }
          .tts-wide-chip {
            justify-content: center;
            width: 100%;
          }
          .tts-status {
            margin: 0;
            color: var(--muted);
            font-size: 0.9rem;
          }
          .tts-status.is-note {
            color: var(--danger);
          }
          .tts-group {
            display: grid;
            gap: 12px;
            padding-bottom: 16px;
            border-bottom: 1px solid var(--line);
          }
          .tts-group:last-child {
            padding-bottom: 0;
            border-bottom: 0;
          }
          .tts-group h3 {
            margin: 0;
            font-size: 1rem;
            color: var(--ink);
          }
          .tts-field {
            display: grid;
            gap: 6px;
          }
          .tts-field label,
          .tts-slider-head label {
            color: var(--muted);
            font-size: 0.875rem;
          }
          .tts select {
            width: 100%;
            height: 42px;
            padding: 0 10px;
            color: var(--ink);
            background: var(--bg);
            border: 1px solid var(--line);
            border-radius: 10px;
            font: inherit;
          }
          .tts-note {
            margin: 0;
            color: var(--muted);
            font-size: 0.85rem;
          }
          .tts-slider {
            display: grid;
            gap: 6px;
          }
          .tts-slider-head {
            display: flex;
            justify-content: space-between;
            gap: 8px;
          }
          .tts-slider-head output {
            color: var(--ink);
            font-variant-numeric: tabular-nums;
            font-weight: 600;
          }
          .tts-slider input[type="range"] {
            width: 100%;
            height: 20px;
            margin: 0;
            background: transparent;
            -webkit-appearance: none;
            appearance: none;
          }
          .tts-slider input[type="range"]::-webkit-slider-runnable-track {
            height: 6px;
            border-radius: 999px;
            background: linear-gradient(to right, var(--accent) var(--fill), var(--raised) var(--fill));
          }
          .tts-slider input[type="range"]::-moz-range-track {
            height: 6px;
            border-radius: 999px;
            background: var(--raised);
          }
          .tts-slider input[type="range"]::-moz-range-progress {
            height: 6px;
            border-radius: 999px;
            background: var(--accent);
          }
          .tts-slider input[type="range"]::-webkit-slider-thumb {
            -webkit-appearance: none;
            width: 18px;
            height: 18px;
            margin-top: -6px;
            background: var(--ink);
            border: 3px solid var(--bg);
            border-radius: 50%;
            box-shadow: 0 0 0 1px var(--muted);
          }
          .tts-slider input[type="range"]::-moz-range-thumb {
            width: 14px;
            height: 14px;
            background: var(--ink);
            border: 3px solid var(--bg);
            border-radius: 50%;
            box-shadow: 0 0 0 1px var(--muted);
          }
          .tts button:focus-visible,
          .tts select:focus-visible,
          .tts-textarea:focus-visible,
          .tts-reader:focus-visible,
          .tts-slider input:focus-visible {
            outline: 2px solid var(--accent);
            outline-offset: 2px;
          }
          @media (max-width: 860px) {
            .tts {
              padding: 16px;
            }
            .tts-layout {
              grid-template-columns: 1fr;
            }
            .tts-textarea,
            .tts-reader {
              min-height: 220px;
            }
          }
          @media (prefers-reduced-motion: reduce) {
            .tts-progress span {
              transition: none;
            }
          }
        `}</style>
      </div>
    </ToolShell>
  );
}