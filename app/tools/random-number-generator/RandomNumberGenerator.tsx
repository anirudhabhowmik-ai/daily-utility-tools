"use client";

import { useEffect, useRef, useState } from "react";
import ToolShell from "../ToolShell";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

type Mode = "numbers" | "dice" | "coin" | "lists" | "lottery" | "more";
type Sort = "none" | "asc" | "desc";
type Sep = "comma" | "newline" | "space" | "tab";
type Source = "secure" | "seeded";
type DiceMode = "normal" | "adv" | "dis";
type ListAction = "pick" | "shuffle" | "teams";
type OtherKind = "uuid" | "color" | "letters" | "date";
type LetterCase = "upper" | "lower" | "mixed";

type Rng = { below: (n: bigint) => bigint; float: () => number; secure: boolean };
type Chip = { text: string; dim?: boolean; accent?: boolean; color?: string };
type Group = { name: string; members: Chip[] };

type Output = {
  id: string;
  kind: string;
  title: string;
  source: Source;
  big?: string;
  bigLabel?: string;
  values?: string[];
  chips?: Chip[];
  groups?: Group[];
  fixedText?: string;
  stats?: { label: string; value: string }[];
  note?: string;
  picked?: string[];
  coin?: "Heads" | "Tails";
  meta: Record<string, unknown>;
};

type Result = { ok: true; out: Omit<Output, "id" | "source"> } | { ok: false; error: string };
type HistoryItem = { id: string; ts: number; label: string; preview: string; text: string };

/* ------------------------------------------------------------------ */
/* Settings                                                            */
/* ------------------------------------------------------------------ */

const STORAGE_KEY = "toolsab-rng-v2";
const SEP_CHAR: Record<Sep, string> = { comma: ", ", newline: "\n", space: " ", tab: "\t" };

const DEFAULT_CFG = {
  mode: "numbers" as Mode,
  /* numbers */
  min: "1",
  max: "100",
  count: "1",
  decimals: "0",
  unique: false,
  excluded: "",
  sort: "none" as Sort,
  /* shared */
  sep: "comma" as Sep,
  thousands: false,
  animate: true,
  source: "secure" as Source,
  seed: "toolsab",
  /* dice */
  diceCount: "2",
  diceSides: "6",
  customSides: "6",
  modifier: "0",
  diceMode: "normal" as DiceMode,
  dropLowest: "0",
  notation: "2d6",
  /* coin */
  flips: "1",
  /* lists */
  listText: "Alice\nBob\nCharlie\nDiana\nEvan",
  pickCount: "1",
  listUnique: true,
  listWeighted: false,
  listAction: "pick" as ListAction,
  teams: "2",
  /* lottery */
  lotPreset: "powerball",
  lotK: "5",
  lotN: "69",
  lotB: "1",
  lotM: "26",
  tickets: "3",
  /* more */
  otherKind: "uuid" as OtherKind,
  otherCount: "5",
  letterCase: "upper" as LetterCase,
  letterRepeat: true,
  dateFrom: "2026-01-01",
  dateTo: "2026-12-31",
};
type Cfg = typeof DEFAULT_CFG;

const ENUMS: Partial<Record<keyof Cfg, readonly string[]>> = {
  mode: ["numbers", "dice", "coin", "lists", "lottery", "more"],
  sort: ["none", "asc", "desc"],
  sep: ["comma", "newline", "space", "tab"],
  source: ["secure", "seeded"],
  diceMode: ["normal", "adv", "dis"],
  diceSides: ["4", "6", "8", "10", "12", "20", "100", "custom"],
  listAction: ["pick", "shuffle", "teams"],
  otherKind: ["uuid", "color", "letters", "date"],
  letterCase: ["upper", "lower", "mixed"],
  lotPreset: ["powerball", "mega", "euro", "649", "645", "custom"],
};

function sanitize(raw: unknown): Cfg {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...DEFAULT_CFG };
  for (const key of Object.keys(DEFAULT_CFG)) {
    const def = (DEFAULT_CFG as Record<string, unknown>)[key];
    const v = r[key];
    if (typeof v !== typeof def) continue;
    if (typeof v === "string") {
      const en = ENUMS[key as keyof Cfg];
      if (en && !en.includes(v)) continue;
      out[key] = v.slice(0, 20000);
    } else {
      out[key] = v;
    }
  }
  return out as unknown as Cfg;
}

const LOTTERY = [
  { id: "powerball", label: "Powerball", k: 5, n: 69, b: 1, m: 26 },
  { id: "mega", label: "Mega Millions", k: 5, n: 70, b: 1, m: 24 },
  { id: "euro", label: "EuroMillions", k: 5, n: 50, b: 2, m: 12 },
  { id: "649", label: "Lotto 6/49", k: 6, n: 49, b: 0, m: 0 },
  { id: "645", label: "Lotto 6/45", k: 6, n: 45, b: 0, m: 0 },
];

const DICE_SIDES = ["4", "6", "8", "10", "12", "20", "100"];

/* ------------------------------------------------------------------ */
/* Random sources                                                      */
/* ------------------------------------------------------------------ */

// BigInt() calls instead of 1n literals, so this compiles with targets below ES2020.
const BN = (n: number): bigint => BigInt(n);

function belowFrom(next32: () => number, n: bigint): bigint {
  if (n <= BN(1)) return BN(0);
  const limit = BN(1) << BN(64);
  const cutoff = limit - (limit % n);
  for (;;) {
    const v = (BigInt(next32()) << BN(32)) | BigInt(next32());
    if (v < cutoff) return v % n;
  }
}

const secureRng: Rng = {
  secure: true,
  below(n) {
    const buf = new Uint32Array(1);
    return belowFrom(() => {
      crypto.getRandomValues(buf);
      return buf[0];
    }, n);
  },
  float() {
    const v = new Uint32Array(2);
    crypto.getRandomValues(v);
    return ((v[0] >>> 5) * 67108864 + (v[1] >>> 6)) / 9007199254740992;
  },
};

function xmur3(str: string) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return h >>> 0;
  };
}

function makeSeeded(seed: string): Rng {
  const seedFn = xmur3(seed);
  let a = seedFn();
  let b = seedFn();
  let c = seedFn();
  let d = seedFn();
  const next32 = () => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return t >>> 0;
  };
  for (let i = 0; i < 16; i++) next32();
  return {
    secure: false,
    below: (n) => belowFrom(next32, n),
    float: () => ((next32() >>> 5) * 67108864 + (next32() >>> 6)) / 9007199254740992,
  };
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

const uid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));
const fail = (error: string): Result => ({ ok: false, error });
const good = (out: Omit<Output, "id" | "source">): Result => ({ ok: true, out });
const isNum = (s: string) => s.trim() !== "" && Number.isFinite(Number(s));
const isInt = (s: string) => s.trim() !== "" && Number.isInteger(Number(s));
const plural = (n: number, word: string) => `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

function fmtNum(x: number, digits: number) {
  return x.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function randInt(rng: Rng, min: number, max: number) {
  return Number(BigInt(min) + rng.below(BigInt(max) - BigInt(min) + BN(1)));
}

function pickDistinct(rng: Rng, n: number, k: number): number[] {
  // Sparse Fisher-Yates: k distinct indexes from [0, n) without building the whole range.
  const map = new Map<number, number>();
  const res: number[] = [];
  for (let i = 0; i < k; i++) {
    const j = i + Number(rng.below(BigInt(n - i)));
    const vi = map.get(i) ?? i;
    const vj = map.get(j) ?? j;
    map.set(j, vi);
    res.push(vj);
  }
  return res;
}

function shuffleArray<T>(rng: Rng, arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Number(rng.below(BigInt(i + 1)));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function comb(n: number, k: number): bigint {
  if (k < 0 || k > n) return BN(0);
  let r = BN(1);
  for (let i = 1; i <= k; i++) r = (r * BigInt(n - k + i)) / BigInt(i);
  return r;
}

function getText(o: Output, sep: Sep) {
  if (o.fixedText) return o.fixedText;
  return (o.values ?? []).join(SEP_CHAR[sep]);
}

function csvCell(s: string) {
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function getCsv(o: Output) {
  if (o.groups) {
    const rows = ["group,item"];
    o.groups.forEach((g) => g.members.forEach((m) => rows.push(`${csvCell(g.name)},${csvCell(m.text)}`)));
    return rows.join("\n");
  }
  if (o.values) return ["index,value", ...o.values.map((v, i) => `${i + 1},${csvCell(v)}`)].join("\n");
  return `value\n${csvCell(o.fixedText ?? "")}`;
}

function getJson(o: Output) {
  return JSON.stringify(
    {
      tool: "ToolsAB Random Number Generator",
      generatedAt: new Date().toISOString(),
      type: o.kind,
      randomSource: o.source === "secure" ? "Web Crypto API" : "Seeded generator (reproducible)",
      ...o.meta,
      values: o.values,
      groups: o.groups?.map((g) => ({ name: g.name, items: g.members.map((m) => m.text) })),
      summary: o.fixedText,
    },
    null,
    2,
  );
}

/* ------------------------------------------------------------------ */
/* Generators                                                          */
/* ------------------------------------------------------------------ */

function genNumbers(c: Cfg, rng: Rng): Result {
  if (!isNum(c.min) || !isNum(c.max)) return fail("Enter a valid minimum and maximum.");
  const p = c.decimals.trim() === "" ? 0 : Number(c.decimals);
  if (!Number.isInteger(p) || p < 0 || p > 8) return fail("Decimal places must be a whole number from 0 to 8.");
  const amount = Number(c.count);
  if (!isInt(c.count) || amount < 1 || amount > 10000) return fail("Enter a quantity between 1 and 10,000.");

  const scale = Math.pow(10, p);
  const sc = (x: number) => Number((x * scale).toPrecision(12));
  const minV = Number(c.min);
  const maxV = Number(c.max);
  if (maxV < minV) return fail("The maximum must be greater than or equal to the minimum.");
  const lo = Math.ceil(sc(minV));
  const hi = Math.floor(sc(maxV));
  if (!Number.isSafeInteger(lo) || !Number.isSafeInteger(hi)) return fail("These numbers are too large. Use a smaller range or fewer decimals.");
  if (hi < lo) return fail("No value fits between the minimum and maximum at this precision. Add decimal places.");

  const range = BigInt(hi) - BigInt(lo) + BN(1);
  const ex = new Set<number>();
  if (c.excluded.trim()) {
    for (const token of c.excluded.split(/[,\s;]+/).filter(Boolean)) {
      if (!Number.isFinite(Number(token))) return fail(`"${token}" is not a valid number to exclude.`);
      const s = sc(Number(token));
      if (Number.isInteger(s) && s >= lo && s <= hi) ex.add(s);
    }
  }
  const exSorted = Array.from(ex).sort((a, b) => a - b);
  const available = range - BigInt(exSorted.length);
  if (available <= BN(0)) return fail("Every value in this range is excluded.");
  if (c.unique && BigInt(amount) > available) return fail(`Only ${available.toLocaleString("en-US")} unique value${available === BN(1) ? " is" : "s are"} available in this range.`);

  const availN = Number(available);
  const nth = (i: number) => {
    let v = lo + i;
    for (const e of exSorted) {
      if (e <= v) v++;
      else break;
    }
    return v;
  };

  let ints: number[];
  if (c.unique) ints = pickDistinct(rng, availN, amount).map(nth);
  else {
    ints = [];
    for (let i = 0; i < amount; i++) ints.push(nth(Number(rng.below(available))));
  }
  if (c.sort === "asc") ints.sort((a, b) => a - b);
  if (c.sort === "desc") ints.sort((a, b) => b - a);

  const raw = ints.map((v) => (v / scale).toFixed(p));
  const shown = c.thousands ? ints.map((v) => fmtNum(v / scale, p)) : raw;
  const out: Omit<Output, "id" | "source"> = {
    kind: "numbers",
    title: `${plural(amount, p ? "random decimal" : "random integer")}`,
    values: raw,
    meta: { min: minV, max: maxV, count: amount, decimals: p, unique: c.unique, excluded: exSorted.map((v) => v / scale) },
  };
  if (amount === 1) {
    out.big = shown[0];
    out.bigLabel = `Between ${c.min} and ${c.max}`;
  } else {
    out.chips = shown.map((t) => ({ text: t }));
    const sorted = [...ints].sort((a, b) => a - b);
    const sum = ints.reduce((s, v) => s + v, 0);
    const mid = sorted.length >> 1;
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    const d = Math.min(8, p + 2);
    out.stats = [
      { label: "Sum", value: fmtNum(sum / scale, p) },
      { label: "Average", value: fmtNum(sum / ints.length / scale, d) },
      { label: "Median", value: fmtNum(median / scale, Math.min(8, p + 1)) },
      { label: "Lowest", value: fmtNum(sorted[0] / scale, p) },
      { label: "Highest", value: fmtNum(sorted[sorted.length - 1] / scale, p) },
      { label: "Distinct", value: new Set(ints).size.toLocaleString("en-US") },
    ];
  }
  if (ex.size) out.note = `${plural(ex.size, "excluded value")} skipped.`;
  return good(out);
}

function genDice(c: Cfg, rng: Rng): Result {
  const count = Number(c.diceCount);
  const sides = Number(c.diceSides === "custom" ? c.customSides : c.diceSides);
  const mod = c.modifier.trim() === "" ? 0 : Number(c.modifier);
  const drop = c.dropLowest.trim() === "" ? 0 : Number(c.dropLowest);
  if (!Number.isInteger(count) || count < 1 || count > 100) return fail("Roll between 1 and 100 dice.");
  if (!Number.isInteger(sides) || sides < 2 || sides > 1000) return fail("Dice need between 2 and 1,000 sides.");
  if (!Number.isInteger(mod) || Math.abs(mod) > 10000) return fail("The modifier must be a whole number between -10,000 and 10,000.");
  if (!Number.isInteger(drop) || drop < 0 || drop >= count) return fail("Drop lowest must be a whole number smaller than the number of dice.");

  const rolls: number[] = [];
  const others: number[] = [];
  for (let i = 0; i < count; i++) {
    const a = randInt(rng, 1, sides);
    if (c.diceMode === "normal") {
      rolls.push(a);
    } else {
      const b = randInt(rng, 1, sides);
      rolls.push(c.diceMode === "adv" ? Math.max(a, b) : Math.min(a, b));
      others.push(c.diceMode === "adv" ? Math.min(a, b) : Math.max(a, b));
    }
  }
  const order = rolls.map((v, i) => ({ v, i })).sort((x, y) => x.v - y.v || x.i - y.i);
  const dropped = new Set(order.slice(0, drop).map((x) => x.i));
  const kept = rolls.filter((_, i) => !dropped.has(i));
  const sum = kept.reduce((s, v) => s + v, 0);
  const total = sum + mod;
  const label = `${count}d${sides}${mod ? (mod > 0 ? `+${mod}` : String(mod)) : ""}${c.diceMode === "adv" ? " (advantage)" : c.diceMode === "dis" ? " (disadvantage)" : ""}${drop ? ` drop lowest ${drop}` : ""}`;

  const stats = [
    { label: "Dice total", value: sum.toLocaleString("en-US") },
    ...(mod ? [{ label: "Modifier", value: mod > 0 ? `+${mod}` : String(mod) }] : []),
    { label: "Highest", value: String(Math.max(...rolls)) },
    { label: "Lowest", value: String(Math.min(...rolls)) },
    ...(count > 1 ? [{ label: "Average", value: (rolls.reduce((s, v) => s + v, 0) / count).toFixed(2) }] : []),
  ];
  return good({
    kind: "dice",
    title: `Rolled ${label}`,
    big: total.toLocaleString("en-US"),
    bigLabel: "Total",
    values: rolls.map(String),
    chips: rolls.map((v, i) => ({ text: String(v), dim: dropped.has(i), accent: v === sides && !dropped.has(i) })),
    stats,
    note: others.length ? `Discarded rolls: ${others.join(", ")}` : undefined,
    fixedText: `${label}: [${rolls.map((v, i) => (dropped.has(i) ? `(${v})` : String(v))).join(", ")}]${mod ? ` ${mod > 0 ? "+" : "-"} ${Math.abs(mod)}` : ""} = ${total}`,
    meta: { notation: label, sides, count, modifier: mod, rolls, dropped: Array.from(dropped).map((i) => rolls[i]), total },
  });
}

function genDndStats(rng: Rng): Result {
  const groups: Group[] = [];
  const totals: number[] = [];
  const lines: string[] = [];
  for (let s = 0; s < 6; s++) {
    const r = [0, 0, 0, 0].map(() => randInt(rng, 1, 6));
    const lowest = r.indexOf(Math.min(...r));
    const total = r.reduce((a, b) => a + b, 0) - r[lowest];
    totals.push(total);
    groups.push({ name: `Score ${s + 1}`, members: [...r.map((v, i) => ({ text: String(v), dim: i === lowest })), { text: `= ${total}`, accent: true }] });
    lines.push(`Score ${s + 1}: ${r.map((v, i) => (i === lowest ? `(${v})` : v)).join(", ")} = ${total}`);
  }
  return good({
    kind: "dice-stats",
    title: "Ability scores (4d6, drop lowest)",
    groups,
    values: totals.map(String),
    fixedText: lines.join("\n"),
    stats: [
      { label: "Total", value: String(totals.reduce((a, b) => a + b, 0)) },
      { label: "Best", value: String(Math.max(...totals)) },
      { label: "Worst", value: String(Math.min(...totals)) },
    ],
    meta: { method: "4d6 drop lowest, six times", scores: totals },
  });
}

function genCoin(c: Cfg, rng: Rng): Result {
  const flips = Number(c.flips);
  if (!isInt(c.flips) || flips < 1 || flips > 1000) return fail("Flip between 1 and 1,000 coins.");
  const res: ("Heads" | "Tails")[] = [];
  for (let i = 0; i < flips; i++) res.push(rng.below(BN(2)) === BN(0) ? "Heads" : "Tails");
  const heads = res.filter((r) => r === "Heads").length;
  let best = 0;
  let run = 0;
  res.forEach((r, i) => {
    run = i > 0 && r === res[i - 1] ? run + 1 : 1;
    best = Math.max(best, run);
  });
  const out: Omit<Output, "id" | "source"> = {
    kind: "coin",
    title: flips === 1 ? "Coin flip" : `${flips.toLocaleString("en-US")} coin flips`,
    values: res,
    meta: { flips, heads, tails: flips - heads },
  };
  if (flips === 1) {
    out.big = res[0];
    out.coin = res[0];
  } else {
    out.chips = res.map((r) => ({ text: r === "Heads" ? "H" : "T", accent: r === "Heads" }));
    out.stats = [
      { label: "Heads", value: `${heads} (${((heads / flips) * 100).toFixed(1)}%)` },
      { label: "Tails", value: `${flips - heads} (${(((flips - heads) / flips) * 100).toFixed(1)}%)` },
      { label: "Longest streak", value: String(best) },
    ];
  }
  return good(out);
}

function parseList(text: string, weighted: boolean) {
  const rawItems = (text.includes("\n") ? text.split(/\r?\n/) : text.split(",")).map((t) => t.trim()).filter(Boolean);
  return rawItems.map((line) => {
    if (!weighted) return { name: line, weight: 1, raw: line };
    const m = line.match(/^(.*?)\s*[:：]\s*(\d+(?:\.\d+)?)$/);
    return m && m[1] ? { name: m[1].trim(), weight: Number(m[2]), raw: line } : { name: line, weight: 1, raw: line };
  });
}

function genList(c: Cfg, rng: Rng): Result {
  const items = parseList(c.listText, c.listWeighted);
  if (!items.length) return fail("Add at least one item to your list (one per line, or separated by commas).");
  const usable = items.filter((i) => i.weight > 0);
  if (!usable.length) return fail("Every item has a weight of 0.");

  if (c.listAction === "shuffle") {
    const sh = shuffleArray(rng, items);
    return good({
      kind: "shuffle",
      title: `Shuffled ${plural(items.length, "item")}`,
      values: sh.map((i) => i.name),
      chips: sh.map((i, n) => ({ text: `${n + 1}. ${i.name}` })),
      fixedText: sh.map((i, n) => `${n + 1}. ${i.name}`).join("\n"),
      meta: { items: items.length },
    });
  }

  if (c.listAction === "teams") {
    const t = Number(c.teams);
    if (!isInt(c.teams) || t < 2 || t > 50) return fail("Choose between 2 and 50 teams.");
    if (t > items.length) return fail("You need at least as many items as teams.");
    const sh = shuffleArray(rng, items);
    const groups: Group[] = Array.from({ length: t }, (_, i) => ({ name: `Team ${i + 1}`, members: [] }));
    sh.forEach((it, i) => groups[i % t].members.push({ text: it.name }));
    return good({
      kind: "teams",
      title: `${t} random teams`,
      groups,
      fixedText: groups.map((g) => `${g.name}: ${g.members.map((m) => m.text).join(", ")}`).join("\n"),
      meta: { teams: t, items: items.length },
    });
  }

  const n = Number(c.pickCount);
  const maxPick = c.listUnique ? usable.length : 1000;
  if (!isInt(c.pickCount) || n < 1 || n > maxPick) return fail(c.listUnique ? `Pick between 1 and ${usable.length} (every pick must be different).` : "Pick between 1 and 1,000 items.");

  const picked: string[] = [];
  const pickedRaw: string[] = [];
  const weights = usable.map((i) => i.weight);
  const pickWeighted = (pool: number[]) => {
    const total = pool.reduce((s, i) => s + weights[i], 0);
    let r = rng.float() * total;
    for (let k = 0; k < pool.length; k++) {
      r -= weights[pool[k]];
      if (r < 0) return k;
    }
    return pool.length - 1;
  };

  if (c.listUnique) {
    if (c.listWeighted) {
      const pool = usable.map((_, i) => i);
      for (let i = 0; i < n; i++) {
        const k = pickWeighted(pool);
        const [idx] = pool.splice(k, 1);
        picked.push(usable[idx].name);
        pickedRaw.push(usable[idx].raw);
      }
    } else {
      pickDistinct(rng, usable.length, n).forEach((idx) => {
        picked.push(usable[idx].name);
        pickedRaw.push(usable[idx].raw);
      });
    }
  } else {
    const pool = usable.map((_, i) => i);
    for (let i = 0; i < n; i++) {
      const idx = c.listWeighted ? pool[pickWeighted(pool)] : Number(rng.below(BigInt(usable.length)));
      picked.push(usable[idx].name);
      pickedRaw.push(usable[idx].raw);
    }
  }

  const out: Omit<Output, "id" | "source"> = {
    kind: "pick",
    title: n === 1 ? "Randomly picked" : `${n} random picks`,
    values: picked,
    picked: pickedRaw,
    meta: { listSize: items.length, weighted: c.listWeighted, unique: c.listUnique },
  };
  if (n === 1) out.big = picked[0];
  else out.chips = picked.map((t, i) => ({ text: c.listUnique ? `${i + 1}. ${t}` : t }));
  if (usable.length < items.length) out.note = `${items.length - usable.length} item(s) with weight 0 were ignored.`;
  return good(out);
}

function genLottery(c: Cfg, rng: Rng): Result {
  const k = Number(c.lotK);
  const n = Number(c.lotN);
  const b = c.lotB.trim() === "" ? 0 : Number(c.lotB);
  const m = c.lotM.trim() === "" ? 0 : Number(c.lotM);
  const tickets = Number(c.tickets);
  if (![k, n, b, m, tickets].every(Number.isInteger)) return fail("Use whole numbers for every lottery setting.");
  if (k < 1 || n < k || n > 1000) return fail("Main numbers: pick at least 1, and the pool must be at least as large as your pick (max 1,000).");
  if (b < 0 || (b > 0 && (m < b || m > 1000))) return fail("Bonus numbers: the bonus pool must be at least as large as the bonus pick.");
  if (tickets < 1 || tickets > 50) return fail("Generate between 1 and 50 tickets.");

  const groups: Group[] = [];
  const lines: string[] = [];
  const all: string[] = [];
  for (let t = 0; t < tickets; t++) {
    const main = pickDistinct(rng, n, k).map((i) => i + 1).sort((x, y) => x - y);
    const bonus = b ? pickDistinct(rng, m, b).map((i) => i + 1).sort((x, y) => x - y) : [];
    groups.push({ name: `Ticket ${t + 1}`, members: [...main.map((v) => ({ text: String(v) })), ...bonus.map((v) => ({ text: String(v), accent: true }))] });
    const line = `${main.join(" ")}${bonus.length ? ` + ${bonus.join(" ")}` : ""}`;
    lines.push(`Ticket ${t + 1}: ${line}`);
    all.push(line);
  }
  const odds = comb(n, k) * (b ? comb(m, b) : BN(1));
  return good({
    kind: "lottery",
    title: `${plural(tickets, "quick-pick ticket")}`,
    groups,
    values: all,
    fixedText: lines.join("\n"),
    stats: [{ label: "Jackpot odds per ticket", value: `1 in ${odds.toLocaleString("en-US")}` }],
    note: "Random picks are fun, but they don't change your odds. Always check your lottery's current rules and play responsibly.",
    meta: { main: `${k} of ${n}`, bonus: b ? `${b} of ${m}` : "none", tickets },
  });
}

function genMore(c: Cfg, rng: Rng): Result {
  const n = Number(c.otherCount);
  if (!isInt(c.otherCount) || n < 1 || n > 1000) return fail("Generate between 1 and 1,000 items.");
  const hex = (bytes: number[]) => bytes.map((b) => b.toString(16).padStart(2, "0"));

  if (c.otherKind === "uuid") {
    const list: string[] = [];
    for (let i = 0; i < n; i++) {
      const b = Array.from({ length: 16 }, () => randInt(rng, 0, 255));
      b[6] = (b[6] & 0x0f) | 0x40;
      b[8] = (b[8] & 0x3f) | 0x80;
      const h = hex(b);
      list.push(`${h.slice(0, 4).join("")}-${h.slice(4, 6).join("")}-${h.slice(6, 8).join("")}-${h.slice(8, 10).join("")}-${h.slice(10).join("")}`);
    }
    return good({ kind: "uuid", title: `${plural(n, "random UUID")} (v4)`, values: list, chips: list.map((t) => ({ text: t })), meta: { version: 4 } });
  }

  if (c.otherKind === "color") {
    const list: string[] = [];
    for (let i = 0; i < n; i++) list.push(`#${hex([randInt(rng, 0, 255), randInt(rng, 0, 255), randInt(rng, 0, 255)]).join("").toUpperCase()}`);
    return good({ kind: "color", title: `${plural(n, "random color")}`, values: list, chips: list.map((t) => ({ text: t, color: t })), meta: {} });
  }

  if (c.otherKind === "letters") {
    const upper = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    const pool = c.letterCase === "upper" ? upper : c.letterCase === "lower" ? upper.toLowerCase() : upper + upper.toLowerCase();
    if (!c.letterRepeat && n > pool.length) return fail(`Without repeats you can generate at most ${pool.length} letters.`);
    const list = c.letterRepeat ? Array.from({ length: n }, () => pool[randInt(rng, 0, pool.length - 1)]) : pickDistinct(rng, pool.length, n).map((i) => pool[i]);
    return good({ kind: "letters", title: `${plural(n, "random letter")}`, values: list, chips: list.map((t) => ({ text: t })), meta: { repeat: c.letterRepeat } });
  }

  const parse = (s: string) => {
    const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
  };
  const from = parse(c.dateFrom);
  const to = parse(c.dateTo);
  if (Number.isNaN(from) || Number.isNaN(to)) return fail("Choose a valid start and end date.");
  if (to < from) return fail("The end date must be on or after the start date.");
  const days = Math.round((to - from) / 86400000);
  const list = Array.from({ length: n }, () => new Date(from + randInt(rng, 0, days) * 86400000).toISOString().slice(0, 10));
  return good({ kind: "date", title: `${plural(n, "random date")}`, values: list, chips: list.map((t) => ({ text: t })), meta: { from: c.dateFrom, to: c.dateTo } });
}

function parseNotation(s: string) {
  const m = s.trim().replace(/\s+/g, "").match(/^(\d{1,3})?d(\d{1,4})([+-]\d{1,5})?$/i);
  if (!m) return null;
  return { count: Number(m[1] ?? 1), sides: Number(m[2]), mod: Number(m[3] ?? 0) };
}

/* ------------------------------------------------------------------ */
/* Small UI pieces                                                     */
/* ------------------------------------------------------------------ */

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="rg-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button type="button" key={o.id} aria-pressed={value === o.id} className={value === o.id ? "on" : ""} onClick={() => onChange(o.id)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Toggle({ checked, onChange, title, hint }: { checked: boolean; onChange: (v: boolean) => void; title: string; hint?: string }) {
  return (
    <label className="rg-toggle">
      <span>
        <strong>{title}</strong>
        {hint && <small>{hint}</small>}
      </span>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <i />
    </label>
  );
}

function Field({ label, hint, value, onChange, placeholder, mode = "decimal", type = "text", disabled }: { label: string; hint?: string; value: string; onChange: (v: string) => void; placeholder?: string; mode?: "decimal" | "numeric" | "text"; type?: string; disabled?: boolean }) {
  return (
    <label className="rg-field">
      <span>{label}</span>
      <input type={type} inputMode={mode} value={value} disabled={disabled} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} autoComplete="off" spellCheck={false} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

const MODES: { id: Mode; label: string; icon: string }[] = [
  { id: "numbers", label: "Numbers", icon: "🔢" },
  { id: "dice", label: "Dice", icon: "🎲" },
  { id: "coin", label: "Coin", icon: "🪙" },
  { id: "lists", label: "Lists", icon: "📋" },
  { id: "lottery", label: "Lottery", icon: "🎟️" },
  { id: "more", label: "More", icon: "✨" },
];

/* ------------------------------------------------------------------ */
/* Main component                                                      */
/* ------------------------------------------------------------------ */

export default function RandomNumberGenerator() {
  const [cfg, setCfg] = useState<Cfg>(DEFAULT_CFG);
  const [out, setOut] = useState<Output | null>(null);
  const [error, setError] = useState("");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [, setTick] = useState(0);
  const [toast, setToast] = useState("");
  const seededRef = useRef<{ seed: string; rng: Rng } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  const patch = (p: Partial<Cfg>) => setCfg((prev) => ({ ...prev, ...p }));

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { cfg?: unknown; history?: unknown };
        setCfg(sanitize(parsed.cfg));
        if (Array.isArray(parsed.history)) {
          setHistory(
            (parsed.history as HistoryItem[])
              .filter((h) => h && typeof h.id === "string" && typeof h.text === "string" && typeof h.ts === "number")
              .slice(0, 40),
          );
        }
      }
    } catch {
      /* ignore corrupt or unavailable storage */
    }
    setHydrated(true);
    return () => window.clearTimeout(toastTimer.current);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const t = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ cfg, history }));
      } catch {
        /* ignore quota errors */
      }
    }, 350);
    return () => window.clearTimeout(t);
  }, [cfg, history, hydrated]);

  useEffect(() => {
    if (!rolling) return;
    const iv = window.setInterval(() => setTick((t) => t + 1), 70);
    const to = window.setTimeout(() => setRolling(false), 650);
    return () => {
      window.clearInterval(iv);
      window.clearTimeout(to);
    };
  }, [rolling]);

  function say(msg: string) {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2400);
  }

  function getRng(): Rng | null {
    if (cfg.source === "seeded") {
      const seed = cfg.seed.trim() || "toolsab";
      if (!seededRef.current || seededRef.current.seed !== seed) seededRef.current = { seed, rng: makeSeeded(seed) };
      return seededRef.current.rng;
    }
    if (typeof crypto === "undefined" || !crypto.getRandomValues) return null;
    return secureRng;
  }

  function finish(res: Result) {
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setError("");
    const o: Output = { ...res.out, id: uid(), source: cfg.source };
    setOut(o);
    const text = getText(o, cfg.sep);
    setHistory((prev) => [{ id: o.id, ts: Date.now(), label: o.title, preview: text.replace(/\n/g, " · ").slice(0, 90), text: text.slice(0, 5000) }, ...prev].slice(0, 40));
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (cfg.animate && !reduce && (o.kind === "numbers" || o.kind === "dice") && (o.chips?.length ?? 0) <= 60) setRolling(true);
  }

  function generate() {
    const rng = getRng();
    if (!rng) {
      setError("Secure random number generation isn't supported by this browser. Switch to the seeded generator.");
      return;
    }
    switch (cfg.mode) {
      case "numbers":
        return finish(genNumbers(cfg, rng));
      case "dice":
        return finish(genDice(cfg, rng));
      case "coin":
        return finish(genCoin(cfg, rng));
      case "lists":
        return finish(genList(cfg, rng));
      case "lottery":
        return finish(genLottery(cfg, rng));
      default:
        return finish(genMore(cfg, rng));
    }
  }

  function rollAbilityScores() {
    const rng = getRng();
    if (rng) finish(genDndStats(rng));
  }

  function applyNotation() {
    const n = parseNotation(cfg.notation);
    if (!n || n.count < 1 || n.count > 100 || n.sides < 2 || n.sides > 1000) {
      setError('Use dice notation like "2d6", "d20" or "3d8+2".');
      return;
    }
    setError("");
    patch({ diceCount: String(n.count), diceSides: DICE_SIDES.includes(String(n.sides)) ? String(n.sides) : "custom", customSides: String(n.sides), modifier: String(n.mod), dropLowest: "0" });
  }

  function removePicked() {
    if (!out?.picked?.length) return;
    const lines = (cfg.listText.includes("\n") ? cfg.listText.split(/\r?\n/) : cfg.listText.split(",")).map((t) => t.trim()).filter(Boolean);
    for (const p of out.picked) {
      const i = lines.indexOf(p);
      if (i >= 0) lines.splice(i, 1);
    }
    patch({ listText: lines.join("\n") });
    say(`Removed ${out.picked.length} picked item(s) from the list.`);
  }

  function restartSeed() {
    seededRef.current = null;
    say("Seed restarted. The next result repeats the sequence from the start.");
  }

  function randomSeed() {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    seededRef.current = null;
    patch({ seed: Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("") });
  }

  async function copyText(text: string, msg = "Copied.") {
    try {
      await navigator.clipboard.writeText(text);
      say(msg);
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        say(ok ? msg : "Couldn't copy. Select the text and copy it manually.");
      } catch {
        say("Couldn't copy. Select the text and copy it manually.");
      }
    }
  }

  function download(content: string, name: string, type: string) {
    const url = URL.createObjectURL(new Blob([content], { type: `${type};charset=utf-8` }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
    say(`Saved ${name}.`);
  }

  function reset() {
    setCfg(DEFAULT_CFG);
    setOut(null);
    setError("");
    setHistory([]);
    seededRef.current = null;
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }

  const scramble = (t: string) => (rolling ? t.replace(/\d/g, () => String(Math.floor(Math.random() * 10))) : t);
  const maxChips = 1000;
  const mode = cfg.mode;
  const generateLabel = mode === "numbers" ? "Generate numbers" : mode === "dice" ? "Roll dice" : mode === "coin" ? "Flip coin" : mode === "lists" ? (cfg.listAction === "pick" ? "Pick randomly" : cfg.listAction === "shuffle" ? "Shuffle list" : "Make teams") : mode === "lottery" ? "Generate tickets" : "Generate";

  return (
    <ToolShell title="Random Number Generator" onReset={reset} wide>
      <div className="rg">
        <header className="rg-hero">
          <div>
            <h2>Random numbers, dice, coins, lists and more</h2>
            <p>Fair, unbiased randomness in your browser. Nothing is sent anywhere, and you can switch to a seeded generator when you need repeatable results.</p>
          </div>
          <div className="rg-badge">{cfg.source === "secure" ? "Cryptographically secure" : "Seeded and repeatable"}</div>
        </header>

        <nav className="rg-modes" aria-label="Generator type">
          {MODES.map((m) => (
            <button type="button" key={m.id} className={mode === m.id ? "on" : ""} aria-pressed={mode === m.id} onClick={() => { patch({ mode: m.id }); setError(""); }}>
              <span>{m.icon}</span>
              {m.label}
            </button>
          ))}
        </nav>

        <div className="rg-layout">
          {/* ---------------- controls ---------------- */}
          <section
            className="rg-card"
            onKeyDown={(e) => {
              const t = e.target as HTMLElement;
              if (e.key === "Enter" && t.tagName === "INPUT" && (t as HTMLInputElement).type !== "checkbox") {
                e.preventDefault();
                generate();
              }
            }}
          >
            {mode === "numbers" && (
              <div className="rg-body">
                <div className="rg-grid2">
                  <Field label="Minimum" value={cfg.min} onChange={(v) => patch({ min: v })} />
                  <Field label="Maximum" value={cfg.max} onChange={(v) => patch({ max: v })} />
                  <Field label="How many?" hint="1 to 10,000" mode="numeric" value={cfg.count} onChange={(v) => patch({ count: v })} />
                  <Field label="Decimal places" hint="0 for whole numbers, up to 8" mode="numeric" value={cfg.decimals} onChange={(v) => patch({ decimals: v })} />
                </div>
                <div className="rg-chiprow">
                  {[
                    ["1–10", "1", "10"],
                    ["1–100", "1", "100"],
                    ["1–1,000", "1", "1000"],
                    ["0–1 (decimal)", "0", "1"],
                    ["Percent", "0", "100"],
                  ].map(([label, mn, mx]) => (
                    <button type="button" key={label} onClick={() => patch({ min: mn, max: mx, decimals: label.includes("decimal") ? "4" : cfg.decimals })}>{label}</button>
                  ))}
                </div>
                <Toggle checked={cfg.unique} onChange={(v) => patch({ unique: v })} title="Unique numbers only" hint="Never repeat a number" />
                <Field label="Exclude numbers (optional)" hint="Separate with commas or spaces" mode="text" value={cfg.excluded} onChange={(v) => patch({ excluded: v })} placeholder="e.g. 7, 13, 42" />
                <div className="rg-label">Sort results</div>
                <Seg label="Sort" value={cfg.sort} onChange={(v) => patch({ sort: v })} options={[{ id: "none", label: "As generated" }, { id: "asc", label: "Low to high" }, { id: "desc", label: "High to low" }]} />
              </div>
            )}

            {mode === "dice" && (
              <div className="rg-body">
                <div className="rg-notation">
                  <Field label="Dice notation" hint="Examples: 2d6, d20, 3d8+2" mode="text" value={cfg.notation} onChange={(v) => patch({ notation: v })} />
                  <button type="button" className="rg-btn" onClick={applyNotation}>Apply</button>
                </div>
                <div className="rg-label">Type of die</div>
                <div className="rg-chiprow">
                  {DICE_SIDES.map((s) => (
                    <button type="button" key={s} className={cfg.diceSides === s ? "on" : ""} onClick={() => patch({ diceSides: s })}>d{s}</button>
                  ))}
                  <button type="button" className={cfg.diceSides === "custom" ? "on" : ""} onClick={() => patch({ diceSides: "custom" })}>Custom</button>
                </div>
                <div className="rg-grid2">
                  <Field label="Number of dice" mode="numeric" hint="1 to 100" value={cfg.diceCount} onChange={(v) => patch({ diceCount: v })} />
                  {cfg.diceSides === "custom" ? <Field label="Sides" mode="numeric" hint="2 to 1,000" value={cfg.customSides} onChange={(v) => patch({ customSides: v })} /> : <Field label="Modifier" mode="numeric" hint="Added to the total, e.g. +3" value={cfg.modifier} onChange={(v) => patch({ modifier: v })} />}
                  {cfg.diceSides === "custom" && <Field label="Modifier" mode="numeric" hint="Added to the total" value={cfg.modifier} onChange={(v) => patch({ modifier: v })} />}
                  <Field label="Drop lowest" mode="numeric" hint="Ignore the lowest rolls" value={cfg.dropLowest} onChange={(v) => patch({ dropLowest: v })} />
                </div>
                <div className="rg-label">Roll mode</div>
                <Seg label="Roll mode" value={cfg.diceMode} onChange={(v) => patch({ diceMode: v })} options={[{ id: "normal", label: "Normal" }, { id: "adv", label: "Advantage" }, { id: "dis", label: "Disadvantage" }]} />
                <button type="button" className="rg-btn wide" onClick={rollAbilityScores}>Roll 6 ability scores (4d6, drop lowest)</button>
              </div>
            )}

            {mode === "coin" && (
              <div className="rg-body">
                <Field label="Number of flips" hint="1 to 1,000" mode="numeric" value={cfg.flips} onChange={(v) => patch({ flips: v })} />
                <div className="rg-chiprow">
                  {["1", "5", "10", "100", "1000"].map((n) => (
                    <button type="button" key={n} className={cfg.flips === n ? "on" : ""} onClick={() => patch({ flips: n })}>{n === "1" ? "1 flip" : `${Number(n).toLocaleString("en-US")} flips`}</button>
                  ))}
                </div>
                <p className="rg-hint">With many flips you'll see the totals drift toward 50/50, but streaks are normal and expected.</p>
              </div>
            )}

            {mode === "lists" && (
              <div className="rg-body">
                <div className="rg-label first">What do you want to do?</div>
                <Seg label="List action" value={cfg.listAction} onChange={(v) => patch({ listAction: v })} options={[{ id: "pick", label: "Pick" }, { id: "shuffle", label: "Shuffle" }, { id: "teams", label: "Make teams" }]} />
                <label className="rg-field">
                  <span>Your list</span>
                  <textarea rows={7} value={cfg.listText} onChange={(e) => patch({ listText: e.target.value })} placeholder={"One item per line\nor separate with commas"} spellCheck={false} />
                  <small>{parseList(cfg.listText, cfg.listWeighted).length.toLocaleString("en-US")} item(s)</small>
                </label>
                {cfg.listAction === "pick" && (
                  <>
                    <Field label="How many to pick?" mode="numeric" value={cfg.pickCount} onChange={(v) => patch({ pickCount: v })} />
                    <Toggle checked={cfg.listUnique} onChange={(v) => patch({ listUnique: v })} title="No repeats" hint="Each item can win once" />
                    <Toggle checked={cfg.listWeighted} onChange={(v) => patch({ listWeighted: v })} title="Weighted picks" hint="Write items as Name:3 to make them 3 times as likely" />
                  </>
                )}
                {cfg.listAction === "teams" && <Field label="Number of teams" mode="numeric" hint="2 to 50" value={cfg.teams} onChange={(v) => patch({ teams: v })} />}
              </div>
            )}

            {mode === "lottery" && (
              <div className="rg-body">
                <div className="rg-label first">Lottery format</div>
                <div className="rg-chiprow">
                  {LOTTERY.map((l) => (
                    <button type="button" key={l.id} className={cfg.lotPreset === l.id ? "on" : ""} onClick={() => patch({ lotPreset: l.id, lotK: String(l.k), lotN: String(l.n), lotB: String(l.b), lotM: String(l.m) })}>{l.label}</button>
                  ))}
                  <button type="button" className={cfg.lotPreset === "custom" ? "on" : ""} onClick={() => patch({ lotPreset: "custom" })}>Custom</button>
                </div>
                <div className="rg-grid2">
                  <Field label="Main numbers to pick" mode="numeric" value={cfg.lotK} disabled={cfg.lotPreset !== "custom"} onChange={(v) => patch({ lotK: v })} />
                  <Field label="Main pool (1 to …)" mode="numeric" value={cfg.lotN} disabled={cfg.lotPreset !== "custom"} onChange={(v) => patch({ lotN: v })} />
                  <Field label="Bonus numbers to pick" mode="numeric" value={cfg.lotB} disabled={cfg.lotPreset !== "custom"} onChange={(v) => patch({ lotB: v })} />
                  <Field label="Bonus pool (1 to …)" mode="numeric" value={cfg.lotM} disabled={cfg.lotPreset !== "custom"} onChange={(v) => patch({ lotM: v })} />
                </div>
                <Field label="Tickets" hint="1 to 50" mode="numeric" value={cfg.tickets} onChange={(v) => patch({ tickets: v })} />
                <p className="rg-hint">Formats change over time. Check your lottery's current rules, or choose Custom to set your own.</p>
              </div>
            )}

            {mode === "more" && (
              <div className="rg-body">
                <div className="rg-label first">What to generate</div>
                <Seg label="Kind" value={cfg.otherKind} onChange={(v) => patch({ otherKind: v })} options={[{ id: "uuid", label: "UUID" }, { id: "color", label: "Colors" }, { id: "letters", label: "Letters" }, { id: "date", label: "Dates" }]} />
                <Field label="How many?" hint="1 to 1,000" mode="numeric" value={cfg.otherCount} onChange={(v) => patch({ otherCount: v })} />
                {cfg.otherKind === "letters" && (
                  <>
                    <div className="rg-label">Letter case</div>
                    <Seg label="Letter case" value={cfg.letterCase} onChange={(v) => patch({ letterCase: v })} options={[{ id: "upper", label: "A–Z" }, { id: "lower", label: "a–z" }, { id: "mixed", label: "Mixed" }]} />
                    <Toggle checked={cfg.letterRepeat} onChange={(v) => patch({ letterRepeat: v })} title="Allow repeated letters" />
                  </>
                )}
                {cfg.otherKind === "date" && (
                  <div className="rg-grid2">
                    <Field label="From" type="date" mode="text" value={cfg.dateFrom} onChange={(v) => patch({ dateFrom: v })} />
                    <Field label="To" type="date" mode="text" value={cfg.dateTo} onChange={(v) => patch({ dateTo: v })} />
                  </div>
                )}
              </div>
            )}

            <div className="rg-body rg-source">
              <div className="rg-label first">Random source</div>
              <Seg label="Random source" value={cfg.source} onChange={(v) => patch({ source: v })} options={[{ id: "secure", label: "Secure (recommended)" }, { id: "seeded", label: "Seeded" }]} />
              {cfg.source === "seeded" && (
                <>
                  <div className="rg-seed">
                    <Field label="Seed" mode="text" value={cfg.seed} onChange={(v) => { seededRef.current = null; patch({ seed: v }); }} />
                    <button type="button" className="rg-btn" onClick={randomSeed}>New seed</button>
                    <button type="button" className="rg-btn" onClick={restartSeed}>Restart</button>
                  </div>
                  <p className="rg-hint">The same seed gives the same sequence of results, which is handy for classrooms and testing. Don't use seeded mode for security or real-money draws.</p>
                </>
              )}
              <Toggle checked={cfg.animate} onChange={(v) => patch({ animate: v })} title="Rolling animation" hint="A quick reveal for numbers and dice" />
              {(mode === "numbers") && <Toggle checked={cfg.thousands} onChange={(v) => patch({ thousands: v })} title="Thousands separators" hint="Shows 1,000 instead of 1000 (copies stay plain)" />}
            </div>

            <div className="rg-gen">
              <button type="button" className="rg-primary" onClick={generate}>{generateLabel}</button>
              {error && <div className="rg-error" role="alert">{error}</div>}
              <p className="rg-hint center">Press Enter in any field to generate.</p>
            </div>
          </section>

          {/* ---------------- results ---------------- */}
          <section className="rg-results" aria-live="polite">
            {!out ? (
              <div className="rg-empty">
                <div>🎯</div>
                <h3>Your results appear here</h3>
                <p>Pick a generator, adjust the settings and press Generate. Results are saved in your history below.</p>
              </div>
            ) : (
              <div className="rg-card rg-out">
                <div className="rg-out-head">
                  <div>
                    <span className="rg-tag">{out.source === "secure" ? "Secure" : "Seeded"}</span>
                    <h3>{out.title}</h3>
                  </div>
                  <button type="button" className="rg-btn" onClick={generate}>Generate again ↻</button>
                </div>

                {out.coin && (
                  <div className="rg-coin-wrap">
                    <div key={out.id} className={`rg-coin ${out.coin === "Heads" ? "h" : "t"}`}>
                      <b>H</b>
                      <b>T</b>
                    </div>
                  </div>
                )}

                {out.big && (
                  <div className="rg-big">
                    <div className="rg-big-num">{out.kind === "numbers" || out.kind === "dice" ? scramble(out.big) : out.big}</div>
                    {out.bigLabel && <span>{out.bigLabel}</span>}
                  </div>
                )}

                {out.chips && (
                  <div className={`rg-chips ${out.kind}`}>
                    {out.chips.slice(0, maxChips).map((c, i) => (
                      <span key={i} className={`rg-chip ${c.dim ? "dim" : ""} ${c.accent ? "accent" : ""}`}>
                        {c.color && <i style={{ background: c.color }} />}
                        {out.kind === "numbers" || out.kind === "dice" ? scramble(c.text) : c.text}
                      </span>
                    ))}
                    {out.chips.length > maxChips && <span className="rg-chip more">+{(out.chips.length - maxChips).toLocaleString("en-US")} more (included in copy and downloads)</span>}
                  </div>
                )}

                {out.groups && (
                  <div className="rg-groups">
                    {out.groups.map((g) => (
                      <div className="rg-group" key={g.name}>
                        <strong>{g.name}</strong>
                        <div>
                          {g.members.map((m, i) => (
                            <span key={i} className={`rg-chip ${m.dim ? "dim" : ""} ${m.accent ? "accent" : ""}`}>{m.text}</span>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {out.stats && (
                  <dl className="rg-stats">
                    {out.stats.map((s) => (
                      <div key={s.label}>
                        <dt>{s.label}</dt>
                        <dd>{s.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}

                {out.note && <p className="rg-note">{out.note}</p>}

                <div className="rg-fmt">
                  <span>Copy as</span>
                  <Seg label="Copy format" value={cfg.sep} onChange={(v) => patch({ sep: v })} options={[{ id: "comma", label: "Comma" }, { id: "newline", label: "Lines" }, { id: "space", label: "Space" }, { id: "tab", label: "Tab" }]} />
                </div>

                <div className="rg-actions">
                  <button type="button" className="rg-primary small" onClick={() => copyText(getText(out, cfg.sep), "Results copied.")}>Copy</button>
                  <button type="button" className="rg-btn" onClick={() => download(getText(out, cfg.sep), "toolsab-random.txt", "text/plain")}>TXT</button>
                  <button type="button" className="rg-btn" onClick={() => download(getCsv(out), "toolsab-random.csv", "text/csv")}>CSV</button>
                  <button type="button" className="rg-btn" onClick={() => download(getJson(out), "toolsab-random.json", "application/json")}>JSON</button>
                  {out.picked && <button type="button" className="rg-btn" onClick={removePicked}>Remove picked from list</button>}
                </div>
              </div>
            )}

            {history.length > 0 && (
              <div className="rg-card rg-history">
                <div className="rg-out-head">
                  <h3>History</h3>
                  <button type="button" className="rg-link" onClick={() => setHistory([])}>Clear history</button>
                </div>
                <ul>
                  {history.slice(0, 12).map((h) => (
                    <li key={h.id}>
                      <div>
                        <strong>{h.label}</strong>
                        <span>{new Date(h.ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · {h.preview}</span>
                      </div>
                      <button type="button" className="rg-link" onClick={() => copyText(h.text)}>Copy</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>

        <div className="rg-about">
          <h3>How the randomness works</h3>
          <p>Secure mode uses your browser's Web Crypto generator, the same source used for encryption keys. Values are chosen with rejection sampling, so there is no modulo bias: every number in your range is equally likely.</p>
          <p>Seeded mode runs a fast deterministic generator, so the same seed repeats the same results. Your settings and history stay in this browser and are never uploaded.</p>
        </div>

        {toast && <div className="rg-toast" role="status">{toast}</div>}
      </div>

      <style jsx global>{`
        .rg{--ac:#ff5a1f;--ac-soft:rgba(255,90,31,.12);--bd:var(--border,rgba(128,128,128,.28));--mut:var(--muted-foreground,#777);--panel:var(--card,transparent);color:var(--foreground,#20242d);width:100%}
        .rg *{box-sizing:border-box}
        :where(.rg) button{font:inherit;color:inherit}
        .rg-modes button,.rg-chiprow button,.rg-btn{color:var(--foreground,#20242d)}
        .rg-modes button,.rg-chiprow button,.rg-btn,.rg-primary,.rg-link,.rg-seg button{font-family:inherit}
        .rg button:focus-visible,.rg input:focus-visible,.rg textarea:focus-visible,.rg select:focus-visible{outline:2px solid var(--ac);outline-offset:2px}
        .rg-hero{display:flex;justify-content:space-between;align-items:center;gap:16px;margin:6px 0 18px;padding:20px 24px;border:1px solid var(--bd);border-radius:18px;background:var(--panel)}
        .rg-hero h2{margin:0 0 6px;font-size:clamp(20px,3vw,26px);letter-spacing:-.7px}
        .rg-hero p{margin:0;color:var(--mut);font-size:13px;line-height:1.6;max-width:640px}
        .rg-badge{flex:none;border:1px solid rgba(22,163,74,.4);background:rgba(22,163,74,.1);color:#16a34a;border-radius:99px;padding:7px 13px;font-size:11px;font-weight:700}
        .rg-modes{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:18px}
        .rg-modes button{display:inline-flex;align-items:center;gap:7px;border:1px solid var(--bd);background:var(--panel);border-radius:12px;padding:10px 16px;font-size:13px;font-weight:700;cursor:pointer;transition:border-color .15s,background .15s}
        .rg-modes button:hover{border-color:var(--ac)}
        .rg-modes button.on{background:var(--ac);border-color:var(--ac);color:#fff}
        .rg-layout{display:grid;grid-template-columns:minmax(0,.95fr) minmax(0,1.05fr);gap:18px;align-items:start}
        .rg-card{border:1px solid var(--bd);border-radius:18px;background:var(--panel);min-width:0}
        .rg-body{padding:20px}
        .rg-body+.rg-body{border-top:1px solid var(--bd)}
        .rg-label{font-size:12px;font-weight:700;margin:16px 0 8px}
        .rg-label.first{margin-top:0}
        .rg-hint{font-size:11px;color:var(--mut);line-height:1.55;margin:10px 0 0}
        .rg-hint.center{text-align:center;margin-top:12px}
        .rg-grid2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
        .rg-field{display:grid;gap:6px;min-width:0;margin-top:14px}
        .rg-grid2 .rg-field{margin-top:0}
        .rg-body>.rg-field:first-child,.rg-notation .rg-field{margin-top:0}
        .rg-field>span{font-size:12px;font-weight:700}
        .rg-field input,.rg-field textarea{width:100%;border:1px solid var(--bd);border-radius:10px;background:transparent;color:inherit;font:inherit;font-size:14px;padding:11px 12px}
        .rg-field textarea{resize:vertical;line-height:1.55;font-size:13px}
        .rg-field input:focus,.rg-field textarea:focus{border-color:var(--ac)}
        .rg-field input:disabled{opacity:.55}
        .rg-field small{font-size:10.5px;color:var(--mut)}
        .rg-grid2+.rg-toggle,.rg-chiprow+.rg-toggle{margin-top:16px}
        .rg-chiprow{display:flex;gap:6px;flex-wrap:wrap;margin-top:12px}
        .rg-label+.rg-chiprow{margin-top:0}
        .rg-chiprow button{border:1px solid var(--bd);background:transparent;border-radius:99px;padding:6px 12px;font-size:12px;font-weight:650;cursor:pointer}
        .rg-chiprow button:hover{border-color:var(--ac)}
        .rg-chiprow button.on{border-color:var(--ac);background:var(--ac-soft);color:var(--ac)}
        .rg-toggle{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:13px 0;border-top:1px solid var(--bd);margin-top:14px;cursor:pointer;position:relative}
        .rg-toggle span{display:grid;gap:3px}
        .rg-toggle strong{font-size:12.5px}
        .rg-toggle small{font-size:11px;color:var(--mut);line-height:1.4}
        .rg-toggle input{position:absolute;opacity:0;pointer-events:none}
        .rg-toggle i{width:38px;height:22px;border-radius:99px;background:var(--bd);position:relative;flex:none;transition:background .15s}
        .rg-toggle i::after{content:"";position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;transition:transform .15s}
        .rg-toggle input:checked+i{background:var(--ac)}
        .rg-toggle input:checked+i::after{transform:translateX(16px)}
        .rg-toggle input:focus-visible+i{outline:2px solid var(--ac);outline-offset:2px}
        .rg-seg{display:flex;gap:3px;padding:3px;border:1px solid var(--bd);border-radius:11px;flex-wrap:wrap}
        .rg-seg button{flex:1;border:0;background:transparent;border-radius:8px;padding:8px 10px;font-size:12px;font-weight:650;cursor:pointer;color:var(--mut);white-space:nowrap}
        .rg-seg button.on{background:var(--ac-soft);color:var(--ac)}
        .rg-notation{display:flex;gap:10px;align-items:flex-end}
        .rg-notation .rg-field{flex:1}
        .rg-seed{display:flex;gap:8px;align-items:flex-end;margin-top:12px}
        .rg-seed .rg-field{flex:1;margin-top:0}
        .rg-btn{border:1px solid var(--bd);background:transparent;border-radius:10px;padding:9px 14px;font-size:12px;font-weight:700;cursor:pointer;transition:border-color .15s}
        .rg-btn:hover{border-color:var(--ac)}
        .rg-btn.wide{width:100%;margin-top:16px;padding:11px}
        .rg-gen{padding:0 20px 20px}
        .rg-primary{width:100%;border:0;background:var(--ac);color:#fff;border-radius:12px;padding:14px;font-size:14px;font-weight:750;cursor:pointer;transition:background .15s,transform .1s}
        .rg-primary:hover{background:#e94c15}
        .rg-primary:active{transform:scale(.99)}
        .rg-primary.small{width:auto;padding:9px 18px;font-size:12px;border-radius:10px}
        .rg-error{margin-top:12px;padding:11px 13px;border-radius:10px;background:rgba(220,38,38,.1);border:1px solid rgba(220,38,38,.3);color:#dc2626;font-size:12px;line-height:1.5}
        .rg-results{display:grid;gap:16px;min-width:0;position:sticky;top:14px}
        .rg-empty{border:1px dashed var(--bd);border-radius:18px;padding:44px 24px;text-align:center}
        .rg-empty>div{font-size:34px}
        .rg-empty h3{margin:10px 0 6px;font-size:16px}
        .rg-empty p{margin:0;color:var(--mut);font-size:13px;line-height:1.6}
        .rg-out{padding:20px}
        .rg-out-head{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px}
        .rg-out-head h3{margin:4px 0 0;font-size:16px}
        .rg-tag{font-size:10px;font-weight:800;letter-spacing:1px;color:var(--ac);text-transform:uppercase}
        .rg-big{text-align:center;padding:14px 0 18px}
        .rg-big-num{font-size:clamp(40px,8vw,68px);font-weight:800;letter-spacing:-2px;color:var(--ac);line-height:1.1;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
        .rg-big span{font-size:12px;color:var(--mut)}
        .rg-chips{display:flex;flex-wrap:wrap;gap:7px;max-height:340px;overflow:auto;padding:2px}
        .rg-chip{display:inline-flex;align-items:center;gap:6px;min-width:44px;justify-content:center;padding:8px 12px;border:1px solid var(--bd);border-radius:10px;font-size:14px;font-weight:700;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
        .rg-chip.accent{border-color:rgba(255,90,31,.5);background:var(--ac-soft);color:var(--ac)}
        .rg-chip.dim{opacity:.4;text-decoration:line-through}
        .rg-chip.more{font-size:11px;font-weight:600;color:var(--mut);border-style:dashed}
        .rg-chip i{width:16px;height:16px;border-radius:50%;border:1px solid rgba(128,128,128,.4);display:inline-block}
        .rg-chips.uuid .rg-chip{font-family:ui-monospace,Menlo,monospace;font-size:12px;width:100%;justify-content:flex-start}
        .rg-chips.coin .rg-chip{min-width:34px;padding:6px 9px;font-size:12px}
        .rg-groups{display:grid;gap:9px}
        .rg-group{border:1px solid var(--bd);border-radius:12px;padding:11px 12px}
        .rg-group strong{display:block;font-size:12px;margin-bottom:8px;color:var(--mut)}
        .rg-group>div{display:flex;flex-wrap:wrap;gap:6px}
        .rg-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:8px;margin:16px 0 0}
        .rg-stats>div{border:1px solid var(--bd);border-radius:10px;padding:9px 11px}
        .rg-stats dt{font-size:10px;color:var(--mut);margin-bottom:3px}
        .rg-stats dd{margin:0;font-size:13px;font-weight:750;overflow-wrap:anywhere}
        .rg-note{margin:12px 0 0;font-size:11.5px;color:var(--mut);line-height:1.55}
        .rg-fmt{display:flex;align-items:center;gap:10px;margin-top:16px;font-size:12px;font-weight:700;flex-wrap:wrap}
        .rg-actions{display:flex;gap:7px;flex-wrap:wrap;margin-top:12px}
        .rg-history{padding:18px 20px}
        .rg-history h3{margin:0;font-size:14px}
        .rg-history ul{list-style:none;margin:0;padding:0;display:grid}
        .rg-history li{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 0;border-top:1px solid var(--bd)}
        .rg-history li>div{min-width:0;display:grid;gap:3px}
        .rg-history strong{font-size:12px}
        .rg-history li span{font-size:11px;color:var(--mut);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
        .rg-link{border:0;background:none;color:var(--ac);font-size:12px;font-weight:700;cursor:pointer;padding:2px 0;flex:none}
        .rg-coin-wrap{display:grid;place-items:center;padding:10px 0 18px;perspective:700px}
        .rg-coin{width:112px;height:112px;position:relative;transform-style:preserve-3d;animation-duration:1.1s;animation-timing-function:cubic-bezier(.2,.7,.3,1);animation-fill-mode:forwards}
        .rg-coin.h{animation-name:rg-flip-h}
        .rg-coin.t{animation-name:rg-flip-t}
        .rg-coin b{position:absolute;inset:0;display:grid;place-items:center;border-radius:50%;font-size:44px;color:#fff;backface-visibility:hidden;border:5px solid rgba(255,255,255,.55);background:radial-gradient(circle at 35% 30%,#ffb35a,#ff5a1f 70%);box-shadow:0 8px 24px rgba(255,90,31,.35)}
        .rg-coin b:last-child{transform:rotateY(180deg);background:radial-gradient(circle at 35% 30%,#8b93a3,#475069 70%);box-shadow:0 8px 24px rgba(71,80,105,.35)}
        @keyframes rg-flip-h{from{transform:rotateY(0)}to{transform:rotateY(1080deg)}}
        @keyframes rg-flip-t{from{transform:rotateY(0)}to{transform:rotateY(1260deg)}}
        .rg-about{margin-top:20px;padding:16px 18px;border:1px solid var(--bd);border-radius:14px}
        .rg-about h3{margin:0 0 6px;font-size:13px}
        .rg-about p{margin:6px 0 0;font-size:12px;color:var(--mut);line-height:1.65}
        .rg-toast{position:fixed;z-index:3000;bottom:24px;left:50%;transform:translateX(-50%);max-width:calc(100vw - 32px);background:#1c1c1c;color:#fff;padding:12px 18px;border-radius:12px;font-size:12px;box-shadow:0 10px 30px rgba(0,0,0,.3)}
        @media(max-width:900px){.rg-layout{grid-template-columns:1fr}.rg-results{position:static}.rg-hero{flex-direction:column;align-items:flex-start}}
        @media(max-width:520px){.rg-body{padding:16px}.rg-gen{padding:0 16px 16px}.rg-grid2{grid-template-columns:1fr}.rg-out{padding:16px}.rg-modes button{flex:1 1 30%;justify-content:center;padding:10px 8px}}
        @media(prefers-reduced-motion:reduce){.rg-coin{animation-duration:.01s}.rg *{transition:none!important}}
      `}</style>
    </ToolShell>
  );
}