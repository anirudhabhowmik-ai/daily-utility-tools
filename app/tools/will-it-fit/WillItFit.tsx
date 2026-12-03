"use client";

import { useEffect, useMemo, useRef, useState } from "react";

/* -------------------------------------------------------------------------- */
/*  Types & constants                                                         */
/* -------------------------------------------------------------------------- */

type Mode = "inside" | "through";
type Unit = "cm" | "mm" | "in" | "ft";

type Dimensions = { width: string; height: string; depth: string };
type Extra = { id: string; name: string; width: string; height: string };

type Row = {
  axis: string;
  itemDim: string;
  item: number;
  avail: number;
  gap: number;
};

type DiagramSpec = {
  title: string;
  boxW: number;
  boxH: number;
  itemW: number;
  itemH: number;
  angle: number;
};

type Option = {
  id: string;
  label: string;
  detail: string;
  minGap: number;
  fits: boolean;
  tilted: boolean;
  rows: Row[];
  diagrams: DiagramSpec[];
};

type Saved = {
  mode: Mode;
  unit: Unit;
  itemName: string;
  spaceName: string;
  item: Dimensions;
  space: Dimensions;
  clearance: string;
  upright: boolean;
  angled: boolean;
  extras: Extra[];
};

const EPS = 1e-9;
const MAX_EXTRAS = 8;
const STORAGE_KEY = "will-it-fit:v2";
const AXES = ["Width", "Height", "Depth"] as const;
const KEYS = ["width", "height", "depth"] as const;

const unitInfo: Record<Unit, { label: string; toCm: number }> = {
  cm: { label: "Centimeters", toCm: 1 },
  mm: { label: "Millimeters", toCm: 0.1 },
  in: { label: "Inches", toCm: 2.54 },
  ft: { label: "Feet", toCm: 30.48 },
};
const UNITS = Object.keys(unitInfo) as Unit[];

const emptyDims: Dimensions = { width: "", height: "", depth: "" };

const itemPresets = [
  { label: "Sofa", dims: ["190", "85", "90"] },
  { label: "Refrigerator", dims: ["70", "180", "70"] },
  { label: "Washing machine", dims: ["60", "85", "60"] },
  { label: "Wardrobe", dims: ["100", "200", "60"] },
  { label: "Dining table", dims: ["180", "75", "90"] },
  { label: "Bed frame", dims: ["200", "35", "160"] },
];

const spacePresetsInside = [
  { label: "Hatchback boot", dims: ["100", "50", "85"] },
  { label: "SUV boot", dims: ["110", "80", "95"] },
  { label: "Small van", dims: ["150", "130", "250"] },
  { label: "Lift cabin", dims: ["110", "220", "140"] },
];

const spacePresetsThrough = [
  { label: "Standard door", dims: ["76", "200", ""] },
  { label: "Wide door", dims: ["91", "200", ""] },
  { label: "Lift door", dims: ["90", "210", ""] },
  { label: "Patio door", dims: ["150", "205", ""] },
];

const PERMS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
];

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

function fmt(value: number, digits = 2) {
  if (!Number.isFinite(value)) return "0";
  return Number(value.toFixed(digits)) + 0 + "";
}

function parse(value: string) {
  return value.trim() === "" ? NaN : Number(value);
}

function isPositive(n: number) {
  return Number.isFinite(n) && n > 0;
}

function uid() {
  return Math.random().toString(36).slice(2, 9);
}

function sortOptions(list: Option[]) {
  return list.sort((a, b) => {
    if (a.fits !== b.fits) return a.fits ? -1 : 1;
    // Among working options, prefer ones that need no angling or tilting.
    if (a.fits && a.tilted !== b.tilted) return a.tilted ? 1 : -1;
    return b.minGap - a.minGap;
  });
}

function sanitize(raw: unknown): Partial<Saved> | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const out: Partial<Saved> = {};
  const numStr = (v: unknown) =>
    typeof v === "string" && v.length <= 12 && (v === "" || Number.isFinite(Number(v)))
      ? v
      : "";
  const text = (v: unknown, fallback: string) =>
    typeof v === "string" ? v.slice(0, 50) : fallback;
  const dims = (v: unknown): Dimensions | undefined => {
    if (!v || typeof v !== "object") return undefined;
    const d = v as Record<string, unknown>;
    return { width: numStr(d.width), height: numStr(d.height), depth: numStr(d.depth) };
  };

  if (r.mode === "inside" || r.mode === "through") out.mode = r.mode;
  if (UNITS.includes(r.unit as Unit)) out.unit = r.unit as Unit;
  if (typeof r.itemName === "string") out.itemName = text(r.itemName, "My item");
  if (typeof r.spaceName === "string") out.spaceName = text(r.spaceName, "The space");
  const item = dims(r.item);
  if (item) out.item = item;
  const space = dims(r.space);
  if (space) out.space = space;
  if (typeof r.clearance === "string") out.clearance = numStr(r.clearance);
  if (typeof r.upright === "boolean") out.upright = r.upright;
  if (typeof r.angled === "boolean") out.angled = r.angled;
  if (Array.isArray(r.extras)) {
    out.extras = r.extras.slice(0, MAX_EXTRAS).map((e, i) => {
      const x = (e && typeof e === "object" ? e : {}) as Record<string, unknown>;
      return {
        id: uid(),
        name: text(x.name, `Opening ${i + 2}`),
        width: numStr(x.width),
        height: numStr(x.height),
      };
    });
  }
  return out;
}

/** Best simple (grid) packing count for identical items inside a space. */
function countFit(item: number[], space: number[], c: number, upright: boolean) {
  let best: { total: number; layout: number[] } | null = null;
  for (const order of PERMS) {
    if (upright && order[1] !== 1) continue;
    const layout = order.map((ax, k) =>
      Math.max(0, Math.floor((space[k] + EPS) / (item[ax] + 2 * c)))
    );
    const total = layout[0] * layout[1] * layout[2];
    if (!best || total > best.total) best = { total, layout };
  }
  return best;
}

function analyseInside(
  item: number[],
  space: number[],
  c: number,
  upright: boolean,
  angled: boolean
): Option[] {
  const placements: { order: number[]; option: Option }[] = [];
  const seen = new Set<string>();

  for (const order of PERMS) {
    if (upright && order[1] !== 1) continue;

    const placed = order.map((i) => item[i]);
    const signature = placed.map((v) => v.toFixed(6)).join("|");
    if (seen.has(signature)) continue; // identical result (e.g. cube-like items)
    seen.add(signature);

    const gaps = placed.map((v, i) => space[i] - (v + 2 * c));
    const minGap = Math.min(...gaps);

    let label: string;
    if (order[1] === 1) {
      label = order[0] === 0 ? "Upright, as measured" : "Upright, turned 90°";
    } else {
      label = `Tipped over, ${AXES[order[1]].toLowerCase()} facing up`;
    }

    placements.push({
      order,
      option: {
        id: order.join(""),
        label,
        detail: `Item ${AXES[order[0]].toLowerCase()} runs along the space width.`,
        minGap,
        fits: minGap >= -EPS,
        tilted: false,
        rows: [0, 1, 2].map((i) => ({
          axis: `Space ${AXES[i].toLowerCase()}`,
          itemDim: `Item ${AXES[order[i]].toLowerCase()}`,
          item: placed[i],
          avail: space[i],
          gap: gaps[i],
        })),
        diagrams: [
          {
            title: "Front view",
            boxW: space[0],
            boxH: space[1],
            itemW: placed[0],
            itemH: placed[1],
            angle: 0,
          },
          {
            title: "Top view",
            boxW: space[0],
            boxH: space[2],
            itemW: placed[0],
            itemH: placed[2],
            angle: 0,
          },
        ],
      },
    });
  }

  const options = placements.map((p) => p.option);

  /* Angled placement: one item axis stays aligned with a space axis while the
     other two are rotated by θ inside the remaining plane. */
  if (angled) {
    for (const i of [0, 1, 2]) {
      for (const j of [0, 1, 2]) {
        if (upright && !(i === 1 && j === 1)) continue;
        // Skip if a straight placement with this alignment already works.
        if (placements.some((p) => p.order[j] === i && p.option.fits)) continue;

        const along = space[j] - (item[i] + 2 * c);
        if (along < -EPS) continue;

        const [a, b] = [0, 1, 2].filter((x) => x !== i);
        const [s1, s2] = [0, 1, 2].filter((x) => x !== j);
        const p = item[a];
        const q = item[b];

        let best: { theta: number; g1: number; g2: number; min: number } | null = null;
        for (let t = 0.5; t < 90; t += 0.5) {
          const rad = (t * Math.PI) / 180;
          const cos = Math.cos(rad);
          const sin = Math.sin(rad);
          const W = (p + 2 * c) * cos + (q + 2 * c) * sin;
          const H = (p + 2 * c) * sin + (q + 2 * c) * cos;
          const g1 = space[s1] - W;
          const g2 = space[s2] - H;
          const min = Math.min(g1, g2);
          if (!best || min > best.min) best = { theta: t, g1, g2, min };
        }
        if (!best || best.min < -EPS) continue;

        const rad = (best.theta * Math.PI) / 180;
        const rawW = p * Math.cos(rad) + q * Math.sin(rad);
        const rawH = p * Math.sin(rad) + q * Math.cos(rad);

        const rowData = [
          {
            s: j,
            row: {
              axis: `Space ${AXES[j].toLowerCase()}`,
              itemDim: `Item ${AXES[i].toLowerCase()}`,
              item: item[i],
              avail: space[j],
              gap: along,
            },
          },
          {
            s: s1,
            row: {
              axis: `Space ${AXES[s1].toLowerCase()}`,
              itemDim: "Angled footprint",
              item: rawW,
              avail: space[s1],
              gap: best.g1,
            },
          },
          {
            s: s2,
            row: {
              axis: `Space ${AXES[s2].toLowerCase()}`,
              itemDim: "Angled footprint",
              item: rawH,
              avail: space[s2],
              gap: best.g2,
            },
          },
        ].sort((x, y) => x.s - y.s);

        const viewTitle =
          j === 1 ? "Top view (angled)" : j === 2 ? "Front view (angled)" : "Side view (angled)";
        const theta = fmt(best.theta, 1);

        options.push({
          id: `a${i}${j}`,
          label:
            i === 1 && j === 1
              ? `Upright, turned ${theta}° on the floor`
              : `Item ${AXES[i].toLowerCase()} along space ${AXES[j].toLowerCase()}, turned ${theta}°`,
          detail: `Diagonal placement in the ${AXES[s1].toLowerCase()}–${AXES[s2].toLowerCase()} plane. Needs a careful angle when loading.`,
          minGap: Math.min(along, best.min),
          fits: true,
          tilted: true,
          rows: rowData.map((r) => r.row),
          diagrams: [
            {
              title: viewTitle,
              boxW: space[s1],
              boxH: space[s2],
              itemW: p,
              itemH: q,
              angle: best.theta,
            },
          ],
        });
      }
    }
  }

  return sortOptions(options);
}

function analyseThrough(
  item: number[],
  space: number[],
  c: number,
  upright: boolean
): Option[] {
  const openW = space[0];
  const openH = space[1];
  const options: Option[] = [];

  for (const travel of [0, 1, 2]) {
    if (upright && travel === 1) continue;

    const cross = [0, 1, 2].filter((i) => i !== travel);
    const p = item[cross[0]];
    const q = item[cross[1]];
    const heightIsP = cross[0] === 1;

    const thetas: number[] = [];
    if (upright) {
      thetas.push(heightIsP ? 90 : 0);
    } else {
      for (let t = 0; t <= 90; t += 0.5) thetas.push(t);
    }

    type Attempt = {
      theta: number;
      gapW: number;
      gapH: number;
      min: number;
      rawW: number;
      rawH: number;
    };
    let bestAny: Attempt | null = null;
    let bestStraight: Attempt | null = null;

    for (const theta of thetas) {
      const rad = (theta * Math.PI) / 180;
      const cos = Math.cos(rad);
      const sin = Math.sin(rad);
      const W = (p + 2 * c) * cos + (q + 2 * c) * sin;
      const H = (p + 2 * c) * sin + (q + 2 * c) * cos;
      const attempt: Attempt = {
        theta,
        gapW: openW - W,
        gapH: openH - H,
        min: Math.min(openW - W, openH - H),
        rawW: p * cos + q * sin,
        rawH: p * sin + q * cos,
      };
      if (!bestAny || attempt.min > bestAny.min) bestAny = attempt;
      if (theta === 0 || theta === 90) {
        if (!bestStraight || attempt.min > bestStraight.min) bestStraight = attempt;
      }
    }

    const chosen = bestStraight && bestStraight.min >= -EPS ? bestStraight : bestAny;
    if (!chosen) continue;

    const straight = chosen.theta === 0 || chosen.theta === 90;
    const alongWidth = chosen.theta === 0 ? cross[0] : cross[1];
    const alongHeight = chosen.theta === 0 ? cross[1] : cross[0];

    options.push({
      id: `t${travel}`,
      label: `Lead with the ${AXES[travel].toLowerCase()}`,
      detail: straight
        ? "Straight through, no tilting needed."
        : `Tilt it about ${fmt(chosen.theta <= 45 ? chosen.theta : 90 - chosen.theta)}° while passing through.`,
      minGap: chosen.min,
      fits: chosen.min >= -EPS,
      tilted: !straight,
      rows: [
        {
          axis: "Opening width",
          itemDim: straight ? `Item ${AXES[alongWidth].toLowerCase()}` : "Tilted cross-section",
          item: chosen.rawW,
          avail: openW,
          gap: chosen.gapW,
        },
        {
          axis: "Opening height",
          itemDim: straight ? `Item ${AXES[alongHeight].toLowerCase()}` : "Tilted cross-section",
          item: chosen.rawH,
          avail: openH,
          gap: chosen.gapH,
        },
      ],
      diagrams: [
        {
          title: "Looking through the opening",
          boxW: openW,
          boxH: openH,
          itemW: p,
          itemH: q,
          angle: chosen.theta,
        },
      ],
    });
  }

  return sortOptions(options);
}

/* -------------------------------------------------------------------------- */
/*  Diagram                                                                   */
/* -------------------------------------------------------------------------- */

function Diagram({ spec, unit, ok }: { spec: DiagramSpec; unit: Unit; ok: boolean }) {
  const VW = 260;
  const VH = 180;
  const pad = 30;
  const rad = (spec.angle * Math.PI) / 180;
  const bw = Math.abs(spec.itemW * Math.cos(rad)) + Math.abs(spec.itemH * Math.sin(rad));
  const bh = Math.abs(spec.itemW * Math.sin(rad)) + Math.abs(spec.itemH * Math.cos(rad));
  const maxW = Math.max(spec.boxW, bw);
  const maxH = Math.max(spec.boxH, bh);
  const s = Math.min((VW - pad * 2) / maxW, (VH - pad * 2) / maxH);
  const cx = VW / 2;
  const cy = VH / 2 + 2;

  return (
    <figure className="wif-fig">
      <svg
        viewBox={`0 0 ${VW} ${VH}`}
        role="img"
        aria-label={`${spec.title}: space ${fmt(spec.boxW)} by ${fmt(spec.boxH)} ${unit}, item ${fmt(spec.itemW)} by ${fmt(spec.itemH)} ${unit}`}
      >
        <text x={VW / 2} y={15} textAnchor="middle" className="wif-fig-title">
          {spec.title}
        </text>
        <rect
          x={cx - (spec.boxW * s) / 2}
          y={cy - (spec.boxH * s) / 2}
          width={spec.boxW * s}
          height={spec.boxH * s}
          rx={4}
          className="wif-d-box"
        />
        <rect
          x={cx - (spec.itemW * s) / 2}
          y={cy - (spec.itemH * s) / 2}
          width={spec.itemW * s}
          height={spec.itemH * s}
          rx={3}
          className={`wif-d-item ${ok ? "ok" : "bad"}`}
          transform={`rotate(${spec.angle} ${cx} ${cy})`}
        />
      </svg>
      <figcaption>
        Space {fmt(spec.boxW)} × {fmt(spec.boxH)} {unit} · Item {fmt(spec.itemW)} ×{" "}
        {fmt(spec.itemH)} {unit}
      </figcaption>
    </figure>
  );
}

/* -------------------------------------------------------------------------- */
/*  Component                                                                 */
/* -------------------------------------------------------------------------- */

export default function WillItFit() {
  const [mode, setMode] = useState<Mode>("inside");
  const [unit, setUnit] = useState<Unit>("cm");
  const [itemName, setItemName] = useState("My item");
  const [spaceName, setSpaceName] = useState("The space");
  const [item, setItem] = useState<Dimensions>(emptyDims);
  const [space, setSpace] = useState<Dimensions>(emptyDims);
  const [clearance, setClearance] = useState("1");
  const [upright, setUpright] = useState(false);
  const [angled, setAngled] = useState(true);
  const [extras, setExtras] = useState<Extra[]>([]);
  const [pick, setPick] = useState(0);
  const [sel, setSel] = useState<number | null>(null);
  const [copied, setCopied] = useState<"" | "ok" | "error" | "link" | "linkerror">("");
  const [hydrated, setHydrated] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const itemLabel = itemName.trim() || "Your item";
  const spaceLabel = spaceName.trim() || "the space";

  /* ---- persistence (local storage + shareable link) ---------------------- */

  useEffect(() => {
    try {
      let data: Partial<Saved> | null = null;
      const hash = window.location.hash;
      if (hash.startsWith("#wif=")) {
        data = sanitize(JSON.parse(decodeURIComponent(hash.slice(5))));
      }
      if (!data) {
        const stored = window.localStorage.getItem(STORAGE_KEY);
        if (stored) data = sanitize(JSON.parse(stored));
      }
      if (data) {
        if (data.mode) setMode(data.mode);
        if (data.unit) setUnit(data.unit);
        if (data.itemName !== undefined) setItemName(data.itemName);
        if (data.spaceName !== undefined) setSpaceName(data.spaceName);
        if (data.item) setItem(data.item);
        if (data.space) setSpace(data.space);
        if (data.clearance !== undefined) setClearance(data.clearance);
        if (data.upright !== undefined) setUpright(data.upright);
        if (data.angled !== undefined) setAngled(data.angled);
        if (data.extras) setExtras(data.extras);
      }
    } catch {
      /* ignore corrupt or blocked storage */
    }
    setHydrated(true);
    return () => window.clearTimeout(timer.current);
  }, []);

  function snapshot(): Saved {
    return { mode, unit, itemName, spaceName, item, space, clearance, upright, angled, extras };
  }

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot()));
    } catch {
      /* storage unavailable */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, mode, unit, itemName, spaceName, item, space, clearance, upright, angled, extras]);

  /* ---- derived ---------------------------------------------------------- */

  const analysis = useMemo(() => {
    const itemV = KEYS.map((k) => parse(item[k]));
    const spaceV = KEYS.map((k) => parse(space[k]));
    const c = parse(clearance);

    const needed = mode === "inside" ? [0, 1, 2] : [0, 1];
    const itemCount = itemV.filter(isPositive).length;
    const spaceCount = needed.filter((i) => isPositive(spaceV[i])).length;
    const total = 3 + needed.length;
    const entered = itemCount + spaceCount;
    const clearOk = Number.isFinite(c) && c >= 0;
    const ready = entered === total && clearOk;

    let results: { name: string; options: Option[] }[] = [];
    let fitsWithoutClearance = false;
    let count: { total: number; layout: number[] } | null = null;
    const skipped: string[] = [];

    if (ready) {
      if (mode === "inside") {
        results = [{ name: spaceLabel, options: analyseInside(itemV, spaceV, c, upright, angled) }];
        if (c > 0) {
          fitsWithoutClearance = analyseInside(itemV, spaceV, 0, upright, angled).some(
            (o) => o.fits
          );
        }
        count = countFit(itemV, spaceV, c, upright);
      } else {
        const openings = [{ name: spaceLabel, w: spaceV[0], h: spaceV[1] }];
        extras.forEach((e, i) => {
          const w = parse(e.width);
          const h = parse(e.height);
          const name = e.name.trim() || `Opening ${i + 2}`;
          if (isPositive(w) && isPositive(h)) openings.push({ name, w, h });
          else if (e.width.trim() || e.height.trim()) skipped.push(name);
        });
        results = openings.map((o) => ({
          name: o.name,
          options: analyseThrough(itemV, [o.w, o.h, 0], c, upright),
        }));
        if (c > 0) {
          fitsWithoutClearance = openings.every((o) =>
            analyseThrough(itemV, [o.w, o.h, 0], 0, upright).some((x) => x.fits)
          );
        }
      }
    }

    const itemVol = itemV.every(isPositive) ? itemV[0] * itemV[1] * itemV[2] : NaN;
    const spaceVol = spaceV.every(isPositive) ? spaceV[0] * spaceV[1] * spaceV[2] : NaN;

    return {
      c,
      entered,
      total,
      clearOk,
      ready,
      results,
      skipped,
      count,
      fitsWithoutClearance,
      volumePct:
        mode === "inside" && Number.isFinite(itemVol) && Number.isFinite(spaceVol)
          ? (itemVol / spaceVol) * 100
          : NaN,
    };
  }, [mode, item, space, clearance, upright, angled, extras, spaceLabel]);

  const results = analysis.results;
  const failingIdx = results.findIndex((r) => !r.options.some((o) => o.fits));
  const overallFit = results.length > 0 && failingIdx === -1;
  const selIdx = sel !== null && sel < results.length ? sel : failingIdx >= 0 ? failingIdx : 0;
  const current = results[selIdx];
  const fitting = current ? current.options.filter((o) => o.fits) : [];
  const hasFit = fitting.length > 0;
  const active: Option | undefined = current
    ? hasFit
      ? fitting[Math.min(pick, fitting.length - 1)]
      : current.options[0]
    : undefined;
  const failingBest = failingIdx >= 0 ? results[failingIdx].options[0] : undefined;
  const isRoute = results.length > 1;

  const tightThreshold = 1 / unitInfo[unit].toCm; // 1 cm expressed in the current unit
  const routeMin = results.reduce((min, r, i) => {
    const best = i === selIdx ? active : r.options.find((o) => o.fits);
    return best && best.fits ? Math.min(min, best.minGap) : min;
  }, Infinity);
  const isTight = overallFit && routeMin < tightThreshold;

  /* ---- handlers --------------------------------------------------------- */

  function touch() {
    setPick(0);
    setSel(null);
    setCopied("");
  }

  function updateDim(target: "item" | "space", key: keyof Dimensions, value: string) {
    (target === "item" ? setItem : setSpace)((cur) => ({ ...cur, [key]: value }));
    touch();
  }

  function changeUnit(next: Unit) {
    if (next === unit) return;
    const factor = unitInfo[unit].toCm / unitInfo[next].toCm;
    const conv = (v: string) => (v.trim() && Number.isFinite(Number(v)) ? fmt(Number(v) * factor, 4) : v);
    const convert = (d: Dimensions): Dimensions => ({
      width: conv(d.width),
      height: conv(d.height),
      depth: conv(d.depth),
    });
    setItem(convert(item));
    setSpace(convert(space));
    setClearance(conv(clearance));
    setExtras((cur) => cur.map((e) => ({ ...e, width: conv(e.width), height: conv(e.height) })));
    setUnit(next);
    touch();
  }

  function cmToUnit(value: string) {
    return value === "" ? "" : fmt(Number(value) / unitInfo[unit].toCm, 3);
  }

  function applyItemPreset(p: (typeof itemPresets)[number]) {
    setItem({
      width: cmToUnit(p.dims[0]),
      height: cmToUnit(p.dims[1]),
      depth: cmToUnit(p.dims[2]),
    });
    setItemName(p.label);
    touch();
  }

  function applySpacePreset(p: (typeof spacePresetsInside)[number]) {
    setSpace((cur) => ({
      width: cmToUnit(p.dims[0]),
      height: cmToUnit(p.dims[1]),
      depth: p.dims[2] === "" ? cur.depth : cmToUnit(p.dims[2]),
    }));
    setSpaceName(p.label);
    touch();
  }

  function swapMode(next: Mode) {
    setMode(next);
    touch();
  }

  function addExtra() {
    setExtras((cur) =>
      cur.length >= MAX_EXTRAS
        ? cur
        : [...cur, { id: uid(), name: `Opening ${cur.length + 2}`, width: "", height: "" }]
    );
    touch();
  }

  function updateExtra(id: string, patch: Partial<Extra>) {
    setExtras((cur) => cur.map((e) => (e.id === id ? { ...e, ...patch } : e)));
    touch();
  }

  function removeExtra(id: string) {
    setExtras((cur) => cur.filter((e) => e.id !== id));
    touch();
  }

  function reset() {
    setItem(emptyDims);
    setSpace(emptyDims);
    setItemName("My item");
    setSpaceName("The space");
    setClearance("1");
    setUnit("cm");
    setUpright(false);
    setAngled(true);
    setExtras([]);
    touch();
  }

  function flash(value: typeof copied) {
    setCopied(value);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(""), 2200);
  }

  async function copySummary() {
    if (!analysis.ready || !active) return;
    const dims = (d: Dimensions) =>
      `${d.width} × ${d.height}${mode === "inside" || d.depth ? ` × ${d.depth}` : ""} ${unit}`;
    const lines = [
      `📐 Will it fit? ${itemLabel} ${mode === "inside" ? "in" : "through"} ${spaceLabel}${
        isRoute ? ` (+${results.length - 1} more)` : ""
      }`,
      `Item: ${dims(item)}`,
      mode === "inside"
        ? `Space: ${dims(space)}`
        : `Opening: ${space.width} × ${space.height} ${unit}`,
      `Clearance: ${clearance} ${unit} per side${upright ? " · kept upright" : ""}`,
      "",
    ];

    if (isRoute) {
      results.forEach((r) => {
        const best = r.options.find((o) => o.fits);
        lines.push(
          best
            ? `✅ ${r.name}: ${best.label} (${fmt(best.minGap)} ${unit} spare)`
            : `❌ ${r.name}: ${fmt(-r.options[0].minGap)} ${unit} too tight`
        );
      });
    } else {
      lines.push(
        hasFit
          ? `✅ Fits: ${active.label}. ${active.detail} Tightest spare room: ${fmt(active.minGap)} ${unit}.`
          : `❌ Doesn't fit. Closest option is ${fmt(-active.minGap)} ${unit} too tight (${active.label}).`
      );
    }
    if (analysis.count && analysis.count.total > 1) {
      lines.push(`Up to ${analysis.count.total} identical items fit in a simple grid.`);
    }

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      flash("ok");
    } catch {
      flash("error");
    }
  }

  async function copyLink() {
    try {
      const url = `${window.location.origin}${window.location.pathname}${window.location.search}#wif=${encodeURIComponent(
        JSON.stringify(snapshot())
      )}`;
      await navigator.clipboard.writeText(url);
      flash("link");
    } catch {
      flash("linkerror");
    }
  }

  /* ---- sub-renderers ---------------------------------------------------- */

  function numberInput(
    value: string,
    onChange: (v: string) => void,
    opts: { invalid?: boolean; label?: string } = {}
  ) {
    return (
      <span className="wif-input-wrap">
        <input
          className={`wif-input ${opts.invalid ? "is-invalid" : ""}`}
          type="number"
          min="0"
          step="any"
          inputMode="decimal"
          placeholder="0"
          value={value}
          aria-label={opts.label}
          aria-invalid={opts.invalid}
          onWheel={(e) => e.currentTarget.blur()}
          onChange={(e) => onChange(e.target.value)}
        />
        <span className="wif-unit" aria-hidden="true">
          {unit}
        </span>
      </span>
    );
  }

  function dimFields(target: "item" | "space", dims: Dimensions, hideDepth = false) {
    const keys = hideDepth ? KEYS.slice(0, 2) : KEYS;
    return (
      <div className={`wif-dims ${hideDepth ? "two" : ""}`}>
        {keys.map((key, i) => {
          const value = parse(dims[key]);
          const invalid = dims[key].trim() !== "" && !isPositive(value);
          return (
            <label className="wif-field" key={`${target}-${key}`}>
              <span className="wif-label">{AXES[i]}</span>
              {numberInput(dims[key], (v) => updateDim(target, key, v), { invalid })}
            </label>
          );
        })}
      </div>
    );
  }

  function renderRow(row: Row) {
    const required = row.avail - row.gap;
    const pct = Math.max(0, Math.min(100, (required / row.avail) * 100));
    const over = row.gap < -EPS;
    const tight = !over && row.gap < row.avail * 0.02;
    return (
      <li className="wif-row" key={row.axis}>
        <div className="wif-row-top">
          <span className="wif-row-name">
            <strong>{row.axis}</strong>
            <span>{row.itemDim}</span>
          </span>
          <span className={`wif-row-gap ${over ? "bad" : tight ? "warn" : "ok"}`}>
            {over
              ? `${fmt(-row.gap)} ${unit} over`
              : `${fmt(Math.max(0, row.gap))} ${unit} spare`}
          </span>
        </div>
        <div className="wif-bar" aria-hidden="true">
          <div
            className={`wif-bar-fill ${over ? "bad" : tight ? "warn" : "ok"}`}
            style={{ width: `${over ? 100 : pct}%` }}
          />
        </div>
        <div className="wif-row-sub">
          Needs {fmt(required)} of {fmt(row.avail)} {unit}
          {analysis.c > 0 ? ` (includes clearance)` : ""}
        </div>
      </li>
    );
  }

  const spacePresets = mode === "inside" ? spacePresetsInside : spacePresetsThrough;

  /* ---- render ----------------------------------------------------------- */

  return (
    <div className="wif">
      <style>{css}</style>

      <header className="wif-header">
        <span className="wif-pill">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M3 17L17 3l4 4L7 21H3v-4zM13 7l4 4M9 11l2 2M6 14l2 2"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Measure once, move once
        </span>
        <h2 className="wif-title">Will It Fit?</h2>
        <p className="wif-lead">
          Check if furniture, appliances or boxes fit inside a space, or pass through a door,
          hallway and lift, with live results as you type.
        </p>
      </header>

      {/* Toolbar */}
      <section className="wif-card wif-toolbar" aria-label="Check settings">
        <div className="wif-tool">
          <span className="wif-label">What are you checking?</span>
          <div className="wif-seg" role="radiogroup" aria-label="Check type">
            {(
              [
                ["inside", "Fit inside a space"],
                ["through", "Pass through openings"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={mode === key}
                className={mode === key ? "is-on" : ""}
                onClick={() => swapMode(key)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="wif-tool">
          <span className="wif-label">Unit</span>
          <div className="wif-seg" role="radiogroup" aria-label="Measurement unit">
            {UNITS.map((u) => (
              <button
                key={u}
                type="button"
                role="radio"
                aria-checked={unit === u}
                title={unitInfo[u].label}
                className={unit === u ? "is-on" : ""}
                onClick={() => changeUnit(u)}
              >
                {u}
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="wif-layout">
        {/* Inputs */}
        <div className="wif-col">
          <section className="wif-card" aria-labelledby="wif-item-h">
            <div className="wif-card-head">
              <h3 id="wif-item-h" className="wif-h3">
                Item
              </h3>
              <span className="wif-muted">Measure the widest, tallest and deepest points.</span>
            </div>

            <label className="wif-field">
              <span className="wif-label">Name</span>
              <input
                className="wif-input"
                value={itemName}
                maxLength={50}
                placeholder="e.g. Sofa, fridge, table"
                onChange={(e) => {
                  setItemName(e.target.value);
                  setCopied("");
                }}
              />
            </label>

            <div className="wif-chips" aria-label="Item presets">
              {itemPresets.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className="wif-chip"
                  onClick={() => applyItemPreset(p)}
                >
                  {p.label}
                </button>
              ))}
            </div>
            <p className="wif-fine">
              Presets are approximate sizes. Measure your own item for a reliable answer.
            </p>

            {dimFields("item", item)}
          </section>

          <section className="wif-card" aria-labelledby="wif-space-h">
            <div className="wif-card-head">
              <h3 id="wif-space-h" className="wif-h3">
                {mode === "inside" ? "Space" : "Opening"}
              </h3>
              <span className="wif-muted">
                {mode === "inside"
                  ? "Use the usable inside width, height and depth."
                  : "Use the clear width and height, not the frame."}
              </span>
            </div>

            <label className="wif-field">
              <span className="wif-label">Name</span>
              <input
                className="wif-input"
                value={spaceName}
                maxLength={50}
                placeholder="e.g. Doorway, boot, lift"
                onChange={(e) => {
                  setSpaceName(e.target.value);
                  setCopied("");
                }}
              />
            </label>

            <div className="wif-chips" aria-label="Space presets">
              {spacePresets.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className="wif-chip"
                  onClick={() => applySpacePreset(p)}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {dimFields("space", space, mode === "through")}
            {mode === "through" && (
              <p className="wif-fine">
                Depth isn&apos;t needed. The item moves through the opening, so only its
                cross-section matters.
              </p>
            )}
          </section>

          {mode === "through" && (
            <section className="wif-card" aria-labelledby="wif-route-h">
              <div className="wif-card-head">
                <h3 id="wif-route-h" className="wif-h3">
                  More openings on the route
                </h3>
                <span className="wif-muted">
                  Optional. Add every hallway, door or lift the item must pass, and all are
                  checked together.
                </span>
              </div>

              {extras.length > 0 && (
                <ul className="wif-extras">
                  {extras.map((e, i) => {
                    const wBad = e.width.trim() !== "" && !isPositive(parse(e.width));
                    const hBad = e.height.trim() !== "" && !isPositive(parse(e.height));
                    return (
                      <li className="wif-extra" key={e.id}>
                        <div className="wif-extra-top">
                          <input
                            className="wif-input"
                            value={e.name}
                            maxLength={50}
                            aria-label={`Name of opening ${i + 2}`}
                            placeholder={`Opening ${i + 2}`}
                            onChange={(ev) => updateExtra(e.id, { name: ev.target.value })}
                          />
                          <button
                            type="button"
                            className="wif-remove"
                            aria-label={`Remove ${e.name || `opening ${i + 2}`}`}
                            onClick={() => removeExtra(e.id)}
                          >
                            ✕
                          </button>
                        </div>
                        <div className="wif-dims two">
                          <label className="wif-field">
                            <span className="wif-label">Width</span>
                            {numberInput(e.width, (v) => updateExtra(e.id, { width: v }), {
                              invalid: wBad,
                              label: `Width of ${e.name || `opening ${i + 2}`}`,
                            })}
                          </label>
                          <label className="wif-field">
                            <span className="wif-label">Height</span>
                            {numberInput(e.height, (v) => updateExtra(e.id, { height: v }), {
                              invalid: hBad,
                              label: `Height of ${e.name || `opening ${i + 2}`}`,
                            })}
                          </label>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              <button
                type="button"
                className="wif-add"
                onClick={addExtra}
                disabled={extras.length >= MAX_EXTRAS}
              >
                + Add another opening
              </button>
            </section>
          )}

          <section className="wif-card" aria-labelledby="wif-opt-h">
            <h3 id="wif-opt-h" className="wif-h3">
              Options
            </h3>

            <div className="wif-opt">
              <label className="wif-field" style={{ maxWidth: 220 }}>
                <span className="wif-label">Clearance per side</span>
                {numberInput(
                  clearance,
                  (v) => {
                    setClearance(v);
                    touch();
                  },
                  { invalid: clearance.trim() !== "" && !analysis.clearOk }
                )}
              </label>
              <p className="wif-fine" style={{ margin: 0 }}>
                Spare room kept on every side, so you can grip the item and avoid scraping walls.
              </p>
            </div>

            <div className="wif-switch-row">
              <div>
                <strong>Keep it upright</strong>
                <p className="wif-fine" style={{ margin: "2px 0 0" }}>
                  Use for fridges, washing machines and anything that shouldn&apos;t be tipped or
                  tilted.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={upright}
                aria-label="Keep item upright"
                className={`wif-switch ${upright ? "is-on" : ""}`}
                onClick={() => {
                  setUpright((v) => !v);
                  touch();
                }}
              >
                <span />
              </button>
            </div>

            {mode === "inside" && (
              <div className="wif-switch-row">
                <div>
                  <strong>Allow angled placement</strong>
                  <p className="wif-fine" style={{ margin: "2px 0 0" }}>
                    Also try placing the item diagonally when straight placement fails.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={angled}
                  aria-label="Allow angled placement"
                  className={`wif-switch ${angled ? "is-on" : ""}`}
                  onClick={() => {
                    setAngled((v) => !v);
                    touch();
                  }}
                >
                  <span />
                </button>
              </div>
            )}
          </section>

          <div className="wif-footer-actions">
            <button type="button" className="wif-reset" onClick={copyLink}>
              {copied === "link"
                ? "Link copied"
                : copied === "linkerror"
                ? "Couldn't copy link"
                : "Copy share link"}
            </button>
            <button type="button" className="wif-reset" onClick={reset}>
              Reset everything
            </button>
          </div>
        </div>

        {/* Result */}
        <aside className="wif-col wif-sticky">
          <section
            className={`wif-card wif-result ${
              !analysis.ready || !active ? "idle" : overallFit ? "success" : "failure"
            }`}
          >
            {!analysis.ready || !active || !current ? (
              <div className="wif-idle" aria-live="polite">
                <div className="wif-ring" aria-hidden="true">
                  <svg viewBox="0 0 36 36">
                    <circle cx="18" cy="18" r="15.5" className="wif-ring-bg" />
                    <circle
                      cx="18"
                      cy="18"
                      r="15.5"
                      className="wif-ring-fg"
                      strokeDasharray={`${(analysis.entered / analysis.total) * 97.4} 97.4`}
                    />
                  </svg>
                  <span>
                    {analysis.entered}/{analysis.total}
                  </span>
                </div>
                <h3 className="wif-h3">Your answer appears here</h3>
                <p className="wif-muted">
                  {analysis.entered < analysis.total
                    ? `Enter ${analysis.total - analysis.entered} more measurement${
                        analysis.total - analysis.entered === 1 ? "" : "s"
                      } to see if ${itemLabel.toLowerCase() === "your item" ? "it" : itemLabel} fits.`
                    : "Clearance must be zero or more."}
                </p>
              </div>
            ) : (
              <>
                <div className="wif-verdict" aria-live="polite">
                  <span className={`wif-badge ${overallFit ? "ok" : "bad"}`} aria-hidden="true">
                    {overallFit ? (
                      <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
                        <path d="M5 12.5l4.5 4.5L19 7.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    ) : (
                      <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
                        <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
                      </svg>
                    )}
                  </span>
                  <div>
                    <h3 className="wif-verdict-title">
                      {overallFit
                        ? `${itemLabel} ${mode === "inside" ? "fits" : "gets through"}`
                        : `${itemLabel} won't ${mode === "inside" ? "fit" : "get through"}`}
                    </h3>
                    <p className="wif-muted">
                      {isRoute
                        ? overallFit
                          ? `It clears all ${results.length} openings on the route.`
                          : `Blocked at "${results[failingIdx].name}", ${fmt(
                              -(failingBest?.minGap ?? 0)
                            )} ${unit} too tight at best.`
                        : overallFit
                        ? mode === "inside"
                          ? `There's a valid way to place it inside ${spaceLabel}.`
                          : `There's a valid way to move it through ${spaceLabel}.`
                        : `Closest attempt is ${fmt(-active.minGap)} ${unit} too tight on its tightest side.`}
                    </p>
                  </div>
                </div>

                {isRoute && (
                  <div className="wif-picker">
                    <span className="wif-label">Route check · tap to inspect</span>
                    <ul className="wif-route">
                      {results.map((r, i) => {
                        const fit = r.options.some((o) => o.fits);
                        const best = fit ? r.options.find((o) => o.fits)! : r.options[0];
                        return (
                          <li key={`${r.name}-${i}`}>
                            <button
                              type="button"
                              className={`wif-route-btn ${i === selIdx ? "is-on" : ""}`}
                              aria-pressed={i === selIdx}
                              onClick={() => {
                                setSel(i);
                                setPick(0);
                              }}
                            >
                              <span className={`wif-dot ${fit ? "ok" : "bad"}`} aria-hidden="true" />
                              <span className="wif-route-name">{r.name}</span>
                              <span className={`wif-row-gap ${fit ? "ok" : "bad"}`}>
                                {fit
                                  ? `${fmt(best.minGap)} ${unit} spare`
                                  : `${fmt(-best.minGap)} ${unit} over`}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    {analysis.skipped.length > 0 && (
                      <p className="wif-fine">
                        Skipped (incomplete): {analysis.skipped.join(", ")}.
                      </p>
                    )}
                  </div>
                )}

                {overallFit && isTight && (
                  <div className="wif-note warn">
                    Tight fit: under 1 cm spare on the tightest side. Double-check your
                    measurements.
                  </div>
                )}

                {hasFit && fitting.length > 1 && (
                  <div className="wif-picker">
                    <span className="wif-label">
                      {fitting.length} ways that work{isRoute ? ` at ${current.name}` : ""}
                    </span>
                    <div className="wif-chips" role="radiogroup" aria-label="Valid orientations">
                      {fitting.map((o, i) => (
                        <button
                          key={o.id}
                          type="button"
                          role="radio"
                          aria-checked={active.id === o.id}
                          className={`wif-chip ${active.id === o.id ? "is-on" : ""}`}
                          onClick={() => setPick(i)}
                        >
                          {i === 0 ? "Best · " : ""}
                          {o.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="wif-method">
                  {isRoute && <em>{current.name}</em>}
                  <strong>{active.label}</strong>
                  <span>{active.detail}</span>
                </div>

                <ul className="wif-rows">{active.rows.map(renderRow)}</ul>

                <div className="wif-stats">
                  <div className="wif-stat">
                    <span>Tightest side</span>
                    <strong>
                      {active.minGap >= 0 ? fmt(active.minGap) : `-${fmt(-active.minGap)}`} {unit}
                    </strong>
                  </div>
                  {Number.isFinite(analysis.volumePct) && (
                    <div className="wif-stat">
                      <span>Space filled</span>
                      <strong>{fmt(Math.min(analysis.volumePct, 999))}%</strong>
                    </div>
                  )}
                  {mode === "inside" && analysis.count && analysis.count.total >= 1 && (
                    <div className="wif-stat">
                      <span>Max identical items</span>
                      <strong>{analysis.count.total}</strong>
                      <small>
                        {analysis.count.layout.join(" × ")} grid, with clearance between items
                      </small>
                    </div>
                  )}
                </div>

                {!overallFit && analysis.fitsWithoutClearance && (
                  <div className="wif-note info">
                    It would fit with zero clearance. If you can allow a snug fit, try setting
                    clearance to 0.
                  </div>
                )}
                {!overallFit && !upright && (
                  <div className="wif-note info">
                    Try removing legs, doors or handles, or check whether a different route or
                    opening is wider.
                  </div>
                )}
                {!overallFit && upright && (
                  <div className="wif-note info">
                    Turn off &quot;Keep it upright&quot; to see whether tipping or tilting would
                    work.
                  </div>
                )}
                {!overallFit && mode === "inside" && !angled && (
                  <div className="wif-note info">
                    Turn on &quot;Allow angled placement&quot; to test diagonal positions too.
                  </div>
                )}

                <div className="wif-diagrams">
                  {active.diagrams.map((d) => (
                    <Diagram key={d.title} spec={d} unit={unit} ok={hasFit} />
                  ))}
                </div>

                <button type="button" className="wif-copy" onClick={copySummary}>
                  {copied === "ok"
                    ? "Copied"
                    : copied === "error"
                    ? "Couldn't copy. Select the text instead."
                    : "Copy result summary"}
                </button>
              </>
            )}
          </section>

          <p className="wif-fine wif-disclaimer">
            This tool treats items as solid boxes.{" "}
            {mode === "through"
              ? "Tilting is checked around the travel direction only, so turns, stairs, door swings, door thickness and hinges aren't included. "
              : angled
              ? "It tests the six straight box orientations plus diagonal placement around one axis at a time. "
              : "It tests the six straight box orientations only, with no diagonal placement. "}
            Always measure the full route before you move anything.
          </p>
        </aside>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Styles                                                                    */
/* -------------------------------------------------------------------------- */

const css = `
.wif {
  --accent: #ff5a1f;
  --accent-deep: #e83d18;
  --ok: #16a34a;
  --bad: #dc2626;
  --warn: #d97706;
  --bg-card: #ffffff;
  --bg-soft: #f6f4f2;
  --bg-input: #ffffff;
  --line: #e8e3df;
  --text: #1c1917;
  --text-2: #6b625b;
  --shadow: 0 1px 2px rgba(28,25,23,.04), 0 12px 32px -14px rgba(28,25,23,.14);
  width: 100%;
  max-width: 1020px;
  margin: 0 auto;
  color: var(--text);
  font-family: inherit;
  display: grid;
  gap: 18px;
  box-sizing: border-box;
}
.wif *, .wif *::before, .wif *::after { box-sizing: border-box; }
@media (prefers-color-scheme: dark) {
  .wif {
    --bg-card: #1a1614; --bg-soft: #221d1a; --bg-input: #14110f;
    --line: #2f2824; --text: #f5efeb; --text-2: #a39a92;
    --shadow: 0 1px 2px rgba(0,0,0,.3), 0 18px 40px -16px rgba(0,0,0,.6);
  }
}
:is(.dark, [data-theme="dark"]) .wif {
  --bg-card: #1a1614; --bg-soft: #221d1a; --bg-input: #14110f;
  --line: #2f2824; --text: #f5efeb; --text-2: #a39a92;
  --shadow: 0 1px 2px rgba(0,0,0,.3), 0 18px 40px -16px rgba(0,0,0,.6);
}
.wif button { font-family: inherit; }
.wif button:focus-visible, .wif input:focus-visible {
  outline: 2px solid var(--accent); outline-offset: 2px;
}

/* Header */
.wif-header { text-align: center; padding: 8px 0 2px; }
.wif-pill {
  display: inline-flex; align-items: center; gap: 7px;
  padding: 6px 13px; border-radius: 999px; font-size: 13px; font-weight: 650;
  background: color-mix(in srgb, var(--accent) 12%, transparent); color: var(--accent);
}
.wif-title {
  font-size: clamp(34px, 7vw, 54px); line-height: 1.04; letter-spacing: -.045em;
  font-weight: 850; margin: 16px 0 10px;
}
.wif-lead { max-width: 540px; margin: 0 auto; color: var(--text-2); font-size: 16px; line-height: 1.6; }

/* Cards & text */
.wif-card {
  background: var(--bg-card); border: 1px solid var(--line);
  border-radius: 22px; padding: 22px; box-shadow: var(--shadow);
}
.wif-card-head { display: grid; gap: 3px; margin-bottom: 16px; }
.wif-h3 { font-size: 18px; margin: 0; font-weight: 780; letter-spacing: -.015em; }
.wif-muted { color: var(--text-2); font-size: 14px; line-height: 1.5; margin: 0; }
.wif-fine { color: var(--text-2); font-size: 12.5px; line-height: 1.6; margin: 10px 0 0; }
.wif-label { display: block; font-size: 13px; font-weight: 650; margin-bottom: 7px; }

/* Layout */
.wif-toolbar { display: flex; flex-wrap: wrap; gap: 16px 28px; align-items: flex-end; padding: 18px 22px; }
.wif-tool { min-width: 0; }
.wif-layout { display: grid; gap: 18px; grid-template-columns: 1fr; align-items: start; }
.wif-col { display: grid; gap: 18px; min-width: 0; }
@media (min-width: 900px) {
  .wif-layout { grid-template-columns: minmax(0, 1fr) minmax(0, 1.02fr); }
  .wif-sticky { position: sticky; top: 16px; }
}

/* Segmented */
.wif-seg {
  display: inline-flex; padding: 4px; gap: 2px; border-radius: 14px;
  background: var(--bg-soft); border: 1px solid var(--line); max-width: 100%; flex-wrap: wrap;
}
.wif-seg button {
  border: 0; background: transparent; color: var(--text-2); cursor: pointer;
  padding: 9px 14px; border-radius: 10px; font-size: 14px; font-weight: 650;
  transition: background .2s, color .2s, box-shadow .2s;
}
.wif-seg button:hover { color: var(--text); }
.wif-seg button.is-on {
  background: var(--bg-card); color: var(--accent);
  box-shadow: 0 1px 3px rgba(0,0,0,.12), 0 0 0 1px var(--line);
}

/* Inputs */
.wif-field { display: block; min-width: 0; }
.wif-input-wrap { position: relative; display: block; }
.wif-input {
  width: 100%; min-width: 0; min-height: 46px; padding: 11px 13px;
  font-size: 15px; font-family: inherit; color: var(--text);
  background: var(--bg-input); border: 1px solid var(--line); border-radius: 12px;
  transition: border-color .2s, box-shadow .2s;
}
.wif-input-wrap .wif-input { padding-right: 38px; }
.wif-input::placeholder { color: var(--text-2); opacity: .7; }
.wif-input:hover { border-color: color-mix(in srgb, var(--text-2) 45%, var(--line)); }
.wif-input:focus {
  outline: none; border-color: var(--accent);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent) 16%, transparent);
}
.wif-input.is-invalid { border-color: var(--bad); box-shadow: 0 0 0 4px color-mix(in srgb, var(--bad) 12%, transparent); }
.wif-unit {
  position: absolute; right: 12px; top: 50%; transform: translateY(-50%);
  font-size: 12px; color: var(--text-2); pointer-events: none;
}
.wif-dims { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-top: 16px; }
.wif-dims.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
@media (max-width: 440px) { .wif-dims .wif-input { padding-left: 10px; font-size: 14px; } }

.wif-chips { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 14px; }
.wif-chip {
  border: 1px solid var(--line); background: var(--bg-soft); color: var(--text);
  border-radius: 999px; padding: 7px 13px; font-size: 13px; font-weight: 600; cursor: pointer;
  transition: border-color .2s, background .2s, color .2s;
}
.wif-chip:hover { border-color: var(--accent); }
.wif-chip.is-on {
  border-color: var(--accent); color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, var(--bg-card));
}

/* Extra openings */
.wif-extras { list-style: none; margin: 0 0 12px; padding: 0; display: grid; gap: 12px; }
.wif-extra { padding: 12px; border-radius: 16px; background: var(--bg-soft); border: 1px solid var(--line); }
.wif-extra .wif-dims { margin-top: 10px; }
.wif-extra-top { display: flex; gap: 8px; align-items: center; }
.wif-remove {
  flex-shrink: 0; width: 40px; height: 40px; border-radius: 12px; cursor: pointer;
  border: 1px solid var(--line); background: var(--bg-card); color: var(--text-2); font-size: 14px;
}
.wif-remove:hover { color: var(--bad); border-color: var(--bad); }
.wif-add {
  width: 100%; min-height: 44px; border-radius: 13px; cursor: pointer;
  border: 1px dashed var(--line); background: transparent; color: var(--accent);
  font-size: 14px; font-weight: 700; transition: border-color .2s, background .2s;
}
.wif-add:hover:not(:disabled) { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 6%, transparent); }
.wif-add:disabled { opacity: .5; cursor: not-allowed; }

/* Options */
.wif-opt { display: grid; gap: 10px; margin: 14px 0 6px; }
.wif-switch-row {
  display: flex; justify-content: space-between; align-items: center; gap: 16px;
  margin-top: 14px; padding: 14px; border-radius: 14px; background: var(--bg-soft); border: 1px solid var(--line);
}
.wif-switch-row strong { font-size: 14.5px; }
.wif-switch {
  position: relative; flex-shrink: 0; width: 46px; height: 28px; border-radius: 999px;
  border: 0; cursor: pointer; background: color-mix(in srgb, var(--text-2) 35%, transparent);
  transition: background .2s;
}
.wif-switch span {
  position: absolute; top: 3px; left: 3px; width: 22px; height: 22px; border-radius: 50%;
  background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.3); transition: transform .2s;
}
.wif-switch.is-on { background: var(--accent); }
.wif-switch.is-on span { transform: translateX(18px); }

.wif-footer-actions { display: flex; justify-content: center; flex-wrap: wrap; gap: 6px; }
.wif-reset {
  border: 0; background: transparent; cursor: pointer;
  color: var(--text-2); font-size: 13px; padding: 8px 12px; border-radius: 8px;
}
.wif-reset:hover { color: var(--text); background: var(--bg-soft); }

/* Result */
.wif-result { transition: border-color .3s, background .3s; }
.wif-result.success { border-color: color-mix(in srgb, var(--ok) 45%, var(--line)); background: color-mix(in srgb, var(--ok) 4%, var(--bg-card)); }
.wif-result.failure { border-color: color-mix(in srgb, var(--bad) 45%, var(--line)); background: color-mix(in srgb, var(--bad) 4%, var(--bg-card)); }

.wif-idle { text-align: center; padding: 26px 8px; display: grid; justify-items: center; gap: 8px; }
.wif-ring { position: relative; width: 84px; height: 84px; margin-bottom: 6px; }
.wif-ring svg { width: 100%; height: 100%; transform: rotate(-90deg); }
.wif-ring-bg { fill: none; stroke: var(--line); stroke-width: 3; }
.wif-ring-fg { fill: none; stroke: var(--accent); stroke-width: 3; stroke-linecap: round; transition: stroke-dasharray .35s ease; }
.wif-ring span { position: absolute; inset: 0; display: grid; place-items: center; font-weight: 800; font-size: 17px; }

.wif-verdict { display: flex; gap: 14px; align-items: center; }
.wif-badge {
  flex-shrink: 0; display: grid; place-items: center; width: 52px; height: 52px; border-radius: 16px; color: #fff;
  animation: wif-pop .4s cubic-bezier(.2,1.2,.4,1);
}
.wif-badge.ok { background: var(--ok); box-shadow: 0 8px 20px -6px color-mix(in srgb, var(--ok) 70%, transparent); }
.wif-badge.bad { background: var(--bad); box-shadow: 0 8px 20px -6px color-mix(in srgb, var(--bad) 70%, transparent); }
.wif-verdict-title { margin: 0 0 3px; font-size: 22px; line-height: 1.2; letter-spacing: -.025em; font-weight: 820; overflow-wrap: anywhere; }

.wif-note { margin-top: 14px; padding: 11px 14px; border-radius: 12px; font-size: 13.5px; line-height: 1.5; }
.wif-note.warn { background: color-mix(in srgb, var(--warn) 12%, transparent); color: var(--warn); font-weight: 600; }
.wif-note.info { background: var(--bg-soft); color: var(--text-2); border: 1px solid var(--line); }

.wif-picker { margin-top: 16px; }
.wif-picker .wif-chips { margin-top: 0; }

.wif-route { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
.wif-route-btn {
  width: 100%; display: flex; align-items: center; gap: 10px; text-align: left; cursor: pointer;
  padding: 10px 12px; border-radius: 12px; border: 1px solid var(--line);
  background: var(--bg-soft); color: var(--text); font-size: 14px; font-weight: 650;
  transition: border-color .2s, background .2s;
}
.wif-route-btn:hover { border-color: var(--accent); }
.wif-route-btn.is-on { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 8%, var(--bg-card)); }
.wif-route-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wif-dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
.wif-dot.ok { background: var(--ok); } .wif-dot.bad { background: var(--bad); }

.wif-method {
  display: grid; gap: 2px; margin-top: 16px; padding: 12px 14px; border-radius: 14px;
  background: var(--bg-soft); border: 1px solid var(--line); font-size: 14px;
}
.wif-method em { font-style: normal; font-size: 12px; font-weight: 700; color: var(--accent); text-transform: uppercase; letter-spacing: .04em; }
.wif-method strong { font-size: 15px; }
.wif-method span { color: var(--text-2); line-height: 1.5; }

.wif-rows { list-style: none; margin: 16px 0 0; padding: 0; display: grid; gap: 14px; }
.wif-row-top { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; }
.wif-row-name { display: grid; min-width: 0; }
.wif-row-name strong { font-size: 14.5px; }
.wif-row-name span { font-size: 12.5px; color: var(--text-2); }
.wif-row-gap { font-size: 13.5px; font-weight: 750; white-space: nowrap; }
.wif-row-gap.ok { color: var(--ok); } .wif-row-gap.warn { color: var(--warn); } .wif-row-gap.bad { color: var(--bad); }
.wif-bar { height: 8px; border-radius: 999px; background: var(--bg-soft); border: 1px solid var(--line); overflow: hidden; margin: 8px 0 5px; }
.wif-bar-fill { height: 100%; border-radius: 999px; transition: width .4s cubic-bezier(.2,.8,.2,1); }
.wif-bar-fill.ok { background: var(--ok); } .wif-bar-fill.warn { background: var(--warn); } .wif-bar-fill.bad { background: var(--bad); }
.wif-row-sub { font-size: 12px; color: var(--text-2); }

.wif-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin-top: 18px; }
.wif-stat { padding: 12px 14px; border-radius: 14px; background: var(--bg-soft); border: 1px solid var(--line); display: grid; gap: 2px; }
.wif-stat span { font-size: 12.5px; color: var(--text-2); }
.wif-stat strong { font-size: 19px; letter-spacing: -.02em; }
.wif-stat small { font-size: 11.5px; color: var(--text-2); line-height: 1.4; }

.wif-diagrams { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 12px; margin-top: 18px; }
.wif-fig { margin: 0; padding: 10px; border-radius: 16px; background: var(--bg-soft); border: 1px solid var(--line); }
.wif-fig svg { width: 100%; height: auto; display: block; }
.wif-fig figcaption { margin-top: 4px; text-align: center; font-size: 11.5px; color: var(--text-2); line-height: 1.4; }
.wif-fig-title { fill: var(--text-2); font-size: 11px; font-weight: 650; }
.wif-d-box { fill: color-mix(in srgb, var(--text-2) 8%, transparent); stroke: var(--text-2); stroke-width: 1.5; stroke-dasharray: 5 4; }
.wif-d-item { stroke-width: 2; transition: all .3s; }
.wif-d-item.ok { fill: color-mix(in srgb, var(--ok) 28%, transparent); stroke: var(--ok); }
.wif-d-item.bad { fill: color-mix(in srgb, var(--bad) 22%, transparent); stroke: var(--bad); }

.wif-copy {
  width: 100%; margin-top: 18px; min-height: 46px; border-radius: 13px; cursor: pointer;
  border: 1px solid var(--line); background: var(--bg-soft); color: var(--text);
  font-size: 14px; font-weight: 700; transition: border-color .2s;
}
.wif-copy:hover { border-color: var(--accent); }
.wif-disclaimer { margin: 0 4px; text-align: center; }

@keyframes wif-pop { from { transform: scale(.6); opacity: 0; } to { transform: scale(1); opacity: 1; } }
@media (max-width: 560px) {
  .wif-card { padding: 16px; border-radius: 18px; }
  .wif-toolbar { padding: 14px 16px; }
  .wif-seg button { padding: 9px 11px; font-size: 13px; }
}
@media (prefers-reduced-motion: reduce) {
  .wif *, .wif *::before, .wif *::after {
    animation-duration: .001ms !important; transition-duration: .001ms !important;
  }
}
`;