"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Data model                                                          */
/* ------------------------------------------------------------------ */

type Unit = {
  id: string;
  name: string;
  symbol: string;
  /** Linear units: value in base = value * factor */
  factor?: number;
  /** Non-linear units (temperature, fuel economy) */
  toBase?: (v: number) => number;
  fromBase?: (b: number) => number;
};

type Category =
  | "Length" | "Mass" | "Temperature" | "Volume" | "Area" | "Speed" | "Data"
  | "Time" | "Energy" | "Pressure" | "Power" | "Angle" | "Fuel economy";

type CategoryDef = { base: string; hint: string; defaultFrom: string; defaultTo: string; units: Unit[] };

const U = (id: string, name: string, symbol: string, factor: number): Unit => ({ id, name, symbol, factor });

const CATEGORIES: Record<Category, CategoryDef> = {
  Length: {
    base: "meter", hint: "Metric, imperial and nautical distances.", defaultFrom: "m", defaultTo: "ft",
    units: [
      U("nm", "Nanometers", "nm", 1e-9), U("um", "Micrometers", "µm", 1e-6), U("mm", "Millimeters", "mm", 0.001),
      U("cm", "Centimeters", "cm", 0.01), U("m", "Meters", "m", 1), U("km", "Kilometers", "km", 1000),
      U("in", "Inches", "in", 0.0254), U("ft", "Feet", "ft", 0.3048), U("yd", "Yards", "yd", 0.9144),
      U("mi", "Miles", "mi", 1609.344), U("nmi", "Nautical miles", "nmi", 1852),
    ],
  },
  Mass: {
    base: "kilogram", hint: "Metric, avoirdupois and ton variants.", defaultFrom: "kg", defaultTo: "lb",
    units: [
      U("ug", "Micrograms", "µg", 1e-9), U("mg", "Milligrams", "mg", 1e-6), U("g", "Grams", "g", 0.001),
      U("kg", "Kilograms", "kg", 1), U("t", "Metric tonnes", "t", 1000), U("oz", "Ounces", "oz", 0.028349523125),
      U("lb", "Pounds", "lb", 0.45359237), U("st", "Stones", "st", 6.35029318),
      U("ston", "Short tons (US)", "short ton", 907.18474), U("lton", "Long tons (UK)", "long ton", 1016.0469088),
    ],
  },
  Temperature: {
    base: "kelvin", hint: "Checked against absolute zero.", defaultFrom: "c", defaultTo: "f",
    units: [
      { id: "c", name: "Celsius", symbol: "°C", toBase: (v) => v + 273.15, fromBase: (b) => b - 273.15 },
      { id: "f", name: "Fahrenheit", symbol: "°F", toBase: (v) => ((v - 32) * 5) / 9 + 273.15, fromBase: (b) => ((b - 273.15) * 9) / 5 + 32 },
      { id: "k", name: "Kelvin", symbol: "K", toBase: (v) => v, fromBase: (b) => b },
      { id: "r", name: "Rankine", symbol: "°R", toBase: (v) => (v * 5) / 9, fromBase: (b) => (b * 9) / 5 },
    ],
  },
  Volume: {
    base: "liter", hint: "Metric plus US customary and UK gallon.", defaultFrom: "l", defaultTo: "cup",
    units: [
      U("ml", "Milliliters", "mL", 0.001), U("l", "Liters", "L", 1), U("m3", "Cubic meters", "m³", 1000),
      U("tsp", "US teaspoons", "tsp (US)", 0.00492892159375), U("tbsp", "US tablespoons", "tbsp (US)", 0.01478676478125),
      U("floz", "US fluid ounces", "fl oz (US)", 0.0295735295625), U("cup", "US cups", "cup (US)", 0.2365882365),
      U("pt", "US pints", "pt (US)", 0.473176473), U("qt", "US quarts", "qt (US)", 0.946352946),
      U("gal", "US gallons", "gal (US)", 3.785411784), U("galuk", "UK gallons", "gal (UK)", 4.54609),
    ],
  },
  Area: {
    base: "square meter", hint: "Land, floor and surface area.", defaultFrom: "m2", defaultTo: "ft2",
    units: [
      U("mm2", "Square millimeters", "mm²", 1e-6), U("cm2", "Square centimeters", "cm²", 1e-4),
      U("m2", "Square meters", "m²", 1), U("ha", "Hectares", "ha", 10000), U("km2", "Square kilometers", "km²", 1e6),
      U("in2", "Square inches", "in²", 0.00064516), U("ft2", "Square feet", "ft²", 0.09290304),
      U("yd2", "Square yards", "yd²", 0.83612736), U("ac", "Acres", "ac", 4046.8564224),
      U("mi2", "Square miles", "mi²", 2589988.110336),
    ],
  },
  Speed: {
    base: "meter per second", hint: "Road, sea and physics speeds.", defaultFrom: "kmh", defaultTo: "mph",
    units: [
      U("ms", "Meters per second", "m/s", 1), U("kmh", "Kilometers per hour", "km/h", 1 / 3.6),
      U("mph", "Miles per hour", "mph", 0.44704), U("fts", "Feet per second", "ft/s", 0.3048),
      U("kn", "Knots", "kn", 1852 / 3600), U("mach", "Mach (sea level, 15 °C)", "Mach", 340.29),
      U("c", "Speed of light", "c", 299792458),
    ],
  },
  Data: {
    base: "bit", hint: "Decimal (1000) and binary (1024) sizes.", defaultFrom: "gb", defaultTo: "gib",
    units: [
      U("bit", "Bits", "bit", 1), U("b", "Bytes", "B", 8),
      U("kbit", "Kilobits", "kbit", 1e3), U("mbit", "Megabits", "Mbit", 1e6), U("gbit", "Gigabits", "Gbit", 1e9),
      U("kb", "Kilobytes (decimal)", "kB", 8e3), U("mb", "Megabytes (decimal)", "MB", 8e6),
      U("gb", "Gigabytes (decimal)", "GB", 8e9), U("tb", "Terabytes (decimal)", "TB", 8e12),
      U("pb", "Petabytes (decimal)", "PB", 8e15),
      U("kib", "Kibibytes (binary)", "KiB", 8 * 1024), U("mib", "Mebibytes (binary)", "MiB", 8 * 1024 ** 2),
      U("gib", "Gibibytes (binary)", "GiB", 8 * 1024 ** 3), U("tib", "Tebibytes (binary)", "TiB", 8 * 1024 ** 4),
      U("pib", "Pebibytes (binary)", "PiB", 8 * 1024 ** 5),
    ],
  },
  Time: {
    base: "second", hint: "Months and years use calendar averages.", defaultFrom: "h", defaultTo: "min",
    units: [
      U("ms", "Milliseconds", "ms", 0.001), U("s", "Seconds", "s", 1), U("min", "Minutes", "min", 60),
      U("h", "Hours", "h", 3600), U("d", "Days", "d", 86400), U("wk", "Weeks", "wk", 604800),
      U("mo", "Months (average)", "mo", 2629746), U("yr", "Years (average)", "yr", 31556952),
    ],
  },
  Energy: {
    base: "joule", hint: "Food, electrical and heat energy.", defaultFrom: "kcal", defaultTo: "kj",
    units: [
      U("j", "Joules", "J", 1), U("kj", "Kilojoules", "kJ", 1000), U("cal", "Calories (thermochemical)", "cal", 4.184),
      U("kcal", "Kilocalories", "kcal", 4184), U("wh", "Watt-hours", "Wh", 3600), U("kwh", "Kilowatt-hours", "kWh", 3.6e6),
      U("btu", "BTU (IT)", "BTU", 1055.05585262), U("ftlbf", "Foot-pounds force", "ft·lbf", 1.3558179483314004),
      U("ev", "Electronvolts", "eV", 1.602176634e-19),
    ],
  },
  Pressure: {
    base: "pascal", hint: "Weather, tyre and engineering pressure.", defaultFrom: "bar", defaultTo: "psi",
    units: [
      U("pa", "Pascals", "Pa", 1), U("kpa", "Kilopascals", "kPa", 1000), U("bar", "Bar", "bar", 1e5),
      U("atm", "Standard atmospheres", "atm", 101325), U("psi", "Pounds per square inch", "psi", 6894.757293168),
      U("mmhg", "Millimeters of mercury", "mmHg", 133.322387415), U("inhg", "Inches of mercury", "inHg", 3386.389),
    ],
  },
  Power: {
    base: "watt", hint: "Electrical and engine power.", defaultFrom: "hp", defaultTo: "kw",
    units: [
      U("w", "Watts", "W", 1), U("kw", "Kilowatts", "kW", 1000), U("mw", "Megawatts", "MW", 1e6),
      U("hp", "Horsepower (mechanical)", "hp", 745.6998715822702), U("ps", "Horsepower (metric)", "PS", 735.49875),
      U("btuh", "BTU per hour", "BTU/h", 0.2930710701722222),
    ],
  },
  Angle: {
    base: "degree", hint: "Full turns, radians and fine arc units.", defaultFrom: "deg", defaultTo: "rad",
    units: [
      U("deg", "Degrees", "°", 1), U("rad", "Radians", "rad", 180 / Math.PI), U("grad", "Gradians", "grad", 0.9),
      U("turn", "Turns", "turn", 360), U("arcmin", "Arcminutes", "′", 1 / 60), U("arcsec", "Arcseconds", "″", 1 / 3600),
    ],
  },
  "Fuel economy": {
    base: "kilometer per liter", hint: "Distance per fuel, or fuel per distance.", defaultFrom: "l100", defaultTo: "mpgus",
    units: [
      U("kml", "Kilometers per liter", "km/L", 1),
      { id: "l100", name: "Liters per 100 km", symbol: "L/100km", toBase: (v) => 100 / v, fromBase: (b) => 100 / b },
      U("mpgus", "Miles per gallon (US)", "mpg (US)", 1.609344 / 3.785411784),
      U("mpguk", "Miles per gallon (UK)", "mpg (UK)", 1.609344 / 4.54609),
    ],
  },
};

const CATEGORY_NAMES = Object.keys(CATEGORIES) as Category[];
const TAB_SYMBOL: Record<Category, string> = {
  Length: "m", Mass: "kg", Temperature: "°C", Volume: "L", Area: "m²", Speed: "m/s", Data: "GB",
  Time: "s", Energy: "J", Pressure: "Pa", Power: "W", Angle: "°", "Fuel economy": "mpg",
};

/* ------------------------------------------------------------------ */
/* Pure helpers                                                        */
/* ------------------------------------------------------------------ */

const toBase = (v: number, u: Unit) => (u.toBase ? u.toBase(v) : v * (u.factor ?? 1));
const fromBase = (b: number, u: Unit) => (u.fromBase ? u.fromBase(b) : b / (u.factor ?? 1));
/** Removes binary floating point noise such as 212.00000000000006 */
const clean = (n: number) => (Number.isFinite(n) ? Number(n.toPrecision(15)) : n);
const convert = (v: number, from: Unit, to: Unit) => clean(fromBase(toBase(v, from), to));

const NUMBER_PATTERN = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
/** Accepts 12, -3.5, .5, 1e6 and values with commas, spaces or underscores. */
const parseAmount = (raw: string): number | null => {
  const s = raw.trim().replace(/[,\s_]/g, "");
  if (!s || !NUMBER_PATTERN.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

type Notation = "auto" | "scientific";

const formatNumber = (n: number, sig: number, notation: Notation, grouping: boolean) => {
  if (!Number.isFinite(n)) return "—";
  if (Object.is(n, -0) || n === 0) return "0";
  const rounded = Number(n.toPrecision(sig));
  const abs = Math.abs(rounded);
  if (notation === "scientific" || abs < 1e-6 || abs >= 1e15) return rounded.toExponential().replace("e+", "e");
  return new Intl.NumberFormat("en-US", { maximumSignificantDigits: sig, useGrouping: grouping }).format(rounded);
};

const validate = (category: Category, base: number): string => {
  if (!Number.isFinite(base)) return "That value is outside the range this tool can convert.";
  if (category === "Temperature" && base < -1e-9) return "Temperatures below absolute zero cannot be converted.";
  if (category === "Fuel economy" && !(base > 0)) return "Fuel economy must be greater than zero.";
  return "";
};

/* ------------------------------------------------------------------ */
/* Persistence                                                         */
/* ------------------------------------------------------------------ */

type Pin = { id: string; category: Category; amount: string; from: string; to: string; label: string };
type Stored = { category: Category; amount: string; from: string; to: string; sig: number; notation: Notation; grouping: boolean; pins: Pin[] };
const STORAGE_KEY = "unit-converter-pro:v2";
const PRECISIONS = [4, 6, 8, 10, 12, 15];
const MAX_PINS = 12;
const QUICK_VALUES = ["1", "10", "100", "1000"];

const unitById = (category: Category, id: string) => CATEGORIES[category].units.find((u) => u.id === id);

const readStored = (): Partial<Stored> | null => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Partial<Stored>) : null;
  } catch {
    return null;
  }
};

/* ------------------------------------------------------------------ */
/* Component                                                           */
/* ------------------------------------------------------------------ */

export default function UnitConverter() {
  const [category, setCategory] = useState<Category>("Length");
  const [amount, setAmount] = useState("1");
  const [fromId, setFromId] = useState(CATEGORIES.Length.defaultFrom);
  const [toId, setToId] = useState(CATEGORIES.Length.defaultTo);
  const [sig, setSig] = useState(10);
  const [notation, setNotation] = useState<Notation>("auto");
  const [grouping, setGrouping] = useState(true);
  const [pins, setPins] = useState<Pin[]>([]);
  const [filter, setFilter] = useState("");
  const [notice, setNotice] = useState("");
  const [ready, setReady] = useState(false);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* Restore saved state after mount (avoids SSR/hydration mismatch). */
  useEffect(() => {
    const saved = readStored();
    if (saved) {
      const cat = saved.category && saved.category in CATEGORIES ? saved.category : "Length";
      const def = CATEGORIES[cat];
      setCategory(cat);
      setFromId(saved.from && unitById(cat, saved.from) ? saved.from : def.defaultFrom);
      setToId(saved.to && unitById(cat, saved.to) ? saved.to : def.defaultTo);
      if (typeof saved.amount === "string") setAmount(saved.amount);
      if (typeof saved.sig === "number" && PRECISIONS.includes(saved.sig)) setSig(saved.sig);
      if (saved.notation === "auto" || saved.notation === "scientific") setNotation(saved.notation);
      if (typeof saved.grouping === "boolean") setGrouping(saved.grouping);
      if (Array.isArray(saved.pins)) {
        setPins(
          saved.pins
            .filter((p) => p && p.category in CATEGORIES && unitById(p.category, p.from) && unitById(p.category, p.to))
            .slice(0, MAX_PINS)
        );
      }
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    try {
      const data: Stored = { category, amount, from: fromId, to: toId, sig, notation, grouping, pins };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      /* storage can be unavailable (private mode); the tool still works */
    }
  }, [ready, category, amount, fromId, toId, sig, notation, grouping, pins]);

  useEffect(() => () => { if (noticeTimer.current) clearTimeout(noticeTimer.current); }, []);

  const say = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(""), 2600);
  }, []);

  const def = CATEGORIES[category];
  const units = def.units;
  const from = units.find((u) => u.id === fromId) ?? units[0];
  const to = units.find((u) => u.id === toId) ?? units[1] ?? units[0];
  const fmt = useCallback((n: number) => formatNumber(n, sig, notation, grouping), [sig, notation, grouping]);

  const result = useMemo(() => {
    const value = parseAmount(amount);
    if (amount.trim() === "") return { error: "Enter a value to convert.", value: null as number | null };
    if (value === null) return { error: "Enter a valid number, such as 12.5, -3 or 1e6.", value: null };
    const base = toBase(value, from);
    const problem = validate(category, base);
    if (problem) return { error: problem, value };
    const main = convert(value, from, to);
    if (!Number.isFinite(main)) return { error: "The result is outside the range this tool can show.", value };
    const rows = units.map((u) => ({ unit: u, out: convert(value, from, u) }));
    return { error: "", value, main, rows, unitForward: convert(1, from, to), unitBackward: convert(1, to, from) };
  }, [amount, from, to, category, units]);

  const ok = !result.error && "main" in result;
  const mainText = ok ? fmt(result.main as number) : "";

  const rows = useMemo(() => {
    if (!ok || !("rows" in result) || !result.rows) return [];
    const q = filter.trim().toLowerCase();
    return result.rows.filter(({ unit }) => !q || unit.name.toLowerCase().includes(q) || unit.symbol.toLowerCase().includes(q));
  }, [ok, result, filter]);

  /* Actions */
  const switchCategory = (next: Category) => {
    const d = CATEGORIES[next];
    setCategory(next);
    setFromId(d.defaultFrom);
    setToId(d.defaultTo);
    setFilter("");
  };

  const reset = () => {
    switchCategory("Length");
    setAmount("1");
    setSig(10);
    setNotation("auto");
    setGrouping(true);
    setNotice("");
  };

  const swap = () => { setFromId(to.id); setToId(from.id); };

  const writeClipboard = async (text: string, message: string) => {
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
        say(done ? message : "Copy is blocked in this browser. Select the value and copy it manually.");
      } catch {
        say("Copy is blocked in this browser. Select the value and copy it manually.");
      }
    }
  };

  const copyMain = () => {
    if (!ok) return;
    void writeClipboard(mainText.replace(/,/g, ""), "Result copied.");
  };

  const copyEquation = () => {
    if (!ok || result.value === null) return;
    void writeClipboard(`${fmt(result.value)} ${from.symbol} = ${mainText} ${to.symbol}`, "Equation copied.");
  };

  const copyAll = () => {
    if (!ok || !result.rows) return;
    const lines = result.rows.map(({ unit, out }) => `${unit.name} (${unit.symbol})\t${fmt(out).replace(/,/g, "")}`);
    void writeClipboard(lines.join("\n"), "Table copied as tab-separated text.");
  };

  const pin = () => {
    if (!ok || result.value === null) return;
    const same = pins.some((p) => p.category === category && p.amount === amount.trim() && p.from === from.id && p.to === to.id);
    if (same) { say("Already pinned."); return; }
    const entry: Pin = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      category, amount: amount.trim(), from: from.id, to: to.id,
      label: `${fmt(result.value)} ${from.symbol} = ${mainText} ${to.symbol}`,
    };
    setPins([entry, ...pins].slice(0, MAX_PINS));
    say("Pinned.");
  };

  const restorePin = (p: Pin) => {
    setCategory(p.category);
    setFromId(p.from);
    setToId(p.to);
    setAmount(p.amount);
    setFilter("");
  };

  const stepAmount = (direction: 1 | -1, multiplier: number) => {
    const current = parseAmount(amount) ?? 0;
    const next = clean(current + direction * multiplier);
    setAmount(String(next));
  };

  const onAmountKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const step = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
      stepAmount(e.key === "ArrowUp" ? 1 : -1, step);
    } else if (e.key === "Enter") {
      copyMain();
    }
  };

  return (
    <ToolShell title="Unit Converter" onReset={reset} wide>
      <style>{CSS}</style>
      <div className="ucp">
        <header className="ucp-head">
          <div>
            <h2>Convert anything, precisely</h2>
            <p>{CATEGORY_NAMES.length} categories, {CATEGORY_NAMES.reduce((n, c) => n + CATEGORIES[c].units.length, 0)} units. Everything runs in your browser and nothing is uploaded.</p>
          </div>
          <span className="ucp-badge">Runs locally</span>
        </header>

        <div className="ucp-tabs" role="tablist" aria-label="Measurement category">
          {CATEGORY_NAMES.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={name === category}
              className={`ucp-tab${name === category ? " is-active" : ""}`}
              onClick={() => switchCategory(name)}
            >
              <span className="ucp-tab-sym" aria-hidden="true">{TAB_SYMBOL[name]}</span>
              <span className="ucp-tab-name">{name}</span>
            </button>
          ))}
        </div>

        <div className="ucp-main">
          {/* Input panel */}
          <section className="ucp-panel" aria-labelledby="ucp-in">
            <h3 id="ucp-in">Your value</h3>
            <p className="ucp-sub">{def.hint} Base unit: {def.base}.</p>

            <label className="ucp-field">
              <span>Value</span>
              <input
                className={`ucp-input ucp-amount${result.error ? " has-error" : ""}`}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                onKeyDown={onAmountKey}
                aria-invalid={Boolean(result.error)}
                aria-describedby="ucp-help"
                placeholder="0"
              />
            </label>
            <p id="ucp-help" className="ucp-hint">
              Use ↑ ↓ to step by 1. Hold Shift for 10 or Alt for 0.1. Scientific input like 1e6 works.
            </p>

            <div className="ucp-chips" aria-label="Quick values">
              {QUICK_VALUES.map((q) => (
                <button key={q} type="button" className="ucp-chip" onClick={() => setAmount(q)}>{q}</button>
              ))}
              <button type="button" className="ucp-chip" onClick={() => { const v = parseAmount(amount); if (v !== null) setAmount(String(clean(-v))); }}>±</button>
              <button type="button" className="ucp-chip" onClick={() => setAmount("")}>Clear</button>
            </div>

            <div className="ucp-pair">
              <label className="ucp-field">
                <span>From</span>
                <select className="ucp-input" value={from.id} onChange={(e) => setFromId(e.target.value)}>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.symbol})</option>)}
                </select>
              </label>
              <button type="button" className="ucp-swap" onClick={swap} aria-label="Swap units" title="Swap units">⇄</button>
              <label className="ucp-field">
                <span>To</span>
                <select className="ucp-input" value={to.id} onChange={(e) => setToId(e.target.value)}>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.symbol})</option>)}
                </select>
              </label>
            </div>

            {result.error && <p className="ucp-error" role="alert">{result.error}</p>}
          </section>

          {/* Result panel */}
          <section className="ucp-result" aria-live="polite" aria-labelledby="ucp-out">
            <h3 id="ucp-out" className="ucp-result-title">{ok ? to.name : "Result"}</h3>
            {ok ? (
              <>
                <div className="ucp-readout" title={mainText}>
                  <strong>{mainText}</strong>
                  <span>{to.symbol}</span>
                </div>
                {result.value !== 1 && <p className="ucp-equation">{result.value !== null ? fmt(result.value) : ""} {from.symbol} = {mainText} {to.symbol}</p>}
                <div className="ucp-rates">
                  <span>1 {from.symbol} = {fmt(result.unitForward as number)} {to.symbol}</span>
                  <span>1 {to.symbol} = {fmt(result.unitBackward as number)} {from.symbol}</span>
                </div>
                <div className="ucp-actions">
                  <button type="button" className="ucp-btn is-primary" onClick={copyMain}>Copy result</button>
                  <button type="button" className="ucp-btn" onClick={copyEquation}>Copy equation</button>
                  <button type="button" className="ucp-btn" onClick={pin}>Pin</button>
                </div>
              </>
            ) : (
              <p className="ucp-empty">Enter a valid value to see the conversion here.</p>
            )}
            <p className="ucp-notice" role="status">{notice}</p>
          </section>
        </div>

        {/* Display settings */}
        <section className="ucp-settings" aria-label="Display settings">
          <label className="ucp-inline">
            <span>Significant digits</span>
            <select className="ucp-input ucp-small" value={sig} onChange={(e) => setSig(Number(e.target.value))}>
              {PRECISIONS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </label>
          <label className="ucp-inline">
            <span>Notation</span>
            <select className="ucp-input ucp-small" value={notation} onChange={(e) => setNotation(e.target.value as Notation)}>
              <option value="auto">Standard</option>
              <option value="scientific">Scientific</option>
            </select>
          </label>
          <label className="ucp-check">
            <input type="checkbox" checked={grouping} onChange={(e) => setGrouping(e.target.checked)} />
            <span>Thousands separators</span>
          </label>
        </section>

        {/* Comparison table */}
        {ok && (
          <section className="ucp-panel" aria-labelledby="ucp-table">
            <div className="ucp-table-head">
              <h3 id="ucp-table">All {category.toLowerCase()} units</h3>
              <div className="ucp-table-tools">
                <input
                  className="ucp-input ucp-search"
                  type="search"
                  placeholder="Filter units"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  aria-label="Filter units"
                />
                <button type="button" className="ucp-btn" onClick={copyAll}>Copy table</button>
              </div>
            </div>
            <div className="ucp-table-wrap">
              <table className="ucp-table">
                <thead>
                  <tr><th scope="col">Unit</th><th scope="col" className="ucp-num">Value</th><th scope="col"><span className="ucp-sr">Actions</span></th></tr>
                </thead>
                <tbody>
                  {rows.map(({ unit, out }) => {
                    const isFrom = unit.id === from.id;
                    const isTo = unit.id === to.id;
                    return (
                      <tr key={unit.id} className={isTo ? "is-target" : isFrom ? "is-source" : ""}>
                        <td>
                          <button type="button" className="ucp-link" onClick={() => setToId(unit.id)} title={`Convert to ${unit.name}`}>
                            {unit.name} <em>{unit.symbol}</em>
                          </button>
                          {isFrom && <span className="ucp-tag">from</span>}
                          {isTo && <span className="ucp-tag is-accent">to</span>}
                        </td>
                        <td className="ucp-num">{fmt(out)}</td>
                        <td className="ucp-end">
                          <button type="button" className="ucp-mini" onClick={() => void writeClipboard(fmt(out).replace(/,/g, ""), `${unit.symbol} value copied.`)}>Copy</button>
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && (
                    <tr><td colSpan={3} className="ucp-empty-row">No units match “{filter}”. Clear the filter to see all units.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Pins */}
        <section className="ucp-panel" aria-labelledby="ucp-pins">
          <div className="ucp-table-head">
            <h3 id="ucp-pins">Pinned conversions</h3>
            {pins.length > 0 && <button type="button" className="ucp-btn" onClick={() => setPins([])}>Clear all</button>}
          </div>
          {pins.length === 0 ? (
            <p className="ucp-empty">Pin a result to keep it here for next time. Pins are saved only in this browser.</p>
          ) : (
            <ul className="ucp-pins">
              {pins.map((p) => (
                <li key={p.id}>
                  <button type="button" className="ucp-pin" onClick={() => restorePin(p)}>
                    <span className="ucp-pin-cat">{p.category}</span>
                    <span>{p.label}</span>
                  </button>
                  <button type="button" className="ucp-mini" onClick={() => setPins(pins.filter((x) => x.id !== p.id))} aria-label={`Remove pin ${p.label}`}>Remove</button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <p className="ucp-foot">
          US customary volumes are used unless a unit says UK. Months and years use calendar averages. Mach assumes sea level at 15 °C.
          Data conversions separate decimal (kB, MB, GB) from binary (KiB, MiB, GiB) units.
        </p>
      </div>
    </ToolShell>
  );
}

/* ------------------------------------------------------------------ */
/* Styles (scoped under .ucp, adapts to light and dark through         */
/* currentColor so it matches the surrounding ToolShell theme)         */
/* ------------------------------------------------------------------ */

const CSS = `
.ucp{--accent:#ff5a1f;--accent-strong:#e64a14;--accent-ink:#7a2406;--surface:rgba(128,128,128,.07);--line:rgba(128,128,128,.28);--soft:rgba(128,128,128,.14);
  --surface:color-mix(in srgb,currentColor 5%,transparent);--line:color-mix(in srgb,currentColor 16%,transparent);--soft:color-mix(in srgb,currentColor 9%,transparent);
  display:grid;gap:18px;color:inherit;font-variant-numeric:tabular-nums;max-width:1040px;margin:0 auto}
.ucp *{box-sizing:border-box}
.ucp h2,.ucp h3,.ucp p{margin:0}
.ucp button,.ucp select,.ucp input{font:inherit;color:inherit}
.ucp :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.ucp-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}

.ucp-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
.ucp-head h2{font-size:clamp(1.35rem,2.4vw,1.75rem);font-weight:700;letter-spacing:-.02em;line-height:1.15}
.ucp-head p{margin-top:6px;opacity:.7;max-width:60ch;line-height:1.5}
.ucp-badge{flex:none;padding:5px 12px;border-radius:999px;border:1px solid var(--accent-strong);color:var(--accent-strong);font-size:.8rem;font-weight:600}

.ucp-tabs{display:flex;flex-wrap:wrap;gap:8px}
.ucp-tab{flex:1 1 calc((100% - 48px) / 7);min-width:0;display:grid;gap:2px;justify-items:center;align-content:center;padding:9px 6px;min-height:58px;border:1px solid var(--line);border-radius:12px;background:transparent;cursor:pointer;transition:background .15s,border-color .15s,color .15s}
.ucp-tab-sym{font-size:.8rem;font-weight:600;opacity:.55;line-height:1}
.ucp-tab-name{font-size:.9rem;font-weight:550;line-height:1.2;text-align:center}
.ucp-tab:hover{border-color:var(--accent);background:var(--soft)}
.ucp-tab.is-active{background:var(--accent);border-color:var(--accent);color:#fff;box-shadow:0 6px 16px -8px var(--accent)}
.ucp-tab.is-active .ucp-tab-sym{opacity:.85}
.ucp-tab.is-active .ucp-tab-name{font-weight:700}

.ucp-main{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:18px;align-items:stretch}
.ucp-panel{border:1px solid var(--line);border-radius:14px;padding:20px;background:var(--surface);display:grid;gap:12px;align-content:start}
.ucp-panel h3{font-size:1.05rem;font-weight:650}
.ucp-sub{opacity:.65;font-size:.9rem;line-height:1.45}

.ucp-field{display:grid;gap:6px;font-size:.88rem;font-weight:550;min-width:0}
.ucp-input{width:100%;min-height:44px;padding:9px 12px;border:1px solid var(--line);border-radius:10px;background:transparent;transition:border-color .15s,box-shadow .15s}
.ucp-input:hover{border-color:color-mix(in srgb,currentColor 35%,transparent)}
.ucp-input:focus{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--accent) 25%,transparent);outline:none}
.ucp-input option{background:Canvas;color:CanvasText}
.ucp-amount{font-size:1.5rem;font-weight:650;min-height:56px;letter-spacing:-.01em}
.ucp-input.has-error{border-color:#dc2626;box-shadow:0 0 0 3px rgba(220,38,38,.18)}
.ucp-hint{font-size:.8rem;opacity:.6;line-height:1.4}
.ucp-small{min-width:110px}

.ucp-chips{display:flex;flex-wrap:wrap;gap:8px}
.ucp-chip{padding:6px 12px;border:1px solid var(--line);border-radius:999px;background:transparent;cursor:pointer;font-size:.88rem;transition:background .15s,border-color .15s}
.ucp-chip:hover{background:var(--soft);border-color:var(--accent)}

.ucp-pair{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:10px;align-items:end}
.ucp-swap{width:44px;height:44px;border:1px solid var(--line);border-radius:50%;background:transparent;cursor:pointer;font-size:1.15rem;transition:transform .25s,background .15s,border-color .15s}
.ucp-swap:hover{background:var(--soft);border-color:var(--accent)}
.ucp-swap:active{transform:rotate(180deg)}
.ucp-error{padding:10px 12px;border-radius:10px;border:1px solid rgba(220,38,38,.5);background:rgba(220,38,38,.1);color:#dc2626;font-size:.9rem;line-height:1.4}

.ucp-result{border-radius:14px;padding:22px;background-color:var(--accent-strong);color:#fff;display:grid;gap:12px;align-content:start;min-width:0;
  background-image:linear-gradient(0deg,rgba(255,255,255,.07) 1px,transparent 1px);background-size:100% 18px}
.ucp .ucp-result,.ucp .ucp-result h3,.ucp .ucp-result p,.ucp .ucp-result span,.ucp .ucp-result strong{color:#fff}
.ucp-result-title{font-size:1rem;font-weight:600;opacity:.95}
.ucp-readout{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;min-width:0}
.ucp-readout strong{font-size:clamp(2rem,5.5vw,3.4rem);font-weight:750;letter-spacing:-.03em;line-height:1.05;overflow-wrap:anywhere;word-break:break-all}
.ucp-readout span{font-size:1.25rem;font-weight:600;opacity:.9}
.ucp-equation{opacity:1;overflow-wrap:anywhere;line-height:1.4}
.ucp-rates{display:grid;gap:4px;font-size:.9rem;opacity:.95;overflow-wrap:anywhere}
.ucp-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:4px}
.ucp-empty{opacity:.75;line-height:1.5}
.ucp-notice{min-height:1.3em;font-size:.88rem;font-weight:600}

.ucp-btn{padding:9px 14px;min-height:40px;border:1px solid var(--line);border-radius:10px;background:transparent;cursor:pointer;font-weight:550;transition:background .15s,border-color .15s}
.ucp-btn:hover{background:var(--soft);border-color:var(--accent)}
.ucp-result .ucp-btn{border-color:rgba(255,255,255,.55);color:#fff}
.ucp-result .ucp-btn:hover{background:rgba(255,255,255,.18);border-color:#fff}
.ucp .ucp-result .ucp-btn,.ucp .ucp-result .ucp-btn:hover{color:#fff}
.ucp .ucp-result .ucp-btn.is-primary{background:#fff;color:var(--accent-ink);border-color:#fff}
.ucp .ucp-result .ucp-btn.is-primary:hover{background:rgba(255,255,255,.9);color:var(--accent-ink)}
.ucp-result :focus-visible{outline-color:#fff}

.ucp-settings{display:flex;flex-wrap:wrap;gap:14px 22px;align-items:center;padding:12px 16px;border:1px dashed var(--line);border-radius:12px}
.ucp-inline{display:flex;align-items:center;gap:10px;font-size:.88rem;font-weight:550}
.ucp-inline .ucp-input{min-height:38px;padding:6px 10px}
.ucp-check{display:flex;align-items:center;gap:8px;font-size:.88rem;font-weight:550;cursor:pointer}
.ucp-check input{width:18px;height:18px;accent-color:var(--accent)}

.ucp-table-head{display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;align-items:center}
.ucp-table-tools{display:flex;gap:8px;flex-wrap:wrap}
.ucp-search{min-height:40px;width:200px}
.ucp-table-wrap{overflow:hidden;border:1px solid var(--line);border-radius:10px}
.ucp-table{width:100%;border-collapse:collapse;table-layout:auto}
.ucp-table th,.ucp-table td{padding:10px 14px;text-align:left;border-bottom:1px solid var(--line)}
.ucp-table tbody tr:last-child td{border-bottom:0}
.ucp-table th{font-size:.82rem;font-weight:600;opacity:.65;background:var(--surface)}
.ucp-num{text-align:right!important;font-weight:600;overflow-wrap:anywhere}
.ucp-end{text-align:right!important;width:1%;white-space:nowrap}
.ucp-table tbody tr:hover{background:var(--surface)}
.ucp-table tr.is-target{background:color-mix(in srgb,var(--accent) 16%,transparent);box-shadow:inset 3px 0 0 var(--accent)}
.ucp-table tr.is-source{background:var(--soft)}
.ucp-link{padding:0;border:0;background:none;cursor:pointer;text-align:left;font-weight:550}
.ucp-link:hover{text-decoration:underline}
.ucp-link em{font-style:normal;opacity:.6;margin-left:4px;font-weight:450}
.ucp-tag{margin-left:8px;padding:1px 8px;border-radius:999px;border:1px solid var(--line);font-size:.72rem;opacity:.85}
.ucp-tag.is-accent{border-color:var(--accent-strong);color:var(--accent-strong);font-weight:600}
.ucp-empty-row{text-align:center!important;opacity:.7;padding:18px!important}
.ucp-mini{padding:5px 10px;border:1px solid var(--line);border-radius:8px;background:transparent;cursor:pointer;font-size:.8rem}
.ucp-mini:hover{background:var(--soft);border-color:var(--accent)}

.ucp-pins{list-style:none;margin:0;padding:0;display:grid;gap:8px}
.ucp-pins li{display:flex;gap:8px;align-items:stretch}
.ucp-pin{flex:1;min-width:0;display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center;text-align:left;padding:10px 14px;border:1px solid var(--line);border-radius:10px;background:transparent;cursor:pointer;overflow-wrap:anywhere}
.ucp-pin:hover{background:var(--soft);border-color:var(--accent)}
.ucp-pin-cat{font-size:.78rem;padding:1px 8px;border-radius:999px;background:var(--soft);opacity:.85}
.ucp-foot{font-size:.8rem;opacity:.6;line-height:1.5;max-width:80ch}

@media (max-width:820px){
  .ucp-tab{flex-basis:calc((100% - 32px) / 5)}
  .ucp-main{grid-template-columns:1fr}
  .ucp-pair{grid-template-columns:1fr}
  .ucp-swap{justify-self:center;transform:rotate(90deg)}
  .ucp-swap:active{transform:rotate(270deg)}
  .ucp-head{flex-direction:column}
  .ucp-search{width:100%}
  .ucp-table-tools{width:100%}
}
@media (max-width:520px){.ucp-tab{flex-basis:calc((100% - 16px) / 3)}}
@media (prefers-reduced-motion:reduce){.ucp *{transition:none!important}}
`;