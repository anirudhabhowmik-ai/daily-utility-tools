"use client";

import { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ───────────────────────────── Logic (pure helpers) ───────────────────────────── */

type Rate = { rate: number; date: string; fetchedAt: number };
type Pair = { from: string; to: string };
type Recent = Pair & { amount: string };
type Side = "send" | "receive";

const API = "/tools/currency-converter/rates";
const STORAGE_KEY = "currency-converter:v2";
const TTL = 10 * 60 * 1000;
const MAX_AMOUNT = 1e15;
const MAX_TARGETS = 8;
const POPULAR = ["USD", "EUR", "GBP", "INR", "JPY", "AUD", "CAD", "CHF", "CNY", "SGD"];
const FALLBACK: Record<string, string> = {
  AUD: "Australian Dollar", BRL: "Brazilian Real", CAD: "Canadian Dollar", CHF: "Swiss Franc",
  CNY: "Chinese Renminbi", EUR: "Euro", GBP: "British Pound", HKD: "Hong Kong Dollar",
  INR: "Indian Rupee", JPY: "Japanese Yen", KRW: "South Korean Won", MXN: "Mexican Peso",
  NZD: "New Zealand Dollar", SEK: "Swedish Krona", SGD: "Singapore Dollar", USD: "US Dollar",
};

const keyOf = (from: string, to: string) => `${from}>${to}`;
const isCode = (v: unknown): v is string => typeof v === "string" && /^[A-Z]{3}$/.test(v);

/** Accepts 1234.5, 1,234.5 and 1,00,000. Rejects ambiguous input such as 1,5. */
function parseAmount(text: string): number | null {
  const t = text.trim();
  if (!/^((\d+|\d{1,3}(,\d{3})+|\d{1,2}(,\d{2})*,\d{3})(\.\d*)?|\.\d+)$/.test(t)) return null;
  const value = Number(t.replace(/,/g, ""));
  return value > 0 && value <= MAX_AMOUNT ? value : null;
}

function decimalsFor(code: string): number {
  try { return new Intl.NumberFormat("en", { style: "currency", currency: code }).resolvedOptions().maximumFractionDigits ?? 2; }
  catch { return 2; }
}

/** Currency-aware precision that never rounds a small value down to zero. */
function formatNumber(value: number, code: string): string {
  if (!Number.isFinite(value)) return "—";
  const d = decimalsFor(code);
  const options: Intl.NumberFormatOptions = value !== 0 && Math.abs(value) < 1
    ? { maximumSignificantDigits: 6 }
    : { minimumFractionDigits: d, maximumFractionDigits: d };
  return new Intl.NumberFormat(undefined, options).format(value);
}

const formatRate = (rate: number) => new Intl.NumberFormat(undefined, { maximumSignificantDigits: 7 }).format(rate);

/** Plain string for an input box (no grouping, no exponent notation). */
function toInput(value: number, code: string): string {
  if (!Number.isFinite(value)) return "";
  const places = value < 1 ? Math.min(20, Math.max(2, 5 - Math.floor(Math.log10(value || 1)))) : decimalsFor(code);
  const text = value.toFixed(places);
  return text.includes(".") && value < 1 ? text.replace(/\.?0+$/, "") : text;
}

function convert(text: string, side: Side, rate: number, fee: number): { send: number; receive: number } | null {
  const amount = parseAmount(text);
  const effective = rate * (1 - fee / 100);
  if (amount === null || !(effective > 0)) return null;
  const result = side === "send" ? { send: amount, receive: amount * effective } : { send: amount / effective, receive: amount };
  return Number.isFinite(result.send) && Number.isFinite(result.receive) ? result : null;
}

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function fetchRate(from: string, to: string, signal: AbortSignal): Promise<Rate> {
  const request = new AbortController();
  const abort = () => request.abort();
  signal.addEventListener("abort", abort);
  const timeout = window.setTimeout(abort, 10000);
  try {
    const response = await fetch(`${API}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { signal: request.signal, cache: "no-store" });
    if (!response.ok) throw new Error(`The rate service could not provide ${from} to ${to}.`);
    const data = await response.json() as { amount?: number; base?: string; date?: string; rates?: Record<string, number> };
    const rate = Number(data?.rates?.[to]) / (Number(data?.amount) || 1);
    if (!(rate > 0) || !Number.isFinite(rate) || !data.date || (data.base && data.base !== from)) throw new Error("The rate service returned an incomplete result.");
    return { rate, date: data.date, fetchedAt: Date.now() };
  } catch (e) {
    if (request.signal.aborted && !signal.aborted) throw new Error("The rate request timed out.");
    if (e instanceof TypeError) throw new Error("Could not reach the rate service. Check your connection.");
    if (e instanceof SyntaxError) throw new Error("The rate service returned an unreadable response.");
    throw e;
  } finally {
    window.clearTimeout(timeout);
    signal.removeEventListener("abort", abort);
  }
}

function csvCell(v: string | number): string {
  let t = String(v);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return `"${t.replace(/"/g, '""')}"`;
}

/* ───────────────────────────────── Component ─────────────────────────────────── */

const DEFAULT_TARGETS = ["EUR", "GBP", "INR", "JPY"];

export default function CurrencyConverter() {
  const [currencies, setCurrencies] = useState(FALLBACK);
  const [from, setFrom] = useState("USD");
  const [to, setTo] = useState("EUR");
  const [text, setText] = useState("1");
  const [side, setSide] = useState<Side>("send");
  const [feeText, setFeeText] = useState("0");
  const [targets, setTargets] = useState<string[]>(DEFAULT_TARGETS);
  const [favorites, setFavorites] = useState<Pair[]>([]);
  const [recents, setRecents] = useState<Recent[]>([]);
  const [rates, setRates] = useState<Record<string, Rate>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState("");
  const [message, setMessage] = useState({ text: "", error: false });
  const ratesRef = useRef(rates);
  ratesRef.current = rates;
  const lastNonce = useRef(0);

  useEffect(() => {
    try {
      const s = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "{}");
      if (isCode(s.from)) setFrom(s.from);
      if (isCode(s.to)) setTo(s.to);
      if (typeof s.feeText === "string") setFeeText(s.feeText);
      if (Array.isArray(s.targets)) setTargets(s.targets.filter(isCode).slice(0, MAX_TARGETS));
      const validPair = (p: Pair) => isCode(p?.from) && isCode(p?.to);
      if (Array.isArray(s.favorites)) setFavorites(s.favorites.filter(validPair).slice(0, 12));
      if (Array.isArray(s.recents)) setRecents(s.recents.filter((p: Recent) => validPair(p) && typeof p.amount === "string").slice(0, 6));
      if (s.rates && typeof s.rates === "object") {
        const saved = Object.entries(s.rates as Record<string, Rate>).filter(([, r]) => r && r.rate > 0 && typeof r.date === "string" && typeof r.fetchedAt === "number");
        setRates(Object.fromEntries(saved));
        ratesRef.current = Object.fromEntries(saved);
      }
    } catch { /* storage blocked or corrupt: use defaults */ }
    setReady(true);

    const controller = new AbortController();
    fetch(`${API}?list=1`, { signal: controller.signal })
      .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
      .then((list: unknown) => {
        const entries = Object.entries((list ?? {}) as Record<string, unknown>).filter((e): e is [string, string] => isCode(e[0]) && typeof e[1] === "string");
        if (entries.length < 2) throw new Error();
        setCurrencies(Object.fromEntries(entries));
      })
      .catch(() => { if (!controller.signal.aborted) setNotice("The live currency list could not be loaded, so a shorter built-in list is shown."); });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!ready) return;
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ from, to, feeText, targets, favorites, recents, rates })); }
    catch { /* saving is optional */ }
  }, [ready, from, to, feeText, targets, favorites, recents, rates]);

  const needed = Array.from(new Set([to, ...targets])).filter((code) => code !== from);
  const neededKey = `${from}:${needed.join(",")}`;

  // Loads every rate on screen. Changing the selection cancels the previous requests.
  useEffect(() => {
    if (!ready) return;
    const force = nonce !== lastNonce.current;
    lastNonce.current = nonce;
    const stale = needed.filter((code) => {
      const saved = ratesRef.current[keyOf(from, code)];
      return force || !saved || Date.now() - saved.fetchedAt > TTL;
    });
    if (!stale.length) { setBusy(false); return; }
    const controller = new AbortController();
    setBusy(true);
    void Promise.all(stale.map(async (code) => {
      const key = keyOf(from, code);
      try {
        const next = await fetchRate(from, code, controller.signal);
        if (controller.signal.aborted) return;
        setRates((r) => ({ ...r, [key]: next }));
        setFailed(({ [key]: _gone, ...rest }) => rest);
      } catch (e) {
        if (!controller.signal.aborted) setFailed((f) => ({ ...f, [key]: e instanceof Error ? e.message : "Rate unavailable." }));
      }
    })).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [ready, neededKey, nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const rateFor = (code: string): Rate | null => (code === from ? { rate: 1, date: localToday(), fetchedAt: Date.now() } : rates[keyOf(from, code)] ?? null);
  const current = rateFor(to);
  const currentError = from === to ? "" : failed[keyOf(from, to)] ?? "";

  const feeNumber = /^\d*\.?\d*$/.test(feeText) ? Number(feeText || 0) : Number.NaN;
  const feeValid = feeNumber >= 0 && feeNumber < 100;
  const fee = feeValid ? feeNumber : 0;
  const amount = parseAmount(text);
  const result = current && feeValid ? convert(text, side, current.rate, fee) : null;
  const shown = (which: Side, code: string) => (side === which ? text : result ? toInput(result[which], code) : "");

  useEffect(() => {
    if (!ready || !result) return;
    const sent = side === "send" ? text.trim() : toInput(result.send, from);
    const timer = window.setTimeout(() => {
      setRecents((list) => [{ from, to, amount: sent }, ...list.filter((p) => p.from !== from || p.to !== to)].slice(0, 6));
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [ready, from, to, text, side, result?.send]); // eslint-disable-line react-hooks/exhaustive-deps

  const say = (t: string, error = false) => setMessage({ text: t, error });

  function choose(nextFrom: string, nextTo: string, nextAmount?: string) {
    setFrom(nextFrom); setTo(nextTo); say("");
    if (nextAmount !== undefined) { setText(nextAmount); setSide("send"); }
  }

  function swap() {
    // Keep the money you were sending as the new amount to send.
    if (result) setText(toInput(result.receive, to));
    setSide("send");
    choose(to, from);
  }

  function reset() {
    setFrom("USD"); setTo("EUR"); setText("1"); setSide("send"); setFeeText("0");
    setTargets(DEFAULT_TARGETS); setFavorites([]); setRecents([]); setFailed({}); say("");
  }

  async function copy() {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(`${formatNumber(result.send, from)} ${from} = ${formatNumber(result.receive, to)} ${to}`);
      say("Conversion copied.");
    } catch { say("Copy was blocked by the browser.", true); }
  }

  function exportCsv() {
    if (!result) return;
    const rows: (string | number)[][] = [["From", "Amount", "To", "Converted", "Reference rate", "Fee %", "Rate date"]];
    Array.from(new Set([to, ...targets])).forEach((code) => {
      const r = rateFor(code);
      if (r) rows.push([from, result.send, code, result.send * r.rate * (1 - fee / 100), r.rate, fee, r.date]);
    });
    const url = URL.createObjectURL(new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url; a.download = "currency-conversion.csv";
    document.body.appendChild(a); a.click(); a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const isFavorite = favorites.some((p) => p.from === from && p.to === to);
  const toggleFavorite = () => setFavorites((list) => (isFavorite ? list.filter((p) => p.from !== from || p.to !== to) : [{ from, to }, ...list].slice(0, 12)));

  const codes = Array.from(new Set([...Object.keys(currencies), from, to])).sort();
  const popular = POPULAR.filter((c) => codes.includes(c));
  const label = (code: string) => `${code} — ${currencies[code] ?? code}`;
  const options = (
    <>
      <optgroup label="Popular">{popular.map((c) => <option key={c} value={c}>{label(c)}</option>)}</optgroup>
      <optgroup label="All others">{codes.filter((c) => !popular.includes(c)).map((c) => <option key={c} value={c}>{label(c)}</option>)}</optgroup>
    </>
  );

  const ageDays = current ? Math.floor((Date.now() - new Date(`${current.date}T00:00:00`).getTime()) / 86400000) : 0;

  const field = (which: Side, code: string, onCode: (c: string) => void, title: string) => (
    <div className="rcc-box">
      <label htmlFor={`rcc-${which}`}>{title}</label>
      <div>
        <input id={`rcc-${which}`} inputMode="decimal" autoComplete="off" maxLength={24} value={shown(which, code)} placeholder={busy && !current ? "Loading…" : "0"}
          onChange={(e) => { setSide(which); setText(e.target.value); say(""); }} />
        <select aria-label={`${title} currency`} value={code} onChange={(e) => onCode(e.target.value)}>{options}</select>
      </div>
      <small>{currencies[code] ?? code}</small>
    </div>
  );

  return (
    <ToolShell title="Currency Converter" onReset={reset} wide>
      <div className="rcc">
        <header className="rcc-hero">
          <span className="rcc-eyebrow">CURRENCY STUDIO · PRO</span>
          {result ? (
            <div aria-live="polite">
              <p>{formatNumber(result.send, from)} {from} =</p>
              <h2>{formatNumber(result.receive, to)} <span>{to}</span></h2>
            </div>
          ) : <h2>{busy && !current ? "Getting the latest rate…" : "Enter an amount to convert"}</h2>}
          {current && <p>1 {from} = {formatRate(current.rate)} {to} · 1 {to} ≈ {formatRate(1 / current.rate)} {from}</p>}
        </header>

        <div className="rcc-grid">
          <section className="rcc-card">
            <div className="rcc-heading">
              <h3>Convert</h3>
              <button type="button" className="rcc-btn" aria-pressed={isFavorite} onClick={toggleFavorite}>{isFavorite ? "★ Saved" : "☆ Save pair"}</button>
            </div>
            {field("send", from, (c) => choose(c, to), "You send")}
            <button type="button" className="rcc-swap" onClick={swap} aria-label="Swap currencies">⇅ Swap</button>
            {field("receive", to, (c) => choose(from, c), "They receive")}
            {text.trim() !== "" && amount === null && <p className="rcc-note is-error">Enter a number above zero, such as 1500.50 or 1,500.50.</p>}
            <div className="rcc-row">{[100, 500, 1000, 5000, 10000].map((n) => <button key={n} type="button" className="rcc-btn" onClick={() => { setText(String(n)); setSide("send"); }}>{n.toLocaleString()}</button>)}</div>
            <label className="rcc-fee"><span>Bank or card fee / markup (%)</span><input inputMode="decimal" value={feeText} maxLength={6} onChange={(e) => setFeeText(e.target.value)} /></label>
            {!feeValid && <p className="rcc-note is-error">Fee must be from 0 to less than 100.</p>}
            {result && fee > 0 && current && <p className="rcc-note">Fee cost: {formatNumber(result.send * current.rate - result.receive, to)} {to} (already deducted).</p>}

            {currentError && <p className="rcc-note is-error" role="alert">{currentError}{current ? ` Showing the saved rate fetched ${new Date(current.fetchedAt).toLocaleString()}.` : ""}</p>}
            {message.text && <p className={`rcc-note${message.error ? " is-error" : ""}`} role={message.error ? "alert" : "status"}>{message.text}</p>}
            {notice && <p className="rcc-note" role="status">{notice}</p>}

            <div className="rcc-row">
              <button type="button" className="rcc-primary" disabled={busy} onClick={() => { say(""); setNonce((n) => n + 1); }}>{busy ? "Updating…" : "↻ Refresh rates"}</button>
              <button type="button" className="rcc-btn" disabled={!result} onClick={() => void copy()}>Copy</button>
              <button type="button" className="rcc-btn" disabled={!result} onClick={exportCsv}>Export CSV</button>
            </div>
            {current && <p className="rcc-hint">{from === to ? "Same currency: 1:1." : `Rate date: ${current.date} · Source: Frankfurter · fetched ${new Date(current.fetchedAt).toLocaleTimeString()}`}{ageDays > 4 ? ` · This rate is ${ageDays} days old.` : ""}</p>}
          </section>

          <div className="rcc-column">
            <section className="rcc-card">
              <div className="rcc-heading"><h3>Compare currencies</h3><span className="rcc-hint">{targets.length}/{MAX_TARGETS}</span></div>
              <ul className="rcc-list">
                {targets.filter((code) => code !== from).map((code) => {
                  const r = rateFor(code);
                  const broken = failed[keyOf(from, code)];
                  return (
                    <li key={code}>
                      <button type="button" className="rcc-pick" onClick={() => choose(from, code)}><b>{code}</b><span>{currencies[code] ?? code}</span></button>
                      <div>
                        <strong>{r && result ? formatNumber(result.send * r.rate * (1 - fee / 100), code) : broken ? "Unavailable" : "…"}</strong>
                        <small>{r && broken ? "saved rate" : r ? r.date : ""}</small>
                      </div>
                      <button type="button" className="rcc-x" aria-label={`Remove ${code}`} onClick={() => setTargets((t) => t.filter((c) => c !== code))}>×</button>
                    </li>
                  );
                })}
              </ul>
              {targets.length < MAX_TARGETS && (
                <select className="rcc-add" aria-label="Add a currency to compare" value="" onChange={(e) => { if (e.target.value) setTargets((t) => [...t, e.target.value]); }}>
                  <option value="">+ Add currency</option>
                  {codes.filter((c) => !targets.includes(c)).map((c) => <option key={c} value={c}>{label(c)}</option>)}
                </select>
              )}
            </section>

            {current && (
              <section className="rcc-card">
                <h3>Quick table</h3>
                <table>
                  <thead><tr><th>{from}</th><th>{to}{fee > 0 ? " after fee" : ""}</th></tr></thead>
                  <tbody>{[1, 10, 100, 1000, 10000].map((n) => <tr key={n}><td>{n.toLocaleString()}</td><td>{formatNumber(n * current.rate * (1 - fee / 100), to)}</td></tr>)}</tbody>
                </table>
              </section>
            )}
          </div>
        </div>

        {(favorites.length > 0 || recents.length > 0) && (
          <section className="rcc-card">
            {favorites.length > 0 && <><h3>Saved pairs</h3><div className="rcc-row">{favorites.map((p) => <button key={keyOf(p.from, p.to)} type="button" className="rcc-btn" onClick={() => choose(p.from, p.to)}>★ {p.from} → {p.to}</button>)}</div></>}
            {recents.length > 0 && <><div className="rcc-heading"><h3>Recent</h3><button type="button" className="rcc-btn" onClick={() => setRecents([])}>Clear</button></div><div className="rcc-row">{recents.map((p) => <button key={keyOf(p.from, p.to)} type="button" className="rcc-btn" onClick={() => choose(p.from, p.to, p.amount)}>{p.amount} {p.from} → {p.to}</button>)}</div></>}
          </section>
        )}
        <p className="rcc-hint rcc-center">Reference rates are not guaranteed bank, card or cash rates and are not updated every second. Confirm the rate with your provider before sending money.</p>
      </div>

      <style jsx global>{`
        .rcc{--ink:#172033;--soft:#667085;--line:#e6e9f0;--brand:#ff5a1f;--brand-dark:#e64a14;display:grid;gap:16px;color:var(--ink)}
        .rcc *{box-sizing:border-box}
        .rcc h2,.rcc h3,.rcc p{margin:0}
        .rcc h3{font-size:15px}
        .rcc button,.rcc input,.rcc select{font-family:inherit}
        .rcc button:focus-visible,.rcc input:focus-visible,.rcc select:focus-visible{outline:3px solid rgba(255,90,31,.45);outline-offset:2px}
        .rcc button:disabled{opacity:.45;cursor:not-allowed}
        .rcc-hero{display:grid;gap:8px;padding:26px;border-radius:22px;color:#fff;background:radial-gradient(circle at 90% 0,#ff5a1f 0,transparent 55%),linear-gradient(135deg,#17120f,#33201a);overflow-wrap:anywhere}
        .rcc-hero p{font-size:13px;color:#f1ddd5}
        .rcc-hero h2{color:#fff;font-size:clamp(26px,5vw,46px);line-height:1.15;font-variant-numeric:tabular-nums}
        .rcc-hero h2 span{color:#ffb59a;font-size:.6em}
        .rcc-eyebrow{font-size:10px;font-weight:800;letter-spacing:.14em;color:#ffb59a}
        .rcc-grid{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr);gap:16px;align-items:start}
        .rcc-column{display:grid;gap:16px;min-width:0}
        .rcc-card{min-width:0;padding:18px;border:1px solid var(--line);border-radius:18px;background:#fff;box-shadow:0 8px 28px rgba(23,32,51,.05)}
        .rcc-heading{display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:12px}
        .rcc-box{display:grid;gap:6px;padding:13px;border:1px solid #d9dde7;border-radius:15px;background:#fbfcfe}
        .rcc-box label,.rcc-box small,.rcc-fee span{font-size:11px;font-weight:700;color:var(--soft)}
        .rcc-box>div{display:flex;gap:8px}
        .rcc-box input{flex:1;min-width:0;width:100%;border:0;background:transparent;font-size:27px;font-weight:800;color:var(--ink)}
        .rcc-box select{width:clamp(104px,38%,230px);flex:none;border:1px solid var(--line);border-radius:10px;background:#fff;color:var(--ink);padding:8px;font-weight:700}
        .rcc-swap{display:block;margin:8px auto;border:0;border-radius:99px;padding:8px 18px;background:#172033;color:#fff;font-size:12px;font-weight:800;cursor:pointer}
        .rcc-row{display:flex;flex-wrap:wrap;align-items:center;gap:7px;margin:11px 0}
        .rcc-btn{border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:999px;padding:8px 13px;font-size:11px;font-weight:700;cursor:pointer}
        .rcc-btn:hover:not(:disabled){border-color:var(--brand-dark);color:var(--brand-dark)}
        .rcc-btn[aria-pressed="true"]{background:#fff8e1;border-color:#f0cd6b;color:#855d00}
        .rcc-primary{flex:1;min-width:150px;border:0;border-radius:12px;padding:12px;color:#fff;font-weight:800;cursor:pointer;background:linear-gradient(135deg,#ff5a1f,#e64a14);box-shadow:0 9px 22px rgba(255,90,31,.28)}
        .rcc-fee{display:flex;justify-content:space-between;align-items:center;gap:10px}
        .rcc-fee input{width:90px;padding:9px;border:1px solid #d9dde7;border-radius:10px;background:#fff;color:var(--ink);text-align:right}
        .rcc-note{margin:9px 0!important;padding:10px 12px;border-radius:10px;font-size:12px;background:#fff3ee;color:#9a3412}
        .rcc-note.is-error{background:#fff0f0;color:#a61b1b}
        .rcc-hint{font-size:11px;color:var(--soft);line-height:1.6}
        .rcc-center{text-align:center}
        .rcc-list{list-style:none;margin:0 0 10px;padding:0}
        .rcc-list li{display:flex;align-items:center;gap:10px;padding:9px 0;border-top:1px solid var(--line)}
        .rcc-pick{flex:1;min-width:0;display:grid;text-align:left;border:0;background:transparent;color:var(--ink);cursor:pointer;padding:0}
        .rcc-pick span,.rcc-list small{font-size:10px;color:var(--soft)}
        .rcc-list li>div{display:grid;text-align:right;min-width:0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
        .rcc-x{flex:none;width:26px;height:26px;border:1px solid var(--line);border-radius:8px;background:#fff;color:var(--ink);cursor:pointer}
        .rcc-add{width:100%;padding:10px;border:1px dashed #cbd1de;border-radius:11px;background:#fff;color:var(--ink)}
        .rcc table{width:100%;margin-top:10px;border-collapse:collapse;font-size:12px;table-layout:fixed;font-variant-numeric:tabular-nums}
        .rcc th,.rcc td{padding:8px 4px;border-top:1px solid var(--line);text-align:right;overflow-wrap:anywhere}
        .rcc th:first-child,.rcc td:first-child{text-align:left}
        @media(max-width:760px){.rcc-grid{grid-template-columns:minmax(0,1fr)}.rcc-hero{padding:19px}.rcc-box input{font-size:22px}}
      `}</style>
    </ToolShell>
  );
}