"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from "react";

/* -------------------------------------------------------------------------- */
/*  Data                                                                      */
/* -------------------------------------------------------------------------- */

type RoastLevel = "friendly" | "savage" | "chaotic";

const roastCollections: Record<RoastLevel, string[]> = {
  friendly: [
    "Your camera asked for a break after this photo.",
    "You look like the main character in a very relaxing documentary.",
    "Your confidence has its own Wi-Fi connection.",
    "This photo has more personality than a Monday morning.",
    "You look like you say 'one more episode' and mean five.",
    "Your vibe is 90% chill and 10% looking for snacks.",
    "Even your shadow looks like it needs a holiday.",
    "You have the energy of someone who waves at the wrong person.",
    "Your photo deserves a little round of applause.",
    "You look like you have 47 unread messages and zero regrets.",
    "Your face says professional nap enthusiast.",
    "You are proof that confidence is a renewable resource.",
    "You look like you could turn a trip to the shop into an adventure.",
    "Your selfie game is doing its best, and we respect that.",
    "You have the energy of a person who forgets why they entered a room.",
    "Your hairstyle has more plans than your calendar.",
    "You look like your alarm clock has given up negotiating.",
    "Your vibe is like a warm cup of tea with questionable timing.",
    "You are not late; you are operating on a different time zone.",
    "Your camera roll is probably 80% accidental screenshots.",
  ],
  savage: [
    "Your confidence is impressive considering the evidence.",
    "This photo has the energy of a software update nobody requested.",
    "Your mirror deserves hazard pay.",
    "You look like you click 'Remind me tomorrow' for six straight months.",
    "Your hairstyle looks like it lost a bet.",
    "Even your front camera tried to switch to the rear one.",
    "You bring a whole new meaning to the phrase 'rough draft'.",
    "Your selfie has been reported for suspicious activity.",
    "You look like your phone battery is permanently at 2%.",
    "Your fashion sense is buffering. Please wait.",
    "If awkwardness were an Olympic sport, you'd be the opening ceremony.",
    "Your photo has more plot twists than a soap opera.",
    "You look like you argue with autocorrect and still lose.",
    "Your barber probably says 'trust the process' a lot.",
    "Your camera needs a software patch after this.",
    "You have the energy of a password that keeps getting rejected.",
    "Your reflection just requested a second opinion.",
    "This look is sponsored by questionable decisions.",
    "You look like you skip tutorials and then blame the game.",
    "Your style called. It wants a meeting with management.",
  ],
  chaotic: [
    "BREAKING: Local camera files a formal complaint.",
    "Your selfie just made the loading spinner give up.",
    "NASA called. They want to study the confidence-to-evidence ratio.",
    "This photo has enough chaos to power a small city.",
    "Your reflection has entered witness protection.",
    "A team of scientists is still trying to explain this energy.",
    "Your camera roll needs a crisis management team.",
    "This is not a selfie. This is a surprise inspection.",
    "The pixels have unionised and are demanding better conditions.",
    "Your mirror just switched to dark mode.",
    "Even autocorrect doesn't know what to say.",
    "Your vibe has been classified as an unexplained phenomenon.",
    "The camera took this personally.",
    "Somewhere, a portrait photographer just felt a disturbance.",
    "Your confidence has escaped containment. Repeat: escaped containment.",
    "This photo has been forwarded to the Department of Unexpected Events.",
    "The lighting saw the assignment and resigned.",
    "Your selfie just unlocked a secret difficulty level.",
    "A thousand pixels walked out in protest.",
    "The universe is still processing this upload.",
  ],
};

const levelInfo: Record<
  RoastLevel,
  {
    label: string;
    emoji: string;
    description: string;
    accent: string;
    accentDeep: string;
    scoreRange: [number, number];
  }
> = {
  friendly: {
    label: "Friendly",
    emoji: "😊",
    description: "Playful jokes, no hard feelings.",
    accent: "#f59e0b",
    accentDeep: "#d97706",
    scoreRange: [35, 68],
  },
  savage: {
    label: "Savage",
    emoji: "😈",
    description: "A little sharper. You asked for it.",
    accent: "#ff5a1f",
    accentDeep: "#e83d18",
    scoreRange: [62, 90],
  },
  chaotic: {
    label: "Chaotic",
    emoji: "💀",
    description: "Maximum comedy chaos.",
    accent: "#e11d74",
    accentDeep: "#be123c",
    scoreRange: [80, 100],
  },
};

const LEVELS = Object.keys(levelInfo) as RoastLevel[];
const ROAST_COUNT = 5;
const MAX_FILE_BYTES = 8 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"];

type SavedRoast = { text: string; level: RoastLevel };

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

function shuffle<T>(items: T[]): T[] {
  // Fisher–Yates: unbiased, unlike sort(() => Math.random() - 0.5)
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function randomBetween(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function scoreLabel(score: number) {
  if (score >= 95) return "Legendary burn";
  if (score >= 85) return "Third-degree";
  if (score >= 70) return "Well done";
  if (score >= 55) return "Medium";
  return "Lightly toasted";
}

function formatShare(
  roasts: string[],
  level: RoastLevel,
  name: string,
  score: number
) {
  const who = name.trim() ? `${name.trim()} got roasted` : "I just got roasted";
  return [
    `🔥 ${who} (${levelInfo[level].label} mode · ${score}/100)`,
    "",
    ...roasts.map((roast, i) => `${i + 1}. ${roast}`),
    "",
    "Try Roast My Profile on ToolsAB!",
  ].join("\n");
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function renderShareCard(opts: {
  roasts: string[];
  level: RoastLevel;
  name: string;
  score: number;
  photo: string | null;
}): Promise<Blob | null> {
  const { roasts, level, name, score, photo } = opts;
  const info = levelInfo[level];
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const font = `-apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;

  // Background
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#14100e");
  bg.addColorStop(1, "#241512");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W * 0.85, 0, 0, W * 0.85, 0, 700);
  glow.addColorStop(0, `${info.accent}55`);
  glow.addColorStop(1, "transparent");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Avatar
  let headerX = 80;
  if (photo) {
    try {
      const img = await loadImage(photo);
      const size = 150;
      const cx = 80 + size / 2;
      const cy = 110 + size / 2;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
      ctx.clip();
      const scale = Math.max(size / img.width, size / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, cx - dw / 2, cy - dh / 2, dw, dh);
      ctx.restore();
      ctx.lineWidth = 6;
      ctx.strokeStyle = info.accent;
      ctx.beginPath();
      ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
      ctx.stroke();
      headerX = 80 + size + 36;
    } catch {
      /* photo failed to draw; continue without it */
    }
  }

  ctx.fillStyle = "#ffffff";
  ctx.font = `800 58px ${font}`;
  ctx.fillText(name.trim() ? name.trim().slice(0, 22) : "Roasted", headerX, 165);
  ctx.fillStyle = info.accent;
  ctx.font = `700 30px ${font}`;
  ctx.fillText(
    `${info.emoji} ${info.label} mode  ·  ${score}/100  ·  ${scoreLabel(score)}`,
    headerX,
    215
  );

  // Roasts
  let y = 340;
  ctx.textBaseline = "alphabetic";
  roasts.forEach((roast, i) => {
    ctx.font = `600 38px ${font}`;
    const lines = wrapLines(ctx, roast, W - 80 * 2 - 100);
    const blockH = lines.length * 52 + 44;

    ctx.fillStyle = "rgba(255,255,255,0.06)";
    ctx.beginPath();
    ctx.roundRect(80, y, W - 160, blockH, 22);
    ctx.fill();

    ctx.fillStyle = info.accent;
    ctx.font = `800 34px ${font}`;
    ctx.fillText(String(i + 1), 112, y + 62);

    ctx.fillStyle = "#f5efeb";
    ctx.font = `600 38px ${font}`;
    lines.forEach((line, li) => ctx.fillText(line, 172, y + 62 + li * 52));

    y += blockH + 22;
  });

  // Footer
  ctx.fillStyle = "rgba(255,255,255,0.5)";
  ctx.font = `600 28px ${font}`;
  ctx.fillText("Roast My Profile · ToolsAB", 80, H - 70);

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export default function RoastMyProfile() {
  const [level, setLevel] = useState<RoastLevel>("savage");
  const [name, setName] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const [roasts, setRoasts] = useState<string[]>([]);
  const [score, setScore] = useState(0);
  const [hasGenerated, setHasGenerated] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [saved, setSaved] = useState<SavedRoast[]>([]);
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "error" } | null>(
    null
  );
  const [generation, setGeneration] = useState(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const generateTimer = useRef<number | null>(null);
  const usedRoasts = useRef<Record<RoastLevel, Set<string>>>({
    friendly: new Set(),
    savage: new Set(),
    chaotic: new Set(),
  });

  const info = levelInfo[level];

  const notify = useCallback((text: string, tone: "ok" | "error" = "ok") => {
    setMessage({ text, tone });
  }, []);

  /* ---- effects ---------------------------------------------------------- */

  useEffect(() => {
    return () => {
      if (photo) URL.revokeObjectURL(photo);
    };
  }, [photo]);

  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(() => setMessage(null), 2800);
    return () => window.clearTimeout(timer);
  }, [message]);

  useEffect(() => {
    return () => {
      if (generateTimer.current) window.clearTimeout(generateTimer.current);
    };
  }, []);

  /* ---- roast picking ---------------------------------------------------- */

  function drawRoasts(selectedLevel: RoastLevel, count: number, exclude: string[] = []) {
    const collection = roastCollections[selectedLevel];
    const used = usedRoasts.current[selectedLevel];

    let available = collection.filter((r) => !used.has(r) && !exclude.includes(r));
    if (available.length < count) {
      // Start a fresh cycle only once the unused jokes run out.
      used.clear();
      available = collection.filter((r) => !exclude.includes(r));
    }

    const picked = shuffle(available).slice(0, count);
    picked.forEach((r) => used.add(r));
    return picked;
  }

  /* ---- photo handling --------------------------------------------------- */

  function acceptFile(file: File | undefined | null) {
    if (!file) return;

    if (!ACCEPTED_TYPES.includes(file.type)) {
      notify("Choose a JPG, PNG or WEBP image.", "error");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      notify("Choose an image smaller than 8 MB.", "error");
      return;
    }

    setPhoto(URL.createObjectURL(file));
    setFileName(file.name);
    setRoasts([]);
    setHasGenerated(false);
    notify("Photo added.");
  }

  function handlePhotoChange(event: ChangeEvent<HTMLInputElement>) {
    acceptFile(event.target.files?.[0]);
    event.target.value = "";
  }

  function handleDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setIsDragging(false);
    acceptFile(event.dataTransfer.files?.[0]);
  }

  function removePhoto() {
    setPhoto(null);
    setFileName("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  /* ---- actions ---------------------------------------------------------- */

  function generateRoasts() {
    if (isGenerating) return;
    setIsGenerating(true);
    setMessage(null);

    generateTimer.current = window.setTimeout(() => {
      setRoasts(drawRoasts(level, ROAST_COUNT));
      setScore(randomBetween(...info.scoreRange));
      setGeneration((g) => g + 1);
      setHasGenerated(true);
      setIsGenerating(false);
    }, photo ? 1100 : 600);
  }

  function rerollOne(index: number) {
    const [fresh] = drawRoasts(level, 1, roasts);
    if (!fresh) return;
    setRoasts((prev) => prev.map((r, i) => (i === index ? fresh : r)));
  }

  async function copyText(text: string, successMessage: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify(successMessage);
    } catch {
      notify("Couldn't copy automatically. Select the text and copy it.", "error");
    }
  }

  function copyAll() {
    if (!roasts.length) return;
    void copyText(formatShare(roasts, level, name, score), "Roasts copied.");
  }

  async function shareRoasts() {
    if (!roasts.length) return;
    const text = formatShare(roasts, level, name, score);

    if (navigator.share) {
      try {
        await navigator.share({ title: "Roast My Profile", text });
      } catch {
        /* cancelling the share sheet isn't an error */
      }
    } else {
      void copyText(text, "Sharing isn't available here, so the roasts were copied.");
    }
  }

  async function downloadCard() {
    if (!roasts.length) return;
    try {
      const blob = await renderShareCard({ roasts, level, name, score, photo });
      if (!blob) throw new Error("no blob");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `roast-${level}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify("Image saved.");
    } catch {
      notify("Couldn't create the image in this browser.", "error");
    }
  }

  function toggleSave(text: string) {
    setSaved((prev) =>
      prev.some((s) => s.text === text)
        ? prev.filter((s) => s.text !== text)
        : [...prev, { text, level }]
    );
  }

  function copySaved() {
    if (!saved.length) return;
    const text = [
      "🔥 My favorite roasts",
      "",
      ...saved.map((s, i) => `${i + 1}. ${s.text}`),
      "",
      "From Roast My Profile on ToolsAB",
    ].join("\n");
    void copyText(text, "Saved roasts copied.");
  }

  function resetTool() {
    if (generateTimer.current) window.clearTimeout(generateTimer.current);
    removePhoto();
    setName("");
    setLevel("savage");
    setRoasts([]);
    setSaved([]);
    setScore(0);
    setHasGenerated(false);
    setIsGenerating(false);
    setMessage(null);
    usedRoasts.current = {
      friendly: new Set(),
      savage: new Set(),
      chaotic: new Set(),
    };
  }

  const savedSet = useMemo(() => new Set(saved.map((s) => s.text)), [saved]);
  const displayName = name.trim();

  /* ---- render ----------------------------------------------------------- */

  return (
    <div
      className="rmp"
      style={
        {
          "--accent": info.accent,
          "--accent-deep": info.accentDeep,
        } as React.CSSProperties
      }
    >
      <style>{css}</style>

      {/* Header */}
      <header className="rmp-header">
        <span className="rmp-pill">
          <span className="rmp-pill-dot" aria-hidden="true" />
          Comedy roasts, no sign-up
        </span>
        <h2 className="rmp-title">Roast My Profile</h2>
        <p className="rmp-lead">
          Add a photo and a name if you like, pick how hard to go, and get five
          roasts you can copy, save or turn into an image.
        </p>
      </header>

      <div className="rmp-grid">
        {/* Left: inputs */}
        <section className="rmp-card" aria-labelledby="rmp-photo-h">
          <div className="rmp-card-head">
            <div>
              <h3 id="rmp-photo-h" className="rmp-h3">
                Your photo
              </h3>
              <p className="rmp-muted">Optional. JPG, PNG or WEBP, up to 8 MB.</p>
            </div>
            {photo && (
              <button type="button" className="rmp-link-danger" onClick={removePhoto}>
                Remove
              </button>
            )}
          </div>

          {photo ? (
            <div className="rmp-photo-ready">
              <div className={`rmp-avatar ${isGenerating ? "is-scanning" : ""}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo} alt="Preview of your uploaded photo" />
                <span className="rmp-scan" aria-hidden="true" />
              </div>
              <div className="rmp-photo-meta">
                <strong>Photo ready</strong>
                <span className="rmp-muted rmp-wrap">{fileName}</span>
                <button
                  type="button"
                  className="rmp-btn rmp-btn-ghost rmp-btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Change photo
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className={`rmp-drop ${isDragging ? "is-dragging" : ""}`}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
            >
              <span className="rmp-drop-icon" aria-hidden="true">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M5 15v3a2 2 0 002 2h10a2 2 0 002-2v-3"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              <strong>Drop a photo here</strong>
              <span className="rmp-muted">or click to browse your device</span>
            </button>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={handlePhotoChange}
            hidden
          />

          <label className="rmp-field" htmlFor="rmp-name">
            <span className="rmp-label">Name or nickname</span>
            <input
              id="rmp-name"
              className="rmp-input"
              type="text"
              value={name}
              maxLength={24}
              placeholder="Shown on your results and image"
              onChange={(e) => setName(e.target.value)}
              autoComplete="off"
            />
          </label>

          <p className="rmp-fine">
            Your photo stays in your browser as a local preview. It isn&apos;t
            analysed or uploaded.
          </p>
        </section>

        {/* Right: level + CTA */}
        <section className="rmp-card rmp-card-level" aria-labelledby="rmp-level-h">
          <h3 id="rmp-level-h" className="rmp-h3">
            Roast level
          </h3>
          <p className="rmp-muted" style={{ marginBottom: 16 }}>
            How much comedy can you handle?
          </p>

          <div className="rmp-levels" role="radiogroup" aria-label="Roast level">
            {LEVELS.map((key) => {
              const item = levelInfo[key];
              const selected = level === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`rmp-level ${selected ? "is-selected" : ""}`}
                  style={
                    {
                      "--lv": item.accent,
                    } as React.CSSProperties
                  }
                  onClick={() => {
                    setLevel(key);
                    setRoasts([]);
                    setHasGenerated(false);
                  }}
                >
                  <span className="rmp-level-emoji" aria-hidden="true">
                    {item.emoji}
                  </span>
                  <span className="rmp-level-text">
                    <strong>{item.label}</strong>
                    <span>{item.description}</span>
                  </span>
                  <span className="rmp-level-check" aria-hidden="true" />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className="rmp-btn rmp-btn-primary"
            onClick={generateRoasts}
            disabled={isGenerating}
          >
            {isGenerating
              ? photo
                ? "Scanning for material..."
                : "Preparing your roasts..."
              : hasGenerated
              ? "Roast me again"
              : "Roast me now"}
          </button>
        </section>
      </div>

      {/* Results */}
      {hasGenerated && (
        <section
          key={generation}
          className="rmp-card rmp-results"
          aria-live="polite"
          aria-labelledby="rmp-results-h"
        >
          <div className="rmp-results-top">
            <div className="rmp-results-id">
              {photo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img className="rmp-mini-avatar" src={photo} alt="" />
              )}
              <div>
                <h3 id="rmp-results-h" className="rmp-h3 rmp-h3-lg">
                  {displayName ? `${displayName}, you're toast` : "Five fresh roasts"}
                </h3>
                <p className="rmp-muted">
                  {info.label} mode · {scoreLabel(score)}
                </p>
              </div>
            </div>

            <div className="rmp-meter" role="img" aria-label={`Burn score ${score} out of 100`}>
              <div className="rmp-meter-row">
                <span className="rmp-meter-num">{score}</span>
                <span className="rmp-meter-of">/100 burn</span>
              </div>
              <div className="rmp-meter-track">
                <div className="rmp-meter-fill" style={{ width: `${score}%` }} />
              </div>
            </div>
          </div>

          <ol className="rmp-list">
            {roasts.map((roast, index) => {
              const isSaved = savedSet.has(roast);
              return (
                <li
                  key={`${generation}-${index}-${roast}`}
                  className="rmp-item"
                  style={{ animationDelay: `${index * 70}ms` }}
                >
                  <span className="rmp-item-num">{index + 1}</span>
                  <p className="rmp-item-text">{roast}</p>
                  <div className="rmp-item-actions">
                    <button
                      type="button"
                      className={`rmp-icon ${isSaved ? "is-on" : ""}`}
                      aria-pressed={isSaved}
                      aria-label={isSaved ? "Remove from saved" : "Save this roast"}
                      title={isSaved ? "Unsave" : "Save"}
                      onClick={() => toggleSave(roast)}
                    >
                      <svg width="17" height="17" viewBox="0 0 24 24" fill={isSaved ? "currentColor" : "none"}>
                        <path
                          d="M12 20.5s-7.5-4.6-9.2-9.4C1.6 7.700 3.700 4.500 7 4.500c2 0 3.500 1.100 5 3 1.500-1.900 3-3 5-3 3.300 0 5.400 3.200 4.200 6.600-1.700 4.800-9.200 9.400-9.200 9.400z"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className="rmp-icon"
                      aria-label="Copy this roast"
                      title="Copy"
                      onClick={() => copyText(roast, "Roast copied.")}
                    >
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
                        <rect x="9" y="9" width="11" height="11" rx="2.500" stroke="currentColor" strokeWidth="1.800" />
                        <path d="M5 15V6a2 2 0 012-2h9" stroke="currentColor" strokeWidth="1.800" strokeLinecap="round" />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className="rmp-icon"
                      aria-label="Swap for a different roast"
                      title="Swap"
                      onClick={() => rerollOne(index)}
                    >
                      <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
                        <path
                          d="M20 11a8 8 0 00-14.500-4M4 5v3.500h3.500M4 13a8 8 0 0014.500 4M20 19v-3.500h-3.500"
                          stroke="currentColor"
                          strokeWidth="1.800"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>

          <div className="rmp-actions">
            <button type="button" className="rmp-btn rmp-btn-ghost" onClick={copyAll}>
              Copy all
            </button>
            <button type="button" className="rmp-btn rmp-btn-ghost" onClick={downloadCard}>
              Save as image
            </button>
            <button type="button" className="rmp-btn rmp-btn-dark" onClick={shareRoasts}>
              Share
            </button>
          </div>

          <button
            type="button"
            className="rmp-btn rmp-btn-soft"
            onClick={generateRoasts}
            disabled={isGenerating}
          >
            {isGenerating ? "Preparing..." : "Generate five more"}
          </button>
        </section>
      )}

      {/* Saved */}
      {saved.length > 0 && (
        <section className="rmp-card rmp-saved" aria-labelledby="rmp-saved-h">
          <div className="rmp-card-head">
            <div>
              <h3 id="rmp-saved-h" className="rmp-h3">
                Saved roasts ({saved.length})
              </h3>
              <p className="rmp-muted">Kept while this page is open.</p>
            </div>
            <button type="button" className="rmp-btn rmp-btn-ghost rmp-btn-sm" onClick={copySaved}>
              Copy saved
            </button>
          </div>
          <ul className="rmp-saved-list">
            {saved.map((s) => (
              <li key={s.text} className="rmp-saved-item">
                <span aria-hidden="true">{levelInfo[s.level].emoji}</span>
                <span className="rmp-saved-text">{s.text}</span>
                <button
                  type="button"
                  className="rmp-icon"
                  aria-label="Remove saved roast"
                  onClick={() => toggleSave(s.text)}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                    <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Toast */}
      <div className="rmp-toast-wrap" role="status" aria-live="polite">
        {message && (
          <div className={`rmp-toast ${message.tone === "error" ? "is-error" : ""}`}>
            {message.text}
          </div>
        )}
      </div>

      <p className="rmp-fine rmp-center">
        Just for fun. These are randomly picked jokes, not judgements about you
        or anyone else. Keep it playful.
      </p>

      <button type="button" className="rmp-reset" onClick={resetTool}>
        Reset tool
      </button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Styles                                                                    */
/* -------------------------------------------------------------------------- */

const css = `
.rmp {
  --bg-card: #ffffff;
  --bg-soft: #f6f4f2;
  --bg-input: #ffffff;
  --line: #e8e3df;
  --text: #1c1917;
  --text-2: #6b625b;
  --shadow: 0 1px 2px rgba(28,25,23,.04), 0 12px 32px -12px rgba(28,25,23,.12);
  width: 100%;
  max-width: 880px;
  margin: 0 auto;
  color: var(--text);
  font-family: inherit;
  display: grid;
  gap: 18px;
  box-sizing: border-box;
}
.rmp *, .rmp *::before, .rmp *::after { box-sizing: border-box; }

@media (prefers-color-scheme: dark) {
  .rmp {
    --bg-card: #1a1614;
    --bg-soft: #221d1a;
    --bg-input: #14110f;
    --line: #2f2824;
    --text: #f5efeb;
    --text-2: #a39a92;
    --shadow: 0 1px 2px rgba(0,0,0,.3), 0 18px 40px -16px rgba(0,0,0,.6);
  }
}
:is(.dark, [data-theme="dark"]) .rmp {
  --bg-card: #1a1614;
  --bg-soft: #221d1a;
  --bg-input: #14110f;
  --line: #2f2824;
  --text: #f5efeb;
  --text-2: #a39a92;
  --shadow: 0 1px 2px rgba(0,0,0,.3), 0 18px 40px -16px rgba(0,0,0,.6);
}

.rmp button { font-family: inherit; }
.rmp button:focus-visible,
.rmp input:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

/* Header */
.rmp-header { text-align: center; padding: 8px 0 6px; }
.rmp-pill {
  display: inline-flex; align-items: center; gap: 8px;
  padding: 6px 13px; border-radius: 999px;
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  color: var(--accent);
  font-size: 13px; font-weight: 650;
  transition: background .3s, color .3s;
}
.rmp-pill-dot {
  width: 7px; height: 7px; border-radius: 50%; background: var(--accent);
  box-shadow: 0 0 0 0 var(--accent);
  animation: rmp-ping 2.4s ease-out infinite;
}
.rmp-title {
  font-size: clamp(34px, 7vw, 56px);
  line-height: 1.04; letter-spacing: -.045em; font-weight: 850;
  margin: 18px 0 12px;
}
.rmp-lead {
  max-width: 520px; margin: 0 auto;
  color: var(--text-2); font-size: 16px; line-height: 1.6;
}

/* Layout */
.rmp-grid { display: grid; gap: 18px; grid-template-columns: 1fr; }
@media (min-width: 760px) {
  .rmp-grid { grid-template-columns: 1.05fr .95fr; align-items: stretch; }
  .rmp-card-level { display: flex; flex-direction: column; }
  .rmp-card-level .rmp-btn-primary { margin-top: auto; }
}

.rmp-card {
  background: var(--bg-card);
  border: 1px solid var(--line);
  border-radius: 22px;
  padding: 22px;
  box-shadow: var(--shadow);
}
.rmp-card-head {
  display: flex; justify-content: space-between; align-items: flex-start;
  gap: 12px; margin-bottom: 16px;
}
.rmp-h3 { font-size: 18px; margin: 0; font-weight: 780; letter-spacing: -.015em; }
.rmp-h3-lg { font-size: 22px; letter-spacing: -.025em; }
.rmp-muted { color: var(--text-2); font-size: 14px; line-height: 1.5; margin: 3px 0 0; }
.rmp-fine { color: var(--text-2); font-size: 12.5px; line-height: 1.6; margin: 14px 0 0; }
.rmp-center { text-align: center; margin: 0 6px; }
.rmp-wrap { overflow-wrap: anywhere; }

/* Dropzone */
.rmp-drop {
  width: 100%; min-height: 170px; padding: 20px;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  border-radius: 16px; cursor: pointer;
  border: 1.5px dashed var(--line);
  background: var(--bg-soft); color: var(--text);
  transition: border-color .2s, background .2s, transform .2s;
}
.rmp-drop:hover, .rmp-drop.is-dragging {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 7%, var(--bg-soft));
}
.rmp-drop.is-dragging { transform: scale(1.01); }
.rmp-drop-icon {
  display: grid; place-items: center; width: 52px; height: 52px; border-radius: 16px;
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  color: var(--accent); margin-bottom: 6px;
}

/* Photo ready */
.rmp-photo-ready {
  display: flex; align-items: center; gap: 16px; flex-wrap: wrap;
  padding: 14px; border-radius: 16px; background: var(--bg-soft);
}
.rmp-avatar {
  position: relative; width: 116px; height: 116px; border-radius: 18px; overflow: hidden;
  border: 1px solid var(--line); flex-shrink: 0;
}
.rmp-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
.rmp-scan {
  position: absolute; left: 0; right: 0; top: 0; height: 38%; opacity: 0;
  background: linear-gradient(to bottom, transparent, color-mix(in srgb, var(--accent) 55%, transparent), transparent);
  border-bottom: 2px solid var(--accent);
}
.rmp-avatar.is-scanning .rmp-scan { opacity: 1; animation: rmp-scan 1.1s ease-in-out infinite; }
.rmp-photo-meta { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 4px; align-items: flex-start; }
.rmp-photo-meta strong { font-size: 15px; }

/* Field */
.rmp-field { display: block; margin-top: 16px; }
.rmp-label { display: block; font-size: 13px; font-weight: 650; margin-bottom: 7px; }
.rmp-input {
  width: 100%; padding: 12px 14px; font-size: 15px; font-family: inherit;
  color: var(--text); background: var(--bg-input);
  border: 1px solid var(--line); border-radius: 12px;
  transition: border-color .2s, box-shadow .2s;
}
.rmp-input::placeholder { color: var(--text-2); opacity: .8; }
.rmp-input:hover { border-color: color-mix(in srgb, var(--text-2) 50%, var(--line)); }
.rmp-input:focus { border-color: var(--accent); box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent) 16%, transparent); outline: none; }

/* Levels */
.rmp-levels { display: grid; gap: 10px; margin-bottom: 18px; }
.rmp-level {
  position: relative; display: flex; align-items: center; gap: 14px;
  width: 100%; padding: 14px 16px; text-align: left; cursor: pointer;
  border-radius: 16px; border: 1px solid var(--line);
  background: var(--bg-card); color: var(--text);
  transition: border-color .2s, background .2s, box-shadow .2s;
}
.rmp-level:hover { border-color: color-mix(in srgb, var(--lv) 55%, var(--line)); }
.rmp-level.is-selected {
  border-color: var(--lv);
  background: color-mix(in srgb, var(--lv) 8%, var(--bg-card));
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--lv) 14%, transparent);
}
.rmp-level-emoji {
  display: grid; place-items: center; width: 44px; height: 44px; font-size: 24px;
  border-radius: 13px; background: var(--bg-soft); flex-shrink: 0;
}
.rmp-level-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.rmp-level-text strong { font-size: 15px; }
.rmp-level-text span { font-size: 13px; color: var(--text-2); line-height: 1.4; }
.rmp-level-check {
  width: 20px; height: 20px; border-radius: 50%; flex-shrink: 0;
  border: 1.5px solid var(--line);
  transition: all .2s;
}
.rmp-level.is-selected .rmp-level-check {
  border-color: var(--lv);
  background: var(--lv);
  box-shadow: inset 0 0 0 4px var(--bg-card);
}

/* Buttons */
.rmp-btn {
  border: 0; border-radius: 14px; padding: 13px 18px;
  font-size: 15px; font-weight: 700; cursor: pointer; width: 100%;
  transition: transform .15s ease, opacity .15s ease, background .2s, box-shadow .2s;
}
.rmp-btn:active:not(:disabled) { transform: scale(.985); }
.rmp-btn:disabled { cursor: wait; opacity: .7; }
.rmp-btn-primary {
  padding: 17px 20px; font-size: 17px; color: #fff;
  background: linear-gradient(135deg, var(--accent), var(--accent-deep));
  box-shadow: 0 10px 24px -8px color-mix(in srgb, var(--accent) 70%, transparent);
}
.rmp-btn-primary:hover:not(:disabled) { transform: translateY(-1px); box-shadow: 0 14px 28px -8px color-mix(in srgb, var(--accent) 75%, transparent); }
.rmp-btn-ghost {
  background: var(--bg-soft); color: var(--text); border: 1px solid var(--line);
}
.rmp-btn-ghost:hover { border-color: var(--accent); }
.rmp-btn-dark { background: var(--text); color: var(--bg-card); }
.rmp-btn-dark:hover { opacity: .88; }
.rmp-btn-soft {
  margin-top: 10px; color: var(--accent);
  background: color-mix(in srgb, var(--accent) 9%, transparent);
  border: 1px solid color-mix(in srgb, var(--accent) 25%, transparent);
}
.rmp-btn-sm { width: auto; padding: 8px 12px; font-size: 13px; margin-top: 6px; }
.rmp-link-danger {
  border: 0; background: transparent; color: #dc2626; cursor: pointer;
  font-size: 13px; font-weight: 700; padding: 6px 8px; border-radius: 8px;
}
.rmp-link-danger:hover { background: rgba(220,38,38,.08); }

/* Results */
.rmp-results { animation: rmp-rise .45s cubic-bezier(.2,.8,.2,1); }
.rmp-results-top {
  display: flex; justify-content: space-between; align-items: center;
  gap: 18px; flex-wrap: wrap; margin-bottom: 18px;
}
.rmp-results-id { display: flex; align-items: center; gap: 14px; min-width: 0; }
.rmp-mini-avatar { width: 52px; height: 52px; border-radius: 50%; object-fit: cover; border: 2px solid var(--accent); }
.rmp-meter { min-width: 170px; flex: 0 1 220px; }
.rmp-meter-row { display: flex; align-items: baseline; gap: 6px; margin-bottom: 7px; }
.rmp-meter-num { font-size: 32px; font-weight: 850; letter-spacing: -.04em; color: var(--accent); line-height: 1; }
.rmp-meter-of { font-size: 13px; color: var(--text-2); font-weight: 600; }
.rmp-meter-track { height: 8px; border-radius: 999px; background: var(--bg-soft); border: 1px solid var(--line); overflow: hidden; }
.rmp-meter-fill {
  height: 100%; border-radius: 999px;
  background: linear-gradient(90deg, var(--accent), var(--accent-deep));
  transform-origin: left; animation: rmp-grow .9s cubic-bezier(.2,.8,.2,1);
}

.rmp-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; }
.rmp-item {
  display: flex; align-items: flex-start; gap: 13px; padding: 14px;
  border-radius: 15px; background: var(--bg-soft); border: 1px solid var(--line);
  animation: rmp-rise .45s cubic-bezier(.2,.8,.2,1) both;
}
.rmp-item-num {
  flex-shrink: 0; display: grid; place-items: center;
  width: 30px; height: 30px; border-radius: 10px;
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--accent); font-weight: 800; font-size: 13px;
}
.rmp-item-text { margin: 4px 0 0; font-size: 15.5px; line-height: 1.55; flex: 1; min-width: 0; }
.rmp-item-actions { display: flex; gap: 2px; flex-shrink: 0; }
.rmp-icon {
  display: grid; place-items: center; width: 34px; height: 34px;
  border: 0; border-radius: 10px; background: transparent; color: var(--text-2); cursor: pointer;
  transition: background .15s, color .15s;
}
.rmp-icon:hover { background: var(--bg-card); color: var(--text); }
.rmp-icon.is-on { color: var(--accent); }

.rmp-actions { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-top: 18px; }
@media (max-width: 520px) {
  .rmp-actions { grid-template-columns: 1fr; }
  .rmp-item { flex-wrap: wrap; }
  .rmp-item-actions { margin-left: 43px; }
}

/* Saved */
.rmp-saved-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.rmp-saved-item {
  display: flex; align-items: center; gap: 10px; padding: 10px 10px 10px 14px;
  border-radius: 12px; background: var(--bg-soft); border: 1px solid var(--line); font-size: 14.5px;
}
.rmp-saved-text { flex: 1; min-width: 0; line-height: 1.5; }

/* Toast */
.rmp-toast-wrap {
  position: sticky; bottom: 16px; z-index: 5; display: flex; justify-content: center;
  pointer-events: none; min-height: 0;
}
.rmp-toast {
  padding: 12px 18px; border-radius: 13px; font-size: 14px; font-weight: 600;
  background: #1c1917; color: #fff; box-shadow: 0 12px 30px rgba(0,0,0,.25);
  animation: rmp-rise .25s ease;
}
.rmp-toast.is-error { background: #b91c1c; }

.rmp-reset {
  justify-self: center; border: 0; background: transparent; cursor: pointer;
  color: var(--text-2); font-size: 13px; padding: 8px 12px; border-radius: 8px;
}
.rmp-reset:hover { color: var(--text); background: var(--bg-soft); }

/* Motion */
@keyframes rmp-rise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }
@keyframes rmp-grow { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes rmp-scan { 0% { top: -38%; } 100% { top: 100%; } }
@keyframes rmp-ping {
  0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent) 55%, transparent); }
  70%, 100% { box-shadow: 0 0 0 9px transparent; }
}
@media (prefers-reduced-motion: reduce) {
  .rmp *, .rmp *::before, .rmp *::after {
    animation-duration: .001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: .001ms !important;
  }
}
`;