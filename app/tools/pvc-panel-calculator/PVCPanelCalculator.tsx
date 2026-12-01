"use client";

import { useEffect, useId, useMemo, useState } from "react";
import type { ReactElement } from "react";

/* =====================================================================
   Types
   ===================================================================== */

type Unit = "ft" | "in" | "m" | "cm" | "mm";
type SurfaceType = "ceiling" | "wall";
type Dir = "auto" | "a" | "b";
type Method = "layout" | "area";
type Theme = "light" | "dark";

type Opening = { id: number; name: string; w: string; h: string; qty: string };
type Surface = {
  id: number;
  type: SurfaceType;
  name: string;
  a: string; // ceiling: length, wall: width
  b: string; // ceiling: width,  wall: height
  qty: string;
  dir: Dir;
  openings: Opening[];
};
type Accessory = { id: number; name: string; qty: string; price: string };

type Project = {
  name: string;
  unit: Unit;
  surfaces: Surface[];
  roomName: string;
  roomL: string;
  roomW: string;
  roomH: string;
  presetId: string;
  pLen: string;
  pLenUnit: Unit;
  pWid: string;
  pWidUnit: Unit;
  pEff: string;
  method: Method;
  reuse: boolean;
  wastage: string;
  price: string;
  labour: string;
  discount: string;
  gst: string;
  accessories: Accessory[];
  trimLen: string;
  trimUnit: Unit;
};

type SurfaceCalc = {
  id: number;
  name: string;
  type: SurfaceType;
  qty: number;
  a: number;
  b: number;
  gross: number;
  opening: number;
  net: number;
  dir: "a" | "b";
  strips: number;
  runLen: number;
  across: number;
  cut: number;
  panelsLayout: number; // includes qty, before wastage
  panelsAreaExact: number; // includes qty, before wastage
};

type Calc = {
  surfaces: SurfaceCalc[];
  pl: number;
  pw: number;
  cw: number;
  panelArea: number;
  waste: number;
  netSqft: number;
  netSqm: number;
  adjSqft: number;
  baseCount: number;
  layoutTotal: number;
  areaTotal: number;
  quantity: number;
  extraForWaste: number;
  panelsCost: number;
  labourCost: number;
  accessoriesCost: number;
  subtotal: number;
  discountAmt: number;
  gstAmt: number;
  total: number;
  perSqft: number;
  edgeMm: number;
  trimPieces: number;
  warnings: string[];
  notes: string[];
};

/* =====================================================================
   Constants and helpers
   ===================================================================== */

const STORAGE_KEY = "toolsab-pvc-calculator-v2";
const EPS = 1e-6;
const SQFT_MM2 = 304.8 * 304.8;

const UNIT_MM: Record<Unit, number> = { ft: 304.8, in: 25.4, m: 1000, cm: 10, mm: 1 };
const PROJECT_UNITS: Unit[] = ["ft", "m", "in", "cm"];
const ALL_UNITS: Unit[] = ["ft", "in", "m", "cm", "mm"];

const PRESETS = [
  { id: "p10x8", label: "10 ft × 8 in", len: "10", lenUnit: "ft" as Unit, wid: "8", widUnit: "in" as Unit },
  { id: "p10x250", label: "10 ft × 250 mm", len: "10", lenUnit: "ft" as Unit, wid: "250", widUnit: "mm" as Unit },
  { id: "p8x10", label: "8 ft × 10 in", len: "8", lenUnit: "ft" as Unit, wid: "10", widUnit: "in" as Unit },
  { id: "p3m", label: "3 m × 250 mm", len: "3", lenUnit: "m" as Unit, wid: "250", widUnit: "mm" as Unit },
  { id: "tile", label: "2 × 2 ft tile", len: "2", lenUnit: "ft" as Unit, wid: "2", widUnit: "ft" as Unit },
  { id: "sheet", label: "8 × 4 ft sheet", len: "8", lenUnit: "ft" as Unit, wid: "4", widUnit: "ft" as Unit },
];

const ACCESSORY_IDEAS = ["Ceiling channel or batten", "L-trim or corner profile", "Screws and clips", "Adhesive or sealant", "Light cut-outs"];

let idCounter = 1000;
const uid = () => ++idCounter;

const num = (v: string | number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const toInt = (v: string, fallback: number) => {
  if (v.trim() === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : fallback;
};

const fmt = (n: number, digits = 2) =>
  new Intl.NumberFormat("en-IN", { maximumFractionDigits: digits }).format(Object.is(n, -0) ? 0 : n);

const money = (n: number) => `₹${fmt(n, 2)}`;

const rnd = (n: number, d = 3) => Number(n.toFixed(d));

const convert = (v: string, from: Unit, to: Unit) => {
  if (v.trim() === "") return v;
  const n = Number(v);
  if (!Number.isFinite(n)) return v;
  return String(rnd((n * UNIT_MM[from]) / UNIT_MM[to]));
};

const dimLabels = (t: SurfaceType): [string, string] =>
  t === "ceiling" ? ["Length", "Width"] : ["Width", "Height"];

const dirLabels = (t: SurfaceType) =>
  t === "ceiling" ? { a: "Along length", b: "Along width" } : { a: "Horizontal", b: "Vertical" };

function makeSurface(type: SurfaceType, name: string, a: string, b: string): Surface {
  return { id: uid(), type, name, a, b, qty: "1", dir: "auto", openings: [] };
}

const DEFAULT_PROJECT: Project = {
  name: "",
  unit: "ft",
  surfaces: [{ id: 1, type: "ceiling", name: "Ceiling 1", a: "15", b: "12", qty: "1", dir: "auto", openings: [] }],
  roomName: "Room",
  roomL: "15",
  roomW: "12",
  roomH: "10",
  presetId: "p10x250",
  pLen: "10",
  pLenUnit: "ft",
  pWid: "250",
  pWidUnit: "mm",
  pEff: "",
  method: "layout",
  reuse: true,
  wastage: "10",
  price: "250",
  labour: "0",
  discount: "0",
  gst: "0",
  accessories: [],
  trimLen: "10",
  trimUnit: "ft",
};

/* =====================================================================
   Calculation engine
   ===================================================================== */

function panelsForStrips(strips: number, runLen: number, pl: number, reuse: boolean) {
  if (strips <= 0 || runLen <= 0 || pl <= 0) return 0;
  if (!reuse) return strips * Math.max(1, Math.ceil(runLen / pl - EPS));
  if (runLen <= pl) {
    const perPanel = Math.max(1, Math.floor(pl / runLen + EPS));
    return Math.ceil(strips / perPanel - EPS);
  }
  return Math.ceil((strips * runLen) / pl - EPS);
}

function layoutFor(runLen: number, across: number, pl: number, cw: number, reuse: boolean) {
  if (runLen <= 0 || across <= 0 || pl <= 0 || cw <= 0) return { strips: 0, panels: 0 };
  const strips = Math.max(1, Math.ceil(across / cw - EPS));
  return { strips, panels: panelsForStrips(strips, runLen, pl, reuse) };
}

function calculate(p: Project): Calc {
  const pl = num(p.pLen) * UNIT_MM[p.pLenUnit];
  const pw = num(p.pWid) * UNIT_MM[p.pWidUnit];
  const eff = num(p.pEff) * UNIT_MM[p.pWidUnit];
  const cw = eff > 0 ? eff : pw;
  const panelArea = pl * cw;
  const waste = Math.min(100, num(p.wastage));
  const wasteF = 1 + waste / 100;
  const u = UNIT_MM[p.unit];

  let edgeMm = 0;
  let openingTotal = 0;

  const surfaces: SurfaceCalc[] = p.surfaces.map((s) => {
    const a = num(s.a) * u;
    const b = num(s.b) * u;
    const qty = Math.max(1, toInt(s.qty, 1));
    const gross = a * b;
    let opening = 0;
    if (s.type === "wall") {
      opening = Math.min(
        gross,
        s.openings.reduce((t, o) => t + num(o.w) * u * (num(o.h) * u) * toInt(o.qty, 1), 0)
      );
    }
    openingTotal += opening * qty;
    const net = Math.max(0, gross - opening);

    const optA = layoutFor(a, b, pl, cw, p.reuse); // strips run along a
    const optB = layoutFor(b, a, pl, cw, p.reuse); // strips run along b
    let dir: "a" | "b";
    if (s.dir === "a") dir = "a";
    else if (s.dir === "b") dir = "b";
    else dir = optB.panels > 0 && optB.panels < optA.panels ? "b" : "a";
    const pick = dir === "a" ? optA : optB;
    const runLen = dir === "a" ? a : b;
    const across = dir === "a" ? b : a;
    const cut = pick.strips > 0 ? across - (pick.strips - 1) * cw : 0;

    edgeMm += s.type === "ceiling" ? 2 * (a + b) * qty : a * qty;

    return {
      id: s.id,
      name: s.name.trim() || (s.type === "ceiling" ? "Ceiling" : "Wall"),
      type: s.type,
      qty,
      a,
      b,
      gross,
      opening,
      net,
      dir,
      strips: pick.strips,
      runLen,
      across,
      cut,
      panelsLayout: pick.panels * qty,
      panelsAreaExact: panelArea > 0 ? (net * qty) / panelArea : 0,
    };
  });

  const netMm2 = surfaces.reduce((t, s) => t + s.net * s.qty, 0);
  const baseLayout = surfaces.reduce((t, s) => t + s.panelsLayout, 0);
  const layoutTotal = Math.max(0, Math.ceil(baseLayout * wasteF - EPS));
  const areaBase = panelArea > 0 ? Math.max(0, Math.ceil(netMm2 / panelArea - EPS)) : 0;
  const areaTotal = panelArea > 0 ? Math.max(0, Math.ceil((netMm2 * wasteF) / panelArea - EPS)) : 0;

  const quantity = p.method === "layout" ? layoutTotal : areaTotal;
  const baseCount = p.method === "layout" ? baseLayout : areaBase;

  const netSqft = netMm2 / SQFT_MM2;
  const panelsCost = quantity * num(p.price);
  const labourCost = num(p.labour) * netSqft;
  const accessoriesCost = p.accessories.reduce((t, a) => t + num(a.qty) * num(a.price), 0);
  const subtotal = panelsCost + labourCost + accessoriesCost;
  const discountAmt = (subtotal * Math.min(100, num(p.discount))) / 100;
  const taxable = subtotal - discountAmt;
  const gstAmt = (taxable * Math.min(100, num(p.gst))) / 100;
  const total = taxable + gstAmt;

  const trimMm = num(p.trimLen) * UNIT_MM[p.trimUnit];
  const trimPieces = trimMm > 0 ? Math.ceil(edgeMm / trimMm - EPS) : 0;

  const warnings: string[] = [];
  const notes: string[] = [];
  if (pl <= 0 || pw <= 0) warnings.push("Enter the panel length and width to get a panel count.");
  if (eff > 0 && eff > pw + 0.001) warnings.push("The effective cover width is larger than the panel width. Check the size on the product label.");
  if (p.surfaces.length === 0) warnings.push("Add at least one ceiling or wall.");
  surfaces.forEach((s) => {
    if (s.a <= 0 || s.b <= 0) warnings.push(`${s.name}: enter both dimensions.`);
    else if (s.type === "wall" && s.opening >= s.gross) warnings.push(`${s.name}: the openings cover the whole wall.`);
  });
  if (p.method === "layout" && openingTotal > 0) {
    notes.push("Layout mode does not deduct doors and windows, because panels are cut around them. Switch to Area mode to see the deduction.");
  }
  if (p.method === "layout" && p.reuse) {
    notes.push("Offcut reuse assumes cut pieces are used on the next strip. Turn it off for a safer count.");
  }

  return {
    surfaces,
    pl,
    pw,
    cw,
    panelArea,
    waste,
    netSqft,
    netSqm: netMm2 / 1e6,
    adjSqft: netSqft * wasteF,
    baseCount,
    layoutTotal,
    areaTotal,
    quantity,
    extraForWaste: Math.max(0, quantity - baseCount),
    panelsCost,
    labourCost,
    accessoriesCost,
    subtotal,
    discountAmt,
    gstAmt,
    total,
    perSqft: netSqft > 0 ? total / netSqft : 0,
    edgeMm,
    trimPieces,
    warnings,
    notes,
  };
}

/* =====================================================================
   Export helpers
   ===================================================================== */

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function methodLabel(p: Project) {
  return p.method === "layout" ? "Layout method" : "Area method";
}

function buildSummary(p: Project, c: Calc) {
  const lines: string[] = [];
  lines.push(`PVC panel estimate${p.name.trim() ? ` - ${p.name.trim()}` : ""}`);
  lines.push("");
  lines.push(`Panels to buy: ${c.quantity} (${methodLabel(p)}, ${fmt(c.waste)}% wastage included)`);
  lines.push(`Panel size: ${p.pLen} ${p.pLenUnit} x ${p.pWid} ${p.pWidUnit}`);
  lines.push(`Net area: ${fmt(c.netSqft)} sq ft (${fmt(c.netSqm)} sq m)`);
  lines.push("");
  c.surfaces.forEach((s) => {
    lines.push(
      `- ${s.name}${s.qty > 1 ? ` x${s.qty}` : ""}: ${fmt(s.net / SQFT_MM2)} sq ft, ${s.panelsLayout} panels (layout)`
    );
  });
  lines.push("");
  lines.push(`Panels: ${money(c.panelsCost)}`);
  if (c.labourCost > 0) lines.push(`Labour: ${money(c.labourCost)}`);
  if (c.accessoriesCost > 0) lines.push(`Accessories: ${money(c.accessoriesCost)}`);
  if (c.discountAmt > 0) lines.push(`Discount: -${money(c.discountAmt)}`);
  if (c.gstAmt > 0) lines.push(`GST: ${money(c.gstAmt)}`);
  lines.push(`Estimated total: ${money(c.total)}`);
  lines.push("");
  lines.push("This is an estimate. Confirm exact sizes and quantities with your supplier before buying.");
  return lines.join("\n");
}

function buildCsv(p: Project, c: Calc) {
  const q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const rows: string[] = [];
  rows.push(["Surface", "Type", "Count", `Dimension 1 (${p.unit})`, `Dimension 2 (${p.unit})`, "Net area (sq ft)", "Panels (layout)", "Panels (area, before wastage)"].map(q).join(","));
  const src = p.surfaces;
  c.surfaces.forEach((s, i) => {
    rows.push(
      [s.name, s.type, s.qty, src[i]?.a ?? "", src[i]?.b ?? "", fmt(s.net / SQFT_MM2 * s.qty, 2), s.panelsLayout, fmt(s.panelsAreaExact, 2)].map(q).join(",")
    );
  });
  rows.push("");
  rows.push([q("Panels to buy"), q(c.quantity)].join(","));
  rows.push([q("Method"), q(methodLabel(p))].join(","));
  rows.push([q("Wastage %"), q(fmt(c.waste))].join(","));
  rows.push([q("Panel cost"), q(c.panelsCost.toFixed(2))].join(","));
  rows.push([q("Labour"), q(c.labourCost.toFixed(2))].join(","));
  rows.push([q("Accessories"), q(c.accessoriesCost.toFixed(2))].join(","));
  rows.push([q("Discount"), q(c.discountAmt.toFixed(2))].join(","));
  rows.push([q("GST"), q(c.gstAmt.toFixed(2))].join(","));
  rows.push([q("Total"), q(c.total.toFixed(2))].join(","));
  return rows.join("\n");
}

function buildPrintHtml(p: Project, c: Calc, dateText: string) {
  const rows = c.surfaces
    .map(
      (s) =>
        `<tr><td>${esc(s.name)}${s.qty > 1 ? ` &times; ${s.qty}` : ""}</td><td>${esc(s.type)}</td><td class="r">${fmt(
          (s.net * s.qty) / SQFT_MM2
        )}</td><td class="r">${s.panelsLayout}</td></tr>`
    )
    .join("");
  const cost = (label: string, value: number, minus = false) =>
    value > 0 ? `<tr><td>${label}</td><td class="r">${minus ? "-" : ""}${esc(money(value))}</td></tr>` : "";
  return `<!doctype html><html><head><meta charset="utf-8"><title>PVC panel estimate</title>
<style>
*{box-sizing:border-box}body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#171c28;margin:32px;font-size:13px;line-height:1.5}
h1{margin:0 0 4px;font-size:24px}h2{font-size:14px;margin:24px 0 8px}p{margin:0;color:#6a7486}
.hero{margin:20px 0;padding:18px 20px;border-radius:12px;background:#141a2a;color:#fff;display:flex;justify-content:space-between;align-items:center}
.hero strong{font-size:38px;color:#ff7a45}table{width:100%;border-collapse:collapse}th,td{padding:8px 6px;border-bottom:1px solid #e5e8ee;text-align:left}
th{font-size:11px;color:#6a7486}.r{text-align:right}.total td{font-weight:800;font-size:15px;border-top:2px solid #171c28}
.note{margin-top:22px;font-size:11px;color:#6a7486}
</style></head><body>
<h1>PVC panel estimate</h1>
<p>${esc(p.name.trim() || "Untitled project")} &middot; ${esc(dateText)}</p>
<div class="hero"><div><div>Panels to buy</div><p style="color:#c9d0de">${esc(methodLabel(p))}, ${fmt(c.waste)}% wastage included</p></div><strong>${c.quantity}</strong></div>
<table><tr><th>Panel size</th><th class="r">Net area</th><th class="r">Area with wastage</th></tr>
<tr><td>${esc(p.pLen)} ${p.pLenUnit} &times; ${esc(p.pWid)} ${p.pWidUnit}</td><td class="r">${fmt(c.netSqft)} sq ft</td><td class="r">${fmt(c.adjSqft)} sq ft</td></tr></table>
<h2>Surfaces</h2>
<table><tr><th>Surface</th><th>Type</th><th class="r">Net area (sq ft)</th><th class="r">Panels (layout)</th></tr>${rows}</table>
<h2>Cost</h2>
<table>${cost("Panels", c.panelsCost)}${cost("Labour", c.labourCost)}${cost("Accessories", c.accessoriesCost)}${cost("Discount", c.discountAmt, true)}${cost("GST", c.gstAmt)}
<tr class="total"><td>Estimated total</td><td class="r">${esc(money(c.total))}</td></tr></table>
<p class="note">This is an estimate. Confirm exact sizes, joints and quantities with your supplier before buying.</p>
</body></html>`;
}

/* =====================================================================
   Small UI components
   ===================================================================== */

function NumField(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  unit?: Unit;
  units?: Unit[];
  onUnit?: (u: Unit) => void;
  suffix?: string;
  prefix?: string;
  hint?: string;
  placeholder?: string;
  className?: string;
}) {
  const id = useId();
  const { label, value, onChange, unit, units, onUnit, suffix, prefix, hint, placeholder, className } = props;
  const invalid = value.trim() !== "" && Number(value) < 0;
  return (
    <div className={`pv-field ${className ?? ""}`}>
      <label htmlFor={id}>{label}</label>
      <div className={`pv-input ${invalid ? "bad" : ""}`}>
        {prefix && <span className="pv-adorn">{prefix}</span>}
        <input
          id={id}
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
        {unit && units && onUnit ? (
          <select aria-label={`${label} unit`} value={unit} onChange={(e) => onUnit(e.target.value as Unit)}>
            {units.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        ) : suffix ? (
          <span className="pv-adorn">{suffix}</span>
        ) : null}
      </div>
      {invalid ? <small className="pv-bad-text">Use a value of zero or more.</small> : hint ? <small>{hint}</small> : null}
    </div>
  );
}

function LayoutPreview({ sc, pl, cw, unit }: { sc: SurfaceCalc; pl: number; cw: number; unit: Unit }) {
  const W = 440;
  const H = 250;
  const pad = 10;
  if (sc.a <= 0 || sc.b <= 0 || pl <= 0 || cw <= 0) {
    return <div className="pv-empty">Enter the dimensions and panel size to see the layout.</div>;
  }
  const scale = Math.min((W - pad * 2) / sc.a, (H - pad * 2) / sc.b);
  const rw = sc.a * scale;
  const rh = sc.b * scale;
  const x0 = (W - rw) / 2;
  const y0 = (H - rh) / 2;
  const horizontal = sc.dir === "a";
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const draw = sc.strips <= 150;
  const rects: ReactElement[] = [];
  let joints = "";

  if (draw) {
    const jointCount = Math.max(0, Math.ceil(sc.runLen / pl - EPS) - 1);
    const showJoints = jointCount > 0 && jointCount * sc.strips <= 1500;
    for (let i = 0; i < sc.strips; i++) {
      const start = i * cw;
      const size = Math.min(cw, sc.across - start);
      const partial = size < cw - EPS;
      const fill = partial ? "var(--accent-soft)" : i % 2 ? "var(--strip-b)" : "var(--strip-a)";
      const common = { fill, stroke: "var(--line)", strokeWidth: 0.5 };
      rects.push(
        horizontal ? (
          <rect key={i} x={r1(x0)} y={r1(y0 + start * scale)} width={r1(rw)} height={r1(size * scale)} style={common} />
        ) : (
          <rect key={i} x={r1(x0 + start * scale)} y={r1(y0)} width={r1(size * scale)} height={r1(rh)} style={common} />
        )
      );
      if (showJoints) {
        for (let k = 1; k <= jointCount; k++) {
          const pos = k * pl * scale;
          joints += horizontal
            ? `M${r1(x0 + pos)} ${r1(y0 + start * scale)}v${r1(size * scale)}`
            : `M${r1(x0 + start * scale)} ${r1(y0 + pos)}h${r1(size * scale)}`;
        }
      }
    }
  }

  const labels = dirLabels(sc.type);
  const cutText = sc.cut > 0 && sc.cut < cw - EPS ? `, last strip cut to ${fmt(sc.cut / UNIT_MM[unit])} ${unit}` : "";
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Panel layout for ${sc.name}`} className="pv-svg">
        <rect x={r1(x0)} y={r1(y0)} width={r1(rw)} height={r1(rh)} style={{ fill: "var(--surface-2)" }} />
        {rects}
        {joints && <path d={joints} style={{ stroke: "var(--joint)", strokeWidth: 0.8, fill: "none" }} />}
        <rect x={r1(x0)} y={r1(y0)} width={r1(rw)} height={r1(rh)} style={{ fill: "none", stroke: "var(--rim)", strokeWidth: 1.6 }} />
      </svg>
      <p className="pv-caption">
        {fmt(sc.a / UNIT_MM[unit])} × {fmt(sc.b / UNIT_MM[unit])} {unit}. Panels run {labels[sc.dir].toLowerCase()}, {sc.strips}{" "}
        {sc.strips === 1 ? "strip" : "strips"}
        {cutText}.{!draw && " Too many strips to draw, so the preview is simplified."}
      </p>
    </div>
  );
}

/* =====================================================================
   Persistence
   ===================================================================== */

function sanitize(raw: any): Project | null {
  if (!raw || typeof raw !== "object") return null;
  const d = DEFAULT_PROJECT;
  const str = (v: any, f: string) => (typeof v === "string" ? v : f);
  const unit = (v: any, f: Unit): Unit => (typeof v === "string" && v in UNIT_MM ? (v as Unit) : f);
  const surfaces: Surface[] = Array.isArray(raw.surfaces)
    ? raw.surfaces
        .filter((s: any) => s && typeof s === "object")
        .map((s: any, i: number) => ({
          id: typeof s.id === "number" ? s.id : uid(),
          type: s.type === "wall" ? "wall" : "ceiling",
          name: str(s.name, `Surface ${i + 1}`),
          a: str(s.a, ""),
          b: str(s.b, ""),
          qty: str(s.qty, "1"),
          dir: s.dir === "a" || s.dir === "b" ? s.dir : "auto",
          openings: Array.isArray(s.openings)
            ? s.openings
                .filter((o: any) => o && typeof o === "object")
                .map((o: any) => ({
                  id: typeof o.id === "number" ? o.id : uid(),
                  name: str(o.name, "Opening"),
                  w: str(o.w, ""),
                  h: str(o.h, ""),
                  qty: str(o.qty, "1"),
                }))
            : [],
        }))
    : d.surfaces;
  const accessories: Accessory[] = Array.isArray(raw.accessories)
    ? raw.accessories
        .filter((a: any) => a && typeof a === "object")
        .map((a: any) => ({
          id: typeof a.id === "number" ? a.id : uid(),
          name: str(a.name, "Item"),
          qty: str(a.qty, "1"),
          price: str(a.price, "0"),
        }))
    : [];
  return {
    name: str(raw.name, d.name),
    unit: unit(raw.unit, d.unit),
    surfaces,
    roomName: str(raw.roomName, d.roomName),
    roomL: str(raw.roomL, d.roomL),
    roomW: str(raw.roomW, d.roomW),
    roomH: str(raw.roomH, d.roomH),
    presetId: str(raw.presetId, d.presetId),
    pLen: str(raw.pLen, d.pLen),
    pLenUnit: unit(raw.pLenUnit, d.pLenUnit),
    pWid: str(raw.pWid, d.pWid),
    pWidUnit: unit(raw.pWidUnit, d.pWidUnit),
    pEff: str(raw.pEff, d.pEff),
    method: raw.method === "area" ? "area" : "layout",
    reuse: typeof raw.reuse === "boolean" ? raw.reuse : d.reuse,
    wastage: str(raw.wastage, d.wastage),
    price: str(raw.price, d.price),
    labour: str(raw.labour, d.labour),
    discount: str(raw.discount, d.discount),
    gst: str(raw.gst, d.gst),
    accessories,
    trimLen: str(raw.trimLen, d.trimLen),
    trimUnit: unit(raw.trimUnit, d.trimUnit),
  };
}

/* =====================================================================
   Main component
   ===================================================================== */

export default function PVCPanelCalculator() {
  const [p, setP] = useState<Project>(DEFAULT_PROJECT);
  const [theme, setTheme] = useState<Theme>("light");
  const [previewId, setPreviewId] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [hydrated, setHydrated] = useState(false);

  const c = useMemo(() => calculate(p), [p]);

  /* ---------- load and save ---------- */
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const s = JSON.parse(raw);
        const loaded = sanitize(s.project);
        if (loaded) {
          let max = idCounter;
          loaded.surfaces.forEach((x) => {
            max = Math.max(max, x.id, ...x.openings.map((o) => o.id));
          });
          loaded.accessories.forEach((x) => (max = Math.max(max, x.id)));
          idCounter = max;
          setP(loaded);
        }
        if (s.theme === "light" || s.theme === "dark") setTheme(s.theme);
      } else if (window.matchMedia?.("(prefers-color-scheme: dark)").matches) {
        setTheme("dark");
      }
    } catch {
      /* ignore broken saved data */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ project: p, theme }));
    } catch {
      /* storage may be unavailable */
    }
  }, [hydrated, p, theme]);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(t);
  }, [notice]);

  /* ---------- project updates ---------- */
  const set = (patch: Partial<Project>) => setP((prev) => ({ ...prev, ...patch }));

  const changeUnit = (next: Unit) =>
    setP((prev) => {
      if (prev.unit === next) return prev;
      const cv = (v: string) => convert(v, prev.unit, next);
      return {
        ...prev,
        unit: next,
        roomL: cv(prev.roomL),
        roomW: cv(prev.roomW),
        roomH: cv(prev.roomH),
        surfaces: prev.surfaces.map((s) => ({
          ...s,
          a: cv(s.a),
          b: cv(s.b),
          openings: s.openings.map((o) => ({ ...o, w: cv(o.w), h: cv(o.h) })),
        })),
      };
    });

  const updateSurface = (id: number, patch: Partial<Surface>) =>
    setP((prev) => ({ ...prev, surfaces: prev.surfaces.map((s) => (s.id === id ? { ...s, ...patch } : s)) }));

  const addSurface = (type: SurfaceType) =>
    setP((prev) => {
      const count = prev.surfaces.filter((s) => s.type === type).length + 1;
      const a = type === "ceiling" ? "12" : "12";
      const b = type === "ceiling" ? "10" : "10";
      return {
        ...prev,
        surfaces: [
          ...prev.surfaces,
          makeSurface(type, `${type === "ceiling" ? "Ceiling" : "Wall"} ${count}`, convert(a, "ft", prev.unit), convert(b, "ft", prev.unit)),
        ],
      };
    });

  const duplicateSurface = (id: number) =>
    setP((prev) => {
      const src = prev.surfaces.find((s) => s.id === id);
      if (!src) return prev;
      const copy: Surface = {
        ...src,
        id: uid(),
        name: `${src.name} copy`,
        openings: src.openings.map((o) => ({ ...o, id: uid() })),
      };
      const index = prev.surfaces.findIndex((s) => s.id === id);
      const next = [...prev.surfaces];
      next.splice(index + 1, 0, copy);
      return { ...prev, surfaces: next };
    });

  const removeSurface = (id: number) =>
    setP((prev) => ({ ...prev, surfaces: prev.surfaces.filter((s) => s.id !== id) }));

  const addRoom = () => {
    const L = num(p.roomL);
    const Wd = num(p.roomW);
    const Ht = num(p.roomH);
    if (L <= 0 || Wd <= 0 || Ht <= 0) {
      setNotice("Enter the room length, width and height first.");
      return;
    }
    const base = p.roomName.trim() || "Room";
    setP((prev) => ({
      ...prev,
      surfaces: [
        ...prev.surfaces,
        makeSurface("ceiling", `${base} ceiling`, prev.roomL, prev.roomW),
        makeSurface("wall", `${base} wall A`, prev.roomL, prev.roomH),
        makeSurface("wall", `${base} wall B`, prev.roomW, prev.roomH),
        makeSurface("wall", `${base} wall C`, prev.roomL, prev.roomH),
        makeSurface("wall", `${base} wall D`, prev.roomW, prev.roomH),
      ],
    }));
    setNotice(`${base} added with a ceiling and four walls.`);
  };

  const addOpening = (surfaceId: number, kind: "door" | "window" | "custom") => {
    setP((prev) => ({
      ...prev,
      surfaces: prev.surfaces.map((s) => {
        if (s.id !== surfaceId) return s;
        const mmToUnit = (mm: number) => String(rnd(mm / UNIT_MM[prev.unit], 2));
        const o: Opening =
          kind === "door"
            ? { id: uid(), name: "Door", w: mmToUnit(900), h: mmToUnit(2100), qty: "1" }
            : kind === "window"
            ? { id: uid(), name: "Window", w: mmToUnit(1200), h: mmToUnit(1200), qty: "1" }
            : { id: uid(), name: "Opening", w: "", h: "", qty: "1" };
        return { ...s, openings: [...s.openings, o] };
      }),
    }));
  };

  const updateOpening = (surfaceId: number, openingId: number, patch: Partial<Opening>) =>
    setP((prev) => ({
      ...prev,
      surfaces: prev.surfaces.map((s) =>
        s.id === surfaceId ? { ...s, openings: s.openings.map((o) => (o.id === openingId ? { ...o, ...patch } : o)) } : s
      ),
    }));

  const removeOpening = (surfaceId: number, openingId: number) =>
    setP((prev) => ({
      ...prev,
      surfaces: prev.surfaces.map((s) =>
        s.id === surfaceId ? { ...s, openings: s.openings.filter((o) => o.id !== openingId) } : s
      ),
    }));

  const applyPreset = (id: string) => {
    const preset = PRESETS.find((x) => x.id === id);
    if (!preset) return;
    set({ presetId: id, pLen: preset.len, pLenUnit: preset.lenUnit, pWid: preset.wid, pWidUnit: preset.widUnit, pEff: "" });
  };

  const addAccessory = (name: string) =>
    setP((prev) => ({ ...prev, accessories: [...prev.accessories, { id: uid(), name, qty: "1", price: "0" }] }));

  const updateAccessory = (id: number, patch: Partial<Accessory>) =>
    setP((prev) => ({ ...prev, accessories: prev.accessories.map((a) => (a.id === id ? { ...a, ...patch } : a)) }));

  const removeAccessory = (id: number) =>
    setP((prev) => ({ ...prev, accessories: prev.accessories.filter((a) => a.id !== id) }));

  const reset = () => {
    setP({ ...DEFAULT_PROJECT, surfaces: DEFAULT_PROJECT.surfaces.map((s) => ({ ...s, openings: [] })), accessories: [] });
    setPreviewId(null);
    setNotice("Everything was reset to the defaults.");
  };

  /* ---------- outputs ---------- */
  const canExport = c.quantity > 0;

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(buildSummary(p, c));
      setNotice("Summary copied.");
    } catch {
      setNotice("Copy was blocked by the browser. Try the CSV download instead.");
    }
  }

  function shareWhatsApp() {
    window.open(`https://wa.me/?text=${encodeURIComponent(buildSummary(p, c))}`, "_blank", "noopener,noreferrer");
  }

  function downloadCsv() {
    const blob = new Blob([buildCsv(p, c)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = p.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "pvc-estimate";
    a.href = url;
    a.download = `${slug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function printEstimate() {
    const html = buildPrintHtml(p, c, new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }));
    const iframe = document.createElement("iframe");
    iframe.setAttribute("aria-hidden", "true");
    iframe.style.cssText = "position:fixed;right:0;bottom:0;width:0;height:0;border:0;";
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (!doc) {
      iframe.remove();
      setNotice("Printing is not available in this browser.");
      return;
    }
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => iframe.remove(), 1500);
    }, 250);
  }

  const previewSurface = c.surfaces.find((s) => s.id === previewId) ?? c.surfaces[0];
  const unitMm = UNIT_MM[p.unit];

  /* ---------- render ---------- */
  return (
    <div className="pv" data-theme={theme}>
      <header className="pv-top">
        <div className="pv-brand">
          <div className="pv-mark" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M3 9h18M3 15h18M12 3v18" />
            </svg>
          </div>
          <div>
            <h2>PVC Panel Calculator</h2>
            <p>Plan ceilings and walls, count the panels and price the whole job in one place.</p>
          </div>
        </div>
        <div className="pv-top-actions">
          <button type="button" className="pv-chip" onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}>
            {theme === "light" ? "Dark mode" : "Light mode"}
          </button>
          <button type="button" className="pv-chip" onClick={reset}>
            Reset all
          </button>
        </div>
      </header>

      <div className="pv-grid">
        <div className="pv-col">
          {/* ---------------- SURFACES ---------------- */}
          <section className="pv-card">
            <div className="pv-head">
              <div>
                <h3>Surfaces</h3>
                <p>Add every ceiling and wall you want to cover.</p>
              </div>
              <div className="pv-seg" role="group" aria-label="Measurement unit">
                {PROJECT_UNITS.map((u) => (
                  <button key={u} type="button" aria-pressed={p.unit === u} className={p.unit === u ? "on" : ""} onClick={() => changeUnit(u)}>
                    {u}
                  </button>
                ))}
              </div>
            </div>

            <div className="pv-field pv-gap">
              <label htmlFor="pv-project-name">Project name (optional)</label>
              <div className="pv-input">
                <input
                  id="pv-project-name"
                  type="text"
                  value={p.name}
                  maxLength={60}
                  placeholder="Example: Sharma residence, 2nd floor"
                  onChange={(e) => set({ name: e.target.value })}
                />
              </div>
            </div>

            <details className="pv-room">
              <summary>Quick add a full room (ceiling and four walls)</summary>
              <div className="pv-room-grid">
                <div className="pv-field">
                  <label htmlFor="pv-room-name">Room name</label>
                  <div className="pv-input">
                    <input id="pv-room-name" type="text" value={p.roomName} maxLength={30} onChange={(e) => set({ roomName: e.target.value })} />
                  </div>
                </div>
                <NumField label="Length" value={p.roomL} onChange={(v) => set({ roomL: v })} suffix={p.unit} />
                <NumField label="Width" value={p.roomW} onChange={(v) => set({ roomW: v })} suffix={p.unit} />
                <NumField label="Height" value={p.roomH} onChange={(v) => set({ roomH: v })} suffix={p.unit} />
              </div>
              <button type="button" className="pv-btn sm" onClick={addRoom}>
                Add room
              </button>
            </details>

            {p.surfaces.length === 0 && (
              <div className="pv-empty">No surfaces yet. Add a ceiling or a wall below, or add a full room above.</div>
            )}

            <div className="pv-surfaces">
              {p.surfaces.map((s) => {
                const [l1, l2] = dimLabels(s.type);
                const sc = c.surfaces.find((x) => x.id === s.id);
                const dl = dirLabels(s.type);
                return (
                  <article className="pv-surface" key={s.id}>
                    <div className="pv-surface-top">
                      <div className="pv-seg small" role="group" aria-label="Surface type">
                        {(["ceiling", "wall"] as SurfaceType[]).map((t) => (
                          <button
                            key={t}
                            type="button"
                            aria-pressed={s.type === t}
                            className={s.type === t ? "on" : ""}
                            onClick={() => updateSurface(s.id, { type: t, dir: "auto" })}
                          >
                            {t === "ceiling" ? "Ceiling" : "Wall"}
                          </button>
                        ))}
                      </div>
                      <div className="pv-input name">
                        <input
                          type="text"
                          aria-label="Surface name"
                          value={s.name}
                          maxLength={40}
                          onChange={(e) => updateSurface(s.id, { name: e.target.value })}
                        />
                      </div>
                      <button type="button" className="pv-link" onClick={() => duplicateSurface(s.id)}>
                        Duplicate
                      </button>
                      <button type="button" className="pv-link danger" onClick={() => removeSurface(s.id)}>
                        Remove
                      </button>
                    </div>

                    <div className="pv-fields-3">
                      <NumField label={l1} value={s.a} onChange={(v) => updateSurface(s.id, { a: v })} suffix={p.unit} />
                      <NumField label={l2} value={s.b} onChange={(v) => updateSurface(s.id, { b: v })} suffix={p.unit} />
                      <NumField
                        label={s.type === "ceiling" ? "Identical ceilings" : "Identical walls"}
                        value={s.qty}
                        onChange={(v) => updateSurface(s.id, { qty: v })}
                        suffix="×"
                      />
                    </div>

                    <div className="pv-field">
                      <label htmlFor={`pv-dir-${s.id}`}>Panel direction</label>
                      <div className="pv-input">
                        <select id={`pv-dir-${s.id}`} value={s.dir} onChange={(e) => updateSurface(s.id, { dir: e.target.value as Dir })}>
                          <option value="auto">Automatic (fewest panels)</option>
                          <option value="a">{dl.a}</option>
                          <option value="b">{dl.b}</option>
                        </select>
                      </div>
                    </div>

                    {s.type === "wall" && (
                      <div className="pv-openings">
                        <div className="pv-sub">
                          <strong>Doors and windows</strong>
                          <span>Deducted in Area mode</span>
                        </div>
                        {s.openings.map((o) => (
                          <div className="pv-opening" key={o.id}>
                            <div className="pv-field">
                              <label htmlFor={`pv-on-${o.id}`}>Name</label>
                              <div className="pv-input">
                                <input
                                  id={`pv-on-${o.id}`}
                                  type="text"
                                  value={o.name}
                                  maxLength={24}
                                  onChange={(e) => updateOpening(s.id, o.id, { name: e.target.value })}
                                />
                              </div>
                            </div>
                            <NumField label="Width" value={o.w} onChange={(v) => updateOpening(s.id, o.id, { w: v })} suffix={p.unit} />
                            <NumField label="Height" value={o.h} onChange={(v) => updateOpening(s.id, o.id, { h: v })} suffix={p.unit} />
                            <NumField label="Count" value={o.qty} onChange={(v) => updateOpening(s.id, o.id, { qty: v })} suffix="×" />
                            <button type="button" className="pv-x" aria-label={`Remove ${o.name}`} onClick={() => removeOpening(s.id, o.id)}>
                              ×
                            </button>
                          </div>
                        ))}
                        <div className="pv-pills">
                          <button type="button" onClick={() => addOpening(s.id, "door")}>+ Door</button>
                          <button type="button" onClick={() => addOpening(s.id, "window")}>+ Window</button>
                          <button type="button" onClick={() => addOpening(s.id, "custom")}>+ Custom opening</button>
                        </div>
                      </div>
                    )}

                    {sc && (
                      <div className="pv-surface-foot">
                        <span>
                          Net area <strong>{fmt(sc.net / SQFT_MM2)} sq ft</strong>
                        </span>
                        <span>
                          Layout <strong>{sc.panelsLayout} panels</strong>
                        </span>
                        <span>
                          Area <strong>≈ {fmt(sc.panelsAreaExact, 1)} panels</strong>
                        </span>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>

            <div className="pv-add-row">
              <button type="button" className="pv-add" onClick={() => addSurface("ceiling")}>
                + Add ceiling
              </button>
              <button type="button" className="pv-add" onClick={() => addSurface("wall")}>
                + Add wall
              </button>
            </div>
          </section>

          {/* ---------------- PANEL ---------------- */}
          <section className="pv-card">
            <div className="pv-head">
              <div>
                <h3>PVC panel</h3>
                <p>Pick a common size or enter your own.</p>
              </div>
            </div>

            <div className="pv-pills big" role="group" aria-label="Panel size presets">
              {PRESETS.map((x) => (
                <button key={x.id} type="button" aria-pressed={p.presetId === x.id} className={p.presetId === x.id ? "on" : ""} onClick={() => applyPreset(x.id)}>
                  {x.label}
                </button>
              ))}
              <button type="button" aria-pressed={p.presetId === "custom"} className={p.presetId === "custom" ? "on" : ""} onClick={() => set({ presetId: "custom" })}>
                Custom
              </button>
            </div>

            <div className="pv-fields-3 pv-gap">
              <NumField
                label="Panel length"
                value={p.pLen}
                onChange={(v) => set({ pLen: v, presetId: "custom" })}
                unit={p.pLenUnit}
                units={ALL_UNITS}
                onUnit={(u) => set({ pLenUnit: u, presetId: "custom" })}
              />
              <NumField
                label="Panel width"
                value={p.pWid}
                onChange={(v) => set({ pWid: v, presetId: "custom" })}
                unit={p.pWidUnit}
                units={ALL_UNITS}
                onUnit={(u) => set({ pWidUnit: u, presetId: "custom" })}
              />
              <NumField
                label="Cover width (optional)"
                value={p.pEff}
                onChange={(v) => set({ pEff: v })}
                suffix={p.pWidUnit}
                placeholder="Same as width"
                hint="Width left visible after joints overlap."
              />
            </div>

            <div className="pv-info">
              <span>Each panel covers</span>
              <strong>
                {fmt(c.panelArea / SQFT_MM2)} sq ft <em>({fmt(c.panelArea / 1e6, 3)} sq m)</em>
              </strong>
              <small>Based on length × cover width. Check the cover width with your supplier, since interlocking panels lose a little width at each joint.</small>
            </div>
          </section>

          {/* ---------------- METHOD ---------------- */}
          <section className="pv-card">
            <div className="pv-head">
              <div>
                <h3>Method and wastage</h3>
                <p>Choose how the panel count is worked out.</p>
              </div>
            </div>

            <div className="pv-methods" role="group" aria-label="Estimation method">
              <button type="button" aria-pressed={p.method === "layout"} className={p.method === "layout" ? "on" : ""} onClick={() => set({ method: "layout" })}>
                <strong>Layout</strong>
                <small>Counts whole strips and cut panels. Best for buying.</small>
              </button>
              <button type="button" aria-pressed={p.method === "area"} className={p.method === "area" ? "on" : ""} onClick={() => set({ method: "area" })}>
                <strong>Area</strong>
                <small>Divides total area by panel area. Quick check.</small>
              </button>
            </div>

            <label className="pv-switch pv-gap">
              <input type="checkbox" checked={p.reuse} onChange={(e) => set({ reuse: e.target.checked })} disabled={p.method !== "layout"} />
              <span className="track"><span className="thumb" /></span>
              <span>
                <strong>Reuse offcuts</strong>
                <small>Use the leftover piece of a cut panel on the next strip.</small>
              </span>
            </label>

            <div className="pv-fields-2 pv-gap">
              <NumField label="Wastage allowance" value={p.wastage} onChange={(v) => set({ wastage: v })} suffix="%" hint="Extra for cuts, damage and mistakes." />
              <div className="pv-field">
                <label>Quick pick</label>
                <div className="pv-pills">
                  {["5", "10", "15", "20"].map((w) => (
                    <button key={w} type="button" aria-pressed={p.wastage === w} className={p.wastage === w ? "on" : ""} onClick={() => set({ wastage: w })}>
                      {w}%
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* ---------------- PRICING ---------------- */}
          <section className="pv-card">
            <div className="pv-head">
              <div>
                <h3>Pricing and extras</h3>
                <p>Add labour, accessories, discount and tax for a full job cost.</p>
              </div>
            </div>

            <div className="pv-fields-2">
              <NumField label="Price per panel" value={p.price} onChange={(v) => set({ price: v })} prefix="₹" />
              <NumField label="Labour rate" value={p.labour} onChange={(v) => set({ labour: v })} prefix="₹" suffix="/ sq ft" />
              <NumField label="Discount" value={p.discount} onChange={(v) => set({ discount: v })} suffix="%" />
              <NumField label="GST" value={p.gst} onChange={(v) => set({ gst: v })} suffix="%" />
            </div>
            <div className="pv-pills pv-gap" aria-label="GST quick pick">
              {["0", "5", "12", "18"].map((g) => (
                <button key={g} type="button" aria-pressed={p.gst === g} className={p.gst === g ? "on" : ""} onClick={() => set({ gst: g })}>
                  GST {g}%
                </button>
              ))}
            </div>

            <div className="pv-sub pv-gap">
              <strong>Accessories</strong>
              <span>Channels, trims, screws, adhesive</span>
            </div>
            {p.accessories.map((a) => (
              <div className="pv-accessory" key={a.id}>
                <div className="pv-field">
                  <label htmlFor={`pv-an-${a.id}`}>Item</label>
                  <div className="pv-input">
                    <input id={`pv-an-${a.id}`} type="text" value={a.name} maxLength={40} onChange={(e) => updateAccessory(a.id, { name: e.target.value })} />
                  </div>
                </div>
                <NumField label="Quantity" value={a.qty} onChange={(v) => updateAccessory(a.id, { qty: v })} />
                <NumField label="Price each" value={a.price} onChange={(v) => updateAccessory(a.id, { price: v })} prefix="₹" />
                <button type="button" className="pv-x" aria-label={`Remove ${a.name}`} onClick={() => removeAccessory(a.id)}>
                  ×
                </button>
              </div>
            ))}
            <div className="pv-pills">
              {ACCESSORY_IDEAS.map((name) => (
                <button key={name} type="button" onClick={() => addAccessory(name)}>
                  + {name}
                </button>
              ))}
              <button type="button" onClick={() => addAccessory("Other item")}>+ Other</button>
            </div>

            <div className="pv-trim pv-gap">
              <NumField
                label="Trim piece length"
                value={p.trimLen}
                onChange={(v) => set({ trimLen: v })}
                unit={p.trimUnit}
                units={["ft", "m"]}
                onUnit={(u) => set({ trimUnit: u })}
              />
              <div className="pv-info flat">
                <span>Suggested trim</span>
                <strong>
                  {c.trimPieces} {c.trimPieces === 1 ? "piece" : "pieces"}
                </strong>
                <small>
                  About {fmt(c.edgeMm / UNIT_MM[p.trimUnit])} {p.trimUnit} of edge (ceiling perimeters plus one top edge per wall). Add it above with your price.
                </small>
              </div>
            </div>
          </section>
        </div>

        {/* ---------------- SUMMARY ---------------- */}
        <aside className="pv-side" id="pv-summary" aria-label="Estimate summary">
          <div className="pv-hero">
            <span>Panels to buy</span>
            <strong>{c.quantity}</strong>
            <small>
              {methodLabel(p)} · {fmt(c.waste)}% wastage
              {c.extraForWaste > 0 ? ` (+${c.extraForWaste})` : ""}
            </small>
          </div>

          <div className="pv-metrics">
            <div>
              <span>Net area</span>
              <strong>{fmt(c.netSqft)} sq ft</strong>
              <small>{fmt(c.netSqm)} sq m</small>
            </div>
            <div>
              <span>With wastage</span>
              <strong>{fmt(c.adjSqft)} sq ft</strong>
              <small>{fmt(c.adjSqft * 0.092903)} sq m</small>
            </div>
          </div>

          <div className="pv-compare">
            <span>
              Layout <strong>{c.layoutTotal}</strong>
            </span>
            <span>
              Area <strong>{c.areaTotal}</strong>
            </span>
            <small>Both counts include wastage. If they differ a lot, check your sizes.</small>
          </div>

          <div className="pv-cost">
            <div className="line"><span>Panels ({c.quantity} × {money(num(p.price))})</span><strong>{money(c.panelsCost)}</strong></div>
            {c.labourCost > 0 && <div className="line"><span>Labour</span><strong>{money(c.labourCost)}</strong></div>}
            {c.accessoriesCost > 0 && <div className="line"><span>Accessories</span><strong>{money(c.accessoriesCost)}</strong></div>}
            {c.discountAmt > 0 && <div className="line"><span>Discount</span><strong>-{money(c.discountAmt)}</strong></div>}
            {c.gstAmt > 0 && <div className="line"><span>GST</span><strong>{money(c.gstAmt)}</strong></div>}
            <div className="line total"><span>Estimated total</span><strong>{money(c.total)}</strong></div>
            {c.perSqft > 0 && <small>About {money(c.perSqft)} per sq ft, all included.</small>}
          </div>

          {c.warnings.length > 0 && (
            <ul className="pv-warn" role="alert">
              {c.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
          {c.notes.length > 0 && (
            <ul className="pv-notes">
              {c.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}

          <div className="pv-actions">
            <button type="button" className="pv-btn" onClick={printEstimate} disabled={!canExport}>
              Print or save PDF
            </button>
            <button type="button" className="pv-btn ghost" onClick={copySummary} disabled={!canExport}>
              Copy summary
            </button>
            <button type="button" className="pv-btn ghost" onClick={shareWhatsApp} disabled={!canExport}>
              Share on WhatsApp
            </button>
            <button type="button" className="pv-btn ghost" onClick={downloadCsv} disabled={!canExport}>
              Download CSV
            </button>
          </div>
          <p className="pv-status" role="status" aria-live="polite">
            {notice || "Your inputs are saved on this device."}
          </p>
        </aside>
      </div>

      {/* ---------------- BREAKDOWN AND PREVIEW ---------------- */}
      {c.surfaces.length > 0 && (
        <div className="pv-lower">
          <section className="pv-card">
            <div className="pv-head">
              <div>
                <h3>Surface breakdown</h3>
                <p>Layout counts are before wastage. The total above adds it.</p>
              </div>
            </div>
            <div className="pv-table-wrap">
              <table className="pv-table">
                <thead>
                  <tr>
                    <th>Surface</th>
                    <th>Size</th>
                    <th className="r">Net sq ft</th>
                    <th>Direction</th>
                    <th className="r">Strips</th>
                    <th className="r">Layout</th>
                    <th className="r">Area</th>
                  </tr>
                </thead>
                <tbody>
                  {c.surfaces.map((s) => (
                    <tr key={s.id}>
                      <td>
                        {s.name}
                        {s.qty > 1 ? ` × ${s.qty}` : ""}
                      </td>
                      <td>
                        {fmt(s.a / unitMm)} × {fmt(s.b / unitMm)} {p.unit}
                      </td>
                      <td className="r">{fmt((s.net * s.qty) / SQFT_MM2)}</td>
                      <td>{s.strips > 0 ? dirLabels(s.type)[s.dir] : "-"}</td>
                      <td className="r">{s.strips}</td>
                      <td className="r">{s.panelsLayout}</td>
                      <td className="r">{fmt(s.panelsAreaExact, 1)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={2}>Total before wastage</td>
                    <td className="r">{fmt(c.netSqft)}</td>
                    <td />
                    <td />
                    <td className="r">{c.surfaces.reduce((t, s) => t + s.panelsLayout, 0)}</td>
                    <td className="r">{fmt(c.surfaces.reduce((t, s) => t + s.panelsAreaExact, 0), 1)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>

          <section className="pv-card">
            <div className="pv-head">
              <div>
                <h3>Layout preview</h3>
                <p>See how the panels run across each surface.</p>
              </div>
              <div className="pv-field small">
                <label htmlFor="pv-preview-pick" className="sr">Surface to preview</label>
                <div className="pv-input">
                  <select id="pv-preview-pick" value={previewSurface?.id ?? ""} onChange={(e) => setPreviewId(Number(e.target.value))}>
                    {c.surfaces.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
            {previewSurface && <LayoutPreview sc={previewSurface} pl={c.pl} cw={c.cw} unit={p.unit} />}
          </section>
        </div>
      )}

      <p className="pv-disclaimer">
        This is a planning estimate. It does not account for pattern matching, odd-shaped rooms or exact joint positions. Confirm sizes, cover width and quantities with your supplier before you buy.
      </p>

      {/* Mobile summary bar */}
      <div className="pv-bar">
        <div>
          <span>Panels</span>
          <strong>{c.quantity}</strong>
        </div>
        <div>
          <span>Estimate</span>
          <strong>{money(c.total)}</strong>
        </div>
        <button
          type="button"
          className="pv-btn sm"
          onClick={() => document.getElementById("pv-summary")?.scrollIntoView({ behavior: "smooth", block: "start" })}
        >
          View summary
        </button>
      </div>

      <style jsx global>{`
        .pv {
          --bg: #f4f5f8;
          --surface: #ffffff;
          --surface-2: #f7f8fb;
          --line: #e4e8ef;
          --text: #171c28;
          --muted: #667085;
          --accent: #ff5a1f;
          --accent-2: #ff8a3d;
          --accent-soft: #fff0e8;
          --ink: #141a2a;
          --ok: #0f8a5f;
          --warn: #9a5b00;
          --warn-soft: #fff4de;
          --danger: #d23a3a;
          --rim: #1b2234;
          --strip-a: #eef1f6;
          --strip-b: #e1e6ef;
          --joint: #9aa5b8;
          --shadow: 0 1px 2px rgba(16, 24, 40, 0.04), 0 12px 32px rgba(16, 24, 40, 0.06);
          width: 100%;
          padding: 22px;
          border-radius: 24px;
          background: var(--bg);
          color: var(--text);
          font-family: inherit;
          font-variant-numeric: tabular-nums;
          box-sizing: border-box;
        }
        .pv[data-theme="dark"] {
          --bg: #0d1017;
          --surface: #151a24;
          --surface-2: #1b2130;
          --line: #263044;
          --text: #eef1f7;
          --muted: #93a0b7;
          --accent: #ff6a35;
          --accent-soft: #3a2116;
          --ink: #0a0d14;
          --ok: #4ade9c;
          --warn: #ffc56b;
          --warn-soft: #34270f;
          --danger: #ff7b7b;
          --rim: #e9ecf5;
          --strip-a: #1d2434;
          --strip-b: #252e43;
          --joint: #5a6784;
          --shadow: 0 1px 2px rgba(0, 0, 0, 0.3), 0 16px 40px rgba(0, 0, 0, 0.35);
        }
        .pv *,
        .pv *::before,
        .pv *::after {
          box-sizing: border-box;
        }
        .pv button {
          font-family: inherit;
          cursor: pointer;
          color: inherit;
        }
        .pv button:disabled,
        .pv input:disabled,
        .pv select:disabled {
          cursor: not-allowed;
          opacity: 0.5;
        }
        .pv button:focus-visible,
        .pv input:focus-visible,
        .pv select:focus-visible,
        .pv summary:focus-visible {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
        }
        .pv .sr {
          position: absolute;
          width: 1px;
          height: 1px;
          overflow: hidden;
          clip: rect(0 0 0 0);
        }

        /* header */
        .pv .pv-top {
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 14px;
          margin-bottom: 18px;
        }
        .pv .pv-brand {
          display: flex;
          align-items: center;
          gap: 14px;
        }
        .pv .pv-mark {
          width: 46px;
          height: 46px;
          display: grid;
          place-items: center;
          border-radius: 14px;
          color: #fff;
          background: linear-gradient(135deg, var(--accent), var(--accent-2));
          box-shadow: 0 8px 20px rgba(255, 90, 31, 0.35);
        }
        .pv .pv-brand h2 {
          margin: 0 0 3px;
          font-size: 22px;
          font-weight: 800;
          letter-spacing: -0.02em;
        }
        .pv .pv-brand p,
        .pv .pv-head p {
          margin: 0;
          color: var(--muted);
          font-size: 13px;
          line-height: 1.45;
        }
        .pv .pv-top-actions {
          display: flex;
          gap: 8px;
        }
        .pv .pv-chip {
          padding: 8px 14px;
          border: 1px solid var(--line);
          border-radius: 999px;
          background: var(--surface);
          font-size: 12px;
          font-weight: 650;
        }

        /* layout */
        .pv .pv-grid {
          display: grid;
          grid-template-columns: minmax(0, 1.5fr) minmax(300px, 0.9fr);
          gap: 18px;
          align-items: start;
        }
        .pv .pv-col {
          display: grid;
          gap: 18px;
          min-width: 0;
        }
        .pv .pv-side {
          position: sticky;
          top: 16px;
          display: grid;
          gap: 12px;
          padding: 16px;
          border: 1px solid var(--line);
          border-radius: 20px;
          background: var(--surface);
          box-shadow: var(--shadow);
        }
        .pv .pv-lower {
          display: grid;
          grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
          gap: 18px;
          margin-top: 18px;
          align-items: start;
        }
        .pv .pv-card {
          min-width: 0;
          padding: 22px;
          border: 1px solid var(--line);
          border-radius: 20px;
          background: var(--surface);
          box-shadow: var(--shadow);
        }
        .pv .pv-head {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 12px;
          margin-bottom: 16px;
        }
        .pv .pv-head h3 {
          margin: 0 0 4px;
          font-size: 17px;
          font-weight: 800;
          letter-spacing: -0.01em;
        }
        .pv .pv-gap {
          margin-top: 14px;
        }

        /* fields */
        .pv .pv-field {
          display: flex;
          flex-direction: column;
          gap: 6px;
          min-width: 0;
        }
        .pv .pv-field > label {
          color: var(--muted);
          font-size: 12px;
          font-weight: 700;
        }
        .pv .pv-field small {
          color: var(--muted);
          font-size: 11px;
          line-height: 1.4;
        }
        .pv .pv-bad-text {
          color: var(--danger) !important;
        }
        .pv .pv-input {
          display: flex;
          align-items: center;
          min-height: 42px;
          border: 1px solid var(--line);
          border-radius: 11px;
          background: var(--surface-2);
          overflow: hidden;
        }
        .pv .pv-input:focus-within {
          border-color: var(--accent);
          box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 18%, transparent);
        }
        .pv .pv-input.bad {
          border-color: var(--danger);
        }
        .pv .pv-input input,
        .pv .pv-input select {
          flex: 1;
          min-width: 0;
          height: 40px;
          padding: 0 12px;
          border: 0;
          outline: none;
          background: transparent;
          color: var(--text);
          font: inherit;
          font-size: 14px;
        }
        .pv .pv-input select {
          flex: 0 0 auto;
          cursor: pointer;
        }
        .pv .pv-input input + select {
          width: 62px;
          padding: 0 6px;
          border-left: 1px solid var(--line);
          font-size: 12px;
          font-weight: 700;
        }
        .pv .pv-input:has(> select:only-child) select {
          flex: 1;
        }
        .pv .pv-adorn {
          padding: 0 11px;
          color: var(--muted);
          font-size: 12px;
          font-weight: 700;
          white-space: nowrap;
        }
        .pv .pv-fields-3 {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
        }
        .pv .pv-fields-2 {
          display: grid;
          grid-template-columns: repeat(2, minmax(0, 1fr));
          gap: 12px;
        }
        .pv .pv-field.small {
          min-width: 150px;
        }

        /* buttons */
        .pv .pv-btn {
          min-height: 44px;
          padding: 0 16px;
          border: 0;
          border-radius: 12px;
          color: #fff;
          background: linear-gradient(115deg, #ff5a1f, #ff7a3d);
          box-shadow: 0 8px 18px rgba(255, 90, 31, 0.28);
          font-size: 13px;
          font-weight: 800;
        }
        .pv .pv-btn.sm {
          min-height: 36px;
          padding: 0 14px;
          font-size: 12px;
        }
        .pv .pv-btn.ghost {
          border: 1px solid var(--line);
          color: var(--text);
          background: var(--surface-2);
          box-shadow: none;
          font-weight: 700;
        }
        .pv .pv-btn:hover:not(:disabled) {
          filter: brightness(1.05);
        }
        .pv .pv-link {
          padding: 6px 4px;
          border: 0;
          background: none;
          color: var(--muted);
          font-size: 12px;
          font-weight: 700;
        }
        .pv .pv-link:hover {
          color: var(--text);
        }
        .pv .pv-link.danger:hover {
          color: var(--danger);
        }
        .pv .pv-x {
          width: 34px;
          height: 34px;
          align-self: end;
          margin-bottom: 4px;
          border: 0;
          border-radius: 9px;
          background: none;
          color: var(--muted);
          font-size: 20px;
          line-height: 1;
        }
        .pv .pv-x:hover {
          color: var(--danger);
          background: var(--surface-2);
        }

        .pv .pv-seg {
          display: flex;
          padding: 3px;
          border: 1px solid var(--line);
          border-radius: 11px;
          background: var(--surface-2);
        }
        .pv .pv-seg button {
          padding: 6px 13px;
          border: 0;
          border-radius: 8px;
          background: none;
          color: var(--muted);
          font-size: 12px;
          font-weight: 700;
        }
        .pv .pv-seg button.on {
          color: #fff;
          background: var(--accent);
        }
        .pv .pv-seg.small button {
          padding: 5px 10px;
        }

        .pv .pv-pills {
          display: flex;
          flex-wrap: wrap;
          gap: 7px;
        }
        .pv .pv-pills button {
          padding: 7px 12px;
          border: 1px solid var(--line);
          border-radius: 999px;
          background: var(--surface-2);
          font-size: 12px;
          font-weight: 650;
        }
        .pv .pv-pills button:hover {
          border-color: var(--accent);
        }
        .pv .pv-pills button.on {
          border-color: var(--accent);
          color: var(--accent);
          background: var(--accent-soft);
        }
        .pv .pv-pills.big button {
          padding: 9px 14px;
          font-size: 13px;
        }

        /* surfaces */
        .pv .pv-room {
          margin-bottom: 14px;
          padding: 12px 14px;
          border: 1px dashed var(--line);
          border-radius: 12px;
        }
        .pv .pv-room summary {
          cursor: pointer;
          color: var(--muted);
          font-size: 12px;
          font-weight: 700;
        }
        .pv .pv-room-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 10px;
          margin: 12px 0;
        }
        .pv .pv-surfaces {
          display: grid;
          gap: 12px;
        }
        .pv .pv-surface {
          display: grid;
          gap: 12px;
          padding: 16px;
          border: 1px solid var(--line);
          border-radius: 16px;
          background: var(--surface-2);
        }
        .pv .pv-surface-top {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }
        .pv .pv-input.name {
          flex: 1;
          min-width: 140px;
          background: var(--surface);
        }
        .pv .pv-surface .pv-input {
          background: var(--surface);
        }
        .pv .pv-surface-foot {
          display: flex;
          flex-wrap: wrap;
          gap: 6px 18px;
          padding-top: 10px;
          border-top: 1px solid var(--line);
          color: var(--muted);
          font-size: 12px;
        }
        .pv .pv-surface-foot strong {
          margin-left: 4px;
          color: var(--text);
        }
        .pv .pv-openings {
          display: grid;
          gap: 10px;
          padding: 12px;
          border: 1px solid var(--line);
          border-radius: 12px;
          background: var(--surface);
        }
        .pv .pv-sub {
          display: flex;
          justify-content: space-between;
          gap: 8px;
          font-size: 12px;
        }
        .pv .pv-sub span {
          color: var(--muted);
        }
        .pv .pv-opening {
          display: grid;
          grid-template-columns: 1.3fr 1fr 1fr 0.7fr auto;
          gap: 8px;
          align-items: start;
        }
        .pv .pv-add-row {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
          margin-top: 12px;
        }
        .pv .pv-add {
          padding: 12px;
          border: 1px dashed color-mix(in srgb, var(--accent) 55%, var(--line));
          border-radius: 12px;
          background: var(--accent-soft);
          color: var(--accent);
          font-size: 13px;
          font-weight: 800;
        }
        .pv .pv-empty {
          padding: 26px 14px;
          border: 1px dashed var(--line);
          border-radius: 12px;
          color: var(--muted);
          font-size: 13px;
          text-align: center;
        }

        /* panel, methods, pricing */
        .pv .pv-info {
          display: grid;
          gap: 4px;
          margin-top: 14px;
          padding: 13px 15px;
          border-radius: 12px;
          background: var(--surface-2);
        }
        .pv .pv-info.flat {
          margin-top: 0;
        }
        .pv .pv-info span,
        .pv .pv-info small {
          color: var(--muted);
          font-size: 11px;
          line-height: 1.5;
        }
        .pv .pv-info strong {
          font-size: 17px;
        }
        .pv .pv-info em {
          color: var(--muted);
          font-size: 12px;
          font-style: normal;
          font-weight: 600;
        }
        .pv .pv-methods {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
        }
        .pv .pv-methods button {
          display: grid;
          gap: 4px;
          padding: 14px;
          border: 1px solid var(--line);
          border-radius: 13px;
          background: var(--surface);
          text-align: left;
        }
        .pv .pv-methods button strong {
          font-size: 13px;
        }
        .pv .pv-methods button small {
          color: var(--muted);
          font-size: 11px;
          line-height: 1.4;
        }
        .pv .pv-methods button.on {
          border-color: var(--accent);
          background: var(--accent-soft);
          box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 14%, transparent);
        }
        .pv .pv-switch {
          display: flex;
          align-items: center;
          gap: 12px;
          cursor: pointer;
        }
        .pv .pv-switch input {
          position: absolute;
          width: 1px;
          height: 1px;
          opacity: 0;
        }
        .pv .pv-switch .track {
          position: relative;
          width: 38px;
          height: 22px;
          flex-shrink: 0;
          border-radius: 999px;
          background: var(--line);
          transition: background 0.2s;
        }
        .pv .pv-switch .thumb {
          position: absolute;
          top: 3px;
          left: 3px;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: #fff;
          box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
          transition: transform 0.2s;
        }
        .pv .pv-switch input:checked + .track {
          background: var(--accent);
        }
        .pv .pv-switch input:checked + .track .thumb {
          transform: translateX(16px);
        }
        .pv .pv-switch input:focus-visible + .track {
          outline: 2px solid var(--accent);
          outline-offset: 2px;
        }
        .pv .pv-switch strong,
        .pv .pv-switch small {
          display: block;
        }
        .pv .pv-switch strong {
          font-size: 12px;
        }
        .pv .pv-switch small {
          margin-top: 2px;
          color: var(--muted);
          font-size: 11px;
        }
        .pv .pv-accessory {
          display: grid;
          grid-template-columns: 1.5fr 0.7fr 1fr auto;
          gap: 8px;
          margin-top: 10px;
        }
        .pv .pv-accessory + .pv-pills,
        .pv .pv-sub + .pv-pills,
        .pv .pv-sub + .pv-accessory {
          margin-top: 10px;
        }
        .pv .pv-trim {
          display: grid;
          grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr);
          gap: 12px;
          align-items: start;
        }

        /* summary */
        .pv .pv-hero {
          display: grid;
          gap: 4px;
          padding: 20px;
          border-radius: 16px;
          color: #fff;
          background: radial-gradient(circle at 90% 0%, rgba(255, 90, 31, 0.35), transparent 55%), var(--ink);
        }
        .pv .pv-hero span {
          color: #b8c1d4;
          font-size: 12px;
          font-weight: 700;
        }
        .pv .pv-hero strong {
          color: #ff7a45;
          font-size: 56px;
          line-height: 1;
          letter-spacing: -0.04em;
        }
        .pv .pv-hero small {
          color: #b8c1d4;
          font-size: 12px;
        }
        .pv .pv-metrics {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
        }
        .pv .pv-metrics div {
          display: grid;
          gap: 3px;
          padding: 12px 14px;
          border-radius: 12px;
          background: var(--surface-2);
        }
        .pv .pv-metrics span,
        .pv .pv-metrics small {
          color: var(--muted);
          font-size: 11px;
        }
        .pv .pv-metrics strong {
          font-size: 16px;
        }
        .pv .pv-compare {
          display: flex;
          flex-wrap: wrap;
          gap: 6px 16px;
          padding: 10px 14px;
          border: 1px dashed var(--line);
          border-radius: 12px;
          font-size: 12px;
        }
        .pv .pv-compare strong {
          margin-left: 4px;
        }
        .pv .pv-compare small {
          flex-basis: 100%;
          color: var(--muted);
          font-size: 11px;
        }
        .pv .pv-cost {
          display: grid;
          gap: 8px;
          padding: 14px;
          border-radius: 14px;
          background: var(--accent-soft);
        }
        .pv .pv-cost .line {
          display: flex;
          justify-content: space-between;
          gap: 10px;
          font-size: 13px;
        }
        .pv .pv-cost .line span {
          color: var(--muted);
        }
        .pv .pv-cost .line.total {
          padding-top: 10px;
          border-top: 1px solid color-mix(in srgb, var(--accent) 30%, transparent);
        }
        .pv .pv-cost .line.total span {
          color: var(--text);
          font-weight: 800;
        }
        .pv .pv-cost .line.total strong {
          color: var(--accent);
          font-size: 22px;
          letter-spacing: -0.02em;
        }
        .pv .pv-cost small {
          color: var(--muted);
          font-size: 11px;
        }
        .pv .pv-warn,
        .pv .pv-notes {
          display: grid;
          gap: 6px;
          margin: 0;
          padding: 10px 12px 10px 28px;
          border-radius: 12px;
          font-size: 12px;
          line-height: 1.5;
        }
        .pv .pv-warn {
          color: var(--warn);
          background: var(--warn-soft);
        }
        .pv .pv-notes {
          color: var(--muted);
          background: var(--surface-2);
        }
        .pv .pv-actions {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 8px;
        }
        .pv .pv-actions .pv-btn:first-child {
          grid-column: 1 / -1;
        }
        .pv .pv-status {
          margin: 0;
          color: var(--muted);
          font-size: 11px;
          text-align: center;
        }

        /* table and preview */
        .pv .pv-table-wrap {
          overflow-x: auto;
        }
        .pv .pv-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 12px;
        }
        .pv .pv-table th,
        .pv .pv-table td {
          padding: 10px 8px;
          border-bottom: 1px solid var(--line);
          text-align: left;
          white-space: nowrap;
        }
        .pv .pv-table th {
          color: var(--muted);
          font-size: 11px;
          font-weight: 700;
        }
        .pv .pv-table .r {
          text-align: right;
        }
        .pv .pv-table tfoot td {
          font-weight: 800;
          border-bottom: 0;
        }
        .pv .pv-svg {
          display: block;
          width: 100%;
          height: auto;
          border-radius: 12px;
          background: var(--surface-2);
        }
        .pv .pv-caption {
          margin: 10px 0 0;
          color: var(--muted);
          font-size: 12px;
          line-height: 1.5;
        }
        .pv .pv-disclaimer {
          margin: 16px 4px 0;
          color: var(--muted);
          font-size: 11px;
          line-height: 1.6;
        }
        .pv .pv-bar {
          display: none;
        }

        @media (max-width: 960px) {
          .pv .pv-grid,
          .pv .pv-lower {
            grid-template-columns: 1fr;
          }
          .pv .pv-side {
            position: static;
          }
          .pv .pv-bar {
            position: sticky;
            bottom: 10px;
            z-index: 20;
            display: flex;
            align-items: center;
            gap: 16px;
            margin-top: 16px;
            padding: 10px 12px 10px 16px;
            border-radius: 16px;
            color: #fff;
            background: var(--ink);
            box-shadow: 0 12px 30px rgba(0, 0, 0, 0.3);
          }
          .pv .pv-bar div {
            display: grid;
          }
          .pv .pv-bar span {
            color: #b8c1d4;
            font-size: 10px;
          }
          .pv .pv-bar strong {
            font-size: 16px;
          }
          .pv .pv-bar .pv-btn {
            margin-left: auto;
          }
        }
        @media (max-width: 640px) {
          .pv {
            padding: 14px;
            border-radius: 18px;
          }
          .pv .pv-card {
            padding: 16px;
          }
          .pv .pv-fields-3,
          .pv .pv-fields-2,
          .pv .pv-trim,
          .pv .pv-room-grid {
            grid-template-columns: 1fr 1fr;
          }
          .pv .pv-opening {
            grid-template-columns: 1fr 1fr;
          }
          .pv .pv-opening .pv-x {
            justify-self: end;
          }
          .pv .pv-accessory {
            grid-template-columns: 1fr 1fr;
          }
          .pv .pv-head {
            flex-wrap: wrap;
          }
          .pv .pv-methods {
            grid-template-columns: 1fr;
          }
        }
        @media (max-width: 400px) {
          .pv .pv-fields-3,
          .pv .pv-fields-2,
          .pv .pv-trim,
          .pv .pv-room-grid,
          .pv .pv-opening,
          .pv .pv-accessory {
            grid-template-columns: 1fr;
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .pv * {
            transition: none !important;
          }
        }
      `}</style>
    </div>
  );
}