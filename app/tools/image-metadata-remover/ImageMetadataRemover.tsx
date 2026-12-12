"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/* ------------------------------------------------------------------ */
/*  Types & constants                                                  */
/* ------------------------------------------------------------------ */

type Fmt = "jpeg" | "png" | "webp" | "gif" | "other";
type Risk = "high" | "medium" | "low";
type Mode = "lossless" | "reencode";
type TargetFormat = "same" | "image/png" | "image/jpeg" | "image/webp";
type RenameMode = "suffix" | "random" | "original";
type ItemStatus = "analyzing" | "ready" | "processing" | "done" | "error";

interface MetaItem {
  group: string;
  label: string;
  value: string;
  risk: Risk;
}

interface MetaFlags {
  exif: boolean;
  gps: boolean;
  xmp: boolean;
  iptc: boolean;
  icc: boolean;
  comment: boolean;
  thumbnail: boolean;
  text: boolean;
  other: boolean;
  trailing: boolean;
}

interface MetaReport {
  fmt: Fmt;
  items: MetaItem[];
  flags: MetaFlags;
  orientation: number;
  gps: { lat: number; lon: number } | null;
  animated: boolean;
  frames?: number;
}

interface Item {
  id: string;
  file: File;
  url: string;
  fmt: Fmt;
  width: number;
  height: number;
  status: ItemStatus;
  report: MetaReport | null;
  outBlob: Blob | null;
  outUrl: string;
  outName: string;
  outReport: MetaReport | null;
  method: "" | "lossless" | "reencode";
  note: string;
  error: string;
  processedKey: string;
}

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const MAX_FILES = 50;

const GROUP_ORDER = [
  "Location",
  "Device",
  "Date & time",
  "Author & rights",
  "Software",
  "Camera settings",
  "Text & comments",
  "Embedded data",
];

const MAX_SIDE_OPTIONS = [
  { label: "Original size", value: 0 },
  { label: "4096 px", value: 4096 },
  { label: "3000 px", value: 3000 },
  { label: "2048 px", value: 2048 },
  { label: "1600 px", value: 1600 },
  { label: "1280 px", value: 1280 },
  { label: "1024 px", value: 1024 },
  { label: "800 px", value: 800 },
];

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

/* ------------------------------------------------------------------ */
/*  Byte helpers                                                       */
/* ------------------------------------------------------------------ */

const utf8 = new TextDecoder("utf-8");
const latin1 = new TextDecoder("latin1");

function ascii(b: Uint8Array): string {
  let s = "";
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
}

function matchAt(b: Uint8Array, off: number, text: string): boolean {
  if (off < 0 || off + text.length > b.length) return false;
  for (let i = 0; i < text.length; i++) {
    if (b[off + i] !== text.charCodeAt(i)) return false;
  }
  return true;
}

function concat(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function u32be(b: Uint8Array, o: number): number {
  return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
}

function u32le(b: Uint8Array, o: number): number {
  return ((b[o + 3] << 24) | (b[o + 2] << 16) | (b[o + 1] << 8) | b[o]) >>> 0;
}

function toBlob(data: Uint8Array, type: string): Blob {
  return new Blob([data as unknown as BlobPart], { type });
}

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function sniff(b: Uint8Array): Fmt {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpeg";
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.length > 12 && matchAt(b, 0, "RIFF") && matchAt(b, 8, "WEBP")) return "webp";
  if (b.length > 6 && matchAt(b, 0, "GIF8")) return "gif";
  return "other";
}

/* ------------------------------------------------------------------ */
/*  EXIF / TIFF parser                                                 */
/* ------------------------------------------------------------------ */

interface TiffResult {
  items: MetaItem[];
  orientation: number;
  gps: { lat: number; lon: number } | null;
  thumbnail: boolean;
}

type TagValue = string | number[];

const TYPE_SIZE: Record<number, number> = {
  1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8,
};

function parseTiff(data: Uint8Array): TiffResult {
  const res: TiffResult = { items: [], orientation: 1, gps: null, thumbnail: false };
  try {
    if (data.length < 8) return res;
    const le = data[0] === 0x49 && data[1] === 0x49;
    const be = data[0] === 0x4d && data[1] === 0x4d;
    if (!le && !be) return res;

    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const u16 = (o: number) => dv.getUint16(o, le);
    const u32 = (o: number) => dv.getUint32(o, le);
    if (u16(2) !== 42) return res;

    const readIfd = (off: number) => {
      const out: { tag: number; val: TagValue }[] = [];
      if (off < 8 || off + 2 > data.length) return { out, next: 0 };
      const count = u16(off);

      for (let i = 0; i < Math.min(count, 512); i++) {
        const e = off + 2 + i * 12;
        if (e + 12 > data.length) break;

        const tag = u16(e);
        const type = u16(e + 2);
        const cnt = u32(e + 4);
        const unit = TYPE_SIZE[type];
        if (!unit || cnt === 0) continue;

        const size = unit * cnt;
        if (size > data.length) continue;

        const vo = size <= 4 ? e + 8 : u32(e + 8);
        if (vo + size > data.length) continue;

        let val: TagValue;

        if (type === 2) {
          let s = "";
          for (let k = 0; k < cnt; k++) {
            const c = data[vo + k];
            if (c === 0) break;
            s += String.fromCharCode(c);
          }
          val = s.trim();
        } else if (type === 1 || type === 7 || type === 6) {
          val = Array.from(data.subarray(vo, vo + Math.min(cnt, 64)));
        } else {
          const arr: number[] = [];
          for (let k = 0; k < Math.min(cnt, 16); k++) {
            if (type === 3) arr.push(u16(vo + k * 2));
            else if (type === 4) arr.push(u32(vo + k * 4));
            else if (type === 8) arr.push(dv.getInt16(vo + k * 2, le));
            else if (type === 9) arr.push(dv.getInt32(vo + k * 4, le));
            else if (type === 5) {
              const den = u32(vo + k * 8 + 4);
              arr.push(den ? u32(vo + k * 8) / den : 0);
            } else if (type === 10) {
              const den = dv.getInt32(vo + k * 8 + 4, le);
              arr.push(den ? dv.getInt32(vo + k * 8, le) / den : 0);
            } else if (type === 11) arr.push(dv.getFloat32(vo + k * 4, le));
            else if (type === 12) arr.push(dv.getFloat64(vo + k * 8, le));
          }
          val = arr;
        }

        out.push({ tag, val });
      }

      const nextPos = off + 2 + count * 12;
      const next = nextPos + 4 <= data.length ? u32(nextPos) : 0;
      return { out, next };
    };

    const str = (v: TagValue) => (Array.isArray(v) ? v.join(", ") : v);
    const num = (v: TagValue) => (Array.isArray(v) ? v[0] ?? 0 : Number(v));
    const add = (group: string, label: string, value: string, risk: Risk) => {
      if (value) res.items.push({ group, label, value, risk });
    };

    const ifd0 = readIfd(u32(4));
    let exifPtr = 0;
    let gpsPtr = 0;

    for (const { tag, val } of ifd0.out) {
      switch (tag) {
        case 0x010e: add("Text & comments", "Image description", str(val), "medium"); break;
        case 0x010f: add("Device", "Camera make", str(val), "medium"); break;
        case 0x0110: add("Device", "Camera model", str(val), "medium"); break;
        case 0x0112: res.orientation = num(val) || 1; add("Camera settings", "Orientation", `Value ${num(val)}`, "low"); break;
        case 0x0131: add("Software", "Software", str(val), "low"); break;
        case 0x0132: add("Date & time", "Date modified", str(val), "medium"); break;
        case 0x013b: add("Author & rights", "Artist / author", str(val), "high"); break;
        case 0x8298: add("Author & rights", "Copyright", str(val), "medium"); break;
        case 0x8769: exifPtr = num(val); break;
        case 0x8825: gpsPtr = num(val); break;
      }
    }

    if (ifd0.next > 0) res.thumbnail = true;

    if (exifPtr) {
      const exif = readIfd(exifPtr);
      for (const { tag, val } of exif.out) {
        switch (tag) {
          case 0x829a: {
            const v = num(val);
            add("Camera settings", "Exposure time", v > 0 && v < 1 ? `1/${Math.round(1 / v)} s` : `${v} s`, "low");
            break;
          }
          case 0x829d: add("Camera settings", "Aperture", `f/${num(val).toFixed(1)}`, "low"); break;
          case 0x8827: add("Camera settings", "ISO", String(num(val)), "low"); break;
          case 0x9003: add("Date & time", "Date taken", str(val), "medium"); break;
          case 0x9004: add("Date & time", "Date digitized", str(val), "medium"); break;
          case 0x920a: add("Camera settings", "Focal length", `${num(val).toFixed(1)} mm`, "low"); break;
          case 0x9286: {
            if (Array.isArray(val) && val.length > 8) {
              const text = ascii(Uint8Array.from(val.slice(8))).replace(/\0/g, "").trim();
              add("Text & comments", "User comment", text, "medium");
            }
            break;
          }
          case 0xa420: add("Device", "Image unique ID", str(val), "high"); break;
          case 0xa430: add("Author & rights", "Camera owner name", str(val), "high"); break;
          case 0xa431: add("Device", "Camera serial number", str(val), "high"); break;
          case 0xa433: add("Device", "Lens make", str(val), "low"); break;
          case 0xa434: add("Device", "Lens model", str(val), "medium"); break;
          case 0xa435: add("Device", "Lens serial number", str(val), "high"); break;
        }
      }
    }

    if (gpsPtr) {
      const g = readIfd(gpsPtr);
      const map = new Map<number, TagValue>();
      for (const { tag, val } of g.out) map.set(tag, val);

      const toDeg = (v: TagValue | undefined) =>
        Array.isArray(v) && v.length >= 3 ? v[0] + v[1] / 60 + v[2] / 3600 : Array.isArray(v) && v.length ? v[0] : NaN;

      let lat = toDeg(map.get(2));
      let lon = toDeg(map.get(4));
      const latRef = String(map.get(1) ?? "N");
      const lonRef = String(map.get(3) ?? "E");

      if (Number.isFinite(lat) && Number.isFinite(lon)) {
        if (latRef.toUpperCase().startsWith("S")) lat = -lat;
        if (lonRef.toUpperCase().startsWith("W")) lon = -lon;
        res.gps = { lat, lon };
        add("Location", "GPS coordinates", `${lat.toFixed(6)}, ${lon.toFixed(6)}`, "high");
      } else if (g.out.length) {
        add("Location", "GPS block", "Present but coordinates unreadable", "high");
      }

      const alt = map.get(6);
      if (Array.isArray(alt) && alt.length) {
        const ref = map.get(5);
        const below = Array.isArray(ref) && ref[0] === 1;
        add("Location", "GPS altitude", `${below ? "-" : ""}${alt[0].toFixed(1)} m`, "medium");
      }

      const stamp = map.get(0x1d);
      if (typeof stamp === "string" && stamp) add("Location", "GPS date", stamp, "medium");
    }
  } catch {
    /* corrupted EXIF – return whatever was parsed */
  }
  return res;
}

function buildMinimalTiff(orientation: number): Uint8Array {
  // Big-endian TIFF with a single Orientation tag.
  return Uint8Array.from([
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08,
    0x00, 0x01,
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01,
    (orientation >> 8) & 0xff, orientation & 0xff, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
  ]);
}

/* ------------------------------------------------------------------ */
/*  JPEG                                                               */
/* ------------------------------------------------------------------ */

interface JSeg {
  marker: number;
  start: number;
  end: number;
  scan?: boolean;
}

function walkJpeg(b: Uint8Array): { segs: JSeg[]; end: number } {
  const segs: JSeg[] = [];
  const n = b.length;
  let i = 2;
  let end = n;

  while (i < n - 1) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    while (i < n - 1 && b[i + 1] === 0xff) i++;
    const m = b[i + 1];

    if (m === 0xd9) {
      segs.push({ marker: m, start: i, end: i + 2 });
      end = i + 2;
      break;
    }

    if (m === 0x00 || m === 0x01 || (m >= 0xd0 && m <= 0xd8)) {
      segs.push({ marker: m, start: i, end: i + 2 });
      i += 2;
      continue;
    }

    if (i + 4 > n) break;
    const len = (b[i + 2] << 8) | b[i + 3];
    const e = Math.min(n, i + 2 + len);
    segs.push({ marker: m, start: i, end: e });
    i = e;

    if (m === 0xda) {
      let j = e;
      while (j < n - 1) {
        if (b[j] === 0xff) {
          const nm = b[j + 1];
          if (nm === 0x00 || (nm >= 0xd0 && nm <= 0xd7)) {
            j += 2;
            continue;
          }
          if (nm === 0xff) {
            j += 1;
            continue;
          }
          break;
        }
        j++;
      }
      if (j >= n - 1) j = n;
      segs.push({ marker: -1, start: e, end: j, scan: true });
      i = j;
    }
  }

  return { segs, end };
}

function keepJpegSegment(
  b: Uint8Array,
  s: JSeg,
  opts: { keepIcc: boolean }
): boolean {
  if (s.scan) return true;
  const m = s.marker;
  const d = s.start + 4;

  if (m === 0xfe) return false; // comment
  if (m === 0xe0) return matchAt(b, d, "JFIF\0");
  if (m === 0xee) return matchAt(b, d, "Adobe");
  if (m === 0xe2) return opts.keepIcc && matchAt(b, d, "ICC_PROFILE\0");
  if (m >= 0xe1 && m <= 0xef) return false;
  return true;
}

function stripJpeg(
  b: Uint8Array,
  opts: { keepIcc: boolean; keepOrientation: boolean },
  orientation: number
): Uint8Array {
  const { segs } = walkJpeg(b);
  const parts: Uint8Array[] = [b.subarray(0, 2)];

  let exifSeg: Uint8Array | null = null;
  if (opts.keepOrientation && orientation > 1) {
    const tiff = buildMinimalTiff(orientation);
    const len = 2 + 6 + tiff.length;
    exifSeg = concat([
      Uint8Array.from([0xff, 0xe1, (len >> 8) & 0xff, len & 0xff, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00]),
      tiff,
    ]);
  }

  let inserted = false;
  for (const s of segs) {
    if (!keepJpegSegment(b, s, opts)) continue;
    if (exifSeg && !inserted && s.marker !== 0xe0) {
      parts.push(exifSeg);
      inserted = true;
    }
    parts.push(b.subarray(s.start, s.end));
  }

  return concat(parts);
}

function analyzeJpeg(b: Uint8Array, rep: MetaReport, helpers: Helpers) {
  const { segs, end } = walkJpeg(b);

  for (const s of segs) {
    if (s.scan) continue;
    const d = s.start + 4;

    if (s.marker === 0xe1 && matchAt(b, d, "Exif\0\0")) {
      helpers.addTiff(b.subarray(s.start + 10, s.end));
    } else if (s.marker === 0xe1 && matchAt(b, d, "http://ns.adobe.com/xap/1.0/\0")) {
      helpers.addXmp(b.subarray(d + 29, s.end));
    } else if (s.marker === 0xe1 && matchAt(b, d, "http://ns.adobe.com/xmp/extension/")) {
      rep.flags.xmp = true;
      helpers.add("Embedded data", "Extended XMP", `${fmtBytes(s.end - d)} of extra XMP data`, "medium");
    } else if (s.marker === 0xed) {
      rep.flags.iptc = true;
      helpers.add("Embedded data", "IPTC / Photoshop block", `${fmtBytes(s.end - d)} (captions, keywords, author, location)`, "medium");
    } else if (s.marker === 0xe2 && matchAt(b, d, "ICC_PROFILE\0")) {
      rep.flags.icc = true;
      helpers.add("Embedded data", "Color profile (ICC)", `${fmtBytes(s.end - d)} – describes colors only`, "low");
    } else if (s.marker === 0xfe) {
      rep.flags.comment = true;
      const text = latin1.decode(b.subarray(d, s.end)).replace(/\0/g, "").trim();
      helpers.add("Text & comments", "JPEG comment", text.slice(0, 160) || "(empty)", "medium");
    } else if (s.marker === 0xeb) {
      rep.flags.other = true;
      helpers.add("Embedded data", "Content credentials (JUMBF / C2PA)", `${fmtBytes(s.end - d)}`, "medium");
    } else if (s.marker === 0xe0 && matchAt(b, d, "JFXX")) {
      rep.flags.thumbnail = true;
      helpers.add("Embedded data", "JFIF thumbnail", "Extra preview image inside the file", "medium");
    } else if (s.marker >= 0xe1 && s.marker <= 0xef && s.marker !== 0xee && !matchAt(b, d, "Adobe")) {
      if (s.marker === 0xe0) continue;
      rep.flags.other = true;
      helpers.add(
        "Embedded data",
        `Application data (APP${s.marker - 0xe0})`,
        `${fmtBytes(s.end - d)} of vendor-specific data`,
        "low"
      );
    }
  }

  if (end < b.length) {
    rep.flags.trailing = true;
    helpers.add(
      "Embedded data",
      "Data appended after image",
      `${fmtBytes(b.length - end)} hidden after the image end (motion photos, extra previews)`,
      "medium"
    );
  }
}

/* ------------------------------------------------------------------ */
/*  PNG                                                                */
/* ------------------------------------------------------------------ */

interface PChunk {
  type: string;
  start: number;
  end: number;
  ds: number;
  de: number;
}

function walkPng(b: Uint8Array): PChunk[] {
  const chunks: PChunk[] = [];
  let p = 8;
  while (p + 12 <= b.length) {
    const len = u32be(b, p);
    const type = ascii(b.subarray(p + 4, p + 8));
    const end = p + 12 + len;
    if (end > b.length) break;
    chunks.push({ type, start: p, end, ds: p + 8, de: p + 8 + len });
    p = end;
    if (type === "IEND") break;
  }
  return chunks;
}

const PNG_KEEP = new Set([
  "IHDR", "PLTE", "IDAT", "IEND", "tRNS", "gAMA", "cHRM", "sRGB", "sBIT",
  "cICP", "bKGD", "hIST", "pHYs", "sPLT", "acTL", "fcTL", "fdAT",
]);

function stripPng(
  b: Uint8Array,
  opts: { keepIcc: boolean; keepOrientation: boolean },
  orientation: number
): Uint8Array {
  const chunks = walkPng(b);
  const parts: Uint8Array[] = [b.subarray(0, 8)];

  let exifChunk: Uint8Array | null = null;
  if (opts.keepOrientation && orientation > 1) {
    const tiff = buildMinimalTiff(orientation);
    const body = concat([Uint8Array.from([0x65, 0x58, 0x49, 0x66]), tiff]); // "eXIf" + data
    const crc = crc32(body);
    exifChunk = concat([
      Uint8Array.from([0, 0, 0, tiff.length]),
      body,
      Uint8Array.from([(crc >>> 24) & 0xff, (crc >>> 16) & 0xff, (crc >>> 8) & 0xff, crc & 0xff]),
    ]);
  }

  for (const c of chunks) {
    const keep = PNG_KEEP.has(c.type) || (c.type === "iCCP" && opts.keepIcc);
    if (!keep) continue;
    parts.push(b.subarray(c.start, c.end));
    if (c.type === "IHDR" && exifChunk) parts.push(exifChunk);
  }

  return concat(parts);
}

function analyzePng(b: Uint8Array, rep: MetaReport, helpers: Helpers) {
  const chunks = walkPng(b);

  for (const c of chunks) {
    const d = b.subarray(c.ds, c.de);

    if (c.type === "acTL") rep.animated = true;
    else if (c.type === "eXIf") helpers.addTiff(d);
    else if (c.type === "tIME") {
      helpers.add("Date & time", "Last modified (tIME)", "Timestamp stored in file", "medium");
    } else if (c.type === "iCCP") {
      rep.flags.icc = true;
      helpers.add("Embedded data", "Color profile (ICC)", `${fmtBytes(d.length)} – describes colors only`, "low");
    } else if (c.type === "tEXt" || c.type === "iTXt" || c.type === "zTXt") {
      const z = d.indexOf(0);
      if (z < 1) continue;
      const keyword = latin1.decode(d.subarray(0, z));
      let text = "";

      if (c.type === "tEXt") {
        text = latin1.decode(d.subarray(z + 1));
      } else if (c.type === "zTXt") {
        text = "(compressed text)";
      } else {
        const compressed = d[z + 1] === 1;
        let q = d.indexOf(0, z + 3);
        if (q >= 0) q = d.indexOf(0, q + 1);
        text = compressed || q < 0 ? "(compressed text)" : utf8.decode(d.subarray(q + 1));
      }

      if (keyword === "XML:com.adobe.xmp") {
        helpers.addXmp(d.subarray(Math.max(0, z + 1)));
      } else {
        rep.flags.text = true;
        helpers.add(
          "Text & comments",
          keyword,
          text.replace(/\s+/g, " ").trim().slice(0, 160) || "(empty)",
          /^(software)$/i.test(keyword) ? "low" : "medium"
        );
      }
    } else if (!PNG_KEEP.has(c.type) && c.type !== "IEND") {
      rep.flags.other = true;
      helpers.add("Embedded data", `Private chunk (${c.type})`, `${fmtBytes(d.length)} of extra data`, "low");
    }
  }

  const last = chunks[chunks.length - 1];
  if (last && last.type === "IEND" && last.end < b.length) {
    rep.flags.trailing = true;
    helpers.add("Embedded data", "Data appended after image", `${fmtBytes(b.length - last.end)} hidden after the image end`, "medium");
  }
}

/* ------------------------------------------------------------------ */
/*  WebP                                                               */
/* ------------------------------------------------------------------ */

interface WChunk {
  type: string;
  start: number;
  end: number;
  ds: number;
  de: number;
}

function walkWebp(b: Uint8Array): WChunk[] {
  const chunks: WChunk[] = [];
  let p = 12;
  while (p + 8 <= b.length) {
    const type = ascii(b.subarray(p, p + 4));
    const size = u32le(b, p + 4);
    const ds = p + 8;
    const de = ds + size;
    if (de > b.length) break;
    const end = Math.min(b.length, de + (size & 1));
    chunks.push({ type, start: p, end, ds, de });
    p = end;
  }
  return chunks;
}

function stripWebp(
  b: Uint8Array,
  opts: { keepIcc: boolean; keepOrientation: boolean },
  orientation: number
): Uint8Array {
  const chunks = walkWebp(b);
  const KEEP = new Set(["VP8X", "VP8 ", "VP8L", "ALPH", "ANIM", "ANMF"]);
  const parts: Uint8Array[] = [];
  const addExif = opts.keepOrientation && orientation > 1;

  for (const c of chunks) {
    const keep = KEEP.has(c.type) || (c.type === "ICCP" && opts.keepIcc);
    if (!keep) continue;

    if (c.type === "VP8X") {
      const copy = b.slice(c.start, c.end);
      let flags = copy[8];
      flags &= ~0x08; // EXIF
      flags &= ~0x04; // XMP
      if (!opts.keepIcc) flags &= ~0x20;
      if (addExif) flags |= 0x08;
      copy[8] = flags;
      parts.push(copy);
    } else {
      parts.push(b.subarray(c.start, c.end));
    }
  }

  if (addExif) {
    const tiff = buildMinimalTiff(orientation);
    const header = new Uint8Array(8);
    header.set([0x45, 0x58, 0x49, 0x46]); // "EXIF"
    header[4] = tiff.length & 0xff;
    header[5] = (tiff.length >> 8) & 0xff;
    parts.push(header, tiff);
  }

  const body = concat(parts);
  const out = new Uint8Array(12 + body.length);
  out.set(b.subarray(0, 12));
  out.set(body, 12);
  const riffSize = out.length - 8;
  out[4] = riffSize & 0xff;
  out[5] = (riffSize >> 8) & 0xff;
  out[6] = (riffSize >> 16) & 0xff;
  out[7] = (riffSize >>> 24) & 0xff;
  return out;
}

function analyzeWebp(b: Uint8Array, rep: MetaReport, helpers: Helpers) {
  const chunks = walkWebp(b);
  for (const c of chunks) {
    const d = b.subarray(c.ds, c.de);
    if (c.type === "VP8X" && d.length > 0 && (d[0] & 0x02)) rep.animated = true;
    else if (c.type === "ANMF") rep.animated = true;
    else if (c.type === "EXIF") {
      helpers.addTiff(matchAt(d, 0, "Exif\0\0") ? d.subarray(6) : d);
    } else if (c.type === "XMP ") {
      helpers.addXmp(d);
    } else if (c.type === "ICCP") {
      rep.flags.icc = true;
      helpers.add("Embedded data", "Color profile (ICC)", `${fmtBytes(d.length)} – describes colors only`, "low");
    }
  }
}

/* ------------------------------------------------------------------ */
/*  GIF                                                                */
/* ------------------------------------------------------------------ */

interface GBlock {
  kind: "header" | "gce" | "comment" | "app" | "text" | "ext" | "image" | "trailer";
  start: number;
  end: number;
  sub: number;
  appId: string;
}

function walkGif(b: Uint8Array): GBlock[] {
  const blocks: GBlock[] = [];
  if (b.length < 13) return blocks;

  let p = 13;
  const f = b[10];
  if (f & 0x80) p += 3 * (1 << ((f & 7) + 1));
  blocks.push({ kind: "header", start: 0, end: Math.min(p, b.length), sub: 0, appId: "" });

  while (p < b.length) {
    const t = b[p];

    if (t === 0x3b) {
      blocks.push({ kind: "trailer", start: p, end: p + 1, sub: p, appId: "" });
      break;
    }

    if (t === 0x21) {
      const label = b[p + 1];
      const start = p;
      p += 2;
      const sub = p;
      while (p < b.length && b[p] !== 0) p += b[p] + 1;
      p += 1;
      const appId = label === 0xff ? ascii(b.subarray(sub + 1, sub + 12)) : "";
      const kind: GBlock["kind"] =
        label === 0xf9 ? "gce" : label === 0xfe ? "comment" : label === 0xff ? "app" : label === 0x01 ? "text" : "ext";
      blocks.push({ kind, start, end: Math.min(p, b.length), sub, appId });
      continue;
    }

    if (t === 0x2c) {
      const start = p;
      const lf = b[p + 9];
      p += 10;
      if (lf & 0x80) p += 3 * (1 << ((lf & 7) + 1));
      p += 1;
      while (p < b.length && b[p] !== 0) p += b[p] + 1;
      p += 1;
      blocks.push({ kind: "image", start, end: Math.min(p, b.length), sub: start, appId: "" });
      continue;
    }

    break;
  }

  return blocks;
}

function stripGif(b: Uint8Array): Uint8Array {
  const blocks = walkGif(b);
  const parts: Uint8Array[] = [];
  let hasTrailer = false;

  for (const blk of blocks) {
    const keep =
      blk.kind === "header" ||
      blk.kind === "gce" ||
      blk.kind === "image" ||
      blk.kind === "trailer" ||
      (blk.kind === "app" && (blk.appId.startsWith("NETSCAPE2.0") || blk.appId.startsWith("ANIMEXTS1.0")));
    if (!keep) continue;
    if (blk.kind === "trailer") hasTrailer = true;
    parts.push(b.subarray(blk.start, blk.end));
  }

  if (!hasTrailer) parts.push(Uint8Array.from([0x3b]));
  return concat(parts);
}

function analyzeGif(b: Uint8Array, rep: MetaReport, helpers: Helpers) {
  const blocks = walkGif(b);
  let frames = 0;

  for (const blk of blocks) {
    if (blk.kind === "image") frames++;
    else if (blk.kind === "comment") {
      rep.flags.comment = true;
      let text = "";
      let p = blk.sub;
      while (p < blk.end && b[p] !== 0) {
        text += latin1.decode(b.subarray(p + 1, p + 1 + b[p]));
        p += b[p] + 1;
      }
      helpers.add("Text & comments", "GIF comment", text.trim().slice(0, 160) || "(empty)", "medium");
    } else if (blk.kind === "app") {
      if (blk.appId.startsWith("XMP Data")) helpers.addXmp(b.subarray(blk.sub + 14, blk.end));
      else if (!blk.appId.startsWith("NETSCAPE") && !blk.appId.startsWith("ANIMEXTS")) {
        rep.flags.other = true;
        helpers.add("Embedded data", `Application data (${blk.appId.trim() || "unknown"})`, `${fmtBytes(blk.end - blk.start)}`, "low");
      }
    } else if (blk.kind === "text") {
      rep.flags.other = true;
      helpers.add("Embedded data", "Plain text extension", `${fmtBytes(blk.end - blk.start)}`, "low");
    }
  }

  rep.frames = frames;
  if (frames > 1) rep.animated = true;

  const last = blocks[blocks.length - 1];
  if (last && last.kind === "trailer" && last.end < b.length) {
    rep.flags.trailing = true;
    helpers.add("Embedded data", "Data appended after image", `${fmtBytes(b.length - last.end)} hidden after the image end`, "medium");
  }
}

/* ------------------------------------------------------------------ */
/*  Unified analyze / strip                                            */
/* ------------------------------------------------------------------ */

interface Helpers {
  add: (group: string, label: string, value: string, risk: Risk) => void;
  addTiff: (data: Uint8Array) => void;
  addXmp: (data: Uint8Array) => void;
}

function analyze(b: Uint8Array, fmt: Fmt): MetaReport {
  const rep: MetaReport = {
    fmt,
    items: [],
    flags: {
      exif: false, gps: false, xmp: false, iptc: false, icc: false,
      comment: false, thumbnail: false, text: false, other: false, trailing: false,
    },
    orientation: 1,
    gps: null,
    animated: false,
  };

  const helpers: Helpers = {
    add: (group, label, value, risk) => {
      if (value !== "") rep.items.push({ group, label, value, risk });
    },
    addTiff: (data) => {
      const r = parseTiff(data);
      rep.flags.exif = true;
      rep.items.push(...r.items);
      rep.orientation = r.orientation;
      if (r.gps) {
        rep.gps = r.gps;
        rep.flags.gps = true;
      }
      if (r.thumbnail) {
        rep.flags.thumbnail = true;
        rep.items.push({
          group: "Embedded data",
          label: "Embedded thumbnail",
          value: "A preview image stored inside EXIF – it can reveal the uncropped original",
          risk: "medium",
        });
      }
      if (!r.items.length) {
        rep.items.push({ group: "Embedded data", label: "EXIF block", value: "Present, but no readable tags", risk: "low" });
      }
    },
    addXmp: (data) => {
      rep.flags.xmp = true;
      const text = utf8.decode(data.subarray(0, Math.min(data.length, 200000)));
      rep.items.push({
        group: "Embedded data",
        label: "XMP packet",
        value: `${fmtBytes(data.length)} of editing history / author data`,
        risk: "medium",
      });
      const tool = /CreatorTool(?:>|=")([^<"]+)/.exec(text);
      if (tool) rep.items.push({ group: "Software", label: "XMP creator tool", value: tool[1].trim(), risk: "low" });
      if (/GPSLatitude/i.test(text)) {
        rep.flags.gps = true;
        rep.items.push({ group: "Location", label: "XMP location data", value: "GPS fields found inside XMP", risk: "high" });
      }
    },
  };

  try {
    if (fmt === "jpeg") analyzeJpeg(b, rep, helpers);
    else if (fmt === "png") analyzePng(b, rep, helpers);
    else if (fmt === "webp") analyzeWebp(b, rep, helpers);
    else if (fmt === "gif") analyzeGif(b, rep, helpers);
  } catch {
    /* ignore parse errors on malformed files */
  }

  return rep;
}

function stripLossless(
  b: Uint8Array,
  fmt: Fmt,
  opts: { keepIcc: boolean; keepOrientation: boolean },
  orientation: number
): { data: Uint8Array; mime: string } {
  if (fmt === "jpeg") return { data: stripJpeg(b, opts, orientation), mime: "image/jpeg" };
  if (fmt === "png") return { data: stripPng(b, opts, orientation), mime: "image/png" };
  if (fmt === "webp") return { data: stripWebp(b, opts, orientation), mime: "image/webp" };
  if (fmt === "gif") return { data: stripGif(b), mime: "image/gif" };
  throw new Error("Lossless mode does not support this format.");
}

const privacyCount = (r: MetaReport | null) =>
  r ? r.items.filter((i) => i.risk !== "low").length : 0;

/* ------------------------------------------------------------------ */
/*  Canvas re-encode                                                   */
/* ------------------------------------------------------------------ */

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () =>
      reject(new Error("Your browser could not decode this image. Try a JPG, PNG, WebP or GIF."));
    img.src = url;
  });
}

async function reencode(
  url: string,
  target: Exclude<TargetFormat, "same">,
  quality: number,
  maxSide: number,
  background: string
): Promise<Blob> {
  const img = await loadImage(url);
  let w = img.naturalWidth;
  let h = img.naturalHeight;
  if (!w || !h) throw new Error("The image has invalid dimensions.");

  if (maxSide > 0 && Math.max(w, h) > maxSide) {
    const scale = maxSide / Math.max(w, h);
    w = Math.max(1, Math.round(w * scale));
    h = Math.max(1, Math.round(h * scale));
  }

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is not supported by this browser.");

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  if (target === "image/jpeg") {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
  }

  ctx.drawImage(img, 0, 0, w, h);

  const q = Math.min(1, Math.max(0.1, quality / 100));
  const blob = await new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob(
        (r) => (r ? resolve(r) : reject(new Error("Could not create the cleaned image."))),
        target,
        target === "image/png" ? undefined : q
      );
    } catch {
      reject(new Error("Could not create the cleaned image."));
    }
  });

  if (blob.type !== target) {
    throw new Error("This output format is not supported by your browser. Choose PNG or JPG.");
  }
  return blob;
}

function randomName(): string {
  const arr = new Uint8Array(5);
  crypto.getRandomValues(arr);
  return `img-${Array.from(arr, (x) => x.toString(16).padStart(2, "0")).join("")}`;
}

function download(url: string, name: string) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  let i = 2;
  while (used.has(`${base}-${i}${ext}`)) i++;
  const result = `${base}-${i}${ext}`;
  used.add(result);
  return result;
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function ImageMetadataRemover() {
  const inputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef<Item[]>([]);
  const addFilesRef = useRef<(files: File[]) => void>(() => {});

  const [items, setItems] = useState<Item[]>([]);
  const [activeId, setActiveId] = useState("");
  const [tab, setTab] = useState<"metadata" | "preview">("metadata");
  const [dragging, setDragging] = useState(false);

  const [mode, setMode] = useState<Mode>("lossless");
  const [keepIcc, setKeepIcc] = useState(true);
  const [keepOrientation, setKeepOrientation] = useState(true);
  const [targetFormat, setTargetFormat] = useState<TargetFormat>("same");
  const [quality, setQuality] = useState(92);
  const [maxSide, setMaxSide] = useState(0);
  const [background, setBackground] = useState("#ffffff");
  const [renameMode, setRenameMode] = useState<RenameMode>("suffix");
  const [suffix, setSuffix] = useState("-clean");

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [zipping, setZipping] = useState(false);
  const [notice, setNotice] = useState<{ type: "error" | "success" | "info"; text: string } | null>(null);

  const settingsKey = useMemo(
    () =>
      JSON.stringify(
        mode === "lossless"
          ? { mode, keepIcc, keepOrientation, renameMode, suffix }
          : { mode, targetFormat, quality, maxSide, background, renameMode, suffix }
      ),
    [mode, keepIcc, keepOrientation, targetFormat, quality, maxSide, background, renameMode, suffix]
  );

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    return () => {
      for (const it of itemsRef.current) {
        if (it.url) URL.revokeObjectURL(it.url);
        if (it.outUrl) URL.revokeObjectURL(it.outUrl);
      }
    };
  }, []);

  const patch = useCallback((id: string, changes: Partial<Item>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...changes } : it)));
  }, []);

  /* ---------- adding files ---------- */

  const analyzeItem = useCallback(
    async (item: Item) => {
      try {
        const bytes = new Uint8Array(await item.file.arrayBuffer());
        const fmt = sniff(bytes);
        const report = analyze(bytes, fmt);

        let width = 0;
        let height = 0;
        try {
          const img = await loadImage(item.url);
          width = img.naturalWidth;
          height = img.naturalHeight;
        } catch {
          /* preview may fail for formats the browser cannot decode */
        }

        patch(item.id, { fmt, report, width, height, status: "ready" });
      } catch {
        patch(item.id, { status: "error", error: "Could not read this file." });
      }
    },
    [patch]
  );

  const addFiles = useCallback(
    (files: File[]) => {
      setNotice(null);
      const valid: File[] = [];
      const problems: string[] = [];
      const room = MAX_FILES - itemsRef.current.length;

      for (const f of files) {
        const looksImage = f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name);
        if (!looksImage) {
          problems.push(`${f.name} is not an image.`);
        } else if (f.size > MAX_FILE_SIZE) {
          problems.push(`${f.name} is larger than 50 MB.`);
        } else if (valid.length >= room) {
          problems.push(`Only ${MAX_FILES} images can be added at once.`);
          break;
        } else {
          valid.push(f);
        }
      }

      if (problems.length) {
        setNotice({ type: "error", text: Array.from(new Set(problems)).slice(0, 3).join(" ") });
      }
      if (!valid.length) return;

      const created: Item[] = valid.map((file) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        url: URL.createObjectURL(file),
        fmt: "other",
        width: 0,
        height: 0,
        status: "analyzing",
        report: null,
        outBlob: null,
        outUrl: "",
        outName: "",
        outReport: null,
        method: "",
        note: "",
        error: "",
        processedKey: "",
      }));

      setItems((prev) => [...prev, ...created]);
      setActiveId((cur) => cur || created[0].id);
      created.forEach((it) => void analyzeItem(it));
    },
    [analyzeItem]
  );

  useEffect(() => {
    addFilesRef.current = addFiles;
  }, [addFiles]);

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.files ?? []).filter((f) => f.type.startsWith("image/"));
      if (files.length) {
        e.preventDefault();
        addFilesRef.current(files);
      }
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    addFiles(Array.from(e.target.files ?? []));
    e.target.value = "";
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    addFiles(Array.from(e.dataTransfer.files ?? []));
  };

  /* ---------- remove / reset ---------- */

  const removeItem = (id: string) => {
    const target = itemsRef.current.find((i) => i.id === id);
    if (target) {
      URL.revokeObjectURL(target.url);
      if (target.outUrl) URL.revokeObjectURL(target.outUrl);
    }
    const rest = itemsRef.current.filter((i) => i.id !== id);
    setItems(rest);
    if (activeId === id) setActiveId(rest[0]?.id ?? "");
  };

  const clearAll = () => {
    for (const it of itemsRef.current) {
      URL.revokeObjectURL(it.url);
      if (it.outUrl) URL.revokeObjectURL(it.outUrl);
    }
    setItems([]);
    setActiveId("");
    setNotice(null);
    setProgress({ done: 0, total: 0 });
  };

  /* ---------- processing ---------- */

  const processOne = async (item: Item) => {
    patch(item.id, { status: "processing", error: "", note: "" });

    try {
      const bytes = new Uint8Array(await item.file.arrayBuffer());
      const fmt = sniff(bytes);
      const before = analyze(bytes, fmt);
      const canLossless = fmt === "jpeg" || fmt === "png" || fmt === "webp" || fmt === "gif";

      let outBytes: Uint8Array;
      let mime: string;
      let method: "lossless" | "reencode";
      let outBlob: Blob;
      let note = "";

      if (mode === "lossless" && canLossless) {
        const res = stripLossless(bytes, fmt, { keepIcc, keepOrientation }, before.orientation);
        if (!res.data.length) throw new Error("Could not rebuild this file.");
        outBytes = res.data;
        mime = res.mime;
        method = "lossless";
        outBlob = toBlob(outBytes, mime);
      } else {
        if (mode === "lossless") {
          note = "This format is not supported by lossless mode, so it was re-encoded.";
        }
        let target: Exclude<TargetFormat, "same">;
        if (targetFormat !== "same" && mode === "reencode") target = targetFormat;
        else if (fmt === "jpeg") target = "image/jpeg";
        else if (fmt === "webp") target = "image/webp";
        else target = "image/png";

        outBlob = await reencode(item.url, target, quality, mode === "reencode" ? maxSide : 0, background);
        outBytes = new Uint8Array(await outBlob.arrayBuffer());
        mime = outBlob.type;
        method = "reencode";
        if (before.animated) {
          note = `${note} Animation was flattened to the first frame.`.trim();
        }
      }

      const outReport = analyze(outBytes, sniff(outBytes));
      const base = item.file.name.replace(/\.[^/.]+$/, "") || "image";
      const ext = EXT_BY_MIME[mime] ?? "jpg";
      const safeSuffix = suffix.replace(/[\\/:*?"<>|]/g, "").slice(0, 30);
      const stem =
        renameMode === "random" ? randomName() : renameMode === "original" ? base : `${base}${safeSuffix}`;

      if (item.outUrl) URL.revokeObjectURL(item.outUrl);

      patch(item.id, {
        status: "done",
        outBlob,
        outUrl: URL.createObjectURL(outBlob),
        outName: `${stem}.${ext}`,
        outReport,
        method,
        note,
        processedKey: settingsKey,
      });
    } catch (err) {
      patch(item.id, {
        status: "error",
        error: err instanceof Error ? err.message : "Something went wrong while processing this image.",
      });
    }
  };

  const pending = items.filter(
    (i) => i.status !== "analyzing" && i.status !== "processing" && (i.status !== "done" || i.processedKey !== settingsKey)
  );

  const processAll = async () => {
    const targets = [...pending];
    if (!targets.length) return;

    setBusy(true);
    setNotice(null);
    setProgress({ done: 0, total: targets.length });

    for (let i = 0; i < targets.length; i++) {
      await processOne(targets[i]);
      setProgress({ done: i + 1, total: targets.length });
      await new Promise((r) => setTimeout(r, 0));
    }

    setBusy(false);
    setNotice({
      type: "success",
      text: `Finished ${targets.length} image${targets.length > 1 ? "s" : ""}. Each output was re-scanned to verify the result.`,
    });
  };

  /* ---------- downloads ---------- */

  const doneItems = items.filter((i) => i.status === "done" && i.outBlob);

  const downloadZip = async () => {
    if (!doneItems.length) return;
    setZipping(true);
    try {
      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      const used = new Set<string>();
      for (const it of doneItems) {
        zip.file(uniqueName(it.outName, used), it.outBlob as Blob);
      }
      const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
      const url = URL.createObjectURL(blob);
      download(url, "toolsab-clean-images.zip");
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch {
      setNotice({ type: "error", text: "Could not create the ZIP file. Download images one by one instead." });
    } finally {
      setZipping(false);
    }
  };

  const downloadAllSeparately = async () => {
    for (const it of doneItems) {
      download(it.outUrl, it.outName);
      await new Promise((r) => setTimeout(r, 350));
    }
  };

  const downloadReport = () => {
    const rows = items.map((it) => ({
      file: it.file.name,
      format: it.fmt,
      originalSize: it.file.size,
      cleanedSize: it.outBlob?.size ?? null,
      method: it.method || null,
      metadataBefore: it.report?.items ?? [],
      metadataAfter: it.outReport?.items ?? [],
      note: it.note || null,
    }));
    const blob = new Blob([JSON.stringify({ generatedBy: "ToolsAB Image Metadata Remover", files: rows }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    download(url, "metadata-report.json");
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  /* ---------- derived ---------- */

  const active = items.find((i) => i.id === activeId) ?? items[0] ?? null;

  const stats = useMemo(() => {
    const analyzed = items.filter((i) => i.report);
    const withGps = analyzed.filter((i) => i.report?.flags.gps).length;
    const withMeta = analyzed.filter((i) => privacyCount(i.report) > 0).length;
    const fields = analyzed.reduce((sum, i) => sum + privacyCount(i.report), 0);
    const saved = doneItems.reduce((sum, i) => sum + (i.file.size - (i.outBlob?.size ?? 0)), 0);
    return { withGps, withMeta, fields, saved };
  }, [items, doneItems]);

  const renderGroups = (report: MetaReport | null) => {
    if (!report) return null;
    const groups = GROUP_ORDER.map((g) => ({ g, rows: report.items.filter((i) => i.group === g) })).filter(
      (x) => x.rows.length
    );
    return groups.map(({ g, rows }) => (
      <div className="imr-group" key={g}>
        <div className="imr-group-title">{g}</div>
        {rows.map((row, idx) => (
          <div className="imr-meta-row" key={`${row.label}-${idx}`}>
            <div className="imr-meta-label">
              <span className={`imr-dot ${row.risk}`} />
              {row.label}
            </div>
            <div className="imr-meta-value">{row.value}</div>
          </div>
        ))}
      </div>
    ));
  };

  const needsAttention = (it: Item) => it.status === "done" && it.processedKey !== settingsKey;

  /* ---------- render ---------- */

  return (
    <div className="imr">
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleInputChange}
        hidden
      />

      <div className="imr-hero">
        <div className="imr-hero-text">
          <span className="imr-badge">PRO</span>
          <h2 className="imr-title">Image Metadata Remover</h2>
          <p className="imr-lead">
            Inspect and strip EXIF, GPS, camera, XMP, IPTC and hidden data from your photos. Batch process up to
            50 images, verify the result and download everything as a ZIP.
          </p>
          <div className="imr-hero-chips">
            <span>100% in-browser</span>
            <span>Lossless mode</span>
            <span>Batch + ZIP</span>
            <span>Verified output</span>
          </div>
        </div>

        <div className="imr-hero-art" aria-hidden="true">
          <div className="imr-art-card">
            <div className="imr-art-line bad">
              <i />
              GPS 22.5958, 88.2636
            </div>
            <div className="imr-art-line bad">
              <i />
              Camera: iPhone 15 Pro
            </div>
            <div className="imr-art-line bad">
              <i />
              Date: 2026-12-12 09:41
            </div>
            <div className="imr-art-arrow">↓ cleaned</div>
            <div className="imr-art-line ok">
              <i />
              No metadata found
            </div>
          </div>
        </div>
      </div>

      {/* Dropzone */}
      <div
        className={`imr-dropzone ${dragging ? "dragging" : ""} ${items.length ? "compact" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        aria-label="Upload images"
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
      >
        <div className="imr-upload-icon">↑</div>
        <div className="imr-drop-text">
          <h3>{items.length ? "Add more images" : "Drop images here"}</h3>
          <p>
            JPG, PNG, WebP, GIF and more · up to {MAX_FILES} files · 50 MB each · you can also paste with Ctrl/⌘+V
          </p>
        </div>
        <button
          type="button"
          className="imr-primary"
          onClick={(e) => {
            e.stopPropagation();
            inputRef.current?.click();
          }}
        >
          Choose Images
        </button>
      </div>

      {notice && (
        <div className={`imr-message ${notice.type}`} role={notice.type === "error" ? "alert" : "status"}>
          {notice.text}
        </div>
      )}

      {items.length === 0 && (
        <>
          <div className="imr-steps">
            <div className="imr-step">
              <span>1</span>
              <div>
                <strong>Upload</strong>
                <p>Drop one or many photos</p>
              </div>
            </div>
            <div className="imr-step">
              <span>2</span>
              <div>
                <strong>Inspect &amp; choose</strong>
                <p>See exactly what is hidden</p>
              </div>
            </div>
            <div className="imr-step">
              <span>3</span>
              <div>
                <strong>Download clean</strong>
                <p>Single files or one ZIP</p>
              </div>
            </div>
          </div>

          <div className="imr-features">
            {[
              ["📍", "GPS location", "Exact coordinates and altitude where a photo was taken."],
              ["📷", "Camera & device", "Make, model, lens and serial numbers."],
              ["🕒", "Date & time", "When the photo was taken, edited or digitized."],
              ["👤", "Author & rights", "Owner names, artist and copyright strings."],
              ["🧩", "XMP, IPTC & comments", "Editing history, captions, keywords and text chunks."],
              ["🖼️", "Hidden thumbnails", "Embedded previews and data appended after the image."],
            ].map(([icon, title, text]) => (
              <div className="imr-feature" key={title}>
                <span className="imr-feature-icon">{icon}</span>
                <strong>{title}</strong>
                <p>{text}</p>
              </div>
            ))}
          </div>
        </>
      )}

      {items.length > 0 && (
        <>
          {/* Stats */}
          <div className="imr-stats">
            <div className="imr-stat">
              <strong>{items.length}</strong>
              <span>Images</span>
            </div>
            <div className="imr-stat">
              <strong className={stats.withGps ? "danger" : ""}>{stats.withGps}</strong>
              <span>With GPS location</span>
            </div>
            <div className="imr-stat">
              <strong>{stats.fields}</strong>
              <span>Sensitive fields found</span>
            </div>
            <div className="imr-stat">
              <strong className="good">{doneItems.length}</strong>
              <span>Cleaned</span>
            </div>
            <div className="imr-stat">
              <strong>{stats.saved > 0 ? fmtBytes(stats.saved) : "—"}</strong>
              <span>Space saved</span>
            </div>
          </div>

          {/* Settings */}
          <div className="imr-card">
            <h3 className="imr-card-title">Cleaning method</h3>

            <div className="imr-modes">
              <button
                type="button"
                className={`imr-mode ${mode === "lossless" ? "selected" : ""}`}
                onClick={() => setMode("lossless")}
                aria-pressed={mode === "lossless"}
              >
                <span className="imr-mode-tag">Recommended</span>
                <strong>Lossless strip</strong>
                <p>
                  Removes metadata directly from the file. Pixels are untouched, so there is zero quality loss and
                  the format stays the same.
                </p>
              </button>

              <button
                type="button"
                className={`imr-mode ${mode === "reencode" ? "selected" : ""}`}
                onClick={() => setMode("reencode")}
                aria-pressed={mode === "reencode"}
              >
                <span className="imr-mode-tag alt">Convert &amp; optimize</span>
                <strong>Re-encode image</strong>
                <p>
                  Redraws the image so nothing is carried over. Convert format, resize and compress at the same
                  time.
                </p>
              </button>
            </div>

            <div className="imr-options">
              {mode === "lossless" ? (
                <>
                  <label className="imr-switch">
                    <input type="checkbox" checked={keepOrientation} onChange={(e) => setKeepOrientation(e.target.checked)} />
                    <span className="imr-track" />
                    <span className="imr-switch-text">
                      <strong>Keep rotation (orientation)</strong>
                      <small>Prevents phone photos from turning sideways. Contains no personal data.</small>
                    </span>
                  </label>

                  <label className="imr-switch">
                    <input type="checkbox" checked={keepIcc} onChange={(e) => setKeepIcc(e.target.checked)} />
                    <span className="imr-track" />
                    <span className="imr-switch-text">
                      <strong>Keep color profile</strong>
                      <small>Preserves accurate colors. Turn off for the smallest possible file.</small>
                    </span>
                  </label>
                </>
              ) : (
                <div className="imr-grid-2">
                  <div className="imr-field">
                    <label htmlFor="imr-format">Output format</label>
                    <select
                      id="imr-format"
                      value={targetFormat}
                      onChange={(e) => setTargetFormat(e.target.value as TargetFormat)}
                    >
                      <option value="same">Same as original</option>
                      <option value="image/jpeg">JPG</option>
                      <option value="image/png">PNG</option>
                      <option value="image/webp">WebP</option>
                    </select>
                  </div>

                  <div className="imr-field">
                    <label htmlFor="imr-size">Maximum width / height</label>
                    <select id="imr-size" value={maxSide} onChange={(e) => setMaxSide(Number(e.target.value))}>
                      {MAX_SIDE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {targetFormat !== "image/png" && (
                    <div className="imr-field full">
                      <div className="imr-quality-label">
                        <label htmlFor="imr-quality">Image quality</label>
                        <strong>{quality}%</strong>
                      </div>
                      <input
                        id="imr-quality"
                        type="range"
                        min={40}
                        max={100}
                        step={1}
                        value={quality}
                        onChange={(e) => setQuality(Number(e.target.value))}
                      />
                      <div className="imr-range-labels">
                        <span>Smaller file</span>
                        <span>Higher quality</span>
                      </div>
                    </div>
                  )}

                  <div className="imr-field">
                    <label htmlFor="imr-bg">Background for transparent areas (JPG)</label>
                    <div className="imr-color">
                      <input id="imr-bg" type="color" value={background} onChange={(e) => setBackground(e.target.value)} />
                      <code>{background.toUpperCase()}</code>
                    </div>
                  </div>
                </div>
              )}

              <div className="imr-grid-2">
                <div className="imr-field">
                  <label htmlFor="imr-rename">Output file name</label>
                  <select id="imr-rename" value={renameMode} onChange={(e) => setRenameMode(e.target.value as RenameMode)}>
                    <option value="suffix">Original name + suffix</option>
                    <option value="random">Random name (hides original name)</option>
                    <option value="original">Keep original name</option>
                  </select>
                </div>

                {renameMode === "suffix" && (
                  <div className="imr-field">
                    <label htmlFor="imr-suffix">Suffix</label>
                    <input id="imr-suffix" type="text" value={suffix} maxLength={30} onChange={(e) => setSuffix(e.target.value)} />
                  </div>
                )}
              </div>
            </div>

            <div className="imr-security">
              <div className="imr-security-icon">✓</div>
              <div>
                <strong>Private by design</strong>
                <p>Everything runs inside your browser. Your images are never uploaded to ToolsAB.</p>
              </div>
            </div>

            <div className="imr-actions">
              <button type="button" className="imr-primary imr-big" onClick={processAll} disabled={busy || pending.length === 0}>
                {busy
                  ? `Processing ${progress.done} / ${progress.total}…`
                  : pending.length === 0
                    ? "All images processed"
                    : `Remove Metadata from ${pending.length} image${pending.length > 1 ? "s" : ""}`}
              </button>
            </div>

            {busy && (
              <div className="imr-progress" aria-hidden="true">
                <div style={{ width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%` }} />
              </div>
            )}
          </div>

          {/* Queue */}
          <div className="imr-card">
            <div className="imr-queue-head">
              <h3 className="imr-card-title">Images ({items.length})</h3>
              <div className="imr-queue-actions">
                <button type="button" className="imr-ghost" onClick={downloadZip} disabled={!doneItems.length || zipping}>
                  {zipping ? "Creating ZIP…" : `↓ Download ZIP${doneItems.length ? ` (${doneItems.length})` : ""}`}
                </button>
                <button type="button" className="imr-ghost" onClick={downloadAllSeparately} disabled={!doneItems.length}>
                  Download all
                </button>
                <button type="button" className="imr-ghost" onClick={downloadReport} disabled={!items.some((i) => i.report)}>
                  Report (JSON)
                </button>
                <button type="button" className="imr-ghost danger" onClick={clearAll}>
                  Clear all
                </button>
              </div>
            </div>

            <div className="imr-list">
              {items.map((it) => {
                const count = privacyCount(it.report);
                const outCount = privacyCount(it.outReport);
                const diff = it.outBlob ? Math.round(((it.outBlob.size - it.file.size) / it.file.size) * 100) : 0;

                return (
                  <div
                    key={it.id}
                    className={`imr-row ${active?.id === it.id ? "active" : ""}`}
                    onClick={() => setActiveId(it.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setActiveId(it.id);
                      }
                    }}
                  >
                    <div className="imr-thumb">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={it.url} alt="" />
                    </div>

                    <div className="imr-row-info">
                      <strong title={it.file.name}>{it.file.name}</strong>
                      <span>
                        {fmtBytes(it.file.size)}
                        {it.width > 0 && ` · ${it.width} × ${it.height}px`}
                        {it.fmt !== "other" && ` · ${it.fmt.toUpperCase()}`}
                      </span>
                    </div>

                    <div className="imr-row-badges">
                      {it.status === "analyzing" && <span className="imr-pill">Scanning…</span>}
                      {it.status === "processing" && <span className="imr-pill warn">Processing…</span>}
                      {it.status === "error" && <span className="imr-pill bad">Error</span>}
                      {it.report?.flags.gps && it.status !== "done" && <span className="imr-pill bad">GPS</span>}
                      {it.report && it.status !== "done" && it.status !== "processing" && (
                        <span className={`imr-pill ${count ? "warn" : "ok"}`}>
                          {count ? `${count} sensitive field${count > 1 ? "s" : ""}` : "No metadata"}
                        </span>
                      )}
                      {it.status === "done" && (
                        <span className={`imr-pill ${outCount ? "warn" : "ok"}`}>
                          {outCount ? `${outCount} left` : "Cleaned ✓"}
                        </span>
                      )}
                      {it.status === "done" && <span className="imr-pill">{diff > 0 ? `+${diff}%` : `${diff}%`}</span>}
                      {needsAttention(it) && <span className="imr-pill warn">Settings changed</span>}
                    </div>

                    <div className="imr-row-buttons">
                      {it.status === "done" && (
                        <button
                          type="button"
                          className="imr-mini"
                          onClick={(e) => {
                            e.stopPropagation();
                            download(it.outUrl, it.outName);
                          }}
                          aria-label={`Download ${it.outName}`}
                          title="Download"
                        >
                          ↓
                        </button>
                      )}
                      <button
                        type="button"
                        className="imr-mini"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeItem(it.id);
                        }}
                        aria-label={`Remove ${it.file.name}`}
                        title="Remove"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Detail */}
          {active && (
            <div className="imr-card">
              <div className="imr-detail-head">
                <div>
                  <h3 className="imr-card-title">{active.file.name}</h3>
                  <p className="imr-sub">
                    {fmtBytes(active.file.size)}
                    {active.width > 0 && ` · ${active.width} × ${active.height}px`}
                    {active.method && ` · ${active.method === "lossless" ? "Lossless strip" : "Re-encoded"}`}
                  </p>
                </div>

                <div className="imr-tabs" role="tablist">
                  <button type="button" role="tab" aria-selected={tab === "metadata"} className={tab === "metadata" ? "on" : ""} onClick={() => setTab("metadata")}>
                    Metadata
                  </button>
                  <button type="button" role="tab" aria-selected={tab === "preview"} className={tab === "preview" ? "on" : ""} onClick={() => setTab("preview")}>
                    Preview
                  </button>
                </div>
              </div>

              {active.error && (
                <div className="imr-message error" role="alert">
                  {active.error}
                </div>
              )}

              {active.note && <div className="imr-message info">{active.note}</div>}

              {active.report?.animated && active.method !== "lossless" && !active.note && mode === "reencode" && (
                <div className="imr-message info">
                  This image is animated. Re-encoding keeps only the first frame – use Lossless strip to keep the animation.
                </div>
              )}

              {tab === "metadata" ? (
                <div className="imr-compare">
                  <div className="imr-col">
                    <div className="imr-col-head">
                      <strong>Found in original</strong>
                      <span className={`imr-pill ${privacyCount(active.report) ? "warn" : "ok"}`}>
                        {active.report ? `${active.report.items.length} item${active.report.items.length === 1 ? "" : "s"}` : "Scanning…"}
                      </span>
                    </div>

                    {active.report?.gps && (
                      <div className="imr-alert">
                        <strong>Location is embedded</strong>
                        <span>
                          This photo reveals where it was taken: {active.report.gps.lat.toFixed(5)}, {active.report.gps.lon.toFixed(5)}
                        </span>
                      </div>
                    )}

                    {active.report && active.report.items.length === 0 && (
                      <div className="imr-empty">
                        <span>✓</span>
                        <p>
                          {active.report.fmt === "other"
                            ? "This format cannot be inspected. Use Re-encode to create a clean copy."
                            : "No embedded metadata was found in this file."}
                        </p>
                      </div>
                    )}

                    {renderGroups(active.report)}
                  </div>

                  <div className="imr-col">
                    <div className="imr-col-head">
                      <strong>After cleaning</strong>
                      <span className={`imr-pill ${active.outReport ? (privacyCount(active.outReport) ? "warn" : "ok") : ""}`}>
                        {active.outReport ? (privacyCount(active.outReport) ? "Needs review" : "Verified clean") : "Not processed"}
                      </span>
                    </div>

                    {!active.outReport && (
                      <div className="imr-empty">
                        <span>◇</span>
                        <p>Process the image to see a verified before/after comparison.</p>
                      </div>
                    )}

                    {active.outReport && privacyCount(active.outReport) === 0 && (
                      <div className="imr-clean-box">
                        <strong>No identifying metadata found</strong>
                        <span>The cleaned file was re-scanned and contains no location, camera, date, author or text metadata.</span>
                      </div>
                    )}

                    {renderGroups(active.outReport)}
                  </div>
                </div>
              ) : (
                <div className="imr-preview-grid">
                  <div className="imr-preview-card">
                    <div className="imr-preview-heading">
                      <strong>Original</strong>
                      <span>Before</span>
                    </div>
                    <div className="imr-image-area">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={active.url} alt="Original uploaded" />
                    </div>
                    <div className="imr-image-meta">
                      <span>Size</span>
                      <strong>{fmtBytes(active.file.size)}</strong>
                    </div>
                  </div>

                  <div className="imr-preview-card">
                    <div className="imr-preview-heading">
                      <strong>Clean copy</strong>
                      <span className={active.outUrl ? "imr-clean" : ""}>{active.outUrl ? "Processed" : "Not processed"}</span>
                    </div>
                    <div className="imr-image-area">
                      {active.outUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={active.outUrl} alt="Image with metadata removed" />
                      ) : (
                        <div className="imr-empty-preview">
                          <span>◇</span>
                          <p>Your cleaned image appears here</p>
                        </div>
                      )}
                    </div>
                    <div className="imr-image-meta">
                      <span>Size</span>
                      <strong>{active.outBlob ? fmtBytes(active.outBlob.size) : "—"}</strong>
                    </div>
                  </div>
                </div>
              )}

              {active.status === "done" && (
                <button type="button" className="imr-download" onClick={() => download(active.outUrl, active.outName)}>
                  ↓ Download {active.outName}
                </button>
              )}
            </div>
          )}
        </>
      )}

      <div className="imr-notice">
        <strong>Good to know</strong>
        <p>
          Lossless mode edits the file structure only, so image quality is never reduced. Re-encode mode redraws the
          pixels and removes everything, including the color profile. Your original files are never changed. Metadata
          removal does not hide visible content (faces, signs, landmarks) and cannot guarantee protection against every
          form of image identification, such as invisible watermarks or camera sensor noise patterns.
        </p>
      </div>

      <style jsx>{`
        .imr {
          width: 100%;
          color: #242424;
        }

        .imr button,
        .imr input,
        .imr select {
          font-family: inherit;
        }

        .imr-hero {
          position: relative;
          overflow: hidden;
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 24px;
          padding: 34px;
          margin-bottom: 22px;
          border-radius: 24px;
          background: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
          box-shadow: 0 22px 50px rgba(230, 74, 20, 0.3);
        }

        .imr-hero::before {
          content: "";
          position: absolute;
          top: -90px;
          right: -70px;
          width: 300px;
          height: 300px;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.12);
        }

        .imr-hero::after {
          content: "";
          position: absolute;
          bottom: -120px;
          left: 30%;
          width: 260px;
          height: 260px;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.08);
        }

        .imr-hero-text {
          position: relative;
          z-index: 1;
          flex: 1 1 380px;
          max-width: 640px;
        }

        .imr-badge {
          display: inline-block;
          padding: 4px 12px;
          margin-bottom: 14px;
          border-radius: 999px;
          background: #fff;
          color: #e64a14 !important;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.1em;
        }

        .imr-hero h2.imr-title {
          margin: 0 0 10px;
          color: #ffffff !important;
          font-size: 32px;
          font-weight: 800;
          line-height: 1.15;
          letter-spacing: -0.02em;
        }

        .imr-hero p.imr-lead {
          margin: 0 0 18px;
          color: rgba(255, 255, 255, 0.95) !important;
          font-size: 15px;
          line-height: 1.65;
        }

        .imr-hero-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .imr-hero-chips span {
          padding: 7px 13px;
          border: 1px solid rgba(255, 255, 255, 0.35);
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.18);
          color: #ffffff !important;
          font-size: 12px;
          font-weight: 700;
        }

        .imr-hero-art {
          position: relative;
          z-index: 1;
          flex: 0 1 280px;
        }

        .imr-art-card {
          padding: 16px;
          border-radius: 16px;
          background: #ffffff;
          box-shadow: 0 18px 40px rgba(0, 0, 0, 0.18);
          transform: rotate(2deg);
        }

        .imr-art-line {
          display: flex;
          align-items: center;
          gap: 9px;
          padding: 8px 10px;
          margin-bottom: 7px;
          border-radius: 8px;
          font-size: 12.5px;
          font-weight: 650;
        }

        .imr-art-line i {
          width: 8px;
          height: 8px;
          flex-shrink: 0;
          border-radius: 50%;
        }

        .imr-art-line.bad {
          background: #fff3ef;
          color: #b3360a !important;
        }

        .imr-art-line.bad i {
          background: #e64a14;
        }

        .imr-art-line.ok {
          margin: 0;
          background: #e8f7ee;
          color: #15803d !important;
        }

        .imr-art-line.ok i {
          background: #16a34a;
        }

        .imr-art-arrow {
          margin: 4px 0 9px;
          color: #8a8a8a !important;
          font-size: 11.5px;
          font-weight: 700;
          text-align: center;
          letter-spacing: 0.06em;
          text-transform: uppercase;
        }

        .imr-steps {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
          margin: 20px 0;
        }

        .imr-step {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 14px 16px;
          border: 1px solid #ececec;
          border-radius: 14px;
          background: #fff;
        }

        .imr-step > span {
          display: grid;
          place-items: center;
          width: 34px;
          height: 34px;
          flex-shrink: 0;
          border-radius: 50%;
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          color: #fff !important;
          font-size: 14px;
          font-weight: 800;
        }

        .imr-step strong {
          display: block;
          color: #1f1f1f;
          font-size: 14px;
        }

        .imr-step p {
          margin: 2px 0 0;
          color: #707070;
          font-size: 12px;
        }

        .imr-features {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
          margin-bottom: 20px;
        }

        .imr-feature {
          padding: 18px;
          border: 1px solid #ececec;
          border-radius: 16px;
          background: #fff;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.03);
          transition: 0.2s;
        }

        .imr-feature:hover {
          transform: translateY(-2px);
          border-color: #ffc9b3;
          box-shadow: 0 10px 24px rgba(230, 74, 20, 0.12);
        }

        .imr-feature-icon {
          display: grid;
          place-items: center;
          width: 40px;
          height: 40px;
          margin-bottom: 12px;
          border-radius: 11px;
          background: #fff0e9;
          font-size: 20px;
        }

        .imr-feature strong {
          display: block;
          margin-bottom: 5px;
          color: #1f1f1f;
          font-size: 14.5px;
        }

        .imr-feature p {
          margin: 0;
          color: #6c6c6c;
          font-size: 12.5px;
          line-height: 1.55;
        }

        .imr-dropzone {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          padding: 44px 20px;
          border: 2px dashed #ffc4ab;
          border-radius: 20px;
          background: linear-gradient(180deg, #fffaf7 0%, #fff4ee 100%);
          text-align: center;
          cursor: pointer;
          transition: 0.2s;
        }

        .imr-dropzone.compact {
          flex-direction: row;
          justify-content: space-between;
          gap: 16px;
          padding: 16px 20px;
          text-align: left;
        }

        .imr-dropzone:hover,
        .imr-dropzone.dragging {
          border-color: #ff5a1f;
          background: #fff7f3;
        }

        .imr-upload-icon {
          display: grid;
          place-items: center;
          width: 52px;
          height: 52px;
          flex-shrink: 0;
          border-radius: 15px;
          background: #fff0e9;
          color: #ff5a1f;
          font-size: 30px;
          font-weight: 700;
        }

        .imr-drop-text {
          flex: 1;
        }

        .imr-drop-text h3 {
          margin: 0 0 6px;
          font-size: 19px;
        }

        .imr-drop-text p {
          margin: 0 0 12px;
          color: #707070;
          font-size: 13px;
          line-height: 1.5;
        }

        .imr-dropzone.compact .imr-drop-text p {
          margin: 0;
        }

        .imr-primary,
        .imr-download {
          min-height: 46px;
          padding: 0 22px;
          border: 0;
          border-radius: 10px;
          font-size: 14px;
          font-weight: 750;
          cursor: pointer;
          transition: 0.2s;
        }

        .imr-primary {
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          color: #fff;
          box-shadow: 0 6px 16px rgba(230, 74, 20, 0.25);
        }

        .imr-primary:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 9px 20px rgba(230, 74, 20, 0.32);
        }

        .imr-primary:disabled {
          opacity: 0.55;
          cursor: not-allowed;
          box-shadow: none;
        }

        .imr-big {
          width: 100%;
          min-height: 50px;
          font-size: 15px;
        }

        .imr-stats {
          display: grid;
          grid-template-columns: repeat(5, minmax(0, 1fr));
          gap: 12px;
          margin: 20px 0;
        }

        .imr-stat {
          padding: 14px;
          border: 1px solid #ececec;
          border-radius: 12px;
          background: #fff;
          box-shadow: 0 2px 8px rgba(0, 0, 0, 0.03);
        }

        .imr-stat strong {
          display: block;
          font-size: 22px;
          font-weight: 800;
        }

        .imr-stat strong.danger {
          color: #c62828;
        }

        .imr-stat strong.good {
          color: #16834b;
        }

        .imr-stat span {
          color: #777;
          font-size: 12px;
        }

        .imr-card {
          padding: 20px;
          margin-bottom: 20px;
          border: 1px solid #ececec;
          border-radius: 16px;
          background: #fff;
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.04);
        }

        .imr-card-title {
          margin: 0 0 14px;
          font-size: 17px;
          font-weight: 750;
          overflow-wrap: anywhere;
        }

        .imr-sub {
          margin: -8px 0 14px;
          color: #777;
          font-size: 12px;
        }

        .imr-modes {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
          margin-bottom: 18px;
        }

        .imr-mode {
          position: relative;
          padding: 16px;
          border: 2px solid #e6e6e6;
          border-radius: 13px;
          background: #fff;
          text-align: left;
          cursor: pointer;
          transition: 0.2s;
          font: inherit;
          color: inherit;
        }

        .imr-mode:hover {
          border-color: #ffb69b;
        }

        .imr-mode.selected {
          border-color: #ff5a1f;
          background: #fff7f3;
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.12);
        }

        .imr-mode strong {
          display: block;
          margin: 8px 0 6px;
          font-size: 15px;
        }

        .imr-mode p {
          margin: 0;
          color: #6c6c6c;
          font-size: 12.5px;
          line-height: 1.55;
        }

        .imr-mode-tag {
          display: inline-block;
          padding: 3px 9px;
          border-radius: 999px;
          background: #ff5a1f;
          color: #fff;
          font-size: 10.5px;
          font-weight: 800;
        }

        .imr-mode-tag.alt {
          background: #ffe7dc;
          color: #e64a14;
        }

        .imr-options {
          display: flex;
          flex-direction: column;
          gap: 14px;
        }

        .imr-switch {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 12px 14px;
          border: 1px solid #ececec;
          border-radius: 11px;
          cursor: pointer;
        }

        .imr-switch input {
          position: absolute;
          opacity: 0;
          pointer-events: none;
        }

        .imr-track {
          position: relative;
          width: 42px;
          height: 24px;
          flex-shrink: 0;
          border-radius: 999px;
          background: #d6d6d6;
          transition: 0.2s;
        }

        .imr-track::after {
          content: "";
          position: absolute;
          top: 3px;
          left: 3px;
          width: 18px;
          height: 18px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
          transition: 0.2s;
        }

        .imr-switch input:checked + .imr-track {
          background: #ff5a1f;
        }

        .imr-switch input:checked + .imr-track::after {
          transform: translateX(18px);
        }

        .imr-switch input:focus-visible + .imr-track {
          outline: 2px solid #e64a14;
          outline-offset: 2px;
        }

        .imr-switch-text strong {
          display: block;
          font-size: 13.5px;
        }

        .imr-switch-text small {
          color: #777;
          font-size: 12px;
        }

        .imr-grid-2 {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px;
        }

        .imr-field.full {
          grid-column: 1 / -1;
        }

        .imr-field label {
          display: block;
          margin-bottom: 8px;
          font-size: 13px;
          font-weight: 650;
        }

        .imr-field select,
        .imr-field input[type="text"] {
          width: 100%;
          height: 43px;
          padding: 0 12px;
          border: 1px solid #d9d9d9;
          border-radius: 9px;
          background: #fff;
          font-size: 14px;
        }

        .imr-field select:focus,
        .imr-field input[type="text"]:focus {
          outline: none;
          border-color: #ff5a1f;
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.15);
        }

        .imr-quality-label {
          display: flex;
          justify-content: space-between;
          align-items: center;
        }

        .imr-quality-label strong {
          color: #ff5a1f;
        }

        .imr-field input[type="range"] {
          width: 100%;
          accent-color: #ff5a1f;
        }

        .imr-range-labels {
          display: flex;
          justify-content: space-between;
          color: #888;
          font-size: 11px;
        }

        .imr-color {
          display: flex;
          align-items: center;
          gap: 10px;
        }

        .imr-color input {
          width: 48px;
          height: 40px;
          padding: 2px;
          border: 1px solid #d9d9d9;
          border-radius: 8px;
          background: #fff;
          cursor: pointer;
        }

        .imr-color code {
          color: #555;
          font-size: 13px;
        }

        .imr-security {
          display: flex;
          gap: 12px;
          align-items: flex-start;
          padding: 14px;
          margin: 18px 0;
          border: 1px solid #dcefe4;
          border-radius: 10px;
          background: #f5fbf7;
        }

        .imr-security-icon {
          display: grid;
          place-items: center;
          width: 25px;
          height: 25px;
          flex-shrink: 0;
          border-radius: 50%;
          background: #dff3e6;
          color: #16834b;
          font-weight: 800;
        }

        .imr-security strong {
          font-size: 13px;
        }

        .imr-security p {
          margin: 4px 0 0;
          color: #627267;
          font-size: 12px;
          line-height: 1.5;
        }

        .imr-progress {
          height: 6px;
          margin-top: 12px;
          overflow: hidden;
          border-radius: 999px;
          background: #f0f0f0;
        }

        .imr-progress div {
          height: 100%;
          border-radius: 999px;
          background: linear-gradient(90deg, #ff5a1f, #e64a14);
          transition: width 0.25s;
        }

        .imr-queue-head,
        .imr-detail-head {
          display: flex;
          flex-wrap: wrap;
          justify-content: space-between;
          align-items: center;
          gap: 10px;
          margin-bottom: 4px;
        }

        .imr-queue-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-bottom: 14px;
        }

        .imr-ghost {
          padding: 8px 13px;
          border: 1px solid #ffc9b3;
          border-radius: 8px;
          background: #fff;
          color: #e64a14;
          font-size: 12.5px;
          font-weight: 700;
          cursor: pointer;
          transition: 0.2s;
        }

        .imr-ghost:hover:not(:disabled) {
          background: #fff4ef;
        }

        .imr-ghost:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .imr-ghost.danger {
          border-color: #e5e5e5;
          color: #666;
        }

        .imr-list {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .imr-row {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 10px 12px;
          border: 1px solid #ececec;
          border-radius: 12px;
          background: #fff;
          cursor: pointer;
          transition: 0.15s;
        }

        .imr-row:hover {
          border-color: #ffc9b3;
        }

        .imr-row.active {
          border-color: #ff5a1f;
          background: #fff9f6;
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.1);
        }

        .imr-thumb {
          width: 48px;
          height: 48px;
          flex-shrink: 0;
          overflow: hidden;
          border-radius: 9px;
          background: #f1f1f1;
        }

        .imr-thumb img {
          width: 100%;
          height: 100%;
          object-fit: cover;
          display: block;
        }

        .imr-row-info {
          display: flex;
          flex: 1;
          min-width: 0;
          flex-direction: column;
          gap: 3px;
        }

        .imr-row-info strong {
          overflow: hidden;
          font-size: 13.5px;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .imr-row-info span {
          color: #777;
          font-size: 12px;
        }

        .imr-row-badges {
          display: flex;
          flex-wrap: wrap;
          justify-content: flex-end;
          gap: 6px;
        }

        .imr-pill {
          padding: 3px 9px;
          border-radius: 999px;
          background: #f1f1f1;
          color: #666;
          font-size: 11px;
          font-weight: 700;
          white-space: nowrap;
        }

        .imr-pill.ok {
          background: #e4f5ea;
          color: #16834b;
        }

        .imr-pill.warn {
          background: #fff0dc;
          color: #b45f06;
        }

        .imr-pill.bad {
          background: #fde8e8;
          color: #c62828;
        }

        .imr-row-buttons {
          display: flex;
          gap: 6px;
        }

        .imr-mini {
          display: grid;
          place-items: center;
          width: 32px;
          height: 32px;
          border: 1px solid #e3e3e3;
          border-radius: 8px;
          background: #fff;
          color: #555;
          font-size: 16px;
          cursor: pointer;
        }

        .imr-mini:hover {
          border-color: #ff5a1f;
          color: #ff5a1f;
        }

        .imr-tabs {
          display: inline-flex;
          padding: 4px;
          border-radius: 10px;
          background: #f3f3f3;
        }

        .imr-tabs button {
          padding: 7px 16px;
          border: 0;
          border-radius: 7px;
          background: transparent;
          color: #666;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
        }

        .imr-tabs button.on {
          background: #fff;
          color: #e64a14;
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.1);
        }

        .imr-compare {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px;
          margin-top: 12px;
        }

        .imr-col {
          min-width: 0;
          padding: 14px;
          border: 1px solid #ececec;
          border-radius: 12px;
          background: #fcfcfc;
        }

        .imr-col-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          margin-bottom: 12px;
          font-size: 14px;
        }

        .imr-alert {
          display: flex;
          flex-direction: column;
          gap: 3px;
          padding: 11px 13px;
          margin-bottom: 12px;
          border: 1px solid #f4c7c7;
          border-radius: 9px;
          background: #fff4f4;
          color: #a52b2b;
          font-size: 12.5px;
        }

        .imr-clean-box {
          display: flex;
          flex-direction: column;
          gap: 3px;
          padding: 11px 13px;
          margin-bottom: 12px;
          border: 1px solid #d7eadf;
          border-radius: 9px;
          background: #f3fbf6;
          color: #216b40;
          font-size: 12.5px;
        }

        .imr-group {
          margin-bottom: 14px;
        }

        .imr-group-title {
          margin-bottom: 6px;
          color: #e64a14;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.06em;
          text-transform: uppercase;
        }

        .imr-meta-row {
          display: grid;
          grid-template-columns: minmax(110px, 40%) 1fr;
          gap: 10px;
          padding: 7px 0;
          border-bottom: 1px solid #f0f0f0;
          font-size: 12.5px;
        }

        .imr-meta-label {
          display: flex;
          align-items: center;
          gap: 7px;
          color: #555;
          font-weight: 650;
        }

        .imr-meta-value {
          min-width: 0;
          color: #222;
          overflow-wrap: anywhere;
        }

        .imr-dot {
          width: 8px;
          height: 8px;
          flex-shrink: 0;
          border-radius: 50%;
          background: #9aa0a6;
        }

        .imr-dot.high {
          background: #d93025;
        }

        .imr-dot.medium {
          background: #f29900;
        }

        .imr-dot.low {
          background: #34a853;
        }

        .imr-empty,
        .imr-empty-preview {
          padding: 26px 10px;
          text-align: center;
          color: #999;
        }

        .imr-empty span,
        .imr-empty-preview span {
          font-size: 34px;
        }

        .imr-empty p,
        .imr-empty-preview p {
          margin: 8px 0 0;
          font-size: 12.5px;
          line-height: 1.5;
        }

        .imr-preview-grid {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 16px;
          margin-top: 12px;
        }

        .imr-preview-card {
          min-width: 0;
          overflow: hidden;
          border: 1px solid #e7e7e7;
          border-radius: 12px;
          background: #fff;
        }

        .imr-preview-heading {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          padding: 13px 15px;
          border-bottom: 1px solid #eee;
          font-size: 13px;
        }

        .imr-preview-heading span {
          color: #888;
          font-size: 11px;
        }

        .imr-preview-heading .imr-clean {
          color: #16834b;
          font-weight: 700;
        }

        .imr-image-area {
          display: grid;
          place-items: center;
          min-height: 220px;
          max-height: 380px;
          padding: 12px;
          background-color: #f5f5f5;
          background-image: linear-gradient(45deg, #e9e9e9 25%, transparent 25%),
            linear-gradient(-45deg, #e9e9e9 25%, transparent 25%),
            linear-gradient(45deg, transparent 75%, #e9e9e9 75%),
            linear-gradient(-45deg, transparent 75%, #e9e9e9 75%);
          background-size: 18px 18px;
          background-position: 0 0, 0 9px, 9px -9px, -9px 0;
        }

        .imr-image-area img {
          display: block;
          max-width: 100%;
          max-height: 350px;
          object-fit: contain;
        }

        .imr-image-meta {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          padding: 12px 15px;
          font-size: 12px;
        }

        .imr-image-meta span {
          color: #777;
        }

        .imr-download {
          width: 100%;
          margin-top: 16px;
          border: 1px solid #ff5a1f;
          background: #fff;
          color: #e64a14;
          overflow-wrap: anywhere;
        }

        .imr-download:hover {
          background: #fff4ef;
        }

        .imr-message {
          margin: 14px 0;
          padding: 13px 15px;
          border-radius: 9px;
          font-size: 13px;
          line-height: 1.6;
        }

        .imr-message.error {
          border: 1px solid #f1c5c5;
          background: #fff5f5;
          color: #a52b2b;
        }

        .imr-message.success {
          border: 1px solid #d7eadf;
          background: #f3fbf6;
          color: #216b40;
        }

        .imr-message.info {
          border: 1px solid #f3dccd;
          background: #fff8f3;
          color: #8a4a22;
        }

        .imr-notice {
          margin-top: 4px;
          padding: 15px;
          border: 1px solid #eee2d7;
          border-radius: 10px;
          background: #fffaf5;
        }

        .imr-notice strong {
          font-size: 13px;
        }

        .imr-notice p {
          margin: 6px 0 0;
          color: #71665d;
          font-size: 12px;
          line-height: 1.65;
        }

        @media (max-width: 900px) {
          .imr-stats {
            grid-template-columns: repeat(3, minmax(0, 1fr));
          }
        }

        @media (max-width: 700px) {
          .imr-hero {
            padding: 22px;
          }

          .imr-hero h2.imr-title {
            font-size: 24px;
          }

          .imr-hero-art {
            display: none;
          }

          .imr-steps,
          .imr-features {
            grid-template-columns: 1fr;
          }

          .imr-modes,
          .imr-grid-2,
          .imr-compare,
          .imr-preview-grid {
            grid-template-columns: 1fr;
          }

          .imr-stats {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .imr-dropzone.compact {
            flex-direction: column;
            text-align: center;
          }

          .imr-row {
            flex-wrap: wrap;
          }

          .imr-row-badges {
            order: 3;
            width: 100%;
            justify-content: flex-start;
          }

          .imr-meta-row {
            grid-template-columns: 1fr;
            gap: 2px;
          }
        }
      `}</style>
    </div>
  );
}