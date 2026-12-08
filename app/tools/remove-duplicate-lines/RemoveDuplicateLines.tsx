"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

type WhitespaceMode = "preserve" | "trim" | "collapse" | "strip";
type UnicodeForm = "none" | "NFC" | "NFD" | "NFKC" | "NFKD";
type KeepMode = "first" | "last";
type SortMode =
  | "none"
  | "reverse"
  | "asc"
  | "desc"
  | "length-asc"
  | "length-desc"
  | "shuffle";
type LineEnding = "lf" | "crlf";

const SAMPLE = `Apple
banana
  Apple
Cherry
banana  
dates
Cherry
Elderberry
apple
Fig
  dates
Grape
grape
   Cherry
Honeydew
Fig
`;

const STYLES = `
.dup-root{
  --dup-brand:#ff5a1f;
  --dup-brand-2:#e64a14;
  --dup-brand-soft:rgba(255,90,31,.10);
  --dup-brand-line:rgba(255,90,31,.25);
  --dup-ring:rgba(255,90,31,.18);
  --dup-ink:#1e1713;
  --dup-ink-2:#4b4038;
  --dup-muted:#7a6f66;
  --dup-line:#eee4dc;
  --dup-line-2:#e2d5ca;
  --dup-surface:#ffffff;
  --dup-surface-2:#fdf8f4;
  --dup-radius:18px;
  display:flex;flex-direction:column;gap:16px;
  color:var(--dup-ink);font-size:14px;line-height:1.5;
}
.dup-root *{box-sizing:border-box;}

/* ---------- hero ---------- */
.dup-hero{
  display:flex;flex-wrap:wrap;gap:18px;align-items:center;justify-content:space-between;
  padding:20px 22px;border-radius:22px;
  background:
    radial-gradient(120% 140% at 0% 0%, rgba(255,90,31,.16) 0%, rgba(230,74,20,.05) 45%, rgba(255,255,255,0) 72%),
    var(--dup-surface);
  border:1px solid var(--dup-brand-line);
  box-shadow:0 18px 44px -36px rgba(230,74,20,.9);
}
.dup-hero-text{min-width:260px;flex:1 1 420px;}
.dup-eyebrow{
  font-size:11px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;
  color:var(--dup-brand-2);
}
.dup-hero-title{margin:6px 0 0;font-size:22px;line-height:1.2;font-weight:800;letter-spacing:-.02em;}
.dup-hero-sub{margin:8px 0 0;max-width:62ch;color:var(--dup-muted);font-size:13px;}
.dup-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;}
.dup-chip{
  display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;
  background:var(--dup-brand-soft);color:var(--dup-brand-2);
  font-size:11.5px;font-weight:700;border:1px solid var(--dup-brand-line);
}
.dup-hero-actions{display:flex;flex-wrap:wrap;gap:8px;}

/* ---------- buttons ---------- */
.dup-btn{
  display:inline-flex;align-items:center;justify-content:center;gap:8px;
  height:40px;padding:0 16px;border-radius:12px;
  font-size:13.5px;font-weight:650;font-family:inherit;
  border:1px solid transparent;cursor:pointer;white-space:nowrap;
  transition:transform .12s ease, box-shadow .18s ease, background .18s ease, border-color .18s ease, color .18s ease;
}
.dup-btn:active:not(:disabled){transform:translateY(1px);}
.dup-btn:disabled{opacity:.45;cursor:not-allowed;box-shadow:none;transform:none;}
.dup-btn:focus-visible{outline:none;box-shadow:0 0 0 3px rgba(255,90,31,.38);}
.dup-btn-primary{
  background:linear-gradient(135deg,var(--dup-brand),var(--dup-brand-2));
  color:#fff;box-shadow:0 10px 22px -12px rgba(230,74,20,.9);
}
.dup-btn-primary:hover:not(:disabled){box-shadow:0 14px 28px -12px rgba(230,74,20,.95);}
.dup-btn-ghost{background:var(--dup-surface);border-color:var(--dup-line-2);color:var(--dup-ink-2);}
.dup-btn-ghost:hover:not(:disabled){border-color:var(--dup-brand-line);color:var(--dup-brand-2);background:var(--dup-brand-soft);}
.dup-mini{
  display:inline-flex;align-items:center;justify-content:center;gap:6px;
  height:30px;padding:0 10px;border-radius:9px;
  font-size:12px;font-weight:650;font-family:inherit;cursor:pointer;
  border:1px solid var(--dup-line-2);background:var(--dup-surface);color:var(--dup-ink-2);
  transition:border-color .16s, color .16s, background .16s;
}
.dup-mini:hover:not(:disabled){border-color:var(--dup-brand-line);color:var(--dup-brand-2);background:var(--dup-brand-soft);}
.dup-mini:disabled{opacity:.45;cursor:not-allowed;}
.dup-mini:focus-visible{outline:none;box-shadow:0 0 0 3px rgba(255,90,31,.3);}

/* ---------- stats ---------- */
.dup-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:10px;}
.dup-stat{
  background:var(--dup-surface);border:1px solid var(--dup-line);border-radius:14px;
  padding:10px 12px;box-shadow:0 1px 2px rgba(30,23,19,.04);
}
.dup-stat-value{font-size:19px;font-weight:750;letter-spacing:-.02em;font-variant-numeric:tabular-nums;line-height:1.2;}
.dup-stat-label{
  margin-top:3px;font-size:10.5px;font-weight:700;letter-spacing:.08em;
  text-transform:uppercase;color:var(--dup-muted);
}
.dup-stat.is-brand .dup-stat-value{color:var(--dup-brand-2);}

/* ---------- cards / layout ---------- */
.dup-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:start;}
@media (max-width:900px){.dup-grid{grid-template-columns:1fr;}}
.dup-card{
  background:var(--dup-surface);border:1px solid var(--dup-line);border-radius:var(--dup-radius);
  padding:16px;display:flex;flex-direction:column;gap:12px;
  box-shadow:0 1px 2px rgba(30,23,19,.04), 0 16px 34px -30px rgba(30,23,19,.45);
}
.dup-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;}
.dup-card-head h3{margin:0;font-size:14.5px;font-weight:750;letter-spacing:-.01em;display:flex;align-items:center;gap:8px;}
.dup-card-tools{display:flex;flex-wrap:wrap;gap:6px;align-items:center;}
.dup-hint{font-size:12px;color:var(--dup-muted);font-weight:600;}
.dup-badge{
  display:inline-flex;align-items:center;justify-content:center;min-width:20px;height:20px;
  padding:0 6px;border-radius:999px;font-size:11px;font-weight:800;
  background:var(--dup-brand-soft);color:var(--dup-brand-2);border:1px solid var(--dup-brand-line);
}

/* ---------- inputs ---------- */
.dup-input,.dup-select,.dup-textarea{
  width:100%;border:1px solid var(--dup-line-2);background:var(--dup-surface);
  border-radius:12px;padding:10px 12px;font-size:13.5px;font-family:inherit;
  color:var(--dup-ink);outline:none;
  transition:border-color .16s ease, box-shadow .16s ease;
}
.dup-input:focus,.dup-select:focus,.dup-textarea:focus{
  border-color:var(--dup-brand);box-shadow:0 0 0 3px var(--dup-ring);
}
.dup-textarea{
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  font-size:13px;line-height:1.6;resize:vertical;min-height:280px;
}
.dup-textarea::placeholder{color:#b3a69b;}
.dup-select{appearance:none;background-image:linear-gradient(45deg,transparent 50%,#9b8e84 50%),linear-gradient(135deg,#9b8e84 50%,transparent 50%);background-position:calc(100% - 18px) 18px,calc(100% - 13px) 18px;background-size:5px 5px,5px 5px;background-repeat:no-repeat;padding-right:34px;cursor:pointer;}
.dup-field{display:flex;flex-direction:column;gap:6px;min-width:0;}
.dup-field > span{
  font-size:11px;font-weight:750;letter-spacing:.07em;text-transform:uppercase;color:var(--dup-muted);
}
.dup-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px;}
.dup-subpanel{
  display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px;
  padding:12px;border-radius:14px;background:var(--dup-surface-2);border:1px dashed var(--dup-line-2);
}
.dup-inline{display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap;}

/* ---------- switches ---------- */
.dup-switch-row{
  display:flex;flex-wrap:wrap;gap:12px 22px;padding:12px 14px;border-radius:14px;
  background:var(--dup-surface-2);border:1px dashed var(--dup-line-2);
}
.dup-switch{display:inline-flex;align-items:center;gap:9px;cursor:pointer;user-select:none;font-size:12.5px;font-weight:650;color:var(--dup-ink-2);}
.dup-switch input{position:absolute;opacity:0;width:0;height:0;}
.dup-switch-track{
  position:relative;flex:none;width:38px;height:22px;border-radius:999px;background:#e3dcd6;
  transition:background .18s ease, box-shadow .18s ease;
}
.dup-switch-knob{
  position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;
  box-shadow:0 1px 3px rgba(0,0,0,.22);transition:transform .18s ease;
}
.dup-switch input:checked + .dup-switch-track{background:linear-gradient(135deg,var(--dup-brand),var(--dup-brand-2));}
.dup-switch input:checked + .dup-switch-track .dup-switch-knob{transform:translateX(16px);}
.dup-switch input:focus-visible + .dup-switch-track{box-shadow:0 0 0 3px rgba(255,90,31,.32);}

/* ---------- presets ---------- */
.dup-presets{display:flex;flex-wrap:wrap;gap:8px;}
.dup-preset{
  padding:7px 12px;border-radius:999px;border:1px solid var(--dup-line-2);background:var(--dup-surface);
  font-size:12.5px;font-weight:650;font-family:inherit;color:var(--dup-ink-2);cursor:pointer;
  transition:border-color .16s, color .16s, background .16s;
}
.dup-preset:hover{border-color:var(--dup-brand);color:var(--dup-brand-2);background:var(--dup-brand-soft);}
.dup-preset:focus-visible{outline:none;box-shadow:0 0 0 3px rgba(255,90,31,.3);}

/* ---------- duplicate inspector ---------- */
.dup-dup-list{
  list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:6px;
  max-height:330px;overflow:auto;
}
.dup-dup-item{
  display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:10px;
  background:var(--dup-surface-2);border:1px solid var(--dup-line);
  font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;
}
.dup-dup-item code{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.dup-count{
  flex:none;font-weight:800;color:#fff;font-size:11px;padding:2px 8px;border-radius:999px;
  background:linear-gradient(135deg,var(--dup-brand),var(--dup-brand-2));
}
.dup-more{font-size:12px;color:var(--dup-muted);font-weight:600;}

/* ---------- messages / misc ---------- */
.dup-msg{
  display:flex;align-items:center;gap:8px;padding:9px 12px;border-radius:10px;
  font-size:12.5px;font-weight:650;
}
.dup-msg.ok{background:rgba(16,185,129,.10);color:#0f7a5a;border:1px solid rgba(16,185,129,.26);}
.dup-msg.err{background:rgba(220,38,38,.09);color:#b42318;border:1px solid rgba(220,38,38,.22);}
.dup-foot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;font-size:12px;color:var(--dup-muted);font-weight:600;}
.dup-drop{transition:border-color .16s ease, background .16s ease, box-shadow .16s ease;}
.dup-drop.is-drag{border-color:var(--dup-brand);background:rgba(255,90,31,.045);box-shadow:inset 0 0 0 3px rgba(255,90,31,.14);}
.dup-hidden{display:none;}
.dup-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0;}
`;

function Stat({
  label,
  value,
  brand = false,
}: {
  label: string;
  value: number | string;
  brand?: boolean;
}) {
  return (
    <div className={`dup-stat${brand ? " is-brand" : ""}`}>
      <div className="dup-stat-value">{value}</div>
      <div className="dup-stat-label">{label}</div>
    </div>
  );
}

export default function RemoveDuplicateLines() {
  const [input, setInput] = useState("");
  const [whitespaceMode, setWhitespaceMode] = useState<WhitespaceMode>("trim");
  const [ignoreCase, setIgnoreCase] = useState(false);
  const [keepBlankLines, setKeepBlankLines] = useState(false);
  const [unicodeForm, setUnicodeForm] = useState<UnicodeForm>("NFC");
  const [keepMode, setKeepMode] = useState<KeepMode>("first");
  const [sortMode, setSortMode] = useState<SortMode>("none");
  const [trimOutput, setTrimOutput] = useState(false);
  const [numbering, setNumbering] = useState(false);
  const [prefix, setPrefix] = useState("");
  const [suffix, setSuffix] = useState("");
  const [lineEnding, setLineEnding] = useState<LineEnding>("lf");
  const [includePattern, setIncludePattern] = useState("");
  const [excludePattern, setExcludePattern] = useState("");
  const [minLength, setMinLength] = useState("");
  const [maxLength, setMaxLength] = useState("");
  const [byColumn, setByColumn] = useState(false);
  const [delimiter, setDelimiter] = useState(",");
  const [column, setColumn] = useState("1");
  const [shuffleSeed, setShuffleSeed] = useState(0);
  const [showDuplicates, setShowDuplicates] = useState(true);
  const [dragActive, setDragActive] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  /* ------------------------------------------------------------------ */
  /* core engine                                                        */
  /* ------------------------------------------------------------------ */
  const computed = useMemo(() => {
    const rawLines = input.length > 0 ? input.split(/\r\n|\r|\n/) : [];
    const totalLines = rawLines.length;

    const compile = (pattern: string): { re: RegExp | null; error: string } => {
      if (!pattern.trim()) return { re: null, error: "" };
      try {
        return { re: new RegExp(pattern, ignoreCase ? "iu" : "u"), error: "" };
      } catch {
        return { re: null, error: "A filter pattern is not a valid regular expression." };
      }
    };

    const include = compile(includePattern);
    const exclude = compile(excludePattern);
    const patternError = include.error || exclude.error;

    const rawMin = minLength.trim() === "" ? null : Number(minLength);
    const rawMax = maxLength.trim() === "" ? null : Number(maxLength);
    const safeMin = rawMin !== null && Number.isFinite(rawMin) && rawMin >= 0 ? rawMin : null;
    const safeMax = rawMax !== null && Number.isFinite(rawMax) && rawMax >= 0 ? rawMax : null;

    const columnIndex = Number.parseInt(column, 10);

    const buildKey = (line: string): string => {
      let key = line;

      if (byColumn && delimiter !== "" && Number.isFinite(columnIndex) && columnIndex !== 0) {
        const parts = key.split(delimiter);
        const idx = columnIndex > 0 ? columnIndex - 1 : parts.length + columnIndex;
        const picked = parts[idx];
        if (typeof picked === "string") key = picked;
      }

      if (whitespaceMode === "trim") key = key.trim();
      else if (whitespaceMode === "collapse") key = key.trim().replace(/\s+/gu, " ");
      else if (whitespaceMode === "strip") key = key.replace(/\s+/gu, "");

      if (unicodeForm !== "none") key = key.normalize(unicodeForm);
      if (ignoreCase) key = key.toLocaleLowerCase();

      return key;
    };

    const candidates: { raw: string; index: number }[] = [];
    let blankLines = 0;
    let filteredOut = 0;

    for (let i = 0; i < rawLines.length; i += 1) {
      const raw = rawLines[i];
      const isBlank = raw.trim() === "";

      if (isBlank) {
        blankLines += 1;
        if (!keepBlankLines) continue;
      }

      if (exclude.re && exclude.re.test(raw)) {
        filteredOut += 1;
        continue;
      }
      if (include.re && !include.re.test(raw)) {
        filteredOut += 1;
        continue;
      }

      const length = raw.trim().length;
      if (safeMin !== null && length < safeMin) {
        filteredOut += 1;
        continue;
      }
      if (safeMax !== null && length > safeMax) {
        filteredOut += 1;
        continue;
      }

      candidates.push({ raw, index: i });
    }

    const seen = new Map<string, { raw: string; index: number; count: number }>();

    for (const item of candidates) {
      const key = buildKey(item.raw);
      const existing = seen.get(key);
      if (existing) {
        existing.count += 1;
        if (keepMode === "last") existing.raw = item.raw;
      } else {
        seen.set(key, { raw: item.raw, index: item.index, count: 1 });
      }
    }

    const groups = Array.from(seen.values());
    const uniqueCount = groups.length;
    const duplicatesRemoved = Math.max(0, candidates.length - uniqueCount);

    const duplicates = groups
      .filter((group) => group.count > 1)
      .sort((a, b) => b.count - a.count || a.raw.localeCompare(b.raw));

    const ordered = groups.map((group) => group.raw);

    if (sortMode === "reverse") {
      ordered.reverse();
    } else if (sortMode === "asc" || sortMode === "desc") {
      const dir = sortMode === "asc" ? 1 : -1;
      ordered.sort(
        (a, b) =>
          dir *
          a.localeCompare(b, undefined, {
            numeric: true,
            sensitivity: ignoreCase ? "base" : "variant",
          }),
      );
    } else if (sortMode === "length-asc" || sortMode === "length-desc") {
      const dir = sortMode === "length-asc" ? 1 : -1;
      ordered.sort((a, b) => dir * (a.length - b.length) || a.localeCompare(b));
    } else if (sortMode === "shuffle") {
      let seed = (shuffleSeed + 1) * 2654435761 % 4294967296;
      const rand = () => {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
      };
      for (let i = ordered.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rand() * (i + 1));
        const tmp = ordered[i];
        ordered[i] = ordered[j];
        ordered[j] = tmp;
      }
    }

    let lines = ordered;
    if (trimOutput) lines = lines.map((line) => line.trim());
    if (prefix) lines = lines.map((line) => prefix + line);
    if (suffix) lines = lines.map((line) => line + suffix);
    if (numbering) lines = lines.map((line, i) => `${i + 1}. ${line}`);

    const separator = lineEnding === "crlf" ? "\r\n" : "\n";
    const output = lines.join(separator);

    return {
      output,
      totalLines,
      blankLines,
      filteredOut,
      uniqueCount,
      duplicatesRemoved,
      outputChars: output.length,
      duplicates,
      patternError,
    };
  }, [
    input,
    whitespaceMode,
    ignoreCase,
    keepBlankLines,
    unicodeForm,
    keepMode,
    sortMode,
    trimOutput,
    numbering,
    prefix,
    suffix,
    lineEnding,
    includePattern,
    excludePattern,
    minLength,
    maxLength,
    byColumn,
    delimiter,
    column,
    shuffleSeed,
  ]);

  const { output, duplicates, patternError } = computed;

  /* ------------------------------------------------------------------ */
  /* message auto-dismiss                                               */
  /* ------------------------------------------------------------------ */
  useEffect(() => {
    if (!message && !error) return undefined;
    const timer = window.setTimeout(() => {
      setMessage("");
      setError("");
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [message, error]);

  /* ------------------------------------------------------------------ */
  /* actions                                                            */
  /* ------------------------------------------------------------------ */
  async function copyText(text: string, label: string) {
    setMessage("");
    setError("");
    if (!text) {
      setError("There is nothing to copy yet.");
      return;
    }
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const helper = document.createElement("textarea");
        helper.value = text;
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        document.body.appendChild(helper);
        helper.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(helper);
        if (!ok) throw new Error("Clipboard access is unavailable in this browser.");
      }
      setMessage(label);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not copy to clipboard.");
    }
  }

  function downloadText(text: string, filename: string) {
    setMessage("");
    setError("");
    if (!text) {
      setError("There is nothing to download yet.");
      return;
    }
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function duplicateReport() {
    return duplicates
      .map((group) => `${group.count}× ${group.raw || "(blank line)"}`)
      .join("\n");
  }

  function readFile(file: File) {
    if (file.size > 8 * 1024 * 1024) {
      setError("That file is larger than 8 MB. Please split it first.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setInput(String(reader.result ?? ""));
      setMessage(`Loaded ${file.name}.`);
      setError("");
    };
    reader.onerror = () => setError("Could not read that file.");
    reader.readAsText(file);
  }

  function reset() {
    setInput("");
    setWhitespaceMode("trim");
    setIgnoreCase(false);
    setKeepBlankLines(false);
    setUnicodeForm("NFC");
    setKeepMode("first");
    setSortMode("none");
    setTrimOutput(false);
    setNumbering(false);
    setPrefix("");
    setSuffix("");
    setLineEnding("lf");
    setIncludePattern("");
    setExcludePattern("");
    setMinLength("");
    setMaxLength("");
    setByColumn(false);
    setDelimiter(",");
    setColumn("1");
    setShuffleSeed(0);
    setMessage("");
    setError("");
  }

  function applyPreset(preset: "clean" | "exact" | "alphabetical" | "csv" | "defaults") {
    setMessage("");
    setError("");
    if (preset === "clean") {
      setWhitespaceMode("trim");
      setIgnoreCase(true);
      setUnicodeForm("NFC");
      setKeepBlankLines(false);
      setTrimOutput(true);
      setSortMode("none");
      setMessage("Preset applied: clean & case-insensitive.");
    } else if (preset === "exact") {
      setWhitespaceMode("preserve");
      setIgnoreCase(false);
      setUnicodeForm("none");
      setKeepBlankLines(false);
      setTrimOutput(false);
      setSortMode("none");
      setMessage("Preset applied: strict exact match.");
    } else if (preset === "alphabetical") {
      setWhitespaceMode("trim");
      setTrimOutput(true);
      setSortMode("asc");
      setMessage("Preset applied: A → Z sorted unique list.");
    } else if (preset === "csv") {
      setByColumn(true);
      setDelimiter(",");
      setColumn("1");
      setWhitespaceMode("trim");
      setTrimOutput(true);
      setMessage("Preset applied: deduplicate by CSV column 1.");
    } else {
      reset();
    }
  }

  const lineEndLabel = lineEnding === "crlf" ? "CRLF" : "LF";

  /* ------------------------------------------------------------------ */
  /* render                                                             */
  /* ------------------------------------------------------------------ */
  return (
    <ToolShell title="Remove Duplicate Lines" onReset={reset} wide>
      <div className="dup-root">
        <style>{STYLES}</style>

        {/* hero */}
        <section className="dup-hero">
          <div className="dup-hero-text">
            <span className="dup-eyebrow">Text Studio · List Cleanup Pro</span>
            <h2 className="dup-hero-title">Remove duplicate lines — precisely.</h2>
            <p className="dup-hero-sub">
              Smart matching (whitespace, case, Unicode, CSV column), live statistics, a duplicate
              inspector, regex filters and one-click export. Everything runs locally in your
              browser — nothing is uploaded.
            </p>
            <div className="dup-chips">
              <span className="dup-chip">100% local</span>
              <span className="dup-chip">No account</span>
              <span className="dup-chip">Handles 100k+ lines</span>
              <span className="dup-chip">CSV aware</span>
            </div>
          </div>
          <div className="dup-hero-actions">
            <button
              type="button"
              className="dup-btn dup-btn-ghost"
              onClick={() => {
                setInput(SAMPLE);
                setMessage("Sample data loaded.");
                setError("");
              }}
            >
              Load sample
            </button>
            <button
              type="button"
              className="dup-btn dup-btn-ghost"
              onClick={() => fileInputRef.current?.click()}
            >
              Import file
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.csv,.log,.list,text/plain,text/csv"
            className="dup-hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) readFile(file);
              event.target.value = "";
            }}
          />
        </section>

        {/* stats */}
        <div className="dup-stats">
          <Stat label="Input lines" value={computed.totalLines} />
          <Stat label="Unique kept" value={computed.uniqueCount} brand />
          <Stat label="Duplicates removed" value={computed.duplicatesRemoved} brand />
          <Stat label="Blank lines" value={computed.blankLines} />
          <Stat label="Filtered out" value={computed.filteredOut} />
          <Stat label="Output chars" value={computed.outputChars} />
        </div>

        {/* input + output */}
        <div className="dup-grid">
          <section
            className={`dup-card dup-drop${dragActive ? " is-drag" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragActive(false);
              const file = event.dataTransfer.files?.[0];
              if (file) readFile(file);
            }}
          >
            <header className="dup-card-head">
              <h3>Input</h3>
              <div className="dup-card-tools">
                <button
                  type="button"
                  className="dup-mini"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Upload
                </button>
                <button
                  type="button"
                  className="dup-mini"
                  onClick={() => {
                    setInput("");
                    setMessage("");
                    setError("");
                  }}
                  disabled={!input}
                >
                  Clear
                </button>
              </div>
            </header>

            <label className="dup-field">
              <span className="dup-sr">Lines to clean</span>
              <textarea
                className="dup-textarea"
                rows={14}
                value={input}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                onChange={(event) => {
                  setInput(event.target.value);
                  setMessage("");
                  setError("");
                }}
                placeholder="Paste one item per line… or drop a .txt / .csv file here."
              />
            </label>

            <div className="dup-foot">
              <span>
                {computed.totalLines.toLocaleString()} lines · {input.length.toLocaleString()}{" "}
                chars
              </span>
              <span>Drag &amp; drop supported</span>
            </div>
          </section>

          <section className="dup-card">
            <header className="dup-card-head">
              <h3>
                Unique lines <span className="dup-badge">{computed.uniqueCount}</span>
              </h3>
              <div className="dup-card-tools">
                <button
                  type="button"
                  className="dup-btn dup-btn-primary"
                  style={{ height: 32, padding: "0 12px", fontSize: 12.5 }}
                  disabled={!output}
                  onClick={() => void copyText(output, "Copied cleaned lines to clipboard.")}
                >
                  Copy
                </button>
                <button
                  type="button"
                  className="dup-mini"
                  disabled={!output}
                  onClick={() => downloadText(output, "unique-lines.txt")}
                >
                  Download
                </button>
                <button
                  type="button"
                  className="dup-mini"
                  disabled={!output}
                  onClick={() => {
                    setInput(output);
                    setMessage("Output moved to input.");
                  }}
                >
                  Use as input
                </button>
              </div>
            </header>

            <label className="dup-field">
              <span className="dup-sr">Deduplicated lines</span>
              <textarea
                className="dup-textarea"
                rows={14}
                readOnly
                spellCheck={false}
                value={output}
                placeholder="Cleaned text will appear here."
                aria-label="Deduplicated lines"
              />
            </label>

            <div className="dup-foot">
              <span>
                {computed.uniqueCount.toLocaleString()} kept ·{" "}
                {computed.duplicatesRemoved.toLocaleString()} removed · {lineEndLabel}
              </span>
              <span>{output.length.toLocaleString()} chars</span>
            </div>

            {patternError && (
              <p className="dup-msg err" role="alert">
                {patternError} Filters were ignored.
              </p>
            )}

            {(message || error) && !patternError && (
              <p className={`dup-msg ${error ? "err" : "ok"}`} role={error ? "alert" : "status"}>
                {error || message}
              </p>
            )}
          </section>
        </div>

        {/* matching rules */}
        <section className="dup-card">
          <header className="dup-card-head">
            <h3>Matching rules</h3>
            <span className="dup-hint">Decide when two lines count as the same</span>
          </header>

          <div className="dup-options">
            <label className="dup-field">
              <span>Whitespace matching</span>
              <select
                className="dup-select"
                value={whitespaceMode}
                onChange={(event) => setWhitespaceMode(event.target.value as WhitespaceMode)}
              >
                <option value="preserve">Exact whitespace</option>
                <option value="trim">Ignore leading / trailing spaces</option>
                <option value="collapse">Trim + collapse inner whitespace</option>
                <option value="strip">Ignore all whitespace</option>
              </select>
            </label>

            <label className="dup-field">
              <span>Unicode normalization</span>
              <select
                className="dup-select"
                value={unicodeForm}
                onChange={(event) => setUnicodeForm(event.target.value as UnicodeForm)}
              >
                <option value="none">Do not normalize</option>
                <option value="NFC">Canonical (NFC)</option>
                <option value="NFD">Canonical decomposed (NFD)</option>
                <option value="NFKC">Compatibility (NFKC)</option>
                <option value="NFKD">Compatibility decomposed (NFKD)</option>
              </select>
            </label>

            <label className="dup-field">
              <span>Which occurrence to keep</span>
              <select
                className="dup-select"
                value={keepMode}
                onChange={(event) => setKeepMode(event.target.value as KeepMode)}
              >
                <option value="first">Keep the first occurrence</option>
                <option value="last">Keep the last occurrence</option>
              </select>
            </label>

            <label className="dup-field">
              <span>Output order</span>
              <select
                className="dup-select"
                value={sortMode}
                onChange={(event) => setSortMode(event.target.value as SortMode)}
              >
                <option value="none">Original order</option>
                <option value="reverse">Reversed</option>
                <option value="asc">A → Z</option>
                <option value="desc">Z → A</option>
                <option value="length-asc">Shortest first</option>
                <option value="length-desc">Longest first</option>
                <option value="shuffle">Shuffled</option>
              </select>
            </label>
          </div>

          <div className="dup-switch-row">
            <label className="dup-switch">
              <input
                type="checkbox"
                checked={ignoreCase}
                onChange={(event) => setIgnoreCase(event.target.checked)}
              />
              <span className="dup-switch-track">
                <span className="dup-switch-knob" />
              </span>
              Ignore letter case
            </label>

            <label className="dup-switch">
              <input
                type="checkbox"
                checked={keepBlankLines}
                onChange={(event) => setKeepBlankLines(event.target.checked)}
              />
              <span className="dup-switch-track">
                <span className="dup-switch-knob" />
              </span>
              Keep one blank line
            </label>

            <label className="dup-switch">
              <input
                type="checkbox"
                checked={trimOutput}
                onChange={(event) => setTrimOutput(event.target.checked)}
              />
              <span className="dup-switch-track">
                <span className="dup-switch-knob" />
              </span>
              Trim output lines
            </label>

            <label className="dup-switch">
              <input
                type="checkbox"
                checked={numbering}
                onChange={(event) => setNumbering(event.target.checked)}
              />
              <span className="dup-switch-track">
                <span className="dup-switch-knob" />
              </span>
              Number the results
            </label>

            <label className="dup-switch">
              <input
                type="checkbox"
                checked={byColumn}
                onChange={(event) => setByColumn(event.target.checked)}
              />
              <span className="dup-switch-track">
                <span className="dup-switch-knob" />
              </span>
              Deduplicate by column
            </label>
          </div>

          {byColumn && (
            <div className="dup-subpanel">
              <label className="dup-field">
                <span>Delimiter</span>
                <input
                  className="dup-input"
                  value={delimiter}
                  onChange={(event) => setDelimiter(event.target.value)}
                  placeholder=","
                />
              </label>
              <label className="dup-field">
                <span>Column (1-based, negative from end)</span>
                <input
                  className="dup-input"
                  value={column}
                  inputMode="numeric"
                  onChange={(event) => setColumn(event.target.value)}
                  placeholder="1"
                />
              </label>
            </div>
          )}

          <p className="dup-hint">
            Matching rules only affect comparisons — the kept line always keeps its original
            spelling and spacing unless “Trim output lines” is on.
          </p>
        </section>

        {/* filters + output formatting */}
        <div className="dup-grid">
          <section className="dup-card">
            <header className="dup-card-head">
              <h3>Filters</h3>
              <span className="dup-hint">Optional — regular expressions</span>
            </header>

            <label className="dup-field">
              <span>Keep only lines matching</span>
              <input
                className="dup-input"
                value={includePattern}
                onChange={(event) => setIncludePattern(event.target.value)}
                placeholder="e.g. @gmail\\.com$"
                spellCheck={false}
              />
            </label>

            <label className="dup-field">
              <span>Remove lines matching</span>
              <input
                className="dup-input"
                value={excludePattern}
                onChange={(event) => setExcludePattern(event.target.value)}
                placeholder="e.g. ^#|^//"
                spellCheck={false}
              />
            </label>

            <div className="dup-subpanel">
              <label className="dup-field">
                <span>Min length</span>
                <input
                  className="dup-input"
                  value={minLength}
                  inputMode="numeric"
                  onChange={(event) => setMinLength(event.target.value)}
                  placeholder="0"
                />
              </label>
              <label className="dup-field">
                <span>Max length</span>
                <input
                  className="dup-input"
                  value={maxLength}
                  inputMode="numeric"
                  onChange={(event) => setMaxLength(event.target.value)}
                  placeholder="∞"
                />
              </label>
            </div>
          </section>

          <section className="dup-card">
            <header className="dup-card-head">
              <h3>Output formatting</h3>
              <span className="dup-hint">Line ending &amp; decoration</span>
            </header>

            <div className="dup-options">
              <label className="dup-field">
                <span>Line ending</span>
                <select
                  className="dup-select"
                  value={lineEnding}
                  onChange={(event) => setLineEnding(event.target.value as LineEnding)}
                >
                  <option value="lf">LF (Unix / macOS)</option>
                  <option value="crlf">CRLF (Windows)</option>
                </select>
              </label>

              <label className="dup-field">
                <span>Prefix each line</span>
                <input
                  className="dup-input"
                  value={prefix}
                  onChange={(event) => setPrefix(event.target.value)}
                  placeholder="e.g. - "
                />
              </label>

              <label className="dup-field">
                <span>Suffix each line</span>
                <input
                  className="dup-input"
                  value={suffix}
                  onChange={(event) => setSuffix(event.target.value)}
                  placeholder="e.g. ;"
                />
              </label>
            </div>

            <div>
              <p className="dup-hint" style={{ marginBottom: 8 }}>
                Quick presets
              </p>
              <div className="dup-presets">
                <button
                  type="button"
                  className="dup-preset"
                  onClick={() => applyPreset("clean")}
                >
                  Clean &amp; case-insensitive
                </button>
                <button
                  type="button"
                  className="dup-preset"
                  onClick={() => applyPreset("exact")}
                >
                  Strict exact match
                </button>
                <button
                  type="button"
                  className="dup-preset"
                  onClick={() => applyPreset("alphabetical")}
                >
                  Sort A → Z
                </button>
                <button type="button" className="dup-preset" onClick={() => applyPreset("csv")}>
                  CSV by column
                </button>
                <button
                  type="button"
                  className="dup-preset"
                  onClick={() => {
                    setSortMode("shuffle");
                    setShuffleSeed((seed) => seed + 1);
                  }}
                >
                  Shuffle lines
                </button>
                <button
                  type="button"
                  className="dup-preset"
                  onClick={() => applyPreset("defaults")}
                >
                  Reset rules
                </button>
              </div>
            </div>
          </section>
        </div>

        {/* duplicate inspector */}
        <section className="dup-card">
          <header className="dup-card-head">
            <h3>
              Duplicate inspector
              <span className="dup-badge">{duplicates.length}</span>
            </h3>
            <div className="dup-card-tools">
              <button
                type="button"
                className="dup-mini"
                onClick={() => setShowDuplicates((value) => !value)}
              >
                {showDuplicates ? "Hide" : "Show"}
              </button>
              <button
                type="button"
                className="dup-mini"
                disabled={duplicates.length === 0}
                onClick={() => void copyText(duplicateReport(), "Duplicate report copied.")}
              >
                Copy report
              </button>
              <button
                type="button"
                className="dup-mini"
                disabled={duplicates.length === 0}
                onClick={() => downloadText(duplicateReport(), "duplicate-report.txt")}
              >
                Download report
              </button>
            </div>
          </header>

          {showDuplicates &&
            (duplicates.length === 0 ? (
              <p className="dup-hint">
                No duplicates found with the current rules — your list is already unique.
              </p>
            ) : (
              <>
                <ul className="dup-dup-list">
                  {duplicates.slice(0, 150).map((group, index) => (
                    <li className="dup-dup-item" key={`${group.raw}-${index}`}>
                      <code title={group.raw}>{group.raw || "(blank line)"}</code>
                      <span className="dup-count">×{group.count}</span>
                    </li>
                  ))}
                </ul>
                {duplicates.length > 150 && (
                  <p className="dup-more">
                    Showing the 150 most frequent duplicates of {duplicates.length}. Use “Download
                    report” for the full list.
                  </p>
                )}
              </>
            ))}
        </section>
      </div>
    </ToolShell>
  );
}