"use client";

import { useMemo, useState } from "react";
import ToolShell from "../ToolShell";

type ModeId =
  | "percent-of"
  | "what-percent"
  | "change"
  | "adjust"
  | "find-whole"
  | "difference"
  | "gst"
  | "discount"
  | "profit";
type Vals = Record<string, string>;
type Dp = "auto" | 0 | 2 | 4;
type Field = { key: string; label: string; ph: string; suffix?: string };
type Row = { k: string; n: number; unit?: string };
type Out = {
  value: number;
  unit: "%" | "";
  label: string;
  rows: Row[];
  formula: string;
  steps: string[];
};
type Res = Out | { error: string } | null;
type Entry = { id: number; mode: ModeId; vals: Vals; text: string };

const modes: { id: ModeId; label: string; desc: string; fields: Field[] }[] = [
  {
    id: "percent-of",
    label: "% of a Number",
    desc: "Find a percentage of a given number.",
    fields: [
      { key: "p", label: "Percentage", ph: "e.g. 20", suffix: "%" },
      { key: "v", label: "Number", ph: "e.g. 500" },
    ],
  },
  {
    id: "what-percent",
    label: "What %?",
    desc: "Find what percentage one number is of another.",
    fields: [
      { key: "a", label: "First number", ph: "e.g. 50" },
      { key: "b", label: "Second number", ph: "e.g. 200" },
    ],
  },
  {
    id: "change",
    label: "% Change",
    desc: "Calculate the increase or decrease between two values.",
    fields: [
      { key: "from", label: "Original value", ph: "e.g. 100" },
      { key: "to", label: "New value", ph: "e.g. 150" },
    ],
  },
  {
    id: "adjust",
    label: "Increase / Decrease",
    desc: "Add or subtract a percentage from a number.",
    fields: [
      { key: "base", label: "Original number", ph: "e.g. 1000" },
      { key: "ap", label: "Percentage", ph: "e.g. 10", suffix: "%" },
    ],
  },
  {
    id: "find-whole",
    label: "Find the Total",
    desc: "A number is a given % of what total? (reverse percentage)",
    fields: [
      { key: "part", label: "Known number", ph: "e.g. 60" },
      { key: "pp", label: "Is this percentage", ph: "e.g. 25", suffix: "%" },
    ],
  },
  {
    id: "difference",
    label: "% Difference",
    desc: "Compare two values without treating either as the original.",
    fields: [
      { key: "da", label: "First value", ph: "e.g. 80" },
      { key: "db", label: "Second value", ph: "e.g. 120" },
    ],
  },
  {
    id: "gst",
    label: "GST / Tax",
    desc: "Add GST to a price, or remove it from a GST-inclusive price.",
    fields: [
      { key: "amt", label: "Amount", ph: "e.g. 1000" },
      { key: "rate", label: "Tax rate", ph: "e.g. 18", suffix: "%" },
    ],
  },
  {
    id: "discount",
    label: "Discount",
    desc: "Final price after a discount, with an optional extra discount on top.",
    fields: [
      { key: "price", label: "Original price", ph: "e.g. 2000" },
      { key: "d1", label: "Discount", ph: "e.g. 20", suffix: "%" },
      { key: "d2", label: "Extra discount (0 if none)", ph: "e.g. 5", suffix: "%" },
    ],
  },
  {
    id: "profit",
    label: "Profit & Margin",
    desc: "Profit, margin and markup from cost price and selling price.",
    fields: [
      { key: "cost", label: "Cost price", ph: "e.g. 800" },
      { key: "sell", label: "Selling price", ph: "e.g. 1000" },
    ],
  },
];

const DEFAULTS: Vals = {
  p: "20", v: "500",
  a: "50", b: "200",
  from: "100", to: "150",
  base: "1000", ap: "10", adjType: "increase",
  part: "60", pp: "25",
  da: "80", db: "120",
  amt: "1000", rate: "18", gstType: "add",
  price: "2000", d1: "20", d2: "0",
  cost: "800", sell: "1000",
};

const TOGGLES: Partial<
  Record<ModeId, { key: string; options: { id: string; label: string }[] }>
> = {
  adjust: {
    key: "adjType",
    options: [
      { id: "increase", label: "Increase by %" },
      { id: "decrease", label: "Decrease by %" },
    ],
  },
  gst: {
    key: "gstType",
    options: [
      { id: "add", label: "Add GST" },
      { id: "remove", label: "Remove GST" },
    ],
  },
};

const GST_RATES = ["5", "12", "18", "28"];
const SWAPPABLE: ModeId[] = ["what-percent", "change", "difference"];

const fmt = (n: number, dp: Dp = "auto") => {
  let x = Object.is(n, -0) ? 0 : n;
  if (dp !== "auto" && Number(x.toFixed(dp)) === 0) x = 0;
  return new Intl.NumberFormat(
    "en-IN",
    dp === "auto"
      ? { maximumFractionDigits: 6 }
      : { minimumFractionDigits: dp, maximumFractionDigits: dp }
  ).format(x);
};

// Removes floating point noise such as 0.1 + 0.2 = 0.30000000000000004
const clean = (x: number) => Number(x.toPrecision(12));

const compute = (mode: ModeId, v: Vals): Res => {
  const keys = modes.find((m) => m.id === mode)!.fields.map((f) => f.key);
  if (keys.some((k) => v[k].trim() === "")) return null;

  const n: Record<string, number> = {};
  keys.forEach((k) => (n[k] = Number(v[k])));
  if (keys.some((k) => !Number.isFinite(n[k]) || Math.abs(n[k]) > 1e15)) {
    return { error: "Enter valid numbers (up to 15 digits)." };
  }
  const F = (x: number) => fmt(x);

  switch (mode) {
    case "percent-of": {
      const dec = clean(n.p / 100);
      const r = clean(dec * n.v);
      return {
        value: r, unit: "",
        label: `${F(n.p)}% of ${F(n.v)}`,
        rows: [],
        formula: `(${F(n.p)} ÷ 100) × ${F(n.v)}`,
        steps: [
          `Convert the percentage to a decimal: ${F(n.p)} ÷ 100 = ${F(dec)}`,
          `Multiply by the number: ${F(dec)} × ${F(n.v)} = ${F(r)}`,
        ],
      };
    }
    case "what-percent": {
      if (n.b === 0) return { error: "The second number cannot be zero." };
      const r = clean((n.a / n.b) * 100);
      return {
        value: r, unit: "%",
        label: `${F(n.a)} as a percentage of ${F(n.b)}`,
        rows: [],
        formula: `(${F(n.a)} ÷ ${F(n.b)}) × 100`,
        steps: [
          `Divide the first number by the second: ${F(n.a)} ÷ ${F(n.b)} = ${F(clean(n.a / n.b))}`,
          `Multiply by 100: ${F(clean(n.a / n.b))} × 100 = ${F(r)}%`,
        ],
      };
    }
    case "change": {
      if (n.from === 0) {
        return { error: "Original value cannot be zero. Percentage change from zero is undefined." };
      }
      const diff = clean(n.to - n.from);
      const r = clean((diff / Math.abs(n.from)) * 100);
      return {
        value: r, unit: "%",
        label: r > 0 ? "Percentage increase" : r < 0 ? "Percentage decrease" : "No change",
        rows: [{ k: "Difference", n: diff }],
        formula: `((${F(n.to)} − ${F(n.from)}) ÷ |${F(n.from)}|) × 100`,
        steps: [
          `Find the difference: ${F(n.to)} − ${F(n.from)} = ${F(diff)}`,
          `Divide by the absolute original value: ${F(diff)} ÷ ${F(Math.abs(n.from))} = ${F(clean(diff / Math.abs(n.from)))}`,
          `Multiply by 100: ${F(r)}%`,
        ],
      };
    }
    case "adjust": {
      const inc = v.adjType !== "decrease";
      const change = clean((n.base * n.ap) / 100);
      const final = clean(inc ? n.base + change : n.base - change);
      return {
        value: final, unit: "",
        label: inc ? "Value after increase" : "Value after decrease",
        rows: [
          { k: inc ? "Amount added" : "Amount removed", n: change },
          { k: "Multiplier", n: clean(1 + (inc ? 1 : -1) * (n.ap / 100)) },
        ],
        formula: `${F(n.base)} ${inc ? "+" : "−"} (${F(n.base)} × ${F(n.ap)} ÷ 100)`,
        steps: [
          `Find the percentage amount: ${F(n.base)} × ${F(n.ap)} ÷ 100 = ${F(change)}`,
          `${inc ? "Add it to" : "Subtract it from"} the original: ${F(n.base)} ${inc ? "+" : "−"} ${F(change)} = ${F(final)}`,
        ],
      };
    }
    case "find-whole": {
      if (n.pp === 0) return { error: "The percentage cannot be zero." };
      const r = clean((n.part * 100) / n.pp);
      return {
        value: r, unit: "",
        label: `${F(n.part)} is ${F(n.pp)}% of this total`,
        rows: [],
        formula: `${F(n.part)} ÷ (${F(n.pp)} ÷ 100)`,
        steps: [
          `Convert the percentage to a decimal: ${F(n.pp)} ÷ 100 = ${F(clean(n.pp / 100))}`,
          `Divide the known number by it: ${F(n.part)} ÷ ${F(clean(n.pp / 100))} = ${F(r)}`,
        ],
      };
    }
    case "difference": {
      const avg = clean((Math.abs(n.da) + Math.abs(n.db)) / 2);
      if (avg === 0) return { error: "Both values cannot be zero." };
      const abs = clean(Math.abs(n.da - n.db));
      const r = clean((abs / avg) * 100);
      return {
        value: r, unit: "%",
        label: "Percentage difference",
        rows: [
          { k: "Absolute difference", n: abs },
          { k: "Average of both", n: avg },
        ],
        formula: `(|${F(n.da)} − ${F(n.db)}| ÷ ((|${F(n.da)}| + |${F(n.db)}|) ÷ 2)) × 100`,
        steps: [
          `Absolute difference: |${F(n.da)} − ${F(n.db)}| = ${F(abs)}`,
          `Average of the two values: ${F(avg)}`,
          `Divide and multiply by 100: ${F(abs)} ÷ ${F(avg)} × 100 = ${F(r)}%`,
        ],
      };
    }
    case "discount": {
      if ([n.d1, n.d2].some((d) => d < 0 || d > 100)) {
        return { error: "Discounts must be between 0% and 100%." };
      }
      const after1 = clean(n.price * (1 - n.d1 / 100));
      const final = clean(after1 * (1 - n.d2 / 100));
      const saved = clean(n.price - final);
      const eff = n.price === 0 ? 0 : clean((saved / n.price) * 100);
      return {
        value: final, unit: "",
        label: "Final price after discount",
        rows: [
          { k: "You save", n: saved },
          { k: "Effective discount", n: eff, unit: "%" },
        ],
        formula: `${F(n.price)} × (1 − ${F(n.d1)}%) × (1 − ${F(n.d2)}%)`,
        steps: [
          `After the first discount: ${F(n.price)} × ${F(clean(1 - n.d1 / 100))} = ${F(after1)}`,
          `After the extra discount: ${F(after1)} × ${F(clean(1 - n.d2 / 100))} = ${F(final)}`,
          `You save ${F(saved)}, which is ${F(eff)}% off the original price.`,
        ],
      };
    }
    case "profit": {
      if (n.cost === 0) return { error: "Cost price cannot be zero." };
      if (n.sell === 0) return { error: "Selling price cannot be zero." };
      const profit = clean(n.sell - n.cost);
      const margin = clean((profit / Math.abs(n.sell)) * 100);
      const markup = clean((profit / Math.abs(n.cost)) * 100);
      return {
        value: profit, unit: "",
        label: profit > 0 ? "Profit" : profit < 0 ? "Loss" : "Break-even",
        rows: [
          { k: "Profit margin", n: margin, unit: "%" },
          { k: "Markup on cost", n: markup, unit: "%" },
        ],
        formula: `Profit = ${F(n.sell)} − ${F(n.cost)}; Margin = Profit ÷ Selling price × 100`,
        steps: [
          `Profit: ${F(n.sell)} − ${F(n.cost)} = ${F(profit)}`,
          `Margin: ${F(profit)} ÷ ${F(Math.abs(n.sell))} × 100 = ${F(margin)}%`,
          `Markup: ${F(profit)} ÷ ${F(Math.abs(n.cost))} × 100 = ${F(markup)}%`,
        ],
      };
    }
    default: {
      if (n.rate < 0) return { error: "Tax rate cannot be negative." };
      const add = v.gstType !== "remove";
      if (add) {
        const tax = clean((n.amt * n.rate) / 100);
        const total = clean(n.amt + tax);
        return {
          value: total, unit: "",
          label: "Total price including GST",
          rows: [
            { k: "Price before GST", n: n.amt },
            { k: "GST amount", n: tax },
            { k: "CGST + SGST (each)", n: clean(tax / 2) },
          ],
          formula: `${F(n.amt)} + (${F(n.amt)} × ${F(n.rate)} ÷ 100)`,
          steps: [
            `GST amount: ${F(n.amt)} × ${F(n.rate)} ÷ 100 = ${F(tax)}`,
            `Total: ${F(n.amt)} + ${F(tax)} = ${F(total)}`,
          ],
        };
      }
      const base = clean((n.amt * 100) / (100 + n.rate));
      const tax = clean(n.amt - base);
      return {
        value: base, unit: "",
        label: "Price excluding GST",
        rows: [
          { k: "GST included", n: tax },
          { k: "Amount paid (incl. GST)", n: n.amt },
          { k: "CGST + SGST (each)", n: clean(tax / 2) },
        ],
        formula: `${F(n.amt)} × 100 ÷ (100 + ${F(n.rate)})`,
        steps: [
          `Divide the inclusive price by the tax multiplier: ${F(n.amt)} ÷ ${F(clean(1 + n.rate / 100))} = ${F(base)}`,
          `GST included: ${F(n.amt)} − ${F(base)} = ${F(tax)}`,
        ],
      };
    }
  }
};

const examples: { label: string; out: string; mode: ModeId; vals: Vals }[] = [
  { label: "10% of 500", out: "50", mode: "percent-of", vals: { p: "10", v: "500" } },
  { label: "25 out of 100", out: "25%", mode: "what-percent", vals: { a: "25", b: "100" } },
  { label: "100 to 125", out: "25% increase", mode: "change", vals: { from: "100", to: "125" } },
  { label: "1000 minus 20%", out: "800", mode: "adjust", vals: { base: "1000", ap: "20", adjType: "decrease" } },
  { label: "18% GST on 1000", out: "1,180", mode: "gst", vals: { amt: "1000", rate: "18", gstType: "add" } },
  { label: "2000 less 20%, then 5%", out: "1,520", mode: "discount", vals: { price: "2000", d1: "20", d2: "5" } },
  { label: "Cost 800, sold 1000", out: "20% margin", mode: "profit", vals: { cost: "800", sell: "1000" } },
  { label: "60 is 25% of?", out: "240", mode: "find-whole", vals: { part: "60", pp: "25" } },
];

export default function PercentageCalculator() {
  const [mode, setMode] = useState<ModeId>("percent-of");
  const [vals, setVals] = useState<Vals>(DEFAULTS);
  const [dp, setDp] = useState<Dp>("auto");
  const [showSteps, setShowSteps] = useState(false);
  const [copied, setCopied] = useState("");
  const [history, setHistory] = useState<Entry[]>([]);

  const setVal = (k: string, val: string) => setVals((s) => ({ ...s, [k]: val }));

  const reset = () => {
    setMode("percent-of");
    setVals(DEFAULTS);
    setDp("auto");
    setShowSteps(false);
    setHistory([]);
  };

  const toggle = TOGGLES[mode];
  const current = modes.find((m) => m.id === mode)!;
  const res = useMemo(() => compute(mode, vals), [mode, vals]);
  const out = res && "value" in res ? res : null;
  const error = res && "error" in res ? res.error : "";

  const resultText = out
    ? `${out.label}: ${fmt(out.value, dp)}${out.unit}`
    : "";

  const copy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(""), 1600);
    } catch {
      setCopied("");
    }
  };

  const swap = () => {
    const [f1, f2] = current.fields;
    setVals((s) => ({ ...s, [f1.key]: s[f2.key], [f2.key]: s[f1.key] }));
  };

  const save = () => {
    if (!out) return;
    setHistory((h) =>
      [{ id: Date.now(), mode, vals: { ...vals }, text: resultText }, ...h].slice(0, 6)
    );
  };

  const load = (m: ModeId, v: Vals) => {
    setMode(m);
    setVals((s) => ({ ...s, ...v }));
  };

  return (
    <ToolShell title="Percentage Calculator" onReset={reset} wide>
      <div className="pct">
        <div className="pct-intro">
          <h2>Percentage Calculator</h2>
          <p>
            Nine calculators in one: percentages, change, reverse percentages,
            GST, discounts, profit margin and more. Results update as you type, with the formula and
            working shown.
          </p>
        </div>

        <div className="pct-tabs" role="tablist" aria-label="Calculation type">
          {modes.map((m) => (
            <button
              type="button"
              role="tab"
              key={m.id}
              aria-selected={mode === m.id}
              className={mode === m.id ? "on" : ""}
              onClick={() => setMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>

        <div className="pct-main">
          <section className="pct-card">
            <div>
              <h3>{current.label}</h3>
              <p className="pct-muted">{current.desc}</p>
            </div>

            <div className="pct-grid">
              {current.fields.map((f) => (
                <div className="pct-field" key={f.key}>
                  <label className="pct-label" htmlFor={`pct-${f.key}`}>
                    {f.label}
                  </label>
                  <div className="pct-input">
                    <input
                      id={`pct-${f.key}`}
                      type="number"
                      inputMode="decimal"
                      step="any"
                      value={vals[f.key]}
                      placeholder={f.ph}
                      onChange={(e) => setVal(f.key, e.target.value)}
                    />
                    {f.suffix && <span>{f.suffix}</span>}
                  </div>
                </div>
              ))}
            </div>

            {SWAPPABLE.includes(mode) && (
              <button type="button" className="pct-link" onClick={swap}>
                ⇄ Swap values
              </button>
            )}


            {mode === "gst" && (
              <>
                <div className="pct-field">
                  <span className="pct-label">Quick GST slabs</span>
                  <div className="pct-chips">
                    {GST_RATES.map((r) => (
                      <button
                        type="button"
                        key={r}
                        className={vals.rate === r ? "on" : ""}
                        onClick={() => setVal("rate", r)}
                      >
                        {r}%
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {toggle && (
              <div className="pct-field">
                <span className="pct-label">Calculation</span>
                <div className="pct-seg" role="group" aria-label="Calculation">
                  {toggle.options.map((o) => (
                    <button
                      type="button"
                      key={o.id}
                      className={vals[toggle.key] === o.id ? "on" : ""}
                      aria-pressed={vals[toggle.key] === o.id}
                      onClick={() => setVal(toggle.key, o.id)}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="pct-field">
              <span className="pct-label">Decimal places</span>
              <div className="pct-chips">
                {(["auto", 0, 2, 4] as Dp[]).map((d) => (
                  <button
                    type="button"
                    key={String(d)}
                    className={dp === d ? "on" : ""}
                    onClick={() => setDp(d)}
                  >
                    {d === "auto" ? "Auto" : d}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="pct-result" aria-live="polite">
            <span className="pct-result-label">{out ? out.label : "Your result"}</span>

            {out ? (
              <>
                <strong>
                  {fmt(out.value, dp)}
                  {out.unit}
                </strong>

                {out.rows.length > 0 && (
                  <dl className="pct-rows">
                    {out.rows.map((r) => (
                      <div key={r.k}>
                        <dt>{r.k}</dt>
                        <dd>{fmt(r.n, dp)}</dd>
                      </div>
                    ))}
                  </dl>
                )}

                <div className="pct-actions">
                  <button type="button" onClick={() => copy(fmt(out.value, dp) + out.unit, "r")}>
                    {copied === "r" ? "Copied ✓" : "Copy result"}
                  </button>
                  <button type="button" onClick={save}>
                    Save to history
                  </button>
                </div>
              </>
            ) : (
              <>
                <strong className="pct-empty">—</strong>
                <p className="pct-result-msg">
                  {error || "Enter all values to see your result."}
                </p>
              </>
            )}
          </section>
        </div>

        {out && (
          <section className="pct-card">
            <div className="pct-head">
              <h3>Formula and working</h3>
              <button type="button" className="pct-link" onClick={() => setShowSteps((s) => !s)} aria-expanded={showSteps}>
                {showSteps ? "Hide steps" : "Show steps"}
              </button>
            </div>
            <code className="pct-code">{out.formula}</code>
            {showSteps && (
              <ol className="pct-steps">
                {out.steps.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ol>
            )}
            <button type="button" className="pct-link" onClick={() => copy(`${resultText}\nFormula: ${out.formula}`, "f")}>
              {copied === "f" ? "Copied ✓" : "Copy formula and result"}
            </button>
          </section>
        )}

        {history.length > 0 && (
          <section className="pct-card">
            <div className="pct-head">
              <h3>Recent calculations</h3>
              <button type="button" className="pct-link" onClick={() => setHistory([])}>
                Clear
              </button>
            </div>
            <ul className="pct-history">
              {history.map((h) => (
                <li key={h.id}>
                  <button type="button" onClick={() => load(h.mode, h.vals)}>
                    {h.text}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="pct-examples">
          <h3>Try an example</h3>
          <div className="pct-ex-grid">
            {examples.map((e) => (
              <button type="button" key={e.label} onClick={() => load(e.mode, e.vals)}>
                <span>{e.label}</span>
                <strong>{e.out}</strong>
              </button>
            ))}
          </div>
        </section>

        <div className="pct-note">
          <strong>Good to know:</strong> Percentage change divides by the absolute
          original value, so it cannot start from zero. Percentage difference
          uses the average of both values, so the order does not matter.
        </div>
      </div>

      <style jsx>{`
        .pct {
          --o1: #ff5a1f;
          --o2: #e64a14;
          display: flex;
          flex-direction: column;
          gap: 20px;
          color: var(--foreground, #202124);
        }
        .pct h2,
        .pct h3 {
          margin: 0;
          font-weight: 750;
        }
        .pct h2 {
          font-size: 24px;
          letter-spacing: -0.01em;
        }
        .pct h3 {
          font-size: 17px;
        }
        .pct-intro p,
        .pct-muted {
          margin: 6px 0 0;
          color: var(--muted-foreground, #687078);
          font-size: 14px;
          line-height: 1.65;
        }
        .pct button {
          font: inherit;
          cursor: pointer;
        }
        .pct button:focus-visible,
        .pct input:focus-visible {
          outline: 2px solid var(--o1);
          outline-offset: 2px;
        }

        .pct-tabs {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }
        .pct-tabs button {
          padding: 10px 16px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 999px;
          background: var(--background, #fff);
          color: inherit;
          font-size: 13px;
          font-weight: 650;
          transition: border-color 0.15s, background 0.15s;
        }
        .pct-tabs button:hover {
          border-color: var(--o1);
        }
        .pct-tabs button.on {
          border-color: transparent;
          background: linear-gradient(135deg, var(--o1), var(--o2));
          color: #fff;
          box-shadow: 0 4px 14px rgba(255, 90, 31, 0.3);
        }

        .pct-main {
          display: grid;
          grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
          gap: 18px;
          align-items: start;
        }
        .pct-card {
          display: flex;
          flex-direction: column;
          gap: 18px;
          padding: 22px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 16px;
          background: var(--background, #fff);
        }
        .pct-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }
        .pct-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
          gap: 14px;
        }
        .pct-field {
          display: flex;
          flex-direction: column;
          gap: 8px;
          min-width: 0;
        }
        .pct-label {
          font-size: 13px;
          font-weight: 650;
        }
        .pct-input {
          position: relative;
          display: flex;
          align-items: center;
        }
        .pct-input input {
          width: 100%;
          min-height: 48px;
          box-sizing: border-box;
          padding: 0 14px;
          border: 1px solid var(--border, #d1d5db);
          border-radius: 10px;
          background: var(--background, #fff);
          color: inherit;
          font: inherit;
          font-size: 16px;
          font-variant-numeric: tabular-nums;
          transition: border-color 0.15s, box-shadow 0.15s;
        }
        .pct-input input:focus {
          border-color: var(--o1);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.15);
          outline: none;
        }
        .pct-input span {
          position: absolute;
          right: 14px;
          color: var(--muted-foreground, #687078);
          font-weight: 650;
          pointer-events: none;
        }
        .pct-input:has(span) input {
          padding-right: 36px;
        }

        .pct-seg {
          display: grid;
          grid-template-columns: 1fr 1fr;
          padding: 4px;
          border-radius: 10px;
          background: var(--muted, #f5f6f7);
        }
        .pct-seg button {
          min-height: 38px;
          border: 0;
          border-radius: 7px;
          background: transparent;
          color: inherit;
          font-size: 13px;
          font-weight: 650;
        }
        .pct-seg button.on {
          background: var(--background, #fff);
          color: var(--o2);
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12);
        }

        .pct-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }
        .pct-chips button {
          min-width: 52px;
          padding: 8px 14px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 8px;
          background: var(--background, #fff);
          color: inherit;
          font-size: 13px;
          font-weight: 650;
        }
        .pct-chips button.on {
          border-color: var(--o1);
          background: rgba(255, 90, 31, 0.08);
          color: var(--o2);
        }

        .pct-link {
          align-self: flex-start;
          padding: 4px 0;
          border: 0;
          background: none;
          color: var(--o2);
          font-size: 13px;
          font-weight: 650;
        }
        .pct-link:hover {
          text-decoration: underline;
        }

        .pct-result {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 12px;
          padding: 28px 20px;
          border-radius: 16px;
          background: linear-gradient(145deg, var(--o1), var(--o2));
          color: #fff;
          text-align: center;
          box-shadow: 0 12px 30px rgba(230, 74, 20, 0.28);
        }
        .pct-result-label {
          font-size: 14px;
          font-weight: 650;
          opacity: 0.92;
        }
        .pct-result > strong {
          font-size: clamp(34px, 6vw, 50px);
          line-height: 1.1;
          overflow-wrap: anywhere;
          font-variant-numeric: tabular-nums;
        }
        .pct-result > strong.pct-empty {
          opacity: 0.6;
        }
        .pct-result-msg {
          margin: 0;
          font-size: 14px;
          line-height: 1.5;
          opacity: 0.95;
        }
        .pct-rows {
          display: flex;
          flex-direction: column;
          gap: 6px;
          width: 100%;
          margin: 4px 0 0;
          padding: 12px 14px;
          border-radius: 10px;
          background: rgba(255, 255, 255, 0.16);
          font-size: 13px;
        }
        .pct-rows div {
          display: flex;
          justify-content: space-between;
          gap: 12px;
        }
        .pct-rows dt {
          opacity: 0.9;
        }
        .pct-rows dd {
          margin: 0;
          font-weight: 700;
          font-variant-numeric: tabular-nums;
        }
        .pct-actions {
          display: flex;
          flex-wrap: wrap;
          justify-content: center;
          gap: 8px;
        }
        .pct-actions button {
          padding: 9px 16px;
          border: 1px solid rgba(255, 255, 255, 0.55);
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.12);
          color: #fff;
          font-size: 13px;
          font-weight: 650;
        }
        .pct-actions button:hover {
          background: rgba(255, 255, 255, 0.24);
        }
        .pct-actions button:focus-visible {
          outline-color: #fff;
        }

        .pct-code {
          display: block;
          padding: 12px 14px;
          overflow-wrap: anywhere;
          border-radius: 10px;
          background: var(--muted, #f5f6f7);
          font-size: 13px;
          line-height: 1.6;
        }
        .pct-steps {
          display: flex;
          flex-direction: column;
          gap: 8px;
          margin: 0;
          padding-left: 20px;
          font-size: 14px;
          line-height: 1.6;
        }
        .pct-history {
          display: flex;
          flex-direction: column;
          gap: 6px;
          margin: 0;
          padding: 0;
          list-style: none;
        }
        .pct-history button {
          width: 100%;
          padding: 10px 12px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 8px;
          background: var(--background, #fff);
          color: inherit;
          font-size: 13px;
          text-align: left;
        }
        .pct-history button:hover {
          border-color: var(--o1);
        }

        .pct-examples {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .pct-ex-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 10px;
        }
        .pct-ex-grid button {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 6px;
          min-width: 0;
          padding: 14px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 12px;
          background: var(--background, #fff);
          color: inherit;
          text-align: left;
          transition: border-color 0.15s, transform 0.15s;
        }
        .pct-ex-grid button:hover {
          border-color: var(--o1);
          transform: translateY(-1px);
        }
        .pct-ex-grid span {
          color: var(--muted-foreground, #687078);
          font-size: 12px;
        }
        .pct-ex-grid strong {
          color: var(--o2);
          font-size: 16px;
        }

        .pct-note {
          padding: 13px 15px;
          border: 1px solid var(--border, #e5e7eb);
          border-left: 3px solid var(--o1);
          border-radius: 10px;
          color: var(--muted-foreground, #687078);
          font-size: 13px;
          line-height: 1.6;
        }
        .pct-note strong {
          color: var(--foreground, #202124);
        }

        @media (max-width: 860px) {
          .pct-main {
            grid-template-columns: 1fr;
          }
        }
        @media (max-width: 560px) {
          .pct-ex-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .pct-card {
            padding: 17px;
          }
          .pct-tabs {
            flex-wrap: nowrap;
            overflow-x: auto;
            padding-bottom: 4px;
          }
          .pct-tabs button {
            flex: none;
          }
        }
        @media (max-width: 400px) {
          .pct-grid {
            grid-template-columns: 1fr;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .pct * {
            transition: none !important;
          }
        }
      `}</style>
    </ToolShell>
  );
}