"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type CalculationMode = "exclusive" | "inclusive";
type TaxType = "intra" | "inter";
type TabId = "calculator" | "invoice" | "history";
type ToastTone = "ok" | "err";

type CalcResult = {
  base: number;
  gst: number;
  cgst: number;
  sgst: number;
  igst: number;
  total: number;
  roundOff: number;
  payable: number;
};

type HistoryEntry = {
  id: string;
  createdAt: number;
  amount: number;
  rate: number;
  mode: CalculationMode;
  taxType: TaxType;
  base: number;
  gst: number;
  payable: number;
};

type InvoiceItem = {
  id: string;
  description: string;
  hsn: string;
  qty: string;
  rate: string;
  gstRate: string;
  inclusive: boolean;
};

/* ------------------------------------------------------------------ */
/*  Constants & helpers                                                */
/* ------------------------------------------------------------------ */

const GST_RATES = [0, 0.25, 3, 5, 12, 18, 28];

const TABS: { id: TabId; label: string }[] = [
  { id: "calculator", label: "Calculator" },
  { id: "invoice", label: "Invoice builder" },
  { id: "history", label: "History" },
];

const HISTORY_KEY = "gst-pro-history-v1";

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const currency = (value: number) =>
  inr.format(Number.isFinite(value) ? value : 0);

const round2 = (value: number) =>
  Math.round((value + Number.EPSILON) * 100) / 100;

const toNumber = (value: string) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

const formatRate = (value: number) => {
  if (!Number.isFinite(value)) return "0";
  return String(Math.round(value * 100) / 100);
};

const sanitizeDecimal = (raw: string, decimals = 2) => {
  let value = raw.replace(/[^\d.]/g, "");
  const firstDot = value.indexOf(".");
  if (firstDot !== -1) {
    value =
      value.slice(0, firstDot + 1) + value.slice(firstDot + 1).replace(/\./g, "");
  }
  const [intPart, decPart] = value.split(".");
  const cleanInt = intPart.replace(/^0+(?=\d)/, "");
  if (decPart === undefined) return cleanInt;
  return `${cleanInt}.${decPart.slice(0, decimals)}`;
};

const formatDate = (timestamp: number) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));

/* ------------------------- number to words ------------------------ */

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];

const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];

const twoDigits = (n: number): string => {
  if (n < 20) return ONES[n];
  const tens = Math.floor(n / 10);
  const ones = n % 10;
  return `${TENS[tens]}${ones ? ` ${ONES[ones]}` : ""}`;
};

const threeDigits = (n: number): string => {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundreds) parts.push(`${ONES[hundreds]} Hundred`);
  if (rest) parts.push(twoDigits(rest));
  return parts.join(" ");
};

const integerToWords = (num: number): string => {
  if (!Number.isFinite(num) || num < 0) return "";
  const n = Math.floor(num);
  if (n === 0) return "Zero";

  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const rest = n % 1000;

  const parts: string[] = [];
  if (crore) parts.push(`${integerToWords(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rest) parts.push(threeDigits(rest));
  return parts.join(" ");
};

const amountInWords = (value: number): string => {
  if (!Number.isFinite(value)) return "";
  const rounded = Math.round(Math.abs(value) * 100) / 100;
  let rupees = Math.floor(rounded);
  let paise = Math.round((rounded - rupees) * 100);
  if (paise === 100) {
    rupees += 1;
    paise = 0;
  }
  let out = `Rupees ${integerToWords(rupees)}`;
  if (paise > 0) out += ` and ${twoDigits(paise)} Paise`;
  return `${out} Only`;
};

/* --------------------------- clipboard ---------------------------- */

const copyToClipboard = async (text: string): Promise<boolean> => {
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof window !== "undefined" &&
      window.isSecureContext
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to legacy path */
  }

  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "-1000px";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
};

/* ----------------------------- ids -------------------------------- */

let idCounter = 0;
const uid = () => `gst-${++idCounter}-${Date.now().toString(36)}`;

const createItem = (): InvoiceItem => ({
  id: uid(),
  description: "",
  hsn: "",
  qty: "1",
  rate: "",
  gstRate: "18",
  inclusive: false,
});

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function GSTCalculator() {
  /* ----------------------------- tabs ----------------------------- */
  const [tab, setTab] = useState<TabId>("calculator");

  /* ------------------------- calculator --------------------------- */
  const [amount, setAmount] = useState("1000");
  const [rateInput, setRateInput] = useState("18");
  const [mode, setMode] = useState<CalculationMode>("exclusive");
  const [taxType, setTaxType] = useState<TaxType>("intra");
  const [roundOff, setRoundOff] = useState(false);

  /* --------------------------- invoice ---------------------------- */
  const [items, setItems] = useState<InvoiceItem[]>(() => [createItem()]);
  const [invoiceNo, setInvoiceNo] = useState("INV-001");
  const [customer, setCustomer] = useState("");
  const [invoiceTaxType, setInvoiceTaxType] = useState<TaxType>("intra");
  const [invoiceRound, setInvoiceRound] = useState(false);

  /* --------------------------- history ---------------------------- */
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [historyReady, setHistoryReady] = useState(false);

  /* ---------------------------- toast ----------------------------- */
  const [toast, setToast] = useState<{ id: number; message: string; tone: ToastTone } | null>(
    null
  );
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const notify = useCallback((message: string, tone: ToastTone = "ok") => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), message, tone });
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    []
  );

  /* ------------------------ history storage ----------------------- */

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(HISTORY_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const clean = parsed.filter(
            (entry): entry is HistoryEntry =>
              !!entry &&
              typeof entry === "object" &&
              typeof (entry as HistoryEntry).id === "string" &&
              Number.isFinite((entry as HistoryEntry).payable)
          );
          setHistory(clean);
        }
      }
    } catch {
      /* ignore corrupt storage */
    }
    setHistoryReady(true);
  }, []);

  useEffect(() => {
    if (!historyReady) return;
    try {
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 60)));
    } catch {
      /* storage full / unavailable */
    }
  }, [history, historyReady]);

  /* ---------------------- calculator result ----------------------- */

  const numericAmount = Number(amount);
  const numericRate = Number(rateInput);

  const amountValid =
    amount.trim() !== "" && Number.isFinite(numericAmount) && numericAmount >= 0;

  const rateValid =
    rateInput.trim() !== "" &&
    Number.isFinite(numericRate) &&
    numericRate >= 0 &&
    numericRate <= 100;

  const result = useMemo<CalcResult | null>(() => {
    if (!amountValid || !rateValid) return null;

    const factor = numericRate / 100;
    let base: number;
    let gst: number;
    let total: number;

    if (mode === "exclusive") {
      base = round2(numericAmount);
      gst = round2(base * factor);
      total = round2(base + gst);
    } else {
      total = round2(numericAmount);
      base = round2(total / (1 + factor));
      gst = round2(total - base);
    }

    const cgst = taxType === "intra" ? round2(gst / 2) : 0;
    const sgst = taxType === "intra" ? round2(gst - cgst) : 0;
    const igst = taxType === "inter" ? gst : 0;

    const payable = roundOff ? Math.round(total) : total;
    const roundOffValue = round2(payable - total);

    return { base, gst, cgst, sgst, igst, total, roundOff: roundOffValue, payable };
  }, [amountValid, rateValid, numericAmount, numericRate, mode, taxType, roundOff]);

  /* ------------------------ invoice totals ------------------------ */

  const invoiceTotals = useMemo(() => {
    const lines = items.map((item) => {
      const qty = toNumber(item.qty);
      const price = toNumber(item.rate);
      const pct = toNumber(item.gstRate);
      const factor = pct / 100;
      const gross = round2(qty * price);

      let base: number;
      let gst: number;
      let total: number;

      if (item.inclusive) {
        total = gross;
        base = round2(total / (1 + factor));
        gst = round2(total - base);
      } else {
        base = gross;
        gst = round2(base * factor);
        total = round2(base + gst);
      }

      return { id: item.id, qty, price, pct, base, gst, total };
    });

    const taxable = round2(lines.reduce((sum, line) => sum + line.base, 0));
    const gst = round2(lines.reduce((sum, line) => sum + line.gst, 0));
    const total = round2(taxable + gst);

    const cgst = invoiceTaxType === "intra" ? round2(gst / 2) : 0;
    const sgst = invoiceTaxType === "intra" ? round2(gst - cgst) : 0;
    const igst = invoiceTaxType === "inter" ? gst : 0;

    const payable = invoiceRound ? Math.round(total) : total;
    const roundOffValue = round2(payable - total);

    return {
      lines,
      taxable,
      gst,
      cgst,
      sgst,
      igst,
      total,
      payable,
      roundOff: roundOffValue,
    };
  }, [items, invoiceTaxType, invoiceRound]);

  /* ---------------------- invoice item edits ---------------------- */

  const updateItem = (id: string, patch: Partial<InvoiceItem>) =>
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );

  const addItem = () => setItems((prev) => [...prev, createItem()]);

  const removeItem = (id: string) =>
    setItems((prev) => (prev.length <= 1 ? prev : prev.filter((item) => item.id !== id)));

  const duplicateItem = (id: string) =>
    setItems((prev) => {
      const index = prev.findIndex((item) => item.id === id);
      if (index === -1) return prev;
      const copy: InvoiceItem = { ...prev[index], id: uid() };
      const next = [...prev];
      next.splice(index + 1, 0, copy);
      return next;
    });

  const clearInvoice = () => {
    setItems([createItem()]);
    setInvoiceNo("INV-001");
    setCustomer("");
    setInvoiceTaxType("intra");
    setInvoiceRound(false);
    notify("Invoice cleared");
  };

  /* ------------------------- text builders ------------------------ */

  const buildCalcText = () => {
    if (!result) return "";
    const half = formatRate(numericRate / 2);
    const lines = [
      "GST CALCULATION",
      "--------------------------------",
      `Entered amount : ${currency(numericAmount)} (${
        mode === "exclusive" ? "excluding GST" : "including GST"
      })`,
      `GST rate       : ${formatRate(numericRate)}%`,
      `Taxable value  : ${currency(result.base)}`,
      ...(taxType === "intra"
        ? [
            `CGST @ ${half}%  : ${currency(result.cgst)}`,
            `SGST @ ${half}%  : ${currency(result.sgst)}`,
          ]
        : [`IGST @ ${formatRate(numericRate)}%  : ${currency(result.igst)}`]),
      `Total GST      : ${currency(result.gst)}`,
      ...(result.roundOff !== 0
        ? [`Round off      : ${currency(result.roundOff)}`]
        : []),
      `Total payable  : ${currency(result.payable)}`,
      `In words       : ${amountInWords(result.payable)}`,
    ];
    return lines.join("\n");
  };

  const buildInvoiceText = () => {
    const header = [
      "TAX INVOICE",
      "--------------------------------",
      `Invoice no : ${invoiceNo || "-"}`,
      `Customer   : ${customer || "-"}`,
      `Supply     : ${invoiceTaxType === "intra" ? "Intra-state (CGST + SGST)" : "Inter-state (IGST)"}`,
      "--------------------------------",
    ];

    const rows = invoiceTotals.lines.map((line, index) => {
      const item = items[index];
      return `${index + 1}. ${item.description || "Item"}${
        item.hsn ? ` [HSN ${item.hsn}]` : ""
      } — Qty ${formatRate(line.qty)} × ${currency(line.price)} @ ${formatRate(
        line.pct
      )}% | Taxable ${currency(line.base)} | GST ${currency(line.gst)} | Total ${currency(
        line.total
      )}`;
    });

    const totals = [
      "--------------------------------",
      `Taxable value : ${currency(invoiceTotals.taxable)}`,
      ...(invoiceTaxType === "intra"
        ? [
            `CGST          : ${currency(invoiceTotals.cgst)}`,
            `SGST          : ${currency(invoiceTotals.sgst)}`,
          ]
        : [`IGST          : ${currency(invoiceTotals.igst)}`]),
      `Total GST     : ${currency(invoiceTotals.gst)}`,
      ...(invoiceTotals.roundOff !== 0
        ? [`Round off     : ${currency(invoiceTotals.roundOff)}`]
        : []),
      `Invoice total : ${currency(invoiceTotals.payable)}`,
      `In words      : ${amountInWords(invoiceTotals.payable)}`,
    ];

    return [...header, ...rows, ...totals].join("\n");
  };

  /* --------------------------- actions ---------------------------- */

  const copyCalculation = async () => {
    if (!result) return;
    const ok = await copyToClipboard(buildCalcText());
    notify(
      ok ? "Calculation copied to clipboard" : "Could not copy. Please copy manually.",
      ok ? "ok" : "err"
    );
  };

  const copyInvoice = async () => {
    const ok = await copyToClipboard(buildInvoiceText());
    notify(ok ? "Invoice copied to clipboard" : "Could not copy. Please try again.", ok ? "ok" : "err");
  };

  const saveToHistory = () => {
    if (!result) return;
    const entry: HistoryEntry = {
      id: uid(),
      createdAt: Date.now(),
      amount: numericAmount,
      rate: numericRate,
      mode,
      taxType,
      base: result.base,
      gst: result.gst,
      payable: result.payable,
    };
    setHistory((prev) => [entry, ...prev].slice(0, 60));
    notify("Saved to history");
  };

  const loadHistoryEntry = (entry: HistoryEntry) => {
    setAmount(String(entry.amount));
    setRateInput(String(entry.rate));
    setMode(entry.mode);
    setTaxType(entry.taxType);
    setTab("calculator");
    notify("Loaded from history");
  };

  const deleteHistoryEntry = (id: string) =>
    setHistory((prev) => prev.filter((entry) => entry.id !== id));

  const clearHistory = () => {
    setHistory([]);
    notify("History cleared");
  };

  const handleReset = () => {
    if (tab === "invoice") {
      clearInvoice();
      return;
    }
    setAmount("1000");
    setRateInput("18");
    setMode("exclusive");
    setTaxType("intra");
    setRoundOff(false);
    notify("Calculator reset");
  };

  const handlePrint = () => {
    if (typeof window !== "undefined") window.print();
  };

  /* ---------------------------- derived --------------------------- */

  const heroValue = result
    ? currency(mode === "exclusive" ? result.payable : result.base)
    : "—";

  const heroLabel = mode === "exclusive" ? "Total payable" : "Base amount";
  const heroSub = mode === "exclusive" ? "Inclusive of GST" : "Exclusive of GST";

  const halfRate = formatRate(numericRate / 2);

  /* ----------------------------- render --------------------------- */

  return (
    <div className="gst-app">
      {/* ============================ HEADER ========================= */}
      <header className="gst-head gst-noprint">
        <div className="gst-head-left">
          <span className="gst-eyebrow">
            <span className="gst-dot" aria-hidden="true" />
            GST Suite · India
          </span>
          <h1>
            GST Calculator <em>Pro</em>
          </h1>
          <p>
            Add or remove GST, split CGST / SGST / IGST, build multi-item invoices and
            keep a saved history — everything stays in your browser.
          </p>
        </div>
        <button type="button" className="gst-ghost" onClick={handleReset}>
          Reset
        </button>
      </header>

      {/* ============================= TABS ========================== */}
      <div className="gst-tabs gst-noprint" role="tablist" aria-label="GST tool sections">
        {TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            aria-selected={tab === entry.id}
            className={tab === entry.id ? "is-active" : ""}
            onClick={() => setTab(entry.id)}
          >
            {entry.label}
            {entry.id === "history" && history.length > 0 && (
              <span className="gst-badge">{history.length}</span>
            )}
          </button>
        ))}
      </div>

      {/* ========================== CALCULATOR ======================= */}
      {tab === "calculator" && (
        <div className="gst-grid">
          <section className="gst-card">
            <div className="gst-card-head">
              <h2>Calculation</h2>
              <span className="gst-pill">
                {mode === "exclusive" ? "Adding GST" : "Removing GST"}
              </span>
            </div>

            {/* Amount */}
            <div className="gst-field">
              <div className="gst-label-row">
                <label htmlFor="gst-amount">Amount</label>
                <span className="gst-hint-inline">INR · ₹</span>
              </div>
              <div className={`gst-input-wrap ${amountValid ? "" : "has-error"}`}>
                <span className="gst-prefix" aria-hidden="true">
                  ₹
                </span>
                <input
                  id="gst-amount"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.00"
                  value={amount}
                  onChange={(event) => setAmount(sanitizeDecimal(event.target.value))}
                />
                {amount !== "" && (
                  <button
                    type="button"
                    className="gst-clear"
                    onClick={() => setAmount("")}
                    aria-label="Clear amount"
                  >
                    ×
                  </button>
                )}
              </div>
              {!amountValid && (
                <span className="gst-error">Enter a valid amount of zero or more.</span>
              )}
            </div>

            {/* Mode */}
            <div className="gst-field">
              <label>Calculation type</label>
              <div className="gst-seg">
                <button
                  type="button"
                  aria-pressed={mode === "exclusive"}
                  className={mode === "exclusive" ? "is-active" : ""}
                  onClick={() => setMode("exclusive")}
                >
                  <strong>Add GST</strong>
                  <small>Amount excludes GST</small>
                </button>
                <button
                  type="button"
                  aria-pressed={mode === "inclusive"}
                  className={mode === "inclusive" ? "is-active" : ""}
                  onClick={() => setMode("inclusive")}
                >
                  <strong>Remove GST</strong>
                  <small>Amount includes GST</small>
                </button>
              </div>
            </div>

            {/* Rate */}
            <div className="gst-field">
              <div className="gst-label-row">
                <label>GST rate</label>
                <span className="gst-hint-inline">Preset or custom</span>
              </div>
              <div className="gst-chips">
                {GST_RATES.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={
                      rateInput !== "" && Number(rateInput) === preset ? "is-active" : ""
                    }
                    onClick={() => setRateInput(String(preset))}
                  >
                    {preset}%
                  </button>
                ))}
              </div>
              <div className={`gst-input-wrap gst-suffix-wrap ${rateValid ? "" : "has-error"}`}>
                <input
                  inputMode="decimal"
                  aria-label="Custom GST rate"
                  placeholder="18"
                  value={rateInput}
                  onChange={(event) => setRateInput(sanitizeDecimal(event.target.value))}
                />
                <span className="gst-suffix" aria-hidden="true">
                  %
                </span>
              </div>
              {!rateValid && (
                <span className="gst-error">GST rate must be between 0 and 100.</span>
              )}
            </div>

            {/* Tax type */}
            <div className="gst-field">
              <label>Transaction type</label>
              <div className="gst-seg">
                <button
                  type="button"
                  aria-pressed={taxType === "intra"}
                  className={taxType === "intra" ? "is-active" : ""}
                  onClick={() => setTaxType("intra")}
                >
                  <strong>Intra-state</strong>
                  <small>CGST + SGST</small>
                </button>
                <button
                  type="button"
                  aria-pressed={taxType === "inter"}
                  className={taxType === "inter" ? "is-active" : ""}
                  onClick={() => setTaxType("inter")}
                >
                  <strong>Inter-state</strong>
                  <small>IGST</small>
                </button>
              </div>
            </div>

            {/* Round off */}
            <label className="gst-switch">
              <span className="gst-switch-text">
                <strong>Round off total</strong>
                <small>Round the payable amount to the nearest rupee</small>
              </span>
              <input
                type="checkbox"
                className="gst-switch-input"
                checked={roundOff}
                onChange={(event) => setRoundOff(event.target.checked)}
              />
              <span className="gst-track" aria-hidden="true">
                <span className="gst-knob" />
              </span>
            </label>

            <p className="gst-hint">
              Intra-state means the supplier and the place of supply are in the same
              state or union territory. Inter-state means they are in different states
              or union territories.
            </p>
          </section>

          {/* ------------------------ RESULT CARD ------------------------ */}
          <section className="gst-card gst-result-card">
            <div className="gst-hero" aria-live="polite">
              <span className="gst-hero-label">{heroLabel}</span>
              <strong className="gst-hero-value">{heroValue}</strong>
              <span className="gst-hero-sub">{heroSub}</span>
              {result && (
                <div className="gst-hero-tags">
                  <span>{formatRate(numericRate)}% GST</span>
                  <span>{taxType === "intra" ? "CGST + SGST" : "IGST"}</span>
                </div>
              )}
            </div>

            <dl className="gst-rows">
              <div className="gst-row">
                <dt>Taxable value</dt>
                <dd>{result ? currency(result.base) : "—"}</dd>
              </div>
              <div className="gst-row">
                <dt>GST rate</dt>
                <dd>{rateValid ? `${formatRate(numericRate)}%` : "—"}</dd>
              </div>

              {taxType === "intra" ? (
                <>
                  <div className="gst-row sub">
                    <dt>CGST @ {halfRate}%</dt>
                    <dd>{result ? currency(result.cgst) : "—"}</dd>
                  </div>
                  <div className="gst-row sub">
                    <dt>SGST @ {halfRate}%</dt>
                    <dd>{result ? currency(result.sgst) : "—"}</dd>
                  </div>
                </>
              ) : (
                <div className="gst-row sub">
                  <dt>IGST @ {formatRate(numericRate)}%</dt>
                  <dd>{result ? currency(result.igst) : "—"}</dd>
                </div>
              )}

              <div className="gst-row">
                <dt>Total GST</dt>
                <dd>{result ? currency(result.gst) : "—"}</dd>
              </div>

              {result && result.roundOff !== 0 && (
                <div className="gst-row">
                  <dt>Round off</dt>
                  <dd>{currency(result.roundOff)}</dd>
                </div>
              )}

              <div className="gst-row total">
                <dt>Total payable</dt>
                <dd>{result ? currency(result.payable) : "—"}</dd>
              </div>
            </dl>

            {result && (
              <div className="gst-words">
                <span>Amount in words</span>
                <p>{amountInWords(result.payable)}</p>
              </div>
            )}

            <div className="gst-actions gst-noprint">
              <button
                type="button"
                className="gst-btn primary"
                onClick={copyCalculation}
                disabled={!result}
              >
                Copy
              </button>
              <button
                type="button"
                className="gst-btn"
                onClick={saveToHistory}
                disabled={!result}
              >
                Save
              </button>
              <button
                type="button"
                className="gst-btn"
                onClick={handlePrint}
                disabled={!result}
              >
                Print
              </button>
            </div>
          </section>
        </div>
      )}

      {/* =========================== INVOICE ========================= */}
      {tab === "invoice" && (
        <div className="gst-grid">
          <section className="gst-card">
            <div className="gst-card-head">
              <h2>Invoice items</h2>
              <span className="gst-pill">
                {items.length} item{items.length === 1 ? "" : "s"}
              </span>
            </div>

            <div className="gst-inline-fields">
              <div className="gst-mini">
                <label htmlFor="inv-no">Invoice no.</label>
                <input
                  id="inv-no"
                  value={invoiceNo}
                  onChange={(event) => setInvoiceNo(event.target.value)}
                  placeholder="INV-001"
                />
              </div>
              <div className="gst-mini">
                <label htmlFor="inv-customer">Customer</label>
                <input
                  id="inv-customer"
                  value={customer}
                  onChange={(event) => setCustomer(event.target.value)}
                  placeholder="Optional"
                />
              </div>
            </div>

            <div className="gst-field gst-field-tight">
              <label>Transaction type</label>
              <div className="gst-seg">
                <button
                  type="button"
                  aria-pressed={invoiceTaxType === "intra"}
                  className={invoiceTaxType === "intra" ? "is-active" : ""}
                  onClick={() => setInvoiceTaxType("intra")}
                >
                  <strong>Intra-state</strong>
                  <small>CGST + SGST</small>
                </button>
                <button
                  type="button"
                  aria-pressed={invoiceTaxType === "inter"}
                  className={invoiceTaxType === "inter" ? "is-active" : ""}
                  onClick={() => setInvoiceTaxType("inter")}
                >
                  <strong>Inter-state</strong>
                  <small>IGST</small>
                </button>
              </div>
            </div>

            <div className="gst-items">
              {items.map((item, index) => {
                const line = invoiceTotals.lines[index];
                return (
                  <div className="gst-item" key={item.id}>
                    <div className="gst-item-head">
                      <span className="gst-item-index">Item {index + 1}</span>
                      <div className="gst-item-actions">
                        <label className="gst-mini-check">
                          <input
                            type="checkbox"
                            checked={item.inclusive}
                            onChange={(event) =>
                              updateItem(item.id, { inclusive: event.target.checked })
                            }
                          />
                          <span>Rate incl. GST</span>
                        </label>
                        <button
                          type="button"
                          className="gst-icon-btn"
                          onClick={() => duplicateItem(item.id)}
                          aria-label="Duplicate item"
                          title="Duplicate item"
                        >
                          ⧉
                        </button>
                        <button
                          type="button"
                          className="gst-icon-btn danger"
                          onClick={() => removeItem(item.id)}
                          disabled={items.length === 1}
                          aria-label="Remove item"
                          title="Remove item"
                        >
                          ✕
                        </button>
                      </div>
                    </div>

                    <div className="gst-item-grid">
                      <div className="gst-mini full">
                        <label>Description</label>
                        <input
                          value={item.description}
                          onChange={(event) =>
                            updateItem(item.id, { description: event.target.value })
                          }
                          placeholder="Product or service"
                        />
                      </div>
                      <div className="gst-mini">
                        <label>HSN / SAC</label>
                        <input
                          value={item.hsn}
                          onChange={(event) =>
                            updateItem(item.id, { hsn: event.target.value })
                          }
                          placeholder="e.g. 9983"
                        />
                      </div>
                      <div className="gst-mini">
                        <label>Qty</label>
                        <input
                          inputMode="decimal"
                          value={item.qty}
                          onChange={(event) =>
                            updateItem(item.id, {
                              qty: sanitizeDecimal(event.target.value, 3),
                            })
                          }
                        />
                      </div>
                      <div className="gst-mini">
                        <label>Rate (₹)</label>
                        <input
                          inputMode="decimal"
                          value={item.rate}
                          onChange={(event) =>
                            updateItem(item.id, { rate: sanitizeDecimal(event.target.value) })
                          }
                          placeholder="0.00"
                        />
                      </div>
                      <div className="gst-mini">
                        <label>GST %</label>
                        <input
                          list="gst-rate-options"
                          inputMode="decimal"
                          value={item.gstRate}
                          onChange={(event) =>
                            updateItem(item.id, {
                              gstRate: sanitizeDecimal(event.target.value),
                            })
                          }
                          placeholder="18"
                        />
                      </div>
                    </div>

                    <div className="gst-item-foot">
                      <span>Taxable {currency(line.base)}</span>
                      <span>GST {currency(line.gst)}</span>
                      <span className="strong">Total {currency(line.total)}</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <button type="button" className="gst-add-item" onClick={addItem}>
              + Add another item
            </button>

            <datalist id="gst-rate-options">
              {GST_RATES.map((preset) => (
                <option key={preset} value={preset} />
              ))}
            </datalist>
          </section>

          {/* ---------------------- INVOICE TOTALS ---------------------- */}
          <section className="gst-card gst-result-card">
            <div className="gst-hero">
              <span className="gst-hero-label">Invoice total</span>
              <strong className="gst-hero-value">
                {currency(invoiceTotals.payable)}
              </strong>
              <span className="gst-hero-sub">
                {invoiceTaxType === "intra"
                  ? "Intra-state · CGST + SGST"
                  : "Inter-state · IGST"}
              </span>
              <div className="gst-hero-tags">
                <span>{items.length} item{items.length === 1 ? "" : "s"}</span>
                <span>{invoiceNo || "No invoice no."}</span>
              </div>
            </div>

            <dl className="gst-rows">
              <div className="gst-row">
                <dt>Taxable value</dt>
                <dd>{currency(invoiceTotals.taxable)}</dd>
              </div>

              {invoiceTaxType === "intra" ? (
                <>
                  <div className="gst-row sub">
                    <dt>CGST</dt>
                    <dd>{currency(invoiceTotals.cgst)}</dd>
                  </div>
                  <div className="gst-row sub">
                    <dt>SGST</dt>
                    <dd>{currency(invoiceTotals.sgst)}</dd>
                  </div>
                </>
              ) : (
                <div className="gst-row sub">
                  <dt>IGST</dt>
                  <dd>{currency(invoiceTotals.igst)}</dd>
                </div>
              )}

              <div className="gst-row">
                <dt>Total GST</dt>
                <dd>{currency(invoiceTotals.gst)}</dd>
              </div>

              {invoiceTotals.roundOff !== 0 && (
                <div className="gst-row">
                  <dt>Round off</dt>
                  <dd>{currency(invoiceTotals.roundOff)}</dd>
                </div>
              )}

              <div className="gst-row total">
                <dt>Invoice total</dt>
                <dd>{currency(invoiceTotals.payable)}</dd>
              </div>
            </dl>

            <label className="gst-switch gst-switch-tight">
              <span className="gst-switch-text">
                <strong>Round off total</strong>
                <small>Nearest rupee</small>
              </span>
              <input
                type="checkbox"
                className="gst-switch-input"
                checked={invoiceRound}
                onChange={(event) => setInvoiceRound(event.target.checked)}
              />
              <span className="gst-track" aria-hidden="true">
                <span className="gst-knob" />
              </span>
            </label>

            <div className="gst-words">
              <span>Amount in words</span>
              <p>{amountInWords(invoiceTotals.payable)}</p>
            </div>

            <div className="gst-actions gst-noprint">
              <button type="button" className="gst-btn primary" onClick={copyInvoice}>
                Copy invoice
              </button>
              <button type="button" className="gst-btn" onClick={handlePrint}>
                Print
              </button>
              <button type="button" className="gst-btn" onClick={clearInvoice}>
                Clear
              </button>
            </div>
          </section>
        </div>
      )}

      {/* =========================== HISTORY ========================= */}
      {tab === "history" && (
        <section className="gst-card">
          <div className="gst-card-head">
            <h2>Saved calculations</h2>
            {history.length > 0 && (
              <button type="button" className="gst-btn small" onClick={clearHistory}>
                Clear all
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <div className="gst-empty">
              <strong>Nothing saved yet</strong>
              <p>
                Run a GST calculation and press <b>Save</b> to keep a record here.
                Everything is stored locally in your browser — no account needed.
              </p>
            </div>
          ) : (
            <div className="gst-history">
              {history.map((entry) => (
                <div className="gst-history-item" key={entry.id}>
                  <div className="gst-history-main">
                    <strong>{currency(entry.payable)}</strong>
                    <span>
                      {formatRate(entry.rate)}% ·{" "}
                      {entry.mode === "exclusive" ? "GST added" : "GST removed"} ·{" "}
                      {entry.taxType === "intra" ? "CGST + SGST" : "IGST"}
                    </span>
                    <small>
                      {formatDate(entry.createdAt)} · Taxable {currency(entry.base)} ·
                      GST {currency(entry.gst)}
                    </small>
                  </div>
                  <div className="gst-history-actions">
                    <button type="button" onClick={() => loadHistoryEntry(entry)}>
                      Load
                    </button>
                    <button
                      type="button"
                      className="danger"
                      onClick={() => deleteHistoryEntry(entry.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* =========================== FORMULA ========================= */}
      <div className="gst-formula gst-noprint">
        <h3>How GST is calculated</h3>
        <p>
          <strong>Adding GST:</strong> GST amount = Taxable value × GST rate ÷ 100.
        </p>
        <p>
          <strong>Removing GST:</strong> Taxable value = Inclusive amount ÷ (1 + GST
          rate ÷ 100).
        </p>
        <p>
          <strong>Split:</strong> For intra-state supplies the GST is halved into CGST
          and SGST. For inter-state supplies the full amount is charged as IGST.
        </p>
      </div>

      {/* ============================ TOAST ========================== */}
      {toast && (
        <div
          className={`gst-toast ${toast.tone === "err" ? "is-error" : ""}`}
          role="status"
          aria-live="polite"
        >
          {toast.message}
        </div>
      )}

      {/* ============================ STYLES ========================= */}
      <style jsx>{`
        .gst-app {
          --accent: #ff5a1f;
          --accent-dark: #e64a14;
          --accent-soft: #fff4ef;
          --accent-line: #ffd8c6;
          --ink: #1a1512;
          --muted: #7c716a;
          --line: #ece6e1;
          --surface: #ffffff;
          --surface-soft: #fdfaf8;
          width: 100%;
          max-width: 1080px;
          margin: 0 auto;
          color: var(--ink);
          font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto,
            "Helvetica Neue", Arial, sans-serif;
          -webkit-font-smoothing: antialiased;
        }

        /* ------------------------------ header ------------------------------ */

        .gst-head {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 20px;
          flex-wrap: wrap;
          margin-bottom: 20px;
        }

        .gst-eyebrow {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.14em;
          text-transform: uppercase;
          color: var(--accent-dark);
        }

        .gst-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: var(--accent);
          box-shadow: 0 0 0 4px rgba(255, 90, 31, 0.16);
        }

        .gst-head h1 {
          margin: 10px 0 8px;
          font-size: clamp(24px, 4vw, 32px);
          font-weight: 800;
          letter-spacing: -0.02em;
          line-height: 1.15;
        }

        .gst-head h1 em {
          font-style: normal;
          color: var(--accent);
        }

        .gst-head p {
          margin: 0;
          max-width: 62ch;
          font-size: 14px;
          line-height: 1.6;
          color: var(--muted);
        }

        .gst-ghost {
          border: 1.5px solid var(--line);
          background: var(--surface);
          color: #4d443e;
          border-radius: 11px;
          padding: 10px 17px;
          font-family: inherit;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          transition: 0.16s ease;
        }

        .gst-ghost:hover {
          border-color: var(--accent);
          color: var(--accent-dark);
          background: var(--accent-soft);
        }

        /* ------------------------------- tabs ------------------------------- */

        .gst-tabs {
          display: inline-flex;
          flex-wrap: wrap;
          gap: 4px;
          padding: 5px;
          margin-bottom: 18px;
          background: #f5efeb;
          border-radius: 14px;
        }

        .gst-tabs button {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          border: 0;
          background: transparent;
          padding: 10px 16px;
          border-radius: 10px;
          font-family: inherit;
          font-size: 13.5px;
          font-weight: 700;
          color: #6f665f;
          cursor: pointer;
          transition: 0.16s ease;
        }

        .gst-tabs button:hover {
          color: var(--ink);
        }

        .gst-tabs button.is-active {
          background: var(--surface);
          color: var(--accent-dark);
          box-shadow: 0 2px 10px -3px rgba(26, 21, 18, 0.2);
        }

        .gst-badge {
          background: var(--accent);
          color: #fff;
          font-size: 10.5px;
          font-weight: 800;
          padding: 1px 6px;
          border-radius: 999px;
        }

        /* ------------------------------ layout ------------------------------ */

        .gst-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 18px;
          align-items: start;
        }

        .gst-card {
          background: var(--surface);
          border: 1px solid var(--line);
          border-radius: 18px;
          padding: 22px;
          min-width: 0;
          box-shadow: 0 1px 2px rgba(26, 21, 18, 0.04),
            0 22px 40px -34px rgba(26, 21, 18, 0.5);
        }

        .gst-card-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 18px;
        }

        .gst-card-head h2 {
          margin: 0;
          font-size: 16px;
          font-weight: 780;
          letter-spacing: -0.01em;
        }

        .gst-pill {
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 0.05em;
          text-transform: uppercase;
          color: var(--accent-dark);
          background: var(--accent-soft);
          border: 1px solid var(--accent-line);
          border-radius: 999px;
          padding: 4px 10px;
          white-space: nowrap;
        }

        /* ------------------------------ fields ------------------------------ */

        .gst-field {
          margin-bottom: 20px;
        }

        .gst-field-tight {
          margin-top: 16px;
        }

        .gst-field > label,
        .gst-label-row label {
          display: block;
          font-size: 13px;
          font-weight: 750;
          margin-bottom: 9px;
        }

        .gst-label-row {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          gap: 10px;
        }

        .gst-hint-inline {
          font-size: 11px;
          font-weight: 600;
          color: var(--muted);
        }

        .gst-input-wrap {
          position: relative;
          display: flex;
          align-items: center;
          border: 1.5px solid var(--line);
          border-radius: 12px;
          background: var(--surface);
          transition: 0.16s ease;
        }

        .gst-input-wrap:focus-within {
          border-color: var(--accent);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.13);
        }

        .gst-input-wrap.has-error {
          border-color: #e5484d;
        }

        .gst-input-wrap.has-error:focus-within {
          box-shadow: 0 0 0 3px rgba(229, 72, 77, 0.14);
        }

        .gst-input-wrap input {
          flex: 1;
          min-width: 0;
          border: 0;
          outline: none;
          background: transparent;
          padding: 13px 14px;
          font-family: inherit;
          font-size: 16px;
          font-weight: 650;
          color: var(--ink);
          font-variant-numeric: tabular-nums;
        }

        .gst-prefix {
          padding-left: 14px;
          font-size: 15px;
          font-weight: 700;
          color: var(--muted);
        }

        .gst-prefix + input {
          padding-left: 8px;
        }

        .gst-suffix {
          padding-right: 14px;
          font-size: 15px;
          font-weight: 700;
          color: var(--muted);
        }

        .gst-suffix-wrap input {
          padding-right: 8px;
        }

        .gst-clear {
          border: 0;
          background: transparent;
          color: var(--muted);
          font-size: 18px;
          line-height: 1;
          padding: 0 12px 2px;
          cursor: pointer;
        }

        .gst-clear:hover {
          color: var(--accent-dark);
        }

        .gst-error {
          display: block;
          margin-top: 6px;
          font-size: 12px;
          font-weight: 600;
          color: #c62828;
        }

        /* --------------------------- segmented ------------------------------ */

        .gst-seg {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        }

        .gst-seg button {
          text-align: left;
          padding: 12px 13px;
          border: 1.5px solid var(--line);
          border-radius: 12px;
          background: var(--surface);
          cursor: pointer;
          font-family: inherit;
          transition: 0.16s ease;
        }

        .gst-seg button strong {
          display: block;
          font-size: 13.5px;
          font-weight: 750;
          color: var(--ink);
        }

        .gst-seg button small {
          display: block;
          margin-top: 3px;
          font-size: 11px;
          font-weight: 500;
          color: var(--muted);
        }

        .gst-seg button:hover {
          border-color: var(--accent-line);
        }

        .gst-seg button.is-active {
          border-color: var(--accent);
          background: var(--accent-soft);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.1);
        }

        .gst-seg button.is-active strong {
          color: var(--accent-dark);
        }

        /* ------------------------------ chips ------------------------------- */

        .gst-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 7px;
          margin-bottom: 10px;
        }

        .gst-chips button {
          border: 1.5px solid var(--line);
          background: var(--surface);
          border-radius: 999px;
          padding: 7px 13px;
          font-family: inherit;
          font-size: 12.5px;
          font-weight: 700;
          color: #5d554f;
          cursor: pointer;
          transition: 0.15s ease;
        }

        .gst-chips button:hover {
          border-color: var(--accent-line);
          color: var(--accent-dark);
        }

        .gst-chips button.is-active {
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          border-color: transparent;
          color: #fff;
          box-shadow: 0 8px 16px -10px rgba(230, 74, 20, 0.95);
        }

        /* ------------------------------ switch ------------------------------ */

        .gst-switch {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          padding: 13px 14px;
          border: 1.5px solid var(--line);
          border-radius: 12px;
          background: var(--surface-soft);
          cursor: pointer;
        }

        .gst-switch-tight {
          margin-top: 16px;
        }

        .gst-switch-text strong {
          display: block;
          font-size: 13px;
          font-weight: 750;
        }

        .gst-switch-text small {
          display: block;
          margin-top: 2px;
          font-size: 11.5px;
          color: var(--muted);
        }

        .gst-switch-input {
          position: absolute;
          width: 0;
          height: 0;
          opacity: 0;
        }

        .gst-track {
          position: relative;
          flex: 0 0 auto;
          width: 44px;
          height: 26px;
          border-radius: 999px;
          background: #e3dbd5;
          transition: 0.2s ease;
        }

        .gst-knob {
          position: absolute;
          top: 3px;
          left: 3px;
          width: 20px;
          height: 20px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.28);
          transition: 0.2s ease;
        }

        .gst-switch-input:checked ~ .gst-track {
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
        }

        .gst-switch-input:checked ~ .gst-track .gst-knob {
          transform: translateX(18px);
        }

        .gst-switch-input:focus-visible ~ .gst-track {
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.28);
        }

        .gst-hint {
          margin: 14px 0 0;
          font-size: 12px;
          line-height: 1.6;
          color: var(--muted);
        }

        /* ------------------------------- hero ------------------------------- */

        .gst-hero {
          position: relative;
          overflow: hidden;
          border-radius: 16px;
          padding: 22px;
          text-align: center;
          color: #fff;
          background: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
          box-shadow: 0 20px 38px -26px rgba(230, 74, 20, 0.95);
        }

        .gst-hero::after {
          content: "";
          position: absolute;
          right: -70px;
          bottom: -100px;
          width: 220px;
          height: 220px;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.16);
          pointer-events: none;
        }

        .gst-hero-label,
        .gst-hero-sub {
          position: relative;
          display: block;
          font-size: 12.5px;
          font-weight: 600;
          letter-spacing: 0.02em;
          color: rgba(255, 255, 255, 0.86);
        }

        .gst-hero-value {
          position: relative;
          display: block;
          margin: 8px 0;
          font-size: clamp(26px, 5vw, 36px);
          font-weight: 800;
          letter-spacing: -0.02em;
          line-height: 1.1;
          overflow-wrap: anywhere;
          font-variant-numeric: tabular-nums;
        }

        .gst-hero-tags {
          position: relative;
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 6px;
          margin-top: 14px;
        }

        .gst-hero-tags span {
          font-size: 11px;
          font-weight: 750;
          letter-spacing: 0.04em;
          padding: 4px 10px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.2);
          border: 1px solid rgba(255, 255, 255, 0.28);
          color: #fff;
        }

        /* ------------------------------ rows -------------------------------- */

        .gst-rows {
          margin: 18px 0 0;
          padding: 0;
          display: flex;
          flex-direction: column;
        }

        .gst-row {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          gap: 12px;
          padding: 10px 0;
          border-bottom: 1px dashed var(--line);
          font-size: 13.5px;
        }

        .gst-row:last-child {
          border-bottom: 0;
        }

        .gst-row dt {
          color: var(--muted);
          font-weight: 600;
        }

        .gst-row dd {
          margin: 0;
          font-weight: 750;
          text-align: right;
          overflow-wrap: anywhere;
          font-variant-numeric: tabular-nums;
        }

        .gst-row.sub {
          padding-left: 14px;
          font-size: 12.5px;
        }

        .gst-row.sub dt {
          color: #9a8f88;
        }

        .gst-row.total {
          margin-top: 6px;
          padding-top: 14px;
          border-top: 1.5px solid var(--line);
          border-bottom: 0;
          font-size: 15px;
        }

        .gst-row.total dt {
          color: var(--ink);
          font-weight: 750;
        }

        .gst-row.total dd {
          font-size: 18px;
          color: var(--accent-dark);
        }

        /* ------------------------------ words ------------------------------- */

        .gst-words {
          margin-top: 16px;
          padding: 13px 15px;
          border-radius: 12px;
          background: var(--surface-soft);
          border: 1px dashed var(--line);
        }

        .gst-words span {
          display: block;
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 0.1em;
          text-transform: uppercase;
          color: var(--muted);
          margin-bottom: 5px;
        }

        .gst-words p {
          margin: 0;
          font-size: 13px;
          font-weight: 650;
          line-height: 1.55;
          color: #3d352f;
        }

        /* ----------------------------- actions ------------------------------ */

        .gst-actions {
          display: grid;
          grid-template-columns: 1fr 1fr 1fr;
          gap: 9px;
          margin-top: 16px;
        }

        .gst-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          padding: 12px 14px;
          border: 1.5px solid var(--line);
          border-radius: 12px;
          background: var(--surface);
          color: var(--ink);
          font-family: inherit;
          font-size: 13.5px;
          font-weight: 700;
          cursor: pointer;
          transition: 0.16s ease;
        }

        .gst-btn:hover:not(:disabled) {
          border-color: var(--accent);
          color: var(--accent-dark);
          background: var(--accent-soft);
        }

        .gst-btn.primary {
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          border-color: transparent;
          color: #fff;
          box-shadow: 0 12px 24px -16px rgba(230, 74, 20, 0.95);
        }

        .gst-btn.primary:hover:not(:disabled) {
          color: #fff;
          filter: brightness(1.06);
        }

        .gst-btn.small {
          padding: 8px 13px;
          font-size: 12.5px;
        }

        .gst-btn:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        /* ----------------------------- invoice ------------------------------ */

        .gst-inline-fields {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 9px;
        }

        .gst-mini {
          display: flex;
          flex-direction: column;
          gap: 5px;
          min-width: 0;
        }

        .gst-mini label {
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 0.07em;
          text-transform: uppercase;
          color: var(--muted);
        }

        .gst-mini input {
          width: 100%;
          min-width: 0;
          border: 1.5px solid var(--line);
          border-radius: 10px;
          padding: 9px 11px;
          background: var(--surface);
          color: var(--ink);
          font-family: inherit;
          font-size: 13.5px;
          font-weight: 650;
          outline: none;
          transition: 0.16s ease;
        }

        .gst-mini input:focus {
          border-color: var(--accent);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.12);
        }

        .gst-mini.full {
          grid-column: 1 / -1;
        }

        .gst-items {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }

        .gst-item {
          border: 1px solid var(--line);
          border-radius: 14px;
          padding: 14px;
          background: var(--surface-soft);
        }

        .gst-item-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          flex-wrap: wrap;
          margin-bottom: 11px;
        }

        .gst-item-index {
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 0.1em;
          text-transform: uppercase;
          color: var(--muted);
        }

        .gst-item-actions {
          display: flex;
          align-items: center;
          gap: 6px;
        }

        .gst-mini-check {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 10px;
          border: 1.5px solid var(--line);
          border-radius: 999px;
          background: var(--surface);
          font-size: 11px;
          font-weight: 700;
          color: var(--muted);
          cursor: pointer;
          transition: 0.16s ease;
        }

        .gst-mini-check input {
          width: 13px;
          height: 13px;
          margin: 0;
          accent-color: var(--accent);
          cursor: pointer;
        }

        .gst-mini-check:hover {
          border-color: var(--accent-line);
          color: var(--accent-dark);
        }

        .gst-icon-btn {
          width: 28px;
          height: 28px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border: 1.5px solid var(--line);
          border-radius: 8px;
          background: var(--surface);
          color: var(--muted);
          font-size: 12px;
          line-height: 1;
          cursor: pointer;
          transition: 0.16s ease;
        }

        .gst-icon-btn:hover:not(:disabled) {
          border-color: var(--accent);
          color: var(--accent-dark);
        }

        .gst-icon-btn.danger:hover:not(:disabled) {
          border-color: #e5484d;
          color: #e5484d;
        }

        .gst-icon-btn:disabled {
          opacity: 0.4;
          cursor: not-allowed;
        }

        .gst-item-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 9px;
        }

        .gst-item-foot {
          display: flex;
          flex-wrap: wrap;
          justify-content: space-between;
          gap: 8px;
          margin-top: 11px;
          padding-top: 10px;
          border-top: 1px dashed var(--line);
          font-size: 11.5px;
          font-weight: 650;
          color: var(--muted);
          font-variant-numeric: tabular-nums;
        }

        .gst-item-foot .strong {
          color: var(--accent-dark);
          font-weight: 800;
        }

        .gst-add-item {
          width: 100%;
          margin-top: 12px;
          padding: 12px;
          border: 1.5px dashed var(--accent-line);
          border-radius: 12px;
          background: var(--accent-soft);
          color: var(--accent-dark);
          font-family: inherit;
          font-size: 13px;
          font-weight: 750;
          cursor: pointer;
          transition: 0.16s ease;
        }

        .gst-add-item:hover {
          border-color: var(--accent);
          background: #ffebe2;
        }

        /* ----------------------------- history ------------------------------ */

        .gst-history {
          display: flex;
          flex-direction: column;
          gap: 10px;
        }

        .gst-history-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          flex-wrap: wrap;
          border: 1px solid var(--line);
          border-radius: 14px;
          padding: 14px 16px;
          background: var(--surface-soft);
        }

        .gst-history-main {
          display: flex;
          flex-direction: column;
          gap: 3px;
          min-width: 0;
        }

        .gst-history-main strong {
          font-size: 16px;
          font-weight: 800;
          color: var(--accent-dark);
          font-variant-numeric: tabular-nums;
        }

        .gst-history-main span {
          font-size: 12.5px;
          font-weight: 650;
          color: #4d443e;
        }

        .gst-history-main small {
          font-size: 11.5px;
          color: var(--muted);
        }

        .gst-history-actions {
          display: flex;
          gap: 7px;
        }

        .gst-history-actions button {
          border: 1.5px solid var(--line);
          background: var(--surface);
          border-radius: 9px;
          padding: 7px 12px;
          font-family: inherit;
          font-size: 12px;
          font-weight: 700;
          color: #4d443e;
          cursor: pointer;
          transition: 0.16s ease;
        }

        .gst-history-actions button:hover {
          border-color: var(--accent);
          color: var(--accent-dark);
        }

        .gst-history-actions button.danger:hover {
          border-color: #e5484d;
          color: #e5484d;
        }

        .gst-empty {
          padding: 34px 22px;
          text-align: center;
          border: 1.5px dashed var(--line);
          border-radius: 14px;
          background: var(--surface-soft);
        }

        .gst-empty strong {
          display: block;
          font-size: 15px;
          font-weight: 780;
          margin-bottom: 7px;
        }

        .gst-empty p {
          margin: 0 auto;
          max-width: 46ch;
          font-size: 13px;
          line-height: 1.6;
          color: var(--muted);
        }

        /* ----------------------------- formula ------------------------------ */

        .gst-formula {
          margin-top: 18px;
          padding: 19px 20px;
          border: 1px solid var(--line);
          border-radius: 16px;
          background: var(--surface);
          box-shadow: 0 1px 2px rgba(26, 21, 18, 0.03);
        }

        .gst-formula h3 {
          margin: 0 0 10px;
          font-size: 15px;
          font-weight: 780;
        }

        .gst-formula p {
          margin: 8px 0 0;
          font-size: 13px;
          line-height: 1.65;
          color: var(--muted);
        }

        .gst-formula strong {
          color: #3d352f;
          font-weight: 750;
        }

        /* ------------------------------ toast ------------------------------- */

        .gst-toast {
          position: fixed;
          left: 50%;
          bottom: 26px;
          transform: translateX(-50%);
          z-index: 90;
          max-width: min(92vw, 420px);
          padding: 12px 20px;
          border-radius: 999px;
          background: #1a1512;
          color: #fff;
          font-size: 13px;
          font-weight: 650;
          text-align: center;
          box-shadow: 0 20px 44px -22px rgba(0, 0, 0, 0.75);
          animation: gstToastIn 0.22s ease;
        }

        .gst-toast.is-error {
          background: #b42318;
        }

        @keyframes gstToastIn {
          from {
            opacity: 0;
            transform: translate(-50%, 12px);
          }
          to {
            opacity: 1;
            transform: translate(-50%, 0);
          }
        }

        /* --------------------------- responsive ----------------------------- */

        @media (max-width: 860px) {
          .gst-grid {
            grid-template-columns: 1fr;
          }
        }

        @media (max-width: 720px) {
          .gst-item-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        @media (max-width: 560px) {
          .gst-card {
            padding: 17px;
            border-radius: 16px;
          }

          .gst-actions {
            grid-template-columns: 1fr 1fr;
          }

          .gst-actions .gst-btn:first-child {
            grid-column: 1 / -1;
          }

          .gst-inline-fields {
            grid-template-columns: 1fr;
          }
        }

        @media (max-width: 400px) {
          .gst-seg {
            grid-template-columns: 1fr;
          }

          .gst-item-grid {
            grid-template-columns: 1fr;
          }

          .gst-actions {
            grid-template-columns: 1fr;
          }
        }

        /* ----------------------------- print -------------------------------- */

        @media print {
          .gst-noprint {
            display: none !important;
          }

          .gst-card {
            box-shadow: none;
            border-color: #d8d2cc;
            break-inside: avoid;
          }

          .gst-hero {
            box-shadow: none;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }

          .gst-toast {
            display: none !important;
          }
        }
      `}</style>
    </div>
  );
}