"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";

/* -------------------------------------------------------------------------- */
/*  Types                                                                      */
/* -------------------------------------------------------------------------- */

type Entry = {
  raw: string; // exact name inside the archive (used for lookups)
  path: string; // normalized path (forward slashes, no empty segments)
  name: string;
  ext: string;
  size: number;
  compressedSize: number;
  date: Date | null;
};

type TreeNode = {
  path: string;
  name: string;
  dir: boolean;
  entry?: Entry;
  children: TreeNode[];
  count: number; // files inside (dirs) or 1 (files)
  size: number;
};

type Row = { node: TreeNode; depth: number };

type SortKey = "name" | "size" | "type";
type Scope = "all" | "selected";
type Method = "folder" | "zip" | "individual";
type PreviewKind = "text" | "image" | "pdf" | "audio" | "video" | "other";

type PreviewState = {
  entry: Entry;
  kind: PreviewKind;
  loading: boolean;
  text: string;
  url: string;
  note: string;
};

type DirectoryFileHandle = {
  createWritable: () => Promise<{
    write: (data: Blob) => Promise<void>;
    close: () => Promise<void>;
  }>;
};

type DirectoryHandle = {
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<DirectoryHandle>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<DirectoryFileHandle>;
};

type DirectoryPickerWindow = Window & {
  showDirectoryPicker?: (options?: {
    mode?: "read" | "readwrite";
  }) => Promise<DirectoryHandle>;
};

type JSZipInternal = {
  _data?: { uncompressedSize?: number; compressedSize?: number };
};

/* -------------------------------------------------------------------------- */
/*  Constants & helpers                                                        */
/* -------------------------------------------------------------------------- */

const MAX_ARCHIVE_SIZE = 500 * 1024 * 1024; // 500 MB
const MAX_ENTRIES = 5000;
const MAX_TOTAL_UNCOMPRESSED = 3 * 1024 * 1024 * 1024; // 3 GB zip-bomb guard
const MAX_MEDIA_PREVIEW = 40 * 1024 * 1024; // 40 MB
const TEXT_PREVIEW_BYTES = 400 * 1024; // 400 KB
const PAGE_SIZE = 400;
const CANCELLED = "__cancelled__";

const TEXT_EXT =
  /^(txt|md|markdown|csv|tsv|json|xml|html?|css|scss|less|jsx?|tsx?|mjs|cjs|log|ya?ml|ini|conf|cfg|toml|sql|sh|bash|bat|ps1|py|rb|php|java|kt|c|cc|cpp|h|hpp|cs|go|rs|swift|vue|svelte|env|gitignore|properties|rtf)$/i;
const IMAGE_EXT = /^(png|jpe?g|gif|webp|bmp|svg|ico|avif)$/i;
const AUDIO_EXT = /^(mp3|wav|ogg|m4a|aac|flac)$/i;
const VIDEO_EXT = /^(mp4|webm|mov|m4v|ogv)$/i;
const JUNK_PATH =
  /(^|\/)(__MACOSX(\/|$)|\.DS_Store$|Thumbs\.db$|desktop\.ini$|\._[^/]*$)/i;

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  avif: "image/avif",
  pdf: "application/pdf",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  m4a: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  m4v: "video/mp4",
  ogv: "video/ogg",
};

function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}

function safeArchivePath(path: string) {
  const normalized = path.replace(/\\/g, "/");

  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) {
    throw new Error("The archive contains an unsafe file path and was blocked.");
  }

  const segments = normalized.split("/").filter(Boolean);

  if (
    segments.some(
      (segment) =>
        segment === "." || segment === ".." || segment.includes("\0")
    )
  ) {
    throw new Error("The archive contains an unsafe file path and was blocked.");
  }

  return segments;
}

function getExt(name: string) {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "";
  return name.slice(dot + 1).toLowerCase();
}

function getKind(name: string, ext: string): PreviewKind {
  if (IMAGE_EXT.test(ext)) return "image";
  if (ext === "pdf") return "pdf";
  if (AUDIO_EXT.test(ext)) return "audio";
  if (VIDEO_EXT.test(ext)) return "video";
  if (TEXT_EXT.test(ext)) return "text";
  if (!ext && /^(readme|license|licence|makefile|dockerfile|changelog|notice)$/i.test(name))
    return "text";
  return "other";
}

function categoryOf(ext: string) {
  if (IMAGE_EXT.test(ext)) return "img";
  if (AUDIO_EXT.test(ext) || VIDEO_EXT.test(ext)) return "media";
  if (/^(jsx?|tsx?|css|scss|html?|json|xml|py|rb|php|java|go|rs|c|cpp|cs|sh|sql|vue|ya?ml)$/i.test(ext))
    return "code";
  if (/^(pdf|docx?|xlsx?|pptx?|txt|md|csv|rtf|odt)$/i.test(ext)) return "doc";
  if (/^(zip|rar|7z|tar|gz|bz2)$/i.test(ext)) return "arc";
  return "other";
}

function friendlyError(err: unknown) {
  const message = err instanceof Error ? err.message : "";
  if (/encrypt|password/i.test(message)) {
    return "This archive is password-protected. Remove the password in your ZIP app, then open it again.";
  }
  if (/end of central directory|corrupt|invalid|not a zip/i.test(message)) {
    return "This file looks damaged or is not a valid ZIP archive.";
  }
  if (/memory|allocation/i.test(message)) {
    return "Your browser ran out of memory. Try a smaller archive or extract fewer files.";
  }
  return message || "Something went wrong. Please try again.";
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function buildTree(files: Entry[], sortKey: SortKey, sortDir: 1 | -1): TreeNode {
  const root: TreeNode = {
    path: "",
    name: "",
    dir: true,
    children: [],
    count: 0,
    size: 0,
  };
  const dirs = new Map<string, TreeNode>([["", root]]);

  for (const file of files) {
    const segments = file.path.split("/");
    let parent = root;

    for (let i = 0; i < segments.length - 1; i++) {
      const dirPath = segments.slice(0, i + 1).join("/");
      let dir = dirs.get(dirPath);
      if (!dir) {
        dir = {
          path: dirPath,
          name: segments[i],
          dir: true,
          children: [],
          count: 0,
          size: 0,
        };
        dirs.set(dirPath, dir);
        parent.children.push(dir);
      }
      parent = dir;
    }

    parent.children.push({
      path: file.path,
      name: file.name,
      dir: false,
      entry: file,
      children: [],
      count: 1,
      size: file.size,
    });
  }

  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

  const finalize = (node: TreeNode) => {
    let count = 0;
    let size = 0;
    for (const child of node.children) {
      if (child.dir) finalize(child);
      count += child.count;
      size += child.size;
    }
    node.count = count;
    node.size = size;

    node.children.sort((a, b) => {
      if (a.dir !== b.dir) return a.dir ? -1 : 1;
      let result = 0;
      if (sortKey === "size") result = a.size - b.size;
      else if (sortKey === "type" && !a.dir && !b.dir)
        result = collator.compare(a.entry!.ext, b.entry!.ext);
      if (result === 0) result = collator.compare(a.name, b.name);
      return result * sortDir;
    });
  };

  finalize(root);
  return root;
}

/* -------------------------------------------------------------------------- */
/*  Icons (attribute-only so they work inside styled-jsx scope)                */
/* -------------------------------------------------------------------------- */

type IconProps = { size?: number };

const svgProps = (size: number) => ({
  width: size,
  height: size,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
});

const IconUpload = ({ size = 22 }: IconProps) => (
  <svg {...svgProps(size)}>
    <path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
  </svg>
);
const IconFolder = ({ size = 18 }: IconProps) => (
  <svg {...svgProps(size)}>
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
  </svg>
);
const IconChevron = ({ size = 16 }: IconProps) => (
  <svg {...svgProps(size)}>
    <path d="m9 6 6 6-6 6" />
  </svg>
);
const IconEye = ({ size = 15 }: IconProps) => (
  <svg {...svgProps(size)}>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);
const IconDownload = ({ size = 15 }: IconProps) => (
  <svg {...svgProps(size)}>
    <path d="M12 4v12M7 11l5 5 5-5M4 20h16" />
  </svg>
);
const IconClose = ({ size = 16 }: IconProps) => (
  <svg {...svgProps(size)}>
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);
const IconShield = ({ size = 18 }: IconProps) => (
  <svg {...svgProps(size)}>
    <path d="M12 3 4 6v6c0 4.5 3.2 8 8 9 4.8-1 8-4.5 8-9V6z" />
    <path d="m9 12 2 2 4-4" />
  </svg>
);
const IconSearch = ({ size = 16 }: IconProps) => (
  <svg {...svgProps(size)}>
    <circle cx="11" cy="11" r="7" />
    <path d="m20 20-3.5-3.5" />
  </svg>
);
const IconCheck = ({ size = 16 }: IconProps) => (
  <svg {...svgProps(size)}>
    <path d="m5 12 5 5 9-10" />
  </svg>
);
const IconAlert = ({ size = 16 }: IconProps) => (
  <svg {...svgProps(size)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v5M12 16.5v.01" />
  </svg>
);
const IconBolt = ({ size = 18 }: IconProps) => (
  <svg {...svgProps(size)}>
    <path d="M13 2 4 14h7l-1 8 9-12h-7z" />
  </svg>
);
const IconLayers = ({ size = 18 }: IconProps) => (
  <svg {...svgProps(size)}>
    <path d="m12 3 9 5-9 5-9-5z" />
    <path d="m3 13 9 5 9-5" />
  </svg>
);

/* -------------------------------------------------------------------------- */
/*  Component                                                                  */
/* -------------------------------------------------------------------------- */

export default function ZipExtractor() {
  const inputRef = useRef<HTMLInputElement>(null);
  const zipRef = useRef<JSZip | null>(null);
  const cancelRef = useRef(false);
  const previewUrlRef = useRef("");
  const previewToken = useRef(0);

  const [archive, setArchive] = useState<{ name: string; size: number } | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());

  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [dragging, setDragging] = useState(false);

  const [search, setSearch] = useState("");
  const [extFilter, setExtFilter] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [hideJunk, setHideJunk] = useState(true);
  const [rowLimit, setRowLimit] = useState(PAGE_SIZE);

  const [scope, setScope] = useState<Scope>("selected");
  const [method, setMethod] = useState<Method>("zip");
  const [wrapFolder, setWrapFolder] = useState(true);
  const [canPickFolder, setCanPickFolder] = useState(false);

  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [copied, setCopied] = useState(false);

  /* ------------------------------ lifecycle ------------------------------ */

  useEffect(() => {
    const supported =
      typeof window !== "undefined" &&
      typeof (window as DirectoryPickerWindow).showDirectoryPicker === "function";
    setCanPickFolder(supported);
    if (supported) setMethod("folder");
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (!preview) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePreview();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview]);

  useEffect(() => {
    setRowLimit(PAGE_SIZE);
  }, [search, extFilter, sortKey, sortDir, hideJunk, archive]);

  /* ------------------------------- derived ------------------------------- */

  const activeFiles = useMemo(
    () => (hideJunk ? entries.filter((e) => !JUNK_PATH.test(e.path)) : entries),
    [entries, hideJunk]
  );

  const junkCount = entries.length - entries.filter((e) => !JUNK_PATH.test(e.path)).length;

  const isFiltering = search.trim() !== "" || extFilter !== "";

  const filteredFiles = useMemo(() => {
    if (!isFiltering) return activeFiles;
    const q = search.trim().toLowerCase();
    return activeFiles.filter(
      (e) =>
        (!q || e.path.toLowerCase().includes(q)) &&
        (!extFilter || (extFilter === "(none)" ? e.ext === "" : e.ext === extFilter))
    );
  }, [activeFiles, isFiltering, search, extFilter]);

  const extChips = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of activeFiles) {
      const key = e.ext || "(none)";
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [activeFiles]);

  const tree = useMemo(
    () => buildTree(activeFiles, sortKey, sortDir),
    [activeFiles, sortKey, sortDir]
  );

  const dirFiles = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const f of activeFiles) {
      const segs = f.path.split("/");
      for (let i = 1; i < segs.length; i++) {
        const dir = segs.slice(0, i).join("/");
        const list = map.get(dir);
        if (list) list.push(f.path);
        else map.set(dir, [f.path]);
      }
    }
    return map;
  }, [activeFiles]);

  const allDirPaths = useMemo(() => [...dirFiles.keys()], [dirFiles]);

  const rows = useMemo<Row[]>(() => {
    if (isFiltering) {
      const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
      const sorted = [...filteredFiles].sort((a, b) => {
        let r = 0;
        if (sortKey === "size") r = a.size - b.size;
        else if (sortKey === "type") r = collator.compare(a.ext, b.ext);
        if (r === 0) r = collator.compare(a.path, b.path);
        return r * sortDir;
      });
      return sorted.map((entry) => ({
        depth: 0,
        node: {
          path: entry.path,
          name: entry.name,
          dir: false,
          entry,
          children: [],
          count: 1,
          size: entry.size,
        },
      }));
    }

    const out: Row[] = [];
    const walk = (node: TreeNode, depth: number) => {
      for (const child of node.children) {
        out.push({ node: child, depth });
        if (child.dir && !collapsed.has(child.path)) walk(child, depth + 1);
      }
    };
    walk(tree, 0);
    return out;
  }, [isFiltering, filteredFiles, tree, collapsed, sortKey, sortDir]);

  const selectedFiles = useMemo(
    () => activeFiles.filter((e) => selected.has(e.path)),
    [activeFiles, selected]
  );
  const selectedSize = selectedFiles.reduce((s, e) => s + e.size, 0);
  const totalSize = activeFiles.reduce((s, e) => s + e.size, 0);
  const totalCompressed = activeFiles.reduce((s, e) => s + e.compressedSize, 0);
  const savedPercent =
    totalSize > 0 && totalCompressed > 0
      ? Math.max(0, Math.round((1 - totalCompressed / totalSize) * 100))
      : 0;
  const folderCount = dirFiles.size;

  const targets = scope === "all" ? activeFiles : selectedFiles;
  const targetSize = targets.reduce((s, e) => s + e.size, 0);

  const baseName =
    (archive?.name || "archive").replace(/\.zip$/i, "").replace(/[\\/:*?"<>|]/g, "_") ||
    "archive";

  /* ------------------------------- actions ------------------------------- */

  function closePreview() {
    previewToken.current += 1;
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = "";
    }
    setPreview(null);
    setCopied(false);
  }

  function resetTool() {
    closePreview();
    zipRef.current = null;
    setArchive(null);
    setEntries([]);
    setSelected(new Set());
    setCollapsed(new Set());
    setSearch("");
    setExtFilter("");
    setStatus("");
    setError("");
    setSuccess("");
    setProgress(0);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function loadArchive(file?: File | null) {
    if (!file) return;

    resetTool();

    if (!/\.zip$/i.test(file.name)) {
      setError("Please choose a ZIP archive (.zip).");
      return;
    }
    if (file.size > MAX_ARCHIVE_SIZE) {
      setError(`The ZIP archive must be ${formatBytes(MAX_ARCHIVE_SIZE)} or smaller.`);
      return;
    }

    setBusy(true);
    setStatus("Reading archive…");

    try {
      const zip = await JSZip.loadAsync(file, { checkCRC32: false });

      const list: Entry[] = [];
      let total = 0;
      let count = 0;

      zip.forEach((relativePath, item) => {
        count += 1;
        if (count > MAX_ENTRIES) return;
        if (item.dir) {
          safeArchivePath(relativePath);
          return;
        }

        const segments = safeArchivePath(relativePath);
        if (!segments.length) return;

        const internal = (item as unknown as JSZipInternal)._data;
        const size = internal?.uncompressedSize ?? 0;
        total += size;

        const name = segments[segments.length - 1];
        list.push({
          raw: relativePath,
          path: segments.join("/"),
          name,
          ext: getExt(name),
          size,
          compressedSize: internal?.compressedSize ?? 0,
          date: item.date ?? null,
        });
      });

      if (count > MAX_ENTRIES) {
        throw new Error(`This archive has more than ${MAX_ENTRIES.toLocaleString()} entries, which is too many to open safely.`);
      }
      if (total > MAX_TOTAL_UNCOMPRESSED) {
        throw new Error(
          `This archive expands to more than ${formatBytes(MAX_TOTAL_UNCOMPRESSED)}. It was blocked to protect your browser.`
        );
      }
      if (!list.length) {
        throw new Error("This archive does not contain any files.");
      }

      zipRef.current = zip;
      setEntries(list);
      setSelected(new Set(list.filter((e) => !JUNK_PATH.test(e.path)).map((e) => e.path)));
      setArchive({ name: file.name, size: file.size });
      setStatus("");
    } catch (err) {
      console.error(err);
      zipRef.current = null;
      setError(friendlyError(err));
      setStatus("");
    } finally {
      setBusy(false);
    }
  }

  const toggleFile = (path: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const toggleDir = (dirPath: string, checked: boolean) => {
    const paths = dirFiles.get(dirPath) || [];
    setSelected((prev) => {
      const next = new Set(prev);
      for (const p of paths) {
        if (checked) next.add(p);
        else next.delete(p);
      }
      return next;
    });
  };

  const toggleCollapse = (dirPath: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else next.add(dirPath);
      return next;
    });
  };

  const selectVisible = () => {
    const base = isFiltering ? filteredFiles : activeFiles;
    setSelected((prev) => {
      const next = new Set(prev);
      base.forEach((e) => next.add(e.path));
      return next;
    });
  };

  const clearSelection = () => setSelected(new Set());

  const invertSelection = () => {
    setSelected((prev) => {
      const next = new Set<string>();
      activeFiles.forEach((e) => {
        if (!prev.has(e.path)) next.add(e.path);
      });
      return next;
    });
  };

  const openPreview = async (entry: Entry) => {
    const zip = zipRef.current;
    if (!zip) return;

    closePreview();
    const token = ++previewToken.current;
    const kind = getKind(entry.name, entry.ext);

    setPreview({ entry, kind, loading: kind !== "other", text: "", url: "", note: "" });

    if (kind === "other") {
      setPreview({
        entry,
        kind,
        loading: false,
        text: "",
        url: "",
        note: "Preview isn’t available for this file type. You can still download it.",
      });
      return;
    }

    if (kind !== "text" && entry.size > MAX_MEDIA_PREVIEW) {
      setPreview({
        entry,
        kind: "other",
        loading: false,
        text: "",
        url: "",
        note: `This file is ${formatBytes(entry.size)}, which is too large to preview. You can still download it.`,
      });
      return;
    }

    try {
      const zipFile = zip.file(entry.raw);
      if (!zipFile) throw new Error("File not found in the archive.");

      const blob = await zipFile.async("blob");
      if (token !== previewToken.current) return;

      if (kind === "text") {
        const truncated = blob.size > TEXT_PREVIEW_BYTES;
        let text = await blob.slice(0, TEXT_PREVIEW_BYTES).text();

        if (!truncated && entry.ext === "json") {
          try {
            text = JSON.stringify(JSON.parse(text), null, 2);
          } catch {
            /* keep raw text */
          }
        }

        if (token !== previewToken.current) return;
        setPreview({
          entry,
          kind,
          loading: false,
          text,
          url: "",
          note: truncated ? `Showing the first ${formatBytes(TEXT_PREVIEW_BYTES)} of this file.` : "",
        });
      } else {
        const typed = new Blob([blob], { type: MIME[entry.ext] || "application/octet-stream" });
        const url = URL.createObjectURL(typed);
        previewUrlRef.current = url;
        setPreview({ entry, kind, loading: false, text: "", url, note: "" });
      }
    } catch (err) {
      if (token !== previewToken.current) return;
      setPreview({
        entry,
        kind: "other",
        loading: false,
        text: "",
        url: "",
        note: friendlyError(err),
      });
    }
  };

  const downloadOne = async (entry: Entry) => {
    const zip = zipRef.current;
    if (!zip) return;

    setError("");
    setSuccess("");

    try {
      const zipFile = zip.file(entry.raw);
      if (!zipFile) throw new Error("File not found in the archive.");
      const blob = await zipFile.async("blob");
      downloadBlob(blob, entry.name);
      setSuccess(`${entry.name} was downloaded.`);
    } catch (err) {
      setError(friendlyError(err));
    }
  };

  const copyPreview = async () => {
    if (!preview?.text) return;
    try {
      await navigator.clipboard.writeText(preview.text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setError("Couldn’t copy to the clipboard. Select the text and copy it manually.");
    }
  };

  const writeToDirectory = async (root: DirectoryHandle, path: string, blob: Blob) => {
    const segments = safeArchivePath(path);
    if (!segments.length) throw new Error("Invalid file path in archive.");

    let current = root;
    for (const folder of segments.slice(0, -1)) {
      current = await current.getDirectoryHandle(folder, { create: true });
    }

    const handle = await current.getFileHandle(segments[segments.length - 1], { create: true });
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
  };

  const extract = async () => {
    const zip = zipRef.current;
    if (!zip) {
      setError("Please open the archive again.");
      return;
    }
    if (!targets.length) {
      setError("Select at least one file to extract.");
      return;
    }

    setError("");
    setSuccess("");
    setProgress(0);
    cancelRef.current = false;
    setBusy(true);

    const list = [...targets];
    const totalBytes = list.reduce((s, e) => s + e.size, 0);
    let doneBytes = 0;
    let doneCount = 0;

    const tick = (entry: Entry, weight = 1) => {
      doneCount += 1;
      doneBytes += entry.size;
      const pct =
        totalBytes > 0 ? (doneBytes / totalBytes) * 100 : (doneCount / list.length) * 100;
      setProgress(Math.min(99, Math.round(pct * weight)));
    };

    const guard = () => {
      if (cancelRef.current) throw new Error(CANCELLED);
    };

    const readBlob = async (entry: Entry) => {
      const zipFile = zip.file(entry.raw);
      if (!zipFile) throw new Error(`“${entry.path}” was not found in the archive.`);
      return zipFile.async("blob");
    };

    try {
      if (method === "folder") {
        const picker = (window as DirectoryPickerWindow).showDirectoryPicker;
        if (!picker) {
          throw new Error(
            "Your browser can’t save directly to a folder. Choose “Download as ZIP” instead."
          );
        }

        setStatus("Choose a destination folder…");

        let root: DirectoryHandle;
        try {
          root = await picker.call(window, { mode: "readwrite" });
        } catch (err) {
          if (err instanceof DOMException && err.name === "AbortError") {
            setStatus("");
            return;
          }
          throw err;
        }

        if (wrapFolder) {
          root = await root.getDirectoryHandle(baseName, { create: true });
        }

        for (const entry of list) {
          guard();
          setStatus(`Saving ${doneCount + 1} of ${list.length}: ${entry.name}`);
          await writeToDirectory(root, entry.path, await readBlob(entry));
          tick(entry);
        }

        setProgress(100);
        setSuccess(
          `Saved ${list.length} file${list.length === 1 ? "" : "s"} (${formatBytes(targetSize)}) to your folder.`
        );
      } else if (method === "zip") {
        const out = new JSZip();

        for (const entry of list) {
          guard();
          setStatus(`Reading ${doneCount + 1} of ${list.length}: ${entry.name}`);
          out.file(entry.path, await readBlob(entry), {
            date: entry.date ?? undefined,
          });
          tick(entry, 0.5);
        }

        guard();
        setStatus("Building ZIP file…");
        const blob = await out.generateAsync(
          { type: "blob", compression: "DEFLATE", compressionOptions: { level: 6 } },
          (meta) => setProgress(50 + Math.min(49, Math.round(meta.percent / 2)))
        );

        downloadBlob(blob, `${baseName}-extracted.zip`);
        setProgress(100);
        setSuccess(
          `Your ZIP with ${list.length} file${list.length === 1 ? "" : "s"} (${formatBytes(blob.size)}) is ready.`
        );
      } else {
        for (const entry of list) {
          guard();
          setStatus(`Downloading ${doneCount + 1} of ${list.length}: ${entry.name}`);
          downloadBlob(await readBlob(entry), entry.name);
          tick(entry);
          if (doneCount < list.length) {
            await new Promise((resolve) => window.setTimeout(resolve, 350));
          }
        }

        setProgress(100);
        setSuccess(
          `Started ${list.length} download${list.length === 1 ? "" : "s"}. If some are missing, allow multiple downloads in your browser.`
        );
      }

      setStatus("");
    } catch (err) {
      if (err instanceof Error && err.message === CANCELLED) {
        setStatus("");
        setProgress(0);
        setError("Extraction was cancelled.");
      } else {
        console.error(err);
        setStatus("");
        setError(friendlyError(err));
      }
    } finally {
      setBusy(false);
    }
  };

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (busy) return;
    loadArchive(event.dataTransfer.files?.[0]);
  };

  const onDragOver = (event: React.DragEvent) => {
    event.preventDefault();
    if (!busy) setDragging(true);
  };

  /* -------------------------------- render ------------------------------- */

  const visibleRows = rows.slice(0, rowLimit);
  const hiddenRows = rows.length - visibleRows.length;
  const allVisibleSelected =
    (isFiltering ? filteredFiles : activeFiles).length > 0 &&
    (isFiltering ? filteredFiles : activeFiles).every((e) => selected.has(e.path));

  return (
    <div className="zx">
      <input
        ref={inputRef}
        type="file"
        accept=".zip,application/zip,application/x-zip-compressed"
        hidden
        onChange={(event) => {
          loadArchive(event.target.files?.[0]);
          event.target.value = "";
        }}
      />

      <div
        className={`card ${dragging ? "is-dragging" : ""}`}
        onDragOver={onDragOver}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <div className="head">
          <div className="head-text">
            <h2>ZIP Extractor</h2>
            <p>Browse, preview and extract ZIP files right in your browser.</p>
          </div>
          {archive && (
            <button type="button" className="ghost" onClick={resetTool} disabled={busy}>
              Start over
            </button>
          )}
        </div>

        {!archive && (
          <>
            <button
              type="button"
              className="dropzone"
              onClick={() => inputRef.current?.click()}
              disabled={busy}
            >
              <span className="drop-icon">
                <IconUpload size={26} />
              </span>
              <strong>{busy ? "Opening archive…" : "Drop a ZIP file here"}</strong>
              <span className="drop-sub">or click to browse your device</span>
              <small>Up to {formatBytes(MAX_ARCHIVE_SIZE)} and {MAX_ENTRIES.toLocaleString()} files</small>
            </button>

            <ul className="perks">
              <li>
                <IconShield />
                <div>
                  <strong>Stays on your device</strong>
                  <span>Nothing is uploaded to a server.</span>
                </div>
              </li>
              <li>
                <IconLayers />
                <div>
                  <strong>Folders and previews</strong>
                  <span>Open text, images, PDFs, audio and video.</span>
                </div>
              </li>
              <li>
                <IconBolt />
                <div>
                  <strong>Pick what you need</strong>
                  <span>Extract everything or only selected files.</span>
                </div>
              </li>
            </ul>
          </>
        )}

        {archive && (
          <>
            <div className="archive-bar">
              <div className="zip-badge">ZIP</div>
              <div className="archive-meta">
                <strong title={archive.name}>{archive.name}</strong>
                <span>
                  {formatBytes(archive.size)} compressed, {activeFiles.length.toLocaleString()}{" "}
                  file{activeFiles.length === 1 ? "" : "s"}
                </span>
              </div>
              <button
                type="button"
                className="ghost"
                onClick={() => inputRef.current?.click()}
                disabled={busy}
              >
                Open another
              </button>
            </div>

            <div className="stats">
              <div>
                <span>Files</span>
                <strong>{activeFiles.length.toLocaleString()}</strong>
              </div>
              <div>
                <span>Folders</span>
                <strong>{folderCount.toLocaleString()}</strong>
              </div>
              <div>
                <span>Extracted size</span>
                <strong>{formatBytes(totalSize)}</strong>
                {savedPercent > 0 && <em>{savedPercent}% smaller as ZIP</em>}
              </div>
              <div className="accent">
                <span>Selected</span>
                <strong>{selectedFiles.length.toLocaleString()}</strong>
                <em>{formatBytes(selectedSize)}</em>
              </div>
            </div>

            {/* toolbar */}
            <div className="toolbar">
              <label className="search">
                <IconSearch />
                <input
                  type="search"
                  placeholder="Search by file or folder name"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  disabled={busy}
                  aria-label="Search files"
                />
              </label>

              <div className="sort">
                <select
                  value={sortKey}
                  onChange={(event) => setSortKey(event.target.value as SortKey)}
                  aria-label="Sort by"
                  disabled={busy}
                >
                  <option value="name">Sort by name</option>
                  <option value="size">Sort by size</option>
                  <option value="type">Sort by type</option>
                </select>
                <button
                  type="button"
                  className="ghost icon-only"
                  onClick={() => setSortDir((d) => (d === 1 ? -1 : 1))}
                  aria-label={sortDir === 1 ? "Ascending order" : "Descending order"}
                  title={sortDir === 1 ? "Ascending" : "Descending"}
                  disabled={busy}
                >
                  {sortDir === 1 ? "A–Z" : "Z–A"}
                </button>
              </div>
            </div>

            {extChips.length > 1 && (
              <div className="chips" role="group" aria-label="Filter by file type">
                <button
                  type="button"
                  className={`chip ${extFilter === "" ? "on" : ""}`}
                  onClick={() => setExtFilter("")}
                >
                  All types
                </button>
                {extChips.map(([ext, count]) => (
                  <button
                    type="button"
                    key={ext}
                    className={`chip ${extFilter === ext ? "on" : ""}`}
                    onClick={() => setExtFilter(extFilter === ext ? "" : ext)}
                  >
                    {ext === "(none)" ? "no extension" : `.${ext}`} <b>{count}</b>
                  </button>
                ))}
              </div>
            )}

            <div className="list-actions">
              <div className="la-left">
                <button type="button" onClick={selectVisible} disabled={busy || allVisibleSelected}>
                  {isFiltering ? "Select results" : "Select all"}
                </button>
                <button type="button" onClick={clearSelection} disabled={busy || !selected.size}>
                  Clear
                </button>
                <button type="button" onClick={invertSelection} disabled={busy}>
                  Invert
                </button>
              </div>
              <div className="la-right">
                {!isFiltering && allDirPaths.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsed(collapsed.size ? new Set() : new Set(allDirPaths))
                    }
                  >
                    {collapsed.size ? "Expand folders" : "Collapse folders"}
                  </button>
                )}
                {junkCount > 0 && (
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={hideJunk}
                      onChange={(event) => setHideJunk(event.target.checked)}
                      disabled={busy}
                    />
                    <span>Hide system files ({junkCount})</span>
                  </label>
                )}
              </div>
            </div>

            {/* list */}
            <div className="list" role="list">
              {rows.length === 0 ? (
                <div className="empty">
                  <strong>No files match</strong>
                  <span>Try a different search or clear the file type filter.</span>
                  <button
                    type="button"
                    onClick={() => {
                      setSearch("");
                      setExtFilter("");
                    }}
                  >
                    Clear filters
                  </button>
                </div>
              ) : (
                visibleRows.map(({ node, depth }) => {
                  if (node.dir) {
                    const paths = dirFiles.get(node.path) || [];
                    const selCount = paths.filter((p) => selected.has(p)).length;
                    const allSel = paths.length > 0 && selCount === paths.length;
                    const isCollapsed = collapsed.has(node.path);

                    return (
                      <div
                        className="row dir"
                        role="listitem"
                        key={`d:${node.path}`}
                        style={{ paddingLeft: 12 + depth * 22 }}
                      >
                        <button
                          type="button"
                          className={`chev ${isCollapsed ? "" : "open"}`}
                          onClick={() => toggleCollapse(node.path)}
                          aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${node.name}`}
                          aria-expanded={!isCollapsed}
                        >
                          <IconChevron />
                        </button>
                        <input
                          type="checkbox"
                          checked={allSel}
                          ref={(el) => {
                            if (el) el.indeterminate = selCount > 0 && !allSel;
                          }}
                          onChange={(event) => toggleDir(node.path, event.target.checked)}
                          disabled={busy}
                          aria-label={`Select folder ${node.name}`}
                        />
                        <span className="folder-icon">
                          <IconFolder />
                        </span>
                        <div className="info" onClick={() => toggleCollapse(node.path)}>
                          <strong title={node.path}>{node.name}</strong>
                          <span>
                            {node.count} file{node.count === 1 ? "" : "s"}, {formatBytes(node.size)}
                          </span>
                        </div>
                      </div>
                    );
                  }

                  const entry = node.entry!;
                  const parent = entry.path.includes("/")
                    ? entry.path.slice(0, entry.path.lastIndexOf("/"))
                    : "";

                  return (
                    <div
                      className={`row file ${selected.has(entry.path) ? "is-selected" : ""}`}
                      role="listitem"
                      key={`f:${entry.path}`}
                      style={{ paddingLeft: 12 + (isFiltering ? 0 : depth * 22 + 26) }}
                    >
                      <input
                        type="checkbox"
                        checked={selected.has(entry.path)}
                        onChange={() => toggleFile(entry.path)}
                        disabled={busy}
                        aria-label={`Select ${entry.path}`}
                      />
                      <span className={`ext ${categoryOf(entry.ext)}`}>
                        {(entry.ext || "file").slice(0, 4)}
                      </span>
                      <div className="info" onClick={() => !busy && toggleFile(entry.path)}>
                        <strong title={entry.path}>{entry.name}</strong>
                        <span>
                          {isFiltering && parent ? `${parent}  ·  ` : ""}
                          {formatBytes(entry.size)}
                        </span>
                      </div>
                      <div className="row-actions">
                        <button
                          type="button"
                          onClick={() => openPreview(entry)}
                          disabled={busy}
                          aria-label={`Preview ${entry.name}`}
                        >
                          <IconEye />
                          <span>Preview</span>
                        </button>
                        <button
                          type="button"
                          className="dl"
                          onClick={() => downloadOne(entry)}
                          disabled={busy}
                          aria-label={`Download ${entry.name}`}
                        >
                          <IconDownload />
                          <span>Download</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              )}

              {hiddenRows > 0 && (
                <button
                  type="button"
                  className="more"
                  onClick={() => setRowLimit((n) => n + PAGE_SIZE)}
                >
                  Show {Math.min(PAGE_SIZE, hiddenRows)} more ({hiddenRows.toLocaleString()} remaining)
                </button>
              )}
            </div>

            {/* extraction options */}
            <div className="options">
              <div className="opt-col">
                <h3>What to extract</h3>
                <label className={`opt ${scope === "selected" ? "on" : ""}`}>
                  <input
                    type="radio"
                    name="zx-scope"
                    checked={scope === "selected"}
                    onChange={() => setScope("selected")}
                    disabled={busy}
                  />
                  <span>
                    <strong>Selected files</strong>
                    <small>
                      {selectedFiles.length} file{selectedFiles.length === 1 ? "" : "s"},{" "}
                      {formatBytes(selectedSize)}
                    </small>
                  </span>
                </label>
                <label className={`opt ${scope === "all" ? "on" : ""}`}>
                  <input
                    type="radio"
                    name="zx-scope"
                    checked={scope === "all"}
                    onChange={() => setScope("all")}
                    disabled={busy}
                  />
                  <span>
                    <strong>Everything</strong>
                    <small>
                      {activeFiles.length} file{activeFiles.length === 1 ? "" : "s"},{" "}
                      {formatBytes(totalSize)}
                    </small>
                  </span>
                </label>
              </div>

              <div className="opt-col">
                <h3>How to save</h3>
                {canPickFolder && (
                  <label className={`opt ${method === "folder" ? "on" : ""}`}>
                    <input
                      type="radio"
                      name="zx-method"
                      checked={method === "folder"}
                      onChange={() => setMethod("folder")}
                      disabled={busy}
                    />
                    <span>
                      <strong>Save to a folder</strong>
                      <small>Keeps your folder structure on disk.</small>
                    </span>
                  </label>
                )}
                <label className={`opt ${method === "zip" ? "on" : ""}`}>
                  <input
                    type="radio"
                    name="zx-method"
                    checked={method === "zip"}
                    onChange={() => setMethod("zip")}
                    disabled={busy}
                  />
                  <span>
                    <strong>Download as a new ZIP</strong>
                    <small>One file with just your chosen files.</small>
                  </span>
                </label>
                <label className={`opt ${method === "individual" ? "on" : ""}`}>
                  <input
                    type="radio"
                    name="zx-method"
                    checked={method === "individual"}
                    onChange={() => setMethod("individual")}
                    disabled={busy}
                  />
                  <span>
                    <strong>Download each file</strong>
                    <small>Separate downloads, no folders.</small>
                  </span>
                </label>

                {method === "folder" && (
                  <label className="switch inline">
                    <input
                      type="checkbox"
                      checked={wrapFolder}
                      onChange={(event) => setWrapFolder(event.target.checked)}
                      disabled={busy}
                    />
                    <span>Put files in a “{baseName}” subfolder</span>
                  </label>
                )}
              </div>
            </div>

            {method === "individual" && targets.length > 15 && (
              <div className="note">
                {targets.length} separate downloads may be blocked by your browser. “Download as a
                new ZIP” is faster for this many files.
              </div>
            )}

            <div className="cta-row">
              <button
                type="button"
                className="cta"
                onClick={extract}
                disabled={busy || targets.length === 0}
              >
                {busy
                  ? "Extracting…"
                  : `Extract ${targets.length.toLocaleString()} file${targets.length === 1 ? "" : "s"} (${formatBytes(targetSize)})`}
              </button>
              {busy && (
                <button
                  type="button"
                  className="ghost"
                  onClick={() => {
                    cancelRef.current = true;
                  }}
                >
                  Cancel
                </button>
              )}
            </div>
          </>
        )}

        {busy && (
          <div className="progress" aria-live="polite">
            <div className="progress-head">
              <span>{status || "Working…"}</span>
              <strong>{progress}%</strong>
            </div>
            <div
              className="track"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress}
            >
              <div className="fill" style={{ width: `${progress}%` }} />
            </div>
            <small>Keep this tab open until extraction finishes.</small>
          </div>
        )}

        {success && !busy && (
          <div className="msg ok" role="status">
            <IconCheck />
            <span>{success}</span>
          </div>
        )}

        {error && (
          <div className="msg bad" role="alert">
            <IconAlert />
            <span>{error}</span>
          </div>
        )}
      </div>

      <div className="privacy">
        <IconShield size={20} />
        <div>
          <strong>Private by design</strong>
          <p>
            Your archive is opened and extracted entirely in your browser. Files are never
            uploaded to a ToolsAB server.
          </p>
          <p>
            Password-protected ZIPs and formats such as RAR and 7z aren’t supported. Paths that
            try to escape the destination folder are blocked.
          </p>
        </div>
      </div>

      {preview && (
        <div className="overlay" onClick={closePreview}>
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-label={`Preview of ${preview.entry.name}`}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-head">
              <div className="modal-title">
                <span className={`ext ${categoryOf(preview.entry.ext)}`}>
                  {(preview.entry.ext || "file").slice(0, 4)}
                </span>
                <div>
                  <strong title={preview.entry.path}>{preview.entry.name}</strong>
                  <span>{formatBytes(preview.entry.size)}</span>
                </div>
              </div>
              <div className="modal-actions">
                {preview.kind === "text" && preview.text && (
                  <button type="button" onClick={copyPreview}>
                    {copied ? "Copied" : "Copy text"}
                  </button>
                )}
                <button type="button" className="dl" onClick={() => downloadOne(preview.entry)}>
                  <IconDownload />
                  <span>Download</span>
                </button>
                <button type="button" className="x" onClick={closePreview} aria-label="Close preview">
                  <IconClose />
                </button>
              </div>
            </div>

            <div className="modal-body">
              {preview.loading && <div className="loading">Loading preview…</div>}

              {!preview.loading && preview.kind === "text" && <pre>{preview.text || "(empty file)"}</pre>}

              {!preview.loading && preview.kind === "image" && preview.url && (
                <div className="media">
                  <img src={preview.url} alt={`Preview of ${preview.entry.name}`} />
                </div>
              )}

              {!preview.loading && preview.kind === "pdf" && preview.url && (
                <iframe src={preview.url} title={`PDF preview of ${preview.entry.name}`} />
              )}

              {!preview.loading && preview.kind === "audio" && preview.url && (
                <div className="media">
                  <audio src={preview.url} controls />
                </div>
              )}

              {!preview.loading && preview.kind === "video" && preview.url && (
                <div className="media">
                  <video src={preview.url} controls />
                </div>
              )}

              {!preview.loading && preview.note && <p className="modal-note">{preview.note}</p>}
            </div>
          </div>
        </div>
      )}

      <style jsx>{`
        .zx {
          --brand: #ff5a1f;
          --brand-dark: #e64a14;
          --brand-tint: rgba(255, 90, 31, 0.08);
          --brand-ring: rgba(255, 90, 31, 0.22);
          --ink: #1c1917;
          --ink-2: #57534e;
          --ink-3: #8a847e;
          --line: #ece8e4;
          --surface: #ffffff;
          --surface-2: #faf8f6;
          width: 100%;
          color: var(--ink);
          font-family: inherit;
        }

        .zx :global(*) {
          box-sizing: border-box;
        }

        button,
        select,
        input {
          font-family: inherit;
        }

        button:focus-visible,
        select:focus-visible,
        input:focus-visible {
          outline: 2px solid var(--brand);
          outline-offset: 2px;
        }

        button:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .card {
          position: relative;
          padding: 28px;
          border: 1px solid var(--line);
          border-radius: 22px;
          background: var(--surface);
          box-shadow: 0 1px 2px rgba(28, 25, 23, 0.04), 0 18px 50px -18px rgba(230, 74, 20, 0.18);
          transition: border-color 0.15s, box-shadow 0.15s;
        }

        .card.is-dragging {
          border-color: var(--brand);
          box-shadow: 0 0 0 4px var(--brand-ring);
        }

        .head {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 14px;
          margin-bottom: 22px;
        }

        .head h2 {
          margin: 0 0 6px;
          font-size: 28px;
          font-weight: 800;
          letter-spacing: -0.02em;
          line-height: 1.15;
        }

        .head p {
          margin: 0;
          color: var(--ink-2);
          font-size: 15px;
          line-height: 1.55;
        }

        .ghost {
          padding: 9px 14px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--surface);
          color: var(--ink-2);
          font-size: 13px;
          font-weight: 650;
          cursor: pointer;
          white-space: nowrap;
          transition: border-color 0.15s, color 0.15s, background 0.15s;
        }

        .ghost:hover:not(:disabled) {
          border-color: var(--brand);
          color: var(--brand-dark);
          background: var(--brand-tint);
        }

        .ghost.icon-only {
          min-width: 52px;
          padding: 9px 10px;
        }

        /* dropzone */
        .dropzone {
          width: 100%;
          min-height: 230px;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 8px;
          padding: 24px;
          border: 2px dashed #f2b9a0;
          border-radius: 18px;
          background: linear-gradient(180deg, #fffaf7, #fff3ec);
          cursor: pointer;
          text-align: center;
          color: var(--ink);
          transition: border-color 0.15s, background 0.15s;
        }

        .dropzone:hover:not(:disabled) {
          border-color: var(--brand);
          background: linear-gradient(180deg, #fff6f1, #ffeadf);
        }

        .drop-icon {
          width: 60px;
          height: 60px;
          display: grid;
          place-items: center;
          margin-bottom: 6px;
          border-radius: 18px;
          background: linear-gradient(135deg, var(--brand), var(--brand-dark));
          color: #fff;
          box-shadow: 0 10px 24px -8px rgba(230, 74, 20, 0.6);
        }

        .dropzone strong {
          font-size: 18px;
          letter-spacing: -0.01em;
        }

        .drop-sub {
          color: var(--ink-2);
          font-size: 14px;
        }

        .dropzone small {
          color: var(--ink-3);
          font-size: 12px;
        }

        .perks {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
          margin: 18px 0 0;
          padding: 0;
          list-style: none;
        }

        .perks li {
          display: flex;
          gap: 11px;
          padding: 14px;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: var(--surface-2);
          color: var(--brand-dark);
        }

        .perks li div {
          display: flex;
          flex-direction: column;
          gap: 3px;
        }

        .perks strong {
          color: var(--ink);
          font-size: 13px;
        }

        .perks span {
          color: var(--ink-2);
          font-size: 12px;
          line-height: 1.45;
        }

        /* archive bar */
        .archive-bar {
          display: flex;
          align-items: center;
          gap: 13px;
          padding: 14px;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: var(--surface-2);
        }

        .zip-badge {
          width: 46px;
          height: 46px;
          display: grid;
          place-items: center;
          border-radius: 12px;
          background: linear-gradient(135deg, var(--brand), var(--brand-dark));
          color: #fff;
          font-size: 12px;
          font-weight: 800;
          letter-spacing: 0.5px;
        }

        .archive-meta {
          min-width: 0;
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .archive-meta strong {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          font-size: 14px;
        }

        .archive-meta span {
          color: var(--ink-3);
          font-size: 12px;
        }

        .stats {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 10px;
          margin: 14px 0 22px;
        }

        .stats div {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 13px 14px;
          border: 1px solid var(--line);
          border-radius: 12px;
          background: var(--surface);
        }

        .stats span {
          color: var(--ink-3);
          font-size: 12px;
        }

        .stats strong {
          font-size: 20px;
          letter-spacing: -0.01em;
        }

        .stats em {
          color: var(--ink-3);
          font-size: 11px;
          font-style: normal;
        }

        .stats .accent {
          border-color: #ffc9b2;
          background: var(--brand-tint);
        }

        .stats .accent strong {
          color: var(--brand-dark);
        }

        /* toolbar */
        .toolbar {
          display: flex;
          gap: 10px;
          margin-bottom: 10px;
        }

        .search {
          flex: 1;
          min-width: 0;
          display: flex;
          align-items: center;
          gap: 9px;
          padding: 0 13px;
          border: 1px solid var(--line);
          border-radius: 11px;
          background: var(--surface);
          color: var(--ink-3);
          transition: border-color 0.15s, box-shadow 0.15s;
        }

        .search:focus-within {
          border-color: var(--brand);
          box-shadow: 0 0 0 3px var(--brand-ring);
        }

        .search input {
          width: 100%;
          padding: 12px 0;
          border: 0;
          outline: none;
          background: transparent;
          color: var(--ink);
          font-size: 14px;
        }

        .sort {
          display: flex;
          gap: 8px;
        }

        .sort select {
          padding: 0 12px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--surface);
          color: var(--ink-2);
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }

        .chips {
          display: flex;
          flex-wrap: wrap;
          gap: 7px;
          margin-bottom: 12px;
        }

        .chip {
          padding: 6px 11px;
          border: 1px solid var(--line);
          border-radius: 999px;
          background: var(--surface);
          color: var(--ink-2);
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.15s;
        }

        .chip b {
          margin-left: 3px;
          color: var(--ink-3);
          font-weight: 700;
        }

        .chip:hover {
          border-color: var(--brand);
        }

        .chip.on {
          border-color: var(--brand-dark);
          background: linear-gradient(135deg, var(--brand), var(--brand-dark));
          color: #fff;
        }

        .chip.on b {
          color: rgba(255, 255, 255, 0.85);
        }

        .list-actions {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 10px;
        }

        .la-left,
        .la-right {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 8px;
        }

        .list-actions button {
          padding: 7px 11px;
          border: 1px solid var(--line);
          border-radius: 8px;
          background: var(--surface);
          color: var(--ink-2);
          font-size: 12px;
          font-weight: 650;
          cursor: pointer;
        }

        .list-actions button:hover:not(:disabled) {
          border-color: var(--brand);
          color: var(--brand-dark);
        }

        .switch {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          color: var(--ink-2);
          font-size: 12px;
          cursor: pointer;
        }

        .switch input {
          accent-color: var(--brand);
        }

        .switch.inline {
          margin-top: 4px;
          font-size: 13px;
        }

        /* list */
        .list {
          max-height: 440px;
          overflow: auto;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: var(--surface);
        }

        .row {
          display: flex;
          align-items: center;
          gap: 10px;
          min-height: 54px;
          padding: 8px 12px;
          border-bottom: 1px solid #f3f0ed;
        }

        .row:last-child {
          border-bottom: 0;
        }

        .row.dir {
          background: var(--surface-2);
        }

        .row.file:hover {
          background: #fffaf7;
        }

        .row.file.is-selected {
          background: var(--brand-tint);
        }

        .row input[type="checkbox"] {
          width: 17px;
          height: 17px;
          flex-shrink: 0;
          accent-color: var(--brand);
          cursor: pointer;
        }

        .chev {
          width: 24px;
          height: 24px;
          flex-shrink: 0;
          display: grid;
          place-items: center;
          padding: 0;
          border: 0;
          border-radius: 6px;
          background: transparent;
          color: var(--ink-3);
          cursor: pointer;
          transition: transform 0.15s, background 0.15s;
        }

        .chev:hover {
          background: #efe9e4;
        }

        .chev.open {
          transform: rotate(90deg);
        }

        .folder-icon {
          flex-shrink: 0;
          display: grid;
          color: var(--brand);
        }

        .ext {
          min-width: 38px;
          flex-shrink: 0;
          padding: 5px 6px;
          border-radius: 7px;
          background: #f1eeeb;
          color: #6b645d;
          font-size: 10px;
          font-weight: 800;
          text-align: center;
          text-transform: lowercase;
        }

        .ext.img {
          background: #e8f3ff;
          color: #1d6fb8;
        }

        .ext.code {
          background: #eaf7ee;
          color: #23824a;
        }

        .ext.doc {
          background: #fff1e6;
          color: #c2410c;
        }

        .ext.media {
          background: #f3ecff;
          color: #7a3fc4;
        }

        .ext.arc {
          background: #fff8d9;
          color: #8a6a00;
        }

        .info {
          min-width: 0;
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 3px;
          cursor: pointer;
        }

        .info strong {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          font-size: 13px;
          font-weight: 650;
        }

        .info span {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          color: var(--ink-3);
          font-size: 11px;
        }

        .row-actions {
          display: flex;
          gap: 6px;
        }

        .row-actions button,
        .modal-actions button {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 7px 10px;
          border: 1px solid var(--line);
          border-radius: 8px;
          background: var(--surface);
          color: var(--ink-2);
          font-size: 12px;
          font-weight: 650;
          cursor: pointer;
          transition: all 0.15s;
        }

        .row-actions button:hover:not(:disabled),
        .modal-actions button:hover:not(:disabled) {
          border-color: var(--brand);
          color: var(--brand-dark);
        }

        .row-actions button.dl,
        .modal-actions button.dl {
          border-color: #ffc9b2;
          background: var(--brand-tint);
          color: var(--brand-dark);
        }

        .row-actions button.dl:hover:not(:disabled),
        .modal-actions button.dl:hover:not(:disabled) {
          background: var(--brand);
          border-color: var(--brand);
          color: #fff;
        }

        .more {
          width: 100%;
          padding: 13px;
          border: 0;
          border-top: 1px solid var(--line);
          background: var(--surface-2);
          color: var(--brand-dark);
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
        }

        .empty {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 6px;
          padding: 34px 20px;
          text-align: center;
        }

        .empty span {
          color: var(--ink-3);
          font-size: 13px;
        }

        .empty button {
          margin-top: 8px;
          padding: 8px 14px;
          border: 1px solid var(--line);
          border-radius: 9px;
          background: var(--surface);
          font-size: 13px;
          font-weight: 650;
          cursor: pointer;
        }

        /* options */
        .options {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 14px;
          margin-top: 22px;
        }

        .opt-col {
          display: flex;
          flex-direction: column;
          gap: 9px;
          padding: 16px;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: var(--surface-2);
        }

        .opt-col h3 {
          margin: 0 0 2px;
          font-size: 15px;
          letter-spacing: -0.01em;
        }

        .opt {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          padding: 11px 12px;
          border: 1px solid var(--line);
          border-radius: 11px;
          background: var(--surface);
          cursor: pointer;
          transition: border-color 0.15s, background 0.15s;
        }

        .opt.on {
          border-color: var(--brand);
          background: #fffaf7;
          box-shadow: 0 0 0 3px var(--brand-tint);
        }

        .opt input {
          margin-top: 3px;
          accent-color: var(--brand);
        }

        .opt span {
          display: flex;
          flex-direction: column;
          gap: 3px;
        }

        .opt strong {
          font-size: 13px;
        }

        .opt small {
          color: var(--ink-3);
          font-size: 12px;
        }

        .note {
          margin-top: 12px;
          padding: 11px 13px;
          border: 1px solid #ffe2a8;
          border-radius: 10px;
          background: #fff9ea;
          color: #7a5b00;
          font-size: 13px;
          line-height: 1.5;
        }

        .cta-row {
          display: flex;
          gap: 10px;
          margin-top: 18px;
        }

        .cta {
          flex: 1;
          padding: 15px 20px;
          border: 0;
          border-radius: 13px;
          background: linear-gradient(135deg, var(--brand), var(--brand-dark));
          color: #fff;
          font-size: 15px;
          font-weight: 750;
          cursor: pointer;
          box-shadow: 0 12px 26px -12px rgba(230, 74, 20, 0.7);
          transition: transform 0.1s, box-shadow 0.15s, filter 0.15s;
        }

        .cta:hover:not(:disabled) {
          filter: brightness(1.05);
          box-shadow: 0 14px 30px -12px rgba(230, 74, 20, 0.85);
        }

        .cta:active:not(:disabled) {
          transform: translateY(1px);
        }

        /* progress & messages */
        .progress {
          margin-top: 20px;
          padding: 16px;
          border: 1px solid #ffd6c4;
          border-radius: 14px;
          background: #fffaf7;
        }

        .progress-head {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 10px;
          font-size: 13px;
        }

        .progress-head span {
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          color: var(--ink-2);
        }

        .progress-head strong {
          color: var(--brand-dark);
        }

        .track {
          height: 10px;
          overflow: hidden;
          border-radius: 999px;
          background: #f6e3d9;
        }

        .fill {
          height: 100%;
          border-radius: inherit;
          background: linear-gradient(90deg, var(--brand), var(--brand-dark));
          transition: width 0.2s ease;
        }

        .progress small {
          display: block;
          margin-top: 9px;
          color: var(--ink-3);
          font-size: 12px;
        }

        .msg {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          margin-top: 16px;
          padding: 13px 15px;
          border-radius: 12px;
          font-size: 13px;
          line-height: 1.5;
        }

        .msg :global(svg) {
          flex-shrink: 0;
          margin-top: 1px;
        }

        .msg.ok {
          background: #eefaf1;
          color: #1f6b3a;
        }

        .msg.bad {
          background: #fff1f0;
          color: #b42318;
        }

        .privacy {
          display: flex;
          gap: 13px;
          margin-top: 16px;
          padding: 17px;
          border: 1px solid var(--line);
          border-radius: 16px;
          background: var(--surface-2);
          color: var(--brand-dark);
        }

        .privacy strong {
          color: var(--ink);
          font-size: 14px;
        }

        .privacy p {
          margin: 6px 0 0;
          color: var(--ink-2);
          font-size: 13px;
          line-height: 1.65;
        }

        /* modal */
        .overlay {
          position: fixed;
          inset: 0;
          z-index: 1000;
          display: grid;
          place-items: center;
          padding: 20px;
          background: rgba(28, 25, 23, 0.55);
          backdrop-filter: blur(4px);
        }

        .modal {
          width: 100%;
          max-width: 860px;
          max-height: 88vh;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          border-radius: 18px;
          background: var(--surface);
          box-shadow: 0 30px 80px -20px rgba(0, 0, 0, 0.5);
        }

        .modal-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 14px 16px;
          border-bottom: 1px solid var(--line);
        }

        .modal-title {
          min-width: 0;
          display: flex;
          align-items: center;
          gap: 11px;
        }

        .modal-title div {
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .modal-title strong {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          font-size: 14px;
        }

        .modal-title span:last-child,
        .modal-title div span {
          color: var(--ink-3);
          font-size: 12px;
        }

        .modal-actions {
          display: flex;
          flex-shrink: 0;
          gap: 8px;
        }

        .modal-actions .x {
          padding: 7px;
        }

        .modal-body {
          flex: 1;
          min-height: 160px;
          overflow: auto;
          background: var(--surface-2);
        }

        .modal-body pre {
          margin: 0;
          padding: 18px;
          color: #292524;
          font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
          font-size: 12px;
          line-height: 1.65;
          white-space: pre-wrap;
          overflow-wrap: anywhere;
        }

        .modal-body iframe {
          width: 100%;
          height: 68vh;
          border: 0;
          background: #fff;
        }

        .media {
          display: grid;
          place-items: center;
          padding: 18px;
        }

        .media img,
        .media video {
          max-width: 100%;
          max-height: 66vh;
          border-radius: 10px;
          object-fit: contain;
        }

        .media audio {
          width: 100%;
          max-width: 480px;
        }

        .loading,
        .modal-note {
          margin: 0;
          padding: 22px;
          color: var(--ink-2);
          font-size: 13px;
          text-align: center;
        }

        .modal-note {
          border-top: 1px solid var(--line);
          background: var(--surface);
        }

        /* responsive */
        @media (max-width: 760px) {
          .card {
            padding: 18px;
            border-radius: 18px;
          }

          .head h2 {
            font-size: 23px;
          }

          .perks,
          .options {
            grid-template-columns: 1fr;
          }

          .stats {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .toolbar {
            flex-direction: column;
          }

          .sort select {
            flex: 1;
            padding: 10px 12px;
          }

          .row {
            flex-wrap: wrap;
          }

          .info {
            flex-basis: calc(100% - 120px);
          }

          .row-actions {
            width: 100%;
            padding-left: 28px;
          }

          .row-actions button {
            flex: 1;
            justify-content: center;
          }

          .modal-actions button span {
            display: none;
          }

          .cta-row {
            flex-direction: column;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          * {
            transition: none !important;
          }
        }
      `}</style>
    </div>
  );
}