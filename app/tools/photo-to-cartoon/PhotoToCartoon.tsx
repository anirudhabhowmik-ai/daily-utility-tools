"use client";

import React, { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/*  Types & constants                                                  */
/* ------------------------------------------------------------------ */

type CartoonStyle =
  | "classic"
  | "comic"
  | "anime"
  | "vector"
  | "colorpop"
  | "sketch";

type ViewMode = "slider" | "side";
type ExportFormat = "png" | "jpeg" | "webp";

interface Settings {
  smoothness: number; // 0-100  edge-preserving smoothing
  levels: number; // 3-24   colour palette size
  edgeStrength: number; // 0-100  how many outlines appear
  edgeThickness: number; // 1-4    outline width
  saturation: number; // 50-200 %
  contrast: number; // 70-150 %
  brightness: number; // -40..40
  halftone: number; // 0-100  comic dots
}

const STYLES: {
  id: CartoonStyle;
  name: string;
  description: string;
  icon: string;
  defaults: Settings;
}[] = [
  {
    id: "classic",
    name: "Classic Cartoon",
    description: "Smooth colours and dark cartoon outlines",
    icon: "🎨",
    defaults: {
      smoothness: 55,
      levels: 10,
      edgeStrength: 60,
      edgeThickness: 2,
      saturation: 115,
      contrast: 105,
      brightness: 0,
      halftone: 0,
    },
  },
  {
    id: "comic",
    name: "Comic Book",
    description: "Bold ink lines with halftone shading",
    icon: "💥",
    defaults: {
      smoothness: 40,
      levels: 8,
      edgeStrength: 85,
      edgeThickness: 2,
      saturation: 125,
      contrast: 125,
      brightness: 0,
      halftone: 45,
    },
  },
  {
    id: "anime",
    name: "Anime",
    description: "Clean thin lines and soft flat shading",
    icon: "✨",
    defaults: {
      smoothness: 75,
      levels: 7,
      edgeStrength: 45,
      edgeThickness: 1,
      saturation: 120,
      contrast: 108,
      brightness: 6,
      halftone: 0,
    },
  },
  {
    id: "vector",
    name: "Vector Art",
    description: "Flat colours and simplified shapes",
    icon: "🖌️",
    defaults: {
      smoothness: 70,
      levels: 5,
      edgeStrength: 30,
      edgeThickness: 1,
      saturation: 110,
      contrast: 105,
      brightness: 0,
      halftone: 0,
    },
  },
  {
    id: "colorpop",
    name: "Color Pop",
    description: "Vibrant colours and strong contrast",
    icon: "🌈",
    defaults: {
      smoothness: 45,
      levels: 14,
      edgeStrength: 35,
      edgeThickness: 1,
      saturation: 160,
      contrast: 115,
      brightness: 4,
      halftone: 0,
    },
  },
  {
    id: "sketch",
    name: "Pencil Sketch",
    description: "Hand-drawn pencil look. Lower intensity keeps colour",
    icon: "✏️",
    defaults: {
      smoothness: 30,
      levels: 8,
      edgeStrength: 70,
      edgeThickness: 1,
      saturation: 100,
      contrast: 110,
      brightness: 0,
      halftone: 0,
    },
  },
];

const PREVIEW_MAX = 960;
const MAX_FILE_MB = 25;
const MAX_MEGAPIXELS = 60;

const EXPORT_SIZES: { value: string; label: string }[] = [
  { value: "1200", label: "Standard (1200 px)" },
  { value: "2000", label: "HD (2000 px)" },
  { value: "3000", label: "Ultra (3000 px)" },
];

const getStyle = (id: CartoonStyle) =>
  STYLES.find((s) => s.id === id) ?? STYLES[0];

/* ------------------------------------------------------------------ */
/*  Image-processing helpers (pure functions)                          */
/* ------------------------------------------------------------------ */

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = clamp((x - e0) / (e1 - e0 || 1), 0, 1);
  return t * t * (3 - 2 * t);
};

const nextFrame = () => new Promise<void>((r) => setTimeout(r, 0));

/** Separable box blur on a single-channel float image (clamped edges). */
function boxBlur(
  src: Float32Array,
  w: number,
  h: number,
  r: number
): Float32Array {
  if (r < 1) return src.slice();
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const div = 2 * r + 1;

  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += src[row + clamp(k, 0, w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / div;
      sum += src[row + Math.min(w - 1, x + r + 1)] - src[row + Math.max(0, x - r)];
    }
  }

  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += tmp[clamp(k, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / div;
      sum +=
        tmp[Math.min(h - 1, y + r + 1) * w + x] -
        tmp[Math.max(0, y - r) * w + x];
    }
  }

  return out;
}

/** Three box-blur passes approximate a Gaussian blur. */
function gaussianBlur(src: Float32Array, w: number, h: number, r: number) {
  let a = boxBlur(src, w, h, r);
  a = boxBlur(a, w, h, r);
  return boxBlur(a, w, h, r);
}

/** Separable max filter used to thicken outlines. */
function maxFilter(src: Float32Array, w: number, h: number, r: number) {
  if (r < 1) return src;
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let m = 0;
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w - 1, x + r);
      for (let k = x0; k <= x1; k++) {
        const v = src[row + k];
        if (v > m) m = v;
      }
      tmp[row + x] = m;
    }
  }

  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h - 1, y + r);
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (let k = y0; k <= y1; k++) {
        const v = tmp[k * w + x];
        if (v > m) m = v;
      }
      out[y * w + x] = m;
    }
  }

  return out;
}

/**
 * Edge-preserving smoothing (bilateral filter). It flattens skin and
 * textures while keeping the sharp boundaries that cartoons rely on.
 */
async function bilateralFilter(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  radius: number,
  sigmaR: number,
  isCancelled: () => boolean
): Promise<Uint8ClampedArray | null> {
  const out = new Uint8ClampedArray(src.length);
  const size = radius * 2 + 1;

  const spatial = new Float32Array(size * size);
  const sigmaS = radius / 1.6 + 0.4;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      spatial[(dy + radius) * size + (dx + radius)] = Math.exp(
        -(dx * dx + dy * dy) / (2 * sigmaS * sigmaS)
      );
    }
  }

  // Range weight indexed by the sum of absolute channel differences (0-765).
  const range = new Float32Array(766);
  for (let i = 0; i < 766; i++) {
    const d = i / 3;
    range[i] = Math.exp(-(d * d) / (2 * sigmaR * sigmaR));
  }

  for (let y = 0; y < h; y++) {
    if (y % 24 === 0) {
      await nextFrame();
      if (isCancelled()) return null;
    }

    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const r0 = src[i];
      const g0 = src[i + 1];
      const b0 = src[i + 2];

      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sw = 0;

      for (let dy = -radius; dy <= radius; dy++) {
        const yy = y + dy < 0 ? 0 : y + dy >= h ? h - 1 : y + dy;
        const rowBase = yy * w;
        const sBase = (dy + radius) * size + radius;

        for (let dx = -radius; dx <= radius; dx++) {
          const xx = x + dx < 0 ? 0 : x + dx >= w ? w - 1 : x + dx;
          const j = (rowBase + xx) * 4;
          const rr = src[j];
          const gg = src[j + 1];
          const bb = src[j + 2];

          const diff =
            Math.abs(rr - r0) + Math.abs(gg - g0) + Math.abs(bb - b0);
          const wt = spatial[sBase + dx] * range[diff];

          sr += rr * wt;
          sg += gg * wt;
          sb += bb * wt;
          sw += wt;
        }
      }

      out[i] = sr / sw;
      out[i + 1] = sg / sw;
      out[i + 2] = sb / sw;
      out[i + 3] = 255;
    }
  }

  return out;
}

/**
 * K-means colour palette from a fixed, seeded sample, so the same photo
 * and settings always give the same palette (no flicker while sliding).
 */
function buildPalette(px: Uint8ClampedArray, k: number): Float32Array {
  const n = px.length / 4;
  const count = Math.min(6000, n);

  let seed = 1337;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const samples = new Float32Array(count * 3);
  for (let s = 0; s < count; s++) {
    const idx = Math.floor(rand() * n) * 4;
    samples[s * 3] = px[idx];
    samples[s * 3 + 1] = px[idx + 1];
    samples[s * 3 + 2] = px[idx + 2];
  }

  const centers = new Float32Array(k * 3);
  const dist = new Float32Array(count).fill(Infinity);

  // k-means++ initialisation
  let first = Math.floor(rand() * count);
  for (let c = 0; c < k; c++) {
    centers[c * 3] = samples[first * 3];
    centers[c * 3 + 1] = samples[first * 3 + 1];
    centers[c * 3 + 2] = samples[first * 3 + 2];

    let total = 0;
    for (let s = 0; s < count; s++) {
      const dr = samples[s * 3] - centers[c * 3];
      const dg = samples[s * 3 + 1] - centers[c * 3 + 1];
      const db = samples[s * 3 + 2] - centers[c * 3 + 2];
      const d = dr * dr + dg * dg + db * db;
      if (d < dist[s]) dist[s] = d;
      total += dist[s];
    }

    let pick = rand() * total;
    first = count - 1;
    for (let s = 0; s < count; s++) {
      pick -= dist[s];
      if (pick <= 0) {
        first = s;
        break;
      }
    }
  }

  // Lloyd iterations
  const sums = new Float32Array(k * 3);
  const counts = new Uint32Array(k);

  for (let it = 0; it < 8; it++) {
    sums.fill(0);
    counts.fill(0);

    for (let s = 0; s < count; s++) {
      const r = samples[s * 3];
      const g = samples[s * 3 + 1];
      const b = samples[s * 3 + 2];
      let best = 0;
      let bestD = Infinity;
      for (let c = 0; c < k; c++) {
        const dr = r - centers[c * 3];
        const dg = g - centers[c * 3 + 1];
        const db = b - centers[c * 3 + 2];
        const d = dr * dr + dg * dg + db * db;
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      sums[best * 3] += r;
      sums[best * 3 + 1] += g;
      sums[best * 3 + 2] += b;
      counts[best]++;
    }

    for (let c = 0; c < k; c++) {
      if (counts[c] > 0) {
        centers[c * 3] = sums[c * 3] / counts[c];
        centers[c * 3 + 1] = sums[c * 3 + 1] / counts[c];
        centers[c * 3 + 2] = sums[c * 3 + 2] / counts[c];
      }
    }
  }

  return centers;
}

/** Sobel edge magnitude on a (pre-blurred) grayscale image. */
function sobel(gray: Float32Array, w: number, h: number): Float32Array {
  const mag = new Float32Array(w * h);

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const a = gray[p - w - 1];
      const b = gray[p - w];
      const c = gray[p - w + 1];
      const d = gray[p - 1];
      const f = gray[p + 1];
      const g = gray[p + w - 1];
      const hh = gray[p + w];
      const j = gray[p + w + 1];

      const gx = -a + c - 2 * d + 2 * f - g + j;
      const gy = -a - 2 * b - c + g + 2 * hh + j;
      mag[p] = Math.sqrt(gx * gx + gy * gy);
    }
  }

  return mag;
}

/**
 * Full cartoon pipeline.
 * Returns false when cancelled (a newer job replaced this one).
 */
async function renderCartoon(
  image: HTMLImageElement,
  target: HTMLCanvasElement,
  maxDim: number,
  style: CartoonStyle,
  intensity: number,
  cfg: Settings,
  isCancelled: () => boolean,
  onStage?: (label: string) => void
): Promise<boolean> {
  const natW = image.naturalWidth;
  const natH = image.naturalHeight;
  const scale = Math.min(1, maxDim / Math.max(natW, natH));
  const w = Math.max(1, Math.round(natW * scale));
  const h = Math.max(1, Math.round(natH * scale));
  const n = w * h;

  // Work on an off-screen canvas so the visible preview never flashes.
  const work = document.createElement("canvas");
  work.width = w;
  work.height = h;
  const wctx = work.getContext("2d", { willReadFrequently: true });
  if (!wctx) throw new Error("Your browser does not support image processing.");

  wctx.fillStyle = "#ffffff";
  wctx.fillRect(0, 0, w, h);
  wctx.imageSmoothingEnabled = true;
  wctx.imageSmoothingQuality = "high";
  wctx.drawImage(image, 0, 0, w, h);

  const src = wctx.getImageData(0, 0, w, h).data;
  const s = intensity / 100;
  const sizeScale = clamp(Math.max(w, h) / 1000, 0.7, 1.8);

  /* 1. Edge-preserving smoothing ---------------------------------- */
  onStage?.("Smoothing details…");
  await nextFrame();
  if (isCancelled()) return false;

  const radius = Math.round(clamp((cfg.smoothness / 100) * 4 * sizeScale, 0, 5));
  const sigmaR = 18 + cfg.smoothness * 0.35;
  let smooth: Uint8ClampedArray = src.slice();

  if (radius >= 1) {
    const passes = cfg.smoothness > 65 ? 2 : 1;
    for (let p = 0; p < passes; p++) {
      const res = await bilateralFilter(
        smooth,
        w,
        h,
        radius,
        sigmaR,
        isCancelled
      );
      if (!res) return false;
      smooth = res;
    }
  }

  /* 2. Colour adjustments ----------------------------------------- */
  onStage?.("Adjusting colours…");
  await nextFrame();
  if (isCancelled()) return false;

  const mix = 0.35 + 0.65 * s;
  const sat = 1 + (cfg.saturation / 100 - 1) * mix;
  const con = 1 + (cfg.contrast / 100 - 1) * mix;
  const bri = cfg.brightness * mix * 2.55;

  const adj = new Uint8ClampedArray(n * 4);
  const gray = new Float32Array(n);

  for (let p = 0; p < n; p++) {
    const i = p * 4;
    let r = smooth[i];
    let g = smooth[i + 1];
    let b = smooth[i + 2];

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    r = lum + (r - lum) * sat;
    g = lum + (g - lum) * sat;
    b = lum + (b - lum) * sat;

    r = (r - 128) * con + 128 + bri;
    g = (g - 128) * con + 128 + bri;
    b = (b - 128) * con + 128 + bri;

    adj[i] = r;
    adj[i + 1] = g;
    adj[i + 2] = b;
    adj[i + 3] = 255;

    gray[p] = 0.299 * adj[i] + 0.587 * adj[i + 1] + 0.114 * adj[i + 2];
  }

  /* 3. Outlines ---------------------------------------------------- */
  onStage?.("Drawing outlines…");
  await nextFrame();
  if (isCancelled()) return false;

  const edgeOpacity = clamp(s * 1.4, 0, 1);
  let edge: Float32Array = new Float32Array(n);

  if (cfg.edgeStrength > 0 && edgeOpacity > 0) {
    const blurred = gaussianBlur(gray, w, h, 1);
    const mag = sobel(blurred, w, h);
    const threshold = 190 - (cfg.edgeStrength / 100) * 150;

    for (let p = 0; p < n; p++) {
      edge[p] = smoothstep(threshold, threshold + 120, mag[p]);
    }

    const thick = Math.max(
      1,
      Math.round(cfg.edgeThickness * Math.max(1, Math.max(w, h) / 1000))
    );

    if (thick > 1) {
      edge = maxFilter(edge, w, h, thick - 1);
      edge = boxBlur(edge, w, h, 1); // anti-alias the thicker line
    }
  }

  if (isCancelled()) return false;

  const out = new Uint8ClampedArray(n * 4);

  /* 4a. Pencil sketch ---------------------------------------------- */
  if (style === "sketch") {
    onStage?.("Sketching…");
    await nextFrame();
    if (isCancelled()) return false;

    const inv = new Float32Array(n);
    for (let p = 0; p < n; p++) inv[p] = 255 - gray[p];

    const blurR = Math.max(
      2,
      Math.round((4 + (cfg.smoothness / 100) * 10) * sizeScale)
    );
    const blurredInv = gaussianBlur(inv, w, h, blurR);
    const colorAmt = clamp(1 - s * 1.1, 0, 0.75);

    for (let p = 0; p < n; p++) {
      const i = p * 4;
      // Colour-dodge blend gives the classic pencil effect.
      let g = Math.min(255, (gray[p] * 255) / Math.max(1, 255 - blurredInv[p]));
      g = Math.pow(g / 255, 1.25) * 255;
      g *= 1 - edge[p] * 0.5 * edgeOpacity;

      const gv = g / 255;
      // Slight warm paper tone.
      const pr = gv * 252;
      const pg = gv * 249;
      const pb = gv * 242;

      out[i] = pr * (1 - colorAmt) + adj[i] * gv * colorAmt;
      out[i + 1] = pg * (1 - colorAmt) + adj[i + 1] * gv * colorAmt;
      out[i + 2] = pb * (1 - colorAmt) + adj[i + 2] * gv * colorAmt;
      out[i + 3] = 255;
    }
  } else {
    /* 4b. Colour quantisation (k-means palette) ------------------- */
    onStage?.("Building colour palette…");
    await nextFrame();
    if (isCancelled()) return false;

    const k = clamp(Math.round(cfg.levels), 2, 32);
    const palette = buildPalette(adj, k);
    const qAmount =
      style === "vector"
        ? clamp(0.6 + 0.4 * s, 0, 1)
        : clamp(0.4 + 0.6 * s, 0, 1);

    const inkR = 24;
    const inkG = 22;
    const inkB = 30;

    // Halftone setup (comic style)
    const dots = style === "comic" ? cfg.halftone / 100 : 0;
    const cell = Math.max(4, Math.round(Math.max(w, h) / 170));
    const cos45 = Math.SQRT1_2;

    for (let y = 0; y < h; y++) {
      if (y % 64 === 0) {
        await nextFrame();
        if (isCancelled()) return false;
      }

      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        const i = p * 4;
        const r = adj[i];
        const g = adj[i + 1];
        const b = adj[i + 2];

        let best = 0;
        let bestD = Infinity;
        for (let c = 0; c < k; c++) {
          const dr = r - palette[c * 3];
          const dg = g - palette[c * 3 + 1];
          const db = b - palette[c * 3 + 2];
          const d = dr * dr + dg * dg + db * db;
          if (d < bestD) {
            bestD = d;
            best = c;
          }
        }

        let outR = r + (palette[best * 3] - r) * qAmount;
        let outG = g + (palette[best * 3 + 1] - g) * qAmount;
        let outB = b + (palette[best * 3 + 2] - b) * qAmount;

        if (dots > 0) {
          const l = gray[p] / 255;
          const u = (x + y) * cos45;
          const v = (y - x) * cos45;
          const fu = (((u % cell) + cell) % cell) - cell / 2;
          const fv = (((v % cell) + cell) % cell) - cell / 2;
          const d = Math.sqrt(fu * fu + fv * fv);
          const dotRadius = clamp((0.7 - l) / 0.7, 0, 1) * cell * 0.62;
          const coverage = clamp(dotRadius - d + 0.5, 0, 1);
          const shade = 1 - 0.42 * coverage * dots;
          outR *= shade;
          outG *= shade;
          outB *= shade;
        }

        const a = edge[p] * edgeOpacity * 0.92;
        out[i] = outR + (inkR - outR) * a;
        out[i + 1] = outG + (inkG - outG) * a;
        out[i + 2] = outB + (inkB - outB) * a;
        out[i + 3] = 255;
      }
    }
  }

  if (isCancelled()) return false;

  /* 5. Paint result to the target canvas ---------------------------- */
  const tctx = target.getContext("2d");
  if (!tctx) throw new Error("Your browser does not support image processing.");

  if (target.width !== w || target.height !== h) {
    target.width = w;
    target.height = h;
  }

  const result = tctx.createImageData(w, h);
  result.data.set(out);
  tctx.putImageData(result, 0, 0);

  return true;
}

/* ------------------------------------------------------------------ */
/*  Premium slider (own component so its styles are always scoped)     */
/* ------------------------------------------------------------------ */

interface PremiumSliderProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  leftLabel?: string;
  rightLabel?: string;
  onChange: (value: number) => void;
}

function PremiumSlider({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  leftLabel,
  rightLabel,
  onChange,
}: PremiumSliderProps) {
  const pct = clamp(((value - min) / (max - min || 1)) * 100, 0, 100);
  const fill = { "--pct": `${pct}%` } as React.CSSProperties;

  return (
    <div className="ps">
      <div className="ps-head">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id} className="ps-value">
          {value}
          {unit}
        </output>
      </div>

      <input
        id={id}
        className="ps-range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={fill}
        onChange={(e) => onChange(Number(e.target.value))}
      />

      {(leftLabel || rightLabel) && (
        <div className="ps-foot">
          <span>{leftLabel}</span>
          <span>{rightLabel}</span>
        </div>
      )}

      <style jsx>{`
        .ps {
          --ps-accent: #ff5a1f;
          --ps-accent-2: #ff9a3d;
          --ps-track: var(--slider-track, rgba(127, 127, 135, 0.22));
          padding: 14px 16px 12px;
          border: 1px solid var(--border, #e6e6e6);
          border-radius: 14px;
          background: var(--card-bg, #ffffff);
          transition: border-color 0.2s ease, box-shadow 0.2s ease;
        }

        .ps:hover,
        .ps:focus-within {
          border-color: rgba(255, 90, 31, 0.45);
          box-shadow: 0 4px 18px rgba(255, 90, 31, 0.08);
        }

        .ps-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 10px;
        }

        .ps-head label {
          font-size: 13.5px;
          font-weight: 650;
          letter-spacing: -0.005em;
        }

        .ps-value {
          min-width: 52px;
          padding: 3px 10px;
          border-radius: 999px;
          text-align: center;
          font-size: 12px;
          font-weight: 750;
          font-variant-numeric: tabular-nums;
          color: var(--ps-accent);
          background: rgba(255, 90, 31, 0.1);
        }

        .ps-range {
          -webkit-appearance: none;
          appearance: none;
          display: block;
          width: 100%;
          height: 24px;
          margin: 0;
          background: transparent;
          cursor: pointer;
        }

        .ps-range:focus {
          outline: none;
        }

        .ps-range::-webkit-slider-runnable-track {
          height: 6px;
          border-radius: 999px;
          background: linear-gradient(
            90deg,
            var(--ps-accent-2) 0%,
            var(--ps-accent) var(--pct),
            var(--ps-track) var(--pct),
            var(--ps-track) 100%
          );
        }

        .ps-range::-moz-range-track {
          height: 6px;
          border-radius: 999px;
          background: linear-gradient(
            90deg,
            var(--ps-accent-2) 0%,
            var(--ps-accent) var(--pct),
            var(--ps-track) var(--pct),
            var(--ps-track) 100%
          );
        }

        .ps-range::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 20px;
          height: 20px;
          margin-top: -7px;
          border: 0;
          border-radius: 50%;
          background: radial-gradient(
            circle,
            var(--ps-accent) 0 32%,
            #ffffff 36%
          );
          box-shadow: 0 1px 5px rgba(0, 0, 0, 0.3),
            0 0 0 1px rgba(0, 0, 0, 0.06);
          transition: transform 0.15s ease, box-shadow 0.15s ease;
        }

        .ps-range::-moz-range-thumb {
          width: 20px;
          height: 20px;
          border: 0;
          border-radius: 50%;
          background: radial-gradient(
            circle,
            var(--ps-accent) 0 32%,
            #ffffff 36%
          );
          box-shadow: 0 1px 5px rgba(0, 0, 0, 0.3),
            0 0 0 1px rgba(0, 0, 0, 0.06);
          transition: transform 0.15s ease, box-shadow 0.15s ease;
        }

        .ps-range:hover::-webkit-slider-thumb {
          transform: scale(1.12);
        }

        .ps-range:hover::-moz-range-thumb {
          transform: scale(1.12);
        }

        .ps-range:active::-webkit-slider-thumb {
          transform: scale(1.18);
          box-shadow: 0 1px 5px rgba(0, 0, 0, 0.3),
            0 0 0 6px rgba(255, 90, 31, 0.18);
        }

        .ps-range:active::-moz-range-thumb {
          transform: scale(1.18);
          box-shadow: 0 1px 5px rgba(0, 0, 0, 0.3),
            0 0 0 6px rgba(255, 90, 31, 0.18);
        }

        .ps-range:focus-visible::-webkit-slider-thumb {
          box-shadow: 0 1px 5px rgba(0, 0, 0, 0.3),
            0 0 0 5px rgba(255, 90, 31, 0.35);
        }

        .ps-range:focus-visible::-moz-range-thumb {
          box-shadow: 0 1px 5px rgba(0, 0, 0, 0.3),
            0 0 0 5px rgba(255, 90, 31, 0.35);
        }

        .ps-foot {
          display: flex;
          justify-content: space-between;
          gap: 8px;
          margin-top: 4px;
          font-size: 11px;
          color: var(--muted, #777);
        }

        @media (prefers-reduced-motion: reduce) {
          .ps,
          .ps-range::-webkit-slider-thumb,
          .ps-range::-moz-range-thumb {
            transition: none;
          }
        }
      `}</style>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function PhotoToCartoon() {
  const [imageUrl, setImageUrl] = useState("");
  const [imageSize, setImageSize] = useState({ w: 1, h: 1 });
  const [fileInfo, setFileInfo] = useState({ name: "", size: 0 });

  const [style, setStyle] = useState<CartoonStyle>("classic");
  const [intensity, setIntensity] = useState(65);
  const [settings, setSettings] = useState<Settings>(
    () => getStyle("classic").defaults
  );
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [viewMode, setViewMode] = useState<ViewMode>("slider");
  const [comparePos, setComparePos] = useState(50);

  const [isProcessing, setIsProcessing] = useState(false);
  const [stage, setStage] = useState("");
  const [renderMs, setRenderMs] = useState(0);
  const [outputSize, setOutputSize] = useState({ w: 0, h: 0 });

  const [exportSize, setExportSize] = useState("2000");
  const [exportFormat, setExportFormat] = useState<ExportFormat>("png");
  const [exportQuality, setExportQuality] = useState(92);
  const [isExporting, setIsExporting] = useState(false);
  const [exportStage, setExportStage] = useState("");
  const [copied, setCopied] = useState(false);

  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const urlRef = useRef("");
  const jobRef = useRef(0);
  const compareRef = useRef<HTMLDivElement>(null);
  const draggingCompare = useRef(false);

  /* ---------------- file handling ---------------- */

  const handleFile = (file?: File | null) => {
    if (!file) return;

    setError("");

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Please upload a JPG, PNG or WebP image.");
      return;
    }

    if (file.size > MAX_FILE_MB * 1024 * 1024) {
      setError(`Image size must be less than ${MAX_FILE_MB} MB.`);
      return;
    }

    const url = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      const megapixels = (image.naturalWidth * image.naturalHeight) / 1e6;
      if (megapixels > MAX_MEGAPIXELS) {
        URL.revokeObjectURL(url);
        setError(
          `This image is too large (${Math.round(
            megapixels
          )} MP). Please use an image under ${MAX_MEGAPIXELS} MP.`
        );
        return;
      }

      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = url;
      imageRef.current = image;

      setImageSize({ w: image.naturalWidth, h: image.naturalHeight });
      setFileInfo({ name: file.name, size: file.size });
      setImageUrl(url);
    };

    image.onerror = () => {
      URL.revokeObjectURL(url);
      setError("Unable to read this image. Please try another file.");
    };

    image.src = url;
  };

  // Paste an image from the clipboard (Ctrl/Cmd + V).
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

  // Free the object URL when the tool unmounts.
  useEffect(() => {
    return () => {
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  /* ---------------- live preview (debounced) ---------------- */

  useEffect(() => {
    const image = imageRef.current;
    const canvas = canvasRef.current;
    if (!imageUrl || !image || !canvas) return;

    const job = ++jobRef.current;

    const timer = setTimeout(async () => {
      setIsProcessing(true);
      setError("");
      const started = performance.now();

      try {
        const ok = await renderCartoon(
          image,
          canvas,
          PREVIEW_MAX,
          style,
          intensity,
          settings,
          () => job !== jobRef.current,
          setStage
        );

        if (ok && job === jobRef.current) {
          setRenderMs(Math.round(performance.now() - started));
          setOutputSize({ w: canvas.width, h: canvas.height });
          setIsProcessing(false);
        }
      } catch (err) {
        console.error(err);
        if (job === jobRef.current) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to process this image. Please try another photo."
          );
          setIsProcessing(false);
        }
      }
    }, 140);

    return () => {
      clearTimeout(timer);
      jobRef.current++;
    };
  }, [imageUrl, style, intensity, settings, viewMode]);

  /* ---------------- controls ---------------- */

  const chooseStyle = (id: CartoonStyle) => {
    setStyle(id);
    setSettings(getStyle(id).defaults);
  };

  const updateSetting = (key: keyof Settings, value: number) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const resetSettings = () => {
    setIntensity(65);
    setSettings(getStyle(style).defaults);
  };

  const resetTool = () => {
    jobRef.current++;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = "";
    imageRef.current = null;

    setImageUrl("");
    setStyle("classic");
    setSettings(getStyle("classic").defaults);
    setIntensity(65);
    setShowAdvanced(false);
    setViewMode("slider");
    setComparePos(50);
    setIsProcessing(false);
    setError("");
    setCopied(false);

    if (inputRef.current) inputRef.current.value = "";
  };

  /* ---------------- compare slider ---------------- */

  const updateCompare = (clientX: number) => {
    const el = compareRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    setComparePos(clamp(((clientX - rect.left) / rect.width) * 100, 0, 100));
  };

  /* ---------------- export ---------------- */

  const renderForExport = async (): Promise<HTMLCanvasElement | null> => {
    const image = imageRef.current;
    if (!image) return null;

    const target = document.createElement("canvas");
    const ok = await renderCartoon(
      image,
      target,
      Number(exportSize),
      style,
      intensity,
      settings,
      () => false,
      setExportStage
    );
    return ok ? target : null;
  };

  const canvasToBlob = (
    canvas: HTMLCanvasElement,
    type: string,
    quality?: number
  ) =>
    new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, type, quality)
    );

  const downloadImage = async () => {
    if (!imageUrl || isExporting) return;
    setIsExporting(true);
    setError("");

    try {
      const canvas = await renderForExport();
      if (!canvas) throw new Error("Export was cancelled.");

      setExportStage("Saving file…");
      const mime = `image/${exportFormat}`;
      const blob = await canvasToBlob(
        canvas,
        mime,
        exportFormat === "png" ? undefined : exportQuality / 100
      );
      if (!blob) throw new Error("Unable to create the image file.");

      const ext = exportFormat === "jpeg" ? "jpg" : exportFormat;
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.download = `toolsab-cartoon-${style}.${ext}`;
      link.href = url;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (err) {
      console.error(err);
      setError(
        err instanceof Error
          ? err.message
          : "Unable to download the image. Please try again."
      );
    } finally {
      setIsExporting(false);
      setExportStage("");
    }
  };

  const copyImage = async () => {
    if (!imageUrl || isExporting) return;

    if (
      typeof ClipboardItem === "undefined" ||
      !navigator.clipboard ||
      !navigator.clipboard.write
    ) {
      setError("Copying images is not supported in this browser.");
      return;
    }

    setIsExporting(true);
    setError("");

    try {
      const canvas = await renderForExport();
      if (!canvas) throw new Error("Copy was cancelled.");

      const blob = await canvasToBlob(canvas, "image/png");
      if (!blob) throw new Error("Unable to create the image.");

      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error(err);
      setError("Unable to copy the image. Try downloading it instead.");
    } finally {
      setIsExporting(false);
      setExportStage("");
    }
  };

  /* ---------------- render helpers ---------------- */

  const formatBytes = (bytes: number) =>
    bytes > 1024 * 1024
      ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
      : `${Math.max(1, Math.round(bytes / 1024))} KB`;

  const renderSlider = (
    id: keyof Settings,
    label: string,
    min: number,
    max: number,
    step: number,
    unit: string,
    left: string,
    right: string
  ) => (
    <PremiumSlider
      key={id}
      id={`adv-${id}`}
      label={label}
      value={settings[id]}
      min={min}
      max={max}
      step={step}
      unit={unit}
      leftLabel={left}
      rightLabel={right}
      onChange={(v) => updateSetting(id, v)}
    />
  );

  const ratio = imageSize.w / imageSize.h;
  const boxStyle: React.CSSProperties = {
    aspectRatio: `${imageSize.w} / ${imageSize.h}`,
    width: `min(100%, calc(var(--stage-h, 68vh) * ${ratio.toFixed(4)}))`,
  };

  const isSketch = style === "sketch";

  /* ---------------- UI ---------------- */

  return (
    <ToolShell title="Photo to Cartoon Generator" onReset={resetTool} wide>
      <div className="cartoon-tool">
        {!imageUrl ? (
          <div
            className={`upload-area ${dragging ? "is-dragging" : ""}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              handleFile(e.dataTransfer.files?.[0]);
            }}
          >
            <div className="upload-icon">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                width="36"
                height="36"
              >
                <path d="M12 16V4m0 0L7 9m5-5 5 5" />
                <path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
              </svg>
            </div>

            <h2>Turn Your Photo Into a Cartoon</h2>
            <p>
              Choose from six art styles, fine-tune every detail and export in
              HD, all directly in your browser.
            </p>

            <button
              type="button"
              className="primary-button"
              onClick={() => inputRef.current?.click()}
            >
              <span>＋</span> Upload Your Photo
            </button>

            <div className="upload-meta">
              Drag and drop, or paste with Ctrl+V · JPG, PNG or WebP · Maximum{" "}
              {MAX_FILE_MB} MB
            </div>

            <div className="privacy-note">
              <span>🔒</span> Your photo never leaves your device.
            </div>
          </div>
        ) : (
          <>
            <div className="editor-heading">
              <div>
                <h2>Cartoon Editor</h2>
                <p>
                  {fileInfo.name
                    ? `${fileInfo.name} · ${imageSize.w}×${imageSize.h} · ${formatBytes(
                        fileInfo.size
                      )}`
                    : "Choose a style and adjust your cartoon effect."}
                </p>
              </div>

              <button
                type="button"
                className="secondary-button"
                onClick={() => inputRef.current?.click()}
              >
                Replace Photo
              </button>
            </div>

            <div className="workspace">
              <section className="stage" aria-label="Preview">
            {/* View mode */}
            <div className="toolbar">
              <div className="segmented" role="tablist" aria-label="Preview mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "slider"}
                  className={viewMode === "slider" ? "on" : ""}
                  onClick={() => setViewMode("slider")}
                >
                  Compare slider
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={viewMode === "side"}
                  className={viewMode === "side" ? "on" : ""}
                  onClick={() => setViewMode("side")}
                >
                  Side by side
                </button>
              </div>

              <div className="status">
                {isProcessing ? (
                  <span className="processing-label">
                    {stage || "Processing…"}
                  </span>
                ) : renderMs > 0 ? (
                  <span>
                    {outputSize.w}×{outputSize.h} preview · {renderMs} ms
                  </span>
                ) : null}
              </div>
            </div>

            {/* Preview */}
            {viewMode === "slider" ? (
              <div
                className="compare"
                ref={compareRef}
                style={boxStyle}
                onPointerDown={(e) => {
                  draggingCompare.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  updateCompare(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (draggingCompare.current) updateCompare(e.clientX);
                }}
                onPointerUp={() => {
                  draggingCompare.current = false;
                }}
                onPointerCancel={() => {
                  draggingCompare.current = false;
                }}
              >
                <canvas
                  ref={canvasRef}
                  className="layer"
                  aria-label="Generated cartoon image"
                />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={imageUrl}
                  alt="Original uploaded photo"
                  className="layer"
                  draggable={false}
                  style={{ clipPath: `inset(0 ${100 - comparePos}% 0 0)` }}
                />
                <span className="tag tag-left">Original</span>
                <span className="tag tag-right">Cartoon</span>

                <div
                  className="divider"
                  style={{ left: `${comparePos}%` }}
                  role="slider"
                  tabIndex={0}
                  aria-label="Compare original and cartoon"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(comparePos)}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowLeft")
                      setComparePos((p) => clamp(p - 5, 0, 100));
                    if (e.key === "ArrowRight")
                      setComparePos((p) => clamp(p + 5, 0, 100));
                  }}
                >
                  <span className="knob">⇄</span>
                </div>

                {isProcessing && <div className="busy-bar" />}
              </div>
            ) : (
              <div className="preview-grid">
                <div className="preview-panel">
                  <div className="preview-label">ORIGINAL PHOTO</div>
                  <div className="preview-image">
                    <div className="box" style={{ aspectRatio: boxStyle.aspectRatio }}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imageUrl}
                        alt="Original uploaded photo"
                        className="layer"
                      />
                    </div>
                  </div>
                </div>

                <div className="preview-panel">
                  <div className="preview-label">CARTOON RESULT</div>
                  <div className="preview-image">
                    <div className="box" style={{ aspectRatio: boxStyle.aspectRatio }}>
                      <canvas
                        ref={canvasRef}
                        className="layer"
                        aria-label="Generated cartoon image"
                      />
                      {isProcessing && <div className="busy-bar" />}
                    </div>
                  </div>
                </div>
              </div>
            )}

              </section>

              <aside className="controls" aria-label="Cartoon controls">
            {/* Styles */}
            <div className="style-grid" role="radiogroup" aria-label="Style">
              {STYLES.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  role="radio"
                  aria-checked={style === item.id}
                  className={`style-card ${style === item.id ? "active" : ""}`}
                  onClick={() => chooseStyle(item.id)}
                >
                  <span className="style-symbol">{item.icon}</span>
                  <span className="style-name">{item.name}</span>
                  <span className="style-description">{item.description}</span>
                  {style === item.id && <span className="selected-mark">✓</span>}
                </button>
              ))}
            </div>

            {/* Main intensity */}
            <div className="intensity-control">
              <PremiumSlider
                id="cartoon-intensity"
                label="Cartoon Intensity"
                value={intensity}
                min={0}
                max={100}
                step={5}
                unit="%"
                leftLabel="Natural"
                rightLabel="More Cartoon"
                onChange={setIntensity}
              />
            </div>

            {/* Advanced */}
            <div className="advanced">
              <button
                type="button"
                className="advanced-toggle"
                aria-expanded={showAdvanced}
                onClick={() => setShowAdvanced((v) => !v)}
              >
                <span>Advanced controls</span>
                <span className={`chevron ${showAdvanced ? "open" : ""}`}>⌄</span>
              </button>

              {showAdvanced && (
                <>
                  <div className="adv-grid">
                    {renderSlider(
                      "smoothness",
                      "Smoothing",
                      0,
                      100,
                      5,
                      "%",
                      "Detailed",
                      "Painterly"
                    )}
                    {!isSketch &&
                      renderSlider(
                        "levels",
                        "Colour levels",
                        3,
                        24,
                        1,
                        "",
                        "Flat",
                        "Rich"
                      )}
                    {renderSlider(
                      "edgeStrength",
                      "Outline amount",
                      0,
                      100,
                      5,
                      "%",
                      "None",
                      "Lots"
                    )}
                    {!isSketch &&
                      renderSlider(
                        "edgeThickness",
                        "Outline thickness",
                        1,
                        4,
                        1,
                        " px",
                        "Thin",
                        "Bold"
                      )}
                    {renderSlider(
                      "saturation",
                      "Saturation",
                      50,
                      200,
                      5,
                      "%",
                      "Muted",
                      "Vivid"
                    )}
                    {renderSlider(
                      "contrast",
                      "Contrast",
                      70,
                      150,
                      5,
                      "%",
                      "Soft",
                      "Punchy"
                    )}
                    {renderSlider(
                      "brightness",
                      "Brightness",
                      -40,
                      40,
                      2,
                      "",
                      "Darker",
                      "Brighter"
                    )}
                    {style === "comic" &&
                      renderSlider(
                        "halftone",
                        "Halftone dots",
                        0,
                        100,
                        5,
                        "%",
                        "Off",
                        "Heavy"
                      )}
                  </div>

                  <button
                    type="button"
                    className="link-button"
                    onClick={resetSettings}
                  >
                    Restore {getStyle(style).name} defaults
                  </button>
                </>
              )}
            </div>

            {/* Export */}
            <div className="export-panel">
              <div className="export-options">
                <div className="field">
                  <label htmlFor="export-size">Size</label>
                  <select
                    id="export-size"
                    value={exportSize}
                    onChange={(e) => setExportSize(e.target.value)}
                  >
                    {EXPORT_SIZES.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="export-format">Format</label>
                  <select
                    id="export-format"
                    value={exportFormat}
                    onChange={(e) =>
                      setExportFormat(e.target.value as ExportFormat)
                    }
                  >
                    <option value="png">PNG (lossless)</option>
                    <option value="jpeg">JPG (smaller)</option>
                    <option value="webp">WebP (smallest)</option>
                  </select>
                </div>

                {exportFormat !== "png" && (
                  <div className="field quality">
                    <PremiumSlider
                      id="export-quality"
                      label="Quality"
                      value={exportQuality}
                      min={50}
                      max={100}
                      step={1}
                      unit="%"
                      leftLabel="Smaller file"
                      rightLabel="Best quality"
                      onChange={setExportQuality}
                    />
                  </div>
                )}
              </div>

              <div className="action-row">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={resetTool}
                  disabled={isExporting}
                >
                  Reset
                </button>

                <button
                  type="button"
                  className="secondary-button"
                  onClick={copyImage}
                  disabled={isExporting || isProcessing}
                >
                  {copied ? "Copied ✓" : "Copy Image"}
                </button>

                <button
                  type="button"
                  className="download-button"
                  onClick={downloadImage}
                  disabled={isExporting || isProcessing}
                >
                  {isExporting
                    ? exportStage || "Preparing…"
                    : `↓ Download ${exportFormat === "jpeg" ? "JPG" : exportFormat.toUpperCase()}`}
                </button>
              </div>
            </div>
              </aside>
            </div>
          </>
        )}

        {error && (
          <div className="error-message" role="alert">
            <span>!</span> {error}
            <button
              type="button"
              onClick={() => setError("")}
              aria-label="Dismiss error"
            >
              ×
            </button>
          </div>
        )}

        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(e) => {
            handleFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>

      <style jsx>{`
        .cartoon-tool {
          width: 100%;
          color: var(--foreground, #202124);
        }

        .upload-area {
          min-height: 390px;
          padding: 48px 24px;
          border: 2px dashed var(--border, #dedede);
          border-radius: 18px;
          background: var(--card-bg, #fafafa);
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          text-align: center;
          transition: 0.2s ease;
        }

        .upload-area.is-dragging {
          border-color: #ff5a1f;
          background: rgba(255, 90, 31, 0.06);
        }

        .upload-icon {
          width: 76px;
          height: 76px;
          display: grid;
          place-items: center;
          border-radius: 22px;
          background: rgba(255, 90, 31, 0.1);
          color: #ff5a1f;
          margin-bottom: 22px;
        }

        h2 {
          font-size: 23px;
          font-weight: 750;
          margin: 0 0 9px;
        }

        .upload-area p,
        .editor-heading p {
          color: var(--muted, #777);
          line-height: 1.65;
          margin: 0;
          max-width: 490px;
        }

        button {
          cursor: pointer;
          font: inherit;
          transition: 0.2s ease;
        }

        button:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        button:focus-visible,
        select:focus-visible,
        .divider:focus-visible {
          outline: 2px solid #ff5a1f;
          outline-offset: 2px;
        }

        .primary-button,
        .download-button {
          border: 0;
          color: white;
          background: #ff5a1f;
          border-radius: 10px;
          padding: 13px 23px;
          font-weight: 700;
          margin-top: 24px;
        }

        .primary-button:hover:not(:disabled),
        .download-button:hover:not(:disabled) {
          background: #e94a12;
          transform: translateY(-1px);
        }

        .primary-button span {
          font-size: 19px;
          margin-right: 5px;
        }

        .upload-meta {
          margin-top: 14px;
          font-size: 12px;
          color: var(--muted, #777);
        }

        .privacy-note {
          margin-top: 28px;
          font-size: 13px;
          color: var(--muted, #777);
        }

        .editor-heading {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          margin-bottom: 24px;
        }

        .editor-heading h2 {
          margin-bottom: 5px;
        }

        .secondary-button {
          border: 1px solid var(--border, #ddd);
          background: var(--card-bg, white);
          color: inherit;
          border-radius: 9px;
          padding: 10px 16px;
          font-weight: 650;
          white-space: nowrap;
        }

        .secondary-button:hover:not(:disabled) {
          border-color: #ff5a1f;
          color: #ff5a1f;
        }

        .workspace {
          display: grid;
          grid-template-columns: minmax(0, 400px) minmax(0, 1fr);
          grid-template-areas: "controls stage";
          gap: 24px;
          align-items: start;
        }

        .controls {
          grid-area: controls;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 16px;
        }

        .stage {
          grid-area: stage;
          min-width: 0;
          --stage-h: 68vh;
          position: sticky;
          top: 16px;
          align-self: start;
        }

        .style-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 10px;
        }

        .style-card {
          position: relative;
          min-height: 100px;
          padding: 16px 12px;
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          text-align: left;
          gap: 5px;
          border: 1px solid var(--border, #e2e2e2);
          border-radius: 12px;
          background: var(--card-bg, white);
          color: inherit;
        }

        .style-card:hover {
          border-color: #ff5a1f;
        }

        .style-card.active {
          border: 2px solid #ff5a1f;
          background: rgba(255, 90, 31, 0.045);
          padding: 15px 11px;
        }

        .style-symbol {
          font-size: 22px;
          margin-bottom: 5px;
        }

        .style-name {
          font-weight: 750;
          font-size: 14px;
        }

        .style-description {
          font-size: 11px;
          line-height: 1.45;
          color: var(--muted, #777);
        }

        .selected-mark {
          position: absolute;
          top: 8px;
          right: 10px;
          color: #ff5a1f;
          font-weight: 800;
        }

        .toolbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
          margin-bottom: 12px;
        }

        .segmented {
          display: inline-flex;
          padding: 3px;
          gap: 3px;
          border: 1px solid var(--border, #e2e2e2);
          border-radius: 10px;
          background: var(--card-bg, white);
        }

        .segmented button {
          border: 0;
          background: transparent;
          color: inherit;
          padding: 7px 14px;
          border-radius: 7px;
          font-size: 13px;
          font-weight: 650;
        }

        .segmented button.on {
          background: #ff5a1f;
          color: white;
        }

        .status {
          font-size: 12px;
          color: var(--muted, #777);
        }

        .processing-label {
          color: #ff5a1f;
          font-weight: 650;
        }

        .compare,
        .box {
          position: relative;
          margin: 0 auto;
          overflow: hidden;
          border-radius: 12px;
          background: #f0f0f0;
          border: 1px solid var(--border, #e3e3e3);
          touch-action: pan-y;
          user-select: none;
        }

        .compare {
          cursor: ew-resize;
        }

        .box {
          width: 100%;
          border: 0;
          border-radius: 0;
        }

        .layer {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          display: block;
          pointer-events: none;
        }

        .tag {
          position: absolute;
          top: 10px;
          padding: 4px 9px;
          border-radius: 6px;
          font-size: 11px;
          font-weight: 700;
          color: white;
          background: rgba(0, 0, 0, 0.55);
          pointer-events: none;
        }

        .tag-left {
          left: 10px;
        }

        .tag-right {
          right: 10px;
        }

        .divider {
          position: absolute;
          top: 0;
          bottom: 0;
          width: 3px;
          margin-left: -1.5px;
          background: white;
          box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.25);
        }

        .knob {
          position: absolute;
          top: 50%;
          left: 50%;
          width: 38px;
          height: 38px;
          transform: translate(-50%, -50%);
          display: grid;
          place-items: center;
          border-radius: 50%;
          background: white;
          color: #ff5a1f;
          font-weight: 800;
          box-shadow: 0 2px 10px rgba(0, 0, 0, 0.3);
        }

        .busy-bar {
          position: absolute;
          left: 0;
          right: 0;
          bottom: 0;
          height: 3px;
          background: linear-gradient(
            90deg,
            transparent,
            #ff5a1f,
            transparent
          );
          background-size: 40% 100%;
          background-repeat: no-repeat;
          animation: slide 1s linear infinite;
        }

        @keyframes slide {
          from {
            background-position: -40% 0;
          }
          to {
            background-position: 140% 0;
          }
        }

        .preview-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 16px;
        }

        .preview-panel {
          min-width: 0;
          border: 1px solid var(--border, #e3e3e3);
          border-radius: 12px;
          overflow: hidden;
          background: var(--card-bg, white);
        }

        .preview-label {
          min-height: 42px;
          padding: 12px 14px;
          display: flex;
          align-items: center;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.5px;
        }

        .preview-image {
          background: #f0f0f0;
        }

        .advanced,
        .export-panel {
          padding: 19px;
          border: 1px solid var(--border, #e3e3e3);
          border-radius: 12px;
          background: var(--card-bg, white);
        }

        .advanced {
          padding: 0;
        }

        .advanced-toggle {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: 16px 19px;
          border: 0;
          background: transparent;
          color: inherit;
          font-size: 14px;
          font-weight: 700;
        }

        .chevron {
          font-size: 18px;
          transition: transform 0.2s ease;
        }

        .chevron.open {
          transform: rotate(180deg);
        }

        .adv-grid {
          display: grid;
          grid-template-columns: 1fr;
          gap: 12px;
          padding: 4px 16px 8px;
        }

        .link-button {
          margin: 8px 19px 18px;
          padding: 0;
          border: 0;
          background: none;
          color: #ff5a1f;
          font-size: 13px;
          font-weight: 650;
          text-decoration: underline;
        }

        .export-options {
          display: flex;
          flex-wrap: wrap;
          gap: 14px;
          align-items: flex-end;
        }

        .field {
          display: flex;
          flex-direction: column;
          gap: 6px;
          min-width: 160px;
        }

        .field label {
          font-size: 12px;
          font-weight: 700;
        }

        .field select {
          padding: 10px 12px;
          border: 1px solid var(--border, #ddd);
          border-radius: 9px;
          background: var(--card-bg, white);
          color: inherit;
          font: inherit;
          font-size: 13px;
        }

        .field.quality {
          flex: 1;
          min-width: 240px;
        }

        .action-row .download-button {
          flex: 1 1 100%;
          order: -1;
        }

        .action-row {
          display: flex;
          justify-content: flex-end;
          align-items: center;
          flex-wrap: wrap;
          gap: 12px;
          margin-top: 18px;
        }

        .download-button {
          margin-top: 0;
          min-height: 43px;
        }

        .error-message {
          display: flex;
          align-items: center;
          gap: 9px;
          padding: 12px 14px;
          margin-top: 18px;
          border-radius: 9px;
          color: #b42318;
          background: #fff0ee;
          font-size: 13px;
        }

        .error-message > span {
          font-weight: 800;
          border: 1px solid currentColor;
          border-radius: 50%;
          width: 18px;
          height: 18px;
          text-align: center;
          flex-shrink: 0;
        }

        .error-message button {
          margin-left: auto;
          border: 0;
          background: none;
          color: inherit;
          font-size: 20px;
        }

        @media (prefers-reduced-motion: reduce) {
          .busy-bar {
            animation: none;
            background-position: 50% 0;
          }
          button,
          .chevron {
            transition: none;
          }
        }

        @media (max-width: 960px) {
          .workspace {
            grid-template-columns: minmax(0, 1fr);
            grid-template-areas:
              "stage"
              "controls";
            gap: 16px;
          }

          .stage {
            --stage-h: 40vh;
            top: 0;
            z-index: 5;
            padding: 8px 0 10px;
            background: var(--page-bg, var(--background, #ffffff));
            box-shadow: 0 8px 14px -12px rgba(0, 0, 0, 0.35);
          }
        }

        @media (max-width: 700px) {
          .preview-grid {
            grid-template-columns: 1fr;
          }

          .editor-heading {
            align-items: flex-start;
          }
        }

        @media (max-width: 430px) {
          .upload-area {
            padding: 36px 16px;
            min-height: 340px;
          }

          .editor-heading {
            flex-direction: column;
          }

          .field {
            width: 100%;
          }
        }
      `}</style>
    </ToolShell>
  );
}