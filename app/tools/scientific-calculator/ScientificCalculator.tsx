"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { evaluate } from "mathjs";
import ToolShell from "../ToolShell";

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
/* -------------------------------------------------------------------------- */

type AngleMode = "DEG" | "RAD";
type Tab = "scientific" | "percentage";
type Kind = "digit" | "op" | "postfix" | "func" | "close" | "special";
type Category = "Basics" | "Add / Remove" | "Business" | "Finance" | "Everyday" | "Advanced";

type HistoryItem = {
  id: string;
  kind: "calc" | "percent";
  label: string;
  result: string;
  expression?: string;
};

type Field = {
  key: string;
  label: string;
  type?: "number" | "text";
  placeholder?: string;
  suffix?: string;
  hint?: string;
  options?: { value: string; label: string }[];
};

type Output = {
  headline: string;
  value: string;
  rows: { label: string; value: string; hint?: string }[];
  formula: string;
  steps?: string[];
  interpretation?: string;
  tone?: "up" | "down" | "neutral";
  bar?: { percent: number; label: string; tone?: "up" | "down" | "neutral" };
};

type Formatter = (n: number) => string;
type MoneyFormatter = (n: number) => string;

type ComputeContext = {
  money: MoneyFormatter;
  currency: string;
  decimals: number;
};

type PercentMode = {
  id: string;
  category: Category;
  label: string;
  description: string;
  fields: Field[];
  pctKey?: string;
  compute: (
    n: Record<string, number>,
    raw: Record<string, string>,
    f: Formatter,
    ctx: ComputeContext
  ) => Output | string;
};

/* -------------------------------------------------------------------------- */
/*  Scientific calculator helpers                                             */
/* -------------------------------------------------------------------------- */

const BUTTONS = [
  ["(", ")", "%", "⌫", "AC"],
  ["sin", "cos", "tan", "log", "ln"],
  ["asin", "acos", "atan", "x²", "√"],
  ["1/x", "!", "abs", "π", "e"],
  ["7", "8", "9", "÷", "^"],
  ["4", "5", "6", "×", "Ans"],
  ["1", "2", "3", "−", "±"],
  ["0", ".", "00", "+", "="],
];

const FUNCTIONS = new Set([
  "sin", "cos", "tan", "asin", "acos", "atan", "log", "ln", "√", "abs", "1/x",
]);
const OPERATORS = new Set(["+", "−", "×", "÷", "^"]);
const UTILITY = new Set(["(", ")", "%", "!", "x²", "π", "e", "Ans", "±"]);

const OPERATOR_CHARS = "+−×÷^";
const ALLOWED_IDENTIFIERS = new Set([
  "sin", "cos", "tan", "asin", "acos", "atan",
  "log", "ln", "sqrt", "abs", "pi", "e", "ans",
]);

const BACKSPACE_RE =
  /(?:asin\(|acos\(|atan\(|sin\(|cos\(|tan\(|log\(|ln\(|sqrt\(|abs\(|ans|[\s\S])$/;
const TRAILING_INCOMPLETE_RE =
  /(?:asin\(|acos\(|atan\(|sin\(|cos\(|tan\(|log\(|ln\(|sqrt\(|abs\(|[+−×÷^/*(-])+$/;

const HISTORY_KEY = "pro_calculator_history_v1";
const PREFS_KEY = "pro_calculator_prefs_v2";
const MAX_HISTORY = 40;

function cleanNumber(v: number): number {
  if (!Number.isFinite(v)) return v;
  if (Math.abs(v) < 1e-12) return 0;
  return Number(v.toPrecision(14));
}

function formatResult(value: number): string {
  if (!Number.isFinite(value)) return "Error";
  if (value === 0) return "0";
  if (Math.abs(value) >= 1e12 || Math.abs(value) < 1e-9) {
    return value.toExponential(8).replace(/\.?0+e/, "e");
  }
  return Number(value.toPrecision(12)).toString();
}

function preprocess(raw: string): string {
  let s = raw
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/−/g, "-")
    .replace(/π/g, "pi")
    .replace(/\s+/g, "");

  const open = (s.match(/\(/g) || []).length;
  const close = (s.match(/\)/g) || []).length;
  if (open > close) s += ")".repeat(open - close);

  const addSub = s.match(/^(.+?)([+-])(\d+\.?\d*|\.\d+)%$/);
  if (addSub) {
    const [, left, sign, pct] = addSub;
    s = `(${left})${sign}(${left})*${pct}/100`;
  }

  for (let i = 0; i < 5 && s.includes("%"); i++) {
    s = s.replace(/(\d+\.?\d*|\.\d+|\([^()]*\))%/g, "($1/100)");
  }
  if (s.includes("%")) throw new Error("Bad percent");

  return s;
}

type EvalResult =
  | { ok: true; value: number }
  | { ok: false; message: string };

function safeEvaluate(raw: string, scope: Record<string, unknown>): EvalResult {
  try {
    if (!raw.trim()) return { ok: false, message: "Enter an expression first." };
    const s = preprocess(raw);

    if (/[^0-9a-z+\-*/^().!]/.test(s)) {
      return { ok: false, message: "Unsupported character in expression." };
    }
    const ids = s.match(/[a-z]+/g) ?? [];
    if (ids.some((id) => !ALLOWED_IDENTIFIERS.has(id))) {
      return { ok: false, message: "Unsupported function in expression." };
    }

    const value = evaluate(s, { ...scope });
    if (typeof value !== "number") {
      return { ok: false, message: "Invalid expression. Check your calculation." };
    }
    if (!Number.isFinite(value)) {
      return {
        ok: false,
        message: "Math error: the result is undefined or too large.",
      };
    }
    return { ok: true, value: cleanNumber(value) };
  } catch {
    return { ok: false, message: "Invalid expression. Check your calculation." };
  }
}

function classify(button: string): { token: string; kind: Kind } {
  if (/^[0-9]$/.test(button) || button === "." || button === "00") {
    return { token: button, kind: "digit" };
  }
  if (OPERATORS.has(button)) return { token: button, kind: "op" };
  switch (button) {
    case "%":
    case "!":
      return { token: button, kind: "postfix" };
    case "x²":
      return { token: "^2", kind: "postfix" };
    case "(":
      return { token: "(", kind: "func" };
    case ")":
      return { token: ")", kind: "close" };
    case "√":
      return { token: "sqrt(", kind: "func" };
    case "π":
      return { token: "π", kind: "func" };
    case "e":
      return { token: "e", kind: "func" };
    case "Ans":
      return { token: "ans", kind: "func" };
    case "1/x":
    case "±":
      return { token: button, kind: "special" };
    default:
      return { token: `${button}(`, kind: "func" };
  }
}

/* -------------------------------------------------------------------------- */
/*  Percentage helpers                                                        */
/* -------------------------------------------------------------------------- */

const CATEGORIES: Category[] = [
  "Basics",
  "Add / Remove",
  "Business",
  "Finance",
  "Everyday",
  "Advanced",
];

const QUICK_PERCENTS = [5, 10, 12, 15, 18, 20, 25, 50];
const QUICK_CURRENCIES = ["$", "€", "£", "₹", "¥", "", "CHF", "A$", "C$"];

function sanitizeNumberInput(value: string): string {
  let v = value.replace(/,/g, "").replace(/[^0-9.\-]/g, "");
  v = v.replace(/(?!^)-/g, "");
  const firstDot = v.indexOf(".");
  if (firstDot !== -1) {
    v = v.slice(0, firstDot + 1) + v.slice(firstDot + 1).replace(/\./g, "");
  }
  return v;
}

function gcd(a: number, b: number): number {
  return b === 0 ? Math.abs(a) : gcd(b, a % b);
}

function toFraction(x: number, maxDen = 10000): [number, number] {
  if (!Number.isFinite(x)) return [0, 1];
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  let bestNum = 0;
  let bestDen = 1;
  let bestErr = Infinity;
  for (let den = 1; den <= maxDen; den++) {
    const num = Math.round(ax * den);
    const err = Math.abs(ax - num / den);
    if (err < bestErr) {
      bestErr = err;
      bestNum = num;
      bestDen = den;
      if (err < 1e-9) break;
    }
  }
  const g = gcd(bestNum, bestDen) || 1;
  return [sign * (bestNum / g), bestDen / g];
}

function letterGrade(pct: number): { letter: string; gpa: number } {
  if (pct >= 97) return { letter: "A+", gpa: 4.0 };
  if (pct >= 93) return { letter: "A", gpa: 4.0 };
  if (pct >= 90) return { letter: "A−", gpa: 3.7 };
  if (pct >= 87) return { letter: "B+", gpa: 3.3 };
  if (pct >= 83) return { letter: "B", gpa: 3.0 };
  if (pct >= 80) return { letter: "B−", gpa: 2.7 };
  if (pct >= 77) return { letter: "C+", gpa: 2.3 };
  if (pct >= 73) return { letter: "C", gpa: 2.0 };
  if (pct >= 70) return { letter: "C−", gpa: 1.7 };
  if (pct >= 67) return { letter: "D+", gpa: 1.3 };
  if (pct >= 63) return { letter: "D", gpa: 1.0 };
  if (pct >= 60) return { letter: "D−", gpa: 0.7 };
  return { letter: "F", gpa: 0.0 };
}

/* -------------------------------------------------------------------------- */
/*  Percentage modes                                                          */
/* -------------------------------------------------------------------------- */

const PERCENT_MODES: PercentMode[] = [
  /* --------------------------- Basics ---------------------------------- */
  {
    id: "of",
    category: "Basics",
    label: "% of a number",
    description: "Find a percentage of any value.",
    pctKey: "pct",
    fields: [
      { key: "pct", label: "Percentage", placeholder: "15", suffix: "%" },
      { key: "value", label: "Of this number", placeholder: "2,400" },
    ],
    compute: (n, _r, f) => {
      const res = (n.pct / 100) * n.value;
      const remaining = n.value - res;
      return {
        headline: `${f(n.pct)}% of ${f(n.value)}`,
        value: f(res),
        rows: [
          { label: "Remaining after the cut", value: f(remaining) },
          { label: "Percentage as decimal", value: f(n.pct / 100) },
          { label: "Double the result", value: f(res * 2), hint: "×2" },
        ],
        formula: `(${f(n.pct)} ÷ 100) × ${f(n.value)} = ${f(res)}`,
        steps: [
          `Convert percentage to decimal: ${f(n.pct)} ÷ 100 = ${f(n.pct / 100)}`,
          `Multiply by the number: ${f(n.pct / 100)} × ${f(n.value)} = ${f(res)}`,
        ],
        interpretation: `${f(n.pct)}% of ${f(n.value)} is ${f(res)}. The remaining ${f(100 - n.pct)}% is ${f(remaining)}.`,
        bar: {
          percent: Math.max(0, Math.min(100, n.pct)),
          label: `${f(n.pct)}%`,
          tone: "neutral",
        },
      };
    },
  },
  {
    id: "whatpct",
    category: "Basics",
    label: "What % is it?",
    description: "Work out what percent one number is of another.",
    fields: [
      { key: "part", label: "Part", placeholder: "45" },
      { key: "total", label: "Total", placeholder: "180" },
    ],
    compute: (n, _r, f) => {
      if (n.total === 0) return "Total can't be zero.";
      const res = (n.part / n.total) * 100;
      return {
        headline: `${f(n.part)} as a percentage of ${f(n.total)}`,
        value: `${f(res)}%`,
        rows: [
          { label: "As a decimal", value: f(n.part / n.total) },
          { label: "As a fraction", value: `${f(n.part)}/${f(n.total)}` },
          { label: "Remaining share", value: `${f(100 - res)}%` },
        ],
        formula: `(${f(n.part)} ÷ ${f(n.total)}) × 100 = ${f(res)}%`,
        steps: [
          `Divide the part by the total: ${f(n.part)} ÷ ${f(n.total)} = ${f(n.part / n.total)}`,
          `Multiply by 100: ${f(n.part / n.total)} × 100 = ${f(res)}%`,
        ],
        interpretation: `${f(n.part)} is ${f(res)}% of ${f(n.total)}.`,
        bar: {
          percent: Math.max(0, Math.min(100, res)),
          label: `${f(res)}%`,
          tone: "neutral",
        },
      };
    },
  },
  {
    id: "change",
    category: "Basics",
    label: "% change",
    description: "Percentage increase or decrease between two values.",
    fields: [
      { key: "from", label: "Old value", placeholder: "80" },
      { key: "to", label: "New value", placeholder: "100" },
    ],
    compute: (n, _r, f) => {
      if (n.from === 0) return "Old value can't be zero.";
      const ch = ((n.to - n.from) / Math.abs(n.from)) * 100;
      const tone = ch > 0 ? "up" : ch < 0 ? "down" : "neutral";
      return {
        headline:
          ch > 0 ? "Percentage increase" : ch < 0 ? "Percentage decrease" : "No change",
        value: `${ch > 0 ? "+" : ch < 0 ? "−" : ""}${f(Math.abs(ch))}%`,
        rows: [
          { label: "Absolute change", value: f(n.to - n.from) },
          { label: "New ÷ old", value: f(n.to / n.from) },
          { label: "Multiplier", value: `${f(n.to / n.from)}×` },
        ],
        formula: `((${f(n.to)} − ${f(n.from)}) ÷ |${f(n.from)}|) × 100 = ${f(ch)}%`,
        steps: [
          `Find the difference: ${f(n.to)} − ${f(n.from)} = ${f(n.to - n.from)}`,
          `Divide by old value: ${f(n.to - n.from)} ÷ ${f(n.from)} = ${f((n.to - n.from) / n.from)}`,
          `Multiply by 100: ${f((n.to - n.from) / n.from)} × 100 = ${f(ch)}%`,
        ],
        interpretation: `The value went from ${f(n.from)} to ${f(n.to)}, a ${f(Math.abs(ch))}% ${ch > 0 ? "increase" : ch < 0 ? "decrease" : "change"}.`,
        tone,
        bar: {
          percent: Math.max(0, Math.min(100, Math.abs(ch))),
          label: `${f(Math.abs(ch))}%`,
          tone,
        },
      };
    },
  },
  {
    id: "diff",
    category: "Basics",
    label: "% difference",
    description: "Symmetric difference between two values (not directional).",
    fields: [
      { key: "a", label: "Value A", placeholder: "80" },
      { key: "b", label: "Value B", placeholder: "100" },
    ],
    compute: (n, _r, f) => {
      const avg = (n.a + n.b) / 2;
      if (avg === 0) return "Both values are zero — no difference to measure.";
      const diff = (Math.abs(n.a - n.b) / Math.abs(avg)) * 100;
      return {
        headline: `Percentage difference between ${f(n.a)} and ${f(n.b)}`,
        value: `${f(diff)}%`,
        rows: [
          { label: "Absolute difference", value: f(Math.abs(n.a - n.b)) },
          { label: "Average of both", value: f(avg) },
          { label: "Ratio A : B", value: `${f(n.a)} : ${f(n.b)}` },
        ],
        formula: `|${f(n.a)} − ${f(n.b)}| ÷ ((${f(n.a)} + ${f(n.b)}) ÷ 2) × 100`,
        steps: [
          `Absolute difference: |${f(n.a)} − ${f(n.b)}| = ${f(Math.abs(n.a - n.b))}`,
          `Average: (${f(n.a)} + ${f(n.b)}) ÷ 2 = ${f(avg)}`,
          `Divide and multiply: ${f(Math.abs(n.a - n.b))} ÷ ${f(avg)} × 100 = ${f(diff)}%`,
        ],
        interpretation: `The two values differ by ${f(diff)}% relative to their average.`,
        bar: {
          percent: Math.max(0, Math.min(100, diff)),
          label: `${f(diff)}%`,
          tone: "neutral",
        },
      };
    },
  },

  /* ------------------------- Add / Remove ------------------------------ */
  {
    id: "add",
    category: "Add / Remove",
    label: "Add %",
    description: "Increase a number by a percentage, such as a markup or raise.",
    pctKey: "pct",
    fields: [
      { key: "base", label: "Starting amount", placeholder: "1,000" },
      { key: "pct", label: "Increase by", placeholder: "18", suffix: "%" },
    ],
    compute: (n, _r, f, ctx) => {
      const add = (n.base * n.pct) / 100;
      return {
        headline: `${ctx.money(n.base)} plus ${f(n.pct)}%`,
        value: ctx.money(n.base + add),
        rows: [
          { label: "Amount added", value: ctx.money(add) },
          { label: "Multiplier", value: `${f(1 + n.pct / 100)}×` },
          { label: "New value", value: ctx.money(n.base + add) },
        ],
        formula: `${ctx.money(n.base)} × (1 + ${f(n.pct)} ÷ 100) = ${ctx.money(n.base + add)}`,
        steps: [
          `Calculate the increase: ${ctx.money(n.base)} × ${f(n.pct)} ÷ 100 = ${ctx.money(add)}`,
          `Add it to the original: ${ctx.money(n.base)} + ${ctx.money(add)} = ${ctx.money(n.base + add)}`,
        ],
        interpretation: `${ctx.money(n.base)} increased by ${f(n.pct)}% becomes ${ctx.money(n.base + add)}.`,
        tone: add > 0 ? "up" : add < 0 ? "down" : "neutral",
        bar: {
          percent: Math.max(0, Math.min(100, n.pct)),
          label: `+${f(n.pct)}%`,
          tone: "up",
        },
      };
    },
  },
  {
    id: "subtract",
    category: "Add / Remove",
    label: "Discount",
    description: "Take a percentage off a price and see what you save.",
    pctKey: "pct",
    fields: [
      { key: "price", label: "Original price", placeholder: "2,500" },
      { key: "pct", label: "Discount", placeholder: "20", suffix: "%" },
    ],
    compute: (n, _r, f, ctx) => {
      const save = (n.price * n.pct) / 100;
      return {
        headline: `${ctx.money(n.price)} after ${f(n.pct)}% off`,
        value: ctx.money(n.price - save),
        rows: [
          { label: "You save", value: ctx.money(save) },
          { label: "Multiplier", value: `${f(1 - n.pct / 100)}×` },
          { label: "Original price", value: ctx.money(n.price) },
        ],
        formula: `${ctx.money(n.price)} × (1 − ${f(n.pct)} ÷ 100) = ${ctx.money(n.price - save)}`,
        steps: [
          `Calculate the discount: ${ctx.money(n.price)} × ${f(n.pct)} ÷ 100 = ${ctx.money(save)}`,
          `Subtract from the price: ${ctx.money(n.price)} − ${ctx.money(save)} = ${ctx.money(n.price - save)}`,
        ],
        interpretation: `You pay ${ctx.money(n.price - save)} after a ${f(n.pct)}% discount — saving ${ctx.money(save)}.`,
        tone: save > 0 ? "down" : "neutral",
        bar: {
          percent: Math.max(0, Math.min(100, n.pct)),
          label: `−${f(n.pct)}%`,
          tone: "down",
        },
      };
    },
  },
  {
    id: "reverse",
    category: "Add / Remove",
    label: "Find original",
    description: "Recover the starting value before a percentage was applied.",
    pctKey: "pct",
    fields: [
      { key: "final", label: "Final value", placeholder: "1,180" },
      { key: "pct", label: "Percentage applied", placeholder: "18", suffix: "%" },
      {
        key: "type",
        label: "The percentage was",
        options: [
          { value: "inc", label: "Added to the original" },
          { value: "dec", label: "Taken off the original" },
        ],
      },
    ],
    compute: (n, r, f, ctx) => {
      const inc = r.type !== "dec";
      const factor = inc ? 1 + n.pct / 100 : 1 - n.pct / 100;
      if (factor === 0) return "That percentage makes the original impossible to find.";
      const orig = n.final / factor;
      return {
        headline: inc
          ? `Value before a ${f(n.pct)}% increase`
          : `Value before a ${f(n.pct)}% decrease`,
        value: ctx.money(orig),
        rows: [
          { label: "Difference", value: ctx.money(n.final - orig) },
          { label: "Multiplier used", value: `${f(factor)}×` },
          { label: "Final value", value: ctx.money(n.final) },
        ],
        formula: `${ctx.money(n.final)} ÷ ${f(factor)} = ${ctx.money(orig)}`,
        steps: [
          `Multiplier: 1 ${inc ? "+" : "−"} ${f(n.pct)} ÷ 100 = ${f(factor)}`,
          `Reverse: ${ctx.money(n.final)} ÷ ${f(factor)} = ${ctx.money(orig)}`,
        ],
        interpretation: `The original value was ${ctx.money(orig)} before the ${f(n.pct)}% ${inc ? "increase" : "decrease"}.`,
      };
    },
  },

  /* --------------------------- Business -------------------------------- */
  {
    id: "margin",
    category: "Business",
    label: "Margin & markup",
    description: "Profit margin and markup from cost and selling price.",
    fields: [
      { key: "cost", label: "Cost", placeholder: "600" },
      { key: "price", label: "Selling price", placeholder: "850" },
    ],
    compute: (n, _r, f, ctx) => {
      if (n.price === 0) return "Selling price can't be zero.";
      if (n.cost === 0) return "Cost can't be zero.";
      const profit = n.price - n.cost;
      const margin = (profit / n.price) * 100;
      const markup = (profit / n.cost) * 100;
      return {
        headline: "Profit margin",
        value: `${f(margin)}%`,
        rows: [
          { label: "Markup on cost", value: `${f(markup)}%` },
          { label: "Profit", value: ctx.money(profit) },
          { label: "Revenue", value: ctx.money(n.price) },
        ],
        formula: `(${ctx.money(n.price)} − ${ctx.money(n.cost)}) ÷ ${ctx.money(n.price)} × 100 = ${f(margin)}%`,
        steps: [
          `Profit: ${ctx.money(n.price)} − ${ctx.money(n.cost)} = ${ctx.money(profit)}`,
          `Margin: ${ctx.money(profit)} ÷ ${ctx.money(n.price)} × 100 = ${f(margin)}%`,
          `Markup: ${ctx.money(profit)} ÷ ${ctx.money(n.cost)} × 100 = ${f(markup)}%`,
        ],
        interpretation: `For every ${ctx.money(100)} of revenue, you keep ${ctx.money(margin)} as profit.`,
        tone: profit > 0 ? "up" : profit < 0 ? "down" : "neutral",
        bar: {
          percent: Math.max(0, Math.min(100, margin)),
          label: `${f(margin)}% margin`,
          tone: profit > 0 ? "up" : "down",
        },
      };
    },
  },
  {
    id: "tax",
    category: "Business",
    label: "Tax / GST / VAT",
    description: "Add tax to a price, or split tax out of a tax-inclusive price.",
    pctKey: "rate",
    fields: [
      { key: "amount", label: "Amount", placeholder: "5,000" },
      { key: "rate", label: "Tax rate", placeholder: "18", suffix: "%" },
      {
        key: "mode",
        label: "The amount is",
        options: [
          { value: "excl", label: "Before tax (add tax)" },
          { value: "incl", label: "Tax included (remove tax)" },
        ],
      },
    ],
    compute: (n, r, f, ctx) => {
      if (r.mode === "incl") {
        if (1 + n.rate / 100 === 0) return "Tax rate can't be −100%.";
        const net = n.amount / (1 + n.rate / 100);
        return {
          headline: "Price before tax",
          value: ctx.money(net),
          rows: [
            { label: "Tax included", value: ctx.money(n.amount - net) },
            { label: "Total paid", value: ctx.money(n.amount) },
            { label: "Tax rate", value: `${f(n.rate)}%` },
          ],
          formula: `${ctx.money(n.amount)} ÷ (1 + ${f(n.rate)} ÷ 100) = ${ctx.money(net)}`,
          steps: [
            `Total multiplier: 1 + ${f(n.rate)} ÷ 100 = ${f(1 + n.rate / 100)}`,
            `Remove tax: ${ctx.money(n.amount)} ÷ ${f(1 + n.rate / 100)} = ${ctx.money(net)}`,
          ],
          interpretation: `${ctx.money(n.amount)} includes ${ctx.money(n.amount - net)} of tax at ${f(n.rate)}%.`,
          bar: {
            percent: Math.max(0, Math.min(100, n.rate)),
            label: `${f(n.rate)}% tax`,
            tone: "neutral",
          },
        };
      }
      const tax = (n.amount * n.rate) / 100;
      return {
        headline: "Total including tax",
        value: ctx.money(n.amount + tax),
        rows: [
          { label: "Tax amount", value: ctx.money(tax) },
          { label: "Price before tax", value: ctx.money(n.amount) },
          { label: "Tax rate", value: `${f(n.rate)}%` },
        ],
        formula: `${ctx.money(n.amount)} × (1 + ${f(n.rate)} ÷ 100) = ${ctx.money(n.amount + tax)}`,
        steps: [
          `Calculate tax: ${ctx.money(n.amount)} × ${f(n.rate)} ÷ 100 = ${ctx.money(tax)}`,
          `Add to price: ${ctx.money(n.amount)} + ${ctx.money(tax)} = ${ctx.money(n.amount + tax)}`,
        ],
        interpretation: `The total including ${f(n.rate)}% tax is ${ctx.money(n.amount + tax)}.`,
        bar: {
          percent: Math.max(0, Math.min(100, n.rate)),
          label: `${f(n.rate)}% tax`,
          tone: "neutral",
        },
      };
    },
  },
  {
    id: "commission",
    category: "Business",
    label: "Commission",
    description: "Commission earned on a sale and total take-home pay.",
    pctKey: "rate",
    fields: [
      { key: "sale", label: "Sale amount", placeholder: "12,000" },
      { key: "rate", label: "Commission rate", placeholder: "5", suffix: "%" },
      { key: "base", label: "Base salary (optional)", placeholder: "0" },
    ],
    compute: (n, _r, f, ctx) => {
      const commission = (n.sale * n.rate) / 100;
      const total = commission + n.base;
      return {
        headline: "Commission earned",
        value: ctx.money(commission),
        rows: [
          { label: "Base salary", value: ctx.money(n.base) },
          { label: "Total take-home", value: ctx.money(total) },
          { label: "Effective rate", value: `${f(n.rate)}%` },
        ],
        formula: `${ctx.money(n.sale)} × ${f(n.rate)} ÷ 100 = ${ctx.money(commission)}`,
        steps: [
          `Commission on sale: ${ctx.money(n.sale)} × ${f(n.rate)} ÷ 100 = ${ctx.money(commission)}`,
          `Add base salary: ${ctx.money(commission)} + ${ctx.money(n.base)} = ${ctx.money(total)}`,
        ],
        interpretation: `On a ${ctx.money(n.sale)} sale at ${f(n.rate)}% commission, you earn ${ctx.money(commission)}${n.base > 0 ? ` plus ${ctx.money(n.base)} base` : ""}.`,
        tone: commission > 0 ? "up" : "neutral",
        bar: {
          percent: Math.max(0, Math.min(100, n.rate)),
          label: `${f(n.rate)}% commission`,
          tone: "up",
        },
      };
    },
  },
  {
    id: "profitloss",
    category: "Business",
    label: "Profit & loss",
    description: "Profit or loss as a percentage of cost price.",
    fields: [
      { key: "cost", label: "Cost price", placeholder: "500" },
      { key: "price", label: "Selling price", placeholder: "650" },
    ],
    compute: (n, _r, f, ctx) => {
      if (n.cost === 0) return "Cost price can't be zero.";
      const diff = n.price - n.cost;
      const pct = (diff / Math.abs(n.cost)) * 100;
      const isProfit = diff >= 0;
      return {
        headline: isProfit ? "Profit" : "Loss",
        value: ctx.money(Math.abs(diff)),
        rows: [
          { label: isProfit ? "Profit % of cost" : "Loss % of cost", value: `${f(Math.abs(pct))}%` },
          { label: "Selling price", value: ctx.money(n.price) },
          { label: "Cost price", value: ctx.money(n.cost) },
        ],
        formula: `(${ctx.money(n.price)} − ${ctx.money(n.cost)}) ÷ ${ctx.money(n.cost)} × 100 = ${f(pct)}%`,
        steps: [
          `Difference: ${ctx.money(n.price)} − ${ctx.money(n.cost)} = ${ctx.money(diff)}`,
          `Percentage: ${ctx.money(diff)} ÷ ${ctx.money(n.cost)} × 100 = ${f(pct)}%`,
        ],
        interpretation: isProfit
          ? `You made a profit of ${ctx.money(diff)} (${f(pct)}% of cost).`
          : `You took a loss of ${ctx.money(Math.abs(diff))} (${f(Math.abs(pct))}% of cost).`,
        tone: isProfit ? "up" : "down",
        bar: {
          percent: Math.max(0, Math.min(100, Math.abs(pct))),
          label: `${f(Math.abs(pct))}% ${isProfit ? "profit" : "loss"}`,
          tone: isProfit ? "up" : "down",
        },
      };
    },
  },

  /* --------------------------- Finance --------------------------------- */
  {
    id: "simpleint",
    category: "Finance",
    label: "Simple interest",
    description: "Interest calculated only on the principal amount.",
    fields: [
      { key: "principal", label: "Principal", placeholder: "10,000" },
      { key: "rate", label: "Annual rate", placeholder: "8", suffix: "%" },
      { key: "years", label: "Time (years)", placeholder: "3" },
    ],
    compute: (n, _r, f, ctx) => {
      const interest = (n.principal * n.rate * n.years) / 100;
      return {
        headline: "Simple interest",
        value: ctx.money(interest),
        rows: [
          { label: "Total amount", value: ctx.money(n.principal + interest) },
          { label: "Interest per year", value: ctx.money((n.principal * n.rate) / 100) },
          { label: "Principal", value: ctx.money(n.principal) },
        ],
        formula: `${ctx.money(n.principal)} × ${f(n.rate)} ÷ 100 × ${f(n.years)} = ${ctx.money(interest)}`,
        steps: [
          `Yearly interest: ${ctx.money(n.principal)} × ${f(n.rate)} ÷ 100 = ${ctx.money((n.principal * n.rate) / 100)}`,
          `Multiply by years: ${ctx.money((n.principal * n.rate) / 100)} × ${f(n.years)} = ${ctx.money(interest)}`,
        ],
        interpretation: `After ${f(n.years)} years at ${f(n.rate)}% simple interest, you'll have ${ctx.money(n.principal + interest)}.`,
      };
    },
  },
  {
    id: "compoundint",
    category: "Finance",
    label: "Compound interest",
    description: "Interest calculated on principal plus accumulated interest.",
    fields: [
      { key: "principal", label: "Principal", placeholder: "10,000" },
      { key: "rate", label: "Annual rate", placeholder: "8", suffix: "%" },
      { key: "years", label: "Time (years)", placeholder: "5" },
      {
        key: "freq",
        label: "Compounding",
        options: [
          { value: "1", label: "Annually" },
          { value: "2", label: "Half-yearly" },
          { value: "4", label: "Quarterly" },
          { value: "12", label: "Monthly" },
          { value: "365", label: "Daily" },
        ],
      },
    ],
    compute: (n, r, f, ctx) => {
      const freq = Number(r.freq || 1);
      const rPer = n.rate / 100 / freq;
      const periods = n.years * freq;
      const total = n.principal * Math.pow(1 + rPer, periods);
      const interest = total - n.principal;
      const effective = (Math.pow(1 + rPer, freq) - 1) * 100;
      return {
        headline: "Compound interest",
        value: ctx.money(total),
        rows: [
          { label: "Interest earned", value: ctx.money(interest) },
          { label: "Effective annual rate", value: `${f(effective)}%` },
          { label: "Compounding periods", value: f(periods) },
        ],
        formula: `${ctx.money(n.principal)} × (1 + ${f(n.rate / 100 / freq)})^${f(periods)} = ${ctx.money(total)}`,
        steps: [
          `Rate per period: ${f(n.rate)}% ÷ ${freq} = ${f(n.rate / freq)}%`,
          `Number of periods: ${f(n.years)} × ${freq} = ${f(periods)}`,
          `Final: ${ctx.money(n.principal)} × (1 + ${f(n.rate / 100 / freq)})^${f(periods)} = ${ctx.money(total)}`,
        ],
        interpretation: `Your ${ctx.money(n.principal)} grows to ${ctx.money(total)} in ${f(n.years)} years, earning ${ctx.money(interest)} in interest.`,
      };
    },
  },
  {
    id: "compound",
    category: "Finance",
    label: "Compound growth",
    description: "Grow any value by a percentage over multiple periods.",
    fields: [
      { key: "start", label: "Starting value", placeholder: "1,000" },
      { key: "rate", label: "Growth per period", placeholder: "10", suffix: "%" },
      { key: "periods", label: "Number of periods", placeholder: "5" },
    ],
    compute: (n, _r, f, ctx) => {
      const final = n.start * Math.pow(1 + n.rate / 100, n.periods);
      const totalPct = ((final - n.start) / Math.abs(n.start)) * 100;
      return {
        headline: "Final value after compound growth",
        value: ctx.money(final),
        rows: [
          { label: "Total growth", value: ctx.money(final - n.start) },
          { label: "Total change", value: `${totalPct > 0 ? "+" : ""}${f(totalPct)}%` },
          { label: "Multiplier", value: `${f(final / n.start)}×` },
        ],
        formula: `${ctx.money(n.start)} × (1 + ${f(n.rate)} ÷ 100)^${f(n.periods)} = ${ctx.money(final)}`,
        steps: [
          `Period multiplier: 1 + ${f(n.rate)} ÷ 100 = ${f(1 + n.rate / 100)}`,
          `Compound for ${f(n.periods)} periods: ${f(1 + n.rate / 100)}^${f(n.periods)} = ${f(Math.pow(1 + n.rate / 100, n.periods))}`,
          `Final value: ${ctx.money(n.start)} × ${f(Math.pow(1 + n.rate / 100, n.periods))} = ${ctx.money(final)}`,
        ],
        interpretation: `${ctx.money(n.start)} grows to ${ctx.money(final)} after ${f(n.periods)} periods at ${f(n.rate)}% per period.`,
        tone: final > n.start ? "up" : final < n.start ? "down" : "neutral",
        bar: {
          percent: Math.max(0, Math.min(100, Math.abs(totalPct))),
          label: `${f(totalPct)}%`,
          tone: final > n.start ? "up" : "down",
        },
      };
    },
  },

  /* --------------------------- Everyday -------------------------------- */
  {
    id: "tip",
    category: "Everyday",
    label: "Tip calculator",
    description: "Calculate tip, total, and split the bill per person.",
    pctKey: "pct",
    fields: [
      { key: "bill", label: "Bill amount", placeholder: "120" },
      { key: "pct", label: "Tip", placeholder: "15", suffix: "%" },
      { key: "people", label: "Split between", placeholder: "1" },
    ],
    compute: (n, _r, f, ctx) => {
      const people = Math.max(1, Math.floor(n.people || 1));
      const tip = (n.bill * n.pct) / 100;
      const total = n.bill + tip;
      return {
        headline: "Tip & split",
        value: ctx.money(total),
        rows: [
          { label: "Tip amount", value: ctx.money(tip) },
          { label: "Total bill", value: ctx.money(total) },
          { label: `Per person (${people})`, value: ctx.money(total / people) },
          { label: "Tip per person", value: ctx.money(tip / people) },
        ],
        formula: `${ctx.money(n.bill)} + ${f(n.pct)}% = ${ctx.money(total)} ÷ ${f(people)} = ${ctx.money(total / people)}`,
        steps: [
          `Tip: ${ctx.money(n.bill)} × ${f(n.pct)} ÷ 100 = ${ctx.money(tip)}`,
          `Total: ${ctx.money(n.bill)} + ${ctx.money(tip)} = ${ctx.money(total)}`,
          `Per person: ${ctx.money(total)} ÷ ${f(people)} = ${ctx.money(total / people)}`,
        ],
        interpretation: `Each person pays ${ctx.money(total / people)} including ${ctx.money(tip / people)} tip.`,
        tone: "up",
        bar: {
          percent: Math.max(0, Math.min(100, n.pct)),
          label: `${f(n.pct)}% tip`,
          tone: "up",
        },
      };
    },
  },
  {
    id: "convert",
    category: "Everyday",
    label: "Percentage converter",
    description: "Convert between percentage, decimal, fraction, and ratio.",
    fields: [{ key: "pct", label: "Percentage", placeholder: "75", suffix: "%" }],
    compute: (n, _r, f) => {
      const dec = n.pct / 100;
      const [num, den] = toFraction(dec);
      const fracStr = den === 1 ? `${f(num)}` : `${f(num)}/${f(den)}`;
      const ratioStr = den === 1 ? `${f(num)} : 1` : `${f(num)} : ${f(den)}`;
      return {
        headline: `${f(n.pct)}% in other forms`,
        value: f(dec),
        rows: [
          { label: "Fraction", value: fracStr },
          { label: "Ratio", value: ratioStr },
          { label: "Decimal", value: f(dec) },
        ],
        formula: `${f(n.pct)} ÷ 100 = ${f(dec)} = ${fracStr}`,
        steps: [
          `Percentage to decimal: ${f(n.pct)} ÷ 100 = ${f(dec)}`,
          `Decimal to fraction: ${f(dec)} = ${fracStr}`,
          `Fraction to ratio: ${ratioStr}`,
        ],
        interpretation: `${f(n.pct)}% equals ${f(dec)} as a decimal, or ${fracStr} as a fraction.`,
      };
    },
  },
  {
    id: "grade",
    category: "Everyday",
    label: "Test grade",
    description: "Score, percentage, letter grade, and GPA equivalent.",
    fields: [
      { key: "score", label: "Points earned", placeholder: "85" },
      { key: "total", label: "Points possible", placeholder: "100" },
    ],
    compute: (n, _r, f) => {
      if (n.total === 0) return "Total points can't be zero.";
      const pct = (n.score / n.total) * 100;
      const grade = letterGrade(pct);
      return {
        headline: "Your grade",
        value: `${f(pct)}%`,
        rows: [
          { label: "Letter grade", value: grade.letter },
          { label: "GPA (4.0 scale)", value: grade.gpa.toFixed(2) },
          { label: "Points earned", value: `${f(n.score)} / ${f(n.total)}` },
        ],
        formula: `(${f(n.score)} ÷ ${f(n.total)}) × 100 = ${f(pct)}%`,
        steps: [
          `Divide points: ${f(n.score)} ÷ ${f(n.total)} = ${f(n.score / n.total)}`,
          `Multiply by 100: ${f(n.score / n.total)} × 100 = ${f(pct)}%`,
        ],
        interpretation: `A score of ${f(n.score)}/${f(n.total)} is ${f(pct)}% — a ${grade.letter} (${grade.gpa.toFixed(2)} GPA).`,
        tone: pct >= 60 ? "up" : "down",
        bar: {
          percent: Math.max(0, Math.min(100, pct)),
          label: `${f(pct)}%`,
          tone: pct >= 60 ? "up" : "down",
        },
      };
    },
  },

  /* --------------------------- Advanced -------------------------------- */
  {
    id: "sequence",
    category: "Advanced",
    label: "Sequential % changes",
    description: "Apply several percentage changes one after another.",
    fields: [
      { key: "start", label: "Starting value", placeholder: "1,000" },
      {
        key: "changes",
        label: "Changes (comma-separated)",
        type: "text",
        placeholder: "10, -5, 8",
        hint: "Use negative numbers for decreases.",
      },
    ],
    compute: (n, raw, f, ctx) => {
      const changesStr = (raw.changes ?? "").trim();
      if (!changesStr) return "Enter at least one percentage change (e.g. 10, -5, 8).";
      const parts = changesStr.split(",").map((s) => s.trim()).filter(Boolean);
      if (parts.length === 0) return "Enter at least one percentage change.";
      const changes: number[] = [];
      for (const p of parts) {
        const v = Number(p);
        if (!Number.isFinite(v)) return `Invalid change: "${p}"`;
        changes.push(v);
      }
      let current = n.start;
      const steps: string[] = [`Start: ${ctx.money(current)}`];
      for (const c of changes) {
        const next = current * (1 + c / 100);
        steps.push(`${c >= 0 ? "+" : ""}${f(c)}%: ${ctx.money(current)} → ${ctx.money(next)}`);
        current = next;
      }
      const totalChange = ((current - n.start) / Math.abs(n.start)) * 100;
      return {
        headline: `After ${changes.length} change${changes.length > 1 ? "s" : ""}`,
        value: ctx.money(current),
        rows: [
          { label: "Starting value", value: ctx.money(n.start) },
          { label: "Total change", value: `${totalChange > 0 ? "+" : ""}${f(totalChange)}%` },
          { label: "Net multiplier", value: `${f(current / n.start)}×` },
        ],
        formula: `${ctx.money(n.start)} × ${changes.map((c) => `(1 ${c >= 0 ? "+" : "−"} ${f(Math.abs(c))}÷100)`).join(" × ")} = ${ctx.money(current)}`,
        steps,
        interpretation: `After applying ${changes.length} changes, the value goes from ${ctx.money(n.start)} to ${ctx.money(current)} (${totalChange > 0 ? "+" : ""}${f(totalChange)}%).`,
        tone: current > n.start ? "up" : current < n.start ? "down" : "neutral",
        bar: {
          percent: Math.max(0, Math.min(100, Math.abs(totalChange))),
          label: `${totalChange > 0 ? "+" : ""}${f(totalChange)}%`,
          tone: current > n.start ? "up" : "down",
        },
      };
    },
  },
];

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export default function ScientificCalculator() {
  const [tab, setTab] = useState<Tab>("scientific");

  /* --------------------------- Scientific state -------------------------- */
  const [expression, setExpression] = useState("");
  const [result, setResult] = useState("");
  const [justEvaluated, setJustEvaluated] = useState(false);
  const [angleMode, setAngleMode] = useState<AngleMode>("DEG");
  const [error, setError] = useState("");
  const [lastAnswer, setLastAnswer] = useState<number | null>(null);
  const [memory, setMemory] = useState<number | null>(null);

  /* --------------------------- Percentage state -------------------------- */
  const [modeId, setModeId] = useState(PERCENT_MODES[0].id);
  const [values, setValues] = useState<Record<string, string>>({});
  const [decimals, setDecimals] = useState(2);
  const [currency, setCurrency] = useState("$");
  const [category, setCategory] = useState<Category | "All">("All");
  const [search, setSearch] = useState("");

  /* ------------------------------ Shared -------------------------------- */
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [toast, setToast] = useState("");
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* ---------------------------- Persistence ------------------------------ */
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(HISTORY_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setHistory(parsed.slice(0, MAX_HISTORY));
      }
    } catch {
      /* storage unavailable */
    }
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(PREFS_KEY);
      if (saved) {
        const p = JSON.parse(saved);
        if (typeof p.modeId === "string") setModeId(p.modeId);
        if (typeof p.decimals === "number") setDecimals(p.decimals);
        if (typeof p.currency === "string") setCurrency(p.currency);
        if (typeof p.category === "string") setCategory(p.category);
      }
    } catch {
      /* storage unavailable */
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({ modeId, decimals, currency, category })
      );
    } catch {
      /* storage unavailable */
    }
  }, [modeId, decimals, currency, category]);

  const persistHistory = useCallback((items: HistoryItem[]) => {
    try {
      window.localStorage.setItem(HISTORY_KEY, JSON.stringify(items));
    } catch {
      /* storage unavailable */
    }
  }, []);

  const pushHistory = useCallback(
    (item: Omit<HistoryItem, "id">) => {
      setHistory((current) => {
        const next = [
          { ...item, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}` },
          ...current,
        ].slice(0, MAX_HISTORY);
        persistHistory(next);
        return next;
      });
    },
    [persistHistory]
  );

  const clearHistory = useCallback(() => {
    setHistory([]);
    persistHistory([]);
  }, [persistHistory]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 1600);
  }, []);

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    },
    []
  );

  const copyText = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        showToast("Copied to clipboard");
      } catch {
        showToast("Copy isn't available in this browser");
      }
    },
    [showToast]
  );

  /* --------------------------- Scientific engine ------------------------- */
  const scope = useMemo(() => {
    const toRad = (x: number) => (angleMode === "DEG" ? (x * Math.PI) / 180 : x);
    const fromRad = (x: number) => (angleMode === "DEG" ? (x * 180) / Math.PI : x);
    return {
      sin: (x: number) => cleanNumber(Math.sin(toRad(x))),
      cos: (x: number) => cleanNumber(Math.cos(toRad(x))),
      tan: (x: number) => {
        if (angleMode === "DEG") {
          const r = ((x % 180) + 180) % 180;
          if (Math.abs(r - 90) < 1e-9) return NaN;
        } else {
          const r = (((x - Math.PI / 2) % Math.PI) + Math.PI) % Math.PI;
          if (r < 1e-12 || Math.PI - r < 1e-12) return NaN;
        }
        return cleanNumber(Math.tan(toRad(x)));
      },
      asin: (x: number) => cleanNumber(fromRad(Math.asin(x))),
      acos: (x: number) => cleanNumber(fromRad(Math.acos(x))),
      atan: (x: number) => cleanNumber(fromRad(Math.atan(x))),
      log: (x: number) => cleanNumber(Math.log10(x)),
      ln: (x: number) => cleanNumber(Math.log(x)),
      sqrt: (x: number) => Math.sqrt(x),
      abs: (x: number) => Math.abs(x),
      pi: Math.PI,
      e: Math.E,
      ans: lastAnswer ?? 0,
    };
  }, [angleMode, lastAnswer]);

  const previewValue = useMemo(() => {
    if (!expression || justEvaluated) return null;
    const trimmed = expression.replace(TRAILING_INCOMPLETE_RE, "");
    if (!trimmed) return null;
    const r = safeEvaluate(trimmed, scope);
    return r.ok ? r.value : null;
  }, [expression, justEvaluated, scope]);

  const currentValue = useCallback((): number | null => {
    if (justEvaluated) return lastAnswer;
    return previewValue;
  }, [justEvaluated, lastAnswer, previewValue]);

  const calculate = useCallback(() => {
    const r = safeEvaluate(expression, scope);
    if (!r.ok) {
      setResult("");
      setError(r.message);
      return;
    }
    const formatted = formatResult(r.value);
    setResult(formatted);
    setLastAnswer(r.value);
    setError("");
    setJustEvaluated(true);
    pushHistory({
      kind: "calc",
      label: expression.replace(/ans/g, "Ans"),
      result: formatted,
      expression,
    });
  }, [expression, scope, pushHistory]);

  const clearAll = useCallback(() => {
    setExpression("");
    setResult("");
    setError("");
    setJustEvaluated(false);
  }, []);

  const handleButton = useCallback(
    (button: string) => {
      setError("");

      if (button === "AC") {
        clearAll();
        return;
      }
      if (button === "⌫") {
        setJustEvaluated(false);
        setExpression((current) => current.replace(BACKSPACE_RE, ""));
        return;
      }
      if (button === "=") {
        calculate();
        return;
      }

      const { token, kind } = classify(button);
      let base = expression;
      if (justEvaluated) {
        base = kind === "op" || kind === "postfix" ? "ans" : "";
        if (kind === "special") base = "ans";
      }

      const needsMulAfter = /(\d|\)|!|%|π|e|ans)$/;
      const digitNeedsMul = /(\)|!|%|π|e|ans)$/;
      let next = base;

      switch (kind) {
        case "digit": {
          if (token === ".") {
            if (/\d*\.\d*$/.test(base) && /[0-9.]$/.test(base)) {
              const lastNumber = base.match(/[0-9.]+$/)?.[0] ?? "";
              if (lastNumber.includes(".")) return;
            }
            const needsZero = base === "" || !/[0-9]$/.test(base);
            const mul = digitNeedsMul.test(base) ? "×" : "";
            next = base + mul + (needsZero ? "0." : ".");
          } else if (token === "00") {
            if (base === "" || !/[0-9.]$/.test(base)) {
              next = base + (digitNeedsMul.test(base) ? "×0" : "0");
            } else {
              next = base + "00";
            }
          } else {
            const mul = digitNeedsMul.test(base) ? "×" : "";
            next = base + mul + token;
          }
          break;
        }
        case "op": {
          if (base === "") {
            if (token !== "−") base = "ans";
          }
          const last = base.slice(-1);
          if (OPERATOR_CHARS.includes(last)) {
            if (token === "−" && "×÷^".includes(last)) next = base + token;
            else next = base.slice(0, -1) + token;
          } else if (last === "(" && token !== "−") {
            next = base;
          } else {
            next = base + token;
          }
          break;
        }
        case "postfix": {
          const last = base.slice(-1);
          if (base === "" || OPERATOR_CHARS.includes(last) || last === "(") return;
          next = base + token;
          break;
        }
        case "close": {
          const open = (base.match(/\(/g) || []).length;
          const close = (base.match(/\)/g) || []).length;
          const last = base.slice(-1);
          if (open <= close || OPERATOR_CHARS.includes(last) || last === "(") return;
          next = base + token;
          break;
        }
        case "func": {
          const mul = needsMulAfter.test(base) ? "×" : "";
          next = base + mul + token;
          break;
        }
        case "special": {
          if (token === "1/x") {
            const m = base.match(/(\d+\.?\d*|\.\d+|ans|π|e|\([^()]*\))$/);
            if (m) {
              next = base.slice(0, base.length - m[0].length) + `1/(${m[0]})`;
            } else {
              next = base + (needsMulAfter.test(base) ? "×" : "") + "1/(";
            }
          } else {
            const neg = base.match(/\(−([^()]+)\)$/);
            if (neg) {
              next = base.slice(0, base.length - neg[0].length) + neg[1];
            } else {
              const m = base.match(/(\d+\.?\d*|\.\d+|ans|π|e)$/);
              if (m) {
                next = base.slice(0, base.length - m[0].length) + `(−${m[0]})`;
              } else if (base === "") {
                next = "(−";
              } else {
                next = base + "(−";
              }
            }
          }
          break;
        }
      }

      setJustEvaluated(false);
      setExpression(next);
    },
    [calculate, clearAll, expression, justEvaluated]
  );

  const handleMemory = useCallback(
    (action: "MC" | "MR" | "M+" | "M−") => {
      setError("");
      if (action === "MC") {
        setMemory(null);
        showToast("Memory cleared");
        return;
      }
      if (action === "MR") {
        if (memory === null) {
          showToast("Memory is empty");
          return;
        }
        const token =
          memory < 0 || /e/i.test(String(memory))
            ? `(−${Math.abs(memory)})`
            : String(memory);
        const base = justEvaluated ? "" : expression;
        const mul = /(\d|\)|!|%|π|e|ans)$/.test(base) ? "×" : "";
        setJustEvaluated(false);
        setExpression(base + mul + token);
        return;
      }
      const value = currentValue();
      if (value === null) {
        showToast("Nothing to store yet");
        return;
      }
      setMemory((m) => (action === "M+" ? (m ?? 0) + value : (m ?? 0) - value));
      showToast(action === "M+" ? "Added to memory" : "Subtracted from memory");
    },
    [currentValue, expression, justEvaluated, memory, showToast]
  );

  /* ----------------------------- Keyboard -------------------------------- */
  const handlerRef = useRef(handleButton);
  handlerRef.current = handleButton;

  useEffect(() => {
    if (tab !== "scientific") return;

    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      const map: Record<string, string> = {
        "+": "+", "-": "−", "*": "×", "/": "÷", "^": "^",
        "(": "(", ")": ")", "%": "%", "!": "!", ".": ".", ",": ".",
        Enter: "=", "=": "=", Backspace: "⌫", Delete: "AC", Escape: "AC",
        p: "π", e: "e",
      };
      const key = event.key;
      let button: string | undefined;
      if (/^[0-9]$/.test(key)) button = key;
      else button = map[key];

      if (button) {
        event.preventDefault();
        handlerRef.current(button);
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [tab]);

  /* --------------------------- Percentage engine ------------------------- */
  const mode = PERCENT_MODES.find((m) => m.id === modeId) ?? PERCENT_MODES[0];

  const formatNumber: Formatter = useCallback(
    (n: number) => {
      if (!Number.isFinite(n)) return "—";
      return new Intl.NumberFormat("en-US", {
        maximumFractionDigits: decimals,
        minimumFractionDigits: 0,
      }).format(Math.abs(n) < 1e-12 ? 0 : n);
    },
    [decimals]
  );

  const money: MoneyFormatter = useCallback(
    (n: number) => {
      if (!Number.isFinite(n)) return "—";
      const abs = Math.abs(n);
      const formatted = new Intl.NumberFormat("en-US", {
        maximumFractionDigits: decimals,
        minimumFractionDigits: 0,
      }).format(abs < 1e-12 ? 0 : abs);
      return `${n < 0 ? "−" : ""}${currency}${formatted}`;
    },
    [decimals, currency]
  );

  const ctx = useMemo<ComputeContext>(
    () => ({ money, currency, decimals }),
    [money, currency, decimals]
  );

  const getRaw = useCallback(
    (field: Field) =>
      values[`${mode.id}:${field.key}`] ?? field.options?.[0].value ?? "",
    [values, mode.id]
  );

  const setRaw = useCallback(
    (field: Field, value: string) =>
      setValues((current) => ({ ...current, [`${mode.id}:${field.key}`]: value })),
    [mode.id]
  );

  const percentOutput = useMemo<Output | string | null>(() => {
    const nums: Record<string, number> = {};
    const raw: Record<string, string> = {};
    for (const field of mode.fields) {
      const r = getRaw(field);
      raw[field.key] = r;
      if (field.options) continue;
      if (field.type === "text") continue;
      if (r === "" || r === "-" || r === "." || r === "-.") return null;
      const n = Number(r);
      if (!Number.isFinite(n)) return null;
      nums[field.key] = n;
    }
    const out = mode.compute(nums, raw, formatNumber, ctx);
    if (typeof out !== "string") {
      const hasBad =
        /(NaN|Infinity)/.test(out.value) ||
        out.rows.some((row) => /(NaN|Infinity)/.test(row.value)) ||
        /(NaN|Infinity)/.test(out.formula);
      if (hasBad) return "These numbers produce a result that can't be shown.";
    }
    return out;
  }, [mode, getRaw, formatNumber, ctx]);

  const resetPercent = useCallback(() => {
    setValues((current) => {
      const next = { ...current };
      mode.fields.forEach((f) => delete next[`${mode.id}:${f.key}`]);
      return next;
    });
  }, [mode]);

  const reset = useCallback(() => {
    if (tab === "scientific") clearAll();
    else resetPercent();
  }, [tab, clearAll, resetPercent]);

  const restoreHistory = (item: HistoryItem) => {
    if (item.kind === "calc" && item.expression) {
      setTab("scientific");
      setExpression(item.expression);
      setResult(item.result);
      setJustEvaluated(false);
      setError("");
    } else {
      copyText(item.result);
    }
  };

  /* ----------------------------- Filtering ------------------------------- */
  const filteredModes = useMemo(() => {
    return PERCENT_MODES.filter((m) => {
      if (category !== "All" && m.category !== category) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (
          !m.label.toLowerCase().includes(q) &&
          !m.description.toLowerCase().includes(q)
        ) {
          return false;
        }
      }
      return true;
    });
  }, [category, search]);

  /* ------------------------------- Display ------------------------------- */
  const displayExpression = (expression || "0").replace(/ans/g, "Ans");
  const mainDisplay = justEvaluated
    ? result
    : previewValue !== null
      ? formatResult(previewValue)
      : expression
        ? "…"
        : "0";

  const outputIsObject =
    percentOutput !== null && typeof percentOutput !== "string";
  const output = outputIsObject ? (percentOutput as Output) : null;
  const outputError = typeof percentOutput === "string" ? percentOutput : "";

  const saveOutputToHistory = () => {
    if (!output) return;
    pushHistory({
      kind: "percent",
      label: `${mode.label}: ${output.headline}`,
      result: output.value,
    });
    showToast("Saved to history");
  };

  const copyFullBreakdown = () => {
    if (!output) return;
    const lines = [
      output.headline,
      `= ${output.value}`,
      "",
      ...output.rows.map((r) => `${r.label}: ${r.value}`),
      "",
      `Formula: ${output.formula}`,
    ];
    if (output.interpretation) lines.push("", output.interpretation);
    copyText(lines.join("\n"));
  };

  /* -------------------------------- Render ------------------------------- */
  return (
    <ToolShell title="Scientific & Percentage Calculator" onReset={reset} wide>
      <div className="pro-calc">
        <header className="pc-header">
          <div>
            <h2>Pro Calculator</h2>
            <p>
              Scientific math and a complete percentage toolkit in one place. Your
              history stays on this device.
            </p>
          </div>

          <div className="pc-tabs" role="tablist" aria-label="Calculator type">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "scientific"}
              className={tab === "scientific" ? "active" : ""}
              onClick={() => setTab("scientific")}
            >
              Scientific
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "percentage"}
              className={tab === "percentage" ? "active" : ""}
              onClick={() => setTab("percentage")}
            >
              Percentage
            </button>
          </div>
        </header>

        <div className="pc-layout">
          <section className="pc-main" aria-live="off">
            {tab === "scientific" ? (
              <>
                <div className="sci-bar">
                  <div className="angle-switch" aria-label="Angle mode">
                    {(["DEG", "RAD"] as AngleMode[]).map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={angleMode === m ? "active" : ""}
                        onClick={() => setAngleMode(m)}
                        aria-pressed={angleMode === m}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                  <div className="memory-row" aria-label="Memory">
                    {(["MC", "MR", "M+", "M−"] as const).map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => handleMemory(m)}
                        disabled={(m === "MC" || m === "MR") && memory === null}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="calculator-display">
                  <div className="display-meta">
                    <span className={`chip ${memory !== null ? "on" : ""}`}>
                      {memory !== null ? `M = ${formatResult(memory)}` : "M empty"}
                    </span>
                    <span className="chip">{angleMode}</span>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => copyText(mainDisplay)}
                      disabled={mainDisplay === "0" || mainDisplay === "…"}
                    >
                      Copy
                    </button>
                  </div>
                  <div className="expression-display" title={expression}>
                    {displayExpression}
                  </div>
                  <div className="result-display" aria-live="polite">
                    {mainDisplay}
                  </div>
                  {error && (
                    <p className="calculator-error" role="alert">
                      {error}
                    </p>
                  )}
                </div>

                <div className="calculator-grid">
                  {BUTTONS.flat().map((button, index) => {
                    const cls = [
                      "calc-button",
                      FUNCTIONS.has(button) ? "function-button" : "",
                      OPERATORS.has(button) ? "operator-button" : "",
                      UTILITY.has(button) ? "utility-button" : "",
                      button === "AC" || button === "⌫" ? "action-button" : "",
                      button === "=" ? "equals-button" : "",
                    ]
                      .filter(Boolean)
                      .join(" ");

                    return (
                      <button
                        key={`${button}-${index}`}
                        type="button"
                        className={cls}
                        onClick={() => handleButton(button)}
                        aria-label={
                          button === "⌫"
                            ? "Backspace"
                            : button === "AC"
                              ? "Clear all"
                              : button === "Ans"
                                ? "Previous answer"
                                : button === "±"
                                  ? "Toggle sign"
                                  : button
                        }
                      >
                        {button}
                      </button>
                    );
                  })}
                </div>

                <div className="calculator-footer">
                  <span>Type with your keyboard</span>
                  <span>Enter to calculate. Esc to clear.</span>
                </div>
              </>
            ) : (
              <>
                {/* -------- Percentage toolbar -------- */}
                <div className="pct-toolbar">
                  <div className="pct-search">
                    <input
                      type="text"
                      placeholder="Search tools…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                    {search && (
                      <button type="button" onClick={() => setSearch("")} aria-label="Clear search">
                        ×
                      </button>
                    )}
                  </div>
                  <div className="pct-settings">
                    <label>
                      <span>Currency</span>
                      <input
                        type="text"
                        maxLength={3}
                        value={currency}
                        onChange={(e) => setCurrency(e.target.value)}
                        list="currency-options"
                        aria-label="Currency symbol"
                      />
                      <datalist id="currency-options">
                        {QUICK_CURRENCIES.map((c) => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                    </label>
                    <label>
                      <span>Decimals</span>
                      <select
                        value={decimals}
                        onChange={(e) => setDecimals(Number(e.target.value))}
                      >
                        {[0, 2, 4, 6].map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                </div>

                {/* -------- Category filter -------- */}
                <div className="category-bar" role="tablist" aria-label="Percentage categories">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={category === "All"}
                    className={category === "All" ? "active" : ""}
                    onClick={() => setCategory("All")}
                  >
                    All
                  </button>
                  {CATEGORIES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="tab"
                      aria-selected={category === c}
                      className={category === c ? "active" : ""}
                      onClick={() => setCategory(c)}
                    >
                      {c}
                    </button>
                  ))}
                </div>

                {/* -------- Mode grid -------- */}
                {filteredModes.length === 0 ? (
                  <div className="mode-empty">
                    No tools match your search. Try a different keyword.
                  </div>
                ) : (
                  <div className="mode-grid">
                    {filteredModes.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        className={m.id === mode.id ? "active" : ""}
                        onClick={() => setModeId(m.id)}
                      >
                        <span className="mode-label">{m.label}</span>
                        <span className="mode-desc">{m.description}</span>
                      </button>
                    ))}
                  </div>
                )}

                {/* -------- Input card -------- */}
                <div className="pct-card">
                  <div className="pct-card-head">
                    <div>
                      <h3>{mode.label}</h3>
                      <p>{mode.description}</p>
                    </div>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={resetPercent}
                      disabled={mode.fields.every((f) => !getRaw(f))}
                    >
                      Clear fields
                    </button>
                  </div>

                  <div className="field-grid">
                    {mode.fields.map((field) => (
                      <label key={field.key} className="field">
                        <span>{field.label}</span>
                        {field.options ? (
                          <select
                            value={getRaw(field)}
                            onChange={(e) => setRaw(field, e.target.value)}
                          >
                            {field.options.map((o) => (
                              <option key={o.value} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        ) : field.type === "text" ? (
                          <div className="input-wrap">
                            <input
                              type="text"
                              autoComplete="off"
                              placeholder={field.placeholder}
                              value={getRaw(field)}
                              onChange={(e) => setRaw(field, e.target.value)}
                              title={field.hint}
                            />
                          </div>
                        ) : (
                          <div className="input-wrap">
                            <input
                              type="text"
                              inputMode="decimal"
                              autoComplete="off"
                              placeholder={field.placeholder}
                              value={getRaw(field)}
                              onChange={(e) =>
                                setRaw(field, sanitizeNumberInput(e.target.value))
                              }
                              title={field.hint}
                            />
                            {field.suffix && <i>{field.suffix}</i>}
                          </div>
                        )}
                      </label>
                    ))}
                  </div>

                  {mode.pctKey && (
                    <div className="quick-row">
                      <span>Quick rates</span>
                      <div>
                        {QUICK_PERCENTS.map((p) => {
                          const field = mode.fields.find((f) => f.key === mode.pctKey)!;
                          return (
                            <button
                              key={p}
                              type="button"
                              className={getRaw(field) === String(p) ? "active" : ""}
                              onClick={() => setRaw(field, String(p))}
                            >
                              {p}%
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* -------- Error -------- */}
                {outputError && (
                  <p className="calculator-error box" role="alert">
                    {outputError}
                  </p>
                )}

                {/* -------- Result -------- */}
                {output ? (
                  <div className={`pct-result ${output.tone ?? "neutral"}`}>
                    <div className="pct-result-head">
                      <div>
                        <span className="pct-result-label">{output.headline}</span>
                        <strong>{output.value}</strong>
                      </div>
                      <div className="pct-result-actions">
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => copyText(output.value)}
                        >
                          Copy value
                        </button>
                        <button
                          type="button"
                          className="ghost"
                          onClick={copyFullBreakdown}
                        >
                          Copy breakdown
                        </button>
                        <button
                          type="button"
                          className="solid"
                          onClick={saveOutputToHistory}
                        >
                          Save
                        </button>
                      </div>
                    </div>

                    {output.bar && (
                      <div className="pct-visual">
                        <div className="pct-visual-track">
                          <div
                            className={`pct-visual-fill ${output.bar.tone ?? "neutral"}`}
                            style={{
                              width: `${Math.max(0, Math.min(100, output.bar.percent))}%`,
                            }}
                          />
                        </div>
                        <span className="pct-visual-label">{output.bar.label}</span>
                      </div>
                    )}

                    <ul className="pct-rows">
                      {output.rows.map((row) => (
                        <li key={row.label}>
                          <span>{row.label}</span>
                          <b title={row.hint}>{row.value}</b>
                        </li>
                      ))}
                    </ul>

                    {output.steps && output.steps.length > 0 && (
                      <details className="pct-steps">
                        <summary>Step-by-step breakdown</summary>
                        <ol>
                          {output.steps.map((s, i) => (
                            <li key={i}>{s}</li>
                          ))}
                        </ol>
                      </details>
                    )}

                    {output.interpretation && (
                      <p className="pct-interpretation">{output.interpretation}</p>
                    )}

                    <code className="pct-formula">{output.formula}</code>
                  </div>
                ) : (
                  !outputError && (
                    <div className="pct-empty">
                      Fill in the fields above and your answer appears here instantly.
                    </div>
                  )
                )}
              </>
            )}
          </section>

          {/* -------- History sidebar -------- */}
          <aside className="pc-history" aria-label="History">
            <div className="history-head">
              <h3>History</h3>
              <button
                type="button"
                className="link-btn"
                onClick={clearHistory}
                disabled={history.length === 0}
              >
                Clear
              </button>
            </div>

            {history.length === 0 ? (
              <p className="history-empty">
                Your calculations will be saved here. Tap one to reuse it.
              </p>
            ) : (
              <ul>
                {history.map((item) => (
                  <li key={item.id}>
                    <button type="button" onClick={() => restoreHistory(item)}>
                      <span className="h-kind">
                        {item.kind === "calc" ? "Scientific" : "Percentage"}
                      </span>
                      <span className="h-label">{item.label}</span>
                      <span className="h-result">{item.result}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>

        {toast && (
          <div className="toast" role="status">
            {toast}
          </div>
        )}
      </div>

      <style jsx>{`
        .pro-calc {
          --brand: #ff5a1f;
          --brand-dark: #e64a14;
          --brand-soft: rgba(255, 90, 31, 0.1);
          --brand-line: rgba(255, 90, 31, 0.28);
          --brand-grad: linear-gradient(135deg, #ff5a1f 0%, #e64a14 100%);
          --up: #16a34a;
          --up-soft: rgba(22, 163, 74, 0.08);
          --down: #dc2626;
          --down-soft: rgba(220, 38, 38, 0.07);
          position: relative;
          width: 100%;
          max-width: 1080px;
          margin: 0 auto;
          padding: 26px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 22px;
          background: var(--card, #ffffff);
          color: var(--foreground, #171717);
          box-shadow: 0 24px 60px -32px rgba(230, 74, 20, 0.35);
        }

        .pro-calc button,
        .pro-calc input,
        .pro-calc select {
          font-family: inherit;
        }

        .pro-calc button:focus-visible,
        .pro-calc input:focus-visible,
        .pro-calc select:focus-visible {
          outline: 2px solid var(--brand);
          outline-offset: 2px;
        }

        /* header */
        .pc-header {
          display: flex;
          flex-wrap: wrap;
          justify-content: space-between;
          align-items: center;
          gap: 16px;
          margin-bottom: 22px;
        }

        .pc-header h2 {
          margin: 0;
          font-size: 24px;
          font-weight: 800;
          letter-spacing: -0.4px;
        }

        .pc-header p {
          margin: 5px 0 0;
          max-width: 460px;
          color: var(--muted-foreground, #6b7280);
          font-size: 13px;
          line-height: 1.5;
        }

        .pc-tabs {
          display: flex;
          padding: 4px;
          border-radius: 12px;
          background: var(--muted, #f3f4f6);
        }

        .pc-tabs button {
          border: 0;
          border-radius: 9px;
          padding: 9px 18px;
          background: transparent;
          color: var(--foreground, #333);
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.15s, color 0.15s;
        }

        .pc-tabs button.active {
          color: #fff;
          background: var(--brand-grad);
          box-shadow: 0 6px 14px -6px rgba(230, 74, 20, 0.7);
        }

        /* layout */
        .pc-layout {
          display: grid;
          grid-template-columns: minmax(0, 1fr);
          gap: 22px;
        }

        @media (min-width: 940px) {
          .pc-layout {
            grid-template-columns: minmax(0, 1fr) 300px;
          }
        }

        .pc-main {
          min-width: 0;
          max-width: 660px;
          width: 100%;
          margin: 0 auto;
        }

        /* scientific bar */
        .sci-bar {
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 10px;
          margin-bottom: 12px;
        }

        .angle-switch,
        .memory-row {
          display: flex;
          gap: 4px;
          padding: 4px;
          border-radius: 10px;
          background: var(--muted, #f3f4f6);
        }

        .angle-switch button,
        .memory-row button {
          border: 0;
          border-radius: 7px;
          padding: 7px 11px;
          background: transparent;
          color: var(--foreground, #333);
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.15s, color 0.15s;
        }

        .angle-switch button.active {
          color: #fff;
          background: var(--brand);
        }

        .memory-row button:hover:not(:disabled) {
          background: var(--brand-soft);
          color: var(--brand-dark);
        }

        .memory-row button:disabled {
          opacity: 0.4;
          cursor: not-allowed;
        }

        /* display */
        .calculator-display {
          min-height: 150px;
          display: flex;
          flex-direction: column;
          justify-content: flex-end;
          align-items: flex-end;
          padding: 16px 18px 18px;
          margin-bottom: 14px;
          border-radius: 16px;
          background: var(--muted, #f5f6f8);
          border: 1px solid var(--border, #e5e7eb);
          overflow: hidden;
        }

        .display-meta {
          width: 100%;
          display: flex;
          align-items: center;
          gap: 6px;
          margin-bottom: auto;
        }

        .chip {
          padding: 3px 9px;
          border-radius: 999px;
          background: var(--background, #fff);
          border: 1px solid var(--border, #e5e7eb);
          color: var(--muted-foreground, #777);
          font-size: 11px;
          font-weight: 700;
        }

        .chip.on {
          color: var(--brand-dark);
          border-color: var(--brand-line);
          background: var(--brand-soft);
        }

        .link-btn {
          margin-left: auto;
          border: 0;
          background: transparent;
          color: var(--brand-dark);
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
        }

        .link-btn:disabled {
          opacity: 0.4;
          cursor: not-allowed;
        }

        .expression-display {
          width: 100%;
          min-height: 24px;
          margin-top: 10px;
          text-align: right;
          color: var(--muted-foreground, #777);
          font-size: 17px;
          overflow-wrap: anywhere;
        }

        .result-display {
          max-width: 100%;
          margin-top: 6px;
          font-size: clamp(30px, 6vw, 44px);
          font-weight: 800;
          letter-spacing: -0.5px;
          text-align: right;
          overflow-wrap: anywhere;
        }

        .calculator-error {
          width: 100%;
          margin: 8px 0 0;
          color: #dc2626;
          font-size: 12px;
          text-align: right;
        }

        .calculator-error.box {
          padding: 12px 14px;
          margin: 14px 0 0;
          border-radius: 12px;
          background: rgba(220, 38, 38, 0.08);
          text-align: left;
          font-size: 13px;
        }

        /* keypad */
        .calculator-grid {
          display: grid;
          grid-template-columns: repeat(5, minmax(0, 1fr));
          gap: 9px;
        }

        .calc-button {
          min-height: 52px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 12px;
          background: var(--background, #fff);
          color: var(--foreground, #222);
          font-size: 17px;
          font-weight: 650;
          cursor: pointer;
          transition: background 0.15s, border-color 0.15s, transform 0.12s;
        }

        .calc-button:hover {
          border-color: var(--brand);
          background: var(--muted, #f8f8f8);
        }

        .calc-button:active {
          transform: scale(0.96);
        }

        .function-button {
          color: var(--brand-dark);
          background: var(--brand-soft);
          border-color: var(--brand-line);
          font-size: 14px;
        }

        .utility-button {
          background: var(--muted, #f5f6f8);
          font-size: 16px;
        }

        .operator-button {
          color: var(--brand-dark);
          background: var(--brand-soft);
          border-color: var(--brand-line);
          font-size: 22px;
        }

        .action-button {
          color: #b42318;
          background: rgba(220, 38, 38, 0.08);
          border-color: rgba(220, 38, 38, 0.22);
          font-size: 15px;
        }

        .equals-button {
          color: #fff;
          background: var(--brand-grad);
          border-color: var(--brand-dark);
          font-size: 24px;
          box-shadow: 0 8px 18px -8px rgba(230, 74, 20, 0.8);
        }

        .equals-button:hover {
          background: var(--brand-dark);
          border-color: var(--brand-dark);
        }

        .calculator-footer {
          display: flex;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 8px;
          margin-top: 14px;
          color: var(--muted-foreground, #777);
          font-size: 11px;
        }

        /* percentage toolbar */
        .pct-toolbar {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          align-items: center;
          margin-bottom: 14px;
        }

        .pct-search {
          position: relative;
          flex: 1 1 220px;
          min-width: 0;
        }

        .pct-search input {
          width: 100%;
          height: 42px;
          padding: 0 36px 0 14px;
          border: 1px solid var(--border, #d8dce2);
          border-radius: 11px;
          background: var(--background, #fff);
          color: var(--foreground, #171717);
          font-size: 14px;
        }

        .pct-search input:focus {
          border-color: var(--brand);
          box-shadow: 0 0 0 4px var(--brand-soft);
          outline: none;
        }

        .pct-search button {
          position: absolute;
          top: 50%;
          right: 8px;
          transform: translateY(-50%);
          width: 24px;
          height: 24px;
          border: 0;
          border-radius: 50%;
          background: var(--muted, #f3f4f6);
          color: var(--muted-foreground, #666);
          font-size: 16px;
          line-height: 1;
          cursor: pointer;
        }

        .pct-settings {
          display: flex;
          gap: 10px;
        }

        .pct-settings label {
          display: flex;
          flex-direction: column;
          gap: 4px;
          font-size: 11px;
          font-weight: 700;
          color: var(--muted-foreground, #6b7280);
        }

        .pct-settings input {
          width: 64px;
          height: 38px;
          padding: 0 10px;
          border: 1px solid var(--border, #d8dce2);
          border-radius: 10px;
          background: var(--background, #fff);
          color: var(--foreground, #171717);
          font-size: 14px;
          font-weight: 700;
          text-align: center;
        }

        .pct-settings select {
          width: 70px;
          height: 38px;
          padding: 0 8px;
          border: 1px solid var(--border, #d8dce2);
          border-radius: 10px;
          background: var(--background, #fff);
          color: var(--foreground, #171717);
          font-size: 14px;
          font-weight: 700;
        }

        .pct-settings input:focus,
        .pct-settings select:focus {
          border-color: var(--brand);
          box-shadow: 0 0 0 4px var(--brand-soft);
          outline: none;
        }

        /* category bar */
        .category-bar {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
          margin-bottom: 14px;
        }

        .category-bar button {
          padding: 7px 13px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 999px;
          background: var(--background, #fff);
          color: var(--foreground, #222);
          font-size: 12px;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.15s, border-color 0.15s;
        }

        .category-bar button:hover {
          border-color: var(--brand);
        }

        .category-bar button.active {
          color: #fff;
          background: var(--brand-grad);
          border-color: var(--brand-dark);
        }

        /* mode grid */
        .mode-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
          gap: 8px;
          margin-bottom: 16px;
        }

        .mode-grid button {
          display: flex;
          flex-direction: column;
          gap: 3px;
          padding: 12px 14px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 12px;
          background: var(--background, #fff);
          color: var(--foreground, #222);
          text-align: left;
          cursor: pointer;
          transition: border-color 0.15s, background 0.15s, transform 0.12s;
        }

        .mode-grid button:hover {
          border-color: var(--brand);
          transform: translateY(-1px);
        }

        .mode-grid button.active {
          color: #fff;
          border-color: var(--brand-dark);
          background: var(--brand-grad);
          box-shadow: 0 8px 18px -10px rgba(230, 74, 20, 0.8);
        }

        .mode-label {
          font-size: 13px;
          font-weight: 750;
        }

        .mode-desc {
          font-size: 11px;
          line-height: 1.35;
          opacity: 0.7;
        }

        .mode-grid button.active .mode-desc {
          opacity: 0.85;
        }

        .mode-empty {
          margin-bottom: 16px;
          padding: 22px;
          border: 1px dashed var(--border, #d8dce2);
          border-radius: 14px;
          color: var(--muted-foreground, #6b7280);
          font-size: 13px;
          text-align: center;
        }

        /* input card */
        .pct-card {
          padding: 18px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 16px;
          background: var(--muted, #f8f9fa);
        }

        .pct-card-head {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 12px;
          margin-bottom: 16px;
        }

        .pct-card-head h3 {
          margin: 0;
          font-size: 17px;
          font-weight: 750;
        }

        .pct-card-head p {
          margin: 4px 0 0;
          color: var(--muted-foreground, #6b7280);
          font-size: 13px;
          line-height: 1.45;
        }

        .field-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
          gap: 12px;
        }

        .field {
          display: flex;
          flex-direction: column;
          gap: 6px;
          font-size: 12px;
          font-weight: 700;
          color: var(--muted-foreground, #555);
        }

        .input-wrap {
          position: relative;
        }

        .input-wrap i {
          position: absolute;
          top: 50%;
          right: 14px;
          transform: translateY(-50%);
          color: var(--brand-dark);
          font-style: normal;
          font-weight: 800;
          pointer-events: none;
        }

        .field input,
        .field select {
          width: 100%;
          height: 48px;
          padding: 0 14px;
          border: 1px solid var(--border, #d8dce2);
          border-radius: 11px;
          background: var(--background, #fff);
          color: var(--foreground, #171717);
          font-size: 17px;
          font-weight: 650;
          transition: border-color 0.15s, box-shadow 0.15s;
        }

        .field input:focus,
        .field select:focus {
          border-color: var(--brand);
          box-shadow: 0 0 0 4px var(--brand-soft);
          outline: none;
        }

        .field select {
          font-size: 14px;
        }

        .quick-row {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 10px;
          margin-top: 14px;
          color: var(--muted-foreground, #6b7280);
          font-size: 12px;
          font-weight: 700;
        }

        .quick-row div {
          display: flex;
          flex-wrap: wrap;
          gap: 6px;
        }

        .quick-row button {
          padding: 6px 11px;
          border: 1px solid var(--brand-line);
          border-radius: 999px;
          background: var(--brand-soft);
          color: var(--brand-dark);
          font-size: 12px;
          font-weight: 750;
          cursor: pointer;
          transition: background 0.15s, color 0.15s;
        }

        .quick-row button.active,
        .quick-row button:hover {
          color: #fff;
          background: var(--brand);
          border-color: var(--brand);
        }

        /* result */
        .pct-empty {
          margin-top: 14px;
          padding: 22px;
          border: 1px dashed var(--border, #d8dce2);
          border-radius: 14px;
          color: var(--muted-foreground, #6b7280);
          font-size: 13px;
          text-align: center;
        }

        .pct-result {
          margin-top: 14px;
          padding: 20px;
          border: 1px solid var(--brand-line);
          border-radius: 16px;
          background: linear-gradient(180deg, var(--brand-soft), rgba(255, 90, 31, 0.02));
          animation: pct-fade 0.3s ease;
        }

        .pct-result.up {
          border-color: rgba(22, 163, 74, 0.35);
          background: linear-gradient(180deg, var(--up-soft), rgba(22, 163, 74, 0.01));
        }

        .pct-result.down {
          border-color: rgba(220, 38, 38, 0.3);
          background: linear-gradient(180deg, var(--down-soft), rgba(220, 38, 38, 0.01));
        }

        @keyframes pct-fade {
          from {
            opacity: 0;
            transform: translateY(6px);
          }
          to {
            opacity: 1;
            transform: none;
          }
        }

        .pct-result-head {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 14px;
          flex-wrap: wrap;
        }

        .pct-result-label {
          display: block;
          color: var(--muted-foreground, #555);
          font-size: 13px;
          font-weight: 700;
        }

        .pct-result strong {
          display: block;
          margin-top: 4px;
          font-size: clamp(30px, 6.5vw, 44px);
          font-weight: 800;
          letter-spacing: -0.6px;
          color: var(--brand-dark);
          overflow-wrap: anywhere;
        }

        .pct-result.up strong {
          color: #15803d;
        }

        .pct-result.down strong {
          color: #b91c1c;
        }

        .pct-result-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .pct-result-actions button {
          height: 36px;
          padding: 0 12px;
          border-radius: 9px;
          font-size: 12px;
          font-weight: 750;
          cursor: pointer;
          transition: background 0.15s, border-color 0.15s;
        }

        .pct-result-actions .ghost {
          border: 1px solid var(--brand-line);
          background: var(--background, #fff);
          color: var(--brand-dark);
        }

        .pct-result-actions .ghost:hover {
          background: var(--brand-soft);
        }

        .pct-result-actions .solid {
          border: 1px solid var(--brand-dark);
          background: var(--brand-grad);
          color: #fff;
        }

        .pct-result-actions .solid:hover {
          background: var(--brand-dark);
        }

        /* visual bar */
        .pct-visual {
          display: flex;
          align-items: center;
          gap: 10px;
          margin: 16px 0;
        }

        .pct-visual-track {
          flex: 1;
          height: 10px;
          border-radius: 999px;
          background: var(--muted, #f3f4f6);
          overflow: hidden;
        }

        .pct-visual-fill {
          height: 100%;
          border-radius: 999px;
          background: var(--brand-grad);
          transition: width 0.4s ease;
        }

        .pct-visual-fill.up {
          background: linear-gradient(90deg, #22c55e, #16a34a);
        }

        .pct-visual-fill.down {
          background: linear-gradient(90deg, #ef4444, #dc2626);
        }

        .pct-visual-label {
          font-size: 12px;
          font-weight: 750;
          color: var(--muted-foreground, #555);
          min-width: 64px;
          text-align: right;
        }

        /* rows */
        .pct-rows {
          margin: 0;
          padding: 0;
          list-style: none;
        }

        .pct-rows li {
          display: flex;
          justify-content: space-between;
          gap: 12px;
          padding: 9px 0;
          border-top: 1px solid var(--border, rgba(0, 0, 0, 0.08));
          font-size: 14px;
        }

        .pct-rows li span {
          color: var(--muted-foreground, #666);
        }

        .pct-rows li b {
          font-weight: 750;
          overflow-wrap: anywhere;
          text-align: right;
        }

        /* steps */
        .pct-steps {
          margin-top: 14px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 11px;
          background: var(--background, #fff);
        }

        .pct-steps summary {
          padding: 11px 14px;
          font-size: 13px;
          font-weight: 700;
          color: var(--brand-dark);
          cursor: pointer;
          list-style: none;
          display: flex;
          align-items: center;
          gap: 6px;
        }

        .pct-steps summary::-webkit-details-marker {
          display: none;
        }

        .pct-steps summary::before {
          content: "▸";
          font-size: 10px;
          transition: transform 0.15s;
        }

        .pct-steps[open] summary::before {
          transform: rotate(90deg);
        }

        .pct-steps ol {
          margin: 0;
          padding: 0 18px 14px 34px;
          display: flex;
          flex-direction: column;
          gap: 6px;
        }

        .pct-steps li {
          font-size: 13px;
          line-height: 1.5;
          color: var(--muted-foreground, #555);
          overflow-wrap: anywhere;
        }

        .pct-interpretation {
          margin: 14px 0 0;
          padding: 11px 14px;
          border-radius: 10px;
          background: var(--brand-soft);
          color: var(--brand-dark);
          font-size: 13px;
          font-weight: 650;
          line-height: 1.5;
        }

        .pct-formula {
          display: block;
          margin-top: 12px;
          padding: 10px 12px;
          border-radius: 10px;
          background: var(--background, #fff);
          border: 1px solid var(--border, #e5e7eb);
          color: var(--muted-foreground, #555);
          font-size: 12px;
          overflow-wrap: anywhere;
          white-space: pre-wrap;
        }

        /* history */
        .pc-history {
          min-width: 0;
          padding: 16px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 16px;
          background: var(--muted, #f8f9fa);
          max-height: 640px;
          display: flex;
          flex-direction: column;
        }

        .history-head {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: 10px;
        }

        .history-head h3 {
          margin: 0;
          font-size: 15px;
          font-weight: 750;
        }

        .history-empty {
          margin: 8px 0 0;
          color: var(--muted-foreground, #777);
          font-size: 13px;
          line-height: 1.5;
        }

        .pc-history ul {
          margin: 0;
          padding: 0;
          list-style: none;
          overflow-y: auto;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .pc-history li button {
          width: 100%;
          display: flex;
          flex-direction: column;
          gap: 2px;
          padding: 10px 12px;
          border: 1px solid var(--border, #e5e7eb);
          border-radius: 11px;
          background: var(--background, #fff);
          color: var(--foreground, #222);
          text-align: right;
          cursor: pointer;
          transition: border-color 0.15s;
        }

        .pc-history li button:hover {
          border-color: var(--brand);
        }

        .h-kind {
          align-self: flex-start;
          color: var(--brand-dark);
          font-size: 11px;
          font-weight: 750;
        }

        .h-label {
          color: var(--muted-foreground, #777);
          font-size: 12px;
          overflow-wrap: anywhere;
        }

        .h-result {
          font-size: 17px;
          font-weight: 800;
          overflow-wrap: anywhere;
        }

        /* toast */
        .toast {
          position: fixed;
          left: 50%;
          bottom: 28px;
          transform: translateX(-50%);
          padding: 10px 18px;
          border-radius: 999px;
          background: #1f1f1f;
          color: #fff;
          font-size: 13px;
          font-weight: 650;
          box-shadow: 0 12px 30px -10px rgba(0, 0, 0, 0.5);
          z-index: 50;
        }

        @media (max-width: 520px) {
          .pro-calc {
            padding: 14px;
            border-radius: 16px;
          }

          .calculator-grid {
            gap: 6px;
          }

          .calc-button {
            min-height: 47px;
            border-radius: 10px;
            font-size: 15px;
          }

          .function-button,
          .action-button {
            font-size: 12px;
          }

          .calculator-footer {
            flex-direction: column;
          }

          .pc-tabs {
            width: 100%;
          }

          .pc-tabs button {
            flex: 1;
          }

          .mode-grid {
            grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
          }

          .pct-result-head {
            flex-direction: column;
          }

          .pct-result-actions {
            width: 100%;
          }

          .pct-result-actions button {
            flex: 1;
          }
        }

        @media (prefers-reduced-motion: reduce) {
          .pro-calc * {
            transition: none !important;
            animation: none !important;
          }
        }
      `}</style>
    </ToolShell>
  );
}