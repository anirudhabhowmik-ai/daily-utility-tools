"use client";

import { useEffect, useMemo, useRef, useState } from "react";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type ImageFormat = "png" | "jpeg" | "webp" | "svg";
type BackgroundType = "solid" | "gradient" | "transparent";
type GradientType = "linear" | "radial";
type PatternType = "none" | "grid" | "dots" | "diagonal";
type TextAlign = "left" | "center" | "right";
type Anchor = "left" | "center" | "right";
type LabelPosition =
  | "below"
  | "top-left"
  | "top-right"
  | "bottom-left"
  | "bottom-right"
  | "none";

type Preset = {
  category: string;
  label: string;
  width: number;
  height: number;
};

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const MAX_DIM = 4096;
const MAX_PIXELS = 16_000_000;
const MAX_EXPORT_DIM = 8192;
const MAX_EXPORT_PIXELS = 33_554_432;
const PREVIEW_MAX = 1400;

const PRESETS: Preset[] = [
  { category: "Social", label: "Instagram Post", width: 1080, height: 1080 },
  { category: "Social", label: "Instagram Story", width: 1080, height: 1920 },
  { category: "Social", label: "Facebook Post", width: 1200, height: 630 },
  { category: "Social", label: "X / Twitter", width: 1600, height: 900 },
  { category: "Social", label: "LinkedIn", width: 1200, height: 627 },
  { category: "Social", label: "Pinterest", width: 1000, height: 1500 },

  { category: "Web", label: "Square", width: 500, height: 500 },
  { category: "Web", label: "Landscape", width: 1200, height: 630 },
  { category: "Web", label: "Hero Banner", width: 1920, height: 1080 },
  { category: "Web", label: "Leaderboard", width: 728, height: 90 },
  { category: "Web", label: "Portrait", width: 600, height: 900 },
  { category: "Web", label: "Thumbnail", width: 400, height: 225 },

  { category: "Video", label: "HD 720p", width: 1280, height: 720 },
  { category: "Video", label: "Full HD 1080p", width: 1920, height: 1080 },
  { category: "Video", label: "4K UHD", width: 3840, height: 2160 },
  { category: "Video", label: "YouTube Thumb", width: 1280, height: 720 },
  { category: "Video", label: "Vertical Reel", width: 1080, height: 1920 },
  { category: "Video", label: "Cinematic 21:9", width: 2560, height: 1080 },

  { category: "Devices", label: "iPhone", width: 1170, height: 2532 },
  { category: "Devices", label: "iPad", width: 2048, height: 2732 },
  { category: "Devices", label: "MacBook", width: 2560, height: 1600 },
  { category: "Devices", label: "Desktop", width: 1440, height: 900 },
  { category: "Devices", label: "Tablet", width: 768, height: 1024 },
  { category: "Devices", label: "Apple Watch", width: 368, height: 448 },
];

const PRESET_TABS = ["Social", "Web", "Video", "Devices"];

const FONT_OPTIONS = [
  {
    label: "Inter / System",
    value:
      "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
  },
  { label: "Arial", value: "Arial, Helvetica, sans-serif" },
  {
    label: "Helvetica Neue",
    value: "'Helvetica Neue', Helvetica, Arial, sans-serif",
  },
  { label: "Georgia", value: "Georgia, 'Times New Roman', serif" },
  { label: "Times New Roman", value: "'Times New Roman', Times, serif" },
  { label: "Courier New", value: "'Courier New', Courier, monospace" },
  { label: "Verdana", value: "Verdana, Geneva, sans-serif" },
  { label: "Trebuchet MS", value: "'Trebuchet MS', Tahoma, sans-serif" },
  { label: "Impact", value: "Impact, Haettenschweiler, sans-serif" },
];

const PALETTES = [
  { name: "Brand", from: "#ff5a1f", to: "#e64a14", text: "#ffffff" },
  { name: "Peach", from: "#ffe8d9", to: "#ffc9a8", text: "#7c2d12" },
  { name: "Ocean", from: "#dbeafe", to: "#bfdbfe", text: "#1e3a8a" },
  { name: "Mint", from: "#d1fae5", to: "#a7f3d0", text: "#065f46" },
  { name: "Violet", from: "#ede9fe", to: "#ddd6fe", text: "#4c1d95" },
  { name: "Slate", from: "#e2e8f0", to: "#cbd5e1", text: "#1e293b" },
];

const DIMENSION_TEXT = /^\s*\d+\s*[×x]\s*\d+\s*$/;

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function measureTracked(
  ctx: CanvasRenderingContext2D,
  value: string,
  tracking: number
) {
  if (!value) return 0;
  if (!tracking) return ctx.measureText(value).width;
  const chars = Array.from(value);
  let total = 0;
  for (const ch of chars) total += ctx.measureText(ch).width;
  return total + (chars.length - 1) * tracking;
}

function drawTracked(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  tracking: number,
  anchor: Anchor
) {
  if (!value) return;

  if (!tracking) {
    ctx.textAlign =
      anchor === "center" ? "center" : anchor === "right" ? "right" : "left";
    ctx.fillText(value, x, y);
    return;
  }

  const chars = Array.from(value);
  const widths = chars.map((ch) => ctx.measureText(ch).width);
  const total =
    widths.reduce((a, b) => a + b, 0) + (chars.length - 1) * tracking;

  let cursor = x;
  if (anchor === "center") cursor -= total / 2;
  else if (anchor === "right") cursor -= total;

  ctx.textAlign = "left";
  chars.forEach((ch, i) => {
    ctx.fillText(ch, cursor, y);
    cursor += widths[i] + tracking;
  });
}

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function hslToHex(h: number, s: number, l: number) {
  const sat = s / 100;
  const lig = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) =>
    lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  const toHex = (x: number) =>
    Math.round(255 * x)
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(f(0))}${toHex(f(8))}${toHex(f(4))}`;
}

function escapeXml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function PlaceholderImageGenerator() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const measureRef = useRef<CanvasRenderingContext2D | null>(null);
  const ratioRef = useRef(1200 / 630);

  /* -------- dimensions -------- */
  const [width, setWidth] = useState(1200);
  const [height, setHeight] = useState(630);
  const [lockRatio, setLockRatio] = useState(false);
  const [scaleFactor, setScaleFactor] = useState(1);

  /* -------- text -------- */
  const [text, setText] = useState("1200 × 630");
  const [fontFamily, setFontFamily] = useState(FONT_OPTIONS[0].value);
  const [fontWeight, setFontWeight] = useState(600);
  const [fontSize, setFontSize] = useState(64);
  const [letterSpacing, setLetterSpacing] = useState(0);
  const [lineHeight, setLineHeight] = useState(1.2);
  const [textAlign, setTextAlign] = useState<TextAlign>("center");
  const [textColor, setTextColor] = useState("#374151");
  const [showDimensions, setShowDimensions] = useState(true);
  const [labelPosition, setLabelPosition] = useState<LabelPosition>("below");

  /* -------- background -------- */
  const [backgroundType, setBackgroundType] =
    useState<BackgroundType>("solid");
  const [backgroundColor, setBackgroundColor] = useState("#e5e7eb");
  const [gradientColor, setGradientColor] = useState("#94a3b8");
  const [gradientAngle, setGradientAngle] = useState(135);
  const [gradientType, setGradientType] = useState<GradientType>("linear");
  const [pattern, setPattern] = useState<PatternType>("none");
  const [patternColor, setPatternColor] = useState("#ffffff");
  const [patternScale, setPatternScale] = useState(28);
  const [patternOpacity, setPatternOpacity] = useState(40);
  const [frame, setFrame] = useState(false);
  const [frameWidth, setFrameWidth] = useState(14);
  const [frameColor, setFrameColor] = useState("#ff5a1f");

  /* -------- export -------- */
  const [format, setFormat] = useState<ImageFormat>("png");
  const [quality, setQuality] = useState(90);
  const [fileSize, setFileSize] = useState<number | null>(null);

  /* -------- ui -------- */
  const [presetTab, setPresetTab] = useState(PRESET_TABS[0]);
  const [toast, setToast] = useState<{
    id: number;
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  /* ---------------------------------------------------------------- */
  /*  Derived                                                          */
  /* ---------------------------------------------------------------- */

  const validation = useMemo(() => {
    if (!Number.isFinite(width) || !Number.isFinite(height))
      return "Enter a valid width and height.";
    if (width < 1 || height < 1)
      return "Width and height must be at least 1 pixel.";
    if (width > MAX_DIM || height > MAX_DIM)
      return `Each side must be ${MAX_DIM}px or less.`;
    if (width * height > MAX_PIXELS)
      return "The image exceeds 16 megapixels. Reduce the dimensions.";

    const outW = Math.round(width * scaleFactor);
    const outH = Math.round(height * scaleFactor);

    if (outW > MAX_EXPORT_DIM || outH > MAX_EXPORT_DIM)
      return `At ${scaleFactor}× the output is ${outW}×${outH}px — larger than the ${MAX_EXPORT_DIM}px browser limit.`;
    if (outW * outH > MAX_EXPORT_PIXELS)
      return `At ${scaleFactor}× the output exceeds the 33 megapixel browser limit. Lower the scale factor.`;

    return "";
  }, [width, height, scaleFactor]);

  const megapixels =
    width > 0 && height > 0 ? (width * height) / 1_000_000 : 0;

  const visiblePresets = useMemo(
    () => PRESETS.filter((p) => p.category === presetTab),
    [presetTab]
  );

  /* ---------------------------------------------------------------- */
  /*  Toast                                                            */
  /* ---------------------------------------------------------------- */

  function notify(message: string, type: "success" | "error" = "success") {
    setToast({ id: Date.now(), type, message });
  }

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  /* ---------------------------------------------------------------- */
  /*  Keep the ratio in sync                                          */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    if (!lockRatio && width > 0 && height > 0) {
      ratioRef.current = width / height;
    }
  }, [width, height, lockRatio]);

  /* ---------------------------------------------------------------- */
  /*  Measuring context                                               */
  /* ---------------------------------------------------------------- */

  function getMeasureCtx() {
    if (!measureRef.current) {
      const canvas = document.createElement("canvas");
      measureRef.current = canvas.getContext("2d");
    }
    return measureRef.current;
  }

  /* ---------------------------------------------------------------- */
  /*  Layout calculation (shared by canvas + SVG)                     */
  /* ---------------------------------------------------------------- */

  function computeLayout(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    s: number
  ) {
    const ls = letterSpacing * s;
    const maxTextWidth = W * 0.88;
    const lines = text.length ? text.split("\n") : [];

    /* ---- fit main text ---- */
    let fs = Math.max(4, fontSize * s);
    ctx.font = `${fontWeight} ${fs}px ${fontFamily}`;

    let widths = lines.map((l) => measureTracked(ctx, l, ls));
    let widest = widths.length ? Math.max(...widths) : 0;

    if (widest > maxTextWidth && widest > 0) {
      fs = Math.max(4 * s, (fs * maxTextWidth) / widest);
      ctx.font = `${fontWeight} ${fs}px ${fontFamily}`;
      widths = lines.map((l) => measureTracked(ctx, l, ls));
      widest = widths.length ? Math.max(...widths) : 0;
    }

    /* ---- fit block height ---- */
    const lh = fs * lineHeight;
    const blockH = lines.length > 1 ? (lines.length - 1) * lh : 0;
    if (blockH > H * 0.72 && blockH > 0) {
      const ratio = (H * 0.72) / blockH;
      fs = Math.max(4 * s, fs * ratio);
      ctx.font = `${fontWeight} ${fs}px ${fontFamily}`;
    }

    const finalLh = fs * lineHeight;
    const finalBlockH = lines.length > 1 ? (lines.length - 1) * finalLh : 0;

    /* ---- label ---- */
    const showLabel = showDimensions && labelPosition !== "none";
    const labelText = `${width} × ${height} px`;

    let labelFs = Math.max(9 * s, Math.min(fs * 0.3, Math.min(W, H) * 0.06));
    ctx.font = `600 ${labelFs}px ${fontFamily}`;
    const labelTracking = ls * 0.5;
    let labelW = measureTracked(ctx, labelText, labelTracking);
    if (labelW > maxTextWidth && labelW > 0) {
      labelFs = Math.max(7 * s, (labelFs * maxTextWidth) / labelW);
      ctx.font = `600 ${labelFs}px ${fontFamily}`;
      labelW = measureTracked(ctx, labelText, labelTracking);
    }

    /* ---- positions ---- */
    const anchorX =
      textAlign === "left"
        ? (W - maxTextWidth) / 2
        : textAlign === "right"
        ? (W + maxTextWidth) / 2
        : W / 2;

    let centerY = H / 2;
    if (showLabel && labelPosition === "below" && lines.length > 0) {
      centerY -= fs * 0.42;
    }

    const firstY = centerY - finalBlockH / 2;
    const lineYs = lines.map((_, i) => firstY + i * finalLh);

    const margin = Math.max(12 * s, Math.min(W, H) * 0.045);
    let labelX = W / 2;
    let labelY = H / 2;
    let labelAnchor: Anchor = "center";

    if (showLabel) {
      if (labelPosition === "below") {
        labelY =
          lines.length > 0
            ? lineYs[lineYs.length - 1] + finalLh * 0.5 + labelFs * 1.25
            : H / 2;
        labelX = W / 2;
        labelAnchor = "center";
      } else if (labelPosition === "top-left") {
        labelX = margin;
        labelY = margin + labelFs / 2;
        labelAnchor = "left";
      } else if (labelPosition === "top-right") {
        labelX = W - margin;
        labelY = margin + labelFs / 2;
        labelAnchor = "right";
      } else if (labelPosition === "bottom-left") {
        labelX = margin;
        labelY = H - margin - labelFs / 2;
        labelAnchor = "left";
      } else if (labelPosition === "bottom-right") {
        labelX = W - margin;
        labelY = H - margin - labelFs / 2;
        labelAnchor = "right";
      }
    }

    return {
      fs,
      ls,
      lines,
      lineYs,
      anchorX,
      maxTextWidth,
      labelFs,
      labelText,
      labelTracking,
      labelX,
      labelY,
      labelAnchor,
      showLabel,
    };
  }

  /* ---------------------------------------------------------------- */
  /*  Canvas renderer                                                  */
  /* ---------------------------------------------------------------- */

  function drawToCanvas(target: HTMLCanvasElement, scale: number) {
    const W = Math.max(1, Math.round(width * scale));
    const H = Math.max(1, Math.round(height * scale));

    target.width = W;
    target.height = H;

    const ctx = target.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, W, H);

    /* ---------- background ---------- */
    if (backgroundType === "gradient") {
      let gradient: CanvasGradient;

      if (gradientType === "radial") {
        gradient = ctx.createRadialGradient(
          W / 2,
          H / 2,
          0,
          W / 2,
          H / 2,
          Math.max(W, H) * 0.72
        );
      } else {
        const rad = (gradientAngle * Math.PI) / 180;
        const dx = Math.sin(rad);
        const dy = -Math.cos(rad);
        const len = Math.abs(W * dx) + Math.abs(H * dy);
        gradient = ctx.createLinearGradient(
          W / 2 - (dx * len) / 2,
          H / 2 - (dy * len) / 2,
          W / 2 + (dx * len) / 2,
          H / 2 + (dy * len) / 2
        );
      }

      gradient.addColorStop(0, backgroundColor);
      gradient.addColorStop(1, gradientColor);
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, W, H);
    } else if (backgroundType === "solid") {
      ctx.fillStyle = backgroundColor;
      ctx.fillRect(0, 0, W, H);
    }

    /* ---------- pattern ---------- */
    if (pattern !== "none") {
      const step = Math.max(4, patternScale * scale);

      ctx.save();
      ctx.globalAlpha = patternOpacity / 100;
      ctx.strokeStyle = patternColor;
      ctx.fillStyle = patternColor;
      ctx.lineWidth = Math.max(1, scale);

      if (pattern === "grid") {
        ctx.beginPath();
        for (let x = step; x < W; x += step) {
          ctx.moveTo(x, 0);
          ctx.lineTo(x, H);
        }
        for (let y = step; y < H; y += step) {
          ctx.moveTo(0, y);
          ctx.lineTo(W, y);
        }
        ctx.stroke();
      } else if (pattern === "dots") {
        const r = Math.max(1, step * 0.08);
        for (let x = step / 2; x < W; x += step) {
          for (let y = step / 2; y < H; y += step) {
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (pattern === "diagonal") {
        ctx.beginPath();
        for (let i = -H; i < W; i += step) {
          ctx.moveTo(i, H);
          ctx.lineTo(i + H, 0);
        }
        ctx.stroke();
      }

      ctx.restore();
    }

    /* ---------- frame ---------- */
    if (frame) {
      const fw = Math.max(1, frameWidth * scale);
      ctx.strokeStyle = frameColor;
      ctx.lineWidth = fw;
      ctx.strokeRect(fw / 2, fw / 2, Math.max(1, W - fw), Math.max(1, H - fw));
    }

    /* ---------- text ---------- */
    const layout = computeLayout(ctx, W, H, scale);

    ctx.textBaseline = "middle";

    if (layout.lines.length) {
      ctx.fillStyle = textColor;
      ctx.font = `${fontWeight} ${layout.fs}px ${fontFamily}`;
      layout.lines.forEach((line, i) => {
        drawTracked(
          ctx,
          line,
          layout.anchorX,
          layout.lineYs[i],
          layout.ls,
          textAlign
        );
      });
    }

    if (layout.showLabel) {
      ctx.fillStyle = textColor;
      ctx.globalAlpha = 0.78;
      ctx.font = `600 ${layout.labelFs}px ${fontFamily}`;
      drawTracked(
        ctx,
        layout.labelText,
        layout.labelX,
        layout.labelY,
        layout.labelTracking,
        layout.labelAnchor
      );
      ctx.globalAlpha = 1;
    }
  }

  /* ---------------------------------------------------------------- */
  /*  SVG renderer                                                     */
  /* ---------------------------------------------------------------- */

  function buildSvg(): string {
    const W = Math.max(1, Math.round(width));
    const H = Math.max(1, Math.round(height));

    const defs: string[] = [];
    const body: string[] = [];

    /* ---------- background ---------- */
    if (backgroundType === "solid") {
      body.push(`<rect width="${W}" height="${H}" fill="${backgroundColor}"/>`);
    } else if (backgroundType === "gradient") {
      if (gradientType === "radial") {
        defs.push(
          `<radialGradient id="pg-bg" gradientUnits="userSpaceOnUse" cx="${
            W / 2
          }" cy="${H / 2}" r="${Math.max(W, H) * 0.72}">` +
            `<stop offset="0" stop-color="${backgroundColor}"/>` +
            `<stop offset="1" stop-color="${gradientColor}"/>` +
            `</radialGradient>`
        );
      } else {
        const rad = (gradientAngle * Math.PI) / 180;
        const dx = Math.sin(rad);
        const dy = -Math.cos(rad);
        const len = Math.abs(W * dx) + Math.abs(H * dy);
        defs.push(
          `<linearGradient id="pg-bg" gradientUnits="userSpaceOnUse" x1="${
            W / 2 - (dx * len) / 2
          }" y1="${H / 2 - (dy * len) / 2}" x2="${W / 2 + (dx * len) / 2}" y2="${
            H / 2 + (dy * len) / 2
          }">` +
            `<stop offset="0" stop-color="${backgroundColor}"/>` +
            `<stop offset="1" stop-color="${gradientColor}"/>` +
            `</linearGradient>`
        );
      }
      body.push(
        `<rect width="${W}" height="${H}" fill="url(#pg-bg)"/>`
      );
    }

    /* ---------- pattern ---------- */
    if (pattern !== "none") {
      const step = Math.max(4, patternScale);
      const stroke = `stroke="${patternColor}" stroke-width="1" fill="none"`;

      if (pattern === "grid") {
        const paths: string[] = [];
        for (let x = step; x < W; x += step) paths.push(`M${x} 0 V${H}`);
        for (let y = step; y < H; y += step) paths.push(`M0 ${y} H${W}`);
        body.push(
          `<path d="${paths.join(" ")}" ${stroke} opacity="${
            patternOpacity / 100
          }"/>`
        );
      } else if (pattern === "dots") {
        const r = Math.max(1, step * 0.08);
        defs.push(
          `<pattern id="pg-dots" width="${step}" height="${step}" patternUnits="userSpaceOnUse">` +
            `<circle cx="${step / 2}" cy="${step / 2}" r="${r}" fill="${patternColor}"/>` +
            `</pattern>`
        );
        body.push(
          `<rect width="${W}" height="${H}" fill="url(#pg-dots)" opacity="${
            patternOpacity / 100
          }"/>`
        );
      } else {
        const paths: string[] = [];
        for (let i = -H; i < W; i += step) {
          paths.push(`M${i} ${H} L${i + H} 0`);
        }
        body.push(
          `<path d="${paths.join(" ")}" ${stroke} opacity="${
            patternOpacity / 100
          }"/>`
        );
      }
    }

    /* ---------- frame ---------- */
    if (frame) {
      const fw = Math.max(1, frameWidth);
      body.push(
        `<rect x="${fw / 2}" y="${fw / 2}" width="${Math.max(
          1,
          W - fw
        )}" height="${Math.max(1, H - fw)}" fill="none" stroke="${frameColor}" stroke-width="${fw}"/>`
      );
    }

    /* ---------- text ---------- */
    const ctx = getMeasureCtx();
    if (ctx) {
      const layout = computeLayout(ctx, W, H, 1);
      const anchorMap: Record<TextAlign, string> = {
        left: "start",
        center: "middle",
        right: "end",
      };
      const labelAnchorMap: Record<Anchor, string> = {
        left: "start",
        center: "middle",
        right: "end",
      };

      if (layout.lines.length) {
        body.push(
          `<g fill="${textColor}" font-family="${escapeXml(
            fontFamily
          )}" font-weight="${fontWeight}" font-size="${layout.fs.toFixed(
            2
          )}" letter-spacing="${layout.ls.toFixed(2)}">`
        );
        layout.lines.forEach((line, i) => {
          body.push(
            `<text x="${layout.anchorX}" y="${layout.lineYs[i].toFixed(
              2
            )}" text-anchor="${anchorMap[textAlign]}" dominant-baseline="central" xml:space="preserve">${escapeXml(
              line
            )}</text>`
          );
        });
        body.push(`</g>`);
      }

      if (layout.showLabel) {
        body.push(
          `<text x="${layout.labelX.toFixed(2)}" y="${layout.labelY.toFixed(
            2
          )}" fill="${textColor}" opacity="0.78" font-family="${escapeXml(
            fontFamily
          )}" font-weight="600" font-size="${layout.labelFs.toFixed(
            2
          )}" letter-spacing="${layout.labelTracking.toFixed(
            2
          )}" text-anchor="${
            labelAnchorMap[layout.labelAnchor]
          }" dominant-baseline="central">${escapeXml(
            layout.labelText
          )}</text>`
        );
      }
    }

    return (
      `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">` +
      (defs.length ? `<defs>${defs.join("")}</defs>` : "") +
      body.join("") +
      `</svg>`
    );
  }

  /* ---------------------------------------------------------------- */
  /*  Live preview                                                     */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || validation) return;

    const scale = Math.min(1, PREVIEW_MAX / Math.max(width, height));
    drawToCanvas(canvas, scale);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    width,
    height,
    text,
    fontFamily,
    fontWeight,
    fontSize,
    letterSpacing,
    lineHeight,
    textAlign,
    textColor,
    showDimensions,
    labelPosition,
    backgroundType,
    backgroundColor,
    gradientColor,
    gradientAngle,
    gradientType,
    pattern,
    patternColor,
    patternScale,
    patternOpacity,
    frame,
    frameWidth,
    frameColor,
    validation,
  ]);

  /* ---------------------------------------------------------------- */
  /*  File size estimate                                               */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    if (validation) {
      setFileSize(null);
      return;
    }

    const timer = window.setTimeout(() => {
      try {
        if (format === "svg") {
          const svg = buildSvg();
          setFileSize(new Blob([svg], { type: "image/svg+xml" }).size);
          return;
        }

        if (width * height > 6_000_000) {
          setFileSize(null);
          return;
        }

        const canvas = document.createElement("canvas");
        drawToCanvas(canvas, 1);
        canvas.toBlob(
          (blob) => setFileSize(blob ? blob.size : null),
          `image/${format}`,
          format === "png" ? undefined : quality / 100
        );
      } catch {
        setFileSize(null);
      }
    }, 450);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    width,
    height,
    text,
    fontFamily,
    fontWeight,
    fontSize,
    letterSpacing,
    lineHeight,
    textAlign,
    textColor,
    showDimensions,
    labelPosition,
    backgroundType,
    backgroundColor,
    gradientColor,
    gradientAngle,
    gradientType,
    pattern,
    patternColor,
    patternScale,
    patternOpacity,
    frame,
    frameWidth,
    frameColor,
    format,
    quality,
    validation,
  ]);

  /* ---------------------------------------------------------------- */
  /*  Handlers                                                         */
  /* ---------------------------------------------------------------- */

  function applySize(w: number, h: number) {
    setWidth(w);
    setHeight(h);
    setText((prev) =>
      DIMENSION_TEXT.test(prev) || prev.trim() === "" ? `${w} × ${h}` : prev
    );
  }

  function applyPreset(preset: Preset) {
    applySize(preset.width, preset.height);
  }

  function handleWidthChange(raw: string) {
    const value = raw === "" ? 0 : Math.round(Number(raw));
    if (!Number.isFinite(value)) return;
    setWidth(value);
    if (lockRatio && value > 0 && ratioRef.current > 0) {
      setHeight(Math.max(1, Math.round(value / ratioRef.current)));
    }
  }

  function handleHeightChange(raw: string) {
    const value = raw === "" ? 0 : Math.round(Number(raw));
    if (!Number.isFinite(value)) return;
    setHeight(value);
    if (lockRatio && value > 0 && ratioRef.current > 0) {
      setWidth(Math.max(1, Math.round(value * ratioRef.current)));
    }
  }

  function swapDimensions() {
    applySize(height, width);
  }

  function applyPalette(palette: (typeof PALETTES)[number]) {
    setBackgroundType("gradient");
    setGradientType("linear");
    setBackgroundColor(palette.from);
    setGradientColor(palette.to);
    setTextColor(palette.text);
  }

  function randomize() {
    const hue = Math.floor(Math.random() * 360);
    const from = hslToHex(hue, 70, 93);
    const to = hslToHex((hue + 45) % 360, 72, 78);
    const ink = hslToHex(hue, 42, 26);

    setBackgroundType(Math.random() > 0.45 ? "gradient" : "solid");
    setBackgroundColor(from);
    setGradientColor(to);
    setTextColor(ink);
    setGradientAngle(Math.floor(Math.random() * 360));
    setGradientType(Math.random() > 0.75 ? "radial" : "linear");

    const patterns: PatternType[] = ["none", "grid", "dots", "diagonal"];
    setPattern(patterns[Math.floor(Math.random() * patterns.length)]);
    setPatternColor(hslToHex((hue + 180) % 360, 60, 98));
    setPatternOpacity(30 + Math.floor(Math.random() * 30));

    setFontSize(44 + Math.floor(Math.random() * 48));
    setLetterSpacing(Math.floor(Math.random() * 5));
  }

  function resetSettings() {
    setWidth(1200);
    setHeight(630);
    setLockRatio(false);
    setScaleFactor(1);
    setText("1200 × 630");
    setFontFamily(FONT_OPTIONS[0].value);
    setFontWeight(600);
    setFontSize(64);
    setLetterSpacing(0);
    setLineHeight(1.2);
    setTextAlign("center");
    setTextColor("#374151");
    setShowDimensions(true);
    setLabelPosition("below");
    setBackgroundType("solid");
    setBackgroundColor("#e5e7eb");
    setGradientColor("#94a3b8");
    setGradientAngle(135);
    setGradientType("linear");
    setPattern("none");
    setPatternColor("#ffffff");
    setPatternScale(28);
    setPatternOpacity(40);
    setFrame(false);
    setFrameWidth(14);
    setFrameColor("#ff5a1f");
    setFormat("png");
    setQuality(90);
    notify("Settings reset");
  }

  function downloadImage() {
    if (validation) {
      notify(validation, "error");
      return;
    }

    const baseName = `placeholder-${width}x${height}`;

    if (format === "svg") {
      const blob = new Blob([buildSvg()], {
        type: "image/svg+xml;charset=utf-8",
      });
      saveBlob(blob, `${baseName}.svg`);
      notify("SVG downloaded");
      return;
    }

    const canvas = document.createElement("canvas");
    drawToCanvas(canvas, scaleFactor);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          notify("Could not generate the image. Try a smaller size.", "error");
          return;
        }
        saveBlob(blob, `${baseName}.${format}`);
        notify(`${format.toUpperCase()} downloaded`);
      },
      `image/${format}`,
      format === "png" ? undefined : quality / 100
    );
  }

  async function copyImage() {
    if (validation) {
      notify(validation, "error");
      return;
    }

    if (typeof window === "undefined" || !("ClipboardItem" in window)) {
      notify("This browser does not support copying images.", "error");
      return;
    }

    try {
      const canvas = document.createElement("canvas");
      drawToCanvas(canvas, 1);

      const blobPromise = new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (blob) resolve(blob);
          else reject(new Error("empty"));
        }, "image/png");
      });

      await navigator.clipboard.write([
        new ClipboardItem({ "image/png": blobPromise }),
      ]);

      setCopied("image");
      notify("Image copied to clipboard");
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      notify("Copy failed — check your clipboard permissions.", "error");
    }
  }

  async function copyDataUrl() {
    if (validation) {
      notify(validation, "error");
      return;
    }

    try {
      const canvas = document.createElement("canvas");
      drawToCanvas(canvas, 1);
      const dataUrl = canvas.toDataURL("image/png");
      await navigator.clipboard.writeText(dataUrl);
      setCopied("data");
      notify("PNG data URL copied");
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      notify("Could not copy the data URL.", "error");
    }
  }

  async function copySvg() {
    if (validation) {
      notify(validation, "error");
      return;
    }

    try {
      await navigator.clipboard.writeText(buildSvg());
      setCopied("svg");
      notify("SVG markup copied");
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      notify("Could not copy the SVG markup.", "error");
    }
  }

  /* ---------------------------------------------------------------- */
  /*  Render                                                           */
  /* ---------------------------------------------------------------- */

  return (
    <div className="pg-tool">
      {toast && (
        <div className={`pg-toast pg-toast-${toast.type}`} role="status">
          <span className="pg-toast-dot" />
          {toast.message}
        </div>
      )}

      {/* ------------------------------ HERO ------------------------------ */}
      <header className="pg-hero">
        <span className="pg-eyebrow">IMAGE CREATOR</span>
        <h2>Create Custom Placeholder Images</h2>
        <p>
          Generate pixel-perfect placeholder images for websites, wireframes,
          presentations, and prototypes. Customize size, typography, gradients,
          patterns, and export as PNG, JPEG, WebP, or SVG — all locally in your
          browser.
        </p>

        <div className="pg-hero-stats">
          <div>
            <strong>
              {width || 0} × {height || 0}
            </strong>
            <span>dimensions</span>
          </div>
          <div>
            <strong>{megapixels.toFixed(2)} MP</strong>
            <span>resolution</span>
          </div>
          <div>
            <strong>{formatBytes(fileSize ?? 0)}</strong>
            <span>est. size</span>
          </div>
          <div>
            <strong>{format.toUpperCase()}</strong>
            <span>format</span>
          </div>
        </div>
      </header>

      <div className="pg-grid">
        {/* ============================ LEFT ============================ */}
        <div className="pg-col">
          {/* -------- presets -------- */}
          <section className="pg-card">
            <div className="pg-card-head">
              <div>
                <h3>Quick sizes</h3>
                <p>Start from a common format.</p>
              </div>
              <button
                type="button"
                className="pg-ghost-btn"
                onClick={randomize}
                title="Randomize style"
              >
                ✦ Surprise me
              </button>
            </div>

            <div className="pg-tabs" role="tablist">
              {PRESET_TABS.map((tab) => (
                <button
                  type="button"
                  key={tab}
                  role="tab"
                  aria-selected={presetTab === tab}
                  className={presetTab === tab ? "active" : ""}
                  onClick={() => setPresetTab(tab)}
                >
                  {tab}
                </button>
              ))}
            </div>

            <div className="pg-presets">
              {visiblePresets.map((preset) => {
                const active =
                  width === preset.width && height === preset.height;
                return (
                  <button
                    type="button"
                    key={`${preset.category}-${preset.label}`}
                    className={`pg-preset${active ? " active" : ""}`}
                    onClick={() => applyPreset(preset)}
                  >
                    <strong>{preset.label}</strong>
                    <span>
                      {preset.width} × {preset.height}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* -------- dimensions -------- */}
          <section className="pg-card">
            <div className="pg-card-head">
              <div>
                <h3>Dimensions</h3>
                <p>Set the exact canvas size in pixels.</p>
              </div>
            </div>

            <div className="pg-dim-row">
              <div className="pg-field">
                <label htmlFor="pg-width">Width (px)</label>
                <input
                  id="pg-width"
                  className="pg-input"
                  type="number"
                  min={1}
                  max={MAX_DIM}
                  value={width || ""}
                  onChange={(e) => handleWidthChange(e.target.value)}
                />
              </div>

              <button
                type="button"
                className="pg-swap"
                onClick={swapDimensions}
                title="Swap width and height"
                aria-label="Swap width and height"
              >
                ⇄
              </button>

              <div className="pg-field">
                <label htmlFor="pg-height">Height (px)</label>
                <input
                  id="pg-height"
                  className="pg-input"
                  type="number"
                  min={1}
                  max={MAX_DIM}
                  value={height || ""}
                  onChange={(e) => handleHeightChange(e.target.value)}
                />
              </div>
            </div>

            <div className="pg-inline-row">
              <label className="pg-toggle">
                <input
                  type="checkbox"
                  checked={lockRatio}
                  onChange={(e) => setLockRatio(e.target.checked)}
                />
                <span>Lock aspect ratio</span>
              </label>

              <span className="pg-hint">
                {width > 0 && height > 0
                  ? `${(width / height).toFixed(3)} : 1`
                  : "—"}
              </span>
            </div>

            <div className="pg-field">
              <label>Export scale</label>
              <div className="pg-seg pg-seg-3">
                {[1, 2, 3].map((factor) => (
                  <button
                    type="button"
                    key={factor}
                    className={scaleFactor === factor ? "active" : ""}
                    onClick={() => setScaleFactor(factor)}
                  >
                    {factor}×
                  </button>
                ))}
              </div>
              <span className="pg-hint">
                Output: {Math.round(width * scaleFactor) || 0} ×{" "}
                {Math.round(height * scaleFactor) || 0} px
              </span>
            </div>
          </section>

          {/* -------- text -------- */}
          <section className="pg-card">
            <div className="pg-card-head">
              <div>
                <h3>Text &amp; typography</h3>
                <p>Multi-line text supported — press Enter for a new line.</p>
              </div>
            </div>

            <div className="pg-field">
              <label htmlFor="pg-text">Image text</label>
              <textarea
                id="pg-text"
                className="pg-input pg-textarea"
                rows={2}
                maxLength={200}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Enter placeholder text"
              />
            </div>

            <div className="pg-grid-2">
              <div className="pg-field">
                <label htmlFor="pg-font">Font family</label>
                <select
                  id="pg-font"
                  className="pg-input"
                  value={fontFamily}
                  onChange={(e) => setFontFamily(e.target.value)}
                >
                  {FONT_OPTIONS.map((font) => (
                    <option key={font.label} value={font.value}>
                      {font.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="pg-field">
                <label htmlFor="pg-weight">Font weight</label>
                <select
                  id="pg-weight"
                  className="pg-input"
                  value={fontWeight}
                  onChange={(e) => setFontWeight(Number(e.target.value))}
                >
                  <option value={300}>Light · 300</option>
                  <option value={400}>Regular · 400</option>
                  <option value={500}>Medium · 500</option>
                  <option value={600}>Semibold · 600</option>
                  <option value={700}>Bold · 700</option>
                  <option value={800}>Extrabold · 800</option>
                  <option value={900}>Black · 900</option>
                </select>
              </div>
            </div>

            <div className="pg-field">
              <label htmlFor="pg-size">
                Font size
                <span className="pg-value">{fontSize} px</span>
              </label>
              <input
                id="pg-size"
                type="range"
                min={8}
                max={320}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
              />
            </div>

            <div className="pg-grid-2">
              <div className="pg-field">
                <label htmlFor="pg-tracking">
                  Letter spacing
                  <span className="pg-value">{letterSpacing} px</span>
                </label>
                <input
                  id="pg-tracking"
                  type="range"
                  min={-10}
                  max={40}
                  value={letterSpacing}
                  onChange={(e) => setLetterSpacing(Number(e.target.value))}
                />
              </div>

              <div className="pg-field">
                <label htmlFor="pg-lineheight">
                  Line height
                  <span className="pg-value">{lineHeight.toFixed(1)}</span>
                </label>
                <input
                  id="pg-lineheight"
                  type="range"
                  min={0.8}
                  max={2.4}
                  step={0.1}
                  value={lineHeight}
                  onChange={(e) => setLineHeight(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="pg-grid-2">
              <div className="pg-field">
                <label>Text alignment</label>
                <div className="pg-seg pg-seg-3">
                  {(["left", "center", "right"] as TextAlign[]).map((align) => (
                    <button
                      type="button"
                      key={align}
                      className={textAlign === align ? "active" : ""}
                      onClick={() => setTextAlign(align)}
                    >
                      {align === "left" ? "◧" : align === "center" ? "▣" : "◨"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pg-field">
                <label htmlFor="pg-text-color">Text color</label>
                <div className="pg-color">
                  <input
                    id="pg-text-color"
                    type="color"
                    value={textColor}
                    onChange={(e) => setTextColor(e.target.value)}
                  />
                  <code>{textColor.toUpperCase()}</code>
                </div>
              </div>
            </div>

            <label className="pg-toggle">
              <input
                type="checkbox"
                checked={showDimensions}
                onChange={(e) => setShowDimensions(e.target.checked)}
              />
              <span>Show dimension label</span>
            </label>

            {showDimensions && (
              <div className="pg-field">
                <label htmlFor="pg-label-pos">Label position</label>
                <select
                  id="pg-label-pos"
                  className="pg-input"
                  value={labelPosition}
                  onChange={(e) =>
                    setLabelPosition(e.target.value as LabelPosition)
                  }
                >
                  <option value="below">Below text</option>
                  <option value="top-left">Top left</option>
                  <option value="top-right">Top right</option>
                  <option value="bottom-left">Bottom left</option>
                  <option value="bottom-right">Bottom right</option>
                </select>
              </div>
            )}
          </section>

          {/* -------- background -------- */}
          <section className="pg-card">
            <div className="pg-card-head">
              <div>
                <h3>Background</h3>
                <p>Solid color, gradient, or fully transparent.</p>
              </div>
            </div>

            <div className="pg-field">
              <label>Background type</label>
              <div className="pg-seg pg-seg-3">
                {(
                  [
                    ["solid", "Solid"],
                    ["gradient", "Gradient"],
                    ["transparent", "None"],
                  ] as [BackgroundType, string][]
                ).map(([value, label]) => (
                  <button
                    type="button"
                    key={value}
                    className={backgroundType === value ? "active" : ""}
                    onClick={() => setBackgroundType(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {backgroundType !== "transparent" && (
              <>
                <div className="pg-grid-2">
                  <div className="pg-field">
                    <label htmlFor="pg-bg-color">
                      {backgroundType === "gradient"
                        ? "Start color"
                        : "Background color"}
                    </label>
                    <div className="pg-color">
                      <input
                        id="pg-bg-color"
                        type="color"
                        value={backgroundColor}
                        onChange={(e) => setBackgroundColor(e.target.value)}
                      />
                      <code>{backgroundColor.toUpperCase()}</code>
                    </div>
                  </div>

                  {backgroundType === "gradient" && (
                    <div className="pg-field">
                      <label htmlFor="pg-bg-color2">End color</label>
                      <div className="pg-color">
                        <input
                          id="pg-bg-color2"
                          type="color"
                          value={gradientColor}
                          onChange={(e) => setGradientColor(e.target.value)}
                        />
                        <code>{gradientColor.toUpperCase()}</code>
                      </div>
                    </div>
                  )}
                </div>

                {backgroundType === "gradient" && (
                  <>
                    <div className="pg-field">
                      <label>Gradient type</label>
                      <div className="pg-seg">
                        <button
                          type="button"
                          className={gradientType === "linear" ? "active" : ""}
                          onClick={() => setGradientType("linear")}
                        >
                          Linear
                        </button>
                        <button
                          type="button"
                          className={gradientType === "radial" ? "active" : ""}
                          onClick={() => setGradientType("radial")}
                        >
                          Radial
                        </button>
                      </div>
                    </div>

                    {gradientType === "linear" && (
                      <div className="pg-field">
                        <label htmlFor="pg-angle">
                          Angle
                          <span className="pg-value">{gradientAngle}°</span>
                        </label>
                        <input
                          id="pg-angle"
                          type="range"
                          min={0}
                          max={360}
                          value={gradientAngle}
                          onChange={(e) =>
                            setGradientAngle(Number(e.target.value))
                          }
                        />
                      </div>
                    )}
                  </>
                )}
              </>
            )}

            <div className="pg-field">
              <label>Color palettes</label>
              <div className="pg-palettes">
                {PALETTES.map((palette) => (
                  <button
                    type="button"
                    key={palette.name}
                    className="pg-palette"
                    title={palette.name}
                    onClick={() => applyPalette(palette)}
                    style={{
                      background: `linear-gradient(135deg, ${palette.from}, ${palette.to})`,
                    }}
                  />
                ))}
              </div>
            </div>

            <div className="pg-field">
              <label htmlFor="pg-pattern">Pattern overlay</label>
              <select
                id="pg-pattern"
                className="pg-input"
                value={pattern}
                onChange={(e) => setPattern(e.target.value as PatternType)}
              >
                <option value="none">None</option>
                <option value="grid">Grid</option>
                <option value="dots">Dots</option>
                <option value="diagonal">Diagonal lines</option>
              </select>
            </div>

            {pattern !== "none" && (
              <>
                <div className="pg-grid-2">
                  <div className="pg-field">
                    <label htmlFor="pg-pattern-color">Pattern color</label>
                    <div className="pg-color">
                      <input
                        id="pg-pattern-color"
                        type="color"
                        value={patternColor}
                        onChange={(e) => setPatternColor(e.target.value)}
                      />
                      <code>{patternColor.toUpperCase()}</code>
                    </div>
                  </div>

                  <div className="pg-field">
                    <label htmlFor="pg-pattern-scale">
                      Spacing
                      <span className="pg-value">{patternScale} px</span>
                    </label>
                    <input
                      id="pg-pattern-scale"
                      type="range"
                      min={6}
                      max={120}
                      value={patternScale}
                      onChange={(e) =>
                        setPatternScale(Number(e.target.value))
                      }
                    />
                  </div>
                </div>

                <div className="pg-field">
                  <label htmlFor="pg-pattern-opacity">
                    Pattern opacity
                    <span className="pg-value">{patternOpacity}%</span>
                  </label>
                  <input
                    id="pg-pattern-opacity"
                    type="range"
                    min={5}
                    max={100}
                    value={patternOpacity}
                    onChange={(e) =>
                      setPatternOpacity(Number(e.target.value))
                    }
                  />
                </div>
              </>
            )}

            <label className="pg-toggle">
              <input
                type="checkbox"
                checked={frame}
                onChange={(e) => setFrame(e.target.checked)}
              />
              <span>Inner border frame</span>
            </label>

            {frame && (
              <div className="pg-grid-2">
                <div className="pg-field">
                  <label htmlFor="pg-frame-color">Frame color</label>
                  <div className="pg-color">
                    <input
                      id="pg-frame-color"
                      type="color"
                      value={frameColor}
                      onChange={(e) => setFrameColor(e.target.value)}
                    />
                    <code>{frameColor.toUpperCase()}</code>
                  </div>
                </div>

                <div className="pg-field">
                  <label htmlFor="pg-frame-width">
                    Frame width
                    <span className="pg-value">{frameWidth} px</span>
                  </label>
                  <input
                    id="pg-frame-width"
                    type="range"
                    min={2}
                    max={80}
                    value={frameWidth}
                    onChange={(e) => setFrameWidth(Number(e.target.value))}
                  />
                </div>
              </div>
            )}
          </section>

          {/* -------- export -------- */}
          <section className="pg-card">
            <div className="pg-card-head">
              <div>
                <h3>Export</h3>
                <p>Choose a format and quality.</p>
              </div>
            </div>

            <div className="pg-field">
              <label>Format</label>
              <div className="pg-seg pg-seg-4">
                {(["png", "jpeg", "webp", "svg"] as ImageFormat[]).map((f) => (
                  <button
                    type="button"
                    key={f}
                    className={format === f ? "active" : ""}
                    onClick={() => setFormat(f)}
                  >
                    {f.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>

            {(format === "jpeg" || format === "webp") && (
              <div className="pg-field">
                <label htmlFor="pg-quality">
                  Quality
                  <span className="pg-value">{quality}%</span>
                </label>
                <input
                  id="pg-quality"
                  type="range"
                  min={10}
                  max={100}
                  value={quality}
                  onChange={(e) => setQuality(Number(e.target.value))}
                />
              </div>
            )}

            <div className="pg-inline-row pg-inline-row-wrap">
              <span className="pg-hint">
                Estimated size:{" "}
                <strong>{formatBytes(fileSize ?? 0)}</strong>
              </span>
              <span className="pg-hint">
                {Math.round(width * scaleFactor) || 0} ×{" "}
                {Math.round(height * scaleFactor) || 0} px
              </span>
            </div>

            <button
              type="button"
              className="pg-ghost-btn pg-ghost-full"
              onClick={resetSettings}
            >
              Reset all settings
            </button>
          </section>
        </div>

        {/* ============================ RIGHT ============================ */}
        <aside className="pg-col pg-sticky">
          <section className="pg-card">
            <div className="pg-card-head">
              <div>
                <h3>Live preview</h3>
                <p>
                  {width} × {height} pixels · {megapixels.toFixed(2)} MP
                </p>
              </div>
              <span className="pg-badge">PNG PREVIEW</span>
            </div>

            <div className="pg-stage">
              <canvas
                ref={canvasRef}
                className="pg-canvas"
                aria-label="Generated placeholder image preview"
                style={{ display: validation ? "none" : "block" }}
              />
              {validation && (
                <div className="pg-error">
                  <strong>Invalid configuration</strong>
                  <span>{validation}</span>
                </div>
              )}
            </div>

            <div className="pg-actions">
              <button
                type="button"
                className="pg-btn pg-btn-primary"
                onClick={downloadImage}
                disabled={Boolean(validation)}
              >
                Download {format.toUpperCase()}
              </button>

              <div className="pg-actions-row">
                <button
                  type="button"
                  className="pg-btn pg-btn-ghost"
                  onClick={copyImage}
                  disabled={Boolean(validation)}
                >
                  {copied === "image" ? "Copied!" : "Copy image"}
                </button>

                <button
                  type="button"
                  className="pg-btn pg-btn-ghost"
                  onClick={copyDataUrl}
                  disabled={Boolean(validation)}
                >
                  {copied === "data" ? "Copied!" : "Copy data URL"}
                </button>
              </div>

              <button
                type="button"
                className="pg-btn pg-btn-ghost"
                onClick={copySvg}
                disabled={Boolean(validation)}
              >
                {copied === "svg" ? "SVG copied!" : "Copy SVG markup"}
              </button>
            </div>
          </section>

          <section className="pg-card pg-info">
            <strong>Privacy-friendly image generation</strong>
            <p>
              Everything is rendered locally in your browser using the Canvas
              API. Your dimensions, text, and colors never leave your device.
            </p>
            <p className="pg-info-meta">
              Max {MAX_DIM}px per side · 16 MP base · 33 MP export
            </p>
          </section>
        </aside>
      </div>

      {/* ------------------------------ STYLES ------------------------------ */}
      <style jsx>{`
        .pg-tool {
          --pg-brand: #ff5a1f;
          --pg-brand-2: #e64a14;
          --pg-soft: rgba(255, 90, 31, 0.08);
          --pg-ring: rgba(255, 90, 31, 0.25);
          --pg-line: var(--border, #e6e8ee);
          --pg-surface: var(--card, #ffffff);
          --pg-muted: var(--muted, #64748b);
          --pg-ink: var(--foreground, #0f172a);

          display: flex;
          flex-direction: column;
          gap: 16px;
          width: 100%;
          color: var(--pg-ink);
          font-feature-settings: "cv11", "ss01";
        }

        /* ---------------- toast ---------------- */
        .pg-toast {
          position: fixed;
          left: 50%;
          bottom: 26px;
          z-index: 90;
          display: flex;
          align-items: center;
          gap: 9px;
          padding: 11px 18px;
          border-radius: 999px;
          background: #0f172a;
          color: #fff;
          font-size: 13px;
          font-weight: 600;
          box-shadow: 0 16px 40px -12px rgba(15, 23, 42, 0.6);
          transform: translateX(-50%);
          animation: pg-toast-in 0.24s ease-out;
        }

        .pg-toast-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: var(--pg-brand);
        }

        .pg-toast-error .pg-toast-dot {
          background: #ef4444;
        }

        @keyframes pg-toast-in {
          from {
            opacity: 0;
            transform: translate(-50%, 12px);
          }
          to {
            opacity: 1;
            transform: translate(-50%, 0);
          }
        }

        /* ---------------- hero ---------------- */
        .pg-hero {
          position: relative;
          overflow: hidden;
          padding: 24px;
          border: 1px solid var(--pg-line);
          border-radius: 18px;
          background:
            radial-gradient(
              120% 140% at 0% 0%,
              rgba(255, 90, 31, 0.15),
              transparent 55%
            ),
            radial-gradient(
              120% 140% at 100% 0%,
              rgba(230, 74, 20, 0.12),
              transparent 55%
            ),
            var(--pg-surface);
        }

        .pg-hero::after {
          content: "";
          position: absolute;
          inset: 0 0 auto 0;
          height: 3px;
          background: linear-gradient(90deg, #ff5a1f, #e64a14, #ff5a1f);
        }

        .pg-eyebrow {
          display: inline-block;
          margin-bottom: 9px;
          padding: 4px 10px;
          border-radius: 999px;
          background: var(--pg-soft);
          color: var(--pg-brand-2);
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 1.1px;
        }

        .pg-hero h2 {
          margin: 0 0 8px;
          font-size: clamp(21px, 3.4vw, 28px);
          font-weight: 800;
          letter-spacing: -0.4px;
        }

        .pg-hero p {
          margin: 0;
          max-width: 70ch;
          color: var(--pg-muted);
          font-size: 13px;
          line-height: 1.65;
        }

        .pg-hero-stats {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 16px;
        }

        .pg-hero-stats > div {
          display: flex;
          flex-direction: column;
          gap: 2px;
          min-width: 110px;
          padding: 9px 13px;
          border: 1px solid var(--pg-line);
          border-radius: 11px;
          background: var(--pg-surface);
        }

        .pg-hero-stats strong {
          font-size: 13.5px;
          font-weight: 800;
          letter-spacing: -0.2px;
        }

        .pg-hero-stats span {
          color: var(--pg-muted);
          font-size: 10.5px;
          text-transform: uppercase;
          letter-spacing: 0.6px;
        }

        /* ---------------- layout ---------------- */
        .pg-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.02fr) minmax(0, 0.98fr);
          align-items: start;
          gap: 16px;
        }

        .pg-col {
          display: flex;
          flex-direction: column;
          gap: 16px;
          min-width: 0;
        }

        .pg-sticky {
          position: sticky;
          top: 16px;
        }

        /* ---------------- card ---------------- */
        .pg-card {
          padding: 18px;
          border: 1px solid var(--pg-line);
          border-radius: 16px;
          background: var(--pg-surface);
          box-shadow:
            0 1px 2px rgba(15, 23, 42, 0.04),
            0 12px 30px -24px rgba(15, 23, 42, 0.5);
        }

        .pg-card-head {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 14px;
        }

        .pg-card-head h3 {
          margin: 0 0 4px;
          font-size: 15.5px;
          font-weight: 800;
          letter-spacing: -0.2px;
        }

        .pg-card-head p {
          margin: 0;
          color: var(--pg-muted);
          font-size: 12px;
          line-height: 1.55;
        }

        .pg-badge {
          flex-shrink: 0;
          padding: 4px 9px;
          border-radius: 999px;
          background: var(--pg-soft);
          color: var(--pg-brand-2);
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 0.8px;
        }

        /* ---------------- tabs ---------------- */
        .pg-tabs {
          display: flex;
          gap: 4px;
          margin-bottom: 12px;
          padding: 4px;
          border-radius: 11px;
          background: var(--surface-2, #f1f5f9);
          overflow-x: auto;
        }

        .pg-tabs button {
          flex: 1;
          min-width: 64px;
          padding: 7px 10px;
          border: 0;
          border-radius: 8px;
          background: transparent;
          color: var(--pg-muted);
          font-size: 11.5px;
          font-weight: 700;
          white-space: nowrap;
          cursor: pointer;
          transition: background 0.15s, color 0.15s;
        }

        .pg-tabs button.active {
          background: var(--pg-surface);
          color: var(--pg-brand-2);
          box-shadow: 0 1px 4px rgba(15, 23, 42, 0.12);
        }

        /* ---------------- presets ---------------- */
        .pg-presets {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 8px;
        }

        .pg-preset {
          display: flex;
          flex-direction: column;
          gap: 3px;
          padding: 11px;
          border: 1px solid var(--pg-line);
          border-radius: 11px;
          background: var(--pg-surface);
          color: inherit;
          text-align: left;
          cursor: pointer;
          transition:
            border-color 0.15s,
            background 0.15s,
            transform 0.15s;
        }

        .pg-preset:hover {
          border-color: var(--pg-brand);
          transform: translateY(-1px);
        }

        .pg-preset.active {
          border-color: var(--pg-brand);
          background: var(--pg-soft);
          box-shadow: 0 0 0 3px var(--pg-ring);
        }

        .pg-preset strong {
          font-size: 12px;
          font-weight: 750;
          letter-spacing: -0.1px;
        }

        .pg-preset span {
          color: var(--pg-muted);
          font-size: 10.5px;
        }

        /* ---------------- fields ---------------- */
        .pg-field {
          display: flex;
          flex-direction: column;
          gap: 7px;
          min-width: 0;
          margin-bottom: 14px;
        }

        .pg-field:last-child {
          margin-bottom: 0;
        }

        .pg-field > label {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          font-size: 11.5px;
          font-weight: 750;
          letter-spacing: 0.1px;
        }

        .pg-value {
          padding: 2px 7px;
          border-radius: 6px;
          background: var(--surface-2, #f1f5f9);
          color: var(--pg-brand-2);
          font-size: 10.5px;
          font-weight: 800;
          font-variant-numeric: tabular-nums;
        }

        .pg-input {
          width: 100%;
          padding: 10px 12px;
          border: 1px solid var(--pg-line);
          border-radius: 10px;
          background: var(--pg-surface);
          color: inherit;
          font-size: 13px;
          font-family: inherit;
          outline: none;
          transition:
            border-color 0.15s,
            box-shadow 0.15s;
        }

        .pg-input:focus {
          border-color: var(--pg-brand);
          box-shadow: 0 0 0 3px var(--pg-ring);
        }

        .pg-textarea {
          resize: vertical;
          min-height: 62px;
          line-height: 1.5;
        }

        .pg-grid-2 {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
        }

        .pg-dim-row {
          display: grid;
          grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
          align-items: end;
          gap: 8px;
        }

        .pg-swap {
          width: 38px;
          height: 38px;
          margin-bottom: 14px;
          border: 1px solid var(--pg-line);
          border-radius: 10px;
          background: var(--pg-surface);
          color: var(--pg-brand-2);
          font-size: 16px;
          font-weight: 800;
          cursor: pointer;
          transition: background 0.15s, border-color 0.15s;
        }

        .pg-swap:hover {
          border-color: var(--pg-brand);
          background: var(--pg-soft);
        }

        .pg-inline-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 14px;
        }

        .pg-inline-row-wrap {
          flex-wrap: wrap;
          margin-bottom: 12px;
        }

        .pg-hint {
          color: var(--pg-muted);
          font-size: 11px;
        }

        .pg-hint strong {
          color: var(--pg-ink);
          font-weight: 750;
        }

        /* ---------------- toggle ---------------- */
        .pg-toggle {
          display: flex;
          align-items: center;
          gap: 9px;
          margin-bottom: 14px;
          font-size: 12px;
          font-weight: 650;
          cursor: pointer;
          user-select: none;
        }

        .pg-toggle input {
          width: 17px;
          height: 17px;
          accent-color: var(--pg-brand);
          cursor: pointer;
        }

        /* ---------------- segmented ---------------- */
        .pg-seg {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 4px;
          padding: 4px;
          border-radius: 11px;
          background: var(--surface-2, #f1f5f9);
        }

        .pg-seg-3 {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }

        .pg-seg-4 {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }

        .pg-seg button {
          padding: 8px 6px;
          border: 0;
          border-radius: 8px;
          background: transparent;
          color: var(--pg-muted);
          font-size: 11.5px;
          font-weight: 750;
          cursor: pointer;
          transition: background 0.15s, color 0.15s;
        }

        .pg-seg button:hover {
          color: var(--pg-ink);
        }

        .pg-seg button.active {
          background: var(--pg-surface);
          color: var(--pg-brand-2);
          box-shadow: 0 1px 4px rgba(15, 23, 42, 0.12);
        }

        /* ---------------- color ---------------- */
        .pg-color {
          display: flex;
          align-items: center;
          gap: 9px;
          padding: 5px 9px;
          border: 1px solid var(--pg-line);
          border-radius: 10px;
          background: var(--pg-surface);
          transition: border-color 0.15s, box-shadow 0.15s;
        }

        .pg-color:focus-within {
          border-color: var(--pg-brand);
          box-shadow: 0 0 0 3px var(--pg-ring);
        }

        .pg-color input[type="color"] {
          width: 30px;
          height: 30px;
          padding: 0;
          border: 0;
          border-radius: 7px;
          background: transparent;
          cursor: pointer;
        }

        .pg-color code {
          font-size: 11px;
          font-weight: 700;
          letter-spacing: 0.3px;
          font-variant-numeric: tabular-nums;
        }

        /* ---------------- palettes ---------------- */
        .pg-palettes {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .pg-palette {
          width: 42px;
          height: 28px;
          border: 1px solid var(--pg-line);
          border-radius: 8px;
          cursor: pointer;
          transition: transform 0.15s, box-shadow 0.15s;
        }

        .pg-palette:hover {
          transform: translateY(-2px);
          box-shadow: 0 6px 14px -8px rgba(15, 23, 42, 0.6);
        }

        /* ---------------- ranges ---------------- */
        .pg-field input[type="range"] {
          width: 100%;
          height: 5px;
          margin: 6px 0;
          border-radius: 999px;
          background: var(--surface-2, #e2e8f0);
          accent-color: var(--pg-brand);
          cursor: pointer;
          appearance: none;
        }

        .pg-field input[type="range"]::-webkit-slider-thumb {
          appearance: none;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          box-shadow: 0 2px 6px rgba(230, 74, 20, 0.45);
          cursor: pointer;
        }

        .pg-field input[type="range"]::-moz-range-thumb {
          width: 16px;
          height: 16px;
          border: 0;
          border-radius: 50%;
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          box-shadow: 0 2px 6px rgba(230, 74, 20, 0.45);
          cursor: pointer;
        }

        /* ---------------- buttons ---------------- */
        .pg-ghost-btn {
          padding: 8px 12px;
          border: 1px solid var(--pg-line);
          border-radius: 10px;
          background: var(--pg-surface);
          color: var(--pg-brand-2);
          font-size: 11.5px;
          font-weight: 750;
          cursor: pointer;
          transition: background 0.15s, border-color 0.15s;
        }

        .pg-ghost-btn:hover {
          border-color: var(--pg-brand);
          background: var(--pg-soft);
        }

        .pg-ghost-full {
          width: 100%;
          padding: 11px;
        }

        .pg-actions {
          display: flex;
          flex-direction: column;
          gap: 9px;
          margin-top: 16px;
        }

        .pg-actions-row {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 9px;
        }

        .pg-btn {
          width: 100%;
          padding: 12px;
          border: 0;
          border-radius: 11px;
          font-size: 12.5px;
          font-weight: 800;
          letter-spacing: 0.1px;
          cursor: pointer;
          transition:
            transform 0.15s,
            box-shadow 0.15s,
            background 0.15s,
            opacity 0.15s;
        }

        .pg-btn-primary {
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          color: #fff;
          box-shadow: 0 10px 24px -12px rgba(255, 90, 31, 0.95);
        }

        .pg-btn-primary:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 14px 28px -12px rgba(255, 90, 31, 1);
        }

        .pg-btn-ghost {
          border: 1px solid var(--pg-line);
          background: var(--pg-surface);
          color: var(--pg-ink);
        }

        .pg-btn-ghost:hover:not(:disabled) {
          border-color: var(--pg-brand);
          color: var(--pg-brand-2);
          background: var(--pg-soft);
        }

        .pg-btn:disabled {
          opacity: 0.45;
          cursor: not-allowed;
          transform: none;
        }

        /* ---------------- preview ---------------- */
        .pg-stage {
          display: flex;
          align-items: center;
          justify-content: center;
          min-height: 280px;
          padding: 14px;
          overflow: hidden;
          border: 1px dashed var(--pg-line);
          border-radius: 14px;
          background-color: #f8fafc;
          background-image:
            linear-gradient(45deg, #e9edf3 25%, transparent 25%),
            linear-gradient(-45deg, #e9edf3 25%, transparent 25%),
            linear-gradient(45deg, transparent 75%, #e9edf3 75%),
            linear-gradient(-45deg, transparent 75%, #e9edf3 75%);
          background-size: 18px 18px;
          background-position: 0 0, 0 9px, 9px -9px, -9px 0;
        }

        .pg-canvas {
          display: block;
          width: 100%;
          height: auto;
          max-height: 460px;
          object-fit: contain;
          border-radius: 6px;
          box-shadow: 0 8px 24px -10px rgba(15, 23, 42, 0.45);
        }

        .pg-error {
          display: flex;
          flex-direction: column;
          gap: 6px;
          padding: 22px;
          border-radius: 12px;
          background: rgba(254, 226, 226, 0.7);
          color: #b91c1c;
          text-align: center;
        }

        .pg-error strong {
          font-size: 13px;
          font-weight: 800;
        }

        .pg-error span {
          font-size: 12px;
          line-height: 1.6;
        }

        /* ---------------- info ---------------- */
        .pg-info strong {
          display: block;
          margin-bottom: 7px;
          font-size: 13px;
          font-weight: 800;
        }

        .pg-info p {
          margin: 0;
          color: var(--pg-muted);
          font-size: 12px;
          line-height: 1.65;
        }

        .pg-info-meta {
          margin-top: 8px !important;
          font-size: 11px !important;
          opacity: 0.8;
        }

        /* ---------------- responsive ---------------- */
        @media (max-width: 980px) {
          .pg-grid {
            grid-template-columns: 1fr;
          }

          .pg-sticky {
            position: static;
          }
        }

        @media (max-width: 640px) {
          .pg-presets {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .pg-card {
            padding: 15px;
          }

          .pg-hero {
            padding: 18px;
          }

          .pg-actions-row {
            grid-template-columns: 1fr;
          }

          .pg-stage {
            min-height: 200px;
            padding: 9px;
          }
        }

        @media (max-width: 460px) {
          .pg-grid-2 {
            grid-template-columns: 1fr;
          }

          .pg-hero-stats > div {
            flex: 1 1 calc(50% - 8px);
            min-width: 0;
          }
        }
      `}</style>
    </div>
  );
}