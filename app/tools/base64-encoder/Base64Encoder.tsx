"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type Mode = "encode" | "decode";
type SourceKind = "text" | "hex" | "file";
type Charset = "utf-8" | "utf-16le" | "utf-16be" | "latin1" | "windows-1252";
type DecodeFormat = "text" | "hex";

/* ------------------------------------------------------------------ */
/*  Icons                                                              */
/* ------------------------------------------------------------------ */

const ICONS: Record<string, string[]> = {
  copy: [
    "M9 9V6.5A2.5 2.5 0 0 1 11.5 4h7A2.5 2.5 0 0 1 21 6.5v7a2.5 2.5 0 0 1-2.5 2.5H16",
    "M4 11.5A2.5 2.5 0 0 1 6.5 9h7A2.5 2.5 0 0 1 16 11.5v7A2.5 2.5 0 0 1 13.5 21h-7A2.5 2.5 0 0 1 4 18.5z",
  ],
  download: ["M12 3v12", "m7 11 5 5 5-5", "M4 21h16"],
  upload: ["M12 21V9", "m7 13 5-5 5 5", "M4 3h16"],
  swap: ["m17 3 4 4-4 4", "M21 7H8", "m7 21-4-4 4-4", "M3 17h13"],
  trash: [
    "M4 7h16",
    "M10 11v6",
    "M14 11v6",
    "M6.5 7 7.4 19a2 2 0 0 0 2 1.9h5.2a2 2 0 0 0 2-1.9L17.5 7",
    "M9.5 7V5a2 2 0 0 1 2-2h1a2 2 0 0 1 2 2v2",
  ],
  check: ["m5 13 4 4L19 7"],
  alert: [
    "M12 9v4",
    "M12 17h.01",
    "M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z",
  ],
  file: ["M14 3v5h5", "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"],
  x: ["m6 6 12 12", "m18 6-12 12"],
  paste: [
    "M9 4H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2",
    "M9 4a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2z",
  ],
  wand: [
    "m12 3 1.9 4.6 4.6 1.9-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z",
    "M19 15.5 19.8 17.5 21.8 18.3 19.8 19.1 19 21.1 18.2 19.1 16.2 18.3 18.2 17.5z",
  ],
  code: ["m8 6-6 6 6 6", "m16 6 6 6-6 6"],
  lock: ["M7 11V8a5 5 0 0 1 10 0v3", "M5 11h14v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"],
};

function Icon({ name, size = 16 }: { name: keyof typeof ICONS | string; size?: number }) {
  const paths = ICONS[name] ?? ICONS.code;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {paths.map((d, i) => (
        <path key={i} d={d} />
      ))}
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Charset tables                                                     */
/* ------------------------------------------------------------------ */

const CHARSETS: { value: Charset; label: string }[] = [
  { value: "utf-8", label: "UTF-8 (Unicode)" },
  { value: "utf-16le", label: "UTF-16 LE" },
  { value: "utf-16be", label: "UTF-16 BE" },
  { value: "latin1", label: "ISO-8859-1 (Latin-1)" },
  { value: "windows-1252", label: "Windows-1252" },
];

const CP1252_PAIRS: [number, number][] = [
  [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84],
  [0x2026, 0x85], [0x2020, 0x86], [0x2021, 0x87], [0x02c6, 0x88],
  [0x2030, 0x89], [0x0160, 0x8a], [0x2039, 0x8b], [0x0152, 0x8c],
  [0x017d, 0x8e], [0x2018, 0x91], [0x2019, 0x92], [0x201c, 0x93],
  [0x201d, 0x94], [0x2022, 0x95], [0x2013, 0x96], [0x2014, 0x97],
  [0x02dc, 0x98], [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b],
  [0x0153, 0x9c], [0x017e, 0x9e], [0x0178, 0x9f],
];

const CP1252_TO_BYTE = new Map<number, number>();
const CP1252_FROM_BYTE = new Uint32Array(256);
for (let i = 0; i < 256; i += 1) {
  CP1252_TO_BYTE.set(i, i);
  CP1252_FROM_BYTE[i] = i;
}
for (const [cp, byte] of CP1252_PAIRS) {
  CP1252_TO_BYTE.set(cp, byte);
  CP1252_FROM_BYTE[byte] = cp;
}

/* ------------------------------------------------------------------ */
/*  Codec helpers                                                      */
/* ------------------------------------------------------------------ */

const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;

function wrapText(value: string, size: number): string {
  if (!size || value.length <= size) return value;
  const parts: string[] = [];
  for (let i = 0; i < value.length; i += size) parts.push(value.slice(i, i + size));
  return parts.join("\n");
}

function encodeText(text: string, charset: Charset): Uint8Array {
  if (charset === "utf-8") return new TextEncoder().encode(text);

  if (charset === "utf-16le" || charset === "utf-16be") {
    const little = charset === "utf-16le";
    const out = new Uint8Array(text.length * 2);
    for (let i = 0; i < text.length; i += 1) {
      const unit = text.charCodeAt(i);
      out[i * 2] = little ? unit & 0xff : unit >>> 8;
      out[i * 2 + 1] = little ? unit >>> 8 : unit & 0xff;
    }
    return out;
  }

  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    const byte =
      charset === "latin1" ? (code <= 0xff ? code : undefined) : CP1252_TO_BYTE.get(code);
    if (byte === undefined) {
      throw new Error(
        `The character “${text[i]}” (position ${i + 1}) cannot be represented in ${
          charset === "latin1" ? "ISO-8859-1" : "Windows-1252"
        }. Switch the character set or remove it.`,
      );
    }
    out[i] = byte;
  }
  return out;
}

function decodeText(bytes: Uint8Array, charset: Charset): string {
  if (charset === "utf-8") {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw new Error(
        "These bytes are not valid UTF-8. They may belong to another character set, or the Base64 may be corrupted.",
      );
    }
  }

  if (charset === "utf-16le" || charset === "utf-16be") {
    if (bytes.length % 2 !== 0) {
      throw new Error("The byte count is odd, so it cannot be valid UTF-16 data.");
    }
    try {
      return new TextDecoder(charset === "utf-16le" ? "utf-16le" : "utf-16be", {
        fatal: true,
      }).decode(bytes);
    } catch {
      throw new Error("These bytes are not valid UTF-16 text.");
    }
  }

  const parts: string[] = [];
  const CHUNK = 0x4000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    let chunk = "";
    const end = Math.min(i + CHUNK, bytes.length);
    for (let j = i; j < end; j += 1) {
      chunk += String.fromCharCode(
        charset === "latin1" ? bytes[j] : CP1252_FROM_BYTE[bytes[j]],
      );
    }
    parts.push(chunk);
  }
  return parts.join("");
}

function bytesToBase64(
  bytes: Uint8Array,
  urlSafe: boolean,
  padding: boolean,
  wrap: number,
): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, Math.min(i + CHUNK, bytes.length)));
  }
  let out = btoa(binary);
  if (urlSafe) out = out.replace(/\+/g, "-").replace(/\//g, "_");
  if (!padding) out = out.replace(/=+$/, "");
  return wrapText(out, wrap);
}

function base64ToBytes(raw: string): Uint8Array {
  let value = raw.replace(/\s+/g, "");
  if (!value) return new Uint8Array(0);

  // Accept URL-safe input transparently.
  value = value.replace(/-/g, "+").replace(/_/g, "/");

  if (!B64_RE.test(value)) {
    const bad = value.replace(/[A-Za-z0-9+/=]/g, "")[0];
    throw new Error(
      bad
        ? `“${bad}” is not a valid Base64 character. Only A-Z, a-z, 0-9, +, / and = are allowed.`
        : "The padding character “=” is misplaced. It may only appear at the very end.",
    );
  }

  const body = value.replace(/=+$/, "");
  if (body.length % 4 === 1) {
    throw new Error(
      "This Base64 string has an impossible length — it looks truncated or has missing characters.",
    );
  }

  const padded = body + "=".repeat((4 - (body.length % 4)) % 4);

  let binary: string;
  try {
    binary = atob(padded);
  } catch {
    throw new Error("The Base64 input could not be decoded. Make sure you copied the whole value.");
  }

  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function hexToBytes(value: string): Uint8Array {
  const compact = value.replace(/0x/gi, "").replace(/[\s,;:_-]/g, "");
  if (!compact) return new Uint8Array(0);

  if (!/^[0-9a-fA-F]+$/.test(compact)) {
    const bad = compact.replace(/[0-9a-fA-F]/g, "")[0] ?? "";
    throw new Error(`“${bad}” is not a hexadecimal digit. Use 0-9 and A-F only.`);
  }
  if (compact.length % 2 !== 0) {
    throw new Error(
      `Hex input needs an even number of digits — found ${compact.length}. Every byte is a pair.`,
    );
  }

  const out = new Uint8Array(compact.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = Number.parseInt(compact.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 1) parts.push(bytes[i].toString(16).padStart(2, "0"));
  return parts.join(" ");
}

function sniffMime(bytes: Uint8Array): { mime: string; ext: string; label: string } {
  const starts = (...sig: number[]) => sig.every((v, i) => bytes[i] === v);

  if (starts(0x89, 0x50, 0x4e, 0x47)) return { mime: "image/png", ext: "png", label: "PNG image" };
  if (starts(0xff, 0xd8, 0xff)) return { mime: "image/jpeg", ext: "jpg", label: "JPEG image" };
  if (starts(0x47, 0x49, 0x46, 0x38)) return { mime: "image/gif", ext: "gif", label: "GIF image" };
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50)
    return { mime: "image/webp", ext: "webp", label: "WebP image" };
  if (starts(0x25, 0x50, 0x44, 0x46)) return { mime: "application/pdf", ext: "pdf", label: "PDF document" };
  if (starts(0x50, 0x4b, 0x03, 0x04)) return { mime: "application/zip", ext: "zip", label: "ZIP archive" };
  if (starts(0x1f, 0x8b)) return { mime: "application/gzip", ext: "gz", label: "Gzip archive" };
  if (starts(0x49, 0x44, 0x33) || starts(0xff, 0xfb)) return { mime: "audio/mpeg", ext: "mp3", label: "MP3 audio" };
  if (starts(0x00, 0x00, 0x01, 0x00)) return { mime: "image/x-icon", ext: "ico", label: "Icon" };
  if (starts(0x7b) || starts(0x5b)) return { mime: "application/json", ext: "json", label: "JSON text" };
  if (starts(0x3c)) return { mime: "text/html", ext: "html", label: "Markup text" };

  return { mime: "application/octet-stream", ext: "bin", label: "Binary data" };
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function toBlob(bytes: Uint8Array, mime: string): Blob {
  return new Blob([bytes as unknown as BlobPart], { type: mime });
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/* ------------------------------------------------------------------ */
/*  Styles                                                             */
/* ------------------------------------------------------------------ */

const CSS = `
.b64p{
  --a1:#ff5a1f; --a2:#e64a14;
  --a-soft:rgba(255,90,31,.10);
  --a-line:rgba(255,90,31,.34);
  --bg:#ffffff; --bg2:#fafafb; --bg3:#f3f3f5;
  --line:#e6e6ea; --line2:#d6d6de;
  --txt:#141418; --txt2:#6b6b78;
  --err:#d92d20; --ok:#12a150;
  --shadow:0 1px 2px rgba(16,16,24,.05), 0 14px 36px -20px rgba(16,16,24,.4);
  font-size:14px; line-height:1.55; color:var(--txt);
  -webkit-font-smoothing:antialiased;
}
@media (prefers-color-scheme:dark){
  .b64p{
    --bg:#131317; --bg2:#191920; --bg3:#212129;
    --line:#2b2b34; --line2:#3b3b48;
    --txt:#f3f3f6; --txt2:#a1a1b0;
    --a-soft:rgba(255,90,31,.16);
    --err:#ff6b5e; --ok:#39d98a;
    --shadow:0 1px 2px rgba(0,0,0,.5), 0 18px 42px -22px rgba(0,0,0,.9);
  }
}
.b64p *{box-sizing:border-box;}
.b64p h2,.b64p h3{margin:0;font-size:13px;font-weight:700;letter-spacing:.02em;}

/* top bar */
.b64-top{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px;}
.b64-top-right{display:flex;align-items:center;gap:10px;flex-wrap:wrap;}
.b64-seg{display:inline-flex;gap:4px;padding:4px;background:var(--bg3);border:1px solid var(--line);border-radius:999px;}
.b64-seg button{
  display:inline-flex;align-items:center;gap:7px;appearance:none;border:0;background:transparent;
  color:var(--txt2);font:inherit;font-weight:650;padding:8px 18px;border-radius:999px;cursor:pointer;
  transition:background .18s ease,color .18s ease,box-shadow .18s ease;
}
.b64-seg button:hover{color:var(--txt);}
.b64-seg button:focus-visible{outline:2px solid var(--a1);outline-offset:2px;}
.b64-seg button.is-on{
  background:linear-gradient(135deg,var(--a1),var(--a2));color:#fff;
  box-shadow:0 8px 18px -10px rgba(230,74,20,.95);
}
.b64-badge{
  display:inline-flex;align-items:center;gap:7px;padding:6px 12px;border-radius:999px;
  background:var(--a-soft);border:1px solid var(--a-line);color:var(--a2);
  font-size:11.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;
}
.b64-pulse{width:7px;height:7px;border-radius:50%;background:var(--a1);box-shadow:0 0 0 0 var(--a-line);animation:b64pulse 2s infinite;}
@keyframes b64pulse{0%{box-shadow:0 0 0 0 rgba(255,90,31,.45);}70%{box-shadow:0 0 0 7px rgba(255,90,31,0);}100%{box-shadow:0 0 0 0 rgba(255,90,31,0);}}

/* live switch */
.b64-toggle{display:inline-flex;align-items:center;gap:9px;cursor:pointer;user-select:none;color:var(--txt2);font-weight:600;font-size:12.5px;}
.b64-toggle input{position:absolute;opacity:0;width:0;height:0;}
.b64-track{position:relative;width:40px;height:22px;border-radius:999px;background:var(--bg3);border:1px solid var(--line2);transition:all .2s ease;}
.b64-knob{position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:var(--txt2);transition:all .2s ease;}
.b64-toggle input:checked + .b64-track{background:linear-gradient(135deg,var(--a1),var(--a2));border-color:transparent;}
.b64-toggle input:checked + .b64-track .b64-knob{transform:translateX(18px);background:#fff;}
.b64-toggle input:focus-visible + .b64-track{outline:2px solid var(--a1);outline-offset:2px;}

/* options */
.b64-options{
  display:flex;align-items:center;gap:10px;flex-wrap:wrap;
  padding:10px 12px;margin-bottom:14px;border-radius:12px;
  background:var(--bg2);border:1px solid var(--line);
}
.b64-opt{display:inline-flex;align-items:center;gap:8px;}
.b64-opt > span{font-size:11.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--txt2);}
.b64p select{
  appearance:none;font:inherit;font-size:13px;font-weight:600;color:var(--txt);
  background:var(--bg);border:1px solid var(--line2);border-radius:9px;
  padding:6px 28px 6px 10px;cursor:pointer;
  background-image:linear-gradient(45deg,transparent 50%,var(--txt2) 50%),linear-gradient(135deg,var(--txt2) 50%,transparent 50%);
  background-position:calc(100% - 15px) 52%,calc(100% - 10px) 52%;
  background-size:5px 5px,5px 5px;background-repeat:no-repeat;
}
.b64p select:focus-visible{outline:2px solid var(--a1);outline-offset:1px;border-color:var(--a-line);}
.b64-chip{
  appearance:none;font:inherit;font-size:12.5px;font-weight:650;cursor:pointer;
  padding:6px 13px;border-radius:999px;border:1px solid var(--line2);
  background:var(--bg);color:var(--txt2);transition:all .16s ease;
  display:inline-flex;align-items:center;gap:6px;
}
.b64-chip:hover{border-color:var(--a-line);color:var(--a2);}
.b64-chip.is-on{background:var(--a-soft);border-color:var(--a-line);color:var(--a2);}
.b64-chip:focus-visible{outline:2px solid var(--a1);outline-offset:1px;}

/* grid */
.b64-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start;}
@media (max-width:900px){.b64-grid{grid-template-columns:1fr;}}

.b64-card{
  background:var(--bg);border:1px solid var(--line);border-radius:16px;
  box-shadow:var(--shadow);overflow:hidden;display:flex;flex-direction:column;
}
.b64-card-head{
  display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;
  padding:13px 15px;border-bottom:1px solid var(--line);background:var(--bg2);
}
.b64-card-title{display:flex;align-items:center;gap:9px;}
.b64-num{
  width:22px;height:22px;flex:0 0 22px;border-radius:7px;display:grid;place-items:center;
  background:linear-gradient(135deg,var(--a1),var(--a2));color:#fff;font-size:11.5px;font-weight:800;
  box-shadow:0 6px 14px -8px rgba(230,74,20,.9);
}
.b64-card-body{padding:14px 15px;display:flex;flex-direction:column;gap:12px;flex:1;}
.b64-card-foot{
  display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;
  padding:11px 15px;border-top:1px solid var(--line);background:var(--bg2);
}
.b64-meta{font-size:12px;color:var(--txt2);font-variant-numeric:tabular-nums;}
.b64-meta b{color:var(--txt);font-weight:700;}

/* mini segmented */
.b64-mini{display:inline-flex;gap:3px;padding:3px;background:var(--bg3);border:1px solid var(--line);border-radius:10px;}
.b64-mini button{
  appearance:none;border:0;background:transparent;font:inherit;font-size:12px;font-weight:650;
  color:var(--txt2);padding:5px 11px;border-radius:7px;cursor:pointer;transition:all .15s ease;
  display:inline-flex;align-items:center;gap:5px;
}
.b64-mini button:hover{color:var(--txt);}
.b64-mini button.is-on{background:var(--bg);color:var(--a2);box-shadow:0 1px 3px rgba(16,16,24,.12);}
.b64-mini button:focus-visible{outline:2px solid var(--a1);outline-offset:1px;}

/* textareas */
.b64p textarea{
  width:100%;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;
  font-size:13px;line-height:1.65;color:var(--txt);background:var(--bg2);
  border:1px solid var(--line2);border-radius:12px;padding:12px 13px;resize:vertical;
  transition:border-color .16s ease,box-shadow .16s ease,background .16s ease;
  word-break:break-all;white-space:pre-wrap;
}
.b64p textarea::placeholder{color:var(--txt2);opacity:.75;}
.b64p textarea:hover{border-color:var(--line2);}
.b64p textarea:focus{
  outline:none;border-color:var(--a1);background:var(--bg);
  box-shadow:0 0 0 3px var(--a-soft);
}
.b64p textarea[readonly]{background:var(--bg2);cursor:text;}

/* dropzone */
.b64-drop{
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;
  min-height:230px;padding:24px 18px;border-radius:12px;text-align:center;cursor:pointer;
  border:1.5px dashed var(--line2);background:var(--bg2);transition:all .18s ease;
}
.b64-drop:hover{border-color:var(--a-line);background:var(--a-soft);}
.b64-drop:focus-visible{outline:2px solid var(--a1);outline-offset:2px;}
.b64-drop.is-drag{border-color:var(--a1);background:var(--a-soft);transform:scale(1.005);}
.b64-drop.has-file{border-style:solid;border-color:var(--a-line);background:var(--bg2);}
.b64-drop-ico{
  width:44px;height:44px;border-radius:13px;display:grid;place-items:center;
  background:linear-gradient(135deg,var(--a1),var(--a2));color:#fff;
  box-shadow:0 10px 22px -12px rgba(230,74,20,.95);
}
.b64-drop-title{font-weight:700;font-size:13.5px;}
.b64-drop-sub{font-size:12px;color:var(--txt2);}
.b64-file{
  display:flex;align-items:center;gap:10px;width:100%;padding:10px 12px;
  border-radius:11px;background:var(--bg);border:1px solid var(--line);text-align:left;
}
.b64-file-name{font-weight:700;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;}

/* buttons */
.b64-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:7px;
  appearance:none;font:inherit;font-size:13px;font-weight:700;cursor:pointer;
  padding:9px 16px;border-radius:10px;border:1px solid transparent;
  background:linear-gradient(135deg,var(--a1),var(--a2));color:#fff;
  box-shadow:0 10px 22px -12px rgba(230,74,20,.95);
  transition:transform .14s ease,box-shadow .14s ease,opacity .14s ease;
}
.b64-btn:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 14px 26px -12px rgba(230,74,20,.95);}
.b64-btn:active:not(:disabled){transform:translateY(0);}
.b64-btn:focus-visible{outline:2px solid var(--a1);outline-offset:2px;}
.b64-btn:disabled{opacity:.45;cursor:not-allowed;box-shadow:none;}

.b64-ghost{
  display:inline-flex;align-items:center;justify-content:center;gap:6px;
  appearance:none;font:inherit;font-size:12.5px;font-weight:650;cursor:pointer;
  padding:7px 12px;border-radius:9px;border:1px solid var(--line2);
  background:var(--bg);color:var(--txt2);transition:all .15s ease;
}
.b64-ghost:hover:not(:disabled){border-color:var(--a-line);color:var(--a2);background:var(--a-soft);}
.b64-ghost:focus-visible{outline:2px solid var(--a1);outline-offset:2px;}
.b64-ghost:disabled{opacity:.42;cursor:not-allowed;}
.b64-ghost.is-ok{border-color:var(--ok);color:var(--ok);background:transparent;}

.b64-actions{display:flex;flex-wrap:wrap;gap:8px;}

/* stats */
.b64-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}
.b64-stat{
  padding:9px 11px;border-radius:11px;background:var(--bg2);border:1px solid var(--line);
  display:flex;flex-direction:column;gap:2px;min-width:0;
}
.b64-stat span{font-size:10.5px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:var(--txt2);}
.b64-stat strong{font-size:13.5px;font-weight:700;font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.b64-stat.is-accent strong{color:var(--a2);}

/* messages */
.b64-msg{
  display:flex;align-items:flex-start;gap:8px;margin:0;padding:10px 12px;
  border-radius:10px;font-size:12.5px;font-weight:600;line-height:1.5;
}
.b64-msg.is-error{background:rgba(217,45,32,.09);border:1px solid rgba(217,45,32,.3);color:var(--err);}
.b64-msg.is-ok{background:var(--a-soft);border:1px solid var(--a-line);color:var(--a2);}
.b64-msg svg{flex:0 0 auto;margin-top:1px;}

.b64-hint{margin:0;font-size:11.5px;color:var(--txt2);line-height:1.5;}
.b64-kbd{
  display:inline-block;padding:1px 5px;border-radius:5px;border:1px solid var(--line2);
  background:var(--bg3);font-family:ui-monospace,monospace;font-size:10.5px;font-weight:700;
}
`;

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

const SAMPLES: Record<Mode, string> = {
  encode: "Hello, 世界! 👋 Base64 Studio",
  decode: "SGVsbG8sIOS4lueVjCEg8J+RiyBCYXNlNjQgU3R1ZGlv",
};

export default function Base64Studio() {
  const [mode, setMode] = useState<Mode>("encode");
  const [sourceKind, setSourceKind] = useState<SourceKind>("text");
  const [input, setInput] = useState("");
  const [output, setOutput] = useState("");

  const [charset, setCharset] = useState<Charset>("utf-8");
  const [urlSafe, setUrlSafe] = useState(false);
  const [padding, setPadding] = useState(true);
  const [wrap, setWrap] = useState(0);
  const [decodeFormat, setDecodeFormat] = useState<DecodeFormat>("text");
  const [live, setLive] = useState(true);

  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const [file, setFile] = useState<{ name: string; size: number; bytes: Uint8Array } | null>(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);

  const [dragging, setDragging] = useState(false);
  const [copiedKey, setCopiedKey] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);
  const copyTimer = useRef<number | null>(null);

  /* ---------------------------------------------------------------- */
  /*  Conversion                                                       */
  /* ---------------------------------------------------------------- */

  const convert = useCallback(() => {
    setError("");
    setStatus("");
    try {
      if (mode === "encode") {
        let source: Uint8Array;
        if (sourceKind === "file") {
          if (!file) throw new Error("Choose a file to encode first.");
          source = file.bytes;
        } else if (sourceKind === "hex") {
          source = hexToBytes(input);
        } else {
          source = encodeText(input, charset);
        }

        const encoded = bytesToBase64(source, urlSafe, padding, wrap);
        setOutput(encoded);
        setBytes(source);
        setStatus(
          `Encoded ${source.length.toLocaleString()} byte${source.length === 1 ? "" : "s"} → ${encoded.replace(/\s/g, "").length.toLocaleString()} Base64 characters.`,
        );
      } else {
        const decoded = base64ToBytes(input);
        setBytes(decoded);
        setOutput(decodeFormat === "hex" ? wrapText(bytesToHex(decoded), wrap) : decodeText(decoded, charset));
        setStatus(
          `Decoded ${input.replace(/\s/g, "").length.toLocaleString()} Base64 characters → ${decoded.length.toLocaleString()} byte${decoded.length === 1 ? "" : "s"}.`,
        );
      }
    } catch (e) {
      setOutput("");
      setBytes(null);
      setError(e instanceof Error ? e.message : "Something went wrong while converting.");
    }
  }, [mode, sourceKind, file, input, charset, urlSafe, padding, wrap, decodeFormat]);

  /* Live conversion (debounced) */
  useEffect(() => {
    if (!live) return;

    const empty =
      mode === "encode"
        ? sourceKind === "file"
          ? !file
          : input.length === 0
        : input.trim().length === 0;

    if (empty) {
      setOutput("");
      setBytes(null);
      setError("");
      setStatus("");
      return;
    }

    const timer = window.setTimeout(convert, 180);
    return () => window.clearTimeout(timer);
  }, [live, convert, mode, sourceKind, file, input]);

  /* Cleanup timer on unmount */
  useEffect(() => () => {
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
  }, []);

  /* ---------------------------------------------------------------- */
  /*  Actions                                                          */
  /* ---------------------------------------------------------------- */

  const flashCopied = (key: string) => {
    setCopiedKey(key);
    if (copyTimer.current) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopiedKey(""), 1600);
  };

  const copy = async (value: string, label: string, key: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setError("");
      setStatus(`${label} copied to the clipboard.`);
      flashCopied(key);
    } catch {
      setError("Clipboard access is blocked by your browser. Select the text and copy manually.");
    }
  };

  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      setInput(text);
      setError("");
      setStatus("Pasted from the clipboard.");
    } catch {
      setError("This browser did not allow reading the clipboard. Paste with the keyboard instead.");
    }
  };

  const switchMode = (next: Mode) => {
    if (next === mode) return;
    setMode(next);
    setSourceKind("text");
    setOutput("");
    setBytes(null);
    setError("");
    setStatus("");
  };

  const reset = () => {
    setMode("encode");
    setSourceKind("text");
    setInput("");
    setOutput("");
    setCharset("utf-8");
    setUrlSafe(false);
    setPadding(true);
    setWrap(0);
    setDecodeFormat("text");
    setLive(true);
    setError("");
    setStatus("");
    setFile(null);
    setBytes(null);
    setCopiedKey("");
  };

  const swap = () => {
    if (!output) return;
    setInput(output);
    setOutput("");
    setBytes(null);
    setError("");
    setStatus("");
    setFile(null);
    setSourceKind("text");
    setMode(mode === "encode" ? "decode" : "encode");
  };

  const loadSample = () => {
    setSourceKind("text");
    setInput(SAMPLES[mode]);
    setError("");
    setStatus("");
  };

  const tidyHex = () => {
    try {
      const parsed = hexToBytes(input);
      setInput(bytesToHex(parsed));
      setError("");
      setStatus(`Reformatted ${parsed.length.toLocaleString()} byte${parsed.length === 1 ? "" : "s"}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "This is not valid hexadecimal.");
    }
  };

  const handleFile = async (picked: File) => {
    setError("");
    try {
      if (mode === "decode" || sourceKind !== "file") {
        const text = await picked.text();
        setInput(text);
        setSourceKind("text");
        setFile(null);
        setStatus(`Loaded “${picked.name}” (${formatBytes(picked.size)}).`);
        return;
      }
      const buffer = await picked.arrayBuffer();
      setFile({ name: picked.name, size: picked.size, bytes: new Uint8Array(buffer) });
      setStatus(`Loaded “${picked.name}” (${formatBytes(picked.size)}).`);
    } catch {
      setError("That file could not be read. Try another one.");
    }
  };

  const downloadText = () => {
    if (!output) return;
    triggerDownload(new Blob([output], { type: "text/plain;charset=utf-8" }), mode === "encode" ? "encoded.txt" : "decoded.txt");
    setStatus("Download started.");
  };

  const downloadBinary = () => {
    if (!bytes) return;
    const info = sniffMime(bytes);
    triggerDownload(toBlob(bytes, info.mime), `decoded.${info.ext}`);
    setStatus(`Downloading ${info.label.toLowerCase()} (${formatBytes(bytes.length)}).`);
  };

  const copyDataUrl = () => {
    if (!bytes) return;
    const mime = mode === "encode" && sourceKind === "text" ? "text/plain;charset=utf-8" : sniffMime(bytes).mime;
    const dataUrl = `data:${mime};base64,${bytesToBase64(bytes, false, true, 0)}`;
    void copy(dataUrl, "Data URL", "dataurl");
  };

  /* Keyboard shortcuts */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      if (!meta) return;
      if (e.key === "Enter") {
        e.preventDefault();
        convert();
      } else if (e.key.toLowerCase() === "b") {
        e.preventDefault();
        switchMode(mode === "encode" ? "decode" : "encode");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [convert, mode]);

  /* ---------------------------------------------------------------- */
  /*  Derived                                                          */
  /* ---------------------------------------------------------------- */

  const stats = useMemo(() => {
    const cleanOut = output.replace(/\s+/g, "");
    if (mode === "encode") {
      const n = bytes?.length ?? 0;
      return [
        { label: "Input", value: `${n.toLocaleString()} B`, accent: false },
        { label: "Base64", value: `${cleanOut.length.toLocaleString()} ch`, accent: true },
        { label: "Overhead", value: n ? `+${Math.round(((cleanOut.length - n) / n) * 100)}%` : "—", accent: false },
      ];
    }
    const n = bytes?.length ?? 0;
    return [
      { label: "Input", value: `${input.replace(/\s+/g, "").length.toLocaleString()} ch`, accent: false },
      { label: "Bytes out", value: `${n.toLocaleString()} B`, accent: true },
      { label: "Detected", value: bytes ? sniffMime(bytes).ext.toUpperCase() : "—", accent: false },
    ];
  }, [mode, bytes, output, input]);

  const inputCount =
    mode === "encode" && sourceKind === "file"
      ? file
        ? formatBytes(file.size)
        : "no file"
      : `${input.length.toLocaleString()} char${input.length === 1 ? "" : "s"}`;

  const showFileDrop = mode === "encode" && sourceKind === "file";

  /* ---------------------------------------------------------------- */
  /*  Render                                                           */
  /* ---------------------------------------------------------------- */

  return (
    <ToolShell title="Base64 Studio" wide onReset={reset}>
      <div className="b64p">
        <style>{CSS}</style>

        {/* ---------------- top bar ---------------- */}
        <div className="b64-top">
          <div className="b64-seg" role="tablist" aria-label="Conversion mode">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "encode"}
              className={mode === "encode" ? "is-on" : ""}
              onClick={() => switchMode("encode")}
            >
              <Icon name="code" size={15} />
              Encode
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "decode"}
              className={mode === "decode" ? "is-on" : ""}
              onClick={() => switchMode("decode")}
            >
              <Icon name="check" size={15} />
              Decode
            </button>
          </div>

          <div className="b64-top-right">
            <label className="b64-toggle">
              <input type="checkbox" checked={live} onChange={(e) => setLive(e.target.checked)} />
              <span className="b64-track">
                <span className="b64-knob" />
              </span>
              <span>Live convert</span>
            </label>
            <span className="b64-badge">
              <span className="b64-pulse" />
              Runs locally
            </span>
          </div>
        </div>

        {/* ---------------- options ---------------- */}
        <div className="b64-options">
          <div className="b64-opt">
            <span>{mode === "encode" ? "Source" : "Output"} charset</span>
            <select
              value={charset}
              onChange={(e) => setCharset(e.target.value as Charset)}
              aria-label="Character set"
              disabled={mode === "encode" && sourceKind !== "text"}
              title={mode === "encode" && sourceKind !== "text" ? "Not used for raw byte input" : undefined}
            >
              {CHARSETS.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          {mode === "encode" ? (
            <>
              <button
                type="button"
                className={`b64-chip${urlSafe ? " is-on" : ""}`}
                aria-pressed={urlSafe}
                onClick={() => setUrlSafe((v) => !v)}
                title="Replace + and / with - and _"
              >
                URL-safe
              </button>
              <button
                type="button"
                className={`b64-chip${padding ? " is-on" : ""}`}
                aria-pressed={padding}
                onClick={() => setPadding((v) => !v)}
                title="Append = padding characters"
              >
                Padding
              </button>
              <div className="b64-opt">
                <span>Wrap</span>
                <select value={wrap} onChange={(e) => setWrap(Number(e.target.value))} aria-label="Line wrapping">
                  <option value={0}>Off</option>
                  <option value={64}>64 chars</option>
                  <option value={76}>76 chars (MIME)</option>
                  <option value={100}>100 chars</option>
                </select>
              </div>
            </>
          ) : (
            <>
              <div className="b64-opt">
                <span>Show as</span>
                <div className="b64-mini" role="group" aria-label="Output format">
                  <button
                    type="button"
                    className={decodeFormat === "text" ? "is-on" : ""}
                    onClick={() => setDecodeFormat("text")}
                  >
                    Text
                  </button>
                  <button
                    type="button"
                    className={decodeFormat === "hex" ? "is-on" : ""}
                    onClick={() => setDecodeFormat("hex")}
                  >
                    Hex
                  </button>
                </div>
              </div>
              <div className="b64-opt">
                <span>Wrap</span>
                <select value={wrap} onChange={(e) => setWrap(Number(e.target.value))} aria-label="Line wrapping">
                  <option value={0}>Off</option>
                  <option value={64}>64 chars</option>
                  <option value={76}>76 chars (MIME)</option>
                  <option value={100}>100 chars</option>
                </select>
              </div>
            </>
          )}
        </div>

        {/* ---------------- workspace ---------------- */}
        <div className="b64-grid">
          {/* ============ SOURCE ============ */}
          <section className="b64-card">
            <div className="b64-card-head">
              <div className="b64-card-title">
                <span className="b64-num">1</span>
                <h2>{mode === "encode" ? "Data to encode" : "Base64 to decode"}</h2>
              </div>

              {mode === "encode" ? (
                <div className="b64-mini" role="group" aria-label="Input type">
                  <button
                    type="button"
                    className={sourceKind === "text" ? "is-on" : ""}
                    onClick={() => setSourceKind("text")}
                  >
                    Text
                  </button>
                  <button
                    type="button"
                    className={sourceKind === "hex" ? "is-on" : ""}
                    onClick={() => setSourceKind("hex")}
                  >
                    Hex
                  </button>
                  <button
                    type="button"
                    className={sourceKind === "file" ? "is-on" : ""}
                    onClick={() => setSourceKind("file")}
                  >
                    File
                  </button>
                </div>
              ) : (
                <div className="b64-mini">
                  <button type="button" onClick={() => fileRef.current?.click()}>
                    <Icon name="upload" size={13} />
                    Load file
                  </button>
                </div>
              )}
            </div>

            <div className="b64-card-body">
              {showFileDrop ? (
                <div
                  className={`b64-drop${dragging ? " is-drag" : ""}${file ? " has-file" : ""}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => fileRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      fileRef.current?.click();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    const dropped = e.dataTransfer.files?.[0];
                    if (dropped) void handleFile(dropped);
                  }}
                >
                  {file ? (
                    <>
                      <div className="b64-drop-ico">
                        <Icon name="file" size={21} />
                      </div>
                      <div className="b64-file">
                        <Icon name="file" size={16} />
                        <span className="b64-file-name" title={file.name}>
                          {file.name}
                        </span>
                        <span className="b64-drop-sub">{formatBytes(file.size)}</span>
                        <button
                          type="button"
                          className="b64-ghost"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFile(null);
                            setOutput("");
                            setBytes(null);
                          }}
                          aria-label="Remove file"
                        >
                          <Icon name="x" size={13} />
                        </button>
                      </div>
                      <p className="b64-hint">Click or drop another file to replace it.</p>
                    </>
                  ) : (
                    <>
                      <div className="b64-drop-ico">
                        <Icon name="upload" size={21} />
                      </div>
                      <div className="b64-drop-title">Drop a file here, or click to browse</div>
                      <div className="b64-drop-sub">Any file type — images, PDFs, archives, audio…</div>
                    </>
                  )}
                </div>
              ) : (
                <textarea
                  className="b64-input"
                  rows={14}
                  value={input}
                  spellCheck={false}
                  autoCapitalize="off"
                  autoCorrect="off"
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    mode === "encode"
                      ? sourceKind === "hex"
                        ? "48 65 6c 6c 6f 20 57 6f 72 6c 64 — spaces, colons and 0x prefixes are fine."
                        : "Type or paste any Unicode text — emoji, accents, CJK, everything works."
                      : "Paste Base64 here. Standard and URL-safe alphabets are both accepted, with or without padding."
                  }
                  aria-label={mode === "encode" ? "Input data" : "Base64 input"}
                />
              )}

              {error && (
                <p className="b64-msg is-error" role="alert">
                  <Icon name="alert" size={14} />
                  <span>{error}</span>
                </p>
              )}

              {!error && status && (
                <p className="b64-msg is-ok" role="status">
                  <Icon name="check" size={14} />
                  <span>{status}</span>
                </p>
              )}
            </div>

            <div className="b64-card-foot">
              <span className="b64-meta">
                <b>{inputCount}</b>
                {mode === "encode" && sourceKind !== "file" ? " · UTF-8 aware" : ""}
              </span>
              <div className="b64-actions">
                <button type="button" className="b64-ghost" onClick={() => void paste()}>
                  <Icon name="paste" size={13} />
                  Paste
                </button>
                {mode === "encode" && sourceKind === "hex" && (
                  <button type="button" className="b64-ghost" onClick={tidyHex} disabled={!input}>
                    <Icon name="wand" size={13} />
                    Tidy
                  </button>
                )}
                <button type="button" className="b64-ghost" onClick={loadSample}>
                  <Icon name="spark" size={13} />
                  Sample
                </button>
                <button
                  type="button"
                  className="b64-ghost"
                  onClick={() => {
                    setInput("");
                    setOutput("");
                    setBytes(null);
                    setFile(null);
                    setError("");
                    setStatus("");
                  }}
                  disabled={!input && !file}
                >
                  <Icon name="trash" size={13} />
                  Clear
                </button>
              </div>
            </div>
          </section>

          {/* ============ RESULT ============ */}
          <section className="b64-card">
            <div className="b64-card-head">
              <div className="b64-card-title">
                <span className="b64-num">2</span>
                <h2>{mode === "encode" ? "Base64 output" : "Decoded output"}</h2>
              </div>
              <div className="b64-mini">
                <button type="button" onClick={swap} disabled={!output}>
                  <Icon name="swap" size={13} />
                  Use as input
                </button>
              </div>
            </div>

            <div className="b64-card-body">
              <textarea
                rows={14}
                readOnly
                spellCheck={false}
                value={output}
                placeholder={
                  mode === "encode"
                    ? "Your Base64 result will appear here instantly."
                    : "Your decoded text or hex bytes will appear here."
                }
                aria-label="Converted output"
                onFocus={(e) => e.currentTarget.select()}
              />

              <div className="b64-stats">
                {stats.map((s) => (
                  <div key={s.label} className={`b64-stat${s.accent ? " is-accent" : ""}`}>
                    <span>{s.label}</span>
                    <strong title={s.value}>{s.value}</strong>
                  </div>
                ))}
              </div>

              <p className="b64-hint">
                Base64 is an encoding, not encryption — anyone can reverse it. Everything here is processed in
                your browser; nothing is uploaded. Shortcut: <span className="b64-kbd">⌘/Ctrl</span> +{" "}
                <span className="b64-kbd">Enter</span> to convert.
              </p>
            </div>

            <div className="b64-card-foot">
              <span className="b64-meta">
                {live ? "Live mode on" : "Press convert"} ·{" "}
                <b>{output.replace(/\s/g, "").length.toLocaleString()}</b> chars
              </span>
              <div className="b64-actions">
                <button
                  type="button"
                  className="b64-ghost"
                  onClick={() => void copy(output, mode === "encode" ? "Base64" : "Output", "main")}
                  disabled={!output}
                >
                  <Icon name={copiedKey === "main" ? "check" : "copy"} size={13} />
                  {copiedKey === "main" ? "Copied" : "Copy"}
                </button>

                {mode === "encode" ? (
                  <button type="button" className="b64-ghost" onClick={copyDataUrl} disabled={!bytes}>
                    <Icon name="lock" size={13} />
                    Data URL
                  </button>
                ) : (
                  <button type="button" className="b64-ghost" onClick={downloadBinary} disabled={!bytes || !bytes.length}>
                    <Icon name="download" size={13} />
                    Binary
                  </button>
                )}

                <button type="button" className="b64-ghost" onClick={downloadText} disabled={!output}>
                  <Icon name="download" size={13} />
                  .txt
                </button>

                <button type="button" className="b64-btn" onClick={convert}>
                  <Icon name="code" size={14} />
                  {mode === "encode" ? "Encode" : "Decode"}
                </button>
              </div>
            </div>
          </section>
        </div>

        <input
          ref={fileRef}
          type="file"
          hidden
          onChange={(e) => {
            const picked = e.target.files?.[0];
            if (picked) void handleFile(picked);
            e.target.value = "";
          }}
        />
      </div>
    </ToolShell>
  );
}