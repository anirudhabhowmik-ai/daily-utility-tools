"use client";

import { useMemo, useState } from "react";
import ToolShell from "../ToolShell";

type Unit = { name: string; symbol: string; factor?: number };
type Category = "Length" | "Mass" | "Temperature" | "Volume" | "Area" | "Speed" | "Data";
const units: Record<Category, Unit[]> = {
  Length: [{ name: "Millimeters", symbol: "mm", factor: .001 }, { name: "Centimeters", symbol: "cm", factor: .01 }, { name: "Meters", symbol: "m", factor: 1 }, { name: "Kilometers", symbol: "km", factor: 1000 }, { name: "Inches", symbol: "in", factor: .0254 }, { name: "Feet", symbol: "ft", factor: .3048 }, { name: "Yards", symbol: "yd", factor: .9144 }, { name: "Miles", symbol: "mi", factor: 1609.344 }],
  Mass: [{ name: "Milligrams", symbol: "mg", factor: .000001 }, { name: "Grams", symbol: "g", factor: .001 }, { name: "Kilograms", symbol: "kg", factor: 1 }, { name: "Metric tonnes", symbol: "t", factor: 1000 }, { name: "Ounces", symbol: "oz", factor: .028349523125 }, { name: "Pounds", symbol: "lb", factor: .45359237 }, { name: "Stones", symbol: "st", factor: 6.35029318 }],
  Temperature: [{ name: "Celsius", symbol: "°C" }, { name: "Fahrenheit", symbol: "°F" }, { name: "Kelvin", symbol: "K" }],
  Volume: [{ name: "Milliliters", symbol: "mL", factor: .001 }, { name: "Liters", symbol: "L", factor: 1 }, { name: "US teaspoons", symbol: "tsp (US)", factor: .00492892159 }, { name: "US tablespoons", symbol: "tbsp (US)", factor: .0147867648 }, { name: "US cups", symbol: "cup (US)", factor: .236588237 }, { name: "US gallons", symbol: "gal (US)", factor: 3.785411784 }, { name: "Cubic meters", symbol: "m³", factor: 1000 }],
  Area: [{ name: "Square centimeters", symbol: "cm²", factor: .0001 }, { name: "Square meters", symbol: "m²", factor: 1 }, { name: "Hectares", symbol: "ha", factor: 10000 }, { name: "Square kilometers", symbol: "km²", factor: 1e6 }, { name: "Square feet", symbol: "ft²", factor: .09290304 }, { name: "Acres", symbol: "ac", factor: 4046.8564224 }],
  Speed: [{ name: "Meters per second", symbol: "m/s", factor: 1 }, { name: "Kilometers per hour", symbol: "km/h", factor: 1 / 3.6 }, { name: "Miles per hour", symbol: "mph", factor: .44704 }, { name: "Feet per second", symbol: "ft/s", factor: .3048 }, { name: "Knots", symbol: "kn", factor: .514444 }],
  Data: [{ name: "Bits", symbol: "bit", factor: 1 }, { name: "Bytes", symbol: "B", factor: 8 }, { name: "Kilobytes (decimal)", symbol: "kB", factor: 8000 }, { name: "Megabytes (decimal)", symbol: "MB", factor: 8e6 }, { name: "Gigabytes (decimal)", symbol: "GB", factor: 8e9 }, { name: "Kibibytes (binary)", symbol: "KiB", factor: 8192 }, { name: "Mebibytes (binary)", symbol: "MiB", factor: 8388608 }, { name: "Gibibytes (binary)", symbol: "GiB", factor: 8589934592 }],
};
const convertValue = (value: number, from: Unit, to: Unit, category: Category) => {
  if (category !== "Temperature") return value * (from.factor ?? 1) / (to.factor ?? 1);
  const celsius = from.symbol === "°C" ? value : from.symbol === "°F" ? (value - 32) * 5 / 9 : value - 273.15;
  return to.symbol === "°C" ? celsius : to.symbol === "°F" ? celsius * 9 / 5 + 32 : celsius + 273.15;
};

export default function UnitConverter() {
  const [category, setCategory] = useState<Category>("Length");
  const [amount, setAmount] = useState("1");
  const [fromSymbol, setFromSymbol] = useState("m");
  const [toSymbol, setToSymbol] = useState("ft");
  const [copied, setCopied] = useState("");
  const choices = units[category];
  const from = choices.find((unit) => unit.symbol === fromSymbol) ?? choices[0];
  const to = choices.find((unit) => unit.symbol === toSymbol) ?? choices[1] ?? choices[0];
  const value = Number(amount);
  const celsiusValue = category === "Temperature"
    ? from.symbol === "°C" ? value : from.symbol === "°F" ? (value - 32) * 5 / 9 : value - 273.15
    : 0;
  const error = amount.trim() === "" || !Number.isFinite(value) ? "Enter a valid number to convert." : category === "Temperature" && celsiusValue < -273.15 ? "Temperatures below absolute zero cannot be converted." : "";
  const converted = useMemo(() => error ? null : convertValue(value, from, to, category), [error, value, from, to, category]);
  const reset = () => { setCategory("Length"); setAmount("1"); setFromSymbol("m"); setToSymbol("ft"); setCopied(""); };
  const changeCategory = (next: Category) => { setCategory(next); setFromSymbol(units[next][0].symbol); setToSymbol(units[next][1]?.symbol ?? units[next][0].symbol); setCopied(""); };
  const copy = async () => {
    if (converted === null) return;
    try { await navigator.clipboard.writeText(new Intl.NumberFormat(undefined, { maximumSignificantDigits: 12 }).format(converted)); setCopied("Result copied."); }
    catch { setCopied("Copy is unavailable in this browser."); }
  };
  return <ToolShell title="Unit Converter" onReset={reset} wide><div className="suite-workspace">
    <div className="suite-workspace-intro"><div><span className="suite-eyebrow">UNIT CONVERTER · BROWSER-BASED</span><p>Convert everyday measurements across seven categories, including temperature and decimal or binary data sizes.</p></div><span className="suite-local-badge">Runs locally</span></div>
    <div className="suite-grid">
      <section className="suite-card"><h3>Choose a conversion</h3>
        <label className="suite-field"><span>Measurement category</span><select className="tool-input" value={category} onChange={(e) => changeCategory(e.target.value as Category)}>{Object.keys(units).map((key) => <option key={key}>{key}</option>)}</select></label>
        <label className="suite-field"><span>Value</span><input className="tool-input" type="number" step="any" value={amount} onChange={(e) => { setAmount(e.target.value); setCopied(""); }} aria-describedby="unit-input-help" /></label>
        <p id="unit-input-help" className="suite-muted">Negative values are allowed where physically meaningful. Temperature is checked against absolute zero.</p>
        <div className="suite-two-fields">
          <label className="suite-field"><span>Convert from</span><select className="tool-input" value={from.symbol} onChange={(e) => { setFromSymbol(e.target.value); setCopied(""); }}>{choices.map((unit) => <option key={unit.symbol} value={unit.symbol}>{unit.name} ({unit.symbol})</option>)}</select></label>
          <label className="suite-field"><span>Convert to</span><select className="tool-input" value={to.symbol} onChange={(e) => { setToSymbol(e.target.value); setCopied(""); }}>{choices.map((unit) => <option key={unit.symbol} value={unit.symbol}>{unit.name} ({unit.symbol})</option>)}</select></label>
        </div>
        <button type="button" className="tool-secondary-button" onClick={() => { setFromSymbol(to.symbol); setToSymbol(from.symbol); setCopied(""); }}>Swap units</button>
        {error && <p className="suite-message is-error" role="alert">{error}</p>}
      </section>
      <section className="suite-card" aria-live="polite"><h3>Converted value</h3>{converted === null ? <p className="suite-muted">Enter a value to see its conversion.</p> : <><div className="suite-age-hero"><strong>{new Intl.NumberFormat(undefined, { maximumSignificantDigits: 12 }).format(converted)}</strong><span>{to.symbol}</span></div><p>{amount} {from.symbol} = {new Intl.NumberFormat(undefined, { maximumSignificantDigits: 12 }).format(converted)} {to.symbol}</p><button className="tool-secondary-button" type="button" onClick={() => void copy()}>Copy result</button>{copied && <p className="suite-message" role="status">{copied}</p>}</>}
        {converted !== null && <div className="suite-unit-comparison"><h4>Compare all {category.toLowerCase()} units</h4><div className="suite-data-table-wrap"><table className="suite-data-table"><thead><tr><th>Unit</th><th>Converted value</th></tr></thead><tbody>{choices.map((unit) => <tr key={unit.symbol}><td>{unit.name} ({unit.symbol})</td><td>{new Intl.NumberFormat(undefined, { maximumSignificantDigits: 12 }).format(convertValue(value, from, unit, category))}</td></tr>)}</tbody></table></div></div>}
        <p className="suite-muted">US customary volume units are used. Data conversions distinguish decimal (1000-based) from binary (1024-based) units.</p></section>
    </div>
  </div></ToolShell>;
}
