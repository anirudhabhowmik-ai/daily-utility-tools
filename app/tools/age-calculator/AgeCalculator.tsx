"use client";

import { useEffect, useRef, useState } from "react";
import {
  Cake,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Copy,
  Sparkles,
} from "lucide-react";
import ToolShell from "../ToolShell";

type AgeResult = {
  years: number;
  months: number;
  days: number;
  totalDays: number;
  totalMonths: number;
  totalWeeks: number;
  totalHours: number;
  nextBirthday: Date;
  daysUntil: number;
  generation: string;
  ageGroup: string;
};

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function localDateValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseLocalDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
  return localDateValue(date) === value ? date : null;
}

function formatDate(value: string): string {
  const date = parseLocalDate(value);
  return date
    ? date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })
    : "Choose a date";
}

function addUtcMonthsClamped(date: Date, months: number): Date {
  const targetMonth = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(targetMonth.getUTCFullYear(), targetMonth.getUTCMonth() + 1, 0)).getUTCDate();
  targetMonth.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return targetMonth;
}

function getGeneration(year: number): string {
  if (year >= 2013) return "Gen Alpha";
  if (year >= 1997) return "Gen Z";
  if (year >= 1981) return "Millennial";
  if (year >= 1965) return "Gen X";
  if (year >= 1946) return "Baby Boomer";
  if (year >= 1928) return "Silent Generation";
  return "Earlier generation";
}

function getAgeGroup(years: number): string {
  if (years < 13) return "Child";
  if (years < 18) return "Teen";
  if (years < 25) return "Young adult";
  if (years < 40) return "Adult";
  if (years < 60) return "Middle-aged adult";
  return "Older adult";
}

function calculateAge(birthInput: string, asOfInput: string): AgeResult {
  const birthParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthInput);
  const asOfParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(asOfInput);
  if (!birthParts || !asOfParts) {
    throw new Error("Choose both a valid birth date and a calculation date.");
  }

  const birth = new Date(Date.UTC(Number(birthParts[1]), Number(birthParts[2]) - 1, Number(birthParts[3])));
  const asOf = new Date(Date.UTC(Number(asOfParts[1]), Number(asOfParts[2]) - 1, Number(asOfParts[3])));
  if (
    birth.getUTCFullYear() !== Number(birthParts[1])
    || birth.getUTCMonth() !== Number(birthParts[2]) - 1
    || birth.getUTCDate() !== Number(birthParts[3])
    || asOf.getUTCFullYear() !== Number(asOfParts[1])
    || asOf.getUTCMonth() !== Number(asOfParts[2]) - 1
    || asOf.getUTCDate() !== Number(asOfParts[3])
  ) {
    throw new Error("One of the selected dates is not a real calendar date.");
  }
  if (birth > asOf) throw new Error("Date of birth cannot be after the calculation date.");

  let years = asOf.getUTCFullYear() - birth.getUTCFullYear();
  let anniversary = addUtcMonthsClamped(birth, years * 12);
  if (anniversary > asOf) {
    years--;
    anniversary = addUtcMonthsClamped(birth, years * 12);
  }

  let months = (asOf.getUTCFullYear() - anniversary.getUTCFullYear()) * 12
    + asOf.getUTCMonth() - anniversary.getUTCMonth();
  let monthAnchor = addUtcMonthsClamped(anniversary, months);
  if (monthAnchor > asOf) {
    months--;
    monthAnchor = addUtcMonthsClamped(anniversary, months);
  }

  let nextBirthday = addUtcMonthsClamped(
    birth,
    (asOf.getUTCFullYear() - birth.getUTCFullYear()) * 12,
  );
  if (nextBirthday <= asOf) {
    nextBirthday = addUtcMonthsClamped(
      birth,
      (asOf.getUTCFullYear() + 1 - birth.getUTCFullYear()) * 12,
    );
  }

  const totalDays = Math.floor((asOf.getTime() - birth.getTime()) / 86400000);
  return {
    years,
    months,
    days: Math.floor((asOf.getTime() - monthAnchor.getTime()) / 86400000),
    totalDays,
    totalMonths: years * 12 + months,
    totalWeeks: Math.floor(totalDays / 7),
    totalHours: totalDays * 24,
    nextBirthday,
    daysUntil: Math.ceil((nextBirthday.getTime() - asOf.getTime()) / 86400000),
    generation: getGeneration(Number(birthParts[1])),
    ageGroup: getAgeGroup(years),
  };
}

function CalendarPicker({
  label,
  value,
  minDate,
  maxDate,
  onChange,
}: {
  label: string;
  value: string;
  minDate?: string;
  maxDate?: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const selected = parseLocalDate(value) ?? new Date();
    return new Date(selected.getFullYear(), selected.getMonth(), 1);
  });
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(event: PointerEvent) {
      if (!pickerRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const year = visibleMonth.getFullYear();
  const month = visibleMonth.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstWeekday = new Date(year, month, 1).getDay();
  const today = localDateValue(new Date());
  const minimumYear = minDate ? Number(minDate.slice(0, 4)) : Math.max(1, new Date().getFullYear() - 150);
  const maximumYear = maxDate ? Number(maxDate.slice(0, 4)) : new Date().getFullYear() + 100;
  const years = Array.from(
    { length: Math.max(1, maximumYear - minimumYear + 1) },
    (_, index) => minimumYear + index,
  );
  const previousMonthEnd = localDateValue(new Date(year, month, 0));
  const nextMonthStart = localDateValue(new Date(year, month + 1, 1));
  const previousDisabled = Boolean(minDate && previousMonthEnd < minDate);
  const nextDisabled = Boolean(maxDate && nextMonthStart > maxDate);
  const cells = Array.from({ length: 42 }, (_, index) => index - firstWeekday + 1);

  function showCalendar() {
    const selected = parseLocalDate(value) ?? new Date();
    setVisibleMonth(new Date(selected.getFullYear(), selected.getMonth(), 1));
    setOpen((current) => !current);
  }

  function chooseDate(day: number) {
    const selected = localDateValue(new Date(year, month, day));
    if ((minDate && selected < minDate) || (maxDate && selected > maxDate)) return;
    onChange(selected);
    setOpen(false);
  }

  function chooseToday() {
    if ((!minDate || today >= minDate) && (!maxDate || today <= maxDate)) {
      onChange(today);
      setVisibleMonth(new Date());
      setOpen(false);
    }
  }

  function changeMonth(nextMonth: number) {
    const candidate = localDateValue(new Date(year, nextMonth, 1));
    const candidateEnd = localDateValue(new Date(year, nextMonth + 1, 0));
    if ((minDate && candidateEnd < minDate) || (maxDate && candidate > maxDate)) return;
    setVisibleMonth(new Date(year, nextMonth, 1));
  }

  function changeYear(nextYear: number) {
    const candidate = localDateValue(new Date(nextYear, month, 1));
    const candidateEnd = localDateValue(new Date(nextYear, month + 1, 0));
    if ((minDate && candidateEnd < minDate) || (maxDate && candidate > maxDate)) return;
    setVisibleMonth(new Date(nextYear, month, 1));
  }

  return (
    <div className="age-date-picker" ref={pickerRef}>
      <span className="age-field-label">{label}</span>
      <button
        type="button"
        className={`age-date-trigger${open ? " is-open" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={showCalendar}
      >
        <span className="age-date-icon"><CalendarDays size={18} aria-hidden="true" /></span>
        <span className="age-date-value">
          <strong>{value ? formatDate(value) : "Select date"}</strong>
          <small>{value === today ? "Today" : "Tap to open calendar"}</small>
        </span>
        <ChevronDown className="age-date-chevron" size={17} aria-hidden="true" />
      </button>

      {open && (
        <div className="age-calendar-popover" role="dialog" aria-label={`${label} calendar`}>
          <div className="age-calendar-heading">
            <button
              type="button"
              className="age-calendar-nav"
              aria-label="Previous month"
              disabled={previousDisabled}
              onClick={() => setVisibleMonth(new Date(year, month - 1, 1))}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <div className="age-calendar-selects">
              <select
                aria-label="Choose month"
                value={month}
                onChange={(event) => changeMonth(Number(event.target.value))}
              >
                {MONTHS.map((name, index) => {
                  const start = localDateValue(new Date(year, index, 1));
                  const end = localDateValue(new Date(year, index + 1, 0));
                  const disabled = Boolean((minDate && end < minDate) || (maxDate && start > maxDate));
                  return <option key={name} value={index} disabled={disabled}>{name}</option>;
                })}
              </select>
              <select
                aria-label="Choose year"
                value={year}
                onChange={(event) => changeYear(Number(event.target.value))}
              >
                {years.map((optionYear) => {
                  const start = localDateValue(new Date(optionYear, month, 1));
                  const end = localDateValue(new Date(optionYear, month + 1, 0));
                  const disabled = Boolean((minDate && end < minDate) || (maxDate && start > maxDate));
                  return <option key={optionYear} value={optionYear} disabled={disabled}>{optionYear}</option>;
                })}
              </select>
            </div>
            <button
              type="button"
              className="age-calendar-nav"
              aria-label="Next month"
              disabled={nextDisabled}
              onClick={() => setVisibleMonth(new Date(year, month + 1, 1))}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
          <div className="age-calendar-grid">
            {WEEKDAYS.map((day) => <span className="age-calendar-weekday" key={day}>{day}</span>)}
            {cells.map((day, index) => {
              if (day < 1 || day > daysInMonth) return <span className="age-calendar-empty" key={`empty-${index}`} />;
              const dateValue = localDateValue(new Date(year, month, day));
              const disabled = Boolean((minDate && dateValue < minDate) || (maxDate && dateValue > maxDate));
              return (
                <button
                  type="button"
                  key={dateValue}
                  className={[
                    "age-calendar-day",
                    dateValue === value ? "is-selected" : "",
                    dateValue === today ? "is-today" : "",
                  ].filter(Boolean).join(" ")}
                  disabled={disabled}
                  aria-label={formatDate(dateValue)}
                  aria-pressed={dateValue === value}
                  onClick={() => chooseDate(day)}
                >
                  {day}
                </button>
              );
            })}
          </div>
          <div className="age-calendar-footer">
            <span>{value ? formatDate(value) : "No date selected"}</span>
            <button
              type="button"
              disabled={Boolean((minDate && today < minDate) || (maxDate && today > maxDate))}
              onClick={chooseToday}
            >
              Today
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AgeCalculator() {
  const today = localDateValue(new Date());
  const [birthDate, setBirthDate] = useState("2000-01-01");
  const [asOfDate, setAsOfDate] = useState(today);
  const [result, setResult] = useState<AgeResult | null>(null);
  const [error, setError] = useState("");
  const [copyMessage, setCopyMessage] = useState("");

  function reset() {
    setBirthDate("2000-01-01");
    setAsOfDate(localDateValue(new Date()));
    setResult(null);
    setError("");
    setCopyMessage("");
  }

  function updateBirthDate(value: string) {
    setBirthDate(value);
    setResult(null);
    setError("");
    setCopyMessage("");
  }

  function updateAsOfDate(value: string) {
    setAsOfDate(value);
    setResult(null);
    setError("");
    setCopyMessage("");
  }

  function calculate() {
    setError("");
    setCopyMessage("");
    try {
      setResult(calculateAge(birthDate, asOfDate));
    } catch (caught) {
      setResult(null);
      setError(caught instanceof Error ? caught.message : "The age could not be calculated.");
    }
  }

  async function copyResult() {
    if (!result) return;
    const text = `Age on ${formatDate(asOfDate)}: ${result.years} years, ${result.months} months, ${result.days} days. ${result.totalDays.toLocaleString()} total days lived. Generation: ${result.generation}.`;
    try {
      await navigator.clipboard.writeText(text);
      setCopyMessage("Summary copied");
      window.setTimeout(() => setCopyMessage(""), 1800);
    } catch {
      setError("Copy is unavailable in this browser. You can select and copy the result manually.");
    }
  }

  return (
    <ToolShell title="Age Calculator" onReset={reset} wide>
      <div className="age-calculator-grid">
        <section className="age-panel age-input-panel" aria-labelledby="age-input-title">
          <div className="age-panel-heading">
            <span className="age-panel-icon"><CalendarDays size={18} aria-hidden="true" /></span>
            <div>
              <span className="age-eyebrow">YOUR DETAILS</span>
              <h3 id="age-input-title">Choose your dates</h3>
            </div>
          </div>
          <p className="age-panel-description">Pick a birth date and the day you want to calculate from.</p>

          <CalendarPicker
            label="Date of birth"
            value={birthDate}
            maxDate={asOfDate}
            onChange={updateBirthDate}
          />
          <CalendarPicker
            label="Calculate age on"
            value={asOfDate}
            minDate={birthDate}
            onChange={updateAsOfDate}
          />

          <div className="age-input-note">
            <Sparkles size={15} aria-hidden="true" />
            <span>Calculate your age on a past, present, or future date.</span>
          </div>
          <button type="button" className="btn age-calculate-button" onClick={calculate}>
            Calculate my age
            <ChevronRight size={17} aria-hidden="true" />
          </button>
          {error && <p className="age-error" role="alert">{error}</p>}
        </section>

        <section className={`age-panel age-result-panel${result ? " has-result" : ""}`} aria-labelledby="age-result-title" aria-live="polite">
          <div className="age-result-topline">
            <span className="age-eyebrow">YOUR PERSONAL BREAKDOWN</span>
            {result && (
              <button type="button" className="age-copy-button" onClick={() => void copyResult()}>
                {copyMessage ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                {copyMessage || "Copy summary"}
              </button>
            )}
          </div>
          <h3 id="age-result-title">Your age, clearly calculated</h3>

          {result ? (
            <>
              <div className="age-primary-result">
                <span>On {formatDate(asOfDate)}, you are</span>
                <strong>{result.years}<small> years</small></strong>
                <div className="age-secondary-age">
                  <span>{result.months} months</span>
                  <span>{result.days} days</span>
                </div>
              </div>

              <div className="age-category-row">
                <div className="age-category-card">
                  <span>GENERATION</span>
                  <strong><Sparkles size={15} aria-hidden="true" />{result.generation}</strong>
                </div>
                <div className="age-category-card">
                  <span>AGE GROUP</span>
                  <strong>{result.ageGroup}</strong>
                </div>
              </div>

              <div className="age-stat-grid">
                <div><strong>{result.totalDays.toLocaleString()}</strong><span>days lived</span></div>
                <div><strong>{result.totalMonths.toLocaleString()}</strong><span>full months</span></div>
                <div><strong>{result.totalWeeks.toLocaleString()}</strong><span>full weeks</span></div>
                <div><strong>{result.totalHours.toLocaleString()}</strong><span>hours (24h days)</span></div>
              </div>

              <div className="age-birthday-card">
                <span className="age-birthday-icon"><Cake size={19} aria-hidden="true" /></span>
                <div>
                  <span className="age-eyebrow">NEXT BIRTHDAY</span>
                  <strong>{result.nextBirthday.toLocaleDateString(undefined, {
                    timeZone: "UTC",
                    month: "long",
                    day: "numeric",
                    year: "numeric",
                  })}</strong>
                </div>
                <span className="age-countdown">{result.daysUntil}<small> days</small></span>
              </div>
            </>
          ) : (
            <div className="age-empty-state">
              <span className="age-empty-icon"><Clock3 size={27} aria-hidden="true" /></span>
              <strong>Your results will appear here</strong>
              <p>Choose your dates, then calculate to see your exact age, generation, and birthday countdown.</p>
            </div>
          )}

          <p className="age-generation-note">
            Generation labels use commonly cited birth-year ranges. Boundaries can vary slightly by source.
          </p>
        </section>
      </div>
    </ToolShell>
  );
}
