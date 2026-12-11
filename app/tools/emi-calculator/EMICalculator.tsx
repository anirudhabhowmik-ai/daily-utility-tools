"use client";

import { useMemo, useState } from "react";
import ToolShell from "../ToolShell";

const MAX_LOAN = 100000000000;

/* ------------------------------- formatters ------------------------------- */

const formatINR = (value: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(Number.isFinite(value) ? value : 0);

const formatNumber = (value: number) =>
  new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(
    Number.isFinite(value) ? value : 0
  );

const shortINR = (value: number) => {
  if (!Number.isFinite(value) || value <= 0) return "₹0";
  if (value >= 1e7) return `₹${formatNumber(value / 1e7)} Cr`;
  if (value >= 1e5) return `₹${formatNumber(value / 1e5)} L`;
  if (value >= 1e3) return `₹${formatNumber(value / 1e3)} K`;
  return `₹${formatNumber(value)}`;
};

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const rangeFill = (pct: number) => ({
  background: `linear-gradient(to right, #ff5a1f 0%, #e64a14 ${pct}%, var(--emi-track) ${pct}%, var(--emi-track) 100%)`,
});

/* --------------------------------- math ---------------------------------- */

const computeEmi = (
  principal: number,
  monthlyRate: number,
  months: number
) => {
  if (monthlyRate === 0) return principal / months;
  const factor = Math.pow(1 + monthlyRate, months);
  return (principal * monthlyRate * factor) / (factor - 1);
};

type ScheduleRow = {
  month: number;
  year: number;
  opening: number;
  emi: number;
  interest: number;
  principal: number;
  extra: number;
  payment: number;
  closing: number;
};

type YearRow = {
  year: number;
  principal: number;
  interest: number;
  total: number;
  closing: number;
};

const simulate = (
  principal: number,
  monthlyRate: number,
  emi: number,
  extraMonthly: number,
  oneTimeAmount: number,
  oneTimeMonth: number
) => {
  const rows: ScheduleRow[] = [];
  let balance = principal;
  let totalInterest = 0;
  let totalPayment = 0;
  let month = 0;
  const hardLimit = 1200;

  while (balance > 0.5 && month < hardLimit) {
    month += 1;

    const opening = balance;
    const interest = opening * monthlyRate;

    let scheduledPrincipal = emi - interest;
    if (!Number.isFinite(scheduledPrincipal) || scheduledPrincipal < 0) {
      scheduledPrincipal = 0;
    }

    let extra = extraMonthly;
    if (month === oneTimeMonth) extra += oneTimeAmount;
    if (!Number.isFinite(extra) || extra < 0) extra = 0;

    let totalPrincipal = scheduledPrincipal + extra;
    if (totalPrincipal > opening) {
      totalPrincipal = opening;
      extra = Math.max(0, totalPrincipal - scheduledPrincipal);
      scheduledPrincipal = totalPrincipal - extra;
    }

    const closing = opening - totalPrincipal;
    const payment = interest + totalPrincipal;

    totalInterest += interest;
    totalPayment += payment;

    rows.push({
      month,
      year: Math.ceil(month / 12),
      opening,
      emi,
      interest,
      principal: scheduledPrincipal,
      extra,
      payment,
      closing,
    });

    balance = closing;
  }

  return { rows, totalInterest, totalPayment };
};

/* ------------------------------- component -------------------------------- */

export default function EMICalculator() {
  const [loanAmount, setLoanAmount] = useState("2500000");
  const [interestRate, setInterestRate] = useState("8.75");
  const [tenure, setTenure] = useState("20");
  const [tenureUnit, setTenureUnit] = useState<"years" | "months">("years");

  const [extraMonthly, setExtraMonthly] = useState("");
  const [oneTimeAmount, setOneTimeAmount] = useState("");
  const [oneTimeMonth, setOneTimeMonth] = useState("12");
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [scheduleView, setScheduleView] = useState<"yearly" | "monthly">(
    "yearly"
  );
  const [selectedYear, setSelectedYear] = useState(1);
  const [copied, setCopied] = useState(false);

  const reset = () => {
    setLoanAmount("2500000");
    setInterestRate("8.75");
    setTenure("20");
    setTenureUnit("years");
    setExtraMonthly("");
    setOneTimeAmount("");
    setOneTimeMonth("12");
    setShowAdvanced(false);
    setScheduleView("yearly");
    setSelectedYear(1);
    setCopied(false);
  };

  /* -------------------------------- results -------------------------------- */

  const calc = useMemo(() => {
    const principal = Number(loanAmount);
    const annualRate = Number(interestRate);
    const tenureValue = Number(tenure);

    if (
      !Number.isFinite(principal) ||
      principal <= 0 ||
      principal > MAX_LOAN ||
      !Number.isFinite(annualRate) ||
      annualRate < 0 ||
      annualRate > 100 ||
      !Number.isFinite(tenureValue) ||
      tenureValue <= 0
    ) {
      return null;
    }

    const months =
      tenureUnit === "years"
        ? Math.round(tenureValue * 12)
        : Math.round(tenureValue);

    if (months < 1 || months > 600) return null;

    const extra = extraMonthly.trim() === "" ? 0 : Number(extraMonthly);
    const oneTime = oneTimeAmount.trim() === "" ? 0 : Number(oneTimeAmount);
    const oneTimeMonthNum =
      oneTimeMonth.trim() === "" ? 0 : Math.round(Number(oneTimeMonth));

    if (!Number.isFinite(extra) || extra < 0) return null;
    if (!Number.isFinite(oneTime) || oneTime < 0) return null;
    if (oneTime > 0 && (!Number.isFinite(oneTimeMonthNum) || oneTimeMonthNum < 1)) {
      return null;
    }

    const monthlyRate = annualRate / 12 / 100;
    const emi = computeEmi(principal, monthlyRate, months);

    if (!Number.isFinite(emi) || emi <= 0) return null;

    const base = simulate(principal, monthlyRate, emi, 0, 0, 0);
    const hasExtras = extra > 0 || oneTime > 0;
    const active = hasExtras
      ? simulate(principal, monthlyRate, emi, extra, oneTime, oneTimeMonthNum || 1)
      : base;

    const rows = active.rows;
    const actualMonths = rows.length;

    const yearly: YearRow[] = [];
    rows.forEach((row) => {
      let entry = yearly[yearly.length - 1];
      if (!entry || entry.year !== row.year) {
        entry = {
          year: row.year,
          principal: 0,
          interest: 0,
          total: 0,
          closing: 0,
        };
        yearly.push(entry);
      }
      entry.principal += row.principal + row.extra;
      entry.interest += row.interest;
      entry.total += row.payment;
      entry.closing = row.closing;
    });

    const payoffDate = new Date();
    payoffDate.setDate(1);
    payoffDate.setMonth(payoffDate.getMonth() + actualMonths);

    const totalInterest = active.totalInterest;
    const totalPayment = active.totalPayment;

    return {
      principal,
      annualRate,
      emi,
      months,
      rows,
      yearly,
      actualMonths,
      totalInterest,
      totalPayment,
      interestPct: totalPayment > 0 ? (totalInterest / totalPayment) * 100 : 0,
      principalPct: totalPayment > 0 ? (principal / totalPayment) * 100 : 0,
      interestSaved: Math.max(0, base.totalInterest - totalInterest),
      monthsSaved: Math.max(0, base.rows.length - actualMonths),
      payoffDate,
      hasExtras,
    };
  }, [
    loanAmount,
    interestRate,
    tenure,
    tenureUnit,
    extraMonthly,
    oneTimeAmount,
    oneTimeMonth,
  ]);

  /* --------------------------------- chart --------------------------------- */

  const chart = useMemo(() => {
    if (!calc) return null;

    const W = 600;
    const H = 220;
    const PAD = 8;
    const total = calc.rows.length;
    const steps = Math.min(total, 120);
    const maxBal = calc.principal || 1;

    const points: { x: number; y: number }[] = [];

    const push = (monthIndex: number, balance: number) => {
      const x = (monthIndex / Math.max(total, 1)) * W;
      const y = H - PAD - (clamp(balance, 0, maxBal) / maxBal) * (H - PAD * 2);
      points.push({ x, y });
    };

    push(0, calc.principal);

    for (let i = 1; i <= steps; i += 1) {
      const idx = Math.round((i * total) / steps);
      const row = calc.rows[Math.min(idx, total) - 1];
      if (!row) continue;
      push(idx, row.closing);
    }

    const linePath = points
      .map(
        (p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(2)} ${p.y.toFixed(2)}`
      )
      .join(" ");

    const areaPath = `${linePath} L${W} ${H} L0 ${H} Z`;

    return { linePath, areaPath, W, H };
  }, [calc]);

  /* -------------------------------- helpers -------------------------------- */

  const loanNum = Number(loanAmount);
  const loanSlider = Number.isFinite(loanNum)
    ? clamp(loanNum, 50000, 50000000)
    : 50000;
  const loanPct = ((loanSlider - 50000) / (50000000 - 50000)) * 100;

  const rateNum = Number(interestRate);
  const rateSlider = Number.isFinite(rateNum) ? clamp(rateNum, 0, 25) : 0;
  const ratePct = (rateSlider / 25) * 100;

  const tenureMax = tenureUnit === "years" ? 30 : 360;
  const tenureMin = tenureUnit === "years" ? 1 : 6;
  const tenureNum = Number(tenure);
  const tenureSlider = Number.isFinite(tenureNum)
    ? clamp(tenureNum, tenureMin, tenureMax)
    : tenureMin;
  const tenurePct = ((tenureSlider - tenureMin) / (tenureMax - tenureMin)) * 100;

  const changeUnit = (unit: "years" | "months") => {
    if (unit === tenureUnit) return;
    const value = Number(tenure);
    if (Number.isFinite(value) && value > 0) {
      setTenure(
        unit === "months"
          ? String(Math.round(value * 12))
          : String(Math.max(0.5, Math.round((value / 12) * 2) / 2))
      );
    }
    setTenureUnit(unit);
  };

  const payoffLabel = calc
    ? calc.payoffDate.toLocaleDateString("en-IN", {
        month: "short",
        year: "numeric",
      })
    : "—";

  const yearOptions = calc ? calc.yearly.map((y) => y.year) : [];
  const safeYear = yearOptions.includes(selectedYear)
    ? selectedYear
    : yearOptions[0] ?? 1;

  const monthlyRows = calc
    ? calc.rows.filter((row) => row.year === safeYear)
    : [];

  const donutR = 56;
  const donutC = 2 * Math.PI * donutR;
  const principalArc = calc ? (calc.principalPct / 100) * donutC : 0;
  const interestArc = calc ? (calc.interestPct / 100) * donutC : 0;

  const copySummary = async () => {
    if (!calc) return;
    const text = [
      `Monthly EMI: ${formatINR(calc.emi)}`,
      `Loan Amount: ${formatINR(calc.principal)}`,
      `Interest Rate: ${formatNumber(calc.annualRate)}% p.a.`,
      `Tenure: ${calc.actualMonths} months`,
      `Total Interest: ${formatINR(calc.totalInterest)}`,
      `Total Repayment: ${formatINR(calc.totalPayment)}`,
      `Loan ends: ${payoffLabel}`,
    ].join("\n");

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const exportCsv = () => {
    if (!calc) return;

    const header = [
      "Month",
      "Year",
      "Opening Balance",
      "EMI",
      "Interest",
      "Principal",
      "Extra Payment",
      "Total Payment",
      "Closing Balance",
    ];

    const lines = calc.rows.map((row) =>
      [
        row.month,
        row.year,
        row.opening.toFixed(2),
        row.emi.toFixed(2),
        row.interest.toFixed(2),
        row.principal.toFixed(2),
        row.extra.toFixed(2),
        row.payment.toFixed(2),
        row.closing.toFixed(2),
      ].join(",")
    );

    const csv = [header.join(","), ...lines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "emi-amortisation-schedule.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  /* ---------------------------------- view ---------------------------------- */

  return (
    <ToolShell title="EMI Calculator" onReset={reset} wide>
      <div className="emi">
        <header className="emi-head">
          <span className="emi-badge">Loan Tool</span>
          <h2>Calculate Your Monthly Loan EMI</h2>
          <p>
            Estimate your monthly instalment, total interest and full
            amortisation schedule — then see how extra payments can shorten your
            loan and cut interest.
          </p>
        </header>

        <div className="emi-grid">
          {/* ------------------------------- inputs ------------------------------- */}
          <section className="emi-card">
            <div className="emi-field">
              <div className="emi-field-top">
                <label htmlFor="emi-amount">Loan Amount</label>
                <span className="emi-hint">{shortINR(loanNum || 0)}</span>
              </div>
              <div className="emi-input-wrap">
                <span className="emi-prefix">₹</span>
                <input
                  id="emi-amount"
                  className="emi-input"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={MAX_LOAN}
                  step={1000}
                  value={loanAmount}
                  onChange={(event) => setLoanAmount(event.target.value)}
                  placeholder="Enter loan amount"
                />
              </div>
              <input
                type="range"
                className="emi-range"
                aria-label="Loan amount slider"
                min={50000}
                max={50000000}
                step={50000}
                value={loanSlider}
                style={rangeFill(loanPct)}
                onChange={(event) => setLoanAmount(event.target.value)}
              />
              <div className="emi-scale">
                <span>₹50 K</span>
                <span>₹5 Cr</span>
              </div>
            </div>

            <div className="emi-field">
              <div className="emi-field-top">
                <label htmlFor="emi-rate">Annual Interest Rate</label>
                <span className="emi-hint">{formatNumber(rateNum || 0)}%</span>
              </div>
              <div className="emi-input-wrap">
                <input
                  id="emi-rate"
                  className="emi-input"
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={100}
                  step={0.01}
                  value={interestRate}
                  onChange={(event) => setInterestRate(event.target.value)}
                  placeholder="For example, 8.75"
                />
                <span className="emi-prefix">%</span>
              </div>
              <input
                type="range"
                className="emi-range"
                aria-label="Interest rate slider"
                min={0}
                max={25}
                step={0.05}
                value={rateSlider}
                style={rangeFill(ratePct)}
                onChange={(event) => setInterestRate(event.target.value)}
              />
              <div className="emi-scale">
                <span>0%</span>
                <span>25%</span>
              </div>
            </div>

            <div className="emi-field">
              <div className="emi-field-top">
                <label htmlFor="emi-tenure">Loan Tenure</label>
                <div className="emi-segment" role="group" aria-label="Tenure unit">
                  <button
                    type="button"
                    className={tenureUnit === "years" ? "is-active" : ""}
                    aria-pressed={tenureUnit === "years"}
                    onClick={() => changeUnit("years")}
                  >
                    Years
                  </button>
                  <button
                    type="button"
                    className={tenureUnit === "months" ? "is-active" : ""}
                    aria-pressed={tenureUnit === "months"}
                    onClick={() => changeUnit("months")}
                  >
                    Months
                  </button>
                </div>
              </div>
              <div className="emi-input-wrap">
                <input
                  id="emi-tenure"
                  className="emi-input"
                  type="number"
                  inputMode="decimal"
                  min={tenureUnit === "years" ? 0.5 : 1}
                  max={tenureUnit === "years" ? 50 : 600}
                  step={tenureUnit === "years" ? 0.5 : 1}
                  value={tenure}
                  onChange={(event) => setTenure(event.target.value)}
                  placeholder="Enter tenure"
                />
                <span className="emi-prefix">
                  {tenureUnit === "years" ? "yrs" : "mo"}
                </span>
              </div>
              <input
                type="range"
                className="emi-range"
                aria-label="Loan tenure slider"
                min={tenureMin}
                max={tenureMax}
                step={1}
                value={tenureSlider}
                style={rangeFill(tenurePct)}
                onChange={(event) => setTenure(event.target.value)}
              />
              <div className="emi-scale">
                <span>
                  {tenureMin} {tenureUnit === "years" ? "yr" : "mo"}
                </span>
                <span>
                  {tenureMax} {tenureUnit === "years" ? "yr" : "mo"}
                </span>
              </div>
            </div>

            <div className="emi-example">
              <strong>Tip:</strong> A ₹25 lakh loan at 8.75% for 20 years has an
              EMI of about ₹22,093. Increasing your tenure lowers the EMI but
              increases total interest.
            </div>
          </section>

          {/* ------------------------------- results ------------------------------ */}
          <section className="emi-card emi-results" aria-live="polite">
            <div className="emi-hero">
              <div className="emi-hero-top">
                <span className="emi-hero-label">Monthly EMI</span>
                <button
                  type="button"
                  className="emi-copy"
                  onClick={copySummary}
                  disabled={!calc}
                >
                  {copied ? "Copied ✓" : "Copy summary"}
                </button>
              </div>
              <strong>{calc ? formatINR(calc.emi) : "—"}</strong>
              <small>
                {calc
                  ? `${calc.actualMonths} ${
                      calc.actualMonths === 1 ? "month" : "months"
                    } · ${formatNumber(calc.annualRate)}% p.a.`
                  : "Enter valid loan details to see your EMI"}
              </small>
            </div>

            {calc && (
              <>
                <div className="emi-donut-row">
                  <div className="emi-donut">
                    <svg
                      viewBox="0 0 140 140"
                      role="img"
                      aria-label={`Principal ${formatNumber(
                        calc.principalPct
                      )} percent, interest ${formatNumber(
                        calc.interestPct
                      )} percent`}
                    >
                      <circle cx="70" cy="70" r={donutR} className="donut-track" />
                      <circle
                        cx="70"
                        cy="70"
                        r={donutR}
                        className="donut-principal"
                        strokeDasharray={`${principalArc} ${donutC}`}
                        transform="rotate(-90 70 70)"
                      />
                      <circle
                        cx="70"
                        cy="70"
                        r={donutR}
                        className="donut-interest"
                        strokeDasharray={`${interestArc} ${donutC}`}
                        strokeDashoffset={-principalArc}
                        transform="rotate(-90 70 70)"
                      />
                    </svg>
                    <div className="emi-donut-center">
                      <strong>{formatNumber(calc.interestPct)}%</strong>
                      <span>Interest</span>
                    </div>
                  </div>

                  <ul className="emi-legend">
                    <li>
                      <i className="emi-dot p" />
                      <div>
                        <span>Principal</span>
                        <strong>{formatINR(calc.principal)}</strong>
                      </div>
                    </li>
                    <li>
                      <i className="emi-dot i" />
                      <div>
                        <span>Interest</span>
                        <strong>{formatINR(calc.totalInterest)}</strong>
                      </div>
                    </li>
                    <li>
                      <i className="emi-dot t" />
                      <div>
                        <span>Total Payable</span>
                        <strong>{formatINR(calc.totalPayment)}</strong>
                      </div>
                    </li>
                  </ul>
                </div>

                <div className="emi-summary">
                  <div className="emi-summary-item">
                    <span>Total Repayment</span>
                    <strong>{formatINR(calc.totalPayment)}</strong>
                  </div>
                  <div className="emi-summary-item">
                    <span>Total Interest</span>
                    <strong>{formatINR(calc.totalInterest)}</strong>
                  </div>
                  <div className="emi-summary-item">
                    <span>Interest Share</span>
                    <strong>{formatNumber(calc.interestPct)}%</strong>
                  </div>
                  <div className="emi-summary-item">
                    <span>Loan Ends</span>
                    <strong>{payoffLabel}</strong>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>

        {/* ----------------------------- advanced ------------------------------ */}
        <section className="emi-card">
          <button
            type="button"
            className="emi-adv-toggle"
            onClick={() => setShowAdvanced((value) => !value)}
            aria-expanded={showAdvanced}
          >
            <span className="emi-adv-title">
              <strong>Prepayment &amp; Extra Payments</strong>
              <small>
                Optional — see how paying a little extra reduces interest and
                tenure
              </small>
            </span>
            <span className={`emi-chevron ${showAdvanced ? "open" : ""}`}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
                <path
                  d="M6 9l6 6 6-6"
                  stroke="currentColor"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
          </button>

          {showAdvanced && (
            <div className="emi-adv-body">
              <div className="emi-field">
                <label htmlFor="emi-extra">Extra Monthly Payment (₹)</label>
                <div className="emi-input-wrap">
                  <span className="emi-prefix">₹</span>
                  <input
                    id="emi-extra"
                    className="emi-input"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={500}
                    value={extraMonthly}
                    onChange={(event) => setExtraMonthly(event.target.value)}
                    placeholder="0"
                  />
                </div>
              </div>

              <div className="emi-field">
                <label htmlFor="emi-onetime">One-time Prepayment (₹)</label>
                <div className="emi-input-wrap">
                  <span className="emi-prefix">₹</span>
                  <input
                    id="emi-onetime"
                    className="emi-input"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    step={10000}
                    value={oneTimeAmount}
                    onChange={(event) => setOneTimeAmount(event.target.value)}
                    placeholder="0"
                  />
                </div>
              </div>

              <div className="emi-field">
                <label htmlFor="emi-onetime-month">Prepayment In Month</label>
                <div className="emi-input-wrap">
                  <input
                    id="emi-onetime-month"
                    className="emi-input"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={600}
                    step={1}
                    value={oneTimeMonth}
                    onChange={(event) => setOneTimeMonth(event.target.value)}
                    placeholder="12"
                  />
                  <span className="emi-prefix">mo</span>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* ------------------------------- savings ----------------------------- */}
        {calc && calc.hasExtras && (
          <div className="emi-savings">
            <div className="emi-savings-icon">✦</div>
            <div>
              <strong>
                {calc.interestSaved > 0
                  ? `You save ${formatINR(calc.interestSaved)} in interest`
                  : "Extra payments applied"}
              </strong>
              <p>
                {calc.monthsSaved > 0
                  ? `Your loan closes ${calc.monthsSaved} ${
                      calc.monthsSaved === 1 ? "month" : "months"
                    } earlier. Total repayment drops to ${formatINR(
                      calc.totalPayment
                    )}.`
                  : `Total repayment is ${formatINR(calc.totalPayment)}.`}
              </p>
            </div>
          </div>
        )}

        {/* -------------------------------- chart ------------------------------ */}
        {calc && chart && (
          <section className="emi-card">
            <div className="emi-card-head">
              <div>
                <h3>Outstanding Balance</h3>
                <p>How your loan balance falls over the repayment period.</p>
              </div>
              <div className="emi-chart-legend">
                <span>
                  <i className="emi-dot p" />
                  {shortINR(calc.principal)} → ₹0
                </span>
              </div>
            </div>

            <div className="emi-chart-wrap">
              <svg
                viewBox={`0 0 ${chart.W} ${chart.H}`}
                preserveAspectRatio="none"
                className="emi-chart"
                role="img"
                aria-label="Loan outstanding balance over time"
              >
                <defs>
                  <linearGradient id="emiBalanceFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ff5a1f" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="#ff5a1f" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                <path d={chart.areaPath} fill="url(#emiBalanceFill)" />
                <path
                  d={chart.linePath}
                  fill="none"
                  stroke="#ff5a1f"
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              <div className="emi-chart-axis">
                <span>Today</span>
                <span>{payoffLabel}</span>
              </div>
            </div>
          </section>
        )}

        {/* ------------------------------- schedule ---------------------------- */}
        {calc && (
          <section className="emi-card">
            <div className="emi-card-head">
              <div>
                <h3>Amortisation Schedule</h3>
                <p>Year-wise and month-wise breakdown of every payment.</p>
              </div>

              <div className="emi-schedule-actions">
                <div className="emi-segment" role="group" aria-label="Schedule view">
                  <button
                    type="button"
                    className={scheduleView === "yearly" ? "is-active" : ""}
                    aria-pressed={scheduleView === "yearly"}
                    onClick={() => setScheduleView("yearly")}
                  >
                    Yearly
                  </button>
                  <button
                    type="button"
                    className={scheduleView === "monthly" ? "is-active" : ""}
                    aria-pressed={scheduleView === "monthly"}
                    onClick={() => setScheduleView("monthly")}
                  >
                    Monthly
                  </button>
                </div>

                <button type="button" className="emi-btn-ghost" onClick={exportCsv}>
                  Export CSV
                </button>
              </div>
            </div>

            {scheduleView === "monthly" && (
              <div className="emi-year-select">
                <label htmlFor="emi-year">Year</label>
                <select
                  id="emi-year"
                  value={safeYear}
                  onChange={(event) => setSelectedYear(Number(event.target.value))}
                >
                  {calc.yearly.map((year) => (
                    <option key={year.year} value={year.year}>
                      Year {year.year} · months {(year.year - 1) * 12 + 1}–
                      {Math.min(year.year * 12, calc.actualMonths)}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="emi-table-wrap">
              {scheduleView === "yearly" ? (
                <table>
                  <thead>
                    <tr>
                      <th>Year</th>
                      <th>Principal Paid</th>
                      <th>Interest Paid</th>
                      <th>Total Paid</th>
                      <th>Closing Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {calc.yearly.map((year) => (
                      <tr key={year.year}>
                        <td>Year {year.year}</td>
                        <td>{formatINR(year.principal)}</td>
                        <td>{formatINR(year.interest)}</td>
                        <td>{formatINR(year.total)}</td>
                        <td>{formatINR(year.closing)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table>
                  <thead>
                    <tr>
                      <th>Month</th>
                      <th>Opening Balance</th>
                      <th>EMI</th>
                      <th>Interest</th>
                      <th>Principal</th>
                      {calc.hasExtras && <th>Extra</th>}
                      <th>Closing Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {monthlyRows.map((row) => (
                      <tr key={row.month}>
                        <td>{row.month}</td>
                        <td>{formatINR(row.opening)}</td>
                        <td>{formatINR(row.emi)}</td>
                        <td>{formatINR(row.interest)}</td>
                        <td>{formatINR(row.principal)}</td>
                        {calc.hasExtras && <td>{formatINR(row.extra)}</td>}
                        <td>{formatINR(row.closing)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </section>
        )}

        {!calc && (
          <p className="emi-error" role="alert">
            Please enter a valid loan amount (up to ₹100 arab), an interest rate
            between 0% and 100%, and a tenure between 1 and 600 months.
          </p>
        )}

        <div className="emi-note">
          <strong>Calculation note:</strong> This calculator uses the standard
          monthly reducing-balance EMI formula with optional prepayments. Actual
          instalments may differ because of lender-specific terms, processing
          fees, floating rate changes, payment dates and rounding conventions.
        </div>
      </div>

      <style jsx>{`
        .emi {
          --emi-primary: #ff5a1f;
          --emi-primary-dark: #e64a14;
          --emi-primary-soft: rgba(255, 90, 31, 0.1);
          --emi-primary-ring: rgba(255, 90, 31, 0.22);
          --emi-text: var(--foreground, #17191c);
          --emi-muted: var(--muted-foreground, #6b7280);
          --emi-border: var(--border, #e7e9ec);
          --emi-track: var(--muted, #f2f3f5);
          --emi-surface: var(--background, #ffffff);

          display: flex;
          flex-direction: column;
          gap: 22px;
          color: var(--emi-text);
        }

        /* ------------------------------- header ------------------------------- */
        .emi-head h2 {
          margin: 12px 0 6px;
          font-size: clamp(20px, 2.6vw, 26px);
          font-weight: 800;
          letter-spacing: -0.02em;
        }

        .emi-head p {
          margin: 0;
          max-width: 68ch;
          font-size: 14px;
          line-height: 1.65;
          color: var(--emi-muted);
        }

        .emi-badge {
          display: inline-flex;
          align-items: center;
          padding: 5px 12px;
          border-radius: 999px;
          background: var(--emi-primary-soft);
          color: var(--emi-primary-dark);
          font-size: 11px;
          font-weight: 750;
          letter-spacing: 0.08em;
          text-transform: uppercase;
        }

        /* -------------------------------- layout ------------------------------ */
        .emi-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
          gap: 20px;
          align-items: stretch;
        }

        .emi-card {
          min-width: 0;
          padding: 22px;
          border: 1px solid var(--emi-border);
          border-radius: 18px;
          background: var(--emi-surface);
        }

        .emi-grid > .emi-card {
          display: flex;
          flex-direction: column;
          gap: 22px;
        }

        /* -------------------------------- fields ------------------------------ */
        .emi-field {
          display: flex;
          flex-direction: column;
          gap: 10px;
          min-width: 0;
        }

        .emi-field-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
        }

        .emi-field label {
          font-size: 13px;
          font-weight: 700;
          letter-spacing: -0.01em;
        }

        .emi-hint {
          padding: 3px 10px;
          border-radius: 999px;
          background: var(--emi-primary-soft);
          color: var(--emi-primary-dark);
          font-size: 12px;
          font-weight: 750;
          white-space: nowrap;
        }

        .emi-input-wrap {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 0 14px;
          border: 1.5px solid var(--emi-border);
          border-radius: 12px;
          background: var(--emi-surface);
          transition: border-color 0.18s ease, box-shadow 0.18s ease;
        }

        .emi-input-wrap:focus-within {
          border-color: var(--emi-primary);
          box-shadow: 0 0 0 4px var(--emi-primary-ring);
        }

        .emi-prefix {
          flex: 0 0 auto;
          font-size: 14px;
          font-weight: 750;
          color: var(--emi-muted);
        }

        .emi-input {
          flex: 1 1 auto;
          min-width: 0;
          width: 100%;
          padding: 12px 0;
          border: 0;
          outline: 0;
          background: transparent;
          color: inherit;
          font: inherit;
          font-size: 16px;
          font-weight: 750;
          letter-spacing: -0.01em;
          -moz-appearance: textfield;
          appearance: textfield;
        }

        .emi-input::-webkit-outer-spin-button,
        .emi-input::-webkit-inner-spin-button {
          -webkit-appearance: none;
          margin: 0;
        }

        /* -------------------------------- sliders ----------------------------- */
        .emi-range {
          -webkit-appearance: none;
          appearance: none;
          width: 100%;
          height: 6px;
          border-radius: 999px;
          outline: none;
          cursor: pointer;
        }

        .emi-range::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 19px;
          height: 19px;
          border-radius: 50%;
          background: #ffffff;
          border: 3px solid var(--emi-primary);
          box-shadow: 0 2px 10px rgba(255, 90, 31, 0.4);
          transition: transform 0.15s ease;
        }

        .emi-range::-webkit-slider-thumb:hover {
          transform: scale(1.12);
        }

        .emi-range::-moz-range-thumb {
          width: 19px;
          height: 19px;
          border-radius: 50%;
          background: #ffffff;
          border: 3px solid var(--emi-primary);
          box-shadow: 0 2px 10px rgba(255, 90, 31, 0.4);
        }

        .emi-range:focus-visible {
          box-shadow: 0 0 0 4px var(--emi-primary-ring);
        }

        .emi-scale {
          display: flex;
          justify-content: space-between;
          font-size: 11px;
          font-weight: 650;
          color: var(--emi-muted);
        }

        /* ------------------------------- segments ----------------------------- */
        .emi-segment {
          display: inline-flex;
          gap: 4px;
          padding: 4px;
          border: 1px solid var(--emi-border);
          border-radius: 12px;
          background: var(--emi-track);
        }

        .emi-segment button {
          padding: 7px 14px;
          border: 0;
          border-radius: 9px;
          background: transparent;
          color: var(--emi-muted);
          font: inherit;
          font-size: 12px;
          font-weight: 750;
          cursor: pointer;
          transition: background 0.16s ease, color 0.16s ease,
            box-shadow 0.16s ease;
        }

        .emi-segment button:hover {
          color: var(--emi-primary-dark);
        }

        .emi-segment button.is-active {
          background: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
          color: #ffffff;
          box-shadow: 0 4px 12px rgba(255, 90, 31, 0.32);
        }

        /* -------------------------------- example ----------------------------- */
        .emi-example {
          padding: 12px 14px;
          border-radius: 12px;
          background: var(--emi-track);
          color: var(--emi-muted);
          font-size: 12.5px;
          line-height: 1.65;
        }

        .emi-example strong {
          color: var(--emi-text);
        }

        /* -------------------------------- results ----------------------------- */
        .emi-results {
          background:
            radial-gradient(
              120% 120% at 100% 0%,
              rgba(255, 90, 31, 0.09),
              transparent 55%
            ),
            var(--emi-surface);
        }

        .emi-hero {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }

        .emi-hero-top {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }

        .emi-hero-label {
          font-size: 11.5px;
          font-weight: 750;
          letter-spacing: 0.09em;
          text-transform: uppercase;
          color: var(--emi-muted);
        }

        .emi-hero strong {
          font-size: clamp(30px, 4.6vw, 42px);
          font-weight: 800;
          line-height: 1.1;
          letter-spacing: -0.03em;
          overflow-wrap: anywhere;
          background: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
          -webkit-background-clip: text;
          background-clip: text;
          color: transparent;
        }

        .emi-hero small {
          font-size: 12.5px;
          color: var(--emi-muted);
        }

        .emi-copy {
          flex: 0 0 auto;
          padding: 7px 12px;
          border: 1px solid var(--emi-border);
          border-radius: 9px;
          background: var(--emi-surface);
          color: var(--emi-muted);
          font: inherit;
          font-size: 12px;
          font-weight: 700;
          white-space: nowrap;
          cursor: pointer;
          transition: border-color 0.16s ease, color 0.16s ease,
            background 0.16s ease;
        }

        .emi-copy:hover:not(:disabled) {
          border-color: var(--emi-primary);
          color: var(--emi-primary-dark);
          background: var(--emi-primary-soft);
        }

        .emi-copy:disabled {
          opacity: 0.5;
          cursor: not-allowed;
        }

        /* --------------------------------- donut ------------------------------ */
        .emi-donut-row {
          display: flex;
          align-items: center;
          gap: 22px;
          flex-wrap: wrap;
        }

        .emi-donut {
          position: relative;
          flex: 0 0 auto;
          width: 132px;
          height: 132px;
        }

        .emi-donut svg {
          display: block;
          width: 100%;
          height: 100%;
        }

        .emi-donut :global(.donut-track) {
          fill: none;
          stroke: var(--emi-track);
          stroke-width: 16;
        }

        .emi-donut :global(.donut-principal) {
          fill: none;
          stroke: #ff5a1f;
          stroke-width: 16;
        }

        .emi-donut :global(.donut-interest) {
          fill: none;
          stroke: #fbbf24;
          stroke-width: 16;
        }

        .emi-donut-center {
          position: absolute;
          inset: 0;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 1px;
        }

        .emi-donut-center strong {
          font-size: 19px;
          font-weight: 800;
          letter-spacing: -0.02em;
        }

        .emi-donut-center span {
          font-size: 9.5px;
          font-weight: 750;
          letter-spacing: 0.09em;
          text-transform: uppercase;
          color: var(--emi-muted);
        }

        .emi-legend {
          flex: 1 1 150px;
          min-width: 0;
          display: flex;
          flex-direction: column;
          gap: 13px;
          margin: 0;
          padding: 0;
          list-style: none;
        }

        .emi-legend li {
          display: flex;
          align-items: center;
          gap: 10px;
          min-width: 0;
        }

        .emi-legend div {
          display: flex;
          flex-direction: column;
          gap: 1px;
          min-width: 0;
        }

        .emi-legend span {
          font-size: 11.5px;
          font-weight: 600;
          color: var(--emi-muted);
        }

        .emi-legend strong {
          font-size: 14px;
          font-weight: 750;
          overflow-wrap: anywhere;
        }

        .emi-dot {
          flex: 0 0 auto;
          display: inline-block;
          width: 10px;
          height: 10px;
          border-radius: 3px;
        }

        .emi-dot.p {
          background: #ff5a1f;
        }

        .emi-dot.i {
          background: #fbbf24;
        }

        .emi-dot.t {
          background: linear-gradient(135deg, #ff5a1f, #fbbf24);
        }

        /* -------------------------------- summary ----------------------------- */
        .emi-summary {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
        }

        .emi-summary-item {
          display: flex;
          flex-direction: column;
          gap: 4px;
          min-width: 0;
          padding: 12px 14px;
          border: 1px solid var(--emi-border);
          border-radius: 12px;
          background: var(--emi-track);
        }

        .emi-summary-item span {
          font-size: 10.5px;
          font-weight: 750;
          letter-spacing: 0.06em;
          text-transform: uppercase;
          color: var(--emi-muted);
        }

        .emi-summary-item strong {
          font-size: 14px;
          font-weight: 750;
          overflow-wrap: anywhere;
        }

        /* ------------------------------- advanced ----------------------------- */
        .emi-adv-toggle {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 16px;
          width: 100%;
          padding: 0;
          border: 0;
          background: transparent;
          color: inherit;
          font: inherit;
          text-align: left;
          cursor: pointer;
        }

        .emi-adv-title {
          display: flex;
          flex-direction: column;
          gap: 3px;
          min-width: 0;
        }

        .emi-adv-title strong {
          font-size: 15px;
          font-weight: 750;
        }

        .emi-adv-title small {
          font-size: 12.5px;
          color: var(--emi-muted);
        }

        .emi-chevron {
          flex: 0 0 auto;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 30px;
          height: 30px;
          border-radius: 9px;
          background: var(--emi-primary-soft);
          color: var(--emi-primary-dark);
          transition: transform 0.2s ease;
        }

        .emi-chevron.open {
          transform: rotate(180deg);
        }

        .emi-adv-body {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 18px;
          margin-top: 20px;
          padding-top: 20px;
          border-top: 1px dashed var(--emi-border);
        }

        /* -------------------------------- savings ----------------------------- */
        .emi-savings {
          display: flex;
          align-items: flex-start;
          gap: 14px;
          padding: 16px 18px;
          border: 1px solid rgba(255, 90, 31, 0.28);
          border-radius: 16px;
          background: linear-gradient(
            135deg,
            rgba(255, 90, 31, 0.1),
            rgba(230, 74, 20, 0.03)
          );
        }

        .emi-savings-icon {
          flex: 0 0 auto;
          display: flex;
          align-items: center;
          justify-content: center;
          width: 36px;
          height: 36px;
          border-radius: 11px;
          background: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
          color: #ffffff;
          font-size: 16px;
          font-weight: 800;
        }

        .emi-savings strong {
          display: block;
          margin-bottom: 3px;
          font-size: 14.5px;
          font-weight: 750;
        }

        .emi-savings p {
          margin: 0;
          font-size: 13px;
          line-height: 1.6;
          color: var(--emi-muted);
        }

        /* --------------------------------- chart ------------------------------ */
        .emi-card-head {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 16px;
          flex-wrap: wrap;
        }

        .emi-card-head h3 {
          margin: 0 0 4px;
          font-size: 16.5px;
          font-weight: 750;
          letter-spacing: -0.01em;
        }

        .emi-card-head p {
          margin: 0;
          font-size: 12.5px;
          line-height: 1.55;
          color: var(--emi-muted);
        }

        .emi-chart-legend {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 12px;
          font-weight: 700;
          color: var(--emi-muted);
        }

        .emi-chart-legend span {
          display: inline-flex;
          align-items: center;
          gap: 7px;
        }

        .emi-chart-wrap {
          margin-top: 18px;
        }

        .emi-chart {
          display: block;
          width: 100%;
          height: 200px;
          overflow: visible;
        }

        .emi-chart-axis {
          display: flex;
          justify-content: space-between;
          margin-top: 8px;
          font-size: 11.5px;
          font-weight: 650;
          color: var(--emi-muted);
        }

        /* ------------------------------- schedule ----------------------------- */
        .emi-schedule-actions {
          display: flex;
          align-items: center;
          gap: 10px;
          flex-wrap: wrap;
        }

        .emi-btn-ghost {
          padding: 8px 14px;
          border: 1px solid var(--emi-border);
          border-radius: 10px;
          background: var(--emi-surface);
          color: var(--emi-text);
          font: inherit;
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
          transition: border-color 0.16s ease, color 0.16s ease,
            background 0.16s ease;
        }

        .emi-btn-ghost:hover {
          border-color: var(--emi-primary);
          color: var(--emi-primary-dark);
          background: var(--emi-primary-soft);
        }

        .emi-year-select {
          display: flex;
          align-items: center;
          gap: 10px;
          margin-top: 18px;
        }

        .emi-year-select label {
          font-size: 12px;
          font-weight: 750;
          color: var(--emi-muted);
        }

        .emi-year-select select {
          max-width: 100%;
          padding: 8px 12px;
          border: 1px solid var(--emi-border);
          border-radius: 10px;
          background: var(--emi-surface);
          color: inherit;
          font: inherit;
          font-size: 12.5px;
          font-weight: 650;
          cursor: pointer;
        }

        .emi-year-select select:focus-visible {
          outline: none;
          border-color: var(--emi-primary);
          box-shadow: 0 0 0 3px var(--emi-primary-ring);
        }

        .emi-table-wrap {
          width: 100%;
          margin-top: 18px;
          overflow-x: auto;
          border: 1px solid var(--emi-border);
          border-radius: 14px;
        }

        .emi-table-wrap table {
          width: 100%;
          min-width: 640px;
          border-collapse: collapse;
          font-size: 12.5px;
        }

        .emi-table-wrap th,
        .emi-table-wrap td {
          padding: 11px 14px;
          border-bottom: 1px solid var(--emi-border);
          text-align: right;
          white-space: nowrap;
        }

        .emi-table-wrap th {
          position: sticky;
          top: 0;
          background: var(--emi-track);
          color: var(--emi-muted);
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 0.06em;
          text-transform: uppercase;
        }

        .emi-table-wrap th:first-child,
        .emi-table-wrap td:first-child {
          text-align: left;
        }

        .emi-table-wrap tbody tr {
          transition: background 0.14s ease;
        }

        .emi-table-wrap tbody tr:hover td {
          background: var(--emi-primary-soft);
        }

        .emi-table-wrap tbody tr:last-child td {
          border-bottom: 0;
        }

        /* -------------------------------- messages ---------------------------- */
        .emi-error {
          margin: 0;
          padding: 12px 16px;
          border: 1px solid rgba(220, 38, 38, 0.28);
          border-radius: 12px;
          background: rgba(220, 38, 38, 0.07);
          color: #dc2626;
          font-size: 13px;
          font-weight: 650;
          line-height: 1.55;
        }

        .emi-note {
          padding: 14px 16px;
          border: 1px dashed var(--emi-border);
          border-radius: 14px;
          font-size: 12.5px;
          line-height: 1.7;
          color: var(--emi-muted);
        }

        .emi-note strong {
          color: var(--emi-text);
        }

        /* ------------------------------- responsive --------------------------- */
        @media (max-width: 900px) {
          .emi-grid {
            grid-template-columns: 1fr;
          }

          .emi-adv-body {
            grid-template-columns: 1fr 1fr;
          }
        }

        @media (max-width: 620px) {
          .emi-card {
            padding: 16px;
            border-radius: 14px;
          }

          .emi-grid > .emi-card {
            gap: 18px;
          }

          .emi-donut-row {
            gap: 16px;
          }

          .emi-donut {
            width: 112px;
            height: 112px;
          }

          .emi-adv-body {
            grid-template-columns: 1fr;
          }

          .emi-schedule-actions {
            width: 100%;
            justify-content: space-between;
          }

          .emi-chart {
            height: 160px;
          }
        }

        @media (max-width: 400px) {
          .emi-summary {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </ToolShell>
  );
}