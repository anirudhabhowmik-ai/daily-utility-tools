"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Papa from "papaparse";
import JSZip from "jszip";

type SplitMode = "rows" | "files" | "size" | "column";
type DelimiterChoice = "auto" | "," | ";" | "\t" | "|";
type OutDelimiter = "same" | "," | ";" | "\t" | "|";
type InputEncoding = "UTF-8" | "ISO-8859-1" | "windows-1252" | "UTF-16LE";
type LineEnding = "\r\n" | "\n";

type SplitPart = {
  id: string;
  name: string;
  label: string;
  rowCount: number;
  size: number;
  preview: string[][];
  csv: string;
};

type Sample = {
  rows: string[][];
  delimiter: string;
};

type Summary = {
  inputRows: number;
  outputRows: number;
  columns: number;
  delimiter: string;
  duplicatesRemoved: number;
  rowsFixed: number;
  seconds: number;
  headers: string[] | null;
  verified: boolean;
};

const MAX_FILE_SIZE = 100 * 1024 * 1024;
const MAX_OUTPUT_FILES = 500;
const MAX_ROWS_PER_FILE = 5000000;

const MODE_INFO: Record<SplitMode, { title: string; text: string }> = {
  rows: {
    title: "By rows",
    text: "A fixed number of data rows in every file.",
  },
  files: {
    title: "By file count",
    text: "Divide the data evenly across a number of files.",
  },
  size: {
    title: "By file size",
    text: "Keep each file under a size limit in MB.",
  },
  column: {
    title: "By column value",
    text: "One file for every unique value in a column.",
  },
};

const delimiterLabel = (value: string) => {
  if (value === ",") return "Comma ( , )";
  if (value === ";") return "Semicolon ( ; )";
  if (value === "\t") return "Tab";
  if (value === "|") return "Pipe ( | )";
  return value || "Unknown";
};

const formatSize = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

const sanitizeName = (value: string) =>
  value
    .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^[.\s-]+|[.\s-]+$/g, "")
    .slice(0, 80);

const approximateRowBytes = (row: string[]) => {
  let total = row.length + 2;
  for (let i = 0; i < row.length; i++) total += row[i].length;
  return total;
};

const triggerDownload = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
};

const nextFrame = () => new Promise<void>((resolve) => window.setTimeout(resolve, 30));

export default function CSVSplitter() {
  const [file, setFile] = useState<File | null>(null);
  const [sample, setSample] = useState<Sample | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [mode, setMode] = useState<SplitMode>("rows");
  const [rowsPerFile, setRowsPerFile] = useState("1000");
  const [numberOfFiles, setNumberOfFiles] = useState("5");
  const [sizeLimitMB, setSizeLimitMB] = useState("5");
  const [columnIndex, setColumnIndex] = useState("0");

  const [delimiterChoice, setDelimiterChoice] = useState<DelimiterChoice>("auto");
  const [encoding, setEncoding] = useState<InputEncoding>("UTF-8");
  const [hasHeader, setHasHeader] = useState(true);
  const [skipBlank, setSkipBlank] = useState(true);
  const [trimCells, setTrimCells] = useState(false);
  const [fixWidth, setFixWidth] = useState(true);
  const [removeDuplicates, setRemoveDuplicates] = useState(false);
  const [shuffleRows, setShuffleRows] = useState(false);

  const [outDelimiter, setOutDelimiter] = useState<OutDelimiter>("same");
  const [lineEnding, setLineEnding] = useState<LineEnding>("\r\n");
  const [addBom, setAddBom] = useState(true);
  const [quoteAll, setQuoteAll] = useState(false);
  const [repeatHeader, setRepeatHeader] = useState(true);
  const [includeReport, setIncludeReport] = useState(false);
  const [prefix, setPrefix] = useState("");

  const [parts, setParts] = useState<SplitPart[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [summary, setSummary] = useState<Summary | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [isSplitting, setIsSplitting] = useState(false);
  const [isDownloading, setIsDownloading] = useState(false);
  const [zipProgress, setZipProgress] = useState(0);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const inputRef = useRef<HTMLInputElement>(null);

  const columnNames = useMemo(() => {
    const first = sample?.rows[0] ?? [];
    return first.map((cell, index) =>
      hasHeader && cell.trim() ? cell.trim() : `Column ${index + 1}`
    );
  }, [sample, hasHeader]);

  const safeColumn = Math.min(
    Math.max(Number(columnIndex) || 0, 0),
    Math.max(columnNames.length - 1, 0)
  );

  const effectivePrefix = sanitizeName(prefix) || "split-data";

  const previewBody = useMemo(() => {
    if (!sample) return [] as string[][];
    return hasHeader ? sample.rows.slice(1, 8) : sample.rows.slice(0, 7);
  }, [sample, hasHeader]);

  /* Light preview parse for delimiter detection, columns and sample rows */
  useEffect(() => {
    if (!file) {
      setSample(null);
      return;
    }

    let cancelled = false;

    Papa.parse<string[]>(file, {
      preview: 11,
      header: false,
      skipEmptyLines: "greedy",
      delimiter: delimiterChoice === "auto" ? "" : delimiterChoice,
      encoding,
      complete: (results) => {
        if (cancelled) return;
        setSample({
          rows: results.data,
          delimiter: results.meta.delimiter || ",",
        });
      },
      error: (parseError) => {
        if (cancelled) return;
        setSample(null);
        setError(`Could not read this file: ${parseError.message}`);
      },
    });

    return () => {
      cancelled = true;
    };
  }, [file, delimiterChoice, encoding]);

  /* Any setting change makes old results out of date */
  useEffect(() => {
    setParts((current) => (current.length ? [] : current));
    setSelected((current) => (current.size ? new Set() : current));
    setSummary(null);
    setWarnings([]);
    setStatus("");
  }, [
    mode,
    rowsPerFile,
    numberOfFiles,
    sizeLimitMB,
    columnIndex,
    delimiterChoice,
    encoding,
    hasHeader,
    skipBlank,
    trimCells,
    fixWidth,
    removeDuplicates,
    shuffleRows,
    outDelimiter,
    lineEnding,
    addBom,
    quoteAll,
    repeatHeader,
    includeReport,
    prefix,
  ]);

  const clearResults = () => {
    setParts([]);
    setSelected(new Set());
    setSummary(null);
    setWarnings([]);
    setStatus("");
  };

  const handleFile = (selectedFile: File | undefined) => {
    setError("");
    clearResults();

    if (!selectedFile) return;

    const lower = selectedFile.name.toLowerCase();
    if (!/\.(csv|tsv|txt)$/.test(lower)) {
      setError("Please select a CSV, TSV or TXT file.");
      return;
    }

    if (selectedFile.size === 0) {
      setError("This file is empty.");
      return;
    }

    if (selectedFile.size > MAX_FILE_SIZE) {
      setError("The file must be 100 MB or smaller.");
      return;
    }

    setPrefix(selectedFile.name.replace(/\.[^.]+$/, ""));
    setColumnIndex("0");
    setFile(selectedFile);
  };

  const removeFile = () => {
    setFile(null);
    setSample(null);
    setPrefix("");
    setError("");
    clearResults();
    if (inputRef.current) inputRef.current.value = "";
  };

  const resetTool = () => {
    removeFile();
    setMode("rows");
    setRowsPerFile("1000");
    setNumberOfFiles("5");
    setSizeLimitMB("5");
    setColumnIndex("0");
    setDelimiterChoice("auto");
    setEncoding("UTF-8");
    setHasHeader(true);
    setSkipBlank(true);
    setTrimCells(false);
    setFixWidth(true);
    setRemoveDuplicates(false);
    setShuffleRows(false);
    setOutDelimiter("same");
    setLineEnding("\r\n");
    setAddBom(true);
    setQuoteAll(false);
    setRepeatHeader(true);
    setIncludeReport(false);
  };

  const parseFull = (selectedFile: File) =>
    new Promise<{ rows: string[][]; delimiter: string; quoteErrors: number }>(
      (resolve, reject) => {
        Papa.parse<string[]>(selectedFile, {
          header: false,
          skipEmptyLines: skipBlank ? "greedy" : false,
          dynamicTyping: false,
          delimiter: delimiterChoice === "auto" ? "" : delimiterChoice,
          encoding,
          complete: (results) => {
            if (!results.data.length) {
              reject(new Error("The selected file has no readable rows."));
              return;
            }
            resolve({
              rows: results.data,
              delimiter: results.meta.delimiter || ",",
              quoteErrors: results.errors.filter((e) => e.type === "Quotes")
                .length,
            });
          },
          error: (parseError) => reject(new Error(parseError.message)),
        });
      }
    );

  const splitCSV = async () => {
    if (!file) {
      setError("Please upload a file first.");
      return;
    }

    const rowLimit = Number(rowsPerFile);
    const requestedFiles = Number(numberOfFiles);
    const sizeMB = Number(sizeLimitMB);

    if (
      mode === "rows" &&
      (!Number.isInteger(rowLimit) || rowLimit < 1 || rowLimit > MAX_ROWS_PER_FILE)
    ) {
      setError(
        `Enter a whole number of rows between 1 and ${MAX_ROWS_PER_FILE.toLocaleString()}.`
      );
      return;
    }

    if (
      mode === "files" &&
      (!Number.isInteger(requestedFiles) ||
        requestedFiles < 2 ||
        requestedFiles > MAX_OUTPUT_FILES)
    ) {
      setError(`Choose between 2 and ${MAX_OUTPUT_FILES} output files.`);
      return;
    }

    if (mode === "size" && (!Number.isFinite(sizeMB) || sizeMB < 0.05 || sizeMB > 500)) {
      setError("Enter a file size limit between 0.05 MB and 500 MB.");
      return;
    }

    setIsSplitting(true);
    setError("");
    clearResults();

    const startedAt = performance.now();

    try {
      await nextFrame();

      const parsed = await parseFull(file);
      const delimiter =
        outDelimiter === "same" ? parsed.delimiter : outDelimiter;

      let headers: string[] | null = null;
      let source = parsed.rows;

      if (hasHeader) {
        headers = source[0].map((cell) => (trimCells ? cell.trim() : cell));
        source = source.slice(1);
      }

      if (source.length === 0) {
        throw new Error("The file has a header but no data rows.");
      }

      const width = headers ? headers.length : source[0].length;
      const seen = removeDuplicates ? new Set<string>() : null;
      const processed: string[][] = [];
      let duplicatesRemoved = 0;
      let rowsFixed = 0;

      for (let i = 0; i < source.length; i++) {
        let row = source[i];

        if (trimCells) row = row.map((cell) => cell.trim());

        if (row.length !== width) {
          rowsFixed++;
          if (fixWidth) {
            row =
              row.length < width
                ? row.concat(new Array<string>(width - row.length).fill(""))
                : row.slice(0, width);
          }
        }

        if (seen) {
          const key = row.join("\u0001");
          if (seen.has(key)) {
            duplicatesRemoved++;
            continue;
          }
          seen.add(key);
        }

        processed.push(row);
      }

      if (processed.length === 0) {
        throw new Error("No data rows are left after cleaning the file.");
      }

      if (shuffleRows) {
        for (let i = processed.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [processed[i], processed[j]] = [processed[j], processed[i]];
        }
      }

      /* Build the chunks */
      const chunks: string[][][] = [];
      const labels: string[] = [];

      if (mode === "rows") {
        for (let i = 0; i < processed.length; i += rowLimit) {
          chunks.push(processed.slice(i, i + rowLimit));
        }
      } else if (mode === "files") {
        const count = Math.min(requestedFiles, processed.length);
        const baseSize = Math.floor(processed.length / count);
        const remainder = processed.length % count;
        let start = 0;
        for (let i = 0; i < count; i++) {
          const currentSize = baseSize + (i < remainder ? 1 : 0);
          chunks.push(processed.slice(start, start + currentSize));
          start += currentSize;
        }
      } else if (mode === "size") {
        const limit = sizeMB * 1024 * 1024;
        const headerBytes = headers ? approximateRowBytes(headers) : 0;
        let current: string[][] = [];
        let currentBytes = headerBytes;

        for (const row of processed) {
          const rowBytes = approximateRowBytes(row);
          if (current.length > 0 && currentBytes + rowBytes > limit) {
            chunks.push(current);
            current = [];
            currentBytes = headerBytes;
          }
          current.push(row);
          currentBytes += rowBytes;
        }
        if (current.length > 0) chunks.push(current);
      } else {
        const groups = new Map<string, string[][]>();
        for (const row of processed) {
          const key = (row[safeColumn] ?? "").trim() || "(empty)";
          const group = groups.get(key);
          if (group) group.push(row);
          else groups.set(key, [row]);
          if (groups.size > MAX_OUTPUT_FILES) {
            throw new Error(
              `"${columnNames[safeColumn]}" has more than ${MAX_OUTPUT_FILES} unique values. Pick a column with fewer unique values.`
            );
          }
        }
        groups.forEach((value, key) => {
          labels.push(key);
          chunks.push(value);
        });
      }

      if (chunks.length > MAX_OUTPUT_FILES) {
        throw new Error(
          `These settings would create ${chunks.length} files. The maximum is ${MAX_OUTPUT_FILES}. Increase the rows per file or the size limit.`
        );
      }

      const extension = delimiter === "\t" ? "tsv" : "csv";
      const padWidth = Math.max(2, String(chunks.length).length);
      const usedNames = new Set<string>();

      const generated: SplitPart[] = chunks.map((chunk, index) => {
        const includeHeader = headers !== null && (repeatHeader || index === 0);
        const data = includeHeader && headers ? [headers, ...chunk] : chunk;
        const csv = Papa.unparse(data, {
          delimiter,
          newline: lineEnding,
          quotes: quoteAll,
        });

        let label: string;
        let baseName: string;

        if (mode === "column") {
          label = labels[index];
          baseName = `${effectivePrefix}-${sanitizeName(label) || "value"}`;
        } else {
          label = `Part ${index + 1}`;
          baseName = `${effectivePrefix}-part-${String(index + 1).padStart(
            padWidth,
            "0"
          )}`;
        }

        let name = `${baseName}.${extension}`;
        let counter = 2;
        while (usedNames.has(name.toLowerCase())) {
          name = `${baseName}-${counter}.${extension}`;
          counter++;
        }
        usedNames.add(name.toLowerCase());

        return {
          id: `${index}-${name}`,
          name,
          label,
          rowCount: chunk.length,
          size: new Blob([csv]).size + (addBom ? 3 : 0),
          preview: chunk.slice(0, 5),
          csv,
        };
      });

      const outputRows = generated.reduce((sum, part) => sum + part.rowCount, 0);
      const verified = outputRows === processed.length;

      const notes: string[] = [];
      if (parsed.quoteErrors > 0) {
        notes.push(
          `${parsed.quoteErrors} quoting issue(s) were found in the source file. Please check the output files.`
        );
      }
      if (rowsFixed > 0 && fixWidth) {
        notes.push(
          `${rowsFixed.toLocaleString()} row(s) had a different number of columns and were padded or trimmed to match the header.`
        );
      }
      if (rowsFixed > 0 && !fixWidth) {
        notes.push(
          `${rowsFixed.toLocaleString()} row(s) have a different number of columns. They were kept exactly as they are.`
        );
      }
      setParts(generated);
      setSelected(new Set(generated.map((part) => part.id)));
      setWarnings(notes);
      setSummary({
        inputRows: source.length,
        outputRows,
        columns: width,
        delimiter,
        duplicatesRemoved,
        rowsFixed,
        seconds: (performance.now() - startedAt) / 1000,
        headers,
        verified,
      });
      setStatus(
        `Split ${processed.length.toLocaleString()} data rows into ${generated.length} file${
          generated.length === 1 ? "" : "s"
        }.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to split this file."
      );
    } finally {
      setIsSplitting(false);
    }
  };

  const withBom = (csv: string) => (addBom ? "\uFEFF" + csv : csv);

  const downloadSinglePart = (part: SplitPart) => {
    const type =
      part.name.endsWith(".tsv")
        ? "text/tab-separated-values;charset=utf-8;"
        : "text/csv;charset=utf-8;";
    triggerDownload(new Blob([withBom(part.csv)], { type }), part.name);
  };

  const downloadZip = async () => {
    const list = parts.filter((part) => selected.has(part.id));

    if (!list.length) {
      setError("Select at least one file to download.");
      return;
    }

    setIsDownloading(true);
    setZipProgress(0);
    setError("");

    try {
      await nextFrame();
      const zip = new JSZip();

      list.forEach((part) => zip.file(part.name, withBom(part.csv)));

      if (includeReport && summary && file) {
        const report = [
          "CSV Splitter report",
          "===================",
          `Source file: ${file.name}`,
          `Split mode: ${MODE_INFO[mode].title}`,
          `Data rows (after cleaning): ${summary.outputRows.toLocaleString()}`,
          `Columns: ${summary.columns}`,
          `Duplicates removed: ${summary.duplicatesRemoved.toLocaleString()}`,
          `Rows padded or trimmed: ${summary.rowsFixed.toLocaleString()}`,
          `Files in this ZIP: ${list.length}`,
          "",
          ...list.map(
            (part) =>
              `${part.name}  |  ${part.rowCount.toLocaleString()} rows  |  ${formatSize(part.size)}`
          ),
        ].join("\r\n");
        zip.file("split-report.txt", report);
      }

      const blob = await zip.generateAsync(
        {
          type: "blob",
          compression: "DEFLATE",
          compressionOptions: { level: 6 },
        },
        (meta) => setZipProgress(Math.round(meta.percent))
      );

      triggerDownload(blob, `${effectivePrefix}-parts.zip`);
    } catch {
      setError("Could not create the ZIP file. Please try again.");
    } finally {
      setIsDownloading(false);
      setZipProgress(0);
    }
  };

  const toggleSelected = (id: string) => {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allSelected = parts.length > 0 && selected.size === parts.length;

  const selectedSize = parts
    .filter((part) => selected.has(part.id))
    .reduce((sum, part) => sum + part.size, 0);

  return (
    <div className="csv-splitter">
      {/* Upload */}
      <section className="panel">
        <div className="section-heading">
          <div>
            <h2>Upload your file</h2>
            <p>Split large CSV, TSV or TXT files into smaller files. Everything runs in your browser, so your data never leaves your device.</p>
          </div>
          <span className="badge">Max 100 MB</span>
        </div>

        <label
          className={isDragging ? "drop-zone dragging" : "drop-zone"}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            handleFile(event.dataTransfer.files[0]);
          }}
        >
          <span className="upload-icon" aria-hidden="true">
            ↑
          </span>
          <strong>Choose a file or drag it here</strong>
          <span className="hint">.csv, .tsv or .txt up to 100 MB</span>
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/plain,text/tab-separated-values"
            onChange={(event) => handleFile(event.target.files?.[0])}
          />
        </label>

        {file && (
          <div className="selected-file">
            <div className="file-symbol">
              {file.name.split(".").pop()?.slice(0, 4).toUpperCase()}
            </div>
            <div className="file-details">
              <strong title={file.name}>{file.name}</strong>
              <span>
                {formatSize(file.size)}
                {sample && (
                  <>
                    {" "}
                    · {delimiterLabel(sample.delimiter)} · {columnNames.length}{" "}
                    column{columnNames.length === 1 ? "" : "s"}
                  </>
                )}
              </span>
            </div>
            <button
              type="button"
              className="remove-button"
              onClick={removeFile}
              aria-label="Remove selected file"
            >
              ×
            </button>
          </div>
        )}

        {file && sample && sample.rows.length > 0 && (
          <details className="preview-details" open>
            <summary>File preview</summary>
            <div className="table-scroll">
              <table>
                {hasHeader && (
                  <thead>
                    <tr>
                      {columnNames.map((name, index) => (
                        <th key={index}>{name}</th>
                      ))}
                    </tr>
                  </thead>
                )}
                <tbody>
                  {previewBody.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {row.map((cell, cellIndex) => (
                        <td key={cellIndex}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </section>

      {/* Split method */}
      <section className="panel">
        <h2>Split method</h2>
        <p className="section-description">Choose how the data should be divided.</p>

        <div className="mode-options" role="radiogroup" aria-label="Split method">
          {(Object.keys(MODE_INFO) as SplitMode[]).map((key) => (
            <label key={key} className={mode === key ? "mode active" : "mode"}>
              <input
                type="radio"
                name="split-mode"
                checked={mode === key}
                onChange={() => setMode(key)}
              />
              <span>
                <strong>{MODE_INFO[key].title}</strong>
                <small>{MODE_INFO[key].text}</small>
              </span>
            </label>
          ))}
        </div>

        {mode === "rows" && (
          <div className="setting-field">
            <label htmlFor="rows-per-file">Data rows per file</label>
            <input
              id="rows-per-file"
              type="number"
              min="1"
              max={MAX_ROWS_PER_FILE}
              value={rowsPerFile}
              onChange={(event) => setRowsPerFile(event.target.value)}
            />
            <div className="chips">
              {["100", "500", "1000", "5000", "10000", "50000"].map((value) => (
                <button
                  type="button"
                  key={value}
                  className={rowsPerFile === value ? "chip active" : "chip"}
                  onClick={() => setRowsPerFile(value)}
                >
                  {Number(value).toLocaleString()}
                </button>
              ))}
            </div>
          </div>
        )}

        {mode === "files" && (
          <div className="setting-field">
            <label htmlFor="number-of-files">Number of files</label>
            <input
              id="number-of-files"
              type="number"
              min="2"
              max={MAX_OUTPUT_FILES}
              value={numberOfFiles}
              onChange={(event) => setNumberOfFiles(event.target.value)}
            />
            <div className="chips">
              {["2", "3", "5", "10", "20", "50"].map((value) => (
                <button
                  type="button"
                  key={value}
                  className={numberOfFiles === value ? "chip active" : "chip"}
                  onClick={() => setNumberOfFiles(value)}
                >
                  {value} files
                </button>
              ))}
            </div>
            <small>Rows are spread as evenly as possible. Up to {MAX_OUTPUT_FILES} files.</small>
          </div>
        )}

        {mode === "size" && (
          <div className="setting-field">
            <label htmlFor="size-limit">Maximum size per file (MB)</label>
            <input
              id="size-limit"
              type="number"
              min="0.05"
              max="500"
              step="0.05"
              value={sizeLimitMB}
              onChange={(event) => setSizeLimitMB(event.target.value)}
            />
            <div className="chips">
              {["1", "2", "5", "10", "25", "50"].map((value) => (
                <button
                  type="button"
                  key={value}
                  className={sizeLimitMB === value ? "chip active" : "chip"}
                  onClick={() => setSizeLimitMB(value)}
                >
                  {value} MB
                </button>
              ))}
            </div>
            <small>
              Rows are never cut in half. File sizes are close to this limit, but may differ slightly with special characters.
            </small>
          </div>
        )}

        {mode === "column" && (
          <div className="setting-field">
            <label htmlFor="split-column">Column to group by</label>
            <select
              id="split-column"
              value={safeColumn}
              onChange={(event) => setColumnIndex(event.target.value)}
              disabled={!columnNames.length}
            >
              {columnNames.length === 0 && <option value="0">Upload a file first</option>}
              {columnNames.map((name, index) => (
                <option key={index} value={index}>
                  {name}
                </option>
              ))}
            </select>
            <small>
              Every unique value in this column becomes its own file. Up to {MAX_OUTPUT_FILES} unique values.
            </small>
          </div>
        )}
      </section>

      {/* Advanced options */}
      <section className="panel">
        <h2>Options</h2>
        <p className="section-description">The defaults work for most files. Adjust them only if you need to.</p>

        <div className="option-group">
          <h3>Reading the file</h3>
          <div className="field-grid">
            <div className="setting-field compact">
              <label htmlFor="delimiter-in">Delimiter</label>
              <select
                id="delimiter-in"
                value={delimiterChoice}
                onChange={(event) =>
                  setDelimiterChoice(event.target.value as DelimiterChoice)
                }
              >
                <option value="auto">Detect automatically</option>
                <option value=",">Comma</option>
                <option value=";">Semicolon</option>
                <option value={"\t"}>Tab</option>
                <option value="|">Pipe</option>
              </select>
            </div>
            <div className="setting-field compact">
              <label htmlFor="encoding">File encoding</label>
              <select
                id="encoding"
                value={encoding}
                onChange={(event) => setEncoding(event.target.value as InputEncoding)}
              >
                <option value="UTF-8">UTF-8 (recommended)</option>
                <option value="windows-1252">Windows-1252</option>
                <option value="ISO-8859-1">ISO-8859-1 (Latin-1)</option>
                <option value="UTF-16LE">UTF-16 LE</option>
              </select>
            </div>
          </div>
          <label className="toggle">
            <input
              type="checkbox"
              role="switch"
              checked={hasHeader}
              onChange={(event) => setHasHeader(event.target.checked)}
            />
            <span>
              <strong>First row is a header</strong>
              <small>Turn this off if your file starts directly with data.</small>
            </span>
          </label>
        </div>

        <div className="option-group">
          <h3>Cleaning the data</h3>
          <label className="toggle">
            <input
              type="checkbox"
              role="switch"
              checked={skipBlank}
              onChange={(event) => setSkipBlank(event.target.checked)}
            />
            <span>
              <strong>Remove blank rows</strong>
              <small>Skips rows that are completely empty.</small>
            </span>
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              role="switch"
              checked={trimCells}
              onChange={(event) => setTrimCells(event.target.checked)}
            />
            <span>
              <strong>Trim spaces around values</strong>
              <small>Removes extra spaces at the start and end of every cell.</small>
            </span>
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              role="switch"
              checked={fixWidth}
              onChange={(event) => setFixWidth(event.target.checked)}
            />
            <span>
              <strong>Fix rows with the wrong number of columns</strong>
              <small>Short rows are padded with empty cells and long rows are trimmed to match the header.</small>
            </span>
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              role="switch"
              checked={removeDuplicates}
              onChange={(event) => setRemoveDuplicates(event.target.checked)}
            />
            <span>
              <strong>Remove duplicate rows</strong>
              <small>Keeps only the first copy of identical rows.</small>
            </span>
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              role="switch"
              checked={shuffleRows}
              onChange={(event) => setShuffleRows(event.target.checked)}
            />
            <span>
              <strong>Shuffle rows before splitting</strong>
              <small>Mixes the rows randomly. Useful for creating random samples or test sets.</small>
            </span>
          </label>
        </div>

        <div className="option-group">
          <h3>Output files</h3>
          <div className="field-grid">
            <div className="setting-field compact">
              <label htmlFor="file-prefix">File name prefix</label>
              <input
                id="file-prefix"
                type="text"
                value={prefix}
                maxLength={60}
                placeholder="split-data"
                onChange={(event) => setPrefix(event.target.value)}
              />
            </div>
            <div className="setting-field compact">
              <label htmlFor="delimiter-out">Output delimiter</label>
              <select
                id="delimiter-out"
                value={outDelimiter}
                onChange={(event) => setOutDelimiter(event.target.value as OutDelimiter)}
              >
                <option value="same">Same as the original</option>
                <option value=",">Comma</option>
                <option value=";">Semicolon</option>
                <option value={"\t"}>Tab (.tsv)</option>
                <option value="|">Pipe</option>
              </select>
            </div>
            <div className="setting-field compact">
              <label htmlFor="line-ending">Line endings</label>
              <select
                id="line-ending"
                value={lineEnding}
                onChange={(event) => setLineEnding(event.target.value as LineEnding)}
              >
                <option value={"\r\n"}>Windows (CRLF)</option>
                <option value={"\n"}>Mac / Linux (LF)</option>
              </select>
            </div>
          </div>
          <label className="toggle">
            <input
              type="checkbox"
              role="switch"
              checked={repeatHeader}
              onChange={(event) => setRepeatHeader(event.target.checked)}
              disabled={!hasHeader}
            />
            <span>
              <strong>Add the header row to every file</strong>
              <small>When off, only the first file includes the header.</small>
            </span>
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              role="switch"
              checked={addBom}
              onChange={(event) => setAddBom(event.target.checked)}
            />
            <span>
              <strong>Excel-friendly encoding (UTF-8 with BOM)</strong>
              <small>Keeps accents and non-English characters correct when you open files in Excel.</small>
            </span>
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              role="switch"
              checked={quoteAll}
              onChange={(event) => setQuoteAll(event.target.checked)}
            />
            <span>
              <strong>Put every value in quotes</strong>
              <small>Useful for systems that need fully quoted CSV.</small>
            </span>
          </label>
          <label className="toggle">
            <input
              type="checkbox"
              role="switch"
              checked={includeReport}
              onChange={(event) => setIncludeReport(event.target.checked)}
            />
            <span>
              <strong>Include a report in the ZIP</strong>
              <small>Adds a short text file listing every file and its row count.</small>
            </span>
          </label>
        </div>

        <div className="action-row">
          <button
            type="button"
            className="primary-button"
            onClick={splitCSV}
            disabled={!file || isSplitting}
          >
            {isSplitting ? "Splitting..." : "Split file"}
          </button>
          <button type="button" className="secondary-button" onClick={resetTool}>
            Reset everything
          </button>
        </div>

        <div aria-live="polite">
          {error && <div className="message error-message">{error}</div>}
          {status && <div className="message success-message">{status}</div>}
          {warnings.map((warning, index) => (
            <div className="message warning-message" key={index}>
              {warning}
            </div>
          ))}
        </div>
      </section>

      {/* Results */}
      {parts.length > 0 && summary && (
        <section className="panel">
          <div className="result-heading">
            <div>
              <h2>Your split files</h2>
              <p>
                {selected.size} of {parts.length} selected · {formatSize(selectedSize)}
              </p>
            </div>
            <button
              type="button"
              className="primary-button"
              onClick={downloadZip}
              disabled={isDownloading || selected.size === 0}
            >
              {isDownloading
                ? `Creating ZIP... ${zipProgress}%`
                : `Download ${selected.size === parts.length ? "all" : "selected"} as ZIP`}
            </button>
          </div>

          <div className="stats">
            <div className="stat">
              <strong>{summary.outputRows.toLocaleString()}</strong>
              <span>Data rows</span>
            </div>
            <div className="stat">
              <strong>{parts.length}</strong>
              <span>Files</span>
            </div>
            <div className="stat">
              <strong>{summary.columns}</strong>
              <span>Columns</span>
            </div>
            <div className="stat">
              <strong>{summary.seconds.toFixed(1)}s</strong>
              <span>Time taken</span>
            </div>
          </div>

          <div className={summary.verified ? "verify ok" : "verify bad"}>
            {summary.verified
              ? `Check passed: all ${summary.outputRows.toLocaleString()} rows are in the output files.`
              : "The row counts do not match. Please try splitting again."}
            {summary.duplicatesRemoved > 0 &&
              ` ${summary.duplicatesRemoved.toLocaleString()} duplicate row(s) were removed.`}
          </div>

          <label className="select-all">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={() =>
                setSelected(allSelected ? new Set() : new Set(parts.map((p) => p.id)))
              }
            />
            <span>Select all files</span>
          </label>

          <div className="parts-list">
            {parts.map((part, index) => (
              <div className="part-card" key={part.id}>
                <div className="part-top">
                  <input
                    type="checkbox"
                    className="part-check"
                    checked={selected.has(part.id)}
                    onChange={() => toggleSelected(part.id)}
                    aria-label={`Select ${part.name}`}
                  />
                  <div className="part-number">{index + 1}</div>
                  <div className="part-details">
                    <strong>{part.name}</strong>
                    <span>
                      {mode === "column" ? `${part.label} · ` : ""}
                      {part.rowCount.toLocaleString()} rows · {formatSize(part.size)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="single-download"
                    onClick={() => downloadSinglePart(part)}
                  >
                    Download
                  </button>
                </div>

                <details className="preview-details">
                  <summary>Preview first {part.preview.length} rows</summary>
                  <div className="table-scroll">
                    <table>
                      {summary.headers && (repeatHeader || index === 0) && (
                        <thead>
                          <tr>
                            {summary.headers.map((cell, cellIndex) => (
                              <th key={cellIndex}>{cell}</th>
                            ))}
                          </tr>
                        </thead>
                      )}
                      <tbody>
                        {part.preview.map((row, rowIndex) => (
                          <tr key={rowIndex}>
                            {row.map((cell, cellIndex) => (
                              <td key={cellIndex}>{cell}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </div>
            ))}
          </div>
        </section>
      )}

      <style jsx>{`
        .csv-splitter {
          --brand: #ff5a1f;
          --brand-dark: #e64a14;
          --brand-soft: rgba(255, 90, 31, 0.08);
          --brand-line: rgba(255, 90, 31, 0.35);
          --line: var(--border, rgba(128, 128, 128, 0.25));
          --soft: rgba(128, 128, 128, 0.09);
          --subtle: var(--muted, rgba(128, 128, 128, 0.95));
          display: grid;
          gap: 22px;
          color: var(--foreground, #202124);
        }

        .panel {
          padding: 26px;
          border: 1px solid var(--line);
          border-radius: 16px;
          background: var(--card, #fff);
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04),
            0 10px 30px -18px rgba(230, 74, 20, 0.35);
        }

        h2 {
          margin: 0;
          font-size: 20px;
          font-weight: 700;
          letter-spacing: -0.01em;
        }

        h3 {
          margin: 0 0 12px;
          font-size: 14px;
          font-weight: 700;
          color: var(--brand-dark);
        }

        p {
          margin: 6px 0 0;
          color: var(--subtle);
          font-size: 14px;
          line-height: 1.6;
        }

        .section-heading,
        .result-heading {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 14px;
        }

        .result-heading {
          align-items: center;
          margin-bottom: 18px;
        }

        .badge {
          padding: 6px 11px;
          border-radius: 20px;
          background: var(--brand-soft);
          color: var(--brand-dark);
          font-size: 12px;
          font-weight: 700;
          white-space: nowrap;
        }

        .drop-zone {
          display: flex;
          min-height: 180px;
          margin-top: 20px;
          padding: 24px;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 8px;
          border: 2px dashed var(--brand-line);
          border-radius: 14px;
          background: var(--brand-soft);
          cursor: pointer;
          text-align: center;
          transition: border-color 0.2s, background 0.2s;
        }

        .drop-zone:hover,
        .drop-zone.dragging {
          border-color: var(--brand);
          background: rgba(255, 90, 31, 0.14);
        }

        .drop-zone:focus-within {
          outline: 2px solid var(--brand);
          outline-offset: 2px;
        }

        .drop-zone strong {
          font-size: 15px;
        }

        .hint {
          color: var(--subtle);
          font-size: 12px;
        }

        .drop-zone input {
          position: absolute;
          width: 1px;
          height: 1px;
          opacity: 0;
          pointer-events: none;
        }

        .upload-icon {
          display: grid;
          width: 46px;
          height: 46px;
          place-items: center;
          border-radius: 50%;
          background: linear-gradient(135deg, var(--brand), var(--brand-dark));
          color: #fff;
          font-size: 26px;
          box-shadow: 0 8px 18px -8px var(--brand-dark);
        }

        .selected-file {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-top: 16px;
          padding: 12px;
          border: 1px solid var(--line);
          border-radius: 11px;
        }

        .file-symbol {
          display: grid;
          width: 44px;
          height: 44px;
          flex-shrink: 0;
          place-items: center;
          border-radius: 10px;
          background: rgba(24, 131, 68, 0.14);
          color: #1f9d55;
          font-size: 11px;
          font-weight: 800;
        }

        .file-details,
        .part-details {
          display: grid;
          min-width: 0;
          flex: 1;
          gap: 4px;
        }

        .file-details strong,
        .part-details strong {
          overflow-wrap: anywhere;
          font-size: 13px;
        }

        .file-details span,
        .part-details span {
          color: var(--subtle);
          font-size: 12px;
        }

        .remove-button {
          width: 34px;
          height: 34px;
          border: 0;
          border-radius: 8px;
          background: rgba(217, 48, 37, 0.12);
          color: #d93025;
          cursor: pointer;
          font-size: 22px;
          line-height: 1;
        }

        .remove-button:hover {
          background: rgba(217, 48, 37, 0.22);
        }

        .section-description {
          margin-bottom: 16px;
        }

        .mode-options {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
          gap: 10px;
        }

        .mode {
          display: flex;
          align-items: flex-start;
          gap: 11px;
          padding: 15px;
          border: 1px solid var(--line);
          border-radius: 12px;
          cursor: pointer;
          transition: border-color 0.15s, background 0.15s;
        }

        .mode:hover {
          border-color: var(--brand-line);
        }

        .mode.active {
          border-color: var(--brand);
          background: var(--brand-soft);
          box-shadow: 0 0 0 1px var(--brand);
        }

        .mode input {
          margin-top: 3px;
          accent-color: var(--brand);
        }

        .mode span {
          display: grid;
          gap: 5px;
        }

        .mode strong {
          font-size: 14px;
        }

        small {
          color: var(--subtle);
          font-size: 12px;
          line-height: 1.5;
        }

        .setting-field {
          display: grid;
          gap: 8px;
          margin-top: 20px;
          align-content: start;
        }

        .setting-field.compact {
          margin-top: 0;
        }

        .setting-field label {
          font-size: 13px;
          font-weight: 600;
        }

        .setting-field input[type="number"],
        .setting-field input[type="text"],
        .setting-field select {
          width: 100%;
          max-width: 320px;
          box-sizing: border-box;
          min-height: 43px;
          padding: 10px 12px;
          border: 1px solid var(--line);
          border-radius: 9px;
          background: transparent;
          color: inherit;
          font: inherit;
          font-size: 14px;
        }

        .setting-field select option {
          color: #202124;
        }

        .setting-field input:focus,
        .setting-field select:focus {
          outline: 2px solid var(--brand);
          outline-offset: 1px;
          border-color: var(--brand);
        }

        .chips {
          display: flex;
          flex-wrap: wrap;
          gap: 7px;
        }

        .chip {
          min-height: 32px;
          padding: 0 12px;
          border: 1px solid var(--line);
          border-radius: 20px;
          background: transparent;
          color: inherit;
          cursor: pointer;
          font-size: 12px;
          font-weight: 600;
        }

        .chip:hover {
          border-color: var(--brand);
        }

        .chip.active {
          border-color: var(--brand);
          background: var(--brand);
          color: #fff;
        }

        .option-group {
          margin-top: 22px;
          padding-top: 20px;
          border-top: 1px solid var(--line);
        }

        .option-group:first-of-type {
          margin-top: 6px;
        }

        .field-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
          gap: 14px;
          margin-bottom: 14px;
        }

        .toggle {
          display: flex;
          align-items: flex-start;
          gap: 11px;
          padding: 9px 0;
          cursor: pointer;
        }

        .toggle input {
          appearance: none;
          -webkit-appearance: none;
          width: 44px;
          height: 24px;
          margin: 0;
          flex-shrink: 0;
          border-radius: 999px;
          background-color: rgba(128, 128, 128, 0.4);
          background-image: radial-gradient(
            circle at center,
            #fff 0,
            #fff 9px,
            transparent 10px
          );
          background-size: 24px 24px;
          background-repeat: no-repeat;
          background-position: left center;
          cursor: pointer;
          transition: background-color 0.2s, background-position 0.2s;
        }

        .toggle input:checked {
          background-color: var(--brand);
          background-position: right center;
        }

        .toggle:hover input:checked {
          background-color: var(--brand-dark);
        }

        .toggle input:focus-visible {
          outline: 2px solid var(--brand);
          outline-offset: 2px;
        }

        .toggle input:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .toggle input:disabled + span {
          opacity: 0.5;
        }

        .toggle span {
          padding-top: 2px;
        }

        .toggle span {
          display: grid;
          gap: 3px;
        }

        .toggle strong {
          font-size: 13px;
        }

        .action-row {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          margin-top: 26px;
        }

        .primary-button,
        .secondary-button {
          min-height: 44px;
          padding: 0 20px;
          border: 0;
          border-radius: 10px;
          font-size: 14px;
          font-weight: 700;
          cursor: pointer;
        }

        .primary-button {
          background: linear-gradient(135deg, var(--brand), var(--brand-dark));
          color: #fff;
          box-shadow: 0 8px 18px -10px var(--brand-dark);
          transition: transform 0.15s, box-shadow 0.15s;
        }

        .primary-button:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 12px 22px -10px var(--brand-dark);
        }

        .primary-button:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        .secondary-button {
          border: 1px solid var(--line);
          background: transparent;
          color: inherit;
        }

        .secondary-button:hover {
          border-color: var(--brand);
        }

        button:focus-visible {
          outline: 2px solid var(--brand);
          outline-offset: 2px;
        }

        .message {
          margin-top: 14px;
          padding: 12px 14px;
          border-radius: 10px;
          font-size: 13px;
          line-height: 1.5;
        }

        .error-message {
          background: rgba(217, 48, 37, 0.12);
          color: #d93025;
        }

        .success-message {
          background: rgba(24, 131, 68, 0.13);
          color: #1f9d55;
        }

        .warning-message {
          background: rgba(245, 158, 11, 0.14);
          color: #b7791f;
        }

        .stats {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
          gap: 10px;
        }

        .stat {
          display: grid;
          gap: 3px;
          padding: 14px;
          border-radius: 11px;
          background: var(--brand-soft);
        }

        .stat strong {
          color: var(--brand-dark);
          font-size: 20px;
        }

        .stat span {
          color: var(--subtle);
          font-size: 12px;
        }

        .verify {
          margin-top: 12px;
          padding: 11px 14px;
          border-radius: 10px;
          font-size: 13px;
          line-height: 1.5;
        }

        .verify.ok {
          background: rgba(24, 131, 68, 0.13);
          color: #1f9d55;
        }

        .verify.bad {
          background: rgba(217, 48, 37, 0.12);
          color: #d93025;
        }

        .select-all {
          display: flex;
          align-items: center;
          gap: 9px;
          margin: 18px 0 10px;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }

        .select-all input,
        .part-check {
          width: 17px;
          height: 17px;
          accent-color: var(--brand);
        }

        .parts-list {
          display: grid;
          gap: 10px;
        }

        .part-card {
          padding: 14px;
          border: 1px solid var(--line);
          border-radius: 12px;
        }

        .part-top {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .part-number {
          display: grid;
          width: 38px;
          height: 38px;
          flex-shrink: 0;
          place-items: center;
          border-radius: 9px;
          background: var(--brand-soft);
          color: var(--brand-dark);
          font-size: 13px;
          font-weight: 800;
        }

        .single-download {
          min-height: 36px;
          padding: 0 14px;
          border: 1px solid var(--brand-line);
          border-radius: 8px;
          background: var(--brand-soft);
          color: var(--brand-dark);
          cursor: pointer;
          font-size: 12px;
          font-weight: 700;
        }

        .single-download:hover {
          background: var(--brand);
          color: #fff;
        }

        .preview-details {
          margin-top: 14px;
        }

        .part-card .preview-details {
          padding-top: 10px;
          border-top: 1px solid var(--line);
        }

        .preview-details summary {
          color: var(--brand-dark);
          cursor: pointer;
          font-size: 12px;
          font-weight: 700;
        }

        .table-scroll {
          overflow: auto;
          max-height: 240px;
          margin-top: 10px;
          border: 1px solid var(--line);
          border-radius: 9px;
        }

        table {
          width: 100%;
          border-collapse: collapse;
          font-size: 12px;
          text-align: left;
        }

        th {
          position: sticky;
          top: 0;
          padding: 9px 11px;
          background: var(--brand-soft);
          color: var(--brand-dark);
          font-weight: 700;
          white-space: nowrap;
        }

        td {
          max-width: 220px;
          padding: 9px 11px;
          border-top: 1px solid var(--line);
          overflow-wrap: anywhere;
          white-space: pre-wrap;
        }

        @media (max-width: 640px) {
          .panel {
            padding: 18px;
          }

          .section-heading,
          .result-heading {
            align-items: flex-start;
            flex-direction: column;
          }

          .result-heading .primary-button {
            width: 100%;
          }

          .part-top {
            flex-wrap: wrap;
          }

          .part-details {
            flex-basis: calc(100% - 100px);
          }

          .single-download {
            margin-left: auto;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .primary-button,
          .drop-zone,
          .mode {
            transition: none;
          }
        }
      `}</style>
    </div>
  );
}