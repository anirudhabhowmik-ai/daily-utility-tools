"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

type CurrencyResult = { amount: number; from: string; to: string; rate: number; date: string; source: string };
const fallbackCurrencies: Record<string, string> = {
  AUD: "Australian Dollar", BRL: "Brazilian Real", CAD: "Canadian Dollar", CHF: "Swiss Franc",
  CNY: "Chinese Renminbi", EUR: "Euro", GBP: "British Pound", HKD: "Hong Kong Dollar",
  INR: "Indian Rupee", JPY: "Japanese Yen", KRW: "South Korean Won", MXN: "Mexican Peso",
  NZD: "New Zealand Dollar", SEK: "Swedish Krona", SGD: "Singapore Dollar", USD: "US Dollar",
};

export default function CurrencyConverter() {
  const [currencies, setCurrencies] = useState(fallbackCurrencies);
  const [amount, setAmount] = useState("1");
  const [from, setFrom] = useState("USD");
  const [to, setTo] = useState("EUR");
  const [result, setResult] = useState<CurrencyResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [currencyNotice, setCurrencyNotice] = useState("");
  const [history, setHistory] = useState<CurrencyResult[]>([]);
  const conversionRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/tools/currency-converter/rates?list=1", { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("Currency list is currently unavailable.");
        return response.json() as Promise<Record<string, string>>;
      })
      .then((list) => {
        if (list && Object.keys(list).length) setCurrencies(list);
      })
      .catch((reason: unknown) => {
        if (!(reason instanceof DOMException && reason.name === "AbortError")) {
          setCurrencyNotice("Using a short built-in currency list because the live list could not be loaded.");
        }
      });
    return () => controller.abort();
  }, []);

  const numericAmount = Number(amount);
  const amountError = amount.trim() === "" || !Number.isFinite(numericAmount) || numericAmount <= 0
    ? "Enter an amount greater than zero."
    : "";
  const sortedCurrencies = useMemo(() => Object.entries(currencies).sort(([a], [b]) => a.localeCompare(b)), [currencies]);

  const saveResult = (next: CurrencyResult) => {
    setResult(next);
    setHistory((previous) => [next, ...previous.filter((item) => item.from !== next.from || item.to !== next.to)].slice(0, 5));
  };

  const convert = async () => {
    setError("");
    setStatus("");
    setResult(null);
    if (amountError) {
      setError(amountError);
      return;
    }
    if (from === to) {
      conversionRequest.current?.abort();
      saveResult({ amount: numericAmount, from, to, rate: 1, date: new Date().toISOString().slice(0, 10), source: "Local 1:1 conversion" });
      setStatus("Same-currency conversion uses a 1:1 rate.");
      return;
    }
    conversionRequest.current?.abort();
    const controller = new AbortController();
    conversionRequest.current = controller;
    setLoading(true);
    try {
      const response = await fetch(`/tools/currency-converter/rates?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, { signal: controller.signal });
      if (!response.ok) throw new Error("The exchange-rate service could not complete this conversion. Try again shortly.");
      const data = await response.json() as { amount?: number; base?: string; date?: string; rates?: Record<string, number> };
      const rate = data.rates?.[to] ?? Number.NaN;
      if (!Number.isFinite(rate) || !data.date) throw new Error("The exchange-rate service returned an incomplete result.");
      const convertedAmount = numericAmount * rate;
      if (!Number.isFinite(convertedAmount)) throw new Error("The converted amount is too large to represent.");
      saveResult({ amount: numericAmount, from, to, rate, date: data.date, source: "Frankfurter" });
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(reason instanceof Error ? reason.message : "Unable to retrieve an exchange rate. Check your connection and try again.");
      }
    } finally {
      if (conversionRequest.current === controller) {
        conversionRequest.current = null;
        setLoading(false);
      }
    }
  };

  const reset = () => {
    conversionRequest.current?.abort();
    conversionRequest.current = null;
    setAmount("1"); setFrom("USD"); setTo("EUR"); setResult(null); setLoading(false);
    setError(""); setStatus(""); setCurrencyNotice(""); setHistory([]);
  };
  const swap = () => { setFrom(to); setTo(from); setResult(null); setError(""); setStatus(""); };
  const copy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(`${new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(result.amount * result.rate)} ${result.to}`);
      setStatus("Converted amount copied.");
    } catch { setError("Copy is unavailable in this browser."); }
  };

  return (
    <ToolShell title="Currency Converter" onReset={reset} wide>
      <div className="suite-workspace">
        <div className="suite-workspace-intro"><div><span className="suite-eyebrow">CURRENCY CONVERTER · LIVE REFERENCE RATES</span><p>Convert an amount using a published reference rate, and check the rate date before you use it.</p></div><span className="suite-local-badge">Rate lookup uses Frankfurter</span></div>
        <div className="suite-grid">
          <section className="suite-card">
            <h3>Conversion details</h3>
            <label className="suite-field"><span>Amount</span><input className="tool-input" type="number" min="0" step="any" inputMode="decimal" value={amount} disabled={loading} onChange={(event) => { setAmount(event.target.value); setResult(null); setError(""); setStatus(""); }} aria-describedby="currency-amount-help" /></label>
            <p className="suite-muted" id="currency-amount-help">Enter a positive amount. Decimal values are supported.</p>
            <div className="suite-two-fields">
              <label className="suite-field"><span>From currency</span><select className="tool-input" value={from} disabled={loading} onChange={(event) => { setFrom(event.target.value); setResult(null); setError(""); }} aria-label="From currency">{sortedCurrencies.map(([code, name]) => <option key={code} value={code}>{code} — {name}</option>)}</select></label>
              <label className="suite-field"><span>To currency</span><select className="tool-input" value={to} disabled={loading} onChange={(event) => { setTo(event.target.value); setResult(null); setError(""); }} aria-label="To currency">{sortedCurrencies.map(([code, name]) => <option key={code} value={code}>{code} — {name}</option>)}</select></label>
            </div>
            <div className="suite-actions"><button className="tool-secondary-button" type="button" disabled={loading} onClick={swap}>Swap currencies</button><button className="btn" type="button" onClick={() => void convert()} disabled={loading}>{loading ? "Getting rate…" : "Convert currency"}</button></div>
            {currencyNotice && <p className="suite-message" role="status">{currencyNotice}</p>}
            {error && <p className="suite-message is-error" role="alert">{error}</p>}
            {status && !error && <p className="suite-message" role="status">{status}</p>}
          </section>
          <section className="suite-card" aria-live="polite">
            <h3>Converted amount</h3>
            {result ? <><div className="suite-age-hero"><strong>{new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(result.amount * result.rate)}</strong><span>{result.to}</span></div><p>{new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(result.amount)} {result.from} = {new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(result.amount * result.rate)} {result.to}</p><p className="suite-muted">Rate: 1 {result.from} = {result.rate.toPrecision(7)} {result.to}<br />Rate date: {result.date} · Source: {result.source}</p><button className="tool-secondary-button" type="button" onClick={() => void copy()}>Copy converted amount</button></> : <p className="suite-muted">{loading ? "Retrieving the latest available reference rate…" : "Your converted amount and rate date will appear here."}</p>}
            <p className="suite-muted">Reference rates are not guaranteed transaction, card, or cash-exchange rates. Rates may be delayed or unavailable for some currencies.</p>
            {history.length > 0 && <div className="suite-history"><h4>Recent pairs</h4>{history.map((item) => <button key={`${item.from}-${item.to}`} type="button" className="tool-secondary-button" onClick={() => { setAmount(String(item.amount)); setFrom(item.from); setTo(item.to); setResult(null); setStatus("Pair restored. Convert again to fetch a fresh rate."); }}>{item.from} → {item.to} · {item.amount}</button>)}</div>}
          </section>
        </div>
      </div>
    </ToolShell>
  );
}
