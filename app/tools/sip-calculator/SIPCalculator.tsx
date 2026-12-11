"use client";

import React, { useEffect, useMemo, useState } from "react";

/* ------------------------------------------------------------------ */
/*  Types & constants                                                  */
/* ------------------------------------------------------------------ */

type Tab = "sip" | "lumpsum" | "goal" | "swp";
type Timing = "start" | "end";
type Row = Record<string, number>;

interface CalcState {
  tab: Tab;
  // SIP
  monthly: number;
  stepUp: number;
  lumpsum: number;
  years: number;
  // Lumpsum
  lsAmount: number;
  lsYears: number;
  // Shared assumptions
  ret: number;
  expense: number;
  inflation: number;
  timing: Timing;
  taxOn: boolean;
  taxRate: number;
  taxExempt: number;
  // Goal planner
  goalTarget: number;
  goalYears: number;
  goalCorpus: number;
  goalInflate: boolean;
  // SWP
  swpCorpus: number;
  swpAmount: number;
  swpStep: number;
  swpYears: number;
  swpRet: number;
}

type NumKey = Exclude<keyof CalcState, "tab" | "timing" | "taxOn" | "goalInflate">;

const DEFAULTS: CalcState = {
  tab: "sip",
  monthly: 5000,
  stepUp: 0,
  lumpsum: 0,
  years: 10,
  lsAmount: 100000,
  lsYears: 10,
  ret: 12,
  expense: 0,
  inflation: 6,
  timing: "start",
  taxOn: false,
  taxRate: 12.5,
  taxExempt: 125000,
  goalTarget: 10000000,
  goalYears: 15,
  goalCorpus: 0,
  goalInflate: true,
  swpCorpus: 5000000,
  swpAmount: 30000,
  swpStep: 0,
  swpYears: 15,
  swpRet: 9,
};

const RANGES: Record<NumKey, [number, number]> = {
  monthly: [500, 1000000],
  stepUp: [0, 50],
  lumpsum: [0, 100000000],
  years: [1, 50],
  lsAmount: [1000, 1000000000],
  lsYears: [1, 50],
  ret: [0, 30],
  expense: [0, 5],
  inflation: [0, 15],
  taxRate: [0, 40],
  taxExempt: [0, 10000000],
  goalTarget: [100000, 10000000000],
  goalYears: [1, 50],
  goalCorpus: [0, 1000000000],
  swpCorpus: [100000, 1000000000],
  swpAmount: [1000, 10000000],
  swpStep: [0, 20],
  swpYears: [1, 50],
  swpRet: [0, 30],
};

const NUM_KEYS = Object.keys(RANGES) as NumKey[];
const URL_PREFIX = "sc_";

const TABS: { id: Tab; label: string; sub: string }[] = [
  { id: "sip", label: "SIP", sub: "Monthly investing" },
  { id: "lumpsum", label: "Lumpsum", sub: "One-time investing" },
  { id: "goal", label: "Goal Planner", sub: "Target to SIP" },
  { id: "swp", label: "SWP", sub: "Monthly withdrawals" },
];

const RETURN_PRESETS = [
  { label: "Debt ~7%", v: 7 },
  { label: "Hybrid ~10%", v: 10 },
  { label: "Equity ~12%", v: 12 },
  { label: "High risk ~15%", v: 15 },
];

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

const clamp = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));

function formatINR(value: number) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? Math.round(value) : 0);
}

const trim = (n: number) => String(parseFloat(n.toFixed(2)));

function compact(v: number) {
  if (!Number.isFinite(v)) return "₹0";
  const a = Math.abs(v);
  const sign = v < 0 ? "-" : "";
  if (a >= 1e7) return `${sign}₹${trim(a / 1e7)} Cr`;
  if (a >= 1e5) return `${sign}₹${trim(a / 1e5)} L`;
  if (a >= 1e3) return `${sign}₹${trim(a / 1e3)} K`;
  return `${sign}₹${Math.round(a)}`;
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 4 ? 4 : f <= 6 ? 6 : f <= 8 ? 8 : 10;
  return nf * exp;
}

function yearsMonths(totalMonths: number) {
  const y = Math.floor(totalMonths / 12);
  const m = totalMonths % 12;
  return `${y} yr${y === 1 ? "" : "s"}${m ? ` ${m} mth${m === 1 ? "" : "s"}` : ""}`;
}

/* ------------------------------------------------------------------ */
/*  Calculation engine                                                 */
/* ------------------------------------------------------------------ */

interface SimInput {
  monthly: number;
  stepUp: number;
  lumpsum: number;
  ret: number;
  expense: number;
  years: number;
  timing: Timing;
  inflation: number;
}

function simulate(p: SimInput) {
  const r = (p.ret - p.expense) / 100 / 12; // net monthly rate
  const g = 1 + p.stepUp / 100;
  const n = Math.round(p.years) * 12;
  let bal = p.lumpsum;
  let invested = p.lumpsum;
  const rows: Row[] = [];

  for (let m = 0; m < n; m++) {
    const sip = p.monthly * Math.pow(g, Math.floor(m / 12));
    if (p.timing === "start") {
      bal = (bal + sip) * (1 + r);
    } else {
      bal = bal * (1 + r) + sip;
    }
    invested += sip;
    if ((m + 1) % 12 === 0) {
      const y = (m + 1) / 12;
      rows.push({
        year: y,
        sip: p.monthly * Math.pow(g, y - 1),
        invested,
        returns: bal - invested,
        value: bal,
        real: bal / Math.pow(1 + p.inflation / 100, y),
      });
    }
  }
  return { rows, invested, final: bal };
}

function solveSip(needed: number, p: Omit<SimInput, "monthly" | "lumpsum">) {
  if (needed <= 0) return 0;
  const fv = (x: number) => simulate({ ...p, monthly: x, lumpsum: 0 }).final;
  let lo = 0;
  let hi = 1;
  let guard = 0;
  while (fv(hi) < needed && guard < 60) {
    hi *= 2;
    guard++;
  }
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (fv(mid) < needed) lo = mid;
    else hi = mid;
  }
  return hi;
}

function simulateSWP(p: {
  corpus: number;
  withdrawal: number;
  step: number;
  ret: number;
  expense: number;
  years: number;
  inflation: number;
}) {
  const r = (p.ret - p.expense) / 100 / 12;
  const g = 1 + p.step / 100;
  const n = Math.round(p.years) * 12;
  let bal = p.corpus;
  let withdrawn = 0;
  let depletedMonth: number | null = null;
  const rows: Row[] = [];

  for (let m = 0; m < n; m++) {
    const w = p.withdrawal * Math.pow(g, Math.floor(m / 12));
    const take = Math.min(w, bal);
    bal -= take;
    withdrawn += take;
    if (take < w && depletedMonth === null) depletedMonth = m + 1;
    bal *= 1 + r;
    if ((m + 1) % 12 === 0) {
      const y = (m + 1) / 12;
      rows.push({
        year: y,
        withdrawal: w,
        withdrawn,
        value: bal,
        real: bal / Math.pow(1 + p.inflation / 100, y),
      });
    }
  }
  return { rows, withdrawn, final: bal, depletedMonth };
}

function calcTax(value: number, invested: number, rate: number, exempt: number) {
  const gains = Math.max(0, value - invested);
  const taxable = Math.max(0, gains - exempt);
  return (taxable * rate) / 100;
}

/* ------------------------------------------------------------------ */
/*  View model                                                         */
/* ------------------------------------------------------------------ */

interface ChartPoint {
  year: number;
  a: number;
  b: number;
  line?: number;
}

interface View {
  heroLabel: string;
  hero: string;
  heroSub: string;
  note?: string;
  a: { label: string; value: number };
  b: { label: string; value: number };
  centerLabel: string;
  stats: { label: string; value: string }[];
  columns: { key: string; label: string }[];
  rows: Row[];
  chart: {
    title: string;
    data: ChartPoint[];
    aLabel: string;
    bLabel: string;
    lineLabel?: string;
  };
  summary: string[];
  csvName: string;
}

function buildView(s: CalcState): View {
  const common = {
    ret: s.ret,
    expense: s.expense,
    inflation: s.inflation,
    timing: s.timing,
  };

  if (s.tab === "sip" || s.tab === "lumpsum") {
    const isSip = s.tab === "sip";
    const years = isSip ? s.years : s.lsYears;
    const input: SimInput = {
      monthly: isSip ? s.monthly : 0,
      stepUp: isSip ? s.stepUp : 0,
      lumpsum: isSip ? s.lumpsum : s.lsAmount,
      years,
      ...common,
    };
    const sim = simulate(input);
    const value = sim.final;
    const invested = sim.invested;
    const returns = value - invested;
    const real = sim.rows[sim.rows.length - 1]?.real ?? value;
    const tax = s.taxOn ? calcTax(value, invested, s.taxRate, s.taxExempt) : 0;

    const stats: { label: string; value: string }[] = [
      { label: "Wealth multiple", value: `${(invested > 0 ? value / invested : 0).toFixed(2)}×` },
      {
        label: "Absolute return",
        value: `${(invested > 0 ? (returns / invested) * 100 : 0).toFixed(1)}%`,
      },
      { label: "Value in today's money", value: formatINR(real) },
    ];
    if (isSip && s.stepUp > 0) {
      const base = simulate({ ...input, stepUp: 0 }).final;
      stats.push({ label: "Extra wealth from step-up", value: formatINR(value - base) });
    }
    if (s.taxOn) {
      stats.push({ label: "Estimated tax", value: formatINR(tax) });
      stats.push({ label: "Post-tax value", value: formatINR(value - tax) });
    }

    const columns = isSip
      ? [
          { key: "year", label: "Year" },
          { key: "sip", label: "Monthly SIP" },
          { key: "invested", label: "Invested" },
          { key: "returns", label: "Returns" },
          { key: "value", label: "Value" },
          { key: "real", label: "Value (today's ₹)" },
        ]
      : [
          { key: "year", label: "Year" },
          { key: "invested", label: "Invested" },
          { key: "returns", label: "Returns" },
          { key: "value", label: "Value" },
          { key: "real", label: "Value (today's ₹)" },
        ];

    const summary = [
      isSip ? "SIP Calculator Results" : "Lumpsum Calculator Results",
      ...(isSip
        ? [
            `Monthly investment: ${formatINR(s.monthly)}`,
            `Annual step-up: ${s.stepUp}%`,
            ...(s.lumpsum > 0 ? [`Starting lump sum: ${formatINR(s.lumpsum)}`] : []),
          ]
        : [`Lumpsum investment: ${formatINR(s.lsAmount)}`]),
      `Expected annual return: ${s.ret}% (expense ratio ${s.expense}%)`,
      `Investment period: ${years} years`,
      `Total invested: ${formatINR(invested)}`,
      `Estimated returns: ${formatINR(returns)}`,
      `Estimated future value: ${formatINR(value)}`,
      `Value in today's money (${s.inflation}% inflation): ${formatINR(real)}`,
      ...(s.taxOn ? [`Post-tax value (approx.): ${formatINR(value - tax)}`] : []),
      "",
      "Note: Illustrative estimates, not guaranteed returns.",
    ];

    return {
      heroLabel: isSip ? "Estimated future value" : "Estimated maturity value",
      hero: formatINR(value),
      heroSub: `${compact(value)} after ${years} ${years === 1 ? "year" : "years"}`,
      a: { label: "Total invested", value: invested },
      b: { label: "Estimated returns", value: Math.max(0, returns) },
      centerLabel: "returns",
      stats,
      columns,
      rows: sim.rows,
      chart: {
        title: "Growth year by year",
        data: sim.rows.map((r) => ({
          year: r.year,
          a: r.invested,
          b: Math.max(0, r.returns),
          line: r.real,
        })),
        aLabel: "Invested",
        bLabel: "Returns",
        lineLabel: "Value in today's money",
      },
      summary,
      csvName: isSip ? "sip-projection.csv" : "lumpsum-projection.csv",
    };
  }

  if (s.tab === "goal") {
    const years = s.goalYears;
    const infl = s.goalInflate ? s.inflation : 0;
    const targetFV = s.goalTarget * Math.pow(1 + infl / 100, years);
    const base = { stepUp: s.stepUp, years, ...common };
    const corpusFV =
      s.goalCorpus > 0
        ? simulate({ ...base, stepUp: 0, monthly: 0, lumpsum: s.goalCorpus }).final
        : 0;
    const needed = Math.max(0, targetFV - corpusFV);
    const sip = needed > 0 ? Math.ceil(solveSip(needed, base)) : 0;
    const sim = simulate({ ...base, monthly: sip, lumpsum: s.goalCorpus });
    const unit = simulate({ ...base, stepUp: 0, monthly: 0, lumpsum: 1 }).final;
    const lumpNeeded = unit > 0 ? Math.ceil(needed / unit) : 0;
    const invested = sim.invested;
    const returns = sim.final - invested;

    const stats: { label: string; value: string }[] = [
      {
        label: s.goalInflate ? "Goal after inflation" : "Goal amount",
        value: formatINR(targetFV),
      },
      { label: "Or invest as lumpsum today", value: formatINR(lumpNeeded) },
      { label: "Total you invest", value: formatINR(invested) },
      { label: "Wealth created by returns", value: formatINR(Math.max(0, returns)) },
    ];
    if (s.goalCorpus > 0) {
      stats.unshift({ label: "Existing corpus grows to", value: formatINR(corpusFV) });
    }

    return {
      heroLabel: "Monthly SIP needed",
      hero: formatINR(sip),
      heroSub:
        needed <= 0
          ? "Your existing corpus is already projected to reach this goal"
          : s.stepUp > 0
            ? `Starting amount, rising ${s.stepUp}% every year, for ${years} years`
            : `Fixed every month for ${years} ${years === 1 ? "year" : "years"}`,
      a: { label: "Total you invest", value: invested },
      b: { label: "Estimated returns", value: Math.max(0, returns) },
      centerLabel: "returns",
      stats,
      columns: [
        { key: "year", label: "Year" },
        { key: "sip", label: "Monthly SIP" },
        { key: "invested", label: "Invested" },
        { key: "returns", label: "Returns" },
        { key: "value", label: "Value" },
        { key: "real", label: "Value (today's ₹)" },
      ],
      rows: sim.rows,
      chart: {
        title: "Path to your goal",
        data: sim.rows.map((r) => ({
          year: r.year,
          a: r.invested,
          b: Math.max(0, r.returns),
          line: r.real,
        })),
        aLabel: "Invested",
        bLabel: "Returns",
        lineLabel: "Value in today's money",
      },
      summary: [
        "Goal Planner Results",
        `Goal: ${formatINR(s.goalTarget)}${s.goalInflate ? " (today's money)" : ""} in ${years} years`,
        `Goal value after inflation: ${formatINR(targetFV)}`,
        ...(s.goalCorpus > 0 ? [`Existing corpus: ${formatINR(s.goalCorpus)}`] : []),
        `Expected annual return: ${s.ret}% (expense ratio ${s.expense}%)`,
        `Required monthly SIP: ${formatINR(sip)}${s.stepUp > 0 ? ` (+${s.stepUp}% each year)` : ""}`,
        `Or lumpsum today: ${formatINR(lumpNeeded)}`,
        "",
        "Note: Illustrative estimates, not guaranteed returns.",
      ],
      csvName: "goal-plan.csv",
    };
  }

  // SWP
  const sim = simulateSWP({
    corpus: s.swpCorpus,
    withdrawal: s.swpAmount,
    step: s.swpStep,
    ret: s.swpRet,
    expense: s.expense,
    years: s.swpYears,
    inflation: s.inflation,
  });
  const last = sim.rows[sim.rows.length - 1];
  const depleted = sim.depletedMonth !== null;
  const lastsFor = depleted ? yearsMonths((sim.depletedMonth as number) - 1) : null;

  return {
    heroLabel: depleted ? "Corpus exhausted" : "Remaining balance",
    hero: formatINR(sim.final),
    heroSub: depleted
      ? `Your money lasts about ${lastsFor}`
      : `${compact(sim.final)} left after ${s.swpYears} years`,
    note: depleted
      ? "Withdrawals are higher than the corpus can sustain. Try a lower withdrawal, a larger corpus or a shorter period."
      : undefined,
    a: { label: "Total withdrawn", value: sim.withdrawn },
    b: { label: "Remaining balance", value: sim.final },
    centerLabel: "left",
    stats: [
      { label: "Initial corpus", value: formatINR(s.swpCorpus) },
      {
        label: "Initial withdrawal rate",
        value: `${((s.swpAmount * 12 * 100) / s.swpCorpus).toFixed(1)}% a year`,
      },
      { label: "Final-year monthly withdrawal", value: formatINR(last?.withdrawal ?? 0) },
      { label: "Balance in today's money", value: formatINR(last?.real ?? 0) },
      {
        label: "Sustainability",
        value: depleted ? `Lasts ${lastsFor}` : `Lasts full ${s.swpYears} years`,
      },
    ],
    columns: [
      { key: "year", label: "Year" },
      { key: "withdrawal", label: "Monthly withdrawal" },
      { key: "withdrawn", label: "Total withdrawn" },
      { key: "value", label: "Balance" },
      { key: "real", label: "Balance (today's ₹)" },
    ],
    rows: sim.rows,
    chart: {
      title: "Withdrawals and balance",
      data: sim.rows.map((r) => ({ year: r.year, a: r.withdrawn, b: r.value })),
      aLabel: "Withdrawn so far",
      bLabel: "Balance",
    },
    summary: [
      "SWP Calculator Results",
      `Initial corpus: ${formatINR(s.swpCorpus)}`,
      `Monthly withdrawal: ${formatINR(s.swpAmount)} (+${s.swpStep}% each year)`,
      `Expected annual return: ${s.swpRet}% (expense ratio ${s.expense}%)`,
      `Period: ${s.swpYears} years`,
      `Total withdrawn: ${formatINR(sim.withdrawn)}`,
      depleted ? `Corpus lasts about ${lastsFor}` : `Remaining balance: ${formatINR(sim.final)}`,
      "",
      "Note: Illustrative estimates, not guaranteed returns.",
    ],
    csvName: "swp-projection.csv",
  };
}

/* ------------------------------------------------------------------ */
/*  Small UI building blocks                                           */
/* ------------------------------------------------------------------ */

function NumField({
  id,
  value,
  min,
  max,
  step,
  onChange,
  prefix,
  suffix,
  label,
  integer,
}: {
  id: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (n: number) => void;
  prefix?: string;
  suffix?: string;
  label: string;
  integer?: boolean;
}) {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(String(value));
  }, [value, focused]);

  const fix = (n: number) => (integer ? Math.round(n) : n);

  const commit = (raw: string) => {
    const n = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(n)) {
      setDraft(String(value));
      return;
    }
    const c = clamp(fix(n), min, max);
    onChange(c);
    setDraft(String(c));
  };

  return (
    <div className="pc-num">
      {prefix && <span>{prefix}</span>}
      <input
        id={id}
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={draft}
        aria-label={label}
        onFocus={() => setFocused(true)}
        onBlur={(e) => {
          setFocused(false);
          commit(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          const n = Number(raw);
          if (raw.trim() !== "" && Number.isFinite(n)) {
            const f = fix(n);
            if (f >= min && f <= max) onChange(f);
          }
        }}
      />
      {suffix && <span>{suffix}</span>}
    </div>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  sliderMax,
  prefix,
  suffix,
  minLabel,
  maxLabel,
  hint,
  integer,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (n: number) => void;
  min: number;
  max: number;
  step?: number;
  sliderMax?: number;
  prefix?: string;
  suffix?: string;
  minLabel: string;
  maxLabel: string;
  hint?: string;
  integer?: boolean;
}) {
  const sMax = sliderMax ?? max;
  const sv = clamp(value, min, sMax);
  const pct = sMax > min ? ((sv - min) / (sMax - min)) * 100 : 0;
  return (
    <div className="pc-field">
      <div className="pc-field-head">
        <label htmlFor={id}>{label}</label>
        <NumField
          id={id}
          label={label}
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={onChange}
          prefix={prefix}
          suffix={suffix}
          integer={integer}
        />
      </div>
      <input
        className="pc-range"
        type="range"
        min={min}
        max={sMax}
        step={step}
        value={sv}
        aria-label={`${label} slider`}
        style={{ ["--p" as string]: `${pct}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <div className="pc-range-labels">
        <span>{minLabel}</span>
        <span>{maxLabel}</span>
      </div>
      {hint && <p className="pc-hint">{hint}</p>}
    </div>
  );
}

function Switch({
  checked,
  onChange,
  label,
  desc,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  desc?: string;
}) {
  return (
    <div className="pc-switch-row">
      <div>
        <div className="pc-switch-label">{label}</div>
        {desc && <div className="pc-hint">{desc}</div>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`pc-switch ${checked ? "on" : ""}`}
        onClick={() => onChange(!checked)}
      >
        <i />
      </button>
    </div>
  );
}

function ReturnChips({ value, onPick }: { value: number; onPick: (n: number) => void }) {
  return (
    <div className="pc-chips">
      {RETURN_PRESETS.map((p) => (
        <button
          key={p.v}
          type="button"
          className={`pc-chip ${value === p.v ? "active" : ""}`}
          onClick={() => onPick(p.v)}
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

function Donut({ a, b, centerLabel }: { a: number; b: number; centerLabel: string }) {
  const total = a + b;
  const share = total > 0 ? b / total : 0;
  const r = 54;
  const C = 2 * Math.PI * r;
  return (
    <svg
      viewBox="0 0 140 140"
      className="pc-donut"
      role="img"
      aria-label={`${(share * 100).toFixed(0)} percent ${centerLabel}`}
    >
      <circle cx="70" cy="70" r={r} fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="16" />
      <circle
        cx="70"
        cy="70"
        r={r}
        fill="none"
        stroke="#fff"
        strokeWidth="16"
        strokeDasharray={`${C * share} ${C}`}
        transform="rotate(-90 70 70)"
      />
      <text x="70" y="70" textAnchor="middle" fontSize="22" fontWeight="800" fill="#fff">
        {(share * 100).toFixed(0)}%
      </text>
      <text x="70" y="88" textAnchor="middle" fontSize="10" fill="rgba(255,255,255,0.85)">
        {centerLabel}
      </text>
    </svg>
  );
}

function StackedChart({
  data,
  aLabel,
  bLabel,
  lineLabel,
}: {
  data: ChartPoint[];
  aLabel: string;
  bLabel: string;
  lineLabel?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const n = data.length;
  if (!n) return null;

  const W = 720;
  const H = 300;
  const L = 60;
  const R = 12;
  const T = 14;
  const B = 30;
  const iw = W - L - R;
  const ih = H - T - B;
  const hasLine = data.every((d) => typeof d.line === "number");
  const maxV = niceMax(Math.max(...data.map((d) => Math.max(d.a + d.b, hasLine ? d.line ?? 0 : 0))));
  const slot = iw / n;
  const bw = Math.max(2, slot * 0.68);
  const y = (v: number) => T + ih - (v / maxV) * ih;
  const ticks = [0, 1, 2, 3, 4].map((i) => (maxV * i) / 4);
  const every = Math.ceil(n / 10);
  const idx = hover ?? n - 1;
  const active = data[idx];

  const linePoints = hasLine
    ? data.map((d, i) => `${L + i * slot + slot / 2},${y(d.line as number)}`).join(" ")
    : "";

  return (
    <div>
      <div className="pc-readout" aria-live="polite">
        <strong>Year {active.year}</strong>
        <span>
          <i className="pc-sw pc-sw-a" />
          {aLabel}: {formatINR(active.a)}
        </span>
        <span>
          <i className="pc-sw pc-sw-b" />
          {bLabel}: {formatINR(active.b)}
        </span>
        <span>Total: {formatINR(active.a + active.b)}</span>
        {hasLine && <span>{lineLabel}: {formatINR(active.line as number)}</span>}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="pc-chart"
        role="img"
        aria-label="Stacked bar chart of the projection by year"
        onMouseLeave={() => setHover(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} stroke="#edf0f4" strokeWidth="1" />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#8892a3">
              {compact(t)}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const x = L + i * slot + (slot - bw) / 2;
          const ha = (d.a / maxV) * ih;
          const hb = (d.b / maxV) * ih;
          const dim = hover !== null && hover !== i ? 0.45 : 1;
          return (
            <g key={d.year} opacity={dim}>
              <rect x={x} y={y(d.a)} width={bw} height={ha} fill="#ffbf9f" />
              <rect x={x} y={y(d.a + d.b)} width={bw} height={hb} fill="#ff5a1f" rx="2" />
              {(i % every === 0 || i === n - 1) && (
                <text
                  x={L + i * slot + slot / 2}
                  y={H - 9}
                  textAnchor="middle"
                  fontSize="11"
                  fill="#8892a3"
                >
                  {d.year}
                </text>
              )}
            </g>
          );
        })}
        {hasLine && (
          <polyline
            points={linePoints}
            fill="none"
            stroke="#1b2230"
            strokeWidth="2"
            strokeDasharray="5 4"
            strokeLinejoin="round"
          />
        )}
        {data.map((d, i) => (
          <rect
            key={`h${d.year}`}
            x={L + i * slot}
            y={T}
            width={slot}
            height={ih}
            fill="transparent"
            onMouseEnter={() => setHover(i)}
            onClick={() => setHover(i)}
          />
        ))}
      </svg>
      <div className="pc-legend">
        <span><i className="pc-sw pc-sw-a" />{aLabel}</span>
        <span><i className="pc-sw pc-sw-b" />{bLabel}</span>
        {hasLine && <span><i className="pc-sw pc-sw-line" />{lineLabel}</span>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Main component                                                     */
/* ------------------------------------------------------------------ */

export default function SIPCalculator() {
  const [s, setS] = useState<CalcState>(DEFAULTS);
  const [adv, setAdv] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [status, setStatus] = useState("");

  const set = <K extends keyof CalcState>(key: K, value: CalcState[K]) =>
    setS((prev) => ({ ...prev, [key]: value }));

  // Load a shared calculation from the URL (client only, avoids hydration mismatch)
  useEffect(() => {
    try {
      const p = new URLSearchParams(window.location.search);
      const next: CalcState = { ...DEFAULTS };
      let found = false;
      const tab = p.get(`${URL_PREFIX}tab`);
      if (tab && TABS.some((t) => t.id === tab)) {
        next.tab = tab as Tab;
        found = true;
      }
      const timing = p.get(`${URL_PREFIX}timing`);
      if (timing === "start" || timing === "end") {
        next.timing = timing;
        found = true;
      }
      (["taxOn", "goalInflate"] as const).forEach((k) => {
        const v = p.get(`${URL_PREFIX}${k}`);
        if (v === "1" || v === "0") {
          next[k] = v === "1";
          found = true;
        }
      });
      NUM_KEYS.forEach((k) => {
        const raw = p.get(`${URL_PREFIX}${k}`);
        if (raw === null || raw.trim() === "") return;
        const n = Number(raw);
        if (Number.isFinite(n)) {
          next[k] = clamp(n, RANGES[k][0], RANGES[k][1]);
          found = true;
        }
      });
      if (found) setS(next);
    } catch {
      /* ignore malformed URLs */
    }
  }, []);

  useEffect(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus(""), 2600);
    return () => clearTimeout(t);
  }, [status]);

  const view = useMemo(() => buildView(s), [s]);

  const copyText = async (text: string, ok: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus(ok);
    } catch {
      setStatus("Unable to copy. Please try again.");
    }
  };

  const shareLink = () => {
    const p = new URLSearchParams();
    p.set(`${URL_PREFIX}tab`, s.tab);
    if (s.timing !== DEFAULTS.timing) p.set(`${URL_PREFIX}timing`, s.timing);
    (["taxOn", "goalInflate"] as const).forEach((k) => {
      if (s[k] !== DEFAULTS[k]) p.set(`${URL_PREFIX}${k}`, s[k] ? "1" : "0");
    });
    NUM_KEYS.forEach((k) => {
      if (s[k] !== DEFAULTS[k]) p.set(`${URL_PREFIX}${k}`, String(s[k]));
    });
    const url = `${window.location.origin}${window.location.pathname}?${p.toString()}`;
    copyText(url, "Shareable link copied.");
  };

  const downloadCSV = () => {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const head = view.columns.map((c) => esc(c.label)).join(",");
    const body = view.rows
      .map((r) => view.columns.map((c) => esc(Math.round(r[c.key]))).join(","))
      .join("\n");
    const blob = new Blob(["\uFEFF" + head + "\n" + body], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = view.csvName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setStatus("CSV downloaded.");
  };

  const reset = () => {
    setS({ ...DEFAULTS, tab: s.tab });
    setStatus("Calculator reset.");
  };

  const retKey: NumKey = s.tab === "swp" ? "swpRet" : "ret";
  const rows = showAll ? view.rows : view.rows.slice(0, 10);
  const showTimingAndTax = s.tab === "sip" || s.tab === "lumpsum";
  const showTiming = s.tab === "sip" || s.tab === "goal";

  const retField = (
    <div>
      <Field
        id="pc-ret"
        label={s.tab === "swp" ? "Expected return (p.a.)" : "Expected annual return"}
        value={s[retKey]}
        min={0}
        max={30}
        step={0.5}
        suffix="%"
        minLabel="0%"
        maxLabel="30%"
        hint={
          s.expense > 0
            ? `Net return after ${s.expense}% expense ratio: ${(s[retKey] - s.expense).toFixed(2)}%`
            : "Equity funds have historically varied widely. Pick a realistic, conservative figure."
        }
        onChange={(n) => set(retKey, n)}
      />
      <ReturnChips value={s[retKey]} onPick={(n) => set(retKey, n)} />
    </div>
  );

  return (
    <section className="pc-root">
      <header className="pc-header">
        <div>
          <span className="pc-eyebrow">PRO INVESTMENT PLANNER</span>
          <h2>Investment Calculator</h2>
          <p>Plan SIPs, lumpsums, goals and withdrawals with inflation, expenses and tax.</p>
        </div>
        <div className="pc-header-icon" aria-hidden="true">₹</div>
      </header>

      <div className="pc-tabs pc-noprint" role="tablist" aria-label="Calculator type">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            type="button"
            aria-selected={s.tab === t.id}
            className={`pc-tab ${s.tab === t.id ? "active" : ""}`}
            onClick={() => {
              set("tab", t.id);
              setShowAll(false);
            }}
          >
            <strong>{t.label}</strong>
            <small>{t.sub}</small>
          </button>
        ))}
      </div>

      <div className="pc-layout">
        {/* ---------------- Inputs ---------------- */}
        <div className="pc-card pc-inputs pc-noprint">
          {s.tab === "sip" && (
            <>
              <Field
                id="pc-monthly"
                label="Monthly investment"
                value={s.monthly}
                min={RANGES.monthly[0]}
                max={RANGES.monthly[1]}
                sliderMax={100000}
                step={500}
                prefix="₹"
                minLabel="₹500"
                maxLabel="₹1,00,000"
                onChange={(n) => set("monthly", n)}
              />
              <Field
                id="pc-stepup"
                label="Annual step-up"
                value={s.stepUp}
                min={0}
                max={50}
                sliderMax={25}
                step={1}
                suffix="%"
                minLabel="0%"
                maxLabel="25%"
                hint="Increase your SIP by this percentage every year as your income grows."
                onChange={(n) => set("stepUp", n)}
              />
              <Field
                id="pc-lump"
                label="Starting lump sum (optional)"
                value={s.lumpsum}
                min={0}
                max={RANGES.lumpsum[1]}
                sliderMax={10000000}
                step={10000}
                prefix="₹"
                minLabel="₹0"
                maxLabel="₹1 Cr"
                onChange={(n) => set("lumpsum", n)}
              />
              {retField}
              <Field
                id="pc-years"
                label="Investment period"
                value={s.years}
                min={1}
                max={50}
                suffix="Years"
                minLabel="1 year"
                maxLabel="50 years"
                integer
                onChange={(n) => set("years", n)}
              />
            </>
          )}

          {s.tab === "lumpsum" && (
            <>
              <Field
                id="pc-ls"
                label="Lumpsum amount"
                value={s.lsAmount}
                min={RANGES.lsAmount[0]}
                max={RANGES.lsAmount[1]}
                sliderMax={10000000}
                step={1000}
                prefix="₹"
                minLabel="₹1,000"
                maxLabel="₹1 Cr"
                onChange={(n) => set("lsAmount", n)}
              />
              {retField}
              <Field
                id="pc-lsyears"
                label="Investment period"
                value={s.lsYears}
                min={1}
                max={50}
                suffix="Years"
                minLabel="1 year"
                maxLabel="50 years"
                integer
                onChange={(n) => set("lsYears", n)}
              />
            </>
          )}

          {s.tab === "goal" && (
            <>
              <Field
                id="pc-goal"
                label="Goal amount"
                value={s.goalTarget}
                min={RANGES.goalTarget[0]}
                max={RANGES.goalTarget[1]}
                sliderMax={100000000}
                step={100000}
                prefix="₹"
                minLabel="₹1 L"
                maxLabel="₹10 Cr"
                onChange={(n) => set("goalTarget", n)}
              />
              <Field
                id="pc-goalyears"
                label="Years to reach goal"
                value={s.goalYears}
                min={1}
                max={50}
                suffix="Years"
                minLabel="1 year"
                maxLabel="50 years"
                integer
                onChange={(n) => set("goalYears", n)}
              />
              <Field
                id="pc-goalcorpus"
                label="Existing investments for this goal"
                value={s.goalCorpus}
                min={0}
                max={RANGES.goalCorpus[1]}
                sliderMax={10000000}
                step={10000}
                prefix="₹"
                minLabel="₹0"
                maxLabel="₹1 Cr"
                onChange={(n) => set("goalCorpus", n)}
              />
              {retField}
              <Field
                id="pc-goalstep"
                label="Annual step-up in SIP"
                value={s.stepUp}
                min={0}
                max={50}
                sliderMax={25}
                step={1}
                suffix="%"
                minLabel="0%"
                maxLabel="25%"
                onChange={(n) => set("stepUp", n)}
              />
              <Switch
                checked={s.goalInflate}
                onChange={(v) => set("goalInflate", v)}
                label="Goal is in today's money"
                desc={`Adjusts the goal for ${s.inflation}% yearly inflation. Change inflation in Advanced settings.`}
              />
            </>
          )}

          {s.tab === "swp" && (
            <>
              <Field
                id="pc-swpcorpus"
                label="Total corpus"
                value={s.swpCorpus}
                min={RANGES.swpCorpus[0]}
                max={RANGES.swpCorpus[1]}
                sliderMax={100000000}
                step={100000}
                prefix="₹"
                minLabel="₹1 L"
                maxLabel="₹10 Cr"
                onChange={(n) => set("swpCorpus", n)}
              />
              <Field
                id="pc-swpamt"
                label="Monthly withdrawal"
                value={s.swpAmount}
                min={RANGES.swpAmount[0]}
                max={RANGES.swpAmount[1]}
                sliderMax={500000}
                step={1000}
                prefix="₹"
                minLabel="₹1,000"
                maxLabel="₹5,00,000"
                onChange={(n) => set("swpAmount", n)}
              />
              <Field
                id="pc-swpstep"
                label="Yearly increase in withdrawal"
                value={s.swpStep}
                min={0}
                max={20}
                step={0.5}
                suffix="%"
                minLabel="0%"
                maxLabel="20%"
                hint="Use this to keep your withdrawals in line with inflation."
                onChange={(n) => set("swpStep", n)}
              />
              {retField}
              <Field
                id="pc-swpyears"
                label="Withdrawal period"
                value={s.swpYears}
                min={1}
                max={50}
                suffix="Years"
                minLabel="1 year"
                maxLabel="50 years"
                integer
                onChange={(n) => set("swpYears", n)}
              />
            </>
          )}

          <button
            type="button"
            className="pc-adv-toggle"
            aria-expanded={adv}
            onClick={() => setAdv((v) => !v)}
          >
            <span>Advanced settings</span>
            <small>
              Inflation {s.inflation}% · Expense {s.expense}%
              {s.taxOn && showTimingAndTax ? " · Tax on" : ""}
            </small>
            <b aria-hidden="true">{adv ? "–" : "+"}</b>
          </button>

          {adv && (
            <div className="pc-adv">
              <Field
                id="pc-infl"
                label="Inflation (p.a.)"
                value={s.inflation}
                min={0}
                max={15}
                step={0.5}
                suffix="%"
                minLabel="0%"
                maxLabel="15%"
                hint="Used to show what your future money is worth in today's terms."
                onChange={(n) => set("inflation", n)}
              />
              <Field
                id="pc-exp"
                label="Fund expense ratio (p.a.)"
                value={s.expense}
                min={0}
                max={5}
                step={0.05}
                suffix="%"
                minLabel="0%"
                maxLabel="5%"
                hint="Deducted from your expected return. Direct plans are usually lower than regular plans."
                onChange={(n) => set("expense", Math.round(n * 100) / 100)}
              />
              {showTiming && (
                <div className="pc-field">
                  <div className="pc-field-head">
                    <label>SIP instalment timing</label>
                  </div>
                  <div className="pc-seg" role="group" aria-label="SIP instalment timing">
                    <button
                      type="button"
                      className={s.timing === "start" ? "active" : ""}
                      onClick={() => set("timing", "start")}
                    >
                      Start of month
                    </button>
                    <button
                      type="button"
                      className={s.timing === "end" ? "active" : ""}
                      onClick={() => set("timing", "end")}
                    >
                      End of month
                    </button>
                  </div>
                </div>
              )}
              {showTimingAndTax && (
                <>
                  <Switch
                    checked={s.taxOn}
                    onChange={(v) => set("taxOn", v)}
                    label="Estimate capital gains tax"
                    desc="Approximation for a single full redemption at the end of the period."
                  />
                  {s.taxOn && (
                    <>
                      <Field
                        id="pc-taxrate"
                        label="Tax rate on gains"
                        value={s.taxRate}
                        min={0}
                        max={40}
                        step={0.5}
                        suffix="%"
                        minLabel="0%"
                        maxLabel="40%"
                        hint="Default is the long-term capital gains rate for equity funds as we last knew it. Check the current rule for your fund type."
                        onChange={(n) => set("taxRate", n)}
                      />
                      <Field
                        id="pc-taxex"
                        label="Tax-free gains limit"
                        value={s.taxExempt}
                        min={0}
                        max={RANGES.taxExempt[1]}
                        sliderMax={500000}
                        step={5000}
                        prefix="₹"
                        minLabel="₹0"
                        maxLabel="₹5,00,000"
                        onChange={(n) => set("taxExempt", n)}
                      />
                    </>
                  )}
                </>
              )}
            </div>
          )}

          <button type="button" className="pc-reset" onClick={reset}>
            Reset calculator
          </button>
        </div>

        {/* ---------------- Result ---------------- */}
        <aside className="pc-card pc-result" aria-live="polite">
          <div className="pc-result-label">{view.heroLabel}</div>
          <div className="pc-hero">{view.hero}</div>
          <p className="pc-hero-sub">{view.heroSub}</p>
          {view.note && <div className="pc-alert">{view.note}</div>}

          <div className="pc-donut-wrap">
            <Donut a={view.a.value} b={view.b.value} centerLabel={view.centerLabel} />
            <div className="pc-breakdown">
              <div>
                <span><i className="pc-dot pc-dot-a" />{view.a.label}</span>
                <strong>{formatINR(view.a.value)}</strong>
              </div>
              <div>
                <span><i className="pc-dot pc-dot-b" />{view.b.label}</span>
                <strong>{formatINR(view.b.value)}</strong>
              </div>
            </div>
          </div>

          <dl className="pc-stats">
            {view.stats.map((st) => (
              <div key={st.label}>
                <dt>{st.label}</dt>
                <dd>{st.value}</dd>
              </div>
            ))}
          </dl>

          <div className="pc-actions pc-noprint">
            <button type="button" onClick={() => copyText(view.summary.join("\n"), "Results copied to clipboard.")}>
              Copy results
            </button>
            <button type="button" onClick={shareLink}>Share link</button>
            <button type="button" onClick={downloadCSV}>Download CSV</button>
            <button type="button" onClick={() => window.print()}>Print / PDF</button>
          </div>
          <p className="pc-status" role="status">{status}</p>
        </aside>
      </div>

      {/* ---------------- Chart ---------------- */}
      <div className="pc-card pc-section">
        <h3>{view.chart.title}</h3>
        <StackedChart
          key={s.tab}
          data={view.chart.data}
          aLabel={view.chart.aLabel}
          bLabel={view.chart.bLabel}
          lineLabel={view.chart.lineLabel}
        />
      </div>

      {/* ---------------- Table ---------------- */}
      <div className="pc-card pc-section">
        <div className="pc-table-head">
          <h3>Year-by-year breakdown</h3>
          {view.rows.length > 10 && (
            <button type="button" className="pc-link pc-noprint" onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Show first 10 years" : `Show all ${view.rows.length} years`}
            </button>
          )}
        </div>
        <div className="pc-table-scroll">
          <table className="pc-table">
            <thead>
              <tr>
                {view.columns.map((c) => (
                  <th key={c.key} scope="col">{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.year}>
                  {view.columns.map((c) => (
                    <td key={c.key}>{c.key === "year" ? `Year ${r.year}` : formatINR(r[c.key])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="pc-disclaimer">
        <strong>Important:</strong> This tool gives illustrative estimates based on a fixed assumed
        annual return compounded monthly, after deducting the expense ratio you enter. Mutual fund
        returns are market-linked and are not guaranteed. Actual results will differ because of
        market performance, expenses, exit loads, timing and changes in tax rules. The tax estimate
        is a simplified approximation using the rate and limit you set, so please verify the current
        rules or consult a qualified advisor. This calculator is for education and is not
        investment advice.
      </div>

      <style jsx global>{`
        .pc-root {
          --pc-brand: #ff5a1f;
          --pc-brand-d: #e64a14;
          --pc-ink: #1b2230;
          --pc-mute: #6b7487;
          --pc-line: #ebeef3;
          --pc-soft: #fff6f1;
          width: 100%;
          color: var(--pc-ink);
          font-feature-settings: "tnum";
        }
        .pc-root *,
        .pc-root *::before,
        .pc-root *::after {
          box-sizing: border-box;
        }
        .pc-root button {
          font-family: inherit;
        }

        .pc-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          margin-bottom: 22px;
        }
        .pc-eyebrow {
          color: var(--pc-brand);
          font-size: 11px;
          font-weight: 800;
          letter-spacing: 1.4px;
        }
        .pc-header h2 {
          margin: 7px 0 5px;
          font-size: clamp(24px, 4vw, 32px);
          font-weight: 800;
          letter-spacing: -0.8px;
        }
        .pc-header p {
          margin: 0;
          color: var(--pc-mute);
          font-size: 14px;
          line-height: 1.6;
        }
        .pc-header-icon {
          display: grid;
          place-items: center;
          flex: 0 0 54px;
          width: 54px;
          height: 54px;
          border-radius: 16px;
          background: linear-gradient(135deg, var(--pc-brand), var(--pc-brand-d));
          color: #fff;
          font-size: 28px;
          font-weight: 800;
          box-shadow: 0 10px 24px rgba(255, 90, 31, 0.32);
        }

        /* Tabs */
        .pc-tabs {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 8px;
          padding: 6px;
          margin-bottom: 20px;
          border: 1px solid var(--pc-line);
          border-radius: 16px;
          background: #fff;
        }
        .pc-tab {
          display: flex;
          flex-direction: column;
          gap: 2px;
          align-items: center;
          padding: 10px 8px;
          border: 0;
          border-radius: 11px;
          background: transparent;
          color: var(--pc-mute);
          cursor: pointer;
          transition: background 0.15s, color 0.15s;
        }
        .pc-tab strong {
          font-size: 14px;
          font-weight: 750;
        }
        .pc-tab small {
          font-size: 11px;
          opacity: 0.85;
        }
        .pc-tab:hover {
          background: var(--pc-soft);
          color: var(--pc-brand-d);
        }
        .pc-tab.active {
          background: linear-gradient(135deg, var(--pc-brand), var(--pc-brand-d));
          color: #fff;
          box-shadow: 0 6px 16px rgba(230, 74, 20, 0.3);
        }

        /* Layout & cards */
        .pc-layout {
          display: grid;
          grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
          gap: 20px;
          align-items: start;
          margin-bottom: 20px;
        }
        .pc-card {
          min-width: 0;
          padding: 24px;
          border: 1px solid var(--pc-line);
          border-radius: 18px;
          background: #fff;
          box-shadow: 0 1px 2px rgba(27, 34, 48, 0.04), 0 10px 30px rgba(27, 34, 48, 0.04);
        }
        .pc-section {
          margin-bottom: 20px;
        }
        .pc-section h3 {
          margin: 0 0 16px;
          font-size: 17px;
          font-weight: 750;
        }

        /* Fields */
        .pc-field {
          margin-bottom: 24px;
        }
        .pc-field-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 14px;
        }
        .pc-field-head label {
          color: #394457;
          font-size: 14px;
          font-weight: 650;
        }
        .pc-num {
          display: flex;
          align-items: center;
          gap: 5px;
          width: 132px;
          flex: 0 0 132px;
          padding: 7px 10px;
          border: 1px solid #dfe4eb;
          border-radius: 9px;
          background: #fff;
          color: var(--pc-mute);
          font-size: 13px;
          transition: border-color 0.15s, box-shadow 0.15s;
        }
        .pc-num:focus-within {
          border-color: var(--pc-brand);
          box-shadow: 0 0 0 3px rgba(255, 90, 31, 0.15);
        }
        .pc-num input {
          width: 100%;
          min-width: 0;
          border: 0;
          outline: 0;
          background: transparent;
          color: var(--pc-ink);
          font-size: 14px;
          font-weight: 700;
          text-align: right;
          -moz-appearance: textfield;
          appearance: textfield;
        }
        .pc-num input::-webkit-inner-spin-button,
        .pc-num input::-webkit-outer-spin-button {
          margin: 0;
          -webkit-appearance: none;
        }
        .pc-range {
          -webkit-appearance: none;
          appearance: none;
          display: block;
          width: 100%;
          height: 6px;
          margin: 0;
          border-radius: 10px;
          outline: none;
          cursor: pointer;
          background: linear-gradient(
            90deg,
            var(--pc-brand) 0%,
            var(--pc-brand-d) var(--p, 0%),
            #eceff4 var(--p, 0%),
            #eceff4 100%
          );
        }
        .pc-range::-webkit-slider-thumb {
          -webkit-appearance: none;
          width: 20px;
          height: 20px;
          border-radius: 50%;
          background: #fff;
          border: 3px solid var(--pc-brand);
          box-shadow: 0 2px 8px rgba(230, 74, 20, 0.35);
        }
        .pc-range::-moz-range-thumb {
          width: 14px;
          height: 14px;
          border-radius: 50%;
          background: #fff;
          border: 3px solid var(--pc-brand);
          box-shadow: 0 2px 8px rgba(230, 74, 20, 0.35);
        }
        .pc-range:focus-visible::-webkit-slider-thumb {
          box-shadow: 0 0 0 4px rgba(255, 90, 31, 0.25);
        }
        .pc-range-labels {
          display: flex;
          justify-content: space-between;
          margin-top: 9px;
          color: #8992a1;
          font-size: 11px;
        }
        .pc-hint {
          margin: 8px 0 0;
          color: #8992a1;
          font-size: 12px;
          line-height: 1.5;
        }
        .pc-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          margin: -10px 0 24px;
        }
        .pc-chip {
          padding: 6px 11px;
          border: 1px solid #e3e7ee;
          border-radius: 999px;
          background: #fff;
          color: #566174;
          font-size: 12px;
          font-weight: 650;
          cursor: pointer;
        }
        .pc-chip:hover {
          border-color: var(--pc-brand);
          color: var(--pc-brand-d);
        }
        .pc-chip.active {
          border-color: var(--pc-brand);
          background: var(--pc-soft);
          color: var(--pc-brand-d);
        }

        .pc-switch-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          margin-bottom: 24px;
          padding: 14px 16px;
          border: 1px solid var(--pc-line);
          border-radius: 12px;
          background: #fafbfc;
        }
        .pc-switch-label {
          font-size: 14px;
          font-weight: 650;
          color: #394457;
        }
        .pc-switch {
          position: relative;
          flex: 0 0 44px;
          width: 44px;
          height: 25px;
          padding: 0;
          border: 0;
          border-radius: 999px;
          background: #d5dae2;
          cursor: pointer;
          transition: background 0.15s;
        }
        .pc-switch i {
          position: absolute;
          top: 3px;
          left: 3px;
          width: 19px;
          height: 19px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
          transition: transform 0.15s;
        }
        .pc-switch.on {
          background: linear-gradient(135deg, var(--pc-brand), var(--pc-brand-d));
        }
        .pc-switch.on i {
          transform: translateX(19px);
        }

        .pc-seg {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 4px;
          padding: 4px;
          border-radius: 11px;
          background: #f1f3f7;
        }
        .pc-seg button {
          padding: 9px 10px;
          border: 0;
          border-radius: 8px;
          background: transparent;
          color: var(--pc-mute);
          font-size: 13px;
          font-weight: 650;
          cursor: pointer;
        }
        .pc-seg button.active {
          background: #fff;
          color: var(--pc-brand-d);
          box-shadow: 0 1px 4px rgba(27, 34, 48, 0.12);
        }

        .pc-adv-toggle {
          display: flex;
          align-items: center;
          gap: 10px;
          width: 100%;
          margin: 4px 0 18px;
          padding: 13px 16px;
          border: 1px dashed #f3c4ae;
          border-radius: 12px;
          background: var(--pc-soft);
          color: var(--pc-brand-d);
          font-size: 14px;
          font-weight: 700;
          text-align: left;
          cursor: pointer;
        }
        .pc-adv-toggle small {
          margin-left: auto;
          color: #a8826f;
          font-size: 11px;
          font-weight: 600;
        }
        .pc-adv-toggle b {
          font-size: 18px;
          line-height: 1;
        }
        .pc-adv {
          padding-top: 4px;
        }
        .pc-reset {
          padding: 10px 15px;
          border: 1px solid #e1e5eb;
          border-radius: 9px;
          background: #fff;
          color: #536075;
          font-size: 13px;
          font-weight: 650;
          cursor: pointer;
        }
        .pc-reset:hover {
          border-color: var(--pc-brand);
          color: var(--pc-brand-d);
        }

        /* Result card */
        .pc-result {
          position: sticky;
          top: 16px;
          border: 0;
          color: #fff;
          background: linear-gradient(145deg, var(--pc-brand) 0%, var(--pc-brand-d) 100%);
          box-shadow: 0 18px 40px rgba(230, 74, 20, 0.28);
        }
        .pc-result-label {
          color: rgba(255, 255, 255, 0.85);
          font-size: 13px;
          font-weight: 650;
        }
        .pc-hero {
          margin-top: 8px;
          font-size: clamp(28px, 5vw, 40px);
          font-weight: 800;
          letter-spacing: -1px;
          overflow-wrap: anywhere;
        }
        .pc-hero-sub {
          margin: 6px 0 20px;
          color: rgba(255, 255, 255, 0.85);
          font-size: 13px;
        }
        .pc-alert {
          margin-bottom: 18px;
          padding: 11px 13px;
          border-radius: 10px;
          background: rgba(0, 0, 0, 0.16);
          font-size: 12.5px;
          line-height: 1.5;
        }
        .pc-donut-wrap {
          display: flex;
          align-items: center;
          gap: 18px;
          padding: 18px 0;
          border-top: 1px solid rgba(255, 255, 255, 0.25);
          border-bottom: 1px solid rgba(255, 255, 255, 0.25);
        }
        .pc-donut {
          flex: 0 0 120px;
          width: 120px;
          height: 120px;
        }
        .pc-breakdown {
          display: grid;
          flex: 1;
          gap: 14px;
          min-width: 0;
        }
        .pc-breakdown > div {
          display: flex;
          flex-direction: column;
          gap: 3px;
        }
        .pc-breakdown span {
          display: flex;
          align-items: center;
          gap: 8px;
          color: rgba(255, 255, 255, 0.88);
          font-size: 12px;
        }
        .pc-breakdown strong {
          font-size: 16px;
          overflow-wrap: anywhere;
        }
        .pc-dot {
          width: 9px;
          height: 9px;
          border-radius: 50%;
        }
        .pc-dot-a {
          background: rgba(255, 255, 255, 0.5);
        }
        .pc-dot-b {
          background: #fff;
        }
        .pc-stats {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
          margin: 18px 0;
        }
        .pc-stats > div {
          padding: 11px 12px;
          border-radius: 12px;
          background: rgba(255, 255, 255, 0.14);
        }
        .pc-stats dt {
          color: rgba(255, 255, 255, 0.82);
          font-size: 11px;
        }
        .pc-stats dd {
          margin: 4px 0 0;
          font-size: 14px;
          font-weight: 750;
          overflow-wrap: anywhere;
        }
        .pc-actions {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        }
        .pc-actions button {
          padding: 11px 12px;
          border: 0;
          border-radius: 10px;
          background: #fff;
          color: var(--pc-brand-d);
          font-size: 13px;
          font-weight: 750;
          cursor: pointer;
          transition: transform 0.1s, box-shadow 0.15s;
        }
        .pc-actions button:hover {
          transform: translateY(-1px);
          box-shadow: 0 6px 14px rgba(0, 0, 0, 0.15);
        }
        .pc-status {
          min-height: 18px;
          margin: 10px 0 0;
          font-size: 12px;
          text-align: center;
          color: rgba(255, 255, 255, 0.95);
        }

        /* Chart */
        .pc-chart {
          display: block;
          width: 100%;
          height: auto;
        }
        .pc-readout {
          display: flex;
          flex-wrap: wrap;
          gap: 6px 16px;
          margin-bottom: 10px;
          padding: 10px 12px;
          border-radius: 10px;
          background: var(--pc-soft);
          font-size: 12.5px;
          color: #4a5568;
        }
        .pc-readout strong {
          color: var(--pc-brand-d);
        }
        .pc-legend {
          display: flex;
          flex-wrap: wrap;
          gap: 8px 18px;
          margin-top: 10px;
          color: var(--pc-mute);
          font-size: 12px;
        }
        .pc-sw {
          display: inline-block;
          width: 10px;
          height: 10px;
          margin-right: 6px;
          border-radius: 3px;
        }
        .pc-sw-a {
          background: #ffbf9f;
        }
        .pc-sw-b {
          background: #ff5a1f;
        }
        .pc-sw-line {
          height: 0;
          border-top: 2px dashed #1b2230;
          border-radius: 0;
          vertical-align: middle;
        }

        /* Table */
        .pc-table-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 14px;
        }
        .pc-table-head h3 {
          margin: 0;
        }
        .pc-link {
          padding: 0;
          border: 0;
          background: none;
          color: var(--pc-brand-d);
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
        }
        .pc-link:hover {
          text-decoration: underline;
        }
        .pc-table-scroll {
          overflow-x: auto;
        }
        .pc-table {
          width: 100%;
          min-width: 560px;
          border-collapse: collapse;
          font-size: 13px;
        }
        .pc-table th {
          padding: 10px 12px;
          border-bottom: 2px solid #f3d5c6;
          background: var(--pc-soft);
          color: #7a4a35;
          font-size: 12px;
          font-weight: 750;
          text-align: right;
          white-space: nowrap;
        }
        .pc-table td {
          padding: 10px 12px;
          border-bottom: 1px solid var(--pc-line);
          text-align: right;
          white-space: nowrap;
        }
        .pc-table th:first-child,
        .pc-table td:first-child {
          text-align: left;
          font-weight: 700;
        }
        .pc-table tbody tr:hover td {
          background: #fffaf7;
        }
        .pc-table tbody tr:last-child td {
          font-weight: 750;
          color: var(--pc-brand-d);
        }

        .pc-disclaimer {
          margin-top: 4px;
          padding: 15px 17px;
          border: 1px solid #e9edf2;
          border-radius: 12px;
          background: #f8fafc;
          color: #697487;
          font-size: 12px;
          line-height: 1.7;
        }
        .pc-disclaimer strong {
          color: #394457;
        }

        @media (max-width: 900px) {
          .pc-layout {
            grid-template-columns: 1fr;
          }
          .pc-result {
            position: static;
            order: -1;
          }
        }
        @media (max-width: 600px) {
          .pc-card {
            padding: 18px;
          }
          .pc-tabs {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
          .pc-header-icon {
            flex-basis: 44px;
            width: 44px;
            height: 44px;
            font-size: 23px;
          }
          .pc-num {
            width: 118px;
            flex-basis: 118px;
          }
          .pc-adv-toggle small {
            display: none;
          }
          .pc-donut-wrap {
            flex-direction: column;
            align-items: flex-start;
          }
        }

        @media print {
          .pc-noprint {
            display: none !important;
          }
          .pc-layout {
            grid-template-columns: 1fr;
          }
          .pc-result {
            position: static;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
            box-shadow: none;
          }
          .pc-card {
            box-shadow: none;
            break-inside: avoid;
          }
        }
      `}</style>
    </section>
  );
}