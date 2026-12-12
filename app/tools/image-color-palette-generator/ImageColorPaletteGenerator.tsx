"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
/* -------------------------------------------------------------------------- */

type RGB = { r: number; g: number; b: number };
type Lab = { L: number; a: number; b: number };

type ColorFormat = "hex" | "rgb" | "hsl" | "cmyk";
type SortMode = "dominance" | "hue" | "lightness" | "custom";
type Algorithm = "dominant" | "kmeans";
type DetailTab = "formats" | "contrast" | "shades" | "harmony";
type ExportKind = "css" | "scss" | "tailwind" | "json" | "svg" | "png" | "txt";

type Filters = {
  ignoreWhite: boolean;
  whiteThreshold: number;
  ignoreBlack: boolean;
  blackThreshold: number;
  minSaturation: number;
};

type Bucket = { r: number; g: number; b: number; count: number };

type PaletteColor = {
  id: string;
  r: number;
  g: number;
  b: number;
  count: number;
  percentage: number;
  locked: boolean;
};

type SavedPalette = {
  id: string;
  name: string;
  createdAt: string;
  colors: string[];
};

/* -------------------------------------------------------------------------- */
/*  Constants                                                                 */
/* -------------------------------------------------------------------------- */

const MAX_FILE_SIZE = 25 * 1024 * 1024;
const MAX_SAMPLE_SIZE = 220;
const MAX_PICK_SIZE = 1600;
const DEFAULT_COLORS = 6;
const MIN_COLORS = 2;
const MAX_COLORS = 16;
const STORAGE_KEY = "palette-studio-history-v1";

/* -------------------------------------------------------------------------- */
/*  Color math                                                                */
/* -------------------------------------------------------------------------- */

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function toHex(value: number) {
  return Math.round(clamp(value, 0, 255))
    .toString(16)
    .padStart(2, "0")
    .toUpperCase();
}

function rgbToHex(r: number, g: number, b: number) {
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToRgb(hex: string): RGB {
  const value = hex.replace("#", "").trim();
  return {
    r: parseInt(value.slice(0, 2), 16) || 0,
    g: parseInt(value.slice(2, 4), 16) || 0,
    b: parseInt(value.slice(4, 6), 16) || 0,
  };
}

function rgbToHsl(r: number, g: number, b: number) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  let h = 0;
  if (delta !== 0) {
    if (max === rn) h = ((gn - bn) / delta) % 6;
    else if (max === gn) h = (bn - rn) / delta + 2;
    else h = (rn - gn) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }

  const l = (max + min) / 2;
  const s = delta === 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));

  return {
    h: Math.round(h),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
  };
}

function hslToRgb(h: number, s: number, l: number): RGB {
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const hp = ((((h % 360) + 360) % 360) / 60);
  const x = c * (1 - Math.abs((hp % 2) - 1));

  let rp = 0;
  let gp = 0;
  let bp = 0;

  if (hp < 1) {
    rp = c;
    gp = x;
  } else if (hp < 2) {
    rp = x;
    gp = c;
  } else if (hp < 3) {
    gp = c;
    bp = x;
  } else if (hp < 4) {
    gp = x;
    bp = c;
  } else if (hp < 5) {
    rp = x;
    bp = c;
  } else {
    rp = c;
    bp = x;
  }

  const m = ln - c / 2;

  return {
    r: Math.round((rp + m) * 255),
    g: Math.round((gp + m) * 255),
    b: Math.round((bp + m) * 255),
  };
}

function rgbToHsv(r: number, g: number, b: number) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;

  let h = 0;
  if (delta !== 0) {
    if (max === rn) h = ((gn - bn) / delta) % 6;
    else if (max === gn) h = (bn - rn) / delta + 2;
    else h = (rn - gn) / delta + 4;
    h *= 60;
    if (h < 0) h += 360;
  }

  const s = max === 0 ? 0 : delta / max;

  return {
    h: Math.round(h),
    s: Math.round(s * 100),
    v: Math.round(max * 100),
  };
}

function rgbToCmyk(r: number, g: number, b: number) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const k = 1 - Math.max(rn, gn, bn);

  if (k === 1) return { c: 0, m: 0, y: 0, k: 100 };

  return {
    c: Math.round(((1 - rn - k) / (1 - k)) * 100),
    m: Math.round(((1 - gn - k) / (1 - k)) * 100),
    y: Math.round(((1 - bn - k) / (1 - k)) * 100),
    k: Math.round(k * 100),
  };
}

function formatColor(color: RGB, format: ColorFormat): string {
  switch (format) {
    case "rgb":
      return `rgb(${color.r}, ${color.g}, ${color.b})`;
    case "hsl": {
      const { h, s, l } = rgbToHsl(color.r, color.g, color.b);
      return `hsl(${h}, ${s}%, ${l}%)`;
    }
    case "cmyk": {
      const { c, m, y, k } = rgbToCmyk(color.r, color.g, color.b);
      return `cmyk(${c}%, ${m}%, ${y}%, ${k}%)`;
    }
    default:
      return rgbToHex(color.r, color.g, color.b);
  }
}

function relativeLuminance(r: number, g: number, b: number) {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };

  return (
    0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
  );
}

function contrastRatio(a: RGB, b: RGB) {
  const la = relativeLuminance(a.r, a.g, a.b);
  const lb = relativeLuminance(b.r, b.g, b.b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

function readableText(r: number, g: number, b: number) {
  const onWhite = contrastRatio({ r, g, b }, { r: 255, g: 255, b: 255 });
  const onBlack = contrastRatio({ r, g, b }, { r: 0, g: 0, b: 0 });
  return onWhite >= onBlack ? "#FFFFFF" : "#161210";
}

function rgbToLab(r: number, g: number, b: number): Lab {
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };

  const rl = channel(r);
  const gl = channel(g);
  const bl = channel(b);

  let x = (rl * 0.4124 + gl * 0.3576 + bl * 0.1805) / 0.95047;
  let y = rl * 0.2126 + gl * 0.7152 + bl * 0.0722;
  let z = (rl * 0.0193 + gl * 0.1192 + bl * 0.9505) / 1.08883;

  const f = (t: number) =>
    t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;

  x = f(x);
  y = f(y);
  z = f(z);

  return {
    L: 116 * y - 16,
    a: 500 * (x - y),
    b: 200 * (y - z),
  };
}

function deltaE(a: Lab, b: Lab) {
  return Math.sqrt(
    Math.pow(a.L - b.L, 2) +
      Math.pow(a.a - b.a, 2) +
      Math.pow(a.b - b.b, 2)
  );
}

/* -------------------------------------------------------------------------- */
/*  Extraction engine                                                         */
/* -------------------------------------------------------------------------- */

function collectBuckets(data: Uint8ClampedArray, filters: Filters) {
  const map = new Map<
    number,
    { count: number; r: number; g: number; b: number }
  >();

  const needsHsl =
    filters.ignoreWhite ||
    filters.ignoreBlack ||
    filters.minSaturation > 0;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;

    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];

    if (needsHsl) {
      const { s, l } = rgbToHsl(r, g, b);
      if (filters.ignoreWhite && l >= filters.whiteThreshold) continue;
      if (filters.ignoreBlack && l <= filters.blackThreshold) continue;
      if (filters.minSaturation > 0 && s < filters.minSaturation) continue;
    }

    const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
    const existing = map.get(key);

    if (existing) {
      existing.count += 1;
      existing.r += r;
      existing.g += g;
      existing.b += b;
    } else {
      map.set(key, { count: 1, r, g, b });
    }
  }

  const buckets: Bucket[] = [];
  let total = 0;

  map.forEach((value) => {
    buckets.push({
      r: value.r / value.count,
      g: value.g / value.count,
      b: value.b / value.count,
      count: value.count,
    });
    total += value.count;
  });

  return { buckets, total };
}

function pickDominant(buckets: Bucket[], count: number, threshold: number) {
  const candidates = buckets
    .slice()
    .sort((a, b) => b.count - a.count)
    .map((bucket) => ({
      bucket,
      lab: rgbToLab(bucket.r, bucket.g, bucket.b),
      used: false,
    }));

  const selected: Bucket[] = [];
  const selectedLabs: Lab[] = [];
  let limit = Math.max(threshold, 0);

  while (selected.length < count) {
    for (const candidate of candidates) {
      if (selected.length >= count) break;
      if (candidate.used) continue;

      const isFarEnough = selectedLabs.every(
        (lab) => deltaE(lab, candidate.lab) >= limit
      );

      if (isFarEnough) {
        candidate.used = true;
        selected.push(candidate.bucket);
        selectedLabs.push(candidate.lab);
      }
    }

    if (selected.length >= count) break;
    if (limit <= 0) break;
    limit = limit <= 1 ? 0 : limit / 2;
  }

  return selected;
}

function pickKMeans(buckets: Bucket[], count: number, iterations = 16) {
  if (!buckets.length) return [];

  const k = Math.min(count, buckets.length);
  const sorted = buckets.slice().sort((a, b) => b.count - a.count);

  const centroids: RGB[] = [
    { r: sorted[0].r, g: sorted[0].g, b: sorted[0].b },
  ];

  // k-means++ style initialisation weighted by pixel count
  while (centroids.length < k) {
    let best = sorted[0];
    let bestScore = -1;

    for (const bucket of sorted) {
      let minDistance = Infinity;

      for (const centroid of centroids) {
        const distance =
          Math.pow(bucket.r - centroid.r, 2) +
          Math.pow(bucket.g - centroid.g, 2) +
          Math.pow(bucket.b - centroid.b, 2);
        if (distance < minDistance) minDistance = distance;
      }

      const score = minDistance * bucket.count;
      if (score > bestScore) {
        bestScore = score;
        best = bucket;
      }
    }

    centroids.push({ r: best.r, g: best.g, b: best.b });
  }

  const assignments = new Array(buckets.length).fill(0);

  for (let step = 0; step < iterations; step++) {
    let changed = false;

    for (let i = 0; i < buckets.length; i++) {
      const bucket = buckets[i];
      let bestIndex = 0;
      let bestDistance = Infinity;

      for (let c = 0; c < centroids.length; c++) {
        const distance =
          Math.pow(bucket.r - centroids[c].r, 2) +
          Math.pow(bucket.g - centroids[c].g, 2) +
          Math.pow(bucket.b - centroids[c].b, 2);

        if (distance < bestDistance) {
          bestDistance = distance;
          bestIndex = c;
        }
      }

      if (assignments[i] !== bestIndex) {
        assignments[i] = bestIndex;
        changed = true;
      }
    }

    const sums = centroids.map(() => ({
      weight: 0,
      r: 0,
      g: 0,
      b: 0,
    }));

    for (let i = 0; i < buckets.length; i++) {
      const sum = sums[assignments[i]];
      const bucket = buckets[i];
      sum.weight += bucket.count;
      sum.r += bucket.r * bucket.count;
      sum.g += bucket.g * bucket.count;
      sum.b += bucket.b * bucket.count;
    }

    for (let c = 0; c < centroids.length; c++) {
      if (sums[c].weight > 0) {
        centroids[c] = {
          r: sums[c].r / sums[c].weight,
          g: sums[c].g / sums[c].weight,
          b: sums[c].b / sums[c].weight,
        };
      }
    }

    if (!changed) break;
  }

  const result: Bucket[] = centroids.map((centroid) => ({
    r: centroid.r,
    g: centroid.g,
    b: centroid.b,
    count: 0,
  }));

  for (let i = 0; i < buckets.length; i++) {
    result[assignments[i]].count += buckets[i].count;
  }

  return result
    .filter((bucket) => bucket.count > 0)
    .sort((a, b) => b.count - a.count);
}

let colorUid = 0;

function nextColorId(prefix = "c") {
  colorUid += 1;
  return `${prefix}-${colorUid}-${Math.random().toString(36).slice(2, 7)}`;
}

function makePaletteColor(bucket: Bucket, total: number): PaletteColor {
  const r = Math.round(clamp(bucket.r, 0, 255));
  const g = Math.round(clamp(bucket.g, 0, 255));
  const b = Math.round(clamp(bucket.b, 0, 255));

  return {
    id: nextColorId(),
    r,
    g,
    b,
    count: bucket.count,
    percentage: total > 0 ? (bucket.count / total) * 100 : 0,
    locked: false,
  };
}

function sortPalette(list: PaletteColor[], mode: SortMode): PaletteColor[] {
  const next = list.slice();

  if (mode === "dominance") {
    next.sort((a, b) => b.percentage - a.percentage || b.count - a.count);
  } else if (mode === "hue") {
    next.sort((a, b) => {
      const ca = rgbToHsl(a.r, a.g, a.b);
      const cb = rgbToHsl(b.r, b.g, b.b);
      const greyA = ca.s < 8;
      const greyB = cb.s < 8;

      if (greyA && greyB) return ca.l - cb.l;
      if (greyA) return 1;
      if (greyB) return -1;
      return ca.h - cb.h;
    });
  } else if (mode === "lightness") {
    next.sort(
      (a, b) => rgbToHsl(a.r, a.g, a.b).l - rgbToHsl(b.r, b.g, b.b).l
    );
  }

  return next;
}

/* -------------------------------------------------------------------------- */
/*  Download helpers                                                          */
/* -------------------------------------------------------------------------- */

function slugify(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/\.[^.]+$/, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "palette"
  );
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function downloadText(content: string, filename: string, type: string) {
  downloadBlob(new Blob([content], { type }), filename);
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export default function ImageColorPaletteGenerator() {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const imageUrlRef = useRef<string | null>(null);
  const imageDataRef = useRef<ImageData | null>(null);
  const pickCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lockedRef = useRef<PaletteColor[]>([]);
  const dragIndexRef = useRef<number | null>(null);
  const processFileRef = useRef<(file: File) => void>(() => {});
  const toastTimer = useRef<number | null>(null);
  const sortModeRef = useRef<SortMode>("dominance");

  const [fileName, setFileName] = useState("");
  const [fileMeta, setFileMeta] = useState<{
    size: number;
    width: number;
    height: number;
  } | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [palette, setPalette] = useState<PaletteColor[]>([]);
  const [colorCount, setColorCount] = useState(DEFAULT_COLORS);
  const [algorithm, setAlgorithm] = useState<Algorithm>("kmeans");
  const [sortMode, setSortMode] = useState<SortMode>("dominance");
  const [mergeThreshold, setMergeThreshold] = useState(10);
  const [filters, setFilters] = useState<Filters>({
    ignoreWhite: false,
    whiteThreshold: 96,
    ignoreBlack: false,
    blackThreshold: 6,
    minSaturation: 0,
  });
  const [format, setFormat] = useState<ColorFormat>("hex");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<DetailTab>("formats");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [dragging, setDragging] = useState(false);
  const [eyedropper, setEyedropper] = useState(false);
  const [history, setHistory] = useState<SavedPalette[]>([]);

  /* ------------------------------ helpers ------------------------------ */

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2800);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, []);

  const copyToClipboard = useCallback(
    async (text: string, message: string) => {
      try {
        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
        } else {
          const area = document.createElement("textarea");
          area.value = text;
          area.style.position = "fixed";
          area.style.opacity = "0";
          document.body.appendChild(area);
          area.select();
          document.execCommand("copy");
          area.remove();
        }
        notify(message);
      } catch {
        setError("Clipboard access was blocked by your browser.");
      }
    },
    [notify]
  );

  /* --------------------------- extraction --------------------------- */

  const runExtraction = useCallback(
    (imageData: ImageData) => {
      const { buckets, total } = collectBuckets(imageData.data, filters);

      if (!total || !buckets.length) {
        setPalette([]);
        setError(
          "No colours matched your filters. Try relaxing the filters or the merge distance."
        );
        return;
      }

      setError("");

      const locked = lockedRef.current;
      const target = Math.max(colorCount, locked.length);
      const requestSize = Math.min(buckets.length, target + locked.length);

      const extracted =
        algorithm === "kmeans"
          ? pickKMeans(buckets, requestSize)
          : pickDominant(buckets, requestSize, mergeThreshold);

      const candidates = extracted.map((bucket) =>
        makePaletteColor(bucket, total)
      );

      const seen = new Set(locked.map((color) => rgbToHex(color.r, color.g, color.b)));
      const lockedLabs = locked.map((color) => ({
        lab: rgbToLab(color.r, color.g, color.b),
      }));

      const minGap = Math.max(4, mergeThreshold * 0.75);
      const result: PaletteColor[] = locked.slice();

      const accept = (candidate: PaletteColor, enforceGap: boolean) => {
        if (result.length >= target) return;
        const hex = rgbToHex(candidate.r, candidate.g, candidate.b);
        if (seen.has(hex)) return;

        if (enforceGap) {
          const lab = rgbToLab(candidate.r, candidate.g, candidate.b);
          const tooClose = lockedLabs.some(
            (item) => deltaE(item.lab, lab) < minGap
          );
          if (tooClose) return;
        }

        seen.add(hex);
        result.push(candidate);
      };

      candidates.forEach((candidate) => accept(candidate, true));
      if (result.length < target) {
        candidates.forEach((candidate) => accept(candidate, false));
      }

      const sorted =
        sortModeRef.current === "custom"
          ? result
          : sortPalette(result, sortModeRef.current);

      setPalette(sorted);
      setSelectedId((previous) =>
        sorted.some((color) => color.id === previous) ? previous : null
      );
    },
    [algorithm, colorCount, filters, mergeThreshold]
  );

  useEffect(() => {
    lockedRef.current = palette.filter((color) => color.locked);
  }, [palette]);

  useEffect(() => {
    sortModeRef.current = sortMode;
  }, [sortMode]);

  useEffect(() => {
    if (imageDataRef.current) {
      runExtraction(imageDataRef.current);
    }
  }, [runExtraction]);

  useEffect(() => {
    if (sortMode === "custom") return;
    setPalette((previous) =>
      previous.length ? sortPalette(previous, sortMode) : previous
    );
  }, [sortMode]);

  /* ----------------------------- file load ----------------------------- */

  const processFile = (file: File) => {
    setError("");

    if (!file.type.startsWith("image/")) {
      setError("Please select a valid image file.");
      return;
    }

    if (file.size === 0) {
      setError("The selected file is empty.");
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      setError("The image exceeds the maximum file size of 25 MB.");
      return;
    }

    setLoading(true);
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();

    image.onload = () => {
      try {
        const naturalWidth = image.naturalWidth;
        const naturalHeight = image.naturalHeight;

        if (!naturalWidth || !naturalHeight) {
          throw new Error("This image has no readable dimensions.");
        }

        /* low-res sampling canvas */
        const sampleCanvas = document.createElement("canvas");
        const sampleScale = Math.min(
          1,
          MAX_SAMPLE_SIZE / Math.max(naturalWidth, naturalHeight)
        );
        sampleCanvas.width = Math.max(
          1,
          Math.round(naturalWidth * sampleScale)
        );
        sampleCanvas.height = Math.max(
          1,
          Math.round(naturalHeight * sampleScale)
        );

        const sampleContext = sampleCanvas.getContext("2d", {
          willReadFrequently: true,
        });

        if (!sampleContext) {
          throw new Error("Canvas is not available in this browser.");
        }

        sampleContext.drawImage(
          image,
          0,
          0,
          sampleCanvas.width,
          sampleCanvas.height
        );

        const imageData = sampleContext.getImageData(
          0,
          0,
          sampleCanvas.width,
          sampleCanvas.height
        );

        /* higher-res canvas for the eyedropper */
        const pickScale = Math.min(
          1,
          MAX_PICK_SIZE / Math.max(naturalWidth, naturalHeight)
        );
        const pickCanvas = document.createElement("canvas");
        pickCanvas.width = Math.max(1, Math.round(naturalWidth * pickScale));
        pickCanvas.height = Math.max(1, Math.round(naturalHeight * pickScale));
        const pickContext = pickCanvas.getContext("2d", {
          willReadFrequently: true,
        });
        if (pickContext) {
          pickContext.drawImage(
            image,
            0,
            0,
            pickCanvas.width,
            pickCanvas.height
          );
          pickCanvasRef.current = pickCanvas;
        }

        if (imageUrlRef.current) URL.revokeObjectURL(imageUrlRef.current);

        imageUrlRef.current = objectUrl;
        imageDataRef.current = imageData;

        setPreviewUrl(objectUrl);
        setFileName(file.name);
        setFileMeta({
          size: file.size,
          width: naturalWidth,
          height: naturalHeight,
        });
        setSelectedId(null);
        setEyedropper(false);
        setLoading(false);

        runExtraction(imageData);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        setLoading(false);
        setError(
          err instanceof Error
            ? err.message
            : "Unable to extract colours from this image."
        );
      }
    };

    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setLoading(false);
      setError("The browser could not open this image.");
    };

    image.src = objectUrl;
  };

  processFileRef.current = processFile;

  /* paste-to-upload */
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        if (item.kind === "file" && item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            processFileRef.current(file);
            return;
          }
        }
      }
    };

    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, []);

  /* ----------------------------- history ----------------------------- */

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) setHistory(parsed as SavedPalette[]);
    } catch {
      /* ignore corrupted storage */
    }
  }, []);

  const persistHistory = (next: SavedPalette[]) => {
    setHistory(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      /* storage may be full or blocked */
    }
  };

  /* ---------------------------- interactions ---------------------------- */

  const toggleLock = (id: string) => {
    setPalette((previous) =>
      previous.map((color) =>
        color.id === id ? { ...color, locked: !color.locked } : color
      )
    );
  };

  const removeColor = (id: string) => {
    setPalette((previous) => previous.filter((color) => color.id !== id));
    setSelectedId((previous) => (previous === id ? null : previous));
  };

  const handleReorder = (from: number, to: number) => {
    setPalette((previous) => {
      const next = previous.slice();
      const [moved] = next.splice(from, 1);
      if (!moved) return previous;
      next.splice(to, 0, moved);
      return next;
    });
    setSortMode("custom");
  };

  const addPickedColor = (rgb: RGB) => {
    const hex = rgbToHex(rgb.r, rgb.g, rgb.b);
    const existing = palette.find(
      (color) => rgbToHex(color.r, color.g, color.b) === hex
    );

    if (existing) {
      setSelectedId(existing.id);
      notify(`${hex} is already in your palette.`);
      return;
    }

    const color: PaletteColor = {
      id: nextColorId("pick"),
      r: rgb.r,
      g: rgb.g,
      b: rgb.b,
      count: 0,
      percentage: 0,
      locked: true,
    };

    setPalette((previous) => [...previous, color]);
    setSelectedId(color.id);
    notify(`${hex} added to palette.`);
  };

  const handleImageClick = (event: React.MouseEvent<HTMLImageElement>) => {
    if (!eyedropper) return;

    const image = event.currentTarget;
    const canvas = pickCanvasRef.current;
    if (!canvas) return;

    const rect = image.getBoundingClientRect();
    const naturalWidth = image.naturalWidth;
    const naturalHeight = image.naturalHeight;
    if (!naturalWidth || !naturalHeight) return;

    const scale = Math.min(
      rect.width / naturalWidth,
      rect.height / naturalHeight
    );
    const renderWidth = naturalWidth * scale;
    const renderHeight = naturalHeight * scale;
    const offsetX = (rect.width - renderWidth) / 2;
    const offsetY = (rect.height - renderHeight) / 2;

    const x = event.clientX - rect.left - offsetX;
    const y = event.clientY - rect.top - offsetY;

    if (x < 0 || y < 0 || x > renderWidth || y > renderHeight) return;

    const px = Math.min(
      canvas.width - 1,
      Math.floor((x / renderWidth) * canvas.width)
    );
    const py = Math.min(
      canvas.height - 1,
      Math.floor((y / renderHeight) * canvas.height)
    );

    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return;

    const data = context.getImageData(px, py, 1, 1).data;
    addPickedColor({ r: data[0], g: data[1], b: data[2] });
  };

  const pickFromScreen = async () => {
    const EyeDropperCtor = (window as unknown as {
      EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> };
    }).EyeDropper;

    if (!EyeDropperCtor) {
      setError("Screen colour picking is not supported in this browser.");
      return;
    }

    try {
      const dropper = new EyeDropperCtor();
      const result = await dropper.open();
      addPickedColor(hexToRgb(result.sRGBHex));
    } catch {
      /* user cancelled */
    }
  };

  const reset = () => {
    if (imageUrlRef.current) {
      URL.revokeObjectURL(imageUrlRef.current);
      imageUrlRef.current = null;
    }

    imageDataRef.current = null;
    pickCanvasRef.current = null;
    lockedRef.current = [];

    setFileName("");
    setFileMeta(null);
    setPreviewUrl("");
    setPalette([]);
    setSelectedId(null);
    setEyedropper(false);
    setError("");
    notify("Workspace cleared.");
  };

  /* ------------------------------ exports ------------------------------ */

  const handleExport = (kind: ExportKind) => {
    if (!palette.length) return;

    const hexes = palette.map((color) => rgbToHex(color.r, color.g, color.b));
    const baseName = slugify(fileName || "palette");

    if (kind === "css") {
      const body = hexes
        .map((hex, index) => `  --color-${index + 1}: ${hex};`)
        .join("\n");
      downloadText(`:root {\n${body}\n}\n`, `${baseName}.css`, "text/css");
    } else if (kind === "scss") {
      const body = hexes
        .map((hex, index) => `$color-${index + 1}: ${hex};`)
        .join("\n");
      downloadText(`${body}\n`, `${baseName}.scss`, "text/plain");
    } else if (kind === "tailwind") {
      const entries = hexes
        .map((hex, index) => `          ${index + 1}: "${hex}",`)
        .join("\n");
      const content = `/** @type {import('tailwindcss').Config} */\nmodule.exports = {\n  theme: {\n    extend: {\n      colors: {\n        palette: {\n${entries}\n        },\n      },\n    },\n  },\n};\n`;
      downloadText(content, `tailwind.${baseName}.js`, "text/javascript");
    } else if (kind === "json") {
      const content = JSON.stringify(
        {
          name: baseName,
          source: fileName || null,
          generatedAt: new Date().toISOString(),
          colorCount: palette.length,
          colors: palette.map((color) => {
            const { h, s, l } = rgbToHsl(color.r, color.g, color.b);
            const hsv = rgbToHsv(color.r, color.g, color.b);
            const cmyk = rgbToCmyk(color.r, color.g, color.b);
            return {
              hex: rgbToHex(color.r, color.g, color.b),
              rgb: { r: color.r, g: color.g, b: color.b },
              hsl: { h, s, l },
              hsv,
              cmyk,
              share: Number(color.percentage.toFixed(2)),
              locked: color.locked,
            };
          }),
        },
        null,
        2
      );
      downloadText(content, `${baseName}.json`, "application/json");
    } else if (kind === "txt") {
      downloadText(hexes.join("\n"), `${baseName}.txt`, "text/plain");
    } else if (kind === "svg") {
      const bandWidth = 160;
      const width = Math.max(320, bandWidth * palette.length);
      const height = 220;

      const shapes = palette
        .map((color, index) => {
          const hex = rgbToHex(color.r, color.g, color.b);
          const x = index * bandWidth;
          return [
            `<rect x="${x}" y="0" width="${bandWidth}" height="${
              height - 56
            }" fill="${hex}" />`,
            `<text x="${x + bandWidth / 2}" y="${
              height - 30
            }" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="14" font-weight="700" fill="#1a1614">${hex}</text>`,
            `<text x="${x + bandWidth / 2}" y="${
              height - 12
            }" text-anchor="middle" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12" fill="#8b8079">${color.percentage.toFixed(
              1
            )}%</text>`,
          ].join("");
        })
        .join("");

      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#ffffff" />${shapes}</svg>`;
      downloadText(svg, `${baseName}.svg`, "image/svg+xml");
    } else if (kind === "png") {
      const bandWidth = 180;
      const width = Math.max(360, bandWidth * palette.length);
      const bandHeight = 240;
      const height = bandHeight + 90;

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;

      const context = canvas.getContext("2d");
      if (!context) return;

      context.fillStyle = "#ffffff";
      context.fillRect(0, 0, width, height);
      context.textAlign = "center";

      palette.forEach((color, index) => {
        const x = index * bandWidth;
        const hex = rgbToHex(color.r, color.g, color.b);

        context.fillStyle = hex;
        context.fillRect(x, 0, bandWidth, bandHeight);

        context.fillStyle = readableText(color.r, color.g, color.b);
        context.font = "700 16px ui-sans-serif, system-ui, sans-serif";
        context.fillText(hex, x + bandWidth / 2, bandHeight - 26);

        context.fillStyle = "#4a423d";
        context.font = "600 14px ui-sans-serif, system-ui, sans-serif";
        context.fillText(
          `${color.percentage.toFixed(1)}%`,
          x + bandWidth / 2,
          bandHeight + 40
        );
      });

      canvas.toBlob((blob) => {
        if (blob) downloadBlob(blob, `${baseName}.png`);
      }, "image/png");
    }

    notify(`${kind.toUpperCase()} export downloaded.`);
  };

  /* ------------------------------ library ------------------------------ */

  const saveToLibrary = () => {
    if (!palette.length) return;

    const entry: SavedPalette = {
      id: `p-${Date.now()}`,
      name: fileName ? fileName.replace(/\.[^.]+$/, "") : `Palette ${history.length + 1}`,
      createdAt: new Date().toISOString(),
      colors: palette.map((color) => rgbToHex(color.r, color.g, color.b)),
    };

    persistHistory([entry, ...history].slice(0, 12));
    notify("Palette saved to your library.");
  };

  const restorePalette = (entry: SavedPalette) => {
    const colors: PaletteColor[] = entry.colors.map((hex, index) => {
      const { r, g, b } = hexToRgb(hex);
      return {
        id: nextColorId(`h${index}`),
        r,
        g,
        b,
        count: 0,
        percentage: 0,
        locked: true,
      };
    });

    setPalette(colors);
    setSortMode("custom");
    setSelectedId(null);
    notify(`Loaded "${entry.name}".`);
  };

  const removeFromLibrary = (id: string) => {
    persistHistory(history.filter((entry) => entry.id !== id));
  };

  /* ------------------------------ derived ------------------------------ */

  const selectedColor = useMemo(
    () => palette.find((color) => color.id === selectedId) ?? null,
    [palette, selectedId]
  );

  const detailRows = useMemo(() => {
    if (!selectedColor) return [];
    const { r, g, b } = selectedColor;
    const hsl = rgbToHsl(r, g, b);
    const hsv = rgbToHsv(r, g, b);
    const cmyk = rgbToCmyk(r, g, b);
    return [
      { label: "HEX", value: rgbToHex(r, g, b) },
      { label: "RGB", value: `rgb(${r}, ${g}, ${b})` },
      { label: "HSL", value: `hsl(${hsl.h}, ${hsl.s}%, ${hsl.l}%)` },
      { label: "HSV", value: `hsv(${hsv.h}, ${hsv.s}%, ${hsv.v}%)` },
      {
        label: "CMYK",
        value: `cmyk(${cmyk.c}%, ${cmyk.m}%, ${cmyk.y}%, ${cmyk.k}%)`,
      },
    ];
  }, [selectedColor]);

  const contrastInfo = useMemo(() => {
    if (!selectedColor) return null;
    const color = {
      r: selectedColor.r,
      g: selectedColor.g,
      b: selectedColor.b,
    };
    return {
      white: contrastRatio(color, { r: 255, g: 255, b: 255 }),
      black: contrastRatio(color, { r: 17, g: 17, b: 17 }),
    };
  }, [selectedColor]);

  const shades = useMemo(() => {
    if (!selectedColor) return [];
    const { h, s } = rgbToHsl(selectedColor.r, selectedColor.g, selectedColor.b);
    const steps = [96, 90, 82, 72, 62, 52, 42, 32, 22, 12];
    return steps.map((lightness) => {
      const rgb = hslToRgb(h, s, lightness);
      return { ...rgb, hex: rgbToHex(rgb.r, rgb.g, rgb.b) };
    });
  }, [selectedColor]);

  const harmonies = useMemo(() => {
    if (!selectedColor) return [];
    const { h, s, l } = rgbToHsl(
      selectedColor.r,
      selectedColor.g,
      selectedColor.b
    );

    const build = (angles: number[]) =>
      angles.map((angle) => {
        const rgb = hslToRgb((h + angle + 360) % 360, s, l);
        return { ...rgb, hex: rgbToHex(rgb.r, rgb.g, rgb.b) };
      });

    return [
      { label: "Complementary", colors: build([0, 180]) },
      { label: "Analogous", colors: build([-40, -20, 0, 20, 40]) },
      { label: "Triadic", colors: build([0, 120, 240]) },
      { label: "Split complementary", colors: build([0, 150, 210]) },
      { label: "Tetradic", colors: build([0, 90, 180, 270]) },
    ];
  }, [selectedColor]);

  const supportsEyeDropper =
    typeof window !== "undefined" && "EyeDropper" in window;

  const rangeStyle = (value: number, min: number, max: number) => {
    const percent = ((value - min) / (max - min)) * 100;
    return {
      backgroundImage: `linear-gradient(90deg, #ff5a1f 0%, #e64a14 ${percent}%, #ece6e2 ${percent}%, #ece6e2 100%)`,
    };
  };

  const metaText = fileMeta
    ? `${fileMeta.width} × ${fileMeta.height} · ${(
        fileMeta.size / 1024
      ).toFixed(0)} KB`
    : "";

  /* -------------------------------- render -------------------------------- */

  return (
    <div className="palette-studio">
      {toast && (
        <div className="toast" role="status">
          <span className="toast-dot" />
          {toast}
        </div>
      )}

      <header className="studio-hero">
        <span className="hero-pill">◈ PALETTE STUDIO</span>
        <h2>Image Color Palette Generator</h2>
        <p>
          Extract, refine and export professional colour palettes from any
          image — entirely in your browser.
        </p>
        <div className="hero-chips">
          <span>Dominant + K-Means</span>
          <span>WCAG contrast</span>
          <span>Harmony engine</span>
          <span>7 export formats</span>
        </div>
      </header>

      <section
        className={`dropzone ${dragging ? "is-dragging" : ""} ${
          previewUrl ? "is-compact" : ""
        }`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          const file = event.dataTransfer.files?.[0];
          if (file) processFile(file);
        }}
      >
        <div className="dropzone-icon">◈</div>
        <div className="dropzone-text">
          <h3>{previewUrl ? "Replace image" : "Drop your image here"}</h3>
          <p>PNG, JPG, WEBP, GIF or SVG · up to 25 MB · or press Ctrl / ⌘ + V</p>
        </div>
        <div className="dropzone-actions">
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading}
            onClick={() => inputRef.current?.click()}
          >
            {loading
              ? "Analyzing…"
              : previewUrl
              ? "Choose another"
              : "Choose image"}
          </button>
          {previewUrl && (
            <button type="button" className="btn btn-ghost" onClick={reset}>
              Clear
            </button>
          )}
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) processFile(file);
            event.target.value = "";
          }}
        />
      </section>

      {error && <div className="message error">{error}</div>}

      {previewUrl ? (
        <>
          <div className="workspace">
            <section className="card preview-card">
              <div className="card-head">
                <div>
                  <h3>Source image</h3>
                  <p className="muted">{fileName}</p>
                  {metaText && <p className="muted tiny">{metaText}</p>}
                </div>
                <div className="head-actions">
                  <button
                    type="button"
                    className={`btn btn-ghost ${eyedropper ? "is-active" : ""}`}
                    onClick={() => setEyedropper((value) => !value)}
                  >
                    {eyedropper ? "Picking…" : "Eyedropper"}
                  </button>
                  {supportsEyeDropper && (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={pickFromScreen}
                    >
                      Screen pick
                    </button>
                  )}
                </div>
              </div>

              <div className={`preview-frame ${eyedropper ? "picking" : ""}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={previewUrl}
                  alt="Uploaded image used for colour analysis"
                  onClick={handleImageClick}
                />
              </div>

              {eyedropper && (
                <p className="hint">
                  Click anywhere on the image to capture that exact colour.
                </p>
              )}
            </section>

            <section className="card settings-card">
              <div className="card-head">
                <div>
                  <span className="eyebrow">ENGINE</span>
                  <h3>Palette settings</h3>
                </div>
              </div>

              <div className="field">
                <div className="field-label">
                  <span>Colours</span>
                  <strong>{colorCount}</strong>
                </div>
                <input
                  type="range"
                  className="range"
                  min={MIN_COLORS}
                  max={MAX_COLORS}
                  value={colorCount}
                  style={rangeStyle(colorCount, MIN_COLORS, MAX_COLORS)}
                  onChange={(event) =>
                    setColorCount(Number(event.target.value))
                  }
                />
              </div>

              <div className="field">
                <div className="field-label">
                  <span>Algorithm</span>
                </div>
                <div className="segmented">
                  <button
                    type="button"
                    className={algorithm === "kmeans" ? "is-active" : ""}
                    onClick={() => setAlgorithm("kmeans")}
                  >
                    K-Means
                  </button>
                  <button
                    type="button"
                    className={algorithm === "dominant" ? "is-active" : ""}
                    onClick={() => setAlgorithm("dominant")}
                  >
                    Dominant
                  </button>
                </div>
              </div>

              <div className="field">
                <div className="field-label">
                  <span>Merge distance</span>
                  <strong>{mergeThreshold}</strong>
                </div>
                <input
                  type="range"
                  className="range"
                  min={0}
                  max={40}
                  value={mergeThreshold}
                  style={rangeStyle(mergeThreshold, 0, 40)}
                  onChange={(event) =>
                    setMergeThreshold(Number(event.target.value))
                  }
                />
                <p className="hint">
                  Higher values produce more distinct, separated colours.
                </p>
              </div>

              <div className="field">
                <div className="field-label">
                  <span>Sort order</span>
                </div>
                <select
                  className="select"
                  value={sortMode}
                  onChange={(event) =>
                    setSortMode(event.target.value as SortMode)
                  }
                >
                  <option value="dominance">Dominance</option>
                  <option value="hue">Hue</option>
                  <option value="lightness">Lightness</option>
                  <option value="custom">Custom (drag to reorder)</option>
                </select>
              </div>

              <div className="field">
                <div className="field-label">
                  <span>Filters</span>
                </div>

                <label className="switch-row">
                  <input
                    type="checkbox"
                    checked={filters.ignoreWhite}
                    onChange={(event) =>
                      setFilters((previous) => ({
                        ...previous,
                        ignoreWhite: event.target.checked,
                      }))
                    }
                  />
                  <span>Ignore near-white</span>
                </label>
                <input
                  type="range"
                  className="range"
                  min={85}
                  max={100}
                  disabled={!filters.ignoreWhite}
                  value={filters.whiteThreshold}
                  style={rangeStyle(filters.whiteThreshold, 85, 100)}
                  onChange={(event) =>
                    setFilters((previous) => ({
                      ...previous,
                      whiteThreshold: Number(event.target.value),
                    }))
                  }
                />

                <label className="switch-row">
                  <input
                    type="checkbox"
                    checked={filters.ignoreBlack}
                    onChange={(event) =>
                      setFilters((previous) => ({
                        ...previous,
                        ignoreBlack: event.target.checked,
                      }))
                    }
                  />
                  <span>Ignore near-black</span>
                </label>
                <input
                  type="range"
                  className="range"
                  min={0}
                  max={20}
                  disabled={!filters.ignoreBlack}
                  value={filters.blackThreshold}
                  style={rangeStyle(filters.blackThreshold, 0, 20)}
                  onChange={(event) =>
                    setFilters((previous) => ({
                      ...previous,
                      blackThreshold: Number(event.target.value),
                    }))
                  }
                />

                <div className="field-label">
                  <span>Minimum saturation</span>
                  <strong>{filters.minSaturation}%</strong>
                </div>
                <input
                  type="range"
                  className="range"
                  min={0}
                  max={80}
                  value={filters.minSaturation}
                  style={rangeStyle(filters.minSaturation, 0, 80)}
                  onChange={(event) =>
                    setFilters((previous) => ({
                      ...previous,
                      minSaturation: Number(event.target.value),
                    }))
                  }
                />
              </div>
            </section>
          </div>

          <section className="card palette-card">
            <div className="card-head">
              <div>
                <span className="eyebrow">EXTRACTED COLOURS</span>
                <h3>Your palette</h3>
                <p className="muted">
                  {palette.length} colours · click a swatch to inspect · drag to
                  reorder
                </p>
              </div>

              <div className="head-actions">
                <div className="segmented small">
                  {(["hex", "rgb", "hsl", "cmyk"] as ColorFormat[]).map(
                    (item) => (
                      <button
                        type="button"
                        key={item}
                        className={format === item ? "is-active" : ""}
                        onClick={() => setFormat(item)}
                      >
                        {item.toUpperCase()}
                      </button>
                    )
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn-ghost"
                  disabled={!palette.length}
                  onClick={() =>
                    copyToClipboard(
                      palette
                        .map((color) => formatColor(color, format))
                        .join("\n"),
                      "All colours copied to clipboard."
                    )
                  }
                >
                  Copy all
                </button>
              </div>
            </div>

            {palette.length ? (
              <div className="palette-grid">
                {palette.map((color, index) => {
                  const hex = rgbToHex(color.r, color.g, color.b);
                  const textColor = readableText(color.r, color.g, color.b);

                  return (
                    <div
                      key={color.id}
                      className={`swatch-card ${
                        selectedId === color.id ? "is-selected" : ""
                      }`}
                      draggable
                      onDragStart={() => {
                        dragIndexRef.current = index;
                      }}
                      onDragOver={(event) => event.preventDefault()}
                      onDrop={(event) => {
                        event.preventDefault();
                        const from = dragIndexRef.current;
                        if (from !== null && from !== index) {
                          handleReorder(from, index);
                        }
                        dragIndexRef.current = null;
                      }}
                      onClick={() => setSelectedId(color.id)}
                    >
                      <div
                        className="swatch"
                        style={{ backgroundColor: hex, color: textColor }}
                      >
                        <span className="swatch-copy">
                          {formatColor(color, format)}
                        </span>
                        {color.locked && <span className="lock-badge">●</span>}
                      </div>

                      <div className="swatch-body">
                        <div className="swatch-row">
                          <strong>{hex}</strong>
                          <span>{color.percentage.toFixed(1)}%</span>
                        </div>
                        <div className="bar">
                          <div
                            style={{
                              width: `${Math.min(100, color.percentage)}%`,
                              backgroundColor: hex,
                            }}
                          />
                        </div>
                        <div className="swatch-actions">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              copyToClipboard(
                                formatColor(color, format),
                                `${formatColor(color, format)} copied.`
                              );
                            }}
                          >
                            Copy
                          </button>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              toggleLock(color.id);
                            }}
                          >
                            {color.locked ? "Unlock" : "Lock"}
                          </button>
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              removeColor(color.id);
                            }}
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="hint">
                No colours to display. Adjust the filters or the merge distance.
              </p>
            )}
          </section>

          {selectedColor && (
            <section className="card detail-card">
              <div className="detail-head">
                <div
                  className="detail-swatch"
                  style={{
                    backgroundColor: rgbToHex(
                      selectedColor.r,
                      selectedColor.g,
                      selectedColor.b
                    ),
                  }}
                />
                <div className="detail-meta">
                  <h3>
                    {rgbToHex(selectedColor.r, selectedColor.g, selectedColor.b)}
                  </h3>
                  <p className="muted">
                    {`rgb(${selectedColor.r}, ${selectedColor.g}, ${selectedColor.b})`}
                    {selectedColor.percentage > 0
                      ? ` · ${selectedColor.percentage.toFixed(1)}% of sample`
                      : " · custom colour"}
                  </p>
                </div>
                <div className="head-actions">
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() =>
                      copyToClipboard(
                        rgbToHex(
                          selectedColor.r,
                          selectedColor.g,
                          selectedColor.b
                        ),
                        "HEX copied."
                      )
                    }
                  >
                    Copy HEX
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => setSelectedId(null)}
                  >
                    Close
                  </button>
                </div>
              </div>

              <div className="segmented wide">
                {(
                  [
                    ["formats", "Formats"],
                    ["contrast", "Contrast"],
                    ["shades", "Shades"],
                    ["harmony", "Harmony"],
                  ] as [DetailTab, string][]
                ).map(([key, label]) => (
                  <button
                    type="button"
                    key={key}
                    className={detailTab === key ? "is-active" : ""}
                    onClick={() => setDetailTab(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {detailTab === "formats" && (
                <div className="format-list">
                  {detailRows.map((row) => (
                    <button
                      type="button"
                      key={row.label}
                      className="format-row"
                      onClick={() =>
                        copyToClipboard(row.value, `${row.label} copied.`)
                      }
                    >
                      <span className="format-label">{row.label}</span>
                      <code>{row.value}</code>
                      <span className="format-copy">Copy</span>
                    </button>
                  ))}
                </div>
              )}

              {detailTab === "contrast" && contrastInfo && (
                <div className="contrast-panel">
                  {[
                    {
                      key: "white",
                      label: "White text",
                      textColor: "#FFFFFF",
                      ratio: contrastInfo.white,
                    },
                    {
                      key: "black",
                      label: "Dark text",
                      textColor: "#111111",
                      ratio: contrastInfo.black,
                    },
                  ].map((item) => (
                    <div
                      key={item.key}
                      className="contrast-sample"
                      style={{
                        backgroundColor: rgbToHex(
                          selectedColor.r,
                          selectedColor.g,
                          selectedColor.b
                        ),
                      }}
                    >
                      <span
                        className="contrast-text"
                        style={{ color: item.textColor }}
                      >
                        Aa — {item.label}
                      </span>
                      <div className="contrast-meta">
                        <strong>{item.ratio.toFixed(2)}:1</strong>
                        <div className="badges">
                          <span
                            className={
                              item.ratio >= 4.5 ? "badge pass" : "badge fail"
                            }
                          >
                            AA
                          </span>
                          <span
                            className={
                              item.ratio >= 7 ? "badge pass" : "badge fail"
                            }
                          >
                            AAA
                          </span>
                          <span
                            className={
                              item.ratio >= 3 ? "badge pass" : "badge fail"
                            }
                          >
                            AA Large
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {detailTab === "shades" && (
                <div className="shade-grid">
                  {shades.map((shade) => (
                    <button
                      type="button"
                      key={shade.hex}
                      className="shade"
                      style={{ backgroundColor: shade.hex }}
                      onClick={() => copyToClipboard(shade.hex, `${shade.hex} copied.`)}
                      title={`Copy ${shade.hex}`}
                    >
                      <span
                        style={{
                          color: readableText(shade.r, shade.g, shade.b),
                        }}
                      >
                        {shade.hex}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {detailTab === "harmony" && (
                <div className="harmony-list">
                  {harmonies.map((group) => (
                    <div key={group.label} className="harmony-row">
                      <span className="harmony-label">{group.label}</span>
                      <div className="harmony-swatches">
                        {group.colors.map((color, index) => (
                          <button
                            type="button"
                            key={`${group.label}-${index}`}
                            className="harmony-swatch"
                            style={{ backgroundColor: color.hex }}
                            title={`Copy ${color.hex}`}
                            onClick={() =>
                              copyToClipboard(color.hex, `${color.hex} copied.`)
                            }
                          />
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="card export-card">
            <div className="card-head">
              <div>
                <span className="eyebrow">EXPORT</span>
                <h3>Take your palette anywhere</h3>
                <p className="muted">
                  Ready-to-paste tokens for your design system.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!palette.length}
                onClick={saveToLibrary}
              >
                Save to library
              </button>
            </div>

            <div className="export-grid">
              {(
                [
                  ["css", "CSS", "Custom properties"],
                  ["scss", "SCSS", "Sass variables"],
                  ["tailwind", "Tailwind", "Theme config"],
                  ["json", "JSON", "Full colour data"],
                  ["svg", "SVG", "Vector palette"],
                  ["png", "PNG", "Shareable image"],
                  ["txt", "TXT", "Plain hex list"],
                ] as [ExportKind, string, string][]
              ).map(([kind, label, description]) => (
                <button
                  type="button"
                  key={kind}
                  className="export-item"
                  disabled={!palette.length}
                  onClick={() => handleExport(kind)}
                >
                  <strong>{label}</strong>
                  <span>{description}</span>
                </button>
              ))}
            </div>
          </section>
        </>
      ) : (
        <section className="card empty-state">
          <div className="empty-icon">◈</div>
          <h3>Your palette will appear here</h3>
          <p>
            Upload an image to extract its dominant colours, then fine-tune,
            check accessibility and export a production-ready palette.
          </p>
        </section>
      )}

      {history.length > 0 && (
        <section className="card history-card">
          <div className="card-head">
            <div>
              <span className="eyebrow">LIBRARY</span>
              <h3>Saved palettes</h3>
            </div>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => persistHistory([])}
            >
              Clear all
            </button>
          </div>

          <div className="history-list">
            {history.map((entry) => (
              <div key={entry.id} className="history-item">
                <div className="history-swatches">
                  {entry.colors.slice(0, 8).map((hex, index) => (
                    <span key={`${entry.id}-${index}`} style={{ backgroundColor: hex }} />
                  ))}
                </div>
                <div className="history-meta">
                  <strong>{entry.name}</strong>
                  <span>
                    {entry.colors.length} colours ·{" "}
                    {new Date(entry.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <div className="history-actions">
                  <button type="button" onClick={() => restorePalette(entry)}>
                    Load
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFromLibrary(entry.id)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="card info-card">
        <h3>How the palette is generated</h3>
        <p>
          Your image is downscaled to a small sample and every visible pixel is
          quantised into RGB buckets. The <strong>Dominant</strong> engine picks
          the most frequent buckets while keeping perceptual distance, and the{" "}
          <strong>K-Means</strong> engine clusters all sampled pixels into
          balanced colour groups.
        </p>
        <p>
          Percentages describe each colour&apos;s share of the filtered sample,
          not an exact measurement of the original file. All processing happens
          locally — nothing is uploaded.
        </p>
      </section>

      <style jsx>{`
        .palette-studio {
          --brand: #ff5a1f;
          --brand-2: #e64a14;
          --brand-soft: #fff1ea;
          --brand-softer: #fff8f4;
          --ink: #191512;
          --ink-2: #4a423d;
          --muted: #8b8079;
          --line: #ece6e2;
          --line-strong: #ded5cf;
          --surface: #ffffff;
          --surface-2: #fbf8f6;
          --radius-lg: 20px;
          --radius: 14px;
          --radius-sm: 10px;
          --shadow-sm: 0 1px 2px rgba(24, 16, 10, 0.05);
          --shadow-md: 0 18px 40px -22px rgba(24, 16, 10, 0.35);
          --shadow-brand: 0 14px 28px -14px rgba(255, 90, 31, 0.65);

          display: flex;
          flex-direction: column;
          gap: 18px;
          min-width: 0;
          color: var(--ink);
          font-size: 14px;
          line-height: 1.5;
        }

        .palette-studio * {
          box-sizing: border-box;
        }

        /* ------------------------------- toast ------------------------------- */

        .toast {
          position: fixed;
          left: 50%;
          bottom: 26px;
          z-index: 60;
          display: flex;
          align-items: center;
          gap: 9px;
          padding: 11px 18px;
          border-radius: 999px;
          background: #1c1714;
          color: #fff;
          font-size: 12.5px;
          font-weight: 600;
          box-shadow: 0 18px 40px -18px rgba(0, 0, 0, 0.6);
          transform: translateX(-50%);
          animation: toast-in 0.24s ease;
        }

        .toast-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: var(--brand);
          box-shadow: 0 0 0 4px rgba(255, 90, 31, 0.22);
        }

        @keyframes toast-in {
          from {
            opacity: 0;
            transform: translate(-50%, 10px);
          }
          to {
            opacity: 1;
            transform: translate(-50%, 0);
          }
        }

        /* -------------------------------- hero -------------------------------- */

        .studio-hero {
          position: relative;
          overflow: hidden;
          padding: 26px 24px;
          border: 1px solid var(--line);
          border-radius: var(--radius-lg);
          background: radial-gradient(
              120% 150% at 0% 0%,
              #fff4ee 0%,
              #ffffff 52%,
              #fdf8f5 100%
            );
          box-shadow: var(--shadow-sm);
        }

        .studio-hero::after {
          content: "";
          position: absolute;
          right: -70px;
          bottom: -110px;
          width: 260px;
          height: 260px;
          border-radius: 50%;
          background: radial-gradient(
            circle,
            rgba(255, 90, 31, 0.22),
            transparent 68%
          );
          pointer-events: none;
        }

        .hero-pill {
          display: inline-block;
          padding: 5px 11px;
          border-radius: 999px;
          background: linear-gradient(135deg, var(--brand), var(--brand-2));
          color: #fff;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 1.2px;
        }

        .studio-hero h2 {
          margin: 12px 0 6px;
          font-size: 24px;
          line-height: 1.2;
          letter-spacing: -0.4px;
        }

        .studio-hero p {
          max-width: 620px;
          margin: 0;
          color: var(--muted);
          font-size: 13px;
          line-height: 1.7;
        }

        .hero-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 7px;
          margin-top: 16px;
        }

        .hero-chips span {
          padding: 5px 11px;
          border: 1px solid var(--line);
          border-radius: 999px;
          background: #fff;
          color: var(--ink-2);
          font-size: 11px;
          font-weight: 600;
        }

        /* ------------------------------ dropzone ------------------------------ */

        .dropzone {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 12px;
          padding: 34px 20px;
          border: 2px dashed var(--line-strong);
          border-radius: var(--radius-lg);
          background: linear-gradient(180deg, #ffffff, var(--surface-2));
          text-align: center;
          transition: border-color 0.18s ease, background 0.18s ease,
            transform 0.18s ease;
        }

        .dropzone.is-dragging {
          border-color: var(--brand);
          background: var(--brand-softer);
          transform: scale(1.005);
        }

        .dropzone.is-compact {
          flex-direction: row;
          justify-content: space-between;
          padding: 16px 18px;
          text-align: left;
          flex-wrap: wrap;
        }

        .dropzone-icon {
          display: grid;
          place-items: center;
          width: 54px;
          height: 54px;
          border-radius: 16px;
          background: linear-gradient(135deg, var(--brand), var(--brand-2));
          color: #fff;
          font-size: 26px;
          box-shadow: var(--shadow-brand);
          flex: 0 0 auto;
        }

        .dropzone.is-compact .dropzone-icon {
          width: 42px;
          height: 42px;
          font-size: 20px;
          border-radius: 12px;
        }

        .dropzone-text h3 {
          margin: 0 0 4px;
          font-size: 17px;
        }

        .dropzone.is-compact .dropzone-text h3 {
          font-size: 15px;
        }

        .dropzone-text p {
          margin: 0;
          color: var(--muted);
          font-size: 12px;
        }

        .dropzone-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        /* ------------------------------- buttons ------------------------------ */

        .btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          padding: 9px 15px;
          border: 1px solid transparent;
          border-radius: 10px;
          font-size: 12.5px;
          font-weight: 700;
          font-family: inherit;
          cursor: pointer;
          white-space: nowrap;
          transition: background 0.16s ease, border-color 0.16s ease,
            color 0.16s ease, transform 0.16s ease, box-shadow 0.16s ease;
        }

        .btn-primary {
          background: linear-gradient(135deg, var(--brand), var(--brand-2));
          color: #fff;
          box-shadow: var(--shadow-brand);
        }

        .btn-primary:hover:not(:disabled) {
          filter: brightness(1.06);
          transform: translateY(-1px);
        }

        .btn-ghost {
          background: #fff;
          border-color: var(--line-strong);
          color: var(--ink-2);
        }

        .btn-ghost:hover:not(:disabled) {
          border-color: var(--brand);
          color: var(--brand-2);
          background: var(--brand-softer);
        }

        .btn-ghost.is-active {
          border-color: var(--brand);
          background: var(--brand-soft);
          color: var(--brand-2);
        }

        .btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
          transform: none;
          box-shadow: none;
        }

        /* -------------------------------- cards ------------------------------- */

        .card {
          min-width: 0;
          padding: 20px;
          border: 1px solid var(--line);
          border-radius: var(--radius-lg);
          background: var(--surface);
          box-shadow: var(--shadow-sm);
        }

        .card-head {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
          margin-bottom: 16px;
        }

        .card-head h3 {
          margin: 0 0 3px;
          font-size: 17px;
          letter-spacing: -0.2px;
        }

        .head-actions {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px;
        }

        .eyebrow {
          display: block;
          margin-bottom: 3px;
          color: var(--brand-2);
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 1.2px;
        }

        .muted {
          margin: 0;
          color: var(--muted);
          font-size: 12px;
          overflow-wrap: anywhere;
        }

        .tiny {
          font-size: 11px;
        }

        .hint {
          margin: 8px 0 0;
          color: var(--muted);
          font-size: 11.5px;
          line-height: 1.6;
        }

        .message {
          padding: 12px 15px;
          border-radius: var(--radius-sm);
          font-size: 12.5px;
          overflow-wrap: anywhere;
        }

        .message.error {
          background: #fff0ef;
          border: 1px solid #ffd9d5;
          color: #a12b25;
        }

        /* ------------------------------ workspace ----------------------------- */

        .workspace {
          display: grid;
          grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
          gap: 18px;
          align-items: start;
        }

        .preview-frame {
          display: flex;
          align-items: center;
          justify-content: center;
          min-height: 170px;
          max-height: 380px;
          padding: 10px;
          overflow: hidden;
          border: 1px solid var(--line);
          border-radius: var(--radius);
          background-color: #f7f4f2;
          background-image: linear-gradient(45deg, #ece7e4 25%, transparent 25%),
            linear-gradient(-45deg, #ece7e4 25%, transparent 25%),
            linear-gradient(45deg, transparent 75%, #ece7e4 75%),
            linear-gradient(-45deg, transparent 75%, #ece7e4 75%);
          background-size: 18px 18px;
          background-position: 0 0, 0 9px, 9px -9px, -9px 0;
        }

        .preview-frame img {
          display: block;
          max-width: 100%;
          max-height: 356px;
          object-fit: contain;
          border-radius: 8px;
        }

        .preview-frame.picking,
        .preview-frame.picking img {
          cursor: crosshair;
        }

        /* ------------------------------- fields ------------------------------- */

        .settings-card .field {
          margin-bottom: 16px;
        }

        .settings-card .field:last-child {
          margin-bottom: 0;
        }

        .field-label {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 7px;
          font-size: 11.5px;
          font-weight: 700;
          color: var(--ink-2);
          letter-spacing: 0.2px;
          text-transform: uppercase;
        }

        .field-label strong {
          color: var(--brand-2);
          font-size: 12px;
        }

        .range {
          -webkit-appearance: none;
          appearance: none;
          width: 100%;
          height: 18px;
          margin: 0;
          padding: 0;
          border: none;
          border-radius: 999px;
          background-color: transparent;
          background-repeat: no-repeat;
          background-position: center;
          background-size: 100% 6px;
          outline: none;
          cursor: pointer;
        }

        .range:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .range::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: #fff;
          border: 3px solid var(--brand);
          box-shadow: 0 2px 6px rgba(24, 16, 10, 0.25);
          cursor: pointer;
        }

        .range::-moz-range-thumb {
          width: 16px;
          height: 16px;
          border: 3px solid var(--brand);
          border-radius: 50%;
          background: #fff;
          cursor: pointer;
        }

        .range::-moz-range-track {
          height: 6px;
          border-radius: 999px;
          background: transparent;
        }

        .select {
          width: 100%;
          padding: 9px 12px;
          border: 1px solid var(--line-strong);
          border-radius: 10px;
          background: #fff;
          color: var(--ink);
          font-size: 12.5px;
          font-family: inherit;
          font-weight: 600;
          cursor: pointer;
          outline: none;
        }

        .select:focus {
          border-color: var(--brand);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.16);
        }

        .segmented {
          display: inline-flex;
          padding: 3px;
          border: 1px solid var(--line);
          border-radius: 11px;
          background: var(--surface-2);
          gap: 3px;
        }

        .segmented.wide {
          display: flex;
          width: 100%;
          margin-bottom: 14px;
        }

        .segmented.wide button {
          flex: 1;
        }

        .segmented button {
          padding: 7px 13px;
          border: none;
          border-radius: 8px;
          background: transparent;
          color: var(--muted);
          font-size: 12px;
          font-weight: 700;
          font-family: inherit;
          cursor: pointer;
          transition: background 0.16s ease, color 0.16s ease,
            box-shadow 0.16s ease;
        }

        .segmented button:hover {
          color: var(--brand-2);
        }

        .segmented button.is-active {
          background: #fff;
          color: var(--brand-2);
          box-shadow: 0 1px 3px rgba(24, 16, 10, 0.12);
        }

        .segmented.small button {
          padding: 6px 9px;
          font-size: 10.5px;
          letter-spacing: 0.3px;
        }

        .switch-row {
          display: flex;
          align-items: center;
          gap: 8px;
          margin: 4px 0 6px;
          color: var(--ink-2);
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
        }

        .switch-row input {
          width: 15px;
          height: 15px;
          accent-color: var(--brand);
          cursor: pointer;
        }

        /* ------------------------------- palette ------------------------------ */

        .palette-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 13px;
        }

        .swatch-card {
          min-width: 0;
          overflow: hidden;
          border: 1px solid var(--line);
          border-radius: var(--radius);
          background: #fff;
          cursor: pointer;
          transition: transform 0.18s ease, border-color 0.18s ease,
            box-shadow 0.18s ease;
        }

        .swatch-card:hover {
          border-color: var(--brand);
          transform: translateY(-2px);
          box-shadow: var(--shadow-md);
        }

        .swatch-card.is-selected {
          border-color: var(--brand);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.16);
        }

        .swatch {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          min-height: 108px;
          padding: 10px;
        }

        .swatch-copy {
          padding: 5px 11px;
          border: 1px solid currentColor;
          border-radius: 999px;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.4px;
          opacity: 0;
          transform: translateY(4px);
          transition: opacity 0.16s ease, transform 0.16s ease;
          white-space: nowrap;
        }

        .swatch-card:hover .swatch-copy {
          opacity: 1;
          transform: translateY(0);
        }

        .lock-badge {
          position: absolute;
          top: 9px;
          right: 10px;
          font-size: 9px;
          opacity: 0.75;
        }

        .swatch-body {
          padding: 11px 12px 12px;
        }

        .swatch-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
        }

        .swatch-row strong {
          font-size: 13px;
          letter-spacing: 0.2px;
        }

        .swatch-row span {
          color: var(--muted);
          font-size: 11px;
          font-weight: 600;
        }

        .bar {
          height: 5px;
          margin-top: 8px;
          overflow: hidden;
          border-radius: 999px;
          background: #f0ece9;
        }

        .bar div {
          height: 100%;
          border-radius: inherit;
          transition: width 0.3s ease;
        }

        .swatch-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 5px;
          margin-top: 10px;
        }

        .swatch-actions button {
          padding: 4px 8px;
          border: 1px solid var(--line);
          border-radius: 7px;
          background: #fff;
          color: var(--ink-2);
          font-size: 10.5px;
          font-weight: 700;
          font-family: inherit;
          cursor: pointer;
          transition: border-color 0.15s ease, color 0.15s ease,
            background 0.15s ease;
        }

        .swatch-actions button:hover {
          border-color: var(--brand);
          color: var(--brand-2);
          background: var(--brand-softer);
        }

        /* ------------------------------- detail ------------------------------- */

        .detail-head {
          display: flex;
          align-items: center;
          gap: 14px;
          flex-wrap: wrap;
          margin-bottom: 16px;
        }

        .detail-swatch {
          width: 60px;
          height: 60px;
          flex: 0 0 auto;
          border-radius: 14px;
          border: 1px solid rgba(24, 16, 10, 0.08);
          box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.4);
        }

        .detail-meta {
          flex: 1 1 180px;
          min-width: 0;
        }

        .detail-meta h3 {
          margin: 0 0 2px;
          font-size: 18px;
          letter-spacing: 0.3px;
        }

        .format-list {
          display: flex;
          flex-direction: column;
          gap: 7px;
        }

        .format-row {
          display: flex;
          align-items: center;
          gap: 12px;
          width: 100%;
          padding: 11px 13px;
          border: 1px solid var(--line);
          border-radius: var(--radius-sm);
          background: var(--surface-2);
          font-family: inherit;
          text-align: left;
          cursor: pointer;
          transition: border-color 0.15s ease, background 0.15s ease;
        }

        .format-row:hover {
          border-color: var(--brand);
          background: var(--brand-softer);
        }

        .format-label {
          flex: 0 0 52px;
          color: var(--brand-2);
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 0.8px;
        }

        .format-row code {
          flex: 1 1 auto;
          min-width: 0;
          color: var(--ink);
          font-size: 12.5px;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          overflow-wrap: anywhere;
        }

        .format-copy {
          flex: 0 0 auto;
          color: var(--muted);
          font-size: 10.5px;
          font-weight: 700;
        }

        .contrast-panel {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
        }

        .contrast-sample {
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          gap: 14px;
          min-height: 128px;
          padding: 16px;
          border-radius: var(--radius);
          border: 1px solid rgba(24, 16, 10, 0.08);
        }

        .contrast-text {
          font-size: 17px;
          font-weight: 700;
        }

        .contrast-meta strong {
          display: block;
          margin-bottom: 6px;
          font-size: 13px;
        }

        .contrast-sample .contrast-meta {
          color: inherit;
        }

        .contrast-sample .contrast-meta strong {
          color: inherit;
          filter: invert(0);
        }

        .badges {
          display: flex;
          flex-wrap: wrap;
          gap: 5px;
        }

        .badge {
          padding: 3px 7px;
          border-radius: 6px;
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 0.4px;
          color: #fff;
        }

        .badge.pass {
          background: #1c8c4b;
        }

        .badge.fail {
          background: #b7332b;
        }

        .shade-grid {
          display: grid;
          grid-template-columns: repeat(5, minmax(0, 1fr));
          gap: 8px;
        }

        .shade {
          display: flex;
          align-items: flex-end;
          justify-content: center;
          min-height: 68px;
          padding: 6px;
          border: 1px solid rgba(24, 16, 10, 0.08);
          border-radius: var(--radius-sm);
          font-family: inherit;
          cursor: pointer;
          transition: transform 0.15s ease;
        }

        .shade:hover {
          transform: translateY(-2px);
        }

        .shade span {
          font-size: 9.5px;
          font-weight: 800;
          letter-spacing: 0.3px;
        }

        .harmony-list {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .harmony-row {
          display: flex;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
        }

        .harmony-label {
          flex: 0 0 148px;
          color: var(--ink-2);
          font-size: 11.5px;
          font-weight: 700;
        }

        .harmony-swatches {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }

        .harmony-swatch {
          width: 34px;
          height: 34px;
          border: 1px solid rgba(24, 16, 10, 0.1);
          border-radius: 9px;
          cursor: pointer;
          transition: transform 0.15s ease;
        }

        .harmony-swatch:hover {
          transform: translateY(-2px) scale(1.05);
        }

        /* ------------------------------- exports ------------------------------ */

        .export-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 9px;
        }

        .export-item {
          display: flex;
          flex-direction: column;
          gap: 3px;
          padding: 13px;
          border: 1px solid var(--line);
          border-radius: var(--radius-sm);
          background: var(--surface-2);
          font-family: inherit;
          text-align: left;
          cursor: pointer;
          transition: border-color 0.16s ease, background 0.16s ease,
            transform 0.16s ease;
        }

        .export-item:hover:not(:disabled) {
          border-color: var(--brand);
          background: var(--brand-softer);
          transform: translateY(-2px);
        }

        .export-item:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .export-item strong {
          font-size: 12.5px;
          color: var(--ink);
        }

        .export-item span {
          color: var(--muted);
          font-size: 11px;
        }

        /* ------------------------------- history ------------------------------ */

        .history-list {
          display: flex;
          flex-direction: column;
          gap: 9px;
        }

        .history-item {
          display: flex;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
          padding: 11px 13px;
          border: 1px solid var(--line);
          border-radius: var(--radius-sm);
          background: var(--surface-2);
        }

        .history-swatches {
          display: flex;
          overflow: hidden;
          border-radius: 7px;
          border: 1px solid rgba(24, 16, 10, 0.08);
          flex: 0 0 auto;
        }

        .history-swatches span {
          width: 18px;
          height: 26px;
        }

        .history-meta {
          flex: 1 1 150px;
          min-width: 0;
        }

        .history-meta strong {
          display: block;
          font-size: 12.5px;
          overflow-wrap: anywhere;
        }

        .history-meta span {
          color: var(--muted);
          font-size: 11px;
        }

        .history-actions {
          display: flex;
          gap: 6px;
        }

        .history-actions button {
          padding: 5px 10px;
          border: 1px solid var(--line-strong);
          border-radius: 8px;
          background: #fff;
          color: var(--ink-2);
          font-size: 11px;
          font-weight: 700;
          font-family: inherit;
          cursor: pointer;
          transition: border-color 0.15s ease, color 0.15s ease;
        }

        .history-actions button:hover {
          border-color: var(--brand);
          color: var(--brand-2);
        }

        /* -------------------------------- misc -------------------------------- */

        .info-card h3 {
          margin: 0 0 8px;
          font-size: 15px;
        }

        .info-card p {
          margin: 0 0 8px;
          color: var(--muted);
          font-size: 12px;
          line-height: 1.8;
        }

        .info-card p:last-child {
          margin-bottom: 0;
        }

        .empty-state {
          padding: 38px 20px;
          text-align: center;
        }

        .empty-icon {
          display: grid;
          place-items: center;
          width: 58px;
          height: 58px;
          margin: 0 auto 14px;
          border-radius: 16px;
          background: var(--brand-soft);
          color: var(--brand);
          font-size: 28px;
        }

        .empty-state h3 {
          margin: 0 0 6px;
          font-size: 17px;
        }

        .empty-state p {
          max-width: 480px;
          margin: 0 auto;
          color: var(--muted);
          font-size: 12.5px;
          line-height: 1.7;
        }

        /* ------------------------------- responsive --------------------------- */

        @media (max-width: 900px) {
          .workspace {
            grid-template-columns: minmax(0, 1fr);
          }

          .export-grid {
            grid-template-columns: repeat(3, minmax(0, 1fr));
          }
        }

        @media (max-width: 700px) {
          .palette-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .contrast-panel {
            grid-template-columns: minmax(0, 1fr);
          }

          .shade-grid {
            grid-template-columns: repeat(5, minmax(0, 1fr));
          }

          .export-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .dropzone.is-compact {
            align-items: flex-start;
          }
        }

        @media (max-width: 520px) {
          .studio-hero {
            padding: 20px 17px;
          }

          .studio-hero h2 {
            font-size: 20px;
          }

          .card {
            padding: 15px;
          }

          .palette-grid {
            grid-template-columns: minmax(0, 1fr);
          }

          .format-label {
            flex-basis: 44px;
          }

          .harmony-label {
            flex-basis: 100%;
          }

          .shade-grid {
            grid-template-columns: repeat(3, minmax(0, 1fr));
          }
        }
      `}</style>
    </div>
  );
}