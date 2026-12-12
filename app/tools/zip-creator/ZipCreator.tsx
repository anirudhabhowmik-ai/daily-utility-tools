"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import JSZip from "jszip";

/* ------------------------------------------------------------------ */
/* Types & constants                                                   */
/* ------------------------------------------------------------------ */

type Item = {
  id: string;
  file: File;
  /** Folder path inside the ZIP (no trailing slash), "" for root */
  dir: string;
  /** File name inside the ZIP (editable by the user) */
  name: string;
  addedAt: number;
};

type Candidate = { file: File; dir: string };
type SortKey = "added" | "name" | "size" | "type" | "modified";
type Preset = "0" | "1" | "6" | "9";

type Result = {
  url: string;
  name: string;
  zipSize: number;
  originalSize: number;
  count: number;
  ms: number;
};

const MAX_FILES = 1000;
const MAX_TOTAL_SIZE = 1024 * 1024 * 1024; // 1 GB (browser memory is the real limit)

const JUNK_FILES = /^(\.DS_Store|Thumbs\.db|desktop\.ini|\._.*)$/i;

// Formats that are already compressed – re-compressing wastes time for ~0% gain.
const ALREADY_COMPRESSED = new Set([
  "zip", "rar", "7z", "gz", "bz2", "xz", "tgz", "zst",
  "jpg", "jpeg", "png", "gif", "webp", "avif", "heic", "heif",
  "mp3", "aac", "m4a", "ogg", "opus", "flac",
  "mp4", "m4v", "mov", "mkv", "webm", "avi", "wmv",
  "pdf", "docx", "xlsx", "pptx", "odt", "ods", "odp", "epub", "jar", "apk",
  "woff", "woff2",
]);

const PRESETS: { value: Preset; title: string; text: string }[] = [
  { value: "0", title: "Store only", text: "No compression, fastest" },
  { value: "1", title: "Fast", text: "Light compression" },
  { value: "6", title: "Balanced", text: "Best for most files" },
  { value: "9", title: "Maximum", text: "Smallest size, slower" },
];

const SORT_OPTIONS: { value: SortKey; label: string }[] = [
  { value: "added", label: "Order added" },
  { value: "name", label: "Name" },
  { value: "size", label: "Size" },
  { value: "type", label: "Type" },
  { value: "modified", label: "Last modified" },
];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatDuration(ms: number) {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  return `${Math.floor(s / 60)}m ${Math.round(s % 60)}s`;
}

function extOf(name: string) {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(i + 1).toLowerCase() : "";
}

function sanitizeSegment(segment: string) {
  return (
    segment
      .replace(/[\\:*?"<>|\u0000-\u001f]/g, "_")
      .replace(/\.\.+/g, "_")
      .trim() || "_"
  );
}

function safeFileName(name: string) {
  return sanitizeSegment(name.replace(/[\\/]/g, "_")) || "unnamed-file";
}

function safeDirPath(path: string) {
  return path
    .split(/[\\/]+/)
    .map((s) => s.trim())
    .filter((s) => s && s !== "." && s !== "..")
    .map(sanitizeSegment)
    .join("/");
}

function uniquePath(path: string, used: Set<string>) {
  const slash = path.lastIndexOf("/");
  const dir = slash >= 0 ? path.slice(0, slash + 1) : "";
  const file = slash >= 0 ? path.slice(slash + 1) : path;
  const dot = file.lastIndexOf(".");
  const hasExt = dot > 0;
  const base = hasExt ? file.slice(0, dot) : file;
  const ext = hasExt ? file.slice(dot) : "";

  let candidate = path;
  let n = 1;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${dir}${base} (${n})${ext}`;
    n += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function identityKey(item: { file: File; dir: string }) {
  return `${item.dir}/${item.file.name}-${item.file.size}-${item.file.lastModified}`;
}

async function walkEntry(entry: FileSystemEntry, dir: string): Promise<Candidate[]> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) =>
      (entry as FileSystemFileEntry).file(resolve, reject)
    );
    return [{ file, dir }];
  }

  if (entry.isDirectory) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const children: FileSystemEntry[] = [];

    // readEntries returns results in batches – keep reading until empty.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject)
      );
      if (!batch.length) break;
      children.push(...batch);
    }

    const nested = dir ? `${dir}/${entry.name}` : entry.name;
    const out: Candidate[] = [];
    for (const child of children) {
      out.push(...(await walkEntry(child, nested)));
    }
    return out;
  }

  return [];
}

function FileThumb({ file }: { file: File }) {
  const [src, setSrc] = useState("");

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  if (!src) return null;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function ZipCreator() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<Item[]>([]);
  const resultUrlRef = useRef("");
  const cancelRef = useRef<(() => void) | null>(null);
  const cancelledRef = useRef(false);

  const [files, setFiles] = useState<Item[]>([]);
  const [archiveName, setArchiveName] = useState("my-archive");
  const [folderName, setFolderName] = useState("");
  const [preset, setPreset] = useState<Preset>("6");
  const [smartStore, setSmartStore] = useState(true);
  const [keepStructure, setKeepStructure] = useState(true);
  const [addManifest, setAddManifest] = useState(false);
  const [comment, setComment] = useState("");

  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("added");
  const [sortAsc, setSortAsc] = useState(true);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  const [dragging, setDragging] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<Result | null>(null);

  const totalSize = useMemo(
    () => files.reduce((sum, item) => sum + item.file.size, 0),
    [files]
  );

  /* ---------------- Result / URL management ---------------- */

  const clearResult = useCallback(() => {
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = "";
    }
    setResult(null);
    setProgress(0);
    setStatus("");
  }, []);

  useEffect(() => {
    return () => {
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    };
  }, []);

  // Warn before leaving while a ZIP is being built.
  useEffect(() => {
    if (!busy) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [busy]);

  /* ---------------- Adding files ---------------- */

  const commit = useCallback((next: Item[]) => {
    filesRef.current = next;
    setFiles(next);
  }, []);

  const addCandidates = useCallback(
    (candidates: Candidate[]) => {
      if (!candidates.length) return;

      clearResult();
      setError("");
      setNotice("");

      const current = filesRef.current;
      const seen = new Set(current.map(identityKey));
      let count = current.length;
      let size = current.reduce((sum, i) => sum + i.file.size, 0);

      const added: Item[] = [];
      let junk = 0;
      let duplicates = 0;
      let overLimit = 0;

      for (const candidate of candidates) {
        if (JUNK_FILES.test(candidate.file.name)) {
          junk += 1;
          continue;
        }

        const cleanDir = safeDirPath(candidate.dir);
        const key = identityKey({ file: candidate.file, dir: cleanDir });

        if (seen.has(key)) {
          duplicates += 1;
          continue;
        }

        if (count + 1 > MAX_FILES || size + candidate.file.size > MAX_TOTAL_SIZE) {
          overLimit += 1;
          continue;
        }

        seen.add(key);
        count += 1;
        size += candidate.file.size;

        added.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
          file: candidate.file,
          dir: cleanDir,
          name: safeFileName(candidate.file.name),
          addedAt: Date.now(),
        });
      }

      if (added.length) commit([...current, ...added]);

      const parts: string[] = [];
      if (added.length) parts.push(`Added ${added.length} ${added.length === 1 ? "file" : "files"}`);
      if (duplicates) parts.push(`${duplicates} duplicate${duplicates === 1 ? "" : "s"} skipped`);
      if (junk) parts.push(`${junk} system file${junk === 1 ? "" : "s"} skipped`);
      if (parts.length) setNotice(parts.join(". ") + ".");

      if (overLimit) {
        setError(
          `${overLimit} ${overLimit === 1 ? "file was" : "files were"} not added. The limit is ${MAX_FILES} files and ${formatBytes(MAX_TOTAL_SIZE)} in total.`
        );
      }
    },
    [clearResult, commit]
  );

  const handleFileInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const list = event.target.files;
    if (list) {
      addCandidates(Array.from(list).map((file) => ({ file, dir: "" })));
    }
    event.target.value = "";
  };

  const handleFolderInput = (event: React.ChangeEvent<HTMLInputElement>) => {
    const list = event.target.files;
    if (list) {
      addCandidates(
        Array.from(list).map((file) => {
          const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || "";
          const slash = rel.lastIndexOf("/");
          return { file, dir: slash > 0 ? rel.slice(0, slash) : "" };
        })
      );
    }
    event.target.value = "";
  };

  const handleDrop = async (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (busy) return;

    // Everything from dataTransfer must be read synchronously, before any await.
    const fallback = Array.from(event.dataTransfer.files).map((file) => ({ file, dir: "" }));
    const entries = Array.from(event.dataTransfer.items || [])
      .map((item) =>
        item.kind === "file" && typeof item.webkitGetAsEntry === "function"
          ? item.webkitGetAsEntry()
          : null
      )
      .filter((entry): entry is FileSystemEntry => Boolean(entry));

    if (!entries.length) {
      addCandidates(fallback);
      return;
    }

    setScanning(true);
    try {
      const lists = await Promise.all(entries.map((entry) => walkEntry(entry, "")));
      addCandidates(lists.flat());
    } catch {
      addCandidates(fallback);
    } finally {
      setScanning(false);
    }
  };

  // Paste files from the clipboard (e.g. screenshots).
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (busy) return;
      const pasted = Array.from(event.clipboardData?.files || []);
      if (!pasted.length) return;
      addCandidates(pasted.map((file) => ({ file, dir: "" })));
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [busy, addCandidates]);

  /* ---------------- Editing the list ---------------- */

  const removeFile = (id: string) => {
    commit(filesRef.current.filter((item) => item.id !== id));
    setSelected((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    clearResult();
    setError("");
    setNotice("");
  };

  const removeSelected = () => {
    commit(filesRef.current.filter((item) => !selected.has(item.id)));
    setSelected(new Set());
    clearResult();
    setError("");
    setNotice("");
  };

  const clearAll = () => {
    commit([]);
    setSelected(new Set());
    setSearch("");
    setEditingId(null);
    clearResult();
    setError("");
    setNotice("");
  };

  const startRename = (item: Item) => {
    setEditingId(item.id);
    setEditValue(item.name);
  };

  const commitRename = () => {
    if (!editingId) return;
    const cleaned = safeFileName(editValue);
    if (editValue.trim()) {
      commit(
        filesRef.current.map((item) =>
          item.id === editingId ? { ...item, name: cleaned } : item
        )
      );
      clearResult();
    }
    setEditingId(null);
  };

  /* ---------------- Derived data ---------------- */

  const cleanFolder = useMemo(() => safeDirPath(folderName), [folderName]);

  // Final path of every file inside the ZIP (handles duplicates & options).
  const plan = useMemo(() => {
    const used = new Set<string>();
    const map = new Map<string, string>();
    for (const item of files) {
      const relative = keepStructure && item.dir ? `${item.dir}/${item.name}` : item.name;
      const full = cleanFolder ? `${cleanFolder}/${relative}` : relative;
      map.set(item.id, uniquePath(full, used));
    }
    return map;
  }, [files, keepStructure, cleanFolder]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? files.filter((item) => (plan.get(item.id) || item.name).toLowerCase().includes(q))
      : files.slice();

    const dir = sortAsc ? 1 : -1;
    filtered.sort((a, b) => {
      switch (sortKey) {
        case "name":
          return a.name.localeCompare(b.name, undefined, { numeric: true }) * dir;
        case "size":
          return (a.file.size - b.file.size) * dir;
        case "type":
          return extOf(a.name).localeCompare(extOf(b.name)) * dir;
        case "modified":
          return (a.file.lastModified - b.file.lastModified) * dir;
        default:
          return (a.addedAt - b.addedAt) * dir;
      }
    });
    return filtered;
  }, [files, plan, search, sortKey, sortAsc]);

  const allVisibleSelected =
    visible.length > 0 && visible.every((item) => selected.has(item.id));

  const toggleSelectAll = () => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) visible.forEach((item) => next.delete(item.id));
      else visible.forEach((item) => next.add(item.id));
      return next;
    });
  };

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const countUsage = Math.min(100, (files.length / MAX_FILES) * 100);
  const sizeUsage = Math.min(100, (totalSize / MAX_TOTAL_SIZE) * 100);

  /* ---------------- ZIP creation ---------------- */

  const createZip = async () => {
    if (!files.length) {
      setError("Add at least one file to create a ZIP.");
      return;
    }

    const cleanArchiveName =
      archiveName
        .trim()
        .replace(/\.zip$/i, "")
        .replace(/[\\/:*?"<>|]/g, "-")
        .slice(0, 80) || "my-archive";

    const started = performance.now();
    cancelledRef.current = false;

    setBusy(true);
    setProgress(0);
    setError("");
    setNotice("");
    setStatus("Preparing files...");
    clearResult();

    try {
      const zip = new JSZip();
      const level = Number(preset);
      const storeAll = preset === "0";
      const prefix = cleanFolder ? `${cleanFolder}/` : "";

      for (const item of files) {
        const path = plan.get(item.id) || item.name;
        const store = storeAll || (smartStore && ALREADY_COMPRESSED.has(extOf(item.name)));
        const modified =
          item.file.lastModified > 315532800000 ? new Date(item.file.lastModified) : new Date();

        zip.file(path, item.file, {
          date: modified,
          createFolders: true,
          compression: store ? "STORE" : "DEFLATE",
          compressionOptions: store ? undefined : { level },
        });
      }

      if (addManifest) {
        const lines = [
          `Archive: ${cleanArchiveName}.zip`,
          `Created: ${new Date().toISOString()}`,
          `Files: ${files.length}`,
          "",
          ...files.map((item) => `${plan.get(item.id)}\t${formatBytes(item.file.size)}`),
        ];
        zip.file(`${prefix}manifest.txt`, lines.join("\n"));
      }

      setStatus("Compressing files...");

      const chunks: Uint8Array[] = [];
      let lastPercent = -1;

      await new Promise<void>((resolve, reject) => {
        const helper = zip.generateInternalStream({
          type: "uint8array",
          streamFiles: true,
          compression: storeAll ? "STORE" : "DEFLATE",
          compressionOptions: storeAll ? undefined : { level },
          comment: comment.trim() || undefined,
        });

        cancelRef.current = () => {
          helper.pause();
          reject(new Error("cancelled"));
        };

        helper.on("data", (chunk, meta) => {
          chunks.push(chunk);
          const percent = Math.min(99, Math.floor(meta.percent));
          if (percent !== lastPercent) {
            lastPercent = percent;
            setProgress(percent);
            if (meta.currentFile) setStatus(`Compressing ${meta.currentFile}`);
          }
        });
        helper.on("error", reject);
        helper.on("end", resolve);
        helper.resume();
      });

      const blob = new Blob(chunks as unknown as BlobPart[], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      resultUrlRef.current = url;

      setResult({
        url,
        name: `${cleanArchiveName}.zip`,
        zipSize: blob.size,
        originalSize: totalSize,
        count: files.length,
        ms: performance.now() - started,
      });
      setProgress(100);
      setStatus("");
    } catch (err) {
      if (cancelledRef.current) {
        setStatus("");
        setProgress(0);
        setNotice("ZIP creation was cancelled. Your files are still in the list.");
      } else {
        console.error(err);
        setError(
          err instanceof Error
            ? `Could not create the ZIP: ${err.message}`
            : "Could not create the ZIP. Please try again."
        );
        setStatus("");
      }
    } finally {
      cancelRef.current = null;
      setBusy(false);
    }
  };

  const cancelZip = () => {
    cancelledRef.current = true;
    cancelRef.current?.();
  };

  const downloadZip = () => {
    if (!result) return;
    const link = document.createElement("a");
    link.href = result.url;
    link.download = result.name;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const saved =
    result && result.originalSize > 0
      ? Math.max(0, Math.round((1 - result.zipSize / result.originalSize) * 100))
      : 0;

  const folderAttrs = { webkitdirectory: "", directory: "" } as Record<string, string>;

  /* ---------------- Render ---------------- */

  return (
    <div className="zip-tool">
      <div className="zip-card">
        {/* Header */}
        <div className="zip-header">
          <div className="brand-mark" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
              <path
                d="M4 7a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z"
                stroke="#fff"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
              <path d="M12 10v6M12 10h1.6M12 12h-1.6M12 14h1.6" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          </div>

          <div className="header-text">
            <h2>ZIP file creator</h2>
            <p>
              Add files or whole folders, rename them, choose compression and
              download one ZIP. Everything runs in your browser.
            </p>
          </div>

          <button
            type="button"
            className="ghost-button"
            onClick={clearAll}
            disabled={busy || !files.length}
          >
            Clear all
          </button>
        </div>

        {/* Hidden inputs */}
        <input ref={fileInputRef} type="file" multiple hidden onChange={handleFileInput} />
        <input
          ref={folderInputRef}
          type="file"
          multiple
          hidden
          onChange={handleFolderInput}
          {...folderAttrs}
        />

        {/* Drop zone */}
        <div
          className={`dropzone ${dragging ? "is-dragging" : ""} ${busy ? "is-disabled" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
          }}
          onDrop={handleDrop}
        >
          <div className="drop-icon" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
              <path d="M12 16V5m0 0-4 4m4-4 4 4" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </div>

          <strong>
            {scanning
              ? "Reading folder contents..."
              : dragging
              ? "Drop to add"
              : "Drag files or folders here"}
          </strong>
          <span>You can also paste screenshots from your clipboard.</span>

          <div className="drop-actions">
            <button
              type="button"
              className="primary-small"
              onClick={() => fileInputRef.current?.click()}
              disabled={busy}
            >
              Choose files
            </button>
            <button
              type="button"
              className="outline-small"
              onClick={() => folderInputRef.current?.click()}
              disabled={busy}
            >
              Choose folder
            </button>
          </div>

          <div className="limits">
            <div className="meter" title={`${files.length} of ${MAX_FILES} files`}>
              <div className="meter-fill" style={{ width: `${countUsage}%` }} />
            </div>
            <small>
              {files.length} of {MAX_FILES} files
            </small>
            <div className="meter" title={`${formatBytes(totalSize)} of ${formatBytes(MAX_TOTAL_SIZE)}`}>
              <div className="meter-fill" style={{ width: `${sizeUsage}%` }} />
            </div>
            <small>
              {formatBytes(totalSize)} of {formatBytes(MAX_TOTAL_SIZE)}
            </small>
          </div>
        </div>

        {/* File list toolbar */}
        <div className="list-header">
          <div className="list-title">
            <strong>Files in your ZIP</strong>
            <span>
              {files.length} {files.length === 1 ? "file" : "files"}, {formatBytes(totalSize)}
            </span>
          </div>

          {files.length > 0 && (
            <div className="list-tools">
              <input
                type="search"
                className="search-input"
                placeholder="Search files"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search files"
              />
              <select
                className="sort-select"
                value={sortKey}
                onChange={(e) => setSortKey(e.target.value as SortKey)}
                aria-label="Sort files by"
              >
                {SORT_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    Sort: {o.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="ghost-button square"
                onClick={() => setSortAsc((v) => !v)}
                aria-label={sortAsc ? "Sort ascending" : "Sort descending"}
                title={sortAsc ? "Ascending" : "Descending"}
              >
                {sortAsc ? "A–Z" : "Z–A"}
              </button>
            </div>
          )}
        </div>

        {files.length > 0 && (
          <div className="bulk-bar">
            <label className="check">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAll}
                disabled={busy}
              />
              <span>
                {selected.size > 0 ? `${selected.size} selected` : "Select all"}
              </span>
            </label>

            {selected.size > 0 && (
              <button
                type="button"
                className="danger-small"
                onClick={removeSelected}
                disabled={busy}
              >
                Remove selected
              </button>
            )}
          </div>
        )}

        {/* File list */}
        {files.length === 0 ? (
          <div className="empty-state">
            <strong>No files yet</strong>
            <p>Drop files above or choose them from your device to get started.</p>
          </div>
        ) : visible.length === 0 ? (
          <div className="empty-state">
            <strong>No matches</strong>
            <p>No file name contains “{search}”. Try a different search.</p>
          </div>
        ) : (
          <div className="file-list">
            {visible.map((item) => {
              const ext = extOf(item.name);
              const isImage = item.file.type.startsWith("image/") && item.file.size < 3 * 1024 * 1024;
              const finalPath = plan.get(item.id) || item.name;
              const renamed = finalPath.split("/").pop() !== item.name;

              return (
                <div
                  className={`file-row ${selected.has(item.id) ? "is-selected" : ""}`}
                  key={item.id}
                >
                  <input
                    type="checkbox"
                    className="row-check"
                    checked={selected.has(item.id)}
                    onChange={() => toggleSelect(item.id)}
                    disabled={busy}
                    aria-label={`Select ${item.name}`}
                  />

                  <div className="file-type-icon">
                    {isImage ? <FileThumb file={item.file} /> : ext.slice(0, 4).toUpperCase() || "FILE"}
                  </div>

                  <div className="file-info">
                    {editingId === item.id ? (
                      <input
                        className="rename-input"
                        value={editValue}
                        autoFocus
                        maxLength={160}
                        onChange={(e) => setEditValue(e.target.value)}
                        onBlur={commitRename}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") commitRename();
                          if (e.key === "Escape") setEditingId(null);
                        }}
                        aria-label="New file name"
                      />
                    ) : (
                      <strong title={finalPath}>{item.name}</strong>
                    )}
                    <span className="path-line" title={finalPath}>
                      {formatBytes(item.file.size)}
                      {item.dir && keepStructure ? ` · in ${item.dir}` : ""}
                      {renamed ? " · renamed to avoid a duplicate" : ""}
                    </span>
                  </div>

                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => startRename(item)}
                    disabled={busy}
                    title="Rename"
                    aria-label={`Rename ${item.name}`}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                      <path d="M4 20h4L19 9a2.1 2.1 0 0 0-4-4L4 16v4Z" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                    </svg>
                  </button>

                  <button
                    type="button"
                    className="icon-button remove"
                    onClick={() => removeFile(item.id)}
                    disabled={busy}
                    title="Remove"
                    aria-label={`Remove ${item.name}`}
                  >
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
                      <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                    </svg>
                  </button>
                </div>
              );
            })}
          </div>
        )}

        {/* Settings */}
        <div className="settings-panel">
          <h3>Archive settings</h3>

          <div className="grid-2">
            <label className="field-label">
              ZIP file name
              <div className="suffix-input">
                <input
                  type="text"
                  value={archiveName}
                  maxLength={80}
                  disabled={busy}
                  onChange={(e) => {
                    setArchiveName(e.target.value);
                    clearResult();
                  }}
                  placeholder="my-archive"
                />
                <span>.zip</span>
              </div>
            </label>

            <label className="field-label">
              Folder inside the ZIP (optional)
              <input
                type="text"
                value={folderName}
                maxLength={80}
                disabled={busy}
                onChange={(e) => {
                  setFolderName(e.target.value);
                  clearResult();
                }}
                placeholder="For example: Documents"
              />
            </label>
          </div>

          <fieldset className="preset-group" disabled={busy}>
            <legend>Compression</legend>
            <div className="preset-grid">
              {PRESETS.map((p) => (
                <label
                  key={p.value}
                  className={`preset-card ${preset === p.value ? "is-active" : ""}`}
                >
                  <input
                    type="radio"
                    name="compression"
                    value={p.value}
                    checked={preset === p.value}
                    onChange={() => {
                      setPreset(p.value);
                      clearResult();
                    }}
                  />
                  <strong>{p.title}</strong>
                  <span>{p.text}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="toggle-list">
            <label className="toggle">
              <input
                type="checkbox"
                checked={smartStore}
                disabled={busy || preset === "0"}
                onChange={(e) => {
                  setSmartStore(e.target.checked);
                  clearResult();
                }}
              />
              <span className="switch" />
              <span className="toggle-text">
                <strong>Smart compression</strong>
                <small>
                  Skip re-compressing JPG, PNG, MP4, PDF, Office files and other
                  formats that are already compressed. Saves time.
                </small>
              </span>
            </label>

            <label className="toggle">
              <input
                type="checkbox"
                checked={keepStructure}
                disabled={busy}
                onChange={(e) => {
                  setKeepStructure(e.target.checked);
                  clearResult();
                }}
              />
              <span className="switch" />
              <span className="toggle-text">
                <strong>Keep folder structure</strong>
                <small>
                  When you add a folder, keep its subfolders. Turn off to put
                  every file in one level.
                </small>
              </span>
            </label>

            <label className="toggle">
              <input
                type="checkbox"
                checked={addManifest}
                disabled={busy}
                onChange={(e) => {
                  setAddManifest(e.target.checked);
                  clearResult();
                }}
              />
              <span className="switch" />
              <span className="toggle-text">
                <strong>Include a file list</strong>
                <small>Adds a manifest.txt with every file name and size.</small>
              </span>
            </label>
          </div>

          <label className="field-label">
            ZIP comment (optional)
            <textarea
              value={comment}
              maxLength={500}
              rows={2}
              disabled={busy}
              onChange={(e) => {
                setComment(e.target.value);
                clearResult();
              }}
              placeholder="A short note stored inside the archive"
            />
          </label>
        </div>

        {/* Actions */}
        {!busy ? (
          <button
            type="button"
            className="create-button"
            onClick={createZip}
            disabled={!files.length}
          >
            Create ZIP{files.length ? ` (${files.length} ${files.length === 1 ? "file" : "files"})` : ""}
          </button>
        ) : (
          <div className="progress-section" role="status" aria-live="polite">
            <div className="progress-heading">
              <span className="progress-status">{status}</span>
              <strong>{progress}%</strong>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${progress}%` }} />
            </div>
            <div className="progress-footer">
              <small>Keep this tab open until the ZIP is ready.</small>
              <button type="button" className="danger-small" onClick={cancelZip}>
                Cancel
              </button>
            </div>
          </div>
        )}

        {notice && !busy && <div className="notice-message">{notice}</div>}
        {error && (
          <div className="error-message" role="alert">
            {error}
          </div>
        )}

        {/* Result */}
        {result && (
          <div className="result-panel">
            <div className="result-top">
              <div className="result-icon" aria-hidden="true">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                  <path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <div className="result-info">
                <strong>Your ZIP is ready</strong>
                <span title={result.name}>{result.name}</span>
              </div>
              <button type="button" className="download-button" onClick={downloadZip}>
                Download ZIP
              </button>
            </div>

            <div className="stats">
              <div>
                <strong>{formatBytes(result.zipSize)}</strong>
                <span>ZIP size</span>
              </div>
              <div>
                <strong>{formatBytes(result.originalSize)}</strong>
                <span>Original size</span>
              </div>
              <div>
                <strong>{saved}%</strong>
                <span>Space saved</span>
              </div>
              <div>
                <strong>{formatDuration(result.ms)}</strong>
                <span>Time taken</span>
              </div>
            </div>

            <div className="result-actions">
              <button type="button" className="outline-small" onClick={clearAll}>
                Start a new ZIP
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="privacy-notice">
        <div className="lock" aria-hidden="true">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <rect x="5" y="10" width="14" height="10" rx="2.5" stroke="currentColor" strokeWidth="2" />
            <path d="M8 10V8a4 4 0 0 1 8 0v2" stroke="currentColor" strokeWidth="2" />
          </svg>
        </div>
        <div>
          <strong>Your files never leave your device</strong>
          <p>
            The ZIP is built locally in your browser with JavaScript. Nothing is
            uploaded to a ToolsAB server, so it is safe for private documents.
          </p>
        </div>
      </div>

      <style jsx>{`
        .zip-tool {
          --brand: #ff5a1f;
          --brand-dark: #e64a14;
          --brand-soft: #fff3ed;
          --brand-line: #ffd5c3;
          --ink: #1f2024;
          --muted: #6f7178;
          --line: #ececee;
          --surface: #ffffff;
          --surface-alt: #fafafb;
          --danger: #c53c30;
          width: 100%;
          color: var(--ink);
        }

        .zip-tool button,
        .zip-tool input,
        .zip-tool select,
        .zip-tool textarea {
          font-family: inherit;
        }

        .zip-tool button:focus-visible,
        .zip-tool input:focus-visible,
        .zip-tool select:focus-visible,
        .zip-tool textarea:focus-visible,
        .zip-tool .preset-card:focus-within,
        .zip-tool .toggle:focus-within .switch {
          outline: 3px solid rgba(255, 90, 31, 0.35);
          outline-offset: 2px;
        }

        .zip-card {
          padding: 28px;
          border: 1px solid var(--line);
          border-radius: 20px;
          background: var(--surface);
          box-shadow: 0 1px 2px rgba(20, 20, 30, 0.04),
            0 18px 50px rgba(230, 74, 20, 0.07);
        }

        /* Header */
        .zip-header {
          display: flex;
          align-items: flex-start;
          gap: 16px;
          margin-bottom: 24px;
        }

        .brand-mark {
          width: 46px;
          height: 46px;
          flex-shrink: 0;
          display: grid;
          place-items: center;
          border-radius: 13px;
          background: linear-gradient(135deg, var(--brand), var(--brand-dark));
          box-shadow: 0 8px 18px rgba(255, 90, 31, 0.32);
        }

        .header-text {
          flex: 1;
          min-width: 0;
        }

        .header-text h2 {
          margin: 0 0 4px;
          font-size: 26px;
          font-weight: 760;
          letter-spacing: -0.4px;
        }

        .header-text p {
          margin: 0;
          max-width: 62ch;
          color: var(--muted);
          font-size: 14px;
          line-height: 1.6;
        }

        /* Buttons */
        .ghost-button,
        .outline-small,
        .primary-small,
        .danger-small {
          padding: 9px 14px;
          border-radius: 10px;
          cursor: pointer;
          font-size: 13px;
          font-weight: 650;
          white-space: nowrap;
          transition: background 0.15s ease, border-color 0.15s ease,
            transform 0.1s ease;
        }

        .ghost-button {
          border: 1px solid var(--line);
          background: #fff;
          color: #444;
        }

        .ghost-button:hover:not(:disabled) {
          border-color: #d9d9de;
          background: var(--surface-alt);
        }

        .ghost-button.square {
          min-width: 52px;
          padding: 9px 10px;
        }

        .outline-small {
          border: 1px solid var(--brand-line);
          background: #fff;
          color: var(--brand-dark);
        }

        .outline-small:hover:not(:disabled) {
          background: var(--brand-soft);
        }

        .primary-small {
          border: 1px solid transparent;
          background: linear-gradient(135deg, var(--brand), var(--brand-dark));
          color: #fff;
          box-shadow: 0 6px 14px rgba(255, 90, 31, 0.28);
        }

        .primary-small:hover:not(:disabled) {
          transform: translateY(-1px);
        }

        .danger-small {
          border: 1px solid #f3cfcb;
          background: #fff5f4;
          color: var(--danger);
        }

        .danger-small:hover:not(:disabled) {
          background: #ffe9e7;
        }

        button:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        /* Drop zone */
        .dropzone {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          padding: 30px 20px 22px;
          border: 2px dashed var(--brand-line);
          border-radius: 16px;
          background: linear-gradient(180deg, #fffaf7, #fff);
          text-align: center;
          transition: border-color 0.15s ease, background 0.15s ease,
            box-shadow 0.15s ease;
        }

        .dropzone.is-dragging {
          border-color: var(--brand);
          background: var(--brand-soft);
          box-shadow: 0 0 0 5px rgba(255, 90, 31, 0.12);
        }

        .dropzone.is-disabled {
          opacity: 0.6;
          pointer-events: none;
        }

        .drop-icon {
          width: 52px;
          height: 52px;
          display: grid;
          place-items: center;
          margin-bottom: 4px;
          border-radius: 50%;
          background: linear-gradient(135deg, var(--brand), var(--brand-dark));
          box-shadow: 0 10px 22px rgba(255, 90, 31, 0.32);
        }

        .dropzone > strong {
          font-size: 17px;
        }

        .dropzone > span {
          color: var(--muted);
          font-size: 13px;
        }

        .drop-actions {
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 10px;
          margin-top: 10px;
        }

        .limits {
          display: grid;
          grid-template-columns: 90px auto 90px auto;
          align-items: center;
          gap: 8px;
          margin-top: 14px;
        }

        .limits small {
          color: var(--muted);
          font-size: 11px;
          white-space: nowrap;
        }

        .meter {
          height: 6px;
          overflow: hidden;
          border-radius: 10px;
          background: #f0e4de;
        }

        .meter-fill {
          height: 100%;
          border-radius: inherit;
          background: linear-gradient(90deg, var(--brand), var(--brand-dark));
          transition: width 0.25s ease;
        }

        /* List header */
        .list-header {
          display: flex;
          align-items: flex-end;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
          margin: 26px 0 10px;
        }

        .list-title {
          display: flex;
          flex-direction: column;
          gap: 3px;
        }

        .list-title strong {
          font-size: 15px;
        }

        .list-title span {
          color: var(--muted);
          font-size: 12px;
        }

        .list-tools {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .search-input,
        .sort-select {
          padding: 9px 12px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: #fff;
          color: var(--ink);
          font-size: 13px;
        }

        .search-input {
          width: 170px;
        }

        .bulk-bar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 8px 4px 10px;
        }

        .check {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          color: #444;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }

        .check input,
        .row-check {
          width: 16px;
          height: 16px;
          accent-color: var(--brand);
          cursor: pointer;
        }

        /* File list */
        .empty-state {
          padding: 34px 16px;
          border: 1px dashed #e3e3e6;
          border-radius: 12px;
          text-align: center;
        }

        .empty-state strong {
          font-size: 14px;
        }

        .empty-state p {
          margin: 6px 0 0;
          color: var(--muted);
          font-size: 13px;
        }

        .file-list {
          max-height: 380px;
          overflow-y: auto;
          border: 1px solid var(--line);
          border-radius: 12px;
        }

        .file-row {
          display: flex;
          align-items: center;
          gap: 11px;
          padding: 10px 13px;
          border-bottom: 1px solid #f1f1f3;
          transition: background 0.12s ease;
        }

        .file-row:last-child {
          border-bottom: none;
        }

        .file-row:hover {
          background: var(--surface-alt);
        }

        .file-row.is-selected {
          background: var(--brand-soft);
        }

        .file-type-icon {
          width: 40px;
          height: 40px;
          flex-shrink: 0;
          display: grid;
          place-items: center;
          overflow: hidden;
          border-radius: 10px;
          background: #ffeee6;
          color: var(--brand-dark);
          font-size: 10px;
          font-weight: 800;
          text-align: center;
        }

        .file-info {
          min-width: 0;
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 3px;
        }

        .file-info strong {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          font-size: 13px;
        }

        .path-line {
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          color: var(--muted);
          font-size: 11px;
        }

        .rename-input {
          width: 100%;
          box-sizing: border-box;
          padding: 6px 9px;
          border: 1px solid var(--brand);
          border-radius: 8px;
          font-size: 13px;
        }

        .icon-button {
          width: 30px;
          height: 30px;
          flex-shrink: 0;
          display: grid;
          place-items: center;
          border: 0;
          border-radius: 8px;
          background: transparent;
          color: #777;
          cursor: pointer;
        }

        .icon-button:hover:not(:disabled) {
          background: #f1f1f3;
          color: var(--ink);
        }

        .icon-button.remove:hover:not(:disabled) {
          background: #fff1f0;
          color: var(--danger);
        }

        /* Settings */
        .settings-panel {
          display: flex;
          flex-direction: column;
          gap: 18px;
          margin-top: 24px;
          padding: 22px;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: var(--surface-alt);
        }

        .settings-panel h3 {
          margin: 0;
          font-size: 16px;
        }

        .grid-2 {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 16px;
        }

        .field-label {
          display: flex;
          flex-direction: column;
          gap: 8px;
          font-size: 13px;
          font-weight: 700;
        }

        .field-label input,
        .field-label textarea,
        .suffix-input {
          width: 100%;
          box-sizing: border-box;
          padding: 11px 12px;
          border: 1px solid #dedee3;
          border-radius: 10px;
          background: #fff;
          color: var(--ink);
          font-size: 14px;
          font-weight: 400;
        }

        .field-label textarea {
          resize: vertical;
        }

        .suffix-input {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 0 12px 0 0;
        }

        .suffix-input input {
          border: 0;
          background: transparent;
          outline: none;
        }

        .suffix-input span {
          color: var(--muted);
          font-size: 14px;
          font-weight: 600;
        }

        .field-label input:focus,
        .field-label textarea:focus {
          border-color: var(--brand);
          outline: none;
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.12);
        }

        .suffix-input:focus-within {
          border-color: var(--brand);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.12);
        }

        .preset-group {
          margin: 0;
          padding: 0;
          border: 0;
          min-width: 0;
        }

        .preset-group legend {
          margin-bottom: 8px;
          padding: 0;
          font-size: 13px;
          font-weight: 700;
        }

        .preset-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 10px;
        }

        .preset-card {
          position: relative;
          display: flex;
          flex-direction: column;
          gap: 3px;
          padding: 12px;
          border: 1px solid #dedee3;
          border-radius: 12px;
          background: #fff;
          cursor: pointer;
          transition: border-color 0.15s ease, background 0.15s ease;
        }

        .preset-card input {
          position: absolute;
          opacity: 0;
          pointer-events: none;
        }

        .preset-card strong {
          font-size: 13px;
        }

        .preset-card span {
          color: var(--muted);
          font-size: 11px;
          line-height: 1.4;
        }

        .preset-card:hover {
          border-color: var(--brand-line);
        }

        .preset-card.is-active {
          border-color: var(--brand);
          background: var(--brand-soft);
          box-shadow: inset 0 0 0 1px var(--brand);
        }

        .toggle-list {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }

        .toggle {
          position: relative;
          display: flex;
          align-items: flex-start;
          gap: 12px;
          padding: 10px 0;
          cursor: pointer;
        }

        .toggle input {
          position: absolute;
          opacity: 0;
          pointer-events: none;
        }

        .switch {
          position: relative;
          width: 38px;
          height: 22px;
          flex-shrink: 0;
          margin-top: 1px;
          border-radius: 20px;
          background: #d6d6db;
          transition: background 0.15s ease;
        }

        .switch::after {
          content: "";
          position: absolute;
          top: 3px;
          left: 3px;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
          transition: transform 0.15s ease;
        }

        .toggle input:checked + .switch {
          background: linear-gradient(135deg, var(--brand), var(--brand-dark));
        }

        .toggle input:checked + .switch::after {
          transform: translateX(16px);
        }

        .toggle input:disabled + .switch {
          opacity: 0.5;
        }

        .toggle-text {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .toggle-text strong {
          font-size: 13px;
        }

        .toggle-text small {
          max-width: 60ch;
          color: var(--muted);
          font-size: 12px;
          line-height: 1.5;
        }

        /* Create / progress */
        .create-button,
        .download-button {
          border: none;
          border-radius: 12px;
          background: linear-gradient(135deg, var(--brand), var(--brand-dark));
          color: #fff;
          cursor: pointer;
          font-weight: 750;
          box-shadow: 0 10px 22px rgba(255, 90, 31, 0.3);
          transition: transform 0.1s ease, box-shadow 0.15s ease;
        }

        .create-button:hover:not(:disabled),
        .download-button:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 14px 26px rgba(230, 74, 20, 0.36);
        }

        .create-button:disabled {
          box-shadow: none;
        }

        .create-button {
          width: 100%;
          margin-top: 22px;
          padding: 15px 18px;
          font-size: 15px;
        }

        .progress-section {
          margin-top: 22px;
          padding: 16px;
          border: 1px solid var(--brand-line);
          border-radius: 12px;
          background: var(--brand-soft);
        }

        .progress-heading {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 10px;
          font-size: 13px;
        }

        .progress-status {
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .progress-track {
          height: 10px;
          overflow: hidden;
          border-radius: 20px;
          background: #ffe0d2;
        }

        .progress-fill {
          height: 100%;
          border-radius: inherit;
          background: linear-gradient(90deg, var(--brand), var(--brand-dark));
          transition: width 0.2s ease;
        }

        .progress-footer {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-top: 12px;
        }

        .progress-footer small {
          color: var(--muted);
          font-size: 12px;
        }

        .notice-message,
        .error-message {
          margin-top: 16px;
          padding: 12px 14px;
          border-radius: 10px;
          font-size: 13px;
          line-height: 1.5;
        }

        .notice-message {
          background: var(--brand-soft);
          color: #9a3412;
        }

        .error-message {
          background: #fff1f0;
          color: #b42318;
        }

        /* Result */
        .result-panel {
          margin-top: 20px;
          padding: 18px;
          border: 1px solid #cce8d3;
          border-radius: 14px;
          background: #f6fbf7;
        }

        .result-top {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .result-icon {
          width: 38px;
          height: 38px;
          display: grid;
          place-items: center;
          flex-shrink: 0;
          border-radius: 50%;
          background: #dff3e3;
          color: #26733a;
        }

        .result-info {
          min-width: 0;
          flex: 1;
          display: flex;
          flex-direction: column;
          gap: 3px;
        }

        .result-info strong {
          font-size: 14px;
        }

        .result-info span {
          overflow: hidden;
          color: #5f6f64;
          font-size: 12px;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .download-button {
          padding: 12px 18px;
          white-space: nowrap;
          font-size: 14px;
        }

        .stats {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 10px;
          margin-top: 16px;
        }

        .stats div {
          display: flex;
          flex-direction: column;
          gap: 2px;
          padding: 10px 12px;
          border: 1px solid #dcefe0;
          border-radius: 10px;
          background: #fff;
        }

        .stats strong {
          font-size: 15px;
        }

        .stats span {
          color: #6b7a70;
          font-size: 11px;
        }

        .result-actions {
          display: flex;
          justify-content: flex-end;
          margin-top: 14px;
        }

        /* Privacy */
        .privacy-notice {
          display: flex;
          gap: 14px;
          margin-top: 18px;
          padding: 18px;
          border: 1px solid var(--line);
          border-radius: 14px;
          background: var(--surface-alt);
        }

        .lock {
          width: 38px;
          height: 38px;
          flex-shrink: 0;
          display: grid;
          place-items: center;
          border-radius: 10px;
          background: var(--brand-soft);
          color: var(--brand-dark);
        }

        .privacy-notice strong {
          font-size: 14px;
        }

        .privacy-notice p {
          margin: 6px 0 0;
          max-width: 70ch;
          color: #666;
          font-size: 13px;
          line-height: 1.7;
        }

        @media (max-width: 720px) {
          .zip-card {
            padding: 18px;
          }

          .zip-header {
            flex-wrap: wrap;
          }

          .grid-2 {
            grid-template-columns: 1fr;
          }

          .preset-grid {
            grid-template-columns: repeat(2, 1fr);
          }

          .stats {
            grid-template-columns: repeat(2, 1fr);
          }

          .limits {
            grid-template-columns: 1fr auto;
          }

          .search-input {
            width: 100%;
            flex: 1 1 100%;
          }

          .result-top {
            flex-wrap: wrap;
          }

          .result-info {
            flex-basis: calc(100% - 60px);
          }

          .download-button {
            width: 100%;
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