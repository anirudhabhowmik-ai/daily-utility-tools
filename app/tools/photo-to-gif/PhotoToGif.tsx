"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, DragEvent } from "react";
// gifenc ships no type declarations, so silence the implicit-any error here.
// @ts-ignore
import { GIFEncoder, quantize, applyPalette } from "gifenc";
import "./photo-to-gif.css";

/* ------------------------------------------------------------------ */
/*  Types & data                                                       */
/* ------------------------------------------------------------------ */

type Effect =
  | "zoom-in"
  | "zoom-out"
  | "shake"
  | "bounce"
  | "swing"
  | "spin"
  | "flash"
  | "glitch"
  | "neon"
  | "pulse"
  | "cinematic"
  | "vhs"
  | "pixelate"
  | "wave"
  | "color-cycle"
  | "retro"
  // advanced
  | "ken-burns"
  | "jelly"
  | "tilt-3d"
  | "rgb-split"
  | "ripple"
  | "kaleidoscope"
  | "snow"
  | "sparkle"
  | "light-leak"
  | "hologram"
  | "coin-flip"
  | "speed-zoom"
  | "slide-bands"
  | "swirl"
  | "dream"
  | "rain"
  | "confetti"
  | "bokeh"
  | "night-vision"
  | "pop-art"
  | "shatter"
  | "old-tv"
  | "comic"
  | "sketch"
  | "thermal"
  | "duotone"
  | "polaroid"
  | "mirror"
  | "fisheye"
  | "earthquake";

type Category = "all" | "motion" | "light" | "retro" | "advanced";
type Direction = "forward" | "reverse" | "boomerang";
type FitMode = "fit" | "fill";
type CaptionPos = "top" | "bottom";
type SettingsTab = "motion" | "look" | "caption" | "output";
type ViewTab = "preview" | "result";

interface Template {
  id: Effect;
  name: string;
  description: string;
  icon: string;
  category: Exclude<Category, "all">;
  direction: Direction;
  isNew?: boolean;
}

interface Options {
  duration: number; // seconds
  fps: number; // 10 | 15 | 20
  intensity: number; // percent
  direction: Direction;
  loopOnce: boolean;
  fit: FitMode;
  background: string;
  captionText: string;
  captionPos: CaptionPos;
  captionSize: number;
  captionColor: string;
  size: number; // longest side in px
  colors: number; // palette size
}

interface Source {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
}

interface Result {
  url: string;
  bytes: number;
  w: number;
  h: number;
  frames: number;
  durationMs: number;
  signature: string;
}

const templates: Template[] = [
  { id: "zoom-in", name: "Zoom In", description: "Slow cinematic push towards your photo", icon: "🔍", category: "motion", direction: "boomerang" },
  { id: "zoom-out", name: "Zoom Out", description: "A smooth pull-back reveal", icon: "↘️", category: "motion", direction: "boomerang" },
  { id: "shake", name: "Shake", description: "A quick, energetic shake", icon: "📳", category: "motion", direction: "forward" },
  { id: "bounce", name: "Bounce", description: "Your photo hops with a little squash", icon: "🏀", category: "motion", direction: "forward" },
  { id: "swing", name: "Swing", description: "A playful side-to-side swing", icon: "↔️", category: "motion", direction: "forward" },
  { id: "spin", name: "Spin", description: "A full rotation in a loop", icon: "🌀", category: "motion", direction: "forward" },
  { id: "pulse", name: "Heart Pulse", description: "A lub-dub heartbeat pulse", icon: "💗", category: "motion", direction: "forward" },
  { id: "cinematic", name: "Cinematic", description: "Slow push, letterbox bars and grading", icon: "🎬", category: "motion", direction: "boomerang" },
  { id: "wave", name: "Wave", description: "A rippling water-like distortion", icon: "🌊", category: "motion", direction: "forward" },
  { id: "flash", name: "Flash", description: "Bright camera-style flashes", icon: "⚡", category: "light", direction: "forward" },
  { id: "neon", name: "Neon Glow", description: "A pulsing neon glow and frame", icon: "💜", category: "light", direction: "forward" },
  { id: "color-cycle", name: "Color Cycle", description: "Cycle through every colour tone", icon: "🌈", category: "light", direction: "forward" },
  { id: "glitch", name: "Glitch", description: "Sliced, shifted digital distortion", icon: "👾", category: "retro", direction: "forward" },
  { id: "vhs", name: "VHS", description: "Scan lines, tracking bands and noise", icon: "📼", category: "retro", direction: "forward" },
  { id: "pixelate", name: "Pixelate", description: "Pixels that grow and shrink", icon: "🟪", category: "retro", direction: "forward" },
  { id: "retro", name: "Retro Film", description: "Warm grain, dust and flicker", icon: "🎞️", category: "retro", direction: "forward" },

  /* ---- advanced ---- */
  { id: "tilt-3d", name: "3D Tilt", description: "Pseudo-3D perspective swivel", icon: "🧊", category: "advanced", direction: "forward", isNew: true },
  { id: "kaleidoscope", name: "Kaleidoscope", description: "Mirrored, rotating six-way pattern", icon: "🔮", category: "advanced", direction: "forward", isNew: true },
  { id: "ripple", name: "Water Ripple", description: "Rings spreading from the centre", icon: "💧", category: "advanced", direction: "forward", isNew: true },
  { id: "rgb-split", name: "RGB Split", description: "Chromatic aberration colour fringes", icon: "🔴", category: "advanced", direction: "forward", isNew: true },
  { id: "hologram", name: "Hologram", description: "Cyan projection with scanning beam", icon: "🛸", category: "advanced", direction: "forward", isNew: true },
  { id: "ken-burns", name: "Ken Burns", description: "Documentary-style slow pan and zoom", icon: "🎥", category: "advanced", direction: "boomerang", isNew: true },
  { id: "jelly", name: "Jelly", description: "Squishy, wobbly stretch and squash", icon: "🍮", category: "advanced", direction: "forward", isNew: true },
  { id: "light-leak", name: "Light Leak", description: "Warm film light sweeping across", icon: "🌅", category: "advanced", direction: "forward", isNew: true },
  { id: "sparkle", name: "Sparkle", description: "Twinkling star glints and glow", icon: "✨", category: "advanced", direction: "forward", isNew: true },
  { id: "snow", name: "Snowfall", description: "Soft snow drifting over your photo", icon: "❄️", category: "advanced", direction: "forward", isNew: true },
  { id: "swirl", name: "Swirl", description: "A hypnotic twisting whirlpool", icon: "🌪️", category: "advanced", direction: "forward", isNew: true },
  { id: "speed-zoom", name: "Speed Zoom", description: "Radial zoom blur rush", icon: "🚀", category: "advanced", direction: "forward", isNew: true },
  { id: "slide-bands", name: "Slide Bands", description: "Horizontal strips sliding in opposite ways", icon: "🎚️", category: "advanced", direction: "forward", isNew: true },
  { id: "coin-flip", name: "Coin Flip", description: "A full 3D-style card flip", icon: "🪙", category: "motion", direction: "forward", isNew: true },
  { id: "dream", name: "Dreamy Glow", description: "Soft bloom with a pastel haze", icon: "☁️", category: "light", direction: "forward", isNew: true },
  { id: "bokeh", name: "Bokeh Lights", description: "Floating out-of-focus light orbs", icon: "🔆", category: "light", direction: "forward", isNew: true },
  { id: "rain", name: "Rainy Day", description: "Falling rain with moody lightning", icon: "🌧️", category: "light", direction: "forward", isNew: true },
  { id: "confetti", name: "Confetti", description: "Party confetti tumbling down", icon: "🎉", category: "light", direction: "forward", isNew: true },
  { id: "night-vision", name: "Night Vision", description: "Green goggles view with noise", icon: "🥽", category: "retro", direction: "forward", isNew: true },
  { id: "pop-art", name: "Pop Art", description: "Posterised colours and halftone dots", icon: "🎨", category: "retro", direction: "forward", isNew: true },
  { id: "shatter", name: "Glass Shatter", description: "Shards burst apart and snap back", icon: "🪟", category: "advanced", direction: "forward", isNew: true },
  { id: "fisheye", name: "Fisheye", description: "A breathing wide-angle lens bulge", icon: "👁️", category: "advanced", direction: "forward", isNew: true },
  { id: "mirror", name: "Mirror", description: "Symmetrical mirrored split with a drifting seam", icon: "🪞", category: "advanced", direction: "forward", isNew: true },
  { id: "polaroid", name: "Polaroid", description: "An instant-photo card that gently sways", icon: "📷", category: "advanced", direction: "forward", isNew: true },
  { id: "earthquake", name: "Earthquake", description: "Violent rumbling camera shake", icon: "🫨", category: "motion", direction: "forward", isNew: true },
  { id: "thermal", name: "Thermal", description: "Heat-camera colour map that pulses", icon: "🔥", category: "light", direction: "forward", isNew: true },
  { id: "duotone", name: "Duotone", description: "Two-tone gradient map that cycles hue", icon: "🎭", category: "light", direction: "forward", isNew: true },
  { id: "old-tv", name: "Old TV", description: "CRT static, roll bar and flicker", icon: "📺", category: "retro", direction: "forward", isNew: true },
  { id: "comic", name: "Comic Book", description: "Ink outlines, flat colour, halftone and border", icon: "💥", category: "retro", direction: "forward", isNew: true },
  { id: "sketch", name: "Pencil Sketch", description: "Boiling hand-drawn pencil lines on paper", icon: "✏️", category: "retro", direction: "forward", isNew: true },
];

const CATEGORIES: { id: Category; label: string }[] = [
  { id: "all", label: "All" },
  { id: "motion", label: "Motion" },
  { id: "light", label: "Light & colour" },
  { id: "retro", label: "Retro & glitch" },
  { id: "advanced", label: "Advanced" },
];

const DEFAULT_OPTIONS: Options = {
  duration: 2.4,
  fps: 15,
  intensity: 100,
  direction: "forward",
  loopOnce: false,
  fit: "fit",
  background: "#111827",
  captionText: "",
  captionPos: "bottom",
  captionSize: 30,
  captionColor: "#ffffff",
  size: 480,
  colors: 128,
};

const BACKGROUNDS = ["#111827", "#000000", "#ffffff", "#ff5a1f", "#7c3aed", "#0ea5e9"];
const CAPTION_COLORS = ["#ffffff", "#000000", "#ffd60a", "#ff5a1f", "#22d3ee"];

const MAX_FILE_SIZE = 15 * 1024 * 1024;
const MAX_MEGAPIXELS = 80;
const SOURCE_MAX_SIDE = 1440;
const PREVIEW_MAX = 540;
const MAX_FRAMES = 150;

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

const TAU = Math.PI * 2;

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

/** Deterministic pseudo-random number in [0, 1) so every loop is identical. */
const rnd = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

const isLight = (hex: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
};

const delayFor = (fps: number) => Math.round(1000 / fps / 10) * 10;

const frameCountFor = (duration: number, fps: number) =>
  clamp(Math.round((duration * 1000) / delayFor(fps)), 6, MAX_FRAMES);

const fitDims = (ratio: number, size: number) =>
  ratio >= 1
    ? { w: size, h: Math.max(1, Math.round(size / ratio)) }
    : { w: Math.max(1, Math.round(size * ratio)), h: size };

const formatBytes = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;

const mapTime = (t: number, direction: Direction) => {
  if (direction === "reverse") return 1 - t;
  if (direction === "boomerang") return 1 - Math.abs(2 * t - 1);
  return t;
};

let scratchCanvas: HTMLCanvasElement | null = null;

function getScratch(w: number, h: number) {
  if (!scratchCanvas) scratchCanvas = document.createElement("canvas");
  if (scratchCanvas.width !== w || scratchCanvas.height !== h) {
    scratchCanvas.width = w;
    scratchCanvas.height = h;
  }
  const ctx = scratchCanvas.getContext("2d", {
    willReadFrequently: true,
  }) as CanvasRenderingContext2D;
  return { canvas: scratchCanvas, ctx };
}

/* ---- colour grading (pixel based, so it works in every browser) ---- */

interface Grade {
  hue?: number;
  sat?: number;
  sepia?: number;
  contrast?: number;
  bright?: number;
}

const mul3 = (a: number[], b: number[]) => {
  const r: number[] = [];
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      r.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]);
    }
  }
  return r;
};

function gradeCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  g: Grade
) {
  const hue = g.hue ?? 0;
  const sat = g.sat ?? 1;
  const sepia = g.sepia ?? 0;
  const contrast = g.contrast ?? 1;
  const bright = g.bright ?? 1;

  if (hue === 0 && sat === 1 && sepia === 0 && contrast === 1 && bright === 1) {
    return;
  }

  let m = [1, 0, 0, 0, 1, 0, 0, 0, 1];

  if (hue !== 0) {
    const rad = (hue * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    m = mul3(
      [
        0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928,
        0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283,
        0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072,
      ],
      m
    );
  }

  if (sat !== 1) {
    m = mul3(
      [
        0.213 + 0.787 * sat, 0.715 - 0.715 * sat, 0.072 - 0.072 * sat,
        0.213 - 0.213 * sat, 0.715 + 0.285 * sat, 0.072 - 0.072 * sat,
        0.213 - 0.213 * sat, 0.715 - 0.715 * sat, 0.072 + 0.928 * sat,
      ],
      m
    );
  }

  if (sepia > 0) {
    const a = 1 - clamp(sepia, 0, 1);
    m = mul3(
      [
        0.393 + 0.607 * a, 0.769 - 0.769 * a, 0.189 - 0.189 * a,
        0.349 - 0.349 * a, 0.686 + 0.314 * a, 0.168 - 0.168 * a,
        0.272 - 0.272 * a, 0.534 - 0.534 * a, 0.131 + 0.869 * a,
      ],
      m
    );
  }

  const image = ctx.getImageData(0, 0, w, h);
  const d = image.data;
  const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = m;

  for (let i = 0; i < d.length; i += 4) {
    const r = d[i];
    const gg = d[i + 1];
    const b = d[i + 2];
    d[i] = (((m0 * r + m1 * gg + m2 * b) * bright) - 128) * contrast + 128;
    d[i + 1] = (((m3 * r + m4 * gg + m5 * b) * bright) - 128) * contrast + 128;
    d[i + 2] = (((m6 * r + m7 * gg + m8 * b) * bright) - 128) * contrast + 128;
  }

  ctx.putImageData(image, 0, 0);
}

function vignette(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  strength: number
) {
  const grad = ctx.createRadialGradient(
    w / 2,
    h / 2,
    Math.min(w, h) * 0.35,
    w / 2,
    h / 2,
    Math.max(w, h) * 0.75
  );
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, `rgba(0,0,0,${strength})`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
}

/* ---- advanced pixel / shape helpers ---- */

/** Chromatic aberration: shifts the red and blue channels in opposite directions. */
function rgbSplit(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  shift: number
) {
  const sh = Math.round(shift);
  if (sh < 1) return;

  const sc = getScratch(w, h);
  sc.ctx.drawImage(ctx.canvas, 0, 0);
  const src = sc.ctx.getImageData(0, 0, w, h).data;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const i = (row + x) * 4;
      const xr = Math.min(w - 1, x + sh);
      const xb = Math.max(0, x - sh);
      d[i] = src[(row + xr) * 4];
      d[i + 2] = src[(row + xb) * 4 + 2];
    }
  }

  ctx.putImageData(img, 0, 0);
}

/** Radial ripple distortion centred on the frame. */
function rippleWarp(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  phase: number,
  amp: number,
  wavelength: number
) {
  const srcImg = ctx.getImageData(0, 0, w, h);
  const src32 = new Uint32Array(srcImg.data.buffer);
  const out = ctx.createImageData(w, h);
  const dst32 = new Uint32Array(out.data.buffer);

  const cx = w / 2;
  const cy = h / 2;
  const maxD = Math.hypot(cx, cy) || 1;

  for (let y = 0; y < h; y++) {
    const dy = y - cy;
    for (let x = 0; x < w; x++) {
      const dx = x - cx;
      const dist = Math.sqrt(dx * dx + dy * dy);
      let sx = x;
      let sy = y;

      if (dist > 0.5) {
        const fall = 1 - (dist / maxD) * 0.55;
        const off = Math.sin((dist / wavelength) * TAU - phase) * amp * fall;
        sx = x + (dx / dist) * off;
        sy = y + (dy / dist) * off;
      }

      const ix = clamp(Math.round(sx), 0, w - 1);
      const iy = clamp(Math.round(sy), 0, h - 1);
      dst32[y * w + x] = src32[iy * w + ix];
    }
  }

  ctx.putImageData(out, 0, 0);
}

/** Rotational twist around the centre that fades out towards the edge. */
function swirlWarp(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  twist: number
) {
  const srcImg = ctx.getImageData(0, 0, w, h);
  const src32 = new Uint32Array(srcImg.data.buffer);
  const out = ctx.createImageData(w, h);
  const dst32 = new Uint32Array(out.data.buffer);

  const cx = w / 2;
  const cy = h / 2;
  const radius = Math.min(w, h) * 0.6;

  for (let y = 0; y < h; y++) {
    const dy = y - cy;
    for (let x = 0; x < w; x++) {
      const dx = x - cx;
      const dist = Math.sqrt(dx * dx + dy * dy);
      let sx = x;
      let sy = y;

      if (dist < radius) {
        const f = 1 - dist / radius;
        const a = twist * f * f;
        const c = Math.cos(a);
        const s = Math.sin(a);
        sx = cx + dx * c - dy * s;
        sy = cy + dx * s + dy * c;
      }

      const ix = clamp(Math.round(sx), 0, w - 1);
      const iy = clamp(Math.round(sy), 0, h - 1);
      dst32[y * w + x] = src32[iy * w + ix];
    }
  }

  ctx.putImageData(out, 0, 0);
}

/** Reduces each colour channel to a few flat levels. */
function posterize(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  levels: number
) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const steps = Math.max(2, levels) - 1;
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) {
    lut[i] = Math.round((i / 255) * steps) * (255 / steps);
  }
  for (let i = 0; i < d.length; i += 4) {
    d[i] = lut[d[i]];
    d[i + 1] = lut[d[i + 1]];
    d[i + 2] = lut[d[i + 2]];
  }
  ctx.putImageData(img, 0, 0);
}

type RGB = [number, number, number];

function hslToRgb(h: number, s: number, l: number): RGB {
  const hh = (((h % 360) + 360) % 360) / 360;
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p2 = 2 * l - q;
  const f = (tt: number) => {
    let x = tt;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p2 + (q - p2) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p2 + (q - p2) * (2 / 3 - x) * 6;
    return p2;
  };
  return [
    Math.round(f(hh + 1 / 3) * 255),
    Math.round(f(hh) * 255),
    Math.round(f(hh - 1 / 3) * 255),
  ];
}

/** Builds a 256-entry RGB lookup table from gradient stops. */
function lutFromStops(stops: [number, RGB][]): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256 * 3);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    let a = stops[0];
    let b = stops[stops.length - 1];
    for (let j = 0; j < stops.length - 1; j++) {
      if (v >= stops[j][0] && v <= stops[j + 1][0]) {
        a = stops[j];
        b = stops[j + 1];
        break;
      }
    }
    const span = b[0] - a[0] || 1;
    const f = clamp((v - a[0]) / span, 0, 1);
    for (let c = 0; c < 3; c++) {
      lut[i * 3 + c] = a[1][c] + (b[1][c] - a[1][c]) * f;
    }
  }
  return lut;
}

/** Recolours the frame by mapping brightness through a lookup table. */
function mapLuminance(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  lut: Uint8ClampedArray,
  bias = 0
) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const lum = clamp(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] + bias, 0, 255) | 0;
    d[i] = lut[lum * 3];
    d[i + 1] = lut[lum * 3 + 1];
    d[i + 2] = lut[lum * 3 + 2];
  }
  ctx.putImageData(img, 0, 0);
}

/** Edge strength per pixel (simple gradient of brightness). */
function edgeStrength(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number
): Float32Array {
  const d = ctx.getImageData(0, 0, w, h).data;
  const lum = new Float32Array(w * h);
  for (let i = 0, j = 0; j < lum.length; i += 4, j++) {
    lum[j] = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  }
  const out = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = lum[i + 1] - lum[i - 1];
      const gy = lum[i + w] - lum[i - w];
      out[i] = Math.sqrt(gx * gx + gy * gy);
    }
  }
  return out;
}

function inkPass(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  edges: Float32Array,
  threshold: number
) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let j = 0; j < edges.length; j++) {
    if (edges[j] > threshold) {
      const i = j * 4;
      d[i] = 18;
      d[i + 1] = 18;
      d[i + 2] = 26;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Turns the frame into graphite lines on warm paper. */
function sketchPass(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  gain: number
) {
  const edges = edgeStrength(ctx, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let j = 0; j < edges.length; j++) {
    const v = clamp(250 - edges[j] * gain, 0, 250);
    const i = j * 4;
    d[i] = v;
    d[i + 1] = v * 0.97;
    d[i + 2] = v * 0.9;
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
}

/** Barrel / fisheye bulge around the centre. */
function fisheyeWarp(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  power: number
) {
  const srcImg = ctx.getImageData(0, 0, w, h);
  const src32 = new Uint32Array(srcImg.data.buffer);
  const out = ctx.createImageData(w, h);
  const dst32 = new Uint32Array(out.data.buffer);

  const cx = w / 2;
  const cy = h / 2;

  for (let y = 0; y < h; y++) {
    const dy = y - cy;
    const ny = dy / cy;
    for (let x = 0; x < w; x++) {
      const dx = x - cx;
      const nx = dx / cx;
      const r = Math.sqrt(nx * nx + ny * ny);
      let sx = x;
      let sy = y;

      if (r > 0.0001 && r < 1) {
        const rs = Math.pow(r, power);
        sx = cx + dx * (rs / r);
        sy = cy + dy * (rs / r);
      }

      const ix = clamp(Math.round(sx), 0, w - 1);
      const iy = clamp(Math.round(sy), 0, h - 1);
      dst32[y * w + x] = src32[iy * w + ix];
    }
  }

  ctx.putImageData(out, 0, 0);
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  alpha: number
) {
  if (alpha <= 0.01) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.fillStyle = "#ffffff";
  ctx.shadowColor = "#fff6c2";
  ctx.shadowBlur = r * 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.quadraticCurveTo(0, 0, 0, r);
  ctx.quadraticCurveTo(0, 0, -r, 0);
  ctx.quadraticCurveTo(0, 0, 0, -r);
  ctx.fill();
  ctx.restore();
}

function drawCaption(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  o: Options
) {
  const text = o.captionText.trim();
  if (!text) return;

  const u = Math.max(w, h) / 480;
  let size = o.captionSize * u;
  const font = (px: number) =>
    `800 ${px}px "Segoe UI", system-ui, -apple-system, sans-serif`;

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.textAlign = "center";
  ctx.textBaseline = o.captionPos === "top" ? "top" : "bottom";
  ctx.font = font(size);

  const maxW = w * 0.92;
  while (size > 10 && ctx.measureText(text).width > maxW) {
    size -= 2;
    ctx.font = font(size);
  }

  const pad = 14 * u;
  const y = o.captionPos === "top" ? pad : h - pad;

  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(3, size / 6);
  ctx.strokeStyle = isLight(o.captionColor)
    ? "rgba(0,0,0,0.85)"
    : "rgba(255,255,255,0.9)";
  ctx.strokeText(text, w / 2, y);
  ctx.fillStyle = o.captionColor;
  ctx.fillText(text, w / 2, y);
  ctx.restore();
}

/* ------------------------------------------------------------------ */
/*  Frame renderer (shared by the live preview and the GIF encoder)    */
/* ------------------------------------------------------------------ */

function renderFrame(
  ctx: CanvasRenderingContext2D,
  src: Source,
  w: number,
  h: number,
  tRaw: number,
  effect: Effect,
  o: Options
) {
  const t = mapTime(tRaw, o.direction);
  const k = o.intensity / 100;
  const u = Math.max(w, h) / 480;
  const s = Math.sin(t * TAU);
  const p = (1 + s) / 2;
  const seed = Math.floor(t * 12);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  ctx.fillStyle = o.background;
  ctx.fillRect(0, 0, w, h);

  const fitScale =
    o.fit === "fit"
      ? Math.min(w / src.w, h / src.h)
      : Math.max(w / src.w, h / src.h);
  const baseW = src.w * fitScale;
  const baseH = src.h * fitScale;

  let scale = 1;
  let sx = 1; // extra horizontal scale (jelly)
  let sy = 1; // extra vertical scale (jelly)
  let rot = 0;
  let x = 0;
  let y = 0;
  let glow = 0;
  const glowColor = "#d946ef";
  let grade: Grade | null = null;

  switch (effect) {
    case "zoom-in":
      scale = 1 + t * 0.28 * k;
      break;
    case "zoom-out":
      scale = 1 + (1 - t) * 0.28 * k;
      break;
    case "shake":
      x = Math.sin(t * TAU * 6) * 9 * u * k;
      y = Math.cos(t * TAU * 5) * 5 * u * k;
      rot = Math.sin(t * TAU * 6) * 0.025 * k;
      break;
    case "bounce":
      y = -Math.abs(s) * 24 * u * k;
      scale = 1 + s * 0.025 * k;
      break;
    case "swing":
      rot = s * 0.12 * k;
      break;
    case "spin":
      rot = t * TAU * Math.max(1, Math.round(k));
      scale = o.fit === "fit" ? 0.82 : 1.42;
      break;
    case "neon":
      glow = (18 + p * 22) * u * k;
      grade = { sat: 1.25, contrast: 1.08 };
      break;
    case "pulse": {
      const tt = (t * 2) % 1;
      const beat =
        Math.exp(-Math.pow((tt - 0.16) / 0.1, 2)) +
        0.7 * Math.exp(-Math.pow((tt - 0.44) / 0.12, 2));
      scale = 1 + beat * 0.09 * k;
      break;
    }
    case "cinematic":
      scale = 1.05 + t * 0.12 * k;
      x = s * 10 * u * k;
      grade = { contrast: 1.12, sat: 1.1 };
      break;
    case "glitch":
      x = Math.sin(t * TAU * 9) * 4 * u * k;
      grade = { contrast: 1.25, sat: 1.6 };
      break;
    case "vhs":
      x = Math.sin(t * TAU * 4) * 2 * u * k;
      grade = { sat: 1.4, hue: Math.sin(t * TAU * 4) * 12, contrast: 1.05 };
      break;
    case "wave":
      y = s * 6 * u * k;
      scale = 1.06;
      break;
    case "color-cycle":
      grade = { hue: t * 360, sat: 1.35 };
      break;
    case "retro":
      x = (rnd(seed) - 0.5) * 3 * u * k;
      y = (rnd(seed + 7) - 0.5) * 3 * u * k;
      scale = 1.02;
      grade = {
        sepia: 0.55,
        contrast: 1.08,
        sat: 0.85,
        bright: 1 + (rnd(seed + 3) - 0.5) * 0.08 * k,
      };
      break;

    /* ---- advanced ---- */
    case "ken-burns":
      scale = 1.14 + t * 0.26 * k;
      x = -(t - 0.5) * 56 * u * k;
      y = (t - 0.5) * 26 * u * k;
      grade = { contrast: 1.06, sat: 1.08 };
      break;
    case "jelly": {
      const wob = Math.sin(t * TAU * 2);
      sx = 1 + wob * 0.07 * k;
      sy = 1 - wob * 0.07 * k;
      y = -Math.abs(Math.sin(t * TAU)) * 8 * u * k;
      rot = Math.sin(t * TAU * 2 + 1.2) * 0.03 * k;
      break;
    }
    case "tilt-3d":
      scale = 0.9;
      break;
    case "rgb-split":
      x = Math.sin(t * TAU * 2) * 3 * u * k;
      grade = { contrast: 1.1, sat: 1.2 };
      break;
    case "ripple":
      scale = 1.05;
      break;
    case "kaleidoscope":
      scale = 1;
      break;
    case "snow":
      grade = { sat: 0.92, bright: 1.03, contrast: 1.04 };
      break;
    case "sparkle":
      grade = { bright: 1.04, sat: 1.15, contrast: 1.04 };
      break;
    case "light-leak":
      scale = 1.03;
      grade = { contrast: 1.05, sat: 1.1 };
      break;
    case "hologram":
      x = Math.sin(t * TAU * 3) * 2 * u * k;
      grade = { sat: 0.55, contrast: 1.18, bright: 1.08 };
      break;
    case "coin-flip": {
      const c = Math.cos(t * TAU);
      sx = (c < 0 ? -1 : 1) * Math.max(0.04, Math.abs(c));
      y = -Math.abs(Math.sin(t * TAU)) * 12 * u * k;
      scale = 0.92;
      break;
    }
    case "speed-zoom":
      scale = 1;
      break;
    case "slide-bands":
      scale = 1.08;
      break;
    case "swirl":
      scale = 1.08;
      break;
    case "dream":
      scale = 1 + s * 0.02 * k;
      grade = { bright: 1.06, sat: 1.15, contrast: 0.95 };
      break;
    case "bokeh":
      grade = { bright: 1.02, sat: 1.15 };
      break;
    case "rain":
      grade = { sat: 0.75, bright: 0.85, contrast: 1.08 };
      break;
    case "night-vision":
      grade = { sat: 0, contrast: 1.3, bright: 1.25 };
      break;
    case "pop-art":
      grade = { sat: 1.8, contrast: 1.3, hue: Math.floor(t * 4) * 45 };
      break;
    case "earthquake": {
      const qs = Math.floor(t * 24);
      x = (rnd(qs * 3 + 1) - 0.5) * 14 * u * k;
      y = (rnd(qs * 5 + 2) - 0.5) * 14 * u * k;
      rot = (rnd(qs * 7 + 3) - 0.5) * 0.04 * k;
      scale = 1.07;
      break;
    }
    case "mirror":
      x = Math.sin(t * TAU) * 18 * u * k;
      scale = 1.06;
      break;
    case "old-tv":
      grade = { sat: 0.85, contrast: 1.15 };
      break;
    case "comic":
      x = Math.sin(t * TAU * 3) * 3 * u * k;
      y = Math.cos(t * TAU * 2) * 3 * u * k;
      scale = 1.04;
      grade = { sat: 1.5, contrast: 1.2 };
      break;
    case "sketch":
      x = (rnd(seed * 3 + 1) - 0.5) * 3 * u * k;
      y = (rnd(seed * 5 + 2) - 0.5) * 3 * u * k;
      scale = 1.02;
      break;
    default:
      break;
  }

  ctx.save();
  ctx.translate(w / 2 + x, h / 2 + y);
  ctx.rotate(rot);
  ctx.scale(sx, sy);
  if (glow > 0) {
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = glow;
  }
  ctx.drawImage(
    src.canvas,
    (-baseW * scale) / 2,
    (-baseH * scale) / 2,
    baseW * scale,
    baseH * scale
  );
  ctx.restore();

  if (grade) gradeCanvas(ctx, w, h, grade);

  /* ---- overlays and post effects ---- */
  switch (effect) {
    case "flash": {
      const a = Math.pow(Math.max(0, Math.sin(t * TAU * 2)), 8) * 0.65 * Math.min(k, 1.5);
      ctx.fillStyle = `rgba(255,255,255,${a})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case "neon": {
      const bw = 5 * u;
      const color = `hsl(${300 + s * 30},100%,65%)`;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = bw;
      ctx.shadowColor = color;
      ctx.shadowBlur = (14 + p * 16) * u * k;
      ctx.strokeRect(bw / 2, bw / 2, w - bw, h - bw);
      ctx.restore();
      break;
    }

    case "cinematic": {
      vignette(ctx, w, h, 0.45);
      ctx.fillStyle = "rgba(0,60,90,0.1)";
      ctx.fillRect(0, 0, w, h);
      const bar = Math.round(h * 0.09);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, w, bar);
      ctx.fillRect(0, h - bar, w, bar);
      break;
    }

    case "glitch": {
      const sc = getScratch(w, h);
      sc.ctx.drawImage(ctx.canvas, 0, 0);

      if (rnd(seed * 5 + 1) > 0.3) {
        for (let i = 0; i < 5; i++) {
          const sy2 = rnd(seed * 7 + i) * h;
          const sh = 4 * u + rnd(seed * 13 + i) * h * 0.08;
          const dx = (rnd(seed * 19 + i) - 0.5) * 50 * u * k;
          ctx.drawImage(sc.canvas, 0, sy2, w, sh, dx, sy2, w, sh);
        }
      }

      ctx.fillStyle = "rgba(0,220,255,0.16)";
      ctx.fillRect(0, rnd(seed + 3) * h, w, 3 * u);
      ctx.fillStyle = "rgba(255,0,120,0.14)";
      ctx.fillRect(0, rnd(seed + 11) * h, w, 2 * u);
      break;
    }

    case "vhs": {
      const sc = getScratch(w, h);
      sc.ctx.drawImage(ctx.canvas, 0, 0);

      // Tracking band that rolls down the frame.
      const bandH = 26 * u;
      const by = t * (h + bandH * 2) - bandH;
      ctx.drawImage(sc.canvas, 0, by, w, bandH, 8 * u * k, by, w, bandH);
      ctx.fillStyle = "rgba(255,255,255,0.10)";
      ctx.fillRect(0, by, w, bandH);

      // Scan lines.
      ctx.fillStyle = "rgba(0,0,0,0.16)";
      const gap = Math.max(3, Math.round(4 * u));
      for (let yy = 0; yy < h; yy += gap) ctx.fillRect(0, yy, w, 1);

      // Noise specks.
      ctx.fillStyle = "rgba(255,255,255,0.25)";
      for (let i = 0; i < 18; i++) {
        ctx.fillRect(rnd(seed * 3 + i) * w, rnd(seed * 5 + i + 40) * h, 12 * u * rnd(i + seed), 1.5 * u);
      }

      ctx.fillStyle = "rgba(255,0,80,0.06)";
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case "pixelate": {
      const px = Math.max(2, Math.round((5 + p * 16) * u * k));
      const sw = Math.max(1, Math.round(w / px));
      const sh = Math.max(1, Math.round(h / px));
      const sc = getScratch(sw, sh);
      sc.ctx.imageSmoothingEnabled = true;
      sc.ctx.drawImage(ctx.canvas, 0, 0, sw, sh);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sc.canvas, 0, 0, sw, sh, 0, 0, w, h);
      ctx.imageSmoothingEnabled = true;
      break;
    }

    case "wave": {
      const sc = getScratch(w, h);
      sc.ctx.drawImage(ctx.canvas, 0, 0);
      const strip = 2;
      const amp = 7 * u * k;
      for (let yy = 0; yy < h; yy += strip) {
        const dx = Math.sin((yy / h) * TAU * 3 + t * TAU) * amp;
        ctx.drawImage(sc.canvas, 0, yy, w, strip, dx, yy, w, strip);
      }
      break;
    }

    case "retro": {
      ctx.fillStyle = "rgba(255,190,100,0.08)";
      ctx.fillRect(0, 0, w, h);

      // Film grain.
      for (let i = 0; i < 160; i++) {
        const dark = rnd(seed * 31 + i + 5) > 0.5;
        ctx.fillStyle = dark ? "rgba(0,0,0,0.18)" : "rgba(255,255,255,0.16)";
        ctx.fillRect(rnd(seed * 17 + i) * w, rnd(seed * 23 + i + 90) * h, 1.6 * u, 1.6 * u);
      }

      // Occasional vertical scratch.
      if (rnd(seed * 3 + 2) > 0.7) {
        ctx.fillStyle = "rgba(255,255,255,0.22)";
        ctx.fillRect(rnd(seed * 9 + 4) * w, 0, 1.2 * u, h);
      }

      vignette(ctx, w, h, 0.35);
      break;
    }

    /* ---------------- advanced post effects ---------------- */

    case "tilt-3d": {
      // Column-by-column perspective: the side turning away gets shorter.
      const sc = getScratch(w, h);
      sc.ctx.drawImage(ctx.canvas, 0, 0);

      ctx.fillStyle = o.background;
      ctx.fillRect(0, 0, w, h);

      const ang = clamp(s * 0.9 * k, -1.3, 1.3);
      const squeeze = Math.cos(ang * 0.55);
      const strip = 2;

      for (let xx = 0; xx < w; xx += strip) {
        const nx = ((xx + strip / 2) / w - 0.5) * 2; // -1 .. 1
        const hs = clamp(1 + nx * ang * 0.32, 0.35, 1.8);
        const dh = h * hs;
        const dx = w / 2 + (xx - w / 2) * squeeze;
        ctx.drawImage(
          sc.canvas,
          xx,
          0,
          strip,
          h,
          dx,
          h / 2 - dh / 2,
          strip * squeeze + 1,
          dh
        );
      }

      // Light falls off on the side turning away.
      const shade = ctx.createLinearGradient(0, 0, w, 0);
      const a = clamp(Math.abs(ang) * 0.3, 0, 0.45);
      shade.addColorStop(0, `rgba(0,0,0,${ang > 0 ? 0 : a})`);
      shade.addColorStop(1, `rgba(0,0,0,${ang > 0 ? a : 0})`);
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case "rgb-split": {
      rgbSplit(ctx, w, h, (3 + 7 * p) * u * k);

      // A short horizontal glitch band for extra punch.
      if (rnd(seed * 11 + 2) > 0.55) {
        const sc = getScratch(w, h);
        sc.ctx.drawImage(ctx.canvas, 0, 0);
        const by = rnd(seed * 3 + 6) * h * 0.85;
        const bh = h * 0.06;
        ctx.drawImage(sc.canvas, 0, by, w, bh, 10 * u * k, by, w, bh);
      }
      break;
    }

    case "ripple": {
      rippleWarp(ctx, w, h, t * TAU, 7 * u * k, 46 * u);
      vignette(ctx, w, h, 0.25);
      break;
    }

    case "kaleidoscope": {
      const sc = getScratch(w, h);
      sc.ctx.drawImage(ctx.canvas, 0, 0);

      ctx.fillStyle = o.background;
      ctx.fillRect(0, 0, w, h);

      const segs = 6; // must be even for the mirrored wedges to meet
      const a = TAU / segs;
      const R = Math.hypot(w, h);
      const zoom = 1.3 + Math.sin(t * TAU) * 0.12 * k;
      const spin = t * TAU;

      for (let i = 0; i < segs; i++) {
        ctx.save();
        ctx.translate(w / 2, h / 2);

        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, R, i * a - 0.01, (i + 1) * a + 0.01);
        ctx.closePath();
        ctx.clip();

        if (i % 2 === 0) {
          ctx.rotate(i * a);
        } else {
          ctx.rotate((i + 1) * a);
          ctx.scale(1, -1);
        }

        ctx.rotate(spin);
        ctx.scale(zoom, zoom);
        ctx.drawImage(sc.canvas, -w / 2, -h / 2);
        ctx.restore();
      }
      break;
    }

    case "snow": {
      ctx.fillStyle = "rgba(170,205,255,0.08)";
      ctx.fillRect(0, 0, w, h);

      const count = Math.round(clamp(70 * k, 20, 160));
      ctx.save();
      ctx.shadowColor = "rgba(255,255,255,0.8)";
      for (let i = 0; i < count; i++) {
        const speed = 1 + Math.floor(rnd(i * 5 + 2) * 3); // whole loops => seamless
        const sway = 1 + Math.floor(rnd(i * 9 + 8) * 2);
        const r = (0.9 + rnd(i * 11 + 4) * 2.6) * u;
        const fy = (rnd(i * 7 + 3) + t * speed) % 1;
        const py = fy * (h + 24 * u) - 12 * u;
        const px =
          rnd(i * 3 + 1) * w +
          Math.sin(t * TAU * sway + rnd(i * 13 + 5) * TAU) * 12 * u;

        ctx.globalAlpha = 0.45 + rnd(i * 17 + 6) * 0.5;
        ctx.shadowBlur = r * 2;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(px, py, r, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
      break;
    }

    case "sparkle": {
      const count = Math.round(clamp(20 * k, 6, 60));
      for (let i = 0; i < count; i++) {
        const m = 1 + Math.floor(rnd(i * 5 + 1) * 3); // twinkles per loop
        const phase = rnd(i * 7 + 2) * TAU;
        const tw = Math.pow(Math.max(0, Math.sin(t * TAU * m + phase)), 3);
        const r = (5 + rnd(i * 11 + 3) * 13) * u;
        drawStar(ctx, rnd(i * 3 + 4) * w, rnd(i * 13 + 9) * h, r, tw);
      }
      break;
    }

    case "light-leak": {
      ctx.save();
      ctx.globalCompositeOperation = "screen";

      const R = Math.max(w, h) * 0.75;
      const cx1 = w * (0.5 + 0.65 * Math.cos(t * TAU));
      const cy1 = h * (0.3 + 0.15 * Math.sin(t * TAU));
      const g1 = ctx.createRadialGradient(cx1, cy1, 0, cx1, cy1, R);
      g1.addColorStop(0, `rgba(255,150,60,${clamp(0.7 * k, 0, 0.95)})`);
      g1.addColorStop(0.45, `rgba(255,70,120,${clamp(0.3 * k, 0, 0.6)})`);
      g1.addColorStop(1, "rgba(255,70,120,0)");
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, w, h);

      const cx2 = w * (0.5 - 0.55 * Math.cos(t * TAU + 1));
      const cy2 = h * (0.75 + 0.1 * Math.cos(t * TAU));
      const g2 = ctx.createRadialGradient(cx2, cy2, 0, cx2, cy2, R * 0.7);
      g2.addColorStop(0, `rgba(255,220,120,${clamp(0.35 * k, 0, 0.7)})`);
      g2.addColorStop(1, "rgba(255,220,120,0)");
      ctx.fillStyle = g2;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();

      vignette(ctx, w, h, 0.2);
      break;
    }

    case "hologram": {
      rgbSplit(ctx, w, h, (2 + 2 * p) * u * k);

      // Occasional slice jitter.
      if (rnd(seed * 7 + 3) > 0.6) {
        const sc = getScratch(w, h);
        sc.ctx.drawImage(ctx.canvas, 0, 0);
        const by = rnd(seed * 5 + 1) * h * 0.9;
        const bh = h * 0.05;
        ctx.drawImage(sc.canvas, 0, by, w, bh, 9 * u * k, by, w, bh);
      }

      // Cyan projection tint.
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.fillStyle = "rgba(0,190,255,0.22)";
      ctx.fillRect(0, 0, w, h);
      ctx.restore();

      // Scan lines that crawl downward (seamless: one gap per loop).
      const gap = Math.max(3, Math.round(4 * u));
      ctx.fillStyle = "rgba(0,20,40,0.28)";
      for (let yy = -gap + t * gap; yy < h; yy += gap) {
        ctx.fillRect(0, yy, w, Math.max(1, gap / 3));
      }

      // Bright sweeping beam.
      const bandH = 46 * u;
      const by = t * (h + bandH * 2) - bandH;
      const beam = ctx.createLinearGradient(0, by - bandH, 0, by + bandH);
      beam.addColorStop(0, "rgba(120,255,255,0)");
      beam.addColorStop(0.5, `rgba(120,255,255,${clamp(0.38 * k, 0, 0.7)})`);
      beam.addColorStop(1, "rgba(120,255,255,0)");
      ctx.fillStyle = beam;
      ctx.fillRect(0, by - bandH, w, bandH * 2);

      vignette(ctx, w, h, 0.4);
      break;
    }

    case "coin-flip": {
      const edge = 1 - Math.abs(Math.cos(t * TAU));
      ctx.fillStyle = `rgba(0,0,0,${edge * 0.45})`;
      ctx.fillRect(0, 0, w, h);
      break;
    }

    case "speed-zoom": {
      const sc = getScratch(w, h);
      sc.ctx.drawImage(ctx.canvas, 0, 0);
      const power = (0.3 + 0.7 * p) * k;
      ctx.save();
      ctx.globalAlpha = 0.17;
      for (let j = 1; j <= 7; j++) {
        const z = 1 + j * 0.032 * power;
        ctx.drawImage(sc.canvas, (w - w * z) / 2, (h - h * z) / 2, w * z, h * z);
      }
      ctx.restore();
      vignette(ctx, w, h, 0.2);
      break;
    }

    case "slide-bands": {
      const sc = getScratch(w, h);
      sc.ctx.drawImage(ctx.canvas, 0, 0);
      ctx.fillStyle = o.background;
      ctx.fillRect(0, 0, w, h);

      const bands = 8;
      const bh = Math.ceil(h / bands);
      for (let b = 0; b < bands; b++) {
        const dir = b % 2 === 0 ? 1 : -1;
        const dx = Math.sin(t * TAU + b * 0.5) * 16 * u * k * dir;
        const yy = b * bh;
        ctx.drawImage(sc.canvas, 0, yy, w, bh, dx, yy, w, bh);
      }
      break;
    }

    case "swirl": {
      swirlWarp(ctx, w, h, s * 1.7 * k);
      vignette(ctx, w, h, 0.2);
      break;
    }

    case "dream": {
      const sw = Math.max(1, Math.round(w / 10));
      const sh = Math.max(1, Math.round(h / 10));
      const sc = getScratch(sw, sh);
      sc.ctx.imageSmoothingEnabled = true;
      sc.ctx.drawImage(ctx.canvas, 0, 0, sw, sh);

      ctx.save();
      ctx.globalCompositeOperation = "screen";
      ctx.globalAlpha = clamp(0.5 * Math.min(k, 1.5) * (0.7 + 0.3 * p), 0, 0.85);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(sc.canvas, 0, 0, sw, sh, 0, 0, w, h);
      ctx.restore();

      ctx.fillStyle = "rgba(255,200,230,0.08)";
      ctx.fillRect(0, 0, w, h);
      vignette(ctx, w, h, 0.15);
      break;
    }

    case "bokeh": {
      const hues = [20, 45, 320, 190];
      const count = Math.round(clamp(16 * k, 6, 36));
      ctx.save();
      ctx.globalCompositeOperation = "screen";
      for (let i = 0; i < count; i++) {
        const r = (14 + rnd(i * 5 + 1) * 34) * u;
        const m = 1 + Math.floor(rnd(i * 11 + 4) * 2);
        const fy = (rnd(i * 7 + 3) + t * m) % 1;
        const py = h + r - fy * (h + 2 * r);
        const px =
          rnd(i * 3 + 2) * w +
          Math.sin(t * TAU + rnd(i * 13 + 5) * TAU) * 20 * u;
        const hue = hues[i % hues.length];
        const alpha = 0.12 + rnd(i * 17 + 6) * 0.2;

        ctx.fillStyle = `hsla(${hue},90%,70%,${alpha})`;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, TAU);
        ctx.fill();
        ctx.strokeStyle = `hsla(${hue},95%,80%,${alpha + 0.12})`;
        ctx.lineWidth = Math.max(1, 1.5 * u);
        ctx.stroke();
      }
      ctx.restore();
      break;
    }

    case "rain": {
      ctx.fillStyle = "rgba(20,40,70,0.18)";
      ctx.fillRect(0, 0, w, h);

      const count = Math.round(clamp(90 * k, 30, 220));
      ctx.save();
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(1, 1.1 * u);
      for (let i = 0; i < count; i++) {
        const speed = 2 + Math.floor(rnd(i * 5 + 2) * 2);
        const fy = (rnd(i * 7 + 3) + t * speed) % 1;
        const py = fy * (h + 60 * u) - 30 * u;
        const len = (10 + rnd(i * 11 + 4) * 16) * u;
        const x0 = rnd(i * 3 + 1) * w;
        const px = (((x0 + py * 0.18) % w) + w) % w;

        ctx.strokeStyle = `rgba(205,225,255,${0.25 + rnd(i * 17 + 6) * 0.4})`;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - len * 0.18, py + len);
        ctx.stroke();
      }
      ctx.restore();

      // Occasional lightning flash.
      if (rnd(seed * 13 + 5) > 0.92) {
        ctx.fillStyle = `rgba(235,240,255,${clamp(0.3 * k, 0.1, 0.5)})`;
        ctx.fillRect(0, 0, w, h);
      }
      vignette(ctx, w, h, 0.25);
      break;
    }

    case "confetti": {
      const colors = ["#ff5a1f", "#ffd60a", "#22d3ee", "#a855f7", "#22c55e", "#f43f5e"];
      const count = Math.round(clamp(60 * k, 20, 140));
      for (let i = 0; i < count; i++) {
        const speed = 1 + Math.floor(rnd(i * 5 + 2) * 2);
        const sway = 1 + Math.floor(rnd(i * 9 + 8) * 2);
        const spin = 1 + Math.floor(rnd(i * 19 + 7) * 3);
        const phase = rnd(i * 13 + 5) * TAU;
        const size = (4 + rnd(i * 11 + 4) * 5) * u;
        const fy = (rnd(i * 7 + 3) + t * speed) % 1;
        const py = fy * (h + 30 * u) - 15 * u;
        const px = rnd(i * 3 + 1) * w + Math.sin(t * TAU * sway + phase) * 14 * u;
        const flip = Math.cos(t * TAU * spin + phase);

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(t * TAU * spin + phase);
        ctx.scale(1, flip);
        ctx.fillStyle = colors[i % colors.length];
        ctx.fillRect(-size / 2, -size / 3, size, (size * 2) / 3);
        ctx.restore();
      }
      break;
    }

    case "night-vision": {
      ctx.save();
      ctx.globalCompositeOperation = "multiply";
      ctx.fillStyle = "rgb(60,255,90)";
      ctx.fillRect(0, 0, w, h);
      ctx.restore();

      // Sensor noise.
      for (let i = 0; i < 260; i++) {
        ctx.fillStyle =
          rnd(seed * 29 + i) > 0.5
            ? "rgba(180,255,190,0.22)"
            : "rgba(0,40,10,0.22)";
        ctx.fillRect(rnd(seed * 17 + i) * w, rnd(seed * 23 + i + 60) * h, 1.6 * u, 1.6 * u);
      }

      // Scan lines and a roving bright line.
      ctx.fillStyle = "rgba(0,30,0,0.18)";
      const gap = Math.max(3, Math.round(3 * u));
      for (let yy = 0; yy < h; yy += gap) ctx.fillRect(0, yy, w, 1);
      ctx.fillStyle = "rgba(160,255,170,0.12)";
      ctx.fillRect(0, t * h, w, 3 * u);

      vignette(ctx, w, h, 0.7);
      break;
    }

    case "pop-art": {
      posterize(ctx, w, h, 4);

      // Halftone dots that drift one cell per loop (seamless).
      const cell = Math.max(5, 6 * u);
      const off = t * cell;
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      for (let yy = -cell + off; yy < h + cell; yy += cell) {
        const row = Math.round((yy - off) / cell);
        const shiftX = row % 2 === 0 ? 0 : cell / 2;
        for (let xx = -cell + shiftX; xx < w + cell; xx += cell) {
          ctx.beginPath();
          ctx.arc(xx, yy, cell * 0.26, 0, TAU);
          ctx.fill();
        }
      }
      break;
    }

    case "shatter": {
      const e = ((1 - Math.cos(t * TAU)) / 2) * k;
      if (e < 0.01) break; // intact frame, avoids hairline seams

      const sc = getScratch(w, h);
      sc.ctx.drawImage(ctx.canvas, 0, 0);
      ctx.fillStyle = o.background;
      ctx.fillRect(0, 0, w, h);

      const cols = 6;
      const rows = 6;
      const cw = w / cols;
      const ch = h / rows;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          for (let tri = 0; tri < 2; tri++) {
            const x0 = c * cw;
            const y0 = r * ch;
            const pts: number[][] =
              tri === 0
                ? [[x0, y0], [x0 + cw, y0], [x0, y0 + ch]]
                : [[x0 + cw, y0], [x0 + cw, y0 + ch], [x0, y0 + ch]];
            const id = (r * cols + c) * 2 + tri;
            const cxp = (pts[0][0] + pts[1][0] + pts[2][0]) / 3;
            const cyp = (pts[0][1] + pts[1][1] + pts[2][1]) / 3;
            const ox = (rnd(id * 3 + 1) - 0.5) * 34 * u * e;
            const oy = (rnd(id * 5 + 2) - 0.3) * 34 * u * e + e * e * 20 * u;
            const ang = (rnd(id * 7 + 3) - 0.5) * 0.35 * e;

            ctx.save();
            ctx.translate(cxp + ox, cyp + oy);
            ctx.rotate(ang);
            ctx.translate(-cxp, -cyp);
            ctx.beginPath();
            ctx.moveTo(pts[0][0], pts[0][1]);
            ctx.lineTo(pts[1][0], pts[1][1]);
            ctx.lineTo(pts[2][0], pts[2][1]);
            ctx.closePath();
            ctx.clip();
            ctx.drawImage(sc.canvas, x0, y0, cw, ch, x0, y0, cw, ch);
            ctx.strokeStyle = `rgba(255,255,255,${clamp(0.2 + e * 0.4, 0, 0.6)})`;
            ctx.lineWidth = Math.max(1, 1.2 * u);
            ctx.stroke();
            ctx.restore();
          }
        }
      }
      break;
    }

    case "fisheye": {
      fisheyeWarp(ctx, w, h, 1 + 0.9 * (0.3 + 0.7 * p) * k);
      vignette(ctx, w, h, 0.28);
      break;
    }

    case "mirror": {
      const sc = getScratch(w, h);
      sc.ctx.drawImage(ctx.canvas, 0, 0);
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(sc.canvas, 0, 0, w / 2, h, 0, 0, w / 2, h);
      ctx.restore();
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fillRect(w / 2 - u / 2, 0, Math.max(1, u), h);
      break;
    }

    case "polaroid": {
      const sc = getScratch(w, h);
      sc.ctx.drawImage(ctx.canvas, 0, 0);
      ctx.fillStyle = o.background;
      ctx.fillRect(0, 0, w, h);

      const cardW = w * 0.78;
      const cardH = h * 0.9;
      const m = cardW * 0.06;
      const bot = cardH * 0.2;
      const rw = cardW - 2 * m;
      const rh = cardH - m - bot;
      const cover = Math.max(rw / w, rh / h);
      const sw2 = rw / cover;
      const sh2 = rh / cover;

      ctx.save();
      ctx.translate(w / 2, h / 2 + Math.sin(t * TAU) * 4 * u * k);
      ctx.rotate(Math.sin(t * TAU) * 0.06 * k);
      ctx.shadowColor = "rgba(0,0,0,0.45)";
      ctx.shadowBlur = 18 * u;
      ctx.shadowOffsetY = 6 * u;
      ctx.fillStyle = "#fbfaf6";
      ctx.fillRect(-cardW / 2, -cardH / 2, cardW, cardH);
      ctx.shadowColor = "transparent";
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;

      ctx.save();
      ctx.beginPath();
      ctx.rect(-cardW / 2 + m, -cardH / 2 + m, rw, rh);
      ctx.clip();
      ctx.drawImage(
        sc.canvas,
        (w - sw2) / 2,
        (h - sh2) / 2,
        sw2,
        sh2,
        -cardW / 2 + m,
        -cardH / 2 + m,
        rw,
        rh
      );
      ctx.restore();
      ctx.restore();
      break;
    }

    case "thermal": {
      const lut = lutFromStops([
        [0, [0, 0, 20]],
        [0.25, [40, 0, 130]],
        [0.5, [200, 30, 90]],
        [0.75, [255, 160, 0]],
        [1, [255, 255, 200]],
      ]);
      mapLuminance(ctx, w, h, lut, s * 28 * k);
      break;
    }

    case "duotone": {
      const hue = t * 360;
      const lut = lutFromStops([
        [0, hslToRgb(hue, 0.75, 0.12)],
        [0.5, hslToRgb(hue + 30, 0.85, 0.5)],
        [1, hslToRgb(hue + 60, 0.95, 0.85)],
      ]);
      mapLuminance(ctx, w, h, lut, 0);
      break;
    }

    case "old-tv": {
      rgbSplit(ctx, w, h, (1.5 + 1.5 * p) * u * k);

      // Rolling distortion band.
      const sc = getScratch(w, h);
      sc.ctx.drawImage(ctx.canvas, 0, 0);
      const bandH = 30 * u;
      const by = t * h;
      ctx.drawImage(sc.canvas, 0, by, w, bandH, 12 * u * k, by, w, bandH);

      // Static.
      for (let i = 0; i < 380; i++) {
        ctx.fillStyle =
          rnd(seed * 29 + i) > 0.5 ? "rgba(255,255,255,0.25)" : "rgba(0,0,0,0.3)";
        ctx.fillRect(
          rnd(seed * 31 + i + 7) * w,
          rnd(seed * 37 + i + 13) * h,
          (1 + rnd(i + seed) * 3) * u,
          1.5 * u
        );
      }

      // Occasional heavy interference.
      if (rnd(seed * 17 + 3) > 0.94) {
        for (let i = 0; i < 1500; i++) {
          ctx.fillStyle = `rgba(255,255,255,${0.1 + rnd(seed * 5 + i) * 0.3})`;
          ctx.fillRect(rnd(seed * 11 + i) * w, rnd(seed * 13 + i + 5) * h, 2.5 * u, 1.5 * u);
        }
      }

      // Scan lines, flicker and curved-glass vignette.
      ctx.fillStyle = "rgba(0,0,0,0.25)";
      const gap = Math.max(3, Math.round(3 * u));
      for (let yy = 0; yy < h; yy += gap) ctx.fillRect(0, yy, w, 1);
      ctx.fillStyle = `rgba(255,255,255,${0.05 * rnd(seed + 9)})`;
      ctx.fillRect(0, 0, w, h);
      vignette(ctx, w, h, 0.6);
      break;
    }

    case "comic": {
      const edges = edgeStrength(ctx, w, h);
      posterize(ctx, w, h, 5);
      inkPass(ctx, w, h, edges, 70 / Math.max(0.5, k));

      // Halftone dots drifting one cell per loop.
      const cell = Math.max(5, 7 * u);
      const off = t * cell;
      ctx.fillStyle = "rgba(0,0,0,0.12)";
      for (let yy = -cell + off; yy < h + cell; yy += cell) {
        const row = Math.round((yy - off) / cell);
        const shiftX = row % 2 === 0 ? 0 : cell / 2;
        for (let xx = -cell + shiftX; xx < w + cell; xx += cell) {
          ctx.beginPath();
          ctx.arc(xx, yy, cell * 0.2, 0, TAU);
          ctx.fill();
        }
      }

      // Panel border.
      const bw = Math.max(3, 6 * u);
      ctx.strokeStyle = "#111";
      ctx.lineWidth = bw;
      ctx.strokeRect(bw / 2, bw / 2, w - bw, h - bw);
      break;
    }

    case "sketch": {
      sketchPass(ctx, w, h, 2.6 * Math.max(0.6, k));

      // Paper grain.
      for (let i = 0; i < 140; i++) {
        ctx.fillStyle = `rgba(90,70,40,${0.05 + rnd(seed * 7 + i) * 0.08})`;
        ctx.fillRect(rnd(seed * 3 + i) * w, rnd(seed * 5 + i + 20) * h, 1.5 * u, 1.5 * u);
      }
      vignette(ctx, w, h, 0.15);
      break;
    }

    default:
      break;
  }

  drawCaption(ctx, w, h, o);
}

/** Builds a colourful sample picture so people can try effects instantly. */
function makeSample(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 900;
  c.height = 600;
  const ctx = c.getContext("2d") as CanvasRenderingContext2D;

  const sky = ctx.createLinearGradient(0, 0, 0, 600);
  sky.addColorStop(0, "#312e81");
  sky.addColorStop(0.45, "#c026d3");
  sky.addColorStop(0.75, "#fb923c");
  sky.addColorStop(1, "#fde68a");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 900, 600);

  ctx.fillStyle = "rgba(255,255,255,0.85)";
  for (let i = 0; i < 40; i++) {
    ctx.beginPath();
    ctx.arc(rnd(i) * 900, rnd(i + 50) * 260, 1 + rnd(i + 9) * 2, 0, TAU);
    ctx.fill();
  }

  const sun = ctx.createRadialGradient(450, 380, 10, 450, 380, 150);
  sun.addColorStop(0, "#fffbeb");
  sun.addColorStop(1, "rgba(253,224,71,0)");
  ctx.fillStyle = sun;
  ctx.fillRect(0, 150, 900, 450);
  ctx.fillStyle = "#fef08a";
  ctx.beginPath();
  ctx.arc(450, 380, 80, 0, TAU);
  ctx.fill();

  const hills: [string, number, number][] = [
    ["#6d28d9", 430, 0.9],
    ["#4c1d95", 480, 1.4],
    ["#1e1b4b", 540, 2.1],
  ];
  hills.forEach(([color, base, freq]) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 600);
    for (let x = 0; x <= 900; x += 10) {
      ctx.lineTo(x, base + Math.sin((x / 900) * TAU * freq + freq) * 38);
    }
    ctx.lineTo(900, 600);
    ctx.closePath();
    ctx.fill();
  });

  return c;
}

/* ------------------------------------------------------------------ */
/*  Small UI components                                                */
/* ------------------------------------------------------------------ */

const newBadgeStyle: CSSProperties = {
  display: "inline-block",
  marginLeft: 6,
  padding: "1px 5px",
  borderRadius: 999,
  background: "linear-gradient(135deg, #ff9a3d, #ff5a1f)",
  color: "#fff",
  fontSize: 8.5,
  fontWeight: 800,
  letterSpacing: "0.04em",
  verticalAlign: "middle",
};

function Slider({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  format,
  left,
  right,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  format?: (v: number) => string;
  left?: string;
  right?: string;
  onChange: (v: number) => void;
}) {
  const pct = clamp(((value - min) / (max - min || 1)) * 100, 0, 100);

  return (
    <div className="ptg-slider">
      <div className="ptg-slider-head">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>{format ? format(value) : value}</output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--pct": `${pct}%` } as CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      {(left || right) && (
        <div className="ptg-slider-foot">
          <span>{left}</span>
          <span>{right}</span>
        </div>
      )}
    </div>
  );
}

function Segmented<T extends string | number>({
  label,
  value,
  options,
  hint,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  hint?: string;
  onChange: (v: T) => void;
}) {
  return (
    <div className="ptg-field">
      <span className="ptg-field-label">{label}</span>
      <div className="ptg-seg" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            type="button"
            key={String(o.value)}
            role="radio"
            aria-checked={o.value === value}
            className={o.value === value ? "on" : ""}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
      {hint && <p className="ptg-hint">{hint}</p>}
    </div>
  );
}

function Swatches({
  label,
  value,
  colors,
  onChange,
}: {
  label: string;
  value: string;
  colors: string[];
  onChange: (v: string) => void;
}) {
  return (
    <div className="ptg-field">
      <span className="ptg-field-label">{label}</span>
      <div className="ptg-swatches">
        {colors.map((c) => (
          <button
            type="button"
            key={c}
            className={`ptg-swatch ${value.toLowerCase() === c ? "on" : ""}`}
            style={{ background: c }}
            aria-label={`${label} ${c}`}
            aria-pressed={value.toLowerCase() === c}
            onClick={() => onChange(c)}
          />
        ))}
        <label className="ptg-swatch ptg-swatch-custom" title="Custom colour">
          <input
            type="color"
            value={value}
            aria-label={`Custom ${label.toLowerCase()}`}
            onChange={(e) => onChange(e.target.value)}
          />
          <span>+</span>
        </label>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Main component                                                     */
/* ------------------------------------------------------------------ */

export default function PhotoToGif() {
  const [photo, setPhoto] = useState<{ thumb: string; w: number; h: number } | null>(null);
  const [fileName, setFileName] = useState("");
  const [fileSize, setFileSize] = useState(0);
  const [uploadError, setUploadError] = useState("");
  const [dragging, setDragging] = useState(false);

  const [effect, setEffect] = useState<Effect>("zoom-in");
  const [category, setCategory] = useState<Category>("all");
  const [opts, setOpts] = useState<Options>(DEFAULT_OPTIONS);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("motion");

  const [viewTab, setViewTab] = useState<ViewTab>("preview");
  const [playing, setPlaying] = useState(true);
  const [scrub, setScrub] = useState(0);

  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [eta, setEta] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);
  const scrubRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const sourceRef = useRef<Source | null>(null);
  const thumbUrlRef = useRef("");
  const resultUrlRef = useRef("");
  const cancelRef = useRef(false);
  const tRef = useRef(0);

  /* ---------------- derived values ---------------- */

  const template = templates.find((item) => item.id === effect) ?? templates[0];
  const delay = delayFor(opts.fps);
  const frames = frameCountFor(opts.duration, opts.fps);
  const loopMs = frames * delay;

  const outputDims = useMemo(
    () => (photo ? fitDims(photo.w / photo.h, opts.size) : { w: 0, h: 0 }),
    [photo, opts.size]
  );
  const previewDims = useMemo(
    () =>
      photo
        ? fitDims(photo.w / photo.h, Math.min(opts.size, PREVIEW_MAX))
        : { w: 0, h: 0 },
    [photo, opts.size]
  );

  const signature = useMemo(() => JSON.stringify({ effect, opts }), [effect, opts]);
  const isStale = !!result && result.signature !== signature;

  const visibleTemplates = templates.filter(
    (item) => category === "all" || item.category === category
  );

  /* ---------------- option helpers ---------------- */

  const setOpt = <K extends keyof Options>(key: K, value: Options[K]) =>
    setOpts((prev) => ({ ...prev, [key]: value }));

  const chooseEffect = (item: Template) => {
    setEffect(item.id);
    setOpts((prev) => ({ ...prev, direction: item.direction }));
  };

  /* ---------------- file handling ---------------- */

  const clearResult = () => {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    resultUrlRef.current = "";
    setResult(null);
  };

  const installSource = (
    image: CanvasImageSource,
    nw: number,
    nh: number,
    thumb: string,
    isObjectUrl: boolean,
    name: string,
    bytes: number
  ) => {
    // Pre-scale big photos once so every animation frame is fast.
    const sc = Math.min(1, SOURCE_MAX_SIDE / Math.max(nw, nh));
    const w = Math.max(1, Math.round(nw * sc));
    const h = Math.max(1, Math.round(nh * sc));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");

    if (!ctx) {
      setUploadError("Your browser could not process this image.");
      return;
    }

    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, 0, 0, w, h);

    if (thumbUrlRef.current) URL.revokeObjectURL(thumbUrlRef.current);
    thumbUrlRef.current = isObjectUrl ? thumb : "";

    sourceRef.current = { canvas, w, h };
    clearResult();
    setError("");
    setUploadError("");
    setPhoto({ thumb, w, h });
    setFileName(name);
    setFileSize(bytes);
    tRef.current = 0;
    setScrub(0);
    setPlaying(true);
    setViewTab("preview");
  };

  const handleFile = (file?: File | null) => {
    if (!file) return;
    setUploadError("");

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setUploadError("Please choose a JPG, PNG or WebP image.");
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      setUploadError("Your image is larger than 15 MB. Please choose a smaller photo.");
      return;
    }

    const url = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      const megapixels = (img.naturalWidth * img.naturalHeight) / 1e6;
      if (megapixels > MAX_MEGAPIXELS) {
        URL.revokeObjectURL(url);
        setUploadError(
          `This image is too large (${Math.round(megapixels)} MP). Please use one under ${MAX_MEGAPIXELS} MP.`
        );
        return;
      }
      installSource(img, img.naturalWidth, img.naturalHeight, url, true, file.name, file.size);
    };

    img.onerror = () => {
      URL.revokeObjectURL(url);
      setUploadError("This image could not be opened. Please try another photo.");
    };

    img.src = url;
  };

  const useSample = () => {
    const canvas = makeSample();
    installSource(canvas, canvas.width, canvas.height, canvas.toDataURL("image/jpeg", 0.8), false, "Sample image", 0);
  };

  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragging(false);
    handleFile(e.dataTransfer.files?.[0]);
  };

  const resetTool = () => {
    cancelRef.current = true;
    if (thumbUrlRef.current) URL.revokeObjectURL(thumbUrlRef.current);
    thumbUrlRef.current = "";
    clearResult();
    sourceRef.current = null;

    setPhoto(null);
    setFileName("");
    setFileSize(0);
    setUploadError("");
    setError("");
    setProgress(0);
    setIsGenerating(false);
    setViewTab("preview");
    setPlaying(true);
    setScrub(0);
    tRef.current = 0;

    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // Paste an image with Ctrl/Cmd + V.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          handleFile(item.getAsFile());
          e.preventDefault();
          break;
        }
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Release object URLs when the tool unmounts.
  useEffect(() => {
    return () => {
      cancelRef.current = true;
      if (thumbUrlRef.current) URL.revokeObjectURL(thumbUrlRef.current);
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    };
  }, []);

  /* ---------------- live preview (same renderer as the GIF) ---------------- */

  useEffect(() => {
    const canvas = previewRef.current;
    const src = sourceRef.current;
    if (!photo || !canvas || !src || viewTab !== "preview" || isGenerating) return;

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;

    const { w, h } = previewDims;
    const total = loopMs / 1000;

    const updateUi = (q: number) => {
      if (scrubRef.current) {
        scrubRef.current.value = String(q);
        scrubRef.current.style.setProperty("--pct", `${q * 100}%`);
      }
      if (timeRef.current) {
        timeRef.current.textContent = `${(q * total).toFixed(1)}s / ${total.toFixed(1)}s`;
      }
    };

    if (!playing) {
      const q = Math.floor(scrub * frames) / frames;
      renderFrame(ctx, src, w, h, q, effect, opts);
      updateUi(scrub);
      return;
    }

    let raf = 0;
    let lastQ = -1;
    const start = performance.now() - tRef.current * loopMs;

    const loop = (now: number) => {
      const t = ((now - start) / loopMs) % 1;
      tRef.current = t;
      const q = Math.floor(t * frames) / frames;

      if (q !== lastQ) {
        lastQ = q;
        renderFrame(ctx, src, w, h, q, effect, opts);
        updateUi(q);
      }
      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [photo, viewTab, isGenerating, playing, scrub, effect, opts, previewDims, frames, loopMs]);

  /* ---------------- GIF generation ---------------- */

  const generateGif = async () => {
    const src = sourceRef.current;

    if (!src || !photo) {
      setError("Please upload a photo first.");
      return;
    }

    const runOpts = opts;
    const runEffect = effect;
    const runSignature = signature;

    cancelRef.current = false;
    setError("");
    setIsGenerating(true);
    setProgress(0);
    setEta(null);

    const started = performance.now();

    try {
      const { w, h } = fitDims(photo.w / photo.h, runOpts.size);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;

      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) throw new Error("Your browser could not create a canvas.");

      const frameDelay = delayFor(runOpts.fps);
      const total = frameCountFor(runOpts.duration, runOpts.fps);
      const gif = GIFEncoder();

      for (let f = 0; f < total; f++) {
        if (cancelRef.current) {
          setProgress(0);
          return;
        }

        renderFrame(ctx, src, w, h, f / total, runEffect, runOpts);

        const data = ctx.getImageData(0, 0, w, h).data;
        const palette = quantize(data, runOpts.colors);
        const indexed = applyPalette(data, palette);

        gif.writeFrame(indexed, w, h, {
          palette,
          delay: frameDelay,
          repeat: runOpts.loopOnce ? -1 : 0,
          dispose: 1,
        });

        const done = f + 1;
        const elapsed = performance.now() - started;
        setProgress(Math.round((done / total) * 100));
        if (done >= 3) setEta(Math.ceil(((elapsed / done) * (total - done)) / 1000));

        // Let the browser repaint the progress bar.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }

      gif.finish();

      const bytes = new Uint8Array(gif.bytes());
      const blob = new Blob([bytes], { type: "image/gif" });
      const url = URL.createObjectURL(blob);

      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = url;

      setResult({
        url,
        bytes: blob.size,
        w,
        h,
        frames: total,
        durationMs: total * frameDelay,
        signature: runSignature,
      });
      setViewTab("result");
    } catch (err) {
      console.error(err);
      setError(
        err instanceof Error
          ? err.message
          : "GIF generation failed. Please try another photo."
      );
    } finally {
      setIsGenerating(false);
      setEta(null);
    }
  };

  /* ---------------- transport controls ---------------- */

  const togglePlay = () => {
    if (playing) {
      setScrub(tRef.current);
      setPlaying(false);
    } else {
      tRef.current = scrub;
      setPlaying(true);
    }
  };

  /* ---------------- render ---------------- */

  const tabs: { id: SettingsTab; label: string }[] = [
    { id: "motion", label: "Motion" },
    { id: "look", label: "Look" },
    { id: "caption", label: "Caption" },
    { id: "output", label: "Output" },
  ];

  return (
    <section className="ptg-tool">
      <header className="ptg-intro">
        <div>
          <h2>Turn a photo into an animated GIF</h2>
          <p>
            Pick an animation, fine-tune the speed, look and caption, then
            download a GIF you can share anywhere.
          </p>
        </div>
        <div className="ptg-private">
          <span aria-hidden="true">🔒</span>
          <span>Everything stays in your browser</span>
        </div>
      </header>

      <div className="ptg-workspace">
        {/* ------------------------------ controls ------------------------------ */}
        <div className="ptg-controls">
          {/* Step 1: photo */}
          <div
            className={`ptg-card ${dragging ? "is-dragging" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
          >
            <div className="ptg-card-head">
              <span className="ptg-num">1</span>
              <h3>Your photo</h3>
              {photo && (
                <button type="button" className="ptg-link" onClick={resetTool}>
                  Start over
                </button>
              )}
            </div>

            {!photo ? (
              <>
                <button
                  type="button"
                  className="ptg-drop"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <span className="ptg-drop-icon" aria-hidden="true">↑</span>
                  <strong>Drop a photo here, or browse</strong>
                  <span>JPG, PNG or WebP up to 15 MB. You can also paste with Ctrl+V.</span>
                </button>
                <button type="button" className="ptg-link ptg-sample" onClick={useSample}>
                  No photo handy? Try a sample image
                </button>
              </>
            ) : (
              <div className="ptg-photo-row">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.thumb} alt="Uploaded photo" />
                <div className="ptg-photo-info">
                  <strong title={fileName}>{fileName}</strong>
                  <span>
                    {photo.w}×{photo.h}
                    {fileSize > 0 ? ` · ${formatBytes(fileSize)}` : ""}
                  </span>
                  <button
                    type="button"
                    className="ptg-link"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Change photo
                  </button>
                </div>
              </div>
            )}

            {uploadError && (
              <div className="ptg-error" role="alert">
                {uploadError}
                <button type="button" aria-label="Dismiss" onClick={() => setUploadError("")}>
                  ×
                </button>
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={(e) => {
                handleFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>

          {/* Step 2: template */}
          <div className="ptg-card">
            <div className="ptg-card-head">
              <span className="ptg-num">2</span>
              <h3>Animation</h3>
              <span className="ptg-count">{templates.length} styles</span>
            </div>

            <div className="ptg-chips" role="tablist" aria-label="Animation categories">
              {CATEGORIES.map((c) => (
                <button
                  type="button"
                  key={c.id}
                  role="tab"
                  aria-selected={category === c.id}
                  className={category === c.id ? "on" : ""}
                  onClick={() => setCategory(c.id)}
                >
                  {c.label}
                </button>
              ))}
            </div>

            <div className="ptg-templates" role="radiogroup" aria-label="Animation style">
              {visibleTemplates.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  role="radio"
                  aria-checked={effect === item.id}
                  className={`ptg-template ${effect === item.id ? "selected" : ""}`}
                  onClick={() => chooseEffect(item)}
                >
                  <span className="ptg-template-icon" aria-hidden="true">{item.icon}</span>
                  <span className="ptg-template-copy">
                    <strong>
                      {item.name}
                      {item.isNew && <span style={newBadgeStyle}>NEW</span>}
                    </strong>
                    <small>{item.description}</small>
                  </span>
                  <span className="ptg-check" aria-hidden="true">
                    {effect === item.id ? "✓" : ""}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Step 3: customise */}
          <div className="ptg-card">
            <div className="ptg-card-head">
              <span className="ptg-num">3</span>
              <h3>Customise</h3>
              <button
                type="button"
                className="ptg-link"
                onClick={() =>
                  setOpts({ ...DEFAULT_OPTIONS, direction: template.direction })
                }
              >
                Reset settings
              </button>
            </div>

            <div className="ptg-tabs" role="tablist" aria-label="Settings">
              {tabs.map((tab) => (
                <button
                  type="button"
                  key={tab.id}
                  role="tab"
                  aria-selected={settingsTab === tab.id}
                  className={settingsTab === tab.id ? "on" : ""}
                  onClick={() => setSettingsTab(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="ptg-panel" role="tabpanel">
              {settingsTab === "motion" && (
                <>
                  <Slider
                    id="ptg-duration"
                    label="Loop length"
                    value={opts.duration}
                    min={1}
                    max={6}
                    step={0.2}
                    format={(v) => `${v.toFixed(1)} s`}
                    left="Quick"
                    right="Slow"
                    onChange={(v) => setOpt("duration", v)}
                  />
                  <Slider
                    id="ptg-intensity"
                    label="Effect strength"
                    value={opts.intensity}
                    min={25}
                    max={200}
                    step={5}
                    format={(v) => `${v}%`}
                    left="Subtle"
                    right="Extreme"
                    onChange={(v) => setOpt("intensity", v)}
                  />
                  <Segmented
                    label="Smoothness"
                    value={opts.fps}
                    options={[
                      { value: 10, label: "10 fps" },
                      { value: 15, label: "15 fps" },
                      { value: 20, label: "20 fps" },
                    ]}
                    hint="Higher values look smoother but make the file larger."
                    onChange={(v) => setOpt("fps", v)}
                  />
                  <Segmented<Direction>
                    label="Direction"
                    value={opts.direction}
                    options={[
                      { value: "forward", label: "Forward" },
                      { value: "reverse", label: "Reverse" },
                      { value: "boomerang", label: "Boomerang" },
                    ]}
                    hint="Boomerang plays forward then back for a seamless loop."
                    onChange={(v) => setOpt("direction", v)}
                  />
                  <Segmented
                    label="Looping"
                    value={opts.loopOnce ? "once" : "forever"}
                    options={[
                      { value: "forever", label: "Loop forever" },
                      { value: "once", label: "Play once" },
                    ]}
                    onChange={(v) => setOpt("loopOnce", v === "once")}
                  />
                </>
              )}

              {settingsTab === "look" && (
                <>
                  <Segmented<FitMode>
                    label="Framing"
                    value={opts.fit}
                    options={[
                      { value: "fit", label: "Fit whole photo" },
                      { value: "fill", label: "Fill frame" },
                    ]}
                    hint="Fill crops the edges so the photo covers the whole GIF."
                    onChange={(v) => setOpt("fit", v)}
                  />
                  {opts.fit === "fit" && (
                    <Swatches
                      label="Background"
                      value={opts.background}
                      colors={BACKGROUNDS}
                      onChange={(v) => setOpt("background", v)}
                    />
                  )}
                </>
              )}

              {settingsTab === "caption" && (
                <>
                  <div className="ptg-field">
                    <label className="ptg-field-label" htmlFor="ptg-caption">
                      Caption text
                    </label>
                    <input
                      id="ptg-caption"
                      type="text"
                      className="ptg-input"
                      placeholder="Add a short caption (optional)"
                      maxLength={60}
                      value={opts.captionText}
                      onChange={(e) => setOpt("captionText", e.target.value)}
                    />
                    <p className="ptg-hint">{opts.captionText.length}/60 characters</p>
                  </div>
                  <Segmented<CaptionPos>
                    label="Position"
                    value={opts.captionPos}
                    options={[
                      { value: "top", label: "Top" },
                      { value: "bottom", label: "Bottom" },
                    ]}
                    onChange={(v) => setOpt("captionPos", v)}
                  />
                  <Slider
                    id="ptg-caption-size"
                    label="Text size"
                    value={opts.captionSize}
                    min={14}
                    max={60}
                    step={2}
                    format={(v) => `${v}`}
                    left="Small"
                    right="Large"
                    onChange={(v) => setOpt("captionSize", v)}
                  />
                  <Swatches
                    label="Text colour"
                    value={opts.captionColor}
                    colors={CAPTION_COLORS}
                    onChange={(v) => setOpt("captionColor", v)}
                  />
                </>
              )}

              {settingsTab === "output" && (
                <>
                  <Segmented
                    label="Size (longest side)"
                    value={opts.size}
                    options={[
                      { value: 320, label: "320" },
                      { value: 480, label: "480" },
                      { value: 640, label: "640" },
                      { value: 720, label: "720" },
                    ]}
                    hint="Bigger GIFs take longer to create and make larger files. Ripple, RGB Split and Hologram are the heaviest effects."
                    onChange={(v) => setOpt("size", v)}
                  />
                  <Segmented
                    label="Colour quality"
                    value={opts.colors}
                    options={[
                      { value: 64, label: "Small" },
                      { value: 128, label: "Balanced" },
                      { value: 192, label: "High" },
                      { value: 256, label: "Best" },
                    ]}
                    hint="GIFs use up to 256 colours per frame. More colours look better but weigh more."
                    onChange={(v) => setOpt("colors", v)}
                  />
                </>
              )}
            </div>
          </div>
        </div>

        {/* ------------------------------ preview + actions ------------------------------ */}
        <aside className="ptg-side">
          <div className="ptg-stage">
            <div className="ptg-stage-head">
              <div className="ptg-tabs ptg-tabs-compact" role="tablist" aria-label="Preview">
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewTab === "preview"}
                  className={viewTab === "preview" ? "on" : ""}
                  onClick={() => setViewTab("preview")}
                >
                  Live preview
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewTab === "result"}
                  className={viewTab === "result" ? "on" : ""}
                  disabled={!result}
                  onClick={() => setViewTab("result")}
                >
                  GIF result
                  {isStale && <i className="ptg-dot" title="Settings changed" />}
                </button>
              </div>
              <span className="ptg-effect-pill">
                <span aria-hidden="true">{template.icon}</span> {template.name}
              </span>
            </div>

            <div className="ptg-frame">
              {viewTab === "preview" ? (
                photo ? (
                  <canvas
                    ref={previewRef}
                    width={previewDims.w}
                    height={previewDims.h}
                    aria-label="Live animation preview"
                  />
                ) : (
                  <div className="ptg-empty">
                    <span aria-hidden="true">▧</span>
                    <strong>Your animation appears here</strong>
                    <small>Upload a photo or try the sample to see it move.</small>
                  </div>
                )
              ) : (
                result && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={result.url} alt="Generated animated GIF" />
                )
              )}
            </div>

            {viewTab === "preview" && photo && (
              <div className="ptg-transport">
                <button
                  type="button"
                  className="ptg-play"
                  onClick={togglePlay}
                  aria-label={playing ? "Pause preview" : "Play preview"}
                >
                  {playing ? "❚❚" : "▶"}
                </button>
                <input
                  ref={scrubRef}
                  className="ptg-scrub"
                  type="range"
                  min={0}
                  max={0.999}
                  step={0.001}
                  defaultValue={0}
                  aria-label="Scrub through animation"
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    tRef.current = v;
                    setScrub(v);
                    if (playing) setPlaying(false);
                  }}
                />
                <span ref={timeRef} className="ptg-time">0.0s</span>
              </div>
            )}

            {photo && (
              <ul className="ptg-meta">
                <li>{outputDims.w}×{outputDims.h}</li>
                <li>{frames} frames</li>
                <li>{(loopMs / 1000).toFixed(1)} s</li>
                <li>{Math.round(1000 / delay)} fps</li>
              </ul>
            )}
          </div>

          <div className="ptg-run">
            {error && (
              <div className="ptg-error" role="alert">
                {error}
                <button type="button" aria-label="Dismiss" onClick={() => setError("")}>
                  ×
                </button>
              </div>
            )}

            <button
              type="button"
              className="ptg-generate"
              onClick={generateGif}
              disabled={!photo || isGenerating}
            >
              {isGenerating
                ? `Creating GIF… ${progress}%`
                : result
                ? "Create GIF again"
                : "Create animated GIF"}
            </button>

            {isGenerating && (
              <div className="ptg-progress">
                <div className="ptg-progress-track">
                  <div style={{ width: `${progress}%` }} />
                </div>
                <div className="ptg-progress-row">
                  <span>
                    {eta !== null && eta > 0
                      ? `About ${eta}s left. Keep this tab open.`
                      : "Rendering frames. Keep this tab open."}
                  </span>
                  <button
                    type="button"
                    className="ptg-link"
                    onClick={() => {
                      cancelRef.current = true;
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {result && !isGenerating && (
              <div className="ptg-result">
                <div className="ptg-result-head">
                  <h3>{isStale ? "Settings changed" : "Your GIF is ready"}</h3>
                  <span className={`ptg-badge ${isStale ? "warn" : ""}`}>
                    {isStale ? "Out of date" : "Ready"}
                  </span>
                </div>

                {isStale && (
                  <p className="ptg-stale">
                    This GIF doesn&apos;t include your latest changes. Create it
                    again to apply them.
                  </p>
                )}

                <dl className="ptg-stats">
                  <div>
                    <dt>File size</dt>
                    <dd>{formatBytes(result.bytes)}</dd>
                  </div>
                  <div>
                    <dt>Dimensions</dt>
                    <dd>
                      {result.w}×{result.h}
                    </dd>
                  </div>
                  <div>
                    <dt>Frames</dt>
                    <dd>{result.frames}</dd>
                  </div>
                  <div>
                    <dt>Length</dt>
                    <dd>{(result.durationMs / 1000).toFixed(1)} s</dd>
                  </div>
                </dl>

                {result.bytes > 8 * 1024 * 1024 && (
                  <p className="ptg-stale">
                    This file is large. For chat apps, try a smaller size, fewer
                    colours or a shorter loop.
                  </p>
                )}

                <a
                  className="ptg-download"
                  href={result.url}
                  download={`toolsab-${effect}.gif`}
                >
                  ↓ Download GIF
                </a>
              </div>
            )}
          </div>
        </aside>
      </div>

      <p className="ptg-footnote">
        Your photo is processed locally and never uploaded. GIFs are limited to
        256 colours per frame, so the download may look slightly different from
        the live preview.
      </p>
    </section>
  );
}