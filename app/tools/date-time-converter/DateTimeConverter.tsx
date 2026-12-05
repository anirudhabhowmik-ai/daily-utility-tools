"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import ToolShell from "../ToolShell";

/* -------------------------------------------------------------------------- */
/*  Types                                                                     */
/* -------------------------------------------------------------------------- */

type InputMode = "auto" | "iso" | "wall" | "unix-s" | "unix-ms" | "unix-us" | "unix-ns";
type Tab = "formats" | "zones" | "math" | "diff" | "custom" | "code";
type DateOrder = "dmy" | "mdy";
type Prefer = "earlier" | "later";
type Theme = "light" | "dark";
type Unit = "s" | "ms" | "us" | "ns";

type ParseOptions = { order: DateOrder; prefer: Prefer };
type ParseResult = { date: Date; detected: string; warnings: string[]; ambiguous: boolean };
type Parsed = ({ ok: true } & ParseResult) | { ok: false; error: string };

type Snap = {
  y: number; mo: number; d: number; h: number; mi: number; s: number; ms: number;
  dow: number; doy: number; isoWeek: number; isoWeekYear: number; quarter: number;
  daysInMonth: number; leap: boolean; offsetMin: number; dst: boolean;
};

type Row = { label: string; value: string };
type Group = { title: string; rows: Row[] };
type HistoryItem = { input: string; mode: InputMode; source: string };
type Duration = { years: number; months: number; weeks: number; days: number; hours: number; minutes: number; seconds: number };
type CopyFn = (key: string, text: string) => void;

/* -------------------------------------------------------------------------- */
/*  Constants                                                                 */
/* -------------------------------------------------------------------------- */

const COMMON_ZONES = [
  "UTC",
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Asia/Dhaka",
  "Asia/Karachi",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Moscow",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "America/Sao_Paulo",
  "Africa/Cairo",
  "Africa/Johannesburg",
  "Australia/Sydney",
  "Australia/Melbourne",
  "Pacific/Auckland",
];

const DEFAULT_COMPARE = ["UTC", "America/New_York", "Europe/London", "Asia/Kolkata", "Asia/Tokyo"];

const LOCALES: Array<[string, string]> = [
  ["en-US", "English (United States)"],
  ["en-GB", "English (United Kingdom)"],
  ["de-DE", "Deutsch"],
  ["fr-FR", "Français"],
  ["es-ES", "Español"],
  ["pt-BR", "Português (Brasil)"],
  ["ja-JP", "日本語"],
  ["zh-CN", "中文 (简体)"],
  ["hi-IN", "हिन्दी"],
  ["bn-IN", "বাংলা"],
  ["ar-EG", "العربية"],
];

const MODE_OPTIONS: Array<[InputMode, string]> = [
  ["auto", "Auto detect"],
  ["iso", "ISO 8601"],
  ["wall", "Date and time in source zone"],
  ["unix-s", "Unix seconds"],
  ["unix-ms", "Unix milliseconds"],
  ["unix-us", "Unix microseconds"],
  ["unix-ns", "Unix nanoseconds"],
];

const PATTERN_PRESETS: Array<[string, string]> = [
  ["ISO date", "YYYY-MM-DD"],
  ["SQL", "YYYY-MM-DD HH:mm:ss"],
  ["US", "MM/DD/YYYY hh:mm A"],
  ["European", "DD.MM.YYYY HH:mm"],
  ["Readable", "dddd, MMMM Do YYYY, h:mm a"],
  ["Log line", "YYYY-MM-DD[T]HH:mm:ss.SSSZ"],
  ["RFC 2822", "ddd, DD MMM YYYY HH:mm:ss ZZ"],
];

const TOKEN_HELP: Array<[string, string]> = [
  ["YYYY", "Year, 4 digits"],
  ["YY", "Year, 2 digits"],
  ["MMMM", "Month name"],
  ["MMM", "Month, short name"],
  ["MM", "Month, 2 digits"],
  ["M", "Month number"],
  ["DD", "Day of month, 2 digits"],
  ["D", "Day of month"],
  ["Do", "Day with ordinal"],
  ["DDD", "Day of year"],
  ["dddd", "Weekday name"],
  ["ddd", "Weekday, short name"],
  ["d", "Weekday number (0 is Sunday)"],
  ["HH", "Hour, 24-hour, 2 digits"],
  ["H", "Hour, 24-hour"],
  ["hh", "Hour, 12-hour, 2 digits"],
  ["h", "Hour, 12-hour"],
  ["mm", "Minutes, 2 digits"],
  ["m", "Minutes"],
  ["ss", "Seconds, 2 digits"],
  ["s", "Seconds"],
  ["SSS", "Milliseconds"],
  ["A", "AM or PM"],
  ["a", "am or pm"],
  ["Z", "UTC offset with colon"],
  ["ZZ", "UTC offset without colon"],
  ["z", "Time zone ID"],
  ["zzz", "Time zone full name"],
  ["Q", "Quarter"],
  ["W", "ISO week number"],
  ["X", "Unix seconds"],
  ["x", "Unix milliseconds"],
  ["[text]", "Literal text, not converted"],
];

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const STORAGE_KEY = "toolsab-datetime-converter-v3";
const OLD_STORAGE_KEY = "toolsab-datetime-converter-v2";
const DEFAULT_INPUT = "2026-12-05T14:30:00Z";
const DEFAULT_PATTERN = "YYYY-MM-DD HH:mm:ss";
const MAX_BATCH = 500;
const MAX_ZONES = 12;
const KEYWORDS = ["now", "today", "tomorrow", "yesterday"];
const ZERO_DURATION: Duration = { years: 0, months: 0, weeks: 0, days: 0, hours: 0, minutes: 0, seconds: 0 };

/** Older IANA names that some browsers still report. */
const ZONE_ALIASES: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Rangoon": "Asia/Yangon",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
};

/** Extra words that the time zone search understands. */
const ZONE_KEYWORDS: Record<string, string> = {
  UTC: "gmt zulu universal",
  "Asia/Kolkata": "india ist calcutta mumbai delhi bangalore chennai",
  "Asia/Dubai": "uae gulf abu dhabi",
  "Asia/Singapore": "sgt",
  "Asia/Tokyo": "japan jst",
  "Asia/Dhaka": "bangladesh",
  "Asia/Karachi": "pakistan",
  "Asia/Shanghai": "china beijing",
  "Europe/London": "uk england britain bst",
  "Europe/Paris": "france cet",
  "Europe/Berlin": "germany cet",
  "Europe/Moscow": "russia msk",
  "America/New_York": "usa eastern est edt",
  "America/Chicago": "usa central cst cdt",
  "America/Denver": "usa mountain mst mdt",
  "America/Los_Angeles": "usa pacific pst pdt california san francisco",
  "America/Sao_Paulo": "brazil",
  "Australia/Sydney": "aest aedt",
};

/** Abbreviations with one widely accepted meaning. Others, such as IST, are rejected as ambiguous. */
const ABBR_OFFSETS: Record<string, number> = {
  EST: -300, EDT: -240, CST: -360, CDT: -300, MST: -420, MDT: -360, PST: -480, PDT: -420,
  BST: 60, CET: 60, CEST: 120, EET: 120, EEST: 180, JST: 540, AEST: 600, AEDT: 660,
};

const ISO_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:(?:T|\s+)(\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;
const ISO_BASIC_RE = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(?:[.,](\d+))?(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

const TOKEN_RE =
  /\[([^\]]*)\]|YYYY|YY|MMMM|MMM|MM|M|dddd|ddd|d|DDDD|DDD|DD|Do|D|HH|H|hh|h|mm|m|ss|s|SSS|A|a|ZZ|Z|zzz|z|X|x|Q|WW|W/g;

/* -------------------------------------------------------------------------- */
/*  Core date helpers                                                         */
/* -------------------------------------------------------------------------- */

const pad = (n: number, width = 2) => String(Math.abs(n)).padStart(width, "0");

const MIN_MS = (() => {
  const d = new Date(0);
  d.setUTCFullYear(1, 0, 3);
  d.setUTCHours(0, 0, 0, 0);
  return d.getTime();
})();
const MAX_MS = Date.UTC(9999, 11, 28);

/** Date.UTC that also works for years 0 to 99. */
function utcMs(y: number, mo: number, d: number, h = 0, mi = 0, s = 0, ms = 0): number {
  const date = new Date(0);
  date.setUTCFullYear(y, mo - 1, d);
  date.setUTCHours(h, mi, s, ms);
  return date.getTime();
}

function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function canonicalZone(tz: string): string {
  const modern = ZONE_ALIASES[tz];
  return modern && isValidTimeZone(modern) ? modern : tz;
}

const partsFormatters = new Map<string, Intl.DateTimeFormat>();

function getParts(tz: string, date: Date) {
  let fmt = partsFormatters.get(tz);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    partsFormatters.set(tz, fmt);
  }
  const v: Record<string, number> = {};
  for (const part of fmt.formatToParts(date)) {
    if (part.type !== "literal" && part.type !== "era") v[part.type] = parseInt(part.value, 10);
  }
  return { y: v.year, mo: v.month, d: v.day, h: (v.hour ?? 0) % 24, mi: v.minute ?? 0, s: v.second ?? 0 };
}

function getOffsetMs(tz: string, date: Date): number {
  const p = getParts(tz, date);
  return utcMs(p.y, p.mo, p.d, p.h, p.mi, p.s) - Math.floor(date.getTime() / 1000) * 1000;
}

function getOffsetMin(tz: string, date: Date): number {
  return Math.round(getOffsetMs(tz, date) / 60000);
}

const dstCache = new Map<string, [number, number]>();

function isDaylightSaving(tz: string, date: Date): boolean {
  const year = date.getUTCFullYear();
  const key = `${tz}|${year}`;
  let pair = dstCache.get(key);
  if (!pair) {
    pair = [
      getOffsetMin(tz, new Date(utcMs(year, 1, 1))),
      getOffsetMin(tz, new Date(utcMs(year, 7, 1))),
    ];
    dstCache.set(key, pair);
  }
  if (pair[0] === pair[1]) return false;
  return getOffsetMin(tz, date) === Math.max(pair[0], pair[1]);
}

function daysInMonthOf(y: number, mo: number): number {
  const d = new Date(0);
  d.setUTCFullYear(y, mo, 0);
  return d.getUTCDate();
}

function isoWeekOf(y: number, mo: number, d: number): { week: number; year: number } {
  const target = new Date(utcMs(y, mo, d));
  const dayNr = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNr + 3);
  const weekYear = target.getUTCFullYear();
  const firstThursday = new Date(utcMs(weekYear, 1, 4));
  const diffDays = (target.getTime() - firstThursday.getTime()) / 86400000;
  const week = 1 + Math.round((diffDays - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return { week, year: weekYear };
}

function snapshot(date: Date, tz: string): Snap {
  const p = getParts(tz, date);
  const ms = ((date.getTime() % 1000) + 1000) % 1000;
  const wall = new Date(utcMs(p.y, p.mo, p.d));
  const doy = Math.round((wall.getTime() - utcMs(p.y, 1, 1)) / 86400000) + 1;
  const iso = isoWeekOf(p.y, p.mo, p.d);
  return {
    ...p,
    ms,
    dow: wall.getUTCDay(),
    doy,
    isoWeek: iso.week,
    isoWeekYear: iso.year,
    quarter: Math.floor((p.mo - 1) / 3) + 1,
    daysInMonth: daysInMonthOf(p.y, p.mo),
    leap: (p.y % 4 === 0 && p.y % 100 !== 0) || p.y % 400 === 0,
    offsetMin: getOffsetMin(tz, date),
    dst: isDaylightSaving(tz, date),
  };
}

function formatOffset(minutes: number, colon = true, zeroAsZ = false): string {
  if (minutes === 0 && zeroAsZ) return "Z";
  const sign = minutes < 0 ? "-" : "+";
  const abs = Math.abs(minutes);
  return `${sign}${pad(Math.floor(abs / 60))}${colon ? ":" : ""}${pad(abs % 60)}`;
}

function offsetLabel(minutes: number): string {
  if (minutes === 0) return "UTC";
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${minutes < 0 ? "-" : "+"}${h}${m ? `:${pad(m)}` : ""}`;
}

const intlCache = new Map<string, Intl.DateTimeFormat>();

function intl(locale: string, tz: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${tz}|${JSON.stringify(options)}`;
  let fmt = intlCache.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat(locale, { timeZone: tz, ...options });
    intlCache.set(key, fmt);
  }
  return fmt;
}

function longZoneName(tz: string, date: Date): string {
  try {
    return (
      intl("en-US", tz, { timeZoneName: "long" })
        .formatToParts(date)
        .find((part) => part.type === "timeZoneName")?.value ?? tz
    );
  } catch {
    return tz;
  }
}

function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function relativeFromNow(targetMs: number, nowMs: number): string {
  const diffSec = (targetMs - nowMs) / 1000;
  const abs = Math.abs(diffSec);
  const units: Array<[Intl.RelativeTimeFormatUnit, number]> = [
    ["year", 31536000],
    ["month", 2592000],
    ["week", 604800],
    ["day", 86400],
    ["hour", 3600],
    ["minute", 60],
    ["second", 1],
  ];
  const [unit, secs] = units.find(([, s]) => abs >= s) ?? units[units.length - 1];
  try {
    return new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(Math.round(diffSec / secs), unit);
  } catch {
    return "";
  }
}

function sqlFormat(s: Snap, withMs = false): string {
  return `${pad(s.y, 4)}-${pad(s.mo)}-${pad(s.d)} ${pad(s.h)}:${pad(s.mi)}:${pad(s.s)}${withMs ? `.${pad(s.ms, 3)}` : ""}`;
}

function formatPattern(date: Date, tz: string, pattern: string): string {
  const s = snapshot(date, tz);
  const h12 = s.h % 12 || 12;
  const unixMs = date.getTime();
  return pattern.replace(TOKEN_RE, (match: string, escaped: string | undefined) => {
    if (typeof escaped === "string") return escaped;
    switch (match) {
      case "YYYY":
        return pad(s.y, 4);
      case "YY":
        return pad(s.y % 100);
      case "MMMM":
        return MONTHS[s.mo - 1];
      case "MMM":
        return MONTHS[s.mo - 1].slice(0, 3);
      case "MM":
        return pad(s.mo);
      case "M":
        return String(s.mo);
      case "DDDD":
        return pad(s.doy, 3);
      case "DDD":
        return String(s.doy);
      case "DD":
        return pad(s.d);
      case "Do":
        return ordinal(s.d);
      case "D":
        return String(s.d);
      case "dddd":
        return WEEKDAYS[s.dow];
      case "ddd":
        return WEEKDAYS[s.dow].slice(0, 3);
      case "d":
        return String(s.dow);
      case "HH":
        return pad(s.h);
      case "H":
        return String(s.h);
      case "hh":
        return pad(h12);
      case "h":
        return String(h12);
      case "mm":
        return pad(s.mi);
      case "m":
        return String(s.mi);
      case "ss":
        return pad(s.s);
      case "s":
        return String(s.s);
      case "SSS":
        return pad(s.ms, 3);
      case "A":
        return s.h >= 12 ? "PM" : "AM";
      case "a":
        return s.h >= 12 ? "pm" : "am";
      case "ZZ":
        return formatOffset(s.offsetMin, false);
      case "Z":
        return formatOffset(s.offsetMin, true);
      case "zzz":
        return longZoneName(tz, date);
      case "z":
        return tz;
      case "Q":
        return String(s.quarter);
      case "WW":
        return pad(s.isoWeek);
      case "W":
        return String(s.isoWeek);
      case "X":
        return String(Math.floor(unixMs / 1000));
      case "x":
        return String(unixMs);
      default:
        return match;
    }
  });
}

/* -------------------------------------------------------------------------- */
/*  Parsing                                                                   */
/* -------------------------------------------------------------------------- */

function validateCalendar(y: number, mo: number, d: number, h: number, mi: number, s: number) {
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonthOf(y, mo))) {
    throw new Error(`${pad(y, 4)}-${pad(mo)}-${pad(d)} is not a real calendar date.`);
  }
  if (h > 23 || mi > 59 || s > 59) {
    throw new Error("Hours must be 0 to 23, and minutes and seconds 0 to 59.");
  }
}

/** Every instant that shows this wall-clock time in the zone: none, one, or two. */
function wallMatches(wall: number, tz: string): number[] {
  const whole = Math.floor(wall / 1000);
  const offsets = [-86400000, 0, 86400000].map((shift) => getOffsetMs(tz, new Date(wall + shift)));
  const found = offsets
    .map((offset) => wall - offset)
    .filter((utc) => {
      const p = getParts(tz, new Date(utc));
      return Math.floor(utcMs(p.y, p.mo, p.d, p.h, p.mi, p.s) / 1000) === whole;
    });
  return Array.from(new Set(found)).sort((a, b) => a - b);
}

/** Resolves a wall-clock time in an IANA zone to an exact instant. */
function resolveWall(
  y: number, mo: number, d: number, h: number, mi: number, s: number, ms: number,
  tz: string, prefer: Prefer, warnings: string[]
): { date: Date; ambiguous: boolean } {
  validateCalendar(y, mo, d, h, mi, s);
  const matches = wallMatches(utcMs(y, mo, d, h, mi, s, ms), tz);
  if (matches.length === 0) {
    throw new Error(
      `${pad(h)}:${pad(mi)} on ${pad(y, 4)}-${pad(mo)}-${pad(d)} does not exist in ${tz} because clocks skip forward at that moment. Try a later time.`
    );
  }
  const ambiguous = matches.length > 1;
  if (ambiguous) {
    warnings.push(`This local time happens twice in ${tz} because clocks move back. The ${prefer} moment is used.`);
  }
  return { date: new Date(matches[ambiguous && prefer === "later" ? matches.length - 1 : 0]), ambiguous };
}

function detectUnit(digits: string): Unit {
  const n = digits.replace(/^[+-]/, "").split(".")[0].length;
  if (n <= 11) return "s";
  if (n <= 14) return "ms";
  if (n <= 17) return "us";
  return "ns";
}

function unitToMs(value: string, unit: Unit, warnings: string[]): number {
  const negative = value.startsWith("-");
  const clean = value.replace(/^[+-]/, "");
  const [intPart, frac = ""] = clean.split(".");
  let ms: number;
  let dropped = false;
  if (unit === "s") {
    ms = Math.round(Number(clean) * 1000);
    dropped = /[1-9]/.test(frac.slice(3));
  } else if (unit === "ms") {
    ms = Number(intPart);
    dropped = /[1-9]/.test(frac);
  } else {
    const cut = unit === "us" ? 3 : 6;
    ms = Number(intPart.slice(0, -cut) || "0");
    dropped = /[1-9]/.test(intPart.slice(-cut) + frac);
  }
  if (dropped) warnings.push("Precision finer than one millisecond was dropped.");
  return negative && ms !== 0 ? -ms : ms;
}

const UNIT_LABEL: Record<Unit, string> = {
  s: "Unix timestamp in seconds",
  ms: "Unix timestamp in milliseconds",
  us: "Unix timestamp in microseconds",
  ns: "Unix timestamp in nanoseconds",
};

function checkRange(date: Date): Date {
  const t = date.getTime();
  if (!Number.isFinite(t) || t < MIN_MS || t > MAX_MS) {
    throw new Error("This value is outside the supported range, which is the years 0001 to 9999.");
  }
  return date;
}

function parseOffset(zone: string): number {
  if (zone.toUpperCase() === "Z") return 0;
  const sign = zone[0] === "-" ? -1 : 1;
  const [a, b] = zone.slice(1).split(":");
  const hours = b !== undefined || a.length <= 2 ? Number(a) : Number(a.slice(0, -2));
  const mins = b !== undefined ? Number(b) : a.length <= 2 ? 0 : Number(a.slice(-2));
  if (hours > 14 || mins > 59) throw new Error("The UTC offset is not valid. Use a form such as +05:30.");
  return sign * (hours * 60 + mins);
}

type TextDate = {
  y: number; mo: number; d: number; h: number; mi: number; s: number; ms: number;
  offsetMin: number | null; hasTime: boolean;
};

const monthFromName = (name: string) => {
  const key = name.toLowerCase().replace(/\.$/, "");
  if (key === "sept") return 9;
  return MONTHS.findIndex((m) => m.toLowerCase() === key || m.slice(0, 3).toLowerCase() === key) + 1;
};

/**
 * Strict reader for written dates such as "5 Dec 2026 2:30 PM" or "05/12/2026 14:30".
 * It never falls back to the browser's loose Date parser, which silently turns 30 Feb into 2 Mar.
 */
function parseText(raw: string, order: DateOrder, warnings: string[]): TextDate | null {
  let text = raw.replace(/\([^)]*\)/g, " ").replace(/,/g, " ").replace(/\s+/g, " ").trim();

  let weekday = -1;
  text = text.replace(/\b(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|sday|nesday|rsday|urday)?\b\.?/i, (_m, name: string) => {
    weekday = WEEKDAYS.findIndex((w) => w.toLowerCase().startsWith(name.slice(0, 3).toLowerCase()));
    return " ";
  });
  text = text.replace(/\bat\b/gi, " ").replace(/(\d)(st|nd|rd|th)\b/gi, "$1").replace(/\bof\b/gi, " ").replace(/\s+/g, " ").trim();

  /* Time */
  let h = 0, mi = 0, s = 0, ms = 0, hasTime = false;
  let offsetMin: number | null = null;
  const timeRe = /(?:^|[\sT])(\d{1,2})(?::(\d{2})(?::(\d{2})(?:\.(\d+))?)?\s*([ap]\.?m\.?)?|\s*([ap]\.?m\.?))(?=$|\s|Z|[+-]\d)/i;
  const tm = timeRe.exec(text);
  if (tm) {
    hasTime = true;
    h = Number(tm[1]);
    mi = Number(tm[2] ?? 0);
    s = Number(tm[3] ?? 0);
    ms = tm[4] ? Number((tm[4] + "00").slice(0, 3)) : 0;
    const meridiem = (tm[5] ?? tm[6] ?? "").toLowerCase();
    if (meridiem) {
      if (h < 1 || h > 12) throw new Error("With AM or PM, the hour must be from 1 to 12.");
      h = (h % 12) + (meridiem.startsWith("p") ? 12 : 0);
    }
    const before = text.slice(0, tm.index);
    let after = text.slice(tm.index + tm[0].length).trim();
    const zm = /^(?:(?:GMT|UTC)\s*([+-]\d{1,2}(?::?\d{2})?)?|(Z)\b|([+-]\d{2}:?\d{2})\b|([A-Z]{2,5})\b)/i.exec(after);
    if (zm) {
      if (zm[4]) {
        const abbr = zm[4].toUpperCase();
        if (!(abbr in ABBR_OFFSETS)) {
          throw new Error(`The zone abbreviation ${abbr} is unknown or ambiguous. Use an offset such as +05:30, or pick a source zone.`);
        }
        offsetMin = ABBR_OFFSETS[abbr];
        warnings.push(`${abbr} was read as ${offsetLabel(offsetMin)}.`);
      } else {
        const found = zm[1] ?? zm[3];
        offsetMin = found ? parseOffset(found) : 0;
      }
      after = after.slice(zm[0].length).trim();
    }
    text = `${before} ${after}`.trim();
  }

  /* Date */
  let y = 0, mo = 0, d = 0;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/.exec(text))) {
    [y, mo, d] = [Number(m[1]), Number(m[3]), Number(m[4])];
  } else if ((m = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4})$/.exec(text))) {
    const a = Number(m[1]);
    const b = Number(m[3]);
    let dayFirst = m[2] === "." || order === "dmy";
    if (a > 12) dayFirst = true;
    else if (b > 12) dayFirst = false;
    else if (a !== b) warnings.push(`${m[0]} was read as ${dayFirst ? "day/month/year" : "month/day/year"}. Change "Numeric dates" if that is wrong.`);
    [y, mo, d] = [Number(m[4]), dayFirst ? b : a, dayFirst ? a : b];
  } else if ((m = /^([a-z]+\.?)[\s-]+(\d{1,2})[\s-]+(\d{4})$/i.exec(text))) {
    [y, mo, d] = [Number(m[3]), monthFromName(m[1]), Number(m[2])];
  } else if ((m = /^(\d{1,2})[\s-]+([a-z]+\.?)[\s-]+(\d{4})$/i.exec(text))) {
    [y, mo, d] = [Number(m[3]), monthFromName(m[2]), Number(m[1])];
  } else if ((m = /^(\d{4})[\s-]+([a-z]+\.?)[\s-]+(\d{1,2})$/i.exec(text))) {
    [y, mo, d] = [Number(m[1]), monthFromName(m[2]), Number(m[3])];
  } else {
    return null;
  }
  if (mo === 0) return null;
  validateCalendar(y, mo, d, h, mi, s);
  if (weekday >= 0 && new Date(utcMs(y, mo, d)).getUTCDay() !== weekday) {
    warnings.push(`The written weekday does not match the date, which is a ${WEEKDAYS[new Date(utcMs(y, mo, d)).getUTCDay()]}.`);
  }
  return { y, mo, d, h, mi, s, ms, offsetMin, hasTime };
}

function parseInput(raw: string, mode: InputMode, tz: string, options: ParseOptions): ParseResult {
  const value = raw.trim();
  if (!value) throw new Error("Enter a date, time or timestamp to convert.");

  const warnings: string[] = [];
  const done = (date: Date, detected: string, ambiguous = false): ParseResult => ({
    date: checkRange(date), detected, warnings, ambiguous,
  });
  const fromWall = (t: Omit<TextDate, "offsetMin" | "hasTime">, detected: string) => {
    const r = resolveWall(t.y, t.mo, t.d, t.h, t.mi, t.s, t.ms, tz, options.prefer, warnings);
    return done(r.date, detected, r.ambiguous);
  };
  const fromOffset = (t: Omit<TextDate, "offsetMin" | "hasTime">, offsetMin: number, detected: string) => {
    if (mode === "wall") throw new Error("This value already contains a time zone. Use Auto, or remove the zone.");
    validateCalendar(t.y, t.mo, t.d, t.h, t.mi, t.s);
    return done(new Date(utcMs(t.y, t.mo, t.d, t.h, t.mi, t.s, t.ms) - offsetMin * 60000), detected);
  };

  /* Unix timestamps. Commas and underscores are accepted only as digit separators. */
  const grouped = /^[+-]?\d{1,3}([,_]\d{3})+(\.\d+)?$/.test(value);
  const numeric = grouped ? value.replace(/[,_]/g, "") : value;
  const isNumber = /^[+-]?\d+(\.\d+)?$/.test(numeric);

  if (mode.startsWith("unix-")) {
    const unit = mode.slice(5) as Unit;
    if (!isNumber) throw new Error(`Enter a numeric value. ${UNIT_LABEL[unit]} is selected.`);
    return done(new Date(unitToMs(numeric, unit, warnings)), UNIT_LABEL[unit]);
  }

  if (isNumber) {
    if (mode === "iso") throw new Error("A plain number is not ISO 8601. Select Auto or a Unix timestamp format.");
    if (mode === "wall") throw new Error("A plain number is not a date and time. Select Auto or a Unix timestamp format.");
    const compact = /^((?:19|20)\d{2})(\d{2})(\d{2})$/.exec(value);
    if (compact) {
      const [y, mo, d] = [Number(compact[1]), Number(compact[2]), Number(compact[3])];
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonthOf(y, mo)) {
        warnings.push("Eight digits were read as a YYYYMMDD date. Choose Unix seconds if this is a timestamp.");
        return fromWall({ y, mo, d, h: 0, mi: 0, s: 0, ms: 0 }, `Compact date, midnight in ${tz}`);
      }
    }
    const unit = detectUnit(numeric);
    if (numeric.replace(/^[+-]/, "").split(".")[0].length <= 5) {
      warnings.push("Short numbers are read as Unix seconds. Use ISO 8601 for a year or a date.");
    }
    return done(new Date(unitToMs(numeric, unit, warnings)), `${UNIT_LABEL[unit]} (auto detected)`);
  }

  /* Keywords */
  const lower = value.toLowerCase();
  if (mode !== "iso" && KEYWORDS.includes(lower)) {
    const now = new Date();
    if (lower === "now") return done(now, "Current time");
    const p = getParts(tz, now);
    const shift = lower === "tomorrow" ? 1 : lower === "yesterday" ? -1 : 0;
    const base = new Date(utcMs(p.y, p.mo, p.d + shift));
    const date = resolveLenient(utcMs(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate()), tz, options.prefer);
    return done(date, `Start of ${lower} in ${tz}`);
  }

  /* ISO 8601 */
  const m = ISO_RE.exec(value) ?? ISO_BASIC_RE.exec(value);
  if (m) {
    const [, ys, mos, ds, hs, mis, ss, frac, zone] = m;
    const t = {
      y: Number(ys), mo: Number(mos), d: Number(ds), h: Number(hs ?? 0), mi: Number(mis ?? 0), s: Number(ss ?? 0),
      ms: frac ? Number((frac + "00").slice(0, 3)) : 0,
    };
    if (frac && /[1-9]/.test(frac.slice(3))) warnings.push("Precision finer than one millisecond was dropped.");
    if (zone) {
      const offset = parseOffset(zone);
      return fromOffset(t, offset, offset === 0 ? "ISO 8601 in UTC" : `ISO 8601 with offset ${formatOffset(offset)}`);
    }
    return fromWall(t, hs ? `Date and time read in ${tz}` : `Date only, midnight in ${tz}`);
  }

  if (mode === "iso") {
    throw new Error("This is not ISO 8601. Example: 2026-12-05T14:30:00Z or 2026-12-05 14:30.");
  }

  const t = parseText(value, options.order, warnings);
  if (!t) {
    throw new Error("This value could not be read. Try 2026-12-05 14:30, 5 Dec 2026 2:30 PM, or a Unix timestamp.");
  }
  if (t.offsetMin !== null) return fromOffset(t, t.offsetMin, `Text date with offset ${formatOffset(t.offsetMin)}`);
  return fromWall(t, `Text date read in ${tz}`);
}

function safeParse(input: string, mode: InputMode, tz: string, options: ParseOptions): Parsed {
  try {
    return { ok: true, ...parseInput(input, mode, tz, options) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unable to convert this input." };
  }
}

/* -------------------------------------------------------------------------- */
/*  Date arithmetic                                                           */
/* -------------------------------------------------------------------------- */

/** Like resolveWall, but a skipped local time moves forward instead of failing. */
function resolveLenient(wall: number, tz: string, prefer: Prefer = "earlier"): Date {
  const matches = wallMatches(wall, tz);
  if (matches.length) return new Date(matches[prefer === "later" ? matches.length - 1 : 0]);
  return new Date(wall - getOffsetMs(tz, new Date(wall - 86400000)));
}

/** Calendar units follow the local clock of the zone. Hours, minutes and seconds are exact elapsed time. */
function addDuration(date: Date, tz: string, dur: Duration, sign: 1 | -1 = 1): Date {
  let t = date.getTime();
  const months = sign * (dur.years * 12 + dur.months);
  const days = sign * (dur.weeks * 7 + dur.days);
  if (months || days) {
    const s = snapshot(date, tz);
    const index = s.y * 12 + (s.mo - 1) + months;
    const y = Math.floor(index / 12);
    const mo = index - y * 12 + 1;
    const d = Math.min(s.d, daysInMonthOf(y, mo));
    t = resolveLenient(utcMs(y, mo, d + days, s.h, s.mi, s.s, s.ms), tz).getTime();
  }
  t += sign * (dur.hours * 3600 + dur.minutes * 60 + dur.seconds) * 1000;
  return new Date(t);
}

function calendarDiff(from: Date, to: Date, tz: string): Duration {
  const [a, b] = from <= to ? [from, to] : [to, from];
  const sa = snapshot(a, tz);
  const sb = snapshot(b, tz);
  const step = (months: number, days: number) => addDuration(a, tz, { ...ZERO_DURATION, months, days }).getTime();
  let months = Math.max(0, (sb.y - sa.y) * 12 + (sb.mo - sa.mo));
  while (months > 0 && step(months, 0) > b.getTime()) months--;
  const anchor = step(months, 0);
  let days = Math.max(0, Math.floor((b.getTime() - anchor) / 86400000) + 1);
  while (days > 0 && step(months, days) > b.getTime()) days--;
  const rest = Math.floor((b.getTime() - step(months, days)) / 1000);
  return {
    years: Math.floor(months / 12), months: months % 12, weeks: 0, days,
    hours: Math.floor(rest / 3600), minutes: Math.floor((rest % 3600) / 60), seconds: rest % 60,
  };
}

/** Working days from the earlier date up to, but not including, the later date. */
function businessDays(from: Date, to: Date, tz: string, weekend: number[]): number {
  const dayNumber = (date: Date) => {
    const s = snapshot(date, tz);
    return Math.round(utcMs(s.y, s.mo, s.d) / 86400000);
  };
  const [a, b] = [dayNumber(from), dayNumber(to)].sort((x, y) => x - y);
  const total = b - a;
  let count = Math.floor(total / 7) * (7 - weekend.length);
  for (let day = a + Math.floor(total / 7) * 7; day < b; day++) {
    if (!weekend.includes((((day + 4) % 7) + 7) % 7)) count++;
  }
  return count;
}

function durationText(d: Duration): string {
  const parts = (Object.keys(d) as Array<keyof Duration>)
    .filter((k) => d[k] !== 0)
    .map((k) => `${d[k]} ${d[k] === 1 ? k.slice(0, -1) : k}`);
  return parts.join(", ") || "0 seconds";
}

/* -------------------------------------------------------------------------- */
/*  Output building                                                           */
/* -------------------------------------------------------------------------- */

/** ISO string with offset. Historic offsets that include seconds are rounded without changing the instant. */
function isoWithOffset(date: Date, tz: string): string {
  const offset = getOffsetMin(tz, date);
  const wall = new Date(date.getTime() + offset * 60000).toISOString().slice(0, -1);
  return `${wall}${formatOffset(offset, true, true)}`;
}

function buildGroups(date: Date, tz: string, locale: string, hour12: boolean, nowMs: number | null): Group[] {
  const s = snapshot(date, tz);
  const ms = date.getTime();
  const wallMs = utcMs(s.y, s.mo, s.d, s.h, s.mi, s.s, s.ms);
  const unix = Math.floor(ms / 1000);
  const ticks = (offsetMs: string) => ((BigInt(ms) + BigInt(offsetMs)) * BigInt(10000)).toString();

  const loc = (options: Intl.DateTimeFormatOptions) => {
    try {
      const withClock: Intl.DateTimeFormatOptions = options.timeStyle ? { ...options, hourCycle: hour12 ? "h12" : "h23" } : options;
      return intl(locale, tz, withClock).format(date);
    } catch {
      return "Not supported in this browser";
    }
  };

  const facts: Row[] = [
    { label: "Weekday", value: WEEKDAYS[s.dow] },
    { label: "Day of year", value: `${s.doy} of ${s.leap ? 366 : 365}` },
    { label: "ISO week date", value: `${s.isoWeekYear}-W${pad(s.isoWeek)}-${s.dow === 0 ? 7 : s.dow}` },
    { label: "Quarter", value: `Q${s.quarter}` },
    { label: "Days in month", value: String(s.daysInMonth) },
    { label: "Leap year", value: s.leap ? "Yes" : "No" },
    { label: "UTC offset", value: `${formatOffset(s.offsetMin)} (${offsetLabel(s.offsetMin)})` },
    { label: "Time zone name", value: longZoneName(tz, date) },
    { label: "Daylight saving", value: s.dst ? "In effect" : "Not in effect" },
  ];
  if (nowMs !== null) facts.unshift({ label: "Relative to now", value: relativeFromNow(ms, nowMs) });

  return [
    {
      title: "Standard formats",
      rows: [
        { label: "ISO 8601 (UTC)", value: date.toISOString() },
        { label: "ISO 8601 (target zone)", value: isoWithOffset(date, tz) },
        { label: "RFC 2822", value: formatPattern(date, tz, "ddd, DD MMM YYYY HH:mm:ss ZZ") },
        { label: "HTTP date (UTC)", value: date.toUTCString() },
        { label: "SQL datetime (target zone)", value: sqlFormat(s) },
        { label: "SQL datetime (UTC)", value: sqlFormat(snapshot(date, "UTC")) },
      ],
    },
    {
      title: "Timestamps",
      rows: [
        { label: "Unix seconds", value: String(unix) },
        { label: "Unix seconds with milliseconds", value: (ms / 1000).toFixed(3) },
        { label: "Unix milliseconds", value: String(ms) },
        { label: "Unix microseconds", value: (BigInt(ms) * BigInt(1000)).toString() },
        { label: "Unix nanoseconds", value: (BigInt(ms) * BigInt(1000000)).toString() },
        { label: "Excel serial date (target zone)", value: String(Math.round((wallMs / 86400000 + 25569) * 1e6) / 1e6) },
        { label: "Julian day", value: (ms / 86400000 + 2440587.5).toFixed(6) },
        { label: ".NET ticks (UTC)", value: ticks("62135596800000") },
        { label: "Windows FILETIME", value: ticks("11644473600000") },
      ],
    },
    {
      title: "Chat and apps",
      rows: [
        { label: "Discord full date", value: `<t:${unix}:F>` },
        { label: "Discord relative", value: `<t:${unix}:R>` },
        { label: "Slack date", value: `<!date^${unix}^{date_long} {time}|${date.toISOString()}>` },
      ],
    },
    { title: "Calendar details", rows: facts },
    {
      title: `Locale formats (${locale})`,
      rows: [
        { label: "Full", value: loc({ dateStyle: "full", timeStyle: "long" }) },
        { label: "Long", value: loc({ dateStyle: "long", timeStyle: "medium" }) },
        { label: "Medium", value: loc({ dateStyle: "medium", timeStyle: "medium" }) },
        { label: "Short", value: loc({ dateStyle: "short", timeStyle: "short" }) },
        { label: "Date only", value: loc({ dateStyle: "long" }) },
        { label: "Time only", value: loc({ timeStyle: "medium" }) },
      ],
    },
  ];
}

function buildSnippets(date: Date, tz: string): Array<{ title: string; code: string }> {
  const ms = date.getTime();
  const sec = Math.floor(ms / 1000);
  const iso = date.toISOString();
  return [
    { title: "JavaScript", code: `const date = new Date(${ms});\nconsole.log(date.toLocaleString("en-US", { timeZone: "${tz}" }));` },
    { title: "Python", code: `from datetime import datetime\nfrom zoneinfo import ZoneInfo\n\ndt = datetime.fromtimestamp(${ms} / 1000, tz=ZoneInfo("${tz}"))\nprint(dt.isoformat())` },
    { title: "Java", code: `import java.time.*;\n\nZonedDateTime dt = Instant.ofEpochMilli(${ms}L)\n    .atZone(ZoneId.of("${tz}"));` },
    { title: "Go", code: `loc, err := time.LoadLocation("${tz}")\nif err != nil {\n    log.Fatal(err)\n}\nt := time.UnixMilli(${ms}).In(loc)` },
    { title: "PHP", code: `$dt = (new DateTime("${iso}"))\n    ->setTimezone(new DateTimeZone("${tz}"));\necho $dt->format(DATE_ATOM);` },
    { title: "C#", code: `var utc = DateTimeOffset.FromUnixTimeMilliseconds(${ms}L);\nvar zone = TimeZoneInfo.FindSystemTimeZoneById("${tz}");\nvar local = TimeZoneInfo.ConvertTime(utc, zone);` },
    { title: "PostgreSQL", code: `SELECT to_timestamp(${ms} / 1000.0) AT TIME ZONE '${tz}';` },
    { title: "Linux shell (GNU date)", code: `TZ="${tz}" date -d @${sec} --iso-8601=seconds` },
  ];
}

function buildIcs(date: Date): string {
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Date Time Converter//EN", "BEGIN:VEVENT",
    `UID:${date.getTime()}@datetime-converter`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(date)}`,
    `DTEND:${stamp(new Date(date.getTime() + 3600000))}`, "SUMMARY:Converted time", "END:VEVENT", "END:VCALENDAR", "",
  ].join("\r\n");
}

/** Quotes CSV cells and neutralises values that spreadsheets would run as formulas. */
function csvCell(value: string): string {
  const safe = /^[=@\t\r]|^[+-](?![\d.:]+$)/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function downloadFile(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to the legacy approach.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function listZones(extra: string[], localTz: string | null): string[] {
  let all: string[] = [];
  try {
    const intlAny = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
    all = intlAny.supportedValuesOf?.("timeZone") ?? [];
  } catch {
    all = [];
  }
  const merged = [...(localTz ? [localTz] : []), ...COMMON_ZONES, ...extra, ...all.sort()];
  return Array.from(new Set(merged.filter(Boolean).map(canonicalZone))).filter(isValidTimeZone);
}

const zoneLabel = (z: string) => z.replace(/_/g, " ");
const cityOf = (z: string) => zoneLabel(z.split("/").pop() ?? z);

/* -------------------------------------------------------------------------- */
/*  UI pieces                                                                 */
/* -------------------------------------------------------------------------- */

const ICONS = {
  copy: "M9 9h11v11H9zM5 15V4h11",
  check: "m5 12 5 5L20 7",
  swap: "M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7",
  clock: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 6v6l4 2",
  close: "M18 6 6 18M6 6l12 12",
  plus: "M12 5v14M5 12h14",
  paste: "M9 3h6v4H9zM15 5h4v16H5V5h4",
  history: "M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2",
  bolt: "M13 2 4 14h7l-1 8 9-12h-7z",
  chevron: "m6 9 6 6 6-6",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  download: "M12 3v12m-5-5 5 5 5-5M5 21h14",
  link: "M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1",
  calendar: "M4 5h16v16H4zM4 10h16M8 3v4M16 3v4",
  moon: "M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5",
} as const;

function Icon({ name, size = 15 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

function CopyButton({ id, text, label = "Copy", copied, onCopy, solid, iconOnly }: {
  id: string; text: string; label?: string; copied: string; onCopy: CopyFn; solid?: boolean; iconOnly?: boolean;
}) {
  const done = copied === id;
  return (
    <button type="button" className={`dtc-btn${solid ? " solid" : ""}${iconOnly ? " icon" : ""}${done ? " done" : ""}`}
      onClick={() => onCopy(id, text)} aria-label={iconOnly ? label : undefined} title={iconOnly ? label : undefined}>
      <Icon name={done ? "check" : "copy"} size={14} />
      {!iconOnly && (done ? "Copied" : label)}
    </button>
  );
}

function Segment<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void;
}) {
  return (
    <div className="dtc-segment" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button type="button" key={key} className={value === key ? "active" : ""} aria-pressed={value === key} onClick={() => onChange(key)}>
          {text}
        </button>
      ))}
    </div>
  );
}

function SectionHead({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="dtc-section-head">
      <div>
        <h3>{title}</h3>
        <p>{text}</p>
      </div>
      {children && <div className="dtc-head-actions">{children}</div>}
    </div>
  );
}

/** Searchable time zone picker with keyboard support. */
function ZonePicker({ label, value, zones, onChange, placeholder = "Select a time zone" }: {
  label: string; value: string; zones: string[]; onChange: (zone: string) => void; placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const matches = useMemo(() => {
    if (!open) return [];
    const q = query.trim().toLowerCase();
    const found = q ? zones.filter((z) => `${z} ${zoneLabel(z)} ${ZONE_KEYWORDS[z] ?? ""}`.toLowerCase().includes(q)) : zones;
    return found.slice(0, 80);
  }, [open, query, zones]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const choose = (zone: string) => {
    onChange(zone);
    setOpen(false);
    buttonRef.current?.focus();
  };
  const today = new Date();

  return (
    <div className="dtc-picker" ref={rootRef}>
      <button ref={buttonRef} type="button" className="dtc-control dtc-picker-button" aria-haspopup="listbox" aria-expanded={open}
        aria-label={`${label}: ${value ? zoneLabel(value) : placeholder}`}
        onClick={() => { setOpen((v) => !v); setQuery(""); setActive(0); }}>
        <span>{value ? zoneLabel(value) : placeholder}</span>
        <Icon name="chevron" size={14} />
      </button>
      {open && (
        <div className="dtc-popover">
          <div className="dtc-search">
            <Icon name="search" size={14} />
            <input autoFocus value={query} placeholder="Search city, country or zone" aria-label={`Search ${label}`}
              aria-controls={listId} spellCheck={false}
              onChange={(e) => { setQuery(e.target.value); setActive(0); }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") { e.preventDefault(); setActive((i) => Math.min(i + 1, matches.length - 1)); }
                else if (e.key === "ArrowUp") { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
                else if (e.key === "Enter") { e.preventDefault(); if (matches[active]) choose(matches[active]); }
                else if (e.key === "Escape") { setOpen(false); buttonRef.current?.focus(); }
                else if (e.key === "Tab") setOpen(false);
              }} />
          </div>
          <ul id={listId} role="listbox" ref={listRef}>
            {matches.map((zone, i) => (
              <li key={zone} role="option" aria-selected={zone === value} data-active={i === active}
                onPointerMove={() => setActive(i)} onClick={() => choose(zone)}>
                <span>{zoneLabel(zone)}</span>
                <small>{offsetLabel(getOffsetMin(zone, today))}</small>
              </li>
            ))}
            {matches.length === 0 && <li className="none">No matching time zone</li>}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ------------------------------- Zone compare ----------------------------- */

function ZonesPanel({ date, targetTz, zones, allZones, hour12, copied, onCopy, onAdd, onRemove, onMove, onPick }: {
  date: Date; targetTz: string; zones: string[]; allZones: string[]; hour12: boolean; copied: string; onCopy: CopyFn;
  onAdd: (z: string) => void; onRemove: (z: string) => void; onMove: (z: string) => void; onPick: (d: Date) => void;
}) {
  const base = snapshot(date, targetTz);
  const baseDay = utcMs(base.y, base.mo, base.d);
  const dayStart = resolveLenient(baseDay, targetTz).getTime();
  const dayEnd = resolveLenient(baseDay + 86400000, targetTz).getTime();
  // A day has 23 or 25 hours when the clocks change.
  const hours = Array.from({ length: Math.ceil((dayEnd - dayStart) / 3600000) }, (_, i) => dayStart + i * 3600000);
  const selected = Math.floor((date.getTime() - dayStart) / 3600000);
  const rows = zones.map((zone) => {
    const s = snapshot(date, zone);
    return { zone, s, dayDiff: Math.round((utcMs(s.y, s.mo, s.d) - baseDay) / 86400000), diff: s.offsetMin - base.offsetMin };
  });
  const diffText = (m: number) => {
    if (m === 0) return "Same offset";
    const a = Math.abs(m);
    return `${Math.floor(a / 60)}h${a % 60 ? ` ${a % 60}m` : ""} ${m > 0 ? "ahead" : "behind"}`;
  };
  const summary = rows
    .map((r) => `${zoneLabel(r.zone)}: ${formatPattern(date, r.zone, hour12 ? "ddd, D MMM YYYY h:mm A Z" : "ddd, D MMM YYYY HH:mm Z")}`)
    .join("\n");

  return (
    <section>
      <SectionHead title="World clock and meeting planner" text={`The same moment in each zone. Differences are measured from ${zoneLabel(targetTz)}.`}>
        <div className="dtc-add"><ZonePicker label="Add a time zone" placeholder="Add a time zone" value="" zones={allZones} onChange={onAdd} /></div>
        {rows.length > 0 && <CopyButton id="zones-all" text={summary} label="Copy all" copied={copied} onCopy={onCopy} />}
      </SectionHead>

      {rows.length === 0 ? (
        <div className="dtc-empty">Add a time zone to compare this moment across the world.</div>
      ) : (
        <>
          <div className="dtc-zone-grid">
            {rows.map(({ zone, s, dayDiff, diff }) => (
              <article className={`dtc-zone-card ${s.h >= 6 && s.h < 18 ? "day" : "night"}`} key={zone}>
                <header>
                  <div>
                    <strong>{cityOf(zone)}</strong>
                    <small>{offsetLabel(s.offsetMin)}{s.dst ? " · DST" : ""}</small>
                  </div>
                  <Icon name={s.h >= 6 && s.h < 18 ? "sun" : "moon"} size={16} />
                </header>
                <div className="dtc-zone-time">{formatPattern(date, zone, hour12 ? "h:mm:ss A" : "HH:mm:ss")}</div>
                <div className="dtc-zone-date">
                  {formatPattern(date, zone, "ddd, MMM D, YYYY")}
                  {dayDiff !== 0 && <em>{dayDiff > 0 ? "+" : ""}{dayDiff} {Math.abs(dayDiff) === 1 ? "day" : "days"}</em>}
                </div>
                <footer>
                  <span>{diffText(diff)}</span>
                  <button type="button" className="dtc-link" onClick={() => onMove(zone)} title="Use as target zone">Set as target</button>
                  <CopyButton iconOnly id={`zone-${zone}`} label={`Copy time for ${zone}`} copied={copied} onCopy={onCopy}
                    text={`${zoneLabel(zone)}: ${formatPattern(date, zone, "YYYY-MM-DD HH:mm:ss Z")}`} />
                  <button type="button" className="dtc-btn icon" aria-label={`Remove ${zone}`} title="Remove" onClick={() => onRemove(zone)}>
                    <Icon name="close" size={14} />
                  </button>
                </footer>
              </article>
            ))}
          </div>

          <div className="dtc-card dtc-planner">
            <div className="dtc-legend">
              <strong>{formatPattern(date, targetTz, "dddd, MMMM D")} hour by hour</strong>
              <span><i className="work" />Working (9–17)</span>
              <span><i className="edge" />Early or evening</span>
              <span><i className="sleep" />Night</span>
            </div>
            <div className="dtc-scroll">
              {rows.map(({ zone }) => (
                <div className="dtc-plan-row" key={zone}>
                  <span title={zoneLabel(zone)}>{cityOf(zone)}</span>
                  <div style={{ gridTemplateColumns: `repeat(${hours.length}, minmax(26px, 1fr))` }}>
                    {hours.map((t, i) => {
                      const s = snapshot(new Date(t), zone);
                      const kind = s.h >= 9 && s.h < 17 ? "work" : s.h >= 7 && s.h < 22 ? "edge" : "sleep";
                      return (
                        <button type="button" key={t} className={`${kind}${i === selected ? " sel" : ""}`} onClick={() => onPick(new Date(t))}
                          aria-label={`${zoneLabel(zone)} ${pad(s.h)}:${pad(s.mi)}`}>
                          {s.h}{s.mi ? <sup>{s.mi}</sup> : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
            <p className="dtc-muted">Click any hour to convert that moment.</p>
          </div>
        </>
      )}
    </section>
  );
}

/* -------------------------------- Date math ------------------------------- */

function MathPanel({ date, tz, copied, onCopy, onUse }: {
  date: Date; tz: string; copied: string; onCopy: CopyFn; onUse: (d: Date) => void;
}) {
  const [sign, setSign] = useState<"add" | "sub">("add");
  const [dur, setDur] = useState<Duration>({ ...ZERO_DURATION, days: 7 });
  let result: Date | null = null;
  try {
    result = checkRange(addDuration(date, tz, dur, sign === "add" ? 1 : -1));
  } catch {
    result = null;
  }
  const quick: Array<[string, Partial<Duration>]> = [
    ["1 hour", { hours: 1 }], ["1 day", { days: 1 }], ["1 week", { weeks: 1 }],
    ["30 days", { days: 30 }], ["90 days", { days: 90 }], ["1 month", { months: 1 }], ["1 year", { years: 1 }],
  ];
  return (
    <section>
      <SectionHead title="Add or subtract time" text={`Starts from the converted moment, using the calendar of ${zoneLabel(tz)}.`}>
        <Segment label="Direction" value={sign} options={[["add", "Add"], ["sub", "Subtract"]]} onChange={setSign} />
      </SectionHead>
      <div className="dtc-card">
        <div className="dtc-duration">
          {(Object.keys(ZERO_DURATION) as Array<keyof Duration>).map((key) => (
            <label key={key}>
              <span>{key}</span>
              <input className="dtc-control" type="number" min={0} max={100000} step={1} inputMode="numeric"
                value={dur[key] || ""} placeholder="0"
                onChange={(e) => setDur({ ...dur, [key]: Math.min(100000, Math.max(0, Math.trunc(Number(e.target.value) || 0))) })} />
            </label>
          ))}
        </div>
        <div className="dtc-chips">
          {quick.map(([label, patch]) => (
            <button type="button" key={label} onClick={() => setDur({ ...ZERO_DURATION, ...patch })}>{label}</button>
          ))}
          <button type="button" onClick={() => setDur(ZERO_DURATION)}>Clear</button>
        </div>
        {result ? (
          <div className="dtc-output">
            <div>
              <span>Result</span>
              <strong>{formatPattern(result, tz, "dddd, MMMM D, YYYY [at] HH:mm:ss Z")}</strong>
              <small>{result.toISOString()}</small>
            </div>
            <div className="dtc-head-actions">
              <CopyButton id="math" text={isoWithOffset(result, tz)} copied={copied} onCopy={onCopy} />
              <button type="button" className="dtc-btn solid" onClick={() => onUse(result as Date)}>Use as input</button>
            </div>
          </div>
        ) : (
          <div className="dtc-alert error">The result is outside the years 0001 to 9999.</div>
        )}
      </div>
    </section>
  );
}

/* ------------------------------- Difference ------------------------------- */

function DiffPanel({ date, tz, sourceTz, options, nowMs, copied, onCopy }: {
  date: Date; tz: string; sourceTz: string; options: ParseOptions; nowMs: number | null; copied: string; onCopy: CopyFn;
}) {
  const [other, setOther] = useState("2027-01-01 00:00");
  const [weekend, setWeekend] = useState<"satsun" | "frisat" | "sun">("satsun");
  const second = safeParse(other, "auto", sourceTz, options);
  let body: ReactNode = <div className="dtc-alert error">{second.ok ? "" : second.error}</div>;
  if (second.ok) {
    const ms = second.date.getTime() - date.getTime();
    const abs = Math.abs(ms);
    const breakdown = durationText(calendarDiff(date, second.date, tz));
    const days = businessDays(date, second.date, tz, weekend === "satsun" ? [0, 6] : weekend === "frisat" ? [5, 6] : [0]);
    const num = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
    const stats: Array<[string, string]> = [
      ["Total days", num(abs / 86400000)], ["Total weeks", num(abs / 604800000)], ["Total hours", num(abs / 3600000)],
      ["Total minutes", num(abs / 60000)], ["Total seconds", num(abs / 1000)], ["Working days", num(days)],
    ];
    const direction = ms === 0 ? "Both are the same moment" : ms > 0 ? "The second date is later" : "The second date is earlier";
    body = (
      <>
        <div className="dtc-output">
          <div><span>{direction}</span><strong>{breakdown}</strong></div>
          <CopyButton id="diff" copied={copied} onCopy={onCopy}
            text={`${breakdown}\n${stats.map(([k, v]) => `${k}: ${v}`).join("\n")}`} />
        </div>
        <div className="dtc-stats">
          {stats.map(([k, v]) => <div key={k}><strong>{v}</strong><span>{k}</span></div>)}
        </div>
      </>
    );
  }
  return (
    <section>
      <SectionHead title="Difference between two dates" text={`From the converted moment to a second date. Values without an offset are read in ${zoneLabel(sourceTz)}.`} />
      <div className="dtc-card">
        <div className="dtc-two">
          <label className="dtc-field"><span>First date</span>
            <input className="dtc-control mono" readOnly value={isoWithOffset(date, tz)} />
          </label>
          <label className="dtc-field"><span>Second date</span>
            <input className="dtc-control mono" value={other} spellCheck={false} onChange={(e) => setOther(e.target.value)} />
          </label>
        </div>
        <div className="dtc-toolbar">
          <button type="button" className="dtc-btn" disabled={nowMs === null}
            onClick={() => setOther(new Date(nowMs ?? 0).toISOString())}>Use current time</button>
          <label className="dtc-inline">Weekend
            <select value={weekend} onChange={(e) => setWeekend(e.target.value as typeof weekend)}>
              <option value="satsun">Saturday and Sunday</option>
              <option value="frisat">Friday and Saturday</option>
              <option value="sun">Sunday only</option>
            </select>
          </label>
        </div>
        {body}
        <p className="dtc-muted">Working days count from the earlier date up to, not including, the later date. Public holidays are not excluded.</p>
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- */
/*  Main component                                                            */
/* -------------------------------------------------------------------------- */

const TABS: Array<[Tab, string]> = [
  ["formats", "All formats"], ["zones", "World clock"], ["math", "Add / subtract"],
  ["diff", "Difference"], ["custom", "Custom format"], ["code", "Code"],
];

export default function DateTimeConverter() {
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const [input, setInput] = useState(DEFAULT_INPUT);
  const [mode, setMode] = useState<InputMode>("auto");
  const [sourceTz, setSourceTz] = useState("Asia/Kolkata");
  const [targetTz, setTargetTz] = useState("UTC");
  const [order, setOrder] = useState<DateOrder>("dmy");
  const [prefer, setPrefer] = useState<Prefer>("earlier");
  const [live, setLive] = useState(false);
  const [hour12, setHour12] = useState(false);
  const [theme, setTheme] = useState<Theme>("light");
  const [locale, setLocale] = useState("en-US");
  const [pattern, setPattern] = useState(DEFAULT_PATTERN);
  const [compareZones, setCompareZones] = useState<string[]>(DEFAULT_COMPARE);
  const [tab, setTab] = useState<Tab>("formats");
  const [filter, setFilter] = useState("");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [localTz, setLocalTz] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [copied, setCopied] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    setNow(new Date());
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  /* ----- Detect browser zone, load preferences, then apply a shared link ----- */
  useEffect(() => {
    let detected = "UTC";
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz && isValidTimeZone(tz)) detected = canonicalZone(tz);
    } catch {
      // Keep UTC.
    }
    setLocalTz(detected);

    const zone = (v: unknown) => (typeof v === "string" && isValidTimeZone(v) ? canonicalZone(v) : null);
    const isMode = (v: unknown): v is InputMode => MODE_OPTIONS.some(([key]) => key === v);
    let source: string | null = null;
    try {
      const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(OLD_STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Record<string, unknown>;
        if (typeof saved.input === "string" && saved.input.length < 20000) setInput(saved.input);
        if (isMode(saved.mode)) setMode(saved.mode);
        source = zone(saved.source);
        const target = zone(saved.target);
        if (target) setTargetTz(target);
        if (saved.order === "dmy" || saved.order === "mdy") setOrder(saved.order);
        if (typeof saved.hour12 === "boolean") setHour12(saved.hour12);
        if (saved.theme === "dark" || saved.theme === "light") setTheme(saved.theme);
        if (typeof saved.locale === "string" && LOCALES.some(([key]) => key === saved.locale)) setLocale(saved.locale);
        if (typeof saved.pattern === "string") setPattern(saved.pattern);
        if (Array.isArray(saved.compare)) {
          const list = saved.compare.map(zone).filter((z): z is string => z !== null);
          setCompareZones(Array.from(new Set(list)).slice(0, MAX_ZONES));
        }
        if (Array.isArray(saved.history)) {
          setHistory(
            (saved.history as HistoryItem[])
              .filter((i) => i && typeof i.input === "string" && zone(i.source) && isMode(i.mode))
              .slice(0, 8)
          );
        }
      }
    } catch {
      // Ignore unreadable storage.
    }
    setSourceTz(source ?? detected);

    try {
      const params = new URLSearchParams(window.location.search);
      const shared = params.get("dt");
      if (shared && shared.length < 2000) {
        setInput(shared);
        const m = params.get("mode");
        setMode(isMode(m) ? m : "auto");
        const from = zone(params.get("from"));
        const to = zone(params.get("to"));
        if (from) setSourceTz(from);
        if (to) setTargetTz(to);
      }
    } catch {
      // Ignore a malformed link.
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        input, mode, source: sourceTz, target: targetTz, order, hour12, theme, locale, pattern, compare: compareZones, history,
      }));
    } catch {
      // Storage can be unavailable in private browsing.
    }
  }, [loaded, input, mode, sourceTz, targetTz, order, hour12, theme, locale, pattern, compareZones, history]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(""), 3200);
    return () => window.clearTimeout(id);
  }, [notice]);

  useEffect(() => {
    if (!copied) return;
    const id = window.setTimeout(() => setCopied(""), 1400);
    return () => window.clearTimeout(id);
  }, [copied]);

  /* ----- Parsing ----- */
  const options = useMemo<ParseOptions>(() => ({ order, prefer }), [order, prefer]);
  const lines = useMemo(() => input.split(/\r?\n/).map((l) => l.trim()).filter(Boolean), [input]);
  const batch = lines.length > 1 && !live;
  const parsed = useMemo<Parsed>(
    () => (batch ? { ok: false, error: "" } : safeParse(lines[0] ?? "", mode, sourceTz, options)),
    [batch, lines, mode, sourceTz, options]
  );
  const current: Parsed | null = live
    ? now ? { ok: true, date: now, detected: "Live current time", warnings: [], ambiguous: false } : null
    : batch ? null : parsed;
  const resultDate = current && current.ok ? current.date : null;
  const errorText = !live && !batch && lines.length > 0 && !parsed.ok ? parsed.error : "";

  useEffect(() => {
    if (!loaded || live || batch || !parsed.ok) return;
    const text = lines[0];
    if (!text || KEYWORDS.includes(text.toLowerCase())) return;
    const timer = window.setTimeout(() => {
      setHistory((items) =>
        [{ input: text, mode, source: sourceTz }, ...items.filter((i) => !(i.input === text && i.mode === mode && i.source === sourceTz))].slice(0, 8)
      );
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [loaded, live, batch, parsed, lines, mode, sourceTz]);

  /* ----- Derived output ----- */
  const allZones = useMemo(() => listZones([sourceTz, targetTz], localTz), [sourceTz, targetTz, localTz]);
  const nowMs = now ? now.getTime() : null;
  const groups = resultDate ? buildGroups(resultDate, targetTz, locale, hour12, nowMs) : [];
  const snap = resultDate ? snapshot(resultDate, targetTz) : null;
  const needle = filter.trim().toLowerCase();
  const shownGroups = needle
    ? groups.map((g) => ({ ...g, rows: g.rows.filter((r) => `${g.title} ${r.label} ${r.value}`.toLowerCase().includes(needle)) })).filter((g) => g.rows.length)
    : groups;

  const batchRows = useMemo(() => {
    if (!batch) return [];
    return lines.slice(0, MAX_BATCH).map((line) => {
      const r = safeParse(line, mode, sourceTz, options);
      if (!r.ok) return { line, ok: false as const, error: r.error };
      const s = snapshot(r.date, targetTz);
      return {
        line, ok: true as const, detected: r.detected, iso: r.date.toISOString(), local: sqlFormat(s),
        offset: formatOffset(s.offsetMin), unix: String(Math.floor(r.date.getTime() / 1000)), note: r.warnings.join(" "),
      };
    });
  }, [batch, lines, mode, sourceTz, targetTz, options]);
  const batchOk = batchRows.filter((r) => r.ok).length;

  const batchCsv = () => {
    const header = ["Input", "Detected as", "ISO 8601 UTC", `Target time (${targetTz})`, "UTC offset", "Unix seconds", "Note or error"];
    const rows = batchRows.map((r) => (r.ok ? [r.line, r.detected, r.iso, r.local, r.offset, r.unix, r.note] : [r.line, "", "", "", "", "", r.error]));
    return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
  };

  /* ----- Actions ----- */
  const copy = useCallback(async (key: string, text: string) => {
    if (await copyText(text)) {
      setCopied(key);
      setNotice("Copied to clipboard");
    } else {
      setNotice("Copying isn't available in this browser.");
    }
  }, []);

  const applyInstant = (date: Date) => {
    setLive(false);
    setMode("auto");
    setInput(isoWithOffset(date, targetTz));
  };

  async function paste() {
    try {
      const text = await navigator.clipboard.readText();
      if (text) { setInput(text); setLive(false); }
    } catch {
      setNotice("Paste access was blocked. Use Ctrl+V or Cmd+V in the box instead.");
    }
  }

  /** Swaps zones. The input is rewritten with its offset, so the moment never changes. */
  function swapZones() {
    if (resultDate && !live) {
      setMode("auto");
      setInput(isoWithOffset(resultDate, targetTz));
    }
    setSourceTz(targetTz);
    setTargetTz(sourceTz);
  }

  function pickDate(value: string) {
    if (!value) return;
    setLive(false);
    setMode("auto");
    setInput(value.replace("T", " "));
  }

  function toggleLive() {
    if (live && now) setInput(now.toISOString());
    setLive(!live);
  }

  function addZone(zone: string) {
    if (compareZones.includes(zone)) return setNotice(`${zoneLabel(zone)} is already in the list.`);
    if (compareZones.length >= MAX_ZONES) return setNotice(`You can compare up to ${MAX_ZONES} time zones.`);
    setCompareZones([...compareZones, zone]);
  }

  function shareLink() {
    if (!resultDate) return;
    const url = new URL(window.location.href);
    url.search = new URLSearchParams({ dt: resultDate.toISOString(), mode: "auto", from: sourceTz, to: targetTz }).toString();
    copy("share", url.toString());
  }

  function reset() {
    setInput(DEFAULT_INPUT);
    setMode("auto");
    setSourceTz(localTz ?? "UTC");
    setTargetTz("UTC");
    setOrder("dmy");
    setPrefer("earlier");
    setLive(false);
    setHour12(false);
    setLocale("en-US");
    setPattern(DEFAULT_PATTERN);
    setCompareZones(DEFAULT_COMPARE);
    setTab("formats");
    setFilter("");
    setNotice("Tool reset to defaults.");
  }

  /* ----- Keyboard shortcuts ----- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable;
      if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && resultDate) {
        e.preventDefault();
        copy("iso", resultDate.toISOString());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [resultDate, copy]);

  const examples: Array<[string, string]> = [
    ["ISO with offset", "2026-12-05T14:30:00+05:30"],
    ["Unix seconds", "1796481000"],
    ["Milliseconds", "1796481000000"],
    ["Written date", "5 Dec 2026 2:30 PM"],
    ["Tomorrow", "tomorrow"],
    ["Batch", "1796481000\n2026-12-05T14:30:00Z\nMarch 8, 2026 9:00 AM EST\n2026-02-30"],
  ];

  const panelProps = { copied, onCopy: copy };

  /* ---------------------------------------------------------------------- */
  /*  Render                                                                */
  /* ---------------------------------------------------------------------- */

  return (
    <ToolShell title="Date & Time Format Converter" onReset={reset} wide>
      <div className="dtc" data-theme={theme}>
        <section className="dtc-hero">
          <div className="dtc-hero-head">
            <div>
              <span className="dtc-badge"><Icon name="bolt" size={12} /> Pro converter</span>
              <h2>Every date, every zone, <em>one paste.</em></h2>
              <p>Convert dates and timestamps, plan meetings, calculate durations and copy ready-made code. Everything runs in your browser.</p>
            </div>
            <div className="dtc-clock">
              <span>{localTz ? `Your time · ${cityOf(localTz)}` : "Your time"}</span>
              <strong>{now && localTz ? formatPattern(now, localTz, hour12 ? "h:mm:ss A" : "HH:mm:ss") : "--:--:--"}</strong>
              <small>{now ? `Unix ${Math.floor(now.getTime() / 1000)}` : " "}</small>
            </div>
          </div>
        </section>

        <section className="dtc-card dtc-console">
          <div className="dtc-toolbar top">
            <label className="dtc-title" htmlFor="dtc-input">Input</label>
            <div className="dtc-head-actions">
              <button type="button" className={`dtc-btn${live ? " live" : ""}`} aria-pressed={live} onClick={toggleLive}>
                <Icon name="bolt" size={14} />{live ? "Live: on" : "Live"}
              </button>
              <button type="button" className="dtc-btn" onClick={() => { setLive(false); setMode("auto"); setInput(new Date().toISOString()); }}>
                <Icon name="clock" size={14} />Now
              </button>
              <label className="dtc-btn dtc-datepick" title="Pick a date and time, read in the source zone">
                <Icon name="calendar" size={14} />Pick
                <input type="datetime-local" step={1} aria-label="Pick a date and time" onChange={(e) => pickDate(e.target.value)}
                  onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* Picker not available. */ } }} />
              </label>
              <button type="button" className="dtc-btn" onClick={paste} disabled={live}><Icon name="paste" size={14} />Paste</button>
              <button type="button" className="dtc-btn" onClick={() => { setInput(""); inputRef.current?.focus(); }} disabled={live || !input}>
                <Icon name="close" size={14} />Clear
              </button>
              <button type="button" className="dtc-btn icon" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
                aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"} title="Toggle theme">
                <Icon name={theme === "dark" ? "sun" : "moon"} size={15} />
              </button>
            </div>
          </div>

          <textarea ref={inputRef} id="dtc-input" className="dtc-input" rows={Math.min(8, Math.max(2, input.split("\n").length))}
            value={live ? (now ? now.toISOString() : "") : input} readOnly={live} spellCheck={false}
            aria-invalid={Boolean(errorText)} placeholder="2026-12-05T14:30:00Z, 1796481000, 5 Dec 2026 2:30 PM, or one value per line"
            onChange={(e) => setInput(e.target.value)} />

          <div className="dtc-status">
            {current && current.ok && <span className="dtc-tag good"><Icon name="check" size={12} />{current.detected}</span>}
            {batch && <span className="dtc-tag good">Batch mode: {lines.length} lines</span>}
            {errorText && <span className="dtc-tag bad">Can&apos;t read this input</span>}
            <span className="dtc-keys"><kbd>/</kbd> focus <kbd>Ctrl</kbd>+<kbd>Enter</kbd> copy ISO</span>
          </div>

          <div className="dtc-chips">
            <span>Try</span>
            {examples.map(([label, value]) => (
              <button type="button" key={label} onClick={() => { setLive(false); setMode("auto"); setInput(value); }}>{label}</button>
            ))}
          </div>

          <div className="dtc-controls">
            <div className="dtc-field"><span>From (source zone)</span>
              <ZonePicker label="Source time zone" value={sourceTz} zones={allZones} onChange={setSourceTz} />
            </div>
            <button type="button" className="dtc-swap" onClick={swapZones} aria-label="Swap source and target time zones" title="Swap zones, keep the same moment">
              <Icon name="swap" size={17} />
            </button>
            <div className="dtc-field"><span>To (target zone)</span>
              <ZonePicker label="Target time zone" value={targetTz} zones={allZones} onChange={setTargetTz} />
            </div>
            <label className="dtc-field"><span>Input format</span>
              <select className="dtc-control" value={mode} disabled={live} onChange={(e) => setMode(e.target.value as InputMode)}>
                {MODE_OPTIONS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="dtc-field"><span>Numeric dates</span>
              <select className="dtc-control" value={order} onChange={(e) => setOrder(e.target.value as DateOrder)}>
                <option value="dmy">Day / Month / Year</option>
                <option value="mdy">Month / Day / Year</option>
              </select>
            </label>
          </div>
          <p className="dtc-muted">The source zone applies only to values without an offset. Timestamps and values with Z or an offset are already exact.</p>
        </section>

        {errorText && <div className="dtc-alert error" role="alert"><strong>This input can&apos;t be converted. </strong>{errorText}</div>}
        {current && current.ok && current.warnings.map((text) => <div className="dtc-alert warn" role="status" key={text}>{text}</div>)}
        {!live && parsed.ok && parsed.ambiguous && (
          <div className="dtc-toolbar">
            <Segment label="Which occurrence" value={prefer} options={[["earlier", "Earlier moment"], ["later", "Later moment"]]} onChange={setPrefer} />
          </div>
        )}

        {history.length > 0 && (
          <div className="dtc-chips history">
            <span><Icon name="history" size={14} /> Recent</span>
            {history.map((item) => (
              <button type="button" key={`${item.input}|${item.mode}|${item.source}`} title={`${item.input} (${zoneLabel(item.source)})`}
                onClick={() => { setLive(false); setInput(item.input); setMode(item.mode); setSourceTz(canonicalZone(item.source)); }}>
                {item.input.length > 28 ? `${item.input.slice(0, 28)}…` : item.input}
              </button>
            ))}
            <button type="button" className="dtc-link" onClick={() => setHistory([])}>Clear history</button>
          </div>
        )}

        {batch && (
          <section className="dtc-card">
            <SectionHead title="Batch results"
              text={`${batchOk} converted, ${batchRows.length - batchOk} failed, shown in ${zoneLabel(targetTz)}.${lines.length > MAX_BATCH ? ` Only the first ${MAX_BATCH} lines are converted.` : ""}`}>
              <CopyButton id="csv" text={batchCsv()} label="Copy CSV" {...panelProps} />
              <button type="button" className="dtc-btn solid" onClick={() => downloadFile("converted-dates.csv", "﻿" + batchCsv(), "text/csv;charset=utf-8")}>
                <Icon name="download" size={14} />CSV
              </button>
              <button type="button" className="dtc-btn" onClick={() => downloadFile("converted-dates.json", JSON.stringify(batchRows, null, 2), "application/json")}>
                <Icon name="download" size={14} />JSON
              </button>
            </SectionHead>
            <div className="dtc-scroll dtc-table-wrap">
              <table className="dtc-table">
                <thead><tr><th>#</th><th>Input</th><th>Detected as</th><th>ISO 8601 (UTC)</th><th>Target time</th><th>Unix seconds</th></tr></thead>
                <tbody>
                  {batchRows.map((row, i) =>
                    row.ok ? (
                      <tr key={i}>
                        <td>{i + 1}</td><td className="mono">{row.line}</td>
                        <td>{row.detected}{row.note && <small className="note">{row.note}</small>}</td>
                        <td className="mono">{row.iso}</td><td className="mono">{row.local} <small>{row.offset}</small></td><td className="mono">{row.unix}</td>
                      </tr>
                    ) : (
                      <tr key={i} className="bad"><td>{i + 1}</td><td className="mono">{row.line}</td><td colSpan={4}>{row.error}</td></tr>
                    )
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {resultDate && snap && (
          <>
            <section className="dtc-result">
              <div className="dtc-result-main">
                <span className="dtc-result-zone">{zoneLabel(targetTz)}{targetTz === "UTC" ? "" : ` · ${offsetLabel(snap.offsetMin)}`}</span>
                <div className="dtc-result-time">
                  {formatPattern(resultDate, targetTz, hour12 ? "h:mm:ss" : "HH:mm:ss")}
                  {hour12 && <small>{snap.h >= 12 ? "PM" : "AM"}</small>}
                </div>
                <div className="dtc-result-date">{formatPattern(resultDate, targetTz, "dddd, MMMM D, YYYY")}</div>
                <div className="dtc-status">
                  {nowMs !== null && <span className="dtc-tag">{relativeFromNow(resultDate.getTime(), nowMs)}</span>}
                  <span className="dtc-tag">Week {snap.isoWeek}</span>
                  <span className="dtc-tag">Day {snap.doy}</span>
                  <span className="dtc-tag">Q{snap.quarter}</span>
                  {snap.dst && <span className="dtc-tag good">Daylight saving</span>}
                </div>
                <div className="dtc-progress" title="Progress through the year">
                  <div><i style={{ width: `${(snap.doy / (snap.leap ? 366 : 365)) * 100}%` }} /></div>
                  <span>Day {snap.doy} of {snap.leap ? 366 : 365} in {snap.y}</span>
                </div>
              </div>
              <div className="dtc-result-side">
                <Segment label="Clock format" value={hour12 ? "12" : "24"} options={[["24", "24h"], ["12", "12h"]]} onChange={(v) => setHour12(v === "12")} />
                <CopyButton solid id="iso" text={resultDate.toISOString()} label="Copy ISO 8601" {...panelProps} />
                <CopyButton id="unix" text={String(Math.floor(resultDate.getTime() / 1000))} label="Copy Unix seconds" {...panelProps} />
                <button type="button" className="dtc-btn" onClick={shareLink}><Icon name="link" size={14} />Copy share link</button>
                <button type="button" className="dtc-btn" onClick={() => downloadFile("event.ics", buildIcs(resultDate), "text/calendar")}>
                  <Icon name="calendar" size={14} />Add to calendar
                </button>
              </div>
            </section>

            <div className="dtc-tabs" role="tablist" aria-label="Result views">
              {TABS.map(([key, label]) => (
                <button key={key} type="button" role="tab" id={`dtc-tab-${key}`} aria-selected={tab === key} aria-controls="dtc-panel"
                  tabIndex={tab === key ? 0 : -1} className={tab === key ? "active" : ""} onClick={() => setTab(key)}
                  onKeyDown={(e) => {
                    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                    if (!step) return;
                    e.preventDefault();
                    const next = TABS[(TABS.findIndex(([k]) => k === key) + step + TABS.length) % TABS.length][0];
                    setTab(next);
                    document.getElementById(`dtc-tab-${next}`)?.focus();
                  }}>
                  {label}
                </button>
              ))}
            </div>

            <div id="dtc-panel" role="tabpanel" aria-labelledby={`dtc-tab-${tab}`}>
              {tab === "formats" && (
                <section>
                  <SectionHead title="All formats" text={`Shown in ${zoneLabel(targetTz)} unless a label says UTC.`}>
                    <input className="dtc-control small" value={filter} placeholder="Filter formats" aria-label="Filter formats" onChange={(e) => setFilter(e.target.value)} />
                    <label className="dtc-inline">Locale
                      <select value={locale} onChange={(e) => setLocale(e.target.value)}>
                        {LOCALES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                      </select>
                    </label>
                    <CopyButton id="all" label="Copy all" {...panelProps}
                      text={groups.map((g) => `${g.title}\n${g.rows.map((r) => `${r.label}: ${r.value}`).join("\n")}`).join("\n\n")} />
                    <CopyButton id="json" label="Copy JSON" {...panelProps}
                      text={JSON.stringify(Object.fromEntries(groups.map((g) => [g.title, Object.fromEntries(g.rows.map((r) => [r.label, r.value]))])), null, 2)} />
                  </SectionHead>
                  {shownGroups.map((group) => (
                    <div className="dtc-group" key={group.title}>
                      <h4>{group.title}</h4>
                      <div className="dtc-grid">
                        {group.rows.map((row) => {
                          const key = `${group.title}|${row.label}`;
                          return (
                            <div className="dtc-row" key={key}>
                              <div><span>{row.label}</span><code>{row.value}</code></div>
                              <CopyButton iconOnly id={key} text={row.value} label={`Copy ${row.label}`} {...panelProps} />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                  {shownGroups.length === 0 && <div className="dtc-empty">No format matches that filter.</div>}
                </section>
              )}

              {tab === "zones" && (
                <ZonesPanel date={resultDate} targetTz={targetTz} zones={compareZones} allZones={allZones} hour12={hour12} {...panelProps}
                  onAdd={addZone} onRemove={(z) => setCompareZones(compareZones.filter((x) => x !== z))} onMove={setTargetTz} onPick={applyInstant} />
              )}

              {tab === "math" && <MathPanel date={resultDate} tz={targetTz} onUse={applyInstant} {...panelProps} />}

              {tab === "diff" && <DiffPanel date={resultDate} tz={targetTz} sourceTz={sourceTz} options={options} nowMs={nowMs} {...panelProps} />}

              {tab === "custom" && (
                <section>
                  <SectionHead title="Custom format" text="Build your own pattern. Wrap literal words in square brackets, for example [at]." />
                  <div className="dtc-card">
                    <label className="dtc-field"><span>Format pattern</span>
                      <input className="dtc-control mono" value={pattern} spellCheck={false} maxLength={300} onChange={(e) => setPattern(e.target.value)} />
                    </label>
                    <div className="dtc-chips">
                      {PATTERN_PRESETS.map(([label, value]) => (
                        <button type="button" key={label} className={pattern === value ? "active" : ""} onClick={() => setPattern(value)}>{label}</button>
                      ))}
                    </div>
                    <div className="dtc-output">
                      <div><span>Preview</span><strong>{formatPattern(resultDate, targetTz, pattern) || "Enter a pattern"}</strong></div>
                      <CopyButton id="custom" text={formatPattern(resultDate, targetTz, pattern)} {...panelProps} />
                    </div>
                  </div>
                  <div className="dtc-card">
                    <h4>Format tokens <small>Click to append</small></h4>
                    <div className="dtc-tokens">
                      {TOKEN_HELP.map(([token, meaning]) => (
                        <button type="button" key={token} onClick={() => setPattern((p) => `${p}${p ? " " : ""}${token}`.slice(0, 300))}>
                          <code>{token}</code><span>{meaning}</span>
                          <em>{token === "[text]" ? "text" : formatPattern(resultDate, targetTz, token)}</em>
                        </button>
                      ))}
                    </div>
                  </div>
                </section>
              )}

              {tab === "code" && (
                <section>
                  <SectionHead title="Code snippets" text={`Recreate this exact moment in ${zoneLabel(targetTz)}.`} />
                  <div className="dtc-grid">
                    {buildSnippets(resultDate, targetTz).map((s) => (
                      <div className="dtc-code" key={s.title}>
                        <header><strong>{s.title}</strong><CopyButton iconOnly id={`code-${s.title}`} text={s.code} label={`Copy ${s.title} code`} {...panelProps} /></header>
                        <pre><code>{s.code}</code></pre>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </>
        )}

        {!batch && !resultDate && !errorText && <div className="dtc-empty">Enter a date, time or timestamp above to see every format.</div>}

        <div className="dtc-card dtc-info">
          <strong>How values are read</strong>
          <p>Values with Z or a UTC offset, and Unix timestamps, identify one exact moment. Other values are read in the source zone. When clocks move back you can choose the earlier or later moment. Local times skipped when clocks move forward are rejected. Nothing is uploaded.</p>
        </div>

        <div className={`dtc-toast${notice ? " show" : ""}`} role="status" aria-live="polite">{notice}</div>
      </div>

      <style jsx global>{`
        .dtc {
          --accent: #f15a24; --accent-2: #ff8a3d; --accent-soft: #fff1ea; --accent-ink: #c2410c;
          --ink: #121726; --ink-2: #3b4254; --muted: #667085; --line: #e6e8ef; --paper: #ffffff; --wash: #f6f7fa;
          --good: #067a52; --good-bg: #e8f7f0; --bad: #b42318; --bad-bg: #fef3f2; --warn: #8a5a00; --warn-bg: #fff8e8;
          --shadow: 0 1px 2px rgba(16, 24, 40, 0.04), 0 16px 36px -24px rgba(16, 24, 40, 0.28);
          width: 100%; color: var(--ink); color-scheme: light; text-align: left; font-variant-numeric: tabular-nums;
        }
        .dtc[data-theme="dark"] {
          --accent-soft: #3a2218; --accent-ink: #ffb08a;
          --ink: #f2f4f8; --ink-2: #cdd3df; --muted: #98a2b8; --line: #2a3145; --paper: #151a28; --wash: #1d2334;
          --good: #6ee7b7; --good-bg: #10332a; --bad: #fda29b; --bad-bg: #3a1d1f; --warn: #fcd481; --warn-bg: #35290f;
          --shadow: 0 18px 36px -24px rgba(0, 0, 0, 0.8);
          background: #0d111c; padding: 14px; border-radius: 24px; color-scheme: dark;
        }
        .dtc *, .dtc *::before, .dtc *::after { box-sizing: border-box; }
        .dtc button, .dtc select, .dtc input, .dtc textarea { font-family: inherit; }
        .dtc button, .dtc select { cursor: pointer; }
        .dtc button:disabled, .dtc select:disabled { opacity: 0.45; cursor: not-allowed; }
        .dtc :focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        .dtc h2, .dtc h3, .dtc h4, .dtc p { margin: 0; }
        .dtc .mono, .dtc-input, .dtc code, .dtc kbd { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }

        .dtc-hero {
          padding: 30px 30px 62px; border-radius: 22px; color: #fff;
          background:
            radial-gradient(520px 260px at 92% -10%, rgba(241, 90, 36, 0.55), transparent 70%),
            radial-gradient(420px 260px at 0% 120%, rgba(99, 102, 241, 0.38), transparent 70%),
            linear-gradient(135deg, #0d1222, #1a2140);
        }
        .dtc-hero-head { display: flex; justify-content: space-between; align-items: center; gap: 24px; }
        .dtc-badge { display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px; border: 1px solid rgba(255,255,255,0.18); border-radius: 999px; background: rgba(255,255,255,0.08); font-size: 11.5px; font-weight: 700; }
        .dtc .dtc-hero h2 { margin: 14px 0 8px; color: #fff; font-size: clamp(25px, 3.6vw, 36px); line-height: 1.12; letter-spacing: -1px; }
        .dtc-hero h2 em { font-style: normal; color: var(--accent-2); }
        .dtc .dtc-hero p { max-width: 520px; color: rgba(255,255,255,0.7); font-size: 14px; line-height: 1.65; }
        .dtc-clock { flex-shrink: 0; min-width: 220px; padding: 16px 20px; border: 1px solid rgba(255,255,255,0.14); border-radius: 16px; background: rgba(255,255,255,0.07); backdrop-filter: blur(10px); }
        .dtc-clock span, .dtc-clock small { display: block; color: rgba(255,255,255,0.65); font-size: 12px; }
        .dtc-clock strong { display: block; margin: 4px 0; font-size: 29px; letter-spacing: -0.8px; white-space: nowrap; }

        .dtc-card { padding: 20px; margin-top: 14px; border: 1px solid var(--line); border-radius: 18px; background: var(--paper); box-shadow: var(--shadow); }
        .dtc-console { position: relative; margin: -38px 12px 0; }
        .dtc-title { font-size: 14px; font-weight: 700; }
        .dtc-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 12px; }
        .dtc-toolbar.top { justify-content: space-between; margin: 0 0 12px; }
        .dtc-head-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }

        .dtc-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 36px; padding: 0 13px; border: 1px solid var(--line); border-radius: 10px; background: var(--paper); color: var(--ink-2); font-size: 12.5px; font-weight: 600; white-space: nowrap; transition: border-color 0.15s, background 0.15s, transform 0.1s; }
        .dtc-btn:hover:not(:disabled) { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-ink); }
        .dtc-btn:active:not(:disabled) { transform: translateY(1px); }
        .dtc-btn.icon { width: 34px; min-height: 34px; padding: 0; flex-shrink: 0; }
        .dtc-btn.solid, .dtc-btn.solid:hover:not(:disabled) { border-color: transparent; background: linear-gradient(135deg, var(--accent-2), var(--accent)); color: #fff; box-shadow: 0 8px 18px -10px var(--accent); }
        .dtc-btn.done:not(.solid), .dtc-btn.live { border-color: var(--good); background: var(--good-bg); color: var(--good); }
        .dtc-datepick { position: relative; cursor: pointer; }
        .dtc-datepick input { position: absolute; inset: 0; width: 100%; opacity: 0; cursor: pointer; }
        .dtc-link { padding: 0; border: 0; background: none; color: var(--muted); font-size: 12px; font-weight: 600; text-decoration: underline; }

        .dtc-input { display: block; width: 100%; padding: 15px 16px; border: 1.5px solid var(--line); border-radius: 14px; background: var(--wash); color: var(--ink); font-size: 16px; line-height: 1.6; resize: vertical; outline: none; }
        .dtc-input:focus { border-color: var(--accent); box-shadow: 0 0 0 4px rgba(241, 90, 36, 0.15); }
        .dtc-input[aria-invalid="true"] { border-color: var(--bad); }
        .dtc-status { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; margin-top: 11px; }
        .dtc-tag { display: inline-flex; align-items: center; gap: 5px; padding: 4px 11px; border: 1px solid var(--line); border-radius: 999px; background: var(--wash); color: var(--ink-2); font-size: 12px; font-weight: 600; }
        .dtc-tag.good { border-color: transparent; background: var(--good-bg); color: var(--good); }
        .dtc-tag.bad { border-color: transparent; background: var(--bad-bg); color: var(--bad); }
        .dtc-keys { margin-left: auto; color: var(--muted); font-size: 11.5px; }
        .dtc kbd { padding: 1px 5px; border: 1px solid var(--line); border-radius: 5px; background: var(--wash); font-size: 10.5px; }

        .dtc-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; margin-top: 12px; }
        .dtc-chips > span { display: inline-flex; align-items: center; gap: 5px; color: var(--muted); font-size: 12.5px; font-weight: 600; }
        .dtc-chips button:not(.dtc-link) { padding: 6px 12px; border: 1px solid var(--line); border-radius: 999px; background: var(--paper); color: var(--ink-2); font-size: 12px; font-weight: 600; }
        .dtc-chips button:not(.dtc-link):hover, .dtc-chips button.active:not(.dtc-link) { border-color: var(--accent); background: var(--accent-soft); color: var(--accent-ink); }
        .dtc-chips.history { padding: 0 4px; }

        .dtc-controls { display: grid; grid-template-columns: minmax(0,1fr) auto minmax(0,1fr); gap: 12px; align-items: end; margin: 18px 0 12px; padding-top: 18px; border-top: 1px solid var(--line); }
        .dtc-controls > label:nth-of-type(1) { grid-column: 1; }
        .dtc-controls > label:nth-of-type(2) { grid-column: 3; }
        .dtc-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; color: var(--muted); font-size: 12px; font-weight: 700; }
        .dtc-control { width: 100%; height: 44px; padding: 0 12px; border: 1px solid var(--line); border-radius: 11px; background: var(--paper); color: var(--ink); font-size: 13.5px; }
        .dtc-control.small { width: 170px; height: 36px; }
        .dtc-swap { display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; border: 1px solid var(--line); border-radius: 50%; background: var(--wash); color: var(--ink); transition: transform 0.25s; }
        .dtc-swap:hover { transform: rotate(180deg); border-color: var(--accent); color: var(--accent); }
        .dtc-muted { color: var(--muted); font-size: 12px; line-height: 1.6; }
        .dtc .dtc-card > p.dtc-muted { margin-top: 10px; }

        .dtc-picker { position: relative; min-width: 0; }
        .dtc-picker-button { display: flex; align-items: center; justify-content: space-between; gap: 8px; text-align: left; font-weight: 600; }
        .dtc-picker-button span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .dtc-popover { position: absolute; z-index: 40; top: calc(100% + 6px); left: 0; width: 100%; min-width: 260px; max-width: 88vw; overflow: hidden; border: 1px solid var(--line); border-radius: 14px; background: var(--paper); box-shadow: 0 24px 50px -16px rgba(16, 24, 40, 0.35); }
        .dtc-search { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--line); color: var(--muted); }
        .dtc-search input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; color: var(--ink); font-size: 13.5px; }
        .dtc .dtc-search input:focus-visible { outline: none; }
        .dtc-popover ul { max-height: 260px; margin: 0; padding: 6px; overflow-y: auto; list-style: none; }
        .dtc-popover li { display: flex; justify-content: space-between; gap: 12px; margin: 0; padding: 8px 10px; border-radius: 8px; color: var(--ink); font-size: 13px; font-weight: 500; cursor: pointer; }
        .dtc-popover li small { color: var(--muted); white-space: nowrap; }
        .dtc-popover li[data-active="true"] { background: var(--accent-soft); }
        .dtc-popover li[aria-selected="true"] { font-weight: 800; }
        .dtc-popover li.none { color: var(--muted); cursor: default; }

        .dtc-alert { margin-top: 12px; padding: 12px 15px; border-radius: 12px; font-size: 13px; line-height: 1.55; }
        .dtc-alert.error { background: var(--bad-bg); color: var(--bad); }
        .dtc-alert.warn { background: var(--warn-bg); color: var(--warn); }

        .dtc-result { display: flex; justify-content: space-between; gap: 24px; margin-top: 18px; padding: 26px; border: 1px solid var(--line); border-radius: 20px; background: linear-gradient(135deg, var(--paper) 45%, var(--accent-soft)); box-shadow: var(--shadow); }
        .dtc-result-main { flex: 1; min-width: 0; }
        .dtc-result-zone { color: var(--muted); font-size: 13px; font-weight: 700; }
        .dtc-result-time { margin: 8px 0 4px; font-size: clamp(40px, 8vw, 68px); font-weight: 700; line-height: 1; letter-spacing: -2.5px; white-space: nowrap; }
        .dtc-result-time small { margin-left: 9px; color: var(--accent); font-size: 0.3em; letter-spacing: 0; }
        .dtc-result-date { color: var(--ink-2); font-size: 16px; font-weight: 500; }
        .dtc-progress { max-width: 420px; margin-top: 18px; color: var(--muted); font-size: 11.5px; }
        .dtc-progress div { height: 6px; margin-bottom: 6px; overflow: hidden; border-radius: 99px; background: var(--line); }
        .dtc-progress i { display: block; height: 100%; background: linear-gradient(90deg, var(--accent-2), var(--accent)); }
        .dtc-result-side { display: flex; flex-direction: column; gap: 8px; min-width: 190px; }

        .dtc-segment { display: flex; padding: 3px; border: 1px solid var(--line); border-radius: 11px; background: var(--wash); }
        .dtc-segment button { flex: 1; min-height: 30px; padding: 0 12px; border: 0; border-radius: 8px; background: transparent; color: var(--muted); font-size: 12.5px; font-weight: 700; white-space: nowrap; }
        .dtc-segment button.active { background: var(--ink); color: var(--paper); }

        .dtc-tabs { display: flex; gap: 4px; margin-top: 20px; padding: 5px; overflow-x: auto; border: 1px solid var(--line); border-radius: 14px; background: var(--wash); }
        .dtc-tabs button { flex: 1 0 auto; height: 38px; padding: 0 14px; border: 0; border-radius: 10px; background: transparent; color: var(--muted); font-size: 13px; font-weight: 700; white-space: nowrap; }
        .dtc-tabs button.active { background: var(--paper); color: var(--accent-ink); box-shadow: 0 3px 10px -4px rgba(16, 24, 40, 0.25); }
        .dtc-tabs button:focus-visible { outline-offset: -2px; }

        .dtc-section-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-end; gap: 12px; margin: 22px 0 14px; }
        .dtc-card > .dtc-section-head { margin-top: 0; }
        .dtc .dtc-section-head h3 { margin-bottom: 4px; font-size: 19px; letter-spacing: -0.4px; color: var(--ink); }
        .dtc .dtc-section-head p { color: var(--muted); font-size: 13px; }
        .dtc-inline { display: inline-flex; align-items: center; gap: 8px; height: 36px; padding: 0 8px 0 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--paper); color: var(--muted); font-size: 12.5px; font-weight: 700; }
        .dtc-inline select { max-width: 190px; border: 0; background: var(--paper); color: var(--ink); font-size: 12.5px; font-weight: 600; }
        .dtc .dtc-group h4, .dtc .dtc-card h4 { margin-bottom: 11px; color: var(--ink); font-size: 14px; }
        .dtc h4 small { margin-left: 8px; color: var(--muted); font-weight: 500; }
        .dtc-group { margin-top: 20px; }
        .dtc-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
        .dtc-row { display: flex; justify-content: space-between; align-items: center; gap: 12px; min-width: 0; padding: 13px 14px; border: 1px solid var(--line); border-radius: 13px; background: var(--paper); transition: border-color 0.15s, box-shadow 0.15s; }
        .dtc-row:hover { border-color: var(--accent); box-shadow: var(--shadow); }
        .dtc-row > div { min-width: 0; }
        .dtc-row span { display: block; margin-bottom: 5px; color: var(--muted); font-size: 11.5px; font-weight: 700; }
        .dtc-row code { display: block; color: var(--ink); font-size: 13.5px; line-height: 1.5; overflow-wrap: anywhere; background: none; padding: 0; }

        .dtc-add { width: 230px; }
        .dtc-add .dtc-control { height: 36px; }
        .dtc-zone-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; }
        .dtc-zone-card { padding: 15px; border: 1px solid var(--line); border-radius: 16px; background: var(--paper); box-shadow: var(--shadow); }
        .dtc-zone-card.night { background: linear-gradient(145deg, #171d36, #262c50); border-color: #30375c; color: #fff; --muted: #aab3d1; --ink-2: #dce1f2; --line: #3b436b; --paper: #222846; --accent-soft: #3a2a35; --accent-ink: #ffb08a; }
        .dtc-zone-card header { display: flex; justify-content: space-between; align-items: flex-start; }
        .dtc-zone-card header strong, .dtc-zone-card header small { display: block; }
        .dtc-zone-card header small { color: var(--muted); font-size: 11.5px; }
        .dtc-zone-time { margin: 12px 0 2px; font-size: 27px; font-weight: 700; letter-spacing: -0.8px; }
        .dtc-zone-date { color: var(--ink-2); font-size: 12.5px; }
        .dtc-zone-date em { margin-left: 7px; color: var(--accent); font-style: normal; font-weight: 800; }
        .dtc-zone-card footer { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 12px; padding-top: 11px; border-top: 1px solid var(--line); }
        .dtc-zone-card footer span { width: 100%; color: var(--muted); font-size: 12px; }
        .dtc-zone-card footer .dtc-link { margin-right: auto; }

        .dtc-scroll { overflow-x: auto; }
        .dtc-legend { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; margin-bottom: 14px; font-size: 12px; color: var(--muted); }
        .dtc-legend strong { margin-right: auto; color: var(--ink); font-size: 14px; }
        .dtc-legend i { display: inline-block; width: 10px; height: 10px; margin-right: 6px; border-radius: 3px; }
        .dtc .work { background: #bcebd3; color: #075e40; }
        .dtc .edge { background: #ffe6b3; color: #7a4d00; }
        .dtc .sleep { background: #dfe2ee; color: #4b5270; }
        .dtc-plan-row { display: grid; grid-template-columns: 110px minmax(640px, 1fr); gap: 10px; align-items: center; padding: 3px 0; }
        .dtc-plan-row > span { position: sticky; left: 0; z-index: 1; overflow: hidden; padding: 6px 0; background: var(--paper); font-size: 12.5px; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
        .dtc-plan-row > div { display: grid; gap: 2px; }
        .dtc-plan-row button { height: 32px; padding: 0; border: 2px solid transparent; border-radius: 6px; font-size: 11px; font-weight: 700; }
        .dtc-plan-row button.sel { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
        .dtc-plan-row sup { font-size: 7px; }

        .dtc-duration { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 10px; }
        .dtc-duration label span { display: block; margin-bottom: 6px; color: var(--muted); font-size: 12px; font-weight: 700; text-transform: capitalize; }
        .dtc-two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
        .dtc-output { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 14px; margin-top: 16px; padding: 17px 18px; border: 1px solid var(--accent); border-radius: 14px; background: var(--accent-soft); }
        .dtc-output > div:first-child { flex: 1; min-width: 200px; }
        .dtc-output span, .dtc-output small { display: block; color: var(--muted); font-size: 12px; font-weight: 600; }
        .dtc-output strong { display: block; margin: 4px 0; color: var(--accent-ink); font-size: 17px; line-height: 1.45; overflow-wrap: anywhere; }
        .dtc-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-top: 12px; }
        .dtc-stats div { padding: 15px; border-radius: 13px; background: var(--wash); }
        .dtc-stats strong { display: block; font-size: 20px; overflow-wrap: anywhere; }
        .dtc-stats span { color: var(--muted); font-size: 12px; }

        .dtc-tokens { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px 18px; }
        .dtc-tokens button { display: grid; grid-template-columns: 62px minmax(0,1fr) minmax(0,0.9fr); gap: 10px; align-items: baseline; padding: 8px 6px; border: 0; border-bottom: 1px solid var(--line); background: transparent; color: var(--ink-2); font-size: 12.5px; text-align: left; }
        .dtc-tokens button:hover { background: var(--accent-soft); }
        .dtc-tokens code { color: var(--accent-ink); font-weight: 700; background: none; padding: 0; }
        .dtc-tokens span { color: var(--muted); }
        .dtc-tokens em { font-style: normal; font-weight: 600; overflow-wrap: anywhere; }

        .dtc-code { min-width: 0; overflow: hidden; border: 1px solid #283047; border-radius: 14px; background: #101524; color: #e5e9f5; }
        .dtc-code header { display: flex; justify-content: space-between; align-items: center; padding: 9px 10px 9px 15px; border-bottom: 1px solid #283047; font-size: 12.5px; }
        .dtc-code header .dtc-btn { border-color: #36405e; background: transparent; color: #e5e9f5; }
        .dtc-code pre { margin: 0; padding: 14px 15px; overflow-x: auto; background: transparent; color: inherit; font-size: 12px; line-height: 1.7; }
        .dtc-code code { background: none; padding: 0; color: inherit; }

        .dtc-table-wrap { max-height: 460px; overflow: auto; border: 1px solid var(--line); border-radius: 12px; }
        .dtc-table { width: 100%; min-width: 780px; margin: 0; border-collapse: collapse; font-size: 12.5px; }
        .dtc-table th { position: sticky; top: 0; padding: 11px 12px; background: var(--wash); color: var(--muted); text-align: left; white-space: nowrap; }
        .dtc-table td { padding: 10px 12px; border-top: 1px solid var(--line); color: var(--ink-2); vertical-align: top; }
        .dtc-table small { color: var(--muted); }
        .dtc-table small.note { display: block; max-width: 260px; margin-top: 4px; color: var(--warn); }
        .dtc-table tr.bad td { background: var(--bad-bg); color: var(--bad); }

        .dtc-empty { margin-top: 18px; padding: 30px 16px; border: 1.5px dashed var(--line); border-radius: 16px; color: var(--muted); font-size: 13px; text-align: center; }
        .dtc-info { margin-top: 24px; font-size: 13px; }
        .dtc .dtc-info p { margin-top: 6px; color: var(--muted); font-size: 12.5px; line-height: 1.7; }
        .dtc-toast { position: fixed; z-index: 100; left: 50%; bottom: 22px; max-width: calc(100vw - 32px); padding: 11px 18px; border-radius: 999px; background: #121726; color: #fff; font-size: 13px; font-weight: 600; box-shadow: 0 16px 36px -12px rgba(0,0,0,0.5); opacity: 0; visibility: hidden; transform: translate(-50%, 8px); transition: 0.2s; pointer-events: none; }
        .dtc-toast.show { opacity: 1; visibility: visible; transform: translate(-50%, 0); }

        @media (max-width: 900px) {
          .dtc-duration { grid-template-columns: repeat(4, minmax(0, 1fr)); }
        }
        @media (max-width: 720px) {
          .dtc[data-theme="dark"] { padding: 8px; }
          .dtc-hero { padding: 20px 18px 54px; }
          .dtc-hero-head, .dtc-result { flex-direction: column; align-items: stretch; }
          .dtc-console { margin: -36px 4px 0; padding: 14px; }
          .dtc-keys { display: none; }
          .dtc-controls { grid-template-columns: minmax(0, 1fr); }
          .dtc-controls > label:nth-of-type(1), .dtc-controls > label:nth-of-type(2) { grid-column: 1; }
          .dtc-swap { justify-self: center; transform: rotate(90deg); }
          .dtc-swap:hover { transform: rotate(270deg); }
          .dtc-result { padding: 20px; }
          .dtc-grid, .dtc-tokens, .dtc-two { grid-template-columns: minmax(0, 1fr); }
          .dtc-stats, .dtc-duration { grid-template-columns: repeat(2, minmax(0, 1fr)); }
          .dtc-add, .dtc-control.small { width: 100%; }
          .dtc-plan-row { grid-template-columns: 80px minmax(640px, 1fr); }
        }
        @media (prefers-reduced-motion: reduce) {
          .dtc * { transition: none !important; }
        }
      `}</style>
    </ToolShell>
  );
}