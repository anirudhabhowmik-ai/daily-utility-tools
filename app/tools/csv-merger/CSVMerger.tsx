"use client";

import { useMemo, useRef, useState, useEffect, useCallback } from "react";
import Papa from "papaparse";

/* ================================ types ================================ */

type CSVRow = Record<string, string>;
type MergeMode = "combine" | "first";
type DelimiterOption = "," | ";" | "\t";

/* ============================== constants ============================== */

const MAX_FILES = 30;
const MAX_TOTAL_SIZE = 100 * 1024 * 1024; // 100 MB

/* ================================ icons ================================ */

function IconUpload() {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 16V4" />
      <path d="m7 9 5-5 5 5" />
      <path d="M4 17v1.5A2.5 2.5 0 0 0 6.5 21h11A2.5 2.5 0 0 0 20 18.5V17" />
    </svg>
  );
}

function IconFile() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M8 13h8" />
      <path d="M8 17h5" />
    </svg>
  );
}

function IconTrash() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 6h18" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" />
      <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </svg>
  );
}

function IconDownload() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12" />
      <path d="m7 10 5 5 5-5" />
      <path d="M4 19h16" />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="m5 12.5 4.5 4.5L19 7" />
    </svg>
  );
}

function IconChevron({ open }: { open: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ transform: open ? "rotate(180deg)" : "none", transition: "transform .2s ease" }}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/* ============================== component ============================== */

export default function CSVMerger() {
  const [files, setFiles] = useState<File[]>([]);
  const [mergeMode, setMergeMode] = useState<MergeMode>("combine");
  const [outputName, setOutputName] = useState("merged-data.csv");
  
  // Advanced settings
  const [includeSourceFile, setIncludeSourceFile] = useState(false);
  const [removeDuplicates, setRemoveDuplicates] = useState(false);
  const [delimiter, setDelimiter] = useState<DelimiterOption>(",");
  const [showAdvanced, setShowAdvanced] = useState(false);

  // UI states
  const [isDragging, setIsDragging] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [isDark, setIsDark] = useState(false); // Optional if you have dark mode

  // Data states
  const [mergedRows, setMergedRows] = useState<CSVRow[]>([]);
  const [allHeaders, setAllHeaders] = useState<string[]>([]);
  const [selectedHeaders, setSelectedHeaders] = useState<Set<string>>(new Set());
  const [previewLimit, setPreviewLimit] = useState(10);

  const inputRef = useRef<HTMLInputElement>(null);
  const dragCounter = useRef(0);

  // Calculate total size
  const totalSize = useMemo(
    () => files.reduce((total, file) => total + file.size, 0),
    [files]
  );

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  const clearResult = useCallback(() => {
    setMergedRows([]);
    setAllHeaders([]);
    setSelectedHeaders(new Set());
    setStatus("");
    setError("");
    setProgress(0);
  }, []);

  /* ----------------------------- file handling ---------------------------- */

  const addFiles = useCallback((selectedFiles: FileList | File[]) => {
    setError("");
    setStatus("");
    clearResult();

    const incoming = Array.from(selectedFiles).filter((file) =>
      file.name.toLowerCase().endsWith(".csv") || file.type === "text/csv"
    );

    if (incoming.length === 0) {
      setError("Please select valid .csv files.");
      return;
    }

    setFiles((current) => {
      const combined = [...current, ...incoming];

      if (combined.length > MAX_FILES) {
        setError(`You can add a maximum of ${MAX_FILES} files at once.`);
        return current;
      }

      const size = combined.reduce((sum, file) => sum + file.size, 0);
      if (size > MAX_TOTAL_SIZE) {
        setError("The combined file size must be 100 MB or less.");
        return current;
      }

      return combined;
    });
  }, [clearResult]);

  const removeFile = (index: number) => {
    setFiles((current) => current.filter((_, i) => i !== index));
    clearResult();
  };

  const moveFile = (index: number, direction: -1 | 1) => {
    setFiles((current) => {
      const next = [...current];
      const target = index + direction;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
    clearResult();
  };

  /* ------------------------------- drag & drop ---------------------------- */

  const onDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current += 1;
    setIsDragging(true);
  };

  const onDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      dragCounter.current = 0;
      setIsDragging(false);
    }
  };

  const onDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounter.current = 0;
    setIsDragging(false);
    if (e.dataTransfer.files) {
      addFiles(e.dataTransfer.files);
    }
  };

  /* -------------------------------- parsing ------------------------------- */

  const parseCSV = (file: File): Promise<{ fields: string[]; rows: CSVRow[] }> => {
    return new Promise((resolve, reject) => {
      Papa.parse<CSVRow>(file, {
        header: true,
        skipEmptyLines: "greedy",
        transformHeader: (header) => header.trim(),
        complete: (results) => {
          if (results.errors.length > 0) {
            // Ignore trailing empty line errors
            const criticalError = results.errors.find(e => e.code !== "TooFewFields");
            if (criticalError) {
              reject(new Error(`${file.name}: ${criticalError.message}`));
              return;
            }
          }

          const fields = results.meta.fields ?? [];
          if (fields.length === 0) {
            reject(new Error(`${file.name} does not contain a valid header row.`));
            return;
          }

          resolve({
            fields,
            rows: results.data.filter((row) => row && Object.keys(row).length > 0),
          });
        },
        error: (err) => reject(new Error(`${file.name}: ${err.message}`)),
      });
    });
  };

  /* -------------------------------- merging ------------------------------- */

  const mergeFiles = async () => {
    if (files.length < 2) {
      setError("Please add at least two CSV files to merge.");
      return;
    }

    setIsMerging(true);
    setError("");
    setStatus("");
    setProgress(5);
    clearResult();

    try {
      // Yield to UI
      await new Promise((r) => setTimeout(r, 50));

      const parsedFiles = [];
      for (let i = 0; i < files.length; i++) {
        parsedFiles.push(await parseCSV(files[i]));
        setProgress(5 + Math.floor(((i + 1) / files.length) * 40)); // 5% - 45%
      }

      // Determine headers based on merge mode
      let outputHeaders: string[] = [];
      if (mergeMode === "first") {
        outputHeaders = [...parsedFiles[0].fields];
        const missingColumns = parsedFiles.some((parsed) =>
          outputHeaders.some((header) => !parsed.fields.includes(header))
        );
        if (missingColumns) {
          throw new Error(
            "Some files are missing columns present in the first file. Switch to 'Combine all columns' or fix the files."
          );
        }
      } else {
        outputHeaders = Array.from(new Set(parsedFiles.flatMap((p) => p.fields)));
      }

      if (includeSourceFile) {
        outputHeaders = ["Source File", ...outputHeaders];
      }

      setProgress(50);
      await new Promise((r) => setTimeout(r, 50));

      // Process rows
      const outputRows: CSVRow[] = [];
      const seenRows = new Set<string>();
      const totalParsedRows = parsedFiles.reduce((acc, p) => acc + p.rows.length, 0);
      let processedCount = 0;

      for (let i = 0; i < parsedFiles.length; i++) {
        const parsed = parsedFiles[i];
        const fileName = files[i].name;

        for (const row of parsed.rows) {
          const normalized: CSVRow = {};

          if (includeSourceFile) {
            normalized["Source File"] = fileName;
          }

          outputHeaders.forEach((header) => {
            if (header !== "Source File") {
              normalized[header] = row[header] ?? "";
            }
          });

          // Deduplication logic
          if (removeDuplicates) {
            const rowString = JSON.stringify(normalized);
            if (seenRows.has(rowString)) continue;
            seenRows.add(rowString);
          }

          outputRows.push(normalized);
          processedCount++;

          // Update progress periodically
          if (processedCount % 5000 === 0) {
            setProgress(50 + Math.floor((processedCount / totalParsedRows) * 45));
            await new Promise((r) => setTimeout(r, 0));
          }
        }
      }

      setProgress(95);
      await new Promise((r) => setTimeout(r, 50));

      setAllHeaders(outputHeaders);
      setSelectedHeaders(new Set(outputHeaders));
      setMergedRows(outputRows);
      setProgress(100);
      setStatus(
        `Successfully merged ${files.length} files into ${outputRows.length.toLocaleString()} rows.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong while merging.");
    } finally {
      setIsMerging(false);
      setTimeout(() => setProgress(0), 1000);
    }
  };

  /* ------------------------------- download ------------------------------- */

  const downloadCSV = () => {
    if (mergedRows.length === 0) return;

    const activeHeaders = allHeaders.filter((h) => selectedHeaders.has(h));

    // Create mapped data based on selected headers
    const dataToExport = mergedRows.map((row) => {
      const filteredRow: CSVRow = {};
      activeHeaders.forEach((h) => {
        filteredRow[h] = row[h];
      });
      return filteredRow;
    });

    const csv = Papa.unparse(
      {
        fields: activeHeaders,
        data: dataToExport,
      },
      {
        delimiter: delimiter,
      }
    );

    // Add BOM for Excel compatibility
    const blob = new Blob(["\uFEFF", csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    let safeName = outputName.trim().replace(/[<>:"/\\|?*]+/g, "-");
    if (!safeName.toLowerCase().endsWith(".csv")) {
      safeName += ".csv";
    }

    link.href = url;
    link.download = safeName || "merged-data.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const resetTool = () => {
    setFiles([]);
    setOutputName("merged-data.csv");
    setMergeMode("combine");
    setIncludeSourceFile(false);
    setRemoveDuplicates(false);
    setDelimiter(",");
    clearResult();
    if (inputRef.current) inputRef.current.value = "";
  };

  /* ------------------------------- rendering ------------------------------ */

  const previewRows = mergedRows.slice(0, previewLimit);
  const activeHeaders = allHeaders.filter((h) => selectedHeaders.has(h));

  return (
    <div className="csm-root" onDragEnter={onDragEnter} onDragLeave={onDragLeave} onDragOver={onDragOver} onDrop={onDrop}>
      <div className="csm-glow" aria-hidden="true" />
      
      {isDragging && (
        <div className="csm-drag-overlay">
          <IconUpload />
          <h2>Drop CSV files here</h2>
          <p>Up to 30 files (Max 100 MB total)</p>
        </div>
      )}

      {/* Header */}
      <header className="csm-header">
        <div className="csm-header-left">
          <div className="csm-logo">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <path d="M14 2v6h6" />
              <path d="M8 13h8" />
              <path d="M8 17h8" />
            </svg>
          </div>
          <div>
            <h1 className="csm-title">CSV Merger Pro</h1>
            <p className="csm-subtitle">Combine multiple CSV files seamlessly in your browser.</p>
          </div>
        </div>
        <div className="csm-header-right">
          <span className="csm-pill">
            <span className="csm-dot" /> 100% Local
          </span>
          <button className="csm-btn csm-btn-ghost" onClick={resetTool}>
            Reset
          </button>
        </div>
      </header>

      <div className="csm-grid">
        {/* Left Column - Upload & Files */}
        <section className="csm-card">
          <div className="csm-section-head">
            <h2>1. Upload Files</h2>
            <span className="csm-badge">{files.length} / {MAX_FILES}</span>
          </div>

          <div className="csm-dropzone" onClick={() => inputRef.current?.click()}>
            <div className="csm-drop-icon">
              <IconUpload />
            </div>
            <h3>Click to browse or drag & drop</h3>
            <p>Only .csv files are supported</p>
            <input
              ref={inputRef}
              type="file"
              accept=".csv,text/csv"
              multiple
              hidden
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = "";
              }}
            />
          </div>

          {files.length > 0 && (
            <>
              <div className="csm-file-stats">
                <span>Total Size: <strong>{formatSize(totalSize)}</strong></span>
                <button className="csm-btn-text" onClick={() => setFiles([])}>Clear all</button>
              </div>

              <div className="csm-file-list">
                {files.map((file, index) => (
                  <div key={`${file.name}-${index}`} className="csm-file-item">
                    <div className="csm-file-icon">
                      <IconFile />
                    </div>
                    <div className="csm-file-details">
                      <strong title={file.name}>{file.name}</strong>
                      <span>{formatSize(file.size)}</span>
                    </div>
                    <div className="csm-file-actions">
                      <button
                        onClick={() => moveFile(index, -1)}
                        disabled={index === 0}
                        title="Move up"
                      >
                        ↑
                      </button>
                      <button
                        onClick={() => moveFile(index, 1)}
                        disabled={index === files.length - 1}
                        title="Move down"
                      >
                        ↓
                      </button>
                      <button onClick={() => removeFile(index)} className="csm-remove-btn" title="Remove">
                        <IconTrash />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>

        {/* Right Column - Settings */}
        <section className="csm-card">
          <div className="csm-section-head">
            <h2>2. Merge Settings</h2>
          </div>

          <div className="csm-setting-group">
            <label className="csm-label">Merge Strategy</label>
            <div className="csm-radio-group">
              <label className={`csm-radio-card ${mergeMode === "combine" ? "is-active" : ""}`}>
                <input
                  type="radio"
                  name="mergeMode"
                  checked={mergeMode === "combine"}
                  onChange={() => { setMergeMode("combine"); clearResult(); }}
                />
                <div className="csm-radio-content">
                  <div className="csm-radio-icon">{mergeMode === "combine" && <IconCheck />}</div>
                  <div>
                    <strong>Combine all columns</strong>
                    <p>Safely merges files with different headers.</p>
                  </div>
                </div>
              </label>

              <label className={`csm-radio-card ${mergeMode === "first" ? "is-active" : ""}`}>
                <input
                  type="radio"
                  name="mergeMode"
                  checked={mergeMode === "first"}
                  onChange={() => { setMergeMode("first"); clearResult(); }}
                />
                <div className="csm-radio-content">
                  <div className="csm-radio-icon">{mergeMode === "first" && <IconCheck />}</div>
                  <div>
                    <strong>Use first file's structure</strong>
                    <p>All files must share the exact same columns.</p>
                  </div>
                </div>
              </label>
            </div>
          </div>

          <div className="csm-setting-group">
            <button 
              className="csm-disclosure" 
              onClick={() => setShowAdvanced(!showAdvanced)}
            >
              <span>Advanced Options</span>
              <IconChevron open={showAdvanced} />
            </button>

            {showAdvanced && (
              <div className="csm-advanced-panel">
                <label className="csm-checkbox-row">
                  <input
                    type="checkbox"
                    checked={includeSourceFile}
                    onChange={(e) => setIncludeSourceFile(e.target.checked)}
                  />
                  <div>
                    <strong>Add "Source File" column</strong>
                    <p>Track which file each row originated from.</p>
                  </div>
                </label>

                <label className="csm-checkbox-row">
                  <input
                    type="checkbox"
                    checked={removeDuplicates}
                    onChange={(e) => setRemoveDuplicates(e.target.checked)}
                  />
                  <div>
                    <strong>Remove duplicate rows</strong>
                    <p>Automatically drop exact duplicates from the final file.</p>
                  </div>
                </label>

                <div className="csm-field">
                  <label>Output Delimiter</label>
                  <select value={delimiter} onChange={(e) => setDelimiter(e.target.value as DelimiterOption)}>
                    <option value=",">Comma (,)</option>
                    <option value=";">Semicolon (;)</option>
                    <option value="\t">Tab (\t)</option>
                  </select>
                </div>
              </div>
            )}
          </div>

          <div className="csm-setting-group">
            <label className="csm-label" htmlFor="outputName">Output Filename</label>
            <div className="csm-input-with-icon">
              <input
                id="outputName"
                type="text"
                value={outputName}
                onChange={(e) => setOutputName(e.target.value)}
                placeholder="merged-data.csv"
              />
              <span>.csv</span>
            </div>
          </div>

          {error && <div className="csm-alert csm-alert-error">{error}</div>}
          {status && <div className="csm-alert csm-alert-success">{status}</div>}

          {isMerging && (
            <div className="csm-progress-wrap">
              <div className="csm-progress-bar">
                <div className="csm-progress-fill" style={{ width: `${progress}%` }} />
              </div>
              <span className="csm-progress-text">Processing... {progress}%</span>
            </div>
          )}

          <button
            className="csm-btn csm-btn-primary csm-merge-btn"
            onClick={mergeFiles}
            disabled={files.length < 2 || isMerging}
          >
            {isMerging ? "Merging..." : "Merge CSV Files"}
          </button>
        </section>
      </div>

      {/* Result / Preview Section */}
      {mergedRows.length > 0 && (
        <section className="csm-card csm-result-card">
          <div className="csm-result-header">
            <div>
              <h2>3. Preview & Download</h2>
              <p>{mergedRows.length.toLocaleString()} total rows found.</p>
            </div>
            <button className="csm-btn csm-btn-primary" onClick={downloadCSV}>
              <IconDownload /> Download
            </button>
          </div>

          <div className="csm-column-toggles">
            <span className="csm-column-toggle-label">Include Columns:</span>
            <div className="csm-column-chips">
              {allHeaders.map(header => (
                <label 
                  key={header} 
                  className={`csm-chip ${selectedHeaders.has(header) ? "is-active" : ""}`}
                >
                  <input
                    type="checkbox"
                    checked={selectedHeaders.has(header)}
                    onChange={(e) => {
                      const next = new Set(selectedHeaders);
                      if (e.target.checked) next.add(header);
                      else next.delete(header);
                      setSelectedHeaders(next);
                    }}
                  />
                  {header}
                </label>
              ))}
            </div>
          </div>

          <div className="csm-table-container">
            <table className="csm-table">
              <thead>
                <tr>
                  {activeHeaders.length > 0 ? (
                    activeHeaders.map(h => <th key={h}>{h}</th>)
                  ) : (
                    <th>No columns selected</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row, i) => (
                  <tr key={i}>
                    {activeHeaders.map(h => (
                      <td key={`${i}-${h}`} title={row[h]}>
                        {row[h] || <span className="csm-empty">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {mergedRows.length > previewLimit && (
            <div className="csm-load-more">
              <button 
                className="csm-btn csm-btn-ghost"
                onClick={() => setPreviewLimit(prev => prev + 50)}
              >
                Load 50 more rows
              </button>
              <span>Showing {previewLimit} of {mergedRows.length.toLocaleString()} rows</span>
            </div>
          )}
        </section>
      )}

      {/* ------------------------------ styles ------------------------------ */}
      <style jsx>{`
        .csm-root {
          --primary: #ff5a1f;
          --primary-2: #e64a14;
          --primary-soft: #fff2ec;
          --primary-border: #ffd8c7;
          --ink: #111827;
          --ink-soft: #374151;
          --muted: #6b7280;
          --line: #e5e7eb;
          --line-strong: #d1d5db;
          --surface: #f9fafb;
          --white: #ffffff;
          
          position: relative;
          width: 100%;
          padding: 24px;
          font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          color: var(--ink);
          box-sizing: border-box;
        }

        .csm-glow {
          position: absolute;
          top: -100px;
          right: -100px;
          width: 400px;
          height: 400px;
          background: radial-gradient(circle, rgba(255, 90, 31, 0.12) 0%, rgba(255, 90, 31, 0) 70%);
          pointer-events: none;
          z-index: -1;
        }

        .csm-header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          margin-bottom: 24px;
        }

        .csm-header-left {
          display: flex;
          gap: 16px;
          align-items: center;
        }

        .csm-logo {
          display: grid;
          place-items: center;
          width: 48px;
          height: 48px;
          border-radius: 14px;
          color: var(--white);
          background: linear-gradient(135deg, var(--primary) 0%, var(--primary-2) 100%);
          box-shadow: 0 10px 20px -10px rgba(230, 74, 20, 0.8);
        }

        .csm-title {
          margin: 0 0 4px;
          font-size: 22px;
          font-weight: 800;
          letter-spacing: -0.02em;
        }

        .csm-subtitle {
          margin: 0;
          font-size: 14px;
          color: var(--muted);
        }

        .csm-header-right {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .csm-pill {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 6px 12px;
          border-radius: 999px;
          background: var(--primary-soft);
          color: var(--primary-2);
          font-size: 12px;
          font-weight: 700;
        }

        .csm-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: var(--primary);
        }

        .csm-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 24px;
          align-items: start;
        }

        .csm-card {
          padding: 24px;
          background: var(--white);
          border: 1px solid var(--line);
          border-radius: 20px;
          box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.02), 0 2px 4px -2px rgba(0, 0, 0, 0.02);
        }

        .csm-section-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 20px;
        }

        .csm-section-head h2 {
          margin: 0;
          font-size: 16px;
          font-weight: 700;
        }

        .csm-badge {
          padding: 4px 10px;
          border-radius: 8px;
          background: var(--surface);
          color: var(--muted);
          font-size: 12px;
          font-weight: 600;
        }

        /* ---------------------------- Dropzone ---------------------------- */
        .csm-dropzone {
          display: flex;
          flex-direction: column;
          align-items: center;
          padding: 40px 20px;
          border: 2px dashed var(--primary-border);
          border-radius: 16px;
          background: #fffcfb;
          text-align: center;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .csm-dropzone:hover {
          border-color: var(--primary);
          background: var(--primary-soft);
        }

        .csm-drop-icon {
          display: grid;
          place-items: center;
          width: 56px;
          height: 56px;
          margin-bottom: 16px;
          border-radius: 50%;
          background: var(--white);
          color: var(--primary);
          box-shadow: 0 4px 12px rgba(255, 90, 31, 0.15);
        }

        .csm-dropzone h3 {
          margin: 0 0 6px;
          font-size: 15px;
          font-weight: 700;
          color: var(--ink-soft);
        }

        .csm-dropzone p {
          margin: 0;
          font-size: 13px;
          color: var(--muted);
        }

        /* ---------------------------- File List --------------------------- */
        .csm-file-stats {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin: 20px 0 12px;
          font-size: 13px;
          color: var(--muted);
        }

        .csm-btn-text {
          background: none;
          border: none;
          color: #b42318;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
          padding: 0;
        }

        .csm-btn-text:hover {
          text-decoration: underline;
        }

        .csm-file-list {
          display: grid;
          gap: 8px;
          max-height: 380px;
          overflow-y: auto;
          padding-right: 4px;
        }

        .csm-file-list::-webkit-scrollbar {
          width: 6px;
        }
        .csm-file-list::-webkit-scrollbar-thumb {
          background: var(--line-strong);
          border-radius: 4px;
        }

        .csm-file-item {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 10px 14px;
          border: 1px solid var(--line);
          border-radius: 12px;
          background: var(--white);
          transition: border-color 0.2s;
        }

        .csm-file-item:hover {
          border-color: var(--primary-border);
        }

        .csm-file-icon {
          display: grid;
          place-items: center;
          width: 36px;
          height: 36px;
          flex-shrink: 0;
          border-radius: 10px;
          background: var(--primary-soft);
          color: var(--primary);
        }

        .csm-file-details {
          display: flex;
          flex-direction: column;
          flex: 1;
          min-width: 0;
          gap: 2px;
        }

        .csm-file-details strong {
          font-size: 13px;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .csm-file-details span {
          font-size: 11px;
          color: var(--muted);
        }

        .csm-file-actions {
          display: flex;
          gap: 4px;
        }

        .csm-file-actions button {
          display: grid;
          place-items: center;
          width: 28px;
          height: 28px;
          border: 1px solid var(--line);
          border-radius: 8px;
          background: var(--white);
          color: var(--ink-soft);
          font-size: 14px;
          cursor: pointer;
          transition: all 0.15s;
        }

        .csm-file-actions button:hover:not(:disabled) {
          border-color: var(--line-strong);
          background: var(--surface);
        }

        .csm-file-actions button:disabled {
          opacity: 0.3;
          cursor: not-allowed;
        }

        .csm-remove-btn:hover {
          color: #b42318;
          border-color: #fcd3cf;
          background: #fff0f0;
        }

        /* ---------------------------- Settings ---------------------------- */
        .csm-setting-group {
          margin-bottom: 20px;
        }

        .csm-label {
          display: block;
          font-size: 13px;
          font-weight: 700;
          color: var(--ink-soft);
          margin-bottom: 10px;
        }

        .csm-radio-group {
          display: grid;
          gap: 10px;
        }

        .csm-radio-card {
          display: block;
          padding: 14px;
          border: 1px solid var(--line);
          border-radius: 12px;
          cursor: pointer;
          transition: all 0.2s;
        }

        .csm-radio-card:hover {
          background: var(--surface);
        }

        .csm-radio-card.is-active {
          border-color: var(--primary);
          background: var(--primary-soft);
        }

        .csm-radio-card input {
          display: none;
        }

        .csm-radio-content {
          display: flex;
          gap: 12px;
          align-items: flex-start;
        }

        .csm-radio-icon {
          display: grid;
          place-items: center;
          width: 20px;
          height: 20px;
          flex-shrink: 0;
          margin-top: 2px;
          border: 2px solid var(--line-strong);
          border-radius: 50%;
          background: var(--white);
          color: var(--white);
          transition: all 0.2s;
        }

        .csm-radio-card.is-active .csm-radio-icon {
          border-color: var(--primary);
          background: var(--primary);
        }

        .csm-radio-content strong {
          display: block;
          font-size: 14px;
          margin-bottom: 2px;
        }

        .csm-radio-content p {
          margin: 0;
          font-size: 12px;
          color: var(--muted);
          line-height: 1.4;
        }

        .csm-disclosure {
          display: flex;
          justify-content: space-between;
          align-items: center;
          width: 100%;
          padding: 12px 14px;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--white);
          color: var(--ink-soft);
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
        }

        .csm-disclosure:hover {
          background: var(--surface);
        }

        .csm-advanced-panel {
          margin-top: 12px;
          padding: 16px;
          border: 1px solid var(--line);
          border-radius: 12px;
          background: var(--surface);
        }

        .csm-checkbox-row {
          display: flex;
          gap: 12px;
          align-items: flex-start;
          margin-bottom: 16px;
          cursor: pointer;
        }

        .csm-checkbox-row input {
          width: 16px;
          height: 16px;
          margin-top: 2px;
          accent-color: var(--primary);
        }

        .csm-checkbox-row strong {
          display: block;
          font-size: 13px;
          margin-bottom: 2px;
        }

        .csm-checkbox-row p {
          margin: 0;
          font-size: 12px;
          color: var(--muted);
        }

        .csm-field label {
          display: block;
          font-size: 12px;
          font-weight: 600;
          margin-bottom: 6px;
          color: var(--ink-soft);
        }

        .csm-field select {
          width: 100%;
          padding: 10px;
          border: 1px solid var(--line-strong);
          border-radius: 8px;
          background: var(--white);
          font-size: 13px;
          outline: none;
        }

        .csm-field select:focus {
          border-color: var(--primary);
        }

        .csm-input-with-icon {
          position: relative;
          display: flex;
          align-items: center;
        }

        .csm-input-with-icon input {
          width: 100%;
          padding: 12px 50px 12px 14px;
          border: 1px solid var(--line-strong);
          border-radius: 10px;
          font-size: 14px;
          outline: none;
        }

        .csm-input-with-icon input:focus {
          border-color: var(--primary);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.1);
        }

        .csm-input-with-icon span {
          position: absolute;
          right: 14px;
          color: var(--muted);
          font-size: 13px;
          pointer-events: none;
        }

        /* ---------------------------- Buttons ----------------------------- */
        .csm-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 8px;
          padding: 10px 18px;
          border: 1px solid transparent;
          border-radius: 10px;
          font-size: 14px;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.2s;
        }

        .csm-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        .csm-btn-primary {
          background: linear-gradient(135deg, var(--primary) 0%, var(--primary-2) 100%);
          color: var(--white);
          box-shadow: 0 4px 12px rgba(230, 74, 20, 0.3);
        }

        .csm-btn-primary:hover:not(:disabled) {
          transform: translateY(-1px);
          box-shadow: 0 6px 16px rgba(230, 74, 20, 0.4);
        }

        .csm-btn-ghost {
          background: var(--white);
          border-color: var(--line-strong);
          color: var(--ink-soft);
        }

        .csm-btn-ghost:hover:not(:disabled) {
          background: var(--surface);
        }

        .csm-merge-btn {
          width: 100%;
          padding: 14px;
          font-size: 15px;
          margin-top: 10px;
        }

        /* ---------------------------- Progress ---------------------------- */
        .csm-progress-wrap {
          margin-top: 16px;
        }

        .csm-progress-bar {
          height: 8px;
          border-radius: 999px;
          background: var(--line);
          overflow: hidden;
        }

        .csm-progress-fill {
          height: 100%;
          background: linear-gradient(90deg, var(--primary) 0%, var(--primary-2) 100%);
          transition: width 0.2s ease;
        }

        .csm-progress-text {
          display: block;
          margin-top: 6px;
          font-size: 12px;
          color: var(--muted);
          text-align: right;
        }

        /* ----------------------------- Alerts ----------------------------- */
        .csm-alert {
          margin-top: 16px;
          padding: 12px 14px;
          border-radius: 10px;
          font-size: 13px;
          line-height: 1.5;
        }

        .csm-alert-error {
          background: #fff3f2;
          color: #b42318;
          border: 1px solid #f8d7d3;
        }

        .csm-alert-success {
          background: #f1fbf4;
          color: #18743a;
          border: 1px solid #cbead6;
        }

        /* ----------------------------- Result ----------------------------- */
        .csm-result-card {
          margin-top: 24px;
        }

        .csm-result-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 20px;
        }

        .csm-result-header h2 {
          margin: 0 0 4px;
          font-size: 18px;
          font-weight: 800;
        }

        .csm-result-header p {
          margin: 0;
          font-size: 13px;
          color: var(--muted);
        }

        .csm-column-toggles {
          display: flex;
          align-items: flex-start;
          gap: 16px;
          padding: 16px;
          border-radius: 12px;
          background: var(--surface);
          margin-bottom: 16px;
        }

        .csm-column-toggle-label {
          font-size: 13px;
          font-weight: 700;
          color: var(--ink-soft);
          white-space: nowrap;
          margin-top: 4px;
        }

        .csm-column-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .csm-chip {
          display: inline-flex;
          align-items: center;
          padding: 6px 12px;
          border: 1px solid var(--line-strong);
          border-radius: 8px;
          background: var(--white);
          font-size: 12px;
          font-weight: 500;
          color: var(--ink-soft);
          cursor: pointer;
          user-select: none;
          transition: all 0.15s;
        }

        .csm-chip input {
          display: none;
        }

        .csm-chip.is-active {
          border-color: var(--primary);
          background: var(--primary-soft);
          color: var(--primary-2);
          font-weight: 700;
        }

        .csm-table-container {
          border: 1px solid var(--line);
          border-radius: 12px;
          overflow: auto;
          max-height: 450px;
        }

        .csm-table {
          width: 100%;
          border-collapse: collapse;
          text-align: left;
          font-size: 13px;
        }

        .csm-table th {
          position: sticky;
          top: 0;
          background: var(--surface);
          padding: 12px 16px;
          font-weight: 700;
          color: var(--ink-soft);
          border-bottom: 1px solid var(--line-strong);
          white-space: nowrap;
          z-index: 10;
        }

        .csm-table td {
          padding: 12px 16px;
          border-bottom: 1px solid var(--line);
          color: var(--ink-soft);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          max-width: 250px;
        }

        .csm-table tr:last-child td {
          border-bottom: none;
        }

        .csm-table tr:hover td {
          background: #fafbfc;
        }

        .csm-empty {
          color: var(--line-strong);
        }

        .csm-load-more {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 8px;
          margin-top: 16px;
        }

        .csm-load-more span {
          font-size: 12px;
          color: var(--muted);
        }

        /* ---------------------------- Overlays ---------------------------- */
        .csm-drag-overlay {
          position: fixed;
          inset: 0;
          z-index: 9999;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          background: rgba(255, 255, 255, 0.9);
          backdrop-filter: blur(4px);
          color: var(--primary);
          border: 4px dashed var(--primary);
          border-radius: 20px;
          margin: 20px;
        }

        .csm-drag-overlay h2 {
          margin: 16px 0 8px;
          font-size: 24px;
          font-weight: 800;
        }

        .csm-drag-overlay p {
          margin: 0;
          color: var(--muted);
          font-size: 15px;
        }

        /* ---------------------------- Responsive -------------------------- */
        @media (max-width: 900px) {
          .csm-grid {
            grid-template-columns: 1fr;
          }
        }

        @media (max-width: 600px) {
          .csm-root {
            padding: 16px;
          }
          .csm-header {
            flex-direction: column;
            gap: 16px;
          }
          .csm-header-right {
            width: 100%;
            justify-content: space-between;
          }
          .csm-result-header {
            flex-direction: column;
            align-items: flex-start;
            gap: 16px;
          }
          .csm-result-header button {
            width: 100%;
          }
          .csm-column-toggles {
            flex-direction: column;
          }
        }
      `}</style>
    </div>
  );
}