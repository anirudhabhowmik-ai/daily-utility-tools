"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as exifr from "exifr";

/* ================================================================== */
/* Metadata reading, cleaning and export                              */
/* ================================================================== */

type Field = { id: string; key: string; value: string; category: string };
type Gps = { lat: number; lng: number; altitude?: number };
type Risk = { level: "high" | "medium" | "low"; title: string; detail: string };
type Analysis = {
  fields: Field[];
  gps: Gps | null;
  highlights: { label: string; value: string }[];
  risks: Risk[];
};

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const MAX_FILES = 30;
const CATEGORIES = [
  "Camera", "Lens", "Exposure & Settings", "Date & Time", "GPS Location",
  "Image", "Author & Rights", "Color Profile", "Embedded Thumbnail", "Other",
];
const ACCEPT =
  "image/*,.heic,.heif,.avif,.tif,.tiff,.dng,.cr2,.nef,.arw";

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|bmp|svg|heic|heif|avif|tiff?|dng|cr2|nef|arw)$/i;

/** HEIC and RAW files often arrive with an empty MIME type, so check the name too. */
const isImage = (file: File) =>
  file.type.startsWith("image/") || IMAGE_EXT.test(file.name);

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const baseName = (name: string) => name.replace(/\.[^.]+$/, "") || "image";

/* ------------------------------------------------------------------ */
/* Binary helpers                                                      */
/* ------------------------------------------------------------------ */

type Bytes = Uint8Array;

const ascii = (b: Bytes, start: number, length: number) =>
  String.fromCharCode(...Array.from(b.subarray(start, start + length)));

function concat(parts: Bytes[]) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(data: Bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

type Kind = "jpeg" | "png" | "webp" | "other";

function sniff(b: Bytes): Kind {
  if (b[0] === 0xff && b[1] === 0xd8) return "jpeg";
  if (b[0] === 0x89 && ascii(b, 1, 3) === "PNG") return "png";
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") return "webp";
  return "other";
}

function webpChunks(b: Bytes) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const chunks: { type: string; data: Bytes }[] = [];
  let pos = 12;
  while (pos + 8 <= b.length) {
    const size = view.getUint32(pos + 4, true);
    chunks.push({ type: ascii(b, pos, 4), data: b.subarray(pos + 8, pos + 8 + size) });
    pos += 8 + size + (size % 2);
  }
  return chunks;
}

/* ------------------------------------------------------------------ */
/* Reading                                                             */
/* ------------------------------------------------------------------ */

const OPTIONS = {
  tiff: true, ifd0: {}, ifd1: true, exif: true, gps: true, interop: true,
  xmp: true, icc: true, iptc: true, jfif: true, ihdr: true,
  userComment: true, mergeOutput: false, reviveValues: false,
  translateKeys: true, translateValues: true, sanitize: true,
} as any;

type Blocks = Record<string, Record<string, unknown>>;

async function readBlocks(source: Blob): Promise<Blocks> {
  const bytes = new Uint8Array(await source.arrayBuffer());

  // exifr has no WebP parser, so hand it the EXIF chunk (a TIFF block) directly.
  if (sniff(bytes) === "webp") {
    const chunks = webpChunks(bytes);
    let blocks: Blocks = {};
    const exif = chunks.find((c) => c.type === "EXIF");
    if (exif) {
      let data = exif.data;
      if (ascii(data, 0, 4) === "Exif") data = data.subarray(6);
      blocks = (await exifr.parse(data.slice(), OPTIONS)) ?? {};
    }
    const xmp = chunks.find((c) => c.type === "XMP ");
    if (xmp) blocks.xmp = { Packet: new TextDecoder().decode(xmp.data) };
    return blocks;
  }

  if (/^GIF8/.test(ascii(bytes, 0, 4)) || ascii(bytes, 0, 2) === "BM") return {};

  try {
    return ((await exifr.parse(bytes, OPTIONS)) as Blocks) ?? {};
  } catch (error) {
    if (/unknown file format/i.test(String(error))) return {};
    throw error;
  }
}

const LABELS: Record<string, string> = {
  ExposureTime: "Exposure Time", FNumber: "F-Number", ISO: "ISO",
  DateTimeOriginal: "Date Taken", CreateDate: "Date Digitized",
  ModifyDate: "Date Modified", ExifImageWidth: "Image Width",
  ExifImageHeight: "Image Height",
  latitude: "Latitude (decimal)", longitude: "Longitude (decimal)",
  userComment: "User Comment",
};

const humanize = (key: string) =>
  LABELS[key] ??
  key.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Camera dates have no time zone, so format the text as written instead of converting it. */
function formatDate(text: string) {
  const m = text.match(/^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}:\d{2}(:\d{2})?)(.*)$/);
  if (!m || !MONTHS[+m[2] - 1]) return text;
  return `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}, ${m[4]}${m[6] ? ` ${m[6].trim()}` : ""}`;
}

function formatShutter(t: number) {
  return t > 0 && t < 1 ? `1/${Math.round(1 / t)} s` : `${+t.toFixed(2)} s`;
}

function formatUserComment(b: Bytes) {
  const charset = ascii(b, 0, 8);
  const body = b.subarray(8);
  const text = charset.startsWith("UNICODE")
    ? new TextDecoder(body[0] === 0 ? "utf-16be" : "utf-16le").decode(body)
    : new TextDecoder().decode(body);
  return text.replace(/\0/g, "").trim();
}

function formatValue(key: string, value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    if (key === "JFIFVersion") return `${value >> 8}.${String(value & 255).padStart(2, "0")}`;
    if (key === "ExposureTime") return formatShutter(value);
    if (key === "FNumber") return `f/${+value.toFixed(1)}`;
    if (key === "FocalLength" || key === "FocalLengthIn35mmFormat") return `${+value.toFixed(1)} mm`;
    return Number.isInteger(value) ? String(value) : String(+value.toFixed(6));
  }
  if (typeof value === "string") {
    return /date|time/i.test(key) ? formatDate(value) : value.replace(/\0/g, "").trim();
  }
  if (ArrayBuffer.isView(value)) {
    const b = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    if (key === "userComment" || key === "UserComment") return formatUserComment(b);
    return b.length > 24 ? `Binary data (${formatBytes(b.length)})` : Array.from(b).join(", ");
  }
  if (Array.isArray(value)) {
    const shown = value.slice(0, 40).map((v) => formatValue("", v)).join(", ");
    return value.length > 40 ? `${shown}, … (${value.length} values)` : shown;
  }
  if (typeof value === "object") {
    return Object.entries(value as object)
      .map(([k, v]) => `${k}: ${formatValue(k, v)}`)
      .join(", ");
  }
  return String(value);
}

function categorize(block: string, key: string) {
  if (block === "gps" || /^GPS|^(latitude|longitude)$/.test(key)) return "GPS Location";
  if (block === "ifd1") return "Embedded Thumbnail";
  if (block === "icc") return "Color Profile";
  if (/^(Artist|Copyright|OwnerName|CameraOwnerName|creator|Creator|Byline|By-line|rights|Credit)/.test(key)) return "Author & Rights";
  if (/^Lens|FocalLength|MaxAperture|FocalPlane/i.test(key)) return "Lens";
  if (/^(Make|Model|Software|HostComputer|BodySerialNumber|SerialNumber)$/.test(key)) return "Camera";
  if (/Date|^OffsetTime|^SubSec|TimeCreated|^TimeZone/.test(key)) return "Date & Time";
  if (/Exposure|FNumber|^ISO|Sensitivity|ShutterSpeed|Aperture|Flash|WhiteBalance|Metering|Brightness|SceneCapture|DigitalZoom|GainControl|Contrast|Saturation|Sharpness|LightSource/.test(key)) return "Exposure & Settings";
  if (/Width|Height|Dimension|Orientation|ColorSpace|Resolution|BitDepth|BitsPerSample|Compression|ColorType|Interlace|Filter|YCbCr/i.test(key)) return "Image";
  return "Other";
}

function toDecimal(value: unknown, ref: unknown) {
  if (!Array.isArray(value)) return undefined;
  const [d, m = 0, s = 0] = value.map(Number);
  const decimal = d + m / 60 + s / 3600;
  return /^[SW]/i.test(String(ref)) ? -decimal : decimal;
}

function readGps(block?: Record<string, unknown>): Gps | null {
  if (!block) return null;
  const lat = (block.latitude as number) ?? toDecimal(block.GPSLatitude, block.GPSLatitudeRef);
  const lng = (block.longitude as number) ?? toDecimal(block.GPSLongitude, block.GPSLongitudeRef);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat!) > 90 || Math.abs(lng!) > 180) return null;
  const altitude = Number(block.GPSAltitude);
  return { lat: lat!, lng: lng!, altitude: Number.isFinite(altitude) ? altitude : undefined };
}

function findRisks(fields: Field[], gps: Gps | null): Risk[] {
  const risks: Risk[] = [];
  const pick = (test: RegExp) =>
    fields.filter((f) => f.category !== "Color Profile" && test.test(f.key.replace(/[\s-]/g, "")));
  const list = (items: Field[]) =>
    Array.from(new Set(items.map((f) => `${f.key}: ${f.value}`))).slice(0, 3).join(" · ");
  const add = (level: Risk["level"], title: string, items: Field[]) => {
    if (items.length) risks.push({ level, title, detail: list(items) });
  };

  if (gps) {
    risks.push({
      level: "high",
      title: "Exact location is embedded",
      detail: `${gps.lat.toFixed(5)}, ${gps.lng.toFixed(5)}`,
    });
  } else {
    add("high", "GPS data is embedded", fields.filter((f) => f.category === "GPS Location"));
  }
  add("high", "Place names are embedded", pick(/^(City|State|ProvinceState|Country|CountryPrimaryLocationName|Sublocation|Location)$/i));
  add("medium", "Device serial numbers", pick(/SerialNumber|ImageUniqueID/i));
  add("medium", "Personal or owner names", pick(/^(Artist|Copyright|OwnerName|CameraOwnerName|Creator|Byline|Author)/i));
  if (fields.some((f) => f.category === "Embedded Thumbnail")) {
    risks.push({ level: "medium", title: "Embedded thumbnail", detail: "A small preview that may show the picture before cropping or edits." });
  }
  add("low", "Capture date and time", pick(/^(DateTaken|DateDigitized|DateModified|DateCreated)$/i));
  add("low", "Device and software details", pick(/^(Make|Model|Software|LensModel|CreatorTool)$/i));
  if (fields.some((f) => f.key === "Packet")) {
    risks.push({ level: "medium", title: "XMP data block", detail: "May contain edit history, names or location." });
  }
  return risks;
}

async function analyze(source: Blob): Promise<Analysis> {
  const blocks = await readBlocks(source);
  const fields: Field[] = [];
  const seen = new Set<string>();

  for (const [block, data] of Object.entries(blocks)) {
    if (!data || block === "errors") continue;
    // Some blocks (such as the user comment) arrive as one value, not as a set of tags.
    const single = typeof data !== "object" || ArrayBuffer.isView(data);
    for (const [rawKey, raw] of single ? [[block, data] as const] : Object.entries(data)) {
      const value = formatValue(rawKey, raw);
      if (!value) continue;
      const key = humanize(rawKey);
      const category = categorize(block, rawKey);
      const signature = `${category}|${key}|${value}`;
      if (seen.has(signature)) continue;
      seen.add(signature);
      fields.push({ id: `${block}.${rawKey}`, key, value, category });
    }
  }
  fields.sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category));

  const gps = readGps(blocks.gps);
  const get = (name: string) => fields.find((f) => f.key === name && f.category !== "Embedded Thumbnail")?.value ?? "";
  const make = get("Make");
  const model = get("Model");
  const camera = model.toLowerCase().startsWith(make.split(" ")[0].toLowerCase())
    ? model
    : `${make} ${model}`.trim();

  const highlights = [
    { label: "Camera", value: camera },
    { label: "Lens", value: get("Lens Model") },
    { label: "Aperture", value: get("F-Number") },
    { label: "Shutter", value: get("Exposure Time") },
    { label: "ISO", value: get("ISO") },
    { label: "Focal length", value: get("Focal Length") },
    { label: "Date taken", value: get("Date Taken") },
    { label: "Software", value: get("Software") },
  ].filter((h) => h.value);

  return { fields, gps, highlights, risks: findRisks(fields, gps) };
}

async function readThumbnail(file: Blob): Promise<Blob | null> {
  try {
    const data = await exifr.thumbnail(new Uint8Array(await file.arrayBuffer()));
    return data ? new Blob([new Uint8Array(data)], { type: "image/jpeg" }) : null;
  } catch {
    return null;
  }
}

async function sha256(file: Blob) {
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

/* ------------------------------------------------------------------ */
/* Metadata removal (lossless for JPEG, PNG and WebP)                  */
/* ------------------------------------------------------------------ */

function readOrientation(tiff: Bytes) {
  try {
    const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
    const le = tiff[0] === 0x49;
    const ifd = view.getUint32(4, le);
    const count = view.getUint16(ifd, le);
    for (let i = 0; i < count; i++) {
      const entry = ifd + 2 + i * 12;
      if (view.getUint16(entry, le) === 0x0112) return view.getUint16(entry + 8, le);
    }
  } catch {
    /* damaged EXIF: treat as normal orientation */
  }
  return 1;
}

/** A tiny TIFF block holding only Orientation, so cleaned photos do not turn sideways. */
function orientationTiff(orientation: number) {
  return new Uint8Array([
    0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0,
    0x12, 0x01, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0,
    0, 0, 0, 0,
  ]);
}

/** Zeroes the GPS directory in place. Throws if the EXIF block cannot be followed safely. */
function scrubGps(tiff: Bytes) {
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const le = tiff[0] === 0x49;
  const sizes = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
  const ifd0 = view.getUint32(4, le);
  const count = view.getUint16(ifd0, le);

  for (let i = 0; i < count; i++) {
    const entry = ifd0 + 2 + i * 12;
    if (view.getUint16(entry, le) !== 0x8825) continue;
    const gps = view.getUint32(entry + 8, le);
    const total = view.getUint16(gps, le);
    for (let j = 0; j < total; j++) {
      const e = gps + 2 + j * 12;
      const size = (sizes[view.getUint16(e + 2, le)] ?? 1) * view.getUint32(e + 4, le);
      if (size > 4) {
        const at = view.getUint32(e + 8, le);
        tiff.fill(0, at, at + size);
      }
      tiff.fill(0, e, e + 12);
    }
    view.setUint16(gps, 0, le);
  }
}

type CleanMode = "all" | "gps";

function cleanJpeg(b: Bytes, mode: CleanMode) {
  const out: Bytes[] = [];
  let orientation = 1;
  let pos = 2;

  while (pos + 1 < b.length) {
    if (b[pos] !== 0xff) throw new Error("Damaged JPEG");
    const marker = b[pos + 1];
    if (marker === 0xff) { pos++; continue; }
    if (marker === 0xd9) break; // anything after the end marker is dropped
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      out.push(b.subarray(pos, pos + 2));
      pos += 2;
      continue;
    }

    let end = pos + 2 + ((b[pos + 2] << 8) | b[pos + 3]);
    if (marker === 0xda) {
      while (end < b.length - 1) {
        const next = b[end + 1];
        if (b[end] === 0xff && next !== 0x00 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) break;
        end++;
      }
      if (end === b.length - 1) end = b.length;
    }

    let segment = b.subarray(pos, end);
    const tag = ascii(b, pos + 4, 28);
    const isExif = marker === 0xe1 && tag.startsWith("Exif\0");
    let keep = true;

    if (isExif) orientation = readOrientation(segment.subarray(10));

    if (mode === "all") {
      if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) {
        keep =
          (marker === 0xe0 && tag.startsWith("JFIF")) ||
          (marker === 0xe2 && tag.startsWith("ICC_PROFILE")) ||
          (marker === 0xee && tag.startsWith("Adobe"));
      }
    } else if (marker === 0xe1 && tag.startsWith("http://ns.adobe.com/")) {
      keep = false; // XMP can repeat the location
    } else if (marker === 0xe2 && tag.startsWith("MPF")) {
      keep = false;
    } else if (isExif) {
      segment = segment.slice();
      scrubGps(segment.subarray(10));
    }

    if (keep) out.push(segment);
    pos = end;
  }

  if (mode === "all" && orientation > 1 && orientation <= 8) {
    const tiff = orientationTiff(orientation);
    const app1 = concat([
      new Uint8Array([0xff, 0xe1, 0, tiff.length + 8, 0x45, 0x78, 0x69, 0x66, 0, 0]),
      tiff,
    ]);
    out.splice(out[0]?.[1] === 0xe0 ? 1 : 0, 0, app1);
  }

  return concat([b.subarray(0, 2), ...out, new Uint8Array([0xff, 0xd9])]);
}

const PNG_KEEP = new Set([
  "IHDR", "PLTE", "IDAT", "IEND", "tRNS", "cHRM", "gAMA", "iCCP", "sBIT", "sRGB",
  "cICP", "bKGD", "pHYs", "hIST", "sPLT", "acTL", "fcTL", "fdAT", "mDCv", "cLLi",
]);

function cleanPng(b: Bytes) {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Bytes[] = [b.subarray(0, 8)];
  let orientation = 1;
  let pos = 8;

  while (pos + 12 <= b.length) {
    const length = view.getUint32(pos);
    const type = ascii(b, pos + 4, 4);
    if (type === "eXIf") orientation = readOrientation(b.subarray(pos + 8, pos + 8 + length));
    if (PNG_KEEP.has(type)) out.push(b.subarray(pos, pos + 12 + length));
    pos += 12 + length;
    if (type === "IEND") break;
  }

  if (orientation > 1 && orientation <= 8) {
    const data = orientationTiff(orientation);
    const chunk = new Uint8Array(12 + data.length);
    const chunkView = new DataView(chunk.buffer);
    chunkView.setUint32(0, data.length);
    chunk.set([0x65, 0x58, 0x49, 0x66], 4);
    chunk.set(data, 8);
    chunkView.setUint32(8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
    out.splice(2, 0, chunk); // right after IHDR
  }
  return concat(out);
}

function cleanWebp(b: Bytes) {
  const keep = new Set(["VP8X", "ICCP", "ANIM", "ANMF", "ALPH", "VP8 ", "VP8L"]);
  const all = webpChunks(b);
  const exif = all.find((c) => c.type === "EXIF")?.data;
  const orientation = exif
    ? readOrientation(ascii(exif, 0, 4) === "Exif" ? exif.subarray(6) : exif)
    : 1;
  const chunks = all.filter((c) => keep.has(c.type));
  const header = chunks.find((c) => c.type === "VP8X");

  if (header) {
    header.data = header.data.slice();
    header.data[0] &= ~0x0c; // clear the EXIF and XMP flags
    if (orientation > 1 && orientation <= 8) {
      header.data[0] |= 0x08;
      chunks.push({ type: "EXIF", data: orientationTiff(orientation) });
    }
  }

  const body = concat(
    chunks.map(({ type, data }) => {
      const chunk = new Uint8Array(8 + data.length + (data.length % 2));
      chunk.set(Array.from(type, (c) => c.charCodeAt(0)), 0);
      new DataView(chunk.buffer).setUint32(4, data.length, true);
      chunk.set(data, 8);
      return chunk;
    })
  );
  const riff = concat([b.slice(0, 12), body]);
  new DataView(riff.buffer).setUint32(4, riff.length - 8, true);
  return riff;
}

/** Fallback for formats we cannot edit byte by byte: redraw the pixels into a new JPEG. */
async function reencode(file: Blob) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Export failed"))), "image/jpeg", 0.95)
  );
}

async function cleanImage(file: File, mode: CleanMode) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(bytes);
  const suffix = mode === "gps" ? "no-gps" : "clean";
  const named = (ext: string) => `${baseName(file.name)}-${suffix}.${ext}`;

  if (mode === "gps" && kind !== "jpeg") throw new Error("GPS-only removal works with JPEG files.");
  if (ascii(bytes, 0, 3) === "GIF") throw new Error("GIF cleaning is not supported.");

  if (kind === "jpeg") return { name: named("jpg"), blob: new Blob([cleanJpeg(bytes, mode)], { type: "image/jpeg" }), lossless: true };
  if (kind === "png") return { name: named("png"), blob: new Blob([cleanPng(bytes)], { type: "image/png" }), lossless: true };
  if (kind === "webp") return { name: named("webp"), blob: new Blob([cleanWebp(bytes)], { type: "image/webp" }), lossless: true };

  try {
    return { name: named("jpg"), blob: await reencode(file), lossless: false };
  } catch {
    throw new Error("Your browser cannot open this format, so it cannot be cleaned here.");
  }
}

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Quotes a CSV cell and stops spreadsheet apps from running metadata as a formula. */
function csvCell(value: string) {
  const risky = /^[=+\-@\t\r]/.test(value) && !/^[+-]?\d+(\.\d+)?$/.test(value);
  return `"${(risky ? `'${value}` : value).replace(/"/g, '""')}"`;
}

function toCsv(rows: string[][]) {
  return new Blob(["﻿", rows.map((r) => r.map(csvCell).join(",")).join("\r\n")], {
    type: "text/csv;charset=utf-8",
  });
}

function printReport(title: string, fields: Field[]) {
  const esc = (s: string) =>
    s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const rows = CATEGORIES.map((category) => {
    const items = fields.filter((f) => f.category === category);
    if (!items.length) return "";
    return `<tr><th colspan="2">${esc(category)}</th></tr>${items
      .map((f) => `<tr><td>${esc(f.key)}</td><td>${esc(f.value)}</td></tr>`)
      .join("")}`;
  }).join("");

  const frame = document.createElement("iframe");
  frame.style.cssText = "position:fixed;width:0;height:0;border:0";
  frame.srcdoc = `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font:12px/1.5 system-ui,sans-serif;color:#222}h1{font-size:18px;color:#e64a14}
    table{width:100%;border-collapse:collapse;table-layout:fixed}
    th{text-align:left;padding:14px 6px 6px;border-bottom:2px solid #ff5a1f}
    td{padding:5px 6px;border-bottom:1px solid #eee;vertical-align:top;overflow-wrap:anywhere}
    td:first-child{width:32%;color:#666}</style><h1>${esc(title)}</h1><table>${rows}</table>`;
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    window.setTimeout(() => frame.remove(), 60000);
  };
  document.body.appendChild(frame);
}

/**
 * Builds an A4 PDF report without any library. Pages are drawn on a canvas, so text in
 * any language (Hindi, Chinese, Arabic and so on) comes out correctly.
 */
async function makePdf(title: string, fields: Field[]) {
  const W = 595, H = 842, M = 40, SCALE = 2.5, KEY_W = 150, LINE = 13;
  const pages: HTMLCanvasElement[] = [];
  let ctx!: CanvasRenderingContext2D;
  let y = 0;

  const font = (size: number, weight = 400) => {
    ctx.font = `${weight} ${size}px system-ui, -apple-system, "Segoe UI", Arial, sans-serif`;
  };
  const newPage = () => {
    const canvas = document.createElement("canvas");
    canvas.width = W * SCALE;
    canvas.height = H * SCALE;
    ctx = canvas.getContext("2d")!;
    ctx.scale(SCALE, SCALE);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, W, H);
    pages.push(canvas);
    y = M;
  };
  const room = (height: number) => {
    if (y + height > H - M) newPage();
  };
  const wrap = (text: string, width: number) => {
    const lines: string[] = [];
    for (const paragraph of text.split(/\r?\n/)) {
      let line = "";
      for (const word of paragraph.split(/(\s+)/)) {
        if (ctx.measureText(line + word).width <= width) {
          line += word;
          continue;
        }
        if (line.trim()) lines.push(line.trimEnd());
        line = "";
        // Break very long words such as URLs or hashes.
        for (const char of Array.from(word.trimStart())) {
          if (ctx.measureText(line + char).width > width) {
            lines.push(line);
            line = "";
          }
          line += char;
        }
      }
      lines.push(line);
    }
    return lines;
  };

  newPage();
  ctx.textBaseline = "top";
  font(17, 800);
  ctx.fillStyle = "#e64a14";
  for (const line of wrap(title, W - M * 2)) {
    ctx.fillText(line, M, y);
    y += 22;
  }

  for (const category of CATEGORIES) {
    const items = fields.filter((f) => f.category === category);
    if (!items.length) continue;
    room(60); // keep a heading together with its first row
    y += 14;
    ctx.textBaseline = "top";
    font(11.5, 800);
    ctx.fillStyle = "#1c1b1f";
    ctx.fillText(category, M, y);
    ctx.fillStyle = "#ff5a1f";
    ctx.fillRect(M, y + 17, W - M * 2, 1.5);
    y += 24;

    for (const field of items) {
      font(9.5, 600);
      const keys = wrap(field.key, KEY_W - 10);
      font(9.5);
      const values = wrap(field.value, W - M * 2 - KEY_W);
      for (let i = 0; i < Math.max(keys.length, values.length); i++) {
        room(LINE);
        ctx.textBaseline = "top";
        font(9.5, 600);
        ctx.fillStyle = "#66636a";
        ctx.fillText(keys[i] ?? "", M, y);
        font(9.5);
        ctx.fillStyle = "#1c1b1f";
        ctx.fillText(values[i] ?? "", M + KEY_W, y);
        y += LINE;
      }
      ctx.fillStyle = "#eeecea";
      ctx.fillRect(M, y + 2, W - M * 2, 0.7);
      y += 7;
    }
  }

  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (chunk: string | Uint8Array) => {
    const bytes = typeof chunk === "string" ? encoder.encode(chunk) : chunk;
    parts.push(bytes);
    length += bytes.length;
  };
  const object = (id: number, dictionary: string, stream?: Uint8Array) => {
    offsets[id] = length;
    push(`${id} 0 obj\n${dictionary}\n`);
    if (stream) {
      push("stream\n");
      push(stream);
      push("\nendstream\n");
    }
    push("endobj\n");
  };

  push("%PDF-1.4\n");
  object(1, "<< /Type /Catalog /Pages 2 0 R >>");
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`);

  for (let i = 0; i < pages.length; i++) {
    const id = 3 + i * 3;
    const blob = await new Promise<Blob>((resolve, reject) =>
      pages[i].toBlob((b) => (b ? resolve(b) : reject(new Error("PDF failed"))), "image/jpeg", 0.92)
    );
    const image = new Uint8Array(await blob.arrayBuffer());
    const draw = encoder.encode(`q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`);
    object(id, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Contents ${id + 1} 0 R /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> >>`);
    object(id + 1, `<< /Length ${draw.length} >>`, draw);
    object(id + 2, `<< /Type /XObject /Subtype /Image /Width ${pages[i].width} /Height ${pages[i].height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.length} >>`, image);
  }

  const xref = length;
  push(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
  for (let id = 1; id < offsets.length; id++) push(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  push(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);

  return new Blob(parts as BlobPart[], { type: "application/pdf" });
}

/** Minimal uncompressed ZIP writer (images are already compressed). */
async function makeZip(files: { name: string; blob: Blob }[]) {
  const encoder = new TextEncoder();
  const parts: Bytes[] = [];
  const directory: Bytes[] = [];
  const used = new Set<string>();
  let offset = 0;

  for (const file of files) {
    let name = file.name;
    for (let n = 2; used.has(name); n++) name = file.name.replace(/(\.[^.]+)?$/, `-${n}$1`);
    used.add(name);

    const nameBytes = encoder.encode(name);
    const data = new Uint8Array(await file.blob.arrayBuffer());
    const crc = crc32(data);

    const local = new Uint8Array(30);
    const l = new DataView(local.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(6, 0x0800, true);
    l.setUint16(12, 0x21, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, data.length, true);
    l.setUint32(22, data.length, true);
    l.setUint16(26, nameBytes.length, true);

    const central = new Uint8Array(46);
    const c = new DataView(central.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    central.set(local.subarray(4, 30), 6);
    c.setUint32(42, offset, true);

    parts.push(local, nameBytes, data);
    directory.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }

  const size = directory.reduce((n, p) => n + p.length, 0);
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, size, true);
  e.setUint32(16, offset, true);

  return new Blob([...parts, ...directory, end] as BlobPart[], { type: "application/zip" });
}

/* ================================================================== */
/* Styles                                                             */
/* ================================================================== */

const styles = `
.ev{--ev-brand:#ff5a1f;--ev-brand-dark:#e64a14;
  --ev-text:var(--foreground,#1c1b1f);--ev-card:var(--card,#fff);
  --ev-line:var(--border,#e8e6e4);--ev-muted:color-mix(in srgb,var(--ev-text) 62%,transparent);
  --ev-soft:color-mix(in srgb,var(--ev-brand) 7%,var(--ev-card));
  display:grid;gap:20px;color:var(--ev-text);text-align:left}
.ev *{box-sizing:border-box}
.ev h2,.ev h3,.ev p{margin:0;padding:0;color:inherit}
.ev h2{font-size:20px;font-weight:800;letter-spacing:-.01em}
.ev h3{font-size:14px;font-weight:800}
.ev p{font-size:13px;line-height:1.6;color:var(--ev-muted)}
.ev svg{width:18px;height:18px;flex:none}

.ev-hero{position:relative;overflow:hidden;border-radius:20px;padding:26px;
  background:linear-gradient(135deg,var(--ev-brand),var(--ev-brand-dark));color:#fff;
  box-shadow:0 18px 40px -22px var(--ev-brand-dark)}
.ev .ev-hero h2{font-size:23px;color:#fff}
.ev .ev-hero p{color:rgba(255,255,255,.92)}
.ev-drop{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;
  width:100%;min-height:190px;margin-top:18px;padding:24px;cursor:pointer;text-align:center;
  border:2px dashed rgba(255,255,255,.7);border-radius:15px;background:rgba(255,255,255,.12);
  color:#fff;font:inherit;transition:background .2s,transform .2s}
.ev-drop:hover,.ev-drop.is-over{background:rgba(255,255,255,.22);transform:translateY(-2px)}
.ev-drop strong{font-size:16px}
.ev-drop small{font-size:12px;opacity:.92}
.ev-drop-icon{display:grid;place-items:center;width:52px;height:52px;border-radius:50%;background:#fff;color:var(--ev-brand-dark)}
.ev .ev-drop-icon svg{width:26px;height:26px}
.ev-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.ev-chips span{display:flex;align-items:center;gap:6px;padding:6px 11px;border-radius:30px;background:rgba(0,0,0,.14);font-size:12px;font-weight:600}
.ev .ev-chips svg{width:14px;height:14px}

.ev-card{border:1px solid var(--ev-line);border-radius:18px;background:var(--ev-card);padding:20px;
  box-shadow:0 10px 30px -24px rgba(0,0,0,.35);min-width:0}
.ev-row{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px}
.ev-actions{display:flex;flex-wrap:wrap;gap:8px}
.ev-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:40px;padding:0 14px;
  border:1px solid var(--ev-line);border-radius:10px;background:var(--ev-card);color:var(--ev-text);
  font:inherit;font-size:12.5px;font-weight:700;cursor:pointer;text-decoration:none;white-space:nowrap;
  transition:border-color .15s,background .15s,color .15s}
.ev-btn:hover:not(:disabled){border-color:var(--ev-brand);color:var(--ev-brand-dark);background:var(--ev-soft)}
.ev-btn:disabled{opacity:.5;cursor:not-allowed}
.ev-btn.is-primary{border-color:transparent;color:#fff;background:linear-gradient(135deg,var(--ev-brand),var(--ev-brand-dark))}
.ev-btn.is-primary:hover:not(:disabled){color:#fff;background:var(--ev-brand-dark)}
.ev button:focus-visible,.ev a:focus-visible,.ev input:focus-visible{outline:3px solid var(--ev-brand);outline-offset:2px}

.ev-strip{display:flex;gap:10px;overflow-x:auto;padding:4px 2px 8px;margin-top:12px}
.ev-thumb{position:relative;flex:none;width:92px}
.ev-thumb>button:first-child{display:grid;place-items:center;width:92px;height:78px;padding:0;overflow:hidden;cursor:pointer;
  border:2px solid var(--ev-line);border-radius:12px;background:var(--ev-soft);color:var(--ev-muted);font:inherit;font-size:11px;font-weight:800}
.ev-thumb.is-active>button:first-child{border-color:var(--ev-brand);box-shadow:0 0 0 3px color-mix(in srgb,var(--ev-brand) 25%,transparent)}
.ev-thumb img{width:100%;height:100%;object-fit:cover}
.ev-thumb small{display:block;margin-top:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;color:var(--ev-muted)}
.ev-x{position:absolute;top:-4px;right:-4px;display:grid;place-items:center;width:22px;height:22px;padding:0;
  border:0;border-radius:50%;background:#222;color:#fff;cursor:pointer}
.ev .ev-x svg{width:12px;height:12px}

.ev-top{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.25fr);gap:20px;align-items:start}
.ev-preview{display:grid;place-items:center;min-height:230px;overflow:hidden;border-radius:12px;background:var(--ev-soft)}
.ev-preview img{display:block;max-width:100%;max-height:340px}
.ev-preview span{padding:20px;text-align:center;font-size:13px;color:var(--ev-muted)}
.ev-name{margin-top:12px!important;font-weight:800;font-size:14px;overflow-wrap:anywhere;color:var(--ev-text)!important}
.ev-tiles{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px;margin-top:14px}
.ev-tile{padding:12px;border-radius:12px;background:var(--ev-soft);border:1px solid color-mix(in srgb,var(--ev-brand) 18%,transparent);min-width:0}
.ev-tile small{display:block;font-size:10.5px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;color:var(--ev-muted)}
.ev-tile strong{display:block;margin-top:4px;font-size:13.5px;overflow-wrap:anywhere}

.ev-tabs{display:flex;gap:6px;overflow-x:auto;padding:6px;border-radius:14px;border:1px solid var(--ev-line);background:var(--ev-card)}
.ev-tabs button{flex:1;display:flex;align-items:center;justify-content:center;gap:8px;min-height:42px;padding:0 14px;border:0;
  border-radius:10px;background:transparent;color:var(--ev-muted);font:inherit;font-size:13px;font-weight:800;cursor:pointer;white-space:nowrap}
.ev-tabs button[aria-selected=true]{color:#fff;background:linear-gradient(135deg,var(--ev-brand),var(--ev-brand-dark))}

.ev-search{width:100%;margin-top:14px;padding:12px 14px;border:1px solid var(--ev-line);border-radius:11px;background:transparent;color:inherit;font:inherit;font-size:14px}
.ev-filters{display:flex;gap:7px;flex-wrap:wrap;margin:12px 0}
.ev-filters button{padding:6px 12px;border:1px solid var(--ev-line);border-radius:30px;background:transparent;color:inherit;font:inherit;font-size:12px;font-weight:700;cursor:pointer}
.ev-filters button[aria-pressed=true]{border-color:var(--ev-brand);background:var(--ev-brand);color:#fff}
.ev-group{overflow:hidden;margin-top:10px;border:1px solid var(--ev-line);border-radius:12px}
.ev-group-head{display:flex;justify-content:space-between;align-items:center;width:100%;min-height:46px;padding:10px 14px;border:0;
  background:var(--ev-soft);color:inherit;font:inherit;font-size:13px;font-weight:800;cursor:pointer;text-align:left}
.ev-group-head em{font-style:normal;font-size:11px;font-weight:700;color:var(--ev-brand-dark)}
.ev-field{display:grid;grid-template-columns:minmax(130px,.8fr) minmax(0,1.5fr) 32px;gap:12px;align-items:start;
  padding:10px 14px;border-top:1px solid var(--ev-line);font-size:12.5px;line-height:1.55}
.ev-field b{font-weight:700;color:var(--ev-muted);overflow-wrap:anywhere}
.ev-field span{overflow-wrap:anywhere;white-space:pre-wrap;max-height:140px;overflow:auto}
.ev-icon{display:grid;place-items:center;width:30px;height:26px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--ev-muted);cursor:pointer}
.ev-icon:hover{background:var(--ev-soft);color:var(--ev-brand-dark)}
.ev .ev-icon svg{width:15px;height:15px}

.ev-risk{display:flex;gap:12px;align-items:flex-start;margin-top:10px;padding:12px 14px;border:1px solid var(--ev-line);border-left:4px solid;border-radius:11px}
.ev-risk.high{border-left-color:#d92d20}.ev-risk.medium{border-left-color:#f79009}.ev-risk.low{border-left-color:#8a8f98}
.ev-risk div{min-width:0}.ev-risk strong{display:block;font-size:13px}
.ev-risk small{display:block;margin-top:3px;font-size:12px;color:var(--ev-muted);overflow-wrap:anywhere}
.ev-badge{margin-left:auto;padding:3px 9px;border-radius:20px;background:var(--ev-soft);font-size:10px;font-weight:800;text-transform:uppercase}
.ev-clean{margin-top:16px;padding:16px;border-radius:14px;background:var(--ev-soft)}
.ev-clean .ev-actions{margin-top:12px}
.ev-hidden-thumb{display:block;max-width:180px;margin-top:12px;border-radius:10px;border:1px solid var(--ev-line)}
.ev-map{width:100%;height:320px;margin-top:14px;border:0;border-radius:12px}
.ev-empty{padding:34px 12px;text-align:center;font-size:13px;color:var(--ev-muted)}
.ev-spinner{width:26px;height:26px;margin:0 auto 10px;border-radius:50%;border:3px solid color-mix(in srgb,var(--ev-brand) 25%,transparent);border-top-color:var(--ev-brand);animation:ev-spin .8s linear infinite}
@keyframes ev-spin{to{transform:rotate(360deg)}}
.ev-toast{position:fixed;left:50%;bottom:22px;z-index:9999;transform:translateX(-50%);width:max-content;max-width:calc(100vw - 32px);
  padding:12px 18px;border-radius:12px;background:#1d1c1f;color:#fff;font-size:13px;font-weight:600;line-height:1.5;box-shadow:0 14px 34px rgba(0,0,0,.3)}
.ev-toast.is-error{background:#b42318}

@media (max-width:720px){
  .ev-hero,.ev-card{padding:16px}
  .ev-top{grid-template-columns:minmax(0,1fr)}
  .ev-field{grid-template-columns:minmax(0,1fr) 32px;gap:2px 8px}
  .ev-field b{grid-column:1}.ev-field span{grid-column:1}
  .ev-field button{grid-column:2;grid-row:1/span 2}
  .ev-actions .ev-btn{flex:1 1 140px}
}
@media (prefers-reduced-motion:reduce){.ev *{animation:none!important;transition:none!important}}
`;

/* ================================================================== */
/* Component                                                          */
/* ================================================================== */

type Entry = {
  id: string;
  file: File;
  url: string;
  state: "loading" | "ready" | "error";
  data?: Analysis;
  kind?: Kind;
  thumbUrl?: string;
  dimensions?: { width: number; height: number };
  hash?: string;
  previewFailed?: boolean;
};

type Tab = "metadata" | "privacy" | "location";

const PATHS = {
  upload: "M12 16V4m0 0L7 9m5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3zm-3 9l2 2 4-4",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  close: "M6 6l12 12M18 6L6 18",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  pin: "M12 21s-7-6-7-11a7 7 0 1 1 14 0c0 5-7 11-7 11zm0-8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z",
  down: "M12 4v12m0 0l-5-5m5 5l5-5M5 20h14",
};

function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

export default function EXIFMetadataViewer() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [activeId, setActiveId] = useState("");
  const [tab, setTab] = useState<Tab>("metadata");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("All");
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [showMap, setShowMap] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ text: string; error?: boolean } | null>(null);

  const inputRef = useRef<HTMLInputElement>(null);
  const entriesRef = useRef<Entry[]>([]);
  entriesRef.current = entries;

  const active = entries.find((e) => e.id === activeId) ?? entries[0];
  const data = active?.data;

  const notify = (text: string, error = false) => setToast({ text, error });

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), toast.error ? 6000 : 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const release = (entry: Entry) => {
    URL.revokeObjectURL(entry.url);
    if (entry.thumbUrl) URL.revokeObjectURL(entry.thumbUrl);
  };

  useEffect(() => () => entriesRef.current.forEach(release), []);

  const update = (id: string, patch: Partial<Entry>) =>
    setEntries((list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  const addFiles = useCallback(async (incoming: File[]) => {
    if (!incoming.length) return;
    const valid = incoming.filter((f) => isImage(f) && f.size <= MAX_FILE_SIZE);
    const room = MAX_FILES - entriesRef.current.length;
    const accepted = valid.slice(0, Math.max(room, 0));
    const skipped = incoming.length - accepted.length;
    if (skipped) {
      notify(
        `${skipped} file(s) skipped. Images only, up to ${formatBytes(MAX_FILE_SIZE)} each and ${MAX_FILES} at a time.`,
        true
      );
    }
    if (!accepted.length) return;

    const added: Entry[] = accepted.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      file,
      url: URL.createObjectURL(file),
      state: "loading",
    }));
    entriesRef.current = [...entriesRef.current, ...added];
    setEntries((list) => [...list, ...added]);
    setActiveId(added[0].id);
    setSearch("");
    setCategory("All");
    setShowMap(false);

    // One at a time keeps memory use low for large batches.
    for (const entry of added) {
      if (!entriesRef.current.some((e) => e.id === entry.id)) continue;
      try {
        const result = await analyze(entry.file);
        const head = new Uint8Array(await entry.file.slice(0, 16).arrayBuffer());
        const thumb = await readThumbnail(entry.file);
        if (!entriesRef.current.some((e) => e.id === entry.id)) continue;
        update(entry.id, {
          state: "ready",
          data: result,
          kind: sniff(head),
          thumbUrl: thumb ? URL.createObjectURL(thumb) : undefined,
        });
      } catch {
        update(entry.id, { state: "error" });
      }
    }
  }, []);

  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? []);
      if (files.length) {
        event.preventDefault();
        addFiles(files);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [addFiles]);

  const removeEntry = (id: string) => {
    const entry = entries.find((e) => e.id === id);
    if (entry) release(entry);
    setEntries((list) => list.filter((e) => e.id !== id));
  };

  const clearAll = () => {
    entries.forEach(release);
    entriesRef.current = [];
    setEntries([]);
  };

  const select = (id: string) => {
    setActiveId(id);
    setShowMap(false);
    setCategory("All");
  };

  const copy = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify(message);
    } catch {
      notify("Could not copy. Check your browser permissions.", true);
    }
  };

  const exportCsv = () => {
    if (!active || !data) return;
    download(
      toCsv([["Category", "Field", "Value"], ...data.fields.map((f) => [f.category, f.key, f.value])]),
      `${baseName(active.file.name)}-metadata.csv`
    );
  };

  const exportJson = () => {
    if (!active || !data) return;
    const grouped: Record<string, Record<string, string>> = {};
    data.fields.forEach((f) => {
      const group = (grouped[f.category] ??= {});
      let key = f.key;
      for (let n = 2; key in group; n++) key = `${f.key} (${n})`;
      group[key] = f.value;
    });
    const report = {
      file: { name: active.file.name, size: active.file.size, type: active.file.type },
      location: data.gps,
      metadata: grouped,
    };
    download(
      new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
      `${baseName(active.file.name)}-metadata.json`
    );
  };

  const exportPdf = async () => {
    if (!active || !data) return;
    setBusy(true);
    try {
      const pdf = await makePdf(`Metadata report: ${active.file.name}`, data.fields);
      download(pdf, `${baseName(active.file.name)}-metadata.pdf`);
    } catch {
      notify("Could not create the PDF. Try the Print button instead.", true);
    } finally {
      setBusy(false);
    }
  };

  const exportAll = () => {
    const rows = entries.flatMap((e) =>
      (e.data?.fields ?? []).map((f) => [e.file.name, f.category, f.key, f.value])
    );
    if (!rows.length) return notify("No metadata to export yet.", true);
    download(toCsv([["File", "Category", "Field", "Value"], ...rows]), "all-images-metadata.csv");
  };

  const clean = async (mode: CleanMode) => {
    if (!active) return;
    setBusy(true);
    try {
      const result = await cleanImage(active.file, mode);
      const check = await analyze(result.blob);
      const sensitive = check.risks.filter((r) => mode === "all" || r.level === "high");
      download(result.blob, result.name);
      if (sensitive.length) {
        notify(`Downloaded, but some data remains: ${sensitive.map((r) => r.title).join(", ")}.`, true);
      } else {
        notify(
          mode === "gps"
            ? "Downloaded. Checked: no location found in the new file."
            : `Downloaded. Checked: no private data found${result.lossless ? ", image quality unchanged" : " (re-saved as JPEG)"}.`
        );
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not clean this image.", true);
    } finally {
      setBusy(false);
    }
  };

  const cleanAll = async () => {
    setBusy(true);
    const done: { name: string; blob: Blob }[] = [];
    let failed = 0;
    for (const entry of entries) {
      try {
        done.push(await cleanImage(entry.file, "all"));
      } catch {
        failed++;
      }
    }
    try {
      if (done.length) download(await makeZip(done), "clean-images.zip");
      notify(
        `${done.length} cleaned image(s) zipped${failed ? `, ${failed} could not be cleaned` : ""}.`,
        failed > 0
      );
    } catch {
      notify("Could not create the ZIP file. Try fewer images.", true);
    } finally {
      setBusy(false);
    }
  };

  const query = search.trim().toLowerCase();
  const available = CATEGORIES.filter((c) => data?.fields.some((f) => f.category === c));
  const visible: Field[] = (data?.fields ?? []).filter(
    (f) =>
      (category === "All" || f.category === category) &&
      (!query || f.key.toLowerCase().includes(query) || f.value.toLowerCase().includes(query))
  );

  const size = active?.dimensions;
  const basics: { label: string; value: string }[] = active
    ? [
        { label: "File size", value: formatBytes(active.file.size) },
        { label: "File type", value: active.file.type || active.file.name.split(".").pop()!.toUpperCase() },
      ]
    : [];
  if (size) {
    const d = gcd(size.width, size.height);
    basics.push(
      { label: "Dimensions", value: `${size.width} × ${size.height}` },
      { label: "Megapixels", value: `${((size.width * size.height) / 1e6).toFixed(1)} MP` },
      {
        label: "Aspect ratio",
        value: size.width / d <= 32 ? `${size.width / d}:${size.height / d}` : `${(size.width / size.height).toFixed(2)}:1`,
      }
    );
  }

  // Other formats can only be cleaned if the browser can draw them (GIF would lose animation).
  const canClean =
    !!active && (active.kind !== "other" || (!active.previewFailed && !/\.gif$/i.test(active.file.name)));
  const highRisk = data?.risks.some((r) => r.level === "high");
  const gps = data?.gps;

  return (
    <div
      className="ev"
      onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      <style dangerouslySetInnerHTML={{ __html: styles }} />

      <section className="ev-hero">
        <h2>EXIF Viewer &amp; Metadata Remover</h2>
        <p>See the camera, date and location data hidden in your photos, then remove it.</p>
        <button type="button" className={`ev-drop${dragOver ? " is-over" : ""}`} onClick={() => inputRef.current?.click()}>
          <span className="ev-drop-icon"><Icon name="upload" /></span>
          <strong>Choose images or drag them here</strong>
          <small>
            You can also paste with Ctrl/⌘ + V · JPG, PNG, WebP, HEIC, AVIF, TIFF, RAW ·
            up to {MAX_FILES} files, {MAX_FILE_SIZE / 1024 / 1024} MB each
          </small>
        </button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            addFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <div className="ev-chips">
          <span><Icon name="shield" />Files are not uploaded</span>
          <span><Icon name="list" />Batch processing</span>
          <span><Icon name="down" />CSV, JSON, PDF export</span>
        </div>
      </section>

      {entries.length > 0 && (
        <section className="ev-card">
          <div className="ev-row">
            <h3>Your images ({entries.length})</h3>
            <div className="ev-actions">
              {entries.length > 1 && (
                <>
                  <button type="button" className="ev-btn" onClick={exportAll}>Export all CSV</button>
                  <button type="button" className="ev-btn is-primary" onClick={cleanAll} disabled={busy}>
                    {busy ? "Working..." : "Clean all (ZIP)"}
                  </button>
                </>
              )}
              <button type="button" className="ev-btn" onClick={clearAll}>Clear all</button>
            </div>
          </div>
          <div className="ev-strip">
            {entries.map((e) => (
              <div key={e.id} className={`ev-thumb${e.id === active?.id ? " is-active" : ""}`}>
                <button type="button" onClick={() => select(e.id)} aria-label={`Show ${e.file.name}`}>
                  {e.previewFailed ? (
                    e.file.name.split(".").pop()?.toUpperCase()
                  ) : (
                    <img src={e.url} alt="" onError={() => update(e.id, { previewFailed: true })} />
                  )}
                </button>
                <button type="button" className="ev-x" onClick={() => removeEntry(e.id)} aria-label={`Remove ${e.file.name}`}>
                  <Icon name="close" />
                </button>
                <small title={e.file.name}>{e.file.name}</small>
              </div>
            ))}
          </div>
        </section>
      )}

      {active && (
        <>
          <section className="ev-card ev-top">
            <div>
              <div className="ev-preview">
                {active.previewFailed ? (
                  <span>Your browser cannot preview this format. Its metadata is still read.</span>
                ) : (
                  <img
                    key={active.id}
                    src={active.url}
                    alt={`Preview of ${active.file.name}`}
                    onLoad={(e) =>
                      update(active.id, {
                        dimensions: { width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight },
                      })
                    }
                    onError={() => update(active.id, { previewFailed: true })}
                  />
                )}
              </div>
              <p className="ev-name">{active.file.name}</p>
              {active.hash ? (
                <p style={{ overflowWrap: "anywhere" }}>SHA-256: {active.hash}</p>
              ) : (
                <button
                  type="button"
                  className="ev-btn"
                  style={{ marginTop: 8 }}
                  onClick={async () => {
                    try {
                      update(active.id, { hash: await sha256(active.file) });
                    } catch {
                      notify("Fingerprint needs a secure (HTTPS) page.", true);
                    }
                  }}
                >
                  Get file fingerprint (SHA-256)
                </button>
              )}
            </div>
            <div>
              <h3>Quick summary</h3>
              <div className="ev-tiles">
                {[...(data?.highlights ?? []), ...basics].map((item) => (
                  <div className="ev-tile" key={item.label}>
                    <small>{item.label}</small>
                    <strong>{item.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <div className="ev-tabs" role="tablist">
            {([
              ["metadata", "list", `Metadata${data ? ` (${data.fields.length})` : ""}`],
              ["privacy", "shield", `Privacy & clean${data?.risks.length ? ` (${data.risks.length})` : ""}`],
              ["location", "pin", `Location${gps ? " ●" : ""}`],
            ] as const).map(([id, icon, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                <Icon name={icon} />{label}
              </button>
            ))}
          </div>

          <section className="ev-card" role="tabpanel">
            {active.state === "loading" && (
              <div className="ev-empty"><div className="ev-spinner" />Reading metadata...</div>
            )}

            {active.state === "error" && (
              <div className="ev-empty">
                Could not read this file. It may be damaged or use an unsupported format.
              </div>
            )}

            {data && tab === "metadata" && (
              data.fields.length === 0 ? (
                <div className="ev-empty">
                  No readable metadata found. Social apps and screenshots usually remove it.
                </div>
              ) : (
                <>
                  <div className="ev-actions">
                    <button type="button" className="ev-btn"
                      onClick={() => copy(data.fields.map((f) => `${f.key}: ${f.value}`).join("\n"), "All metadata copied.")}>
                      <Icon name="copy" />Copy all
                    </button>
                    <button type="button" className="ev-btn is-primary" onClick={exportCsv}><Icon name="down" />CSV</button>
                    <button type="button" className="ev-btn" onClick={exportJson}><Icon name="down" />JSON</button>
                    <button type="button" className="ev-btn" onClick={exportPdf} disabled={busy}>
                      <Icon name="down" />PDF
                    </button>
                    <button type="button" className="ev-btn"
                      onClick={() => printReport(`Metadata report: ${active.file.name}`, data.fields)}>
                      Print
                    </button>
                    <button type="button" className="ev-btn"
                      onClick={() => setCollapsed(collapsed.length ? [] : available)}>
                      {collapsed.length ? "Expand all" : "Collapse all"}
                    </button>
                  </div>

                  <input className="ev-search" type="search" value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search fields or values..." aria-label="Search metadata" />

                  <div className="ev-filters">
                    {["All", ...available].map((c) => (
                      <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button>
                    ))}
                  </div>

                  {available.map((group) => {
                    const items = visible.filter((f) => f.category === group);
                    if (!items.length) return null;
                    const open = !!query || category !== "All" || !collapsed.includes(group);
                    return (
                      <div className="ev-group" key={group}>
                        <button type="button" className="ev-group-head" aria-expanded={open}
                          onClick={() =>
                            setCollapsed((list) =>
                              list.includes(group) ? list.filter((g) => g !== group) : [...list, group]
                            )
                          }>
                          {group}
                          <em>{items.length} {items.length === 1 ? "field" : "fields"} {open ? "−" : "+"}</em>
                        </button>
                        {open && items.map((f) => (
                          <div className="ev-field" key={f.id}>
                            <b>{f.key}</b>
                            <span>{f.value}</span>
                            <button type="button" className="ev-icon" aria-label={`Copy ${f.key}`}
                              onClick={() => copy(f.value, `${f.key} copied.`)}>
                              <Icon name="copy" />
                            </button>
                          </div>
                        ))}
                      </div>
                    );
                  })}
                  {!visible.length && <div className="ev-empty">No fields match your search.</div>}
                </>
              )
            )}

            {data && tab === "privacy" && (
              <>
                <h3>
                  {!data.risks.length
                    ? "No private data detected"
                    : highRisk
                      ? "High risk: this photo can reveal where you were"
                      : "Check these details before sharing"}
                </h3>
                {data.risks.map((r) => (
                  <div className={`ev-risk ${r.level}`} key={r.title}>
                    <div>
                      <strong>{r.title}</strong>
                      <small>{r.detail}</small>
                    </div>
                    <span className="ev-badge">{r.level}</span>
                  </div>
                ))}
                {active.thumbUrl && (
                  <img className="ev-hidden-thumb" src={active.thumbUrl} alt="Thumbnail hidden inside the file" />
                )}
                <div className="ev-clean">
                  <h3>Download a safe copy</h3>
                  <p>
                    JPG, PNG and WebP are cleaned without re-compressing. Color profile and rotation are kept.
                    Other formats are re-saved as JPG if your browser can open them. Extra embedded images,
                    such as motion photo video or HDR data, are removed. Your original is not changed.
                  </p>
                  {!canClean ? (
                    <p style={{ marginTop: 10 }}>
                      <strong>This format cannot be cleaned in your browser.</strong> Export the photo as JPG
                      from your gallery or editor, then add it here.
                    </p>
                  ) : (
                  <div className="ev-actions">
                      <button type="button" className="ev-btn is-primary" disabled={busy} onClick={() => clean("all")}>
                        <Icon name="shield" />{busy ? "Working..." : "Remove all metadata"}
                      </button>
                      {active.kind === "jpeg" && gps && (
                        <button type="button" className="ev-btn" disabled={busy} onClick={() => clean("gps")}>
                          <Icon name="pin" />Remove location only
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}

            {data && tab === "location" && (
              !gps ? (
                <div className="ev-empty">This image has no GPS coordinates.</div>
              ) : (
                <>
                  <div className="ev-tiles" style={{ marginTop: 0 }}>
                    <div className="ev-tile"><small>Latitude</small><strong>{gps.lat.toFixed(6)}</strong></div>
                    <div className="ev-tile"><small>Longitude</small><strong>{gps.lng.toFixed(6)}</strong></div>
                    {gps.altitude !== undefined && (
                      <div className="ev-tile"><small>Altitude</small><strong>{gps.altitude.toFixed(1)} m</strong></div>
                    )}
                  </div>
                  <div className="ev-actions" style={{ marginTop: 14 }}>
                    <button type="button" className="ev-btn"
                      onClick={() => copy(`${gps.lat.toFixed(6)}, ${gps.lng.toFixed(6)}`, "Coordinates copied.")}>
                      <Icon name="copy" />Copy
                    </button>
                    <a className="ev-btn" target="_blank" rel="noopener noreferrer"
                      href={`https://www.google.com/maps?q=${gps.lat},${gps.lng}`}>
                      Open in Google Maps
                    </a>
                    {!showMap && (
                      <button type="button" className="ev-btn is-primary" onClick={() => setShowMap(true)}>
                        <Icon name="pin" />Show map
                      </button>
                    )}
                  </div>
                  {showMap ? (
                    <iframe
                      className="ev-map"
                      title="Photo location"
                      src={`https://www.openstreetmap.org/export/embed.html?bbox=${gps.lng - 0.01}%2C${gps.lat - 0.006}%2C${gps.lng + 0.01}%2C${gps.lat + 0.006}&layer=mapnik&marker=${gps.lat}%2C${gps.lng}`}
                    />
                  ) : (
                    <p style={{ marginTop: 12 }}>
                      Showing the map sends these coordinates to OpenStreetMap.
                    </p>
                  )}
                </>
              )
            )}
          </section>
        </>
      )}

      {toast && (
        <div className={`ev-toast${toast.error ? " is-error" : ""}`} role="status">{toast.text}</div>
      )}
    </div>
  );
}