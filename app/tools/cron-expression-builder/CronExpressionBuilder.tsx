"use client";

import { useEffect, useMemo, useRef, useState } from "react";

/* ------------------------------------------------------------------ */
/*  Types                                                              */
/* ------------------------------------------------------------------ */

type FieldKey =
  | "second"
  | "minute"
  | "hour"
  | "day"
  | "month"
  | "weekday"
  | "year";

type FieldCount = 5 | 6 | 7;

type CronValues = Record<FieldKey, string>;

type FieldMeta = {
  label: string;
  short: string;
  range: string;
  min: number;
  max: number;
  placeholder: string;
  hint: string;
  chips: string[];
};

type Preset = {
  id: string;
  label: string;
  description: string;
  category: string;
  values: Partial<CronValues>;
};

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const FIELD_META: Record<FieldKey, FieldMeta> = {
  second: {
    label: "Second",
    short: "SEC",
    range: "0–59",
    min: 0,
    max: 59,
    placeholder: "0",
    hint: "0-59",
    chips: ["0", "*", "*/10", "*/30"],
  },
  minute: {
    label: "Minute",
    short: "MIN",
    range: "0–59",
    min: 0,
    max: 59,
    placeholder: "*/5",
    hint: "0-59",
    chips: ["0", "*", "*/5", "*/15", "30"],
  },
  hour: {
    label: "Hour",
    short: "HOUR",
    range: "0–23",
    min: 0,
    max: 23,
    placeholder: "9-17",
    hint: "0-23",
    chips: ["0", "*", "*/2", "9-17", "12"],
  },
  day: {
    label: "Day of month",
    short: "DOM",
    range: "1–31",
    min: 1,
    max: 31,
    placeholder: "1,15",
    hint: "1-31 · L · W",
    chips: ["*", "1", "15", "L", "1-7"],
  },
  month: {
    label: "Month",
    short: "MON",
    range: "1–12",
    min: 1,
    max: 12,
    placeholder: "1-12",
    hint: "1-12 · JAN-DEC",
    chips: ["*", "1", "6", "*/3", "1,7"],
  },
  weekday: {
    label: "Day of week",
    short: "DOW",
    range: "0–7",
    min: 0,
    max: 7,
    placeholder: "1-5",
    hint: "0-7 · SUN-SAT",
    chips: ["*", "1-5", "0,6", "1", "5"],
  },
  year: {
    label: "Year",
    short: "YEAR",
    range: "1970–2099",
    min: 1970,
    max: 2099,
    placeholder: "2026",
    hint: "1970-2099",
    chips: [],
  },
};

const ORDER: Record<FieldCount, FieldKey[]> = {
  5: ["minute", "hour", "day", "month", "weekday"],
  6: ["second", "minute", "hour", "day", "month", "weekday"],
  7: ["second", "minute", "hour", "day", "month", "weekday", "year"],
};

const INITIAL_VALUES: CronValues = {
  second: "0",
  minute: "*",
  hour: "*",
  day: "*",
  month: "*",
  weekday: "*",
  year: "*",
};

const MONTH_SHORT = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
];

const MONTH_LONG = [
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

const DOW_SHORT = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

const DOW_LONG = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const PRESETS: Preset[] = [
  /* Common */
  { id: "c1", label: "Every minute", description: "Runs every single minute", category: "Common", values: { minute: "*", hour: "*" } },
  { id: "c2", label: "Every 5 minutes", description: "Once every 5 minutes", category: "Common", values: { minute: "*/5", hour: "*" } },
  { id: "c3", label: "Every 10 minutes", description: "Once every 10 minutes", category: "Common", values: { minute: "*/10", hour: "*" } },
  { id: "c4", label: "Every 15 minutes", description: "Once every 15 minutes", category: "Common", values: { minute: "*/15", hour: "*" } },
  { id: "c5", label: "Every 30 minutes", description: "Once every 30 minutes", category: "Common", values: { minute: "*/30", hour: "*" } },
  { id: "c6", label: "Every hour", description: "At the start of every hour", category: "Common", values: { minute: "0", hour: "*" } },
  { id: "c7", label: "Every 6 hours", description: "Four times a day", category: "Common", values: { minute: "0", hour: "*/6" } },
  { id: "c8", label: "Every 12 hours", description: "Twice a day", category: "Common", values: { minute: "0", hour: "*/12" } },

  /* Daily */
  { id: "d1", label: "Midnight", description: "Every day at 12:00 AM", category: "Daily", values: { minute: "0", hour: "0" } },
  { id: "d2", label: "6:00 AM", description: "Every day at 6:00 AM", category: "Daily", values: { minute: "0", hour: "6" } },
  { id: "d3", label: "9:00 AM", description: "Every day at 9:00 AM", category: "Daily", values: { minute: "0", hour: "9" } },
  { id: "d4", label: "Noon", description: "Every day at 12:00 PM", category: "Daily", values: { minute: "0", hour: "12" } },
  { id: "d5", label: "6:00 PM", description: "Every day at 6:00 PM", category: "Daily", values: { minute: "0", hour: "18" } },

  /* Weekly */
  { id: "w1", label: "Weekdays at 9 AM", description: "Monday to Friday at 9:00 AM", category: "Weekly", values: { minute: "0", hour: "9", weekday: "1-5" } },
  { id: "w2", label: "Weekends at 10 AM", description: "Saturday and Sunday at 10:00 AM", category: "Weekly", values: { minute: "0", hour: "10", weekday: "0,6" } },
  { id: "w3", label: "Every Monday", description: "Monday at midnight", category: "Weekly", values: { minute: "0", hour: "0", weekday: "1" } },
  { id: "w4", label: "Every Friday 5 PM", description: "Friday at 5:00 PM", category: "Weekly", values: { minute: "0", hour: "17", weekday: "5" } },

  /* Monthly */
  { id: "m1", label: "First day of month", description: "1st at midnight", category: "Monthly", values: { minute: "0", hour: "0", day: "1" } },
  { id: "m2", label: "15th at noon", description: "15th of every month at 12:00 PM", category: "Monthly", values: { minute: "0", hour: "12", day: "15" } },
  { id: "m3", label: "Last day of month", description: "Final day at midnight (Quartz L)", category: "Monthly", values: { minute: "0", hour: "0", day: "L" } },
  { id: "m4", label: "Last weekday of month", description: "Final business day (Quartz LW)", category: "Monthly", values: { minute: "0", hour: "0", day: "LW" } },

  /* Yearly */
  { id: "y1", label: "New Year", description: "January 1 at midnight", category: "Yearly", values: { minute: "0", hour: "0", day: "1", month: "1" } },
  { id: "y2", label: "Quarterly", description: "First day of Jan, Apr, Jul, Oct", category: "Yearly", values: { minute: "0", hour: "0", day: "1", month: "1,4,7,10" } },
  { id: "y3", label: "Christmas", description: "December 25 at midnight", category: "Yearly", values: { minute: "0", hour: "0", day: "25", month: "12" } },
];

/* ------------------------------------------------------------------ */
/*  Token helpers                                                      */
/* ------------------------------------------------------------------ */

function parseToken(raw: string, field: FieldKey): { value: number } | null {
  const token = raw.trim().toUpperCase();
  if (!token) return null;

  if (field === "month") {
    const idx = MONTH_SHORT.indexOf(token);
    if (idx >= 0) return { value: idx + 1 };
  }

  if (field === "weekday") {
    const idx = DOW_SHORT.indexOf(token);
    if (idx >= 0) return { value: idx };
  }

  if (/^\d+$/.test(token)) return { value: Number(token) };

  return null;
}

function isSpecialDayToken(part: string): boolean {
  return (
    part === "L" ||
    part === "LW" ||
    /^\d{1,2}W$/.test(part) ||
    /^([A-Z]{3}|\d)L$/.test(part) ||
    /^([A-Z]{3}|\d)#[1-5]$/.test(part)
  );
}

/* ------------------------------------------------------------------ */
/*  Validation                                                         */
/* ------------------------------------------------------------------ */

function validatePart(field: FieldKey, part: string): string | null {
  const meta = FIELD_META[field];

  if (part === "*") return null;

  if (part === "?") {
    return field === "day" || field === "weekday"
      ? null
      : '"?" is only allowed in day fields';
  }

  if (part === "L") {
    return field === "day" || field === "weekday"
      ? null
      : '"L" is only allowed in day fields';
  }

  if (part === "LW") {
    return field === "day" ? null : '"LW" is only allowed in day of month';
  }

  if (part === "W") return '"W" must follow a day number';

  const wMatch = /^(\d{1,2})W$/.exec(part);
  if (wMatch) {
    if (field !== "day") return '"W" is only allowed in day of month';
    const n = Number(wMatch[1]);
    if (n < 1 || n > 31) return "Day must be between 1 and 31";
    return null;
  }

  const lMatch = /^([A-Z]{3}|\d)L$/.exec(part);
  if (lMatch) {
    if (field !== "weekday") return '"L" suffix is only allowed in day of week';
    const token = parseToken(lMatch[1], field);
    if (!token) return "Invalid day name";
    if (token.value < 0 || token.value > 7) return "Day must be between 0 and 7";
    return null;
  }

  const hashMatch = /^([A-Z]{3}|\d)#(\d)$/.exec(part);
  if (hashMatch) {
    if (field !== "weekday") return '"#" is only allowed in day of week';
    const token = parseToken(hashMatch[1], field);
    if (!token) return "Invalid day name";
    if (token.value < 0 || token.value > 7) return "Day must be between 0 and 7";
    const nth = Number(hashMatch[2]);
    if (nth < 1 || nth > 5) return "Occurrence must be between 1 and 5";
    return null;
  }

  const segments = part.split("/");
  if (segments.length > 2) return "Invalid step expression";

  const base = segments[0];
  const stepRaw = segments[1];

  if (stepRaw !== undefined) {
    if (!/^\d+$/.test(stepRaw)) return "Step must be a number";
    if (Number(stepRaw) < 1) return "Step must be at least 1";
  }

  if (base === "*") return null;

  if (base.includes("-")) {
    const range = base.split("-");
    if (range.length !== 2) return "Invalid range";
    const start = parseToken(range[0], field);
    const end = parseToken(range[1], field);
    if (!start || !end) return "Range must use numbers or names";
    if (start.value < meta.min || end.value > meta.max) {
      return `Range must stay within ${meta.range}`;
    }
    if (start.value > end.value) return "Range start must be ≤ range end";
    return null;
  }

  const single = parseToken(base, field);
  if (!single) return "Use numbers, names, *, ranges, lists or steps";
  if (single.value < meta.min || single.value > meta.max) {
    return `Value must be within ${meta.range}`;
  }

  return null;
}

function validateField(field: FieldKey, raw: string): string | null {
  const value = (raw ?? "").trim().toUpperCase();
  if (!value) return "This field is required";

  const parts = value.split(",");
  if (parts.some((part) => part.trim() === "")) {
    return "Empty item in comma-separated list";
  }

  for (const rawPart of parts) {
    const error = validatePart(field, rawPart.trim());
    if (error) return error;
  }

  return null;
}

/* ------------------------------------------------------------------ */
/*  Matchers (used for next-run calculation)                           */
/* ------------------------------------------------------------------ */

function buildMatcher(field: FieldKey, value: string): (n: number) => boolean {
  const meta = FIELD_META[field];
  const predicates: ((n: number) => boolean)[] = [];

  const parts = value
    .toUpperCase()
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

  for (const part of parts) {
    if (part === "*" || part === "?") return () => true;
    if (isSpecialDayToken(part)) continue;

    const [base, stepRaw] = part.split("/");
    const step = stepRaw ? Math.max(1, Number(stepRaw)) : 1;

    if (base === "*") {
      predicates.push((n) => (n - meta.min) % step === 0);
      continue;
    }

    if (base.includes("-")) {
      const [aRaw, bRaw] = base.split("-");
      const a = parseToken(aRaw, field);
      const b = parseToken(bRaw, field);
      if (!a || !b) continue;
      predicates.push(
        (n) => n >= a.value && n <= b.value && (n - a.value) % step === 0
      );
      continue;
    }

    const single = parseToken(base, field);
    if (!single) continue;

    if (stepRaw) {
      predicates.push(
        (n) => n >= single.value && (n - single.value) % step === 0
      );
    } else {
      predicates.push((n) => n === single.value);
    }
  }

  const matcher = (n: number) => predicates.some((predicate) => predicate(n));

  if (field === "weekday") {
    return (n) => matcher(n) || (n === 0 && matcher(7));
  }

  return matcher;
}

function lastDayOfMonth(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
}

function lastWeekdayOfMonth(date: Date): number {
  const last = lastDayOfMonth(date);
  const weekday = new Date(date.getFullYear(), date.getMonth(), last).getDay();
  if (weekday === 0) return last - 2;
  if (weekday === 6) return last - 1;
  return last;
}

function nearestWeekday(date: Date, target: number): number {
  const last = lastDayOfMonth(date);
  const clamped = Math.min(target, last);
  const weekday = new Date(
    date.getFullYear(),
    date.getMonth(),
    clamped
  ).getDay();

  if (weekday === 6) return clamped === 1 ? 3 : clamped - 1;
  if (weekday === 0) return clamped === last ? clamped - 2 : clamped + 1;
  return clamped;
}

function buildDayOfMonthMatcher(value: string): (date: Date) => boolean {
  const parts = value
    .toUpperCase()
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

  const numericParts = parts.filter((p) => !isSpecialDayToken(p));
  const numericMatcher = numericParts.length
    ? buildMatcher("day", numericParts.join(","))
    : () => false;

  return (date: Date) => {
    const dayNumber = date.getDate();

    for (const part of parts) {
      if (part === "L") {
        if (dayNumber === lastDayOfMonth(date)) return true;
        continue;
      }
      if (part === "LW") {
        if (dayNumber === lastWeekdayOfMonth(date)) return true;
        continue;
      }
      const wMatch = /^(\d{1,2})W$/.exec(part);
      if (wMatch) {
        if (dayNumber === nearestWeekday(date, Number(wMatch[1]))) return true;
        continue;
      }
    }

    return numericMatcher(dayNumber);
  };
}

function buildDayOfWeekMatcher(value: string): (date: Date) => boolean {
  const parts = value
    .toUpperCase()
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

  const specialParts = parts.filter(
    (p) => p === "L" || /^([A-Z]{3}|\d)L$/.test(p) || /^([A-Z]{3}|\d)#[1-5]$/.test(p)
  );
  const normalParts = parts.filter((p) => !specialParts.includes(p));

  const normalMatcher = normalParts.length
    ? buildMatcher("weekday", normalParts.join(","))
    : () => false;

  return (date: Date) => {
    const dow = date.getDay();
    const dayNumber = date.getDate();
    const last = lastDayOfMonth(date);

    for (const part of specialParts) {
      if (part === "L") {
        if (dow === 6) return true;
        continue;
      }

      const lMatch = /^([A-Z]{3}|\d)L$/.exec(part);
      if (lMatch) {
        const token = parseToken(lMatch[1], "weekday");
        if (token && dow === token.value % 7 && dayNumber + 7 > last) return true;
        continue;
      }

      const hashMatch = /^([A-Z]{3}|\d)#(\d)$/.exec(part);
      if (hashMatch) {
        const token = parseToken(hashMatch[1], "weekday");
        const nth = Number(hashMatch[2]);
        if (token && dow === token.value % 7 && Math.ceil(dayNumber / 7) === nth) {
          return true;
        }
      }
    }

    return normalMatcher(dow);
  };
}

/* ------------------------------------------------------------------ */
/*  Next run calculation                                               */
/* ------------------------------------------------------------------ */

function getNextRuns(
  values: CronValues,
  fieldCount: FieldCount,
  count: number,
  from: Date
): Date[] {
  const hasSeconds = fieldCount === 6 || fieldCount === 7;
  const hasYear = fieldCount === 7;

  const secondMatch = hasSeconds
    ? buildMatcher("second", values.second)
    : (n: number) => n === 0;
  const minuteMatch = buildMatcher("minute", values.minute);
  const hourMatch = buildMatcher("hour", values.hour);
  const monthMatch = buildMatcher("month", values.month);
  const yearMatch = hasYear ? buildMatcher("year", values.year) : () => true;

  const domMatch = buildDayOfMonthMatcher(values.day);
  const dowMatch = buildDayOfWeekMatcher(values.weekday);

  const domRestricted = values.day !== "*" && values.day !== "?";
  const dowRestricted = values.weekday !== "*" && values.weekday !== "?";

  const dayMatches = (date: Date) => {
    if (domRestricted && dowRestricted) return domMatch(date) || dowMatch(date);
    if (domRestricted) return domMatch(date);
    if (dowRestricted) return dowMatch(date);
    return true;
  };

  const results: Date[] = [];
  const cursor = new Date(from.getTime());
  cursor.setMilliseconds(0);

  if (hasSeconds) {
    cursor.setSeconds(cursor.getSeconds() + 1, 0);
  } else {
    cursor.setSeconds(0, 0);
    cursor.setMinutes(cursor.getMinutes() + 1);
  }

  const limit = new Date(from.getTime());
  limit.setFullYear(limit.getFullYear() + 5);

  let guard = 0;

  while (results.length < count && cursor <= limit && guard < 300000) {
    guard += 1;

    if (!yearMatch(cursor.getFullYear())) {
      cursor.setFullYear(cursor.getFullYear() + 1, 0, 1);
      cursor.setHours(0, 0, 0, 0);
      continue;
    }

    if (!monthMatch(cursor.getMonth() + 1)) {
      cursor.setMonth(cursor.getMonth() + 1, 1);
      cursor.setHours(0, 0, 0, 0);
      continue;
    }

    if (!dayMatches(cursor)) {
      cursor.setDate(cursor.getDate() + 1);
      cursor.setHours(0, 0, 0, 0);
      continue;
    }

    if (!hourMatch(cursor.getHours())) {
      cursor.setHours(cursor.getHours() + 1, 0, 0, 0);
      continue;
    }

    if (!minuteMatch(cursor.getMinutes())) {
      cursor.setMinutes(cursor.getMinutes() + 1, 0, 0);
      continue;
    }

    if (!secondMatch(cursor.getSeconds())) {
      cursor.setSeconds(cursor.getSeconds() + 1, 0);
      continue;
    }

    results.push(new Date(cursor));

    if (hasSeconds) {
      cursor.setSeconds(cursor.getSeconds() + 1, 0);
    } else {
      cursor.setMinutes(cursor.getMinutes() + 1, 0, 0);
    }
  }

  return results;
}

/* ------------------------------------------------------------------ */
/*  Human readable description                                         */
/* ------------------------------------------------------------------ */

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function ordinal(value: number): string {
  const suffixes = ["th", "st", "nd", "rd"];
  const remainder = value % 100;
  return String(
    value + (suffixes[(remainder - 20) % 10] || suffixes[remainder] || suffixes[0])
  );
}

function dowLong(token: string): string {
  const normalized = token.trim().toUpperCase();
  const idx = DOW_SHORT.indexOf(normalized.slice(0, 3));
  if (idx >= 0) return DOW_LONG[idx];
  const numeric = Number(normalized);
  if (!Number.isNaN(numeric)) return DOW_LONG[numeric % 7];
  return normalized;
}

function describeDayOfMonth(value: string): string {
  const parts = value.toUpperCase().split(",").map((p) => p.trim()).filter(Boolean);

  const phrases = parts.map((part) => {
    if (part === "L") return "the last day of the month";
    if (part === "LW") return "the last weekday of the month";
    const wMatch = /^(\d{1,2})W$/.exec(part);
    if (wMatch) return `the weekday nearest the ${ordinal(Number(wMatch[1]))}`;
    if (/^\*\/\d+$/.test(part)) return `every ${part.slice(2)} days`;
    if (/^\d+-\d+$/.test(part)) {
      const [a, b] = part.split("-");
      return `days ${a} through ${b}`;
    }
    if (/^\d+$/.test(part)) return `the ${ordinal(Number(part))}`;
    return part;
  });

  return `on ${phrases.join(", ")}`;
}

function describeDayOfWeek(value: string): string {
  const parts = value.toUpperCase().split(",").map((p) => p.trim()).filter(Boolean);

  const phrases = parts.map((part) => {
    if (part === "*" || part === "?") return "every day";
    if (part === "L") return "Saturday";
    if (part === "1-5" || part === "MON-FRI") return "Monday through Friday";
    if (part === "0,6" || part === "6,0" || part === "SUN,SAT" || part === "SAT,SUN") {
      return "weekends";
    }

    const lMatch = /^([A-Z]{3}|\d)L$/.exec(part);
    if (lMatch) return `the last ${dowLong(lMatch[1])} of the month`;

    const hashMatch = /^([A-Z]{3}|\d)#(\d)$/.exec(part);
    if (hashMatch) {
      return `the ${ordinal(Number(hashMatch[2]))} ${dowLong(hashMatch[1])}`;
    }

    if (/^([A-Z]{3}|\d)-([A-Z]{3}|\d)$/.test(part)) {
      const [a, b] = part.split("-");
      return `${dowLong(a)} through ${dowLong(b)}`;
    }

    if (/^\*\/\d+$/.test(part)) return `every ${part.slice(2)} days of the week`;

    return dowLong(part);
  });

  return `on ${phrases.join(", ")}`;
}

function describeMonth(value: string): string {
  const parts = value.toUpperCase().split(",").map((p) => p.trim()).filter(Boolean);

  const phrases = parts.map((part) => {
    if (part === "*") return "";
    if (/^\*\/\d+$/.test(part)) return `every ${part.slice(2)} months`;
    if (/^([A-Z]{3}|\d)-([A-Z]{3}|\d)$/.test(part)) {
      const [a, b] = part.split("-");
      const start = parseToken(a, "month");
      const end = parseToken(b, "month");
      if (start && end) {
        return `${MONTH_LONG[start.value - 1]} through ${MONTH_LONG[end.value - 1]}`;
      }
    }
    const token = parseToken(part, "month");
    if (token) return MONTH_LONG[token.value - 1];
    return part;
  });

  const cleaned = phrases.filter(Boolean);
  return cleaned.length ? `in ${cleaned.join(", ")}` : "";
}

function describeExpression(values: CronValues, fieldCount: FieldCount): string {
  const hasSeconds = fieldCount === 6 || fieldCount === 7;
  const hasYear = fieldCount === 7;

  const { second, minute, hour, day, month, weekday, year } = values;

  const minuteAll = minute === "*";
  const hourAll = hour === "*";

  let time = "";

  if (minuteAll && hourAll) {
    time = "Every minute";
  } else if (minuteAll) {
    time = `Every minute during hour ${hour}`;
  } else if (hourAll) {
    if (minute === "0") time = "Every hour";
    else if (/^\*\/\d+$/.test(minute)) time = `Every ${minute.slice(2)} minutes`;
    else if (/^\d+$/.test(minute)) time = `Every hour at minute ${Number(minute)}`;
    else time = `At minute ${minute} of every hour`;
  } else if (/^\d+$/.test(minute)) {
    const m = Number(minute);

    if (/^\d+$/.test(hour)) {
      time = `At ${pad2(Number(hour))}:${pad2(m)}`;
    } else if (/^\*\/\d+$/.test(hour)) {
      time = `Every ${hour.slice(2)} hours at minute ${m}`;
    } else if (/^\d+-\d+$/.test(hour)) {
      const [a, b] = hour.split("-").map(Number);
      time = `Every hour from ${pad2(a)}:${pad2(m)} to ${pad2(b)}:${pad2(m)}`;
    } else {
      const hours = hour.split(",").filter((h) => /^\d+$/.test(h));
      if (hours.length && hours.length === hour.split(",").length) {
        time = `At ${hours.map((h) => `${pad2(Number(h))}:${pad2(m)}`).join(", ")}`;
      } else {
        time = `At minute ${m} past hours ${hour}`;
      }
    }
  } else {
    time = `At minutes ${minute} past hours ${hour}`;
  }

  if (hasSeconds) {
    if (second === "*" && minuteAll && hourAll) {
      time = "Every second";
    } else if (/^\*\/\d+$/.test(second)) {
      time += `, every ${second.slice(2)} seconds`;
    } else if (/^\d+$/.test(second) && second !== "0") {
      time += `, at second ${Number(second)}`;
    }
  }

  const pieces: string[] = [time];

  const domRestricted = day !== "*" && day !== "?";
  const dowRestricted = weekday !== "*" && weekday !== "?";

  if (domRestricted) pieces.push(describeDayOfMonth(day));
  if (dowRestricted) pieces.push(describeDayOfWeek(weekday));

  const monthPhrase = describeMonth(month);
  if (monthPhrase) pieces.push(monthPhrase);

  if (hasYear && year !== "*") pieces.push(`in ${year}`);

  const sentence = pieces.join(" ").replace(/\s+/g, " ").trim();
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

/* ------------------------------------------------------------------ */
/*  Misc                                                               */
/* ------------------------------------------------------------------ */

function formatRun(date: Date, withSeconds: boolean): string {
  const options: Intl.DateTimeFormatOptions = {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  };
  if (withSeconds) options.second = "2-digit";
  return date.toLocaleString(undefined, options);
}

function relativeTime(target: Date, nowMs: number): string {
  const diff = Math.max(0, target.getTime() - nowMs);
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return `in ${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `in ${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `in ${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `in ${days}d ${hours % 24}h`;
}

function randomCronValues(fieldCount: FieldCount): CronValues {
  const pick = (list: string[]) => list[Math.floor(Math.random() * list.length)];

  return {
    second: fieldCount === 5 ? "0" : pick(["0", "0", "*/15", "30"]),
    minute: pick(["0", "*/5", "*/10", "*/15", "30", "*"]),
    hour: pick(["*", "0", "6", "9", "12", "18", "*/6"]),
    day: pick(["*", "*", "1", "15", "L"]),
    month: pick(["*", "*", "*", "1", "6", "1,4,7,10"]),
    weekday: pick(["*", "*", "1-5", "0,6", "1", "5"]),
    year: pick(["*", "*", "*"]),
  };
}

/* ------------------------------------------------------------------ */
/*  Component                                                          */
/* ------------------------------------------------------------------ */

export default function CronExpressionBuilder() {
  const [fieldCount, setFieldCount] = useState<FieldCount>(5);
  const [values, setValues] = useState<CronValues>(INITIAL_VALUES);
  const [copied, setCopied] = useState(false);
  const [activePreset, setActivePreset] = useState("");
  const [presetQuery, setPresetQuery] = useState("");
  const [manual, setManual] = useState("");
  const [manualError, setManualError] = useState("");
  const [nextRuns, setNextRuns] = useState<Date[]>([]);
  const [nowMs, setNowMs] = useState(0);

  const copyTimer = useRef<number | undefined>(undefined);

  const fields = ORDER[fieldCount];
  const hasSeconds = fieldCount === 6 || fieldCount === 7;

  const expression = useMemo(
    () => fields.map((key) => values[key]).join(" "),
    [fields, values]
  );

  const errors = useMemo(() => {
    const result: Partial<Record<FieldKey, string>> = {};
    for (const key of fields) {
      const error = validateField(key, values[key]);
      if (error) result[key] = error;
    }
    return result;
  }, [fields, values]);

  const isValid = Object.keys(errors).length === 0;

  const summary = useMemo(() => {
    if (!isValid) return "Fix the highlighted fields to generate a valid schedule.";
    return describeExpression(values, fieldCount);
  }, [isValid, values, fieldCount]);

  /* live clock ---------------------------------------------------- */
  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  /* next runs ----------------------------------------------------- */
  useEffect(() => {
    if (!isValid) {
      setNextRuns([]);
      return;
    }

    let cancelled = false;

    const compute = () => {
      if (cancelled) return;
      setNextRuns(getNextRuns(values, fieldCount, 6, new Date()));
    };

    compute();
    const id = window.setInterval(compute, 60000);

    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [values, fieldCount, isValid]);

  /* clipboard cleanup --------------------------------------------- */
  useEffect(() => {
    return () => {
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
    };
  }, []);

  /* actions ------------------------------------------------------- */
  function updateField(key: FieldKey, value: string) {
    setValues((current) => ({ ...current, [key]: value }));
    setActivePreset("");
    setCopied(false);
  }

  function applyPreset(preset: Preset) {
    setValues((current) => ({
      ...current,
      second: fieldCount === 5 ? current.second : "0",
      minute: preset.values.minute ?? "*",
      hour: preset.values.hour ?? "*",
      day: preset.values.day ?? "*",
      month: preset.values.month ?? "*",
      weekday: preset.values.weekday ?? "*",
      year: fieldCount === 7 ? "*" : current.year,
    }));
    setActivePreset(preset.id);
    setCopied(false);
    setManualError("");
  }

  function changeFieldCount(next: FieldCount) {
    setFieldCount(next);
    setActivePreset("");
    setCopied(false);
  }

  function loadManualExpression() {
    const raw = manual.trim();

    if (!raw) {
      setManualError("Enter an expression first.");
      return;
    }

    const parts = raw.split(/\s+/);

    if (parts.length < 5 || parts.length > 7) {
      setManualError("Expected 5, 6 or 7 space-separated fields.");
      return;
    }

    const nextCount = parts.length as FieldCount;
    const order = ORDER[nextCount];
    const nextValues: CronValues = { ...INITIAL_VALUES };
    const collectedErrors: string[] = [];

    order.forEach((key, index) => {
      nextValues[key] = parts[index];
      const error = validateField(key, parts[index]);
      if (error) collectedErrors.push(`${FIELD_META[key].label}: ${error}`);
    });

    if (collectedErrors.length) {
      setManualError(collectedErrors[0]);
      return;
    }

    setValues(nextValues);
    setFieldCount(nextCount);
    setActivePreset("");
    setManual("");
    setManualError("");
    setCopied(false);
  }

  async function copyExpression() {
    if (!isValid) return;

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(expression);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = expression;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }

      setCopied(true);
      if (copyTimer.current) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => setCopied(false), 1900);
    } catch {
      setCopied(false);
    }
  }

  function resetBuilder() {
    setValues({ ...INITIAL_VALUES });
    setFieldCount(5);
    setActivePreset("");
    setCopied(false);
    setManual("");
    setManualError("");
  }

  function randomize() {
    setValues(randomCronValues(fieldCount));
    setActivePreset("");
    setCopied(false);
    setManualError("");
  }

  /* preset filtering ---------------------------------------------- */
  const groupedPresets = useMemo(() => {
    const query = presetQuery.trim().toLowerCase();

    const filtered = query
      ? PRESETS.filter((preset) =>
          `${preset.label} ${preset.description} ${preset.category}`
            .toLowerCase()
            .includes(query)
        )
      : PRESETS;

    const map = new Map<string, Preset[]>();
    filtered.forEach((preset) => {
      const bucket = map.get(preset.category) ?? [];
      bucket.push(preset);
      map.set(preset.category, bucket);
    });

    return Array.from(map.entries());
  }, [presetQuery]);

  /* ---------------------------------------------------------------- */
  /*  Render                                                          */
  /* ---------------------------------------------------------------- */

  return (
    <div className="cron-tool">
      {/* HERO ------------------------------------------------------- */}
      <header className="cron-hero">
        <div className="cron-hero-content">
          <span className="cron-hero-badge">CRON SCHEDULE STUDIO</span>
          <h2>Build production-ready cron expressions</h2>
          <p>
            Compose, validate and preview schedules with seconds, years and
            Quartz-style modifiers. See the next executions before you ship.
          </p>
          <div className="cron-hero-stats">
            <div>
              <strong>7</strong>
              <span>fields supported</span>
            </div>
            <div>
              <strong>{PRESETS.length}</strong>
              <span>ready presets</span>
            </div>
            <div>
              <strong>Live</strong>
              <span>next-run preview</span>
            </div>
          </div>
        </div>
      </header>

      <div className="cron-layout">
        {/* LEFT COLUMN -------------------------------------------- */}
        <div className="cron-column">
          {/* Format */}
          <section className="cron-card">
            <div className="cron-card-head">
              <h3>Expression format</h3>
              <p>Choose how many fields your scheduler expects.</p>
            </div>

            <div className="cron-segmented" role="tablist" aria-label="Expression format">
              {([5, 6, 7] as FieldCount[]).map((count) => (
                <button
                  key={count}
                  type="button"
                  role="tab"
                  aria-selected={fieldCount === count}
                  className={`cron-seg-btn ${fieldCount === count ? "active" : ""}`}
                  onClick={() => changeFieldCount(count)}
                >
                  <strong>{count} fields</strong>
                  <small>
                    {count === 5
                      ? "minute → weekday"
                      : count === 6
                      ? "second → weekday"
                      : "second → year"}
                  </small>
                </button>
              ))}
            </div>
          </section>

          {/* Fields */}
          <section className="cron-card">
            <div className="cron-card-head">
              <h3>Build your schedule</h3>
              <p>
                Use numbers, <code>*</code>, ranges, lists, steps and day
                modifiers.
              </p>
            </div>

            <div className="cron-fields-grid">
              {fields.map((key) => {
                const meta = FIELD_META[key];
                const error = errors[key];

                return (
                  <div className="cron-field" key={key}>
                    <div className="cron-field-top">
                      <label htmlFor={`cron-${key}`}>{meta.label}</label>
                      <span className="cron-field-range">{meta.range}</span>
                    </div>

                    <input
                      id={`cron-${key}`}
                      className={`cron-input ${error ? "invalid" : ""}`}
                      type="text"
                      spellCheck={false}
                      autoComplete="off"
                      value={values[key]}
                      placeholder={meta.placeholder}
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? `cron-${key}-error` : undefined}
                      onChange={(event) => updateField(key, event.target.value)}
                    />

                    {meta.chips.length > 0 && (
                      <div className="cron-chips">
                        {meta.chips.map((chip) => (
                          <button
                            key={chip}
                            type="button"
                            className={`cron-chip ${
                              values[key] === chip ? "active" : ""
                            }`}
                            onClick={() => updateField(key, chip)}
                          >
                            {chip}
                          </button>
                        ))}
                      </div>
                    )}

                    {error && (
                      <p className="cron-field-error" id={`cron-${key}-error`}>
                        {error}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <details className="cron-legend">
              <summary>Supported syntax reference</summary>
              <div className="cron-legend-grid">
                <span><code>*</code> every value</span>
                <span><code>?</code> no specific value</span>
                <span><code>*/5</code> every 5 units</span>
                <span><code>1-5</code> range</span>
                <span><code>1,3,5</code> list</span>
                <span><code>1-10/2</code> range with step</span>
                <span><code>5/15</code> start at 5, step 15</span>
                <span><code>L</code> last day of month</span>
                <span><code>LW</code> last weekday</span>
                <span><code>15W</code> nearest weekday to 15</span>
                <span><code>5L</code> last Friday</span>
                <span><code>5#2</code> second Friday</span>
                <span><code>MON-FRI</code> name ranges</span>
                <span><code>JAN</code> month names</span>
              </div>
            </details>
          </section>

          {/* Presets */}
          <section className="cron-card">
            <div className="cron-card-head cron-card-head-row">
              <div>
                <h3>Quick presets</h3>
                <p>Start from a battle-tested schedule.</p>
              </div>
              <input
                className="cron-search"
                type="search"
                value={presetQuery}
                placeholder="Search presets…"
                aria-label="Search presets"
                onChange={(event) => setPresetQuery(event.target.value)}
              />
            </div>

            {groupedPresets.length === 0 && (
              <p className="cron-empty">No presets match “{presetQuery}”.</p>
            )}

            {groupedPresets.map(([category, items]) => (
              <div className="cron-preset-group" key={category}>
                <h4 className="cron-preset-title">{category}</h4>
                <div className="cron-presets">
                  {items.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className={`cron-preset ${
                        activePreset === preset.id ? "active" : ""
                      }`}
                      onClick={() => applyPreset(preset)}
                    >
                      <span>{preset.label}</span>
                      <small>{preset.description}</small>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </section>

          {/* Import */}
          <section className="cron-card">
            <div className="cron-card-head">
              <h3>Import an existing expression</h3>
              <p>Paste a 5, 6 or 7 field expression to load it instantly.</p>
            </div>

            <div className="cron-input-row">
              <input
                className={`cron-input cron-input-mono ${
                  manualError ? "invalid" : ""
                }`}
                type="text"
                value={manual}
                placeholder="*/5 * * * *"
                aria-label="Existing cron expression"
                onChange={(event) => {
                  setManual(event.target.value);
                  setManualError("");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") loadManualExpression();
                }}
              />
              <button
                type="button"
                className="cron-btn cron-btn-primary"
                onClick={loadManualExpression}
                disabled={!manual.trim()}
              >
                Load
              </button>
            </div>

            {manualError && <p className="cron-field-error">{manualError}</p>}

            <p className="cron-note">
              The field count is detected automatically. Invalid expressions are
              never loaded.
            </p>
          </section>
        </div>

        {/* RIGHT COLUMN ------------------------------------------- */}
        <aside className="cron-column cron-side">
          <section className="cron-result">
            <div className="cron-result-head">
              <div>
                <span className="cron-eyebrow">GENERATED EXPRESSION</span>
                <h3>Your schedule</h3>
              </div>
              <span className={`cron-status ${isValid ? "valid" : "invalid"}`}>
                {isValid ? "Valid" : "Needs fixing"}
              </span>
            </div>

            <div className={`cron-expr ${isValid ? "" : "has-error"}`}>
              {fields.map((key) => (
                <div className="cron-token" key={key}>
                  <code>{values[key] || "—"}</code>
                  <span>{FIELD_META[key].short}</span>
                </div>
              ))}
            </div>

            <button
              type="button"
              className={`cron-btn cron-btn-primary cron-copy ${copied ? "copied" : ""}`}
              onClick={copyExpression}
              disabled={!isValid}
            >
              {copied ? "Copied to clipboard ✓" : "Copy expression"}
            </button>

            <div className="cron-summary" aria-live="polite">
              <strong>Human-readable</strong>
              <p>{summary}</p>
            </div>

            <div className="cron-next">
              <div className="cron-next-head">
                <strong>Next executions</strong>
                <span>local time</span>
              </div>

              {!isValid ? (
                <p className="cron-empty">Fix the expression to preview runs.</p>
              ) : nextRuns.length === 0 ? (
                <p className="cron-empty">No runs found within the next 5 years.</p>
              ) : (
                <ul className="cron-runs">
                  {nextRuns.map((run, index) => (
                    <li key={`${run.getTime()}-${index}`}>
                      <span className="cron-run-index">{index + 1}</span>
                      <span className="cron-run-date">
                        {formatRun(run, hasSeconds)}
                      </span>
                      <span className="cron-run-rel">
                        {nowMs ? relativeTime(run, nowMs) : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="cron-actions">
              <button
                type="button"
                className="cron-btn cron-btn-ghost"
                onClick={randomize}
              >
                Surprise me
              </button>
              <button
                type="button"
                className="cron-btn cron-btn-ghost"
                onClick={resetBuilder}
              >
                Reset
              </button>
            </div>
          </section>
        </aside>
      </div>

      <style jsx>{`
        .cron-tool {
          --cron-primary: #ff5a1f;
          --cron-primary-2: #e64a14;
          --cron-primary-soft: rgba(255, 90, 31, 0.08);
          --cron-primary-ring: rgba(255, 90, 31, 0.24);
          --cron-surface: #ffffff;
          --cron-surface-2: #f7f9fc;
          --cron-surface-3: #eef2f8;
          --cron-border: #e6eaf1;
          --cron-text: #0f172a;
          --cron-muted: #64748b;
          --cron-danger: #dc2626;
          --cron-danger-soft: rgba(220, 38, 38, 0.08);
          --cron-success: #15803d;
          --cron-success-soft: rgba(22, 163, 74, 0.12);
          --cron-radius: 18px;
          --cron-shadow: 0 1px 2px rgba(15, 23, 42, 0.04),
            0 16px 32px -24px rgba(15, 23, 42, 0.45);
          --cron-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas,
            "Liberation Mono", monospace;

          display: flex;
          flex-direction: column;
          gap: 20px;
          width: 100%;
          color: var(--cron-text);
          font-family: inherit;
          line-height: 1.5;
        }

        .cron-tool *,
        .cron-tool *::before,
        .cron-tool *::after {
          box-sizing: border-box;
        }

        /* ---------------- HERO ---------------- */

        .cron-hero {
          position: relative;
          overflow: hidden;
          border-radius: 24px;
          padding: 32px 28px;
          background: linear-gradient(135deg, #ff5a1f 0%, #e64a14 62%, #c93d0f 100%);
          color: #ffffff;
          box-shadow: 0 24px 48px -28px rgba(230, 74, 20, 0.9);
        }

        .cron-hero::before {
          content: "";
          position: absolute;
          top: -45%;
          right: -8%;
          width: 340px;
          height: 340px;
          border-radius: 50%;
          background: radial-gradient(circle, rgba(255, 255, 255, 0.32), transparent 66%);
          pointer-events: none;
        }

        .cron-hero::after {
          content: "";
          position: absolute;
          bottom: -60%;
          left: -6%;
          width: 280px;
          height: 280px;
          border-radius: 50%;
          background: radial-gradient(circle, rgba(255, 255, 255, 0.16), transparent 68%);
          pointer-events: none;
        }

        .cron-hero-content {
          position: relative;
          z-index: 1;
          max-width: 720px;
        }

        .cron-hero-content h2{
            color: #fff;
        }

        .cron-hero-badge {
          display: inline-block;
          padding: 5px 11px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.18);
          border: 1px solid rgba(255, 255, 255, 0.32);
          font-size: 10.5px;
          font-weight: 800;
          letter-spacing: 1.4px;
          margin-bottom: 14px;
        }

        .cron-hero h2 {
          margin: 0 0 10px;
          font-size: clamp(22px, 3.6vw, 32px);
          font-weight: 850;
          letter-spacing: -0.4px;
          line-height: 1.2;
        }

        .cron-hero p {
          margin: 0;
          max-width: 560px;
          font-size: 14px;
          line-height: 1.65;
          color: rgba(255, 255, 255, 0.9);
        }

        .cron-hero-stats {
          display: flex;
          flex-wrap: wrap;
          gap: 10px;
          margin-top: 22px;
        }

        .cron-hero-stats > div {
          display: flex;
          flex-direction: column;
          gap: 2px;
          padding: 10px 16px;
          border-radius: 12px;
          background: rgba(255, 255, 255, 0.14);
          border: 1px solid rgba(255, 255, 255, 0.22);
          backdrop-filter: blur(6px);
        }

        .cron-hero-stats strong {
          font-size: 16px;
          font-weight: 850;
        }

        .cron-hero-stats span {
          font-size: 10.5px;
          letter-spacing: 0.4px;
          color: rgba(255, 255, 255, 0.82);
        }

        /* ---------------- LAYOUT ---------------- */

        .cron-layout {
          display: grid;
          grid-template-columns: minmax(0, 1.12fr) minmax(0, 0.88fr);
          gap: 20px;
          align-items: start;
        }

        .cron-column {
          display: flex;
          flex-direction: column;
          gap: 20px;
          min-width: 0;
        }

        .cron-side {
          position: sticky;
          top: 16px;
        }

        /* ---------------- CARD ---------------- */

        .cron-card {
          padding: 22px;
          border: 1px solid var(--cron-border);
          border-radius: var(--cron-radius);
          background: var(--cron-surface);
          box-shadow: var(--cron-shadow);
        }

        .cron-card-head {
          margin-bottom: 16px;
        }

        .cron-card-head-row {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 14px;
          flex-wrap: wrap;
        }

        .cron-card-head h3 {
          margin: 0 0 4px;
          font-size: 16px;
          font-weight: 800;
          letter-spacing: -0.2px;
        }

        .cron-card-head p {
          margin: 0;
          font-size: 12.5px;
          color: var(--cron-muted);
          line-height: 1.55;
        }

        .cron-card-head code {
          font-family: var(--cron-mono);
          color: var(--cron-primary-2);
          font-weight: 700;
        }

        /* ---------------- SEGMENTED ---------------- */

        .cron-segmented {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 8px;
          padding: 6px;
          border-radius: 14px;
          background: var(--cron-surface-2);
          border: 1px solid var(--cron-border);
        }

        .cron-seg-btn {
          display: flex;
          flex-direction: column;
          gap: 2px;
          padding: 10px 8px;
          border: 1px solid transparent;
          border-radius: 10px;
          background: transparent;
          color: var(--cron-muted);
          cursor: pointer;
          transition: all 0.16s ease;
          font-family: inherit;
          text-align: center;
        }

        .cron-seg-btn:hover {
          color: var(--cron-text);
          background: rgba(255, 90, 31, 0.06);
        }

        .cron-seg-btn strong {
          font-size: 13px;
          font-weight: 800;
        }

        .cron-seg-btn small {
          font-size: 10px;
          letter-spacing: 0.2px;
        }

        .cron-seg-btn.active {
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          border-color: transparent;
          color: #ffffff;
          box-shadow: 0 8px 18px -10px rgba(230, 74, 20, 0.95);
        }

        .cron-seg-btn.active small {
          color: rgba(255, 255, 255, 0.86);
        }

        /* ---------------- FIELDS ---------------- */

        .cron-fields-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(148px, 1fr));
          gap: 14px;
        }

        .cron-field {
          min-width: 0;
        }

        .cron-field-top {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          gap: 6px;
          margin-bottom: 6px;
        }

        .cron-field-top label {
          font-size: 12px;
          font-weight: 800;
          letter-spacing: -0.1px;
        }

        .cron-field-range {
          font-size: 10px;
          color: var(--cron-muted);
          white-space: nowrap;
        }

        .cron-input {
          width: 100%;
          min-width: 0;
          padding: 10px 12px;
          border: 1px solid var(--cron-border);
          border-radius: 10px;
          background: var(--cron-surface-2);
          color: var(--cron-text);
          font-family: var(--cron-mono);
          font-size: 14px;
          font-weight: 650;
          outline: none;
          transition: border-color 0.16s ease, box-shadow 0.16s ease,
            background 0.16s ease;
        }

        .cron-input::placeholder {
          color: var(--cron-muted);
          opacity: 0.6;
          font-weight: 400;
        }

        .cron-input:focus {
          border-color: var(--cron-primary);
          background: var(--cron-surface);
          box-shadow: 0 0 0 3px var(--cron-primary-ring);
        }

        .cron-input.invalid {
          border-color: var(--cron-danger);
          background: var(--cron-danger-soft);
        }

        .cron-input.invalid:focus {
          box-shadow: 0 0 0 3px rgba(220, 38, 38, 0.18);
        }

        .cron-input-mono {
          font-family: var(--cron-mono);
        }

        .cron-chips {
          display: flex;
          flex-wrap: wrap;
          gap: 5px;
          margin-top: 7px;
        }

        .cron-chip {
          padding: 3px 8px;
          border: 1px solid var(--cron-border);
          border-radius: 999px;
          background: var(--cron-surface);
          color: var(--cron-muted);
          font-family: var(--cron-mono);
          font-size: 10.5px;
          font-weight: 700;
          cursor: pointer;
          transition: all 0.14s ease;
        }

        .cron-chip:hover {
          border-color: var(--cron-primary);
          color: var(--cron-primary-2);
          background: var(--cron-primary-soft);
        }

        .cron-chip.active {
          border-color: var(--cron-primary);
          background: var(--cron-primary-soft);
          color: var(--cron-primary-2);
        }

        .cron-field-error {
          margin: 7px 0 0;
          color: var(--cron-danger);
          font-size: 11px;
          font-weight: 600;
          line-height: 1.4;
        }

        /* ---------------- LEGEND ---------------- */

        .cron-legend {
          margin-top: 18px;
          padding: 12px 14px;
          border: 1px dashed var(--cron-border);
          border-radius: 12px;
          background: var(--cron-surface-2);
        }

        .cron-legend summary {
          cursor: pointer;
          font-size: 12px;
          font-weight: 800;
          color: var(--cron-primary-2);
          list-style: none;
          user-select: none;
        }

        .cron-legend summary::-webkit-details-marker {
          display: none;
        }

        .cron-legend summary::before {
          content: "▸ ";
          display: inline-block;
          transition: transform 0.16s ease;
        }

        .cron-legend[open] summary::before {
          content: "▾ ";
        }

        .cron-legend-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(148px, 1fr));
          gap: 8px 14px;
          margin-top: 12px;
        }

        .cron-legend-grid span {
          display: flex;
          align-items: center;
          gap: 7px;
          font-size: 11px;
          color: var(--cron-muted);
        }

        .cron-legend-grid code {
          padding: 1px 6px;
          border-radius: 5px;
          background: var(--cron-primary-soft);
          color: var(--cron-primary-2);
          font-family: var(--cron-mono);
          font-size: 11px;
          font-weight: 800;
        }

        /* ---------------- PRESETS ---------------- */

        .cron-search {
          min-width: 180px;
          padding: 8px 12px;
          border: 1px solid var(--cron-border);
          border-radius: 9px;
          background: var(--cron-surface-2);
          color: var(--cron-text);
          font-family: inherit;
          font-size: 12.5px;
          outline: none;
          transition: border-color 0.16s ease, box-shadow 0.16s ease;
        }

        .cron-search:focus {
          border-color: var(--cron-primary);
          box-shadow: 0 0 0 3px var(--cron-primary-ring);
        }

        .cron-preset-group + .cron-preset-group {
          margin-top: 16px;
        }

        .cron-preset-title {
          margin: 0 0 8px;
          font-size: 10.5px;
          font-weight: 850;
          letter-spacing: 1.1px;
          text-transform: uppercase;
          color: var(--cron-muted);
        }

        .cron-presets {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(168px, 1fr));
          gap: 9px;
        }

        .cron-preset {
          display: flex;
          flex-direction: column;
          gap: 4px;
          padding: 12px;
          border: 1px solid var(--cron-border);
          border-radius: 11px;
          background: var(--cron-surface-2);
          color: inherit;
          font-family: inherit;
          text-align: left;
          cursor: pointer;
          transition: all 0.15s ease;
        }

        .cron-preset:hover {
          border-color: var(--cron-primary);
          background: var(--cron-primary-soft);
          transform: translateY(-1px);
        }

        .cron-preset.active {
          border-color: var(--cron-primary);
          background: var(--cron-primary-soft);
          box-shadow: inset 0 0 0 1px var(--cron-primary);
        }

        .cron-preset span {
          font-size: 12.5px;
          font-weight: 800;
          color: var(--cron-text);
        }

        .cron-preset small {
          font-size: 10.5px;
          color: var(--cron-muted);
          line-height: 1.45;
        }

        .cron-empty {
          margin: 8px 0 0;
          font-size: 12px;
          color: var(--cron-muted);
        }

        /* ---------------- INPUT ROW ---------------- */

        .cron-input-row {
          display: flex;
          gap: 10px;
          align-items: center;
        }

        .cron-input-row .cron-input {
          flex: 1;
        }

        .cron-note {
          margin: 10px 0 0;
          font-size: 11px;
          color: var(--cron-muted);
          line-height: 1.5;
        }

        /* ---------------- BUTTONS ---------------- */

        .cron-btn {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 6px;
          padding: 11px 18px;
          border-radius: 10px;
          border: 1px solid transparent;
          font-family: inherit;
          font-size: 13px;
          font-weight: 800;
          cursor: pointer;
          transition: all 0.16s ease;
          white-space: nowrap;
        }

        .cron-btn:disabled {
          opacity: 0.45;
          cursor: not-allowed;
        }

        .cron-btn-primary {
          background: linear-gradient(135deg, #ff5a1f, #e64a14);
          color: #ffffff;
          box-shadow: 0 10px 22px -14px rgba(230, 74, 20, 1);
        }

        .cron-btn-primary:not(:disabled):hover {
          transform: translateY(-1px);
          box-shadow: 0 14px 26px -14px rgba(230, 74, 20, 1);
        }

        .cron-btn-primary:not(:disabled):active {
          transform: translateY(0);
        }

        .cron-btn-ghost {
          background: var(--cron-surface-2);
          border-color: var(--cron-border);
          color: var(--cron-text);
        }

        .cron-btn-ghost:hover {
          border-color: var(--cron-primary);
          color: var(--cron-primary-2);
          background: var(--cron-primary-soft);
        }

        /* ---------------- RESULT ---------------- */

        .cron-result {
          padding: 22px;
          border: 1px solid var(--cron-border);
          border-radius: var(--cron-radius);
          background: var(--cron-surface);
          box-shadow: var(--cron-shadow);
        }

        .cron-result-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin-bottom: 14px;
        }

        .cron-eyebrow {
          display: inline-block;
          font-size: 10px;
          font-weight: 850;
          letter-spacing: 1.3px;
          color: var(--cron-primary);
          margin-bottom: 4px;
        }

        .cron-result-head h3 {
          margin: 0;
          font-size: 16px;
          font-weight: 800;
        }

        .cron-status {
          padding: 6px 12px;
          border-radius: 999px;
          font-size: 10.5px;
          font-weight: 850;
          letter-spacing: 0.4px;
          white-space: nowrap;
        }

        .cron-status.valid {
          color: var(--cron-success);
          background: var(--cron-success-soft);
        }

        .cron-status.invalid {
          color: var(--cron-danger);
          background: var(--cron-danger-soft);
        }

        .cron-expr {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
          padding: 14px;
          border-radius: 13px;
          border: 1px solid var(--cron-border);
          background: var(--cron-surface-2);
        }

        .cron-expr.has-error {
          border-color: rgba(220, 38, 38, 0.4);
          background: var(--cron-danger-soft);
        }

        .cron-token {
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 3px;
          padding: 8px 12px;
          min-width: 52px;
          border-radius: 9px;
          border: 1px solid rgba(255, 90, 31, 0.22);
          background: var(--cron-surface);
        }

        .cron-token code {
          font-family: var(--cron-mono);
          font-size: 14px;
          font-weight: 800;
          color: var(--cron-primary-2);
          overflow-wrap: anywhere;
          text-align: center;
        }

        .cron-token span {
          font-size: 8.5px;
          font-weight: 850;
          letter-spacing: 1px;
          color: var(--cron-muted);
        }

        .cron-copy {
          width: 100%;
          margin-top: 14px;
        }

        .cron-copy.copied {
          background: linear-gradient(135deg, #16a34a, #15803d);
          box-shadow: 0 10px 22px -14px rgba(22, 163, 74, 1);
        }

        .cron-summary {
          margin-top: 14px;
          padding: 14px;
          border-radius: 12px;
          background: var(--cron-surface-2);
          border: 1px solid var(--cron-border);
        }

        .cron-summary strong {
          display: block;
          font-size: 11px;
          font-weight: 850;
          letter-spacing: 0.6px;
          text-transform: uppercase;
          color: var(--cron-muted);
          margin-bottom: 5px;
        }

        .cron-summary p {
          margin: 0;
          font-size: 13px;
          line-height: 1.6;
          color: var(--cron-text);
          overflow-wrap: anywhere;
        }

        /* ---------------- NEXT RUNS ---------------- */

        .cron-next {
          margin-top: 14px;
        }

        .cron-next-head {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          gap: 10px;
          margin-bottom: 8px;
        }

        .cron-next-head strong {
          font-size: 12px;
          font-weight: 850;
        }

        .cron-next-head span {
          font-size: 10px;
          letter-spacing: 0.5px;
          text-transform: uppercase;
          color: var(--cron-muted);
        }

        .cron-runs {
          display: flex;
          flex-direction: column;
          gap: 6px;
          margin: 0;
          padding: 0;
          list-style: none;
          max-height: 262px;
          overflow-y: auto;
        }

        .cron-runs li {
          display: flex;
          align-items: center;
          gap: 10px;
          padding: 9px 11px;
          border-radius: 10px;
          border: 1px solid var(--cron-border);
          background: var(--cron-surface-2);
        }

        .cron-run-index {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 20px;
          height: 20px;
          flex-shrink: 0;
          border-radius: 50%;
          background: var(--cron-primary-soft);
          color: var(--cron-primary-2);
          font-size: 10px;
          font-weight: 850;
        }

        .cron-run-date {
          flex: 1;
          min-width: 0;
          font-family: var(--cron-mono);
          font-size: 11.5px;
          font-weight: 650;
          color: var(--cron-text);
          overflow-wrap: anywhere;
        }

        .cron-run-rel {
          flex-shrink: 0;
          font-size: 10.5px;
          font-weight: 800;
          color: var(--cron-primary-2);
          white-space: nowrap;
        }

        /* ---------------- ACTIONS ---------------- */

        .cron-actions {
          display: flex;
          gap: 9px;
          margin-top: 16px;
        }

        .cron-actions .cron-btn {
          flex: 1;
        }

        /* ---------------- DARK MODE ---------------- */

        @media (prefers-color-scheme: dark) {
          .cron-tool {
            --cron-surface: #111725;
            --cron-surface-2: #0d1320;
            --cron-surface-3: #1a2233;
            --cron-border: #232c3e;
            --cron-text: #e8edf7;
            --cron-muted: #94a3b8;
            --cron-primary-soft: rgba(255, 90, 31, 0.14);
            --cron-danger-soft: rgba(220, 38, 38, 0.16);
            --cron-success-soft: rgba(34, 197, 94, 0.16);
            --cron-shadow: 0 1px 2px rgba(0, 0, 0, 0.5),
              0 20px 44px -30px rgba(0, 0, 0, 0.95);
          }

          .cron-token {
            border-color: rgba(255, 90, 31, 0.3);
          }
        }

        /* ---------------- RESPONSIVE ---------------- */

        @media (max-width: 1024px) {
          .cron-layout {
            grid-template-columns: minmax(0, 1fr);
          }

          .cron-side {
            position: static;
          }
        }

        @media (max-width: 560px) {
          .cron-hero {
            padding: 24px 20px;
            border-radius: 20px;
          }

          .cron-card,
          .cron-result {
            padding: 16px;
          }

          .cron-segmented {
            grid-template-columns: 1fr;
          }

          .cron-fields-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }

          .cron-input-row {
            flex-direction: column;
            align-items: stretch;
          }

          .cron-input-row .cron-btn {
            width: 100%;
          }

          .cron-result-head {
            flex-direction: column;
            align-items: flex-start;
          }

          .cron-actions {
            flex-direction: column;
          }

          .cron-search {
            width: 100%;
          }
        }
      `}</style>
    </div>
  );
}