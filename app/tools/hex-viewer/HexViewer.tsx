"use client";

import { useEffect, useMemo, useRef, useState } from "react";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const MAX_FILE_SIZE = 50 * 1024 * 1024;
const ROW_HEIGHT = 22;
const OVERSCAN = 12;
const MAX_SCROLL_HEIGHT = 8_000_000;
const MAX_MATCHES = 20000;
const MAX_STRINGS = 3000;
const MAX_TEXT_COPY = 500_000;

type Theme = "light" | "dark";
type SearchMode = "hex" | "text";
type OffsetBase = "hex" | "dec";
type SideTab = "inspector" | "analysis" | "strings";
type ToastKind = "success" | "error" | "info";
type Toast = { kind: ToastKind; message: string } | null;

/* ------------------------------------------------------------------ */
/*  Pure helpers                                                       */
/* ------------------------------------------------------------------ */

function hex2(value: number, upper: boolean) {
  const s = value.toString(16);
  return upper ? s.toUpperCase().padStart(2, "0") : s.padStart(2, "0");
}

function asciiChar(value: number) {
  return value >= 32 && value <= 126 ? String.fromCharCode(value) : "·";
}

function formatOffset(value: number, base: OffsetBase, width = 8) {
  return base === "hex"
    ? value.toString(16).toUpperCase().padStart(width, "0")
    : value.toString(10).padStart(width, "0");
}

function formatBytes(size: number) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(2)} KB`;
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

function lowerByte(b: number) {
  return b >= 65 && b <= 90 ? b + 32 : b;
}

function findMatches(
  data: Uint8Array,
  pattern: Uint8Array,
  ignoreCase: boolean,
  limit: number
): number[] {
  const out: number[] = [];
  const n = data.length;
  const m = pattern.length;
  if (m === 0 || m > n) return out;

  const pat = new Uint8Array(m);
  for (let i = 0; i < m; i++) pat[i] = ignoreCase ? lowerByte(pattern[i]) : pattern[i];

  const first = pat[0];
  let i = 0;

  while (i <= n - m) {
    const current = ignoreCase ? lowerByte(data[i]) : data[i];
    if (current !== first) {
      i++;
      continue;
    }
    let ok = true;
    for (let j = 1; j < m; j++) {
      const d = ignoreCase ? lowerByte(data[i + j]) : data[i + j];
      if (d !== pat[j]) {
        ok = false;
        break;
      }
    }
    if (ok) {
      out.push(i);
      if (out.length >= limit) break;
      i += m;
    } else {
      i++;
    }
  }
  return out;
}

let crcTable: Uint32Array | null = null;

function crc32(bytes: Uint8Array) {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      crcTable[i] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = (crc >>> 8) ^ crcTable[(crc ^ bytes[i]) & 0xff];
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
}

async function digestHex(algo: "SHA-1" | "SHA-256", bytes: Uint8Array) {
  const buffer = await crypto.subtle.digest(algo, new Uint8Array(bytes));
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function extractStrings(data: Uint8Array, minLength: number, limit: number) {
  const out: { offset: number; text: string }[] = [];
  let start = -1;

  const push = (from: number, to: number) => {
    if (to - from < minLength) return;
    const capped = Math.min(to, from + 220);
    let text = "";
    for (let i = from; i < capped; i++) text += String.fromCharCode(data[i]);
    if (to > capped) text += "…";
    out.push({ offset: from, text });
  };

  for (let i = 0; i < data.length; i++) {
    const b = data[i];
    if (b >= 32 && b <= 126) {
      if (start === -1) start = i;
    } else if (start !== -1) {
      push(start, i);
      start = -1;
      if (out.length >= limit) return out;
    }
  }
  if (start !== -1) push(start, data.length);
  return out;
}

const SIGNATURES: [number, number[], string][] = [
  [0, [0x89, 0x50, 0x4e, 0x47], "PNG image"],
  [0, [0xff, 0xd8, 0xff], "JPEG image"],
  [0, [0x47, 0x49, 0x46, 0x38], "GIF image"],
  [0, [0x25, 0x50, 0x44, 0x46], "PDF document"],
  [0, [0x50, 0x4b, 0x03, 0x04], "ZIP archive"],
  [0, [0x50, 0x4b, 0x05, 0x06], "ZIP archive (empty)"],
  [0, [0x1f, 0x8b], "GZIP archive"],
  [0, [0x52, 0x61, 0x72, 0x21], "RAR archive"],
  [0, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c], "7-Zip archive"],
  [0, [0x7f, 0x45, 0x4c, 0x46], "ELF executable"],
  [0, [0x4d, 0x5a], "Windows executable (MZ/PE)"],
  [0, [0x53, 0x51, 0x4c, 0x69, 0x74, 0x65], "SQLite database"],
  [0, [0x49, 0x44, 0x33], "MP3 audio (ID3)"],
  [0, [0x66, 0x4c, 0x61, 0x43], "FLAC audio"],
  [0, [0x4f, 0x67, 0x67, 0x53], "OGG media"],
  [0, [0x1a, 0x45, 0xdf, 0xa3], "Matroska / WebM"],
  [0, [0x00, 0x61, 0x73, 0x6d], "WebAssembly module"],
  [0, [0xca, 0xfe, 0xba, 0xbe], "Java class file"],
  [0, [0x42, 0x4d], "BMP image"],
  [0, [0x49, 0x49, 0x2a, 0x00], "TIFF image"],
  [0, [0x4d, 0x4d, 0x00, 0x2a], "TIFF image"],
  [0, [0x00, 0x00, 0x01, 0x00], "ICO icon"],
  [0, [0x77, 0x4f, 0x46, 0x46], "WOFF font"],
  [0, [0x77, 0x4f, 0x46, 0x32], "WOFF2 font"],
  [0, [0x4f, 0x54, 0x54, 0x4f], "OpenType font"],
  [0, [0x00, 0x01, 0x00, 0x00], "TrueType font"],
  [0, [0x38, 0x42, 0x50, 0x53], "Photoshop document"],
  [0, [0x7b, 0x5c, 0x72, 0x74, 0x66], "RTF document"],
  [4, [0x66, 0x74, 0x79, 0x70], "MP4 / MOV video"],
];

function detectFileType(data: Uint8Array) {
  for (const [offset, sig, name] of SIGNATURES) {
    if (data.length < offset + sig.length) continue;
    let ok = true;
    for (let i = 0; i < sig.length; i++) {
      if (data[offset + i] !== sig[i]) {
        ok = false;
        break;
      }
    }
    if (ok) return name;
  }
  if (data.length >= 12) {
    const riff =
      data[0] === 0x52 && data[1] === 0x49 && data[2] === 0x46 && data[3] === 0x46;
    if (riff) {
      if (data[8] === 0x57 && data[9] === 0x45 && data[10] === 0x42 && data[11] === 0x50)
        return "WebP image";
      if (data[8] === 0x41 && data[9] === 0x56 && data[10] === 0x49)
        return "AVI video";
      if (data[8] === 0x57 && data[9] === 0x41 && data[10] === 0x56)
        return "WAV audio";
    }
  }
  return "Unknown / raw binary";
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

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function HexViewer() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const gotoInputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const draggingByteRef = useRef(false);
  const rafRef = useRef<number | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* ---------- workspace ---------- */
  const [theme, setTheme] = useState<Theme>("light");
  const [file, setFile] = useState<File | null>(null);
  const [data, setData] = useState<Uint8Array | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [loading, setLoading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [toast, setToast] = useState<Toast>(null);
  const [edits, setEdits] = useState<Map<number, number>>(new Map());

  /* ---------- view options ---------- */
  const [bytesPerRow, setBytesPerRow] = useState(16);
  const [groupSize, setGroupSize] = useState(1);
  const [uppercase, setUppercase] = useState(true);
  const [offsetBase, setOffsetBase] = useState<OffsetBase>("hex");
  const [showAscii, setShowAscii] = useState(true);

  /* ---------- search ---------- */
  const [searchText, setSearchText] = useState("");
  const [searchMode, setSearchMode] = useState<SearchMode>("hex");
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [matches, setMatches] = useState<number[]>([]);
  const [matchLength, setMatchLength] = useState(0);
  const [currentMatch, setCurrentMatch] = useState(0);
  const [searching, setSearching] = useState(false);

  /* ---------- selection ---------- */
  const [selAnchor, setSelAnchor] = useState<number | null>(null);
  const [selFocus, setSelFocus] = useState<number | null>(null);
  const [editValue, setEditValue] = useState("");

  /* ---------- scroll ---------- */
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(520);

  /* ---------- sidebar ---------- */
  const [tab, setTab] = useState<SideTab>("inspector");
  const [strings, setStrings] = useState<{ offset: number; text: string }[]>([]);
  const [minStringLen, setMinStringLen] = useState(4);
  const [hashes, setHashes] = useState<{
    crc32: string;
    sha1: string;
    sha256: string;
  } | null>(null);
  const [hashing, setHashing] = useState(false);
  const [gotoValue, setGotoValue] = useState("");
  const [openMenu, setOpenMenu] = useState<"copy" | "export" | "view" | null>(null);

  /* ------------------------------------------------------------------ */
  /*  Derived values                                                     */
  /* ------------------------------------------------------------------ */

  const totalBytes = data?.length ?? 0;
  const totalRows = data ? Math.ceil(data.length / bytesPerRow) : 0;
  const naturalHeight = totalRows * ROW_HEIGHT;
  const scrollScale =
    naturalHeight > MAX_SCROLL_HEIGHT ? MAX_SCROLL_HEIGHT / naturalHeight : 1;
  const spacerHeight = Math.max(1, naturalHeight * scrollScale);

  const virtualTop = scrollTop / scrollScale;
  const firstRow = Math.max(0, Math.floor(virtualTop / ROW_HEIGHT) - OVERSCAN);
  const lastRow = Math.min(
    totalRows,
    Math.ceil((virtualTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN
  );

  const selStart =
    selAnchor !== null && selFocus !== null ? Math.min(selAnchor, selFocus) : null;
  const selEnd =
    selAnchor !== null && selFocus !== null ? Math.max(selAnchor, selFocus) : null;
  const selLength = selStart !== null && selEnd !== null ? selEnd - selStart + 1 : 0;

  const matchSet = useMemo(() => {
    const set = new Set<number>();
    if (!matches.length || !matchLength) return set;
    if (matches.length * matchLength > 250_000) return set;
    for (const start of matches) {
      for (let i = 0; i < matchLength; i++) set.add(start + i);
    }
    return set;
  }, [matches, matchLength]);

  const currentSet = useMemo(() => {
    const set = new Set<number>();
    if (!matches.length) return set;
    const start = matches[currentMatch];
    if (start === undefined) return set;
    for (let i = 0; i < matchLength; i++) set.add(start + i);
    return set;
  }, [matches, currentMatch, matchLength]);

  const fileType = useMemo(
    () => (data ? detectFileType(data) : ""),
    [data, dataVersion]
  );

  const analysis = useMemo(() => {
    if (!data || tab !== "analysis") return null;

    const freq = new Uint32Array(256);
    let printable = 0;

    for (let i = 0; i < data.length; i++) {
      const b = data[i];
      freq[b]++;
      if (b >= 32 && b <= 126) printable++;
    }

    const n = data.length || 1;
    let unique = 0;
    let entropy = 0;

    for (let i = 0; i < 256; i++) {
      if (!freq[i]) continue;
      unique++;
      const p = freq[i] / n;
      entropy -= p * Math.log2(p);
    }

    const top = Array.from(freq)
      .map((count, byte) => ({ byte, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    return {
      printable,
      nonPrintable: data.length - printable,
      unique,
      entropy,
      top,
    };
  }, [data, dataVersion, tab]);

  const interpretations = useMemo(() => {
    if (!data || selStart === null || selEnd === null) return [];

    const len = Math.min(selEnd - selStart + 1, 8);
    const slice = data.slice(selStart, selStart + len);
    const buffer = new ArrayBuffer(8);
    const view = new DataView(buffer);
    const u8 = new Uint8Array(buffer);
    for (let i = 0; i < len; i++) u8[i] = slice[i];

    const rows: { label: string; value: string }[] = [
      { label: "uint8", value: String(slice[0]) },
      { label: "int8", value: String(view.getInt8(0)) },
      { label: "binary", value: slice[0].toString(2).padStart(8, "0") },
      { label: "char", value: asciiChar(slice[0]) },
    ];

    if (len >= 2) {
      rows.push({ label: "uint16 LE", value: String(view.getUint16(0, true)) });
      rows.push({ label: "uint16 BE", value: String(view.getUint16(0, false)) });
      rows.push({ label: "int16 LE", value: String(view.getInt16(0, true)) });
    }
    if (len >= 4) {
      rows.push({ label: "uint32 LE", value: String(view.getUint32(0, true)) });
      rows.push({ label: "uint32 BE", value: String(view.getUint32(0, false)) });
      rows.push({ label: "int32 LE", value: String(view.getInt32(0, true)) });
      rows.push({ label: "float32 LE", value: view.getFloat32(0, true).toString() });
      rows.push({ label: "float32 BE", value: view.getFloat32(0, false).toString() });
    }
    if (len >= 8) {
      rows.push({ label: "float64 LE", value: view.getFloat64(0, true).toPrecision(12) });
      try {
        rows.push({ label: "uint64 LE", value: view.getBigUint64(0, true).toString() });
      } catch {
        /* not supported */
      }
    }

    return rows;
  }, [data, dataVersion, selStart, selEnd]);

  const hexColumnCh =
    bytesPerRow * 2.6 + Math.floor((bytesPerRow - 1) / groupSize) * 0.9;
  const asciiColumnCh =
    bytesPerRow * 1 + Math.floor((bytesPerRow - 1) / groupSize) * 1;

  /* ------------------------------------------------------------------ */
  /*  Effects                                                            */
  /* ------------------------------------------------------------------ */

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  useEffect(() => {
    const up = () => {
      draggingByteRef.current = false;
    };
    window.addEventListener("mouseup", up);
    return () => window.removeEventListener("mouseup", up);
  }, []);

  useEffect(() => {
    const node = scrollRef.current;
    if (!node) return;
    const update = () => setViewportHeight(node.clientHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [data]);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = 0;
    setScrollTop(0);
  }, [data, bytesPerRow]);

  useEffect(() => {
    if (!data) return;
    if (selStart !== null) setEditValue(hex2(data[selStart], true));
  }, [data, dataVersion, selStart]);

  useEffect(() => {
    if (tab !== "strings" || !data) return;
    setStrings(extractStrings(data, minStringLen, MAX_STRINGS));
  }, [tab, data, dataVersion, minStringLen]);

  useEffect(() => {
    if (tab !== "analysis" || !data) return;

    let cancelled = false;
    setHashing(true);

    (async () => {
      const crc = crc32(data);
      let sha1 = "";
      let sha256 = "";

      try {
        sha1 = await digestHex("SHA-1", data);
        sha256 = await digestHex("SHA-256", data);
      } catch {
        sha1 = "unavailable";
        sha256 = "unavailable";
      }

      if (!cancelled) {
        setHashes({ crc32: crc, sha1, sha256 });
        setHashing(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [tab, data, dataVersion]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const mod = event.ctrlKey || event.metaKey;

      if (mod && event.key.toLowerCase() === "f" && data) {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
      if (mod && event.key.toLowerCase() === "g" && data) {
        event.preventDefault();
        gotoInputRef.current?.focus();
      }
      if (event.key === "F3" && matches.length) {
        event.preventDefault();
        goToMatch(event.shiftKey ? currentMatch - 1 : currentMatch + 1);
      }
      if (event.key === "Escape") {
        setOpenMenu(null);
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* ------------------------------------------------------------------ */
  /*  Notifications                                                      */
  /* ------------------------------------------------------------------ */

  const notify = (kind: ToastKind, message: string) => {
    setToast({ kind, message });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 4200);
  };

  /* ------------------------------------------------------------------ */
  /*  File handling                                                      */
  /* ------------------------------------------------------------------ */

  const resetWorkspace = () => {
    setSelAnchor(null);
    setSelFocus(null);
    setMatches([]);
    setCurrentMatch(0);
    setMatchLength(0);
    setStrings([]);
    setHashes(null);
    setEdits(new Map());
    setGotoValue("");
    setSearchText("");
  };

  const loadFile = async (selected?: File | null) => {
    if (!selected) return;

    if (selected.size === 0) {
      notify("error", "That file is empty.");
      return;
    }
    if (selected.size > MAX_FILE_SIZE) {
      notify("error", "File exceeds the 50 MB limit.");
      return;
    }

    setLoading(true);

    try {
      const buffer = await selected.arrayBuffer();
      setData(new Uint8Array(buffer));
      setDataVersion((v) => v + 1);
      setFile(selected);
      setTab("inspector");
      resetWorkspace();
      notify("success", `Loaded “${selected.name}”.`);
    } catch {
      notify("error", "Unable to read that file. Please try another one.");
      setData(null);
      setFile(null);
    } finally {
      setLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const clearWorkspace = () => {
    setFile(null);
    setData(null);
    resetWorkspace();
    notify("info", "Workspace cleared.");
  };

  /* ------------------------------------------------------------------ */
  /*  Scrolling                                                          */
  /* ------------------------------------------------------------------ */

  const handleScroll = () => {
    const node = scrollRef.current;
    if (!node) return;
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      setScrollTop(node.scrollTop);
    });
  };

  const jumpToOffset = (offset: number, select = false) => {
    const node = scrollRef.current;
    if (!node || !data) return;

    const clamped = Math.max(0, Math.min(offset, Math.max(0, data.length - 1)));
    const row = Math.floor(clamped / bytesPerRow);
    const target = row * ROW_HEIGHT - node.clientHeight / 2 + ROW_HEIGHT / 2;
    node.scrollTop = Math.max(0, target * scrollScale);
    setScrollTop(node.scrollTop);

    if (select) {
      setSelAnchor(clamped);
      setSelFocus(clamped);
    }
  };

  /* ------------------------------------------------------------------ */
  /*  Selection                                                          */
  /* ------------------------------------------------------------------ */

  const handleByteMouseDown = (event: React.MouseEvent) => {
    if (!data) return;
    const target = event.target as HTMLElement;
    const raw = target.dataset.off;
    if (raw === undefined) return;

    event.preventDefault();
    const offset = Number(raw);
    if (Number.isNaN(offset)) return;

    if (event.shiftKey && selAnchor !== null) {
      setSelFocus(offset);
      return;
    }

    draggingByteRef.current = true;
    setSelAnchor(offset);
    setSelFocus(offset);
  };

  const handleByteMouseOver = (event: React.MouseEvent) => {
    if (!draggingByteRef.current) return;
    const target = event.target as HTMLElement;
    const raw = target.dataset.off;
    if (raw === undefined) return;
    const offset = Number(raw);
    if (!Number.isNaN(offset)) setSelFocus(offset);
  };

  /* ------------------------------------------------------------------ */
  /*  Search                                                             */
  /* ------------------------------------------------------------------ */

  const parsePattern = (): Uint8Array | null => {
    const raw = searchText.trim();
    if (!raw) {
      notify("error", "Enter something to search for.");
      return null;
    }

    if (searchMode === "hex") {
      const cleaned = raw
        .replace(/0x/gi, "")
        .replace(/[\s,;:_-]+/g, "");

      if (!cleaned || cleaned.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(cleaned)) {
        notify("error", "Enter valid hex bytes, e.g. 4D 5A or FF D8 FF.");
        return null;
      }

      const bytes = new Uint8Array(cleaned.length / 2);
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
      }
      return bytes;
    }

    return new TextEncoder().encode(searchText);
  };

  const runSearch = () => {
    if (!data) return;

    const pattern = parsePattern();
    if (!pattern) return;

    setSearching(true);

    window.setTimeout(() => {
      const found = findMatches(
        data,
        pattern,
        ignoreCase && searchMode === "text",
        MAX_MATCHES
      );

      setMatches(found);
      setMatchLength(pattern.length);
      setCurrentMatch(0);
      setSearching(false);

      if (!found.length) {
        notify("info", "No matching bytes found.");
        return;
      }

      notify(
        "success",
        `${found.length}${found.length >= MAX_MATCHES ? "+" : ""} match(es) found.`
      );
      jumpToOffset(found[0]);
    }, 0);
  };

  const goToMatch = (index: number) => {
    if (!matches.length) return;
    const next = ((index % matches.length) + matches.length) % matches.length;
    setCurrentMatch(next);
    jumpToOffset(matches[next]);
  };

  const clearSearch = () => {
    setMatches([]);
    setCurrentMatch(0);
    setMatchLength(0);
    notify("info", "Search cleared.");
  };

  const handleGoto = () => {
    if (!data) return;
    const raw = gotoValue.trim();
    if (!raw) return;

    let value: number | null = null;
    if (/^0x[0-9a-f]+$/i.test(raw)) value = parseInt(raw.slice(2), 16);
    else if (/^[0-9]+$/.test(raw)) value = parseInt(raw, 10);
    else if (/^[0-9a-f]+$/i.test(raw)) value = parseInt(raw, 16);

    if (value === null || Number.isNaN(value)) {
      notify("error", "Invalid offset value.");
      return;
    }
    if (value >= data.length) {
      notify("error", "Offset is past the end of the file.");
      return;
    }
    jumpToOffset(value, true);
  };

  /* ------------------------------------------------------------------ */
  /*  Clipboard & exports                                                */
  /* ------------------------------------------------------------------ */

  const copyText = async (text: string, message: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify("success", message);
    } catch {
      notify("error", "Clipboard unavailable — copy manually instead.");
    }
  };

  const selectionRange = (): [number, number] | null => {
    if (!data || selStart === null || selEnd === null) return null;
    return [selStart, Math.min(selEnd, data.length - 1)];
  };

  const copyHex = () => {
    if (!data) return;
    const range = selectionRange();
    const start = range ? range[0] : 0;
    const end = range ? range[1] : data.length - 1;
    const length = end - start + 1;

    if (length > MAX_TEXT_COPY) {
      notify("error", `Range too large (${length.toLocaleString()} bytes).`);
      return;
    }

    const parts: string[] = [];
    for (let i = start; i <= end; i++) parts.push(hex2(data[i], uppercase));
    copyText(parts.join(" "), `Copied ${length.toLocaleString()} bytes as hex.`);
  };

  const copyAscii = () => {
    if (!data) return;
    const range = selectionRange();
    const start = range ? range[0] : 0;
    const end = range ? range[1] : data.length - 1;
    const length = end - start + 1;

    if (length > MAX_TEXT_COPY) {
      notify("error", `Range too large (${length.toLocaleString()} bytes).`);
      return;
    }

    let text = "";
    for (let i = start; i <= end; i++) text += asciiChar(data[i]);
    copyText(text, `Copied ${length.toLocaleString()} bytes as ASCII.`);
  };

  const copyCStyle = () => {
    if (!data) return;
    const range = selectionRange();
    const start = range ? range[0] : 0;
    const end = range ? range[1] : data.length - 1;
    const length = end - start + 1;

    if (length > MAX_TEXT_COPY) {
      notify("error", `Range too large (${length.toLocaleString()} bytes).`);
      return;
    }

    const items: string[] = [];
    for (let i = start; i <= end; i++) items.push(`0x${hex2(data[i], false)}`);
    copyText(
      `unsigned char data[${length}] = {\n  ${items.join(", ")}\n};`,
      "Copied C array."
    );
  };

  const copyPython = () => {
    if (!data) return;
    const range = selectionRange();
    const start = range ? range[0] : 0;
    const end = range ? range[1] : data.length - 1;
    const length = end - start + 1;

    if (length > MAX_TEXT_COPY) {
      notify("error", `Range too large (${length.toLocaleString()} bytes).`);
      return;
    }

    const items: string[] = [];
    for (let i = start; i <= end; i++) items.push(`0x${hex2(data[i], false)}`);
    copyText(`data = bytes([${items.join(", ")}])`, "Copied Python bytes literal.");
  };

  const copyBase64 = () => {
    if (!data) return;
    const range = selectionRange();
    const start = range ? range[0] : 0;
    const end = range ? range[1] : data.length - 1;
    const length = end - start + 1;

    if (length > MAX_TEXT_COPY) {
      notify("error", `Range too large (${length.toLocaleString()} bytes).`);
      return;
    }

    let binary = "";
    const chunk = 8192;
    for (let i = start; i <= end; i += chunk) {
      const slice = data.subarray(i, Math.min(i + chunk, end + 1));
      binary += String.fromCharCode(...slice);
    }

    try {
      copyText(btoa(binary), "Copied Base64.");
    } catch {
      notify("error", "Could not encode selection as Base64.");
    }
  };

  const exportDump = () => {
    if (!data || !file) return;

    const lines: string[] = [];

    for (let offset = 0; offset < data.length; offset += bytesPerRow) {
      const end = Math.min(offset + bytesPerRow, data.length);
      const hexParts: string[] = [];
      const asciiParts: string[] = [];

      for (let i = offset; i < end; i++) {
        hexParts.push(hex2(data[i], uppercase));
        asciiParts.push(data[i] >= 32 && data[i] <= 126 ? String.fromCharCode(data[i]) : ".");
      }

      lines.push(
        `${formatOffset(offset, "hex", 8)}  ${hexParts
          .join(" ")
          .padEnd(bytesPerRow * 3 - 1, " ")}  |${asciiParts.join("")}|`
      );
    }

    downloadBlob(
      new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }),
      `${file.name}.hex.txt`
    );
    notify("success", "Hex dump downloaded.");
  };

  const exportSelection = () => {
    if (!data) return;
    const range = selectionRange();
    if (!range) {
      notify("error", "Select a byte range first.");
      return;
    }
    const slice = data.slice(range[0], range[1] + 1);
    downloadBlob(
      new Blob([new Uint8Array(slice)], { type: "application/octet-stream" }),
      `selection-0x${formatOffset(range[0], "hex", 8)}-${slice.length}B.bin`
    );
    notify("success", "Selection exported as binary.");
  };

  const saveModifiedFile = () => {
    if (!data || !file) return;
    downloadBlob(
      new Blob([new Uint8Array(data)], { type: "application/octet-stream" }),
      file.name
    );
    notify("success", "File saved.");
  };

  /* ------------------------------------------------------------------ */
  /*  Byte editing                                                       */
  /* ------------------------------------------------------------------ */

  const applyByteEdit = () => {
    if (!data || selStart === null) return;

    const raw = editValue.trim().replace(/^0x/i, "");
    if (!/^[0-9a-fA-F]{1,2}$/.test(raw)) {
      notify("error", "Enter a hex byte, e.g. 4F.");
      return;
    }

    const value = parseInt(raw, 16);
    const offset = selStart;

    setEdits((prev) => {
      const next = new Map(prev);
      if (!next.has(offset)) next.set(offset, data[offset]);
      return next;
    });

    data[offset] = value;
    setDataVersion((v) => v + 1);
    setEditValue(hex2(value, true));
    notify("success", `Byte at 0x${formatOffset(offset, "hex", 8)} set to ${hex2(value, true)}.`);
  };

  const revertByte = (offset: number) => {
    if (!data) return;
    const original = edits.get(offset);
    if (original === undefined) return;

    data[offset] = original;
    setEdits((prev) => {
      const next = new Map(prev);
      next.delete(offset);
      return next;
    });
    setDataVersion((v) => v + 1);
    notify("info", "Byte reverted.");
  };

  const revertAllEdits = () => {
    if (!data || !edits.size) return;
    edits.forEach((original, offset) => {
      data[offset] = original;
    });
    setEdits(new Map());
    setDataVersion((v) => v + 1);
    notify("info", "All edits reverted.");
  };

  /* ------------------------------------------------------------------ */
  /*  Row rendering                                                      */
  /* ------------------------------------------------------------------ */

  const renderedRows: React.ReactNode[] = [];

  if (data) {
    for (let rowIndex = firstRow; rowIndex < lastRow; rowIndex++) {
      const rowOffset = rowIndex * bytesPerRow;
      const top = scrollTop + (rowIndex * ROW_HEIGHT - virtualTop);

      const hexCells: React.ReactNode[] = [];
      const asciiCells: React.ReactNode[] = [];

      for (let i = 0; i < bytesPerRow; i++) {
        const absolute = rowOffset + i;
        const exists = absolute < data.length;
        const byte = exists ? data[absolute] : 0;

        const stateClasses: string[] = [];
        if (exists) {
          if (currentSet.has(absolute)) stateClasses.push("is-current");
          else if (matchSet.has(absolute)) stateClasses.push("is-match");
          if (selStart !== null && selEnd !== null && absolute >= selStart && absolute <= selEnd) {
            stateClasses.push("is-sel");
          }
        }

        const isGroupEnd = (i + 1) % groupSize === 0 && i !== bytesPerRow - 1;
        const extra = isGroupEnd ? " grp" : "";
        const state = stateClasses.length ? ` ${stateClasses.join(" ")}` : "";

        hexCells.push(
          <span
            key={`h${i}`}
            className={`hx-hb${state}${extra}`}
            data-off={exists ? absolute : undefined}
          >
            {exists ? hex2(byte, uppercase) : ""}
          </span>
        );

        if (showAscii) {
          asciiCells.push(
            <span
              key={`a${i}`}
              className={`hx-ab${state}${extra}`}
              data-off={exists ? absolute : undefined}
            >
              {exists ? asciiChar(byte) : ""}
            </span>
          );
        }
      }

      renderedRows.push(
        <div
          className="hx-row"
          key={rowIndex}
          style={{ top, height: ROW_HEIGHT }}
          onMouseDown={handleByteMouseDown}
          onMouseOver={handleByteMouseOver}
        >
          <span className="hx-off">{formatOffset(rowOffset, offsetBase)}</span>
          <span className="hx-hex" style={{ width: `${hexColumnCh}ch` }}>
            {hexCells}
          </span>
          {showAscii && (
            <span className="hx-ascii" style={{ width: `${asciiColumnCh}ch` }}>
              {asciiCells}
            </span>
          )}
        </div>
      );
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Render                                                             */
  /* ------------------------------------------------------------------ */

  return (
    <div className="hx-root" data-theme={theme}>
      {/* ---------------- Header ---------------- */}
      <header className="hx-top">
        <div className="hx-brand">
          <span className="hx-logo">01</span>
          <div className="hx-brand-text">
            <h1>
              HexForge <em>Pro</em>
            </h1>
            <p>Hex viewer · byte inspector · binary analyzer</p>
          </div>
        </div>

        <div className="hx-top-actions">
          <button
            type="button"
            className="hx-ghost"
            onClick={() => setTheme(theme === "light" ? "dark" : "light")}
            title="Toggle theme"
          >
            {theme === "light" ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
              </svg>
            )}
            <span>{theme === "light" ? "Dark" : "Light"}</span>
          </button>

          {data && (
            <button
              type="button"
              className="hx-primary sm"
              onClick={() => fileInputRef.current?.click()}
            >
              Open file
            </button>
          )}
        </div>
      </header>

      {/* ---------------- Empty state ---------------- */}
      {!data && (
        <section
          className={`hx-drop${dragging ? " is-drag" : ""}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node)) {
              setDragging(false);
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            loadFile(event.dataTransfer.files?.[0]);
          }}
        >
          <div className="hx-drop-icon">01</div>
          <h2>Drop a file to inspect its bytes</h2>
          <p>
            Open any file up to 50 MB — images, executables, archives, documents or raw
            binaries. Everything runs locally in your browser.
          </p>

          <button
            type="button"
            className="hx-primary lg"
            onClick={() => fileInputRef.current?.click()}
            disabled={loading}
          >
            {loading ? "Reading file…" : "Choose a file"}
          </button>

          <div className="hx-chips">
            <span>Hex + ASCII</span>
            <span>Byte search</span>
            <span>Data inspector</span>
            <span>Strings</span>
            <span>Hashes</span>
            <span>Byte editing</span>
          </div>
        </section>
      )}

      <input
        ref={fileInputRef}
        type="file"
        hidden
        onChange={(event) => loadFile(event.target.files?.[0])}
      />

      {/* ---------------- Toast ---------------- */}
      {toast && (
        <div className={`hx-toast is-${toast.kind}`}>
          <span>{toast.message}</span>
          <button type="button" onClick={() => setToast(null)} aria-label="Dismiss">
            ✕
          </button>
        </div>
      )}

      {/* ---------------- Workspace ---------------- */}
      {data && file && (
        <>
          {/* File bar */}
          <section className="hx-filebar">
            <div className="hx-file-main">
              <span className="hx-file-icon">FILE</span>
              <div className="hx-file-meta">
                <strong>{file.name}</strong>
                <span>
                  {formatBytes(file.size)} · {fileType} ·{" "}
                  {file.lastModified
                    ? new Date(file.lastModified).toLocaleString()
                    : "unknown date"}
                </span>
              </div>
            </div>

            <div className="hx-file-stats">
              <div>
                <span>Bytes</span>
                <b>{totalBytes.toLocaleString()}</b>
              </div>
              <div>
                <span>Rows</span>
                <b>{totalRows.toLocaleString()}</b>
              </div>
              <div>
                <span>Edits</span>
                <b className={edits.size ? "dirty" : ""}>{edits.size}</b>
              </div>
            </div>

            <div className="hx-file-actions">
              {edits.size > 0 && (
                <>
                  <button type="button" className="hx-ghost sm" onClick={revertAllEdits}>
                    Revert edits
                  </button>
                  <button type="button" className="hx-primary sm" onClick={saveModifiedFile}>
                    Save file
                  </button>
                </>
              )}
              <button type="button" className="hx-ghost sm" onClick={clearWorkspace}>
                Close
              </button>
            </div>
          </section>

          {/* Toolbar */}
          <section className="hx-toolbar">
            <div className="hx-searchbar">
              <div className="hx-input-wrap">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchText}
                  onChange={(event) => setSearchText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      if (event.shiftKey && matches.length) goToMatch(currentMatch - 1);
                      else runSearch();
                    }
                  }}
                  placeholder={
                    searchMode === "hex"
                      ? "Search hex — e.g. 4D 5A FF D8"
                      : "Search text…"
                  }
                />
                <select
                  value={searchMode}
                  onChange={(event) => setSearchMode(event.target.value as SearchMode)}
                  aria-label="Search mode"
                >
                  <option value="hex">HEX</option>
                  <option value="text">TEXT</option>
                </select>
              </div>

              <button
                type="button"
                className="hx-primary sm"
                onClick={runSearch}
                disabled={searching}
              >
                {searching ? "Searching…" : "Search"}
              </button>

              {searchMode === "text" && (
                <label className="hx-check" title="Ignore case">
                  <input
                    type="checkbox"
                    checked={ignoreCase}
                    onChange={(event) => setIgnoreCase(event.target.checked)}
                  />
                  <span>Aa</span>
                </label>
              )}

              {matches.length > 0 && (
                <div className="hx-matchnav">
                  <button type="button" onClick={() => goToMatch(currentMatch - 1)} title="Previous (Shift+F3)">
                    ↑
                  </button>
                  <span>
                    {currentMatch + 1} / {matches.length}
                  </span>
                  <button type="button" onClick={() => goToMatch(currentMatch + 1)} title="Next (F3)">
                    ↓
                  </button>
                  <button type="button" className="clear" onClick={clearSearch} title="Clear search">
                    ✕
                  </button>
                </div>
              )}
            </div>

            <div className="hx-goto">
              <input
                ref={gotoInputRef}
                type="text"
                value={gotoValue}
                placeholder="Go to offset — 0x1A00 or 6656"
                onChange={(event) => setGotoValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") handleGoto();
                }}
              />
              <button type="button" className="hx-ghost sm" onClick={handleGoto}>
                Go
              </button>
            </div>

            <div className="hx-menus">
              <div className="hx-menu-wrap">
                <button
                  type="button"
                  className="hx-ghost sm"
                  onClick={() => setOpenMenu(openMenu === "copy" ? null : "copy")}
                >
                  Copy ▾
                </button>
                {openMenu === "copy" && (
                  <>
                    <div className="hx-backdrop" onClick={() => setOpenMenu(null)} />
                    <div className="hx-menu">
                      <button type="button" onClick={() => { copyHex(); setOpenMenu(null); }}>
                        Hex bytes
                      </button>
                      <button type="button" onClick={() => { copyAscii(); setOpenMenu(null); }}>
                        ASCII text
                      </button>
                      <button type="button" onClick={() => { copyBase64(); setOpenMenu(null); }}>
                        Base64
                      </button>
                      <button type="button" onClick={() => { copyCStyle(); setOpenMenu(null); }}>
                        C array
                      </button>
                      <button type="button" onClick={() => { copyPython(); setOpenMenu(null); }}>
                        Python bytes
                      </button>
                    </div>
                  </>
                )}
              </div>

              <div className="hx-menu-wrap">
                <button
                  type="button"
                  className="hx-ghost sm"
                  onClick={() => setOpenMenu(openMenu === "export" ? null : "export")}
                >
                  Export ▾
                </button>
                {openMenu === "export" && (
                  <>
                    <div className="hx-backdrop" onClick={() => setOpenMenu(null)} />
                    <div className="hx-menu">
                      <button type="button" onClick={() => { exportDump(); setOpenMenu(null); }}>
                        Hex dump (.txt)
                      </button>
                      <button type="button" onClick={() => { exportSelection(); setOpenMenu(null); }}>
                        Selection (.bin)
                      </button>
                      <button type="button" onClick={() => { saveModifiedFile(); setOpenMenu(null); }}>
                        Save modified file
                      </button>
                    </div>
                  </>
                )}
              </div>

              <div className="hx-menu-wrap">
                <button
                  type="button"
                  className="hx-ghost sm"
                  onClick={() => setOpenMenu(openMenu === "view" ? null : "view")}
                >
                  View ▾
                </button>
                {openMenu === "view" && (
                  <>
                    <div className="hx-backdrop" onClick={() => setOpenMenu(null)} />
                    <div className="hx-menu wide">
                      <label className="hx-menu-field">
                        <span>Bytes per row</span>
                        <select
                          value={bytesPerRow}
                          onChange={(event) => setBytesPerRow(Number(event.target.value))}
                        >
                          <option value={8}>8</option>
                          <option value={16}>16</option>
                          <option value={24}>24</option>
                          <option value={32}>32</option>
                        </select>
                      </label>
                      <label className="hx-menu-field">
                        <span>Grouping</span>
                        <select
                          value={groupSize}
                          onChange={(event) => setGroupSize(Number(event.target.value))}
                        >
                          <option value={1}>1</option>
                          <option value={2}>2</option>
                          <option value={4}>4</option>
                          <option value={8}>8</option>
                        </select>
                      </label>
                      <label className="hx-menu-field">
                        <span>Offset base</span>
                        <select
                          value={offsetBase}
                          onChange={(event) => setOffsetBase(event.target.value as OffsetBase)}
                        >
                          <option value="hex">Hexadecimal</option>
                          <option value="dec">Decimal</option>
                        </select>
                      </label>
                      <label className="hx-menu-field">
                        <span>Hex case</span>
                        <select
                          value={uppercase ? "upper" : "lower"}
                          onChange={(event) => setUppercase(event.target.value === "upper")}
                        >
                          <option value="upper">Uppercase</option>
                          <option value="lower">Lowercase</option>
                        </select>
                      </label>
                      <label className="hx-menu-field">
                        <span>ASCII column</span>
                        <select
                          value={showAscii ? "show" : "hide"}
                          onChange={(event) => setShowAscii(event.target.value === "show")}
                        >
                          <option value="show">Visible</option>
                          <option value="hide">Hidden</option>
                        </select>
                      </label>
                    </div>
                  </>
                )}
              </div>
            </div>
          </section>

          {/* Main area */}
          <div className="hx-main">
            <section className="hx-panel">
              <div className="hx-panel-head">
                <div>
                  <h3>Hexadecimal view</h3>
                  <p>
                    Click a byte to inspect · drag to select · Shift + click to extend ·
                    Ctrl/⌘ + F to search
                  </p>
                </div>
                <div className="hx-panel-tools">
                  <span className="hx-legend">
                    <i className="dot match" /> match
                    <i className="dot current" /> current
                    <i className="dot sel" /> selection
                  </span>
                </div>
              </div>

              <div className="hx-scroll" ref={scrollRef} onScroll={handleScroll}>
                <div className="hx-head">
                  <span className="hx-off">Offset</span>
                  <span className="hx-hex" style={{ width: `${hexColumnCh}ch` }}>
                    Hexadecimal
                  </span>
                  {showAscii && (
                    <span className="hx-ascii" style={{ width: `${asciiColumnCh}ch` }}>
                      ASCII
                    </span>
                  )}
                </div>

                <div className="hx-spacer" style={{ height: spacerHeight }}>
                  {renderedRows}
                </div>
              </div>

              <div className="hx-panel-foot">
                <span>
                  {selStart !== null && selEnd !== null ? (
                    <>
                      Selection: <b>0x{formatOffset(selStart, "hex", 8)}</b> –{" "}
                      <b>0x{formatOffset(selEnd, "hex", 8)}</b> ({selLength.toLocaleString()}{" "}
                      byte{selLength === 1 ? "" : "s"})
                    </>
                  ) : (
                    <>No selection — click any byte to inspect it.</>
                  )}
                </span>
                <span>
                  {totalBytes.toLocaleString()} bytes · {totalRows.toLocaleString()} rows
                </span>
              </div>
            </section>

            {/* Sidebar */}
            <aside className="hx-side">
              <div className="hx-tabs">
                <button
                  type="button"
                  className={tab === "inspector" ? "on" : ""}
                  onClick={() => setTab("inspector")}
                >
                  Inspector
                </button>
                <button
                  type="button"
                  className={tab === "analysis" ? "on" : ""}
                  onClick={() => setTab("analysis")}
                >
                  Analysis
                </button>
                <button
                  type="button"
                  className={tab === "strings" ? "on" : ""}
                  onClick={() => setTab("strings")}
                >
                  Strings
                </button>
              </div>

              <div className="hx-tabbody">
                {/* ------- Inspector ------- */}
                {tab === "inspector" && (
                  <>
                    {selStart === null ? (
                      <p className="hx-hint">
                        Click any byte in the hex view to inspect its value, decode it into
                        numbers, or edit it.
                      </p>
                    ) : (
                      <>
                        <div className="hx-kv">
                          <span>Offset</span>
                          <b>0x{formatOffset(selStart, "hex", 8)}</b>
                        </div>
                        <div className="hx-kv">
                          <span>Decimal</span>
                          <b>{selStart.toLocaleString()}</b>
                        </div>
                        <div className="hx-kv">
                          <span>Selection</span>
                          <b>
                            {selLength.toLocaleString()} byte{selLength === 1 ? "" : "s"}
                          </b>
                        </div>

                        <div className="hx-subhead">Interpreted values</div>
                        <div className="hx-values">
                          {interpretations.map((row) => (
                            <div className="hx-value" key={row.label}>
                              <span>{row.label}</span>
                              <b>{row.value}</b>
                            </div>
                          ))}
                        </div>

                        {selLength === 1 && (
                          <>
                            <div className="hx-subhead">Edit byte</div>
                            <div className="hx-edit-row">
                              <input
                                value={editValue}
                                maxLength={2}
                                spellCheck={false}
                                onChange={(event) => setEditValue(event.target.value)}
                                onKeyDown={(event) => {
                                  if (event.key === "Enter") applyByteEdit();
                                }}
                                placeholder="00"
                              />
                              <button type="button" className="hx-primary sm" onClick={applyByteEdit}>
                                Apply
                              </button>
                              {edits.has(selStart) && (
                                <button
                                  type="button"
                                  className="hx-ghost sm"
                                  onClick={() => revertByte(selStart)}
                                >
                                  Revert
                                </button>
                              )}
                            </div>
                          </>
                        )}

                        <div className="hx-subhead">Quick actions</div>
                        <div className="hx-quick">
                          <button type="button" onClick={copyHex}>
                            Copy hex
                          </button>
                          <button type="button" onClick={copyAscii}>
                            Copy ASCII
                          </button>
                          <button type="button" onClick={exportSelection}>
                            Export .bin
                          </button>
                        </div>
                      </>
                    )}
                  </>
                )}

                {/* ------- Analysis ------- */}
                {tab === "analysis" && (
                  <>
                    {!analysis ? (
                      <p className="hx-hint">Analyzing…</p>
                    ) : (
                      <>
                        <div className="hx-stats">
                          <div className="hx-stat">
                            <span>Total bytes</span>
                            <b>{totalBytes.toLocaleString()}</b>
                          </div>
                          <div className="hx-stat">
                            <span>Printable</span>
                            <b>{analysis.printable.toLocaleString()}</b>
                          </div>
                          <div className="hx-stat">
                            <span>Non-printable</span>
                            <b>{analysis.nonPrintable.toLocaleString()}</b>
                          </div>
                          <div className="hx-stat">
                            <span>Unique bytes</span>
                            <b>{analysis.unique} / 256</b>
                          </div>
                          <div className="hx-stat">
                            <span>Entropy</span>
                            <b>{analysis.entropy.toFixed(4)} bits</b>
                          </div>
                          <div className="hx-stat">
                            <span>Detected type</span>
                            <b className="small">{fileType}</b>
                          </div>
                        </div>

                        <div className="hx-subhead">Most frequent bytes</div>
                        <div className="hx-bars">
                          {analysis.top.map(({ byte, count }) => (
                            <div className="hx-bar" key={byte}>
                              <span className="hx-bar-label">
                                {hex2(byte, true)}
                                <em>{asciiChar(byte)}</em>
                              </span>
                              <span className="hx-bar-track">
                                <span
                                  className="hx-bar-fill"
                                  style={{
                                    width: `${(count / (analysis.top[0]?.count || 1)) * 100}%`,
                                  }}
                                />
                              </span>
                              <span className="hx-bar-count">{count.toLocaleString()}</span>
                            </div>
                          ))}
                        </div>

                        <div className="hx-subhead">Checksums</div>
                        {hashing ? (
                          <p className="hx-hint">Computing hashes…</p>
                        ) : hashes ? (
                          <div className="hx-hashes">
                            <div className="hx-hash">
                              <span>CRC32</span>
                              <b>{hashes.crc32}</b>
                            </div>
                            <div className="hx-hash">
                              <span>SHA-1</span>
                              <b>{hashes.sha1}</b>
                            </div>
                            <div className="hx-hash">
                              <span>SHA-256</span>
                              <b>{hashes.sha256}</b>
                            </div>
                          </div>
                        ) : null}
                      </>
                    )}
                  </>
                )}

                {/* ------- Strings ------- */}
                {tab === "strings" && (
                  <>
                    <div className="hx-strings-head">
                      <label>
                        Min length
                        <input
                          type="number"
                          min={2}
                          max={40}
                          value={minStringLen}
                          onChange={(event) =>
                            setMinStringLen(
                              Math.max(2, Math.min(40, Number(event.target.value) || 4))
                            )
                          }
                        />
                      </label>
                      <span>{strings.length.toLocaleString()} found</span>
                    </div>

                    {strings.length === 0 ? (
                      <p className="hx-hint">No printable strings match this length.</p>
                    ) : (
                      <div className="hx-strings-list">
                        {strings.map((item) => (
                          <button
                            type="button"
                            className="hx-string"
                            key={item.offset}
                            onClick={() => jumpToOffset(item.offset, true)}
                          >
                            <span className="off">
                              {formatOffset(item.offset, offsetBase)}
                            </span>
                            <span className="txt">{item.text}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </aside>
          </div>
        </>
      )}

      {/* ---------------- Styles ---------------- */}
      <style jsx>{`
        .hx-root {
          --accent: #ff5a1f;
          --accent-2: #e64a14;
          --accent-soft: rgba(255, 90, 31, 0.14);
          --accent-softer: rgba(255, 90, 31, 0.07);

          --bg: #f4f4f7;
          --panel: #ffffff;
          --panel-2: #fafafb;
          --panel-3: #f1f1f5;
          --text: #14141a;
          --text-2: #55555f;
          --muted: #8b8b96;
          --border: #e7e7ee;
          --border-2: #d8d8e2;
          --shadow-sm: 0 1px 2px rgba(18, 18, 26, 0.05);
          --shadow-md: 0 18px 40px -18px rgba(18, 18, 26, 0.22);

          --mono: "SF Mono", "SFMono-Regular", ui-monospace, Menlo, Consolas,
            "Liberation Mono", monospace;
          --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto,
            Helvetica, Arial, sans-serif;

          display: flex;
          flex-direction: column;
          gap: 14px;
          padding: 16px;
          border-radius: 20px;
          background: var(--bg);
          color: var(--text);
          font-family: var(--sans);
          -webkit-font-smoothing: antialiased;
          min-width: 0;
        }

        .hx-root *,
        .hx-root *::before,
        .hx-root *::after {
          box-sizing: border-box;
        }

        .hx-root[data-theme="dark"] {
          --bg: #0c0c10;
          --panel: #15151b;
          --panel-2: #1a1a21;
          --panel-3: #202028;
          --text: #f2f2f6;
          --text-2: #b4b4c0;
          --muted: #7a7a87;
          --border: #26262f;
          --border-2: #33333e;
          --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.4);
          --shadow-md: 0 18px 40px -18px rgba(0, 0, 0, 0.7);
          --accent-soft: rgba(255, 90, 31, 0.2);
          --accent-softer: rgba(255, 90, 31, 0.1);
        }

        /* ---------------- Header ---------------- */
        .hx-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          flex-wrap: wrap;
          padding: 4px 4px 0;
        }

        .hx-brand {
          display: flex;
          align-items: center;
          gap: 12px;
          min-width: 0;
        }

        .hx-logo {
          display: grid;
          place-items: center;
          width: 42px;
          height: 42px;
          flex: 0 0 42px;
          border-radius: 12px;
          background: linear-gradient(140deg, #ff5a1f, #e64a14);
          color: #fff;
          font-size: 15px;
          font-weight: 900;
          letter-spacing: -0.5px;
          box-shadow: 0 8px 18px -8px rgba(255, 90, 31, 0.9);
        }

        .hx-brand-text h1 {
          margin: 0;
          font-size: 17px;
          font-weight: 800;
          letter-spacing: -0.02em;
        }

        .hx-brand-text h1 em {
          font-style: normal;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--accent);
          border: 1px solid var(--accent-soft);
          background: var(--accent-softer);
          border-radius: 5px;
          padding: 1px 5px;
          margin-left: 4px;
          vertical-align: middle;
        }

        .hx-brand-text p {
          margin: 2px 0 0;
          font-size: 11.5px;
          color: var(--muted);
        }

        .hx-top-actions {
          display: flex;
          align-items: center;
          gap: 8px;
        }

        /* ---------------- Buttons ---------------- */
        .hx-primary,
        .hx-ghost {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          border-radius: 9px;
          font-family: inherit;
          font-size: 12.5px;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.16s ease, border-color 0.16s ease,
            color 0.16s ease, transform 0.12s ease;
          white-space: nowrap;
        }

        .hx-primary {
          border: 1px solid transparent;
          background: linear-gradient(180deg, #ff5a1f, #e64a14);
          color: #fff;
          padding: 10px 16px;
          box-shadow: 0 8px 18px -10px rgba(255, 90, 31, 0.95);
        }

        .hx-primary:hover {
          transform: translateY(-1px);
        }

        .hx-primary:disabled {
          opacity: 0.6;
          cursor: not-allowed;
          transform: none;
        }

        .hx-primary.lg {
          padding: 13px 26px;
          font-size: 14px;
          border-radius: 11px;
        }

        .hx-primary.sm {
          padding: 8px 12px;
          font-size: 12px;
        }

        .hx-ghost {
          border: 1px solid var(--border);
          background: var(--panel);
          color: var(--text-2);
          padding: 9px 13px;
        }

        .hx-ghost:hover {
          border-color: var(--accent);
          color: var(--accent-2);
        }

        .hx-ghost.sm {
          padding: 8px 11px;
          font-size: 12px;
        }

        /* ---------------- Dropzone ---------------- */
        .hx-drop {
          display: flex;
          flex-direction: column;
          align-items: center;
          text-align: center;
          gap: 8px;
          padding: 54px 24px;
          border: 2px dashed var(--border-2);
          border-radius: 18px;
          background: var(--panel);
          transition: border-color 0.18s ease, background 0.18s ease;
        }

        .hx-drop.is-drag {
          border-color: var(--accent);
          background: var(--accent-softer);
        }

        .hx-drop-icon {
          display: grid;
          place-items: center;
          width: 58px;
          height: 58px;
          margin-bottom: 6px;
          border-radius: 15px;
          background: var(--accent-softer);
          color: var(--accent);
          font-size: 19px;
          font-weight: 900;
          letter-spacing: -1px;
        }

        .hx-drop h2 {
          margin: 0;
          font-size: 19px;
          letter-spacing: -0.02em;
        }

        .hx-drop p {
          margin: 0 0 12px;
          max-width: 460px;
          font-size: 12.5px;
          line-height: 1.65;
          color: var(--muted);
        }

        .hx-chips {
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 6px;
          margin-top: 16px;
        }

        .hx-chips span {
          padding: 5px 10px;
          border: 1px solid var(--border);
          border-radius: 999px;
          background: var(--panel-2);
          color: var(--text-2);
          font-size: 11px;
          font-weight: 600;
        }

        /* ---------------- Toast ---------------- */
        .hx-toast {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 11px 14px;
          border-radius: 10px;
          font-size: 12.5px;
          font-weight: 600;
          border: 1px solid transparent;
        }

        .hx-toast.is-success {
          background: rgba(23, 158, 84, 0.1);
          border-color: rgba(23, 158, 84, 0.25);
          color: #16794a;
        }

        .hx-toast.is-error {
          background: rgba(220, 38, 38, 0.1);
          border-color: rgba(220, 38, 38, 0.25);
          color: #b91c1c;
        }

        .hx-toast.is-info {
          background: var(--accent-softer);
          border-color: var(--accent-soft);
          color: var(--accent-2);
        }

        .hx-root[data-theme="dark"] .hx-toast.is-success {
          color: #4ade80;
        }
        .hx-root[data-theme="dark"] .hx-toast.is-error {
          color: #f87171;
        }

        .hx-toast button {
          border: 0;
          background: transparent;
          color: inherit;
          font-size: 12px;
          cursor: pointer;
          opacity: 0.7;
        }

        /* ---------------- File bar ---------------- */
        .hx-filebar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          flex-wrap: wrap;
          padding: 14px 16px;
          border: 1px solid var(--border);
          border-radius: 14px;
          background: var(--panel);
          box-shadow: var(--shadow-sm);
        }

        .hx-file-main {
          display: flex;
          align-items: center;
          gap: 12px;
          min-width: 0;
        }

        .hx-file-icon {
          display: grid;
          place-items: center;
          width: 42px;
          height: 42px;
          flex: 0 0 42px;
          border-radius: 11px;
          background: var(--accent-softer);
          color: var(--accent-2);
          font-size: 10px;
          font-weight: 900;
          letter-spacing: 0.04em;
        }

        .hx-file-meta {
          display: flex;
          flex-direction: column;
          gap: 3px;
          min-width: 0;
        }

        .hx-file-meta strong {
          font-size: 13.5px;
          overflow-wrap: anywhere;
        }

        .hx-file-meta span {
          font-size: 11.5px;
          color: var(--muted);
          overflow-wrap: anywhere;
        }

        .hx-file-stats {
          display: flex;
          align-items: center;
          gap: 18px;
        }

        .hx-file-stats > div {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .hx-file-stats span {
          font-size: 10.5px;
          text-transform: uppercase;
          letter-spacing: 0.06em;
          color: var(--muted);
          font-weight: 700;
        }

        .hx-file-stats b {
          font-size: 13px;
          font-variant-numeric: tabular-nums;
        }

        .hx-file-stats b.dirty {
          color: var(--accent);
        }

        .hx-file-actions {
          display: flex;
          gap: 8px;
          flex-wrap: wrap;
        }

        /* ---------------- Toolbar ---------------- */
        .hx-toolbar {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
          padding: 12px;
          border: 1px solid var(--border);
          border-radius: 14px;
          background: var(--panel);
          box-shadow: var(--shadow-sm);
        }

        .hx-searchbar {
          display: flex;
          align-items: center;
          gap: 8px;
          flex: 1 1 340px;
          min-width: 0;
        }

        .hx-input-wrap {
          display: flex;
          align-items: center;
          gap: 8px;
          flex: 1 1 auto;
          min-width: 0;
          padding: 0 8px 0 11px;
          height: 38px;
          border: 1px solid var(--border-2);
          border-radius: 9px;
          background: var(--panel-2);
          color: var(--muted);
          transition: border-color 0.16s ease, box-shadow 0.16s ease;
        }

        .hx-input-wrap:focus-within {
          border-color: var(--accent);
          box-shadow: 0 0 0 3px var(--accent-soft);
        }

        .hx-input-wrap input {
          flex: 1 1 auto;
          min-width: 0;
          border: 0;
          outline: 0;
          background: transparent;
          color: var(--text);
          font-family: inherit;
          font-size: 12.5px;
        }

        .hx-input-wrap input::placeholder {
          color: var(--muted);
        }

        .hx-input-wrap select {
          border: 0;
          border-left: 1px solid var(--border);
          outline: 0;
          background: transparent;
          color: var(--text-2);
          font-family: inherit;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.05em;
          padding: 4px 2px 4px 9px;
          cursor: pointer;
        }

        .hx-check {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 0 8px;
          height: 38px;
          border: 1px solid var(--border-2);
          border-radius: 9px;
          background: var(--panel-2);
          font-size: 11.5px;
          font-weight: 700;
          color: var(--text-2);
          cursor: pointer;
          user-select: none;
        }

        .hx-check input {
          accent-color: var(--accent);
          cursor: pointer;
        }

        .hx-matchnav {
          display: flex;
          align-items: center;
          gap: 4px;
          padding: 3px;
          border: 1px solid var(--border);
          border-radius: 9px;
          background: var(--panel-2);
        }

        .hx-matchnav button {
          width: 26px;
          height: 26px;
          border: 0;
          border-radius: 6px;
          background: transparent;
          color: var(--text-2);
          font-size: 12px;
          font-weight: 800;
          cursor: pointer;
        }

        .hx-matchnav button:hover {
          background: var(--accent-soft);
          color: var(--accent-2);
        }

        .hx-matchnav button.clear:hover {
          background: rgba(220, 38, 38, 0.12);
          color: #dc2626;
        }

        .hx-matchnav span {
          font-size: 11.5px;
          font-weight: 700;
          color: var(--text-2);
          font-variant-numeric: tabular-nums;
          padding: 0 4px;
          white-space: nowrap;
        }

        .hx-goto {
          display: flex;
          align-items: center;
          gap: 6px;
          flex: 0 1 250px;
        }

        .hx-goto input {
          width: 100%;
          height: 38px;
          min-width: 0;
          padding: 0 11px;
          border: 1px solid var(--border-2);
          border-radius: 9px;
          outline: 0;
          background: var(--panel-2);
          color: var(--text);
          font-family: inherit;
          font-size: 12.5px;
        }

        .hx-goto input:focus {
          border-color: var(--accent);
          box-shadow: 0 0 0 3px var(--accent-soft);
        }

        .hx-menus {
          display: flex;
          align-items: center;
          gap: 6px;
          margin-left: auto;
        }

        .hx-menu-wrap {
          position: relative;
        }

        .hx-backdrop {
          position: fixed;
          inset: 0;
          z-index: 40;
        }

        .hx-menu {
          position: absolute;
          top: calc(100% + 6px);
          right: 0;
          z-index: 41;
          display: flex;
          flex-direction: column;
          min-width: 178px;
          padding: 6px;
          border: 1px solid var(--border);
          border-radius: 11px;
          background: var(--panel);
          box-shadow: var(--shadow-md);
        }

        .hx-menu.wide {
          min-width: 230px;
        }

        .hx-menu > button {
          padding: 9px 10px;
          border: 0;
          border-radius: 7px;
          background: transparent;
          color: var(--text-2);
          font-family: inherit;
          font-size: 12.5px;
          font-weight: 600;
          text-align: left;
          cursor: pointer;
        }

        .hx-menu > button:hover {
          background: var(--accent-softer);
          color: var(--accent-2);
        }

        .hx-menu-field {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 7px 10px;
          font-size: 12px;
          color: var(--text-2);
        }

        .hx-menu-field select {
          border: 1px solid var(--border-2);
          border-radius: 6px;
          background: var(--panel-2);
          color: var(--text);
          font-family: inherit;
          font-size: 11.5px;
          padding: 4px 6px;
          outline: 0;
          cursor: pointer;
        }

        /* ---------------- Main layout ---------------- */
        .hx-main {
          display: grid;
          grid-template-columns: minmax(0, 1fr) 330px;
          gap: 14px;
          align-items: start;
        }

        .hx-panel,
        .hx-side {
          border: 1px solid var(--border);
          border-radius: 14px;
          background: var(--panel);
          box-shadow: var(--shadow-sm);
          min-width: 0;
        }

        .hx-panel {
          padding: 14px;
        }

        .hx-panel-head {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
          margin-bottom: 11px;
        }

        .hx-panel-head h3 {
          margin: 0 0 3px;
          font-size: 14px;
          letter-spacing: -0.01em;
        }

        .hx-panel-head p {
          margin: 0;
          font-size: 11.5px;
          color: var(--muted);
        }

        .hx-legend {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-size: 10.5px;
          color: var(--muted);
          font-weight: 600;
          white-space: nowrap;
        }

        .hx-legend .dot {
          width: 9px;
          height: 9px;
          border-radius: 3px;
          display: inline-block;
          margin-left: 6px;
        }

        .hx-legend .dot.match {
          background: var(--accent-soft);
          box-shadow: inset 0 0 0 1px var(--accent-soft);
        }

        .hx-legend .dot.current {
          background: var(--accent);
        }

        .hx-legend .dot.sel {
          background: var(--accent-2);
          opacity: 0.55;
        }

        /* ---------------- Hex viewport ---------------- */
        .hx-scroll {
          position: relative;
          height: min(66vh, 680px);
          min-height: 320px;
          overflow: auto;
          border: 1px solid var(--border);
          border-radius: 11px;
          background: var(--panel-2);
          scrollbar-width: thin;
        }

        .hx-scroll::-webkit-scrollbar {
          width: 11px;
          height: 11px;
        }

        .hx-scroll::-webkit-scrollbar-thumb {
          background: var(--border-2);
          border-radius: 999px;
          border: 3px solid var(--panel-2);
        }

        .hx-head {
          position: sticky;
          top: 0;
          z-index: 5;
          display: flex;
          align-items: center;
          gap: 16px;
          height: 30px;
          padding: 0 14px;
          border-bottom: 1px solid var(--border);
          background: var(--panel-3);
          color: var(--muted);
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          white-space: nowrap;
        }

        .hx-spacer {
          position: relative;
        }

        .hx-row {
          position: absolute;
          left: 0;
          display: flex;
          align-items: center;
          gap: 16px;
          padding: 0 14px;
          width: max-content;
          min-width: 100%;
          font-family: var(--mono);
          font-size: 12.5px;
          line-height: 1;
          white-space: pre;
          user-select: none;
          cursor: crosshair;
        }

        .hx-row:hover {
          background: var(--accent-softer);
        }

        .hx-off {
          display: inline-block;
          width: 9ch;
          flex: 0 0 auto;
          color: var(--accent-2);
          font-weight: 700;
          opacity: 0.85;
        }

        .hx-head .hx-off,
        .hx-head .hx-hex,
        .hx-head .hx-ascii {
          color: var(--muted);
          font-family: var(--sans);
          font-weight: 800;
        }

        .hx-hex,
        .hx-ascii {
          flex: 0 0 auto;
          display: inline-block;
        }

        .hx-ascii {
          color: var(--muted);
        }

        .hx-hb,
        .hx-ab {
          display: inline-block;
          text-align: center;
          border-radius: 3px;
        }

        .hx-hb {
          width: 2ch;
          margin-right: 0.6ch;
        }

        .hx-ab {
          width: 1ch;
        }

        .hx-hb.grp {
          margin-right: 1.5ch;
        }

        .hx-ab.grp {
          margin-right: 1ch;
        }

        .hx-hb.is-match,
        .hx-ab.is-match {
          background: var(--accent-soft);
          color: var(--accent-2);
          font-weight: 800;
        }

        .hx-hb.is-current,
        .hx-ab.is-current {
          background: var(--accent);
          color: #fff;
          font-weight: 800;
        }

        .hx-hb.is-sel,
        .hx-ab.is-sel {
          background: rgba(230, 74, 20, 0.28);
          box-shadow: inset 0 0 0 1px rgba(230, 74, 20, 0.45);
          color: var(--text);
        }

        .hx-hb.is-current.is-sel,
        .hx-ab.is-current.is-sel {
          background: var(--accent);
          color: #fff;
        }

        .hx-panel-foot {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
          margin-top: 10px;
          font-size: 11px;
          color: var(--muted);
        }

        .hx-panel-foot b {
          color: var(--text-2);
          font-weight: 700;
          font-variant-numeric: tabular-nums;
        }

        /* ---------------- Sidebar ---------------- */
        .hx-side {
          position: sticky;
          top: 12px;
          overflow: hidden;
        }

        .hx-tabs {
          display: flex;
          gap: 2px;
          padding: 6px;
          border-bottom: 1px solid var(--border);
          background: var(--panel-2);
        }

        .hx-tabs button {
          flex: 1 1 0;
          padding: 8px 6px;
          border: 0;
          border-radius: 8px;
          background: transparent;
          color: var(--muted);
          font-family: inherit;
          font-size: 11.5px;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.16s ease, color 0.16s ease;
        }

        .hx-tabs button:hover {
          color: var(--text-2);
        }

        .hx-tabs button.on {
          background: var(--panel);
          color: var(--accent-2);
          box-shadow: var(--shadow-sm);
        }

        .hx-tabbody {
          padding: 14px;
          max-height: 640px;
          overflow: auto;
          scrollbar-width: thin;
        }

        .hx-hint {
          margin: 0;
          font-size: 12px;
          line-height: 1.7;
          color: var(--muted);
        }

        .hx-subhead {
          margin: 16px 0 8px;
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 0.08em;
          text-transform: uppercase;
          color: var(--muted);
        }

        .hx-kv {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 8px 10px;
          border-radius: 8px;
          background: var(--panel-2);
          font-size: 12px;
        }

        .hx-kv + .hx-kv {
          margin-top: 5px;
        }

        .hx-kv span {
          color: var(--muted);
        }

        .hx-kv b {
          font-family: var(--mono);
          font-size: 12px;
          font-variant-numeric: tabular-nums;
        }

        .hx-values {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .hx-value {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 6px 10px;
          border: 1px solid var(--border);
          border-radius: 8px;
          font-size: 11.5px;
          background: var(--panel);
        }

        .hx-value span {
          color: var(--muted);
          font-weight: 600;
          white-space: nowrap;
        }

        .hx-value b {
          font-family: var(--mono);
          overflow-wrap: anywhere;
          text-align: right;
          color: var(--accent-2);
        }

        .hx-edit-row {
          display: flex;
          align-items: center;
          gap: 6px;
        }

        .hx-edit-row input {
          width: 64px;
          height: 34px;
          padding: 0 10px;
          border: 1px solid var(--border-2);
          border-radius: 8px;
          outline: 0;
          background: var(--panel-2);
          color: var(--text);
          font-family: var(--mono);
          font-size: 13px;
          text-align: center;
          text-transform: uppercase;
        }

        .hx-edit-row input:focus {
          border-color: var(--accent);
          box-shadow: 0 0 0 3px var(--accent-soft);
        }

        .hx-quick {
          display: flex;
          gap: 6px;
          flex-wrap: wrap;
        }

        .hx-quick button {
          flex: 1 1 auto;
          padding: 8px 10px;
          border: 1px solid var(--border);
          border-radius: 8px;
          background: var(--panel-2);
          color: var(--text-2);
          font-family: inherit;
          font-size: 11.5px;
          font-weight: 700;
          cursor: pointer;
        }

        .hx-quick button:hover {
          border-color: var(--accent);
          color: var(--accent-2);
          background: var(--accent-softer);
        }

        /* ---------------- Analysis ---------------- */
        .hx-stats {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 7px;
        }

        .hx-stat {
          padding: 9px 10px;
          border: 1px solid var(--border);
          border-radius: 9px;
          background: var(--panel-2);
          min-width: 0;
        }

        .hx-stat span {
          display: block;
          font-size: 10px;
          color: var(--muted);
          font-weight: 700;
          letter-spacing: 0.03em;
        }

        .hx-stat b {
          display: block;
          margin-top: 3px;
          font-size: 13px;
          font-variant-numeric: tabular-nums;
          overflow-wrap: anywhere;
        }

        .hx-stat b.small {
          font-size: 11px;
          font-weight: 700;
          color: var(--accent-2);
        }

        .hx-bars {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }

        .hx-bar {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 11px;
        }

        .hx-bar-label {
          display: inline-flex;
          align-items: center;
          gap: 4px;
          width: 58px;
          flex: 0 0 58px;
          font-family: var(--mono);
          font-weight: 700;
          color: var(--accent-2);
        }

        .hx-bar-label em {
          font-style: normal;
          color: var(--muted);
          font-weight: 400;
        }

        .hx-bar-track {
          flex: 1 1 auto;
          height: 7px;
          border-radius: 999px;
          background: var(--panel-3);
          overflow: hidden;
        }

        .hx-bar-fill {
          display: block;
          height: 100%;
          border-radius: 999px;
          background: linear-gradient(90deg, #ff5a1f, #e64a14);
        }

        .hx-bar-count {
          width: 58px;
          flex: 0 0 58px;
          text-align: right;
          color: var(--muted);
          font-variant-numeric: tabular-nums;
        }

        .hx-hashes {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }

        .hx-hash {
          padding: 8px 10px;
          border: 1px solid var(--border);
          border-radius: 8px;
          background: var(--panel-2);
        }

        .hx-hash span {
          display: block;
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: var(--muted);
        }

        .hx-hash b {
          display: block;
          margin-top: 3px;
          font-family: var(--mono);
          font-size: 10.5px;
          line-height: 1.5;
          overflow-wrap: anywhere;
          color: var(--text-2);
        }

        /* ---------------- Strings ---------------- */
        .hx-strings-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 10px;
          font-size: 11.5px;
          color: var(--muted);
        }

        .hx-strings-head label {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-weight: 600;
        }

        .hx-strings-head input {
          width: 56px;
          height: 30px;
          padding: 0 8px;
          border: 1px solid var(--border-2);
          border-radius: 7px;
          outline: 0;
          background: var(--panel-2);
          color: var(--text);
          font-family: inherit;
          font-size: 12px;
        }

        .hx-strings-list {
          display: flex;
          flex-direction: column;
          gap: 3px;
        }

        .hx-string {
          display: flex;
          align-items: baseline;
          gap: 9px;
          padding: 6px 8px;
          border: 1px solid transparent;
          border-radius: 7px;
          background: transparent;
          text-align: left;
          cursor: pointer;
          font-family: var(--mono);
          font-size: 11px;
        }

        .hx-string:hover {
          background: var(--accent-softer);
          border-color: var(--accent-soft);
        }

        .hx-string .off {
          flex: 0 0 62px;
          color: var(--accent-2);
          font-weight: 700;
          opacity: 0.8;
        }

        .hx-string .txt {
          color: var(--text-2);
          overflow-wrap: anywhere;
        }

        /* ---------------- Responsive ---------------- */
        @media (max-width: 1080px) {
          .hx-main {
            grid-template-columns: minmax(0, 1fr);
          }
          .hx-side {
            position: static;
          }
        }

        @media (max-width: 720px) {
          .hx-root {
            padding: 12px;
            border-radius: 16px;
          }
          .hx-searchbar {
            flex: 1 1 100%;
          }
          .hx-goto {
            flex: 1 1 100%;
          }
          .hx-menus {
            margin-left: 0;
            width: 100%;
          }
          .hx-menus > .hx-menu-wrap {
            flex: 1 1 auto;
          }
          .hx-menus > .hx-menu-wrap > button {
            width: 100%;
          }
          .hx-menu {
            left: 0;
            right: auto;
          }
          .hx-file-stats {
            gap: 14px;
          }
          .hx-panel-head p {
            display: none;
          }
          .hx-legend {
            display: none;
          }
          .hx-tabbody {
            max-height: 460px;
          }
        }

        @media (max-width: 480px) {
          .hx-filebar {
            align-items: flex-start;
            flex-direction: column;
          }
          .hx-file-actions {
            width: 100%;
          }
          .hx-file-actions > button {
            flex: 1 1 auto;
          }
          .hx-stats {
            grid-template-columns: minmax(0, 1fr);
          }
        }
      `}</style>
    </div>
  );
}