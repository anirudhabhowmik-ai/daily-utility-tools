"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Roman numeral engine                                                */
/* ------------------------------------------------------------------ */

const VALUES: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
const PAIRS: Array<[string, number]> = [
  ["M", 1000], ["CM", 900], ["D", 500], ["CD", 400], ["C", 100], ["XC", 90],
  ["L", 50], ["XL", 40], ["X", 10], ["IX", 9], ["V", 5], ["IV", 4], ["I", 1],
];
const OVERLINE = "\u0305";
const MACRON = "\u0304";
const STD_MAX = 3999;
const EXT_MAX = 3999999;
const GLYPH: Record<string, string> = { I: "Ⅰ", V: "Ⅴ", X: "Ⅹ", L: "Ⅼ", C: "Ⅽ", D: "Ⅾ", M: "Ⅿ" };
const PLACES = ["Ones", "Tens", "Hundreds", "Thousands", "Ten thousands", "Hundred thousands", "Millions"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const toRoman = (n: number) => {
  let rest = n;
  let out = "";
  for (const [symbol, value] of PAIRS) {
    while (rest >= value) { out += symbol; rest -= value; }
  }
  return out;
};
const overline = (s: string) => Array.from(s).map((c) => c + OVERLINE).join("");
/** Standard numerals up to 3,999, then overline (×1,000) notation up to 3,999,999. */
const toRomanAny = (n: number) => (n <= STD_MAX ? toRoman(n) : overline(toRoman(Math.floor(n / 1000))) + toRoman(n % 1000));
/** Reads any symbol order using the "smaller before larger is subtracted" rule. */
const readLoosely = (letters: string) => {
  let total = 0;
  for (let i = 0; i < letters.length; i += 1) {
    const current = VALUES[letters[i]];
    const next = VALUES[letters[i + 1]] ?? 0;
    total += current < next ? -current : current;
  }
  return total;
};

type Mode = "auto" | "toRoman" | "toNumber";
type Direction = "toRoman" | "toNumber";
type Ok = { ok: true; direction: Direction; value: number; roman: string };
type Bad = { ok: false; error: string; suggestion?: { roman: string; value: number } };
type Outcome = Ok | Bad;

const fmtN = (n: number) => new Intl.NumberFormat("en-US").format(n);
const bad = (error: string, suggestion?: Bad["suggestion"]): Bad => ({ ok: false, error, suggestion });

const rangeMessage = (extended: boolean, value: number) => {
  if (!extended && value > STD_MAX && value <= EXT_MAX) return "Standard Roman numerals stop at 3,999. Turn on extended range to go up to 3,999,999.";
  return `Enter a number from 1 to ${fmtN(extended ? EXT_MAX : STD_MAX)}.`;
};

const convertOne = (raw: string, mode: Mode, extended: boolean): Outcome | null => {
  const text = raw.trim();
  if (!text) return null;
  const max = extended ? EXT_MAX : STD_MAX;
  const direction: Direction = mode === "auto" ? (/^[\d+\-.]/.test(text) ? "toRoman" : "toNumber") : mode;

  if (direction === "toRoman") {
    if (text.startsWith("-")) return bad("Roman numerals have no negative numbers or zero. Enter 1 or higher.");
    const s = text.replace(/^\+/, "").replace(/[,\s_]/g, "");
    if (/^\d+\.\d*$|^\.\d+$/.test(s)) return bad("Roman numerals only represent whole numbers. Remove the decimal part.");
    if (!/^\d+$/.test(s)) return bad("Enter a whole number using digits only.");
    const n = Number(s);
    if (n === 0) return bad("Roman numerals have no symbol for zero. Enter 1 or higher.");
    if (!Number.isFinite(n) || n > max) return bad(rangeMessage(extended, n));
    return { ok: true, direction, value: n, roman: toRomanAny(n) };
  }

  const norm = text.normalize("NFKC").toUpperCase().replace(/\s+/g, "");
  const tokens: Array<{ l: string; o: boolean }> = [];
  for (const ch of Array.from(norm)) {
    if (ch === OVERLINE || ch === MACRON) {
      if (!tokens.length || tokens[tokens.length - 1].o) return bad("An overline must follow a single Roman numeral symbol.");
      tokens[tokens.length - 1].o = true;
      continue;
    }
    if (!Object.prototype.hasOwnProperty.call(VALUES, ch)) return bad(`“${ch}” is not a Roman numeral symbol. Use I, V, X, L, C, D and M.`);
    tokens.push({ l: ch, o: false });
  }
  const firstPlain = tokens.findIndex((t) => !t.o);
  if (firstPlain !== -1 && tokens.slice(firstPlain).some((t) => t.o)) return bad("Overlined symbols (×1,000) must come before the plain ones.");
  const overPart = tokens.filter((t) => t.o).map((t) => t.l).join("");
  const plainPart = tokens.filter((t) => !t.o).map((t) => t.l).join("");
  if (overPart && !extended) return bad("Overlined symbols multiply by 1,000. Turn on extended range to use them.");

  const value = readLoosely(overPart) * 1000 + readLoosely(plainPart);
  if (value < 1) return bad("That does not add up to a number of 1 or more.");
  if (value > max) return bad(rangeMessage(extended, value));
  const canonical = toRomanAny(value);
  const typed = tokens.map((t) => t.l + (t.o ? OVERLINE : "")).join("");
  if (typed !== canonical) {
    return bad(`Not a standard Roman numeral. Read literally it equals ${fmtN(value)}, which is written ${canonical}.`, { roman: canonical, value });
  }
  return { ok: true, direction, value, roman: canonical };
};

const forms = (roman: string) => [
  { label: "Uppercase", text: roman },
  { label: "Lowercase", text: roman.toLowerCase() },
  { label: "Unicode symbols", text: Array.from(roman).map((c) => GLYPH[c] ?? c).join("") },
];

const placeRows = (n: number) =>
  String(n).split("").reverse().map(Number)
    .map((digit, k) => ({ place: PLACES[k], digit, value: digit * 10 ** k, roman: digit ? toRomanAny(digit * 10 ** k) : "", subtractive: digit === 4 || digit === 9 }))
    .filter((row) => row.digit > 0)
    .reverse();

const parseDate = (v: string) => {
  const m = /^(\d{4,6})-(\d{2})-(\d{2})$/.exec(v);
  return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
};
const todayIso = () => {
  const t = new Date();
  return `${String(t.getFullYear()).padStart(4, "0")}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
};

/* ------------------------------------------------------------------ */
/* Persistence and constants                                           */
/* ------------------------------------------------------------------ */

type DateResult = { error: string; p?: { y: number; m: number; d: number }; parts?: string[]; text?: string };
type Tab = "single" | "batch" | "date";
type HistoryEntry = { id: string; input: string; roman: string; value: number };
type Stored = { tab: Tab; mode: Mode; extended: boolean; sep: string; history: HistoryEntry[] };
const STORAGE_KEY = "roman-numerals-pro:v2";
const SEPARATORS = [{ id: ".", label: "Dots (XXVI.XII.MMXXVI)" }, { id: "-", label: "Hyphens (XXVI-XII-MMXXVI)" }, { id: "/", label: "Slashes (XXVI/XII/MMXXVI)" }, { id: " ", label: "Spaces (XXVI XII MMXXVI)" }];
const MODES: Array<{ id: Mode; label: string }> = [{ id: "auto", label: "Auto-detect" }, { id: "toRoman", label: "Number to Roman" }, { id: "toNumber", label: "Roman to number" }];
const TABS: Array<{ id: Tab; label: string }> = [{ id: "single", label: "Convert" }, { id: "batch", label: "Batch" }, { id: "date", label: "Roman date" }];
const NUMBER_EXAMPLES = ["4", "9", "49", "1994", "2026", "3999"];
const BATCH_SAMPLE = "1\n4\n9\n14\n40\n90\n400\n1994\n2026\n3999\nMCMXCIV\nXLII";
const BATCH_LIMIT = 500;
const KEYPAD = ["I", "V", "X", "L", "C", "D", "M"];

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function RomanNumeralsConverter() {
  const [tab, setTab] = useState<Tab>("single");
  const [mode, setMode] = useState<Mode>("auto");
  const [input, setInput] = useState("");
  const [extended, setExtended] = useState(false);
  const [batch, setBatch] = useState("");
  const [dateValue, setDateValue] = useState("");
  const [sep, setSep] = useState(".");
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [thisYear, setThisYear] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [ready, setReady] = useState(false);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* Restore saved settings after mount (avoids SSR/hydration mismatch). */
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<Stored>;
        if (saved.tab && TABS.some((t) => t.id === saved.tab)) setTab(saved.tab);
        if (saved.mode && MODES.some((m) => m.id === saved.mode)) setMode(saved.mode);
        if (typeof saved.extended === "boolean") setExtended(saved.extended);
        if (saved.sep && SEPARATORS.some((s) => s.id === saved.sep)) setSep(saved.sep);
        if (Array.isArray(saved.history)) {
          setHistory(
            saved.history
              .filter((h) => h && typeof h.input === "string" && typeof h.roman === "string" && typeof h.value === "number")
              .slice(0, 8)
          );
        }
      }
    } catch {
      /* storage unavailable: the tool still works */
    }
    setDateValue(todayIso());
    setThisYear(new Date().getFullYear());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      const data: Stored = { tab, mode, extended, sep, history };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      /* ignore */
    }
  }, [ready, tab, mode, extended, sep, history]);

  useEffect(() => () => { if (noticeTimer.current) clearTimeout(noticeTimer.current); }, []);

  const say = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(""), 2600);
  }, []);

  const writeClipboard = useCallback(async (text: string, message: string) => {
    const fail = "Copy is blocked in this browser. Select the text and copy it manually.";
    try {
      await navigator.clipboard.writeText(text);
      say(message);
    } catch {
      try {
        const area = document.createElement("textarea");
        area.value = text;
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        const done = document.execCommand("copy");
        document.body.removeChild(area);
        say(done ? message : fail);
      } catch {
        say(fail);
      }
    }
  }, [say]);

  /* Single conversion */
  const res = useMemo(() => convertOne(input, mode, extended), [input, mode, extended]);
  const ok = res && res.ok ? res : null;
  const max = extended ? EXT_MAX : STD_MAX;

  /* Remember successful conversions after a short pause */
  useEffect(() => {
    if (!ready || tab !== "single" || !res || !res.ok) return;
    const r = res;
    const text = input.trim();
    const timer = setTimeout(() => {
      setHistory((h) => {
        const entry: HistoryEntry = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, input: text, roman: r.roman, value: r.value };
        return [entry, ...h.filter((x) => x.roman !== r.roman)].slice(0, 8);
      });
    }, 1000);
    return () => clearTimeout(timer);
  }, [ready, tab, res, input]);

  const step = (delta: number) => {
    if (!ok) { setInput(mode === "toNumber" ? "I" : "1"); return; }
    const next = Math.min(max, Math.max(1, ok.value + delta));
    if (next === ok.value) { say("You are at the edge of the supported range."); return; }
    setInput(ok.direction === "toRoman" ? String(next) : toRomanAny(next));
  };

  const onInputKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const size = e.altKey ? 100 : e.shiftKey ? 10 : 1;
      step(e.key === "ArrowUp" ? size : -size);
    } else if (e.key === "Enter" && ok) {
      void writeClipboard(ok.direction === "toRoman" ? ok.roman : String(ok.value), "Result copied.");
    }
  };

  const append = (ch: string) => {
    setMode((m) => (m === "toRoman" ? "toNumber" : m));
    setInput((i) => i + ch);
  };
  const backspace = () => {
    setInput((i) => {
      const chars = Array.from(i);
      const last = chars.pop();
      if (last === OVERLINE || last === MACRON) chars.pop();
      return chars.join("");
    });
  };

  const reset = () => {
    setTab("single");
    setMode("auto");
    setInput("");
    setExtended(false);
    setBatch("");
    setDateValue(todayIso());
    setSep(".");
    setNotice("");
  };

  /* Batch conversion */
  const batchRows = useMemo(() => {
    if (tab !== "batch") return [];
    return batch.split(/\r?\n/).slice(0, BATCH_LIMIT).map((line, index) => ({ index, line, res: convertOne(line, "auto", extended) })).filter((r) => r.line.trim() !== "");
  }, [tab, batch, extended]);
  const batchTotal = useMemo(() => batch.split(/\r?\n/).length, [batch]);
  const batchOk = batchRows.filter((r) => r.res && r.res.ok).length;
  const batchOutput = (r: (typeof batchRows)[number]) => (r.res && r.res.ok ? (r.res.direction === "toRoman" ? r.res.roman : String(r.res.value)) : "");

  /* Roman date */
  const dateResult = useMemo<DateResult | null>(() => {
    if (!dateValue) return null;
    const p = parseDate(dateValue);
    if (!p || p.m < 1 || p.m > 12 || p.d < 1 || p.d > 31) return { error: "Choose a valid date." };
    if (p.y < 1) return { error: "Roman numerals have no year zero. Choose year 1 or later." };
    if (p.y > max) return { error: p.y > EXT_MAX ? `Choose a year up to ${fmtN(max)}.` : "Years above 3,999 need extended range. Turn it on to continue." };
    const parts = [toRomanAny(p.d), toRomanAny(p.m), toRomanAny(p.y)];
    return { error: "", p, parts, text: parts.join(sep) };
  }, [dateValue, sep, max]);

  const hero = ok ? (ok.direction === "toRoman" ? ok.roman : fmtN(ok.value)) : "";
  const rows = ok ? placeRows(ok.value) : [];

  return (
    <ToolShell title="Roman Numerals Converter" onReset={reset} wide>
      <style>{CSS}</style>
      <div className="rnp">
        <header className="rnp-head">
          <div>
            <h2>Roman numerals, both ways</h2>
            <p>Convert numbers and numerals, check that a numeral is written correctly, convert lists in bulk, or write today’s date in Roman. Everything runs in your browser.</p>
          </div>
          <span className="rnp-badge">Runs locally</span>
        </header>

        <div className="rnp-tabs" role="tablist" aria-label="Tool mode">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={t.id === tab} className={`rnp-tab${t.id === tab ? " is-active" : ""}`} onClick={() => setTab(t.id)}>
              {t.label}
            </button>
          ))}
        </div>

        <label className="rnp-switch">
          <input type="checkbox" checked={extended} onChange={(e) => setExtended(e.target.checked)} />
          <span>
            <strong>Extended range</strong>
            <em>Go up to 3,999,999 using overlines, where a bar means ×1,000.</em>
          </span>
        </label>

        {/* ---------------------------------------------------------- */}
        {tab === "single" && (
          <>
            <div className="rnp-main">
              <section className="rnp-panel" aria-labelledby="rnp-in">
                <h3 id="rnp-in">Your value</h3>
                <p className="rnp-sub">Type a number or a Roman numeral. Letters, lowercase and Unicode numeral symbols are all accepted.</p>

                <div className="rnp-seg" role="radiogroup" aria-label="Conversion direction">
                  {MODES.map((m) => (
                    <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} className={`rnp-seg-btn${mode === m.id ? " is-active" : ""}`} onClick={() => setMode(m.id)}>
                      {m.label}
                    </button>
                  ))}
                </div>

                <label className="rnp-field">
                  <span>{mode === "toRoman" ? `Whole number (1–${fmtN(max)})` : mode === "toNumber" ? "Roman numeral" : "Number or Roman numeral"}</span>
                  <div className="rnp-inputrow">
                    <button type="button" className="rnp-step" onClick={() => step(-1)} aria-label="Subtract one" title="Subtract one">−</button>
                    <input
                      className={`rnp-input rnp-big${res && !res.ok ? " has-error" : ""}`}
                      value={input}
                      onChange={(e) => setInput(e.target.value)}
                      onKeyDown={onInputKey}
                      placeholder={mode === "toNumber" ? "e.g. MMXXVI" : mode === "toRoman" ? "e.g. 2026" : "e.g. 2026 or MMXXVI"}
                      autoComplete="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      aria-invalid={Boolean(res && !res.ok)}
                      aria-describedby="rnp-help"
                    />
                    <button type="button" className="rnp-step" onClick={() => step(1)} aria-label="Add one" title="Add one">+</button>
                  </div>
                </label>
                <p id="rnp-help" className="rnp-hint">Use ↑ ↓ to step by 1. Hold Shift for 10 or Alt for 100. Press Enter to copy the result.</p>

                <div className="rnp-chips" aria-label="Examples">
                  {NUMBER_EXAMPLES.map((n) => (
                    <button key={n} type="button" className="rnp-chip" onClick={() => { setMode("auto"); setInput(n); }}>{n}</button>
                  ))}
                  {thisYear !== null && !NUMBER_EXAMPLES.includes(String(thisYear)) && thisYear <= max && (
                    <button type="button" className="rnp-chip is-hot" onClick={() => { setMode("auto"); setInput(String(thisYear)); }}>This year ({thisYear})</button>
                  )}
                  <button type="button" className="rnp-chip" onClick={() => setInput("")}>Clear</button>
                </div>

                <div className="rnp-keys" aria-label="Roman numeral keypad">
                  {KEYPAD.map((k) => (
                    <button key={k} type="button" className="rnp-key" onClick={() => append(k)} aria-label={`${k}, ${VALUES[k]}`}>
                      {k}<small>{fmtN(VALUES[k])}</small>
                    </button>
                  ))}
                  {extended && <button type="button" className="rnp-key is-util" onClick={() => setInput((i) => (i && !/[\u0304\u0305]$/.test(i) ? i + OVERLINE : i))} aria-label="Add overline to last symbol">X̅<small>bar</small></button>}
                  <button type="button" className="rnp-key is-util" onClick={backspace} aria-label="Delete last symbol">⌫<small>delete</small></button>
                </div>

                {res && !res.ok && (
                  <div className="rnp-error" role="alert">
                    <p>{res.error}</p>
                    {res.suggestion && (
                      <button type="button" className="rnp-btn" onClick={() => { setMode("auto"); setInput(res.suggestion!.roman); }}>
                        Use {res.suggestion.roman}
                      </button>
                    )}
                  </div>
                )}
              </section>

              <section className="rnp-result" aria-live="polite" aria-labelledby="rnp-out">
                <h3 id="rnp-out" className="rnp-result-title">{ok ? (ok.direction === "toRoman" ? "Roman numeral" : "Number") : "Result"}</h3>
                {ok ? (
                  <>
                    <div className={`rnp-readout${ok.direction === "toRoman" ? " is-roman" : ""}`}><strong>{hero}</strong></div>
                    <p className="rnp-equation">{fmtN(ok.value)} = {ok.roman}</p>
                    <p className="rnp-detect">{input.trim() ? (ok.direction === "toRoman" ? "Number converted to Roman numerals" : "Roman numeral converted to a number") : ""}{ok.value > STD_MAX ? ". Overlines multiply by 1,000." : ""}</p>
                    <div className="rnp-actions">
                      <button type="button" className="rnp-btn is-primary" onClick={() => void writeClipboard(ok.direction === "toRoman" ? ok.roman : String(ok.value), "Result copied.")}>Copy result</button>
                      <button type="button" className="rnp-btn" onClick={() => void writeClipboard(`${ok.value} = ${ok.roman}`, "Equation copied.")}>Copy equation</button>
                    </div>
                    <ul className="rnp-forms" aria-label="Other ways to write this numeral">
                      {forms(ok.roman).map((f) => (
                        <li key={f.label}>
                          <span>{f.label}</span>
                          <b>{f.text}</b>
                          <button type="button" className="rnp-mini" onClick={() => void writeClipboard(f.text, `${f.label} copied.`)} aria-label={`Copy ${f.label}`}>Copy</button>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="rnp-empty">A valid conversion appears here. Supported range: 1 to {fmtN(max)}.</p>
                )}
                <p className="rnp-notice" role="status">{notice}</p>
              </section>
            </div>

            {ok && (
              <section className="rnp-panel" aria-labelledby="rnp-break">
                <h3 id="rnp-break">How {fmtN(ok.value)} is built</h3>
                <p className="rnp-sub">Each digit becomes its own group of symbols, then the groups are joined from largest to smallest.</p>
                <div className="rnp-table-wrap">
                  <table className="rnp-table">
                    <thead><tr><th scope="col">Place</th><th scope="col" className="rnp-num">Value</th><th scope="col" className="rnp-num">Numeral</th></tr></thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.place}>
                          <td>{r.place}{r.subtractive && <span className="rnp-tag">subtractive</span>}</td>
                          <td className="rnp-num">{fmtN(r.value)}</td>
                          <td className="rnp-num rnp-serif">{r.roman}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot><tr><th scope="row">Total</th><td className="rnp-num">{fmtN(ok.value)}</td><td className="rnp-num rnp-serif">{ok.roman}</td></tr></tfoot>
                  </table>
                </div>
                <p className="rnp-hint">{rows.map((r) => fmtN(r.value)).join(" + ")} = {fmtN(ok.value)}. Subtractive pairs put a smaller symbol before a larger one, so IV is 5 − 1 and CM is 1,000 − 100.</p>
              </section>
            )}

            <section className="rnp-panel" aria-labelledby="rnp-hist">
              <div className="rnp-head-row">
                <h3 id="rnp-hist">Recent conversions</h3>
                {history.length > 0 && <button type="button" className="rnp-btn" onClick={() => setHistory([])}>Clear all</button>}
              </div>
              {history.length === 0 ? (
                <p className="rnp-empty-dark">Successful conversions are kept here, in this browser only, so you can return to them.</p>
              ) : (
                <ul className="rnp-history">
                  {history.map((h) => (
                    <li key={h.id}>
                      <button type="button" className="rnp-hist-btn" onClick={() => { setMode("auto"); setInput(h.input); }}>
                        <span>{fmtN(h.value)}</span><b className="rnp-serif">{h.roman}</b>
                      </button>
                      <button type="button" className="rnp-mini" onClick={() => setHistory(history.filter((x) => x.id !== h.id))} aria-label={`Remove ${h.roman} from recent conversions`}>Remove</button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}

        {/* ---------------------------------------------------------- */}
        {tab === "batch" && (
          <section className="rnp-panel" aria-labelledby="rnp-batch">
            <h3 id="rnp-batch">Convert a list</h3>
            <p className="rnp-sub">Put one value on each line. Numbers become numerals and numerals become numbers, line by line.</p>
            <label className="rnp-field">
              <span>Values, one per line</span>
              <textarea className="rnp-input rnp-area" value={batch} onChange={(e) => setBatch(e.target.value)} placeholder={"1994\nMCMXCIV\n2026"} spellCheck={false} rows={7} />
            </label>
            <div className="rnp-actions is-dark">
              <button type="button" className="rnp-btn" onClick={() => setBatch(BATCH_SAMPLE)}>Load sample</button>
              <button type="button" className="rnp-btn" onClick={() => setBatch("")}>Clear</button>
              <button type="button" className="rnp-btn" disabled={batchRows.length === 0} onClick={() => void writeClipboard(batchRows.map(batchOutput).join("\n"), "Results copied, one per line.")}>Copy results</button>
              <button type="button" className="rnp-btn" disabled={batchRows.length === 0} onClick={() => void writeClipboard(batchRows.map((r) => `${r.line.trim()}\t${batchOutput(r)}`).join("\n"), "Table copied as tab-separated text.")}>Copy as table</button>
            </div>
            {batchTotal > BATCH_LIMIT && <p className="rnp-error"><span>Only the first {BATCH_LIMIT} lines are converted.</span></p>}
            {batchRows.length > 0 ? (
              <>
                <p className="rnp-hint" role="status">{batchOk} of {batchRows.length} lines converted{batchRows.length - batchOk > 0 ? `, ${batchRows.length - batchOk} need attention` : ""}.</p>
                <div className="rnp-table-wrap">
                  <table className="rnp-table is-fixed">
                    <thead><tr><th scope="col">Line</th><th scope="col">Input</th><th scope="col">Result</th></tr></thead>
                    <tbody>
                      {batchRows.map((r) => (
                        <tr key={r.index} className={r.res && !r.res.ok ? "is-bad" : ""}>
                          <td className="rnp-dim">{r.index + 1}</td>
                          <td>{r.line.trim()}</td>
                          <td className="rnp-serif">{r.res && r.res.ok ? batchOutput(r) : <span className="rnp-bad-text">{r.res && !r.res.ok ? r.res.error : ""}</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="rnp-empty-dark">Results appear here as you type.</p>
            )}
            <p className="rnp-notice is-dark" role="status">{notice}</p>
          </section>
        )}

        {/* ---------------------------------------------------------- */}
        {tab === "date" && (
          <div className="rnp-main">
            <section className="rnp-panel" aria-labelledby="rnp-date">
              <h3 id="rnp-date">Pick a date</h3>
              <p className="rnp-sub">Roman dates write the day, month and year as numerals, as seen on monuments and building cornerstones.</p>
              <label className="rnp-field">
                <span>Date</span>
                <input className="rnp-input rnp-big" type="date" value={dateValue} onChange={(e) => setDateValue(e.target.value)} />
              </label>
              <label className="rnp-field">
                <span>Separator</span>
                <select className="rnp-input" value={sep} onChange={(e) => setSep(e.target.value)}>
                  {SEPARATORS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </label>
              <div className="rnp-chips">
                <button type="button" className="rnp-chip is-hot" onClick={() => setDateValue(todayIso())}>Today</button>
              </div>
              {dateResult && dateResult.error && <div className="rnp-error" role="alert"><p>{dateResult.error}</p></div>}
            </section>

            <section className="rnp-result" aria-live="polite">
              <h3 className="rnp-result-title">Roman date</h3>
              {dateResult && !dateResult.error && dateResult.p ? (
                <>
                  <div className="rnp-readout is-roman is-date"><strong>{dateResult.text}</strong></div>
                  <ul className="rnp-forms">
                    <li><span>Day {dateResult.p.d}</span><b>{dateResult.parts![0]}</b><span /></li>
                    <li><span>{MONTHS[dateResult.p.m - 1]}</span><b>{dateResult.parts![1]}</b><span /></li>
                    <li><span>Year {dateResult.p.y}</span><b>{dateResult.parts![2]}</b><span /></li>
                  </ul>
                  <div className="rnp-actions">
                    <button type="button" className="rnp-btn is-primary" onClick={() => void writeClipboard(dateResult.text!, "Roman date copied.")}>Copy date</button>
                  </div>
                </>
              ) : (
                <p className="rnp-empty">Choose a valid date to see it written in Roman numerals.</p>
              )}
              <p className="rnp-notice" role="status">{notice}</p>
            </section>
          </div>
        )}

        {/* ---------------------------------------------------------- */}
        <section className="rnp-panel" aria-labelledby="rnp-rules">
          <details className="rnp-details">
            <summary id="rnp-rules">How Roman numerals work</summary>
            <div className="rnp-rules">
              <ul className="rnp-symbols">
                {KEYPAD.map((k) => <li key={k}><b className="rnp-serif">{k}</b><span>{fmtN(VALUES[k])}</span></li>)}
              </ul>
              <ul className="rnp-rule-list">
                <li>Symbols are added from largest to smallest: XVI is 10 + 5 + 1 = 16.</li>
                <li>A smaller symbol before a larger one is subtracted: IV is 4 and XC is 90.</li>
                <li>Only I, X and C can be subtracted, and only from the next two larger symbols: IV, IX, XL, XC, CD and CM.</li>
                <li>I, X, C and M repeat at most three times in a row. V, L and D never repeat.</li>
                <li>There is no zero, no negative numbers and no fractions in this system.</li>
                <li>Standard numerals run from I to MMMCMXCIX (3,999). A bar over a symbol multiplies it by 1,000.</li>
                <li>Clock faces often use IIII for 4. This tool follows the standard IV, and offers it as a suggestion when you type IIII.</li>
              </ul>
            </div>
          </details>
        </section>
      </div>
    </ToolShell>
  );
}

/* ------------------------------------------------------------------ */
/* Styles (scoped under .rnp and adaptive to the surrounding theme)    */
/* ------------------------------------------------------------------ */

const CSS = `
.rnp{--accent:#ff5a1f;--accent-strong:#e64a14;--accent-ink:#7a2406;--surface:rgba(128,128,128,.07);--line:rgba(128,128,128,.28);--soft:rgba(128,128,128,.14);
  --surface:color-mix(in srgb,currentColor 5%,transparent);--line:color-mix(in srgb,currentColor 16%,transparent);--soft:color-mix(in srgb,currentColor 9%,transparent);
  --serif:"Trajan Pro","Cinzel","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif;
  display:grid;gap:18px;color:inherit;font-variant-numeric:tabular-nums;max-width:1040px;margin:0 auto}
.rnp *{box-sizing:border-box}
.rnp h2,.rnp h3,.rnp p,.rnp ul{margin:0}
.rnp ul{padding:0;list-style:none}
.rnp button,.rnp select,.rnp input,.rnp textarea{font:inherit;color:inherit}
.rnp :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.rnp-serif{font-family:var(--serif);letter-spacing:.04em}

.rnp-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
.rnp-head h2{font-size:clamp(1.35rem,2.4vw,1.75rem);font-weight:700;letter-spacing:-.02em;line-height:1.15}
.rnp-head p{margin-top:6px;opacity:.7;max-width:64ch;line-height:1.5}
.rnp-badge{flex:none;padding:5px 12px;border-radius:999px;border:1px solid var(--accent-strong);color:var(--accent-strong);font-size:.8rem;font-weight:600}

.rnp-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
.rnp-tab{min-height:48px;padding:9px 10px;border:1px solid var(--line);border-radius:12px;background:transparent;cursor:pointer;font-weight:550;transition:background .15s,border-color .15s}
.rnp-tab:hover{border-color:var(--accent);background:var(--soft)}
.rnp-tab.is-active{background:var(--accent);border-color:var(--accent);color:#fff;font-weight:700;box-shadow:0 6px 16px -8px var(--accent)}

.rnp-switch{display:flex;gap:12px;align-items:flex-start;padding:12px 14px;border:1px dashed var(--line);border-radius:12px;cursor:pointer}
.rnp-switch input{width:18px;height:18px;margin-top:2px;accent-color:var(--accent);flex:none}
.rnp-switch span{display:grid;gap:2px}
.rnp-switch em{font-style:normal;font-size:.85rem;opacity:.65}

.rnp-main{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:18px;align-items:stretch}
.rnp-panel{border:1px solid var(--line);border-radius:14px;padding:20px;background:var(--surface);display:grid;gap:12px;align-content:start;min-width:0}
.rnp-panel h3{font-size:1.05rem;font-weight:650}
.rnp-sub{opacity:.65;font-size:.9rem;line-height:1.45}
.rnp-hint{font-size:.82rem;opacity:.62;line-height:1.45}
.rnp-empty-dark{opacity:.7;line-height:1.5}
.rnp-head-row{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}

.rnp-seg{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:1px solid var(--line);border-radius:12px;padding:3px;gap:3px}
.rnp-seg-btn{padding:8px 6px;border:0;border-radius:9px;background:transparent;cursor:pointer;font-size:.85rem;font-weight:550;transition:background .15s}
.rnp-seg-btn:hover{background:var(--soft)}
.rnp-seg-btn.is-active{background:var(--accent-strong);color:#fff;font-weight:700}

.rnp-field{display:grid;gap:6px;font-size:.88rem;font-weight:550;min-width:0}
.rnp-input{width:100%;min-height:44px;padding:9px 12px;border:1px solid var(--line);border-radius:10px;background:transparent;transition:border-color .15s,box-shadow .15s}
.rnp-input:hover{border-color:color-mix(in srgb,currentColor 35%,transparent)}
.rnp-input:focus{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 25%,transparent);outline:none}
.rnp-input option{background:Canvas;color:CanvasText}
.rnp-input.has-error{border-color:#dc2626;box-shadow:0 0 0 3px rgba(220,38,38,.18)}
.rnp-big{font-family:var(--serif);font-size:1.5rem;font-weight:650;min-height:56px;letter-spacing:.05em;text-align:center}
.rnp-area{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.95rem;resize:vertical;min-height:140px;line-height:1.5}
.rnp-inputrow{display:grid;grid-template-columns:48px minmax(0,1fr) 48px;gap:8px}
.rnp-step{border:1px solid var(--line);border-radius:10px;background:transparent;cursor:pointer;font-size:1.4rem;font-weight:600;transition:background .15s,border-color .15s}
.rnp-step:hover{background:var(--soft);border-color:var(--accent)}

.rnp-chips{display:flex;flex-wrap:wrap;gap:8px}
.rnp-chip{padding:6px 12px;border:1px solid var(--line);border-radius:999px;background:transparent;cursor:pointer;font-size:.88rem;transition:background .15s,border-color .15s}
.rnp-chip:hover{background:var(--soft);border-color:var(--accent)}
.rnp-chip.is-hot{border-color:var(--accent-strong);color:var(--accent-strong);font-weight:600}

.rnp-keys{display:grid;grid-template-columns:repeat(auto-fit,minmax(54px,1fr));gap:8px}
.rnp-key{display:grid;gap:1px;justify-items:center;padding:8px 4px;border:1px solid var(--line);border-radius:10px;background:transparent;cursor:pointer;font-family:var(--serif);font-size:1.15rem;font-weight:700;transition:background .15s,border-color .15s,transform .1s}
.rnp-key small{font-family:inherit;font-size:.68rem;font-weight:500;opacity:.55;font-family:system-ui,sans-serif}
.rnp-key:hover{background:var(--soft);border-color:var(--accent)}
.rnp-key:active{transform:scale(.96)}
.rnp-key.is-util{font-family:inherit}

.rnp-error{padding:10px 12px;border-radius:10px;border:1px solid rgba(220,38,38,.5);background:rgba(220,38,38,.1);color:#dc2626;font-size:.9rem;line-height:1.45;display:grid;gap:8px;justify-items:start}
.rnp-error .rnp-btn{color:inherit;border-color:rgba(220,38,38,.55)}

.rnp-result{border-radius:14px;padding:22px;background-color:var(--accent-strong);color:#fff;display:grid;gap:12px;align-content:start;min-width:0;
  background-image:linear-gradient(0deg,rgba(255,255,255,.07) 1px,transparent 1px);background-size:100% 18px}
.rnp .rnp-result,.rnp .rnp-result h3,.rnp .rnp-result p,.rnp .rnp-result span,.rnp .rnp-result strong,.rnp .rnp-result b{color:#fff}
.rnp-result-title{font-size:1rem;font-weight:600;opacity:.95}
.rnp-readout{min-width:0}
.rnp-readout strong{display:block;font-size:clamp(2rem,5.5vw,3.3rem);font-weight:750;letter-spacing:-.02em;line-height:1.1;overflow-wrap:anywhere}
.rnp-readout.is-roman strong{font-family:var(--serif);letter-spacing:.06em;font-size:clamp(1.8rem,4.6vw,3rem)}
.rnp-readout.is-date strong{font-size:clamp(1.4rem,3.4vw,2.2rem)}
.rnp-equation{font-size:1rem;overflow-wrap:anywhere}
.rnp-detect{font-size:.85rem;opacity:.9;min-height:1.2em}
.rnp-empty{opacity:.9;line-height:1.5}
.rnp-notice{min-height:1.3em;font-size:.88rem;font-weight:600}
.rnp-notice.is-dark{color:var(--accent-strong)}

.rnp-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:2px}
.rnp-btn{padding:9px 14px;min-height:40px;border:1px solid var(--line);border-radius:10px;background:transparent;cursor:pointer;font-weight:550;transition:background .15s,border-color .15s,opacity .15s}
.rnp-btn:hover:not(:disabled){background:var(--soft);border-color:var(--accent)}
.rnp-btn:disabled{opacity:.45;cursor:not-allowed}
.rnp .rnp-result .rnp-btn{border-color:rgba(255,255,255,.55);color:#fff}
.rnp .rnp-result .rnp-btn:hover{background:rgba(255,255,255,.18);border-color:#fff}
.rnp .rnp-result .rnp-btn.is-primary{background:#fff;color:var(--accent-ink);border-color:#fff}
.rnp .rnp-result .rnp-btn.is-primary:hover{background:rgba(255,255,255,.9);color:var(--accent-ink)}
.rnp-result :focus-visible{outline-color:#fff}

.rnp-forms{display:grid;gap:6px;margin-top:4px}
.rnp-forms li{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:12px;align-items:center;padding:8px 10px;border-radius:10px;background:rgba(0,0,0,.14)}
.rnp-forms span{font-size:.85rem;opacity:.9}
.rnp-forms b{font-family:var(--serif);letter-spacing:.06em;overflow-wrap:anywhere;text-align:right}
.rnp .rnp-result .rnp-mini{border-color:rgba(255,255,255,.5);color:#fff}
.rnp .rnp-result .rnp-mini:hover{background:rgba(255,255,255,.18);border-color:#fff}

.rnp-mini{padding:5px 10px;border:1px solid var(--line);border-radius:8px;background:transparent;cursor:pointer;font-size:.8rem}
.rnp-mini:hover{background:var(--soft);border-color:var(--accent)}

.rnp-table-wrap{border:1px solid var(--line);border-radius:10px;overflow:hidden}
.rnp-table{width:100%;border-collapse:collapse}
.rnp-table.is-fixed{table-layout:fixed}
.rnp-table.is-fixed th:first-child,.rnp-table.is-fixed td:first-child{width:56px}
.rnp-table th,.rnp-table td{padding:10px 14px;text-align:left;border-bottom:1px solid var(--line);overflow-wrap:anywhere;vertical-align:top}
.rnp-table tbody tr:last-child td{border-bottom:0}
.rnp-table th{font-size:.82rem;font-weight:600;background:var(--surface)}
.rnp-table thead th{opacity:.7}
.rnp-table tfoot th,.rnp-table tfoot td{border-top:1px solid var(--line);border-bottom:0;font-weight:700;background:color-mix(in srgb,var(--accent) 12%,transparent)}
.rnp-num{text-align:right!important}
.rnp-dim{opacity:.55}
.rnp-table tr.is-bad{background:rgba(220,38,38,.07)}
.rnp-bad-text{color:#dc2626;font-size:.85rem;font-family:system-ui,sans-serif;letter-spacing:0}
.rnp-tag{margin-left:8px;padding:1px 8px;border-radius:999px;border:1px solid var(--accent-strong);color:var(--accent-strong);font-size:.72rem;font-weight:600}

.rnp-history{display:grid;gap:8px}
.rnp-history li{display:flex;gap:8px;align-items:stretch}
.rnp-hist-btn{flex:1;min-width:0;display:flex;justify-content:space-between;gap:12px;align-items:center;padding:10px 14px;border:1px solid var(--line);border-radius:10px;background:transparent;cursor:pointer;text-align:left}
.rnp-hist-btn:hover{background:var(--soft);border-color:var(--accent)}
.rnp-hist-btn b{overflow-wrap:anywhere;text-align:right}

.rnp-details summary{cursor:pointer;font-weight:650;font-size:1.05rem;padding:2px 0}
.rnp-rules{display:grid;gap:14px;margin-top:14px}
.rnp-symbols{display:flex;flex-wrap:wrap;gap:8px}
.rnp-symbols li{display:grid;justify-items:center;min-width:56px;padding:8px 10px;border:1px solid var(--line);border-radius:10px}
.rnp-symbols b{font-size:1.2rem}
.rnp-symbols span{font-size:.78rem;opacity:.65}
.rnp-rule-list{display:grid;gap:8px;line-height:1.5;font-size:.92rem}
.rnp-rule-list li{padding-left:16px;position:relative}
.rnp-rule-list li::before{content:"";position:absolute;left:0;top:.6em;width:6px;height:6px;border-radius:50%;background:var(--accent)}

@media (max-width:820px){
  .rnp-main{grid-template-columns:1fr}
  .rnp-head{flex-direction:column}
}
@media (max-width:520px){
  .rnp-seg{grid-template-columns:1fr}
  .rnp-forms li{grid-template-columns:minmax(0,1fr) auto}
  .rnp-forms li span:last-child:empty{display:none}
  .rnp-forms li button{grid-column:1 / -1;justify-self:start}
}
@media (prefers-reduced-motion:reduce){.rnp *{transition:none!important}}
`;