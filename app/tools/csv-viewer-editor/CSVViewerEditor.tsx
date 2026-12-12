"use client";

import React, {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import Papa from "papaparse";

/* ------------------------------------------------------------------ types */
type Row = string[];
type Doc = { headers: string[]; rows: Row[] };
type SortState = { column: number; direction: "asc" | "desc" } | null;
type ToastKind = "success" | "error" | "info";
type Toast = { id: number; kind: ToastKind; message: string };
type ToolTab = "replace" | "export" | "clean";

/* -------------------------------------------------------------- constants */
const MAX_FILE_SIZE = 25 * 1024 * 1024;
const MAX_ROWS = 100000;
const MAX_COLUMNS = 100;
const HISTORY_LIMIT = 60;
const PAGE_SIZES = [25, 50, 100, 250];

/* ------------------------------------------------------------------ icons */
const ICONS: Record<string, React.ReactNode> = {
  upload: (
    <>
      <path d="M12 16V4" />
      <path d="M7.5 8.5 12 4l4.5 4.5" />
      <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
    </>
  ),
  download: (
    <>
      <path d="M12 4v12" />
      <path d="M7.5 11.5 12 16l4.5-4.5" />
      <path d="M4 18v1a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m16.5 16.5 4 4" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6 6 18" />,
  plus: <path d="M12 5v14M5 12h14" />,
  undo: (
    <>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h9a6 6 0 0 1 0 12h-3" />
    </>
  ),
  redo: (
    <>
      <path d="m15 14 5-5-5-5" />
      <path d="M20 9h-9a6 6 0 0 0 0 12h3" />
    </>
  ),
  sort: (
    <>
      <path d="M7 4v16" />
      <path d="m4 7 3-3 3 3" />
      <path d="M17 20V4" />
      <path d="m14 17 3 3 3-3" />
    </>
  ),
  arrowUp: (
    <>
      <path d="M12 19V5" />
      <path d="m6 11 6-6 6 6" />
    </>
  ),
  arrowDown: (
    <>
      <path d="M12 5v14" />
      <path d="m6 13 6 6 6-6" />
    </>
  ),
  chevronDown: <path d="m6 9 6 6 6-6" />,
  chevronLeft: <path d="m15 18-6-6 6-6" />,
  chevronRight: <path d="m9 6 6 6-6 6" />,
  chevronsLeft: (
    <>
      <path d="m11 17-5-5 5-5" />
      <path d="m18 17-5-5 5-5" />
    </>
  ),
  chevronsRight: (
    <>
      <path d="m13 7 5 5-5 5" />
      <path d="m6 7 5 5-5 5" />
    </>
  ),
  trash: (
    <>
      <path d="M4 7h16" />
      <path d="M9 7V4h6v3" />
      <path d="m6 7 1 13h10l1-13" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V6a2 2 0 0 1 2-2h9" />
    </>
  ),
  more: <path d="M12 6h.01M12 12h.01M12 18h.01" strokeWidth={2.6} />,
  table: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M4 10h16M4 15h16M10 4v16" />
    </>
  ),
  keyboard: (
    <>
      <rect x="3" y="7" width="18" height="10" rx="2" />
      <path d="M7 11h.01M11 11h.01M15 11h.01M8 14h8" />
    </>
  ),
  check: <path d="m4 12 5 5L20 6" />,
  replace: (
    <>
      <path d="M4 7h11" />
      <path d="m12 4 3 3-3 3" />
      <path d="M20 17H9" />
      <path d="m12 14-3 3 3 3" />
    </>
  ),
  sparkles: (
    <path d="M12 4l1.8 4.2L18 10l-4.2 1.8L12 16l-1.8-4.2L6 10l4.2-1.8L12 4Z" />
  ),
  alert: (
    <>
      <path d="M12 8v5M12 16h.01" />
      <path d="M10.3 4 2.6 18a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 4a2 2 0 0 0-3.4 0Z" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
  duplicate: (
    <>
      <rect x="8" y="8" width="11" height="11" rx="2" />
      <path d="M5 16V6a2 2 0 0 1 2-2h9" />
    </>
  ),
  wand: (
    <>
      <path d="m5 19 9-9" />
      <path d="M14 5l1 2 2 1-2 1-1 2-1-2-2-1 2-1Z" />
      <path d="m19 13 .7 1.4 1.4.7-1.4.7-.7 1.4-.7-1.4-1.4-.7 1.4-.7Z" />
    </>
  ),
  arrowLeft: (
    <>
      <path d="M19 12H5" />
      <path d="m11 6-6 6 6 6" />
    </>
  ),
  arrowRight: (
    <>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </>
  ),
  fileText: (
    <>
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z" />
      <path d="M14 3v5h5M9 13h6M9 17h4" />
    </>
  ),
  sliders: (
    <>
      <path d="M4 8h5M13 8h7M4 16h9M17 16h3" />
      <circle cx="11" cy="8" r="2" />
      <circle cx="15" cy="16" r="2" />
    </>
  ),
  broom: (
    <>
      <path d="m13 11 6 6" />
      <path d="M4 20l7-7 3 3-7 7H4Z" />
      <path d="m11 13 3-3 4 4-3 3" />
    </>
  ),
};

function Icon({ name, size = 16 }: { name: string; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {ICONS[name] ?? ICONS.info}
    </svg>
  );
}

/* ---------------------------------------------------------------- helpers */
function compareValues(a: string, b: string) {
  const an = (a ?? "").trim();
  const bn = (b ?? "").trim();
  if (an === "" && bn !== "") return 1;
  if (bn === "" && an !== "") return -1;
  const na = Number(an);
  const nb = Number(bn);
  if (an !== "" && bn !== "" && !Number.isNaN(na) && !Number.isNaN(nb)) {
    return na - nb;
  }
  return an.localeCompare(bn, undefined, { numeric: true, sensitivity: "base" });
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function tsvEscape(value: string) {
  if (/[\t\n\r"]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

/* ======================================================================== */
/*                                COMPONENT                                 */
/* ======================================================================== */
export default function CSVProEditor() {
  const [mounted, setMounted] = useState(false);

  /* ------------------------------------------------------------ documents */
  const [doc, setDoc] = useState<Doc>({ headers: [], rows: [] });
  const docRef = useRef<Doc>(doc);
  const [past, setPast] = useState<Doc[]>([]);
  const [future, setFuture] = useState<Doc[]>([]);
  const editSnapshot = useRef<Doc | null>(null);

  /* ---------------------------------------------------------------- meta */
  const [fileName, setFileName] = useState("");
  const [delimiter, setDelimiter] = useState(",");
  const [hasHeaderRow, setHasHeaderRow] = useState(true);
  const [hasChanges, setHasChanges] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [dragging, setDragging] = useState(false);

  /* --------------------------------------------------------------- table */
  const [search, setSearch] = useState("");
  const [searchColumn, setSearchColumn] = useState<number | "all">("all");
  const deferredSearch = useDeferredValue(search);
  const [sort, setSort] = useState<SortState>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [pageInput, setPageInput] = useState("1");
  const [selected, setSelected] = useState<Set<number>>(() => new Set());

  /* ------------------------------------------------------------------ ui */
  const [showTools, setShowTools] = useState(false);
  const [toolTab, setToolTab] = useState<ToolTab>("replace");
  const [showExport, setShowExport] = useState(false);
  const [columnMenu, setColumnMenu] = useState<{
    index: number;
    x: number;
    y: number;
  } | null>(null);
  const [insightsColumn, setInsightsColumn] = useState<number | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);

  /* ------------------------------------------------------- find & replace */
  const [findText, setFindText] = useState("");
  const [replaceText, setReplaceText] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [wholeCell, setWholeCell] = useState(false);
  const [replaceColumn, setReplaceColumn] = useState<number | "all">("all");

  /* ------------------------------------------------------------- exports */
  const [exportDelimiter, setExportDelimiter] = useState(",");
  const [quoteAll, setQuoteAll] = useState(false);
  const [includeHeader, setIncludeHeader] = useState(true);
  const [includeBom, setIncludeBom] = useState(true);
  const [exportSelectionOnly, setExportSelectionOnly] = useState(false);

  /* -------------------------------------------------------------- toasts */
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastSeq = useRef(0);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const headers = doc.headers;
  const rows = doc.rows;

  useEffect(() => {
    setMounted(true);
  }, []);

  /* --------------------------------------------------------------- toast */
  const pushToast = useCallback((message: string, kind: ToastKind = "success") => {
    const id = ++toastSeq.current;
    setToasts((current) => [...current.slice(-3), { id, kind, message }]);
    window.setTimeout(() => {
      setToasts((current) => current.filter((item) => item.id !== id));
    }, 4200);
  }, []);

  /* ------------------------------------------------------ history engine */
  const commit = useCallback((updater: (prev: Doc) => Doc) => {
    const prev = docRef.current;
    const next = updater(prev);
    if (!next || next === prev) return;
    setPast((p) => [...p.slice(-(HISTORY_LIMIT - 1)), prev]);
    setFuture([]);
    docRef.current = next;
    setDoc(next);
    setHasChanges(true);
  }, []);

  const setLive = useCallback((updater: (prev: Doc) => Doc) => {
    const prev = docRef.current;
    const next = updater(prev);
    if (!next || next === prev) return;
    docRef.current = next;
    setDoc(next);
    setHasChanges(true);
  }, []);

  const beginEdit = useCallback(() => {
    if (!editSnapshot.current) editSnapshot.current = docRef.current;
  }, []);

  const endEdit = useCallback(() => {
    const start = editSnapshot.current;
    editSnapshot.current = null;
    if (start && start !== docRef.current) {
      setPast((p) => [...p.slice(-(HISTORY_LIMIT - 1)), start]);
      setFuture([]);
    }
  }, []);

  const undo = useCallback(() => {
    setPast((p) => {
      if (!p.length) return p;
      const previous = p[p.length - 1];
      setFuture((f) => [docRef.current, ...f].slice(0, HISTORY_LIMIT));
      docRef.current = previous;
      setDoc(previous);
      setHasChanges(true);
      return p.slice(0, -1);
    });
  }, []);

  const redo = useCallback(() => {
    setFuture((f) => {
      if (!f.length) return f;
      const next = f[0];
      setPast((p) => [...p.slice(-(HISTORY_LIMIT - 1)), docRef.current]);
      docRef.current = next;
      setDoc(next);
      setHasChanges(true);
      return f.slice(1);
    });
  }, []);

  /* ------------------------------------------------------------ derived */
  const activeSearchColumn =
    typeof searchColumn === "number" && searchColumn < headers.length
      ? searchColumn
      : "all";

  const activeReplaceColumn =
    typeof replaceColumn === "number" && replaceColumn < headers.length
      ? replaceColumn
      : "all";

  const activeInsights =
    insightsColumn != null && insightsColumn < headers.length
      ? insightsColumn
      : null;

  const query = deferredSearch.trim().toLowerCase();

  const viewRows = useMemo(() => {
    const items: { row: Row; i: number }[] = new Array(rows.length);
    for (let i = 0; i < rows.length; i += 1) items[i] = { row: rows[i], i };

    let result = items;

    if (query) {
      result = items.filter(({ row }) => {
        if (activeSearchColumn === "all") {
          for (let c = 0; c < row.length; c += 1) {
            if ((row[c] ?? "").toLowerCase().includes(query)) return true;
          }
          return false;
        }
        return (row[activeSearchColumn] ?? "").toLowerCase().includes(query);
      });
    }

    if (sort) {
      const { column, direction } = sort;
      const factor = direction === "asc" ? 1 : -1;
      result = [...result].sort(
        (a, b) => factor * compareValues(a.row[column] ?? "", b.row[column] ?? "")
      );
    }

    return result;
  }, [rows, query, activeSearchColumn, sort]);

  const totalPages = Math.max(1, Math.ceil(viewRows.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const pageStart = (safePage - 1) * pageSize;
  const visibleRows = viewRows.slice(pageStart, pageStart + pageSize);
  const startRow = viewRows.length ? pageStart + 1 : 0;
  const endRow = Math.min(pageStart + pageSize, viewRows.length);

  const allPageSelected =
    visibleRows.length > 0 && visibleRows.every((item) => selected.has(item.i));

  useEffect(() => {
    setPageInput(String(safePage));
  }, [safePage]);

  /* ----------------------------------------------------------- scroll lock */
  useEffect(() => {
    if (insightsColumn !== null || showShortcuts) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [insightsColumn, showShortcuts]);

  /* --------------------------------------------------------- file loader */
  const resetAfterLoad = useCallback((next: Doc) => {
    docRef.current = next;
    setDoc(next);
    setPast([]);
    setFuture([]);
    setSelected(new Set());
    setSearch("");
    setSearchColumn("all");
    setSort(null);
    setPage(1);
    setHasChanges(false);
  }, []);

  const loadFile = useCallback(
    (file?: File | null) => {
      if (!file) return;
      const name = file.name.toLowerCase();

      if (!/\.(csv|tsv|txt)$/.test(name)) {
        pushToast("Please choose a .csv, .tsv or .txt file.", "error");
        return;
      }
      if (file.size > MAX_FILE_SIZE) {
        pushToast("That file is larger than 25 MB.", "error");
        return;
      }

      setIsLoading(true);

      Papa.parse<string[]>(file, {
        header: false,
        skipEmptyLines: "greedy",
        dynamicTyping: false,
        complete: (result) => {
          try {
            const raw = (result.data as unknown as string[][]).filter((r) =>
              Array.isArray(r)
            );

            if (!raw.length || !raw[0] || !raw[0].length) {
              throw new Error("This file appears to be empty.");
            }
            if (raw.length > MAX_ROWS + 1) {
              throw new Error(
                `This file has more than ${MAX_ROWS.toLocaleString()} rows. Please use a smaller file.`
              );
            }

            let columnCount = 0;
            for (let i = 0; i < raw.length; i += 1) {
              if (raw[i].length > columnCount) columnCount = raw[i].length;
            }
            if (columnCount > MAX_COLUMNS) {
              throw new Error(`This file has more than ${MAX_COLUMNS} columns.`);
            }

            const nextHeaders = Array.from(
              { length: columnCount },
              (_, index) => (raw[0][index] ?? "").trim() || `Column ${index + 1}`
            );

            const nextRows = raw.slice(1).map((row) =>
              Array.from({ length: columnCount }, (_, index) => row[index] ?? "")
            );

            resetAfterLoad({ headers: nextHeaders, rows: nextRows });
            setFileName(file.name);
            setDelimiter(result.meta?.delimiter || ",");
            setHasHeaderRow(true);
            pushToast(
              `Loaded ${nextRows.length.toLocaleString()} rows × ${columnCount} columns.`
            );
          } catch (err) {
            pushToast(
              err instanceof Error ? err.message : "Could not read this file.",
              "error"
            );
          } finally {
            setIsLoading(false);
          }
        },
        error: (parseError) => {
          pushToast(parseError.message || "Could not read this file.", "error");
          setIsLoading(false);
        },
      });
    },
    [pushToast, resetAfterLoad]
  );

  const closeFile = useCallback(() => {
    if (
      hasChanges &&
      !window.confirm("You have unsaved changes. Close this file anyway?")
    ) {
      return;
    }
    resetAfterLoad({ headers: [], rows: [] });
    setFileName("");
    setShowTools(false);
    setShowExport(false);
    setColumnMenu(null);
    setInsightsColumn(null);
    setFindText("");
    setReplaceText("");
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, [hasChanges, resetAfterLoad]);

  /* ----------------------------------------------------------- mutations */
  const updateCell = useCallback(
    (rowIndex: number, columnIndex: number, value: string) => {
      setLive((prev) => {
        const row = prev.rows[rowIndex];
        if (!row || row[columnIndex] === value) return prev;
        const nextRows = prev.rows.slice();
        const nextRow = row.slice();
        nextRow[columnIndex] = value;
        nextRows[rowIndex] = nextRow;
        return { ...prev, rows: nextRows };
      });
    },
    [setLive]
  );

  const updateHeader = useCallback(
    (columnIndex: number, value: string) => {
      setLive((prev) => {
        if (prev.headers[columnIndex] === value) return prev;
        const nextHeaders = prev.headers.slice();
        nextHeaders[columnIndex] = value;
        return { ...prev, headers: nextHeaders };
      });
    },
    [setLive]
  );

  const addRow = useCallback(() => {
    if (rows.length >= MAX_ROWS) {
      pushToast(`Maximum of ${MAX_ROWS.toLocaleString()} rows reached.`, "error");
      return;
    }
    commit((prev) => ({
      ...prev,
      rows: [...prev.rows, new Array(prev.headers.length).fill("")],
    }));
    setSearch("");
    setPage(Math.ceil((rows.length + 1) / pageSize));
    pushToast("Row added.");
  }, [commit, pageSize, pushToast, rows.length]);

  const duplicateRow = useCallback(
    (index: number) => {
      if (rows.length >= MAX_ROWS) {
        pushToast(`Maximum of ${MAX_ROWS.toLocaleString()} rows reached.`, "error");
        return;
      }
      commit((prev) => {
        const nextRows = prev.rows.slice();
        nextRows.splice(index + 1, 0, [...prev.rows[index]]);
        return { ...prev, rows: nextRows };
      });
      pushToast("Row duplicated.");
    },
    [commit, pushToast, rows.length]
  );

  const deleteRow = useCallback(
    (index: number) => {
      commit((prev) => ({
        ...prev,
        rows: prev.rows.filter((_, i) => i !== index),
      }));
      setSelected((prev) => {
        if (!prev.size) return prev;
        const next = new Set<number>();
        prev.forEach((i) => {
          if (i < index) next.add(i);
          else if (i > index) next.add(i - 1);
        });
        return next;
      });
      pushToast("Row deleted.");
    },
    [commit, pushToast]
  );

  const addColumn = useCallback(() => {
    if (headers.length >= MAX_COLUMNS) {
      pushToast(`Maximum of ${MAX_COLUMNS} columns reached.`, "error");
      return;
    }
    commit((prev) => ({
      headers: [...prev.headers, `Column ${prev.headers.length + 1}`],
      rows: prev.rows.map((row) => [...row, ""]),
    }));
    pushToast("Column added.");
  }, [commit, headers.length, pushToast]);

  const insertColumnAt = useCallback(
    (at: number, copyFrom?: number) => {
      if (headers.length >= MAX_COLUMNS) {
        pushToast(`Maximum of ${MAX_COLUMNS} columns reached.`, "error");
        return;
      }
      commit((prev) => {
        const nextHeaders = prev.headers.slice();
        const label =
          copyFrom != null
            ? `${prev.headers[copyFrom] ?? "Column"} copy`
            : `Column ${prev.headers.length + 1}`;
        nextHeaders.splice(at, 0, label);
        const nextRows = prev.rows.map((row) => {
          const copy = row.slice();
          copy.splice(at, 0, copyFrom != null ? row[copyFrom] ?? "" : "");
          return copy;
        });
        return { headers: nextHeaders, rows: nextRows };
      });
      pushToast(copyFrom != null ? "Column duplicated." : "Column inserted.");
    },
    [commit, headers.length, pushToast]
  );

  const deleteColumn = useCallback(
    (index: number) => {
      if (headers.length <= 1) {
        pushToast("A table needs at least one column.", "error");
        return;
      }
      commit((prev) => ({
        headers: prev.headers.filter((_, i) => i !== index),
        rows: prev.rows.map((row) => row.filter((_, i) => i !== index)),
      }));
      setSort((prev) => (prev && prev.column === index ? null : prev));
      pushToast("Column deleted.");
    },
    [commit, headers.length, pushToast]
  );

  const moveColumn = useCallback(
    (index: number, delta: number) => {
      const target = index + delta;
      if (target < 0 || target >= headers.length) return;
      commit((prev) => {
        const nextHeaders = prev.headers.slice();
        const [movedHeader] = nextHeaders.splice(index, 1);
        nextHeaders.splice(target, 0, movedHeader);
        const nextRows = prev.rows.map((row) => {
          const copy = row.slice();
          const [moved] = copy.splice(index, 1);
          copy.splice(target, 0, moved);
          return copy;
        });
        return { headers: nextHeaders, rows: nextRows };
      });
      setSort(null);
    },
    [commit, headers.length]
  );

  const clearColumn = useCallback(
    (index: number) => {
      commit((prev) => ({
        ...prev,
        rows: prev.rows.map((row) => {
          const copy = row.slice();
          copy[index] = "";
          return copy;
        }),
      }));
      pushToast("Column values cleared.");
    },
    [commit, pushToast]
  );

  /* ---------------------------------------------------------- selection */
  const toggleSelect = useCallback((index: number) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  }, []);

  const toggleSelectAllOnPage = useCallback(() => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (visibleRows.every((item) => next.has(item.i))) {
        visibleRows.forEach((item) => next.delete(item.i));
      } else {
        visibleRows.forEach((item) => next.add(item.i));
      }
      return next;
    });
  }, [visibleRows]);

  const deleteSelected = useCallback(() => {
    if (!selected.size) return;
    const count = selected.size;
    commit((prev) => ({
      ...prev,
      rows: prev.rows.filter((_, i) => !selected.has(i)),
    }));
    setSelected(new Set());
    pushToast(`Deleted ${count.toLocaleString()} row(s).`);
  }, [commit, pushToast, selected]);

  const duplicateSelected = useCallback(() => {
    if (!selected.size) return;
    commit((prev) => {
      const out: Row[] = [];
      prev.rows.forEach((row, i) => {
        out.push(row);
        if (selected.has(i)) out.push([...row]);
      });
      return { ...prev, rows: out };
    });
    setSelected(new Set());
    pushToast("Duplicated selected rows.");
  }, [commit, pushToast, selected]);

  const clearSelectedCells = useCallback(() => {
    if (!selected.size) return;
    commit((prev) => ({
      ...prev,
      rows: prev.rows.map((row, i) =>
        selected.has(i) ? row.map(() => "") : row
      ),
    }));
    pushToast("Cleared cells in selected rows.");
  }, [commit, pushToast, selected]);

  const copySelectedTsv = useCallback(async () => {
    if (!selected.size) return;
    const lines: string[] = [];
    lines.push(headers.map(tsvEscape).join("\t"));
    rows.forEach((row, i) => {
      if (selected.has(i)) lines.push(row.map(tsvEscape).join("\t"));
    });
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      pushToast("Copied selected rows as TSV.");
    } catch {
      pushToast("Clipboard is not available in this browser.", "error");
    }
  }, [headers, pushToast, rows, selected]);

  /* -------------------------------------------------------------- sort */
  const toggleSort = useCallback((column: number) => {
    setSort((prev) => {
      if (!prev || prev.column !== column) return { column, direction: "asc" };
      if (prev.direction === "asc") return { column, direction: "desc" };
      return null;
    });
    setPage(1);
  }, []);

  /* --------------------------------------------------- find & replace */
  const findMatches = useMemo(() => {
    if (!showTools || toolTab !== "replace" || !findText) return 0;
    const needle = matchCase ? findText : findText.toLowerCase();
    let count = 0;
    for (let r = 0; r < rows.length; r += 1) {
      const row = rows[r];
      const limit = activeReplaceColumn === "all" ? row.length : 1;
      for (let c = 0; c < limit; c += 1) {
        const index = activeReplaceColumn === "all" ? c : activeReplaceColumn;
        const cell = row[index] ?? "";
        const haystack = matchCase ? cell : cell.toLowerCase();
        if (wholeCell ? haystack === needle : haystack.includes(needle)) count += 1;
      }
    }
    return count;
  }, [activeReplaceColumn, findText, matchCase, rows, showTools, toolTab, wholeCell]);

  const replaceAll = useCallback(() => {
    if (!findText) {
      pushToast("Enter something to find first.", "error");
      return;
    }
    const needle = matchCase ? findText : findText.toLowerCase();
    let replacements = 0;

    const nextRows = rows.map((row) =>
      row.map((cell, index) => {
        if (activeReplaceColumn !== "all" && index !== activeReplaceColumn) {
          return cell;
        }
        if (!cell) return cell;
        if (wholeCell) {
          const haystack = matchCase ? cell : cell.toLowerCase();
          if (haystack === needle) {
            replacements += 1;
            return replaceText;
          }
          return cell;
        }
        const flags = matchCase ? "g" : "gi";
        const regex = new RegExp(escapeRegExp(findText), flags);
        const found = cell.match(regex);
        if (!found) return cell;
        replacements += found.length;
        return cell.replace(regex, () => replaceText);
      })
    );

    if (!replacements) {
      pushToast("No matches found.", "info");
      return;
    }

    commit((prev) => ({ ...prev, rows: nextRows }));
    pushToast(`Replaced ${replacements.toLocaleString()} occurrence(s).`);
  }, [
    activeReplaceColumn,
    commit,
    findText,
    matchCase,
    pushToast,
    replaceText,
    rows,
    wholeCell,
  ]);

  /* ------------------------------------------------------- data cleaning */
  const trimAll = useCallback(() => {
    commit((prev) => ({
      headers: prev.headers.map((header) => header.trim()),
      rows: prev.rows.map((row) => row.map((cell) => cell.trim())),
    }));
    pushToast("Trimmed whitespace in every cell.");
  }, [commit, pushToast]);

  const removeEmptyRows = useCallback(() => {
    const prev = docRef.current;
    const nextRows = prev.rows.filter((row) =>
      row.some((cell) => cell.trim() !== "")
    );
    const removed = prev.rows.length - nextRows.length;
    if (!removed) {
      pushToast("No empty rows found.", "info");
      return;
    }
    commit(() => ({ ...prev, rows: nextRows }));
    pushToast(`Removed ${removed.toLocaleString()} empty row(s).`);
  }, [commit, pushToast]);

  const removeDuplicateRows = useCallback(() => {
    const prev = docRef.current;
    const seen = new Set<string>();
    const nextRows: Row[] = [];
    for (const row of prev.rows) {
      const key = row.join("\u0001");
      if (!seen.has(key)) {
        seen.add(key);
        nextRows.push(row);
      }
    }
    const removed = prev.rows.length - nextRows.length;
    if (!removed) {
      pushToast("No duplicate rows found.", "info");
      return;
    }
    commit(() => ({ ...prev, rows: nextRows }));
    pushToast(`Removed ${removed.toLocaleString()} duplicate row(s).`);
  }, [commit, pushToast]);

  const toggleHeaderRow = useCallback(() => {
    commit((prev) => {
      if (!prev.headers.length) return prev;
      if (hasHeaderRow) {
        return {
          headers: prev.headers.map((_, i) => `Column ${i + 1}`),
          rows: [prev.headers, ...prev.rows],
        };
      }
      const [first, ...rest] = prev.rows;
      if (!first) return prev;
      return {
        headers: first.map((cell, i) => cell.trim() || `Column ${i + 1}`),
        rows: rest,
      };
    });
    setHasHeaderRow((value) => !value);
    pushToast(hasHeaderRow ? "First row is now data." : "First row is now the header.");
  }, [commit, hasHeaderRow, pushToast]);

  /* ------------------------------------------------------------ exports */
  const buildCsv = useCallback(() => {
    const sourceRows = exportSelectionOnly
      ? rows.filter((_, i) => selected.has(i))
      : rows;

    const config: Papa.UnparseConfig = {
      newline: "\r\n",
      delimiter: exportDelimiter,
      quotes: quoteAll,
    };

    if (includeHeader) {
      return Papa.unparse(
        {
          fields: headers.map((header, i) => header.trim() || `Column ${i + 1}`),
          data: sourceRows,
        },
        config
      );
    }
    return Papa.unparse(sourceRows, config);
  }, [
    exportDelimiter,
    exportSelectionOnly,
    headers,
    includeHeader,
    quoteAll,
    rows,
    selected,
  ]);

  const download = useCallback(
    (content: string, extension: string, mime: string) => {
      const prefix = extension === "csv" && includeBom ? "\uFEFF" : "";
      const blob = new Blob([prefix, content], { type: mime });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const base = fileName.replace(/\.[^.]+$/, "") || "edited-data";
      link.href = url;
      link.download = `${base}-edited.${extension}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setHasChanges(false);
    },
    [fileName, includeBom]
  );

  const downloadCsv = useCallback(() => {
    if (!headers.length) return;
    if (exportSelectionOnly && !selected.size) {
      pushToast("No rows selected to export.", "error");
      return;
    }
    download(buildCsv(), "csv", "text/csv;charset=utf-8;");
    setShowExport(false);
    pushToast("CSV file downloaded.");
  }, [buildCsv, download, exportSelectionOnly, headers.length, pushToast, selected.size]);

  const downloadJson = useCallback(() => {
    if (!headers.length) return;
    const source = exportSelectionOnly
      ? rows.filter((_, i) => selected.has(i))
      : rows;
    const objects = source.map((row) => {
      const record: Record<string, string> = {};
      headers.forEach((header, index) => {
        const key = header.trim() || `Column ${index + 1}`;
        record[key] = row[index] ?? "";
      });
      return record;
    });
    download(JSON.stringify(objects, null, 2), "json", "application/json;charset=utf-8;");
    setShowExport(false);
    pushToast("JSON file downloaded.");
  }, [download, exportSelectionOnly, headers, pushToast, rows, selected]);

  const copyAllTsv = useCallback(async () => {
    if (!headers.length) return;
    const lines = [headers.map(tsvEscape).join("\t")];
    rows.forEach((row) => lines.push(row.map(tsvEscape).join("\t")));
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      pushToast("Copied the whole table as TSV.");
    } catch {
      pushToast("Clipboard is not available in this browser.", "error");
    }
    setShowExport(false);
  }, [headers, pushToast, rows]);

  /* -------------------------------------------------------- column menu */
  const openColumnMenu = useCallback(
    (event: React.MouseEvent<HTMLButtonElement>, index: number) => {
      event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect();
      setShowExport(false);
      setColumnMenu({
        index,
        x: Math.max(10, Math.min(rect.left - 150, window.innerWidth - 250)),
        y: Math.min(rect.bottom + 6, window.innerHeight - 320),
      });
    },
    []
  );

  useEffect(() => {
    if (!showExport && !columnMenu) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest(".csvpro-colmenu") || target.closest(".csvpro-exportmenu")) {
        return;
      }
      if (target.closest(".csvpro-thbtn") || target.closest(".csvpro-exportbtn")) return;
      setShowExport(false);
      setColumnMenu(null);
    };
    const closeAll = () => {
      setShowExport(false);
      setColumnMenu(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("scroll", closeAll, true);
    window.addEventListener("resize", closeAll);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("scroll", closeAll, true);
      window.removeEventListener("resize", closeAll);
    };
  }, [showExport, columnMenu]);

  /* -------------------------------------------------- keyboard shortcuts */
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inField =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      const mod = event.ctrlKey || event.metaKey;
      if (!mod) {
        if (event.key === "Escape") {
          setColumnMenu(null);
          setShowExport(false);
          setInsightsColumn(null);
          setShowShortcuts(false);
        }
        return;
      }
      const key = event.key.toLowerCase();
      if (key === "s") {
        event.preventDefault();
        if (headers.length) downloadCsv();
      } else if (key === "z" && !inField) {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (key === "y" && !inField) {
        event.preventDefault();
        redo();
      } else if (key === "f") {
        event.preventDefault();
        const box = rootRef.current?.querySelector<HTMLInputElement>(
          ".csvpro-searchwrap input"
        );
        box?.focus();
        box?.select();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [downloadCsv, headers.length, redo, undo]);

  /* --------------------------------------------------------- beforeunload */
  useEffect(() => {
    if (!hasChanges) return;
    const handler = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [hasChanges]);

  /* ------------------------------------------------------------- focus */
  const focusCell = useCallback((rowIndex: number, columnIndex: number) => {
    window.setTimeout(() => {
      const el = rootRef.current?.querySelector<HTMLInputElement>(
        `.csvpro-cell[data-cell="${rowIndex}-${columnIndex}"]`
      );
      if (el) {
        el.focus();
        el.select();
      }
    }, 0);
  }, []);

  const handleCellKeyDown = useCallback(
    (
      event: React.KeyboardEvent<HTMLInputElement>,
      rowIndex: number,
      columnIndex: number,
      position: number
    ) => {
      const input = event.currentTarget;
      const atStart =
        input.selectionStart === 0 && input.selectionEnd === 0;
      const atEnd =
        input.selectionStart === input.value.length &&
        input.selectionEnd === input.value.length;

      const goTo = (nextPosition: number, column: number) => {
        const target = viewRows[nextPosition];
        if (!target) return;
        const targetPage = Math.floor(nextPosition / pageSize) + 1;
        if (targetPage !== safePage) setPage(targetPage);
        focusCell(target.i, column);
      };

      if (event.key === "Enter") {
        event.preventDefault();
        goTo(position + (event.shiftKey ? -1 : 1), columnIndex);
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        goTo(position + 1, columnIndex);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        goTo(position - 1, columnIndex);
      } else if (event.key === "ArrowRight" && atEnd) {
        if (columnIndex < headers.length - 1) {
          event.preventDefault();
          focusCell(rowIndex, columnIndex + 1);
        }
      } else if (event.key === "ArrowLeft" && atStart) {
        if (columnIndex > 0) {
          event.preventDefault();
          focusCell(rowIndex, columnIndex - 1);
        }
      } else if (event.key === "Escape") {
        input.blur();
      }
    },
    [focusCell, headers.length, pageSize, safePage, viewRows]
  );

  /* ----------------------------------------------------------- insights */
  const insights = useMemo(() => {
    if (activeInsights == null) return null;
    const values = rows.map((row) => row[activeInsights] ?? "");
    let empty = 0;
    let numeric = 0;
    let sum = 0;
    let min = Infinity;
    let max = -Infinity;
    const frequency = new Map<string, number>();

    for (const value of values) {
      const trimmed = value.trim();
      if (!trimmed) {
        empty += 1;
        continue;
      }
      frequency.set(trimmed, (frequency.get(trimmed) ?? 0) + 1);
      const num = Number(trimmed);
      if (!Number.isNaN(num)) {
        numeric += 1;
        sum += num;
        if (num < min) min = num;
        if (num > max) max = num;
      }
    }

    const filled = values.length - empty;
    const top = [...frequency.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    let type = "Empty";
    if (filled > 0) {
      if (numeric === filled) type = "Number";
      else if (numeric === 0) type = "Text";
      else type = "Mixed";
    }

    return {
      total: values.length,
      filled,
      empty,
      unique: frequency.size,
      numeric,
      type,
      min: numeric ? min : null,
      max: numeric ? max : null,
      avg: numeric ? sum / numeric : null,
      sum: numeric ? sum : null,
      top,
    };
  }, [activeInsights, rows]);

  /* ------------------------------------------------------------- render */
  return (
    <div className="csvpro" ref={rootRef}>
      <style>{CSS}</style>

      {/* --------------------------------------------------------- topbar */}
      <div className="csvpro-topbar">
        <div className="csvpro-brand">
          <span className="csvpro-logo">
            <Icon name="table" size={19} />
          </span>
          <div className="csvpro-brandtext">
            <strong>CSV Studio</strong>
            <small>Professional viewer &amp; editor</small>
          </div>
        </div>

        <div className="csvpro-topbar-actions">
          {fileName ? (
            <>
              <div className="csvpro-filechip" title={fileName}>
                <span className="csvpro-fileext">CSV</span>
                <span className="csvpro-filename">{fileName}</span>
                {hasChanges && (
                  <span className="csvpro-dot" title="Unsaved changes" />
                )}
              </div>
              <button
                type="button"
                className="csvpro-iconbtn"
                onClick={undo}
                disabled={!past.length}
                title="Undo (Ctrl+Z)"
                aria-label="Undo"
              >
                <Icon name="undo" />
              </button>
              <button
                type="button"
                className="csvpro-iconbtn"
                onClick={redo}
                disabled={!future.length}
                title="Redo (Ctrl+Y)"
                aria-label="Redo"
              >
                <Icon name="redo" />
              </button>
              <button
                type="button"
                className="csvpro-iconbtn"
                onClick={() => setShowShortcuts(true)}
                title="Keyboard shortcuts"
                aria-label="Keyboard shortcuts"
              >
                <Icon name="keyboard" />
              </button>
              <button
                type="button"
                className="csvpro-iconbtn danger"
                onClick={closeFile}
                title="Close file"
                aria-label="Close file"
              >
                <Icon name="x" />
              </button>
            </>
          ) : (
            <button
              type="button"
              className="csvpro-iconbtn"
              onClick={() => setShowShortcuts(true)}
              title="Keyboard shortcuts"
              aria-label="Keyboard shortcuts"
            >
              <Icon name="keyboard" />
            </button>
          )}
        </div>
      </div>

      {/* ---------------------------------------------------- empty state */}
      {!fileName ? (
        <div
          className={`csvpro-dropcard ${dragging ? "is-dragging" : ""}`}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            loadFile(event.dataTransfer.files?.[0]);
          }}
        >
          <div className="csvpro-dropinner">
            <span className="csvpro-dropicon">
              <Icon name="upload" size={26} />
            </span>
            <h1>Drop your CSV file here</h1>
            <p>
              Or browse your device. Everything is processed locally in your
              browser — nothing is uploaded anywhere.
            </p>
            <button
              type="button"
              className="csvpro-btn primary lg"
              onClick={() => fileInputRef.current?.click()}
            >
              <Icon name="fileText" size={16} /> Choose CSV file
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.tsv,.txt,text/csv"
              className="csvpro-file-input"
              onChange={(event) => {
                loadFile(event.target.files?.[0]);
                event.target.value = "";
              }}
            />
            <span className="csvpro-hint">CSV · TSV · TXT — up to 25 MB</span>

            <div className="csvpro-featuregrid">
              <div className="csvpro-feature">
                <span><Icon name="sliders" size={16} /></span>
                <strong>Full editing</strong>
                <small>Edit cells, rename headers, add or remove rows &amp; columns.</small>
              </div>
              <div className="csvpro-feature">
                <span><Icon name="search" size={16} /></span>
                <strong>Search &amp; sort</strong>
                <small>Filter across all columns or a single one, sort instantly.</small>
              </div>
              <div className="csvpro-feature">
                <span><Icon name="replace" size={16} /></span>
                <strong>Find &amp; replace</strong>
                <small>Bulk replace with match case and whole-cell options.</small>
              </div>
              <div className="csvpro-feature">
                <span><Icon name="download" size={16} /></span>
                <strong>Export anywhere</strong>
                <small>Download CSV, JSON or copy as TSV with your own settings.</small>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* ------------------------------------------------------ toolbar */}
          <div className="csvpro-toolbar">
            <div className="csvpro-searchwrap">
              <Icon name="search" size={16} />
              <input
                type="search"
                value={search}
                placeholder="Search rows…"
                aria-label="Search rows"
                onChange={(event) => {
                  setSearch(event.target.value);
                  setPage(1);
                }}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setPage(1);
                  }}
                  aria-label="Clear search"
                >
                  <Icon name="x" size={13} />
                </button>
              )}
            </div>

            <select
              className="csvpro-select"
              value={activeSearchColumn === "all" ? "all" : String(activeSearchColumn)}
              onChange={(event) => {
                const value = event.target.value;
                setSearchColumn(value === "all" ? "all" : Number(value));
                setPage(1);
              }}
              aria-label="Search column"
            >
              <option value="all">All columns</option>
              {headers.map((header, index) => (
                <option key={index} value={index}>
                  {header || `Column ${index + 1}`}
                </option>
              ))}
            </select>

            <div className="csvpro-spacer" />

            <button
              type="button"
              className={`csvpro-btn ${showTools ? "active" : ""}`}
              onClick={() => setShowTools((value) => !value)}
            >
              <Icon name="wand" size={15} /> Tools
            </button>
            <button type="button" className="csvpro-btn" onClick={addRow}>
              <Icon name="plus" size={15} /> Row
            </button>
            <button type="button" className="csvpro-btn" onClick={addColumn}>
              <Icon name="plus" size={15} /> Column
            </button>

            <div className="csvpro-exportwrap">
              <button
                type="button"
                className="csvpro-btn primary csvpro-exportbtn"
                onClick={() => setShowExport((value) => !value)}
              >
                <Icon name="download" size={15} /> Export
                <Icon name="chevronDown" size={13} />
              </button>
              {showExport && (
                <div className="csvpro-exportmenu csvpro-card">
                  <div className="csvpro-menutitle">Download options</div>
                  <button type="button" className="csvpro-menuitem" onClick={downloadCsv}>
                    <Icon name="download" size={15} />
                    <span>
                      <strong>Download CSV</strong>
                      <small>Uses the settings in the Export tab</small>
                    </span>
                  </button>
                  <button type="button" className="csvpro-menuitem" onClick={downloadJson}>
                    <Icon name="fileText" size={15} />
                    <span>
                      <strong>Download JSON</strong>
                      <small>Array of objects keyed by header</small>
                    </span>
                  </button>
                  <button type="button" className="csvpro-menuitem" onClick={copyAllTsv}>
                    <Icon name="copy" size={15} />
                    <span>
                      <strong>Copy as TSV</strong>
                      <small>Paste straight into a spreadsheet</small>
                    </span>
                  </button>
                  <div className="csvpro-menusep" />
                  <button
                    type="button"
                    className="csvpro-menuitem"
                    onClick={() => {
                      setShowTools(true);
                      setToolTab("export");
                      setShowExport(false);
                    }}
                  >
                    <Icon name="sliders" size={15} />
                    <span>
                      <strong>Export settings</strong>
                      <small>Delimiter, quoting, BOM, selection</small>
                    </span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* -------------------------------------------------------- stats */}
          <div className="csvpro-stats">
            <span className="csvpro-stat">
              <b>{rows.length.toLocaleString()}</b> rows
            </span>
            <span className="csvpro-stat">
              <b>{headers.length}</b> columns
            </span>
            <span className="csvpro-stat">
              <b>{viewRows.length.toLocaleString()}</b> matching
            </span>
            {selected.size > 0 && (
              <span className="csvpro-stat accent">
                <b>{selected.size.toLocaleString()}</b> selected
              </span>
            )}
            <span className="csvpro-stat muted">
              delimiter “{delimiter === "\t" ? "TAB" : delimiter}”
            </span>
            <div className="csvpro-spacer" />
            {sort && (
              <button
                type="button"
                className="csvpro-chip"
                onClick={() => setSort(null)}
                title="Clear sorting"
              >
                Sorted by {headers[sort.column] || `Column ${sort.column + 1}`} (
                {sort.direction === "asc" ? "A→Z" : "Z→A"})
                <Icon name="x" size={11} />
              </button>
            )}
            {hasChanges && <span className="csvpro-chip warn">Unsaved changes</span>}
          </div>

          {/* -------------------------------------------------------- tools */}
          {showTools && (
            <div className="csvpro-card csvpro-tools">
              <div className="csvpro-tabs">
                <button
                  type="button"
                  className={toolTab === "replace" ? "active" : ""}
                  onClick={() => setToolTab("replace")}
                >
                  <Icon name="replace" size={14} /> Find &amp; replace
                </button>
                <button
                  type="button"
                  className={toolTab === "export" ? "active" : ""}
                  onClick={() => setToolTab("export")}
                >
                  <Icon name="download" size={14} /> Export options
                </button>
                <button
                  type="button"
                  className={toolTab === "clean" ? "active" : ""}
                  onClick={() => setToolTab("clean")}
                >
                  <Icon name="broom" size={14} /> Clean &amp; structure
                </button>
                <div className="csvpro-spacer" />
                <button
                  type="button"
                  className="csvpro-iconbtn"
                  onClick={() => setShowTools(false)}
                  aria-label="Close tools"
                >
                  <Icon name="x" size={15} />
                </button>
              </div>

              {toolTab === "replace" && (
                <div className="csvpro-toolbody">
                  <label className="csvpro-field">
                    <span>Find</span>
                    <input
                      value={findText}
                      onChange={(event) => setFindText(event.target.value)}
                      placeholder="Text to find…"
                    />
                  </label>
                  <label className="csvpro-field">
                    <span>Replace with</span>
                    <input
                      value={replaceText}
                      onChange={(event) => setReplaceText(event.target.value)}
                      placeholder="Replacement…"
                    />
                  </label>
                  <label className="csvpro-field">
                    <span>In column</span>
                    <select
                      value={
                        activeReplaceColumn === "all"
                          ? "all"
                          : String(activeReplaceColumn)
                      }
                      onChange={(event) => {
                        const value = event.target.value;
                        setReplaceColumn(value === "all" ? "all" : Number(value));
                      }}
                    >
                      <option value="all">All columns</option>
                      {headers.map((header, index) => (
                        <option key={index} value={index}>
                          {header || `Column ${index + 1}`}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="csvpro-checkrow">
                    <label className="csvpro-check">
                      <input
                        type="checkbox"
                        checked={matchCase}
                        onChange={(event) => setMatchCase(event.target.checked)}
                      />
                      Match case
                    </label>
                    <label className="csvpro-check">
                      <input
                        type="checkbox"
                        checked={wholeCell}
                        onChange={(event) => setWholeCell(event.target.checked)}
                      />
                      Whole cell only
                    </label>
                  </div>
                  <div className="csvpro-toolfoot">
                    <span className="csvpro-hint">
                      {findText
                        ? `${findMatches.toLocaleString()} matching cell(s)`
                        : "Type something to find"}
                    </span>
                    <button
                      type="button"
                      className="csvpro-btn primary"
                      onClick={replaceAll}
                      disabled={!findText}
                    >
                      Replace all
                    </button>
                  </div>
                </div>
              )}

              {toolTab === "export" && (
                <div className="csvpro-toolbody">
                  <label className="csvpro-field">
                    <span>Delimiter</span>
                    <select
                      value={exportDelimiter}
                      onChange={(event) => setExportDelimiter(event.target.value)}
                    >
                      <option value=",">Comma (,)</option>
                      <option value=";">Semicolon (;)</option>
                      <option value="&#9;">Tab</option>
                      <option value="|">Pipe (|)</option>
                    </select>
                  </label>
                  <div className="csvpro-checkrow wrap">
                    <label className="csvpro-check">
                      <input
                        type="checkbox"
                        checked={quoteAll}
                        onChange={(event) => setQuoteAll(event.target.checked)}
                      />
                      Quote all fields
                    </label>
                    <label className="csvpro-check">
                      <input
                        type="checkbox"
                        checked={includeHeader}
                        onChange={(event) => setIncludeHeader(event.target.checked)}
                      />
                      Include header row
                    </label>
                    <label className="csvpro-check">
                      <input
                        type="checkbox"
                        checked={includeBom}
                        onChange={(event) => setIncludeBom(event.target.checked)}
                      />
                      Add UTF-8 BOM (Excel)
                    </label>
                    <label className="csvpro-check">
                      <input
                        type="checkbox"
                        checked={exportSelectionOnly}
                        onChange={(event) =>
                          setExportSelectionOnly(event.target.checked)
                        }
                      />
                      Export selected rows only
                    </label>
                  </div>
                  <div className="csvpro-toolfoot">
                    <span className="csvpro-hint">
                      {exportSelectionOnly
                        ? `${selected.size.toLocaleString()} row(s) selected`
                        : `${rows.length.toLocaleString()} row(s) ready`}
                    </span>
                    <div className="csvpro-btnrow">
                      <button type="button" className="csvpro-btn" onClick={copyAllTsv}>
                        <Icon name="copy" size={14} /> Copy TSV
                      </button>
                      <button type="button" className="csvpro-btn" onClick={downloadJson}>
                        <Icon name="fileText" size={14} /> JSON
                      </button>
                      <button
                        type="button"
                        className="csvpro-btn primary"
                        onClick={downloadCsv}
                      >
                        <Icon name="download" size={14} /> CSV
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {toolTab === "clean" && (
                <div className="csvpro-toolbody">
                  <div className="csvpro-cleanrow">
                    <div>
                      <strong>Trim whitespace</strong>
                      <small>Remove leading and trailing spaces from every cell.</small>
                    </div>
                    <button type="button" className="csvpro-btn" onClick={trimAll}>
                      Apply
                    </button>
                  </div>
                  <div className="csvpro-cleanrow">
                    <div>
                      <strong>Remove empty rows</strong>
                      <small>Delete rows where every cell is blank.</small>
                    </div>
                    <button type="button" className="csvpro-btn" onClick={removeEmptyRows}>
                      Apply
                    </button>
                  </div>
                  <div className="csvpro-cleanrow">
                    <div>
                      <strong>Remove duplicate rows</strong>
                      <small>Keep only the first occurrence of each identical row.</small>
                    </div>
                    <button type="button" className="csvpro-btn" onClick={removeDuplicateRows}>
                      Apply
                    </button>
                  </div>
                  <div className="csvpro-cleanrow">
                    <div>
                      <strong>First row is a header</strong>
                      <small>Convert the header row into data, or promote data into a header.</small>
                    </div>
                    <button type="button" className="csvpro-btn" onClick={toggleHeaderRow}>
                      {hasHeaderRow ? "Make it data" : "Make it header"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ---------------------------------------------------- selection */}
          {selected.size > 0 && (
            <div className="csvpro-selectionbar">
              <span>
                <Icon name="check" size={14} /> {selected.size.toLocaleString()} row(s)
                selected
              </span>
              <button type="button" className="csvpro-btn sm" onClick={duplicateSelected}>
                <Icon name="duplicate" size={13} /> Duplicate
              </button>
              <button type="button" className="csvpro-btn sm" onClick={clearSelectedCells}>
                <Icon name="broom" size={13} /> Clear cells
              </button>
              <button type="button" className="csvpro-btn sm" onClick={copySelectedTsv}>
                <Icon name="copy" size={13} /> Copy TSV
              </button>
              <button type="button" className="csvpro-btn sm danger" onClick={deleteSelected}>
                <Icon name="trash" size={13} /> Delete
              </button>
              <button
                type="button"
                className="csvpro-btn sm ghost"
                onClick={() => setSelected(new Set())}
              >
                Clear selection
              </button>
            </div>
          )}

          {/* -------------------------------------------------------- table */}
          <div className="csvpro-tablecard">
            <div className="csvpro-tablewrap">
              <table className="csvpro-table">
                <thead>
                  <tr>
                    <th className="csvpro-col-sel">
                      <input
                        type="checkbox"
                        checked={allPageSelected}
                        onChange={toggleSelectAllOnPage}
                        aria-label="Select all rows on this page"
                      />
                    </th>
                    <th className="csvpro-col-num">#</th>
                    {headers.map((header, columnIndex) => (
                      <th key={columnIndex}>
                        <div className="csvpro-th">
                          <input
                            className="csvpro-thinput"
                            value={header}
                            onFocus={beginEdit}
                            onBlur={endEdit}
                            onChange={(event) =>
                              updateHeader(columnIndex, event.target.value)
                            }
                            aria-label={`Rename column ${columnIndex + 1}`}
                          />
                          <button
                            type="button"
                            className="csvpro-thbtn"
                            onClick={() => toggleSort(columnIndex)}
                            title="Sort this column"
                            aria-label={`Sort column ${columnIndex + 1}`}
                          >
                            <Icon
                              name={
                                sort?.column === columnIndex
                                  ? sort.direction === "asc"
                                    ? "arrowUp"
                                    : "arrowDown"
                                  : "sort"
                              }
                              size={12}
                            />
                          </button>
                          <button
                            type="button"
                            className="csvpro-thbtn csvpro-thbtn-menu"
                            onClick={(event) => openColumnMenu(event, columnIndex)}
                            title="Column options"
                            aria-label={`Column ${columnIndex + 1} options`}
                          >
                            <Icon name="more" size={14} />
                          </button>
                        </div>
                      </th>
                    ))}
                    <th className="csvpro-col-act">Actions</th>
                  </tr>
                </thead>

                <tbody>
                  {visibleRows.map(({ row, i }, position) => (
                    <tr
                      key={i}
                      className={`${selected.has(i) ? "is-selected" : ""} ${
                        query ? "is-match" : ""
                      }`}
                    >
                      <td className="csvpro-col-sel">
                        <input
                          type="checkbox"
                          checked={selected.has(i)}
                          onChange={() => toggleSelect(i)}
                          aria-label={`Select row ${i + 1}`}
                        />
                      </td>
                      <td className="csvpro-col-num">{i + 1}</td>
                      {headers.map((_, columnIndex) => (
                        <td key={columnIndex}>
                          <input
                            className="csvpro-cell"
                            data-cell={`${i}-${columnIndex}`}
                            value={row[columnIndex] ?? ""}
                            onFocus={beginEdit}
                            onBlur={endEdit}
                            onChange={(event) =>
                              updateCell(i, columnIndex, event.target.value)
                            }
                            onKeyDown={(event) =>
                              handleCellKeyDown(
                                event,
                                i,
                                columnIndex,
                                pageStart + position
                              )
                            }
                            aria-label={`Row ${i + 1}, column ${columnIndex + 1}`}
                          />
                        </td>
                      ))}
                      <td className="csvpro-col-act">
                        <div className="csvpro-rowactions">
                          <button
                            type="button"
                            className="csvpro-rowbtn"
                            onClick={() => duplicateRow(i)}
                            title="Duplicate row"
                            aria-label={`Duplicate row ${i + 1}`}
                          >
                            <Icon name="duplicate" size={13} />
                          </button>
                          <button
                            type="button"
                            className="csvpro-rowbtn danger"
                            onClick={() => deleteRow(i)}
                            title="Delete row"
                            aria-label={`Delete row ${i + 1}`}
                          >
                            <Icon name="trash" size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}

                  {visibleRows.length === 0 && (
                    <tr>
                      <td colSpan={headers.length + 3} className="csvpro-empty">
                        <Icon name="search" size={20} />
                        <strong>
                          {query ? "No matching rows" : "No data rows yet"}
                        </strong>
                        <small>
                          {query
                            ? "Try a different search term or column."
                            : "Add a row to start building your table."}
                        </small>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* ------------------------------------------------------- footer */}
          <div className="csvpro-footer">
            <span className="csvpro-hint">
              Showing {startRow.toLocaleString()}–{endRow.toLocaleString()} of{" "}
              {viewRows.length.toLocaleString()} rows
              {query ? ` (filtered from ${rows.length.toLocaleString()})` : ""}
            </span>

            <div className="csvpro-pager">
              <button
                type="button"
                className="csvpro-pagebtn"
                onClick={() => setPage(1)}
                disabled={safePage <= 1}
                aria-label="First page"
              >
                <Icon name="chevronsLeft" size={15} />
              </button>
              <button
                type="button"
                className="csvpro-pagebtn"
                onClick={() => setPage(safePage - 1)}
                disabled={safePage <= 1}
                aria-label="Previous page"
              >
                <Icon name="chevronLeft" size={15} />
              </button>
              <span className="csvpro-pageinfo">
                Page
                <input
                  value={pageInput}
                  onChange={(event) => setPageInput(event.target.value)}
                  onBlur={() => {
                    const parsed = Number(pageInput);
                    if (!Number.isNaN(parsed) && parsed >= 1) {
                      setPage(Math.min(parsed, totalPages));
                    } else {
                      setPageInput(String(safePage));
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      const parsed = Number(pageInput);
                      if (!Number.isNaN(parsed) && parsed >= 1) {
                        setPage(Math.min(parsed, totalPages));
                      }
                    }
                  }}
                  aria-label="Page number"
                />
                of {totalPages.toLocaleString()}
              </span>
              <button
                type="button"
                className="csvpro-pagebtn"
                onClick={() => setPage(safePage + 1)}
                disabled={safePage >= totalPages}
                aria-label="Next page"
              >
                <Icon name="chevronRight" size={15} />
              </button>
              <button
                type="button"
                className="csvpro-pagebtn"
                onClick={() => setPage(totalPages)}
                disabled={safePage >= totalPages}
                aria-label="Last page"
              >
                <Icon name="chevronsRight" size={15} />
              </button>
            </div>

            <select
              className="csvpro-select"
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setPage(1);
              }}
              aria-label="Rows per page"
            >
              {PAGE_SIZES.map((size) => (
                <option key={size} value={size}>
                  {size} rows / page
                </option>
              ))}
            </select>
          </div>
        </>
      )}

      {/* ------------------------------------------------------ column menu */}
      {columnMenu && (
        <div
          className="csvpro-colmenu csvpro-card"
          style={{ left: columnMenu.x, top: columnMenu.y }}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="csvpro-menutitle">
            {headers[columnMenu.index] || `Column ${columnMenu.index + 1}`}
          </div>
          <button
            type="button"
            className="csvpro-menuitem"
            onClick={() => {
              toggleSort(columnMenu.index);
              setColumnMenu(null);
            }}
          >
            <Icon name="sort" size={14} />
            <span><strong>Sort column</strong><small>Cycle ascending / descending</small></span>
          </button>
          <button
            type="button"
            className="csvpro-menuitem"
            onClick={() => {
              setInsightsColumn(columnMenu.index);
              setColumnMenu(null);
            }}
          >
            <Icon name="sparkles" size={14} />
            <span><strong>Column insights</strong><small>Stats, uniqueness, top values</small></span>
          </button>
          <div className="csvpro-menusep" />
          <button
            type="button"
            className="csvpro-menuitem"
            onClick={() => {
              insertColumnAt(columnMenu.index);
              setColumnMenu(null);
            }}
          >
            <Icon name="arrowLeft" size={14} />
            <span><strong>Insert column left</strong></span>
          </button>
          <button
            type="button"
            className="csvpro-menuitem"
            onClick={() => {
              insertColumnAt(columnMenu.index + 1);
              setColumnMenu(null);
            }}
          >
            <Icon name="arrowRight" size={14} />
            <span><strong>Insert column right</strong></span>
          </button>
          <button
            type="button"
            className="csvpro-menuitem"
            onClick={() => {
              insertColumnAt(columnMenu.index + 1, columnMenu.index);
              setColumnMenu(null);
            }}
          >
            <Icon name="duplicate" size={14} />
            <span><strong>Duplicate column</strong></span>
          </button>
          <button
            type="button"
            className="csvpro-menuitem"
            onClick={() => {
              moveColumn(columnMenu.index, -1);
              setColumnMenu(null);
            }}
          >
            <Icon name="chevronLeft" size={14} />
            <span><strong>Move column left</strong></span>
          </button>
          <button
            type="button"
            className="csvpro-menuitem"
            onClick={() => {
              moveColumn(columnMenu.index, 1);
              setColumnMenu(null);
            }}
          >
            <Icon name="chevronRight" size={14} />
            <span><strong>Move column right</strong></span>
          </button>
          <button
            type="button"
            className="csvpro-menuitem"
            onClick={() => {
              clearColumn(columnMenu.index);
              setColumnMenu(null);
            }}
          >
            <Icon name="broom" size={14} />
            <span><strong>Clear all values</strong></span>
          </button>
          <div className="csvpro-menusep" />
          <button
            type="button"
            className="csvpro-menuitem danger"
            onClick={() => {
              deleteColumn(columnMenu.index);
              setColumnMenu(null);
            }}
          >
            <Icon name="trash" size={14} />
            <span><strong>Delete column</strong></span>
          </button>
        </div>
      )}

      {/* ------------------------------------------------------ PORTALS */}
      {mounted && createPortal(
        <>
          {/* Insights Modal */}
          {activeInsights != null && insights && (
            <div className="csvpro-overlay" onClick={() => setInsightsColumn(null)}>
              <div className="csvpro-modal" onClick={(event) => event.stopPropagation()}>
                <div className="csvpro-modalhead">
                  <div>
                    <h3>Column insights</h3>
                    <p>{headers[activeInsights] || `Column ${activeInsights + 1}`}</p>
                  </div>
                  <button
                    type="button"
                    className="csvpro-iconbtn"
                    onClick={() => setInsightsColumn(null)}
                    aria-label="Close insights"
                  >
                    <Icon name="x" size={16} />
                  </button>
                </div>

                <div className="csvpro-insightgrid">
                  <div className="csvpro-insight">
                    <small>Detected type</small>
                    <strong>{insights.type}</strong>
                  </div>
                  <div className="csvpro-insight">
                    <small>Total cells</small>
                    <strong>{insights.total.toLocaleString()}</strong>
                  </div>
                  <div className="csvpro-insight">
                    <small>Filled</small>
                    <strong>{insights.filled.toLocaleString()}</strong>
                  </div>
                  <div className="csvpro-insight">
                    <small>Empty</small>
                    <strong>{insights.empty.toLocaleString()}</strong>
                  </div>
                  <div className="csvpro-insight">
                    <small>Unique values</small>
                    <strong>{insights.unique.toLocaleString()}</strong>
                  </div>
                  <div className="csvpro-insight">
                    <small>Numeric cells</small>
                    <strong>{insights.numeric.toLocaleString()}</strong>
                  </div>
                  {insights.min != null && (
                    <div className="csvpro-insight">
                      <small>Minimum</small>
                      <strong>{insights.min.toLocaleString()}</strong>
                    </div>
                  )}
                  {insights.max != null && (
                    <div className="csvpro-insight">
                      <small>Maximum</small>
                      <strong>{insights.max.toLocaleString()}</strong>
                    </div>
                  )}
                  {insights.avg != null && (
                    <div className="csvpro-insight">
                      <small>Average</small>
                      <strong>{insights.avg.toLocaleString(undefined, { maximumFractionDigits: 3 })}</strong>
                    </div>
                  )}
                  {insights.sum != null && (
                    <div className="csvpro-insight">
                      <small>Sum</small>
                      <strong>{insights.sum.toLocaleString(undefined, { maximumFractionDigits: 3 })}</strong>
                    </div>
                  )}
                </div>

                {insights.top.length > 0 && (
                  <>
                    <h4 className="csvpro-subhead">Most frequent values</h4>
                    <div className="csvpro-toplist">
                      {insights.top.map(([value, count], index) => (
                        <div className="csvpro-topitem" key={`${value}-${index}`}>
                          <span className="csvpro-topvalue" title={value}>
                            {value}
                          </span>
                          <span className="csvpro-topcount">{count.toLocaleString()}</span>
                          <span
                            className="csvpro-topitem-bar"
                            style={{
                              width: `${Math.max(
                                6,
                                (count / insights.top[0][1]) * 100
                              )}%`,
                            }}
                          />
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Shortcuts Modal */}
          {showShortcuts && (
            <div className="csvpro-overlay" onClick={() => setShowShortcuts(false)}>
              <div className="csvpro-modal" onClick={(event) => event.stopPropagation()}>
                <div className="csvpro-modalhead">
                  <div>
                    <h3>Keyboard shortcuts</h3>
                    <p>Work faster without touching the mouse.</p>
                  </div>
                  <button
                    type="button"
                    className="csvpro-iconbtn"
                    onClick={() => setShowShortcuts(false)}
                    aria-label="Close shortcuts"
                  >
                    <Icon name="x" size={16} />
                  </button>
                </div>
                <div className="csvpro-shortcuts">
                  {[
                    ["Ctrl / ⌘ + F", "Focus the search box"],
                    ["Ctrl / ⌘ + S", "Download the CSV file"],
                    ["Ctrl / ⌘ + Z", "Undo the last change"],
                    ["Ctrl / ⌘ + Shift + Z", "Redo the last undone change"],
                    ["Ctrl / ⌘ + Y", "Redo the last undone change"],
                    ["Enter", "Move to the cell below"],
                    ["Shift + Enter", "Move to the cell above"],
                    ["Arrow Up / Down", "Move between rows"],
                    ["Arrow Left / Right", "Move between columns (at text edge)"],
                    ["Escape", "Leave the cell / close panels"],
                  ].map(([keys, description]) => (
                    <div className="csvpro-shortcut" key={keys}>
                      <kbd>{keys}</kbd>
                      <span>{description}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Toasts */}
          <div className="csvpro-toasts">
            {toasts.map((toast) => (
              <div key={toast.id} className={`csvpro-toast ${toast.kind}`}>
                <Icon
                  name={
                    toast.kind === "error"
                      ? "alert"
                      : toast.kind === "info"
                      ? "info"
                      : "check"
                  }
                  size={15}
                />
                <span>{toast.message}</span>
              </div>
            ))}
          </div>

          {/* Loading Screen */}
          {isLoading && (
            <div className="csvpro-loading">
              <div className="csvpro-spinner" />
              <span>Reading your file…</span>
            </div>
          )}
        </>,
        document.body
      )}
    </div>
  );
}

/* ======================================================================== */
/*                                   CSS                                    */
/* ======================================================================== */
const CSS = `
.csvpro {
  --brand: #ff5a1f;
  --brand-2: #e64a14;
  --brand-soft: #fff1ea;
  --brand-line: #ffd4c2;
  --ink: #14161b;
  --ink-soft: #47505e;
  --muted: #8b93a2;
  --line: #e9eaf1;
  --line-strong: #dcdee8;
  --card: #ffffff;
  --bg: #f7f8fb;
  --radius: 16px;
  --shadow-sm: 0 1px 2px rgba(16, 24, 40, .05);
  --shadow-md: 0 18px 44px -22px rgba(16, 24, 40, .32);

  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  box-sizing: border-box;
  
  position: relative;
  z-index: 50;
  pointer-events: auto;
  
  margin: 0;
  padding: 20px;
  border-radius: 20px;
  background: var(--bg); /* Solid background to stop parent overlays */
  
  color: var(--ink);
  font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
  font-size: 14px;
  line-height: 1.45;
  color-scheme: light;
  -webkit-font-smoothing: antialiased;
}

.csvpro *,
.csvpro *::before,
.csvpro *::after {
  box-sizing: border-box;
}

.csvpro h1, .csvpro h2, .csvpro h3, .csvpro p, .csvpro ul, .csvpro li {
  margin: 0;
  padding: 0;
}
.csvpro button { 
  font: inherit; 
  cursor: pointer; 
  border: none;
  background: none;
  pointer-events: auto;
}
.csvpro input, .csvpro select { font: inherit; color: inherit; }
.csvpro .csvpro-spacer { flex: 1 1 auto; }

.csvpro-file-input {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border-width: 0;
}

/* ------------------------------------------------------------------ topbar */
.csvpro-topbar {
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  width: 100%;
  padding: 12px 16px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: #ffffff;
  box-shadow: var(--shadow-sm);
}
.csvpro-brand { display: flex; align-items: center; gap: 11px; min-width: 0; }
.csvpro-logo {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  color: #fff;
  background: linear-gradient(135deg, var(--brand) 0%, var(--brand-2) 100%);
  box-shadow: 0 10px 22px -12px rgba(255, 90, 31, .95);
}
.csvpro-brandtext { display: grid; line-height: 1.2; }
.csvpro-brandtext strong { font-size: 15px; letter-spacing: -.01em; margin: 0; }
.csvpro-brandtext small { color: var(--muted); font-size: 11.5px; }

.csvpro-topbar-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.csvpro-filechip {
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 280px;
  padding: 6px 12px 6px 6px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: #fff;
  box-shadow: var(--shadow-sm);
}
.csvpro-fileext {
  display: grid;
  place-items: center;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand-2);
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: .04em;
}
.csvpro-filename {
  overflow: hidden;
  font-size: 12.5px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.csvpro-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--brand);
  box-shadow: 0 0 0 3px rgba(255, 90, 31, .18);
}

/* ---------------------------------------------------------------- buttons */
.csvpro-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 38px;
  padding: 0 13px;
  border: 1px solid var(--line-strong);
  border-radius: 10px;
  background: #fff;
  color: var(--ink);
  font-size: 13px;
  font-weight: 650;
  white-space: nowrap;
  transition: background .16s ease, border-color .16s ease, box-shadow .16s ease, transform .1s ease;
}
.csvpro-btn:hover { border-color: var(--brand-line); background: #fffaf7; }
.csvpro-btn:active { transform: translateY(1px); }
.csvpro-btn:disabled { opacity: .45; cursor: not-allowed; transform: none; }
.csvpro-btn.active {
  border-color: var(--brand);
  background: var(--brand-soft);
  color: var(--brand-2);
}
.csvpro-btn.primary {
  border: 0;
  color: #fff;
  background: linear-gradient(135deg, var(--brand) 0%, var(--brand-2) 100%);
  box-shadow: 0 12px 24px -14px rgba(255, 90, 31, .95);
}
.csvpro-btn.primary:hover { filter: brightness(1.04); }
.csvpro-btn.danger { color: #b42318; border-color: #f7d4d1; background: #fff6f5; }
.csvpro-btn.danger:hover { background: #ffeceb; }
.csvpro-btn.ghost { border-color: transparent; background: transparent; }
.csvpro-btn.sm { min-height: 32px; padding: 0 10px; font-size: 12px; border-radius: 8px; }
.csvpro-btn.lg { min-height: 46px; padding: 0 22px; font-size: 14px; border-radius: 12px; }

.csvpro-iconbtn {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 1px solid var(--line-strong);
  border-radius: 10px;
  background: #fff;
  color: var(--ink-soft);
  transition: background .16s ease, border-color .16s ease, color .16s ease;
}
.csvpro-iconbtn:hover { border-color: var(--brand-line); color: var(--brand-2); background: #fffaf7; }
.csvpro-iconbtn:disabled { opacity: .4; cursor: not-allowed; }
.csvpro-iconbtn.danger:hover { border-color: #f7d4d1; color: #b42318; background: #fff6f5; }

/* -------------------------------------------------------------- drop zone */
.csvpro-dropcard {
  width: 100%;
  border: 1px solid var(--line);
  border-radius: 20px;
  background: #ffffff;
  box-shadow: var(--shadow-sm);
  padding: 34px 20px;
  transition: border-color .18s ease, background .18s ease;
  position: relative;
  z-index: 2;
}
.csvpro-dropcard.is-dragging { border-color: var(--brand); background: #fff5ef; }
.csvpro-dropinner {
  display: grid;
  justify-items: center;
  gap: 12px;
  max-width: 760px;
  margin: 0 auto;
  text-align: center;
  position: relative;
  z-index: 2;
}
.csvpro-dropicon {
  display: grid;
  place-items: center;
  width: 60px;
  height: 60px;
  border-radius: 20px;
  color: #fff;
  background: linear-gradient(135deg, var(--brand) 0%, var(--brand-2) 100%);
  box-shadow: 0 18px 34px -18px rgba(255, 90, 31, 1);
}
.csvpro-dropinner h1 { margin: 4px 0 0; font-size: 24px; letter-spacing: -.025em; }
.csvpro-dropinner p { margin: 0; max-width: 480px; color: var(--muted); font-size: 13.5px; }
.csvpro-hint { color: var(--muted); font-size: 12px; }

.csvpro-featuregrid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 12px;
  width: 100%;
  margin-top: 16px;
}
.csvpro-feature {
  display: grid;
  gap: 4px;
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: #fff;
  text-align: left;
}
.csvpro-feature > span {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  margin-bottom: 4px;
  border-radius: 9px;
  color: var(--brand-2);
  background: var(--brand-soft);
}
.csvpro-feature strong { font-size: 13px; }
.csvpro-feature small { color: var(--muted); font-size: 11.8px; line-height: 1.5; }

/* ---------------------------------------------------------------- toolbar */
.csvpro-toolbar {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
  width: 100%;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--card);
  box-shadow: var(--shadow-sm);
}
.csvpro-searchwrap {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 260px;
  min-width: 200px;
  max-width: 420px;
  height: 38px;
  padding: 0 10px;
  border: 1px solid var(--line-strong);
  border-radius: 10px;
  background: #fbfbfd;
  color: var(--muted);
  transition: border-color .16s ease, box-shadow .16s ease, background .16s ease;
}
.csvpro-searchwrap:focus-within {
  border-color: var(--brand);
  background: #fff;
  box-shadow: 0 0 0 3px rgba(255, 90, 31, .13);
}
.csvpro-searchwrap input {
  width: 100%;
  min-width: 0;
  border: 0;
  outline: none;
  background: transparent;
  color: var(--ink);
  font-size: 13px;
}
.csvpro-searchwrap input::-webkit-search-cancel-button { display: none; }
.csvpro-searchwrap button {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: 6px;
  background: #eef0f5;
  color: var(--ink-soft);
}
.csvpro-searchwrap button:hover { background: var(--brand-soft); color: var(--brand-2); }

.csvpro-select {
  height: 38px;
  padding: 0 30px 0 11px;
  border: 1px solid var(--line-strong);
  border-radius: 10px;
  background: #fbfbfd url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%238b93a2' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='m6 9 6 6 6-6'/></svg>") no-repeat right 9px center;
  font-size: 12.5px;
  font-weight: 600;
  appearance: none;
  cursor: pointer;
}
.csvpro-select:focus {
  outline: none;
  border-color: var(--brand);
  box-shadow: 0 0 0 3px rgba(255, 90, 31, .13);
}

/* ------------------------------------------------------------------ stats */
.csvpro-stats {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 0 4px;
}
.csvpro-stat {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 5px 11px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: #fff;
  color: var(--ink-soft);
  font-size: 12px;
}
.csvpro-stat b { color: var(--ink); font-size: 12.5px; font-variant-numeric: tabular-nums; }
.csvpro-stat.accent { border-color: var(--brand-line); background: var(--brand-soft); color: var(--brand-2); }
.csvpro-stat.accent b { color: var(--brand-2); }
.csvpro-stat.muted { color: var(--muted); }

.csvpro-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border: 1px solid var(--brand-line);
  border-radius: 999px;
  background: var(--brand-soft);
  color: var(--brand-2);
  font-size: 11.5px;
  font-weight: 700;
}
.csvpro-chip.warn { border-color: #ffe1b8; background: #fff8ec; color: #a45b00; }

/* ------------------------------------------------------------------ cards */
.csvpro-card {
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--card);
  box-shadow: var(--shadow-sm);
}

/* ------------------------------------------------------------------ tools */
.csvpro-tools { overflow: hidden; width: 100%; }
.csvpro-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 8px;
  border-bottom: 1px solid var(--line);
  background: #fbfbfd;
  flex-wrap: wrap;
}
.csvpro-tabs > button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 9px;
  background: transparent;
  color: var(--ink-soft);
  font-size: 12.5px;
  font-weight: 650;
}
.csvpro-tabs > button:hover { background: #f1f2f7; }
.csvpro-tabs > button.active {
  border-color: var(--brand-line);
  background: #fff;
  color: var(--brand-2);
  box-shadow: var(--shadow-sm);
}
.csvpro-toolbody {
  display: grid;
  gap: 14px;
  padding: 16px;
}
.csvpro-field { display: grid; gap: 6px; font-size: 12.5px; font-weight: 650; color: var(--ink-soft); }
.csvpro-field input,
.csvpro-field select {
  height: 38px;
  padding: 0 11px;
  border: 1px solid var(--line-strong);
  border-radius: 10px;
  background: #fbfbfd;
  font-size: 13px;
  font-weight: 500;
  color: var(--ink);
  outline: none;
}
.csvpro-field input:focus,
.csvpro-field select:focus {
  border-color: var(--brand);
  background: #fff;
  box-shadow: 0 0 0 3px rgba(255, 90, 31, .13);
}
.csvpro-checkrow { display: flex; gap: 16px; flex-wrap: wrap; }
.csvpro-checkrow.wrap { gap: 10px 20px; }
.csvpro-check {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--ink-soft);
  cursor: pointer;
}
.csvpro-check input { width: 15px; height: 15px; accent-color: var(--brand); cursor: pointer; }
.csvpro-toolfoot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding-top: 4px;
  border-top: 1px dashed var(--line);
}
.csvpro-btnrow { display: flex; gap: 8px; flex-wrap: wrap; }

.csvpro-cleanrow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: #fcfcfe;
}
.csvpro-cleanrow strong { display: block; font-size: 13px; }
.csvpro-cleanrow small { color: var(--muted); font-size: 11.8px; }

/* -------------------------------------------------------------- selection */
.csvpro-selectionbar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  width: 100%;
  padding: 10px 14px;
  border: 1px solid var(--brand-line);
  border-radius: 14px;
  background: linear-gradient(120deg, #fff6f1, #fff2ec);
  box-shadow: var(--shadow-sm);
}
.csvpro-selectionbar > span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-right: 6px;
  color: var(--brand-2);
  font-size: 12.5px;
  font-weight: 700;
}

/* ------------------------------------------------------------------ table */
.csvpro-tablecard {
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--card);
  box-shadow: var(--shadow-sm);
  overflow: hidden;
  width: 100%;
}
.csvpro-tablewrap { overflow: auto; max-height: min(60vh, 640px); }
.csvpro-table {
  width: 100%;
  min-width: 720px;
  border-collapse: separate;
  border-spacing: 0;
  font-size: 12.5px;
  text-align: left;
}
.csvpro-table th,
.csvpro-table td {
  padding: 0;
  border-right: 1px solid var(--line);
  border-bottom: 1px solid var(--line);
}
.csvpro-table thead th {
  position: sticky;
  top: 0;
  z-index: 3;
  background: #fbfbfd;
  box-shadow: inset 0 -1px 0 var(--line-strong);
}
.csvpro-table tbody tr:hover td { background: #fffaf7; }
.csvpro-table tbody tr.is-selected td { background: var(--brand-soft); }
.csvpro-table tbody tr.is-match td.csvpro-col-num { color: var(--brand-2); font-weight: 800; }

.csvpro-col-sel { width: 38px; min-width: 38px; text-align: center; }
.csvpro-col-sel input { width: 15px; height: 15px; accent-color: var(--brand); cursor: pointer; }
.csvpro-col-num {
  width: 56px;
  min-width: 56px;
  padding: 0 8px;
  background: #fafafd;
  color: var(--muted);
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  text-align: right;
  user-select: none;
}
.csvpro-col-act { width: 74px; min-width: 74px; }

.csvpro-th {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 6px 6px 6px 8px;
}
.csvpro-thinput {
  width: 100%;
  min-width: 90px;
  padding: 6px 7px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 750;
  letter-spacing: -.005em;
  outline: none;
}
.csvpro-thinput:hover { border-color: var(--line-strong); background: #fff; }
.csvpro-thinput:focus {
  border-color: var(--brand);
  background: #fff;
  box-shadow: 0 0 0 3px rgba(255, 90, 31, .13);
}
.csvpro-thbtn {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  flex: 0 0 auto;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
}
.csvpro-thbtn:hover { background: var(--brand-soft); color: var(--brand-2); }

.csvpro-cell {
  width: 100%;
  min-width: 110px;
  padding: 8px 9px;
  border: 1px solid transparent;
  border-radius: 0;
  background: transparent;
  color: var(--ink);
  font-size: 12.5px;
  outline: none;
}
.csvpro-cell:hover { background: #fff; }
.csvpro-cell:focus {
  position: relative;
  z-index: 1;
  border-color: var(--brand);
  background: #fff;
  box-shadow: inset 0 0 0 1px var(--brand), 0 0 0 3px rgba(255, 90, 31, .13);
}

.csvpro-rowactions { display: flex; align-items: center; justify-content: center; gap: 4px; }
.csvpro-rowbtn {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: #f4f5f9;
  color: var(--ink-soft);
}
.csvpro-rowbtn:hover { background: var(--brand-soft); color: var(--brand-2); }
.csvpro-rowbtn.danger:hover { background: #ffeceb; color: #b42318; }

.csvpro-empty {
  display: grid;
  justify-items: center;
  gap: 4px;
  padding: 48px 20px;
  color: var(--muted);
  text-align: center;
}
.csvpro-empty strong { color: var(--ink); font-size: 14px; }
.csvpro-empty small { font-size: 12px; }

/* ----------------------------------------------------------------- footer */
.csvpro-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  width: 100%;
  padding: 10px 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--card);
  box-shadow: var(--shadow-sm);
}
.csvpro-pager { display: flex; align-items: center; gap: 6px; }
.csvpro-pagebtn {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--line-strong);
  border-radius: 9px;
  background: #fff;
  color: var(--ink-soft);
}
.csvpro-pagebtn:hover:not(:disabled) { border-color: var(--brand-line); color: var(--brand-2); background: #fffaf7; }
.csvpro-pagebtn:disabled { opacity: .38; cursor: not-allowed; }
.csvpro-pageinfo {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 0 4px;
  color: var(--ink-soft);
  font-size: 12.5px;
  white-space: nowrap;
}
.csvpro-pageinfo input {
  width: 52px;
  height: 32px;
  padding: 0 6px;
  border: 1px solid var(--line-strong);
  border-radius: 8px;
  background: #fbfbfd;
  font-size: 12.5px;
  text-align: center;
  outline: none;
}
.csvpro-pageinfo input:focus {
  border-color: var(--brand);
  background: #fff;
  box-shadow: 0 0 0 3px rgba(255, 90, 31, .13);
}

/* ------------------------------------------------------------------ menus */
.csvpro-exportwrap { position: relative; }
.csvpro-exportmenu {
  position: absolute;
  right: 0;
  top: calc(100% + 8px);
  z-index: 40;
  width: 288px;
  padding: 8px;
  border-radius: 14px;
  box-shadow: var(--shadow-md);
  animation: csvpro-pop .14s ease;
}
.csvpro-colmenu {
  position: fixed;
  z-index: 9999;
  width: 236px;
  padding: 8px;
  border-radius: 14px;
  box-shadow: var(--shadow-md);
  animation: csvpro-pop .14s ease;
}
@keyframes csvpro-pop {
  from { opacity: 0; transform: translateY(-4px) scale(.985); }
  to { opacity: 1; transform: none; }
}
.csvpro-menutitle {
  padding: 8px 10px 6px;
  color: var(--muted);
  font-size: 11px;
  font-weight: 800;
  letter-spacing: .06em;
  text-transform: uppercase;
}
.csvpro-menuitem {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  padding: 9px 10px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: var(--ink);
  text-align: left;
  font-size: 12.5px;
}
.csvpro-menuitem:hover { background: var(--brand-soft); color: var(--brand-2); }
.csvpro-menuitem > span { display: grid; gap: 1px; }
.csvpro-menuitem strong { font-weight: 650; }
.csvpro-menuitem small { color: var(--muted); font-size: 11px; }
.csvpro-menuitem.danger { color: #b42318; }
.csvpro-menuitem.danger:hover { background: #ffeceb; }
.csvpro-menusep { height: 1px; margin: 6px 4px; background: var(--line); }

/* ----------------------------------------------------------------- modals */
.csvpro-overlay {
  position: fixed;
  inset: 0;
  z-index: 99999;
  display: grid;
  place-items: center;
  padding: 20px;
  background: rgba(15, 20, 28, .45);
  backdrop-filter: blur(3px);
  animation: csvpro-fade .16s ease;
}
@keyframes csvpro-fade { from { opacity: 0; } to { opacity: 1; } }
.csvpro-modal {
  width: min(560px, 100%);
  max-height: 86vh;
  overflow: auto;
  padding: 20px;
  border-radius: 20px;
  background: #fff;
  box-shadow: 0 40px 80px -32px rgba(0, 0, 0, .55);
  animation: csvpro-pop .18s ease;
}
.csvpro-modalhead {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
}
.csvpro-modalhead h3 { margin: 0; font-size: 17px; letter-spacing: -.015em; }
.csvpro-modalhead p { margin: 3px 0 0; color: var(--muted); font-size: 12.5px; }

.csvpro-insightgrid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: 10px;
}
.csvpro-insight {
  display: grid;
  gap: 3px;
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: #fcfcfe;
}
.csvpro-insight small { color: var(--muted); font-size: 11px; font-weight: 650; }
.csvpro-insight strong { font-size: 15px; font-variant-numeric: tabular-nums; }

.csvpro-subhead {
  margin: 20px 0 10px;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: .06em;
  text-transform: uppercase;
  color: var(--muted);
}
.csvpro-toplist { display: grid; gap: 7px; }
.csvpro-topitem {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 11px;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: #fff;
  font-size: 12.5px;
}
.csvpro-topitem-bar {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  background: linear-gradient(90deg, rgba(255, 90, 31, .14), rgba(230, 74, 20, .05));
  z-index: 0;
}
.csvpro-topvalue,
.csvpro-topcount { position: relative; z-index: 1; }
.csvpro-topvalue {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.csvpro-topcount {
  flex: 0 0 auto;
  color: var(--brand-2);
  font-weight: 750;
  font-variant-numeric: tabular-nums;
}

.csvpro-shortcuts { display: grid; gap: 8px; }
.csvpro-shortcut {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  padding: 9px 12px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: #fcfcfe;
  font-size: 12.5px;
}
.csvpro-shortcut kbd {
  padding: 3px 8px;
  border: 1px solid var(--line-strong);
  border-bottom-width: 2px;
  border-radius: 7px;
  background: #fff;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11.5px;
  white-space: nowrap;
}

/* ----------------------------------------------------------------- toasts */
.csvpro-toasts {
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 99999;
  display: grid;
  gap: 9px;
  justify-items: end;
}
.csvpro-toast {
  display: flex;
  align-items: center;
  gap: 9px;
  max-width: min(380px, calc(100vw - 40px));
  padding: 11px 14px;
  border-radius: 12px;
  background: #fff;
  color: var(--ink);
  font-size: 12.5px;
  font-weight: 600;
  box-shadow: 0 22px 44px -22px rgba(16, 24, 40, .5);
  border: 1px solid var(--line);
  animation: csvpro-toast-in .2s ease;
}
@keyframes csvpro-toast-in {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: none; }
}
.csvpro-toast.success { border-color: #bfe9cd; color: #146c37; }
.csvpro-toast.error { border-color: #f7d4d1; color: #b42318; }
.csvpro-toast.info { border-color: var(--brand-line); color: var(--brand-2); }

/* ---------------------------------------------------------------- loading */
.csvpro-loading {
  position: fixed;
  inset: 0;
  z-index: 99999;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 14px;
  background: rgba(255, 255, 255, .78);
  backdrop-filter: blur(3px);
  color: var(--brand-2);
  font-size: 13px;
  font-weight: 700;
}
.csvpro-spinner {
  width: 42px;
  height: 42px;
  border: 3px solid rgba(255, 90, 31, .18);
  border-top-color: var(--brand);
  border-radius: 50%;
  animation: csvpro-spin .8s linear infinite;
}
@keyframes csvpro-spin { to { transform: rotate(360deg); } }

/* ------------------------------------------------------------- responsive */
@media (max-width: 760px) {
  .csvpro-topbar { padding: 10px 12px; }
  .csvpro-filechip { max-width: 160px; }
  .csvpro-toolbar { padding: 10px; }
  .csvpro-searchwrap { flex: 1 1 100%; max-width: none; }
  .csvpro-toolbar > .csvpro-btn { flex: 1 1 calc(50% - 9px); }
  .csvpro-exportwrap { flex: 1 1 calc(50% - 9px); }
  .csvpro-exportbtn { width: 100%; }
  .csvpro-exportmenu { right: auto; left: 0; width: min(280px, calc(100vw - 40px)); }
  .csvpro-footer { justify-content: center; }
  .csvpro-cleanrow { flex-direction: column; align-items: stretch; }
  .csvpro-modal { padding: 16px; border-radius: 16px; }
}
`;