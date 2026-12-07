"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* -------------------------------------------------------------------------- */
/*  Types and constants                                                       */
/* -------------------------------------------------------------------------- */

type Format = "image/png" | "image/jpeg" | "image/webp";
type LayoutMode =
  | "grid"
  | "featured"
  | "mosaic"
  | "split"
  | "editorial"
  | "filmstrip"
  | "panorama"
  | "masonry"
  | "columns"
  | "spotlight"
  | "ladder"
  | "thirds"
  | "diagonal"
  | "magazine"
  | "window"
  | "frame"
  | "checkerboard"
  | "zigzag"
  | "poster"
  | "sidebar";
type Fit = "cover" | "contain";
type AspectKey = "1:1" | "4:3" | "3:2" | "16:9" | "4:5" | "3:4" | "2:3";

interface Settings {
  layout: LayoutMode;
  columns: number;
  aspect: AspectKey;
  fit: Fit;
  gap: number;
  margin: number;
  radius: number;
  background: string;
  transparent: boolean;
  centerLast: boolean;
  rowHeight: number;
  outputWidth: number;
  format: Format;
  quality: number;
  filename: string;
}

interface Item {
  id: string;
  key: string;
  name: string;
  size: number;
  thumb: string;
  status: "loading" | "ready" | "error";
  width: number;
  height: number;
  origWidth: number;
  origHeight: number;
  error?: string;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Layout {
  width: number;
  height: number;
  rects: Rect[];
}

const DEFAULTS: Settings = {
  layout: "grid",
  columns: 3,
  aspect: "4:3",
  fit: "cover",
  gap: 16,
  margin: 16,
  radius: 0,
  background: "#ffffff",
  transparent: false,
  centerLast: true,
  rowHeight: 26,
  outputWidth: 2400,
  format: "image/webp",
  quality: 88,
  filename: "photo-collage",
};

const ASPECTS: Record<AspectKey, number> = {
  "1:1": 1,
  "4:3": 4 / 3,
  "3:2": 3 / 2,
  "16:9": 16 / 9,
  "4:5": 4 / 5,
  "3:4": 3 / 4,
  "2:3": 2 / 3,
};

const ASPECT_KEYS = Object.keys(ASPECTS) as AspectKey[];
const SWATCHES = ["#ffffff", "#f3f4f6", "#111827", "#000000", "#fde68a", "#fbcfe8"];
const WIDTH_PRESETS = [1200, 2000, 3000, 4000];

const MIN_PHOTOS = 2;
const MAX_PHOTOS = 30;
const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_SOURCE_PIXELS = 200_000_000;
const WORKING_MAX_SIDE = 4096;
const MAX_CANVAS_SIDE = 16384;
const MAX_CANVAS_PIXELS = 64_000_000;
const PREVIEW_MAX_WIDTH = 1400;

/* -------------------------------------------------------------------------- */
/*  Pure helpers                                                              */
/* -------------------------------------------------------------------------- */

function computeLayout(ratios: number[], s: Settings): Layout {
  const n = ratios.length;
  const W = s.outputWidth;
  if (n < MIN_PHOTOS) {
    return { width: W, height: Math.round(W * 0.6), rects: [] };
  }

  const m = s.margin;
  const g = s.gap;
  const avail = Math.max(1, W - 2 * m);
  const rects: Rect[] = [];
  let H = 0;

  if (s.layout === "grid") {
    const c = Math.max(1, Math.min(s.columns, n));
    const cw = (avail - (c - 1) * g) / c;
    const ch = cw / ASPECTS[s.aspect];
    const rows = Math.ceil(n / c);
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / c);
      const col = i % c;
      const inRow = row === rows - 1 ? n - row * c : c;
      const offset =
        s.centerLast && inRow < c ? ((c - inRow) * (cw + g)) / 2 : 0;
      rects.push({
        x: m + offset + col * (cw + g),
        y: m + row * (ch + g),
        w: cw,
        h: ch,
      });
    }
    H = 2 * m + rows * ch + (rows - 1) * g;
  } else if (s.layout === "featured") {
    const inner = avail - g;
    const heroW = inner * 0.6;
    const restW = inner - heroW;
    const sw = (restW - g) / 2;
    const sh = sw / ASPECTS[s.aspect];
    const small = n - 1;
    const rows = Math.ceil(small / 2);
    const heroH = rows * sh + (rows - 1) * g;
    rects.push({ x: m, y: m, w: heroW, h: heroH });
    for (let i = 0; i < small; i++) {
      const row = Math.floor(i / 2);
      const col = i % 2;
      const inRow = row === rows - 1 ? small - row * 2 : 2;
      const offset = s.centerLast && inRow < 2 ? (sw + g) / 2 : 0;
      rects.push({
        x: m + heroW + g + offset + col * (sw + g),
        y: m + row * (sh + g),
        w: sw,
        h: sh,
      });
    }
    H = 2 * m + heroH;
  } else if (s.layout === "split") {
    const heroW = (avail - g) * 0.58;
    const sideW = avail - g - heroW;
    const small = n - 1;
    const sideCols = small === 1 ? 1 : 2;
    const cellW = sideCols === 1 ? sideW : (sideW - g) / 2;
    const cellH = cellW / ASPECTS[s.aspect];
    const rows = Math.ceil(small / sideCols);
    const sideH = rows * cellH + (rows - 1) * g;
    rects.push({ x: m, y: m, w: heroW, h: sideH });
    for (let i = 0; i < small; i++) {
      const row = Math.floor(i / sideCols);
      const col = i % sideCols;
      const inRow =
        row === rows - 1 ? small - row * sideCols : sideCols;
      const offset =
        s.centerLast && inRow < sideCols
          ? ((sideCols - inRow) * (cellW + g)) / 2
          : 0;
      rects.push({
        x: m + heroW + g + offset + col * (cellW + g),
        y: m + row * (cellH + g),
        w: cellW,
        h: cellH,
      });
    }
    H = 2 * m + sideH;
  } else if (s.layout === "editorial") {
    const heroW = (avail - g) * 0.66;
    const sideW = avail - g - heroW;
    const topH = sideW / ASPECTS[s.aspect];
    const lowerCount = n - 2;
    const lowerCols = Math.min(2, lowerCount);
    const lowerW =
      lowerCols > 1 ? (sideW - g) / lowerCols : sideW;
    const lowerH = lowerCount > 0 ? lowerW / ASPECTS[s.aspect] : 0;
    const lowerRows = lowerCount > 0 ? Math.ceil(lowerCount / lowerCols) : 0;
    const lowerHTotal =
      lowerRows > 0 ? lowerRows * lowerH + (lowerRows - 1) * g : 0;
    const heroH =
      lowerCount > 0 ? topH + g + lowerHTotal : topH;
    rects.push({ x: m, y: m, w: heroW, h: heroH });
    if (n > 1) {
      rects.push({ x: m + heroW + g, y: m, w: sideW, h: topH });
    }
    for (let i = 0; i < lowerCount; i++) {
      const row = Math.floor(i / lowerCols);
      const col = i % lowerCols;
      const inRow =
        row === lowerRows - 1 ? lowerCount - row * lowerCols : lowerCols;
      const offset =
        s.centerLast && inRow < lowerCols
          ? ((lowerCols - inRow) * (lowerW + g)) / 2
          : 0;
      rects.push({
        x: m + heroW + g + offset + col * (lowerW + g),
        y: m + topH + g + row * (lowerH + g),
        w: lowerW,
        h: lowerH,
      });
    }
    H = 2 * m + heroH;
  } else if (s.layout === "filmstrip") {
    const cw = (avail - (n - 1) * g) / n;
    const ch = cw / ASPECTS[s.aspect];
    for (let i = 0; i < n; i++) {
      rects.push({ x: m + i * (cw + g), y: m, w: cw, h: ch });
    }
    H = 2 * m + ch;
  } else if (s.layout === "panorama") {
    const cw = avail;
    const ch = cw / ASPECTS["16:9"];
    for (let i = 0; i < n; i++) {
      rects.push({ x: m, y: m + i * (ch + g), w: cw, h: ch });
    }
    H = 2 * m + n * ch + (n - 1) * g;
  } else if (s.layout === "masonry") {
    const c = n < 4 ? 2 : Math.min(3, s.columns);
    const cw = (avail - (c - 1) * g) / c;
    const columnHeights = Array(c).fill(m) as number[];
    for (let i = 0; i < n; i++) {
      const col = columnHeights.indexOf(Math.min(...columnHeights));
      const ch = cw / ratios[i];
      rects.push({
        x: m + col * (cw + g),
        y: columnHeights[col],
        w: cw,
        h: ch,
      });
      columnHeights[col] += ch + g;
    }
    H = Math.max(...columnHeights) - g + m;
  } else if (s.layout === "columns") {
    const c = Math.max(1, Math.min(s.columns, n));
    const cw = (avail - (c - 1) * g) / c;
    const ch = cw / ASPECTS["3:4"];
    const rows = Math.ceil(n / c);
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / c);
      const col = i % c;
      rects.push({ x: m + col * (cw + g), y: m + row * (ch + g), w: cw, h: ch });
    }
    H = 2 * m + rows * ch + (rows - 1) * g;
  } else if (s.layout === "spotlight") {
    const heroW = (avail - g) * 0.52;
    const sideW = avail - g - heroW;
    const small = n - 1;
    const sideCols = small > 2 ? 2 : 1;
    const cw = sideCols === 2 ? (sideW - g) / 2 : sideW;
    const ch = cw / ASPECTS[s.aspect];
    const rows = Math.ceil(small / sideCols);
    rects.push({ x: m, y: m, w: heroW, h: rows * ch + (rows - 1) * g });
    for (let i = 0; i < small; i++) {
      rects.push({
        x: m + heroW + g + (i % sideCols) * (cw + g),
        y: m + Math.floor(i / sideCols) * (ch + g),
        w: cw,
        h: ch,
      });
    }
    H = 2 * m + rows * ch + (rows - 1) * g;
  } else if (s.layout === "ladder") {
    const stepCount = Math.min(3, n);
    const cw = (avail - (stepCount - 1) * g) / stepCount;
    const ch = cw / ASPECTS[s.aspect];
    for (let i = 0; i < n; i++) {
      const col = i % stepCount;
      const row = Math.floor(i / stepCount);
      rects.push({
        x: m + col * (cw + g) + (row % 2) * ((cw + g) * 0.18),
        y: m + row * (ch + g) * 0.72,
        w: cw,
        h: ch,
      });
    }
    const rows = Math.ceil(n / stepCount);
    H = 2 * m + rows * ch * 0.72 + (rows - 1) * g;
  } else if (s.layout === "thirds") {
    const c = 3;
    const cw = (avail - (c - 1) * g) / c;
    const ch = cw / ASPECTS[s.aspect];
    for (let i = 0; i < n; i++) {
      rects.push({ x: m + (i % c) * (cw + g), y: m + Math.floor(i / c) * (ch + g), w: cw, h: ch });
    }
    H = 2 * m + Math.ceil(n / c) * ch + (Math.ceil(n / c) - 1) * g;
  } else if (s.layout === "diagonal") {
    const c = Math.min(3, n);
    const cw = (avail - (c - 1) * g) / c;
    const ch = cw / ASPECTS[s.aspect];
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / c);
      const col = i % c;
      rects.push({ x: m + col * (cw + g), y: m + row * (ch + g) + col * ch * 0.12, w: cw, h: ch });
    }
    H = 2 * m + Math.ceil(n / c) * ch + (Math.ceil(n / c) - 1) * g + ch * 0.24;
  } else if (s.layout === "magazine") {
    const heroW = (avail - g) * 0.68;
    const sideW = avail - g - heroW;
    const ch = sideW / ASPECTS["4:3"];
    const heroH = ch * 2 + g;
    rects.push({ x: m, y: m, w: heroW, h: heroH });
    for (let i = 1; i < n; i++) {
      const row = i - 1;
      rects.push({ x: m + heroW + g, y: m + row * (ch + g), w: sideW, h: ch });
    }
    const stackH = n > 1 ? (n - 1) * ch + (n - 2) * g : 0;
    H = 2 * m + Math.max(heroH, stackH);
  } else if (s.layout === "window") {
    const c = Math.min(2, n);
    const cw = (avail - g) / c;
    const rows = Math.ceil(n / c);
    const ch = cw / ASPECTS["4:3"];
    for (let i = 0; i < n; i++) {
      rects.push({ x: m + (i % c) * (cw + g), y: m + Math.floor(i / c) * (ch + g), w: cw, h: ch });
    }
    H = 2 * m + rows * ch + (rows - 1) * g;
  } else if (s.layout === "frame") {
    const centerW = (avail - 2 * g) * 0.5;
    const centerH = centerW / ASPECTS[s.aspect];
    rects.push({ x: m + (avail - centerW) / 2, y: m + (centerH * 0.12), w: centerW, h: centerH });
    const sideH = centerH * 0.42;
    const sideW = (avail - centerW - 2 * g) / 2;
    rects.push({ x: m, y: m, w: sideW, h: sideH });
    rects.push({ x: m + avail - sideW, y: m, w: sideW, h: sideH });
    rects.push({ x: m, y: m + centerH - sideH + g, w: sideW, h: sideH });
    rects.push({ x: m + avail - sideW, y: m + centerH - sideH + g, w: sideW, h: sideH });
    for (let i = 5; i < n; i++) {
      const col = (i - 5) % 3;
      const row = Math.floor((i - 5) / 3);
      const extraH = centerH * 0.4;
      rects.push({
        x: m + col * ((avail - 2 * g) / 3 + g),
        y: m + centerH + g * 2 + row * (extraH + g),
        w: (avail - 2 * g) / 3,
        h: extraH,
      });
    }
    const extraRows = Math.max(0, Math.ceil((n - 5) / 3));
    H =
      2 * m +
      centerH +
      g * 2 +
      (extraRows > 0
        ? extraRows * centerH * 0.4 + (extraRows - 1) * g
        : 0);
  } else if (s.layout === "checkerboard") {
    const c = Math.max(2, Math.min(s.columns, n));
    const cw = (avail - (c - 1) * g) / c;
    const ch = cw;
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / c);
      const col = i % c;
      rects.push({ x: m + col * (cw + g), y: m + row * (ch + g), w: cw, h: ch });
    }
    H = 2 * m + Math.ceil(n / c) * ch + (Math.ceil(n / c) - 1) * g;
  } else if (s.layout === "zigzag") {
    const c = Math.min(3, n);
    const cw = (avail - (c - 1) * g) / c;
    const ch = cw / ASPECTS[s.aspect];
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / c);
      const col = i % c;
      const reverseCol = row % 2 === 1 ? c - 1 - col : col;
      rects.push({ x: m + reverseCol * (cw + g), y: m + row * (ch + g), w: cw, h: ch });
    }
    H = 2 * m + Math.ceil(n / c) * ch + (Math.ceil(n / c) - 1) * g;
  } else if (s.layout === "poster") {
    rects.push({ x: m, y: m, w: avail, h: avail / ASPECTS["3:4"] });
    const heroH = avail / ASPECTS["3:4"];
    const thumbsPerRow = Math.min(n - 1, 3);
    const thumbW =
      thumbsPerRow > 0
        ? (avail - (thumbsPerRow - 1) * g) / thumbsPerRow
        : avail;
    const thumbH = thumbW / ASPECTS["1:1"];
    for (let i = 1; i < n; i++) {
      const col = (i - 1) % 3;
      const row = Math.floor((i - 1) / 3);
      rects.push({ x: m + col * (thumbW + g), y: m + heroH + g + row * (thumbH + g), w: thumbW, h: thumbH });
    }
    const extraRows = Math.max(0, n - 1);
    H =
      2 * m +
      heroH +
      (extraRows > 0
        ? g + Math.ceil(extraRows / 3) * thumbH + (Math.ceil(extraRows / 3) - 1) * g
        : 0);
  } else if (s.layout === "sidebar") {
    const sideW = (avail - g) * 0.28;
    const mainW = avail - g - sideW;
    const mainH = mainW / ASPECTS[s.aspect];
    const sideH = sideW / ASPECTS[s.aspect];
    rects.push({ x: m, y: m, w: sideW, h: sideH * 0.55 });
    rects.push({ x: m + sideW + g, y: m, w: mainW, h: mainH });
    for (let i = 2; i < n; i++) {
      rects.push({ x: m, y: m + ((i - 1) * (sideH + g)), w: sideW, h: sideH });
    }
    const sideStackH =
      n > 1 ? (n - 1) * sideH + (n - 2) * g : sideH * 0.55;
    H = 2 * m + Math.max(mainH, sideStackH);
  } else {
    // Mosaic: justified rows that keep every photo's natural proportions.
    const target = Math.max(40, (avail * s.rowHeight) / 100);
    const rowsOut: { start: number; end: number; h: number; full: boolean }[] =
      [];
    let start = 0;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      sum += ratios[i];
      const count = i - start + 1;
      if (sum * target + (count - 1) * g >= avail) {
        rowsOut.push({
          start,
          end: i,
          h: (avail - (count - 1) * g) / sum,
          full: true,
        });
        start = i + 1;
        sum = 0;
      }
    }
    if (start < n) {
      rowsOut.push({ start, end: n - 1, h: target, full: false });
    }
    let y = m;
    rowsOut.forEach((row, rowIndex) => {
      const count = row.end - row.start + 1;
      let rowRatio = 0;
      for (let i = row.start; i <= row.end; i++) rowRatio += ratios[i];
      const rowWidth = rowRatio * row.h + (count - 1) * g;
      let x = m + (!row.full && s.centerLast ? (avail - rowWidth) / 2 : 0);
      for (let i = row.start; i <= row.end; i++) {
        const w = ratios[i] * row.h;
        rects.push({ x, y, w, h: row.h });
        x += w + g;
      }
      y += row.h + (rowIndex < rowsOut.length - 1 ? g : 0);
    });
    H = y + m;
  }

  return { width: W, height: Math.max(1, Math.round(H)), rects };
}

function fitScale(layout: Layout): number {
  const side = Math.max(layout.width, layout.height);
  const area = layout.width * layout.height;
  return Math.min(1, MAX_CANVAS_SIDE / side, Math.sqrt(MAX_CANVAS_PIXELS / area));
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
) {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  ctx.beginPath();
  if (r === 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCollage(
  canvas: HTMLCanvasElement,
  layout: Layout,
  scale: number,
  bitmaps: ImageBitmap[],
  opts: { fit: Fit; radius: number; background: string; transparent: boolean },
) {
  canvas.width = Math.max(1, Math.round(layout.width * scale));
  canvas.height = Math.max(1, Math.round(layout.height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Your browser could not create an image canvas.");
  if (opts.transparent) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  } else {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  layout.rects.forEach((rect, index) => {
    const img = bitmaps[index];
    if (!img) return;
    // Snap to whole device pixels so neighbouring cells never leave seams.
    const x0 = Math.round(rect.x * scale);
    const y0 = Math.round(rect.y * scale);
    const x1 = Math.round((rect.x + rect.w) * scale);
    const y1 = Math.round((rect.y + rect.h) * scale);
    const w = x1 - x0;
    const h = y1 - y0;
    if (w < 1 || h < 1) return;

    const k =
      opts.fit === "cover"
        ? Math.max(w / img.width, h / img.height)
        : Math.min(w / img.width, h / img.height);
    const dw = img.width * k;
    const dh = img.height * k;
    const dx = x0 + (w - dw) / 2;
    const dy = y0 + (h - dh) / 2;

    ctx.save();
    if (opts.fit === "cover") {
      roundedRectPath(ctx, x0, y0, w, h, opts.radius * scale);
    } else {
      roundedRectPath(ctx, dx, dy, dw, dh, opts.radius * scale);
    }
    ctx.clip();
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  });
}

async function decodeFile(file: File) {
  let source: ImageBitmap;
  try {
    try {
      source = await createImageBitmap(file, {
        imageOrientation: "from-image",
      } as unknown as ImageBitmapOptions);
    } catch {
      source = await createImageBitmap(file);
    }
  } catch {
    throw new Error("Unsupported or damaged image");
  }
  const origWidth = source.width;
  const origHeight = source.height;
  if (origWidth * origHeight > MAX_SOURCE_PIXELS) {
    source.close();
    throw new Error("Larger than 200 megapixels");
  }
  const longSide = Math.max(origWidth, origHeight);
  if (longSide <= WORKING_MAX_SIDE) {
    return { bitmap: source, origWidth, origHeight };
  }
  // Keep a downscaled working copy so 30 large photos do not exhaust memory.
  const k = WORKING_MAX_SIDE / longSide;
  const w = Math.max(1, Math.round(origWidth * k));
  const h = Math.max(1, Math.round(origHeight * k));
  const tmp = document.createElement("canvas");
  tmp.width = w;
  tmp.height = h;
  const ctx = tmp.getContext("2d");
  if (!ctx) {
    source.close();
    throw new Error("Your browser could not create an image canvas.");
  }
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, w, h);
  source.close();
  const bitmap = await createImageBitmap(tmp);
  tmp.width = 0;
  tmp.height = 0;
  return { bitmap, origWidth, origHeight };
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function extensionFor(type: string) {
  if (type === "image/jpeg") return "jpg";
  if (type === "image/webp") return "webp";
  return "png";
}

function labelFor(type: string) {
  return extensionFor(type).toUpperCase();
}

function sanitizeFilename(value: string) {
  const clean = value
    .replace(/\.[a-z0-9]{2,4}$/i, "")
    .replace(/[^\w\- ]+/g, "")
    .trim()
    .replace(/\s+/g, "-");
  return clean || "photo-collage";
}

/* -------------------------------------------------------------------------- */
/*  Small controls                                                            */
/* -------------------------------------------------------------------------- */

function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const { label, value, min, max, step = 1, suffix = "", disabled } = props;
  return (
    <label className="pcm-field">
      <span className="pcm-label">
        {label}
        <b>
          {value}
          {suffix}
        </b>
      </span>
      <input
        className="pcm-range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </label>
  );
}

function Segmented<T extends string>(props: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div className="pcm-field" role="group" aria-label={props.label}>
      <span className="pcm-label">{props.label}</span>
      <div className={`pcm-seg${props.options.length > 5 ? " is-many" : ""}`}>
        {props.options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={props.value === option.value}
            className={props.value === option.value ? "is-on" : ""}
            onClick={() => props.onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function Toggle(props: {
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className={`pcm-toggle${props.disabled ? " is-disabled" : ""}`}>
      <span>
        {props.label}
        {props.hint && <small>{props.hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.target.checked)}
      />
      <i aria-hidden="true" />
    </label>
  );
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export default function PhotoCollageMaker() {
  const [items, setItems] = useState<Item[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [busy, setBusy] = useState<"" | "download" | "copy">("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [fileOver, setFileOver] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [canCopy, setCanCopy] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const itemsRef = useRef<Item[]>([]);
  const bitmapsRef = useRef<Map<string, ImageBitmap>>(new Map());
  const removedRef = useRef<Set<string>>(new Set());
  const counterRef = useRef(0);
  const generationRef = useRef(0);

  itemsRef.current = items;

  const set = useCallback(
    <K extends keyof Settings>(key: K, value: Settings[K]) =>
      setSettings((prev) => ({ ...prev, [key]: value })),
    [],
  );

  useEffect(() => {
    setCanCopy(
      typeof ClipboardItem !== "undefined" &&
        typeof navigator !== "undefined" &&
        !!navigator.clipboard?.write,
    );
  }, []);

  /* ----------------------------- derived state ---------------------------- */

  const readyItems = useMemo(
    () => items.filter((item) => item.status === "ready"),
    [items],
  );
  const loadingCount = items.filter((item) => item.status === "loading").length;
  const failedCount = items.filter((item) => item.status === "error").length;

  const layout = useMemo(
    () =>
      computeLayout(
        readyItems.map((item) => item.width / item.height),
        settings,
      ),
    [readyItems, settings],
  );

  const exportScale = fitScale(layout);
  const finalWidth = Math.round(layout.width * exportScale);
  const finalHeight = Math.round(layout.height * exportScale);
  const megapixels = (finalWidth * finalHeight) / 1_000_000;
  const wasScaledDown = exportScale < 1;
  const jpegSelected = settings.format === "image/jpeg";
  const transparentActive = settings.transparent && !jpegSelected;
  const canBuild = readyItems.length >= MIN_PHOTOS;

  /* ------------------------------ live preview ---------------------------- */

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !canBuild) return;
    const timer = window.setTimeout(() => {
      const bitmaps = readyItems
        .map((item) => bitmapsRef.current.get(item.id))
        .filter((bitmap): bitmap is ImageBitmap => !!bitmap);
      if (bitmaps.length !== readyItems.length) return;
      try {
        const previewScale = Math.min(
          exportScale,
          PREVIEW_MAX_WIDTH / layout.width,
        );
        drawCollage(canvas, layout, previewScale, bitmaps, {
          fit: settings.fit,
          radius: settings.radius,
          background: settings.background,
          transparent: transparentActive,
        });
      } catch (caught) {
        setError(
          caught instanceof Error ? caught.message : "Preview failed to draw.",
        );
      }
    }, 90);
    return () => window.clearTimeout(timer);
  }, [
    canBuild,
    readyItems,
    layout,
    exportScale,
    settings.fit,
    settings.radius,
    settings.background,
    transparentActive,
  ]);

  /* ----------------------------- file handling ---------------------------- */

  const releaseItem = useCallback((item: Item) => {
    removedRef.current.add(item.id);
    bitmapsRef.current.get(item.id)?.close();
    bitmapsRef.current.delete(item.id);
    URL.revokeObjectURL(item.thumb);
  }, []);

  const addFiles = useCallback(async (list: File[]) => {
    setError("");
    const images = list.filter((file) => file.type.startsWith("image/"));
    const notes: string[] = [];
    if (images.length < list.length) {
      notes.push(`${list.length - images.length} non-image file(s) skipped`);
    }

    const existing = new Set(itemsRef.current.map((item) => item.key));
    const fresh: { item: Item; file: File }[] = [];
    let duplicates = 0;
    let overflow = 0;
    const room = MAX_PHOTOS - itemsRef.current.length;

    for (const file of images) {
      const key = `${file.name}|${file.size}|${file.lastModified}`;
      if (existing.has(key)) {
        duplicates++;
        continue;
      }
      if (fresh.length >= room) {
        overflow++;
        continue;
      }
      existing.add(key);
      counterRef.current += 1;
      fresh.push({
        file,
        item: {
          id: `photo-${counterRef.current}`,
          key,
          name: file.name,
          size: file.size,
          thumb: URL.createObjectURL(file),
          status: "loading",
          width: 1,
          height: 1,
          origWidth: 0,
          origHeight: 0,
        },
      });
    }
    if (duplicates) notes.push(`${duplicates} duplicate(s) skipped`);
    if (overflow) notes.push(`limit of ${MAX_PHOTOS} photos reached`);
    if (notes.length) setMessage(notes.join(", ") + ".");
    else setMessage("");
    if (!fresh.length) return;

    const generation = generationRef.current;
    const added = fresh.map((entry) => entry.item);
    itemsRef.current = [...itemsRef.current, ...added];
    setItems((prev) => [...prev, ...added]);

    const patch = (id: string, changes: Partial<Item>) =>
      setItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, ...changes } : item)),
      );

    for (const { item, file } of fresh) {
      if (generation !== generationRef.current || removedRef.current.has(item.id))
        continue;
      try {
        if (file.size > MAX_FILE_BYTES) throw new Error("Larger than 100 MB");
        const decoded = await decodeFile(file);
        if (
          generation !== generationRef.current ||
          removedRef.current.has(item.id)
        ) {
          decoded.bitmap.close();
          continue;
        }
        bitmapsRef.current.set(item.id, decoded.bitmap);
        patch(item.id, {
          status: "ready",
          width: decoded.bitmap.width,
          height: decoded.bitmap.height,
          origWidth: decoded.origWidth,
          origHeight: decoded.origHeight,
        });
      } catch (caught) {
        patch(item.id, {
          status: "error",
          error: caught instanceof Error ? caught.message : "Could not open",
        });
      }
    }
  }, []);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? []).filter(
        (file) => file.type.startsWith("image/"),
      );
      if (files.length) {
        event.preventDefault();
        void addFiles(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addFiles]);

  useEffect(() => {
    const bitmaps = bitmapsRef.current;
    return () => {
      itemsRef.current.forEach((item) => URL.revokeObjectURL(item.thumb));
      bitmaps.forEach((bitmap) => bitmap.close());
      bitmaps.clear();
    };
  }, []);

  const removeItem = (id: string) => {
    const target = itemsRef.current.find((item) => item.id === id);
    if (target) releaseItem(target);
    setItems((prev) => prev.filter((item) => item.id !== id));
    setMessage("");
  };

  const clearAll = useCallback(() => {
    generationRef.current += 1;
    itemsRef.current.forEach(releaseItem);
    itemsRef.current = [];
    setItems([]);
  }, [releaseItem]);

  const moveItem = (from: number, to: number) => {
    if (from === to || to < 0 || to >= itemsRef.current.length) return;
    setItems((prev) => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  };

  const shuffle = () =>
    setItems((prev) => {
      const next = [...prev];
      for (let i = next.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [next[i], next[j]] = [next[j], next[i]];
      }
      return next;
    });

  const sortByName = () =>
    setItems((prev) =>
      [...prev].sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true }),
      ),
    );

  const reverse = () => setItems((prev) => [...prev].reverse());

  function reset() {
    clearAll();
    setSettings(DEFAULTS);
    setError("");
    setMessage("");
    setBusy("");
    setDragIndex(null);
    setOverIndex(null);
  }

  /* -------------------------------- export -------------------------------- */

  async function renderBlob(type: Format, quality: number) {
    const bitmaps = readyItems
      .map((item) => bitmapsRef.current.get(item.id))
      .filter((bitmap): bitmap is ImageBitmap => !!bitmap);
    if (bitmaps.length !== readyItems.length || bitmaps.length < MIN_PHOTOS) {
      throw new Error("Wait for every photo to finish loading.");
    }
    const canvas = document.createElement("canvas");
    try {
      drawCollage(canvas, layout, exportScale, bitmaps, {
        fit: settings.fit,
        radius: settings.radius,
        background: settings.background,
        transparent: settings.transparent && type !== "image/jpeg",
      });
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, type, quality / 100),
      );
      if (!blob) throw new Error("Your browser could not export the collage.");
      return blob;
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  async function download() {
    if (!canBuild || busy) return;
    setError("");
    setMessage("");
    setBusy("download");
    try {
      await new Promise((resolve) => setTimeout(resolve, 30));
      const blob = await renderBlob(settings.format, settings.quality);
      const actual = blob.type || "image/png";
      const link = document.createElement("a");
      const url = URL.createObjectURL(blob);
      link.href = url;
      link.download = `${sanitizeFilename(settings.filename)}.${extensionFor(actual)}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 15000);
      const fellBack = actual !== settings.format;
      setMessage(
        `Saved ${labelFor(actual)}, ${finalWidth} x ${finalHeight} px, ${formatBytes(blob.size)}.` +
          (fellBack
            ? ` This browser cannot encode ${labelFor(settings.format)}, so it saved ${labelFor(actual)} instead.`
            : "") +
          (wasScaledDown
            ? " The size was reduced to stay within browser canvas limits."
            : ""),
      );
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "The collage could not be created.",
      );
    } finally {
      setBusy("");
    }
  }

  async function copyImage() {
    if (!canBuild || busy) return;
    setError("");
    setMessage("");
    setBusy("copy");
    try {
      await new Promise((resolve) => setTimeout(resolve, 30));
      const blob = await renderBlob("image/png", 100);
      if (blob.type !== "image/png") {
        throw new Error("This browser cannot copy images as PNG.");
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      setMessage("Collage copied to the clipboard as PNG.");
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Copying failed. Use Download instead.",
      );
    } finally {
      setBusy("");
    }
  }

  /* --------------------------------- render ------------------------------- */

  const isGrid = settings.layout === "grid";
  const isFeatured = settings.layout === "featured";
  const isMosaic = settings.layout === "mosaic";
  const isSplit = settings.layout === "split";
  const isEditorial = settings.layout === "editorial";
  const isFilmstrip = settings.layout === "filmstrip";
  const isPanorama = settings.layout === "panorama";
  const isMasonry = settings.layout === "masonry";
  const isColumns = settings.layout === "columns";
  const working = busy !== "";

  return (
    <ToolShell title="Photo Collage Maker" wide onReset={reset}>
      <div className="pcm">
        <header className="pcm-head">
          <div>
            <h2>Build a collage from your own photos</h2>
            <p>
              Drop in up to {MAX_PHOTOS} photos, arrange them, and see the
              result update as you change settings. Everything is processed
              inside your browser and nothing is uploaded.
            </p>
          </div>
          <span className="pcm-badge">Private, runs offline</span>
        </header>

        <div className="pcm-body">
          {/* ---------------------------- controls ---------------------------- */}
          <div className="pcm-side">
            <section className="pcm-panel">
              <div className="pcm-panel-head">
                <h3>Photos</h3>
                <span>
                  {items.length} of {MAX_PHOTOS}
                </span>
              </div>

              <label
                className={`pcm-drop${fileOver ? " is-over" : ""}`}
                onDragEnter={(e) => {
                  if (e.dataTransfer.types.includes("Files")) {
                    e.preventDefault();
                    setFileOver(true);
                  }
                }}
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes("Files")) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "copy";
                  }
                }}
                onDragLeave={() => setFileOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setFileOver(false);
                  void addFiles(Array.from(e.dataTransfer.files));
                }}
              >
                <span className="pcm-drop-mark" aria-hidden="true">
                  +
                </span>
                <strong>
                  {items.length ? "Add more photos" : "Choose or drop photos"}
                </strong>
                <small>
                  JPEG, PNG, WebP, AVIF, GIF and other formats your browser can
                  open. You can also paste an image.
                </small>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(e) => {
                    const input = e.currentTarget;
                    const files = Array.from(input.files ?? []);
                    input.value = "";
                    void addFiles(files);
                  }}
                />
              </label>

              {items.length > 0 && (
                <>
                  <div className="pcm-tools">
                    <button type="button" onClick={shuffle} disabled={items.length < 2}>
                      Shuffle
                    </button>
                    <button type="button" onClick={sortByName} disabled={items.length < 2}>
                      Sort by name
                    </button>
                    <button type="button" onClick={reverse} disabled={items.length < 2}>
                      Reverse
                    </button>
                    <button type="button" className="is-danger" onClick={clearAll}>
                      Clear all
                    </button>
                  </div>

                  <ol className="pcm-thumbs">
                    {items.map((item, index) => (
                      <li
                        key={item.id}
                        draggable
                        className={[
                          item.status === "error" ? "is-error" : "",
                          dragIndex === index ? "is-dragging" : "",
                          overIndex === index && dragIndex !== index ? "is-target" : "",
                        ].join(" ")}
                        onDragStart={(e) => {
                          setDragIndex(index);
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", item.id);
                        }}
                        onDragOver={(e) => {
                          if (dragIndex === null) return;
                          e.preventDefault();
                          setOverIndex(index);
                        }}
                        onDrop={(e) => {
                          if (dragIndex === null) return;
                          e.preventDefault();
                          moveItem(dragIndex, index);
                          setDragIndex(null);
                          setOverIndex(null);
                        }}
                        onDragEnd={() => {
                          setDragIndex(null);
                          setOverIndex(null);
                        }}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={item.thumb} alt="" draggable={false} />
                        <span className="pcm-num">{index + 1}</span>
                        {item.status === "loading" && (
                          <span className="pcm-state">Loading</span>
                        )}
                        {item.status === "error" && (
                          <span className="pcm-state is-error" title={item.error}>
                            {item.error}
                          </span>
                        )}
                        <div className="pcm-thumb-actions">
                          <button
                            type="button"
                            onClick={() => moveItem(index, index - 1)}
                            disabled={index === 0}
                            aria-label={`Move ${item.name} earlier`}
                          >
                            ‹
                          </button>
                          <button
                            type="button"
                            onClick={() => moveItem(index, index + 1)}
                            disabled={index === items.length - 1}
                            aria-label={`Move ${item.name} later`}
                          >
                            ›
                          </button>
                          <button
                            type="button"
                            onClick={() => removeItem(item.id)}
                            aria-label={`Remove ${item.name}`}
                          >
                            ×
                          </button>
                        </div>
                      </li>
                    ))}
                  </ol>
                  <p className="pcm-hint">
                    Drag thumbnails or use the arrows to change the order.
                    Photos are placed left to right, top to bottom.
                  </p>
                </>
              )}
            </section>

            <section className="pcm-panel">
              <div className="pcm-panel-head">
                <h3>Layout</h3>
              </div>
              <Segmented<LayoutMode>
                label="Style"
                value={settings.layout}
                onChange={(value) => set("layout", value)}
                options={[
                  { value: "grid", label: "Grid" },
                  { value: "featured", label: "Featured" },
                  { value: "mosaic", label: "Mosaic" },
                  { value: "split", label: "Split" },
                  { value: "editorial", label: "Editorial" },
                  { value: "filmstrip", label: "Filmstrip" },
                  { value: "panorama", label: "Panorama" },
                  { value: "masonry", label: "Masonry" },
                  { value: "columns", label: "Columns" },
                  { value: "spotlight", label: "Spotlight" },
                  { value: "ladder", label: "Ladder" },
                  { value: "thirds", label: "Thirds" },
                  { value: "diagonal", label: "Diagonal" },
                  { value: "magazine", label: "Magazine" },
                  { value: "window", label: "Window" },
                  { value: "frame", label: "Frame" },
                  { value: "checkerboard", label: "Checkerboard" },
                  { value: "zigzag", label: "Zigzag" },
                  { value: "poster", label: "Poster" },
                  { value: "sidebar", label: "Sidebar" },
                ]}
              />
              <p className="pcm-hint">
                {isGrid && "Equal cells in rows and columns."}
                {isFeatured && "The first photo is large, the rest sit beside it in pairs."}
                {isMosaic && "Rows keep each photo's natural shape with no cropping."}
                {isSplit && "A large main photo beside a compact two-column section."}
                {isEditorial && "An oversized lead photo with a balanced editorial grid."}
                {isFilmstrip && "Every photo is shown in one even horizontal row."}
                {isPanorama && "Wide 16:9 panels stacked from top to bottom."}
                {isMasonry && "Photos are balanced into columns using their natural proportions."}
                {settings.layout === "columns" && "A clean portrait-column arrangement."}
                {settings.layout === "spotlight" && "A strong lead photo with smaller supporting photos."}
                {settings.layout === "ladder" && "Photos stagger downward in a stepped pattern."}
                {settings.layout === "thirds" && "A balanced three-column composition."}
                {settings.layout === "diagonal" && "Rows gently descend across the collage."}
                {settings.layout === "magazine" && "A large lead image with a narrow side stack."}
                {settings.layout === "window" && "Two equal panes with stacked rows."}
                {settings.layout === "frame" && "A centered image surrounded by supporting photos."}
                {settings.layout === "checkerboard" && "Even square cells arranged in a crisp grid."}
                {settings.layout === "zigzag" && "Alternating rows reverse their photo direction."}
                {settings.layout === "poster" && "One dominant poster image above smaller thumbnails."}
                {settings.layout === "sidebar" && "A slim sidebar alongside one main photo."}
              </p>

              {(isGrid || isMasonry || isColumns) && (
                <Slider
                  label="Columns"
                  value={settings.columns}
                  min={1}
                  max={6}
                  onChange={(value) => set("columns", value)}
                />
              )}

              {(isGrid || isFeatured) && (
                <div className="pcm-field">
                  <span className="pcm-label">Cell shape</span>
                  <div className="pcm-chips">
                    {ASPECT_KEYS.map((key) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={settings.aspect === key}
                        className={settings.aspect === key ? "is-on" : ""}
                        onClick={() => set("aspect", key)}
                      >
                        {key}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {(isGrid || isFeatured) && (
                <Segmented<Fit>
                  label="Photo fit"
                  value={settings.fit}
                  onChange={(value) => set("fit", value)}
                  options={[
                    { value: "cover", label: "Fill and crop" },
                    { value: "contain", label: "Show whole photo" },
                  ]}
                />
              )}

              {isMosaic && (
                <Slider
                  label="Row height"
                  value={settings.rowHeight}
                  min={10}
                  max={60}
                  suffix="%"
                  onChange={(value) => set("rowHeight", value)}
                />
              )}

              <Toggle
                label="Center the last row"
                hint="Applies when the final row is not full"
                checked={settings.centerLast}
                onChange={(value) => set("centerLast", value)}
              />
            </section>

            <section className="pcm-panel">
              <div className="pcm-panel-head">
                <h3>Spacing and style</h3>
              </div>
              <Slider
                label="Gap between photos"
                value={settings.gap}
                min={0}
                max={100}
                suffix=" px"
                onChange={(value) => set("gap", value)}
              />
              <Slider
                label="Outer margin"
                value={settings.margin}
                min={0}
                max={120}
                suffix=" px"
                onChange={(value) => set("margin", value)}
              />
              <Slider
                label="Corner radius"
                value={settings.radius}
                min={0}
                max={150}
                suffix=" px"
                onChange={(value) => set("radius", value)}
              />

              <div className="pcm-field">
                <span className="pcm-label">Background</span>
                <div className="pcm-swatches">
                  {SWATCHES.map((color) => (
                    <button
                      key={color}
                      type="button"
                      aria-label={`Use background ${color}`}
                      aria-pressed={settings.background === color}
                      className={settings.background === color ? "is-on" : ""}
                      style={{ background: color }}
                      onClick={() => set("background", color)}
                    />
                  ))}
                  <label className="pcm-picker" title="Pick a custom color">
                    <input
                      type="color"
                      value={settings.background}
                      onChange={(e) => set("background", e.target.value)}
                      aria-label="Custom background color"
                    />
                    <span>{settings.background}</span>
                  </label>
                </div>
              </div>

              <Toggle
                label="Transparent background"
                hint={
                  jpegSelected
                    ? "JPEG cannot store transparency. Choose PNG or WebP."
                    : "Gaps and margins become see-through"
                }
                checked={settings.transparent}
                disabled={jpegSelected}
                onChange={(value) => set("transparent", value)}
              />
            </section>

            <section className="pcm-panel">
              <div className="pcm-panel-head">
                <h3>Export</h3>
              </div>
              <Segmented<Format>
                label="Format"
                value={settings.format}
                onChange={(value) => set("format", value)}
                options={[
                  { value: "image/webp", label: "WebP" },
                  { value: "image/jpeg", label: "JPEG" },
                  { value: "image/png", label: "PNG" },
                ]}
              />
              {settings.format !== "image/png" && (
                <Slider
                  label="Quality"
                  value={settings.quality}
                  min={30}
                  max={100}
                  suffix="%"
                  onChange={(value) => set("quality", value)}
                />
              )}
              <Slider
                label="Width"
                value={settings.outputWidth}
                min={800}
                max={4096}
                step={16}
                suffix=" px"
                onChange={(value) => set("outputWidth", value)}
              />
              <div className="pcm-chips">
                {WIDTH_PRESETS.map((width) => (
                  <button
                    key={width}
                    type="button"
                    aria-pressed={settings.outputWidth === width}
                    className={settings.outputWidth === width ? "is-on" : ""}
                    onClick={() => set("outputWidth", width)}
                  >
                    {width}
                  </button>
                ))}
              </div>
              <label className="pcm-field">
                <span className="pcm-label">File name</span>
                <input
                  className="pcm-text"
                  type="text"
                  maxLength={80}
                  value={settings.filename}
                  onChange={(e) => set("filename", e.target.value)}
                  placeholder="photo-collage"
                />
              </label>
            </section>
          </div>

          {/* ----------------------------- preview ---------------------------- */}
          <div className="pcm-main">
            <section className="pcm-stage">
              <div className="pcm-stage-head">
                <h3>Preview</h3>
                {canBuild && (
                  <span>
                    {finalWidth} x {finalHeight} px, {megapixels.toFixed(1)} MP,{" "}
                    {labelFor(settings.format)}
                  </span>
                )}
              </div>

              <div
                className={`pcm-canvas-wrap${transparentActive ? " is-checker" : ""}${canBuild ? "" : " is-empty"}`}
              >
                {canBuild ? (
                  <canvas
                    ref={canvasRef}
                    className="pcm-canvas"
                    role="img"
                    aria-label="Live preview of the photo collage"
                  />
                ) : (
                  <div className="pcm-empty">
                    <strong>
                      {loadingCount > 0
                        ? "Opening your photos"
                        : items.length === 0
                          ? "No photos yet"
                          : "Add one more photo"}
                    </strong>
                    <p>
                      {loadingCount > 0
                        ? "The preview appears as soon as two photos are ready."
                        : `Add at least ${MIN_PHOTOS} photos and the collage appears here.`}
                    </p>
                  </div>
                )}
              </div>

              {wasScaledDown && canBuild && (
                <p className="pcm-note">
                  This layout is larger than browsers can safely export, so the
                  file will be scaled down to {finalWidth} x {finalHeight} px.
                  Use fewer columns or a smaller width to keep full detail.
                </p>
              )}
              {failedCount > 0 && (
                <p className="pcm-note is-warn">
                  {failedCount} photo(s) could not be opened and are left out of
                  the collage. Remove them to clear this notice.
                </p>
              )}

              <div className="pcm-actions">
                <button
                  className="pcm-primary"
                  type="button"
                  disabled={!canBuild || working || loadingCount > 0}
                  onClick={() => void download()}
                >
                  {busy === "download" ? "Preparing file..." : "Download collage"}
                </button>
                {canCopy && (
                  <button
                    className="pcm-secondary"
                    type="button"
                    disabled={!canBuild || working || loadingCount > 0}
                    onClick={() => void copyImage()}
                  >
                    {busy === "copy" ? "Copying..." : "Copy image"}
                  </button>
                )}
              </div>
            </section>

            <div aria-live="polite" className="pcm-live">
              {(error || message) && (
                <p
                  className={`pcm-message${error ? " is-error" : ""}`}
                  role={error ? "alert" : "status"}
                >
                  {error || message}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      <style jsx global>{`
        .pcm {
          --ink: #14213d;
          --muted: #5f6b80;
          --line: #e3e8f0;
          --soft: #f5f7fb;
          --accent: #e8531d;
          --accent-strong: #c8420f;
          --accent-wash: #fff1ea;
          --danger: #b42318;
          color: var(--ink);
          display: grid;
          gap: 22px;
        }
        .pcm *,
        .pcm *::before,
        .pcm *::after {
          box-sizing: border-box;
        }
        .pcm button {
          font: inherit;
          cursor: pointer;
        }
        .pcm button:disabled {
          cursor: not-allowed;
          opacity: 0.5;
        }
        .pcm :focus-visible {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
        }

        .pcm-head {
          display: flex;
          flex-wrap: wrap;
          gap: 14px 24px;
          align-items: flex-start;
          justify-content: space-between;
        }
        .pcm-head h2 {
          margin: 0 0 6px;
          font-size: 24px;
          line-height: 1.2;
          letter-spacing: -0.02em;
        }
        .pcm-head p {
          margin: 0;
          max-width: 62ch;
          color: var(--muted);
          font-size: 14px;
          line-height: 1.6;
        }
        .pcm-badge {
          padding: 7px 12px;
          border-radius: 999px;
          background: #ecfdf3;
          color: #067647;
          font-size: 12px;
          font-weight: 600;
          white-space: nowrap;
        }

        .pcm-body {
          display: grid;
          gap: 20px;
          grid-template-columns: minmax(300px, 380px) minmax(0, 1fr);
          align-items: start;
        }
        .pcm-side {
          display: grid;
          gap: 14px;
        }
        .pcm-main {
          position: sticky;
          top: 16px;
          display: grid;
          gap: 12px;
          min-width: 0;
        }

        .pcm-panel {
          padding: 16px;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: #fff;
          display: grid;
          gap: 14px;
        }
        .pcm-panel-head {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
        }
        .pcm-panel-head h3,
        .pcm-stage-head h3 {
          margin: 0;
          font-size: 15px;
          font-weight: 700;
          letter-spacing: -0.01em;
        }
        .pcm-panel-head span,
        .pcm-stage-head span {
          color: var(--muted);
          font-size: 12px;
        }
        .pcm-hint {
          margin: 0;
          color: var(--muted);
          font-size: 12px;
          line-height: 1.5;
        }

        .pcm-drop {
          position: relative;
          display: grid;
          gap: 4px;
          justify-items: start;
          padding: 16px;
          border: 1.5px dashed #cfd7e4;
          border-radius: 12px;
          background: var(--soft);
          cursor: pointer;
          transition:
            border-color 0.15s,
            background 0.15s;
        }
        .pcm-drop:hover,
        .pcm-drop:focus-within,
        .pcm-drop.is-over {
          border-color: var(--accent);
          background: var(--accent-wash);
        }
        .pcm-drop strong {
          font-size: 14px;
        }
        .pcm-drop small {
          color: var(--muted);
          font-size: 12px;
          line-height: 1.45;
        }
        .pcm-drop-mark {
          display: grid;
          place-items: center;
          width: 30px;
          height: 30px;
          margin-bottom: 4px;
          border-radius: 8px;
          background: var(--accent);
          color: #fff;
          font-size: 20px;
          line-height: 1;
        }
        .pcm-drop input {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          opacity: 0;
          cursor: pointer;
        }

        .pcm-tools {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .pcm-tools button {
          padding: 5px 10px;
          border: 1px solid var(--line);
          border-radius: 8px;
          background: #fff;
          color: var(--ink);
          font-size: 12px;
          font-weight: 600;
        }
        .pcm-tools button:hover:not(:disabled) {
          border-color: #c5cedd;
          background: var(--soft);
        }
        .pcm-tools .is-danger {
          margin-left: auto;
          color: var(--danger);
        }

        .pcm-thumbs {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(78px, 1fr));
          gap: 8px;
          margin: 0;
          padding: 0;
          list-style: none;
        }
        .pcm-thumbs li {
          position: relative;
          aspect-ratio: 1;
          overflow: hidden;
          border: 2px solid transparent;
          border-radius: 10px;
          background: var(--soft);
          cursor: grab;
        }
        .pcm-thumbs li.is-dragging {
          opacity: 0.4;
        }
        .pcm-thumbs li.is-target {
          border-color: var(--accent);
        }
        .pcm-thumbs li.is-error {
          border-color: #fda29b;
        }
        .pcm-thumbs img {
          display: block;
          width: 100%;
          height: 100%;
          object-fit: cover;
        }
        .pcm-num {
          position: absolute;
          top: 4px;
          left: 4px;
          min-width: 20px;
          padding: 1px 6px;
          border-radius: 6px;
          background: rgba(20, 33, 61, 0.82);
          color: #fff;
          font-size: 11px;
          font-weight: 700;
          text-align: center;
        }
        .pcm-state {
          position: absolute;
          inset: 0;
          display: grid;
          place-items: center;
          padding: 6px;
          background: rgba(255, 255, 255, 0.78);
          color: var(--muted);
          font-size: 11px;
          font-weight: 600;
          text-align: center;
        }
        .pcm-state.is-error {
          color: var(--danger);
        }
        .pcm-thumb-actions {
          position: absolute;
          right: 0;
          bottom: 0;
          left: 0;
          display: flex;
          justify-content: space-between;
          padding: 4px;
          background: linear-gradient(transparent, rgba(20, 33, 61, 0.75));
          opacity: 0;
          transition: opacity 0.12s;
        }
        .pcm-thumbs li:hover .pcm-thumb-actions,
        .pcm-thumbs li:focus-within .pcm-thumb-actions {
          opacity: 1;
        }
        @media (hover: none) {
          .pcm-thumb-actions {
            opacity: 1;
          }
        }
        .pcm-thumb-actions button {
          width: 22px;
          height: 22px;
          padding: 0;
          border: 0;
          border-radius: 6px;
          background: rgba(255, 255, 255, 0.92);
          color: var(--ink);
          font-size: 15px;
          line-height: 1;
        }

        .pcm-field {
          display: grid;
          gap: 7px;
          margin: 0;
        }
        .pcm-label {
          display: flex;
          justify-content: space-between;
          gap: 8px;
          color: var(--ink);
          font-size: 13px;
          font-weight: 600;
        }
        .pcm-label b {
          color: var(--muted);
          font-weight: 600;
          font-variant-numeric: tabular-nums;
        }
        .pcm-range {
          width: 100%;
          margin: 0;
          accent-color: var(--accent);
        }
        .pcm-text {
          width: 100%;
          padding: 9px 11px;
          border: 1px solid var(--line);
          border-radius: 9px;
          background: #fff;
          color: var(--ink);
          font: inherit;
          font-size: 14px;
        }

        .pcm-seg {
          display: grid;
          grid-auto-flow: column;
          grid-auto-columns: 1fr;
          padding: 3px;
          border-radius: 10px;
          background: var(--soft);
        }
        .pcm-seg.is-many {
          grid-auto-flow: row;
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
        .pcm-seg button {
          padding: 7px 8px;
          border: 0;
          border-radius: 8px;
          background: transparent;
          color: var(--muted);
          font-size: 13px;
          font-weight: 600;
        }
        .pcm-seg button.is-on {
          background: #fff;
          color: var(--ink);
          box-shadow: 0 1px 3px rgba(20, 33, 61, 0.14);
        }

        .pcm-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }
        .pcm-chips button {
          padding: 5px 10px;
          border: 1px solid var(--line);
          border-radius: 8px;
          background: #fff;
          color: var(--ink);
          font-size: 12px;
          font-weight: 600;
          font-variant-numeric: tabular-nums;
        }
        .pcm-chips button.is-on {
          border-color: var(--accent);
          background: var(--accent-wash);
          color: var(--accent-strong);
        }

        .pcm-swatches {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px;
        }
        .pcm-swatches > button {
          width: 28px;
          height: 28px;
          padding: 0;
          border: 1px solid #cfd7e4;
          border-radius: 50%;
        }
        .pcm-swatches > button.is-on {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
        }
        .pcm-picker {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          margin-left: auto;
          padding: 3px 9px 3px 3px;
          border: 1px solid var(--line);
          border-radius: 9px;
          font-size: 12px;
          font-variant-numeric: tabular-nums;
          color: var(--muted);
        }
        .pcm-picker input {
          width: 26px;
          height: 26px;
          padding: 0;
          border: 0;
          border-radius: 6px;
          background: none;
          cursor: pointer;
        }

        .pcm-toggle {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }
        .pcm-toggle small {
          display: block;
          margin-top: 2px;
          color: var(--muted);
          font-size: 12px;
          font-weight: 400;
          line-height: 1.4;
        }
        .pcm-toggle.is-disabled {
          cursor: not-allowed;
          opacity: 0.55;
        }
        .pcm-toggle input {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          margin: 0;
          opacity: 0;
          cursor: inherit;
        }
        .pcm-toggle i {
          position: relative;
          flex: none;
          width: 38px;
          height: 22px;
          border-radius: 999px;
          background: #cfd7e4;
          transition: background 0.15s;
        }
        .pcm-toggle i::after {
          content: "";
          position: absolute;
          top: 3px;
          left: 3px;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.25);
          transition: transform 0.15s;
        }
        .pcm-toggle input:checked ~ i {
          background: var(--accent);
        }
        .pcm-toggle input:checked ~ i::after {
          transform: translateX(16px);
        }
        .pcm-toggle input:focus-visible ~ i {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
        }

        .pcm-stage {
          display: grid;
          gap: 12px;
          padding: 16px;
          border: 1px solid var(--line);
          border-radius: 18px;
          background: #fff;
          box-shadow: 0 10px 30px -18px rgba(20, 33, 61, 0.35);
        }
        .pcm-stage-head {
          display: flex;
          flex-wrap: wrap;
          align-items: baseline;
          justify-content: space-between;
          gap: 6px;
        }
        .pcm-canvas-wrap {
          display: grid;
          place-items: center;
          min-height: 320px;
          padding: 14px;
          border-radius: 12px;
          background: #eef1f6;
          overflow: hidden;
        }
        .pcm-canvas-wrap.is-checker {
          background-color: #fff;
          background-image:
            linear-gradient(45deg, #e5e9f0 25%, transparent 25%),
            linear-gradient(-45deg, #e5e9f0 25%, transparent 25%),
            linear-gradient(45deg, transparent 75%, #e5e9f0 75%),
            linear-gradient(-45deg, transparent 75%, #e5e9f0 75%);
          background-size: 16px 16px;
          background-position:
            0 0,
            0 8px,
            8px -8px,
            -8px 0;
        }
        .pcm-canvas {
          display: block;
          width: auto;
          height: auto;
          max-width: 100%;
          max-height: 72vh;
          border-radius: 4px;
          box-shadow: 0 6px 24px -10px rgba(20, 33, 61, 0.45);
        }
        .pcm-empty {
          max-width: 34ch;
          text-align: center;
        }
        .pcm-empty strong {
          font-size: 16px;
        }
        .pcm-empty p {
          margin: 6px 0 0;
          color: var(--muted);
          font-size: 13px;
          line-height: 1.5;
        }

        .pcm-note {
          margin: 0;
          padding: 9px 12px;
          border-radius: 9px;
          background: var(--soft);
          color: var(--muted);
          font-size: 12px;
          line-height: 1.5;
        }
        .pcm-note.is-warn {
          background: #fffaeb;
          color: #93370d;
        }

        .pcm-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }
        .pcm-primary,
        .pcm-secondary {
          padding: 11px 20px;
          border-radius: 10px;
          font-size: 14px;
          font-weight: 700;
        }
        .pcm-primary {
          flex: 1 1 200px;
          border: 0;
          background: var(--accent);
          color: #fff;
        }
        .pcm-primary:hover:not(:disabled) {
          background: var(--accent-strong);
        }
        .pcm-secondary {
          border: 1px solid var(--line);
          background: #fff;
          color: var(--ink);
        }
        .pcm-secondary:hover:not(:disabled) {
          background: var(--soft);
        }

        .pcm-live {
          min-height: 0;
        }
        .pcm-message {
          margin: 0;
          padding: 10px 14px;
          border-radius: 10px;
          background: #ecfdf3;
          color: #067647;
          font-size: 13px;
          line-height: 1.5;
        }
        .pcm-message.is-error {
          background: #fef3f2;
          color: var(--danger);
        }

        @media (max-width: 960px) {
          .pcm-body {
            grid-template-columns: minmax(0, 1fr);
          }
          .pcm-main {
            position: static;
            order: -1;
          }
          .pcm-canvas-wrap {
            min-height: 220px;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .pcm * {
            transition: none !important;
          }
        }
      `}</style>
    </ToolShell>
  );
}