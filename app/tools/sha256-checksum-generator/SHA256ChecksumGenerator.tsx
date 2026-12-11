"use client";

import { useEffect, useMemo, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Types                                                              */
/* ------------------------------------------------------------------ */

type ModeId =
  | "percentOf"
  | "whatPercent"
  | "percentChange"
  | "percentDifference"
  | "percentAdjust"
  | "reversePercent"
  | "discount"
  | "tip";

type FieldDef = {
  key: string;
  label: string;
  placeholder: string;
  suffix?: string;
};

type ModeDef = {
  id: ModeId;
  tab: string;
  tabSub: string;
  title: string;
  description: string;
  fields: FieldDef[];
  showDirection?: boolean;
};

type Computed =
  | { ok: false; error: string }
  | {
      ok: true;
      headline: string;
      headlineLabel: string;
      badge?: string;
      breakdown: { label: string; value: string }[];
      steps: string[];
      expression: string;
    };

type HistoryEntry = {
  id: string;
  expression: string;
  time: number;
};

/* ------------------------------------------------------------------ */
/* Mode definitions                                                   */
/* ------------------------------------------------------------------ */

const MODES: ModeDef[] = [
  {
    id: "percentOf",
    tab: "Percent of",
    tabSub: "X% of Y",
    title: "What is X% of Y?",
    description:
      "Enter a percentage and a base value to see the exact amount it represents.",
    fields: [
      { key: "percent", label: "Percentage", placeholder: "25", suffix: "%" },
      { key: "value", label: "Of value", placeholder: "200" },
    ],
  },
  {
    id: "whatPercent",
    tab: "What percent",
    tabSub: "X is ?% of Y",
    title: "X is what percent of Y?",
    description:
      "Compare a part with a whole and see the ratio expressed as a percentage.",
    fields: [
      { key: "part", label: "Part value", placeholder: "45" },
      { key: "whole", label: "Whole value", placeholder: "180" },
    ],
  },
  {
    id: "percentChange",
    tab: "Change",
    tabSub: "Old → new",
    title: "Percentage change between two values",
    description:
      "See how much a value has grown or shrunk compared with its earlier value.",
    fields: [
      { key: "from", label: "Starting value", placeholder: "120" },
      { key: "to", label: "New value", placeholder: "150" },
    ],
  },
  {
    id: "percentDifference",
    tab: "Difference",
    tabSub: "Between two values",
    title: "Percentage difference between two values",
    description:
      "Compare two numbers without treating either one as the starting point.",
    fields: [
      { key: "a", label: "First value", placeholder: "60" },
      { key: "b", label: "Second value", placeholder: "80" },
    ],
  },
  {
    id: "percentAdjust",
    tab: "Increase / decrease",
    tabSub: "Add or remove %",
    title: "Increase or decrease a number by a percentage",
    description:
      "Apply a percentage increase or decrease and instantly see the new value.",
    fields: [
      { key: "value", label: "Starting value", placeholder: "250" },
      { key: "percent", label: "Percentage change", placeholder: "15", suffix: "%" },
    ],
    showDirection: true,
  },
  {
    id: "reversePercent",
    tab: "Reverse %",
    tabSub: "Find the original",
    title: "Reverse percentage — find the original value",
    description:
      "If you know a value and the percentage it represents, work out the whole it came from.",
    fields: [
      { key: "part", label: "Known value", placeholder: "60" },
      { key: "percent", label: "Is this percentage", placeholder: "25", suffix: "%" },
    ],
  },
  {
    id: "discount",
    tab: "Discount",
    tabSub: "Percent off price",
    title: "Discount / percent off calculator",
    description:
      "Work out the sale price, the money saved and the final cost including tax.",
    fields: [
      { key: "price", label: "Original price", placeholder: "1200" },
      { key: "discount", label: "Discount", placeholder: "20", suffix: "%" },
      { key: "tax", label: "Tax (optional)", placeholder: "0", suffix: "%" },
    ],
  },
  {
    id: "tip",
    tab: "Tip & split",
    tabSub: "Bill and people",
    title: "Tip calculator with bill splitting",
    description:
      "Calculate the tip, the total bill and how much each person pays.",
    fields: [
      { key: "bill", label: "Bill amount", placeholder: "48.50" },
      { key: "tip", label: "Tip", placeholder: "18", suffix: "%" },
      { key: "people", label: "Split between", placeholder: "2", suffix: "people" },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

const parseNumber = (raw: string): number | null => {
  const cleaned = raw.replace(/,/g, "").replace(/%/g, "").replace(/\s/g, "");
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
};

const formatNumber = (value: number, precision: number): string => {
  if (!Number.isFinite(value)) return "—";

  const rounded = Number(value.toFixed(precision));
  const isNegative = rounded < 0;
  const [intPart, decPart] = Math.abs(rounded).toFixed(precision).split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const decimals = precision > 0 && decPart ? `.${decPart}` : "";

  return `${isNegative ? "-" : ""}${grouped}${decimals}`;
};

const buildDefaults = (): Record<ModeId, Record<string, string>> => ({
  percentOf: { percent: "25", value: "200" },
  whatPercent: { part: "45", whole: "180" },
  percentChange: { from: "120", to: "150" },
  percentDifference: { a: "60", b: "80" },
  percentAdjust: { value: "250", percent: "15", direction: "increase" },
  reversePercent: { part: "60", percent: "25" },
  discount: { price: "1200", discount: "20", tax: "0" },
  tip: { bill: "48.5", tip: "18", people: "2" },
});

/* ------------------------------------------------------------------ */
/* Calculation engine                                                 */
/* ------------------------------------------------------------------ */

const compute = (
  mode: ModeId,
  values: Record<string, string>,
  precision: number
): Computed => {
  const fmt = (value: number) => formatNumber(value, precision);
  const read = (key: string) => parseNumber(values[key] ?? "");

  switch (mode) {
    case "percentOf": {
      const percent = read("percent");
      const value = read("value");
      if (percent === null || value === null) {
        return { ok: false, error: "Enter both a percentage and a value to calculate." };
      }

      const rate = percent / 100;
      const result = rate * value;

      return {
        ok: true,
        headline: fmt(result),
        headlineLabel: `${fmt(percent)}% of ${fmt(value)}`,
        breakdown: [
          { label: "Percentage", value: `${fmt(percent)}%` },
          { label: "Base value", value: fmt(value) },
          { label: "Rate as decimal", value: fmt(rate) },
        ],
        steps: [
          `Convert the percentage to a decimal: ${fmt(percent)} ÷ 100 = ${fmt(rate)}`,
          `Multiply by the base value: ${fmt(rate)} × ${fmt(value)} = ${fmt(result)}`,
        ],
        expression: `${fmt(percent)}% of ${fmt(value)} = ${fmt(result)}`,
      };
    }

    case "whatPercent": {
      const part = read("part");
      const whole = read("whole");
      if (part === null || whole === null) {
        return { ok: false, error: "Enter both the part and the whole value." };
      }
      if (whole === 0) {
        return { ok: false, error: "The whole value cannot be zero — division by zero is undefined." };
      }

      const ratio = part / whole;
      const result = ratio * 100;

      return {
        ok: true,
        headline: `${fmt(result)}%`,
        headlineLabel: `${fmt(part)} out of ${fmt(whole)}`,
        breakdown: [
          { label: "Part value", value: fmt(part) },
          { label: "Whole value", value: fmt(whole) },
          { label: "Decimal ratio", value: fmt(ratio) },
          { label: "Remaining to 100%", value: `${fmt(100 - result)}%` },
        ],
        steps: [
          `Divide the part by the whole: ${fmt(part)} ÷ ${fmt(whole)} = ${fmt(ratio)}`,
          `Multiply by 100: ${fmt(ratio)} × 100 = ${fmt(result)}%`,
        ],
        expression: `${fmt(part)} is ${fmt(result)}% of ${fmt(whole)}`,
      };
    }

    case "percentChange": {
      const from = read("from");
      const to = read("to");
      if (from === null || to === null) {
        return { ok: false, error: "Enter both the starting value and the new value." };
      }
      if (from === 0) {
        return { ok: false, error: "The starting value cannot be zero — percentage change would be undefined." };
      }

      const difference = to - from;
      const change = (difference / Math.abs(from)) * 100;
      const badge = change > 0 ? "Increase" : change < 0 ? "Decrease" : "No change";

      return {
        ok: true,
        headline: `${change > 0 ? "+" : ""}${fmt(change)}%`,
        headlineLabel: `from ${fmt(from)} to ${fmt(to)}`,
        badge,
        breakdown: [
          { label: "Starting value", value: fmt(from) },
          { label: "New value", value: fmt(to) },
          { label: "Absolute change", value: `${difference > 0 ? "+" : ""}${fmt(difference)}` },
          { label: "Final value is", value: `${fmt((to / from) * 100)}% of the start` },
        ],
        steps: [
          `Find the change: ${fmt(to)} − ${fmt(from)} = ${fmt(difference)}`,
          `Divide by the starting value: ${fmt(difference)} ÷ ${fmt(Math.abs(from))} = ${fmt(difference / Math.abs(from))}`,
          `Multiply by 100: ${fmt(difference / Math.abs(from))} × 100 = ${fmt(change)}%`,
        ],
        expression: `${fmt(from)} → ${fmt(to)} = ${fmt(change)}% ${badge.toLowerCase()}`,
      };
    }

    case "percentDifference": {
      const a = read("a");
      const b = read("b");
      if (a === null || b === null) {
        return { ok: false, error: "Enter both values to compare." };
      }

      const difference = Math.abs(a - b);
      const average = (Math.abs(a) + Math.abs(b)) / 2;
      if (average === 0) {
        return { ok: false, error: "Enter at least one non-zero value." };
      }

      const result = (difference / average) * 100;

      return {
        ok: true,
        headline: `${fmt(result)}%`,
        headlineLabel: `difference between ${fmt(a)} and ${fmt(b)}`,
        breakdown: [
          { label: "First value", value: fmt(a) },
          { label: "Second value", value: fmt(b) },
          { label: "Absolute difference", value: fmt(difference) },
          { label: "Average of both", value: fmt(average) },
        ],
        steps: [
          `Difference: |${fmt(a)} − ${fmt(b)}| = ${fmt(difference)}`,
          `Average: (|${fmt(a)}| + |${fmt(b)}|) ÷ 2 = ${fmt(average)}`,
          `Divide and multiply by 100: (${fmt(difference)} ÷ ${fmt(average)}) × 100 = ${fmt(result)}%`,
        ],
        expression: `Percentage difference between ${fmt(a)} and ${fmt(b)} = ${fmt(result)}%`,
      };
    }

    case "percentAdjust": {
      const value = read("value");
      const percent = read("percent");
      if (value === null || percent === null) {
        return { ok: false, error: "Enter a starting value and a percentage." };
      }

      const isIncrease = values.direction !== "decrease";
      const delta = (value * percent) / 100;
      const result = isIncrease ? value + delta : value - delta;
      const multiplier = isIncrease ? 1 + percent / 100 : 1 - percent / 100;

      return {
        ok: true,
        headline: fmt(result),
        headlineLabel: `${fmt(value)} ${isIncrease ? "increased" : "decreased"} by ${fmt(percent)}%`,
        badge: isIncrease ? "Increase" : "Decrease",
        breakdown: [
          { label: "Original value", value: fmt(value) },
          { label: isIncrease ? "Added amount" : "Removed amount", value: fmt(delta) },
          { label: "New value", value: fmt(result) },
          { label: "Multiplier", value: `${fmt(multiplier)}×` },
        ],
        steps: [
          `Find ${fmt(percent)}% of ${fmt(value)}: ${fmt(percent)} ÷ 100 × ${fmt(value)} = ${fmt(delta)}`,
          `${isIncrease ? "Add" : "Subtract"} it: ${fmt(value)} ${isIncrease ? "+" : "−"} ${fmt(delta)} = ${fmt(result)}`,
        ],
        expression: `${fmt(value)} ${isIncrease ? "+" : "−"} ${fmt(percent)}% = ${fmt(result)}`,
      };
    }

    case "reversePercent": {
      const part = read("part");
      const percent = read("percent");
      if (part === null || percent === null) {
        return { ok: false, error: "Enter the known value and the percentage it represents." };
      }
      if (percent === 0) {
        return { ok: false, error: "The percentage cannot be zero." };
      }

      const rate = percent / 100;
      const result = part / rate;

      return {
        ok: true,
        headline: fmt(result),
        headlineLabel: `original value when ${fmt(part)} is ${fmt(percent)}%`,
        breakdown: [
          { label: "Known part", value: fmt(part) },
          { label: "Percentage", value: `${fmt(percent)}%` },
          { label: "Rate as decimal", value: fmt(rate) },
        ],
        steps: [
          `Convert the percentage: ${fmt(percent)} ÷ 100 = ${fmt(rate)}`,
          `Divide the known part by the rate: ${fmt(part)} ÷ ${fmt(rate)} = ${fmt(result)}`,
          `Check: ${fmt(result)} × ${fmt(percent)}% = ${fmt(result * rate)}`,
        ],
        expression: `${fmt(part)} is ${fmt(percent)}% of ${fmt(result)}`,
      };
    }

    case "discount": {
      const price = read("price");
      const discount = read("discount");
      const tax = read("tax") ?? 0;

      if (price === null || discount === null) {
        return { ok: false, error: "Enter the original price and the discount percentage." };
      }

      const savings = (price * discount) / 100;
      const salePrice = price - savings;
      const taxAmount = (salePrice * tax) / 100;
      const finalPrice = salePrice + taxAmount;

      const breakdown: { label: string; value: string }[] = [
        { label: "Original price", value: fmt(price) },
        { label: `Discount (${fmt(discount)}%)`, value: `− ${fmt(savings)}` },
        { label: "Sale price", value: fmt(salePrice) },
      ];

      if (tax > 0) {
        breakdown.push({ label: `Tax (${fmt(tax)}%)`, value: `+ ${fmt(taxAmount)}` });
      }

      breakdown.push({ label: "Final price", value: fmt(finalPrice) });
      breakdown.push({ label: "Total saved", value: fmt(savings) });

      return {
        ok: true,
        headline: fmt(finalPrice),
        headlineLabel: tax > 0 ? "final price after discount and tax" : "final price after discount",
        badge: `${fmt(discount)}% off`,
        breakdown,
        steps: [
          `Find the discount amount: ${fmt(price)} × ${fmt(discount)} ÷ 100 = ${fmt(savings)}`,
          `Subtract it from the original price: ${fmt(price)} − ${fmt(savings)} = ${fmt(salePrice)}`,
          tax > 0
            ? `Add tax: ${fmt(salePrice)} × ${fmt(tax)} ÷ 100 = ${fmt(taxAmount)} → total ${fmt(finalPrice)}`
            : `No tax applied, so the final price is ${fmt(finalPrice)}`,
        ],
        expression: `${fmt(discount)}% off ${fmt(price)} = ${fmt(finalPrice)}`,
      };
    }

    case "tip": {
      const bill = read("bill");
      const tip = read("tip");
      const peopleRaw = read("people");

      if (bill === null || tip === null) {
        return { ok: false, error: "Enter the bill amount and the tip percentage." };
      }

      const headcount = peopleRaw === null ? 1 : Math.round(peopleRaw);
      if (headcount < 1) {
        return { ok: false, error: "The bill must be split between at least 1 person." };
      }

      const tipAmount = (bill * tip) / 100;
      const total = bill + tipAmount;
      const perPerson = total / headcount;

      return {
        ok: true,
        headline: fmt(perPerson),
        headlineLabel: `per person · split ${headcount} way${headcount === 1 ? "" : "s"}`,
        badge: `${fmt(tip)}% tip`,
        breakdown: [
          { label: "Bill amount", value: fmt(bill) },
          { label: `Tip (${fmt(tip)}%)`, value: fmt(tipAmount) },
          { label: "Total to pay", value: fmt(total) },
          { label: "Tip per person", value: fmt(tipAmount / headcount) },
          { label: "Total per person", value: fmt(perPerson) },
        ],
        steps: [
          `Calculate the tip: ${fmt(bill)} × ${fmt(tip)} ÷ 100 = ${fmt(tipAmount)}`,
          `Add it to the bill: ${fmt(bill)} + ${fmt(tipAmount)} = ${fmt(total)}`,
          `Divide by ${headcount}: ${fmt(total)} ÷ ${headcount} = ${fmt(perPerson)}`,
        ],
        expression: `${fmt(tip)}% tip on ${fmt(bill)} split ${headcount} way${headcount === 1 ? "" : "s"} = ${fmt(perPerson)} each`,
      };
    }

    default:
      return { ok: false, error: "Unsupported calculation mode." };
  }
};

/* ------------------------------------------------------------------ */
/* Component                                                          */
/* ------------------------------------------------------------------ */

const HISTORY_KEY = "percentage-calculator-history-v1";

export default function PercentageCalculator() {
  const [mode, setMode] = useState<ModeId>("percentOf");
  const [values, setValues] = useState<Record<ModeId, Record<string, string>>>(buildDefaults);
  const [precision, setPrecision] = useState(2);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [toast, setToast] = useState("");

  const currentMode = MODES.find((item) => item.id === mode) ?? MODES[0];
  const currentValues = values[mode];

  const computed = useMemo(
    () => compute(mode, currentValues, precision),
    [mode, currentValues, precision]
  );

  /* ---------- persistence ---------- */

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(HISTORY_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        setHistory(
          parsed
            .filter(
              (item): item is HistoryEntry =>
                !!item &&
                typeof item === "object" &&
                typeof (item as HistoryEntry).expression === "string" &&
                typeof (item as HistoryEntry).time === "number"
            )
            .slice(0, 12)
        );
      }
    } catch {
      /* ignore corrupted storage */
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
    } catch {
      /* storage might be unavailable */
    }
  }, [history]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  /* ---------- handlers ---------- */

  const setValue = (key: string, next: string) => {
    setValues((prev) => ({ ...prev, [mode]: { ...prev[mode], [key]: next } }));
  };

  const reset = () => {
    setValues(buildDefaults());
    setToast("");
  };

  const copyResult = async () => {
    if (!computed.ok) return;
    const text = [
      computed.expression,
      "",
      ...computed.breakdown.map((item) => `${item.label}: ${item.value}`),
    ].join("\n");

    try {
      await navigator.clipboard.writeText(text);
      setToast("Result copied to clipboard.");
    } catch {
      setToast("Could not copy automatically — please select and copy manually.");
    }
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setToast("Copied to clipboard.");
    } catch {
      setToast("Could not copy automatically.");
    }
  };

  const saveResult = () => {
    if (!computed.ok) return;

    setHistory((prev) => {
      if (prev[0]?.expression === computed.expression) return prev;
      return [
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          expression: computed.expression,
          time: Date.now(),
        },
        ...prev,
      ].slice(0, 12);
    });

    setToast("Saved to history.");
  };

  const removeHistory = (id: string) => {
    setHistory((prev) => prev.filter((item) => item.id !== id));
  };

  const clearHistory = () => {
    setHistory([]);
    setToast("History cleared.");
  };

  const downloadResult = () => {
    if (!computed.ok) return;

    const lines = [
      `Percentage Calculator — ${currentMode.title}`,
      "",
      ...currentMode.fields.map(
        (field) => `${field.label}: ${currentValues[field.key] ?? ""}`
      ),
      ...(currentMode.showDirection
        ? [`Operation: ${currentValues.direction === "decrease" ? "Decrease" : "Increase"}`]
        : []),
      "",
      computed.expression,
      "",
      "Breakdown",
      ...computed.breakdown.map((item) => `• ${item.label}: ${item.value}`),
      "",
      "Calculation steps",
      ...computed.steps.map((step, index) => `${index + 1}. ${step}`),
      "",
      `Generated: ${new Date().toLocaleString()}`,
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "percentage-calculation.txt";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);

    setToast("Calculation downloaded.");
  };

  /* ---------- render ---------- */

  return (
    <ToolShell title="Percentage Calculator" onReset={reset} wide>
      <div className="pct-tool">
        <div className="pct-heading">
          <span className="pct-eyebrow">SMART PERCENTAGE TOOLKIT</span>
          <h2>Percentage calculator — pro edition</h2>
          <p>
            Eight calculators in one place. Work out percentages, changes,
            discounts, tips and reverse percentages with live results and a
            full step-by-step breakdown.
          </p>
        </div>

        <div className="mode-tabs" role="group" aria-label="Calculation mode">
          {MODES.map((item) => (
            <button
              key={item.id}
              type="button"
              className="mode-tab"
              aria-pressed={mode === item.id}
              onClick={() => setMode(item.id)}
            >
              <span className="tab-label">{item.tab}</span>
              <span className="tab-sub">{item.tabSub}</span>
            </button>
          ))}
        </div>

        <div className="pct-grid">
          {/* ---------------- inputs ---------------- */}
          <section className="pct-card">
            <div className="card-head">
              <h3>{currentMode.title}</h3>
              <p>{currentMode.description}</p>
            </div>

            {currentMode.showDirection && (
              <div className="segment" role="group" aria-label="Operation">
                <button
                  type="button"
                  aria-pressed={currentValues.direction !== "decrease"}
                  onClick={() => setValue("direction", "increase")}
                >
                  Increase (+)
                </button>
                <button
                  type="button"
                  aria-pressed={currentValues.direction === "decrease"}
                  onClick={() => setValue("direction", "decrease")}
                >
                  Decrease (−)
                </button>
              </div>
            )}

            {currentMode.fields.map((field) => (
              <div className="field" key={field.key}>
                <label htmlFor={`pct-field-${field.key}`}>{field.label}</label>
                <div className="field-control">
                  <input
                    id={`pct-field-${field.key}`}
                    className={`field-input${field.suffix ? " has-suffix" : ""}`}
                    value={currentValues[field.key] ?? ""}
                    onChange={(event) => setValue(field.key, event.target.value)}
                    onFocus={(event) => event.currentTarget.select()}
                    placeholder={field.placeholder}
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                  />
                  {field.suffix && <span className="field-suffix">{field.suffix}</span>}
                </div>
              </div>
            ))}

            <div className="options-row">
              <label htmlFor="pct-precision">Decimal places</label>
              <select
                id="pct-precision"
                value={precision}
                onChange={(event) => setPrecision(Number(event.target.value))}
              >
                {[0, 1, 2, 3, 4, 6].map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>
          </section>

          {/* ---------------- result ---------------- */}
          <aside className="pct-result" aria-live="polite">
            <div className="result-card">
              <div className="result-top">
                <span className="result-eyebrow">RESULT</span>
                {computed.ok && computed.badge && (
                  <span className="result-badge">{computed.badge}</span>
                )}
              </div>

              {computed.ok ? (
                <>
                  <div className="result-value">{computed.headline}</div>
                  <div className="result-label">{computed.headlineLabel}</div>

                  <ul className="breakdown">
                    {computed.breakdown.map((item) => (
                      <li key={item.label}>
                        <span className="b-label">{item.label}</span>
                        <span className="b-value">{item.value}</span>
                      </li>
                    ))}
                  </ul>

                  <details className="steps">
                    <summary>Show calculation steps</summary>
                    <ol>
                      {computed.steps.map((step, index) => (
                        <li key={index}>{step}</li>
                      ))}
                    </ol>
                  </details>

                  <div className="result-actions">
                    <button type="button" className="ghost-btn" onClick={copyResult}>
                      Copy result
                    </button>
                    <button type="button" className="ghost-btn" onClick={saveResult}>
                      Save to history
                    </button>
                    <button type="button" className="ghost-btn" onClick={downloadResult}>
                      Download .txt
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="result-value">—</div>
                  <p className="result-error">{computed.error}</p>
                </>
              )}
            </div>

            {toast && (
              <p className="toast" role="status">
                {toast}
              </p>
            )}
          </aside>
        </div>

        {/* ---------------- history ---------------- */}
        <section className="pct-card history-card">
          <div className="history-head">
            <div>
              <h3>Recent calculations</h3>
              <p>Stored only in your browser — nothing is uploaded anywhere.</p>
            </div>
            {history.length > 0 && (
              <button type="button" className="link-btn" onClick={clearHistory}>
                Clear all
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <p className="history-empty">
              No saved calculations yet. Press “Save to history” to keep a result here.
            </p>
          ) : (
            <ul className="history-list">
              {history.map((item) => (
                <li className="history-item" key={item.id}>
                  <div className="history-text">
                    <strong>{item.expression}</strong>
                    <span>{new Date(item.time).toLocaleString()}</span>
                  </div>
                  <div className="history-actions">
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => copyText(item.expression)}
                    >
                      Copy
                    </button>
                    <button
                      type="button"
                      className="icon-btn danger"
                      onClick={() => removeHistory(item.id)}
                      aria-label="Remove calculation"
                    >
                      ✕
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* ---------------- formula reference ---------------- */}
        <section className="pct-info">
          <h3>Percentage formulas used</h3>
          <p>
            Every mode above runs on a standard, verifiable formula. Here is the
            full reference so you always know what is happening behind the
            result.
          </p>

          <div className="formula-grid">
            <div className="formula-item">
              <strong>X% of Y</strong>
              <code>(X ÷ 100) × Y</code>
            </div>
            <div className="formula-item">
              <strong>X is what % of Y</strong>
              <code>(X ÷ Y) × 100</code>
            </div>
            <div className="formula-item">
              <strong>Percentage change</strong>
              <code>((New − Old) ÷ |Old|) × 100</code>
            </div>
            <div className="formula-item">
              <strong>Percentage difference</strong>
              <code>|A − B| ÷ ((|A| + |B|) ÷ 2) × 100</code>
            </div>
            <div className="formula-item">
              <strong>Increase / decrease</strong>
              <code>X × (1 ± P ÷ 100)</code>
            </div>
            <div className="formula-item">
              <strong>Reverse percentage</strong>
              <code>X ÷ (P ÷ 100)</code>
            </div>
          </div>

          <p className="formula-note">
            Tip: you can type values with thousands separators (like 1,250) or a
            trailing percent sign — both are cleaned up automatically.
          </p>
        </section>
      </div>

      <style jsx>{`
        .pct-tool {
          width: 100%;
          max-width: 1000px;
          margin: 0 auto;
          color: var(--foreground, #171717);
        }

        .pct-heading {
          margin-bottom: 20px;
        }

        .pct-eyebrow {
          display: inline-block;
          color: #ff5a1f;
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1.2px;
          text-transform: uppercase;
        }

        .pct-heading h2 {
          margin: 8px 0 6px;
          font-size: 26px;
          font-weight: 800;
          letter-spacing: -0.02em;
        }

        .pct-heading p {
          margin: 0;
          max-width: 680px;
          color: var(--muted-foreground, #6b7280);
          font-size: 14px;
          line-height: 1.7;
        }

        /* ---------- mode tabs ---------- */

        .mode-tabs {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 8px;
          margin-bottom: 18px;
        }

        .mode-tab {
          display: flex;
          flex-direction: column;
          gap: 3px;
          padding: 10px 12px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 12px;
          background: var(--card, #fff);
          color: inherit;
          text-align: left;
          cursor: pointer;
          transition: transform 0.15s ease, border-color 0.15s ease,
            box-shadow 0.15s ease, background 0.15s ease;
        }

        .mode-tab:hover {
          border-color: #ffb999;
          transform: translateY(-1px);
        }

        .mode-tab:focus-visible {
          outline: 2px solid #ff5a1f;
          outline-offset: 2px;
        }

        .tab-label {
          font-size: 13px;
          font-weight: 750;
        }

        .tab-sub {
          font-size: 11px;
          color: var(--muted-foreground, #6b7280);
        }

        .mode-tab[aria-pressed="true"] {
          border-color: transparent;
          background: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
          color: #fff;
          box-shadow: 0 12px 24px -14px rgba(230, 74, 20, 0.95);
        }

        .mode-tab[aria-pressed="true"] .tab-sub {
          color: rgba(255, 255, 255, 0.86);
        }

        /* ---------- layout ---------- */

        .pct-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
          gap: 16px;
          align-items: start;
        }

        .pct-card {
          padding: 20px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 16px;
          background: var(--card, #fff);
          box-shadow: 0 1px 2px rgba(16, 24, 40, 0.04),
            0 18px 34px -30px rgba(16, 24, 40, 0.55);
        }

        .card-head {
          margin-bottom: 16px;
        }

        .card-head h3 {
          margin: 0 0 5px;
          font-size: 16px;
          font-weight: 750;
        }

        .card-head p {
          margin: 0;
          color: var(--muted-foreground, #6b7280);
          font-size: 13px;
          line-height: 1.6;
        }

        /* ---------- segmented toggle ---------- */

        .segment {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 6px;
          padding: 5px;
          margin-bottom: 16px;
          border-radius: 12px;
          background: var(--muted, #f4f4f5);
        }

        .segment button {
          min-height: 40px;
          border: 0;
          border-radius: 9px;
          background: transparent;
          color: inherit;
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.15s ease, color 0.15s ease;
        }

        .segment button[aria-pressed="true"] {
          background: var(--card, #fff);
          color: #e64a14;
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.1);
        }

        /* ---------- fields ---------- */

        .field {
          margin-bottom: 14px;
        }

        .field label {
          display: block;
          margin-bottom: 7px;
          font-size: 13px;
          font-weight: 700;
        }

        .field-control {
          position: relative;
          display: flex;
          align-items: center;
        }

        .field-input {
          width: 100%;
          min-height: 52px;
          padding: 12px 14px;
          border: 1px solid var(--border, #e0e0e5);
          border-radius: 12px;
          background: var(--card, #fff);
          color: inherit;
          font: inherit;
          font-size: 16px;
          font-weight: 650;
          font-variant-numeric: tabular-nums;
          outline: none;
          transition: border-color 0.15s ease, box-shadow 0.15s ease;
        }

        .field-input::placeholder {
          color: var(--muted-foreground, #a1a1aa);
          font-weight: 500;
        }

        .field-input:focus {
          border-color: #ff5a1f;
          box-shadow: 0 0 0 4px rgba(255, 90, 31, 0.14);
        }

        .field-input.has-suffix {
          padding-right: 62px;
        }

        .field-suffix {
          position: absolute;
          right: 14px;
          color: #9ca3af;
          font-size: 12px;
          font-weight: 700;
          pointer-events: none;
        }

        /* ---------- options ---------- */

        .options-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-top: 16px;
          padding-top: 14px;
          border-top: 1px dashed var(--border, #e5e7eb);
        }

        .options-row label {
          font-size: 12.5px;
          font-weight: 700;
          color: var(--muted-foreground, #6b7280);
        }

        .options-row select {
          min-height: 38px;
          padding: 6px 34px 6px 12px;
          border: 1px solid var(--border, #e0e0e5);
          border-radius: 10px;
          background-color: var(--card, #fff);
          background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'><path d='M2.5 4.5L6 8l3.5-3.5' fill='none' stroke='%239ca3af' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/></svg>");
          background-repeat: no-repeat;
          background-position: right 11px center;
          color: inherit;
          font: inherit;
          font-size: 13px;
          font-weight: 650;
          cursor: pointer;
          appearance: none;
          -webkit-appearance: none;
        }

        .options-row select:focus-visible {
          outline: 2px solid #ff5a1f;
          outline-offset: 2px;
        }

        /* ---------- result card ---------- */

        .pct-result {
          position: sticky;
          top: 16px;
        }

        .result-card {
          position: relative;
          overflow: hidden;
          padding: 22px;
          border-radius: 18px;
          background: linear-gradient(150deg, #ff5a1f 0%, #e64a14 58%, #cf3f0d 100%);
          color: #ffffff; /* Force white text for the whole card */
          box-shadow: 0 22px 45px -26px rgba(230, 74, 20, 0.95);
        }

        .result-card::after {
          content: "";
          position: absolute;
          right: -70px;
          bottom: -90px;
          width: 210px;
          height: 210px;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.12);
          pointer-events: none;
        }

        .result-top {
          position: relative;
          z-index: 1;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 12px;
        }

        .result-eyebrow {
          font-size: 10px;
          font-weight: 800;
          letter-spacing: 1.2px;
          color: rgba(255, 255, 255, 0.82);
        }

        .result-badge {
          padding: 4px 10px;
          border-radius: 20px;
          background: rgba(255, 255, 255, 0.2);
          color: #fff;
          font-size: 11px;
          font-weight: 750;
          white-space: nowrap;
        }

        .result-value {
          position: relative;
          z-index: 1;
          font-size: clamp(30px, 5.2vw, 44px);
          font-weight: 850;
          line-height: 1.1;
          letter-spacing: -0.03em;
          word-break: break-word;
          font-variant-numeric: tabular-nums;
          color: #ffffff;
        }

        .result-label {
          position: relative;
          z-index: 1;
          margin-top: 6px;
          font-size: 13px;
          font-weight: 600;
          color: rgba(255, 255, 255, 0.86);
        }

        .result-error {
          position: relative;
          z-index: 1;
          margin: 10px 0 0;
          font-size: 13px;
          line-height: 1.6;
          color: rgba(255, 255, 255, 0.92);
        }

        .breakdown {
          position: relative;
          z-index: 1;
          display: grid;
          gap: 8px;
          margin: 18px 0 0;
          padding: 0;
          list-style: none;
        }

        .breakdown li {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          padding: 9px 12px;
          border-radius: 10px;
          background: rgba(255, 255, 255, 0.14);
          font-size: 12.5px;
          color: #ffffff; /* Force white text for list items */
        }

        .b-label {
          color: rgba(255, 255, 255, 0.88) !important; /* Force explicit color */
        }

        .b-value {
          font-weight: 750;
          font-variant-numeric: tabular-nums;
          text-align: right;
          color: #ffffff !important; /* Force explicit color to fix the invisible text issue */
        }

        .steps {
          position: relative;
          z-index: 1;
          margin-top: 14px;
          padding-top: 12px;
          border-top: 1px solid rgba(255, 255, 255, 0.26);
        }

        .steps summary {
          display: flex;
          align-items: center;
          gap: 6px;
          font-size: 12.5px;
          font-weight: 750;
          cursor: pointer;
          list-style: none;
          color: #fff;
        }

        .steps summary::-webkit-details-marker {
          display: none;
        }

        .steps summary::before {
          content: "▸";
          font-size: 11px;
          transition: transform 0.15s ease;
        }

        .steps[open] summary::before {
          transform: rotate(90deg);
        }

        .steps ol {
          margin: 10px 0 0;
          padding-left: 18px;
          font-size: 12.5px;
          line-height: 1.75;
          color: rgba(255, 255, 255, 0.94);
        }

        .steps ol li + li {
          margin-top: 4px;
        }

        .result-actions {
          position: relative;
          z-index: 1;
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 16px;
        }

        .ghost-btn {
          min-height: 38px;
          padding: 8px 14px;
          border: 1px solid rgba(255, 255, 255, 0.38);
          border-radius: 10px;
          background: rgba(255, 255, 255, 0.16);
          color: #ffffff;
          font: inherit;
          font-size: 12.5px;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.15s ease, transform 0.15s ease;
        }

        .ghost-btn:hover {
          background: rgba(255, 255, 255, 0.28);
          transform: translateY(-1px);
        }

        .ghost-btn:focus-visible {
          outline: 2px solid #fff;
          outline-offset: 2px;
        }

        .toast {
          margin: 12px 0 0;
          padding: 10px 13px;
          border-radius: 10px;
          background: #1f2430;
          color: #fff;
          font-size: 12.5px;
          font-weight: 650;
          line-height: 1.5;
        }

        /* ---------- history ---------- */

        .history-card {
          margin-top: 16px;
        }

        .history-head {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 12px;
        }

        .history-head h3 {
          margin: 0 0 4px;
          font-size: 15px;
          font-weight: 750;
        }

        .history-head p {
          margin: 0;
          color: var(--muted-foreground, #6b7280);
          font-size: 12.5px;
          line-height: 1.6;
        }

        .link-btn {
          border: 0;
          padding: 4px;
          background: transparent;
          color: #e64a14;
          font: inherit;
          font-size: 12.5px;
          font-weight: 750;
          cursor: pointer;
          white-space: nowrap;
        }

        .link-btn:hover {
          text-decoration: underline;
        }

        .history-empty {
          margin: 14px 0 0;
          padding: 16px;
          border: 1px dashed var(--border, #e5e7eb);
          border-radius: 12px;
          color: var(--muted-foreground, #6b7280);
          font-size: 12.5px;
          text-align: center;
        }

        .history-list {
          display: grid;
          gap: 8px;
          margin: 14px 0 0;
          padding: 0;
          list-style: none;
        }

        .history-item {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          padding: 10px 12px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 11px;
          background: var(--muted, #fafafa);
        }

        .history-text {
          display: flex;
          flex-direction: column;
          gap: 3px;
          min-width: 0;
        }

        .history-text strong {
          font-size: 12.5px;
          font-weight: 700;
          overflow-wrap: anywhere;
        }

        .history-text span {
          color: var(--muted-foreground, #6b7280);
          font-size: 11px;
        }

        .history-actions {
          display: flex;
          gap: 6px;
          flex-shrink: 0;
        }

        .icon-btn {
          min-height: 32px;
          padding: 6px 10px;
          border: 1px solid var(--border, #e0e0e5);
          border-radius: 8px;
          background: var(--card, #fff);
          color: inherit;
          font: inherit;
          font-size: 11.5px;
          font-weight: 700;
          cursor: pointer;
        }

        .icon-btn:hover {
          border-color: #ff5a1f;
          color: #e64a14;
        }

        .icon-btn.danger:hover {
          border-color: #ef4444;
          color: #dc2626;
        }

        /* ---------- info ---------- */

        .pct-info {
          margin-top: 22px;
          padding-top: 22px;
          border-top: 1px solid var(--border, #e5e7eb);
        }

        .pct-info h3 {
          margin: 0 0 8px;
          font-size: 16px;
          font-weight: 750;
        }

        .pct-info > p {
          margin: 0;
          max-width: 720px;
          color: var(--muted-foreground, #6b7280);
          font-size: 13px;
          line-height: 1.7;
        }

        .formula-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(215px, 1fr));
          gap: 10px;
          margin-top: 14px;
        }

        .formula-item {
          padding: 12px 14px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 12px;
          background: var(--muted, #fafafa);
        }

        .formula-item strong {
          display: block;
          margin-bottom: 5px;
          font-size: 12.5px;
          font-weight: 750;
        }

        .formula-item code {
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
          font-size: 11.5px;
          font-weight: 700;
          color: #e64a14;
          overflow-wrap: anywhere;
        }

        .formula-note {
          margin-top: 14px !important;
          font-size: 12.5px !important;
        }

        /* ---------- responsive ---------- */

        @media (max-width: 900px) {
          .mode-tabs {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .pct-grid {
            grid-template-columns: minmax(0, 1fr);
          }

          .pct-result {
            position: static;
          }
        }

        @media (max-width: 520px) {
          .pct-heading h2 {
            font-size: 21px;
          }

          .pct-card {
            padding: 16px;
          }

          .result-card {
            padding: 18px;
          }

          .result-actions .ghost-btn {
            flex: 1 1 auto;
          }

          .history-item {
            flex-direction: column;
            align-items: stretch;
          }

          .history-actions {
            justify-content: flex-end;
          }
        }
      `}</style>
    </ToolShell>
  );
}